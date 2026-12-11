// Finding helpers (SPEC §3 `lib/items.ts`): `filedAs()`, a finding as corrections refile it (§4.10); the display order of a
// brief's findings (§4.5); the two fields a finding's own record fixes (§4.4); and the predicates the rules, the metrics and
// the pages share: "a finding counts" (§4.4), the significance order (§4.2), STORY_PICK, CLAIMED_CAP, NON_AI_LANDMARK_ONLY and
// SETBACK_MAJOR (§4.12) and the ledger candidates' exclusions (§4.15), and from R1 isOpen() and isBigClaimWaiting() (§4.4). From R3
// it also holds Breaking (§4.5, §4.12): the test BREAKING applies to a day file (`breakingCause()`), the facts it reads of a finding
// (`breakingFacts()`) and the pick publish makes (`breakingOf()`), written once here so that the picker and the rule cannot
// disagree; the rule's messages stay in lib/rules/issues.ts. Pure: no file, no clock, no network, and a date is
// always an argument; the stored finding and the corrections are never changed.
// Cyber's lib/items.ts at the fork commit 3ced1fb, adapted: its severity rank, kind heads, ITEM_ORDER sort and the fields
// that only a Cyber item has go with Cyber's domain parts. A finding's significance rank (SIGNIFICANCE_INFO) takes the place
// of an item's severity rank, the display order is the draft's own (the story, then the items, §4.5), and `filedAs()` and the
// predicates beside it are new.

import { byCodeUnit, compareFindingIds } from "./ids";
import { isClaimedRung, isCountedRung, isFellRung, rungAt, rungOf } from "./rungs";
import type { IsoDate, RungEntry } from "./schema/common";
import type { CorrectionType } from "./schema/misc";
import {
  ID_PATHS, SIGNIFICANCE_INFO, type AiConfidence, type AiRole, type FieldId, type FindingKind, type Rung, type Significance,
} from "./vocab";

// ── filedAs() (SPEC §4.10) ───────────────────────────────────────────────────────────────────────

/** The six finding paths a correction refiles, in §4.10's order. A correction at any other path changes no filing. */
export const FILING_PATHS = ["significance", "field", "subfield", "kind", "ai.role", "ai.confidence"] as const;
export type FilingPath = (typeof FILING_PATHS)[number];

/** True when `path` is one of the six FILING_PATHS. */
export function isFilingPath(path: string): path is FilingPath {
  return (FILING_PATHS as readonly string[]).includes(path);
}

/** What `filedAs()` reads and rewrites of a finding: its id and the six values a correction may refile. A stored `Finding` fits. */
export interface Filable {
  readonly id: string;
  readonly field: FieldId;
  readonly subfield: string;
  readonly kind: FindingKind;
  readonly significance: Significance;
  readonly ai: { readonly role: AiRole; readonly confidence: AiConfidence | null };
}

/**
 * What `filedAs()` reads of a correction. A stored `Correction` fits. A draft's own corrections go in as `draftFilings()`
 * makes them: dated D, with the ids publish will give them.
 */
export interface FilingCorrection {
  readonly id: string;
  readonly date: IsoDate;
  readonly finding_id: string | null;
  readonly type: CorrectionType;
  readonly path: string;
  readonly after: { readonly en: string };
}

/** True when `id` is a value `path` may be refiled to: one of its vocabulary's ids, or any text for a subfield (`SUBFIELD_UNKNOWN` checks it against `fields.json`). */
function isFilingValue(path: FilingPath, id: string): boolean {
  return path === "subfield" ? id.length > 0 : (ID_PATHS[path] as readonly string[]).includes(id);
}

/** The later of two corrections: by `date`, then by id. */
function compareFilings(a: FilingCorrection, b: FilingCorrection): number {
  return byCodeUnit(a.date, b.date) || byCodeUnit(a.id, b.id);
}

/** The latest valid correction at each filing path for this finding, dated on or before `date`. Exported for the rule views (lib/rules/views.ts), which file a finding whose record is partial. */
export function latestFilings(id: string, corrections: readonly FilingCorrection[], date: IsoDate): Map<FilingPath, string> {
  const latest = new Map<FilingPath, FilingCorrection>();
  for (const c of corrections) {
    if (c.finding_id !== id || c.type === "removed" || c.date > date) continue;
    if (!isFilingPath(c.path) || !isFilingValue(c.path, c.after.en)) continue;
    const held = latest.get(c.path);
    if (held === undefined || compareFilings(c, held) >= 0) latest.set(c.path, c);
  }
  return new Map([...latest].map(([path, c]) => [path, c.after.en]));
}

/**
 * The finding as corrections file it on `date` (SPEC §4.10): each of `significance`, `field`, `subfield`, `kind`, `ai.role` and
 * `ai.confidence` is the `after.en` of the latest correction at that path, by `date` then id, dated on or before `date`, else
 * the finding's own. A correction of type `removed` never refiles, and one whose `after.en` is not an id of the path's
 * vocabulary is ignored. A finding filed with `ai.role` `none` is filed with `ai.confidence` null, and keeps its published
 * `ai.systems` and `ai_helped`. Returns a new finding; the stored one and the corrections are not changed.
 */
export function filedAs<F extends Filable>(finding: F, corrections: readonly FilingCorrection[], date: IsoDate): F {
  const filed = latestFilings(finding.id, corrections, date);
  const role = (filed.get("ai.role") as AiRole | undefined) ?? finding.ai.role;
  const confidence = role === "none" ? null : ((filed.get("ai.confidence") as AiConfidence | undefined) ?? finding.ai.confidence);
  return {
    ...finding,
    field: (filed.get("field") as FieldId | undefined) ?? finding.field,
    subfield: filed.get("subfield") ?? finding.subfield,
    kind: (filed.get("kind") as FindingKind | undefined) ?? finding.kind,
    significance: (filed.get("significance") as Significance | undefined) ?? finding.significance,
    ai: { ...finding.ai, role, confidence },
  };
}

/** What `draftFilings()` reads of a draft's correction (`DraftCorrection`, SPEC §4.5). */
export interface DraftFiling {
  readonly finding_id: string | null;
  readonly type: CorrectionType;
  readonly path: string;
  readonly after: string;
}

/**
 * A draft's own corrections as `filedAs()` reads them (SPEC §4.10: the rules apply a draft's corrections too): dated `date`,
 * with the ids publish will give them, `C-` and four digits counted on from the highest id among `stored` and in the draft's
 * order, so a later draft correction beats an earlier one at the same path and every stored correction.
 */
export function draftFilings(draft: readonly DraftFiling[], stored: readonly { readonly id: string }[], date: IsoDate): FilingCorrection[] {
  let last = 0;
  for (const c of stored) {
    const m = /^C-(\d{4})$/.exec(c.id);
    if (m) last = Math.max(last, Number(m[1]));
  }
  return draft.map((c) => {
    last += 1;
    return { id: `C-${String(last).padStart(4, "0")}`, date, finding_id: c.finding_id, type: c.type, path: c.path, after: { en: c.after } };
  });
}

// ── Display order and the fields a finding's own record fixes ────────────────────────────────────

/**
 * The findings of a brief in display order (SPEC §4.5): the story first, then `items` as listed. Publish gives new
 * findings their ids in this order (§4.3), and the page, the chat edition and the feed print them in it.
 */
export function displayOrder<T>(story: T | null, items: readonly T[]): T[] {
  return story === null ? [...items] : [story, ...items];
}

/** A finding's two S fields that its own record fixes (SPEC §4.4): `rung` is the last `rung_history` entry's, `first_brief` the first of `briefs` (null when none). */
export function derivedFields(finding: {
  readonly rung_history: readonly { readonly rung: Rung }[];
  readonly briefs: readonly IsoDate[];
}): { rung: Rung; first_brief: IsoDate | null } {
  return { rung: rungOf(finding.rung_history), first_brief: finding.briefs[0] ?? null };
}

// ── Significance ─────────────────────────────────────────────────────────────────────────────────

/** 4 for Landmark to 1 for Watch (SIGNIFICANCE_INFO). */
export function significanceRank(significance: Significance): number {
  return SIGNIFICANCE_INFO[significance].rank;
}

/** An Array.sort comparator: the higher significance first, 0 for equal ones. */
export function compareSignificance(a: Significance, b: Significance): number {
  return significanceRank(b) - significanceRank(a);
}

/** True when `significance` is at least `min`: a story on a Monday or a Sunday is Major or Landmark (FORMAT_SECTIONS). */
export function significanceAtLeast(significance: Significance, min: Significance): boolean {
  return significanceRank(significance) >= significanceRank(min);
}

/** STORY_PICK: the index of the first item that outranks the story, or null when the story's significance is at least every item's (all as filed, §4.10). */
export function firstOutrankingStory(story: Significance, items: readonly Significance[]): number | null {
  const i = items.findIndex((item) => significanceRank(item) > significanceRank(story));
  return i < 0 ? null : i;
}

// ── Predicates on a filed finding ────────────────────────────────────────────────────────────────

/** True when the finding has an AI role: its `ai.role` is not `none`. */
export function hasAiRole(finding: { readonly ai: { readonly role: AiRole } }): boolean {
  return finding.ai.role !== "none";
}

/**
 * "A finding counts" (SPEC §4.4): its `rung` is counted (Checked, Confirmed or Applied) and it is not filed as a setback, which
 * reports harm to science and not a discovery. `kind` is the kind as filed (`filedAs()`); `rung` is the stored one.
 */
export function isCounted(finding: { readonly rung: Rung; readonly kind: FindingKind }): boolean {
  return isCountedRung(finding.rung) && finding.kind !== "setback";
}

/** CLAIMED_CAP: a finding whose rung is Claimed or Preprint is at most Notable; true when it is above that. */
export function exceedsClaimedCap(rung: Rung, significance: Significance): boolean {
  return isClaimedRung(rung) && significanceRank(significance) > significanceRank("notable");
}

/** NON_AI_LANDMARK_ONLY: `ai.role` `none` only on a Landmark; true when a finding with no AI role is below Landmark. */
export function breaksNonAiLandmarkOnly(finding: { readonly significance: Significance; readonly ai: { readonly role: AiRole } }): boolean {
  return !hasAiRole(finding) && finding.significance !== "landmark";
}

/** SETBACK_MAJOR: a setback has an AI role and is Major or Landmark; true when a setback has none or is below Major. */
export function breaksSetbackMajor(finding: {
  readonly kind: FindingKind;
  readonly significance: Significance;
  readonly ai: { readonly role: AiRole };
}): boolean {
  return finding.kind === "setback" && (!hasAiRole(finding) || !significanceAtLeast(finding.significance, "major"));
}

/**
 * True when a brief may still carry a stored finding as filed on its date (SPEC §4.10, §4.15): it is not filed with no AI role
 * below Landmark, and not filed as a setback with no AI role or below Major.
 */
export function isBriefable(finding: {
  readonly kind: FindingKind;
  readonly significance: Significance;
  readonly ai: { readonly role: AiRole };
}): boolean {
  return !breaksNonAiLandmarkOnly(finding) && !breaksSetbackMajor(finding);
}

// ── Open and Big claims waiting (SPEC §4.4) ─────────────────────────────────────────────────────

/**
 * "Open" (SPEC §4.4 "Open"): the finding's own released code, data or weights, or a Lean file, can be
 * rerun or checked by anyone. True when `artefacts.released` or `artefacts.lean` is non-empty; a PDB deposit alone does not make a
 * finding Open. Derived and never stored; a stored finding without `released` reads [].
 */
export function isOpen(finding: { readonly artefacts: { readonly released: readonly string[]; readonly lean: readonly string[] } }): boolean {
  return finding.artefacts.released.length > 0 || finding.artefacts.lean.length > 0;
}

/**
 * "Big if it holds" (SPEC §4.4): true while `big_if_holds` is set and the finding's `rung` is Claimed or Preprint. When the finding
 * reaches Checked or falls, it leaves Big claims waiting and the stored sentence stays as published.
 */
export function isBigClaimWaiting(finding: { readonly big_if_holds: { readonly en: string } | null; readonly rung: Rung }): boolean {
  return finding.big_if_holds !== null && isClaimedRung(finding.rung);
}

// ── Breaking (SPEC §4.5, §4.12 BREAKING) ─────────────────────────────────────────────────────────

/** What BREAKING reads of a day file: the finding it calls Breaking, the findings its items show and the moves of its `rung_changes`. */
export interface BreakingDay {
  readonly date: IsoDate;
  readonly edition: "full" | "partial" | "data_only";
  readonly breaking: string | null;
  readonly items: readonly { readonly finding_id: string; readonly new: boolean }[];
  readonly rung_changes: readonly { readonly finding_id: string; readonly to: Rung }[];
}

/** The finding as the day file's date reads it (SPEC §4.5 `breaking`): its filing and its rung that day. */
export interface BreakingFacts {
  readonly significance: Significance;
  /** `ai.role` is not `none`, as filed on the date (`hasAiRole()`). */
  readonly ai: boolean;
  /** The finding's rung on the date: its newest `rung_history` entry recorded on or before it. */
  readonly rung: Rung | null;
  /** True when an entry recorded on the date moved the finding onto that counted rung. */
  readonly reachedToday: boolean;
}

/** What `breakingFacts()` reads of a finding: the six values a correction may refile, and its rung history. A stored `Finding` fits. */
export interface BreakingFinding extends Filable {
  readonly rung_history: readonly Pick<RungEntry, "rung" | "recorded">[];
}

/** The facts BREAKING reads of a finding, on a date, with the corrections in force. */
export function breakingFacts(finding: BreakingFinding, corrections: readonly FilingCorrection[], date: IsoDate): BreakingFacts {
  const filed = filedAs(finding, corrections, date);
  const rung = rungAt(finding.rung_history, date);
  return {
    significance: filed.significance,
    ai: hasAiRole(filed),
    rung,
    reachedToday: rung !== null && isCountedRung(rung) && finding.rung_history.some((e) => e.recorded === date && e.rung === rung),
  };
}

/** Why a finding is not Breaking on a day file, in the order BREAKING tests them (`breakingCause()`). */
export type BreakingCause = "significance" | "no_ai" | "data_only" | "not_shown" | "rung" | "not_new";

/** True when `id` fell on the day: its rung that day is a fell rung and a move of the day's `rung_changes` takes it to one. */
function fellOnDay(day: BreakingDay, id: string, facts: BreakingFacts): boolean {
  return facts.rung !== null && isFellRung(facts.rung) && day.rung_changes.some((c) => c.finding_id === id && isFellRung(c.to));
}

/**
 * BREAKING's test, as a cause (SPEC §4.5, §4.12): why `day.breaking` cannot be Breaking on its day file, or null when it can. A finding
 * can be Breaking when it is filed Major or Landmark with an AI role on the date and either (a) the day file's `rung_changes` move it to
 * disputed or retracted (a fall: a data-only day file may hold only this), or (b) the day file's items show it, at a counted rung, and it
 * is new or reached that rung through an entry recorded on the date. The causes come in that order: `significance` (not Major or
 * Landmark), `no_ai` (no AI role, a Landmark made without AI included), then, for a finding that did not fall, `data_only` (the
 * day file is data-only), `not_shown` (its items do not show it), `rung` (not at a counted rung) and `not_new` (returning, and it
 * did not reach the rung today). `facts` is null when the finding is not known (XREF's, not this test's). `breakingProblems()`
 * (lib/rules/issues.ts) words each cause for the rule, and `breakingOf()` asks this function for every candidate, so the pick and the rule never disagree.
 */
export function breakingCause(day: BreakingDay, facts: BreakingFacts | null): BreakingCause | null {
  const id = day.breaking;
  if (id === null || facts === null) return null;
  if (facts.significance !== "major" && facts.significance !== "landmark") return "significance";
  if (!facts.ai) return "no_ai";
  if (fellOnDay(day, id, facts)) return null;
  if (day.edition === "data_only") return "data_only";
  const item = day.items.find((i) => i.finding_id === id);
  if (item === undefined) return "not_shown";
  if (facts.rung === null || !isCountedRung(facts.rung)) return "rung";
  if (!item.new && !facts.reachedToday) return "not_new";
  return null;
}

/** The findings and corrections `breakingOf()` reads, as the commit will store them. */
export interface BreakingTree {
  /** The findings as the commit stores them: the day's own rung entries (script and agent) are already in each `rung_history`. */
  readonly findings: ReadonlyMap<string, BreakingFinding>;
  /** The stored corrections plus the day's own, the day's dated `date` (`draftFilings()` makes those). */
  readonly corrections: readonly FilingCorrection[];
}

/** A finding that can be Breaking, with what the order reads of it. */
interface BreakingCandidate {
  readonly id: string;
  readonly significance: Significance;
  readonly fall: boolean;
  readonly isNew: boolean;
  /** An item's index in `items`, or a fall's first fall in `rung_changes`. */
  readonly position: number;
}

/** Orders two candidates by SPEC §4.5's `breaking` rule: Landmark before Major, a fall before a success, a new finding before a returning one, then the day file's order, then the finding id. */
function compareBreaking(a: BreakingCandidate, b: BreakingCandidate): number {
  return (
    compareSignificance(a.significance, b.significance) ||
    Number(b.fall) - Number(a.fall) ||
    Number(b.isNew) - Number(a.isNew) ||
    a.position - b.position ||
    compareFindingIds(a.id, b.id)
  );
}

/**
 * The finding a day file calls Breaking (SPEC §4.5 `breaking`, §4.12 BREAKING): at most one a morning, or null. A candidate is a finding
 * the day's `items` show or whose `rung_changes` move it to a fell rung, that `breakingCause()` clears, so a pick always passes the rule.
 * Of the candidates the first in this order wins: a Landmark before a Major, as filed on the date; at the same level a fall before a
 * success (a famous result that falls is never pushed aside by a new one); then a new finding before a returning one (a fall is
 * never new, and a stored finding that is not in `items` is returning); then the position in the day file (an item by its place in
 * `items`, a fall by its place in `rung_changes`, which lists the newest first); then the finding id (`compareFindingIds()`). A
 * data-only day file passes only falls. `tree` holds the findings and the corrections as the commit will store them, and `date` is the
 * day file's own date (the third argument repeats it and is checked).
 */
export function breakingOf(day: Omit<BreakingDay, "breaking">, tree: BreakingTree, date: IsoDate): string | null {
  if (day.date !== date) throw new RangeError(`breakingOf: the date ${date} is not the day file's date ${day.date}`);
  const ids = [...new Set([...day.items.map((i) => i.finding_id), ...day.rung_changes.filter((c) => isFellRung(c.to)).map((c) => c.finding_id)])];
  const candidates: BreakingCandidate[] = [];
  for (const id of ids) {
    const finding = tree.findings.get(id);
    if (finding === undefined) continue;
    const facts = breakingFacts(finding, tree.corrections, date);
    const asked: BreakingDay = { ...day, breaking: id };
    if (breakingCause(asked, facts) !== null) continue;
    const fall = fellOnDay(asked, id, facts);
    const item = day.items.findIndex((i) => i.finding_id === id);
    const fell = day.rung_changes.findIndex((c) => c.finding_id === id && isFellRung(c.to));
    candidates.push({
      id, significance: facts.significance, fall,
      isNew: !fall && day.items[item]?.new === true,
      position: fall ? fell : item,
    });
  }
  return candidates.sort(compareBreaking)[0]?.id ?? null;
}
