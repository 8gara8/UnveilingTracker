// Preflight's step functions (scripts/preflight.ts; SPEC §8.2 "Preflight" and "Clock rules"). Cyber's cases adapted (the arch and Node check, the
// config, the schedule, the clock, the network probe, the git step on the shared harness, the dependency stamp, step 6 and the CLI and
// token check), and a case for every row of §8.2's clock table that preflight decides: hardStop, retryCutoff, zhStartBy, publishUntil,
// endLimit, staleAfter, "Too early" (with the wait from 03:00 to 03:15), "Cyber's run" (a start at 03:16 or 05:29 skipped, one at 05:30
// drafting, `--force` or not, and the skipped record's note read back by the chat edition as its reason) and the watchdog. prepareGit runs
// on the shared harness (a bare remote and a clone, nothing on the network) with the real syncMain, and also with the real
// dropPendingEditions() and pushPending(); the network probe, the CLI check and the keychain take stand-ins. No real keychain is read.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import run from "@/config/run.json";
import { CYBER_RUN, chatInputFor, renderChat } from "@/lib/chat";
import { loadConfig, type LoadedConfig } from "@/lib/config";
import { addDays, at, isSaturday, taipeiTime } from "@/lib/dates";
import { sha256Hex } from "@/lib/json";
import { RunRecord } from "@/lib/schema/status";
import { SITE_NAME, siteUrl } from "@/lib/site";
import { MIN, P3_LIMITS, hhmm } from "@/scripts/lib/clock";
import { GitError, SyncError } from "@/scripts/lib/git";
import { KEYCHAIN_SERVICE, readSecret } from "@/scripts/lib/keychain";
import { acquireLock } from "@/scripts/lib/lock";
import { runPaths } from "@/scripts/lib/paths";
import { NOTES, addNote, closeRecord, newRunRecord, runIdFor, setStage } from "@/scripts/lib/status";
import {
  MIN_NODE_MAJOR, PreflightFail, checkCliAndToken, checkNetwork, checkPlatform, clockRule, depsChanged, githubRepoOf, idempotency,
  loadRunConfig, originMatches, prepareGit, redactRemotes, scheduleFor, takeRunLock, windowWait, type ClockState, type Schedule,
} from "@/scripts/preflight";
import { PublishError } from "@/scripts/publish";
import { checkChat, removeCopies, sample } from "./helpers/chat-world";
import { inRoot, makeHarness, type Harness } from "./helpers/harness";

// Every `git()` of scripts/lib/git.ts is wrapped to record its arguments and the timeout it was given, then runs for real: the 30 s
// of `ls-remote` (SPEC §8.2 step 5) is read from the record.
const gitCalls = vi.hoisted(() => [] as { args: string[]; timeoutMs: number | undefined }[]);
// A test may give one git sub-command (its first argument) a fixed answer in place of the real one, as `git()` returns it (the lines the
// real command printed are not changed or trimmed here): the only way to show how a line git does not print today is read.
const gitStub = vi.hoisted(() => new Map<string, string>());
vi.mock("@/scripts/lib/git", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/scripts/lib/git")>();
  return {
    ...actual,
    git: (cwd: string, opts?: Parameters<typeof actual.git>[1]) => {
      const real = actual.git(cwd, opts);
      const wrapped = ((args: string[], timeoutMs?: number) => {
        gitCalls.push({ args, timeoutMs });
        const stub = gitStub.get(args[0]!);
        return stub === undefined ? real(args, timeoutMs) : Promise.resolve(stub);
      }) as typeof real;
      wrapped.cwd = real.cwd;
      wrapped.deadline = real.deadline;
      return wrapped;
    },
  };
});

const ROOT = path.resolve(__dirname, "..");
const SITE_CONTENT = path.join(ROOT, "fixtures", "site-content");
const config = loadConfig(path.join(ROOT, "config"));
const D = "2026-10-14";
const GIT_MS = 60_000;
const t = (time: string, date = D): number => at(date, time);

/** The PreflightFail a call throws (sync or async), or null. */
async function failOf(fn: () => unknown): Promise<PreflightFail | null> {
  try {
    await fn();
    return null;
  } catch (e) {
    if (e instanceof PreflightFail) return e;
    throw e;
  }
}

const tmp: string[] = [];
let h: Harness | null = null;
afterEach(() => {
  gitStub.clear();
  h?.dispose();
  h = null;
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  removeCopies();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmp.push(dir);
  return dir;
}

describe("steps 1 and 3: the platform and the config", () => {
  it("PF1 checkPlatform: arm64 and Node 22 or newer pass; the arch is checked first", async () => {
    for (const nodeVersion of ["22.0.0", "22.11.0", "v24.1.0", "23.3.1", "26.0.0"]) expect(() => checkPlatform({ arch: "arm64", nodeVersion })).not.toThrow();
    expect(MIN_NODE_MAJOR).toBe(22);
    const arch = await failOf(() => checkPlatform({ arch: "x64", nodeVersion: "22.11.0" }));
    expect(arch?.code).toBe("E_ARCH");
    expect(arch?.name).toBe("PreflightFail");
    expect(arch?.message).toBe("Not native arm64 (x64): put /opt/homebrew/bin first on the PATH (SPEC Appendix C).");
    expect((await failOf(() => checkPlatform({ arch: "x64", nodeVersion: "18.20.0" })))?.code).toBe("E_ARCH");
    for (const nodeVersion of ["20.18.0", "21.7.3", "", "not a version"]) {
      const f = await failOf(() => checkPlatform({ arch: "arm64", nodeVersion }));
      expect(f?.code, nodeVersion).toBe("E_NODE");
      expect(f?.message).toBe(`Node ${nodeVersion} is older than 22: use /opt/homebrew/bin/node (SPEC Appendix C).`);
    }
    // The package's own engines field and this check agree.
    const engines = (JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as { engines: { node: string } }).engines.node;
    expect(engines).toBe(`>=${MIN_NODE_MAJOR}`);
  });

  it("PF1 checkPlatform: white space around the version is ignored", () => {
    expect(() => checkPlatform({ arch: "arm64", nodeVersion: " v22.11.0\n" })).not.toThrow();
    expect(() => checkPlatform({ arch: "arm64", nodeVersion: "\t24.0.0 " })).not.toThrow();
    expect(() => checkPlatform({ arch: "arm64", nodeVersion: " 21.9.0 " })).toThrow(PreflightFail);
  });

  it("PF1 the machine running the tests passes the Node check", () => {
    expect(() => checkPlatform({ arch: "arm64", nodeVersion: process.versions.node })).not.toThrow();
  });

  it("PF1 loadRunConfig: this repo's config loads; a broken file is E_CONFIG naming the first problem and never its text", async () => {
    const loaded = loadRunConfig(ROOT);
    expect(loaded.run.repos.repo).toBe("8gara8/UnveilingTracker");
    expect(loaded.run.schedule.hard_stop).toBe("04:25");
    const dir = tempDir("ut-config-");
    fs.cpSync(path.join(ROOT, "config"), path.join(dir, "config"), { recursive: true });
    expect(loadRunConfig(dir).run.schedule.hard_stop).toBe("04:25");
    // A change of the file between two runs is read: the next call sees the file as it is.
    const edited = { ...JSON.parse(fs.readFileSync(path.join(dir, "config", "run.json"), "utf8")), task_name: "Another name" };
    fs.writeFileSync(path.join(dir, "config", "run.json"), `${JSON.stringify(edited, null, 2)}\n`);
    expect(loadRunConfig(dir).run.task_name).toBe("Another name");
    // Schedule times out of order: a schema problem at the later time.
    edited.schedule = { ...edited.schedule, hard_stop: "03:00" };
    fs.writeFileSync(path.join(dir, "config", "run.json"), `${JSON.stringify(edited, null, 2)}\n`);
    const order = await failOf(() => loadRunConfig(dir));
    expect(order?.code).toBe("E_CONFIG");
    expect(order?.message).toMatch(/^config\/ fails its checks: \d+ problems?, first CONFIG_SCHEMA at config\/run\.json: schedule\./);
    fs.writeFileSync(path.join(dir, "config", "run.json"), "{ not json SECRET-LOOKING TEXT");
    const f = await failOf(() => loadRunConfig(dir));
    expect(f?.code).toBe("E_CONFIG");
    expect(f?.message).toBe("config/ fails its checks: 1 problem, first CONFIG_FILE at config/run.json.");
    expect(f?.message).not.toContain("SECRET");
    fs.rmSync(path.join(dir, "config", "hype-words.json"));
    expect((await failOf(() => loadRunConfig(dir)))?.message).toBe("config/ fails its checks: 2 problems, first CONFIG_FILE at config/hype-words.json.");
    // A folder with no config at all fails every file.
    const empty = tempDir("ut-noconfig-");
    expect((await failOf(() => loadRunConfig(empty)))?.message).toMatch(/^config\/ fails its checks: \d+ problems, first CONFIG_FILE at config\/run\.json\.$/);
  });

  it("PF1 loadRunConfig: an error that is not a ConfigError is E_CONFIG with its class name only", async () => {
    const f = await failOf(() => loadRunConfig(undefined as unknown as string));
    expect(f?.code).toBe("E_CONFIG");
    expect(f?.message).toBe("config/ could not be read (TypeError).");
  });
});

describe("step 3: scheduleFor, every limit of the clock table", () => {
  const s = (start: string, o: { noDeadline?: boolean; dryRun?: boolean; config?: LoadedConfig; date?: string } = {}): Schedule =>
    scheduleFor({ date: o.date ?? D, start: at(o.date ?? D, start), config: o.config ?? config, noDeadline: o.noDeadline ?? false, dryRun: o.dryRun ?? false });

  it("PF2 a normal morning: hardStop 04:25, retryCutoff 03:50, issueStartBy 04:00, zhStartBy 04:05, publishUntil 11:00, staleAfter 08:00, the watchdog at 04:27, windowEnd 03:15", () => {
    expect(s("03:16")).toEqual({
      hardStop: t("04:25"), retryCutoff: t("03:50"), issueStartBy: t("04:00"), zhStartBy: t("04:05"), publishUntil: t("11:00"), staleAfter: t("08:00"),
      endLimit: t("04:25"), watchdogAt: t("04:27"), windowEnd: t("03:15"),
    });
    // The same on any start before the hard stop: the limits come from the date, never from the start.
    for (const start of ["03:00", "03:15", "04:00", "04:25"]) expect(s(start), start).toEqual(s("03:16"));
  });

  it("PF2 every limit is read from config/run.json, none is a constant", () => {
    const base = JSON.parse(JSON.stringify(run)) as typeof run;
    const other = loadConfig(undefined, {
      overrides: {
        run: {
          ...base,
          schedule: { ...base.schedule, start: "03:10", retry_cutoff: "03:40", issue_start_by: "03:50", zh_start_by: "04:00", hard_stop: "04:20", stale_after: "07:30", publish_until: "10:30" },
          pack: { ...base.pack, window_end: "03:20" },
        },
      },
    });
    expect(s("03:16", { config: other })).toEqual({
      hardStop: t("04:20"), retryCutoff: t("03:40"), issueStartBy: t("03:50"), zhStartBy: t("04:00"), publishUntil: t("10:30"), staleAfter: t("07:30"),
      endLimit: t("04:20"), watchdogAt: t("04:22"), windowEnd: t("03:20"),
    });
    // --no-deadline caps at the configured publish_until too.
    expect(s("10:00", { config: other, noDeadline: true })).toMatchObject({ hardStop: t("10:30"), retryCutoff: t("09:55"), issueStartBy: t("10:05"), zhStartBy: t("10:10") });
  });

  it("PF2 --no-deadline: hardStop = start + 75 min, retryCutoff = hardStop − 35 min, issueStartBy = hardStop − 25 min, zhStartBy = hardStop − 20 min, the watchdog 2 min after", () => {
    expect(s("05:30", { noDeadline: true })).toEqual({
      hardStop: t("06:45"), retryCutoff: t("06:10"), issueStartBy: t("06:20"), zhStartBy: t("06:25"), publishUntil: t("11:00"), staleAfter: t("08:00"),
      endLimit: t("06:45"), watchdogAt: t("06:47"), windowEnd: t("03:15"),
    });
    expect(P3_LIMITS.noDeadlineMs).toBe(75 * MIN);
    expect(P3_LIMITS.noDeadlineRetryGapMs).toBe(35 * MIN);
    expect(P3_LIMITS.noDeadlineIssueGapMs).toBe(25 * MIN);
    expect(P3_LIMITS.noDeadlineZhGapMs).toBe(20 * MIN);
    // 09:45 is the latest start that gets its full 75 minutes (SPEC §9.3: "by 09:45"); 09:46 is capped at 11:00 all the same.
    expect(s("09:45", { noDeadline: true })).toMatchObject({ hardStop: t("11:00"), retryCutoff: t("10:25"), issueStartBy: t("10:35"), zhStartBy: t("10:40"), watchdogAt: t("11:02") });
    expect(s("09:46", { noDeadline: true })).toMatchObject({ hardStop: t("11:00"), retryCutoff: t("10:25"), issueStartBy: t("10:35"), zhStartBy: t("10:40") });
    expect(s("09:44", { noDeadline: true })).toMatchObject({ hardStop: t("10:59"), issueStartBy: t("10:34") });
  });

  it("PF2 issueStartBy sits between the retry cutoff and the Chinese pass's start, 25 minutes before the hard stop under --no-deadline, and reads config's issue_start_by otherwise", () => {
    expect(run.schedule.issue_start_by).toBe("04:00");
    for (const start of ["03:16", "05:30", "08:00", "09:45"]) {
      for (const noDeadline of [false, true]) {
        const sch = s(start, { noDeadline });
        expect(sch.retryCutoff, `${start} ${noDeadline}`).toBeLessThan(sch.issueStartBy);
        expect(sch.issueStartBy, `${start} ${noDeadline}`).toBeLessThan(sch.zhStartBy);
        expect(sch.zhStartBy, `${start} ${noDeadline}`).toBeLessThan(sch.hardStop);
      }
    }
    expect(s("03:16").hardStop - s("03:16").issueStartBy).toBe(25 * MIN);
    for (const start of ["05:30", "09:45", "10:30"]) {
      const sch = s(start, { noDeadline: true });
      expect(sch.hardStop - sch.issueStartBy, start).toBe(P3_LIMITS.noDeadlineIssueGapMs);
    }
  });

  it("PF2 --no-deadline at 10:30: capped at 11:00 unless a dry run, which has no publish limit", () => {
    expect(s("10:30", { noDeadline: true })).toMatchObject({ hardStop: t("11:00"), retryCutoff: t("10:25"), issueStartBy: t("10:35"), zhStartBy: t("10:40"), endLimit: t("11:00"), watchdogAt: t("11:02") });
    expect(s("10:30", { noDeadline: true, dryRun: true })).toEqual({
      hardStop: t("11:45"), retryCutoff: t("11:10"), issueStartBy: t("11:20"), zhStartBy: t("11:25"), publishUntil: Number.POSITIVE_INFINITY, staleAfter: t("08:00"),
      endLimit: t("11:45"), watchdogAt: t("11:47"), windowEnd: t("03:15"),
    });
  });

  it("PF2 a dry run has no publish limit; its hard stop, end limit and watchdog are a morning's", () => {
    expect(s("03:16", { dryRun: true })).toEqual({ ...s("03:16"), publishUntil: Number.POSITIVE_INFINITY });
  });

  it("PF2 a start after the hard stop is bounded by 11:00 and its watchdog is 11:02; after 11:00 the watchdog is 10 min after the start", () => {
    // SPEC §8.2 test: a start at 04:40 publishes the data-only edition after its re-check, with its watchdog at 11:02.
    expect(s("04:40")).toMatchObject({ hardStop: t("04:25"), endLimit: t("11:00"), watchdogAt: t("11:02"), publishUntil: t("11:00") });
    expect(s("11:05")).toMatchObject({ hardStop: t("04:25"), endLimit: t("11:00"), watchdogAt: t("11:15") });
    expect(s("11:05", { noDeadline: true })).toMatchObject({ hardStop: t("11:00"), retryCutoff: t("10:25"), issueStartBy: t("10:35"), zhStartBy: t("10:40"), endLimit: t("11:00"), watchdogAt: t("11:15") });
    // A dry run after the hard stop without --no-deadline keeps the hard stop as its end limit and a watchdog that has not passed.
    expect(s("04:40", { dryRun: true })).toMatchObject({ hardStop: t("04:25"), endLimit: t("04:25"), watchdogAt: t("04:40") + 77 * MIN });
    expect(s("11:05", { dryRun: true })).toMatchObject({ endLimit: t("04:25"), watchdogAt: t("11:05") + 77 * MIN });
    // --no-deadline dry run: the hard stop is 75 minutes on, so the start is never after it.
    expect(s("05:30", { noDeadline: true, dryRun: true })).toMatchObject({ hardStop: t("06:45"), endLimit: t("06:45"), watchdogAt: t("06:47") });
  });

  it("PF2 the boundaries: a start at the hard stop is not after it; one millisecond later is; likewise at 11:00", () => {
    const at425 = scheduleFor({ date: D, start: t("04:25"), config, noDeadline: false, dryRun: false });
    expect(at425).toMatchObject({ endLimit: t("04:25"), watchdogAt: t("04:27") });
    const after = scheduleFor({ date: D, start: t("04:25") + 1, config, noDeadline: false, dryRun: false });
    expect(after).toMatchObject({ endLimit: t("11:00"), watchdogAt: t("11:02") });
    const at11 = scheduleFor({ date: D, start: t("11:00"), config, noDeadline: false, dryRun: false });
    expect(at11).toMatchObject({ endLimit: t("11:00"), watchdogAt: t("11:02") });
    const past11 = scheduleFor({ date: D, start: t("11:00") + 1, config, noDeadline: false, dryRun: false });
    expect(past11).toMatchObject({ endLimit: t("11:00"), watchdogAt: t("11:00") + 1 + 10 * MIN });
    // A dry run started at the hard stop has the morning's watchdog; one millisecond later the 77 minutes.
    expect(scheduleFor({ date: D, start: t("04:25"), config, noDeadline: false, dryRun: true }).watchdogAt).toBe(t("04:27"));
    expect(scheduleFor({ date: D, start: t("04:25") + 1, config, noDeadline: false, dryRun: true }).watchdogAt).toBe(t("04:25") + 1 + 77 * MIN);
  });

  it("PF2 the limits belong to the edition date, not to the day the process runs", () => {
    const later = "2026-11-10";
    expect(s("14:00", { date: later, dryRun: true, noDeadline: true })).toMatchObject({
      hardStop: at(later, "14:00") + 75 * MIN, staleAfter: at(later, "08:00"), windowEnd: at(later, "03:15"),
    });
  });
});

describe("step 3: clockRule, the clock states", () => {
  const rule = (now: number, o: { dryRun?: boolean; noDeadline?: boolean; date?: string } = {}): ClockState => {
    const date = o.date ?? D;
    const dryRun = o.dryRun ?? false;
    const noDeadline = o.noDeadline ?? false;
    return clockRule({ date, now, dryRun, noDeadline, schedule: scheduleFor({ date, start: now, config, noDeadline, dryRun }) });
  };

  it("PF3 E_CLOCK: a run started before 08:00 Taipei on D − 1 is refused, a dry run too, and before any skip", async () => {
    const boundary = at("2026-10-13", "08:00");
    expect(boundary).toBe(Date.parse("2026-10-13T00:00:00Z"));
    for (const dryRun of [true, false]) {
      const early = await failOf(() => rule(boundary - 1, { dryRun }));
      expect(early?.code).toBe("E_CLOCK");
      expect(early?.message).toBe("The cutoff day for 2026-10-14 is not complete before 08:00 Taipei on 2026-10-13.");
    }
    expect(rule(boundary, { dryRun: true })).toBe("normal");
    expect(rule(boundary)).toBe("too_early");
    // A date a week ahead names its own day before.
    const ahead = await failOf(() => rule(at("2026-10-13", "12:00"), { date: "2026-10-21", dryRun: true }));
    expect(ahead?.message).toBe("The cutoff day for 2026-10-21 is not complete before 08:00 Taipei on 2026-10-20.");
  });

  it("PF3 Too early: before 03:00 a run skips, --no-deadline or not; from 03:00 it is normal and waits; a dry run is never too early", () => {
    expect(P3_LIMITS.windowWaitMs).toBe(15 * MIN);
    for (const noDeadline of [false, true]) {
      expect(rule(t("00:05"), { noDeadline }), `00:05 ${noDeadline}`).toBe("too_early");
      expect(rule(t("03:00") - 1, { noDeadline }), `02:59:59.999 ${noDeadline}`).toBe("too_early");
      expect(rule(t("03:00"), { noDeadline }), `03:00 ${noDeadline}`).toBe("normal");
      expect(rule(t("03:14"), { noDeadline }), `03:14 ${noDeadline}`).toBe("normal");
    }
    expect(rule(t("00:05"), { dryRun: true })).toBe("normal");
    expect(rule(t("02:59"), { dryRun: true, noDeadline: true })).toBe("normal");
  });

  it("PF3 after the hard stop: 04:25 itself is normal, a millisecond later is after_hard_stop, 10:59:59.999 is still after_hard_stop, and --no-deadline has none", () => {
    expect(rule(t("04:25"))).toBe("normal");
    expect(rule(t("04:25") + 1)).toBe("after_hard_stop");
    expect(rule(t("04:40"))).toBe("after_hard_stop");
    expect(rule(t("11:00") - 1)).toBe("after_hard_stop");
    expect(rule(t("04:40"), { dryRun: true })).toBe("normal");
    expect(rule(t("08:30"), { noDeadline: true })).toBe("normal");
  });

  it("PF3 Too late: from 11:00:00.000 itself a run skips (publish.ts refuses an edition from that instant, S1-07), --no-deadline or not; a dry run is normal at any hour", () => {
    // The boundary instant: one millisecond before is not too late, the instant itself is, as the publish step's `now >= until`.
    expect(rule(t("11:00") - 1)).toBe("after_hard_stop");
    expect(rule(t("11:00") - 1, { noDeadline: true })).toBe("normal");
    expect(rule(t("11:00"))).toBe("too_late");
    expect(rule(t("11:00"), { noDeadline: true })).toBe("too_late");
    expect(rule(t("11:00"), { dryRun: true })).toBe("normal");
    expect(rule(t("11:00") + 1)).toBe("too_late");
    expect(rule(t("11:05"), { noDeadline: true })).toBe("too_late");
    expect(rule(t("23:00"))).toBe("too_late");
    expect(rule(t("11:05"), { dryRun: true })).toBe("normal");
    expect(rule(at("2026-11-10", "14:00"), { dryRun: true, noDeadline: true })).toBe("normal");
  });

  it("PF3 Cyber's run: a --no-deadline start after 03:15 and before 05:30 is cyber_run; 03:15 and 05:30 are not", () => {
    // The names of Cyber's run are Appendix C's.
    expect(CYBER_RUN).toEqual({ start: "04:30", end: "05:30" });
    expect(rule(t("03:16"), { noDeadline: true })).toBe("cyber_run");
    expect(rule(t("04:00"), { noDeadline: true })).toBe("cyber_run");
    expect(rule(t("04:30"), { noDeadline: true })).toBe("cyber_run");
    expect(rule(t("05:29"), { noDeadline: true })).toBe("cyber_run");
    expect(rule(t("05:30") - 1, { noDeadline: true })).toBe("cyber_run");
    // 05:30 drafts: Cyber's run is over.
    expect(rule(t("05:30"), { noDeadline: true })).toBe("normal");
    expect(rule(t("05:31"), { noDeadline: true })).toBe("normal");
    // 03:15 gives a hard stop of exactly 04:30, which is not after Cyber's start; a millisecond later it is.
    expect(rule(t("03:15"), { noDeadline: true })).toBe("normal");
    expect(rule(t("03:15") + 1, { noDeadline: true })).toBe("cyber_run");
    expect(rule(t("03:00"), { noDeadline: true })).toBe("normal");
    expect(rule(t("03:14"), { noDeadline: true })).toBe("normal");
    // Only --no-deadline runs can meet it: a morning's clock ends at 04:25, and a dry run touches nothing of Cyber's.
    expect(rule(t("03:16"))).toBe("normal");
    expect(rule(t("04:00"))).toBe("normal");
    expect(rule(t("04:40"))).toBe("after_hard_stop");
    expect(rule(t("04:00"), { noDeadline: true, dryRun: true })).toBe("normal");
  });

  it("PF3 a morning run (no --no-deadline) is never Cyber's run, even with a hard stop after 04:30: only a --no-deadline start is", () => {
    const later = { ...scheduleFor({ date: D, start: t("04:00"), config, noDeadline: false, dryRun: false }), hardStop: t("05:00") };
    expect(clockRule({ date: D, now: t("04:00"), dryRun: false, noDeadline: false, schedule: later })).toBe("normal");
    expect(clockRule({ date: D, now: t("04:00"), dryRun: false, noDeadline: true, schedule: later })).toBe("cyber_run");
    // After that later hard stop the morning run has no editorial pass, as with any other.
    expect(clockRule({ date: D, now: t("05:01"), dryRun: false, noDeadline: false, schedule: later })).toBe("after_hard_stop");
  });

  it("PF3 Cyber's run is read from the date: another day's start times give the same states", () => {
    expect(rule(at("2026-11-10", "04:00"), { date: "2026-11-10", noDeadline: true })).toBe("cyber_run");
    expect(rule(at("2026-11-10", "05:30"), { date: "2026-11-10", noDeadline: true })).toBe("normal");
  });

  it("PF3 every minute of the day, in each of the four modes, gives the state of §8.2's table (written here in minutes)", () => {
    const oracle = (minute: number, dryRun: boolean, noDeadline: boolean): ClockState => {
      if (dryRun) return "normal";
      if (minute < 3 * 60) return "too_early";
      if (minute >= 11 * 60) return "too_late"; // 11:00:00.000 itself: the publish step refuses from that instant
      if (noDeadline && minute > 3 * 60 + 15 && minute < 5 * 60 + 30) return "cyber_run";
      if (!noDeadline && minute > 4 * 60 + 25) return "after_hard_stop";
      return "normal";
    };
    const seen = new Set<ClockState>();
    for (const dryRun of [false, true]) {
      for (const noDeadline of [false, true]) {
        for (let minute = 0; minute < 24 * 60; minute += 1) {
          const time = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
          const got = rule(t(time), { dryRun, noDeadline });
          if (got !== oracle(minute, dryRun, noDeadline)) throw new Error(`${time} dryRun=${dryRun} noDeadline=${noDeadline}: ${got}, expected ${oracle(minute, dryRun, noDeadline)}`);
          seen.add(got);
        }
      }
    }
    expect([...seen].sort()).toEqual(["after_hard_stop", "cyber_run", "normal", "too_early", "too_late"]);
  });
});

describe("step 3: the wait for the news window", () => {
  const sch = scheduleFor({ date: D, start: t("03:05"), config, noDeadline: false, dryRun: false });

  it("PF3 a normal start from 03:00 to 03:15 waits for 03:15; from 03:15 it does not", () => {
    expect(sch.windowEnd).toBe(t("03:15"));
    expect(windowWait({ now: t("03:00"), schedule: sch, clock: "normal", dryRun: false })).toBe(15 * MIN);
    expect(windowWait({ now: t("03:14"), schedule: sch, clock: "normal", dryRun: false })).toBe(MIN);
    expect(windowWait({ now: t("03:14:30".slice(0, 5)) + 30_000, schedule: sch, clock: "normal", dryRun: false })).toBe(30_000);
    expect(windowWait({ now: t("03:15"), schedule: sch, clock: "normal", dryRun: false })).toBe(0);
    expect(windowWait({ now: t("03:15") + 1, schedule: sch, clock: "normal", dryRun: false })).toBe(0);
    expect(windowWait({ now: t("04:00"), schedule: sch, clock: "normal", dryRun: false })).toBe(0);
  });

  it("PF3 a dry run never waits, and a skip or a late start has nothing to wait for", () => {
    expect(windowWait({ now: t("03:05"), schedule: sch, clock: "normal", dryRun: true })).toBe(0);
    for (const clock of ["too_early", "too_late", "after_hard_stop", "cyber_run"] as const) {
      expect(windowWait({ now: t("03:05"), schedule: sch, clock, dryRun: false }), clock).toBe(0);
    }
  });

  it("PF3 the wait follows the configured window end", () => {
    expect(windowWait({ now: t("03:05"), schedule: { windowEnd: t("03:30") }, clock: "normal", dryRun: false })).toBe(25 * MIN);
  });

  it("PF3 a start at 03:00 or later, which clockRule calls normal, waits until the window ends and then meets no skip", () => {
    for (const start of ["03:00", "03:07", "03:14"]) {
      const schedule = scheduleFor({ date: D, start: t(start), config, noDeadline: false, dryRun: false });
      const clock = clockRule({ date: D, now: t(start), dryRun: false, noDeadline: false, schedule });
      expect(clock, start).toBe("normal");
      expect(t(start) + windowWait({ now: t(start), schedule, clock, dryRun: false }), start).toBe(t("03:15"));
    }
  });
});

describe("step 2: takeRunLock", () => {
  const files = () => {
    const dir = tempDir("ut-lock-");
    return { lockFile: path.join(dir, "logs", ".lock"), summaryFile: path.join(dir, "logs", `${D}.summary.md`), dir };
  };
  const deadPid = Number(execFileSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }));

  it("PF2 no lock: taken, no note; the lock holds this process and the time", () => {
    const f = files();
    const got = takeRunLock({ ...f, date: D, now: t("03:15") });
    expect(got).toEqual({ acquired: true, staleNote: null });
    expect(JSON.parse(fs.readFileSync(f.lockFile, "utf8"))).toEqual({ pid: process.pid, started: "2026-10-13T19:15:00.000Z" });
    expect(fs.existsSync(f.summaryFile)).toBe(false);
  });

  it("PF2 a lock held by a live run younger than 2 h: the held line, written to the summary file only when none exists, nothing replaced", () => {
    const f = files();
    expect(acquireLock(f.lockFile, t("03:20")).acquired).toBe(true);
    const before = fs.readFileSync(f.lockFile, "utf8");
    const got = takeRunLock({ ...f, date: D, now: t("03:40") });
    expect(got).toEqual({ acquired: false, line: `${SITE_NAME} ${D}: another run is in progress (started 03:20); nothing done.` });
    expect(got.acquired === false && got.line).toBe("Unveiling Tracker 2026-10-14: another run is in progress (started 03:20); nothing done.");
    expect(fs.readFileSync(f.summaryFile, "utf8")).toBe("Unveiling Tracker 2026-10-14: another run is in progress (started 03:20); nothing done.\n");
    expect(fs.readFileSync(f.lockFile, "utf8")).toBe(before);
    // An earlier run's summary stays: the held line never replaces a real one.
    fs.writeFileSync(f.summaryFile, "**Unveiling Tracker 2026-10-14 · published.**\n");
    expect(takeRunLock({ ...f, date: D, now: t("03:41") }).acquired).toBe(false);
    expect(fs.readFileSync(f.summaryFile, "utf8")).toBe("**Unveiling Tracker 2026-10-14 · published.**\n");
  });

  it("PF2 the held line is created only if the summary is absent, in one step: a summary the holder writes meanwhile is never overwritten, and any other write error is raised", () => {
    const f = files();
    expect(acquireLock(f.lockFile, t("03:20")).acquired).toBe(true);
    const real = fs.writeFileSync;
    const holderWritesFirst = vi.spyOn(fs, "writeFileSync").mockImplementation(((file: fs.PathOrFileDescriptor, data: string | NodeJS.ArrayBufferView, opts?: fs.WriteFileOptions) => {
      if (String(file) === f.summaryFile && !fs.existsSync(f.summaryFile)) real(f.summaryFile, "**Unveiling Tracker 2026-10-14 · published.**\n");
      return real(file, data, opts);
    }) as typeof fs.writeFileSync);
    const held = takeRunLock({ ...f, date: D, now: t("03:40") });
    expect(held.acquired).toBe(false);
    expect(fs.readFileSync(f.summaryFile, "utf8")).toBe("**Unveiling Tracker 2026-10-14 · published.**\n");
    holderWritesFirst.mockRestore();
    // A failure that is not "it exists" is not swallowed.
    fs.rmSync(f.summaryFile);
    vi.spyOn(fs, "writeFileSync").mockImplementation(((file: fs.PathOrFileDescriptor, data: string | NodeJS.ArrayBufferView, opts?: fs.WriteFileOptions) => {
      if (String(file) === f.summaryFile) throw Object.assign(new Error("no space"), { code: "ENOSPC" });
      return real(file, data, opts);
    }) as typeof fs.writeFileSync);
    expect(() => takeRunLock({ ...f, date: D, now: t("03:41") })).toThrow("no space");
  });

  it("PF2 the summary file's folder is made when it is not there", () => {
    const f = files();
    const summaryFile = path.join(f.dir, "other", "deeper", `${D}.summary.md`);
    expect(acquireLock(f.lockFile, t("03:20")).acquired).toBe(true);
    const got = takeRunLock({ lockFile: f.lockFile, summaryFile, date: D, now: t("03:40") });
    expect(got.acquired).toBe(false);
    expect(fs.readFileSync(summaryFile, "utf8")).toBe("Unveiling Tracker 2026-10-14: another run is in progress (started 03:20); nothing done.\n");
  });

  it("PF2 a stale lock (its process gone, or older than 2 h) is replaced, with the Taipei time of the old lock in the note", () => {
    const f = files();
    fs.mkdirSync(path.dirname(f.lockFile), { recursive: true });
    fs.writeFileSync(f.lockFile, JSON.stringify({ pid: deadPid, started: "2026-10-13T18:31:00.000Z" }));
    const gone = takeRunLock({ ...f, date: D, now: t("03:15") });
    expect(gone).toEqual({ acquired: true, staleNote: "Replaced a stale lock from 02:31." });
    expect(gone.acquired && gone.staleNote).toBe(NOTES.staleLock("02:31"));
    expect(JSON.parse(fs.readFileSync(f.lockFile, "utf8")).pid).toBe(process.pid);

    const old = files();
    fs.mkdirSync(path.dirname(old.lockFile), { recursive: true });
    fs.writeFileSync(old.lockFile, JSON.stringify({ pid: process.pid, started: "2026-10-13T15:50:00.000Z" }));   // 23:50 the day before: over 2 h old
    expect(takeRunLock({ ...old, date: D, now: t("03:15") })).toEqual({ acquired: true, staleNote: "Replaced a stale lock from 23:50." });
  });

  it("PF2 a lock that cannot be read is replaced, noted 'an unknown time'", () => {
    const f = files();
    fs.mkdirSync(path.dirname(f.lockFile), { recursive: true });
    fs.writeFileSync(f.lockFile, "not json");
    expect(takeRunLock({ ...f, date: D, now: t("03:15") })).toEqual({ acquired: true, staleNote: "Replaced a stale lock from an unknown time." });
  });
});

describe("step 4: the network probe", () => {
  it("PF4 checkNetwork: HEAD https://github.com; 200 and 404 pass, 503, an error and a timeout are E_NET", async () => {
    const seen: { url: string; method: string | undefined; redirect: RequestRedirect | undefined }[] = [];
    const answer = (status: number) => (async (u: RequestInfo | URL, init?: RequestInit) => {
      seen.push({ url: String(u), method: init?.method, redirect: init?.redirect });
      return new Response(null, { status });
    }) as typeof fetch;
    await expect(checkNetwork(answer(200))).resolves.toBeUndefined();
    await expect(checkNetwork(answer(404))).resolves.toBeUndefined();
    await expect(checkNetwork(answer(499))).resolves.toBeUndefined();
    expect(seen.every((r) => r.url === "https://github.com" && r.method === "HEAD" && r.redirect === "manual")).toBe(true);
    for (const status of [500, 503]) {
      const f = await failOf(() => checkNetwork(answer(status)));
      expect(f?.code).toBe("E_NET");
      expect(f?.message).toBe(`github.com answered HTTP ${status}.`);
    }
    const thrown = await failOf(() => checkNetwork((async () => { throw new TypeError("fetch failed"); }) as typeof fetch));
    expect(thrown?.message).toBe("github.com did not answer (the request failed).");
    // A fetch that never answers and ignores its signal is cut at the timeout.
    const t0 = Date.now();
    const slow = await failOf(() => checkNetwork((() => new Promise<Response>(() => {})) as typeof fetch, 50));
    expect(slow?.code).toBe("E_NET");
    expect(slow?.message).toBe("github.com did not answer (no answer within 0 s).");
    expect(Date.now() - t0).toBeLessThan(5_000);
    // The default is 10 s.
    expect(P3_LIMITS.netProbeMs).toBe(10_000);
    vi.useFakeTimers();
    let signal: AbortSignal | null = null;
    let settled = false;
    const p = checkNetwork(((_: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal ?? null;
      return new Promise<Response>(() => {});
    }) as typeof fetch).catch((e: unknown) => { settled = true; return e; });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    expect(signal!.aborted).toBe(true);
    expect(((await p) as PreflightFail).code).toBe("E_NET");
    expect(((await p) as PreflightFail).message).toBe("github.com did not answer (no answer within 10 s).");
    vi.useRealTimers();
    // No timer is left behind, whether the fetch answered or failed.
    vi.useFakeTimers();
    await checkNetwork((async () => new Response(null, { status: 200 })) as typeof fetch);
    expect(vi.getTimerCount()).toBe(0);
    await failOf(() => checkNetwork((async () => { throw new TypeError("fetch failed"); }) as typeof fetch));
    expect(vi.getTimerCount()).toBe(0);
    await failOf(() => checkNetwork((async () => new Response(null, { status: 503 })) as typeof fetch));
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
    // The harness router answers the probe.
    h = makeHarness();
    await expect(checkNetwork(h.deps.fetchImpl)).resolves.toBeUndefined();
  });
});

describe("step 5: prepareGit on the harness", () => {
  const noop = () => ({
    dropPendingEditions: vi.fn(async () => ({ dropped: 0 })),
    pushPending: vi.fn(async () => ({ pushed: 0 })),
  });

  function setup(): { h: Harness; cfg: LoadedConfig; lines: string[]; base: (o?: { dryRun?: boolean; reexec?: boolean; repo?: string | undefined }) => Parameters<typeof prepareGit>[0] } {
    h = makeHarness();
    const harness = h;
    const cfg = loadRunConfig(harness.root);
    const lines: string[] = [];
    return {
      h: harness, cfg, lines,
      base: (o = {}) => ({
        root: harness.root, repo: "repo" in o ? o.repo : harness.remote, config: cfg, dryRun: o.dryRun ?? false, now: harness.clock,
        reexec: o.reexec ?? false, log: (l: string) => lines.push(l),
      }),
    };
  }
  const write = (h: Harness, rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(h.root, rel)), { recursive: true });
    fs.writeFileSync(path.join(h.root, rel), text);
  };
  const read = (h: Harness, rel: string) => fs.readFileSync(path.join(h.root, rel), "utf8");

  it("PF5 a clean main with nothing to sync: no notes, codeCommit HEAD, the fakes called in order", async () => {
    const { h, base, cfg } = setup();
    const order: string[] = [];
    const fns = {
      dropPendingEditions: vi.fn(async () => { order.push("drop"); return { dropped: 0 }; }),
      pushPending: vi.fn(async () => { order.push("push"); return { pushed: 3 }; }),
      syncMain: vi.fn(async (...a: Parameters<typeof import("@/scripts/lib/git").syncMain>) => {
        order.push("sync");
        return (await import("@/scripts/lib/git")).syncMain(...a);
      }),
    };
    const gp = await prepareGit(base(), fns);
    expect(gp).toEqual({ codeCommit: h.git("rev-parse", "HEAD"), restartSha7: null, notes: [], dropped: 0, pushed: 3 });
    expect(order).toEqual(["drop", "sync", "push"]);
    const [, opts] = fns.dropPendingEditions.mock.calls[0] as unknown as [unknown, Record<string, unknown>];
    expect(opts).toMatchObject({ root: h.root, config: cfg, repo: h.remote });
    expect(opts.now).toBe(h.clock);
    expect(typeof opts.log).toBe("function");
    // The push retries' wait is the caller's sleep, handed to pushPending.
    const sleep = async () => {};
    await prepareGit({ ...base(), sleep }, fns);
    expect((fns.pushPending.mock.calls.at(-1) as unknown as [unknown, { sleep: unknown }])[1].sleep).toBe(sleep);
  }, GIT_MS);

  it("PF5 content/ restored and noted: a changed, an untracked and a staged file", async () => {
    const { h, base, lines } = setup();
    const pace = read(h, "content/state/pace-weekly.json");
    write(h, "content/state/pace-weekly.json", "{}\n");
    write(h, "content/briefs/2026-10-14.json", "{}\n");
    write(h, "content/status/2026-10-14.json", "{}\n");
    h.git("add", "content/status/2026-10-14.json");
    const gp = await prepareGit(base(), noop());
    expect(gp.notes).toEqual([NOTES.restored]);
    expect(lines).toContain("Restored content/ left by an earlier run.");
    expect(read(h, "content/state/pace-weekly.json")).toBe(pace);
    expect(fs.existsSync(path.join(h.root, "content/briefs/2026-10-14.json"))).toBe(false);
    expect(fs.existsSync(path.join(h.root, "content/status/2026-10-14.json"))).toBe(false);
    expect(h.git("status", "--porcelain")).toBe("");
    // Ignored files outside content/ (logs/, node_modules/) do not count and stay.
    write(h, "logs/2026-10-14.daily.log", "x\n");
    expect((await prepareGit(base(), noop())).notes).toEqual([]);
    expect(fs.existsSync(path.join(h.root, "logs/2026-10-14.daily.log"))).toBe(true);
  }, GIT_MS);

  it("PF5 a dirty path outside content/ is E_GIT, and nothing is synced", async () => {
    const { h, base } = setup();
    write(h, "scripts/x.ts", "export {};\n");
    const fns = noop();
    const f = await failOf(() => prepareGit(base(), fns));
    expect(f?.code).toBe("E_GIT");
    expect(f?.message).toBe("The working tree has changes outside content/: scripts/x.ts.");
    expect(fns.dropPendingEditions).not.toHaveBeenCalled();
    fs.rmSync(path.join(h.root, "scripts/x.ts"));
    write(h, "config/run.json", `${read(h, "config/run.json")}\n`);
    expect((await failOf(() => prepareGit(base(), noop())))?.code).toBe("E_GIT");
    // More than three dirty paths are listed three at a time.
    h.git("checkout", "--", "config/run.json");
    for (const name of ["a", "b", "c", "d"]) write(h, `scripts/${name}.txt`, "x\n");
    expect((await failOf(() => prepareGit(base(), noop())))?.message).toBe("The working tree has changes outside content/: scripts/a.txt, scripts/b.txt, scripts/c.txt, ....");
  }, GIT_MS);

  it("PF5 off main with a clean tree: main is checked out; a branch holding other code asks for a restart", async () => {
    const { h, base, lines } = setup();
    const main = h.git("rev-parse", "HEAD");
    h.git("checkout", "-q", "-b", "feature");
    const gp = await prepareGit(base(), noop());
    expect(h.git("rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    expect(gp).toMatchObject({ codeCommit: main, restartSha7: null, notes: [] });
    expect(lines).toContain("Checked out main.");

    h.git("checkout", "-q", "feature");
    write(h, "scripts/feature.txt", "x\n");
    h.git("add", "-A");
    h.git("commit", "-q", "-m", "code: feature");
    const again = await prepareGit(base(), noop());
    expect(h.git("rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    expect(again).toMatchObject({ codeCommit: main, restartSha7: h.git("rev-parse", "--short=7", "HEAD") });
  }, GIT_MS);

  it("PF5 a sync bringing scripts/x gives restartSha7; one touching only content/ does not", async () => {
    const { h, base } = setup();
    const sha = h.commitOnRemote({ "scripts/x.txt": "x\n" }, "code: test");
    const gp = await prepareGit(base(), noop());
    expect(h.git("rev-parse", "HEAD")).toBe(sha);
    expect(gp).toEqual({ codeCommit: sha, restartSha7: sha.slice(0, 7), notes: [], dropped: 0, pushed: 0 });

    const status = h.commitOnRemote({ "content/status/2026-10-13.json": "{}\n" }, "status: 2026-10-13 · run 20261013-031502 finished (published_full)");
    const next = await prepareGit(base(), noop());
    expect(next).toMatchObject({ codeCommit: status, restartSha7: null, notes: [] });
    // A change to config/ is code: the run restarts on it.
    const conf = h.commitOnRemote({ "config/new-file.txt": "x\n" }, "code: config");
    expect(await prepareGit(base(), noop())).toMatchObject({ codeCommit: conf, restartSha7: conf.slice(0, 7) });
  }, GIT_MS);

  it("PF5 UT_REEXEC=1 gives the restarted note and no restart, with or without new code", async () => {
    const { h, base, lines } = setup();
    const sha = h.commitOnRemote({ "scripts/x.txt": "x\n" }, "code: test");
    const gp = await prepareGit(base({ reexec: true }), noop());
    expect(gp).toMatchObject({ codeCommit: sha, restartSha7: null, notes: [NOTES.restarted(sha.slice(0, 7))] });
    expect(gp.notes[0]).toBe(`Restarted on the code synced from main (${sha.slice(0, 7)}).`);
    expect(lines).toContain(gp.notes[0]);
    // The child's own sync finds nothing new: the note still names HEAD.
    const child = await prepareGit(base({ reexec: true }), noop());
    expect(child).toMatchObject({ codeCommit: sha, restartSha7: null, notes: [NOTES.restarted(sha.slice(0, 7))] });
  }, GIT_MS);

  it("PF5 a dry run only probes: any branch and a dirty tree are left as they were, and noted", async () => {
    const { h, base } = setup();
    expect(await prepareGit(base({ dryRun: true }), noop())).toEqual({
      codeCommit: h.git("rev-parse", "HEAD"), restartSha7: null, notes: [], dropped: 0, pushed: 0 });
    h.git("checkout", "-q", "-b", "feature");
    write(h, "scripts/x.ts", "export {};\n");
    write(h, "content/state/pace-weekly.json", "{}\n");
    h.commitOnRemote({ "scripts/new.txt": "x\n" }, "code: test");
    const fns = { ...noop(), syncMain: vi.fn() };
    const before = h.git("status", "--porcelain");
    const gp = await prepareGit(base({ dryRun: true }), fns);
    expect(gp).toEqual({ codeCommit: h.git("rev-parse", "HEAD"), restartSha7: null, notes: [NOTES.dryRunTree], dropped: 0, pushed: 0 });
    expect(h.git("rev-parse", "--abbrev-ref", "HEAD")).toBe("feature");
    expect(h.git("status", "--porcelain")).toBe(before);
    expect(read(h, "content/state/pace-weekly.json")).toBe("{}\n");
    expect(fns.dropPendingEditions).not.toHaveBeenCalled();
    expect(fns.pushPending).not.toHaveBeenCalled();
    expect(fns.syncMain).not.toHaveBeenCalled();
  }, GIT_MS);

  it("PF5 a dry run notes the tree for a branch other than main alone and for a dirty tree alone, and not for a clean main", async () => {
    const { h, base } = setup();
    expect((await prepareGit(base({ dryRun: true }), noop())).notes).toEqual([]);
    write(h, "content/state/pace-weekly.json", "{}\n");
    expect((await prepareGit(base({ dryRun: true }), noop())).notes).toEqual([NOTES.dryRunTree]);
    h.git("checkout", "--", "content/state/pace-weekly.json");
    expect((await prepareGit(base({ dryRun: true }), noop())).notes).toEqual([]);
    write(h, "scripts/untracked.txt", "x\n");
    expect((await prepareGit(base({ dryRun: true }), noop())).notes).toEqual([NOTES.dryRunTree]);
    fs.rmSync(path.join(h.root, "scripts/untracked.txt"));
    h.git("checkout", "-q", "-b", "feature");
    expect(h.git("status", "--porcelain")).toBe("");
    expect((await prepareGit(base({ dryRun: true }), noop())).notes).toEqual([NOTES.dryRunTree]);
    expect(h.git("rev-parse", "--abbrev-ref", "HEAD")).toBe("feature");
  }, GIT_MS);

  it("PF5 ls-remote is given the 30 s of the clock table, and every other git call the default", async () => {
    const { base } = setup();
    expect(P3_LIMITS.lsRemoteMs).toBe(30_000);
    gitCalls.length = 0;
    await prepareGit(base({ dryRun: true }), noop());
    const probe = gitCalls.filter((c) => c.args[0] === "ls-remote");
    expect(probe).toHaveLength(1);
    expect(probe[0]).toEqual({ args: ["ls-remote", "--heads", "origin", "main"], timeoutMs: 30_000 });
    expect(gitCalls.filter((c) => c.args[0] !== "ls-remote").every((c) => c.timeoutMs === undefined)).toBe(true);
    expect(gitCalls.map((c) => c.args[0])).toEqual(["remote", "ls-remote", "rev-parse", "rev-parse", "status"]);
  }, GIT_MS);

  it("PF5 three dirty paths outside content/ are listed whole, with no dots", async () => {
    const { h, base } = setup();
    for (const name of ["a", "b", "c"]) write(h, `scripts/${name}.txt`, "x\n");
    expect((await failOf(() => prepareGit(base(), noop())))?.message).toBe("The working tree has changes outside content/: scripts/a.txt, scripts/b.txt, scripts/c.txt.");
    fs.rmSync(path.join(h.root, "scripts/c.txt"));
    expect((await failOf(() => prepareGit(base(), noop())))?.message).toBe("The working tree has changes outside content/: scripts/a.txt, scripts/b.txt.");
  }, GIT_MS);

  it("PF5 the ls-remote answer is read line by line: main is found among other branches and through a trailing carriage return, and no other line stands in for it", async () => {
    const { base } = setup();
    const lines = (...refs: string[]) => refs.map((r, i) => `${String(i + 1).repeat(40)}\t${r}`).join("\r\n");
    gitStub.set("ls-remote", lines("refs/heads/dev", "refs/heads/main\r"));
    expect((await prepareGit(base({ dryRun: true }), noop())).notes).toEqual([]);
    gitStub.set("ls-remote", lines("refs/heads/main", "refs/heads/dev"));
    expect((await prepareGit(base({ dryRun: true }), noop())).notes).toEqual([]);
    for (const answer of [lines("refs/heads/dev", "refs/heads/feature/main"), lines("refs/heads/dev"), "", lines("refs/tags/main"), lines("refs/heads/main2")]) {
      gitStub.set("ls-remote", answer);
      const f = await failOf(() => prepareGit(base({ dryRun: true }), noop()));
      expect(f?.message, JSON.stringify(answer)).toBe("origin has no main branch.");
    }
  }, GIT_MS);

  it("PF5 a checkout whose HEAD holds no content/ is still restored: the untracked files go and nothing is checked out", async () => {
    const { h, base, lines } = setup();
    h.git("rm", "-r", "-q", "content");
    h.git("commit", "-q", "-m", "code: no content");
    h.git("push", "-q", "origin", "HEAD:main");
    expect(h.git("ls-tree", "HEAD", "--", "content")).toBe("");
    write(h, "content/briefs/2026-10-14.json", "{}\n");
    const gp = await prepareGit(base(), noop());
    expect(gp.notes).toEqual([NOTES.restored]);
    expect(lines).toContain(NOTES.restored);
    expect(fs.existsSync(path.join(h.root, "content"))).toBe(false);
    expect(h.git("status", "--porcelain")).toBe("");
  }, GIT_MS);

  it("PF5 a change to the path `content` itself is a change outside content/: a sync that replaces the folder with a file asks for a restart", async () => {
    const { h, base } = setup();
    const before = h.git("rev-parse", "HEAD");
    h.git("rm", "-r", "-q", "content");
    write(h, "content", "now a file\n");
    h.git("add", "content");
    h.git("commit", "-q", "-m", "code: content is a file");
    h.git("push", "-q", "origin", "HEAD:main");
    const after = h.git("rev-parse", "HEAD");
    h.git("reset", "-q", "--hard", before);
    expect(h.git("diff", "--name-only", `${before}..${after}`).split("\n")).toContain("content");
    const gp = await prepareGit(base(), noop());
    expect(gp).toMatchObject({ codeCommit: after, restartSha7: after.slice(0, 7) });
  }, GIT_MS);

  it("PF5 an origin that is not the repo is E_GIT, and so is a probe that fails or a remote with no main", async () => {
    const { h, base } = setup();
    const other = await failOf(() => prepareGit(base({ repo: path.join(h.base, "other.git") }), noop()));
    expect(other?.code).toBe("E_GIT");
    expect(other?.message).toBe("origin does not point at 8gara8/UnveilingTracker.");
    expect((await failOf(() => prepareGit(base({ repo: undefined }), noop())))?.code).toBe("E_GIT");
    // Deps.repo given in another spelling of the same local path still matches.
    expect((await prepareGit(base({ repo: `${h.remote}/` }), noop())).notes).toEqual([]);
    // The probe: origin names a path with no repository.
    const missing = path.join(h.base, "missing.git");
    h.git("remote", "set-url", "origin", missing);
    const probe = await failOf(() => prepareGit(base({ repo: missing }), noop()));
    expect(probe?.code).toBe("E_GIT");
    expect(probe?.message).toMatch(/^git ls-remote --heads origin main failed/);
    // A dry run probes too.
    expect((await failOf(() => prepareGit(base({ repo: missing, dryRun: true }), noop())))?.code).toBe("E_GIT");
    // A repository with no main branch.
    const bare = path.join(h.base, "empty.git");
    execFileSync("git", ["init", "-q", "--bare", "-b", "dev", bare]);
    h.git("remote", "set-url", "origin", bare);
    expect((await failOf(() => prepareGit(base({ repo: bare }), noop())))?.message).toBe("origin has no main branch.");
    // `ls-remote --heads origin main` also lists `feature/main`: only the branch main itself counts.
    const nested = path.join(h.base, "nested.git");
    execFileSync("git", ["init", "-q", "--bare", "-b", "dev", nested]);
    h.git("remote", "set-url", "origin", nested);
    h.git("push", "-q", "origin", "HEAD:refs/heads/feature/main");
    expect(h.git("ls-remote", "--heads", "origin", "main")).toContain("refs/heads/feature/main");
    const listed = await failOf(() => prepareGit(base({ repo: nested }), noop()));
    expect(listed?.code).toBe("E_GIT");
    expect(listed?.message).toBe("origin has no main branch.");
    h.git("remote", "remove", "origin");
    const none = await failOf(() => prepareGit(base(), noop()));
    expect(none?.code).toBe("E_GIT");
    expect(none?.message).toBe("The checkout has no origin remote.");
  }, GIT_MS);

  it("PF5 main that cannot sync is E_GIT: a local commit outside content/, or a SyncError from syncMain; no URL reaches the message", async () => {
    const { h, base } = setup();
    expect((await failOf(() => prepareGit(base(), { ...noop(), syncMain: async () => { throw new SyncError("cannot sync"); } })))?.code).toBe("E_GIT");
    // git's stderr can quote the remote, credentials and all: the message never carries a URL.
    const quoted = await failOf(() => prepareGit(base(), { ...noop(), syncMain: async () => {
      throw new GitError("git fetch -q origin main failed (exit 128): fatal: unable to access 'https://user:example-secret@github.com/8gara8/UnveilingTracker.git/': x");
    } }));
    expect(quoted?.message).toBe("git fetch -q origin main failed (exit 128): fatal: unable to access '<remote>': x");
    expect(redactRemotes("fatal: 'git@github.com:8gara8/UnveilingTracker.git' and ssh://git@github.com/8gara8/x.git")).toBe("fatal: '<remote>' and <remote>");
    // A scheme with a digit in it is a URL too.
    expect(redactRemotes("fatal: unable to access 'h2c://u:example-secret@example.org/x.git/' and git+ssh2://u@example.org/y")).toBe("fatal: unable to access '<remote>' and <remote>");
    expect(redactRemotes("main has 1 local commit(s) touching scripts/a.ts, outside the content layout.")).toBe(
      "main has 1 local commit(s) touching scripts/a.ts, outside the content layout.");
    write(h, "scripts/local.txt", "x\n");
    h.git("add", "-A");
    h.git("commit", "-q", "-m", "code: local");
    h.commitOnRemote({ "scripts/remote.txt": "y\n" }, "code: remote");
    const f = await failOf(() => prepareGit(base(), noop()));
    expect(f?.code).toBe("E_GIT");
    expect(f?.message).toMatch(/outside the content layout/);
  }, GIT_MS);

  it("PF5 a dropped edition is noted; a PublishError from pushPending is a note; a GitError is E_GIT; anything else is not a preflight code", async () => {
    const { h, base, lines } = setup();
    const gp = await prepareGit(base(), {
      dropPendingEditions: async () => ({ dropped: 2 }),
      pushPending: async () => { throw new PublishError("pending edition"); },
    });
    expect(gp.notes).toEqual([NOTES.droppedPending(2), NOTES.pendingNotPushed]);
    expect(gp).toMatchObject({ dropped: 2, pushed: 0, restartSha7: null });
    expect(gp.notes.join(" ")).toBe("Dropped 2 unpushed edition commits left by an earlier run. "
      + "Commits left unpushed by an earlier run could not be pushed; the next run tries again.");
    // Each note is also logged, in order.
    expect(lines.filter((l) => gp.notes.includes(l))).toEqual(gp.notes);
    const one = await prepareGit(base(), { ...noop(), dropPendingEditions: async () => ({ dropped: 1 }) });
    expect(one.notes).toEqual(["Dropped 1 unpushed edition commit left by an earlier run."]);
    const pushFail = await failOf(() => prepareGit(base(), { ...noop(), pushPending: async () => { throw new GitError("git push failed (exit 1)"); } }));
    expect(pushFail?.code).toBe("E_GIT");
    const dropFail = await failOf(() => prepareGit(base(), { ...noop(), dropPendingEditions: async () => { throw new PublishError("validation", ["SCHEMA"]); } }));
    expect(dropFail?.code).toBe("E_GIT");
    expect(dropFail?.message).toBe("Unpushed edition commits could not be dropped (validation).");
    // Anything else is not a preflight code: daily.ts records E_INTERNAL.
    await expect(prepareGit(base(), { ...noop(), pushPending: async () => { throw new RangeError("boom"); } })).rejects.toThrow(RangeError);
    await expect(prepareGit(base(), { ...noop(), dropPendingEditions: async () => { throw new RangeError("boom"); } })).rejects.toThrow(RangeError);
    expect(h.git("status", "--porcelain")).toBe("");
  }, GIT_MS);

  it("PF5 the real pushPending() pushes a status commit an earlier run left, and the real dropPendingEditions() drops an edition commit it left", async () => {
    const { h, base } = setup();
    // A start record committed and never pushed (the run was killed): preflight pushes it.
    write(h, "content/status/2026-10-14.json", "{}\n");
    h.git("add", "content/status/2026-10-14.json");
    h.git("commit", "-q", "-m", "status: 2026-10-14 · run 20261014-031502 started");
    const pushed = await prepareGit(base(), {});
    expect(pushed).toMatchObject({ dropped: 0, pushed: 1, notes: [], restartSha7: null });
    expect(h.remoteLog().map((c) => c.subject)).toEqual(["status: 2026-10-14 · run 20261014-031502 started"]);

    // An edition committed and never pushed: preflight drops it (and says so) so that the run starts from origin's main.
    write(h, "content/briefs/2026-10-14.json", "{}\n");
    h.git("add", "content/briefs/2026-10-14.json");
    h.git("commit", "-q", "-m", "data-only: 2026-10-14");
    const dropped = await prepareGit(base(), {});
    expect(dropped).toMatchObject({ dropped: 1, pushed: 0, notes: [NOTES.droppedPending(1)] });
    expect(fs.existsSync(path.join(h.root, "content/briefs/2026-10-14.json"))).toBe(false);
    expect(h.git("rev-parse", "HEAD")).toBe(h.git("rev-parse", "origin/main"));
    expect(h.remoteLog()).toHaveLength(1);
    // A local commit outside the content layout is E_GIT, from the real drop.
    write(h, "scripts/local.txt", "x\n");
    h.git("add", "-A");
    h.git("commit", "-q", "-m", "code: local");
    const code = await failOf(() => prepareGit(base(), {}));
    expect(code?.code).toBe("E_GIT");
    expect(code?.message).toMatch(/^main has 1 local commit\(s\) touching scripts\/local\.txt, outside the content layout\.$/);
  }, GIT_MS);

  it("PF5 originMatches and githubRepoOf: GitHub URLs in every form name repos.repo; nothing else does", () => {
    const repo = "8gara8/UnveilingTracker";
    for (const url of [
      "https://github.com/8gara8/UnveilingTracker.git", "https://github.com/8gara8/UnveilingTracker", "https://github.com/8gara8/unveilingtracker/",
      "https://x-access@github.com/8gara8/UnveilingTracker.git", "git@github.com:8gara8/UnveilingTracker.git", "ssh://git@github.com/8gara8/UnveilingTracker.git",
      "github.com:8gara8/UnveilingTracker", "git://github.com/8gara8/UnveilingTracker.git",
      // A scheme and a host are not case-sensitive.
      "HTTPS://GitHub.com/8gara8/UnveilingTracker.git", "git@GitHub.com:8gara8/UnveilingTracker.git",
    ]) {
      expect(githubRepoOf(url)?.toLowerCase(), url).toBe("8gara8/unveilingtracker");
      expect(originMatches(url, { configRepo: repo }), url).toBe(true);
    }
    for (const url of [
      "https://github.com/8gara8/OtherTracker.git", "https://gitlab.com/8gara8/UnveilingTracker.git", "https://github.com.evil.example/8gara8/UnveilingTracker",
      "https://github.com/8gara8/UnveilingTracker/extra", "/srv/git/UnveilingTracker.git", "",
    ]) {
      expect(originMatches(url, { configRepo: repo }), url).toBe(false);
    }
    expect(githubRepoOf("/srv/git/UnveilingTracker.git")).toBeNull();
    expect(githubRepoOf("  https://github.com/8gara8/UnveilingTracker.git\n")).toBe("8gara8/UnveilingTracker");
    expect(originMatches("  https://github.com/8gara8/UnveilingTracker.git\n", { configRepo: repo })).toBe(true);
    expect(originMatches(" /tmp/x/remote.git\n", { repo: "/tmp/x/remote.git", configRepo: repo })).toBe(true);
    expect(originMatches("/tmp/x/remote.git", { repo: "/tmp/x/remote.git", configRepo: repo })).toBe(true);
    expect(originMatches("/tmp/x/../x/remote.git", { repo: "/tmp/x/remote.git", configRepo: repo })).toBe(true);
    expect(originMatches("/tmp/y/remote.git", { repo: "/tmp/x/remote.git", configRepo: repo })).toBe(false);
    expect(originMatches("https://github.com/8gara8/UnveilingTracker.git", { repo: "/tmp/x/remote.git", configRepo: repo })).toBe(true);
    // Only a local path is compared as a path: a URL, an scp-style address and a scheme with a digit in it match only as written, never
    // in a spelling that path.resolve() alone would call the same (a doubled slash).
    for (const [origin, spelled] of [
      ["https://example.org/a.git", "https://example.org//a.git"], ["git@example.org:a/b.git", "git@example.org:a//b.git"],
      ["h2c://example.org/a.git", "h2c://example.org//a.git"],
    ] as const) {
      expect(originMatches(origin, { repo: spelled, configRepo: repo }), origin).toBe(false);
      expect(originMatches(spelled, { repo: origin, configRepo: repo }), spelled).toBe(false);
      expect(originMatches(origin, { repo: origin, configRepo: repo }), origin).toBe(true);
    }
    // A Deps.repo that is a URL matches only that URL (or the config's repo), never a different local path.
    expect(originMatches("https://example.org/a.git", { repo: "https://example.org/a.git", configRepo: repo })).toBe(true);
    expect(originMatches("https://example.org/b.git", { repo: "https://example.org/a.git", configRepo: repo })).toBe(false);
  });
});

describe("step 5: the dependency note", () => {
  it("PF6 depsChanged: missing, equal and different lock hashes", () => {
    const dir = tempDir("ut-deps-");
    const lock = '{ "name": "sample", "lockfileVersion": 3 }\n';
    fs.writeFileSync(path.join(dir, "package-lock.json"), lock);
    expect(depsChanged(dir)).toBe(true);                                   // no node_modules/.ut-lock-sha
    fs.mkdirSync(path.join(dir, "node_modules"));
    const file = path.join(dir, "node_modules", ".ut-lock-sha");
    fs.writeFileSync(file, sha256Hex(lock));                               // as postinstall writes it, no newline
    expect(depsChanged(dir)).toBe(false);
    fs.writeFileSync(file, `${sha256Hex(lock).toUpperCase()}\n`);          // white space and case do not matter
    expect(depsChanged(dir)).toBe(false);
    fs.writeFileSync(file, sha256Hex("an older lock"));
    expect(depsChanged(dir)).toBe(true);
    fs.writeFileSync(file, sha256Hex(lock));
    fs.writeFileSync(path.join(dir, "package-lock.json"), `${lock}\n`);    // package-lock.json changed since npm ci
    expect(depsChanged(dir)).toBe(true);
    fs.rmSync(path.join(dir, "package-lock.json"));
    expect(depsChanged(dir)).toBe(true);
    // The Cyber stamp is another file and counts for nothing here.
    const other = tempDir("ut-deps-other-");
    fs.writeFileSync(path.join(other, "package-lock.json"), lock);
    fs.mkdirSync(path.join(other, "node_modules"));
    fs.writeFileSync(path.join(other, "node_modules", `.${["c", "t"].join("")}-lock-sha`), sha256Hex(lock));
    expect(depsChanged(other)).toBe(true);
  });

  it("PF6 depsChanged reads the stamp that package.json's postinstall writes, at the path runPaths() names", () => {
    const post = (JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as { scripts: { postinstall: string } }).scripts.postinstall;
    expect(post).toContain("node_modules/.ut-lock-sha");
    expect(post).toContain("package-lock.json");
    expect(post).toContain("sha256");
    const p = runPaths("/somewhere/root", D);
    expect(p.lockSha).toBe("/somewhere/root/node_modules/.ut-lock-sha");
    expect(p.packageLock).toBe("/somewhere/root/package-lock.json");
    // Run the postinstall's own code in a folder: depsChanged() agrees with what it wrote.
    const dir = tempDir("ut-post-");
    fs.writeFileSync(path.join(dir, "package-lock.json"), '{ "lockfileVersion": 3 }\n');
    fs.mkdirSync(path.join(dir, "node_modules"));
    const code = /node -e "(.*)"$/.exec(post)![1]!;
    execFileSync(process.execPath, ["-e", code], { cwd: dir });
    expect(fs.readFileSync(path.join(dir, "node_modules", ".ut-lock-sha"), "utf8")).toBe(sha256Hex('{ "lockfileVersion": 3 }\n'));
    expect(depsChanged(dir)).toBe(false);
  });

  it("PF6 depsChanged on the harness clone, whose lock sha writeLockSha sets", () => {
    h = makeHarness();
    expect(depsChanged(h.root)).toBe(false);
    h.writeLockSha(false);
    expect(depsChanged(h.root)).toBe(true);
    // The note the stage carries is the chat's: "Dependencies changed since the last npm ci."
    expect(NOTES.depsChanged).toBe("Dependencies changed since the last npm ci.");
  });
});

describe("step 6: idempotency", () => {
  const states = (date: string, clock: ClockState, force = false, dataOnly?: boolean) =>
    idempotency({ contentDir: SITE_CONTENT, date, clock, force, ...(dataOnly === undefined ? {} : { dataOnly }) });

  it("PF7 none: a normal run, forced or not, after the hard stop too", () => {
    for (const [clock, force] of [["normal", false], ["normal", true], ["after_hard_stop", false], ["after_hard_stop", true]] as const) {
      expect(states("2026-11-05", clock, force)).toEqual({ state: "new", existing: null, existingIssue: null, note: null });
    }
  });

  it("PF7 a data-only edition: resume, --force never lets it replace anything", () => {
    for (const force of [false, true]) {
      const r = states("2026-10-15", "normal", force);
      expect(r.state).toBe("resume");
      expect(r.existing?.edition).toBe("data_only");
      expect(r.note).toBeNull();
    }
    expect(states("2026-10-15", "after_hard_stop").state).toBe("resume");
    expect(states("2026-10-15", "after_hard_stop", true).state).toBe("resume");
  });

  it("PF7 a full or partial edition: skipped with its publish time; --force replaces only on a normal clock and only when the run drafts", () => {
    expect(states("2026-10-14", "normal")).toMatchObject({ state: "skip_published", note: "The full edition was already published at 03:53." });
    expect(states("2026-10-13", "normal")).toMatchObject({ state: "skip_published", note: "The full edition was already published at 03:54." });
    const forced = states("2026-10-14", "normal", true);
    expect(forced).toMatchObject({ state: "replace", note: null });
    expect(forced.existing?.published_at).toBe("2026-10-14T03:53:25+08:00");
    expect(states("2026-10-13", "normal", true).state).toBe("replace");
    // After the hard stop no full edition can be drafted, so --force cannot replace: still skipped.
    expect(states("2026-10-14", "after_hard_stop", true)).toMatchObject({ state: "skip_published", note: NOTES.alreadyPublished("03:53") });
    // --data-only --force drafts nothing, and a data-only edition never replaces a full one: still skipped.
    expect(states("2026-10-14", "normal", true, true)).toMatchObject({ state: "skip_published", note: NOTES.alreadyPublished("03:53") });
    expect(states("2026-10-15", "normal", true, true).state).toBe("resume");
    // --data-only without --force on a full edition is a skip as well.
    expect(states("2026-10-14", "normal", false, true).state).toBe("skip_published");
    expect(states("2026-10-14", "normal", true, false).state).toBe("replace");
  });

  it("PF7 Too late skips whatever GitHub holds, --force or not, with its note", () => {
    for (const date of ["2026-11-05", "2026-10-15", "2026-10-14"]) {
      for (const force of [false, true]) {
        const r = states(date, "too_late", force);
        expect(r.state, `${date} ${force}`).toBe("skip_late");
        expect(r.note).toBe("Too late: nothing is published after 11:00.");
        expect(r.existing?.date ?? null).toBe(date === "2026-11-05" ? null : date);
      }
    }
  });

  it("PF7 Too early skips the same way, a data-only edition included", () => {
    for (const date of ["2026-11-05", "2026-10-15", "2026-10-14"]) {
      for (const force of [false, true]) {
        const r = states(date, "too_early", force);
        expect(r.state, `${date} ${force}`).toBe("skip_early");
        expect(r.note).toBe("Too early: the news window ends at 03:15; start the run then.");
      }
    }
  });

  it("PF7 Cyber's run skips the same way: --force or not, with no edition, a data-only edition or a full one on GitHub", () => {
    for (const date of ["2026-11-05", "2026-10-15", "2026-10-14"]) {
      for (const force of [false, true]) {
        for (const dataOnly of [false, true]) {
          const r = states(date, "cyber_run", force, dataOnly);
          expect(r.state, `${date} ${force} ${dataOnly}`).toBe("skip_cyber_run");
          expect(r.note).toBe("Cyber's morning run is from 04:30 to 05:30: start the rerun from 05:30.");
          expect(r.existing?.date ?? null).toBe(date === "2026-11-05" ? null : date);
        }
      }
    }
  });

  it("PF7 a brief that does not parse counts as none", () => {
    const dir = tempDir("ut-idem-");
    fs.mkdirSync(path.join(dir, "briefs"));
    fs.writeFileSync(path.join(dir, "briefs", `${D}.json`), "{ broken");
    expect(idempotency({ contentDir: dir, date: D, clock: "normal", force: false }).state).toBe("new");
    expect(idempotency({ contentDir: dir, date: D, clock: "normal", force: true }).state).toBe("new");
  });

  it("PF7 the three skip notes read the times of config/run.json", () => {
    expect(NOTES.tooLate(run.schedule.publish_until)).toBe("Too late: nothing is published after 11:00.");
    expect(NOTES.tooEarly(run.pack.window_end)).toBe("Too early: the news window ends at 03:15; start the run then.");
    expect(NOTES.cyberRun(CYBER_RUN.start, CYBER_RUN.end)).toBe("Cyber's morning run is from 04:30 to 05:30: start the rerun from 05:30.");
  });
});

describe("step 6: idempotency on a Saturday, the issue_due state (SPEC §8.2 \"Reruns\")", () => {
  // 2026-10-24 and 2026-10-31 are Saturdays of the busy sample with a day file and a weekly issue; 2026-10-17 is a Saturday with an old-style brief and no issue;
  // 2026-11-07 is a Saturday with nothing stored. A temp content folder holds a copy of 2026-10-24's day file with the edition the case needs.
  const SAT = "2026-10-24";
  const SAT_NO_ISSUE = "2026-10-17";
  const dayFile = (edition: "full" | "partial" | "data_only", o: { issue?: boolean } = {}): string => {
    const dir = tempDir("ut-idem-sat-");
    fs.mkdirSync(path.join(dir, "briefs"));
    const brief = JSON.parse(fs.readFileSync(path.join(SITE_CONTENT, "briefs", `${SAT}.json`), "utf8"));
    const v = edition === "data_only" ? { ...brief, edition, note: null } : { ...brief, edition };
    fs.writeFileSync(path.join(dir, "briefs", `${SAT}.json`), JSON.stringify(v));
    if (o.issue) {
      fs.mkdirSync(path.join(dir, "issues"));
      fs.copyFileSync(path.join(SITE_CONTENT, "issues", `${SAT}.json`), path.join(dir, "issues", `${SAT}.json`));
    }
    return dir;
  };
  const idem = (contentDir: string, o: { date?: string; clock?: ClockState; force?: boolean; dataOnly?: boolean; noIssue?: boolean } = {}) =>
    idempotency({ contentDir, date: o.date ?? SAT, clock: o.clock ?? "normal", force: o.force ?? false, ...(o.dataOnly === undefined ? {} : { dataOnly: o.dataOnly }),
      ...(o.noIssue === undefined ? {} : { noIssue: o.noIssue }) });

  it("PF7 the sample's Saturdays are what the cases below need", () => {
    for (const d of [SAT, SAT_NO_ISSUE, "2026-10-31", "2026-11-07"]) expect(isSaturday(d), d).toBe(true);
    expect(isSaturday(D)).toBe(false);
    expect(fs.existsSync(path.join(SITE_CONTENT, "issues", `${SAT}.json`))).toBe(true);
    expect(fs.existsSync(path.join(SITE_CONTENT, "issues", `${SAT_NO_ISSUE}.json`))).toBe(false);
    expect(fs.existsSync(path.join(SITE_CONTENT, "briefs", "2026-11-07.json"))).toBe(false);
  });

  it("PF7 a full day file with no issue on a Saturday is issue_due on the normal clock, with the issueDue note, the day file and no issue returned", () => {
    const r = idem(dayFile("full"), { clock: "normal" });
    expect(r.state).toBe("issue_due");
    expect(r.note).toBe(NOTES.issueDue);
    expect(r.existing?.edition).toBe("full");
    expect(r.existingIssue).toBeNull();
    // The same for a partial one.
    const partial = idem(dayFile("partial"));
    expect(partial).toMatchObject({ state: "issue_due", note: NOTES.issueDue, existingIssue: null });
    expect(partial.existing?.edition).toBe("partial");
    // The old-style brief the sample holds for 2026-10-17 counts as a stored day file here too: the issue is what is missing.
    expect(idem(SITE_CONTENT, { date: SAT_NO_ISSUE })).toMatchObject({ state: "issue_due", note: NOTES.issueDue, existingIssue: null });
  });

  it("PF7 after the hard stop a Saturday day file with no issue is skip_published as before R3, never issue_due (the issue pass could only end skipped_late)", () => {
    // `after_hard_stop` is a start without --no-deadline after 04:25; a `--no-deadline` rerun has the normal clock and is the remedy.
    for (const edition of ["full", "partial"] as const) {
      const r = idem(dayFile(edition), { clock: "after_hard_stop" });
      expect(r.state, edition).toBe("skip_published");
      expect(r.note, edition).toBe(NOTES.alreadyPublished(taipeiTime(r.existing!.published_at)));
      expect(r.existing?.edition, edition).toBe(edition);
      expect(r.existingIssue, edition).toBeNull();
    }
    expect(idem(SITE_CONTENT, { date: SAT_NO_ISSUE, clock: "after_hard_stop" }).state).toBe("skip_published");
  });

  it("PF7 both stored: skipped as published, with the issue returned and the alreadyPublished note", () => {
    const r = idem(SITE_CONTENT);
    expect(r.state).toBe("skip_published");
    expect(r.existing?.date).toBe(SAT);
    expect(r.existingIssue?.id).toBe(SAT);
    expect(r.note).toBe(NOTES.alreadyPublished(taipeiTime(r.existing!.published_at)));
    expect(idem(dayFile("full", { issue: true })).state).toBe("skip_published");
    expect(idem(dayFile("partial", { issue: true })).state).toBe("skip_published");
    expect(idem(SITE_CONTENT, { date: "2026-10-31" }).state).toBe("skip_published");
  });

  it("PF7 --force replaces the day file whatever the issue, on a normal clock only; it is never issue_due", () => {
    for (const dir of [dayFile("full"), dayFile("full", { issue: true }), dayFile("partial")]) {
      expect(idem(dir, { force: true })).toMatchObject({ state: "replace", note: null });
    }
    // After the hard stop nothing can be drafted: a forced run falls to the plain skip, never to issue_due.
    expect(idem(dayFile("full"), { force: true, clock: "after_hard_stop" }).state).toBe("skip_published");
    // --force with --data-only drafts nothing: skip_published, and issue_due needs neither flag.
    expect(idem(dayFile("full"), { force: true, dataOnly: true }).state).toBe("skip_published");
  });

  it("PF7 --data-only or --no-issue leaves nothing for the run to do on a published day file: skip_published, with the note", () => {
    for (const o of [{ dataOnly: true }, { noIssue: true }, { dataOnly: true, noIssue: true }]) {
      const r = idem(dayFile("full"), o);
      expect(r.state, JSON.stringify(o)).toBe("skip_published");
      expect(r.note, JSON.stringify(o)).toBe(NOTES.alreadyPublished(taipeiTime(r.existing!.published_at)));
    }
    // The flags set false are the same as not given.
    expect(idem(dayFile("full"), { dataOnly: false, noIssue: false }).state).toBe("issue_due");
  });

  it("PF7 a data-only day file on a Saturday is resume (the filing is not done), with or without an issue stored, and --force changes nothing", () => {
    for (const o of [{}, { force: true }, { clock: "after_hard_stop" as const }, { noIssue: true }, { dataOnly: true }]) {
      const r = idem(dayFile("data_only"), o);
      expect(r.state, JSON.stringify(o)).toBe("resume");
      expect(r.existing?.edition).toBe("data_only");
      expect(r.note).toBeNull();
    }
    expect(idem(dayFile("data_only", { issue: true })).state).toBe("resume");
  });

  it("PF7 nothing stored on a Saturday is new, forced or not", () => {
    for (const force of [false, true]) {
      expect(idem(SITE_CONTENT, { date: "2026-11-07", force })).toEqual({ state: "new", existing: null, existingIssue: null, note: null });
    }
    // An issue with no day file (the day file was lost) is still new: the filing comes first.
    const dir = tempDir("ut-idem-sat-issue-");
    fs.mkdirSync(path.join(dir, "issues"));
    fs.copyFileSync(path.join(SITE_CONTENT, "issues", `${SAT}.json`), path.join(dir, "issues", `${SAT}.json`));
    const r = idem(dir);
    expect(r).toMatchObject({ state: "new", existing: null, note: null });
    expect(r.existingIssue?.id).toBe(SAT);
  });

  it("PF7 too late, too early and Cyber's run skip first, whatever the Saturday holds", () => {
    const want = { too_late: "skip_late", too_early: "skip_early", cyber_run: "skip_cyber_run" } as const;
    for (const dir of [dayFile("full"), dayFile("full", { issue: true }), dayFile("data_only"), SITE_CONTENT]) {
      for (const force of [false, true]) {
        for (const clock of ["too_late", "too_early", "cyber_run"] as const) {
          expect(idem(dir, { clock, force }).state, `${clock} ${force}`).toBe(want[clock]);
        }
      }
    }
    expect(idem(dayFile("full"), { clock: "too_late" }).note).toBe(NOTES.tooLate(run.schedule.publish_until));
  });

  it("PF7 a weekday never reads an issue and is never issue_due, with a full edition and no issue stored", () => {
    for (const date of ["2026-10-14", "2026-10-13", "2026-10-26"]) {
      const r = idempotency({ contentDir: SITE_CONTENT, date, clock: "normal", force: false });
      expect(r.state, date).toBe("skip_published");
      expect(r.existingIssue, date).toBeNull();
    }
    // Even with a weekly issue's file named for a weekday in the content folder, nothing is read: issues are filed under Saturdays.
    const dir = dayFile("full");
    fs.mkdirSync(path.join(dir, "issues"));
    fs.copyFileSync(path.join(SITE_CONTENT, "issues", `${SAT}.json`), path.join(dir, "issues", "2026-10-26.json"));
    fs.copyFileSync(path.join(dir, "briefs", `${SAT}.json`), path.join(dir, "briefs", "2026-10-26.json"));
    expect(idempotency({ contentDir: dir, date: "2026-10-26", clock: "normal", force: false }).existingIssue).toBeNull();
  });

  it("PF7 an issue file that does not parse counts as none: the issue is still due", () => {
    const dir = dayFile("full");
    fs.mkdirSync(path.join(dir, "issues"));
    fs.writeFileSync(path.join(dir, "issues", `${SAT}.json`), "{ broken");
    expect(idem(dir)).toMatchObject({ state: "issue_due", existingIssue: null });
    // An issue file that holds another id is not this Saturday's.
    fs.writeFileSync(path.join(dir, "issues", `${SAT}.json`), fs.readFileSync(path.join(SITE_CONTENT, "issues", "2026-10-31.json")));
    expect(idem(dir)).toMatchObject({ state: "issue_due", existingIssue: null });
  });

  it("PF7 the state set holds exactly the seven morning states and issue_due", () => {
    const seen = new Set([
      idem(dayFile("full")).state, idem(SITE_CONTENT).state, idem(dayFile("data_only")).state, idem(dayFile("full"), { force: true }).state,
      idem(SITE_CONTENT, { date: "2026-11-07" }).state, idem(SITE_CONTENT, { clock: "too_late" }).state, idem(SITE_CONTENT, { clock: "too_early" }).state,
      idem(SITE_CONTENT, { clock: "cyber_run" }).state,
    ]);
    expect([...seen].sort()).toEqual(["issue_due", "new", "replace", "resume", "skip_cyber_run", "skip_early", "skip_late", "skip_published"]);
  });
});

describe("the clock table, start by start: what a start does, composed from step 3 and step 6", () => {
  /** What a run started at `start` does: the clock state, the step 6 state and the wait, as daily.ts sequences them. */
  function decide(start: string, o: { noDeadline?: boolean; dryRun?: boolean; force?: boolean; date?: string } = {}) {
    const date = o.date ?? "2026-11-05";   // no brief on GitHub
    const noDeadline = o.noDeadline ?? false;
    const dryRun = o.dryRun ?? false;
    const schedule = scheduleFor({ date, start: at(date, start), config, noDeadline, dryRun });
    const clock = clockRule({ date, now: at(date, start), dryRun, noDeadline, schedule });
    const idem = idempotency({ contentDir: SITE_CONTENT, date, clock, force: o.force ?? false });
    return { clock, state: idem.state, note: idem.note, wait: windowWait({ now: at(date, start), schedule, clock, dryRun }) / MIN };
  }

  it("a morning start from 03:00 to 03:15 waits for 03:15 and drafts; from 03:15 to 04:25 it drafts at once", () => {
    expect(decide("03:00")).toEqual({ clock: "normal", state: "new", note: null, wait: 15 });
    expect(decide("03:10")).toEqual({ clock: "normal", state: "new", note: null, wait: 5 });
    expect(decide("03:15")).toEqual({ clock: "normal", state: "new", note: null, wait: 0 });
    expect(decide("03:16")).toEqual({ clock: "normal", state: "new", note: null, wait: 0 });
    expect(decide("04:25")).toEqual({ clock: "normal", state: "new", note: null, wait: 0 });
  });

  it("before 03:00 it skips as too early, --force or not, --no-deadline or not; a dry run drafts", () => {
    for (const o of [{}, { force: true }, { noDeadline: true }, { noDeadline: true, force: true }]) {
      expect(decide("00:05", o), JSON.stringify(o)).toMatchObject({ clock: "too_early", state: "skip_early", note: NOTES.tooEarly("03:15"), wait: 0 });
      expect(decide("02:59", o), JSON.stringify(o)).toMatchObject({ state: "skip_early" });
    }
    expect(decide("00:05", { dryRun: true })).toEqual({ clock: "normal", state: "new", note: null, wait: 0 });
  });

  it("a --no-deadline start at 03:16 or 05:29 is skipped for Cyber's run, --force or not; one at 05:30 drafts", () => {
    for (const force of [false, true]) {
      for (const start of ["03:16", "04:30", "05:29"]) {
        expect(decide(start, { noDeadline: true, force }), `${start} ${force}`).toEqual({
          clock: "cyber_run", state: "skip_cyber_run", note: NOTES.cyberRun("04:30", "05:30"), wait: 0 });
      }
      expect(decide("05:30", { noDeadline: true, force }), `05:30 ${force}`).toEqual({ clock: "normal", state: "new", note: null, wait: 0 });
    }
    // A --no-deadline start from 03:00 to 03:15 waits and runs: its hard stop is not after 04:30.
    expect(decide("03:05", { noDeadline: true })).toEqual({ clock: "normal", state: "new", note: null, wait: 10 });
  });

  it("after 04:25 a start without --no-deadline has no editorial pass (after_hard_stop); after 11:00 it skips as too late", () => {
    expect(decide("04:26")).toMatchObject({ clock: "after_hard_stop", state: "new" });
    expect(decide("08:30")).toMatchObject({ clock: "after_hard_stop", state: "new" });
    expect(decide("11:01")).toMatchObject({ clock: "too_late", state: "skip_late", note: NOTES.tooLate("11:00") });
    expect(decide("11:01", { noDeadline: true, force: true })).toMatchObject({ clock: "too_late", state: "skip_late" });
  });
});

describe("the skipped record's note, read back as the chat edition's reason (SPEC §8.2, §8.8)", () => {
  const content = sample();
  const SKIP_DATE = "2026-11-05";   // no brief stored
  const site = siteUrl();

  /** The record a skipped run closes with: one preflight stage carrying the notes, as daily.ts writes it. */
  function skipped(date: string, start: string, notes: (string | null)[]): RunRecord {
    const startedAt = at(date, start) + 2_000;
    const rec = newRunRecord({ runId: runIdFor(startedAt), trigger: "manual", attempt: 1, startedAt, codeCommit: "0123456789abcdef0123456789abcdef01234567" });
    setStage(rec, "preflight", { status: "ok", started: startedAt, ended: startedAt + 1_000 });
    for (const n of notes) if (n) addNote(rec, "preflight", n);
    closeRecord(rec, { outcome: "skipped", errorCode: null, edition: null, late: false, finishedAt: startedAt + 2_000 });
    return RunRecord.parse(rec);
  }
  const reasonOf = (date: string, rec: RunRecord) => {
    const input = chatInputFor({ date, content, runs: [rec] });
    expect(input.kind).toBe("skipped");
    return input.kind === "skipped" ? input : null;
  };

  it("Too early: the reason is the note, and the rendered line carries it", () => {
    const idem = idempotency({ contentDir: SITE_CONTENT, date: SKIP_DATE, clock: "too_early", force: false });
    const input = reasonOf(SKIP_DATE, skipped(SKIP_DATE, "00:05", [idem.note]));
    expect(input).toMatchObject({ reason: "Too early: the news window ends at 03:15; start the run then.", briefUrl: null });
    const text = renderChat(chatInputFor({ date: SKIP_DATE, content, runs: [skipped(SKIP_DATE, "00:05", [idem.note])] }), site);
    checkChat(text, site);
    expect(text).toContain(`**${SITE_NAME} ${SKIP_DATE} · skipped.** Too early: the news window ends at 03:15; start the run then.`);
  });

  it("Cyber's run: the reason is the note, for a start at 03:16 and at 05:29", () => {
    for (const start of ["03:16", "05:29"]) {
      const o = decideNote(start);
      const rec = skipped(SKIP_DATE, start, [o]);
      expect(reasonOf(SKIP_DATE, rec), start).toMatchObject({ reason: "Cyber's morning run is from 04:30 to 05:30: start the rerun from 05:30.", briefUrl: null });
      const text = renderChat(chatInputFor({ date: SKIP_DATE, content, runs: [rec] }), site);
      checkChat(text, site);
      expect(text).toContain(`**${SITE_NAME} ${SKIP_DATE} · skipped.** Cyber's morning run is from 04:30 to 05:30: start the rerun from 05:30.`);
    }
    /** The note that step 3 and step 6 give a `--no-deadline` start at `start`. */
    function decideNote(start: string): string | null {
      const schedule = scheduleFor({ date: SKIP_DATE, start: at(SKIP_DATE, start), config, noDeadline: true, dryRun: false });
      const clock = clockRule({ date: SKIP_DATE, now: at(SKIP_DATE, start), dryRun: false, noDeadline: true, schedule });
      return idempotency({ contentDir: SITE_CONTENT, date: SKIP_DATE, clock, force: false }).note;
    }
  });

  it("Too late and already published are read back too, with the brief's address for the second", () => {
    const late = idempotency({ contentDir: SITE_CONTENT, date: SKIP_DATE, clock: "too_late", force: false });
    expect(reasonOf(SKIP_DATE, skipped(SKIP_DATE, "11:30", [late.note]))).toMatchObject({ reason: "Too late: nothing is published after 11:00." });
    const done = idempotency({ contentDir: SITE_CONTENT, date: D, clock: "normal", force: false });
    expect(reasonOf(D, skipped(D, "05:40", [done.note]))).toMatchObject({ reason: "The full edition was already published at 03:53.", briefUrl: `${site}/brief/${D}` });
  });

  it("the reason survives the other preflight notes: a stale lock, a restored content/, a dropped edition and the dependency note", async () => {
    const f = tempDir("ut-skip-");
    const lockFile = path.join(f, ".lock");
    fs.writeFileSync(lockFile, "not json");
    const lock = takeRunLock({ lockFile, summaryFile: path.join(f, "summary.md"), date: SKIP_DATE, now: at(SKIP_DATE, "03:20") });
    const stale = lock.acquired ? lock.staleNote : null;
    const notes = [stale, NOTES.restored, NOTES.droppedPending(2), NOTES.depsChanged, NOTES.cyberRun("04:30", "05:30")];
    const rec = skipped(SKIP_DATE, "03:20", notes);
    expect(rec.stages.find((s) => s.id === "preflight")?.note).toContain("Cyber's morning run is from 04:30 to 05:30");
    expect(reasonOf(SKIP_DATE, rec)).toMatchObject({ reason: "Cyber's morning run is from 04:30 to 05:30: start the rerun from 05:30." });
  });
});

describe("step 7: the CLI and the token", () => {
  it("PF8 checkCliAndToken: E_CLI and E_AUTH, the token trimmed and only read when the CLI is there", async () => {
    const bin = process.execPath;   // an executable file; cliVersion is injected, so it is never run
    const ok = vi.fn(async () => ({ ok: true, version: "2.1.316 (Claude Code)" }));
    const token = vi.fn(async () => "  test-token\n");
    expect(await checkCliAndToken({ readToken: token, bin, cliVersion: ok })).toEqual({ code: null, token: "test-token", version: "2.1.316 (Claude Code)" });
    expect(ok).toHaveBeenCalledWith(bin, 30_000);
    expect(P3_LIMITS.cliVersionMs).toBe(30_000);

    const noRead = vi.fn(async () => "never");
    expect(await checkCliAndToken({ readToken: noRead, bin, cliVersion: async () => ({ ok: false, version: null }) })).toEqual({ code: "E_CLI", token: null, version: null });
    expect(await checkCliAndToken({ readToken: noRead, bin, cliVersion: async () => ({ ok: false, version: "2.1.316" }) })).toEqual({ code: "E_CLI", token: null, version: "2.1.316" });
    expect(await checkCliAndToken({ readToken: noRead, bin, cliVersion: async () => { throw new Error("spawn failed"); } })).toEqual({ code: "E_CLI", token: null, version: null });
    const notRun = vi.fn(async () => ({ ok: true, version: "x" }));
    expect(await checkCliAndToken({ readToken: noRead, bin: path.join(os.tmpdir(), "ut-no-such-claude"), cliVersion: notRun })).toMatchObject({ code: "E_CLI" });
    expect(await checkCliAndToken({ readToken: noRead, bin: os.tmpdir(), cliVersion: notRun })).toMatchObject({ code: "E_CLI" });   // a folder
    const dir = tempDir("ut-cli-");
    const plain = path.join(dir, "claude");
    fs.writeFileSync(plain, "#!/bin/sh\n", { mode: 0o644 });
    expect(await checkCliAndToken({ readToken: noRead, bin: plain, cliVersion: notRun })).toMatchObject({ code: "E_CLI" });   // not executable
    expect(notRun).not.toHaveBeenCalled();
    expect(noRead).not.toHaveBeenCalled();

    for (const t of [async () => null, async () => "", async () => "   ", async () => { throw new Error("keychain locked"); }]) {
      expect(await checkCliAndToken({ readToken: t, bin, cliVersion: ok })).toEqual({ code: "E_AUTH", token: null, version: "2.1.316 (Claude Code)" });
    }
  });

  it("PF8 the real cliVersion() runs the CLI with --version and without the token, and a CLI that fails is E_CLI", async () => {
    h = makeHarness();
    const harness = h;
    const calls = await inRoot(harness, async () => {
      const got = await checkCliAndToken({ readToken: harness.deps.readToken, bin: harness.env.UT_CLAUDE_BIN! });
      expect(got).toEqual({ code: null, token: "test-token", version: "2.1.316 (Claude Code)" });
      harness.fakeAgent({ mode: "ok", version: "2.9.9 (Claude Code)" });
      expect((await checkCliAndToken({ readToken: harness.deps.readToken, bin: harness.env.UT_CLAUDE_BIN! })).version).toBe("2.9.9 (Claude Code)");
      harness.token(null);
      expect(await checkCliAndToken({ readToken: harness.deps.readToken, bin: harness.env.UT_CLAUDE_BIN! })).toEqual({ code: "E_AUTH", token: null, version: "2.9.9 (Claude Code)" });
      // A CLI that exits 1 is E_CLI and the token is not asked for.
      const bad = path.join(harness.base, "bad-claude");
      fs.writeFileSync(bad, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
      const asked = vi.fn(async () => "never");
      expect(await checkCliAndToken({ readToken: asked, bin: bad })).toEqual({ code: "E_CLI", token: null, version: null });
      expect(asked).not.toHaveBeenCalled();
      return harness.agentCalls();
    });
    expect(calls).toHaveLength(3);
    for (const c of calls) {
      expect(c.argv).toEqual(["--version"]);
      expect(c.envKeys).not.toContain("CLAUDE_CODE_OAUTH_TOKEN");
    }
  }, GIT_MS);

  it("PF8 the keychain stand-in is asked for this project's service, and the token it gives reaches the result and nothing else", async () => {
    const dir = tempDir("ut-keychain-");
    const standIn = path.join(dir, "security");
    fs.writeFileSync(standIn, `#!${process.execPath}
const a = process.argv.slice(2);
if (a[0] !== "find-generic-password" || a[1] !== "-s" || a[3] !== "-w") process.exit(64);
if (a[2] === "unveiling-claude-oauth") process.stdout.write("  sample-stored-value \\n"); else process.exit(44);
`, { mode: 0o755 });
    const ok = async () => ({ ok: true, version: "2.1.316 (Claude Code)" });
    const out = vi.spyOn(process.stdout, "write");
    const err = vi.spyOn(process.stderr, "write");
    const logs = vi.spyOn(console, "log");
    expect(KEYCHAIN_SERVICE).toBe("unveiling-claude-oauth");
    const got = await checkCliAndToken({ readToken: async () => readSecret(KEYCHAIN_SERVICE, { bin: standIn }), bin: process.execPath, cliVersion: ok });
    expect(got).toEqual({ code: null, token: "sample-stored-value", version: "2.1.316 (Claude Code)" });
    // Another service name, as the sibling's would be, finds nothing: E_AUTH.
    const sibling = ["cyber", "tracker", "-claude-oauth"].join("");
    expect(await checkCliAndToken({ readToken: async () => readSecret(sibling, { bin: standIn }), bin: process.execPath, cliVersion: ok })).toEqual({
      code: "E_AUTH", token: null, version: "2.1.316 (Claude Code)" });
    // A missing keychain tool is E_AUTH, not a throw.
    expect((await checkCliAndToken({ readToken: async () => readSecret(KEYCHAIN_SERVICE, { bin: path.join(dir, "missing") }), bin: process.execPath, cliVersion: ok })).code).toBe("E_AUTH");
    // Nothing was printed or logged with the value.
    const printed = [...out.mock.calls, ...err.mock.calls, ...logs.mock.calls].flat().map(String).join("\n");
    expect(printed).not.toContain("sample-stored-value");
  });
});

describe("no Cyber leftovers and no dash in the module", () => {
  const SRC = fs.readFileSync(path.join(ROOT, "scripts", "preflight.ts"), "utf8");

  it("the module has no em dash and names the project's own keychain stamp and lock text only through its sources", () => {
    expect(SRC).not.toContain(String.fromCharCode(0x2014));
    expect(SRC).toContain(".ut-lock-sha");
    expect(SRC).not.toContain(`.${["c", "t"].join("")}-lock-sha`);
  });

  it("the held-lock line is lib/chat's, so the summary and the printed line cannot differ", () => {
    const f = tempDir("ut-held-");
    const lockFile = path.join(f, ".lock");
    acquireLock(lockFile, t("03:25"));
    const got = takeRunLock({ lockFile, summaryFile: path.join(f, "s.md"), date: D, now: t("03:30") });
    expect(got.acquired).toBe(false);
    expect(hhmm(t("03:25"))).toBe("03:25");
    expect(got.acquired === false && got.line).toMatch(new RegExp(`^${SITE_NAME} ${D}: another run is in progress \\(started 03:25\\); nothing done\\.$`));
    expect(addDays(D, 0)).toBe(D);
  });
});
