// The Learn pages' tests (SPEC §7 "LearnPage and the Learn pages", §6 "Route table", "Site tests (R2)", the Learn bullet): `LearnPage`, `LearnList`,
// `learnPropsFor()` and `learnListPropsFor()`, the two routes and their metadata. The real components are drawn and the markup is read. The sample is
// `fixtures/site-content/`, never edited: its three pieces (two discoveries and a concept card, one unused) are read through `R2_IDS`, and each state the sample lacks (a
// piece with terms, a second finding, a correction, a disclosure, an unsafe source address, a hidden term) is a deep copy made in memory, so each failing case is proved by a
// copy where the other rule would pick differently. No network, no clock.
//
// New for this project; Cyber has no Learn piece (tests/site-brief.test.tsx is the pattern).
import type { CheerioAPI } from "cheerio";
import fs from "node:fs";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import LearnRoute, * as learnRoute from "@/app/(en)/learn/[id]/page";
import LearnListRoute, * as learnListRoute from "@/app/(en)/learn/page";
import { firstUsedIssue, learnListPropsFor, learnPropsFor, type LearnPageProps } from "@/components/learn/props";
import { LearnList } from "@/components/pages/LearnList";
import { LearnPage } from "@/components/pages/LearnPage";
import { paragraphsOf } from "@/components/brief/brief-parts";
import type { Content } from "@/lib/content";
import { t } from "@/lib/i18n";
import { learnDates, pageText } from "@/lib/page-text";
import type { Correction } from "@/lib/schema/misc";
import type { LearnPiece } from "@/lib/schema/learn";
import { ogPath } from "@/lib/site";
import { learnByKind, termName } from "@/lib/site-data";
import { sourceLine } from "@/lib/sources";
import { DISCLOSURE, LEARN_KIND_INFO, routeBadge } from "@/lib/vocab";
import { R2_IDS } from "@/fixtures/src/site-r2";
import { copyOfSample, sample } from "@/tests/helpers/chat-world";
import { EMPTY_CONTENT_DIR, SITE_CONTENT_DIR, dom, params, repoPath, setSiteEnv, sourceFiles } from "@/tests/helpers/site-render";

const { discoveryMalaria: MALARIA, discoveryPlastic: PLASTIC, concept: CONCEPT, unused: UNUSED } = R2_IDS.learn;
const IDS = [MALARIA, PLASTIC, CONCEPT] as const;

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────────

const flat = (s: string): string => s.replace(/\s+/g, " ").trim();
const text = ($: CheerioAPI, selector: string): string => flat($(selector).first().text());

type Editable = Content & { learn: LearnPiece[]; corrections: Correction[] };

/** The props of piece `id` over `content`. */
function props(content: Content, id: string, lang: "en" | "zh" = "en"): LearnPageProps {
  const built = learnPropsFor(content, id, lang);
  if (built === null) throw new Error(`no piece ${id}`);
  return built;
}

/** The page of piece `id` over `content` (the sample by default). */
function page(id: string, content: Content = sample(), lang: "en" | "zh" = "en"): CheerioAPI {
  return dom(createElement(LearnPage, props(content, id, lang)));
}

/** A deep copy of the sample with `edit` applied to the piece `id` of the copy. */
function withPiece(id: string, edit: (piece: LearnPiece, content: Editable) => void): Editable {
  const content = copyOfSample() as Editable;
  edit(content.learn.find((p) => p.id === id)!, content);
  return content;
}

const pieceOf = (id: string): LearnPiece => sample().learn.find((p) => p.id === id)!;

/** A correction naming a Learn piece, in the sample's shape. */
function learnCorrection(over: Partial<Correction>): Correction {
  const base = structuredClone(sample().corrections.find((c) => c.id === R2_IDS.correction.id)!);
  return { ...base, issue_id: null, ...over };
}

const SECOND_FINDING = R2_IDS.noRoute;

// ── The piece ────────────────────────────────────────────────────────────────────────────────────

describe("A Learn piece's page", () => {
  it("has the kind's label as the dateline and the title as the page's one h1, for both kinds", () => {
    for (const id of IDS) {
      const piece = pieceOf(id);
      const $ = page(id);
      expect($("h1"), id).toHaveLength(1);
      expect(text($, "h1"), id).toBe(flat(piece.title.en));
      expect(text($, "p"), id).toBe(`▮ ${LEARN_KIND_INFO[piece.kind].en}`);
    }
    expect(pieceOf(MALARIA).kind).toBe("discovery");
    expect(pieceOf(CONCEPT).kind).toBe("concept");
    expect(text(page(CONCEPT), "p")).toContain("Concept");
    expect(text(page(MALARIA), "p")).toContain("Discovery");
  });

  it("prints the dates line with the first-used phrase linked to the issue that used it", () => {
    for (const id of [MALARIA, PLASTIC]) {
      const piece = pieceOf(id);
      const $ = page(id);
      const line = $("h1").parent().find("p").last();
      expect(flat(line.text()), id).toBe(learnDates(piece.published, piece.first_used).en);
      const link = line.find("a");
      expect(link, id).toHaveLength(1);
      const issueId = sample().issues.find((i) => i.learn === id && i.date === piece.first_used)!.id;
      expect(link.attr("href"), id).toBe(`/issues/${issueId}`);
      expect(flat(link.text()), id).toMatch(/^First used in the issue of /);
    }
  });

  it("says 'Held for a later issue' with no link for a piece no issue has used", () => {
    expect(pieceOf(UNUSED).first_used).toBeNull();
    const $ = page(UNUSED);
    const line = $("h1").parent().find("p").last();
    expect(flat(line.text())).toBe(learnDates(pieceOf(UNUSED).published, null).en);
    expect(flat(line.text())).toContain(pageText("learn.unused", "en"));
    expect(line.find("a")).toHaveLength(0);
    // A used piece does not say it, so the sentence follows `first_used` and nothing else.
    expect(page(MALARIA)("h1").parent().find("p").last().text()).not.toContain(pageText("learn.unused", "en"));
  });

  it("prints the first-used date without a link when no loaded issue names the piece on that date", () => {
    const copy = copyOfSample() as Editable;
    copy.issues = copy.issues.filter((i) => i.learn !== MALARIA);
    expect(props(copy, MALARIA).issue).toBeNull();
    const line = page(MALARIA, copy)("h1").parent().find("p").last();
    expect(flat(line.text())).toBe(learnDates(pieceOf(MALARIA).published, pieceOf(MALARIA).first_used).en);
    expect(line.find("a")).toHaveLength(0);
  });

  it("firstUsedIssue() is the issue whose learn names the piece on the piece's first_used date, and null for an unused piece", () => {
    expect(firstUsedIssue(sample(), pieceOf(MALARIA))?.id).toBe(R2_IDS.issues.special);
    expect(firstUsedIssue(sample(), pieceOf(PLASTIC))?.id).toBe(R2_IDS.issues.weekly[0]);
    expect(firstUsedIssue(sample(), pieceOf(UNUSED))).toBeNull();
    // The malaria piece is named by two issues, on two dates: first_used picks the first of them.
    expect(sample().issues.filter((i) => i.learn === MALARIA).map((i) => i.id).sort()).toEqual([R2_IDS.issues.special, R2_IDS.issues.weekly[1]].sort());
    const later = withPiece(MALARIA, (piece) => { piece.first_used = R2_IDS.issues.weekly[1]; });
    expect(firstUsedIssue(later, later.learn.find((p) => p.id === MALARIA)!)?.id).toBe(R2_IDS.issues.weekly[1]);
  });

  it("prints the text in the serif prose, one paragraph for each block between blank lines", () => {
    for (const id of IDS) {
      const $ = page(id);
      const blocks = paragraphsOf(pieceOf(id).text.en);
      expect(blocks.length, id).toBeGreaterThan(1);
      expect($("p.prose-serif").toArray().map((el) => flat($(el).text())), id).toEqual(blocks.map(flat));
    }
    const copy = withPiece(CONCEPT, (piece) => { piece.text = { en: "One.\n\n\n  \nTwo.\n\nThree, with\na line break inside.", zh: null }; });
    const $ = page(CONCEPT, copy);
    expect($("p.prose-serif").toArray().map((el) => flat($(el).text()))).toEqual(["One.", "Two.", "Three, with a line break inside."]);
  });

  it("prints DISCLOSURE once when the piece says so and not otherwise", () => {
    expect(pieceOf(MALARIA).disclosure).toBe(false);
    expect(page(MALARIA).text()).not.toContain(DISCLOSURE.en);
    const copy = withPiece(MALARIA, (piece) => { piece.disclosure = true; });
    const $ = page(MALARIA, copy);
    expect($.text().split(DISCLOSURE.en)).toHaveLength(2);
    // It follows the text, ahead of the sections.
    const order = $("article").find("p.prose-serif, p.italic, section").toArray().map((el) => (el.tagName === "section" ? "section" : $(el).hasClass("italic") ? "disclosure" : "text"));
    expect(order.indexOf("disclosure")).toBeGreaterThan(order.lastIndexOf("text"));
    expect(order.indexOf("disclosure")).toBeLessThan(order.indexOf("section"));
  });

  it("links 'How to report an error' to the report section of About", () => {
    for (const id of IDS) {
      const link = page(id)("a[href='/about#report']");
      expect(link, id).toHaveLength(1);
      expect(flat(link.text()), id).toBe(pageText("learn.report", "en"));
    }
  });

  it("orders the page: dates, text, then based-on, terms, sources, corrections, and the report link last", () => {
    const copy = withPiece(MALARIA, (piece, content) => {
      piece.terms = [content.terms[0]!.id];
      piece.disclosure = true;
      content.corrections.push(learnCorrection({ id: "C-0095", date: "2026-11-04", learn_id: MALARIA, finding_id: null, edition_date: null }));
    });
    const $ = page(MALARIA, copy);
    expect($("article > section[id]").toArray().map((el) => $(el).attr("id"))).toEqual(["based-on", "terms", "sources", "corrections"]);
    expect($("article > *").last().find("a").attr("href")).toBe("/about#report");
  });
});

// ── Based on ─────────────────────────────────────────────────────────────────────────────────────

describe("#based-on", () => {
  const rows = ($: CheerioAPI): string[] => $("#based-on li").toArray().map((li) => $(li).find("a").first().attr("href")!.replace("/findings/", ""));

  it("lists each based_on finding as a row with its badges, the discovery's first headed 'The finding it retells'", () => {
    const piece = pieceOf(MALARIA);
    const $ = page(MALARIA);
    expect(text($, "#based-on > h2")).toBe(pageText("learn.basedOn", "en"));
    expect(rows($)).toEqual(piece.based_on);
    expect(text($, "#based-on h3")).toBe(pageText("learn.retells", "en"));
    const finding = sample().findings.find((f) => f.id === piece.based_on[0])!;
    expect(flat($("#based-on li").text())).toContain(routeBadge(finding.rung, "peer_review"));
    expect($("#based-on li a").first().text()).toContain(finding.title.en);
  });

  it("heads the retold finding and, apart, the others, which follow in based_on order", () => {
    const copy = withPiece(MALARIA, (piece) => { piece.based_on = [piece.based_on[0]!, SECOND_FINDING, R2_IDS.waitingBigClaim]; });
    const $ = page(MALARIA, copy);
    expect($("#based-on h3").map((_, el) => $(el).text().trim()).get()).toEqual([pageText("learn.retells", "en"), pageText("learn.alsoBasedOn", "en")]);
    expect(rows($)).toEqual([pieceOf(MALARIA).based_on[0]!, SECOND_FINDING, R2_IDS.waitingBigClaim]);
    // Each heading sits over its own list: the retold finding alone, then the other two.
    expect($("#based-on h3").first().next("ol").find("li")).toHaveLength(1);
    expect($("#based-on h3").last().next("ol").find("li")).toHaveLength(2);
  });

  it("a concept card has no 'retells' heading: its findings are examples, in one list", () => {
    const copy = withPiece(CONCEPT, (piece) => { piece.based_on = [R2_IDS.climbedBigClaim, SECOND_FINDING]; });
    const $ = page(CONCEPT, copy);
    expect($("#based-on h3")).toHaveLength(0);
    expect(rows($)).toEqual([R2_IDS.climbedBigClaim, SECOND_FINDING]);
    expect($("#based-on ol")).toHaveLength(1);
  });

  it("leaves out a finding the loader did not keep, and the 'retells' heading when the first is the one missing", () => {
    const copy = withPiece(MALARIA, (piece, content) => {
      piece.based_on = [piece.based_on[0]!, SECOND_FINDING];
      content.findings = content.findings.filter((f) => f.id !== piece.based_on[0]);
    });
    const $ = page(MALARIA, copy);
    expect(rows($)).toEqual([SECOND_FINDING]);
    expect($("#based-on h3")).toHaveLength(0);
    expect(props(copy, MALARIA).retellsLoaded).toBe(false);
    // With the first present and a later one missing, the heading stays.
    const second = withPiece(MALARIA, (piece, content) => {
      piece.based_on = [piece.based_on[0]!, SECOND_FINDING];
      content.findings = content.findings.filter((f) => f.id !== SECOND_FINDING);
    });
    expect(page(MALARIA, second)("#based-on h3")).toHaveLength(1);
    // And with none left, the section is left out.
    const none = withPiece(CONCEPT, (piece, content) => { content.findings = content.findings.filter((f) => !piece.based_on.includes(f.id)); });
    expect(page(CONCEPT, none)("#based-on")).toHaveLength(0);
    expect(page(CONCEPT, withPiece(CONCEPT, (piece) => { piece.based_on = []; }))("#based-on")).toHaveLength(0);
  });

  it("draws the finding as it is filed and its route as the finding's page reads it", () => {
    const copy = withPiece(CONCEPT, (piece) => { piece.based_on = [R2_IDS.climbedBigClaim]; });
    expect(flat(page(CONCEPT, copy)("#based-on li").text())).toContain(routeBadge("checked", "curator"));
  });
});

// ── Terms ────────────────────────────────────────────────────────────────────────────────────────

describe("#terms", () => {
  it("is left out when the piece lists none, as the sample's do", () => {
    for (const id of IDS) expect(pieceOf(id).terms, id).toEqual([]);
    for (const id of IDS) expect(page(id)("#terms"), id).toHaveLength(0);
  });

  it("links each term the glossary has to its place on the Glossary, in the piece's order", () => {
    const [one, two] = sample().terms.slice(0, 2);
    const copy = withPiece(MALARIA, (piece) => { piece.terms = [two!.id, one!.id]; });
    const $ = page(MALARIA, copy);
    expect(text($, "#terms > h2")).toBe(pageText("finding.terms", "en"));
    expect($("#terms a").toArray().map((a) => $(a).attr("href"))).toEqual([`/glossary#${two!.id}`, `/glossary#${one!.id}`]);
    expect($("#terms a").toArray().map((a) => flat($(a).text()))).toEqual([two!, one!].map((term) => flat(termName(term).en)));
  });

  it("leaves out a term the loader did not keep, never printing its id", () => {
    const copy = withPiece(MALARIA, (piece, content) => { piece.terms = [content.terms[0]!.id, "a-term-nobody-loaded"]; });
    const $ = page(MALARIA, copy);
    expect($("#terms li")).toHaveLength(1);
    expect($.text()).not.toContain("a-term-nobody-loaded");
    const hidden = withPiece(MALARIA, (piece) => { piece.terms = ["a-term-nobody-loaded"]; });
    expect(page(MALARIA, hidden)("#terms")).toHaveLength(0);
  });
});

// ── Sources ──────────────────────────────────────────────────────────────────────────────────────

describe("#sources", () => {
  it("numbers the piece's own sources, each with the anchor src-l<n> and sourceLine() as its link", () => {
    for (const id of IDS) {
      const piece = pieceOf(id);
      const $ = page(id);
      expect(text($, "#sources > h2"), id).toBe(pageText("brief.sources", "en"));
      const items = $("#sources li");
      expect(items.toArray().map((li) => $(li).attr("id")), id).toEqual(piece.sources.map((s) => `src-${s.id}`));
      items.each((i, li) => {
        const source = piece.sources[i]!;
        expect($(li).find("span").first().text()).toBe(`[${i + 1}]`);
        const link = $(li).find("a");
        expect(link.attr("href")).toBe(source.url);
        expect(flat(link.text())).toBe(sourceLine(source.kind, source.publisher, "en"));
        expect(link.attr("title")).toBe(source.title);
      });
    }
  });

  it("numbers several sources in order, and the anchors differ from a finding's and a brief's", () => {
    const copy = withPiece(MALARIA, (piece) => {
      const first = piece.sources[0]!;
      piece.sources = [first, { ...first, id: "l2", title: "Another record", url: "https://example.org/two" }, { ...first, id: "l3", url: "https://example.org/three" }];
    });
    const $ = page(MALARIA, copy);
    expect($("#sources li").toArray().map((li) => $(li).attr("id"))).toEqual(["src-l1", "src-l2", "src-l3"]);
    expect($("#sources li > span:first-child").toArray().map((el) => $(el).text())).toEqual(["[1]", "[2]", "[3]"]);
    for (const id of $("#sources li").toArray().map((li) => $(li).attr("id")!)) {
      expect(id).toMatch(/^src-l[1-9]\d*$/);
      expect(id).not.toMatch(/^src-b|^src-[a-z]+-\d{4}-\d{4}-s/);
    }
  });

  it("links an address only when it is safe: a refused address is plain text", () => {
    const copy = withPiece(MALARIA, (piece) => { piece.sources[0]!.url = "javascript:void(0)"; });
    const $ = page(MALARIA, copy);
    expect($("#sources a")).toHaveLength(0);
    expect(flat($("#sources li").text())).toContain(sourceLine(pieceOf(MALARIA).sources[0]!.kind, pieceOf(MALARIA).sources[0]!.publisher, "en"));
    expect(page(MALARIA)("#sources a")).toHaveLength(1);
  });

  it("is left out when the piece has no source", () => {
    expect(page(MALARIA, withPiece(MALARIA, (piece) => { piece.sources = []; }))("#sources")).toHaveLength(0);
  });
});

// ── Corrections ──────────────────────────────────────────────────────────────────────────────────

describe("#corrections", () => {
  it("is left out when no correction names the piece, as in the sample", () => {
    for (const id of IDS) expect(page(id)("#corrections"), id).toHaveLength(0);
  });

  it("is a banner for each correction that names the piece, newest first, and none for a correction of another piece", () => {
    const copy = copyOfSample() as Editable;
    copy.corrections = [
      ...copy.corrections,
      learnCorrection({ id: "C-0096", date: "2026-11-04", learn_id: MALARIA, finding_id: null, edition_date: null }),
      learnCorrection({ id: "C-0097", date: "2026-11-02", learn_id: MALARIA, finding_id: null, edition_date: null }),
      learnCorrection({ id: "C-0098", date: "2026-11-04", learn_id: PLASTIC, finding_id: null, edition_date: null }),
    ];
    const $ = page(MALARIA, copy);
    expect($("#corrections > h2").text()).toBe(pageText("brief.corrections", "en"));
    expect($("#corrections [role=note]").toArray().map((el) => $(el).attr("id"))).toEqual(["C-0096", "C-0097"]);
    const other = page(PLASTIC, copy);
    expect(other("#corrections [role=note]").toArray().map((el) => other(el).attr("id"))).toEqual(["C-0098"]);
    // A correction of an issue is not a correction of a piece.
    expect(page(MALARIA)("#corrections")).toHaveLength(0);
  });
});

// ── The builder ──────────────────────────────────────────────────────────────────────────────────

describe("learnPropsFor", () => {
  it("is null for an id no loaded piece has", () => {
    for (const id of ["nope", "constructor", "__proto__", "", "../x", R2_IDS.issues.special]) expect(learnPropsFor(sample(), id), id).toBeNull();
  });

  it("holds the piece, the issue that first used it, its findings as filed and the glossary terms the loader kept", () => {
    const built = props(sample(), MALARIA);
    expect(built.piece.id).toBe(MALARIA);
    expect(built.issue?.id).toBe(R2_IDS.issues.special);
    expect(built.basedOn.map((f) => f.id)).toEqual(pieceOf(MALARIA).based_on);
    expect(built.retellsLoaded).toBe(true);
    expect(built.terms).toEqual([]);
    expect(built.corrections).toEqual([]);
    expect(built.allCorrections).toBe(sample().corrections);
    expect(props(sample(), UNUSED).issue).toBeNull();
  });

  it("reads a finding as the loaded corrections file it", () => {
    const id = pieceOf(MALARIA).based_on[0]!;
    const finding = sample().findings.find((f) => f.id === id)!;
    const other = finding.ai.role === "ai_tool" ? "ai_ran" : "ai_tool";
    const copy = withPiece(MALARIA, (_piece, content) => {
      content.corrections.push(learnCorrection({
        id: "C-0099", date: "2026-11-04", finding_id: id, learn_id: null, edition_date: null, type: "correction", path: "ai.role",
        before: { en: finding.ai.role, zh: null }, after: { en: other, zh: null },
      }));
    });
    expect(props(copy, MALARIA).basedOn[0]!.ai.role).toBe(other);
    expect(props(sample(), MALARIA).basedOn[0]!.ai.role).toBe(finding.ai.role);
  });

  it("changes nothing in the content it is given", () => {
    const before = JSON.stringify(sample().learn);
    for (const id of IDS) props(sample(), id);
    learnListPropsFor(sample());
    expect(JSON.stringify(sample().learn)).toBe(before);
  });
});

// ── Chinese ──────────────────────────────────────────────────────────────────────────────────────

describe("The Chinese page", () => {
  it("prints the fixed words in Chinese and the English text where the Chinese is null", () => {
    const $ = page(MALARIA, sample(), "zh");
    expect(text($, "p")).toBe(`▮ ${LEARN_KIND_INFO.discovery.zh}`);
    expect(text($, "#based-on > h2")).toBe(pageText("learn.basedOn", "zh"));
    expect(text($, "h1")).toBe(flat(t(pieceOf(MALARIA).title, "zh")));
    expect(flat($("h1").parent().find("p").last().text())).toBe(learnDates(pieceOf(MALARIA).published, pieceOf(MALARIA).first_used).zh);
    expect($("h1").parent().find("a")).toHaveLength(1);
  });
});

// ── The list ─────────────────────────────────────────────────────────────────────────────────────

describe("/learn", () => {
  const list = (content: Content = sample(), lang: "en" | "zh" = "en"): CheerioAPI => dom(createElement(LearnList, learnListPropsFor(content, lang)));
  const ids = ($: CheerioAPI, group: string): string[] => $(`#${group} article h3 a`).toArray().map((a) => $(a).attr("href")!.replace("/learn/", ""));

  it("has the h1 Learn, the intro line, then the discoveries and the concepts as two groups", () => {
    const $ = list();
    expect($("h1")).toHaveLength(1);
    expect(text($, "h1")).toBe(pageText("nav.learn", "en"));
    expect(flat($("h1").parent().text())).toContain(pageText("learn.intro", "en"));
    expect($("section[id]").toArray().map((el) => $(el).attr("id"))).toEqual(["discoveries", "concepts"]);
    expect(text($, "#discoveries > h2")).toBe(pageText("learn.discoveries", "en"));
    expect(text($, "#concepts > h2")).toBe(pageText("learn.concepts", "en"));
  });

  it("lists each group in learnByKind() order: the used pieces newest first_used first, then the unused", () => {
    const $ = list();
    const groups = learnByKind(sample());
    expect(ids($, "discoveries")).toEqual(groups.discovery.map((p) => p.id));
    expect(ids($, "concepts")).toEqual(groups.concept.map((p) => p.id));
    expect(ids($, "discoveries")).toHaveLength(2);
    expect(ids($, "concepts")).toEqual([CONCEPT]);
    // The plastic piece was first used later than the malaria piece, so it leads.
    expect(pieceOf(PLASTIC).first_used! > pieceOf(MALARIA).first_used!).toBe(true);
    expect(ids($, "discoveries")).toEqual([PLASTIC, MALARIA]);
    // An unused discovery goes after the used ones, though it is newer.
    const copy = copyOfSample() as Editable;
    const extra = { ...structuredClone(pieceOf(MALARIA)), id: "sample-an-unused-discovery", first_used: null, published: "2026-11-04", updated: "2026-11-04" } as LearnPiece;
    copy.learn = [...copy.learn, extra];
    expect(ids(list(copy), "discoveries")).toEqual([PLASTIC, MALARIA, "sample-an-unused-discovery"]);
  });

  it("gives each row the title linked, its first sentence and 'First used in' with the issue's link, or 'Held for a later issue'", () => {
    const $ = list();
    for (const id of IDS) {
      const piece = pieceOf(id);
      const row = $(`article:has(a[href='/learn/${id}'])`);
      expect(row, id).toHaveLength(1);
      expect(flat(row.find("h3").text()), id).toBe(flat(piece.title.en));
      expect(flat(row.text()), id).toContain(flat(piece.text.en.split(/(?<=\.)\s/)[0]!));
      if (piece.first_used === null) {
        expect(flat(row.text()), id).toContain(pageText("learn.unused", "en"));
        expect(row.find("a[href^='/issues/']"), id).toHaveLength(0);
        expect(flat(row.text()), id).not.toContain(pageText("glossary.firstUsed", "en"));
      } else {
        expect(flat(row.text()), id).toContain(pageText("glossary.firstUsed", "en"));
        expect(row.find("a[href^='/issues/']").attr("href"), id).toBe(`/issues/${firstUsedIssue(sample(), piece)!.id}`);
        expect(flat(row.text()), id).not.toContain(pageText("learn.unused", "en"));
      }
    }
  });

  it("prints the date as plain text for a piece whose first-used issue is not loaded", () => {
    const copy = copyOfSample() as Editable;
    copy.issues = copy.issues.filter((i) => i.learn !== MALARIA);
    const row = list(copy)(`article:has(a[href='/learn/${MALARIA}'])`);
    expect(row.find("a[href^='/issues/']")).toHaveLength(0);
    expect(flat(row.text())).toContain(pageText("glossary.firstUsed", "en"));
    expect(row.find("time").attr("datetime")).toBe(pieceOf(MALARIA).first_used);
  });

  it("leaves a group out when it has no piece, and says empty.learn with no piece at all", () => {
    const noConcepts = copyOfSample() as Editable;
    noConcepts.learn = noConcepts.learn.filter((p) => p.kind === "discovery");
    expect(list(noConcepts)("#concepts")).toHaveLength(0);
    expect(list(noConcepts)("#discoveries")).toHaveLength(1);
    const empty = copyOfSample() as Editable;
    empty.learn = [];
    const $ = list(empty);
    expect($("h1")).toHaveLength(1);
    expect($("section")).toHaveLength(0);
    expect(flat($("p").last().text())).toBe(pageText("empty.learn", "en"));
    expect($.text()).not.toContain(pageText("learn.intro", "en"));
  });

  it("keeps the headings in order: h1, h2 for each group, h3 for each piece", () => {
    const $ = list();
    const levels = $("h1, h2, h3, h4").toArray().map((el) => Number(el.tagName.slice(1)));
    expect(levels).toEqual([1, 2, 3, 3, 2, 3]);
  });

  it("prints the group labels in Chinese on a Chinese page", () => {
    const $ = list(sample(), "zh");
    expect(text($, "h1")).toBe(pageText("nav.learn", "zh"));
    expect(text($, "#discoveries > h2")).toBe(pageText("learn.discoveries", "zh"));
  });
});

// ── The routes ───────────────────────────────────────────────────────────────────────────────────

describe("route /learn/[id]", () => {
  it("is static for exactly the loaded pieces, none with no piece loaded, and refuses every other id", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(learnRoute.generateStaticParams().map((p) => p.id).sort()).toEqual([...IDS].sort());
    expect(learnRoute.dynamicParams).toBe(false);
    for (const id of ["nope", "constructor", R2_IDS.issues.special]) {
      await expect(LearnRoute(params({ id }))).rejects.toThrow();
      expect(await learnRoute.generateMetadata(params({ id }))).toEqual({});
    }
    setSiteEnv({ dir: EMPTY_CONTENT_DIR });
    expect(learnRoute.generateStaticParams()).toEqual([]);
    await expect(LearnRoute(params({ id: MALARIA }))).rejects.toThrow();
  });

  it("renders each loaded piece with its one h1", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    for (const id of IDS) {
      const $ = dom(await LearnRoute(params({ id })));
      expect($("h1"), id).toHaveLength(1);
      expect(text($, "h1"), id).toBe(flat(pieceOf(id).title.en));
    }
  });

  it("titles a page by the piece's title, describes it by the first sentence of its text and names its own share image", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    for (const id of IDS) {
      const piece = pieceOf(id);
      const meta = await learnRoute.generateMetadata(params({ id }));
      expect(meta.title, id).toEqual({ absolute: `${piece.title.en} · Unveiling Tracker` });
      expect(meta.description, id).toBe(piece.text.en.split(/(?<=[.!?])\s/)[0]!.replace(/\s+/g, " "));
      expect(meta.openGraph, id).toMatchObject({ url: `/learn/${id}`, type: "article", images: [{ url: `/og/learn/${id}`, width: 1200, height: 630 }] });
      expect(ogPath("learn", id)).toBe(`/og/learn/${id}`);
      expect(meta, id).not.toHaveProperty("alternates");
    }
  });
});

describe("route /learn", () => {
  it("renders the list and names its page and its fallback share image", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(dom(LearnListRoute())("article")).toHaveLength(3);
    const meta = learnListRoute.generateMetadata();
    expect(meta.title).toEqual({ absolute: `${pageText("nav.learn", "en")} · Unveiling Tracker` });
    expect(meta.openGraph).toMatchObject({ url: "/learn", images: [{ url: `/og/issues/${R2_IDS.issues.weekly[1]}` }] });
  });

  it("says empty.learn with nothing loaded", () => {
    setSiteEnv({ dir: EMPTY_CONTENT_DIR });
    expect(flat(dom(LearnListRoute())("p").last().text())).toBe(pageText("empty.learn", "en"));
  });
});

// ── Static and server only ───────────────────────────────────────────────────────────────────────

describe("The Learn code is static and server only", () => {
  const read = (file: string): string => fs.readFileSync(repoPath(file), "utf8");
  const files: [string, string][] = [
    ...sourceFiles("components/learn", /props\.ts$/),
    ...["components/pages/LearnPage.tsx", "components/pages/LearnList.tsx", "app/(en)/learn/page.tsx", "app/(en)/learn/[id]/page.tsx"].map((file): [string, string] => [file, read(file)]),
  ];

  it("has no client component", () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const [file, code] of files) expect(code, file).not.toMatch(/^\s*["']use client["']/m);
  });

  it("the dynamic route awaits its params, declares its static params and sets dynamicParams to false", () => {
    const code = read("app/(en)/learn/[id]/page.tsx");
    expect(code).toMatch(/export\s+const\s+dynamicParams\s*=\s*false/);
    expect(code).toMatch(/export\s+function\s+generateStaticParams/);
    expect(code).toMatch(/await\s+params/);
  });

  it("prints no stored text as markup and no stored address but through ExternalLink", () => {
    for (const [file, code] of files) {
      expect(code, file).not.toMatch(/dangerouslySetInnerHTML/);
      expect(code, file).not.toMatch(/<(?:a|Link)\b[^>]*href=\{[^}]*\.url\b/);
    }
  });
});
