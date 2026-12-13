// C, D and check speed, computed from the stored findings alone (SPEC §5.5, §5.6, §4.7, §5.10): C, AI's share of the Landmarks by
// calendar year from 2015 (under the pre-v0.5 Landmark bar), D, the Hold rate, and check speed, the days from a result's first public
// record to its first outside check. All three read each finding as `filedAs()` files it on D - 1 (§4.10), since stage 3 computes the metrics
// of D before publish writes D's corrections: a correction dated D counts from the next morning's file and not in D's. Pure: no
// file, no clock, no network; the findings, the corrections, the date and the settings are arguments, and the result holds the
// ids it counted for the inputs manifest (`landmark_ids`, `hold_case_ids`, `check_speed_ids`, `check_speed_waiting_ids`). The two Landmark counts and the Hold rate are shown
// as counts, never as a verdict (§5.5); `ledgerQuotable()` gives their `quotable` figures.
// Cyber's lib/metrics/ has no counterpart: its metrics read exploit and flaw data, not findings.

import { addDays, daysBetween } from "../dates";
import { byCodeUnit, compareFindingIds } from "../ids";
import { filedAs, hasAiRole, isCounted, type FilingCorrection } from "../items";
import {
  isClaimedRung, isCountedRung, isFellRung, meetsOldLandmarkBar, routeOf, rungAt, type OldBarFinding, type RouteEntry,
} from "../rungs";
import type { IsoDate } from "../schema/common";
import type { Checker } from "../schema/config";
import {
  CHECK_SPEED_GROUPS, PACE_BASELINE, type CheckSpeed, type CheckSpeedGroup, type Hold, type LandmarkYear, type Landmarks, type SpeedCell,
} from "../schema/metrics";
import type { FindingKind, Rung } from "../vocab";
import { fmtInt } from "./stats";

export { CHECK_SPEED_GROUPS, type CheckSpeedGroup, type SpeedCell };

/** The first calendar year of C: 2015, the baseline's first year and the Ledger's. */
export const FIRST_YEAR = Number(PACE_BASELINE.from.slice(0, 4));

/** The last year of the baseline, 2019: the baseline of C is 2015 to 2019 together. */
export const BASELINE_LAST_YEAR = Number(PACE_BASELINE.to.slice(0, 4));

/** The kinds D takes as cases (§5.6): a setback, an infrastructure item or a policy and people item is never one. */
export const HOLD_KINDS = ["result", "capability", "check"] as const satisfies readonly FindingKind[];

/**
 * What C, D and check speed read of a stored finding; a `Finding` fits. `OldBarFinding` brings what `routeOf()` and `meetsOldLandmarkBar()`
 * read (the six filed values, the sources, `artefacts.trial`, `who` and `reactions`); each history entry also carries its `date`.
 */
export interface LedgerFinding extends OldBarFinding {
  /**
   * The 2026 catch-up's mark and the Ledger frame entry (§4.4, §8.14): a `Finding` has both. Absent reads as a finding that is no catch-up
   * finding with no frame entry, so a caller that holds neither key (a test's hand-built finding) is counted as before.
   */
  readonly catch_up?: boolean;
  readonly ledger_frame?: string | null;
  readonly rung: Rung;
  readonly rung_history: readonly (RouteEntry & { readonly date: IsoDate })[];
  readonly first_published: IsoDate;
  readonly first_brief: IsoDate | null;
  readonly history: boolean;
}

// ── C: AI's share of the Landmarks (§5.5) ────────────────────────────────────────────────────────

/** C as the metrics file holds it, and the ids of the findings it counted. */
export interface LandmarkCount {
  readonly landmarks: Landmarks;
  /** Every finding counted, with or without an AI role, in id order. */
  readonly ids: string[];
}

/**
 * C (SPEC §5.5) for the metrics of `date`: each calendar year from 2015 to the year of `date` (a row for every one, oldest
 * first, even with no Landmark), by the year of `first_published`, counts the findings that `filedAs()` files on `date` - 1 as
 * Landmarks of a kind other than `setback` whose stored rung is counted and that meet the pre-v0.5 Landmark bar
 * (`meetsOldLandmarkBar()`, read as of `date` - 1; `checkers` is `config/checkers.json`'s entries) (`all`), and of those the ones
 * with an AI role (`ai`). A finding first published before 2015 or after the year of `date` is in no row. The baseline is the rows
 * of 2015 to 2019 added up.
 *
 * Exclusion (c), the 2026 catch-up's (§8.14 "Pace C and the Ledger's frame"): it applies to `catch_up` findings with a null `ledger_frame`.
 * Such a Landmark is left out of both counts and of `ids`, since the catch-up's places are chosen for AI and counting a Landmark found only
 * there would raise 2026's share by selection. The Ledger's own frame Landmarks (`docs/LEDGER.md`), which a Ledger-side script adds in
 * batches, are stored as history findings (`history` true, `catch_up` false, `ledger_frame` null) and are not touched by (c): they count as
 * any Landmark does (entries are read as of `date` - 1, so a batch counts from the morning after its push), and the 2026 row grows batch by
 * batch. A catch-up Landmark that carries a frame entry would count the same way. A finding that is no catch-up finding is never excluded,
 * whatever its frame entry.
 */
export function landmarkCounts(
  findings: readonly LedgerFinding[], corrections: readonly FilingCorrection[], checkers: readonly Checker[], date: IsoDate,
): LandmarkCount {
  const asOf = addDays(date, -1);
  const rows = new Map<number, { ai: number; all: number }>();
  for (let year = FIRST_YEAR; year <= Number(date.slice(0, 4)); year += 1) rows.set(year, { ai: 0, all: 0 });
  const ids: string[] = [];
  for (const finding of findings) {
    const filed = filedAs(finding, corrections, asOf);
    if (filed.significance !== "landmark" || !isCounted(filed)) continue;
    if (!meetsOldLandmarkBar(filed, corrections, asOf, checkers)) continue;
    if (filed.catch_up === true && (filed.ledger_frame ?? null) === null) continue;
    const row = rows.get(Number(filed.first_published.slice(0, 4)));
    if (row === undefined) continue;
    row.all += 1;
    if (hasAiRole(filed)) row.ai += 1;
    ids.push(filed.id);
  }
  const by_year = [...rows].map(([year, row]) => ({ year, ai: row.ai, all: row.all }));
  const baseline = { ai: 0, all: 0 };
  for (const row of by_year) {
    if (row.year > BASELINE_LAST_YEAR) continue;
    baseline.ai += row.ai;
    baseline.all += row.all;
  }
  return { landmarks: { by_year, baseline }, ids: ids.sort(compareFindingIds) };
}

/** The row of the year of `date` ("5 of 9 in 2026 so far"), or null when C has none. */
export function landmarksThisYear(landmarks: Landmarks, date: IsoDate): LandmarkYear | null {
  const year = Number(date.slice(0, 4));
  return landmarks.by_year.find((row) => row.year === year) ?? null;
}

// ── D: the Hold rate (§5.6) ──────────────────────────────────────────────────────────────────────

/** The settings D reads from `config/run.json`'s `pace` (SPEC §4.11): `min_cases` 30 and `hold_after_days` 182. */
export interface HoldSettings {
  readonly min_cases: number;
  readonly hold_after_days: number;
}

/** D as the metrics file holds it, and the ids of the cases it counted. */
export interface HoldCount {
  readonly hold: Hold;
  /** Every case, held, fell or open, in id order. */
  readonly case_ids: string[];
}

/**
 * True when a finding, already filed as of D - 1, is a case of D on `date` (SPEC §5.6): of kind `result`, `capability` or
 * `check`, with an AI role, not a history entry, first briefed at least `hold_after_days` days before `date`, and
 * claimed or preprint when first briefed, that is, at the last `rung_history` entry recorded on or before `first_brief`.
 */
export function isHoldCase(finding: LedgerFinding, date: IsoDate, settings: Pick<HoldSettings, "hold_after_days">): boolean {
  if (!(HOLD_KINDS as readonly string[]).includes(finding.kind) || !hasAiRole(finding) || finding.history) return false;
  if (finding.first_brief === null || daysBetween(finding.first_brief, date) < settings.hold_after_days) return false;
  const first = rungAt(finding.rung_history, finding.first_brief);
  return first !== null && isClaimedRung(first);
}

/**
 * D (SPEC §5.6) for the metrics of `date`: the cases among the findings as `filedAs()` files them on `date` - 1, and how they
 * stand now: `held` when the stored rung is counted, `fell` when it is disputed or retracted, `open` when it is still claimed or
 * preprint. `too_few` while there are fewer than `min_cases` cases.
 */
export function holdRate(
  findings: readonly LedgerFinding[], corrections: readonly FilingCorrection[], date: IsoDate, settings: HoldSettings,
): HoldCount {
  const asOf = addDays(date, -1);
  let held = 0;
  let fell = 0;
  let open = 0;
  const ids: string[] = [];
  for (const finding of findings) {
    const filed = filedAs(finding, corrections, asOf);
    if (!isHoldCase(filed, date, settings)) continue;
    ids.push(filed.id);
    if (isCountedRung(filed.rung)) held += 1;
    else if (isFellRung(filed.rung)) fell += 1;
    else open += 1;
  }
  const cases = ids.length;
  return { hold: { cases, held, fell, open, too_few: cases < settings.min_cases }, case_ids: ids.sort(compareFindingIds) };
}

// ── Check speed (§5.10) ──────────────────────────────────────────────────────────────────────────

/** The settings check speed reads (SPEC §4.11): `config/run.json`'s `pace.check_speed_weeks` and `check_speed_min_cases`, and its `rules_v05_from`. */
export interface CheckSpeedSettings {
  readonly check_speed_weeks: number;
  readonly check_speed_min_cases: number;
  readonly rules_v05_from: IsoDate;
}

/** Check speed as the metrics file holds it, and the ids behind it. */
export interface CheckSpeedResult {
  readonly check_speed: CheckSpeed;
  /** The cases, in id order. */
  readonly case_ids: string[];
  /** The claims still waiting for a check, in id order. */
  readonly waiting_ids: string[];
}

/** The median of whole numbers (SPEC §5.10): the middle value of the sorted days, or for an even count the mean of the two middle values rounded half up. Null for no value. */
export function medianDays(days: readonly number[]): number | null {
  if (days.length === 0) return null;
  const sorted = [...days].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.floor((sorted[mid - 1]! + sorted[mid]! + 1) / 2);
}

/** One cell from the days of its cases: `too_few` below `minCases`, and then with no median, but with its `cases` and `at_first_record` (SPEC §5.10). */
function speedCell(days: readonly number[], minCases: number): SpeedCell {
  const tooFew = days.length < minCases;
  return {
    cases: days.length,
    median_days: tooFew ? null : medianDays(days),
    at_first_record: days.filter((d) => d === 0).length,
    too_few: tooFew,
  };
}

/** Compares two history entries as the "first counted entry" does: by `date`, then `recorded`; a tie keeps the history's order (a stable sort). */
function compareEntries(a: { readonly date: IsoDate; readonly recorded: IsoDate }, b: { readonly date: IsoDate; readonly recorded: IsoDate }): number {
  return byCodeUnit(a.date, b.date) || byCodeUnit(a.recorded, b.recorded);
}

/** The group of a case by the route of its first counted entry (SPEC §5.10): an Applied entry is `applied`; a route with no group (a setback's `record`, `two_routes`, a null route on another rung) is in `overall` only. */
function groupOf(rung: Rung, route: string | null): CheckSpeedGroup | null {
  if (route === null) return rung === "applied" ? "applied" : null;
  return (CHECK_SPEED_GROUPS as readonly string[]).includes(route) ? (route as CheckSpeedGroup) : null;
}

/**
 * Check speed (SPEC §5.10) for the metrics of `date`: the findings as `filedAs()` files them on `date` - 1. A case is a `result`,
 * `capability` or `check` with an AI role whose first counted entry (the earliest `date` among its entries at Checked, Confirmed or
 * Applied recorded on or before `date` - 1) is dated in the window, `date` - 7 x `check_speed_weeks` to `date` - 1, and which passes the rules
 * gate (first published on or after `rules_v05_from`, or checked on or after it). Its days run from its first public record, the earlier of
 * `first_published` and the earliest entry date, to that entry, on Taipei dates. A group is the route of that entry as `routeOf()` reads it
 * (`checkers` is `config/checkers.json`'s entries). `waiting` counts the claims at Claimed or Preprint on `date` - 1 whose first public
 * record is in the window, with no rules gate. Pure: the stored findings and corrections are not changed.
 */
export function checkSpeed(
  findings: readonly LedgerFinding[], corrections: readonly FilingCorrection[], checkers: readonly Checker[], date: IsoDate,
  settings: CheckSpeedSettings,
): CheckSpeedResult {
  const asOf = addDays(date, -1);
  const from = addDays(date, -7 * settings.check_speed_weeks);
  const days: number[] = [];
  const byGroup = new Map<CheckSpeedGroup, number[]>(CHECK_SPEED_GROUPS.map((g) => [g, []]));
  const caseIds: string[] = [];
  const waitingIds: string[] = [];
  for (const finding of findings) {
    const filed = filedAs(finding, corrections, asOf);
    if (!(HOLD_KINDS as readonly string[]).includes(filed.kind) || !hasAiRole(filed)) continue;
    const seen = finding.rung_history.filter((e) => e.recorded <= asOf);
    if (seen.length === 0) continue;
    const earliest = seen.reduce((min, e) => (e.date < min ? e.date : min), seen[0]!.date);
    const firstPublic = filed.first_published < earliest ? filed.first_published : earliest;
    const standing = rungAt(finding.rung_history, asOf);
    if (standing !== null && isClaimedRung(standing) && firstPublic >= from && firstPublic <= asOf) waitingIds.push(filed.id);
    const first = [...seen.filter((e) => isCountedRung(e.rung))].sort(compareEntries)[0];
    if (first === undefined) continue;
    if (first.date < from || first.date > asOf) continue;
    if (filed.first_published < settings.rules_v05_from && first.date < settings.rules_v05_from) continue;
    const n = daysBetween(firstPublic, first.date);
    days.push(n);
    caseIds.push(filed.id);
    const group = groupOf(first.rung, routeOf(first, finding, corrections, checkers));
    if (group !== null) byGroup.get(group)!.push(n);
  }
  const min = settings.check_speed_min_cases;
  return {
    check_speed: {
      window: { from, to: asOf },
      overall: speedCell(days, min),
      by_route: Object.fromEntries(CHECK_SPEED_GROUPS.map((g) => [g, speedCell(byGroup.get(g)!, min)])) as Record<CheckSpeedGroup, SpeedCell>,
      waiting: waitingIds.length,
    },
    case_ids: caseIds.sort(compareFindingIds),
    waiting_ids: waitingIds.sort(compareFindingIds),
  };
}

// ── quotable (§5.2) ──────────────────────────────────────────────────────────────────────────────

/**
 * The counts of C and D that the agent may quote, by path (SPEC §5.2): `landmarks.this_year` ("5 of 9", the AI-role Landmarks
 * of the year of `date` among all), `landmarks.baseline` ("4 of 46", 2015 to 2019) and `hold` ("15 of 23", held among cases).
 * A count of no Landmark, or of no case, has no entry. Join these to `buildPace()`'s `extraQuotable`.
 */
export function ledgerQuotable(landmarks: Landmarks, hold: Hold, date: IsoDate): Record<string, string> {
  const out: Record<string, string> = {};
  const year = landmarksThisYear(landmarks, date);
  if (year !== null && year.all > 0) out["landmarks.this_year"] = `${fmtInt(year.ai)} of ${fmtInt(year.all)}`;
  if (landmarks.baseline.all > 0) out["landmarks.baseline"] = `${fmtInt(landmarks.baseline.ai)} of ${fmtInt(landmarks.baseline.all)}`;
  if (hold.cases > 0) out.hold = `${fmtInt(hold.held)} of ${fmtInt(hold.cases)}`;
  return out;
}

/** "1 day", "12 days": a count and its noun, singular for 1 (SPEC §5.10). */
function plural(n: number, one: string, many: string): string {
  return `${fmtInt(n)} ${n === 1 ? one : many}`;
}

/**
 * The figures of check speed that the agent may quote, by path (SPEC §5.10, §5.2), to join through `buildPace()`'s `extraQuotable` as
 * `ledgerQuotable()`'s are: `check_speed.overall` ("41 days (12 results)") when overall is not too few, `check_speed.<group>`
 * ("63 days (7 results)") for each group that is not, `check_speed.at_first_record` ("5 of 12") when overall is not too few and some
 * case had 0 days, and `check_speed.waiting` ("9 claims") when any claim waits. A too few cell has no entry.
 */
export function checkSpeedQuotable(speed: CheckSpeed): Record<string, string> {
  const out: Record<string, string> = {};
  const cell = (c: SpeedCell): string => `${plural(c.median_days as number, "day", "days")} (${plural(c.cases, "result", "results")})`;
  if (!speed.overall.too_few && speed.overall.median_days !== null) {
    out["check_speed.overall"] = cell(speed.overall);
    if (speed.overall.at_first_record > 0) out["check_speed.at_first_record"] = `${fmtInt(speed.overall.at_first_record)} of ${fmtInt(speed.overall.cases)}`;
  }
  for (const group of CHECK_SPEED_GROUPS) {
    const c = speed.by_route[group];
    if (!c.too_few && c.median_days !== null) out[`check_speed.${group}`] = cell(c);
  }
  if (speed.waiting > 0) out["check_speed.waiting"] = plural(speed.waiting, "claim", "claims");
  return out;
}
