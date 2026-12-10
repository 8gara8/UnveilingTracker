// The worlds the catch-up's publish path is tested in (SPEC §12.7 "The publish path"): the catch-up files of `fixtures/src/catchup.ts` written as a
// run finds them (`seed/catchup/`, `docs/reports/catchup/decided.md`), a stored world as `content/`, the tree the dry run writes (which is what a push
// commits, with the stored records beside it), and a harness (a bare remote and a clone, tests/helpers/harness.ts) seeded with all of it. Nothing here
// touches the network: every page the files cite is answered from `fixtures/feeds/` through `UT_FIXTURE_FEEDS`.
// New for this project; Cyber has no catch-up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { catchUpSet, type CatchUpSet } from "@/fixtures/src/catchup";
import { main } from "@/scripts/catchup";
import { DECIDED_FILE } from "@/scripts/lib/catchup";
import { testClock } from "@/scripts/lib/clock";
import { FEEDS_DIR } from "./ledger-seeds";
import { makeHarness, REPO, type Harness } from "./harness";
import { storedWorld, writeWorld, type StoredWorld } from "./stored-world";

/** The push day of these tests: a Thursday after the span (2026-12-07). */
export const PUSH_DAY = "2026-12-10";
/** The code commit a dry run is stamped with. */
export const CODE_COMMIT = "0123456789abcdef0123456789abcdef01234567";
/** Taipei time on the push day, as epoch ms. */
export const AT = (hhmm: string): number => Date.parse(`${PUSH_DAY}T${hhmm}:00+08:00`);

function put(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

/** Writes the folder of a set as a run finds it under `root`: `seed/catchup/findings/*.json`, `learn/*.json`, `issue.json` and `docs/reports/catchup/decided.md`. */
export function writeSeed(root: string, set: CatchUpSet = catchUpSet()): void {
  const dir = path.join(root, "seed", "catchup");
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [stem, value] of Object.entries(set.findings)) put(path.join(dir, "findings", `${stem}.json`), value);
  for (const [slug, value] of Object.entries(set.learn)) put(path.join(dir, "learn", `${slug}.json`), value);
  put(path.join(dir, "issue.json"), set.issue);
  fs.mkdirSync(path.join(root, path.dirname(DECIDED_FILE)), { recursive: true });
  fs.writeFileSync(path.join(root, DECIDED_FILE), set.decided);
}

/** Every file under `dir` (relative, sorted) with its text; a folder that is not there is empty. */
export function filesOf(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!fs.existsSync(dir)) return out;
  for (const rel of fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).sort()) {
    const file = path.join(dir, rel);
    if (fs.statSync(file).isFile()) out.set(rel.split(path.sep).join("/"), fs.readFileSync(file, "utf8"));
  }
  return out;
}

/** Every entry under `dir`, folders included (a folder is `null`): what "byte-identical, no folder made" is compared on. A folder that is not there is empty. */
export function snapshotOf(dir: string): Map<string, string | null> {
  const out = new Map<string, string | null>();
  if (!fs.existsSync(dir)) return out;
  for (const rel of fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).sort()) {
    const file = path.join(dir, rel);
    out.set(rel.split(path.sep).join("/"), fs.statSync(file).isDirectory() ? null : fs.readFileSync(file, "utf8"));
  }
  return out;
}

// ── The tree a dry run writes ────────────────────────────────────────────────────────────────────

const roots: string[] = [];

/** Removes every folder `dryRunTree()` and `copyOf()` made. */
export function removeCatchUpRoots(): void {
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
}

let built: string | null = null;

/**
 * The tree of a dry run of `catchUpSet()` over the stored world, as the push would leave `content/` (the stored records and the catch-up's files), built
 * once and kept. Tests that change a file take `copyOf()` it.
 */
export async function dryRunTree(): Promise<string> {
  if (built !== null && fs.existsSync(built)) return built;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ut-catchup-tree-"));
  roots.push(root);
  fs.cpSync(path.join(REPO, "config"), path.join(root, "config"), { recursive: true });
  writeWorld(path.join(root, "content"), storedWorld());
  writeSeed(root);
  const saved = process.env.UT_FIXTURE_FEEDS;
  process.env.UT_FIXTURE_FEEDS = FEEDS_DIR;
  const lines: string[] = [];
  try {
    const code = await main(["--in", "seed/catchup", "--verify", "--dry-run"], {
      out: (x) => lines.push(x), err: (x) => lines.push(x), root, now: testClock(AT("10:00")), codeCommit: CODE_COMMIT,
    });
    if (code !== 0) throw new Error(`catchup-world: the dry run of the base set exited ${code}:\n${lines.join("\n")}`);
  } finally {
    if (saved === undefined) delete process.env.UT_FIXTURE_FEEDS;
    else process.env.UT_FIXTURE_FEEDS = saved;
  }
  built = path.join(root, "logs", "dry-run", "catchup");
  return built;
}

/** A copy of a folder under a new temporary folder, which `removeCatchUpRoots()` deletes. */
export function copyOf(dir: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ut-catchup-copy-"));
  roots.push(root);
  const copy = path.join(root, "content");
  fs.cpSync(dir, copy, { recursive: true });
  return copy;
}

// ── A harness seeded with the catch-up ───────────────────────────────────────────────────────────

/** The push's hour on the harness clock unless a test says another. */
export interface CatchUpHarnessOptions {
  set?: CatchUpSet;
  stored?: StoredWorld;
  /** Taipei "HH:MM" the clock starts at; default "10:00". */
  start?: string;
  /** Writes more files into the clone before the seed commit. */
  seed?: (h: Harness) => void;
}

/**
 * A harness (a bare remote standing in for GitHub and a clone as the main checkout) whose seed commit holds `config/`, the stored world as `content/`
 * (with the Pace state of the harness's own fixtures replaced by the world's), `seed/catchup/` and `docs/reports/catchup/decided.md`: a checkout as it
 * stands on Kobol after the catch-up's PR is merged, clean on `main`.
 */
export function catchUpHarness(o: CatchUpHarnessOptions = {}): Harness {
  return makeHarness({
    date: PUSH_DAY,
    start: o.start ?? "10:00",
    seed: (h) => {
      writeWorld(path.join(h.root, "content"), o.stored ?? storedWorld());
      writeSeed(h.root, o.set ?? catchUpSet());
      o.seed?.(h);
    },
  });
}
