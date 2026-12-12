// Every line scripts/daily.ts and the validate loop write to logs/D.daily.log (SPEC §8.2: the run's first line, stage 6 (the English
// agent's attempts), stage 7 (validation and repairs), Retry, stage 9 and Finish), in one place, so the orchestrator, validateLoop()
// and NOTES.dryRunValid (scripts/lib/status.ts) say the same thing. Counts take the singular for 1. Times are "HH:MM" Taipei.
// `parseRunLine()` is the inverse of the writers: it reads a line of the daily log (with or without RunLog's "HH:MM:SS " stamp) back
// into its parts, so a test or a reader of the log needs no regular expression of its own.
//
// Cyber's scripts/lib/run-lines.ts at the fork commit 3ced1fb, adapted: the first line names this project and reads "Pace data to"
// the Sunday that ends the newest week of data (SPEC §5.3), where Cyber's gave a UTC cutoff of its own feeds; the line for a hidden
// item is gone with Cyber's domain; the parser is new. P6 adds the Chinese pass's lines (SPEC §8.2 stage 8) to LINES and to
// parseRunLine() beside these.
// R3 adds a Saturday's issue stage lines (SPEC §8.2 stage 9a): the first line's `issue by HH:MM` clause on a Saturday, and `Issue: ...` lines for the
// stage's start, a skip, a publish and a failure (the issue pass's own lines, which also begin `Issue: `, are the issue loop's).

import { SITE_NAME } from "../../lib/site";
import { RUN_OUTCOMES, type RunOutcome } from "../../lib/schema/status";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export interface FirstLine {
  date: string;
  /** The CLI trigger (`--trigger`, default manual); RunRecord.trigger stays "dry_run" for a dry run. */
  trigger: "schedule" | "manual";
  dryRun: boolean;
  /** The Pace's data cutoff for D (`lastSunday(dataCutoffFor(D))`, §5.3), a date. */
  dataCutoff: string;
  hardStop: string;
  retryCutoff: string;
  /** Set on a Saturday's `issueRun()` only (SPEC §8.2 "The Saturday clock"): `issueStartBy` as HH:MM; the weekday line has no such clause. */
  issueBy?: string;
}

export interface AgentLine {
  attempt: number;
  /** Set for a repair call: the line reads "Attempt N: repair K: agent ...". */
  repair?: number;
  /** The CLI's exit code; null when it was stopped by a signal (the sandbox guard, a kill at the timeout). */
  exitCode: number | null;
  /** Whole minutes when the attempt timed out, else null. */
  timedOutMin: number | null;
  turns: number;
  /** Per-tool call counts in first-use order (Transcript.toolUses). */
  tools: Record<string, number>;
  fetches: number;
  budget: number;
  /** The result event's is_error. */
  isError: boolean;
}

export type NoRetryReason = "cutoff" | "not_retryable" | "too_little_time";

/**
 * Why a Saturday's issue stage did not start: `flag` (`--no-issue` or `--data-only`), `no_day` (no day file D is stored), `late` (past `issueStartBy`)
 * or `stored` (the issue D is already stored, as on a `resume` rerun after a filing failed, so the run leaves it and keeps no `issue` record).
 */
export type IssueSkipReason = "flag" | "no_day" | "late" | "stored";

/** What `LINES.issueStart()` is given: the start-by time, the stage's whole time, its first call's timeout and its end. */
export interface IssueStartLine {
  /** `issueStartBy`, HH:MM. */
  startBy: string;
  /** `issuePass`, whole minutes. */
  passMin: number;
  /** The first call's timeout, whole minutes. */
  firstCallMin: number;
  /** `issueEnd`, HH:MM. */
  end: string;
}

/** What `LINES.issuePublished()` is given: the publish time, its commit (null in a dry run, which commits nothing), the developments and which Learn piece. */
export interface IssuePublishedLine {
  hhmm: string;
  sha7: string | null;
  developments: number;
  learn: "stored" | "new";
}

export const LINES = {
  /** "<site name> daily run for D (schedule|manual)[ (dry run)]; Pace data to <dataCutoff>; hard stop HH:MM; retry cutoff HH:MM[; issue by HH:MM]." (the last clause on a Saturday's issue run only) */
  first(o: FirstLine): string {
    const issue = o.issueBy === undefined ? "" : `; issue by ${o.issueBy}`;
    return `${SITE_NAME} daily run for ${o.date} (${o.trigger})${o.dryRun ? " (dry run)" : ""}; Pace data to ${o.dataCutoff}; hard stop ${o.hardStop}; retry cutoff ${o.retryCutoff}${issue}.`;
  },
  /** "Agent CLI <version>." (preflight step 7). */
  cli(version: string): string {
    return `Agent CLI ${version}.`;
  },
  /**
   * "Attempt N: agent exited C · T turns · tools {...} · fetches F/B." or "Attempt N: timed out after M min · ...";
   * " · reported an error" before the full stop when isError. A child stopped by a signal (exit code null)
   * reads "agent was stopped". A repair call reads "Attempt N: repair K: agent ...".
   */
  agent(o: AgentLine): string {
    const how = o.timedOutMin !== null
      ? `timed out after ${o.timedOutMin} min`
      : o.exitCode === null ? "agent was stopped" : `agent exited ${o.exitCode}`;
    const parts = [how, plural(o.turns, "turn"), `tools ${JSON.stringify(o.tools)}`, `fetches ${o.fetches}/${o.budget}`];
    if (o.isError) parts.push("reported an error");
    return `Attempt ${o.attempt}: ${o.repair !== undefined ? `repair ${o.repair}: ` : ""}${parts.join(" · ")}.`;
  },
  /** "Attempt N: no draft was written." */
  noDraft(attempt: number): string {
    return `Attempt ${attempt}: no draft was written.`;
  },
  /** "Attempt N: E errors, W warnings (S snapshot)." */
  validation(attempt: number, errors: number, warnings: number, snap: number): string {
    return `Attempt ${attempt}: ${plural(errors, "error")}, ${plural(warnings, "warning")} (${snap} snapshot).`;
  },
  /** "Attempt N: repair K for E errors and S snapshot warnings (CODE1, CODE2)." Distinct codes in issue order; no brackets when none. */
  repair(attempt: number, k: number, errors: number, snap: number, codes: readonly string[]): string {
    const distinct = [...new Set(codes)];
    const list = distinct.length ? ` (${distinct.join(", ")})` : "";
    return `Attempt ${attempt}: repair ${k} for ${plural(errors, "error")} and ${plural(snap, "snapshot warning")}${list}.`;
  },
  /** "No retry: it is past the retry cutoff (03:50)." / "No retry: the error is not retryable." / "No retry: too little time." */
  noRetry(reason: NoRetryReason, retryCutoff: string): string {
    const why = reason === "cutoff" ? `it is past the retry cutoff (${retryCutoff})`
      : reason === "not_retryable" ? "the error is not retryable" : "too little time";
    return `No retry: ${why}.`;
  },
  /** "Dry run complete: drafts/D.json is valid." */
  dryRunComplete(date: string): string {
    return `Dry run complete: drafts/${date}.json is valid.`;
  },
  /** "Full edition published at HH:MM (<sha7>)." */
  fullPublished(hhmm: string, sha7: string): string {
    return `Full edition published at ${hhmm} (${sha7}).`;
  },
  /** "Waiting until HH:MM, when the news window ends." (preflight step 3, a start up to 15 min early) */
  waitingForWindow(hhmm: string): string {
    return `Waiting until ${hhmm}, when the news window ends.`;
  },
  /** "Restarting on the code synced from main (<sha7>)." */
  restarting(sha7: string): string {
    return `Restarting on the code synced from main (${sha7}).`;
  },
  /** "Watchdog: the run passed HH:MM; ending." */
  watchdog(hhmm: string): string {
    return `Watchdog: the run passed ${hhmm}; ending.`;
  },
  /** "Run ended: <outcome>." */
  runEnded(outcome: RunOutcome): string {
    return `Run ended: ${outcome}.`;
  },
  /** "Issue: starting, to be started by HH:MM; pass N min to HH:MM, first call M min." (stage 9a's step 2, once its start check passed) */
  issueStart(o: IssueStartLine): string {
    return `Issue: starting, to be started by ${o.startBy}; pass ${o.passMin} min to ${o.end}, first call ${o.firstCallMin} min.`;
  },
  /** "Issue: skipped (--no-issue or --data-only)." / "(no day file is stored)." / "(past HH:MM)." / "(an issue is already stored)." */
  issueSkipped(why: IssueSkipReason, startBy: string): string {
    const text = why === "flag" ? "--no-issue or --data-only" : why === "no_day" ? "no day file is stored" : why === "stored" ? "an issue is already stored" : `past ${startBy}`;
    return `Issue: skipped (${text}).`;
  },
  /** "Issue published at HH:MM (<sha7>): N developments, Learn piece stored|new." (no "(<sha7>)" in a dry run) */
  issuePublished(o: IssuePublishedLine): string {
    return `Issue published at ${o.hhmm}${o.sha7 === null ? "" : ` (${o.sha7})`}: ${plural(o.developments, "development")}, Learn piece ${o.learn}.`;
  },
  /** "Issue: failed (CODE)." CODE is the cause: E_SANDBOX, E_AUTH, E_LIMIT, E_TIMEOUT, E_AGENT, E_VALIDATION, E_PUBLISH, E_SIMULATED, E_METRICS or E_INTERNAL. */
  issueFailed(code: string): string {
    return `Issue: failed (${code}).`;
  },
} as const;

/** A line of the daily log read back: `kind` names the writer of LINES that made it, the rest is that writer's input. */
export type ParsedLine =
  | { kind: "first"; date: string; trigger: "schedule" | "manual"; dryRun: boolean; dataCutoff: string; hardStop: string; retryCutoff: string; issueBy: string | null }
  | { kind: "cli"; version: string }
  | { kind: "agent"; attempt: number; repair: number | null; exitCode: number | null; timedOutMin: number | null; turns: number;
      tools: Record<string, number>; fetches: number; budget: number; isError: boolean }
  | { kind: "no_draft"; attempt: number }
  | { kind: "validation"; attempt: number; errors: number; warnings: number; snapshot: number }
  | { kind: "repair"; attempt: number; round: number; errors: number; snapshot: number; codes: string[] }
  | { kind: "no_retry"; reason: NoRetryReason; retryCutoff: string | null }
  | { kind: "dry_run_complete"; date: string }
  | { kind: "full_published"; time: string; sha7: string }
  | { kind: "waiting"; time: string }
  | { kind: "restarting"; sha7: string }
  | { kind: "watchdog"; time: string }
  | { kind: "run_ended"; outcome: RunOutcome }
  | { kind: "issue_start"; startBy: string; passMin: number; firstCallMin: number; end: string }
  | { kind: "issue_skipped"; reason: IssueSkipReason; startBy: string | null }
  | { kind: "issue_published"; time: string; sha7: string | null; developments: number; learn: "stored" | "new" }
  | { kind: "issue_failed"; code: string };

const DATE = String.raw`\d{4}-\d{2}-\d{2}`;
const HHMM = String.raw`\d{2}:\d{2}`;
const COUNT = String.raw`(\d+)`;
const stampRe = /^\d{2}:\d{2}:\d{2} /;

const FIRST_RE = new RegExp(`^(.+) daily run for (${DATE}) \\((schedule|manual)\\)( \\(dry run\\))?; Pace data to (${DATE}); hard stop (${HHMM}); retry cutoff (${HHMM})(?:; issue by (${HHMM}))?\\.$`);
const CLI_RE = /^Agent CLI (.+)\.$/;
const AGENT_RE = new RegExp(
  `^Attempt ${COUNT}: (?:repair ${COUNT}: )?(?:(timed out after ${COUNT} min)|agent was stopped|agent exited (-?\\d+)) · ${COUNT} turns? · tools (\\{.*\\}) · fetches ${COUNT}/${COUNT}( · reported an error)?\\.$`);
const NO_DRAFT_RE = new RegExp(`^Attempt ${COUNT}: no draft was written\\.$`);
const VALIDATION_RE = new RegExp(`^Attempt ${COUNT}: ${COUNT} errors?, ${COUNT} warnings? \\(${COUNT} snapshot\\)\\.$`);
const REPAIR_RE = new RegExp(`^Attempt ${COUNT}: repair ${COUNT} for ${COUNT} errors? and ${COUNT} snapshot warnings?(?: \\(([^()]*)\\))?\\.$`);
const NO_RETRY_RE = new RegExp(`^No retry: (?:it is past the retry cutoff \\((${HHMM})\\)|(the error is not retryable)|(too little time))\\.$`);
const DRY_RUN_COMPLETE_RE = new RegExp(`^Dry run complete: drafts/(${DATE})\\.json is valid\\.$`);
const FULL_PUBLISHED_RE = new RegExp(`^Full edition published at (${HHMM}) \\(([^()]+)\\)\\.$`);
const WAITING_RE = new RegExp(`^Waiting until (${HHMM}), when the news window ends\\.$`);
const RESTARTING_RE = /^Restarting on the code synced from main \(([^()]+)\)\.$/;
const WATCHDOG_RE = new RegExp(`^Watchdog: the run passed (${HHMM}); ending\\.$`);
const RUN_ENDED_RE = new RegExp(`^Run ended: (${RUN_OUTCOMES.join("|")})\\.$`);
const ISSUE_START_RE = new RegExp(`^Issue: starting, to be started by (${HHMM}); pass ${COUNT} min to (${HHMM}), first call ${COUNT} min\\.$`);
const ISSUE_SKIPPED_RE = new RegExp(`^Issue: skipped \\((?:(--no-issue or --data-only)|(no day file is stored)|(an issue is already stored)|past (${HHMM}))\\)\\.$`);
const ISSUE_PUBLISHED_RE = new RegExp(`^Issue published at (${HHMM})(?: \\(([^()]+)\\))?: ${COUNT} developments?, Learn piece (stored|new)\\.$`);
const ISSUE_FAILED_RE = /^Issue: failed \(([A-Z][A-Z_]*)\)\.$/;

/**
 * Reads one line of `logs/D.daily.log` back into the parts a LINES writer was given, or null when the line is none of LINES' forms
 * (a line another module writes, a line cut short). An optional `HH:MM:SS ` stamp, as RunLog writes it, is ignored. Every writer's
 * output parses to its input: `parseRunLine(LINES.x(...))` holds the same values, except that `repair()` lists each distinct code once
 * and that an agent line which timed out or was stopped holds no exit code, so it parses with `exitCode` null (a timed-out line
 * holds the minutes, and every other agent line holds `timedOutMin` null).
 */
export function parseRunLine(text: string): ParsedLine | null {
  const line = text.replace(stampRe, "");
  let m: RegExpExecArray | null;
  if ((m = FIRST_RE.exec(line)) && m[1] === SITE_NAME) {
    return {
      kind: "first", date: m[2]!, trigger: m[3] as "schedule" | "manual", dryRun: m[4] !== undefined, dataCutoff: m[5]!, hardStop: m[6]!, retryCutoff: m[7]!,
      issueBy: m[8] ?? null,
    };
  }
  if ((m = CLI_RE.exec(line))) return { kind: "cli", version: m[1]! };
  if ((m = AGENT_RE.exec(line))) {
    const tools = parseTools(m[7]!);
    if (tools === null) return null;
    return {
      kind: "agent", attempt: Number(m[1]), repair: m[2] === undefined ? null : Number(m[2]),
      exitCode: m[5] === undefined ? null : Number(m[5]), timedOutMin: m[3] === undefined ? null : Number(m[4]),
      turns: Number(m[6]), tools, fetches: Number(m[8]), budget: Number(m[9]), isError: m[10] !== undefined,
    };
  }
  if ((m = NO_DRAFT_RE.exec(line))) return { kind: "no_draft", attempt: Number(m[1]) };
  if ((m = VALIDATION_RE.exec(line))) return { kind: "validation", attempt: Number(m[1]), errors: Number(m[2]), warnings: Number(m[3]), snapshot: Number(m[4]) };
  if ((m = REPAIR_RE.exec(line))) {
    return { kind: "repair", attempt: Number(m[1]), round: Number(m[2]), errors: Number(m[3]), snapshot: Number(m[4]), codes: m[5] === undefined ? [] : m[5].split(", ") };
  }
  if ((m = NO_RETRY_RE.exec(line))) {
    return { kind: "no_retry", reason: m[1] !== undefined ? "cutoff" : m[2] !== undefined ? "not_retryable" : "too_little_time", retryCutoff: m[1] ?? null };
  }
  if ((m = DRY_RUN_COMPLETE_RE.exec(line))) return { kind: "dry_run_complete", date: m[1]! };
  if ((m = FULL_PUBLISHED_RE.exec(line))) return { kind: "full_published", time: m[1]!, sha7: m[2]! };
  if ((m = WAITING_RE.exec(line))) return { kind: "waiting", time: m[1]! };
  if ((m = RESTARTING_RE.exec(line))) return { kind: "restarting", sha7: m[1]! };
  if ((m = WATCHDOG_RE.exec(line))) return { kind: "watchdog", time: m[1]! };
  if ((m = RUN_ENDED_RE.exec(line))) return { kind: "run_ended", outcome: m[1] as RunOutcome };
  if ((m = ISSUE_START_RE.exec(line))) return { kind: "issue_start", startBy: m[1]!, passMin: Number(m[2]), end: m[3]!, firstCallMin: Number(m[4]) };
  if ((m = ISSUE_SKIPPED_RE.exec(line))) {
    return { kind: "issue_skipped", reason: m[1] !== undefined ? "flag" : m[2] !== undefined ? "no_day" : m[3] !== undefined ? "stored" : "late", startBy: m[4] ?? null };
  }
  if ((m = ISSUE_PUBLISHED_RE.exec(line))) {
    return { kind: "issue_published", time: m[1]!, sha7: m[2] ?? null, developments: Number(m[3]), learn: m[4] as "stored" | "new" };
  }
  if ((m = ISSUE_FAILED_RE.exec(line))) return { kind: "issue_failed", code: m[1]! };
  return null;
}

/** The tool counts of an agent line: a JSON object of non-negative integers, else null. */
function parseTools(json: string): Record<string, number> | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  // The line's pattern holds braces from `{` to `}`, so a parse that succeeds is an object.
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.some(([, n]) => typeof n !== "number" || !Number.isInteger(n) || n < 0)) return null;
  // fromEntries defines each name as an own property, so a tool called "__proto__" survives the round trip.
  return Object.fromEntries(entries) as Record<string, number>;
}
