// The P3 contract. Part one is Cyber's tests/p3-contract.test.ts adapted (docs/PROVENANCE.md): every module P3 adds or changes loads, the
// limits SPEC §8.2 states keep their values (each number pinned), every run-log line of scripts/lib/run-lines.ts reads as the code prints it
// and parses back, and no stub marker is left in the code the run loads. Part two is this project's: it reads the operator's runbook
// (docs/RUNBOOK.md) against the code it describes, so that a change to a next step, a flag, a time, a file name or a command that is not
// made in both places fails here. Each describe says which spec sentence it reads and how; where the spec leaves a choice, the test
// states the reading it holds to. Every word the repo scan bans (tests/no-cyber-strings.test.ts) is built from fragments, since that scan
// reads this file's comments too. Nothing here touches the network, the keychain or the repo's own logs/ and content/ folders.
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import run from "@/config/run.json";
import {
  CHAT_NOTES, CHECKOUT, CYBER_RUN, DRY_RUN_FILES, ERROR_CODES, NEXT_STEP, RERUN_BEFORE, RERUN_FROM, WHAT_HAPPENED, fallbackChat, heldLockLine, nextStepFor,
  type WhatFacts,
} from "@/lib/chat";
import { ANNIVERSARY_DAYS, DEEP_DIVE_LOOKBACK_DAYS, NEWS_DAYS, RECENT_DAYS, ROTATION_DAYS, WEEK_DAYS } from "@/lib/context";
import { loadConfig, type LoadedConfig } from "@/lib/config";
import { at } from "@/lib/dates";
import { HTML_TEXT_MAX } from "@/lib/html-text";
import { RUN_OUTCOMES } from "@/lib/schema/status";
import { secretsIn } from "@/lib/rules/safety";
import { SITE_NAME } from "@/lib/site";
import { ApplyError } from "@/lib/apply";
import { CASE_SKIPPED, REFUSAL, USAGE as AGENT_CHECK_USAGE, busyHours, inMorningHours, renderTable } from "@/scripts/agent-check";
import { USAGE as BACKFILL_USAGE, main as backfillMain, runBackfill, type PublishStateFn } from "@/scripts/backfill";
import {
  FIRST_ATTEMPT_SPARE_MS, STOP_SIGNALS, TIMEOUTS, WatchdogTimeout, attemptBudget, installEntryGuards, main as dailyMain, repairBudget, type GuardedProcess,
} from "@/scripts/daily";
import { main as contextMain } from "@/scripts/build-context";
import { DEFAULT_CLAUDE_BIN, DEFAULT_CLAUDE_CONFIG_DIR } from "@/scripts/lib/agent";
import { MIN, P3_LIMITS } from "@/scripts/lib/clock";
import { KEYCHAIN_SERVICE } from "@/scripts/lib/keychain";
import { STALE_AFTER_MS } from "@/scripts/lib/lock";
import { agentTranscript, issueTranscript, runPaths } from "@/scripts/lib/paths";
import { KEEP_DAYS, pruneCache, pruneRunFiles } from "@/scripts/lib/prune";
import { LINES, parseRunLine } from "@/scripts/lib/run-lines";
import { SNAPSHOT_HEADERS, SNAPSHOT_LIMITS } from "@/scripts/lib/snapshot";
import { NOTES, exitCodeFor } from "@/scripts/lib/status";
import { MIN_NODE_MAJOR, PreflightFail, checkNetwork, checkPlatform, clockRule, scheduleFor, takeRunLock, windowWait, type ClockState } from "@/scripts/preflight";
import { USAGE as PUBLISH_USAGE, PublishError, commitTitle, main as publishMain, publishState } from "@/scripts/publish";
import { INTAKE_LIMITS, LINKS_LIMITS, LOCK_HELD_LINE, intakeUrl, main as recheckMain } from "@/scripts/recheck";
import { MODEL_FLAG_SOURCE, MODEL_ID_SOURCE } from "./helpers/model-names";

const ROOT = path.resolve(__dirname, "..");
const read = (...p: string[]): string => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const exists = (...p: string[]): boolean => fs.existsSync(path.join(ROOT, ...p));
/** Whether a text holds a string or matches a pattern; a failed `expect` on this prints a message, not the whole file. */
const textHas = (text: string, needle: string | RegExp): boolean => (typeof needle === "string" ? text.includes(needle) : needle.test(text));

// ── Words the repo scan bans, and characters this project never writes, built from fragments ──────────────────────────────────────────

const SIBLING = ["Cyber", "Tracker"].join("");
const BANNED_IN_RUNBOOK: readonly { name: string; re: RegExp }[] = [
  { name: "the vulnerability-list word", re: new RegExp(`\\b${["K", "EV"].join("")}\\b`) },
  { name: "a vulnerability id", re: new RegExp(`${["C", "VE"].join("")}-\\d`) },
  { name: "the exploit-score word", re: new RegExp(`\\b${["EP", "SS"].join("")}\\b`) },
  { name: "an advisory id", re: new RegExp(["GH", "SA"].join("")) },
  { name: "the sibling's lens", re: new RegExp(`${["Taiwan", "Lens"].join(" ")}`) },
  { name: "the sibling's board", re: new RegExp(["score", "board"].join(""), "i") },
  { name: "the sibling's hold word", re: new RegExp(`\\b${["with", "h"].join("")}(?:eld|old)`, "i") },
  { name: "the sibling's keychain item", re: new RegExp([SIBLING.toLowerCase(), "claude", "oauth"].join("-")) },
  { name: "the sibling's folder", re: new RegExp(`\\.${SIBLING.toLowerCase()}\\b`) },
  { name: "a model flag or identifier", re: new RegExp(`${MODEL_ID_SOURCE}|${MODEL_FLAG_SOURCE}`) },
];
/** HH:MM in Taipei for an instant (Asia/Taipei is UTC+8 all year). */
const hhmmOf = (ms: number): string => new Date(ms + 8 * 3_600_000).toISOString().slice(11, 16);
const EM_DASH = String.fromCharCode(0x2014);
const EN_DASH = String.fromCharCode(0x2013);

/** Backtick-free, bold-free, single-spaced text, compared without case: how a sentence of the runbook is read against one of the code. */
const flat = (s: string): string => s.replaceAll("`", "").replaceAll("**", "").replace(/\s+/g, " ").trim();
const has = (haystack: string, needle: string): boolean => flat(haystack).toLowerCase().includes(flat(needle).toLowerCase());
const DATE = "DATE";

/** Scratch folders, removed after each test. */
const made: string[] = [];
const tmp = (): string => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "ut-contract-"));
  made.push(d);
  return d;
};
afterEach(() => {
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

// ── The modules ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Every module P3 adds or changes (docs/PROVENANCE.md). */
const MODULES = [
  "@/lib/apply", "@/lib/chat", "@/lib/context", "@/lib/data-only", "@/lib/run-inputs",
  "@/scripts/lib/agent", "@/scripts/lib/clock", "@/scripts/lib/deploy", "@/scripts/lib/evidence", "@/scripts/lib/git", "@/scripts/lib/keychain",
  "@/scripts/lib/lock", "@/scripts/lib/log", "@/scripts/lib/paths", "@/scripts/lib/prune", "@/scripts/lib/run", "@/scripts/lib/run-lines",
  "@/scripts/lib/snapshot", "@/scripts/lib/status", "@/scripts/lib/template", "@/scripts/lib/transcript", "@/scripts/lib/validate-loop",
  "@/scripts/agent-check", "@/scripts/backfill", "@/scripts/build-context", "@/scripts/daily", "@/scripts/preflight", "@/scripts/publish",
  "@/scripts/recheck",
] as const;

/** The files of scripts/ and scripts/lib/ that earlier phases wrote and P3 leaves as they were: each has its own tests. */
const EARLIER = [
  "scripts/chat.ts", "scripts/collect.ts", "scripts/gen-json-schema.ts", "scripts/ledger-seed.ts", "scripts/metrics.ts", "scripts/pace-samples.ts",
  "scripts/validate.ts",
  "scripts/lib/abstracts.ts", "scripts/lib/feed-cache.ts", "scripts/lib/feeds.ts", "scripts/lib/openalex.ts", "scripts/lib/reference.ts",
] as const;

/** The scripts that P4 added (SPEC §8.1): the colour check. They are not P3's and carry no P3 contract. */
const P4_SCRIPTS = ["scripts/color-check.ts"] as const;

/** The script helpers that R1 added (SPEC §4.11 "Read and snapshotted, or it does not count"): a post read from its platform's public data. */
const R1_SCRIPTS = ["scripts/lib/posts.ts"] as const;

/**
 * The script helpers that R3 added: the Saturday issue stage (`issue-loop.ts`), which runs the issue pass, its snapshot round and its repair (SPEC §8.2 stage 9a), and the rung watch's fast routes
 * (SPEC §5.8): `fast-routes.ts` and `page-hash.ts`, the page-text hash that the link check and the curator read share.
 */
const R3_SCRIPTS = ["scripts/lib/issue-loop.ts", "scripts/lib/fast-routes.ts", "scripts/lib/page-hash.ts"] as const;

/** The scripts that the 2026 catch-up added (SPEC §8.14): the command and its reader. They are not P3's and carry no P3 contract; `tests/catchup.test.ts` holds theirs. */
const CATCHUP_SCRIPTS = ["scripts/catchup.ts", "scripts/lib/catchup.ts"] as const;

/** The scripts that the 2026 Landmark frame added (SPEC §8.15): the command and its library. They are not P3's and carry no P3 contract; `tests/ledger-frame*.test.ts` hold theirs. */
const FRAME_SCRIPTS = ["scripts/ledger-frame.ts", "scripts/lib/ledger-frame.ts"] as const;

const relOf = (m: string): string => `${m.replace("@/", "")}.ts`;
const tsFilesIn = (dir: string): string[] => fs.readdirSync(path.join(ROOT, dir)).filter((n) => n.endsWith(".ts")).map((n) => `${dir}/${n}`);

/** Every file under a folder, recursively. */
function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...filesUnder(p));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

describe("the P3 contract", () => {
  it.each(MODULES)("PC1: %s loads", async (m) => {
    await expect(import(/* @vite-ignore */ m)).resolves.toBeTypeOf("object");
  }, 60_000);

  it("PC1: every script and script helper is a P3 module or an earlier phase's, so a new one must be listed here", () => {
    const found = [...tsFilesIn("scripts"), ...tsFilesIn("scripts/lib")].sort();
    const listed = [...MODULES.filter((m) => m.startsWith("@/scripts/")).map(relOf), ...EARLIER, ...P4_SCRIPTS, ...R1_SCRIPTS, ...R3_SCRIPTS, ...CATCHUP_SCRIPTS, ...FRAME_SCRIPTS].sort();
    expect(found).toEqual(listed);
    for (const m of MODULES) expect(exists(relOf(m)), relOf(m)).toBe(true);
    expect(new Set([...MODULES.map(relOf), ...EARLIER, ...P4_SCRIPTS, ...R1_SCRIPTS, ...R3_SCRIPTS, ...CATCHUP_SCRIPTS, ...FRAME_SCRIPTS]).size)
      .toBe(MODULES.length + EARLIER.length + P4_SCRIPTS.length + R1_SCRIPTS.length + R3_SCRIPTS.length + CATCHUP_SCRIPTS.length + FRAME_SCRIPTS.length);
  });

  it("PC2: P3_LIMITS keeps §8.2's TIMEOUTS (every number), the 60 000 ms minute and the re-export", () => {
    expect(MIN).toBe(60_000);
    expect(P3_LIMITS).toEqual({
      gitMs: 60_000,
      collectMs: 300_000,
      metricsMs: 180_000,
      snapshotRoundMs: 180_000,
      snapshotReserveMs: 240_000,
      repairMaxMs: 360_000,
      repairFloorMs: 120_000,
      publishReserveMs: 240_000,
      agentMinMs: 600_000,
      agentMaxMs: 1_800_000,
      agentReserveMs: 600_000,
      contextReserveMs: 300_000,
      deployPollMs: 20_000,
      deployGetMs: 15_000,
      deployReserveMs: 90_000,
      linksMs: 180_000,
      linksMinLeftMs: 360_000,
      dataOnlyPublishMs: 180_000,
      publishFullMarginMs: 30_000,
      finalCommitMs: 60_000,
      lockStaleMs: 7_200_000,
      watchdogGraceMs: 120_000,
      watchdogLateStartMs: 600_000,
      noDeadlineMs: 4_500_000,
      noDeadlineRetryGapMs: 2_100_000,
      noDeadlineIssueGapMs: 1_500_000,
      noDeadlineZhGapMs: 1_200_000,
      issueRepairMaxMs: 360_000,
      issueRepairFloorMs: 120_000,
      issueSnapshotRoundMs: 180_000,
      issueSnapshotReserveMs: 60_000,
      issuePassSlackMs: 120_000,
      issueTailMs: 540_000,
      windowWaitMs: 900_000,
      cliVersionMs: 30_000,
      keychainMs: 10_000,
      netProbeMs: 10_000,
      lsRemoteMs: 30_000,
      killGraceMs: 10_000,
      confirmMs: 15_000,
    });
    expect(TIMEOUTS).toBe(P3_LIMITS);
  });

  it("PC2: the config's budgets and times are the ones §8.2's clock table and the runbook name", () => {
    expect(run.schedule).toEqual({
      timezone: "Asia/Taipei", start: "03:15", data_only_target: "03:35", full_target: "04:15", retry_cutoff: "03:50", issue_start_by: "04:00",
      zh_start_by: "04:05", hard_stop: "04:25", stale_after: "08:00", publish_until: "11:00",
    });
    const b = run.budgets;
    expect([b.agent_minutes, b.zh_minutes, b.zh_reserve_minutes, b.repair_rounds, b.zh_repair_rounds, b.attempts_max, b.publish_reserve_minutes, b.deploy_wait_minutes, b.web_fetches, b.reports_max])
      .toEqual([30, 12, 14, 2, 1, 2, 4, 8, 40, 5]);
    expect(run.pack.window_end).toBe("03:15");
    expect(FIRST_ATTEMPT_SPARE_MS).toBe(4 * MIN);
    expect(MIN_NODE_MAJOR).toBe(22);
  });

  it("PC2: the clock table's attempt budgets (SPEC §8.2 'English agent time') read through attemptBudget() and repairBudget()", () => {
    const D = "2026-12-04";
    const sch = { hardStop: at(D, "04:25"), zhStartBy: at(D, "04:05") };
    // Attempt 1: min(30 min, zhStartBy - now - 2 repairs x 6 min - 4 min): "20 minutes from a 03:29 start".
    expect(attemptBudget(1, sch, at(D, "03:29")) / MIN).toBe(20);
    expect(attemptBudget(1, sch, at(D, "03:15")) / MIN).toBe(30);
    // "When that is under 10 min (a draft starting after 03:39), attempt 1 gets attempt 2's budget instead."
    expect(attemptBudget(1, sch, at(D, "03:39")) / MIN).toBe(10);
    expect(attemptBudget(1, sch, at(D, "03:40")) / MIN).toBe(attemptBudget(2, sch, at(D, "03:40")) / MIN);
    // Attempt 2: min(30 min, hardStop - now - zh_reserve_minutes - 10 min): 11 minutes at the 03:50 retry cutoff.
    expect(attemptBudget(2, sch, at(D, "03:50")) / MIN).toBe(11);
    // Cyber's repairBudget against hardStop: stop - 20 min gives 6, stop - 7 gives 3, stop - 5 gives 0 minutes.
    expect(repairBudget(at(D, "04:25"), at(D, "04:05")) / MIN).toBe(6);
    expect(repairBudget(at(D, "04:25"), at(D, "04:18")) / MIN).toBe(3);
    expect(repairBudget(at(D, "04:25"), at(D, "04:20")) / MIN).toBe(0);
  });

  it("PC3: the context windows, the intake and link limits and the keychain service keep their values", () => {
    // SPEC §4.15: recent_findings D - 30 to D - 1, week D - 7 to D - 1, news D - 6 to D, anniversary D - 3 to D + 3, deep dive D - 182 to
    // D - 7 (the 26 Sundays before D), rotation D - 42 to D - 7 (the 6 Sundays).
    expect([RECENT_DAYS, WEEK_DAYS, NEWS_DAYS, ANNIVERSARY_DAYS, DEEP_DIVE_LOOKBACK_DAYS, ROTATION_DAYS]).toEqual([30, 7, 6, 3, 182, 42]);
    expect(DEEP_DIVE_LOOKBACK_DAYS).toBe(26 * 7);
    expect(ROTATION_DAYS).toBe(6 * 7);
    // SPEC §8.9: the intake reads at most 3 pages of 100, unauthenticated, each read within 10 s.
    expect(INTAKE_LIMITS).toEqual({ timeoutMs: 10_000, perPage: 100, maxPages: 3, maxReads: 10 });
    // SPEC §8.11: at most 300 links, 8 at a time, a 3-minute round, and no start with under 6 minutes before endLimit.
    expect(LINKS_LIMITS).toEqual({ maxUrls: 300, concurrency: 8, roundMs: 3 * MIN, minLeftMs: 6 * MIN });
    expect(LINKS_LIMITS.minLeftMs).toBe(P3_LIMITS.linksMinLeftMs);
    // SPEC §8.2 stage 7 and §8.13: a page snapshot is one GET of 15 s, 5 redirects and 3 MiB, 6 at a time, a round of 3 minutes; the page text is cut at 200,000 characters.
    expect(SNAPSHOT_LIMITS).toEqual({ timeoutMs: 15_000, redirects: 5, maxBytes: 3 * 1024 * 1024, concurrency: 6, roundMs: 180_000 });
    expect(SNAPSHOT_HEADERS).toEqual({ accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", acceptLanguage: "en-US,en;q=0.9" });
    expect(HTML_TEXT_MAX).toBe(200_000);
    expect(KEYCHAIN_SERVICE).toBe("unveiling-claude-oauth");
    expect(DEFAULT_CLAUDE_BIN).toBe("/Users/kobol/.unveiling/cli/node_modules/.bin/claude");
    expect(DEFAULT_CLAUDE_CONFIG_DIR).toBe("/Users/kobol/.unveiling/claude");
    expect(CHECKOUT).toBe("/Users/kobol/Projects/UnveilingTracker");
    expect(CYBER_RUN).toEqual({ start: "04:30", end: "05:30" });
  });

  it("PC4: the error classes carry their codes and names", () => {
    const pf = new PreflightFail("E_GIT", "The checkout is not on main.");
    expect(pf).toBeInstanceOf(Error);
    expect([pf.name, pf.code, pf.message]).toEqual(["PreflightFail", "E_GIT", "The checkout is not on main."]);
    const pe = new PublishError("push");
    expect(pe).toBeInstanceOf(Error);
    expect([pe.name, pe.code, pe.message, pe.codes]).toEqual(["PublishError", "push", "push", []]);
    const ae = new ApplyError("ZH_NOT_BUILT", "a Chinese join is not built");
    expect(ae).toBeInstanceOf(Error);
    expect([ae.name, ae.code, ae.message, ae.issues]).toEqual(["ApplyError", "ZH_NOT_BUILT", "apply: ZH_NOT_BUILT: a Chinese join is not built", []]);
    const wd = new WatchdogTimeout();
    expect(wd).toBeInstanceOf(Error);
    expect(wd.name).toBe("WatchdogTimeout");
  });

  it("PC5: no stub marker and no TODO is left in the code the run loads", () => {
    // Built from fragments, so this file never matches itself.
    const needles = [["P3", "stub"].join(" "), ["TO", "DO"].join("")];
    const hits = ["lib", "scripts", "routine", path.join("fixtures", "src"), path.join("fixtures", "agent")]
      .flatMap((d) => filesUnder(path.join(ROOT, d)))
      .filter((f) => /\.(ts|tsx|mjs|sh|md|json)$/.test(f) && needles.some((n) => fs.readFileSync(f, "utf8").includes(n)))
      .map((f) => path.relative(ROOT, f));
    expect(hits).toEqual([]);
  });

  it("PC6: publish's publishState() is the PublishStateFn that backfill's deps take (the seam main() wires, SPEC §8.4; RB13 pins the wiring)", () => {
    // Compile time: this line fails the typecheck when the two signatures drift apart.
    const asDep: PublishStateFn = publishState;
    expect(asDep).toBe(publishState);
    expect(BACKFILL_USAGE).toContain("--push");
  });
});

// ── The run-log lines (RL1) ─────────────────────────────────────────────────────────────────────────────────────────────────────────

describe("the run-log lines (RL1)", () => {
  const first = { date: "2026-12-04", cutoff: "2026-11-30", hard: "04:25", retry: "03:50" };
  const base = { date: first.date, dataCutoff: first.cutoff, hardStop: first.hard, retryCutoff: first.retry };

  it("RL1: the first line, scheduled, manual and dry run (the CLI trigger, not dry_run), reading 'Pace data to' the Sunday", () => {
    expect(LINES.first({ ...base, trigger: "schedule", dryRun: false }))
      .toBe("Unveiling Tracker daily run for 2026-12-04 (schedule); Pace data to 2026-11-30; hard stop 04:25; retry cutoff 03:50.");
    expect(LINES.first({ ...base, trigger: "manual", dryRun: false }))
      .toBe("Unveiling Tracker daily run for 2026-12-04 (manual); Pace data to 2026-11-30; hard stop 04:25; retry cutoff 03:50.");
    expect(LINES.first({ ...base, trigger: "manual", dryRun: true }))
      .toBe("Unveiling Tracker daily run for 2026-12-04 (manual) (dry run); Pace data to 2026-11-30; hard stop 04:25; retry cutoff 03:50.");
    expect(LINES.first({ ...base, trigger: "manual", dryRun: true })).not.toContain("dry_run");
    expect(SITE_NAME).toBe("Unveiling Tracker");
  });

  it("RL1: the CLI version line, the waiting line and the restart line", () => {
    expect(LINES.cli("2.1.316 (Claude Code)")).toBe("Agent CLI 2.1.316 (Claude Code).");
    expect(LINES.waitingForWindow("03:15")).toBe("Waiting until 03:15, when the news window ends.");
    expect(LINES.restarting("a1b2c3d")).toBe("Restarting on the code synced from main (a1b2c3d).");
  });

  it("RL1: the agent line, exited, timed out, stopped, with an error and for a repair", () => {
    const tools = '{"WebSearch":4,"WebFetch":12,"Read":3,"Write":1}';
    const o = { attempt: 1, exitCode: 0, timedOutMin: null, turns: 23, tools: { WebSearch: 4, WebFetch: 12, Read: 3, Write: 1 }, fetches: 12, budget: 40, isError: false };
    expect(LINES.agent(o)).toBe(`Attempt 1: agent exited 0 · 23 turns · tools ${tools} · fetches 12/40.`);
    expect(LINES.agent({ ...o, attempt: 2, timedOutMin: 30, exitCode: null })).toBe(`Attempt 2: timed out after 30 min · 23 turns · tools ${tools} · fetches 12/40.`);
    expect(LINES.agent({ ...o, exitCode: 1, isError: true })).toBe(`Attempt 1: agent exited 1 · 23 turns · tools ${tools} · fetches 12/40 · reported an error.`);
    expect(LINES.agent({ ...o, exitCode: null, turns: 1, tools: {}, fetches: 0 })).toBe("Attempt 1: agent was stopped · 1 turn · tools {} · fetches 0/40.");
    expect(LINES.agent({ ...o, repair: 2, exitCode: null, turns: 1, tools: {}, fetches: 0 })).toBe("Attempt 1: repair 2: agent was stopped · 1 turn · tools {} · fetches 0/40.");
  });

  it("RL1: no draft, validation and repair lines, singular for one", () => {
    expect(LINES.noDraft(2)).toBe("Attempt 2: no draft was written.");
    expect(LINES.validation(1, 3, 2, 1)).toBe("Attempt 1: 3 errors, 2 warnings (1 snapshot).");
    expect(LINES.validation(1, 1, 1, 0)).toBe("Attempt 1: 1 error, 1 warning (0 snapshot).");
    expect(LINES.validation(1, 0, 0, 0)).toBe("Attempt 1: 0 errors, 0 warnings (0 snapshot).");
    expect(LINES.repair(1, 1, 2, 3, ["SOURCE_UNSEEN", "SNAP_UNSEEN", "SOURCE_UNSEEN"]))
      .toBe("Attempt 1: repair 1 for 2 errors and 3 snapshot warnings (SOURCE_UNSEEN, SNAP_UNSEEN).");
    expect(LINES.repair(2, 2, 1, 1, ["SCHEMA"])).toBe("Attempt 2: repair 2 for 1 error and 1 snapshot warning (SCHEMA).");
    expect(LINES.repair(1, 1, 0, 0, [])).toBe("Attempt 1: repair 1 for 0 errors and 0 snapshot warnings.");
  });

  it("RL1: the three no-retry reasons", () => {
    expect(LINES.noRetry("cutoff", "03:50")).toBe("No retry: it is past the retry cutoff (03:50).");
    expect(LINES.noRetry("not_retryable", "03:50")).toBe("No retry: the error is not retryable.");
    expect(LINES.noRetry("too_little_time", "03:50")).toBe("No retry: too little time.");
  });

  it("RL1: dry run, publish, watchdog and end lines", () => {
    expect(LINES.dryRunComplete("2026-12-04")).toBe("Dry run complete: drafts/2026-12-04.json is valid.");
    expect(NOTES.dryRunValid("2026-12-04")).toBe(LINES.dryRunComplete("2026-12-04"));
    expect(LINES.fullPublished("04:12", "a1b2c3d")).toBe("Full edition published at 04:12 (a1b2c3d).");
    expect(LINES.watchdog("04:27")).toBe("Watchdog: the run passed 04:27; ending.");
    for (const outcome of RUN_OUTCOMES) expect(LINES.runEnded(outcome)).toBe(`Run ended: ${outcome}.`);
    expect([...RUN_OUTCOMES].sort()).toEqual(["dry_run", "failed", "published_data_only", "published_full", "published_partial", "skipped"]);
  });

  it("RL1: there is one writer for each form, every line is one line with a full stop and no em dash, and each parses back", () => {
    const o = { attempt: 1, exitCode: 0, timedOutMin: null, turns: 2, tools: { Read: 1 }, fetches: 0, budget: 40, isError: true };
    const lines = {
      first: LINES.first({ ...base, trigger: "schedule", dryRun: true }),
      cli: LINES.cli("2.1.316"),
      agent: LINES.agent(o),
      noDraft: LINES.noDraft(1),
      validation: LINES.validation(1, 2, 3, 4),
      repair: LINES.repair(1, 2, 3, 4, ["X", "Y"]),
      noRetry: LINES.noRetry("cutoff", "03:50"),
      dryRunComplete: LINES.dryRunComplete("2026-12-04"),
      fullPublished: LINES.fullPublished("04:12", "a1b2c3d"),
      waitingForWindow: LINES.waitingForWindow("03:15"),
      restarting: LINES.restarting("a1b2c3d"),
      watchdog: LINES.watchdog("04:27"),
      runEnded: LINES.runEnded("failed"),
      issueStart: LINES.issueStart({ startBy: "04:00", passMin: 25, firstCallMin: 16, end: "04:25" }),
      issueSkipped: LINES.issueSkipped("late", "04:00"),
      issuePublished: LINES.issuePublished({ hhmm: "04:12", sha7: "a1b2c3d", developments: 6, learn: "new" }),
      issueFailed: LINES.issueFailed("E_TIMEOUT"),
    };
    expect(Object.keys(LINES).sort()).toEqual(Object.keys(lines).sort());
    for (const l of Object.values(lines)) {
      expect(l).toMatch(/\.$/);
      expect(l).not.toMatch(new RegExp(`[\\n${EM_DASH}]`));
      expect(parseRunLine(l), l).not.toBeNull();
      expect(parseRunLine(`03:15:01 ${l}`), l).toEqual(parseRunLine(l));
    }
    // Each writer's line reads back into the parts it was given.
    expect(parseRunLine(lines.first)).toEqual({ kind: "first", date: "2026-12-04", trigger: "schedule", dryRun: true, dataCutoff: "2026-11-30", hardStop: "04:25", retryCutoff: "03:50", issueBy: null });
    expect(parseRunLine(lines.cli)).toEqual({ kind: "cli", version: "2.1.316" });
    expect(parseRunLine(lines.agent)).toEqual({ kind: "agent", attempt: 1, repair: null, exitCode: 0, timedOutMin: null, turns: 2, tools: { Read: 1 }, fetches: 0, budget: 40, isError: true });
    expect(parseRunLine(lines.noDraft)).toEqual({ kind: "no_draft", attempt: 1 });
    expect(parseRunLine(lines.validation)).toEqual({ kind: "validation", attempt: 1, errors: 2, warnings: 3, snapshot: 4 });
    expect(parseRunLine(lines.repair)).toEqual({ kind: "repair", attempt: 1, round: 2, errors: 3, snapshot: 4, codes: ["X", "Y"] });
    expect(parseRunLine(lines.noRetry)).toEqual({ kind: "no_retry", reason: "cutoff", retryCutoff: "03:50" });
    expect(parseRunLine(lines.dryRunComplete)).toEqual({ kind: "dry_run_complete", date: "2026-12-04" });
    expect(parseRunLine(lines.fullPublished)).toEqual({ kind: "full_published", time: "04:12", sha7: "a1b2c3d" });
    expect(parseRunLine(lines.waitingForWindow)).toEqual({ kind: "waiting", time: "03:15" });
    expect(parseRunLine(lines.restarting)).toEqual({ kind: "restarting", sha7: "a1b2c3d" });
    expect(parseRunLine(lines.watchdog)).toEqual({ kind: "watchdog", time: "04:27" });
    expect(parseRunLine(lines.runEnded)).toEqual({ kind: "run_ended", outcome: "failed" });
    expect(parseRunLine(lines.issueStart)).toEqual({ kind: "issue_start", startBy: "04:00", passMin: 25, firstCallMin: 16, end: "04:25" });
    expect(parseRunLine(lines.issueSkipped)).toEqual({ kind: "issue_skipped", reason: "late", startBy: "04:00" });
    expect(parseRunLine(lines.issuePublished)).toEqual({ kind: "issue_published", time: "04:12", sha7: "a1b2c3d", developments: 6, learn: "new" });
    expect(parseRunLine(lines.issueFailed)).toEqual({ kind: "issue_failed", code: "E_TIMEOUT" });
    // Timed out and stopped agent lines hold no exit code; the other reasons for no retry hold no cutoff.
    expect(parseRunLine(LINES.agent({ ...o, exitCode: null, timedOutMin: 30, repair: 2 })))
      .toEqual({ kind: "agent", attempt: 1, repair: 2, exitCode: null, timedOutMin: 30, turns: 2, tools: { Read: 1 }, fetches: 0, budget: 40, isError: true });
    expect(parseRunLine(LINES.noRetry("not_retryable", "03:50"))).toEqual({ kind: "no_retry", reason: "not_retryable", retryCutoff: null });
    expect(parseRunLine(LINES.noRetry("too_little_time", "03:50"))).toEqual({ kind: "no_retry", reason: "too_little_time", retryCutoff: null });
    // A line another module writes is none of them.
    expect(parseRunLine("Validation: SCHEMA at briefs/2026-12-04.json")).toBeNull();
  });
});

// ── The clock the runbook states (SPEC §8.2 "Clock rules") ──────────────────────────────────────────────────────────────────────────

describe("the clock rules the runbook states", () => {
  const D = "2026-12-04";
  const config: LoadedConfig = loadConfig(path.join(ROOT, "config"));
  const sched = (start: number, o: { noDeadline?: boolean; dryRun?: boolean; date?: string } = {}) =>
    scheduleFor({ date: o.date ?? D, start, config, noDeadline: o.noDeadline ?? false, dryRun: o.dryRun ?? false });
  const state = (now: number, o: { noDeadline?: boolean; dryRun?: boolean; date?: string } = {}): ClockState =>
    clockRule({ date: o.date ?? D, now, dryRun: o.dryRun ?? false, noDeadline: o.noDeadline ?? false, schedule: sched(now, o) });
  const t = (hhmm: string, plusMs = 0): number => at(D, hhmm) + plusMs;

  it("CL1: the morning's limits are the config's, and the watchdog is two minutes after the hard stop (04:27)", () => {
    const s = sched(t("03:15"));
    expect([s.windowEnd, s.retryCutoff, s.zhStartBy, s.hardStop, s.endLimit, s.watchdogAt, s.publishUntil, s.staleAfter])
      .toEqual([t("03:15"), t("03:50"), t("04:05"), t("04:25"), t("04:25"), t("04:27"), t("11:00"), t("08:00")]);
  });

  it("CL1: a real run started after the hard stop is measured to 11:00 with a watchdog at 11:02, and one after 11:00 gets 10 minutes", () => {
    const late = sched(t("04:40"));
    expect([late.endLimit, late.watchdogAt, late.hardStop]).toEqual([t("11:00"), t("11:02"), t("04:25")]);
    expect(state(t("04:40"))).toBe("after_hard_stop");
    const tooLate = sched(t("11:30"));
    expect(tooLate.watchdogAt).toBe(t("11:40"));
    expect(state(t("11:30"))).toBe("too_late");
  });

  it("CL1: a dry run has no 11:00; one started after the hard stop gets 77 minutes", () => {
    const dry = sched(t("05:00"), { dryRun: true });
    expect(dry.publishUntil).toBe(Number.POSITIVE_INFINITY);
    expect(dry.watchdogAt).toBe(t("05:00") + 77 * MIN);
    expect(state(t("05:00"), { dryRun: true })).toBe("normal");
  });

  it("CL1: a --no-deadline dry run, of today or of a past date, may hold the lock for 77 minutes, and the task's reply (04:28) follows the morning's own watchdog (04:27)", () => {
    for (const start of [t("03:20"), t("05:30"), t("12:00")]) {
      expect(sched(start, { noDeadline: true, dryRun: true }).watchdogAt - start, `started ${start}`).toBe(77 * MIN);
    }
    // A dry run of another day is given --no-deadline by daily.ts, and its schedule is read on that day's date.
    expect(sched(t("05:30"), { noDeadline: true, dryRun: true, date: "2026-10-14" }).watchdogAt - t("05:30")).toBe(77 * MIN);
    // A real --no-deadline run ends 77 minutes after its start too, unless 11:00 comes first.
    expect(sched(t("05:30"), { noDeadline: true }).watchdogAt - t("05:30")).toBe(77 * MIN);
    // The morning's own clock: 72 minutes from 03:15, inside the 90 minutes the task's wait is given (the runbook's "long wait").
    const morning = sched(t("03:15"));
    expect(morning.watchdogAt - t("03:15")).toBe(72 * MIN);
    expect(t("04:28")).toBeGreaterThan(morning.watchdogAt);
  });

  it("CL1: --no-deadline gives 75 minutes, never past 11:00 for a real run; the retry cutoff is 35 and the Chinese start 20 minutes before the end", () => {
    const s = sched(t("05:30"), { noDeadline: true });
    expect([s.hardStop, s.retryCutoff, s.zhStartBy]).toEqual([t("06:45"), t("06:10"), t("06:25")]);
    expect(sched(t("10:30"), { noDeadline: true }).hardStop).toBe(t("11:00"));
    expect(sched(t("10:30"), { noDeadline: true, dryRun: true }).hardStop).toBe(t("10:30") + 75 * MIN);
    // The runbook's "09:45": the latest start that still has the 75 minutes before 11:00.
    expect(RERUN_BEFORE).toBe("09:45");
    expect(sched(t("09:45"), { noDeadline: true }).hardStop - t("09:45")).toBe(75 * MIN);
    expect(sched(t("09:46"), { noDeadline: true }).hardStop - t("09:46")).toBeLessThan(75 * MIN);
  });

  it("CL1: a --no-deadline start from 03:15:01 to 05:29:59 is skipped for the sibling's run; 03:15:00 and 05:30 are not", () => {
    expect(RERUN_FROM).toBe(CYBER_RUN.end);
    expect(state(t("03:15"), { noDeadline: true })).toBe("normal");
    expect(state(t("03:15", 1000), { noDeadline: true })).toBe("cyber_run");
    expect(state(t("03:16"), { noDeadline: true })).toBe("cyber_run");
    expect(state(t("05:29", 59_000), { noDeadline: true })).toBe("cyber_run");
    expect(state(t("05:30"), { noDeadline: true })).toBe("normal");
    // Without --no-deadline the morning's own clock applies, and a dry run is never skipped.
    expect(state(t("03:16"))).toBe("normal");
    expect(state(t("03:16"), { noDeadline: true, dryRun: true })).toBe("normal");
  });

  it("CL1: before 03:00 a run is too early, from 03:00 to 03:15 it waits for 03:15", () => {
    expect(state(t("02:59", 59_000))).toBe("too_early");
    expect(state(t("03:00"))).toBe("normal");
    const wait = (now: number) => windowWait({ now, schedule: sched(now), clock: state(now), dryRun: false });
    expect(wait(t("03:00"))).toBe(15 * MIN);
    expect(wait(t("03:10"))).toBe(5 * MIN);
    expect(wait(t("03:15"))).toBe(0);
    expect(windowWait({ now: t("03:00"), schedule: sched(t("03:00")), clock: "normal", dryRun: true })).toBe(0);
  });

  it("CL1: E_CLOCK needs 08:00 Taipei (00:00 UTC) on the day before, a dry run too, and a real run for today never meets it", () => {
    const next = "2026-12-05";
    const tomorrow = (now: number, dryRun: boolean) => () => clockRule({ date: next, now, dryRun, noDeadline: false, schedule: sched(now, { date: next, dryRun }) });
    for (const dryRun of [true, false]) {
      expect(tomorrow(t("07:59", 59_000), dryRun)).toThrowError(PreflightFail);
      try {
        tomorrow(t("07:59", 59_000), dryRun)();
      } catch (e) {
        expect((e as PreflightFail).code).toBe("E_CLOCK");
      }
    }
    expect(tomorrow(t("08:00"), true)()).toBe("normal");
    expect(Date.parse("2026-12-04T00:00:00Z")).toBe(t("08:00"));
    expect(state(t("03:15"))).toBe("normal");
  });

  it("CL1: the exit codes the runbook lists", () => {
    expect(RUN_OUTCOMES.map((o) => [o, exitCodeFor(o)])).toEqual(expect.arrayContaining([
      ["published_full", 0], ["published_partial", 0], ["skipped", 0], ["dry_run", 0], ["published_data_only", 3], ["failed", 1],
    ]));
  });

  it("CL1: agent:check refuses from 03:00 to just before 04:30 and says so as the runbook quotes it", () => {
    expect(busyHours(run.pack.window_end)).toEqual({ from: "03:00", until: "04:30" });
    expect([t("02:59", 59_000), t("03:00"), t("04:29", 59_000), t("04:30")].map((n) => inMorningHours(n, run.pack.window_end))).toEqual([false, true, true, false]);
    expect(REFUSAL).toBe("agent:check: a run may be in progress (03:00 to 04:30, or logs/.lock held); nothing done.");
  });
});

// ── The lock, the paths and the pruning the runbook describes ──────────────────────────────────────────────────────────────────────

describe("the lock, the files and the pruning the runbook describes", () => {
  const D = "2026-12-04";
  const NOW = at(D, "03:20");
  const DEAD_PID = 99_999_999;

  const lockCase = (holder: string | object) => {
    const root = tmp();
    const lockFile = path.join(root, "logs", ".lock");
    const summaryFile = path.join(root, "logs", `${D}.summary.md`);
    fs.mkdirSync(path.dirname(lockFile), { recursive: true });
    fs.writeFileSync(lockFile, typeof holder === "string" ? holder : JSON.stringify(holder));
    return { root, lockFile, summaryFile, take: () => takeRunLock({ lockFile, summaryFile, date: D, now: NOW }) };
  };

  it("LK1: a live lock younger than two hours holds: its line goes to the summary file once, and nothing else changes", () => {
    expect(STALE_AFTER_MS).toBe(2 * 60 * MIN);
    expect(STALE_AFTER_MS).toBe(P3_LIMITS.lockStaleMs);
    const c = lockCase({ pid: process.pid, started: new Date(NOW - 119 * MIN).toISOString() });
    const r = c.take();
    expect(r).toEqual({ acquired: false, line: "Unveiling Tracker 2026-12-04: another run is in progress (started 01:21); nothing done." });
    expect(fs.readFileSync(c.summaryFile, "utf8")).toBe(`${(r as { line: string }).line}\n`);
    fs.writeFileSync(c.summaryFile, "an earlier summary\n");
    c.take();
    expect(fs.readFileSync(c.summaryFile, "utf8")).toBe("an earlier summary\n");
    expect(JSON.parse(fs.readFileSync(c.lockFile, "utf8")).pid).toBe(process.pid);
  });

  it("LK1: a lock older than two hours, one whose process is gone and one that is not readable are stale and replaced", () => {
    const old = lockCase({ pid: process.pid, started: new Date(NOW - 121 * MIN).toISOString() });
    expect(old.take()).toEqual({ acquired: true, staleNote: "Replaced a stale lock from 01:19." });
    const dead = lockCase({ pid: DEAD_PID, started: new Date(NOW - 5 * MIN).toISOString() });
    expect(dead.take()).toEqual({ acquired: true, staleNote: "Replaced a stale lock from 03:15." });
    const garbled = lockCase("this is not json");
    expect(garbled.take()).toEqual({ acquired: true, staleNote: "Replaced a stale lock from an unknown time." });
    for (const c of [old, dead, garbled]) expect(JSON.parse(fs.readFileSync(c.lockFile, "utf8")).pid).toBe(process.pid);
  });

  it("LK1: the edge of the two hours: one second short holds, exactly two hours is stale", () => {
    const held = lockCase({ pid: process.pid, started: new Date(NOW - STALE_AFTER_MS + 1000).toISOString() });
    expect(held.take().acquired).toBe(false);
    const edge = lockCase({ pid: process.pid, started: new Date(NOW - STALE_AFTER_MS).toISOString() });
    expect(edge.take()).toEqual({ acquired: true, staleNote: "Replaced a stale lock from 01:20." });
    // A lock whose time cannot be read is stale too, so a damaged file never holds a morning for two hours.
    const odd = lockCase({ pid: process.pid, started: "not a time" });
    expect(odd.take().acquired).toBe(true);
  });

  it("LK1: a folder at logs/.lock is not ours to replace: the take fails and the folder is left alone", () => {
    const root = tmp();
    const lockFile = path.join(root, "logs", ".lock");
    fs.mkdirSync(lockFile, { recursive: true });
    expect(() => takeRunLock({ lockFile, summaryFile: path.join(root, "logs", `${D}.summary.md`), date: D, now: NOW })).toThrowError();
    expect(fs.statSync(lockFile).isDirectory()).toBe(true);
  });

  it("LK1: the held-lock line, the stale-lock note and the report note read as the runbook quotes them", () => {
    expect(heldLockLine("2026-12-04", "2026-12-03T19:15:00.000Z")).toBe("Unveiling Tracker 2026-12-04: another run is in progress (started 03:15); nothing done.");
    expect(NOTES.staleLock("03:15")).toBe("Replaced a stale lock from 03:15.");
    expect(NOTES.intakeUnavailable).toBe("Report intake unavailable today.");
    expect(NOTES.dataOnlyFailed).toBe("Data-only edition not published.");
    expect(CHAT_NOTES.reportUpheld("R-0001")).toBe("report R-0001 (upheld by JL) has no correction yet");
    expect(CHAT_NOTES.paceStale("2026-11-30")).toMatch(/^Pace stale: /);
    expect(NOTES.notValid).toMatch(/^Not valid: /);
    expect(NOTES.tooEarly("03:15")).toBe("Too early: the news window ends at 03:15; start the run then.");
    expect(NOTES.cyberRun(CYBER_RUN.start, CYBER_RUN.end)).toBe("Cyber's morning run is from 04:30 to 05:30: start the rerun from 05:30.");
  });

  it("PA1: every place the runbook's table names is a path of this run, with the date written as DATE", () => {
    const p = runPaths(ROOT, D);
    const rel = (f: string): string => path.relative(ROOT, f).replaceAll(path.sep, "/").replaceAll(D, DATE);
    const named = [
      p.dailyLog, p.summary, p.runsJsonl, p.collectLog, p.metricsLog, p.candidatesLog, p.contextLog, p.evidence, p.validation, p.dropped,
      p.recheck, p.statusMirror, p.lock, p.contextCopy, p.draft, p.pack, p.packMd, p.dryRunTree,
    ].map(rel);
    // The two folders of one date are written with their closing slash.
    named.push(`${rel(p.needsReview)}/`, `${rel(p.dryRunCopy)}/`);
    // The table of places is where the operator looks them up, so each is named there (the reply file belongs to the task section, RB6).
    const table = read("docs", "RUNBOOK.md").split("\n## Where to look, and how to read it\n")[1]!.split("\n## ")[0]!;
    const firstCells = table.split("\n").filter((l) => l.startsWith("| `")).map((l) => flat(l.split(" | ")[0]!));
    // Two places are described rather than listed: the agent's own copy of the context (beside the draft's row) and the dry runs' tree.
    const described = [rel(p.contextCopy), rel(p.dryRunTree)];
    // A path is named when the cell holds it whole: the next character is the end, a space or a comma, not more of a longer name.
    const names = (cell: string, n: string): boolean => new RegExp(`(?:^|[ ,])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[ ,])`).test(cell);
    for (const n of named) {
      if (described.includes(n)) expect(has(table, n), n).toBe(true);
      else expect(firstCells.some((c) => names(c, n)), n).toBe(true);
    }
    // The transcripts have the attempt (and the repair round) written N (and K).
    const attempt = rel(agentTranscript(p, 7)).replace("agent-7", "agent-N");
    const repair = rel(agentTranscript(p, 7, 8)).replace("agent-7-repair-8", "agent-N-repair-K");
    for (const n of [attempt, repair]) expect(firstCells.some((c) => names(c, n)), n).toBe(true);
    expect(rel(p.reply)).toBe("logs/DATE.reply.md");
    expect(rel(p.lockSha)).toBe("node_modules/.ut-lock-sha");
  });

  it("PA1: the pruning the runbook states: 60 days for logs, drafts and packs, never the dry-run tree, needs-review or the Pace answers", () => {
    expect(KEEP_DAYS).toBe(60);
    const root = tmp();
    const put = (rel: string, body = "x"): string => {
      const f = path.join(root, rel);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, body);
      return f;
    };
    const today = "2026-12-04";
    const gone = [put("logs/2026-10-04.daily.log"), put("drafts/2026-10-04.json"), put("packs/2026-10-04.md"), put("logs/dry-run/2026-10-04/briefs/x.json")];
    const kept = [
      put("logs/2026-10-05.daily.log"), put("logs/runs.jsonl"), put("logs/dry-run/tree/briefs/2026-01-01.json"), put("needs-review/2026-01-01/2026-01-01.json"),
      put("cache/openalex/answer.json"), put("drafts/context.json"),
    ];
    expect(pruneRunFiles(root, today).removed).toBe(gone.length);
    expect(pruneCache(root, Date.parse(`${today}T00:00:00Z`) + 400 * 24 * 60 * MIN).removed).toBeGreaterThanOrEqual(0);
    for (const f of gone) expect(fs.existsSync(f), f).toBe(false);
    for (const f of kept) expect(fs.existsSync(f), f).toBe(true);
  });

  it("PA1: a run's own date is never pruned, however old, and the run passes its date; the runbook says so", () => {
    const root = tmp();
    const put = (rel: string): string => {
      const f = path.join(root, rel);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, "x");
      return f;
    };
    const own = [put("logs/2026-01-01.daily.log"), put("drafts/2026-01-01.json"), put("packs/2026-01-01.md"), put("logs/dry-run/2026-01-01/briefs/x.json")];
    const other = put("logs/2026-01-02.daily.log");
    expect(pruneRunFiles(root, "2026-12-04", KEEP_DAYS, "2026-01-01").removed).toBe(1);
    for (const f of own) expect(fs.existsSync(f), f).toBe(true);
    expect(fs.existsSync(other)).toBe(false);
    expect(read("scripts", "daily.ts")).toContain("pruneRunFiles(root, realToday, KEEP_DAYS, D);");
    expect(has(read("docs", "RUNBOOK.md"), "except the files of the run's own date")).toBe(true);
  });
});

// ── docs/RUNBOOK.md against the code ────────────────────────────────────────────────────────────────────────────────────────────────

describe("docs/RUNBOOK.md against the code", () => {
  const RUNBOOK = read("docs", "RUNBOOK.md");
  const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
  const D = "2026-12-04";

  /** The runbook text from `heading` (a whole line) to the next heading of level 2 or 3, or to the end. */
  const sectionOf = (heading: string): string => {
    const lines = RUNBOOK.split("\n");
    const start = lines.indexOf(heading);
    if (start < 0) throw new Error(`docs/RUNBOOK.md has no heading ${heading}`);
    const end = lines.findIndex((l, i) => i > start && /^#{2,3} /.test(l));
    return lines.slice(start, end < 0 ? undefined : end).join("\n");
  };
  const paragraphOf = (section: string, label: string): string => {
    const p = section.split(/\n{2,}/).find((x) => x.startsWith(`**${label}.**`));
    if (p === undefined) throw new Error(`no paragraph "${label}"`);
    return p;
  };
  const entry = (code: string): string => sectionOf(`### \`${code}\``);
  const errorsIntro = sectionOf("## Error codes");

  // The command the runbook calls "rerun", written as NEXT_STEP writes it.
  const RERUN_CMD = `zsh ${CHECKOUT}/scripts/daily.sh --no-deadline`;
  const RERUN = `rerun from ${RERUN_FROM} to ${RERUN_BEFORE}: ${RERUN_CMD}`;

  it("RB1: it is plain: no em dash or en dash, no token, no secret, no model name, no word of the sibling's domain", () => {
    expect(RUNBOOK).not.toContain(EM_DASH);
    expect(RUNBOOK).not.toContain(EN_DASH);
    expect(secretsIn(RUNBOOK)).toEqual([]);
    expect(RUNBOOK).not.toMatch(/(?<![\w/.:-])[A-Za-z0-9_-]{32,}(?![\w/:-]|\.\w)/);
    expect(RUNBOOK).not.toMatch(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{10,}|github_pat_|sk-[a-z]+-[A-Za-z0-9_-]{10,}|oat\d\d-/);
    for (const b of BANNED_IN_RUNBOOK) expect(RUNBOOK, b.name).not.toMatch(b.re);
    // The sibling is named only as the owner of the 04:30 to 05:30 run window.
    const mentions = [...RUNBOOK.matchAll(new RegExp(`${SIBLING}\\S*(?: \\S+){0,4}`, "g"))].map((m) => m[0]);
    expect(mentions.length).toBeGreaterThan(0);
    for (const m of mentions) expect(m, m).toMatch(new RegExp(`^${SIBLING}'s (?:04:30 to 05:30 run|morning run|run|window)`));
  });

  it("RB1: it keeps to the spec's English-only P3 and to the checkout's absolute paths", () => {
    expect(RUNBOOK).toContain("English only");
    expect(RUNBOOK).toContain(`\`${CHECKOUT}\``);
    expect(RUNBOOK).not.toContain(`/Users/kobol/Projects/${SIBLING}`);
    // No home-folder path of another tool; the helper and CLI paths are this project's own.
    for (const m of RUNBOOK.matchAll(/\/Users\/kobol\/[A-Za-z0-9._/-]*/g)) {
      expect(m[0], m[0]).toMatch(/^\/Users\/kobol\/(?:Projects\/UnveilingTracker(?:-worktrees)?|\.unveiling)(?![A-Za-z0-9_])/);
    }
  });

  it("RB2: every command it runs through npm names a script of package.json, and the ones the spec lists are all there", () => {
    const named = [...new Set([...RUNBOOK.matchAll(/npm run ([A-Za-z0-9:_-]+)/g)].map((m) => m[1]!))];
    for (const n of named) expect(Object.keys(pkg.scripts), `npm run ${n}`).toContain(n);
    for (const n of [
      "validate", "validate:all", "publish", "recheck", "links", "context", "chat", "agent:check", "backfill", "metrics", "collect", "sources:check", "daily",
    ]) {
      expect(named, `npm run ${n}`).toContain(n);
    }
    // `npm run links` is the re-check script's links part, as the runbook says.
    expect(pkg.scripts.links).toBe("tsx scripts/recheck.ts --links");
    expect(pkg.scripts.daily).toBe("tsx scripts/daily.ts");
    expect(pkg.scripts.context).toBe("tsx scripts/build-context.ts");
  });

  it("RB3: it has one entry for every error code, in the code's own order, each with what it means, why and the next step", () => {
    const headings = [...RUNBOOK.matchAll(/^### `(E_[A-Z_]+)`$/gm)].map((m) => m[1]);
    expect(headings).toEqual([...ERROR_CODES]);
    expect(ERROR_CODES).toHaveLength(22);
    for (const code of ERROR_CODES) {
      const sec = entry(code);
      const labels = [...sec.matchAll(/^\*\*([A-Za-z ]+)\.\*\*/gm)].map((m) => m[1]);
      expect(labels, code).toEqual(["What it means", "Why it usually happens", "Next step"]);
      for (const l of labels) expect(paragraphOf(sec, l!).length, `${code} ${l}`).toBeGreaterThan(40);
    }
    // The spec's table has no code for a hidden item and the runbook invents none.
    expect([...RUNBOOK.matchAll(/`(E_[A-Z_]+)`/g)].map((m) => m[1]).filter((c) => !(ERROR_CODES as readonly string[]).includes(c!))).toEqual([]);
  });

  it("RB3: each entry's 'What it means' holds the chat edition's 'What happened' sentence word for word", () => {
    // The counts are written N in the runbook; the sentinels stand for them here.
    const facts: WhatFacts = { date: DATE, errors: 777, repairs: 888, attempts: 999, agentMinutes: 555, hardStop: run.schedule.hard_stop, publishUntil: run.schedule.publish_until };
    const asRunbook = (s: string): string => s.replace(/\b(?:777|888|999|555)\b/g, "N");
    for (const code of ERROR_CODES) {
      const means = paragraphOf(entry(code), "What it means");
      const sentences = [WHAT_HAPPENED[code](facts)];
      if (code === "E_TIMEOUT") sentences.push(WHAT_HAPPENED[code]({ ...facts, agentMinutes: null }));
      for (const s of sentences) expect(has(means, asRunbook(s)), `${code}: ${s}`).toBe(true);
    }
    // E_CLOCK's sentence names the date; E_TOO_LATE's names 11:00 and E_TIMEOUT's second names 04:25.
    expect(WHAT_HAPPENED.E_CLOCK({ date: DATE } as WhatFacts)).toBe("The cutoff day for DATE is not complete yet, so nothing was computed.");
    expect(WHAT_HAPPENED.E_TOO_LATE({ publishUntil: "11:00" } as WhatFacts)).toBe("The full edition was not published: nothing is published after 11:00.");
  });

  it("RB3: each entry's next step says what NEXT_STEP says: every clause, the rerun window and the rerun command", () => {
    for (const code of ERROR_CODES) {
      const step = paragraphOf(entry(code), "Next step");
      const text = NEXT_STEP[code].replaceAll("{date}", DATE);
      if (text.includes(RERUN)) {
        expect(has(step, `rerun from ${RERUN_FROM} to ${RERUN_BEFORE} with ${RERUN_CMD}`), `${code}: the rerun`).toBe(true);
      } else {
        expect(has(step, RERUN_CMD), `${code}: no rerun`).toBe(false);
      }
      const clauses = text.replace(RERUN, "").split(/\s*[;,]\s*(?:then\b)?\s*/).filter((c) => c !== "");
      expect(clauses.length > 0 || text === RERUN, code).toBe(true);
      for (const c of clauses) expect(has(step, c), `${code}: ${c}`).toBe(true);
    }
    // nextStepFor() fills {date} and gives an unknown code E_INTERNAL's step.
    expect(nextStepFor("E_VALIDATION", D)).toContain(`needs-review/${D}/`);
    expect(nextStepFor("E_NOT_A_CODE", D)).toBe(nextStepFor("E_INTERNAL", D));
  });

  it("RB3: the rerun window is 05:30 to 09:45 everywhere it is named, and '10:00' is nowhere", () => {
    expect([RERUN_FROM, RERUN_BEFORE]).toEqual(["05:30", "09:45"]);
    expect(RUNBOOK).not.toMatch(/by 10:00|to 10:00|before 10:00/);
    expect(has(errorsIntro, `rerun from ${RERUN_FROM} to ${RERUN_BEFORE} with ${RERUN_CMD}`)).toBe(true);
    // The window ends 75 minutes before 11:00 (P3_LIMITS.noDeadlineMs), which the intro says.
    expect(P3_LIMITS.noDeadlineMs / MIN).toBe(75);
    expect(has(errorsIntro, "a --no-deadline run may take 75 minutes")).toBe(true);
    const manual = sectionOf("## Manual runs and dry runs");
    expect(has(manual, `--no-deadline gives the run ${P3_LIMITS.noDeadlineMs / MIN} minutes`)).toBe(true);
    expect(has(manual, `the retry cutoff is ${P3_LIMITS.noDeadlineRetryGapMs / MIN} minutes before the end`)).toBe(true);
    expect(has(errorsIntro, NOTES.cyberRun(CYBER_RUN.start, CYBER_RUN.end))).toBe(true);
  });

  it("RB3: --force is for replacing a full edition only: the E_PUBLISH entry and the rerun row say so, and the code adds it only there", () => {
    expect(has(errorsIntro, "Add --force only to replace a full edition that is already published")).toBe(true);
    for (const code of ERROR_CODES) expect(NEXT_STEP[code], code).not.toContain("--force");
    expect(has(entry("E_PUBLISH"), "--force")).toBe(true);
    expect(has(entry("E_PUBLISH"), "only with --force")).toBe(true);
  });

  it("RB3: a dry run's chat edition is described as DRY_RUN_FILES has it, and E_SIMULATED reads the same", () => {
    expect(has(errorsIntro, DRY_RUN_FILES.replaceAll("{date}", DATE))).toBe(true);
    expect(has(errorsIntro, "E_SIMULATED reads the same in both")).toBe(true);
  });

  it("RB3: the runbook lists the exit codes of daily.sh, 0 and 3 and 1 and 2", () => {
    const sentence = "Exit codes of daily.sh: 0 published (full, partial or English-only), skipped or dry run, or a run held off by the lock; 1 failed; 2 usage error (no record); 3 data-only.";
    expect(has(errorsIntro, sentence)).toBe(true);
    expect([exitCodeFor("published_full"), exitCodeFor("skipped"), exitCodeFor("dry_run"), exitCodeFor("failed"), exitCodeFor("published_data_only")]).toEqual([0, 0, 0, 1, 3]);
  });

  it("RB4: the morning's table has a row for every time of the config, in order, and says what the spec says each is", () => {
    const rows = sectionOf("## The morning").split("\n").filter((l) => l.startsWith("| "));
    const s = run.schedule;
    // A row is named by its time, or by "about" and its time when the spec gives an estimate.
    const row = (time: string): string => rows.find((l) => l.startsWith(`| ${time}`) || l.startsWith(`| about ${time}`)) ?? "";
    expect(row(s.start)).toContain("Unveiling morning");
    expect(row(s.start)).toContain("15 3 * * *");
    expect(row(s.retry_cutoff)).toContain("Retry cutoff");
    expect(row(s.full_target)).toContain("full edition is published");
    expect(row(s.hard_stop)).toContain("Hard stop");
    expect(row("04:27")).toBe("");
    expect(row(s.hard_stop)).toContain("04:27");
    expect(row(CYBER_RUN.start)).toContain(SIBLING);
    expect(row(CYBER_RUN.end)).toContain("--no-deadline");
    expect(row(s.stale_after)).toContain("late");
    expect(row(RERUN_BEFORE)).toContain("full rerun");
    expect(row(s.publish_until)).toContain("Nothing is published");
    const text = sectionOf("## The morning");
    expect(has(text, `The targets are ${s.data_only_target} for the data-only edition and ${s.full_target} for the full one`)).toBe(true);
    expect(has(text, `the run is always done by ${s.hard_stop}`)).toBe(true);
    expect(s.start).toBe(run.pack.window_end);
    // The 03:15 start is 19:15 UTC the day before: Taipei is UTC+8.
    expect(row(s.start)).toContain("19:15 UTC the day before");
    expect(at(D, s.start)).toBe(Date.parse("2026-12-03T19:15:00Z"));
  });

  it("RB5: it documents every flag of daily.sh, each with its own bullet, as daily.ts's usage text lists them", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let text: string;
    try {
      expect(await dailyMain(["--no-such-flag"])).toBe(2);
      text = String(err.mock.calls.at(-1)?.[0] ?? "");
    } finally {
      err.mockRestore();
    }
    const usage = text.split("\n").at(-1)!;
    expect(usage).toMatch(/^Usage: tsx scripts\/daily\.ts /);
    const flags = [...usage.matchAll(/--[a-z-]+/g)].map((m) => m[0]);
    expect(flags).toEqual(["--date", "--trigger", "--dry-run", "--force", "--no-deadline", "--data-only", "--no-zh", "--no-issue", "--simulate-failure", "--simulate-issue-failure", "--simulate-zh-failure", "--clock-from"]);
    const section = sectionOf("## Manual runs and dry runs");
    for (const f of flags) expect(section, f).toMatch(new RegExp(`^- \`${f}[ \`]`, "m"));
    expect(section).toContain("Every flag of `daily.sh` is listed here");
    for (const f of flags) expect(paragraphOf(section, "The clock decides what a run may do"), f).toContain(`\`${f}\``);
  });

  it("RB5: every other command line it shows takes the flags the command's own usage text lists", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const usageOf = async (main: (argv: string[]) => Promise<number>): Promise<string> => {
      stderr.mockClear();
      expect(await main(["--no-such-flag"])).toBe(2);
      return stderr.mock.calls.map((c) => String(c[0])).join("");
    };
    let recheck: string;
    let context: string;
    try {
      recheck = await usageOf(recheckMain);
      context = await usageOf((a) => contextMain(a));
    } finally {
      stderr.mockRestore();
    }
    const flagsIn = (s: string): string[] => [...s.matchAll(/--[a-z-]+/g)].map((m) => m[0]);
    expect(flagsIn(recheck)).toEqual(["--date", "--rungs", "--intake", "--links", "--dry-run", "--json"]);
    expect(flagsIn(context)).toEqual(["--date", "--issue", "--deadline", "--out"]);
    expect(flagsIn(PUBLISH_USAGE)).toEqual(["--date", "--data-only", "--state", "--issue", "--force", "--dry-run"]);
    expect(flagsIn(AGENT_CHECK_USAGE)).toEqual(["--sandbox", "--canary", "--issue", "--all", "--json"]);
    for (const f of [...flagsIn(recheck), ...flagsIn(context), ...flagsIn(PUBLISH_USAGE), ...flagsIn(AGENT_CHECK_USAGE)]) {
      expect(RUNBOOK, f).toMatch(new RegExp(`(?:^|[ \`])${f}(?![a-z-])`, "m"));
    }
    for (const f of ["--pace", "--refresh", "--push"]) expect(BACKFILL_USAGE, f).toContain(f);
    expect(RUNBOOK).toContain("npm run backfill -- --pace --refresh --push");
    expect(RUNBOOK).toContain("npm run backfill -- --pace --refresh`");
    expect(RUNBOOK).toContain("npm run publish -- --date DATE --state");
    // The row that tells how to publish by hand gives every flag of publish's usage text.
    const row = RUNBOOK.split("\n").find((l) => l.startsWith("| Publish a valid draft"))!;
    for (const f of flagsIn(PUBLISH_USAGE)) expect(row, f).toContain(f === "--date" ? "npm run publish -- --date DATE" : `\`${f}\``);
  });

  it("RB5: a real run refuses a set UT_CONTENT_DIR with the line the runbook quotes, exit 2 and no file, in daily and in publish", async () => {
    const before = process.env.UT_CONTENT_DIR;
    process.env.UT_CONTENT_DIR = "logs/dry-run/tree";
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      expect(await dailyMain([], { now: () => at(D, "03:20") })).toBe(2);
      const daily = String(err.mock.calls.at(-1)?.[0] ?? "");
      expect(daily).toBe("UT_CONTENT_DIR is set (logs/dry-run/tree). A real run reads and writes content/ only: unset it, or add --dry-run.");
      expect(await publishMain(["--date", D], { arch: "arm64", now: () => at(D, "04:30") })).toBe(2);
      const pub = stderr.mock.calls.map((c) => String(c[0])).join("");
      expect(pub).toBe("UT_CONTENT_DIR is set (logs/dry-run/tree). A real publish reads and writes content/ only: unset it, or add --dry-run.\n");
      const runbook = sectionOf("## Manual runs and dry runs");
      expect(has(runbook, daily.replace("(logs/dry-run/tree)", "(<value>)"))).toBe(true);
      expect(has(runbook, "Publish by hand refuses it the same way")).toBe(true);
      expect(has(runbook, "never exported in a shell")).toBe(true);
    } finally {
      if (before === undefined) delete process.env.UT_CONTENT_DIR;
      else process.env.UT_CONTENT_DIR = before;
      err.mockRestore();
      stderr.mockRestore();
    }
  });

  it("RB5: --no-zh is accepted and does nothing, and --simulate-zh-failure is refused with exit 2, as the runbook says", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      // --no-zh parses: the refusal that follows is the Chinese-failure flag's, not a usage error.
      expect(await dailyMain(["--no-zh", "--simulate-zh-failure"], { now: () => at(D, "03:20") })).toBe(2);
      expect(String(err.mock.calls.at(-1)?.[0])).toBe("--simulate-zh-failure needs --dry-run.");
      expect(await dailyMain(["--dry-run", "--simulate-zh-failure"], { now: () => at(D, "03:20") })).toBe(2);
      expect(String(err.mock.calls.at(-1)?.[0])).toBe("--simulate-zh-failure belongs to the Chinese pass, which P6 builds; this build runs English editions only.");
      const text = sectionOf("## Manual runs and dry runs");
      expect(has(text, "`--no-zh` is accepted and changes nothing yet")).toBe(true);
      expect(has(text, "`--simulate-zh-failure` belongs to the Chinese pass: this build refuses it with exit 2 and no record")).toBe(true);
      expect(has(entry("E_ZH"), "It cannot happen yet")).toBe(true);
    } finally {
      err.mockRestore();
    }
  });

  it("RB5: publish by hand refuses off arm64 and a daily.sh written as the runbook says (PATH, TZ, caffeinate, the schedule default)", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      expect(await publishMain(["--date", D], { arch: "x64" })).toBe(1);
      expect(stderr.mock.calls.map((c) => String(c[0])).join("")).toContain("Not native arm64");
    } finally {
      stderr.mockRestore();
    }
    const sh = read("scripts", "daily.sh");
    expect(sh).toContain("export PATH=/opt/homebrew/bin:");
    expect(sh).toContain("export TZ=Asia/Taipei");
    expect(sh).toContain("/usr/bin/caffeinate -i");
    expect(sh).toContain("[[ $# -eq 0 ]] && set -- --trigger schedule");
    expect(has(sectionOf("## The scheduled task"), "Called with no arguments, daily.sh records --trigger schedule")).toBe(true);
    expect(has(sectionOf("## Manual runs and dry runs"), "daily.sh with no arguments uses schedule")).toBe(true);
  });

  it("RB6: the scheduled task section agrees with routine/TASK.md: the command, the summary file, the fallback line and the reply file", () => {
    const task = read("routine", "TASK.md");
    const section = sectionOf("## The scheduled task");
    const cmd = `zsh ${CHECKOUT}/scripts/daily.sh`;
    expect(task).toContain(`\`${cmd}\``);
    expect(has(section, cmd)).toBe(true);
    expect(has(section, "Unveiling morning")).toBe(true);
    expect(task).toContain("logs/<today>.summary.md");
    expect(task).toContain("logs/<today>.reply.md");
    expect(task).toContain(`"${SITE_NAME} <today>: no chat edition"`);
    expect(task).toContain("last 20 lines");
    expect(has(section, `"${SITE_NAME} ${DATE}: no chat edition"`)).toBe(true);
    expect(has(section, "the last 20 lines of logs/DATE.daily.log")).toBe(true);
    expect(has(section, "logs/DATE.summary.md")).toBe(true);
    expect(has(section, "logs/DATE.reply.md")).toBe(true);
    expect(has(section, "permission mode is JL's choice")).toBe(true);
    expect(has(section, NOTES.tooEarly(run.pack.window_end))).toBe(true);
    // The runbook is for the operator; it holds no instruction to the task's runner beyond TASK.md's own.
    expect(task).not.toContain("RUNBOOK");
  });

  it("RB7: the CLI and token section agrees with the code: the CLI path, the config folder, the keychain helper, the lock refusals and E_AUTH's wording", () => {
    const section = sectionOf("## The Claude CLI and its token");
    expect(has(section, DEFAULT_CLAUDE_BIN)).toBe(true);
    expect(has(section, DEFAULT_CLAUDE_CONFIG_DIR)).toBe(true);
    expect(has(section, "/Users/kobol/.unveiling/store-token.zsh")).toBe(true);
    // The two commands of the renewal, each on a line of its own in the block.
    const block = section.split("\n").map((l) => l.trim());
    expect(block).toContain("CLAUDE_CONFIG_DIR=$HOME/.unveiling/claude $HOME/.unveiling/cli/node_modules/.bin/claude setup-token");
    expect(block).toContain("zsh $HOME/.unveiling/store-token.zsh");
    expect(has(section, REFUSAL)).toBe(true);
    expect(has(section, `ends (E_AUTH)`)).toBe(true);
    expect(has(section, WHAT_HAPPENED.E_AUTH({} as WhatFacts))).toBe(true);
    expect(has(section, "Never paste the token anywhere else")).toBe(true);
    expect(has(section, "pinned to 2.1.316")).toBe(true);
    expect(read("fixtures", "agent", "cli-help-2.1.316.txt").length).toBeGreaterThan(100);
    // The token is only ever named, never shown: the section holds no value after setup-token's output.
    expect(secretsIn(section)).toEqual([]);
  });

  it("RB8: the lock section says what the lock code does: two hours, the line, the stale note and the folder case", () => {
    const section = sectionOf("## The lock");
    expect(has(section, heldLockLine(DATE, "2026-12-03T19:15:00.000Z").replace("03:15", "HH:MM"))).toBe(true);
    expect(has(section, NOTES.staleLock("HH:MM"))).toBe(true);
    expect(has(section, "older than 2 hours")).toBe(true);
    expect(has(section, "younger than 2 hours")).toBe(true);
    expect(has(section, "a folder at logs/.lock")).toBe(true);
    expect(has(section, "E_INTERNAL")).toBe(true);
    expect(has(section, "rmdir logs/.lock")).toBe(true);
    expect(has(section, "never rm -rf")).toBe(true);
    expect(section).not.toMatch(/rm -rf logs/);
    expect(has(entry("E_INTERNAL"), "A lock file that cannot be read also ends here")).toBe(true);
  });

  it("RB8: needs-review is described as daily.ts writes it: a failed run's draft, context, pack and logs, never committed or pruned", () => {
    const section = sectionOf("## needs-review");
    for (const f of ["drafts/DATE.json", "drafts/context.json", "packs/DATE.md", "logs/DATE.*"]) expect(has(section, f), f).toBe(true);
    expect(has(section, "Dry runs never write it")).toBe(true);
    expect(has(section, "never pruned")).toBe(true);
    expect(has(section, "never committed")).toBe(true);
    const daily = read("scripts", "daily.ts");
    expect(daily).toContain("if (errorCode && !dryRun)");
    expect(daily).toContain("P.needsReview");
  });

  it("RB9: the reader-report section matches §8.9 and the recheck code: the label, the form fields, three pages, the owner's close", () => {
    const section = sectionOf("## Reader reports and disputes");
    const recheck = read("scripts", "recheck.ts");
    expect(has(section, "error-report")).toBe(true);
    // The intake asks GitHub for the issues carrying the form's label.
    expect(intakeUrl("8gara8/UnveilingTracker", "2026-12-01T00:00:00Z")).toContain("labels=error-report");
    expect(has(section, "issues labelled error-report from GitHub")).toBe(true);
    expect(has(section, ".github/ISSUE_TEMPLATE/error-report.yml")).toBe(true);
    expect(exists(".github", "ISSUE_TEMPLATE", "error-report.yml")).toBe(true);
    expect(has(section, `at most ${INTAKE_LIMITS.maxPages} pages`)).toBe(true);
    expect(has(section, `at most ${run.budgets.reports_max} open reports`)).toBe(true);
    for (const phrase of ["form not parseable", "duplicate of", "closed by someone other than the owner; ignored"]) {
      expect(recheck, phrase).toContain(phrase);
      expect(has(section, phrase), phrase).toBe(true);
    }
    expect(recheck).toContain("closed_by");
    expect(has(section, "closed_by.login")).toBe(true);
    expect(has(section, NOTES.intakeUnavailable)).toBe(true);
    expect(has(section, CHAT_NOTES.reportUpheld("R-NNNN"))).toBe(true);
    expect(has(section, "REPORT_UPHELD")).toBe(true);
    expect(has(section, "The run never writes to GitHub")).toBe(true);
  });

  it("RB9: the E_METRICS entry gives --push as the fix, with the lines it ends with, and the two steps only for a state that is already staged", () => {
    const step = paragraphOf(entry("E_METRICS"), "Next step");
    const text = flat(step);
    const push = "npm run backfill -- --pace --refresh --push";
    const two = "PATH=/opt/homebrew/bin:$PATH npm run publish -- --date DATE --state";
    expect(has(step, push)).toBe(true);
    expect(has(step, "npm run backfill -- --pace --refresh")).toBe(true);
    expect(has(step, two)).toBe(true);
    // The one command comes first and the two steps follow as the alternative.
    expect(text.indexOf(push)).toBeGreaterThanOrEqual(0);
    expect(text.indexOf(push)).toBeLessThan(text.indexOf(two));
    expect(has(step, "02:00")).toBe(true);
    expect(has(step, CYBER_RUN.start)).toBe(true);
    for (const f of [
      "It rebuilds the state, takes the run lock and pushes only content/state/",
      "one commit, state: pace to <data cutoff>, made by publish's own state commit",
      "Published 1 state files to main as <commit>.",
      "Nothing was published: content/state/ already holds this state.",
      "the build ended from 03:00 to 04:30 (run it again from 04:30: today's answers are reused)",
      "for a state that is already staged in cache/staged/backfill/ or was staged by a run that stopped before it published",
      "with the state staged, only the second step is left",
      // The endings: what each exit is and what is kept, as tests/backfill.test.ts's real-publishState group has them.
      "(both exit 0, and the run lock is released)",
      "After the build, any other ending is exit 1 and says that nothing was published and why",
      "the lock is held or its file cannot be read (a folder at logs/.lock)",
      "or publish refused the tree (validation, wrong repository) or the push (push: the commit stays in the checkout, and the next morning's preflight tries it again, as the E_PUSH entry says)",
      "The state the build staged is kept in each case",
      "run it again after the budget resets, without --refresh (keep --push), and it resumes from the cache",
    ]) expect(has(step, f), f).toBe(true);
    // --push works, so the runbook says nothing of its being unwired, and never quotes the refusal an unwired build gave.
    for (const gone of ["has no --push yet", "which is not wired here", "publishState() (scripts/publish.ts, P3)", "Use the two steps when --push stops at once"]) {
      expect(has(RUNBOOK, gone), gone).toBe(false);
    }
    expect(has(sectionOf("## Manual runs and dry runs"), "`npm run backfill -- --pace --refresh --push` (the `E_METRICS` fix: rebuilds the state, takes the run lock and pushes only `content/state/`)")).toBe(true);
    // The lines and the subject it quotes are the code's.
    const backfill = read("scripts", "backfill.ts");
    expect(backfill).toContain("`Published ${r.files.length} state files to main as ${r.sha.slice(0, 7)}.`");
    expect(backfill).toContain('"Nothing was published: content/state/ already holds this state."');
    expect(commitTitle("state", { cutoff: "2026-11-30" })).toBe("state: pace to 2026-11-30");
  });

  it("RB9: backfill --push is refused from 02:00 to 04:30 as the runbook says, and not by the clock at 01:59 or 04:30", async () => {
    const root = tmp();
    const lines: string[] = [];
    const at2 = async (hhmm: string, plusMs = 0): Promise<number> => {
      lines.length = 0;
      return runBackfill(
        { root, pace: true, refresh: true, to: null, out: null, push: true, saveReference: null, edition: null },
        { now: () => new Date(at(D, hhmm) + plusMs), print: (l) => void lines.push(l), publishState: null },
      );
    };
    expect(await at2("02:00")).toBe(1);
    expect(lines.join("\n")).toContain("refused from 02:00 to 04:30");
    expect(await at2("04:29", 59_000)).toBe(1);
    expect(lines.join("\n")).toContain("refused from 02:00 to 04:30");
    expect(await at2("01:59", 59_000)).toBe(1);
    expect(lines.join("\n")).not.toContain("refused from 02:00 to 04:30");
    expect(await at2("04:30")).toBe(1);
    expect(lines.join("\n")).not.toContain("refused from 02:00 to 04:30");
    for (const g of ["in a worktree", "off `main`", "uncommitted changes", "and while `UT_CONTENT_DIR` is set (unset it: this command reads and writes `content/` only)"]) expect(has(entry("E_METRICS"), g), g).toBe(true);
    // The variable's refusal is the command's: its line is quoted in the code and named in the spec.
    expect(uncommented(read("scripts", "backfill.ts"))).toContain("UT_CONTENT_DIR is set (${elsewhere}). --push reads and writes content/ only: unset it.");
    expect(has(read("SPEC.md"), "`backfill.ts --push` §8.4: exit 1, before any work")).toBe(true);
  });

  it("RB10: the dry-run chain is SPEC §10 P3 step 4's commands, with UT_CONTENT_DIR only as a prefix, and the Chinese failure left to P6", () => {
    const spec = read("SPEC.md");
    const block = /```\nnpm run check\nnpm run agent:check -- --all[\s\S]*?```/.exec(spec);
    expect(block).not.toBeNull();
    const specCommands = block![0].split("\n").filter((l) => /^(?:mkdir|for|zsh|UT_CONTENT_DIR=)/.test(l)).map((l) => l.replace(/\s+#.*$/, "").trim());
    expect(specCommands).toHaveLength(6);
    const chain = /```\nmkdir -p logs\/dry-run[\s\S]*?```/.exec(RUNBOOK);
    expect(chain).not.toBeNull();
    const ours = chain![0].split("\n").filter((l) => l !== "```" && l !== "");
    // Every command of ours is the spec's, character for character; the spec's one forced Chinese failure (P6's flag) is the one left out.
    const zhFailure = specCommands.filter((c) => c.includes("--simulate-zh-failure"));
    expect(zhFailure).toHaveLength(1);
    expect(ours).toEqual(specCommands.filter((c) => !c.includes("--simulate-zh-failure")));
    for (const c of ours) expect(c.startsWith("UT_CONTENT_DIR=") || c.startsWith("for ") || !c.includes("UT_CONTENT_DIR"), c).toBe(true);
    // Nowhere does the runbook export the variable.
    expect(RUNBOOK).not.toMatch(/\bexport UT_CONTENT_DIR\b/);
    expect(RUNBOOK).not.toMatch(/(?<![ \w=-])UT_CONTENT_DIR=\S+\s*\n/);
    // "starts from 05:30 and by 01:40": a --no-deadline dry run may hold the lock for 77 minutes and must end before 03:00.
    const text = sectionOf("## Manual runs and dry runs");
    expect(has(text, "so it starts from 05:30 and by 01:40, to end before 03:00")).toBe(true);
    expect(P3_LIMITS.noDeadlineMs + P3_LIMITS.watchdogGraceMs).toBe(77 * MIN);
    expect(at(D, "01:40") + 77 * MIN).toBeLessThanOrEqual(at(D, "03:00"));
    // The spec's own words for the same window, in its P3 section (not the §9.3 row that repeats them).
    const p3 = spec.split("### P3: ")[1]!.split("\n### P4: ")[0]!;
    expect(p3).toMatch(/so it starts from 05:30 and by\s+01:40/);
  });

  it("RB18: every clock time the runbook writes is one of the config's, the spec's estimates or a named derived time, so no time is a minute off", () => {
    const sch = run.schedule;
    const fromSpec = (label: string): string[] => {
      const para = read("SPEC.md").split(label)[1]!.split("\n\n")[0]!;
      return [...para.matchAll(/\b(\d\d:\d\d)\b/g)].map((m) => m[1]!);
    };
    const allowed = new Set<string>([
      sch.start, sch.data_only_target, sch.retry_cutoff, sch.issue_start_by, sch.zh_start_by, sch.full_target, sch.hard_stop, sch.stale_after, sch.publish_until,
      CYBER_RUN.start, CYBER_RUN.end, RERUN_FROM, RERUN_BEFORE, run.pack.window_end,
      // The watchdog and the task's reply, the 15 minutes' wait before the window, and the dry run's latest start (SPEC §9.3, §10 P3).
      "04:27", "04:28", "03:00", "01:40",
      // The spec's estimates for a normal morning and for a Saturday (§8.2), and the backfill's hours (SPEC §5.4, §8.4).
      ...fromSpec("**A normal morning**"), ...fromSpec("**A Saturday morning**"), "02:00",
      // The runbook's own: the Pace's cutoff hour (00:00 UTC), the start in UTC the day before, the reply that is late, the 06:00 session.
      "00:00", "19:15", "04:35", "06:00",
    ]);
    const found = [...RUNBOOK.matchAll(/\b(\d\d):(\d\d)\b/g)].map((m) => m[0]);
    expect(found.length).toBeGreaterThan(100);
    for (const time of new Set(found)) expect(allowed.has(time), `${time} is not a time of the config, the spec or the runbook's own list`).toBe(true);
    // Each time of the runbook's own list is said once, in the sentence it belongs to.
    for (const [time, sentence] of [
      ["04:35", "If none has arrived by about 04:35"], ["06:00", "a fresh Claude session at 06:00 with a failed morning"],
      ["19:15", "(19:15 UTC the day before)"], ["00:00", "(00:00 UTC)"],
    ] as const) {
      expect(RUNBOOK.split(time).length - 1, time).toBe(1);
      expect(has(RUNBOOK, sentence), sentence).toBe(true);
    }
  });

  it("RB19: the sentences that name the start, the watchdog and the spec's estimates give the config's values, not a neighbouring time", () => {
    const sch = run.schedule;
    const para = read("SPEC.md").split("**A normal morning**")[1]!.split("\n\n")[0]!;
    const [, preflightEnd] = /preflight (\d\d:\d\d) to (\d\d:\d\d)/.exec(para)!.slice(1);
    const dataOnlyAbout = /data-only published about (\d\d:\d\d)/.exec(para)![1]!;
    const watchdog = hhmmOf(at(D, sch.hard_stop) + P3_LIMITS.watchdogGraceMs);
    expect([preflightEnd, dataOnlyAbout, watchdog]).toEqual(["03:16", "03:28", "04:27"]);
    const start = sch.start;
    for (const sentence of [
      `| ${start} to about ${preflightEnd} | Preflight`, `| about ${dataOnlyAbout} (target ${sch.data_only_target}) | The data-only edition is published`,
      `daily at ${start}, folder`, `from ${busyHours(run.pack.window_end).from} it waits for ${start}`, `Started from about ${sch.full_target} to ${sch.hard_stop} it can reach its ${watchdog} watchdog`,
      `starts the run at ${start} and another replies with the summary at 04:28`, `If Kobol slept through ${start}`, `No run at ${start}.`,
      `so a start after ${start} and before ${CYBER_RUN.end}`, `A real one that starts after ${start} and before ${CYBER_RUN.end} is skipped`,
      `which is over by its ${watchdog} watchdog`, `started at ${start} without --no-deadline`, `from about ${sch.full_target} to ${sch.hard_stop} it can reach its ${watchdog} watchdog`,
    ]) expect(has(RUNBOOK, sentence), sentence).toBe(true);
  });

  it("RB20: every quantity the runbook states (minutes, seconds, hours, days, weeks, credits, lines, pages, milliseconds) is one the code, the config or the spec has", () => {
    const b = run.budgets;
    const min = (ms: number): number => ms / MIN;
    const end = at(D, run.schedule.hard_stop);
    const allowed: Record<string, number[]> = {
      // The agent's budget, the --no-deadline run, it plus the watchdog's grace, the task's wait, and the retry cutoff before the hard stop.
      minutes: [b.agent_minutes, min(P3_LIMITS.noDeadlineMs), min(P3_LIMITS.noDeadlineMs + P3_LIMITS.watchdogGraceMs), 90, min(end - at(D, run.schedule.retry_cutoff))],
      seconds: [P3_LIMITS.netProbeMs / 1000],
      hours: [STALE_AFTER_MS / (60 * MIN)],
      days: [KEEP_DAYS],
      weeks: [620],
      credits: [13_600, 10_000],
      lines: [20],
      pages: [INTAKE_LIMITS.maxPages],
      milliseconds: [5_400_000],
    };
    const found = [...RUNBOOK.matchAll(/(\d[\d,]*)\s+(minutes?|seconds?|hours?|days?|weeks?|credits|lines|pages|milliseconds)\b/g)];
    expect(found.length).toBeGreaterThan(25);
    for (const m of found) {
      const key = /^(credits|lines|pages|milliseconds)$/.test(m[2]!) ? m[2]! : m[2]!.replace(/s?$/, "s");
      expect(allowed[key], m[0]).toBeDefined();
      expect(allowed[key]!, `"${m[0]}" is not a quantity of the code, the config or the spec`).toContain(Number(m[1]!.replaceAll(",", "")));
    }
    // The figures themselves, each against the place that sets it.
    expect(b.agent_minutes).toBe(30);
    expect(b.attempts_max).toBe(2);
    expect(P3_LIMITS.noDeadlineMs).toBe(75 * MIN);
    expect(RERUN_BEFORE).toBe(hhmmOf(at(D, run.schedule.publish_until) - P3_LIMITS.noDeadlineMs));
    expect(P3_LIMITS.netProbeMs).toBe(10_000);
    expect(KEEP_DAYS).toBe(60);
    // The sentences that carry them, so that a figure cannot move in one place and not the other.
    for (const sentence of [
      `drafts/DATE.json (${b.agent_minutes} minutes at most)`, `11:00 less the ${min(P3_LIMITS.noDeadlineMs)} minutes a --no-deadline run may take`,
      `never more than about ${min(P3_LIMITS.noDeadlineMs)} minutes`, `A start after ${RERUN_BEFORE} has less than ${min(P3_LIMITS.noDeadlineMs)} minutes before 11:00`,
      `it gets its own ${min(P3_LIMITS.noDeadlineMs)} minutes`, `up to ${min(P3_LIMITS.noDeadlineMs + P3_LIMITS.watchdogGraceMs)} minutes`,
      `its watchdog ${min(P3_LIMITS.noDeadlineMs + P3_LIMITS.watchdogGraceMs)} minutes after it starts`, "Do not shorten the 90 minutes",
      `N is at most ${b.attempts_max}`, "is 35 minutes before the end", "logs/, drafts/ and packs/ keep 60 days, pruned by the date in each file name",
      "in cache/ keep 60 days by file time", `GitHub did not answer within ${P3_LIMITS.netProbeMs / 1000} seconds`, "older than 2 hours, is stale",
      "(500 or more) counts as no answer", "at most 3 pages", "about 620 weeks from OpenAlex (about 13,600 credits, SPEC §5.4)",
      "a free key's budget is 10,000 credits a day", "the last 20 lines of logs/DATE.daily.log",
    ]) expect(has(RUNBOOK, sentence), sentence).toBe(true);
    // The two places the runbook's 20 lines and its 90 minutes come from, the task's prompt and the spec.
    expect(has(read("routine", "TASK.md"), "followed by the last 20 lines of")).toBe(true);
    expect(textHas(read("SPEC.md"), "about 620 weeks, 2,480 requests and about 13,600 credits"), "SPEC.md holds the text the runbook relies on").toBe(true);
    expect(textHas(read("SPEC.md"), /a free key gets \$1 a day, 10,000 credits/), "SPEC.md holds the text the runbook relies on").toBe(true);
    // 22 is the code's floor, and 500 is the code's edge for a server error.
    expect(has(RUNBOOK, `Preflight: arm64 Node ${MIN_NODE_MAJOR} or newer, the lock`)).toBe(true);
    expect(has(RUNBOOK, `usage N% of WINDOW limit shows from ${read("lib", "chat.ts").match(/usage\.utilization >= (0\.\d+)/)![1]!.replace("0.", "")}0%`)).toBe(true);
    expect(has(RUNBOOK, `arm64 Node ${MIN_NODE_MAJOR} or newer`)).toBe(true);
    expect(has(entry("E_NODE"), `older than ${MIN_NODE_MAJOR}, so it stopped in preflight`)).toBe(true);
    expect(has(entry("E_NODE"), `must say ${MIN_NODE_MAJOR} or newer`)).toBe(true);
    expect(() => checkPlatform({ arch: "arm64", nodeVersion: `v${MIN_NODE_MAJOR}.0.0` })).not.toThrow();
    expect(() => checkPlatform({ arch: "arm64", nodeVersion: `v${MIN_NODE_MAJOR - 1}.9.9` })).toThrow(/older than/);
  });

  it("RB20: the exit numbers, the step number and the rule numbers the runbook gives are the code's, the spec's and AGENTS.md's", async () => {
    const entryText = (c: string): string => entry(c);
    // The exits of daily.sh (SPEC §8.2) and of a refused flag, a refused environment variable and an unusable logs/.
    expect(has(RUNBOOK, "Exit codes of daily.sh: 0 published (full, partial or English-only), skipped or dry run, or a run held off by the lock; 1 failed; 2 usage error (no record); 3 data-only.")).toBe(true);
    expect(has(entryText("E_ZH"), "refused with exit 2 and no record")).toBe(true);
    expect(has(RUNBOOK, "refuses a set UT_CONTENT_DIR with exit 2 and the line")).toBe(true);
    expect(has(RUNBOOK, "(saved feed answers, for tests and dry runs only) with exit 2 and the line")).toBe(true);
    expect(has(entryText("E_INTERNAL"), "on stderr, exits 1 and writes no file")).toBe(true);
    expect(has(RUNBOOK, 'use --out for another file." and exits 1')).toBe(true);
    // A held lock: the run exits 0 and makes no run record, as the lock section says.
    const root = tmp();
    fs.mkdirSync(path.join(root, "logs"));
    const now = at(D, "03:20");
    fs.writeFileSync(path.join(root, "logs", ".lock"), JSON.stringify({ pid: process.pid, started: new Date(now - 30 * MIN).toISOString() }));
    const cwd = process.cwd();
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const saved = process.env.UT_CONTENT_DIR;
    delete process.env.UT_CONTENT_DIR;
    process.chdir(root);
    let code: number;
    try {
      code = await dailyMain([], { now: () => now, arch: "arm64" });
    } finally {
      process.chdir(cwd);
      log.mockRestore();
      if (saved !== undefined) process.env.UT_CONTENT_DIR = saved;
    }
    expect(code).toBe(0);
    expect(fs.existsSync(path.join(root, "logs", "runs.jsonl"))).toBe(false);
    expect(fs.readFileSync(path.join(root, "logs", `${D}.summary.md`), "utf8")).toBe(`${heldLockLine(D, new Date(now - 30 * MIN).toISOString())}\n`);
    expect(has(RUNBOOK, "exits 0 with no record")).toBe(true);
    // Preflight step 2 is the run lock, in the spec and in the code's own header.
    expect(textHas(read("SPEC.md"), "`takeRunLock()` (step 2:"), "SPEC.md holds the text the runbook relies on").toBe(true);
    expect(read("scripts", "preflight.ts")).toContain("step 2, the run lock");
    expect(RUNBOOK.match(/preflight step 2/g)!.length).toBe(2);
    // The agent check's exits, as its own header has them.
    expect(has(read("scripts", "agent-check.ts"), "Exit 0 when every test that ran passed, 1 otherwise")).toBe(true);
    expect(has(read("scripts", "agent-check.ts"), "2 when the CLI or the keychain token is")).toBe(true);
    expect(has(RUNBOOK, "Exit 0 when every test that ran passed, 1 otherwise, 2 when the CLI or the token is missing")).toBe(true);
    // The stop's exit numbers are 128 plus the signal's number.
    expect(has(sectionOf("## A run that is stopped or runs too long"), "(128 plus the signal's number)")).toBe(true);
    // AGENTS.md: section 5 is the rules, rule 1 names the siblings, rule 2 is native arm64 tools; the config folder is mode 700 in the spec.
    const agents = read("AGENTS.md");
    expect(textHas(agents, /^## 5\. Rules$/m), "AGENTS.md holds the text the runbook relies on").toBe(true);
    expect(textHas(agents, /^1\. \*\*Never touch the siblings:\*\*/m), "AGENTS.md holds the text the runbook relies on").toBe(true);
    expect(textHas(agents, /^2\. \*\*Native arm64 tools only:\*\*/m), "AGENTS.md holds the text the runbook relies on").toBe(true);
    expect(has(RUNBOOK, "(SPEC Appendix C, rule 2). Rule 2 is AGENTS.md section 5, rule 2")).toBe(true);
    expect(has(RUNBOOK, "AGENTS.md section 5, rule 1 names them")).toBe(true);
    expect(textHas(read("SPEC.md"), "(`UT_CLAUDE_CONFIG_DIR`), mode 700."), "SPEC.md holds the text the runbook relies on").toBe(true);
    expect(has(RUNBOOK, `${DEFAULT_CLAUDE_CONFIG_DIR} (mode 700)`)).toBe(true);
    // SPEC §10 P3: item 4 is the dry runs, and the tree's validate:all gives 0 errors.
    const p3 = read("SPEC.md").split("### P3: Morning pipeline (English)")[1]!.split("\n### P4")[0]!;
    expect(p3).toMatch(/^4\. Dry runs on Kobol with `--dry-run --no-deadline --date`/m);
    expect(p3).toMatch(/npm run validate:all\s+# 0 errors/);
    expect(has(RUNBOOK, "SPEC §10 P3 step 4; English-only editions")).toBe(true);
    expect(has(RUNBOOK, "validate:all on the tree must give 0 errors")).toBe(true);
  });

  it("RB20: GitHub's answer is a failure from HTTP 500 and not before, within the 10 seconds the runbook names", async () => {
    const answer = (status: number) => async () => ({ status }) as Response;
    await expect(checkNetwork(answer(499))).resolves.toBeUndefined();
    await expect(checkNetwork(answer(500))).rejects.toMatchObject({ code: "E_NET" });
    await expect(checkNetwork((() => new Promise(() => undefined)) as unknown as typeof fetch, 5)).rejects.toMatchObject({ code: "E_NET" });
    expect(has(entry("E_NET"), "GitHub did not answer within 10 seconds")).toBe(true);
  });

  it("RB21: every flag, date placeholder and file name the runbook writes is one the code has, so a typo in a command or a name fails here", () => {
    const FLAG = /(?<![\w-])--[a-z][a-z-]*(?![\w-])/g;
    const sources = [...tsFilesIn("scripts"), ...tsFilesIn("scripts/lib"), "scripts/daily.sh", "lib/chat.ts"].map((f) => read(f));
    const known = new Set(sources.flatMap((t) => t.match(FLAG) ?? []));
    // Flags of commands that are not this repo's: git's two, npm's prefix, gh's (named only to forbid it) and the token helper's.
    const external = new Set(["--oneline", "--show-current", "--prefix", "--show-token", "--openalex"]);
    const flags = new Set(RUNBOOK.match(FLAG) ?? []);
    expect(flags.size).toBeGreaterThan(25);
    for (const f of flags) expect(known.has(f) || external.has(f), `${f} is a flag of no script`).toBe(true);
    // Each `npm run NAME -- ARGS` takes the flags of its own script, and a date there is the placeholder DATE.
    const spans = RUNBOOK.split("`").filter((_, i) => i % 2 === 1).map((x) => x.replace(/\s+/g, " ").trim());
    let seen = 0;
    for (const c of spans) {
      const m = /^(?:[A-Z_]+=\S+ )*npm run ([\w:-]+)(?: -- (.*))?$/.exec(c);
      if (m === null) continue;
      seen += 1;
      const script = pkg.scripts[m[1]!];
      expect(script, c).toBeDefined();
      const own = new Set([...read(/scripts\/[\w-]+\.ts/.exec(script!)![0]).match(FLAG)!, ...(script!.match(FLAG) ?? [])]);
      const args = m[2] ?? "";
      for (const f of args.match(FLAG) ?? []) expect(own.has(f), `${c}: ${f} is no flag of npm run ${m[1]}`).toBe(true);
      // `ledger:frame` (SPEC §8.15) also takes its batch folder, written with the placeholder BATCH.
      const values = m[1] === "ledger:frame" ? ["DATE", "drafts/DATE.json", "seed/ledger-frame/BATCH"] : ["DATE", "drafts/DATE.json"];
      for (const v of args.split(" ").filter((t) => t !== "" && !t.startsWith("--"))) expect(values, c).toContain(v);
      for (const v of args.matchAll(/--date (\S+)/g)) expect(v[1], c).toBe("DATE");
    }
    expect(seen).toBeGreaterThan(25);
    // The placeholder is DATE alone or the start of a file name this run writes (runPaths); never DATE with letters after it.
    expect(RUNBOOK.match(/\bDATE[A-Za-z]/g)).toBeNull();
    const p = runPaths(ROOT, D);
    // The issue pass's transcripts (SPEC §8.2 stage 9a) have the repair round written K, as the agent's do.
    const names = [...Object.values(p).filter((v): v is string => typeof v === "string"), agentTranscript(p, 7), agentTranscript(p, 7, 8), issueTranscript(p), issueTranscript(p, 8)]
      .map((f) => path.relative(ROOT, f).replaceAll(path.sep, "/").replaceAll(D, DATE).replace(/agent-7-repair-8/, "agent-N-repair-K").replace(/agent-7/, "agent-N").replace(/issue-1-repair-8/, "issue-1-repair-K"));
    for (const t of new Set(RUNBOOK.match(/\bDATE\.[A-Za-z][\w.-]*[A-Za-z0-9]/g))) {
      const generic = t.replace(/agent-\d+-repair-\d+/, "agent-N-repair-K").replace(/agent-\d+/, "agent-N");
      expect(names.some((n) => n.includes(generic)), `${t} is no file name of runPaths()`).toBe(true);
    }
  });

  /** A source file's text with the `// ` that starts each comment line taken out, so that a sentence the comment wraps reads as one. */
  const uncommented = (text: string): string => text.replace(/\n\/\/ ?/g, "\n");

  /** Runs `f` with a scratch folder as the working directory and the output captured; lists what it left there (folders end in a slash). */
  const inRoot = async (setup: (root: string) => void, f: () => Promise<number>): Promise<{ root: string; code: number; text: string; files: string[] }> => {
    const root = tmp();
    setup(root);
    const cwd = process.cwd();
    const saved = process.env.UT_CONTENT_DIR;
    delete process.env.UT_CONTENT_DIR;
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    process.chdir(root);
    let code = -1;
    try {
      code = await f();
    } finally {
      process.chdir(cwd);
      if (saved !== undefined) process.env.UT_CONTENT_DIR = saved;
    }
    const text = [...err.mock.calls, ...log.mock.calls, ...stderr.mock.calls].map((c) => String(c[0])).join("\n");
    for (const spy of [err, log, stderr]) spy.mockRestore();
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        files.push(`${path.relative(root, path.join(dir, e.name)).replaceAll(path.sep, "/")}${e.isDirectory() ? "/" : ""}`);
        if (e.isDirectory()) walk(path.join(dir, e.name));
      }
    };
    walk(root);
    return { root, code, text, files: files.sort() };
  };

  it("RB22: what a run leaves behind when it stops early is what the runbook says: a failed summary and a runs line for a preflight failure, nothing for a usage error", async () => {
    const now = at(D, "03:20");
    const logs = (root: string, name: string): string => path.join(root, "logs", name);
    // E_ARCH: a failed summary and a runs.jsonl line, no run record under content/.
    const arch = await inRoot(() => undefined, () => dailyMain([], { now: () => now, arch: "x64" }));
    expect(arch.code).toBe(1);
    expect(arch.files).toEqual(["logs/", `logs/${D}.daily.log`, `logs/${D}.summary.md`, "logs/runs.jsonl"]);
    expect(JSON.parse(fs.readFileSync(logs(arch.root, "runs.jsonl"), "utf8").trim().split("\n").at(-1)!)).toMatchObject({ outcome: "failed", error_code: "E_ARCH" });
    expect(has(entry("E_ARCH"), "no run record was made (the failed summary and the runs.jsonl line are)")).toBe(true);
    // A folder at logs/.lock: E_INTERNAL at step 2, the same files, the folder left alone, the error's own stack in the log.
    const folder = await inRoot((r) => fs.mkdirSync(path.join(r, "logs", ".lock"), { recursive: true }), () => dailyMain([], { now: () => now, arch: "arm64" }));
    expect(folder.code).toBe(1);
    expect(folder.files).toEqual(["logs/", "logs/.lock/", `logs/${D}.daily.log`, `logs/${D}.summary.md`, "logs/runs.jsonl"]);
    const log = fs.readFileSync(logs(folder.root, `${D}.daily.log`), "utf8");
    expect(log).toContain("EISDIR: illegal operation on a directory, read");
    expect(log.trimEnd().split("\n").at(-1)).toMatch(/Run ended: failed\.$/);
    expect(log.trimEnd().split("\n").at(-2)).toMatch(/^\s+at /);
    expect(JSON.parse(fs.readFileSync(logs(folder.root, "runs.jsonl"), "utf8").trim())).toMatchObject({ outcome: "failed", error_code: "E_INTERNAL" });
    const lock = sectionOf("## The lock");
    for (const f of ["E_INTERNAL, no run record (the failed summary and the runs.jsonl line are written), and leaves the folder alone", "EISDIR: illegal operation on a directory, read", "just before \"Run ended: failed.\""]) expect(has(lock, f), f).toBe(true);
    expect(has(entry("E_INTERNAL"), "at preflight step 2, with no run record (the failed summary and the runs.jsonl line are written)")).toBe(true);
    // publish by hand, on the same folder, says the line the runbook quotes (it is publish's, not the morning run's) and leaves the folder.
    const pub = await inRoot((r) => fs.mkdirSync(path.join(r, "logs", ".lock"), { recursive: true }), () => publishMain(["--date", D], { arch: "arm64", now: () => now }));
    expect(pub.code).toBe(1);
    expect(pub.text).toMatch(/^Nothing published: logs\/\.lock could not be taken \(EISDIR\)\.$/m);
    expect(pub.files).toEqual(["logs/", "logs/.lock/"]);
    expect(has(lock, "Nothing published: logs/.lock could not be taken (CODE).")).toBe(true);
    expect(has(RUNBOOK, "Nothing published: logs/.lock could not be taken", )).toBe(true);
    // `backfill --push` says its own line for the same folder (tests/backfill.test.ts runs it); the runbook quotes the two lines and no third.
    expect(has(lock, "`backfill --push`, after its build, \"Nothing was published: logs/.lock could not be taken (CODE).\"")).toBe(true);
    expect(uncommented(read("scripts", "backfill.ts"))).toContain("`Nothing was published: logs/.lock could not be taken (${");
    expect(RUNBOOK.split("could not be taken").length - 1).toBe(2);
    // The row of the status file says which runs leave no record, and which write no runs line at all.
    expect(has(RUNBOOK, "A run that fails in preflight steps 1 to 5 (the platform, the lock, the config and clock, the network, git) leaves no run record here; it still writes its failed summary and its logs/runs.jsonl line")).toBe(true);
    expect(has(RUNBOOK, "A usage error, an unusable logs/ and a held lock write no runs.jsonl line at all (a held lock writes only its one-line summary, when none exists)")).toBe(true);
    // A usage error, a past date without --dry-run and a refused --zh write nothing and exit 2.
    const usage = await inRoot(() => undefined, () => dailyMain(["--no-such-flag"], { now: () => now, arch: "arm64" }));
    expect([usage.code, usage.files]).toEqual([2, []]);
    const past = await inRoot(() => undefined, () => dailyMain(["--date", "2026-12-01"], { now: () => now, arch: "arm64" }));
    expect([past.code, past.files]).toEqual([2, []]);
    expect(past.text).toContain("Publishing a date other than today needs --dry-run; past editions are never published.");
    expect(has(RUNBOOK, "runs a past date and needs --dry-run: past editions are never published.")).toBe(true);
    const zh = await inRoot(() => undefined, () => contextMain(["--zh"]));
    expect([zh.code, zh.files]).toEqual([2, []]);
    expect(zh.text).toContain("the Chinese pass is P6's");
    expect(has(RUNBOOK, "It has no Chinese form yet: --zh is refused with exit 2")).toBe(true);
    // The status module says the same of a usage error.
    expect(read("scripts", "lib", "status.ts")).toContain("2 is a usage error, which has no record");
  });

  it("RB22: a publish by hand refuses while a run holds the lock, and a stop frees the lock, writes nothing and exits 128 plus the signal", async () => {
    const now = at(D, "03:20");
    const held = (r: string): void => {
      fs.mkdirSync(path.join(r, "logs"));
      fs.writeFileSync(path.join(r, "logs", ".lock"), JSON.stringify({ pid: process.pid, started: new Date(now - 30 * MIN).toISOString() }));
    };
    const pub = await inRoot(held, () => publishMain(["--date", D], { arch: "arm64", now: () => now }));
    expect(pub.code).toBe(1);
    expect(pub.text).toContain(heldLockLine(D, new Date(now - 30 * MIN).toISOString()));
    expect(pub.files).toEqual(["logs/", "logs/.lock"]);
    const state = await inRoot(held, () => publishMain(["--date", D, "--state"], { arch: "arm64", now: () => now }));
    expect(state.code).toBe(1);
    expect(state.text).toContain(heldLockLine(D, new Date(now - 30 * MIN).toISOString()));
    // The lock sentences: who takes it and who respects it, and the main checkout's fast-forward.
    const lock = sectionOf("## The lock");
    for (const f of [
      "publish, backfill --push and the agent check take or respect the same lock and refuse while a run holds it; the main checkout is never fast-forwarded while it is held",
      "writes that line to logs/DATE.summary.md only if the file does not exist, and exits 0 with no record",
      "is stale: the next run replaces it and notes \"Replaced a stale lock from HH:MM.\" on its preflight stage",
      "So a run that died never blocks the next morning, and a lock file never needs deleting by hand",
    ]) expect(has(lock, f), f).toBe(true);
    expect(has(read("AGENTS.md"), "never while logs/.lock is held")).toBe(true);
    expect(has(read("scripts", "agent-check.ts"), "the check takes no lock, so it never stops a morning")).toBe(true);
    expect(has(read("scripts", "agent-check.ts"), "while logs/.lock is held")).toBe(true);
    expect(has(uncommented(read("scripts", "backfill.ts")), "takes the run lock (logs/.lock; refused while a run holds it)")).toBe(true);
    expect(has(sectionOf("## Manual runs and dry runs") + RUNBOOK, "It rebuilds the state, takes the run lock and pushes only content/state/")).toBe(true);
    // The sentence is true of the code: the lock is taken before the state is handed to publish's own state commit, and released after it, also on an error.
    const backfillCode = read("scripts", "backfill.ts");
    expect(backfillCode).toContain('import { publishState } from "./publish";');
    expect(backfillCode).toMatch(/lock = acquireLock\(lockFile, d\.now\(\)\.getTime\(\)\);[\s\S]*?try \{\s+const r = await d\.publishState!\([\s\S]*?finally \{\s+releaseLock\(lockFile\);/);
    expect(has(sectionOf("## The lock"), "publish, backfill --push and the agent check take or respect the same lock")).toBe(true);
    // A stop: each signal frees our lock, leaves logs/ empty (no summary, no runs line) and exits with 128 plus its number.
    const root = tmp();
    const lockFile = path.join(root, "logs", ".lock");
    fs.mkdirSync(path.dirname(lockFile));
    for (const [name, n] of Object.entries(STOP_SIGNALS)) {
      fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, started: new Date(now).toISOString() }));
      const handlers = new Map<string, () => void>();
      const exits: number[] = [];
      const proc = {
        on: (event: string, fn: () => void) => { handlers.set(event, fn); return proc; },
        off: () => proc,
        exit: (code?: number) => { exits.push(code ?? 0); },
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
      };
      const undo = installEntryGuards(lockFile, proc as unknown as GuardedProcess);
      handlers.get(name)!();
      undo();
      expect(exits, name).toEqual([128 + n]);
      expect(fs.existsSync(lockFile), name).toBe(false);
      expect(fs.readdirSync(path.dirname(lockFile)), name).toEqual([]);
    }
    const stopped = sectionOf("## A run that is stopped or runs too long");
    for (const f of [
      "kills the agent and any git call it has going, frees logs/.lock and exits at once with 143, 129 or 130",
      "It writes no summary, so the task's reply is its fallback line",
      "An edition that was already published stands",
      "adds the log line \"Watchdog: the run passed HH:MM; ending.\", kills the agent and any git call, frees the lock and exits 1",
    ]) expect(has(stopped, f), f).toBe(true);
  });

  it("RB22: the sentences about what the run keeps, takes and never does that the code states elsewhere", () => {
    // The commit subject, the dry run's own next step, the recheck's read-only intake and the forms of --force.
    expect(read("scripts", "publish.ts")).toContain('${f.englishOnly ? ", English-only" : ""}');
    expect(has(RUNBOOK, "its commit subject ends (full, English-only) and the chat edition never shows E_ZH")).toBe(true);
    expect(has(RUNBOOK, "every edition is English-only")).toBe(true);
    expect(read("lib", "chat.ts")).toContain("export const DRY_RUN_NEXT_STEP");
    expect(has(RUNBOOK, "A dry run's chat edition gives its own next step (DRY_RUN_NEXT_STEP)")).toBe(true);
    expect(has(uncommented(read("scripts", "recheck.ts")), "Intake only reads GitHub, never writes to it")).toBe(true);
    expect(has(RUNBOOK, "It reads GitHub, never writes to it")).toBe(true);
    expect(has(entry("E_PUBLISH"), "so both the hand command and the rerun take --force")).toBe(true);
    // The token and the CLI: never printed, never on the PATH.
    expect(has(entry("E_PUSH"), "check gh's login on Kobol (SPEC §9.6) with gh auth status (never --show-token)")).toBe(true);
    expect(has(sectionOf("## The Claude CLI and its token"), "It is deliberately not on the PATH, so JL's own claude is unaffected")).toBe(true);
    expect(read("scripts", "daily.sh")).not.toContain(".unveiling/cli");
    expect(read("scripts", "daily.sh")).toContain("export PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin");
    // A token that is missing or expired ends the editorial pass and leaves the data-only edition standing (SPEC §9.4's table).
    expect(has(sectionOf("## What can stop a morning"), "E_AUTH; the data-only edition stands")).toBe(true);
    expect(CHAT_NOTES).toBeDefined();
    expect(WHAT_HAPPENED.E_AUTH({} as WhatFacts)).toBe("The agent's sign-in token was missing or expired, so no editorial pass ran.");
    expect(has(read("SPEC.md"), "Agent token missing, expired or revoked | E_AUTH; the data-only edition stands")).toBe(true);
  });

  it("RB23: the rerun window is the same wherever 'rerun from' appears, and the rows of 'What can stop a morning' say what the spec's table says", () => {
    const reruns = [...RUNBOOK.matchAll(/rerun from (\d\d:\d\d) to (\d\d:\d\d)/g)].map((m) => `${m[1]}-${m[2]}`);
    expect(reruns.length).toBeGreaterThan(10);
    for (const r of reruns) expect(r).toBe(`${RERUN_FROM}-${RERUN_BEFORE}`);
    // The rows: each says its facts as the spec's table has them (the codes are pinned in RB15).
    const section = sectionOf("## What can stop a morning");
    const specTable = read("SPEC.md").split("**What can stop a morning**")[1]!.split("\n### 9.4")[0]!;
    for (const [mine, spec] of [
      ["No run at 03:15", "No run at 03:15"],
      ["The app skips the next scheduled run", "The app skips the run"],
      ["keep the command in routine/TASK.md exactly as approved", "keep `TASK.md`'s command exactly as approved"],
      ["E_AUTH; the data-only edition stands | JL renews it (\"The Claude CLI and its token\"), then a rerun", "`E_AUTH`; the data-only edition stands | JL renews it (§9.6); a manual rerun"],
      ["E_LIMIT; the data-only edition stands until the window resets", "`E_LIMIT`; data-only until the window resets"],
      ["shared with JL's own sessions", "shared with JL's sessions"],
      ["Nothing automatic; calibration looks at the usage the morning runs need", "None automatic; calibration looks at the usage the four morning runs need"],
      ["The Pace is stale or missing; the brief still publishes", "The Pace is stale or missing; the brief still publishes"],
      ["E_NET; nothing is published | A rerun", "`E_NET`; nothing published | A manual rerun"],
    ] as const) {
      expect(has(section, mine), mine).toBe(true);
      expect(has(specTable, spec), spec).toBe(true);
    }
    expect(has(section, "Kobol asleep, off or logged out, or the app closed | No run at 03:15. On waking, the app starts one catch-up run")).toBe(true);
    expect(has(section, "after 04:25 it publishes a data-only edition at most, and after 11:00 it skips")).toBe(true);
  });

  it("RB24: the runbook's claims of what is never committed, pruned, written or allowed are the code's and the repo's", () => {
    // Never committed: drafts, packs, logs and needs-review are all in .gitignore; the runbook says so of the draft and of needs-review.
    const ignore = read(".gitignore").split("\n").map((l) => l.trim());
    for (const f of ["/drafts/", "/packs/", "/logs/", "/needs-review/"]) expect(ignore, f).toContain(f);
    expect(has(RUNBOOK, "The agent's draft of the full edition, before it is published (never committed)")).toBe(true);
    expect(has(RUNBOOK, "The folder is never committed (it can hold attacker-written text and failed drafts), never pruned, and kept until Claude clears it when JL asks")).toBe(true);
    expect(has(RUNBOOK, "Pace's OpenAlex answers in cache/openalex/ are never pruned. The dry-run tree logs/dry-run/tree/ and needs-review/ are never pruned.")).toBe(true);
    // The intake reads GitHub without a login and never writes to it: no authorisation header and only GET.
    const recheck = read("scripts", "recheck.ts");
    expect(recheck).not.toMatch(/Authorization/i);
    expect([...recheck.matchAll(/method:\s*"(\w+)"/g)].map((m) => m[1])).toEqual(["GET"]);
    expect(has(RUNBOOK, "reads the repository's issues labelled error-report from GitHub, at most 3 pages, without logging in")).toBe(true);
    expect(has(RUNBOOK, "run never writes to GitHub: no comment, no label, no close")).toBe(true);
    // A stack trace sits just before the last line of a failed run's log.
    expect(has(RUNBOOK, "the last is Run ended: <outcome>.; a stack trace sits just before it on E_INTERNAL")).toBe(true);
    // The flag rules: --force replaces a full edition (two places), a real run and a run that is not a dry run are what the sentences say.
    expect(has(RUNBOOK, "--force replaces a full edition that is already published")).toBe(true);
    expect(has(RUNBOOK, "--force replaces a full edition (after a failed --force rerun the earlier one stands, and publish refuses without it)")).toBe(true);
    expect(has(RUNBOOK, "A real run (not a dry run) also refuses a set UT_CONTENT_DIR")).toBe(true);
    expect(has(RUNBOOK, "When a run that is not a dry run ends with an error code")).toBe(true);
    expect(has(RUNBOOK, `started from ${RERUN_FROM} and by ${RERUN_BEFORE} (earlier than ${RERUN_FROM} it is skipped for ${SIBLING}'s run)`)).toBe(true);
    // The Pace rebuild: its command refuses from 02:00 to 04:30, in a worktree, off main and with uncommitted changes, and takes the run lock.
    expect(has(RUNBOOK, "The command refuses from 02:00 to 04:30, in a worktree, off main and with uncommitted changes")).toBe(true);
    expect(has(uncommented(read("scripts", "backfill.ts")), "is refused, before any work, in a worktree, off `main`, with uncommitted changes or from 02:00 to 04:30 Taipei")).toBe(true);
    expect(has(RUNBOOK, "publish --state takes the run lock and is refused while a run holds it")).toBe(true);
    // The watchdog leaves a published data-only edition standing: its handler removes nothing under content/.
    expect(has(sectionOf("## A run that is stopped or runs too long"), "The data-only edition, if it was published, stands")).toBe(true);
    expect(has(RUNBOOK, "Replaced a stale lock from HH:MM.")).toBe(true);
  });

  it("RB11: every section the runbook cites is in the spec, and every quoted label is a bold lead-in of that section", () => {
    const spec = read("SPEC.md");
    const headings = new Set([...spec.matchAll(/^#{2,3} (\d+(?:\.\d+)?)\.? /gm)].map((m) => m[1]!));
    const refs = [...new Set([...RUNBOOK.matchAll(/§(\d+(?:\.\d+)?)/g)].map((m) => m[1]!))];
    expect(refs.length).toBeGreaterThan(6);
    for (const r of refs) expect(headings.has(r), `§${r} is a heading of SPEC.md`).toBe(true);
    const quoted = [...RUNBOOK.matchAll(/§(\d+\.\d+) "([^"]+)"/g)].map((m) => ({ section: m[1]!, label: m[2]! }));
    expect(quoted.map((q) => q.label)).toEqual(expect.arrayContaining(["A normal morning", "Stages"]));
    for (const q of quoted) {
      const from = spec.search(new RegExp(`^### ${q.section.replace(".", "\\.")} `, "m"));
      expect(from, `SPEC §${q.section}`).toBeGreaterThanOrEqual(0);
      const rest = spec.slice(from + 4);
      const to = rest.search(/^#{2,3} /m);
      expect(rest.slice(0, to < 0 ? undefined : to).includes(`**${q.label}`), `SPEC §${q.section} "${q.label}"`).toBe(true);
    }
    // The P3 section the runbook sends the operator to for the dry-run chain is where the spec has it.
    expect(textHas(spec, "### P3: Morning pipeline"), "SPEC.md holds the text the runbook relies on").toBe(true);
  });

  it("RB12: E_METRICS is raised whenever no metrics file is left, and then only the data-only edition goes out: the entry says so, in the note the code writes", () => {
    const daily = read("scripts", "daily.ts");
    expect(daily).toMatch(/state\.mf = metricsFor\(root, P\.content, D\);\s+cur\(\)\.pace_status = [^;]+;\s+if \(!state\.mf\) fail\("E_METRICS", "metrics"\);/);
    expect(daily).toContain('else if (!mf) skipEditorial(NOTES.notRun("metrics"));');
    expect(daily).toMatch(/writeFile\(P\.metricsLog, m\.lines\.length/);
    expect(read("scripts", "metrics.ts")).toContain("the deadline passed before anything was written.");
    const e = entry("E_METRICS");
    expect(has(e, WHAT_HAPPENED.E_METRICS({} as WhatFacts))).toBe(true);
    expect(has(e, NOTES.notRun("metrics"))).toBe(true);
    for (const f of [
      "whenever the metrics stage leaves no metrics file", "only the data-only edition goes out", "no agent call is made",
      "logs/DATE.metrics.log", "logs/DATE.daily.log", "Pace stale",
    ]) expect(has(e, f), f).toBe(true);
    // The two sentences the first draft of this entry had are wrong against the code above.
    expect(has(e, "The data-only edition and the full one still go out")).toBe(false);
    expect(has(e, "Only a version mismatch raises this code")).toBe(false);
    expect(CHAT_NOTES.paceStale("2026-11-30")).toMatch(/^Pace stale: /);
  });

  it("RB13: the command line wires publish's own publishState() into --push, and the two routes are the same files: backfill stages where publish --state reads", async () => {
    const backfill = read("scripts", "backfill.ts");
    // Wired: the import and the one call that hands it over, and the refusal an unwired build gave is gone from the code and the runbook.
    expect(backfill).toContain('import { publishState } from "./publish";');
    expect(backfill).toContain("return runBackfill(o, { ...deps, publishState: deps.publishState === undefined ? publishState : deps.publishState, apiKey });");
    const OLD_REFUSAL = "--push needs publish's publishState() (scripts/publish.ts, P3), which is not wired here: nothing was done.";
    expect(backfill).not.toContain(OLD_REFUSAL);
    expect(has(RUNBOOK, OLD_REFUSAL)).toBe(false);
    expect(has(RUNBOOK, "not wired")).toBe(false);
    // The one refusal that is left is a caller's that gives no dependency, and it is not the command line's.
    expect(backfill).toContain('throw new Refused("--push needs a publishState dependency: nothing was done.");');
    expect(has(RUNBOOK, "needs a publishState dependency")).toBe(false);
    // In action: main() with no dependency goes past that check into the build (a run that has no OpenAlex answer to read stops at its first
    // week, here), where a caller with none is refused before any work. The checkout passes the guards: a clean main in a repository of its own.
    const root = tmp();
    fs.cpSync(path.join(ROOT, "config"), path.join(root, "config"), { recursive: true });
    fs.writeFileSync(path.join(root, ".gitignore"), "/cache/\n/logs/\n");
    const g = (...args: string[]): string => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.org", "-c", "commit.gpgsign=false", ...args], {
      cwd: root, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
    });
    g("init", "-q", "-b", "main");
    g("add", "-A");
    g("commit", "-q", "-m", "base");
    const feeds = tmp();
    fs.writeFileSync(path.join(feeds, "index.json"), "{}");
    const saved = process.env.UT_FIXTURE_FEEDS;
    process.env.UT_FIXTURE_FEEDS = feeds;
    const wired: string[] = [];
    const bare: string[] = [];
    try {
      const deps = { now: () => new Date(at(D, "05:10")), apiKey: null };
      expect(await backfillMain(["--pace", "--push"], { ...deps, print: (l) => void wired.push(l) }, root)).toBe(1);
      expect(await runBackfill({ root, pace: true, refresh: false, to: null, out: null, push: true, saveReference: null, edition: null }, { ...deps, print: (l) => void bare.push(l) })).toBe(1);
    } finally {
      if (saved === undefined) delete process.env.UT_FIXTURE_FEEDS;
      else process.env.UT_FIXTURE_FEEDS = saved;
    }
    expect(bare).toEqual(["--push needs a publishState dependency: nothing was done."]);
    expect(wired.some((l) => l.startsWith(`Backfill ${D}: `))).toBe(true);
    expect(wired.some((l) => l.startsWith("Backfill stopped at the week of 2015-01-05"))).toBe(true);
    expect(wired).not.toContain(bare[0]);
    // The spec quotes the two lines of §8.4's `--push` that this build added, and the code prints both.
    const spec = read("SPEC.md");
    expect(has(spec, "and the command prints `Nothing was published: content/state/ already holds this state.` and exits 0")).toBe(true);
    expect(has(spec, "exit 1 and `Nothing was published: logs/.lock could not be taken (EISDIR).`, the staged state kept")).toBe(true);
    expect(backfill).toContain("`Nothing was published: logs/.lock could not be taken (${");
    // The command line wires publishState() as the spec says, a dependency given as undefined counting as none given.
    expect(has(spec, "a dependency given as `undefined` is absent, one given as `null` is none")).toBe(true);
    // The guards §8.4 lists are the code's, the variable's among them (checked first, so before the clock).
    expect(has(spec, "is refused, before any work, in a worktree, off `main`, with uncommitted changes, with a set `UT_CONTENT_DIR` (an empty one is unset;")).toBe(true);
    expect(backfill.indexOf("if (elsewhere) throw new Refused(")).toBeGreaterThan(0);
    expect(backfill.indexOf("if (elsewhere) throw new Refused(")).toBeLessThan(backfill.indexOf("if (t >= \"02:00\" && t < \"04:30\") throw new Refused("));
    expect(backfill).toContain("publishState: deps.publishState === undefined ? publishState : deps.publishState");
    // The two routes read and write one folder, and the entry's remaining sentences are the code's.
    expect(backfill).toContain('export const DEFAULT_OUT = cachePaths(".").stagedBackfill;');
    expect(read("scripts", "publish.ts")).toContain("const stagedDir = cachePaths(root).stagedBackfill;");
    expect(backfill).toContain("const r = await d.publishState!({");
    expect(backfill).toContain("root, date: today, stagedDir: out, cutoff,");
    expect(BACKFILL_USAGE).toContain("--refresh");
    // A refused request stops the build, and the run says to run it again without --refresh (SPEC §5.4): the entry says the same.
    expect(backfill).toContain("Run the same command again after the budget resets, without --refresh.");
    for (const f of ["10,000 credits a day", "without `--refresh`", "(keep `--push`)", "13,600 credits"]) expect(has(entry("E_METRICS"), f), f).toBe(true);
    expect(textHas(read("SPEC.md"), /about 13,600 credits/), "SPEC.md holds the text the runbook relies on").toBe(true);
    expect(textHas(read("SPEC.md"), /a free key's budget is 10,000 credits a day/), "SPEC.md holds the text the runbook relies on").toBe(true);
  }, 30_000);

  it("RB14: a stop and the watchdog are described as the code does them: the signals and exit numbers, the watchdog's summary and its log line", () => {
    const section = sectionOf("## A run that is stopped or runs too long");
    expect(STOP_SIGNALS).toEqual({ SIGHUP: 1, SIGINT: 2, SIGTERM: 15 });
    for (const name of Object.keys(STOP_SIGNALS)) expect(has(section, name), name).toBe(true);
    const exits = [STOP_SIGNALS.SIGTERM, STOP_SIGNALS.SIGHUP, STOP_SIGNALS.SIGINT].map((n) => 128 + n);
    expect(has(section, `exits at once with ${exits[0]}, ${exits[1]} or ${exits[2]}`)).toBe(true);
    const [first, second] = fallbackChat(D, new WatchdogTimeout()).trimEnd().split("\n");
    expect(first).toBe(`**${SITE_NAME} ${D} \u00b7 failed** (E_INTERNAL)`);
    expect(second).toBe("The chat edition could not be rendered (WatchdogTimeout).");
    expect(has(section, "whose first line ends (E_INTERNAL)")).toBe(true);
    expect(has(section, `whose second reads "${second}"`)).toBe(true);
    expect(has(section, `"${LINES.watchdog("HH:MM")}"`)).toBe(true);
    expect(has(entry("E_INTERNAL"), `"${second}"`)).toBe(true);
    expect(has(section, "77 minutes after its start for a --no-deadline run")).toBe(true);
    expect(has(section, "04:27 on the morning's own clock")).toBe(true);
    expect(P3_LIMITS.noDeadlineMs + P3_LIMITS.watchdogGraceMs).toBe(77 * MIN);
    // Neither ends in a finish step: the runs line and the end record are the finish step's, so the section says both are absent.
    expect(has(section, "no `logs/runs.jsonl` line and no end record")).toBe(true);
    expect(has(sectionOf("## Where to look, and how to read it"), "A run that is stopped or runs too long")).toBe(true);
  });

  it("RB15: 'What can stop a morning' has the spec's six causes, the codes it names exist, and the task's 90-minute wait outlasts the longest run", () => {
    const section = sectionOf("## What can stop a morning");
    const rows = section.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| Cause") && !l.startsWith("|---"));
    expect(rows).toHaveLength(6);
    const spec = read("SPEC.md");
    const specTable = spec.split("**What can stop a morning**")[1]!.split("\n### 9.4")[0]!;
    expect(specTable.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| Cause") && !l.startsWith("|---"))).toHaveLength(6);
    for (const c of ["E_AUTH", "E_LIMIT", "E_NET"]) {
      expect(ERROR_CODES).toContain(c);
      expect(has(section, c), c).toBe(true);
    }
    expect(has(section, CHAT_NOTES.usage(80, "WINDOW").replace("80", "N"))).toBe(true);
    expect(read("lib", "chat.ts")).toContain("usage.utilization >= 0.8");
    expect(has(section, "04:27 watchdog")).toBe(true);
    // The long wait: the Bash tool's timeout the prompt sets, against the longest a run can last.
    const task = read("routine", "TASK.md");
    expect(has(task, "timeout set to 5400000 milliseconds (90 minutes)")).toBe(true);
    expect(5_400_000).toBe(90 * MIN);
    expect(5_400_000).toBeGreaterThan(P3_LIMITS.noDeadlineMs + P3_LIMITS.watchdogGraceMs);
    const scheduled = sectionOf("## The scheduled task");
    expect(has(scheduled, "5400000 milliseconds (90 minutes)")).toBe(true);
    expect(has(scheduled, "two-task split")).toBe(true);
    expect(has(scheduled, "replies with the summary at 04:28")).toBe(true);
    expect(textHas(read("SPEC.md"), /two-task split \(start at 03:15, reply with the summary at 04:28\)/), "SPEC.md holds the text the runbook relies on").toBe(true);
  });

  it("RB16: the context and re-check commands refuse while a run holds the lock, and the runbook's rows quote the lines", async () => {
    const root = tmp();
    const lockFile = path.join(root, "logs", ".lock");
    fs.mkdirSync(path.dirname(lockFile), { recursive: true });
    fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, started: new Date(at(D, "03:10")).toISOString() }));
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const said = (): string => stderr.mock.calls.map((c) => String(c[0])).join("");
    const manual = sectionOf("## Manual runs and dry runs");
    try {
      const deps = { now: () => at(D, "03:40"), root };
      for (const [out, file] of [[undefined, "drafts/context.json"], [`logs/${D}.context.json`, `logs/${D}.context.json`]] as const) {
        stderr.mockClear();
        expect(await contextMain(out === undefined ? ["--date", D] : ["--date", D, "--out", out], deps), String(out)).toBe(1);
        const line = `build-context: a run holds logs/.lock (started 03:10) and ${file} is its input, so nothing was written; use --out for another file.\n`;
        expect(said()).toBe(line);
        expect(fs.existsSync(path.join(root, file))).toBe(false);
        expect(has(manual, line.trim().replace("03:10", "HH:MM").replace(file, "drafts/context.json"))).toBe(true);
      }
      // Any other --out is free: the lock line is not what stops it (the missing inputs do).
      stderr.mockClear();
      await contextMain(["--date", D, "--out", "elsewhere.json"], deps);
      expect(said()).not.toContain("a run holds");
    } finally {
      stderr.mockRestore();
    }
    const row = (start: string): string => {
      const hit = manual.split("\n").filter((l) => l.startsWith(`| ${start}`));
      expect(hit, start).toHaveLength(1);
      return hit[0]!;
    };
    expect(has(row("Re-check"), LOCK_HELD_LINE)).toBe(true);
    expect(has(row("Re-check"), "exits 2")).toBe(true);
    expect(has(row("Link check"), "is refused while a run holds the lock")).toBe(true);
    expect(has(row("Rebuild the agent's context"), "--zh is refused with exit 2")).toBe(true);
    expect(read("scripts", "recheck.ts")).toContain("if (!dryRun && lockHeld(runPaths(root, date).lock, now()))");
  });

  it("RB17: the agent check's skipped row, the OpenAlex key and its helper, and the refusals of a real run read as the code has them", async () => {
    const cli = sectionOf("## The Claude CLI and its token");
    const table = renderTable([{ test: "cli", result: "PASS", evidence: "" }, { test: "read-repo-case", result: "SKIPPED", evidence: CASE_SKIPPED }]);
    expect(table.split("\n").at(-1)).toBe("1 of 1 tests passed. 1 skipped.");
    for (const f of [CASE_SKIPPED, "N of M tests passed. 1 skipped.", "neither a pass nor a failure", "128 plus the signal's number"]) expect(has(cli, f), f).toBe(true);
    expect(read("scripts", "lib", "openalex.ts")).toContain("unveiling-openalex-key");
    for (const f of ["unveiling-openalex-key", "store-token.zsh --openalex", "never by the agent"]) expect(has(cli, f), f).toBe(true);
    expect(read("scripts", "collect.ts")).toContain("readOpenAlexKey()");
    expect(read("scripts", "daily.ts")).toContain("readOpenAlexKey()");
    // A real run refuses UT_FIXTURE_FEEDS outside a test, with the line the runbook quotes; nothing is written.
    const env = (name: string, value: string | undefined): void => {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    };
    const saved = { feeds: process.env.UT_FIXTURE_FEEDS, node: process.env.NODE_ENV, dir: process.env.UT_CONTENT_DIR };
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const manual = sectionOf("## Manual runs and dry runs");
    try {
      env("UT_CONTENT_DIR", undefined);
      env("UT_FIXTURE_FEEDS", "1");
      env("NODE_ENV", "production");
      expect(await dailyMain([], { now: () => at(D, "03:20") })).toBe(2);
      const line = String(err.mock.calls.at(-1)?.[0]);
      expect(line).toBe("UT_FIXTURE_FEEDS needs --dry-run.");
      expect(has(manual, `"${line}"`)).toBe(true);
      // A logs/ that is a file leaves nowhere to write: one line, exit 1, no file (the E_INTERNAL entry quotes it).
      env("UT_FIXTURE_FEEDS", undefined);
      env("NODE_ENV", saved.node);
      const root = tmp();
      fs.writeFileSync(path.join(root, "logs"), "not a folder");
      const cwd = process.cwd();
      process.chdir(root);
      try {
        expect(await dailyMain([], { now: () => at(D, "03:20") })).toBe(1);
      } finally {
        process.chdir(cwd);
      }
      const unusable = String(err.mock.calls.at(-1)?.[0]);
      expect(unusable).toMatch(/^The run cannot write its log: logs\/ is not a usable folder \([A-Z]+\)\. Nothing was run; make logs\/ a folder this user can write to\.$/);
      expect(fs.readdirSync(root)).toEqual(["logs"]);
      expect(has(entry("E_INTERNAL"), `"${unusable.replace(/\([A-Z]+\)/, "(CODE)")}"`)).toBe(true);
    } finally {
      env("UT_FIXTURE_FEEDS", saved.feeds);
      env("NODE_ENV", saved.node);
      env("UT_CONTENT_DIR", saved.dir);
      err.mockRestore();
    }
  });
});

// ── docs/PROVENANCE.md ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

describe("docs/PROVENANCE.md after P3", () => {
  const text = read("docs", "PROVENANCE.md");
  const expand = (p: string): string[] => {
    const m = /^(.*)\{([^{}]*)\}(.*)$/.exec(p);
    return m === null ? [p] : m[2]!.split(",").flatMap((alt) => expand(`${m[1]}${alt}${m[3]}`));
  };
  /** Each table row as its verdict and the paths its first cell names, with the brace groups opened. */
  const rows = text.split("\n").filter((l) => l.startsWith("| ") && !/^\| [^|]* \| Verdict \|/.test(l)).map((l) => {
    const cells = l.split(" | ").map((c) => c.replace(/^\| /, "").replace(/ \|$/, "").trim());
    return { line: l, first: cells[0]!, verdict: cells[1]!, paths: [...cells[0]!.matchAll(/`([^`]+)`/g)].flatMap((m) => expand(m[1]!)) };
  });

  it("PV1: no row is left 'later (P3)' or 'later (P4)'; every verdict is one of the file's own", () => {
    expect(text).not.toMatch(/later \(P[34]\)/);
    const allowed = new Set(["copied", "adapted", "replaced", "dropped", "new", "later (P5)", "later (P6)"]);
    for (const r of rows) expect(allowed.has(r.verdict), `${r.first}: ${r.verdict}`).toBe(true);
    // A file that has no source says "none" and is new or later.
    for (const r of rows.filter((x) => x.first === "none")) expect(["new", "later (P5)", "later (P6)"], r.first).toContain(r.verdict);
  });

  it("PV1: every module of this contract has a row that names it, and none of those rows is a later phase of P3 or before", () => {
    for (const m of MODULES) {
      const rel = relOf(m);
      const hit = rows.filter((r) => r.paths.includes(rel));
      expect(hit.length, rel).toBeGreaterThan(0);
      for (const h of hit) expect(["copied", "adapted", "replaced", "new"], `${rel}: ${h.verdict}`).toContain(h.verdict);
    }
  });

  it("PV1: the Chinese pass's files are P6's rows, and the contract test and the runbook have their own", () => {
    // The pass's script has no Cyber source, so its row says "none" and names the file in its text.
    for (const p of ["scripts/lib/zh-pass.ts", "routine/PROMPT-ZH.md", "routine/REPAIR-ZH.md", "routine/agent-settings-zh.json"]) {
      const hit = rows.filter((r) => r.paths.includes(p) || r.line.includes(`\`${p}\``));
      expect(hit.map((h) => h.verdict), p).toEqual(["later (P6)"]);
      expect(exists(p), p).toBe(false);
    }
    expect(rows.find((r) => r.paths.includes("tests/p3-contract.test.ts"))?.verdict).toBe("adapted");
    expect(rows.find((r) => r.paths.includes("docs/RUNBOOK.md"))?.verdict).toBe("adapted");
    expect(exists("docs", "RUNBOOK.md")).toBe(true);
  });

  it("PV2: no earlier phase's file is left 'later': a row that says later names no file the repo has, and no row says P2, P3 or P4", () => {
    expect(text).not.toMatch(/later \(P[234]\)/);
    // A "later (P5)" row names a file P5's build writes, so it may name a file that exists; a "later (P6)" row may not.
    for (const r of rows.filter((x) => x.verdict.startsWith("later") && !/^later \(P5\)/.test(x.verdict))) {
      for (const p of r.paths.filter((x) => !/[*()]/.test(x))) expect(exists(p), `${r.verdict}: ${p} exists`).toBe(false);
    }
  });

  it("PV2: a module whose header says 'copied' or 'adapted' has a row that says the same, and a copied row names files whose header says copied", () => {
    const headerOf = (rel: string): string => read(rel).split("\n").slice(0, 40).join("\n").replace(/\n\/\/\s*/g, " ");
    const claim = /Cyber's [\w/.{},-]+ at the fork commit(?: 3ced1fb)?,? (copied|adapted)/;
    let checked = 0;
    for (const m of MODULES) {
      const rel = relOf(m);
      const said = claim.exec(headerOf(rel))?.[1];
      if (said === undefined) continue;
      checked += 1;
      expect(rows.filter((r) => r.paths.includes(rel)).map((r) => r.verdict), rel).toContain(said);
    }
    expect(checked).toBeGreaterThan(15);
    for (const r of rows.filter((x) => x.verdict === "copied")) {
      for (const p of r.paths.filter((x) => /^(?:lib|scripts)\/.*\.ts$/.test(x))) expect(claim.exec(headerOf(p))?.[1], `${p} is copied in its header`).toBe("copied");
    }
  });

  it("PV2: the rows P3 changed name what the code has: each identifier is in its file and in its row", () => {
    const named: [string, string[]][] = [
      ["scripts/lib/run.ts", ["killChildren", "liveChildCount"]],
      ["scripts/lib/prune.ts", ["ownDate"]],
      ["scripts/daily.ts", ["installEntryGuards", "metricsKey", "UT_FIXTURE_FEEDS"]],
      ["scripts/agent-check.ts", ["read-repo-case", "SKIPPED"]],
      ["scripts/lib/snapshot.ts", ["fetchRefusal", "localTarget", "loggedUrl"]],
      ["lib/urls.ts", ["localTarget"]],
      ["scripts/lib/validate-loop.ts", ["droppedRepair"]],
    ];
    for (const [file, idents] of named) {
      const rowsOf = rows.filter((r) => r.paths.includes(file));
      expect(rowsOf.length, file).toBe(1);
      for (const id of idents) {
        expect(read(file), `${file} has ${id}`).toContain(id);
        expect(rowsOf[0]!.line, `the row of ${file} names ${id}`).toContain(id);
      }
    }
    // run.ts is no longer "comments only": it has its own row, and lock.ts and log.ts keep the copied one.
    expect(rows.find((r) => r.paths.includes("scripts/lib/run.ts"))?.verdict).toBe("adapted");
    expect(rows.find((r) => r.paths.includes("scripts/lib/lock.ts"))?.verdict).toBe("copied");
  });
});
