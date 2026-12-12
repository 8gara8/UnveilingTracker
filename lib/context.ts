// The English agent's contexts (SPEC §4.15, §8.5). `buildContext()` builds the filing context of a morning, `drafts/context.json`, in memory for each
// attempt from the pack, the day's metrics, the config and the stored records, parses it with `FilingContext` and prints it with `printJson()`.
// `buildIssueContext()` builds the issue context of a Saturday, `drafts/issue-context.json`, the same way from the stored records alone, parses it with
// `IssueContext` and prints it. The validator uses only these in-memory copies (or the ones the stages keep in `logs/`), never the files the agent can
// write. Pure: every input is passed in, nothing is read or written here (`lib/run-inputs.ts` and `scripts/build-context.ts` read).
// Everything that came from a feed is data, already sanitised by collect and wrapped here (`wrapUntrusted()`): a candidate's title and
// abstract (SPEC §4.15) and also its journal and article types, which are a feed's words too (STYLE.md §13: "in the source pack and
// the context, every untrusted string is wrapped", as `lib/pack-md.ts` wraps them in the Markdown).
//
// The parts of the filing context, each with the sentence of §4.15 it implements:
//   - `recentFindings()`: the findings whose `briefs` hold a date from D - 30 to D - 1, in id order, each as `filedAs()` files it on D.
//   - `openClaims()`: the AI-role findings still at a claimed rung, big claims first, then the newest checked ones, cut to `open_claims_max`: the
//     stored findings a second route may lift, each with its sources and artefacts (`filingConfig()` is the config the filing context carries).
//   - `contextReports()`: every report JL upheld that has no correction yet, and at most `reports_max` open ones, `dangerous` first.
//   - `contextConfig()`: the word lists, `field_cap`, the fields with their subfields, the source kinds and the allowlist summary.
// The parts of the issue context:
//   - `buildIssueContext()`: the week's findings, Breaking ids, ladder and waiting big claims (the facts of `issueWindowFacts()`, the function
//     publish's `applyIssue()` also calls, given their text here), the trend figures (`trendChartsOf()`), the Learn pieces (`storedLearn()`) and
//     candidates (`learnCandidates()`), the budgets and the config.
// The weekday formats' parts stay for the Ledger seeder and for the contexts stored before R3 (SPEC §4.15 "LegacyAgentContext"); no morning builds them:
//   - `ledgerForSunday()`: the deep dive candidates, their reasons (`news`, `anniversary`, `rotation`), the order and the first 10, each with its
//     stored record in English (`storedFindingOf()`); `learnCandidates()` ranks the same way for a Saturday (`rankCandidates()` is the one core).
//   - `weekOf()`: the findings in the story or items of the seven editions D - 7 to D - 1, the rung entries recorded in those days on any stored
//     finding, the week's setbacks and its `field_counts`. Publish writes the review's `field_counts`, `fell` and `setbacks` with its own reading of
//     the same sentences (`weekReview()` in lib/apply.ts, which this file does not call: it needs no context), so the two agree only as long as both
//     are changed together; `tests/context.test.ts` ("agrees with the Monday review publish writes") fails if only one moves.
//
// A stored finding a context lists but cannot find (a report, a brief's story, a deep dive or the window's facts name it, and no readable file holds
// it) is left out and reported as a note (`BuiltContext.notes`, also passed to `log`), never invented. §4.15 sets no size limit on the
// context, so none is enforced here.
//
// P6 adds `buildZhContext()` (SPEC §4.6, the Chinese pass's context) to this file; the English contexts are all that is built now. The seams it
// plugs into are `storedFindingOf()` (the Chinese context's backlog reads the same stored records) and `recentFindings()`.
//
// Cyber's lib/context.ts at the fork commit 3ced1fb, adapted: `buildContext(i, log?)` returning `{ context, text }`, the pure
// `assemble()` and the final schema `parse()` and `printJson()` are Cyber's, and so is the `ContextInput` that carries every
// input; its three trims, its size limit and its line limit are not kept (§4.15 has none), and its domain parts (its metrics
// quotable rows, regions preview, watch windows, recent items, yesterday, claims and tier config) give way to this project's Pace
// values, recent findings, open claims, reports and config.

import type { LoadedConfig } from "./config";
import type { Checker } from "./schema/config";
import { addDays, isSaturday, taipeiTimestamp } from "./dates";
import { byCodeUnit, compareFindingIds } from "./ids";
import { compareSignificance, filedAs, hasAiRole, isBigClaimWaiting, isBriefable, isOpen, type FilingCorrection } from "./items";
import { issueWindowFacts, type IssueWindowFacts } from "./issue-window";
import { printJson } from "./json-schema";
import type { StoredWorld } from "./apply";
import { RUNG_EVIDENCE, changeEntry, isClaimedRung, isCountedRung, isFellRung, routeOf, rungAt, standingOn, type EvidenceNeed } from "./rungs";
import { FIELD_CAP } from "./rules/structure";
import { FIELD_BUDGET, ISSUE_PAGE_MAX, ISSUE_PAGE_TARGET, LEARN_TEXT } from "./rules/words";
import { ISSUE_FIELD_CAP, LEARN_REPEAT_ISSUES } from "./rules/issues";
import type { StringField } from "./rules/strings";
import { wrapUntrusted } from "./sanitize";
import type { Brief, DayFile, RungChange, WeekdayBrief, WhyToday } from "./schema/brief";
import type { IsoDate, TrendChart } from "./schema/common";
import type { Finding } from "./schema/finding";
import { ISSUE_DEVELOPMENTS_MAX, ISSUE_WAITING_MAX, type Issue } from "./schema/issue";
import type { LearnPiece } from "./schema/learn";
import type { MetricsFile } from "./schema/metrics";
import type { Correction, FlaggedRecord, Report } from "./schema/misc";
import type { Pack } from "./schema/pack";
import {
  FilingContext, IssueContext, LEDGER_CANDIDATES_MAX, type ContextConfig, type ContextPublisher, type ContextReport, type ContextRoute, type FilingConfig,
  type IssueFinding, type LearnCandidate, type LedgerCandidate, type OpenClaim, type RecentFinding, type RungProposal, type StoredFinding,
  type StoredLearn, type WeekContext, type WeekFinding,
} from "./schema/context";
import { catchUpDates } from "./stored-records";
import { normalizeUrl } from "./urls";
import { FIELDS, REMOVED_TEXT, SOURCE_KIND_INFO, TREND_CHARTS, formatForRun, type FieldId, type SourceKind } from "./vocab";

// ── The windows (SPEC §4.15) ─────────────────────────────────────────────────────────────────────

/** `recent_findings`: the briefs dated D - 30 to D - 1. */
export const RECENT_DAYS = 30;
/** `week`: the seven editions D - 7 to D - 1. */
export const WEEK_DAYS = 7;
/** A candidate's `first_brief` is before D - 6, and `news` is a change dated D - 6 to D. */
export const NEWS_DAYS = 6;
/** `anniversary`: `first_published` falls on the month and day of a date D - 3 to D + 3. */
export const ANNIVERSARY_DAYS = 3;
/** A deep dive on a finding in a brief dated D - 182 to D - 7 (the 26 Sundays before D) takes it out of the candidates. */
export const DEEP_DIVE_LOOKBACK_DAYS = 182;
/** `rotation`: no brief dated D - 42 to D - 7 (the 6 Sundays before D) has a deep dive on a finding of the candidate's field. */
export const ROTATION_DAYS = 42;
/** The last day of both deep dive windows: D - 7, the Sunday before D. */
const PREVIOUS_SUNDAY_DAYS = 7;

/** Where a helper says that it left something out; `buildContext()` collects these as its notes. */
export type NoteSink = (line: string) => void;

// ── A stored finding in English ──────────────────────────────────────────────────────────────────

/**
 * A stored finding as the context carries it (SPEC §4.15): its English record with the field, kind and significance that `filedAs()`
 * gives on `date`, and with no `subfield`, `artefacts`, reactions or figure. `ai` is the filed one (its role and confidence as the
 * corrections leave them). From R1 each rung entry carries its route as `routeOf()` reads it with `checkers` (the entries of `checkers.json`; an
 * entry with no stored route shows the route `legacyRoute()` gives it) and its checks, and the copy holds `big_if_holds` (English) and
 * `artefacts.released` (SPEC §4.3 "RungEntry.route", "Copies").
 */
export function storedFindingOf(f: Finding, corrections: readonly FilingCorrection[], date: string, checkers: readonly Checker[] = []): StoredFinding {
  const filed = filedAs(f, corrections, date);
  const e = f.explainer;
  return {
    id: f.id,
    title: f.title.en,
    field: filed.field,
    kind: filed.kind,
    significance: filed.significance,
    explainer: {
      found: e.found.en,
      matters: e.matters.en,
      ai_helped: e.ai_helped === null ? null : e.ai_helped.en,
      how_sure: e.how_sure.en,
      background: e.background.en,
      could_lead: e.could_lead.en,
    },
    ai: structuredClone(filed.ai),
    big_if_holds: f.big_if_holds === null ? null : f.big_if_holds.en,
    released: [...f.artefacts.released],
    rung_history: f.rung_history.map((r) => ({
      ...structuredClone(r), route: routeOf(r, f, corrections, checkers), note: r.note === null ? null : r.note.en,
    })),
    since_then: f.since_then.map((s) => ({ date: s.date, text: s.text.en, source_ids: [...s.source_ids] })),
    sources: structuredClone(f.sources),
    first_published: f.first_published,
  };
}

// ── recent_findings ──────────────────────────────────────────────────────────────────────────────

/** What `recentFindings()` reads besides the findings: the `checkers.json` entries `routeOf()` needs, and the dates of the catch-up findings. */
export interface RecentExtras {
  /** The entries of `config/checkers.json`, for the route of an entry recorded before R1 (default none). */
  checkers?: readonly Checker[];
  /** A catch-up finding's id to the `date` of the special issue that lists it (`catchUpDates()`): its date for the 30-day window (default none). */
  catchUp?: ReadonlyMap<string, string>;
}

/**
 * `recent_findings` (SPEC §4.15, §4.16 "Duplicates on later mornings"): the findings whose `briefs` hold a date from D - 30 to D - 1, or a
 * `catch_up` finding whose special issue's date (`extras.catchUp`) is in them, in id order (`compareFindingIds()`): id, English title, field and
 * significance as `filedAs()` files them on D, the stored rung with its route as `routeOf()` reads it for the entry that put the finding on
 * that rung, `big_if_holds` in English and the artefacts.
 */
export function recentFindings(findings: readonly Finding[], corrections: readonly FilingCorrection[], date: string, extras: RecentExtras = {}): RecentFinding[] {
  const from = addDays(date, -RECENT_DAYS);
  const to = addDays(date, -1);
  const within = (d: string): boolean => d >= from && d <= to;
  const checkers = extras.checkers ?? [];
  return findings
    .filter((f) => f.briefs.some(within) || (f.catch_up && within(extras.catchUp?.get(f.id) ?? "")))
    .sort((a, b) => compareFindingIds(a.id, b.id))
    .map((f) => {
      const filed = filedAs(f, corrections, date);
      return {
        id: f.id, title: f.title.en, field: filed.field, rung: f.rung, route: routeOf(changeEntry(f), f, corrections, checkers),
        significance: filed.significance, big_if_holds: f.big_if_holds === null ? null : f.big_if_holds.en, artefacts: structuredClone(f.artefacts),
      };
    });
}

// ── ledger_for_sunday ────────────────────────────────────────────────────────────────────────────

/**
 * What the lists read of a stored brief: its date, what it shows (story and items) and its deep dive. A stored `Brief` fits: a weekday brief with
 * all of them, and a day file (R3's) with `items` alone, since it has no story and no deep dive.
 */
export type ContextBrief =
  | Pick<WeekdayBrief, "date" | "story" | "items" | "deep_dive">
  | (Pick<DayFile, "date" | "items"> & { story?: undefined; deep_dive?: undefined });

/** What `ledgerForSunday()` reads: the day, every stored finding, every stored correction and the briefs of the last 182 days. */
export interface LedgerInput {
  date: string;
  findings: readonly Finding[];
  corrections: readonly FilingCorrection[];
  /** Briefs of any dates: only those dated D - 182 to D - 7 are read (the deep dives of the 26 Sundays before D). */
  briefs: readonly Pick<ContextBrief, "date" | "deep_dive">[];
  /** The `checkers.json` entries, for the route of an entry recorded before R1 (default none). */
  checkers?: readonly Checker[];
}

/**
 * The fields a deep dive covered in the briefs dated D - 42 to D - 7 (SPEC §4.15 `rotation`), each as `filedAs()` files the deep
 * dived finding on D. A brief that names a finding no readable file holds covers nothing and is reported to `note`.
 */
function fieldsCovered(i: LedgerInput, byId: ReadonlyMap<string, Finding>, note?: NoteSink): Set<FieldId> {
  const from = addDays(i.date, -ROTATION_DAYS);
  const to = addDays(i.date, -PREVIOUS_SUNDAY_DAYS);
  const covered = new Set<FieldId>();
  for (const b of i.briefs) {
    if (b.date < from || b.date > to || b.deep_dive === undefined || b.deep_dive === null) continue;
    const dived = byId.get(b.deep_dive.finding_id);
    if (dived === undefined) {
      note?.(`CONTEXT_ROTATION_UNKNOWN the deep dive of ${b.date} is on ${b.deep_dive.finding_id}, which is not stored: its field counts as not covered`);
    } else {
      covered.add(filedAs(dived, i.corrections, i.date).field);
    }
  }
  return covered;
}

/**
 * True when a recorded change, a dated later fact or an added source falls from D - 6 to D, the seed's own not counted (SPEC §4.15 `news`), nor
 * a catch-up's: an entry `by` "catch_up" and a source added on the date of the catch-up entries are records of a result's past written at once,
 * as the seed's are (SPEC §4.16 "The catch-up mark").
 */
function hasNews(f: Finding, date: string): boolean {
  const from = addDays(date, -NEWS_DAYS);
  const within = (d: string): boolean => d >= from && d <= date;
  const catchUpOn = f.rung_history.find((r) => r.by === "catch_up")?.recorded;
  return f.rung_history.some((r) => r.by !== "seed" && r.by !== "catch_up" && within(r.recorded))
    || f.since_then.some((s) => within(s.date))
    || f.sources.some((s) => s.seen_as !== "seed" && !(f.catch_up && s.added === catchUpOn) && within(s.added));
}

/** True when `first_published` falls on the month and day of one of the dates D - 3 to D + 3, in an earlier year than that date (SPEC §4.15 `anniversary`). */
function isAnniversary(f: Finding, date: string): boolean {
  const monthDay = f.first_published.slice(5);
  const year = f.first_published.slice(0, 4);
  for (let k = -ANNIVERSARY_DAYS; k <= ANNIVERSARY_DAYS; k++) {
    const day = addDays(date, k);
    if (day.slice(5) === monthDay && day.slice(0, 4) > year) return true;
  }
  return false;
}

/**
 * The ranking core of `ledgerForSunday()` and `learnCandidates()` (SPEC §4.15 `ledger_for_sunday`, §4.15 `learn.candidates`): the stored findings that
 * are a history entry or whose `first_brief` is before D - 6, but for the ids in `excluded`, that `filedAs()` files on D so a brief may carry
 * them (`isBriefable()`), each with its reasons in the order `news`, `anniversary`, `rotation` (`rotation` when its field as filed on D is not in
 * `covered`), the ones with no reason left out; ranked by news, then anniversary, then rotation (in each, those with the reason first), then
 * the significance as filed on D (Landmark first), then the newest `first_published`, then id; the first 10.
 */
function rankCandidates(
  findings: readonly Finding[], corrections: readonly FilingCorrection[], date: string, excluded: ReadonlySet<string>, covered: ReadonlySet<FieldId>,
  checkers: readonly Checker[],
): LedgerCandidate[] {
  const youngest = addDays(date, -NEWS_DAYS);
  const rows: LedgerCandidate[] = [];
  for (const f of findings) {
    if (!f.history && !(f.first_brief !== null && f.first_brief < youngest)) continue;
    if (excluded.has(f.id)) continue;
    const filed = filedAs(f, corrections, date);
    if (!isBriefable(filed)) continue;
    const reasons: WhyToday[] = [];
    if (hasNews(f, date)) reasons.push("news");
    if (isAnniversary(f, date)) reasons.push("anniversary");
    if (!covered.has(filed.field)) reasons.push("rotation");
    if (reasons.length === 0) continue;
    rows.push({ ...storedFindingOf(f, corrections, date, checkers), reasons });
  }
  const first = (r: LedgerCandidate, why: WhyToday): number => (r.reasons.includes(why) ? 0 : 1);
  rows.sort((a, b) =>
    first(a, "news") - first(b, "news")
    || first(a, "anniversary") - first(b, "anniversary")
    || first(a, "rotation") - first(b, "rotation")
    || compareSignificance(a.significance, b.significance)
    || byCodeUnit(b.first_published, a.first_published)
    || compareFindingIds(a.id, b.id));
  return rows.slice(0, LEDGER_CANDIDATES_MAX);
}

/**
 * `ledger_for_sunday` (SPEC §4.15, for a Sunday `date`): up to 10 candidates for the deep dive, ranked.
 *
 * A candidate is a stored finding that is a history entry or whose `first_brief` is before D - 6, unless a brief dated D - 182 to
 * D - 7 had a deep dive on it, or `filedAs()` files it on D with no AI role below Landmark or as a setback with no AI role or
 * below Major (`isBriefable()`). Its reasons, in this order: `news`, `anniversary`, `rotation`. One with no reason is left out; the
 * rest are ranked by news, then anniversary, then rotation (in each, those with the reason first), then the significance as filed
 * on D (Landmark first), then the newest `first_published`, then id, and the first 10 are kept.
 *
 * From R3 no run builds it: the deep dive retired and the Saturday issue's Learn candidates (`learnCandidates()`) rank the same way. The
 * function stays for the weekday formats' stored contexts and their tests (SPEC §4.15 "LegacyAgentContext").
 */
export function ledgerForSunday(i: LedgerInput, note?: NoteSink): LedgerCandidate[] {
  const byId = new Map(i.findings.map((f) => [f.id, f] as const));
  const shownFrom = addDays(i.date, -DEEP_DIVE_LOOKBACK_DAYS);
  const shownTo = addDays(i.date, -PREVIOUS_SUNDAY_DAYS);
  const dived = new Set(
    i.briefs.flatMap((b) => (b.date >= shownFrom && b.date <= shownTo && b.deep_dive !== undefined && b.deep_dive !== null ? [b.deep_dive.finding_id] : [])),
  );
  return rankCandidates(i.findings, i.corrections, i.date, dived, fieldsCovered(i, byId, note), i.checkers ?? []);
}

// ── week ─────────────────────────────────────────────────────────────────────────────────────────

/** What `weekOf()` reads: the Monday, every stored finding and correction, and the briefs of the seven editions before it. */
export interface WeekInput {
  date: string;
  findings: readonly Finding[];
  /** The stored corrections, and for publish a draft's own as `draftFilings()` makes them (SPEC §4.10). */
  corrections: readonly FilingCorrection[];
  /** Briefs of any dates: only those dated D - 7 to D - 1 are read. */
  briefs: readonly Pick<ContextBrief, "date" | "story" | "items">[];
}

/** The ids in the `story` and `items` of the briefs dated D - 7 to D - 1, each once, in id order (SPEC §4.5: the week's findings). */
export function weekShownIds(briefs: WeekInput["briefs"], date: string): string[] {
  const from = addDays(date, -WEEK_DAYS);
  const to = addDays(date, -1);
  const ids = new Set<string>();
  for (const b of briefs) {
    if (b.date < from || b.date > to) continue;
    if (b.story !== undefined && b.story !== null) ids.add(b.story.finding_id);
    for (const item of b.items) ids.add(item.finding_id);
  }
  return [...ids].sort(compareFindingIds);
}

/**
 * The week `rung_changes` (SPEC §4.15): the rung entries recorded from D - 7 to D - 1 on any stored finding, a script's included,
 * whether or not the finding is in the week's story or items. An entry is a change when it has an entry before it to change from,
 * is not one the Ledger seed wrote (`by` "seed") and, for a finding a draft created (`history` false), was not recorded in the
 * edition that first showed it (that entry is how the finding was first recorded, not a change). For a Ledger seed (`history` true)
 * the seed's entry is the baseline, so an entry the script or the agent records on the day an edition first shows the finding is a
 * change. A change's `date` is the entry's own date. In finding id order, then entry order.
 */
function weekRungChanges(findings: readonly Finding[], date: string): RungChange[] {
  const from = addDays(date, -WEEK_DAYS);
  const to = addDays(date, -1);
  const out: RungChange[] = [];
  for (const f of [...findings].sort((a, b) => compareFindingIds(a.id, b.id))) {
    f.rung_history.forEach((entry, k) => {
      const by = entry.by;
      if (k === 0 || by === "seed" || by === "catch_up" || entry.recorded < from || entry.recorded > to || (entry.recorded === f.first_brief && !f.history)) return;
      out.push({ finding_id: f.id, from: f.rung_history[k - 1]!.rung, to: entry.rung, date: entry.date, by });
    });
  }
  return out;
}

/**
 * `week` (SPEC §4.5, §4.15, for a Monday `date`), everything as `filedAs()` files it on D:
 *  - `findings`: those in the story or items of the briefs dated D - 7 to D - 1, each once, in id order, with the stored rung;
 *  - `rung_changes`: see `weekRungChanges()`;
 *  - `setbacks`: the findings filed as setbacks that were first briefed (`first_brief`) in those seven days, a history entry not
 *    counted, as in `field_counts`, in id order;
 *  - `field_counts`: for each field in `FIELDS` order, `reported`, the findings (not history entries) first briefed in those days
 *    and filed under the field, and `counted`, those of them not filed as setbacks whose rung is now counted.
 * A finding the briefs show that no readable file holds is left out of `findings` and reported to `note`.
 */
export function weekOf(i: WeekInput, note?: NoteSink): WeekContext {
  const from = addDays(i.date, -WEEK_DAYS);
  const to = addDays(i.date, -1);
  const byId = new Map(i.findings.map((f) => [f.id, f] as const));
  const filed = (f: Finding) => filedAs(f, i.corrections, i.date);

  const shown: WeekFinding[] = [];
  for (const id of weekShownIds(i.briefs, i.date)) {
    const f = byId.get(id);
    if (f === undefined) {
      note?.(`CONTEXT_WEEK_UNKNOWN an edition of the week shows ${id}, which is not stored: it is not in the week's findings`);
      continue;
    }
    const x = filed(f);
    shown.push({ id: f.id, title: f.title.en, field: x.field, kind: x.kind, significance: x.significance, rung: f.rung });
  }

  const first = i.findings.filter((f) => !f.history && f.first_brief !== null && f.first_brief >= from && f.first_brief <= to);
  return {
    findings: shown,
    rung_changes: weekRungChanges(i.findings, i.date),
    setbacks: first.filter((f) => filed(f).kind === "setback").map((f) => f.id).sort(compareFindingIds),
    field_counts: FIELDS.map((field) => {
      const mine = first.filter((f) => filed(f).field === field);
      return { field, reported: mine.length, counted: mine.filter((f) => filed(f).kind !== "setback" && isCountedRung(f.rung)).length };
    }),
  };
}

// ── reports ──────────────────────────────────────────────────────────────────────────────────────

/** What `contextReports()` reads: every stored report and finding, the corrections, and the cap on open reports. */
export interface ReportsInput {
  date: string;
  reports: readonly Report[];
  findings: readonly Finding[];
  corrections: readonly FilingCorrection[];
  /** `budgets.reports_max`: the most open reports the context holds. */
  max: number;
  /** The `checkers.json` entries, for the route of an entry recorded before R1 (default none). */
  checkers?: readonly Checker[];
}

/** Oldest first: by the time received, then by id. */
const oldestFirst = (a: Report, b: Report): number => Date.parse(a.received) - Date.parse(b.received) || byCodeUnit(a.id, b.id);

/**
 * `reports` (SPEC §4.15, §8.9): every report JL upheld (`decided_by` "jl") that has no correction yet, then at most `max` open
 * reports, `dangerous` ones first and then the rest, each group oldest first; each carries its finding's stored record as filed on
 * D, and its evidence link normalised (`normalizeUrl()`, which intake already applied). A report whose finding no readable file holds is
 * left out and reported to `note`. A report the agent decided, one that is
 * rejected and one already answered by a correction are not for the agent.
 */
export function contextReports(i: ReportsInput, note?: NoteSink): ContextReport[] {
  const upheld = i.reports.filter((r) => r.status === "upheld" && r.decided_by === "jl" && r.correction_id === null).sort(oldestFirst);
  const open = i.reports.filter((r) => r.status === "open");
  const dangerous = open.filter((r) => r.kind === "dangerous").sort(oldestFirst);
  const others = open.filter((r) => r.kind !== "dangerous").sort(oldestFirst);
  const chosen = [...upheld, ...[...dangerous, ...others].slice(0, Math.max(0, i.max))];
  const byId = new Map(i.findings.map((f) => [f.id, f] as const));
  const out: ContextReport[] = [];
  for (const r of chosen) {
    const f = byId.get(r.finding_id);
    if (f === undefined || (r.status !== "open" && r.status !== "upheld")) {
      note?.(`CONTEXT_REPORT_UNKNOWN ${r.id} is about ${r.finding_id}, which is not stored: it is left out`);
      continue;
    }
    out.push({
      id: r.id,
      status: r.status,
      finding_id: r.finding_id,
      kind: r.kind,
      evidence_url: r.evidence_url === null ? null : normalizeUrl(r.evidence_url),
      finding: storedFindingOf(f, i.corrections, i.date, i.checkers),
    });
  }
  return out;
}

// ── config ───────────────────────────────────────────────────────────────────────────────────────

const publisher = (id: string, name: string, hosts: readonly string[], kinds: readonly SourceKind[]): ContextPublisher =>
  ({ id, name, hosts: [...hosts], kinds: [...kinds] });

/**
 * The allowlist summary (SPEC §4.15, §4.11, §4.15): where a source of each kind may be, as one entry for each publisher, resolver,
 * registry, reaction source, lab and checker, then one for each platform and page of `post-hosts.json` (kind `post`), then one for the
 * institutions the statement suffixes name (kind `statement` only: an institution's researcher pages reach the agent as their own `pages`
 * entries). A publisher with `reaction_paths` also gives `reaction`. The paths and the type lists stay with `isPrimary()`; the summary is for the agent.
 */
export function allowlistSummary(config: Pick<LoadedConfig, "sourceTiers" | "labs" | "checkers" | "postHosts">): ContextPublisher[] {
  const t = config.sourceTiers;
  return [
    ...t.publishers.map((p) => publisher(p.id, p.name, p.hosts, p.reaction_paths.length > 0 && !p.kinds.includes("reaction") ? [...p.kinds, "reaction"] : p.kinds)),
    ...t.resolvers.map((r) => publisher(r.id, r.name, r.hosts, r.kinds)),
    ...t.registries.map((r) => publisher(r.id, r.name, r.hosts, r.kinds)),
    ...t.reaction_sources.map((r) => publisher(r.id, r.name, r.hosts, ["reaction"])),
    ...config.labs.labs.map((l) => publisher(l.id, l.name, l.hosts, ["lab_post"])),
    ...config.checkers.checkers.map((c) => publisher(c.id, c.name, c.hosts, ["checker"])),
    ...config.postHosts.platforms.map((p) => publisher(p.id, p.name, p.hosts, ["post"])),
    ...config.postHosts.pages.map((p) => publisher(p.id, p.name, p.hosts, ["post"])),
    publisher("institutions", "Universities, government bodies, institutes and publishers' press offices", t.statement_suffixes, ["statement"]),
  ];
}

/** What each need of `RUNG_EVIDENCE` says, in words for the agent (SPEC §4.12 "The needs"). The validator computes the facts; these are for the reader. */
export const NEED_WORDS: Readonly<Record<EvidenceNeed, string>> = {
  setback: "the finding is filed as a setback",
  lists_rung: "the source is on a checker's page that lists this rung",
  independent: "the source is from a team other than the original's",
  trial: "the finding names a trial in artefacts.trial",
  outside: "the source's person or checker is not the finding's own team",
  two_experts: "two outside posts from two persons of two affiliations, quoted in checks",
  accepted: "the proof was accepted outside the team: a mathlib page or master path, a curator's record or an outside post",
  open: "the finding is Open: its team's code, data or weights are released",
  second_route: "a different Checked route from a different party than an earlier Checked entry",
};

/**
 * `config.routes` (SPEC §4.15): the route table, built from `RUNG_EVIDENCE` so it cannot drift from what the validator
 * takes. One row for each rung and route and set of needs, in the table's order, listing the kinds those routes take once each and the needs
 * in words (`NEED_WORDS`); Applied's two sets of needs and Disputed's post row are separate rows, as the spec's table has them.
 */
export function contextRoutes(): ContextRoute[] {
  const rows: ContextRoute[] = [];
  for (const [rung, routes] of Object.entries(RUNG_EVIDENCE) as [ContextRoute["rung"], (typeof RUNG_EVIDENCE)[ContextRoute["rung"]]][]) {
    for (const r of routes) {
      const needs = r.needs.map((n) => NEED_WORDS[n]);
      const row = rows.find((o) => o.rung === rung && o.route === r.route && o.needs.length === needs.length && o.needs.every((n, k) => n === needs[k]));
      if (row === undefined) rows.push({ rung, route: r.route, kinds: [r.kind], needs });
      else if (!row.kinds.includes(r.kind)) row.kinds.push(r.kind);
    }
  }
  return rows;
}

/**
 * The config the rules read and the agent follows (SPEC §4.15): the English hype words and jargon, `field_cap` (the constant
 * `FIELD_CAP`, which no config file holds), each field's subfield ids and names from `fields.json`, the source kinds, the
 * allowlist summary and the route table. It carries no `dual-use.json` list: the validator reads it (§4.11).
 */
export function contextConfig(config: LoadedConfig): ContextConfig {
  return {
    hype_words: [...config.hypeWords.en],
    jargon: config.jargon.words.map((w) => w.en),
    field_cap: FIELD_CAP,
    fields: FIELDS.map((id) => ({ id, subfields: config.index.subfields[id].map((s) => ({ id: s.id, name: s.en })) })),
    source_kinds: (Object.keys(SOURCE_KIND_INFO) as SourceKind[]).map((id) => ({ id, label: SOURCE_KIND_INFO[id].en, means: SOURCE_KIND_INFO[id].means })),
    allowlist: allowlistSummary(config),
    routes: contextRoutes(),
  };
}

/**
 * The config of the filing context (SPEC §4.15 "FilingContext"): `contextConfig()` without `field_cap`, since a day has no per-field cap (the issue's
 * cap is the issue context's `budgets.issue_field_cap`). `contextConfig()` itself is unchanged for the readers of the weekday formats' context.
 */
export function filingConfig(config: LoadedConfig): FilingConfig {
  const { field_cap: _fieldCap, ...rest } = contextConfig(config);
  return rest;
}

// ── open_claims ──────────────────────────────────────────────────────────────────────────────────

/** What `openClaims()` reads: the day, every stored finding and correction, and the cap (`budgets.open_claims_max`). */
export interface OpenClaimsInput {
  date: string;
  findings: readonly Finding[];
  corrections: readonly FilingCorrection[];
  /** `budgets.open_claims_max`: the most claims the context lists. */
  max: number;
}

/**
 * `open_claims` (SPEC §4.15 "FilingContext"): the stored findings the filing agent may look at for a second route. Each finding is read as
 * `filedAs()` files it on D and kept when it has an AI role. First those at `claimed` or `preprint` (the stored rung, as `recentFindings()` reads
 * it): the big claims waiting (`isBigClaimWaiting()`) first, then the newest `first_published`, then id; after them those at `checked`, the newest
 * `first_published` first, then id; at most `max` in all. A disputed, retracted, confirmed or applied finding is never listed. Each entry is a copy:
 * the English title, the field, kind and significance as filed on D, the rung, `big_if_holds` in English or null, `first_published`, `ai` as filed
 * (with `who`), the artefacts that name a record (`doi`, `arxiv`, `lean`, `released`), the Open mark and the sources' kind, publisher and URL.
 */
export function openClaims(i: OpenClaimsInput): OpenClaim[] {
  const rows = i.findings.flatMap((f) => {
    const filed = filedAs(f, i.corrections, i.date);
    return hasAiRole(filed) ? [{ f, filed }] : [];
  });
  const newestFirst = (a: Finding, b: Finding): number => byCodeUnit(b.first_published, a.first_published) || compareFindingIds(a.id, b.id);
  const claimed = rows.filter((r) => isClaimedRung(r.f.rung)).sort((a, b) => Number(isBigClaimWaiting(b.f)) - Number(isBigClaimWaiting(a.f)) || newestFirst(a.f, b.f));
  const checked = rows.filter((r) => r.f.rung === "checked").sort((a, b) => newestFirst(a.f, b.f));
  return [...claimed, ...checked].slice(0, Math.max(0, i.max)).map(({ f, filed }) => ({
    id: f.id,
    title: f.title.en,
    field: filed.field,
    kind: filed.kind,
    significance: filed.significance,
    rung: f.rung,
    big_if_holds: f.big_if_holds === null ? null : f.big_if_holds.en,
    first_published: f.first_published,
    ai: structuredClone(filed.ai),
    artefacts: structuredClone({ doi: f.artefacts.doi, arxiv: f.artefacts.arxiv, lean: f.artefacts.lean, released: f.artefacts.released }),
    open: isOpen(f),
    sources: f.sources.map((s) => ({ kind: s.kind, publisher: s.publisher, url: s.url })),
  }));
}

// ── The context ──────────────────────────────────────────────────────────────────────────────────

/** Everything `buildContext()` reads for one attempt. */
export interface ContextInput {
  date: string;
  /** Epoch ms on the run's clock: the context's `deadline`, written with the +08:00 offset. */
  deadline: number;
  /** packs/D.json: its `date` is D. */
  pack: Pack;
  /** The day's metrics (`metricsFor()` in lib/run-inputs.ts): its `date` is D. */
  metrics: MetricsFile;
  config: LoadedConfig;
  /** Every stored finding (`readFindings()`): `recent_findings` reads each finding's own `briefs`, `open_claims` all of them. */
  findings: readonly Finding[];
  /** Every stored correction (`readCorrections()`); `[]` when there is none. */
  corrections: readonly Correction[];
  /**
   * The stored issues, for the date a catch-up finding counts as briefed on (`catchUpDates()`, SPEC §4.16 "Duplicates on later mornings"); [] or
   * absent when there is none. Only the special issues' dates and developments are read.
   */
  issues?: readonly Pick<Issue, "format" | "date" | "developments">[];
  /** Every stored report (`readReports()`, after the morning's intake); the context holds those SPEC §8.9 sends. */
  reports: readonly Report[];
  /** What the rung watch (§5.8) and the safety check (§8.9) left for the agent (`logs/D.recheck.json`); null when the re-check did not run. */
  recheck: { proposals: readonly RungProposal[]; flagged: readonly FlaggedRecord[] } | null;
}

export interface BuiltContext {
  /** FilingContext.parse()d (SPEC §4.15) */
  context: FilingContext;
  /** printJson() from lib/json-schema.ts plus "\n". */
  text: string;
  /** What the lists left out because no readable file held a finding they name, one line each (also passed to `log`). */
  notes: string[];
}

/**
 * The context before it is parsed. It shares its arrays and objects with the inputs where it can: `buildContext()`'s
 * `FilingContext.parse()` builds the result's own, which a test holds (nothing in the context is an input's node).
 */
function assemble(i: ContextInput, note: NoteSink): FilingContext {
  const b = i.config.run.budgets;
  return {
    date: i.date,
    format: formatForRun(i.date),
    window: { start: i.pack.window.start, end: i.pack.window.end },
    deadline: taipeiTimestamp(new Date(i.deadline)),
    budgets: {
      web_fetches: b.web_fetches,
      findings_max: b.findings_max,
      typical_findings: [b.typical_findings[0], b.typical_findings[1]],
      deep_read_max: b.deep_read_max,
      words_target: b.words_target,
      words_max: b.words_max,
      reading_grade_soft: b.reading_grade_soft,
      reading_grade_max: b.reading_grade_max,
    },
    candidates: i.pack.candidates.map((c) => {
      const wrap = (text: string): string => wrapUntrusted(c.source_id, text);
      return { ...c, title: wrap(c.title), abstract: wrap(c.abstract), journal: c.journal === null ? null : wrap(c.journal), types: c.types.map(wrap) };
    }),
    pace: { sentence: i.metrics.pace.sentence.en, quotable: i.metrics.pace.quotable },
    recent_findings: recentFindings(i.findings, i.corrections, i.date, { checkers: i.config.checkers.checkers, catchUp: catchUpDates(i.issues ?? []) }),
    open_claims: openClaims({ date: i.date, findings: i.findings, corrections: i.corrections, max: b.open_claims_max }),
    rung_proposals: (i.recheck?.proposals ?? []).map((p) => ({ ...p })),
    corrections: { flagged: (i.recheck?.flagged ?? []).map((f) => ({ ...f })) },
    reports: contextReports({ date: i.date, reports: i.reports, findings: i.findings, corrections: i.corrections, max: b.reports_max, checkers: i.config.checkers.checkers }, note),
    standing_stories: i.config.standingStories.stories.map((s) => ({ id: s.id, finding_ids: s.finding_ids, rule: s.rule })),
    pack: {
      md: `${i.config.run.paths.packs}/${i.date}.md`,
      json: `${i.config.run.paths.packs}/${i.date}.json`,
      degraded: i.pack.degraded,
      failed_feeds: i.pack.feeds.filter((f) => !f.ok).map((f) => f.id),
    },
    config: filingConfig(i.config),
  };
}

/**
 * Builds the filing context of a morning (SPEC §4.15 "FilingContext", §8.5): assembled from the inputs, `FilingContext.parse()`d and printed with
 * `printJson()` plus a newline. Its `format` is `day` whatever the weekday. Throws an Error when the pack or the metrics are not D's, and a ZodError
 * when the result breaks the schema.
 */
export function buildContext(i: ContextInput, log?: (line: string) => void): BuiltContext {
  if (i.pack.date !== i.date) throw new Error(`The pack is for ${i.pack.date}, not ${i.date}.`);
  if (i.metrics.date !== i.date) throw new Error(`The metrics are for ${i.metrics.date}, not ${i.date}.`);
  const notes: string[] = [];
  const note: NoteSink = (line) => {
    notes.push(line);
    log?.(line);
  };
  const context = FilingContext.parse(assemble(i, note));
  return { context, text: `${printJson(context)}\n`, notes };
}

// ── The issue context (R3) ───────────────────────────────────────────────────────────────────────

/** The weekly issues before `date` that the Learn rules look back over: the 25 that keep a piece from being named again, the 6 that `rotation` reads. */
export const LEARN_ROTATION_ISSUES = 6;

/** What `buildIssueContext()` reads (SPEC §4.15, §8.5): the stored records, the clock numbers and the metrics file; the library reads no clock and no file. */
export interface IssueContextInput {
  /** A Saturday; `buildIssueContext()` throws otherwise. */
  date: string;
  /** Epoch ms: the clock at the issue stage's context step. */
  builtAt: number;
  /** Epoch ms: when the issue draft must be written. */
  deadline: number;
  config: LoadedConfig;
  /** Every stored finding. */
  findings: readonly Finding[];
  corrections: readonly Correction[];
  /** The briefs and day files dated D minus 6 to D, D's own day file included, in any format. */
  briefs: readonly Brief[];
  /** Every stored issue. */
  issues: readonly Issue[];
  /** Every stored Learn piece. */
  learn: readonly LearnPiece[];
  /** `metrics/D.json`, committed or staged. */
  metrics: MetricsFile;
}

/** The issue context as the pipeline holds it: the parsed record, the JSON text written for the agent and the notes the build made. */
export interface BuiltIssueContext {
  context: IssueContext;
  /** `printJson(context)` and a final newline: the file `drafts/issue-context.json` holds. */
  text: string;
  notes: string[];
}

/** The weekly issues dated before `date`, newest first, at most `count` of them: the issues "before D" that the Learn rules read (SPEC §4.15 "IssueContext"). */
function earlierWeekly(issues: readonly Pick<Issue, "format" | "date" | "learn">[], date: string, count: number): Pick<Issue, "format" | "date" | "learn">[] {
  return issues.filter((x) => x.format === "weekly" && x.date < date).sort((a, b) => byCodeUnit(b.date, a.date)).slice(0, count);
}

/**
 * `learn.stored` (SPEC §4.15 "IssueContext"): the stored Learn pieces the issue may name, which are those not named by the 25 weekly issues before D
 * (`LEARN_REPEAT_ISSUES`; a weekly issue dated before `date`, its `learn`), with a piece whose English title is `REMOVED_TEXT` left out, and a discovery
 * whose first `based_on` finding is Disputed or Retracted on `date` (`rungAt()`) left out too, so that the issue never retells a fallen result as a
 * discovery (LEARN_BASIS freezes a piece at its published date and does not fail it, so the offer is where the fall is read; a finding that is back on
 * the ladder offers its piece again). A concept card, and a discovery whose first finding is not among `findings`, stay. Ordered `first_used` null first,
 * then `published` oldest first, then id; each entry holds the id, kind, English title, `based_on` and `first_used`.
 */
export function storedLearn(
  i: { date: string; issues: readonly Pick<Issue, "format" | "date" | "learn">[]; learn: readonly LearnPiece[]; findings?: readonly Pick<Finding, "id" | "rung_history">[] },
): StoredLearn[] {
  const named = new Set(earlierWeekly(i.issues, i.date, LEARN_REPEAT_ISSUES).flatMap((x) => (x.learn === null ? [] : [x.learn])));
  const byId = new Map((i.findings ?? []).map((f) => [f.id, f] as const));
  const fallen = (p: LearnPiece): boolean => {
    const first = p.kind === "discovery" && p.based_on.length > 0 ? byId.get(p.based_on[0]!) : undefined;
    if (first === undefined) return false;
    const rung = rungAt(first.rung_history, i.date);
    return rung !== null && isFellRung(rung);
  };
  return i.learn
    .filter((p) => !named.has(p.id) && p.title.en !== REMOVED_TEXT.en && !fallen(p))
    .sort((a, b) =>
      Number(a.first_used !== null) - Number(b.first_used !== null) || byCodeUnit(a.published, b.published) || byCodeUnit(a.id, b.id))
    .map((p) => ({ id: p.id, kind: p.kind, title: p.title.en, based_on: [...p.based_on], first_used: p.first_used }));
}

/** What `learnCandidates()` reads: the day, every stored finding, correction, issue and Learn piece, and the `checkers.json` entries. */
export interface LearnInput {
  date: string;
  findings: readonly Finding[];
  corrections: readonly FilingCorrection[];
  issues: readonly Pick<Issue, "format" | "date" | "learn">[];
  learn: readonly Pick<LearnPiece, "id" | "kind" | "based_on">[];
  /** The `checkers.json` entries, for the route of an entry recorded before R1 (default none). */
  checkers?: readonly Checker[];
}

/**
 * The fields the discoveries of the last `LEARN_ROTATION_ISSUES` weekly issues before D cover (SPEC §4.15 "IssueContext" `rotation`): for each such issue
 * whose `learn` names a stored discovery, the field, as `filedAs()` files it on D, of the first finding the discovery is based on. A concept card
 * covers no field. A discovery whose first finding is not stored covers nothing and is reported to `note`.
 */
function learnFieldsCovered(i: LearnInput, byId: ReadonlyMap<string, Finding>, note?: NoteSink): Set<FieldId> {
  const pieces = new Map(i.learn.map((p) => [p.id, p] as const));
  const covered = new Set<FieldId>();
  for (const issue of earlierWeekly(i.issues, i.date, LEARN_ROTATION_ISSUES)) {
    const piece = issue.learn === null ? undefined : pieces.get(issue.learn);
    if (piece === undefined || piece.kind !== "discovery" || piece.based_on.length === 0) continue;
    const first = byId.get(piece.based_on[0]!);
    if (first === undefined) note?.(`CONTEXT_ROTATION_UNKNOWN the Learn piece ${piece.id} of the issue of ${issue.date} is based on ${piece.based_on[0]!}, which is not stored: its field counts as not covered`);
    else covered.add(filedAs(first, i.corrections, i.date).field);
  }
  return covered;
}

/**
 * `learn.candidates` (SPEC §4.15 "IssueContext"): up to 10 stored findings a new discovery piece may retell, with their reasons (`news`, `anniversary`,
 * `rotation`), ranked as `ledgerForSunday()` ranks, with two changes: a finding is out when it is the first `based_on` of any stored Learn piece (of
 * any date), and `rotation` reads the discoveries of the last 6 weekly issues before D (`learnFieldsCovered()`) instead of the deep dives.
 */
export function learnCandidates(i: LearnInput, note?: NoteSink): LearnCandidate[] {
  const byId = new Map(i.findings.map((f) => [f.id, f] as const));
  const retold = new Set(i.learn.flatMap((p) => (p.based_on.length === 0 ? [] : [p.based_on[0]!])));
  return rankCandidates(i.findings, i.corrections, i.date, retold, learnFieldsCovered(i, byId, note), i.checkers ?? []);
}

/**
 * `trend.charts` (SPEC §4.15 "IssueContext", §4.16 `TrendChart`, §7 Charts): the charts the metrics file can draw, in the vocabulary's order (`TREND_CHARTS`):
 * all of them, but `pace` when the Pace is `missing` (the chart shows its empty state in place of A and B, and the file's `quotable` holds no Pace share),
 * `check_speed` when the file has no check speed block (a file before `rules_v05_from`) and `counters` when no counter has a reading. C and D, which read
 * the findings and not OpenAlex, stay when the Pace is missing.
 */
export function trendChartsOf(metrics: MetricsFile): TrendChart[] {
  return TREND_CHARTS.filter((chart) => {
    if (chart === "pace") return metrics.status !== "missing";
    if (chart === "check_speed") return metrics.check_speed !== undefined;
    if (chart === "counters") return metrics.counters.some((c) => c.value !== null);
    return true;
  });
}

/** The cap of a prose field of `FIELD_BUDGET` (lib/rules/words.ts), which holds the numbers of SPEC §4.12 "Budgets"; an Error when the field has none. */
function wordCap(field: StringField): number {
  const budget = FIELD_BUDGET.get(field);
  if (budget === undefined) throw new Error(`No word budget for ${field}`);
  return budget.max;
}

/** The range of a Learn text field of `LEARN_TEXT`, as [min, max]; an Error when the field has none. */
function wordRange(field: StringField): [number, number] {
  const budget = LEARN_TEXT.get(field);
  if (budget === undefined) throw new Error(`No word range for ${field}`);
  return [budget.range.min, budget.range.max];
}

/**
 * A stored finding as the record stood on `date` (SPEC §4.15 "IssueContext"): the rung entries recorded after `date` (§5.6) and the notes dated after it are
 * left out, and `rung` is the one `standingOn()` reads, which is what `applyIssue()` writes for the finding. On a real Saturday nothing was recorded after
 * D and the finding itself comes back, untouched; on a past one (a dry run with `--date D` over today's records) the agent is not shown a later
 * confirmation, fall or note beside the rung and route of that morning. Sources stay whole: a kept entry or note names one of them, and a source says
 * nothing of a rung by itself. Nothing is copied unless something is cut.
 */
function recordedOn(f: Finding, date: IsoDate): Finding {
  if (!f.rung_history.some((r) => r.recorded > date) && !f.since_then.some((s) => s.date > date)) return f;
  const cut = f.rung_history.filter((r) => r.recorded <= date);
  return {
    ...f,
    rung: standingOn(f, date).rung,
    rung_history: cut.length > 0 ? cut : f.rung_history,
    since_then: f.since_then.filter((s) => s.date <= date),
  };
}

/** Where `buildIssueContext()` gets what it does not compute: the window's facts, which lib/issue-window.ts holds (a test passes its own). */
export interface IssueContextDeps {
  windowFacts?: (world: StoredWorld, date: IsoDate, checkers?: readonly Checker[]) => IssueWindowFacts;
}

/**
 * Builds the issue context of a Saturday D (SPEC §4.15 "IssueContext", §8.5): the week's findings, its Breaking ids, the ladder, the big claims waiting,
 * the trend figures, the Learn pieces and candidates and the config, every value a copy, parsed with `IssueContext` and printed with `printJson()` plus a
 * newline. The window's facts (`findings`' ids and dates, `ladder`, `waiting`, `waiting_total`, `breaking`) are `issueWindowFacts()` of the stored
 * records, the function publish's `applyIssue()` also calls, so the context the agent reads and the issue that is stored agree by construction; this
 * function only gives them their text. A finding the facts name that no readable file holds is left out and reported to `log` and to `notes`.
 * Throws an Error when D is not a Saturday, when the metrics are not D's or when `builtAt` is not before `deadline`, and a ZodError when the result
 * breaks the schema.
 */
export function buildIssueContext(i: IssueContextInput, log?: (line: string) => void, deps: IssueContextDeps = {}): BuiltIssueContext {
  if (!isSaturday(i.date)) throw new Error(`An issue context is built for a Saturday, and ${i.date} is not one.`);
  if (i.metrics.date !== i.date) throw new Error(`The metrics are for ${i.metrics.date}, not ${i.date}.`);
  if (!(i.builtAt < i.deadline)) throw new Error("The issue context must be built before its deadline.");
  const notes: string[] = [];
  const note: NoteSink = (line) => {
    notes.push(line);
    log?.(line);
  };
  const b = i.config.run.budgets;
  const checkers = i.config.checkers.checkers;
  const world: StoredWorld = { findings: i.findings, glossary: [], corrections: i.corrections, reports: [], briefs: i.briefs, archive: null, issues: i.issues, learn: i.learn };
  // The `checkers.json` entries go to the facts too: a rung move recorded before R1 has no stored route, and its route is read through them, as publish reads it.
  const facts = (deps.windowFacts ?? issueWindowFacts)(world, i.date, checkers);
  // Everything else reads the findings as the record stood on D, as `applyIssue()` does (`recordedOn()`); the facts above read the stored ones, as it also does.
  const stood = i.findings.map((f) => recordedOn(f, i.date));
  const byId = new Map(stood.map((f) => [f.id, f] as const));

  const findings: IssueFinding[] = [];
  for (const id of [...facts.findingIds].sort(compareFindingIds)) {
    const f = byId.get(id);
    if (f === undefined) {
      note(`CONTEXT_ISSUE_UNKNOWN the week shows ${id}, which is not stored: it is not in the issue's findings`);
      continue;
    }
    const standing = standingOn(f, i.date);
    findings.push({
      ...storedFindingOf(f, i.corrections, i.date, checkers),
      rung: standing.rung,
      route: routeOf(standing.entry, f, i.corrections, checkers),
      catch_up: f.catch_up,
      briefs: [...(facts.shownOn[id] ?? [])].sort(byCodeUnit),
    });
  }
  const shown = new Set(findings.map((f) => f.id));
  const breaking = facts.breaking.filter((id) => {
    if (!shown.has(id)) note(`CONTEXT_ISSUE_UNKNOWN a day file of the week calls ${id} Breaking, and it is not among the issue's findings: it is left out of breaking`);
    return shown.has(id);
  });
  const waiting: IssueContext["waiting"] = [];
  for (const id of facts.waiting) {
    const f = byId.get(id);
    if (f === undefined || f.big_if_holds === null) {
      note(`CONTEXT_ISSUE_UNKNOWN ${id} waits for a check and has no stored big claim: it is left out of waiting`);
      continue;
    }
    waiting.push({ finding_id: id, title: f.title.en, field: filedAs(f, i.corrections, i.date).field, rung: standingOn(f, i.date).rung, big_if_holds: f.big_if_holds.en });
  }

  const config = filingConfig(i.config);
  const context = IssueContext.parse({
    date: i.date,
    built_at: taipeiTimestamp(new Date(i.builtAt)),
    deadline: taipeiTimestamp(new Date(i.deadline)),
    covers: { from: facts.covers.from, to: facts.covers.to },
    budgets: {
      developments_max: ISSUE_DEVELOPMENTS_MAX,
      issue_field_cap: ISSUE_FIELD_CAP,
      waiting_max: ISSUE_WAITING_MAX,
      web_fetches: b.issue_fetches,
      words: {
        week: wordCap("issue_week"),
        development: wordCap("development"),
        trend: wordCap("trend_note"),
        didnt_hold: wordCap("didnt_hold"),
        page_target: ISSUE_PAGE_TARGET,
        page_max: ISSUE_PAGE_MAX,
        learn_title: wordCap("learn_title"),
        discovery: wordRange("discovery_text"),
        concept: wordRange("concept_text"),
      },
    },
    findings,
    breaking,
    ladder: structuredClone(facts.ladder),
    waiting,
    waiting_total: facts.waiting_total,
    trend: {
      metrics_file: `metrics/${i.date}.json`,
      status: i.metrics.status,
      sentence: i.metrics.status === "missing" ? null : i.metrics.pace.sentence.en,
      quotable: { ...i.metrics.pace.quotable },
      charts: trendChartsOf(i.metrics),
    },
    learn: {
      stored: storedLearn({ date: i.date, issues: i.issues, learn: i.learn, findings: stood }),
      candidates: learnCandidates({ date: i.date, findings: stood, corrections: i.corrections, issues: i.issues, learn: i.learn, checkers }, note),
    },
    config: {
      hype_words: config.hype_words, jargon: config.jargon, fields: config.fields, source_kinds: config.source_kinds, allowlist: config.allowlist,
      routes: config.routes,
    },
  });
  return { context, text: `${printJson(context)}\n`, notes };
}
