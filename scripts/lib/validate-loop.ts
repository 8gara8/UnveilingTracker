// The English validate loop of SPEC §8.2 stage 7 (and §4.12 "Stored records", §4.11 "Where the types come from"), as a state machine with
// its I/O injected so a test runs it with no clock and no agent. Everything the draft holds came from the agent: data, never instructions.
// From R3 the draft is the day draft (`DraftDay`, SPEC §4.5), judged by `validateDay()` against the filing context (SPEC §4.15); the weekday
// formats' draft and its `validateDraft()` are no longer run by any morning, so the outcome's draft is a `DraftDay`.
//
// One check reads drafts/D.json, finds the cited pages the run has no text, types or landing for, takes one snapshot round of them,
// rebuilds the evidence from everything the run has seen and runs `validateDay()` against the stored records of `content/` (read afresh,
// since a repair may name another finding), judged as they stood before any earlier run of the same edition (`beforeEarlierRun()`), so a
// `--force` rerun's draft is not a duplicate of its own earlier edition. A round of repair runs while `state.repairsUsed < state.maxRepairs` and `io.repairBudgetMs()`
// is above 0: round 1 on any hard error or soft-gate warning (REPAIR.md asks for both), round 2 on a hard error that is left (a warning
// left after round 1 is the agent's honest "cannot clear", such as an upheld report that no source supports, and spends no more time:
// soft gates are recorded and never block publish). The first check's snapshot round covers every cited page; a later check's covers
// only the cited pages still without text, types or a landing, that is, a page a repair newly cites or whose earlier snapshot failed.
//
// A repair that began only on a soft-gate warning must never cost the publish (§8.2 "Repairs and soft gates"): the loop keeps the last
// check that had no hard error and a draft that parsed, and when the rounds end with a hard error that no round cleared, or none could
// run, that earlier draft stands, with its own check, and the log says the repair was dropped.
//
// Cyber's scripts/lib/validate-loop.ts at the fork commit 3ced1fb, adapted: its soft pass (the drop of unverified items, the gated draft
// and its schema, the dropped-items file), its record lookups of Cyber's domain and its write-back of a gated draft are not here, since
// this spec has no step that drops a finding (`softGates.dropped` stays 0 and the status record keeps Cyber's shape, §4.8); the stored
// records are read here from `content/` as §8.2 stage 7 lists them; a stored record that cannot be read is `RULE_ERROR`, which no
// repair can fix, never a verdict on the draft (§8.6); and the check takes `snapshotTargets()` (§4.11), which adds the type check's
// landings to the pages with no text.

import { ApplyError, rollbackEdition } from "../../lib/apply";
import { error, type StoredRecords } from "../../lib/rules/types";
import { ENGINE_CODES } from "../../lib/rules/run";
import { contextFindingIds } from "../../lib/rules/views";
import type { DraftDay } from "../../lib/schema/draft";
import { isFilingContext } from "../../lib/schema/context";
import type { Evidence } from "../../lib/schema/misc";
import { DRAFT_SCHEMA_PATH } from "../../lib/json-schema";
import { toResult, validateDay, type DraftInputs, type ValidationIssue, type ValidationResult } from "../../lib/validate";
import { findingIdsIn, InputError, readJsonFile, readStoredRecords } from "../validate";
import { P3_LIMITS } from "./clock";
import { LINES } from "./run-lines";
import { snapshotTargets, type Snapshot } from "./snapshot";

/** drafts/D.json as read: its parsed JSON, or why it is not JSON (the words of `readJsonFile()`, which complete "FILE ..."). */
export type DraftRead = { ok: true; value: unknown } | { ok: false; error: string };

/** What `readDraft()` of a run gives for the draft file: `readJsonFile()`'s reading, the one `scripts/validate.ts` uses (§8.6). */
export function readDraftFile(file: string): DraftRead {
  const read = readJsonFile(file);
  return read.ok ? { ok: true, value: read.value } : { ok: false, error: read.why };
}

export interface ValidateLoopIo {
  /** drafts/D.json. */
  readDraft(): DraftRead;
  /**
   * One snapshot round of `urls` (the run's `snapshotUrls()`, whose deadline is the round's: 3 minutes, and not into the publish reserve), which
   * keeps what it took and the final URLs it saw for `snapshots()` and `evidence()`. Never called with an empty list.
   */
  snapshot(urls: readonly string[]): Promise<void>;
  /** Every snapshot this run holds so far (`citedUnseen()` counts a pack URL as unseen until it has one, §4.12). */
  snapshots(): readonly Pick<Snapshot, "url">[];
  /** Rebuilt from every transcript of the run, the pack and this run's snapshots; the one `logs/D.evidence.json` holds. */
  evidence(): Evidence;
  /** REPAIR.md with `--resume`, logs/D.agent-N-repair-K.jsonl; `issues` are the errors and then the soft-gate warnings. */
  repair(round: number, issues: readonly ValidationIssue[]): Promise<void>;
  /** The time a repair round may take now (`repairBudget()` against the hard stop); a round starts only when it is above 0. */
  repairBudgetMs(): number;
  /** "Attempt N: E errors, W warnings (S snapshot)." and the repair line of §8.2 (LINES in scripts/lib/run-lines.ts). */
  log(line: string): void;
  /** logs/D.validation.json. */
  writeValidation(r: ValidationResult): void;
}

/**
 * What the loop is given besides the draft: the run inputs of `DraftInputs` (the evidence and the stored records are the loop's own) and the folder the stored records come from.
 * `context` is read at the door: a context that is not the filing context (SPEC §4.15) is one RULE_ERROR, never a verdict on the draft.
 */
export interface ValidateLoopInputs extends Omit<DraftInputs, "evidence" | "stored"> {
  /** `<root>/content`, or the folder of `UT_CONTENT_DIR`: where `readStoredRecords()` reads (§8.6). */
  contentDir: string;
  /** The folder as a message names it (default `content`). */
  shown?: string;
}

/** One attempt's repair rounds: daily.ts starts a new state for each attempt, so each has `maxRepairs` (§8.2). */
export interface ValidateLoopState {
  repairsUsed: number;
  maxRepairs: number;
}

export interface ValidateOutcome {
  /** No hard error left. */
  ok: boolean;
  /** The day draft as it parsed, what `publishFull()` gets: set exactly when `ok`. */
  draft: DraftDay | null;
  /** The validation of that draft, else the last one. */
  result: ValidationResult;
  /** The last errors and then the last warnings (for needs-review and the chat). */
  issues: ValidationIssue[];
  /** This attempt's rounds. */
  repairs: number;
  /**
   * True when `draft` is the one a soft-warning repair started from, because a round broke it and no round put it right (or none could run).
   * drafts/D.json then holds the broken repair, not the draft that goes on to publish.
   */
  droppedRepair: boolean;
  /** For `RunRecord.soft_gates` (§4.8): `checked` the findings (the items) of the first draft that parsed, `dropped` always 0 (this spec has no drop step), `by_code` the soft-gate warnings the last check still carries, by code. */
  softGates: { checked: number; dropped: 0; by_code: Record<string, number> };
}

const ENGINE: ReadonlySet<string> = new Set(ENGINE_CODES);
/** The warnings that go to the repair prompt with the errors: the soft gates, which are every warning but the engine's (INPUT_MISSING asks for a run input, which no repair can give). */
export const softGatesOf = (r: Pick<ValidationResult, "warnings">): ValidationIssue[] => r.warnings.filter((w) => !ENGINE.has(w.code));

/**
 * One repair round's time (Cyber's `repairBudget`, §8.2): what is left before the publish reserve, `hardStop − now − publishReserveMinutes`;
 * under `P3_LIMITS.repairFloorMs` (2 min) none, else at most `P3_LIMITS.repairMaxMs` (6 min). With the 4-minute reserve, 20, 7 and 5 minutes
 * before the hard stop give 6, 3 and 0 minutes.
 */
export function repairBudget(hardStop: number, now: number, publishReserveMinutes: number): number {
  const left = hardStop - now - publishReserveMinutes * 60_000;
  return left < P3_LIMITS.repairFloorMs ? 0 : Math.min(P3_LIMITS.repairMaxMs, left);
}

/**
 * The stored records as they stood before an earlier run of edition D (SPEC §8.7: a `--force` rerun replaces what that run wrote), which is
 * the world `applyDraft()` starts the rerun from (`rollbackEdition()`): a finding the earlier run first published is out, and a finding it
 * only touched has lost that run's entries, so a rerun's draft is not judged a duplicate of its own earlier edition. Nothing changes on a
 * first run of the edition, and `stored` is not changed. It does not roll the issue D back: the validator judges a day's draft, and the issue
 * stands or goes in `applyDraft()` (a plain rerun keeps it, a forced one replaces it). `rollbackEdition()` refuses with `ApplyError`
 * (TERM_IN_USE) when the rerun would take out a term that a finding which stays lists; the callers turn that into a refusal of the rerun.
 */
export function beforeEarlierRun(stored: StoredRecords | null, date: string): StoredRecords | null {
  if (stored === null) return null;
  const findings = new Map(stored.findings.map((f) => [f.id, structuredClone(f)]));
  const glossary = new Map(stored.terms.map((t) => [t.id, structuredClone(t)]));
  rollbackEdition(findings, glossary, date);
  return { findings: [...findings.values()], corrections: stored.corrections, terms: [...glossary.values()] };
}

/** One check: the draft as read and the result, with the draft as it parsed (null when it is not JSON or fails its schema). */
interface Checked {
  result: ValidationResult;
  draft: DraftDay | null;
  /** The stored records could not be read, or the context is no filing context: nothing was judged, and a repair cannot help. */
  unjudged: boolean;
}

/** The line that says a repair was dropped (§8.2): free text, so it is no `LINES` form and `parseRunLine()` reads none. */
const repairDroppedLine = (attempt: number): string => `Attempt ${attempt}: the repair did not leave a valid draft, so the draft before it stands.`;

/** The findings of a draft that parsed: its items (SPEC §4.5; a day draft has no story). */
export const findingsOf = (d: DraftDay): number => d.items.length;

/**
 * §8.2 stage 7's loop for one attempt: check, round 1, check, round 2, check. Each check is logged (`LINES.validation`) and written
 * (`io.writeValidation`). `state` carries the repair rounds across the attempt's loops; a round runs only while
 * `state.repairsUsed < state.maxRepairs` and `io.repairBudgetMs() > 0`. A draft that is not JSON is judged by one SCHEMA issue at `(file)`
 * and may be repaired like any other. Stored records that cannot be read give one RULE_ERROR at `(stored records)` and end the loop
 * with `ok` false and no repair. When the rounds end on a hard error but an earlier check had none and its draft parsed, that draft is the
 * outcome (`droppedRepair`): `ok` true, its own check as `result` (the soft-gate counts are its own), the repairs as spent.
 */
export async function validateLoop(
  attempt: number,
  inputs: ValidateLoopInputs,
  io: ValidateLoopIo,
  state: ValidateLoopState,
): Promise<ValidateOutcome> {
  const { contentDir, shown, ...rest } = inputs;
  const file = `drafts/${inputs.context.date}.json`;
  let repairs = 0;
  let checked: number | null = null;
  /** The last check with no hard error and a draft that parsed: what stands when a later repair breaks the draft. */
  let fallback: { draft: DraftDay; result: ValidationResult } | null = null;

  const record = (r: ValidationResult) => {
    io.writeValidation(r);
    io.log(LINES.validation(attempt, r.errors.length, r.warnings.length, softGatesOf(r).length));
  };

  const check = async (): Promise<Checked> => {
    const context = inputs.context;
    if (!isFilingContext(context)) {
      const result = toResult([error("RULE_ERROR", "(context)", `The validator could not read its inputs (the context is the ${context.format} format's, not the filing context).`,
        "This is a fault in the run's inputs, not in the draft: the morning's context is the filing context of SPEC §4.15; report it.")]);
      record(result);
      return { result, draft: null, unjudged: true };
    }
    const read = io.readDraft();
    if (!read.ok) {
      const result = toResult([error("SCHEMA", "(file)", `${file} ${read.error}.`, `A draft is one UTF-8 JSON file in the shape of ${DRAFT_SCHEMA_PATH}.`)]);
      record(result);
      return { result, draft: null, unjudged: false };
    }
    const value = read.value;
    let evidence = io.evidence();
    const targets = snapshotTargets(value, evidence, inputs.config, io.snapshots());
    if (targets.length > 0) {
      await io.snapshot(targets);
      evidence = io.evidence();
    }
    let stored;
    try {
      const ids = new Set([...findingIdsIn(value), ...contextFindingIds(inputs.context)]);
      stored = beforeEarlierRun(readStoredRecords(contentDir, { date: inputs.context.date, ids }, shown ?? "content"), inputs.context.date);
    } catch (e) {
      if (!(e instanceof InputError) && !(e instanceof ApplyError)) throw e;
      // A stored record that cannot be read is a fault in the stored records. A rerun whose earlier run cannot be taken out of them (`rollbackEdition()`
      // refuses: a finding that stays lists a term that run defined) is a refusal of the rerun, which no repair of the draft changes either.
      const hint = e instanceof InputError
        ? "This is a fault in the stored records, not in the draft; repair or remove that file, then rerun (npm run validate:all checks the whole content folder)."
        : "This is a fault in the rerun, not in the draft: the earlier edition of this date cannot be taken out of the stored records as they stand. A person resolves it first (docs/RUNBOOK.md, the forced rerun).";
      const result = toResult([error("RULE_ERROR", "(stored records)", `The validator could not read its inputs (${e.message.slice(0, 300)}).`, hint)]);
      record(result);
      return { result, draft: null, unjudged: true };
    }
    const v = validateDay(value, { ...rest, context, evidence, stored });
    const result: ValidationResult = { ok: v.ok, errors: v.errors, warnings: v.warnings, issues: v.issues };
    record(result);
    if (v.draft !== null && checked === null) checked = findingsOf(v.draft);
    if (v.draft !== null && result.errors.length === 0) fallback = { draft: v.draft, result };
    return { result, draft: v.draft, unjudged: false };
  };

  const canRepair = () => state.repairsUsed < state.maxRepairs && io.repairBudgetMs() > 0;

  const repair = async (r: ValidationResult) => {
    const soft = softGatesOf(r);
    const issues = [...r.errors, ...soft];
    repairs++;
    state.repairsUsed++;
    io.log(LINES.repair(attempt, repairs, r.errors.length, soft.length, issues.map((i) => i.code)));
    await io.repair(repairs, issues);
  };

  // 1. The first check; 2. round 1, on a hard error or a soft-gate warning; 3. round 2, on a hard error that is left.
  let v = await check();
  if (!v.unjudged && (v.result.errors.length > 0 || softGatesOf(v.result).length > 0) && canRepair()) {
    await repair(v.result);
    v = await check();
  }
  if (!v.unjudged && v.result.errors.length > 0 && canRepair()) {
    await repair(v.result);
    v = await check();
  }

  let result = v.result;
  let draft = v.draft;
  let ok = !v.unjudged && result.errors.length === 0 && draft !== null;
  // A repair that began on a soft warning alone broke the draft (a hard error no round cleared or none could run, or stored records the
  // check after it could not read): the earlier draft stands, as its own check judged it. A first check with a hard error has no fallback.
  const droppedRepair = !ok && fallback !== null;
  if (droppedRepair) {
    io.log(repairDroppedLine(attempt));
    result = fallback!.result;
    draft = fallback!.draft;
    ok = true;
    record(result);
  }
  const byCode: Record<string, number> = {};
  for (const w of softGatesOf(result)) byCode[w.code] = (byCode[w.code] ?? 0) + 1;
  return {
    ok,
    draft: ok ? draft : null,
    result,
    issues: [...result.errors, ...result.warnings],
    repairs,
    droppedRepair,
    softGates: { checked: checked ?? 0, dropped: 0, by_code: byCode },
  };
}
