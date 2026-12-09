// The charts' own words that carry a value or run long (SPEC §7 "Charts", "Page text"): each Pace panel's text summary and alt text
// for a screen reader, a month's or block's hover title and its row of the figures table, the data line under the Pace panels, C's and
// D's summaries. Each builder returns both languages (a `Bilingual`), so a page picks one with `say()` and the
// Chinese pages of P6 need no change here. SPEC §7 "Page text" leaves "the text summaries and alt text of charts A and B" to the
// charts, so the Pace's summary, hover and data-line prose lives in this file, and nothing else does: every fixed word a summary
// shares with a page (the two series' names, C's lead-in) is a key of lib/page-text.ts, C's caption and D's summary come from its
// `landmarkCompare()` and `holdSummary()`, and the frozen counter's dated line is its `frozenCounterLine()`; a test scans this
// folder's string literals for any other prose. Every number is `fmtPct1()` of two counts or `fmtInt()` of one, the same display
// helpers the Pace sentence and `quotable` use (SPEC §5.2), so a figure here is the string the metrics file quotes; a share with no
// papers reads "no papers" (SPEC §5.3). Nothing here is marked as counted (it is not part of a brief's word count).
//
// Cyber's components/charts/labels.ts at the fork commit 3ced1fb, adapted: its `chartLabel()` idea (one sentence from the chart's
// numbers is the svg's accessible name) and its "latest point" and data-table strings are replaced by this project's summaries,
// which exist in both languages; the Chinese follows STYLE-ZH.md and is checked in tests/site-charts.test.tsx with the checks of
// lib/zh.ts, as lib/page-text.ts's strings are.
import type { Bilingual, Lang } from "@/lib/i18n";
import { dayMonth, monthShort, shortDate, zhDate, zhDayMonth } from "@/lib/format";
import { fmtInt, fmtPct1 } from "@/lib/metrics/stats";
import { holdSummary, landmarkCompare, pageText, weeksText, yearLabel, type HoldTally } from "@/lib/page-text";
import type { CheckSpeed, CheckSpeedGroup, LandmarkYear } from "@/lib/schema/metrics";
import type { PaceCell, Share } from "@/lib/schema/metrics";
import type { IsoDate } from "@/lib/schema/common";
import { FIELD_INFO, type FieldId, type RungRoute } from "@/lib/vocab";
import { dayIndex } from "./scale";
import type { Bucket, Counts, PaceSeries, PaceView } from "./series";

/** The text of a two-language string in `lang`. */
export const say = (text: Bilingual, lang: Lang): string => text[lang];

/** The first letter in capitals: a clause that starts a sentence. */
const cap = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** A share as the page prints it: `fmtPct1(k, n)`, or "no papers" when there are none. */
export function figureOf(counts: Counts | Share, lang: Lang): string {
  return counts.n === 0 ? pageText("charts.noPapers", lang) : fmtPct1(counts.k, counts.n);
}

// ── Months, blocks and hover titles ──────────────────────────────────────────────────────────────

/** A bucket's name: "Oct 2026" and 「2026 年 10 月」 for a month (the month its first week starts in), "17 Aug to 13 Sep 2026" for a block. */
export function bucketLabel(bucket: Pick<Bucket, "from" | "to">, view: PaceView): Bilingual {
  if (view === "monthly") {
    const [year, month] = bucket.from.split("-").map(Number) as [number, number];
    return { en: `${monthShort(month)} ${year}`, zh: `${year} 年 ${month} 月` };
  }
  return { en: `${dayMonth(bucket.from)} to ${shortDate(bucket.to)}`, zh: `${zhDate(bucket.from)}至 ${zhDate(bucket.to)}` };
}

/** The text of a page-text key in both languages. */
const both = (key: Parameters<typeof pageText>[0]): Bilingual => ({ en: pageText(key, "en"), zh: pageText(key, "zh") });

/**
 * One series' figure in two parts: the share, "8.2%" (or "no papers" when the bucket holds none), and the counts behind it,
 * "123 of 1,500 papers" (null when there are none). A hover title and a row of the figures table both read these.
 */
export function figureParts(counts: Counts): { share: Bilingual; counts: Bilingual | null } {
  if (counts.n === 0) return { share: both("charts.noPapers"), counts: null };
  const pct = fmtPct1(counts.k, counts.n);
  return {
    share: { en: pct, zh: pct },
    counts: { en: `${fmtInt(counts.k)} of ${fmtInt(counts.n)} papers`, zh: `${fmtInt(counts.n)} 篇中有 ${fmtInt(counts.k)} 篇` },
  };
}

/** One series' figure in a hover title: "8.2% (123 of 1,500 papers)", or "no papers". */
function hoverFigure(counts: Counts): Bilingual {
  const { share, counts: of } = figureParts(counts);
  if (of === null) return share;
  return { en: `${share.en} (${of.en})`, zh: `${share.zh}（${of.zh}）` };
}

/** A bucket's hover title for one field: "Oct 2026 (provisional): A 8.2% (123 of 1,500 papers); B 3.8% (310 of 8,100 papers)". */
export function bucketHover(bucket: Bucket, field: FieldId, view: PaceView): Bilingual {
  const label = bucketLabel(bucket, view);
  const a = hoverFigure(bucket.leading[field]);
  const b = hoverFigure(bucket.all[field]);
  return {
    en: `${label.en}${bucket.provisional ? ` (${pageText("charts.provisional", "en")})` : ""}: A ${a.en}; B ${b.en}`,
    zh: `${label.zh}${bucket.provisional ? `（${pageText("charts.provisional", "zh")}）` : ""}：A ${a.zh}；B ${b.zh}`,
  };
}

// ── The Pace panels ──────────────────────────────────────────────────────────────────────────────

/** What a Pace panel's text summary needs from the metrics file: the two cells of the field, the window and its length. */
export interface PanelFacts {
  field: FieldId;
  /** A: the leading journals' cell of the field. */
  leading: PaceCell | undefined;
  /** B: all papers' cell of the field. */
  all: PaceCell | undefined;
  /** The Sunday that ends the window, `pace.window.to`. */
  windowTo: IsoDate;
  /** How many weeks the window holds, `run.json` `pace.window_weeks`. */
  windowWeeks: number;
  /** How many of the newest weeks are provisional, `pace.provisional_weeks`. */
  provisionalWeeks: number;
}

const EMPTY_SHARE: Share = { k: 0, n: 0, share: 0, ci80: [0, 1] };

/** One series' sentence of a panel's summary: "Leading journals: 8.2% in the 13 weeks to 9 Aug, up from 1.2% in 2015 to 2019." */
function seriesClause(label: Bilingual, cell: PaceCell | undefined, to: IsoDate, windowWeeks: number): Bilingual {
  const window = cell?.window ?? EMPTY_SHARE;
  const baseline = cell?.baseline ?? EMPTY_SHARE;
  const span = weeksText(windowWeeks);
  if (window.n === 0) {
    return { en: `${label.en}: no papers in the ${span.en} to ${dayMonth(to)}.`, zh: `${label.zh}：截至 ${zhDayMonth(to)}的 ${span.zh}內沒有論文。` };
  }
  const now = fmtPct1(window.k, window.n);
  const before = figureOf(baseline, "en");
  const beforeZh = figureOf(baseline, "zh");
  const verdict = cell?.vs_baseline ?? "too_few";
  const en = {
    higher: `up from ${before} in 2015 to 2019`,
    lower: `down from ${before} in 2015 to 2019`,
    no_clear_change: `no clear change from ${before} in 2015 to 2019`,
    too_few: "too few cases to compare with 2015 to 2019",
  }[verdict];
  const zh = {
    higher: `高於 2015 至 2019 年的 ${beforeZh}`,
    lower: `低於 2015 至 2019 年的 ${beforeZh}`,
    no_clear_change: `與 2015 至 2019 年的 ${beforeZh} 相比沒有明顯變化`,
    too_few: "案例太少，無法與 2015 至 2019 年比較",
  }[verdict];
  return {
    en: `${label.en}: ${now} in the ${span.en} to ${dayMonth(to)}, ${en}.`,
    zh: `${label.zh}：截至 ${zhDayMonth(to)}的 ${span.zh}內為 ${now}，${zh}。`,
  };
}

/** The words that name the two series in a summary: A is the leading journals, B all papers (page text, so a page and a summary agree). */
const LEADING = (): Bilingual => both("charts.leadingJournals");
const ALL = (): Bilingual => both("charts.allPapers");

/** A list of names as a clause reads it: "a", "a and b", "a, b and c"; Chinese lists with the enumeration comma. */
function joinNames(names: readonly Bilingual[]): Bilingual {
  const en = names.map((n) => n.en);
  const last = en.pop();
  return {
    en: last === undefined ? "" : en.length === 0 ? last : `${en.join(", ")} and ${last}`,
    zh: names.map((n) => n.zh).join("、"),
  };
}

/** More runs of empty buckets than this are named by their number instead of one by one, so a summary stays short. */
const MAX_EMPTY_RUNS = 6;

/**
 * The buckets of one series with no papers, as a clause: the runs of consecutive months or blocks ("Apr 2020 to Jun 2020"), each named
 * once; more than `MAX_EMPTY_RUNS` runs are counted instead ("9 months"). Null when the series has no empty bucket.
 */
function emptyClause(buckets: readonly Bucket[], set: "leading" | "all", field: FieldId, view: PaceView): Bilingual | null {
  const runs: Bucket[][] = [];
  let open = false;
  for (const bucket of buckets) {
    if (bucket[set][field].n > 0) {
      open = false;
    } else if (open) {
      runs.at(-1)!.push(bucket);
    } else {
      runs.push([bucket]);
      open = true;
    }
  }
  if (runs.length === 0) return null;
  if (runs.length > MAX_EMPTY_RUNS) {
    const n = runs.reduce((sum, run) => sum + run.length, 0);
    return view === "monthly" ? { en: `${fmtInt(n)} months`, zh: `${fmtInt(n)} 個月` } : { en: `${fmtInt(n)} blocks`, zh: `${fmtInt(n)} 組` };
  }
  return joinNames(runs.map((run) => {
    const first = run[0]!;
    const last = run.at(-1)!;
    if (view === "blocks") return bucketLabel({ from: first.from, to: last.to }, "blocks");
    const a = bucketLabel(first, "monthly");
    if (run.length === 1) return a;
    const b = bucketLabel(last, "monthly");
    return { en: `${a.en} to ${b.en}`, zh: `${a.zh}至 ${b.zh}` };
  }));
}

/** The clause of a panel's summary that names the months or blocks with no papers: "No papers: Leading journals in Apr 2020; All papers in ..."; null when there is none. */
function noPapersSentence(buckets: readonly Bucket[], field: FieldId, view: PaceView): Bilingual | null {
  const parts: { name: Bilingual; when: Bilingual }[] = [];
  for (const [set, name] of [["leading", LEADING()], ["all", ALL()]] as const) {
    const when = emptyClause(buckets, set, field, view);
    if (when !== null) parts.push({ name, when });
  }
  if (parts.length === 0) return null;
  const lead = both("charts.noPapers");
  return {
    en: `${cap(lead.en)}: ${parts.map((p) => `${p.name.en} in ${p.when.en}`).join("; ")}.`,
    zh: `${lead.zh}：${parts.map((p) => `${p.name.zh} ${p.when.zh}`).join("；")}。`,
  };
}

/**
 * A Pace panel's text summary, the svg's accessible name (SPEC §7: the same numbers as the figure): the field, then A's and B's
 * window figures with their verdicts against 2015 to 2019, then what the line shows and that the newest weeks are provisional.
 * The figures are `fmtPct1()` of the cells' counts, so they are the strings of `quotable`.
 */
export function paceSummary(facts: PanelFacts, series: Pick<PaceSeries, "view" | "buckets" | "from" | "end">): Bilingual {
  const a = seriesClause(LEADING(), facts.leading, facts.windowTo, facts.windowWeeks);
  const b = seriesClause(ALL(), facts.all, facts.windowTo, facts.windowWeeks);
  const first = shortDate(series.from);
  const last = shortDate(lastDay(series));
  const lastZh = zhDate(lastDay(series));
  const field = FIELD_INFO[facts.field];
  const provisional = weeksText(facts.provisionalWeeks);
  const shape = series.view === "monthly"
    ? { en: `The line shows each month from ${first} to ${last}`, zh: `線條逐月顯示 ${zhDate(series.from)}至 ${lastZh}的變化` }
    : {
      en: `The line shows ${fmtInt(series.buckets.length)} blocks of 4 weeks from ${first} to ${last}`,
      zh: `線條顯示 ${zhDate(series.from)}至 ${lastZh}，共 ${fmtInt(series.buckets.length)} 組、每組 4 週的變化`,
    };
  const none = noPapersSentence(series.buckets, facts.field, series.view);
  return {
    en: `${field.en}. ${a.en} ${b.en} ${none === null ? "" : `${none.en} `}${shape.en}. The dashed bands mark the 2015 to 2019 level. The newest ${provisional.en} are provisional.`,
    zh: `${field.zh}。${a.zh}${b.zh}${none === null ? "" : none.zh}${shape.zh}。虛線帶是 2015 至 2019 年的水準。最近 ${provisional.zh}為暫定。`,
  };
}

/** The last day an axis holds: the day before its `end`. */
function lastDay(series: Pick<PaceSeries, "buckets">): IsoDate {
  return series.buckets.at(-1)!.to;
}

/**
 * The line under the Pace panels: which weeks the figures at the top of each panel cover, and how far the data goes. The date is
 * the Sunday that ends the window (`pace.window.to`) and the data cutoff (`data_cutoff`), each as "<d Mon>" (SPEC §5.2).
 */
export function paceDataLine(windowTo: IsoDate, windowWeeks: number, cutoff: IsoDate): Bilingual {
  const span = weeksText(windowWeeks);
  return {
    en: `Figures at the top of each panel: the ${span.en} to ${dayMonth(windowTo)}. Pace data to ${dayMonth(cutoff)}.`,
    zh: `各圖上方的數字：截至 ${zhDayMonth(windowTo)}的 ${span.zh}。進度資料到 ${zhDayMonth(cutoff)}為止。`,
  };
}

// ── C and D ──────────────────────────────────────────────────────────────────────────────────────

/** A year's row of C as it is printed beside its bar: "5 of 9" and 「9 項中有 5 項」. */
export function landmarkRow(ai: number, all: number): Bilingual {
  return { en: `${fmtInt(ai)} of ${fmtInt(all)}`, zh: `${fmtInt(all)} 項中有 ${fmtInt(ai)} 項` };
}

/**
 * C's text summary and alt text: every year's row, oldest first, then the caption `landmarkCompare()` writes ("5 of 9 in 2026 so
 * far, against 4 of 46 in 2015 to 2019"). `rows` are the years drawn and `year` the edition's year.
 */
export function landmarkSummary(rows: readonly Pick<LandmarkYear, "year" | "ai" | "all">[], baseline: { ai: number; all: number }, year: number): Bilingual {
  const now = rows.find((r) => r.year === year) ?? { year, ai: 0, all: 0 };
  const compare = landmarkCompare({ year, ai: now.ai, all: now.all }, baseline);
  const list = rows.map((r) => ({ y: yearLabel(r.year), row: landmarkRow(r.ai, r.all) }));
  const lead = both("charts.landmarksSummary");
  return {
    en: `${lead.en} ${list.map((r) => `${r.y.en}: ${r.row.en}`).join("; ")}. ${cap(compare.en)}.`,
    zh: `${lead.zh}${list.map((r) => `${r.y.zh}：${r.row.zh}`).join("；")}。${compare.zh}。`,
  };
}

/** D's text summary and alt text: `holdSummary()`'s sentence, then "Too few to judge yet." while `too_few`. */
export function holdAlt(hold: HoldTally & { too_few: boolean }, afterDays: number): Bilingual {
  const sentence = holdSummary(hold, afterDays);
  if (!hold.too_few) return sentence;
  return {
    en: `${sentence.en} ${cap(pageText("charts.tooFew", "en"))}.`,
    zh: `${sentence.zh}${pageText("charts.tooFew", "zh")}。`,
  };
}

// ── Counters ─────────────────────────────────────────────────────────────────────────────────────

/** The counters whose source is frozen, shown as a dated line (`frozenCounterLine()` of lib/page-text.ts) and left out of the Monday panel (SPEC §5.7, §7). */
export const FROZEN_COUNTERS: readonly string[] = ["erdos_ai"];

// ── Check speed (R2, SPEC §7 Charts and Page text, §5.10) ─────────────────────────────────────────────────────────────────

/**
 * The window line under the check speed table (§7 Charts: "52 weeks to 20 Dec 2026"): the window's length in whole weeks, from the stored `from` and `to`
 * (a 52-week window is 364 days, so `to` less `from` plus one is a multiple of 7), then its last day.
 */
export function checkSpeedWindow(from: IsoDate, to: IsoDate): Bilingual {
  const weeks = weeksText(Math.round((dayIndex(to) - dayIndex(from) + 1) / 7));
  return { en: `${weeks.en} to ${shortDate(to)}`, zh: `${zhDate(to)}為止的 ${weeks.zh}` };
}

/**
 * The rung and route a check speed group is labelled by (§7 Charts): `routeBadge(rung, route)` of the group's first counted entry, so "Checked · peer review"
 * and "Confirmed · another team"; `applied` has no route and reads the rung's own label, "Applied".
 */
export const CHECK_SPEED_BADGE: Record<CheckSpeedGroup, { rung: "checked" | "confirmed" | "applied"; route: RungRoute | null }> = {
  peer_review: { rung: "checked", route: "peer_review" },
  machine_proof: { rung: "checked", route: "machine_proof" },
  rerun: { rung: "checked", route: "rerun" },
  experts: { rung: "checked", route: "experts" },
  curator: { rung: "checked", route: "curator" },
  independent_paper: { rung: "confirmed", route: "independent_paper" },
  trial: { rung: "confirmed", route: "trial" },
  applied: { rung: "applied", route: null },
};

/** `checkSpeedLine()`'s `since` (§7 Page text): the later of the window's `from` and the file's `rules_v05_from`, whose first date counts for a result first published before it. */
export function checkSpeedSince(speed: Pick<CheckSpeed, "window">, rulesFrom: IsoDate | undefined): IsoDate {
  return rulesFrom !== undefined && rulesFrom > speed.window.from ? rulesFrom : speed.window.from;
}
