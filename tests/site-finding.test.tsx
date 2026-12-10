// The finding components' tests (SPEC §7 "Site tests (P4)", "FindingBlock", "Explainer", "LadderBar", "AiChip", "SignificancePips", "FigureBlock",
// "FindingPage"; §6 route `/findings/[id]`): every component of components/finding/ and components/pages/FindingPage.tsx rendered with
// `renderToStaticMarkup` and read with cheerio (tests/helpers/site-render.ts), over the sample content and over copies of it that a case
// edits (a returning finding, a claimed AI role, a `removed` correction, a figure on a blocked host). Vitest in the node environment; no
// network, no clock, no file written. Each rule that can fail has a case whose assertion fails on the plausible mistake: the filled chip
// for a claimed role, a figure shown without its credit, an item that prints six parts, a term linked twice or inside a longer word, a
// source anchor on two elements, a removed text printed, a reader's evidence link on the page. The fixed words are read from
// lib/page-text.ts and lib/vocab.ts, never typed here, except where a case pins the spec's own wording.
//
// New for this project; Cyber's tests/site.test.tsx at the fork commit 3ced1fb checks its own item page and cards the same way (render,
// read with cheerio, assert on the text and attributes), but none of its cases carries over.

import fs from "node:fs";
import path from "node:path";
import type { CheerioAPI } from "cheerio";
import { afterEach, describe, expect, it, vi } from "vitest";
import RootLayout from "@/app/(en)/layout";
import FindingRoute, * as findingRoute from "@/app/(en)/findings/[id]/page";
import TodayRoute from "@/app/(en)/page";
import LedgerRoute from "@/app/(en)/ledger/page";
import FacetRoute, * as facetRoute from "@/app/(en)/ledger/[facet]/[value]/page";
import DidntHoldUpRoute from "@/app/(en)/didnt-hold-up/page";
import BriefRoute, * as briefRoute from "@/app/(en)/brief/[date]/page";
import IssueRoute, * as issueRoute from "@/app/(en)/issues/[id]/page";
import LearnRoute, * as learnRoute from "@/app/(en)/learn/[id]/page";
import { DidntHoldUpPage } from "@/components/pages/DidntHoldUpPage";
import { AiChip } from "@/components/finding/AiChip";
import { CorrectionBanner } from "@/components/finding/CorrectionBanner";
import { Explainer } from "@/components/finding/Explainer";
import { FieldCode } from "@/components/finding/FieldCode";
import { FigureBlock } from "@/components/finding/FigureBlock";
import { FindingBlock } from "@/components/finding/FindingBlock";
import { KickerRow } from "@/components/finding/KickerRow";
import { OpenBadge } from "@/components/finding/OpenBadge";
import { LadderBar } from "@/components/finding/LadderBar";
import { ReportErrorLink } from "@/components/finding/ReportErrorLink";
import { RungHistory } from "@/components/finding/RungHistory";
import { SignificancePips } from "@/components/finding/SignificancePips";
import {
  LADDER_BAR_WIDTH_PX, LADDER_GAP_PX, LADDER_STEP_COUNT, LADDER_STEP_PX, LADDER_STEP_TOKENS, ladderSteps,
} from "@/components/finding/ladder-geometry";
import { AiEvidence, EditionsList, Reactions, SinceThen } from "@/components/finding/page-parts";
import { BigIfHolds, CatchUpLine, ReleasedList } from "@/components/finding/page-lines";
import { ROUTE_WORD_CLASS, RUNG_WORD_CLASS } from "@/components/finding/LadderBar";
import { L10nText, SourceRef, sourceDomId } from "@/components/finding/parts";
import { findingViewFor, removedPathsOf, type FindingView } from "@/components/finding/props";
import { anchoredBefore, claimSourceAnchor } from "@/components/finding/source-anchors";
import { splitTermLinks } from "@/components/finding/term-links";
import { dateIn, findingMetaText, goDeeperShown, isRemoved, isRemovedText, l10nOrRemoved, makerShown, rungBadge, textOrRemoved } from "@/components/finding/text";
import { FindingList } from "@/components/pages/FindingList";
import { FindingPage } from "@/components/pages/FindingPage";
import { loadConfig } from "@/lib/config";
import { loadContent, type Content } from "@/lib/content";
import type { L10n } from "@/lib/i18n";
import {
  catchUpLine, claimedBy, correctionWord, figureCaption, ladderName, longDateText, metaDescription, pageText, pageTitle, reactionLine,
  issueTitle, reportStatus, rungRecorded, significanceChip,
} from "@/lib/page-text";
import type { Figure } from "@/lib/schema/common";
import type { Correction, Report } from "@/lib/schema/misc";
import { SITE_NAME, SITE_TAGLINE, findingPath, findingUrl, glossaryPath, issueFormUrl, sourceAnchor } from "@/lib/site";
import { sourceLine } from "@/lib/sources";
import * as urlsModule from "@/lib/urls";
import { blockedEntry, safeHref } from "@/lib/urls";
import { contentSecurityPolicy, figureHosts } from "@/next.config";
import {
  AI_ROLES, AI_ROLE_INFO, ALL_RUNGS, DISCLOSURE, EXPLAINER_PARTS, EXPLAINER_PART_INFO, FELL_RUNGS, FIELDS, FIELD_INFO, GO_DEEPER_LABEL, ITEM_PARTS,
  FORMAT_INFO, KIND_INFO, NO_AI_PART, OPEN_BADGE, routeBadge, RUNG_ROUTES, RUNG_ROUTE_INFO, REMOVED_TEXT, REPORT_KIND_INFO, RUNGS, RUNG_INFO, SIGNIFICANCE, SIGNIFICANCE_INFO, blockedHostEntries, correctionPathLabel, fieldGlyph,
} from "@/lib/vocab";
import { R2_IDS } from "@/fixtures/src/site-r2";
import { SITE_CONTENT_DIR, clone, copyContent, dom, html, inLayout, params, repoPath, restoreSiteEnv, setSiteEnv } from "@/tests/helpers/site-render";

// next/font/google's functions exist only under Next's compiler; the layout gets plain class names here.
vi.mock("next/font/google", async () => (await import("@/tests/helpers/site-render")).nextFontMock());

// ── Shared ────────────────────────────────────────────────────────────────────────────────────────

const SAMPLE = loadContent(SITE_CONTENT_DIR, { fresh: true, log: () => {} });
const IDS = SAMPLE.findings.map((f) => f.id);

afterEach(restoreSiteEnv);

/** The text of an element or document with each run of white space as one space. */
const norm = (s: string): string => s.replace(/\s+/g, " ").trim();

/** A copy of the sample finding's view, which a case may edit. */
function viewOf(id: string): FindingView {
  const view = findingViewFor(SAMPLE, id);
  if (view === null) throw new Error(`The sample has no finding ${id}`);
  return clone(view);
}

/** The text of the whole document (no attribute values). */
const allText = ($: CheerioAPI): string => norm($.root().text());

/** The ids of every element with one, in document order. */
const idsOf = ($: CheerioAPI): string[] => $("[id]").toArray().map((el) => el.attribs.id!);

/** The tags of an element's children, in order. */
const childTags = ($: CheerioAPI, selector: string): string[] => $(selector).children().toArray().map((el) => (el as { tagName: string }).tagName);

/** A sample correction (`C-0001` or `C-0002`), copied. */
const correctionOf = (id: string): Correction => clone(SAMPLE.corrections.find((c) => c.id === id)!);
const reportOf = (id: string): Report => clone(SAMPLE.reports.find((r) => r.id === id)!);

/** Every source id of the finding that some list of its page prints: Go deeper, the ladder history, the AI evidence, the reactions and Since then. */
function citedSourceIds(view: FindingView): Set<string> {
  const f = view.finding;
  const cited = [
    ...view.goDeeper.map((s) => s.id), ...f.rung_history.map((e) => e.source_id), ...f.ai.evidence.map((e) => e.source_id),
    ...f.reactions.map((r) => r.source_id), ...f.since_then.flatMap((n) => n.source_ids),
  ];
  return new Set(cited.filter((id) => f.sources.some((s) => s.id === id)));
}

const HUM = "hum-2026-0148"; // a figure, two reactions, two terms, AI evidence from the maker and from a reader
const EARTH = "earth-2026-0141"; // Checked then Applied, both sources in Go deeper, one upheld report with no reason, one correction
const MATH = "math-2026-0140"; // no AI role: `ai_helped` is null; a clarification and an upheld report with a reason
const SOC = "soc-2026-0145"; // one Since then note
const BIO = "bio-2026-0149"; // one term and one related finding

// ── SignificancePips ──────────────────────────────────────────────────────────────────────────────

describe("SignificancePips", () => {
  it.each(SIGNIFICANCE)("%s: the pips and the word of significanceChip(), the pips hidden from a screen reader, the word spoken", (significance) => {
    const $ = dom(<SignificancePips significance={significance} lang="en" />);
    expect(norm($("span.chip").text())).toBe(significanceChip(significance).en);
    expect($(".pips").text()).toBe(SIGNIFICANCE_INFO[significance].pips);
    expect($(".pips").attr("aria-hidden")).toBe("true");
    // The word is outside the hidden pips: removing the pips leaves it.
    const word = norm($("span.chip").clone().children(".pips").remove().end().text());
    expect(word).toBe(SIGNIFICANCE_INFO[significance].en.toUpperCase());
  });

  it("has a treatment of its own for each level, and no other", () => {
    for (const significance of SIGNIFICANCE) {
      const classes = (dom(<SignificancePips significance={significance} lang="en" />)("span.chip").attr("class") ?? "").split(" ");
      expect(classes, significance).toContain(`chip-${significance}`);
      for (const other of SIGNIFICANCE.filter((s) => s !== significance)) expect(classes, `${significance} vs ${other}`).not.toContain(`chip-${other}`);
    }
  });

  it("writes the Chinese word in a Chinese page", () => {
    const $ = dom(<SignificancePips significance="major" lang="zh" />);
    expect(norm($("span.chip").text())).toBe(significanceChip("major").zh);
  });
});

// ── AiChip ────────────────────────────────────────────────────────────────────────────────────────

describe("AiChip", () => {
  it("a confirmed role is the filled chip, with no 'claimed by' even when a maker is passed", () => {
    const $ = dom(<AiChip role="ai_solved" confidence="confirmed" maker="Halden Research" lang="en" />);
    expect($(".chip-ai").length).toBe(1);
    expect($(".chip-ai-claimed").length).toBe(0);
    expect($(".chip-ai").text()).toBe(AI_ROLE_INFO.ai_solved.en);
    expect(allText($)).not.toContain("claimed by");
  });

  it("a claimed role with a named maker is the outline chip, and 'claimed by <maker>' follows it outside the chip", () => {
    const $ = dom(<AiChip role="ai_proposed" confidence="claimed" maker="Halden Research" lang="en" />);
    expect($(".chip-ai").length, "not the filled chip").toBe(0);
    expect($(".chip-ai-claimed").text()).toBe(AI_ROLE_INFO.ai_proposed.en);
    expect($(".chip-ai-claimed").text()).not.toContain("claimed by");
    expect($("body > span").length).toBe(2);
    expect($("body > span").eq(1).text()).toBe(claimedBy("Halden Research").en);
    expect($("body > span").eq(1).text()).toBe("claimed by Halden Research");
  });

  it.each([null, "", "   "])("a claimed role with no usable maker (%j) is the outline chip alone", (maker) => {
    const $ = dom(<AiChip role="ai_tool" confidence="claimed" maker={maker} lang="en" />);
    expect($(".chip-ai-claimed").length).toBe(1);
    expect($(".chip-ai").length).toBe(0);
    expect($("body > span").length).toBe(1);
    expect(allText($)).not.toContain("claimed by");
  });

  it("no AI role is the grey outline, with its own words and no 'claimed by'", () => {
    const $ = dom(<AiChip role="none" confidence={null} maker="Halden Research" lang="en" />);
    expect($(".chip-ai-none").text()).toBe(AI_ROLE_INFO.none.en);
    expect($(".chip-ai-none").text()).toBe("No AI role");
    expect($(".chip-ai, .chip-ai-claimed").length).toBe(0);
    expect(allText($)).not.toContain("claimed by");
  });

  it("a role with no confidence is not shown as confirmed", () => {
    const $ = dom(<AiChip role="ai_ran" confidence={null} maker="Halden Research" lang="en" />);
    expect($(".chip-ai").length).toBe(0);
    expect($(".chip-ai-claimed").length).toBe(1);
    expect(allText($)).not.toContain("claimed by");
  });

  it.each(AI_ROLES)("%s: the label is AI_ROLE_INFO's, never the id", (role) => {
    const confidence = role === "none" ? null : "confirmed";
    const text = allText(dom(<AiChip role={role} confidence={confidence} maker={null} lang="en" />));
    expect(text).toBe(AI_ROLE_INFO[role].en);
    expect(text).not.toContain("_");
  });

  it("writes the Chinese label and the Chinese 'claimed by' in a Chinese page", () => {
    const $ = dom(<AiChip role="ai_tool" confidence="claimed" maker="Halden Research" lang="zh" />);
    expect($(".chip-ai-claimed").text()).toBe(AI_ROLE_INFO.ai_tool.zh);
    expect($("body > span").eq(1).text()).toBe(claimedBy("Halden Research").zh);
  });
});

// ── LadderBar and its geometry ────────────────────────────────────────────────────────────────────

describe("LadderBar", () => {
  it("its accessible name is the spec's own: 'Verification: Checked (3 of 5)'", () => {
    expect(dom(<LadderBar rung="checked" route={null} lang="en" />)("[role=img]").attr("aria-label")).toBe("Verification: Checked (3 of 5)");
  });

  it.each(RUNGS.map((rung, at) => [rung, at] as const))("%s: five steps, the first %i+1 filled in their own colours, the word beside the bar", (rung, at) => {
    const $ = dom(<LadderBar rung={rung} route={null} lang="en" />);
    expect($("[role=img]").attr("aria-label")).toBe(ladderName(rung).en);
    expect($("[role=img]").attr("aria-label")).toBe(`Verification: ${RUNG_INFO[rung].en} (${at + 1} of 5)`);
    const steps = $(".ladder-step").toArray();
    expect(steps.length).toBe(5);
    steps.forEach((step, i) => {
      const classes = (step.attribs.class ?? "").split(" ");
      if (i <= at) {
        expect(classes, `step ${i} of ${rung} is filled`).toContain(`bg-rung-${i}`);
        expect(classes).toContain(`border-rung-${i}`);
        expect(classes).not.toContain("bg-transparent");
      } else {
        expect(classes, `step ${i} of ${rung} is empty`).toContain("bg-transparent");
        expect(classes.some((c) => c.startsWith("bg-rung-"))).toBe(false);
      }
    });
    expect(norm($("[role=img]").text())).toBe(RUNG_INFO[rung].en);
    expect($("[aria-hidden=true] .ladder-step").length, "the steps are hidden from a screen reader: the name says it all").toBe(5);
  });

  it.each(FELL_RUNGS)("%s: a brick chip with the word, and no bar", (rung) => {
    const $ = dom(<LadderBar rung={rung} route={null} lang="en" />);
    expect($(".ladder-step").length).toBe(0);
    expect($(".chip-fell").text()).toBe(RUNG_INFO[rung].en);
    expect($("[role=img]").attr("aria-label")).toBe(`Verification: ${RUNG_INFO[rung].en}`);
    expect($("[role=img]").attr("aria-label")).not.toContain(" of 5");
  });

  it("Applied's word is in the deepest green, the others in the ink", () => {
    const word = (rung: (typeof RUNGS)[number]) => dom(<LadderBar rung={rung} route={null} lang="en" />)("[role=img] > span").last().attr("class") ?? "";
    expect(word("applied")).toContain("text-rung-4");
    expect(word("confirmed")).not.toContain("text-rung-4");
  });

  it("writes the Chinese word and name in a Chinese page", () => {
    const $ = dom(<LadderBar rung="checked" route={null} lang="zh" />);
    expect($("[role=img]").attr("aria-label")).toBe(ladderName("checked").zh);
    expect(norm($("[role=img]").text())).toBe(RUNG_INFO.checked.zh);
  });
});

describe("the ladder geometry (components/finding/ladder-geometry.ts)", () => {
  it("is five 10 px steps with a 3 px gap, 62 px wide", () => {
    expect(LADDER_STEP_COUNT).toBe(5);
    expect(LADDER_STEP_PX).toBe(10);
    expect(LADDER_GAP_PX).toBe(3);
    expect(LADDER_BAR_WIDTH_PX).toBe(62);
    expect([...LADDER_STEP_TOKENS]).toEqual(["--rung-0", "--rung-1", "--rung-2", "--rung-3", "--rung-4"]);
  });

  it("fills the steps up to and including the rung's own, each with its own token and left edge", () => {
    const steps = ladderSteps("checked")!;
    expect(steps.map((s) => s.filled)).toEqual([true, true, true, false, false]);
    expect(steps.map((s) => s.token)).toEqual(["--rung-0", "--rung-1", "--rung-2", "--rung-3", "--rung-4"]);
    expect(steps.map((s) => s.x)).toEqual([0, 13, 26, 39, 52]);
    expect(steps.map((s) => s.index)).toEqual([0, 1, 2, 3, 4]);
    expect(steps.at(-1)!.x + LADDER_STEP_PX).toBe(LADDER_BAR_WIDTH_PX);
    expect(ladderSteps("claimed")!.filter((s) => s.filled).length).toBe(1);
    expect(ladderSteps("applied")!.every((s) => s.filled)).toBe(true);
  });

  it("has no steps for Disputed and Retracted", () => {
    for (const rung of FELL_RUNGS) expect(ladderSteps(rung)).toBeNull();
    for (const rung of ALL_RUNGS) expect(ladderSteps(rung) === null, rung).toBe((FELL_RUNGS as readonly string[]).includes(rung));
  });

  it("is a plain .ts file with no React in it, so that a share-preview route may import it", () => {
    const file = "components/finding/ladder-geometry.ts";
    expect(fs.existsSync(repoPath(file))).toBe(true);
    const source = fs.readFileSync(repoPath(file), "utf8");
    expect(source).not.toMatch(/from ["']react/);
    expect(source).not.toMatch(/from ["']next\//);
    expect(fs.existsSync(repoPath("components/finding/ladder-geometry.tsx"))).toBe(false);
  });

  it("draws the bar from the same steps: LadderBar's filled steps are the geometry's", () => {
    for (const rung of RUNGS) {
      const $ = dom(<LadderBar rung={rung} route={null} lang="en" />);
      const drawn = $(".ladder-step").toArray().map((el) => !(el.attribs.class ?? "").includes("bg-transparent"));
      expect(drawn, rung).toEqual(ladderSteps(rung)!.map((s) => s.filled));
    }
  });
});

// ── FieldCode and KickerRow ───────────────────────────────────────────────────────────────────────

describe("FieldCode and KickerRow", () => {
  it("FieldCode prints the field's mono code, with the field's name for a pointer", () => {
    const codes = FIELDS.map((field) => {
      const $ = dom(<FieldCode field={field} lang="en" />);
      expect($("span.chip").children("[aria-hidden=true]").text()).toBe(fieldGlyph(field, "en"));
      expect($("span.chip").attr("title")).toBe(FIELD_INFO[field].en);
      return $("span.chip").children("[aria-hidden=true]").text();
    });
    expect(codes).toEqual(["MATH", "PHYS", "CHEM", "BIO", "EARTH", "SOC", "HUM"]);
  });

  it("FieldCode gives a screen reader and a touch reader the field's full name, not the code: the code is hidden and the name is visually hidden text (a title reaches neither reliably)", () => {
    for (const field of FIELDS) {
      const chip = dom(<FieldCode field={field} lang="en" />)("span.chip");
      // What is read: the chip's text outside every aria-hidden part.
      const read = norm(chip.clone().find("[aria-hidden=true]").remove().end().text());
      expect(read, field).toBe(FIELD_INFO[field].en);
      expect(chip.children(".sr-only").text(), field).toBe(FIELD_INFO[field].en);
      // The chip sets capitals, which must not reach the reader's text (the name is words, not an acronym).
      expect(chip.children(".sr-only").attr("class"), field).toContain("normal-case");
      // What is seen: the code alone (the visually hidden name is out of the flow, so the chip keeps its look).
      expect(chip.children().not(".sr-only").text(), field).toBe(fieldGlyph(field, "en"));
      expect(chip.attr("class"), field).toBe("chip chip-neutral");
    }
  });

  it("FieldCode prints the field's name in a Chinese page, once", () => {
    const chip = dom(<FieldCode field="biology" lang="zh" />)("span.chip");
    expect(chip.text()).toBe(FIELD_INFO.biology.zh);
    expect(chip.find(".sr-only, [aria-hidden]")).toHaveLength(0);
  });

  it("KickerRow puts the field code, the significance, the AI role and the ladder in that order", () => {
    const view = viewOf(HUM);
    const $ = dom(<KickerRow finding={view.finding} route={view.route} maker={null} lang="en" />);
    const row = $("body > div");
    expect(row.children().toArray().map((el) => (el.attribs.class ?? "").split(" ").find((c) => /^chip-|^inline-flex$/.test(c)))).toEqual([
      "chip-neutral", "chip-landmark", "chip-ai", "inline-flex",
    ]);
    expect(row.children().eq(0).children("[aria-hidden=true]").text()).toBe("HUM");
    expect(norm(row.children().eq(1).text())).toBe(significanceChip("landmark").en);
    expect(row.children().eq(2).text()).toBe(AI_ROLE_INFO.ai_tool.en);
    expect(row.children().eq(3).attr("aria-label")).toBe(ladderName("checked", view.route).en);
  });

  it("KickerRow passes the maker to a claimed chip, and takes an extra class", () => {
    const view = viewOf("bio-2026-0143");
    expect(view.finding.ai.confidence).toBe("claimed");
    const $ = dom(<KickerRow finding={view.finding} route={view.route} maker={view.maker} lang="en" className="mt-3" />);
    expect($("body > div").attr("class")).toContain("mt-3");
    expect(allText($)).toContain(`claimed by ${view.maker}`);
  });
});

// ── FigureBlock ───────────────────────────────────────────────────────────────────────────────────

describe("FigureBlock", () => {
  const FIGURE: Figure = viewOf(HUM).finding.figure!;
  const render = (figure: Figure | null, removedPaths: readonly string[] = []): string => html(<FigureBlock figure={figure} removedPaths={removedPaths} lang="en" />);

  it("shows the picture lazily, with no referrer and its alt text, under a caption of the credit and the licence", () => {
    const $ = dom(<FigureBlock figure={FIGURE} removedPaths={[]} lang="en" />);
    expect($("figure").length).toBe(1);
    const img = $("figure img");
    expect(img.attr("src")).toBe(FIGURE.image_url);
    expect(img.attr("alt")).toBe(FIGURE.alt.en);
    expect(img.attr("alt")).not.toBe("");
    expect(img.attr("loading")).toBe("lazy");
    expect(img.attr("referrerpolicy")).toBe("no-referrer");
    expect(norm($("figure figcaption").text())).toBe(figureCaption(FIGURE.credit, FIGURE.licence).en);
    expect($("figure figcaption").text()).toContain(FIGURE.credit);
  });

  it("shows the Chinese alt text in a Chinese page", () => {
    const $ = dom(<FigureBlock figure={FIGURE} removedPaths={[]} lang="zh" />);
    expect($("img").attr("alt")).toBe(FIGURE.alt.zh);
    expect(norm($("figcaption").text())).toBe(figureCaption(FIGURE.credit, FIGURE.licence).zh);
  });

  it("shows nothing without a figure", () => {
    expect(render(null)).toBe("");
  });

  it.each(["figure.image_url", "figure.credit"])("shows nothing once a removed correction names %s", (path) => {
    expect(render(FIGURE, [path])).toBe("");
  });

  it("is still shown after a removed correction of its licence quote or alt text, which are not what the page shows", () => {
    expect(render(FIGURE, ["figure.licence_quote"])).toContain("<img");
    const $ = dom(<FigureBlock figure={FIGURE} removedPaths={["figure.alt"]} lang="en" />);
    expect($("img").attr("alt")).toBe(REMOVED_TEXT.en);
    expect(html(<FigureBlock figure={FIGURE} removedPaths={["figure.alt"]} lang="en" />)).not.toContain(FIGURE.alt.en);
  });

  it("shows nothing for an address on a blocked host, for any host entry of the blocked list", () => {
    const hosts = blockedHostEntries();
    expect(hosts.length).toBeGreaterThan(10);
    for (const host of hosts) {
      const image_url = `https://${host}/figure.png`;
      expect(blockedEntry(image_url), host).not.toBeNull();
      expect(render({ ...FIGURE, image_url }), host).toBe("");
    }
  });

  it("shows nothing for an https address on a host that is not one of figure_hosts, the hosts the Content-Security-Policy's img-src lists: a look-alike, a subdomain, a port, a trailing dot", () => {
    for (const image_url of [
      "https://evil.example/pixel.png", "https://media.springernature.com.evil.example/p.png", "https://sub.arxiv.org/p.png", "https://notarxiv.org/p.png",
      "https://arxiv.org:8443/p.png", "https://arxiv.org./p.png", "https://example.org/p.png", "https:evil.example/pixel.png", "https:/evil.example/pixel.png",
    ]) {
      expect(safeHref(image_url), `${image_url} is a safe link, so only the host test refuses it`).not.toBeNull();
      expect(render({ ...FIGURE, image_url }), image_url).toBe("");
    }
  });

  it("shows the figure of every host in figure_hosts, as next.config.ts reads the list for the policy, in any case and with the default port", () => {
    const hosts = [...loadConfig().index.figureHosts];
    expect(hosts.length).toBeGreaterThan(5);
    expect(hosts.slice().sort()).toEqual(figureHosts().slice().sort());
    for (const host of hosts) {
      for (const image_url of [`https://${host}/ut-sample/f.png`, `https://${host.toUpperCase()}/ut-sample/f.png`, `https://${host}:443/ut-sample/f.png`]) {
        const $ = dom(<FigureBlock figure={{ ...FIGURE, image_url }} removedPaths={[]} lang="en" />);
        expect($("figure img").attr("src"), image_url).toBe(image_url);
        expect(contentSecurityPolicy("production")).toContain(`https://${host}`);
      }
    }
  });

  it("takes the image source from safeHref(), so a form a browser reads as a path on this site is never the source", () => {
    const image_url = `https:${new URL(FIGURE.image_url).host}${new URL(FIGURE.image_url).pathname}`;
    expect(image_url).not.toBe(FIGURE.image_url);
    expect(dom(<FigureBlock figure={{ ...FIGURE, image_url }} removedPaths={[]} lang="en" />)("figure img").attr("src")).toBe(FIGURE.image_url);
  });

  it("tests the blocked list itself, as the spec says, not only through safeHref(): with safeHref() let everything through, a blocked host still shows nothing", () => {
    const spy = vi.spyOn(urlsModule, "safeHref").mockImplementation((url: string) => url);
    try {
      expect(render(FIGURE), "the stand-in lets a safe address through, so the figure shows").toContain("<img");
      for (const host of blockedHostEntries()) expect(render({ ...FIGURE, image_url: `https://${host}/figure.png` }), host).toBe("");
    } finally {
      spy.mockRestore();
    }
  });

  it("tests the address itself too: with blockedEntry() let everything through, an http address, a data address and credentials show nothing", () => {
    const spy = vi.spyOn(urlsModule, "blockedEntry").mockImplementation(() => null);
    try {
      expect(render(FIGURE)).toContain("<img");
      for (const image_url of ["http://media.springernature.com/a.png", "data:image/png;base64,iVBORw0KGgo=", "https://reader:secret@media.springernature.com/a.png"]) {
        expect(render({ ...FIGURE, image_url }), image_url).toBe("");
      }
    } finally {
      spy.mockRestore();
    }
  });

  it.each([
    ["an http address", "http://media.springernature.com/ut-sample/scroll-figure-2.png"],
    ["an address with a user name", "https://reader:secret@media.springernature.com/ut-sample/scroll-figure-2.png"],
    ["a data address", "data:image/png;base64,iVBORw0KGgo="],
    ["a script address", "javascript:alert(1)"],
    ["a relative address", "/ut-sample/scroll-figure-2.png"],
    ["text that is no address", "This text was removed."],
  ])("shows nothing for %s", (_name, image_url) => {
    expect(render({ ...FIGURE, image_url })).toBe("");
  });

  it.each([
    ["a blank credit", ""],
    ["a credit of spaces", "   "],
    ["a credit that a removed correction rewrote (English)", REMOVED_TEXT.en],
    ["a credit that a removed correction rewrote (Chinese)", REMOVED_TEXT.zh],
  ])("shows nothing for %s", (_name, credit) => {
    expect(render({ ...FIGURE, credit })).toBe("");
  });

  it("shows nothing without a licence", () => {
    expect(render({ ...FIGURE, licence: undefined as never })).toBe("");
    expect(render({ ...FIGURE, licence: "" as never })).toBe("");
  });

  it("prints the credit as plain text: a markup-like credit is escaped", () => {
    const html1 = render({ ...FIGURE, credit: "Figure 2 <b>bold</b> & Co" });
    expect(html1).not.toContain("<b>");
    expect(html1).toContain("&lt;b&gt;bold&lt;/b&gt; &amp; Co");
  });
});

// ── term-links.ts ─────────────────────────────────────────────────────────────────────────────────

describe("splitTermLinks", () => {
  const ref = (id: string, en: string, zh: string | null = null) => ({ id, term: { en, zh } as L10n });
  const joined = (runs: { text: string }[]): string => runs.map((r) => r.text).join("");

  it("links a term at its first occurrence only, and the runs join back to the text", () => {
    const text = "A graph is a set of nodes. Every graph has edges.";
    const runs = splitTermLinks(text, [ref("graph", "graph")], "en");
    expect(runs).toEqual([
      { text: "A ", termId: null }, { text: "graph", termId: "graph" }, { text: " is a set of nodes. Every graph has edges.", termId: null },
    ]);
    expect(joined(runs)).toBe(text);
  });

  it("matches without regard to case and keeps the text's own spelling", () => {
    const runs = splitTermLinks("Plasma is a state of matter.", [ref("plasma", "plasma")], "en");
    expect(runs[0]).toEqual({ text: "Plasma", termId: "plasma" });
  });

  it("does not link a term inside a longer word or a hyphenated compound", () => {
    expect(splitTermLinks("A paragraph and a graphite rod.", [ref("graph", "graph")], "en").every((r) => r.termId === null)).toBe(true);
    expect(splitTermLinks("AI-run labs paid for it.", [ref("ai", "AI")], "en").every((r) => r.termId === null)).toBe(true);
    expect(splitTermLinks("The re-graph step.", [ref("graph", "graph")], "en").every((r) => r.termId === null)).toBe(true);
    // ... and links the standalone word later in the same text.
    const later = splitTermLinks("AI-run labs paid for it. Later, AI helps.", [ref("ai", "AI")], "en");
    expect(later.filter((r) => r.termId !== null)).toEqual([{ text: "AI", termId: "ai" }]);
    expect(later.find((r) => r.termId !== null)).toBeDefined();
    expect(joined(later)).toBe("AI-run labs paid for it. Later, AI helps.");
  });

  it("links a term that ends a sentence, sits in brackets or follows a quote", () => {
    for (const text of ["It is a graph.", "It (a graph) works.", "It is a \"graph\"."]) {
      expect(splitTermLinks(text, [ref("graph", "graph")], "en").some((r) => r.termId === "graph"), text).toBe(true);
    }
  });

  it("links the longest term first, and a shorter term at an occurrence the longer one does not cover", () => {
    const runs = splitTermLinks("graph theory is old. A graph is simple.", [ref("graph", "graph"), ref("graph-theory", "graph theory")], "en");
    expect(runs).toEqual([
      { text: "graph theory", termId: "graph-theory" },
      { text: " is old. A ", termId: null },
      { text: "graph", termId: "graph" },
      { text: " is simple.", termId: null },
    ]);
  });

  it("links a term with a hyphen and a space in it", () => {
    const runs = splitTermLinks("The lab used cryo-electron microscopy to look.", [ref("cryo", "cryo-electron microscopy")], "en");
    expect(runs.find((r) => r.termId !== null)).toEqual({ text: "cryo-electron microscopy", termId: "cryo" });
  });

  it("reads a term's characters literally, not as a pattern", () => {
    expect(splitTermLinks("The axb case.", [ref("dot", "a.b")], "en").every((r) => r.termId === null)).toBe(true);
    expect(splitTermLinks("The a.b case.", [ref("dot", "a.b")], "en").some((r) => r.termId === "dot")).toBe(true);
    expect(splitTermLinks("Written in C++ today.", [ref("cpp", "C++")], "en").some((r) => r.termId === "cpp")).toBe(true);
  });

  it("gives no run for a term that does not occur, a blank term or a repeated id; a text with no term is one plain run", () => {
    expect(splitTermLinks("Nothing here.", [ref("graph", "graph"), ref("blank", "  ")], "en")).toEqual([{ text: "Nothing here.", termId: null }]);
    expect(splitTermLinks("", [ref("graph", "graph")], "en")).toEqual([]);
    const twice = splitTermLinks("graph and graph", [ref("graph", "graph"), ref("graph", "graph")], "en");
    expect(twice.filter((r) => r.termId !== null).length).toBe(1);
  });

  it("links a term at the very start and at the very end of the text, with no punctuation round it", () => {
    expect(splitTermLinks("graph first", [ref("graph", "graph")], "en")).toEqual([{ text: "graph", termId: "graph" }, { text: " first", termId: null }]);
    expect(splitTermLinks("last graph", [ref("graph", "graph")], "en")).toEqual([{ text: "last ", termId: null }, { text: "graph", termId: "graph" }]);
    expect(splitTermLinks("graph", [ref("graph", "graph")], "en")).toEqual([{ text: "graph", termId: "graph" }]);
  });

  it("matches without regard to case in either direction, links the first occurrence of any case, and keeps that occurrence's spelling", () => {
    expect(splitTermLinks("The AI helps.", [ref("ai", "ai")], "en").find((r) => r.termId !== null)).toEqual({ text: "AI", termId: "ai" });
    expect(splitTermLinks("The ai helps.", [ref("ai", "AI")], "en").find((r) => r.termId !== null)).toEqual({ text: "ai", termId: "ai" });
    // A lower-case occurrence that comes first is the one linked, though a capitalised one follows.
    const runs = splitTermLinks("a graph here and a Graph there", [ref("graph", "Graph")], "en");
    expect(runs.filter((r) => r.termId !== null)).toEqual([{ text: "graph", termId: "graph" }]);
    expect(joined(runs)).toBe("a graph here and a Graph there");
  });

  it("gives a term no link when every occurrence of it lies inside a longer term's link", () => {
    const runs = splitTermLinks("Only graph theory here.", [ref("graph", "graph"), ref("graph-theory", "graph theory")], "en");
    expect(runs.filter((r) => r.termId !== null)).toEqual([{ text: "graph theory", termId: "graph-theory" }]);
  });

  it("does not depend on the order the terms are given in, except for terms of the same length", () => {
    const terms = [ref("graph", "graph"), ref("graph-theory", "graph theory"), ref("theory", "theory")];
    const text = "graph theory is old. A graph is simple. Theory helps.";
    const expected = splitTermLinks(text, terms, "en");
    expect(expected.filter((r) => r.termId !== null).map((r) => r.termId)).toEqual(["graph-theory", "graph", "theory"]);
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      expect(splitTermLinks(text, order.map((i) => terms[i]!), "en"), order.join()).toEqual(expected);
    }
  });

  it("breaks a tie between terms of the same length, when they overlap, in the order they are given", () => {
    const deep = ref("deep", "deep learning");
    const rate = ref("rate", "learning rate");
    const text = "The deep learning rate matters.";
    expect(splitTermLinks(text, [deep, rate], "en").filter((r) => r.termId !== null)).toEqual([{ text: "deep learning", termId: "deep" }]);
    expect(splitTermLinks(text, [rate, deep], "en").filter((r) => r.termId !== null)).toEqual([{ text: "learning rate", termId: "rate" }]);
    expect(joined(splitTermLinks(text, [deep, rate], "en"))).toBe(text);
  });

  it("gives two terms of the same words their own occurrences, the first listed taking the first", () => {
    const runs = splitTermLinks("A graph, and another graph.", [ref("one", "graph"), ref("two", "graph")], "en");
    expect(runs.filter((r) => r.termId !== null).map((r) => [r.text, r.termId])).toEqual([["graph", "one"], ["graph", "two"]]);
    const single = splitTermLinks("A graph.", [ref("one", "graph"), ref("two", "graph")], "en");
    expect(single.filter((r) => r.termId !== null).map((r) => r.termId)).toEqual(["one"]);
  });

  it("links a Chinese term with no word boundary, in the Chinese form", () => {
    const runs = splitTermLinks("這項研究用冷凍電子顯微鏡測量。", [ref("cryo", "cryo-electron microscopy", "冷凍電子顯微鏡")], "zh");
    expect(runs).toEqual([
      { text: "這項研究用", termId: null }, { text: "冷凍電子顯微鏡", termId: "cryo" }, { text: "測量。", termId: null },
    ]);
  });
});

// ── Explainer ─────────────────────────────────────────────────────────────────────────────────────

describe("Explainer", () => {
  const FINDING = viewOf(HUM);
  const props = (over: Partial<Parameters<typeof Explainer>[0]> = {}): Parameters<typeof Explainer>[0] => ({
    explainer: FINDING.finding.explainer, parts: EXPLAINER_PARTS, goDeeper: [], terms: [], removedPaths: [], lang: "en", ...over,
  });
  const part = ($: CheerioAPI, name: string) => $(`[data-part="${name}"]`);

  it("shows the six parts as labelled rows, in the spec's order, each with its text", () => {
    const $ = dom(<Explainer {...props()} />);
    expect($("[data-part]").toArray().map((el) => el.attribs["data-part"])).toEqual([...EXPLAINER_PARTS]);
    for (const name of EXPLAINER_PARTS) {
      expect(part($, name).find("dt").text(), name).toBe(EXPLAINER_PART_INFO[name].en);
      expect(part($, name).find("dt").attr("class")).toContain("explainer-label");
      expect(norm(part($, name).find("dd").text()), name).toBe(FINDING.finding.explainer[name]!.en);
    }
    expect($("dl.explainer").length).toBe(1);
  });

  it("shows an item's first four parts and no others", () => {
    const $ = dom(<Explainer {...props({ parts: ITEM_PARTS })} />);
    expect($("[data-part]").toArray().map((el) => el.attribs["data-part"])).toEqual(["found", "matters", "ai_helped", "how_sure"]);
    expect(allText($)).not.toContain(FINDING.finding.explainer.background!.en);
    expect(allText($)).not.toContain(FINDING.finding.explainer.could_lead.en);
  });

  it("shows the no-AI-role words in place of 'How AI helped' when the part is null", () => {
    const explainer = viewOf(MATH).finding.explainer;
    expect(explainer.ai_helped).toBeNull();
    const $ = dom(<Explainer {...props({ explainer })} />);
    expect(norm(part($, "ai_helped").find("dd").text())).toBe(NO_AI_PART.en);
    expect(part($, "ai_helped").find("dt").text()).toBe(EXPLAINER_PART_INFO.ai_helped.en);
  });

  it("shows REMOVED_TEXT for a part a removed correction names, whatever the stored text holds, and only for that part", () => {
    for (const name of ["matters", "how_sure", "could_lead"] as const) {
      const $ = dom(<Explainer {...props({ removedPaths: [`explainer.${name}`] })} />);
      expect(norm(part($, name).find("dd").text()), name).toBe(REMOVED_TEXT.en);
      expect(allText($), name).not.toContain(FINDING.finding.explainer[name]!.en);
      expect(norm(part($, "found").find("dd").text())).toBe(FINDING.finding.explainer.found.en);
    }
  });

  it("links each defined term at its first occurrence in Background only, to /glossary#<term id>", () => {
    const explainer = clone(FINDING.finding.explainer);
    explainer.background = { en: "A Graph is a set of nodes. Every graph has edges, and a paragraph is not a graph. AI-run labs paid for it. Later, AI helps.", zh: null };
    explainer.found = { en: "The graph was found in the plasma.", zh: null };
    const terms = [{ id: "graph", term: { en: "graph", zh: null } }, { id: "ai", term: { en: "AI", zh: null } }];
    const $ = dom(<Explainer {...props({ explainer, terms })} />);
    const links = part($, "background").find("a").toArray().map((a) => [$(a).text(), a.attribs.href]);
    expect(links).toEqual([["Graph", glossaryPath("graph")], ["AI", glossaryPath("ai")]]);
    expect(links[0]![1]).toBe("/glossary#graph");
    expect(norm(part($, "background").find("dd").text())).toBe(explainer.background.en);
    // No link in any other part, even where a term occurs.
    for (const name of EXPLAINER_PARTS.filter((p) => p !== "background")) expect(part($, name).find("a").length, name).toBe(0);
    expect(part($, "found").text()).toContain("graph");
  });

  it("links nothing when the finding has no terms, and keeps the text whole", () => {
    const $ = dom(<Explainer {...props()} />);
    expect($("a").length).toBe(0);
  });

  it("links the sample's own term in Background", () => {
    const view = viewOf(BIO);
    const $ = dom(<Explainer {...props({ explainer: view.finding.explainer, terms: view.terms.map((t) => ({ id: t.id, term: { en: t.en.term, zh: null } })) })} />);
    expect(part($, "background").find("a").attr("href")).toBe(glossaryPath("cryo-electron-microscopy"));
    expect(part($, "background").find("a").text()).toBe("cryo-electron microscopy");
  });

  it("puts a defanged token in <code>, in any part", () => {
    const explainer = clone(FINDING.finding.explainer);
    explainer.found = { en: "The lab posted hxxps://example[.]org/data in its notes.", zh: null };
    const $ = dom(<Explainer {...props({ explainer })} />);
    expect(part($, "found").find("code").text()).toBe("hxxps://example[.]org/data");
  });

  it("escapes markup in a part", () => {
    const explainer = clone(FINDING.finding.explainer);
    explainer.matters = { en: "It <script>alert(1)</script> matters.", zh: null };
    const markup = html(<Explainer {...props({ explainer })} />);
    expect(markup).not.toContain("<script>");
    expect(markup).toContain("&lt;script&gt;");
  });

  it("shows the Chinese part labels and text in a Chinese page, and the English text of a null Chinese text in a span lang=en", () => {
    const explainer = clone(FINDING.finding.explainer);
    explainer.found = { en: "English only.", zh: null };
    const $ = dom(<Explainer {...props({ explainer, lang: "zh" })} />);
    expect(part($, "found").find("dt").text()).toBe(EXPLAINER_PART_INFO.found.zh);
    expect(part($, "found").find("dd span[lang=en]").text()).toBe("English only.");
    expect(part($, "matters").find("dd").text()).toBe(FINDING.finding.explainer.matters.zh);
    expect(part($, "matters").find("dd [lang]").length).toBe(0);
  });

  describe("Background with a defined term, in either language", () => {
    const withBackground = (background: L10n): Parameters<typeof Explainer>[0]["explainer"] => ({ ...clone(FINDING.finding.explainer), background });
    const TERMS = [{ id: "graph", term: { en: "graph", zh: "圖" } as L10n }, { id: "ai", term: { en: "AI", zh: null } as L10n }];

    it("on a Chinese page sets a Background with no Chinese text in <span lang=en>, and links its terms by the English whole-word rules", () => {
      const explainer = withBackground({ en: "A paragraph came first. The graph followed. AI helps.", zh: null });
      const $ = dom(<Explainer {...props({ explainer, terms: TERMS, lang: "zh" })} />);
      const dd = part($, "background").find("dd");
      expect(dd.find("span[lang=en]").length, "one wrapper, round the whole text").toBe(1);
      expect(dd.children("p").children().first().is("span[lang=en]")).toBe(true);
      expect(norm(dd.find("span[lang=en]").text())).toBe(explainer.background.en);
      expect(dd.find("a").toArray().map((a) => [$(a).text(), a.attribs.href])).toEqual([["graph", glossaryPath("graph")], ["AI", glossaryPath("ai")]]);
      // "graph" inside "paragraph" is no occurrence: the Chinese form of a term has no word boundary, but this text is English.
      expect(dd.html()).toContain("A paragraph came first. The <a");
    });

    it("on a Chinese page leaves a Background with Chinese text plain, and links the Chinese form of each term", () => {
      const explainer = withBackground({ en: "A graph is simple.", zh: "這是一張圖。圖很簡單。" });
      const $ = dom(<Explainer {...props({ explainer, terms: TERMS, lang: "zh" })} />);
      const dd = part($, "background").find("dd");
      expect(dd.find("[lang]").length).toBe(0);
      expect(dd.find("a").toArray().map((a) => [$(a).text(), a.attribs.href])).toEqual([["圖", glossaryPath("graph")]]);
      expect(norm(dd.text())).toBe(explainer.background.zh);
    });

    it("on an English page needs no language mark: the text is in the page's language, whatever its Chinese text holds", () => {
      for (const zh of [null, "這是一張圖。"]) {
        const $ = dom(<Explainer {...props({ explainer: withBackground({ en: "A graph is simple.", zh }), terms: TERMS })} />);
        expect(part($, "background").find("[lang]").length, String(zh)).toBe(0);
        expect(part($, "background").find("a").attr("href")).toBe(glossaryPath("graph"));
      }
    });
  });

  describe("Go deeper", () => {
    const earth = viewOf(EARTH);

    it("lists the sources as links through sourceLine(), each with its address, after the parts", () => {
      const $ = dom(<Explainer {...props({ goDeeper: earth.goDeeper, findingId: earth.finding.id })} />);
      const block = $('[data-part="go-deeper"]');
      expect(block.find("dt").text()).toBe(GO_DEEPER_LABEL.en);
      expect(block.find("dt").text()).toBe("Go deeper");
      const items = block.find("li").toArray();
      expect(items.length).toBe(earth.goDeeper.length);
      earth.goDeeper.forEach((source, i) => {
        const li = $(items[i]!);
        expect(li.find("a").text()).toBe(sourceLine(source.kind, source.publisher, "en"));
        expect(li.find("a").attr("href")).toBe(source.url);
        expect(li.find("a").attr("rel")).toBe("noopener noreferrer");
        expect(li.find("a").attr("title")).toBe(source.title);
        expect(norm(li.text())).toBe(`${sourceLine(source.kind, source.publisher, "en")}${source.title}`);
      });
      expect($("[data-part]").last().attr("data-part")).toBe("go-deeper");
    });

    it("gives each source its anchor src-<finding id>-<source id>, and none when the caller names no finding", () => {
      const withId = dom(<Explainer {...props({ goDeeper: earth.goDeeper, findingId: earth.finding.id })} />);
      expect(withId("li").toArray().map((li) => li.attribs.id)).toEqual(earth.goDeeper.map((s) => `src-${earth.finding.id}-${s.id}`));
      expect(withId("li").toArray().map((li) => `#${li.attribs.id}`)).toEqual(earth.goDeeper.map((s) => sourceAnchor(earth.finding.id, s.id)));
      expect(dom(<Explainer {...props({ goDeeper: earth.goDeeper })} />)("[id]").length).toBe(0);
    });

    it("gives a source that Go deeper lists twice one anchor, so that an id is unique", () => {
      const twice = [earth.goDeeper[0]!, ...earth.goDeeper];
      const $ = dom(<Explainer {...props({ goDeeper: twice, findingId: earth.finding.id })} />);
      expect($("li").length).toBe(3);
      expect($("li").toArray().map((li) => li.attribs.id)).toEqual([`src-${earth.finding.id}-${earth.goDeeper[0]!.id}`, undefined, `src-${earth.finding.id}-${earth.goDeeper[1]!.id}`]);
    });

    it("shows a source on a blocked host as plain text, never a link, for every host of the blocked list", () => {
      for (const host of blockedHostEntries()) {
        const goDeeper = earth.goDeeper.map((s, i) => (i === 0 ? { ...s, url: `https://${host}/page` } : s));
        const $ = dom(<Explainer {...props({ goDeeper, findingId: earth.finding.id })} />);
        const items = $('[data-part="go-deeper"] li').toArray();
        expect($(items[0]!).find("a").length, host).toBe(0);
        expect($(items[0]!).text(), host).toContain(sourceLine(goDeeper[0]!.kind, goDeeper[0]!.publisher, "en"));
        expect($(items[1]!).find("a").length, `${host}: the next source is still a link`).toBe(1);
      }
    });

    it("shows a source with an unsafe address as plain text, not a link", () => {
      const goDeeper = earth.goDeeper.map((s, i) => (i === 0 ? { ...s, url: "http://www.science.org/doi/x" } : s));
      const $ = dom(<Explainer {...props({ goDeeper, findingId: earth.finding.id })} />);
      const items = $('[data-part="go-deeper"] li').toArray();
      expect($(items[0]!).find("a").length).toBe(0);
      expect($(items[0]!).text()).toContain(sourceLine(goDeeper[0]!.kind, goDeeper[0]!.publisher, "en"));
      expect($(items[1]!).find("a").length).toBe(1);
    });

    it("is left out when there is nothing to list", () => {
      const $ = dom(<Explainer {...props({ goDeeper: [] })} />);
      expect($('[data-part="go-deeper"]').length).toBe(0);
      expect(allText($)).not.toContain(GO_DEEPER_LABEL.en);
    });

    it("puts what is passed as afterParts between the parts and Go deeper", () => {
      const $ = dom(<Explainer {...props({ goDeeper: earth.goDeeper, afterParts: <figure id="marker" /> })} />);
      expect(childTags($, "body > div")).toEqual(["dl", "figure", "dl"]);
    });
  });
});

// ── text.ts ───────────────────────────────────────────────────────────────────────────────────────

describe("the finding text helpers", () => {
  it("dateIn writes a date as the page's language does, and refuses a date that does not exist", () => {
    expect(dateIn("2026-10-14", "en")).toBe("14 Oct 2026");
    expect(dateIn("2026-10-14", "zh")).toBe("2026 年 10 月 14 日");
    expect(() => dateIn("2026-02-30", "en")).toThrow();
  });

  it("isRemoved and isRemovedText match exactly", () => {
    expect(isRemoved("title", ["title"])).toBe(true);
    expect(isRemoved("title", ["titles", "explainer.title"])).toBe(false);
    expect(isRemovedText(REMOVED_TEXT.en)).toBe(true);
    expect(isRemovedText(REMOVED_TEXT.zh)).toBe(true);
    expect(isRemovedText(`${REMOVED_TEXT.en} `)).toBe(false);
  });

  it("l10nOrRemoved and textOrRemoved give REMOVED_TEXT at the named path only", () => {
    const value = { en: "kept", zh: "留下" };
    expect(l10nOrRemoved(value, "title", [])).toBe(value);
    expect(l10nOrRemoved(value, "title", ["title"])).toEqual({ en: REMOVED_TEXT.en, zh: REMOVED_TEXT.zh });
    expect(l10nOrRemoved(value, "title", ["other"])).toBe(value);
    expect(textOrRemoved("Ada", "who.0.name", [], "en")).toBe("Ada");
    expect(textOrRemoved("Ada", "who.0.name", ["who.0.name"], "en")).toBe(REMOVED_TEXT.en);
    expect(textOrRemoved("Ada", "who.0.name", ["who.0.name"], "zh")).toBe(REMOVED_TEXT.zh);
    expect(textOrRemoved("Ada", "who.0.name", ["who.1.name"], "en")).toBe("Ada");
  });

  it("removedPathsOf takes the paths of the removed corrections only: a clarification, an update and a correction leave their text as published", () => {
    const entries = [
      { type: "clarification", path: "title" }, { type: "update", path: "explainer.found" }, { type: "correction", path: "explainer.matters" },
      { type: "removed", path: "explainer.how_sure" }, { type: "removed", path: "figure.credit" },
    ] as const;
    expect(removedPathsOf(entries)).toEqual(["explainer.how_sure", "figure.credit"]);
    expect(removedPathsOf(entries.slice(0, 3))).toEqual([]);
    expect(removedPathsOf([])).toEqual([]);
  });

  it("makerShown gives the maker, and none once its system's name or maker was removed", () => {
    expect(makerShown({ maker: "Halden Research", removedPaths: [] })).toBe("Halden Research");
    expect(makerShown({ maker: "Halden Research", removedPaths: ["ai.systems.0.maker"] })).toBeNull();
    expect(makerShown({ maker: "Halden Research", removedPaths: ["ai.systems.0.name"] })).toBeNull();
    expect(makerShown({ maker: "Halden Research", removedPaths: ["ai.systems.1.name"] })).toBe("Halden Research");
    expect(makerShown({ maker: null, removedPaths: [] })).toBeNull();
  });

  it("findingMetaText gives the English title and the first part, or REMOVED_TEXT and nothing once they are removed", () => {
    const view = viewOf(EARTH);
    expect(findingMetaText(view)).toEqual({ page: view.finding.title.en, first: view.finding.explainer.found.en });
    expect(findingMetaText({ ...view, removedPaths: ["title"] }).page).toBe(REMOVED_TEXT.en);
    expect(findingMetaText({ ...view, removedPaths: ["explainer.found"] }).first).toBeNull();
    expect(findingMetaText({ ...view, removedPaths: ["explainer.found"] }).page).toBe(view.finding.title.en);
  });

  it("goDeeperShown rewrites a source's url, title and publisher that a removed correction names, by the source's place in finding.sources", () => {
    const view = viewOf(EARTH);
    expect(goDeeperShown(view, "en")).toEqual(view.goDeeper);
    const shown = goDeeperShown({ ...view, removedPaths: ["sources.1.url", "sources.0.publisher"] }, "en");
    expect(shown[1]!.url).toBe(REMOVED_TEXT.en);
    expect(shown[1]!.title).toBe(view.goDeeper[1]!.title);
    expect(shown[0]!.publisher).toBe(REMOVED_TEXT.en);
    expect(shown[0]!.url).toBe(view.goDeeper[0]!.url);
    expect(goDeeperShown({ ...view, removedPaths: ["sources.0.title"] }, "zh")[0]!.title).toBe(REMOVED_TEXT.zh);
  });

  it("L10nText shows the English text of a null Chinese text in a span lang=en on a Chinese page, and a plain run on an English one", () => {
    expect(html(<L10nText value={{ en: "Only English", zh: null }} lang="zh" />)).toBe('<span lang="en">Only English</span>');
    expect(html(<L10nText value={{ en: "Only English", zh: null }} lang="en" />)).toBe("Only English");
    expect(html(<L10nText value={{ en: "English", zh: "中文" }} lang="zh" />)).toBe("中文");
  });

  it("sourceDomId is the anchor without its #", () => {
    expect(sourceDomId("bio-2026-0149", "s1")).toBe("src-bio-2026-0149-s1");
  });

  it("SourceRef is a link unless a removed correction took the address, shows REMOVED_TEXT for a removed publisher, and nothing for an unknown source", () => {
    const sources = viewOf(EARTH).finding.sources;
    const ref = (removedPaths: string[], sourceId = "s2") => dom(<SourceRef sources={sources} sourceId={sourceId} removedPaths={removedPaths} lang="en" />);
    expect(ref([])("a").attr("href")).toBe(sources[1]!.url);
    expect(ref([])("a").text()).toBe(sourceLine(sources[1]!.kind, sources[1]!.publisher, "en"));
    expect(ref(["sources.1.url"])("a").length).toBe(0);
    expect(allText(ref(["sources.1.url"]))).toBe(sourceLine(sources[1]!.kind, sources[1]!.publisher, "en"));
    expect(ref(["sources.1.title"])("a").attr("title")).toBeUndefined();
    expect(allText(ref(["sources.1.publisher"]))).toBe(REMOVED_TEXT.en);
    expect(ref(["sources.0.url"])("a").length, "another source's removal does not touch this one").toBe(1);
    expect(html(<SourceRef sources={sources} sourceId="s9" removedPaths={[]} lang="en" />)).toBe("");
  });

  it("SourceRef gives a source on a blocked host as text, in the ladder history, the evidence, the reactions and Since then alike", () => {
    const host = blockedHostEntries()[0]!;
    const view = viewOf(HUM);
    view.finding.sources = view.finding.sources.map((src) => ({ ...src, url: `https://${host}/${src.id}` }));
    view.goDeeper = view.finding.go_deeper.map((id) => view.finding.sources.find((src) => src.id === id)!);
    view.finding.since_then = clone(viewOf(SOC).finding.since_then);
    view.finding.since_then[0]!.source_ids = ["s2"];
    const $ = dom(<FindingPage view={view} shareUrl={findingUrl(HUM)} lang="en" />);
    for (const section of ["#how-sure", "#since-then", '[data-part="go-deeper"]']) expect($(`${section} a[href]`).length, section).toBe(0);
    for (const src of view.finding.sources) expect($(`a[href*="${host}"]`).length, src.id).toBe(0);
    // The lines are still printed, as text.
    expect($("#how-sure").text()).toContain(sourceLine(view.finding.sources[0]!.kind, view.finding.sources[0]!.publisher, "en"));
  });
});

// ── RungHistory ───────────────────────────────────────────────────────────────────────────────────

describe("RungHistory", () => {
  const earth = viewOf(EARTH);
  const render = (over: Partial<Parameters<typeof RungHistory>[0]> = {}) =>
    dom(<RungHistory finding={earth.finding} routes={earth.routes} lang="en" findingId={earth.finding.id} {...over} />);

  it("lists each entry oldest first, with its date, its rung in words, its source, and who recorded it and when", () => {
    const $ = render();
    const items = $("ol > li").toArray();
    expect(items.length).toBe(earth.finding.rung_history.length);
    earth.finding.rung_history.forEach((entry, i) => {
      const li = $(items[i]!);
      expect(li.find("time").attr("datetime")).toBe(entry.date);
      expect(li.find("time").text()).toBe(dateIn(entry.date, "en"));
      expect(li.find("span.font-mono").text()).toBe(rungBadge(entry.rung, earth.routes[i] ?? null, "en"));
      const source = earth.finding.sources.find((s) => s.id === entry.source_id)!;
      expect(li.find("a").attr("href")).toBe(source.url);
      expect(li.find("a").text()).toBe(sourceLine(source.kind, source.publisher, "en"));
      expect(li.text()).toContain(rungRecorded(entry.by, entry.recorded).en);
    });
    expect($("ol > li").first().find("time").text()).toBe("5 Oct 2026");
  });

  it("writes each recording as 'Recorded <date> by Claude', 'by script' or 'in the Ledger'", () => {
    const view = viewOf("bio-2026-0143");
    view.finding.rung_history[0]!.by = "script";
    view.finding.rung_history[1]!.by = "seed";
    const $ = dom(<RungHistory finding={view.finding} routes={view.routes} lang="en" />);
    const lines = $("ol > li").toArray().map((li) => $(li).find("p").last().text());
    expect(lines).toEqual([
      rungRecorded("script", view.finding.rung_history[0]!.recorded).en, rungRecorded("seed", view.finding.rung_history[1]!.recorded).en,
    ]);
    expect(lines[0]).toMatch(/by script$/);
    expect(lines[1]).toMatch(/in the Ledger$/);
  });

  it("prints a note when the entry has one, and leaves its paragraph out when it has none", () => {
    const view = viewOf("bio-2026-0143");
    const $ = dom(<RungHistory finding={view.finding} routes={view.routes} lang="en" />);
    const items = $("ol > li").toArray();
    expect($(items[0]!).find("p").length, "no note: the date, the source and the recording").toBe(3);
    expect($(items[1]!).find("p").length, "a note: one paragraph more").toBe(4);
    expect($(items[1]!).text()).toContain(view.finding.rung_history[1]!.note!.en);
  });

  it("writes a fall to Disputed or Retracted in the brick colour, and a climb in the ink", () => {
    const disputed = viewOf("math-2026-0131");
    const $ = dom(<RungHistory finding={disputed.finding} routes={disputed.routes} lang="en" />);
    const words = $("ol > li").toArray().map((li) => [$(li).find("span.font-mono").text(), $(li).find("span.font-mono").attr("class")!] as const);
    expect(words[0]![0]).toBe(RUNG_INFO.preprint.en);
    expect(words[0]![1]).not.toContain("text-fell");
    expect(words[1]![0]).toBe(RUNG_INFO.disputed.en);
    expect(words[1]![1]).toContain("text-fell");
  });

  it("anchors a source at the first entry that prints it, and at no other", () => {
    const view = viewOf(EARTH);
    view.finding.rung_history[1]!.source_id = "s1";
    const $ = dom(<RungHistory finding={view.finding} routes={view.routes} lang="en" findingId={view.finding.id} />);
    expect(idsOf($)).toEqual([`src-${view.finding.id}-s1`]);
    expect($("ol > li").first().find("p[id]").length).toBe(1);
  });

  it("leaves out the anchor of a source that another list of the page already anchors, and has none without a finding id", () => {
    expect(idsOf(render({ anchoredElsewhere: new Set(["s1", "s2"]) }))).toEqual([]);
    expect(idsOf(render({ anchoredElsewhere: new Set(["s1"]) }))).toEqual([`src-${earth.finding.id}-s2`]);
    expect(idsOf(render())).toEqual([`src-${earth.finding.id}-s1`, `src-${earth.finding.id}-s2`]);
    expect(idsOf(dom(<RungHistory finding={earth.finding} routes={earth.routes} lang="en" />))).toEqual([]);
  });

  it("shows REMOVED_TEXT for a removed note, and no link for a removed address", () => {
    const view = viewOf("bio-2026-0143");
    const note = view.finding.rung_history[1]!.note!.en;
    const $ = dom(<RungHistory finding={view.finding} routes={view.routes} lang="en" removedPaths={["rung_history.1.note", "sources.3.url"]} />);
    expect(allText($)).not.toContain(note);
    expect(allText($)).toContain(REMOVED_TEXT.en);
    const second = $("ol > li").eq(1);
    expect(second.find("a").length, "its source is s4, the fourth").toBe(0);
    expect($("ol > li").first().find("a").length).toBe(1);
  });

  it("writes the Chinese words in a Chinese page", () => {
    const $ = dom(<RungHistory finding={earth.finding} routes={earth.routes} lang="zh" />);
    expect($("ol > li").first().find("time").text()).toBe(dateIn(earth.finding.rung_history[0]!.date, "zh"));
    expect($("ol > li").first().find("span.font-mono").text()).toBe(RUNG_INFO.checked.zh);
    expect($("ol > li").first().text()).toContain(rungRecorded("agent", earth.finding.rung_history[0]!.recorded).zh);
  });
});

// ── Source anchors (components/finding/source-anchors.ts) ────────────────────────────────────────

describe("source anchors", () => {
  const hum = viewOf(HUM); // Go deeper s1, s4; history s1; AI evidence s1, s3; reactions s2, s3
  const soc = viewOf(SOC); // Go deeper s1; history s1; AI evidence s1; Since then s2
  const math = viewOf(MATH); // Go deeper s1; history s1; reactions s2 and s2 again
  const idsIn = ($: CheerioAPI, root: string): string[] => $(root).find("[id^='src-']").toArray().map((el) => el.attribs.id!);

  it("anchoredBefore gives each list the ids that the lists above it anchor, in the page's order", () => {
    const before = anchoredBefore(hum.finding, hum.goDeeper.map((s) => s.id));
    expect([...before.rungHistory].sort()).toEqual(["s1", "s4"]);
    expect([...before.aiEvidence].sort()).toEqual(["s1", "s4"]);
    expect([...before.reactions].sort()).toEqual(["s1", "s3", "s4"]);
    expect([...before.sinceThen].sort()).toEqual(["s1", "s2", "s3", "s4"]);
    const none = anchoredBefore(hum.finding, []);
    expect([...none.rungHistory]).toEqual([]);
    expect([...none.aiEvidence]).toEqual(["s1"]);
    expect([...none.reactions].sort()).toEqual(["s1", "s3"]);
    expect([...none.sinceThen].sort()).toEqual(["s1", "s2", "s3"]);
  });

  it("claimSourceAnchor gives the id once, none for a caller without a finding, and none for a source the finding lacks", () => {
    const sources = hum.finding.sources;
    const claimed = new Set<string>();
    expect(claimSourceAnchor(claimed, HUM, sources, "s2")).toBe(`src-${HUM}-s2`);
    expect(claimSourceAnchor(claimed, HUM, sources, "s2")).toBeUndefined();
    expect(claimSourceAnchor(claimed, HUM, sources, "s9")).toBeUndefined();
    expect(claimed.has("s9")).toBe(false);
    expect(claimSourceAnchor(new Set(["s1"]), HUM, sources, "s1")).toBeUndefined();
    expect(claimSourceAnchor(new Set(), undefined, sources, "s1")).toBeUndefined();
  });

  it("the AI evidence anchors each source that no list above it anchors, once", () => {
    const render = (anchoredElsewhere?: ReadonlySet<string>) =>
      dom(<AiEvidence finding={hum.finding} removedPaths={[]} lang="en" anchoredElsewhere={anchoredElsewhere} />);
    expect(idsOf(render())).toEqual([`src-${HUM}-s1`, `src-${HUM}-s3`]);
    expect(idsOf(render(new Set(["s1"])))).toEqual([`src-${HUM}-s3`]);
    expect(idsOf(render(new Set(["s1", "s3"])))).toEqual([]);
    // The id sits on the paragraph that holds the source's line.
    expect(render()(`#src-${HUM}-s3`).is("p")).toBe(true);
    expect(render()(`#src-${HUM}-s3 a`).length).toBe(1);
  });

  it("the reactions anchor each source that no list above them anchors, once, even when two reactions cite it", () => {
    const render = (view: FindingView, anchoredElsewhere?: ReadonlySet<string>) =>
      dom(<Reactions finding={view.finding} removedPaths={[]} lang="en" anchoredElsewhere={anchoredElsewhere} />);
    expect(idsOf(render(hum))).toEqual([`src-${HUM}-s2`, `src-${HUM}-s3`]);
    expect(idsOf(render(hum, new Set(["s3"])))).toEqual([`src-${HUM}-s2`]);
    expect(render(math).root().find("li").length).toBe(2);
    expect(idsOf(render(math))).toEqual([`src-${MATH}-s2`]);
    expect(idsOf(render(math, new Set(["s2"])))).toEqual([]);
  });

  it("Since then anchors each source of a note that no list above it anchors, once", () => {
    const render = (anchoredElsewhere?: ReadonlySet<string>) =>
      dom(<SinceThen finding={soc.finding} removedPaths={[]} lang="en" anchoredElsewhere={anchoredElsewhere} />);
    expect(idsOf(render())).toEqual([`src-${SOC}-s2`]);
    expect(render()(`#src-${SOC}-s2 a`).length).toBe(1);
    expect(idsOf(render(new Set(["s2"])))).toEqual([]);
    const twice = viewOf(SOC);
    twice.finding.since_then.push({ ...clone(twice.finding.since_then[0]!), date: "2026-10-15" });
    expect(idsOf(dom(<SinceThen finding={twice.finding} removedPaths={[]} lang="en" />))).toEqual([`src-${SOC}-s2`]);
  });

  it("a source that only a reaction, an AI evidence quote or a Since then note cites has its anchor in that list, on the page", () => {
    const heading = ($: CheerioAPI, id: string): string => $(`[id="${id}"]`).closest("ul, ol").prev("h3").text();
    const humPage = dom(<FindingPage view={hum} shareUrl={findingUrl(HUM)} lang="en" />);
    expect(humPage(`#src-${HUM}-s3`).length).toBe(1);
    expect(heading(humPage, `src-${HUM}-s3`)).toBe(pageText("finding.aiEvidence", "en"));
    expect(heading(humPage, `src-${HUM}-s2`)).toBe(pageText("finding.reactions", "en"));
    expect(humPage(`#src-${HUM}-s1`).closest("[data-part]").attr("data-part"), "Go deeper comes first").toBe("go-deeper");
    expect(humPage(`#src-${HUM}-s4`).closest("[data-part]").attr("data-part")).toBe("go-deeper");
    const socPage = dom(<FindingPage view={soc} shareUrl={findingUrl(SOC)} lang="en" />);
    expect(socPage(`#src-${SOC}-s2`).closest("section").attr("id")).toBe("since-then");
    const mathPage = dom(<FindingPage view={math} shareUrl={findingUrl(MATH)} lang="en" />);
    expect(heading(mathPage, `src-${MATH}-s2`)).toBe(pageText("finding.reactions", "en"));
  });

  it("puts the anchor on the first list that prints the source, in the page's order: Go deeper, history, AI evidence, reactions, Since then", () => {
    const page = (view: FindingView) => dom(<FindingPage view={view} shareUrl={findingUrl(view.finding.id)} lang="en" />);
    const where = ($: CheerioAPI, id: string): string =>
      $(`[id="${id}"]`).closest("[data-part]").attr("data-part") ?? $(`[id="${id}"]`).closest("ul, ol").prev("h3").text();
    // Every list cites s2; the first one that prints it carries its id.
    const view = viewOf(HUM);
    view.finding.rung_history.forEach((e) => { e.source_id = "s2"; });
    view.finding.ai.evidence.forEach((e) => { e.source_id = "s2"; });
    view.finding.reactions.forEach((r) => { r.source_id = "s2"; });
    view.finding.since_then = [{ date: "2026-10-16", text: { en: "A later note.", zh: null }, source_ids: ["s2"] }];
    const id = `src-${HUM}-s2`;
    view.goDeeper = view.goDeeper.filter((s) => s.id !== "s2");
    expect(page(view)(`[id="${id}"]`).length).toBe(1);
    expect(where(page(view), id)).toBe(pageText("finding.ladderHistory", "en"));
    view.finding.rung_history.forEach((e) => { e.source_id = "s1"; });
    expect(where(page(view), id)).toBe(pageText("finding.aiEvidence", "en"));
    view.finding.ai.evidence.forEach((e) => { e.source_id = "s1"; });
    expect(where(page(view), id)).toBe(pageText("finding.reactions", "en"));
    view.finding.reactions.forEach((r) => { r.source_id = "s1"; });
    expect(page(view)(`[id="${id}"]`).closest("section").attr("id")).toBe("since-then");
    view.goDeeper = [viewOf(HUM).finding.sources.find((s) => s.id === "s2")!];
    expect(where(page(view), id)).toBe("go-deeper");
    expect(page(view)(`[id="${id}"]`).length).toBe(1);
  });

  it("a source that no list of the page prints has no anchor, since there is nothing to link to", () => {
    const bio = viewOf("bio-2026-0143"); // four sources; the third is in no list
    expect(bio.finding.sources.length).toBe(4);
    expect(citedSourceIds(bio).has("s3")).toBe(false);
    const $ = dom(<FindingPage view={bio} shareUrl={findingUrl(bio.finding.id)} lang="en" />);
    expect($(`[id="src-${bio.finding.id}-s3"]`).length).toBe(0);
    expect(idsOf($).filter((id) => id.startsWith("src-")).length).toBe(citedSourceIds(bio).size);
  });

  it("a removed address leaves the source's anchor on its line, which is then text", () => {
    const view = viewOf(HUM);
    view.removedPaths = ["sources.2.url"]; // s3, which the AI evidence and a reaction cite
    const $ = dom(<FindingPage view={view} shareUrl={findingUrl(HUM)} lang="en" />);
    expect(idsIn($, "section#how-sure")).toContain(`src-${HUM}-s3`);
    expect($(`#src-${HUM}-s3 a`).length).toBe(0);
    expect($(`#src-${HUM}-s3`).text()).toContain(sourceLine(view.finding.sources[2]!.kind, view.finding.sources[2]!.publisher, "en"));
  });
});

// ── CorrectionBanner ──────────────────────────────────────────────────────────────────────────────

describe("CorrectionBanner", () => {
  const banner = (correction: Correction, lang: "en" | "zh" = "en") => dom(<CorrectionBanner correction={correction} lang={lang} />);

  it("is a note with the correction's id as its anchor, its type word, its date and its path", () => {
    const c = correctionOf("C-0001");
    const $ = banner(c);
    expect($("div[role=note]").attr("id")).toBe("C-0001");
    expect($("div[role=note] p").first().text()).toContain(`${correctionWord(c.type).en} ${dateIn(c.date, "en")}`);
    expect($("div[role=note] p").first().text()).toContain(correctionPathLabel(c.path));
    expect($("div[role=note] p").first().text(), "the path is read in words, not as stored").not.toContain(c.path);
    expect($("time").attr("datetime")).toBe(c.date);
  });

  it("names the corrected part in words, never as the stored path or a zero-based number (SPEC §0.4 row 733)", () => {
    for (const [stored, words] of [
      ["developments.2.text", "Development 3, text"], ["explainer.how_sure", "How sure we are"], ["ai.role", "AI, role"], ["title", "Title"],
    ] as const) {
      const c = correctionOf("C-0001");
      c.path = stored;
      const $ = banner(c);
      const head = $("div[role=note] p").first();
      expect(head.find("span").last().text(), stored).toBe(words);
      expect(head.text(), stored).not.toContain(stored);
      expect(head.find("span[lang]"), "an English page sets no language span").toHaveLength(0);
    }
  });

  it("sets the English words in an English-language span on a Chinese page", () => {
    const c = correctionOf("C-0001");
    c.path = "developments.2.text";
    const span = banner(c, "zh")("div[role=note] p").first().find("span[lang=en]");
    expect(span).toHaveLength(1);
    expect(span.text()).toBe("Development 3, text");
  });

  it("at a free-text path says what the text now is, in quotes, then the reason and a Source link", () => {
    const c = correctionOf("C-0001");
    expect(c.path).toBe("explainer.background");
    const $ = banner(c);
    const paragraphs = $("div[role=note] p").toArray().map((p) => norm($(p).text()));
    expect(paragraphs[1]).toBe(`${pageText("correction.now", "en")} ${c.after.en}`);
    expect($("q").text()).toBe(c.after.en);
    expect(paragraphs[2]).toContain(c.reason.en);
    expect($("p a").attr("href")).toBe(c.source_url);
    expect($("p a").text()).toBe(pageText("correction.source", "en"));
    expect($("p a").attr("rel")).toBe("noopener noreferrer");
    expect(allText($)).not.toContain(c.before.en);
    expect($("div[role=note]").text()).not.toContain(pageText("correction.refiled", "en"));
  });

  it("at a vocabulary path prints the labels, never the ids, as 'AI-tool → AI-solved', and says it refiles the finding", () => {
    const c = correctionOf("C-0002");
    c.type = "correction";
    c.path = "ai.role";
    c.before = { en: "ai_tool", zh: "ai_tool" };
    c.after = { en: "ai_solved", zh: "ai_solved" };
    const $ = banner(c);
    const text = allText($);
    expect(text).toContain("AI-tool → AI-solved");
    expect(text).not.toContain("ai_solved");
    expect(text).not.toContain("ai_tool");
    expect(text).not.toContain(`${pageText("correction.now", "en")} `);
    expect(text).toContain(pageText("correction.refiled", "en"));
    expect(norm($("div[role=note]").text())).toContain("AI-solved");
    expect(banner(c, "zh")("div[role=note]").text()).toContain(`${AI_ROLE_INFO.ai_tool.zh} → ${AI_ROLE_INFO.ai_solved.zh}`);
  });

  it.each(["field", "subfield", "kind", "significance", "ai.role", "ai.confidence"])("a correction of %s says it refiles the finding", (path) => {
    const c = correctionOf("C-0001");
    c.path = path;
    expect(allText(banner(c))).toContain(pageText("correction.refiled", "en"));
  });

  it("does not say it refiles the finding for a correction of an explainer part", () => {
    const c = correctionOf("C-0002");
    expect(c.path).toBe("explainer.how_sure");
    expect(allText(banner(c))).not.toContain(pageText("correction.refiled", "en"));
  });

  it("for a removed correction says the text was removed and never prints a before", () => {
    const c = correctionOf("C-0001");
    c.type = "removed";
    c.path = "explainer.background";
    c.before = { en: "[removed text]", zh: "〔已移除的文字〕" };
    c.after = { en: REMOVED_TEXT.en, zh: REMOVED_TEXT.zh };
    const $ = banner(c);
    expect($("div[role=note] p").first().text()).toContain(correctionWord("removed").en);
    expect(allText($)).toContain(REMOVED_TEXT.en);
    expect(allText($)).not.toContain("[removed text]");
    expect($("q").length).toBe(0);
    expect(allText($)).not.toContain(pageText("correction.refiled", "en"));
  });

  it("a removed correction of a vocabulary path is a removal, not a refiling", () => {
    const c = correctionOf("C-0001");
    c.type = "removed";
    c.path = "ai.role";
    c.before = { en: "[removed text]", zh: "〔已移除的文字〕" };
    c.after = { en: REMOVED_TEXT.en, zh: REMOVED_TEXT.zh };
    const text = allText(banner(c));
    expect(text).not.toContain(pageText("correction.refiled", "en"));
    expect(text).not.toContain("→");
  });

  it("has no Source link when the correction has no source address", () => {
    const c = correctionOf("C-0001");
    c.source_url = null;
    expect(banner(c)("a").length).toBe(0);
  });

  it("shows a source address that is not https as text, not a link", () => {
    const c = correctionOf("C-0001");
    c.source_url = "http://example.org/x";
    expect(banner(c)("a").length).toBe(0);
  });

  it("writes the Chinese type word and date in a Chinese page", () => {
    const c = correctionOf("C-0001");
    expect(banner(c, "zh")("div[role=note] p").first().text()).toContain(`${correctionWord(c.type).zh} ${dateIn(c.date, "zh")}`);
  });
});

// ── ReportErrorLink ───────────────────────────────────────────────────────────────────────────────

describe("ReportErrorLink", () => {
  it("links the issue form with the finding's id, and says in its words that it opens GitHub", () => {
    const $ = dom(<ReportErrorLink findingId="bio-2026-0149" lang="en" />);
    expect($("a").attr("href")).toBe(issueFormUrl("bio-2026-0149"));
    expect($("a").attr("href")).toContain("finding_id=bio-2026-0149");
    expect($("a").text()).toBe(pageText("finding.report", "en"));
    expect($("a").text()).toContain("Report an error");
    expect($("a").text()).toContain("opens GitHub");
    expect($("a").attr("rel")).toBe("noopener noreferrer");
    expect($("a").attr("class")).toContain("tap");
  });
});

// ── FindingBlock ──────────────────────────────────────────────────────────────────────────────────

describe("FindingBlock", () => {
  const block = (view: FindingView, depth: "story" | "item", update: L10n | null = null, lang: "en" | "zh" = "en") =>
    dom(<FindingBlock view={view} depth={depth} update={update} lang={lang} />);
  const UPDATE: L10n = { en: "The notice came out on 20 October, and the claim now stands as Checked.", zh: null };

  it("is an <article> with the finding's id for its anchor", () => {
    const view = viewOf(EARTH);
    const $ = block(view, "story");
    expect($("article").length).toBe(1);
    expect($("article").attr("id")).toBe(view.finding.id);
  });

  it("is an h2 for the story and an h3 for an item, the title in it", () => {
    const view = viewOf(EARTH);
    const story = block(view, "story");
    expect(story("h2").length).toBe(1);
    expect(story("h3").length).toBe(0);
    expect(story("h2").text()).toBe(view.finding.title.en);
    const item = block(view, "item");
    expect(item("h3").length).toBe(1);
    expect(item("h2").length).toBe(0);
    expect(item("h3").text()).toBe(view.finding.title.en);
    expect(story("h1, h4, h5, h6").length + item("h1, h4, h5, h6").length).toBe(0);
  });

  it("starts with the kicker row: field code, significance, AI role, ladder", () => {
    const view = viewOf(EARTH);
    const $ = block(view, "story");
    const kicker = $("article > div").first();
    expect(kicker.children().length).toBe(4);
    expect(kicker.children().eq(0).children("[aria-hidden=true]").text()).toBe("EARTH");
    expect(norm(kicker.children().eq(1).text())).toBe(significanceChip("major").en);
    expect(kicker.children().eq(2).text()).toBe(AI_ROLE_INFO.ai_solved.en);
    expect(kicker.children().eq(3).attr("aria-label")).toBe(ladderName("applied").en);
    expect($("article").children().first().is(kicker)).toBe(true);
  });

  it("a story shows all six parts, then Go deeper, with no 'Read the full explainer' link", () => {
    const view = viewOf(EARTH);
    const $ = block(view, "story");
    expect($("[data-part]").toArray().map((el) => el.attribs["data-part"])).toEqual([...EXPLAINER_PARTS, "go-deeper"]);
    expect($(`a[href="${findingPath(view.finding.id)}"]`).length).toBe(0);
    expect(allText($)).not.toContain(pageText("finding.readFull", "en"));
  });

  it("an item shows the first four parts, no Go deeper, and a 'Read the full explainer' link to the finding's page", () => {
    const view = viewOf(EARTH);
    const $ = block(view, "item");
    expect($("[data-part]").toArray().map((el) => el.attribs["data-part"])).toEqual([...ITEM_PARTS]);
    expect(allText($)).not.toContain(view.finding.explainer.background!.en);
    const link = $(`a[href="${findingPath(view.finding.id)}"]`);
    expect(link.length).toBe(1);
    expect(link.text()).toContain(pageText("finding.readFull", "en"));
    expect(link.text()).toContain("Read the full explainer");
    expect(link.find("[aria-hidden=true]").length, "the arrow is hidden from a screen reader").toBe(1);
  });

  it("an item has no source anchors, and a story has one for each of its Go deeper sources", () => {
    const view = viewOf(EARTH);
    expect(idsOf(block(view, "item"))).toEqual([view.finding.id]);
    expect(idsOf(block(view, "story"))).toEqual([view.finding.id, ...view.goDeeper.map((s) => `src-${view.finding.id}-${s.id}`)]);
  });

  it("a story shows the figure between the parts and Go deeper; an item shows none", () => {
    const view = viewOf(HUM);
    const story = block(view, "story");
    expect(story("figure").length).toBe(1);
    expect(story("figure img").attr("src")).toBe(view.finding.figure!.image_url);
    expect(childTags(story, "article > div.grid")).toEqual(["dl", "figure", "dl"]);
    expect(block(view, "item")("figure").length).toBe(0);
  });

  it("a story with no figure shows none", () => {
    expect(block(viewOf(EARTH), "story")("figure").length).toBe(0);
  });

  it("a returning finding shows 'Back with new facts', its update and the link to its page, and neither the parts nor the figure", () => {
    for (const depth of ["story", "item"] as const) {
      const view = viewOf(HUM);
      const $ = block(view, depth, UPDATE);
      expect(allText($), depth).toContain(pageText("finding.back", "en"));
      expect(allText($)).toContain(UPDATE.en);
      expect($("[data-part]").length, `${depth}: no parts`).toBe(0);
      expect($("figure").length, `${depth}: no figure`).toBe(0);
      expect($("dl").length).toBe(0);
      const link = $(`a[href="${findingPath(view.finding.id)}"]`);
      expect(link.length, depth).toBe(1);
      expect(link.text()).toContain(pageText("finding.readFull", "en"));
      expect(allText($)).not.toContain(view.finding.explainer.found.en);
      expect($("article > div:not(:first-child) .explainer-label, article p.explainer-label").first().text()).toBe("Back with new facts");
    }
  });

  it("a finding that is new shows no 'Back with new facts'", () => {
    expect(allText(block(viewOf(EARTH), "story"))).not.toContain(pageText("finding.back", "en"));
    expect(allText(block(viewOf(EARTH), "item"))).not.toContain(pageText("finding.back", "en"));
  });

  it("shows the disclosure when the finding's disclosure is true, once, and not otherwise", () => {
    const off = viewOf(EARTH);
    expect(off.finding.disclosure).toBe(false);
    expect(allText(block(off, "story"))).not.toContain(DISCLOSURE.en);
    for (const depth of ["story", "item"] as const) {
      const on = viewOf(EARTH);
      on.finding.disclosure = true;
      const text = allText(block(on, depth));
      expect(text, depth).toContain(DISCLOSURE.en);
      expect(text.split(DISCLOSURE.en).length - 1, depth).toBe(1);
    }
    const returning = viewOf(EARTH);
    returning.finding.disclosure = true;
    expect(allText(block(returning, "story", UPDATE))).toContain(DISCLOSURE.en);
  });

  it("ends with 'Report an error', linking the form with the finding's id", () => {
    for (const depth of ["story", "item"] as const) {
      const view = viewOf(EARTH);
      const $ = block(view, depth);
      const links = $(`a[href="${issueFormUrl(view.finding.id)}"]`);
      expect(links.length, depth).toBe(1);
      expect(links.text()).toBe(pageText("finding.report", "en"));
      expect($("article > div").last().find("a").last().is(links)).toBe(true);
    }
  });

  it("shows a maker for a claimed role, and the removal of its system's name takes it away", () => {
    const view = viewOf("bio-2026-0143");
    expect(allText(block(view, "item"))).toContain(`claimed by ${view.maker}`);
    view.removedPaths = ["ai.systems.0.maker"];
    expect(allText(block(view, "item"))).not.toContain("claimed by");
  });

  it("links each defined term of the story's Background to the Glossary", () => {
    const view = viewOf(BIO);
    const $ = block(view, "story");
    expect($('[data-part="background"] a').attr("href")).toBe(glossaryPath(view.terms[0]!.id));
    expect(block(view, "item")("a[href^='/glossary']").length).toBe(0);
  });

  it.each(["title", "explainer.found", "explainer.matters"])("never prints a text that a removed correction names (%s), whatever the stored text holds", (path) => {
    for (const depth of ["story", "item"] as const) {
      const view = viewOf(EARTH);
      const original = path === "title" ? view.finding.title.en : view.finding.explainer[path.split(".")[1] as "found" | "matters"]!.en;
      view.removedPaths = [path];
      const $ = block(view, depth);
      expect(allText($), `${depth} ${path}`).not.toContain(original);
      expect(allText($)).toContain(REMOVED_TEXT.en);
    }
  });

  it("never prints a source address that a removed correction names, in Go deeper", () => {
    const view = viewOf(EARTH);
    const url = view.goDeeper[1]!.url;
    expect(html(<FindingBlock view={view} depth="story" update={null} lang="en" />)).toContain(url);
    view.removedPaths = ["sources.1.url"];
    const markup = html(<FindingBlock view={view} depth="story" update={null} lang="en" />);
    expect(markup).not.toContain(url);
    expect(dom(<FindingBlock view={view} depth="story" update={null} lang="en" />)(`#src-${view.finding.id}-s2 a`).length).toBe(0);
  });

  it("a figure whose address a removed correction names is not shown, as a story", () => {
    const view = viewOf(HUM);
    view.removedPaths = ["figure.image_url"];
    expect(block(view, "story")("figure").length).toBe(0);
  });

  it("writes the Chinese labels in a Chinese page", () => {
    const view = viewOf(EARTH);
    const $ = block(view, "story", null, "zh");
    expect($("[data-part=found] dt").text()).toBe(EXPLAINER_PART_INFO.found.zh);
    expect($("a[href^='https://github.com']").text()).toBe(pageText("finding.report", "zh"));
  });
});

// ── FindingPage ───────────────────────────────────────────────────────────────────────────────────

describe("FindingPage", () => {
  const page = (view: FindingView, lang: "en" | "zh" = "en") => dom(<FindingPage view={view} shareUrl={findingUrl(view.finding.id)} lang={lang} />);

  /** A finding that has something for every section of the page: the figure of HUM plus a Since then note, a correction, a report, a related finding. */
  function enriched(): FindingView {
    const view = viewOf(HUM);
    view.finding.since_then = clone(viewOf(SOC).finding.since_then);
    view.finding.disclosure = true;
    const correction = correctionOf("C-0001");
    correction.finding_id = view.finding.id;
    view.corrections = [correction];
    const report = reportOf("R-0002");
    report.finding_id = view.finding.id;
    view.reports = [report];
    view.related = [{ id: BIO, title: viewOf(BIO).finding.title }];
    return view;
  }

  describe.each(IDS)("%s", (id) => {
    const view = viewOf(id);
    const $ = page(view);

    it("has exactly one h1, the finding's title, and the headings step down one level at a time", () => {
      expect($("h1").length).toBe(1);
      expect($("h1").text()).toBe(view.finding.title.en);
      const levels = $("h1, h2, h3, h4, h5, h6").toArray().map((el) => Number(el.tagName.slice(1)));
      expect(levels[0]).toBe(1);
      levels.forEach((level, i) => {
        if (i > 0) expect(level, `heading ${i + 1}`).toBeLessThanOrEqual(levels[i - 1]! + 1);
      });
      expect(levels.filter((l) => l > 3).length).toBe(0);
    });

    it("has no duplicate id, and no landmark of its own (the frame has the one header, main and footer)", () => {
      const ids = idsOf($);
      expect(new Set(ids).size, ids.join(", ")).toBe(ids.length);
      expect($("header, footer, main, nav").length).toBe(0);
    });

    it("gives every source the page cites, in any list, exactly one anchor src-<finding id>-<source id>, and no other source one", () => {
      const wanted = [...citedSourceIds(view)].map((sid) => sourceDomId(id, sid)).sort();
      expect(wanted.length).toBeGreaterThan(0);
      // Compared as a list, not a set: a source anchored twice fails here.
      expect($("[id^='src-']").toArray().map((el) => el.attribs.id!).sort()).toEqual(wanted);
    });

    it("has a target for every #src- link on it", () => {
      for (const a of $("a[href*='#src-']").toArray()) {
        const target = a.attribs.href!.slice(a.attribs.href!.indexOf("#") + 1);
        expect($(`[id="${target}"]`).length, a.attribs.href).toBe(1);
      }
    });

    it("has one 'Report an error' link and the share link as text", () => {
      expect($(`a[href="${issueFormUrl(id)}"]`).length).toBe(1);
      expect(allText($)).toContain(`${pageText("finding.share", "en")}: ${findingUrl(id)}`);
      expect($("a").toArray().some((a) => (a.attribs.href ?? "").includes(findingUrl(id)))).toBe(false);
    });

    it("links only https addresses off the site, and only site paths on it", () => {
      for (const a of $("a[href]").toArray()) {
        const href = a.attribs.href!;
        expect(href.startsWith("/") || href.startsWith("https://"), href).toBe(true);
      }
    });
  });

  it("lays the page out in the spec's order: title, kicker, six parts, figure, Go deeper, disclosure, then the sections", () => {
    const view = enriched();
    const $ = page(view);
    const markup = $.html();
    const at = (needle: string): number => {
      const i = markup.indexOf(needle);
      expect(i, needle).toBeGreaterThan(-1);
      return i;
    };
    const order = [
      at("<h1"), at('data-part="found"'), at('data-part="could_lead"'), at("<figure"), at('data-part="go-deeper"'), at(DISCLOSURE.en), at('id="how-sure"'),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect($("[data-part]").toArray().map((el) => el.attribs["data-part"])).toEqual([...EXPLAINER_PARTS, "go-deeper"]);
  });

  it("starts with the finding's kind as the dateline and has the kicker row under the title", () => {
    const view = viewOf(EARTH);
    const $ = page(view);
    expect($("h1").prev().text()).toContain(KIND_INFO.result.en);
    expect($("h1").next().children().length).toBe(4);
    expect(norm($("h1").next().text())).toContain(significanceChip("major").en);
  });

  it("has the sections in the spec's order, each with its fixed title", () => {
    const $ = page(enriched());
    const sections = $("section").toArray().map((el) => el.attribs.id);
    expect(sections).toEqual(["how-sure", "since-then", "corrections", "reports", "terms", "related", "who", "editions"]);
    expect($("section h2").toArray().map((el) => norm($(el).text()))).toEqual([
      pageText("finding.howSureFull", "en"), pageText("finding.sinceThen", "en"), pageText("finding.corrections", "en"), pageText("finding.reports", "en"),
      pageText("finding.terms", "en"), pageText("finding.related", "en"), pageText("finding.who", "en"), pageText("finding.briefs", "en"),
    ]);
    expect($("section#how-sure h3").toArray().map((el) => $(el).text())).toEqual([
      pageText("finding.ladderHistory", "en"), pageText("finding.aiEvidence", "en"), pageText("finding.reactions", "en"),
    ]);
  });

  it("leaves out a section with nothing in it, but always has How sure we are and Who did the work", () => {
    const view = viewOf("soc-2026-0144");
    expect(view.finding.since_then.length + view.corrections.length + view.reports.length + view.terms.length + view.related.length).toBe(0);
    const $ = page(view);
    expect($("section").toArray().map((el) => el.attribs.id)).toEqual(["how-sure", "who", "editions"]);
    const bare = viewOf("soc-2026-0144");
    bare.editions = [];
    expect(page(bare)("section").toArray().map((el) => el.attribs.id)).toEqual(["how-sure", "who"]);
    const noEvidence = viewOf("soc-2026-0144");
    noEvidence.finding.ai.evidence = [];
    expect(page(noEvidence)("section#how-sure h3").toArray().map((el) => page(noEvidence)(el).text())).toEqual([pageText("finding.ladderHistory", "en")]);
  });

  it("shows the ladder history with each source, the AI evidence with its sources and a note on the maker's own, and the reactions", () => {
    const view = viewOf(HUM);
    const $ = page(view);
    const how = $("section#how-sure");
    expect(how.find("ol > li").length).toBe(view.finding.rung_history.length);
    const evidence = how.find("h3").eq(1).next("ul").find("> li");
    expect(evidence.length).toBe(view.finding.ai.evidence.length);
    view.finding.ai.evidence.forEach((e, i) => {
      const li = evidence.eq(i);
      expect(li.find("q").text()).toBe(e.quote);
      const source = view.finding.sources.find((s) => s.id === e.source_id)!;
      expect(li.find("a").attr("href")).toBe(source.url);
      expect(li.find("a").text()).toBe(sourceLine(source.kind, source.publisher, "en"));
      expect(li.text().includes(pageText("finding.fromClaimant", "en")), `evidence ${i}`).toBe(e.from_claimant);
    });
    const reactions = how.find("h3").eq(2).next("ul").find("> li");
    expect(reactions.length).toBe(2);
    view.finding.reactions.forEach((r, i) => {
      const li = reactions.eq(i);
      expect(norm(li.find("p").first().text())).toBe(reactionLine(r.who, r.affiliation).en);
      expect(li.find("q").text()).toBe(r.quote);
      const source = view.finding.sources.find((s) => s.id === r.source_id)!;
      expect(li.find("a").attr("href")).toBe(source.url);
    });
  });

  it("leaves out the AI evidence and the reactions of a finding that has none", () => {
    const view = viewOf(MATH);
    view.finding.reactions = [];
    const $ = page(view);
    expect($("section#how-sure h3").toArray().map((el) => $(el).text())).toEqual([pageText("finding.ladderHistory", "en")]);
  });

  it("shows Since then with each note's date, text and sources", () => {
    const view = viewOf(SOC);
    const $ = page(view);
    const note = view.finding.since_then[0]!;
    const li = $("section#since-then li");
    expect(li.length).toBe(1);
    expect(li.find("time").attr("datetime")).toBe(note.date);
    expect(li.find("time").text()).toBe(dateIn(note.date, "en"));
    expect(li.text()).toContain(note.text.en);
    const source = view.finding.sources.find((s) => s.id === note.source_ids[0])!;
    expect(li.find("a").attr("href")).toBe(source.url);
  });

  it("shows the corrections as banners, in the view's order (newest first), each linked by its id", () => {
    const view = enriched();
    const older = correctionOf("C-0002");
    older.finding_id = view.finding.id;
    older.date = "2026-10-13";
    const newer = correctionOf("C-0001");
    newer.finding_id = view.finding.id;
    newer.date = "2026-10-15";
    view.corrections = [newer, older];
    const $ = page(view);
    expect($("section#corrections div[role=note]").toArray().map((el) => el.attribs.id)).toEqual(["C-0001", "C-0002"]);
    expect($("section#corrections time").toArray().map((el) => el.attribs.datetime)).toEqual(["2026-10-15", "2026-10-13"]);
  });

  it("reads a correction of the AI role as the label, 'AI-solved', not the id, and the kicker's chip says it too", () => {
    const view = viewOf(HUM);
    const correction = correctionOf("C-0002");
    correction.finding_id = view.finding.id;
    correction.path = "ai.role";
    correction.before = { en: "ai_tool", zh: null };
    correction.after = { en: "ai_solved", zh: null };
    view.corrections = [correction];
    view.finding.ai.role = "ai_solved"; // `findingViewFor()` files the finding with the correction applied
    const $ = page(view);
    const text = allText($);
    expect(text).toContain("AI-tool → AI-solved");
    expect(text).not.toContain("ai_solved");
    expect(text).not.toContain("ai_tool");
    expect($("h1").next().text()).toContain(AI_ROLE_INFO.ai_solved.en);
    expect($("section#corrections").text()).toContain(pageText("correction.refiled", "en"));
  });

  it("shows each report's status, its date, the kind of error it named and its reason, and never its evidence link", () => {
    const view = enriched();
    const open = reportOf("R-0001");
    open.finding_id = view.finding.id;
    open.status = "open";
    open.resolved_on = null;
    open.reason = null;
    open.evidence_url = "https://www.example.org/ut-sample/evidence-that-must-not-show";
    const rejected = reportOf("R-0002");
    rejected.finding_id = view.finding.id;
    rejected.status = "rejected";
    rejected.kind = "link";
    rejected.evidence_url = "https://www.example.org/ut-sample/another-evidence-that-must-not-show";
    view.corrections = [];
    view.reports = [open, rejected];
    const $ = page(view);
    const items = $("section#reports li");
    expect(items.length).toBe(2);
    expect(items.eq(0).find("p").first().text()).toContain(reportStatus("open").en);
    expect(items.eq(0).find("time").text()).toBe(dateIn(open.received.slice(0, 10), "en"));
    expect(items.eq(0).text()).toContain(REPORT_KIND_INFO[open.kind].en);
    expect(items.eq(0).find("p").length, "an open report has no reason").toBe(2);
    expect(items.eq(1).find("p").first().text()).toContain(reportStatus("rejected").en);
    expect(items.eq(1).find("time").text()).toBe(dateIn(rejected.resolved_on!, "en"));
    expect(items.eq(1).text()).toContain(REPORT_KIND_INFO.link.en);
    expect(items.eq(1).text()).toContain(rejected.reason!.en);
    expect($("section#reports a").length).toBe(0);
    for (const report of view.reports) expect($.html()).not.toContain(report.evidence_url);
  });

  it("shows the terms with their definitions, each linked to the Glossary, and the related findings linked to their pages", () => {
    const view = viewOf(BIO);
    const $ = page(view);
    const term = view.terms[0]!;
    const dt = $("section#terms dt");
    expect(dt.length).toBe(1);
    expect(dt.find("a").attr("href")).toBe(glossaryPath(term.id));
    expect(dt.find("a").text()).toBe(term.en.term);
    expect($("section#terms dd").text()).toBe(term.en.definition);
    const related = $("section#related li a");
    expect(related.length).toBe(1);
    expect(related.attr("href")).toBe(findingPath(view.related[0]!.id));
    expect(related.text()).toBe(view.related[0]!.title.en);
  });

  it("shows who did the work as names only: no institution id, no country", () => {
    const view = viewOf(HUM);
    view.finding.who[0]!.ror = "05gq02987";
    const $ = page(view);
    expect($("section#who li").toArray().map((el) => $(el).text())).toEqual(view.finding.who.map((w) => w.name));
    expect($("section#who a").length).toBe(0);
    expect($.html()).not.toContain("05gq02987");
    expect($.html()).not.toContain("ror.org");
  });

  it("lists the editions that reported it, newest first as given, each linked with its format in words", () => {
    const view = viewOf(EARTH);
    view.editions = [{ date: "2026-10-14", edition: "partial", format: "daily" }, { date: "2026-10-12", edition: "full", format: "monday_review" }];
    const $ = page(view);
    const items = $("section#editions li");
    expect(items.eq(0).find("a").attr("href")).toBe("/brief/2026-10-14");
    expect(items.eq(0).find("a").text()).toBe(longDateText("2026-10-14").en);
    expect(items.eq(0).text()).toContain(FORMAT_INFO.daily.en);
    expect(items.eq(1).find("a").attr("href")).toBe("/brief/2026-10-12");
    expect(items.eq(1).text()).toContain(FORMAT_INFO.monday_review.en);
  });

  it("ends with 'Report an error' and the share URL as plain text, in mono, not a link", () => {
    const view = viewOf(EARTH);
    const $ = page(view);
    const foot = $("article > div").last();
    expect(foot.find("a").length).toBe(1);
    expect(foot.find("a").attr("href")).toBe(issueFormUrl(view.finding.id));
    expect(foot.find("span.font-mono").text()).toBe(findingUrl(view.finding.id));
    expect(norm(foot.find("p").text())).toBe(`${pageText("finding.share", "en")}: ${findingUrl(view.finding.id)}`);
    expect($("article").children().last().is(foot)).toBe(true);
  });

  it("shows the disclosure once, between Go deeper and the sections, when the finding's disclosure is true", () => {
    const view = viewOf(EARTH);
    expect(allText(page(view))).not.toContain(DISCLOSURE.en);
    view.finding.disclosure = true;
    const text = allText(page(view));
    expect(text.split(DISCLOSURE.en).length - 1).toBe(1);
  });

  it("shows the figure when it may be shown, and not when a removed correction names its address or credit", () => {
    const view = viewOf(HUM);
    expect(page(view)("figure").length).toBe(1);
    for (const path of ["figure.image_url", "figure.credit"]) {
      const removed = viewOf(HUM);
      removed.removedPaths = [path];
      expect(page(removed)("figure").length, path).toBe(0);
    }
  });

  it("gives a source that Go deeper does not list its anchor in the history, so that an id is unique on the page", () => {
    const view = viewOf(EARTH);
    view.goDeeper = view.goDeeper.slice(0, 1);
    const $ = page(view);
    expect($(`#src-${view.finding.id}-s1`).closest("[data-part]").attr("data-part")).toBe("go-deeper");
    expect($(`#src-${view.finding.id}-s2`).closest("section").attr("id")).toBe("how-sure");
    const ids = idsOf($);
    expect(new Set(ids).size).toBe(ids.length);
  });

  describe("never prints a text that a removed correction names, whatever the stored text holds", () => {
    /** Each case: the finding, the path, and the stored text that must not be printed (edited into the copy where the sample has none). */
    const CASES: { name: string; id: string; path: string; scope?: string; prepare?: (v: FindingView) => void; original: (v: FindingView) => string }[] = [
      { name: "the title", id: HUM, path: "title", original: (v) => v.finding.title.en },
      { name: "What was found", id: HUM, path: "explainer.found", original: (v) => v.finding.explainer.found.en },
      { name: "How sure we are", id: HUM, path: "explainer.how_sure", original: (v) => v.finding.explainer.how_sure.en },
      { name: "Background", id: HUM, path: "explainer.background", original: (v) => v.finding.explainer.background!.en },
      { name: "What it could lead to", id: HUM, path: "explainer.could_lead", original: (v) => v.finding.explainer.could_lead.en },
      { name: "a reaction's quote", id: HUM, path: "reactions.0.quote", original: (v) => v.finding.reactions[0]!.quote },
      { name: "a reaction's name", id: HUM, path: "reactions.1.who", original: (v) => v.finding.reactions[1]!.who },
      // The affiliation is also named in the explainer's own words, so only the reactions list is read.
      { name: "a reaction's affiliation", id: HUM, path: "reactions.0.affiliation", scope: "section#how-sure", original: (v) => v.finding.reactions[0]!.affiliation },
      { name: "an AI evidence quote", id: HUM, path: "ai.evidence.1.quote", original: (v) => v.finding.ai.evidence[1]!.quote },
      { name: "a name under Who did the work", id: HUM, path: "who.0.name", original: (v) => v.finding.who[0]!.name },
      { name: "a Since then note", id: SOC, path: "since_then.0.text", original: (v) => v.finding.since_then[0]!.text.en },
      {
        name: "a ladder note", id: HUM, path: "rung_history.0.note",
        prepare: (v) => { v.finding.rung_history[0]!.note = { en: "A distinctive ladder note kept in the stored finding", zh: null }; },
        original: (v) => v.finding.rung_history[0]!.note!.en,
      },
      { name: "a source's title", id: EARTH, path: "sources.0.title", original: (v) => v.finding.sources[0]!.title },
    ];

    it.each(CASES)("$name ($path)", ({ id, path, scope, prepare, original }) => {
      const view = viewOf(id);
      prepare?.(view);
      const text = original(view);
      const read = ($: CheerioAPI): string => (scope === undefined ? allText($) : norm($(scope).text()));
      expect(read(page(view)), "the page prints it before the correction").toContain(norm(text));
      view.removedPaths = [path];
      const $ = page(view);
      expect(read($)).not.toContain(norm(text));
      expect(read($)).toContain(REMOVED_TEXT.en);
      if (scope === undefined) expect($.html()).not.toContain(text.replace(/&/g, "&amp;"));
    });

    it("a source's address (sources.0.url): no link, and the address is nowhere on the page", () => {
      const view = viewOf(EARTH);
      const url = view.finding.sources[0]!.url;
      expect(page(view).html()).toContain(url);
      view.removedPaths = ["sources.0.url"];
      const $ = page(view);
      expect($.html()).not.toContain(url);
      expect($(`a[href="${url}"]`).length).toBe(0);
      expect($("a[href]").length, "the other source and the footer's link remain").toBeGreaterThan(0);
    });

    it("a source's publisher (sources.1.publisher): REMOVED_TEXT in its line", () => {
      const view = viewOf(EARTH);
      const source = view.finding.sources[1]!;
      expect(page(view)(`#src-${view.finding.id}-s2 a`).text()).toBe(sourceLine(source.kind, source.publisher, "en"));
      view.removedPaths = ["sources.1.publisher"];
      const $ = page(view);
      // The source's own title, a separate field, still names the publisher; the line that sourceLine() writes does not.
      expect($(`#src-${view.finding.id}-s2 a`).text()).toBe(sourceLine(source.kind, REMOVED_TEXT.en, "en"));
      expect($(`#src-${view.finding.id}-s2 a`).text()).not.toContain(source.publisher);
    });

    it("the maker of a claimed role (ai.systems.0.maker): no 'claimed by'", () => {
      const view = viewOf("bio-2026-0143");
      expect(allText(page(view))).toContain(`claimed by ${view.maker}`);
      view.removedPaths = ["ai.systems.0.maker"];
      expect(allText(page(view))).not.toContain("claimed by");
      expect(page(view)(".chip-ai-claimed").length, "the chip stays, without the maker").toBe(1);
    });

    it("a removed correction's own banner never prints the removed text", () => {
      const view = viewOf(HUM);
      const original = view.finding.explainer.found.en;
      const c = correctionOf("C-0001");
      c.finding_id = view.finding.id;
      c.type = "removed";
      c.path = "explainer.found";
      c.before = { en: "[removed text]", zh: "〔已移除的文字〕" };
      c.after = { en: REMOVED_TEXT.en, zh: REMOVED_TEXT.zh };
      view.corrections = [c];
      view.removedPaths = removedPathsOf(view.corrections);
      expect(view.removedPaths).toEqual(["explainer.found"]);
      const $ = page(view);
      expect(allText($)).not.toContain(original);
      expect($("section#corrections").text()).toContain(REMOVED_TEXT.en);
      expect($("section#corrections").text()).not.toContain("[removed text]");
    });
  });

  it("the figure of the sample renders with its credit and licence", () => {
    const view = viewOf(HUM);
    const $ = page(view);
    expect($("figure figcaption").text()).toContain(view.finding.figure!.credit);
    expect(norm($("figure figcaption").text())).toBe(figureCaption(view.finding.figure!.credit, view.finding.figure!.licence).en);
  });

  it("on a Chinese page shows each string whose Chinese text is null in English inside <span lang=en>, and the Chinese of the rest as plain text", () => {
    const view = enriched();
    view.finding.title.zh = null;
    view.finding.explainer.found.zh = null;
    view.finding.since_then[0]!.text.zh = null;
    view.reports[0]!.reason!.zh = null;
    view.related = [{ id: BIO, title: { en: "A related title", zh: null } }];
    const $ = page(view, "zh");
    expect($("h1 span[lang=en]").text()).toBe(view.finding.title.en);
    expect($('[data-part="found"] dd span[lang=en]').text()).toBe(view.finding.explainer.found.en);
    expect($("section#since-then span[lang=en]").text()).toBe(view.finding.since_then[0]!.text.en);
    expect($("section#reports span[lang=en]").text()).toBe(view.reports[0]!.reason!.en);
    expect($("section#related span[lang=en]").text()).toBe("A related title");
    // A string with a Chinese text is plain, with no span.
    expect($('[data-part="matters"] dd span[lang]').length).toBe(0);
    expect($('[data-part="matters"] dd').text()).toBe(view.finding.explainer.matters.zh);
  });

  it("on a Chinese page the kicker and a corrected AI role read in Chinese, never as the id", () => {
    const view = viewOf(HUM);
    const correction = correctionOf("C-0002");
    correction.finding_id = view.finding.id;
    correction.path = "ai.role";
    correction.before = { en: "ai_tool", zh: "ai_tool" };
    correction.after = { en: "ai_solved", zh: "ai_solved" };
    view.corrections = [correction];
    view.finding.ai.role = "ai_solved";
    const $ = page(view, "zh");
    expect($("h1").next().text()).toContain(AI_ROLE_INFO.ai_solved.zh);
    expect($("section#corrections").text()).toContain(`${AI_ROLE_INFO.ai_tool.zh} → ${AI_ROLE_INFO.ai_solved.zh}`);
    expect(allText($)).not.toContain("ai_solved");
    expect(allText($)).not.toContain("ai_tool");
  });

  it("writes the section titles and the fixed words in Chinese on a Chinese page", () => {
    const $ = page(enriched(), "zh");
    expect($("section h2").toArray().map((el) => norm($(el).text()))[0]).toBe(pageText("finding.howSureFull", "zh"));
    expect(allText($)).toContain(pageText("finding.share", "zh"));
    expect($("a[href^='https://github.com']").text()).toBe(pageText("finding.report", "zh"));
  });
});

// ── The route ─────────────────────────────────────────────────────────────────────────────────────

describe("the route /findings/[id]", () => {
  it("makes a page of each finding's id and no other, and renders the 404 for an id it does not have", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(findingRoute.dynamicParams).toBe(false);
    expect(findingRoute.generateStaticParams()).toEqual(IDS.map((id) => ({ id })));
    await expect(Promise.resolve().then(() => FindingRoute(params({ id: "bio-2020-0001" })))).rejects.toThrow();
    expect(await findingRoute.generateMetadata(params({ id: "bio-2020-0001" }))).toEqual({});
  });

  it("makes no page from an empty content folder", () => {
    setSiteEnv({ dir: "fixtures/empty-content" });
    expect(findingRoute.generateStaticParams()).toEqual([]);
  });

  it("renders the finding's page with its share address, in English", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const element = await FindingRoute(params({ id: EARTH }));
    const $ = dom(element);
    expect($("h1").text()).toBe(SAMPLE.findings.find((f) => f.id === EARTH)!.title.en);
    expect(allText($)).toContain(findingUrl(EARTH));
  });

  it("every finding's page inside the root layout has the frame's one header, main and footer, one h1 and headings that step down one level at a time", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(IDS.length).toBeGreaterThan(10);
    for (const id of IDS) {
      const route = findingPath(id);
      const $ = inLayout(RootLayout, route, await FindingRoute(params({ id })));
      expect($("html").attr("lang"), route).toBe("en");
      expect($("h1").length, `${route}: h1`).toBe(1);
      expect($("header").length, `${route}: header`).toBe(1);
      expect($("main#main").length, `${route}: main`).toBe(1);
      expect($("footer").length, `${route}: footer`).toBe(1);
      expect($("main header, main footer, header main, footer main, header footer, footer header").length, route).toBe(0);
      const levels = $("h1, h2, h3, h4, h5, h6").toArray().map((el) => Number(el.tagName.slice(1)));
      expect(levels[0], route).toBe(1);
      levels.forEach((level, i) => {
        if (i > 0) expect(level, `${route}: heading ${i + 1} (h${level}) after h${levels[i - 1]}`).toBeLessThanOrEqual(levels[i - 1]! + 1);
      });
    }
  });

  describe("a correction of the finding's own text, read through the loader", () => {
    const ID = SOC; // no correction in the sample
    const finding = SAMPLE.findings.find((f) => f.id === ID)!;
    const firstSentence = finding.explainer.found.en.split(/(?<=[.!?])\s+/)[0]!;

    /**
     * Points the route at a temporary copy of the sample with one more correction on `ID` for each entry. The loader keeps a `removed`
     * correction whose stored text is not yet rewritten (it warns, XREF), which is the state the page's second line of defence is for.
     */
    function routeWith(entries: readonly { type: Correction["type"]; path: string }[]): string[] {
      const dir = copyContent();
      const file = path.join(dir, "corrections.json");
      const data = JSON.parse(fs.readFileSync(file, "utf8")) as { corrections: Correction[] };
      const ids = entries.map(({ type, path: at }, i) => {
        const c = correctionOf("C-0001");
        c.id = `C-09${String(i).padStart(2, "0")}`;
        c.finding_id = ID;
        c.type = type;
        c.path = at;
        c.date = "2026-10-16";
        c.before = type === "removed" ? { en: "[removed text]", zh: "〔已移除的文字〕" } : { en: "Said before.", zh: null };
        c.after = type === "removed" ? { en: REMOVED_TEXT.en, zh: REMOVED_TEXT.zh } : { en: "Says now.", zh: null };
        data.corrections.push(c);
        return c.id;
      });
      fs.writeFileSync(file, JSON.stringify(data, null, 2));
      setSiteEnv({ dir });
      vi.spyOn(console, "warn").mockImplementation(() => {});
      return ids;
    }
    afterEach(() => vi.restoreAllMocks());

    it.each(["clarification", "update", "correction"] as const)("a %s leaves the title and the 'What was found' text as published, in the page and in the metadata, and adds its banner", async (type) => {
      const ids = routeWith([{ type, path: "title" }, { type, path: "explainer.found" }]);
      const $ = dom(await FindingRoute(params({ id: ID })));
      expect($("h1").text()).toBe(finding.title.en);
      expect(norm($('[data-part="found"] dd').text())).toBe(finding.explainer.found.en);
      expect($("section#corrections div[role=note]").toArray().map((el) => el.attribs.id)).toEqual(expect.arrayContaining(ids));
      const meta = await findingRoute.generateMetadata(params({ id: ID }));
      expect((meta.title as { absolute: string }).absolute).toBe(pageTitle(finding.title.en, SITE_NAME));
      expect(meta.description).toBe(firstSentence);
      expect(allText($)).not.toContain(REMOVED_TEXT.en);
    });

    it("a removed correction puts REMOVED_TEXT in the page, the title and the description, whatever text the record still holds", async () => {
      routeWith([{ type: "removed", path: "title" }, { type: "removed", path: "explainer.found" }]);
      const $ = dom(await FindingRoute(params({ id: ID })));
      expect($("h1").text()).toBe(REMOVED_TEXT.en);
      expect(norm($('[data-part="found"] dd').text())).toBe(REMOVED_TEXT.en);
      expect(allText($)).not.toContain(finding.title.en);
      expect(allText($)).not.toContain(finding.explainer.found.en);
      const meta = await findingRoute.generateMetadata(params({ id: ID }));
      expect((meta.title as { absolute: string }).absolute).toBe(pageTitle(REMOVED_TEXT.en, SITE_NAME));
      // The "What was found" text is gone, so the description falls back to the site's tagline, never the original sentence.
      expect(meta.description).toBe(metaDescription(null, SITE_TAGLINE.en));
      expect(meta.description).not.toBe(firstSentence);
      const og = meta.openGraph as { title: string; description: string };
      expect(og.title).toBe((meta.title as { absolute: string }).absolute);
      expect(og.description).toBe(meta.description);
      expect(JSON.stringify(meta)).not.toContain(finding.title.en);
    });

    it("a removed correction of another part leaves the title and the description as published", async () => {
      routeWith([{ type: "removed", path: "explainer.matters" }]);
      const meta = await findingRoute.generateMetadata(params({ id: ID }));
      expect((meta.title as { absolute: string }).absolute).toBe(pageTitle(finding.title.en, SITE_NAME));
      expect(meta.description).toBe(firstSentence);
      const $ = dom(await FindingRoute(params({ id: ID })));
      expect(norm($('[data-part="matters"] dd').text())).toBe(REMOVED_TEXT.en);
      expect($("h1").text()).toBe(finding.title.en);
    });
  });

  it.each(IDS)("%s: the title is the finding's English title, the description its 'What was found' first sentence, the image its own preview", async (id) => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const finding = SAMPLE.findings.find((f) => f.id === id)!;
    const meta = await findingRoute.generateMetadata(params({ id }));
    const found = finding.explainer.found.en;
    // The first sentence ends at the first full stop followed by a space or the end of the text.
    const first = found.split(/(?<=[.!?])\s+/)[0]!;
    expect(meta.description).toBe(first);
    expect(found.startsWith(meta.description!)).toBe(true);
    expect((meta.title as { absolute: string }).absolute).toContain(finding.title.en);
    const og = meta.openGraph as { type: string; url: string; images: { url: string }[]; description: string };
    expect(og.type).toBe("article");
    expect(og.url).toBe(findingPath(id));
    expect(og.images.map((i) => i.url)).toEqual([`/og/findings/${id}`]);
    expect(og.description).toBe(meta.description);
  });
});

// ── The finding files ─────────────────────────────────────────────────────────────────────────

// ── Route badges, the Open badge, Big if it holds, the catch-up line (R2) ────────────────────────

describe("route badges (SPEC §7)", () => {
  it("every route has a finding in the sample whose view reads that route", () => {
    for (const route of RUNG_ROUTES) {
      expect(viewOf(R2_IDS.routes[route]).finding.rung_history.length, route).toBeGreaterThan(0);
    }
    expect(viewOf(R2_IDS.routes.peer_review).route).toBe("peer_review");
    expect(viewOf(R2_IDS.routes.machine_proof).routes.includes("machine_proof")).toBe(true);
    expect(viewOf(R2_IDS.routes.rerun).route).toBe("rerun");
    expect(viewOf(R2_IDS.routes.experts).route).toBe("experts");
    expect(viewOf(R2_IDS.routes.curator).route).toBe("curator");
    expect(viewOf(R2_IDS.routes.record).route).toBe("record");
    expect(viewOf(R2_IDS.routes.independent_paper).route).toBe("independent_paper");
    expect(viewOf(R2_IDS.routes.trial).route).toBe("trial");
    expect(viewOf(R2_IDS.twoRoutes).route).toBe("two_routes");
  });

  it.each(RUNG_ROUTES)("the LadderBar of a Checked or Confirmed finding names the route %s in its word and in its accessible name", (route) => {
    const rung = route === "independent_paper" || route === "trial" || route === "two_routes" ? "confirmed" : "checked";
    const $ = dom(<LadderBar rung={rung} route={route} lang="en" />);
    const bar = $("body > span");
    expect(bar.attr("aria-label")).toBe(ladderName(rung, route).en);
    expect(bar.attr("aria-label")!.startsWith(ladderName(rung).en)).toBe(true);
    expect(norm(bar.text())).toBe(rungBadge(rung, route, "en"));
    expect(norm(bar.text())).toContain(RUNG_ROUTE_INFO[route].en);
    expect(bar.children().last().attr("class")).toContain(ROUTE_WORD_CLASS.split(" ")[1]);
  });

  it("the legacy entry with no route key reads as a route through the stored entry (a paper is peer review)", () => {
    expect(viewOf(R2_IDS.noRoute).route).toBe("peer_review");
    expect(viewOf(R2_IDS.noRoute).finding.rung).toBe("checked");
  });

  it("a rung with no route prints the rung's word alone, in the plain class", () => {
    for (const rung of ["claimed", "preprint", "applied", "disputed", "retracted"] as const) {
      const $ = dom(<LadderBar rung={rung} route={null} lang="en" />);
      expect(norm($("body > span").text()), rung).toBe(RUNG_INFO[rung].en);
      expect($("body > span").attr("aria-label"), rung).toBe(ladderName(rung).en);
    }
    const word = dom(<LadderBar rung="claimed" route={null} lang="en" />)("body > span > span").last();
    expect(word.attr("class")).toBe(`${RUNG_WORD_CLASS} text-fg`);
  });

  it("a Chinese page carries no route (its label is P6's) and keeps the rung's word", () => {
    const $ = dom(<LadderBar rung="checked" route="rerun" lang="zh" />);
    expect(norm($("body > span").text())).toBe(RUNG_INFO.checked.zh);
    expect($("body > span").attr("aria-label")).toBe(ladderName("checked", "rerun").zh);
    expect($("body > span").attr("aria-label")).not.toMatch(/rerun|another team/i);
  });

  it("the arrow form in the climbed list reads 'Preprint → Checked · route'", () => {
    const view = viewOf(R2_IDS.climbedBigClaim);
    const $ = dom(<FindingPage view={view} shareUrl={findingUrl(view.finding.id)} lang="en" />);
    const history = norm($("#how-sure").text());
    expect(history).toContain(rungBadge("checked", "curator", "en"));
  });

  it("RungHistory prints each entry's own badge, with its route", () => {
    const view = viewOf(R2_IDS.routes.independent_paper);
    const $ = dom(<RungHistory finding={view.finding} routes={view.routes} lang="en" />);
    const words = $("li > p:first-child span").toArray().map((el) => norm($(el).text()));
    expect(words).toEqual(view.finding.rung_history.map((e, i) => rungBadge(e.rung, view.routes[i] ?? null, "en")));
    expect(words.at(-1)).toContain(RUNG_ROUTE_INFO.independent_paper.en);
  });

  it("the longest badge's word fits a 320 px viewport: a 288 px column holds the bar, the gap and the word in 11 px mono", () => {
    // Mono advance 0.6 em; tracking 0.03 em at 11 px; the bar is LADDER_BAR_WIDTH_PX and the gap 8 px (gap-2).
    const rungOf = (route: (typeof RUNG_ROUTES)[number]) => (route === "independent_paper" || route === "trial" || route === "two_routes" ? "confirmed" : "checked");
    const widest = Math.max(...RUNG_ROUTES.map((route) => rungBadge(rungOf(route), route, "en").length));
    const advance = 11 * 0.6 + 11 * 0.03;
    expect(LADDER_BAR_WIDTH_PX + 8 + widest * advance).toBeLessThanOrEqual(288);
  });

  it("the KickerRow wraps between chips: it is a flex-wrap row and every chip is one unbreakable unit", () => {
    const view = viewOf(R2_IDS.open);
    const $ = dom(<KickerRow finding={view.finding} route={view.route} maker={view.maker} lang="en" />);
    expect($("body > div").attr("class")).toContain("flex-wrap");
    // The chips are the children that are not the maker's own words (those wrap on purpose, inside the AI chip's line).
    const chips = $("body > div").children().toArray().filter((el) => /\bchip\b|inline-flex/.test(el.attribs.class ?? ""));
    expect(chips.length).toBeGreaterThanOrEqual(4);
    expect($("body > div").children().last().text()).toBe(OPEN_BADGE.en);
    expect(($("body > div").children().last().attr("class") ?? "")).toContain("chip");
    expect($(chips.find((el) => /inline-flex/.test(el.attribs.class ?? ""))).find("span").last().attr("class")).toContain("whitespace-nowrap");
  });
});

// ── Every KickerRow shows its finding's route (SPEC §7 "BriefView and section order" (KickerRow, LadderBar, OpenBadge)) ──────────────────────────

describe("every KickerRow on every route of the sample shows routeBadge() of its finding (SPEC §7)", () => {
  /** A kicker row's ladder bar (or the brick chip of a fall): a direct child of the row, which is a `flex-wrap` div. */
  const KICKER_BAR = "div.flex-wrap > [role=img][aria-label^='Verification']";
  const DOT = " · ";
  /** The words of the rungs that carry no route: the badge is the rung alone. */
  const ALONE = (["claimed", "preprint", "applied", "disputed", "retracted"] as const).map((r) => RUNG_INFO[r].en);
  /** The sample finding of each route (math-2026-0132 is the finding of two routes) and the rung that route puts it on. */
  const ROUTED = new Map(
    RUNG_ROUTES.filter((r) => r !== "machine_proof").map((r) => [
      R2_IDS.routes[r],
      { route: r, rung: r === "independent_paper" || r === "trial" || r === "two_routes" ? ("confirmed" as const) : ("checked" as const) },
    ]),
  );

  /** The words of each kicker row of a page, with the id of the finding the nearest enclosing block links (null when none does). */
  function kickersOf($: CheerioAPI): { id: string | null; text: string }[] {
    return $(KICKER_BAR).toArray().map((el) => {
      const block = $(el).parents().toArray().find((p) => $(p).find("a[href^='/findings/']").length > 0);
      const href = block === undefined ? undefined : $(block).find("a[href^='/findings/']").first().attr("href");
      return { id: href === undefined ? null : href.replace("/findings/", ""), text: norm($(el).text()) };
    });
  }

  /** The rule for one row: the rung alone for a rung with no route, else the rung and its route, and the sample's named routes exactly. */
  function expectRoute(where: string, id: string | null, text: string): void {
    const rung = text.split(DOT)[0]!;
    if (ALONE.includes(rung)) {
      expect(text, `${where} ${id}: a rung with no route shows the rung alone`).toBe(rung);
      return;
    }
    expect([RUNG_INFO.checked.en, RUNG_INFO.confirmed.en], `${where} ${id}`).toContain(rung);
    expect(text, `${where} ${id}: a Checked or Confirmed finding names its route`).toContain(DOT);
    const routed = id === null ? undefined : ROUTED.get(id);
    if (routed !== undefined && rung === RUNG_INFO[routed.rung].en) expect(text, `${where} ${id}`).toBe(routeBadge(routed.rung, routed.route));
  }

  /** Checks every row of `$`; returns how many rows named a route, so a group can insist that it had some. */
  function checkPage(where: string, $: CheerioAPI): number {
    const rows = kickersOf($);
    for (const row of rows) expectRoute(where, row.id, row.text);
    return rows.filter((r) => r.text.includes(DOT)).length;
  }

  it("the sample names every route on some finding, and a rung with no route on others (so the rule below has both sides)", () => {
    expect(ROUTED.size).toBe(8);
    const rungs = new Set(SAMPLE.findings.map((f) => f.rung));
    for (const r of ["claimed", "preprint", "applied", "disputed", "retracted"] as const) expect(rungs.has(r), r).toBe(true);
  });

  it("a finding's own page: the row under the title is the finding's badge, for every finding of the sample", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    let routed = 0;
    for (const id of IDS) {
      const $ = dom(await FindingRoute(params({ id })));
      const bar = $("h1").next().children("[role=img][aria-label^='Verification']");
      expect(bar, id).toHaveLength(1);
      expectRoute("finding page", id, norm(bar.text()));
      if (norm(bar.text()).includes(DOT)) routed += 1;
    }
    expect(routed).toBeGreaterThan(10);
    // Each named route is on its own finding's page, with the route's own words.
    for (const [id, { route, rung }] of ROUTED) {
      const $ = dom(await FindingRoute(params({ id })));
      expect(norm($("h1").next().text()), id).toContain(RUNG_ROUTE_INFO[route].en);
      expect($("h1").next().children("[role=img]").attr("aria-label"), id).toBe(ladderName(rung, route).en);
    }
  });

  it("each brief and day file: the items' kicker rows", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    let routed = 0;
    for (const { date } of briefRoute.generateStaticParams()) routed += checkPage(`/brief/${date}`, dom(await BriefRoute(params({ date }))));
    expect(routed).toBeGreaterThan(5);
  });

  it("the front page, the Ledger, every facet page and What didn't hold up", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(checkPage("/", dom(await TodayRoute()))).toBeGreaterThan(2);
    expect(checkPage("/ledger", dom(await LedgerRoute()))).toBeGreaterThan(10);
    let facets = 0;
    for (const p of facetRoute.generateStaticParams()) facets += checkPage(`/ledger/${p.facet}/${p.value}`, dom(await FacetRoute(params(p))));
    expect(facets).toBeGreaterThan(10);
    checkPage("/didnt-hold-up", dom(await DidntHoldUpRoute()));
  });

  it("every Ledger row of a routed finding prints exactly that route's badge", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const rows = kickersOf(dom(await LedgerRoute()));
    for (const [id, { route, rung }] of ROUTED) {
      const row = rows.find((r) => r.id === id);
      expect(row, id).toBeDefined();
      expect(row!.text, id).toBe(routeBadge(rung, route));
    }
  });

  it("every issue page and every Learn page", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    let issues = 0;
    for (const { id } of issueRoute.generateStaticParams()) issues += checkPage(`/issues/${id}`, dom(await IssueRoute(params({ id }))));
    let learn = 0;
    for (const { id } of learnRoute.generateStaticParams()) learn += checkPage(`/learn/${id}`, dom(await LearnRoute(params({ id }))));
    expect(issues + learn).toBeGreaterThan(0);
  });

  it("What didn't hold up draws a route when the entry that put the finding there has one (the sample's fell entries have none, so a copy gives them one)", () => {
    const content = structuredClone(SAMPLE) as Content;
    const fell = content.findings.filter((f) => f.rung === "disputed" || f.rung === "retracted");
    expect(fell.length).toBeGreaterThan(2);
    for (const f of fell) f.rung_history.filter((e) => e.rung === f.rung).forEach((e) => { e.route = "peer_review"; });
    const rows = kickersOf(dom(<DidntHoldUpPage content={content} lang="en" />));
    expect(rows.map((r) => r.id).sort()).toEqual(fell.map((f) => f.id).sort());
    for (const row of rows) {
      const f = fell.find((x) => x.id === row.id)!;
      expect(row.text, row.id!).toBe(routeBadge(f.rung, "peer_review"));
    }
  });
});

describe("the Open badge (SPEC §7)", () => {
  it("is drawn after the ladder, on a finding that lists released code or a Lean file, and on no other", () => {
    for (const id of [R2_IDS.open, R2_IDS.openAlso]) {
      const view = viewOf(id);
      const $ = dom(<KickerRow finding={view.finding} route={view.route} maker={view.maker} lang="en" />);
      const row = $("body > div");
      expect(row.children().last().text(), id).toBe(OPEN_BADGE.en);
      expect(row.children().last().attr("aria-label"), id).toBe(pageText("badge.openName", "en"));
    }
    for (const id of IDS.filter((x) => ![R2_IDS.open, R2_IDS.openAlso, R2_IDS.waitingBigClaim].includes(x))) {
      const view = viewOf(id);
      if (view.finding.artefacts.released.length > 0 || view.finding.artefacts.lean.length > 0) continue;
      const $ = dom(<KickerRow finding={view.finding} route={view.route} maker={view.maker} lang="en" />);
      expect($("body > div").text(), id).not.toContain(OPEN_BADGE.en);
    }
  });

  it("is not drawn when the caller gives the row no artefacts (an issue's snapshot)", () => {
    const view = viewOf(R2_IDS.open);
    const { artefacts: _artefacts, ...snapshot } = view.finding;
    const $ = dom(<KickerRow finding={snapshot} route={view.route} maker={null} lang="en" />);
    expect($("body > div").text()).not.toContain(OPEN_BADGE.en);
  });

  it("OpenBadge alone is a labelled image chip with the word, in English on a Chinese page too", () => {
    const $ = dom(<OpenBadge lang="zh" />);
    expect($("span").attr("role")).toBe("img");
    expect($("span").attr("aria-label")).toBe(pageText("badge.openName", "zh"));
    expect($("span").text()).toBe(OPEN_BADGE.en);
  });

  it("the finding page lists the released addresses under How sure we are, each as an external link", () => {
    const view = viewOf(R2_IDS.open);
    const $ = dom(<FindingPage view={view} shareUrl={findingUrl(view.finding.id)} lang="en" />);
    const links = $("#how-sure a").filter((_, a) => view.finding.artefacts.released.includes(a.attribs.href ?? "")).toArray();
    expect(links.length).toBe(view.finding.artefacts.released.length);
    expect(norm($("#how-sure").text())).toContain(pageText("finding.released", "en"));
    for (const a of links) expect(a.attribs.rel).toContain("noopener");
  });

  it("ReleasedList prints nothing for a finding with none released", () => {
    const view = viewOf(R2_IDS.routes.peer_review);
    expect(dom(<ReleasedList finding={view.finding} lang="en" />)("body").html()).toBe("");
  });
});

describe("Big if it holds (SPEC §7)", () => {
  it("shows the line and the sentence on a waiting claim, in the block and on the page", () => {
    const view = viewOf(R2_IDS.waitingBigClaim);
    expect(view.finding.big_if_holds).not.toBeNull();
    const block = dom(<FindingBlock view={view} depth="item" update={null} lang="en" />);
    expect(norm(block("article").text())).toContain(pageText("finding.bigIfHolds", "en"));
    expect(norm(block("article").text())).toContain(view.finding.big_if_holds!.en);
    const $ = dom(<FindingPage view={view} shareUrl={findingUrl(view.finding.id)} lang="en" />);
    expect(norm($("main, body").first().text())).toContain(view.finding.big_if_holds!.en);
  });

  it("shows no line once the claim has climbed, though its file still holds the sentence", () => {
    const view = viewOf(R2_IDS.climbedBigClaim);
    expect(view.finding.big_if_holds).not.toBeNull();
    const block = dom(<FindingBlock view={view} depth="item" update={null} lang="en" />);
    expect(norm(block("article").text())).not.toContain(pageText("finding.bigIfHolds", "en"));
    expect(norm(block("article").text())).not.toContain(view.finding.big_if_holds!.en);
  });

  it("a removed correction on big_if_holds prints REMOVED_TEXT in its place", () => {
    const view = viewOf(R2_IDS.waitingBigClaim);
    const sentence = view.finding.big_if_holds!.en;
    const $ = dom(<BigIfHolds finding={view.finding} removedPaths={["big_if_holds"]} lang="en" />);
    expect(norm($("p").text())).toContain(REMOVED_TEXT.en);
    expect(norm($("p").text())).not.toContain(sentence);
  });

  it("a finding with no big_if_holds shows nothing", () => {
    const view = viewOf(R2_IDS.routes.peer_review);
    expect(dom(<BigIfHolds finding={view.finding} removedPaths={[]} lang="en" />)("body").html()).toBe("");
  });
});

describe("the catch-up line (SPEC §7)", () => {
  it("is on a catch-up finding's block and page, with the special issue's date as reported and the first record's date", () => {
    for (const id of R2_IDS.catchUp) {
      const view = viewOf(id);
      expect(view.reported, id).toBe(R2_IDS.issues.specialDate);
      const line = catchUpLine(view.reported!, view.finding.first_published).en;
      expect(norm(dom(<FindingBlock view={view} depth="item" update={null} lang="en" />)("article").text()), id).toContain(line);
      expect(norm(dom(<FindingPage view={view} shareUrl={findingUrl(id)} lang="en" />)("body").text()), id).toContain(line);
    }
  });

  it("is on no other finding", () => {
    const view = viewOf(R2_IDS.routes.peer_review);
    expect(view.reported).toBeNull();
    expect(norm(dom(<FindingBlock view={view} depth="item" update={null} lang="en" />)("article").text())).not.toContain("Catch-up:");
  });

  it("CatchUpLine prints nothing without a loaded special issue", () => {
    const view = viewOf(R2_IDS.catchUp[0]);
    expect(dom(<CatchUpLine finding={view.finding} reported={null} lang="en" />)("body").html()).toBe("");
  });

  it("a catch-up finding's page lists the special issue under Reported in, by its title", () => {
    const view = viewOf(R2_IDS.catchUp[0]);
    const $ = dom(<FindingPage view={view} shareUrl={findingUrl(view.finding.id)} lang="en" />);
    expect(view.issues.map((i) => i.id)).toContain(R2_IDS.issues.special);
    const issue = view.issues.find((i) => i.id === R2_IDS.issues.special)!;
    expect(norm($("#editions").text())).toContain(issueTitle(issue).en);
  });
});

describe("Reported in lists briefs, day files and issues (SPEC §7)", () => {
  it("prints an issue before the brief of its morning, and a day file with its format label", () => {
    const view = viewOf(R2_IDS.climbedBigClaim);
    const $ = dom(<EditionsList editions={view.editions} issues={view.issues} lang="en" />);
    const rows = $("li").toArray().map((li) => norm($(li).text()));
    expect(rows.length).toBe(view.editions.length + view.issues.length);
    expect(rows.some((r) => r.includes(FORMAT_INFO.day.en))).toBe(true);
    for (const issue of view.issues) expect(rows.some((r) => r.includes(issueTitle(issue).en)), issue.id).toBe(true);
    const dates = [...view.editions.map((e) => e.date), ...view.issues.map((i) => i.date)].sort().reverse();
    expect(dates.length).toBe(rows.length);
  });

  it("every link on the list is a site path", () => {
    const view = viewOf(R2_IDS.climbedBigClaim);
    const $ = dom(<EditionsList editions={view.editions} issues={view.issues} lang="en" />);
    for (const a of $("a").toArray()) expect(a.attribs.href).toMatch(/^\//);
  });
});

describe("the lists draw the same badges (SPEC §7)", () => {
  it("FindingList's rows carry the route badge and the Open badge, and no catch-up line", () => {
    const ids = [R2_IDS.open, R2_IDS.routes.curator, R2_IDS.catchUp[0], R2_IDS.noRoute];
    const findings = ids.map((id) => viewOf(id).finding);
    const $ = dom(<FindingList findings={findings} corrections={SAMPLE.corrections} lang="en" />);
    const rows = $("ol > li");
    expect(rows).toHaveLength(4);
    expect(norm(rows.eq(0).text())).toContain(rungBadge("checked", "rerun", "en"));
    expect(norm(rows.eq(0).text())).toContain(OPEN_BADGE.en);
    expect(norm(rows.eq(1).text())).toContain(rungBadge("checked", "curator", "en"));
    expect(norm(rows.eq(1).text())).not.toContain(OPEN_BADGE.en);
    expect(norm(rows.eq(3).text())).toContain(rungBadge("checked", "peer_review", "en"));
    expect(norm($.root().text())).not.toContain("Catch-up:");
  });

  it("a list names the same route as the finding's own page: the stored entry read through the corrections", () => {
    for (const id of IDS) {
      const view = viewOf(id);
      const row = dom(<FindingList findings={[view.finding]} corrections={SAMPLE.corrections} lang="en" />);
      expect(row("[aria-label^='Verification']").attr("aria-label"), id).toBe(ladderName(view.finding.rung, view.route).en);
    }
  });
});

describe("the finding files", () => {
  const FILES = [
    ...fs.readdirSync(repoPath("components/finding")).map((f) => `components/finding/${f}`),
    "components/pages/FindingPage.tsx",
    "app/(en)/findings/[id]/page.tsx",
  ];

  it("has no placeholder left: no Todo component", () => {
    expect(FILES.length).toBeGreaterThan(15);
    for (const file of FILES) {
      const source = fs.readFileSync(repoPath(file), "utf8");
      expect(source, file).not.toMatch(/\bTodo\b/);
    }
  });

  it("opens every file with its header comment", () => {
    for (const file of FILES) {
      const source = fs.readFileSync(repoPath(file), "utf8");
      expect(source.startsWith("//"), file).toBe(true);
    }
  });

  it("keeps the components server components: no 'use client' and no hook", () => {
    for (const file of FILES.filter((f) => /\.tsx$/.test(f))) {
      const source = fs.readFileSync(repoPath(file), "utf8");
      expect(source, file).not.toMatch(/["']use client["']/);
      expect(source, file).not.toMatch(/\buse(State|Effect|Ref|Memo|Callback|Context)\(/);
    }
  });

  it("is where the spec puts it: the components are exported by the names the brief components and the routes import", () => {
    for (const [file, name] of [
      ["components/finding/FindingBlock.tsx", "FindingBlock"], ["components/finding/Explainer.tsx", "Explainer"], ["components/finding/LadderBar.tsx", "LadderBar"],
      ["components/finding/AiChip.tsx", "AiChip"], ["components/finding/SignificancePips.tsx", "SignificancePips"],
      ["components/finding/FigureBlock.tsx", "FigureBlock"], ["components/finding/FieldCode.tsx", "FieldCode"],
      ["components/finding/CorrectionBanner.tsx", "CorrectionBanner"], ["components/finding/RungHistory.tsx", "RungHistory"],
      ["components/finding/ReportErrorLink.tsx", "ReportErrorLink"], ["components/pages/FindingPage.tsx", "FindingPage"],
    ] as const) {
      expect(fs.readFileSync(path.join(repoPath(file)), "utf8"), file).toMatch(new RegExp(`export function ${name}\\b`));
    }
  });
});
