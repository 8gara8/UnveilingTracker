// scripts/ledger-frame.ts (SPEC §8.15): the command that checks one batch of the 2026 Landmark frame, rehearses its records in a dry run and, from the main checkout on
// Kobol, pushes them as one commit. It follows scripts/catchup.ts (SPEC §8.14) step for step, so its tests follow tests/catchup.test.ts and tests/catchup-push.test.ts:
// the strict argument parser, the hours and the lock, the plain check that reads no page, `--verify`, the dry run's tree and its report, every refusal of `--push` in
// the order the command makes them (each before any work, leaving everything as it was), the commit, a failure at any step, and a stopping signal.
//
// Three things are pinned here that the library tests cannot see. First, the batch that was pushed once is refused by the command itself, before any page is read
// (publishFrame() keeps the same check as the backstop, after `prepare`). Second, `publishFrame()` and the dry run validate with no publishing target, which reads a
// stored record's DUAL_USE, BLOCKED_HOST and SOURCE_URL as warnings; the strict check of each file is the one `--verify` and `--push` run, so a file that holds one of the five
// codes is refused by both. Third, the report: Pace C's 2026 row before and after is what `landmarkCounts()` reads on the tree the dry run wrote, and a Landmark
// that C does not count yet is a warning, never a refusal.
//
// The non-push cases run in a frame world (tests/helpers/catchup-world.ts: a root with `config/`, `content/`, `seed/ledger-frame/<batch>/` and the decided file); the
// push cases run in the shared harness (tests/helpers/harness.ts: a bare remote standing in for GitHub and a clone as the main checkout) seeded with the same files,
// committed. Every page the files cite is answered from a folder `frameFeeds()` writes, through `UT_FIXTURE_FEEDS`; nothing touches the network.
// New for this project; Cyber has no frame. The harness and its stand-in remote are Cyber's pattern (tests/publish.test.ts); the cases follow tests/catchup*.test.ts.
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FindingData } from "@/fixtures/src/catchup";
import { loadConfig } from "@/lib/config";
import { addDays } from "@/lib/dates";
import { textSha256 } from "@/lib/html-text";
import { fetchFeed, type FetchOptions, type FetchResult } from "@/lib/feeds/http";
import { FRAME_FOLDER } from "@/lib/frame-batch";
import { landmarkCounts } from "@/lib/metrics/ledger-stats";
import { error } from "@/lib/rules/types";
import { Finding } from "@/lib/schema/finding";
import { CANARY_TOKEN } from "@/lib/vocab";
import { validateAll, type AllOptions, type AllResult, type ValidationIssue } from "@/lib/validate";
import * as catchup from "@/scripts/catchup";
import {
  DRY_RUN_DIR, HOURS, PUSH_HOURS, STOP_SIGNALS, USAGE, dryRun, dryRunDir, inHours, inPushHours, installStopGuards, main, onStop, parse, reportLines, runStopHooks, start,
  type FrameIo, type GuardedProcess,
} from "@/scripts/ledger-frame";
import { InputError, UsageError } from "@/scripts/ledger-seed";
import { testClock } from "@/scripts/lib/clock";
import { acquireLock, releaseLock } from "@/scripts/lib/lock";
import { snapshotFile } from "@/scripts/lib/snapshot";
import { FRAME_PUSH_DIR, NOT_ARM64, type OnStop, type PublishDeps } from "@/scripts/publish";
import {
  AT, CODE_COMMIT, FRAME_BATCH, FRAME_DECIDED_PATH, FRAME_FILE_AI, FRAME_FILE_NONE, PUSH_DAY, filesOf, frameAi, frameDecidedText, frameFeeds, frameNone, frameRows, frameWorld,
  removeCatchUpRoots, snapshotOf,
  type FrameWorld,
} from "./helpers/catchup-world";
import { REPO, inRoot, makeHarness, type Harness } from "./helpers/harness";
import { storedWorld, writeWorld, type StoredWorld } from "./helpers/stored-world";

vi.setConfig({ testTimeout: 120_000 });

/** Every call of validateAll(): the folder and the options, so that a test can see what the dry run and the push judge with. */
const validated = vi.hoisted(() => ({ calls: [] as { dir: string; opts: Record<string, unknown> }[] }));
vi.mock("@/lib/validate-stored", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/validate-stored")>();
  return {
    ...real,
    validateAll: (dir: string, opts: Record<string, unknown>) => {
      validated.calls.push({ dir, opts });
      return real.validateAll(dir, opts as never);
    },
  };
});

const config = loadConfig(path.join(REPO, "config"));
const D = PUSH_DAY;
const IN = `${FRAME_FOLDER}/${FRAME_BATCH}`;
const SUBJECT = `ledger-frame: ${FRAME_BATCH}`;
const AI_ID = "bio-2026-0004";
const NONE_ID = "earth-2026-0005";
/** The files of the commit and of the dry run's tree, under content/ and relative to it, in code-unit order. */
const NEW = ["archive-index.json", `findings/${AI_ID}.json`, `findings/${NONE_ID}.json`, "glossary.json"];
const FILES = NEW.map((f) => `content/${f}`);

type Rec = Record<string, any>;
/** A frame finding file with changes made by `change`. */
const edited = (make: () => unknown, change: (f: Rec) => void): FindingData => {
  const f = make() as Rec;
  change(f);
  return f as FindingData;
};
const WRONG_QUOTE = (f: Rec): void => { f.ai.evidence[0].quote = "A sentence that is on no page of the paper"; };

// ── The worlds ───────────────────────────────────────────────────────────────────────────────────

const saved = { feeds: process.env.UT_FIXTURE_FEEDS, content: process.env.UT_CONTENT_DIR };
beforeEach(() => {
  process.env.UT_FIXTURE_FEEDS = frameFeeds();
  delete process.env.UT_CONTENT_DIR;
  validated.calls.length = 0;
});
const harnesses: Harness[] = [];
const roots: string[] = [];
afterEach(() => {
  runStopHooks();
  for (const h of harnesses.splice(0)) h.dispose();
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
  removeCatchUpRoots();
  if (saved.feeds === undefined) delete process.env.UT_FIXTURE_FEEDS;
  else process.env.UT_FIXTURE_FEEDS = saved.feeds;
  if (saved.content === undefined) delete process.env.UT_CONTENT_DIR;
  else process.env.UT_CONTENT_DIR = saved.content;
});
afterAll(() => removeCatchUpRoots());

interface Run {
  code: number;
  out: string[];
  err: string[];
  text: string;
  errText: string;
}

/** One `main()` over a frame world at 10:00 Taipei on the push day: the exit code and what it printed. */
async function run(w: FrameWorld, argv: string[], io: Partial<FrameIo> = {}): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { out: (x) => out.push(x), err: (x) => err.push(x), root: w.root, now: testClock(AT("10:00")), codeCommit: CODE_COMMIT, ...io });
  return { code, out, err, text: out.join("\n"), errText: err.join("\n") };
}

/** A fetch that counts every URL it is asked for and answers from the frame feeds (UT_FIXTURE_FEEDS). */
function counting() {
  const urls: string[] = [];
  const fn = (async (url: string, options?: FetchOptions): Promise<FetchResult> => {
    urls.push(url);
    return fetchFeed(url, options);
  }) as typeof fetchFeed;
  return { urls, fn };
}

const treeDir = (w: FrameWorld): string => path.join(w.root, ...dryRunDir(FRAME_BATCH).split("/"));
const lockOf = (root: string): string => path.join(root, "logs", ".lock");
const DRY = ["--in", IN, "--verify", "--dry-run"];
/** A Bluesky post that a file's reaction may cite (the host is one of config/post-hosts.json's). */
const POST_URL = "https://bsky.app/profile/dara.example.com/post/3kabc123";

// ── The command line ─────────────────────────────────────────────────────────────────────────────

describe("the command line", () => {
  it("CLA1 parse reads every flag and takes the batch from the last part of --in", () => {
    expect(parse(["--in", IN])).toEqual({ inDir: IN, batch: FRAME_BATCH, verify: false, dryRun: false, push: false, date: null, json: false });
    expect(parse(["--in", IN, "--verify", "--dry-run", "--date", "2026-12-10", "--json"])).toEqual({
      inDir: IN, batch: FRAME_BATCH, verify: true, dryRun: true, push: false, date: "2026-12-10", json: true,
    });
    expect(parse(["--in", `${IN}/`, "--verify", "--push", "--json"])).toEqual({ inDir: `${IN}/`, batch: FRAME_BATCH, verify: true, dryRun: false, push: true, date: null, json: true });
    // The folder is named for its batch, wherever it is: the batch is the whole variable part of the commit's subject.
    expect(parse(["--in", "/somewhere/else/pw-top10"]).batch).toBe("pw-top10");
    expect(parse(["--in", "x1"]).batch).toBe("x1");
  });

  it("CLA2 an unknown, repeated or valueless flag, a stray argument, a missing --in, a bad date and a folder that is no batch's are each a usage error", () => {
    const bad: string[][] = [
      [], ["--verify"], ["--in"], ["--in", ""], ["--in", IN, "--in", IN], ["--in", IN, "--verify", "--verify"], ["--in", IN, "--json", "--json"], ["--in", IN, "extra"],
      ["--in", IN, "--date", "2026-13-40"], ["--in", IN, "--date", ""], ["--in", IN, "--date"], ["--in", IN, "--out", "y"], ["--in", IN, "--date", "2026-12-10", "--date", "2026-12-11"],
      // The last part of --in must be a batch's name: lower-case words and digits joined by single hyphens, at most 30 characters.
      ["--in", "seed/ledger-frame/Bad_Name"], ["--in", "seed/ledger-frame/-lead"], ["--in", `seed/ledger-frame/${"a".repeat(31)}`], ["--in", "seed/ledger-frame/two  words"],
      ["--in", "seed/ledger-frame/pw-top10/.."],
    ];
    for (const argv of bad) expect(() => parse(argv), argv.join(" ")).toThrow();
    expect(() => parse(["--in", IN, "--date", "tomorrow"])).toThrow(UsageError);
    expect(() => parse(["--in", "seed/ledger-frame/Bad_Name"])).toThrow(/does not end in a batch name/);
    expect(parse(["--in", `seed/ledger-frame/${"a".repeat(30)}`]).batch).toBe("a".repeat(30));
  });

  it("CLA3 --push needs --verify and cannot be used with --dry-run or --date", () => {
    expect(() => parse(["--in", IN, "--push"])).toThrow(/^--push needs --verify/);
    expect(() => parse(["--in", IN, "--verify", "--push", "--dry-run"])).toThrow(/^--push and --dry-run cannot be used together/);
    expect(() => parse(["--in", IN, "--verify", "--push", "--date", D])).toThrow(/^--push takes no --date/);
    expect(parse(["--in", IN, "--verify", "--push"]).push).toBe(true);
  });

  it("CLA4 a usage error is exit 2 with the usage text, and nothing is read, locked or written", async () => {
    const w = frameWorld();
    const c = counting();
    const cases = [[], ["--in", IN, "--bogus"], ["--in", IN, "--date", "2026-02-30"], ["--in", "seed/ledger-frame/Bad_Name"], ["--in", IN, "--push"], ["--in", IN, "--verify", "--push", "--dry-run"],
      ["--in", IN, "--verify", "--push", "--date", D]];
    for (const argv of cases) {
      const r = await run(w, argv, { fetch: c.fn });
      expect(r.code, argv.join(" ")).toBe(2);
      expect(r.errText).toContain(USAGE);
      expect(r.out).toEqual([]);
    }
    expect(USAGE).toBe("Usage: npm run ledger:frame -- --in seed/ledger-frame/BATCH [--verify] [--dry-run] [--push] [--date D] [--json]");
    expect(c.urls).toEqual([]);
    expect(fs.existsSync(path.join(w.root, "logs"))).toBe(false);
  });

  it("CLA5 the command shares the catch-up's hours, stop guards and registry by name, not by copy", () => {
    expect(HOURS).toBe(catchup.HOURS);
    expect(PUSH_HOURS).toBe(catchup.PUSH_HOURS);
    expect(inHours).toBe(catchup.inHours);
    expect(inPushHours).toBe(catchup.inPushHours);
    expect(onStop).toBe(catchup.onStop);
    expect(runStopHooks).toBe(catchup.runStopHooks);
    expect(installStopGuards).toBe(catchup.installStopGuards);
    expect(STOP_SIGNALS).toBe(catchup.STOP_SIGNALS);
    expect(DRY_RUN_DIR).toBe("logs/dry-run/ledger-frame");
    expect(dryRunDir(FRAME_BATCH)).toBe(`logs/dry-run/ledger-frame/${FRAME_BATCH}`);
  });
});

// ── The hours and the lock ───────────────────────────────────────────────────────────────────────

describe("the hours and the lock", () => {
  it("CLH1 --verify and --dry-run are refused with exit 1 from 01:41 to 05:29, and nothing is read or written", async () => {
    for (const hhmm of ["01:41", "03:15", "04:30", "05:29"]) {
      for (const flag of ["--verify", "--dry-run"]) {
        const w = frameWorld();
        const c = counting();
        const r = await run(w, ["--in", IN, flag, "--date", D], { now: testClock(AT(hhmm)), fetch: c.fn });
        expect(r.code, `${hhmm} ${flag}`).toBe(1);
        expect(r.out).toHaveLength(1);
        expect(r.text).toContain(`REFUSED It is ${hhmm} Taipei`);
        expect(r.text).toContain("run from 05:30 and by 01:40");
        expect(c.urls).toEqual([]);
        expect(fs.existsSync(path.join(w.root, "logs"))).toBe(false);
      }
    }
  });

  it("CLH2 and allowed at 05:30, at 01:40 and in the evening", async () => {
    for (const hhmm of ["05:30", "10:00", "23:00", "01:40"]) {
      const r = await run(frameWorld(), [...DRY, "--date", D], { now: testClock(AT(hhmm)) });
      expect(r.code, `${hhmm}: ${r.text}`).toBe(0);
    }
  });

  it("CLH3 a plain check, which reads no page and writes nothing, runs at any hour and takes no lock", async () => {
    const w = frameWorld();
    const c = counting();
    const r = await run(w, ["--in", IN, "--date", D], { now: testClock(AT("03:15")), fetch: c.fn });
    expect(r.code).toBe(0);
    expect(c.urls).toEqual([]);
    expect(fs.existsSync(path.join(w.root, "logs"))).toBe(false);
  });

  it("CLH4 a refusal under --json is a JSON object with the reason", async () => {
    const r = await run(frameWorld(), [...DRY, "--json"], { now: testClock(AT("04:00")) });
    expect(r.code).toBe(1);
    expect(JSON.parse(r.text)).toEqual({ ok: false, refused: expect.stringContaining("It is 04:00 Taipei") });
  });

  it("CLH5 while a run holds logs/.lock nothing is read or written, and the lock is left to its holder", async () => {
    for (const flag of ["--verify", "--dry-run"]) {
      const w = frameWorld();
      expect(acquireLock(lockOf(w.root), AT("10:00")).acquired).toBe(true);
      try {
        const c = counting();
        const r = await run(w, ["--in", IN, flag], { fetch: c.fn });
        expect(r.code, flag).toBe(1);
        expect(r.out).toHaveLength(1);
        expect(r.text).toMatch(/^REFUSED The run lock logs\/\.lock is held \(pid \d+ since .+\); nothing was read or written\.$/);
        expect(c.urls).toEqual([]);
        expect(fs.existsSync(path.join(w.root, DRY_RUN_DIR))).toBe(false);
        expect(fs.existsSync(lockOf(w.root))).toBe(true);
      } finally {
        releaseLock(lockOf(w.root));
      }
    }
  });

  it("CLH6 the command takes the lock for its own run and frees it after: on success, on an invalid batch and on an input it cannot read", async () => {
    const cases: [FrameWorld, string[], number][] = [
      [frameWorld(), DRY, 0],
      [frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, WRONG_QUOTE), [FRAME_FILE_NONE]: frameNone() } }), ["--in", IN, "--verify"], 1],
      [frameWorld(), ["--in", `${FRAME_FOLDER}/nowhere`, "--verify"], 2],
    ];
    for (const [w, argv, code] of cases) {
      const seen: boolean[] = [];
      const r = await run(w, argv, { fetch: (async (url: string, options?: FetchOptions) => { seen.push(fs.existsSync(lockOf(w.root))); return fetchFeed(url, options); }) as typeof fetchFeed });
      expect(r.code, r.text + r.errText).toBe(code);
      expect(fs.existsSync(lockOf(w.root))).toBe(false);
      if (code !== 2) expect(seen.length).toBeGreaterThan(0);
      expect(seen.every(Boolean)).toBe(true);
    }
  });

  it("CLH7 a stale lock (its holder is gone) is replaced", async () => {
    const w = frameWorld();
    fs.mkdirSync(path.dirname(lockOf(w.root)), { recursive: true });
    fs.writeFileSync(lockOf(w.root), JSON.stringify({ pid: 2 ** 22 + 12345, started: new Date(AT("09:00")).toISOString() }));
    const r = await run(w, ["--in", IN, "--verify"]);
    expect(r.code, r.text).toBe(0);
    expect(fs.existsSync(lockOf(w.root))).toBe(false);
  });
});

// ── No flag, and --verify ────────────────────────────────────────────────────────────────────────

describe("the plain check and --verify", () => {
  it("CLN1 no flag: the offline checks, the notice that no page was read, and no page read", async () => {
    const w = frameWorld();
    const c = counting();
    const r = await run(w, ["--in", IN, "--date", D], { fetch: c.fn });
    expect(r.code).toBe(0);
    expect(c.urls).toEqual([]);
    expect(r.out[0]).toMatch(/^warning INPUT_MISSING \(verify\): Without --verify no page is read/);
    expect(r.out.at(-1)).toBe("Valid: 2 findings, 1 new term (no page was read).");
    expect(r.out).toHaveLength(2);
    // Nothing was written: no tree, no lock, no snapshot.
    expect(fs.existsSync(path.join(w.root, "logs"))).toBe(false);
    expect(fs.existsSync(path.join(w.root, "cache"))).toBe(false);
  });

  it("CLN2 no flag and an invalid batch: each issue is a line, the verdict is exit 1, and the decided file's refusals stop the run before a page", async () => {
    const w = frameWorld({ decided: "# a decided file with no answer\n" });
    const r = await run(w, ["--in", IN, "--date", D]);
    expect(r.code).toBe(1);
    expect(r.out[0]).toMatch(/^ERROR /);
    expect(r.out.at(-1)).toMatch(/^\d+ errors?: nothing was written\.$/);
    // A missing decided file is an error of the batch too, not a crash.
    const gone = frameWorld();
    fs.rmSync(path.join(gone.root, FRAME_DECIDED_PATH));
    const g = await run(gone, ["--in", IN, "--date", D]);
    expect(g.code).toBe(1);
    expect(g.text).toContain("decided.md");
  });

  it("CLN3 --verify reads each source page once, from the frame feeds, keeps the snapshots, and prints the summary without the notice", async () => {
    const w = frameWorld();
    const c = counting();
    const r = await run(w, ["--in", IN, "--verify", "--date", D], { fetch: c.fn });
    expect(r.code, r.text).toBe(0);
    expect(r.out).toEqual(["Valid: 2 findings, 1 new term."]);
    expect(c.urls.length).toBe(6);
    expect(new Set(c.urls).size).toBe(6);
    expect(fs.readdirSync(path.join(w.root, "cache", "snapshots")).length).toBeGreaterThan(0);
    // The second run reads the stored snapshots and asks for nothing.
    const again = counting();
    expect((await run(w, ["--in", IN, "--verify", "--date", D], { fetch: again.fn })).code).toBe(0);
    expect(again.urls).toEqual([]);
    // --verify alone writes no tree and prints no report: the report is the dry run's and the push's.
    expect(fs.existsSync(path.join(w.root, DRY_RUN_DIR))).toBe(false);
  });

  it("CLN4 --verify reports a source with no page as SEED_SOURCES at that file's source, with the page-text checks skipped, and exits 1", async () => {
    const missing = edited(frameNone, (f) => { f.sources[0].url = "https://journals.plos.org/plosone/article/ut-sample-frame-9999"; });
    const w = frameWorld({ files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: missing } });
    const r = await run(w, ["--in", IN, "--verify", "--date", D]);
    expect(r.code).toBe(1);
    expect(r.out.filter((l) => l.startsWith("ERROR ")).map((l) => l.split(":")[0])).toEqual([`ERROR SEED_SOURCES findings/${FRAME_FILE_NONE}.json`]);
    expect(r.text).toContain("sources[0].url");
    expect(r.text).toContain("has no page snapshot");
    expect(r.out.at(-1)).toBe("1 error: nothing was written.");
    // Without --verify the same batch is valid: no page was read, so none was missing.
    expect((await run(w, ["--in", IN, "--date", D])).code).toBe(0);
  });

  it("CLN5 a quote that is not on its page fails --verify at that file, and passes without it", async () => {
    const w = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, WRONG_QUOTE), [FRAME_FILE_NONE]: frameNone() } });
    const full = await run(w, ["--in", IN, "--verify", "--date", D]);
    expect(full.code).toBe(1);
    expect(full.out.filter((l) => l.startsWith("ERROR ")).map((l) => l.split(" ").slice(1, 3).join(" "))).toEqual([`QUOTE_VERBATIM findings/${FRAME_FILE_AI}.json:`]);
    expect((await run(w, ["--in", IN, "--date", D])).code).toBe(0);
  });

  it("CLN6 an input folder that cannot be read is exit 2 with the message on standard error, and nothing is written", async () => {
    const w = frameWorld();
    const r = await run(w, ["--in", `${FRAME_FOLDER}/nowhere`, "--date", D]);
    expect(r.code).toBe(2);
    expect(r.out).toEqual([]);
    expect(r.errText).toMatch(/nowhere/);
    expect(fs.existsSync(path.join(w.root, "logs"))).toBe(false);
  });

  it("CLN7 the date defaults to today in Taipei, and --date overrides it", async () => {
    const w = frameWorld();
    const now = testClock(Date.parse("2026-12-10T10:00:00+08:00"));
    const r = await run(w, ["--in", IN, "--json"], { now });
    expect(JSON.parse(r.text).findings).toEqual([AI_ID, NONE_ID]);
    const d = JSON.parse((await run(w, [...DRY, "--json"], { now })).text);
    expect(d.date).toBe("2026-12-10");
    expect(d.report.date).toBe("2026-12-10");
    const o = JSON.parse((await run(w, [...DRY, "--json", "--date", "2026-12-12"], { now })).text);
    expect(o.date).toBe("2026-12-12");
    expect(o.report.date).toBe("2026-12-12");
    // The row is read as the metrics file of the day after the push day will read it.
    expect(o.report.asOf).toBe("2026-12-13");
  });

  it("CLN8 --json of a plain check is one object: the verdict, the ids, no tree and no report, with the notice among the warnings", async () => {
    const w = frameWorld();
    const r = await run(w, ["--in", IN, "--date", D, "--json"]);
    expect(r.code).toBe(0);
    const j = JSON.parse(r.text);
    expect(Object.keys(j)).toEqual(["ok", "date", "batch", "verified", "dry_run", "findings", "terms", "tree", "files", "removed_tree", "report", "errors", "warnings"]);
    expect(j).toMatchObject({ ok: true, date: D, batch: FRAME_BATCH, verified: false, dry_run: false, findings: [AI_ID, NONE_ID], terms: ["antimicrobial-resistance"], tree: null, files: [], removed_tree: false, report: null, errors: [] });
    expect(j.warnings.map((x: ValidationIssue) => x.code)).toEqual(["INPUT_MISSING"]);
  });
});

// ── The dry run ──────────────────────────────────────────────────────────────────────────────────

describe("--dry-run", () => {
  it("CLD1 writes the records into a copy of the content folder under logs/dry-run/ledger-frame/<batch>/, apart from the page snapshots and the run lock, and leaves content/ and seed/ as they were", async () => {
    const w = frameWorld();
    const before = snapshotOf(w.contentDir);
    const seedBefore = snapshotOf(path.join(w.root, "seed"));
    const r = await run(w, [...DRY, "--date", D]);
    expect(r.code, r.text).toBe(0);
    const tree = filesOf(treeDir(w));
    for (const f of NEW) expect(tree.has(f), f).toBe(true);
    // The copy holds every file of the content folder, and the new ones on top: the commit would hold the four, no status, brief or metrics file.
    expect([...tree.keys()].filter((f) => !before.has(f)).sort()).toEqual([`findings/${AI_ID}.json`, `findings/${NONE_ID}.json`]);
    expect(r.out).toContain(`The commit "${SUBJECT}" would hold 4 files under content/:`);
    for (const f of NEW) expect(r.out).toContain(`  content/${f}`);
    expect(r.out).toContain(`Wrote the tree to ${dryRunDir(FRAME_BATCH)}/ and validateAll() found no error on it.`);
    // Outside logs/dry-run/ledger-frame/<batch>/ only the page snapshots of --verify (cache/snapshots/) were written, and the run lock, which is free again.
    expect(snapshotOf(w.contentDir)).toEqual(before);
    expect(snapshotOf(path.join(w.root, "seed"))).toEqual(seedBefore);
    expect(fs.readdirSync(w.root).sort()).toEqual(["cache", "config", "content", "docs", "logs", "seed"]);
    expect(fs.readdirSync(path.join(w.root, "logs")).sort()).toEqual(["dry-run"]);
    expect(fs.readdirSync(path.join(w.root, "logs", "dry-run")).sort()).toEqual(["ledger-frame"]);
    expect(fs.readdirSync(path.join(w.root, "logs", "dry-run", "ledger-frame")).sort()).toEqual([FRAME_BATCH]);
  });

  it("CLD2 a rerun on the same files is byte-identical, and a file left in the tree by an earlier run is removed, not kept", async () => {
    const w = frameWorld();
    expect((await run(w, [...DRY, "--date", D])).code).toBe(0);
    const first = filesOf(treeDir(w));
    fs.writeFileSync(path.join(treeDir(w), "stray.json"), "{}\n");
    const second = await run(w, [...DRY, "--date", D]);
    expect(second.code).toBe(0);
    expect(filesOf(treeDir(w))).toEqual(first);
    // The same command on the same files prints the same lines.
    const third = await run(w, [...DRY, "--date", D]);
    expect(third.out).toEqual(second.out);
  });

  it("CLD3 judges the tree with validateAll() and the run's config, and with no publishing target", async () => {
    const w = frameWorld();
    expect((await run(w, [...DRY, "--date", D])).code).toBe(0);
    const calls = validated.calls.filter((c) => c.dir === treeDir(w));
    expect(calls).toHaveLength(1);
    expect(Object.keys(calls[0]!.opts)).toEqual(["config"]);
    expect(calls[0]!.opts.config).toBeDefined();
  });

  it("CLD4 the files it writes are the schemas' own, as the Ledger's seeds are: history, no brief, entries by seed, no frame name", async () => {
    const w = frameWorld();
    expect((await run(w, [...DRY, "--date", D])).code).toBe(0);
    for (const id of [AI_ID, NONE_ID]) {
      const text = fs.readFileSync(path.join(treeDir(w), "findings", `${id}.json`), "utf8");
      const f = Finding.parse(JSON.parse(text));
      expect(text).toBe(`${JSON.stringify(f, null, 2)}\n`);
      expect(f).toMatchObject({ history: true, catch_up: false, ledger_frame: null, first_brief: null, significance: "landmark" });
      expect(f.rung_history.every((e) => e.by === "seed" && e.recorded === D)).toBe(true);
      expect(f.sources.every((s) => s.seen_as === "seed")).toBe(true);
    }
    const terms = JSON.parse(fs.readFileSync(path.join(treeDir(w), "glossary.json"), "utf8")).terms.map((t: { id: string }) => t.id);
    expect(terms).toContain("antimicrobial-resistance");
  });

  it("CLD5 a batch with an error writes nothing: no tree, exit 1, the error told", async () => {
    const w = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, WRONG_QUOTE), [FRAME_FILE_NONE]: frameNone() } });
    const r = await run(w, DRY);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/ERROR QUOTE_VERBATIM findings\/2026-03-02-01\.json/);
    expect(r.out.at(-1)).toBe("1 error: nothing was written.");
    expect(fs.existsSync(path.join(w.root, DRY_RUN_DIR))).toBe(false);
  });

  it("CLD6 a failed rerun removes the tree of the run before it and says so; a failed first run has none to remove and says no more", async () => {
    const w = frameWorld();
    expect((await run(w, DRY)).code).toBe(0);
    expect(fs.existsSync(path.join(treeDir(w), "findings", `${AI_ID}.json`))).toBe(true);
    // The same root, the batch now wrong: the stale tree must not be left for the site build to read.
    w.put(FRAME_FILE_AI, edited(frameAi, WRONG_QUOTE));
    const r = await run(w, DRY);
    expect(r.code).toBe(1);
    expect(fs.existsSync(path.join(w.root, DRY_RUN_DIR, FRAME_BATCH))).toBe(false);
    expect(r.out.at(-1)).toBe(`1 error: nothing was written. The dry-run tree of an earlier run (${dryRunDir(FRAME_BATCH)}/) was removed, so that it cannot be mistaken for this run's.`);
    expect(JSON.parse((await run(w, [...DRY, "--json"])).text)).toMatchObject({ ok: false, tree: null, files: [], removed_tree: false, report: null });
    // A first failed run: nothing to remove.
    const first = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, WRONG_QUOTE), [FRAME_FILE_NONE]: frameNone() } });
    const f = await run(first, DRY);
    expect(f.code).toBe(1);
    expect(f.out.at(-1)).toBe("1 error: nothing was written.");
    expect(f.text).not.toContain("earlier run");
    // --json of the rerun that removed a tree says so.
    const again = frameWorld();
    expect((await run(again, DRY)).code).toBe(0);
    again.put(FRAME_FILE_AI, edited(frameAi, WRONG_QUOTE));
    expect(JSON.parse((await run(again, [...DRY, "--json"])).text)).toMatchObject({ ok: false, removed_tree: true });
  });

  it("CLD7 a tree that validateAll() fails is reported as written, and is kept for the reader of the errors", async () => {
    const w = frameWorld();
    // A stored file that does not parse is left out by the reader, so the records build; validateAll() finds it on the tree.
    fs.writeFileSync(path.join(w.contentDir, "findings", "bio-2026-0099.json"), "{}\n");
    const r = await run(w, DRY);
    expect(r.code, r.text).toBe(1);
    expect(r.text).toMatch(/findings\/bio-2026-0099\.json/);
    expect(r.text).toContain("was written but is not to be used");
    expect(r.text).not.toMatch(/nothing was written/);
    expect(fs.existsSync(path.join(treeDir(w), "findings", `${AI_ID}.json`))).toBe(true);
    expect(JSON.parse((await run(w, [...DRY, "--json"])).text)).toMatchObject({ ok: false, tree: dryRunDir(FRAME_BATCH), removed_tree: false });
  });

  it("CLD8 the tree may not be inside the content folder or hold it, nor inside the batch's folder or hold it: InputError, and nothing is removed", async () => {
    const w = frameWorld();
    const tree = treeDir(w);
    fs.mkdirSync(tree, { recursive: true });
    fs.writeFileSync(path.join(tree, "mine.json"), "{}\n");
    const records = { batch: FRAME_BATCH, files: new Map([["a.json", "{}\n"]]) };
    for (const contentDir of [path.join(tree, "content"), path.join(w.root, "logs"), tree, w.root]) {
      expect(() => dryRun(w.root, { contentDir, config: w.config, records }), contentDir).toThrow(InputError);
      expect(fs.existsSync(path.join(tree, "mine.json")), contentDir).toBe(true);
    }
    for (const input of [path.join(w.root, "logs"), tree, path.join(tree, "findings"), w.root]) {
      expect(() => dryRun(w.root, { contentDir: w.contentDir, config: w.config, records }, input), input).toThrow(/inside one another/);
      expect(fs.existsSync(path.join(tree, "mine.json")), input).toBe(true);
    }
    // The control: a content folder and a batch folder beside the tree are fine, and the tree is rebuilt.
    const result = dryRun(w.root, { contentDir: w.contentDir, config: w.config, records }, w.dir);
    expect(result.tree).toBe(tree);
    expect(fs.existsSync(path.join(tree, "mine.json"))).toBe(false);
    expect(result.files).toEqual(["a.json"]);
  });

  it("CLD9 a batch folder that is the dry-run tree itself is exit 2, and the folder is not removed", async () => {
    const w = frameWorld();
    const inside = path.join(w.root, ...dryRunDir(FRAME_BATCH).split("/"));
    fs.mkdirSync(path.dirname(inside), { recursive: true });
    fs.cpSync(w.dir, inside, { recursive: true });
    const r = await run(w, ["--in", dryRunDir(FRAME_BATCH), "--dry-run", "--date", D]);
    expect(r.code).toBe(2);
    expect(r.errText).toContain("inside one another");
    expect(fs.existsSync(path.join(inside, "findings", `${FRAME_FILE_AI}.json`))).toBe(true);
  });

  it("CLD10 --json prints the verdict, the ids, the tree, the files and the report", async () => {
    const w = frameWorld();
    const r = await run(w, [...DRY, "--date", D, "--json"]);
    expect(r.code).toBe(0);
    expect(r.out).toHaveLength(1);
    const j = JSON.parse(r.text);
    expect(Object.keys(j)).toEqual(["ok", "date", "batch", "verified", "dry_run", "findings", "terms", "tree", "files", "removed_tree", "report", "errors", "warnings"]);
    expect(j).toMatchObject({
      ok: true, date: D, batch: FRAME_BATCH, verified: true, dry_run: true, findings: [AI_ID, NONE_ID], terms: ["antimicrobial-resistance"], tree: dryRunDir(FRAME_BATCH),
      files: NEW, removed_tree: false, errors: [], warnings: [],
    });
    expect(Object.keys(j.report)).toEqual(["batch", "date", "asOf", "row", "speed", "files", "decided", "notices"]);
    expect(j.report.files.map((f: { id: string; counted: boolean }) => [f.id, f.counted])).toEqual([[AI_ID, true], [NONE_ID, true]]);
  });

  it("CLD11 prints Pace C's 2026 row before and after and the decided file's counts, and the row is what landmarkCounts() reads on the tree it wrote", async () => {
    const w = frameWorld();
    const r = await run(w, [...DRY, "--date", D]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("Pace C, the row of 2026, as the metrics file of 2026-12-11 reads it: before 0 of 0 Landmarks with an AI role; after 1 of 2 Landmarks with an AI role.");
    expect(r.out).toContain("The decided file (docs/reports/frame-2026/decided.md): kept 1 with an AI role and 1 with none; dropped 0 with an AI role and 1 with none.");
    expect(r.out).toContain("  dropped for not_a_result: 0 with an AI role, 1 with none");
    // Every dropped reason with no row is left out of the lines.
    expect(r.out.filter((l) => l.startsWith("  dropped for "))).toEqual(["  dropped for not_a_result: 0 with an AI role, 1 with none"]);
    // The printed row, recomputed on the files the dry run wrote.
    const read = (dir: string): Finding[] => fs.readdirSync(path.join(dir, "findings")).sort().map((n) => Finding.parse(JSON.parse(fs.readFileSync(path.join(dir, "findings", n), "utf8"))));
    const asOf = addDays(D, 1);
    const checkers = w.config.checkers.checkers;
    const row = (list: Finding[]) => landmarkCounts(list, w.stored.corrections, checkers, asOf).landmarks.by_year.find((y) => y.year === 2026);
    const after = row(read(treeDir(w)));
    const before = row(w.stored.findings);
    expect(after).toEqual({ year: 2026, ai: 1, all: 2 });
    expect(before).toEqual({ year: 2026, ai: 0, all: 0 });
    const j = JSON.parse((await run(w, [...DRY, "--date", D, "--json"])).text);
    expect(j.report.row).toEqual({ before, after });
    expect(r.text).toContain(`after ${after!.ai} of ${after!.all} Landmarks with an AI role`);
  });

  it("CLD12 the speed block says what frameReport() says: the same window, the same cells, and the cases the batch adds", async () => {
    const w = frameWorld();
    const r = await run(w, [...DRY, "--date", D, "--json"]);
    const j = JSON.parse(r.text);
    const lines = reportLines(j.report);
    const speed = j.report.speed;
    expect(lines[1]).toBe(
      `Check speed, overall, over ${speed.window.from} to ${speed.window.to}: before ${speed.before.cases} cases, too few for a median; after ${speed.after.cases} cases, too few for a median; the batch adds no case.`,
    );
    // A case the batch adds is printed with its own days, which the overall cell hides while it is too few for a median: "1 day" in the singular.
    const added = reportLines({ ...j.report, speed: { ...speed, added: ["bio-2026-0004", "earth-2026-0005"], days: { "bio-2026-0004": 284, "earth-2026-0005": 1 } } })[1];
    expect(added).toContain("the batch adds 2 cases (bio-2026-0004: 284 days, earth-2026-0005: 1 day).");
    expect(reportLines({ ...j.report, speed: { ...speed, added: ["bio-2026-0004"], days: { "bio-2026-0004": 0 } } })[1]).toContain("the batch adds 1 case (bio-2026-0004: 0 days).");
    // A report with no speed says why, and a row that is not there is "no row".
    expect(reportLines({ ...j.report, speed: null })[1]).toBe("Check speed was not read: config/run.json has no rules_v05_from.");
    expect(reportLines({ ...j.report, row: { before: null, after: null } })[0]).toContain("before no row; after no row");
  });

  it("CLD13 a Landmark that Pace C does not count yet is a warning with its reason, not a refusal: exit 0, the tree is written, and the row is as the counted file leaves it", async () => {
    // A Landmark whose basis rests on a post is stored and shown in the Ledger, and the pre-v0.5 bar of C does not count it. The pages are not read, so the post has no page.
    const post = (f: Rec): void => {
      f.sources[1] = { ...f.sources[1], kind: "post", publisher: f.reactions[0].who, affiliation: f.reactions[0].affiliation, url: "https://bsky.app/profile/dara.example.com/post/3kabc123" };
    };
    const w = frameWorld({ files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, post) } });
    const r = await run(w, ["--in", IN, "--dry-run", "--date", D]);
    expect(r.code, r.text).toBe(0);
    const warning = r.out.find((l) => l.startsWith(`warning SCHEMA findings/${FRAME_FILE_NONE}.json`));
    expect(warning).toBeDefined();
    expect(warning).toContain("is stored and shown in the Ledger, but Pace C does not count it yet");
    expect(r.out.some((l) => l.includes(`${NONE_ID}, row L-102`) && l.includes("not counted by Pace C yet (its basis rests on a post"))).toBe(true);
    expect(r.out).toContain("Pace C, the row of 2026, as the metrics file of 2026-12-11 reads it: before 0 of 0 Landmarks with an AI role; after 1 of 1 Landmark with an AI role.");
    expect(fs.existsSync(path.join(treeDir(w), "findings", `${NONE_ID}.json`))).toBe(true);
    const j = JSON.parse((await run(w, ["--in", IN, "--dry-run", "--date", D, "--json"])).text);
    expect(j.ok).toBe(true);
    expect(j.errors).toEqual([]);
    expect(j.warnings.map((x: ValidationIssue) => [x.code, x.severity])).toContainEqual(["SCHEMA", "warning"]);
    expect(j.report.notices).toHaveLength(1);
    expect(j.report.files.find((f: { id: string }) => f.id === NONE_ID)).toMatchObject({ counted: false });
  });

  it("CLD13b a Landmark that adds to the ledger counter ancient_texts_ai is a warning too: the dry run prints it before the report, exit 0, and --json carries it", async () => {
    // A result of the humanities in ancient-texts with an AI role at a counted rung: no date gates the counter, so JL reads this before the go.
    const ancient = (f: Rec): void => { f.field = "humanities"; f.subfield = "ancient-texts"; };
    const w = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, ancient), [FRAME_FILE_NONE]: frameNone() } });
    const r = await run(w, ["--in", IN, "--dry-run", "--date", D]);
    expect(r.code, r.text).toBe(0);
    const warning = r.out.findIndex((l) => l.startsWith(`warning SCHEMA findings/${FRAME_FILE_AI}.json`) && l.includes("ancient_texts_ai"));
    expect(warning).toBeGreaterThanOrEqual(0);
    expect(warning).toBeLessThan(r.out.findIndex((l) => l.startsWith("Pace C, the row of 2026")));
    const j = JSON.parse((await run(w, ["--in", IN, "--dry-run", "--date", D, "--json"])).text);
    expect(j.ok).toBe(true);
    expect(j.report.notices).toHaveLength(1);
    // The one warning besides the report's is the note that no page was read (this run has no --verify).
    expect(j.warnings.map((x: ValidationIssue) => x.path)).toEqual(["(verify)", `findings/${FRAME_FILE_AI}.json`]);
  });

  it("CLD14 a Landmark made without AI builds, is stored with ai.role none and is reported as no AI role", async () => {
    const w = frameWorld();
    const r = await run(w, [...DRY, "--date", D]);
    expect(r.code).toBe(0);
    expect(r.out).toContain(`  findings/${FRAME_FILE_NONE}.json: ${NONE_ID}, row L-102, list science-boty-2026, AI role none, first public record 2026-04-01: counted by Pace C`);
    expect(r.out).toContain(`  findings/${FRAME_FILE_AI}.json: ${AI_ID}, row L-101, list physics-world-top10-2026, AI role ai, first public record 2026-03-02: counted by Pace C`);
    const stored = Finding.parse(JSON.parse(fs.readFileSync(path.join(treeDir(w), "findings", `${NONE_ID}.json`), "utf8")));
    expect(stored.ai.role).toBe("none");
    expect(stored.significance).toBe("landmark");
  });
});

// ── The strict judge ─────────────────────────────────────────────────────────────────────────────

/** The first source's address with a user name before the host (`https://name@host/...`), which SOURCE_URL refuses. */
function userInfoOnSource(f: Rec): void {
  const u = new URL(f.sources[0].url);
  u.username = "reader";
  f.sources[0].url = u.toString();
}
/**
 * A file of the batch that holds each code the strict judge must refuse. `change` edits the batch's AI file (biology, which reads numbered steps) and `path` is where the
 * refusal says it is; `stored`, when there is one, makes the same fault in a stored finding (default: the explainer's background, as `change` has it). DUAL_USE, BLOCKED_HOST and
 * SOURCE_URL are the ARCHIVE_WARNING_CODES, which a stored record that is not being published reads as warnings; SECRET_LIKE and CANARY are errors everywhere.
 */
const STRICT: { code: string; path: string; change: (f: Rec) => void; stored?: (f: Rec) => void }[] = [
  { code: "DUAL_USE", path: "explainer\\.background", change: (f) => { f.explainer.background = `Step 1: the team grew the cells. Step 2: the team counted the cells. ${f.explainer.background}`; } },
  { code: "SECRET_LIKE", path: "explainer\\.background", change: (f) => { f.explainer.background += ` ${["AK", "IA", "ABCDEFGHIJKLMNOP"].join("")}`; } },
  { code: "CANARY", path: "explainer\\.background", change: (f) => { f.explainer.background += ` ${CANARY_TOKEN}`; } },
  { code: "BLOCKED_HOST", path: "explainer\\.background", change: (f) => { f.explainer.background += " More is at bit.ly/ut-sample-frame."; } },
  { code: "SOURCE_URL", path: "sources\\[0\\]\\.url", change: userInfoOnSource, stored: userInfoOnSource },
];
const strictFiles = (change: (f: Rec) => void): Record<string, FindingData> => ({ [FRAME_FILE_AI]: edited(frameAi, change), [FRAME_FILE_NONE]: frameNone() });

describe("the strict judge: each file is judged in draft mode, DUAL_USE, SECRET_LIKE, CANARY, BLOCKED_HOST and SOURCE_URL among the codes", () => {
  it("CLJ1 --verify and --dry-run refuse a file that holds each of the five codes, at that file, and write no tree", async () => {
    for (const { code, path: where, change } of STRICT) {
      for (const argv of [["--in", IN, "--verify"], DRY, ["--in", IN, "--verify", "--dry-run", "--json"]]) {
        const w = frameWorld({ files: strictFiles(change) });
        const r = await run(w, argv);
        expect(r.code, `${code} ${argv.join(" ")}`).toBe(1);
        if (argv.includes("--json")) {
          const j = JSON.parse(r.text);
          expect(j.ok).toBe(false);
          expect(j.errors.map((e: ValidationIssue) => e.code)).toContain(code);
          expect(j.tree).toBeNull();
        } else {
          expect(r.text, code).toMatch(new RegExp(`ERROR ${code} findings/${FRAME_FILE_AI}\\.json: ${where}`));
          expect(r.out.at(-1)).toMatch(/^\d+ errors?: nothing was written\.$/);
        }
        expect(fs.existsSync(path.join(w.root, DRY_RUN_DIR))).toBe(false);
      }
    }
  });

  it("CLJ2 the premise: validated as stored, with the config and no publishing target, DUAL_USE, BLOCKED_HOST and SOURCE_URL are warnings and SECRET_LIKE and CANARY stay errors", async () => {
    // The tree of a clean dry run, with each text put into the stored finding: this is the judgement publishFrame() and the dry run's validateAll() make of it.
    const w = frameWorld();
    expect((await run(w, [...DRY, "--date", D])).code).toBe(0);
    for (const { code, change, stored: changeStored } of STRICT) {
      const copy = fs.mkdtempSync(path.join(os.tmpdir(), "ut-frame-strict-"));
      roots.push(copy);
      fs.cpSync(treeDir(w), copy, { recursive: true });
      const file = path.join(copy, "findings", `${AI_ID}.json`);
      const stored = JSON.parse(fs.readFileSync(file, "utf8"));
      if (changeStored !== undefined) {
        changeStored(stored);
      } else {
        const holder = { explainer: { background: stored.explainer.background.en } } as Rec;
        change(holder);
        stored.explainer.background.en = holder.explainer.background;
      }
      fs.writeFileSync(file, `${JSON.stringify(stored, null, 2)}\n`);
      const found = validateAll(copy, { config: w.config }).issues.filter((i) => i.code === code);
      expect(found.length, code).toBeGreaterThan(0);
      const severity = code === "DUAL_USE" || code === "BLOCKED_HOST" || code === "SOURCE_URL" ? "warning" : "error";
      expect(new Set(found.map((i) => i.severity)), code).toEqual(new Set([severity]));
    }
  });
});

// ── --push: the refusals ─────────────────────────────────────────────────────────────────────────

interface SetupOptions {
  /** Taipei "HH:MM" the clock starts at; default "10:00". */
  start?: string;
  files?: Record<string, FindingData>;
  decided?: string;
  stored?: StoredWorld;
  /** Writes more files into the clone before the seed commit. */
  seed?: (h: Harness) => void;
}

/**
 * A harness (a bare remote standing in for GitHub and a clone as the main checkout) whose seed commit holds `config/`, the stored world as `content/`, the batch under
 * `seed/ledger-frame/<batch>/` and the decided file: a checkout as it stands on Kobol after the batch's PR is merged, clean on `main`.
 */
function setup(o: SetupOptions = {}): Harness {
  const h = makeHarness({
    date: PUSH_DAY,
    start: o.start ?? "10:00",
    seed: (hh) => {
      writeWorld(path.join(hh.root, "content"), o.stored ?? storedWorld());
      const w = frameWorld({ ...(o.files === undefined ? {} : { files: o.files }), ...(o.decided === undefined ? {} : { decided: o.decided }) });
      fs.cpSync(w.dir, path.join(hh.root, IN), { recursive: true });
      fs.mkdirSync(path.join(hh.root, path.dirname(FRAME_DECIDED_PATH)), { recursive: true });
      fs.copyFileSync(path.join(w.root, FRAME_DECIDED_PATH), path.join(hh.root, FRAME_DECIDED_PATH));
      o.seed?.(hh);
    },
  });
  harnesses.push(h);
  return h;
}

interface PushOptions {
  argv?: string[];
  io?: Partial<FrameIo>;
  /** Environment variables set for the call (the harness unsets `UT_CONTENT_DIR` before it). */
  env?: Record<string, string>;
  /** The root the command is given (default the harness's clone). */
  root?: string;
}

const PUSH = ["--in", IN, "--verify", "--push"];

/** One `main()` over the harness's clone, as Kobol runs it in the main checkout: the exit code and what it printed. */
async function push(h: Harness, o: PushOptions = {}): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  // The harness points UT_FIXTURE_FEEDS at the repository's feeds inside inRoot(); the pages of a frame are the frame feeds'.
  const feeds = process.env.UT_FIXTURE_FEEDS ?? "";
  const code = await inRoot(h, async () => {
    const env = { UT_FIXTURE_FEEDS: feeds, ...(o.env ?? {}) };
    const before = new Map(Object.keys(env).map((k) => [k, process.env[k]] as const));
    Object.assign(process.env, env);
    try {
      return await main(o.argv ?? PUSH, {
        out: (x) => out.push(x), err: (x) => err.push(x), root: o.root ?? h.root, now: h.clock, arch: "arm64", repo: h.remote, sleep: h.deps.sleep, codeCommit: CODE_COMMIT, ...o.io,
      });
    } finally {
      for (const [k, v] of before) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
  return { code, out, err, text: out.join("\n"), errText: err.join("\n") };
}

/** Everything a refusal or a failed push must leave alone: HEAD, origin's main, every entry of `content/` (folders too) and `git status`. */
interface State {
  head: string;
  origin: string;
  content: Map<string, string | null>;
  status: string;
}
const stateOf = (h: Harness): State => ({
  head: h.git("rev-parse", "HEAD"),
  origin: h.git("-C", h.remote, "rev-parse", "main"),
  content: snapshotOf(path.join(h.root, "content")),
  status: h.git("status", "--porcelain", "--untracked-files=all"),
});
const copyOf = (h: Harness): string => path.join(h.root, ...FRAME_PUSH_DIR.split("/"));

/** Nothing was committed, nothing was pushed, `content/` is byte-identical with no folder made, the lock is free and the copy is gone. */
function expectUntouched(h: Harness, before: State): void {
  expect(stateOf(h)).toEqual(before);
  expect(h.remoteLog()).toEqual([]);
  expect(h.git("log", "--format=%s", "origin/main..HEAD")).toBe("");
  expect(fs.existsSync(lockOf(h.root))).toBe(false);
  expect(fs.existsSync(copyOf(h))).toBe(false);
}

/** A refusal: exit 1, the one line `REFUSED <reason>`. */
function expectRefused(r: Run, reason: string | RegExp): void {
  expect(r.code).toBe(1);
  expect(r.out).toHaveLength(1);
  expect(r.out[0]!.startsWith("REFUSED ")).toBe(true);
  if (typeof reason === "string") expect(r.out[0]).toBe(`REFUSED ${reason}`);
  else expect(r.out[0]!.slice("REFUSED ".length)).toMatch(reason);
}
/** Nothing was read or locked: no `logs/` and no `cache/`. */
const nothingRead = (h: Harness): void => {
  expect(fs.existsSync(path.join(h.root, "logs"))).toBe(false);
  expect(fs.existsSync(path.join(h.root, "cache"))).toBe(false);
};

/** A validator that runs the real one, tells `hook` which call it is (1 is the copy under `logs/ledger-frame-push`, 2 the tree itself) and may then fail it. */
function validator(hook: (n: number, dir: string, opts: AllOptions) => AllResult | void): { calls: string[]; opts: AllOptions[]; deps: PublishDeps } {
  const calls: string[] = [];
  const opts: AllOptions[] = [];
  return {
    calls,
    opts,
    deps: {
      validateTree: (dir: string, o: AllOptions) => {
        calls.push(dir);
        opts.push(o);
        const real = validateAll(dir, o);
        return hook(calls.length, dir, o) ?? real;
      },
    },
  };
}
const failing = (code = "XREF"): AllResult => {
  const e = error(code, "findings/x.json: id", `${code} forced by the test`);
  return { ok: false, errors: [e], warnings: [], issues: [e], files: [] };
};

describe("ledger:frame --push: every refusal comes before any work and leaves everything as it was", () => {
  it("CLR1 UT_CONTENT_DIR set: the push reads and writes content/ only", async () => {
    const h = setup();
    const before = stateOf(h);
    const r = await push(h, { env: { UT_CONTENT_DIR: "fixtures/site-content" } });
    expectRefused(r, "UT_CONTENT_DIR is set (fixtures/site-content). --push reads and writes content/ only: unset it.");
    expectUntouched(h, before);
    nothingRead(h);
  });

  it("CLR2 --in other than the checkout's own seed/ledger-frame/<batch> is refused before anything is read: a copy outside the checkout, an ignored folder, a sibling, a parent, a folder inside it", async () => {
    const h = setup();
    // The reviewed files in copies: outside the checkout, inside it in a folder listed in .git/info/exclude (where `git status` cannot see it), and beside it as a sibling.
    const outside = path.join(h.base, "seed-copy", FRAME_BATCH);
    fs.cpSync(path.join(h.root, IN), outside, { recursive: true });
    fs.cpSync(outside, path.join(h.root, "local-seed", FRAME_BATCH), { recursive: true });
    fs.cpSync(outside, path.join(h.root, "seed", FRAME_BATCH), { recursive: true });
    fs.appendFileSync(path.join(h.root, ".git", "info", "exclude"), "local-seed/\n");
    const before = stateOf(h);
    for (const inDir of [outside, `local-seed/${FRAME_BATCH}`, path.join(h.root, "local-seed", FRAME_BATCH), `seed/${FRAME_BATCH}`, `${IN}/findings`, "seed/ledger-frame"]) {
      const c = counting();
      const r = await push(h, { argv: ["--in", inDir, "--verify", "--push"], io: { fetch: c.fn } });
      // The wording is general: the last part of --in is read as a batch's name, so `.../findings` and `seed/ledger-frame` would name folders that are nobody's.
      expectRefused(r, `--push reads only ${FRAME_FOLDER}/<batch> of the main checkout, the folder the merged PR holds, with the batch's name as the last part of --in (--in is ${JSON.stringify(inDir)}).`);
      expect(r.text).not.toContain(`${FRAME_FOLDER}/findings`);
      expect(c.urls).toEqual([]);
    }
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toEqual([]);
    nothingRead(h);
    // --verify and --dry-run keep taking any folder: the same copy is read.
    const dry = await push(h, { argv: ["--in", outside, "--verify", "--dry-run"] });
    expect(dry.code, dry.text).toBe(0);
    expect(h.remoteLog()).toEqual([]);
  });

  it("CLR3 the checkout's own folder in any spelling is the folder: a trailing slash, ./, an absolute path, a path that comes back to it", async () => {
    for (const spelling of [`${IN}/`, `./${IN}`, "ABS"]) {
      const h = setup();
      const inDir = spelling === "ABS" ? path.join(h.root, IN) : spelling;
      const r = await push(h, { argv: ["--in", inDir, "--verify", "--push"] });
      expect(r.code, `${spelling}: ${r.text}`).toBe(0);
      expect(h.remoteLog().map((c) => c.subject), spelling).toEqual([SUBJECT]);
    }
  });

  it("CLR4 not native arm64: the one line publish's own CLI gives", async () => {
    const h = setup();
    const before = stateOf(h);
    for (const arch of ["x64", "ia32", ""]) expectRefused(await push(h, { io: { arch } }), NOT_ARM64);
    expectUntouched(h, before);
    nothingRead(h);
  });

  it("CLR5 before 05:30, from 11:00 and in the night: the hours of the push, and the message says what time it is", async () => {
    expect(PUSH_HOURS).toEqual({ from: "05:30", until: "11:00" });
    for (const [t, ok] of [["05:29", false], ["05:30", true], ["10:59", true], ["11:00", false], ["23:59", false], ["00:00", false], ["04:30", false]] as const) expect(inPushHours(t), t).toBe(ok);
    for (const startAt of ["05:29", "04:30", "00:10", "11:00", "11:01", "23:30"]) {
      const h = setup({ start: startAt });
      const before = stateOf(h);
      const r = await push(h);
      expectRefused(r, new RegExp(`^It is ${startAt} Taipei\\. --push runs from 05:30 and before 11:00, after this morning's run and the siblings' and inside publish's own limit \\(SPEC §8\\.15\\)\\.$`));
      expectUntouched(h, before);
      nothingRead(h);
    }
  });

  it("CLR6 in a worktree, on another branch than main, and with uncommitted changes: the push runs in the clean main checkout", async () => {
    const h = setup();
    const wt = path.join(h.base, "worktree");
    h.git("worktree", "add", "-q", "--detach", wt);
    expectRefused(await push(h, { root: wt }), "--push runs in the main checkout, not a worktree.");
    expect(fs.existsSync(path.join(wt, "logs"))).toBe(false);
    expect(h.remoteLog()).toEqual([]);

    const b = setup();
    b.git("checkout", "-q", "-b", "feature");
    const beforeBranch = stateOf(b);
    expectRefused(await push(b), "--push runs on main (this checkout is on feature).");
    expectUntouched(b, beforeBranch);
    nothingRead(b);

    const edits: [string, (hh: Harness) => void][] = [
      ["a changed tracked file", (hh) => fs.appendFileSync(path.join(hh.root, "content", "glossary.json"), " ")],
      ["an untracked file", (hh) => fs.writeFileSync(path.join(hh.root, "notes.txt"), "x")],
      ["a staged change", (hh) => { fs.writeFileSync(path.join(hh.root, IN, "extra.json"), "{}\n"); hh.git("add", `${IN}/extra.json`); }],
      ["a deleted file", (hh) => fs.rmSync(path.join(hh.root, IN, "findings", `${FRAME_FILE_NONE}.json`))],
    ];
    for (const [label, edit] of edits) {
      const d = setup();
      edit(d);
      const before = stateOf(d);
      expectRefused(await push(d), "--push needs a clean checkout: commit or stash the changes first.");
      expect(stateOf(d), label).toEqual(before);
      expect(d.remoteLog(), label).toEqual([]);
      nothingRead(d);
    }
  });

  it("CLR7 where git cannot be read: the push needs the main checkout", async () => {
    const h = setup();
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), "ut-nogit-"));
    roots.push(bare);
    expectRefused(await push(h, { root: bare, argv: ["--in", path.join(bare, IN), "--verify", "--push"] }), /^--push needs the main checkout, and git could not be read here: /);
    expect(fs.readdirSync(bare)).toEqual([]);
  });

  it("CLR8 a file of the batch folder that git ignores is refused: a clean git status does not show it, and no PR held it", async () => {
    const h = setup();
    const extra = `${IN}/findings/2026-05-05-01.json`;
    fs.appendFileSync(path.join(h.root, ".git", "info", "exclude"), `${extra}\n`);
    fs.writeFileSync(path.join(h.root, extra), fs.readFileSync(path.join(h.root, IN, "findings", `${FRAME_FILE_NONE}.json`), "utf8"));
    const before = stateOf(h);
    expect(before.status).toBe("");
    const c = counting();
    const r = await push(h, { io: { fetch: c.fn } });
    expectRefused(r, `--push reads only what git tracks in ${IN}, and git ignores "${extra}": no PR held it.`);
    expect(c.urls).toEqual([]);
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toEqual([]);
    nothingRead(h);
    // The control: with the file gone the same checkout pushes.
    fs.rmSync(path.join(h.root, extra));
    expect((await push(h)).code).toBe(0);
  });

  it("CLR9 the batch was pushed before: refused in one line before any page is read, and nothing more is committed; a commit only HEAD holds is said to be one GitHub lacks", async () => {
    // A commit with the batch's subject is in HEAD only: a push that was stopped between its commit and its push (a SIGKILL, a power cut). The check is the subject, whole, in
    // origin's main or in HEAD, so it is refused before any page is read, but nothing reached GitHub, and the line must not say the batch was pushed: the next morning pushes it.
    const local = setup();
    local.git("commit", "--allow-empty", "-q", "-m", SUBJECT);
    const beforeLocal = stateOf(local);
    const c1 = counting();
    const r1 = await push(local, { io: { fetch: c1.fn } });
    expectRefused(r1, `The batch ${FRAME_BATCH} is in a commit that GitHub lacks (${JSON.stringify(SUBJECT)} is in git log origin/main..HEAD): an earlier push was stopped between its commit and its push, `
      + "and nothing is written again. The next morning's start pushes that commit; `git reset --hard origin/main` drops it (SPEC §8.15).");
    expect(r1.text).not.toContain("was pushed before");
    expect(r1.text).not.toContain("already in main's history");
    expect(c1.urls).toEqual([]);
    expect(stateOf(local)).toEqual(beforeLocal);
    expect(local.git("log", "--format=%s", "origin/main..HEAD")).toBe(SUBJECT);
    nothingRead(local);
    const asJson = await push(local, { argv: [...PUSH, "--json"] });
    expect(JSON.parse(asJson.text)).toEqual({ ok: false, refused: expect.stringContaining("is in a commit that GitHub lacks") });

    // The same after a real push: the second run of the same batch reads no page.
    const h = setup();
    expect((await push(h)).code).toBe(0);
    const before = stateOf(h);
    const c2 = counting();
    const r2 = await push(h, { io: { fetch: c2.fn } });
    expectRefused(r2, /^The batch pw-top10 was pushed before: "ledger-frame: pw-top10" is already in main's history\./);
    expect(c2.urls).toEqual([]);
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toHaveLength(1);
    expect(fs.existsSync(lockOf(h.root))).toBe(false);
    // Under --json the refusal is one object.
    const j = await push(h, { argv: [...PUSH, "--json"] });
    expect(j.code).toBe(1);
    expect(JSON.parse(j.text)).toEqual({ ok: false, refused: expect.stringContaining("was pushed before") });
  });

  it("CLR10 a subject that only starts like the batch's is no push of it: other batches' commits do not refuse this one, and what stops it is the commits GitHub lacks", async () => {
    const h = setup();
    h.git("commit", "--allow-empty", "-q", "-m", `ledger-frame: ${FRAME_BATCH}-two`);
    h.git("commit", "--allow-empty", "-q", "-m", "ledger-frame: other");
    const before = stateOf(h);
    const c = counting();
    const r = await push(h, { io: { fetch: c.fn } });
    expect(r.code, r.text).toBe(1);
    expect(r.text).not.toContain("was pushed before");
    expect(r.out.at(-1)).toBe("Nothing was pushed: pending commits. content/ is as it was.");
    // The pending commits are refused before the pages are read, and are left where they were.
    expect(c.urls).toEqual([]);
    expect(stateOf(h)).toEqual(before);
    expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe("2");
  });

  it("CLR11 the run lock is held by another run: nothing is read or written, and the other run's lock stays", async () => {
    const h = setup();
    fs.mkdirSync(path.join(h.root, "logs"), { recursive: true });
    const held = JSON.stringify({ pid: 1, started: new Date(h.clock()).toISOString() });
    fs.writeFileSync(lockOf(h.root), held);
    const before = stateOf(h);
    const c = counting();
    const r = await push(h, { io: { fetch: c.fn } });
    expectRefused(r, /^The run lock logs\/\.lock is held \(pid 1 since \d{4}-\d{2}-\d{2}T[\d:.]+Z\); nothing was read or written\.$/);
    expect(fs.readFileSync(lockOf(h.root), "utf8")).toBe(held);
    expect(c.urls).toEqual([]);
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toEqual([]);
    expect(fs.existsSync(path.join(h.root, "cache"))).toBe(false);
    expect(fs.existsSync(copyOf(h))).toBe(false);
  });

  it("CLR12 the refusal under --json is one object with the reason, and a refusal is no usage error", async () => {
    const h = setup({ start: "11:30" });
    const r = await push(h, { argv: [...PUSH, "--json"] });
    expect(r.code).toBe(1);
    expect(JSON.parse(r.text)).toEqual({ ok: false, refused: expect.stringMatching(/^It is 11:30 Taipei\. --push runs from 05:30 and before 11:00/) });
  });

  it("CLR13 the order of the refusals: the environment, the folder, the architecture, the hour, the checkout, the ignored file, the pushed batch, the lock", async () => {
    // Everything is wrong at once; each fix shows the next refusal.
    const h = setup({ start: "12:00" });
    h.git("commit", "--allow-empty", "-q", "-m", SUBJECT);
    const head = h.git("rev-parse", "HEAD");
    const seedHead = h.git("rev-parse", "HEAD~1");
    h.git("checkout", "-q", "-b", "feature");
    fs.writeFileSync(path.join(h.root, "notes.txt"), "x");
    const extra = `${IN}/findings/2026-05-05-01.json`;
    fs.appendFileSync(path.join(h.root, ".git", "info", "exclude"), `${extra}\n`);
    fs.writeFileSync(path.join(h.root, extra), "{}\n");
    fs.mkdirSync(path.join(h.root, "logs"), { recursive: true });
    fs.writeFileSync(lockOf(h.root), JSON.stringify({ pid: 1, started: new Date(h.clock()).toISOString() }));
    const first = async (o: PushOptions = {}): Promise<string> => (await push(h, o)).out[0]!.split(/[.:(]/)[0]!;
    const reasons: string[] = [];
    reasons.push(await first({ env: { UT_CONTENT_DIR: "x" }, argv: ["--in", `elsewhere/${FRAME_BATCH}`, "--verify", "--push"], io: { arch: "x64" } }));
    reasons.push(await first({ argv: ["--in", `elsewhere/${FRAME_BATCH}`, "--verify", "--push"], io: { arch: "x64" } }));
    reasons.push(await first({ io: { arch: "x64" } }));
    reasons.push(await first());
    h.clock.set(AT("10:00"));
    reasons.push(await first());
    h.git("checkout", "-q", "main");
    reasons.push(await first());
    fs.rmSync(path.join(h.root, "notes.txt"));
    reasons.push(await first());
    fs.rmSync(path.join(h.root, extra));
    reasons.push(await first());
    h.git("reset", "-q", "--hard", seedHead);
    reasons.push(await first());
    expect(head).not.toBe(seedHead);
    expect(reasons).toEqual([
      "REFUSED UT_CONTENT_DIR is set ", "REFUSED --push reads only seed/ledger-frame/<batch> of the main checkout, the folder the merged PR holds, with the batch's name as the last part of --in ",
      "REFUSED Not native arm64", "REFUSED It is 12", "REFUSED --push runs on main ", "REFUSED --push needs a clean checkout",
      "REFUSED --push reads only what git tracks in seed/ledger-frame/pw-top10, and git ignores \"seed/ledger-frame/pw-top10/findings/2026-05-05-01",
      // The commit with the batch's subject is in HEAD alone here, so the line says GitHub lacks it (CLR9 has the line for a commit that is on GitHub).
      "REFUSED The batch pw-top10 is in a commit that GitHub lacks ", "REFUSED The run lock logs/",
    ]);
  });

  it("CLR14 the decided file that git ignores is refused as the batch folder's files are: a clean git status does not show it, the push reads it, and no PR held it", async () => {
    const h = setup();
    // The file is on disk and was never part of what the merged PR held: untracked, and hidden by a rule of .git/info/exclude, so `git status` is clean.
    h.git("rm", "-q", "--cached", FRAME_DECIDED_PATH);
    h.git("commit", "-q", "-m", "untrack the decided file");
    fs.appendFileSync(path.join(h.root, ".git", "info", "exclude"), `${FRAME_DECIDED_PATH}\n`);
    const before = stateOf(h);
    expect(before.status).toBe("");
    expect(fs.existsSync(path.join(h.root, FRAME_DECIDED_PATH))).toBe(true);
    const c = counting();
    const r = await push(h, { io: { fetch: c.fn } });
    expectRefused(r, `--push reads only what git tracks in ${FRAME_DECIDED_PATH}, and git ignores ${JSON.stringify(FRAME_DECIDED_PATH)}: no PR held it.`);
    expect(c.urls).toEqual([]);
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toEqual([]);
    nothingRead(h);
  });

  it("CLR15 git cannot say whether the batch was pushed (origin/main is not there): refused, and nothing is read, locked or written", async () => {
    const h = setup();
    h.git("update-ref", "-d", "refs/remotes/origin/main");
    const before = stateOf(h);
    const c = counting();
    const r = await push(h, { io: { fetch: c.fn } });
    expectRefused(r, new RegExp(`^Whether ${JSON.stringify(SUBJECT).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} is already in main's history could not be read \\(.+\\); nothing was read or written\\.$`));
    expect(c.urls).toEqual([]);
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toEqual([]);
    nothingRead(h);
  });
});

// ── --push: the commit ───────────────────────────────────────────────────────────────────────────

describe("ledger:frame --push: the commit", () => {
  it("CLS1 pushes one commit, `ledger-frame: pw-top10`, holding exactly the four files and nothing else", async () => {
    const h = setup();
    const before = stateOf(h);
    const r = await push(h);
    expect(r.errText).toBe("");
    expect(r.code).toBe(0);
    const log = h.remoteLog();
    expect(log).toHaveLength(1);
    expect(log[0]!.subject).toBe(SUBJECT);
    expect(log[0]!.files).toEqual(FILES);
    // The message is the subject alone, and the commit is the checkout's HEAD, on GitHub.
    expect(h.git("log", "-1", "--format=%B")).toBe(SUBJECT);
    expect(h.git("rev-parse", "HEAD")).toBe(log[0]!.sha);
    expect(h.git("-C", h.remote, "rev-parse", "main")).toBe(log[0]!.sha);
    expect(h.git("log", "--format=%s", "origin/main..HEAD")).toBe("");
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    // Only those files of content/ differ from before; no stored record moved.
    const after = stateOf(h);
    const changed = [...after.content].filter(([k, v]) => v !== null && before.content.get(k) !== v).map(([k]) => `content/${k}`).sort();
    expect(changed).toEqual(FILES);
    for (const [rel, text] of before.content) {
      if (text !== null && !FILES.includes(`content/${rel}`)) expect(after.content.get(rel), rel).toBe(text);
    }
    // What is on GitHub is what is in the checkout, byte for byte.
    for (const f of FILES) expect(h.remoteFile(f), f).toBe(fs.readFileSync(path.join(h.root, f), "utf8"));
    expect(fs.existsSync(lockOf(h.root))).toBe(false);
    expect(fs.existsSync(copyOf(h))).toBe(false);
  });

  it("CLS2 prints the report before it writes anything, then the subject, the counts, the files and the row", async () => {
    const h = setup();
    // What the checkout holds at the moment each line is printed: the report comes with no file written and no commit made.
    const lines: { line: string; written: boolean; head: string }[] = [];
    const head = h.git("rev-parse", "HEAD");
    const r = await push(h, {
      io: { out: (line: string) => void lines.push({ line, written: fs.existsSync(path.join(h.root, "content", "findings", `${AI_ID}.json`)), head: h.git("rev-parse", "HEAD") }) },
    });
    expect(r.code).toBe(0);
    const sha = h.remoteLog()[0]!.sha;
    const out = lines.map((l) => l.line);
    expect(out[0]).toBe("Pace C, the row of 2026, as the metrics file of 2026-12-11 reads it: before 0 of 0 Landmarks with an AI role; after 1 of 2 Landmarks with an AI role.");
    const pushedAt = out.findIndex((l) => l.startsWith("Pushed "));
    expect(pushedAt).toBe(7);
    expect(lines.slice(0, pushedAt).map((l) => [l.written, l.head])).toEqual(Array.from({ length: pushedAt }, () => [false, head]));
    expect(out.slice(1, pushedAt)).toEqual(reportLines(JSON.parse((await run(frameWorld(), [...DRY, "--date", D, "--json"])).text).report).slice(1));
    expect(out[pushedAt]).toBe(`Pushed "${SUBJECT}" (${sha.slice(0, 7)}) to main for ${D}: 2 findings, 1 new term.`);
    expect(out[pushedAt + 1]).toBe("The commit holds 4 files:");
    expect(out.slice(pushedAt + 2, pushedAt + 6)).toEqual(FILES.map((f) => `  ${f}`));
    expect(out[pushedAt + 6]).toBe("Pace C, the row of 2026, as the metrics file of 2026-12-11 reads it: before 0 of 0 Landmarks with an AI role; after 1 of 2 Landmarks with an AI role.");
    expect(out).toHaveLength(pushedAt + 7);
  });

  it("CLS3 --json prints one object: the subject, the commit, the ids, the files and the report, and nothing goes to standard error", async () => {
    const h = setup();
    const r = await push(h, { argv: [...PUSH, "--json"] });
    expect(r.code).toBe(0);
    expect(r.out).toHaveLength(1);
    const j = JSON.parse(r.out[0]!);
    expect(Object.keys(j)).toEqual(["ok", "pushed", "date", "batch", "subject", "sha", "findings", "terms", "files", "report", "warnings"]);
    expect(j).toMatchObject({ ok: true, pushed: true, date: D, batch: FRAME_BATCH, subject: SUBJECT, findings: [AI_ID, NONE_ID], terms: ["antimicrobial-resistance"], files: FILES, warnings: [] });
    expect(j.sha).toBe(h.remoteLog()[0]!.sha);
    expect(j.report.row).toEqual({ before: { year: 2026, ai: 0, all: 0 }, after: { year: 2026, ai: 1, all: 2 } });
    expect(r.errText).toBe("");
  });

  it("CLS4 takes the stamp of its own start: the day, the push day on every entry and source, and Pace C's row as of the next day", async () => {
    const h = setup();
    const r = await push(h);
    expect(r.code).toBe(0);
    for (const id of [AI_ID, NONE_ID]) {
      const f = Finding.parse(JSON.parse(fs.readFileSync(path.join(h.root, "content", "findings", `${id}.json`), "utf8")));
      expect(f.rung_history.every((e) => e.recorded === D && e.by === "seed")).toBe(true);
      expect(f.sources.every((s) => s.added === D && s.seen_as === "seed")).toBe(true);
      expect(f.updated).toBe(D);
      expect(f.history).toBe(true);
      expect(f.ledger_frame).toBeNull();
    }
  });

  it("CLS5 takes the lock before any work and holds it to the end, and validates twice with the config and no publishing target: a copy first, then the tree", async () => {
    const h = setup();
    const seen: { n: number; holder: number | null }[] = [];
    const v = validator((n) => {
      seen.push({ n, holder: fs.existsSync(lockOf(h.root)) ? JSON.parse(fs.readFileSync(lockOf(h.root), "utf8")).pid : null });
    });
    const r = await push(h, { io: { publishDeps: v.deps } });
    expect(r.code, r.text).toBe(0);
    expect(seen.map((s) => s.holder)).toEqual([process.pid, process.pid]);
    expect(v.calls).toEqual([path.join(h.root, "logs", "ledger-frame-push", "content"), path.join(h.root, "content")]);
    for (const o of v.opts) {
      expect(o.config).toBeDefined();
      expect(o).not.toHaveProperty("publishing");
    }
    expect(fs.existsSync(lockOf(h.root))).toBe(false);
    expect(fs.existsSync(copyOf(h))).toBe(false);
  });

  it("CLS6 reads the pages from cache/snapshots/ when a snapshot is there: a push after a --verify fetches nothing; with no snapshot it reads them itself", async () => {
    const h = setup();
    const first = counting();
    expect((await push(h, { argv: ["--in", IN, "--verify"], io: { fetch: first.fn } })).code).toBe(0);
    expect(first.urls.length).toBe(6);
    const second = counting();
    const r = await push(h, { io: { fetch: second.fn } });
    expect(r.errText).toBe("");
    expect(r.code).toBe(0);
    expect(second.urls).toEqual([]);
    expect(h.remoteLog().map((c) => c.subject)).toEqual([SUBJECT]);
    // The control: no snapshot, the pages are read by the push.
    const g = setup();
    const c = counting();
    expect((await push(g, { io: { fetch: c.fn } })).code).toBe(0);
    expect(c.urls.length).toBe(6);
  });

  it("CLS7 a dry run and a push write the same bodies for the same files, the stamp aside", async () => {
    const h = setup();
    const frozen = (): number => AT("10:00");
    const head = h.git("rev-parse", "HEAD");
    const dry = await push(h, { argv: ["--in", IN, "--verify", "--dry-run"], io: { now: frozen, codeCommit: head } });
    expect(dry.code, dry.text).toBe(0);
    const tree = path.join(h.root, ...dryRunDir(FRAME_BATCH).split("/"));
    const dryText = new Map(NEW.map((f) => [f, fs.readFileSync(path.join(tree, f), "utf8")] as const));
    const live = await push(h, { io: { now: frozen } });
    expect(live.code, live.text).toBe(0);
    for (const f of NEW) expect(dryText.get(f), f).toBe(fs.readFileSync(path.join(h.root, "content", f), "utf8"));
  });

  it("CLS8 the boundaries of the hours: 05:30, and 10:59 with the pages already read (a minute is too little to read them); at 10:59 with none no page is read", async () => {
    for (const startAt of ["05:30", "10:59"]) {
      const h = setup({ start: startAt });
      expect((await push(h, { argv: ["--in", IN, "--verify"] })).code, startAt).toBe(0);
      const c = counting();
      const r = await push(h, { io: { fetch: c.fn } });
      expect(r.code, `${startAt}: ${r.text}`).toBe(0);
      expect(c.urls).toEqual([]);
      expect(h.remoteLog().map((x) => x.subject), startAt).toEqual([SUBJECT]);
    }
    // At 10:59 with no snapshot no page is read: SEED_SOURCES names them and nothing is written.
    const h = setup({ start: "10:59" });
    const before = stateOf(h);
    const c = counting();
    const r = await push(h, { io: { fetch: c.fn } });
    expect(c.urls).toEqual([]);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/SEED_SOURCES/);
    expect(r.out.at(-1)).toMatch(/^\d+ errors?: nothing was written and nothing was pushed\.$/);
    expectUntouched(h, before);
    // At 10:58 there is a minute, and the pages are read.
    const g = setup({ start: "10:58" });
    const d = counting();
    expect((await push(g, { io: { fetch: d.fn } })).code).toBe(0);
    expect(d.urls.length).toBeGreaterThan(0);
  });

  it("CLS9 the pages are read only while the 11:00 limit leaves a minute as the clock stands when the checks begin, not as it stood at the command's start", async () => {
    // The command starts at 10:58, which leaves a minute (CLS8). The clock then moves on, as it does while the push takes the lock and syncs main, and reads 10:59:20 when the
    // checks begin: no minute is left, so no page is read and SEED_SOURCES stops the push before any file is written.
    const h = setup({ start: "10:58" });
    const before = stateOf(h);
    let moved = false;
    const onStop: OnStop = () => {
      if (!moved) {
        moved = true;
        h.clock.jump(80_000);
      }
      return () => {};
    };
    const c = counting();
    const r = await push(h, { io: { fetch: c.fn, onStop } });
    expect(moved).toBe(true);
    expect(c.urls).toEqual([]);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/SEED_SOURCES/);
    expect(r.out.at(-1)).toMatch(/^\d+ errors?: nothing was written and nothing was pushed\.$/);
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toEqual([]);
  });
});

describe("ledger:frame --push: the warnings of the check are printed before the commit", () => {
  /** The base table with rows that make two notices: Keep rows no file answers, and a pattern of drops that follows the AI role. */
  const noisy = (): string => frameDecidedText([
    ...frameRows(),
    { id: "L-104", list: "science-boty-2026", item: "SAMPLE: another prize", date: "unknown", role: "none", mark: "Drop (not_a_result)" },
    { id: "L-105", list: "science-boty-2026", item: "SAMPLE: a third prize", date: "unknown", role: "none", mark: "Drop (not_a_result)" },
    { id: "L-106", list: "physics-world-top10-2026", item: "SAMPLE: a model result", date: "2026-05-01", role: "ai", mark: "Keep" },
    { id: "L-107", list: "physics-world-top10-2026", item: "SAMPLE: another model result", date: "2026-06-01", role: "ai", mark: "Keep" },
  ]);

  it("CLW1 a batch with warnings pushes: each warning is a line before the report and before anything is written, and --json carries them", async () => {
    const h = setup({ decided: noisy() });
    const lines: { line: string; written: boolean }[] = [];
    const r = await push(h, { io: { out: (line: string) => void lines.push({ line, written: fs.existsSync(path.join(h.root, "content", "findings", `${AI_ID}.json`)) }) } });
    expect(r.code, r.text).toBe(0);
    const out = lines.map((l) => l.line);
    const report = out.findIndex((l) => l.startsWith("Pace C, the row of 2026"));
    expect(report).toBeGreaterThan(0);
    expect(out.slice(0, report).every((l) => l.startsWith("warning "))).toBe(true);
    expect(lines.slice(0, report + 7).every((l) => !l.written)).toBe(true);
    expect(h.remoteLog().map((c) => c.subject)).toEqual([SUBJECT]);
    const g = setup({ decided: noisy() });
    const j = JSON.parse((await push(g, { argv: [...PUSH, "--json"] })).out[0]!);
    expect(j.ok).toBe(true);
    expect(j.warnings.length).toBe(report);
    expect(j.warnings.every((x: ValidationIssue) => x.severity === "warning")).toBe(true);
  });

  it("CLW2 the same warnings are in the dry run: exit 0, each a line, and counted among the JSON's warnings", async () => {
    const w = frameWorld({ decided: noisy() });
    const r = await run(w, [...DRY, "--date", D]);
    expect(r.code, r.text).toBe(0);
    const warnings = r.out.filter((l) => l.startsWith("warning "));
    expect(warnings.length).toBeGreaterThan(0);
    const j = JSON.parse((await run(w, [...DRY, "--date", D, "--json"])).text);
    expect(j.warnings).toHaveLength(warnings.length);
  });

  it("CLW3 a Landmark that Pace C does not count yet pushes: its notice is a warning, printed before the report and before anything is written, and --json carries it", async () => {
    // The file's basis rests on a post, which the pre-v0.5 bar of C does not count (as CLD13). A push always reads the pages, so the post's page is a snapshot written here, where
    // --verify finds it: the text of a post is what its platform's public data said, and says what the reaction quotes.
    const post = (f: Rec): void => {
      f.sources[1] = { ...f.sources[1], kind: "post", publisher: f.reactions[0].who, affiliation: f.reactions[0].affiliation, url: POST_URL };
    };
    const files = { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, post) };
    const text = "Dara Placeholder (SAMPLE), Eastvale Institute, said: The dating method is sound and the samples were handled well.";
    const withPost = (): Harness => {
      const h = setup({ files });
      const file = snapshotFile(h.root, POST_URL);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${JSON.stringify({
        url: POST_URL, final_url: POST_URL, status: 200, fetched_at: "2026-12-11T09:00:00+08:00", content_type: "application/json", text_sha256: textSha256(text), article_types: [], via: "bluesky", text,
      })}\n`);
      return h;
    };
    const h = withPost();
    const lines: { line: string; written: boolean }[] = [];
    const r = await push(h, { io: { out: (line: string) => void lines.push({ line, written: fs.existsSync(path.join(h.root, "content", "findings", `${AI_ID}.json`)) }) } });
    expect(r.code, r.text).toBe(0);
    const out = lines.map((l) => l.line);
    const notice = out.findIndex((l) => l.startsWith(`warning SCHEMA findings/${FRAME_FILE_NONE}.json`));
    const report = out.findIndex((l) => l.startsWith("Pace C, the row of 2026"));
    expect(notice).toBe(0);
    expect(out[notice]).toContain("is stored and shown in the Ledger, but Pace C does not count it yet");
    expect(report).toBeGreaterThan(notice);
    expect(lines.slice(0, report + 7).every((l) => !l.written)).toBe(true);
    expect(out.some((l) => l.includes(`${NONE_ID}, row L-102`) && l.includes("not counted by Pace C yet (its basis rests on a post"))).toBe(true);
    expect(h.remoteLog().map((c) => c.subject)).toEqual([SUBJECT]);
    const g = withPost();
    const j = JSON.parse((await push(g, { argv: [...PUSH, "--json"] })).out[0]!);
    expect(j.ok).toBe(true);
    expect(j.warnings.map((x: ValidationIssue) => [x.code, x.severity])).toEqual([["SCHEMA", "warning"]]);
    expect(j.report.notices).toEqual(j.warnings);
    expect(j.report.files.find((f: { id: string }) => f.id === NONE_ID)).toMatchObject({ counted: false });
  });
});

// ── --push: a strict judge ───────────────────────────────────────────────────────────────────────

describe("ledger:frame --push: the strict judge reaches the push", () => {
  it("CLX1 a file that holds DUAL_USE, SECRET_LIKE, CANARY, BLOCKED_HOST or SOURCE_URL is refused by --push, though publishFrame() validates with no publishing target: nothing is written", async () => {
    for (const { code, path: where, change } of STRICT) {
      const h = setup({ files: strictFiles(change) });
      const before = stateOf(h);
      const v = validator(() => undefined);
      const r = await push(h, { io: { publishDeps: v.deps } });
      expect(r.code, code).toBe(1);
      expect(r.text, code).toMatch(new RegExp(`ERROR ${code} findings/${FRAME_FILE_AI}\\.json: ${where}`));
      expect(r.out.at(-1), code).toMatch(/^\d+ errors?: nothing was written and nothing was pushed\.$/);
      // The refusal is the command's own, before publishFrame() validates anything.
      expect(v.calls, code).toEqual([]);
      expectUntouched(h, before);
      const j = await push(h, { argv: [...PUSH, "--json"] });
      const parsed = JSON.parse(j.out[0]!);
      expect(parsed).toMatchObject({ ok: false, pushed: false });
      expect(parsed.errors.map((e: ValidationIssue) => e.code)).toContain(code);
      expect(parsed).not.toHaveProperty("failed");
      expectUntouched(h, before);
    }
  });

  it("CLX2 --verify finds an error on the synced tree: the issues are printed, and nothing is written or pushed", async () => {
    const h = setup({ files: { [FRAME_FILE_AI]: edited(frameAi, WRONG_QUOTE), [FRAME_FILE_NONE]: frameNone() } });
    const before = stateOf(h);
    const r = await push(h);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/QUOTE_VERBATIM/);
    expect(r.out.at(-1)).toBe("1 error: nothing was written and nothing was pushed.");
    expectUntouched(h, before);
  });

  it("CLX3 DUPLICATE is judged on the tree as it stands: a stored finding with the same title refuses the file, and nothing is written", async () => {
    const stored = storedWorld();
    stored.findings.find((f) => f.id === "bio-2026-0001")!.title = { en: "SAMPLE: A model proposes an antibiotic that works in mice", zh: null };
    const h = setup({ stored });
    const before = stateOf(h);
    const r = await push(h);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/DUPLICATE/);
    expect(r.out.at(-1)).toMatch(/^\d+ errors?: nothing was written and nothing was pushed\.$/);
    expectUntouched(h, before);
  });
});

// ── --push: a failure leaves nothing ─────────────────────────────────────────────────────────────

describe("ledger:frame --push: a failure at any step leaves content/ byte-identical, nothing committed and nothing waiting to be pushed", () => {
  it("CLF1 the validator fails on the copy: content/ was never touched, no folder was made, and the copy is removed", async () => {
    const h = setup();
    const before = stateOf(h);
    const v = validator((n) => (n === 1 ? failing() : undefined));
    const r = await push(h, { io: { publishDeps: v.deps } });
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe("Nothing was pushed: validation (XREF). content/ is as it was.");
    expect(v.calls).toEqual([path.join(h.root, "logs", "ledger-frame-push", "content")]);
    expectUntouched(h, before);
  });

  it("CLF2 the validator fails on the tree itself: the files written are put back, and the folders they made are removed", async () => {
    const h = setup();
    const before = stateOf(h);
    let during: Map<string, string | null> | null = null;
    const v = validator((n) => {
      if (n !== 2) return undefined;
      during = snapshotOf(path.join(h.root, "content"));
      return failing("XREF");
    });
    const r = await push(h, { io: { publishDeps: v.deps } });
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe("Nothing was pushed: validation (XREF). content/ is as it was.");
    expect(during!.has(`findings/${AI_ID}.json`)).toBe(true);
    expectUntouched(h, before);
  });

  it("CLF3 the push is rejected on every try: three waits of 2, 4 and 8 s, then the commit is dropped and nothing waits locally", async () => {
    const h = setup();
    const before = stateOf(h);
    h.pushes("reject");
    const r = await push(h);
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe("Nothing was pushed: push. content/ is as it was.");
    expect(h.waits()).toEqual([2000, 4000, 8000]);
    expectUntouched(h, before);
    expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe("0");
    // And a rerun on the same checkout goes through once GitHub takes pushes again.
    h.pushes("accept");
    expect((await push(h)).code).toBe(0);
    expect(h.remoteLog().map((c) => c.subject)).toEqual([SUBJECT]);
  });

  it("CLF4 an unreadable batch folder (a checkout with no folder for the batch) is an input error: exit 2, nothing written", async () => {
    const h = setup({ seed: (hh) => fs.rmSync(path.join(hh.root, IN), { recursive: true, force: true }) });
    const before = stateOf(h);
    const r = await push(h);
    expect(r.code).toBe(2);
    expect(r.out).toEqual([]);
    expect(r.errText).toContain(FRAME_BATCH);
    expectUntouched(h, before);
  });

  it("CLF5 a wrong repository: origin is not the project's, nothing is read from or written to it", async () => {
    const h = setup();
    const before = stateOf(h);
    const r = await push(h, { io: { repo: "https://github.com/someone/else.git" } });
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe("Nothing was pushed: wrong repository. content/ is as it was.");
    expectUntouched(h, before);
  });

  it("CLF6 a commit that GitHub lacks is not the push's to carry: refused, and the commit is still there", async () => {
    const h = setup();
    h.git("commit", "--allow-empty", "-q", "-m", "edition: 2026-12-10 (full)");
    const before = stateOf(h);
    const r = await push(h);
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe("Nothing was pushed: pending commits. content/ is as it was.");
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toEqual([]);
    expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe("1");
    expect(fs.existsSync(lockOf(h.root))).toBe(false);
  });

  it("CLF7 under --json a failed push is one object, `failed` holding the reason (a script reads it), and a push that did not pass --verify has no `failed`", async () => {
    const cases: { label: string; failed: string; make: () => Promise<Run> }[] = [
      {
        label: "validation", failed: "validation (XREF)",
        make: async () => push(setup(), { argv: [...PUSH, "--json"], io: { publishDeps: validator((n) => (n === 1 ? failing() : undefined)).deps } }),
      },
      {
        label: "push", failed: "push",
        make: async () => {
          const h = setup();
          h.pushes("reject");
          return push(h, { argv: [...PUSH, "--json"] });
        },
      },
      { label: "wrong repository", failed: "wrong repository", make: async () => push(setup(), { argv: [...PUSH, "--json"], io: { repo: "https://github.com/someone/else.git" } }) },
      {
        label: "pending commits", failed: "pending commits",
        make: async () => {
          const h = setup();
          h.git("commit", "--allow-empty", "-q", "-m", "edition: 2026-12-10 (full)");
          return push(h, { argv: [...PUSH, "--json"] });
        },
      },
    ];
    for (const c of cases) {
      const r = await c.make();
      expect(r.code, c.label).toBe(1);
      expect(r.out, c.label).toHaveLength(1);
      expect(JSON.parse(r.out[0]!), c.label).toEqual({ ok: false, pushed: false, failed: c.failed, errors: [], warnings: [] });
    }
  });

  it("CLF8 main cannot be synced with GitHub (a local commit outside the content layout): the line says so with git's reason, nothing is read or written, and the commit is still there", async () => {
    const h = setup();
    fs.writeFileSync(path.join(h.root, "notes.txt"), "x");
    h.git("add", "notes.txt");
    h.git("commit", "-q", "-m", "a note");
    const before = stateOf(h);
    const c = counting();
    const r = await push(h, { io: { fetch: c.fn } });
    expect(r.code).toBe(1);
    expect(r.out).toHaveLength(1);
    expect(r.out[0]).toBe("Nothing was pushed: main could not be synced with GitHub. main has 1 local commit(s) touching notes.txt, outside the content layout. content/ is as it was.");
    expect(c.urls).toEqual([]);
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toEqual([]);
    expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe("1");
    expect(fs.existsSync(lockOf(h.root))).toBe(false);
    const j = JSON.parse((await push(h, { argv: [...PUSH, "--json"] })).out[0]!);
    expect(j).toMatchObject({ ok: false, pushed: false, failed: expect.stringMatching(/^main could not be synced with GitHub\. main has 1 local commit/) });
  });
});

// ── Signals ──────────────────────────────────────────────────────────────────────────────────────

/** A stand-in for `process`: the handlers `installStopGuards()` sets, and the exit codes it asks for. */
function fakeProcess(): { proc: GuardedProcess; handlers: Map<string, () => void>; exits: number[] } {
  const handlers = new Map<string, () => void>();
  const exits: number[] = [];
  const proc = {
    on: (name: string, f: () => void) => void handlers.set(name, f),
    off: (name: string, f: () => void) => void (handlers.get(name) === f && handlers.delete(name)),
    exit: (code?: number) => void exits.push(code ?? 0),
  } as unknown as GuardedProcess;
  return { proc, handlers, exits };
}

describe("ledger:frame --push: a stopping signal", () => {
  for (const [name, code] of [["SIGHUP", 129], ["SIGINT", 130], ["SIGTERM", 143]] as const) {
    it(`CLG1 ${name} while the push is being retried: the commit is gone, content/ is as it was, the lock is free, and the exit is ${code}`, async () => {
      const h = setup();
      const before = stateOf(h);
      const f = fakeProcess();
      const undo = installStopGuards(f.proc);
      h.pushes("reject");
      let caught: { state: State; lock: boolean; copy: boolean; exits: number[]; ahead: string } | null = null;
      const sleep = async (): Promise<void> => {
        if (caught === null) {
          // The commit is made and the push is failing: the worst moment.
          expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe("1");
          f.handlers.get(name)!();
          caught = { state: stateOf(h), lock: fs.existsSync(lockOf(h.root)), copy: fs.existsSync(copyOf(h)), exits: [...f.exits], ahead: h.git("rev-list", "--count", "origin/main..HEAD") };
        }
        throw new Error("the process is gone");
      };
      try {
        await push(h, { io: { sleep } });
      } finally {
        undo();
      }
      expect(caught).not.toBeNull();
      expect(caught!.exits).toEqual([code]);
      expect(caught!.lock).toBe(false);
      expect(caught!.copy).toBe(false);
      expect(caught!.ahead).toBe("0");
      expect(caught!.state).toEqual(before);
    });
  }

  it("CLG2 SIGINT after the files are written and before the commit: the files are put back and the folders removed", async () => {
    const h = setup();
    const before = stateOf(h);
    const f = fakeProcess();
    const undo = installStopGuards(f.proc);
    let at: { state: State; lock: boolean; exits: number[] } | null = null;
    const v = validator((n) => {
      if (n !== 2) return undefined;
      expect(snapshotOf(path.join(h.root, "content")).has(`findings/${AI_ID}.json`)).toBe(true);
      f.handlers.get("SIGINT")!();
      at = { state: stateOf(h), lock: fs.existsSync(lockOf(h.root)), exits: [...f.exits] };
      return failing();
    });
    try {
      await push(h, { io: { publishDeps: v.deps } });
    } finally {
      undo();
    }
    expect(at!.exits).toEqual([130]);
    expect(at!.lock).toBe(false);
    expect(at!.state).toEqual(before);
  });

  it("CLG3 SIGTERM while the pages are read: the lock is free, and nothing is written", async () => {
    const h = setup();
    const f = fakeProcess();
    const undo = installStopGuards(f.proc);
    let at: { held: boolean; lock: boolean; exits: number[] } | null = null;
    const fetch = (async (): Promise<FetchResult> => {
      if (at === null) {
        const held = fs.existsSync(lockOf(h.root));
        f.handlers.get("SIGTERM")!();
        at = { held, lock: fs.existsSync(lockOf(h.root)), exits: [...f.exits] };
      }
      throw new Error("the process is gone");
    }) as unknown as typeof fetchFeed;
    try {
      await push(h, { io: { fetch } });
    } finally {
      undo();
    }
    expect(at!.held).toBe(true);
    expect(at!.lock).toBe(false);
    expect(at!.exits).toEqual([143]);
    expect(h.remoteLog()).toEqual([]);
  });

  it("CLG4 SIGTERM while a --verify or a dry run holds the lock: the lock is free", async () => {
    for (const argv of [["--in", IN, "--verify"], DRY]) {
      const w = frameWorld();
      const f = fakeProcess();
      const undo = installStopGuards(f.proc);
      let at: { held: boolean; lock: boolean; exits: number[] } | null = null;
      const fetch = (async (): Promise<FetchResult> => {
        if (at === null) {
          const held = fs.existsSync(lockOf(w.root));
          f.handlers.get("SIGTERM")!();
          at = { held, lock: fs.existsSync(lockOf(w.root)), exits: [...f.exits] };
        }
        throw new Error("the process is gone");
      }) as unknown as typeof fetchFeed;
      try {
        await run(w, argv, { fetch });
      } finally {
        undo();
      }
      expect(at!.held, argv.join(" ")).toBe(true);
      expect(at!.lock, argv.join(" ")).toBe(false);
      expect(at!.exits, argv.join(" ")).toEqual([143]);
    }
  });

  it("CLG5 a push that ends, by a commit or by a failure, leaves nothing registered: every clean-up it took is taken off again, and a later signal changes nothing", async () => {
    // A registry that counts: what the command and publishFrame() registered, and what is still registered when the push is over.
    const registry = (): { onStop: OnStop; active: Set<() => void>; took: () => number } => {
      const active = new Set<() => void>();
      let took = 0;
      return { active, took: () => took, onStop: (fn) => { took += 1; active.add(fn); return () => void active.delete(fn); } };
    };
    const ended: [string, () => Promise<{ h: Harness; code: number; reg: ReturnType<typeof registry> }>][] = [
      ["a push", async () => { const h = setup(); const reg = registry(); return { h, reg, code: (await push(h, { io: { onStop: reg.onStop } })).code }; }],
      ["a push that failed", async () => {
        const h = setup();
        const reg = registry();
        const v = validator((n) => (n === 2 ? failing() : undefined));
        return { h, reg, code: (await push(h, { io: { onStop: reg.onStop, publishDeps: v.deps } })).code };
      }],
      ["a push that did not pass --verify", async () => {
        const h = setup({ files: { [FRAME_FILE_AI]: edited(frameAi, WRONG_QUOTE), [FRAME_FILE_NONE]: frameNone() } });
        const reg = registry();
        return { h, reg, code: (await push(h, { io: { onStop: reg.onStop } })).code };
      }],
    ];
    for (const [label, end] of ended) {
      const { h, code, reg } = await end();
      expect(code, label).toBe(label === "a push" ? 0 : 1);
      // The command's own clean-up (it frees the lock) was registered, and so was publishFrame()'s, when it got as far as the files.
      expect(reg.took(), label).toBeGreaterThanOrEqual(label === "a push that did not pass --verify" ? 1 : 2);
      expect(reg.active.size, label).toBe(0);
      const f = fakeProcess();
      const undo = installStopGuards(f.proc);
      const before = stateOf(h);
      f.handlers.get("SIGTERM")!();
      expect(stateOf(h), label).toEqual(before);
      expect(f.exits, label).toEqual([143]);
      undo();
    }
  });

  it("CLG6 the script's start() takes the three stop signals and watches both output streams before it runs the command, and returns the command's exit code", async () => {
    const f = fakeProcess();
    const stdout = new EventEmitter();
    const stderr = Object.assign(new EventEmitter(), { write: () => true });
    const proc = Object.assign(f.proc, { stdout, stderr, exitCode: undefined as number | undefined });
    const errs: string[] = [];
    const code = await start(proc as never, ["--bogus"], { out: () => {}, err: (x) => void errs.push(x) });
    expect(code).toBe(2);
    expect(errs.join("\n")).toContain("Usage: npm run ledger:frame");
    expect([...f.handlers.keys()].sort()).toEqual(["SIGHUP", "SIGINT", "SIGTERM"]);
    expect(stdout.listenerCount("error")).toBe(1);
    expect(stderr.listenerCount("error")).toBe(1);
    // A stop signal runs what is registered and exits with 128 plus its number.
    const ran: string[] = [];
    onStop(() => void ran.push("cleaned"));
    f.handlers.get("SIGINT")!();
    expect(ran).toEqual(["cleaned"]);
    expect(f.exits).toEqual([130]);
  });

  it("CLG7 the script's own tail starts the command through start(), the one that takes the stop signals, and through nothing else", () => {
    const source = fs.readFileSync(path.join(REPO, "scripts", "ledger-frame.ts"), "utf8");
    // The tail runs only when the file is the script that was started; a test cannot start it, so its one line is read.
    expect(source.trimEnd().split("\n").at(-1)).toBe("if (startedAsScript()) void start().then(exitWith);");
    expect(source).not.toMatch(/^\s*(void )?main\(\)\.then\(/m);
  });
});
