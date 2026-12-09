// The brief page's tests (SPEC §7 "BriefView and section order", "Site tests (P4)", §6 `/` and `/brief/[date]`): `BriefView` and its sections
// (`EditionMasthead`, `Lead`, `ClimbedOrFell`, `IdeasAndDebate`, `AlsoNoted`, `DeepDive`, `ReviewBlock` with `StrongestAgainst`,
// `CorrectionsList`, `SourcesList`), the two routes that render it, and the edition metadata. The components of other parts of the site
// (`FindingBlock`, the chips, `CorrectionBanner`, `MondayCharts`, `StaleBanner`) are replaced by stubs that record the props they
// were given, so that every assertion here is about the brief's own structure: which section, in which order, with which links and
// which counted strings; the group "the page with the real finding and chart components" turns the stubs off and reads the markup the
// build writes (anchors, heading levels, ids). The sample is `fixtures/site-content/`, never edited; the states it lacks (every section at once, a late
// or partial edition, a disclosed line, a correction of an edition, a data-only newest edition) are copies made in memory or in a
// temporary folder. No network, no clock.
//
// Cyber's tests/site.test.tsx at the fork commit 3ced1fb, adapted: its pattern (render with `renderToStaticMarkup`, read with cheerio,
// count `data-words`) is Cyber's; the sections, the stubs and every case are this project's.
import { load as cheerio, type CheerioAPI } from "cheerio";
import fs from "node:fs";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BriefRoute, * as briefRoute from "@/app/(en)/brief/[date]/page";
import TodayRoute, * as todayRoute from "@/app/(en)/page";
import { AlsoNoted } from "@/components/brief/AlsoNoted";
import { BriefView } from "@/components/brief/BriefView";
import {
  BriefSourceLine, FindingCard, FindingLinkList, ReadLink, SourceRefs, findingTitle, paragraphsOf, sourceIndex,
} from "@/components/brief/brief-parts";
import { ClimbedOrFell, indexOfChange } from "@/components/brief/ClimbedOrFell";
import { correctionLines } from "@/components/brief/CorrectionsList";
import { IdeasAndDebate } from "@/components/brief/IdeasAndDebate";
import { EditionMasthead, editionNotice } from "@/components/brief/EditionMasthead";
import { briefPropsFor, findingIdsOf, type BriefViewProps } from "@/components/brief/props";
import { Disclosure } from "@/components/finding/parts";
import { findingViewFor } from "@/components/finding/props";
import { findingMetaText, rungBadge } from "@/components/finding/text";
import { againstIds } from "@/components/brief/StrongestAgainst";
import type { ChartData } from "@/components/charts/props";
import { archiveRows } from "@/components/pages/archive-text";
import { editionMetadata } from "@/components/pages/edition-meta";
import { loadContent } from "@/lib/content";
import { t } from "@/lib/i18n";
import {
  editionLabel, editionTarget, editionTime, fieldCount, longDateText, noEditionYet, pageText, readTitle, sourceNumber, sourcesSummary, staleBanner,
} from "@/lib/page-text";
import { isDayFile, type DayFile, type WeekdayBrief } from "@/lib/schema/brief";
import type { Correction } from "@/lib/schema/misc";
import { STALE_AFTER } from "@/lib/site";
import { briefByDate, correctionsForEdition, filedFindingById, termById, termName } from "@/lib/site-data";
import { briefImage } from "@/lib/site-meta";
import { countWords } from "@/lib/text";
import { DAY_DATA_ONLY_NOTICE, DISCLOSURE, FORMAT_INFO, END_LINE, FIELDS, FIELD_INFO, NONE_FOUND, REMOVED_TEXT, RUNG_INFO } from "@/lib/vocab";
import { R2_IDS } from "@/fixtures/src/site-r2";
import { BLOCKED_URL, load, patchJson, plant } from "@/tests/helpers/content-folder";
import {
  EMPTY_CONTENT_DIR, SITE_CONTENT_DIR, clone, copyContent, dom, html, params, repoPath, restoreSiteEnv,
  setSiteEnv, sourceFiles,
} from "@/tests/helpers/site-render";

// The finding, chart and banner components are test doubles here: each renders one element that records the props the brief gave it.
// The one case group that renders the page whole ("the page with the real finding and chart components") sets `real.on`, and then the
// same mocks hand the real component back, so that its anchors and heading levels are read in the markup the build writes.
const real = vi.hoisted(() => ({ on: false }));
vi.mock("@/components/finding/FindingBlock", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/finding/FindingBlock")>();
  const { createElement: h } = await import("react");
  return {
    FindingBlock: (p: Parameters<typeof actual.FindingBlock>[0]) => real.on
      ? h(actual.FindingBlock, p)
      : h("div", { "data-stub": "FindingBlock", "data-id": p.view.finding.id, "data-depth": p.depth, "data-update": p.update?.en ?? "", "data-lang": p.lang }),
  };
});
vi.mock("@/components/charts/MondayCharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/charts/MondayCharts")>();
  const { createElement: h } = await import("react");
  return {
    MondayCharts: (p: Parameters<typeof actual.MondayCharts>[0]) => real.on
      ? h(actual.MondayCharts, p)
      : h("div", { "data-stub": "MondayCharts", "data-date": p.data.metrics.date, "data-lang": p.lang }),
  };
});
vi.mock("@/components/finding/CorrectionBanner", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/finding/CorrectionBanner")>();
  const { createElement: h } = await import("react");
  return {
    CorrectionBanner: (p: Parameters<typeof actual.CorrectionBanner>[0]) => real.on
      ? h(actual.CorrectionBanner, p)
      : h("div", { "data-stub": "CorrectionBanner", "data-id": p.correction.id, "data-lang": p.lang }),
  };
});
vi.mock("@/components/layout/StaleBanner", async () => {
  const { createElement: h } = await import("react");
  return { StaleBanner: (p: { lastDate: string; text: string; staleAfter: string }) => h("div", { "data-stub": "StaleBanner", "data-last": p.lastDate, "data-text": p.text, "data-after": p.staleAfter }) };
});
vi.mock("@/components/finding/FieldCode", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/finding/FieldCode")>();
  const { createElement: h } = await import("react");
  return { FieldCode: (p: Parameters<typeof actual.FieldCode>[0]) => real.on ? h(actual.FieldCode, p) : h("span", { "data-stub": "FieldCode", "data-field": p.field, "data-lang": p.lang }) };
});
vi.mock("@/components/finding/SignificancePips", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/finding/SignificancePips")>();
  const { createElement: h } = await import("react");
  return { SignificancePips: (p: Parameters<typeof actual.SignificancePips>[0]) => real.on ? h(actual.SignificancePips, p) : h("span", { "data-stub": "SignificancePips", "data-significance": p.significance }) };
});
vi.mock("@/components/finding/AiChip", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/finding/AiChip")>();
  const { createElement: h } = await import("react");
  return {
    AiChip: (p: Parameters<typeof actual.AiChip>[0]) => real.on
      ? h(actual.AiChip, p)
      : h("span", { "data-stub": "AiChip", "data-role": p.role, "data-confidence": p.confidence ?? "", "data-maker": p.maker ?? "" }),
  };
});
vi.mock("@/components/finding/LadderBar", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/finding/LadderBar")>();
  const { createElement: h } = await import("react");
  return { LadderBar: (p: Parameters<typeof actual.LadderBar>[0]) => real.on ? h(actual.LadderBar, p) : h("span", { "data-stub": "LadderBar", "data-rung": p.rung }) };
});

afterEach(() => {
  real.on = false;
  restoreSiteEnv();
});

// ── What the cases share ─────────────────────────────────────────────────────────────────────────

const content = loadContent(repoPath(SITE_CONTENT_DIR), { fresh: true, log: () => {} });
const DATES = content.briefs.map((b) => b.date);
/** The newest edition of the busy sample: a day file (SPEC §12.5); the seven weekday briefs of 2026-10-12 to 2026-10-18 are older than it. */
const NEWEST = R2_IDS.newestDate;

/** A copy of the sample whose newest day file is data-only: it files nothing, lists no correction or source and carries the day-file notice (SPEC §4.5). */
function copyDataOnlyDayFile(): { dir: string; date: string } {
  const dir = copyContent();
  const file = `${dir}/briefs/${NEWEST}.json`;
  const brief = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  Object.assign(brief, { edition: "data_only", items: [], corrections: [], sources: [], note: null, breaking: null, status_note: DAY_DATA_ONLY_NOTICE });
  fs.writeFileSync(file, `${JSON.stringify(brief, null, 2)}\n`);
  return { dir, date: NEWEST };
}
const propsOf = (date: string): BriefViewProps => briefPropsFor(content, date)!;
/** The props of a weekday brief (the seven old dates), whose `brief` is narrowed to `WeekdayBrief`; a day file's are `propsOf()`'s. */
type WeekdayProps = BriefViewProps & { brief: WeekdayBrief };
const weekdayProps = (date: string): WeekdayProps => {
  const props = propsOf(date);
  if (isDayFile(props.brief)) throw new Error(`${date} is a day file`);
  return props as WeekdayProps;
};
const render = (props: BriefViewProps): CheerioAPI => dom(createElement(BriefView, props));
const flat = (s: string): string => s.replace(/\s+/g, " ").trim();
const text = ($: CheerioAPI, selector: string): string => flat($(selector).text());
const attrs = ($: CheerioAPI, selector: string, name: string): string[] => $(selector).map((_, e) => $(e).attr(name) ?? "").get();

/** The ids of the page's sections, in page order. */
const SECTION_IDS = ["lead", "story", "more", "climbed-or-fell", "ideas", "also", "deep-dive", "review", "corrections", "sources"] as const;
const DAY_SECTION_IDS = ["breaking", "filed", "climbed-or-fell", "corrections", "sources"] as const;
const dayIds = ($: CheerioAPI): string[] => attrs($, "article section[id], article details[id]", "id").filter((id) => (DAY_SECTION_IDS as readonly string[]).includes(id));
const sectionIds = ($: CheerioAPI): string[] => attrs($, "article section[id], article details[id]", "id").filter((id) => (SECTION_IDS as readonly string[]).includes(id));

/** Every finding of the sample, resolved as the loader keeps them (`findingViewFor()`). */
const ALL_FINDINGS: BriefViewProps["findings"] = Object.fromEntries(content.findings.map((f) => [f.id, findingViewFor(content, f.id)!]));

/** A model string with a Chinese text that no English page may show. */
const ZH = "ZH-MARKER 中文標記";
const l = (en: string) => ({ en, zh: ZH });

const CHARTS = { metrics: { date: "2026-10-12" } } as unknown as ChartData;
const SINK_ONLY = { disclosure: ["ideas.1", "also.0", "deep_dive", "review"] } as const;

const SAMPLE_CORRECTION = content.corrections[0]!;
const correctionOf = (id: string, target: Partial<Pick<Correction, "finding_id" | "edition_date" | "term_id">>): Correction => ({
  ...clone(SAMPLE_CORRECTION), id, finding_id: null, edition_date: null, term_id: null, ...target, reason: l(`Reason of ${id}.`),
});

/**
 * The sample's Sunday made into a page that has every section: a story with an update, items, rung changes, ideas, also-noted lines,
 * the deep dive, a review whose remarkable finding is set, corrections of every target, and its sources. Every model string carries a
 * Chinese text, which an English page must not show.
 */
function sink(): WeekdayProps {
  const base = weekdayProps("2026-10-18");
  const brief = clone(base.brief) as WeekdayBrief;
  const review = clone(weekdayProps("2026-10-12").brief.review!);
  brief.lead = [
    { text: l("First sentence <b>not bold</b> with hxxps://example[.]org inside."), finding_ids: ["earth-2026-0141", "hum-2026-0152", "math-2026-0140", "math-2026-0140", "gone-2026-0001"] },
    { text: l("Second sentence cites nothing."), finding_ids: [] },
  ];
  brief.story = { finding_id: "earth-2026-0141", new: false, update: l("The story is back with an update.") };
  brief.items = [
    { finding_id: "hum-2026-0152", new: true, update: null },
    { finding_id: "gone-2026-0002", new: true, update: null },
    { finding_id: "phys-2026-0147", new: false, update: l("The item is back too.") },
  ];
  brief.rung_changes = [
    { finding_id: "bio-2026-0143", from: "checked", to: "confirmed", date: "2026-10-15", by: "agent" },
    { finding_id: "phys-2026-0134", from: "checked", to: "retracted", date: "2026-10-08", by: "script" },
    { finding_id: "gone-2026-0003", from: "claimed", to: "preprint", date: "2026-10-09", by: "script" },
  ];
  brief.ideas = [
    { text: l("An idea with a link."), who: "Ada Lovelace", source_id: "b1" },
    { text: l("An idea with an unsafe link."), who: "Grace Hopper", source_id: "b5" },
  ];
  brief.also = [
    { title: l("An also-noted line."), field: "physics", source_id: "b2" },
    { title: l("A second also-noted line."), field: "earth", source_id: "b3" },
  ];
  brief.sources = [...brief.sources, { ...clone(brief.sources[0]!), id: "b5", url: "javascript:alert(1)", title: "An unsafe address" }];
  brief.deep_dive = { finding_id: "bio-2026-0143", text: l("Dive paragraph one.\n\nDive paragraph two, with <i>markup</i>.\n\n\nDive paragraph three."), source_ids: ["b1", "b4", "b9"], why_today: "anniversary" };
  review.big_picture = l("Picture paragraph one.\n\nPicture paragraph two.");
  review.remarkable = { finding_id: "bio-2026-0143", note: l("The note about the remarkable finding.") };
  review.fell = ["phys-2026-0134", "math-2026-0131"];
  review.setbacks = ["chem-2026-0150", "soc-2026-0144"];
  review.strongest_against = { text: l("The evidence against, in words."), finding_ids: ["chem-2026-0150", "soc-2026-0145", "gone-2026-0004"], source_ids: ["b2", "b3", "b9"] };
  review.field_counts = review.field_counts.map((row) => (row.field === "biology" ? { ...row, reported: 3, counted: 2 } : row));
  brief.review = review;
  brief.disclosure = [...SINK_ONLY.disclosure];
  brief.status_note = null;
  const dayCorrection = correctionOf("C-0005", { edition_date: "2026-10-18" });
  const corrections = [
    correctionOf("C-0001", { finding_id: "math-2026-0140" }),
    correctionOf("C-0002", { finding_id: "gone-2026-0005" }),
    correctionOf("C-0003", { term_id: "antimicrobial-resistance" }),
    correctionOf("C-0004", { edition_date: "2026-10-12" }),
    correctionOf("C-0006", { edition_date: "2026-09-01" }),
    dayCorrection,
  ];
  return {
    ...base, brief, findings: ALL_FINDINGS, corrections, termNames: { "antimicrobial-resistance": termName(termById(content, "antimicrobial-resistance")!) },
    editionCorrections: [dayCorrection], charts: CHARTS,
    editionDates: [...DATES].reverse(),
  };
}

/** The sum of `countWords()` over the page's counted spans, and the strings they hold. */
const counted = ($: CheerioAPI): string[] => $("[data-words]").map((_, e) => $(e).text()).get();

// ── The sections, their ids and their order ──────────────────────────────────────────────────────

describe("BriefView: sections", () => {
  it("renders every section, with the ids and in the order of SPEC §7, then END_LINE and the links to the editions either side", () => {
    const $ = render(sink());
    expect(sectionIds($)).toEqual([...SECTION_IDS]);
    expect(sectionIds($)).toEqual(["lead", "story", "more", "climbed-or-fell", "ideas", "also", "deep-dive", "review", "corrections", "sources"]);
    const nodes: unknown[] = $("article *").toArray();
    const at = (el: ReturnType<typeof $>) => nodes.indexOf(el.get(0)!);
    const end = $("p").filter((_, e) => flat($(e).text()) === END_LINE.en);
    expect(at($("details#sources"))).toBeGreaterThan(-1);
    expect(at(end)).toBeGreaterThan(at($("details#sources")));
    expect(at($("nav[aria-label='Other editions']"))).toBeGreaterThan(at(end));
    expect($("p").filter((_, e) => flat($(e).text()) === END_LINE.en)).toHaveLength(1);
    // 2026-10-18 has an older edition (2026-10-17) and, since the day files, a newer one (2026-10-19).
    expect($("nav[aria-label='Other editions'] a")).toHaveLength(2);
  });

  it("labels each section from lib/page-text.ts, in an h2 that is the section's own", () => {
    const $ = render(sink());
    const label = (id: string) => text($, `#${id} h2`);
    expect(label("lead")).toBe(pageText("brief.lead", "en"));
    expect(label("story")).toBe(pageText("brief.story", "en"));
    expect(label("more")).toBe(pageText("brief.more", "en"));
    expect(label("climbed-or-fell")).toBe(pageText("brief.climbedOrFell", "en"));
    expect(label("ideas")).toBe(pageText("brief.ideas", "en"));
    expect(label("also")).toBe(pageText("brief.also", "en"));
    expect(label("deep-dive")).toBe(pageText("brief.deepDive", "en"));
    expect(label("review")).toBe(pageText("brief.review", "en"));
    expect(label("corrections")).toBe(pageText("brief.corrections", "en"));
  });

  it("leaves out every section with nothing to show, but never the Lead", () => {
    const base = weekdayProps("2026-10-15");
    const $ = render(base);
    expect(base.brief.edition).toBe("data_only");
    expect($("#lead")).toHaveLength(1);
    expect(sectionIds($)).toEqual(["lead", "climbed-or-fell"]);
    const bare = clone(base.brief) as WeekdayBrief;
    bare.rung_changes = [];
    expect(sectionIds(render({ ...base, brief: bare }))).toEqual(["lead"]);
  });

  it("shows each of Ideas and debate, Also noted, Climbed or fell, the story and More on its own list, whatever the others hold", () => {
    const base = sink();
    const without = (key: "ideas" | "also" | "rung_changes" | "items" | "story"): string[] => {
      const brief = clone(base.brief) as WeekdayBrief;
      (brief[key] as unknown) = key === "story" ? null : [];
      return sectionIds(render({ ...base, brief }));
    };
    const all = [...SECTION_IDS];
    expect(without("ideas")).toEqual(all.filter((id) => id !== "ideas"));
    expect(without("also")).toEqual(all.filter((id) => id !== "also"));
    expect(without("rung_changes")).toEqual(all.filter((id) => id !== "climbed-or-fell"));
    expect(without("items")).toEqual(all.filter((id) => id !== "more"));
    expect(without("story")).toEqual(all.filter((id) => id !== "story"));
  });

  it("says in one fixed line that the Lead has nothing, on a data-only edition and on a day whose lead is empty", () => {
    const $ = render(weekdayProps("2026-10-15"));
    expect(text($, "#lead p")).toBe(pageText("brief.leadNone", "en"));
    expect($("#lead [data-words]")).toHaveLength(0);
    const quiet = weekdayProps("2026-10-16");
    const brief = clone(quiet.brief) as WeekdayBrief;
    brief.lead = [];
    expect(text(render({ ...quiet, brief }), "#lead p")).toBe(pageText("brief.leadNone", "en"));
  });

  it("shows the sample's real editions: a Monday's review, the English-only Tuesday, a Friday's Climbed or fell and a Sunday's deep dive", () => {
    expect(sectionIds(render(weekdayProps("2026-10-12")))).toEqual(["lead", "story", "more", "review"]);
    expect(sectionIds(render(weekdayProps("2026-10-13")))).toEqual(["lead", "story", "more"]);
    expect(sectionIds(render(weekdayProps("2026-10-16")))).toEqual(["lead", "climbed-or-fell", "sources"]);
    expect(sectionIds(render(weekdayProps("2026-10-18")))).toEqual(["lead", "more", "deep-dive", "sources"]);
  });

  it("puts the story at depth story and every other finding at depth item, with each update, and leaves out a finding the loader did not keep", () => {
    const $ = render(sink());
    expect($("#story [data-stub=FindingBlock]").map((_, e) => `${$(e).attr("data-id")}:${$(e).attr("data-depth")}:${$(e).attr("data-update")}`).get())
      .toEqual(["earth-2026-0141:story:The story is back with an update."]);
    expect($("#more [data-stub=FindingBlock]").map((_, e) => `${$(e).attr("data-id")}:${$(e).attr("data-depth")}:${$(e).attr("data-update")}`).get())
      .toEqual(["hum-2026-0152:item:", "phys-2026-0147:item:The item is back too."]);
    expect(attrs($, "[data-stub=FindingBlock]", "data-lang")).toEqual(["en", "en", "en"]);
    const lost = clone(weekdayProps("2026-10-12"));
    lost.findings = {};
    expect(sectionIds(render(lost))).toEqual(["lead", "review"]);
  });

  it("keeps one h1, the edition's date, and never skips a heading level", () => {
    for (const $ of [render(sink()), ...DATES.map((d) => render(propsOf(d)))]) {
      const levels = $("h1, h2, h3, h4, h5, h6").map((_, e) => Number(e.tagName.slice(1))).get();
      expect(levels[0]).toBe(1);
      expect(levels.filter((n) => n === 1)).toHaveLength(1);
      levels.forEach((n, i) => { if (i > 0) expect(n, `heading ${i} of ${levels.join("")}`).toBeLessThanOrEqual(levels[i - 1]! + 1); });
    }
    expect(text(render(weekdayProps("2026-10-18")), "h1")).toBe("Sunday 18 October 2026");
  });
});

// ── The masthead and the edition's notices ───────────────────────────────────────────────────────

describe("EditionMasthead and the notices", () => {
  it("names the format, the date, the edition's kind and its time, in the words of lib/page-text.ts", () => {
    for (const date of DATES) {
      const { brief } = propsOf(date);
      const $ = render(propsOf(date));
      expect(text($, "h1")).toBe(longDateText(date).en);
      expect($("h1").prev().text().trim()).toMatch(/\S/);
      expect(text($, "h1 + p")).toBe(`${editionLabel(brief.edition, !brief.languages.zh).en} · ${editionTime(brief.published_at, brief.late).en}`);
    }
    expect(text(render(weekdayProps("2026-10-13")), "h1 + p")).toBe("Full, English-only · Published 03:54 Taipei");
  });

  it("marks a late edition in its time line", () => {
    const base = weekdayProps("2026-10-16");
    const brief = clone(base.brief) as WeekdayBrief;
    brief.late = true;
    expect(text(render({ ...base, brief }), "h1 + p")).toContain("(late)");
    expect(text(render(base), "h1 + p")).not.toContain("(late)");
  });

  it("prints the edition's notice as a note: its status_note, else the template its kind calls for, and none for a full edition with its Chinese", () => {
    const tuesday = weekdayProps("2026-10-13");
    expect(text(render(tuesday), "[role=note]")).toBe(tuesday.brief.status_note!.en);
    expect(render(weekdayProps("2026-10-16"))("[role=note]")).toHaveLength(0);
    const partial = clone(weekdayProps("2026-10-16"));
    partial.brief.edition = "partial";
    partial.brief.status_note = null;
    expect(text(render(partial), "[role=note]")).toMatch(/^Partial edition\./);
    const dataOnly = clone(weekdayProps("2026-10-15"));
    dataOnly.brief.status_note = null;
    expect(text(render(dataOnly), "[role=note]")).toMatch(/^Data-only edition\./);
    expect(editionNotice({ edition: "full", languages: { en: true, zh: true }, status_note: null }, "en")).toBeNull();
    expect(editionNotice({ edition: "full", languages: { en: true, zh: false }, status_note: null }, "en")).toMatch(/^English-only edition\./);
    expect(editionNotice({ edition: "full", languages: { en: true, zh: true }, status_note: { en: "Own note.", zh: null } }, "en")).toBe("Own note.");
  });

  it("prints the edition's own Pace sentence on an edition that is not the newest, and leaves it to the site masthead on the newest", () => {
    const older = weekdayProps("2026-10-16");
    // A weekday brief marked newest (a site whose newest edition is a weekday brief): the masthead owns the Pace sentence.
    const newest = { ...weekdayProps("2026-10-18"), isLatest: true };
    expect(older.isLatest).toBe(false);
    expect(propsOf(NEWEST).isLatest).toBe(true);
    expect(text(render(older), "article")).toContain(older.brief.pace.sentence.en);
    expect(text(render(newest), "article")).not.toContain(newest.brief.pace.sentence.en);
  });

  it("is a masthead with no banner landmark of its own", () => {
    const $ = dom(createElement(EditionMasthead, { brief: weekdayProps("2026-10-16").brief, isLatest: false, lang: "en" }));
    expect($("header, [role=banner]")).toHaveLength(0);
    expect($("h1")).toHaveLength(1);
  });
});

describe("StaleBanner", () => {
  it("shows on the newest edition only, with the newest edition's date and its words (staleBanner() in the page's language)", () => {
    const newest = propsOf(NEWEST);
    const $ = render(newest);
    expect(attrs($, "[data-stub=StaleBanner]", "data-last")).toEqual([NEWEST]);
    expect(attrs($, "[data-stub=StaleBanner]", "data-text")).toEqual([staleBanner(newest.brief.date, newest.brief.published_at).en]);
    expect(attrs($, "[data-stub=StaleBanner]", "data-after")).toEqual([STALE_AFTER]);
    for (const date of DATES.filter((d) => d !== NEWEST)) {
      expect(propsOf(date).isLatest, date).toBe(false);
      expect(render(propsOf(date))("[data-stub=StaleBanner]"), date).toHaveLength(0);
    }
  });

  it("is given the words in the page's language: briefPropsFor() passes its `lang` on, so a second language needs no change to the client file", () => {
    const newest = propsOf(NEWEST).brief;
    expect(briefPropsFor(content, NEWEST, "zh")!.stale!.text).toBe(staleBanner(newest.date, newest.published_at).zh);
    expect(briefPropsFor(content, NEWEST, "zh")!.stale!.text).not.toBe(propsOf(NEWEST).stale!.text);
    expect(briefPropsFor(content, "2026-10-16", "zh")!.stale).toBeNull();
  });

  it("is left out when the page is marked newest but has no banner props", () => {
    expect(render({ ...propsOf(NEWEST), stale: null })("[data-stub=StaleBanner]")).toHaveLength(0);
    expect(render({ ...weekdayProps("2026-10-16"), isLatest: false, stale: propsOf(NEWEST).stale })("[data-stub=StaleBanner]")).toHaveLength(0);
  });
});

// ── The Lead ─────────────────────────────────────────────────────────────────────────────────────

describe("Lead", () => {
  it("is one paragraph of counted sentences, in order, each followed by a link for each finding it cites, once", () => {
    const $ = render(sink());
    expect($("#lead p")).toHaveLength(1);
    expect(counted($).slice(0, 2)).toEqual(["First sentence <b>not bold</b> with hxxps://example[.]org inside.", "Second sentence cites nothing."]);
    const links = $("#lead a").map((_, e) => `${$(e).text()} ${$(e).attr("href")} ${$(e).attr("aria-label")}`).get();
    expect(links).toEqual([
      `↓ #earth-2026-0141 ${readTitle(t(ALL_FINDINGS["earth-2026-0141"]!.finding.title, "en")).en}`,
      `↓ #hum-2026-0152 ${readTitle(t(ALL_FINDINGS["hum-2026-0152"]!.finding.title, "en")).en}`,
      `→ /findings/math-2026-0140 ${readTitle(t(ALL_FINDINGS["math-2026-0140"]!.finding.title, "en")).en}`,
    ]);
  });

  it("links a finding the page shows as a block with the arrow down, and any other with the arrow to its page, named for its title", () => {
    const $ = render(weekdayProps("2026-10-12"));
    const hrefs = attrs($, "#lead a", "href");
    expect(hrefs).toEqual(["#earth-2026-0141", "#phys-2026-0147"]);
    expect(attrs($, "#lead a", "aria-label")[0]).toBe("Read: SAMPLE: An AI model forecasts the weather ten days ahead");
    for (const href of hrefs) expect($(`article [id='${href.slice(1)}'], [data-id='${href.slice(1)}']`).length, href).toBeGreaterThan(0);
  });

  it("has no link for a sentence that cites nothing", () => {
    expect(render(weekdayProps("2026-10-16"))("#lead a")).toHaveLength(0);
  });
});

// ── Climbed or fell ──────────────────────────────────────────────────────────────────────────────

describe("ClimbedOrFell", () => {
  it("writes a row for each change: title link, from and to in words, the date, (script) for a script's change, and the finding's own note", () => {
    const $ = render(sink());
    const rows = $("#climbed-or-fell li");
    expect(rows).toHaveLength(2);
    const first = flat($(rows[0]).text());
    expect(first).toContain(t(ALL_FINDINGS["bio-2026-0143"]!.finding.title, "en"));
    expect(first).toContain("Checked → Confirmed");
    expect(first).toContain("15 Oct 2026");
    expect(first).toContain("A second lab with no tie to the first repeated the mouse tests.");
    expect(first).not.toContain("(script)");
    expect($(rows[0]).find("a").attr("href")).toBe("/findings/bio-2026-0143");
    expect($(rows[0]).find("time").attr("datetime")).toBe("2026-10-15");
    const second = flat($(rows[1]).text());
    expect(second).toContain("Checked → Retracted");
    expect(second).toContain(pageText("change.byScript", "en"));
    expect(second).toContain("Retracted by Sample Physics Letters on 8 Oct 2026.");
  });

  it("draws a fall in the fell colour and a climb without it, always in words", () => {
    const $ = render(sink());
    const rows = $("#climbed-or-fell li");
    expect($(rows[0]).find(".text-fell")).toHaveLength(0);
    expect($(rows[1]).find(".text-fell").text()).toBe("Checked → Retracted");
  });

  it("leaves out a change whose finding the loader did not keep, and picks the note of the rung entry of that change", () => {
    const history = clone(ALL_FINDINGS["bio-2026-0143"]!.finding.rung_history);
    const entryOfChange = (to: Parameters<typeof indexOfChange>[1]["to"], date: string) => history[indexOfChange(history, { to, date })];
    expect(entryOfChange("confirmed", "2026-10-15")?.note?.en).toMatch(/second lab/);
    expect(entryOfChange("confirmed", "2030-01-01")?.rung).toBe("confirmed");
    expect(entryOfChange("applied", "2026-10-15")).toBeUndefined();
    expect(entryOfChange("checked", "2026-10-07")?.note).toBeNull();
    expect(render(sink())("#climbed-or-fell li")).toHaveLength(2);
  });

  it("shows the data-only Thursday's script retraction as the only content under its Lead", () => {
    const $ = render(weekdayProps("2026-10-15"));
    expect(text($, "#climbed-or-fell")).toContain("Checked → Retracted");
    expect(text($, "#climbed-or-fell")).toContain("(script)");
  });
});

// ── Ideas and debate, Also noted and the disclosure lines ───────────────────────────────────────

describe("IdeasAndDebate and AlsoNoted", () => {
  it("shows each idea as a counted line, who argued it, and the link to its source, under the section's note that it is unscored", () => {
    const $ = render(sink());
    expect(text($, "#ideas > p")).toBe(pageText("ideas.unscored", "en"));
    const rows = $("#ideas li");
    expect(rows).toHaveLength(2);
    expect($(rows[0]).find("[data-words]").text()).toBe("An idea with a link.");
    const meta = flat($(rows[0]).find("p").eq(1).text());
    expect(meta).toContain("Argued by Ada Lovelace");
    expect(meta).toContain("Cell");
    const link = $(rows[0]).find("a[rel]");
    expect(link.attr("href")).toBe("https://www.cell.com/cell/abstract/ut-sample-0014");
    expect(link.attr("rel")).toBe("noopener noreferrer");
    expect($(rows[0]).find("a[aria-label]").attr("href")).toBe("#src-b1");
    expect($(rows[0]).find("a[aria-label]").attr("aria-label")).toBe("Source 1");
  });

  it("links through ExternalLink only: an address safeHref() refuses is plain text, never a link", () => {
    const $ = render(sink());
    const row = $("#ideas li").eq(1);
    expect(row.find("a[rel]")).toHaveLength(0);
    expect(flat(row.text())).toContain("An unsafe address");
    expect($("a[href^='javascript']")).toHaveLength(0);
  });

  it("writes an also-noted line as the field's code, the title as the link, the publisher and the source's number", () => {
    const $ = render(sink());
    const rows = $("#also li");
    expect(rows).toHaveLength(2);
    expect($(rows[0]).find("[data-stub=FieldCode]").attr("data-field")).toBe("physics");
    expect($(rows[0]).find("a[rel] [data-words]").text()).toBe("An also-noted line.");
    expect($(rows[0]).find("a[rel]").attr("href")).toBe("https://clinicaltrials.gov/study/NCT09999001");
    expect(flat($(rows[0]).text())).toContain("ClinicalTrials.gov");
    expect($(rows[0]).find("a[aria-label]").attr("href")).toBe("#src-b2");
  });

  it("shows at most five also-noted lines", () => {
    const base = sink();
    const brief = clone(base.brief) as WeekdayBrief;
    brief.also = Array.from({ length: 7 }, (_, i) => ({ title: l(`Line ${i}.`), field: "physics" as const, source_id: "b2" }));
    const $ = render({ ...base, brief });
    expect($("#also li")).toHaveLength(5);
    const direct = dom(createElement(AlsoNoted, { also: brief.also, sourcesById: {}, index: {}, disclosure: [], lang: "en" }));
    expect(direct("li")).toHaveLength(5);
    expect(direct("a")).toHaveLength(0);
  });

  it("puts DISCLOSURE under exactly the lines, the deep dive and the review that the brief's disclosure lists", () => {
    const $ = render(sink());
    const disclosure = (scope: string) => $(`${scope} p`).filter((_, e) => flat($(e).text()) === DISCLOSURE.en).length;
    expect(disclosure("#ideas li:nth-child(1)")).toBe(0);
    expect(disclosure("#ideas li:nth-child(2)")).toBe(1);
    expect(disclosure("#also li:nth-child(1)")).toBe(1);
    expect(disclosure("#also li:nth-child(2)")).toBe(0);
    expect(disclosure("#deep-dive")).toBe(1);
    expect(disclosure("#review")).toBe(1);
    expect($("p").filter((_, e) => flat($(e).text()) === DISCLOSURE.en)).toHaveLength(4);
  });

  it("prints no DISCLOSURE where the brief lists none, and one for each listed path", () => {
    const base = sink();
    const none = clone(base.brief) as WeekdayBrief;
    none.disclosure = [];
    expect(html(createElement(BriefView, { ...base, brief: none }))).not.toContain(DISCLOSURE.en);
    const all = clone(base.brief) as WeekdayBrief;
    all.disclosure = ["ideas.0", "ideas.1", "also.0", "also.1", "deep_dive", "review"];
    expect(html(createElement(BriefView, { ...base, brief: all })).split(DISCLOSURE.en)).toHaveLength(7);
  });
});

// ── The deep dive ────────────────────────────────────────────────────────────────────────────────

describe("DeepDive", () => {
  it("breaks the text at each blank line into counted paragraphs, and says why this finding today", () => {
    const $ = render(sink());
    expect($("#deep-dive [data-words]").map((_, e) => $(e).text()).get()).toEqual([
      "Dive paragraph one.", "Dive paragraph two, with <i>markup</i>.", "Dive paragraph three.",
    ]);
    expect(text($, "#deep-dive > div > p:first-child")).toBe(`${pageText("deepdive.whyLabel", "en")} · ${pageText("deepdive.why.anniversary", "en")}`);
    expect($("#deep-dive i")).toHaveLength(0);
    for (const [why, label] of [["news", "New this week"], ["rotation", "From the Ledger"]] as const) {
      const base = sink();
      const brief = clone(base.brief) as WeekdayBrief;
      brief.deep_dive!.why_today = why;
      expect(text(render({ ...base, brief }), "#deep-dive > div > p:first-child")).toContain(label);
    }
  });

  it("shows the finding's card with its chips, its title as a heading linked to its page and the link to the full explainer", () => {
    const $ = render(sink());
    const card = $("#deep-dive .card");
    expect(card).toHaveLength(1);
    expect(card.find("[data-stub=FieldCode]").attr("data-field")).toBe("biology");
    expect(card.find("[data-stub=SignificancePips]").attr("data-significance")).toBe("major");
    expect(card.find("[data-stub=AiChip]").attr("data-role")).toBe("ai_proposed");
    expect(card.find("[data-stub=AiChip]").attr("data-maker")).toBe("Halden Research");
    expect(card.find("[data-stub=LadderBar]").attr("data-rung")).toBe("confirmed");
    expect(card.find("h3 a").attr("href")).toBe("/findings/bio-2026-0143");
    expect(flat(card.find("h3").text())).toBe(t(ALL_FINDINGS["bio-2026-0143"]!.finding.title, "en"));
    expect(flat(card.find("p a").text())).toBe(pageText("finding.readFull", "en"));
    expect(card.find("p a").attr("href")).toBe("/findings/bio-2026-0143");
  });

  it("points to the brief sources it rests on, each once, and to none that the brief does not have", () => {
    const $ = render(sink());
    expect(attrs($, "#deep-dive a[href^='#src-']", "href")).toEqual(["#src-b1", "#src-b4"]);
    expect(attrs($, "#deep-dive a[href^='#src-']", "aria-label")).toEqual(["Source 1", "Source 4"]);
  });

  it("is left out whole when its finding is not one the loader kept", () => {
    const base = sink();
    const findings = { ...base.findings };
    delete findings["bio-2026-0143"];
    const $ = render({ ...base, findings });
    expect($("#deep-dive")).toHaveLength(0);
    expect(sectionIds($)).not.toContain("deep-dive");
  });
});

// ── The review ───────────────────────────────────────────────────────────────────────────────────

describe("ReviewBlock and StrongestAgainst", () => {
  const parts = ($: CheerioAPI) => $("#review h3").map((_, e) => flat($(e).text())).get();

  it("shows, in order, the big picture, the remarkable finding, the charts, the field counts, what fell and the strongest evidence against", () => {
    const $ = render(sink());
    expect(parts($)).toEqual([
      pageText("review.bigPicture", "en"), pageText("review.remarkable", "en"), pageText("review.charts", "en"),
      pageText("review.fieldCounts", "en"), pageText("review.fell", "en"), pageText("review.against", "en"),
    ]);
    expect($("#review h4")).toHaveLength(1);
    const order = (selector: string) => $("#review").html()!.indexOf(selector);
    expect(order("data-stub=\"MondayCharts\"")).toBeGreaterThan(order("class=\"card\""));
    expect(order("id=\"strongest-against\"")).toBeGreaterThan(order("data-stub=\"MondayCharts\""));
  });

  it("splits the big picture at blank lines into counted paragraphs", () => {
    const $ = render(sink());
    expect($("#review > .column").first().find("[data-words]").map((_, e) => $(e).text()).get().slice(0, 2)).toEqual(["Picture paragraph one.", "Picture paragraph two."]);
  });

  it("shows the remarkable finding's card with its counted note, and leaves the card out when remarkable is null (SPEC §4.5)", () => {
    const $ = render(sink());
    const card = $("#review .card");
    expect(card).toHaveLength(1);
    expect(card.find("h4 a").attr("href")).toBe("/findings/bio-2026-0143");
    expect(card.find("[data-words]").text()).toBe("The note about the remarkable finding.");
    const base = sink();
    const brief = clone(base.brief) as WeekdayBrief;
    brief.review!.remarkable = null;
    const without = render({ ...base, brief });
    expect(without("#review .card")).toHaveLength(0);
    expect(parts(without)).not.toContain(pageText("review.remarkable", "en"));
    const gone = { ...base, findings: Object.fromEntries(Object.entries(base.findings).filter(([id]) => id !== "bio-2026-0143")) };
    expect(render(gone)("#review .card")).toHaveLength(0);
  });

  it("draws the charts once, inside the review and outside the 640 px column, and only when the edition has them", () => {
    const $ = render(sink());
    const stub = $("#review [data-stub=MondayCharts]");
    expect(stub).toHaveLength(1);
    expect(stub.attr("data-date")).toBe("2026-10-12");
    expect(stub.attr("data-lang")).toBe("en");
    expect(stub.closest(".column")).toHaveLength(0);
    expect($("[data-stub=MondayCharts]")).toHaveLength(1);
    const none = render({ ...sink(), charts: null });
    expect(none("[data-stub=MondayCharts]")).toHaveLength(0);
    expect(parts(none)).not.toContain(pageText("review.charts", "en"));
    expect(render(weekdayProps("2026-10-16"))("[data-stub=MondayCharts]")).toHaveLength(0);
  });

  it("lists each field's counts in the order of FIELDS as `<n> reported, <m> counted`, with the note that says what they mean", () => {
    const $ = render(sink());
    const rows = $("#review li").filter((_, e) => $(e).find("span").length === 2 && /reported/.test($(e).text()));
    expect(rows.map((_, e) => flat($(e).text())).get()).toEqual(FIELDS.map((f) => `${FIELD_INFO[f].en}${fieldCount(f === "biology" ? 3 : 0, f === "biology" ? 2 : 0).en}`));
    expect($("#review").text()).toContain(pageText("review.countedNote", "en"));
  });

  it("lists what fell, newest rung in words, or says none was found", () => {
    const $ = render(sink());
    const block = $("#review h3").filter((_, e) => flat($(e).text()) === pageText("review.fell", "en")).parent();
    expect(block.find("li").map((_, e) => flat($(e).text())).get()).toEqual([
      `${t(ALL_FINDINGS["phys-2026-0134"]!.finding.title, "en")} ${RUNG_INFO.retracted.en}`,
      `${t(ALL_FINDINGS["math-2026-0131"]!.finding.title, "en")} ${RUNG_INFO.disputed.en}`,
    ]);
    expect(block.find(".text-fell")).toHaveLength(2);
    const monday = render(weekdayProps("2026-10-12"));
    const none = monday("#review h3").filter((_, e) => flat(monday(e).text()) === pageText("review.fell", "en")).parent();
    expect(flat(none.text())).toBe(`${pageText("review.fell", "en")}${NONE_FOUND.en}`);
  });

  it("shows the strongest evidence against as its text, then each finding once (setbacks, falls, the rest), then its sources", () => {
    const $ = render(sink());
    const block = $("#strongest-against");
    expect(block.find("> p [data-words]").text()).toBe("The evidence against, in words.");
    expect(block.find("li a[href^='/findings']").map((_, e) => $(e).attr("href")).get()).toEqual([
      "/findings/chem-2026-0150", "/findings/soc-2026-0144", "/findings/phys-2026-0134", "/findings/math-2026-0131", "/findings/soc-2026-0145",
    ]);
    expect(block.find("a[rel]").map((_, e) => $(e).attr("href")).get()).toEqual([
      "https://clinicaltrials.gov/study/NCT09999001", "https://www.coldwater-sample.edu/news/ut-sample-new-antibiotic",
    ]);
    expect(block.find("a[aria-label]").map((_, e) => $(e).attr("href")).get()).toEqual(["#src-b2", "#src-b3"]);
    expect(flat(block.text())).toContain("ClinicalTrials.gov");
    expect(flat(block.text())).toContain("Registry entry");
  });

  it("reads NONE_FOUND as its text on a week with no setback and no fall, with no links and no sources after it", () => {
    const $ = render(weekdayProps("2026-10-12"));
    const block = $("#strongest-against");
    expect(flat(block.text())).toBe(`${pageText("review.against", "en")}${NONE_FOUND.en}`);
    expect(block.find("a, li")).toHaveLength(0);
    expect(againstIds({ setbacks: ["a", "b"], fell: ["b", "c"], strongest_against: { text: { en: "x", zh: null }, finding_ids: ["c", "d", "a"], source_ids: [] } })).toEqual(["a", "b", "c", "d"]);
  });

  it("uses the heading and rule that Section of chrome.tsx gives every other section", () => {
    const $ = render(sink());
    expect($("#review > .column > h2").attr("class")).toBe($("#story > h2").attr("class"));
    expect($("#review > .column > h2 > span").attr("class")).toBe($("#story > h2 > span").attr("class"));
  });
});

// ── Corrections ──────────────────────────────────────────────────────────────────────────────────

describe("CorrectionsList", () => {
  it("shows the edition's own corrections as banners and every other one the brief lists as one line, each correction once", () => {
    const $ = render(sink());
    expect(attrs($, "#corrections [data-stub=CorrectionBanner]", "data-id")).toEqual(["C-0005"]);
    const lines = $("#corrections li").map((_, e) => flat($(e).text())).get();
    expect(lines).toEqual([
      `C-0001 · Clarified · ${t(ALL_FINDINGS["math-2026-0140"]!.finding.title, "en")} · Reason of C-0001.`,
      "C-0003 · Clarified · antimicrobial resistance · Reason of C-0003.",
      `C-0004 · Clarified · ${editionTarget("2026-10-12").en} · Reason of C-0004.`,
      `C-0006 · Clarified · ${editionTarget("2026-09-01").en} · Reason of C-0006.`,
    ]);
    const shown = [
      ...attrs($, "#corrections [data-stub=CorrectionBanner]", "data-id"),
      ...$("#corrections li > span:first-child").map((_, e) => $(e).text()).get(),
    ];
    expect(shown).toEqual(["C-0005", "C-0001", "C-0003", "C-0004", "C-0006"]);
    expect(new Set(shown).size).toBe(shown.length);
  });

  it("links a finding to its page, a term to its glossary entry, and an edition only when the site has it", () => {
    const $ = render(sink());
    expect($("#corrections li a").map((_, e) => $(e).attr("href")).get()).toEqual(["/findings/math-2026-0140", "/glossary#antimicrobial-resistance", "/brief/2026-10-12"]);
    expect($("#corrections li").eq(3).find("a")).toHaveLength(0);
  });

  it("leaves out a line whose finding the loader did not keep", () => {
    const base = sink();
    expect(correctionLines(base.corrections, base.editionCorrections, base.findings, base.termNames).map((c) => c.id)).toEqual(["C-0001", "C-0003", "C-0004", "C-0006"]);
    expect(correctionLines(base.corrections, [], {}, base.termNames).map((c) => c.id)).toEqual(["C-0003", "C-0004", "C-0006", "C-0005"]);
    // A term the page was not given a name for is left out too: nothing prints its id.
    expect(correctionLines(base.corrections, base.editionCorrections, base.findings, {}).map((c) => c.id)).toEqual(["C-0001", "C-0004", "C-0006"]);
  });

  it("is left out when the brief lists none and the edition has none, and shows with only a banner or only lines", () => {
    expect(sectionIds(render(weekdayProps("2026-10-12")))).not.toContain("corrections");
    const base = weekdayProps("2026-10-12");
    const banner = correctionOf("C-0007", { edition_date: "2026-10-12" });
    expect(sectionIds(render({ ...base, editionCorrections: [banner] }))).toContain("corrections");
    expect(render({ ...base, editionCorrections: [banner] })("#corrections li")).toHaveLength(0);
    expect(sectionIds(render({ ...base, corrections: [correctionOf("C-0008", { term_id: "papyrus" })], termNames: { papyrus: { en: "papyrus", zh: null } } }))).toContain("corrections");
    // With no name for the term, there is no line and so no section.
    expect(sectionIds(render({ ...base, corrections: [correctionOf("C-0008", { term_id: "papyrus" })], termNames: {} }))).not.toContain("corrections");
  });
});

// ── Sources ──────────────────────────────────────────────────────────────────────────────────────

describe("SourcesList", () => {
  it("is a collapsed details with the count in its summary and the numbered list under it, each source with the anchor src-b<k>", () => {
    const $ = render(weekdayProps("2026-10-18"));
    const details = $("details#sources");
    expect(details).toHaveLength(1);
    expect(details.attr("open")).toBeUndefined();
    expect(flat(details.find("summary").text())).toBe(sourcesSummary(4).en);
    expect(attrs($, "details#sources li", "id")).toEqual(["src-b1", "src-b2", "src-b3", "src-b4"]);
    expect(details.find("li").first().find("a[rel]").attr("href")).toBe("https://www.cell.com/cell/abstract/ut-sample-0014");
    expect(flat(details.find("li").first().text())).toBe("[1]SAMPLE: An AI model proposes a new antibiotic that clears resistant infections in mice · Cell · Paper · 7 Oct 2026");
  });

  it("is where every [n] link of the page lands", () => {
    const $ = render(sink());
    const targets = new Set(attrs($, "details#sources li", "id"));
    const refs = attrs($, "a[href^='#src-']", "href");
    expect(refs.length).toBeGreaterThan(5);
    for (const href of refs) expect(targets.has(href.slice(1)), href).toBe(true);
  });

  it("is left out when the brief has no source", () => {
    expect(render(weekdayProps("2026-10-12"))("#sources")).toHaveLength(0);
    expect(render(weekdayProps("2026-10-15"))("details")).toHaveLength(0);
  });

  it("numbers sources from 1 in the brief's order and names a link by its number", () => {
    const index = sourceIndex([{ id: "b1" }, { id: "b2" }, { id: "b7" }]);
    expect(index).toEqual({ b1: 1, b2: 2, b7: 3 });
    const $ = dom(createElement(SourceRefs, { ids: ["b7", "b7", "b1", "b9"], index, lang: "en" }));
    expect($("a").map((_, e) => `${$(e).text()}${$(e).attr("href")}${$(e).attr("aria-label")}`).get()).toEqual(["[3]#src-b7Source 3", "[1]#src-b1Source 1"]);
    expect(html(createElement(SourceRefs, { ids: ["b9"], index, lang: "en" }))).toBe("");
    expect(sourceNumber(3).en).toBe("Source 3");
  });
});

// ── Plain text, counted text and the language ───────────────────────────────────────────────────

describe("model text", () => {
  it("reaches the page as text only: markup in a string is shown as written, and a defanged address stays in <code>", () => {
    const $ = render(sink());
    expect($("#lead b, #deep-dive i")).toHaveLength(0);
    expect($("#lead").html()).toContain("&lt;b&gt;not bold&lt;/b&gt;");
    expect($("#lead code").text()).toBe("hxxps://example[.]org");
    expect($("#lead a[href*='example']")).toHaveLength(0);
    expect(html(createElement(BriefView, sink()))).not.toContain("dangerouslySetInnerHTML");
  });

  it("holds in the counted spans exactly the strings that computed.word_count counts, and no others, so that their words add up", () => {
    const base = sink();
    const $ = render(base);
    const brief = base.brief;
    const expected = [
      ...brief.lead.map((x) => x.text.en), ...brief.ideas.map((x) => x.text.en), ...brief.also.map((x) => x.title.en),
      ...brief.deep_dive!.text.en.split(/\n\s*\n/), ...brief.review!.big_picture.en.split(/\n\s*\n/), brief.review!.remarkable!.note.en, brief.review!.strongest_against.text.en,
    ].map((s) => s.trim());
    expect([...counted($)].sort()).toEqual([...expected].sort());
    expect(counted($).reduce((n, s) => n + countWords(s), 0)).toBe(expected.reduce((n, s) => n + countWords(s), 0));
    expect(counted($).reduce((n, s) => n + countWords(s), 0)).toBe([
      ...brief.lead.map((x) => x.text.en), ...brief.ideas.map((x) => x.text.en), ...brief.also.map((x) => x.title.en), brief.deep_dive!.text.en,
      brief.review!.big_picture.en, brief.review!.remarkable!.note.en, brief.review!.strongest_against.text.en,
    ].reduce((n, s) => n + countWords(s), 0));
  });

  it("never nests a counted span in another, and puts no fixed label inside one", () => {
    const $ = render(sink());
    expect($("[data-words] [data-words]")).toHaveLength(0);
    for (const label of [pageText("brief.lead", "en"), DISCLOSURE.en, NONE_FOUND.en, pageText("ideas.unscored", "en")]) {
      expect($("[data-words]").filter((_, e) => $(e).text().includes(label)), label).toHaveLength(0);
    }
  });

  it("splits a text at blank lines into trimmed paragraphs", () => {
    expect(paragraphsOf("One.\n\nTwo.\n  \n\nThree.")).toEqual(["One.", "Two.", "Three."]);
    expect(paragraphsOf("  One line only.  ")).toEqual(["One line only."]);
    expect(paragraphsOf("")).toEqual([]);
    expect(paragraphsOf("a\nb")).toEqual(["a\nb"]);
  });

  it("reads only the English text: a page given Chinese texts shows none of them", () => {
    const out = html(createElement(BriefView, sink()));
    expect(out).not.toContain("ZH-MARKER");
    expect(out).not.toMatch(/\p{Script=Han}/u);
    for (const date of DATES) expect(html(createElement(BriefView, propsOf(date))), date).not.toMatch(/\p{Script=Han}/u);
  });

  it("passes the language to every component it renders that takes one (the finding block, the correction banner, the Monday charts and the field code)", () => {
    const $ = render(sink());
    for (const selector of ["[data-stub=FindingBlock]", "[data-stub=CorrectionBanner]", "[data-stub=MondayCharts]", "[data-stub=FieldCode]"]) {
      const all = attrs($, selector, "data-lang");
      expect(all.length, selector).toBeGreaterThan(0);
      expect(new Set(all), selector).toEqual(new Set(["en"]));
    }
  });
});

// ── The finding card and the link list ───────────────────────────────────────────────────────────

describe("FindingCard and FindingLinkList", () => {
  it("draws the card with a heading of the level it is given, linked to the finding's page", () => {
    const view = ALL_FINDINGS["math-2026-0131"]!;
    for (const level of ["h3", "h4"] as const) {
      const $ = dom(createElement(FindingCard, { view, lang: "en", as: level }, createElement("p", { id: "child" }, "Child")));
      expect($(level)).toHaveLength(1);
      expect($(`${level} a`).attr("href")).toBe("/findings/math-2026-0131");
      expect($("#child").text()).toBe("Child");
      expect($("[data-stub=LadderBar]").attr("data-rung")).toBe("disputed");
    }
  });

  it("lists findings once each in the order given, with the rung they stand at, and nothing for ids it does not have", () => {
    const $ = dom(createElement(FindingLinkList, { ids: ["math-2026-0131", "nope", "phys-2026-0134", "math-2026-0131"], findings: ALL_FINDINGS, lang: "en" }));
    expect($("li a").map((_, e) => $(e).attr("href")).get()).toEqual(["/findings/math-2026-0131", "/findings/phys-2026-0134"]);
    expect($("li span").map((_, e) => $(e).text()).get()).toEqual(["Disputed", "Retracted"]);
    expect(html(createElement(FindingLinkList, { ids: ["nope"], findings: ALL_FINDINGS, lang: "en" }))).toBe("");
  });
});

// ── The routes ───────────────────────────────────────────────────────────────────────────────────

describe("route /", () => {
  it("shows the newest edition (a day file) with the stale banner", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const $ = dom(TodayRoute());
    expect(text($, "h1")).toBe(longDateText(NEWEST).en);
    expect(dayIds($)).toEqual(["filed"]);
    expect($("[data-stub=StaleBanner]")).toHaveLength(1);
    expect(dom(TodayRoute())("[data-stub=MondayCharts]")).toHaveLength(0);
  });

  it("says no edition yet, in one line under the page's one h1, when no brief is loaded", () => {
    setSiteEnv({ dir: EMPTY_CONTENT_DIR });
    const $ = dom(TodayRoute());
    expect($("h1")).toHaveLength(1);
    expect(text($, "h1")).toBe(pageText("nav.today", "en"));
    expect(flat($("p").last().text())).toBe(noEditionYet(STALE_AFTER).en);
    expect($("[data-stub]")).toHaveLength(0);
  });

  it("shows a data-only newest day file with its notice and no Lead line", () => {
    const { dir, date } = copyDataOnlyDayFile();
    setSiteEnv({ dir });
    // The route's own loader reads the copy with the default log, which would print the copy's XREF warnings.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const $ = dom(TodayRoute());
      expect(text($, "h1")).toBe(longDateText(date).en);
      expect(text($, "[role=note]")).toMatch(/^Data-only edition\./);
      expect($("#lead")).toHaveLength(0);
      expect(dayIds($)).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });

  it("sets the edition's title, description and share image, and no alternates or other tags", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const meta = todayRoute.generateMetadata();
    expect(meta.title).toEqual({ absolute: `${longDateText(NEWEST).en} · Unveiling Tracker` });
    expect(meta.description).toBe((propsOf(NEWEST).brief as DayFile).note!.en);
    expect(meta.openGraph).toMatchObject({ url: "/", type: "article", images: [{ url: briefImage({ date: NEWEST }) }] });
    expect(meta).not.toHaveProperty("alternates");
    expect(meta).not.toHaveProperty("other");
    setSiteEnv({ dir: EMPTY_CONTENT_DIR });
    expect(todayRoute.generateMetadata().title).toEqual({ absolute: `${pageText("nav.today", "en")} · Unveiling Tracker` });
  });
});

describe("route /brief/[date]", () => {
  it("is static for exactly the loaded editions and refuses every other date", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(briefRoute.generateStaticParams()).toEqual(DATES.map((date) => ({ date })));
    expect(briefRoute.dynamicParams).toBe(false);
    await expect(BriefRoute(params({ date: "2026-09-01" }))).rejects.toThrow();
    await expect(BriefRoute(params({ date: "not-a-date" }))).rejects.toThrow();
    expect(await briefRoute.generateMetadata(params({ date: "2026-09-01" }))).toEqual({});
  });

  it("renders each loaded edition, the review's charts on the Monday only and the stale banner on the newest only", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    for (const date of DATES) {
      const $ = dom(await BriefRoute(params({ date })));
      expect(text($, "h1"), date).toBe(longDateText(date).en);
      expect($("[data-stub=StaleBanner]").length, date).toBe(date === NEWEST ? 1 : 0);
      expect($("[data-stub=MondayCharts]").length, date).toBe(date === "2026-10-12" ? 1 : 0);
    }
  });

  it("titles an edition by its long date and names its own share image and path, with no marker, language alternate or other tag", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const meta = await briefRoute.generateMetadata(params({ date: "2026-10-12" }));
    expect(meta.title).toEqual({ absolute: "Monday 12 October 2026 · Unveiling Tracker" });
    expect(meta.openGraph).toMatchObject({ url: "/brief/2026-10-12", type: "article", images: [{ url: "/og/brief/2026-10-12", width: 1200, height: 630 }] });
    expect(meta.description).toBe("An AI weather model forecasts ten days ahead.");
    expect(meta).not.toHaveProperty("alternates");
    expect(meta).not.toHaveProperty("other");
    expect(editionMetadata(weekdayProps("2026-10-16").brief, "/brief/2026-10-16").description).toBe(weekdayProps("2026-10-16").brief.lead[0]!.text.en);
    expect(editionMetadata(weekdayProps("2026-10-15").brief, "/x").description).toBeTruthy();
  });

  it("shows a correction of the edition's own text as a banner on that edition's page and on no other", async () => {
    const dir = copyContent();
    const file = `${dir}/corrections.json`;
    const fs = await import("node:fs");
    const stored = JSON.parse(fs.readFileSync(file, "utf8")) as { corrections: Correction[] };
    stored.corrections.push({
      ...clone(stored.corrections[0]!), id: "C-0003", date: "2026-10-16", finding_id: null, edition_date: "2026-10-13", path: "lead.0.text",
      type: "correction", trigger: "editor", report_id: null,
    });
    fs.writeFileSync(file, JSON.stringify(stored, null, 2));
    setSiteEnv({ dir });
    const loaded = loadContent(dir, { fresh: true, log: () => {} });
    expect(correctionsForEdition(loaded, "2026-10-13").map((c) => c.id)).toEqual(["C-0003"]);
    expect(attrs(dom(await BriefRoute(params({ date: "2026-10-13" }))), "#corrections [data-stub=CorrectionBanner]", "data-id")).toEqual(["C-0003"]);
    expect(dom(await BriefRoute(params({ date: "2026-10-14" })))("[data-stub=CorrectionBanner]")).toHaveLength(0);
  });
});

// ── The props the brief page relies on ────────────────────────────────────────────────────────────────

describe("briefPropsFor, as BriefView reads it", () => {
  it("resolves every finding the sample's editions name and gives the Monday its charts", () => {
    for (const date of DATES) {
      const props = propsOf(date);
      for (const id of findingIdsOf(props.brief)) expect(Object.hasOwn(props.findings, id), `${date} ${id}`).toBe(true);
    }
    expect(weekdayProps("2026-10-12").charts).not.toBeNull();
    expect(weekdayProps("2026-10-13").charts).toBeNull();
    expect(weekdayProps("2026-10-18").editionDates).toEqual([...DATES].reverse());
    expect(weekdayProps("2026-10-12").prevDate).toBeNull();
    expect(weekdayProps("2026-10-18").nextDate).toBe("2026-10-19");
    expect(propsOf(NEWEST).nextDate).toBeNull();
    expect(propsOf(NEWEST).prevDate).toBe("2026-11-03");
  });

  it("links the editions either side in the page's nav, with the older one on the left", () => {
    const $ = render(weekdayProps("2026-10-14"));
    const links = $("nav[aria-label='Other editions'] a");
    expect(links.map((_, e) => $(e).attr("href")).get()).toEqual(["/brief/2026-10-13", "/brief/2026-10-15"]);
    expect(flat($(links[0]).text())).toBe(`← ${pageText("brief.older", "en")}${longDateText("2026-10-13").en}`);
    expect(flat($(links[1]).text())).toBe(`${pageText("brief.newer", "en")} →${longDateText("2026-10-15").en}`);
    expect(render(weekdayProps("2026-10-12"))("nav a")).toHaveLength(1);
    expect(render(weekdayProps("2026-10-18"))("nav a")).toHaveLength(2);
    expect(render(propsOf(NEWEST))("nav a")).toHaveLength(1);
  });
});

// ── Fixes after the independent review ───────────────────────────────────────────────────────────

describe("a glossary term that the loader did not keep", () => {
  const HIDDEN = "pm-hidden-marker";
  /** A copy of the sample whose 2026-10-14 brief also lists a correction of the glossary term `pm-hidden-marker` (the term's own name is what a rule can hide). */
  function withTermCorrection(termName: string): string {
    const dir = copyContent();
    patchJson(dir, "glossary.json", (record) => {
      record.terms[4].id = HIDDEN;
      record.terms[4].en.term = termName;
    });
    patchJson(dir, "corrections.json", (record) => {
      record.corrections.push({
        id: "C-0003", date: "2026-10-14", finding_id: null, edition_date: null, term_id: HIDDEN, type: "clarification", path: "definition",
        before: { en: "Before.", zh: null }, after: { en: "After.", zh: null }, reason: { en: "A made-up reason.", zh: null }, source_url: null, trigger: "editor", report_id: null,
      });
    });
    patchJson(dir, "briefs/2026-10-14.json", (record) => {
      record.corrections.push({ id: "C-0003", finding_id: null, edition_date: null, term_id: HIDDEN, type: "clarification", reason: { en: "A made-up reason.", zh: null } });
    });
    return dir;
  }

  it("is never named and never linked: the correction that names it is left out, and the others stay", () => {
    const dir = withTermCorrection("Pm hidden marker");
    const kept = load(dir);
    const hidden = load(dir, { rules: [plant(["BLOCKED_HOST", "glossary.json: terms[4].en.term", "warning"])] });
    expect(kept.terms.map((x) => x.id)).toContain(HIDDEN);
    expect(hidden.terms.map((x) => x.id)).not.toContain(HIDDEN);
    expect(hidden.corrections.map((c) => c.id)).toContain("C-0003");
    // A term the loader kept is named and linked, as the control.
    const shown = dom(createElement(BriefView, briefPropsFor(kept, "2026-10-14")!));
    expect(shown("#corrections li a").map((_, e) => shown(e).attr("href")).get()).toContain(`/glossary#${HIDDEN}`);
    // ... by its name and never by its id: the text of the link is what `briefPropsFor()` puts in `termNames` (`termName()`).
    const termLink = shown(`#corrections li a[href='/glossary#${HIDDEN}']`);
    expect(termLink).toHaveLength(1);
    expect(flat(termLink.text())).toBe("Pm hidden marker");
    expect(shown("#corrections").text()).not.toContain(HIDDEN);
    expect(briefPropsFor(kept, "2026-10-14")!.termNames).toEqual({ [HIDDEN]: termName(kept.terms.find((x) => x.id === HIDDEN)!) });
    // One it did not keep is in no line, no link and no attribute of the page.
    const props = briefPropsFor(hidden, "2026-10-14")!;
    expect(props.corrections.map((c) => c.id)).toEqual(["C-0001", "C-0002"]);
    const page = html(createElement(BriefView, props));
    expect(page).not.toContain(HIDDEN);
    expect(page).not.toContain("C-0003");
    const $ = cheerio(page);
    expect($("#corrections li").map((_, e) => flat($(e).find("span").first().text())).get()).toEqual(["C-0001", "C-0002"]);
    expect($("a[href^='/glossary']")).toHaveLength(0);
  });

  it("is left out when it was the only correction the brief lists: no Corrections section at all", () => {
    const dir = withTermCorrection("Pm hidden marker");
    patchJson(dir, "briefs/2026-10-14.json", (record) => {
      record.corrections = record.corrections.filter((c: { id: string }) => c.id === "C-0003");
    });
    const hidden = load(dir, { rules: [plant(["BLOCKED_HOST", "glossary.json: terms[4].en.term", "warning"])] });
    const props = briefPropsFor(hidden, "2026-10-14")!;
    expect(props.corrections).toEqual([]);
    const $ = render(props);
    expect(sectionIds($)).not.toContain("corrections");
    expect(html(createElement(BriefView, props))).not.toContain(HIDDEN);
  });

  it("is left out by the route too, whose loader reads the real rules: the page prints neither its id nor its name", async () => {
    const dir = withTermCorrection(`Pm hidden marker ${BLOCKED_URL}`);
    const loaded = loadContent(dir, { fresh: true, log: () => {} });
    expect(loaded.terms.map((x) => x.id)).not.toContain(HIDDEN);
    expect(loaded.hiddenTerms).toHaveLength(1);
    setSiteEnv({ dir });
    // The route's own loader skips the term and warns with the default log, which would print those lines.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const page = html(await BriefRoute(params({ date: "2026-10-14" })));
      expect(page.toLowerCase()).not.toMatch(/pm-hidden|pm hidden/);
      expect(page).toContain("C-0001");
    } finally {
      warn.mockRestore();
    }
  });
});

describe("a name or a title with nothing in it", () => {
  it("does not fail the page: the Argued-by part and the link's own name are left out, not thrown on", () => {
    const base = sink();
    const brief = clone(base.brief) as WeekdayBrief;
    brief.ideas[0]!.who = " \n\t ";
    const findings = clone(base.findings) as BriefViewProps["findings"];
    for (const id of ["earth-2026-0141", "phys-2026-0134", "bio-2026-0143"]) findings[id]!.finding.title = l("   ");
    const build = (): CheerioAPI => render({ ...base, brief, findings });
    expect(build).not.toThrow();
    const $ = build();
    const meta = flat($("#ideas li").eq(0).find("p").eq(1).text());
    expect(meta).not.toContain("Argued by");
    expect(meta).toMatch(/^SAMPLE: .* · Cell\[1\]$/);
    expect(flat($("#ideas li").eq(1).find("p").eq(1).text())).toContain("Argued by Grace Hopper");
    expect($("#lead a").first().attr("aria-label")).toBe(readTitle("earth-2026-0141").en);
    expect($("#deep-dive .card h3 a").attr("href")).toBe("/findings/bio-2026-0143");
  });

  it("names a link by the finding's id when its title has only white space, and by the title otherwise", () => {
    for (const title of ["", "  ", "\n\t"]) {
      const $ = dom(createElement(ReadLink, { id: "math-2026-0140", title, onPage: false, lang: "en" }));
      expect($("a").attr("aria-label")).toBe("Read: math-2026-0140");
      expect($("a").attr("href")).toBe("/findings/math-2026-0140");
    }
    expect(dom(createElement(ReadLink, { id: "math-2026-0140", title: "A title", onPage: true, lang: "en" }))("a").attr("aria-label")).toBe("Read: A title");
  });

  it("leaves the name out of an idea's line and still prints its source, on the component itself", () => {
    const base = sink();
    const sourcesById = Object.fromEntries(base.brief.sources.map((x) => [x.id, x]));
    const ideas = [{ text: l("Idea."), who: "  ", source_id: "b1" }, { text: l("Idea two."), who: "", source_id: "nope" }];
    const $ = dom(createElement(IdeasAndDebate, { ideas, sourcesById, index: sourceIndex(base.brief.sources), disclosure: [], lang: "en" }));
    expect($("li")).toHaveLength(2);
    expect(flat($("li").eq(0).find("p").eq(1).text())).toMatch(/^SAMPLE: .* · Cell\[1\]$/);
    expect(flat($("li").eq(1).find("p").eq(1).text())).toBe("");
  });
});

describe("a text that a removed correction took out (SPEC §4.10)", () => {
  const OLD = (id: string) => t(ALL_FINDINGS[id]!.finding.title, "en");
  /** The finding with the paths a `removed` correction names, its stored text still in place (a copy the loader read before the rewrite landed). */
  const removed = (id: string, ...paths: string[]) => ({ ...clone(ALL_FINDINGS[id]!), removedPaths: paths });

  function stale(): { props: BriefViewProps; at: number; phys: number } {
    const base = sink();
    const bio = removed("bio-2026-0143", "title", "ai.systems.0.maker");
    const at = indexOfChange(bio.finding.rung_history, { to: "confirmed", date: "2026-10-15" });
    bio.removedPaths.push(`rung_history.${at}.note`);
    const phys = removed("phys-2026-0134", "title");
    const physAt = indexOfChange(phys.finding.rung_history, { to: "retracted", date: "2026-10-08" });
    phys.removedPaths.push(`rung_history.${physAt}.note`);
    const math = removed("math-2026-0140", "title");
    const findings = { ...base.findings, "bio-2026-0143": bio, "phys-2026-0134": phys, "math-2026-0140": math };
    return { props: { ...base, findings }, at, phys: physAt };
  }

  it("prints REMOVED_TEXT in place of a title in the cards, the link lists, Climbed or fell, the Corrections list and the Lead's link names", () => {
    const { props } = stale();
    const $ = render(props);
    const page = $.html();
    for (const id of ["bio-2026-0143", "phys-2026-0134", "math-2026-0140"]) expect(page, id).not.toContain(OLD(id));
    expect(flat($("#deep-dive .card h3").text())).toBe(REMOVED_TEXT.en);
    expect(flat($("#review .card h4").text())).toBe(REMOVED_TEXT.en);
    expect($("#climbed-or-fell li a").map((_, e) => flat($(e).text())).get()).toEqual([REMOVED_TEXT.en, REMOVED_TEXT.en]);
    expect($("#review ul li a[href='/findings/phys-2026-0134']").map((_, e) => flat($(e).text())).get()).toEqual([REMOVED_TEXT.en, REMOVED_TEXT.en]);
    expect(flat($("#corrections li").first().text())).toContain(`C-0001 · Clarified · ${REMOVED_TEXT.en}`);
    expect($("#lead a[href='/findings/math-2026-0140']").attr("aria-label")).toBe(`Read: ${REMOVED_TEXT.en}`);
  });

  it("prints REMOVED_TEXT in place of a rung note, and no maker after the AI chip of a finding whose maker was removed", () => {
    const { props } = stale();
    const $ = render(props);
    const rows = $("#climbed-or-fell li");
    expect(flat($(rows[0]).text())).toContain(REMOVED_TEXT.en);
    expect(flat($(rows[0]).text())).not.toContain("second lab");
    expect(flat($(rows[1]).text())).not.toContain("Sample Physics Letters");
    expect($("#deep-dive .card [data-stub=AiChip]").attr("data-maker")).toBe("");
    expect($("#review .card [data-stub=AiChip]").attr("data-maker")).toBe("");
    // The control: the same finding without its removed paths names its maker and its note.
    const plain = render(sink());
    expect(plain("#deep-dive .card [data-stub=AiChip]").attr("data-maker")).toBe("Halden Research");
    expect(flat(plain("#climbed-or-fell li").first().text())).toContain("second lab");
  });

  it("reads a path that is not removed as before, and a title through findingTitle()", () => {
    const view = removed("bio-2026-0143", "explainer.found");
    expect(findingTitle(view, "en")).toBe(OLD("bio-2026-0143"));
    expect(findingTitle(removed("bio-2026-0143", "title"), "en")).toBe(REMOVED_TEXT.en);
    expect(findingTitle(removed("bio-2026-0143", "title"), "zh")).toBe(REMOVED_TEXT.zh);
    const $ = dom(createElement(FindingLinkList, { ids: ["bio-2026-0143"], findings: { "bio-2026-0143": removed("bio-2026-0143", "title") }, lang: "en" }));
    expect(flat($("li a").text())).toBe(REMOVED_TEXT.en);
  });
});

describe("hostile text in every model string", () => {
  const token = (label: string) => `hxxps://${label}[.]example`;
  const words = (label: string) => `Words ${label} ${token(label)} end.`;
  const m = (label: string) => l(words(label));
  const original = (id: string, to: string, date: string) => indexOfChange(ALL_FINDINGS[id]!.finding.rung_history, { to: to as never, date });
  const bioNote = original("bio-2026-0143", "confirmed", "2026-10-15");
  const physNote = original("phys-2026-0134", "retracted", "2026-10-08");

  /** Every place the sink draws a model string as text, by the label that the hostile copy of the string carries. */
  const PRINTED = [
    "lead", "notice", "pace", "ideaText0", "ideaText1", "ideaWho0", "ideaWho1", "also0", "also1",
    ...[0, 1, 2, 3, 4].flatMap((i) => [`sourceTitle${i}`, `sourcePublisher${i}`]),
    "dive", "picture", "remarkable", "against",
    ...["bio-2026-0143", "phys-2026-0134", "math-2026-0131", "chem-2026-0150", "soc-2026-0144", "soc-2026-0145", "math-2026-0140"].map((id) => `title-${id}`),
    `note-bio-2026-0143-${bioNote}`, `note-phys-2026-0134-${physNote}`, "reason-C-0001", "reason-C-0003", "reason-C-0004", "reason-C-0006",
  ];

  function hostile(): BriefViewProps {
    const base = sink();
    const brief = clone(base.brief) as WeekdayBrief;
    brief.lead[0]!.text = m("lead");
    brief.status_note = m("notice");
    brief.pace.sentence = m("pace");
    brief.ideas.forEach((idea, i) => { idea.text = m(`ideaText${i}`); idea.who = words(`ideaWho${i}`); });
    brief.also.forEach((line, i) => { line.title = m(`also${i}`); });
    brief.sources.forEach((source, i) => { source.title = words(`sourceTitle${i}`); source.publisher = words(`sourcePublisher${i}`); });
    brief.deep_dive!.text = m("dive");
    brief.review!.big_picture = m("picture");
    brief.review!.remarkable!.note = m("remarkable");
    brief.review!.strongest_against.text = m("against");
    const findings = clone(base.findings) as BriefViewProps["findings"];
    for (const [id, view] of Object.entries(findings)) {
      view.finding.title = m(`title-${id}`);
      for (const [i, entry] of view.finding.rung_history.entries()) if (entry.note !== null) entry.note = m(`note-${id}-${i}`);
    }
    const corrections = base.corrections.map((c) => ({ ...c, reason: m(`reason-${c.id}`) }));
    // Not the newest edition, so that the edition's own Pace sentence is on the page.
    return { ...base, brief, findings, corrections, isLatest: false, stale: null };
  }

  it("reaches the page as text, and a defanged address as <code>, at every place: none of it is outside a <code> element and none is a link", () => {
    const $ = render(hostile());
    const inCode = $("code").map((_, e) => $(e).text()).get();
    expect(new Set(PRINTED).size).toBe(PRINTED.length);
    for (const label of PRINTED) expect(inCode, label).toContain(token(label));
    const outside = cheerio($.html());
    outside("code").remove();
    // Attributes can hold a link's name; only what a reader sees as text is checked here.
    expect(outside.text()).not.toMatch(/hxxps|\[\.\]/);
    expect($("a[href^='hxxp']")).toHaveLength(0);
  });
});

describe("a date on the page", () => {
  it("is written in the language of the page, in a source's line and in a rung change's row", () => {
    const source = clone(sink().brief.sources[0]!);
    expect(source.published_at).not.toBeNull();
    expect(dom(createElement(BriefSourceLine, { source, lang: "en" }))("time").text()).toBe("7 Oct 2026");
    expect(dom(createElement(BriefSourceLine, { source, lang: "zh" }))("time").text()).toBe("2026 年 10 月 7 日");
    const changes = [{ finding_id: "bio-2026-0143", from: "checked" as const, to: "confirmed" as const, date: "2026-10-15", by: "agent" as const }];
    const row = (lang: "en" | "zh") => dom(createElement(ClimbedOrFell, { changes, findings: ALL_FINDINGS, lang }))("li time").text();
    expect(row("en")).toBe("15 Oct 2026");
    expect(row("zh")).toBe("2026 年 10 月 15 日");
  });
});

describe("the lines that hold a link", () => {
  /** The line height in px of the block that holds `a`, from the classes of the block and the blocks around it: body text is 15px at 1.6, `.prose-serif` 17px at 1.55. */
  function lineBox($: CheerioAPI, a: ReturnType<CheerioAPI>): number {
    let size: number | null = null;
    let line: { px: number } | { factor: number } | null = null;
    for (let el = a.parent().closest("p, li, h1, h2, h3, h4, h5, h6, summary, div"); el.length > 0; el = el.parent().closest("p, li, h1, h2, h3, h4, h5, h6, summary, div, ol, ul, details, section, article")) {
      const classes = el.attr("class") ?? "";
      const px = /(?:^|\s)text-\[(\d+(?:\.\d+)?)px\]/.exec(classes);
      if (size === null && px !== null) size = Number(px[1]);
      else if (size === null && /(?:^|\s)prose-serif(?:\s|$)/.test(classes)) size = 17;
      const fixed = /(?:^|\s)leading-\[(\d+(?:\.\d+)?)px\]/.exec(classes);
      const factor = /(?:^|\s)leading-\[(\d*\.\d+|\d+)\]/.exec(classes);
      if (line === null && fixed !== null) line = { px: Number(fixed[1]) };
      else if (line === null && factor !== null) line = { factor: Number(factor[1]) };
      else if (line === null && /(?:^|\s)prose-serif(?:\s|$)/.test(classes)) line = { factor: 1.55 };
      if (size !== null && line !== null) break;
    }
    const lineSize = size ?? 15;
    return line === null ? 1.6 * lineSize : "px" in line ? line.px : line.factor * lineSize;
  }

  it("are at least 24px tall at 375px: the block's own size and leading, body text at 15px x 1.6 (a tap target is 44px)", () => {
    const pages = [render(sink()), ...DATES.map((d) => render(propsOf(d)))];
    let checked = 0;
    for (const $ of pages) {
      $("a").each((_, node) => {
        const a = $(node);
        if (/(?:^|\s)tap(?:\s|$)/.test(a.attr("class") ?? "")) return;
        checked += 1;
        expect(lineBox($, a), `${a.attr("href")} in ${a.parent().attr("class")}`).toBeGreaterThanOrEqual(24);
      });
    }
    expect(checked).toBeGreaterThan(40);
  });

  it("measures the helper itself: a 13px line at 1.6 is too short, a 24px line and 17px prose are enough", () => {
    const $ = cheerio(`<p class="text-[13px] leading-[1.6]"><a href="/x">x</a></p><p class="text-[13px] leading-[24px]"><a href="/x">x</a></p><p class="prose-serif"><a href="/x">x</a></p><ol class="text-[14px] leading-[24px]"><li><a href="/x">x</a></li></ol><p><a href="/x">x</a></p>`);
    expect($("a").map((_, e) => lineBox($, $(e))).get().map((n) => Math.round(n * 100) / 100)).toEqual([20.8, 24, 26.35, 24, 24]);
  });
});

describe("an id that names a property every object has", () => {
  const PROTO = ["constructor", "toString", "valueOf", "hasOwnProperty"] as const;

  it("is an id the page does not know, wherever the brief names one: no link, no section, no throw", () => {
    const base = sink();
    const brief = clone(base.brief) as WeekdayBrief;
    brief.lead[0]!.finding_ids = [PROTO[0], PROTO[1]];
    brief.story = { finding_id: PROTO[0], new: false, update: null };
    brief.items = [{ finding_id: PROTO[2], new: true, update: null }];
    brief.rung_changes = [{ finding_id: PROTO[3], from: "claimed", to: "preprint", date: "2026-10-09", by: "agent" }];
    brief.ideas[0]!.source_id = PROTO[0];
    brief.also[0]!.source_id = PROTO[1];
    brief.deep_dive!.source_ids = [PROTO[0], PROTO[1]];
    brief.review!.remarkable = { finding_id: PROTO[0], note: l("A note.") };
    brief.review!.fell = [PROTO[0]];
    brief.review!.setbacks = [PROTO[1]];
    brief.review!.strongest_against = { text: l("Against."), finding_ids: [PROTO[2], PROTO[3]], source_ids: [PROTO[0], PROTO[1]] };
    const corrections = [...base.corrections, correctionOf("C-0009", { finding_id: PROTO[0] })];
    const build = (): CheerioAPI => render({ ...base, brief, corrections });
    expect(build).not.toThrow();
    const $ = build();
    expect(sectionIds($)).toEqual(["lead", "ideas", "also", "deep-dive", "review", "corrections", "sources"]);
    expect($("a[href*='constructor'], a[href*='toString'], a[href*='valueOf'], a[href*='hasOwnProperty']")).toHaveLength(0);
    expect($("#lead a")).toHaveLength(0);
    expect($("#ideas li:first-child a, #also li:first-child a, #deep-dive a[href^='#src-'], #strongest-against a[aria-label]")).toHaveLength(0);
    expect($("#deep-dive .kicker")).toHaveLength(0);
    expect($("#strongest-against li")).toHaveLength(0);
    expect($("#strongest-against").children().map((_, e) => e.tagName).get()).toEqual(["h3", "p"]);
    expect($("#review .card")).toHaveLength(0);
    const parts = $("#review h3").map((_, e) => flat($(e).text())).get();
    expect(parts).not.toContain(pageText("review.remarkable", "en"));
    expect(parts).not.toContain(pageText("review.fell", "en"));
    expect($("#corrections li").map((_, e) => flat($(e).find("span").first().text())).get()).not.toContain("C-0009");
  });
});

describe("branches of the sections", () => {
  it("gives a list of findings, and Climbed or fell, no row for an id that names a property every object has, whatever the caller passes", () => {
    expect(html(createElement(FindingLinkList, { ids: ["constructor", "toString"], findings: ALL_FINDINGS, lang: "en" }))).toBe("");
    const changes = [{ finding_id: "constructor", from: "claimed" as const, to: "preprint" as const, date: "2026-10-09", by: "agent" as const }];
    expect(dom(createElement(ClimbedOrFell, { changes, findings: ALL_FINDINGS, lang: "en" }))("li")).toHaveLength(0);
  });

  it("picks the rung entry of a change by its rung and date, then the newest entry of the rung, and writes no note for a change the history lacks", () => {
    const entry = (rung: "checked" | "confirmed", date: string) => ({ rung, date, recorded: date, by: "agent" as const, note: null, source_ids: [] });
    const history = [entry("checked", "2026-10-01"), entry("confirmed", "2026-10-02"), entry("checked", "2026-10-05")] as unknown as Parameters<typeof indexOfChange>[0];
    expect(indexOfChange(history, { to: "checked", date: "2026-10-01" })).toBe(0);
    expect(indexOfChange(history, { to: "checked", date: "2026-10-05" })).toBe(2);
    expect(indexOfChange(history, { to: "checked", date: "2026-10-03" })).toBe(2);
    expect(indexOfChange(history, { to: "confirmed", date: "2026-10-09" })).toBe(1);
    expect(indexOfChange(history, { to: "applied", date: "2026-10-05" })).toBe(-1);
    const changes = [{ finding_id: "bio-2026-0143", from: "confirmed" as const, to: "applied" as const, date: "2026-10-20", by: "agent" as const }];
    const $ = dom(createElement(ClimbedOrFell, { changes, findings: ALL_FINDINGS, lang: "en" }));
    expect($("li")).toHaveLength(1);
    expect($("li p")).toHaveLength(1);
    expect(flat($("li").text())).toContain("Confirmed → Applied");
  });

  it("draws only a fall in the fell colour in a list of findings, whatever list it is", () => {
    const $ = render(sink());
    const rows = $("#strongest-against li").filter((_, e) => $(e).find("a[href^='/findings']").length > 0);
    expect(rows).toHaveLength(5);
    expect(rows.filter((_, e) => $(e).find(".text-fell").length > 0).map((_, e) => $(e).find("a").attr("href")).get())
      .toEqual(["/findings/phys-2026-0134", "/findings/math-2026-0131"]);
    expect($(rows[0]).find("span").attr("class")).toContain("text-muted");
  });

  it("shows each source of the strongest evidence once, and leaves out a block with nothing in it", () => {
    const base = sink();
    const brief = clone(base.brief) as WeekdayBrief;
    brief.review!.strongest_against.source_ids = ["b2", "b2", "b3", "b2"];
    expect(render({ ...base, brief })("#strongest-against li a[rel]").map((_, e) => e.attribs["href"]).get())
      .toEqual(["https://clinicaltrials.gov/study/NCT09999001", "https://www.coldwater-sample.edu/news/ut-sample-new-antibiotic"]);
    const monday = render(weekdayProps("2026-10-12"));
    expect(monday("#strongest-against").children().map((_, e) => e.tagName).get()).toEqual(["h3", "p"]);
  });

  it("puts a space between the Lead's sentences, after the links of the one before", () => {
    const $ = render(sink());
    expect($("#lead p").text()).toMatch(/→ Second sentence cites nothing\.$/);
    expect($("#lead p").text()).toContain("inside.↓");
  });

  it("names no source for a deep dive that rests on none the brief has", () => {
    const base = sink();
    const brief = clone(base.brief) as WeekdayBrief;
    brief.deep_dive!.source_ids = ["b9", "b8"];
    expect(render({ ...base, brief })("#deep-dive .kicker")).toHaveLength(0);
    expect(render(sink())("#deep-dive .kicker")).toHaveLength(1);
  });

  it("leaves Climbed or fell out when every change names a finding the loader did not keep, and writes no note for a rung entry with none", () => {
    const base = sink();
    const brief = clone(base.brief) as WeekdayBrief;
    brief.rung_changes = [{ finding_id: "gone-2026-0003", from: "claimed", to: "preprint", date: "2026-10-09", by: "script" }];
    expect(sectionIds(render({ ...base, brief }))).not.toContain("climbed-or-fell");
    const changes = [{ finding_id: "bio-2026-0143", from: "claimed" as const, to: "checked" as const, date: "2026-10-07", by: "agent" as const }];
    const $ = dom(createElement(ClimbedOrFell, { changes, findings: ALL_FINDINGS, lang: "en" }));
    expect($("li")).toHaveLength(1);
    expect($("li p")).toHaveLength(1);
    expect(flat($("li").text())).toContain("Claimed → Checked");
  });

  it("writes a source with no date as its line without one", () => {
    const source = { ...clone(sink().brief.sources[0]!), published_at: null };
    const $ = dom(createElement(BriefSourceLine, { source, lang: "en" }));
    expect($("time")).toHaveLength(0);
    expect(flat($.text())).toMatch(/ · Cell · Paper$/);
  });

  it("has no list in the Corrections section when the edition has a banner and the brief lists no line, and sets the disclosure line in italics", () => {
    const base = weekdayProps("2026-10-12");
    const $ = render({ ...base, editionCorrections: [correctionOf("C-0007", { edition_date: "2026-10-12" })] });
    expect($("#corrections [data-stub=CorrectionBanner]")).toHaveLength(1);
    expect($("#corrections ol, #corrections ul")).toHaveLength(0);
    const disclosed = render(sink());
    expect(disclosed("p").filter((_, e) => flat(disclosed(e).text()) === DISCLOSURE.en).first().attr("class")).toContain("italic");
  });

  it("prints the disclosure line with the finding components' own Disclosure (one element for both pages), 8 px under its section, and has no second helper for it", () => {
    const disclosed = render(sink());
    const lines = disclosed("p").filter((_, e) => flat(disclosed(e).text()) === DISCLOSURE.en);
    expect(lines.length).toBeGreaterThan(0);
    const expected = html(createElement(Disclosure, { lang: "en", className: "mt-2" }));
    lines.each((_, e) => expect(disclosed.html(e)).toBe(expected));
    expect(expected).toContain('class="mt-2 text-[13px] italic leading-[1.5] text-muted"');
    // The finding page's line is the same element with the margin it had before: 12 px.
    expect(html(createElement(Disclosure, { lang: "en" }))).toBe(expected.replace('class="mt-2 ', 'class="mt-3 '));
    expect(fs.readFileSync(new URL("../components/brief/brief-parts.tsx", import.meta.url), "utf8")).not.toMatch(/DisclosureLine|DISCLOSURE\[/);
  });
});

describe("briefPropsFor", () => {
  it("supplies the edition's own corrections and the hidden-term filter itself, so what a route spreads into BriefView is what BriefView takes (tsc runs over the tests)", () => {
    const props: BriefViewProps = briefPropsFor(content, "2026-10-18")!;
    expect(props.editionCorrections).toEqual([]);
    expect(weekdayProps("2026-10-18")).toEqual(props);
  });

  it("gives each edition the loaded corrections of its own date, in the file's order, and the brief's listed corrections in the brief's order", () => {
    for (const date of DATES) {
      const props = briefPropsFor(content, date)!;
      expect(props.editionCorrections.map((c) => c.id), date).toEqual(correctionsForEdition(content, date).map((c) => c.id));
      expect(props.corrections.map((c) => c.id), date).toEqual(
        briefByDate(content, date)!.corrections.map((c) => c.id).filter((id) => content.corrections.some((c) => c.id === id)),
      );
    }
    expect(briefPropsFor(content, "2026-09-01")).toBeNull();
    expect(briefPropsFor(content, "not-a-date")).toBeNull();
  });
});

describe("the page with the real finding and chart components", () => {
  beforeEach(() => { real.on = true; });
  const whole = (): BriefViewProps => ({ ...sink(), charts: weekdayProps("2026-10-12").charts });
  const levels = ($: CheerioAPI): number[] => $("h1, h2, h3, h4, h5, h6").map((_, e) => Number(e.tagName.slice(1))).get();

  it("renders them: the stubs are off", () => {
    const $ = render(whole());
    expect($("[data-stub]").filter((_, e) => $(e).attr("data-stub") !== "StaleBanner")).toHaveLength(0);
    expect($("article#earth-2026-0141, article#hum-2026-0152, article#phys-2026-0147")).toHaveLength(3);
    expect($(".night")).toHaveLength(1);
  });

  it("has one h1, and no heading that skips a level, on the whole page and on every sample edition", () => {
    for (const [name, $] of [["sink", render(whole())], ...DATES.map((d) => [d, render(propsOf(d))] as const)] as const) {
      const all = levels($);
      expect(all.filter((n) => n === 1), name).toHaveLength(1);
      expect(all[0], name).toBe(1);
      all.forEach((n, i) => { if (i > 0) expect(n, `${name}: heading ${i} of ${all.join("")}`).toBeLessThanOrEqual(all[i - 1]! + 1); });
    }
  });

  it("gives no id twice, and every link inside the page lands on an id that is there", () => {
    for (const [name, $] of [["sink", render(whole())], ...DATES.map((d) => [d, render(propsOf(d))] as const)] as const) {
      const ids = $("[id]").map((_, e) => $(e).attr("id")!).get();
      expect(new Set(ids).size, `${name}: ${ids.filter((id, i) => ids.indexOf(id) !== i).join(",")}`).toBe(ids.length);
      const targets = new Set(ids);
      for (const href of attrs($, "a[href^='#']", "href")) expect(targets.has(href.slice(1)), `${name} ${href}`).toBe(true);
    }
  });

  it("lands the Lead's down arrows on the finding's own article, and the story's link on its own", () => {
    const $ = render(whole());
    const arrows = $("#lead a").filter((_, e) => $(e).text() === "↓").map((_, e) => $(e).attr("href")!.slice(1)).get();
    expect(arrows).toEqual(["earth-2026-0141", "hum-2026-0152"]);
    for (const id of arrows) expect($(`[id='${id}']`).get(0)?.tagName, id).toBe("article");
    expect($("#story [id='earth-2026-0141']")).toHaveLength(1);
    expect($("#more [id='hum-2026-0152']")).toHaveLength(1);
  });

  it("shows the real chips and the real banner of the edition's correction", () => {
    const $ = render(whole());
    expect($("#corrections [role=note]").first().attr("id")).toBe("C-0005");
    expect($("#deep-dive .card").text()).toMatch(/BIO/);
    expect($("#deep-dive .card [aria-label^='Verification']").length).toBeGreaterThan(0);
  });
});

// ── Day files (SPEC §12.5 "Day files on /brief/[date] and in the Archive") ───────────────────────────

describe("day files", () => {
  const day = (date: string): BriefViewProps & { brief: DayFile } => {
    const props = propsOf(date);
    if (!isDayFile(props.brief)) throw new Error(`${date} is not a day file`);
    return props as BriefViewProps & { brief: DayFile };
  };
  const DAY_DATES = DATES.filter((d) => d >= R2_IDS.firstDayFile);

  it("the sample holds the day files of 2026-10-19 on, and the seven weekday briefs before them", () => {
    expect(DAY_DATES).toEqual([...R2_IDS.dayFileDates]);
    expect(DATES.filter((d) => d < R2_IDS.firstDayFile)).toHaveLength(7);
  });

  it("is a masthead with the day dateline, the long date as the one h1, the time line and the note, and no Lead, no END_LINE and no Pace sentence", () => {
    for (const date of DAY_DATES) {
      const props = day(date);
      const $ = render(props);
      expect(text($, "h1"), date).toBe(longDateText(date).en);
      expect(flat($("h1").prev().text()), date).toContain(FORMAT_INFO.day.en);
      expect(text($, "h1 + p"), date).toBe(`${editionLabel(props.brief.edition, !props.brief.languages.zh).en} · ${editionTime(props.brief.published_at, props.brief.late).en}`);
      expect($("#lead"), date).toHaveLength(0);
      expect($("p").filter((_, e) => flat($(e).text()) === END_LINE.en), date).toHaveLength(0);
      expect(text($, "article"), date).toContain(props.brief.note!.en);
      expect(text($, "article"), date).not.toContain(weekdayProps("2026-10-18").brief.pace.sentence.en);
    }
  });

  it("holds its sections in the order breaking, filed, climbed-or-fell, corrections, sources, and leaves out a section with nothing in it", () => {
    for (const date of DAY_DATES) {
      const props = day(date);
      const ids = dayIds(render(props));
      expect([...ids].sort((a, b) => DAY_SECTION_IDS.indexOf(a as never) - DAY_SECTION_IDS.indexOf(b as never)), date).toEqual(ids);
      expect(ids.includes("breaking"), date).toBe(props.brief.breaking !== null);
      expect(ids.includes("filed"), date).toBe(props.brief.items.some((i) => i.finding_id !== props.brief.breaking));
      expect(ids.includes("climbed-or-fell"), date).toBe(props.brief.rung_changes.length > 0);
      expect(ids.includes("sources"), date).toBe(props.brief.sources.length > 0);
    }
  });

  it("draws the Breaking finding as a story under #breaking and not again under #filed", () => {
    const props = day(R2_IDS.breakingDate);
    const $ = render(props);
    expect(props.brief.breaking).toBe(R2_IDS.breaking);
    expect(text($, "#breaking h2")).toBe(pageText("front.breaking", "en"));
    expect($("#breaking [data-stub=FindingBlock]").map((_, e) => `${$(e).attr("data-id")}:${$(e).attr("data-depth")}`).get()).toEqual([`${R2_IDS.breaking}:story`]);
    expect($("#filed")).toHaveLength(0);
  });

  it("draws a filed finding as an item, and a returning one with its update", () => {
    const $ = render(day("2026-11-03"));
    expect(text($, "#filed h2")).toBe(pageText("brief.filed", "en"));
    expect($("#filed [data-stub=FindingBlock]").map((_, e) => `${$(e).attr("data-id")}:${$(e).attr("data-depth")}:${$(e).attr("data-update") ? "update" : ""}`).get())
      .toEqual([`${R2_IDS.rungChangeOpenWeek}:item:update`, `${R2_IDS.nonAiLandmark}:item:`]);
  });

  it("names a climb with its route in the arrow form, and a fall in words", () => {
    const climb = render(day("2026-10-29"));
    expect(text(climb, "#climbed-or-fell")).toContain(`${RUNG_INFO.preprint.en} → ${rungBadge("checked", "curator", "en")}`);
    const fall = render(day("2026-10-30"));
    expect(text(fall, "#climbed-or-fell")).toContain(`${RUNG_INFO.checked.en} → ${RUNG_INFO.disputed.en}`);
    const confirmed = render(day("2026-11-03"));
    expect(text(confirmed, "#climbed-or-fell")).toContain(`${RUNG_INFO.checked.en} → ${rungBadge("confirmed", "independent_paper", "en")}`);
  });

  it("draws a Breaking finding's fall above its block and not again in the list of moves", () => {
    const props = clone(day("2026-10-30"));
    props.brief.breaking = R2_IDS.fell;
    const $ = render(props);
    expect($("#breaking #climbed-or-fell, #breaking ul")).toHaveLength(1);
    expect(text($, "#breaking")).toContain(`${RUNG_INFO.checked.en} → ${RUNG_INFO.disputed.en}`);
    expect($("#climbed-or-fell")).toHaveLength(0);
  });

  it("lists the corrections of the day, an issue's correction linking to the issue", () => {
    const $ = render(day(R2_IDS.correction.date));
    expect(text($, "#corrections h2")).toBe(pageText("brief.corrections", "en"));
    expect(attrs($, "#corrections li a", "href")).toContain(`/issues/${R2_IDS.correction.issue}`);
  });

  it("holds the day's sources in a closed details, and is left with no sources section when it has none", () => {
    const $ = render(day("2026-10-29"));
    expect($("details#sources")).toHaveLength(1);
    expect($("details#sources").attr("open")).toBeUndefined();
    expect(render(day("2026-10-24"))("details#sources")).toHaveLength(0);
  });

  it("links the editions either side across briefs and day files", () => {
    const $ = render(day(R2_IDS.firstDayFile));
    expect(attrs($, "nav[aria-label='Other editions'] a", "href")).toEqual(["/brief/2026-10-18", "/brief/2026-10-20"]);
  });

  it("shows no Chinese text on an English page and keeps one h1 and no skipped heading level, with the real components", () => {
    real.on = true;
    for (const date of DAY_DATES) {
      const $ = render(day(date));
      const levels = $("h1, h2, h3, h4, h5, h6").map((_, e) => Number(e.tagName.slice(1))).get();
      expect(levels.filter((n) => n === 1), date).toHaveLength(1);
      levels.forEach((n, i) => { if (i > 0) expect(n, `${date}: ${levels.join("")}`).toBeLessThanOrEqual(levels[i - 1]! + 1); });
      expect(html(createElement(BriefView, day(date))), date).not.toMatch(/\p{Script=Han}/u);
      const ids = $("[id]").map((_, e) => $(e).attr("id")!).get();
      expect(new Set(ids).size, date).toBe(ids.length);
    }
  });

  it("is rendered by the route for each day file, with the stale banner on the newest only and no charts", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    for (const date of DAY_DATES) {
      const $ = dom(await BriefRoute(params({ date })));
      expect($("[data-stub=MondayCharts]"), date).toHaveLength(0);
      expect($("[data-stub=StaleBanner]").length, date).toBe(date === NEWEST ? 1 : 0);
    }
  });

  it("titles a day file by its date and describes it by its Breaking finding, else its first filed finding, else its note", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const first = (id: string) => findingMetaText({ finding: filedFindingById(content, id)!, removedPaths: [] }).first;
    const breaking = await briefRoute.generateMetadata(params({ date: R2_IDS.breakingDate }));
    expect(breaking.title).toEqual({ absolute: `${longDateText(R2_IDS.breakingDate).en} · Unveiling Tracker` });
    expect(first(R2_IDS.breaking)).toBeTruthy();
    expect(first(R2_IDS.breaking)!.startsWith(breaking.description!.replace(/…$/, ""))).toBe(true);
    // The page's description is the lead finding's first sentence (the item that comes first), cut as `pageMetadata()` cuts it.
    const filed = (await briefRoute.generateMetadata(params({ date: "2026-11-03" }))).description!;
    expect(first(R2_IDS.rungChangeOpenWeek)!.startsWith(filed.replace(/…$/, ""))).toBe(true);
    expect(filed.length).toBeGreaterThan(40);
    expect((await briefRoute.generateMetadata(params({ date: "2026-10-24" }))).description).toBe(day("2026-10-24").brief.note!.en);
  });
});

describe("the Archive's title column for a day file", () => {
  it("is the Breaking finding's title, else the first filed finding's, else the note, and null on a data-only day file", () => {
    const rows = new Map(archiveRows(content, "en").map((r) => [r.date, r]));
    const finding = (id: string) => content.findings.find((f) => f.id === id)!;
    expect(rows.get(R2_IDS.breakingDate)!.story).toEqual(finding(R2_IDS.breaking).title);
    expect(rows.get("2026-11-03")!.story).toEqual(finding(R2_IDS.rungChangeOpenWeek).title);
    expect(rows.get("2026-10-24")!.story).toEqual((propsOf("2026-10-24").brief as DayFile).note);
    expect(archiveRows(content, "en").map((r) => r.date)).toEqual([...DATES].reverse());
    const { dir } = copyDataOnlyDayFile();
    const only = loadContent(dir, { fresh: true, log: () => {} });
    expect(archiveRows(only, "en")[0]!.story).toBeNull();
  });
});

// ── The source files ─────────────────────────────────────────────────────────────────────────────

describe("the brief's source files", () => {
  const files = [
    ...sourceFiles("components/brief", /\.tsx?$/).filter(([f]) => !f.endsWith("/props.ts")),
    ...sourceFiles("app/(en)/brief", /\.tsx?$/), ...sourceFiles("components/pages", /^edition-meta\.ts$/),
    [ "app/(en)/page.tsx", sourceFiles("app/(en)", /^page\.tsx$/)[0]![1] ] as [string, string],
  ];

  it("are no stubs, hold no client component and use no raw colour, no dangerouslySetInnerHTML and no model name", () => {
    expect(files.length).toBeGreaterThanOrEqual(14);
    for (const [file, source] of files) {
      expect(source, file).not.toMatch(/\bTodo\b|use client|dangerouslySetInnerHTML/);
      expect(source, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:bg|text|border)-(?:red|green|blue|gray|slate|amber|yellow|orange)-\d/);
    }
  });

  it("read no Chinese text field and no fixed English: the words come from lib/page-text.ts, lib/vocab.ts or t(value, lang)", () => {
    for (const [file, source] of files) {
      expect(source.replace(/languages\.zh/g, ""), file).not.toMatch(/\.zh\b|\bzh:/);
      expect(source, file).not.toMatch(/\u2014|\u2013/);
    }
  });

  it("start with a header comment that names its spec sections and where it comes from", () => {
    for (const [file, source] of files) {
      const header = source.split("\n").filter((line) => line.startsWith("//")).join("\n");
      expect(header, file).toMatch(/SPEC §/);
      expect(header, file).toMatch(/Cyber's .* at the fork commit 3ced1fb, adapted:|New for this project; Cyber has no counterpart/);
    }
  });
});
