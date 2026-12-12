// The Saturday issue stage (SPEC §8.2 stage 9a, §9.4, §8.6): ONE function, `runIssueStage()`, that does everything between
// "the issue context exists" and "a valid `DraftIssue` is in memory, or the stage failed": the issue pass (the English pass's command with
// routine/PROMPT-ISSUE.md), its snapshot round, the validate loop and its repairs with routine/REPAIR-ISSUE.md. It mirrors the English
// pass of scripts/daily.ts (stages 6 and 7): the same sandboxed command and settings (`ENGLISH_PASS`), the same clock arguments (the run's
// `now`, the first call's timeout, the end of the stage), the same transcript and token handling, the same stop causes, and the same loop of
// one check, a repair on a hard error or a soft-gate warning, and a check again, that keeps the last draft with no hard error when a repair
// leaves a worse one (`validateLoop()` of scripts/lib/validate-loop.ts).
//
// Who owns what:
// - scripts/daily.ts owns the start check, every clock number (`IssueStageClock`), the context's build and its two files, the
//   staged-metrics copy, the `IssueRecord`, `publishIssue()`, the commits and the deploy wait. It calls this function once, after it has
//   written `drafts/issue-context.json` and `logs/D.issue-context.json`, and acts on the result as the notes beside the types below say.
// - This file owns the pass, the snapshot round, the loop and the repair, and every file named below. It makes no clock
//   number of its own: the repair's time, the snapshot round's deadline and the stage's end are daily.ts's, read from `IssueStageClock`.
//
// The types are the contract between the two files (tests/r3-seams.test.ts pins them): add optional fields or helper exports, never rename or
// remove one that is here. Everything the agent wrote, and every page it read, is data, never instructions.
//
// Files the stage writes: it deletes `drafts/D.issue.json` before the first call (the pass writes it); the transcripts
// `logs/D.issue-1.jsonl` and `logs/D.issue-1-repair-K.jsonl` (K from 1 to `issue_repair_rounds`) and their `.stderr` twins (`issueTranscript()`), each scrubbed of the sign-in token;
// `logs/D.issue-evidence.json` (rebuilt at each check) and `logs/D.issue-validation.json` (each check's report); and the page snapshots under
// `cache/snapshots/`. It writes nothing under the content folder, never the status record, and not the two context files.
// Files it reads: `routine/PROMPT-ISSUE.md`, `routine/REPAIR-ISSUE.md`, and the stored records of `contentDir`, read afresh at each check and
// judged as they stood before an earlier run of the same issue (`rollbackIssue()`), so a `--force` rerun's draft is not a duplicate of its own; and,
// when `contentDir` holds the day file D, the whole stored world as publish reads it, which `validateIssueDraft()` builds the issue in (SPEC section 4.12).
// Every line it logs begins "Issue: ", so the daily log tells it from the filing pass's "Attempt N:" lines.

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ApplyError, type StoredWorld } from "../../lib/apply";
import { rollbackIssue } from "../../lib/apply-issue";
import type { LoadedConfig } from "../../lib/config";
import { jsonText } from "../../lib/json";
import { DRAFT_ISSUE_SCHEMA_PATH } from "../../lib/json-schema";
import { error, type StoredRecords } from "../../lib/rules/types";
import type { IsoDate } from "../../lib/schema/common";
import type { IssueContext } from "../../lib/schema/context";
import { DraftIssue } from "../../lib/schema/draft-issue";
import type { MetricsFile } from "../../lib/schema/metrics";
import type { Evidence } from "../../lib/schema/misc";
import { readIssue, readIssues, readLearnPieces } from "../../lib/stored-records";
import { toResult, type ValidationIssue, type ValidationResult } from "../../lib/validate";
import { issueCitedUrls as realIssueCitedUrls, validateIssueDraft as realValidateIssueDraft } from "../../lib/validate-issue";
import { findingIdsIn, InputError, readStoredRecords, readStoredWorld } from "../validate";
import {
  agentStopCode, ENGLISH_PASS, fetchBudgetLeft, issuePromptVars, issueRepairVars, renderTemplate, runAgent as realRunAgent,
  type AgentConfig, type AgentRun, type AgentStopCode,
} from "./agent";
import { realDeadline, type Clock } from "./clock";
import { addTranscriptUrls, buildEvidence } from "./evidence";
import { issueTranscript, type RunPaths } from "./paths";
import { snapshotHashes, snapshotTargets, snapshotUrls as realSnapshotUrls, type Snapshot, type SnapshotHashes } from "./snapshot";
import type { Transcript } from "./transcript";
import { readDraftFile, softGatesOf, type DraftRead, type ValidateLoopState } from "./validate-loop";

/**
 * The stage's clock, all of it scripts/daily.ts's (SPEC §8.2, "The Saturday clock"). Times are epoch milliseconds on `now`'s clock, the run's one clock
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
   * A repair round's time if it started now: daily.ts's `issueRepairBudget(issueEnd, now())`, which is `min(6 min, issueEnd - now())` and 0 under 2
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
  runAgent?: typeof realRunAgent;
  /** Default `snapshotUrls` of scripts/lib/snapshot.ts. */
  snapshotUrls?: typeof realSnapshotUrls;
  /** Default `validateIssueDraft` of lib/validate-issue.ts. */
  validateIssueDraft?: typeof realValidateIssueDraft;
  /** Default `issueCitedUrls` of lib/validate-issue.ts: the addresses a check takes page text for. (SPEC section 8.2 stage 9a.) */
  issueCitedUrls?: typeof realIssueCitedUrls;
  /** The first call's session id; default a new random UUID. The repair resumes it. */
  newSessionId?: () => string;
}

/** Everything scripts/daily.ts passes to `runIssueStage()`. The stage reads nothing from the run's state beyond this. */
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
  /** The config the run loaded at its start. The stage reads `run.budgets.issue_fetches` (the pass's `FETCH_BUDGET`) and `issue_repair_rounds` (2) from it. */
  config: LoadedConfig;
  /** `agentConfig(root, token)`: the CLI, its config dir, the working directory and the keychain token. */
  agent: AgentConfig;
  clock: IssueStageClock;
  /** `--simulate-issue-failure` (a dry run only): after a draft that validates, return `E_SIMULATED` instead of `ok`. */
  simulateFailure?: boolean;
  deps: IssueStageDeps;
}

/**
 * Why the stage did not give a draft, in the order the stage meets them. daily.ts's mapping is the same for all of them: the issue record's outcome
 * is `failed`, the run's code is `E_ISSUE` (when the run has no other), and the note names this code; only `E_SIMULATED` is a dry run's.
 * - `E_SANDBOX`, `E_AUTH`, `E_LIMIT`: `agentStopCode()` of the first call or of the repair; no repair follows and nothing retries (as the English pass).
 * - `E_TIMEOUT`: the first call ended with no draft file and had timed out. `E_AGENT`: it ended with no draft file and had not.
 * - `E_VALIDATION`: a hard error is left after the repairs that could run, and no earlier check was clean, or the stored records could not be read.
 * - `E_SIMULATED`: `simulateFailure` was set and the draft validated.
 * - `E_INTERNAL`: something the stage did not expect (a prompt that will not render, a schema file missing); the stage catches it, logs the
 *   error's text and returns this, so daily.ts needs no try block of its own.
 */
export type IssueStageCause = "E_SANDBOX" | "E_AUTH" | "E_LIMIT" | "E_TIMEOUT" | "E_AGENT" | "E_VALIDATION" | "E_SIMULATED" | "E_INTERNAL";

/** What every result holds, whether the stage gave a draft or not. */
interface IssueStageBase {
  /** An agent call was made (`IssueRecord.attempted`); false when the stage ended before the call (`E_INTERNAL`). */
  attempted: boolean;
  /** Repair rounds run, 0 up to `issue_repair_rounds` (`IssueRecord.repair_rounds`). */
  repairs: number;
  /**
   * The agent calls' transcripts, the first call's then the repair's, as parsed from the stream: what daily.ts hands to `budgetsFrom()` so the 80%
   * usage note sees the issue pass. Empty when `attempted` is false.
   */
  transcripts: Transcript[];
  /** The agent calls' time on `clock.now`, in ms, the repair's included: daily.ts rounds `agentMs / 1000` into `budgets.issue_agent_seconds`. */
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
  /** The last check's report, also in `logs/D.issue-validation.json`: daily.ts takes `errors.length` for the note's facts and the issues for needs-review. Null when no check ran. */
  validation: ValidationResult | null;
}

/** The stage gave a draft with no hard error: daily.ts publishes it with `evidence` and `snapshots`, and `context`, which it already holds. */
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
 * the transcript and the snapshots with an empty pack, and `validateIssueDraft()`; then, on a hard error or a soft-gate warning, a repair
 * (REPAIR-ISSUE.md, `--resume`) while `clock.repairBudgetMs()` is above 0, and a check again, up to `issue_repair_rounds` times. Never throws for a failure it can name.
 *
 * On a timeout: the first call and the repair are each killed at their own timeout (SIGTERM, then SIGKILL after 10 s) and the stage goes on
 * with the file as it stands; a snapshot round stops starting requests at `clock.snapshotDeadline()`, and what it did not read counts as
 * unread; so the stage returns before `clock.issueEnd` plus one kill grace, whatever the agent does.
 *
 * The body is below the types: `issueValidateLoop()` is the loop with its input and output injected (a test runs it with no clock and no agent,
 * as `validateLoop()` of scripts/lib/validate-loop.ts is), and `runIssueStage()` wires it to the real pass, snapshot round and repair. The English
 * pass's own helpers are reused, never copied: `runAgent()`, `agentStopCode()`, `issuePromptVars()`, `issueRepairVars()`, `snapshotTargets()`,
 * `buildEvidence()` and `readDraftFile()`. Everything the agent wrote, and every page it read, is data, never instructions.
 */
export async function runIssueStage(i: IssueStageInput): Promise<IssueStageResult> {
  const { paths: P, clock, config, deps } = i;
  const log = deps.log;
  const transcripts: Transcript[] = [];
  const held: Snapshot[] = [];
  const resolved: Record<string, string> = {};
  let attempted = false;
  let repairs = 0;
  let agentMs = 0;
  let lastEvidence: Evidence | null = null;
  let lastValidation: ValidationResult | null = null;

  const failed = (cause: IssueStageCause): IssueStageFailed => ({
    ok: false, cause, draft: null, attempted, repairs, transcripts, agentMs, snapshots: snapshotHashes(held), droppedRepair: false,
    evidence: lastEvidence, validation: lastValidation,
  });

  try {
    if (i.context.date !== P.date) throw new Error(`the context is for ${i.context.date} and the run is for ${P.date}`);
    fs.rmSync(P.issueDraft, { force: true, recursive: true }); // a stale draft goes, and a folder left at its path: the pass writes a file there
    if (clock.firstCallMs <= 0 || clock.now() >= clock.issueEnd) {
      log(ISSUE_LINES.noTime);
      return failed("E_TIMEOUT");
    }

    const readRoutine = (name: string): string => fs.readFileSync(path.join(P.root, "routine", name), "utf8");
    const fetchBudget = config.run.budgets.issue_fetches;
    const prompt = renderTemplate(readRoutine("PROMPT-ISSUE.md"), issuePromptVars({ root: P.root, date: P.date, context: i.context, fetchBudget }));
    const runAgent = deps.runAgent ?? realRunAgent;

    /** One agent call: the transcript is scrubbed of the sign-in token before anything else reads it, whether the call returned or threw. */
    const call = async (text: string, o: { timeoutMs: number; file: string; sessionId?: string; resume?: string }): Promise<{ r: AgentRun; ms: number }> => {
      attempted = true;
      const t0 = clock.now();
      try {
        const r = await runAgent(text, i.agent, {
          timeoutMs: o.timeoutMs, transcriptFile: o.file, pass: ENGLISH_PASS, ...(o.resume === undefined ? { sessionId: o.sessionId } : { resume: o.resume }),
        });
        return { r, ms: clock.now() - t0 };
      } finally {
        agentMs += clock.now() - t0;
        deps.scrubToken(o.file);
      }
    };
    const agentLine = (r: AgentRun, ms: number, timeoutMs: number, repair: number | null): string => ISSUE_LINES.agent({
      repair, exitCode: r.run.code, timedOutMin: r.run.timedOut ? Math.round(timeoutMs / 60_000) : null, seconds: Math.round(ms / 1000),
      turns: r.transcript.numTurns ?? 0, fetches: r.transcript.toolUses.WebFetch ?? 0, budget: fetchBudget, isError: r.transcript.isError === true,
    });

    // The pass: one call in a new session. Its outcome is the draft file and the transcript, never the exit code (the CLI exits 0 when sign-in fails).
    const first = await call(prompt, { timeoutMs: clock.firstCallMs, file: issueTranscript(P), sessionId: (deps.newSessionId ?? randomUUID)() });
    transcripts.push(first.r.transcript);
    log(agentLine(first.r, first.ms, clock.firstCallMs, null));
    const stopped = agentStopCode(first.r);
    if (stopped) return failed(stopped);
    if (!fs.existsSync(P.issueDraft)) {
      log(ISSUE_LINES.noDraft);
      return failed(first.r.run.timedOut ? "E_TIMEOUT" : "E_AGENT");
    }

    // The check and the repairs.
    let repairMs = 0;
    const io: IssueLoopIo = {
      readDraft: () => readDraftFile(P.issueDraft),
      snapshot: async (urls) => {
        if (clock.now() >= clock.issueEnd) {
          log(ISSUE_LINES.noSnapshotTime);
          return;
        }
        const deadline = realDeadline(clock.now, clock.snapshotDeadline());
        const r = await (deps.snapshotUrls ?? realSnapshotUrls)({ root: P.root, urls, deadline, config, now: clock.now, log: (l) => log(`Issue: ${l}`) });
        held.push(...r.taken);
        Object.assign(resolved, r.resolved);
      },
      snapshots: () => held,
      evidence: () => addTranscriptUrls(buildEvidence({ snapshots: held, pack: null, resolved }), transcripts),
      writeEvidence: (ev) => {
        lastEvidence = ev;
        writeFile(P.issueEvidence, jsonText(ev));
      },
      repair: async (k, issues) => {
        repairs = k;
        const vars = issueRepairVars({ root: P.root, date: P.date, context: i.context, fetchBudget: fetchBudgetLeft(fetchBudget, transcripts), issues });
        const { r, ms } = await call(renderTemplate(readRoutine("REPAIR-ISSUE.md"), vars), { timeoutMs: repairMs, file: issueTranscript(P, k), resume: first.r.sessionId });
        transcripts.push(r.transcript);
        log(agentLine(r, ms, repairMs, k));
        const stop = agentStopCode(r);
        if (stop) throw new RepairStopped(stop);
      },
      // Asked just before a round and used as that round's timeout; none at or past the stage's end, whatever daily.ts's number says.
      repairBudgetMs: () => {
        repairMs = clock.now() >= clock.issueEnd ? 0 : Math.max(0, clock.repairBudgetMs());
        return repairMs;
      },
      log,
      writeValidation: (r) => {
        lastValidation = r;
        writeFile(P.issueValidation, jsonText(r));
      },
    };
    const state: ValidateLoopState = { repairsUsed: 0, maxRepairs: config.run.budgets.issue_repair_rounds };
    let out: IssueOutcome;
    try {
      out = await issueValidateLoop(
        { context: i.context, metrics: i.metrics, config, contentDir: i.contentDir, shown: i.shown }, io, state,
        { validate: deps.validateIssueDraft, citedUrls: deps.issueCitedUrls },
      );
    } catch (e) {
      // A repair round the sandbox, the sign-in or the usage limit stopped: no later repair can fix that, so the stage fails with its code (as the English pass).
      if (e instanceof RepairStopped) return failed(e.code);
      throw e;
    }
    repairs = out.repairs;
    if (!out.ok || out.draft === null) return failed("E_VALIDATION");
    if (out.evidence === null) throw new Error("a draft with no hard error has no evidence");
    if (i.simulateFailure) return failed("E_SIMULATED");
    return {
      ok: true, cause: null, draft: out.draft, evidence: out.evidence, validation: out.result, attempted, repairs, transcripts, agentMs,
      snapshots: snapshotHashes(held), droppedRepair: out.droppedRepair,
    };
  } catch (e) {
    log(ISSUE_LINES.internal(e));
    return failed("E_INTERNAL");
  }
}

// ── The log lines ────────────────────────────────────────────────────────────────────────────────

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * The stage's own log lines (SPEC section 8.2 stage 9a). Each begins "Issue: ", so the daily log tells them from the filing pass's "Attempt N:"
 * lines. They are free text kept here beside the loop, and scripts/lib/run-lines.ts reads none of them: `parseRunLine()` returns null for a line
 * that begins "Issue: " (the start, the skip, the failure and the publish lines of the stage are daily.ts's).
 */
export const ISSUE_LINES = {
  /** "Issue: agent exited 0 · 14 turns · fetches 2/15 · 187 s." A repair call reads "Issue: repair 1: agent ...". */
  agent(o: { repair: number | null; exitCode: number | null; timedOutMin: number | null; seconds: number; turns: number; fetches: number; budget: number; isError: boolean }): string {
    const how = o.timedOutMin !== null ? `timed out after ${o.timedOutMin} min` : o.exitCode === null ? "agent was stopped" : `agent exited ${o.exitCode}`;
    const parts = [how, plural(o.turns, "turn"), `fetches ${o.fetches}/${o.budget}`, `${o.seconds} s`];
    if (o.isError) parts.push("reported an error");
    return `Issue: ${o.repair === null ? "" : `repair ${o.repair}: `}${parts.join(" · ")}.`;
  },
  noDraft: "Issue: no draft was written.",
  noTime: "Issue: no time is left for the pass.",
  noSnapshotTime: "Issue: no snapshot round, the stage's time is up.",
  /** "Issue: 2 errors, 1 warning (1 soft gate)." */
  check(errors: number, warnings: number, soft: number): string {
    return `Issue: ${plural(errors, "error")}, ${plural(warnings, "warning")} (${plural(soft, "soft gate")}).`;
  },
  /** "Issue: repair 1 for 2 errors and 1 soft-gate warning (CODE1, CODE2)." Distinct codes in issue order; no brackets when none. */
  repair(k: number, errors: number, soft: number, codes: readonly string[]): string {
    const distinct = [...new Set(codes)];
    return `Issue: repair ${k} for ${plural(errors, "error")} and ${plural(soft, "soft-gate warning")}${distinct.length ? ` (${distinct.join(", ")})` : ""}.`;
  },
  /** One line: the error's name and message, cut at 300 characters. */
  internal(e: unknown): string {
    const text = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).replace(/\s+/g, " ").trim().slice(0, 300);
    return `Issue: stopped by an unexpected error (${text}).`;
  },
} as const;

// ── The loop ─────────────────────────────────────────────────────────────────────────────────────

/** Thrown out of a repair round whose agent call `agentStopCode()` stopped: the stage fails with that code. */
class RepairStopped extends Error {
  constructor(readonly code: AgentStopCode) {
    super(`an issue repair round's agent call was stopped (${code})`);
    this.name = "RepairStopped";
  }
}

function writeFile(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** What the loop reaches through, so a test runs it with no clock and no agent. */
export interface IssueLoopIo {
  /** drafts/D.issue.json. */
  readDraft(): DraftRead;
  /** One snapshot round of `urls` (never an empty list), which keeps what it took for `snapshots()` and `evidence()`. */
  snapshot(urls: readonly string[]): Promise<void>;
  /** Every snapshot this run holds so far. */
  snapshots(): readonly Pick<Snapshot, "url">[];
  /** Built from every transcript of the run and this run's snapshots, with an empty pack. */
  evidence(): Evidence;
  /** logs/D.issue-evidence.json. */
  writeEvidence(ev: Evidence): void;
  /** REPAIR-ISSUE.md with `--resume`, logs/D.issue-1-repair-K.jsonl; `issues` are the errors and then the soft-gate warnings. */
  repair(round: number, issues: readonly ValidationIssue[]): Promise<void>;
  /** The time a repair round may take now; a round starts only when it is above 0. */
  repairBudgetMs(): number;
  log(line: string): void;
  /** logs/D.issue-validation.json. */
  writeValidation(r: ValidationResult): void;
}

/** What the loop is given besides the draft. */
export interface IssueLoopInputs {
  context: IssueContext;
  /** The metrics file for D, or null (the rules that need it are skipped). */
  metrics: MetricsFile | null;
  config: LoadedConfig;
  /** Where `readStoredRecords()` reads, and where an earlier run's issue is looked for. */
  contentDir: string;
  /** The folder as a message names it (default `content`). */
  shown?: string;
}

/** The two functions of lib/validate-issue.ts, as the loop calls them; a test stands in for each. */
export interface IssueLoopDeps {
  validate?: typeof realValidateIssueDraft;
  citedUrls?: typeof realIssueCitedUrls;
}

export interface IssueOutcome {
  /** No hard error left, and the stored records could be read. */
  ok: boolean;
  /** The draft as it parsed: set exactly when `ok`. */
  draft: DraftIssue | null;
  /** The validation of that draft, else the last one. */
  result: ValidationResult;
  /** The evidence the standing check was made with, else the last built; null when no check got as far as the evidence. */
  evidence: Evidence | null;
  /** The last errors and then the last warnings (for needs-review). */
  issues: ValidationIssue[];
  /** The repair rounds run. */
  repairs: number;
  /** True when `draft` is the one an earlier check passed, because a repair broke it and no round put it right (or none could run). */
  droppedRepair: boolean;
  /** The stored records could not be read: nothing was judged, and a repair cannot help. */
  unjudged: boolean;
}

/**
 * The stored records as they stood before an earlier run of the same issue (SPEC section 8.7: a `--force` rerun replaces what that run wrote),
 * which is the world `applyIssue()` starts the rerun from (`rollbackIssue()`): the glossary terms that run's Learn piece first defined are out, so
 * a rerun's new piece is not judged to redefine its own earlier terms. Nothing changes when no issue D is stored, and when a correction names the
 * issue, the piece or a term (`ISSUE_CORRECTED`: publish refuses the replace) the records stay as they are. `stored` is not changed.
 */
export function beforeEarlierIssue(stored: StoredRecords | null, contentDir: string, date: IsoDate): StoredRecords | null {
  if (stored === null || readIssue(contentDir, date) === null) return stored;
  const world: StoredWorld = {
    findings: [], glossary: stored.terms, corrections: stored.corrections, reports: [], briefs: [], archive: null,
    issues: readIssues(contentDir), learn: readLearnPieces(contentDir),
  };
  try {
    return { ...stored, terms: rollbackIssue(world, date).world.glossary };
  } catch (e) {
    if (e instanceof ApplyError) return stored;
    throw e;
  }
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** The source addresses of a draft that did not parse, read defensively: the new Learn piece's `sources[].url`. */
function rawSourceUrls(value: unknown): string[] {
  const learn = isRecord(value) ? value.learn : undefined;
  const made = isRecord(learn) ? learn.new : undefined;
  const sources = isRecord(made) ? made.sources : undefined;
  return Array.isArray(sources) ? sources.flatMap((s) => (isRecord(s) && typeof s.url === "string" ? [s.url] : [])) : [];
}

/** One check: the draft as read and the result, with the draft as it parsed (null when it is not JSON or fails its schema). */
interface Checked {
  result: ValidationResult;
  draft: DraftIssue | null;
  evidence: Evidence | null;
  unjudged: boolean;
}

/**
 * Stage 9a's loop (SPEC section 8.2) for the one attempt: check, a repair, check, and a second repair and check only while `maxRepairs` allows
 * (`issue_repair_rounds` is 2). A check reads the draft, finds the pages the draft cites that the run has no text, type or landing for (the new Learn
 * piece's sources: `issueCitedUrls()`, through `snapshotTargets()`), takes one snapshot round of them, rebuilds the evidence from everything the run has
 * seen, reads the stored records afresh (a repair may name another finding) as they stood before an earlier run of the issue, reads the whole stored
 * world when the day file D is stored (so the validator builds the issue in memory as publish will), and runs `validateIssueDraft()`. A repair round runs while `state.repairsUsed < state.maxRepairs` and `io.repairBudgetMs()` is above 0: round 1 on any hard
 * error or soft-gate warning, round 2 on a hard error that is left (a warning left after round 1 is the agent's honest "cannot clear" and spends no
 * more time: soft gates are recorded and never block publish).
 *
 * A repair that began on a soft-gate warning alone must never cost the publish: the loop keeps the last check that had no hard error and a draft that
 * parsed, and when the rounds end with a hard error that no round cleared, or none could run, that earlier draft stands with its own check and
 * evidence (`droppedRepair`). A draft that is not JSON is one SCHEMA issue at `(file)` and may be repaired like any other. Stored records that
 * cannot be read give one RULE_ERROR at `(stored records)` and end the loop with `ok` false and no repair.
 */
export async function issueValidateLoop(inputs: IssueLoopInputs, io: IssueLoopIo, state: ValidateLoopState, deps: IssueLoopDeps = {}): Promise<IssueOutcome> {
  const validate = deps.validate ?? realValidateIssueDraft;
  const citedUrls = deps.citedUrls ?? realIssueCitedUrls;
  const { context, contentDir, shown } = inputs;
  const file = `drafts/${context.date}.issue.json`;
  let repairs = 0;
  let lastEvidence: Evidence | null = null;
  /** The last check with no hard error and a draft that parsed: what stands when a later repair breaks the draft. */
  let fallback: { draft: DraftIssue; result: ValidationResult; evidence: Evidence } | null = null;

  const record = (r: ValidationResult) => {
    io.writeValidation(r);
    io.log(ISSUE_LINES.check(r.errors.length, r.warnings.length, softGatesOf(r).length));
  };

  const check = async (): Promise<Checked> => {
    const read = io.readDraft();
    if (!read.ok) {
      const result = toResult([error("SCHEMA", "(file)", `${file} ${read.error}.`, `A draft is one UTF-8 JSON file in the shape of ${DRAFT_ISSUE_SCHEMA_PATH}.`)]);
      record(result);
      return { result, draft: null, evidence: null, unjudged: false };
    }
    const value = read.value;
    let stored: StoredRecords | null;
    let world: StoredWorld | null = null;
    try {
      const ids = new Set([...findingIdsIn(value), ...findingIdsIn(context)]);
      stored = beforeEarlierIssue(readStoredRecords(contentDir, { date: context.date, ids }, shown ?? "content"), contentDir, context.date);
      // With the day file D stored, the whole stored world as publish reads it, so that `validateIssueDraft()` builds the issue in memory and judges it as
      // publish will (SPEC section 4.12, "The issue scope"): a text rule that only runs on stored records is then repaired in the loop, not first met at
      // publish. The same condition and reader as `validate.ts --issue` (SPEC section 8.6); an issue D already stored is replaced in memory by that check.
      if (fs.existsSync(path.join(contentDir, "briefs", `${context.date}.json`))) world = readStoredWorld(contentDir, shown ?? "content");
    } catch (e) {
      if (!(e instanceof InputError)) throw e;
      const result = toResult([error("RULE_ERROR", "(stored records)", `The validator could not read its inputs (${e.message.slice(0, 300)}).`,
        "This is a fault in the stored records, not in the draft; repair or remove that file, then rerun (npm run validate:all checks the whole content folder).")]);
      record(result);
      return { result, draft: null, evidence: lastEvidence, unjudged: true };
    }
    const parsed = DraftIssue.safeParse(value);
    const cited = parsed.success ? citedUrls(parsed.data, context, stored) : rawSourceUrls(value);
    let evidence = io.evidence();
    // The cited addresses go through `snapshotTargets()` as a list of sources, so the step is the filing pass's: a page with no text, and a DOI or
    // publisher page the type check lacks input for.
    const targets = snapshotTargets({ sources: cited.map((url) => ({ url })) }, evidence, inputs.config, io.snapshots());
    if (targets.length > 0) {
      await io.snapshot(targets);
      evidence = io.evidence();
    }
    io.writeEvidence(evidence);
    lastEvidence = evidence;
    const v = validate(value, { context, evidence, metrics: inputs.metrics, stored, config: inputs.config, fileDate: context.date, world });
    const result: ValidationResult = { ok: v.ok, errors: v.errors, warnings: v.warnings, issues: v.issues };
    record(result);
    if (v.draft !== null && result.errors.length === 0) fallback = { draft: v.draft, result, evidence };
    return { result, draft: v.draft, evidence, unjudged: false };
  };

  const canRepair = () => state.repairsUsed < state.maxRepairs && io.repairBudgetMs() > 0;

  const repair = async (r: ValidationResult) => {
    const soft = softGatesOf(r);
    const issues = [...r.errors, ...soft];
    repairs++;
    state.repairsUsed++;
    io.log(ISSUE_LINES.repair(repairs, r.errors.length, soft.length, issues.map((x) => x.code)));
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
  let evidence = v.evidence;
  let ok = !v.unjudged && result.errors.length === 0 && draft !== null;
  // A repair broke the draft (a hard error no round cleared or none could run, or stored records the check after it could not read): the earlier
  // draft stands, as its own check judged it. A first check with a hard error has no fallback. The caller logs the drop.
  const droppedRepair = !ok && fallback !== null;
  if (droppedRepair) {
    const f = fallback!;
    result = f.result;
    draft = f.draft;
    evidence = f.evidence;
    ok = true;
    record(result);
    io.writeEvidence(evidence);
  }
  return {
    ok, draft: ok ? draft : null, result, evidence: evidence ?? lastEvidence, issues: [...result.errors, ...result.warnings], repairs, droppedRepair, unjudged: v.unjudged,
  };
}
