// Run records and stage notes (scripts/lib/status.ts; SPEC §4.8, §8.2 "Stages" and "Finish", §8.8). Cyber's cases adapted (the eleven stages with
// `zh`, `pace_status`, the zh record, this project's feeds and notes), a case for every sentence of §4.8 and the records part of §8.2, and the
// round trip: what these functions write is accepted by lib/schema/status.ts, merged into a status file the loader reads, and rendered by
// lib/chat.ts. Everything is built in memory or in a temp folder; the briefs the chat cases render come from fixtures/site-content.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import run from "@/config/run.json";
import {
  CYBER_RUN, ERROR_CODES, ISSUE_LINES, ISSUE_NOTE_RES, NOT_VALID, STAGE_NOTES, chatInputFor, lastRunRecords, renderChat, runCounts, runSpan, whatHappened,
  type ChatInput, type WhatFacts,
} from "@/lib/chat";
import { loadConfig } from "@/lib/config";
import { addDays, at, taipeiTimestamp } from "@/lib/dates";
import { loadContent } from "@/lib/content";
import { cachePaths } from "@/lib/feeds/cache";
import { ISSUE_LEARN_USES, ISSUE_OUTCOMES, IssueRecord, RunRecord, RUN_OUTCOMES, RUN_STAGES, StatusFile, ZH_OUTCOMES, type FeedRecord, type RunOutcome } from "@/lib/schema/status";
import { SITE_NAME, siteUrl } from "@/lib/site";
import { EDITIONS } from "@/lib/vocab";
import { MIN, P3_LIMITS } from "@/scripts/lib/clock";
import type { FeedIndexEntry, FeedIndexFile } from "@/scripts/lib/feed-cache";
import { isCandidateFeed } from "@/scripts/lib/feeds";
import { LINES } from "@/scripts/lib/run-lines";
import {
  CHAT_READ_NOTES, NOTES, NOTE_MAX, addNote, budgetsFrom, candidateCounts, closeRecord, exitCodeFor, failedFeedNames, feedRecords, mergeRuns, newRunRecord,
  issueNotRun, outcomeFor, priorStatus, runErrorCode, runIdFor, runsJsonlLine, setStage, splitNotes, statusFileText, zhNotRun, type BudgetTranscript,
} from "@/scripts/lib/status";
import { checkChat, copyFolder, deepFreeze, removeCopies, sample } from "./helpers/chat-world";

const ROOT = path.resolve(__dirname, "..");
const SITE_CONTENT = path.join(ROOT, "fixtures", "site-content");
const config = loadConfig(path.join(ROOT, "config"));
const SHA = "0123456789abcdef0123456789abcdef01234567";
const D = "2026-10-14";
const SITE = siteUrl();
const EM_DASH = String.fromCharCode(0x2014);

function record(o: { date?: string; start?: string; trigger?: RunRecord["trigger"]; attempt?: number } = {}): RunRecord {
  const date = o.date ?? D;
  const startedAt = at(date, o.start ?? "03:15") + 2_000;
  return newRunRecord({ runId: runIdFor(startedAt), trigger: o.trigger ?? "schedule", attempt: o.attempt ?? 1, startedAt, codeCommit: SHA });
}

/** Marks every stage up to `upTo` ok, one minute apart from the record's start. */
function runStages(rec: RunRecord, upTo: number, skip: readonly string[] = []): void {
  let t = Date.parse(rec.started_at);
  RUN_STAGES.slice(0, upTo).forEach((id) => {
    if (skip.includes(id)) return;
    setStage(rec, id, { status: "ok", started: t, ended: t + 60_000 });
    t += 60_000;
  });
}

const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  removeCopies();
});

describe("run records (§4.8)", () => {
  it("newRunRecord passes RunRecord: the eleven stages skipped, times null, feeds [], budgets zero, nullables null", () => {
    const rec = record();
    expect(RunRecord.parse(rec)).toEqual(rec);
    expect(rec.stages.map((s) => s.id)).toEqual(["preflight", "collect", "metrics", "recheck", "data_only", "draft", "validate", "zh", "publish", "deploy", "links"]);
    expect(rec.stages.map((s) => s.id)).toEqual([...RUN_STAGES]);
    for (const s of rec.stages) expect(s).toEqual({ id: s.id, status: "skipped", started_at: null, ended_at: null, note: null });
    expect(rec).toEqual({
      run_id: "20261014-031502", trigger: "schedule", attempt: 1, started_at: "2026-10-14T03:15:02+08:00", finished_at: null, outcome: null,
      edition: null, error_code: null, code_commit: SHA, pace_status: null, data_only_published_at: null, full_published_at: null, late: false,
      stages: rec.stages, feeds: [], candidates: null, validation: null, soft_gates: null, zh: null, issue: null, recheck: null, links: null,
      deploy: { triggered: false, ready_at: null, shows_date: null, shows_edition: null, shows_issue: null },
      budgets: {
        agent_seconds: 0, zh_agent_seconds: 0, issue_agent_seconds: 0, web_fetches: 0, web_searches: 0, repair_rounds: 0, tokens_in: null, tokens_out: null,
        usage: null, safety_stops: 0,
      },
    });
    // Two records share nothing: a stage set on one leaves the other alone.
    const other = record();
    setStage(rec, "collect", { status: "ok" });
    rec.budgets.web_fetches = 5;
    rec.deploy.triggered = true;
    expect(other.stages[1]!.status).toBe("skipped");
    expect(other.budgets.web_fetches).toBe(0);
    expect(other.deploy.triggered).toBe(false);
  });

  it("newRunRecord carries the attempt and the trigger it is given, and the run id and commit as they are", () => {
    for (const [trigger, attempt] of [["schedule", 1], ["retry", 2], ["manual", 3], ["dry_run", 1]] as const) {
      const rec = record({ trigger, attempt });
      expect(rec).toMatchObject({ trigger, attempt, code_commit: SHA });
      expect(() => RunRecord.parse(rec), `${trigger} ${attempt}`).not.toThrow();
    }
    expect(RunRecord.safeParse({ ...record(), attempt: 0 }).success).toBe(false);
  });

  it("holds `pace_status` and no cutoff of Cyber's feeds, and the strict schema refuses one (§4.8: the Gap-specific fields go)", () => {
    const rec = record();
    expect(Object.keys(rec)).toContain("pace_status");
    expect(Object.keys(rec)).not.toContain("data_cutoff_utc");
    expect(RunRecord.safeParse({ ...rec, data_cutoff_utc: "2026-10-12" }).success).toBe(false);
    for (const status of ["ok", "stale", "missing"]) expect(RunRecord.safeParse({ ...rec, pace_status: status }).success, status).toBe(true);
    expect(RunRecord.safeParse({ ...rec, pace_status: "fine" }).success).toBe(false);
  });

  it("the Chinese record has attempted, repair_rounds, strings, backlog and outcome, and budgets add zh_agent_seconds (§4.8)", () => {
    const rec = record();
    expect(Object.keys(rec.budgets)).toContain("zh_agent_seconds");
    expect(zhNotRun("skipped_flag")).toEqual({ attempted: false, repair_rounds: 0, strings: 0, backlog: 0, outcome: "skipped_flag" });
    expect(zhNotRun("not_run")).toEqual({ attempted: false, repair_rounds: 0, strings: 0, backlog: 0, outcome: "not_run" });
    expect(Object.keys(zhNotRun("not_run"))).toEqual(["attempted", "repair_rounds", "strings", "backlog", "outcome"]);
    expect([...ZH_OUTCOMES]).toEqual(["ok", "failed", "skipped_late", "skipped_flag", "not_run"]);
    for (const outcome of ["not_run", "skipped_flag"] as const) {
      rec.zh = zhNotRun(outcome);
      expect(() => RunRecord.parse(rec), outcome).not.toThrow();
    }
    // Each call gives a fresh object.
    expect(zhNotRun("not_run")).not.toBe(zhNotRun("not_run"));
  });

  it("the issue notes are exactly the words the chat edition's reply lines build on, each with a final full stop (SPEC §8.2, §8.8)", () => {
    // lib/chat.ts's ISSUE_LINES are these texts without the full stop; changing a word here changes the reply.
    expect(NOTES.issueFailed("E_ISSUE")).toBe("Weekly issue not published (E_ISSUE).");
    expect(NOTES.issueFailed("E_AUTH")).toBe("Weekly issue not published (E_AUTH).");
    expect(NOTES.issueTooLate).toBe("Weekly issue not written: too late (it can be rerun from 05:30).");
    expect(NOTES.issueNoDay).toBe("Weekly issue not written: no day file is stored for this date.");
    expect(NOTES.issueFlag).toBe("Weekly issue not written: --no-issue or --data-only was set.");
    expect(NOTES.issueSimulated).toBe("Simulated issue failure (--simulate-issue-failure).");
  });

  it("the issue record (R3) has eight keys in order, is null on a new record, and issueNotRun gives the three not-attempted forms (SPEC §4.8)", () => {
    const rec = record();
    expect(rec.issue).toBeNull();
    expect(rec.budgets.issue_agent_seconds).toBe(0);
    expect(rec.deploy.shows_issue).toBeNull();
    expect(Object.keys(rec.budgets)).toEqual([
      "agent_seconds", "zh_agent_seconds", "issue_agent_seconds", "web_fetches", "web_searches", "repair_rounds", "tokens_in", "tokens_out", "usage", "safety_stops",
    ]);
    expect([...ISSUE_OUTCOMES]).toEqual(["ok", "failed", "skipped_late", "skipped_flag", "not_run"]);
    expect([...ISSUE_LEARN_USES]).toEqual(["stored", "new"]);
    expect(Object.keys(issueNotRun("not_run", null))).toEqual(["attempted", "repair_rounds", "outcome", "started_at", "ended_at", "development_count", "learn", "note"]);
    expect(issueNotRun("skipped_flag", NOTES.issueFlag)).toEqual({
      attempted: false, repair_rounds: 0, outcome: "skipped_flag", started_at: null, ended_at: null, development_count: null, learn: null, note: NOTES.issueFlag,
    });
    for (const outcome of ["not_run", "skipped_flag", "skipped_late"] as const) {
      rec.issue = issueNotRun(outcome, null);
      expect(() => RunRecord.parse(rec), outcome).not.toThrow();
    }
    expect(issueNotRun("not_run", null)).not.toBe(issueNotRun("not_run", null));
  });

  it("IssueRecord judges each outcome's own shape and nothing else (SPEC §4.8)", () => {
    const T0 = "2026-10-24T03:50:00+08:00";
    const T1 = "2026-10-24T04:08:00+08:00";
    const ok = { attempted: true, repair_rounds: 0, outcome: "ok", started_at: T0, ended_at: T1, development_count: 5, learn: "stored", note: null };
    expect(IssueRecord.safeParse(ok).success).toBe(true);
    expect(IssueRecord.safeParse({ ...ok, learn: "new", repair_rounds: 1, development_count: 0 }).success).toBe(true);
    // An ok issue needs an agent call, both times, a development count (0 is a count) and its Learn piece.
    for (const patch of [{ attempted: false }, { started_at: null }, { ended_at: null }, { development_count: null }, { learn: null }]) {
      expect(IssueRecord.safeParse({ ...ok, ...patch }).success, JSON.stringify(patch)).toBe(false);
    }
    // A failed issue may or may not have called the agent (a context that failed to build did not); it never has a count or a Learn piece.
    const failed = { attempted: true, repair_rounds: 1, outcome: "failed", started_at: T0, ended_at: T1, development_count: null, learn: null, note: "Weekly issue not published (E_ISSUE)." };
    expect(IssueRecord.safeParse(failed).success).toBe(true);
    expect(IssueRecord.safeParse({ ...failed, attempted: false, repair_rounds: 0 }).success).toBe(true);
    expect(IssueRecord.safeParse({ ...failed, development_count: 3 }).success).toBe(false);
    expect(IssueRecord.safeParse({ ...failed, learn: "new" }).success).toBe(false);
    expect(IssueRecord.safeParse({ ...failed, attempted: false }).success).toBe(false);
    // A skipped or not-run stage did nothing.
    for (const outcome of ["skipped_late", "skipped_flag", "not_run"]) {
      const none = { attempted: false, repair_rounds: 0, outcome, started_at: null, ended_at: null, development_count: null, learn: null, note: null };
      expect(IssueRecord.safeParse(none).success, outcome).toBe(true);
      for (const patch of [{ attempted: true }, { repair_rounds: 1 }, { started_at: T0 }, { ended_at: T1 }, { development_count: 1 }, { learn: "stored" }]) {
        expect(IssueRecord.safeParse({ ...none, ...patch }).success, `${outcome} ${JSON.stringify(patch)}`).toBe(false);
      }
    }
    // Strict keys, a closed outcome set, a note of at most 200 characters.
    expect(IssueRecord.safeParse({ ...ok, extra: 1 }).success).toBe(false);
    expect(IssueRecord.safeParse({ ...ok, outcome: "partial" }).success).toBe(false);
    expect(IssueRecord.safeParse({ ...failed, note: "x".repeat(201) }).success).toBe(false);
    expect(IssueRecord.safeParse({ ...failed, note: "" }).success).toBe(false);
  });

  it("a stored run record from before R3 reads issue null, issue_agent_seconds 0 and shows_issue null, and the stage list stays eleven (SPEC §4.8)", () => {
    const rec = record();
    const old = JSON.parse(JSON.stringify(rec)) as Record<string, unknown> & { budgets: Record<string, unknown>; deploy: Record<string, unknown> };
    delete old.issue;
    delete old.budgets.issue_agent_seconds;
    delete old.deploy.shows_issue;
    const read = RunRecord.parse(old);
    expect(read.issue).toBeNull();
    expect(read.budgets.issue_agent_seconds).toBe(0);
    expect(read.deploy.shows_issue).toBeNull();
    expect(RUN_STAGES).toHaveLength(11);
    expect(RUN_STAGES).not.toContain("issue");
  });

  it("a run record with an issue, an issue pass's seconds and a deploy that showed the issue round-trips through JSON and the schema (SPEC §4.8)", () => {
    const rec = record({ date: "2026-10-24" });
    rec.issue = {
      attempted: true, repair_rounds: 1, outcome: "ok", started_at: "2026-10-24T04:00:00+08:00", ended_at: "2026-10-24T04:14:30+08:00",
      development_count: 5, learn: "new", note: null,
    };
    rec.budgets = budgetsFrom([], { agentSeconds: 700, repairRounds: 1, issueAgentSeconds: 612 });
    rec.deploy = { ...rec.deploy, triggered: true, ready_at: "2026-10-24T04:16:10+08:00", shows_date: "2026-10-24", shows_edition: "full", shows_issue: "2026-10-24" };
    closeRecord(rec, { outcome: "published_full", errorCode: "E_ISSUE", edition: "full", late: false, finishedAt: at("2026-10-24", "04:17") });
    const back = RunRecord.parse(JSON.parse(JSON.stringify(rec)));
    expect(back).toEqual(rec);
    expect(back.issue?.outcome).toBe("ok");
    expect(back.budgets.issue_agent_seconds).toBe(612);
    expect(back.deploy.shows_issue).toBe("2026-10-24");
    // A failed issue on a published edition keeps E_ISSUE as the record's code, and the run line still reads one outcome.
    expect(back.error_code).toBe("E_ISSUE");
    // The deploy block is strict: a key of another shape is refused, and shows_issue is one date or null.
    expect(RunRecord.safeParse({ ...rec, deploy: { ...rec.deploy, shows_issue: 5 } }).success).toBe(false);
    expect(RunRecord.safeParse({ ...rec, deploy: { ...rec.deploy, shows_issues: "2026-10-24" } }).success).toBe(false);
  });

  it("setStage writes Taipei times and adds the note; closeRecord fills the end of the record", () => {
    const rec = record();
    const t0 = at(D, "03:20");
    setStage(rec, "collect", { status: "degraded", started: t0, ended: t0 + 65_000, note: NOTES.collectorFailed("timeout") });
    expect(rec.stages.find((s) => s.id === "collect")).toEqual({
      id: "collect", status: "degraded", started_at: "2026-10-14T03:20:00+08:00", ended_at: "2026-10-14T03:21:05+08:00",
      note: "Collector failed (timeout); continuing with an empty, degraded pack.",
    });
    // A later status change keeps the times and the note it does not name.
    setStage(rec, "collect", { status: "failed" });
    expect(rec.stages.find((s) => s.id === "collect")).toMatchObject({ status: "failed", started_at: "2026-10-14T03:20:00+08:00",
      note: "Collector failed (timeout); continuing with an empty, degraded pack." });
    closeRecord(rec, { outcome: "published_data_only", errorCode: "E_AGENT", edition: "data_only", late: false, finishedAt: at(D, "04:20") + 9_000 });
    expect(rec).toMatchObject({ outcome: "published_data_only", error_code: "E_AGENT", edition: "data_only", late: false,
      finished_at: "2026-10-14T04:20:09+08:00" });
    expect(() => RunRecord.parse(rec)).not.toThrow();
  });

  it("setStage reaches the new zh stage by its name, between validate and publish", () => {
    const rec = record();
    setStage(rec, "zh", { status: "skipped", note: NOTES.notRun("data_only") });
    const i = rec.stages.findIndex((s) => s.id === "zh");
    expect(rec.stages[i - 1]!.id).toBe("validate");
    expect(rec.stages[i + 1]!.id).toBe("publish");
    expect(rec.stages[i]!.note).toBe("Not run: the data-only edition stands.");
    expect(() => setStage(rec, "nope" as never, { status: "ok" })).toThrow(/no nope stage/);
  });

  it("closeRecord takes every error code of §8.2's table (E_ZH and E_ISSUE among them) and null, and refuses any other without changing the record", () => {
    const table = ["E_ARCH", "E_NODE", "E_CONFIG", "E_NET", "E_GIT", "E_CLOCK", "E_CLI", "E_AUTH", "E_PUSH", "E_METRICS", "E_DATA_ONLY", "E_ZH", "E_ISSUE", "E_SANDBOX",
      "E_LIMIT", "E_AGENT", "E_TIMEOUT", "E_VALIDATION", "E_PUBLISH", "E_TOO_LATE", "E_SIMULATED", "E_INTERNAL"];
    expect([...ERROR_CODES]).toEqual(table);
    for (const errorCode of table) {
      const rec = record();
      closeRecord(rec, { outcome: "failed", errorCode, edition: null, late: false, finishedAt: at(D, "04:00") });
      expect(rec.error_code).toBe(errorCode);
      expect(() => RunRecord.parse(rec), errorCode).not.toThrow();
    }
    const rec = record();
    closeRecord(rec, { outcome: "published_full", errorCode: null, edition: "full", late: true, finishedAt: at(D, "08:10") });
    expect(rec).toMatchObject({ error_code: null, late: true, edition: "full" });
    // The code Cyber's run had for a hidden item is gone, and so is a made-up or lower-case one.
    for (const bad of ["E_WITHHOLD", "E_FOO", "e_zh", "E_ZH ", "", "ZH"]) {
      const r = record();
      expect(() => closeRecord(r, { outcome: "failed", errorCode: bad, edition: null, late: false, finishedAt: at(D, "04:00") }), bad).toThrow(`closeRecord: ${bad} is not one of the run's error codes.`);
      expect(r.outcome).toBeNull();
      expect(r.finished_at).toBeNull();
    }
  });

  it("closeRecord takes each of the three editions and each outcome the schema names", () => {
    for (const outcome of RUN_OUTCOMES) {
      for (const edition of [...EDITIONS, null]) {
        const rec = record();
        closeRecord(rec, { outcome, errorCode: null, edition, late: false, finishedAt: at(D, "04:00") });
        expect(() => RunRecord.parse(rec), `${outcome} ${edition}`).not.toThrow();
      }
    }
  });

  it("runIdFor gives the Taipei start as YYYYMMDD-HHMMSS, across the UTC day boundary too (§4.8)", () => {
    expect(runIdFor(at(D, "03:15") + 2_999)).toBe("20261014-031502");
    expect(runIdFor(Date.parse("2026-10-13T20:00:00Z"))).toBe("20261014-040000");
    expect(runIdFor(Date.parse("2026-10-13T16:00:00Z"))).toBe("20261014-000000");
    expect(runIdFor(Date.parse("2026-12-31T16:59:59Z"))).toBe("20270101-005959");
    expect(runIdFor(at(D, "23:59") + 59_000)).toBe("20261014-235959");
    expect(runIdFor(Date.now())).toMatch(/^\d{8}-\d{6}$/);
    expect(() => runIdFor(Number.NaN)).toThrow(/runIdFor: not a time/);
    expect(() => runIdFor(Number.POSITIVE_INFINITY)).toThrow(/runIdFor: not a time/);
    expect(() => runIdFor(Number.NEGATIVE_INFINITY)).toThrow(/runIdFor: not a time/);
    // The id passes the schema's RunId, and a record built from it passes RunRecord.
    expect(() => RunRecord.parse(record())).not.toThrow();
  });

  it("every time a record holds is a Taipei timestamp with its +08:00 offset", () => {
    const rec = record();
    runStages(rec, RUN_STAGES.length);
    closeRecord(rec, { outcome: "published_full", errorCode: null, edition: "full", late: false, finishedAt: at(D, "04:10") });
    const stamps = [rec.started_at, rec.finished_at, ...rec.stages.flatMap((s) => [s.started_at, s.ended_at])].filter((t): t is string => t !== null);
    expect(stamps.length).toBeGreaterThan(20);
    for (const t of stamps) expect(t, t).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/);
  });
});

describe("stage notes (§4.8: notes come only from these templates)", () => {
  const facts: WhatFacts = { date: D, errors: 12, repairs: 2, attempts: 2, agentMinutes: 22, hardStop: "04:25", publishUntil: "11:00" };

  const templates = (): string[] => [
    NOTES.dataOnlyRequested, NOTES.startedAfterHardStop("04:25"), NOTES.alreadyPublished("03:56"), NOTES.tooLate("11:00"), NOTES.tooEarly("03:15"),
    NOTES.cyberRun("04:30", "05:30"), NOTES.replaced("03:56"), NOTES.depsChanged, NOTES.notValid,
    NOTES.restored, NOTES.restarted("abc1234"), NOTES.collectorFailed("timeout"), NOTES.collectorFailed("error"), NOTES.reusedMetrics(D),
    NOTES.dataOnlyUpSince("03:28"), NOTES.dataOnlyFailed, NOTES.intakeUnavailable, NOTES.reusedFrom("20261014-031502"), NOTES.dryRunValid(D),
    NOTES.staleLock("02:31"), NOTES.droppedPending(1), NOTES.droppedPending(2), NOTES.dryRunTree, NOTES.rungWatchSkipped, NOTES.flagsSkipped,
    NOTES.tooLittleTime("04:25"), NOTES.notInDryRun, NOTES.missedTarget("data_only", "03:41", "03:35"), NOTES.missedTarget("full", "04:21", "04:15"),
    NOTES.siteNotShowing(1), NOTES.siteNotShowing(8), NOTES.notReached(1), NOTES.notReached(12), NOTES.simulated, NOTES.notRun("metrics"),
    NOTES.notRun("cli"), NOTES.notRun("data_only"), NOTES.notRun("hard_stop"), NOTES.pendingNotPushed,
    NOTES.issueFailed("E_ISSUE"), NOTES.issueFailed("E_METRICS"), NOTES.issueTooLate, NOTES.issueNoDay, NOTES.issueFlag, NOTES.issueSimulated,
    NOTES.issueDue, NOTES.siteNotShowing(1, "issue"), NOTES.siteNotShowing(8, "issue"), NOTES.siteNotShowing(8, "edition"),
    ...ERROR_CODES.filter((c) => c !== "E_ZH").map((c) => NOTES.failure(c, facts)),
    NOTES.failure("E_TIMEOUT", { ...facts, agentMinutes: null }), NOTES.failure("NOT_A_CODE", facts),
  ];

  it("every note text ends with a full stop, fits one stage, has no em dash and splits back to itself", () => {
    for (const t of templates()) {
      expect(t, t).toMatch(/\.$/);
      expect(t.length, t).toBeLessThanOrEqual(NOTE_MAX);
      expect(t, t).not.toContain(EM_DASH);
      expect(t, t).not.toContain("\n");
      expect(splitNotes(t), t).toEqual([t]);
    }
    const six = templates().slice(0, 6);
    expect(splitNotes(six.join(" "))).toEqual(six);
    expect(splitNotes(null)).toEqual([]);
    expect(splitNotes("")).toEqual([]);
    expect(splitNotes("  ")).toEqual([]);
  });

  it("gives the spec's words for the notes §8.2 names", () => {
    expect(NOTES.restored).toBe("Restored content/ left by an earlier run.");
    expect(NOTES.restarted("abc1234")).toBe("Restarted on the code synced from main (abc1234).");
    expect(NOTES.collectorFailed("timeout")).toBe("Collector failed (timeout); continuing with an empty, degraded pack.");
    expect(NOTES.collectorFailed("error")).toBe("Collector failed (error); continuing with an empty, degraded pack.");
    expect(NOTES.reusedMetrics(D)).toBe("Reused metrics/2026-10-14.json.");
    expect(NOTES.dataOnlyUpSince("03:28")).toBe("Data-only edition already up since 03:28.");
    expect(NOTES.dataOnlyFailed).toBe("Data-only edition not published.");
    expect(NOTES.intakeUnavailable).toBe("Report intake unavailable today.");
    expect(NOTES.reusedFrom("20261014-031502")).toBe("Reused from run 20261014-031502.");
    expect(NOTES.dryRunValid(D)).toBe("Dry run complete: drafts/2026-10-14.json is valid.");
    expect(NOTES.dryRunValid(D)).toBe(LINES.dryRunComplete(D));
    expect(NOTES.tooEarly(run.schedule.start)).toBe("Too early: the news window ends at 03:15; start the run then.");
    expect(NOTES.cyberRun(CYBER_RUN.start, CYBER_RUN.end)).toBe("Cyber's morning run is from 04:30 to 05:30: start the rerun from 05:30.");
    expect(NOTES.startedAfterHardStop(run.schedule.hard_stop)).toBe("Started after 04:25: no editorial pass today.");
    expect(NOTES.tooLate(run.schedule.publish_until)).toBe("Too late: nothing is published after 11:00.");
    expect(NOTES.simulated).toBe("Simulated failure (--simulate-failure).");
  });

  it("gives words for the small ones the stages need, singular for one", () => {
    expect(NOTES.staleLock("02:31")).toBe("Replaced a stale lock from 02:31.");
    expect(NOTES.droppedPending(1)).toBe("Dropped 1 unpushed edition commit left by an earlier run.");
    expect(NOTES.droppedPending(2)).toBe("Dropped 2 unpushed edition commits left by an earlier run.");
    expect(NOTES.missedTarget("data_only", "03:41", "03:35")).toBe("Data-only edition published at 03:41, after the 03:35 target.");
    expect(NOTES.missedTarget("full", "04:21", "04:15")).toBe("Full edition published at 04:21, after the 04:15 target.");
    expect(NOTES.siteNotShowing(1)).toBe("The site did not show this edition within 1 minute.");
    expect(NOTES.siteNotShowing(8)).toBe("The site did not show this edition within 8 minutes.");
    // R3: the same note for a Saturday's issue says "this issue"; the edition's words are unchanged whether or not `what` is given.
    expect(NOTES.siteNotShowing(8, "issue")).toBe("The site did not show this issue within 8 minutes.");
    expect(NOTES.siteNotShowing(1, "issue")).toBe("The site did not show this issue within 1 minute.");
    expect(NOTES.siteNotShowing(8, "edition")).toBe(NOTES.siteNotShowing(8));
    expect(NOTES.notReached(1)).toBe("1 link not reached in time.");
    expect(NOTES.notReached(12)).toBe("12 links not reached in time.");
    expect(NOTES.notInDryRun).toBe("Not run in a dry run.");
    expect(NOTES.rungWatchSkipped).toBe("Rung watch did not run today.");
    expect(NOTES.flagsSkipped).toBe("Safety flags did not run today.");
    expect(NOTES.notRun("metrics")).toBe("Not run: no metrics file.");
    expect(NOTES.notRun("cli")).toBe("Not run: the agent CLI or its sign-in token is missing.");
    expect(NOTES.notRun("data_only")).toBe("Not run: the data-only edition stands.");
    expect(NOTES.notRun("hard_stop")).toBe(NOTES.startedAfterHardStop("04:25"));
    expect(NOTES.pendingNotPushed).toBe("Commits left unpushed by an earlier run could not be pushed; the next run tries again.");
  });

  it("gives the spec's words for the Saturday issue's notes (SPEC §8.2 stage 9a and Reruns), each one sentence", () => {
    expect(NOTES.issueFailed("E_TIMEOUT")).toBe("Weekly issue not published (E_TIMEOUT).");
    expect(NOTES.issueFailed("E_ISSUE")).toBe("Weekly issue not published (E_ISSUE).");
    expect(NOTES.issueTooLate).toBe("Weekly issue not written: too late (it can be rerun from 05:30).");
    expect(NOTES.issueNoDay).toBe("Weekly issue not written: no day file is stored for this date.");
    expect(NOTES.issueFlag).toBe("Weekly issue not written: --no-issue or --data-only was set.");
    expect(NOTES.issueSimulated).toBe("Simulated issue failure (--simulate-issue-failure).");
    expect(NOTES.issueDue).toBe("Weekly issue due: the day file is published and the issue is not.");
    // lib/chat.ts (`ISSUE_NOTE_RES`, the reply's one line for a failed issue) reads the code back out of this note; keep its shape exactly.
    for (const code of ["E_TIMEOUT", "E_VALIDATION", "E_SIMULATED", "E_METRICS"]) {
      expect(/^Weekly issue not published \((E_[A-Z_]+)\)\.$/.exec(NOTES.issueFailed(code))?.[1]).toBe(code);
    }
  });

  it("tooLittleTime names the 6 minutes the re-check and links need before the end limit (§8.2 TIMEOUTS), taken from the clock's constant", () => {
    expect(P3_LIMITS.linksMinLeftMs).toBe(6 * MIN);
    expect(NOTES.tooLittleTime("04:25")).toBe("Not run: under 6 minutes left before 04:25.");
    expect(NOTES.tooLittleTime("11:00")).toBe("Not run: under 6 minutes left before 11:00.");
  });

  it("the notes' texts name no domain of Cyber's: no feed block, flood, hidden item, Gap or catalog name", () => {
    // The names are put together here so that tests/no-cyber-strings.test.ts, which scans this file too, does not read them as leftovers.
    const names = ["flood", "with" + "h", "gap", "block", ["K", "E", "V"].join(""), ["E", "P", "S", "S"].join(""), ["G", "H", "S", "A"].join(""), "score" + "board"];
    const re = new RegExp(names.map((n) => (n.length <= 3 ? `\\b${n}\\b` : n)).join("|"), "i");
    for (const t of templates()) expect(t, t).not.toMatch(re);
  });

  it("failure() is lib/chat.ts's whatHappened() and fits a note for every code, E_ZH's two sentences included", () => {
    for (const code of ERROR_CODES) {
      expect(NOTES.failure(code, facts), code).toBe(whatHappened(code, facts));
      expect(NOTES.failure(code, facts).length, code).toBeLessThanOrEqual(NOTE_MAX);
    }
    expect(NOTES.failure("NOT_A_CODE", facts)).toBe(whatHappened("E_INTERNAL", facts));
    // E_ZH reads as two sentences (§8.2); splitNotes() reads them as two notes, each whole.
    expect(NOTES.failure("E_ZH", facts)).toBe("The Chinese pass did not produce a valid edition; the English edition is published. Later runs translate its findings.");
    expect(splitNotes(NOTES.failure("E_ZH", facts))).toEqual([
      "The Chinese pass did not produce a valid edition; the English edition is published.", "Later runs translate its findings."]);
  });

  it("CHAT_READ_NOTES matches exactly the STAGE_NOTES texts of lib/chat.ts, and NOTES reuses them", () => {
    const chatTexts = [
      STAGE_NOTES.dataOnlyRequested, STAGE_NOTES.startedAfterHardStop("04:25"), STAGE_NOTES.alreadyPublished("03:56"), STAGE_NOTES.tooLate("11:00"),
      STAGE_NOTES.tooEarly("03:15"), STAGE_NOTES.cyberRun("04:30", "05:30"), STAGE_NOTES.replaced("03:56"), STAGE_NOTES.depsChanged, STAGE_NOTES.notValid,
    ];
    expect(Object.keys(STAGE_NOTES)).toHaveLength(9);
    expect(chatTexts.map((t) => CHAT_READ_NOTES.filter((re) => re.test(t)).length)).toEqual(chatTexts.map(() => 1));
    expect(chatTexts.map((t) => CHAT_READ_NOTES.findIndex((re) => re.test(t)))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(Object.keys(STAGE_NOTES)).toHaveLength(CHAT_READ_NOTES.length);
    expect([NOTES.dataOnlyRequested, NOTES.startedAfterHardStop("04:25"), NOTES.alreadyPublished("03:56"), NOTES.tooLate("11:00"),
      NOTES.tooEarly("03:15"), NOTES.cyberRun("04:30", "05:30"), NOTES.replaced("03:56"), NOTES.depsChanged, NOTES.notValid]).toEqual(chatTexts);
    // No note of the spec's own or the small ones is read by the chat edition.
    for (const t of [NOTES.restored, NOTES.staleLock("02:31"), NOTES.dataOnlyFailed, NOTES.notInDryRun, NOTES.pendingNotPushed, NOTES.simulated,
      NOTES.siteNotShowing(8), NOTES.reusedFrom("20261014-031502"), NOTES.failure("E_PUBLISH", facts)]) {
      expect(CHAT_READ_NOTES.some((re) => re.test(t)), t).toBe(false);
    }
    // Every regular expression is anchored, so a longer text that merely contains one is not read.
    for (const re of CHAT_READ_NOTES) expect(re.source.startsWith("^") && re.source.endsWith("$"), re.source).toBe(true);
  });

  describe("addNote", () => {
    it("joins with one space, skips repeats and empty notes, and keeps the notes in the order given", () => {
      const rec = record();
      addNote(rec, "preflight", NOTES.restored);
      addNote(rec, "preflight", "  ");
      addNote(rec, "preflight", "");
      addNote(rec, "preflight", NOTES.depsChanged);
      addNote(rec, "preflight", NOTES.restored);
      expect(rec.stages[0]!.note).toBe("Restored content/ left by an earlier run. Dependencies changed since the last npm ci.");
      // Notes on one stage do not reach another.
      expect(rec.stages[1]!.note).toBeNull();
      // Extra white space inside a note is collapsed to one space.
      addNote(rec, "collect", "Two   spaces\n and a line break.");
      expect(rec.stages[1]!.note).toBe("Two spaces and a line break.");
      // A note that is only white space leaves a null note null.
      addNote(rec, "links", " \n ");
      expect(rec.stages.at(-1)!.note).toBeNull();
    });

    it("adds a text of two sentences one sentence at a time, so adding it twice adds it once", () => {
      const rec = record();
      const text = NOTES.failure("E_ZH", { date: D, errors: 0, repairs: 0, attempts: 1, agentMinutes: null, hardStop: "04:25", publishUntil: "11:00" });
      addNote(rec, "zh", text);
      addNote(rec, "zh", text);
      expect(rec.stages.find((s) => s.id === "zh")!.note).toBe(text);
      expect(RunRecord.safeParse(rec).success).toBe(true);
    });

    it("any text of several sentences is added one sentence at a time, so adding it again adds nothing, and a sentence it shares with an earlier note is not repeated", () => {
      const rec = record();
      addNote(rec, "collect", "First one. Second one.");
      addNote(rec, "collect", "First one. Second one.");
      expect(rec.stages[1]!.note).toBe("First one. Second one.");
      addNote(rec, "collect", "Second one. Third one.");
      expect(rec.stages[1]!.note).toBe("First one. Second one. Third one.");
      expect(splitNotes(rec.stages[1]!.note)).toEqual(["First one.", "Second one.", "Third one."]);
    });

    it("past 200 characters keeps the notes the chat reads whatever their position, then the earliest others, whole and in order", () => {
      const busy = record();
      const early = [NOTES.staleLock("02:31"), NOTES.restored, NOTES.restarted("abc1234"), NOTES.droppedPending(2), NOTES.reusedFrom("20261014-031502")];
      for (const n of early) addNote(busy, "preflight", n);
      addNote(busy, "preflight", NOTES.depsChanged);
      addNote(busy, "preflight", NOTES.alreadyPublished("03:56"));
      const note = busy.stages[0]!.note!;
      expect(note.length).toBeLessThanOrEqual(NOTE_MAX);
      const kept = splitNotes(note);
      expect(kept).toContain(NOTES.depsChanged);
      expect(kept).toContain(NOTES.alreadyPublished("03:56"));
      // The others are whole notes from the start of the list, in their order, each one either kept or left out.
      const others = kept.filter((n) => !CHAT_READ_NOTES.some((re) => re.test(n)));
      expect(others.every((n) => early.includes(n))).toBe(true);
      expect(others).toEqual(early.filter((n) => others.includes(n)));
      expect(others[0]).toBe(early[0]);
      expect(kept.length).toBeLessThan(early.length + 2);
      // The chat-read notes keep the place they were added in, among the others.
      const order = kept.map((n) => [...early, NOTES.depsChanged, NOTES.alreadyPublished("03:56")].indexOf(n));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(() => RunRecord.parse(busy)).not.toThrow();
    });

    it("a later note that does not fit is left out, and a shorter one after it can still be kept", () => {
      const rec = record();
      const a = `${"A".repeat(118)}.`;       // 119
      const b = `${"B".repeat(88)}.`;        // 89: 119 + 1 + 89 = 209, too long
      const c = `${"C".repeat(58)}.`;        // 59: 119 + 1 + 59 = 179, fits
      addNote(rec, "draft", a);
      addNote(rec, "draft", b);
      expect(rec.stages.find((s) => s.id === "draft")!.note).toBe(a);
      addNote(rec, "draft", c);
      expect(rec.stages.find((s) => s.id === "draft")!.note).toBe(`${a} ${c}`);
      expect(rec.stages.find((s) => s.id === "draft")!.note!.length).toBe(179);
    });

    it("exactly 200 characters fits, and one more does not", () => {
      const rec = record();
      const a = `${"A".repeat(99)}.`;   // 100
      const b = `${"B".repeat(98)}.`;   // 99: 100 + 1 + 99 = 200
      const c = `${"C".repeat(99)}.`;   // 100: 100 + 1 + 100 = 201
      addNote(rec, "draft", a);
      addNote(rec, "draft", b);
      expect(rec.stages.find((s) => s.id === "draft")!.note!.length).toBe(200);
      const other = record();
      addNote(other, "draft", a);
      addNote(other, "draft", c);
      expect(other.stages.find((s) => s.id === "draft")!.note).toBe(a);
    });

    it("a single note of exactly 200 characters is kept whole, and one of 201 is cut to 200 ending in an ellipsis", () => {
      const rec = record();
      const exact = `${"E".repeat(199)}.`;
      addNote(rec, "draft", exact);
      expect(rec.stages.find((s) => s.id === "draft")!.note).toBe(exact);
      const over = record();
      addNote(over, "draft", `${"O".repeat(200)}.`);
      const cut = over.stages.find((s) => s.id === "draft")!.note!;
      expect(cut).toHaveLength(200);
      expect(cut.endsWith("…")).toBe(true);
      expect(cut.slice(0, 199)).toBe("O".repeat(199));
    });

    it("the notes kept past the limit may fill it exactly: 100 and 99 characters stay, a later one goes", () => {
      const rec = record();
      const a = `${"A".repeat(99)}.`;   // 100
      const b = `${"B".repeat(98)}.`;   // 99
      const c = `${"C".repeat(8)}.`;    // 9: 200 + 1 + 9 passes the limit
      addNote(rec, "draft", a);
      addNote(rec, "draft", b);
      addNote(rec, "draft", c);
      expect(rec.stages.find((s) => s.id === "draft")!.note).toBe(`${a} ${b}`);
      expect(rec.stages.find((s) => s.id === "draft")!.note!.length).toBe(200);
      // Added in another order, the earliest notes that fit are kept, so the last one goes.
      const other = record();
      for (const n of [c, a, b]) addNote(other, "draft", n);
      expect(splitNotes(other.stages.find((s) => s.id === "draft")!.note)).toEqual([c, a, b].filter((n) => n !== b));
    });

    it("keeps the chat-read notes first when they alone are many: the earliest stay and the rest go", () => {
      const rec = record();
      const chat = [NOTES.notValid, NOTES.cyberRun("04:30", "05:30"), NOTES.startedAfterHardStop("04:25")];
      for (const n of chat) addNote(rec, "publish", n);
      expect(chat.join(" ").length).toBeGreaterThan(NOTE_MAX);
      expect(splitNotes(rec.stages.find((s) => s.id === "publish")!.note)).toEqual(chat.slice(0, 2));
    });

    it("a chat-read note takes its place in the length once, so the others after it still fit", () => {
      const rec = record();
      const a = `${"A".repeat(59)}.`;   // 60
      const b = `${"B".repeat(59)}.`;
      const c = `${"C".repeat(59)}.`;
      addNote(rec, "preflight", NOTES.depsChanged);   // 43
      for (const n of [a, b, c]) addNote(rec, "preflight", n);
      // 43 + 1 + 60 + 1 + 60 = 165 fits and a third 60 would make 226: the chat-read note is counted once.
      expect(splitNotes(rec.stages[0]!.note)).toEqual([NOTES.depsChanged, a, b]);
      expect(rec.stages[0]!.note!.length).toBe(165);
    });

    it("a chat-read note added last pushes out the others, not the other way round", () => {
      const rec = record();
      const filler = [`${"F".repeat(98)}.`, `${"G".repeat(98)}.`];
      for (const n of filler) addNote(rec, "preflight", n);
      addNote(rec, "preflight", NOTES.depsChanged);
      const kept = splitNotes(rec.stages[0]!.note);
      expect(kept).toContain(NOTES.depsChanged);
      expect(kept[0]).toBe(filler[0]);
      expect(rec.stages[0]!.note!.length).toBeLessThanOrEqual(NOTE_MAX);
    });

    it("a note too long on its own (no template is) is cut, so the record still passes its schema", () => {
      const long = record();
      addNote(long, "metrics", `${"x".repeat(400)}.`);
      expect(long.stages[2]!.note!.length).toBeLessThanOrEqual(NOTE_MAX);
      expect(() => RunRecord.parse(long)).not.toThrow();
      expect(() => addNote(record(), "nope" as never, "x.")).toThrow(/no nope stage/);
    });

    it("setStage's note goes through addNote", () => {
      const rec = record();
      setStage(rec, "preflight", { status: "ok", note: NOTES.restored });
      setStage(rec, "preflight", { status: "ok", note: NOTES.depsChanged });
      setStage(rec, "preflight", { status: "ok", note: NOTES.restored });
      expect(rec.stages[0]!.note).toBe(`${NOTES.restored} ${NOTES.depsChanged}`);
    });
  });
});

describe("what these records show in the chat edition (§8.8): every chat-read note round-trips through chatInputFor and renderChat", () => {
  const content = sample();
  const english = content.briefs.find((b) => b.date === "2026-10-13")!;   // a full edition without the Chinese
  const dataOnly = content.briefs.find((b) => b.date === "2026-10-15")!;
  const chatSource = (date: string, runs: RunRecord[], extra: object = {}) => ({ date, content, runs, ...extra });
  const render = (input: ChatInput) => {
    const text = renderChat(input, SITE);
    checkChat(text, SITE);
    return text;
  };
  const notesLine = (text: string) => text.split("\n").find((l) => l.startsWith("Notes: ")) ?? "";

  /** A record that published `brief` with every stage ok, preflight carrying many other notes first. */
  function published(brief: typeof english, outcome: RunOutcome, extra: { stage: (typeof RUN_STAGES)[number]; note: string }): RunRecord {
    const rec = record({ date: brief.date });
    runStages(rec, RUN_STAGES.length, brief.edition === "data_only" ? ["draft", "validate", "zh", "publish"] : []);
    for (const n of [NOTES.staleLock("02:31"), NOTES.restored, NOTES.restarted("abc1234"), NOTES.droppedPending(2), NOTES.reusedFrom("20261014-031502")]) {
      addNote(rec, "preflight", n);
    }
    addNote(rec, extra.stage, extra.note);
    rec.data_only_published_at = at(brief.date, "03:19") ? `${brief.date}T03:19:50+08:00` : null;
    rec.full_published_at = brief.edition === "data_only" ? null : brief.published_at;
    rec.zh = zhNotRun("skipped_flag");
    rec.deploy = { triggered: true, ready_at: brief.published_at, shows_date: brief.date, shows_edition: brief.edition, shows_issue: null };
    closeRecord(rec, { outcome, errorCode: null, edition: brief.edition, late: false, finishedAt: at(brief.date, "04:05") });
    return RunRecord.parse(rec);
  }

  it("depsChanged, on preflight past 200 characters, reaches the Notes line", () => {
    const rec = published(english, "published_full", { stage: "preflight", note: NOTES.depsChanged });
    expect(rec.stages[0]!.note!.length).toBeGreaterThan(150);
    const input = chatInputFor(chatSource(english.date, [rec]));
    expect(input.kind).toBe("published");
    expect(notesLine(render(input))).toContain("Dependencies changed since the last npm ci");
  });

  it("replaced on the publish stage reaches the Notes line", () => {
    const rec = published(english, "published_full", { stage: "publish", note: NOTES.replaced("03:41") });
    expect(notesLine(render(chatInputFor(chatSource(english.date, [rec]))))).toContain("replaced the 03:41 edition (--force)");
  });

  it("notValid on the publish stage, after E_PUBLISH's own sentence, gives the NOT_VALID lines", () => {
    const rec = record({ date: dataOnly.date });
    runStages(rec, RUN_STAGES.length, []);
    setStage(rec, "publish", { status: "failed", ended: at(dataOnly.date, "04:05"), note: NOTES.failure("E_PUBLISH", { date: dataOnly.date, errors: 0, repairs: 0, attempts: 1,
      agentMinutes: null, hardStop: "04:25", publishUntil: "11:00" }) });
    addNote(rec, "publish", NOTES.notValid);
    addNote(rec, "publish", NOTES.restarted("abc1234"));
    expect(splitNotes(rec.stages.find((s) => s.id === "publish")!.note!)).toContain(NOTES.notValid);
    rec.data_only_published_at = dataOnly.published_at;
    rec.zh = zhNotRun("not_run");
    rec.deploy = { triggered: true, ready_at: dataOnly.published_at, shows_date: dataOnly.date, shows_edition: "data_only", shows_issue: null };
    closeRecord(rec, { outcome: "published_data_only", errorCode: "E_PUBLISH", edition: "data_only", late: false, finishedAt: at(dataOnly.date, "04:10") });
    const input = chatInputFor(chatSource(dataOnly.date, [RunRecord.parse(rec)]));
    expect(input).toMatchObject({ kind: "data_only", code: "E_PUBLISH", what: NOT_VALID.what, nextStep: NOT_VALID.nextStep.replaceAll("{date}", dataOnly.date) });
    expect(render(input)).toContain(`read the Validation lines in logs/${dataOnly.date}.daily.log`);
  });

  it("dataOnlyRequested is What happened for a data-only edition", () => {
    const rec = published(dataOnly, "published_data_only", { stage: "draft", note: NOTES.dataOnlyRequested });
    const input = chatInputFor(chatSource(dataOnly.date, [rec]));
    expect(input).toMatchObject({ kind: "data_only", code: null, what: "Data-only run requested (--data-only)." });
    expect(render(input)).toContain("\nWhat happened: Data-only run requested (--data-only).\n");
  });

  it("startedAfterHardStop is What happened, read from the note and not only from the start time", () => {
    for (const start of ["04:35", "03:17"]) {
      const rec = published(dataOnly, "published_data_only", { stage: "draft", note: NOTES.startedAfterHardStop("04:25") });
      rec.started_at = taipeiTimestamp(new Date(at(dataOnly.date, start)));
      const input = chatInputFor(chatSource(dataOnly.date, [rec]));
      expect(input, start).toMatchObject({ kind: "data_only", what: "Started after 04:25: no editorial pass today." });
      expect(render(input)).toContain("\nWhat happened: Started after 04:25: no editorial pass today.\n");
    }
  });

  it("alreadyPublished is the skip reason, also for a dry run, whose outcome is dry_run", () => {
    for (const dry of [false, true]) {
      const rec = record({ start: "06:12", trigger: dry ? "dry_run" : "manual" });
      setStage(rec, "preflight", { status: "ok", started: at(D, "06:12"), ended: at(D, "06:13"), note: NOTES.depsChanged });
      addNote(rec, "preflight", NOTES.alreadyPublished("03:53"));
      closeRecord(rec, { outcome: dry ? "dry_run" : "skipped", errorCode: null, edition: "full", late: false, finishedAt: at(D, "06:13") });
      const input = chatInputFor(chatSource(D, [RunRecord.parse(rec)]));
      expect(input).toMatchObject({ kind: "skipped", reason: "The full edition was already published at 03:53.", dryRun: dry });
      expect(render(input).split("\n")[0]).toBe(dry
        ? `**${SITE_NAME} ${D} · dry run (skipped).** The full edition was already published at 03:53.`
        : `**${SITE_NAME} ${D} · skipped.** The full edition was already published at 03:53.`);
    }
  });

  it("tooLate is the skip reason", () => {
    for (const dry of [false, true]) {
      const rec = record({ start: "11:05", trigger: dry ? "dry_run" : "schedule" });
      setStage(rec, "preflight", { status: "ok", note: NOTES.tooLate("11:00") });
      closeRecord(rec, { outcome: dry ? "dry_run" : "skipped", errorCode: null, edition: null, late: false, finishedAt: at(D, "11:06") });
      const input = chatInputFor(chatSource("2026-11-05", [RunRecord.parse(rec)]));
      expect(input).toMatchObject({ kind: "skipped", reason: "Too late: nothing is published after 11:00.", briefUrl: null });
      expect(render(input)).toContain("Too late: nothing is published after 11:00.");
    }
  });

  it("tooEarly is the skip reason (§8.2 \"Too early\")", () => {
    const rec = record({ start: "00:05", trigger: "manual" });
    setStage(rec, "preflight", { status: "ok", note: NOTES.tooEarly("03:15") });
    closeRecord(rec, { outcome: "skipped", errorCode: null, edition: null, late: false, finishedAt: at(D, "00:06") });
    const input = chatInputFor(chatSource("2026-11-05", [RunRecord.parse(rec)]));
    expect(input).toMatchObject({ kind: "skipped", reason: "Too early: the news window ends at 03:15; start the run then.", briefUrl: null });
    expect(render(input)).toContain(`**${SITE_NAME} 2026-11-05 · skipped.** Too early: the news window ends at 03:15; start the run then.`);
  });

  it("cyberRun is the skipped edition's reason (§8.2 \"Cyber's run\")", () => {
    for (const start of ["03:16", "05:29"]) {
      const rec = record({ start, trigger: "manual" });
      setStage(rec, "preflight", { status: "ok", note: NOTES.cyberRun(CYBER_RUN.start, CYBER_RUN.end) });
      closeRecord(rec, { outcome: "skipped", errorCode: null, edition: null, late: false, finishedAt: at(D, start) + MIN });
      const input = chatInputFor(chatSource("2026-11-05", [RunRecord.parse(rec)]));
      expect(input, start).toMatchObject({ kind: "skipped", reason: "Cyber's morning run is from 04:30 to 05:30: start the rerun from 05:30." });
    }
  });

  it("a skip reason the chat reads survives other notes on the preflight stage", () => {
    const rec = record({ start: "06:12", trigger: "manual" });
    for (const n of [NOTES.staleLock("02:31"), NOTES.restored, NOTES.restarted("abc1234"), NOTES.droppedPending(2), NOTES.reusedFrom("20261014-031502")]) addNote(rec, "preflight", n);
    addNote(rec, "preflight", NOTES.alreadyPublished("03:53"));
    closeRecord(rec, { outcome: "skipped", errorCode: null, edition: "full", late: false, finishedAt: at(D, "06:13") });
    expect(chatInputFor(chatSource(D, [RunRecord.parse(rec)]))).toMatchObject({ kind: "skipped", reason: "The full edition was already published at 03:53." });
  });

  it("a record with the Chinese pass switched off or not reached shows `Chinese not run` in the run line, and an attempt counted from the draft stage", () => {
    for (const outcome of ["skipped_flag", "not_run"] as const) {
      const rec = published(english, "published_full", { stage: "publish", note: NOTES.dataOnlyUpSince("03:19") });
      rec.zh = zhNotRun(outcome);
      rec.budgets = budgetsFrom([], { agentSeconds: 600, repairRounds: 2 });
      const text = render(chatInputFor(chatSource(english.date, [RunRecord.parse(rec)])));
      const line = text.split("\n").find((l) => l.startsWith("Run "))!;
      expect(line, outcome).toContain("1 attempt, 2 repairs");
      expect(line, outcome).toContain("Chinese not run");
      expect(line, outcome).toContain("data-only 03:19");
      expect(line, outcome).toMatch(/^Run 03:15–04:05 · /);
    }
    // A run whose draft stage was skipped made no attempt.
    const none = published(dataOnly, "published_data_only", { stage: "draft", note: NOTES.dataOnlyRequested });
    expect(runCounts([none])).toEqual({ attempts: 0, repairs: 0 });
  });

  it("a record that ended with E_ZH (P6) adds the chat's `Chinese edition not ready` note", () => {
    const rec = published(english, "published_full", { stage: "publish", note: NOTES.dataOnlyUpSince("03:19") });
    rec.zh = { attempted: true, repair_rounds: 1, strings: 17, backlog: 0, outcome: "failed" };
    rec.error_code = "E_ZH";
    const input = chatInputFor(chatSource(english.date, [RunRecord.parse(rec)]));
    expect(input.kind).toBe("published");
    expect(notesLine(render(input))).toContain("Chinese edition not ready (E_ZH)");
    expect(render(input)).toContain("Chinese failed");
  });

  it("stale or failed feeds in the first record show as `feeds stale` with their ids, from feedRecords()", () => {
    const rec = published(english, "published_full", { stage: "publish", note: NOTES.dataOnlyUpSince("03:19") });
    rec.feeds = feedRecords({ config, index: indexFile(D, { "journal-nature": { status: "stale", label: "STALE" }, eurekalert: { status: "failed", label: "FAIL" } }), prior: [], date: D });
    const input = chatInputFor(chatSource(english.date, [RunRecord.parse(rec)]));
    expect(notesLine(render(input))).toContain("feeds stale: journal-nature, eurekalert");
  });

  it("the usage window budgetsFrom() reads, at 80% or more, shows as the usage note, and below it does not", () => {
    const withUsage = (utilization: number) => {
      const rec = published(english, "published_full", { stage: "publish", note: NOTES.dataOnlyUpSince("03:19") });
      rec.budgets = budgetsFrom([{ toolUses: {}, usage: null, rateLimitUsage: { window: "five_hour", utilization }, safetyStops: 0 }], { agentSeconds: 900, repairRounds: 0 });
      return notesLine(render(chatInputFor(chatSource(english.date, [RunRecord.parse(rec)]))));
    };
    expect(withUsage(0.83)).toContain("usage 83% of 5-hour limit");
    expect(withUsage(0.8)).toContain("usage 80% of 5-hour limit");
    expect(withUsage(0.79)).not.toContain("usage");
  });

  it("the dropped count of soft_gates and the site check of deploy reach the Notes line", () => {
    const rec = published(english, "published_full", { stage: "publish", note: NOTES.dataOnlyUpSince("03:19") });
    rec.soft_gates = { checked: 3, dropped: 2, by_code: {} };
    rec.deploy = { triggered: true, ready_at: null, shows_date: "2026-10-12", shows_edition: "full", shows_issue: null };
    addNote(rec, "deploy", NOTES.siteNotShowing(8));
    const line = notesLine(render(chatInputFor(chatSource(english.date, [RunRecord.parse(rec)]))));
    expect(line).toContain("2 findings dropped (unverified)");
    expect(line).toContain("site not yet showing this edition");
  });

  it("lastRunRecords and runSpan read the records newRunRecord and closeRecord write", () => {
    const first = record({ trigger: "schedule" });
    const retry = record({ trigger: "retry", attempt: 2, start: "03:40" });
    runStages(first, 8);
    closeRecord(first, { outcome: "failed", errorCode: "E_AGENT", edition: null, late: false, finishedAt: at(D, "03:39") });
    runStages(retry, RUN_STAGES.length);
    closeRecord(retry, { outcome: "published_full", errorCode: null, edition: "full", late: false, finishedAt: at(D, "04:05") });
    const older = record({ trigger: "manual", start: "02:00" });
    expect(lastRunRecords([older, first, retry]).map((r) => r.run_id)).toEqual([first.run_id, retry.run_id]);
    expect(runSpan([first, retry])).toEqual({ start: first.started_at, end: retry.finished_at });
    expect(runCounts([first, retry])).toEqual({ attempts: 2, repairs: 0 });
  });
});

describe("the status file", () => {
  function two(): { start: RunRecord; end: RunRecord } {
    const end = record();
    runStages(end, RUN_STAGES.length);
    closeRecord(end, { outcome: "published_full", errorCode: null, edition: "full", late: false, finishedAt: at(D, "04:05") });
    const start = structuredClone(newRunRecord({ runId: end.run_id, trigger: "schedule", attempt: 1, startedAt: Date.parse(end.started_at), codeCommit: SHA }));
    return { start, end };
  }

  it("mergeRuns replaces a record with the same run_id in place, appends any other, and changes neither argument", () => {
    const { start, end } = two();
    const other = record({ trigger: "retry", attempt: 2, start: "03:40" });
    const existing = deepFreeze([structuredClone(start), structuredClone(other)]);
    const records = deepFreeze([structuredClone(end)]);
    const merged = mergeRuns(existing, records);
    expect(merged.map((r) => r.run_id)).toEqual([start.run_id, other.run_id]);
    expect(merged[0]!.outcome).toBe("published_full");   // the start record became its end record, in its place
    expect(merged[1]).toEqual(other);
    const added = deepFreeze(record({ trigger: "manual", start: "09:00" }));
    const appended = mergeRuns(existing, [added]);
    expect(appended.map((r) => r.trigger)).toEqual(["schedule", "retry", "manual"]);
    expect(appended[2]).toEqual(added);
    expect(appended[2]).not.toBe(added);
    appended[2]!.stages[0]!.note = "changed.";
    expect(added.stages[0]!.note).toBeNull();
    // Copies: a change to the result does not reach the input.
    merged[0]!.late = true;
    merged[1]!.stages[0]!.note = "changed.";
    expect(existing[0]!.late).toBe(false);
    expect(existing[1]!.stages[0]!.note).toBeNull();
    expect(records[0]!.late).toBe(false);
    // Several records at once, one replacing and one appended, in the order given.
    const many = mergeRuns([start], [end, other]);
    expect(many.map((r) => r.run_id)).toEqual([start.run_id, other.run_id]);
    expect(mergeRuns([], [])).toEqual([]);
    expect(mergeRuns([start], [])).toEqual([start]);
  });

  it("statusFileText writes the file publish commits: schema_version, date and the runs, checked against StatusFile, ending in a newline", () => {
    const { start, end } = two();
    const text = statusFileText(D, [start], [end]);
    expect(text.endsWith("\n")).toBe(true);
    expect(text.endsWith("\n\n")).toBe(false);
    const file = StatusFile.parse(JSON.parse(text));
    expect(file).toEqual({ schema_version: 1, date: D, runs: [end] });
    expect(Object.keys(JSON.parse(text))).toEqual(["schema_version", "date", "runs"]);
    expect(Object.keys(JSON.parse(text).runs[0])).toEqual(Object.keys(RunRecord.shape));
    expect(text).toBe(statusFileText(D, [], [end]));   // the same bytes whatever the start record was
    expect(text).not.toContain(EM_DASH);
    // No existing file: the first record is written as it is.
    expect(StatusFile.parse(JSON.parse(statusFileText(D, [], [start]))).runs).toEqual([start]);
  });

  it("statusFileText refuses a record or a date the schema refuses", () => {
    const { end } = two();
    const broken = structuredClone(end);
    broken.stages.pop();
    expect(() => statusFileText(D, [], [broken])).toThrow();
    expect(() => statusFileText("2026-13-45", [], [end])).toThrow();
    expect(() => statusFileText(D, [], [{ ...end, run_id: "not-a-run-id" }])).toThrow();
    expect(() => statusFileText(D, [], [{ ...end, error_code: "not a code" } as never])).toThrow();
  });

  it("a status file with these records loads as the site loads it, with no record skipped, and renders", () => {
    const dir = copyFolder();
    const { end } = two();
    // The English-only sample day: its status file replaced by one this module wrote.
    const date = "2026-10-13";
    const rec = record({ date });
    runStages(rec, RUN_STAGES.length);
    rec.zh = zhNotRun("skipped_flag");
    rec.pace_status = "ok";
    rec.feeds = feedRecords({ config, index: indexFile(date, {}), prior: [], date });
    rec.candidates = candidateCounts({ ranked: 33, kept: ["cand-01", "cand-02", "cand-03"] }, { candidates: [{ deep_read: true }, { deep_read: false }, { deep_read: true }] as never });
    rec.budgets = budgetsFrom([{ toolUses: { WebFetch: 4, Read: 2 }, usage: { input: 1200, output: 340 }, rateLimitUsage: null, safetyStops: 0 }], { agentSeconds: 800.4, repairRounds: 1 });
    rec.data_only_published_at = `${date}T03:19:50+08:00`;
    rec.full_published_at = `${date}T03:54:50+08:00`;
    rec.validation = { errors: 0, warnings: 1, codes: [] };
    rec.soft_gates = { checked: 3, dropped: 0, by_code: {} };
    rec.deploy = { triggered: true, ready_at: `${date}T03:56:00+08:00`, shows_date: date, shows_edition: "full", shows_issue: null };
    closeRecord(rec, { outcome: "published_full", errorCode: null, edition: "full", late: false, finishedAt: at(date, "04:05") });
    fs.writeFileSync(path.join(dir, "status", `${date}.json`), statusFileText(date, [], [rec]));
    expect(end.run_id).toBeTruthy();
    const lines: string[] = [];
    const loaded = loadContent(dir, { fresh: true, log: (l) => lines.push(l) });
    expect(lines).toEqual([]);
    const file = loaded.status.find((s) => s.date === date)!;
    expect(file.runs).toEqual([rec]);
    const input = chatInputFor({ date, content: loaded, runs: lastRunRecords(file.runs) });
    expect(input.kind).toBe("published");
    const text = renderChat(input, SITE);
    checkChat(text, SITE);
    expect(text).toContain("Run 03:15–04:05 · data-only 03:19 · 1 attempt, 1 repair · Chinese not run · ");
  });

  it("outcomeFor and exitCodeFor follow §8.2: 0 published (English-only too), skipped or dry run; 1 failed; 3 data-only", () => {
    const cases: [Parameters<typeof outcomeFor>[0], RunOutcome, 0 | 1 | 3][] = [
      [{ dryRun: false, skipped: false, full: "full", dataOnly: true }, "published_full", 0],
      [{ dryRun: false, skipped: false, full: "partial", dataOnly: true }, "published_partial", 0],
      [{ dryRun: false, skipped: false, full: "full", dataOnly: false }, "published_full", 0],   // a --force run that replaced a full edition
      [{ dryRun: false, skipped: false, full: null, dataOnly: true }, "published_data_only", 3],
      [{ dryRun: false, skipped: true, full: null, dataOnly: false }, "skipped", 0],
      [{ dryRun: false, skipped: true, full: null, dataOnly: true }, "skipped", 0],
      [{ dryRun: false, skipped: false, full: null, dataOnly: false }, "failed", 1],
      [{ dryRun: true, skipped: false, full: null, dataOnly: false }, "dry_run", 0],
      [{ dryRun: true, skipped: true, full: null, dataOnly: false }, "dry_run", 0],
      [{ dryRun: true, skipped: false, full: "full", dataOnly: true }, "dry_run", 0],
      // R3: an issue_due run published no edition itself, so the stored day file's edition makes it published_full or published_partial (exit 0).
      [{ dryRun: false, skipped: false, full: null, dataOnly: false, issueDue: "full" }, "published_full", 0],
      [{ dryRun: false, skipped: false, full: null, dataOnly: false, issueDue: "partial" }, "published_partial", 0],
      [{ dryRun: false, skipped: false, full: null, dataOnly: true, issueDue: "full" }, "published_full", 0],
      [{ dryRun: false, skipped: false, full: null, dataOnly: false, issueDue: null }, "failed", 1],
      [{ dryRun: false, skipped: false, full: null, dataOnly: true, issueDue: null }, "published_data_only", 3],
      [{ dryRun: true, skipped: false, full: null, dataOnly: false, issueDue: "full" }, "dry_run", 0],
      [{ dryRun: false, skipped: true, full: null, dataOnly: false, issueDue: "full" }, "skipped", 0],
    ];
    for (const [input, outcome, exit] of cases) {
      expect(outcomeFor(input), JSON.stringify(input)).toBe(outcome);
      expect(exitCodeFor(outcomeFor(input))).toBe(exit);
    }
    expect(RUN_OUTCOMES.map(exitCodeFor)).toEqual([0, 0, 3, 1, 0, 0]);
    // A run's own full edition wins over the stored one an issue_due run would have named; the key left out is the old behaviour.
    expect(outcomeFor({ dryRun: false, skipped: false, full: "partial", dataOnly: true, issueDue: "full" })).toBe("published_partial");
    expect(outcomeFor({ dryRun: false, skipped: false, full: null, dataOnly: false })).toBe("failed");
  });

  it("runErrorCode keeps the code stages 4 to 9 raised, adds E_ISSUE only for a failed issue stage, and never fails a published edition for it", () => {
    const failed = { outcome: "failed" as const };
    const ok = { outcome: "ok" as const };
    const none = null;
    // A failed, data-only or dry run carries its own code, else E_ISSUE when the issue stage failed, else none.
    for (const outcome of ["failed", "published_data_only", "dry_run"] as const) {
      expect(runErrorCode({ outcome, code: "E_AGENT", issue: none })).toBe("E_AGENT");
      expect(runErrorCode({ outcome, code: "E_AGENT", issue: failed })).toBe("E_AGENT");
      expect(runErrorCode({ outcome, code: null, issue: failed })).toBe("E_ISSUE");
      expect(runErrorCode({ outcome, code: null, issue: ok })).toBeNull();
      expect(runErrorCode({ outcome, code: null, issue: none })).toBeNull();
    }
    // A full or partial edition carries no code of the filing, but a Saturday whose issue failed keeps E_ISSUE (exit 0, the edition is out).
    for (const outcome of ["published_full", "published_partial"] as const) {
      expect(runErrorCode({ outcome, code: null, issue: failed })).toBe("E_ISSUE");
      expect(runErrorCode({ outcome, code: "E_PUBLISH", issue: failed })).toBe("E_ISSUE");
      expect(runErrorCode({ outcome, code: "E_PUBLISH", issue: ok })).toBeNull();
      expect(runErrorCode({ outcome, code: null, issue: none })).toBeNull();
      expect(exitCodeFor(outcome)).toBe(0);
    }
    // Only a failed outcome counts: a skipped or not-run issue record sets nothing, and a skipped run carries no code at all.
    for (const issue of ["skipped_flag", "skipped_late", "not_run", "ok"] as const) {
      expect(runErrorCode({ outcome: "published_full", code: null, issue: { outcome: issue } }), issue).toBeNull();
    }
    expect(runErrorCode({ outcome: "skipped", code: "E_AGENT", issue: failed })).toBeNull();
    // Every code it can return is one closeRecord accepts.
    const rec = record();
    for (const code of ["E_ISSUE", "E_AGENT", null]) {
      expect(() => closeRecord(rec, { outcome: "failed", errorCode: code, edition: null, late: false, finishedAt: at(D, "04:00") })).not.toThrow();
    }
  });

  it("runsJsonlLine writes one JSON line with the spec's keys in order", () => {
    const line = runsJsonlLine({
      date: D, run_id: "20261014-031502", trigger: "schedule", started: "2026-10-14T03:15:02+08:00", ended: "2026-10-14T04:05:40+08:00",
      outcome: "published_full", edition: "full", attempts: 1, repairs: 1, error_code: null, duration_s: 2678,
    });
    expect(line.endsWith("\n")).toBe(true);
    expect(line.slice(0, -1)).not.toContain("\n");
    expect(Object.keys(JSON.parse(line))).toEqual(["date", "run_id", "trigger", "started", "ended", "outcome", "edition", "attempts", "repairs",
      "error_code", "duration_s"]);
    expect(JSON.parse(line)).toMatchObject({ outcome: "published_full", error_code: null, duration_s: 2678 });
    // Keys given in another order, and a failure with its code, still come out in the spec's order.
    const failed = runsJsonlLine({
      duration_s: 5, error_code: "E_AGENT", repairs: 0, attempts: 2, edition: null, outcome: "failed", ended: "2026-10-14T04:20:00+08:00",
      started: "2026-10-14T04:19:55+08:00", trigger: "retry", run_id: "20261014-041955", date: D,
    });
    expect(Object.keys(JSON.parse(failed))[0]).toBe("date");
    expect(JSON.parse(failed)).toMatchObject({ edition: null, error_code: "E_AGENT", trigger: "retry" });
  });
});

function entry(id: string, over: Partial<FeedIndexEntry> = {}): FeedIndexEntry {
  const feed = config.sources.feeds.find((f) => f.id === id)!;
  const skip = !isCandidateFeed(feed);
  return {
    id, kind: feed.kind, status: skip ? "skipped" : "ok", label: skip ? "SKIP" : "OK", error_class: null, url_used: null, fallback_used: false,
    newest: skip ? null : "2026-10-13T21:00:00Z", items: 3, records: 7, bytes: 1000, requests: 1, sha256: null, fetched_at: skip ? null : "2026-10-14T03:18:12+08:00",
    note: null, ...over,
  };
}
function indexFile(date: string, over: Record<string, Partial<FeedIndexEntry>> = {}): FeedIndexFile {
  return { schema_version: 1, date, generated_at: "2026-10-14T03:21:00+08:00", feeds: config.sources.feeds.map((f) => entry(f.id, over[f.id])) };
}

describe("feeds, candidates and budgets", () => {
  const feedIds = config.sources.feeds.map((f) => f.id);
  const notRead = config.sources.feeds.filter((f) => !isCandidateFeed(f)).map((f) => f.id);

  function status(date: string, feeds: Record<string, Pick<FeedRecord, "status" | "stale_since">>, withStart = true): StatusFile {
    const r = record({ date });
    r.feeds = feedIds.map((id) => ({
      id, status: feeds[id]?.status ?? (notRead.includes(id) ? "skipped" : "ok"), newest: null, checked_at: `${date}T03:21:00+08:00`,
      stale_since: feeds[id]?.stale_since ?? null, records: null, note: null,
    }));
    // A later start record (feeds: []) must not hide the final record that holds the feeds.
    const start = record({ date, start: "08:30", trigger: "manual" });
    return StatusFile.parse({ schema_version: 1, date, runs: withStart ? [r, start] : [r] });
  }

  it("the registry has feeds collect reads and feeds it does not, and the cases below use both kinds", () => {
    expect(notRead.length).toBeGreaterThan(3);
    expect(notRead).toContain("openalex");
    expect(notRead).toContain("retraction-watch");
    expect(feedIds.length - notRead.length).toBeGreaterThan(30);
  });

  it("feedRecords: one per registry feed in order, from the index, with stale_since carried from the newest earlier status file", () => {
    const idx = indexFile(D, {
      "journal-nature": { status: "failed", label: "FAIL", error_class: "http_5xx", newest: "2026-10-11", records: 0, note: "The feed did not answer." },
      "journal-science": { status: "stale", label: "STALE", newest: "2026-10-10", records: 296 },
      "lab-deepmind": { status: "stale", label: "STALE", records: 12 },
      "journal-cell": { status: "failed", label: "FAIL" },
      pubmed: { status: "failed", label: "FAIL" },
    });
    const prior = [
      status("2026-10-13", { "journal-nature": { status: "failed", stale_since: "2026-10-11" }, "lab-deepmind": { status: "stale", stale_since: null } }),
      status("2026-10-12", { "journal-science": { status: "stale", stale_since: "2026-10-12" }, "journal-cell": { status: "failed", stale_since: "2026-10-09" } }),
      status("2026-10-11", { pubmed: { status: "failed", stale_since: "2026-10-11" } }),
    ];
    // pubmed failed on 10-11 but was ok in the newer 10-13 file, so its streak starts today.
    const rows = feedRecords({ config, index: idx, prior, date: D });
    expect(rows.map((r) => r.id)).toEqual(feedIds);
    for (const r of rows) expect(() => RunRecord.shape.feeds.element.parse(r), r.id).not.toThrow();
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by["journal-nature"]).toEqual({ id: "journal-nature", status: "failed", newest: "2026-10-11", checked_at: "2026-10-14T03:18:12+08:00",
      stale_since: "2026-10-11", records: null, note: "The feed did not answer." });
    expect(by["lab-deepmind"]).toMatchObject({ status: "stale", stale_since: "2026-10-13", records: 12 });   // stale yesterday with no date: that file's date
    expect(by["journal-science"]).toMatchObject({ status: "stale", stale_since: D, records: 296 });           // ok yesterday: a new streak
    expect(by["journal-cell"]).toMatchObject({ status: "failed", stale_since: D });                           // ok yesterday, failed the day before
    expect(by.pubmed).toMatchObject({ status: "failed", stale_since: D });
    expect(by["journal-pnas"]).toEqual({ id: "journal-pnas", status: "ok", newest: "2026-10-13T21:00:00Z", checked_at: "2026-10-14T03:18:12+08:00",
      stale_since: null, records: 7, note: null });
    expect(by.openalex).toMatchObject({ status: "skipped", checked_at: idx.generated_at, records: null, stale_since: null, newest: null });

    // The order of `prior` and files dated D or later do not matter.
    const shuffled = [prior[2]!, status(D, { "journal-science": { status: "failed", stale_since: "2026-10-01" } }), prior[0]!, prior[1]!];
    expect(feedRecords({ config, index: idx, prior: shuffled, date: D })).toEqual(rows);
    // A gap day without a status file: the newest earlier file still carries.
    expect(feedRecords({ config, index: idx, prior: [prior[1]!], date: D }).find((r) => r.id === "journal-cell")!.stale_since).toBe("2026-10-09");
    // No earlier file: the streak starts today.
    expect(feedRecords({ config, index: idx, prior: [], date: D }).find((r) => r.id === "journal-nature")!.stale_since).toBe(D);
  });

  it("feedRecords reads the final record that holds feeds, not a later start record that holds none", () => {
    const idx = indexFile(D, { "journal-nature": { status: "failed", label: "FAIL" } });
    const prior = [status("2026-10-13", { "journal-nature": { status: "failed", stale_since: "2026-10-10" } }, true)];
    expect(prior[0]!.runs.at(-1)!.feeds).toEqual([]);
    expect(feedRecords({ config, index: idx, prior, date: D }).find((r) => r.id === "journal-nature")!.stale_since).toBe("2026-10-10");
  });

  it("feedRecords reads the last record that holds feeds when several do, and a record with one feed row is one that holds feeds", () => {
    const idx = indexFile(D, { "journal-nature": { status: "failed", label: "FAIL" } });
    const rowOf = (id: string, st: FeedRecord["status"], since: string | null, date: string): FeedRecord => ({
      id, status: st, newest: null, checked_at: `${date}T03:21:00+08:00`, stale_since: since, records: null, note: null });
    const date = "2026-10-13";
    const first = record({ date });
    first.feeds = [rowOf("journal-nature", "failed", "2026-10-05", date)];                 // the first run: failed since the 5th
    const retry = record({ date, start: "04:00", trigger: "manual", attempt: 2 });
    retry.feeds = [rowOf("journal-nature", "ok", null, date)];                              // the last run that holds feeds: ok again
    const start = record({ date, start: "08:30", trigger: "manual" });                     // a later start record, no feeds
    const both = StatusFile.parse({ schema_version: 1, date, runs: [first, retry, start] });
    const since = (file: StatusFile) => feedRecords({ config, index: idx, prior: [file], date: D }).find((r) => r.id === "journal-nature")!.stale_since;
    expect(since(both)).toBe(D);   // the retry's ok row wins: a new streak
    // With the two held the other way round the failed row is the last one, and its streak carries.
    expect(since(StatusFile.parse({ schema_version: 1, date, runs: [retry, first, start] }))).toBe("2026-10-05");
    // A record with exactly one feed row holds feeds.
    expect(first.feeds).toHaveLength(1);
    expect(since(StatusFile.parse({ schema_version: 1, date, runs: [first] }))).toBe("2026-10-05");
  });

  it("feedRecords starts a new streak when the feed was ok or skipped in the newest file, whatever stale_since that row carries", () => {
    const idx = indexFile(D, { "journal-nature": { status: "failed", label: "FAIL" } });
    const since = (st: FeedRecord["status"]) => {
      const file = status("2026-10-13", { "journal-nature": { status: st, stale_since: "2026-10-01" } }, false);
      return feedRecords({ config, index: idx, prior: [file], date: D }).find((r) => r.id === "journal-nature")!.stale_since;
    };
    expect(since("failed")).toBe("2026-10-01");
    expect(since("stale")).toBe("2026-10-01");
    expect(since("ok")).toBe(D);
    expect(since("skipped")).toBe(D);
  });

  it("feedRecords carries from the newest earlier file that lists the feed, passing one whose final record lacks it", () => {
    const idx = indexFile(D, { "journal-nature": { status: "failed", label: "FAIL" } });
    const noRows = (date: string): StatusFile => StatusFile.parse({ schema_version: 1, date, runs: [record({ date })] });
    const partial = (date: string): StatusFile => {
      const r = record({ date });
      r.feeds = feedRecords({ config, index: indexFile(date), prior: [], date }).filter((f) => f.id !== "journal-nature");
      return StatusFile.parse({ schema_version: 1, date, runs: [r] });
    };
    const older = status("2026-10-11", { "journal-nature": { status: "failed", stale_since: "2026-10-08" } }, false);
    const rows = (prior: StatusFile[]) => feedRecords({ config, index: idx, prior, date: D }).find((r) => r.id === "journal-nature")!.stale_since;
    expect(rows([noRows("2026-10-13"), older])).toBe("2026-10-08");   // a day with no feed rows at all
    expect(rows([partial("2026-10-13"), older])).toBe("2026-10-08");   // a day whose rows lack this feed
    expect(rows([noRows("2026-10-13"), partial("2026-10-12")])).toBe(D);   // no file lists it: a new streak
  });

  it("feedRecords with no index for D: every feed collect reads failed with nothing read, and the others skipped", () => {
    for (const idx of [null, indexFile("2026-10-13")]) {
      const rows = feedRecords({ config, index: idx, prior: [status("2026-10-13", { "journal-nature": { status: "failed", stale_since: "2026-10-12" } })],
        date: D, checkedAt: "2026-10-14T03:22:00+08:00" });
      expect(rows.map((r) => r.id)).toEqual(feedIds);
      for (const r of rows) {
        const skipped = notRead.includes(r.id);
        expect(r, r.id).toMatchObject({ status: skipped ? "skipped" : "failed", newest: null, checked_at: "2026-10-14T03:22:00+08:00", records: null, note: null });
        expect(r.stale_since, r.id).toBe(skipped ? null : r.id === "journal-nature" ? "2026-10-12" : D);
      }
    }
  });

  it("feedRecords: a feed missing from the index is failed when collect reads it and skipped when it does not", () => {
    const idx = indexFile(D);
    const short: FeedIndexFile = { ...idx, feeds: idx.feeds.filter((f) => f.id !== "journal-nature" && f.id !== "openalex") };
    const rows = Object.fromEntries(feedRecords({ config, index: short, prior: [], date: D }).map((r) => [r.id, r]));
    expect(rows["journal-nature"]).toMatchObject({ status: "failed", stale_since: D, records: null });
    expect(rows.openalex).toMatchObject({ status: "skipped", stale_since: null, records: null });
  });

  it("feedRecords' checked_at: the feed's fetch time, else the time collect ended, else the index's time, else now", () => {
    const idx = indexFile(D, { "journal-nature": { fetched_at: null } });
    const a = Object.fromEntries(feedRecords({ config, index: idx, prior: [], date: D, checkedAt: "2026-10-14T03:30:00+08:00" }).map((r) => [r.id, r.checked_at]));
    expect(a["journal-pnas"]).toBe("2026-10-14T03:18:12+08:00");
    expect(a["journal-nature"]).toBe("2026-10-14T03:30:00+08:00");
    const b = Object.fromEntries(feedRecords({ config, index: idx, prior: [], date: D }).map((r) => [r.id, r.checked_at]));
    expect(b["journal-nature"]).toBe(idx.generated_at);
    const c = feedRecords({ config, index: null, prior: [], date: D }).find((r) => r.id === "journal-nature")!;
    expect(c.checked_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/);
    expect(Math.abs(Date.parse(c.checked_at) - Date.now())).toBeLessThan(5_000);
  });

  it("feedRecords keeps `records` for an ok or stale feed and drops it for a failed one", () => {
    const idx = indexFile(D, { "journal-nature": { status: "failed", label: "FAIL", records: 9 }, "journal-science": { status: "stale", label: "STALE", records: 9 },
      "journal-cell": { status: "ok", records: 0 } });
    const by = Object.fromEntries(feedRecords({ config, index: idx, prior: [], date: D }).map((r) => [r.id, r]));
    expect(by["journal-nature"]!.records).toBeNull();
    expect(by["journal-science"]!.records).toBe(9);
    expect(by["journal-cell"]!.records).toBe(0);
  });

  it("priorStatus reads D-days to D-1, newest first, skipping missing, invalid and misdated files", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ut-status-"));
    tmp.push(dir);
    fs.mkdirSync(path.join(dir, "status"));
    const put = (name: string, value: unknown) => fs.writeFileSync(path.join(dir, "status", `${name}.json`), typeof value === "string" ? value : JSON.stringify(value));
    put("2026-10-13", status("2026-10-13", {}));
    put("2026-10-11", status("2026-10-11", {}));
    put("2026-10-10", "{ not json");
    put("2026-10-09", { ...status("2026-10-08", {}) });   // its date is not its name
    put("2026-10-08", { schema_version: 1, date: "2026-10-08", runs: [{ run_id: "x" }] });   // fails the schema
    put("2026-10-14", status(D, {}));                      // D itself is never prior
    put("2026-09-29", status("2026-09-29", {}));           // 15 days before D
    put("2026-09-30", status("2026-09-30", {}));           // 14 days before D: the default reaches it
    expect(priorStatus(dir, D).map((s) => s.date)).toEqual(["2026-10-13", "2026-10-11", "2026-09-30"]);
    expect(priorStatus(dir, D, 1).map((s) => s.date)).toEqual(["2026-10-13"]);
    expect(priorStatus(dir, D, 2).map((s) => s.date)).toEqual(["2026-10-13"]);
    expect(priorStatus(dir, D, 3).map((s) => s.date)).toEqual(["2026-10-13", "2026-10-11"]);
    expect(priorStatus(dir, D, 14).map((s) => s.date)).toEqual(["2026-10-13", "2026-10-11", "2026-09-30"]);
    expect(priorStatus(dir, D, 13).map((s) => s.date)).toEqual(["2026-10-13", "2026-10-11"]);
    expect(priorStatus(dir, D, 15).map((s) => s.date)).toEqual(["2026-10-13", "2026-10-11", "2026-09-30", "2026-09-29"]);
    expect(priorStatus(dir, D, 0)).toEqual([]);
    expect(priorStatus(path.join(dir, "missing"), D)).toEqual([]);
    // The site-content sample holds the status files of 2026-10-12 to 2026-10-18 and, from R2, of the day files 2026-10-19 to 2026-11-04.
    expect(priorStatus(SITE_CONTENT, "2026-10-19").map((s) => s.date)).toEqual(
      ["2026-10-18", "2026-10-17", "2026-10-16", "2026-10-15", "2026-10-14", "2026-10-13", "2026-10-12"]);
    expect(priorStatus(SITE_CONTENT, addDays("2026-11-04", 30))).toEqual([]);
  });

  it("candidateCounts counts the scored, kept and deep-read candidates of collect's cut list and pack (two arguments, null unless both)", () => {
    const pack = (n: number, deep: number) => ({ candidates: Array.from({ length: n }, (_, i) => ({ deep_read: i < deep })) as never });
    const log = (ranked: number, kept: number) => ({ ranked, kept: Array.from({ length: kept }, (_, i) => `cand-${String(i + 1).padStart(2, "0")}`) });
    expect(candidateCounts(log(32, 12), pack(12, 9))).toEqual({ ranked: 32, kept: 12, deep_read: 9 });
    expect(candidateCounts(log(0, 0), pack(0, 0))).toEqual({ ranked: 0, kept: 0, deep_read: 0 });
    expect(candidateCounts(null, pack(12, 9))).toBeNull();
    expect(candidateCounts(log(32, 12), null)).toBeNull();
    expect(candidateCounts(null, null)).toBeNull();
    // `kept` counts the cut list's ids, not the pack's candidates; `deep_read` counts the pack's marked ones.
    expect(candidateCounts(log(40, 3), pack(5, 5))).toEqual({ ranked: 40, kept: 3, deep_read: 5 });
    const rec = record();
    rec.candidates = candidateCounts(log(32, 12), pack(12, 9));
    expect(() => RunRecord.parse(rec)).not.toThrow();
  });

  const tx = (o: Partial<BudgetTranscript> = {}): BudgetTranscript => ({ toolUses: {}, usage: null, rateLimitUsage: null, safetyStops: 0, ...o });

  it("budgetsFrom sums an attempt's transcripts: calls, tokens, the last usage window, safety stops, and takes the Chinese pass's time", () => {
    const first = tx({ toolUses: { WebFetch: 2, WebSearch: 1, Read: 1 }, usage: { input: 1500, output: 300 }, rateLimitUsage: { window: "seven_day", utilization: 0.41 }, safetyStops: 1 });
    const repair = tx({ toolUses: { WebFetch: 1 }, usage: { input: 200, output: 50 }, rateLimitUsage: { window: "five_hour", utilization: 0.83 } });
    const noUsage = tx({ toolUses: { WebSearch: 1 }, safetyStops: 2 });
    expect(budgetsFrom([first, repair, noUsage], { agentSeconds: 1234.6, repairRounds: 1 })).toEqual({
      agent_seconds: 1235, zh_agent_seconds: 0, issue_agent_seconds: 0, web_fetches: 3, web_searches: 2, repair_rounds: 1, tokens_in: 1700, tokens_out: 350,
      usage: { window: "five_hour", utilization: 0.83 }, safety_stops: 3,
    });
    // No transcript with usage: tokens null; usage from the newest transcript that reported one.
    expect(budgetsFrom([noUsage], { agentSeconds: 0, repairRounds: 0 })).toEqual({
      agent_seconds: 0, zh_agent_seconds: 0, issue_agent_seconds: 0, web_fetches: 0, web_searches: 1, repair_rounds: 0, tokens_in: null, tokens_out: null, usage: null,
      safety_stops: 2,
    });
    expect(budgetsFrom([first, noUsage], { agentSeconds: 60, repairRounds: 0 }).usage).toEqual({ window: "seven_day", utilization: 0.41 });
    expect(budgetsFrom([], { agentSeconds: 0, repairRounds: 0 })).toEqual(record().budgets);
    // The Chinese pass's time is its own number, rounded, and never negative; absent it is 0.
    expect(budgetsFrom([first], { agentSeconds: 900, repairRounds: 2, zhAgentSeconds: 540.4 })).toMatchObject({ agent_seconds: 900, zh_agent_seconds: 540 });
    expect(budgetsFrom([first], { agentSeconds: -5, repairRounds: -1, zhAgentSeconds: -1 })).toMatchObject({ agent_seconds: 0, zh_agent_seconds: 0, repair_rounds: 0 });
    // The issue pass's time (R3) is its own number too: rounded, never negative, absent it is 0.
    expect(budgetsFrom([first], { agentSeconds: 900, repairRounds: 2, issueAgentSeconds: 612.6 })).toMatchObject({ agent_seconds: 900, zh_agent_seconds: 0, issue_agent_seconds: 613 });
    expect(budgetsFrom([first], { agentSeconds: 900, repairRounds: 2, issueAgentSeconds: -3 })).toMatchObject({ issue_agent_seconds: 0 });
    const rec = record();
    rec.budgets = budgetsFrom([first, repair], { agentSeconds: 900, repairRounds: 2, zhAgentSeconds: 540, issueAgentSeconds: 300 });
    expect(() => RunRecord.parse(rec)).not.toThrow();
  });

  it("budgetsFrom counts only WebFetch and WebSearch, and a usage figure is never below 0", () => {
    const t = tx({ toolUses: { WebFetch: 4, WebSearch: 3, Bash: 9, Read: 9, Write: 9 }, rateLimitUsage: { window: "five_hour", utilization: -0.2 } });
    const b = budgetsFrom([t], { agentSeconds: 1, repairRounds: 0 });
    expect(b.web_fetches).toBe(4);
    expect(b.web_searches).toBe(3);
    expect(b.usage).toEqual({ window: "five_hour", utilization: 0 });
    // Tokens add up even when only some transcripts report them: an unreported one adds nothing.
    expect(budgetsFrom([tx({ usage: { input: 10, output: 5 } }), tx(), tx({ usage: { input: 1, output: 1 } })], { agentSeconds: 1, repairRounds: 0 }))
      .toMatchObject({ tokens_in: 11, tokens_out: 6 });
    // A transcript that reported usage of 0 still counts as having reported.
    expect(budgetsFrom([tx({ usage: { input: 0, output: 0 } })], { agentSeconds: 1, repairRounds: 0 })).toMatchObject({ tokens_in: 0, tokens_out: 0 });
  });
});

describe("cache paths the records are built from", () => {
  it("the feed index feedRecords() reads is the one collect writes, cache/feeds/index.json", () => {
    expect(path.relative("/r", cachePaths("/r").feedIndex)).toBe("cache/feeds/index.json");
    expect(path.basename(cachePaths("/r").feedIndex)).toBe("index.json");
  });
});

describe("the issue notes the status file writes and the chat edition reads (SPEC §4.8, §8.8)", () => {
  it("reads the cause of a failed issue back from NOTES.issueFailed for every error code, and from nothing else", () => {
    for (const code of ERROR_CODES) {
      const note = NOTES.issueFailed(code);
      expect(ISSUE_NOTE_RES.failed.exec(note)?.[1], code).toBe(code);
    }
    for (const other of [NOTES.issueTooLate, NOTES.issueNoDay, NOTES.issueFlag, NOTES.issueSimulated, "Weekly issue not published.", "Weekly issue not published (e_issue)."]) {
      expect(ISSUE_NOTE_RES.failed.exec(other), other).toBeNull();
    }
  });

  it("writes the three not-written notes as the chat edition's issue lines plus a full stop, so the two cannot drift apart", () => {
    expect(NOTES.issueTooLate).toBe(`${ISSUE_LINES.tooLate}.`);
    expect(NOTES.issueFlag).toBe(`${ISSUE_LINES.flag}.`);
    expect(NOTES.issueNoDay).toBe(`${ISSUE_LINES.noDay}.`);
  });

  it("carries a skipped or failed issue record's note unchanged into the record issueNotRun builds", () => {
    for (const [outcome, note] of [["skipped_late", NOTES.issueTooLate], ["skipped_flag", NOTES.issueFlag], ["not_run", NOTES.issueNoDay]] as const) {
      const record = issueNotRun(outcome, note);
      expect(IssueRecord.parse(record).note).toBe(note);
      expect(record.attempted).toBe(false);
    }
  });
});

describe("failedFeedNames() lives with the other status helpers (SPEC §8.7, §8.8)", () => {
  it("is exported from scripts/lib/status.ts and is the function scripts/publish.ts re-exports", async () => {
    const publish = await import("@/scripts/publish");
    expect(typeof failedFeedNames).toBe("function");
    expect(publish.failedFeedNames).toBe(failedFeedNames);
    expect(failedFeedNames([], config)).toEqual([]);
  });
});
