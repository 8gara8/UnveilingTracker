// The charts' tests (SPEC §7 "Charts", "Site tests (P4)"): the geometry, the series and the labels of components/charts/, the Pace
// panels, C, D, the counters, the Monday panel and the Trends page, rendered with `renderToStaticMarkup` and read with cheerio over the
// sample, the empty folder and copies of the sample for the states it lacks (a stale or missing Pace, a month with no papers, a stale
// or unlabelled counter, a hold rate that is not `too_few`, a year C's file lacks). The real `content/` folder, which the morning run
// rewrites every day, gets one smoke test whose assertions hold for any state it can be in, and no figure is pinned to it. Plus source
// scans of the chart files: no client script, no raw colour, no dash, nothing counted, nothing computed that the scripts did not, no
// English prose outside lib/page-text.ts but the Pace's own summaries (found with the TypeScript parser). The Chinese builders of
// components/charts/labels.ts are held to the checks of lib/zh.ts, as lib/page-text.ts's strings are (tests/page-text.test.ts).
//
// Cyber's tests/site.test.tsx (its chart cases) at the fork commit 3ced1fb, adapted: its pattern of rendering a chart to markup and
// reading its svg is the model; the cases themselves are new for this project, since the charts are.

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import RootLayout from "@/app/(en)/layout";
import { R2_IDS } from "@/fixtures/src/site-r2";
import TrendsRoute, * as trendsRoute from "@/app/(en)/trends/page";
import { CheckSpeedTable } from "@/components/charts/CheckSpeedTable";
import { CounterRows } from "@/components/charts/CounterRows";
import { HoldBar } from "@/components/charts/HoldBar";
import { IssueTrendChart } from "@/components/charts/IssueTrendChart";
import { LandmarkBars, landmarkRows } from "@/components/charts/LandmarkBars";
import { MondayCharts } from "@/components/charts/MondayCharts";
import { PaceSmallMultiples, PaceStaleNote } from "@/components/charts/PaceSmallMultiples";
import { BaselineBand, HoverColumns } from "@/components/charts/parts";
import { RulesNote } from "@/components/charts/RulesNote";
import { TrendBlock } from "@/components/charts/TrendBlock";
import { chartDataFor, type ChartData } from "@/components/charts/props";
import {
  bucketHover, bucketLabel, checkSpeedSince, checkSpeedWindow, figureOf, figureParts, holdAlt, landmarkRow, landmarkSummary, paceDataLine, paceSummary, say,
  FROZEN_COUNTERS, type PanelFacts,
} from "@/components/charts/labels";
import { PLOT_BOTTOM, PLOT_RIGHT, PLOT_W, M, dayIndex, fmtShareTick, letter, niceMax, r2, runs, ticks, timeAxis, yScale } from "@/components/charts/scale";
import { BLOCK_COUNT, BLOCK_WEEKS, midOffset, paceAvailable, paceSeries, shareOf, usedWeeks } from "@/components/charts/series";
import { axisTicks } from "@/components/charts/ticks";
import { dateIn } from "@/components/finding/text";
import { TrendsPage } from "@/components/pages/TrendsPage";
import { loadConfig } from "@/lib/config";
import { loadContent } from "@/lib/content";
import { addDays } from "@/lib/dates";
import type { Bilingual } from "@/lib/i18n";
import { fmtInt, fmtPct1 } from "@/lib/metrics/stats";
import { PAGE_TEXT_KEYS, breakdownLabel, checkSpeedLine, frozenCounterLine, holdSummary, landmarkCompare, pageText, rulesDated, rulesWidened, shortDateText } from "@/lib/page-text";
import { CHECK_SPEED_GROUPS, type PaceCell } from "@/lib/schema/metrics";
import type { TrendChart } from "@/lib/schema/common";
import { FIELDS, FIELD_INFO, TREND_CHARTS, routeBadge, type FieldId } from "@/lib/vocab";
import { avoidHits, dashHits, fixedMissing, parityProblems, traditionalHits } from "@/lib/zh";
import {
  EMPTY_CONTENT_DIR, ROOT, SITE_CONTENT_DIR, SITE_QUIET_CONTENT_DIR, clone, copyContent, dom, html, inLayout, repoPath, restoreSiteEnv, setSiteEnv, sourceFiles,
} from "@/tests/helpers/site-render";

// next/font/google's functions exist only under Next's compiler; the layout gets plain class names here.
vi.mock("next/font/google", async () => (await import("@/tests/helpers/site-render")).nextFontMock());

afterEach(restoreSiteEnv);

// ── Shared ────────────────────────────────────────────────────────────────────────────────────────

const quiet = { fresh: true, log: () => {} } as const;
const SAMPLE = loadContent(SITE_CONTENT_DIR, quiet);
const EMPTY = loadContent(EMPTY_CONTENT_DIR, quiet);
/** The repo's own `content/`, rewritten by every morning's run: only a state-independent smoke test reads it. */
const REAL = loadContent("content", quiet);
const CONFIG = loadConfig(path.join(ROOT, "config"));

/** The newest weekday edition of the sample (a Sunday): the old week's pins read its metrics file; R2's day files add newer files (R2_IDS.newestMetrics). */
const OLD_EDITION = "2026-10-18";
/** The chart data of the old week's newest edition (2026-10-18), or of the edition `date`; `null` is the newest metrics file of all (R2_IDS.newestMetrics). */
const sampleData = (date: string | null = OLD_EDITION): ChartData => chartDataFor(SAMPLE, date)!;
/** A copy of the sample's chart data, edited by the caller. */
function copyData(edit: (d: ChartData) => void, date: string | null = OLD_EDITION): ChartData {
  const d = clone(sampleData(date));
  edit(d);
  return d;
}

const EM = String.fromCharCode(0x2014);
const EN = String.fromCharCode(0x2013);

/** A Pace cell with the given window and baseline counts and verdict, for the summary's four verdicts. */
function cell(window: [number, number], baseline: [number, number], verdict: PaceCell["vs_baseline"]): PaceCell {
  const share = ([k, n]: [number, number]) => ({ k, n, share: n === 0 ? 0 : k / n, ci80: (n === 0 ? [0, 1] : [Math.max(0, k / n - 0.01), Math.min(1, k / n + 0.01)]) as [number, number] });
  return { window: share(window), baseline: share(baseline), year_ago: share(window), vs_baseline: verdict, vs_year_ago: "level" };
}

// ── scale.ts ──────────────────────────────────────────────────────────────────────────────────────

describe("components/charts/scale.ts", () => {
  it("rounds a top up to the next 1, 2 or 5 times a power of ten, fractions included", () => {
    expect(niceMax(0.082)).toBe(0.1);
    expect(niceMax(0.031)).toBe(0.05);
    expect(niceMax(0.0123)).toBe(0.02);
    expect(niceMax(0.1)).toBe(0.1);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(120)).toBe(200);
  });

  it("gives 1 for a top of nothing, so a panel with no shares still has a scale", () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(-3)).toBe(1);
    expect(niceMax(Number.NaN)).toBe(1);
  });

  it("puts a day on the axis in proportion, and says a date off the axis is off", () => {
    const axis = timeAxis("2026-01-05", "2026-01-12");
    expect(axis.xOf("2026-01-05")).toBe(M.l);
    expect(axis.xOf("2026-01-12")).toBeNull();
    expect(axis.xOf("2026-01-04")).toBeNull();
    expect(axis.xOf("2026-01-09")).toBeCloseTo(M.l + (4 / 7) * PLOT_W, 6);
    expect(axis.x(dayIndex("2026-01-12"))).toBeCloseTo(PLOT_RIGHT, 6);
  });

  it("counts days as UTC calendar days, so the axis does not depend on the machine's zone", () => {
    expect(dayIndex("1970-01-02")).toBe(1);
    expect(dayIndex("2026-03-29") - dayIndex("2026-03-28")).toBe(1);
    expect(dayIndex("2026-10-25") - dayIndex("2026-10-24")).toBe(1);
  });

  it("draws a y scale from the plot's bottom to its top, with ticks at 0, half and the top", () => {
    const y = yScale(0.1);
    expect(y(0)).toBe(M.t + 114);
    expect(y(0.1)).toBe(M.t);
    expect(ticks(0.1)).toEqual([0, 0.05, 0.1]);
  });

  it("writes an axis tick as short as it reads", () => {
    expect(fmtShareTick(0.1)).toBe("10%");
    expect(fmtShareTick(0.025)).toBe("2.5%");
    expect(fmtShareTick(0.0025)).toBe("0.25%");
    expect(fmtShareTick(0)).toBe("0%");
  });

  it("breaks a line into runs where a value is missing", () => {
    const values = [1, 2, null, 3, null, null, 4, 5, 6];
    expect(runs(values.length, (i) => values[i] !== null)).toEqual([[0, 1], [3], [6, 7, 8]]);
    expect(runs(0, () => true)).toEqual([]);
    expect(runs(3, () => false)).toEqual([]);
  });

  it("letters markers a, b, ... z, aa, ab", () => {
    expect([0, 1, 25, 26, 27].map(letter)).toEqual(["a", "b", "z", "aa", "ab"]);
  });

  it("rounds a coordinate to two decimals", () => {
    expect(r2(1.005)).toBe(1);
    expect(r2(12.3456)).toBe(12.35);
    expect(r2(3)).toBe(3);
  });
});

// ── series.ts ─────────────────────────────────────────────────────────────────────────────────────

describe("components/charts/series.ts", () => {
  it("cuts the weekly state at the data cutoff of the edition, so an older edition shows only what it knew", () => {
    const newest = sampleData();
    const older = sampleData("2026-10-12");
    const lastWeek = (d: ChartData) => usedWeeks(d).at(-1)!.week_start;
    expect(newest.metrics.data_cutoff).toBe("2026-10-11");
    expect(lastWeek(newest)).toBe("2026-10-05");
    expect(older.metrics.data_cutoff).toBe("2026-10-04");
    expect(lastWeek(older)).toBe("2026-09-28");
    for (const d of [newest, older]) {
      for (const w of usedWeeks(d)) expect(addDays(w.week_start, 6) <= d.metrics.data_cutoff).toBe(true);
    }
  });

  it("is available only when the Pace is not missing and the state holds a week up to the cutoff", () => {
    expect(paceAvailable(sampleData())).toBe(true);
    expect(paceAvailable(copyData((d) => { d.metrics.status = "missing"; }))).toBe(false);
    expect(paceAvailable(copyData((d) => { d.metrics.status = "stale"; }))).toBe(true);
    expect(paceAvailable(copyData((d) => { d.weeks = null; }))).toBe(false);
    expect(paceAvailable(copyData((d) => { d.weeks!.weeks = []; }))).toBe(false);
    expect(paceAvailable(copyData((d) => { d.metrics.data_cutoff = "2015-01-04"; }))).toBe(false);
    expect(paceSeries(copyData((d) => { d.weeks = null; }), "monthly")).toBeNull();
    expect(paceSeries(copyData((d) => { d.weeks = null; }), "blocks")).toBeNull();
  });

  it("sums the weeks of each month once: every week lands in the month it starts in, and the counts add up", () => {
    const data = sampleData();
    const series = paceSeries(data, "monthly")!;
    const weeks = usedWeeks(data);
    expect(series.view).toBe("monthly");
    expect(series.buckets.reduce((n, b) => n + b.weeks, 0)).toBe(weeks.length);
    expect(series.buckets).toHaveLength(new Set(weeks.map((w) => w.week_start.slice(0, 7))).size);
    expect(series.buckets).toHaveLength(142);
    expect(series.from).toBe("2015-01-05");
    expect(series.end).toBe("2026-10-12");
    series.buckets.forEach((b, i) => {
      if (i > 0) expect(b.from).toBe(addDays(series.buckets[i - 1]!.to, 1));
      expect(addDays(b.to, -6).slice(0, 7), "a month's weeks all start in that month").toBe(b.from.slice(0, 7));
    });
    for (const field of FIELDS) {
      for (const set of ["leading", "all"] as const) {
        const k = weeks.reduce((n, w) => n + w[set][field]![0], 0);
        const n = weeks.reduce((s, w) => s + w[set][field]![1], 0);
        expect(series.buckets.reduce((s, b) => s + b[set][field].k, 0)).toBe(k);
        expect(series.buckets.reduce((s, b) => s + b[set][field].n, 0)).toBe(n);
      }
    }
  });

  it("makes the blocks the newest 52 weeks in 13 blocks of 4, never single weeks", () => {
    const data = sampleData();
    const series = paceSeries(data, "blocks")!;
    const weeks = usedWeeks(data);
    expect(BLOCK_WEEKS).toBe(4);
    expect(BLOCK_COUNT).toBe(13);
    expect(series.buckets).toHaveLength(13);
    expect(series.buckets.every((b) => b.weeks === 4)).toBe(true);
    expect(series.from).toBe(weeks[weeks.length - 52]!.week_start);
    expect(series.buckets.at(-1)!.to).toBe(addDays(weeks.at(-1)!.week_start, 6));
    expect(series.end).toBe(addDays(weeks.at(-1)!.week_start, 7));
    for (const field of FIELDS) {
      const k = weeks.slice(-52).reduce((n, w) => n + w.leading[field]![0], 0);
      expect(series.buckets.reduce((s, b) => s + b.leading[field].k, 0)).toBe(k);
    }
  });

  it("gives as many whole blocks as a short state holds", () => {
    const data = copyData((d) => { d.weeks!.weeks = d.weeks!.weeks.slice(0, 10); d.metrics.data_cutoff = "2015-03-15"; });
    const series = paceSeries(data, "blocks")!;
    expect(series.buckets).toHaveLength(2);
    expect(series.from).toBe("2015-01-19");
    expect(series.buckets.every((b) => b.weeks === 4)).toBe(true);
    expect(paceSeries(copyData((d) => { d.weeks!.weeks = d.weeks!.weeks.slice(0, 3); d.metrics.data_cutoff = "2015-01-25"; }), "blocks")).toBeNull();
  });

  it("marks a bucket provisional when the state flags a week or a week starts on or after `provisional_from`", () => {
    const series = paceSeries(sampleData(), "monthly")!;
    const byMonth = (month: string) => series.buckets.find((b) => b.from.startsWith(month))!;
    expect(byMonth("2026-10").provisional).toBe(true);
    expect(byMonth("2026-08").provisional).toBe(true);
    expect(byMonth("2026-07").provisional).toBe(false);
    expect(byMonth("2015-01").provisional).toBe(false);
    const flagged = copyData((d) => { d.weeks!.weeks[10]!.provisional = true; d.weeks!.weeks.slice(11).forEach((w) => { w.provisional = true; }); });
    expect(paceSeries(flagged, "monthly")!.buckets.filter((b) => b.provisional).length).toBeGreaterThan(8);
    const older = sampleData("2026-10-12");
    expect(older.metrics.pace.provisional_from).toBe("2026-08-10");
    expect(paceSeries(older, "monthly")!.provisionalFrom).toBe("2026-08-10");
  });

  it("starts the hatch on `provisional_from`, at the axis's start when every week drawn is provisional, and not at all when none is", () => {
    expect(paceSeries(sampleData(), "monthly")!.provisionalFrom).toBe("2026-08-17");
    expect(paceSeries(sampleData(), "blocks")!.provisionalFrom).toBe("2026-08-17");
    const early = copyData((d) => { d.metrics.pace.provisional_from = "2015-01-12"; });
    expect(paceSeries(early, "monthly")!.provisionalFrom).toBe("2015-01-12");
    expect(paceSeries(early, "blocks")!.provisionalFrom).toBe(paceSeries(early, "blocks")!.from);
    const late = copyData((d) => { d.metrics.pace.provisional_from = "2026-10-12"; });
    expect(paceSeries(late, "monthly")!.provisionalFrom).toBeNull();
  });

  it("has no share for a bucket with no papers, and the middle of a bucket's weeks as its place", () => {
    expect(shareOf({ k: 0, n: 0 })).toBeNull();
    expect(shareOf({ k: 0, n: 5 })).toBe(0);
    expect(shareOf({ k: 1, n: 4 })).toBe(0.25);
    expect(midOffset({ weeks: 4 })).toBe(14);
    expect(midOffset({ weeks: 5 })).toBe(17.5);
  });
});

// ── labels.ts ─────────────────────────────────────────────────────────────────────────────────────

/** Every bilingual string the labels can build over the sample and its edge states, named, for the language checks. */
function allLabels(): { name: string; text: Bilingual }[] {
  const data = sampleData();
  const out: { name: string; text: Bilingual }[] = [];
  const add = (name: string, text: Bilingual) => out.push({ name, text });
  for (const view of ["monthly", "blocks"] as const) {
    const series = paceSeries(data, view)!;
    for (const field of FIELDS) {
      const facts: PanelFacts = {
        field, leading: data.metrics.pace.leading.by_field[field], all: data.metrics.pace.all.by_field[field],
        windowTo: data.metrics.pace.window.to, windowWeeks: data.settings.windowWeeks, provisionalWeeks: data.settings.provisionalWeeks,
      };
      add(`summary ${view} ${field}`, paceSummary(facts, series));
    }
    add(`label ${view} first`, bucketLabel(series.buckets[0]!, view));
    add(`label ${view} last`, bucketLabel(series.buckets.at(-1)!, view));
    add(`hover ${view} first`, bucketHover(series.buckets[0]!, "mathematics", view));
    add(`hover ${view} provisional`, bucketHover(series.buckets.at(-1)!, "biology", view));
    const none = clone(series.buckets[3]!);
    none.leading.physics = { k: 0, n: 0 };
    none.all.physics = { k: 0, n: 0 };
    add(`hover ${view} no papers`, bucketHover(none, "physics", view));
  }
  const verdicts: PaceCell["vs_baseline"][] = ["higher", "lower", "no_clear_change", "too_few"];
  for (const verdict of verdicts) {
    add(`summary ${verdict}`, paceSummary({
      field: "social", leading: cell([23, 1000], [19, 1000], verdict), all: cell([9, 1000], [7, 1000], verdict),
      windowTo: "2026-08-16", windowWeeks: 13, provisionalWeeks: 8,
    }, paceSeries(data, "monthly")!));
  }
  add("check speed window", checkSpeedWindow("2025-11-05", "2026-11-03"));
  add("summary window with no papers", paceSummary({
    field: "humanities", leading: cell([0, 0], [0, 0], "too_few"), all: cell([5, 1000], [1, 1000], "higher"),
    windowTo: "2026-08-16", windowWeeks: 13, provisionalWeeks: 8,
  }, paceSeries(data, "monthly")!));
  add("data line", paceDataLine("2026-08-16", 13, "2026-10-11"));
  add("data line one week", paceDataLine("2026-08-16", 1, "2026-10-11"));
  const rows = landmarkRows(data.metrics.landmarks.by_year, 2026);
  add("landmark row", landmarkRow(5, 9));
  add("landmark summary sample", landmarkSummary(rows, data.metrics.landmarks.baseline, 2026));
  add("landmark summary counts", landmarkSummary([{ year: 2015, ai: 1, all: 10 }, { year: 2026, ai: 5, all: 9 }], { ai: 4, all: 46 }, 2026));
  add("hold too few", holdAlt({ cases: 12, held: 7, fell: 1, open: 4, too_few: true }, 182));
  add("hold judged", holdAlt({ cases: 23, held: 15, fell: 3, open: 5, too_few: false }, 182));
  add("hold none", holdAlt({ cases: 0, held: 0, fell: 0, open: 0, too_few: true }, 182));
  add("marker date", shortDateText("2020-11-30"));
  for (const [name, text] of Object.entries(gapSummaries())) add(name, text);
  add("figure parts", figureParts({ k: 123, n: 1500 }).counts!);
  return out;
}

/**
 * The panel summaries over copies of the sample with months with no papers: a run of two months and a lone one in A, one in B (the
 * panel of humanities), and eight lone months in A, which are counted, not listed. Keyed by a name for the language checks.
 */
function gapSummaries(): Record<string, Bilingual> {
  const facts = (d: ChartData): PanelFacts => ({
    field: "humanities", leading: d.metrics.pace.leading.by_field.humanities, all: d.metrics.pace.all.by_field.humanities,
    windowTo: d.metrics.pace.window.to, windowWeeks: d.settings.windowWeeks, provisionalWeeks: d.settings.provisionalWeeks,
  });
  const empty = (d: ChartData, set: "leading" | "all", months: readonly string[]) => {
    for (const w of d.weeks!.weeks) if (months.some((m) => w.week_start.startsWith(m))) w[set].humanities = [0, 0];
  };
  const some = copyData((d) => { empty(d, "leading", ["2020-04", "2020-05", "2021-08"]); empty(d, "all", ["2020-04"]); });
  const many = copyData((d) => { empty(d, "leading", ["2018-01", "2018-03", "2018-05", "2018-07", "2018-09", "2018-11", "2019-01", "2019-03"]); });
  const blocks = copyData((d) => { for (const w of usedWeeks(d).slice(-32, -28)) w.leading.humanities = [0, 0]; });
  return {
    "summary monthly gaps": paceSummary(facts(some), paceSeries(some, "monthly")!),
    "summary monthly many gaps": paceSummary(facts(many), paceSeries(many, "monthly")!),
    "summary blocks gap": paceSummary(facts(blocks), paceSeries(blocks, "blocks")!),
  };
}

/** Spacing problems in Chinese text (STYLE-ZH.md §4): a space between two Han characters or beside a full-width mark, or Latin or a digit touching Han. */
function spacingProblems(zh: string): string[] {
  const problems: string[] = [];
  const mark = "，。：；？！（）、「」『』《》〈〉";
  if (/\p{Script=Han} \p{Script=Han}/u.test(zh)) problems.push("space between two Han characters");
  if (new RegExp(`[${mark}] | [${mark}]`, "u").test(zh)) problems.push("space beside a full-width mark");
  if (/[\p{Script=Latin}\p{Nd}]\p{Script=Han}/u.test(zh)) problems.push("Latin or digit touching Han");
  if (/\p{Script=Han}[\p{Script=Latin}\p{Nd}]/u.test(zh)) problems.push("Han touching Latin or digit");
  if (/[,;:?!()]/u.test(zh.replace(/\d,\d/g, ""))) problems.push("half-width mark outside a number");
  return problems;
}

describe("components/charts/labels.ts", () => {
  const data = sampleData();
  const monthly = paceSeries(data, "monthly")!;
  const blocks = paceSeries(data, "blocks")!;

  it("reads a share as the Pace sentence prints it, or 'no papers'", () => {
    expect(figureOf({ k: 84, n: 1000 }, "en")).toBe("8.4%");
    expect(figureOf({ k: 0, n: 0 }, "en")).toBe("no papers");
    expect(figureOf({ k: 0, n: 0 }, "zh")).toBe("沒有論文");
    expect(figureOf({ k: 0, n: 5 }, "en")).toBe("0.0%");
  });

  it("names a month and a block of weeks in both languages", () => {
    expect(bucketLabel({ from: "2026-10-05", to: "2026-10-11" }, "monthly")).toEqual({ en: "Oct 2026", zh: "2026 年 10 月" });
    expect(bucketLabel({ from: "2026-08-17", to: "2026-09-13" }, "blocks")).toEqual({
      en: "17 Aug to 13 Sep 2026", zh: "2026 年 8 月 17 日至 2026 年 9 月 13 日",
    });
  });

  it("gives a bucket's hover title the counts behind each share, marks a provisional one and says 'no papers' for an empty one", () => {
    const b = clone(monthly.buckets.find((x) => x.from.startsWith("2026-10"))!);
    b.leading.biology = { k: 123, n: 1500 };
    b.all.biology = { k: 310, n: 8100 };
    expect(bucketHover(b, "biology", "monthly").en).toBe("Oct 2026 (provisional): A 8.2% (123 of 1,500 papers); B 3.8% (310 of 8,100 papers)");
    expect(bucketHover(b, "biology", "monthly").zh).toBe("2026 年 10 月（暫定）：A 8.2%（1,500 篇中有 123 篇）；B 3.8%（8,100 篇中有 310 篇）");
    const old = clone(monthly.buckets[0]!);
    old.leading.physics = { k: 0, n: 0 };
    old.all.physics = { k: 2, n: 400 };
    expect(bucketHover(old, "physics", "monthly").en).toBe("Jan 2015: A no papers; B 0.5% (2 of 400 papers)");
    expect(bucketHover(old, "physics", "monthly").zh).toBe("2015 年 1 月：A 沒有論文；B 0.5%（400 篇中有 2 篇）");
  });

  it("summarises a panel from the same cells as the figure, field first, A and B each against 2015 to 2019", () => {
    const facts: PanelFacts = {
      field: "mathematics", leading: data.metrics.pace.leading.by_field.mathematics, all: data.metrics.pace.all.by_field.mathematics,
      windowTo: data.metrics.pace.window.to, windowWeeks: 13, provisionalWeeks: 8,
    };
    expect(paceSummary(facts, monthly).en).toBe(
      "Mathematics. Leading journals: 4.3% in the 13 weeks to 16 Aug, up from 0.6% in 2015 to 2019. All papers: 1.5% in the 13 weeks to 16 Aug, up from 0.2% in 2015 to 2019. "
      + "The line shows each month from 5 Jan 2015 to 11 Oct 2026. The dashed bands mark the 2015 to 2019 level. The newest 8 weeks are provisional.",
    );
    expect(paceSummary(facts, blocks).en).toContain("The line shows 13 blocks of 4 weeks from 13 Oct 2025 to 11 Oct 2026.");
    expect(paceSummary(facts, monthly).zh).toContain("數學。主要期刊：截至 8 月 16 日的 13 週內為 4.3%，高於 2015 至 2019 年的 0.6%。");
  });

  it("says what each verdict against 2015 to 2019 is, and 'no papers' for an empty window", () => {
    const sentences = Object.fromEntries(allLabels().map(({ name, text }) => [name, text]));
    expect(sentences["summary higher"]!.en).toContain("Leading journals: 2.3% in the 13 weeks to 16 Aug, up from 1.9% in 2015 to 2019.");
    expect(sentences["summary lower"]!.en).toContain("down from 1.9% in 2015 to 2019.");
    expect(sentences["summary no_clear_change"]!.en).toContain("no clear change from 1.9% in 2015 to 2019.");
    expect(sentences["summary too_few"]!.en).toContain("too few cases to compare with 2015 to 2019.");
    expect(sentences["summary window with no papers"]!.en).toContain("Leading journals: no papers in the 13 weeks to 16 Aug.");
    expect(sentences["summary window with no papers"]!.zh).toContain("主要期刊：截至 8 月 16 日的 13 週內沒有論文。");
  });

  it("reads the same figures as `quotable`: each panel figure is `fmtPct1()` of the cell's counts", () => {
    const { pace } = data.metrics;
    for (const field of FIELDS) {
      for (const [set, cells] of [["leading", pace.leading], ["all", pace.all]] as const) {
        const w = cells.by_field[field]!.window;
        expect(figureOf(w, "en")).toBe(pace.quotable[`pace.${set}.by_field.${field}.window`]);
        expect(fmtPct1(w.k, w.n)).toBe(pace.quotable[`pace.${set}.by_field.${field}.window`]);
        const b = cells.by_field[field]!.baseline;
        expect(figureOf(b, "en")).toBe(pace.quotable[`pace.${set}.by_field.${field}.baseline`]);
      }
    }
  });

  it("writes the data line with the window's weeks and the cutoff, the same dates in both languages", () => {
    expect(paceDataLine("2026-08-16", 13, "2026-10-11")).toEqual({
      en: "Figures at the top of each panel: the 13 weeks to 16 Aug. Pace data to 11 Oct.",
      zh: "各圖上方的數字：截至 8 月 16 日的 13 週。進度資料到 10 月 11 日為止。",
    });
    expect(paceDataLine("2026-08-16", 1, "2026-10-11").en).toContain("the 1 week to 16 Aug");
  });

  it("prints C's rows as counts, and its summary lists every year then the caption of `landmarkCompare()`", () => {
    expect(landmarkRow(5, 9)).toEqual({ en: "5 of 9", zh: "9 項中有 5 項" });
    expect(landmarkRow(0, 0).en).toBe("0 of 0");
    const text = landmarkSummary([{ year: 2015, ai: 1, all: 10 }, { year: 2026, ai: 5, all: 9 }], { ai: 4, all: 46 }, 2026);
    expect(text.en).toBe("Landmarks with an AI role among all Landmarks, by year, oldest first. 2015: 1 of 10; 2026: 5 of 9. 5 of 9 in 2026 so far, against 4 of 46 in 2015 to 2019.");
    expect(landmarkCompare({ year: 2026, ai: 5, all: 9 }, { ai: 4, all: 46 }).en).toBe("5 of 9 in 2026 so far, against 4 of 46 in 2015 to 2019");
    expect(text.zh).toContain("2015 年：10 項中有 1 項；2026 年：9 項中有 5 項。");
  });

  it("adds 'Too few to judge yet.' to D's sentence while `too_few`, and only then", () => {
    const few = holdAlt({ cases: 12, held: 7, fell: 1, open: 4, too_few: true }, 182);
    const many = holdAlt({ cases: 23, held: 15, fell: 3, open: 5, too_few: false }, 182);
    expect(few.en).toBe(`${holdSummary({ cases: 12, held: 7, fell: 1, open: 4 }, 182).en} Too few to judge yet.`);
    expect(few.zh.endsWith("案例太少，尚無法判斷。")).toBe(true);
    expect(many).toEqual(holdSummary({ cases: 23, held: 15, fell: 3, open: 5 }, 182));
    expect(many.en).toBe("Of 23 AI claims first briefed at least 182 days ago, 15 held up, 3 fell and 5 are still open.");
    expect(holdAlt({ cases: 0, held: 0, fell: 0, open: 0, too_few: true }, 182).en).toContain("No AI claims to judge yet.");
  });

  it("names the frozen counter as the one the Monday panel leaves out, and dates a marker through the one date helper in both languages", () => {
    expect(FROZEN_COUNTERS).toEqual(["erdos_ai"]);
    expect(dateIn("2020-11-30", "en")).toBe("30 Nov 2020");
    expect(dateIn("2020-11-30", "zh")).toBe("2020 年 11 月 30 日");
  });

  it("splits a figure into its share and its counts, once, for the hover title and the figures table alike", () => {
    expect(figureParts({ k: 123, n: 1500 })).toEqual({
      share: { en: "8.2%", zh: "8.2%" }, counts: { en: "123 of 1,500 papers", zh: "1,500 篇中有 123 篇" },
    });
    expect(figureParts({ k: 0, n: 0 })).toEqual({ share: { en: "no papers", zh: "沒有論文" }, counts: null });
    expect(figureParts({ k: 0, n: 40 }).share.en).toBe("0.0%");
    const b = clone(monthly.buckets.at(-1)!);
    b.leading.biology = { k: 123, n: 1500 };
    b.all.biology = { k: 0, n: 0 };
    const parts = figureParts(b.leading.biology);
    expect(bucketHover(b, "biology", "monthly").en).toContain(`A ${parts.share.en} (${parts.counts!.en}); B no papers`);
  });

  it("names the months with no papers in a panel's summary: each run once, A before B, after the figures and before the line's shape", () => {
    const text = gapSummaries();
    const en = text["summary monthly gaps"]!.en;
    expect(en).toContain("No papers: Leading journals in Apr 2020 to May 2020 and Aug 2021; All papers in Apr 2020. The line shows each month from");
    expect(text["summary monthly gaps"]!.zh).toContain("沒有論文：主要期刊 2020 年 4 月至 2020 年 5 月、2021 年 8 月；所有論文 2020 年 4 月。線條逐月顯示");
    expect(en.indexOf("All papers: ")).toBeLessThan(en.indexOf("No papers:"));
    expect(en.endsWith("The newest 8 weeks are provisional.")).toBe(true);
  });

  it("counts the empty months instead of naming them when there are many runs, and names an empty block by its weeks", () => {
    const text = gapSummaries();
    expect(text["summary monthly many gaps"]!.en).toContain("No papers: Leading journals in 8 months.");
    expect(text["summary monthly many gaps"]!.zh).toContain("沒有論文：主要期刊 8 個月。");
    const blocks = paceSeries(copyData((d) => { for (const w of usedWeeks(d).slice(-32, -28)) w.leading.humanities = [0, 0]; }), "blocks")!;
    const empty = blocks.buckets.find((b) => b.leading.humanities.n === 0)!;
    expect(text["summary blocks gap"]!.en).toContain(`No papers: Leading journals in ${bucketLabel(empty, "blocks").en}.`);
  });

  it("says nothing of empty buckets when every month holds papers", () => {
    const facts: PanelFacts = {
      field: "mathematics", leading: data.metrics.pace.leading.by_field.mathematics, all: data.metrics.pace.all.by_field.mathematics,
      windowTo: data.metrics.pace.window.to, windowWeeks: 13, provisionalWeeks: 8,
    };
    expect(paceSummary(facts, monthly).en).not.toContain("No papers");
    expect(paceSummary(facts, blocks).zh).not.toContain("沒有論文");
  });

  it("builds the first number of each language from `say()`", () => {
    expect(say({ en: "a", zh: "b" }, "en")).toBe("a");
    expect(say({ en: "a", zh: "b" }, "zh")).toBe("b");
  });

  describe("every Chinese string it builds, with the checks of lib/zh.ts", () => {
    const labels = allLabels();

    it("builds both languages for each", () => {
      expect(labels.length).toBeGreaterThan(30);
      for (const { name, text } of labels) {
        expect(text.en.length, name).toBeGreaterThan(0);
        expect(text.zh.length, name).toBeGreaterThan(0);
        expect(text.en, name).not.toBe(text.zh);
      }
    });

    it("holds only Traditional characters (ZH_TRADITIONAL), no term Taiwan does not use (ZH_AVOID) and no dash (ZH_NO_DASH)", () => {
      for (const { name, text } of labels) {
        expect(traditionalHits(text.zh, CONFIG.index).map((h) => h.char), name).toEqual([]);
        expect(avoidHits(text.zh, CONFIG.termsZh).map((h) => h.term), name).toEqual([]);
        expect(dashHits(text.zh).map((h) => h.codePoint), name).toEqual([]);
      }
    });

    it("matches its English in numbers, with no URL and no Latin word the English lacks (ZH_PARITY)", () => {
      for (const { name, text } of labels) {
        const p = parityProblems(text.en, text.zh);
        expect({ missing: p.missing.map((n) => n.key), extra: p.extra.map((n) => n.key), urls: p.urls, latin: p.latin }, name).toEqual({
          missing: [], extra: [], urls: [], latin: [],
        });
      }
    });

    it("holds the Taiwan form of every fixed term its English holds (ZH_TERMS)", () => {
      for (const { name, text } of labels) expect(fixedMissing(CONFIG.termsZh.fixed, text.en, text.zh, null).map((e) => e.en), name).toEqual([]);
    });

    it("keeps STYLE-ZH.md's spacing and full-width marks, and writes 週, never 周", () => {
      for (const { name, text } of labels) {
        expect(spacingProblems(text.zh), `${name}: ${text.zh}`).toEqual([]);
        expect(text.zh, name).not.toContain("周");
      }
    });

    it("has no em dash or en dash in either language", () => {
      for (const { name, text } of labels) {
        expect(text.en, name).not.toMatch(new RegExp(`[${EM}${EN}]`));
        expect(text.zh, name).not.toMatch(new RegExp(`[${EM}${EN}]`));
      }
    });

    it("catches a planted spacing failure, so the check above can fail", () => {
      expect(spacingProblems("截至 8 月 16 日 的 13 週")).toEqual(["space between two Han characters"]);
      expect(spacingProblems("共 13組")).toEqual(["Latin or digit touching Han"]);
      expect(spacingProblems("共13 組")).toEqual(["Han touching Latin or digit"]);
      expect(spacingProblems("名稱： A")).toEqual(["space beside a full-width mark"]);
      expect(spacingProblems("2015 年：10 項中有 1 項；2026 年")).toEqual([]);
    });
  });
});

// ── ticks.ts ──────────────────────────────────────────────────────────────────────────────────────

describe("components/charts/ticks.ts", () => {
  it("marks each 1 January on the monthly axis and labels every second year from the first", () => {
    const series = paceSeries(sampleData(), "monthly")!;
    const t = axisTicks(series, "en");
    expect(t[0]).toEqual({ date: "2015-01-05", label: "2015", first: true });
    expect(t.slice(1, 6).map((x) => [x.date, x.label])).toEqual([
      ["2016-01-01", null], ["2017-01-01", "2017"], ["2018-01-01", null], ["2019-01-01", "2019"], ["2020-01-01", null],
    ]);
    expect(t.at(-1)!.date).toBe("2026-01-01");
    expect(t.filter((x) => x.first)).toHaveLength(1);
    expect(axisTicks(series, "zh")[0]!.label).toBe("2015 年");
  });

  it("marks each 1st of a month on the 52-week axis and labels every third, with its year at the first label", () => {
    const series = paceSeries(sampleData(), "blocks")!;
    const t = axisTicks(series, "en");
    expect(t.map((x) => x.date)).toEqual([
      "2025-11-01", "2025-12-01", "2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01", "2026-05-01", "2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01",
    ]);
    expect(t.filter((x) => x.label !== null).map((x) => x.label)).toEqual(["Feb 2026", "May", "Aug"]);
    expect(axisTicks(series, "zh").filter((x) => x.label !== null).map((x) => x.label)).toEqual(["2026 年 2 月", "5 月", "8 月"]);
  });
});

// ── PaceSmallMultiples ────────────────────────────────────────────────────────────────────────────

describe("PaceSmallMultiples, monthly", () => {
  const data = sampleData();
  const $ = dom(<PaceSmallMultiples data={data} lang="en" />);
  const panels = $("#pace-monthly svg[role='img']");

  it("draws seven panels, one for each field in order, each svg named by its text summary", () => {
    expect(panels).toHaveLength(7);
    FIELDS.forEach((field, i) => {
      const label = panels.eq(i).attr("aria-label")!;
      expect(label.startsWith(`${FIELD_INFO[field].en}. Leading journals: `), field).toBe(true);
      expect(label).toContain("The newest 8 weeks are provisional.");
    });
    expect($("#pace-monthly > div.grid > div")).toHaveLength(7);
  });

  it("titles the figure and captions it, naming the series, the baseline and that each panel has its own scale", () => {
    const caption = $("#pace-monthly > figcaption");
    expect(caption.find("span").first().text()).toBe("The Pace by field · Monthly");
    expect(caption.text()).toContain("Each panel has its own scale.");
    expect(caption.text()).toContain("A is papers in leading journals. B is all papers in the field.");
    const key = $("#pace-monthly ul").first().text();
    expect(key).toContain("A · AI in leading journals");
    expect(key).toContain("B · All papers: adoption, not discovery");
    expect(key).toContain("Pre-AI baseline: 2015 to 2019");
    expect(key).toContain("provisional");
  });

  it("prints each panel's window figures exactly as `quotable` does", () => {
    FIELDS.forEach((field, i) => {
      const head = $("#pace-monthly > div.grid > div").eq(i).find("p").first();
      expect(head.find("span").first().text()).toBe(FIELD_INFO[field].en);
      const a = data.metrics.pace.quotable[`pace.leading.by_field.${field}.window`];
      const b = data.metrics.pace.quotable[`pace.all.by_field.${field}.window`];
      expect(head.find("span").last().text()).toBe(`A ${a} · B ${b}`);
    });
  });

  it("draws A in the accent and B in ink, both as lines, with a dashed baseline band for each", () => {
    for (let i = 0; i < 7; i++) {
      const svg = panels.eq(i);
      expect(svg.find("path[stroke='var(--ai)']").length, `A ${i}`).toBeGreaterThanOrEqual(1);
      expect(svg.find("path[stroke='var(--ink)']").length, `B ${i}`).toBeGreaterThanOrEqual(1);
      expect(svg.find("rect[fill='var(--ai)'][fill-opacity='0.16']"), `A band ${i}`).toHaveLength(1);
      expect(svg.find("rect[fill='var(--ink)'][fill-opacity='0.16']"), `B band ${i}`).toHaveLength(1);
      expect(svg.find("line[stroke-dasharray='4 3'][stroke='var(--ai)']"), `A band edges ${i}`).toHaveLength(2);
      expect(svg.find("text").filter((_, el) => $(el).text() === "A"), `letter A ${i}`).toHaveLength(1);
      expect(svg.find("text").filter((_, el) => $(el).text() === "B"), `letter B ${i}`).toHaveLength(1);
    }
  });

  it("hatches the provisional weeks from `provisional_from` to the right end of the plot", () => {
    const series = paceSeries(data, "monthly")!;
    const axis = timeAxis(series.from, series.end);
    const x = r2(axis.xOf("2026-08-17")!);
    const rect = panels.eq(3).find("rect[fill^='url(#pace-monthly-biology-hatch)']");
    expect(rect).toHaveLength(1);
    expect(Number(rect.attr("x"))).toBe(x);
    expect(Number(rect.attr("x")) + Number(rect.attr("width"))).toBeCloseTo(PLOT_RIGHT, 1);
    expect(panels.eq(3).find("pattern#pace-monthly-biology-hatch")).toHaveLength(1);
  });

  it("draws the four markers as thin dashed rules with their letters, and keys each to its own source", () => {
    expect(panels.eq(0).find("line[stroke-dasharray='2 2']")).toHaveLength(data.markers.length);
    expect(panels.eq(0).find("text").filter((_, el) => ["a", "b", "c", "d"].includes($(el).text()))).toHaveLength(4);
    const key = $("#pace-monthly > ul").last().find("li");
    expect(key).toHaveLength(data.markers.length);
    expect(key.first().text()).toBe(`a · 30 Nov 2020 · ${data.markers[0]!.label.en}`);
    expect(key.first().find("a").attr("href")).toBe(data.markers[0]!.source_url);
  });

  it("gives every month a hover title with the counts, and the data line under the panels", () => {
    const months = new Set(usedWeeks(data).map((w) => w.week_start.slice(0, 7))).size;
    for (let i = 0; i < 7; i++) expect(panels.eq(i).find("g[fill='transparent'] rect")).toHaveLength(months);
    const titles = panels.eq(3).find("g[fill='transparent'] rect title");
    expect(titles.last().text()).toMatch(/^Oct 2026 \(provisional\): A \d+\.\d% \([\d,]+ of [\d,]+ papers\); B /);
    expect(titles.first().text()).toMatch(/^Jan 2015: A /);
    expect($("#pace-monthly > p").last().text()).toBe(
      "Figures at the top of each panel: the 13 weeks to 16 Aug. Pace data to 11 Oct. Provisional weeks: OpenAlex is still adding papers to them.",
    );
  });

  it("draws every point inside the plot, and gives each panel its own y scale from its own highest value", () => {
    const tops = new Set<string>();
    for (let i = 0; i < 7; i++) {
      const svg = panels.eq(i);
      svg.find("path[stroke='var(--ai)'], path[stroke='var(--ink)']").each((_, el) => {
        const d = $(el).attr("d")!;
        for (const [x, y] of [...d.matchAll(/[ML]([\d.]+),([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const)) {
          expect(x).toBeGreaterThanOrEqual(M.l);
          expect(x).toBeLessThanOrEqual(PLOT_RIGHT);
          expect(y).toBeGreaterThanOrEqual(M.t - 0.01);
          expect(y).toBeLessThanOrEqual(M.t + 114 + 0.01);
        }
      });
      tops.add(svg.find("text").filter((_, el) => /%$/.test($(el).text())).last().text());
    }
    expect(tops.size).toBeGreaterThan(1);
  });

  it("draws the same thing in a second render: no clock, no randomness", () => {
    expect(html(<PaceSmallMultiples data={data} lang="en" />)).toBe(html(<PaceSmallMultiples data={clone(data)} lang="en" />));
  });

  it("draws a month with no papers as a gap: no point, a broken line and a hover title that says 'no papers'", () => {
    const withGap = copyData((d) => {
      for (const w of d.weeks!.weeks) {
        if (w.week_start.startsWith("2020-04")) {
          w.leading.humanities = [0, 0];
          w.all.humanities = [0, 0];
        }
      }
    });
    const before = dom(<PaceSmallMultiples data={data} lang="en" />)("#pace-monthly svg[role='img']").eq(6);
    const after = dom(<PaceSmallMultiples data={withGap} lang="en" />)("#pace-monthly svg[role='img']").eq(6);
    const segments = (svg: typeof before) => svg.find("path[stroke='var(--ai)'], circle[fill='var(--ai)']").length;
    expect(segments(after)).toBe(segments(before) + 1);
    const apr = after.find("g[fill='transparent'] rect title").filter((_, el) => dom(<p />)(el).text().startsWith("Apr 2020"));
    expect(apr.text()).toBe("Apr 2020: A no papers; B no papers");
    const clause = "No papers: Leading journals in Apr 2020; All papers in Apr 2020. ";
    expect(after.attr("aria-label")).toContain(clause);
    expect(after.attr("aria-label")).toBe(before.attr("aria-label")!.replace("The line shows", `${clause}The line shows`));
  });

  it("reads 'no papers' for a window with none, in the figure and in the summary", () => {
    const empty = copyData((d) => { d.metrics.pace.leading.by_field.physics!.window = { k: 0, n: 0, share: 0, ci80: [0, 1] }; });
    const $e = dom(<PaceSmallMultiples data={empty} lang="en" />);
    expect($e("#pace-monthly > div.grid > div").eq(1).find("p span").last().text()).toBe(`A no papers · B ${data.metrics.pace.quotable["pace.all.by_field.physics.window"]}`);
    expect($e("#pace-monthly svg[role='img']").eq(1).attr("aria-label")).toContain("Leading journals: no papers in the 13 weeks to 16 Aug.");
  });

  it("draws no band for a series whose baseline has no papers", () => {
    const noBase = copyData((d) => { d.metrics.pace.all.by_field.chemistry!.baseline = { k: 0, n: 0, share: 0, ci80: [0, 1] }; });
    const svg = dom(<PaceSmallMultiples data={noBase} lang="en" />)("#pace-monthly svg[role='img']").eq(2);
    expect(svg.find("rect[fill='var(--ai)'][fill-opacity='0.16']")).toHaveLength(1);
    expect(svg.find("rect[fill='var(--ink)'][fill-opacity='0.16']")).toHaveLength(0);
  });

  it("shows a stale Pace with its note and the panels it has, and a missing Pace as the empty state alone", () => {
    const stale = dom(<PaceSmallMultiples data={copyData((d) => { d.metrics.status = "stale"; })} lang="en" />);
    expect(stale("#pace-monthly > figcaption [role='note']").text()).toBe("Today's Pace figures are not available. These are the latest ones we have.");
    expect(stale("#pace-monthly svg[role='img']")).toHaveLength(7);
    expect(dom(<PaceSmallMultiples data={data} lang="en" />)("[role='note']")).toHaveLength(0);
    const calm = dom(<PaceSmallMultiples data={copyData((d) => { d.metrics.status = "stale"; })} lang="en" staleNote={false} />);
    expect(calm("[role='note']")).toHaveLength(0);
    expect(calm("#pace-monthly svg[role='img']")).toHaveLength(7);
    expect(dom(<PaceStaleNote lang="en" />)("p[role='note']").text()).toBe("Today's Pace figures are not available. These are the latest ones we have.");
    expect(dom(<PaceStaleNote lang="zh" />)("p[role='note']").text()).toBe("今日無法取得進度數字，以下是我們手上最新的數字。");
    for (const missing of [
      copyData((d) => { d.metrics.status = "missing"; }),
      copyData((d) => { d.weeks = null; }),
      copyData((d) => { d.weeks!.weeks = []; }),
    ]) {
      const $m = dom(<PaceSmallMultiples data={missing} lang="en" />);
      expect($m.text()).toBe("The Pace history is not available yet.");
      expect($m("svg")).toHaveLength(0);
    }
  });

  it("shows an older edition as the weeks it knew: its axis ends at its own cutoff", () => {
    const old = sampleData("2026-10-12");
    const svg = dom(<PaceSmallMultiples data={old} lang="en" />)("#pace-monthly svg[role='img']").eq(0);
    expect(svg.attr("aria-label")).toContain("The line shows each month from 5 Jan 2015 to 4 Oct 2026.");
    const titles = svg.find("g[fill='transparent'] rect title");
    expect(titles.last().text()).toMatch(/^Sep 2026 /);
  });

  it("draws in Chinese with its own summary and labels", () => {
    const $z = dom(<PaceSmallMultiples data={data} lang="zh" />);
    expect($z("#pace-monthly svg[role='img']").eq(0).attr("aria-label")).toContain("數學。主要期刊：");
    expect($z("#pace-monthly > figcaption span").first().text()).toBe("各領域的進度 · 按月");
    expect($z("#pace-monthly ul").first().text()).toContain("B · 所有論文：衡量的是採用程度，不是發現");
  });
});

describe("PaceSmallMultiples, the newest 52 weeks", () => {
  const data = sampleData();
  const $ = dom(<PaceSmallMultiples data={data} lang="en" view="blocks" />);
  const panels = $("#pace-blocks svg[role='img']");

  it("draws 13 blocks of 4 weeks in each of the seven panels, never single weeks, and says why", () => {
    expect(panels).toHaveLength(7);
    for (let i = 0; i < 7; i++) expect(panels.eq(i).find("g[fill='transparent'] rect")).toHaveLength(13);
    const caption = $("#pace-blocks > figcaption");
    expect(caption.find("span").first().text()).toBe("The Pace by field · Newest 52 weeks, in blocks of 4 weeks");
    expect(caption.text()).toContain("in 13 blocks of 4 weeks. Single weeks are not shown");
    expect(panels.eq(0).attr("aria-label")).toContain("The line shows 13 blocks of 4 weeks from 13 Oct 2025 to 11 Oct 2026.");
  });

  it("titles each block with its first Monday and last Sunday, the newest ones provisional", () => {
    const titles = panels.eq(3).find("g[fill='transparent'] rect title");
    expect(titles.first().text()).toMatch(/^13 Oct to \d+ \w+ 2025: A /);
    expect(titles.last().text()).toMatch(/^\d+ \w+ to 11 Oct 2026 \(provisional\): A /);
    const provisional = titles.toArray().filter((el) => $(el).text().includes("(provisional)"));
    expect(provisional).toHaveLength(2);
  });

  it("marks only the markers that fall inside the 52 weeks, and uses its own ids", () => {
    expect(panels.eq(0).find("line[stroke-dasharray='2 2']")).toHaveLength(0);
    expect($("#pace-blocks > ul").length).toBe(1);
    expect(panels.eq(0).find("pattern#pace-blocks-mathematics-hatch")).toHaveLength(1);
    expect($("#pace-blocks-key-hatch")).toHaveLength(1);
  });

  it("hatches the provisional blocks and breaks a line where a block has no papers", () => {
    const hatch = panels.eq(0).find("rect[fill^='url(#pace-blocks-mathematics-hatch)']");
    expect(hatch).toHaveLength(1);
    const gap = copyData((d) => {
      for (const w of usedWeeks(d).slice(-32, -28)) {
        w.leading.physics = [0, 0];
        w.all.physics = [0, 0];
      }
    });
    const svg = dom(<PaceSmallMultiples data={gap} lang="en" view="blocks" />)("#pace-blocks svg[role='img']").eq(1);
    expect(svg.find("g[fill='transparent'] rect title").filter((_, el) => /: A no papers; B no papers$/.test(dom(<p />)(el).text()))).toHaveLength(1);
    expect(svg.find("path[stroke='var(--ai)'], circle[fill='var(--ai)']").length).toBeGreaterThanOrEqual(2);
  });
});

describe("PaceSmallMultiples, the figures a hover title would hold", () => {
  const data = sampleData();
  const $ = dom(<PaceSmallMultiples data={data} lang="en" figures />);
  const tables = $("#pace-monthly details");

  it("holds no table unless asked: the Monday panel is a glance", () => {
    expect(dom(<PaceSmallMultiples data={data} lang="en" />)("details, table")).toHaveLength(0);
    expect(dom(<MondayCharts data={data} lang="en" />)("details, table")).toHaveLength(0);
  });

  it("adds one closed table of figures under each of the seven panels, so that a touch or keyboard reader can open it", () => {
    expect(tables).toHaveLength(7);
    tables.each((i, el) => {
      expect($(el).attr("open"), `panel ${i}`).toBeUndefined();
      expect($(el).children().first().is("summary"), `panel ${i}`).toBe(true);
      expect($(el).children("summary").text()).toBe("Figures for each month, newest first");
      expect($(el).children("summary").hasClass("tap")).toBe(true);
      expect($(el).parent().find("svg[role='img']")).toHaveLength(1);
      expect($(el).find("caption").text()).toBe(FIELD_INFO[FIELDS[i]!].en);
    });
    expect($("#pace-monthly th[scope='col']").slice(0, 3).map((_, th) => $(th).text()).toArray()).toEqual([
      "Period", "A · Leading journals", "B · All papers",
    ]);
  });

  it("has a row for every month, newest first, each month's name a row header", () => {
    const rows = tables.eq(3).find("tbody tr");
    expect(rows).toHaveLength(142);
    expect(rows.first().find("th[scope='row']").text()).toBe("Oct 2026provisional");
    expect(rows.last().find("th[scope='row']").text()).toBe("Jan 2015");
    expect(rows.eq(2).find("th[scope='row']").text()).toBe("Aug 2026provisional");
    expect(rows.eq(3).find("th[scope='row']").text(), "July is firm").toBe("Jul 2026");
  });

  it("prints each month's figures as the hover title does: the same share and the same counts", () => {
    const series = paceSeries(data, "monthly")!;
    const svg = $("#pace-monthly svg[role='img']").eq(3);
    const titles = svg.find("g[fill='transparent'] rect title").map((_, t) => $(t).text()).toArray().reverse();
    const rows = tables.eq(3).find("tbody tr");
    series.buckets.slice().reverse().forEach((bucket, i) => {
      const cells = rows.eq(i).find("td");
      for (const [j, set] of ["leading", "all"].entries()) {
        const parts = figureParts(bucket[set as "leading" | "all"].biology);
        expect(cells.eq(j).text(), `${bucket.from} ${set}`).toBe(`${parts.share.en}${parts.counts === null ? "" : parts.counts.en}`);
        expect(titles[i], `${bucket.from} ${set}`).toContain(`${parts.share.en}${parts.counts === null ? "" : ` (${parts.counts.en})`}`);
      }
    });
    expect(rows.first().find("td").first().text()).toMatch(/^\d+\.\d%[\d,]+ of [\d,]+ papers$/);
  });

  it("reads 'no papers' in the table for a month with none, with no counts under it", () => {
    const gap = copyData((d) => { for (const w of d.weeks!.weeks) if (w.week_start.startsWith("2020-04")) { w.leading.humanities = [0, 0]; w.all.humanities = [0, 0]; } });
    const $g = dom(<PaceSmallMultiples data={gap} lang="en" figures />);
    const row = $g("#pace-monthly details").eq(6).find("tbody tr").filter((_, tr) => $g(tr).find("th").text() === "Apr 2020");
    expect(row.find("td").map((_, td) => $g(td).text()).toArray()).toEqual(["no papers", "no papers"]);
    expect(row.find("td span")).toHaveLength(0);
  });

  it("has a row for each of the 13 blocks, named by its weeks, and says so in its own words", () => {
    const $b = dom(<PaceSmallMultiples data={data} lang="en" view="blocks" figures />);
    const details = $b("#pace-blocks details");
    expect(details).toHaveLength(7);
    expect(details.first().children("summary").text()).toBe("Figures for each block of 4 weeks, newest first");
    const rows = details.first().find("tbody tr");
    expect(rows).toHaveLength(13);
    expect(rows.first().find("th").text()).toMatch(/^\d+ \w+ to 11 Oct 2026provisional$/);
    expect(rows.last().find("th").text()).toMatch(/^13 Oct to \d+ \w+ 2025$/);
  });

  it("draws in Chinese: its summary, headers, months and provisional mark", () => {
    const $z = dom(<PaceSmallMultiples data={data} lang="zh" figures />);
    const first = $z("#pace-monthly details").first();
    expect(first.children("summary").text()).toBe("每月的數字，最新的排在最前面");
    expect(first.find("thead th").map((_, th) => $z(th).text()).toArray()).toEqual(["期間", "A · 主要期刊", "B · 所有論文"]);
    expect(first.find("tbody tr").first().find("th").text()).toBe("2026 年 10 月暫定");
    expect(first.find("tbody tr").first().find("td").first().text()).toMatch(/^\d+\.\d%[\d,]+ 篇中有 [\d,]+ 篇$/);
  });
});

describe("PaceSmallMultiples, what the drawing is made of", () => {
  const data = sampleData();
  const panelOf = (d: ChartData, i: number, view: "monthly" | "blocks" = "monthly") =>
    dom(<PaceSmallMultiples data={d} lang="en" view={view} />)(`#pace-${view} svg[role='img']`).eq(i);

  it("draws the baseline band between the two bounds of the interval, and at least two units thick when the interval is a hairline", () => {
    const y = yScale(0.1);
    const $w = dom(<svg><BaselineBand lo={0.02} hi={0.05} y={y} stroke="var(--ai)" /></svg>);
    const wide = $w("rect");
    expect(Number(wide.attr("y"))).toBe(r2(y(0.05)));
    expect(Number(wide.attr("height"))).toBeCloseTo(r2(y(0.02)) - r2(y(0.05)), 1);
    expect(Number(wide.attr("height"))).toBeGreaterThan(30);
    expect($w("line").map((_, l) => Number($w(l).attr("y1"))).toArray()).toEqual([r2(y(0.05)), r2(y(0.02))]);
    const hair = dom(<svg><BaselineBand lo={0.03} hi={0.0301} y={y} stroke="var(--ai)" /></svg>)("rect");
    expect(Number(hair.attr("height"))).toBe(2);
    expect(Number(hair.attr("y")) + 1).toBeCloseTo((y(0.03) + y(0.0301)) / 2, 1);
  });

  it("draws each panel's two bands from the lower and the upper bound of its own baseline interval, on the panel's own scale", () => {
    const d = copyData((x) => {
      x.metrics.pace.leading.by_field.mathematics!.baseline.ci80 = [0.004, 0.02];
      x.metrics.pace.all.by_field.mathematics!.baseline.ci80 = [0.001, 0.008];
    });
    const series = paceSeries(d, "monthly")!;
    const shares = [...series.buckets.map((b) => shareOf(b.leading.mathematics)), ...series.buckets.map((b) => shareOf(b.all.mathematics))];
    const top = niceMax(Math.max(0, 0.02, 0.008, ...shares.filter((v): v is number => v !== null)));
    const y = yScale(top);
    const svg = panelOf(d, 0);
    const a = svg.find("rect[fill='var(--ai)'][fill-opacity='0.16']");
    const b = svg.find("rect[fill='var(--ink)'][fill-opacity='0.16']");
    expect(Number(a.attr("y"))).toBeCloseTo(y(0.02), 1);
    expect(Number(a.attr("y")) + Number(a.attr("height"))).toBeCloseTo(y(0.004), 1);
    expect(Number(b.attr("y"))).toBeCloseTo(y(0.008), 1);
    expect(Number(b.attr("y")) + Number(b.attr("height"))).toBeCloseTo(y(0.001), 1);
    expect(Number(a.attr("height"))).toBeGreaterThan(2);
  });

  it("lets either band's upper bound set the panel's top, so that a band is never clipped above the plot", () => {
    for (const [series, other] of [["all", "leading"], ["leading", "all"]] as const) {
      const d = copyData((x) => {
        x.metrics.pace[series].by_field.mathematics!.baseline.ci80 = [0.2, 0.6];
        x.metrics.pace[other].by_field.mathematics!.baseline.ci80 = [0.0001, 0.0002];
      });
      const band = panelOf(d, 0).find(`rect[fill='${series === "all" ? "var(--ink)" : "var(--ai)"}'][fill-opacity='0.16']`);
      const y = yScale(niceMax(0.6));
      expect(Number(band.attr("y")), `${series}'s band top`).toBeCloseTo(y(0.6), 1);
      expect(Number(band.attr("y")), `${series}'s band stays in the plot`).toBeGreaterThanOrEqual(M.t);
    }
  });

  it("draws the band of a baseline of one paper, which is a wide interval and not nothing", () => {
    const d = copyData((x) => {
      x.metrics.pace.leading.by_field.chemistry!.baseline = { k: 0, n: 1, share: 0, ci80: [0, 0.6216] };
      x.metrics.pace.all.by_field.chemistry!.baseline = { k: 1, n: 1, share: 1, ci80: [0.3784, 1] };
    });
    const svg = panelOf(d, 2);
    expect(svg.find("rect[fill='var(--ai)'][fill-opacity='0.16']")).toHaveLength(1);
    expect(svg.find("rect[fill='var(--ink)'][fill-opacity='0.16']")).toHaveLength(1);
    // A baseline of no paper has no band, as before.
    const none = copyData((x) => {
      x.metrics.pace.leading.by_field.chemistry!.baseline = { k: 0, n: 0, share: 0, ci80: [0, 1] };
      x.metrics.pace.all.by_field.chemistry!.baseline = { k: 0, n: 0, share: 0, ci80: [0, 1] };
    });
    const bare = panelOf(none, 2);
    expect(bare.find("rect[fill='var(--ai)'][fill-opacity='0.16']")).toHaveLength(0);
    expect(bare.find("rect[fill='var(--ink)'][fill-opacity='0.16']")).toHaveLength(0);
  });

  it("leaves the two letters at their points when those are exactly one gap apart (12 units), and pushes them apart only below that", () => {
    // At a top of 0.5 a share of 1/19 stands exactly 12 units above a share of nothing: the smallest gap that needs no push.
    const y = yScale(0.5);
    expect(y(0) - y(1 / 19), "the plot is 114 units tall, so 1/19 of a top of 0.5 stands 114 x (1/19) / 0.5 = 12 units above nothing").toBe(12);
    const d = copyData((x) => {
      const used = usedWeeks(x);
      for (const w of x.weeks!.weeks) { w.leading.physics = [0, 0]; w.all.physics = [0, 0]; }
      used.at(-4)!.leading.physics = [0, 19]; // the newest 4-week block: A at nothing, B at 1 of 19 ...
      used.at(-4)!.all.physics = [1, 19];
      used.at(-8)!.all.physics = [4, 10]; // ... and an earlier block of B that sets the panel's top at 0.5
    });
    const svg = panelOf(d, 1, "blocks");
    const yOf = (text: string) => Number(svg.find("text").filter((_, el) => dom(<p />)(el).text() === text).attr("y"));
    expect(yOf("A"), "A stays at its own point").toBe(r2(y(0) + 4));
    expect(yOf("B"), "B stays at its own point").toBe(r2(y(1 / 19) + 4));
  });

  it("keeps the two series' letters apart when the series end together, and inside the plot", () => {
    const together = copyData((x) => { for (const w of x.weeks!.weeks) w.all.physics = [...w.leading.physics!] as [number, number]; });
    const svg = panelOf(together, 1);
    const yOf = (text: string) => Number(svg.find("text").filter((_, el) => dom(<p />)(el).text() === text).attr("y"));
    const letters = { a: yOf("A"), b: yOf("B") };
    expect(Math.abs(letters.a - letters.b)).toBeGreaterThanOrEqual(12);
    expect(Math.min(letters.a, letters.b)).toBeGreaterThan(M.t);
    expect(Math.max(letters.a, letters.b)).toBeLessThanOrEqual(PLOT_BOTTOM);
    const apart = panelOf(data, 0);
    const gapOf = (sv: typeof apart) => {
      const ys = ["A", "B"].map((t) => Number(sv.find("text").filter((_, el) => dom(<p />)(el).text() === t).attr("y")));
      return Math.abs(ys[0]! - ys[1]!);
    };
    expect(gapOf(apart), "series far apart keep their own places").toBeGreaterThan(12);
  });

  it("keeps the letters inside the plot even when both series end at nothing", () => {
    const zero = copyData((x) => { for (const w of x.weeks!.weeks.slice(-6)) { w.leading.physics = [0, 5]; w.all.physics = [0, 5]; } });
    const svg = panelOf(zero, 1);
    const ys = ["A", "B"].map((t) => Number(svg.find("text").filter((_, el) => dom(<p />)(el).text() === t).attr("y")));
    expect(Math.abs(ys[0]! - ys[1]!)).toBeGreaterThanOrEqual(12);
    expect(Math.max(...ys)).toBeLessThanOrEqual(PLOT_BOTTOM);
  });

  it("marks the week that starts on `provisional_from` provisional when the state flags no week, and not the week before it", () => {
    const d = copyData((x) => { for (const w of x.weeks!.weeks) w.provisional = false; x.metrics.pace.provisional_from = "2026-08-31"; });
    const month = (m: string) => paceSeries(d, "monthly")!.buckets.find((b) => b.from.startsWith(m))!;
    expect(month("2026-08").provisional, "August's last week starts on provisional_from").toBe(true);
    expect(month("2026-07").provisional).toBe(false);
    const e = copyData((x) => { for (const w of x.weeks!.weeks) w.provisional = false; x.metrics.pace.provisional_from = "2026-09-07"; });
    const blocks = paceSeries(e, "blocks")!.buckets;
    const holding = blocks.find((b) => b.from <= "2026-09-07" && "2026-09-07" <= b.to)!;
    expect(holding.to, "the block ends on the week that starts on provisional_from").toBe("2026-09-13");
    expect(holding.provisional).toBe(true);
    expect(blocks[blocks.indexOf(holding) - 1]!.provisional).toBe(false);
  });

  it("gives a hover column at least one unit of width, however short the bucket", () => {
    const m = dom(<svg><HoverColumns columns={[{ x1: 10, x2: 10.2, title: "thin" }, { x1: 20, x2: 30, title: "wide" }]} /></svg>)("rect");
    expect(m.eq(0).attr("width")).toBe("1");
    expect(m.eq(1).attr("width")).toBe("10");
    expect(m.eq(0).find("title").text()).toBe("thin");
  });
});

describe("a weekly state with a hole never reaches a chart", () => {
  it("is left out by the loader (its schema asks for every week), so the Pace reads as not loaded and the charts say so", () => {
    const dir = copyContent();
    const file = path.join(dir, "state", "pace-weekly.json");
    const state = JSON.parse(fs.readFileSync(file, "utf8")) as { weeks: { week_start: string }[] };
    state.weeks.splice(state.weeks.findIndex((w) => w.week_start === "2026-05-25"), 1);
    fs.writeFileSync(file, JSON.stringify(state));
    const lines: string[] = [];
    const content = loadContent(dir, { fresh: true, log: (line: string) => lines.push(line) });
    expect(content.pace).toBeNull();
    expect(lines.join("\n")).toContain("skipped state/pace-weekly.json (SCHEMA)");
    const holed = chartDataFor(content, null)!;
    expect(holed.weeks).toBeNull();
    expect(paceAvailable(holed)).toBe(false);
    const $ = dom(<TrendsPage data={holed} lang="en" />);
    expect($("#pace-monthly, #pace-blocks, #pace svg")).toHaveLength(0);
    expect($("#pace").text()).toContain("The Pace history is not available yet.");
    expect($("#landmarks svg[role='img'], #hold svg[role='img']")).toHaveLength(2);
  });
});

describe("the charts over the real content folder", () => {
  // `content/` is rewritten by every morning's run, so nothing here depends on its figures or on its Pace being `ok`: the page renders
  // for any state the folder can be in, with the panels when the Pace can be drawn and its empty state when it cannot.
  it("renders the Trends page and the Monday panel for whatever the newest metrics file is, with figures that are its own quotable ones", () => {
    const real = chartDataFor(REAL, null);
    if (real === null) {
      expect(dom(<TrendsPage data={null} lang="en" />)("p").last().text()).toBe("The Pace history is not available yet.");
      return;
    }
    const drawn = paceAvailable(real);
    const $ = dom(<TrendsPage data={real} lang="en" />);
    expect($("h1")).toHaveLength(1);
    expect($("#pace-monthly svg[role='img']")).toHaveLength(drawn ? 7 : 0);
    expect($("#pace-blocks svg[role='img']")).toHaveLength(drawn ? 7 : 0);
    expect($("#landmarks svg[role='img'], #hold svg[role='img']")).toHaveLength(2);
    expect($("p[data-counter='erdos_ai']")).toHaveLength(1);
    expect(dom(<MondayCharts data={real} lang="en" />)("section.night")).toHaveLength(1);
    if (!drawn) return;
    for (const field of FIELDS) {
      const w = real.metrics.pace.leading.by_field[field]!.window;
      const quoted = real.metrics.pace.quotable[`pace.leading.by_field.${field}.window`];
      if (quoted === undefined) expect(w.n, field).toBe(0);
      else expect(figureOf(w, "en"), field).toBe(quoted);
    }
  });
});

// ── LandmarkBars ──────────────────────────────────────────────────────────────────────────────────

describe("LandmarkBars", () => {
  const data = sampleData();

  it("draws a row for every year from 2015 to the edition's year, oldest first, an empty year reading 0 of 0", () => {
    const $ = dom(<LandmarkBars data={data} lang="en" />);
    const rows = $("#landmarks svg[role='img'] > g");
    expect(rows).toHaveLength(12);
    expect(rows.map((_, g) => $(g).find("text").first().text()).toArray()).toEqual(
      ["2015", "2016", "2017", "2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026"],
    );
    expect(rows.map((_, g) => $(g).find("text").last().text()).toArray()).toEqual([...Array(11).fill("0 of 0"), "1 of 2"]);
    expect($("#landmarks figcaption > span").first().text()).toBe("AI's share of the Landmarks");
    expect($("#landmarks figcaption").text()).toContain("1 of 2 in 2026 so far, against no Landmarks in 2015 to 2019");
    expect($("#landmarks figcaption").text()).toContain("These are counts of our own picks, not a verdict.");
  });

  it("names the svg by a summary with every year, and keys filled against outlined", () => {
    const $ = dom(<LandmarkBars data={data} lang="en" />);
    const label = $("#landmarks svg[role='img']").attr("aria-label")!;
    expect(label.startsWith("Landmarks with an AI role among all Landmarks, by year, oldest first. 2015: 0 of 0; 2016: 0 of 0;")).toBe(true);
    expect(label).toContain("2026: 1 of 2.");
    const key = $("#landmarks ul").text();
    expect(key).toContain("With an AI role");
    expect(key).toContain("Without an AI role");
  });

  it("draws bars to one scale, filled for the AI part and outlined for the rest, with the counts and a caption of two counts", () => {
    const counts = copyData((d) => {
      d.metrics.landmarks.by_year = [
        { year: 2015, ai: 1, all: 10 }, { year: 2016, ai: 3, all: 36 }, { year: 2024, ai: 0, all: 4 }, { year: 2026, ai: 5, all: 9 },
      ];
      d.metrics.landmarks.baseline = { ai: 4, all: 46 };
    });
    const $ = dom(<LandmarkBars data={counts} lang="en" />);
    const rows = $("#landmarks svg[role='img'] > g");
    expect(rows).toHaveLength(12);
    const widest = 36;
    const filled = (g: number) => Number(rows.eq(g).find("rect[fill='var(--ai)']").attr("width") ?? 0);
    const outlined = (g: number) => Number(rows.eq(g).find("rect[fill='var(--bg)']").attr("width") ?? 0);
    const max = PLOT_W - 56;
    expect(outlined(1)).toBeCloseTo(max, 1);
    expect(filled(1)).toBeCloseTo((3 / widest) * max, 1);
    expect(outlined(11)).toBeCloseTo((9 / widest) * max, 1);
    expect(filled(11)).toBeCloseTo((5 / widest) * max, 1);
    expect(filled(9)).toBe(0);
    expect(outlined(9)).toBeCloseTo((4 / widest) * max, 1);
    expect(rows.eq(3).find("text").last().text()).toBe("0 of 0");
    expect(rows.eq(3).find("rect[fill='var(--ai)'], rect[fill='var(--bg)']")).toHaveLength(0);
    expect(rows.eq(0).find("text").last().text()).toBe("1 of 10");
    expect($("#landmarks figcaption").text()).toContain("5 of 9 in 2026 so far, against 4 of 46 in 2015 to 2019");
    expect($("#landmarks svg[role='img']").attr("aria-label")).toContain("5 of 9 in 2026 so far, against 4 of 46 in 2015 to 2019.");
  });

  it("draws a year the stored file lacks as 0 of 0 and ignores a row past the edition's year", () => {
    const gappy = copyData((d) => {
      d.metrics.landmarks.by_year = [{ year: 2015, ai: 0, all: 2 }, { year: 2019, ai: 1, all: 3 }, { year: 2027, ai: 9, all: 9 }];
      d.metrics.landmarks.baseline = { ai: 1, all: 5 };
    });
    const rows = landmarkRows(gappy.metrics.landmarks.by_year, 2026);
    expect(rows.map((r) => r.year)).toEqual([2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]);
    expect(rows[1]).toEqual({ year: 2016, ai: 0, all: 0 });
    expect(rows.some((r) => r.ai === 9)).toBe(false);
    const $ = dom(<LandmarkBars data={gappy} lang="en" />);
    expect($("#landmarks svg[role='img'] > g").eq(1).find("text").last().text()).toBe("0 of 0");
    expect($("#landmarks figcaption").text()).toContain("No Landmarks in 2026 so far, against 1 of 5 in 2015 to 2019");
  });

  it("draws bars of nothing when no year has a Landmark, and reads the edition's year from its date", () => {
    const none = copyData((d) => { d.metrics.landmarks.by_year = []; d.metrics.landmarks.baseline = { ai: 0, all: 0 }; });
    const $ = dom(<LandmarkBars data={none} lang="en" />);
    expect($("#landmarks svg[role='img'] > g rect[fill='var(--ai)'], #landmarks svg[role='img'] > g rect[fill='var(--bg)']")).toHaveLength(0);
    expect($("#landmarks figcaption").text()).toContain("No Landmarks in 2026 so far or in 2015 to 2019");
    const older = dom(<LandmarkBars data={copyData((d) => { d.metrics.date = "2025-03-03"; })} lang="en" />);
    expect(older("#landmarks svg[role='img'] > g")).toHaveLength(11);
  });

  it("takes a title of null for a page whose own heading names it, and draws in Chinese", () => {
    expect(dom(<LandmarkBars data={data} lang="en" title={null} />)("#landmarks figcaption > span").first().text()).toBe(pageText("charts.landmarksCaption", "en"));
    const $z = dom(<LandmarkBars data={data} lang="zh" />);
    expect($z("#landmarks figcaption > span").first().text()).toBe("里程碑發現中的 AI 比例");
    expect($z("#landmarks svg[role='img'] > g").last().find("text").last().text()).toBe("2 項中有 1 項");
  });
});

// ── HoldBar ───────────────────────────────────────────────────────────────────────────────────────

describe("HoldBar", () => {
  const sample = sampleData();

  it("shows the sample's empty, too-few hold rate as an outline, 'too few to judge yet' and three zero counts", () => {
    const $ = dom(<HoldBar data={sample} lang="en" />);
    expect(sample.metrics.hold).toEqual({ cases: 0, held: 0, fell: 0, open: 0, too_few: true });
    expect($("#hold svg[role='img'] rect[stroke-dasharray='4 3']")).toHaveLength(1);
    expect($("#hold svg[role='img'] rect[fill='var(--rung-4)'], #hold svg[role='img'] rect[fill='var(--fell)']")).toHaveLength(0);
    expect($("#hold [role='note']").text()).toBe("too few to judge yet");
    expect($("#hold ul li").map((_, li) => $(li).text()).toArray()).toEqual(["Held up0", "Fell0", "Still open0"]);
    expect($("#hold svg[role='img']").attr("aria-label")).toBe(
      `${holdSummary({ cases: 0, held: 0, fell: 0, open: 0 }, 182).en} Too few to judge yet.`,
    );
    expect($("#hold figcaption > span").first().text()).toBe("The Hold rate");
  });

  it("draws held, fell and open as one stacked bar in proportion to the counts, with no too-few note once the cases are enough", () => {
    const judged = copyData((d) => { d.metrics.hold = { cases: 23, held: 15, fell: 3, open: 5, too_few: false }; });
    const $ = dom(<HoldBar data={judged} lang="en" />);
    const rects = $("#hold svg[role='img'] rect");
    expect(rects).toHaveLength(3);
    const widths = rects.map((_, r) => Number($(r).attr("width"))).toArray();
    expect(widths[0]).toBeCloseTo((15 / 23) * PLOT_W, 1);
    expect(widths[1]).toBeCloseTo((3 / 23) * PLOT_W, 1);
    expect(widths[2]).toBeCloseTo((5 / 23) * PLOT_W, 1);
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(PLOT_W, 0);
    expect(rects.eq(0).attr("fill")).toBe("var(--rung-4)");
    expect(rects.eq(1).attr("fill")).toBe("var(--fell)");
    expect(rects.eq(2).attr("fill")).toBe("var(--bg)");
    expect(rects.map((_, r) => $(r).find("title").text()).toArray()).toEqual(["Held up: 15", "Fell: 3", "Still open: 5"]);
    expect($("#hold ul li").map((_, li) => $(li).text()).toArray()).toEqual(["Held up15", "Fell3", "Still open5"]);
    expect($("#hold [role='note']")).toHaveLength(0);
    expect($("#hold").text()).not.toMatch(/too few/i);
    expect($("#hold svg[role='img']").attr("aria-label")).toBe("Of 23 AI claims first briefed at least 182 days ago, 15 held up, 3 fell and 5 are still open.");
  });

  it("draws its counts and still says too few while the cases are fewer than the minimum", () => {
    const few = copyData((d) => { d.metrics.hold = { cases: 12, held: 7, fell: 1, open: 4, too_few: true }; });
    const $ = dom(<HoldBar data={few} lang="en" />);
    expect($("#hold svg[role='img'] rect")).toHaveLength(3);
    expect($("#hold [role='note']").text()).toBe("too few to judge yet");
    expect($("#hold svg[role='img']").attr("aria-label")!.endsWith("Too few to judge yet.")).toBe(true);
  });

  it("leaves out a part of no cases from the bar but keeps it in the key, and reads the days from config", () => {
    const noFalls = copyData((d) => { d.metrics.hold = { cases: 40, held: 30, fell: 0, open: 10, too_few: false }; d.settings.holdAfterDays = 91; });
    const $ = dom(<HoldBar data={noFalls} lang="en" />);
    expect($("#hold svg[role='img'] rect")).toHaveLength(2);
    expect($("#hold ul li")).toHaveLength(3);
    expect($("#hold svg[role='img']").attr("aria-label")).toContain("at least 91 days ago");
  });

  it("takes a title of null and draws in Chinese", () => {
    expect(dom(<HoldBar data={sample} lang="en" title={null} />)("#hold figcaption > span").first().text()).toBe(pageText("charts.holdCaption", "en"));
    const $z = dom(<HoldBar data={copyData((d) => { d.metrics.hold = { cases: 5, held: 3, fell: 1, open: 1, too_few: true }; })} lang="zh" />);
    expect($z("#hold figcaption > span").first().text()).toBe("經得起檢驗的比率");
    expect($z("#hold ul li").first().text()).toBe("經得起檢驗3");
    expect($z("#hold [role='note']").text()).toBe("案例太少，尚無法判斷");
  });
});

// ── CounterRows ───────────────────────────────────────────────────────────────────────────────────

describe("CounterRows", () => {
  const data = sampleData();
  const rowText = ($: ReturnType<typeof dom>, id: string) => $(`[data-counter='${id}']`).text();

  it("lists the counters of config in order, leaving out erdos_ai on the Monday panel", () => {
    const $ = dom(<CounterRows data={data} lang="en" />);
    expect($("li[data-counter]").map((_, li) => $(li).attr("data-counter")).toArray()).toEqual([
      "mathlib_theorems", "ai_drugs", "pdb_structures", "ai_retractions", "full_bibles", "ancient_texts_ai",
    ]);
    expect($("[data-counter='erdos_ai']")).toHaveLength(0);
    expect($.text()).not.toContain("Erdős");
    expect($("#counters > p").first().text()).toBe("Counters");
  });

  it("prints each counter's value, unit, date and a link to its own primary record", () => {
    const $ = dom(<CounterRows data={data} lang="en" />);
    expect(rowText($, "mathlib_theorems")).toBe("Theorems formalised in Lean's mathlib109,200 theoremsas of 12 Oct 2026Source: mathlib.org");
    const link = $("[data-counter='mathlib_theorems'] a");
    expect(link.attr("href")).toBe("https://mathlib.org/mathlib_stats.html");
    expect(link.attr("rel")).toBe("noopener noreferrer");
    expect(rowText($, "ancient_texts_ai")).toContain("1 findings");
    expect(rowText($, "ancient_texts_ai")).toContain("as of 17 Oct 2026");
  });

  it("shows the drug counter as its phases and approvals, and the structure and retraction counters with last year beside this year", () => {
    const $ = dom(<CounterRows data={data} lang="en" />);
    expect(rowText($, "ai_drugs")).toContain("23 drugs");
    expect(rowText($, "ai_drugs")).toContain("Phase 1: 14Phase 2: 7Phase 3: 2Approved: 0");
    expect(rowText($, "pdb_structures")).toContain("13,200 structures");
    expect(rowText($, "pdb_structures")).toContain("2025: 17,4002026: 13,200");
    expect(rowText($, "ai_retractions")).toContain("2025: 6102026: 780");
  });

  it("says 'No reading yet' for a missing counter, with no value, unit or date", () => {
    const $ = dom(<CounterRows data={data} lang="en" />);
    expect(rowText($, "full_bibles")).toBe("Languages that gained a full BibleNo reading yetSource: wycliffe.net");
    const absent = copyData((d) => { d.metrics.counters = d.metrics.counters.filter((c) => c.id !== "ai_drugs"); });
    expect(rowText(dom(<CounterRows data={absent} lang="en" />), "ai_drugs")).toContain("No reading yet");
  });

  it("shows the Bible counter with the language count and the total its figure gives", () => {
    const bibles = copyData((d) => {
      const r = d.metrics.counters.find((c) => c.id === "full_bibles")!;
      Object.assign(r, { value: 20, as_of: "2025-08-01", status: "ok", breakdown: [{ key: "total", value: 776 }] });
    });
    const $ = dom(<CounterRows data={bibles} lang="en" />);
    expect(rowText($, "full_bibles")).toContain("20 languages");
    expect(rowText($, "full_bibles")).toContain("Total: 776");
    expect(rowText($, "full_bibles")).toContain("as of 1 Aug 2025");
  });

  it("says a stale counter is stale and keeps its last value and date", () => {
    const stale = copyData((d) => { d.metrics.counters.find((c) => c.id === "ai_drugs")!.status = "stale"; });
    const $ = dom(<CounterRows data={stale} lang="en" />);
    expect($("[data-counter='ai_drugs'] [role='note']").text()).toBe("Showing the last reading");
    expect(rowText($, "ai_drugs")).toContain("23 drugs");
    expect(rowText($, "ai_drugs")).toContain("as of 12 Oct 2026");
    expect($("[role='note']")).toHaveLength(1);
  });

  it("labels a breakdown key from lib/page-text.ts, shows a year as itself and leaves out any other key", () => {
    const odd = copyData((d) => {
      d.metrics.counters.find((c) => c.id === "ai_drugs")!.breakdown = [
        { key: "1", value: 1 }, { key: "weird", value: 99 }, { key: "2024", value: 2 }, { key: "total", value: 3 },
      ];
    });
    const $ = dom(<CounterRows data={odd} lang="en" />);
    expect(rowText($, "ai_drugs")).toContain("Phase 1: 12024: 2Total: 3");
    expect(rowText($, "ai_drugs")).not.toContain("99");
    expect(breakdownLabel("weird")).toBeNull();
    for (const d of SAMPLE.metrics) for (const c of d.counters) for (const row of c.breakdown) expect(breakdownLabel(row.key), `${c.id} ${row.key}`).not.toBeNull();
  });

  it("shows the frozen counter as a dated line from the config's figure when asked, and as no row", () => {
    const $ = dom(<CounterRows data={data} lang="en" frozen="line" />);
    const line = $("p[data-counter='erdos_ai']");
    expect(line).toHaveLength(1);
    expect(line.text()).toBe("Erdős problems solved with AI credit: 69 problems, as of 2026-06-30; its source is no longer updated · Source");
    expect(line.find("a").attr("href")).toBe("https://github.com/teorth/erdosproblems/wiki/AI-contributions-to-Erd%C5%91s-problems");
    expect($("li[data-counter]")).toHaveLength(6);
    // The sample's own reading of it (a Monday's, never below the config's 69) is not shown while the config holds a figure.
    const reading = data.metrics.counters.find((c) => c.id === "erdos_ai")!;
    expect(reading.value).not.toBe(69);
    expect($.text()).not.toContain(`${reading.value} problems`);
  });

  it("falls back to the reading for the frozen line when the config holds no figure, and says so when neither does", () => {
    const fallback = copyData((d) => { const c = d.counters.find((x) => x.id === "erdos_ai")!; (c as { value: number | null }).value = null; (c as { as_of: string | null }).as_of = null; });
    const reading = data.metrics.counters.find((c) => c.id === "erdos_ai")!;
    expect(dom(<CounterRows data={fallback} lang="en" frozen="line" />)("p[data-counter='erdos_ai']").text()).toContain(`${reading.value} problems, as of ${reading.as_of}; its source is no longer updated`);
    const neither = copyData((d) => {
      const c = d.counters.find((x) => x.id === "erdos_ai")! as { value: number | null; as_of: string | null };
      c.value = null;
      c.as_of = null;
      d.metrics.counters = d.metrics.counters.filter((r) => r.id !== "erdos_ai");
    });
    expect(dom(<CounterRows data={neither} lang="en" frozen="line" />)("p[data-counter='erdos_ai']").text()).toContain("No reading yet");
  });

  it("draws in Chinese with the Chinese labels and colon", () => {
    const $ = dom(<CounterRows data={data} lang="zh" frozen="line" />);
    expect(rowText($, "ai_drugs")).toContain("臨床第 1 期：14");
    expect(rowText($, "ai_drugs")).toContain("23 種藥物");
    expect(rowText($, "full_bibles")).toContain("尚無讀數");
    expect($("p[data-counter='erdos_ai']").text()).toContain("69 個問題，截至 2026-06-30；其資料來源已不再更新");
    expect($("#counters > p").first().text()).toBe("累計數字");
  });

  it("takes a title of null", () => {
    expect(dom(<CounterRows data={data} lang="en" title={null} />)("#counters > p")).toHaveLength(0);
  });

  it("links the reading's own address when it is safe, else the config counter's, and prints the host of the one it links", () => {
    const own = copyData((d) => { d.metrics.counters.find((c) => c.id === "ai_drugs")!.source_url = "https://example.org/own/record"; });
    const link = dom(<CounterRows data={own} lang="en" />)("[data-counter='ai_drugs'] a");
    expect(link.attr("href")).toBe("https://example.org/own/record");
    expect(link.text()).toBe("example.org");
    const configUrl = data.counters.find((c) => c.id === "ai_drugs")!.source_url;
    expect(dom(<CounterRows data={data} lang="en" />)("[data-counter='ai_drugs'] a").attr("href")).toBe(configUrl);
  });

  it("falls back to the config counter's link, and prints no host from an address the link renderer refuses", () => {
    const configUrl = data.counters.find((c) => c.id === "ai_drugs")!.source_url;
    const configHost = new URL(configUrl).host;
    const refused = [
      "not a url", "javascript:alert(1)", "data:text/html,hello", "http://insecure.example/record", "https://user:pw@evil.example/record",
      "ftp://files.example/record", `https://long.example/${"a".repeat(2100)}`, "https://evil.example@evil2.example:99999/x",
    ];
    for (const bad of refused) {
      const d = copyData((x) => { x.metrics.counters.find((c) => c.id === "ai_drugs")!.source_url = bad; });
      const markup = html(<CounterRows data={d} lang="en" />);
      const $ = dom(<CounterRows data={d} lang="en" />);
      const row = $("[data-counter='ai_drugs']");
      expect(row.find("a").attr("href"), bad).toBe(configUrl);
      expect(row.text(), bad).toContain(`Source: ${configHost}`);
      expect(row.text(), bad).not.toContain("Source: Source");
      for (const host of ["evil.example", "evil2.example", "insecure.example", "files.example", "long.example"]) expect(markup, `${bad} ${host}`).not.toContain(host);
      expect(markup, bad).not.toMatch(/javascript:|data:text/);
    }
  });

  it("shows no source part and no empty line when neither address is safe, and still the value and the date", () => {
    const d = copyData((x) => {
      x.metrics.counters.find((c) => c.id === "ai_drugs")!.source_url = "javascript:alert(1)";
      (x.counters.find((c) => c.id === "ai_drugs")! as { source_url: string }).source_url = "http://insecure.example/";
    });
    const $ = dom(<CounterRows data={d} lang="en" />);
    const row = $("[data-counter='ai_drugs']");
    expect(row.find("a")).toHaveLength(0);
    expect(row.text()).not.toContain("Source");
    expect(row.text()).not.toContain("insecure.example");
    expect(row.text()).toContain("23 drugs");
    expect(row.text()).toContain("as of 12 Oct 2026");
    const none = copyData((x) => {
      x.metrics.counters = x.metrics.counters.filter((c) => c.id !== "ai_drugs");
      (x.counters.find((c) => c.id === "ai_drugs")! as { source_url: string }).source_url = "http://insecure.example/";
    });
    const $n = dom(<CounterRows data={none} lang="en" />);
    expect($n("[data-counter='ai_drugs'] p")).toHaveLength(2);
    expect($n("[data-counter='ai_drugs'] p").filter((_, p) => $n(p).text() === "")).toHaveLength(0);
    expect($n("[data-counter='ai_drugs']").text()).toContain("No reading yet");
  });
});

// ── MondayCharts ──────────────────────────────────────────────────────────────────────────────────

describe("MondayCharts", () => {
  const data = sampleData();
  const $ = dom(<MondayCharts data={data} lang="en" />);

  it("is the one dark panel: a labelled night section at the 640 px column's width (A.6) with 24 px padding, not the 960 px of the charts on paper", () => {
    const root = $("section").first();
    expect(root.hasClass("night")).toBe(true);
    expect(root.hasClass("night-panel")).toBe(true);
    expect(root.hasClass("column")).toBe(true);
    expect(root.hasClass("wide")).toBe(false);
    expect(root.attr("aria-label")).toBe("The charts");
    expect($("section")).toHaveLength(1);
  });

  it("holds A and B monthly, then C, D and the counters, in that order, and leaves out erdos_ai", () => {
    const ids = $("section > figure, section > div#counters").map((_, el) => $(el).attr("id")).toArray();
    expect(ids).toEqual(["pace-monthly", "landmarks", "hold", "counters"]);
    expect($("#pace-monthly svg[role='img']")).toHaveLength(7);
    expect($("[data-counter='erdos_ai']")).toHaveLength(0);
    expect($("li[data-counter]")).toHaveLength(6);
    expect($("#pace-blocks")).toHaveLength(0);
  });

  it("names every chart by a text summary and shows a caption for each", () => {
    const labelled = $("svg[role='img']");
    expect(labelled).toHaveLength(9);
    labelled.each((_, svg) => expect($(svg).attr("aria-label")!.length).toBeGreaterThan(40));
    expect($("figure")).toHaveLength(3);
    $("figure").each((_, fig) => expect($(fig).find("figcaption").text().length).toBeGreaterThan(40));
    expect($("svg[aria-hidden='true']").length).toBeGreaterThan(0);
  });

  it("names no colour, marks nothing as counted and has no heading of its own", () => {
    const markup = html(<MondayCharts data={data} lang="en" />);
    expect(markup).not.toMatch(/(?<!url\()#[0-9a-fA-F]{3,8}\b/);
    expect(markup).not.toMatch(/rgb\(|hsl\(|style=/);
    expect(markup).not.toContain("data-words");
    expect($("h1, h2, h3, h4")).toHaveLength(0);
  });

  it("shows the empty state in the panel when the Pace is missing, with C, D and the counters still drawn", () => {
    const noPace = copyData((d) => { d.metrics.status = "missing"; d.weeks = null; });
    const $n = dom(<MondayCharts data={noPace} lang="en" />);
    expect($n("section > p").first().text()).toBe("The Pace history is not available yet.");
    expect($n("#pace-monthly")).toHaveLength(0);
    expect($n("#landmarks")).toHaveLength(1);
    expect($n("#hold")).toHaveLength(1);
    expect($n("#counters")).toHaveLength(1);
  });

  it("draws a stale Pace with its note and the counters with a stale one, all in the panel", () => {
    const stale = copyData((d) => { d.metrics.status = "stale"; d.metrics.counters[2]!.status = "stale"; });
    const $s = dom(<MondayCharts data={stale} lang="en" />);
    expect($s("[role='note']").map((_, n) => $s(n).text()).toArray()).toEqual([
      "Today's Pace figures are not available. These are the latest ones we have.", "too few to judge yet", "Showing the last reading",
    ]);
  });

  it("draws in Chinese", () => {
    const $z = dom(<MondayCharts data={data} lang="zh" />);
    expect($z("section").attr("aria-label")).toBe("圖表");
    expect($z("#hold figcaption > span").first().text()).toBe("經得起檢驗的比率");
  });
});

// ── TrendsPage and its route ──────────────────────────────────────────────────────────────────────

describe("TrendsPage", () => {
  const data = sampleData();
  const $ = dom(<TrendsPage data={data} lang="en" />);

  it("shows one h1, then the five sections as ruled h2s in order, check speed after the Pace and before C", () => {
    expect($("h1").map((_, h) => $(h).text()).toArray()).toEqual(["Trends"]);
    expect($("h2").map((_, h) => $(h).text()).toArray()).toEqual(["The Pace by field", "Check speed", "AI's share of the Landmarks", "The Hold rate", "Counters"]);
    expect($("section").map((_, el) => $(el).attr("id")).toArray()).toEqual(["pace", "check-speed", "landmarks-section", "hold-section", "counters-section"]);
    expect($("div.wide")).toHaveLength(1);
    expect($("section.night")).toHaveLength(0);
  });

  it("shows A and B monthly and as 13 blocks of 4 weeks, then C, D and the counters on paper", () => {
    expect($("figure").map((_, f) => $(f).attr("id")).toArray()).toEqual(["pace-monthly", "pace-blocks", "landmarks", "hold"]);
    expect($("#pace-monthly svg[role='img']")).toHaveLength(7);
    expect($("#pace-blocks svg[role='img']")).toHaveLength(7);
    expect($("#pace-monthly > figcaption > span").first().text()).toBe("Monthly");
    expect($("#pace-blocks > figcaption > span").first().text()).toBe("Newest 52 weeks, in blocks of 4 weeks");
    expect($("#counters li[data-counter]")).toHaveLength(6);
  });

  it("gives each panel of both views a closed table of its figures, which the Monday panel does not have", () => {
    expect($("#pace-monthly details")).toHaveLength(7);
    expect($("#pace-blocks details")).toHaveLength(7);
    expect($("details[open]")).toHaveLength(0);
    expect($("#pace-monthly details").first().find("tbody tr")).toHaveLength(142);
    expect($("#pace-blocks details").first().find("tbody tr")).toHaveLength(13);
    expect($("#landmarks details, #hold details, #counters details")).toHaveLength(0);
  });

  it("shows erdos_ai as a dated line, not a row", () => {
    expect($("p[data-counter='erdos_ai']").text()).toContain("69 problems, as of 2026-06-30; its source is no longer updated");
    expect($("li[data-counter='erdos_ai']")).toHaveLength(0);
  });

  it("repeats no id, so no two charts share an anchor or a hatch", () => {
    const ids = $("[id]").map((_, el) => $(el).attr("id")!).toArray();
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThan(20);
  });

  it("shows the empty state once, and nothing else, with no data", () => {
    const $e = dom(<TrendsPage data={null} lang="en" />);
    expect($e("h1").text()).toBe("Trends");
    expect($e("p").filter((_, p) => $e(p).text() === "The Pace history is not available yet.")).toHaveLength(1);
    expect($e("svg, figure, h2")).toHaveLength(0);
    expect(EMPTY.metrics).toHaveLength(0);
    expect(chartDataFor(EMPTY, null)).toBeNull();
  });

  it("shows the empty state in place of A and B alone when the Pace is missing, and still shows C, D and the counters", () => {
    for (const missing of [
      copyData((d) => { d.metrics.status = "missing"; }),
      copyData((d) => { d.weeks = null; }),
    ]) {
      const $m = dom(<TrendsPage data={missing} lang="en" />);
      expect($m("p").filter((_, p) => $m(p).text() === "The Pace history is not available yet.")).toHaveLength(1);
      expect($m("#pace-monthly, #pace-blocks")).toHaveLength(0);
      expect($m("h2")).toHaveLength(5);
      expect($m("#landmarks svg[role='img'], #hold svg[role='img']")).toHaveLength(2);
      expect($m("li[data-counter]")).toHaveLength(6);
    }
  });

  it("shows a stale Pace as both views from the reused weeks with its note printed once, above them, and a stale counter with its own", () => {
    const stale = copyData((d) => { d.metrics.status = "stale"; d.metrics.counters[1]!.status = "stale"; });
    const $s = dom(<TrendsPage data={stale} lang="en" />);
    expect($s("[role='note']:not([data-rules-note])").map((_, n) => $s(n).text()).toArray()).toEqual([
      "Today's Pace figures are not available. These are the latest ones we have.",
      "too few to judge yet",
      "Showing the last reading",
    ]);
    expect($s("#pace > p[role='note']")).toHaveLength(1);
    expect($s("#pace > p[role='note']").nextAll().first().is("figure#pace-monthly")).toBe(true);
    expect($s("figure [role='note']").filter((_, n) => $s(n).text().startsWith("Today")), "no figure repeats it").toHaveLength(0);
    expect($s("#pace-monthly svg[role='img']")).toHaveLength(7);
    expect($s("#pace-blocks svg[role='img']")).toHaveLength(7);
    const fresh = dom(<TrendsPage data={data} lang="en" />);
    expect(fresh("#pace > p[role='note']")).toHaveLength(0);
  });

  it("shows no stale note when the stale Pace has no weeks to draw: the empty state alone", () => {
    const noWeeks = copyData((d) => { d.metrics.status = "stale"; d.weeks = null; });
    const $n = dom(<TrendsPage data={noWeeks} lang="en" />);
    expect($n("#pace [role='note']")).toHaveLength(0);
    expect($n("#pace").text()).toContain("The Pace history is not available yet.");
  });

  it("draws a hold rate that is not too few, in both pages' places", () => {
    const judged = copyData((d) => { d.metrics.hold = { cases: 31, held: 20, fell: 4, open: 7, too_few: false }; });
    const $j = dom(<TrendsPage data={judged} lang="en" />);
    expect($j("#hold svg[role='img'] rect")).toHaveLength(3);
    expect($j("#hold [role='note']")).toHaveLength(0);
  });

  it("is the page of an older edition too, with the weeks that edition knew", () => {
    const old = dom(<TrendsPage data={sampleData("2026-10-12")} lang="en" />);
    expect(old("#pace-monthly svg[role='img']")).toHaveLength(7);
    expect(old("#pace-monthly svg[role='img']").eq(0).attr("aria-label")).toContain("to 4 Oct 2026.");
    expect(old("p[data-counter='erdos_ai']").text()).toContain("69 problems, as of 2026-06-30");
  });

  it("draws in Chinese: the heading, the sections and the frozen line", () => {
    const $z = dom(<TrendsPage data={data} lang="zh" />);
    expect($z("h1").text()).toBe("趨勢");
    expect($z("h2").map((_, h) => $z(h).text()).toArray()).toEqual(["各領域的進度", "查核速度", "里程碑發現中的 AI 比例", "經得起檢驗的比率", "累計數字"]);
    expect($z("p[data-counter='erdos_ai']").text()).toContain("69 個問題，截至 2026-06-30；其資料來源已不再更新");
  });
});

describe("the /trends route", () => {
  it("renders the sample's Trends page and the empty folder's empty state", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const $ = dom(TrendsRoute());
    expect($("h1").text()).toBe("Trends");
    expect($("#pace-monthly svg[role='img']")).toHaveLength(7);
    expect($("#pace-blocks svg[role='img']")).toHaveLength(7);
    setSiteEnv({ dir: EMPTY_CONTENT_DIR });
    const $e = dom(TrendsRoute());
    expect($e("p").last().text()).toBe("The Pace history is not available yet.");
    expect($e("svg")).toHaveLength(0);
  });

  it("sits inside the root layout with one h1, headings that never skip a level and the Trends tab marked, for the sample and the empty folder", () => {
    for (const dir of [SITE_CONTENT_DIR, EMPTY_CONTENT_DIR]) {
      setSiteEnv({ dir });
      const $ = inLayout(RootLayout, "/trends", TrendsRoute());
      expect($("html").attr("lang"), dir).toBe("en");
      expect($("h1"), dir).toHaveLength(1);
      expect($("main#main"), dir).toHaveLength(1);
      const levels = $("h1, h2, h3, h4, h5, h6").toArray().map((el) => Number(el.tagName.slice(1)));
      expect(levels[0], dir).toBe(1);
      levels.forEach((level, i) => { if (i > 0) expect(level, dir).toBeLessThanOrEqual(levels[i - 1]! + 1); });
      expect($("a[aria-current='page']").map((_, a) => $(a).text()).toArray(), dir).toEqual(["Trends"]);
    }
  });

  it("is a static page with its own metadata", () => {
    const meta = trendsRoute.generateMetadata();
    expect(JSON.stringify(meta)).toContain("Trends");
    expect(Object.keys(trendsRoute).sort()).toEqual(["default", "generateMetadata"]);
  });
});

// ── R2: check speed, the dated note, C's old-bar sentence, the trend block and the issue's trend chart (SPEC §7 Charts, Page text and Trends, as R2 left it) ─────────────────

const QUIET = loadContent(SITE_QUIET_CONTENT_DIR, quiet);
/** The busy sample's newest metrics file (check speed, `rules_v05_from` 2026-09-01) and the quiet sample's (neither). */
const busyNewest = (): ChartData => chartDataFor(SAMPLE, R2_IDS.newestMetrics)!;
const quietNewest = (): ChartData => chartDataFor(QUIET, null)!;
/** A copy of the busy newest file's chart data, edited by the caller. */
function copyBusy(edit: (d: ChartData) => void): ChartData {
  const d = clone(busyNewest());
  edit(d);
  return d;
}
/** A text read from markup with its white space made single. */
const squash = (text: string): string => text.replace(/\s+/g, " ").trim();
const RULES_FROM = "2026-09-01";
const NOTE = rulesWidened(RULES_FROM).en;

describe("the R2 sample's metrics files", () => {
  it("has check speed and the rules date in the busy newest file, and neither in the quiet one", () => {
    expect(busyNewest().metrics.rules_v05_from).toBe(RULES_FROM);
    expect(busyNewest().metrics.check_speed).toBeDefined();
    expect(quietNewest().metrics.date).toBe(R2_IDS.newestMetrics);
    expect(quietNewest().metrics.rules_v05_from).toBeUndefined();
    expect(quietNewest().metrics.check_speed).toBeUndefined();
  });
});

describe("CheckSpeedTable (SPEC §7 Charts)", () => {
  const data = busyNewest();
  const $ = dom(<CheckSpeedTable data={data} lang="en" />);
  const rows = $("tbody tr");
  const cells = (group: string): string[] => $(`tbody tr[data-group='${group}']`).children().map((_, c) => squash($(c).text())).toArray();

  it("is a captioned table of text, not an svg, with its caption's title, the caption key and four column headers", () => {
    expect($("table")).toHaveLength(1);
    expect($("svg")).toHaveLength(0);
    expect($("caption span").map((_, sp) => $(sp).text()).toArray()).toEqual([pageText("charts.checkSpeed", "en"), pageText("charts.checkSpeedCaption", "en")]);
    expect($("thead th").map((_, th) => $(th).text()).toArray()).toEqual(["Route", "Results", "Median days", "Checked at once"]);
    expect($("thead th").map((_, th) => $(th).attr("scope")).toArray()).toEqual(["col", "col", "col", "col"]);
    expect($("tbody th").map((_, th) => $(th).attr("scope")).toArray().every((s) => s === "row")).toBe(true);
  });

  it("puts the overall row first, then one row for each group in CHECK_SPEED_GROUPS order, each labelled by its route badge, `applied` by its rung", () => {
    expect(rows.map((_, tr) => $(tr).attr("data-group")).toArray()).toEqual(["overall", ...CHECK_SPEED_GROUPS]);
    expect(rows.map((_, tr) => squash($(tr).children().first().text())).toArray()).toEqual([
      "All routes", "Checked · peer review", "Checked · machine-checked proof", "Checked · rerun by another team", "Checked · outside experts",
      "Checked · curator", "Confirmed · another team", "Confirmed · trial result", "Applied",
    ]);
    // Each label is routeBadge() of the group's rung and route, the words the finding's badge prints.
    expect(routeBadge("checked", "peer_review")).toBe("Checked · peer review");
    expect(routeBadge("applied", null)).toBe("Applied");
  });

  it("keeps CHECK_SPEED_GROUPS order whatever order the stored cells are in", () => {
    const shuffled = copyBusy((d) => {
      const speed = d.metrics.check_speed!;
      speed.by_route = Object.fromEntries(Object.entries(speed.by_route).reverse()) as typeof speed.by_route;
    });
    const rev = dom(<CheckSpeedTable data={shuffled} lang="en" />);
    expect(rev("tbody tr").map((_, tr) => rev(tr).attr("data-group")).toArray()).toEqual(["overall", ...CHECK_SPEED_GROUPS]);
  });

  it("prints each row's results, median and cases already checked when first public, from the file", () => {
    expect(cells("overall")).toEqual(["All routes", "17", "0", "11"]);
    expect(cells("peer_review")).toEqual(["Checked · peer review", "12", "0", "11"]);
    const speed = data.metrics.check_speed!;
    for (const group of CHECK_SPEED_GROUPS) {
      const cell = speed.by_route[group]!;
      const [, n, median, first] = cells(group);
      expect(n, group).toBe(String(cell.cases));
      expect(first, group).toBe(String(cell.at_first_record));
      expect(median, group).toBe(cell.too_few ? "too few" : String(cell.median_days));
    }
  });

  it("prints a too_few cell's results and the short 'too few' in place of its median, and only a too_few one", () => {
    expect(cells("machine_proof")).toEqual(["Checked · machine-checked proof", "1", "too few", "0"]);
    expect(cells("applied")).toEqual(["Applied", "0", "too few", "0"]);
    expect(cells("peer_review")[2]).toBe("0");
    // The other rule would pick differently: a cell with enough results prints its median, one made too few loses it.
    const flipped = copyBusy((d) => {
      const speed = d.metrics.check_speed!;
      speed.by_route.machine_proof = { cases: 6, median_days: 9, at_first_record: 2, too_few: false };
      speed.by_route.peer_review = { cases: 3, median_days: null, at_first_record: 3, too_few: true };
    });
    const f = dom(<CheckSpeedTable data={flipped} lang="en" />);
    const row = (g: string) => f(`tbody tr[data-group='${g}']`).children().map((_, c) => squash(f(c).text())).toArray();
    expect(row("machine_proof")).toEqual(["Checked · machine-checked proof", "6", "9", "2"]);
    expect(row("peer_review")).toEqual(["Checked · peer review", "3", "too few", "3"]);
  });

  it("prints a result checked when first public as 0 days in the median and counts it in its own column", () => {
    expect(data.metrics.check_speed!.overall.median_days).toBe(0);
    expect(cells("overall").slice(2)).toEqual(["0", "11"]);
  });

  it("puts, under the table, checkSpeedLine() with its waiting sentence, the window and the dated note once", () => {
    const speed = data.metrics.check_speed!;
    const line = checkSpeedLine(speed.overall, speed.waiting, speed.overall.at_first_record, RULES_FROM).en;
    expect(line).toBe("Check speed: a median of 0 days from a result's first public record to its first outside check, over 17 results in the past year. 11 of them were already checked when first public. 2 claims from the past year are still waiting for a check.");
    const under = $("#check-speed-table > p").map((_, p) => squash($(p).text())).toArray();
    expect(under).toEqual([line, "52 weeks to 3 Nov 2026", NOTE]);
    expect($("[data-rules-note]")).toHaveLength(1);
    expect($("#check-speed-table > *").last().attr("role")).toBe("note");
  });

  it("dates the dated note from the file: a copy with another date prints that date, a copy with none prints no note", () => {
    const other = dom(<CheckSpeedTable data={copyBusy((d) => { d.metrics.rules_v05_from = "2026-09-15"; })} lang="en" />);
    expect(other("[data-rules-note]").text()).toBe(rulesWidened("2026-09-15").en);
    const none = dom(<CheckSpeedTable data={copyBusy((d) => { delete d.metrics.rules_v05_from; })} lang="en" />);
    expect(none("[data-rules-note]")).toHaveLength(0);
    expect(none("table")).toHaveLength(1);
    expect(dom(<CheckSpeedTable data={data} lang="en" note={false} />)("[data-rules-note]")).toHaveLength(0);
  });

  it("reads the waiting sentence from the file's count: singular for 1 and none for 0", () => {
    const one = dom(<CheckSpeedTable data={copyBusy((d) => { d.metrics.check_speed!.waiting = 1; })} lang="en" />);
    expect(squash(one("#check-speed-table > p").first().text())).toContain("1 claim from the past year is still waiting for a check.");
    const zero = dom(<CheckSpeedTable data={copyBusy((d) => { d.metrics.check_speed!.waiting = 0; })} lang="en" />);
    expect(zero("#check-speed-table > p").first().text()).not.toContain("waiting");
  });

  it("dates the too-few line from the later of the window's start and the rules date", () => {
    const few = (rulesFrom: string) => copyBusy((d) => {
      d.metrics.rules_v05_from = rulesFrom;
      d.metrics.check_speed!.overall = { cases: 3, median_days: null, at_first_record: 0, too_few: true };
    });
    const late = squash(dom(<CheckSpeedTable data={few("2026-09-01")} lang="en" />)("#check-speed-table > p").first().text());
    expect(late).toContain("Check speed: too few to judge yet, with 3 results checked since 1 Sep 2026.");
    const early = squash(dom(<CheckSpeedTable data={few("2025-01-01")} lang="en" />)("#check-speed-table > p").first().text());
    expect(early).toContain("with 3 results checked since 5 Nov 2025.");
  });

  it("prints checkSpeedLine()'s too-few form alone, with no table, when the overall has no result", () => {
    const empty = dom(<CheckSpeedTable data={copyBusy((d) => {
      const speed = d.metrics.check_speed!;
      speed.overall = { cases: 0, median_days: null, at_first_record: 0, too_few: true };
      for (const g of CHECK_SPEED_GROUPS) speed.by_route[g] = { cases: 0, median_days: null, at_first_record: 0, too_few: true };
    })} lang="en" />);
    expect(empty("table")).toHaveLength(0);
    expect(empty("#check-speed-table > p").map((_, p) => squash(empty(p).text())).toArray()).toEqual([
      "Check speed", "Check speed: too few to judge yet, with no results checked since 1 Sep 2026. 2 claims from the past year are still waiting for a check.", NOTE,
    ]);
  });

  it("is left out of a file with no check speed", () => {
    expect(html(<CheckSpeedTable data={quietNewest()} lang="en" />)).toBe("");
    expect(html(<CheckSpeedTable data={sampleData("2026-10-18")} lang="en" />)).not.toBe("");
  });

  it("takes a title of null for a page whose own heading says it, and names its region", () => {
    const bare = dom(<CheckSpeedTable data={data} lang="en" title={null} />);
    expect(bare("caption span").map((_, sp) => bare(sp).text()).toArray()).toEqual([pageText("charts.checkSpeedCaption", "en")]);
    expect($("[role='region']").attr("aria-label")).toBe("Check speed");
    expect($("[role='region']").attr("tabindex")).toBe("0");
  });

  it("draws in Chinese, with the route badge in an English-language span", () => {
    const z = dom(<CheckSpeedTable data={data} lang="zh" />);
    expect(z("thead th").map((_, th) => z(th).text()).toArray()).toEqual(["查核途徑", "成果數", "中位天數", "首次公開時已查核"]);
    expect(squash(z("tbody tr").first().children().first().text())).toBe("所有途徑");
    expect(z("tbody tr[data-group='peer_review'] th span[lang='en']").text()).toBe("Checked · peer review");
    expect(z("tbody tr[data-group='machine_proof'] td").eq(1).text()).toBe("案例太少");
    expect(z("#check-speed-table > p").first().text()).toContain("查核速度：過去一年有 17 項成果");
    expect(z("#check-speed-table > p").last().text()).toBe(rulesWidened(RULES_FROM).zh);
  });
});

describe("check speed's labels (SPEC §7 Charts and Page text)", () => {
  it("writes the window as its length in whole weeks and its last day, in both languages", () => {
    expect(checkSpeedWindow("2025-11-05", "2026-11-03")).toEqual({ en: "52 weeks to 3 Nov 2026", zh: "2026 年 11 月 3 日為止的 52 週" });
    expect(checkSpeedWindow("2026-10-28", "2026-11-03").en).toBe("1 week to 3 Nov 2026");
  });

  it("dates the too-few line from the later of the window's start and the rules date", () => {
    const window = { from: "2025-11-05", to: "2026-11-03" };
    expect(checkSpeedSince({ window }, "2026-09-01")).toBe("2026-09-01");
    expect(checkSpeedSince({ window }, "2025-01-01")).toBe("2025-11-05");
    expect(checkSpeedSince({ window }, undefined)).toBe("2025-11-05");
  });
});

describe("the dated note (SPEC §7 'Charts')", () => {
  it("prints rulesWidened() with the file's own date as one role=note line, and nothing for a file without the date", () => {
    const $ = dom(<RulesNote data={busyNewest()} lang="en" />);
    expect($("p[role='note']").text()).toBe("Rules widened on 1 Sep 2026: since then a result can reach Checked through any of five public outside checks, not mostly peer review.");
    expect(html(<RulesNote data={quietNewest()} lang="en" />)).toBe("");
    expect(dom(<RulesNote data={copyBusy((d) => { d.metrics.rules_v05_from = "2026-12-21"; })} lang="en" />)("p").text()).toContain("21 Dec 2026");
  });

  it("never prints on the Monday panel of any brief, even for a file that holds the date", () => {
    expect(busyNewest().metrics.rules_v05_from).toBeDefined();
    expect(dom(<MondayCharts data={busyNewest()} lang="en" />)("[data-rules-note]")).toHaveLength(0);
    expect(dom(<MondayCharts data={sampleData()} lang="en" />)("[data-rules-note]")).toHaveLength(0);
  });
});

describe("Pace C's caption (SPEC §7 'Charts')", () => {
  it("adds charts.landmarksOldBar, dated from the file, after landmarkCompare()'s sentence", () => {
    const $ = dom(<LandmarkBars data={busyNewest()} lang="en" />);
    const lines = $("figcaption > span").map((_, s) => squash($(s).text())).toArray();
    expect(lines).toHaveLength(4);
    expect(lines[1]).toBe(pageText("charts.landmarksCaption", "en"));
    expect(lines[2]).toMatch(/ in 2026 so far, against /);
    expect(lines[3]).toBe(rulesDated("charts.landmarksOldBar", "2026-09-01").en);
    // The sentence on C's 2026 row follows the old-bar sentence: the Ledger's lists as they are added, in batches, and the catch-up's findings out.
    expect(lines[3]).toContain("before 1 Sep 2026, so the years compare fairly with 2015 to 2019. C's 2026 row takes in Landmarks from the Ledger's own 2026 lists as they are added, in batches, so it can still change. The 2026 catch-up's findings stay out.");
    expect($("figcaption [data-old-bar]").text()).toBe(lines[3]);
  });

  it("takes its date from the file and prints no sentence for a file with no date", () => {
    const other = dom(<LandmarkBars data={copyBusy((d) => { d.metrics.rules_v05_from = "2026-09-15"; })} lang="en" />);
    expect(other("[data-old-bar]").text()).toContain("before 15 Sep 2026,");
    const none = dom(<LandmarkBars data={quietNewest()} lang="en" />);
    expect(none("[data-old-bar]")).toHaveLength(0);
    expect(none("figcaption").text()).not.toContain("Counted by the Landmark bar");
    expect(none("figcaption").text()).not.toContain("catch-up's findings");
    expect(dom(<LandmarkBars data={busyNewest()} lang="zh" />)("[data-old-bar]").text()).toBe(rulesDated("charts.landmarksOldBar", "2026-09-01").zh);
    expect(rulesDated("charts.landmarksOldBar", "2026-09-01").zh).toContain("依 2026 年 9 月 1 日之前施行的里程碑標準計算，使各年份能與 2015 至 2019 年公平比較。C 的 2026 年數字會納入發現紀錄自有名單上的 2026 年里程碑發現，這些發現是分批加入的，所以數字仍可能變動。2026 年補登專刊所報導的發現不計入 C。");
  });

  it("keeps the compare sentence as it was", () => {
    const $ = dom(<LandmarkBars data={busyNewest()} lang="en" />);
    const { landmarks } = busyNewest().metrics;
    const last = landmarks.by_year.at(-1)!;
    const expected = landmarkCompare({ year: last.year, ai: last.ai, all: last.all }, landmarks.baseline).en;
    expect(squash($("figcaption > span").eq(2).text()).toLowerCase()).toBe(squash(expected).toLowerCase());
  });
});

describe("TrendsPage, the R2 sections (SPEC §7 Charts, Page text and Trends, as R2 left it)", () => {
  const data = busyNewest();
  const $ = dom(<TrendsPage data={data} lang="en" />);

  it("runs #pace, #check-speed, #landmarks-section, #hold-section and #counters-section, check speed drawn as the table", () => {
    expect($("main section, section").map((_, s) => $(s).attr("id")).toArray()).toEqual(["pace", "check-speed", "landmarks-section", "hold-section", "counters-section"]);
    expect($("#check-speed h2").text()).toBe("Check speed");
    expect($("#check-speed table")).toHaveLength(1);
    expect($("#check-speed caption").text()).toBe(pageText("charts.checkSpeedCaption", "en"));
    expect($("#check-speed tbody tr")).toHaveLength(1 + CHECK_SPEED_GROUPS.length);
  });

  it("prints the dated note once under the heading, under check speed, under the Hold rate and under the counters, and never under C", () => {
    const notes = $("[data-rules-note]");
    expect(notes).toHaveLength(4);
    notes.each((_, n) => expect($(n).text()).toBe(NOTE));
    expect($("h1").parent().find("[data-rules-note]")).toHaveLength(1);
    expect($("#pace [data-rules-note]")).toHaveLength(0);
    expect($("#check-speed [data-rules-note]")).toHaveLength(1);
    expect($("#landmarks-section [data-rules-note]")).toHaveLength(0);
    expect($("#hold-section [data-rules-note]")).toHaveLength(1);
    expect($("#counters-section [data-rules-note]")).toHaveLength(1);
    // The heading's note comes before the first section; each other note is the last thing in its section's body.
    expect($("h1").parent().nextAll().first().attr("id")).toBe("pace");
    expect($("#hold-section > *").last().attr("role")).toBe("note");
    expect($("#counters-section > *").last().attr("role")).toBe("note");
  });

  it("puts C's old-bar sentence in its caption, dated from the file", () => {
    expect($("#landmarks-section [data-old-bar]").text()).toBe(rulesDated("charts.landmarksOldBar", "2026-09-01").en);
    expect($("#landmarks-section [data-old-bar]").text()).toContain("C's 2026 row takes in Landmarks from the Ledger's own 2026 lists as they are added, in batches, so it can still change. The 2026 catch-up's findings stay out.");
  });

  it("prints the file's own date everywhere: a copy with another date prints it in all four notes and in C's sentence", () => {
    const other = dom(<TrendsPage data={copyBusy((d) => { d.metrics.rules_v05_from = "2026-09-15"; })} lang="en" />);
    other("[data-rules-note]").each((_, n) => expect(other(n).text()).toBe(rulesWidened("2026-09-15").en));
    expect(other("[data-rules-note]")).toHaveLength(4);
    expect(other("#landmarks-section [data-old-bar]").text()).toContain("before 15 Sep 2026");
  });

  it("leaves out check speed, every note and C's sentence for the file with neither (the quiet sample's)", () => {
    const q = dom(<TrendsPage data={quietNewest()} lang="en" />);
    expect(q("section").map((_, s) => q(s).attr("id")).toArray()).toEqual(["pace", "landmarks-section", "hold-section", "counters-section"]);
    expect(q("#check-speed")).toHaveLength(0);
    expect(q("[data-rules-note]")).toHaveLength(0);
    expect(q("[data-old-bar]")).toHaveLength(0);
  });

  it("prints the notes only for a file that holds the date, whatever else it holds: no date and a table gives a table and no note", () => {
    const noDate = dom(<TrendsPage data={copyBusy((d) => { delete d.metrics.rules_v05_from; })} lang="en" />);
    expect(noDate("#check-speed table")).toHaveLength(1);
    expect(noDate("[data-rules-note]")).toHaveLength(0);
    expect(noDate("[data-old-bar]")).toHaveLength(0);
  });

  it("is the page of an older edition too: that edition's file decides what it shows", () => {
    const older = dom(<TrendsPage data={sampleData("2026-10-12")} lang="en" />);
    expect(older("#check-speed")).toHaveLength(1);
    expect(older("#check-speed [data-rules-note]").text()).toBe(NOTE);
  });

  it("draws the notes in Chinese", () => {
    const z = dom(<TrendsPage data={data} lang="zh" />);
    expect(z("[data-rules-note]")).toHaveLength(4);
    expect(z("[data-rules-note]").first().text()).toBe(rulesWidened(RULES_FROM).zh);
  });

  it("shows the sample's /trends route with check speed", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const r = dom(TrendsRoute());
    expect(r("#check-speed table")).toHaveLength(1);
    expect(r("[data-rules-note]")).toHaveLength(4);
    setSiteEnv({ dir: SITE_QUIET_CONTENT_DIR });
    const q = dom(TrendsRoute());
    expect(q("#check-speed")).toHaveLength(0);
    expect(q("[data-rules-note]")).toHaveLength(0);
  });
});

describe("TrendBlock (SPEC §7 'FrontPage and the front blocks', the Trends row, and Charts)", () => {
  const data = busyNewest();
  const $ = dom(<TrendBlock data={data} lang="en" />);
  const block = $("[data-trend-block]");
  /** The block's text lines, in order, one for each paragraph and row. */
  const lines = (c: ReturnType<typeof dom>): string[] => c("[data-trend-block] p").map((_, p) => squash(c(p).text())).toArray();
  const speed = data.metrics.check_speed!;
  const speedLine = checkSpeedLine(speed.overall, speed.waiting, speed.overall.at_first_record, RULES_FROM).en;

  it("opens with trend.paceMeans, then check speed, its meaning and the note once, then the counters, and never prints Pace A's stored sentence (the masthead has it)", () => {
    const all = lines($);
    expect(all.slice(0, 4)).toEqual([pageText("trend.paceMeans", "en"), speedLine, pageText("trend.checkSpeedMeans", "en"), NOTE]);
    expect(all.join("\n")).not.toContain(data.metrics.pace.sentence.en);
    expect(block.children().length).toBe(3);
    expect($("[data-rules-note]")).toHaveLength(1);
    expect($("[data-trend='check-speed'] [data-rules-note]")).toHaveLength(1);
  });

  it("draws the counters as compact rows without erdos_ai, each followed by its trend.counter sentence, and nothing of C or D", () => {
    const rows = $("li[data-counter]");
    const live = data.counters.filter((c) => c.id !== "erdos_ai").map((c) => c.id);
    expect(rows.map((_, li) => $(li).attr("data-counter")).toArray()).toEqual(live);
    expect($("[data-counter='erdos_ai']")).toHaveLength(0);
    for (const id of live) {
      const row = $(`li[data-counter='${id}']`);
      const key = `trend.counter.${id}` as Parameters<typeof pageText>[0];
      expect(squash(row.children().last().text()), id).toBe(pageText(key, "en"));
      expect(row.find("a"), `${id}: no source link in the compact row`).toHaveLength(0);
      const reading = data.metrics.counters.find((c) => c.id === id);
      if (reading?.value !== null && reading !== undefined) expect(row.text(), id).toContain("as of ");
      else expect(row.text(), id).toContain(pageText("counters.missing", "en"));
    }
    expect(squash($("li[data-counter='mathlib_theorems']").text())).toBe(
      `Theorems formalised in Lean's mathlib109,740 theoremsas of 2 Nov 2026${pageText("trend.counter.mathlib_theorems", "en")}`,
    );
    expect($("svg, figure, table")).toHaveLength(0);
    expect($("li[data-counter='ai_drugs']").text()).not.toContain("Phase 1");
  });

  it("has none of the front page's own pieces: no issue trend note, no link to Trends", () => {
    expect($.html()).not.toContain(pageText("front.issueTrend", "en"));
    expect($.html()).not.toContain(pageText("front.toTrends", "en"));
    expect($("a[href='/trends']")).toHaveLength(0);
  });

  it("leaves out check speed, its meaning and the note for a file without check speed, and keeps Pace A and the counters", () => {
    const q = dom(<TrendBlock data={quietNewest()} lang="en" />);
    const all = lines(q);
    expect(all[0]).toBe(pageText("trend.paceMeans", "en"));
    expect(all.join("\n")).not.toContain(quietNewest().metrics.pace.sentence.en);
    expect(all.join("\n")).not.toContain("Check speed");
    expect(all.join("\n")).not.toContain(pageText("trend.checkSpeedMeans", "en"));
    expect(q("[data-rules-note]")).toHaveLength(0);
    expect(q("li[data-counter]")).toHaveLength(6);
  });

  it("prints the note from the file's own date, under check speed and nowhere else", () => {
    const other = dom(<TrendBlock data={copyBusy((d) => { d.metrics.rules_v05_from = "2026-09-15"; })} lang="en" />);
    expect(other("[data-rules-note]").text()).toBe(rulesWidened("2026-09-15").en);
    const noDate = dom(<TrendBlock data={copyBusy((d) => { delete d.metrics.rules_v05_from; })} lang="en" />);
    expect(noDate("[data-rules-note]")).toHaveLength(0);
    expect(lines(noDate)).toContain(speedLine);
  });

  it("drops Pace A's meaning when the Pace is missing, and keeps check speed and the counters", () => {
    const missing = dom(<TrendBlock data={copyBusy((d) => { d.metrics.status = "missing"; })} lang="en" />);
    const all = lines(missing);
    expect(all).not.toContain(pageText("trend.paceMeans", "en"));
    expect(all.join("\n")).not.toContain(data.metrics.pace.sentence.en);
    expect(all[0]).toBe(speedLine);
    expect(missing("li[data-counter]")).toHaveLength(6);
  });

  it("says a stale Pace is stale once and keeps its meaning sentence", () => {
    const stale = dom(<TrendBlock data={copyBusy((d) => { d.metrics.status = "stale"; })} lang="en" />);
    expect(stale("[role='note']:not([data-rules-note])").map((_, n) => stale(n).text()).toArray()).toEqual([pageText("charts.paceStale", "en")]);
    expect(lines(stale)).toContain(pageText("trend.paceMeans", "en"));
    expect(lines(stale).join("\n")).not.toContain(data.metrics.pace.sentence.en);
  });

  it("is the empty state alone with no metrics file", () => {
    const e = dom(<TrendBlock data={null} lang="en" />);
    expect(e("p").text()).toBe(pageText("empty.trends", "en"));
    expect(e("[data-trend-block], svg, li")).toHaveLength(0);
    expect(chartDataFor(EMPTY, null)).toBeNull();
  });

  it("shows a counter with no reading as 'No reading yet' and still gives its sentence", () => {
    const d = copyBusy((x) => { x.metrics.counters = x.metrics.counters.filter((c) => c.id !== "ai_drugs"); });
    const row = dom(<TrendBlock data={d} lang="en" />)("li[data-counter='ai_drugs']");
    expect(squash(row.text())).toBe(`AI-found drugs, by the highest stage reached${pageText("counters.missing", "en")}${pageText("trend.counter.ai_drugs", "en")}`);
  });

  it("gives a counter with no trend sentence no sentence", () => {
    const d = copyBusy((x) => { x.counters = [...x.counters, { ...x.counters[0]!, id: "no_such_counter" }]; });
    const row = dom(<TrendBlock data={d} lang="en" />)("li[data-counter='no_such_counter']");
    expect(row).toHaveLength(1);
    expect(row.find("p").map((_, p) => squash(row.find(p).text())).toArray()).toEqual([data.counters[0]!.label.en, pageText("counters.missing", "en")]);
  });

  it("draws in Chinese", () => {
    const z = dom(<TrendBlock data={data} lang="zh" />);
    const all = lines(z);
    expect(all[0]).toBe(pageText("trend.paceMeans", "zh"));
    expect(all[1]).toContain("查核速度：過去一年有 17 項成果");
    expect(all[2]).toBe(pageText("trend.checkSpeedMeans", "zh"));
    expect(all[3]).toBe(rulesWidened(RULES_FROM).zh);
  });
});

describe("IssueTrendChart (SPEC §7 'IssueView and the issue pages' item 5)", () => {
  const data = busyNewest();
  const draw = (chart: TrendChart, d: ChartData = data) => dom(<IssueTrendChart chart={chart} data={d} lang="en" />);

  it("draws each chart named by the issue inside one dark panel", () => {
    const expected: Record<TrendChart, string> = { pace: "#pace-monthly", landmarks: "#landmarks", hold: "#hold", counters: "#counters", check_speed: "table" };
    for (const chart of TREND_CHARTS) {
      const $ = draw(chart);
      expect($("section.night.night-panel.column"), chart).toHaveLength(1);
      expect($("section").attr("aria-label"), chart).toBe("The charts");
      expect($(expected[chart]), chart).not.toHaveLength(0);
      for (const other of TREND_CHARTS.filter((c) => c !== chart)) expect($(expected[other]), `${chart} has no ${other}`).toHaveLength(0);
    }
  });

  it("draws the Pace monthly, C as bars, D as the stacked bar, the counters without erdos_ai and check speed as the table", () => {
    expect(draw("pace")("#pace-monthly svg[role='img']")).toHaveLength(7);
    expect(draw("landmarks")("#landmarks svg[role='img']")).toHaveLength(1);
    expect(draw("hold")("#hold svg[role='img']")).toHaveLength(1);
    expect(draw("counters")("li[data-counter]")).toHaveLength(6);
    expect(draw("counters")("[data-counter='erdos_ai']")).toHaveLength(0);
    expect(draw("check_speed")("tbody tr")).toHaveLength(1 + CHECK_SPEED_GROUPS.length);
  });

  it("prints the dated note once after a Hold, counters or check speed chart and after no other, when the file holds the date", () => {
    for (const chart of TREND_CHARTS) {
      const $ = draw(chart);
      const want = chart === "hold" || chart === "counters" || chart === "check_speed" ? 1 : 0;
      expect($("[data-rules-note]"), chart).toHaveLength(want);
      if (want === 1) expect($("[data-rules-note]").text(), chart).toBe(NOTE);
    }
    expect(draw("hold")("section > *").last().attr("role")).toBe("note");
    expect(draw("counters")("section > *").last().attr("role")).toBe("note");
  });

  it("prints no note for a file without the date, and draws nothing for check speed over a file without it", () => {
    const q = quietNewest();
    for (const chart of ["hold", "counters", "landmarks", "pace"] as const) expect(draw(chart, q)("[data-rules-note]"), chart).toHaveLength(0);
    expect(draw("hold", q)("#hold")).toHaveLength(1);
    expect(html(<IssueTrendChart chart="check_speed" data={q} lang="en" />)).toBe("");
  });

  it("dates the note from the issue's own metrics file", () => {
    expect(draw("hold", copyBusy((d) => { d.metrics.rules_v05_from = "2026-09-15"; }))("[data-rules-note]").text()).toBe(rulesWidened("2026-09-15").en);
  });

  it("is server code with no client script", () => {
    expect(fs.readFileSync(repoPath("components/charts/IssueTrendChart.tsx"), "utf8")).not.toMatch(/use client/);
  });
});

// ── The chart source files ───────────────────────────────────────────────────────────────────────

const CHART_FILES = [
  ...sourceFiles("components/charts"),
  ["components/pages/TrendsPage.tsx", fs.readFileSync(repoPath("components/pages/TrendsPage.tsx"), "utf8")] as [string, string],
  ["app/(en)/trends/page.tsx", fs.readFileSync(repoPath("app/(en)/trends/page.tsx"), "utf8")] as [string, string],
].filter(([file]) => file !== "components/charts/props.ts");

/** The code of a file without its comments and the text of its string literals' first line, so a scan reads code, not prose. */
const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/**
 * Every string, template piece and JSX text of a source file, with the name of the top-level function or variable it sits in, found with
 * the TypeScript parser, so a comment, an import path, a type's literal, a property key and a JSX attribute value (an id, a path, a
 * class) are never read.
 */
function stringLiterals(file: string, text: string): { text: string; fn: string }[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: { text: string; fn: string }[] = [];
  /** The outermost named function or variable the node sits in (the top-level builder, not a local inside it). */
  const nameOf = (node: ts.Node): string => {
    let name = "(module)";
    for (let n: ts.Node | undefined = node; n !== undefined; n = n.parent) {
      if ((ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n)) && n.name !== undefined && ts.isIdentifier(n.name)) name = n.name.text;
    }
    return name;
  };
  const visit = (node: ts.Node): void => {
    const parent = node.parent;
    let literal: string | null = null;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const skipped = ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isJsxAttribute(parent) || ts.isLiteralTypeNode(parent)
        || (ts.isPropertyAssignment(parent) && parent.name === node);
      if (!skipped) literal = node.text;
    } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node)) {
      literal = node.text;
    }
    if (literal !== null) found.push({ text: literal, fn: nameOf(node) });
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The literals that read as English prose: three words or more. */
const proseLiterals = (file: string, text: string): { text: string; fn: string }[] =>
  stringLiterals(file, text).filter((l) => /[A-Za-z]{2,}(?: [A-Za-z']+){2,}/.test(l.text));

/** Every string of lib/page-text.ts's table, in either language, from 3 characters up: a chart file that repeats one has copied a key. */
const TABLE_STRINGS: ReadonlySet<string> = new Set(PAGE_TEXT_KEYS.flatMap((key) => [pageText(key, "en"), pageText(key, "zh")]).filter((t) => t.length >= 3));

/** The literals that are, whole, a string of the page-text table. */
const tableCopies = (file: string, text: string): { text: string; fn: string }[] => stringLiterals(file, text).filter((l) => TABLE_STRINGS.has(l.text.trim()));

describe("the chart files", () => {
  it("lists the chart files", () => {
    expect(CHART_FILES.map(([f]) => f).sort()).toEqual([
      "app/(en)/trends/page.tsx",
      "components/charts/CheckSpeedTable.tsx", "components/charts/CounterRows.tsx", "components/charts/HoldBar.tsx", "components/charts/IssueTrendChart.tsx",
      "components/charts/LandmarkBars.tsx", "components/charts/MondayCharts.tsx", "components/charts/PaceSmallMultiples.tsx", "components/charts/RulesNote.tsx",
      "components/charts/TrendBlock.tsx", "components/charts/labels.ts", "components/charts/parts.tsx", "components/charts/scale.ts",
      "components/charts/series.ts", "components/charts/ticks.ts", "components/pages/TrendsPage.tsx",
    ]);
  });

  it("opens each with a header comment that says what it is, which spec sections, and where it came from", () => {
    for (const [file, text] of CHART_FILES) {
      const head = text.split("\n").filter((l) => l.startsWith("//")).join("\n");
      expect(head.length, file).toBeGreaterThan(200);
      expect(head, file).toMatch(/SPEC §|\(SPEC/);
      expect(head, file).toMatch(/Cyber's [^\n]*at the fork commit 3ced1fb, adapted:|New for this project; Cyber has no counterpart/);
      expect(head, file).not.toMatch(/STUB/);
    }
  });

  it("has no client script: no directive, no hook, no event handler, no placeholder component", () => {
    for (const [file, text] of CHART_FILES) {
      expect(text, file).not.toMatch(/["']use client["']/);
      expect(code(text), file).not.toMatch(/\b(?:useState|useEffect|useRef|useMemo|useCallback|useReducer)\b|\bon[A-Z]\w*=\{/);
      expect(code(text), file).not.toMatch(/Todo\b|@\/components\/ui\/Todo/);
    }
  });

  it("names no raw colour and no palette utility: only the semantic tokens", () => {
    for (const [file, text] of CHART_FILES) {
      const c = code(text);
      expect(c, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(c, file).not.toMatch(/\b(?:rgb|rgba|hsl|hsla|oklch|color)\(/);
      expect(c, file).not.toMatch(/\b(?:bg|text|border|fill|stroke|ring|from|to|via)-(?:red|green|blue|amber|yellow|gray|grey|slate|zinc|stone|orange|black|white|neutral)\b/);
    }
  });

  it("writes no em dash or en dash, in code or comments", () => {
    for (const [file, text] of CHART_FILES) expect(text, file).not.toMatch(new RegExp(`[${EM}${EN}]`));
  });

  it("marks nothing as counted, injects no HTML and uses no rounded corner", () => {
    for (const [file, text] of CHART_FILES) {
      expect(code(text), file).not.toContain("data-words");
      expect(code(text), file).not.toMatch(/dangerouslySetInnerHTML|COUNTED|\bCounted\b/);
      expect(code(text), file).not.toMatch(/\brx=|\brounded\b/);
    }
  });

  it("reads its data only from `ChartData` and computes no statistic: the only metrics import is the display helpers", () => {
    for (const [file, text] of CHART_FILES) {
      for (const m of text.matchAll(/from "@\/lib\/metrics\/([\w-]+)"/g)) expect(m[1], file).toBe("stats");
      const names = [...text.matchAll(/import \{([^}]*)\} from "@\/lib\/metrics\/stats"/g)].flatMap((m) => m[1]!.split(",").map((s) => s.trim()).filter(Boolean));
      for (const name of names) expect(["fmtInt", "fmtPct1"], `${file} ${name}`).toContain(name);
      expect(code(text), file).not.toMatch(/\bwilson\b|\bci80\(|Math\.(?:sqrt|log|exp|pow)\(/);
      expect(code(text), file).not.toMatch(/\bfetch\(|\bnew Date\(|Date\.now\(|\bMath\.random\(|process\.env|readFileSync/);
    }
  });

  it("holds no fixed wording that belongs to lib/page-text.ts: the only English prose in a string, template or JSX text is the Pace's own summaries", () => {
    const found = CHART_FILES.flatMap(([file, text]) => proseLiterals(file, text).map((p) => `${file} ${p.fn}`));
    // SPEC §7 "Page text" leaves the text summaries and alt text of charts A and B, and their data line, to the charts.
    const allowed = new Set(["components/charts/labels.ts seriesClause", "components/charts/labels.ts paceSummary", "components/charts/labels.ts paceDataLine"]);
    expect(found.filter((f) => !allowed.has(f))).toEqual([]);
    expect(new Set(found)).toEqual(allowed);
  });

  it("repeats no string of the page-text table, in either language, as a literal: a shared word is read with pageText()", () => {
    expect(TABLE_STRINGS.size).toBeGreaterThan(100);
    expect(CHART_FILES.flatMap(([file, text]) => tableCopies(file, text).map((l) => `${file} ${l.fn} ${JSON.stringify(l.text)}`))).toEqual([]);
  });

  it("finds a sentence put in a template, a plain string or JSX text in any chart file, so the scan above can fail", () => {
    const prose = (file: string, text: string) => proseLiterals(file, text).map((p) => p.fn);
    expect(prose("x.ts", "export function frozen() { return `${n} problems, as of ${d}; its source is no longer updated`; }")).toEqual(["frozen"]);
    expect(prose("x.ts", "export const lead = 'Landmarks with an AI role among all Landmarks';")).toEqual(["lead"]);
    expect(prose("x.tsx", "export function A() { return <p>Today's figures are not available</p>; }")).toEqual(["A"]);
    expect(prose("x.tsx", "export function A() { return <p className=\"mt-1 block text-soft\">{x}</p>; }")).toEqual([]);
    expect(prose("x.ts", "import a from \"@/components/charts/labels\"; const k = 'abc';")).toEqual([]);
    expect(prose("x.ts", "// Today's figures are not available\nconst k = 1;")).toEqual([]);
    expect(tableCopies("x.ts", "const a = { en: 'Leading journals', zh: '其他' };").map((l) => l.text)).toEqual(["Leading journals"]);
    expect(tableCopies("x.ts", "const a = { en: 'Leading journal', zh: '主要期刊' };").map((l) => l.text)).toEqual(["主要期刊"]);
    expect(tableCopies("x.ts", "const a = 'Leading journals of the world';")).toEqual([]);
  });

  it("answers a screen reader with one pattern: every chart svg is role img with a label, and every key swatch is hidden", () => {
    for (const markup of [
      html(<MondayCharts data={sampleData()} lang="en" />),
      html(<TrendsPage data={sampleData()} lang="en" />),
    ]) {
      const $ = dom(<div dangerouslySetInnerHTML={{ __html: markup }} />);
      $("svg").each((_, svg) => {
        const el = $(svg);
        if (el.attr("role") === "img") expect(el.attr("aria-label")!.length).toBeGreaterThan(40);
        else expect(el.attr("aria-hidden"), el.html()!.slice(0, 80)).toBe("true");
      });
    }
  });

  it("exports only the contract from props.ts", () => {
    const props = fs.readFileSync(repoPath("components/charts/props.ts"), "utf8");
    expect([...props.matchAll(/^export (?:interface|function|type|const) (\w+)/gm)].map((m) => m[1]).sort()).toEqual([
      "ChartData", "ChartSettings", "MondayChartsProps", "TrendsPageProps", "chartDataFor",
    ]);
  });
});
