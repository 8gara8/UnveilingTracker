// `npm run catchup -- --in seed/catchup --verify --push` and `publishCatchUp()` (SPEC §12.7 "The publish path", §8.7): the one commit that turns the checked
// catch-up files into stored records and pushes it to `main`. It is a direct push to the branch the site is built from, and a published record is
// corrected, never edited, so every sentence of the refusals is a case here: each refusal is its own case with its own message and leaves the checkout, the
// content folder and the remote as they were; a failure at any step (verify, the validator on the copy, the validator on the tree, a staged stranger, the
// push) leaves `content/` byte-identical with nothing committed and nothing waiting to be pushed; a signal undoes a push half done; and what a push writes is
// what a dry run writes, the stamp aside.
//
// Each case runs in the shared harness (tests/helpers/harness.ts: a bare remote standing in for GitHub and a clone as the main checkout), seeded by
// tests/helpers/catchup-world.ts with the stored world as `content/`, the sample catch-up files in `seed/catchup/` and `docs/reports/catchup/decided.md`,
// all committed: a checkout as it stands on Kobol after the catch-up's PR is merged. Every page the files cite is answered from `fixtures/feeds/` through
// `UT_FIXTURE_FEEDS`; nothing touches the network. The command's usage rules (exit 2) are also in tests/catchup.test.ts C61.
// New for this project; Cyber has no catch-up. The harness and its stand-in remote are Cyber's pattern (tests/publish.test.ts).
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { catchUpSet, FILE_BIO, LEARN_SLUG, type CatchUpSet } from "@/fixtures/src/catchup";
import { fetchFeed, type FetchOptions, type FetchResult } from "@/lib/feeds/http";
import { loadConfig } from "@/lib/config";
import { error } from "@/lib/rules/types";
import { validateAll, type AllOptions, type AllResult } from "@/lib/validate";
import { PUSH_HOURS, STOP_SIGNALS, dryRun, inPushHours, installStopGuards, main, onStop, runStopHooks, start, type CatchUpIo, type GuardedProcess } from "@/scripts/catchup";
import { DRY_RUN_TIME } from "@/scripts/lib/catchup";
import { NOT_ARM64, PublishError, catchUpRollback, publishCatchUp, publishUntil, type CatchUpPlan, type PublishDeps } from "@/scripts/publish";
import { liveChildCount, run } from "@/scripts/lib/run";
import { at } from "@/lib/dates";
import { catchUpHarness, CODE_COMMIT, PUSH_DAY, snapshotOf, type CatchUpHarnessOptions } from "./helpers/catchup-world";
import { REPO, inRoot, type Harness } from "./helpers/harness";
import { storedWorld } from "./helpers/stored-world";

vi.setConfig({ testTimeout: 120_000 });

const config = loadConfig(path.join(REPO, "config"));
const ISSUE = "2026-so-far";
const SUBJECT = `catch-up: ${ISSUE}`;
const ARGV = ["--in", "seed/catchup", "--verify", "--push"];
const BIO = "bio-2026-0004";
const PHYS = "phys-2026-0005";
/** The six files of the commit, in code-unit order: the issue, the two findings, the Learn piece, the glossary and the archive index. */
const FILES = [
  "archive-index.json", `findings/${BIO}.json`, `findings/${PHYS}.json`, "glossary.json", `issues/${ISSUE}.json`, `learn/${LEARN_SLUG}.json`,
].map((f) => `content/${f}`);

// ── The world ────────────────────────────────────────────────────────────────────────────────────

const harnesses: Harness[] = [];
const roots: string[] = [];
afterEach(() => {
  runStopHooks();
  for (const h of harnesses.splice(0)) h.dispose();
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});

function setup(o: CatchUpHarnessOptions = {}): Harness {
  const h = catchUpHarness(o);
  harnesses.push(h);
  return h;
}

interface Run {
  code: number;
  out: string[];
  err: string[];
  text: string;
  errText: string;
}

interface RunOptions {
  argv?: string[];
  io?: Partial<CatchUpIo>;
  /** Environment variables set for the call (the harness unsets `UT_CONTENT_DIR` before it). */
  env?: Record<string, string>;
  /** The root the command is given (default the harness's clone). */
  root?: string;
}

/** One `main()` over the harness's clone, as Kobol runs it in the main checkout: the exit code and what it printed. */
async function push(h: Harness, o: RunOptions = {}): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await inRoot(h, async () => {
    const saved = new Map(Object.keys(o.env ?? {}).map((k) => [k, process.env[k]] as const));
    Object.assign(process.env, o.env ?? {});
    try {
      return await main(o.argv ?? ARGV, {
        out: (x) => out.push(x), err: (x) => err.push(x), root: o.root ?? h.root, now: h.clock, arch: "arm64", repo: h.remote, sleep: h.deps.sleep, codeCommit: CODE_COMMIT, ...o.io,
      });
    } finally {
      for (const [k, v] of saved) {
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
const lockOf = (h: Harness): string => path.join(h.root, "logs", ".lock");
const copyOf = (h: Harness): string => path.join(h.root, "logs", "catchup-push");

/** Nothing was committed, nothing was pushed, `content/` is byte-identical with no folder made, the lock is free and the copy is gone. */
function expectUntouched(h: Harness, before: State): void {
  expect(stateOf(h)).toEqual(before);
  expect(h.remoteLog()).toEqual([]);
  expect(h.git("log", "--format=%s", "origin/main..HEAD")).toBe("");
  expect(fs.existsSync(lockOf(h))).toBe(false);
  expect(fs.existsSync(copyOf(h))).toBe(false);
}

/** A refusal: exit 1, the one line `REFUSED <reason>`, and nothing read or written (no `logs/`, no `cache/`). */
function expectRefused(r: Run, reason: string | RegExp): void {
  expect(r.code).toBe(1);
  expect(r.out).toHaveLength(1);
  expect(r.out[0]!.startsWith("REFUSED ")).toBe(true);
  if (typeof reason === "string") expect(r.out[0]).toBe(`REFUSED ${reason}`);
  else expect(r.out[0]!.slice("REFUSED ".length)).toMatch(reason);
}
const nothingRead = (h: Harness): void => {
  expect(fs.existsSync(path.join(h.root, "logs"))).toBe(false);
  expect(fs.existsSync(path.join(h.root, "cache"))).toBe(false);
};

/** A fetch that counts every URL it is asked for and answers from `fixtures/feeds/` (UT_FIXTURE_FEEDS). */
function counting() {
  const urls: string[] = [];
  const fn = (async (url: string, options?: FetchOptions): Promise<FetchResult> => {
    urls.push(url);
    return fetchFeed(url, options);
  }) as typeof fetchFeed;
  return { urls, fn };
}

/** A validator that runs the real one, tells `hook` which call it is (1 is the copy under `logs/catchup-push`, 2 the tree itself) and may then fail it. */
function validator(hook: (n: number, dir: string) => AllResult | void): { calls: string[]; deps: PublishDeps } {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      validateTree: (dir: string, opts: AllOptions) => {
        calls.push(dir);
        const real = validateAll(dir, opts);
        return hook(calls.length, dir) ?? real;
      },
    },
  };
}
const failing = (code = "XREF"): AllResult => {
  const e = error(code, "findings/x.json: id", `${code} forced by the test`);
  return { ok: false, errors: [e], warnings: [], issues: [e], files: [] };
};

const changedFiles = (before: State, after: State): string[] =>
  [...after.content].filter(([k, v]) => v !== null && before.content.get(k) !== v).map(([k]) => `content/${k}`).sort();

// ── The refusals, before any work ────────────────────────────────────────────────────────────────

describe("catchup --push: every refusal comes before any work and leaves everything as it was", () => {
  it("P1 UT_CONTENT_DIR set: the push reads and writes content/ only", async () => {
    const h = setup();
    const before = stateOf(h);
    const r = await push(h, { env: { UT_CONTENT_DIR: "fixtures/site-content" } });
    expectRefused(r, "UT_CONTENT_DIR is set (fixtures/site-content). --push reads and writes content/ only: unset it.");
    expectUntouched(h, before);
    nothingRead(h);
  });

  it("P2 not native arm64: the one line publish's own CLI gives", async () => {
    const h = setup();
    const before = stateOf(h);
    for (const arch of ["x64", "ia32", ""]) {
      const r = await push(h, { io: { arch } });
      expectRefused(r, NOT_ARM64);
    }
    expectUntouched(h, before);
    nothingRead(h);
  });

  it("P3 before 05:30, from 11:00 and in the night: the hours of the push, and the message says what time it is", async () => {
    for (const start of ["05:29", "04:30", "00:10", "11:00", "11:01", "23:30"]) {
      const h = setup({ start });
      const before = stateOf(h);
      const r = await push(h);
      expectRefused(r, new RegExp(`^It is ${start} Taipei\\. --push runs from 05:30 and before 11:00, after this morning's run and the siblings' and inside publish's own limit \\(SPEC §12\\.7\\)\\.$`));
      expectUntouched(h, before);
      nothingRead(h);
    }
  });

  it("P4 the hours are 05:30 up to, not including, 11:00", () => {
    expect(PUSH_HOURS).toEqual({ from: "05:30", until: "11:00" });
    for (const [t, ok] of [["05:29", false], ["05:30", true], ["08:00", true], ["10:59", true], ["11:00", false], ["23:59", false], ["00:00", false], ["04:30", false]] as const) {
      expect(inPushHours(t), t).toBe(ok);
    }
  });

  it("P5 content/issues/2026-so-far.json already exists: the catch-up publishes once, a mistake is put right by a correction", async () => {
    const h = setup({
      seed: (hh) => {
        fs.mkdirSync(path.join(hh.root, "content", "issues"), { recursive: true });
        fs.writeFileSync(path.join(hh.root, "content", "issues", `${ISSUE}.json`), "{}\n");
      },
    });
    const before = stateOf(h);
    const r = await push(h);
    expectRefused(r, `content/issues/${ISSUE}.json already exists: the catch-up publishes once. A mistake in it is put right by a correction (SPEC §4.10), never by writing it again.`);
    expectUntouched(h, before);
    nothingRead(h);
  });

  it("P5b the issue is in a local commit that GitHub lacks (a stop that could not be caught, between the commit and the push): the line says so and is no \"published once\"", async () => {
    const h = setup();
    const seed = h.git("rev-parse", "HEAD");
    expect((await push(h)).code).toBe(0);
    // Take the commit off GitHub again, as a process that died before its push finished leaves it: the checkout is one commit ahead of origin/main.
    h.git("-C", h.remote, "update-ref", "refs/heads/main", seed);
    h.git("update-ref", "refs/remotes/origin/main", seed);
    expect(h.git("log", "--format=%s", "origin/main..HEAD")).toBe(SUBJECT);
    const before = stateOf(h);
    const r = await push(h);
    expectRefused(r, /^content\/issues\/2026-so-far\.json is in a commit that GitHub lacks \(git log origin\/main\.\.HEAD\): an earlier push was stopped between its commit and its push, and nothing is written again\. The next morning's start pushes that commit; `git reset --hard origin\/main` drops it\.$/);
    expect(r.out[0]).not.toContain("publishes once");
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toEqual([]);
  });

  it("P6 in a worktree: the push runs in the main checkout", async () => {
    const h = setup();
    const wt = path.join(h.base, "worktree");
    h.git("worktree", "add", "-q", "--detach", wt);
    const r = await push(h, { root: wt });
    expectRefused(r, "--push runs in the main checkout, not a worktree.");
    expect(fs.existsSync(path.join(wt, "logs"))).toBe(false);
    expect(h.remoteLog()).toEqual([]);
  });

  it("P7 on another branch than main", async () => {
    const h = setup();
    h.git("checkout", "-q", "-b", "feature");
    const before = stateOf(h);
    const r = await push(h);
    expectRefused(r, "--push runs on main (this checkout is on feature).");
    expectUntouched(h, before);
    nothingRead(h);
  });

  it("P8 uncommitted changes: a changed file, a file git does not know, a staged change", async () => {
    const edits: [string, (h: Harness) => void][] = [
      ["a changed tracked file", (h) => fs.appendFileSync(path.join(h.root, "content", "glossary.json"), " ")],
      ["an untracked file", (h) => fs.writeFileSync(path.join(h.root, "notes.txt"), "x")],
      ["a staged change", (h) => { fs.writeFileSync(path.join(h.root, "seed", "catchup", "extra.json"), "{}\n"); h.git("add", "seed/catchup/extra.json"); }],
      ["a deleted file", (h) => fs.rmSync(path.join(h.root, "seed", "catchup", "issue.json"))],
    ];
    for (const [label, edit] of edits) {
      const h = setup();
      edit(h);
      const before = stateOf(h);
      const r = await push(h);
      expectRefused(r, "--push needs a clean checkout: commit or stash the changes first.");
      expect(stateOf(h), label).toEqual(before);
      expect(h.remoteLog(), label).toEqual([]);
      nothingRead(h);
    }
  });

  it("P9 where git cannot be read: the push needs the main checkout", async () => {
    const h = setup();
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), "ut-nogit-"));
    roots.push(bare);
    const r = await push(h, { root: bare });
    expectRefused(r, /^--push needs the main checkout, and git could not be read here: /);
    expect(fs.readdirSync(bare)).toEqual([]);
  });

  it("P10 the run lock is held by another run: nothing is read or written, and the other run's lock stays", async () => {
    const h = setup();
    fs.mkdirSync(path.join(h.root, "logs"), { recursive: true });
    const held = JSON.stringify({ pid: 1, started: new Date(h.clock()).toISOString() });
    fs.writeFileSync(lockOf(h), held);
    const before = stateOf(h);
    const r = await push(h);
    expectRefused(r, /^The run lock logs\/\.lock is held \(pid 1 since \d{4}-\d{2}-\d{2}T[\d:.]+Z\); nothing was read or written\.$/);
    expect(fs.readFileSync(lockOf(h), "utf8")).toBe(held);
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toEqual([]);
    expect(fs.existsSync(path.join(h.root, "cache"))).toBe(false);
    expect(fs.existsSync(copyOf(h))).toBe(false);
  });

  it("P11 the refusal under --json is one object with the reason, and a refusal is no usage error", async () => {
    const h = setup({ start: "11:30" });
    const r = await push(h, { argv: [...ARGV, "--json"] });
    expect(r.code).toBe(1);
    expect(JSON.parse(r.text)).toEqual({ ok: false, refused: expect.stringMatching(/^It is 11:30 Taipei\. --push runs from 05:30 and before 11:00/) });
  });

  it("P13 --in other than the checkout's own seed/catchup is refused before anything is read: a copy outside the checkout, an ignored folder, a sibling, a parent, a folder inside it", async () => {
    const h = setup();
    // The reviewed files with one edit that no one reviewed, outside the checkout and, listed in .git/info/exclude, inside it where `git status` cannot see it.
    const outside = path.join(h.base, "seed-copy");
    fs.cpSync(path.join(h.root, "seed", "catchup"), outside, { recursive: true });
    const file = path.join(outside, "issue.json");
    const issue = JSON.parse(fs.readFileSync(file, "utf8"));
    issue.week = `${issue.week} UNREVIEWED-EDIT`;
    fs.writeFileSync(file, `${JSON.stringify(issue, null, 2)}\n`);
    fs.cpSync(outside, path.join(h.root, "local-seed"), { recursive: true });
    fs.appendFileSync(path.join(h.root, ".git", "info", "exclude"), "local-seed/\n");
    const before = stateOf(h);
    expect(before.status).toBe("");
    for (const inDir of [outside, "local-seed", path.join(h.root, "local-seed"), "seed", "seed/catchup/findings", "seed/catch", "seed/catchup/../.."]) {
      const r = await push(h, { argv: ["--in", inDir, "--verify", "--push"] });
      expectRefused(r, `--push reads only seed/catchup of the main checkout, the folder the merged PR holds (--in is ${JSON.stringify(inDir)}).`);
    }
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toEqual([]);
    nothingRead(h);
    // --verify and --dry-run keep taking any folder (KC3 runs them in the worktree): the same copy is read, and the edit is the reader's to see.
    const dry = await push(h, { argv: ["--in", outside, "--verify", "--dry-run"] });
    expect(dry.code).toBe(0);
    expect(h.remoteLog()).toEqual([]);
  });

  it("P15 a file of seed/catchup/ that git ignores is refused: a clean git status does not show it, and no PR held it", async () => {
    const h = setup();
    fs.appendFileSync(path.join(h.root, ".git", "info", "exclude"), "seed/catchup/findings/2026-05-05-01.json\n");
    const extra = JSON.parse(fs.readFileSync(path.join(h.root, "seed", "catchup", "findings", `${FILE_BIO}.json`), "utf8"));
    fs.writeFileSync(path.join(h.root, "seed", "catchup", "findings", "2026-05-05-01.json"), `${JSON.stringify(extra, null, 2)}\n`);
    const before = stateOf(h);
    expect(before.status).toBe("");
    const r = await push(h);
    expectRefused(r, '--push reads only what git tracks in seed/catchup, and git ignores "seed/catchup/findings/2026-05-05-01.json": no PR held it.');
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toEqual([]);
    nothingRead(h);
    // The control: with the file gone the same checkout pushes.
    fs.rmSync(path.join(h.root, "seed", "catchup", "findings", "2026-05-05-01.json"));
    expect((await push(h)).code).toBe(0);
  });

  it("P14 the checkout's seed/catchup in any spelling is the folder: a trailing slash, ./, an absolute path, a path that comes back to it", async () => {
    for (const spelling of ["seed/catchup/", "./seed/catchup", "seed/../seed/catchup", "ABS"]) {
      const h = setup();
      const inDir = spelling === "ABS" ? path.join(h.root, "seed", "catchup") : spelling;
      const r = await push(h, { argv: ["--in", inDir, "--verify", "--push"] });
      expect(r.code, spelling).toBe(0);
      expect(h.remoteLog().map((c) => c.subject), spelling).toEqual([SUBJECT]);
    }
  });

  it("P12 the order of the refusals: the environment, the folder, the architecture, the hour, the stored issue, the checkout, the lock", async () => {
    // Everything is wrong at once; each fix shows the next refusal.
    const h = setup({ start: "12:00" });
    const issueFile = path.join(h.root, "content", "issues", `${ISSUE}.json`);
    fs.mkdirSync(path.dirname(issueFile), { recursive: true });
    fs.writeFileSync(issueFile, "{}\n");
    h.git("checkout", "-q", "-b", "feature");
    fs.writeFileSync(path.join(h.root, "notes.txt"), "x");
    fs.mkdirSync(path.join(h.root, "logs"), { recursive: true });
    fs.writeFileSync(lockOf(h), JSON.stringify({ pid: 1, started: new Date(h.clock()).toISOString() }));
    const first = async (o: RunOptions = {}): Promise<string> => (await push(h, o)).out[0]!.split(/[.:(]/)[0]!;
    const reasons: string[] = [];
    reasons.push(await first({ env: { UT_CONTENT_DIR: "x" }, argv: ["--in", "elsewhere", "--verify", "--push"], io: { arch: "x64" } }));
    reasons.push(await first({ argv: ["--in", "elsewhere", "--verify", "--push"], io: { arch: "x64" } }));
    reasons.push(await first({ io: { arch: "x64" } }));
    reasons.push(await first());
    h.clock.set(at(PUSH_DAY, "10:00"));
    reasons.push(await first());
    fs.rmSync(issueFile);
    fs.rmdirSync(path.dirname(issueFile));
    reasons.push(await first());
    h.git("checkout", "-q", "main");
    reasons.push(await first());
    fs.rmSync(path.join(h.root, "notes.txt"));
    reasons.push(await first());
    expect(reasons).toEqual([
      "REFUSED UT_CONTENT_DIR is set ", "REFUSED --push reads only seed/catchup of the main checkout, the folder the merged PR holds ", "REFUSED Not native arm64",
      "REFUSED It is 12", "REFUSED content/issues/2026-so-far", "REFUSED --push runs on main ",
      "REFUSED --push needs a clean checkout", "REFUSED The run lock logs/",
    ]);
  });
});

// ── The usage rules, with the real checkout ──────────────────────────────────────────────────────

describe("catchup --push: usage errors (exit 2) read nothing", () => {
  it("U1 --push needs --verify, cannot be used with --dry-run, and takes no --date", async () => {
    const h = setup();
    const before = stateOf(h);
    const cases: [string[], RegExp][] = [
      [["--in", "seed/catchup", "--push"], /^--push needs --verify/],
      [["--in", "seed/catchup", "--verify", "--dry-run", "--push"], /^--push and --dry-run cannot be used together/],
      [["--in", "seed/catchup", "--verify", "--push", "--date", "2026-12-10"], /^--push takes no --date/],
    ];
    for (const [argv, message] of cases) {
      const r = await push(h, { argv });
      expect(r.code, argv.join(" ")).toBe(2);
      expect(r.errText, argv.join(" ")).toMatch(message);
      expect(r.errText).toContain("Usage: npm run catchup");
      expect(r.out).toEqual([]);
    }
    expect(stateOf(h)).toEqual(before);
    nothingRead(h);
  });
});

// ── A push ───────────────────────────────────────────────────────────────────────────────────────

describe("catchup --push: the commit", () => {
  it("S1 pushes one commit, `catch-up: 2026-so-far`, holding exactly the six files and nothing else", async () => {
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
    // Only those files of content/ differ from before; the glossary and the archive index are changed, the other four are new, and no stored record moved.
    const after = stateOf(h);
    expect(changedFiles(before, after)).toEqual(FILES);
    for (const [rel, text] of before.content) {
      if (text !== null && !FILES.includes(`content/${rel}`)) expect(after.content.get(rel), rel).toBe(text);
    }
    // What is on GitHub is what is in the checkout, byte for byte.
    for (const f of FILES) expect(h.remoteFile(f), f).toBe(fs.readFileSync(path.join(h.root, f), "utf8"));
    expect(fs.existsSync(lockOf(h))).toBe(false);
    expect(fs.existsSync(copyOf(h))).toBe(false);
  });

  it("S2 prints the trend note and the newest Pace sentence before it writes anything, then the subject, the counts, the issue and its date and the files", async () => {
    const h = setup();
    // What the checkout holds at the moment each line is printed: the trend lines come with no file written and no commit made.
    const lines: { line: string; issue: boolean; head: string }[] = [];
    const head = h.git("rev-parse", "HEAD");
    const r = await push(h, {
      io: { out: (line: string) => void lines.push({ line, issue: fs.existsSync(path.join(h.root, "content", "issues", `${ISSUE}.json`)), head: h.git("rev-parse", "HEAD") }) },
    });
    expect(r.code).toBe(0);
    const sha = h.remoteLog()[0]!.sha;
    const out = lines.map((l) => l.line);
    expect(out[0]).toMatch(/^Trend note \(metrics\/\d{4}-\d{2}-\d{2}\.json\): The Pace line shows how often papers in leading journals name AI methods\./);
    expect(out[1]).toMatch(/^The newest metrics file says: .+ AI methods\.$/);
    expect(lines.slice(0, 2).map((l) => [l.issue, l.head])).toEqual([[false, head], [false, head]]);
    expect(out[2]).toBe(`Pushed "${SUBJECT}" (${sha.slice(0, 7)}) to main for ${PUSH_DAY}: 2 findings, 1 Learn piece, 1 new term, the special issue (133 words).`);
    expect(out[3]).toBe(`The special issue ${ISSUE} is dated ${PUSH_DAY}. The commit holds 6 files:`);
    expect(out.slice(4, 10)).toEqual(FILES.map((f) => `  ${f}`));
    expect(out).toHaveLength(10);
  });

  it("S3 --json prints one object: the subject, the commit, the issue, the records, the files and the trend, and the log goes to standard error", async () => {
    const h = setup();
    const r = await push(h, { argv: [...ARGV, "--json"] });
    expect(r.code).toBe(0);
    expect(r.out).toHaveLength(1);
    const j = JSON.parse(r.out[0]!);
    expect(Object.keys(j)).toEqual(["ok", "pushed", "date", "subject", "sha", "issue", "findings", "learn", "terms", "files", "trend"]);
    expect(j).toMatchObject({ ok: true, pushed: true, date: PUSH_DAY, subject: SUBJECT, issue: ISSUE, findings: [BIO, PHYS], learn: [LEARN_SLUG], terms: ["antimicrobial-resistance"], files: FILES });
    expect(j.sha).toBe(h.remoteLog()[0]!.sha);
    expect(j.trend).toEqual({ note: expect.stringContaining("The Pace line"), metrics_file: expect.stringMatching(/^metrics\//), pace_sentence: expect.stringContaining("AI methods") });
    expect(r.errText).toBe("");
  });

  it("S4 takes the stamp of its own start: the issue's time, the run id, the checkout's HEAD", async () => {
    const h = setup();
    const head = h.git("rev-parse", "HEAD");
    const r = await push(h, { io: { now: () => at(PUSH_DAY, "10:00") } });
    expect(r.code).toBe(0);
    const issue = JSON.parse(fs.readFileSync(path.join(h.root, "content", "issues", `${ISSUE}.json`), "utf8"));
    expect(issue.date).toBe(PUSH_DAY);
    expect(issue.published_at).toBe(`${PUSH_DAY}T10:00:00+08:00`);
    expect(issue.provenance.run_id).toBe("20261210-100000");
    expect(issue.provenance.code_commit).toBe(head);
    const finding = JSON.parse(fs.readFileSync(path.join(h.root, "content", "findings", `${BIO}.json`), "utf8"));
    expect(finding.rung_history[0].recorded).toBe(PUSH_DAY);
    expect(finding.updated).toBe(PUSH_DAY);
  });

  it("S5 takes the lock before any work and holds it to the end", async () => {
    const h = setup();
    const seen: { n: number; holder: { pid: number } | null }[] = [];
    const v = validator((n) => {
      seen.push({ n, holder: fs.existsSync(lockOf(h)) ? JSON.parse(fs.readFileSync(lockOf(h), "utf8")) : null });
    });
    const r = await push(h, { io: { publishDeps: v.deps } });
    expect(r.code).toBe(0);
    expect(seen.map((s) => s.holder?.pid)).toEqual([process.pid, process.pid]);
    expect(fs.existsSync(lockOf(h))).toBe(false);
  });

  it("S6 validates twice before the commit: a copy under logs/catchup-push with { issue } first, then the tree, and the copy is gone after", async () => {
    const h = setup();
    const opts: AllOptions[] = [];
    const v = validator(() => undefined);
    const spy = v.deps.validateTree!;
    const deps: PublishDeps = { validateTree: (dir, o) => { opts.push(o); return spy(dir, o); } };
    const r = await push(h, { io: { publishDeps: deps } });
    expect(r.code).toBe(0);
    expect(v.calls).toEqual([path.join(h.root, "logs", "catchup-push", "content"), path.join(h.root, "content")]);
    for (const o of opts) expect(o.publishing).toEqual({ issue: ISSUE });
    expect(fs.existsSync(copyOf(h))).toBe(false);
  });

  it("S7 runs the whole verify on the tree as it stands: a stored finding with the same title fails DUPLICATE and nothing is written", async () => {
    const stored = storedWorld();
    stored.findings.find((f) => f.id === "bio-2026-0001")!.title = { en: "SAMPLE: A model proposes an antibiotic that works in mice", zh: null };
    const h = setup({ stored });
    const before = stateOf(h);
    const r = await push(h);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/DUPLICATE/);
    expect(r.text).toMatch(/\n\d+ errors?: nothing was written and nothing was pushed\.$/);
    expectUntouched(h, before);
  });

  it("S8 reads the pages from cache/snapshots/ when a snapshot is there: a push after a --verify fetches nothing", async () => {
    const h = setup();
    const first = counting();
    const v = await push(h, { argv: ["--in", "seed/catchup", "--verify"], io: { fetch: first.fn } });
    expect(v.code).toBe(0);
    expect(first.urls.length).toBeGreaterThan(0);
    const second = counting();
    const r = await push(h, { io: { fetch: second.fn } });
    expect(r.errText).toBe("");
    expect(r.code).toBe(0);
    expect(second.urls).toEqual([]);
    expect(h.remoteLog().map((c) => c.subject)).toEqual([SUBJECT]);
  });

  it("S8b a push with no snapshot reads the pages itself: the control of the case above", async () => {
    const h = setup();
    const c = counting();
    const r = await push(h, { io: { fetch: c.fn } });
    expect(r.code).toBe(0);
    expect(c.urls.length).toBeGreaterThan(0);
  });

  it("S9 a second push after a success is refused: the issue now exists, and nothing more is committed", async () => {
    const h = setup();
    expect((await push(h)).code).toBe(0);
    const before = stateOf(h);
    const r = await push(h);
    expectRefused(r, /^content\/issues\/2026-so-far\.json already exists: the catch-up publishes once\./);
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toHaveLength(1);
  });

  it("S10 the boundaries of the hours push: 05:30, and 10:59 with the pages already read (a minute is too little to read them)", async () => {
    for (const start of ["05:30", "10:59"]) {
      const h = setup({ start });
      // The pages of KC3: read now, so that the push has only its own work left.
      expect((await push(h, { argv: ["--in", "seed/catchup", "--verify"] })).code, start).toBe(0);
      const r = await push(h);
      expect(r.code, start).toBe(0);
      expect(h.remoteLog().map((c) => c.subject), start).toEqual([SUBJECT]);
    }
  });

  it("S11 a dry run and a push write the same bodies for the same files, the stamp aside", async () => {
    const h = setup();
    const frozen = (): number => at(PUSH_DAY, "10:00");
    const head = h.git("rev-parse", "HEAD");
    const dry = await push(h, { argv: ["--in", "seed/catchup", "--verify", "--dry-run"], io: { now: frozen, codeCommit: head } });
    expect(dry.code).toBe(0);
    const tree = path.join(h.root, "logs", "dry-run", "catchup");
    const dryText = new Map(FILES.map((f) => [f, fs.readFileSync(path.join(tree, f.slice("content/".length)), "utf8")] as const));
    const live = await push(h, { io: { now: frozen } });
    expect(live.code).toBe(0);
    const stamp = (text: string): string => text.replaceAll(`${PUSH_DAY}T${DRY_RUN_TIME}+08:00`, `${PUSH_DAY}T10:00:00+08:00`).replaceAll(`20261210-${DRY_RUN_TIME.replaceAll(":", "")}`, "20261210-100000");
    for (const f of FILES) {
      const pushed = fs.readFileSync(path.join(h.root, f), "utf8");
      expect(stamp(dryText.get(f)!), f).toBe(pushed);
    }
    // The stamp is the only difference: the unstamped dry-run text of the issue differs from the pushed one.
    expect(dryText.get(`content/issues/${ISSUE}.json`)).not.toBe(fs.readFileSync(path.join(h.root, `content/issues/${ISSUE}.json`), "utf8"));
  });
});

describe("catchup --dry-run: the same target as the push", () => {
  it("D1 judges the tree with { issue }: a set of records whose issue file is missing is the XREF at (publishing), which no date target would name", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ut-dry-"));
    roots.push(root);
    const content = path.join(root, "content");
    fs.mkdirSync(content, { recursive: true });
    const records = { files: new Map([["archive-index.json", "{}\n"]]), issue: { id: ISSUE } };
    const result = dryRun(root, { contentDir: content, config, records } as never);
    expect(result.issues.filter((i) => i.path === "(publishing)").map((i) => [i.code, i.message])).toEqual([[
      "XREF", `publishing names the issue ${ISSUE}, but issues/${ISSUE}.json is not in the folder, so no record is being published and each is judged as one published before.`,
    ]]);
  });

  it("D2 passes the base set on the tree it writes, as the push judges it", async () => {
    const h = setup();
    const r = await push(h, { argv: ["--in", "seed/catchup", "--verify", "--dry-run"] });
    expect(r.code).toBe(0);
    expect(r.text).toContain(`The commit "${SUBJECT}" would hold 6 files under content/:`);
    expect(r.text).toContain("validateAll() found no error on it.");
    expect(h.remoteLog()).toEqual([]);
    expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe("0");
  });

  it("D3 prints the trend note and the newest metrics file's Pace sentence after the tree, the words Claude checks before the push, and --json carries them too", async () => {
    const h = setup();
    const r = await push(h, { argv: ["--in", "seed/catchup", "--verify", "--dry-run"] });
    expect(r.code).toBe(0);
    const at = r.out.findIndex((l) => l.startsWith("Wrote the tree to "));
    expect(at).toBeGreaterThan(0);
    expect(r.out[at + 1]).toMatch(/^Trend note \(metrics\/\d{4}-\d{2}-\d{2}\.json\): The Pace line shows how often papers in leading journals name AI methods\./);
    expect(r.out[at + 2]).toMatch(/^The newest metrics file says: .+ AI methods\.$/);
    expect(r.out).toHaveLength(at + 3);
    const j = JSON.parse((await push(h, { argv: ["--in", "seed/catchup", "--verify", "--dry-run", "--json"] })).out[0]!);
    expect(j.trend).toEqual({ note: expect.stringContaining("The Pace line"), metrics_file: expect.stringMatching(/^metrics\//), pace_sentence: expect.stringContaining("AI methods") });
    // A run that failed has no tree and so no trend.
    const bad: CatchUpSet = catchUpSet();
    bad.findings[FILE_BIO]!.ai.evidence[0].quote = "A sentence that is on no page of the paper";
    const f = setup({ set: bad });
    const failed = JSON.parse((await push(f, { argv: ["--in", "seed/catchup", "--verify", "--dry-run", "--json"] })).out[0]!);
    expect(failed.trend).toBeNull();
  });
});

// ── A failure leaves nothing ─────────────────────────────────────────────────────────────────────

describe("catchup --push: a failure at any step leaves content/ byte-identical, nothing committed and nothing waiting to be pushed", () => {
  it("F1 --verify finds an error: the issues are printed, and nothing is written or pushed", async () => {
    const set: CatchUpSet = catchUpSet();
    set.findings[FILE_BIO]!.ai.evidence[0].quote = "A sentence that is on no page of the paper";
    const h = setup({ set });
    const before = stateOf(h);
    const r = await push(h);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/QUOTE_VERBATIM/);
    expect(r.out.at(-1)).toBe("1 error: nothing was written and nothing was pushed.");
    expectUntouched(h, before);
    // --json: the errors and warnings of the check, no commit.
    const j = await push(h, { argv: [...ARGV, "--json"] });
    expect(j.code).toBe(1);
    const parsed = JSON.parse(j.out[0]!);
    expect(parsed).toMatchObject({ ok: false, pushed: false });
    expect(parsed.errors.map((e: { code: string }) => e.code)).toEqual(["QUOTE_VERBATIM"]);
    expect(parsed).not.toHaveProperty("failed");
    expectUntouched(h, before);
  });

  it("F2 the validator fails on the copy: content/ was never touched, no folder was made, and the copy is removed", async () => {
    const h = setup();
    const before = stateOf(h);
    const v = validator((n) => (n === 1 ? failing() : undefined));
    const r = await push(h, { io: { publishDeps: v.deps } });
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe("Nothing was pushed: validation (XREF). content/ is as it was.");
    expect(r.text).toContain("Validation: XREF at findings/x.json: id");
    expect(v.calls).toEqual([path.join(h.root, "logs", "catchup-push", "content")]);
    expectUntouched(h, before);
    expect(before.content.has("issues")).toBe(false);
    expect(stateOf(h).content.has("issues")).toBe(false);
    expect(stateOf(h).content.has("learn")).toBe(false);
  });

  it("F3 the validator fails on the tree itself: the files written are put back, and the folders they made are removed", async () => {
    const h = setup();
    const before = stateOf(h);
    let during: Map<string, string | null> | null = null;
    const v = validator((n) => {
      if (n !== 2) return undefined;
      during = snapshotOf(path.join(h.root, "content"));
      return failing("DUAL_USE");
    });
    const r = await push(h, { io: { publishDeps: v.deps } });
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe("Nothing was pushed: validation (DUAL_USE). content/ is as it was.");
    // The validator saw the files written; afterwards they are gone.
    expect(during!.has(`issues/${ISSUE}.json`)).toBe(true);
    expect(during!.has(`findings/${BIO}.json`)).toBe(true);
    expectUntouched(h, before);
  });

  it("F4 a real validator error on the tree (a stored catch-up finding no issue lists) stops it before content/ is touched", async () => {
    const stored = storedWorld();
    const extra = structuredClone(stored.findings.find((f) => f.id === "bio-2026-0001")!);
    Object.assign(extra, { id: "bio-2026-0002", catch_up: true, first_brief: null, briefs: [], first_published: "2026-02-03" });
    stored.findings.push(extra);
    const h = setup({ stored });
    const before = stateOf(h);
    const v = validator(() => undefined);
    const r = await push(h, { io: { publishDeps: v.deps } });
    expect(r.code).toBe(1);
    expect(r.text).toContain("Validation: XREF at findings/bio-2026-0002.json: catch_up");
    expect(r.out.at(-1)).toBe("Nothing was pushed: validation (XREF). content/ is as it was.");
    // It was the copy that failed: the tree itself was never validated, because it was never written.
    expect(v.calls).toEqual([path.join(h.root, "logs", "catchup-push", "content")]);
    expectUntouched(h, before);
  });

  it("F5 a file staged in the meantime that is no file of the commit: the commit is refused and nothing is committed", async () => {
    const h = setup();
    const before = stateOf(h);
    const v = validator((n) => {
      if (n !== 2) return undefined;
      fs.writeFileSync(path.join(h.root, "stray.txt"), "x");
      h.git("add", "stray.txt");
      return undefined;
    });
    const r = await push(h, { io: { publishDeps: v.deps } });
    expect(r.code).toBe(1);
    expect(r.text).toContain("stray.txt is staged but is no file of this commit.");
    expect(r.out.at(-1)).toBe("Nothing was pushed: push. content/ is as it was.");
    expect(h.remoteLog()).toEqual([]);
    expect(h.git("rev-parse", "HEAD")).toBe(before.head);
    expect(stateOf(h).content).toEqual(before.content);
    // The stranger is unstaged again and left where it was; it is nobody's but its owner's.
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("?? stray.txt");
    expect(fs.existsSync(lockOf(h))).toBe(false);
  });

  it("F6 the push is rejected on every try: three waits of 2, 4 and 8 s, then the commit is dropped and nothing waits locally", async () => {
    const h = setup();
    const before = stateOf(h);
    h.pushes("reject");
    const r = await push(h);
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe("Nothing was pushed: push. content/ is as it was.");
    expect(r.text).toMatch(/is not on GitHub: reset away\./);
    expect(h.waits()).toEqual([2000, 4000, 8000]);
    expectUntouched(h, before);
    // A later `pushPending()` finds nothing to carry.
    expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe("0");
    // And a rerun on the same checkout goes through once GitHub takes pushes again.
    h.pushes("accept");
    const again = await push(h);
    expect(again.code).toBe(0);
    expect(h.remoteLog().map((c) => c.subject)).toEqual([SUBJECT]);
  });

  it("F7 the push is rejected once and taken on the retry: one wait, one commit", async () => {
    const h = setup();
    h.pushes("reject");
    const waits: number[] = [];
    const sleep = async (ms: number): Promise<void> => {
      waits.push(ms);
      h.pushes("accept");
    };
    const r = await push(h, { io: { sleep } });
    expect(r.code).toBe(0);
    expect(waits).toEqual([2000]);
    expect(h.remoteLog().map((c) => c.subject)).toEqual([SUBJECT]);
    expect(h.git("rev-parse", "HEAD")).toBe(h.remoteLog()[0]!.sha);
  });

  it("F8 origin moved a file of this commit while it ran: the commit is not rebased over it, and it is dropped", async () => {
    const h = setup();
    const before = stateOf(h);
    let moved = "";
    const v = validator((n) => {
      if (n === 2) moved = h.commitOnRemote({ "content/glossary.json": '{"moved":true}\n' }, "glossary: moved on GitHub");
      return undefined;
    });
    const r = await push(h, { io: { publishDeps: v.deps } });
    expect(r.code).toBe(1);
    expect(r.text).toContain("origin's main changed content/glossary.json, which this commit also writes.");
    expect(r.out.at(-1)).toBe("Nothing was pushed: push. content/ is as it was.");
    // origin has its own commit and nothing of ours; the checkout is where it was.
    expect(h.git("-C", h.remote, "rev-parse", "main")).toBe(moved);
    expect(h.git("rev-parse", "HEAD")).toBe(before.head);
    expect(stateOf(h).content).toEqual(before.content);
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(h.git("log", "--format=%s", "-n", "1", moved)).toBe("glossary: moved on GitHub");
    expect(h.remoteLog().map((c) => c.subject)).toEqual(["glossary: moved on GitHub"]);
    expect(fs.existsSync(lockOf(h))).toBe(false);
  });

  it("F9 origin has the issue already (someone else pushed it): the sync brings it in, the push is refused, and nothing of the files is written", async () => {
    const h = setup();
    const issue = h.commitOnRemote({ [`content/issues/${ISSUE}.json`]: "{}\n" }, SUBJECT);
    const r = await push(h);
    expect(r.code).toBe(1);
    expect(r.text).toContain(`content/issues/${ISSUE}.json already exists: a published record is never written again.`);
    expect(r.out.at(-1)).toBe("Nothing was pushed: already published. content/ is as it was.");
    expect(h.remoteLog().map((c) => c.subject)).toEqual([SUBJECT]);
    expect(h.git("-C", h.remote, "rev-parse", "main")).toBe(issue);
    expect(h.git("log", "--format=%s", "origin/main..HEAD")).toBe("");
    expect(fs.existsSync(path.join(h.root, "content", "findings", `${BIO}.json`))).toBe(false);
    expect(fs.existsSync(path.join(h.root, "content", "learn"))).toBe(false);
    expect(fs.existsSync(lockOf(h))).toBe(false);
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
  });

  it("F10 a wrong repository: origin is not the project's, nothing is read from or written to it", async () => {
    const h = setup();
    const before = stateOf(h);
    const r = await push(h, { io: { repo: "https://github.com/someone/else.git" } });
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe("Nothing was pushed: wrong repository. content/ is as it was.");
    expectUntouched(h, before);
  });

  it("F11 the clock passes 11:00 while the pages are read: too late, and nothing is written", async () => {
    const h = setup({ start: "10:50" });
    const before = stateOf(h);
    // The command's own hour check passes at the start; the first page read takes the clock past the limit.
    const fetch = (async (url: string, options?: FetchOptions): Promise<FetchResult> => {
      h.clock.set(at(PUSH_DAY, "11:00") + 1000);
      return fetchFeed(url, options);
    }) as typeof fetchFeed;
    const r = await push(h, { io: { fetch } });
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe("Nothing was pushed: too late. content/ is as it was.");
    expectUntouched(h, before);
  });

  it("F12 an unreadable input folder (a checkout with no seed/catchup) is an input error (exit 2), and nothing is written", async () => {
    const h = setup({ seed: (hh) => fs.rmSync(path.join(hh.root, "seed", "catchup"), { recursive: true, force: true }) });
    const before = stateOf(h);
    const r = await push(h);
    expect(r.code).toBe(2);
    expect(r.errText).toMatch(/^Cannot read the catch-up folder .*seed\/catchup\.$/);
    expect(r.out).toEqual([]);
    expectUntouched(h, before);
  });
});

// ── It pushes its own commit alone ───────────────────────────────────────────────────────────────

describe("catchup --push: a commit that GitHub lacks is not the push's to carry", () => {
  /** A refusal that leaves the local commit where it is: the push does not drop what is not its own. */
  function expectWaiting(h: Harness, r: Run, before: State, count = 1): void {
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe("Nothing was pushed: pending commits. content/ is as it was.");
    expect(r.text).toContain(`main holds ${count} commit${count === 1 ? "" : "s"} that GitHub lacks (git log origin/main..HEAD: `);
    expect(r.text).toContain("The catch-up pushes its own commit alone: the morning's start pushes or drops those first.");
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toEqual([]);
    expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe(String(count));
    expect(fs.existsSync(lockOf(h))).toBe(false);
    expect(fs.existsSync(copyOf(h))).toBe(false);
  }

  it("L1 a full edition commit left by a morning that was killed between its commit and its push: refused, and the commit is still there", async () => {
    const h = setup();
    h.git("commit", "--allow-empty", "-q", "-m", "edition: 2026-12-10 (full)");
    const before = stateOf(h);
    const c = counting();
    const r = await push(h, { io: { fetch: c.fn } });
    expectWaiting(h, r, before);
    expect(r.text).toContain("edition: 2026-12-10 (full)");
    // Refused before the pages are read and before a file is written.
    expect(c.urls).toEqual([]);
    expect(fs.existsSync(path.join(h.root, "content", "issues"))).toBe(false);
  });

  it("L2 a status commit and a data-only commit that GitHub lacks are refused too, the push counting them", async () => {
    const h = setup();
    fs.mkdirSync(path.join(h.root, "content", "status"), { recursive: true });
    fs.writeFileSync(path.join(h.root, "content", "status", `${PUSH_DAY}.json`), "{}\n");
    h.git("add", "content/status");
    h.git("commit", "-q", "-m", `status: ${PUSH_DAY} \u00b7 run 20261210-031500 started`);
    h.git("commit", "--allow-empty", "-q", "-m", `data-only: ${PUSH_DAY}`);
    const before = stateOf(h);
    const r = await push(h);
    expectWaiting(h, r, before, 2);
    expect(r.text).toContain(`data-only: ${PUSH_DAY}`);
  });

  it("L3 it counts what is left after the sync: a commit that origin already holds is no commit that GitHub lacks", async () => {
    const h = setup();
    // The checkout is behind origin, not ahead of it: nothing to carry, the push goes through on top of origin's newer main.
    h.commitOnRemote({ "content/README.md": "A note.\n" }, "docs: a note on GitHub");
    const r = await push(h);
    expect(r.errText).toBe("");
    expect(r.code).toBe(0);
    expect(h.remoteLog().map((c) => c.subject)).toEqual(["docs: a note on GitHub", SUBJECT]);
  });

  it("L4 publishCatchUp() refuses it before prepare runs, with the code pending commits", async () => {
    const h = setup();
    h.git("commit", "--allow-empty", "-q", "-m", "edition: 2026-12-10 (full)");
    let ran = false;
    const lines: string[] = [];
    const err = await inRoot(h, () => publishCatchUp({
      root: h.root, date: PUSH_DAY, deadline: publishUntil(config, PUSH_DAY), now: h.clock, config, repo: h.remote, sleep: h.deps.sleep, log: (l) => void lines.push(l),
      prepare: async () => { ran = true; throw new Error("not reached"); },
    })).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(PublishError);
    expect((err as PublishError).code).toBe("pending commits");
    expect(ran).toBe(false);
  });
});

// ── The pages are read only while there is time ──────────────────────────────────────────────────

describe("catchup --push: the pages are read only while the 11:00 limit leaves a minute", () => {
  it("R1 at 10:59 with no snapshot no page is read: SEED_SOURCES names them, nothing is written, and it does not wait to be told it is too late", async () => {
    const h = setup({ start: "10:59" });
    const before = stateOf(h);
    const c = counting();
    const r = await push(h, { io: { fetch: c.fn } });
    expect(c.urls).toEqual([]);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/SEED_SOURCES/);
    expect(r.out.at(-1)).toMatch(/^\d+ errors?: nothing was written and nothing was pushed\.$/);
    expectUntouched(h, before);
  });

  it("R2 at 10:58 there is a minute and the pages are read: the boundary of the margin", async () => {
    const h = setup({ start: "10:58" });
    const c = counting();
    const r = await push(h, { io: { fetch: c.fn } });
    expect(r.code).toBe(0);
    expect(c.urls.length).toBeGreaterThan(0);
  });

  it("R3 a push at 10:59 whose pages were read earlier (KC3's snapshots) has nothing to read and goes through", async () => {
    const h = setup({ start: "10:59" });
    expect((await push(h, { argv: ["--in", "seed/catchup", "--verify"] })).code).toBe(0);
    const c = counting();
    const r = await push(h, { io: { fetch: c.fn } });
    expect(r.code).toBe(0);
    expect(c.urls).toEqual([]);
  });
});

// ── What the push says when it cannot sync ──────────────────────────────────────────────────────

describe("catchup --push: its closing line", () => {
  it("J1 a sync refusal is one sentence, with a full stop where the reason ends and none doubled before \"content/ is as it was\"", async () => {
    const h = setup();
    fs.mkdirSync(path.join(h.root, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(h.root, "scripts", "x.ts"), "export {};\n");
    h.git("add", "scripts/x.ts");
    h.git("commit", "-q", "-m", "a code commit on main");
    const before = stateOf(h);
    const r = await push(h);
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe("Nothing was pushed: main could not be synced with GitHub. main has 1 local commit(s) touching scripts/x.ts, outside the content layout. content/ is as it was.");
    expect(r.out.at(-1)).not.toContain("..");
    expect(stateOf(h)).toEqual(before);
    expect(fs.existsSync(lockOf(h))).toBe(false);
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

describe("catchup --push: a stopping signal", () => {
  it("G1 installStopGuards() takes SIGHUP, SIGINT and SIGTERM, exits with 128 plus the number, and takes them off again", () => {
    expect(STOP_SIGNALS).toEqual({ SIGHUP: 1, SIGINT: 2, SIGTERM: 15 });
    const f = fakeProcess();
    const undo = installStopGuards(f.proc);
    expect([...f.handlers.keys()].sort()).toEqual(["SIGHUP", "SIGINT", "SIGTERM"]);
    for (const name of ["SIGHUP", "SIGINT", "SIGTERM"]) f.handlers.get(name)!();
    expect(f.exits).toEqual([129, 130, 143]);
    undo();
    expect(f.handlers.size).toBe(0);
  });

  it("G2 runs the clean-ups newest first, each once, and one that throws does not stop the others", () => {
    const order: string[] = [];
    const f = fakeProcess();
    const undo = installStopGuards(f.proc);
    // The registry of this module is the default of the command.
    const offA = onStop(() => order.push("a"));
    onStop(() => {
      order.push("b");
      throw new Error("a clean-up that fails");
    });
    onStop(() => order.push("c"));
    offA();
    onStop(() => order.push("d"));
    f.handlers.get("SIGTERM")!();
    f.handlers.get("SIGTERM")!();
    expect(order).toEqual(["d", "c", "b"]);
    expect(f.exits).toEqual([143, 143]);
    undo();
  });

  for (const [name, code] of [["SIGHUP", 129], ["SIGINT", 130], ["SIGTERM", 143]] as const) {
    it(`G3 ${name} while the push is being retried: the commit is gone, content/ is as it was, the lock is free, and the exit is ${code}`, async () => {
      const h = setup();
      const before = stateOf(h);
      const f = fakeProcess();
      const undo = installStopGuards(f.proc);
      h.pushes("reject");
      let caught: { state: State; lock: boolean; copy: boolean; exits: number[]; commitsAhead: string } | null = null;
      const sleep = async (): Promise<void> => {
        if (caught === null) {
          // The commit is made and the push is failing: the worst moment.
          expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe("1");
          f.handlers.get(name)!();
          caught = { state: stateOf(h), lock: fs.existsSync(lockOf(h)), copy: fs.existsSync(copyOf(h)), exits: [...f.exits], commitsAhead: h.git("rev-list", "--count", "origin/main..HEAD") };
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
      expect(caught!.commitsAhead).toBe("0");
      expect(caught!.state).toEqual(before);
    });
  }

  it("G4 SIGINT after the files are written and before the commit: the files are put back and the folders removed", async () => {
    const h = setup();
    const before = stateOf(h);
    const f = fakeProcess();
    const undo = installStopGuards(f.proc);
    let at: { state: State; lock: boolean; exits: number[] } | null = null;
    const v = validator((n) => {
      if (n !== 2) return undefined;
      expect(snapshotOf(path.join(h.root, "content")).has(`issues/${ISSUE}.json`)).toBe(true);
      f.handlers.get("SIGINT")!();
      at = { state: stateOf(h), lock: fs.existsSync(lockOf(h)), exits: [...f.exits] };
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

  it("G5 SIGTERM while the pages are read: the lock is free", async () => {
    const h = setup();
    const f = fakeProcess();
    const undo = installStopGuards(f.proc);
    let at: { lock: boolean; held: boolean; exits: number[] } | null = null;
    const fetch = (async (): Promise<FetchResult> => {
      if (at === null) {
        const held = fs.existsSync(lockOf(h));
        f.handlers.get("SIGTERM")!();
        at = { held, lock: fs.existsSync(lockOf(h)), exits: [...f.exits] };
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

  it("G6 a finished push leaves nothing registered: a later signal has nothing to run", async () => {
    const h = setup();
    expect((await push(h)).code).toBe(0);
    const f = fakeProcess();
    const undo = installStopGuards(f.proc);
    const before = stateOf(h);
    f.handlers.get("SIGTERM")!();
    expect(stateOf(h)).toEqual(before);
    expect(f.exits).toEqual([143]);
    undo();
  });

  it("G7 a stop while the push is rebasing: the rebase is undone, main is on its branch at the commit the push began from, and the files are as they were", () => {
    const h = setup();
    const content = path.join(h.root, "content");
    const original = fs.readFileSync(path.join(content, "glossary.json"), "utf8");
    const start = h.git("rev-parse", "HEAD");
    const rollback = catchUpRollback(h.root, content, ["glossary.json"], start);
    // The commit is made on a file that GitHub moves too, and the rebase stops on the clash (what a signal at the wrong moment leaves).
    fs.writeFileSync(path.join(content, "glossary.json"), '{"mine":true}\n');
    h.git("commit", "-qam", SUBJECT);
    h.commitOnRemote({ "content/glossary.json": '{"theirs":true}\n' }, "glossary: moved on GitHub");
    h.git("fetch", "-q", "origin", "main");
    expect(() => h.git("rebase", "origin/main")).toThrow();
    expect(fs.existsSync(path.join(h.root, ".git", "rebase-merge"))).toBe(true);
    rollback();
    expect(fs.existsSync(path.join(h.root, ".git", "rebase-merge"))).toBe(false);
    expect(fs.existsSync(path.join(h.root, ".git", "rebase-apply"))).toBe(false);
    expect(h.git("rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    expect(h.git("rev-parse", "HEAD")).toBe(start);
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(fs.readFileSync(path.join(content, "glossary.json"), "utf8")).toBe(original);
  });

  it("G8 a stop after the files are staged and before the commit: nothing stays staged, the files are put back and the folders it made are removed", () => {
    const h = setup();
    const content = path.join(h.root, "content");
    const original = fs.readFileSync(path.join(content, "archive-index.json"), "utf8");
    const start = h.git("rev-parse", "HEAD");
    const rollback = catchUpRollback(h.root, content, ["archive-index.json", `issues/${ISSUE}.json`], start);
    fs.writeFileSync(path.join(content, "archive-index.json"), `${original.trimEnd()}\n\n`);
    fs.mkdirSync(path.join(content, "issues"), { recursive: true });
    fs.writeFileSync(path.join(content, "issues", `${ISSUE}.json`), "{}\n");
    h.git("add", "--", "content/archive-index.json", `content/issues/${ISSUE}.json`);
    expect(h.git("diff", "--cached", "--name-only")).not.toBe("");
    rollback();
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(h.git("diff", "--cached", "--name-only")).toBe("");
    expect(h.git("rev-parse", "HEAD")).toBe(start);
    expect(fs.readFileSync(path.join(content, "archive-index.json"), "utf8")).toBe(original);
    expect(fs.existsSync(path.join(content, "issues"))).toBe(false);
  });

  it("G9 a stop kills the children the command started before it runs a clean-up: a git push still running cannot hold the roll-back up or finish after it", async () => {
    const f = fakeProcess();
    const undo = installStopGuards(f.proc);
    const seen: number[] = [];
    const off = onStop(() => void seen.push(liveChildCount()));
    const child = run("sleep", ["30"], { timeoutMs: 60_000 });
    expect(liveChildCount()).toBe(1);
    f.handlers.get("SIGTERM")!();
    expect(seen).toEqual([0]);
    expect(f.exits).toEqual([143]);
    expect((await child).signal).toBe("SIGKILL");
    off();
    undo();
  });

  it("G10 the script's start() takes the three stop signals and watches both output streams before it runs the command, and returns the command's exit code", async () => {
    const f = fakeProcess();
    const stdout = new EventEmitter();
    const stderr = Object.assign(new EventEmitter(), { write: () => true });
    const proc = Object.assign(f.proc, { stdout, stderr, exitCode: undefined as number | undefined });
    const errs: string[] = [];
    const code = await start(proc as never, ["--bogus"], { out: () => {}, err: (x) => void errs.push(x) });
    expect(code).toBe(2);
    expect(errs.join("\n")).toContain("Usage: npm run catchup");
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

  it("G11 the script's own tail starts the command through start(), the one that takes the stop signals, and through nothing else", () => {
    const source = fs.readFileSync(path.join(REPO, "scripts", "catchup.ts"), "utf8");
    // The tail runs only when the file is the script that was started; a test cannot start it, so its one line is read.
    expect(source.trimEnd().split("\n").at(-1)).toBe("if (startedAsScript()) void start().then(exitWith);");
    expect(source).not.toMatch(/^\s*(void )?main\(\)\.then\(/m);
  });
});

// ── publishCatchUp() ─────────────────────────────────────────────────────────────────────────────

describe("publishCatchUp(): what it takes and what it refuses", () => {
  const files = (over: Record<string, string> = {}): CatchUpPlan => ({
    issueId: ISSUE,
    files: new Map([["archive-index.json", "{}\n"], [`issues/${ISSUE}.json`, "{}\n"], ...Object.entries(over)]),
  });

  async function call(h: Harness, prepare: Parameters<typeof publishCatchUp>[0]["prepare"], over: Partial<Parameters<typeof publishCatchUp>[0]> = {}, deps: PublishDeps = {}) {
    const lines: string[] = [];
    const result = await inRoot(h, () => publishCatchUp({
      root: h.root, date: PUSH_DAY, deadline: publishUntil(config, PUSH_DAY), now: h.clock, config, repo: h.remote, sleep: h.deps.sleep, log: (l) => void lines.push(l), prepare, ...over,
    }, deps)).then((v) => ({ ok: true as const, v, lines }), (e: unknown) => ({ ok: false as const, e, lines }));
    return result;
  }

  const failure = (r: Awaited<ReturnType<typeof call>>): Error & { code?: string } => {
    if (r.ok) throw new Error("expected publishCatchUp() to fail");
    return r.e as Error & { code?: string };
  };

  it("C1 a file that is no file of the catch-up's commit is refused before anything is written: a status, a brief, a metrics file, another issue, the state, a correction", async () => {
    for (const bad of ["status/2026-12-10.json", "briefs/2026-12-10.json", "metrics/2026-12-10.json", "issues/2026-other.json", "corrections.json", "reports.json", "state/pace-weekly.json"]) {
      const h = setup();
      const before = stateOf(h);
      const r = await call(h, async () => files({ [bad]: "{}\n" }));
      expect(failure(r).message, bad).toBe(`publishCatchUp: content/${bad} is no file of the catch-up's commit.`);
      expect(stateOf(h), bad).toEqual(before);
      expect(h.remoteLog(), bad).toEqual([]);
    }
  });

  it("C2 a path outside the content layout is refused", async () => {
    const h = setup();
    const before = stateOf(h);
    const r = await call(h, async () => files({ "../seed/catchup/issue.json": "{}\n" }));
    expect(failure(r).message).toBe("publishCatchUp: content/../seed/catchup/issue.json is outside the content layout");
    expect(stateOf(h)).toEqual(before);
  });

  it("C3 the issue and the archive index must be among the files", async () => {
    for (const [skip, need] of [["archive-index.json", "archive-index.json"], [`issues/${ISSUE}.json`, `issues/${ISSUE}.json`]] as const) {
      const h = setup();
      const before = stateOf(h);
      const plan = files();
      (plan.files as Map<string, string>).delete(skip);
      const r = await call(h, async () => plan);
      expect(failure(r).message, skip).toBe(`publishCatchUp: the catch-up's files hold no ${need}.`);
      expect(stateOf(h), skip).toEqual(before);
    }
  });

  it("C4 a record a stored file already holds is never written again: PublishError already published, and it says which file", async () => {
    for (const rel of ["findings/bio-2026-0001.json"]) {
      const h = setup();
      const before = stateOf(h);
      const r = await call(h, async () => files({ [rel]: "{}\n" }));
      expect(failure(r)).toBeInstanceOf(PublishError);
      expect(failure(r).code).toBe("already published");
      expect(r.lines).toContain(`content/${rel} already exists: a published record is never written again.`);
      expect(stateOf(h)).toEqual(before);
    }
  });

  it("C5 an id that is no special issue's id cannot make a subject: refused, with nothing written", async () => {
    const h = setup();
    const before = stateOf(h);
    const r = await call(h, async () => ({ ...files(), issueId: "2026-11-19" }));
    expect(failure(r).message).toMatch(/not a special issue id/);
    expect(stateOf(h)).toEqual(before);
  });

  it("C6 what prepare throws comes out as it is, with nothing written", async () => {
    const h = setup();
    const before = stateOf(h);
    const r = await call(h, async () => { throw new Error("the files did not pass --verify"); });
    expect(failure(r).message).toBe("the files did not pass --verify");
    expect(stateOf(h)).toEqual(before);
  });

  it("C7 the 11:00 limit is checked when the call opens, before prepare runs, and again after it", async () => {
    const early = setup({ start: "11:00" });
    let ran = false;
    const r1 = await call(early, async () => { ran = true; return files(); });
    expect(failure(r1)).toMatchObject({ code: "too late" });
    expect(ran).toBe(false);
    const h = setup({ start: "10:30" });
    const before = stateOf(h);
    const r2 = await call(h, async () => { h.clock.jump(31 * 60_000); return files(); });
    expect(failure(r2)).toMatchObject({ code: "too late" });
    expect(stateOf(h)).toEqual(before);
  });

  it("C8 a checkout whose origin is not the project's is a wrong repository, before anything is read", async () => {
    const h = setup();
    let ran = false;
    const r = await call(h, async () => { ran = true; return files(); }, { repo: "https://github.com/someone/else.git" });
    expect(failure(r)).toMatchObject({ code: "wrong repository" });
    expect(ran).toBe(false);
  });

  it("C9 syncs main first: prepare is given the tree as the sync left it, with origin's newer HEAD", async () => {
    const h = setup();
    const moved = h.commitOnRemote({ "content/status/2026-12-09.json": "{}\n" }, `status: 2026-12-09 \u00b7 run 20261209-031500 started`);
    let seen: { root: string; dir: string; head: string } | null = null;
    const r = await call(h, async (tree) => { seen = tree; throw new Error("stop here"); });
    expect(failure(r).message).toBe("stop here");
    expect(seen).toEqual({ root: h.root, dir: path.join(h.root, "content"), head: moved });
    expect(fs.existsSync(path.join(h.root, "content", "status", "2026-12-09.json"))).toBe(true);
  });

  it("C10 gives prepare the checkout's root, its content folder and its HEAD", async () => {
    const h = setup();
    const head = h.git("rev-parse", "HEAD");
    let seen: { root: string; dir: string; head: string } | null = null;
    await call(h, async (tree) => { seen = tree; throw new Error("stop here"); });
    expect(seen).toEqual({ root: h.root, dir: path.join(h.root, "content"), head });
  });
});
