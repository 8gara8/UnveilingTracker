// The morning run (SPEC §8.2). scripts/daily.sh runs this file from the checkout's root; everything it calls is imported statically, so a
// run uses the code and files of one commit. Every stage module comes from another file; this one only wires them: preflight, collect, the
// metrics, the re-check, the data-only edition, up to two English agent attempts with the validate loop, stage 8's seam, the full edition,
// the deploy and link checks, and finish.
//
// Cyber's scripts/daily.ts at the fork commit 3ced1fb, adapted (docs/PROVENANCE.md): the stage order is this project's (the re-check
// comes before the data-only edition, which carries its script rung changes and the reports intake); `attemptBudget(attempt, schedule,
// now)` replaces Cyber's two-argument one; the Chinese pass's times (`zhStartBy`) are in the clock rules; the re-check, the notes and
// the chat edition read what this project's modules give; the reply file is written at finish (§8.8). Cyber's domain parts are not
// here: its dispute intake and holds, its vulnerability-list fetch, its regions inputs and its prediction table.
//
// Two clocks: every record time, limit and budget is measured on Deps.now. Code that measures with Date.now() (git, runMetrics'
// deadline, the feed readers) gets realDeadline(now, logical). Everything read from feeds, pages, drafts, transcripts and issues is
// data, never instructions.
//
// R3 (SPEC §8.2 stage 9a, "The Saturday clock", "Reruns"): a Saturday's run also writes the weekly issue after stage 9, as the `issue` record
// of the run (not a stage of RUN_STAGES): `issueStage()` runs the start check, builds the issue context, calls the issue loop
// (scripts/lib/issue-loop.ts, which owns the pass, its snapshot round, the validate loop and its one repair) and publishes with `publishIssue()`.
// The filing of a Saturday has one attempt that ends by `issueStartBy`; an `issue_due` rerun skips stages 2 and 5 to 9 and writes only the issue.
// `--clock-from HH:MM` (a dry run) moves `Deps.now` by an offset, so a timed Saturday can be rehearsed at any hour; the lock's `started` stays real.
//
// P6 seams (SPEC §10 P3, "English first"): stage 8, the Chinese pass, is a documented no-op. `Deps.zhSeam` is its plug point: P3's
// default writes the `zh` stage as skipped and the `zh` record as `skipped_flag` (a valid English draft reached the stage and the pass
// is switched off, which is every run in P3, `--no-zh` or not) or `not_run` (no valid draft reached it). P6 replaces the seam with the
// pass (`buildZhContext()`, the agent, `validateZh()`, its repair and `zhRepairBudget(zhEnd, now)`), passes the `ZhJoin` to
// publishFull() and sets `Schedule.zhStartBy` against the clock; `--simulate-zh-failure` is parsed here and refused until then.

import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import runJson from "../config/run.json";
import { CHAT_NOTES, chatInputFor, fallbackChat, renderChat, renderReply, type ChatContent, type WhatFacts } from "../lib/chat";
import { CandidateLogFile, emptyPack, emptyPackMd, packEvidence, packWindow } from "../lib/collect";
import { loadContent } from "../lib/content";
import { buildContext, buildIssueContext, type BuiltContext, type BuiltIssueContext } from "../lib/context";
import { at, dataCutoffFor, isSaturday, isValidDate, lastSunday, taipeiTime, taipeiTimestamp, taipeiToday } from "../lib/dates";
import { jsonText } from "../lib/json";
import { metricsFor, readBrief, readStatus, type MetricsForResult } from "../lib/run-inputs";
import type { LoadedConfig } from "../lib/config";
import { RunFile } from "../lib/schema/config";
import type { Evidence } from "../lib/schema/misc";
import type { Brief } from "../lib/schema/brief";
import type { DraftDay } from "../lib/schema/draft";
import type { AgentContext } from "../lib/schema/context";
import { Pack } from "../lib/schema/pack";
import type { IssueRecord, RunRecord, ZhRecord } from "../lib/schema/status";
import type { RunOutcome, RunStage, RunTrigger } from "../lib/schema/status";
import { siteUrl } from "../lib/site";
import { readIssue } from "../lib/stored-records";
import { normalizeUrl } from "../lib/urls";
import { readContextInput, readIssueContextInput } from "./build-context";
import { collect, CollectTimeout } from "./collect";
import { agentConfig, agentStopCode, DEFAULT_CLAUDE_BIN, fetchBudgetLeft, promptVars, renderTemplate, repairVars, runAgent, type AgentRun } from "./lib/agent";
import { hhmm, MIN, P3_LIMITS, realDeadline, type Clock } from "./lib/clock";
import { deployShortfall, deployWaitMs, waitForEdition } from "./lib/deploy";
import { buildEvidence } from "./lib/evidence";
import type { FeedIndexFile } from "./lib/feed-cache";
import { runIssueStage, type IssueStageResult } from "./lib/issue-loop";
import { readToken as keychainToken } from "./lib/keychain";
import { releaseLock } from "./lib/lock";
import { RunLog } from "./lib/log";
import { readOpenAlexKey } from "./lib/openalex";
import { agentTranscript, runPaths } from "./lib/paths";
import { pruneCache, pruneRunFiles, KEEP_DAYS } from "./lib/prune";
import { killChildren } from "./lib/run";
import { LINES } from "./lib/run-lines";
import { snapshotHashes, snapshotUrls, type Snapshot } from "./lib/snapshot";
import {
  addNote, budgetsFrom, candidateCounts, closeRecord, exitCodeFor, feedRecords, issueNotRun, newRunRecord, NOTES, outcomeFor, priorStatus, runErrorCode,
  runIdFor, runsJsonlLine, setStage, zhNotRun,
} from "./lib/status";
import type { Transcript } from "./lib/transcript";
import { readDraftFile, repairBudget as loopRepairBudget, validateLoop, type ValidateLoopIo, type ValidateLoopState } from "./lib/validate-loop";
import { unremovedSeeds } from "./ledger-seed";
import { runMetrics } from "./metrics";
import {
  checkCliAndToken, checkNetwork, checkPlatform, clockRule, depsChanged, idempotency, loadRunConfig, prepareGit, PreflightFail, scheduleFor,
  takeRunLock, windowWait, type ClockState, type IdempotencyState, type Schedule,
} from "./preflight";
import {
  PublishError, dryRunOverlap, publishDataOnly, publishFull, publishIssue, publishStatus, failedFeedNames, realSleep, type PublishOptions, type Sleep, type StatusEvent,
} from "./publish";
import {
  applyLinkResults, checkLinks, forgetProposed, intakeReports, readRecheckLog, recheckFindings, recheckRecord, safetyFlags, writeRecheckLog, type IntakeResult,
  type LinkResult, type LinksOutcome, type RungWatchResult,
} from "./recheck";
import type { FlaggedRecord } from "../lib/schema/misc";
import type { ScriptInput } from "../lib/apply";
import { newestEdition } from "./chat";

// ── Exports ──────────────────────────────────────────────────────────────────────────────────────────

/** config/run.json beside this script, read once at import (§8.2). */
export const CONFIG: RunFile = RunFile.parse(runJson);

/** The fixed limits tests pin (§8.2 TIMEOUTS); the deploy wait is computed per call (`deployWaitMs()`). */
export const TIMEOUTS = P3_LIMITS;

/**
 * What attempt 1's formula keeps free before `zhStartBy` besides its repair rounds: the first check's snapshot round (3 minutes) and a minute
 * to spare (§8.2 "English agent time"). §10 P3's Verify item may raise it to 5 minutes.
 */
export const FIRST_ATTEMPT_SPARE_MS = 4 * MIN;

/**
 * One attempt's agent time (§8.2 "Clock rules"). Attempt 1: `min(agent_minutes, zhStartBy − now − repair_rounds × 6 min − 4 min)`, so that
 * its repair rounds and the first check's snapshot round end before `zhStartBy`; when that is under 10 minutes (`agentMinMs`, a draft
 * starting after 03:39) attempt 1 gets attempt 2's budget instead. Attempt 2: `min(agent_minutes, hardStop − now − zh_reserve_minutes − 10
 * min)`. The caller does not start an attempt whose budget is under `P3_LIMITS.agentMinMs`.
 *
 * With `saturday` true (an `issueRun()`, §8.2 "The Saturday clock") the filing has one attempt and `issueStartBy` stands in `zhStartBy`'s
 * place: attempt 1 is `filingBudget()`, which is 0, never attempt 2's budget, when it is under 10 minutes, and there is no attempt 2 (0).
 */
export function attemptBudget(attempt: number, s: Pick<Schedule, "hardStop" | "zhStartBy">, now: number): number;
export function attemptBudget(attempt: number, s: Pick<Schedule, "hardStop" | "zhStartBy" | "issueStartBy">, now: number, saturday: boolean): number;
export function attemptBudget(attempt: number, s: Pick<Schedule, "hardStop" | "zhStartBy"> & Partial<Pick<Schedule, "issueStartBy">>, now: number, saturday = false): number {
  const b = CONFIG.budgets;
  if (saturday) {
    if (attempt !== 1) return 0;
    if (s.issueStartBy === undefined) throw new Error("attemptBudget: a Saturday's filing needs the schedule's issueStartBy");
    return filingBudget({ issueStartBy: s.issueStartBy }, now, b.repair_rounds);
  }
  const last = Math.min(b.agent_minutes * MIN, s.hardStop - now - b.zh_reserve_minutes * MIN - P3_LIMITS.agentReserveMs);
  if (attempt !== 1) return last;
  const first = Math.min(b.agent_minutes * MIN, s.zhStartBy - now - b.repair_rounds * P3_LIMITS.repairMaxMs - FIRST_ATTEMPT_SPARE_MS);
  return first >= P3_LIMITS.agentMinMs ? first : last;
}

/** One repair round's time (Cyber's `repairBudget`, against `hardStop`): stop−20 min gives 6, stop−7 gives 3 and stop−5 gives 0 minutes. */
export function repairBudget(hardStop: number, now: number): number {
  return loopRepairBudget(hardStop, now, CONFIG.budgets.publish_reserve_minutes);
}

// ── The Saturday clock (SPEC §8.2 "The Saturday clock"): pure helpers, so the numbers are pinned before any wiring ─────────────────────────

/**
 * What a Saturday's filing repair keeps free before `issueStartBy`, beside the repair itself: one minute, so the day file is published by
 * the start time of the issue stage (§8.2 "The Saturday clock", "Filing time").
 */
export const FILING_REPAIR_RESERVE_MS = 1 * MIN;

/**
 * Whether D's run writes the weekly issue: a Saturday (`lib/dates.ts` `isSaturday()`) that neither `--no-issue` nor `--data-only` switches
 * off. The Saturday rules of the filing (one attempt, `issueStartBy` for its limit) apply only to such a run, never to a weekday, a
 * `--force` rerun of a weekday, an `issue_due` rerun (which skips the filing) or a run with either flag (§8.2).
 */
export const issueRun = (a: { noIssue?: boolean; dataOnly?: boolean }, date: string): boolean => isSaturday(date) && !a.noIssue && !a.dataOnly;

/**
 * A Saturday's filing agent time: `min(agent_minutes, issueStartBy − now − repairRounds × 6 min − 4 min)`, today's attempt 1 formula with
 * `issueStartBy` in `zhStartBy`'s place (`repairRounds` is `budgets.repair_rounds`): 19 minutes from 03:25, 10 from 03:34. Under 10 minutes
 * (`agentMinMs`, a draft starting after 03:34) it is 0: no filing starts, with `E_TIMEOUT` as on a weekday, and there is no fallback to attempt
 * 2's budget, so the issue stage goes first (§8.2 "Filing time").
 */
export function filingBudget(sch: Pick<Schedule, "issueStartBy">, now: number, repairRounds: number): number {
  const first = Math.min(CONFIG.budgets.agent_minutes * MIN, sch.issueStartBy - now - repairRounds * P3_LIMITS.repairMaxMs - FIRST_ATTEMPT_SPARE_MS);
  return first >= P3_LIMITS.agentMinMs ? first : 0;
}

/**
 * One repair round of a Saturday's filing: `issueStartBy − now − 1 min` at most 6 minutes, and 0 under 2 minutes, so a repair that cannot end a
 * minute before `issueStartBy` is not started: 6 minutes at 03:53, 2 at 03:57, 0 at 03:58 (§8.2 "Filing time"). `repairBudget()` measures
 * against `hardStop` and the publish reserve, which would give the third repair of the worst case 3 minutes, not 6.
 */
export function filingRepairBudget(issueStartBy: number, now: number): number {
  const left = issueStartBy - now - FILING_REPAIR_RESERVE_MS;
  return left < P3_LIMITS.repairFloorMs ? 0 : Math.min(P3_LIMITS.repairMaxMs, left);
}

/**
 * The issue stage's whole time, set when it starts: `min(issue_minutes, hardStop − now − publish_reserve_minutes − 2 min)`, its snapshot
 * round and repair included; the stage ends by `issueEnd`, its start plus this (§8.2 "Issue pass time"): 25 minutes from 03:31, 19 from 04:00,
 * 0 from 04:19. A result of 0 or less is no time at all (`issueFits()`).
 */
export function issuePassMs(hardStop: number, now: number, publishReserveMinutes: number): number {
  return Math.min(CONFIG.budgets.issue_minutes * MIN, hardStop - now - publishReserveMinutes * MIN - P3_LIMITS.issuePassSlackMs);
}

/**
 * The first issue call's timeout: `issuePass − 9 min`, which keeps a 3-minute snapshot round and a 6-minute repair inside `issueEnd`
 * (`P3_LIMITS.issueTailMs`): 16 minutes from 03:31, 10 from 04:00. Not above 0 for a pass of 9 minutes or less.
 */
export const issueFirstCallMs = (issuePass: number): number => issuePass - P3_LIMITS.issueTailMs;

/** Whether the issue stage can start with `issuePass`: its first call has time (`issueFirstCallMs() > 0`). Never false for a start by `issueStartBy` on the shipped config (the pass is then 19 minutes or more). */
export const issueFits = (issuePass: number): boolean => issueFirstCallMs(issuePass) > 0;

/**
 * One issue repair round: `min(6 min, issueEnd − now)`, and 0 under 2 minutes, so the first draft's verdict stands when no round fits
 * (§8.2 "Issue repair"). Asked just before the round, never cached.
 */
export function issueRepairBudget(issueEnd: number, now: number): number {
  const left = issueEnd - now;
  return left < P3_LIMITS.issueRepairFloorMs ? 0 : Math.min(P3_LIMITS.issueRepairMaxMs, left);
}

/** The deadline of an issue snapshot round that starts now: `min(now + 3 min, issueEnd − 1 min)`, which may already be past (§8.2 stage 9a step 4). */
export const issueSnapshotDeadline = (issueEnd: number, now: number): number =>
  Math.min(now + P3_LIMITS.issueSnapshotRoundMs, issueEnd - P3_LIMITS.issueSnapshotReserveMs);

/** What stage 9a's start check decides (§8.2 stage 9a step 1). */
export type IssueStart =
  | { run: false; outcome: null; note: null }
  | { run: false; outcome: "skipped_flag" | "not_run" | "skipped_late"; note: string }
  | { run: true; outcome: null; note: null; issuePass: number };

/**
 * Stage 9a's start check, in the spec's order: not a Saturday gives no record (`outcome` null: the run's `issue` stays null, never `not_run`);
 * `--no-issue` or `--data-only` is `skipped_flag`; no day file D in the tree after stage 9 is `not_run`; `now > issueStartBy` is
 * `skipped_late` (04:00:00 itself starts, 04:00:00.001 does not); a pass with no time for its first call is `skipped_late` too. Else the stage
 * runs with `issuePass = issuePassMs(hardStop, now, publish_reserve_minutes)`. The notes are `NOTES`' templates.
 */
export function issueStartCheck(o: {
  date: string; noIssue: boolean; dataOnly: boolean; dayFile: boolean; now: number; issueStartBy: number; hardStop: number;
}): IssueStart {
  if (!isSaturday(o.date)) return { run: false, outcome: null, note: null };
  if (o.noIssue || o.dataOnly) return { run: false, outcome: "skipped_flag", note: NOTES.issueFlag };
  if (!o.dayFile) return { run: false, outcome: "not_run", note: NOTES.issueNoDay };
  if (o.now > o.issueStartBy) return { run: false, outcome: "skipped_late", note: NOTES.issueTooLate };
  const issuePass = issuePassMs(o.hardStop, o.now, CONFIG.budgets.publish_reserve_minutes);
  if (!issueFits(issuePass)) return { run: false, outcome: "skipped_late", note: NOTES.issueTooLate };
  return { run: true, outcome: null, note: null, issuePass };
}

export { NEXT_STEP } from "../lib/chat";

/** What stage 8 gives back (P6's pass will widen it): the `zh` stage's status and the `zh` record. */
export interface ZhSeamResult {
  status: "skipped";
  zh: ZhRecord;
}

/** The facts stage 8 is given: whether a valid English draft reached it, and the switches. */
export interface ZhSeamInput {
  date: string;
  /** `--no-zh`. */
  noZh: boolean;
  /** A valid English draft reached the stage; false: no pass could run. */
  validDraft: boolean;
  zhStartBy: number;
  hardStop: number;
  now: number;
}

/** P3's stage 8: no Chinese pass exists, so the edition is English-only (see the header). */
export const zhSeamP3 = async (i: ZhSeamInput): Promise<ZhSeamResult> => ({ status: "skipped", zh: zhNotRun(i.validDraft ? "skipped_flag" : "not_run") });

/**
 * The OpenAlex key stage 3 reads once and passes to `runMetrics()` and, at stage 4, to the rung watch's rerun read (a library call never reads the
 * keychain itself, §5.1): `read` when a reader is given (the tests' seam), else none in a fixture run (`UT_FIXTURE_FEEDS` set, as collect decides
 * the same for its DOI lookup) and the keychain's `readOpenAlexKey()` otherwise. The key goes to those two clients and no further: it is never
 * logged or recorded.
 */
export function metricsKey(env: NodeJS.ProcessEnv, read?: () => string | null): string | null {
  if (read) return read();
  return env.UT_FIXTURE_FEEDS ? null : readOpenAlexKey();
}

export interface Deps {
  now?: () => number;
  /** The network probe, the report intake and the deploy check (never feeds). */
  fetchImpl?: typeof fetch;
  readToken?: () => Promise<string | null>;
  /** An origin URL that counts as repos.repo. */
  repo?: string;
  /** Replaces the child process of a restart (tests). */
  restart?: (argv: string[]) => Promise<number>;
  /** Default process.arch. */
  arch?: string;
  /** Publish's push retry waits (2, 4 and 8 s) and the wait for the news window's end; default a real timer, tests pass an instant one. */
  sleep?: Sleep;
  /** Stage 8, the Chinese pass (a P6 seam); default `zhSeamP3`. */
  zhSeam?: (i: ZhSeamInput) => Promise<ZhSeamResult>;
  /**
   * The OpenAlex key stage 3 gives the metrics (§5.1; the keychain's `unveiling-openalex-key`). Default: none in a fixture run
   * (`UT_FIXTURE_FEEDS` set, as collect decides) and `readOpenAlexKey()` otherwise. A reader passed here replaces that choice, a fixture run included.
   */
  readOpenAlexKey?: () => string | null;
}

/** The watchdog's error class: its name is all fallbackChat() shows. */
export class WatchdogTimeout extends Error {
  constructor() {
    super("the run passed its watchdog time");
    this.name = "WatchdogTimeout";
  }
}

// ── Arguments ────────────────────────────────────────────────────────────────────────────────────────

const USAGE =
  "Usage: tsx scripts/daily.ts [--date YYYY-MM-DD] [--trigger schedule|manual] [--dry-run] [--force] [--no-deadline] [--data-only] [--no-zh] [--no-issue] [--simulate-failure] [--simulate-issue-failure] [--simulate-zh-failure] [--clock-from HH:MM]";

interface Args {
  date: string | null;
  trigger: "schedule" | "manual" | null;
  dryRun: boolean;
  force: boolean;
  noDeadline: boolean;
  dataOnly: boolean;
  noZh: boolean;
  /** `--no-issue`: a Saturday's stage 9a is `skipped_flag` (SPEC §8.2 "Flags"). */
  noIssue: boolean;
  simulateFailure: boolean;
  /** `--simulate-issue-failure` (a dry run only): stage 9a runs, then fails with `E_ISSUE` even when the draft is valid. */
  simulateIssueFailure: boolean;
  simulateZhFailure: boolean;
  /** `--clock-from HH:MM` (a dry run only): the run's clock rules are computed as if it started at HH:MM on D. */
  clockFrom: string | null;
}

/** `--clock-from`'s value: HH:MM on a 24-hour clock, as `schedule.*` times are written. */
const CLOCK_FROM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Throws on an unknown flag, a flag without its value, a positional or a --trigger other than schedule or manual. */
function parseCli(argv: string[]): Args {
  const { values } = parseArgs({
    args: argv,
    strict: true,
    allowPositionals: false,
    options: {
      date: { type: "string" },
      trigger: { type: "string" },
      "dry-run": { type: "boolean" },
      force: { type: "boolean" },
      "no-deadline": { type: "boolean" },
      "data-only": { type: "boolean" },
      "no-zh": { type: "boolean" },
      "no-issue": { type: "boolean" },
      "simulate-failure": { type: "boolean" },
      "simulate-issue-failure": { type: "boolean" },
      "simulate-zh-failure": { type: "boolean" },
      "clock-from": { type: "string" },
    },
  });
  const trigger = values.trigger ?? null;
  if (trigger !== null && trigger !== "schedule" && trigger !== "manual") throw new Error(`--trigger takes schedule or manual, not ${trigger}.`);
  const clockFrom = values["clock-from"] ?? null;
  if (clockFrom !== null && !CLOCK_FROM_RE.test(clockFrom)) throw new Error("--clock-from needs a time like 03:22.");
  return {
    date: values.date ?? null,
    trigger,
    dryRun: values["dry-run"] === true,
    force: values.force === true,
    noDeadline: values["no-deadline"] === true,
    dataOnly: values["data-only"] === true,
    noZh: values["no-zh"] === true,
    noIssue: values["no-issue"] === true,
    simulateFailure: values["simulate-failure"] === true,
    simulateIssueFailure: values["simulate-issue-failure"] === true,
    simulateZhFailure: values["simulate-zh-failure"] === true,
    clockFrom,
  };
}

// ── Small helpers ────────────────────────────────────────────────────────────────────────────────────

/** The restarted copies this process is waiting for (at most one): a stop signal reaches them through installEntryGuards(). */
const restartChildren = new Set<Pick<ChildProcess, "kill">>();

/**
 * Re-executes this file once with the same argv and UT_REEXEC=1 (§8.2, the one-commit rule and the restart after a code sync); resolves with its exit code. The
 * restarted copy runs the whole morning, so it is remembered while it runs: a SIGTERM to this process is passed on to it. `bin` and `script`
 * are the tsx binary and this file's path (the tests start another program).
 */
export function spawnSelf(argv: string[], bin: string = path.join(process.cwd(), "node_modules", ".bin", "tsx"), script = "scripts/daily.ts"): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(bin, [script, ...argv], { cwd: process.cwd(), stdio: "inherit", env: { ...process.env, UT_REEXEC: "1" } });
    restartChildren.add(child);
    child.on("error", () => {
      restartChildren.delete(child);
      resolve(1);
    });
    child.on("exit", (code) => {
      restartChildren.delete(child);
      resolve(code ?? 1);
    });
  });
}

/** What stands where the sign-in token was in one of the agent's own files. */
export const TOKEN_REMOVED = "[token removed]";

/**
 * The agent's own files of one call, its transcript and its stderr (scripts/lib/agent.ts writes both raw), keep nothing of the sign-in token the run
 * gave it: a model that echoed its environment, or an error that quotes it, leaves TOKEN_REMOVED there, so no file under logs/ (and no copy in
 * needs-review/) holds the token (§8.2, where the token goes to the agent's environment only; §0.4 row 402). A token shorter than 8 characters is not one, and a missing file is nothing to clean.
 */
export function scrubToken(transcriptFile: string, token: string | null): void {
  if (token === null || token.length < 8) return;
  for (const f of [transcriptFile, `${transcriptFile}.stderr`]) {
    try {
      const text = fs.readFileSync(f, "utf8");
      if (text.includes(token)) fs.writeFileSync(f, text.split(token).join(TOKEN_REMOVED));
    } catch {
      // no such file
    }
  }
}

const errorText = (e: unknown) => (e instanceof Error ? (e.stack ?? `${e.name}: ${e.message}`) : String(e));

function writeFile(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function readJsonFile<T>(file: string, schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } }): T | null {
  try {
    const r = schema.safeParse(JSON.parse(fs.readFileSync(file, "utf8")));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** The content folder as the chat edition reads it; a folder `loadContent()` cannot read (a config that does not load) is an empty one. */
function chatContentOf(dir: string, root: string, log: (line: string) => void): ChatContent {
  try {
    return loadContent(dir, { fresh: true, log: () => {} });
  } catch (e) {
    log(errorText(e));
    return { briefs: [], findings: [], corrections: [], reports: [], terms: [], hiddenTerms: [], issues: [], learn: [] };
  }
}

const emptyCandidates = (date: string): CandidateLogFile => ({
  schema_version: 1, date, ranked: 0, kept: [], merged: [], cut: [], dropped: [], no_field: [], feeds: [], log: [],
});

const RETRYABLE: ReadonlySet<string> = new Set(["E_AGENT", "E_TIMEOUT", "E_VALIDATION"]);

/**
 * Thrown out of a repair round (validateLoop's io.repair) whose agent call `agentStopCode()` stopped: its init broke the sandbox, or it was
 * signed out or hit the usage limit. No later repair can fix that, so §8.2 stage 6's checks hold for repairs too: the validate loop stops
 * there and the run fails with the same code as the first call would, with no retry.
 */
class RepairStopped extends Error {
  constructor(readonly code: "E_SANDBOX" | "E_AUTH" | "E_LIMIT") {
    super(`a repair round's agent call was stopped (${code})`);
    this.name = "RepairStopped";
  }
}

type Issue = { code: string; path: string; severity?: "error" | "warning"; message?: string };

interface RunState {
  /** This run's records, oldest first; the last is the current one. */
  records: RunRecord[];
  code: string | null;
  /** A failure at preflight steps 1 to 5 (no record). */
  noRecordCode: string | null;
  skipped: boolean;
  /** This run published or resumed the data-only edition. */
  dataOnly: boolean;
  /** This run published the data-only edition (a resume does not count). */
  dataOnlyPublished: boolean;
  full: "full" | "partial" | null;
  /** A brief: commit this run pushed. */
  pushedBrief: boolean;
  /** An `issue: D` commit this run pushed (never in a dry run). */
  pushedIssue: boolean;
  issues: Issue[] | null;
  /** Chat-only notes (CHAT_NOTES.statusNotSaved). */
  notes: string[];
  linkResults: LinkResult[] | null;
  restartCode?: number;
  /** A dry run's first publish call makes the copy. */
  freshCopy: boolean;
  attempts: number;
  repairs: number;
  mf: MetricsForResult | null;
}

/**
 * The evidence of the run (§4.12; the transcripts' part is P3's): the pack's and the snapshots' (`buildEvidence()`, the snapshots' final URLs in
 * `resolved`), then every URL the agent's transcripts show: one it fetched or searched is a URL of the run, "search" until it is a fetch that
 * answered, "fetched". Exported for tests/pipeline-draft.test.ts, which builds the inputs the real stages build.
 */
export function runEvidence(i: {
  pack: Pack; merged: CandidateLogFile["merged"]; snapshots: readonly Snapshot[]; resolved: Readonly<Record<string, string>>; transcripts: readonly Transcript[];
}): Evidence {
  const ev = buildEvidence({ snapshots: i.snapshots, pack: packEvidence(i.pack, i.merged), resolved: i.resolved });
  const urls = [...ev.urls];
  const seen = new Set(urls);
  const fetched = new Set(ev.fetched);
  const seenAs = { ...ev.seen_as };
  const add = (raw: string): string | null => {
    if (typeof raw !== "string" || raw.trim() === "") return null;
    const u = normalizeUrl(raw);
    if (!seen.has(u)) {
      seen.add(u);
      urls.push(u);
      seenAs[u] = "search";
    }
    return u;
  };
  for (const t of i.transcripts) {
    for (const u of t.fetched) add(u);
    for (const u of t.resultUrls) add(u);
    for (const list of Object.values(t.urlsByTool)) for (const u of list) add(u);
    for (const u of t.fetchedOk) {
      const n = add(u);
      if (n !== null) {
        fetched.add(n);
        if (seenAs[n] === "search") seenAs[n] = "fetched";
      }
    }
  }
  return { ...ev, urls, fetched: [...fetched], seen_as: seenAs };
}

// ── main ─────────────────────────────────────────────────────────────────────────────────────────────

export async function main(argv: string[] = process.argv.slice(2), deps: Deps = {}): Promise<number> {
  // The real clock: the lock's `started` and the pruning of old files read it, whatever `--clock-from` makes of `now`.
  const real: Clock = deps.now ?? Date.now;
  const realStart = real();
  const root = process.cwd();
  const env = process.env;

  let a: Args;
  try {
    a = parseCli(argv);
  } catch (e) {
    console.error(`${e instanceof Error ? e.message : String(e)}\n${USAGE}`);
    return 2;
  }
  const realToday = taipeiToday(new Date(realStart));
  const D = a.date ?? realToday;
  if (!isValidDate(D)) {
    console.error(`Invalid --date ${D}`);
    return 2;
  }
  if (a.simulateZhFailure) {
    console.error(a.dryRun
      ? "--simulate-zh-failure belongs to the Chinese pass, which P6 builds; this build runs English editions only."
      : "--simulate-zh-failure needs --dry-run.");
    return 2;
  }
  if (a.simulateIssueFailure && !a.dryRun) {
    console.error("--simulate-issue-failure needs --dry-run.");
    return 2;
  }
  // The stage runs on a Saturday only (§8.2 stage 9a): on any other date the flag would run a plain day and never reach the failure it asks for.
  if (a.simulateIssueFailure && !isSaturday(D)) {
    console.error(`--simulate-issue-failure needs a Saturday date; ${D} is not one.`);
    return 2;
  }
  if (a.clockFrom !== null && !a.dryRun) {
    console.error("--clock-from needs --dry-run.");
    return 2;
  }
  // `--clock-from HH:MM` (a dry run, so never beside the real morning): `Deps.now` runs from HH:MM on D, by an offset computed once here, before
  // anything reads the clock. Every record time, limit and budget then reads the moved clock; only the lock and the pruning stay on the real one.
  const clockOffset = a.clockFrom !== null ? at(D, a.clockFrom) - realStart : 0;
  const now: Clock = clockOffset === 0 ? real : () => real() + clockOffset;
  const start = realStart + clockOffset;
  const today = taipeiToday(new Date(start));
  if (D !== today && !a.dryRun) {
    console.error("Publishing a date other than today needs --dry-run; past editions are never published.");
    return 2;
  }
  if (env.UT_FIXTURE_FEEDS && !a.dryRun && env.NODE_ENV !== "test") {
    console.error("UT_FIXTURE_FEEDS needs --dry-run.");
    return 2;
  }
  // A real run reads and writes content/ only (SPEC §9.7): a UT_CONTENT_DIR left in the shell by a dry run's procedure would otherwise make it
  // read its stored records from that tree. An empty value is unset, as contentDir() reads it. Before the lock, so nothing is written.
  if (env.UT_CONTENT_DIR && !a.dryRun) {
    console.error(`UT_CONTENT_DIR is set (${env.UT_CONTENT_DIR}). A real run reads and writes content/ only: unset it, or add --dry-run.`);
    return 2;
  }
  const dryRun = a.dryRun;
  const noDeadline = a.noDeadline || (dryRun && D !== today);
  const trigger: RunTrigger = dryRun ? "dry_run" : (a.trigger ?? "manual");
  const cliTrigger = a.trigger ?? "manual";
  const fetchImpl = deps.fetchImpl ?? fetch;
  const zhSeam = deps.zhSeam ?? zhSeamP3;

  const P = runPaths(root, D);
  // A dry run copies the content folder into `logs/dry-run/D` (§8.7); a `UT_CONTENT_DIR` that is that folder, or holds it or sits in it, would make the copy overlap
  // its source. Publish refuses that at its first call (the start record), and the run would end `E_PUSH`, a code that blames GitHub: say it plainly, before the log, the lock and any stage.
  if (dryRun && dryRunOverlap(P.content, P.dryRunCopy)) {
    console.error(`A dry run copies the content folder into ${P.dryRunCopy}, and the content folder (${P.content}) is that folder or one that holds it or sits inside it. Copy the tree elsewhere first (for example cp -R ${P.dryRunCopy} logs/dry-run/tree-due) and point UT_CONTENT_DIR at the copy, or unset it.`);
    return 2;
  }
  // The run's log is the first file it opens. A `logs/` that is a file, or cannot be written, leaves nowhere to put a record, a summary or a
  // runs.jsonl line: one plain line on stderr and exit 1 (§8.2 step 2), never a stack trace.
  let log: RunLog;
  try {
    fs.mkdirSync(path.dirname(P.dailyLog), { recursive: true });
    fs.accessSync(path.dirname(P.dailyLog), fs.constants.W_OK);
    log = new RunLog(P.dailyLog, true, now);
  } catch (e) {
    console.error(`The run cannot write its log: logs/ is not a usable folder (${(e as NodeJS.ErrnoException).code ?? "error"}). Nothing was run; make logs/ a folder this user can write to.`);
    return 1;
  }
  const line = (l: string) => log.line(l);
  /** The folder this run's editions land in: the dry-run copy, else content/. */
  const outDir = () => (dryRun ? P.dryRunCopy : P.content);

  const state: RunState = {
    records: [], code: null, noRecordCode: null, skipped: false, dataOnly: false, dataOnlyPublished: false, full: null,
    pushedBrief: false, pushedIssue: false, issues: null, notes: [], linkResults: null, freshCopy: dryRun, attempts: 0, repairs: 0, mf: null,
  };
  const cur = (): RunRecord => {
    const r = state.records.at(-1);
    if (!r) throw new Error("daily: no run record yet");
    return r;
  };
  const setCur = (r: RunRecord) => {
    state.records[state.records.length - 1] = r;
  };

  /** The run's config, set at preflight step 3 (null before it: the no-record failures and the reply they write read none). */
  let config: LoadedConfig | null = null;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  const clearWatchdog = () => {
    if (watchdog) clearTimeout(watchdog);
    watchdog = null;
  };

  /** §8.8: when D has a committed brief and the run is not a dry run, logs/D.reply.md from the brief as committed; an older copy goes first, so a render error leaves none. */
  const writeReply = () => {
    if (dryRun) return;
    try {
      fs.rmSync(P.reply, { force: true });
      const brief = readBrief(P.content, D);
      if (brief === null) return;
      writeFile(P.reply, renderReply(brief, chatContentOf(P.content, root, line), siteUrl(), { checkers: config?.checkers.checkers }));
    } catch (e) {
      line(errorText(e));
    }
  };

  /**
   * The no-record failure (preflight steps 1 to 5): the failed chat format, a runs.jsonl line, exit 1. A dry run keeps its own forms
   * (§8.2, §8.8): the dry-run failed format, outcome dry_run with the code, exit 0.
   */
  const finishNoRecord = (code: string): number => {
    const outcome: RunOutcome = dryRun ? "dry_run" : "failed";
    let summary: string;
    try {
      const content = chatContentOf(P.content, root, line);
      summary = renderChat(chatInputFor({ date: D, content, runs: [], code, dryRun, siteShows: newestEdition(content as never, D), needsReview: false }), siteUrl());
    } catch (e) {
      line(errorText(e));
      summary = fallbackChat(D, e);
    }
    try {
      writeFile(P.summary, summary);
      fs.appendFileSync(P.runsJsonl, runsJsonlLine({
        date: D, run_id: runIdFor(start), trigger, started: taipeiTimestamp(new Date(start)), ended: taipeiTimestamp(new Date(now())),
        outcome, edition: null, attempts: 0, repairs: 0, error_code: code, duration_s: Math.max(0, Math.round((now() - start) / 1000)),
      }));
    } catch (e) {
      line(errorText(e));
    }
    writeReply();
    clearWatchdog();
    releaseLock(P.lock);
    line(LINES.runEnded(outcome));
    console.log(summary.replace(/\n$/, ""));
    return exitCodeFor(outcome);
  };

  // Step 1, before the lock, so a wrong Node never touches logs/.lock.
  try {
    checkPlatform({ arch: deps.arch ?? process.arch, nodeVersion: process.versions.node });
  } catch (e) {
    if (e instanceof PreflightFail) {
      line(e.message);
      return finishNoRecord(e.code);
    }
    throw e;
  }

  // Step 2. A lock file that cannot be read or made (a folder in its place, a `logs/` that is not ours) is an unexpected failure with no record:
  // the failed chat edition says so, where an uncaught throw would end the process with no summary at all.
  let lock: ReturnType<typeof takeRunLock>;
  try {
    lock = takeRunLock({ lockFile: P.lock, summaryFile: P.summary, date: D, now: real() });
  } catch (e) {
    line(errorText(e));
    return finishNoRecord("E_INTERNAL");
  }
  if (!lock.acquired) {
    console.log(lock.line);
    return 0;
  }
  const staleNote = lock.staleNote;

  // Set once preflight has them.
  let s: Schedule | null = null;
  let codeCommit = "";
  let idem: ReturnType<typeof idempotency> = { state: "new", existing: null, existingIssue: null, note: null };
  let clock: ClockState = "normal";
  let cli: { code: "E_CLI" | "E_AUTH" | null; token: string | null; version: string | null } = { code: null, token: null, version: null };
  /** The re-check's result, shared by the data-only edition, the context and the full edition. */
  let watch: RungWatchResult | null = null;
  let intake: IntakeResult | null = null;
  let flagged: FlaggedRecord[] = [];

  const takeFresh = () => {
    const f = state.freshCopy;
    state.freshCopy = false;
    return f;
  };
  const base = (deadline: number): PublishOptions => ({
    root, date: D, deadline, now, dryRun, freshCopy: takeFresh(), repo: deps.repo, config: config!, records: state.records, log: line,
    sleep: deps.sleep,
  });
  const facts = (o: Partial<WhatFacts> = {}): WhatFacts => {
    const last = state.records.at(-1);
    return {
      date: D,
      errors: last?.validation?.errors ?? 0,
      repairs: state.repairs,
      attempts: state.attempts,
      agentMinutes: last && last.budgets.agent_seconds > 0 ? Math.round(last.budgets.agent_seconds / 60) : null,
      hardStop: s ? hhmm(s.hardStop) : CONFIG.schedule.hard_stop,
      publishUntil: CONFIG.schedule.publish_until,
      ...o,
    };
  };
  /** A stage failure that sets the run's error code: the stage `failed` with whatHappened()'s note. */
  const fail = (code: string, stage: RunStage, extra: Partial<WhatFacts> = {}) => {
    state.code = code;
    setStage(cur(), stage, { status: "failed", ended: now(), note: NOTES.failure(code, facts(extra)) });
  };
  /**
   * The short labels of the feeds the run could not read, for a partial day file's line of the chat edition: those of this run's newest record that
   * holds feed rows (a start record holds none), else of the stored status file's (an `issue_due` rerun does not collect). Never throws.
   */
  const failedFeedsNow = (): string[] => {
    try {
      const rows = [...state.records].reverse().find((r) => r.feeds.length > 0)?.feeds ?? storedFeedRows();
      return rows.length > 0 && config ? failedFeedNames(rows, config) : [];
    } catch (e) {
      line(errorText(e));
      return [];
    }
  };
  /**
   * The feed rows of the stored status file's newest record that holds some (an `issue_due` rerun collects nothing, so its own records hold none): the fallback of
   * `failedFeedsNow()`, and the chat edition's `feeds stale:` note on such a run (`ChatSource.priorFeeds`, §8.8). Never throws.
   */
  const storedFeedRows = (): RunRecord["feeds"] => {
    try {
      return [...(readStatus(outDir(), D)?.runs ?? [])].reverse().find((r) => r.feeds.length > 0)?.feeds ?? [];
    } catch (e) {
      line(errorText(e));
      return [];
    }
  };
  /** The `zh` record of an attempt that ended before stage 8 (§4.8 `not_run`): only a record whose draft stage ran has one. */
  const closeZh = (rec: RunRecord) => {
    if (rec.zh === null && rec.stages.find((x) => x.id === "draft")!.status !== "skipped") rec.zh = zhNotRun("not_run");
  };

  // ── Stages 2 to 11 ───────────────────────────────────────────────────────────────────────────────

  const stages = async () => {
    const cfg = config!;
    const sch = s!;
    const budgetFetches = cfg.run.budgets.web_fetches;

    // 2. Collect. An `issue_due` rerun does not collect: the day file stands, and nothing the pack feeds is written (SPEC §8.2 "Reruns").
    const issueDue = idem.state === "issue_due";
    let collected: { pack: Pack; candidates: CandidateLogFile; edition: "full" | "partial"; failedFeeds: string[] } | null = null;
    if (issueDue) {
      setStage(cur(), "collect", { status: "skipped" });
    } else {
      const collectStart = now();
      setStage(cur(), "collect", { status: "ok", started: collectStart });
      let collectFailed: "timeout" | "error" | null = null;
      try {
        await collect({ date: D, deadline: now() + P3_LIMITS.collectMs, fixtureOk: dryRun, root, deps: { now } });
      } catch (e) {
        collectFailed = e instanceof CollectTimeout ? "timeout" : "error";
        line(errorText(e));
      }
      let pack = collectFailed ? null : readJsonFile(P.pack, Pack);
      if (pack && pack.date !== D) pack = null;
      if (!pack) {
        collectFailed ??= "error";
        pack = emptyPack(D, packWindow(D, cfg.run.pack), taipeiTimestamp(new Date(now())));
        writeFile(P.pack, jsonText(pack, Pack));
        writeFile(P.packMd, emptyPackMd(D));
        writeFile(P.candidatesLog, jsonText(emptyCandidates(D), CandidateLogFile));
        line(NOTES.collectorFailed(collectFailed));
      }
      const candidates = (collectFailed ? null : readJsonFile(P.candidatesLog, CandidateLogFile)) ?? emptyCandidates(D);
      const collectEnd = now();
      cur().feeds = feedRecords({
        config: cfg, index: collectFailed ? null : readJsonFile(P.feedIndex, { safeParse: (v) => ({ success: true as const, data: v as FeedIndexFile }) }),
        prior: priorStatus(P.content, D), date: D, checkedAt: taipeiTimestamp(new Date(collectEnd)),
      });
      cur().candidates = candidateCounts(candidates, pack);
      setStage(cur(), "collect", {
        status: collectFailed ? "failed" : pack.degraded ? "degraded" : "ok", ended: collectEnd,
        note: collectFailed ? NOTES.collectorFailed(collectFailed) : undefined,
      });
      const failedFeeds = failedFeedNames(cur().feeds, cfg);
      const edition: "full" | "partial" = failedFeeds.length ? "partial" : "full";
      collected = { pack, candidates, edition, failedFeeds };
    }

    // 3. Metrics.
    const metricsStart = now();
    setStage(cur(), "metrics", { status: "ok", started: metricsStart });
    // The Pace's requests carry the OpenAlex key when the keychain holds one (§5.1), so the morning draws on the key's daily budget, not the keyless
    // one shared with whatever else runs on Kobol's address; the rung watch's rerun read at stage 4 draws on the same key. It is read once, here, for
    // both, and a fixture run (UT_FIXTURE_FEEDS) is keyless and never reads the keychain. A reader that throws is a keyless morning, never a failed one.
    let apiKey: string | null = null;
    try {
      apiKey = metricsKey(env, deps.readOpenAlexKey);
    } catch (e) {
      line(errorText(e));
    }
    const committed = fs.existsSync(path.join(P.content, "metrics", `${D}.json`));
    if (committed) {
      addNote(cur(), "metrics", NOTES.reusedMetrics(D));
    } else {
      try {
        const m = await runMetrics({ date: D, root, deadline: realDeadline(now, now() + P3_LIMITS.metricsMs), now: new Date(now()), apiKey });
        writeFile(P.metricsLog, m.lines.length ? `${m.lines.join("\n")}\n` : "");
      } catch (e) {
        line(errorText(e));
      }
    }
    state.mf = metricsFor(root, P.content, D);
    cur().pace_status = state.mf?.metrics.status ?? "missing";
    if (!state.mf) fail("E_METRICS", "metrics");
    else setStage(cur(), "metrics", { status: state.mf.metrics.status === "ok" ? "ok" : "degraded", ended: now() });
    const mf = state.mf;

    // 4. The re-check (at least 6 min before the run's end limit): the rung watch, the safety flags and the reports intake.
    // An earlier run of this morning that was stopped before its finish (a signal, the watchdog) left its proposals remembered with no edition that
    // carries them: the proposals its log lists are taken back first, so this run proposes them again (§8.2 stage 4). Only a morning with no full
    // edition stored can have such a log, and a dry run remembered nothing.
    if (!dryRun && (idem.state === "new" || idem.state === "resume")) {
      try {
        const earlier = readRecheckLog(root, D);
        if (earlier) forgetProposed(root, earlier.proposals, line);
      } catch (e) {
        line(errorText(e));
      }
    }
    fs.rmSync(P.recheck, { force: true });
    if (sch.endLimit - now() < P3_LIMITS.linksMinLeftMs) {
      setStage(cur(), "recheck", { status: "skipped", note: NOTES.tooLittleTime(hhmm(sch.endLimit)) });
    } else {
      setStage(cur(), "recheck", { status: "ok", started: now() });
      let recheckFailed = false;
      const part: Parameters<typeof writeRecheckLog>[2] = { script: [], proposals: [], flagged: [], reports: null, rungs: null, intake: null, links: null };
      try {
        watch = await recheckFindings({
          // An `issue_due` rerun publishes nothing the rung watch finds, so it leaves the watch's memory as the morning's own run wrote it (§8.2 "Reruns").
          root, date: D, contentDir: P.content, config: cfg, now, endLimit: sch.endLimit, log: line, writeState: !dryRun && !issueDue, openalexKey: apiKey,
        });
        part.script = watch.script;
        part.proposals = watch.proposals;
        part.rungs = { listed: watch.listed, findings_checked: watch.findings_checked, not_reached: watch.not_reached, fast: watch.fast };
      } catch (e) {
        line(errorText(e));
        recheckFailed = true;
        watch = null;
        addNote(cur(), "recheck", NOTES.rungWatchSkipped);
      }
      // `safetyFlags()` answers null when its validator cannot run; a throw is the same morning with the stage marked failed, so it never
      // ends the run before the data-only edition, as the rung watch and the intake beside it never do.
      let flags: ReturnType<typeof safetyFlags> = null;
      try {
        flags = safetyFlags({ contentDir: P.content, config: cfg, log: line });
      } catch (e) {
        line(errorText(e));
        recheckFailed = true;
      }
      if (flags === null) addNote(cur(), "recheck", NOTES.flagsSkipped);
      flagged = flags ?? [];
      part.flagged = flagged;
      if (!dryRun) {
        try {
          intake = await intakeReports({ date: D, contentDir: P.content, config: cfg, now, fetchImpl, log: line });
        } catch (e) {
          line(errorText(e));
          intake = null;
          addNote(cur(), "recheck", NOTES.intakeUnavailable);
        }
        if (intake && !intake.ok) addNote(cur(), "recheck", NOTES.intakeUnavailable);
        if (intake) {
          part.intake = {
            ok: intake.ok, added: intake.added, decided: intake.decided, ignored: intake.ignored, duplicates: intake.duplicates, requests: intake.requests,
          };
          part.reports = intake.ok ? intake.reports : null;
        }
      }
      try {
        cur().recheck = recheckRecord(writeRecheckLog(root, D, part));
      } catch (e) {
        line(errorText(e));
        recheckFailed = true;
      }
      setStage(cur(), "recheck", { status: recheckFailed ? "failed" : "ok", ended: now() });
    }
    const script: ScriptInput[] = watch?.script ?? [];
    const reports = intake?.ok ? intake.reports : null;

    // 5. The data-only edition: the re-check's script rung changes and the reports intake, with or without a Pace.
    const dataOnlyTarget = cfg.run.schedule.data_only_target;
    if (idem.state === "resume") {
      setStage(cur(), "data_only", { status: "skipped", note: NOTES.dataOnlyUpSince(taipeiTime(idem.existing!.published_at)) });
      state.dataOnly = true;
    } else if (idem.state === "replace" || issueDue) {
      setStage(cur(), "data_only", { status: "skipped" });
    } else if (now() >= sch.publishUntil) {
      setStage(cur(), "data_only", { status: "skipped", note: NOTES.tooLate(cfg.run.schedule.publish_until) });
      // 11:00 passed during collect or metrics: whatever follows, nothing of D is published by this run.
      state.code ??= "E_TOO_LATE";
    } else {
      setStage(cur(), "data_only", { status: "ok", started: now() });
      try {
        const res = await publishDataOnly({ ...base(now() + P3_LIMITS.dataOnlyPublishMs), script, intake: reports });
        setCur(res.record);
        state.dataOnly = true;
        state.dataOnlyPublished = true;
        if (!dryRun) state.pushedBrief = true;
        setStage(cur(), "data_only", { status: "ok", ended: now() });
        const at = hhmm(Date.parse(res.publishedAt));
        if (!dryRun && at > dataOnlyTarget) addNote(cur(), "data_only", NOTES.missedTarget("data_only", at, dataOnlyTarget));
      } catch (e) {
        line(errorText(e));
        setStage(cur(), "data_only", { status: "failed", ended: now(), note: NOTES.dataOnlyFailed });
      }
    }

    // 6, 7 and 8, per attempt.
    const skipEditorial = (note: string) => {
      for (const st of ["draft", "validate", "publish"] as const) setStage(cur(), st, { status: "skipped", note });
    };
    if (issueDue) {
      // The filing is done (the stored day file stands): stages 6 to 9 are skipped, and the preflight note says why (§8.2 "Reruns").
      for (const st of ["draft", "validate", "publish"] as const) setStage(cur(), st, { status: "skipped" });
    } else if (a.dataOnly) skipEditorial(NOTES.dataOnlyRequested);
    else if (clock === "after_hard_stop") skipEditorial(NOTES.startedAfterHardStop(cfg.run.schedule.hard_stop));
    else if (!mf) skipEditorial(NOTES.notRun("metrics"));
    else if (cli.code) skipEditorial(NOTES.notRun("cli")); // the run's code was set at step 8
    else {
      const c = collected!; // set: only an `issue_due` run skips the collect stage, and it took the first branch
      await attempts({ cfg, sch, pack: c.pack, candidates: c.candidates, mf, edition: c.edition, failedFeeds: c.failedFeeds, script, reports, budgetFetches });
    }

    // 9a. The weekly issue (Saturdays; §8.2).
    await issueStage({ cfg, sch, mf });

    // 10 and 11, concurrently; not in dry runs.
    if (dryRun) {
      setStage(cur(), "deploy", { status: "skipped", note: NOTES.notInDryRun });
      setStage(cur(), "links", { status: "skipped", note: NOTES.notInDryRun });
      return;
    }
    const deployStage = async () => {
      const t0 = now();
      setStage(cur(), "deploy", { status: "ok", started: t0 });
      const triggered = state.pushedBrief || state.pushedIssue;
      const wait = deployWaitMs({ env, minutes: cfg.run.budgets.deploy_wait_minutes, endLimit: sch.endLimit, now: now() });
      const brief = readBrief(P.content, D);
      // A Saturday whose issue this run published also waits for the site's `ut-issue` meta to show D (§8.2 "Deploy check").
      const issueDate = state.pushedIssue ? D : null;
      try {
        const d = await waitForEdition(D, brief?.edition ?? null, wait, { now, fetchImpl, issueDate });
        cur().deploy = { triggered, ready_at: d.ready_at, shows_date: d.shows_date, shows_edition: d.shows_edition, shows_issue: d.shows_issue };
        const missing = deployShortfall(d, { date: D, edition: brief?.edition ?? null, issueDate });
        const minutes = Math.max(0, Math.round(wait / MIN));
        setStage(cur(), "deploy", { status: "ok", ended: now(), note: missing === null ? undefined : NOTES.siteNotShowing(minutes, missing) });
      } catch (e) {
        line(errorText(e));
        cur().deploy = { triggered, ready_at: null, shows_date: null, shows_edition: null, shows_issue: null };
        setStage(cur(), "deploy", { status: "failed", ended: now() });
      }
    };
    const linksStage = async () => {
      if (sch.endLimit - now() < P3_LIMITS.linksMinLeftMs) {
        setStage(cur(), "links", { status: "skipped", note: NOTES.tooLittleTime(hhmm(sch.endLimit)) });
        return;
      }
      setStage(cur(), "links", { status: "ok", started: now() });
      let lk: LinksOutcome;
      try {
        lk = await checkLinks({ root, date: D, contentDir: P.content, config: cfg, now, endLimit: sch.endLimit, log: line });
      } catch (e) {
        line(errorText(e));
        setStage(cur(), "links", { status: "failed", ended: now() });
        return;
      }
      cur().links = lk.record;
      state.linkResults = lk.results;
      setStage(cur(), "links", { status: "ok", ended: now(), note: lk.notReached > 0 ? NOTES.notReached(lk.notReached) : undefined });
      try {
        writeRecheckLog(root, D, { links: { record: lk.record, results: lk.results, not_reached: lk.notReached } });
      } catch (e) {
        line(errorText(e));
      }
    };
    await Promise.all([deployStage(), linksStage()]);
  };

  // ── Attempts, validation, retry and publish ──────────────────────────────────────────────────────

  interface AttemptInputs {
    cfg: LoadedConfig;
    sch: Schedule;
    pack: Pack;
    candidates: CandidateLogFile;
    mf: MetricsForResult;
    edition: "full" | "partial";
    failedFeeds: string[];
    script: readonly ScriptInput[];
    reports: IntakeResult["reports"] | null;
    budgetFetches: number;
  }

  const attempts = async (x: AttemptInputs) => {
    const { cfg, sch } = x;
    const transcripts: Transcript[] = [];
    const runSnapshots: Snapshot[] = [];
    const resolved: Record<string, string> = {};
    // A Saturday's filing (an `issueRun()`) has one attempt, sized to end by `issueStartBy`, with no fallback to attempt 2's budget and no retry:
    // a failed filing leaves the data-only day file and the issue keeps its time (§8.2 "The Saturday clock").
    const sat = issueRun(a, D);
    const max = sat ? 1 : cfg.run.budgets.attempts_max;
    /** One repair round's time (§8.2): a weekday's against `hardStop`, a Saturday's filing's against `issueStartBy`. */
    const repairMs = (t: number) => (sat ? filingRepairBudget(sch.issueStartBy, t) : repairBudget(sch.hardStop, t));
    const readRoutine = (name: string) => fs.readFileSync(path.join(root, "routine", name), "utf8");

    /** After attempt N failed with `code`: true when a retry record was opened and attempt N + 1 should run. */
    const maybeRetry = async (code: string, attempt: number): Promise<boolean> => {
      if (attempt >= max) return false;
      const reason = !RETRYABLE.has(code) ? "not_retryable" as const
        : now() > sch.retryCutoff ? "cutoff" as const
        : attemptBudget(attempt + 1, sch, now()) < P3_LIMITS.agentMinMs ? "too_little_time" as const : null;
      if (reason) {
        line(LINES.noRetry(reason, hhmm(sch.retryCutoff)));
        return false;
      }
      const rec1 = cur();
      const outcome1: RunOutcome = state.dataOnly ? "published_data_only" : "failed";
      const brief = readBrief(outDir(), D);
      closeZh(rec1);
      closeRecord(rec1, { outcome: outcome1, errorCode: code, edition: brief?.edition ?? null, late: lateOf(brief), finishedAt: now() });
      let t2 = now();
      if (runIdFor(t2) === rec1.run_id) t2 += 1_000;
      const rec2 = newRunRecord({ runId: runIdFor(t2), trigger: "retry", attempt: attempt + 1, startedAt: t2, codeCommit });
      for (const st of ["preflight", "collect", "metrics", "recheck", "data_only"] as const) {
        setStage(rec2, st, { status: "skipped", note: NOTES.reusedFrom(rec1.run_id) });
      }
      rec2.feeds = structuredClone(rec1.feeds);
      rec2.candidates = structuredClone(rec1.candidates);
      rec2.recheck = structuredClone(rec1.recheck);
      rec2.pace_status = rec1.pace_status;
      state.records.push(rec2);
      state.code = null;
      // Attempt 1's validator issues belong to its record; the failed format lists only the last attempt's.
      state.issues = null;
      const event: StatusEvent = { kind: "retry", outcome: outcome1, retryId: rec2.run_id };
      try {
        await publishStatus({ ...base(now() + P3_LIMITS.finalCommitMs), event });
      } catch (e) {
        line(errorText(e));
        if (!state.notes.includes(CHAT_NOTES.statusNotSaved)) state.notes.push(CHAT_NOTES.statusNotSaved);
      }
      return true;
    };

    for (let attempt = 1; attempt <= max; attempt++) {
      state.attempts = attempt;
      // Each attempt has its own repair rounds (§8.2); the run's count adds them up.
      const loopState: ValidateLoopState = { repairsUsed: 0, maxRepairs: cfg.run.budgets.repair_rounds };
      const repairsBefore = state.repairs;
      const t = attemptBudget(attempt, sch, now(), sat);
      if (t < P3_LIMITS.agentMinMs) {
        fail("E_TIMEOUT", "draft", { agentMinutes: null });
        if (attempt === 1) await maybeRetry("E_TIMEOUT", attempt);
        else line(LINES.noRetry("too_little_time", hhmm(sch.retryCutoff)));
        return;
      }
      const draftStart = now();
      setStage(cur(), "draft", { status: "ok", started: draftStart });
      fs.rmSync(P.draft, { force: true, recursive: true }); // a folder left at the draft path goes too: the agent writes a file there

      let built: BuiltContext;
      try {
        built = buildContext(readContextInput({ root, date: D, deadline: now() + t - P3_LIMITS.contextReserveMs, log: line }), line);
      } catch (e) {
        line(errorText(e));
        fail("E_INTERNAL", "draft");
        return;
      }
      writeFile(P.contextCopy, built.text);
      writeFile(P.contextLog, built.text);
      const prompt = renderTemplate(readRoutine("PROMPT.md"), promptVars({
        root, date: D, context: built.context, fetchBudget: fetchBudgetLeft(x.budgetFetches, transcripts), maxFindings: cfg.run.budgets.findings_max,
      }));
      const agentCfg = agentConfig(root, cli.token ?? "");
      const attemptTranscripts: Transcript[] = [];
      let agentMs = 0;
      const t0 = now();
      const ar: AgentRun = await runAgent(prompt, agentCfg, { timeoutMs: t, transcriptFile: agentTranscript(P, attempt), sessionId: randomUUID() });
      agentMs += now() - t0;
      scrubToken(agentTranscript(P, attempt), cli.token);
      transcripts.push(ar.transcript);
      attemptTranscripts.push(ar.transcript);
      line(LINES.agent({
        attempt, exitCode: ar.run.code, timedOutMin: ar.run.timedOut ? Math.round(t / MIN) : null, turns: ar.transcript.numTurns ?? 0,
        tools: ar.transcript.toolUses, fetches: ar.transcript.toolUses.WebFetch ?? 0, budget: x.budgetFetches, isError: ar.transcript.isError === true,
      }));
      const setBudgets = (repairRounds: number) => {
        cur().budgets = budgetsFrom(attemptTranscripts, { agentSeconds: agentMs / 1000, repairRounds });
      };
      setBudgets(0);
      const stopped = agentStopCode(ar);
      if (stopped) {
        fail(stopped, "draft");
        await maybeRetry(stopped, attempt);
        return;
      }
      if (!fs.existsSync(P.draft)) {
        line(LINES.noDraft(attempt));
        const code = ar.run.timedOut ? "E_TIMEOUT" : "E_AGENT";
        fail(code, "draft");
        if (await maybeRetry(code, attempt)) continue;
        return;
      }
      setStage(cur(), "draft", { status: "ok", ended: now() });

      // 7. Validate, with repairs (§4.12).
      setStage(cur(), "validate", { status: "ok", started: now() });
      let roundsRun = 0;
      const evidenceNow = (): Evidence => {
        const ev = runEvidence({ pack: x.pack, merged: x.candidates.merged, snapshots: runSnapshots, resolved, transcripts });
        writeFile(P.evidence, jsonText(ev));
        return ev;
      };
      const io: ValidateLoopIo = {
        readDraft: () => readDraftFile(P.draft),
        snapshot: async (urls) => {
          const deadline = realDeadline(now, Math.min(now() + P3_LIMITS.snapshotRoundMs, (sat ? sch.issueStartBy : sch.hardStop) - P3_LIMITS.snapshotReserveMs));
          const r = await snapshotUrls({ root, urls, deadline, config: cfg, now, log: line });
          runSnapshots.push(...r.taken);
          Object.assign(resolved, r.resolved);
        },
        snapshots: () => runSnapshots,
        evidence: evidenceNow,
        repair: async (k, issues) => {
          const vars = repairVars({ root, date: D, context: built.context, fetchBudget: fetchBudgetLeft(x.budgetFetches, transcripts), issues });
          const t1 = now();
          const tr = repairMs(t1);
          const r = await runAgent(renderTemplate(readRoutine("REPAIR.md"), vars), agentCfg, {
            resume: ar.sessionId, timeoutMs: tr, transcriptFile: agentTranscript(P, attempt, k),
          });
          agentMs += now() - t1;
          scrubToken(agentTranscript(P, attempt, k), cli.token);
          transcripts.push(r.transcript);
          attemptTranscripts.push(r.transcript);
          roundsRun = k;
          const stop = agentStopCode(r);
          if (stop) {
            line(LINES.agent({
              attempt, repair: k, exitCode: r.run.code, timedOutMin: r.run.timedOut ? Math.round(tr / MIN) : null, turns: r.transcript.numTurns ?? 0,
              tools: r.transcript.toolUses, fetches: r.transcript.toolUses.WebFetch ?? 0, budget: x.budgetFetches, isError: r.transcript.isError === true,
            }));
            throw new RepairStopped(stop);
          }
        },
        repairBudgetMs: () => repairMs(now()),
        log: line,
        writeValidation: (r) => writeFile(P.validation, jsonText(r)),
      };
      let out: Awaited<ReturnType<typeof validateLoop>>;
      try {
        out = await validateLoop(attempt, { context: built.context, metrics: x.mf.metrics, pack: x.pack, config: cfg, fileDate: D, contentDir: P.content }, io, loopState);
      } catch (e) {
        if (!(e instanceof RepairStopped)) throw e;
        // A repair round denied by the sandbox, signed out or stopped by the usage limit: never retried (§8.2).
        state.repairs = repairsBefore + loopState.repairsUsed;
        setBudgets(roundsRun);
        fail(e.code, "validate");
        await maybeRetry(e.code, attempt);
        return;
      }
      state.repairs = repairsBefore + loopState.repairsUsed;
      cur().validation = {
        errors: out.result.errors.length, warnings: out.result.warnings.length,
        codes: [...new Set([...out.result.errors, ...out.result.warnings].map((i) => i.code))].sort(),
      };
      cur().soft_gates = out.softGates;
      setBudgets(out.repairs);
      if (!out.ok || !out.draft) {
        state.issues = out.issues;
        fail("E_VALIDATION", "validate", { errors: out.result.errors.length });
        if (await maybeRetry("E_VALIDATION", attempt)) continue;
        return;
      }
      setStage(cur(), "validate", { status: "ok", ended: now() });
      if (a.simulateFailure) {
        state.code = "E_SIMULATED";
        state.issues = [{ code: "SIMULATED", path: "(run)", severity: "error" }];
        setStage(cur(), "validate", { status: "failed", note: NOTES.simulated });
        return;
      }

      // 8. The Chinese pass: a P6 seam, a no-op in P3 (see the header).
      const zh = await zhSeam({ date: D, noZh: a.noZh, validDraft: true, zhStartBy: sch.zhStartBy, hardStop: sch.hardStop, now: now() });
      setStage(cur(), "zh", { status: zh.status });
      cur().zh = zh.zh;
      await publishStage(x, out.draft, built.context, evidenceNow(), runSnapshots);
      return;
    }
  };

  /** Stage 9: the full (or partial) edition. */
  const publishStage = async (x: AttemptInputs, draft: DraftDay, context: AgentContext, evidence: Evidence, runSnapshots: readonly Snapshot[]) => {
    const { cfg, sch } = x;
    const t0 = now();
    if (!dryRun && now() >= sch.publishUntil) {
      setStage(cur(), "publish", { status: "failed", started: t0 });
      return fail("E_TOO_LATE", "publish");
    }
    setStage(cur(), "publish", { status: "ok", started: t0 });
    if (dryRun) line(LINES.dryRunComplete(D));
    try {
      const res = await publishFull({
        ...base(dryRun ? Number.POSITIVE_INFINITY : sch.hardStop - P3_LIMITS.publishFullMarginMs),
        force: dryRun || a.force, // a replace is a --force run (idempotency() gives it no other way)
        edition: x.edition, draft, context, evidence, snapshots: snapshotHashes(runSnapshots), script: x.script, intake: x.reports,
        feeds: x.failedFeeds,
      });
      setCur(res.record);
      state.full = x.edition;
      setStage(cur(), "publish", { status: "ok", ended: now() });
      if (dryRun) return;
      state.pushedBrief = true;
      const at = hhmm(Date.parse(res.publishedAt));
      line(LINES.fullPublished(at, (res.sha ?? "").slice(0, 7)));
      if (idem.state === "replace" && idem.existing) addNote(cur(), "publish", NOTES.replaced(taipeiTime(idem.existing.published_at)));
      const target = cfg.run.schedule.full_target;
      if (at > target) addNote(cur(), "publish", NOTES.missedTarget("full", at, target));
    } catch (e) {
      line(errorText(e));
      fail("E_PUBLISH", "publish");
      if (e instanceof PublishError && e.code === "validation") addNote(cur(), "publish", NOTES.notValid);
    }
  };

  /** `late` for a record: the brief's, when this run published it. */
  const lateOf = (brief: Brief | null) => ((state.full || state.dataOnlyPublished) && brief ? brief.late : false);

  // ── Stage 9a: the weekly issue (SPEC §8.2) ───────────────────────────────────────────────────────

  /**
   * Where stage 9a reads the stored records: the dry-run copy once a publish made it (stage 5 or 9 wrote D's day file there), else `content/`,
   * which is where a dry run of a rerun finds the day file the earlier run published.
   */
  const issueDir = () => (dryRun && state.freshCopy ? P.content : outDir());

  /** The issue record's closing fields: its start (a time on this run's clock) and now. */
  const issueRecord = (
    started: number, o: Pick<IssueRecord, "attempted" | "repair_rounds" | "outcome" | "development_count" | "learn" | "note">,
  ): IssueRecord => ({ ...o, started_at: taipeiTimestamp(new Date(started)), ended_at: taipeiTimestamp(new Date(now())) });

  /**
   * The issue pass's share of `RunRecord.budgets` (§4.8): its time in `issue_agent_seconds`, and its fetches, searches, tokens and safety stops added
   * to the filing's, so the usage note sees both; `agent_seconds` and `repair_rounds` stay the filing's (the issue's repair is in its own record).
   * `usage` is the last window either pass saw.
   */
  const addIssueBudgets = (res: IssueStageResult) => {
    if (res.transcripts.length === 0 && res.agentMs === 0) return;
    const add = budgetsFrom(res.transcripts, { agentSeconds: 0, repairRounds: 0, issueAgentSeconds: res.agentMs / 1000 });
    const b = cur().budgets;
    const sum = (x: number | null, y: number | null) => (x === null && y === null ? null : (x ?? 0) + (y ?? 0));
    cur().budgets = {
      ...b,
      issue_agent_seconds: add.issue_agent_seconds,
      web_fetches: b.web_fetches + add.web_fetches,
      web_searches: b.web_searches + add.web_searches,
      tokens_in: sum(b.tokens_in, add.tokens_in),
      tokens_out: sum(b.tokens_out, add.tokens_out),
      usage: add.usage ?? b.usage,
      safety_stops: b.safety_stops + add.safety_stops,
    };
  };

  /**
   * Stage 9a (§8.2): the start check, the issue context and its two files, the issue loop (`runIssueStage()`: the pass, its snapshot round, the
   * validate loop and the one repair), then `publishIssue()`, which commits `issue: D`. The result is `cur().issue`, the run's `IssueRecord`: null on
   * a run that is no Saturday (and, with a log line, on a `resume` or `--force` run that finds the issue already stored). A failure is the record's
   * `failed` outcome with the cause in its note, never a failure of the run: the day file stands, the run goes on to the deploy check and the links
   * (`finish()` gives the run `E_ISSUE` when it has no other code). `runIssueStage()` returns every failure it can name and does not throw, but one
   * that does ends the stage `failed` with `E_INTERNAL` all the same.
   */
  const issueStage = async (x: { cfg: LoadedConfig; sch: Schedule; mf: MetricsForResult | null }): Promise<void> => {
    const { cfg, sch } = x;
    if (!isSaturday(D)) return;
    const dir = issueDir();
    if (readIssue(dir, D) !== null) {
      line(LINES.issueSkipped("stored", hhmm(sch.issueStartBy)));
      return;
    }
    const t0 = now();
    const chk = issueStartCheck({
      date: D, noIssue: a.noIssue, dataOnly: a.dataOnly, dayFile: readBrief(dir, D) !== null, now: t0, issueStartBy: sch.issueStartBy, hardStop: sch.hardStop,
    });
    if (!chk.run) {
      if (chk.outcome === null) return;
      cur().issue = issueNotRun(chk.outcome, chk.note);
      line(LINES.issueSkipped(chk.outcome === "skipped_flag" ? "flag" : chk.outcome === "not_run" ? "no_day" : "late", hhmm(sch.issueStartBy)));
      return;
    }
    const issuePass = chk.issuePass;
    const issueEnd = t0 + issuePass;
    const firstCallMs = issueFirstCallMs(issuePass);
    line(LINES.issueStart({ startBy: hhmm(sch.issueStartBy), passMin: Math.round(issuePass / MIN), firstCallMin: Math.round(firstCallMs / MIN), end: hhmm(issueEnd) }));

    /** The stage ends `failed`: `cause` is named in the note and the log line. */
    const failIssue = (cause: string, o: { attempted: boolean; repairs: number; note?: string }) => {
      cur().issue = issueRecord(t0, {
        attempted: o.attempted, repair_rounds: o.repairs, outcome: "failed", development_count: null, learn: null, note: o.note ?? NOTES.issueFailed(cause),
      });
      line(LINES.issueFailed(cause));
    };

    try {
      // No metrics file (E_METRICS at stage 3, neither committed nor staged) leaves the context nothing to point `trend.metrics_file` at; a missing
      // CLI or token (E_CLI, E_AUTH at preflight) leaves no agent to call. Neither makes a call, and the run's own code stays the earlier one.
      if (!x.mf) return failIssue("E_METRICS", { attempted: false, repairs: 0 });
      if (cli.code) return failIssue(cli.code, { attempted: false, repairs: 0 });

      // The context: from the tree as stages 5 and 9 left it (the dry-run copy in a dry run); its deadline is when the first call must have written
      // its draft, less the reserve the filing's context keeps. A metrics file only staged (the tree lacks it) is read from cache/staged/D/ by
      // metricsFor() and joins the `issue: D` commit in publishIssue(), so nothing is copied into the tree here.
      let built: BuiltIssueContext;
      try {
        fs.rmSync(P.issueDraft, { force: true, recursive: true }); // a stale draft goes, and a folder left at its path: the pass writes a file there
        built = buildIssueContext(
          readIssueContextInput({ root, date: D, builtAt: now(), deadline: t0 + firstCallMs - P3_LIMITS.contextReserveMs, contentDir: dir, log: line }), line,
        );
        writeFile(P.issueContextCopy, built.text);
        writeFile(P.issueContextLog, built.text);
      } catch (e) {
        line(errorText(e));
        return failIssue("E_INTERNAL", { attempted: false, repairs: 0 });
      }

      let res: IssueStageResult | null = null;
      try {
        res = await runIssueStage({
          paths: P,
          contentDir: dir,
          context: built.context,
          metrics: x.mf.metrics,
          config: cfg,
          agent: agentConfig(root, cli.token ?? ""),
          clock: {
            now, issueEnd, firstCallMs, repairBudgetMs: () => issueRepairBudget(issueEnd, now()), snapshotDeadline: () => issueSnapshotDeadline(issueEnd, now()),
          },
          simulateFailure: a.simulateIssueFailure,
          deps: { log: line, scrubToken: (f) => scrubToken(f, cli.token) },
        });
      } catch (e) {
        line(errorText(e));
      }
      if (res === null) return failIssue("E_INTERNAL", { attempted: false, repairs: 0 });
      addIssueBudgets(res);
      if (!res.ok) {
        return failIssue(res.cause, {
          attempted: res.attempted, repairs: res.repairs, note: res.cause === "E_SIMULATED" ? NOTES.issueSimulated : undefined,
        });
      }
      if (res.droppedRepair) line("Issue: the repair left a worse draft, so the earlier draft that passed is the one published.");

      let published: Awaited<ReturnType<typeof publishIssue>>;
      try {
        published = await publishIssue({
          // The deadline is the stage's end plus the publish reserve, less 30 seconds, so a publish that cannot start in time refuses as stage 9's does.
          ...base(dryRun ? Number.POSITIVE_INFINITY : issueEnd + cfg.run.budgets.publish_reserve_minutes * MIN - 30_000),
          force: dryRun || a.force, // a dry run's copy may hold an issue already; a replace is a `--force` run
          draft: res.draft, context: built.context, evidence: res.evidence, snapshots: res.snapshots,
        });
      } catch (e) {
        line(errorText(e));
        return failIssue("E_PUBLISH", { attempted: res.attempted, repairs: res.repairs });
      }
      const developments = res.draft.developments.length;
      const learn = res.draft.learn.new !== null ? "new" : "stored";
      if (!dryRun) state.pushedIssue = true;
      cur().issue = issueRecord(t0, { attempted: res.attempted, repair_rounds: res.repairs, outcome: "ok", development_count: developments, learn, note: null });
      line(LINES.issuePublished({
        hhmm: hhmm(Date.parse(published.publishedAt)), sha7: dryRun ? null : (published.sha ?? "").slice(0, 7), developments, learn,
      }));
    } catch (e) {
      line(errorText(e));
      if (cur().issue === null) failIssue("E_INTERNAL", { attempted: false, repairs: 0 });
    }
  };

  // ── Finish ───────────────────────────────────────────────────────────────────────────────────────

  const finish = async (): Promise<number> => {
    if (state.noRecordCode || state.records.length === 0) return finishNoRecord(state.noRecordCode ?? "E_INTERNAL");
    const rec = cur();
    // An `issue_due` rerun published no edition itself; the stored day file's edition (full or partial) is the run's outcome (§8.2 "Reruns"), but only
    // when the issue stage had a chance to carry the failure: a code set with no issue record (the start record refused, `E_PUSH`, or a throw before
    // stage 9a, `E_INTERNAL`) is a failed run with that code. A code beside an issue record (`E_AUTH`, `E_CLI`, `E_METRICS` fail the issue) stays `E_ISSUE`.
    const issueCarries = state.code === null || rec.issue !== null;
    const dueEdition = idem.state === "issue_due" && issueCarries && (idem.existing?.edition === "full" || idem.existing?.edition === "partial") ? idem.existing.edition : null;
    const outcome = outcomeFor({ dryRun, skipped: state.skipped, full: state.full, dataOnly: state.dataOnly, issueDue: dueEdition });
    // The rung watch remembered its fast proposals at stage 4, before the filing pass. A run that published no full edition (the pass failed, `--data-only`,
    // too late) did not hand them to an edition, so they are taken back: the next run, or the next morning, reads those findings first and proposes
    // them again (§8.2 stage 4). A dry run and an `issue_due` rerun wrote no memory, and a published full edition carried them.
    if (!dryRun && idem.state !== "issue_due" && watch !== null && !state.full) {
      try {
        forgetProposed(root, watch.proposals, line);
      } catch (e) {
        line(errorText(e));
      }
    }
    // The code stages 4 to 9 raised, else `E_ISSUE` when the issue failed and the run has no other; a full or partial edition whose issue failed keeps
    // `E_ISSUE` too (a code that does not fail the run: the edition is out, exit 0). §8.2 "Finish", "E_ISSUE".
    let errorCode = runErrorCode({ outcome, code: state.code, issue: rec.issue });
    // Nothing published and no stage named why (a dry run: nothing written to its copy): with no editorial code, the data-only
    // edition's own failure, else an unexpected one.
    const nothingOut = outcome === "failed" || (dryRun && !state.skipped && !state.full && !state.dataOnly);
    if (nothingOut && !errorCode) {
      errorCode = rec.stages.find((x) => x.id === "data_only")?.status === "failed" ? "E_DATA_ONLY" : "E_INTERNAL";
    }
    const brief = readBrief(outDir(), D);
    closeZh(rec);
    closeRecord(rec, { outcome, errorCode, edition: brief?.edition ?? null, late: lateOf(brief), finishedAt: now() });
    // The record is closed: from here the run only reports, and a watchdog that fired now would overwrite the summary of a finished run.
    clearWatchdog();

    // The failure bundle whenever the run has an error code and is not a dry run.
    if (errorCode && !dryRun) {
      try {
        const logsDir = path.dirname(P.dailyLog);
        const files = [P.draft, P.contextCopy, P.issueDraft, P.issueContextCopy, P.packMd, ...fs.readdirSync(logsDir).filter((n) => n.startsWith(`${D}.`)).map((n) => path.join(logsDir, n))];
        fs.mkdirSync(P.needsReview, { recursive: true });
        for (const f of files) {
          if (fs.existsSync(f) && fs.statSync(f).isFile()) fs.copyFileSync(f, path.join(P.needsReview, path.basename(f)));
        }
      } catch (e) {
        line(errorText(e));
      }
    }

    const results = state.linkResults;
    try {
      await publishStatus({
        ...base(now() + P3_LIMITS.finalCommitMs), event: { kind: "finished", outcome },
        updateArchive: results && results.length ? (ix) => applyLinkResults(ix, D, results) : undefined,
      });
    } catch (e) {
      line(errorText(e));
      if (!state.notes.includes(CHAT_NOTES.statusNotSaved)) state.notes.push(CHAT_NOTES.statusNotSaved);
    }

    let summary: string;
    try {
      const content = chatContentOf(outDir(), root, line);
      let seeds: string[] = [];
      try {
        seeds = unremovedSeeds({ root, contentDir: outDir() });
      } catch (e) {
        line(errorText(e));
      }
      summary = renderChat(chatInputFor({
        date: D, content, runs: state.records, notes: state.notes, issues: state.issues, siteShows: newestEdition(content as never, D),
        unremovedSeeds: seeds, needsReview: !!errorCode && !dryRun, checkers: config?.checkers.checkers, failedFeeds: failedFeedsNow(), priorFeeds: storedFeedRows(),
      }), siteUrl());
    } catch (e) {
      line(errorText(e));
      summary = fallbackChat(D, e);
    }
    const first = state.records[0]!;
    try {
      writeFile(P.summary, summary);
      fs.appendFileSync(P.runsJsonl, runsJsonlLine({
        date: D, run_id: first.run_id, trigger: first.trigger, started: first.started_at, ended: rec.finished_at ?? taipeiTimestamp(new Date(now())),
        outcome, edition: rec.edition, attempts: state.attempts, repairs: state.repairs, error_code: errorCode,
        duration_s: Math.max(0, Math.round((now() - start) / 1000)),
      }));
    } catch (e) {
      line(errorText(e));
    }
    writeReply();
    // The run's own date stays, however old (a dry run for a past date keeps what it just wrote).
    pruneRunFiles(root, realToday, KEEP_DAYS, D);
    // File times are on the real clock, whatever deps.now says.
    pruneCache(root, Date.now());
    clearWatchdog();
    releaseLock(P.lock);
    line(LINES.runEnded(outcome));
    console.log(summary.replace(/\n$/, ""));
    return exitCodeFor(outcome);
  };

  // ── Preflight steps 3 to 8 ───────────────────────────────────────────────────────────────────────

  /** Steps 3 to 8, then the stages; returns early for a restart, a skip or E_PUSH, all of which go to finish (or exit with the child's code). */
  const body = async (): Promise<void> => {
    // Step 3.
    config = loadRunConfig(root);
    s = scheduleFor({ date: D, start, config, noDeadline, dryRun });
    const sch = s;
    // The timer counts real time while every limit is on Deps.now, which a sleep or a clock step can move apart: a timer that fires with Deps.now
    // short of the watchdog's time arms itself again for what is left and acts only once the time is reached.
    const armWatchdog = (): void => {
      watchdog = setTimeout(() => {
        if (now() < sch.watchdogAt) return armWatchdog();
        try {
          writeFile(P.summary, fallbackChat(D, new WatchdogTimeout()));
          line(LINES.watchdog(hhmm(sch.watchdogAt)));
        } finally {
          // Whatever the run still has going (the agent, a git push) dies with it, before the lock is freed: a push that finished after the
          // lock went could race a hand publish (§8.2 "A run that is stopped").
          killChildren();
          releaseLock(P.lock);
          process.exit(1);
        }
      }, Math.max(0, sch.watchdogAt - now()));
      watchdog.unref();
    };
    armWatchdog();
    line(LINES.first({
      date: D, trigger: cliTrigger, dryRun, dataCutoff: lastSunday(dataCutoffFor(D)), hardStop: hhmm(sch.hardStop), retryCutoff: hhmm(sch.retryCutoff),
      ...(issueRun(a, D) ? { issueBy: hhmm(sch.issueStartBy) } : {}),
    }));
    clock = clockRule({ date: D, now: now(), dryRun, noDeadline, schedule: sch });
    // A start at most 15 min before the news window ends waits for it, so the draft's generated_at can fall after the window (DATE_MISMATCH)
    // and the pack covers the whole window; earlier is too_early, a skip at step 6. A dry run never waits.
    const wait = windowWait({ now: now(), schedule: sch, clock, dryRun });
    if (wait > 0) {
      line(LINES.waitingForWindow(hhmm(sch.windowEnd)));
      await (deps.sleep ?? realSleep)(wait);
    }

    // Step 4.
    await checkNetwork(fetchImpl);

    // Step 5.
    const gp = await prepareGit({ root, repo: deps.repo, config, dryRun, now, reexec: env.UT_REEXEC === "1", log: line, sleep: deps.sleep });
    if (gp.restartSha7) {
      line(LINES.restarting(gp.restartSha7));
      clearWatchdog();
      releaseLock(P.lock);
      state.restartCode = await (deps.restart ?? spawnSelf)(argv);
      return;
    }
    codeCommit = gp.codeCommit;
    const preNotes = [staleNote, ...gp.notes, depsChanged(root) ? NOTES.depsChanged : null].filter((n): n is string => n !== null);

    // Step 6, and the skip decided at once: a skipped run makes exactly one status commit, in finish.
    idem = idempotency({ contentDir: P.content, date: D, clock, force: a.force, dataOnly: a.dataOnly, noIssue: a.noIssue });
    const newRecord = () => newRunRecord({ runId: runIdFor(start), trigger, attempt: 1, startedAt: start, codeCommit });
    if (idem.state.startsWith("skip_")) {
      const rec = newRecord();
      setStage(rec, "preflight", { status: "ok", started: start, ended: now() });
      for (const n of [...preNotes, idem.note]) if (n) addNote(rec, "preflight", n);
      state.records.push(rec);
      state.skipped = true;
      return;
    }

    // Step 7.
    if (!a.dataOnly && clock === "normal") {
      cli = await checkCliAndToken({ readToken: deps.readToken ?? keychainToken, bin: env.UT_CLAUDE_BIN || DEFAULT_CLAUDE_BIN });
      if (cli.version) line(LINES.cli(cli.version));
    }

    // Step 8: the start record, the real write probe.
    const rec = newRecord();
    state.records.push(rec);
    setStage(rec, "preflight", { status: cli.code ? "degraded" : "ok", started: start, ended: now() });
    for (const n of [...preNotes, idem.note]) if (n) addNote(rec, "preflight", n);
    if (cli.code) {
      state.code = cli.code;
      addNote(rec, "preflight", NOTES.failure(cli.code, facts()));
    }
    try {
      const res = await publishStatus({ ...base(now() + P3_LIMITS.finalCommitMs), event: { kind: "started" } });
      setCur(res.record);
    } catch (e) {
      line(errorText(e));
      state.code = "E_PUSH";
      return;
    }
    await stages();
  };

  try {
    await body();
  } catch (e) {
    line(errorText(e));
    if (state.records.length === 0) state.noRecordCode = e instanceof PreflightFail ? e.code : "E_INTERNAL";
    else state.code ??= "E_INTERNAL";
  }
  if (state.restartCode !== undefined) return state.restartCode;
  try {
    return await finish();
  } catch (e) {
    line(errorText(e));
    clearWatchdog();
    releaseLock(P.lock);
    return 1;
  }
}

// ── The entry ────────────────────────────────────────────────────────────────────────────────────────

/** The signals that stop a run, with their numbers: a process ended by one exits with 128 plus the number. */
export const STOP_SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 } as const;

/** The parts of `process` that installEntryGuards() touches (a stand-in in the tests). */
export type GuardedProcess = Pick<NodeJS.Process, "on" | "off" | "exit"> & { stdout: NodeJS.EventEmitter; stderr: NodeJS.EventEmitter };

/**
 * What the entry sets up before main() runs (§8.2 "A run that is stopped"), returning a function that takes it down again (the tests).
 * - SIGTERM, SIGHUP and SIGINT (the app stopping the command, a closed terminal, Ctrl-C) pass SIGTERM to a restarted copy of the run, kill
 *   every child this one has going (the agent, a git call), release `lockFile` and exit with 128 plus the signal's number; the exit hook of scripts/lib/run.ts kills the children on
 *   any other way out too. A run the app stops half way through its 65 minutes leaves nothing running into the sibling task at 04:30.
 * - An error on stdout or stderr (the reader of the command's output went away: EPIPE) is dropped: the run goes on, and its log and
 *   summary are files, so a log line must never be what kills a 65-minute run.
 */
export function installEntryGuards(lockFile: string, proc: GuardedProcess = process): () => void {
  const undo: (() => void)[] = [];
  for (const [name, n] of Object.entries(STOP_SIGNALS)) {
    const stop = () => {
      for (const c of restartChildren) c.kill("SIGTERM"); // the restarted copy runs its own stop handler: its agent, its lock
      killChildren();
      releaseLock(lockFile);
      proc.exit(128 + n);
    };
    proc.on(name as NodeJS.Signals, stop);
    undo.push(() => proc.off(name as NodeJS.Signals, stop));
  }
  const ignore = () => {};
  for (const stream of [proc.stdout, proc.stderr]) {
    stream.on("error", ignore);
    undo.push(() => stream.off("error", ignore));
  }
  return () => {
    for (const f of undo) f();
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  installEntryGuards(runPaths(process.cwd(), taipeiToday(new Date())).lock);
  main().then((code) => process.exit(code));
}
