// The morning run end to end (SPEC §8.2 "Tests", §10 P3 item 1): scripts/daily.ts and scripts/daily.sh. The shared harness gives a bare remote
// with a pre-receive hook, a clone as ROOT whose content/ holds the records stored before D, the fake agent CLI and a router for the network
// probe, the report intake and the deploy check. Feeds come from the fixture feeds (UT_FIXTURE_FEEDS, copied and aliased by
// tests/helpers/pipeline-world.ts so that no feed fails on 2026-10-14); the draft is the sample weekday draft, derived at test time
// (tests/pipeline-draft.test.ts pins that it is valid for this morning). The clock is the harness's test clock. Every case checks that no
// commit the run pushed touches a path outside content/. Offline throughout; everything read back is data.
//
// Cyber's tests/daily.test.ts is the pattern (cases D1 to D53). Not here: its dispute and hold cases (D24, D31 to D33, D40 to D45,
// D48 to D51: this project has neither). Added: the Chinese pass's seam, the attempt budgets, the limits each stage is given (the stage
// modules are wrapped in pass-through spies), the watchdog and the usage errors.
import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NEXT_STEP as CHAT_NEXT_STEP, renderReply } from "@/lib/chat";
import { loadContent } from "@/lib/content";
import { buildContext, buildIssueContext } from "@/lib/context";
import { at } from "@/lib/dates";
import { CONFIG_DIR, loadConfig } from "@/lib/config";
import { Brief } from "@/lib/schema/brief";
import { StatusFile, type RunRecord } from "@/lib/schema/status";
import { CHAT_NOTES } from "@/lib/chat";
import { emptyPack, packWindow } from "@/lib/collect";
import { normalizeUrl } from "@/lib/urls";
import { ENGLISH_ONLY_NOTICE, feedLabel, partialNotice } from "@/lib/vocab";
import { siteUrl } from "@/lib/site";
import { validateAll } from "@/lib/validate";
import {
  attemptBudget, CONFIG, FILING_REPAIR_RESERVE_MS, filingBudget, filingRepairBudget, FIRST_ATTEMPT_SPARE_MS, installEntryGuards, issueFirstCallMs, issueFits,
  issuePassMs, issueRepairBudget, issueRun, issueSnapshotDeadline, issueStartCheck, main, metricsKey, NEXT_STEP, repairBudget, runEvidence, scrubToken, spawnSelf,
  STOP_SIGNALS, TIMEOUTS, TOKEN_REMOVED, WatchdogTimeout, zhSeamP3, type Deps, type GuardedProcess, type ZhSeamInput, type ZhSeamResult,
} from "@/scripts/daily";
import { collect, CollectTimeout } from "@/scripts/collect";
import { MIN, P3_LIMITS } from "@/scripts/lib/clock";
import { runAgent } from "@/scripts/lib/agent";
import { waitForEdition } from "@/scripts/lib/deploy";
import { isCandidateFeed } from "@/scripts/lib/feeds";
import { releaseLock } from "@/scripts/lib/lock";
import { readOpenAlexKey } from "@/scripts/lib/openalex";
import { readIssue } from "@/lib/stored-records";
import { issueTranscript, runPaths } from "@/scripts/lib/paths";
import { killChildren, liveChildCount, run as runCommand } from "@/scripts/lib/run";
import { LINES, parseRunLine } from "@/scripts/lib/run-lines";
import { snapshotUrls } from "@/scripts/lib/snapshot";
import type { Transcript } from "@/scripts/lib/transcript";
import { NOTES } from "@/scripts/lib/status";
import { runMetrics } from "@/scripts/metrics";
import { scheduleFor } from "@/scripts/preflight";
import { PublishError, publishDataOnly, publishFull, publishIssue, publishStatus, type PublishResult } from "@/scripts/publish";
import { runIssueStage, type IssueStageCause, type IssueStageResult } from "@/scripts/lib/issue-loop";
import type { DraftIssue } from "@/lib/schema/draft-issue";
import type { Evidence } from "@/lib/schema/misc";
import type { ValidationResult } from "@/lib/validate";
import { taipeiTimestamp } from "@/lib/dates";
import { checkLinks, forgetProposed, intakeReports, readRecheckLog, readRungWatchState, recheckFindings, safetyFlags, writeRecheckLog, writeRungWatch, type RungWatchResult } from "@/scripts/recheck";
import { inRoot, makeHarness, PIPELINE_DATE, REPO, type Harness, type HarnessOptions } from "./helpers/harness";
import {
  buildPipelineFeeds, PIPELINE_SATURDAY, pipelineDraft, pipelineInvalidDraft, pipelineSaturdayDraft, pipelineSaturdayUrls, pipelineUrls, seedBeforeD, type PipelineFeeds,
} from "./helpers/pipeline-world";
import { stagedFilesForD } from "./helpers/publish-world";
import { findingId } from "@/fixtures/src/world";

/** An environment as a test writes it, typed as `process.env` is: once Next.js's types are loaded (the site, SPEC section 10 P4), `NodeJS.ProcessEnv` requires `NODE_ENV`, which these partial environments leave out on purpose. */
const asEnv = (e: Record<string, string | undefined>): NodeJS.ProcessEnv => e as unknown as NodeJS.ProcessEnv;

// Each stage module the run calls is wrapped in a pass-through spy: the cases read the limits and inputs it was given, and a few make one
// call fail once.
vi.mock("@/scripts/metrics", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/scripts/metrics")>();
  return { ...actual, runMetrics: vi.fn(actual.runMetrics) };
});
vi.mock("@/scripts/collect", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/scripts/collect")>();
  return { ...actual, collect: vi.fn(actual.collect) };
});
vi.mock("@/scripts/lib/lock", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/scripts/lib/lock")>();
  return { ...actual, releaseLock: vi.fn(actual.releaseLock) };
});
vi.mock("@/lib/context", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/context")>();
  return { ...actual, buildContext: vi.fn(actual.buildContext), buildIssueContext: vi.fn(actual.buildIssueContext) };
});
// The issue pass (scripts/lib/issue-loop.ts) and its publish (scripts/publish.ts) are seams of daily.ts (SPEC §8.2 stage 9a): the Saturday cases below give each a stand-in and read what
// the run gave it and did with the answer. A case that does not name one gets the original, which a weekday never calls.
vi.mock("@/scripts/lib/issue-loop", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/scripts/lib/issue-loop")>();
  return { ...actual, runIssueStage: vi.fn(actual.runIssueStage) };
});
vi.mock("@/scripts/lib/openalex", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/scripts/lib/openalex")>();
  return { ...actual, readOpenAlexKey: vi.fn(actual.readOpenAlexKey) };
});
vi.mock("@/scripts/lib/agent", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/scripts/lib/agent")>();
  return { ...actual, runAgent: vi.fn(actual.runAgent) };
});
vi.mock("@/scripts/lib/snapshot", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/scripts/lib/snapshot")>();
  return { ...actual, snapshotUrls: vi.fn(actual.snapshotUrls) };
});
vi.mock("@/scripts/lib/deploy", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/scripts/lib/deploy")>();
  return { ...actual, waitForEdition: vi.fn(actual.waitForEdition) };
});
vi.mock("@/scripts/publish", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/scripts/publish")>();
  return {
    ...actual,
    publishDataOnly: vi.fn(actual.publishDataOnly),
    publishFull: vi.fn(actual.publishFull),
    publishIssue: vi.fn(actual.publishIssue),
    publishStatus: vi.fn(actual.publishStatus),
  };
});
vi.mock("@/lib/stored-records", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/stored-records")>();
  return { ...actual, readIssue: vi.fn(actual.readIssue) };
});
vi.mock("@/scripts/recheck", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/scripts/recheck")>();
  return {
    ...actual,
    recheckFindings: vi.fn(actual.recheckFindings),
    forgetProposed: vi.fn(actual.forgetProposed),
    safetyFlags: vi.fn(actual.safetyFlags),
    intakeReports: vi.fn(actual.intakeReports),
    checkLinks: vi.fn(actual.checkLinks),
    writeRecheckLog: vi.fn(actual.writeRecheckLog),
  };
});

const D = PIPELINE_DATE;
const TIMEOUT = 240_000;
const config = loadConfig(CONFIG_DIR);
const EM_DASH = String.fromCharCode(0x2014);
const NO_FACTS = { date: D, errors: 0, repairs: 0, attempts: 0, agentMinutes: null, hardStop: "04:25", publishUntil: "11:00" } as const;

let feeds: PipelineFeeds;
beforeAll(() => {
  feeds = buildPipelineFeeds();
});
afterAll(() => feeds?.dispose());

const harnesses: Harness[] = [];
let logSpy: ReturnType<typeof vi.spyOn> | null = null;
let errSpy: ReturnType<typeof vi.spyOn> | null = null;
beforeEach(() => {
  logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  for (const fn of [runMetrics, collect, runAgent, snapshotUrls, waitForEdition, publishDataOnly, publishFull, publishIssue, publishStatus, recheckFindings, forgetProposed, safetyFlags, intakeReports, checkLinks, writeRecheckLog, releaseLock, buildContext, buildIssueContext, runIssueStage, readOpenAlexKey]) {
    vi.mocked(fn).mockClear();
  }
});
afterEach(() => {
  logSpy?.mockRestore();
  errSpy?.mockRestore();
  while (harnesses.length) harnesses.pop()!.dispose();
});

function harness(o: HarnessOptions = {}): Harness {
  const h = makeHarness({ start: "03:20", seed: seedBeforeD, ...o });
  h.env.UT_FIXTURE_FEEDS = feeds.dir;
  harnesses.push(h);
  return h;
}

/** Ends a harness a case no longer needs (a case that runs the morning more than once on a fresh world). */
function drop(h: Harness): void {
  h.dispose();
  harnesses.splice(harnesses.indexOf(h), 1);
}

/** The fake agent writing the pipeline draft and reporting its fetches; `generatedAt` is the draft's own (it must fall in the news window's end to the context's deadline). */
const okAgent = (h: Harness, generatedAt?: string) => h.fakeAgent({ mode: "ok", draft: pipelineDraft({ generatedAt }), fetches: pipelineUrls() });

/**
 * main() in the clone, with a restart that runs main again in-process as the child would (UT_REEXEC=1). `contentDir`, when given, is the
 * run's UT_CONTENT_DIR (inRoot clears it, so a case sets it here and it is put back as it was after).
 */
async function run(h: Harness, argv: string[], extra: Partial<Deps> = {}, contentDir?: string): Promise<number> {
  const deps: Deps = { ...h.deps, ...extra };
  const reexec = async (args: string[]) => {
    process.env.UT_REEXEC = "1";
    try {
      return await main(args, { ...deps, restart: undefined });
    } finally {
      delete process.env.UT_REEXEC;
    }
  };
  return inRoot(h, () => {
    if (contentDir !== undefined) process.env.UT_CONTENT_DIR = contentDir;
    return main(argv, { ...deps, restart: extra.restart ?? reexec });
  });
}

const subjects = (h: Harness) => h.remoteLog().map((c) => c.subject);
const statusOn = (h: Harness): StatusFile | null => {
  const t = h.remoteFile(`content/status/${D}.json`);
  return t === null ? null : StatusFile.parse(JSON.parse(t));
};
interface BriefMeta { edition: string; published_at: string; status_note: { en: string; zh: string } | null }
const briefOn = (h: Harness): BriefMeta | null => {
  const t = h.remoteFile(`content/briefs/${D}.json`);
  return t === null ? null : (JSON.parse(t) as BriefMeta);
};
const summary = (h: Harness) => fs.readFileSync(path.join(h.root, "logs", `${D}.summary.md`), "utf8");
const dailyLog = (h: Harness) => fs.readFileSync(path.join(h.root, "logs", `${D}.daily.log`), "utf8");
const stageOf = (r: RunRecord, id: string) => r.stages.find((s) => s.id === id)!;
/** Agent calls only (the fake also records --version). */
const agentRuns = (h: Harness) => h.agentCalls().filter((c) => c.argv[0] === "-p");
const runsJsonl = (h: Harness): Record<string, unknown>[] => {
  const file = path.join(h.root, "logs", "runs.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
};
/** The daily log read back through the parser: each LINES form as its parts. */
const parsedLog = (h: Harness) => dailyLog(h).split("\n").map((l) => parseRunLine(l)).filter((x) => x !== null);
const statuses = (r: RunRecord): Record<string, string> => Object.fromEntries(r.stages.map((s) => [s.id, s.status]));

/**
 * A stand-in for the rung watch's stage as a morning with a fast proposal runs it: with `writeState` it remembers the address in `cache/rung-watch.json`
 * (`proposed` and the finding's `fast` stamp) as the real one does, and it hands the proposal back. Everything else is empty.
 */
const FAST_ID = "math-2026-0003";
const FAST_URL = "https://github.com/leanprover-community/mathlib4/pull/12345";
const fastWatchStandIn = (fast: RungWatchResult["fast"] = null) => {
  vi.mocked(recheckFindings).mockImplementation(async (o): Promise<RungWatchResult> => {
    if (o.writeState) {
      const st = readRungWatchState(o.root);
      st.proposed[FAST_ID] = [...(st.proposed[FAST_ID] ?? []), FAST_URL];
      st.fast[FAST_ID] = o.date;
      writeRungWatch(o.root, st);
    }
    const proposal = { finding_id: FAST_ID, kind: "proof_accepted", to: "checked", date: null, url: FAST_URL, note: "A merged pull request names this finding's paper." } as const;
    return { script: [], proposals: [proposal], listed: 1, findings_checked: 1, not_reached: [], checked: {}, fast };
  });
};
const watchFile = (h: Harness) => path.join(h.root, "cache", "rung-watch.json");
const remembered = (h: Harness) => readRungWatchState(h.root).proposed[FAST_ID] ?? [];
const stamped = (h: Harness) => readRungWatchState(h.root).fast[FAST_ID] ?? null;


/** Every case: no pushed commit touches a path outside content/ (`except`: commits the test itself put on the remote). */
function expectContentOnly(h: Harness, except: readonly string[] = []): void {
  for (const c of h.remoteLog()) {
    if (except.includes(c.sha)) continue;
    for (const f of c.files) expect(f.startsWith("content/"), `${c.subject}: ${f}`).toBe(true);
  }
}

const near = (actual: number, expected: number, within = 5_000): void => {
  expect(Math.abs(actual - expected), `${actual} is not within ${within} of ${expected}`).toBeLessThanOrEqual(within);
};

/** Polls `cond` on the real clock for up to `ms`; true when it held. */
async function until(cond: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return cond();
}
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};
/** The pid a fake agent call wrote to its pidFile, or null before it did. */
const readPid = (file: string): number | null => {
  try {
    const n = Number(fs.readFileSync(file, "utf8").trim());
    return n > 0 ? n : null;
  } catch {
    return null;
  }
};
/** Every file under `dir`, absolute; [] for a folder that is not there. */
function filesUnder(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
}
/** The files in the run's folders (logs, drafts, needs-review, cache, packs, content) that hold `needle`. */
function holding(h: Harness, needle: string): string[] {
  return ["logs", "drafts", "needs-review", "cache", "packs", "content"].flatMap((d) => filesUnder(path.join(h.root, d))).filter((f) => fs.readFileSync(f).includes(needle));
}

// ── The pure parts ───────────────────────────────────────────────────────────────────────────────────

describe("daily.ts budgets and exports", () => {
  it("D25 repairBudget is 6, 3 and 0 minutes at the hard stop less 20, 7 and 5 minutes, and takes the hard stop it is given", () => {
    const stop = at(D, "04:25");
    expect(repairBudget(stop, stop - 20 * MIN)).toBe(6 * MIN);
    expect(repairBudget(stop, stop - 7 * MIN)).toBe(3 * MIN);
    expect(repairBudget(stop, stop - 5 * MIN)).toBe(0);
    expect(repairBudget(stop, stop - 6 * MIN)).toBe(2 * MIN);
    expect(repairBudget(stop, stop - 10 * MIN)).toBe(6 * MIN);
    expect(repairBudget(stop, stop - 60 * MIN)).toBe(6 * MIN);
    expect(repairBudget(stop, stop + 5 * MIN)).toBe(0);
    const late = at(D, "06:00");
    expect(repairBudget(late, late - 20 * MIN)).toBe(6 * MIN);
    expect(repairBudget(late, late - 5 * MIN)).toBe(0);
  });

  it("D25b attempt 1 is min(30, zhStartBy - now - 12 min - 4 min): 20 minutes at 03:29, 29 at 03:20, 30 at 03:15; attempt 2 is min(30, hardStop - now - 24 min)", () => {
    const s = scheduleFor({ date: D, start: at(D, "03:20"), config, noDeadline: false, dryRun: false });
    expect(s.hardStop).toBe(at(D, "04:25"));
    expect(s.zhStartBy).toBe(at(D, "04:05"));
    expect(attemptBudget(1, s, at(D, "03:29"))).toBe(20 * MIN);
    expect(attemptBudget(1, s, at(D, "03:20"))).toBe(29 * MIN);
    expect(attemptBudget(1, s, at(D, "03:15"))).toBe(30 * MIN);
    expect(attemptBudget(1, s, at(D, "03:10"))).toBe(30 * MIN);
    expect(attemptBudget(2, s, at(D, "03:29"))).toBe(30 * MIN);
    expect(attemptBudget(2, s, at(D, "03:31"))).toBe(30 * MIN);
    expect(attemptBudget(2, s, at(D, "03:40"))).toBe(21 * MIN);
    expect(attemptBudget(2, s, at(D, "03:50"))).toBe(11 * MIN);
    expect(attemptBudget(2, s, at(D, "03:51"))).toBe(10 * MIN);
    expect(attemptBudget(2, s, at(D, "03:52"))).toBe(9 * MIN);
    expect(attemptBudget(3, s, at(D, "03:20"))).toBe(30 * MIN);
    expect(attemptBudget(3, s, at(D, "03:40"))).toBe(21 * MIN);
  });

  it("D25c attempt 1 whose own formula gives under 10 minutes (a draft starting after 03:39) takes attempt 2's budget: 21 minutes at 03:40", () => {
    const s = scheduleFor({ date: D, start: at(D, "03:20"), config, noDeadline: false, dryRun: false });
    expect(attemptBudget(1, s, at(D, "03:39"))).toBe(10 * MIN);
    expect(attemptBudget(1, s, at(D, "03:39") + 1_000)).toBe(attemptBudget(2, s, at(D, "03:39") + 1_000));
    expect(attemptBudget(1, s, at(D, "03:39") + 1_000)).toBe(22 * MIN - 1_000);
    expect(attemptBudget(1, s, at(D, "03:40"))).toBe(21 * MIN);
    expect(attemptBudget(1, s, at(D, "03:45"))).toBe(16 * MIN);
    expect(attemptBudget(1, s, at(D, "03:51"))).toBe(10 * MIN);
    expect(attemptBudget(1, s, at(D, "03:55"))).toBe(6 * MIN);
    // --no-deadline: the hard stop is start + 75 minutes, zhStartBy 20 minutes before it.
    const nd = scheduleFor({ date: D, start: at(D, "08:30"), config, noDeadline: true, dryRun: false });
    expect(attemptBudget(1, nd, at(D, "08:30"))).toBe(30 * MIN);
    expect(attemptBudget(2, nd, at(D, "08:30"))).toBe(30 * MIN);
    expect(attemptBudget(2, nd, at(D, "09:20"))).toBe(75 * MIN - 50 * MIN - 24 * MIN);
  });

  it("D25d the exports are the config's and the library's own", () => {
    expect(CONFIG.budgets).toMatchObject({ agent_minutes: 30, repair_rounds: 2, attempts_max: 2, zh_reserve_minutes: 14, publish_reserve_minutes: 4 });
    expect(TIMEOUTS).toBe(P3_LIMITS);
    expect(FIRST_ATTEMPT_SPARE_MS).toBe(4 * MIN);
    expect(NEXT_STEP).toBe(CHAT_NEXT_STEP);
    const e = new WatchdogTimeout();
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("WatchdogTimeout");
    expect(e.message).toBe("the run passed its watchdog time");
  });

  it("D25e stage 8 in P3 is a no-op: skipped, with the zh record skipped_flag after a valid draft and not_run without one", async () => {
    const base = { date: D, noZh: false, zhStartBy: at(D, "04:05"), hardStop: at(D, "04:25"), now: at(D, "03:50") };
    const valid = await zhSeamP3({ ...base, validDraft: true });
    const none = await zhSeamP3({ ...base, validDraft: false });
    expect(valid.status).toBe("skipped");
    expect(none.status).toBe("skipped");
    expect(valid.zh).toMatchObject({ outcome: "skipped_flag" });
    expect(none.zh).toMatchObject({ outcome: "not_run" });
    expect((await zhSeamP3({ ...base, validDraft: true, noZh: true })).zh).toEqual(valid.zh);
  });

  it("RE1 runEvidence adds every URL the transcripts show: those asked for, those in results and by tool are 'search', and a fetch that answered is 'fetched'", () => {
    const pack = emptyPack(D, packWindow(D, config.run.pack), `${D}T03:00:00+08:00`);
    const none: Transcript = {
      sessionId: null, model: null, version: null, fetched: [], resultUrls: [], searches: [], toolUses: {}, isError: null, resultText: null, numTurns: null,
      costUsd: null, permissionDenials: 0, authFailed: false, tools: [], mcpServers: [], permissionMode: null, fetchedOk: [], urlsByTool: {}, usage: null,
      terminalReason: null, limitHit: false, rateLimitUsage: null, safetyStops: 0, calls: [], deniedIds: [], assistantText: [],
    };
    const base = runEvidence({ pack, merged: [], snapshots: [], resolved: {}, transcripts: [] });
    const [a, b, c, d] = ["a", "b", "c", "d"].map((x) => normalizeUrl(`https://example.org/run-evidence/${x}`));
    const ev = runEvidence({
      pack, merged: [], snapshots: [], resolved: {},
      transcripts: [
        { ...none, fetched: [a!], resultUrls: [b!], urlsByTool: { WebSearch: [c!] }, fetchedOk: [d!, "   "] },
        { ...none, fetchedOk: [a!] },
      ],
    });
    expect(ev.urls).toEqual([...base.urls, a, b, c, d]);
    expect(ev.fetched).toEqual([...base.fetched, d, a]);
    expect(ev.seen_as).toEqual({ ...base.seen_as, [a!]: "fetched", [b!]: "search", [c!]: "search", [d!]: "fetched" });
    // A URL that is already a run URL is not added twice, and one only searched stays "search".
    const again = runEvidence({ pack, merged: [], snapshots: [], resolved: {}, transcripts: [{ ...none, fetched: [a!, a!], resultUrls: [a!] }] });
    expect(again.urls.filter((u) => u === a)).toHaveLength(1);
    expect(again.seen_as[a!]).toBe("search");
    expect(again.fetched).toEqual(base.fetched);
  });
});

// ── A Saturday's clock: the pure helpers (SPEC §8.2 "The Saturday clock", "Filing time", "Issue pass time", "Issue repair") ─────────────────────

describe("daily.ts Saturday clock: the pure helpers", () => {
  const SAT = "2026-10-24";   // a Saturday
  const sch = (o: { noDeadline?: boolean; start?: string } = {}) =>
    scheduleFor({ date: SAT, start: at(SAT, o.start ?? "03:20"), config, noDeadline: o.noDeadline ?? false, dryRun: false });
  const t = (hhmm: string, plusMs = 0) => at(SAT, hhmm) + plusMs;

  it("D25f issueRun is true on a Saturday unless --no-issue or --data-only, and never on another day", () => {
    expect(issueRun({}, SAT)).toBe(true);
    expect(issueRun({ noIssue: false, dataOnly: false }, SAT)).toBe(true);
    expect(issueRun({ noIssue: true }, SAT)).toBe(false);
    expect(issueRun({ dataOnly: true }, SAT)).toBe(false);
    expect(issueRun({ noIssue: true, dataOnly: true }, SAT)).toBe(false);
    for (const date of ["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-25"]) {
      expect(issueRun({}, date), date).toBe(false);
      expect(issueRun({ noIssue: false, dataOnly: false }, date), date).toBe(false);
    }
  });

  it("D25g filingBudget is min(30, issueStartBy - now - 12 min - 4 min): 19 minutes from 03:25, 10 from 03:34, 0 from 03:35, 29 from 03:15", () => {
    const s = sch();
    expect(s.issueStartBy).toBe(t("04:00"));
    expect(filingBudget(s, t("03:25"), 2)).toBe(19 * MIN);
    expect(filingBudget(s, t("03:34"), 2)).toBe(10 * MIN);
    expect(filingBudget(s, t("03:34") + 1, 2)).toBe(0);   // a millisecond later it is 9 min 59.999 s, under agentMinMs
    expect(filingBudget(s, t("03:35"), 2)).toBe(0);
    expect(filingBudget(s, t("03:58"), 2)).toBe(0);
    expect(filingBudget(s, t("04:30"), 2)).toBe(0);   // past the start-by time: never negative
    expect(filingBudget(s, t("03:15"), 2)).toBe(29 * MIN);
    expect(filingBudget(s, t("03:14"), 2)).toBe(30 * MIN);
    expect(filingBudget(s, t("03:00"), 2)).toBe(30 * MIN);
    // The limit is agent_minutes of the config, and the repair rounds are the ones the caller gives.
    expect(CONFIG.budgets.agent_minutes).toBe(30);
    expect(filingBudget(s, t("03:25"), 1)).toBe(25 * MIN);
  });

  it("D25g filingBudget with 0 repair rounds is capped at agent_minutes (35 - 4 = 31 becomes 30), and 3 rounds take 18 minutes off (13 at 03:25)", () => {
    const s = sch();
    expect(filingBudget(s, t("03:25"), 0)).toBe(30 * MIN);
    expect(filingBudget(s, t("03:25"), 3)).toBe(13 * MIN);
    expect(filingBudget(s, t("03:25"), 4)).toBe(0);   // 35 - 24 - 4 = 7 minutes, under agentMinMs
  });

  it("D25g the filing's whole worst case ends before issueStartBy: the first call, then the two repair rounds and the 4-minute spare", () => {
    const s = sch();
    for (let m = t("03:00"); m <= t("03:34"); m += MIN) {
      const b = filingBudget(s, m, CONFIG.budgets.repair_rounds);
      if (b === 0) continue;
      expect(m + b + CONFIG.budgets.repair_rounds * P3_LIMITS.repairMaxMs + FIRST_ATTEMPT_SPARE_MS, String(m)).toBeLessThanOrEqual(s.issueStartBy);
    }
    // At 03:25 the numbers the spec states: 19 minutes of agent, 16 minutes after it (two repairs of 6 and the 4-minute spare).
    expect(s.issueStartBy - (t("03:25") + filingBudget(s, t("03:25"), 2))).toBe(16 * MIN);
  });

  it("D25h attemptBudget on a Saturday is the filing's: attempt 1 is filingBudget, 0 (never attempt 2's budget) under 10 minutes, and there is no attempt 2", () => {
    const s = sch();
    expect(attemptBudget(1, s, t("03:25"), true)).toBe(19 * MIN);
    expect(attemptBudget(1, s, t("03:34"), true)).toBe(10 * MIN);
    expect(attemptBudget(1, s, t("03:35"), true)).toBe(0);
    expect(attemptBudget(1, s, t("03:40"), true)).toBe(0);   // a weekday's attempt 1 would get attempt 2's 21 minutes here
    expect(attemptBudget(1, s, t("03:40"), false)).toBe(21 * MIN);
    expect(attemptBudget(1, s, t("03:40"))).toBe(21 * MIN);
    for (const attempt of [2, 3]) expect(attemptBudget(attempt, s, t("03:20"), true), String(attempt)).toBe(0);
    expect(attemptBudget(2, s, t("03:20"))).toBe(30 * MIN);
    // Without the flag nothing about a weekday changed: the same numbers as D25b.
    expect(attemptBudget(1, s, t("03:29"), false)).toBe(20 * MIN);
    expect(attemptBudget(1, s, t("03:29"))).toBe(20 * MIN);
  });

  it("D25h attemptBudget on a Saturday reads issueStartBy, and a --no-deadline Saturday has it 25 minutes before its hard stop", () => {
    const nd = sch({ noDeadline: true, start: "05:30" });
    expect(nd.issueStartBy).toBe(nd.hardStop - 25 * MIN);
    expect(attemptBudget(1, nd, t("05:30"), true)).toBe(30 * MIN);   // 50 minutes to issueStartBy less 16 is 34, capped at 30
    expect(attemptBudget(1, nd, t("05:40"), true)).toBe(24 * MIN);   // issueStartBy is 06:20: 40 - 16
    expect(attemptBudget(1, nd, t("05:54"), true)).toBe(10 * MIN);
    expect(attemptBudget(1, nd, t("05:55"), true)).toBe(0);
  });

  it("D25i filingRepairBudget is issueStartBy - now - 1 min at most 6 minutes, and 0 under 2 minutes: 6 at 03:53, 2 at 03:57, 0 at 03:58", () => {
    const by = t("04:00");
    expect(FILING_REPAIR_RESERVE_MS).toBe(MIN);
    expect(filingRepairBudget(by, t("03:53"))).toBe(6 * MIN);
    expect(filingRepairBudget(by, t("03:52"))).toBe(6 * MIN);
    expect(filingRepairBudget(by, t("03:40"))).toBe(6 * MIN);
    expect(filingRepairBudget(by, t("03:54"))).toBe(5 * MIN);
    expect(filingRepairBudget(by, t("03:55"))).toBe(4 * MIN);
    expect(filingRepairBudget(by, t("03:56"))).toBe(3 * MIN);
    expect(filingRepairBudget(by, t("03:57"))).toBe(2 * MIN);
    expect(filingRepairBudget(by, t("03:57") + 1)).toBe(0);   // a millisecond past: 1 min 59.999 s of room is under the 2-minute floor
    expect(filingRepairBudget(by, t("03:58"))).toBe(0);
    expect(filingRepairBudget(by, t("03:59"))).toBe(0);
    expect(filingRepairBudget(by, t("04:00"))).toBe(0);
    expect(filingRepairBudget(by, t("04:10"))).toBe(0);
    // It measures against the start-by time it is given, not the hard stop: the weekday rule (repairBudget) still gives a whole 6 minutes at 03:58.
    expect(repairBudget(t("04:25"), t("03:58"))).toBe(6 * MIN);
    expect(filingRepairBudget(by, t("03:58"))).toBe(0);
    expect(filingRepairBudget(t("06:20"), t("06:13"))).toBe(6 * MIN);
    expect(filingRepairBudget(t("06:20"), t("06:18"))).toBe(0);   // 2 minutes to the start-by time, less the 1-minute reserve
  });

  it("D25j issuePassMs is min(25, hardStop - now - 4 - 2 min): 25 minutes from 03:31, 19 from 04:00, 0 from 04:19, never reported as more than the config's issue_minutes", () => {
    const stop = t("04:25");
    expect(CONFIG.budgets.issue_minutes).toBe(25);
    const reserve = CONFIG.budgets.publish_reserve_minutes;
    expect(reserve).toBe(4);
    expect(issuePassMs(stop, t("03:00"), reserve)).toBe(25 * MIN);
    expect(issuePassMs(stop, t("03:31"), reserve)).toBe(25 * MIN);
    expect(issuePassMs(stop, t("03:54"), reserve)).toBe(25 * MIN);   // the last start that gets the whole 25
    expect(issuePassMs(stop, t("03:55"), reserve)).toBe(24 * MIN);
    expect(issuePassMs(stop, t("04:00"), reserve)).toBe(19 * MIN);
    expect(issuePassMs(stop, t("04:10"), reserve)).toBe(9 * MIN);
    expect(issuePassMs(stop, t("04:19"), reserve)).toBe(0);
    expect(issuePassMs(stop, t("04:20"), reserve)).toBe(-1 * MIN);   // raw: the caller decides with issueFits()
    expect(issuePassMs(stop, t("04:25"), reserve)).toBeLessThan(0);
    // The reserve is the config's, passed in, and a later hard stop (a --no-deadline run) moves the whole line.
    expect(issuePassMs(stop, t("04:00"), 0)).toBe(23 * MIN);
    expect(issuePassMs(t("06:45"), t("06:20"), reserve)).toBe(19 * MIN);
  });

  it("D25k issueFirstCallMs is issuePass - 9 minutes: 16 minutes from 03:31, 10 from 04:00; it keeps a 3-minute snapshot round and a 6-minute repair inside the pass", () => {
    expect(issueFirstCallMs(25 * MIN)).toBe(16 * MIN);
    expect(issueFirstCallMs(19 * MIN)).toBe(10 * MIN);
    expect(issueFirstCallMs(10 * MIN)).toBe(1 * MIN);
    expect(issueFirstCallMs(9 * MIN)).toBe(0);
    expect(issueFirstCallMs(5 * MIN)).toBe(-4 * MIN);
    expect(P3_LIMITS.issueTailMs).toBe(P3_LIMITS.issueSnapshotRoundMs + P3_LIMITS.issueRepairMaxMs);
    expect(issueFirstCallMs(25 * MIN) + P3_LIMITS.issueSnapshotRoundMs + P3_LIMITS.issueRepairMaxMs).toBe(25 * MIN);
    // From the clock: the first call of an issue stage started at 03:31 and at 04:00 on the config's numbers.
    const stop = t("04:25");
    expect(issueFirstCallMs(issuePassMs(stop, t("03:31"), 4))).toBe(16 * MIN);
    expect(issueFirstCallMs(issuePassMs(stop, t("04:00"), 4))).toBe(10 * MIN);
    // issueFits is true exactly while the first call has time.
    expect(issueFits(19 * MIN)).toBe(true);
    expect(issueFits(9 * MIN + 1)).toBe(true);
    expect(issueFits(9 * MIN)).toBe(false);
    expect(issueFits(0)).toBe(false);
    expect(issueFits(-1)).toBe(false);
  });

  it("D25l issueRepairBudget is min(6 min, issueEnd - now), and 0 under 2 minutes, asked just before the round", () => {
    const end = t("04:25");
    expect(issueRepairBudget(end, t("04:19"))).toBe(6 * MIN);
    expect(issueRepairBudget(end, t("04:00"))).toBe(6 * MIN);
    expect(issueRepairBudget(end, t("04:20"))).toBe(5 * MIN);
    expect(issueRepairBudget(end, t("04:23"))).toBe(2 * MIN);
    expect(issueRepairBudget(end, t("04:23") + 1)).toBe(0);   // 1 min 59.999 s left is under the floor
    expect(issueRepairBudget(end, t("04:24"))).toBe(0);
    expect(issueRepairBudget(end, t("04:25"))).toBe(0);
    expect(issueRepairBudget(end, t("04:40"))).toBe(0);
    // Exactly 2 minutes and exactly 6 minutes are whole rounds.
    expect(issueRepairBudget(t("05:00"), t("05:00") - 2 * MIN)).toBe(2 * MIN);
    expect(issueRepairBudget(t("05:00"), t("05:00") - 6 * MIN)).toBe(6 * MIN);
    expect(issueRepairBudget(t("05:00"), t("05:00") - 6 * MIN - 1)).toBe(6 * MIN);
  });

  it("D25m issueSnapshotDeadline is min(now + 3 min, issueEnd - 1 min), which may already be past", () => {
    const end = t("04:25");
    expect(issueSnapshotDeadline(end, t("04:10"))).toBe(t("04:13"));
    expect(issueSnapshotDeadline(end, t("04:21"))).toBe(t("04:24"));
    expect(issueSnapshotDeadline(end, t("04:22"))).toBe(t("04:24"));
    expect(issueSnapshotDeadline(end, t("04:23"))).toBe(t("04:24"));
    expect(issueSnapshotDeadline(end, t("04:24"))).toBe(t("04:24"));
    expect(issueSnapshotDeadline(end, t("04:24") + 1)).toBe(t("04:24"));
    expect(issueSnapshotDeadline(end, t("04:26"))).toBeLessThan(t("04:26"));   // already past: the round gets no time
  });

  describe("issueStartCheck, stage 9a's step 1", () => {
    const base = { date: SAT, noIssue: false, dataOnly: false, dayFile: true, now: t("03:50"), issueStartBy: t("04:00"), hardStop: t("04:25") };

    it("D25n runs with the issue pass on a Saturday with a day file before issueStartBy", () => {
      expect(issueStartCheck(base)).toEqual({ run: true, outcome: null, note: null, issuePass: 25 * MIN });
      expect(issueStartCheck({ ...base, now: t("04:00") })).toEqual({ run: true, outcome: null, note: null, issuePass: 19 * MIN });
      expect(issueStartCheck({ ...base, now: t("03:00") })).toMatchObject({ run: true, issuePass: 25 * MIN });
    });

    it("D25n 04:00:00 itself starts and 04:00:00.001 and 04:00:01 are late, with the too-late note", () => {
      expect(issueStartCheck({ ...base, now: t("04:00") }).run).toBe(true);
      for (const plus of [1, 1_000]) {
        expect(issueStartCheck({ ...base, now: t("04:00", plus) }), String(plus)).toEqual({ run: false, outcome: "skipped_late", note: NOTES.issueTooLate });
      }
      expect(issueStartCheck({ ...base, now: t("04:20") }).outcome).toBe("skipped_late");
      expect(issueStartCheck({ ...base, now: t("09:00") }).outcome).toBe("skipped_late");
    });

    it("D25n --no-issue and --data-only are skipped_flag, whatever else is true, with the flag note", () => {
      for (const o of [{ noIssue: true }, { dataOnly: true }, { noIssue: true, dataOnly: true }]) {
        expect(issueStartCheck({ ...base, ...o }), JSON.stringify(o)).toEqual({ run: false, outcome: "skipped_flag", note: NOTES.issueFlag });
        // The flag wins over a missing day file and over lateness.
        expect(issueStartCheck({ ...base, ...o, dayFile: false, now: t("05:00") }).outcome, JSON.stringify(o)).toBe("skipped_flag");
      }
    });

    it("D25n no day file D in the tree is not_run, with the no-day note, and wins over lateness", () => {
      expect(issueStartCheck({ ...base, dayFile: false })).toEqual({ run: false, outcome: "not_run", note: NOTES.issueNoDay });
      expect(issueStartCheck({ ...base, dayFile: false, now: t("05:00") })).toEqual({ run: false, outcome: "not_run", note: NOTES.issueNoDay });
    });

    it("D25n a day other than a Saturday gives no record at all, flags or not", () => {
      for (const date of ["2026-10-19", "2026-10-23", "2026-10-25"]) {
        for (const o of [{}, { noIssue: true }, { dataOnly: true }, { dayFile: false }, { now: t("09:00") }]) {
          expect(issueStartCheck({ ...base, date, ...o }), `${date} ${JSON.stringify(o)}`).toEqual({ run: false, outcome: null, note: null });
        }
      }
    });

    it("D25n a pass whose first call would have no time is skipped_late too; the shipped config never gets there from a start by issueStartBy", () => {
      // A start by 04:00 under the hard stop 04:25 always has the 19 minutes at least: the guard is for a configured start-by time later than that.
      expect(issueStartCheck({ ...base, now: t("04:18"), issueStartBy: t("04:30") })).toEqual({ run: false, outcome: "skipped_late", note: NOTES.issueTooLate });
      expect(issueStartCheck({ ...base, now: t("04:09"), issueStartBy: t("04:30") })).toEqual({ run: true, outcome: null, note: null, issuePass: 10 * MIN });
      expect(issueStartCheck({ ...base, now: t("04:10"), issueStartBy: t("04:30") })).toEqual({ run: false, outcome: "skipped_late", note: NOTES.issueTooLate });
    });

    it("D25n a --no-deadline Saturday starts by hardStop - 25 minutes and its pass is the 19 minutes at the latest", () => {
      const nd = sch({ noDeadline: true, start: "05:30" });
      const o = { ...base, now: nd.issueStartBy, issueStartBy: nd.issueStartBy, hardStop: nd.hardStop };
      expect(issueStartCheck(o)).toEqual({ run: true, outcome: null, note: null, issuePass: 19 * MIN });
      expect(issueStartCheck({ ...o, now: nd.issueStartBy + 1 }).outcome).toBe("skipped_late");
    });

    it("D25n the three notes are the status templates", () => {
      expect(NOTES.issueFlag).toBe("Weekly issue not written: --no-issue or --data-only was set.");
      expect(NOTES.issueNoDay).toBe("Weekly issue not written: no day file is stored for this date.");
      expect(NOTES.issueTooLate).toMatch(/^Weekly issue not written: too late/);
    });
  });
});

describe("scripts/daily.sh", () => {
  it("DS1 is SPEC §8.2's block byte for byte and is executable", () => {
    const spec = fs.readFileSync(path.join(REPO, "SPEC.md"), "utf8");
    const from = spec.indexOf("**`scripts/daily.sh`**");
    expect(from).toBeGreaterThan(0);
    const block = /```zsh\n([\s\S]*?)```/.exec(spec.slice(from));
    expect(block).not.toBeNull();
    const file = path.join(REPO, "scripts", "daily.sh");
    expect(fs.readFileSync(file, "utf8")).toBe(block![1]);
    expect(fs.statSync(file).mode & 0o755).toBe(0o755);
    // Never `npm run daily` (rule 2): the fixed PATH, the Taipei zone and the sleep guard are the script's.
    const text = fs.readFileSync(file, "utf8");
    expect(text).toContain("export PATH=/opt/homebrew/bin:");
    expect(text).toContain("export TZ=Asia/Taipei");
    expect(text).toContain("caffeinate -i");
    expect(text).toContain("set -- --trigger schedule");
  });

  it("DS2 ends by replacing itself with Node, with the sleep guard beside it and not above it (§0.4 row 415)", () => {
    // A stop sent to the command's pid must reach the entry's handlers: `tsx` as a command relays SIGINT and SIGTERM only, and a `caffeinate`
    // parent passes on no SIGHUP (Kobol's K3b), so neither is in the chain. `-w $$` makes the guard end with the process that `exec` keeps.
    const lines = fs.readFileSync(path.join(REPO, "scripts", "daily.sh"), "utf8").trimEnd().split("\n");
    expect(lines.slice(-2)).toEqual([
      "/usr/bin/caffeinate -i -w $$ </dev/null >/dev/null 2>&1 &!",
      'exec /opt/homebrew/bin/node --import tsx scripts/daily.ts "$@"',
    ]);
    const text = lines.join("\n");
    expect(text).not.toMatch(/exec\s+\/usr\/bin\/caffeinate/);
    expect(text).not.toContain("node_modules/.bin/tsx");
  });
});

// ── Usage ────────────────────────────────────────────────────────────────────────────────────────────

describe("daily.ts usage errors", () => {
  /** main() with no harness: a usage error returns before it touches a file. */
  async function usage(argv: string[], env: Record<string, string> = {}): Promise<{ code: number; err: string }> {
    const saved = { ...process.env };
    Object.assign(process.env, env);
    errSpy!.mockClear();
    try {
      const code = await main(argv, { now: () => at(D, "03:20") });
      return { code, err: errSpy!.mock.calls.flat().join("\n") };
    } finally {
      for (const k of Object.keys(env)) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  }
  const USAGE_LINE = "Usage: tsx scripts/daily.ts [--date YYYY-MM-DD] [--trigger schedule|manual] [--dry-run] [--force] [--no-deadline] [--data-only] [--no-zh] [--no-issue] [--simulate-failure] [--simulate-issue-failure] [--simulate-zh-failure] [--clock-from HH:MM]";

  it("U1 an unknown flag, a positional, a flag without its value and a bad --trigger give exit 2 and the usage line", async () => {
    for (const argv of [["--nope"], ["extra"], ["--date"], ["--trigger", "cron"], ["--trigger"], ["--dry-run=1"]]) {
      const { code, err } = await usage(argv);
      expect(code, argv.join(" ")).toBe(2);
      expect(err, argv.join(" ")).toContain(USAGE_LINE);
    }
    expect((await usage(["--trigger", "cron"])).err).toContain("--trigger takes schedule or manual, not cron.");
  });

  it("U2 a date that is not a date gives exit 2", async () => {
    for (const d of ["2026-13-01", "2026-02-30", "tomorrow", "20261014"]) {
      const { code, err } = await usage(["--date", d, "--dry-run"]);
      expect(code, d).toBe(2);
      expect(err).toContain(`Invalid --date ${d}`);
    }
  });

  it("U3 a date other than today needs --dry-run: past editions are never published", async () => {
    const { code, err } = await usage(["--date", "2026-10-13"]);
    expect(code).toBe(2);
    expect(err).toContain("Publishing a date other than today needs --dry-run; past editions are never published.");
  });

  it("U4 --simulate-zh-failure belongs to the Chinese pass: exit 2, whatever else is given", async () => {
    const a = await usage(["--simulate-zh-failure"]);
    expect(a.code).toBe(2);
    expect(a.err).toContain("--simulate-zh-failure needs --dry-run.");
    const b = await usage(["--simulate-zh-failure", "--dry-run"]);
    expect(b.code).toBe(2);
    expect(b.err).toContain("--simulate-zh-failure belongs to the Chinese pass, which P6 builds; this build runs English editions only.");
    expect(b.err).not.toContain("needs --dry-run.");
  });

  it("U5 UT_FIXTURE_FEEDS without --dry-run is refused outside the tests", async () => {
    const a = await usage(["--trigger", "schedule"], { UT_FIXTURE_FEEDS: "/nowhere", NODE_ENV: "production" });
    expect(a.code).toBe(2);
    expect(a.err).toContain("UT_FIXTURE_FEEDS needs --dry-run.");
  });
});

// ── The watchdog ─────────────────────────────────────────────────────────────────────────────────────

describe("daily.ts watchdog", () => {
  /**
   * The run's one watchdog timer, found by its callback (the only setTimeout whose body names the watchdog's time, `watchdogAt`), is recorded with its
   * real delay and re-armed to `shortMs`, so a test sees the delay main() chose without waiting for it. Every clearTimeout is recorded too.
   * restore() clears whatever is still armed, so no test leaves a timer that could end the worker.
   */
  function watchWatchdog(shortMs: number): { armed: { ms: number; timer: NodeJS.Timeout }[]; cleared: unknown[]; restore: () => void } {
    const realSet = globalThis.setTimeout;
    const realClear = globalThis.clearTimeout;
    const armed: { ms: number; timer: NodeJS.Timeout }[] = [];
    const cleared: unknown[] = [];
    const set = vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number, ...args: unknown[]) => {
      if (typeof fn === "function" && String(fn).includes("watchdogAt")) {
        const timer = realSet(fn, shortMs, ...args) as unknown as NodeJS.Timeout;
        armed.push({ ms: ms ?? 0, timer });
        return timer;
      }
      return realSet(fn, ms, ...args);
    }) as typeof setTimeout);
    const clear = vi.spyOn(globalThis, "clearTimeout").mockImplementation(((t?: NodeJS.Timeout) => {
      cleared.push(t);
      return realClear(t);
    }) as typeof clearTimeout);
    return {
      armed, cleared,
      restore: () => {
        set.mockRestore();
        clear.mockRestore();
        for (const x of armed) realClear(x.timer);
      },
    };
  }

  it("W1 the watchdog is armed for hard stop + 2 minutes, never keeps the process alive, acts only when Deps.now reaches its time, and then kills what the run has going, frees the lock, writes the fallback summary and exits 1", async () => {
    const h = harness();
    const pidFile = path.join(h.base, "agent.pid");
    h.fakeAgent({ mode: "hang", draft: pipelineDraft(), fetches: pipelineUrls(), pidFile });
    const w = watchWatchdog(300);
    const exits: { code: number | undefined; summary: string | null; lock: boolean; live: number }[] = [];
    // What each releaseLock call saw of the run's children: the watchdog must kill them first.
    const liveAtRelease: number[] = [];
    const realRelease = vi.mocked(releaseLock).getMockImplementation()!;
    vi.mocked(releaseLock).mockImplementation((file) => {
      liveAtRelease.push(liveChildCount());
      realRelease(file);
    });
    const exit = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      const file = path.join(h.root, "logs", `${D}.summary.md`);
      exits.push({ code, summary: fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null, lock: fs.existsSync(path.join(h.root, "logs", ".lock")), live: liveChildCount() });
      return undefined as never;
    }) as typeof process.exit);
    const t0 = h.clock();
    let pid = 0;
    let armedBefore = 0;
    try {
      const finished = run(h, ["--trigger", "schedule"]);
      // The timer fires every 300 ms here, hours before 04:27 on the run's clock: each firing finds Deps.now short and arms again for what is left.
      await until(() => readPid(pidFile) !== null || exits.length > 0, 120_000);
      expect(exits, "the watchdog acted before its time").toEqual([]);
      pid = readPid(pidFile) ?? 0;
      expect(pid).toBeGreaterThan(0);
      expect(alive(pid)).toBe(true);
      armedBefore = w.armed.length;
      h.clock.set(at(D, "04:27") + 1_000);
      // Only the watchdog's kill ends the hung agent: a run that is still waiting 45 seconds on is one whose watchdog did not act.
      const ended = await Promise.race([finished.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 45_000))]);
      if (!ended) {
        if (pid > 0) try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ }
        await finished;
      }
      expect(ended, "the run did not end after its watchdog time").toBe(true);
    } finally {
      exit.mockRestore();
      vi.mocked(releaseLock).mockImplementation(realRelease);
      w.restore();
      if (pid > 0) try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ }
    }
    expect(armedBefore).toBeGreaterThan(2);
    near(w.armed[0]!.ms, at(D, "04:27") - t0, 5_000);
    expect(w.armed[1]!.ms).toBeLessThanOrEqual(w.armed[0]!.ms);
    expect(w.armed[1]!.ms).toBeGreaterThan(60 * MIN);
    expect(w.armed.every((x) => !x.timer.hasRef())).toBe(true);
    expect(exits).toHaveLength(1);
    expect(exits[0]!.code).toBe(1);
    expect(exits[0]!.lock).toBe(false);
    expect(exits[0]!.live).toBe(0);
    expect(liveAtRelease[0]).toBe(0);
    expect(exits[0]!.summary).not.toBeNull();
    expect(exits[0]!.summary).toContain("WatchdogTimeout");
    expect(dailyLog(h)).toContain(LINES.watchdog("04:27"));
    expect(parsedLog(h).find((l) => l.kind === "watchdog")).toEqual({ kind: "watchdog", time: "04:27" });
    // The agent call that was hanging is gone (it never ends by itself: only the watchdog's kill can have ended it), and the run did not wait out its timeout.
    expect(alive(pid)).toBe(false);
    expect(liveChildCount()).toBe(0);
  }, TIMEOUT);

  it("W2 a run that ends before its watchdog clears it: the timer is cleared and nothing exits", async () => {
    const h = harness();
    okAgent(h);
    const w = watchWatchdog(60_000);
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined as never) as typeof process.exit);
    let calls = -1;
    try {
      expect(await run(h, ["--trigger", "schedule"])).toBe(0);
      calls = exit.mock.calls.length;
      expect(w.armed).toHaveLength(1);
      expect(w.cleared).toContain(w.armed[0]!.timer);
    } finally {
      exit.mockRestore();
      w.restore();
    }
    expect(calls).toBe(0);
    expect(dailyLog(h)).not.toContain("Watchdog");
  }, TIMEOUT);

  it("W3 the watchdog's time follows the start: 11:02 after the hard stop, start + 10 minutes after 11:00, start + 77 minutes for a late dry run", async () => {
    const cases: { start: string; argv: string[]; at: (t0: number) => number }[] = [
      { start: "04:35", argv: ["--trigger", "schedule"], at: () => at(D, "11:02") },
      { start: "11:05", argv: ["--trigger", "schedule"], at: (t0) => t0 + 10 * MIN },
      { start: "04:35", argv: ["--dry-run"], at: (t0) => t0 + 77 * MIN },
    ];
    for (const c of cases) {
      const h = harness({ start: c.start });
      okAgent(h);
      const w = watchWatchdog(60_000);
      const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined as never) as typeof process.exit);
      const t0 = h.clock();
      try {
        await run(h, c.argv);
      } finally {
        exit.mockRestore();
        w.restore();
      }
      expect(w.armed, `${c.start} ${c.argv.join(" ")}`).toHaveLength(1);
      near(w.armed[0]!.ms, c.at(t0) - t0, 5_000);
      drop(h);
    }
  }, TIMEOUT);

  it("W4 finish() clears the watchdog as soon as the record is closed, before the finished status commit, so a watchdog firing then cannot overwrite a finished run's summary", async () => {
    const real = await vi.importActual<typeof import("../scripts/publish")>("../scripts/publish");
    const h = harness();
    okAgent(h);
    const w = watchWatchdog(60_000);
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined as never) as typeof process.exit);
    let clearedAtFinished: boolean | null = null;
    vi.mocked(publishStatus).mockImplementationOnce(real.publishStatus).mockImplementationOnce(async (o) => {
      clearedAtFinished = w.armed.length === 1 && w.cleared.includes(w.armed[0]!.timer);
      return real.publishStatus(o);
    });
    try {
      expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    } finally {
      exit.mockRestore();
      w.restore();
    }
    expect(vi.mocked(publishStatus).mock.calls[1]![0].event).toEqual({ kind: "finished", outcome: "published_full" });
    expect(clearedAtFinished).toBe(true);
  }, TIMEOUT);
});

// ── Failures before a record exists ──────────────────────────────────────────────────────────────────

describe("daily.ts failures before a record exists", () => {
  it("E4 a real run refuses a set UT_CONTENT_DIR: exit 2 and the message with its value, before the lock, any file or any record (SPEC §9.7)", async () => {
    const listing = (dir: string): string[] => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).map((e) => path.join(e.parentPath, e.name)).sort();
    for (const value of ["logs/dry-run/tree", "content", "/tmp/elsewhere", "two words"]) {
      for (const argv of [["--trigger", "schedule"], ["--trigger", "manual", "--force", "--no-deadline"], ["--data-only"]]) {
        const h = harness();
        okAgent(h);
        const before = listing(h.root);
        errSpy!.mockClear();
        expect(await run(h, argv, {}, value), `${value} ${argv.join(" ")}`).toBe(2);
        expect(errSpy!.mock.calls.flat().join("\n")).toBe(`UT_CONTENT_DIR is set (${value}). A real run reads and writes content/ only: unset it, or add --dry-run.`);
        // nothing was written: no lock, no log, no summary, no runs.jsonl line, no commit, no call of any stage
        expect(listing(h.root), `${value} ${argv.join(" ")}`).toEqual(before);
        expect(fs.existsSync(path.join(h.root, "logs", ".lock"))).toBe(false);
        expect(runsJsonl(h)).toEqual([]);
        expect(h.remoteLog()).toEqual([]);
        for (const fn of [collect, runMetrics, runAgent, publishStatus, publishDataOnly, publishFull]) expect(vi.mocked(fn)).not.toHaveBeenCalled();
        drop(h);
      }
    }
  }, TIMEOUT);

  it("E4b the refusal comes after the argument checks and is no refusal when the value is empty or the run is a dry run", async () => {
    // an argument error is still the argument error, with the usage line
    const h = harness();
    okAgent(h);
    errSpy!.mockClear();
    expect(await run(h, ["--nope"], {}, "logs/dry-run/tree")).toBe(2);
    expect(errSpy!.mock.calls.flat().join("\n")).toContain("Usage: tsx scripts/daily.ts");
    expect(errSpy!.mock.calls.flat().join("\n")).not.toContain("UT_CONTENT_DIR is set");
    // an empty value is unset: the morning goes through and publishes into content/
    errSpy!.mockClear();
    expect(await run(h, ["--trigger", "schedule"], {}, "")).toBe(0);
    expect(errSpy!.mock.calls.flat().join("\n")).not.toContain("UT_CONTENT_DIR");
    expect(briefOn(h)!.edition).toBe("full");
    drop(h);
    // a dry run takes any value, content/ itself included, and writes into its own copy
    const g = harness();
    okAgent(g);
    errSpy!.mockClear();
    expect(await run(g, ["--dry-run", "--trigger", "schedule"], {}, "content")).toBe(0);
    expect(errSpy!.mock.calls.flat().join("\n")).not.toContain("UT_CONTENT_DIR");
    expect(runsJsonl(g)).toMatchObject([{ trigger: "dry_run", outcome: "dry_run", edition: "full" }]);
    expect(fs.existsSync(path.join(g.root, "logs", "dry-run", D, "briefs", `${D}.json`))).toBe(true);
    expect(g.remoteLog()).toEqual([]);
  }, TIMEOUT);

  it("E4c a dry run whose content folder is its own copy, holds it or sits in it is refused with exit 2 and a plain line before the log, the lock and any stage (SPEC §8.2, §8.7)", async () => {
    const listing = (dir: string): string[] => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).map((e) => path.join(e.parentPath, e.name)).sort();
    for (const value of [`logs/dry-run/${D}`, "logs/dry-run", "logs", `logs/dry-run/${D}/briefs`, `./logs/dry-run/${D}/`]) {
      const h = harness();
      okAgent(h);
      const before = listing(h.root);
      errSpy!.mockClear();
      expect(await run(h, ["--dry-run", "--no-deadline", "--trigger", "manual"], {}, value), value).toBe(2);
      const err = errSpy!.mock.calls.flat().join("\n");
      expect(err, value).toContain(`A dry run copies the content folder into ${path.join(h.root, "logs", "dry-run", D)}`);
      expect(err, value).toContain("cp -R");
      // nothing was written: no log, no lock, no summary, no runs.jsonl line, no E_PUSH record, no call of any stage
      expect(listing(h.root), value).toEqual(before);
      expect(fs.existsSync(path.join(h.root, "logs", ".lock"))).toBe(false);
      expect(runsJsonl(h)).toEqual([]);
      expect(h.remoteLog()).toEqual([]);
      for (const fn of [collect, runMetrics, runAgent, publishStatus, publishDataOnly, publishFull]) expect(vi.mocked(fn), value).not.toHaveBeenCalled();
      drop(h);
    }
    // a copy of the tree under another name, and another date's copy, are no overlap: the run goes through
    for (const value of ["logs/dry-run/tree-due", "logs/dry-run/2026-10-01", "logs/dry-run/tree"]) {
      const g = harness();
      okAgent(g);
      fs.mkdirSync(path.join(g.root, value), { recursive: true });
      errSpy!.mockClear();
      expect(await run(g, ["--dry-run", "--no-deadline", "--trigger", "manual"], {}, value), value).toBe(0);
      expect(errSpy!.mock.calls.flat().join("\n"), value).not.toContain("A dry run copies");
      drop(g);
    }
  }, TIMEOUT);

  it("E1 an Intel build gives E_ARCH before the lock is taken: failed, exit 1, a summary and a runs.jsonl line, no commit; a stale reply file is removed", async () => {
    const h = harness();
    okAgent(h);
    const reply = path.join(h.root, "logs", `${D}.reply.md`);
    fs.mkdirSync(path.dirname(reply), { recursive: true });
    fs.writeFileSync(reply, "stale\n");
    expect(await run(h, ["--trigger", "schedule"], { arch: "x64" })).toBe(1);
    expect(summary(h).split("\n")[0]).toBe(`**Unveiling Tracker ${D} · failed** (E_ARCH)`);
    expect(runsJsonl(h)).toMatchObject([{ outcome: "failed", error_code: "E_ARCH", attempts: 0 }]);
    expect(runsJsonl(h)[0]!.duration_s as number).toBeLessThan(120);
    expect(h.remoteLog()).toEqual([]);
    expect(fs.existsSync(path.join(h.root, "logs", ".lock"))).toBe(false);
    expect(vi.mocked(collect)).not.toHaveBeenCalled();
    expect(dailyLog(h)).toMatch(/x64|arm64/);
    expect(fs.existsSync(reply)).toBe(false);
  }, TIMEOUT);

  it("E2 a run.json that does not load gives E_CONFIG with no record", async () => {
    const h = harness();
    okAgent(h);
    fs.writeFileSync(path.join(h.root, "config", "run.json"), "{ not json");
    expect(await run(h, ["--trigger", "schedule"])).toBe(1);
    expect(summary(h).split("\n")[0]).toBe(`**Unveiling Tracker ${D} · failed** (E_CONFIG)`);
    expect(runsJsonl(h)).toMatchObject([{ outcome: "failed", error_code: "E_CONFIG" }]);
    expect(h.remoteLog()).toEqual([]);
    expect(fs.existsSync(path.join(h.root, "logs", ".lock"))).toBe(false);
  }, TIMEOUT);

  it("E3 a --dry-run for a date whose cutoff day is not complete gives E_CLOCK, as a dry run: exit 0", async () => {
    const h = harness();
    okAgent(h);
    expect(await run(h, ["--dry-run", "--date", "2026-10-16"])).toBe(0);
    const file = path.join(h.root, "logs", "2026-10-16.summary.md");
    expect(fs.readFileSync(file, "utf8").split("\n")[0]).toBe("**Unveiling Tracker 2026-10-16 · dry run (failed)** (E_CLOCK)");
    expect(vi.mocked(collect)).not.toHaveBeenCalled();
    expect(h.remoteLog()).toEqual([]);
  }, TIMEOUT);
});

// ── Dry runs ─────────────────────────────────────────────────────────────────────────────────────────

describe("daily.ts dry runs", () => {
  it("R1 a dry run for a past date is allowed and has no deadline: the hard stop is its start + 75 minutes and nothing is pushed", async () => {
    const h = harness({ start: "03:20" });
    okAgent(h);
    // The prune counts from today (2026-10-14), not from the dry run's date: today - 61 goes, today - 60 stays.
    const goes = path.join(h.root, "logs", "2026-08-14.daily.log");
    const stays = path.join(h.root, "logs", "2026-08-15.daily.log");
    fs.mkdirSync(path.dirname(goes), { recursive: true });
    for (const f of [goes, stays]) fs.writeFileSync(f, "x\n");
    expect(await run(h, ["--dry-run", "--date", "2026-10-13"])).toBe(0);
    expect(fs.existsSync(goes)).toBe(false);
    expect(fs.existsSync(stays)).toBe(true);
    const log = fs.readFileSync(path.join(h.root, "logs", "2026-10-13.daily.log"), "utf8");
    expect(log).toContain("(manual) (dry run); Pace data to 2026-10-11; hard stop 04:35; retry cutoff 04:00.");
    // The seeded history already holds a full edition for 2026-10-13, so the dry run skips; the limits above are the point.
    expect(fs.readFileSync(path.join(h.root, "logs", "2026-10-13.summary.md"), "utf8").split("\n")[0]).toBe("**Unveiling Tracker 2026-10-13 · dry run (skipped).** The full edition was already published at 03:54.");
    expect(h.remoteLog()).toEqual([]);
    expect(vi.mocked(waitForEdition)).not.toHaveBeenCalled();
    expect(vi.mocked(collect)).not.toHaveBeenCalled();
    // A dry run writes no reply file, even for a date that has a committed brief.
    expect(fs.existsSync(path.join(h.root, "logs", "2026-10-13.reply.md"))).toBe(false);
  }, TIMEOUT);

  it("R2 a dry run on today's date keeps the morning's deadlines", async () => {
    const h = harness();
    okAgent(h);
    expect(await run(h, ["--dry-run", "--trigger", "schedule"])).toBe(0);
    expect(dailyLog(h).split("\n")[0]).toContain("(schedule) (dry run); Pace data to 2026-10-11; hard stop 04:25; retry cutoff 03:50.");
    const o = vi.mocked(runAgent).mock.calls[0]![2]!;
    near(o.timeoutMs!, 29 * MIN, 30_000);
    expect(runsJsonl(h)).toMatchObject([{ trigger: "dry_run", outcome: "dry_run" }]);
  }, TIMEOUT);
});

// ── A morning ────────────────────────────────────────────────────────────────────────────────────────

describe("daily.ts end to end", () => {
  it("D1 a 03:20 normal morning publishes four commits in order and exits 0", async () => {
    const h = harness();
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const s = subjects(h);
    expect(s).toHaveLength(4);
    expect(s[0]).toMatch(new RegExp(`^status: ${D} · run \\d{8}-\\d{6} started$`));
    expect(s[1]).toBe(`data-only: ${D}`);
    expect(s[2]).toBe(`edition: ${D} (full, English-only)`);
    expect(s[3]).toMatch(new RegExp(`^status: ${D} · run \\d{8}-\\d{6} finished \\(published_full\\)$`));
    const runs = statusOn(h)!.runs;
    expect(runs).toHaveLength(1);
    const r = runs[0]!;
    expect(r.run_id).toMatch(/^20261014-0320\d\d$/);
    expect(r.trigger).toBe("schedule");
    expect(r.attempt).toBe(1);
    expect(r).toMatchObject({ outcome: "published_full", edition: "full", error_code: null, late: false, pace_status: "stale" });
    expect(r.code_commit).toMatch(/^[0-9a-f]{40}$/);
    expect(r.budgets.repair_rounds).toBe(0);
    expect(r.budgets.agent_seconds).toBeGreaterThanOrEqual(0);
    // The runs.jsonl line's duration is in whole seconds: a morning on the fixtures takes a few of them, never thousands.
    const dur = runsJsonl(h)[0]!.duration_s as number;
    expect(dur).toBeGreaterThanOrEqual(0);
    expect(dur).toBeLessThan(120);
    expect(r.budgets.web_fetches).toBe(pipelineUrls().length);
    expect(r.validation).toEqual({ errors: 0, warnings: 0, codes: [] });
    expect(r.soft_gates).toEqual({ checked: 4, dropped: 0, by_code: {} });
    expect(statuses(r)).toEqual({
      preflight: "ok", collect: "ok", metrics: "degraded", recheck: "ok", data_only: "ok", draft: "ok", validate: "ok", zh: "skipped",
      publish: "ok", deploy: "ok", links: "ok",
    });
    for (const st of r.stages.filter((x) => x.id !== "zh")) {
      expect(st.started_at, st.id).not.toBeNull();
      expect(st.ended_at, st.id).not.toBeNull();
      expect(st.note, st.id).toBeNull();
    }
    expect(stageOf(r, "zh")).toMatchObject({ started_at: null, ended_at: null, note: null });
    expect(r.zh).toMatchObject({ outcome: "skipped_flag" });
    expect(r.data_only_published_at).not.toBeNull();
    expect(r.full_published_at).not.toBeNull();
    expect(r.finished_at).not.toBeNull();
    expect(r.deploy).toMatchObject({ triggered: true, shows_date: D, shows_edition: "full" });
    expect(r.deploy.ready_at).not.toBeNull();
    expect(r.links?.broken).toEqual([]);
    expect(r.recheck).not.toBeNull();
    expect(r.candidates).not.toBeNull();
    expect(r.feeds.length).toBe(config.sources.feeds.length);
    expect(briefOn(h)!.edition).toBe("full");
    // The day file's chat edition (SPEC §8.8): the filed findings in one line, then each Breaking item in full, then the Notes line.
    expect(summary(h)).toMatch(new RegExp(`^Unveiling Tracker ${D} · Filed 4: `));
    expect(summary(h)).toContain("Notes: feeds stale: ");
    const calls = agentRuns(h);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.argv).toContain("--session-id");
    expect(calls[0]!.argv).not.toContain("--resume");
    expect(calls[0]!.envKeys).not.toContain("UT_FIXTURE_FEEDS");
    const jsonl = runsJsonl(h);
    expect(jsonl).toHaveLength(1);
    expect(jsonl[0]).toMatchObject({ date: D, trigger: "schedule", outcome: "published_full", edition: "full", attempts: 1, repairs: 0, error_code: null });
    expect(jsonl[0]!.run_id).toBe(r.run_id);
    expect(jsonl[0]!.started).toBe(r.started_at);
    expect(jsonl[0]!.ended).toBe(r.finished_at);
    expect(typeof jsonl[0]!.duration_s).toBe("number");
    const log = dailyLog(h);
    expect(log).toContain("Attempt 1: 0 errors, 0 warnings (0 snapshot).");
    expect(log).toMatch(/Full edition published at \d\d:\d\d \([0-9a-f]{7}\)\./);
    expect(log.trimEnd().split("\n").at(-1)).toMatch(/ Run ended: published_full\.$/);
    expect(log.split("\n")[0]).toMatch(new RegExp(`^03:20:\\d\\d Unveiling Tracker daily run for ${D} \\(schedule\\); Pace data to 2026-10-11; hard stop 04:25; retry cutoff 03:50\\.$`));
    expect(log).toContain("Agent CLI 2.1.316 (Claude Code).");
    expect(log).not.toContain("Error:");
    expect(fs.existsSync(path.join(h.root, "logs", ".lock"))).toBe(false);
    expect(fs.existsSync(path.join(h.root, "needs-review", D))).toBe(false);
    for (const f of [`${D}.agent-1.jsonl`, `${D}.validation.json`, `${D}.evidence.json`, `${D}.recheck.json`, `${D}.context.json`]) {
      expect(fs.existsSync(path.join(h.root, "logs", f)), f).toBe(true);
    }
    expect(fs.existsSync(path.join(h.root, "drafts", `${D}.json`))).toBe(true);
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expectContentOnly(h);
  }, TIMEOUT);

  it("D1b the reply file is the committed brief rendered for the scheduled task, and the summary file is the chat edition", async () => {
    const h = harness();
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const P = runPaths(h.root, D);
    const brief = Brief.parse(JSON.parse(h.remoteFile(`content/briefs/${D}.json`)!));
    const content = loadContent(path.join(h.root, "content"), { fresh: true, log: () => {} });
    expect(fs.readFileSync(P.reply, "utf8")).toBe(renderReply(brief, content, siteUrl()));
    expect(fs.readFileSync(P.reply, "utf8")).toContain(`${siteUrl()}/findings/hum-2026-0148`);
    expect(logSpy!.mock.calls.at(-1)).toEqual([summary(h).replace(/\n$/, "")]);
    expect(summary(h)).not.toContain(EM_DASH);
    expect(summary(h)).toMatch(new RegExp(`^Unveiling Tracker ${D} · Filed 4: `));
    expect(summary(h)).toContain(`Read it: ${siteUrl()}/findings/hum-2026-0148`);
  }, TIMEOUT);

  it("D1c each stage is given its own limits and inputs", async () => {
    const h = harness();
    okAgent(h);
    delete h.env.UT_DEPLOY_WAIT_MS;
    const t0 = h.clock();
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const sch = scheduleFor({ date: D, start: t0, config, noDeadline: false, dryRun: false });
    const root = fs.realpathSync(h.root);

    expect(vi.mocked(collect)).toHaveBeenCalledTimes(1);
    const c = vi.mocked(collect).mock.calls[0]![0];
    expect(c).toMatchObject({ date: D, fixtureOk: false });
    expect(fs.realpathSync(c.root!)).toBe(root);
    near(c.deadline! - t0, P3_LIMITS.collectMs);
    expect(typeof c.deps?.now).toBe("function");

    expect(vi.mocked(runMetrics)).toHaveBeenCalledTimes(1);
    const m = vi.mocked(runMetrics).mock.calls[0]![0];
    expect(m.date).toBe(D);
    near(m.deadline! - Date.now(), P3_LIMITS.metricsMs);
    near(m.now!.getTime() - t0, 0);

    expect(vi.mocked(recheckFindings)).toHaveBeenCalledTimes(1);
    const rf = vi.mocked(recheckFindings).mock.calls[0]![0];
    expect(rf).toMatchObject({ date: D, endLimit: sch.hardStop, writeState: true });
    expect(fs.realpathSync(rf.contentDir)).toBe(path.join(root, "content"));
    expect(vi.mocked(safetyFlags)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(intakeReports)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(intakeReports).mock.calls[0]![0]).toMatchObject({ date: D });

    expect(vi.mocked(publishStatus)).toHaveBeenCalledTimes(2);
    const started = vi.mocked(publishStatus).mock.calls[0]![0];
    expect(started.event).toEqual({ kind: "started" });
    near(started.deadline - t0, P3_LIMITS.finalCommitMs);
    expect(started).toMatchObject({ date: D, dryRun: false, freshCopy: false, repo: h.remote });
    const finished = vi.mocked(publishStatus).mock.calls[1]![0];
    expect(finished.event).toEqual({ kind: "finished", outcome: "published_full" });
    near(finished.deadline - t0, P3_LIMITS.finalCommitMs, 30_000);
    expect(typeof finished.updateArchive).toBe("function");

    expect(vi.mocked(publishDataOnly)).toHaveBeenCalledTimes(1);
    const d = vi.mocked(publishDataOnly).mock.calls[0]![0];
    near(d.deadline - t0, P3_LIMITS.dataOnlyPublishMs);
    expect(d).toMatchObject({ date: D, dryRun: false, freshCopy: false, script: [] });
    expect(d.intake?.map((x) => x.id)).toEqual(["R-0001"]);

    expect(vi.mocked(runAgent)).toHaveBeenCalledTimes(1);
    const [prompt, agentCfg, opts] = vi.mocked(runAgent).mock.calls[0]!;
    expect(prompt).toContain(D);
    expect(agentCfg.token).toBe("test-token");
    expect(fs.realpathSync(agentCfg.repo)).toBe(root);
    near(opts!.timeoutMs!, attemptBudget(1, sch, t0), 30_000);
    near(opts!.timeoutMs!, 29 * MIN, 30_000);
    expect(opts!.sessionId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(opts!.resume).toBeUndefined();
    expect(opts!.transcriptFile).toBe(path.join(h.root, "logs", `${D}.agent-1.jsonl`));

    expect(vi.mocked(snapshotUrls)).toHaveBeenCalledTimes(1);
    const snap = vi.mocked(snapshotUrls).mock.calls[0]![0];
    near(snap.deadline! - Date.now(), P3_LIMITS.snapshotRoundMs);
    expect([...snap.urls].sort()).toEqual([...pipelineUrls()].sort());

    expect(vi.mocked(publishFull)).toHaveBeenCalledTimes(1);
    const f = vi.mocked(publishFull).mock.calls[0]![0];
    near(f.deadline - sch.hardStop, -P3_LIMITS.publishFullMarginMs);
    expect(f).toMatchObject({ date: D, dryRun: false, force: false, edition: "full", feeds: [], script: [] });
    expect(f.intake?.map((x) => x.id)).toEqual(["R-0001"]);
    expect(f.draft.generated_at).toBe(pipelineDraft().generated_at);
    expect(f.snapshots).toBeDefined();

    expect(vi.mocked(waitForEdition)).toHaveBeenCalledTimes(1);
    const w = vi.mocked(waitForEdition).mock.calls[0]!;
    expect(w[0]).toBe(D);
    expect(w[1]).toBe("full");
    near(w[2], config.run.budgets.deploy_wait_minutes * MIN, 30_000);

    expect(vi.mocked(checkLinks)).toHaveBeenCalledTimes(1);
    const lk = vi.mocked(checkLinks).mock.calls[0]![0];
    expect(lk).toMatchObject({ date: D, endLimit: sch.hardStop });
    expect(fs.realpathSync(lk.contentDir)).toBe(path.join(root, "content"));
  }, TIMEOUT);

  it("D2 no draft twice gives exit 3, a schedule and a retry record, and the data-only summary with (E_AGENT)", async () => {
    const h = harness();
    h.fakeAgent({ mode: "nodraft" });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const s = subjects(h);
    expect(s).toHaveLength(4);
    expect(s[2]).toMatch(new RegExp(`^status: ${D} · run (\\d{8}-\\d{6}) finished \\(published_data_only\\); retry \\d{8}-\\d{6} started$`));
    expect(s[3]).toMatch(/ finished \(published_data_only\)$/);
    const runs = statusOn(h)!.runs;
    expect(runs.map((r) => [r.trigger, r.attempt, r.outcome, r.error_code])).toEqual([
      ["schedule", 1, "published_data_only", "E_AGENT"],
      ["retry", 2, "published_data_only", "E_AGENT"],
    ]);
    expect(runs[0]!.run_id).not.toBe(runs[1]!.run_id);
    for (const st of ["preflight", "collect", "metrics", "recheck", "data_only"]) {
      expect(stageOf(runs[1]!, st).status).toBe("skipped");
      expect(stageOf(runs[1]!, st).note).toBe(NOTES.reusedFrom(runs[0]!.run_id));
    }
    expect(runs[1]!.feeds).toEqual(runs[0]!.feeds);
    expect(runs[1]!.candidates).toEqual(runs[0]!.candidates);
    expect(runs[1]!.recheck).toEqual(runs[0]!.recheck);
    expect(runs[1]!.pace_status).toBe(runs[0]!.pace_status);
    expect(runs[1]!.code_commit).toBe(runs[0]!.code_commit);
    expect(runs[1]!.data_only_published_at).toBeNull();
    expect(runs[0]!.zh).toMatchObject({ outcome: "not_run" });
    expect(runs[1]!.zh).toMatchObject({ outcome: "not_run" });
    expect(runs[0]!.edition).toBe("data_only");
    expect(runs[0]!.finished_at).not.toBeNull();
    expect(stageOf(runs[0]!, "draft")).toMatchObject({ status: "failed" });
    expect(stageOf(runs[0]!, "draft").note).toBe(NOTES.failure("E_AGENT", { ...NO_FACTS, attempts: 1 }));
    expect(agentRuns(h)).toHaveLength(2);
    expect(dailyLog(h)).toContain(LINES.noDraft(1));
    expect(dailyLog(h)).toContain(LINES.noDraft(2));
    expect(runsJsonl(h)).toMatchObject([{ attempts: 2, repairs: 0, outcome: "published_data_only", error_code: "E_AGENT", trigger: "schedule" }]);
    expect(summary(h).split("\n")[0]).toMatch(new RegExp(`^\\*\\*Unveiling Tracker ${D} · data-only edition, published \\d\\d:\\d\\d\\*\\* \\(E_AGENT\\)$`));
    for (const f of [`${D}.daily.log`, `${D}.context.json`]) expect(fs.existsSync(path.join(h.root, "needs-review", D, f)), f).toBe(true);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D2b the retry takes attempt 2's budget and its own session; the run's counts add the attempts", async () => {
    const h = harness({ start: "03:30" });
    h.fakeAgent({ mode: "ok", attemptModes: ["nodraft", "ok"], draft: pipelineDraft(), fetches: pipelineUrls() });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const runs = statusOn(h)!.runs;
    expect(runs.map((r) => [r.trigger, r.outcome, r.error_code, r.attempt])).toEqual([
      ["schedule", "published_data_only", "E_AGENT", 1], ["retry", "published_full", null, 2],
    ]);
    expect(vi.mocked(runAgent)).toHaveBeenCalledTimes(2);
    const o1 = vi.mocked(runAgent).mock.calls[0]![2]!;
    const o2 = vi.mocked(runAgent).mock.calls[1]![2]!;
    near(o1.timeoutMs!, 19 * MIN, 30_000);
    near(o2.timeoutMs!, 30 * MIN, 30_000);
    expect(o1.sessionId).not.toBe(o2.sessionId);
    expect(o2.transcriptFile).toBe(path.join(h.root, "logs", `${D}.agent-2.jsonl`));
    expect(runsJsonl(h)).toMatchObject([{ attempts: 2, outcome: "published_full", edition: "full" }]);
    expect(stageOf(runs[1]!, "data_only").note).toBe(NOTES.reusedFrom(runs[0]!.run_id));
    expect(stageOf(runs[1]!, "publish").status).toBe("ok");
    expect(runs[1]!.full_published_at).not.toBeNull();
    expect(runs[1]!.data_only_published_at).toBeNull();
    expectContentOnly(h);
  }, TIMEOUT);

  it("D69 a retry is refused for want of time when attempt 2's own budget is under 10 minutes, even though attempt 1's was not", async () => {
    // With zh_start_by moved to 04:20 (and the retry cutoff to 04:18, issue_start_by between them at 04:19), a 03:52 start gives attempt 1 12 minutes (04:20 - 03:52 - 16) but
    // attempt 2 only 9 (04:25 - 03:52 - 14 - 10): the retry's own budget decides.
    const h = harness({
      start: "03:52",
      seed: (x) => {
        seedBeforeD(x);
        const file = path.join(x.root, "config", "run.json");
        const j = JSON.parse(fs.readFileSync(file, "utf8")) as { schedule: Record<string, string> };
        j.schedule.zh_start_by = "04:20";
        j.schedule.issue_start_by = "04:19";
        j.schedule.retry_cutoff = "04:18";
        fs.writeFileSync(file, `${JSON.stringify(j, null, 2)}\n`);
      },
    });
    h.fakeAgent({ mode: "nodraft" });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    near(vi.mocked(runAgent).mock.calls[0]![2]!.timeoutMs!, 12 * MIN, 30_000);
    expect(agentRuns(h)).toHaveLength(1);
    expect(statusOn(h)!.runs).toHaveLength(1);
    expect(dailyLog(h)).toContain(LINES.noRetry("too_little_time", "04:18"));
    expect(runsJsonl(h)).toMatchObject([{ attempts: 1, outcome: "published_data_only", error_code: "E_AGENT" }]);
  }, TIMEOUT);

  it("D70 a retry opened in the same second as the run's start gets the next second's id", async () => {
    const h = harness();
    h.fakeAgent({ mode: "ok", attemptModes: ["nodraft", "ok"], draft: pipelineDraft(), fetches: pipelineUrls() });
    const frozen = at(D, "03:20");
    expect(await run(h, ["--trigger", "schedule"], { now: () => frozen })).toBe(0);
    expect(statusOn(h)!.runs.map((r) => r.run_id)).toEqual(["20261014-032000", "20261014-032001"]);
  }, TIMEOUT);

  it("D71 a dry run whose retry succeeds ends with no error code: the first attempt's failure is not carried over", async () => {
    const h = harness({ start: "03:30" });
    h.fakeAgent({ mode: "ok", attemptModes: ["nodraft", "ok"], draft: pipelineDraft(), fetches: pipelineUrls() });
    expect(await run(h, ["--dry-run", "--trigger", "schedule"])).toBe(0);
    expect(summary(h).split("\n")[0]).toBe(`**Unveiling Tracker ${D} · dry run (full edition)**`);
    expect(runsJsonl(h)).toMatchObject([{ outcome: "dry_run", error_code: null, attempts: 2 }]);
    expect(vi.mocked(runAgent)).toHaveBeenCalledTimes(2);
    // The retry record closes the first attempt against the dry-run copy's brief (the data-only edition), not against content/ (which holds none).
    const copy = StatusFile.parse(JSON.parse(fs.readFileSync(path.join(runPaths(h.root, D).dryRunCopy, "status", `${D}.json`), "utf8")));
    expect(copy.runs.map((r) => [r.trigger, r.edition])).toEqual([["dry_run", "data_only"], ["retry", "full"]]);
  }, TIMEOUT);

  it("D72 a retry's own status commit that cannot be pushed is noted for the chat, and the run goes on to publish", async () => {
    const real = await vi.importActual<typeof import("../scripts/publish")>("../scripts/publish");
    const h = harness({ start: "03:30" });
    h.fakeAgent({ mode: "ok", attemptModes: ["nodraft", "ok"], draft: pipelineDraft(), fetches: pipelineUrls() });
    // The start record goes through, the retry's record does not, the closing record does.
    vi.mocked(publishStatus).mockImplementationOnce(real.publishStatus).mockRejectedValueOnce(new Error("retry status push refused"));
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(dailyLog(h)).toContain("retry status push refused");
    expect(vi.mocked(publishStatus).mock.calls.map((c) => c[0].event.kind)).toEqual(["started", "retry", "finished"]);
    expect(summary(h)).toContain(CHAT_NOTES.statusNotSaved);
    expect(briefOn(h)!.edition).toBe("full");
  }, TIMEOUT);

  it("D73 the context's deadline is the attempt's end less the 5 minutes kept back: 03:44 for a 03:20 start", async () => {
    const h = harness();
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const ctx = JSON.parse(fs.readFileSync(path.join(h.root, "logs", `${D}.context.json`), "utf8")) as { deadline: string };
    expect(ctx.deadline).toBe(`${D}T03:44:00+08:00`);
    // The agent reads its own copy (CONTEXT_PATH, drafts/context.json): the same bytes the validator was given.
    expect(fs.readFileSync(path.join(h.root, "drafts", "context.json"), "utf8")).toBe(fs.readFileSync(path.join(h.root, "logs", `${D}.context.json`), "utf8"));
  }, TIMEOUT);

  it("D84 a snapshot round that would start inside the last 4 minutes before the hard stop is not started", async () => {
    const h = harness({ start: "10:15" });
    okAgent(h, "2026-10-14T10:20:00+08:00");
    const call = vi.mocked(runAgent).getMockImplementation()!;
    vi.mocked(runAgent).mockImplementationOnce(async (...args) => {
      const r = await call(...args);
      h.clock.set(at(D, "10:57"));
      return r;
    });
    expect(await run(h, ["--trigger", "manual", "--no-deadline"])).toBe(3);
    expect(dailyLog(h)).toContain("URLs not started before the round's deadline");
    expect(runsJsonl(h)).toMatchObject([{ outcome: "published_data_only", error_code: "E_VALIDATION", repairs: 0 }]);
    // Three minutes from the hard stop there is no time for a repair round: the one agent call is the first.
    expect(agentRuns(h)).toHaveLength(1);
  }, TIMEOUT);

  it("D85 a run that only resumes a late data-only edition is not itself late: the record's late flag follows what this run published", async () => {
    const h = harness({ start: "08:30" });
    okAgent(h);
    expect(await run(h, ["--trigger", "manual", "--data-only"])).toBe(3);
    expect(statusOn(h)!.runs[0]!.late).toBe(true);
    h.clock.set(h.clock() + 2 * MIN);
    expect(await run(h, ["--trigger", "manual"])).toBe(3);
    const last = statusOn(h)!.runs.at(-1)!;
    expect(stageOf(last, "data_only").status).toBe("skipped");
    expect(last.late).toBe(false);
    expect(briefOn(h)).not.toBeNull();
    expect((JSON.parse(h.remoteFile(`content/briefs/${D}.json`)!) as { late: boolean }).late).toBe(true);
  }, TIMEOUT);

  it("D3 an agent that is not signed in gives E_AUTH after one attempt", async () => {
    const h = harness();
    h.fakeAgent({ mode: "auth" });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]!.outcome).toBe("published_data_only");
    expect(r[0]!.error_code).toBe("E_AUTH");
    expect(stageOf(r[0]!, "draft").status).toBe("failed");
    expect(agentRuns(h)).toHaveLength(1);
    expect(dailyLog(h)).toContain(LINES.noRetry("not_retryable", "03:50"));
    expect(summary(h).split("\n")[0]).toContain("(E_AUTH)");
    expectContentOnly(h);
  }, TIMEOUT);

  it("D4 no keychain token gives E_AUTH at preflight; the data-only edition still publishes, exit 3", async () => {
    const h = harness();
    okAgent(h);
    h.token(null);
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const r = statusOn(h)!.runs[0]!;
    expect(r.outcome).toBe("published_data_only");
    expect(r.error_code).toBe("E_AUTH");
    expect(stageOf(r, "preflight").status).toBe("degraded");
    expect(stageOf(r, "preflight").note).toContain(NOTES.failure("E_AUTH", NO_FACTS));
    for (const st of ["draft", "validate", "publish"]) {
      expect(stageOf(r, st).status).toBe("skipped");
      expect(stageOf(r, st).note).toBe(NOTES.notRun("cli"));
    }
    expect(briefOn(h)!.edition).toBe("data_only");
    expect(agentRuns(h)).toEqual([]);
    expect(vi.mocked(runAgent)).not.toHaveBeenCalled();
    expect(subjects(h)).toHaveLength(3);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D4b a missing agent CLI gives E_CLI at preflight, with the same data-only edition", async () => {
    const h = harness();
    okAgent(h);
    h.env.UT_CLAUDE_BIN = path.join(h.base, "bin", "no-such-claude");
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const r = statusOn(h)!.runs[0]!;
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_CLI" });
    expect(stageOf(r, "preflight").status).toBe("degraded");
    expect(stageOf(r, "draft").note).toBe(NOTES.notRun("cli"));
    expect(dailyLog(h)).not.toContain("Agent CLI ");
    expect(summary(h).split("\n")[0]).toContain("(E_CLI)");
    expectContentOnly(h);
  }, TIMEOUT);

  it("D5 an agent whose tools break the sandbox is stopped: E_SANDBOX, no retry", async () => {
    const h = harness();
    h.fakeAgent({ mode: "mcp" });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]!.error_code).toBe("E_SANDBOX");
    expect(agentRuns(h)).toHaveLength(1);
    expect(dailyLog(h)).toMatch(/Attempt 1: agent was stopped · /);
    expect(dailyLog(h)).toContain(LINES.noRetry("not_retryable", "03:50"));
    expectContentOnly(h);
  }, TIMEOUT);

  it("D6 an invalid draft repaired on --resume is published with repair_rounds 1", async () => {
    const h = harness();
    h.fakeAgent({ mode: "repair", invalidDraft: pipelineInvalidDraft(), repair: pipelineDraft(), fetches: pipelineUrls() });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]!.outcome).toBe("published_full");
    expect(r[0]!.budgets.repair_rounds).toBe(1);
    const calls = agentRuns(h);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.argv).toContain("--resume");
    const log = dailyLog(h);
    expect(log).toContain(LINES.validation(1, 1, 0, 0));
    expect(log).toContain(LINES.repair(1, 1, 1, 0, ["HYPE_WORDS"]));
    expect(log).toContain(LINES.validation(1, 0, 0, 0));
    expect(fs.existsSync(path.join(h.root, "logs", `${D}.agent-1-repair-1.jsonl`))).toBe(true);
    // The repair call resumes the first call's session, with the repair budget: 6 minutes this early.
    const first = vi.mocked(runAgent).mock.calls[0]![2]!;
    const second = vi.mocked(runAgent).mock.calls[1]![2]!;
    expect(second.resume).toBe(first.sessionId);
    expect(second.sessionId).toBeUndefined();
    near(second.timeoutMs!, 6 * MIN, 1_000);
    expect(second.transcriptFile).toBe(path.join(h.root, "logs", `${D}.agent-1-repair-1.jsonl`));
    expect(runsJsonl(h)).toMatchObject([{ attempts: 1, repairs: 1 }]);
    expect(subjects(h)).toHaveLength(4);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D6b the record's agent time adds the first call and its repair round", async () => {
    const h = harness();
    h.fakeAgent({ mode: "repair", invalidDraft: pipelineInvalidDraft(), repair: pipelineDraft(), fetches: pipelineUrls(), delayMs: 1_500 });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const r = statusOn(h)!.runs[0]!;
    expect(r.budgets.repair_rounds).toBe(1);
    expect(r.budgets.agent_seconds).toBeGreaterThanOrEqual(3);
    expect(r.budgets.agent_seconds).toBeLessThan(10);
  }, TIMEOUT);

  it("D7 the usage limit stops the agent: E_LIMIT, no retry", async () => {
    const h = harness();
    h.fakeAgent({ mode: "limit" });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]!.error_code).toBe("E_LIMIT");
    expect(r[0]!.budgets.usage).toEqual({ window: "five_hour", utilization: 1 });
    expect(agentRuns(h)).toHaveLength(1);
    expect(dailyLog(h)).toContain(LINES.noRetry("not_retryable", "03:50"));
    expectContentOnly(h);
  }, TIMEOUT);

  it("D36 a repair round stopped by the usage limit, the sandbox or a lost sign-in ends the attempt with that code: no second repair, no retry", async () => {
    for (const [resumeMode, code] of [["limit", "E_LIMIT"], ["mcp", "E_SANDBOX"], ["auth", "E_AUTH"]] as const) {
      const h = harness();
      h.fakeAgent({ mode: "repair", resumeMode, invalidDraft: pipelineInvalidDraft(), repair: pipelineDraft(), fetches: pipelineUrls() });
      expect(await run(h, ["--trigger", "schedule"]), code).toBe(3);
      const r = statusOn(h)!.runs;
      expect(r, code).toHaveLength(1);
      expect(r[0]).toMatchObject({ outcome: "published_data_only", error_code: code });
      expect(r[0]!.budgets.repair_rounds).toBe(1);
      expect(stageOf(r[0]!, "validate").status).toBe("failed");
      expect(stageOf(r[0]!, "publish").status).toBe("skipped");
      const calls = agentRuns(h);
      expect(calls).toHaveLength(2);
      expect(calls[1]!.argv).toContain("--resume");
      const log = dailyLog(h);
      expect(log).toContain(LINES.repair(1, 1, 1, 0, ["HYPE_WORDS"]));
      expect(log).toMatch(resumeMode === "mcp" ? /Attempt 1: repair 1: agent was stopped · / : /Attempt 1: repair 1: agent (exited|was stopped)/);
      expect(log).not.toContain("repair 2");
      expect(log).not.toContain("Attempt 2");
      expect(log).toContain(LINES.noRetry("not_retryable", "03:50"));
      if (resumeMode === "limit") expect(r[0]!.budgets.usage).toEqual({ window: "five_hour", utilization: 1 });
      expect(summary(h).split("\n")[0]).toContain(`(${code})`);
      expect(briefOn(h)!.edition).toBe("data_only");
      expectContentOnly(h);
      drop(h);
    }
  }, TIMEOUT);

  it("D37 a retry that fails before validating: the failed format lists no issues of attempt 1's draft", async () => {
    const h = harness();
    h.pushes("reject-briefs");
    h.fakeAgent({ mode: "repair", attemptModes: ["repair", "nodraft"], invalidDraft: pipelineInvalidDraft(), repair: pipelineInvalidDraft(), fetches: pipelineUrls() });
    expect(await run(h, ["--trigger", "schedule"])).toBe(1);
    const runs = statusOn(h)!.runs;
    expect(runs.map((r) => [r.trigger, r.outcome, r.error_code])).toEqual([["schedule", "failed", "E_VALIDATION"], ["retry", "failed", "E_AGENT"]]);
    const lines = summary(h).split("\n");
    expect(lines[0]).toBe(`**Unveiling Tracker ${D} · failed** (E_AGENT)`);
    expect(lines).not.toContain("First errors:");
    expect(lines.some((l) => l.includes("HYPE_WORDS"))).toBe(false);
    expect(briefOn(h)).toBeNull();
    expect(runs[0]!.validation).toMatchObject({ errors: 1, codes: ["HYPE_WORDS"] });
    expectContentOnly(h);
  }, TIMEOUT);

  it("D37b an invalid draft that two repairs do not fix ends E_VALIDATION with the issues listed, after a retry that is also invalid", async () => {
    const h = harness();
    h.fakeAgent({ mode: "repair", invalidDraft: pipelineInvalidDraft(), repair: pipelineInvalidDraft(), fetches: pipelineUrls() });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const runs = statusOn(h)!.runs;
    expect(runs.map((r) => [r.trigger, r.outcome, r.error_code, r.budgets.repair_rounds])).toEqual([
      ["schedule", "published_data_only", "E_VALIDATION", 2], ["retry", "published_data_only", "E_VALIDATION", 2],
    ]);
    expect(stageOf(runs[1]!, "validate").status).toBe("failed");
    const lines = summary(h).split("\n");
    expect(lines[0]).toMatch(/\(E_VALIDATION\)$/);
    expect(lines).toContain("What happened: The draft still had 1 validation error after 4 repairs and 2 attempts.");
    expect(lines.some((l) => l.includes("rerun from"))).toBe(true);
    expect(runsJsonl(h)).toMatchObject([{ attempts: 2, repairs: 4, error_code: "E_VALIDATION" }]);
    expect(agentRuns(h)).toHaveLength(6);
    expect(fs.existsSync(path.join(h.root, "needs-review", D, `${D}.validation.json`))).toBe(true);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D37c a run that ends E_VALIDATION with nothing published lists the last attempt's issues, each with its path", async () => {
    const h = harness();
    h.pushes("reject-briefs");
    h.fakeAgent({ mode: "repair", invalidDraft: pipelineInvalidDraft(), repair: pipelineInvalidDraft(), fetches: pipelineUrls() });
    expect(await run(h, ["--trigger", "schedule"])).toBe(1);
    const lines = summary(h).split("\n");
    expect(lines[0]).toBe(`**Unveiling Tracker ${D} · failed** (E_VALIDATION)`);
    expect(lines).toContain("First errors:");
    expect(lines).toContain("- HYPE_WORDS at new_findings[1].explainer.found");
    expectContentOnly(h);
  }, TIMEOUT);

  it("D76 stage 8 is whatever Deps.zhSeam returns: its status and its record land on the run, and it is given the day's facts (--no-zh included)", async () => {
    const seen: ZhSeamInput[] = [];
    const zh = { attempted: true, repair_rounds: 1, strings: 9, backlog: 2, outcome: "ok" } as const;
    const zhSeam = async (i: ZhSeamInput): Promise<ZhSeamResult> => {
      seen.push(i);
      return { status: "ok", zh } as unknown as ZhSeamResult;
    };
    const h = harness();
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"], { zhSeam })).toBe(0);
    const r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "zh").status).toBe("ok");
    expect(r.zh).toEqual(zh);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ date: D, noZh: false, validDraft: true, zhStartBy: at(D, "04:05"), hardStop: at(D, "04:25") });
    expect(seen[0]!.now).toBeGreaterThanOrEqual(at(D, "03:20"));
    drop(h);

    const g = harness();
    okAgent(g);
    expect(await run(g, ["--trigger", "schedule", "--no-zh"], { zhSeam })).toBe(0);
    expect(seen).toHaveLength(2);
    expect(seen[1]).toMatchObject({ noZh: true, validDraft: true });
  }, TIMEOUT);

  it("D46 attempt 1 uses both repairs and fails, and attempt 2 is repaired to valid and publishes the full edition", async () => {
    const h = harness();
    h.fakeAgent({ mode: "repair", invalidDraft: pipelineInvalidDraft(), repairs: [pipelineInvalidDraft(), pipelineInvalidDraft(), pipelineDraft()], fetches: pipelineUrls() });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const runs = statusOn(h)!.runs;
    expect(runs.map((r) => [r.trigger, r.attempt, r.outcome, r.error_code, r.budgets.repair_rounds])).toEqual([
      ["schedule", 1, "published_data_only", "E_VALIDATION", 2],
      ["retry", 2, "published_full", null, 1],
    ]);
    const calls = agentRuns(h);
    expect(calls.map((c) => (c.argv.includes("--resume") ? "resume" : "new"))).toEqual(["new", "resume", "resume", "new", "resume"]);
    const log = dailyLog(h);
    expect(log).toContain(LINES.repair(1, 1, 1, 0, ["HYPE_WORDS"]));
    expect(log).toContain(LINES.repair(1, 2, 1, 0, ["HYPE_WORDS"]));
    expect(log).toContain(LINES.repair(2, 1, 1, 0, ["HYPE_WORDS"]));
    expect(log).not.toContain("Attempt 2: repair 2");
    expect(fs.existsSync(path.join(h.root, "logs", `${D}.agent-2-repair-1.jsonl`))).toBe(true);
    expect(briefOn(h)!.edition).toBe("full");
    expect(summary(h)).toMatch(new RegExp(`^Unveiling Tracker ${D} · Filed 4: `));
    expect(runsJsonl(h).at(-1)).toMatchObject({ outcome: "published_full", attempts: 2, repairs: 3, error_code: null });
    expectContentOnly(h);
  }, TIMEOUT);

  it("D38 a start at 03:55 leaves too little time for attempt 1: E_TIMEOUT with the cutoff line, the data-only edition stands", async () => {
    const h = harness({ start: "03:55" });
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ outcome: "published_data_only", error_code: "E_TIMEOUT" });
    expect(stageOf(r[0]!, "draft")).toMatchObject({ status: "failed" });
    expect(stageOf(r[0]!, "draft").note).toBe(NOTES.failure("E_TIMEOUT", { ...NO_FACTS, attempts: 1 }));
    expect(dailyLog(h)).toContain(LINES.noRetry("cutoff", "03:50"));
    expect(agentRuns(h)).toEqual([]);
    expect(vi.mocked(runAgent)).not.toHaveBeenCalled();
    expect(r[0]!.zh).toMatchObject({ outcome: "not_run" });
    expect(summary(h).split("\n")[0]).toMatch(/\(E_TIMEOUT\)$/);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D38b a start at 03:46 gives attempt 1 attempt 2's budget, and a failed draft is retried while the cutoff has not passed", async () => {
    const h = harness({ start: "03:46" });
    h.fakeAgent({ mode: "nodraft" });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const o = vi.mocked(runAgent).mock.calls[0]![2]!;
    near(o.timeoutMs!, 15 * MIN, 30_000);
    const runs = statusOn(h)!.runs;
    expect(runs.map((r) => r.trigger)).toEqual(["schedule", "retry"]);
    near(vi.mocked(runAgent).mock.calls[1]![2]!.timeoutMs!, 15 * MIN, 30_000);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D38c a retry is not started once the clock is past the retry cutoff: the cutoff line, one record", async () => {
    const h = harness({ start: "03:49" });
    // The fake's call moves the clock past 03:50 before the run looks at the result.
    h.fakeAgent({ mode: "nodraft" });
    const jump = vi.mocked(runAgent).getMockImplementation()!;
    vi.mocked(runAgent).mockImplementationOnce(async (...args) => {
      const r = await jump(...args);
      h.clock.set(at(D, "03:51"));
      return r;
    });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    expect(statusOn(h)!.runs).toHaveLength(1);
    expect(dailyLog(h)).toContain(LINES.noRetry("cutoff", "03:50"));
    expect(agentRuns(h)).toHaveLength(1);
  }, TIMEOUT);

  it("D77 a draft that is valid only after 11:00 is not published: E_TOO_LATE at the publish stage, the data-only edition stands, exit 3", async () => {
    const h = harness({ start: "10:15" });
    okAgent(h, "2026-10-14T10:20:00+08:00");
    // Stage 8 runs after the validation and before the publish stage: the clock passes 11:00 there.
    const zhSeam = async (i: ZhSeamInput): Promise<ZhSeamResult> => {
      h.clock.set(at(D, "11:01"));
      return zhSeamP3(i);
    };
    expect(await run(h, ["--trigger", "manual", "--no-deadline"], { zhSeam })).toBe(3);
    const r = statusOn(h)!.runs[0]!;
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_TOO_LATE" });
    expect(stageOf(r, "validate").status).toBe("ok");
    expect(stageOf(r, "publish").status).toBe("failed");
    expect(vi.mocked(publishFull)).not.toHaveBeenCalled();
    expect(briefOn(h)!.edition).toBe("data_only");
    expect(summary(h).split("\n")[0]).toContain("(E_TOO_LATE)");
  }, TIMEOUT);

  it("D8 a start at 04:35 publishes the data-only edition only", async () => {
    const h = harness({ start: "04:35" });
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const r = statusOn(h)!.runs[0]!;
    expect(r.outcome).toBe("published_data_only");
    expect(r.error_code).toBeNull();
    for (const st of ["draft", "validate", "publish"]) expect(stageOf(r, st)).toMatchObject({ status: "skipped", note: NOTES.startedAfterHardStop("04:25") });
    expect(h.agentCalls()).toEqual([]);
    expect(briefOn(h)!.edition).toBe("data_only");
    expect(subjects(h)).toHaveLength(3);
    expect(summary(h)).toContain("Started after 04:25: no editorial pass today.");
    // The checks that follow still run, against the 11:00 end of a late start.
    expect(r.deploy.triggered).toBe(true);
    expect(stageOf(r, "links").status).toBe("ok");
    const sch = scheduleFor({ date: D, start: at(D, "04:35"), config, noDeadline: false, dryRun: false });
    expect(sch.endLimit).toBe(at(D, "11:00"));
    expect(vi.mocked(checkLinks).mock.calls[0]![0].endLimit).toBe(sch.endLimit);
    expect(vi.mocked(recheckFindings).mock.calls[0]![0].endLimit).toBe(at(D, "11:00"));
    expectContentOnly(h);
  }, TIMEOUT);

  it("D9 a start at 11:05 is skipped with one status: commit", async () => {
    const h = harness({ start: "11:05" });
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const s = subjects(h);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatch(new RegExp(`^status: ${D} · run \\d{8}-\\d{6} finished \\(skipped\\)$`));
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]!.outcome).toBe("skipped");
    expect(stageOf(r[0]!, "preflight").note).toBe(NOTES.tooLate("11:00"));
    expect(stageOf(r[0]!, "preflight")).toMatchObject({ status: "ok", started_at: expect.any(String), ended_at: expect.any(String) });
    expect(h.agentCalls()).toEqual([]);
    expect(briefOn(h)).toBeNull();
    expect(summary(h)).toContain("skipped.**");
    expect(runsJsonl(h)).toMatchObject([{ outcome: "skipped", error_code: null, attempts: 0 }]);
    expect(vi.mocked(collect)).not.toHaveBeenCalled();
    expect(vi.mocked(publishStatus)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(publishStatus).mock.calls[0]![0].event).toEqual({ kind: "finished", outcome: "skipped" });
    expect(fs.existsSync(path.join(h.root, "needs-review", D))).toBe(false);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D52 a start at 02:30 is too early, with and without --no-deadline: skipped, one status: commit, nothing waited for", async () => {
    for (const extra of [[], ["--no-deadline"]]) {
      const h = harness({ start: "02:30" });
      okAgent(h);
      expect(await run(h, ["--trigger", "manual", ...extra])).toBe(0);
      const s = subjects(h);
      expect(s, extra.join(" ")).toHaveLength(1);
      expect(s[0]).toMatch(/ finished \(skipped\)$/);
      const r = statusOn(h)!.runs;
      expect(r).toHaveLength(1);
      expect(r[0]!.outcome).toBe("skipped");
      expect(stageOf(r[0]!, "preflight").note).toBe(NOTES.tooEarly("03:15"));
      expect(h.agentCalls()).toEqual([]);
      expect(briefOn(h)).toBeNull();
      expect(h.waits()).toEqual([]);
      expect(dailyLog(h)).not.toContain("Waiting until");
      expectContentOnly(h);
      drop(h);
    }
  }, TIMEOUT);

  it("D52b --no-deadline at 03:30 would meet the other tracker's run: skipped with its note", async () => {
    const h = harness({ start: "03:30" });
    okAgent(h);
    expect(await run(h, ["--trigger", "manual", "--no-deadline"])).toBe(0);
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]!.outcome).toBe("skipped");
    expect(stageOf(r[0]!, "preflight").note).toBe(NOTES.cyberRun("04:30", "05:30"));
    expect(subjects(h)).toHaveLength(1);
    expect(h.agentCalls()).toEqual([]);
    expect(briefOn(h)).toBeNull();
    expectContentOnly(h);
  }, TIMEOUT);

  it("D52c --no-deadline at 05:40 is a normal run: the hard stop is start + 75 minutes and the full edition publishes", async () => {
    const h = harness({ start: "05:40" });
    okAgent(h);
    expect(await run(h, ["--trigger", "manual", "--no-deadline"])).toBe(0);
    expect(dailyLog(h).split("\n")[0]).toContain("hard stop 06:55; retry cutoff 06:20.");
    const r = statusOn(h)!.runs[0]!;
    expect(r).toMatchObject({ outcome: "published_full", trigger: "manual" });
    const o = vi.mocked(runAgent).mock.calls[0]![2]!;
    near(o.timeoutMs!, 30 * MIN, 1_000);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D53 a start at 03:05 waits until 03:15, then publishes the full edition with a generated_at after the window's end", async () => {
    const h = harness({ start: "03:05" });
    okAgent(h, "2026-10-14T03:30:00+08:00");
    const waited: number[] = [];
    const sleep = async (ms: number) => {
      waited.push(ms);
      h.clock.jump(ms);
    };
    expect(await run(h, ["--trigger", "schedule"], { sleep })).toBe(0);
    expect(waited).toHaveLength(1);
    expect(waited[0]).toBeGreaterThan(9 * MIN);
    expect(waited[0]).toBeLessThanOrEqual(10 * MIN);
    expect(dailyLog(h)).toContain(LINES.waitingForWindow("03:15"));
    expect(parsedLog(h).find((l) => l.kind === "waiting")).toEqual({ kind: "waiting", time: "03:15" });
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]!.outcome).toBe("published_full");
    expect(briefOn(h)!.edition).toBe("full");
    expect(Date.parse(briefOn(h)!.published_at)).toBeGreaterThanOrEqual(at(D, "03:15"));
    const draft = JSON.parse(fs.readFileSync(path.join(h.root, "drafts", `${D}.json`), "utf8")) as { generated_at: string };
    expect(Date.parse(draft.generated_at)).toBeGreaterThanOrEqual(at(D, "03:15"));
    expect(r[0]!.started_at).toMatch(/^2026-10-14T03:05:\d\d\+08:00$/);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D53b a dry run never waits, and a start after 03:15 does not", async () => {
    const h = harness({ start: "03:05" });
    okAgent(h);
    const waited: number[] = [];
    expect(await run(h, ["--dry-run"], { sleep: async (ms) => { waited.push(ms); } })).toBe(0);
    expect(waited).toEqual([]);
    expect(dailyLog(h)).not.toContain("Waiting until");
    drop(h);
    const g = harness({ start: "03:16" });
    okAgent(g, "2026-10-14T03:30:00+08:00");
    const w2: number[] = [];
    expect(await run(g, ["--trigger", "schedule"], { sleep: async (ms) => { w2.push(ms); } })).toBe(0);
    expect(w2).toEqual([]);
  }, TIMEOUT);

  it("D10 D11 D12 a full edition already on GitHub skips the next run; --force replaces it; no data-only commit follows a full one", async () => {
    const h = harness();
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const first = briefOn(h)!;
    expect(first.edition).toBe("full");

    // D10: a second morning run is skipped, with exactly one status: commit.
    h.clock.set(h.clock() + 2 * MIN);
    expect(await run(h, ["--trigger", "manual"])).toBe(0);
    let s = subjects(h);
    expect(s).toHaveLength(5);
    expect(s[4]).toMatch(/ finished \(skipped\)$/);
    let runs = statusOn(h)!.runs;
    expect(runs.at(-1)!.outcome).toBe("skipped");
    expect(runs.at(-1)!.trigger).toBe("manual");
    expect(stageOf(runs.at(-1)!, "preflight").note).toMatch(/^The full edition was already published at \d\d:\d\d\.$/);
    expect(agentRuns(h)).toHaveLength(1);

    // D11: --force drafts again and replaces the edition. The first run stored the correction that answered JL's report, so the context
    // no longer lists that report and the new draft leaves the correction out.
    h.clock.set(h.clock() + 2 * MIN);
    const again = pipelineDraft();
    again.corrections = [];
    h.fakeAgent({ mode: "ok", draft: again, fetches: pipelineUrls() });
    expect(await run(h, ["--trigger", "manual", "--force"])).toBe(0);
    // The correction the first run stored for JL's report stays stored; only the replacement brief does not list it again.
    const stored = JSON.parse(h.remoteFile("content/corrections.json")!) as { corrections: { report_id: string | null }[] };
    expect(stored.corrections.filter((c) => c.report_id === "R-0001")).toHaveLength(1);
    s = subjects(h);
    expect(s).toHaveLength(8);
    expect(s[5]).toMatch(/ started$/);
    expect(s[6]).toBe(`edition: ${D} (full, English-only)`);
    expect(s[7]).toMatch(/ finished \(published_full\)$/);
    runs = statusOn(h)!.runs;
    const forced = runs.at(-1)!;
    expect(forced.outcome).toBe("published_full");
    expect(stageOf(forced, "data_only").status).toBe("skipped");
    expect(stageOf(forced, "metrics").note).toBe(NOTES.reusedMetrics(D));
    expect(stageOf(forced, "publish").note).toBe(NOTES.replaced(first.published_at.slice(11, 16)));
    const second = briefOn(h)!;
    expect(second.published_at).not.toBe(first.published_at);
    expect(forced.data_only_published_at).toBeNull();
    expect(agentRuns(h)).toHaveLength(2);
    expect(vi.mocked(publishFull).mock.calls.at(-1)![0].force).toBe(true);
    expect(vi.mocked(runMetrics)).toHaveBeenCalledTimes(1);

    // D12: after the first full edition, no data-only commit ever lands.
    const firstFull = s.findIndex((x) => x.startsWith(`edition: ${D}`));
    expect(s.slice(firstFull).filter((x) => x === `data-only: ${D}`)).toEqual([]);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D34 --data-only --force after a full edition is skipped as already published: exit 0, one status: commit, the edition untouched", async () => {
    const h = harness();
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const before = h.remoteFile(`content/briefs/${D}.json`);
    h.clock.set(h.clock() + 2 * MIN);
    expect(await run(h, ["--trigger", "manual", "--data-only", "--force"])).toBe(0);
    const s = subjects(h);
    expect(s).toHaveLength(5);
    expect(s[4]).toMatch(/ finished \(skipped\)$/);
    const last = statusOn(h)!.runs.at(-1)!;
    expect(last).toMatchObject({ outcome: "skipped", error_code: null });
    expect(stageOf(last, "preflight").note).toMatch(/^The full edition was already published at \d\d:\d\d\.$/);
    expect(h.remoteFile(`content/briefs/${D}.json`)).toBe(before);
    expect(runsJsonl(h).at(-1)).toMatchObject({ outcome: "skipped", error_code: null });
    expect(fs.existsSync(path.join(h.root, "needs-review", D))).toBe(false);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D34b --data-only publishes the data-only edition and stops: exit 3, the editorial stages skipped with the request noted, no agent", async () => {
    const h = harness();
    okAgent(h);
    expect(await run(h, ["--trigger", "manual", "--data-only"])).toBe(3);
    const r = statusOn(h)!.runs[0]!;
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: null, trigger: "manual", edition: "data_only" });
    for (const st of ["draft", "validate", "publish"]) expect(stageOf(r, st)).toMatchObject({ status: "skipped", note: NOTES.dataOnlyRequested });
    expect(r.zh).toBeNull();
    expect(h.agentCalls()).toEqual([]);
    expect(subjects(h)).toHaveLength(3);
    expect(summary(h)).toContain("Data-only run requested (--data-only).");
    // A --data-only start does not look for the CLI or the token: no "Agent CLI" line.
    expect(dailyLog(h)).not.toContain("Agent CLI ");
    expectContentOnly(h);
  }, TIMEOUT);

  it("D34c a morning that resumes a data-only edition already on GitHub does not publish another: the stage is skipped with the time it has been up", async () => {
    const h = harness();
    h.fakeAgent({ mode: "nodraft" });
    expect(await run(h, ["--trigger", "manual", "--data-only"])).toBe(3);
    const upAt = briefOn(h)!.published_at.slice(11, 16);
    okAgent(h);
    h.clock.set(h.clock() + 2 * MIN);
    expect(await run(h, ["--trigger", "manual"])).toBe(0);
    const runs = statusOn(h)!.runs;
    const last = runs.at(-1)!;
    expect(last.outcome).toBe("published_full");
    expect(stageOf(last, "data_only")).toMatchObject({ status: "skipped", note: NOTES.dataOnlyUpSince(upAt) });
    expect(subjects(h).filter((x) => x === `data-only: ${D}`)).toHaveLength(1);
    expect(vi.mocked(publishDataOnly)).toHaveBeenCalledTimes(1);
    expect(runsJsonl(h).at(-1)).toMatchObject({ outcome: "published_full", attempts: 1 });
    expect(briefOn(h)!.edition).toBe("full");
    expectContentOnly(h);
  }, TIMEOUT);

  it("D34d a morning that resumes a data-only edition and then fails to draft pushes no brief: its deploy check says it triggered nothing", async () => {
    const h = harness();
    h.fakeAgent({ mode: "nodraft" });
    expect(await run(h, ["--trigger", "manual", "--data-only"])).toBe(3);
    h.clock.set(h.clock() + 2 * MIN);
    expect(await run(h, ["--trigger", "manual"])).toBe(3);
    const last = statusOn(h)!.runs.at(-1)!;
    expect(last.outcome).toBe("published_data_only");
    expect(stageOf(last, "data_only").status).toBe("skipped");
    expect(last.deploy).toMatchObject({ triggered: false });
    expect(briefOn(h)!.edition).toBe("data_only");
  }, TIMEOUT);

  it("D13 rejected pushes at the start give E_PUSH and nothing else is tried", async () => {
    const h = harness();
    okAgent(h);
    h.pushes("reject");
    expect(await run(h, ["--trigger", "schedule"])).toBe(1);
    expect(h.remoteLog()).toEqual([]);
    expect(agentRuns(h)).toEqual([]);
    expect(fs.existsSync(path.join(h.root, "packs", `${D}.json`))).toBe(false);
    expect(vi.mocked(collect)).not.toHaveBeenCalled();
    expect(summary(h).split("\n")[0]).toBe(`**Unveiling Tracker ${D} · failed** (E_PUSH)`);
    expect(runsJsonl(h)).toMatchObject([{ outcome: "failed", error_code: "E_PUSH", attempts: 0 }]);
    expect(fs.existsSync(path.join(h.root, "needs-review", D, `${D}.daily.log`))).toBe(true);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D14 rejected pushes after the data-only commit give E_PUBLISH and exit 3", async () => {
    const h = harness();
    h.fakeAgent({ mode: "ok", draft: pipelineDraft(), fetches: pipelineUrls(), touch: [path.join(h.base, "reject-pushes")] });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const s = subjects(h);
    expect(s).toHaveLength(2);
    expect(s[1]).toBe(`data-only: ${D}`);
    expect(briefOn(h)!.edition).toBe("data_only");
    expect(summary(h).split("\n")[0]).toContain("(E_PUBLISH)");
    expect(summary(h)).toContain("status not saved");
    expect(fs.existsSync(path.join(h.root, "needs-review", D, `${D}.json`))).toBe(true);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D15 rejected brief commits after the data-only commit give E_PUBLISH; the final status commit lands and records data_only", async () => {
    const h = harness();
    h.fakeAgent({ mode: "ok", draft: pipelineDraft(), fetches: pipelineUrls(), touch: [path.join(h.base, "reject-briefs")] });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const s = subjects(h);
    expect(s).toHaveLength(3);
    expect(s[1]).toBe(`data-only: ${D}`);
    expect(s[2]).toMatch(/ finished \(published_data_only\)$/);
    expect(briefOn(h)!.edition).toBe("data_only");
    const r = statusOn(h)!.runs[0]!;
    expect(r.outcome).toBe("published_data_only");
    expect(r.error_code).toBe("E_PUBLISH");
    expect(r.edition).toBe("data_only");
    expect(r.full_published_at).toBeNull();
    expect(stageOf(r, "publish").status).toBe("failed");
    expect(stageOf(r, "publish").note).toBe(NOTES.failure("E_PUBLISH", { ...NO_FACTS, attempts: 1 }));
    expect(summary(h).split("\n")[0]).toContain("(E_PUBLISH)");
    expectContentOnly(h);
  }, TIMEOUT);

  it("D16 a 10:58 start with reject-briefs: the data-only stage fails with E_DATA_ONLY and only status: commits land", async () => {
    const h = harness({ start: "10:58" });
    okAgent(h);
    h.pushes("reject-briefs");
    expect(await run(h, ["--trigger", "schedule"])).toBe(1);
    const s = subjects(h);
    expect(s).toHaveLength(2);
    expect(s[0]).toMatch(/ started$/);
    expect(s[1]).toMatch(/ finished \(failed\)$/);
    for (const x of s) expect(x).toMatch(/^status: /);
    expect(briefOn(h)).toBeNull();
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]!.outcome).toBe("failed");
    expect(r[0]!.error_code).toBe("E_DATA_ONLY");
    expect(stageOf(r[0]!, "data_only")).toMatchObject({ status: "failed", note: NOTES.dataOnlyFailed });
    expect(stageOf(r[0]!, "recheck")).toMatchObject({ status: "skipped", note: NOTES.tooLittleTime("11:00") });
    expect(stageOf(r[0]!, "links")).toMatchObject({ status: "skipped", note: NOTES.tooLittleTime("11:00") });
    for (const st of ["draft", "validate", "publish"]) expect(stageOf(r[0]!, st).note).toBe(NOTES.startedAfterHardStop("04:25"));
    expect(h.agentCalls()).toEqual([]);
    expect(vi.mocked(recheckFindings)).not.toHaveBeenCalled();
    expect(vi.mocked(checkLinks)).not.toHaveBeenCalled();
    expect(summary(h).split("\n")[0]).toBe(`**Unveiling Tracker ${D} · failed** (E_DATA_ONLY)`);
    expect(runsJsonl(h)).toMatchObject([{ outcome: "failed", error_code: "E_DATA_ONLY" }]);
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expectContentOnly(h);
  }, TIMEOUT);

  it("D39 a start at 10:59:57 whose start record lands after 11:00: the data-only stage is skipped as too late, E_TOO_LATE, exit 1", async () => {
    const h = harness({ start: "10:59" });
    okAgent(h);
    h.pushes({ slowSeconds: 4 });
    h.clock.set(at(D, "10:59") + 57_000);
    expect(await run(h, ["--trigger", "manual"])).toBe(1);
    const s = subjects(h);
    expect(s).toEqual([expect.stringMatching(/ started$/), expect.stringMatching(/ finished \(failed\)$/)]);
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ outcome: "failed", error_code: "E_TOO_LATE" });
    expect(stageOf(r[0]!, "data_only")).toMatchObject({ status: "skipped", note: NOTES.tooLate("11:00") });
    expect(summary(h).split("\n")[0]).toBe(`**Unveiling Tracker ${D} · failed** (E_TOO_LATE)`);
    expect(summary(h)).not.toContain("unexpected error");
    expect(briefOn(h)).toBeNull();
    expect(h.agentCalls()).toEqual([]);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D17 --dry-run on a feature branch with an uncommitted file: no commit or branch change, exit 0, the copy and its mirror", async () => {
    const h = harness();
    okAgent(h);
    h.git("checkout", "-q", "-b", "feature");
    const head = h.git("rev-parse", "HEAD");
    fs.writeFileSync(path.join(h.root, "notes.txt"), "an uncommitted file\n");
    expect(await run(h, ["--dry-run"])).toBe(0);
    expect(h.remoteLog()).toEqual([]);
    expect(h.git("rev-parse", "--abbrev-ref", "HEAD")).toBe("feature");
    expect(h.git("rev-parse", "HEAD")).toBe(head);
    expect(h.git("status", "--porcelain")).toBe("?? notes.txt");
    expect(fs.existsSync(path.join(h.root, "content", "briefs", `${D}.json`))).toBe(false);
    const P = runPaths(h.root, D);
    const mirror = fs.readFileSync(P.statusMirror, "utf8");
    expect(fs.readFileSync(path.join(P.dryRunCopy, "status", `${D}.json`), "utf8")).toBe(mirror);
    const runs = StatusFile.parse(JSON.parse(mirror)).runs;
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ trigger: "dry_run", outcome: "dry_run", error_code: null, edition: "full" });
    expect(stageOf(runs[0]!, "preflight").note).toContain(NOTES.dryRunTree);
    for (const st of ["deploy", "links"]) expect(stageOf(runs[0]!, st)).toMatchObject({ status: "skipped", note: NOTES.notInDryRun });
    const b = Brief.parse(JSON.parse(fs.readFileSync(path.join(P.dryRunCopy, "briefs", `${D}.json`), "utf8")));
    expect(b.edition).toBe("full");
    expect(runs[0]!.data_only_published_at).not.toBeNull();
    expect(runs[0]!.full_published_at).toBe(b.published_at);
    expect(validateAll(P.dryRunCopy, { publishing: D, config: loadConfig(path.join(h.root, "config")) }).errors).toEqual([]);
    expect(dailyLog(h)).toContain(LINES.dryRunComplete(D));
    expect(summary(h).split("\n")[0]).toBe(`**Unveiling Tracker ${D} · dry run (full edition)**`);
    expect(runsJsonl(h)).toMatchObject([{ trigger: "dry_run", outcome: "dry_run" }]);
    expect(fs.existsSync(P.needsReview)).toBe(false);
    expect(fs.existsSync(P.reply)).toBe(false);
    // What a dry run is given: no report intake, no state written by the re-check, a fixture-feed collect, and a first publish that makes the copy.
    expect(vi.mocked(intakeReports)).not.toHaveBeenCalled();
    expect(vi.mocked(recheckFindings).mock.calls[0]![0].writeState).toBe(false);
    expect(vi.mocked(collect).mock.calls[0]![0].fixtureOk).toBe(true);
    expect(vi.mocked(publishStatus).mock.calls[0]![0]).toMatchObject({ dryRun: true, freshCopy: true });
    expect(vi.mocked(publishDataOnly).mock.calls[0]![0]).toMatchObject({ dryRun: true, freshCopy: false });
    const full = vi.mocked(publishFull).mock.calls[0]![0];
    expect(full).toMatchObject({ dryRun: true, force: true, freshCopy: false });
    expect(full.deadline).toBe(Number.POSITIVE_INFINITY);
    expect(vi.mocked(waitForEdition)).not.toHaveBeenCalled();
    expect(vi.mocked(checkLinks)).not.toHaveBeenCalled();
  }, TIMEOUT);

  it("D47 --dry-run that ends E_VALIDATION: the summary's next step names the dry run's files, with no rerun command or needs-review path", async () => {
    const h = harness();
    h.fakeAgent({ mode: "repair", invalidDraft: pipelineInvalidDraft(), repair: pipelineInvalidDraft(), fetches: pipelineUrls() });
    expect(await run(h, ["--dry-run"])).toBe(0);
    expect(h.remoteLog()).toEqual([]);
    const P = runPaths(h.root, D);
    const runs = StatusFile.parse(JSON.parse(fs.readFileSync(P.statusMirror, "utf8"))).runs;
    expect(runs.at(-1)).toMatchObject({ outcome: "dry_run", error_code: "E_VALIDATION", edition: "data_only" });
    const text = summary(h);
    expect(text.split("\n")[0]).toBe(`**Unveiling Tracker ${D} · dry run (data-only edition)** (E_VALIDATION)`);
    expect(text).toContain(`Dry run: nothing was published; files in logs/dry-run/${D}/`);
    expect(text).not.toMatch(/needs-review|zsh |--no-deadline|npm run publish|rerun before/);
    for (const f of [P.draft, P.validation, P.dryRunCopy]) expect(fs.existsSync(f), f).toBe(true);
    expect(fs.existsSync(P.needsReview)).toBe(false);
  }, TIMEOUT);

  it("D35 --dry-run that fails at preflight step 4 (no network): exit 0, outcome dry_run with E_NET, the dry-run failed chat format", async () => {
    const h = harness();
    okAgent(h);
    const offline = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith("https://github.com")) throw new TypeError("fetch failed");
      return h.deps.fetchImpl(input, init);
    }) as typeof fetch;
    expect(await run(h, ["--dry-run"], { fetchImpl: offline })).toBe(0);
    expect(h.remoteLog()).toEqual([]);
    const lines = summary(h).split("\n");
    expect(lines[0]).toBe(`**Unveiling Tracker ${D} · dry run (failed)** (E_NET)`);
    expect(lines).toContain("Dry run: nothing was published.");
    expect(lines.some((l) => l.startsWith("Site shows"))).toBe(false);
    expect(runsJsonl(h)).toMatchObject([{ trigger: "dry_run", outcome: "dry_run", error_code: "E_NET", attempts: 0, edition: null }]);
    expect(dailyLog(h).trimEnd().split("\n").at(-1)).toMatch(/ Run ended: dry_run\.$/);
    expect(fs.existsSync(path.join(h.root, "needs-review", D))).toBe(false);
    expect(agentRuns(h)).toEqual([]);
    expect(fs.existsSync(path.join(h.root, "logs", ".lock"))).toBe(false);
  }, TIMEOUT);

  it("D35b a real run that fails at step 4 (no network) is failed with E_NET and no record: exit 1, a runs.jsonl line, no commit", async () => {
    const h = harness();
    okAgent(h);
    const offline = (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
    expect(await run(h, ["--trigger", "schedule"], { fetchImpl: offline })).toBe(1);
    expect(h.remoteLog()).toEqual([]);
    expect(summary(h).split("\n")[0]).toBe(`**Unveiling Tracker ${D} · failed** (E_NET)`);
    // No record, so no failure bundle: the summary points at no needs-review folder.
    expect(summary(h)).not.toContain("needs-review");
    expect(fs.existsSync(path.join(h.root, "needs-review"))).toBe(false);
    expect(runsJsonl(h)).toMatchObject([{ trigger: "schedule", outcome: "failed", error_code: "E_NET", attempts: 0, repairs: 0, edition: null }]);
    expect(fs.existsSync(path.join(h.root, "logs", ".lock"))).toBe(false);
    expect(fs.existsSync(path.join(h.root, "logs", `${D}.reply.md`))).toBe(false);
    expect(dailyLog(h).trimEnd().split("\n").at(-1)).toMatch(/ Run ended: failed\.$/);
  }, TIMEOUT);

  it("D18 --dry-run --simulate-failure: exit 0, dry_run, E_SIMULATED, the dry-run data-only chat format", async () => {
    const h = harness();
    okAgent(h);
    expect(await run(h, ["--dry-run", "--simulate-failure"])).toBe(0);
    expect(h.remoteLog()).toEqual([]);
    const P = runPaths(h.root, D);
    const runs = StatusFile.parse(JSON.parse(fs.readFileSync(P.statusMirror, "utf8"))).runs;
    expect(runs.at(-1)).toMatchObject({ trigger: "dry_run", outcome: "dry_run", error_code: "E_SIMULATED", edition: "data_only" });
    expect(stageOf(runs.at(-1)!, "validate")).toMatchObject({ status: "failed", note: NOTES.simulated });
    expect(stageOf(runs.at(-1)!, "publish").status).toBe("skipped");
    expect(stageOf(runs.at(-1)!, "zh").status).toBe("skipped");
    const lines = summary(h).split("\n");
    expect(lines[0]).toBe(`**Unveiling Tracker ${D} · dry run (data-only edition)** (E_SIMULATED)`);
    expect(lines).toContain(`Dry run: nothing was published; files in logs/dry-run/${D}/`);
    const b = Brief.parse(JSON.parse(fs.readFileSync(path.join(P.dryRunCopy, "briefs", `${D}.json`), "utf8")));
    expect(b.edition).toBe("data_only");
    expect(validateAll(P.dryRunCopy, { publishing: D, config: loadConfig(path.join(h.root, "config")) }).errors).toEqual([]);
    expect(vi.mocked(publishFull)).not.toHaveBeenCalled();
    expect(fs.existsSync(P.needsReview)).toBe(false);
  }, TIMEOUT);

  it("D18b a real run with --simulate-failure stops after a valid draft: E_SIMULATED, the data-only edition stands, exit 3, a needs-review folder", async () => {
    const h = harness();
    okAgent(h);
    expect(await run(h, ["--trigger", "manual", "--simulate-failure"])).toBe(3);
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ outcome: "published_data_only", error_code: "E_SIMULATED" });
    expect(stageOf(r[0]!, "validate")).toMatchObject({ status: "failed", note: NOTES.simulated });
    expect(stageOf(r[0]!, "zh").status).toBe("skipped");
    expect(r[0]!.zh).toMatchObject({ outcome: "not_run" });
    expect(agentRuns(h)).toHaveLength(1);
    expect(fs.existsSync(path.join(h.root, "needs-review", D, `${D}.daily.log`))).toBe(true);
    expect(summary(h).split("\n")[0]).toContain("(E_SIMULATED)");
    expect(summary(h)).toContain("What happened: A simulated failure (--simulate-failure) stopped the run after a valid draft.");
    expectContentOnly(h);
  }, TIMEOUT);

  it("D19 a code commit on GitHub's main: one restart, both notes logged, code_commit the new HEAD; the parent returns the child's code and writes nothing", async () => {
    const h = harness();
    okAgent(h);
    const sha = h.commitOnRemote({ "scripts/README.txt": "x\n" }, "code: test");
    const sha7 = sha.slice(0, 7);
    let restarts = 0;
    const deps: Deps = { ...h.deps };
    const restart = async (args: string[]) => {
      restarts += 1;
      expect(args).toEqual(["--trigger", "schedule"]);
      process.env.UT_REEXEC = "1";
      try {
        return await main(args, { ...deps, restart: async () => { restarts += 1; return 99; } });
      } finally {
        delete process.env.UT_REEXEC;
      }
    };
    expect(await inRoot(h, () => main(["--trigger", "schedule"], { ...deps, restart }))).toBe(0);
    expect(restarts).toBe(1);
    const log = dailyLog(h);
    expect(log).toContain(`Restarting on the code synced from main (${sha7}).`);
    const ours = h.remoteLog().filter((c) => c.sha !== sha);
    expect(h.remoteLog()[0]!.sha).toBe(sha);
    expect(ours.map((c) => c.subject)).toHaveLength(4);
    const runs = statusOn(h)!.runs;
    expect(runs).toHaveLength(1);
    expect(runs[0]!.code_commit).toBe(sha);
    expect(runs[0]!.outcome).toBe("published_full");
    expect(stageOf(runs[0]!, "preflight").note).toContain(NOTES.restarted(sha7));
    expect(runsJsonl(h)).toHaveLength(1);
    expectContentOnly(h, [sha]);

    // The parent alone: it returns whatever the child returned and leaves no summary, runs.jsonl line, record or lock.
    drop(h);
    const p = harness();
    okAgent(p);
    const psha = p.commitOnRemote({ "scripts/README.txt": "y\n" }, "code: test");
    vi.mocked(collect).mockClear();
    expect(await inRoot(p, () => main(["--trigger", "schedule"], { ...p.deps, restart: async () => 42 }))).toBe(42);
    expect(p.remoteLog().map((c) => c.sha)).toEqual([psha]);
    expect(runsJsonl(p)).toEqual([]);
    expect(fs.existsSync(path.join(p.root, "logs", `${D}.summary.md`))).toBe(false);
    expect(fs.existsSync(path.join(p.root, "logs", ".lock"))).toBe(false);
    expect(dailyLog(p)).toContain(`Restarting on the code synced from main (${psha.slice(0, 7)}).`);
    expect(p.agentCalls()).toEqual([]);
    expect(vi.mocked(collect)).not.toHaveBeenCalled();
  }, TIMEOUT);

  it("D20 off main with a clean tree: main is checked out and the run publishes", async () => {
    const h = harness();
    okAgent(h);
    h.git("checkout", "-q", "-b", "side");
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(h.git("rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    expect(dailyLog(h)).toContain("Checked out main.");
    expect(subjects(h)).toHaveLength(4);
    expect(briefOn(h)!.edition).toBe("full");
    expectContentOnly(h);
  }, TIMEOUT);

  it("D21 a dirty path outside content/ gives E_GIT with no record and nothing pushed", async () => {
    const h = harness();
    okAgent(h);
    fs.appendFileSync(path.join(h.root, "scripts", "README.txt"), "a local edit\n");
    expect(await run(h, ["--trigger", "schedule"])).toBe(1);
    expect(h.remoteLog()).toEqual([]);
    expect(h.agentCalls()).toEqual([]);
    expect(h.git("status", "--porcelain")).toBe(" M scripts/README.txt");
    expect(summary(h).split("\n")[0]).toBe(`**Unveiling Tracker ${D} · failed** (E_GIT)`);
    expect(runsJsonl(h)).toMatchObject([{ outcome: "failed", error_code: "E_GIT" }]);
    expect(dailyLog(h)).toContain("The working tree has changes outside content/: scripts/README.txt.");
    expect(fs.existsSync(path.join(h.root, "logs", ".lock"))).toBe(false);
  }, TIMEOUT);

  it("D22 files left under content/ are restored and noted, and the run publishes", async () => {
    const h = harness();
    okAgent(h);
    fs.writeFileSync(path.join(h.root, "content", "stray.json"), "{}\n");
    fs.appendFileSync(path.join(h.root, "content", "glossary.json"), "\n");
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(fs.existsSync(path.join(h.root, "content", "stray.json"))).toBe(false);
    // The stray edit to a tracked file went before the run wrote its own: what the clone holds is what GitHub holds.
    expect(fs.readFileSync(path.join(h.root, "content", "glossary.json"), "utf8")).toBe(h.remoteFile("content/glossary.json"));
    expect(h.remoteFile("content/glossary.json")!.endsWith("}\n\n")).toBe(false);
    const r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "preflight").note).toContain(NOTES.restored);
    expect(r.outcome).toBe("published_full");
    expect(subjects(h)).toHaveLength(4);
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expectContentOnly(h);
  }, TIMEOUT);

  it("D23 a stale node_modules/.ut-lock-sha: the Notes line warns and the run publishes; a matching one adds no note", async () => {
    const h = harness();
    okAgent(h);
    h.writeLockSha(false);
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "preflight").note).toContain(NOTES.depsChanged);
    expect(r.outcome).toBe("published_full");
    const notes = summary(h).split("\n").find((l) => l.startsWith("Notes: "));
    expect(notes).toContain("Dependencies changed since the last npm ci");
    expectContentOnly(h);
    drop(h);
    const g = harness();
    okAgent(g);
    g.writeLockSha(true);
    expect(await run(g, ["--trigger", "schedule"])).toBe(0);
    expect(stageOf(statusOn(g)!.runs[0]!, "preflight").note).toBeNull();
  }, TIMEOUT);

  it("D29 a lock held by a live pid: exit 0, no commit, logs/D.summary.md written only when absent", async () => {
    const h = harness();
    okAgent(h);
    const lock = path.join(h.root, "logs", ".lock");
    fs.mkdirSync(path.dirname(lock), { recursive: true });
    const holder = JSON.stringify({ pid: process.pid, started: new Date(h.clock() - 60_000).toISOString() });
    fs.writeFileSync(lock, holder);
    const held = `Unveiling Tracker ${D}: another run is in progress (started 03:19); nothing done.`;
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(summary(h)).toBe(`${held}\n`);
    expect(logSpy!.mock.calls.flat()).toContain(held);
    // A summary already there (the holder's) is left alone.
    fs.writeFileSync(path.join(h.root, "logs", `${D}.summary.md`), "the holder's summary\n");
    expect(await run(h, ["--trigger", "manual"])).toBe(0);
    expect(summary(h)).toBe("the holder's summary\n");
    expect(fs.readFileSync(lock, "utf8")).toBe(holder);
    expect(h.remoteLog()).toEqual([]);
    expect(h.agentCalls()).toEqual([]);
    expect(runsJsonl(h)).toEqual([]);
    expect(fs.existsSync(path.join(h.root, "packs"))).toBe(false);
  }, TIMEOUT);

  it("D29b a stale lock is replaced and noted; the lock is released at the end", async () => {
    const h = harness();
    okAgent(h);
    const lock = path.join(h.root, "logs", ".lock");
    fs.mkdirSync(path.dirname(lock), { recursive: true });
    fs.writeFileSync(lock, JSON.stringify({ pid: 2 ** 22 + 12345, started: new Date(h.clock() - 3 * 60 * MIN).toISOString() }));
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const note = stageOf(statusOn(h)!.runs[0]!, "preflight").note!;
    expect(note).toMatch(/^Replaced a stale lock from \d\d:\d\d\.$/);
    expect(fs.existsSync(lock)).toBe(false);
  }, TIMEOUT);

  it("D30 runMetrics fails with nothing staged: E_METRICS, the data-only edition still goes out, the editorial stages are not run, exit 3", async () => {
    const h = harness();
    okAgent(h);
    vi.mocked(runMetrics).mockResolvedValueOnce({ code: 1, firstLine: "Metrics failed: SAMPLE.", lines: ["Metrics failed: SAMPLE."], wrote: [], status: null, errorCode: "E_METRICS" });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    expect(vi.mocked(runMetrics)).toHaveBeenCalledTimes(1);
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ outcome: "published_data_only", error_code: "E_METRICS", pace_status: "missing" });
    expect(stageOf(r[0]!, "metrics")).toMatchObject({ status: "failed" });
    expect(stageOf(r[0]!, "metrics").note).toBe(NOTES.failure("E_METRICS", NO_FACTS));
    for (const st of ["draft", "validate", "publish"]) expect(stageOf(r[0]!, st), st).toMatchObject({ status: "skipped", note: NOTES.notRun("metrics") });
    expect(stageOf(r[0]!, "recheck").status).toBe("ok");
    expect(stageOf(r[0]!, "links").status).toBe("ok");
    expect(agentRuns(h)).toEqual([]);
    expect(briefOn(h)!.edition).toBe("data_only");
    expect(summary(h).split("\n")[0]).toMatch(/\(E_METRICS\)$/);
    expect(fs.existsSync(path.join(h.root, "needs-review", D, `${D}.daily.log`))).toBe(true);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D82 an unexpected throw in the middle of the stages is E_INTERNAL, and a data-only edition already out stays up", async () => {
    // The agent call is not guarded (it answers with a code, never a throw): a throw after the data-only edition is out ends the morning
    // as that edition with E_INTERNAL, and the failure bundle is kept.
    const h = harness();
    okAgent(h);
    vi.mocked(runAgent).mockRejectedValueOnce(new Error("agent call exploded"));
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    expect(dailyLog(h)).toContain("agent call exploded");
    expect(runsJsonl(h)).toMatchObject([{ outcome: "published_data_only", error_code: "E_INTERNAL" }]);
    expect(summary(h).split("\n")[0]).toMatch(/\(E_INTERNAL\)$/);
    expect(briefOn(h)!.edition).toBe("data_only");
    expect(fs.existsSync(path.join(h.root, "needs-review", D, `${D}.daily.log`))).toBe(true);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D86 a lock file that cannot be read is E_INTERNAL with no record and a summary, not a crash: the folder in its place stays, nothing is pushed", async () => {
    const h = harness();
    okAgent(h);
    const lockDir = path.join(h.root, "logs", ".lock");
    fs.mkdirSync(lockDir, { recursive: true });
    expect(await run(h, ["--trigger", "schedule"])).toBe(1);
    expect(dailyLog(h)).toContain("EISDIR");
    expect(summary(h).split("\n")[0]).toBe(`**Unveiling Tracker ${D} · failed** (E_INTERNAL)`);
    expect(runsJsonl(h)).toMatchObject([{ outcome: "failed", error_code: "E_INTERNAL", attempts: 0, edition: null }]);
    expect(fs.statSync(lockDir).isDirectory()).toBe(true);
    expect(h.remoteLog()).toEqual([]);
    expect(agentRuns(h)).toEqual([]);
    // A dry run gives the dry-run failed format and exit 0, as for every other no-record failure.
    expect(await run(h, ["--dry-run", "--trigger", "schedule"])).toBe(0);
    expect(runsJsonl(h).at(-1)).toMatchObject({ outcome: "dry_run", error_code: "E_INTERNAL" });
  }, TIMEOUT);

  it("D87 a folder left at the draft's path is cleared before the agent is called: the run publishes the full edition", async () => {
    const h = harness();
    okAgent(h);
    fs.mkdirSync(path.join(h.root, "drafts", `${D}.json`), { recursive: true });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(runsJsonl(h)).toMatchObject([{ outcome: "published_full", error_code: null, attempts: 1 }]);
    expect(briefOn(h)!.edition).toBe("full");
    expectContentOnly(h);
  }, TIMEOUT);

  it("D88 a dry run reads the stored records of the tree UT_CONTENT_DIR names and writes its edition beside it, leaving the tree and content/ as they were", async () => {
    // SPEC section 10 P3 step 4: past-date dry runs run on top of one another in logs/dry-run/tree. Here the tree holds D's metrics
    // and content/ does not, so a run that read content/ would compute them.
    const h = harness();
    okAgent(h);
    const tree = path.join(h.root, "logs", "dry-run", "tree");
    fs.mkdirSync(path.dirname(tree), { recursive: true });
    fs.cpSync(path.join(h.root, "content"), tree, { recursive: true });
    for (const [rel, text] of stagedFilesForD()) {
      if (!rel.startsWith("metrics/")) continue;
      const file = path.join(tree, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
    const listing = (dir: string): string[] => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).sort();
    const before = listing(tree);
    const contentBefore = listing(path.join(h.root, "content"));
    const code = await inRoot(h, async () => {
      process.env.UT_CONTENT_DIR = "logs/dry-run/tree";
      return main(["--dry-run", "--trigger", "schedule"], { ...h.deps });
    });
    expect(code).toBe(0);
    expect(vi.mocked(runMetrics)).not.toHaveBeenCalled();
    const mirror = StatusFile.parse(JSON.parse(fs.readFileSync(path.join(h.root, "logs", `${D}.status.json`), "utf8")));
    expect(stageOf(mirror.runs[0]!, "metrics")).toMatchObject({ note: NOTES.reusedMetrics(D) });
    expect(fs.existsSync(path.join(h.root, "logs", "dry-run", D, "briefs", `${D}.json`))).toBe(true);
    expect(listing(tree)).toEqual(before);
    expect(listing(path.join(h.root, "content"))).toEqual(contentBefore);
    expect(h.remoteLog()).toEqual([]);
  }, TIMEOUT);

  it("D89 a dry run for an earlier date goes the whole way: the clock after 11:00 of D and the missing deadlines do not stop it, and it publishes into its copy", async () => {
    // The P3 dry runs (SPEC section 10 P3 step 4) are all for past dates: `now` is long after D's 11:00 and D's hard stop, which only
    // the dry run's own rules let through (no deadline, a normal clock, no publish-until stop). The harness clock is moved one day on.
    const h = harness();
    okAgent(h);
    const day = 86_400_000;
    expect(await run(h, ["--dry-run", "--date", D, "--trigger", "schedule"], { now: () => h.clock() + day })).toBe(0);
    expect(dailyLog(h).split("\n")[0]).toContain("(schedule) (dry run); Pace data to 2026-10-11; hard stop 04:35; retry cutoff 04:00.");
    expect(runsJsonl(h)).toMatchObject([{ trigger: "dry_run", outcome: "dry_run", edition: "full", error_code: null, attempts: 1 }]);
    expect(fs.existsSync(path.join(h.root, "logs", "dry-run", D, "briefs", `${D}.json`))).toBe(true);
    expect(vi.mocked(publishFull)).toHaveBeenCalledTimes(1);
    expect(h.remoteLog()).toEqual([]);
    drop(h);

    // A dry run is never held back by the other tracker's run: --no-deadline at 03:30 would skip a real run (D52b), and a dry run drafts.
    const g = harness({ start: "03:30" });
    okAgent(g);
    expect(await run(g, ["--dry-run", "--no-deadline", "--trigger", "manual"])).toBe(0);
    expect(runsJsonl(g)).toMatchObject([{ trigger: "dry_run", outcome: "dry_run", edition: "full", error_code: null }]);
    expect(agentRuns(g)).toHaveLength(1);
  }, TIMEOUT);

  it("D90 each target is held against its own edition: the data-only edition at 03:35 and the full one at 04:15", async () => {
    const h = harness({ start: "03:40" });
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    let r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "data_only").note).toMatch(/^Data-only edition published at 03:4\d, after the 03:35 target\.$/);
    expect(stageOf(r, "publish").note ?? "").not.toContain("target");
    drop(h);

    const g = harness({ start: "03:40" });
    okAgent(g);
    const call = vi.mocked(runAgent).getMockImplementation()!;
    vi.mocked(runAgent).mockImplementationOnce(async (...args) => {
      const out = await call(...args);
      g.clock.set(at(D, "04:16"));
      return out;
    });
    expect(await run(g, ["--trigger", "schedule"])).toBe(0);
    r = statusOn(g)!.runs[0]!;
    expect(stageOf(r, "publish").note).toBe(NOTES.missedTarget("full", "04:16", "04:15"));
  }, TIMEOUT);

  it("D91 the deploy check and the link check run at the same time: each starts without waiting for the other to end", async () => {
    const realDeploy = await vi.importActual<typeof import("../scripts/lib/deploy")>("../scripts/lib/deploy");
    const realRecheck = await vi.importActual<typeof import("../scripts/recheck")>("../scripts/recheck");
    const h = harness();
    okAgent(h);
    let linksStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => { linksStarted = resolve; });
    vi.mocked(checkLinks).mockImplementationOnce(async (o) => {
      linksStarted();
      return realRecheck.checkLinks(o);
    });
    vi.mocked(waitForEdition).mockImplementationOnce(async (...args) => {
      await started; // a deploy check that is run first, to its end, never lets the link check begin
      return realDeploy.waitForEdition(...args);
    });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(vi.mocked(checkLinks)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(waitForEdition)).toHaveBeenCalledTimes(1);
  }, 60_000);

  it("D92 a retry whose time has run out by the time its record is on GitHub is a failed draft stage without a second agent call", async () => {
    const real = await vi.importActual<typeof import("../scripts/publish")>("../scripts/publish");
    const h = harness({ start: "03:30" });
    h.fakeAgent({ mode: "ok", attemptModes: ["nodraft", "ok"], draft: pipelineDraft(), fetches: pipelineUrls() });
    vi.mocked(publishStatus).mockImplementationOnce(real.publishStatus).mockImplementationOnce(async (o) => {
      h.clock.set(at(D, "04:15"));
      return real.publishStatus(o);
    });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    expect(agentRuns(h)).toHaveLength(1);
    expect(dailyLog(h)).toContain(LINES.noRetry("too_little_time", "03:50"));
    const runs = statusOn(h)!.runs;
    expect(runs.map((x) => [x.trigger, x.attempt])).toEqual([["schedule", 1], ["retry", 2]]);
    expect(stageOf(runs[1]!, "draft").status).toBe("failed");
    expect(runsJsonl(h)).toMatchObject([{ outcome: "published_data_only", error_code: "E_TIMEOUT", attempts: 2 }]);
  }, TIMEOUT);

  it("D93 the evidence and the snapshots the full edition is published with are the run's own: the agent's fetches, the snapshots taken and their redirects", async () => {
    const real = await vi.importActual<typeof import("../scripts/lib/snapshot")>("../scripts/lib/snapshot");
    const h = harness();
    const only = "https://example.org/read-by-the-agent-only";
    h.fakeAgent({ mode: "ok", draft: pipelineDraft(), fetches: [...pipelineUrls(), only] });
    const moved = "https://example.org/moved-page";
    const results: { taken: Awaited<ReturnType<typeof real.snapshotUrls>>["taken"] }[] = [];
    vi.mocked(snapshotUrls).mockImplementationOnce(async (o) => {
      const r = await real.snapshotUrls(o);
      results.push(r);
      return { ...r, resolved: { ...r.resolved, [moved]: "https://example.org/final-page" } };
    });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const o = vi.mocked(publishFull).mock.calls[0]![0];
    const evidence = o.evidence!;
    expect(evidence.urls).toContain(normalizeUrl(only));
    expect(evidence.fetched).toContain(normalizeUrl(only));
    expect(evidence.resolved[normalizeUrl(moved)]).toBe("https://example.org/final-page");
    expect(results).toHaveLength(1);
    expect(results[0]!.taken.length).toBeGreaterThan(0);
    expect(o.snapshots).toEqual(real.snapshotHashes(results[0]!.taken));
  }, TIMEOUT);

  it("D94 a safety flag the re-check raises reaches the re-check log and the agent's context", async () => {
    const h = harness();
    okAgent(h);
    const flag = { finding_id: findingId("tilings"), edition_date: null, term_id: null, issue_id: null, learn_id: null, path: "explainer.found", code: "DUAL_USE" } as const;
    vi.mocked(safetyFlags).mockReturnValueOnce([flag]);
    await run(h, ["--trigger", "schedule"]);
    const log = JSON.parse(fs.readFileSync(path.join(h.root, "logs", `${D}.recheck.json`), "utf8")) as { flagged: unknown[] };
    expect(log.flagged).toEqual([flag]);
    const ctx = JSON.parse(fs.readFileSync(path.join(h.root, "logs", `${D}.context.json`), "utf8")) as { corrections: { flagged: unknown[] } };
    expect(ctx.corrections.flagged).toEqual([flag]);
  }, TIMEOUT);

  it("D95 the run record's candidate counts are the collector's own, and a collector that failed after writing its index leaves every feed unread", async () => {
    const real = await vi.importActual<typeof import("../scripts/collect")>("../scripts/collect");
    const h = harness({ seed: seedBeforeD });
    okAgent(h);
    // The fixture feeds rank nothing on this morning: the counts are the cut list's own, set here.
    vi.mocked(collect).mockImplementationOnce(async (o) => {
      const out = await real.collect(o);
      const file = path.join(h.root, "logs", `${D}.candidates.json`);
      const log = JSON.parse(fs.readFileSync(file, "utf8")) as { ranked: number; kept: string[] };
      fs.writeFileSync(file, JSON.stringify({ ...log, ranked: 7, kept: ["cand-01", "cand-02", "cand-03"] }));
      return out;
    });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const r = statusOn(h)!.runs[0]!;
    expect(r.candidates).toMatchObject({ ranked: 7, kept: 3 });
    expect(r.feeds.some((f) => f.status === "ok")).toBe(true);
    drop(h);

    // The collector wrote everything, then timed out: its index is not read, whatever it says.
    const g = harness({ seed: seedBeforeD });
    okAgent(g);
    vi.mocked(collect).mockImplementationOnce(async (o) => {
      await real.collect(o);
      throw new CollectTimeout("too slow, after writing");
    });
    expect(await run(g, ["--trigger", "schedule"])).toBe(0);
    const q = statusOn(g)!.runs[0]!;
    expect(q.feeds.filter((f) => f.status === "ok")).toEqual([]);
    expect(q.candidates).toEqual({ ranked: 0, kept: 0, deep_read: 0 });
  }, TIMEOUT);

  it("D96 a dry run whose data-only edition cannot be written has nothing out: dry_run with E_DATA_ONLY, exit 0", async () => {
    const h = harness();
    okAgent(h);
    vi.mocked(publishDataOnly).mockRejectedValueOnce(new Error("the copy could not be written"));
    expect(await run(h, ["--dry-run", "--data-only", "--trigger", "schedule"])).toBe(0);
    expect(runsJsonl(h)).toMatchObject([{ outcome: "dry_run", error_code: "E_DATA_ONLY", edition: null }]);
    expect(summary(h).split("\n")[0]).toContain("(E_DATA_ONLY)");
    expect(agentRuns(h)).toEqual([]);
  }, TIMEOUT);

  it("D97 one link result is enough for the archive index to be updated with it", async () => {
    const real = await vi.importActual<typeof import("@/scripts/recheck")>("@/scripts/recheck");
    const h = harness();
    okAgent(h);
    vi.mocked(checkLinks).mockImplementationOnce(async (o) => {
      const r = await real.checkLinks(o);
      return { ...r, results: r.results.slice(0, 1) };
    });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(typeof vi.mocked(publishStatus).mock.calls.at(-1)![0].updateArchive).toBe("function");
  }, TIMEOUT);

  it("D98 a repaired draft is not snapshotted again: each URL is asked for once in the attempt, whatever the round", async () => {
    const h = harness();
    h.fakeAgent({ mode: "repair", invalidDraft: pipelineInvalidDraft(), repair: pipelineDraft(), fetches: pipelineUrls() });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(runsJsonl(h)).toMatchObject([{ outcome: "published_full", repairs: 1 }]);
    const asked = vi.mocked(snapshotUrls).mock.calls.flatMap((c) => c[0].urls.map(normalizeUrl));
    expect(asked.length).toBeGreaterThan(0);
    expect(new Set(asked).size).toBe(asked.length);
  }, TIMEOUT);

  it("D30b runMetrics that throws is logged and treated as nothing staged: the same E_METRICS morning", async () => {
    const h = harness();
    okAgent(h);
    vi.mocked(runMetrics).mockRejectedValueOnce(new Error("metrics blew up"));
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    expect(dailyLog(h)).toContain("metrics blew up");
    expect(statusOn(h)!.runs[0]).toMatchObject({ outcome: "published_data_only", error_code: "E_METRICS" });
    expect(agentRuns(h)).toEqual([]);
  }, TIMEOUT);

  it("D30c a metrics file already stored for D is reused, not computed again", async () => {
    const h = harness({
      seed: (x) => {
        seedBeforeD(x);
        for (const [rel, text] of stagedFilesForD()) {
          if (!rel.startsWith("metrics/")) continue;
          const file = path.join(x.root, "content", rel);
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, text);
        }
      },
    });
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(vi.mocked(runMetrics)).not.toHaveBeenCalled();
    const r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "metrics")).toMatchObject({ note: NOTES.reusedMetrics(D) });
    expect(r.outcome).toBe("published_full");
    expectContentOnly(h);
  }, TIMEOUT);

  it("D54 a collector that times out or throws is an empty, degraded pack: the stage fails with its note, the run goes on", async () => {
    const h = harness({ seed: seedBeforeD });
    okAgent(h);
    vi.mocked(collect).mockRejectedValueOnce(new CollectTimeout("too slow"));
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    let r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "collect")).toMatchObject({ status: "failed", note: NOTES.collectorFailed("timeout") });
    expect(r.candidates).toEqual({ ranked: 0, kept: 0, deep_read: 0 });
    // Every candidate feed went unread, so the edition is a partial one, and it names the feeds in the notice: by the registry's real names'
    // short labels, once each, five of them and a count of the rest (SPEC §4.2). The Chinese rules judge that notice at publish, so the full
    // edition's publishing at all proves the long registry names no longer reach it (the report's spec issue 1).
    expect(r).toMatchObject({ outcome: "published_partial", edition: "partial" });
    const full = vi.mocked(publishFull).mock.calls[0]![0];
    expect(full.edition).toBe("partial");
    const labels = [...new Set(config.sources.feeds.filter((f) => isCandidateFeed(f)).map((f) => feedLabel(f.name)))];
    expect(labels.length).toBeGreaterThan(5);
    expect(full.feeds).toEqual(labels);
    expect(full.feeds.slice(0, 5)).toEqual(["arXiv API", "bioRxiv API", "medRxiv API", "PubMed E-utilities", "Crossref works"]);
    const note = briefOn(h)!.status_note!;
    expect(note.en).toBe(`${partialNotice(labels).en} ${ENGLISH_ONLY_NOTICE.en}`);
    expect(note.en).toContain(`(arXiv API, bioRxiv API, medRxiv API, PubMed E-utilities, Crossref works and ${labels.length - 5} more)`);
    expect(note.zh).toContain(`（arXiv API、bioRxiv API、medRxiv API、PubMed E-utilities、Crossref works 及另外 ${labels.length - 5} 個）`);
    expect(note.en).not.toContain("stat.ML");
    expect(briefOn(h)!.edition).toBe("partial");
    expect(summary(h).split("\n")[0]).toContain(`Partial edition: arXiv API, bioRxiv API, medRxiv API, PubMed E-utilities, Crossref works and ${labels.length - 5} more failed.`);
    expect(dailyLog(h)).toContain(NOTES.collectorFailed("timeout"));
    expect(fs.readFileSync(path.join(h.root, "packs", `${D}.md`), "utf8").length).toBeGreaterThan(0);
    drop(h);

    const g = harness({ seed: seedBeforeD });
    okAgent(g);
    vi.mocked(collect).mockRejectedValueOnce(new Error("collector broke"));
    expect(await run(g, ["--trigger", "schedule"])).toBe(0);
    r = statusOn(g)!.runs[0]!;
    expect(stageOf(r, "collect")).toMatchObject({ status: "failed", note: NOTES.collectorFailed("error") });
    expect(dailyLog(g)).toContain("collector broke");
    expect(r.feeds.length).toBe(config.sources.feeds.length);
  }, TIMEOUT);

  it("D67 one failed candidate feed in a degraded pack: the collect stage is degraded and the partial edition names exactly that feed", async () => {
    const real = await vi.importActual<typeof import("../scripts/collect")>("../scripts/collect");
    const h = harness({ seed: seedBeforeD });
    okAgent(h);
    vi.mocked(collect).mockImplementationOnce(async (o) => {
      const r = await real.collect(o);
      const ixFile = path.join(h.root, "cache", "feeds", "index.json");
      const ix = JSON.parse(fs.readFileSync(ixFile, "utf8")) as { feeds: { id: string; status: string; records: number | null }[] };
      ix.feeds[0]!.status = "failed";
      ix.feeds[0]!.records = null;
      fs.writeFileSync(ixFile, JSON.stringify(ix));
      const packFile = path.join(h.root, "packs", `${D}.json`);
      const pack = JSON.parse(fs.readFileSync(packFile, "utf8")) as { degraded: boolean };
      pack.degraded = true;
      fs.writeFileSync(packFile, JSON.stringify(pack));
      return r;
    });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "collect").status).toBe("degraded");
    expect(r.feeds[0]!.status).toBe("failed");
    expect(r).toMatchObject({ outcome: "published_partial", edition: "partial" });
    // the failed feed is the registry's first, one of eight arXiv feeds: named by the one label they share, not by its long registry name
    expect(vi.mocked(publishFull).mock.calls[0]![0].feeds).toEqual(["arXiv API"]);
    expect(vi.mocked(publishFull).mock.calls[0]![0].edition).toBe("partial");
    expect(briefOn(h)!.status_note!.en).toContain("this morning (arXiv API), so findings");
    expect(briefOn(h)!.status_note!.zh).toContain("（arXiv API）");
  }, TIMEOUT);

  it("D68 a pack dated for another day is not used: the collector counts as failed and the pack is the empty one", async () => {
    const real = await vi.importActual<typeof import("../scripts/collect")>("../scripts/collect");
    const h = harness({ seed: seedBeforeD });
    okAgent(h);
    vi.mocked(collect).mockImplementationOnce(async (o) => {
      const r = await real.collect(o);
      const packFile = path.join(h.root, "packs", `${D}.json`);
      const pack = JSON.parse(fs.readFileSync(packFile, "utf8")) as { date: string };
      pack.date = "2026-10-13";
      fs.writeFileSync(packFile, JSON.stringify(pack));
      return r;
    });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "collect")).toMatchObject({ status: "failed", note: NOTES.collectorFailed("error") });
    expect(r.candidates).toEqual({ ranked: 0, kept: 0, deep_read: 0 });
    expect((JSON.parse(fs.readFileSync(path.join(h.root, "packs", `${D}.json`), "utf8")) as { date: string }).date).toBe(D);
  }, TIMEOUT);

  it("D78 the re-check's script rung changes are handed to the data-only edition and again to the full one", async () => {
    const real = await vi.importActual<typeof import("../scripts/recheck")>("../scripts/recheck");
    const h = harness();
    okAgent(h);
    // A stand-in change: only what the two publish calls are given is looked at, so whether the real publish accepts it does not matter.
    const script = [{
      change: { finding_id: "stand-in", to: "checked" },
      source: { kind: "notice", title: "A notice", publisher: "A publisher", url: "https://example.org/notice", doi: null, published_at: "2026-10-13" },
    }];
    vi.mocked(recheckFindings).mockImplementationOnce(async (o) => ({ ...(await real.recheckFindings(o)), script: script as never }));
    await run(h, ["--trigger", "schedule"]);
    expect(vi.mocked(publishDataOnly).mock.calls[0]![0].script).toEqual(script);
    expect(vi.mocked(publishFull).mock.calls[0]![0].script).toEqual(script);
  }, TIMEOUT);

  it("D79 a full edition refused as not valid ends E_PUBLISH with the not-valid line on its stage; a refusal for another reason does not carry it", async () => {
    const h = harness();
    okAgent(h);
    vi.mocked(publishFull).mockRejectedValueOnce(new PublishError("validation", ["HYPE_WORDS"]));
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const r = statusOn(h)!.runs[0]!;
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_PUBLISH" });
    expect(stageOf(r, "publish")).toMatchObject({ status: "failed" });
    expect(stageOf(r, "publish").note).toContain(NOTES.notValid);
    drop(h);

    const g = harness();
    okAgent(g);
    vi.mocked(publishFull).mockRejectedValueOnce(new PublishError("push"));
    expect(await run(g, ["--trigger", "schedule"])).toBe(3);
    const q = statusOn(g)!.runs[0]!;
    expect(q).toMatchObject({ outcome: "published_data_only", error_code: "E_PUBLISH" });
    expect(stageOf(q, "publish").note).not.toContain(NOTES.notValid);
  }, TIMEOUT);

  it("D80 a start after 08:00 publishes a late data-only edition, and the run's record says it was late", async () => {
    const h = harness({ start: "08:30" });
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const r = statusOn(h)!.runs[0]!;
    expect(r).toMatchObject({ outcome: "published_data_only", late: true });
    expect((JSON.parse(h.remoteFile(`content/briefs/${D}.json`)!) as { late: boolean }).late).toBe(true);
  }, TIMEOUT);

  it("D81 a dry run that ends in the failed format has no needs-review line: that folder is kept for real runs only", async () => {
    const h = harness();
    h.fakeAgent({ mode: "nodraft" });
    vi.mocked(publishDataOnly).mockRejectedValueOnce(new Error("the copy could not be written"));
    expect(await run(h, ["--dry-run", "--trigger", "schedule"])).toBe(0);
    const lines = summary(h).split("\n");
    expect(lines[0]).toBe(`**Unveiling Tracker ${D} · dry run (failed)** (E_AGENT)`);
    expect(lines).toContain("Dry run: nothing was published.");
    expect(lines.some((l) => l.startsWith("Draft and logs:"))).toBe(false);
    expect(fs.existsSync(path.join(h.root, "needs-review"))).toBe(false);
  }, TIMEOUT);

  it("D55 a re-check that throws, a safety-flags failure and a down report intake are each noted; the run goes on without script changes", async () => {
    const h = harness();
    okAgent(h);
    vi.mocked(recheckFindings).mockRejectedValueOnce(new Error("rung watch broke"));
    vi.mocked(safetyFlags).mockReturnValueOnce(null);
    h.issues("fail");
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const r = statusOn(h)!.runs[0]!;
    const note = stageOf(r, "recheck").note!;
    expect(note).toContain(NOTES.rungWatchSkipped);
    expect(note).toContain(NOTES.flagsSkipped);
    expect(note).toContain(NOTES.intakeUnavailable);
    expect(stageOf(r, "recheck").status).toBe("failed");
    expect(dailyLog(h)).toContain("rung watch broke");
    expect(r.outcome).toBe("published_full");
    expect(vi.mocked(publishDataOnly).mock.calls[0]![0].script).toEqual([]);
    expect(vi.mocked(publishDataOnly).mock.calls[0]![0].intake).toBeNull();
    expect(vi.mocked(publishFull).mock.calls[0]![0].intake).toBeNull();
    // The re-check log says the intake did not answer: no reports (null), not an empty list.
    const log = JSON.parse(fs.readFileSync(path.join(h.root, "logs", `${D}.recheck.json`), "utf8")) as { reports: unknown; rungs: unknown };
    expect(log.reports).toBeNull();
    expect(log.rungs).toBeNull();
  }, TIMEOUT);

  it("D55b a safety-flags function that throws is the same morning as one that answers null: the stage fails, the flags are noted skipped, the data-only edition goes out", async () => {
    const h = harness();
    okAgent(h);
    vi.mocked(safetyFlags).mockImplementationOnce(() => {
      throw new Error("flags exploded");
    });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "recheck")).toMatchObject({ status: "failed", note: NOTES.flagsSkipped });
    expect(dailyLog(h)).toContain("flags exploded");
    expect(r.outcome).toBe("published_full");
    expect(r.error_code).toBeNull();
    expect(stageOf(r, "data_only").status).toBe("ok");
    expect(vi.mocked(publishDataOnly)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(publishDataOnly).mock.calls[0]![0].intake).not.toBeNull();
  }, TIMEOUT);

  it("D55c a morning whose filing pass failed takes its fast proposals back, so the rerun proposes them again; a published full edition keeps them", async () => {
    const real = await vi.importActual<typeof import("../scripts/recheck")>("../scripts/recheck");
    try {
      const h = harness();
      h.fakeAgent({ mode: "nodraft" });
      fastWatchStandIn();
      expect(await run(h, ["--trigger", "schedule"])).toBe(3);
      expect(vi.mocked(recheckFindings).mock.calls[0]![0].writeState).toBe(true);
      // The pass wrote no draft, so no edition carried the proposal: neither its address nor the finding's stamp is remembered.
      expect(remembered(h)).toEqual([]);
      expect(stamped(h)).toBeNull();
      expect(vi.mocked(forgetProposed)).toHaveBeenCalledTimes(1);
      // The rerun reads the finding again and proposes it again, and this time the full edition goes out and carries it.
      okAgent(h);
      h.clock.set(h.clock() + 2 * MIN);
      expect(await run(h, ["--trigger", "manual"])).toBe(0);
      expect(JSON.parse(fs.readFileSync(path.join(h.root, "logs", `${D}.recheck.json`), "utf8")).proposals).toHaveLength(1);
      expect(remembered(h)).toEqual([FAST_URL]);
      expect(stamped(h)).toBe(D);
      expect(statusOn(h)!.runs.at(-1)!.outcome).toBe("published_full");
      drop(h);
    } finally {
      vi.mocked(recheckFindings).mockImplementation(real.recheckFindings);
    }
  }, TIMEOUT);

  it("D55d a data-only run and an attempt-1 failure that the retry fixes: --data-only takes the proposals back, a retry that publishes the full edition keeps them", async () => {
    const real = await vi.importActual<typeof import("../scripts/recheck")>("../scripts/recheck");
    try {
      const h = harness();
      h.fakeAgent({ mode: "nodraft" });
      fastWatchStandIn();
      expect(await run(h, ["--trigger", "manual", "--data-only"])).toBe(3);
      expect(remembered(h)).toEqual([]);
      expect(stamped(h)).toBeNull();
      drop(h);

      // A retry: attempt 1 fails and attempt 2 publishes the full edition, which carried the proposal.
      vi.mocked(forgetProposed).mockClear();
      const g = harness({ start: "03:30" });
      g.fakeAgent({ mode: "ok", attemptModes: ["nodraft", "ok"], draft: pipelineDraft(), fetches: pipelineUrls() });
      expect(await run(g, ["--trigger", "schedule"])).toBe(0);
      expect(statusOn(g)!.runs.at(-1)!).toMatchObject({ trigger: "retry", outcome: "published_full" });
      expect(remembered(g)).toEqual([FAST_URL]);
      expect(stamped(g)).toBe(D);
      expect(vi.mocked(forgetProposed)).not.toHaveBeenCalled();
    } finally {
      vi.mocked(recheckFindings).mockImplementation(real.recheckFindings);
    }
  }, TIMEOUT * 2);

  it("D55e a dry run writes no memory and takes none back; a run stopped before its finish is made up for at the next run's re-check", async () => {
    const real = await vi.importActual<typeof import("../scripts/recheck")>("../scripts/recheck");
    try {
      // A dry run: the file the morning left is byte for byte what it was.
      const h = harness();
      h.fakeAgent({ mode: "nodraft" });
      fastWatchStandIn();
      writeRungWatch(h.root, { checked: {}, proposed: { [FAST_ID]: [FAST_URL] }, fast: { [FAST_ID]: "2026-10-13" } });
      const before = fs.readFileSync(watchFile(h), "utf8");
      expect(await run(h, ["--trigger", "manual", "--dry-run"])).toBe(0);
      expect(vi.mocked(recheckFindings).mock.calls[0]![0].writeState).toBe(false);
      expect(fs.readFileSync(watchFile(h), "utf8")).toBe(before);
      expect(vi.mocked(forgetProposed)).not.toHaveBeenCalled();
      drop(h);

      // A run that a signal or the watchdog stopped left its log and its memory and never reached finish(): the next run of the morning, at its re-check,
      // takes back what that log lists before it reads again.
      const k = harness();
      okAgent(k);
      writeRungWatch(k.root, { checked: {}, proposed: { [FAST_ID]: [FAST_URL] }, fast: { [FAST_ID]: D } });
      const stopped = { date: D, script: [], proposals: [{ finding_id: FAST_ID, kind: "proof_accepted", to: "checked", date: null, url: FAST_URL, note: "A merged pull request names this finding's paper." }], flagged: [], reports: null, rungs: null, intake: null, links: null };
      fs.mkdirSync(path.join(k.root, "logs"), { recursive: true });
      fs.writeFileSync(path.join(k.root, "logs", `${D}.recheck.json`), `${JSON.stringify(stopped)}\n`);
      vi.mocked(recheckFindings).mockImplementation(async () => {
        // At this call the earlier run's memory is already gone.
        expect(remembered(k)).toEqual([]);
        expect(stamped(k)).toBeNull();
        return { script: [], proposals: [], listed: 0, findings_checked: 0, not_reached: [], checked: {}, fast: null };
      });
      expect(await run(k, ["--trigger", "schedule"])).toBe(0);
      expect(vi.mocked(forgetProposed).mock.calls.map((c) => c[1].length)).toContain(1);
    } finally {
      vi.mocked(recheckFindings).mockImplementation(real.recheckFindings);
    }
  }, TIMEOUT * 2);

  it("D55f the morning's re-check log carries the fast routes' account (rungs.fast), whole when they ran and null when they did not", async () => {
    const real = await vi.importActual<typeof import("../scripts/recheck")>("../scripts/recheck");
    const logOf = (h: Harness) => JSON.parse(fs.readFileSync(path.join(h.root, "logs", `${D}.recheck.json`), "utf8")) as { rungs: { listed: number; fast?: unknown } | null };
    try {
      const summary = { read: [FAST_ID], not_reached: ["bio-2026-0002", "chem-2026-0019"], proposals: 1, requests: { mathlib_prs: 2, openalex: 1, curator: 0 } };
      const h = harness();
      okAgent(h);
      fastWatchStandIn(summary);
      expect(await run(h, ["--trigger", "schedule"])).toBe(0);
      expect(logOf(h).rungs).toEqual({ listed: 1, findings_checked: 1, not_reached: [], fast: summary });
      expect(readRecheckLog(h.root, D)!.rungs!.fast).toEqual(summary);
      drop(h);

      // The fast routes did not run (fast_route_max 0 or no time): the log is as valid with a null.
      const g = harness();
      okAgent(g);
      fastWatchStandIn(null);
      expect(await run(g, ["--trigger", "schedule"])).toBe(0);
      expect(logOf(g).rungs).toEqual({ listed: 1, findings_checked: 1, not_reached: [], fast: null });
      expect(readRecheckLog(g.root, D)!.rungs!.fast).toBeNull();
      expect(statusOn(g)!.runs[0]!.recheck).not.toBeNull();
    } finally {
      vi.mocked(recheckFindings).mockImplementation(real.recheckFindings);
    }
  }, TIMEOUT * 2);

  it("D56 a report intake that throws is noted as unavailable and the data-only edition carries no reports", async () => {
    const h = harness();
    okAgent(h);
    vi.mocked(intakeReports).mockRejectedValueOnce(new Error("intake broke"));
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "recheck")).toMatchObject({ status: "ok", note: NOTES.intakeUnavailable });
    expect(dailyLog(h)).toContain("intake broke");
    expect(vi.mocked(publishDataOnly).mock.calls[0]![0].intake).toBeNull();
  }, TIMEOUT);

  it("D57 a re-check log that cannot be written fails the stage but not the run", async () => {
    const h = harness();
    okAgent(h);
    vi.mocked(writeRecheckLog).mockImplementationOnce(() => { throw new Error("cannot write the re-check log"); });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(dailyLog(h)).toContain("cannot write the re-check log");
    const r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "recheck").status).toBe("failed");
    expect(r.recheck).toBeNull();
    expect(r.outcome).toBe("published_full");
  }, TIMEOUT);

  it("D58 a late start skips the re-check and the link check for want of time and cuts the deploy wait to the end limit", async () => {
    const h = harness({ start: "04:21" });
    okAgent(h);
    delete h.env.UT_DEPLOY_WAIT_MS;
    // A re-check log left by an earlier run of the day is not the agent's input when this run does no re-check.
    const stale = path.join(h.root, "logs", `${D}.recheck.json`);
    fs.mkdirSync(path.dirname(stale), { recursive: true });
    fs.writeFileSync(stale, "{}\n");
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    expect(fs.existsSync(stale)).toBe(false);
    const r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "recheck")).toMatchObject({ status: "skipped", note: NOTES.tooLittleTime("04:25") });
    expect(stageOf(r, "links")).toMatchObject({ status: "skipped", note: NOTES.tooLittleTime("04:25") });
    expect(r.recheck).toBeNull();
    expect(r.links).toBeNull();
    expect(vi.mocked(recheckFindings)).not.toHaveBeenCalled();
    expect(vi.mocked(checkLinks)).not.toHaveBeenCalled();
    expect(stageOf(r, "draft")).toMatchObject({ status: "failed" });
    expect(r.error_code).toBe("E_TIMEOUT");
    // The data-only edition is what the site is to show; the wait is what is left before 04:25 less 90 s, never below 0.
    expect(vi.mocked(waitForEdition).mock.calls[0]![1]).toBe("data_only");
    expect(vi.mocked(waitForEdition).mock.calls[0]![2]).toBeLessThanOrEqual(4 * MIN - 90_000);
    expect(vi.mocked(waitForEdition).mock.calls[0]![2]).toBeGreaterThan(60_000);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D59 the deploy check: a site that does not show the edition is noted with the wait it had; one that fails is a failed stage", async () => {
    const h = harness();
    okAgent(h);
    h.site(null);
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    let r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "deploy")).toMatchObject({ status: "ok", note: NOTES.siteNotShowing(0) });
    expect(r.deploy).toMatchObject({ triggered: true, ready_at: null });
    drop(h);

    const g = harness();
    okAgent(g);
    vi.mocked(waitForEdition).mockRejectedValueOnce(new Error("site check broke"));
    expect(await run(g, ["--trigger", "schedule"])).toBe(0);
    r = statusOn(g)!.runs[0]!;
    expect(stageOf(r, "deploy")).toMatchObject({ status: "failed" });
    expect(r.deploy).toEqual({ triggered: true, ready_at: null, shows_date: null, shows_edition: null, shows_issue: null });
    expect(dailyLog(g)).toContain("site check broke");
  }, TIMEOUT);

  it("D60 a link check that throws fails its stage and leaves the links record empty; links not reached in time are noted", async () => {
    const h = harness();
    okAgent(h);
    vi.mocked(checkLinks).mockRejectedValueOnce(new Error("links broke"));
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    let r = statusOn(h)!.runs[0]!;
    expect(stageOf(r, "links").status).toBe("failed");
    expect(r.links).toBeNull();
    expect(dailyLog(h)).toContain("links broke");
    expect(vi.mocked(publishStatus).mock.calls.at(-1)![0].updateArchive).toBeUndefined();
    drop(h);

    const g = harness();
    okAgent(g);
    const real = await vi.importActual<typeof import("@/scripts/recheck")>("@/scripts/recheck");
    vi.mocked(checkLinks).mockImplementationOnce(async (o) => ({ ...(await real.checkLinks(o)), notReached: 3 }));
    expect(await run(g, ["--trigger", "schedule"])).toBe(0);
    r = statusOn(g)!.runs[0]!;
    expect(stageOf(r, "links")).toMatchObject({ status: "ok", note: NOTES.notReached(3) });
  }, TIMEOUT);

  it("D61 a reader's report on a stored finding is read at the re-check, stored with the data-only edition, shown to the agent and answered in the full edition", async () => {
    const body = fs.readFileSync(path.join(REPO, "fixtures", "recheck", "github", "error-report-body.md"), "utf8").replace("phys-2026-0147", findingId("tilings"));
    const h = harness();
    h.fakeAgent({ mode: "ok", draft: pipelineDraft({ answerOpenReport: true }), fetches: pipelineUrls({ answerOpenReport: true }) });
    h.issues([{
      number: 7, title: "Error report", body, state: "open", state_reason: null, created_at: "2026-10-14T01:20:00Z", labels: [{ name: "error-report" }],
    }]);
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(dailyLog(h)).toContain("intake: 1 new report, 0 decided by the owner, 0 not parseable, 0 duplicates.");
    const stored = JSON.parse(h.remoteFile("content/reports.json")!) as { reports: { id: string; issue_number: number; status: string; finding_id: string }[] };
    expect(stored.reports.map((x) => [x.id, x.issue_number, x.status, x.finding_id])).toEqual([
      ["R-0001", expect.any(Number), "upheld", expect.any(String)], ["R-0002", 7, "upheld", findingId("tilings")],
    ]);
    const ctx = JSON.parse(fs.readFileSync(path.join(h.root, "logs", `${D}.context.json`), "utf8")) as { reports: { id: string; status: string }[] };
    expect(ctx.reports.map((x) => [x.id, x.status])).toContainEqual(["R-0002", "open"]);
    const dataOnly = vi.mocked(publishDataOnly).mock.calls[0]![0];
    expect(dataOnly.intake?.map((x) => x.id)).toEqual(["R-0001", "R-0002"]);
    expect(vi.mocked(publishFull).mock.calls[0]![0].intake?.map((x) => x.id)).toEqual(["R-0001", "R-0002"]);
    expect(vi.mocked(intakeReports).mock.calls[0]![0].fetchImpl).toBe(h.deps.fetchImpl);
    const r = statusOn(h)!.runs[0]!;
    expect(r.outcome).toBe("published_full");
    expect(r.recheck).toMatchObject({ reports_new: 1, reports_decided: 0 });
    expect(h.remoteLog().filter((c) => c.subject.startsWith("data-only:"))).toHaveLength(1);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D63 the finish prunes run files older than 60 days by their dates and cache files older than 60 days by their real modification times", async () => {
    const h = harness();
    okAgent(h);
    const day = 24 * 60 * MIN;
    const oldLog = path.join(h.root, "logs", "2026-08-01.daily.log");
    const keptLog = path.join(h.root, "logs", "2026-10-01.daily.log");
    const oldSnap = path.join(h.root, "cache", "snapshots", "old.html");
    const newSnap = path.join(h.root, "cache", "snapshots", "new.html");
    fs.mkdirSync(path.dirname(oldSnap), { recursive: true });
    fs.mkdirSync(path.dirname(oldLog), { recursive: true });
    for (const f of [oldLog, keptLog, oldSnap, newSnap]) fs.writeFileSync(f, "x\n");
    const real = Date.now();
    fs.utimesSync(oldSnap, new Date(real - 61 * day), new Date(real - 61 * day));
    fs.utimesSync(newSnap, new Date(real - 3 * day), new Date(real - 3 * day));
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(fs.existsSync(oldLog)).toBe(false);
    expect(fs.existsSync(keptLog)).toBe(true);
    expect(fs.existsSync(oldSnap)).toBe(false);
    expect(fs.existsSync(newSnap)).toBe(true);
  }, TIMEOUT);

  it("D64 a run that ends in failure copies the draft, the context, the pack and every log of the day to needs-review/D/; a dry run and a clean run copy nothing", async () => {
    const h = harness();
    h.fakeAgent({ mode: "repair", invalidDraft: pipelineInvalidDraft(), repair: pipelineInvalidDraft(), fetches: pipelineUrls() });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const dir = path.join(h.root, "needs-review", D);
    const names = fs.readdirSync(dir).sort();
    for (const n of [`${D}.json`, `${D}.context.json`, `${D}.md`, `${D}.daily.log`, `${D}.validation.json`, `${D}.agent-1.jsonl`, `${D}.agent-2.jsonl`, `${D}.recheck.json`]) {
      expect(names, n).toContain(n);
    }
    expect(fs.readFileSync(path.join(dir, `${D}.daily.log`), "utf8")).toContain("Attempt 2: 1 error, 0 warnings (0 snapshot).");
    expect(JSON.parse(fs.readFileSync(path.join(dir, `${D}.json`), "utf8"))).toEqual(JSON.parse(fs.readFileSync(path.join(h.root, "drafts", `${D}.json`), "utf8")));
    expect(summary(h)).toContain(`needs-review/${D}/`);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D65 a run given no --trigger is a manual one: the record, the log header and the first line say so", async () => {
    const h = harness();
    okAgent(h);
    expect(await run(h, [])).toBe(0);
    expect(statusOn(h)!.runs[0]!.trigger).toBe("manual");
    expect(dailyLog(h).split("\n")[0]).toContain(`for ${D} (manual); Pace data to`);
    expect(runsJsonl(h)).toMatchObject([{ trigger: "manual", outcome: "published_full" }]);
  }, TIMEOUT);

  it("D66 UT_FIXTURE_FEEDS with --dry-run is fine outside the tests too: only a real run is refused", async () => {
    const h = harness();
    okAgent(h);
    h.env.NODE_ENV = "production";
    expect(await run(h, ["--dry-run", "--trigger", "schedule"])).toBe(0);
    expect(summary(h).split("\n")[0]).toBe(`**Unveiling Tracker ${D} · dry run (full edition)**`);
    expect(vi.mocked(collect).mock.calls[0]![0]).toMatchObject({ fixtureOk: true });
  }, TIMEOUT);
});

// ── A run that is stopped ────────────────────────────────────────────────────────────────────────────

describe("daily.ts: a run that is stopped (M1-02, M1-05)", () => {
  /** A stand-in for `process`: it keeps the handlers it is given and records the exits instead of acting on them. */
  function fakeProc() {
    const handlers = new Map<string, ((...a: unknown[]) => void)[]>();
    const exits: number[] = [];
    const stdout = new EventEmitter();
    const stderr = new EventEmitter();
    const proc = {
      on(name: string, fn: (...a: unknown[]) => void) {
        handlers.set(name, [...(handlers.get(name) ?? []), fn]);
        return proc;
      },
      off(name: string, fn: (...a: unknown[]) => void) {
        handlers.set(name, (handlers.get(name) ?? []).filter((f) => f !== fn));
        return proc;
      },
      exit(code?: number) {
        exits.push(code ?? 0);
        return undefined as never;
      },
      stdout,
      stderr,
    };
    return { proc: proc as unknown as GuardedProcess, handlers, exits, stdout, stderr };
  }
  const tmpDirs: string[] = [];
  const tmp = (): string => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "ut-daily-stop-"));
    tmpDirs.push(d);
    return d;
  };
  const lockOf = (dir: string, pid: number): string => {
    const file = path.join(dir, ".lock");
    fs.writeFileSync(file, JSON.stringify({ pid, started: new Date().toISOString() }));
    return file;
  };
  afterEach(() => {
    while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
    killChildren();
  });

  it("G1 SIGTERM, SIGHUP and SIGINT each kill the children the run has going, free this process's lock and exit 128 plus the signal's number", async () => {
    expect(STOP_SIGNALS).toEqual({ SIGHUP: 1, SIGINT: 2, SIGTERM: 15 });
    for (const [name, n] of Object.entries(STOP_SIGNALS)) {
      const f = fakeProc();
      const lock = lockOf(tmp(), process.pid);
      installEntryGuards(lock, f.proc);
      expect(f.handlers.get(name), name).toHaveLength(1);
      const sleeper = runCommand("/bin/sh", ["-c", "exec sleep 600"], { timeoutMs: 600_000 });
      expect(liveChildCount(), name).toBe(1);
      f.handlers.get(name)![0]!();
      expect(f.exits, name).toEqual([128 + n]);
      expect(fs.existsSync(lock), name).toBe(false);
      expect(liveChildCount(), name).toBe(0);
      const r = await sleeper;
      expect(r.signal, name).toBe("SIGKILL");
    }
  }, 30_000);

  it("G2 a lock another process holds is not freed by a stop signal", () => {
    const f = fakeProc();
    const lock = lockOf(tmp(), process.pid + 1);
    installEntryGuards(lock, f.proc);
    f.handlers.get("SIGTERM")![0]!();
    expect(f.exits).toEqual([143]);
    expect(fs.existsSync(lock)).toBe(true);
  });

  it("G3 an error on stdout or stderr is dropped while the guards are in place, and the guards come off again when taken down", () => {
    const f = fakeProc();
    const epipe = Object.assign(new Error("write EPIPE"), { code: "EPIPE" });
    // An EventEmitter with no error listener throws on an error event, as a stream with none does.
    expect(() => f.stdout.emit("error", epipe)).toThrow("EPIPE");
    expect(() => f.stderr.emit("error", epipe)).toThrow("EPIPE");
    const off = installEntryGuards(path.join(tmp(), ".lock"), f.proc);
    expect(() => f.stdout.emit("error", epipe)).not.toThrow();
    expect(() => f.stderr.emit("error", epipe)).not.toThrow();
    off();
    expect(() => f.stdout.emit("error", epipe)).toThrow("EPIPE");
    expect(() => f.stderr.emit("error", epipe)).toThrow("EPIPE");
    for (const name of Object.keys(STOP_SIGNALS)) expect(f.handlers.get(name), name).toEqual([]);
  });

  /** A script that stands in for the restarted copy: it records what it was started with, then waits, and a SIGTERM ends it with 143. */
  function childScript(dir: string): string {
    const file = path.join(dir, "child.cjs");
    fs.writeFileSync(file, [
      'const fs = require("node:fs");',
      "const [ready, ...rest] = process.argv.slice(2);",
      // The handler comes first: the ready file is what the test waits for before it signals, so the signal can never meet a copy without one.
      'process.on("SIGTERM", () => process.exit(143));',
      'fs.writeFileSync(ready, JSON.stringify({ argv: rest, reexec: process.env.UT_REEXEC, cwd: process.cwd(), pid: process.pid }));',
      'if (rest.includes("--exit7")) process.exit(7);',
      'if (rest.includes("--selfkill")) process.kill(process.pid, "SIGKILL");',
      "setInterval(() => {}, 1000);",
      "",
    ].join("\n"));
    return file;
  }

  it("G4 spawnSelf starts the program with the arguments and UT_REEXEC=1 in this folder and returns its exit code; one that cannot start, or dies by a signal, is exit 1", async () => {
    const dir = tmp();
    const ready = path.join(dir, "ready.json");
    expect(await spawnSelf([ready, "--trigger", "schedule", "--exit7"], process.execPath, childScript(dir))).toBe(7);
    expect(JSON.parse(fs.readFileSync(ready, "utf8"))).toMatchObject({ argv: ["--trigger", "schedule", "--exit7"], reexec: "1", cwd: process.cwd() });
    expect(await spawnSelf([], path.join(dir, "no-such-program"), "scripts/daily.ts")).toBe(1);
    // A copy that was killed by a signal has no exit code: that is a failure, never a success.
    expect(await spawnSelf([ready, "--selfkill"], process.execPath, childScript(dir))).toBe(1);
  }, 30_000);

  it("G5 a stop signal is passed on to the restarted copy, which the run waits for: its own exit code comes back", async () => {
    const dir = tmp();
    const ready = path.join(dir, "ready.json");
    const f = fakeProc();
    installEntryGuards(path.join(dir, ".lock"), f.proc);
    const waiting = spawnSelf([ready], process.execPath, childScript(dir));
    // The file counts once it parses: a reader can meet it between its creation and its content.
    const readyPid = (): number | null => {
      try {
        return (JSON.parse(fs.readFileSync(ready, "utf8")) as { pid: number }).pid;
      } catch {
        return null;
      }
    };
    expect(await until(() => readyPid() !== null, 30_000)).toBe(true);
    const childPid = readyPid()!;
    try {
      f.handlers.get("SIGTERM")![0]!(); // the child's handler was in place before it wrote the file
      // A copy that was never told to stop waits for ever: 20 seconds is the failure.
      expect(await Promise.race([waiting, new Promise<number>((r) => setTimeout(() => r(-1), 20_000))])).toBe(143);
      expect(f.exits).toEqual([143]);
    } finally {
      try { process.kill(childPid, "SIGKILL"); } catch { /* gone */ }
    }
  }, 60_000);

  it("G6 the file's own entry installs the guards, on the run's own lock, before it starts main()", () => {
    const src = fs.readFileSync(path.join(REPO, "scripts", "daily.ts"), "utf8");
    const entry = src.slice(src.indexOf("if (process.argv[1] && import.meta.url"));
    expect(entry).toMatch(/installEntryGuards\(runPaths\(process\.cwd\(\), taipeiToday\(new Date\(\)\)\)\.lock\);\s*main\(\)\.then\(\(code\) => process\.exit\(code\)\);/);
  });

  const TSX_LOADER = pathToFileURL(path.join(REPO, "node_modules", "tsx", "dist", "loader.mjs")).href;
  const DAILY_URL = pathToFileURL(path.join(REPO, "scripts", "daily.ts")).href;
  /**
   * The entry's two steps (the guards, then main()) in a script of their own, run by tsx in the harness's clone with its stand-ins (a stub
   * for the keychain and for GitHub's probe, the harness clock as an offset): the real entry reads the macOS keychain and the real network.
   */
  function standIn(h: Harness, argv: string[]): ChildProcess {
    const script = path.join(h.base, "daily-stand-in.mts");
    fs.writeFileSync(script, [
      `import { installEntryGuards, main } from ${JSON.stringify(DAILY_URL)};`,
      "const [lock, repo, offset, ...argv] = process.argv.slice(2);",
      "installEntryGuards(lock);",
      "const code = await main(argv, {",
      "  now: () => Date.now() + Number(offset),",
      '  arch: "arm64",',
      "  repo,",
      '  readToken: async () => "stand-in-token-0123456789",',
      "  fetchImpl: (async () => new Response(null, { status: 200 })) as typeof fetch,",
      "});",
      "process.exit(code);",
      "",
    ].join("\n"));
    return spawn(process.execPath, ["--import", TSX_LOADER, script, runPaths(h.root, D).lock, h.remote, String(h.clock() - Date.now()), ...argv], {
      cwd: h.root, env: { ...process.env, ...h.env } as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"],
    });
  }
  const closing = (c: ChildProcess) => new Promise<[number | null, NodeJS.Signals | null]>((resolve) => c.on("close", (code, signal) => resolve([code, signal])));

  it("G7 a run whose stdout is closed still finishes: its log goes to the file, and its summary and its runs.jsonl line are written", async () => {
    const h = harness();
    okAgent(h);
    const child = standIn(h, ["--dry-run", "--data-only", "--trigger", "schedule"]);
    child.stdout!.destroy(); // the reader of the command's output goes away before the first line
    let err = "";
    child.stderr!.setEncoding("utf8").on("data", (c: string) => (err += c));
    const closed = closing(child);
    try {
      expect(await closed).toEqual([0, null]);
    } finally {
      child.kill("SIGKILL");
    }
    expect(err).not.toContain("EPIPE");
    expect(summary(h).split("\n")[0]).toMatch(/dry run/);
    expect(dailyLog(h)).toContain(LINES.runEnded("dry_run"));
    expect(runsJsonl(h)).toMatchObject([{ trigger: "dry_run", outcome: "dry_run" }]);
  }, 150_000);

  it("G8 a SIGTERM to a run that is waiting on the agent kills the agent, frees the lock and exits 143", async () => {
    const h = harness();
    const pidFile = path.join(h.base, "agent.pid");
    h.fakeAgent({ mode: "hang", draft: pipelineDraft(), pidFile });
    const child = standIn(h, ["--dry-run", "--trigger", "schedule"]);
    child.stdout!.resume();
    child.stderr!.resume();
    const closed = closing(child);
    let pid = 0;
    try {
      expect(await until(() => readPid(pidFile) !== null, 120_000)).toBe(true);
      pid = readPid(pidFile)!;
      expect(alive(pid)).toBe(true);
      expect(fs.existsSync(runPaths(h.root, D).lock)).toBe(true);
      child.kill("SIGTERM");
      expect(await closed).toEqual([143, null]);
      expect(await until(() => !alive(pid), 10_000)).toBe(true);
      expect(fs.existsSync(runPaths(h.root, D).lock)).toBe(false);
    } finally {
      if (pid > 0) try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ }
      child.kill("SIGKILL");
    }
  }, 180_000);
});

// ── The OpenAlex key ─────────────────────────────────────────────────────────────────────────────────

describe("daily.ts: the OpenAlex key reaches the metrics and the rung watch's rerun read, and nothing else (M1-03)", () => {
  const KEY = "oa-key-SENTINEL-0123456789abcdef";

  it("K1 metricsKey: a given reader decides, a fixture run has no key and never reads the keychain, any other run reads it", () => {
    expect(metricsKey(asEnv({}), () => KEY)).toBe(KEY);
    expect(metricsKey(asEnv({ UT_FIXTURE_FEEDS: "/feeds" }), () => KEY)).toBe(KEY);
    expect(metricsKey(asEnv({}), () => null)).toBeNull();
    expect(vi.mocked(readOpenAlexKey)).not.toHaveBeenCalled();
    expect(metricsKey(asEnv({ UT_FIXTURE_FEEDS: "/feeds" }))).toBeNull();
    expect(vi.mocked(readOpenAlexKey)).not.toHaveBeenCalled();
    vi.mocked(readOpenAlexKey).mockReturnValueOnce(KEY);
    expect(metricsKey(asEnv({}))).toBe(KEY);
    expect(vi.mocked(readOpenAlexKey)).toHaveBeenCalledTimes(1);
  });

  it("K2 stage 3 hands the key to runMetrics, and the key is in no log, no file, no record and no output of the run", async () => {
    const h = harness();
    okAgent(h);
    const call = vi.mocked(runMetrics).getMockImplementation()!;
    const seen: (string | null | undefined)[] = [];
    // The metrics themselves run keyless here (the fixtures have no key to answer to): the case is what main() hands over.
    vi.mocked(runMetrics).mockImplementationOnce(async (o) => {
      seen.push(o.apiKey);
      return call({ ...o, apiKey: null });
    });
    expect(await run(h, ["--trigger", "schedule"], { readOpenAlexKey: () => KEY })).toBe(0);
    expect(seen).toEqual([KEY]);
    expect(holding(h, KEY)).toEqual([]);
    expect(JSON.stringify([logSpy!.mock.calls, errSpy!.mock.calls])).not.toContain(KEY);
    expect(JSON.stringify(statusOn(h))).not.toContain(KEY);
    expect(h.remoteLog().length).toBeGreaterThan(0);
  }, TIMEOUT);

  it("K3 a fixture run with no reader gives runMetrics and the rung watch no key and reads no keychain", async () => {
    const h = harness();
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(vi.mocked(runMetrics).mock.calls).toHaveLength(1);
    expect(vi.mocked(runMetrics).mock.calls[0]![0].apiKey).toBeNull();
    expect(vi.mocked(recheckFindings).mock.calls[0]![0].openalexKey).toBeNull();
    expect(vi.mocked(readOpenAlexKey)).not.toHaveBeenCalled();
  }, TIMEOUT);

  it("K4 the key is read once and the rung watch's rerun read gets it; the key is in no log, file or record; a reader that throws is a keyless morning", async () => {
    const h = harness();
    okAgent(h);
    let reads = 0;
    // The re-check runs keyless here (the fixture feeds answer no keyed request): the case is what main() hands over.
    const real = await vi.importActual<typeof import("../scripts/recheck")>("../scripts/recheck");
    vi.mocked(recheckFindings).mockImplementationOnce((o) => real.recheckFindings({ ...o, openalexKey: null }));
    expect(await run(h, ["--trigger", "schedule"], { readOpenAlexKey: () => { reads += 1; return KEY; } })).toBe(0);
    expect(reads).toBe(1);
    expect(vi.mocked(recheckFindings).mock.calls[0]![0].openalexKey).toBe(KEY);
    expect(vi.mocked(runMetrics).mock.calls[0]![0].apiKey).toBe(KEY);
    expect(holding(h, KEY)).toEqual([]);
    expect(JSON.stringify([logSpy!.mock.calls, errSpy!.mock.calls])).not.toContain(KEY);
    expect(JSON.stringify(statusOn(h))).not.toContain(KEY);
    drop(h);

    // A reader that throws: no key for either, the morning goes on and publishes.
    const g = harness();
    okAgent(g);
    expect(await run(g, ["--trigger", "schedule"], { readOpenAlexKey: () => { throw new Error("keychain unreadable"); } })).toBe(0);
    expect(vi.mocked(runMetrics).mock.calls.at(-1)![0].apiKey).toBeNull();
    expect(vi.mocked(recheckFindings).mock.calls.at(-1)![0].openalexKey).toBeNull();
    expect(dailyLog(g)).toContain("keychain unreadable");
    expect(statusOn(g)!.runs[0]!.outcome).toBe("published_full");
  }, TIMEOUT * 2);
});

// ── An unusable logs/ ────────────────────────────────────────────────────────────────────────────────

describe("daily.ts: a logs/ the run cannot write (S1-03)", () => {
  const LINE_TEXT = (code: string) =>
    `The run cannot write its log: logs/ is not a usable folder (${code}). Nothing was run; make logs/ a folder this user can write to.`;
  const listing = (dir: string): string[] => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).map((e) => path.join(e.parentPath, e.name)).sort();

  function expectRefused(h: Harness, before: string[], code: string): void {
    const calls = errSpy!.mock.calls.flat().map(String);
    expect(calls).toEqual([LINE_TEXT(code)]);
    expect(calls[0]).not.toMatch(/\n\s+at /); // no stack trace
    expect(listing(h.root)).toEqual(before); // no lock, no summary, no runs.jsonl, no folder
    expect(h.remoteLog()).toEqual([]);
    for (const fn of [collect, runMetrics, runAgent, publishStatus, publishDataOnly, publishFull]) expect(vi.mocked(fn)).not.toHaveBeenCalled();
  }

  it("L1 a file named logs gives one plain line on stderr and exit 1, with no stack, no record and nothing written", async () => {
    const h = harness();
    okAgent(h);
    fs.writeFileSync(path.join(h.root, "logs"), "not a folder\n");
    const before = listing(h.root);
    expect(await run(h, ["--trigger", "schedule"])).toBe(1);
    expectRefused(h, before, "EEXIST");
    expect(fs.readFileSync(path.join(h.root, "logs"), "utf8")).toBe("not a folder\n");
  }, TIMEOUT);

  it("L3 a checkout with no logs/ folder yet is no refusal: the run makes it and goes on", async () => {
    const h = harness();
    okAgent(h);
    expect(fs.existsSync(path.join(h.root, "logs"))).toBe(false);
    expect(await run(h, ["--trigger", "schedule"], { arch: "x64" })).toBe(1); // stops at preflight step 1, with its summary
    expect(summary(h).split("\n")[0]).toBe(`**Unveiling Tracker ${D} · failed** (E_ARCH)`);
    expect(errSpy!.mock.calls.flat().join("\n")).not.toContain("The run cannot write its log");
  }, TIMEOUT);

  it("L2 a logs/ the user cannot write to is refused the same way (the permission check is the one that sees it, whoever runs the test)", async () => {
    const h = harness();
    okAgent(h);
    fs.mkdirSync(path.join(h.root, "logs"));
    const before = listing(h.root);
    const real = fs.accessSync;
    const spy = vi.spyOn(fs, "accessSync").mockImplementation(((p: fs.PathLike, mode?: number) => {
      if (String(p) === path.join(h.root, "logs")) throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
      return real(p, mode);
    }) as typeof fs.accessSync);
    try {
      expect(await run(h, ["--trigger", "schedule"])).toBe(1);
    } finally {
      spy.mockRestore();
    }
    expectRefused(h, before, "EACCES");
  }, TIMEOUT);
});

// ── A context that cannot be built ───────────────────────────────────────────────────────────────────

describe("daily.ts: a failure inside the run that is not the agent's (S1-04)", () => {
  it("I1 a context that cannot be built is E_INTERNAL at the draft stage: no agent call, the data-only edition stands, exit 3", async () => {
    const h = harness();
    okAgent(h);
    vi.mocked(buildContext).mockImplementationOnce(() => {
      throw new Error("the context could not be built");
    });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ outcome: "published_data_only", error_code: "E_INTERNAL" });
    expect(stageOf(r[0]!, "draft").status).toBe("failed");
    expect(stageOf(r[0]!, "validate").status).not.toBe("ok");
    expect(vi.mocked(runAgent)).not.toHaveBeenCalled();
    expect(agentRuns(h)).toEqual([]);
    expect(briefOn(h)!.edition).toBe("data_only");
    expect(runsJsonl(h)).toMatchObject([{ outcome: "published_data_only", error_code: "E_INTERNAL" }]);
    expect(summary(h).split("\n")[0]).toContain("(E_INTERNAL)");
    expectContentOnly(h);
  }, TIMEOUT);
});

// ── What the agent's files hold ──────────────────────────────────────────────────────────────────────

describe("daily.ts: the sign-in token stays out of every file (S1-05)", () => {
  const TOKEN = "sk-sentinel-oauth-0123456789-ABCDEFGHIJ";
  const MARKER = "agent-stderr-marker-7731";
  const STDERR = `trying with ${TOKEN} then ${TOKEN} again; ${MARKER}`;
  const SCRUBBED = `trying with ${TOKEN_REMOVED} then ${TOKEN_REMOVED} again; ${MARKER}\n`;

  it("S1 a token in the keychain reply and in the agent's stderr is found in no file of logs/, drafts/, needs-review/, cache/, packs/ or content/, nor in any output", async () => {
    const h = harness();
    h.token(TOKEN);
    h.fakeAgent({ mode: "ok", draft: pipelineDraft(), fetches: pipelineUrls(), stderrText: STDERR });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(holding(h, TOKEN)).toEqual([]);
    expect(holding(h, MARKER)).toEqual([path.join(h.root, "logs", `${D}.agent-1.jsonl.stderr`)]);
    expect(fs.readFileSync(path.join(h.root, "logs", `${D}.agent-1.jsonl.stderr`), "utf8")).toBe(SCRUBBED);
    expect(JSON.stringify([logSpy!.mock.calls, errSpy!.mock.calls])).not.toContain(TOKEN);
    expect(fs.readFileSync(path.join(h.root, "logs", `${D}.agent-1.jsonl`), "utf8")).not.toContain(TOKEN);
    expect(h.agentCalls().every((c) => !JSON.stringify(c).includes(TOKEN))).toBe(true);
    drop(h);

    // A failing morning keeps copies of the day's files in needs-review/: they are as clean.
    const g = harness();
    g.token(TOKEN);
    g.fakeAgent({ mode: "nodraft", stderrText: STDERR });
    expect(await run(g, ["--trigger", "schedule"])).toBe(3);
    const copies = path.join(g.root, "needs-review", D);
    expect(fs.existsSync(path.join(copies, `${D}.agent-1.jsonl.stderr`))).toBe(true);
    expect(holding(g, TOKEN)).toEqual([]);
    expect(fs.readFileSync(path.join(copies, `${D}.agent-1.jsonl.stderr`), "utf8")).toBe(SCRUBBED);
    expect(JSON.stringify([logSpy!.mock.calls, errSpy!.mock.calls])).not.toContain(TOKEN);
  }, TIMEOUT);

  it("S2 a repair round's files are scrubbed too", async () => {
    const h = harness();
    h.token(TOKEN);
    h.fakeAgent({ mode: "repair", invalidDraft: pipelineInvalidDraft(), repair: pipelineDraft(), fetches: pipelineUrls(), stderrText: STDERR });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(fs.existsSync(path.join(h.root, "logs", `${D}.agent-1-repair-1.jsonl.stderr`))).toBe(true);
    expect(holding(h, TOKEN)).toEqual([]);
  }, TIMEOUT);

  it("S3 scrubToken: every occurrence in the transcript and in the stderr file goes, a missing file is nothing, and a short token is no token", () => {
    expect(TOKEN_REMOVED).toBe("[token removed]"); // the text SPEC §8.2 names
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ut-scrub-"));
    try {
      const f = path.join(dir, "a.jsonl");
      fs.writeFileSync(f, `{"x":"${TOKEN}"}\n${TOKEN}\n`);
      fs.writeFileSync(`${f}.stderr`, `err ${TOKEN}`);
      scrubToken(f, TOKEN);
      expect(fs.readFileSync(f, "utf8")).toBe(`{"x":"${TOKEN_REMOVED}"}\n${TOKEN_REMOVED}\n`);
      expect(fs.readFileSync(`${f}.stderr`, "utf8")).toBe(`err ${TOKEN_REMOVED}`);
      expect(() => scrubToken(path.join(dir, "missing.jsonl"), TOKEN)).not.toThrow();
      fs.writeFileSync(f, "a b c d\n");
      scrubToken(f, "b");
      scrubToken(f, "");
      scrubToken(f, null);
      expect(fs.readFileSync(f, "utf8")).toBe("a b c d\n");
      // The line is at 8 characters: seven is no token and eight is one, so a short word that a transcript holds is never rewritten but the
      // shortest real token still goes.
      fs.writeFileSync(f, "x abcdefg y abcdefgh z\n");
      scrubToken(f, "abcdefg");
      expect(fs.readFileSync(f, "utf8"), "a 7-character value is no token").toBe("x abcdefg y abcdefgh z\n");
      scrubToken(f, "abcdefgh");
      expect(fs.readFileSync(f, "utf8"), "an 8-character token is scrubbed").toBe(`x abcdefg y ${TOKEN_REMOVED} z\n`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// ── Housekeeping ─────────────────────────────────────────────────────────────────────────────────────

describe("daily.ts: the run's own files are never pruned (S1-06)", () => {
  it("P1 a dry run for a date older than the keep window keeps its own files while another old date's go", async () => {
    const h = harness();
    okAgent(h);
    const old = "2026-08-01"; // 74 days before 2026-10-14, 14 past the 60 kept
    const other = path.join(h.root, "logs", "2026-07-31.daily.log");
    fs.mkdirSync(path.dirname(other), { recursive: true });
    fs.writeFileSync(other, "x\n");
    expect(await run(h, ["--dry-run", "--date", old, "--trigger", "schedule"])).toBe(0);
    expect(fs.existsSync(other)).toBe(false);
    for (const n of [`${old}.daily.log`, `${old}.summary.md`]) expect(fs.existsSync(path.join(h.root, "logs", n)), n).toBe(true);
    expect(fs.readFileSync(path.join(h.root, "logs", `${old}.summary.md`), "utf8")).toContain(`dry run`);
  }, TIMEOUT);
});

// ── 11:00:00.000 ─────────────────────────────────────────────────────────────────────────────────────

describe("daily.ts: 11:00:00.000 is too late, as publish.ts has it (S1-07)", () => {
  it("T1 a run that starts at exactly 11:00:00.000 is skipped as too late: one status commit, no collect", async () => {
    const h = harness({ start: "11:00" });
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"], { now: () => at(D, "11:00") })).toBe(0);
    const r = statusOn(h)!.runs;
    expect(r).toHaveLength(1);
    expect(r[0]!.outcome).toBe("skipped");
    expect(stageOf(r[0]!, "preflight").note).toBe(NOTES.tooLate("11:00"));
    expect(subjects(h)).toHaveLength(1);
    expect(vi.mocked(collect)).not.toHaveBeenCalled();
    expect(h.agentCalls()).toEqual([]);
    expect(briefOn(h)).toBeNull();
  }, TIMEOUT);

  it("T2 11:00:00.000 reached during collect: the data-only edition is not published (E_TOO_LATE), as one second after would", async () => {
    const h = harness({ start: "10:50" });
    okAgent(h);
    const call = vi.mocked(collect).getMockImplementation()!;
    let pinned = false;
    vi.mocked(collect).mockImplementationOnce(async (o) => {
      const r = await call(o);
      pinned = true;
      return r;
    });
    expect(await run(h, ["--trigger", "schedule"], { now: () => (pinned ? at(D, "11:00") : h.clock()) })).toBe(1);
    const r = statusOn(h)!.runs[0]!;
    expect(r).toMatchObject({ outcome: "failed", error_code: "E_TOO_LATE" });
    expect(stageOf(r, "data_only")).toMatchObject({ status: "skipped", note: NOTES.tooLate("11:00") });
    expect(vi.mocked(publishDataOnly)).not.toHaveBeenCalled();
    expect(briefOn(h)).toBeNull();
    expectContentOnly(h);
  }, TIMEOUT);

  it("T3 11:00:00.000 reached before the publish stage: E_TOO_LATE, publishFull is not called, the data-only edition stands", async () => {
    const h = harness({ start: "10:15" });
    okAgent(h, "2026-10-14T10:20:00+08:00");
    let pinned = false;
    const zhSeam = async (i: ZhSeamInput): Promise<ZhSeamResult> => {
      pinned = true;
      return zhSeamP3(i);
    };
    expect(await run(h, ["--trigger", "manual", "--no-deadline"], { zhSeam, now: () => (pinned ? at(D, "11:00") : h.clock()) })).toBe(3);
    const r = statusOn(h)!.runs[0]!;
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_TOO_LATE" });
    expect(stageOf(r, "publish").status).toBe("failed");
    expect(vi.mocked(publishFull)).not.toHaveBeenCalled();
    expect(briefOn(h)!.edition).toBe("data_only");
  }, TIMEOUT);
});

// ── The worst cases for time ─────────────────────────────────────────────────────────────────────────

describe("daily.ts: an agent that uses all its time still leaves the morning done before 04:25 (S1-01)", () => {
  /**
   * Makes each agent call use its whole budget on the run's clock: the real call is cut to `realMs` (a hung fake is killed by that timeout),
   * and the clock then moves to the call's start plus the budget it was given. `seen` records each call's start and budget.
   */
  function burnAgentTime(h: Harness, realMs = 1_500) {
    const call = vi.mocked(runAgent).getMockImplementation()!;
    const seen: { kind: "attempt" | "repair"; at: number; budget: number }[] = [];
    vi.mocked(runAgent).mockImplementation(async (prompt, cfg, o) => {
      const at0 = h.clock();
      seen.push({ kind: o.resume ? "repair" : "attempt", at: at0, budget: o.timeoutMs! });
      const r = await call(prompt, cfg, { ...o, timeoutMs: Math.min(o.timeoutMs!, realMs) });
      h.clock.set(at0 + o.timeoutMs!);
      return r;
    });
    return { seen, restore: () => vi.mocked(runAgent).mockImplementation(call) };
  }
  /** Each snapshot round takes its whole 3 minutes on the run's clock. */
  function burnSnapshotTime(h: Harness) {
    const call = vi.mocked(snapshotUrls).getMockImplementation()!;
    vi.mocked(snapshotUrls).mockImplementation(async (o) => {
      const at0 = h.clock();
      const r = await call(o);
      h.clock.set(at0 + P3_LIMITS.snapshotRoundMs);
      return r;
    });
    return { restore: () => vi.mocked(snapshotUrls).mockImplementation(call) };
  }
  const HARD_STOP = at(D, "04:25");

  for (const c of [
    { start: "03:15", calls: 2 },
    { start: "03:29", calls: 2 },
    { start: "03:50", calls: 1 },
  ]) {
    it(`B1 a start at ${c.start} with an agent that hangs through every budget: it ends before 04:25 with E_TIMEOUT, the data-only edition intact, exit 3`, async () => {
      const h = harness({ start: c.start });
      h.fakeAgent({ mode: "hang", draft: pipelineDraft() });
      const b = burnAgentTime(h);
      try {
        expect(await run(h, ["--trigger", "schedule"])).toBe(3);
      } finally {
        b.restore();
      }
      // A 03:50 start may spend its first seconds before the budget check: with under 10 minutes left no call is made at all.
      expect(b.seen.length, JSON.stringify(b.seen)).toBeLessThanOrEqual(c.calls);
      if (c.start !== "03:50") expect(b.seen).toHaveLength(c.calls);
      for (const call of b.seen) {
        expect(call.kind).toBe("attempt");
        expect(call.budget).toBeGreaterThanOrEqual(P3_LIMITS.agentMinMs);
        expect(call.at + call.budget).toBeLessThan(HARD_STOP);
      }
      // Attempt 2 starts no later than the Chinese pass's start time, and its budget stops short of the hard stop less the pass's reserve.
      if (b.seen[1]) {
        expect(b.seen[1].at).toBeLessThanOrEqual(at(D, "04:05"));
        expect(b.seen[1].at + b.seen[1].budget).toBeLessThanOrEqual(HARD_STOP - CONFIG.budgets.zh_reserve_minutes * MIN - P3_LIMITS.agentReserveMs + 60_000);
      }
      expect(h.clock()).toBeLessThan(HARD_STOP);
      const runs = statusOn(h)!.runs;
      expect(runs.map((r) => r.error_code)).toEqual(runs.map(() => "E_TIMEOUT"));
      expect(runs.at(-1)).toMatchObject({ outcome: "published_data_only", error_code: "E_TIMEOUT" });
      expect(briefOn(h)!.edition).toBe("data_only");
      expect(subjects(h).some((s) => s.startsWith("edition:"))).toBe(false);
      expect(runsJsonl(h)).toMatchObject([{ outcome: "published_data_only", error_code: "E_TIMEOUT" }]);
      expect(fs.existsSync(path.join(h.root, "logs", ".lock"))).toBe(false);
      expectContentOnly(h);
    }, TIMEOUT);
  }

  it("B2 the full worst case, a 03:29 start (20 minutes of agent, 3 of snapshots, two repairs of 6): the draft never validates, and the end is before 04:25 with the data-only edition intact", async () => {
    const h = harness({ start: "03:29" });
    h.fakeAgent({ mode: "repair", invalidDraft: pipelineInvalidDraft(), repair: pipelineInvalidDraft(), fetches: pipelineUrls() });
    const b = burnAgentTime(h);
    const s = burnSnapshotTime(h);
    try {
      expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    } finally {
      b.restore();
      s.restore();
    }
    expect(b.seen.map((x) => x.kind)).toEqual(["attempt", "repair", "repair"]);
    near(b.seen[0]!.budget, 20 * MIN, 30_000);
    expect(b.seen[1]!.budget).toBe(6 * MIN);
    expect(b.seen[2]!.budget).toBe(6 * MIN);
    const end = h.clock();
    expect(end).toBeGreaterThan(at(D, "04:00"));
    expect(end).toBeLessThan(HARD_STOP);
    const runs = statusOn(h)!.runs;
    expect(runs).toHaveLength(1); // past the 03:50 retry cutoff: no second attempt
    expect(runs[0]).toMatchObject({ outcome: "published_data_only", error_code: "E_VALIDATION" });
    expect(dailyLog(h)).toContain(LINES.noRetry("cutoff", "03:50"));
    expect(briefOn(h)!.edition).toBe("data_only");
    expect(subjects(h).some((x) => x.startsWith("edition:"))).toBe(false);
    expect(Date.parse(runs[0]!.finished_at!)).toBeLessThan(HARD_STOP);
    expectContentOnly(h);
  }, TIMEOUT);
});

// ── The agent's failure modes ────────────────────────────────────────────────────────────────────────

describe("daily.ts: an agent that hangs, crashes or leaves a bad file (F1-05)", () => {
  it("F1 a call that hangs ends at its timeout as E_TIMEOUT, and the clock decides the retry: attempt 2 runs and publishes the full edition", async () => {
    const h = harness({ start: "03:20" });
    h.fakeAgent({ mode: "ok", attemptModes: ["hang", "ok"], draft: pipelineDraft(), fetches: pipelineUrls() });
    // The first call is cut to a second and a half of real time; the clock then moves by the whole budget the call was given.
    const call = vi.mocked(runAgent).getMockImplementation()!;
    vi.mocked(runAgent).mockImplementationOnce(async (prompt, cfg, o) => {
      const at0 = h.clock();
      const r = await call(prompt, cfg, { ...o, timeoutMs: 1_500 });
      h.clock.set(at0 + o.timeoutMs!);
      return r;
    });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const runs = statusOn(h)!.runs;
    expect(runs.map((r) => [r.trigger, r.outcome, r.error_code])).toEqual([["schedule", "published_data_only", "E_TIMEOUT"], ["retry", "published_full", null]]);
    const agent = parsedLog(h).filter((l) => l.kind === "agent");
    expect(agent[0]).toMatchObject({ attempt: 1, exitCode: null, timedOutMin: expect.any(Number) });
    expect(agent[1]).toMatchObject({ attempt: 2, exitCode: 0, timedOutMin: null });
    expect(dailyLog(h)).toContain(LINES.noDraft(1));
    expect(briefOn(h)!.edition).toBe("full");
    expectContentOnly(h);
  }, TIMEOUT);

  it("F2 a call that dies after writing a valid draft, with no result event, is judged by the draft: it validates and publishes, exit 0", async () => {
    const h = harness();
    h.fakeAgent({ mode: "crash", draft: pipelineDraft(), fetches: pipelineUrls() });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const runs = statusOn(h)!.runs;
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ outcome: "published_full", error_code: null, attempt: 1 });
    expect(parsedLog(h).find((l) => l.kind === "agent")).toMatchObject({ attempt: 1, exitCode: 1, timedOutMin: null });
    expect(agentRuns(h)).toHaveLength(1);
    expect(briefOn(h)!.edition).toBe("full");
    expectContentOnly(h);
  }, TIMEOUT);

  it("F3 a draft that validates after the hard stop but before 11:00 is not published: publishFull stops at its deadline, the run ends E_PUBLISH with the data-only edition standing, exit 3", async () => {
    const h = harness();
    okAgent(h);
    // Stage 8 runs between the validation and the publish stage: the clock passes 04:25 there.
    const zhSeam = async (i: ZhSeamInput): Promise<ZhSeamResult> => {
      h.clock.set(at(D, "04:26"));
      return zhSeamP3(i);
    };
    expect(await run(h, ["--trigger", "schedule"], { zhSeam })).toBe(3);
    const r = statusOn(h)!.runs[0]!;
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_PUBLISH" });
    expect(stageOf(r, "validate").status).toBe("ok");
    expect(stageOf(r, "publish").status).toBe("failed");
    expect(vi.mocked(publishFull)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(publishFull).mock.calls[0]![0].deadline).toBe(at(D, "04:25") - P3_LIMITS.publishFullMarginMs);
    expect(dailyLog(h)).toContain("the run's deadline has passed");
    expect(briefOn(h)!.edition).toBe("data_only");
    expect(summary(h).split("\n")[0]).toContain("(E_PUBLISH)");
    expect(subjects(h).some((s) => s.startsWith("edition:"))).toBe(false);
    expectContentOnly(h);
  }, TIMEOUT);

  const draftFile = (h: Harness) => path.join(h.root, "drafts", `${D}.json`);
  function expectOnlySchemaIssues(h: Harness): void {
    const runs = statusOn(h)!.runs;
    expect(runs.map((r) => [r.outcome, r.error_code])).toEqual([["published_data_only", "E_VALIDATION"], ["published_data_only", "E_VALIDATION"]]);
    for (const r of runs) expect(r.validation).toMatchObject({ errors: 1, codes: ["SCHEMA"] });
    expect(briefOn(h)!.edition).toBe("data_only");
    expect(subjects(h).some((s) => s.startsWith("edition:"))).toBe(false);
    expect(summary(h).split("\n")[0]).toContain("(E_VALIDATION)");
    const validation = JSON.parse(fs.readFileSync(path.join(h.root, "logs", `${D}.validation.json`), "utf8")) as { errors: { code: string }[] };
    expect(validation.errors.map((e) => e.code)).toEqual(["SCHEMA"]);
    expectContentOnly(h);
  }

  it("F4 an empty file where the draft belongs is one SCHEMA issue: the agent is asked to repair it, then retried, and the data-only edition stands", async () => {
    const h = harness();
    h.fakeAgent({ mode: "nodraft", touch: [draftFile(h)] });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    expect(fs.readFileSync(draftFile(h), "utf8")).toBe("");
    expect(agentRuns(h)).toHaveLength(6); // two attempts, each with its two repair rounds
    expectOnlySchemaIssues(h);
  }, TIMEOUT);

  it("F5 a folder where the draft belongs is the same one SCHEMA issue in every round, and each attempt clears the folder before the agent writes", async () => {
    const h = harness();
    h.fakeAgent({ mode: "nodraft" });
    const call = vi.mocked(runAgent).getMockImplementation()!;
    vi.mocked(runAgent).mockImplementation(async (...args) => {
      const r = await call(...args);
      fs.rmSync(draftFile(h), { recursive: true, force: true });
      fs.mkdirSync(draftFile(h));
      return r;
    });
    try {
      expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    } finally {
      vi.mocked(runAgent).mockImplementation(call);
    }
    expect(agentRuns(h)).toHaveLength(6);
    expect(fs.statSync(draftFile(h)).isDirectory()).toBe(true);
    expectOnlySchemaIssues(h);
  }, TIMEOUT);
});

// ── R3: the Saturday and its weekly issue (SPEC §8.2 "Saturday", stage 9a) ───────────────────────────────────────────────────────────

/** The Saturday's own date, as the cases below read the world. */
const S = PIPELINE_SATURDAY;

/** A stage-9a result with a draft: `developments` entries in the draft's list, a new Learn piece when `learnNew`. Only what the run reads is filled in. */
function issueOk(o: {
  developments?: number; learnNew?: boolean; repairs?: number; agentMs?: number; transcripts?: Transcript[]; droppedRepair?: boolean; attempted?: boolean;
} = {}): IssueStageResult {
  const draft = {
    developments: Array.from({ length: o.developments ?? 3 }, (_, i) => ({ finding_id: `stand-in-${i + 1}` })),
    learn: { new: o.learnNew ? { id: "stand-in-learn" } : null },
  } as unknown as DraftIssue;
  return {
    ok: true, cause: null, draft, evidence: { texts: {}, types: {}, fetched: [] } as unknown as Evidence, validation: { errors: [], warnings: [] } as unknown as ValidationResult,
    attempted: o.attempted ?? true, repairs: o.repairs ?? 0, transcripts: o.transcripts ?? [], agentMs: o.agentMs ?? 90_000, snapshots: {}, droppedRepair: o.droppedRepair ?? false,
  };
}

/** A stage-9a result with no draft: `cause` is the stage's own. */
function issueFailed(cause: IssueStageCause, o: { attempted?: boolean; repairs?: number; agentMs?: number; transcripts?: Transcript[] } = {}): IssueStageResult {
  return {
    ok: false, cause, draft: null, evidence: null, validation: null, attempted: o.attempted ?? true, repairs: o.repairs ?? 0, transcripts: o.transcripts ?? [],
    agentMs: o.agentMs ?? 0, snapshots: {}, droppedRepair: false,
  };
}

/**
 * Stands in for `publishIssue()` (the real one writes the issue's records, which are tested in tests/publish-issue.test.ts): an empty commit `issue: D` pushed through the clone, so the pre-receive hook
 * judges it, and the site's `ut-issue` meta then shows D. The commit holds no file because the status commit after it validates the whole tree,
 * and a made-up issue record would not pass. A push the remote refuses leaves nothing behind and throws the error publish throws. A dry run commits nothing.
 */
function standInPublishIssue(h: Harness, calls: Parameters<typeof publishIssue>[0][] = [], show = true): void {
  vi.mocked(publishIssue).mockImplementation(async (a): Promise<PublishResult> => {
    calls.push(a);
    const publishedAt = taipeiTimestamp(new Date(a.now()));
    if (a.dryRun) return { sha: null, publishedAt, record: a.records.at(-1)!, files: [] };
    h.git("commit", "-q", "--allow-empty", "-m", `issue: ${a.date}`);
    try {
      h.git("push", "-q", "origin", "main");
    } catch {
      h.git("reset", "-q", "--hard", "origin/main");
      throw new PublishError("push");
    }
    if (show) h.siteIssue(a.date);
    return { sha: h.git("rev-parse", "HEAD"), publishedAt, record: a.records.at(-1)!, files: [] };
  });
}

describe("daily.ts: a Saturday and its weekly issue (SPEC §8.2 stage 9a)", () => {
  let satFeeds: PipelineFeeds;
  beforeAll(() => {
    satFeeds = buildPipelineFeeds(S);
  });
  afterAll(() => satFeeds?.dispose());
  beforeEach(() => {
    for (const fn of [runIssueStage, publishIssue, buildIssueContext, readIssue]) vi.mocked(fn).mockReset();
  });

  /** A harness for the Saturday at 03:20, with the feeds that give no feed a reason to fail on that date and the site showing no issue until one publishes. */
  function sat(o: HarnessOptions = {}): Harness {
    const h = makeHarness({ date: S, start: "03:20", seed: seedBeforeD, ...o });
    h.env.UT_FIXTURE_FEEDS = satFeeds.dir;
    h.siteIssue(null);
    harnesses.push(h);
    return h;
  }
  const satAgent = (h: Harness, draft: unknown = pipelineSaturdayDraft()) => h.fakeAgent({ mode: "ok", draft, fetches: pipelineSaturdayUrls() });
  const statusOf = (h: Harness): StatusFile => StatusFile.parse(JSON.parse(h.remoteFile(`content/status/${S}.json`)!));
  const lastRun = (h: Harness): RunRecord => statusOf(h).runs.at(-1)!;
  const dayFile = (h: Harness) => JSON.parse(h.remoteFile(`content/briefs/${S}.json`)!) as { format?: string; edition: string; late: boolean };
  const satLog = (h: Harness) => fs.readFileSync(path.join(h.root, "logs", `${S}.daily.log`), "utf8");
  const satSummary = (h: Harness) => fs.readFileSync(path.join(h.root, "logs", `${S}.summary.md`), "utf8");

  it("D99 a weekday files a day file with no issue stage: four commits, `issue` null on the record, and no seam called", async () => {
    const h = harness();
    okAgent(h);
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(subjects(h)).toHaveLength(4);
    expect(JSON.parse(h.remoteFile(`content/briefs/${D}.json`)!)).toMatchObject({ format: "day", edition: "full" });
    const r = statusOn(h)!.runs[0]!;
    expect(r.issue).toBeNull();
    expect(r.budgets.issue_agent_seconds).toBe(0);
    expect(r.deploy.shows_issue).toBeNull();
    expect(vi.mocked(runIssueStage)).not.toHaveBeenCalled();
    expect(vi.mocked(publishIssue)).not.toHaveBeenCalled();
    expect(vi.mocked(buildIssueContext)).not.toHaveBeenCalled();
    expect(dailyLog(h)).not.toMatch(/Issue:/);
    expect(fs.existsSync(path.join(h.root, "drafts", "issue-context.json"))).toBe(false);
  }, TIMEOUT);

  it("D100 a Saturday files the day file then the weekly issue: five commits in order, the issue ok, the deploy check waits for the ut-issue meta, exit 0", async () => {
    const h = sat();
    satAgent(h);
    const calls: Parameters<typeof publishIssue>[0][] = [];
    standInPublishIssue(h, calls);
    const inputs = stage(issueOk({ developments: 4, learnNew: true }));
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    // The publish is given the stage's end plus the publish reserve, less 30 seconds (SPEC §8.2 stage 9a step 6), the stage's own results and the context it built.
    expect(calls).toHaveLength(1);
    expect(calls[0]!.deadline).toBe(inputs[0]!.clock.issueEnd + CONFIG.budgets.publish_reserve_minutes * MIN - 30_000);
    expect(calls[0]).toMatchObject({ date: S, dryRun: false, force: false });
    expect(calls[0]!.context).toBe(inputs[0]!.context);
    const s = subjects(h);
    expect(s).toHaveLength(5);
    expect(s[0]).toMatch(new RegExp(`^status: ${S} · run \\d{8}-\\d{6} started$`));
    expect(s[1]).toBe(`data-only: ${S}`);
    expect(s[2]).toBe(`edition: ${S} (full, English-only)`);
    expect(s[3]).toBe(`issue: ${S}`);
    expect(s[4]).toMatch(new RegExp(`^status: ${S} · run \\d{8}-\\d{6} finished \\(published_full\\)$`));
    expect(dayFile(h)).toMatchObject({ format: "day", edition: "full", late: false });
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", edition: "full", error_code: null });
    expect(r.issue).toMatchObject({ attempted: true, repair_rounds: 0, outcome: "ok", development_count: 4, learn: "new", note: null });
    expect(r.issue!.started_at).not.toBeNull();
    expect(r.issue!.ended_at).not.toBeNull();
    expect(r.deploy).toMatchObject({ triggered: true, shows_date: S, shows_edition: "full", shows_issue: S });
    expect(statuses(r).deploy).toBe("ok");
    expect(vi.mocked(waitForEdition).mock.calls.at(-1)![3]).toMatchObject({ issueDate: S });
    expect(vi.mocked(runIssueStage)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(publishIssue)).toHaveBeenCalledTimes(1);
    expect(satLog(h)).toMatch(/Issue published at \d\d:\d\d \([0-9a-f]{7}\): 4 developments, Learn piece new\./);
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(fs.existsSync(path.join(h.root, "needs-review", S))).toBe(false);
    expectContentOnly(h);
  }, TIMEOUT);

  /** The stage's stand-in: answers with `result` and keeps what it was given. */
  function stage(result: IssueStageResult | ((i: Parameters<typeof runIssueStage>[0]) => Promise<IssueStageResult> | IssueStageResult)) {
    const inputs: Parameters<typeof runIssueStage>[0][] = [];
    vi.mocked(runIssueStage).mockImplementation(async (i) => {
      inputs.push(i);
      return typeof result === "function" ? result(i) : result;
    });
    return inputs;
  }
  /** What the real stage leaves for the failure bundle: the draft the pass wrote and the first call's transcript. */
  const leaveFiles = (i: Parameters<typeof runIssueStage>[0]): void => {
    fs.mkdirSync(path.dirname(i.paths.issueDraft), { recursive: true });
    fs.writeFileSync(i.paths.issueDraft, "{}\n");
    fs.mkdirSync(path.dirname(issueTranscript(i.paths)), { recursive: true });
    fs.writeFileSync(issueTranscript(i.paths), "{}\n");
    fs.writeFileSync(i.paths.issueValidation, "{}\n");
  };

  it("D101 a Saturday whose filing fails makes one attempt with its two repairs, keeps the data-only day file and still writes the issue: four commits, exit 3, E_VALIDATION, the issue ok", async () => {
    const h = sat();
    h.fakeAgent({ mode: "ok", draft: { ...pipelineSaturdayDraft(), items: ["new-9"] }, fetches: pipelineSaturdayUrls() });
    standInPublishIssue(h);
    const inputs = stage(issueOk());
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const s = subjects(h);
    expect(s).toHaveLength(4);
    expect(s[1]).toBe(`data-only: ${S}`);
    expect(s[2]).toBe(`issue: ${S}`);
    expect(s[3]).toMatch(new RegExp(`^status: ${S} · run \\d{8}-\\d{6} finished \\(published_data_only\\)$`));
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_data_only", edition: "data_only", error_code: "E_VALIDATION" });
    expect(r.issue).toMatchObject({ outcome: "ok", attempted: true });
    expect(dayFile(h).edition).toBe("data_only");
    expect(agentRuns(h)).toHaveLength(3);
    expect(agentRuns(h).filter((c) => c.argv.includes("--session-id"))).toHaveLength(1);
    expect(r.deploy).toMatchObject({ triggered: true, shows_edition: "data_only", shows_issue: S });
    expect(inputs).toHaveLength(1);
    expectContentOnly(h);
  }, TIMEOUT);

  it("D102 a Saturday that starts after 03:34 has no time to file (E_TIMEOUT, no agent call) and the issue starts once the data-only day file is out: four commits, exit 3", async () => {
    const h = sat({ start: "03:36" });
    satAgent(h);
    standInPublishIssue(h);
    const inputs = stage(issueOk());
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    expect(subjects(h)).toHaveLength(4);
    expect(subjects(h)[2]).toBe(`issue: ${S}`);
    expect(agentRuns(h)).toEqual([]);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_TIMEOUT" });
    expect(r.issue).toMatchObject({ outcome: "ok" });
    expect(statuses(r)).toMatchObject({ draft: "failed", validate: "skipped", publish: "skipped" });
    expect(inputs).toHaveLength(1);
    // Attempt 1 would have had under 10 minutes and a Saturday has no attempt 2 to fall back on (SPEC §8.2 "Filing time").
    expect(vi.mocked(runAgent)).not.toHaveBeenCalled();
  }, TIMEOUT);

  it("D103 the worst case: a filing that ends at 03:59:50 leaves the issue 19 minutes, a 10 minute first call, a 6 minute repair and a snapshot round that ends before the pass does", async () => {
    // The numbers, as the unit functions give them (SPEC §8.2 "Filing time", "Issue pass time").
    const sch = scheduleFor({ date: S, start: at(S, "03:20"), config, noDeadline: false, dryRun: false });
    expect([filingBudget(sch, at(S, "03:25"), 2) / MIN, filingBudget(sch, at(S, "03:34"), 2) / MIN, filingBudget(sch, at(S, "03:35"), 2) / MIN]).toEqual([19, 10, 0]);
    expect([filingRepairBudget(sch.issueStartBy, at(S, "03:53")) / MIN, filingRepairBudget(sch.issueStartBy, at(S, "03:57")) / MIN, filingRepairBudget(sch.issueStartBy, at(S, "03:58"))]).toEqual([6, 2, 0]);
    // And the run: the fake agent's call ends with the clock at 03:59:50.
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    const call = vi.mocked(runAgent).getMockImplementation()!;
    vi.mocked(runAgent).mockImplementation(async (...args) => {
      const r = await call(...args);
      h.clock.set(at(S, "03:59") + 50_000);
      return r;
    });
    let seen: { now: number; repair: number; snapshotLeft: number } | null = null;
    const inputs = stage((i) => {
      seen = { now: i.clock.now(), repair: i.clock.repairBudgetMs(), snapshotLeft: i.clock.issueEnd - i.clock.snapshotDeadline() };
      return issueOk();
    });
    try {
      expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    } finally {
      vi.mocked(runAgent).mockImplementation(call);
    }
    expect(inputs).toHaveLength(1);
    const c = inputs[0]!.clock;
    near(c.issueEnd - seen!.now, 19 * MIN + 10_000, 15_000);
    near(c.firstCallMs, 10 * MIN, 15_000);
    expect(seen!.repair).toBe(6 * MIN);
    expect(seen!.snapshotLeft).toBeGreaterThan(0);
    expect(c.issueEnd).toBeLessThanOrEqual(at(S, "04:25") - CONFIG.budgets.publish_reserve_minutes * MIN - 2 * MIN + 20_000);
    expect(satLog(h)).toMatch(/Issue: starting, to be started by 04:00; pass 19 min to 04:19, first call 10 min\./);
    expect(lastRun(h)).toMatchObject({ outcome: "published_full", error_code: null });
    expect(lastRun(h).issue).toMatchObject({ outcome: "ok" });
    expect(Date.parse(lastRun(h).finished_at!)).toBeLessThan(at(S, "04:25"));
    expect(dayFile(h).edition).toBe("full");
  }, TIMEOUT);

  it("D104 a run that reaches stage 9a after issueStartBy writes no issue: skipped_late, the note, no agent call and no stage call", async () => {
    const h = sat({ start: "04:01" });
    satAgent(h);
    standInPublishIssue(h);
    const inputs = stage(issueOk());
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    const r = lastRun(h);
    expect(r.issue).toEqual({ attempted: false, repair_rounds: 0, outcome: "skipped_late", started_at: null, ended_at: null, development_count: null, learn: null, note: NOTES.issueTooLate });
    expect(inputs).toEqual([]);
    expect(agentRuns(h)).toEqual([]);
    expect(subjects(h).some((x) => x.startsWith("issue:"))).toBe(false);
    // No filing (the budget is 0 after 03:34) and no issue: the start record, the data-only day file and the end record.
    expect(subjects(h)).toHaveLength(3);
    expect(satLog(h)).toContain("Issue: skipped (past 04:00).");
    expect(r.error_code).toBe("E_TIMEOUT");
    expect(r.deploy.shows_issue).toBeNull();
  }, TIMEOUT);

  it("D105 --no-issue files the day file and writes no issue: skipped_flag with its note, four commits, exit 0, no stage call", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    const inputs = stage(issueOk());
    expect(await run(h, ["--trigger", "schedule", "--no-issue"])).toBe(0);
    expect(subjects(h)).toHaveLength(4);
    expect(subjects(h)[2]).toBe(`edition: ${S} (full, English-only)`);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", error_code: null });
    expect(r.issue).toEqual({ attempted: false, repair_rounds: 0, outcome: "skipped_flag", started_at: null, ended_at: null, development_count: null, learn: null, note: NOTES.issueFlag });
    expect(inputs).toEqual([]);
    expect(satLog(h)).toContain("Issue: skipped (--no-issue or --data-only).");
    expect(satLog(h)).not.toContain("Issue: starting");
  }, TIMEOUT);

  it("D106 --data-only stops after the data-only day file: no filing and no issue (skipped_flag), three commits, exit 3", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    const inputs = stage(issueOk());
    expect(await run(h, ["--trigger", "schedule", "--data-only"])).toBe(3);
    expect(subjects(h)).toHaveLength(3);
    expect(subjects(h)[1]).toBe(`data-only: ${S}`);
    const r = lastRun(h);
    expect(r.outcome).toBe("published_data_only");
    expect(r.issue).toMatchObject({ outcome: "skipped_flag", attempted: false, note: NOTES.issueFlag });
    expect(inputs).toEqual([]);
    expect(agentRuns(h)).toEqual([]);
  }, TIMEOUT);

  it("D107 --simulate-issue-failure needs --dry-run (exit 2, the text); in a dry run the stage's E_SIMULATED is a failed issue with the exact note and the run's code E_ISSUE", async () => {
    const h = sat();
    satAgent(h);
    expect(await run(h, ["--trigger", "schedule", "--simulate-issue-failure"])).toBe(2);
    expect(errSpy!.mock.calls.map((c: unknown[]) => String(c[0])).join("\n")).toContain("--simulate-issue-failure needs --dry-run.");
    expect(h.remoteLog()).toEqual([]);
    expect(vi.mocked(runIssueStage)).not.toHaveBeenCalled();
    drop(h);

    const g = sat();
    satAgent(g);
    standInPublishIssue(g);
    const inputs = stage(issueFailed("E_SIMULATED", { attempted: true, repairs: 1 }));
    expect(await run(g, ["--dry-run", "--trigger", "schedule", "--simulate-issue-failure"])).toBe(0);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]!.simulateFailure).toBe(true);
    expect(vi.mocked(publishIssue)).not.toHaveBeenCalled();
    const rec = runsJsonl(g)[0]!;
    expect(rec).toMatchObject({ trigger: "dry_run", outcome: "dry_run", error_code: "E_ISSUE" });
    expect(satLog(g)).toContain("Issue: failed (E_SIMULATED).");
    const sum = satSummary(g);
    expect(sum).toContain("E_ISSUE");
    expect(g.remoteLog()).toEqual([]);
  }, TIMEOUT);

  it("D107a --simulate-issue-failure on a date that is not a Saturday is refused with exit 2 and the date, before the log, the lock and any stage (SPEC §8.2)", async () => {
    const h = sat();
    satAgent(h);
    for (const argv of [["--dry-run", "--trigger", "schedule", "--simulate-issue-failure", "--date", D], ["--dry-run", "--no-deadline", "--simulate-issue-failure", "--date", "2026-10-14"]]) {
      errSpy!.mockClear();
      expect(await run(h, argv), argv.join(" ")).toBe(2);
      const err = errSpy!.mock.calls.map((c: unknown[]) => String(c[0])).join("\n");
      expect(err).toContain(`--simulate-issue-failure needs a Saturday date; ${argv.at(-1)} is not one.`);
      expect(fs.existsSync(path.join(h.root, "logs", `${argv.at(-1)}.daily.log`))).toBe(false);
      expect(fs.existsSync(path.join(h.root, "logs", ".lock"))).toBe(false);
      expect(runsJsonl(h)).toEqual([]);
      expect(vi.mocked(runIssueStage)).not.toHaveBeenCalled();
      for (const fn of [collect, runMetrics, runAgent]) expect(vi.mocked(fn)).not.toHaveBeenCalled();
    }
    // Without --dry-run the older refusal is the one printed, whatever the date.
    errSpy!.mockClear();
    expect(await run(h, ["--simulate-issue-failure", "--date", D])).toBe(2);
    expect(errSpy!.mock.calls.map((c: unknown[]) => String(c[0])).join("\n")).toContain("--simulate-issue-failure needs --dry-run.");
    // The Saturday case is D107's.
  }, TIMEOUT);

  it("D108 --clock-from needs --dry-run and a time like 03:22; with both the run reads that time on its clock, and the lock keeps the real one", async () => {
    const h = sat({ start: "14:05" });
    satAgent(h);
    for (const [argv, text] of [
      [["--clock-from", "03:22"], "--clock-from needs --dry-run."],
      [["--dry-run", "--clock-from", "3:22"], "--clock-from needs a time like 03:22."],
      [["--dry-run", "--clock-from", "24:00"], "--clock-from needs a time like 03:22."],
      [["--dry-run", "--clock-from", "03:60"], "--clock-from needs a time like 03:22."],
      [["--dry-run", "--clock-from"], "--clock-from <value>' argument missing"],
    ] as const) {
      errSpy!.mockClear();
      expect(await run(h, ["--trigger", "schedule", ...argv]), argv.join(" ")).toBe(2);
      expect(errSpy!.mock.calls.map((c: unknown[]) => String(c[0])).join("\n"), argv.join(" ")).toContain(text);
    }
    expect(h.remoteLog()).toEqual([]);

    // 03:22 on the harness's Saturday, at a real clock of 14:05: the morning's own numbers, the stage's clock on the offset clock, the lock on the real one.
    let lock: { pid: number; started: string } | null = null;
    const inputs = stage((i) => {
      lock = JSON.parse(fs.readFileSync(path.join(h.root, "logs", ".lock"), "utf8")) as { pid: number; started: string };
      expect(i.clock.now()).toBeGreaterThanOrEqual(at(S, "03:22"));
      expect(i.clock.now()).toBeLessThan(at(S, "03:30"));
      return issueOk();
    });
    standInPublishIssue(h);
    expect(await run(h, ["--trigger", "schedule", "--dry-run", "--clock-from", "03:22"])).toBe(0);
    expect(inputs).toHaveLength(1);
    expect(satLog(h).split("\n")[0]).toMatch(/^03:22:\d\d Unveiling Tracker daily run for 2026-10-17 \(schedule\) \(dry run\); Pace data to 2026-10-11; hard stop 04:25; retry cutoff 03:50; issue by 04:00\.$/);
    near(Date.parse(lock!.started), at(S, "14:05"), 120_000);
    expect(satLog(h)).toMatch(/Issue: starting, to be started by 04:00; pass 25 min to 03:4\d, first call 16 min\./);
    drop(h);

    // 05:30 with --no-deadline: a manual rerun's clock, whose hard stop is 75 minutes on and whose issueStartBy is 25 minutes before it.
    const g = sat({ start: "14:05" });
    satAgent(g);
    standInPublishIssue(g);
    const inputs2 = stage(issueOk());
    expect(await run(g, ["--trigger", "manual", "--dry-run", "--no-deadline", "--clock-from", "05:30"])).toBe(0);
    expect(inputs2).toHaveLength(1);
    expect(satLog(g).split("\n")[0]).toMatch(/^05:30:\d\d Unveiling Tracker daily run for 2026-10-17 \(manual\) \(dry run\); Pace data to 2026-10-11; hard stop 06:4\d; retry cutoff 0\d:\d\d; issue by 06:2\d\.$/);
    expect(inputs2[0]!.clock.issueEnd).toBeGreaterThan(at(S, "05:30"));
  }, TIMEOUT);

  it("D109 a rerun that finds the day file and no issue is issue_due: no collect, no filing and no publish, only the issue (three commits), published_full, and its re-check writes no state", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    const inputs = stage(issueOk({ developments: 2 }));
    expect(await run(h, ["--trigger", "schedule", "--no-issue"])).toBe(0);
    expect(subjects(h)).toHaveLength(4);
    expect(inputs).toEqual([]);
    const before = { collect: vi.mocked(collect).mock.calls.length, metrics: vi.mocked(runMetrics).mock.calls.length, agent: vi.mocked(runAgent).mock.calls.length };
    h.clock.set(h.clock() + 2 * MIN);
    expect(await run(h, ["--trigger", "manual"])).toBe(0);
    const s = subjects(h);
    expect(s).toHaveLength(7);
    expect(s[4]).toMatch(new RegExp(`^status: ${S} · run \\d{8}-\\d{6} started$`));
    expect(s[5]).toBe(`issue: ${S}`);
    expect(s[6]).toMatch(new RegExp(`^status: ${S} · run \\d{8}-\\d{6} finished \\(published_full\\)$`));
    expect(vi.mocked(collect).mock.calls.length).toBe(before.collect);
    expect(vi.mocked(runMetrics).mock.calls.length).toBe(before.metrics);
    expect(vi.mocked(runAgent).mock.calls.length).toBe(before.agent);
    expect(inputs).toHaveLength(1);
    const r = lastRun(h);
    expect(r).toMatchObject({ trigger: "manual", outcome: "published_full", edition: "full", late: false, error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok", attempted: true, development_count: 2, learn: "stored" });
    expect(statuses(r)).toMatchObject({ collect: "skipped", data_only: "skipped", draft: "skipped", validate: "skipped", publish: "skipped", deploy: "ok" });
    expect(stageOf(r, "preflight").note).toContain(NOTES.issueDue);
    expect(r.deploy).toMatchObject({ triggered: true, shows_issue: S });
    const rf = vi.mocked(recheckFindings).mock.calls.map((c) => c[0].writeState);
    expect(rf).toEqual([true, false]);
    expect(dayFile(h)).toMatchObject({ format: "day", edition: "full", late: false });
    expectContentOnly(h);
  }, TIMEOUT);

  it("D109a an issue_due rerun whose start record is rejected (E_PUSH) is failed with the code and a needs-review bundle, not a published_full with no code", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    const inputs = stage(issueOk());
    expect(await run(h, ["--trigger", "schedule", "--no-issue"])).toBe(0);
    expect(subjects(h)).toHaveLength(4);
    h.clock.set(h.clock() + 2 * MIN);
    h.pushes("reject");
    expect(await run(h, ["--trigger", "manual"])).toBe(1);
    // The stage never ran: no issue record, no call, nothing past the refused start record.
    expect(inputs).toEqual([]);
    expect(subjects(h)).toHaveLength(4);
    const last = runsJsonl(h).at(-1)!;
    expect(last).toMatchObject({ outcome: "failed", error_code: "E_PUSH" });
    expect(satLog(h)).toContain("Run ended: failed.");
    expect(satSummary(h).split("\n")[0]).toBe(`**Unveiling Tracker ${S} · failed** (E_PUSH)`);
    expect(fs.existsSync(path.join(h.root, "needs-review", S, `${S}.daily.log`))).toBe(true);
  }, TIMEOUT);

  it("D109b an issue_due rerun that throws before stage 9a (E_INTERNAL) is failed with the code and a bundle, while one whose issue stage fails (E_AUTH) stays published_full with E_ISSUE", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    stage(issueOk());
    expect(await run(h, ["--trigger", "schedule", "--no-issue"])).toBe(0);
    h.clock.set(h.clock() + 2 * MIN);
    // The rerun's re-check runs after the preflight's own reads and before stage 9a: the next read of the stored issue after it throws once.
    const real = await vi.importActual<typeof import("@/lib/stored-records")>("@/lib/stored-records");
    const recheck = vi.mocked(recheckFindings).getMockImplementation()!;
    let armed = false;
    vi.mocked(recheckFindings).mockImplementationOnce(async (...args) => {
      armed = true;
      return recheck(...args);
    });
    vi.mocked(readIssue).mockImplementation((...args) => {
      if (armed) {
        armed = false;
        throw new Error("stored issue unreadable");
      }
      return real.readIssue(...args);
    });
    expect(await run(h, ["--trigger", "manual"])).toBe(1);
    expect(satLog(h)).toContain("stored issue unreadable");
    expect(runsJsonl(h).at(-1)).toMatchObject({ outcome: "failed", error_code: "E_INTERNAL" });
    expect(lastRun(h)).toMatchObject({ outcome: "failed", error_code: "E_INTERNAL", issue: null });
    expect(fs.existsSync(path.join(h.root, "needs-review", S, `${S}.daily.log`))).toBe(true);
    drop(h);

    // An issue that fails inside the stage carries the failure itself: the day file stands, the run keeps exit 0 and E_ISSUE (§8.2 "Reruns").
    vi.mocked(readIssue).mockReset();
    const g = sat();
    satAgent(g);
    standInPublishIssue(g);
    stage(issueOk());
    expect(await run(g, ["--trigger", "schedule", "--no-issue"])).toBe(0);
    g.clock.set(g.clock() + 2 * MIN);
    g.token(null);
    expect(await run(g, ["--trigger", "manual"])).toBe(0);
    expect(lastRun(g)).toMatchObject({ outcome: "published_full", error_code: "E_ISSUE" });
    expect(lastRun(g).issue).toMatchObject({ outcome: "failed", attempted: false });
  }, TIMEOUT * 2);

  it("D109c an issue_due rerun's re-check writes no state and takes none back: the memory the morning left is byte for byte what it was", async () => {
    const real = await vi.importActual<typeof import("../scripts/recheck")>("../scripts/recheck");
    try {
      const h = sat();
      satAgent(h);
      standInPublishIssue(h);
      stage(issueOk());
      fastWatchStandIn();
      expect(await run(h, ["--trigger", "schedule", "--no-issue"])).toBe(0);
      expect(remembered(h)).toEqual([FAST_URL]);
      const kept = fs.readFileSync(watchFile(h), "utf8");
      vi.mocked(forgetProposed).mockClear();
      h.clock.set(h.clock() + 2 * MIN);
      // The rerun reuses the stored metrics, and the key is read all the same: the rerun read draws on it.
      expect(await run(h, ["--trigger", "manual"], { readOpenAlexKey: () => "oa-key-D109C-SENTINEL" })).toBe(0);
      expect(vi.mocked(recheckFindings).mock.calls.map((c) => c[0].writeState)).toEqual([true, false]);
      expect(vi.mocked(recheckFindings).mock.calls.map((c) => c[0].openalexKey)).toEqual([null, "oa-key-D109C-SENTINEL"]);
      expect(fs.readFileSync(watchFile(h), "utf8")).toBe(kept);
      expect(vi.mocked(forgetProposed)).not.toHaveBeenCalled();
    } finally {
      vi.mocked(recheckFindings).mockImplementation(real.recheckFindings);
    }
  }, TIMEOUT);

  it("D109d an issue_due rerun keeps the morning's feeds-stale note: its records collected nothing, so the note reads the stored status file's feed rows", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    stage(issueOk());
    expect(await run(h, ["--trigger", "schedule", "--no-issue"])).toBe(0);
    const stale = (text: string) => text.match(/feeds stale: (.+?)(?: · |\. https?:|\n|$)/)?.[1];
    const morning = stale(satSummary(h));
    expect(morning).toMatch(/^arxiv-math, /);
    h.clock.set(h.clock() + 2 * MIN);
    expect(await run(h, ["--trigger", "manual"])).toBe(0);
    const r = lastRun(h);
    expect(r.feeds).toEqual([]);
    expect(statuses(r).collect).toBe("skipped");
    expect(stale(satSummary(h))).toBe(morning);
  }, TIMEOUT);

  it("D110 --force on a Saturday replaces the day file and then writes the issue again: publishIssue is told to replace, the issue stage runs after the new day file", async () => {
    const h = sat();
    satAgent(h);
    const calls: Parameters<typeof publishIssue>[0][] = [];
    standInPublishIssue(h, calls);
    const inputs = stage(issueOk());
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(calls.map((c) => c.force)).toEqual([false]);
    h.clock.set(h.clock() + 2 * MIN);
    // The first run stored the correction that answered the reader's report, so the new draft leaves it out (as D11 does).
    satAgent(h, { ...pipelineSaturdayDraft(), corrections: [] });
    expect(await run(h, ["--trigger", "manual", "--force"])).toBe(0);
    expect(calls.map((c) => c.force)).toEqual([false, true]);
    expect(inputs).toHaveLength(2);
    const s = subjects(h);
    expect(s.slice(5).map((x) => x.replace(/ run \d{8}-\d{6}/, ""))).toEqual([
      `status: ${S} · started`, `edition: ${S} (full, English-only)`, `issue: ${S}`, `status: ${S} · finished (published_full)`,
    ]);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok" });
    expect(stageOf(r, "data_only").status).toBe("skipped");
  }, TIMEOUT);

  it("D111 a stage that ends failed after the clock passed the end of its pass (E_TIMEOUT): the day file stands, the run keeps exit 0 and takes E_ISSUE, and no issue is committed", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    stage((i) => {
      leaveFiles(i);
      h.clock.set(i.clock.issueEnd + 1_000);
      return issueFailed("E_TIMEOUT", { attempted: true, repairs: 1, agentMs: 25 * MIN });
    });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(subjects(h)).toHaveLength(4);
    expect(subjects(h).some((x) => x.startsWith("issue:"))).toBe(false);
    expect(vi.mocked(publishIssue)).not.toHaveBeenCalled();
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", edition: "full", error_code: "E_ISSUE" });
    expect(r.issue).toMatchObject({ outcome: "failed", attempted: true, repair_rounds: 1, development_count: null, learn: null, note: NOTES.issueFailed("E_TIMEOUT") });
    expect(r.issue!.started_at).not.toBeNull();
    expect(r.budgets.issue_agent_seconds).toBe(25 * 60);
    expect(r.deploy).toMatchObject({ triggered: true, shows_edition: "full", shows_issue: null });
    expect(satLog(h)).toContain("Issue: failed (E_TIMEOUT).");
    expect(satSummary(h)).toContain("Weekly issue not published (E_ISSUE):");
    expect(dayFile(h).edition).toBe("full");
  }, TIMEOUT);

  it("D112 every cause the stage can name is a failed issue with its own note, the run's E_ISSUE, and a needs-review bundle that holds the issue's files", async () => {
    for (const cause of ["E_SANDBOX", "E_AUTH", "E_LIMIT", "E_AGENT", "E_VALIDATION"] as const) {
      const h = sat();
      satAgent(h);
      standInPublishIssue(h);
      stage((i) => {
        leaveFiles(i);
        return issueFailed(cause, { attempted: true, repairs: cause === "E_VALIDATION" ? 1 : 0, agentMs: 60_000 });
      });
      expect(await run(h, ["--trigger", "schedule"]), cause).toBe(0);
      const r = lastRun(h);
      expect(r, cause).toMatchObject({ outcome: "published_full", error_code: "E_ISSUE" });
      expect(r.issue, cause).toMatchObject({ outcome: "failed", attempted: true, note: NOTES.issueFailed(cause) });
      expect(subjects(h), cause).toHaveLength(4);
      expect(satLog(h), cause).toContain(`Issue: failed (${cause}).`);
      expect(satSummary(h), cause).toContain("Weekly issue not published (E_ISSUE):");
      const bundle = fs.readdirSync(path.join(h.root, "needs-review", S)).sort();
      for (const f of [`${S}.issue.json`, "issue-context.json", `${S}.issue-context.json`, `${S}.issue-validation.json`, `${S}.issue-1.jsonl`, `${S}.daily.log`]) expect(bundle, `${cause} ${f}`).toContain(f);
      drop(h);
    }
  }, TIMEOUT * 2);

  it("D113 no metrics file on a Saturday (E_METRICS): the data-only day file goes out, the issue is failed without a call, the run keeps E_METRICS and exit 3", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    const inputs = stage(issueOk());
    vi.mocked(runMetrics).mockResolvedValueOnce({ code: 1, firstLine: "Metrics failed: SAMPLE.", lines: ["Metrics failed: SAMPLE."], wrote: [], status: null, errorCode: "E_METRICS" });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    expect(subjects(h)).toHaveLength(3);
    expect(inputs).toEqual([]);
    expect(agentRuns(h)).toEqual([]);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_METRICS" });
    expect(r.issue).toEqual({
      attempted: false, repair_rounds: 0, outcome: "failed", started_at: expect.any(String), ended_at: expect.any(String), development_count: null, learn: null, note: NOTES.issueFailed("E_METRICS"),
    });
    expect(satLog(h)).toContain("Issue: failed (E_METRICS).");
    expect(vi.mocked(buildIssueContext)).not.toHaveBeenCalled();
  }, TIMEOUT);

  it("D113a after a Saturday E_METRICS and the state fix a plain rerun is `resume`, not issue_due: it collects again, files with one agent call, publishes the full edition and the staged metrics, then the issue", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    const inputs = stage(issueOk({ developments: 2 }));
    vi.mocked(runMetrics).mockResolvedValueOnce({ code: 1, firstLine: "Metrics failed: SAMPLE.", lines: ["Metrics failed: SAMPLE."], wrote: [], status: null, errorCode: "E_METRICS" });
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    expect(subjects(h)).toHaveLength(3);
    expect(inputs).toEqual([]);
    expect(agentRuns(h)).toEqual([]);
    expect(lastRun(h)).toMatchObject({ outcome: "published_data_only", error_code: "E_METRICS" });
    expect(h.remoteFile(`content/metrics/${S}.json`)).toBeNull();
    const upAt = (JSON.parse(h.remoteFile(`content/briefs/${S}.json`)!) as { published_at: string }).published_at.slice(11, 16);
    const before = { collect: vi.mocked(collect).mock.calls.length, metrics: vi.mocked(runMetrics).mock.calls.length };

    // The state is fixed (the stand-in for the failed read was a one-off, so the real stage runs and stages the file), and the operator reruns on the morning's clock.
    h.clock.set(h.clock() + 2 * MIN);
    expect(await run(h, ["--trigger", "manual"])).toBe(0);

    // A data-only day file is `resume` before it is `issue_due` (SPEC §8.2 "Reruns"): the filing is redone, so this is not an issue-only run.
    const r = lastRun(h);
    expect(stageOf(r, "data_only")).toMatchObject({ status: "skipped", note: NOTES.dataOnlyUpSince(upAt) });
    expect(stageOf(r, "preflight").note ?? "").not.toContain(NOTES.issueDue);
    // D109's issue_due rerun has collect, draft, validate and publish all `skipped`; here the filing's stages ran.
    expect(statuses(r)).toMatchObject({ collect: "ok", data_only: "skipped", draft: "ok", validate: "ok", publish: "ok", deploy: "ok" });
    expect(vi.mocked(collect).mock.calls.length).toBe(before.collect + 1);
    expect(vi.mocked(runMetrics).mock.calls.length).toBe(before.metrics + 1);
    expect(agentRuns(h)).toHaveLength(1);
    expect(inputs).toHaveLength(1);
    expect(vi.mocked(publishDataOnly)).toHaveBeenCalledTimes(1);
    const s = subjects(h);
    expect(s).toHaveLength(7);
    expect(s[3]).toMatch(new RegExp(`^status: ${S} · run \\d{8}-\\d{6} started$`));
    expect(s[4]).toBe(`edition: ${S} (full, English-only)`);
    expect(s[5]).toBe(`issue: ${S}`);
    expect(s[6]).toMatch(new RegExp(`^status: ${S} · run \\d{8}-\\d{6} finished \\(published_full\\)$`));
    expect(s.filter((x) => x === `data-only: ${S}`)).toHaveLength(1);
    expect(r).toMatchObject({ trigger: "manual", outcome: "published_full", edition: "full", late: false, error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok", attempted: true, development_count: 2 });
    expect(r.deploy).toMatchObject({ triggered: true, shows_edition: "full", shows_issue: S });
    expect(dayFile(h)).toMatchObject({ format: "day", edition: "full", late: false });
    expect(h.remoteFile(`content/metrics/${S}.json`)).not.toBeNull();
    expectContentOnly(h);
  }, TIMEOUT);

  it("D114 a missing token (E_AUTH at preflight) leaves no agent to call: the filing is skipped, the issue is failed with attempted false, the run keeps E_AUTH", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    const inputs = stage(issueOk());
    h.token(null);
    expect(await run(h, ["--trigger", "schedule"])).toBe(3);
    expect(inputs).toEqual([]);
    expect(subjects(h)).toHaveLength(3);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_AUTH" });
    expect(r.issue).toMatchObject({ outcome: "failed", attempted: false, note: NOTES.issueFailed("E_AUTH") });
    expect(satLog(h)).toContain("Issue: failed (E_AUTH).");
  }, TIMEOUT);

  it("D115 an issue context that cannot be built is E_INTERNAL with attempted false and no stage call; a publish that throws is E_PUBLISH after the stage's own work", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    const inputs = stage(issueOk());
    vi.mocked(buildIssueContext).mockImplementation(() => {
      throw new Error("issue context broke");
    });
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(inputs).toEqual([]);
    let r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", error_code: "E_ISSUE" });
    expect(r.issue).toMatchObject({ outcome: "failed", attempted: false, note: NOTES.issueFailed("E_INTERNAL") });
    expect(satLog(h)).toContain("issue context broke");
    expect(satLog(h)).toContain("Issue: failed (E_INTERNAL).");
    drop(h);

    // The remote refuses a commit whose subject is `issue: D`: the stand-in resets its commit and throws publish's push error.
    vi.mocked(buildIssueContext).mockReset();
    const g = sat();
    satAgent(g);
    standInPublishIssue(g);
    const inputs2 = stage(issueOk({ repairs: 1 }));
    g.pushes("reject-issues");
    expect(await run(g, ["--trigger", "schedule"])).toBe(0);
    expect(inputs2).toHaveLength(1);
    expect(subjects(g).some((x) => x.startsWith("issue:"))).toBe(false);
    r = lastRun(g);
    expect(r).toMatchObject({ outcome: "published_full", error_code: "E_ISSUE" });
    expect(r.issue).toMatchObject({ outcome: "failed", attempted: true, repair_rounds: 1, note: NOTES.issueFailed("E_PUBLISH") });
    expect(r.deploy).toMatchObject({ shows_issue: null });
    expect(satLog(g)).toContain("Issue: failed (E_PUBLISH).");
    expect(dayFile(g).edition).toBe("full");
  }, TIMEOUT);

  it("D116 an issue already stored when stage 9a starts is skipped with its log line and no record, and nothing is called", async () => {
    const real = await vi.importActual<typeof import("@/lib/stored-records")>("@/lib/stored-records");
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    const inputs = stage(issueOk());
    // The first read is the preflight's, which sees no issue (else the run would be skipped as published); the stage's own read then finds one.
    let reads = 0;
    vi.mocked(readIssue).mockImplementation((...args) => (++reads === 1 ? real.readIssue(...args) : ({} as never)));
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(inputs).toEqual([]);
    expect(vi.mocked(publishIssue)).not.toHaveBeenCalled();
    expect(lastRun(h).issue).toBeNull();
    expect(lastRun(h)).toMatchObject({ outcome: "published_full", error_code: null });
    expect(satLog(h)).toContain("Issue: skipped (an issue is already stored).");
    expect(subjects(h)).toHaveLength(4);
  }, TIMEOUT);

  it("D117 the issue pass's numbers join the run's budgets: its seconds in issue_agent_seconds, its fetches, searches, tokens and safety stops added to the filing's, its usage reading kept", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    const t = {
      toolUses: { WebFetch: 5, WebSearch: 2 }, usage: { input: 1_000, output: 400 }, rateLimitUsage: { window: "seven_day", utilization: 0.86 }, safetyStops: 1,
    } as unknown as Transcript;
    stage(issueOk({ agentMs: 123_000, transcripts: [t, t], repairs: 1 }));
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const r = lastRun(h);
    expect(r.budgets.issue_agent_seconds).toBe(123);
    expect(r.budgets.agent_seconds).toBeGreaterThanOrEqual(0);
    expect(r.budgets.agent_seconds).toBeLessThan(123);
    expect(r.budgets.web_fetches).toBeGreaterThanOrEqual(10);
    expect(r.budgets.web_searches).toBeGreaterThanOrEqual(4);
    expect(r.budgets.tokens_in).toBeGreaterThanOrEqual(2_000);
    expect(r.budgets.tokens_out).toBeGreaterThanOrEqual(800);
    expect(r.budgets.safety_stops).toBeGreaterThanOrEqual(2);
    expect(r.budgets.usage).toEqual({ window: "seven_day", utilization: 0.86 });
    expect(r.issue).toMatchObject({ outcome: "ok", repair_rounds: 1 });
    // The filing's own repair count is not the issue's.
    expect(r.budgets.repair_rounds).toBe(0);
    expect(satSummary(h)).toContain("usage 86% of weekly limit");
  }, TIMEOUT);

  it("D118 the deploy check of a Saturday whose issue the site does not show is noted as the issue, the edition being shown", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h, [], false);
    stage(issueOk());
    expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    const r = lastRun(h);
    expect(r.issue).toMatchObject({ outcome: "ok" });
    expect(r.deploy).toMatchObject({ triggered: true, shows_date: S, shows_edition: "full", shows_issue: null });
    expect(stageOf(r, "deploy")).toMatchObject({ status: "ok", note: NOTES.siteNotShowing(0, "issue") });
    expect(vi.mocked(waitForEdition).mock.calls.at(-1)![3]).toMatchObject({ issueDate: S });
  }, TIMEOUT);

  it("D119 --simulate-failure on a Saturday stops the filing after a valid draft (E_SIMULATED, the data-only day file stands) and the issue still runs from it", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    const inputs = stage(issueOk());
    expect(await run(h, ["--trigger", "manual", "--simulate-failure"])).toBe(3);
    const s = subjects(h);
    expect(s).toHaveLength(4);
    expect(s[1]).toBe(`data-only: ${S}`);
    expect(s[2]).toBe(`issue: ${S}`);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_SIMULATED" });
    expect(r.issue).toMatchObject({ outcome: "ok", attempted: true });
    expect(inputs).toHaveLength(1);
    expect(inputs[0]!.simulateFailure).toBe(false);
    expect(agentRuns(h)).toHaveLength(1);
  }, TIMEOUT);

  it("D120 a Saturday on which neither the data-only nor the full day file is published has no day file for the issue to cover: not_run with its note, no stage call, exit 1", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    const inputs = stage(issueOk());
    h.pushes("reject-briefs");
    expect(await run(h, ["--trigger", "schedule"])).toBe(1);
    expect(h.remoteFile(`content/briefs/${S}.json`)).toBeNull();
    expect(subjects(h).every((x) => x.startsWith("status:"))).toBe(true);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "failed", edition: null });
    expect(r.error_code).not.toBeNull();
    expect(r.error_code).not.toBe("E_ISSUE");
    expect(r.issue).toEqual({ attempted: false, repair_rounds: 0, outcome: "not_run", started_at: null, ended_at: null, development_count: null, learn: null, note: NOTES.issueNoDay });
    expect(inputs).toEqual([]);
    expect(vi.mocked(buildIssueContext)).not.toHaveBeenCalled();
    expect(satLog(h)).toContain("Issue: skipped (no day file is stored).");
    expect(r.deploy.shows_issue).toBeNull();
    expect(satSummary(h)).toContain("Weekly issue not written");
  }, TIMEOUT);

  it("D121 a Saturday filing's repair is measured against issueStartBy, not the hard stop: from 03:56:30 it gets under 3 minutes (a weekday's gets 6), and from 03:58:30 none is started", async () => {
    // The fake clock stands still while the repairs run, so from 03:56:30 each of the run's repair rounds is offered the same 2.5 minutes.
    const rounds = CONFIG.budgets.repair_rounds;
    for (const c of [{ jump: at(S, "03:56") + 30_000, repairs: rounds, repair: true }, { jump: at(S, "03:58") + 30_000, repairs: 0, repair: false }]) {
      const h = sat();
      h.fakeAgent({ mode: "ok", draft: { ...pipelineSaturdayDraft(), items: ["new-9"] }, fetches: pipelineSaturdayUrls() });
      standInPublishIssue(h);
      const inputs = stage(issueOk());
      const call = vi.mocked(runAgent).getMockImplementation()!;
      const budgets: number[] = [];
      vi.mocked(runAgent).mockImplementation(async (prompt, cfg, o) => {
        budgets.push(o.timeoutMs!);
        const r = await call(prompt, cfg, o);
        if (budgets.length === 1) h.clock.set(c.jump);
        return r;
      });
      try {
        expect(await run(h, ["--trigger", "schedule"]), String(c.jump)).toBe(3);
      } finally {
        vi.mocked(runAgent).mockImplementation(call);
      }
      expect(budgets, String(c.jump)).toHaveLength(1 + c.repairs);
      for (const repairMs of budgets.slice(1)) {
        expect(repairMs).toBeGreaterThanOrEqual(2 * MIN);
        expect(repairMs).toBeLessThan(3 * MIN);
      }
      const r = lastRun(h);
      expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_VALIDATION" });
      expect(r.budgets.repair_rounds).toBe(c.repairs);
      // The filing ended before 04:00, so the issue stage still started.
      expect(inputs, String(c.jump)).toHaveLength(1);
      expect(r.issue).toMatchObject({ outcome: "ok" });
      drop(h);
    }
  }, TIMEOUT * 2);

  it("D122 a Saturday filing's snapshot round ends by issueStartBy less the snapshot reserve, where a weekday's ends 3 minutes on", async () => {
    const h = sat();
    satAgent(h);
    standInPublishIssue(h);
    stage(issueOk());
    const call = vi.mocked(runAgent).getMockImplementation()!;
    vi.mocked(runAgent).mockImplementation(async (...args) => {
      const r = await call(...args);
      h.clock.set(at(S, "03:55"));
      return r;
    });
    try {
      expect(await run(h, ["--trigger", "schedule"])).toBe(0);
    } finally {
      vi.mocked(runAgent).mockImplementation(call);
    }
    expect(vi.mocked(snapshotUrls)).toHaveBeenCalled();
    const snap = vi.mocked(snapshotUrls).mock.calls[0]![0];
    // 04:00 less the 4 minute reserve is 03:56, one minute after the clock stood; the weekday's cap, the 3 minute round, would be 03:58.
    near(snap.deadline! - Date.now(), MIN, 20_000);
    expect(lastRun(h)).toMatchObject({ outcome: "published_full", error_code: null });
    drop(h);
  }, TIMEOUT);

  it("D123 --clock-from with a past --date is a timed rehearsal of that morning, not a no-deadline run: the first line shows the morning's own hard stop", async () => {
    const h = sat({ start: "14:05" });
    satAgent(h);
    standInPublishIssue(h);
    stage(issueOk());
    h.clock.set(at(S, "14:05") + 3 * 24 * 60 * MIN);
    expect(await run(h, ["--trigger", "schedule", "--dry-run", "--date", S, "--clock-from", "03:22"])).toBe(0);
    expect(satLog(h).split("\n")[0]).toMatch(/^03:22:\d\d Unveiling Tracker daily run for 2026-10-17 \(schedule\) \(dry run\); Pace data to 2026-10-11; hard stop 04:25; retry cutoff 03:50; issue by 04:00\.$/);
    drop(h);
  }, TIMEOUT);
});
