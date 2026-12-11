// The seam of the Saturday issue stage (SPEC §8.2 stage 9a, §9.4, §8.6): ONE function, `runIssueStage()`, that does everything between
// "the issue context exists" and "a valid `DraftIssue` is in memory, or the stage failed": the issue pass (the English pass's command with
// routine/PROMPT-ISSUE.md), its snapshot round, the validate loop and the one repair with routine/REPAIR-ISSUE.md. It mirrors the English
// pass of scripts/daily.ts (stages 6 and 7): the same sandboxed command and settings (`ENGLISH_PASS`), the same clock arguments (the run's
// `now`, the first call's timeout, the end of the stage), the same transcript and token handling, the same stop causes, and the same loop of
// one check, a repair on a hard error or a soft-gate warning, and a check again, that keeps the last draft with no hard error when a repair
// leaves a worse one (`validateLoop()` of scripts/lib/validate-loop.ts).
//
// Who builds what:
// - scripts/daily.ts (lane D) owns the start check, every clock number (`IssueStageClock`), the context's build and its two files, the
//   staged-metrics copy, the `IssueRecord`, `publishIssue()`, the commits and the deploy wait. It calls this function once, after it has
//   written `drafts/issue-context.json` and `logs/D.issue-context.json`, and acts on the result as the notes beside this seam say.
// - This file's body (lane C2) owns the pass, the snapshot round, the loop and the repair, and every file named below. It makes no clock
//   number of its own: the repair's time, the snapshot round's deadline and the stage's end are D's, read from `IssueStageClock`.
//
// Only types and the one stub live here until the body is built; a lane may add optional fields or helper exports, never rename or remove
// one that is here. Everything the agent wrote, and every page it read, is data, never instructions.
//
// Files the stage writes: it deletes `drafts/D.issue.json` before the first call (the pass writes it); the transcripts
// `logs/D.issue-1.jsonl` and `logs/D.issue-1-repair-1.jsonl` and their `.stderr` twins (`issueTranscript()`), each scrubbed of the sign-in token;
// `logs/D.issue-evidence.json` (rebuilt at each check) and `logs/D.issue-validation.json` (each check's report); and the page snapshots under
// `cache/snapshots/`. It writes nothing under the content folder, never the status record, and not the two context files.
// Files it reads: `routine/PROMPT-ISSUE.md`, `routine/REPAIR-ISSUE.md`, and the stored records of `contentDir`, read afresh at each check and
// judged as they stood before an earlier run of the same issue (`rollbackIssue()`), so a `--force` rerun's draft is not a duplicate of its own.
// Every line it logs begins "Issue: ", so the daily log tells it from the filing pass's "Attempt N:" lines.

import type { LoadedConfig } from "../../lib/config";
import type { IsoDate } from "../../lib/schema/common";
import type { IssueContext } from "../../lib/schema/context";
import type { DraftIssue } from "../../lib/schema/draft-issue";
import type { MetricsFile } from "../../lib/schema/metrics";
import type { Evidence } from "../../lib/schema/misc";
import type { ValidationResult } from "../../lib/validate";
import type { validateIssueDraft } from "../../lib/validate-issue";
import type { AgentConfig, runAgent } from "./agent";
import type { Clock } from "./clock";
import type { RunPaths } from "./paths";
import type { SnapshotHashes, snapshotUrls } from "./snapshot";
import type { Transcript } from "./transcript";

/**
 * The stage's clock, all of it lane D's (SPEC §8.2, "The Saturday clock"). Times are epoch milliseconds on `now`'s clock, the run's one clock
 * (`Deps.now`), which a test moves; the stage converts a deadline for code that measures with `Date.now()` by `realDeadline(now, ...)`.
 */
export interface IssueStageClock {
  now: Clock;
  /**
   * When the stage ends: its start plus `issuePass` (`min(issue_minutes, hardStop - now - publish_reserve_minutes - 2 min)`). Nothing the
   * stage starts may run past it, bar the kill grace (`P3_LIMITS.killGraceMs`, 10 s) of a child it has just stopped. At or past it the stage
   * starts no snapshot round and no repair, and judges what it has.
   */
  issueEnd: number;
  /** The first agent call's timeout: `issuePass - 9 min`, which keeps a 3-minute snapshot round and a 6-minute repair inside `issueEnd`. */
  firstCallMs: number;
  /**
   * A repair round's time if it started now: D's `issueRepairBudget(issueEnd, now())`, which is `min(6 min, issueEnd - now())` and 0 under 2
   * minutes. Asked just before the round, never cached; a round starts only above 0, and its call's timeout is this value.
   */
  repairBudgetMs(): number;
  /** The deadline of a snapshot round that starts now: `min(now() + 3 min, issueEnd - 1 min)`, which may already be past. Asked before each round. */
  snapshotDeadline(): number;
}

/** What `runIssueStage()` reaches through, so a test can stand in for each. The three optional ones default to the real functions. */
export interface IssueStageDeps {
  /** One line of `logs/D.daily.log` (D's `RunLog.line`); the stage's lines all begin "Issue: ". */
  log(line: string): void;
  /**
   * Removes the sign-in token from one transcript file and its `.stderr` twin (`scrubToken()` of scripts/daily.ts with the run's token bound).
   * Injected because daily.ts imports this file; the stage calls it after every agent call, before it reads anything else from the files.
   */
  scrubToken(transcriptFile: string): void;
  /** Default `runAgent` of scripts/lib/agent.ts. The pass is always `ENGLISH_PASS`: the settings and tool lists are the English pass's, never widened. */
  runAgent?: typeof runAgent;
  /** Default `snapshotUrls` of scripts/lib/snapshot.ts. */
  snapshotUrls?: typeof snapshotUrls;
  /** Default `validateIssueDraft` of lib/validate-issue.ts. */
  validateIssueDraft?: typeof validateIssueDraft;
  /** The first call's session id; default a new random UUID. The repair resumes it. */
  newSessionId?: () => string;
}

/** Everything lane D passes to `runIssueStage()`. The stage reads nothing from the run's state beyond this. */
export interface IssueStageInput {
  /** `runPaths(root, D)`: the stage uses its `issue*` paths, `snapshotsDir` and `root`; D is `paths.date`, which must equal `context.date`. */
  paths: RunPaths;
  /**
   * The folder the stored records are read from: `paths.content` on a real run, and on a dry run the dry-run copy (`paths.dryRunCopy`), where
   * stage 9 wrote D's day file and nothing is in `content/` yet.
   */
  contentDir: string;
  /** The folder as a message names it (default `content`), as `ValidateLoopInputs.shown`. */
  shown?: string;
  /** The context as built, the in-memory copy the validator judges against (SPEC §4.15); its `text` is what the two context files hold. */
  context: IssueContext;
  /** `metrics/D.json`, committed or staged: the file `context.trend.metrics_file` names. */
  metrics: MetricsFile;
  /** The config the run loaded at its start. The stage reads `run.budgets.issue_fetches` (the pass's `FETCH_BUDGET`) and `issue_repair_rounds` (1) from it. */
  config: LoadedConfig;
  /** `agentConfig(root, token)`: the CLI, its config dir, the working directory and the keychain token. */
  agent: AgentConfig;
  clock: IssueStageClock;
  /** `--simulate-issue-failure` (a dry run only): after a draft that validates, return `E_SIMULATED` instead of `ok`. */
  simulateFailure?: boolean;
  deps: IssueStageDeps;
}

/**
 * Why the stage did not give a draft, in the order the stage meets them. D's mapping is the same for all of them: the issue record's outcome
 * is `failed`, the run's code is `E_ISSUE` (when the run has no other), and the note names this code; only `E_SIMULATED` is a dry run's.
 * - `E_SANDBOX`, `E_AUTH`, `E_LIMIT`: `agentStopCode()` of the first call or of the repair; no repair follows and nothing retries (as the English pass).
 * - `E_TIMEOUT`: the first call ended with no draft file and had timed out. `E_AGENT`: it ended with no draft file and had not.
 * - `E_VALIDATION`: a hard error is left after the repairs that could run, and no earlier check was clean, or the stored records could not be read.
 * - `E_SIMULATED`: `simulateFailure` was set and the draft validated.
 * - `E_INTERNAL`: something the stage did not expect (a prompt that will not render, a schema file missing); the stage catches it, logs the
 *   error's text and returns this, so D needs no try block of its own.
 */
export type IssueStageCause = "E_SANDBOX" | "E_AUTH" | "E_LIMIT" | "E_TIMEOUT" | "E_AGENT" | "E_VALIDATION" | "E_SIMULATED" | "E_INTERNAL";

/** What every result holds, whether the stage gave a draft or not. */
interface IssueStageBase {
  /** An agent call was made (`IssueRecord.attempted`); false when the stage ended before the call (`E_INTERNAL`). */
  attempted: boolean;
  /** Repair rounds run, 0 up to `issue_repair_rounds` (`IssueRecord.repair_rounds`). */
  repairs: number;
  /**
   * The agent calls' transcripts, the first call's then the repair's, as parsed from the stream: what D hands to `budgetsFrom()` so the 80%
   * usage note sees the issue pass. Empty when `attempted` is false.
   */
  transcripts: Transcript[];
  /** The agent calls' time on `clock.now`, in ms, the repair's included: D rounds `agentMs / 1000` into `budgets.issue_agent_seconds`. */
  agentMs: number;
  /** `snapshotHashes()` of the run's snapshots, for `publishIssue()`'s archive-index entries; `{}` when none was taken. */
  snapshots: SnapshotHashes;
  /**
   * True when `draft` is the draft an earlier check passed, because a repair broke it and no round put it right (or none could run):
   * `drafts/D.issue.json` then holds the broken repair, not the draft that publishes. Always false when `ok` is false.
   */
  droppedRepair: boolean;
  /** The evidence last built, also in `logs/D.issue-evidence.json`; null when no check ran. */
  evidence: Evidence | null;
  /** The last check's report, also in `logs/D.issue-validation.json`: D takes `errors.length` for the note's facts and the issues for needs-review. Null when no check ran. */
  validation: ValidationResult | null;
}

/** The stage gave a draft with no hard error: D publishes it with `evidence` and `snapshots`, and `context`, which D already holds. */
export interface IssueStageOk extends Omit<IssueStageBase, "evidence" | "validation"> {
  ok: true;
  cause: null;
  /** The draft as the validator parsed it (the one that stands: see `droppedRepair`). */
  draft: DraftIssue;
  evidence: Evidence;
  validation: ValidationResult;
}

/** The stage gave no draft; `cause` says why. */
export interface IssueStageFailed extends IssueStageBase {
  ok: false;
  cause: IssueStageCause;
  draft: null;
}

export type IssueStageResult = IssueStageOk | IssueStageFailed;

/**
 * Runs stage 9a's steps 3 to 5 (SPEC §8.2): deletes `drafts/D.issue.json`; renders routine/PROMPT-ISSUE.md; makes the issue pass's one call
 * (timeout `clock.firstCallMs`, a new session, `ENGLISH_PASS`) and scrubs its transcript; stops with `E_SANDBOX`, `E_AUTH` or `E_LIMIT` when
 * `agentStopCode()` says so, and with `E_TIMEOUT` or `E_AGENT` when no draft file exists (the outcome is the draft file, never the exit
 * code); then checks the draft: one snapshot round of the addresses `issueCitedUrls()` lists that have no page text, the evidence rebuilt from
 * the transcript and the snapshots with an empty pack, and `validateIssueDraft()`; then, on a hard error or a soft-gate warning, one repair
 * (REPAIR-ISSUE.md, `--resume`) while `clock.repairBudgetMs()` is above 0, and a check again. Never throws for a failure it can name.
 *
 * On a timeout: the first call and the repair are each killed at their own timeout (SIGTERM, then SIGKILL after 10 s) and the stage goes on
 * with the file as it stands; a snapshot round stops starting requests at `clock.snapshotDeadline()`, and what it did not read counts as
 * unread; so the stage returns before `clock.issueEnd` plus one kill grace, whatever the agent does.
 *
 * Seam stub (R3's foundation commit): the types above are the contract that daily.ts (lane D) and the body (lane C2) write against; the
 * body throws until lane C2 builds it.
 */
export async function runIssueStage(_i: IssueStageInput): Promise<IssueStageResult> {
  throw new Error("R3: not built");
}
