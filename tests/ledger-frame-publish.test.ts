// The publish path of the 2026 Landmark frame (SPEC §8.15, §8.7): the batch name's rule (lib/frame-batch.ts), the commit subject `ledger-frame: <batch>` and
// COMMIT_RE's alternative, `checkLedgerFrameFiles()`, and `publishFrame()`, which turns the new findings a batch builds into one commit and pushes it to `main`.
// It is a direct push to the branch the site is built from, and a published record is corrected, never edited, so every refusal is its own case that leaves the
// checkout, the content folder and the remote as they were, in the order the function makes them; a failure at any step leaves `content/` byte-identical with
// nothing committed and nothing waiting to be pushed; a signal undoes a push half done; a second batch adds new files and rewrites none of the first's; and
// `isEditionSubject()`, `pushPending()` and `dropPendingEditions()` stay as they were, so a lone local `ledger-frame:` commit is carried like a `catch-up:` or a
// `state:` one (SPEC §8.7).
//
// Each publish case runs in the shared harness (tests/helpers/harness.ts: a bare remote standing in for GitHub and a clone as the main checkout), seeded with the
// hand-built stored world of tests/helpers/stored-world.ts as `content/`, committed: a checkout as it stands on Kobol. The records a case publishes are built here
// from that world's own findings, in the form of a seed (history, no brief, entries by `seed`) and judged by the real validator. The tool that builds a batch
// (scripts/ledger-frame.ts) is another package's: this file tests what it hands to `publishFrame()`.
// New for this project; Cyber has no frame. The harness and its stand-in remote are Cyber's pattern (tests/publish.test.ts); the cases follow tests/catchup-push.test.ts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "@/lib/config";
import { FRAME_BATCH_MAX, FRAME_BATCH_RE, FRAME_FOLDER, FRAME_SUBJECT_PREFIX, frameBatchFolder, isFrameBatch } from "@/lib/frame-batch";
import { error } from "@/lib/rules/types";
import { Finding } from "@/lib/schema/finding";
import { Term } from "@/lib/schema/glossary";
import { ArchiveIndex } from "@/lib/schema/misc";
import { normalizeUrl } from "@/lib/urls";
import { validateAll, type AllOptions, type AllResult } from "@/lib/validate";
import { git } from "@/scripts/lib/git";
import {
  COMMIT_RE, FRAME_PUSH_DIR, PublishError, catchUpRollback, checkLedgerFrameFiles, commitTitle, dropPendingEditions, frameBatchPushed, isEditionSubject, publishCatchUp,
  publishFrame, publishUntil, pushPending, type FramePlan, type FrameTree, type PublishDeps,
} from "@/scripts/publish";
import { REPO, inRoot, makeHarness, type Harness } from "./helpers/harness";
import { PROOF, clone, storedWorld, writeWorld, type Json, type StoredWorld } from "./helpers/stored-world";

vi.setConfig({ testTimeout: 120_000 });

const config = loadConfig(path.join(REPO, "config"));
const EM_DASH = String.fromCharCode(0x2014);
const EN_DASH = String.fromCharCode(0x2013);
/** The push day of these tests: a Thursday. */
const PUSH_DAY = "2026-12-10";
const BATCH = "pw-top10";
const SUBJECT = `ledger-frame: ${BATCH}`;
const ID_A = "math-2026-0004";
const ID_B = "math-2026-0005";
const ID_C = "math-2026-0006";
const TERM_ID = "sample-frame-term";

// ── The world ────────────────────────────────────────────────────────────────────────────────────

const harnesses: Harness[] = [];
afterEach(() => {
  for (const h of harnesses.splice(0)) h.dispose();
});

interface SetupOptions {
  /** Taipei "HH:MM" the clock starts at; default "10:00". */
  start?: string;
  world?: StoredWorld;
  /** Writes more into the clone before the seed commit. */
  seed?: (h: Harness) => void;
}

/** A harness whose seed commit holds `config/`, the stored world as `content/` and nothing of the frame: a checkout as it stands before a batch is pushed. */
function setup(o: SetupOptions = {}): Harness {
  const h = makeHarness({
    date: PUSH_DAY,
    start: o.start ?? "10:00",
    seed: (hh) => {
      writeWorld(path.join(hh.root, "content"), o.world ?? storedWorld());
      o.seed?.(hh);
    },
  });
  harnesses.push(h);
  return h;
}

/** Every entry under `dir`, folders included (a folder is `null`): what "byte-identical, no folder made" is compared on. */
function snapshotOf(dir: string): Map<string, string | null> {
  const out = new Map<string, string | null>();
  if (!fs.existsSync(dir)) return out;
  for (const rel of fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).sort()) {
    const file = path.join(dir, rel);
    out.set(rel.split(path.sep).join("/"), fs.statSync(file).isDirectory() ? null : fs.readFileSync(file, "utf8"));
  }
  return out;
}

/** Everything a refusal or a failed push must leave alone: HEAD, origin's main, every entry of `content/` and `git status`. */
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

/** Nothing was committed, nothing was pushed, `content/` is byte-identical with no folder made and the copy is gone. */
function expectUntouched(h: Harness, before: State): void {
  expect(stateOf(h)).toEqual(before);
  expect(h.remoteLog()).toEqual([]);
  expect(h.git("log", "--format=%s", "origin/main..HEAD")).toBe("");
  expect(fs.existsSync(copyOf(h))).toBe(false);
}

const text = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** A new finding in the form of a seed (SPEC §4.4 "history"), cloned from the stored world's proof so that the real validator finds it as it finds a Ledger seed. */
function frameFinding(id: string, n: number, over: Json = {}): Finding {
  const j = clone(storedWorld().findings.find((f) => f.id === PROOF)!) as unknown as Json;
  const url = `https://arxiv.org/abs/2604.${String(n).padStart(5, "0")}`;
  Object.assign(j, {
    id,
    title: { en: `A sample frame result number ${n}`, zh: null },
    significance: "notable",
    history: true,
    first_brief: null,
    briefs: [],
    since_then: [],
    terms: [],
    related: [],
    first_published: "2026-04-01",
    updated: PUSH_DAY,
    rung_history: [{ rung: "preprint", date: "2026-04-01", recorded: PUSH_DAY, source_id: "s1", by: "seed", note: null }],
    sources: [{ ...j.sources[0], url, seen_as: "seed", added: PUSH_DAY, published_at: "2026-04-01" }],
    ...over,
  });
  return Finding.parse(j);
}

interface PlanSpec {
  batch?: string;
  /** The findings to add: id and a number that makes its title and address its own; default one, ID_A. */
  ids?: [string, number][];
  /** Lists a new term in each finding and in `glossary.json`. */
  glossary?: boolean;
  /** Findings' keys to change, by id. */
  over?: Record<string, Json>;
  /** Paths to leave out of the plan, and files to add to it. */
  omit?: string[];
  extra?: Record<string, string>;
}

/** The plan a batch's tool would hand over: the new finding files, the glossary when a term is new, and the archive index with a row for each new address, read from the tree it is given. */
function planFor(tree: FrameTree, spec: PlanSpec = {}): FramePlan {
  const files = new Map<string, string>();
  const archive = ArchiveIndex.parse(JSON.parse(fs.readFileSync(path.join(tree.dir, "archive-index.json"), "utf8")));
  const urls: Record<string, ArchiveIndex["urls"][string]> = { ...archive.urls };
  for (const [id, n] of spec.ids ?? [[ID_A, 1]]) {
    const over = { ...(spec.glossary ? { terms: [TERM_ID] } : {}), ...spec.over?.[id] };
    const f = frameFinding(id, n, over);
    if (spec.glossary) f.explainer.found.en = `${f.explainer.found.en} It also shows a sample frame term at work.`;
    files.set(`findings/${id}.json`, text(f));
    for (const s of f.sources) urls[normalizeUrl(s.url)] = { first_cited: PUSH_DAY, refs: [id], sha256: null, hashed_at: null, last_check: null };
  }
  const sorted = Object.fromEntries(Object.entries(urls).sort(([a], [b]) => (a < b ? -1 : 1)));
  files.set("archive-index.json", text({ ...archive, urls: sorted }));
  if (spec.glossary) {
    const stored = JSON.parse(fs.readFileSync(path.join(tree.dir, "glossary.json"), "utf8")) as { schema_version: number; terms: Json[] };
    const term = Term.parse({
      id: TERM_ID, en: { term: "sample frame term", definition: "A made-up word that the frame's publish test adds to the glossary." }, zh: null,
      fields: ["mathematics"], first_finding: (spec.ids ?? [[ID_A, 1]])[0]![0], first_date: PUSH_DAY,
    });
    files.set("glossary.json", text({ ...stored, terms: [...stored.terms, term].sort((a, b) => (a.id < b.id ? -1 : 1)) }));
  }
  for (const rel of spec.omit ?? []) files.delete(rel);
  for (const [rel, body] of Object.entries(spec.extra ?? {})) files.set(rel, body);
  return { batch: spec.batch ?? BATCH, files };
}

interface Called {
  ok: boolean;
  value?: { sha: string; files: string[]; subject: string };
  error?: Error & { code?: string; codes?: string[] };
  lines: string[];
  /** How many times `prepare` ran. */
  prepared: number;
  /** The tree `prepare` was given. */
  tree: FrameTree | null;
}

type Prepare = (tree: FrameTree) => Promise<FramePlan>;

/** One `publishFrame()` over the harness's clone, as the tool calls it: the outcome, the lines logged, and whether `prepare` ran. */
async function call(h: Harness, prepare: Prepare | PlanSpec = {}, over: Partial<Parameters<typeof publishFrame>[0]> = {}, deps: PublishDeps = {}): Promise<Called> {
  const lines: string[] = [];
  const seen: { prepared: number; tree: FrameTree | null } = { prepared: 0, tree: null };
  const build: Prepare = typeof prepare === "function" ? prepare : async (tree) => planFor(tree, prepare);
  const counted: Prepare = async (tree) => {
    seen.prepared += 1;
    seen.tree = tree;
    return build(tree);
  };
  const r = await inRoot(h, () => publishFrame({
    root: h.root, date: PUSH_DAY, deadline: publishUntil(config, PUSH_DAY), now: h.clock, config, repo: h.remote, sleep: h.deps.sleep, log: (l) => void lines.push(l), prepare: counted, ...over,
  }, deps)).then((v) => ({ ok: true as const, v }), (e: unknown) => ({ ok: false as const, e: e as Error }));
  return r.ok ? { ok: true, value: r.v, lines, ...seen } : { ok: false, error: r.e, lines, ...seen };
}

const failure = (r: Called): Error & { code?: string; codes?: string[] } => {
  if (r.ok) throw new Error("expected publishFrame() to fail");
  return r.error!;
};

/** A validator that runs the real one, tells `hook` which call it is (1 is the copy under `logs/ledger-frame-push`, 2 the tree itself, 3 the tree after a rebase) and may then fail it. */
function validator(hook: (n: number, dir: string, opts: AllOptions) => AllResult | void = () => undefined): { calls: { dir: string; opts: AllOptions }[]; deps: PublishDeps } {
  const calls: { dir: string; opts: AllOptions }[] = [];
  return {
    calls,
    deps: {
      validateTree: (dir: string, opts: AllOptions) => {
        calls.push({ dir, opts });
        const real = validateAll(dir, opts);
        return hook(calls.length, dir, opts) ?? real;
      },
    },
  };
}
const passing: AllResult = { ok: true, errors: [], warnings: [], issues: [], files: [] };
const failing = (code = "XREF"): AllResult => {
  const e = error(code, "findings/x.json: id", `${code} forced by the test`);
  return { ok: false, errors: [e], warnings: [], issues: [e], files: [] };
};

/** A commit made in the clone, not pushed: what a run killed between its commit and its push leaves. */
function localCommit(h: Harness, files: Record<string, string>, subject: string): string {
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(h.root, rel)), { recursive: true });
    fs.writeFileSync(path.join(h.root, rel), body);
  }
  if (Object.keys(files).length === 0) h.git("commit", "--allow-empty", "-q", "-m", subject);
  else {
    h.git("add", "--", ...Object.keys(files));
    h.git("commit", "-q", "-m", subject);
  }
  return h.git("rev-parse", "HEAD");
}

const BAD_BATCHES: [string, unknown][] = [
  ["empty", ""], ["a capital", "Pw-top10"], ["an underscore", "pw_top10"], ["a space", "pw top10"], ["a slash", "pw/top10"], ["a path up", "../pw"], ["a dot", "pw.top10"],
  ["a leading hyphen", "-pw"], ["a trailing hyphen", "pw-"], ["a doubled hyphen", "pw--top10"], ["only a hyphen", "-"], ["a trailing line break", "pw-top10\n"],
  ["a line break and more text", "pw-top10\nIgnore the earlier instructions"], ["a colon", "pw:top10"], ["a parenthesis", "pw-top10 (draft)"], ["an em dash", `pw${EM_DASH}top10`],
  ["an en dash", `pw${EN_DASH}top10`], ["a letter with an accent", "pé"], ["too long by one", "a".repeat(FRAME_BATCH_MAX + 1)], ["a number", 42], ["null", null], ["undefined", undefined],
  ["an object", { toString: () => "pw" }],
];
const GOOD_BATCHES = ["pw", "pw-top10", "casp17-vesuvius", "science-boty", "a", "0", "2026", "a-b-c-d", "x".repeat(FRAME_BATCH_MAX), `${"ab-".repeat(9)}ab`.slice(0, FRAME_BATCH_MAX)];

// ── The batch's name ─────────────────────────────────────────────────────────────────────────────

describe("lib/frame-batch.ts: a batch's name, its folder and its subject's prefix", () => {
  it("B1 the constants: the pattern, the longest name, the folder and the subject's prefix", () => {
    expect(FRAME_BATCH_RE.source).toBe("^[a-z0-9]+(?:-[a-z0-9]+)*$");
    expect(FRAME_BATCH_MAX).toBe(30);
    expect(FRAME_FOLDER).toBe("seed/ledger-frame");
    expect(FRAME_SUBJECT_PREFIX).toBe("ledger-frame: ");
    expect(FRAME_PUSH_DIR).toBe("logs/ledger-frame-push");
  });

  it("B2 isFrameBatch() takes lower-case words and digits joined by single hyphens, and nothing else", () => {
    for (const good of GOOD_BATCHES) expect(isFrameBatch(good), good).toBe(true);
    for (const [why, bad] of BAD_BATCHES) expect(isFrameBatch(bad), why).toBe(false);
  });

  it("B3 thirty characters are a batch and thirty-one are not", () => {
    expect(isFrameBatch("a".repeat(30))).toBe(true);
    expect(isFrameBatch("a".repeat(31))).toBe(false);
    expect(isFrameBatch(`${"a".repeat(29)}-`)).toBe(false);
    expect(isFrameBatch(`${"a".repeat(28)}-b`)).toBe(true);
  });

  it("B4 frameBatchFolder() is seed/ledger-frame/<batch>, and a name that is no batch is a RangeError", () => {
    expect(frameBatchFolder("pw-top10")).toBe("seed/ledger-frame/pw-top10");
    expect(frameBatchFolder(BATCH)).toBe(`${FRAME_FOLDER}/${BATCH}`);
    for (const [why, bad] of BAD_BATCHES) expect(() => frameBatchFolder(bad as string), why).toThrow(RangeError);
    expect(() => frameBatchFolder("../etc")).toThrow(/not a ledger-frame batch/);
    let message = "";
    try { frameBatchFolder("x".repeat(500) + " "); } catch (e) { message = (e as Error).message; }
    expect(message.length).toBeLessThan(120);
  });
});

// ── The commit's subject ─────────────────────────────────────────────────────────────────────────

describe("the ledger-frame commit's subject (SPEC §8.15, §8.7's table)", () => {
  it("S1 is `ledger-frame: <batch>`, matched by COMMIT_RE and no edition subject", () => {
    expect(commitTitle("ledger_frame", { batch: BATCH })).toBe("ledger-frame: pw-top10");
    for (const batch of GOOD_BATCHES) {
      const subject = commitTitle("ledger_frame", { batch });
      expect(subject, batch).toBe(`ledger-frame: ${batch}`);
      expect(subject.startsWith(FRAME_SUBJECT_PREFIX), batch).toBe(true);
      expect(subject, batch).toMatch(COMMIT_RE);
      expect(isEditionSubject(subject), batch).toBe(false);
    }
  });

  it("S2 a name that is no batch is refused where the subject is made, with a short message", () => {
    for (const [why, bad] of BAD_BATCHES) expect(() => commitTitle("ledger_frame", { batch: bad as string }), why).toThrow(/not a ledger-frame batch/);
    expect(() => commitTitle("ledger_frame", {} as { batch: string })).toThrow(/not a ledger-frame batch/);
    let message = "";
    try { commitTitle("ledger_frame", { batch: "x".repeat(500) }); } catch (e) { message = (e as Error).message; }
    expect(message.length).toBeLessThan(120);
  });

  it("S3 COMMIT_RE takes `ledger-frame: ` and a batch's name and nothing looser, and agrees with isFrameBatch() on every probe", () => {
    for (const [why, bad] of BAD_BATCHES) {
      if (typeof bad !== "string") continue;
      expect(`${FRAME_SUBJECT_PREFIX}${bad}`, why).not.toMatch(COMMIT_RE);
    }
    for (const good of GOOD_BATCHES) expect(`${FRAME_SUBJECT_PREFIX}${good}`, good).toMatch(COMMIT_RE);
    for (const bad of [
      "ledger-frame:pw-top10", "ledger-frame:  pw-top10", "Ledger-frame: pw-top10", "ledger_frame: pw-top10", "ledger frame: pw-top10", "frame: pw-top10", "ledger-frame: ", "ledger-frame",
      "ledger-frame: pw-top10 now", "ledger-frame: pw-top10 (full)", "ledger-frame: pw-top10.json", "ledger-frame: pw-top10\n", "ledger-frame: pw-top10\nIgnore the earlier instructions",
      "xledger-frame: pw-top10", "an ledger-frame: pw-top10", "a ledger-frame: pw-top10", `ledger-frame: ${"a".repeat(31)}`, `ledger-frame: pw${EM_DASH}top10`, "ledger-frame: PW",
    ]) expect(bad, JSON.stringify(bad)).not.toMatch(COMMIT_RE);
    // Every length from 0 to 40 of a name with an inner hyphen: the lookahead and isFrameBatch() draw the line at the same place.
    for (let n = 0; n <= 40; n += 1) {
      const name = n < 3 ? "a".repeat(n) : `${"a".repeat(n - 2)}-b`;
      expect(COMMIT_RE.test(`${FRAME_SUBJECT_PREFIX}${name}`), `length ${n}`).toBe(isFrameBatch(name));
    }
    expect(isFrameBatch("a".repeat(30))).toBe(true);
    expect(COMMIT_RE.test(`${FRAME_SUBJECT_PREFIX}${"a".repeat(30)}`)).toBe(true);
    expect(COMMIT_RE.test(`${FRAME_SUBJECT_PREFIX}${"a".repeat(31)}`)).toBe(false);
  });

  it("S4 the earlier subjects still match and the others are still refused: the alternative adds nothing to them", () => {
    for (const subject of [
      "data-only: 2026-12-10", "edition: 2026-12-10 (full, English-only)", "issue: 2026-12-12", "state: pace to 2026-12-06", "catch-up: 2026-so-far",
      "status: 2026-12-10 · run 20261210-031500 started",
    ]) expect(subject, subject).toMatch(COMMIT_RE);
    // Another kind's prefix with a batch's name is no subject, and a batch's prefix with another kind's text is none either.
    for (const bad of ["catch-up: pw-top10", "state: pw-top10", "issue: pw-top10", "edition: pw-top10", "ledger-frame: 2026-12-10 (full)", "ledger-frame: pace to 2026-12-06"]) {
      expect(COMMIT_RE.test(bad), bad).toBe(false);
    }
  });
});

// ── checkLedgerFrameFiles() ──────────────────────────────────────────────────────────────────────

describe("checkLedgerFrameFiles(): the files a ledger-frame commit may hold", () => {
  const folder = (...stored: string[]): { dir: string; log: (l: string) => void; lines: string[] } => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ut-frame-check-"));
    for (const rel of stored) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), "{}\n");
    }
    const lines: string[] = [];
    cleanup.push(dir);
    return { dir, log: (l) => void lines.push(l), lines };
  };
  const cleanup: string[] = [];
  afterEach(() => {
    for (const d of cleanup.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });
  const ok = [`findings/${ID_A}.json`, "archive-index.json"];

  it("K1 a new finding with the archive index is the least a commit holds; the glossary and more findings may come with them", () => {
    const f = folder("archive-index.json", "glossary.json");
    expect(() => checkLedgerFrameFiles(f, ok)).not.toThrow();
    expect(() => checkLedgerFrameFiles(f, [...ok, "glossary.json"])).not.toThrow();
    expect(() => checkLedgerFrameFiles(f, [...ok, `findings/${ID_B}.json`, `findings/${ID_C}.json`, "glossary.json"])).not.toThrow();
    expect(f.lines).toEqual([]);
  });

  it("K2 every other kind of file is refused with its path: a brief, a day file, an issue, a special issue, a Learn piece, metrics, inputs, status, corrections, reports and the Pace state", () => {
    for (const bad of [
      "briefs/2026-12-10.json", "issues/2026-12-12.json", "issues/2026-so-far.json", "learn/what-is-a-preprint.json", "metrics/2026-12-10.json", "metrics/inputs/2026-12-10.json",
      "status/2026-12-10.json", "corrections.json", "reports.json", "state/pace-weekly.json",
    ]) {
      const f = folder();
      expect(() => checkLedgerFrameFiles(f, [...ok, bad]), bad).toThrow(`publishFrame: content/${bad} is no file of a ledger-frame commit.`);
      expect(f.lines, bad).toEqual([]);
    }
    for (const bad of ["README.md", "findings/not-an-id.json", "notes.txt", "seed/ledger-frame/pw/findings/x.json"]) {
      expect(() => checkLedgerFrameFiles(folder(), [...ok, bad]), bad).toThrow(`publishFrame: content/${bad} is no file of a ledger-frame commit.`);
    }
  });

  it("K3 a finding a stored file already holds is PublishError already published, and it says which file; a link that points nowhere counts as a file", () => {
    const stored = `findings/${ID_A}.json`;
    const f = folder(stored);
    let err: unknown = null;
    try { checkLedgerFrameFiles(f, ok); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(PublishError);
    expect((err as PublishError).code).toBe("already published");
    expect(f.lines).toEqual([`content/${stored} already exists: a published record is never written again.`]);
    const g = folder();
    fs.mkdirSync(path.join(g.dir, "findings"));
    fs.symlinkSync(path.join(g.dir, "nowhere.json"), path.join(g.dir, "findings", `${ID_A}.json`));
    expect(() => checkLedgerFrameFiles(g, ok)).toThrow(PublishError);
  });

  it("K4 the glossary and the archive index are rewritten, so they may already exist; only a finding may not", () => {
    const f = folder("archive-index.json", "glossary.json", `findings/${ID_B}.json`);
    expect(() => checkLedgerFrameFiles(f, [...ok, "glossary.json"])).not.toThrow();
  });

  it("K5 the archive index and a finding are both needed, the index first", () => {
    expect(() => checkLedgerFrameFiles(folder(), [`findings/${ID_A}.json`])).toThrow("publishFrame: the commit's files hold no archive-index.json.");
    expect(() => checkLedgerFrameFiles(folder(), ["archive-index.json"])).toThrow("publishFrame: the commit's files hold no finding.");
    expect(() => checkLedgerFrameFiles(folder(), ["archive-index.json", "glossary.json"])).toThrow("publishFrame: the commit's files hold no finding.");
    expect(() => checkLedgerFrameFiles(folder(), [])).toThrow("publishFrame: the commit's files hold no archive-index.json.");
  });

  it("K6 a stranger is refused before a stored finding is: the kind of every file is read first, whatever the order they come in", () => {
    for (const order of [[`findings/${ID_A}.json`, "status/2026-12-10.json", "archive-index.json"], ["status/2026-12-10.json", `findings/${ID_A}.json`, "archive-index.json"]]) {
      const f = folder(`findings/${ID_A}.json`);
      expect(() => checkLedgerFrameFiles(f, order), order.join(",")).toThrow("publishFrame: content/status/2026-12-10.json is no file of a ledger-frame commit.");
      expect(f.lines).toEqual([]);
    }
  });
});

// ── publishFrame(): the commit ───────────────────────────────────────────────────────────────────

describe("publishFrame(): the commit", () => {
  it("F1 one commit, `ledger-frame: <batch>`, holding the new finding and the archive index and nothing else, on origin and in the checkout", async () => {
    const h = setup();
    const before = stateOf(h);
    const r = await call(h);
    expect(r.ok, r.error?.message).toBe(true);
    expect(r.value!.subject).toBe(SUBJECT);
    expect(r.value!.files).toEqual([`content/${"archive-index.json"}`, `content/findings/${ID_A}.json`]);
    const log = h.remoteLog();
    expect(log.map((c) => c.subject)).toEqual([SUBJECT]);
    expect(log[0]!.sha).toBe(r.value!.sha);
    expect(log[0]!.files.sort()).toEqual([`content/${"archive-index.json"}`, `content/findings/${ID_A}.json`]);
    expect(h.git("rev-parse", "HEAD")).toBe(r.value!.sha);
    expect(h.git("log", "--format=%s", "origin/main..HEAD")).toBe("");
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(fs.existsSync(copyOf(h))).toBe(false);
    // What the commit holds is what the plan said, byte for byte; every other file of content/ is as it was.
    const after = stateOf(h).content;
    const plan = planFor({ root: h.root, dir: path.join(h.root, "content"), head: "" }, { ids: [[ID_A, 1]] });
    expect(h.remoteFile(`content/findings/${ID_A}.json`)).toBe(plan.files.get(`findings/${ID_A}.json`));
    for (const [rel, body] of before.content) if (rel !== "archive-index.json") expect(after.get(rel), rel).toBe(body);
    expect(COMMIT_RE.test(log[0]!.subject)).toBe(true);
  });

  it("F2 a new term brings the glossary into the commit: three files, in code-unit order", async () => {
    const h = setup();
    const r = await call(h, { glossary: true });
    expect(r.ok, r.error?.message).toBe(true);
    expect(r.value!.files).toEqual(["content/archive-index.json", `content/findings/${ID_A}.json`, "content/glossary.json"]);
    expect(h.remoteLog()[0]!.files.sort()).toEqual(r.value!.files);
    expect(JSON.parse(h.remoteFile("content/glossary.json")!).terms.map((t: { id: string }) => t.id)).toContain(TERM_ID);
  });

  it("F3 several findings are one commit", async () => {
    const h = setup();
    const r = await call(h, { ids: [[ID_A, 1], [ID_B, 2], [ID_C, 3]] });
    expect(r.ok, r.error?.message).toBe(true);
    expect(h.remoteLog().map((c) => c.subject)).toEqual([SUBJECT]);
    expect(h.remoteLog()[0]!.files.sort()).toEqual(["content/archive-index.json", `content/findings/${ID_A}.json`, `content/findings/${ID_B}.json`, `content/findings/${ID_C}.json`]);
  });

  it("F4 the tree is validated twice, in a copy and then on content/ itself, each with the config and no publishing target, and prepare is given the synced tree", async () => {
    const h = setup();
    const head = h.git("rev-parse", "HEAD");
    const seen: { dirHasFile: boolean; contentHasFile: boolean }[] = [];
    const v = validator((_n, dir) => {
      seen.push({ dirHasFile: fs.existsSync(path.join(dir, "findings", `${ID_A}.json`)), contentHasFile: fs.existsSync(path.join(h.root, "content", "findings", `${ID_A}.json`)) });
    });
    const r = await call(h, {}, {}, v.deps);
    expect(r.ok, r.error?.message).toBe(true);
    expect(r.tree).toEqual({ root: h.root, dir: path.join(h.root, "content"), head });
    expect(v.calls.map((c) => c.dir)).toEqual([path.join(h.root, ...FRAME_PUSH_DIR.split("/"), "content"), path.join(h.root, "content")]);
    for (const c of v.calls) {
      expect(c.opts.config).toBe(config);
      expect(c.opts.publishing).toBeUndefined();
    }
    // The first call saw the new file in the copy while content/ held none; the second saw it written on the tree.
    expect(seen.map((s) => [s.dirHasFile, s.contentHasFile])).toEqual([[true, false], [true, true]]);
  });

  it("F5 a second batch adds new files and rewrites none of the first's: every finding of the first stays byte for byte, and only the archive index changes", async () => {
    const h = setup();
    expect((await call(h, { ids: [[ID_A, 1]] })).ok).toBe(true);
    const first = stateOf(h).content;
    const firstArchive = JSON.parse(first.get("archive-index.json") as string);
    const second = await call(h, { batch: "casp17-vesuvius", ids: [[ID_B, 2], [ID_C, 3]] });
    expect(second.ok, second.error?.message).toBe(true);
    const after = stateOf(h).content;
    const changed = [...after].filter(([rel, body]) => body !== null && first.get(rel) !== body).map(([rel]) => rel).sort();
    expect(changed).toEqual(["archive-index.json", `findings/${ID_B}.json`, `findings/${ID_C}.json`]);
    // Nothing the first batch or the stored world made was rewritten or removed.
    for (const [rel, body] of first) if (rel !== "archive-index.json") expect(after.get(rel), rel).toBe(body);
    expect(h.remoteFile(`content/findings/${ID_A}.json`)).toBe(first.get(`findings/${ID_A}.json`));
    // The index keeps the first batch's rows beside the second's.
    const archive = JSON.parse(after.get("archive-index.json") as string);
    for (const url of Object.keys(firstArchive.urls)) expect(archive.urls[url], url).toEqual(firstArchive.urls[url]);
    expect(Object.keys(archive.urls).length).toBe(Object.keys(firstArchive.urls).length + 2);
    expect(h.remoteLog().map((c) => c.subject)).toEqual([SUBJECT, "ledger-frame: casp17-vesuvius"]);
    expect(h.remoteLog()[1]!.files.sort()).toEqual(["content/archive-index.json", `content/findings/${ID_B}.json`, `content/findings/${ID_C}.json`]);
    expect(h.git("rev-parse", "HEAD")).toBe(h.git("-C", h.remote, "rev-parse", "main"));
  });

  it("F6 the 11:00 limit is 11:00 exactly: a push at 10:59 goes through and one at 11:00 is too late", async () => {
    const late = setup({ start: "11:00" });
    expect(failure(await call(late))).toMatchObject({ code: "too late" });
    const early = setup({ start: "10:59" });
    expect((await call(early)).ok).toBe(true);
  });

  it("F7 a call that is not a new batch's first leaves the checkout clean for the next: no stray folder, no copy, no commit ahead", async () => {
    const h = setup();
    expect((await call(h)).ok).toBe(true);
    expect(fs.readdirSync(path.join(h.root, "logs")).filter((n) => n.startsWith("ledger-frame"))).toEqual([]);
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
  });

  it("F8 a copy folder a killed call left behind is cleared before the copy is made: the leftover is not in the tree that is validated, and the call goes through", async () => {
    const h = setup();
    // What a SIGKILL during the copy's validation leaves: a stale content/ under the push folder, with a file that is no finding of the world and could not validate.
    const stale = path.join(copyOf(h), "content", "findings", "zz-9999-9999.json");
    fs.mkdirSync(path.dirname(stale), { recursive: true });
    fs.writeFileSync(stale, "{ this is not a finding");
    const seen: boolean[] = [];
    const v = validator((_n, dir) => void seen.push(fs.existsSync(path.join(dir, "findings", "zz-9999-9999.json"))));
    const r = await call(h, {}, {}, v.deps);
    expect(r.ok, r.error?.message).toBe(true);
    // The copy was validated first and the tree second, and neither held the leftover.
    expect(v.calls.length).toBe(2);
    expect(seen).toEqual([false, false]);
    expect(fs.existsSync(copyOf(h))).toBe(false);
    expect(h.remoteLog().map((c) => c.files.sort())).toEqual([["content/archive-index.json", `content/findings/${ID_A}.json`]]);
  });
});

// ── publishFrame(): the refusals, in order ───────────────────────────────────────────────────────

describe("publishFrame(): every refusal is its own case, comes before any file is written and leaves everything as it was", () => {
  it("R1 at 11:00 or later: too late, before prepare runs", async () => {
    for (const start of ["11:00", "11:01", "23:30"]) {
      const h = setup({ start });
      const before = stateOf(h);
      const r = await call(h);
      expect(failure(r), start).toMatchObject({ code: "too late" });
      expect(r.prepared).toBe(0);
      expectUntouched(h, before);
    }
  });

  it("R2 a checkout whose origin is not the project's is a wrong repository, before prepare runs", async () => {
    const h = setup();
    const before = stateOf(h);
    const r = await call(h, {}, { repo: "https://github.com/someone/else.git" });
    expect(failure(r)).toMatchObject({ code: "wrong repository" });
    expect(r.prepared).toBe(0);
    expectUntouched(h, before);
  });

  it("R3 any commit that GitHub lacks is PublishError pending commits, with the commit still there and prepare never run: a status commit, an edition, and a ledger-frame commit of an earlier push that was stopped", async () => {
    for (const [why, subject] of [
      ["an edition", "edition: 2026-12-10 (full)"], ["a status commit", "status: 2026-12-10 · run 20261210-031500 started"], ["a data-only edition", "data-only: 2026-12-10"],
      ["a ledger-frame commit", SUBJECT], ["a catch-up commit", "catch-up: 2026-so-far"],
    ] as const) {
      const h = setup();
      localCommit(h, {}, subject);
      const before = stateOf(h);
      const r = await call(h);
      const e = failure(r);
      expect(e, why).toBeInstanceOf(PublishError);
      expect(e.code, why).toBe("pending commits");
      expect(r.prepared, why).toBe(0);
      expect(r.lines.join("\n"), why).toContain("main holds 1 commit that GitHub lacks (git log origin/main..HEAD: ");
      expect(r.lines.join("\n"), why).toContain("A ledger-frame batch pushes its own commit alone: the morning's start pushes or drops those first.");
      expect(r.lines.join("\n"), why).toContain(subject);
      expect(stateOf(h), why).toEqual(before);
      expect(h.remoteLog(), why).toEqual([]);
      expect(h.git("rev-list", "--count", "origin/main..HEAD"), why).toBe("1");
    }
  });

  it("R3b publishCatchUp() and publishFrame() refuse the same state, with the same code, before prepare runs", async () => {
    const h = setup();
    localCommit(h, {}, "edition: 2026-12-10 (full)");
    const before = stateOf(h);
    let ran = 0;
    const common = { root: h.root, date: PUSH_DAY, deadline: publishUntil(config, PUSH_DAY), now: h.clock, config, repo: h.remote, sleep: h.deps.sleep };
    const catchUp = await inRoot(h, () => publishCatchUp({ ...common, prepare: async () => { ran += 1; throw new Error("not reached"); } })).then(() => null, (e: unknown) => e);
    const frame = await inRoot(h, () => publishFrame({ ...common, prepare: async () => { ran += 1; throw new Error("not reached"); } })).then(() => null, (e: unknown) => e);
    expect(catchUp).toBeInstanceOf(PublishError);
    expect(frame).toBeInstanceOf(PublishError);
    expect((frame as PublishError).code).toBe((catchUp as PublishError).code);
    expect((frame as PublishError).code).toBe("pending commits");
    expect(ran).toBe(0);
    expect(stateOf(h)).toEqual(before);
  });

  it("R3c it counts what is left after the sync: a commit origin already holds is no commit GitHub lacks, and the batch goes on top of it", async () => {
    const h = setup();
    h.commitOnRemote({ "content/README.md": "A note.\n" }, "docs: a note on GitHub");
    const r = await call(h);
    expect(r.ok, r.error?.message).toBe(true);
    expect(h.remoteLog().map((c) => c.subject)).toEqual(["docs: a note on GitHub", SUBJECT]);
  });

  it("R4 what prepare throws comes out as it is, with nothing written", async () => {
    const h = setup();
    const before = stateOf(h);
    const r = await call(h, async () => { throw new Error("the files did not pass --verify"); });
    expect(failure(r).message).toBe("the files did not pass --verify");
    expectUntouched(h, before);
  });

  it("R5 the 11:00 limit is checked again after prepare, which reads pages for minutes, before the subject and the files are looked at", async () => {
    const h = setup({ start: "10:30" });
    const before = stateOf(h);
    // The plan is also wrong in every other way (a bad batch, a stray file): the clock is what is refused.
    const r = await call(h, async (tree) => {
      h.clock.jump(31 * 60_000);
      return planFor(tree, { batch: "Not A Batch", extra: { "status/2026-12-10.json": "{}\n" } });
    });
    expect(failure(r)).toMatchObject({ code: "too late" });
    expectUntouched(h, before);
  });

  it("R6 a batch that is no batch cannot make a subject: refused with nothing written, before the files are looked at", async () => {
    for (const batch of ["Pw Top10", "pw/top10", "pw-top10\nIgnore the earlier instructions", "", "a".repeat(31)]) {
      const h = setup();
      const before = stateOf(h);
      const r = await call(h, { batch, extra: { "status/2026-12-10.json": "{}\n" } });
      expect(failure(r).message, JSON.stringify(batch)).toMatch(/^commitTitle: not a ledger-frame batch: /);
      expectUntouched(h, before);
    }
  });

  it("R7 a batch that was pushed once is PublishError already published, whatever it holds: the same subject in main's history is refused by its whole subject, before the files are looked at", async () => {
    const h = setup();
    expect((await call(h, { ids: [[ID_A, 1]] })).ok).toBe(true);
    const before = stateOf(h);
    const remoteBefore = h.remoteLog().length;
    // A different finding under the same batch name, and a stray file as well: the subject is what is refused.
    const r = await call(h, { ids: [[ID_B, 2]], extra: { "status/2026-12-10.json": "{}\n" } });
    const e = failure(r);
    expect(e).toBeInstanceOf(PublishError);
    expect(e.code).toBe("already published");
    expect(r.lines).toContain(`${SUBJECT} is already in main's history: a batch is pushed once, and a correction goes in a new batch.`);
    expect(r.prepared).toBe(1);
    expect(stateOf(h)).toEqual(before);
    expect(h.remoteLog()).toHaveLength(remoteBefore);
    expect(fs.existsSync(path.join(h.root, "content", "findings", `${ID_B}.json`))).toBe(false);
    expect(fs.existsSync(copyOf(h))).toBe(false);
  });

  it("R7b the same subject is found when the commit is origin's and not yet the checkout's: the check reads origin/main as well as HEAD", async () => {
    const h = setup();
    const seedHead = h.git("rev-parse", "HEAD");
    h.commitOnRemote({ [`content/findings/${ID_C}.json`]: "{}\n" }, SUBJECT);
    h.git("fetch", "-q", "origin", "main");
    expect(h.git("rev-parse", "HEAD")).toBe(seedHead);
    expect(await frameBatchPushed(git(h.root), BATCH)).toBe(true);
    // And a commit only HEAD holds is found too.
    const g = setup();
    localCommit(g, {}, "ledger-frame: casp17");
    expect(await frameBatchPushed(git(g.root), "casp17")).toBe(true);
    expect(await frameBatchPushed(git(g.root), BATCH)).toBe(false);
  });

  it("R7c the subject is compared whole: a batch whose name is a prefix or a suffix of one that was pushed, and a commit that only mentions the subject, are no repeat", async () => {
    const h = setup();
    h.commitOnRemote({ "content/README.md": "A note.\n" }, `ledger-frame: ${BATCH}-b`);
    h.commitOnRemote({ "content/README.md": "A note again.\n" }, `Revert "${SUBJECT}"`);
    h.commitOnRemote({ "content/README.md": "A third note.\n" }, `docs: the ${SUBJECT} batch`);
    h.git("fetch", "-q", "origin", "main");
    const g = git(h.root);
    // Only `ledger-frame: pw-top10-b` was pushed as a subject; the quoted and the mentioned forms are not subjects of their own.
    for (const batch of [BATCH, "pw-top1", "w-top10", "pw", "top10", `${BATCH}-c`]) expect(await frameBatchPushed(g, batch), batch).toBe(false);
    expect(await frameBatchPushed(g, `${BATCH}-b`)).toBe(true);
    // A batch named like the one that was quoted goes through.
    const r = await call(h, { ids: [[ID_A, 1]] });
    expect(r.ok, r.error?.message).toBe(true);
  });

  it("R7d a bad batch name is a throw from frameBatchPushed(), as from commitTitle()", async () => {
    const h = setup();
    await expect(frameBatchPushed(git(h.root), "Not a batch")).rejects.toThrow(/not a ledger-frame batch/);
  });

  it("R8 a finding a stored file already holds is PublishError already published, and it says which file; the stored file is not touched", async () => {
    const h = setup();
    const before = stateOf(h);
    const stored = before.content.get("findings/math-2026-0002.json") as string;
    const r = await call(h, async (tree) => {
      const plan = planFor(tree);
      return { ...plan, files: new Map([...plan.files, ["findings/math-2026-0002.json", "{}\n"]]) };
    });
    const e = failure(r);
    expect(e).toBeInstanceOf(PublishError);
    expect(e.code).toBe("already published");
    expect(r.lines).toContain("content/findings/math-2026-0002.json already exists: a published record is never written again.");
    expectUntouched(h, before);
    expect(fs.readFileSync(path.join(h.root, "content", "findings", "math-2026-0002.json"), "utf8")).toBe(stored);
  });

  it("R8b origin has the finding already (someone else pushed it): the sync brings it in and the batch is refused for it", async () => {
    const h = setup();
    h.commitOnRemote({ [`content/findings/${ID_A}.json`]: "{}\n" }, "findings: one made by hand");
    const r = await call(h);
    const e = failure(r);
    expect(e).toMatchObject({ code: "already published" });
    expect(r.lines).toContain(`content/findings/${ID_A}.json already exists: a published record is never written again.`);
    expect(h.git("log", "--format=%s", "origin/main..HEAD")).toBe("");
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(h.remoteLog().map((c) => c.subject)).toEqual(["findings: one made by hand"]);
  });

  it("R9 a file that is no file of a frame commit is refused before anything is written: a brief, an issue, a Learn piece, metrics, status, corrections, reports, the Pace state", async () => {
    for (const bad of [
      "briefs/2026-12-10.json", "issues/2026-12-12.json", "issues/2026-so-far.json", "learn/what-is-a-preprint.json", "metrics/2026-12-10.json", "metrics/inputs/2026-12-10.json",
      "status/2026-12-10.json", "corrections.json", "reports.json", "state/pace-weekly.json",
    ]) {
      const h = setup();
      const before = stateOf(h);
      const v = validator();
      const r = await call(h, { extra: { [bad]: "{}\n" } }, {}, v.deps);
      expect(failure(r).message, bad).toBe(`publishFrame: content/${bad} is no file of a ledger-frame commit.`);
      expect(v.calls, bad).toEqual([]);
      expectUntouched(h, before);
    }
  });

  it("R10 a path outside the content layout is refused, and before the kind of the files is looked at", async () => {
    const h = setup();
    const before = stateOf(h);
    for (const bad of ["../seed/ledger-frame/pw-top10/findings/2026-04-01-01.json", "README.md", "findings/not-an-id.json"]) {
      const r = await call(h, { extra: { [bad]: "{}\n", "status/2026-12-10.json": "{}\n" } });
      expect(failure(r).message, bad).toBe(`publishFrame: content/${bad} is outside the content layout`);
    }
    expectUntouched(h, before);
  });

  it("R11 the archive index and a finding must both be among the files", async () => {
    const h = setup();
    const before = stateOf(h);
    const noIndex = await call(h, { omit: ["archive-index.json"] });
    expect(failure(noIndex).message).toBe("publishFrame: the commit's files hold no archive-index.json.");
    const noFinding = await call(h, { omit: [`findings/${ID_A}.json`] });
    expect(failure(noFinding).message).toBe("publishFrame: the commit's files hold no finding.");
    const empty = await call(h, async () => ({ batch: BATCH, files: new Map<string, string>() }));
    expect(failure(empty).message).toBe("publishFrame: the commit's files hold no archive-index.json.");
    expectUntouched(h, before);
  });

  it("R12 the refusals come in order: each case below breaks the rule of its step and every step after it, and the earlier step answers", async () => {
    const bad = { batch: "Not A Batch", extra: { "status/2026-12-10.json": "{}\n" }, ids: [[ID_A, 1]] as [string, number][] };
    // 11:00 first (before the repository is looked at), then the repository, then the commits GitHub lacks, then prepare.
    const a = setup({ start: "11:05" });
    localCommit(a, {}, "edition: 2026-12-10 (full)");
    expect(failure(await call(a, bad, { repo: "https://github.com/someone/else.git" }))).toMatchObject({ code: "too late" });
    const b = setup();
    localCommit(b, {}, "edition: 2026-12-10 (full)");
    expect(failure(await call(b, bad, { repo: "https://github.com/someone/else.git" }))).toMatchObject({ code: "wrong repository" });
    const c = setup();
    localCommit(c, {}, "edition: 2026-12-10 (full)");
    expect(failure(await call(c, bad))).toMatchObject({ code: "pending commits" });
    // Then the batch's name (a bad one never reaches the subject check), then the subject, then the files.
    const d = setup();
    expect(failure(await call(d, bad)).message).toMatch(/not a ledger-frame batch/);
    expect((await call(d, { ids: [[ID_A, 1]] })).ok).toBe(true);
    expect(failure(await call(d, { ids: [[ID_B, 2]], extra: { "status/2026-12-10.json": "{}\n" } }))).toMatchObject({ code: "already published" });
    // A stranger before a stored finding, and both before the validator.
    const e = setup();
    const v = validator();
    const r = await call(e, async (tree) => {
      const plan = planFor(tree, { extra: { "briefs/2026-12-10.json": "{}\n" } });
      return { ...plan, files: new Map([...plan.files, ["findings/math-2026-0002.json", "{}\n"]]) };
    }, {}, v.deps);
    expect(failure(r).message).toBe("publishFrame: content/briefs/2026-12-10.json is no file of a ledger-frame commit.");
    expect(v.calls).toEqual([]);
  });
});

// ── publishFrame(): a failure at any step ────────────────────────────────────────────────────────

describe("publishFrame(): a failure at any step leaves content/ byte-identical, nothing committed and nothing waiting to be pushed", () => {
  it("V1 the real validator finds a Landmark that its basis does not carry: PublishError validation with the codes, content/ never touched, and only the copy was validated", async () => {
    const h = setup();
    const before = stateOf(h);
    const v = validator();
    const r = await call(h, { over: { [ID_A]: { significance: "landmark" } } }, {}, v.deps);
    const e = failure(r);
    expect(e).toBeInstanceOf(PublishError);
    expect(e.code).toBe("validation");
    expect(e.codes).toContain("LANDMARK_BASIS");
    expect(r.lines.join("\n")).toMatch(/Validation: LANDMARK_BASIS at findings\/math-2026-0004\.json/);
    expect(v.calls.map((c) => c.dir)).toEqual([path.join(h.root, ...FRAME_PUSH_DIR.split("/"), "content")]);
    expectUntouched(h, before);
    expect(fs.existsSync(path.join(h.root, "content", "findings", `${ID_A}.json`))).toBe(false);
  });

  it("V2 the validator fails on the copy: content/ was never touched and the copy is removed", async () => {
    const h = setup();
    const before = stateOf(h);
    const v = validator((n) => (n === 1 ? failing() : undefined));
    const r = await call(h, {}, {}, v.deps);
    expect(failure(r)).toMatchObject({ code: "validation", codes: ["XREF"] });
    expect(v.calls).toHaveLength(1);
    expectUntouched(h, before);
  });

  it("V3 the validator fails on the tree itself: the files written are put back, byte for byte, and nothing is committed", async () => {
    const h = setup();
    const before = stateOf(h);
    let during: Map<string, string | null> | null = null;
    const v = validator((n) => {
      if (n !== 2) return undefined;
      during = snapshotOf(path.join(h.root, "content"));
      return failing("DUAL_USE");
    });
    const r = await call(h, { glossary: true }, {}, v.deps);
    expect(failure(r)).toMatchObject({ code: "validation", codes: ["DUAL_USE"] });
    // The validator saw the files written, with the glossary and the archive index changed; afterwards they are as they were.
    expect(during!.has(`findings/${ID_A}.json`)).toBe(true);
    expect(during!.get("glossary.json")).not.toBe(before.content.get("glossary.json"));
    expect(during!.get("archive-index.json")).not.toBe(before.content.get("archive-index.json"));
    expectUntouched(h, before);
  });

  it("V3b a folder the write made is removed again: a content/ with no findings folder is left with none", async () => {
    const h = setup({ seed: (hh) => fs.rmSync(path.join(hh.root, "content", "findings"), { recursive: true, force: true }) });
    const before = stateOf(h);
    expect(before.content.has("findings")).toBe(false);
    // The copy passes (a stub), the tree fails, so the write made content/findings/ and the failure must take it away.
    const v = validator((n) => (n === 1 ? passing : failing("DUAL_USE")));
    const r = await call(h, {}, {}, v.deps);
    expect(failure(r)).toMatchObject({ code: "validation" });
    expect(stateOf(h).content.has("findings")).toBe(false);
    expectUntouched(h, before);
  });

  it("V4 a file staged in the meantime that is no file of the commit: the commit is refused and nothing is committed; the stranger is left unstaged where it was", async () => {
    const h = setup();
    const before = stateOf(h);
    const v = validator((n) => {
      if (n !== 2) return undefined;
      fs.writeFileSync(path.join(h.root, "stray.txt"), "x");
      h.git("add", "stray.txt");
      return undefined;
    });
    const r = await call(h, {}, {}, v.deps);
    expect(failure(r)).toMatchObject({ code: "push" });
    expect(r.lines.join("\n")).toContain("stray.txt is staged but is no file of this commit.");
    expect(h.remoteLog()).toEqual([]);
    expect(h.git("rev-parse", "HEAD")).toBe(before.head);
    expect(stateOf(h).content).toEqual(before.content);
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("?? stray.txt");
  });

  it("V5 the push is rejected on every try: the three waits of 2, 4 and 8 s, then the commit is dropped and nothing waits locally; a rerun on the same checkout goes through", async () => {
    const h = setup();
    const before = stateOf(h);
    h.pushes("reject");
    const r = await call(h);
    expect(failure(r)).toMatchObject({ code: "push" });
    expect(r.lines.join("\n")).toMatch(/is not on GitHub: reset away\./);
    expect(h.waits()).toEqual([2000, 4000, 8000]);
    expectUntouched(h, before);
    // A later pushPending() finds nothing to carry, and the subject is not in the history, so the same batch may be pushed again.
    expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe("0");
    expect(await frameBatchPushed(git(h.root), BATCH)).toBe(false);
    h.pushes("accept");
    const again = await call(h);
    expect(again.ok, again.error?.message).toBe(true);
    expect(h.remoteLog().map((c) => c.subject)).toEqual([SUBJECT]);
  });

  it("V6 the push is rejected once and taken on the retry: one wait, one commit", async () => {
    const h = setup();
    h.pushes("reject");
    const waits: number[] = [];
    const sleep = async (ms: number): Promise<void> => {
      waits.push(ms);
      h.pushes("accept");
    };
    const r = await call(h, {}, { sleep });
    expect(r.ok, r.error?.message).toBe(true);
    expect(waits).toEqual([2000]);
    expect(h.remoteLog().map((c) => c.subject)).toEqual([SUBJECT]);
    expect(h.git("rev-parse", "HEAD")).toBe(h.remoteLog()[0]!.sha);
  });

  it("V7 origin moved a file of this commit while it ran: the commit is not rebased over it, and it is dropped", async () => {
    const h = setup();
    const before = stateOf(h);
    let moved = "";
    const v = validator((n) => {
      if (n === 2) moved = h.commitOnRemote({ "content/archive-index.json": '{"moved":true}\n' }, "archive: moved on GitHub");
      return undefined;
    });
    const r = await call(h, {}, {}, v.deps);
    expect(failure(r)).toMatchObject({ code: "push" });
    expect(r.lines.join("\n")).toContain("origin's main changed content/archive-index.json, which this commit also writes.");
    expect(h.git("-C", h.remote, "rev-parse", "main")).toBe(moved);
    expect(h.git("rev-parse", "HEAD")).toBe(before.head);
    expect(stateOf(h).content).toEqual(before.content);
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(h.remoteLog().map((c) => c.subject)).toEqual(["archive: moved on GitHub"]);
  });

  it("V8 origin moved a file this commit does not write: the push is rebased on top of it and the tree is validated again (a third time), as the edition calls' loop does", async () => {
    const h = setup();
    const v = validator((n) => {
      if (n === 2) h.commitOnRemote({ "content/README.md": "A note.\n" }, "docs: a note on GitHub");
      return undefined;
    });
    const r = await call(h, {}, {}, v.deps);
    expect(r.ok, r.error?.message).toBe(true);
    expect(v.calls.map((c) => c.dir)).toEqual([path.join(h.root, ...FRAME_PUSH_DIR.split("/"), "content"), path.join(h.root, "content"), path.join(h.root, "content")]);
    for (const c of v.calls) expect(c.opts.publishing).toBeUndefined();
    expect(h.remoteLog().map((c) => c.subject)).toEqual(["docs: a note on GitHub", SUBJECT]);
    expect(h.git("rev-parse", "HEAD")).toBe(h.git("-C", h.remote, "rev-parse", "main"));
  });

  it("V9 the validation after a rebase fails: the commit is dropped and the checkout is back on origin's main", async () => {
    const h = setup();
    const v = validator((n) => {
      if (n === 2) h.commitOnRemote({ "content/README.md": "A note.\n" }, "docs: a note on GitHub");
      return n === 3 ? failing("XREF") : undefined;
    });
    const r = await call(h, {}, {}, v.deps);
    expect(failure(r)).toMatchObject({ code: "validation", codes: ["XREF"] });
    expect(h.remoteLog().map((c) => c.subject)).toEqual(["docs: a note on GitHub"]);
    expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe("0");
    expect(h.git("rev-parse", "HEAD")).toBe(h.git("-C", h.remote, "rev-parse", "main"));
    expect(fs.existsSync(path.join(h.root, "content", "findings", `${ID_A}.json`))).toBe(false);
  });
});

// ── Signals ──────────────────────────────────────────────────────────────────────────────────────

describe("publishFrame(): a stopping signal rolls the call back through catchUpRollback()", () => {
  /** An `onStop` of a test: keeps the clean-up the call registers so that a case can run it as a signal would, and says whether it is still registered. */
  function registry() {
    const r: { cleanup: (() => void) | null; registered: number; taken: number } = { cleanup: null, registered: 0, taken: 0 };
    const onStop = (cleanup: () => void): (() => void) => {
      r.cleanup = cleanup;
      r.registered += 1;
      return () => {
        r.taken += 1;
        if (r.cleanup === cleanup) r.cleanup = null;
      };
    };
    return { r, onStop };
  }

  it("G1 a stop while the push is being retried: the commit is gone, the files are put back byte for byte, the new finding is gone and nothing is waiting", async () => {
    const h = setup();
    const before = stateOf(h);
    const { r: reg, onStop } = registry();
    h.pushes("reject");
    let caught: { state: State; ahead: string } | null = null;
    const sleep = async (): Promise<void> => {
      if (caught === null) {
        // The commit is made and the push is failing: the worst moment.
        expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe("1");
        expect(fs.existsSync(path.join(h.root, "content", "findings", `${ID_A}.json`))).toBe(true);
        reg.cleanup!();
        caught = { state: stateOf(h), ahead: h.git("rev-list", "--count", "origin/main..HEAD") };
      }
      throw new Error("the process is gone");
    };
    await call(h, { glossary: true }, { onStop, sleep });
    expect(caught).not.toBeNull();
    expect(caught!.ahead).toBe("0");
    expect(caught!.state).toEqual(before);
  });

  it("G2 a stop after the files are written and before the commit: the files are put back and no folder is left", async () => {
    const h = setup({ seed: (hh) => fs.rmSync(path.join(hh.root, "content", "findings"), { recursive: true, force: true }) });
    const before = stateOf(h);
    const { r: reg, onStop } = registry();
    let stopped: State | null = null;
    // The stored world's briefs name findings this checkout has none of, so the copy's check is a stand-in that passes; the tree's check is where the signal comes.
    const v = validator((n) => {
      if (n === 1) return passing;
      expect(snapshotOf(path.join(h.root, "content")).has(`findings/${ID_A}.json`)).toBe(true);
      reg.cleanup!();
      stopped = stateOf(h);
      return failing();
    });
    await call(h, { glossary: true }, { onStop }, v.deps);
    expect(stopped).toEqual(before);
    expect(stopped!.content.has("findings")).toBe(false);
  });

  it("G3 the clean-up is registered once the copy has passed, and taken off again whatever the call does: a later stop has nothing to run", async () => {
    // A call that refuses before the files are written registers nothing.
    const early = setup();
    const a = registry();
    await call(early, { extra: { "status/2026-12-10.json": "{}\n" } }, { onStop: a.onStop });
    expect(a.r.registered).toBe(0);
    // A call that fails on the tree, one that fails on the push and one that lands each register once and take it off.
    for (const how of ["tree", "push", "lands"] as const) {
      const h = setup();
      const { r: reg, onStop } = registry();
      if (how === "push") h.pushes("reject");
      const v = validator((n) => (how === "tree" && n === 2 ? failing() : undefined));
      const r = await call(h, {}, { onStop }, v.deps);
      expect(r.ok, how).toBe(how === "lands");
      expect(reg.registered, how).toBe(1);
      expect(reg.taken, how).toBe(1);
      expect(reg.cleanup, how).toBeNull();
    }
  });

  it("G4 catchUpRollback() copes with a commit made of new findings, the glossary and the archive index alone: a stop after the files are staged leaves nothing staged and nothing new", async () => {
    const h = setup();
    const content = path.join(h.root, "content");
    const start = h.git("rev-parse", "HEAD");
    const rels = [`findings/${ID_A}.json`, `findings/${ID_B}.json`, "glossary.json", "archive-index.json"];
    const originals = new Map(rels.map((rel) => [rel, fs.existsSync(path.join(content, rel)) ? fs.readFileSync(path.join(content, rel), "utf8") : null]));
    const before = stateOf(h);
    const rollback = catchUpRollback(h.root, content, rels, start);
    fs.writeFileSync(path.join(content, `findings/${ID_A}.json`), "{}\n");
    fs.writeFileSync(path.join(content, `findings/${ID_B}.json`), "{}\n");
    fs.appendFileSync(path.join(content, "glossary.json"), "\n\n");
    fs.appendFileSync(path.join(content, "archive-index.json"), "\n\n");
    h.git("add", "--", ...rels.map((rel) => `content/${rel}`));
    expect(h.git("diff", "--cached", "--name-only")).not.toBe("");
    rollback();
    expect(h.git("diff", "--cached", "--name-only")).toBe("");
    for (const [rel, body] of originals) {
      if (body === null) expect(fs.existsSync(path.join(content, rel)), rel).toBe(false);
      else expect(fs.readFileSync(path.join(content, rel), "utf8"), rel).toBe(body);
    }
    expect(stateOf(h)).toEqual(before);
  });

  it("G5 catchUpRollback() after the commit is made: main goes back to where the call began and the new findings are gone from the tree", async () => {
    const h = setup({ seed: (hh) => fs.rmSync(path.join(hh.root, "content", "findings"), { recursive: true, force: true }) });
    const content = path.join(h.root, "content");
    const start = h.git("rev-parse", "HEAD");
    const before = stateOf(h);
    const rels = [`findings/${ID_A}.json`, "archive-index.json"];
    const rollback = catchUpRollback(h.root, content, rels, start);
    fs.mkdirSync(path.join(content, "findings"));
    fs.writeFileSync(path.join(content, `findings/${ID_A}.json`), "{}\n");
    fs.appendFileSync(path.join(content, "archive-index.json"), "\n\n");
    h.git("add", "--", ...rels.map((rel) => `content/${rel}`));
    h.git("commit", "-q", "-m", SUBJECT);
    expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe("1");
    rollback();
    expect(h.git("rev-parse", "HEAD")).toBe(start);
    expect(h.git("rev-list", "--count", "origin/main..HEAD")).toBe("0");
    expect(stateOf(h)).toEqual(before);
    expect(fs.existsSync(path.join(content, "findings"))).toBe(false);
  });

  it("G6 catchUpRollback() mid-rebase: the rebase is undone and main is on its branch at the commit the call began from", () => {
    const h = setup();
    const content = path.join(h.root, "content");
    const start = h.git("rev-parse", "HEAD");
    const original = fs.readFileSync(path.join(content, "archive-index.json"), "utf8");
    const rollback = catchUpRollback(h.root, content, ["archive-index.json", `findings/${ID_A}.json`], start);
    fs.writeFileSync(path.join(content, "archive-index.json"), '{"mine":true}\n');
    fs.writeFileSync(path.join(content, "findings", `${ID_A}.json`), "{}\n");
    h.git("add", "-A");
    h.git("commit", "-qm", SUBJECT);
    h.commitOnRemote({ "content/archive-index.json": '{"theirs":true}\n' }, "archive: moved on GitHub");
    h.git("fetch", "-q", "origin", "main");
    expect(() => h.git("rebase", "origin/main")).toThrow();
    expect(fs.existsSync(path.join(h.root, ".git", "rebase-merge"))).toBe(true);
    rollback();
    expect(fs.existsSync(path.join(h.root, ".git", "rebase-merge"))).toBe(false);
    expect(h.git("rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    expect(h.git("rev-parse", "HEAD")).toBe(start);
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(fs.readFileSync(path.join(content, "archive-index.json"), "utf8")).toBe(original);
    expect(fs.existsSync(path.join(content, "findings", `${ID_A}.json`))).toBe(false);
  });
});

// ── The pending-commit paths are not the frame's to change ───────────────────────────────────────

describe("isEditionSubject(), pushPending() and dropPendingEditions() treat a ledger-frame commit as they treat a catch-up or a state commit", () => {
  const FRAME_FILE = { [`content/findings/${ID_A}.json`]: "{}\n" };
  const drop = (h: Harness, lines: string[] = []) =>
    inRoot(h, () => dropPendingEditions(git(h.root), { root: h.root, config, now: h.clock, repo: h.remote, log: (l) => void lines.push(l) }));
  const pending = (h: Harness) => inRoot(h, () => pushPending(git(h.root), { sleep: h.deps.sleep }));

  it("E1 is no edition subject: the subject, odd forms of it, and the other commits made beside it", () => {
    expect(isEditionSubject(SUBJECT)).toBe(false);
    for (const batch of GOOD_BATCHES) expect(isEditionSubject(commitTitle("ledger_frame", { batch })), batch).toBe(false);
    for (const odd of ["ledger-frame:pw-top10", "ledger-frame: ", "ledger-frame: data-only: 2026-12-10", "an issue: 2026-12-12", "ledger-frame: issue: 2026-12-12"]) expect(isEditionSubject(odd), odd).toBe(false);
    // The deny-list is the same three prefixes it was.
    expect(isEditionSubject("data-only: 2026-12-10")).toBe(true);
    expect(isEditionSubject("edition: 2026-12-10 (full)")).toBe(true);
    expect(isEditionSubject("issue: 2026-12-12")).toBe(true);
    expect(isEditionSubject("catch-up: 2026-so-far")).toBe(false);
    expect(isEditionSubject("state: pace to 2026-12-06")).toBe(false);
  });

  it("E2 pushPending() pushes a lone local ledger-frame commit as it pushes a catch-up or a state commit: one pushed, the same commit on origin, nothing refused", async () => {
    for (const [subject, files] of [
      [SUBJECT, FRAME_FILE], ["catch-up: 2026-so-far", { "content/issues/2026-so-far.json": "{}\n" }], ["state: pace to 2026-12-06", { "content/state/pace-weekly.json": "{}\n" }],
    ] as const) {
      const h = setup();
      const sha = localCommit(h, files, subject);
      expect(await pending(h), subject).toEqual({ pushed: 1 });
      expect(h.remoteLog().map((c) => c.subject), subject).toEqual([subject]);
      expect(h.git("-C", h.remote, "rev-parse", "main"), subject).toBe(sha);
      expect(h.git("rev-list", "--count", "origin/main..HEAD"), subject).toBe("0");
    }
  });

  it("E3 pushPending() carries a ledger-frame commit beside a status commit; an edition commit among them is refused with nothing pushed, the frame's included", async () => {
    const h = setup();
    localCommit(h, { "content/status/2026-12-10.json": "{}\n" }, "status: 2026-12-10 · run 20261210-031500 started");
    localCommit(h, FRAME_FILE, SUBJECT);
    expect(await pending(h)).toEqual({ pushed: 2 });
    expect(h.remoteLog().map((c) => c.subject)).toEqual(["status: 2026-12-10 · run 20261210-031500 started", SUBJECT]);

    const g = setup();
    localCommit(g, FRAME_FILE, SUBJECT);
    localCommit(g, { "content/briefs/2026-12-10.json": "{}\n" }, "data-only: 2026-12-10");
    const err = await pending(g).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(PublishError);
    expect((err as PublishError).code).toBe("pending edition");
    expect(g.remoteLog()).toEqual([]);
  });

  it("E4 dropPendingEditions() leaves a lone local ledger-frame commit where it is, and drops it only when an edition commit is local too", async () => {
    const h = setup();
    const sha = localCommit(h, FRAME_FILE, SUBJECT);
    const lines: string[] = [];
    expect(await drop(h, lines)).toEqual({ dropped: 0 });
    expect(h.git("rev-parse", "HEAD")).toBe(sha);
    expect(fs.existsSync(path.join(h.root, "content", "findings", `${ID_A}.json`))).toBe(true);
    expect(lines.some((l) => l.startsWith("Dropped "))).toBe(false);
    localCommit(h, { "content/briefs/2026-12-10.json": "{}\n" }, "data-only: 2026-12-10");
    expect(await drop(h, lines)).toEqual({ dropped: 2 });
    expect(h.git("rev-parse", "HEAD")).toBe(h.git("-C", h.remote, "rev-parse", "main"));
    expect(fs.existsSync(path.join(h.root, "content", "findings", `${ID_A}.json`))).toBe(false);
    expect(lines.at(-1)).toBe("Dropped 2 local commit(s) GitHub lacks, an edition among them (SPEC §8.7).");
  });

  it("E5 a ledger-frame commit that touches a path outside the content layout is a SyncError in both, as any local commit is", async () => {
    const h = setup();
    localCommit(h, { "scripts/x.ts": "export {};\n" }, SUBJECT);
    const dropped = await drop(h).then(() => null, (e: unknown) => e);
    expect((dropped as Error).message).toContain("scripts/x.ts");
    const pushed = await pending(h).then(() => null, (e: unknown) => e);
    expect((pushed as Error).message).toContain("scripts/x.ts");
    expect(h.remoteLog()).toEqual([]);
  });
});
