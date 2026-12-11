// Run records and stage notes (SPEC §4.8, §8.2 "Stages" and "Finish": notes only from this file's templates). The notes the chat edition
// reads back are lib/chat.ts's STAGE_NOTES (the same strings, so chatInputFor() finds them in a status file); the rest are the spec's
// texts and the small ones the stages need. A stage holds one note of at most 200 characters: notes on one stage are joined with one
// space, and past 200 the notes the chat reads are kept first, then the earliest others, each whole. Every time is written as a Taipei
// timestamp with its offset. Pure apart from priorStatus(), which reads content/status/ with lib/run-inputs.ts's readStatus().
//
// Cyber's scripts/lib/status.ts at the fork commit 3ced1fb, adapted: this project's eleven stages (`zh` between `validate` and
// `publish`), `pace_status` in place of Cyber's cutoff date, `budgets.zh_agent_seconds`, the `zh` record (written as `not_run` or
// `skipped_flag` in P3: the English pass has the morning to itself, SPEC §10 P3; P6 adds `ok`, `failed` and `skipped_late` with the
// Chinese pass and widens `zhNotRun()` and `budgetsFrom()`'s `zhAgentSeconds`), feed rows for this registry (`isCandidateFeed()` tells
// a feed collect never reads), the candidate counts from collect's cut list and pack, the error codes of §8.2 (no code for a hidden
// item, `E_ZH` new), the notes of the re-check's three parts, `mergeRuns()` and `statusFileText()` (Cyber's publish.ts kept them
// private), and none of Cyber's domain notes (its flood, block and hiding texts).

import run from "../../config/run.json";
import { ERROR_CODES, RERUN_FROM, STAGE_NOTES, whatHappened, type WhatFacts } from "../../lib/chat";
import type { CandidateLogFile } from "../../lib/collect";
import type { LoadedConfig } from "../../lib/config";
import { addDays, taipeiTimestamp } from "../../lib/dates";
import { byCodeUnit } from "../../lib/ids";
import { jsonText } from "../../lib/json";
import { readStatus } from "../../lib/run-inputs";
import type { Pack } from "../../lib/schema/pack";
import {
  RUN_STAGES, StatusFile,
  type FeedRecord, type IssueRecord, type RunOutcome, type RunRecord, type RunStage, type RunTrigger, type StageRecord, type StageStatus, type ZhRecord,
} from "../../lib/schema/status";
import { feedLabel, type Edition } from "../../lib/vocab";
import { MIN, P3_LIMITS } from "./clock";
import type { FeedIndexEntry, FeedIndexFile } from "./feed-cache";
import { isCandidateFeed } from "./feeds";
import { LINES } from "./run-lines";
import type { Transcript } from "./transcript";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export type NotRunReason = "metrics" | "cli" | "data_only" | "hard_stop";

export interface Notes {
  // Re-used from lib/chat.ts STAGE_NOTES (same strings, so chatInputFor reads them back).
  dataOnlyRequested: string;
  startedAfterHardStop(hhmm: string): string;
  alreadyPublished(hhmm: string): string;
  tooLate(hhmm: string): string;
  tooEarly(hhmm: string): string;
  /** A `--no-deadline` start that would meet Cyber's run (§8.2 "Cyber's run"): the skipped edition's reason. */
  cyberRun(start: string, end: string): string;
  replaced(hhmm: string): string;
  depsChanged: string;
  /** Publish's PublishError("validation") on the full edition: the tree with it failed validateAll(). On the publish stage it gives E_PUBLISH the NOT_VALID lines. */
  notValid: string;
  // The spec's texts.
  /** "Restored content/ left by an earlier run." */
  restored: string;
  /** "Restarted on the code synced from main (<sha7>)." */
  restarted(sha7: string): string;
  /** "Collector failed (timeout); continuing with an empty, degraded pack." */
  collectorFailed(kind: "timeout" | "error"): string;
  /** "Reused metrics/D.json." */
  reusedMetrics(date: string): string;
  /** "Data-only edition already up since HH:MM." */
  dataOnlyUpSince(hhmm: string): string;
  /** "Data-only edition not published." */
  dataOnlyFailed: string;
  /** "Report intake unavailable today." */
  intakeUnavailable: string;
  /** "Reused from run <run_id>." */
  reusedFrom(runId: string): string;
  /** "Dry run complete: drafts/D.json is valid." (LINES.dryRunComplete) */
  dryRunValid(date: string): string;
  // The small ones the stages need.
  staleLock(hhmm: string): string;
  droppedPending(n: number): string;
  dryRunTree: string;
  /** The re-check's rung watch did not run (§8.9). */
  rungWatchSkipped: string;
  /** The re-check's safety flags did not run (§8.9). */
  flagsSkipped: string;
  tooLittleTime(hhmm: string): string;
  notInDryRun: string;
  missedTarget(kind: "data_only" | "full", at: string, target: string): string;
  /** The deploy check ended without the site showing D's edition (the default) or, on a Saturday whose issue published, D's issue (`what` "issue"): a note, never a failure. */
  siteNotShowing(minutes: number, what?: "edition" | "issue"): string;
  notReached(n: number): string;
  simulated: string;
  notRun(reason: NotRunReason): string;
  /** whatHappened(code, facts) from lib/chat.ts */
  failure(code: string, facts: WhatFacts): string;
  /** Preflight step 5: pushPending() refused or failed; the commits stay local for the next run. */
  pendingNotPushed: string;
  // A Saturday's issue stage (R3, §8.2); the text of `IssueRecord.note`. The chat edition's own Notes line is lib/chat.ts's.
  /** The issue was not published: `code` is `E_ISSUE`, or the cause of the issue pass (`E_SANDBOX`, `E_AUTH`, `E_LIMIT`, `E_TIMEOUT`, `E_METRICS` or `E_SIMULATED`). */
  issueFailed(code: string): string;
  /** The stage could not start by `issueStartBy` (`skipped_late`). */
  issueTooLate: string;
  /** No day file D is stored when the stage would start (`not_run`). */
  issueNoDay: string;
  /** `--no-issue` or `--data-only` (`skipped_flag`). */
  issueFlag: string;
  /** `--simulate-issue-failure`: the stage ran, then failed with `E_ISSUE` although the draft was valid. */
  issueSimulated: string;
  /** The `issue_due` rerun's preflight note: the day file D is published and the issue is not (SPEC §8.2 "Reruns"). */
  issueDue: string;
}

/** Every stage note text; each ends with a full stop. */
export const NOTES: Notes = {
  dataOnlyRequested: STAGE_NOTES.dataOnlyRequested,
  startedAfterHardStop: STAGE_NOTES.startedAfterHardStop,
  alreadyPublished: STAGE_NOTES.alreadyPublished,
  tooLate: STAGE_NOTES.tooLate,
  tooEarly: STAGE_NOTES.tooEarly,
  cyberRun: STAGE_NOTES.cyberRun,
  replaced: STAGE_NOTES.replaced,
  depsChanged: STAGE_NOTES.depsChanged,
  notValid: STAGE_NOTES.notValid,

  restored: "Restored content/ left by an earlier run.",
  restarted: (sha7) => `Restarted on the code synced from main (${sha7}).`,
  collectorFailed: (kind) => `Collector failed (${kind}); continuing with an empty, degraded pack.`,
  reusedMetrics: (date) => `Reused metrics/${date}.json.`,
  dataOnlyUpSince: (hhmm) => `Data-only edition already up since ${hhmm}.`,
  dataOnlyFailed: "Data-only edition not published.",
  intakeUnavailable: "Report intake unavailable today.",
  reusedFrom: (runId) => `Reused from run ${runId}.`,
  dryRunValid: (date) => LINES.dryRunComplete(date),

  staleLock: (hhmm) => `Replaced a stale lock from ${hhmm}.`,
  droppedPending: (n) => `Dropped ${plural(n, "unpushed edition commit")} left by an earlier run.`,
  dryRunTree: "Dry run: the branch and uncommitted files were left as they were.",
  rungWatchSkipped: "Rung watch did not run today.",
  flagsSkipped: "Safety flags did not run today.",
  tooLittleTime: (hhmm) => `Not run: under ${P3_LIMITS.linksMinLeftMs / MIN} minutes left before ${hhmm}.`,
  notInDryRun: "Not run in a dry run.",
  missedTarget: (kind, at, target) => `${kind === "data_only" ? "Data-only" : "Full"} edition published at ${at}, after the ${target} target.`,
  siteNotShowing: (minutes, what = "edition") => `The site did not show this ${what} within ${plural(minutes, "minute")}.`,
  notReached: (n) => `${plural(n, "link")} not reached in time.`,
  simulated: "Simulated failure (--simulate-failure).",
  notRun: (reason) => {
    switch (reason) {
      case "metrics": return "Not run: no metrics file.";
      case "cli": return "Not run: the agent CLI or its sign-in token is missing.";
      case "data_only": return "Not run: the data-only edition stands.";
      case "hard_stop": return STAGE_NOTES.startedAfterHardStop(run.schedule.hard_stop);
    }
  },
  failure: (code, facts) => whatHappened(code, facts),
  pendingNotPushed: "Commits left unpushed by an earlier run could not be pushed; the next run tries again.",
  issueFailed: (code) => `Weekly issue not published (${code}).`,
  issueTooLate: `Weekly issue not written: too late (it can be rerun from ${RERUN_FROM}).`,
  issueNoDay: "Weekly issue not written: no day file is stored for this date.",
  issueFlag: "Weekly issue not written: --no-issue or --data-only was set.",
  issueSimulated: "Simulated issue failure (--simulate-issue-failure).",
  issueDue: "Weekly issue due: the day file is published and the issue is not.",
};

/** StageRecord.note's limit (§4.8). */
export const NOTE_MAX = 200;

/**
 * The stage notes chatInputFor() reads back (lib/chat.ts STAGE_NOTES, matched as its regexes match them): addNote() keeps these first
 * when a stage's notes pass NOTE_MAX. tests/status.test.ts checks that each STAGE_NOTES text matches one of these and that
 * chatInputFor() finds it in a record.
 */
export const CHAT_READ_NOTES: readonly RegExp[] = [
  /^Data-only run requested \(--data-only\)\.$/,
  /^Started after \d\d:\d\d: no editorial pass today\.$/,
  /^The full edition was already published at \d\d:\d\d\.$/,
  /^Too late: nothing is published after \d\d:\d\d\.$/,
  /^Too early: the news window ends at \d\d:\d\d; start the run then\.$/,
  /^Cyber's morning run is from \d\d:\d\d to \d\d:\d\d: start the rerun from \d\d:\d\d\.$/,
  /^Replaced the \d\d:\d\d edition \(--force\)\.$/,
  /^Dependencies changed since the last npm ci\.$/,
  /^Not valid: the full edition failed whole-tree validation \(see the Validation lines in the daily log\)\.$/,
];

const isChatRead = (note: string) => CHAT_READ_NOTES.some((re) => re.test(note));

/** A taipeiTimestamp() of an epoch ms: "2026-10-14T04:37:02+08:00". */
const stamp = (ms: number) => taipeiTimestamp(new Date(ms));

/** Taipei "YYYYMMDD-HHMMSS". */
export function runIdFor(ms: number): string {
  if (!Number.isFinite(ms)) throw new Error(`runIdFor: not a time: ${ms}`);
  const t = stamp(ms); // YYYY-MM-DDTHH:MM:SS+08:00
  return `${t.slice(0, 10).replace(/-/g, "")}-${t.slice(11, 19).replace(/:/g, "")}`;
}

/**
 * Every stage skipped with null times, feeds [], budgets zero, nullables null (`pace_status` and `zh` too: they are set when the
 * metrics stage and the Chinese stage have run).
 */
export function newRunRecord(o: { runId: string; trigger: RunTrigger; attempt: number; startedAt: number; codeCommit: string }): RunRecord {
  return {
    run_id: o.runId,
    trigger: o.trigger,
    attempt: o.attempt,
    started_at: stamp(o.startedAt),
    finished_at: null,
    outcome: null,
    edition: null,
    error_code: null,
    code_commit: o.codeCommit,
    pace_status: null,
    data_only_published_at: null,
    full_published_at: null,
    late: false,
    stages: RUN_STAGES.map((id): StageRecord => ({ id, status: "skipped", started_at: null, ended_at: null, note: null })),
    feeds: [],
    budgets: {
      agent_seconds: 0, zh_agent_seconds: 0, issue_agent_seconds: 0, web_fetches: 0, web_searches: 0, repair_rounds: 0, tokens_in: null, tokens_out: null,
      usage: null, safety_stops: 0,
    },
    candidates: null,
    validation: null,
    soft_gates: null,
    zh: null,
    issue: null,
    deploy: { triggered: false, ready_at: null, shows_date: null, shows_edition: null, shows_issue: null },
    recheck: null,
    links: null,
  };
}

/**
 * The `zh` record of a run whose Chinese pass did not run (§4.8): `skipped_flag` when the pass was switched off (`--no-zh`, and in P3
 * every run, since the English pass has the morning to itself), `not_run` when no valid English draft reached stage 8. Never `ok`.
 */
export function zhNotRun(outcome: "not_run" | "skipped_flag"): ZhRecord {
  return { attempted: false, repair_rounds: 0, strings: 0, backlog: 0, outcome };
}

/**
 * The `issue` record of a Saturday whose issue stage was skipped (§4.8, §8.2): `skipped_late` (it could not start by `issueStartBy`),
 * `skipped_flag` (`--no-issue` or `--data-only`) or `not_run` (no day file D is stored). No agent call, no repair, no times. `note` is
 * one of `NOTES`' issue templates, or null. A run that is no Saturday has `issue` null, not this record.
 */
export function issueNotRun(outcome: "not_run" | "skipped_flag" | "skipped_late", note: string | null): IssueRecord {
  return { attempted: false, repair_rounds: 0, outcome, started_at: null, ended_at: null, development_count: null, learn: null, note };
}

function stageOf(rec: RunRecord, id: RunStage): StageRecord {
  const s = rec.stages.find((x) => x.id === id);
  if (!s) throw new Error(`Run record ${rec.run_id} has no ${id} stage.`);
  return s;
}

/** Sets a stage's status and, when given, its start and end times (epoch ms); a note is added with addNote(). */
export function setStage(rec: RunRecord, id: RunStage, patch: { status: StageStatus; started?: number; ended?: number; note?: string }): void {
  const s = stageOf(rec, id);
  s.status = patch.status;
  if (patch.started !== undefined) s.started_at = stamp(patch.started);
  if (patch.ended !== undefined) s.ended_at = stamp(patch.ended);
  if (patch.note !== undefined) addNote(rec, id, patch.note);
}

/**
 * The notes a stage note holds, in order. Every template ends with a full stop and none holds a full stop
 * followed by a space, so the joined note splits back exactly. (The one text that does is `NOTES.failure("E_ZH", ...)`,
 * §8.2's two sentences: it splits into two notes, each whole, which P3 never writes since E_ZH is not raised.)
 */
export function splitNotes(note: string | null): string[] {
  if (!note) return [];
  return note.split(/(?<=\.)\s+(?=\S)/).map((n) => n.trim()).filter(Boolean);
}

/** A note longer than NOTE_MAX on its own (none of the templates is) is cut, so the record stays valid. */
const fitOne = (note: string) => (note.length <= NOTE_MAX ? note : `${note.slice(0, NOTE_MAX - 1).trimEnd()}…`);

/** Past NOTE_MAX: the chat-read notes first, then the others earliest first, each kept whole when it fits; original order kept. */
function capNotes(notes: readonly string[]): string[] {
  if (notes.join(" ").length <= NOTE_MAX) return [...notes];
  const keep = new Set<number>();
  let len = -1; // the joined length so far; each note adds its length and one space
  const take = (i: number) => {
    const add = notes[i]!.length + 1;
    if (len + add <= NOTE_MAX) {
      keep.add(i);
      len += add;
    }
  };
  notes.forEach((n, i) => isChatRead(n) && take(i));
  notes.forEach((n, i) => !isChatRead(n) && take(i));
  return notes.filter((_, i) => keep.has(i));
}

/**
 * Joins with one space; over 200 characters keeps the notes chatInputFor reads, then the earliest others,
 * whole. A note the stage already holds is not added twice; an empty note is ignored; a text of several sentences is added
 * one sentence at a time (splitNotes()).
 */
export function addNote(rec: RunRecord, id: RunStage, note: string): void {
  const s = stageOf(rec, id);
  // A text of two sentences (NOTES.failure("E_ZH", ...), §8.2) is two notes, as splitNotes() reads it back, so adding it twice adds it once.
  for (const add of splitNotes(note.replace(/\s+/g, " ").trim())) {
    const notes = splitNotes(s.note);
    if (notes.includes(add)) continue;
    s.note = capNotes([...notes, fitOne(add)]).join(" ");   // never empty: `add` is a non-empty sentence and the cap keeps one note at least
  }
}

/** D − days to D − 1, newest first: the status files that exist and parse. */
export function priorStatus(contentDir: string, date: string, days = 14): StatusFile[] {
  const out: StatusFile[] = [];
  for (let i = 1; i <= days; i++) {
    const s = readStatus(contentDir, addDays(date, -i));
    if (s) out.push(s);
  }
  return out;
}

/** The feed's row in a status file's final run: the last record that holds feeds (a start record holds none). */
function feedIn(s: StatusFile, id: string): FeedRecord | null {
  const r = [...s.runs].reverse().find((x) => x.feeds.length > 0);
  return r?.feeds.find((f) => f.id === id) ?? null;
}

/**
 * stale_since for a feed stale or failed today: carried from the newest earlier status file that lists the
 * feed when it was stale or failed there (its stale_since, else that file's date); D when it was ok,
 * skipped or never listed, since a new streak starts today.
 */
function staleSince(prior: readonly StatusFile[], id: string, date: string): string {
  const earlier = prior.filter((s) => s.date < date).sort((a, b) => byCodeUnit(b.date, a.date));   // newest first
  for (const s of earlier) {
    const f = feedIn(s, id);
    if (!f) continue;
    return f.status === "stale" || f.status === "failed" ? (f.stale_since ?? s.date) : date;
  }
  return date;
}

/**
 * RunRecord.feeds (§8.2 stage 2): one row per config/sources.yaml feed, in registry order, from collect's
 * cache/feeds/index.json for D. A feed the index lacks (collect failed, or the index is another day's) is
 * `failed` with nothing read, or `skipped` when collect never reads it (`isCandidateFeed()` is false: the counters', the
 * watch's and the Pace's sources, which the index also lists as `skipped`). `checked_at` is the feed's fetch time, else
 * `checkedAt` (the time collect ended), else the index's generated_at, else now. `records` is null for a failed or skipped
 * feed. `stale_since` as staleSince().
 */
export function feedRecords(o: {
  config: LoadedConfig; index: FeedIndexFile | null; prior: readonly StatusFile[]; date: string; checkedAt?: string;
}): FeedRecord[] {
  const index = o.index && o.index.date === o.date ? o.index : null;
  const byId = new Map<string, FeedIndexEntry>((index?.feeds ?? []).map((f) => [f.id, f]));
  const fallback = o.checkedAt ?? index?.generated_at ?? taipeiTimestamp();
  return o.config.sources.feeds.map((feed): FeedRecord => {
    const e = byId.get(feed.id);
    const status = e?.status ?? (isCandidateFeed(feed) ? "failed" : "skipped");
    const bad = status === "stale" || status === "failed";
    return {
      id: feed.id,
      status,
      newest: e?.newest ?? null,
      checked_at: e?.fetched_at ?? fallback,
      stale_since: bad ? staleSince(o.prior, feed.id, o.date) : null,
      records: e && (status === "ok" || status === "stale") ? e.records : null,
      note: e?.note ?? null,
    };
  });
}

/**
 * RunRecord.candidates from collect's cut list (`logs/D.candidates.json`) and pack (`packs/D.json`): `ranked` is the list's count of
 * every group and covering reaction ranking scored, `kept` the ids the pack holds, `deep_read` the pack's candidates marked for a
 * close read. Null unless both files are there (collect writes them together).
 */
export function candidateCounts(log: Pick<CandidateLogFile, "ranked" | "kept"> | null, pack: Pick<Pack, "candidates"> | null): RunRecord["candidates"] {
  if (!log || !pack) return null;
  return { ranked: log.ranked, kept: log.kept.length, deep_read: pack.candidates.filter((c) => c.deep_read).length };
}

/** The parts of a Transcript that budgetsFrom() reads. */
export type BudgetTranscript = Pick<Transcript, "toolUses" | "usage" | "rateLimitUsage" | "safetyStops">;

/**
 * RunRecord.budgets over an attempt's transcripts (the first call and its repairs, §8.2 stage 6): WebFetch and WebSearch calls
 * counted, tokens summed from the result events' usage (null when none has one), `usage` the last rate_limit_event's window,
 * `safety_stops` summed. `agentSeconds` is rounded. `zhAgentSeconds` (the Chinese pass's time, P6) and `issueAgentSeconds` (a Saturday's
 * issue pass and its repair, §8.2) are 0 unless given.
 */
export function budgetsFrom(
  transcripts: readonly BudgetTranscript[], o: { agentSeconds: number; repairRounds: number; zhAgentSeconds?: number; issueAgentSeconds?: number },
): RunRecord["budgets"] {
  const sum = (f: (t: BudgetTranscript) => number) => transcripts.reduce((n, t) => n + f(t), 0);
  const withUsage = transcripts.filter((t) => t.usage !== null);
  const usage = [...transcripts].reverse().find((t) => t.rateLimitUsage !== null)?.rateLimitUsage ?? null;
  return {
    agent_seconds: Math.max(0, Math.round(o.agentSeconds)),
    zh_agent_seconds: Math.max(0, Math.round(o.zhAgentSeconds ?? 0)),
    issue_agent_seconds: Math.max(0, Math.round(o.issueAgentSeconds ?? 0)),
    web_fetches: sum((t) => t.toolUses.WebFetch ?? 0),
    web_searches: sum((t) => t.toolUses.WebSearch ?? 0),
    repair_rounds: Math.max(0, Math.round(o.repairRounds)),
    tokens_in: withUsage.length ? withUsage.reduce((n, t) => n + t.usage!.input, 0) : null,
    tokens_out: withUsage.length ? withUsage.reduce((n, t) => n + t.usage!.output, 0) : null,
    usage: usage ? { window: usage.window, utilization: Math.max(0, usage.utilization) } : null,
    safety_stops: sum((t) => t.safetyStops),
  };
}

/**
 * Finish step 1 (§8.2): the outcome, error code, edition, `late` and the end time. The code is one of §8.2's (`ERROR_CODES` of
 * lib/chat.ts: `E_ZH` is one, and no code for a hidden item); another is a mistake in the caller and throws.
 */
export function closeRecord(rec: RunRecord, o: { outcome: RunOutcome; errorCode: string | null; edition: Edition | null; late: boolean; finishedAt: number }): void {
  if (o.errorCode !== null && !(ERROR_CODES as readonly string[]).includes(o.errorCode)) {
    throw new Error(`closeRecord: ${o.errorCode} is not one of the run's error codes.`);
  }
  rec.outcome = o.outcome;
  rec.error_code = o.errorCode;
  rec.edition = o.edition;
  rec.late = o.late;
  rec.finished_at = stamp(o.finishedAt);
}

/**
 * A dry run is always `dry_run`; a skip at preflight step 6 is `skipped`; a full or partial edition this run published (English-only
 * ones too: `languages.zh` does not change the edition) is `published_full` or `published_partial`; else the day file an `issue_due` run
 * found stored (`issueDue`, its `edition`; that run published no edition itself, so `full` is null) is `published_full` or `published_partial`
 * all the same, never `failed` (§8.2 "Reruns"); else a data-only edition this run published or resumed is `published_data_only`; else `failed`.
 */
export function outcomeFor(o: {
  dryRun: boolean; skipped: boolean; full: "full" | "partial" | null;
  /** Published or resumed by this run. */
  dataOnly: boolean;
  /** An `issue_due` run: the stored day file's edition, which stages 5 to 9 did not write; null on any other run. */
  issueDue?: "full" | "partial" | null;
}): RunOutcome {
  if (o.dryRun) return "dry_run";
  if (o.skipped) return "skipped";
  const edition = o.full ?? o.issueDue ?? null;
  if (edition === "full") return "published_full";
  if (edition === "partial") return "published_partial";
  return o.dataOnly ? "published_data_only" : "failed";
}

/**
 * The run's `error_code` as finish() reports it, before its fallbacks for a run that published nothing (§8.2 "Finish", "E_ISSUE"). A failed
 * run, a data-only one and a dry run carry the code stages 4 to 9 raised (`code`), else `E_ISSUE` when the issue stage failed: the issue's code
 * is the run's only when it has none. A full or partial edition carries no code of the filing (the filing worked), but a Saturday whose issue
 * failed keeps `E_ISSUE`, a code that does not fail the run (the edition is out, exit 0). A skipped run carries none.
 */
export function runErrorCode(o: { outcome: RunOutcome; code: string | null; issue: Pick<IssueRecord, "outcome"> | null }): string | null {
  const issueFailed = o.issue?.outcome === "failed" ? "E_ISSUE" : null;
  switch (o.outcome) {
    case "failed":
    case "published_data_only":
    case "dry_run":
      return o.code ?? issueFailed;
    case "published_full":
    case "published_partial":
      return issueFailed;
    case "skipped":
      return null;
  }
}

/** SPEC §8.2 exit codes: 0 published (full, partial or English-only), skipped or dry run; 1 failed; 3 data-only (2 is a usage error, which has no record). */
export function exitCodeFor(outcome: RunOutcome): 0 | 1 | 3 {
  switch (outcome) {
    case "published_full":
    case "published_partial":
    case "skipped":
    case "dry_run":
      return 0;
    case "published_data_only":
      return 3;
    case "failed":
      return 1;
  }
}

/**
 * One line of logs/runs.jsonl (§8.2 Finish step 5): the JSON object with its keys in the spec's order,
 * ending with a newline, so the caller appends it as it is.
 */
export function runsJsonlLine(o: {
  date: string; run_id: string; trigger: RunTrigger; started: string; ended: string; outcome: RunOutcome;
  edition: Edition | null; attempts: number; repairs: number; error_code: string | null; duration_s: number;
}): string {
  const line = {
    date: o.date, run_id: o.run_id, trigger: o.trigger, started: o.started, ended: o.ended, outcome: o.outcome,
    edition: o.edition, attempts: o.attempts, repairs: o.repairs, error_code: o.error_code, duration_s: o.duration_s,
  };
  return `${JSON.stringify(line)}\n`;
}

/**
 * The runs of a status file with `records` written onto them by run_id: a record whose run_id is already there replaces it in place
 * (the run's start record becomes its end record, and a resumed run keeps its place), any other is appended, so the file stays
 * oldest first. Neither argument is changed; the result holds copies.
 */
export function mergeRuns(existing: readonly RunRecord[], records: readonly RunRecord[]): RunRecord[] {
  const runs = existing.map((r) => structuredClone(r));
  for (const r of records) {
    const i = runs.findIndex((x) => x.run_id === r.run_id);
    if (i >= 0) runs[i] = structuredClone(r);
    else runs.push(structuredClone(r));
  }
  return runs;
}

/** `content/status/D.json` as publish commits it: the existing runs of D merged with `records` (mergeRuns()), checked against StatusFile and written in its key order. */
export function statusFileText(date: string, existing: readonly RunRecord[], records: readonly RunRecord[]): string {
  return jsonText({ schema_version: 1, date, runs: mergeRuns(existing, records) }, StatusFile);
}

/**
 * The labels of the feeds a run could not read: the `feedLabel()` (the registry name's text before its first comma, parenthesis or
 * colon) of each of its feed rows that is a candidate feed with the status `failed`, in the registry's order and once each (the
 * eight arXiv feeds are one "arXiv API"), as the partial edition's notice names them (SPEC §4.2, §4.5) and a partial day file's chat
 * line does (§8.8). Stale feeds were read, so they are not named. Moved here from scripts/publish.ts (which re-exports it).
 */
export function failedFeedNames(feeds: RunRecord["feeds"], config: Pick<LoadedConfig, "sources">): string[] {
  const failed = new Set(feeds.filter((f) => f.status === "failed").map((f) => f.id));
  const labels = config.sources.feeds.filter((f) => isCandidateFeed(f) && failed.has(f.id)).map((f) => feedLabel(f.name));
  return [...new Set(labels)];
}
