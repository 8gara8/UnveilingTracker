// The tests of the page components (SPEC §7 "Site tests (P4)"): /ledger, /ledger/[facet]/[value], /glossary, /didnt-hold-up, /archive, /methodology and
// /about, each rendered with `renderToStaticMarkup` for the sample, the empty folder and the copies the spec names (a term's and an edition's
// correction, a finding refiled to another field, a term hidden for its own name, open and rejected reports, a status run of more than 14
// days), the markup read with cheerio. The rules these pages keep: the loaded content alone is read (never `archive-index.json`), the
// words come from lib/page-text.ts, every stored text goes through `PlainText` and every address through `ExternalLink` or `Link`, no stored
// record's Chinese is read in P4, a hidden term's id is printed nowhere, and lib/markdown.ts is imported by MethodologyPage alone. No network,
// no clock; every content folder is read, never edited (a case that needs another state loads a temporary copy).
//
// New for this project; Cyber's tests/site.test.tsx covers its pages in one file and has no counterpart for a Ledger, a Glossary or reports.
import fs from "node:fs";
import type { CheerioAPI } from "cheerio";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import AboutRoute, * as aboutRoute from "@/app/(en)/about/page";
import ArchiveRoute, * as archiveRoute from "@/app/(en)/archive/page";
import DidntHoldUpRoute, * as didntHoldUpRoute from "@/app/(en)/didnt-hold-up/page";
import GlossaryRoute, * as glossaryRoute from "@/app/(en)/glossary/page";
import FacetRoute, * as facetRoute from "@/app/(en)/ledger/[facet]/[value]/page";
import LedgerRoute, * as ledgerRoute from "@/app/(en)/ledger/page";
import MethodologyRoute, * as methodologyRoute from "@/app/(en)/methodology/page";
import { KickerRow } from "@/components/finding/KickerRow";
import { findingRoute } from "@/components/finding/route";
import { AboutPage } from "@/components/pages/AboutPage";
import { ArchivePage } from "@/components/pages/ArchivePage";
import { DidntHoldUpPage } from "@/components/pages/DidntHoldUpPage";
import { FacetPage } from "@/components/pages/FacetPage";
import { GlossaryPage } from "@/components/pages/GlossaryPage";
import { LedgerPage } from "@/components/pages/LedgerPage";
import { MethodologyPage } from "@/components/pages/MethodologyPage";
import { reportRows, parseCredits } from "@/components/pages/about-data";
import { archiveRows } from "@/components/pages/archive-text";
import { fellCases } from "@/components/pages/fell-data";
import { chipMakers, facetGroups, groupByYear } from "@/components/pages/ledger-data";
import { ZhRuns, zhRuns } from "@/components/pages/ZhRuns";
import {
  FEED_DAYS, ROUTE_MEANINGS, STYLE_NUMBERS, STYLE_SECTIONS, allowlistRows, configVersionRows, feedRows, journalSplit, lastStatusDays, logTarget, routeRows,
} from "@/components/pages/methodology-data";
import { R2_IDS } from "@/fixtures/src/site-r2";
import { loadConfig } from "@/lib/config";
import { loadContent, weekdayBriefs, type Content } from "@/lib/content";
import { section } from "@/lib/markdown";
import {
  allowlistGroup, claimedBy, correctionWord, editionTime, feedDaysOk, feedsNote, feedStatusLabel, fewerStatusDays, findingCount, journalsCounted, ledgerLine,
  issueTitle, longDateText, pageText, paceVerdicts, paceWindows, reportDates, rulesDated, reportStatus, shortDateText, yearLabel, editionsLine, facetHeading, fellSince,
  type Facet,
} from "@/lib/page-text";
import { isDayFile, type WeekdayBrief } from "@/lib/schema/brief";
import type { Finding } from "@/lib/schema/finding";
import type { Correction, Report } from "@/lib/schema/misc";
import type { StatusFile } from "@/lib/schema/status";
import { editionPath, findingPath, glossaryPath, issueFormUrl, issuePath, learnPath, ledgerFacetPath, repoFileUrl, repoUrl } from "@/lib/site";
import {
  correctionsNewestFirst, facetLabel, filedFindingById, filedFindingsNewestFirst, findingsForFacet, ledgerFacetParams,
} from "@/lib/site-data";
import { FIELD_INFO, REMOVED_TEXT, REPORT_KINDS, REPORT_KIND_INFO, RUNG_INFO, RUNG_ROUTES, RUNG_ROUTE_INFO, fieldGlyph } from "@/lib/vocab";
import { fallbackImage } from "@/lib/site-meta";
import { load, patchJson, plant } from "@/tests/helpers/content-folder";
import {
  EMPTY_CONTENT_DIR, SITE_CONTENT_DIR, SITE_QUIET_CONTENT_DIR, copyContent, dom, html, params, repoPath, restoreSiteEnv, setSiteEnv, sourceFiles,
} from "@/tests/helpers/site-render";

// ── Shared ────────────────────────────────────────────────────────────────────────────────────────

const quiet = { fresh: true, log: () => {} } as const;
const SAMPLE = loadContent(SITE_CONTENT_DIR, quiet);
const EMPTY = loadContent(EMPTY_CONTENT_DIR, quiet);
const CONFIG = loadConfig();
const STYLE_MD = fs.readFileSync(repoPath("routine", "STYLE.md"), "utf8");
const SOURCES_MD = fs.readFileSync(repoPath("docs", "SOURCES.md"), "utf8");

afterEach(restoreSiteEnv);

/** A text read from markup with its runs of white space made single. */
const squash = (text: string): string => text.replace(/\s+/g, " ").trim();
/** The `href` of every element the selector finds, in document order. */
const hrefs = ($: CheerioAPI, selector: string): string[] => $(selector).map((_, el) => $(el).attr("href") ?? "").get();
/** The squashed text of every element the selector finds. */
const texts = ($: CheerioAPI, selector: string): string[] => $(selector).map((_, el) => squash($(el).text())).get();

/** A correction with every field filled in; a case names only what it changes. */
function correction(over: Partial<Correction> & { id: string }): Correction {
  return {
    date: "2026-10-16", finding_id: null, edition_date: null, term_id: null, issue_id: null, learn_id: null, type: "correction", path: "explainer.how_sure",
    before: { en: "The earlier text.", zh: null }, after: { en: "The new text.", zh: null }, reason: { en: "A made-up reason.", zh: null },
    source_url: null, trigger: "editor", report_id: null, ...over,
  };
}

/** A reader report with every field filled in. */
function report(over: Partial<Report> & { id: string }): Report {
  return {
    received: "2026-10-16T09:00:00+08:00", issue_number: 9, finding_id: "bio-2026-0143", kind: "fact", evidence_url: null, status: "open",
    decided_by: null, resolved_on: null, reason: null, correction_id: null, ...over,
  };
}

/** `content` with corrections and reports added (the loaded lists are never changed). */
function withRecords(content: Content, extra: { corrections?: Correction[]; reports?: Report[] }): Content {
  return { ...content, corrections: [...content.corrections, ...(extra.corrections ?? [])], reports: [...content.reports, ...(extra.reports ?? [])] };
}

/** A stored finding with `change` applied, in a copy of `content` (the loaded records are never changed). */
function withFinding(content: Content, id: string, change: (finding: Finding) => Finding): Content {
  expect(content.findings.some((f) => f.id === id), id).toBe(true);
  return { ...content, findings: content.findings.map((f) => (f.id === id ? change(f) : f)) };
}

/** `content` with a `removed` correction that took the first AI system's `maker` or `name` of finding `id`, whose stored text is then `REMOVED_TEXT` (SPEC §4.10). */
function withRemovedSystem(content: Content, id: string, field: "maker" | "name"): Content {
  const stored = withFinding(content, id, (f) => ({
    ...f,
    ai: { ...f.ai, systems: f.ai.systems.map((system, i) => (i === 0 ? { ...system, [field]: REMOVED_TEXT.en } : system)) },
  }));
  return withRecords(stored, {
    corrections: [correction({ id: "C-0003", finding_id: id, type: "removed", path: `ai.systems.0.${field}`, before: { en: "Removed.", zh: null }, after: REMOVED_TEXT })],
  });
}

/** An L10n whose English is `en`. */
const english = (en: string) => ({ en, zh: null });

/** A hostile text that only `tag` can have come from: a markup string and a defanged address, which `PlainText` must print as `<code>`. */
const hostile = (tag: string): string => `<script>${tag}()</script> hxxps://${tag}[.]example/x`;
const defangedOf = (tag: string): string => `hxxps://${tag}[.]example/x`;

/**
 * Asserts that each `tag` planted with `hostile()` shows on the page as inert text: the markup is escaped, the defanged address is its own
 * `<code>` and no link holds it. A site that prints the text without `PlainText` leaves the address outside a `<code>` and fails here.
 * `within` is the selector of the part of the page the tags must show in (its first match), for text that another component of the page
 * prints too, so that one site's `PlainText` cannot hide behind the other's.
 */
function expectInert(element: ReactElement, tags: readonly string[], where: string, within?: string): void {
  const $ = dom(element);
  expect(html(element), where).not.toContain("<script");
  const root = within === undefined ? $.root() : $(within).first();
  expect(root, `${where}: ${within}`).toHaveLength(1);
  const markup = $.html(root);
  for (const tag of tags) {
    expect(markup, `${where}: ${tag} escaped`).toContain(`&lt;script&gt;${tag}()&lt;/script&gt;`);
    expect(root.find("code").filter((_, c) => $(c).text() === defangedOf(tag)), `${where}: ${tag} as code`).not.toHaveLength(0);
    expect(root.find(`a[href*="${tag}"]`), `${where}: ${tag} is no link`).toHaveLength(0);
  }
}

const HAN = /\p{Script=Han}/u;

/** The text of every text node of the page with a Han character whose nearest `lang` is not `zh-Hant-TW` (SPEC Appendix A.4). */
function hanOutsideLang(element: ReactElement): string[] {
  const $ = dom(element);
  const outside: string[] = [];
  $("*").contents().each((_, node) => {
    if (node.type !== "text" || !HAN.test(node.data)) return;
    if ($(node.parent!).closest("[lang]").attr("lang") !== "zh-Hant-TW") outside.push(squash(node.data));
  });
  return outside;
}

/** Every page of the Ledger, the Glossary, What didn't hold up, the Archive, Methodology and About for `content`, as `[route, element]`, in English. */
function everyPage(content: Content): [string, ReactElement][] {
  return [
    ["/ledger", <LedgerPage key="a" content={content} lang="en" />],
    ...ledgerFacetParams(content).map((p) => [`/ledger/${p.facet}/${p.value}`, <FacetPage key={`${p.facet}/${p.value}`} content={content} facet={p.facet} value={p.value} lang="en" />] as [string, ReactElement]),
    ["/glossary", <GlossaryPage key="b" content={content} lang="en" />],
    ["/didnt-hold-up", <DidntHoldUpPage key="c" content={content} lang="en" />],
    ["/archive", <ArchivePage key="d" content={content} lang="en" />],
    ["/methodology", <MethodologyPage key="e" content={content} lang="en" />],
    ["/about", <AboutPage key="f" content={content} lang="en" />],
  ];
}

// ── Every page ────────────────────────────────────────────────────────────────────────────────────

describe("Every page of the Ledger, the Glossary, What didn't hold up, the Archive, Methodology and About", () => {
  it.each([["the sample", SAMPLE], ["the empty folder", EMPTY]] as const)("renders with %s: one h1 that is its own label, no placeholder, no raw markup of stored text", (_name, content) => {
    for (const [route, element] of everyPage(content)) {
      const $ = dom(element);
      expect($("h1"), route).toHaveLength(1);
      expect($("h1").text().length, route).toBeGreaterThan(0);
      expect(html(element), route).not.toMatch(/TODO\(|data-todo|STUB/);
      expect($("script,style,iframe,img,object"), route).toHaveLength(0);
    }
  });

  it("each page's h1 is the label of its tab, and a facet page's is the facet's heading", () => {
    expect(dom(<LedgerPage content={SAMPLE} lang="en" />)("h1").text()).toBe(pageText("nav.ledger", "en"));
    expect(dom(<GlossaryPage content={SAMPLE} lang="en" />)("h1").text()).toBe(pageText("nav.glossary", "en"));
    expect(dom(<DidntHoldUpPage content={SAMPLE} lang="en" />)("h1").text()).toBe(pageText("nav.didntHoldUp", "en"));
    expect(dom(<ArchivePage content={SAMPLE} lang="en" />)("h1").text()).toBe(pageText("nav.archive", "en"));
    expect(dom(<MethodologyPage content={SAMPLE} lang="en" />)("h1").text()).toBe(pageText("nav.methodology", "en"));
    expect(dom(<AboutPage content={SAMPLE} lang="en" />)("h1").text()).toBe(pageText("nav.about", "en"));
    expect(dom(<FacetPage content={SAMPLE} facet="field" value="biology" lang="en" />)("h1").text()).toBe(facetHeading("field", facetLabel("field", "biology")!).en);
  });

  it("never skips a heading level: after the h1 comes an h2, and an h3 only under an h2", () => {
    for (const [route, element] of everyPage(SAMPLE)) {
      const levels = dom(element)("h1, h2, h3, h4, h5, h6").map((_, h) => Number(h.tagName.slice(1))).get();
      expect(levels[0], route).toBe(1);
      levels.forEach((level, i) => {
        if (i > 0) expect(level, `${route} heading ${i}`).toBeLessThanOrEqual(levels[i - 1]! + 1);
      });
    }
  });

  it("every link is a site path or an https address, and an outside address carries rel=\"noopener noreferrer\" and no target", () => {
    for (const [route, element] of everyPage(SAMPLE)) {
      const $ = dom(element);
      $("a").each((_, a) => {
        const href = $(a).attr("href") ?? "";
        expect(href, route).toMatch(/^(?:\/[^/\\]|\/$|#|https:\/\/)/);
        expect($(a).attr("target"), `${route} ${href}`).toBeUndefined();
        if (href.startsWith("https://")) expect($(a).attr("rel"), `${route} ${href}`).toBe("noopener noreferrer");
      });
    }
  });

  it("reads no stored record's Chinese: a page in English prints none of it, while the same marks do show when a page asks for Chinese", () => {
    const MARK = "ZHMARK";
    const marked = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(marked);
      if (value === null || typeof value !== "object") return value;
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === "zh" ? overwrite(v) : marked(v)]));
    };
    const overwrite = (value: unknown): unknown => {
      if (typeof value === "string") return MARK;
      if (Array.isArray(value)) return value.map(overwrite);
      if (value === null || typeof value !== "object") return value;
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, overwrite(v)]));
    };
    const content: Content = {
      ...SAMPLE,
      briefs: marked(SAMPLE.briefs) as WeekdayBrief[],
      findings: marked(SAMPLE.findings) as Content["findings"],
      terms: marked(SAMPLE.terms) as Content["terms"],
      corrections: marked(SAMPLE.corrections) as Content["corrections"],
      reports: marked(SAMPLE.reports) as Content["reports"],
    };
    // The control: the Ledger's rows do read a title's Chinese when they are asked for Chinese, so the marks can be seen.
    expect(html(<LedgerPage content={content} lang="zh" />)).toContain(MARK);
    for (const [route, element] of everyPage(content)) expect(html(element), route).not.toContain(MARK);
  });
});

/**
 * How many of the sample's findings each facet value has, counted from the stored files `fixtures/site-content/findings/*.json` themselves
 * (field, rung, AI role and the year of the id), not through the site's own selectors. The sample grew in R2 (29 findings), so the numbers are read,
 * not written; no correction of the sample refiles a finding, so the stored value is the filed one.
 */
const SAMPLE_FINDING_FILES = fs.readdirSync(repoPath(SITE_CONTENT_DIR, "findings")).filter((n) => n.endsWith(".json"))
  .map((n) => JSON.parse(fs.readFileSync(repoPath(SITE_CONTENT_DIR, "findings", n), "utf8")) as Finding);
const SAMPLE_COUNT = SAMPLE_FINDING_FILES.length;
const tally = (values: string[]): Record<string, number> => values.reduce<Record<string, number>>((acc, v) => ({ ...acc, [v]: (acc[v] ?? 0) + 1 }), {});
const SAMPLE_FACET_COUNTS = {
  field: tally(SAMPLE_FINDING_FILES.map((f) => f.field)),
  rung: tally(SAMPLE_FINDING_FILES.map((f) => f.rung)),
  role: tally(SAMPLE_FINDING_FILES.map((f) => f.ai.role)),
  year: tally(SAMPLE_FINDING_FILES.map((f) => f.id.split("-")[1]!)),
} as Record<Facet, Record<string, number>>;

// ── /ledger ───────────────────────────────────────────────────────────────────────────────────────

describe("Ledger (SPEC §6 /ledger)", () => {
  const $ = dom(<LedgerPage content={SAMPLE} lang="en" />);
  const filed = filedFindingsNewestFirst(SAMPLE);

  it("says how many findings there are under the heading", () => {
    expect(filed).toHaveLength(SAMPLE_COUNT);
    expect(squash($("h1").next().text())).toBe(ledgerLine(SAMPLE_COUNT).en);
  });

  it("lists every finding once, newest first, each as a link to its page", () => {
    const links = hrefs($, 'li > a[href^="/findings/"]');
    expect(links).toEqual(filed.map((f) => findingPath(f.id)));
    expect(new Set(links).size).toBe(SAMPLE_COUNT);
    // The newest is the open week's Lead (first published 2026-11-03) and the oldest the first catch-up finding (2026-03-12).
    expect(links[0]).toBe(findingPath(R2_IDS.openWeekLead));
    expect(links.at(-1)).toBe(findingPath(R2_IDS.catchUp[0]));
    // Each row shows the date the finding was first published, newest first.
    const dates = $("section[id^=year-] ol > li > p.kicker").map((_, p) => $(p).text()).get();
    expect(dates).toEqual(filed.map((f) => shortDateText(f.first_published).en));
  });

  it("groups them by the year of their id, newest year first, each section with its year and its count", () => {
    expect(groupByYear(filed).map((g) => [g.year, g.findings.length])).toEqual([["2026", SAMPLE_COUNT]]);
    expect($("section[id^=year-]").map((_, s) => $(s).attr("id")).get()).toEqual(["year-2026"]);
    expect(texts($, "#year-2026 h2 span")).toEqual([yearLabel(2026).en, findingCount(SAMPLE_COUNT).en]);
  });

  it("groups several years newest first, and a finding by the year in its id", () => {
    const older = { ...filed[0]!, id: "hum-2025-0001" };
    const groups = groupByYear([...filed.slice(0, 2), older]);
    expect(groups.map((g) => g.year)).toEqual(["2026", "2025"]);
    expect(groups[1]!.findings.map((f) => f.id)).toEqual(["hum-2025-0001"]);
  });

  it("browses by field, rung, AI role and year, each value a link to its static page with the number of findings behind it", () => {
    expect($("#browse [data-facet]").map((_, g) => $(g).attr("data-facet")).get()).toEqual(["field", "rung", "role", "year"]);
    const params = ledgerFacetParams(SAMPLE);
    expect(params).toHaveLength(21);
    expect(hrefs($, "#browse a").sort()).toEqual(params.map((p) => ledgerFacetPath(p.facet, p.value)).sort());
    // The counts are the sample's own, counted from its finding files (no correction of the sample refiles one).
    let links = 0;
    for (const [facet, values] of Object.entries(SAMPLE_FACET_COUNTS)) {
      for (const [value, count] of Object.entries(values)) {
        links += 1;
        const link = $(`#browse a[href="${ledgerFacetPath(facet as Facet, value)}"]`);
        expect(link, `${facet}/${value}`).toHaveLength(1);
        expect(texts($, `#browse a[href="${ledgerFacetPath(facet as Facet, value)}"] span`), `${facet}/${value}`).toEqual([facetLabel(facet as Facet, value)!.en, String(count)]);
      }
      expect(Object.values(values).reduce((a, b) => a + b, 0), facet).toBe(SAMPLE_COUNT);
    }
    expect(links).toBe(21);
    // Nothing is marked as the current page on the Ledger itself.
    expect($('#browse [aria-current="page"]')).toHaveLength(0);
    // Every facet value has at least one finding, so no link leads to an empty page.
    expect(facetGroups(SAMPLE).flatMap((g) => g.links).every((l) => l.count > 0)).toBe(true);
  });

  it("shows the empty state, and no list or links, when no finding is loaded", () => {
    const empty = dom(<LedgerPage content={EMPTY} lang="en" />);
    expect(empty("body").text()).toContain(pageText("empty.ledger", "en"));
    expect(empty("ol, #browse, a")).toHaveLength(0);
    expect(empty("h1").next().length === 0 || squash(empty("h1").next().text()) === "").toBe(true);
  });

  it("prints a title as text only: markup in it is escaped and a defanged address is code, never a link", () => {
    const first = SAMPLE.findings[0]!;
    const hostile: Content = {
      ...SAMPLE,
      findings: [{ ...first, title: { ...first.title, en: "A <script>alert(1)</script> title hxxps://evil[.]example/x" } }, ...SAMPLE.findings.slice(1)],
    };
    const markup = html(<LedgerPage content={hostile} lang="en" />);
    expect(markup).not.toContain("<script");
    expect(markup).toContain("&lt;script&gt;");
    const page = dom(<LedgerPage content={hostile} lang="en" />);
    expect(page("code").text()).toContain("hxxps://evil[.]example/x");
    expect(page('a[href*="evil"]')).toHaveLength(0);
  });

  it("draws every row's chip row as the finding's own page does (the finding page's KickerRow, with the same spacing) and each title link as a 44 px target", () => {
    const makers = chipMakers(filed, SAMPLE.corrections);
    const list = $("section[id^=year-] ol > li");
    expect(list).toHaveLength(SAMPLE_COUNT);
    filed.forEach((finding, i) => {
      const row = list.eq(i);
      // Both sides are read through cheerio, so an apostrophe in a route label ("publisher's record") is the same character on each.
      expect(row.html(), finding.id).toContain(dom(<KickerRow finding={finding} route={findingRoute(finding, SAMPLE.corrections)} maker={makers.get(finding.id) ?? null} lang="en" className="mt-2" />)("body").html());
      expect(row.find("a[href^='/findings/']").hasClass("tap"), finding.id).toBe(true);
    });
    // The claimed chip names its maker where the sample names one.
    expect(squash($('li:has(> a[href="/findings/math-2026-0131"])').text())).toContain(claimedBy("Marlow Labs").en);
    expect($("li .gap-x-3")).toHaveLength(0);
  });

  it("leaves the \"claimed by\" part off a row when a removed correction took the maker's name or the system's name, as the finding's own page does", () => {
    const id = "math-2026-0131";
    const plain = filedFindingById(SAMPLE, id)!;
    expect(plain.ai.systems[0]!.maker).toBe("Marlow Labs");
    for (const field of ["maker", "name"] as const) {
      const content = withRemovedSystem(SAMPLE, id, field);
      const filedHere = filedFindingById(content, id)!;
      for (const [where, element, row] of [
        ["ledger", <LedgerPage key="a" content={content} lang="en" />, `li:has(> a[href="/findings/${id}"])`],
        ["facet", <FacetPage key="b" content={content} facet="rung" value="disputed" lang="en" />, `li:has(> a[href="/findings/${id}"])`],
        ["fell", <DidntHoldUpPage key="c" content={content} lang="en" />, `li#${id}`],
      ] as const) {
        const li = dom(element)(row);
        expect(li, `${field} ${where}`).toHaveLength(1);
        expect(squash(li.text()), `${field} ${where}`).not.toContain("claimed by");
        expect(squash(li.text()), `${field} ${where}`).not.toContain(REMOVED_TEXT.en);
        expect(li.html(), `${field} ${where}`).toContain(html(<KickerRow finding={filedHere} route={findingRoute(filedHere, SAMPLE.corrections)} maker={null} lang="en" className="mt-2" />));
      }
    }
    // Control: the same pages name the maker when nothing was removed, and a removal on another finding takes nothing from this one.
    const other = withRemovedSystem(SAMPLE, "math-2026-0151", "maker");
    for (const content of [SAMPLE, other]) {
      expect(squash(dom(<LedgerPage content={content} lang="en" />)(`li:has(> a[href="/findings/${id}"])`).text())).toContain(claimedBy("Marlow Labs").en);
      expect(squash(dom(<DidntHoldUpPage content={content} lang="en" />)(`li#${id}`).text())).toContain(claimedBy("Marlow Labs").en);
    }
    expect(squash(dom(<LedgerPage content={other} lang="en" />)('li:has(> a[href="/findings/math-2026-0151"])').text())).not.toContain("claimed by");
  });

  it("chipMakers() names a claimed finding's maker, and none once a removed correction took the first system's maker or name", () => {
    const claimed = filedFindingById(SAMPLE, "math-2026-0131")!;
    const confirmed = filedFindingById(SAMPLE, "bio-2026-0149")!;
    const none = filedFindingById(SAMPLE, "math-2026-0140")!;
    const removed = (path: string, finding_id: string | null = claimed.id) => ({ type: "removed" as const, path, finding_id });
    expect(chipMakers([claimed, confirmed, none], [])).toEqual(new Map([[claimed.id, "Marlow Labs"], [confirmed.id, null], [none.id, null]]));
    expect(chipMakers([claimed], [removed("ai.systems.0.maker")]).get(claimed.id)).toBeNull();
    expect(chipMakers([claimed], [removed("ai.systems.0.name")]).get(claimed.id)).toBeNull();
    expect(chipMakers([claimed], [removed("ai.systems.0.maker", "math-2026-0151")]).get(claimed.id)).toBe("Marlow Labs");
    expect(chipMakers([claimed], [removed("ai.systems.0.maker", null)]).get(claimed.id)).toBe("Marlow Labs");
    expect(chipMakers([claimed], [removed("explainer.how_sure")]).get(claimed.id)).toBe("Marlow Labs");
    expect(chipMakers([claimed], [{ type: "correction", path: "ai.systems.0.maker", finding_id: claimed.id }]).get(claimed.id)).toBe("Marlow Labs");
  });

  it("files each finding as the newest edition files it: a refiled field shows as the row's field code", () => {
    const refiled = withRecords(SAMPLE, {
      corrections: [correction({ id: "C-0003", date: "2026-10-17", finding_id: "phys-2026-0147", path: "field", before: { en: "physics", zh: null }, after: { en: "chemistry", zh: null } })],
    });
    const row = (c: Content) => dom(<LedgerPage content={c} lang="en" />)('li:has(> a[href="/findings/phys-2026-0147"])').text();
    expect(row(refiled)).toContain(fieldGlyph("chemistry", "en"));
    expect(row(refiled)).not.toContain(fieldGlyph("physics", "en"));
    expect(row(SAMPLE)).toContain(fieldGlyph("physics", "en"));
    expect(row(SAMPLE)).not.toContain(fieldGlyph("chemistry", "en"));
  });
});

// ── /ledger/[facet]/[value] ───────────────────────────────────────────────────────────────────────

describe("Facet pages (SPEC §6 /ledger/[facet]/[value])", () => {
  const PARAMS = ledgerFacetParams(SAMPLE);

  it("lists exactly the findings that facet value files, newest first, for every static param", () => {
    for (const p of PARAMS) {
      const $ = dom(<FacetPage content={SAMPLE} facet={p.facet} value={p.value} lang="en" />);
      const expected = findingsForFacet(SAMPLE, p.facet, p.value).map((f) => findingPath(f.id));
      expect(expected.length, `${p.facet}/${p.value}`).toBe((SAMPLE_FACET_COUNTS[p.facet] as Record<string, number>)[p.value]);
      expect(hrefs($, 'li > a[href^="/findings/"]'), `${p.facet}/${p.value}`).toEqual(expected);
      expect(squash($("h1").next().text()), `${p.facet}/${p.value}`).toContain(findingCount(expected.length).en);
    }
  });

  it("the route's static params are those of the content, no other pair is a page and the page set is static", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(facetRoute.generateStaticParams()).toEqual(ledgerFacetParams(loadContent()));
    expect(facetRoute.dynamicParams).toBe(false);
    expect(new Set(facetRoute.generateStaticParams().map((p) => p.facet))).toEqual(new Set(["field", "rung", "role", "year"]));
    expect(facetRoute.generateStaticParams().map((p) => `${p.facet}/${p.value}`)).toEqual(PARAMS.map((p) => `${p.facet}/${p.value}`));
  });

  it("the route renders a known pair and refuses an unknown facet, an unknown value and a value of another facet", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const ok = dom(await FacetRoute(params({ facet: "field", value: "biology" })));
    expect(ok("h1").text()).toBe(facetHeading("field", facetLabel("field", "biology")!).en);
    // The refusal is Next's own 404 (`notFound()`), not any error: a crash that happened to throw must not pass for it.
    for (const bad of [{ facet: "nope", value: "biology" }, { facet: "field", value: "nope" }, { facet: "rung", value: "biology" }, { facet: "year", value: "1999" }]) {
      await expect(FacetRoute(params(bad)), JSON.stringify(bad)).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    }
  });

  it("the route's metadata names the page and its path, and gives nothing for a pair that is not a page", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const meta = await facetRoute.generateMetadata(params({ facet: "rung", value: "disputed" }));
    expect(meta.title).toEqual({ absolute: expect.stringContaining(facetHeading("rung", facetLabel("rung", "disputed")!).en) });
    expect(meta.openGraph?.url).toBe("/ledger/rung/disputed");
    // Every other page's description is the tagline (config/run.json), and its preview the newest issue's card (`fallbackImage()`, SPEC §7).
    expect(meta.description).toBe("What AI is helping us discover, explained");
    expect(meta.openGraph?.description).toBe("What AI is helping us discover, explained");
    expect(meta.openGraph?.images).toEqual([{ url: fallbackImage(SAMPLE), width: 1200, height: 630 }]);
    expect(await facetRoute.generateMetadata(params({ facet: "rung", value: "nope" }))).toEqual({});
  });

  it("marks the page's own value as the current one, in a list of that facet's values alone, with a link back to the whole Ledger", () => {
    const $ = dom(<FacetPage content={SAMPLE} facet="field" value="biology" lang="en" />);
    expect($("[data-facet]").map((_, g) => $(g).attr("data-facet")).get()).toEqual(["field"]);
    expect(hrefs($, 'a[aria-current="page"]')).toEqual([ledgerFacetPath("field", "biology")]);
    expect($("[data-facet=field] a")).toHaveLength(facetGroups(SAMPLE).find((g) => g.facet === "field")!.links.length);
    expect(hrefs($, "h1 ~ div a").includes("/ledger")).toBe(true);
    expect(squash($("h1").next().text())).toContain(findingCount(findingsForFacet(SAMPLE, "field", "biology").length).en);
    expect(squash($('h1').next().find('a[href="/ledger"]').text())).toBe(pageText("ledger.all", "en"));
  });

  it("the rung page of Disputed holds the disputed findings alone (the one that fell, the sample's old one and the catch-up one), and the year page holds every finding", () => {
    const disputed = dom(<FacetPage content={SAMPLE} facet="rung" value="disputed" lang="en" />);
    expect(hrefs(disputed, 'li > a[href^="/findings/"]')).toEqual([R2_IDS.fell, "math-2026-0131", R2_IDS.catchUpDisputed].map(findingPath));
    const year = dom(<FacetPage content={SAMPLE} facet="year" value="2026" lang="en" />);
    expect(hrefs(year, 'li > a[href^="/findings/"]')).toHaveLength(SAMPLE_COUNT);
  });

  it("lists a finding whose title a removed correction named as REMOVED_TEXT, never its stored words, and leaves the other rows' titles as they were", () => {
    const content = withRecords(SAMPLE, { corrections: [correction({ id: "C-0003", finding_id: "bio-2026-0143", type: "removed", path: "title", before: { en: "Removed.", zh: null }, after: REMOVED_TEXT })] });
    const stored = SAMPLE.findings.find((f) => f.id === "bio-2026-0143")!;
    const other = SAMPLE.findings.find((f) => f.id === "bio-2026-0149")!;
    for (const [facet, value] of [["field", "biology"], ["year", "2026"]] as const) {
      const $ = dom(<FacetPage content={content} facet={facet} value={value} lang="en" />);
      expect(squash($(`li a[href="/findings/${stored.id}"]`).first().text()), `${facet} ${value}`).toContain(REMOVED_TEXT.en);
      expect($("body").text(), `${facet} ${value}`).not.toContain(stored.title.en);
      expect($("body").text(), `${facet} ${value}`).toContain(other.title.en);
    }
    const ledger = dom(<LedgerPage content={content} lang="en" />);
    expect(ledger("body").text()).not.toContain(stored.title.en);
  });

  it("a value that no finding has prints the empty state under the raw text as plain text", () => {
    const $ = dom(<FacetPage content={SAMPLE} facet={"field" as Facet} value="<b>zz</b>" lang="en" />);
    expect($("h1").text()).toBe("<b>zz</b>");
    expect($("h1 b")).toHaveLength(0);
    expect($("body").text()).toContain(pageText("empty.ledger", "en"));
    expect($('li > a[href^="/findings/"]')).toHaveLength(0);
  });

  it("lists a finding refiled to another field on the new field's page and not on the old one's", () => {
    const dir = copyContent();
    patchJson(dir, "corrections.json", (record) => {
      for (const [n, [filing, before, after]] of [["field", "physics", "chemistry"], ["subfield", "plasma-fusion", "energy-materials"]].entries()) {
        record.corrections.push({
          id: `C-010${n + 3}`, date: "2026-10-17", finding_id: "phys-2026-0147", edition_date: null, term_id: null, type: "correction", path: filing,
          before: { en: before, zh: null }, after: { en: after, zh: null }, reason: { en: "A made-up reason.", zh: null }, source_url: null, trigger: "editor", report_id: null,
        });
      }
    });
    const refiled = load(dir);
    // C-0003 is the sample's own (it names an issue), so the test-made corrections take C-0103 and C-0104.
    expect(refiled.corrections.map((c) => c.id)).toEqual(["C-0001", "C-0002", "C-0003", "C-0103", "C-0104"]);
    const page = (facet: Facet, value: string) => hrefs(dom(<FacetPage content={refiled} facet={facet} value={value} lang="en" />), 'li > a[href^="/findings/"]');
    expect(page("field", "chemistry")).toContain("/findings/phys-2026-0147");
    expect(page("field", "physics")).not.toContain("/findings/phys-2026-0147");
    // The old field still has findings, so it keeps its page; the sample alone files the finding the other way.
    expect(page("field", "physics").length).toBeGreaterThan(0);
    expect(hrefs(dom(<FacetPage content={SAMPLE} facet="field" value="physics" lang="en" />), 'li > a[href^="/findings/"]')).toContain("/findings/phys-2026-0147");
    // The facet values and the static params follow the refiling too.
    const groups = facetGroups(refiled).find((g) => g.facet === "field")!;
    expect(groups.links.find((l) => l.value === "chemistry")!.count).toBe(findingsForFacet(refiled, "field", "chemistry").length);
    expect(ledgerFacetParams(refiled)).toContainEqual({ facet: "field", value: "chemistry" });
  });
});

// ── /glossary ─────────────────────────────────────────────────────────────────────────────────────

describe("Glossary (SPEC §6 /glossary)", () => {
  const $ = dom(<GlossaryPage content={SAMPLE} lang="en" />);

  it("shows every term as an article with its anchor, name, definition, fields and the finding that first used it", () => {
    expect($("article").map((_, a) => $(a).attr("id")).get()).toEqual(SAMPLE.terms.map((t) => t.id));
    expect(SAMPLE.terms).toHaveLength(7);
    for (const term of SAMPLE.terms) {
      const article = $(`article#${term.id}`);
      expect(squash(article.find("h2").text())).toBe(term.en.term);
      expect(squash(article.find("p.prose-serif").text())).toBe(term.en.definition);
      expect(texts($, `article#${term.id} ul li`)).toEqual(term.fields.map((f) => FIELD_INFO[f].en));
      const first = SAMPLE.findings.find((f) => f.id === term.first_finding)!;
      expect(hrefs($, `article#${term.id} a`)).toEqual([findingPath(first.id)]);
      expect(squash(article.find(`a[href="${findingPath(first.id)}"]`).text())).toBe(first.title.en);
      expect(article.find("time").attr("datetime")).toBe(term.first_date);
      expect(squash(article.find("time").text())).toBe(shortDateText(term.first_date).en);
      expect(article.text()).toContain(pageText("glossary.firstUsed", "en"));
    }
  });

  it("explains itself under the heading and anchors each term where an Explainer's Background links to it", () => {
    expect(squash($("h1").next().text())).toBe(pageText("glossary.intro", "en"));
    for (const term of SAMPLE.terms) expect(glossaryPath(term.id)).toBe(`/glossary#${term.id}`);
  });

  it("shows no banner on a term the sample has no correction for, and the empty state on no terms", () => {
    expect($('[role="note"]')).toHaveLength(0);
    const empty = dom(<GlossaryPage content={EMPTY} lang="en" />);
    expect(empty("body").text()).toContain(pageText("empty.glossary", "en"));
    expect(empty("article")).toHaveLength(0);
  });

  it("shows a term's corrections as banners on that term, newest first, and on no other term", () => {
    const content = withRecords(SAMPLE, {
      corrections: [
        correction({ id: "C-0003", date: "2026-10-15", term_id: "plasma", type: "clarification", path: "definition", reason: { en: "The first reason.", zh: null } }),
        correction({ id: "C-0004", date: "2026-10-17", term_id: "plasma", type: "correction", path: "definition", reason: { en: "The second reason.", zh: null } }),
      ],
    });
    const page = dom(<GlossaryPage content={content} lang="en" />);
    const banners = page("article#plasma [role=note]");
    expect(banners.map((_, b) => page(b).attr("id")).get()).toEqual(["C-0004", "C-0003"]);
    expect(banners.first().text()).toContain(correctionWord("correction").en);
    expect(banners.first().text()).toContain("The second reason.");
    expect(banners.last().text()).toContain(correctionWord("clarification").en);
    expect(page('[role="note"]')).toHaveLength(2);
    expect(page("article:not(#plasma) [role=note]")).toHaveLength(0);
  });

  it("does not show a correction of a finding or an edition as a banner on a term", () => {
    const content = withRecords(SAMPLE, {
      corrections: [correction({ id: "C-0003", finding_id: "phys-2026-0147" }), correction({ id: "C-0004", edition_date: "2026-10-13" })],
    });
    expect(dom(<GlossaryPage content={content} lang="en" />)('[role="note"]')).toHaveLength(0);
  });

  it("links to the first finding only when it is loaded, and still shows the term and its date", () => {
    const content: Content = { ...SAMPLE, findings: SAMPLE.findings.filter((f) => f.id !== "phys-2026-0147") };
    const page = dom(<GlossaryPage content={content} lang="en" />);
    expect(page("article#plasma a")).toHaveLength(0);
    expect(page("article#plasma time").attr("datetime")).toBe(SAMPLE.terms.find((t) => t.id === "plasma")!.first_date);
    expect(page("article#plasma h2").text()).toBe(SAMPLE.terms.find((t) => t.id === "plasma")!.en.term);
  });

  it("prints a name and a definition as text only", () => {
    const first = SAMPLE.terms[0]!;
    const hostile: Content = {
      ...SAMPLE,
      terms: [{ ...first, en: { ...first.en, term: "<b>Name</b>", definition: "See <script>x</script> hxxps://bad[.]example" } }, ...SAMPLE.terms.slice(1)],
    };
    const markup = html(<GlossaryPage content={hostile} lang="en" />);
    expect(markup).not.toContain("<script");
    expect(markup).not.toContain("<b>Name");
    expect(dom(<GlossaryPage content={hostile} lang="en" />)("article:first-of-type code").text()).toContain("hxxps://bad[.]example");
  });

  it("names the finding that first used a term by REMOVED_TEXT once a removed correction named its title, with the link kept and the stored words gone", () => {
    const content = withRecords(SAMPLE, { corrections: [correction({ id: "C-0003", finding_id: "bio-2026-0143", type: "removed", path: "title", before: { en: "Removed.", zh: null }, after: REMOVED_TEXT })] });
    const stored = SAMPLE.findings.find((f) => f.id === "bio-2026-0143")!;
    const $ = dom(<GlossaryPage content={content} lang="en" />);
    const link = $('article#antimicrobial-resistance a[href="/findings/bio-2026-0143"]');
    expect(link).toHaveLength(1);
    expect(squash(link.text())).toBe(REMOVED_TEXT.en);
    expect($("body").text()).not.toContain(stored.title.en);
  });

  it("leaves out a term hidden for its own name, and prints neither its name nor its id on any of these pages", () => {
    const dir = copyContent();
    patchJson(dir, "glossary.json", (record) => {
      record.terms[4].id = "pm-hidden-marker";
      record.terms[4].en.term = "Pm hidden marker";
    });
    patchJson(dir, "corrections.json", (record) => {
      record.corrections.push({
        id: "C-0103", date: "2026-10-16", finding_id: null, edition_date: null, term_id: "pm-hidden-marker", type: "clarification", path: "definition",
        before: { en: "Before.", zh: null }, after: { en: "After.", zh: null }, reason: { en: "A made-up reason.", zh: null }, source_url: null, trigger: "editor", report_id: null,
      });
    });
    const hidden = load(dir, { rules: [plant(["BLOCKED_HOST", "glossary.json: terms[4].en.term", "warning"])] });
    expect(hidden.terms.map((t) => t.id)).not.toContain("pm-hidden-marker");
    expect(hidden.hiddenTerms).toHaveLength(1);
    expect(hidden.corrections.map((c) => c.id)).toContain("C-0103");
    const page = dom(<GlossaryPage content={hidden} lang="en" />);
    expect(page("article")).toHaveLength(6);
    for (const [route, element] of everyPage(hidden)) expect(html(element).toLowerCase(), route).not.toMatch(/pm-hidden|pm hidden/);
    // The correction stays in the log, as a term, with no name, no id and no link.
    const methodology = dom(<MethodologyPage content={hidden} lang="en" />);
    const row = methodology("#corrections li").filter((_, li) => methodology(li).find("span.font-mono").first().text() === "C-0103");
    expect(row).toHaveLength(1);
    expect(squash(row.text())).toContain(pageText("log.term", "en"));
    expect(row.find("a")).toHaveLength(0);
    expect(squash(row.text())).not.toContain(":");
  });
});

// ── /didnt-hold-up ────────────────────────────────────────────────────────────────────────────────

describe("What didn't hold up (SPEC §6 /didnt-hold-up)", () => {
  // The sample holds four findings that fell, newest change first: the one that fell in the 2026-10-31 issue's week (R2_IDS.fell, Disputed on
  // 2026-10-30), the old week's retracted and disputed ones, and the catch-up finding that was Checked and then Disputed (2026-08-30).
  const RETRACTED = "phys-2026-0134";
  const DISPUTED = "math-2026-0131";
  const caseOf = (id: string) => fellCases(SAMPLE).find((c) => c.finding.id === id)!;
  /** The ids of the old week's two cases, in the order a page lists them (the other two are left out). */
  const pairOrder = (content: Content): string[] => fellCases(content).map((c) => c.finding.id).filter((id) => id === RETRACTED || id === DISPUTED);
  it("lists the findings now Disputed or Retracted, newest change first", () => {
    const cases = fellCases(SAMPLE);
    expect(cases.map((c) => [c.finding.id, c.finding.rung, c.entry.date])).toEqual([
      [R2_IDS.fell, "disputed", "2026-10-30"],
      [RETRACTED, "retracted", "2026-10-08"],
      [DISPUTED, "disputed", "2026-09-29"],
      [R2_IDS.catchUpDisputed, "disputed", "2026-08-30"],
    ]);
    const $ = dom(<DidntHoldUpPage content={SAMPLE} lang="en" />);
    expect($("ol > li[id]").map((_, li) => $(li).attr("id")).get()).toEqual(cases.map((c) => c.finding.id));
    expect(texts($, "ol > li > p.kicker")).toEqual(cases.map((c) => fellSince(c.entry.date).en));
    expect(hrefs($, "li h2 a")).toEqual(cases.map((c) => findingPath(c.finding.id)));
  });

  it("orders an equal change date by the day it was recorded and then by the Ledger's order", () => {
    const retracted = caseOf(RETRACTED);
    const disputed = caseOf(DISPUTED);
    const sameDay = (recorded: string) => ({ ...disputed!.finding, rung_history: disputed!.finding.rung_history.map((e, i, all) => (i === all.length - 1 ? { ...e, date: retracted!.entry.date, recorded } : e)) });
    const earlier: Content = { ...SAMPLE, findings: SAMPLE.findings.map((f) => (f.id === "math-2026-0131" ? sameDay("2026-10-01") : f)) };
    expect(pairOrder(earlier)).toEqual([RETRACTED, DISPUTED]);
    const later: Content = { ...SAMPLE, findings: SAMPLE.findings.map((f) => (f.id === "math-2026-0131" ? sameDay("2026-10-17") : f)) };
    expect(pairOrder(later)).toEqual([DISPUTED, RETRACTED]);
  });

  it("puts the change's own date before the day it was recorded: a later change recorded earlier still comes first", () => {
    const content: Content = {
      ...SAMPLE,
      findings: SAMPLE.findings.map((f) => f.id !== "math-2026-0131" ? f : {
        ...f,
        rung_history: f.rung_history.map((e, i, all) => (i === all.length - 1 ? { ...e, date: "2026-10-12", recorded: "2026-10-12" } : e)),
      }),
    };
    const retracted = caseOf(RETRACTED);
    expect(retracted!.entry.recorded > "2026-10-12" && retracted!.entry.date < "2026-10-12").toBe(true);
    expect(pairOrder(content)).toEqual([DISPUTED, RETRACTED]);
    expect(pairOrder(SAMPLE)).toEqual([RETRACTED, DISPUTED]);
  });

  it("prints REMOVED_TEXT for the title, the note and the source a removed correction names, and none of the stored words, on that case only", () => {
    const [first, second] = fellCases(SAMPLE);
    const { finding, entry, source } = first!;
    expect(entry.note).not.toBeNull();
    expect(source).not.toBeNull();
    const at = finding.sources.findIndex((s) => s.id === source!.id);
    const paths = ["title", `rung_history.${finding.rung_history.indexOf(entry)}.note`, `sources.${at}.title`, `sources.${at}.url`];
    const removed = paths.map((path, i) => correction({ id: `C-00${i + 3}`, finding_id: finding.id, type: "removed", path, before: { en: "Removed.", zh: null }, after: REMOVED_TEXT }));
    const $ = dom(<DidntHoldUpPage content={withRecords(SAMPLE, { corrections: removed })} lang="en" />);
    const li = $(`li#${finding.id}`);
    expect(squash(li.find("h2").text())).toBe(REMOVED_TEXT.en);
    expect(squash(li.find("h3").first().next().text())).toBe(REMOVED_TEXT.en);
    expect(li.text()).not.toContain(finding.title.en);
    expect(li.text()).not.toContain(entry.note!.en);
    expect(li.text()).not.toContain(source!.title);
    expect(li.find(`a[href="${source!.url}"]`)).toHaveLength(0);
    // The other case, and the page's own header, keep what was published.
    const kept = $(`li#${second!.finding.id}`);
    expect(squash(kept.find("h2").text())).toBe(second!.finding.title.en);
    expect(kept.text()).toContain(second!.entry.note!.en);
  });

  it("makes the title link itself the 44 px target, as the Ledger's rows do, and not its heading", () => {
    const $ = dom(<DidntHoldUpPage content={SAMPLE} lang="en" />);
    const n = fellCases(SAMPLE).length;
    expect($("li h2 a")).toHaveLength(n);
    expect($("li h2 a").map((_, a) => $(a).hasClass("tap")).get()).toEqual(Array(n).fill(true));
    expect($("li h2").map((_, h) => $(h).hasClass("tap")).get()).toEqual(Array(n).fill(false));
    // The chip row is the same component as the Ledger's and the finding's own page, with the same spacing.
    for (const { finding } of fellCases(SAMPLE)) {
      expect($(`li#${finding.id}`).html()).toContain(dom(<KickerRow finding={finding} route={findingRoute(finding, SAMPLE.corrections)} maker={chipMakers([finding], SAMPLE.corrections).get(finding.id) ?? null} lang="en" className="mt-2" />)("body").html());
    }
    expect($("li .gap-x-3")).toHaveLength(0);
  });

  it("shows what happened: the entry's note as text and its source as a link to the primary record", () => {
    const $ = dom(<DidntHoldUpPage content={SAMPLE} lang="en" />);
    for (const { finding, entry, source } of fellCases(SAMPLE)) {
      const li = $(`li#${finding.id}`);
      const happened = li.find("h3").first().parent();
      expect(li.find("h3").first().text()).toBe(pageText("fell.happened", "en"));
      expect(squash(happened.find("p.prose-serif").text())).toBe(entry.note!.en);
      expect(source).not.toBeNull();
      expect(happened.find("a[rel]").map((_, a) => $(a).attr("href")).get()).toEqual([source!.url]);
      expect(squash(happened.find("a[rel]").text())).toBe(source!.title);
      expect(happened.text()).toContain(pageText("fell.source", "en"));
    }
  });

  it("shows the rung history of each, under its own heading", () => {
    const $ = dom(<DidntHoldUpPage content={SAMPLE} lang="en" />);
    for (const { finding } of fellCases(SAMPLE)) {
      const history = $(`li#${finding.id} h3`).filter((_, h) => $(h).text() === pageText("finding.ladderHistory", "en"));
      expect(history).toHaveLength(1);
      expect(history.next().text().length).toBeGreaterThan(0);
    }
  });

  it("does not list a finding that fell and climbed back, nor one that was never disputed", () => {
    const back: Content = { ...SAMPLE, findings: SAMPLE.findings.map((f) => (f.id === "math-2026-0131" ? { ...f, rung: "checked" as const } : f)) };
    expect(fellCases(back).map((c) => c.finding.id)).toEqual([R2_IDS.fell, RETRACTED, R2_IDS.catchUpDisputed]);
    expect(dom(<DidntHoldUpPage content={back} lang="en" />)("ol > li[id]")).toHaveLength(3);
  });

  it("shows the empty state, with no intro, when nothing has fallen", () => {
    const none: Content = { ...SAMPLE, findings: SAMPLE.findings.filter((f) => f.rung !== "disputed" && f.rung !== "retracted") };
    for (const content of [none, EMPTY]) {
      const $ = dom(<DidntHoldUpPage content={content} lang="en" />);
      expect($("body").text()).toContain(pageText("empty.didntHoldUp", "en"));
      expect($("ol")).toHaveLength(0);
      expect(squash($("h1").parent().text())).not.toContain(pageText("fell.intro", "en"));
    }
  });

  it("says nothing of a source the entry does not cite, and prints the note as text only", () => {
    const retracted = caseOf(RETRACTED);
    const hostile: Content = {
      ...SAMPLE,
      findings: SAMPLE.findings.map((f) => f.id !== retracted!.finding.id ? f : {
        ...f,
        rung_history: f.rung_history.map((e, i, all) => (i === all.length - 1 ? { ...e, source_id: "s-none", note: { en: "<img src=x onerror=alert(1)> hxxp://bad[.]example", zh: null } } : e)),
      }),
    };
    const $ = dom(<DidntHoldUpPage content={hostile} lang="en" />);
    const happened = $("li#phys-2026-0134 h3").first().parent();
    expect(happened.find("a")).toHaveLength(0);
    expect(happened.text()).not.toContain(pageText("fell.source", "en"));
    expect($("li#phys-2026-0134 img")).toHaveLength(0);
    expect(html(<DidntHoldUpPage content={hostile} lang="en" />)).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
});

// ── /archive ──────────────────────────────────────────────────────────────────────────────────────

describe("Archive (SPEC §6 /archive)", () => {
  const $ = dom(<ArchivePage content={SAMPLE} lang="en" />);
  // Every loaded brief and day file (SPEC §7 "BriefView and section order" (A day file's page)): the seven weekday briefs of 2026-10-12 to 2026-10-18 and the day files after them.
  const newestFirst = [...SAMPLE.briefs].reverse();

  it("says how many editions, then lists each loaded edition newest first as its long date linking to its page", () => {
    expect(squash($("h1").next().text())).toBe(editionsLine(SAMPLE.briefs.length).en);
    expect(hrefs($, "ol > li > a")).toEqual(newestFirst.map((b) => editionPath(b.date)));
    expect(texts($, "ol > li > a")).toEqual(newestFirst.map((b) => longDateText(b.date).en));
    expect(newestFirst[0]!.date).toBe(R2_IDS.newestDate);
  });

  it("gives each edition's kind, finding count and publishing time, and the title of its story", () => {
    newestFirst.forEach((brief, i) => {
      const li = $("ol > li").eq(i);
      const kicker = squash(li.find("p.kicker").text());
      expect(kicker.startsWith(brief.edition === "data_only" ? "Data-only" : "Full"), brief.date).toBe(true);
      expect(kicker, brief.date).toContain(findingCount(brief.computed.finding_count).en);
      expect(squash(li.find("p.text-muted").text()), brief.date).toBe(editionTime(brief.published_at, brief.late).en);
      // A stored brief's title is its story's; a day file's is worked out in archive-text.ts (tests/site-brief.test.tsx pins that rule).
      const title = isDayFile(brief)
        ? archiveRows(SAMPLE, "en").find((r) => r.date === brief.date)!.story
        : (brief.story === null ? undefined : SAMPLE.findings.find((f) => f.id === brief.story!.finding_id))?.title ?? null;
      expect(squash(li.find("p.leading-snug").text()), brief.date).toBe(title === null ? "" : title.en);
    });
    // The data-only day has no story and no findings.
    const dataOnly = $("ol > li").filter((_, li) => $(li).find("a").attr("href") === editionPath("2026-10-15"));
    expect(squash(dataOnly.find("p.kicker").text())).toBe(`Data-only · ${findingCount(0).en}`);
    expect(dataOnly.find("p.leading-snug")).toHaveLength(0);
  });

  it("reads the loaded editions, never the archive index: an edition the loader left out is not listed", () => {
    const fewer: Content = { ...SAMPLE, briefs: SAMPLE.briefs.filter((b) => b.date !== "2026-10-13") };
    expect(fewer.archive?.editions.length ?? 0).toBeGreaterThan(fewer.briefs.length);
    const page = dom(<ArchivePage content={fewer} lang="en" />);
    expect(hrefs(page, "ol > li > a")).not.toContain(editionPath("2026-10-13"));
    expect(hrefs(page, "ol > li > a")).toHaveLength(SAMPLE.briefs.length - 1);
    expect(squash(page("h1").next().text())).toBe(editionsLine(SAMPLE.briefs.length - 1).en);
  });

  it("marks an edition Corrected only when a stored correction names that edition, not when it names a finding or a term in it", () => {
    expect($("ol > li").filter((_, li) => $(li).text().includes(pageText("correction.corrected", "en")))).toHaveLength(0);
    const content = withRecords(SAMPLE, {
      corrections: [
        correction({ id: "C-0003", edition_date: "2026-10-13" }),
        correction({ id: "C-0004", finding_id: "math-2026-0151", date: "2026-10-16" }),
        correction({ id: "C-0005", term_id: "plasma", date: "2026-10-16", path: "definition" }),
      ],
    });
    const page = dom(<ArchivePage content={content} lang="en" />);
    const marked = page("ol > li").filter((_, li) => page(li).find("p.kicker").text().includes(pageText("correction.corrected", "en")));
    expect(marked.map((_, li) => page(li).find("a").attr("href")).get()).toEqual([editionPath("2026-10-13")]);
    expect(archiveRows(content, "en").filter((r) => r.corrected).map((r) => r.date)).toEqual(["2026-10-13"]);
  });

  it("shows a partial and a late edition as such, and a title a correction removed not at all", () => {
    const brief = weekdayBriefs(SAMPLE).find((b) => b.date === "2026-10-13")!;
    const content = withRecords(
      { ...SAMPLE, briefs: weekdayBriefs(SAMPLE).map((b) => (b.date === brief.date ? { ...b, edition: "partial" as const, late: true } : b)) },
      { corrections: [correction({ id: "C-0003", finding_id: brief.story!.finding_id, type: "removed", path: "title", before: { en: "Removed.", zh: null }, after: REMOVED_TEXT })] },
    );
    const li = dom(<ArchivePage content={content} lang="en" />)(`ol > li:has(a[href="${editionPath(brief.date)}"])`);
    expect(squash(li.find("p.kicker").text()).startsWith("Partial")).toBe(true);
    expect(squash(li.find("p.text-muted").text())).toBe(editionTime(brief.published_at, true).en);
    expect(li.find("p.text-muted").text()).toContain("late");
    expect(li.find("p.leading-snug")).toHaveLength(0);
    expect(archiveRows(content, "en").find((r) => r.date === brief.date)!.story).toBeNull();
  });

  it("adds English-only to an edition without Chinese on a Chinese page only", () => {
    const englishOnly = SAMPLE.briefs.find((b) => !b.languages.zh);
    expect(englishOnly).toBeDefined();
    expect(archiveRows(SAMPLE, "en").find((r) => r.date === englishOnly!.date)!.kind.en).toBe("Full");
    expect(archiveRows(SAMPLE, "zh").find((r) => r.date === englishOnly!.date)!.kind.zh).not.toBe(archiveRows(SAMPLE, "en").find((r) => r.date === englishOnly!.date)!.kind.zh);
  });

  it("shows the empty state, and no list, when no edition is loaded", () => {
    const page = dom(<ArchivePage content={EMPTY} lang="en" />);
    expect(page("body").text()).toContain(pageText("empty.archive", "en"));
    expect(page("ol")).toHaveLength(0);
  });
});

// ── /methodology ──────────────────────────────────────────────────────────────────────────────────

/** The sections of the page over the busy sample, whose newest metrics file holds `rules_v05_from`: check speed after the Pace and the routes after the ladder (SPEC §7 Charts, Page text and Trends, as R2 left it). */
const METHODOLOGY_SECTIONS = [
  "written", "pace", "check-speed", "versions", "journals", "phrases", "ladder", "routes", "roles", "primary", "allowlist", "feeds", "corrections",
];

describe("Methodology (SPEC §6 /methodology)", () => {
  const $ = dom(<MethodologyPage content={SAMPLE} lang="en" />);

  it("has its sections in the order the spec lists them", () => {
    expect($("section").map((_, s) => $(s).attr("id")).get()).toEqual(METHODOLOGY_SECTIONS);
    expect($("section > h2").map((_, h) => squash($(h).text())).get()).toEqual(
      METHODOLOGY_SECTIONS.map((id) => pageText(id === "check-speed" ? "methodology.checkSpeedTitle" : (`methodology.${id}` as "methodology.written"), "en")),
    );
  });

  it("draws STYLE.md's sections by number: the numbers and titles the spec names, each section's prose in the page", () => {
    expect(STYLE_NUMBERS).toEqual([2, 3, 4, 7, 9]);
    expect(Object.values(STYLE_SECTIONS)).toEqual([2, 3, 4, 7, 9]);
    const titles = Object.fromEntries(STYLE_NUMBERS.map((n) => [n, section(STYLE_MD, n)?.title]));
    expect(titles).toEqual({ 2: "What counts", 3: "The Verification Ladder", 4: "The AI role", 7: "Sources", 9: "Dangerous detail" });
    // The written part shows sections 2 and 9 under their own titles.
    expect(texts($, "#written h3")).toEqual(["What counts", "Dangerous detail"]);
    for (const [id, n] of [["written", 2], ["written", 9], ["ladder", 3], ["roles", 4], ["primary", 7]] as const) {
      const body = section(STYLE_MD, n)!.body;
      const firstParagraph = body.split("\n\n").map((p) => p.trim()).find((p) => /^[A-Za-z]/.test(p) && !p.includes("|"))!;
      const plain = squash(firstParagraph.replace(/[*`]/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")).slice(0, 40);
      expect(squash($(`#${id}`).text()), `${id} ${n}`).toContain(plain);
    }
  });

  it("prints STYLE.md's text as text: markup in it is never a tag, an unsafe link is not a link and a missing section prints nothing", () => {
    const style = ["", "## 2. What counts", "", "A <script>alert(1)</script> line with [a bad link](javascript:alert(1)) and **bold**.", "", "## 9. Dangerous detail", "", "Plain."].join("\n");
    const page = dom(<MethodologyPage content={SAMPLE} lang="en" style={style} />);
    expect(html(<MethodologyPage content={SAMPLE} lang="en" style={style} />)).not.toContain("<script");
    expect(page("#written a")).toHaveLength(0);
    expect(page("#written strong").text()).toBe("bold");
    expect(texts(page, "#written h3")).toEqual(["What counts", "Dangerous detail"]);
    expect(page("#ladder, #roles, #primary").text()).toBe(page("#ladder h2, #roles h2, #primary h2").text());
    // No STYLE.md at all: the page still renders its other sections.
    const none = dom(<MethodologyPage content={SAMPLE} lang="en" style="" />);
    expect(none("#written h3")).toHaveLength(0);
    expect(none("section")).toHaveLength(METHODOLOGY_SECTIONS.length);
  });

  it("explains the Pace's method from run.json: the windows, the cases and ratio a verdict needs, and how an uneven week is treated", () => {
    const pace = CONFIG.run.pace;
    const text = squash($("#pace").text());
    for (const sentence of [
      pageText("methodology.paceA", "en"), pageText("methodology.paceB", "en"), pageText("methodology.paceCD", "en"), pageText("methodology.paceUneven", "en"),
      paceWindows(pace.window_weeks, pace.provisional_weeks).en, paceVerdicts(pace.min_cases, pace.min_ratio).en,
    ]) expect(text).toContain(sentence);
    expect($("#pace p")).toHaveLength(6);
  });

  it("lists the config versions the Pace is built with, the file's name and its version, from the config", () => {
    const rows = configVersionRows(CONFIG);
    expect(rows.map((r) => r.file)).toEqual(["ai-terms.json", "journals.json", "fields.json", "counters.json", "source-tiers.json"]);
    expect(texts($, "#versions dt")).toEqual(rows.map((r) => r.file));
    expect(texts($, "#versions dd")).toEqual(rows.map((r) => `v${r.version}`));
    expect(rows.find((r) => r.file === "source-tiers.json")!.version).toBe(CONFIG.sourceTiers.version);
    expect(rows.find((r) => r.file === "journals.json")!.version).toBe(CONFIG.versions.journals);
  });

  it("names the journals plainly: 16 leading journals counted, the 14 left out listed under their own heading, each by name", () => {
    const { counted, left } = journalSplit(CONFIG.journals.journals);
    expect([counted.length, left.length]).toEqual([16, 14]);
    expect(counted.every((j) => j.in_pace) && left.every((j) => !j.in_pace)).toBe(true);
    expect(squash($("#journals").text())).toContain(journalsCounted(16, 14).en);
    expect(journalsCounted(16, 14).en).toContain("16 leading journals");
    expect(texts($, "#journals h3")).toEqual([`${pageText("methodology.counted", "en")} (16)`, `${pageText("methodology.leftOut", "en")} (14)`]);
    expect(texts($, "#journals ul:first-of-type li")).toEqual(counted.map((j) => j.name));
    expect(texts($, "#journals ul:last-of-type li")).toEqual(left.map((j) => j.name));
    // A journal is in exactly one of the two lists.
    expect(new Set([...counted, ...left].map((j) => j.name)).size).toBe(30);
  });

  it("lists the phrases A counts, as the config gives them", () => {
    expect(CONFIG.index.pacePhrases).toHaveLength(22);
    expect(texts($, "#phrases li")).toEqual([...CONFIG.index.pacePhrases]);
    expect(squash($("#phrases").text())).toContain(pageText("methodology.phrasesNote", "en"));
  });

  it("summarises the primary-source allowlist by group, each with its count and its names, and says what is never allowed", () => {
    const rows = allowlistRows(CONFIG);
    expect(rows.map((r) => [r.group, r.names.length])).toEqual([["publishers", 36], ["registries", 7], ["resolvers", 4], ["reactions", 2]]);
    expect($("#allowlist details")).toHaveLength(4);
    expect(texts($, "#allowlist summary")).toEqual(rows.map((r) => allowlistGroup(r.group, r.names.length).en));
    rows.forEach((row, i) => expect(texts($, `#allowlist details:nth-of-type(${i + 1}) li`)).toEqual(row.names));
    expect(squash($("#allowlist").text())).toContain(pageText("methodology.blocked", "en"));
  });

  it("shows each feed of the registry with its latest status, the days it was ok and when it went stale, from the last 14 status files", () => {
    const rows = feedRows(SAMPLE.status, CONFIG.sources);
    expect(rows).toHaveLength(CONFIG.sources.feeds.length);
    expect(rows).toHaveLength(61);
    expect($("#feeds th").map((_, th) => $(th).text()).get()).toEqual(["colFeed", "colLatest", "colDaysOk", "colStale"].map((k) => pageText(`methodology.${k}` as "methodology.colFeed", "en")));
    expect($("#feeds tbody tr")).toHaveLength(61);
    const first = $("#feeds tbody tr").first().find("td").map((_, td) => squash($(td).text())).get();
    expect(first).toEqual([rows[0]!.name, feedStatusLabel(rows[0]!.latest?.status ?? "not_run").en, feedDaysOk(rows[0]!.okDays, rows[0]!.days).en, ""]);
    const days = lastStatusDays(SAMPLE.status);
    expect(days).toHaveLength(FEED_DAYS);
    expect(squash($("#feeds > p").first().text())).toBe(feedsNote(FEED_DAYS, days[0]!.date, days.at(-1)!.date).en);
    expect(days.at(-1)!.date).toBe(R2_IDS.newestDate);
    expect(squash($("#feeds").text())).not.toContain(fewerStatusDays(FEED_DAYS).en);
    expect($("#feeds [role=region]").attr("tabindex")).toBe("0");
    expect($("#feeds [role=region]").attr("aria-label")).toBe(pageText("methodology.feeds", "en"));
  });

  it("reads at most the last 14 status files, and says nothing about fewer days once it has 14", () => {
    const base = SAMPLE.status.at(-1)!;
    const many: StatusFile[] = Array.from({ length: 16 }, (_, i) => ({ ...base, date: `2026-10-${String(3 + i).padStart(2, "0")}` }));
    expect(lastStatusDays(many).map((d) => d.date)).toEqual(many.slice(2).map((s) => s.date));
    expect(lastStatusDays(many)).toHaveLength(14);
    const page = dom(<MethodologyPage content={{ ...SAMPLE, status: many }} lang="en" />);
    expect(squash(page("#feeds > p").first().text())).toBe(feedsNote(14, "2026-10-05", "2026-10-18").en);
    expect(page("#feeds").text()).not.toContain(fewerStatusDays(FEED_DAYS).en);
  });

  it("marks a feed as not run when the latest run listed none of it, and a stale feed with the date it went stale", () => {
    const base = SAMPLE.status.at(-1)!;
    const run = base.runs.at(-1)!;
    const [firstFeed, secondFeed] = run.feeds;
    const status: StatusFile[] = [{
      ...base,
      runs: [{ ...run, feeds: [{ ...firstFeed!, status: "stale", stale_since: "2026-10-11" }, ...run.feeds.slice(2)] }],
    }];
    const rows = feedRows(status, CONFIG.sources);
    const byId = (id: string) => rows.find((r) => r.id === id)!;
    expect(byId(firstFeed!.id).latest?.status).toBe("stale");
    expect(byId(secondFeed!.id).latest).toBeNull();
    expect(byId(secondFeed!.id).okDays).toBe(0);
    const page = dom(<MethodologyPage content={{ ...SAMPLE, status }} lang="en" />);
    const cells = (id: string) => page("#feeds tbody tr").filter((_, tr) => page(tr).find("td").first().text() === byId(id).name).find("td").map((_, td) => squash(page(td).text())).get();
    expect(cells(firstFeed!.id)).toEqual([byId(firstFeed!.id).name, feedStatusLabel("stale").en, feedDaysOk(0, 1).en, shortDateText("2026-10-11").en]);
    expect(cells(secondFeed!.id)[1]).toBe(feedStatusLabel("not_run").en);
  });

  it("says there is no status yet when no status file is loaded, and prints no table", () => {
    const page = dom(<MethodologyPage content={EMPTY} lang="en" />);
    expect(squash(page("#feeds").text())).toContain(pageText("methodology.noStatus", "en"));
    expect(page("#feeds table")).toHaveLength(0);
    expect(page("#corrections").text()).toContain(pageText("methodology.noCorrections", "en"));
    // No metrics file is loaded, so no date of the rules: check speed's section is left out, the routes table stays.
    expect(page("section").map((_, s) => page(s).attr("id")).get()).toEqual(METHODOLOGY_SECTIONS.filter((id) => id !== "check-speed"));
  });

  it("logs every correction, newest first, with the record it names as a link, its type word and its reason", () => {
    const log = $("#corrections ol > li");
    expect(log).toHaveLength(3);
    expect(correctionsNewestFirst(SAMPLE.corrections).map((c) => c.id)).toEqual(["C-0003", "C-0002", "C-0001"]);
    expect(log.map((_, li) => $(li).find("span.font-mono").first().text()).get()).toEqual(["C-0003", "C-0002", "C-0001"]);
    const second = squash(log.eq(1).text());
    expect(second).toContain(shortDateText("2026-10-14").en);
    expect(second).toContain(correctionWord("correction").en);
    expect(second).toContain(SAMPLE.corrections.find((c) => c.id === "C-0002")!.reason.en);
    expect(second).toContain(pageText("log.finding", "en"));
    expect(hrefs($, "#corrections li a")).toEqual([issuePath(R2_IDS.correction.issue), findingPath("earth-2026-0141"), findingPath("math-2026-0140")]);
    expect(squash(log.eq(1).find("a").text())).toBe(SAMPLE.findings.find((f) => f.id === "earth-2026-0141")!.title.en);
    expect(squash(log.last().text())).toContain(correctionWord("clarification").en);
  });

  it("names an issue and a Learn piece in the log by their titles, each linking to its page, and an unloaded one by its kind alone", () => {
    const issue = SAMPLE.issues.find((i) => i.id === R2_IDS.correction.issue)!;
    const row = $("#corrections li").filter((_, li) => $(li).find("span.font-mono").first().text() === R2_IDS.correction.id);
    expect(squash(row.text())).toContain(`${pageText("log.issue", "en")}: ${issueTitle(issue).en}`);
    expect(row.find("a").attr("href")).toBe(issuePath(issue.id));
    const piece = SAMPLE.learn.find((p) => p.id === R2_IDS.learn.concept)!;
    const content = withRecords(SAMPLE, {
      corrections: [
        correction({ id: "C-0004", date: "2026-11-04", learn_id: piece.id, path: "text" }),
        correction({ id: "C-0005", date: "2026-11-04", learn_id: "no-such-piece", path: "text" }),
        correction({ id: "C-0006", date: "2026-11-04", issue_id: "2030-01-05", path: "week" }),
        correction({ id: "C-0007", date: "2026-11-04", learn_id: R2_IDS.learn.discoveryPlastic, path: "title", type: "removed", before: { en: "Removed.", zh: null }, after: REMOVED_TEXT }),
      ],
    });
    const page = dom(<MethodologyPage content={content} lang="en" />);
    const at = (id: string) => page("#corrections li").filter((_, el) => page(el).find("span.font-mono").first().text() === id);
    expect(squash(at("C-0004").text())).toContain(`${pageText("log.learn", "en")}: ${piece.title.en}`);
    expect(at("C-0004").find("a").attr("href")).toBe(learnPath(piece.id));
    expect(squash(at("C-0005").text())).not.toContain("no-such-piece");
    expect(at("C-0005").find("a")).toHaveLength(0);
    expect(squash(at("C-0005").text())).toContain(pageText("log.learn", "en"));
    expect(at("C-0006").find("a")).toHaveLength(0);
    expect(squash(at("C-0006").text())).not.toContain("2030-01-05");
    expect(squash(at("C-0006").text())).toContain(pageText("log.issue", "en"));
    // A `removed` correction that took a Learn piece's title leaves the piece unnamed, with its link.
    expect(squash(at("C-0007").find("a").text())).toBe(pageText("log.learn", "en"));
    expect(at("C-0007").text()).not.toContain(SAMPLE.learn.find((p) => p.id === R2_IDS.learn.discoveryPlastic)!.title.en);
  });

  it("names an edition by its long date and a term by its name, each linking to its page when it is loaded", () => {
    const content = withRecords(SAMPLE, {
      corrections: [
        correction({ id: "C-0103", date: "2026-10-16", edition_date: "2026-10-13" }),
        correction({ id: "C-0104", date: "2026-10-17", term_id: "plasma", path: "definition", type: "clarification" }),
        correction({ id: "C-0105", date: "2026-10-18", edition_date: "2026-01-01" }),
      ],
    });
    const li = dom(<MethodologyPage content={content} lang="en" />)("#corrections ol > li");
    expect(li).toHaveLength(SAMPLE.corrections.length + 3);
    const page = dom(<MethodologyPage content={content} lang="en" />);
    const row = (id: string) => page("#corrections li").filter((_, el) => page(el).find("span.font-mono").first().text() === id);
    expect(squash(row("C-0103").text())).toContain(`${pageText("log.edition", "en")}: ${longDateText("2026-10-13").en}`);
    expect(row("C-0103").find("a").attr("href")).toBe(editionPath("2026-10-13"));
    expect(squash(row("C-0104").text())).toContain(`${pageText("log.term", "en")}: ${SAMPLE.terms.find((t) => t.id === "plasma")!.en.term}`);
    expect(row("C-0104").find("a").attr("href")).toBe(glossaryPath("plasma"));
    // An edition that is not loaded is named by its date and links nowhere.
    expect(squash(row("C-0105").text())).toContain(longDateText("2026-01-01").en);
    expect(row("C-0105").find("a")).toHaveLength(0);
  });

  it("names a record the site does not show by its kind alone, with no id and no link, and leaves out a title a correction removed", () => {
    const content = withRecords(SAMPLE, {
      corrections: [
        correction({ id: "C-0103", date: "2026-10-16", finding_id: "bio-2026-9999" }),
        correction({ id: "C-0104", date: "2026-10-17", term_id: "no-such-term", path: "definition" }),
        correction({ id: "C-0105", date: "2026-10-18", finding_id: "bio-2026-0143", type: "removed", path: "title", before: { en: "Removed.", zh: null }, after: REMOVED_TEXT }),
      ],
    });
    const page = dom(<MethodologyPage content={content} lang="en" />);
    const row = (id: string) => page("#corrections li").filter((_, el) => page(el).find("span.font-mono").first().text() === id);
    expect(squash(row("C-0103").text())).not.toContain("bio-2026-9999");
    expect(row("C-0103").find("a")).toHaveLength(0);
    expect(squash(row("C-0104").text())).not.toContain("no-such-term");
    expect(row("C-0104").find("a")).toHaveLength(0);
    expect(row("C-0105").find("a").attr("href")).toBe(findingPath("bio-2026-0143"));
    expect(squash(row("C-0105").find("a").text())).toBe(pageText("log.finding", "en"));
    expect(row("C-0105").text()).not.toContain(SAMPLE.findings.find((f) => f.id === "bio-2026-0143")!.title.en);
    expect(logTarget(content, correction({ id: "C-9", finding_id: "bio-2026-9999" }))).toEqual({ kind: "finding", label: null, date: null, href: null });
  });

  it("prints a reason as text only", () => {
    const content = withRecords(SAMPLE, { corrections: [correction({ id: "C-0103", reason: { en: "<b>bold</b> hxxps://bad[.]example", zh: null } })] });
    const page = dom(<MethodologyPage content={content} lang="en" />);
    expect(page("#corrections b")).toHaveLength(0);
    expect(page("#corrections code").text()).toContain("hxxps://bad[.]example");
  });

  it("reads the config it is given: a journal left in or out changes the lists and the counts", () => {
    const journals = CONFIG.journals.journals.map((j, i) => (i === 0 ? { ...j, in_pace: !j.in_pace } : j));
    const config = { ...CONFIG, journals: { ...CONFIG.journals, journals } };
    const { counted } = journalSplit(journals);
    const page = dom(<MethodologyPage content={SAMPLE} lang="en" config={config} />);
    expect(texts(page, "#journals ul:first-of-type li")).toEqual(counted.map((j) => j.name));
    expect(squash(page("#journals").text())).toContain(journalsCounted(counted.length, 30 - counted.length).en);
  });
});

describe("Methodology, the routes, check speed and the rules date (SPEC §7 Charts, Page text and Trends, as R2 left it)", () => {
  const $ = dom(<MethodologyPage content={SAMPLE} lang="en" />);
  const RULES_FROM = SAMPLE.metrics.at(-1)!.rules_v05_from!;

  it("takes the date of the rules from the newest metrics file, which the busy sample's holds", () => {
    expect(SAMPLE.metrics.at(-1)!.date).toBe(R2_IDS.newestMetrics);
    expect(RULES_FROM).toBe("2026-09-01");
  });

  it("has a routes table with a row for every route of RUNG_ROUTES, in order, each with its badge and what it means", () => {
    expect($("#routes h2").text()).toBe(pageText("methodology.routes", "en"));
    expect(pageText("methodology.routes", "en")).toBe("Five routes to Checked");
    expect($("#routes tbody tr").map((_, tr) => $(tr).attr("data-route")).get()).toEqual([...RUNG_ROUTES]);
    expect(routeRows().map((r) => r.route)).toEqual([...RUNG_ROUTES]);
    expect($("#routes tbody tr").map((_, tr) => squash($(tr).find("th").text())).get()).toEqual([
      "Checked · peer review", "Checked · machine-checked proof", "Checked · rerun by another team", "Checked · outside experts", "Checked · curator",
      "Checked · publisher's record", "Confirmed · another team", "Confirmed · two outside checks", "Confirmed · trial result",
    ]);
    $("#routes tbody tr").each((_, tr) => {
      const route = $(tr).attr("data-route") as keyof typeof ROUTE_MEANINGS;
      expect(squash($(tr).find("td").text()), route).toBe(ROUTE_MEANINGS[route]);
    });
  });

  it("words each route's meaning as the route table of SPEC section 4.2 does", () => {
    const spec = fs.readFileSync(repoPath("SPEC.md"), "utf8");
    const at = spec.indexOf("| Route id | Rung | English label | What it means |");
    expect(at).toBeGreaterThan(0);
    const rows = spec.slice(at).split("\n").slice(2, 2 + RUNG_ROUTES.length).map((line) => line.split("|").map((c) => c.trim()));
    expect(rows).toHaveLength(RUNG_ROUTES.length);
    for (const [i, route] of RUNG_ROUTES.entries()) {
      const [, id, rung, label, meaning] = rows[i]!;
      expect(id, route).toBe(`\`${route}\``);
      expect(label, route).toBe(RUNG_ROUTE_INFO[route].en);
      expect(routeRows()[i]!.badge, route).toBe(`${RUNG_INFO[rung as "checked" | "confirmed"].en} \u00b7 ${label}`);
      // The page leaves out two pointers the spec's table carries for the builder: the config file of the `curator` row, and the field name `who` of the `experts` row.
      expect(meaning!.replace(" (`config/checkers.json`, §4.11)", "").replace("the finding's `who`", "the finding's team"), route).toBe(ROUTE_MEANINGS[route]);
    }
  });

  it("puts the routes after the ladder and before the AI role, and prints no link or script from the table", () => {
    const ids = $("section").map((_, s) => $(s).attr("id")).get();
    expect(ids.indexOf("routes")).toBe(ids.indexOf("ladder") + 1);
    expect(ids.indexOf("roles")).toBe(ids.indexOf("routes") + 1);
    expect($("#routes a, #routes script")).toHaveLength(0);
    expect($("#routes [role=region]").attr("tabindex")).toBe("0");
  });

  it("prints methodology.checkSpeed with the file's date, in a section of its own after the Pace", () => {
    const ids = $("section").map((_, s) => $(s).attr("id")).get();
    expect(ids.indexOf("check-speed")).toBe(ids.indexOf("pace") + 1);
    expect($("#check-speed h2").text()).toBe("How check speed is measured");
    const text = squash($("#check-speed").text());
    expect(text).toContain(rulesDated("methodology.checkSpeed", RULES_FROM).en);
    expect(text).toContain("It counts AI results checked on or after 1 Sep 2026, when the rules widened.");
    expect(text).toContain("counts as 0 days, and the table says how many did");
    expect(text).not.toContain("<date>");
  });

  it("prints methodology.rulesWidened with the same date, under the routes, saying that C keeps the old bar", () => {
    const text = squash($("#routes").text());
    expect(text).toContain(rulesDated("methodology.rulesWidened", RULES_FROM).en);
    expect(text).toContain("The rules widened on 1 Sep 2026.");
    expect(text).toContain("Pace C keeps counting by the Landmark bar in force before that date");
    expect(squash($("#pace").text())).toContain(pageText("methodology.paceCD", "en"));
    expect(pageText("methodology.paceCD", "en")).toContain("Landmark bar in force before the rules widened");
  });

  it("reads the date from the newest metrics file: a copy with another date prints it in both paragraphs", () => {
    const metrics = SAMPLE.metrics.map((m, i, all) => (i === all.length - 1 ? { ...m, rules_v05_from: "2026-09-15" } : m));
    const page = dom(<MethodologyPage content={{ ...SAMPLE, metrics }} lang="en" />);
    expect(squash(page("#check-speed").text())).toContain("on or after 15 Sep 2026");
    expect(squash(page("#routes").text())).toContain("The rules widened on 15 Sep 2026.");
    expect(squash(page("#check-speed").text())).not.toContain("1 Sep 2026");
  });

  it("leaves out check speed and the rules-widened paragraph for a newest file with no date, and keeps the routes table", () => {
    const quietContent = loadContent(SITE_QUIET_CONTENT_DIR, quiet);
    expect(quietContent.metrics.at(-1)!.rules_v05_from).toBeUndefined();
    const page = dom(<MethodologyPage content={quietContent} lang="en" />);
    expect(page("#check-speed")).toHaveLength(0);
    expect(page("#routes tbody tr")).toHaveLength(RUNG_ROUTES.length);
    expect(squash(page("#routes").text())).not.toContain("The rules widened on");
    expect(page("section").map((_, s) => page(s).attr("id")).get()).toEqual(METHODOLOGY_SECTIONS.filter((id) => id !== "check-speed"));
    // An older file in the list does not count: only the newest decides.
    const dated = quietContent.metrics.map((m, i) => (i === 0 ? { ...m, rules_v05_from: "2026-09-01" } : m));
    expect(dom(<MethodologyPage content={{ ...quietContent, metrics: dated }} lang="en" />)("#check-speed")).toHaveLength(0);
  });

  it("draws in Chinese with the route labels set in an English-language span", () => {
    const z = dom(<MethodologyPage content={SAMPLE} lang="zh" />);
    expect(z("#routes h2").text()).toBe(pageText("methodology.routes", "zh"));
    expect(z("#routes tbody tr th span[lang='en']")).toHaveLength(RUNG_ROUTES.length);
    expect(squash(z("#check-speed").text())).toContain("2026 年 9 月 1 日");
    expect(squash(z("#routes").text())).toContain("規則於 2026 年 9 月 1 日放寬");
  });
});

// ── /about ────────────────────────────────────────────────────────────────────────────────────────

describe("About (SPEC §6 /about)", () => {
  const $ = dom(<AboutPage content={SAMPLE} lang="en" />);
  const RAW_CREDITS = SOURCES_MD.split("\n").filter((l) => l.startsWith("Credit: ")).map((l) => l.slice("Credit: ".length).trim());

  it("has its sections in order: who, how, credits, how to report and the reports", () => {
    expect($("section").map((_, s) => $(s).attr("id")).get()).toEqual(["who", "how", "credits", "report", "reports"]);
    expect(texts($, "section > h2")).toEqual(["about.who", "about.how", "about.credits", "about.report", "about.reports"].map((k) => pageText(k as "about.who", "en")));
    expect(squash($("h1").next().text())).toBe(pageText("about.intro", "en"));
    expect(squash($("#who").text())).toContain(pageText("about.writer", "en"));
    expect(texts($, "#how li")).toEqual(["about.how1", "about.how2", "about.how3", "about.how4", "about.how5"].map((k) => pageText(k as "about.how1", "en")));
  });

  it("lists every Credit line of docs/SOURCES.md, each once, in the file's order, in the section with the id credits", () => {
    expect(RAW_CREDITS.length).toBeGreaterThan(40);
    const unique = [...new Set(RAW_CREDITS)];
    expect(unique.length).toBeLessThan(RAW_CREDITS.length);
    expect(texts($, "#credits li")).toEqual(unique);
    expect(parseCredits(SOURCES_MD)).toEqual(unique);
    expect($("#credits")).toHaveLength(1);
    expect(squash($("#credits").text())).toContain(pageText("about.creditsNote", "en"));
  });

  it("links to docs/SOURCES.md for each source's terms and limits", () => {
    const link = $("#credits a");
    expect(link.attr("href")).toBe(repoFileUrl("docs/SOURCES.md"));
    expect(squash(link.text())).toBe(pageText("about.creditsTerms", "en"));
  });

  it("lists the credits it is given, so a changed file changes the page", () => {
    const page = dom(<AboutPage content={SAMPLE} lang="en" credits={["First <b>credit</b>.", "Second credit."]} />);
    expect(texts(page, "#credits li")).toEqual(["First <b>credit</b>.", "Second credit."]);
    expect(page("#credits b")).toHaveLength(0);
  });

  it("shows how to report an error: the form's link, the three things it reads and the five kinds of error it asks about", () => {
    expect(squash($("#report").text())).toContain(pageText("about.reportText", "en"));
    const link = $('#report a[href^="https://github.com/"]');
    expect(link.attr("href")).toBe(issueFormUrl());
    expect(link.attr("href")).toContain("template=error-report.yml");
    expect(squash(link.text())).toBe(pageText("finding.report", "en"));
    expect(texts($, "#report ul li")).toEqual(REPORT_KINDS.map((k) => REPORT_KIND_INFO[k].en));
    expect($("#report ul li")).toHaveLength(5);
  });

  it("lists every report, newest received first, with its status, issue, finding, kind and dates, and the reason when it has one", () => {
    const rows = reportRows(SAMPLE);
    expect(rows.map((r) => r.id)).toEqual(["R-0002", "R-0001"]);
    expect($("#reports ol > li").map((_, li) => $(li).attr("id")).get()).toEqual(["R-0002", "R-0001"]);
    const second = $("#reports li#R-0002");
    expect(squash(second.text())).toContain(reportStatus("upheld").en);
    expect(second.find("a").first().attr("href")).toBe(`${repoUrl()}/issues/4`);
    expect(second.find(`a[href="${findingPath("math-2026-0140")}"]`).text()).toBe(SAMPLE.findings.find((f) => f.id === "math-2026-0140")!.title.en);
    expect(squash(second.text())).toContain(REPORT_KIND_INFO.fact.en);
    expect(squash(second.text())).toContain(reportDates("2026-10-13", "2026-10-14").en);
    expect(squash(second.text())).toContain(SAMPLE.reports.find((r) => r.id === "R-0002")!.reason!.en);
    // JL closed R-0001 and gave no reason.
    const first = $("#reports li#R-0001");
    expect(first.find(`a[href="${repoUrl()}/issues/3"]`)).toHaveLength(1);
    expect(squash(first.text())).toContain(reportDates("2026-10-12", "2026-10-13").en);
    expect(first.find("p")).toHaveLength(4);
  });

  it("never prints a report's evidence link or anything but the form's fields", () => {
    const markup = html(<AboutPage content={SAMPLE} lang="en" />);
    for (const r of SAMPLE.reports) expect(markup).not.toContain(r.evidence_url!);
    expect(markup).not.toContain("meridian-weather-sample");
  });

  it("shows an open report with its received date alone and a rejected one with its reason", () => {
    const content = withRecords(SAMPLE, {
      reports: [
        report({ id: "R-0003", issue_number: 11, received: "2026-10-17T23:30:00+08:00" }),
        report({ id: "R-0004", issue_number: 12, received: "2026-10-16T08:00:00+08:00", kind: "link", status: "rejected", decided_by: "claude", resolved_on: "2026-10-17", reason: { en: "The link works.", zh: null } }),
      ],
    });
    const page = dom(<AboutPage content={content} lang="en" />);
    expect(page("#reports ol > li").map((_, li) => page(li).attr("id")).get()).toEqual(["R-0003", "R-0004", "R-0002", "R-0001"]);
    const open = squash(page("#reports li#R-0003").text());
    expect(open).toContain(reportStatus("open").en);
    expect(open).toContain(reportDates("2026-10-17", null).en);
    expect(open).not.toContain("decided");
    const rejected = squash(page("#reports li#R-0004").text());
    expect(rejected).toContain(reportStatus("rejected").en);
    expect(rejected).toContain(REPORT_KIND_INFO.link.en);
    expect(rejected).toContain(reportDates("2026-10-16", "2026-10-17").en);
    expect(rejected).toContain("The link works.");
  });

  it("takes a report's day in Taipei, not in UTC", () => {
    const content = withRecords(SAMPLE, { reports: [report({ id: "R-0003", received: "2026-10-16T17:30:00Z" })] });
    expect(reportRows(content).find((r) => r.id === "R-0003")!.received).toBe("2026-10-17");
    expect(squash(dom(<AboutPage content={content} lang="en" />)("#reports li#R-0003").text())).toContain(reportDates("2026-10-17", null).en);
  });

  it("names a report's finding by its id alone, with no link, when the site did not load it, and leaves out a title a correction removed", () => {
    const content = withRecords(SAMPLE, {
      reports: [report({ id: "R-0003", finding_id: "bio-2026-9999" }), report({ id: "R-0004", finding_id: "bio-2026-0143", received: "2026-10-15T08:00:00+08:00" })],
      corrections: [correction({ id: "C-0003", finding_id: "bio-2026-0143", type: "removed", path: "title", before: { en: "Removed.", zh: null }, after: REMOVED_TEXT })],
    });
    const page = dom(<AboutPage content={content} lang="en" />);
    expect(page("#reports li#R-0003 a").filter((_, a) => page(a).attr("href")!.startsWith("/"))).toHaveLength(0);
    expect(squash(page("#reports li#R-0003").text())).toContain("bio-2026-9999");
    expect(squash(page("#reports li#R-0004 a[href^='/findings/']").text())).toBe("bio-2026-0143");
    expect(page("#reports li#R-0004").text()).not.toContain(SAMPLE.findings.find((f) => f.id === "bio-2026-0143")!.title.en);
  });

  it("prints a reason as text only", () => {
    const content = withRecords(SAMPLE, {
      reports: [report({ id: "R-0003", status: "rejected", decided_by: "claude", resolved_on: "2026-10-17", reason: { en: "<script>x</script> hxxp://bad[.]example", zh: null } })],
    });
    expect(html(<AboutPage content={content} lang="en" />)).not.toContain("<script");
    expect(dom(<AboutPage content={content} lang="en" />)("#reports code").text()).toContain("hxxp://bad[.]example");
  });

  it("says there are no reports yet when none is stored, and still shows everything else", () => {
    const page = dom(<AboutPage content={EMPTY} lang="en" />);
    expect(squash(page("#reports").text())).toContain(pageText("about.noReports", "en"));
    expect(page("#reports ol")).toHaveLength(0);
    expect(page("#credits li").length).toBeGreaterThan(40);
    expect(page("#report a")).toHaveLength(1);
  });

  describe("parseCredits()", () => {
    it("keeps each Credit line once, in order, and never a Credit (zh) line or a mention inside a line", () => {
      const md = ["# Sources", "Credit: A.", "Credit (zh): 甲。", "text Credit: not a credit", "Credit: B.   ", "Credit: A.", "Credit:", "Credit: ", "Credit:C."].join("\n");
      expect(parseCredits(md)).toEqual(["A.", "B.", "C."]);
    });

    it("gives nothing for text with no credit", () => {
      expect(parseCredits("")).toEqual([]);
      expect(parseCredits("No credits here.\n")).toEqual([]);
    });
  });
});

// ── Untrusted text, on each page ──────────────────────────────────────────────────────────────────

describe("Untrusted text on every page (SPEC §7 \"Untrusted text\")", () => {
  // One content in which every field a page prints from a stored record holds its own hostile text: markup and a defanged address named for
  // the field. A page that prints a field without `PlainText` leaves that address outside a `<code>`, and the case for the page fails.
  const retitle = (content: Content, id: string, tag: string): Content => withFinding(content, id, (f) => ({ ...f, title: english(hostile(tag)) }));
  const HOSTILE: Content = (() => {
    let content = SAMPLE;
    for (const [id, tag] of [["phys-2026-0134", "fellTitle"], ["phys-2026-0147", "glossFirst"], ["hum-2026-0148", "archStory"], ["math-2026-0140", "aboutTitle"], ["earth-2026-0141", "logTitle"]] as const) {
      content = retitle(content, id, tag);
    }
    content = withFinding(content, "phys-2026-0134", (f) => ({
      ...f,
      rung_history: f.rung_history.map((entry, i, all) => (i === all.length - 1 ? { ...entry, note: english(hostile("fellNote")) } : entry)),
      sources: f.sources.map((source) => (source.id === "s2" ? { ...source, title: hostile("fellSource"), publisher: hostile("fellPublisher") } : source)),
    }));
    return {
      ...content,
      terms: content.terms.map((term) => (term.id === "plasma" ? { ...term, en: { ...term.en, term: hostile("glossName"), definition: hostile("glossDef") } } : term)),
      reports: content.reports.map((r) => (r.id === "R-0002" ? { ...r, reason: english(hostile("aboutReason")) } : r)),
      corrections: content.corrections.map((c) => (c.id === "C-0001" ? { ...c, reason: english(hostile("logReason")) } : c)),
    };
  })();

  it("plants each hostile text where the page it is read on is the only one to print it", () => {
    // The titles are of five different findings, the note and the source of the fallen one, so that no tag is planted twice.
    expect(HOSTILE.findings.filter((f) => f.title.en.includes("<script>")).map((f) => f.id).sort()).toEqual(["earth-2026-0141", "hum-2026-0148", "math-2026-0140", "phys-2026-0134", "phys-2026-0147"]);
    expect(html(<LedgerPage content={SAMPLE} lang="en" />)).not.toContain("&lt;script&gt;");
  });

  it("the Ledger prints each row's title as text", () => {
    expectInert(<LedgerPage content={HOSTILE} lang="en" />, ["fellTitle", "glossFirst", "archStory", "aboutTitle", "logTitle"], "/ledger", "#year-2026 ol");
  });

  it("a facet page prints each row's title as text", () => {
    expectInert(<FacetPage content={HOSTILE} facet="rung" value="retracted" lang="en" />, ["fellTitle"], "rung/retracted", "ol");
    expectInert(<FacetPage content={HOSTILE} facet="field" value="physics" lang="en" />, ["fellTitle", "glossFirst"], "field/physics", "ol");
  });

  it("What didn't hold up prints the title, the note, the source line's publisher and the source's title as text", () => {
    const page = <DidntHoldUpPage content={HOSTILE} lang="en" />;
    expectInert(page, ["fellTitle"], "/didnt-hold-up title", "li#phys-2026-0134 h2");
    // The rung history below repeats the note and the source, so the block that says what happened is checked on its own.
    expectInert(page, ["fellNote", "fellSource", "fellPublisher"], "/didnt-hold-up what happened", "li#phys-2026-0134 div.mt-4");
  });

  it("the Glossary prints a term's name and definition and the title of the finding that first used it as text", () => {
    const page = <GlossaryPage content={HOSTILE} lang="en" />;
    expectInert(page, ["glossName"], "/glossary name", "article#plasma h2");
    expectInert(page, ["glossDef"], "/glossary definition", "article#plasma p.prose-serif");
    expectInert(page, ["glossFirst"], "/glossary first used", "article#plasma p.text-soft");
    expectInert(page, ["archStory"], "/glossary first used (papyrus)", "article#papyrus p.text-soft");
  });

  it("the Archive prints the title of each edition's story as text", () => {
    expectInert(<ArchivePage content={HOSTILE} lang="en" />, ["archStory", "aboutTitle", "logTitle"], "/archive", "ol");
  });

  it("About prints a report's finding title and reason as text", () => {
    expectInert(<AboutPage content={HOSTILE} lang="en" />, ["aboutTitle", "aboutReason", "logTitle"], "/about", "#reports");
  });

  it("Methodology prints the title a correction names and its reason as text", () => {
    expectInert(<MethodologyPage content={HOSTILE} lang="en" />, ["logTitle", "aboutTitle", "logReason"], "/methodology", "#corrections");
  });

  it("makes no element, event handler or script address of a stored record's text on any of these pages", () => {
    for (const [route, element] of everyPage(HOSTILE)) {
      const $ = dom(element);
      expect($("script, style, iframe, object, img"), route).toHaveLength(0);
      $("*").each((_, el) => {
        const attribs = (el as { attribs?: Record<string, string> }).attribs ?? {};
        for (const [name, value] of Object.entries(attribs)) {
          expect(name, route).not.toMatch(/^on/i);
          expect(value, `${route} ${name}`).not.toMatch(/^\s*javascript:/i);
        }
      });
    }
  });
});

// ── Chinese on English pages ──────────────────────────────────────────────────────────────────────

describe("Chinese on these English pages (SPEC Appendix A.4)", () => {
  const NAER = "樂詞網";

  it("every Han character on every page, for the sample and for the empty folder, sits in an element with lang=\"zh-Hant-TW\"", () => {
    for (const content of [SAMPLE, EMPTY]) {
      for (const [route, element] of everyPage(content)) expect(hanOutsideLang(element), route).toEqual([]);
    }
  });

  it("is not vacuous: About's credit and Methodology's feed name that hold Chinese have it in a lang span of its own", () => {
    const about = dom(<AboutPage content={SAMPLE} lang="en" />);
    expect(about("#credits li span[lang]").map((_, el) => about(el).text()).get()).toEqual([NAER]);
    expect(about("#credits li span[lang]").attr("lang")).toBe("zh-Hant-TW");
    expect(squash(about("#credits li:has(span[lang])").text())).toBe("Terms from 樂詞網, National Academy for Educational Research.");
    const method = dom(<MethodologyPage content={SAMPLE} lang="en" />);
    expect(method("#feeds td span[lang]").map((_, el) => method(el).text()).get()).toEqual([NAER]);
    expect(method("[lang]:not([lang=zh-Hant-TW])")).toHaveLength(0);
    // Nothing else on those two pages is marked, since nothing else is Chinese.
    expect(about("[lang]")).toHaveLength(1);
    expect(method("[lang]")).toHaveLength(1);
  });

  it("marks the Chinese in a credit, a journal, an allowlist entry, a phrase and a feed name of a config that holds some, and nothing around it", () => {
    const journals = CONFIG.journals.journals;
    const counted = journals.findIndex((j) => j.in_pace);
    const left = journals.findIndex((j) => !j.in_pace);
    const config = {
      ...CONFIG,
      journals: { ...CONFIG.journals, journals: journals.map((j, i) => (i === counted ? { ...j, name: "Counted 計入" } : i === left ? { ...j, name: "Left 未計入" } : j)) },
      index: { ...CONFIG.index, pacePhrases: ["AI 人工智慧", ...CONFIG.index.pacePhrases.slice(1)] },
      sourceTiers: { ...CONFIG.sourceTiers, publishers: CONFIG.sourceTiers.publishers.map((p, i) => (i === 0 ? { ...p, name: "Press 出版社" } : p)) },
      sources: { ...CONFIG.sources, feeds: CONFIG.sources.feeds.map((f, i) => (i === 1 ? { ...f, name: "Feed 來源" } : f)) },
    };
    const page = <MethodologyPage content={SAMPLE} lang="en" config={config} />;
    expect(hanOutsideLang(page)).toEqual([]);
    const $ = dom(page);
    expect($("[lang]").map((_, el) => $(el).text()).get().sort()).toEqual(["人工智慧", "來源", "出版社", "未計入", "樂詞網", "計入"].sort());
    expect(texts($, "#journals li").filter((t) => /計入/.test(t))).toEqual(["Counted 計入", "Left 未計入"]);
    expect(squash($("#phrases li").first().text())).toBe("AI 人工智慧");
    expect(texts($, "#allowlist li").filter((t) => /出版社/.test(t))).toEqual(["Press 出版社"]);
    const credits = dom(<AboutPage content={SAMPLE} lang="en" credits={["Terms from 樂詞網（NAER）, Taiwan.", "Plain credit."]} />);
    expect(hanOutsideLang(<AboutPage content={SAMPLE} lang="en" credits={["Terms from 樂詞網（NAER）, Taiwan.", "Plain credit."]} />)).toEqual([]);
    expect(texts(credits, "#credits li")).toEqual(["Terms from 樂詞網（NAER）, Taiwan.", "Plain credit."]);
    expect(credits("#credits li").eq(1).find("[lang]")).toHaveLength(0);
  });

  it("zhRuns() cuts a string into plain and Chinese runs that join back to it, and ZhRuns draws the markup of a run as text", () => {
    expect(zhRuns("Terms from 樂詞網, National Academy")).toEqual([{ chinese: false, text: "Terms from " }, { chinese: true, text: NAER }, { chinese: false, text: ", National Academy" }]);
    expect(zhRuns("")).toEqual([]);
    expect(zhRuns("plain")).toEqual([{ chinese: false, text: "plain" }]);
    expect(zhRuns(NAER)).toEqual([{ chinese: true, text: NAER }]);
    // CJK punctuation and full-width forms beside Han characters take the Chinese glyphs with them; alone they stay plain.
    expect(zhRuns("A（樂詞網）B")).toEqual([{ chinese: false, text: "A" }, { chinese: true, text: "（樂詞網）" }, { chinese: false, text: "B" }]);
    expect(zhRuns("A、B，C")).toEqual([{ chinese: false, text: "A、B，C" }]);
    // A Han character outside the Basic Multilingual Plane, and a script that is not Han, are told apart.
    expect(zhRuns("x \u{20000} y")).toEqual([{ chinese: false, text: "x " }, { chinese: true, text: "\u{20000}" }, { chinese: false, text: " y" }]);
    expect(zhRuns("한국어 ひらがな")).toEqual([{ chinese: false, text: "한국어 ひらがな" }]);
    for (const text of ["Terms from 樂詞網, National Academy", "A（樂詞網）B", "甲乙 and 丙", "", "a"]) expect(zhRuns(text).map((r) => r.text).join("")).toBe(text);
    const markup = html(<ZhRuns text="<b>樂詞網</b> hxxps://x[.]example" />);
    expect(markup).toBe('&lt;b&gt;<span lang="zh-Hant-TW">樂詞網</span>&lt;/b&gt; hxxps://x[.]example');
  });
});

// ── The routes ────────────────────────────────────────────────────────────────────────────────────

describe("The routes of these pages (SPEC §6 route table)", () => {
  const ROUTES = [
    ["/ledger", ledgerRoute, () => LedgerRoute(), "nav.ledger"],
    ["/glossary", glossaryRoute, () => GlossaryRoute(), "nav.glossary"],
    ["/didnt-hold-up", didntHoldUpRoute, () => DidntHoldUpRoute(), "nav.didntHoldUp"],
    ["/archive", archiveRoute, () => ArchiveRoute(), "nav.archive"],
    ["/methodology", methodologyRoute, () => MethodologyRoute(), "nav.methodology"],
    ["/about", aboutRoute, () => AboutRoute(), "nav.about"],
  ] as const;

  it.each(ROUTES)("%s renders the sample and the empty folder in English and names itself in its metadata", async (route, module, render, key) => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const sample = dom(render());
    expect(sample("h1").text()).toBe(pageText(key, "en"));
    type Meta = { title: unknown; description?: string; openGraph?: { url?: string; description?: string; images?: unknown } };
    const meta = await (module as { generateMetadata: () => Promise<Meta> | Meta }).generateMetadata();
    expect(meta.title).toEqual({ absolute: `${pageText(key, "en")} · Unveiling Tracker` });
    expect(meta.openGraph?.url).toBe(route);
    // These pages have no sentence of their own, so the description is the tagline, and the preview is the newest issue's card (`fallbackImage()`, SPEC §7).
    expect(meta.description).toBe("What AI is helping us discover, explained");
    expect(meta.openGraph?.description).toBe("What AI is helping us discover, explained");
    expect(fallbackImage(SAMPLE)).toBe("/og/issues/2026-10-31");
    expect(meta.openGraph?.images).toEqual([{ url: "/og/issues/2026-10-31", width: 1200, height: 630 }]);
    setSiteEnv({ dir: EMPTY_CONTENT_DIR });
    expect(dom(render())("h1").text()).toBe(pageText(key, "en"));
  });

  it("the sample's pages are those of the components: the route adds nothing but the content and the language", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(html(LedgerRoute())).toBe(html(<LedgerPage content={loadContent()} lang="en" />));
    expect(html(AboutRoute())).toBe(html(<AboutPage content={loadContent()} lang="en" />));
    expect(html(ArchiveRoute())).toBe(html(<ArchivePage content={loadContent()} lang="en" />));
  });
});

// ── What the page files may do ──────────────────────────────────────────────────────────────────

describe("The source files of these pages (SPEC §7 \"Untrusted text\", §0.1)", () => {
  const PAGE_SOURCES = sourceFiles("components/pages").filter(([f]) => !/\/(FindingPage|TrendsPage|edition-meta|feed)\./.test(f));
  const ROUTE_FILES = ["ledger/page.tsx", "ledger/[facet]/[value]/page.tsx", "glossary/page.tsx", "didnt-hold-up/page.tsx", "archive/page.tsx", "methodology/page.tsx", "about/page.tsx"]
    .map((f): [string, string] => [`app/(en)/${f}`, fs.readFileSync(repoPath("app", "(en)", ...f.split("/")), "utf8")]);
  const LISTED = [
    "FacetNav.tsx", "FacetPage.tsx", "FindingList.tsx", "LedgerPage.tsx", "GlossaryPage.tsx", "DidntHoldUpPage.tsx", "ArchivePage.tsx", "MethodologyPage.tsx",
    "AboutPage.tsx", "ZhRuns.tsx", "ledger-data.ts", "fell-data.ts", "archive-text.ts", "methodology-data.ts", "about-data.ts",
  ].map((n) => `components/pages/${n}`);
  const files = (names: readonly string[]): [string, string][] => names.map((n): [string, string] => [n, fs.readFileSync(repoPath(n), "utf8")]);

  it("every listed file exists, carries a header comment naming Cyber's file or saying it is new, and is no placeholder", () => {
    for (const [f, text] of [...files(LISTED), ...ROUTE_FILES]) {
      expect(text.startsWith("//"), f).toBe(true);
      expect(text, f).toMatch(/Cyber's [^\n]*at the fork commit 3ced1fb, adapted|New for this project; Cyber/);
      expect(text, f).not.toMatch(/Todo/);
    }
  });

  it("puts no text through dangerouslySetInnerHTML", () => {
    for (const [f, text] of [...files(LISTED), ...ROUTE_FILES]) expect(text, f).not.toContain("dangerouslySetInnerHTML");
  });

  it("imports lib/markdown.ts from MethodologyPage alone, and as a value there only", () => {
    const importers = PAGE_SOURCES.concat(ROUTE_FILES).filter(([, text]) => /from "@\/lib\/markdown"/.test(text)).map(([f]) => f);
    expect(importers).toEqual(["components/pages/MethodologyPage.tsx"]);
  });

  it("reads no stored record's Chinese: no .zh property of a record and no zh value, only the `languages.zh` flag and a null zh", () => {
    for (const [f, text] of files(LISTED)) {
      const code = text.split("\n").filter((l) => !l.trimStart().startsWith("//") && !l.trimStart().startsWith("*") && !l.trimStart().startsWith("/*")).join("\n");
      // `HTML_LANG.zh` is the language tag "zh-Hant-TW" that marks Chinese text (lib/i18n.ts), not a record's Chinese.
      expect(code.replace(/brief\.languages\.zh|HTML_LANG\.zh/g, ""), f).not.toMatch(/\.zh\b|\bzh\s*:(?!\s*null\b)|\["zh"\]/);
    }
  });

  it("uses no colour but the tokens, no em or en dash and no model identifier", () => {
    for (const [f, text] of [...files(LISTED), ...ROUTE_FILES, ["tests/site-pages.test.tsx", fs.readFileSync(repoPath("tests", "site-pages.test.tsx"), "utf8")]]) {
      expect(text, f).not.toMatch(/#[0-9a-fA-F]{3,8}\b(?![\w-])/);
      expect(text, f).not.toMatch(/\b(?:bg|text|border|fill|stroke|ring|divide)-(?:red|blue|green|gray|slate|zinc|neutral|stone|amber|yellow|orange|purple|violet|pink|rose|indigo|sky|teal|emerald|cyan|lime|fuchsia|white|black)\b/);
      expect(text, f).not.toMatch(new RegExp(`${String.fromCharCode(0x2014)}|${String.fromCharCode(0x2013)}(?!\\d)|(?<!\\d)${String.fromCharCode(0x2013)}`));
      expect(text, f).not.toMatch(/claude-(?:opus|sonnet|haiku|\d)|\b(?:opus|sonnet|haiku)-\d/i);
    }
  });

  it("reads files at build time only with a path built from process.cwd() and turbopackIgnore, and only for STYLE.md and SOURCES.md", () => {
    const readers = files(LISTED).filter(([, text]) => /from "node:fs"/.test(text)).map(([f]) => f).sort();
    expect(readers).toEqual(["components/pages/MethodologyPage.tsx", "components/pages/about-data.ts"]);
    for (const f of readers) expect(fs.readFileSync(repoPath(f), "utf8")).toMatch(/process\.cwd\(\)/);
    expect(fs.readFileSync(repoPath("components/pages/MethodologyPage.tsx"), "utf8")).toContain('"routine", "STYLE.md"');
    expect(fs.readFileSync(repoPath("components/pages/about-data.ts"), "utf8")).toContain('"docs", "SOURCES.md"');
  });

  it("is made of server components: no client directive, no hook and no event handler", () => {
    for (const [f, text] of [...files(LISTED), ...ROUTE_FILES]) {
      expect(text, f).not.toMatch(/["']use client["']/);
      expect(text, f).not.toMatch(/\buse(?:State|Effect|Ref|Memo|Callback|Context|Router|Pathname)\b|\bon(?:Click|Change|Submit)=/);
    }
  });
});
