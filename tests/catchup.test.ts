// scripts/catchup.ts and scripts/lib/catchup.ts (SPEC §12.7, §4.12 CATCHUP_SPAN, SEED_SOURCES, DUPLICATE, ISSUE_SECTIONS, ISSUE_ORDER, LEARN_BASIS):
// the 2026 catch-up's check and dry run. Every sentence of §12.7's "Validation" is a test here: the order of the checks (shape, refs, finding rules in
// draft mode, page text with `--verify`, the new records, the span), what a passing and a failing file look like for each, what the dry run writes and that
// a rerun is byte-identical, the hour and lock rules, and the command. Offline: the files are written to a temporary root that holds a copy of `config/`,
// a stored world as the content folder and `docs/reports/catchup/decided.md`, and every page they cite is answered from `fixtures/feeds/` through
// `UT_FIXTURE_FEEDS`. The push (`--push`, `publishCatchUp()`) has its own tests in tests/catchup-push.test.ts; here only its usage rules are.
// New for this project; Cyber has no catch-up (the `Io` seam and the command tests follow tests/ledger-seed.test.ts).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "@/lib/config";
import { jsonText } from "@/lib/json";
import { fetchFeed, type FetchOptions, type FetchResult } from "@/lib/feeds/http";
import { Finding } from "@/lib/schema/finding";
import { GlossaryFile } from "@/lib/schema/glossary";
import { Issue } from "@/lib/schema/issue";
import { LearnPiece } from "@/lib/schema/learn";
import { ArchiveIndex } from "@/lib/schema/misc";
import { validateAll, type ValidationIssue } from "@/lib/validate";
import {
  catchUpSet, decidedText, FALL_NOTICE_URL, FALL_PAPER_URL, FILE_BIO, FILE_FALL, FILE_PHYS, LEARN_SLUG, MISSING_URL, PAPER_DOI, PAPER_URL, POST_URL, PREPRINT_ARXIV, PREPRINT_URL, withFall, type CatchUpSet,
} from "@/fixtures/src/catchup";
import {
  DECIDED_FILE, DRY_RUN_TIME, VERIFY_LIMIT_MS, buildCatchUpRecords, catchUpFindingOf, dryRunStamp, glossaryText, headCommit, issueFigureIssues, liveStamp, newRecordIssues, newestMetrics, parseDecided,
  planIds, planLearnIds, readCatchUpFiles, readDecided, resolveRef, readStored, stemOfRef, structureIssues, verifyCatchUp, type CatchUpFolder, type Decided, type Stamp,
} from "@/scripts/lib/catchup";
import { catchUpSpanIssues } from "@/lib/rules/catchup";
import { DRY_RUN_DIR, HOURS, dryRun, inHours, main, parse, type CatchUpIo } from "@/scripts/catchup";
import { InputError, UsageError } from "@/scripts/ledger-seed";
import { acquireLock, releaseLock } from "@/scripts/lib/lock";
import { testClock } from "@/scripts/lib/clock";
import { snapshotFile } from "@/scripts/lib/snapshot";
import { addDays } from "@/lib/dates";
import { compareFindingIds } from "@/lib/ids";
import { ISSUE_WAITING_MAX } from "@/lib/schema/issue";
import { FEEDS_DIR } from "./helpers/ledger-seeds";
import { storedWorld, writeWorld, type StoredWorld } from "./helpers/stored-world";

vi.setConfig({ testTimeout: 60_000 });

const ROOT = path.join(__dirname, "..");
const config = loadConfig(path.join(ROOT, "config"));
/** The push day of these tests: a Thursday after the span (2026-12-07), so every file's dates are on or before it. */
const D = "2026-12-10";
const CODE_COMMIT = "0123456789abcdef0123456789abcdef01234567";
const STAMP: Stamp = dryRunStamp(D, CODE_COMMIT);
/** 10:00 Taipei: inside the hours the reading and the dry run keep to. */
const AT = (hhmm: string): number => Date.parse(`${D}T${hhmm}:00+08:00`);

// ── A temporary root laid out as a run is: `config/`, `content/`, `seed/catchup/`, `docs/reports/catchup/decided.md` ──────────────────────────

const roots: string[] = [];
const saved = process.env.UT_FIXTURE_FEEDS;
const savedContent = process.env.UT_CONTENT_DIR;
beforeEach(() => {
  process.env.UT_FIXTURE_FEEDS = FEEDS_DIR;
});
afterEach(() => {
  if (saved === undefined) delete process.env.UT_FIXTURE_FEEDS;
  else process.env.UT_FIXTURE_FEEDS = saved;
  if (savedContent === undefined) delete process.env.UT_CONTENT_DIR;
  else process.env.UT_CONTENT_DIR = savedContent;
});
afterAll(() => {
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
});

interface World {
  root: string;
  seed: string;
  content: string;
}

/** Writes the folder of a set: finding files, Learn files and `issue.json` under `dir`. */
function writeSet(dir: string, set: CatchUpSet): void {
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [stem, value] of Object.entries(set.findings)) put(path.join(dir, "findings", `${stem}.json`), value);
  for (const [slug, value] of Object.entries(set.learn)) put(path.join(dir, "learn", `${slug}.json`), value);
  put(path.join(dir, "issue.json"), set.issue);
}

function put(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

/** A root with a copy of `config/`, the base stored world as `content/`, `set` as `seed/catchup/` and its `decided.md`. */
function world(set: CatchUpSet = catchUpSet(), stored: StoredWorld | null = storedWorld()): World {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ut-catchup-"));
  roots.push(root);
  fs.cpSync(path.join(ROOT, "config"), path.join(root, "config"), { recursive: true });
  const w = { root, seed: path.join(root, "seed", "catchup"), content: path.join(root, "content") };
  if (stored !== null) writeWorld(w.content, stored);
  writeSet(w.seed, set);
  fs.mkdirSync(path.join(root, path.dirname(DECIDED_FILE)), { recursive: true });
  fs.writeFileSync(path.join(root, DECIDED_FILE), set.decided);
  return w;
}

/** A fetch that counts every URL it is asked for and answers from `fixtures/feeds/` (UT_FIXTURE_FEEDS). */
function counting() {
  const urls: string[] = [];
  const fn = (async (url: string, options?: FetchOptions): Promise<FetchResult> => {
    urls.push(url);
    return fetchFeed(url, options);
  }) as typeof fetchFeed;
  return { urls, fn };
}

const errorsOf = (issues: readonly ValidationIssue[]): ValidationIssue[] => issues.filter((i) => i.severity === "error");
const warningsOf = (issues: readonly ValidationIssue[]): ValidationIssue[] => issues.filter((i) => i.severity === "warning");
const codes = (issues: readonly ValidationIssue[]): string[] => issues.map((i) => i.code);

/** One `verifyCatchUp()` over the world (`verify` true unless said otherwise). */
function verify(w: World, over: { verify?: boolean; stamp?: Stamp; fetch?: ReturnType<typeof counting>["fn"]; limitMs?: number } = {}) {
  return verifyCatchUp({ root: w.root, inDir: "seed/catchup", verify: over.verify ?? true, stamp: over.stamp ?? STAMP, fetch: over.fetch, now: () => AT("10:00"), limitMs: over.limitMs });
}

/** One `main()` over the world: the exit code and what it printed. */
async function run(w: World, argv: string[], io: Partial<CatchUpIo> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { out: (x) => out.push(x), err: (x) => err.push(x), root: w.root, now: testClock(AT("10:00")), codeCommit: CODE_COMMIT, ...io });
  return { code, out, err, text: out.join("\n"), errText: err.join("\n") };
}

/** The tree the dry run wrote, as a map of path to text. */
function treeOf(w: World): Map<string, string> {
  const dir = path.join(w.root, DRY_RUN_DIR);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort() : [];
  return new Map(files.map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8")]));
}

/** `catchUpSet()` with changes made by `change`. */
function edited(change: (set: CatchUpSet) => void): CatchUpSet {
  const set = catchUpSet();
  change(set);
  return set;
}

// ── The valid set ────────────────────────────────────────────────────────────────────────────────

describe("the valid set", () => {
  it("C1 passes --verify with no error, and returns the records with the ids the push would give", async () => {
    const w = world();
    const r = await verify(w);
    expect(errorsOf(r.issues)).toEqual([]);
    expect(r.ok).toBe(true);
    // The issue's developments order gives the ids: the biology paper first, then the physics preprint, after the three stored findings of 2026.
    expect([...r.records!.ids]).toEqual([[FILE_BIO, "bio-2026-0004"], [FILE_PHYS, "phys-2026-0005"]]);
    expect(r.records!.findings.map((f) => f.id)).toEqual(["bio-2026-0004", "phys-2026-0005"]);
    expect(r.records!.learn.map((p) => p.id)).toEqual([LEARN_SLUG]);
  });
});

// ── The dry run ──────────────────────────────────────────────────────────────────────────────────

describe("--dry-run", () => {
  const argv = ["--in", "seed/catchup", "--verify", "--dry-run", "--date", D];
  const NEW = ["archive-index.json", "findings/bio-2026-0004.json", "findings/phys-2026-0005.json", "glossary.json", `issues/2026-so-far.json`, `learn/${LEARN_SLUG}.json`];

  it("C2 writes the records into a copy of the content folder under logs/dry-run/catchup/ and leaves content/ as it was", async () => {
    const w = world();
    const before = fs.readdirSync(w.content, { recursive: true, encoding: "utf8" }).sort();
    const r = await run(w, argv);
    expect(r.code, r.text).toBe(0);
    expect(DRY_RUN_DIR).toBe("logs/dry-run/catchup");
    const tree = treeOf(w);
    for (const f of NEW) expect(tree.has(f), f).toBe(true);
    // The copy holds every file of the content folder, and the new files on top: the commit would hold exactly the six, no status, brief or metrics file.
    expect([...tree.keys()].filter((f) => !before.includes(f)).sort()).toEqual(NEW.filter((f) => f !== "archive-index.json" && f !== "glossary.json"));
    expect(r.out).toContain("The commit \"catch-up: 2026-so-far\" would hold 6 files under content/:");
    for (const f of NEW) expect(r.out).toContain(`  content/${f}`);
    expect(fs.readdirSync(w.content, { recursive: true, encoding: "utf8" }).sort()).toEqual(before);
    expect(fs.existsSync(path.join(w.root, "seed", "catchup", "issue.json"))).toBe(true);
  });

  it("C3 a rerun on the same files is byte-identical, and so is the stored-record check of its tree", async () => {
    const w = world();
    expect((await run(w, argv)).code).toBe(0);
    const first = treeOf(w);
    // A file left behind by an earlier dry run is removed, not kept: the tree is rebuilt.
    fs.writeFileSync(path.join(w.root, DRY_RUN_DIR, "stray.json"), "{}\n");
    const second = await run(w, argv);
    expect(second.code).toBe(0);
    expect(treeOf(w)).toEqual(first);
  });

  it("C4 the files it writes are the schemas' own, and validateAll() finds no error on the tree", async () => {
    const w = world();
    expect((await run(w, argv)).code).toBe(0);
    const dir = path.join(w.root, DRY_RUN_DIR);
    for (const f of ["bio-2026-0004", "phys-2026-0005"]) {
      const text = fs.readFileSync(path.join(dir, "findings", `${f}.json`), "utf8");
      expect(Finding.parse(JSON.parse(text)).catch_up).toBe(true);
      expect(text).toBe(`${JSON.stringify(Finding.parse(JSON.parse(text)), null, 2)}\n`);
    }
    expect(Issue.parse(JSON.parse(fs.readFileSync(path.join(dir, "issues", "2026-so-far.json"), "utf8"))).format).toBe("special");
    expect(LearnPiece.parse(JSON.parse(fs.readFileSync(path.join(dir, "learn", `${LEARN_SLUG}.json`), "utf8"))).kind).toBe("concept");
    expect(GlossaryFile.parse(JSON.parse(fs.readFileSync(path.join(dir, "glossary.json"), "utf8"))).terms.map((t) => t.id)).toContain("antimicrobial-resistance");
    expect(ArchiveIndex.parse(JSON.parse(fs.readFileSync(path.join(dir, "archive-index.json"), "utf8"))).issues.map((i) => i.id)).toContain("2026-so-far");
    expect(errorsOf(validateAll(dir, { config }).issues)).toEqual([]);
  });

  it("C5 a set with an error writes nothing: no tree, exit 1, the error told", async () => {
    const w = world(edited((s) => { s.issue.developments[0].ref = "cu:2026-03-03-01"; }));
    const r = await run(w, argv);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/ERROR SCHEMA issue\.json: developments\[0\]\.ref/);
    expect(r.text).toMatch(/error.*nothing was written/);
    expect(fs.existsSync(path.join(w.root, DRY_RUN_DIR))).toBe(false);
  });

  it("C6 --json prints the verdict, the ids, the tree and the files", async () => {
    const w = world();
    const r = await run(w, [...argv, "--json"]);
    expect(r.code).toBe(0);
    const j = JSON.parse(r.text);
    expect(j).toMatchObject({ ok: true, date: D, verified: true, dry_run: true, findings: ["bio-2026-0004", "phys-2026-0005"], learn: [LEARN_SLUG], tree: DRY_RUN_DIR, errors: [], warnings: [] });
    expect(j.files).toEqual(NEW);
  });
});

// ── --verify and what it reads ───────────────────────────────────────────────────────────────────

describe("--verify", () => {
  it("C7 reads each source page once, from fixtures/feeds, and keeps the snapshots", async () => {
    const w = world();
    const c = counting();
    const r = await verify(w, { fetch: c.fn });
    expect(r.ok).toBe(true);
    expect(c.urls.sort()).toEqual([PAPER_URL, PREPRINT_URL].sort());
    expect(fs.existsSync(snapshotFile(w.root, PAPER_URL))).toBe(true);
    // The second run reads the stored snapshots and asks for nothing.
    const again = counting();
    expect((await verify(w, { fetch: again.fn })).ok).toBe(true);
    expect(again.urls).toEqual([]);
  });

  it("C8 without --verify no page is read and a warning says so; with it a quote that is not on the page fails", async () => {
    const set = edited((s) => { s.findings[FILE_BIO]!.ai.evidence[0].quote = "Our model ranked nothing at all on this page"; });
    const w = world(set);
    const c = counting();
    const quick = await verify(w, { verify: false, fetch: c.fn });
    expect(c.urls).toEqual([]);
    expect(quick.ok).toBe(true);
    expect(codes(quick.issues)).toEqual(["INPUT_MISSING"]);
    expect(quick.issues[0]!.severity).toBe("warning");
    expect(quick.issues[0]!.message).toContain("Without --verify no page is read");
    const full = await verify(w);
    expect(full.ok).toBe(false);
    expect(errorsOf(full.issues).map((i) => [i.code, i.path])).toEqual([["QUOTE_VERBATIM", `findings/${FILE_BIO}.json: ai.evidence[0].quote`]]);
  });

  it("C9 a source that answers 404 fails SEED_SOURCES, and the file's page-text checks are skipped with a warning", async () => {
    const w = world(edited((s) => { s.findings[FILE_BIO]!.sources[0].url = MISSING_URL; }));
    const r = await verify(w);
    expect(r.ok).toBe(false);
    expect(errorsOf(r.issues).map((i) => [i.code, i.path])).toEqual([["SEED_SOURCES", `findings/${FILE_BIO}.json: sources[0].url`]]);
    expect(warningsOf(r.issues).map((i) => [i.code, i.path])).toEqual([["INPUT_MISSING", `findings/${FILE_BIO}.json`]]);
    expect(r.records).toBeNull();
  });

  it("C10 a post that answers a login wall has no snapshot and fails SEED_SOURCES", async () => {
    const set = edited((s) => {
      const f = s.findings[FILE_PHYS]!;
      f.sources.push({
        id: "s2", kind: "post", title: "SAMPLE: A post on the new structures", publisher: "Wren Placeholder (SAMPLE)", affiliation: "Kestrel College",
        url: POST_URL, doi: null, published_at: "2026-03-10T09:00:00+08:00",
      });
      f.reactions.push({ source_id: "s2", who: "Wren Placeholder (SAMPLE)", affiliation: "Kestrel College", quote: "Seven of the twenty held their shape in my own lab" });
    });
    const w = world(set);
    const r = await verify(w);
    expect(r.ok).toBe(false);
    expect(errorsOf(r.issues).map((i) => [i.code, i.path])).toEqual([["SEED_SOURCES", `findings/${FILE_PHYS}.json: sources[1].url`]]);
    // The wall is kept as no snapshot at all: nothing of it stands in cache/snapshots/.
    expect(fs.existsSync(snapshotFile(w.root, POST_URL))).toBe(false);
  });
});

// ── CATCHUP_SPAN ─────────────────────────────────────────────────────────────────────────────────

/** Renames a finding file of a set, and the refs that name it. */
function rename(set: CatchUpSet, from: string, to: string, first: string): void {
  const f = set.findings[from]!;
  delete set.findings[from];
  f.first_published = first;
  set.findings[to] = f;
  for (const d of [...set.issue.developments, ...set.issue.didnt_hold]) if (d.ref === `cu:${from}`) d.ref = `cu:${to}`;
  for (const l of Object.values(set.learn)) l.based_on = l.based_on.map((r: string) => (r === `cu:${from}` ? `cu:${to}` : r));
  for (const g of Object.values(set.findings)) g.related = g.related.map((r: string) => (r === `cu:${from}` ? `cu:${to}` : r));
}

describe("CATCHUP_SPAN", () => {
  const file = (first: string, ...dates: string[]) => ({ first_published: first, rung_history: [first, ...dates].map((date) => ({ date })) });

  it("C11 a file is in span when its first_published, or a rung entry after its first, is from 2026-01-01 to 2026-12-07", () => {
    for (const first of ["2026-01-01", "2026-06-15", "2026-12-07"]) expect(catchUpSpanIssues(file(first), D), first).toEqual([]);
    // Out of span by first_published, put in span by a later entry (a check, a confirmation or a fall dated in the span).
    expect(catchUpSpanIssues(file("2025-12-20", "2026-02-01"), D)).toEqual([]);
    expect(catchUpSpanIssues(file("2025-12-20", "2025-12-30", "2026-12-07"), D)).toEqual([]);
    // Later entries may follow an entry in span, even past the span, up to the run date.
    expect(catchUpSpanIssues(file("2026-03-02", "2026-12-09"), D)).toEqual([]);
  });

  it("C12 a file with no date in the span fails CATCHUP_SPAN at first_published", () => {
    for (const first of ["2025-12-31", "2026-12-08", "2019-05-01"]) {
      const out = catchUpSpanIssues(file(first), D);
      expect(out.map((i) => [i.code, i.severity, i.path]), first).toEqual([["CATCHUP_SPAN", "error", "first_published"]]);
      expect(out[0]!.message).toContain("2026-01-01 to 2026-12-07");
    }
    // The first entry does not rescue a file: only the entries after it do.
    expect(codes(catchUpSpanIssues(file("2025-12-20", "2025-12-25"), D))).toEqual(["CATCHUP_SPAN"]);
  });

  it("C13 a rung entry dated after the run's date fails, at its own path", () => {
    const out = catchUpSpanIssues(file("2026-03-02", "2026-12-11"), D);
    expect(out.map((i) => [i.code, i.path])).toEqual([["CATCHUP_SPAN", "rung_history[1].date"]]);
    expect(out[0]!.message).toContain("2026-12-11");
    expect(catchUpSpanIssues(file("2026-03-02", "2026-12-10"), D)).toEqual([]);
    expect(catchUpSpanIssues(file("2026-03-02", "2026-12-10"), addDays(D, -1)).map((i) => i.path)).toEqual(["rung_history[1].date"]);
  });

  it("C14 a file out of the span fails --verify with CATCHUP_SPAN alone", async () => {
    const set = edited((s) => {
      rename(s, FILE_BIO, "2025-11-02-01", "2025-11-02");
      const f = s.findings["2025-11-02-01"]!;
      f.rung_history[0].date = "2025-11-02";
      f.sources[0].published_at = "2025-11-02T22:00:00+08:00";
    });
    const w = world(set);
    const r = await verify(w);
    expect(errorsOf(r.issues).map((i) => [i.code, i.path])).toEqual([["CATCHUP_SPAN", "findings/2025-11-02-01.json: first_published"]]);
    expect(r.ok).toBe(false);
    expect(r.records).toBeNull();
  });
});

// ── DUPLICATE ────────────────────────────────────────────────────────────────────────────────────

/** The base world with a stored finding added: a copy of the protein finding (biology) with its own id, and `change` applied. */
function withStored(id: string, change: (f: Record<string, any>) => void): StoredWorld {
  const w = storedWorld();
  const copy = structuredClone(w.findings.find((f) => f.id === "bio-2026-0001")!) as unknown as Record<string, any>;
  copy.id = id;
  change(copy);
  w.findings.push(Finding.parse(copy));
  return w;
}

describe("DUPLICATE, against every stored finding of any age", () => {
  it("C15 a DOI a stored finding already holds fails DUPLICATE", async () => {
    const w = world(catchUpSet(), withStored("bio-2026-0004", (f) => { f.artefacts.doi = [PAPER_DOI]; f.sources[0].doi = PAPER_DOI; }));
    const r = await verify(w);
    expect(r.ok).toBe(false);
    const dup = errorsOf(r.issues).filter((i) => i.code === "DUPLICATE");
    expect(dup.length).toBeGreaterThan(0);
    expect(dup.every((i) => i.path.startsWith(`findings/${FILE_BIO}.json`))).toBe(true);
    expect(dup[0]!.message).toContain("bio-2026-0004");
    // The ids the push gives move on past the stored one.
    expect(dup[0]!.message).not.toContain("new-1");
  });

  it("C16 a title a stored finding of a year ago already holds fails DUPLICATE: the 90-day window of a morning does not apply", async () => {
    const w = world(catchUpSet(), withStored("bio-2025-0001", (f) => {
      f.title = { en: "SAMPLE: A model proposes an antibiotic that works in mice", zh: null };
      f.briefs = ["2025-03-04"];
      f.first_brief = "2025-03-04";
      f.first_published = "2025-03-04";
    }));
    const r = await verify(w);
    const dup = errorsOf(r.issues).filter((i) => i.code === "DUPLICATE");
    expect(dup.map((i) => i.path)).toEqual([`findings/${FILE_BIO}.json: title`]);
    expect(codes(errorsOf(r.issues))).toEqual(["DUPLICATE"]);
  });

  it("C17 a title an earlier file of the same set holds, in the same field, fails DUPLICATE on the later file only", async () => {
    const w = world(edited((s) => {
      // A title is compared within one field: the second file moves into biology and takes the first one's title.
      Object.assign(s.findings[FILE_PHYS]!, { field: "biology", subfield: "proteins", title: s.findings[FILE_BIO]!.title });
    }));
    const r = await verify(w);
    expect(errorsOf(r.issues).map((i) => [i.code, i.path])).toEqual([["DUPLICATE", `findings/${FILE_PHYS}.json: title`]]);
  });

  it("C18 a stored finding that shares nothing with the files is no duplicate", async () => {
    const w = world(catchUpSet(), withStored("bio-2026-0004", () => {}));
    const r = await verify(w);
    expect(errorsOf(r.issues)).toEqual([]);
    // The stored id is taken, so the files take the next two.
    expect([...r.records!.ids.values()]).toEqual(["bio-2026-0005", "phys-2026-0006"]);
  });
});

// ── The new records: the special issue and the Learn piece ───────────────────────────────────────

describe("the new records", () => {
  it("C19 a development order that lets significance rise fails ISSUE_ORDER, with the ids the push would give", async () => {
    const w = world(edited((s) => { s.issue.developments.reverse(); }));
    const r = await verify(w);
    expect(r.ok).toBe(false);
    const e = errorsOf(r.issues);
    expect(e.map((i) => [i.code, i.path])).toEqual([["ISSUE_ORDER", "issue.json: developments[1].significance"]]);
    // The development order gives the ids: the physics preprint is now first.
    expect(e[0]!.message).toContain("bio-2026-0005");
    expect(e[0]!.message).toContain("phys-2026-0004");
  });

  it("C20 didnt_hold that names a development that did not fall fails ISSUE_SECTIONS", async () => {
    const w = world(edited((s) => { s.issue.didnt_hold = [{ ref: `cu:${FILE_BIO}`, text: "The journal posted a notice about the paper." }]; }));
    const r = await verify(w);
    expect(errorsOf(r.issues).map((i) => [i.code, i.path])).toEqual([["ISSUE_SECTIONS", "issue.json: didnt_hold"]]);
  });

  it("C21 a Learn discovery whose first finding is only a preprint fails LEARN_BASIS", async () => {
    const w = world(edited((s) => { s.learn[LEARN_SLUG]!.kind = "discovery"; }));
    const r = await verify(w);
    const basis = errorsOf(r.issues).filter((i) => i.code === "LEARN_BASIS");
    expect(basis.map((i) => i.path)).toEqual([`learn/${LEARN_SLUG}.json: based_on[0]`]);
    expect(basis[0]!.message).toContain("phys-2026-0005");
    expect(basis[0]!.message).toContain("preprint");
  });

  it("C22 a Learn text over its word budget fails WORDS at the file", async () => {
    const long = Array.from({ length: 140 }, () => "A preprint is a paper that has not been reviewed yet.").join(" ");
    const w = world(edited((s) => { s.learn[LEARN_SLUG]!.text += `\n\n${long}`; }));
    const r = await verify(w);
    expect(errorsOf(r.issues).some((i) => i.code === "WORDS" && i.path.includes(LEARN_SLUG))).toBe(true);
    expect(r.ok).toBe(false);
  });

  it("C23 a hype word in the special issue's text fails HYPE_WORDS", async () => {
    const w = world(edited((s) => { s.issue.week += " It is a groundbreaking, revolutionary year."; }));
    const r = await verify(w);
    expect(errorsOf(r.issues).some((i) => i.code === "HYPE_WORDS" && i.path.includes("2026-so-far"))).toBe(true);
  });

  it("C24 the special issue lists a big claim waiting, newest first, and counts it", async () => {
    const w = world(edited((s) => { s.findings[FILE_PHYS]!.big_if_holds = "If it holds, labs could find new materials in weeks, not years."; }));
    const r = await verify(w);
    expect(errorsOf(r.issues)).toEqual([]);
    expect(r.records!.issue.waiting).toEqual(["phys-2026-0005"]);
    expect(r.records!.issue.waiting_total).toBe(1);
  });
});

// ── Refs, JL's decisions and the file forms ──────────────────────────────────────────────────────

describe("refs and decided.md", () => {
  it("C25 a ref that names no file fails SCHEMA at the ref's own path", async () => {
    const set = edited((s) => {
      s.issue.developments[0].ref = "cu:2026-03-03-01";
      s.findings[FILE_PHYS]!.related = ["cu:2026-04-04-01"];
      s.learn[LEARN_SLUG]!.based_on = ["cu:2026-05-05-01"];
      s.issue.didnt_hold = [{ ref: "cu:2026-06-06-01", text: "A notice." }];
      s.issue.learn = "no-such-slug";
    });
    const r = await verify(world(set));
    const e = errorsOf(r.issues);
    expect(new Set(codes(e))).toEqual(new Set(["SCHEMA"]));
    const paths = e.map((i) => i.path);
    expect(paths).toContain("issue.json: developments[0].ref");
    expect(paths).toContain(`findings/${FILE_PHYS}.json: related[0]`);
    expect(paths).toContain(`learn/${LEARN_SLUG}.json: based_on[0]`);
    expect(paths).toContain("issue.json: didnt_hold[0].ref");
    expect(paths).toContain("issue.json: learn");
    // The file the first development used to name is now named by none: every file with an AI role is a development once.
    expect(paths).toContain("issue.json: developments");
    expect(r.records).toBeNull();
  });

  it("C26 a stored finding id is a good ref; one the content folder lacks is not", async () => {
    const ok = await verify(world(edited((s) => { s.findings[FILE_PHYS]!.related = ["math-2026-0002"]; })));
    expect(errorsOf(ok.issues)).toEqual([]);
    const bad = await verify(world(edited((s) => { s.findings[FILE_PHYS]!.related = ["math-2026-0999"]; })));
    expect(errorsOf(bad.issues).map((i) => [i.code, i.path])).toEqual([["SCHEMA", `findings/${FILE_PHYS}.json: related[0]`]]);
  });

  it("C27 a file is named by exactly one development: a second naming fails, and so does a file no development names", async () => {
    const twice = await verify(world(edited((s) => { s.issue.developments.push({ ref: `cu:${FILE_BIO}`, text: "The same paper again." }); })));
    expect(errorsOf(twice.issues).map((i) => [i.code, i.path])).toEqual([["SCHEMA", "issue.json: developments[2].ref"]]);
    const none = await verify(world(edited((s) => { s.issue.developments.pop(); })));
    expect(errorsOf(none.issues).map((i) => [i.code, i.path])).toEqual([["SCHEMA", "issue.json: developments"]]);
  });

  it("C28 under Drop a file with ai.role none fails, and it is never a development or a based_on", async () => {
    const set = edited((s) => {
      const f = s.findings[FILE_PHYS]!;
      f.ai = { role: "none", confidence: null, systems: [], evidence: [] };
      f.explainer.ai_helped = null;
      f.significance = "landmark";
    });
    const r = await verify(world(set));
    const e = errorsOf(r.issues);
    expect(new Set(codes(e))).toEqual(new Set(["SCHEMA"]));
    const paths = e.map((i) => i.path);
    expect(paths).toContain(`findings/${FILE_PHYS}.json: ai.role`);
    expect(e.find((i) => i.path.endsWith("ai.role"))!.message).toContain("decided.md records Drop");
    // It is named by a development and by a Learn piece's based_on, and neither may name it.
    expect(paths).toContain("issue.json: developments[1].ref");
    expect(paths).toContain(`learn/${LEARN_SLUG}.json: based_on[0]`);
  });

  it("C29 under Drop a file with a ledger_frame fails, and a null one passes", async () => {
    // On a file that is not filed as a Landmark the frame entry is the schema's own refusal, whatever decided.md says
    const schema = await verify(world(edited((s) => { s.findings[FILE_BIO]!.ledger_frame = "science-boty-2026"; })));
    const e = errorsOf(schema.issues);
    expect(e.map((i) => [i.code, i.path])).toEqual([["SCHEMA", `findings/${FILE_BIO}.json: ledger_frame`]]);
    expect(e[0]!.message).toContain("not filed as a Landmark");
    // On a Landmark the schema allows it, and decided.md's Drop refuses it
    const drop = parseDecided(decidedText("Drop")).decided;
    const framed = { ...catchUpSet().findings[FILE_PHYS]!, significance: "landmark", ledger_frame: "science-boty-2026" };
    const found = structureIssues({ findings: [{ name: `findings/${FILE_PHYS}.json`, stem: FILE_PHYS, file: framed as never }], learn: [], issue: null }, drop, { findings: [] });
    expect(found.map((i) => i.path)).toEqual([`findings/${FILE_PHYS}.json: ledger_frame`]);
    expect(found[0]!.message).toContain("decided.md records Drop");
    expect((await verify(world())).ok).toBe(true);
  });

  it("C30 a longlist id that decided.md marks Drop, leaves unmarked or lacks fails; so does one used twice", async () => {
    for (const [id, word] of [["L-003", "Drop"], ["L-004", "unmarked"], ["L-099", "no row"]] as const) {
      const r = await verify(world(edited((s) => { s.findings[FILE_BIO]!.longlist_id = id; })));
      const e = errorsOf(r.issues);
      expect(e.map((i) => [i.code, i.path]), id).toEqual([["SCHEMA", `findings/${FILE_BIO}.json: longlist_id`]]);
      expect(e[0]!.message, id).toContain(id);
      if (word === "no row") expect(e[0]!.message).toContain("no row of decided.md");
    }
    const twice = await verify(world(edited((s) => { s.findings[FILE_PHYS]!.longlist_id = "L-001"; })));
    expect(errorsOf(twice.issues).map((i) => [i.code, i.path])).toEqual([["SCHEMA", `findings/${FILE_PHYS}.json: longlist_id`]]);
  });

  it("C31 decided.md missing or unanswered: a missing file fails, a missing answer reads Drop", async () => {
    const w = world();
    fs.rmSync(path.join(w.root, DECIDED_FILE));
    const missing = await verify(w);
    expect(errorsOf(missing.issues).map((i) => [i.code, i.path])).toEqual([["SCHEMA", DECIDED_FILE]]);
    // An unanswered question is Drop: a file with no AI role still fails.
    const set = edited((s) => { s.decided = s.decided.replace(/^Non-AI Landmarks answer:.*\n/m, ""); });
    expect(parseDecided(set.decided).decided.answered).toBe(false);
    expect(parseDecided(set.decided).decided.nonAi).toBe("drop");
    expect((await verify(world(set))).ok).toBe(true);
    expect(parseDecided("Non-AI Landmarks answer: Maybe\n").issues.map((i) => i.code)).toEqual(["SCHEMA"]);
  });
});

describe("parseDecided", () => {
  it("C32 reads the answer and each row's mark from the last cell", () => {
    const { decided, issues } = parseDecided(decidedText("Keep"));
    expect(issues).toEqual([]);
    expect(decided.nonAi).toBe("keep");
    expect(decided.answered).toBe(true);
    expect([...decided.marks]).toEqual([["L-001", "keep"], ["L-002", "keep"], ["L-003", "drop"], ["L-004", "unmarked"]]);
    expect(parseDecided("Non-AI Landmarks answer: drop\n").decided.nonAi).toBe("drop");
    expect(parseDecided("Non-AI Landmarks answer:   KEEP  \n").decided.nonAi).toBe("keep");
    const marked = parseDecided("| L-010 | t | f | r | w | Keep |\n| L-011 | t | f | r | w | Drop |\n| L-012 | t | f | r | w | **Keep** |\n| L-013 | t | f | r | w | Keep? |\nL-014 not a row\n").decided.marks;
    expect([...marked]).toEqual([["L-010", "keep"], ["L-011", "drop"], ["L-012", "keep"], ["L-013", "unmarked"]]);
  });

  it("C33 the real file in docs/reports/catchup/ parses: JL's answer is Drop, and its rows carry marks (the counts are the report's, not pinned here)", () => {
    const { decided, issues } = readDecided(ROOT);
    expect(issues).toEqual([]);
    expect(decided!.nonAi).toBe("drop");
    expect(decided!.answered).toBe(true);
    expect([...decided!.marks.keys()].every((id) => /^L-\d{3}$/.test(id))).toBe(true);
    expect([...decided!.marks.values()].some((m) => m === "keep")).toBe(true);
    // The counts of a table are pinned on a fixture of the same shape, where an edit of the report cannot break them.
    const sample = parseDecided(withFall(catchUpSet()).decided).decided.marks;
    expect([...sample.values()].filter((m) => m === "keep")).toHaveLength(3);
    expect([...sample.values()].filter((m) => m === "drop")).toHaveLength(1);
    expect([...sample.values()].filter((m) => m === "unmarked")).toHaveLength(1);
  });

  it("C34 under Keep a file with no AI role is allowed, and a ledger_frame only on a landmark", () => {
    const keep = parseDecided(decidedText("Keep")).decided;
    const mk = (over: Record<string, unknown>): CatchUpFolder => {
      const none = { ...catchUpSet().findings[FILE_PHYS]!, ai: { role: "none", confidence: null, systems: [], evidence: [] }, significance: "landmark", longlist_id: "L-002", ...over };
      return { findings: [{ name: `findings/${FILE_PHYS}.json`, stem: FILE_PHYS, file: none as never }], learn: [], issue: null };
    };
    expect(structureIssues(mk({}), keep, { findings: [] })).toEqual([]);
    expect(structureIssues(mk({ ledger_frame: "checker:sample" }), keep, { findings: [] })).toEqual([]);
    expect(structureIssues(mk({ ledger_frame: "checker:sample", significance: "major" }), keep, { findings: [] }).map((i) => i.path)).toEqual([`findings/${FILE_PHYS}.json: ledger_frame`]);
    const drop = parseDecided(decidedText("Drop")).decided;
    expect(structureIssues(mk({}), drop, { findings: [] }).map((i) => i.path)).toEqual([`findings/${FILE_PHYS}.json: ai.role`]);
  });
});

describe("reading the folder", () => {
  const read = (set: CatchUpSet, tweak: (dir: string) => void = () => {}) => {
    const w = world(set);
    tweak(w.seed);
    return readCatchUpFiles(w.seed);
  };

  it("C35 reads findings, Learn files and the issue, in file-name order", () => {
    const { folder, issues } = read(catchUpSet());
    expect(issues).toEqual([]);
    expect(folder.findings.map((f) => f.name)).toEqual([`findings/${FILE_BIO}.json`, `findings/${FILE_PHYS}.json`]);
    expect(folder.findings.map((f) => f.stem)).toEqual([FILE_BIO, FILE_PHYS]);
    expect(folder.learn.map((l) => l.slug)).toEqual([LEARN_SLUG]);
    expect(folder.issue!.id).toBe("2026-so-far");
  });

  it("C36 a stray entry, a badly named file, a name that disagrees with first_published and a missing issue are each a SCHEMA issue", () => {
    const r = read(catchUpSet(), (dir) => {
      fs.writeFileSync(path.join(dir, "notes.txt"), "x");
      fs.writeFileSync(path.join(dir, "findings", "draft.json"), "{}");
      fs.writeFileSync(path.join(dir, "findings", "2026-03-10-01.json"), JSON.stringify(catchUpSet().findings[FILE_PHYS]));
      fs.writeFileSync(path.join(dir, "learn", "Not A Slug.json"), "{}");
      fs.rmSync(path.join(dir, "issue.json"));
    });
    expect(new Set(codes(r.issues))).toEqual(new Set(["SCHEMA"]));
    expect(r.issues.map((i) => i.path).sort()).toEqual(["findings/2026-03-10-01.json: first_published", "findings/draft.json", "issue.json", "learn/Not A Slug.json", "notes.txt"]);
  });

  it("C37 a file that is not JSON, an unknown key and an invisible character are SCHEMA issues at the file", () => {
    const set = catchUpSet();
    const r = read(set, (dir) => {
      fs.writeFileSync(path.join(dir, "findings", FILE_BIO + ".json"), "{ not json");
      const extra = { ...set.findings[FILE_PHYS]!, ref: "new-1" };
      fs.writeFileSync(path.join(dir, "findings", FILE_PHYS + ".json"), JSON.stringify(extra));
      fs.writeFileSync(path.join(dir, "learn", `${LEARN_SLUG}.json`), JSON.stringify({ ...set.learn[LEARN_SLUG]!, title: "Why a preprint​ is not yet checked" }));
    });
    expect(r.issues.map((i) => i.code)).toEqual(["SCHEMA", "SCHEMA", "SCHEMA"]);
    expect(r.issues.map((i) => i.path)).toEqual([`findings/${FILE_BIO}.json`, expect.stringContaining(`findings/${FILE_PHYS}.json`), expect.stringContaining(`learn/${LEARN_SLUG}.json`)]);
    expect(r.folder.findings).toEqual([]);
  });

  it("C38 a folder that cannot be read throws InputError, and exit 2 from the command", async () => {
    expect(() => readCatchUpFiles("/no/such/folder/for/catchup")).toThrow(InputError);
    const w = world();
    const r = await run(w, ["--in", "seed/nowhere"]);
    expect(r.code).toBe(2);
    expect(r.errText).toContain("Cannot read the catch-up folder");
  });

  it("C39 a file with an error stops the run before the later checks, so one mistake is told once", async () => {
    const w = world();
    fs.writeFileSync(path.join(w.seed, "findings", `${FILE_PHYS}.json`), "{ broken");
    const r = await verify(w);
    expect(errorsOf(r.issues).map((i) => [i.code, i.path])).toEqual([["SCHEMA", `findings/${FILE_PHYS}.json`]]);
  });
});

// ── Ids, terms and the records ───────────────────────────────────────────────────────────────────

/** The folder of a set, read from disk the way `--verify` reads it. */
function folderOf(set: CatchUpSet = catchUpSet()): CatchUpFolder {
  const r = readCatchUpFiles(world(set).seed);
  expect(r.issues).toEqual([]);
  return r.folder;
}

describe("the ids the push gives", () => {
  it("C40 follow the issue's developments order, then the files no development names, one counter for each year across all fields", () => {
    const set = catchUpSet();
    // A third file with no AI role (Keep's case) in file-name order after the developments; a file of 2025 starts that year's counter.
    set.findings["2025-12-30-01"] = { ...structuredClone(set.findings[FILE_PHYS]!), first_published: "2025-12-30", longlist_id: "L-009" };
    set.findings["2026-01-05-01"] = { ...structuredClone(set.findings[FILE_BIO]!), first_published: "2026-01-05", longlist_id: "L-010" };
    const folder = folderOf(set);
    const plan = planIds(folder, ["math-2026-0002", "bio-2026-0001", "phys-2026-0003", "bio-2024-0099", "garbage"]);
    expect(plan.order).toEqual([FILE_BIO, FILE_PHYS, "2025-12-30-01", "2026-01-05-01"]);
    expect([...plan.ids]).toEqual([[FILE_BIO, "bio-2026-0004"], [FILE_PHYS, "phys-2026-0005"], ["2025-12-30-01", "phys-2025-0001"], ["2026-01-05-01", "bio-2026-0006"]]);
    // The development order, not the file order, gives the ids: reversing it swaps the two.
    const reversed = structuredClone(folder);
    reversed.issue!.developments.reverse();
    expect([...planIds(reversed, []).ids].slice(0, 2)).toEqual([[FILE_PHYS, "phys-2026-0001"], [FILE_BIO, "bio-2026-0002"]]);
  });

  it("C41 a Learn id is the title's, with -2, -3 and on when it is taken", () => {
    const folder = folderOf();
    expect([...planLearnIds(folder.learn, [])]).toEqual([[LEARN_SLUG, LEARN_SLUG]]);
    expect([...planLearnIds(folder.learn, [LEARN_SLUG])]).toEqual([[LEARN_SLUG, `${LEARN_SLUG}-2`]]);
    expect([...planLearnIds(folder.learn, [LEARN_SLUG, `${LEARN_SLUG}-2`])]).toEqual([[LEARN_SLUG, `${LEARN_SLUG}-3`]]);
  });

  it("C42 refs resolve to ids: a cu: ref to the file's id, a stored id to itself", () => {
    const ids = new Map([[FILE_BIO, "bio-2026-0004"]]);
    expect(stemOfRef(`cu:${FILE_BIO}`)).toBe(FILE_BIO);
    expect(stemOfRef("bio-2026-0001")).toBeNull();
    expect(stemOfRef("cu:2026-03-02-00")).toBeNull();
    expect(resolveRef(`cu:${FILE_BIO}`, ids)).toBe("bio-2026-0004");
    expect(resolveRef("math-2026-0002", ids)).toBe("math-2026-0002");
  });

  it("C43 the Learn piece is named in the issue by the id it is given, and a taken id moves it to -2", async () => {
    const w = world(catchUpSet(), (() => {
      const base = storedWorld();
      base.learn.push(LearnPiece.parse({
        schema_version: 1, id: LEARN_SLUG, kind: "concept", title: { en: "Why a preprint is not yet checked", zh: null }, text: { en: "A stored piece.", zh: null }, based_on: [],
        sources: [], terms: [], disclosure: false, published: "2026-11-21", first_used: "2026-11-21", updated: "2026-11-21",
      }));
      return base;
    })());
    const r = await verify(w);
    expect(errorsOf(r.issues)).toEqual([]);
    expect(r.records!.learn.map((p) => p.id)).toEqual([`${LEARN_SLUG}-2`]);
    expect(r.records!.issue.learn).toBe(`${LEARN_SLUG}-2`);
    expect([...r.records!.files.keys()]).toContain(`learn/${LEARN_SLUG}-2.json`);
  });
});

describe("the glossary", () => {
  const ARM = "antimicrobial-resistance";
  const termsOf = (r: Awaited<ReturnType<typeof verify>>) => Object.fromEntries(r.records!.terms.map((t) => [t.id, t]));

  it("C44 a new term is defined by the first file that uses it, with the fields of every file that lists it, in FIELDS order", async () => {
    const r = await verify(world(edited((s) => {
      s.findings[FILE_PHYS]!.terms = [{ new: false, id: ARM }];
      s.findings[FILE_PHYS]!.explainer.could_lead += " The same idea may help in the fight against antimicrobial resistance.";
    })));
    expect(errorsOf(r.issues)).toEqual([]);
    expect(termsOf(r)[ARM]).toMatchObject({ first_finding: "bio-2026-0004", first_learn: null, first_date: D, zh: null, fields: ["physics", "biology"] });
    expect(r.records!.findings.find((f) => f.id === "phys-2026-0005")!.terms).toEqual([ARM]);
  });

  it("C45 a term an earlier file defines may not be listed by a file before it: the order of the ids is the order of definition", async () => {
    const set = edited((s) => {
      s.findings[FILE_PHYS]!.terms = [{ new: false, id: ARM }];
      s.findings[FILE_PHYS]!.explainer.could_lead += " The same idea may help in the fight against antimicrobial resistance.";
      // Rank the physics file first (and give it the larger significance, so ISSUE_ORDER stays quiet): it now comes before the file that defines the term.
      s.findings[FILE_PHYS]!.significance = "landmark";
      s.issue.developments.reverse();
    });
    const r = await verify(world(set));
    const e = errorsOf(r.issues);
    expect(e.length).toBeGreaterThan(0);
    expect(e.every((i) => i.path.startsWith(`findings/${FILE_PHYS}.json`))).toBe(true);
    expect(codes(e)).toContain("TERM_DEFINED");
  });

  it("C46 a term the glossary holds is reused, and no new term or glossary.json is written", async () => {
    const set = edited((s) => {
      s.findings[FILE_BIO]!.terms = [];
      s.findings[FILE_BIO]!.explainer.matters = "Resistant germs make some infections hard to treat, so doctors need new antibiotics. The next step is a safety trial in people.";
      s.findings[FILE_PHYS]!.terms = [{ new: false, id: "lattice" }];
      s.findings[FILE_PHYS]!.explainer.could_lead += " Its first target is a lattice that holds atoms in place.";
    });
    const r = await verify(world(set));
    expect(errorsOf(r.issues)).toEqual([]);
    expect(r.records!.terms).toEqual([]);
    expect(r.records!.findings.map((f) => f.terms)).toEqual([[], ["lattice"]]);
    expect(r.records!.files.has("glossary.json")).toBe(false);
  });

  it("C47 a term id the glossary lacks and no file defines fails", async () => {
    const r = await verify(world(edited((s) => { s.findings[FILE_PHYS]!.terms = [{ new: false, id: "no-such-term" }]; })));
    expect(errorsOf(r.issues).some((i) => i.path.startsWith(`findings/${FILE_PHYS}.json`))).toBe(true);
    expect(r.ok).toBe(false);
    // The draft's own names never reach a reader: the file's name stands in for the draft's finding, and a path inside it reads as the issue's path.
    for (const i of r.issues) {
      expect(i.message).not.toMatch(/new_findings|new-1|\.json\.[a-z]/);
    }
    expect(errorsOf(r.issues).some((i) => i.message.includes(`findings/${FILE_PHYS}.json: terms[0]`))).toBe(true);
  });

  it("C48 a concept card may define a term: first_learn, the fields of the findings it is based on, or every field when it has none", async () => {
    const term = { new: true, term: "preprint server", definition: "A website where authors post papers before a journal has reviewed them." };
    const uses = (s: CatchUpSet): void => { s.learn[LEARN_SLUG]!.text += "\n\nMany authors post a preprint on a preprint server."; };
    const based = await verify(world(edited((s) => { s.learn[LEARN_SLUG]!.terms = [term]; uses(s); })));
    expect(errorsOf(based.issues)).toEqual([]);
    expect(termsOf(based)["preprint-server"]).toMatchObject({ first_finding: null, first_learn: LEARN_SLUG, fields: ["physics"] });
    expect(based.records!.learn[0]!.terms).toEqual(["preprint-server"]);
    const open = await verify(world(edited((s) => { s.learn[LEARN_SLUG]!.terms = [term]; s.learn[LEARN_SLUG]!.based_on = []; uses(s); })));
    expect(errorsOf(open.issues)).toEqual([]);
    expect(termsOf(open)["preprint-server"]!.fields).toHaveLength(7);
  });

  it("C48b a concept card follows the same term rules as a finding: an unknown id and a term already defined both fail", async () => {
    const unknown = await verify(world(edited((s) => { s.learn[LEARN_SLUG]!.terms = [{ new: false, id: "no-such-term" }]; })));
    expect(errorsOf(unknown.issues).map((i) => [i.code, i.path])).toEqual([["TERM_DEFINED", `learn/${LEARN_SLUG}.json: terms[0]`]]);
    const inGlossary = await verify(world(edited((s) => { s.learn[LEARN_SLUG]!.terms = [{ new: true, term: "lattice", definition: "A grid of light that holds atoms in place." }]; })));
    expect(errorsOf(inGlossary.issues).map((i) => [i.code, i.path])).toEqual([["TERM_DEFINED", `learn/${LEARN_SLUG}.json: terms[0]`]]);
    expect(errorsOf(inGlossary.issues)[0]!.message).toContain("already in the glossary");
    const byFile = await verify(world(edited((s) => { s.learn[LEARN_SLUG]!.terms = [{ new: true, term: "antimicrobial resistance", definition: "Germs that survive medicines." }]; })));
    expect(errorsOf(byFile.issues).map((i) => i.path)).toEqual([`learn/${LEARN_SLUG}.json: terms[0]`]);
    expect(errorsOf(byFile.issues)[0]!.message).toContain("defined by a catch-up file");
    // A card may list a term a file of the set defines.
    const listed = await verify(world(edited((s) => { s.learn[LEARN_SLUG]!.terms = [{ new: false, id: ARM }]; s.learn[LEARN_SLUG]!.text += "\n\nSome claims, such as one on antimicrobial resistance, are only claims for a long time."; })));
    expect(errorsOf(listed.issues)).toEqual([]);
    expect(listed.records!.learn[0]!.terms).toEqual([ARM]);
    // Listing a term adds no field to it: only the findings that use a term give its fields.
    expect(termsOf(listed)[ARM]!.fields).toEqual(["biology"]);
  });

  it("C49 the glossary is printed as the morning's writer prints it: a stored term gains first_learn, read through its default (SPEC §4.1, rows 538 and 620)", async () => {
    const w = world();
    const file = path.join(w.content, "glossary.json");
    const g = JSON.parse(fs.readFileSync(file, "utf8")) as { terms: Record<string, unknown>[] };
    for (const t of g.terms) delete t.first_learn;
    fs.writeFileSync(file, `${JSON.stringify(g, null, 2)}\n`);
    const r = await verify(w);
    expect(errorsOf(r.issues)).toEqual([]);
    const text = JSON.parse(r.records!.files.get("glossary.json")!) as { terms: Record<string, unknown>[] };
    const by = Object.fromEntries(text.terms.map((t) => [t.id as string, t]));
    // The stored file had no first_learn on any term; the file the push writes has it on every one, null where a finding defined the term, in the schema's key order.
    for (const id of [ARM, "lattice", "proof-assistant", "protein-folding"]) expect(by[id]!.first_learn, id).toBeNull();
    expect(text.terms.map((t) => t.id)).toEqual([ARM, "lattice", "proof-assistant", "protein-folding"]);
    expect(Object.keys(by["lattice"]!)).toEqual(["id", "en", "zh", "fields", "first_finding", "first_learn", "first_date"]);
    expect(r.records!.files.get("glossary.json")).toBe(jsonText(GlossaryFile.parse(JSON.parse(r.records!.files.get("glossary.json")!)), GlossaryFile));
  });
});

describe("the records", () => {
  it("C49b the glossary text of the real content is the morning's printing of it: every stored term, each with its first_learn, and nothing else changed", () => {
    const stored = readStored(path.join(ROOT, "content"));
    expect(stored.terms.length).toBeGreaterThan(0);
    const text = glossaryText(stored.terms);
    expect(text).toBe(jsonText({ schema_version: 1, terms: stored.terms }, GlossaryFile));
    const printed = (JSON.parse(text) as { terms: Record<string, unknown>[] }).terms;
    for (const t of printed) expect(Object.hasOwn(t, "first_learn"), String(t.id)).toBe(true);
    // Read back, the file holds the stored terms and no other: only the key is printed that a stored term lacked.
    expect(GlossaryFile.parse(JSON.parse(text)).terms).toEqual(stored.terms);
    const raw = (JSON.parse(fs.readFileSync(path.join(ROOT, "content", "glossary.json"), "utf8")) as { terms: Record<string, unknown>[] }).terms;
    expect(printed.map((t) => { const { first_learn: _l, ...rest } = t; return rest; })).toEqual(raw.map((t) => { const { first_learn: _l, ...rest } = t; return rest; }));
  });

  it("C50 are deterministic: two builds of the same files are the same text, and nothing the build reads is changed", async () => {
    const w = world();
    const a = await verify(w);
    const b = await verify(w);
    expect([...a.records!.files]).toEqual([...b.records!.files]);
    expect(a.records!.issue).toEqual(b.records!.issue);
    // A later stamp changes only the dates and the stamp fields.
    const later = await verify(w, { stamp: { ...STAMP, date: "2026-12-11", publishedAt: "2026-12-11T06:00:00+08:00" } });
    expect(later.records!.issue.date).toBe("2026-12-11");
    expect(later.records!.findings[0]!.updated).toBe("2026-12-11");
    expect(a.records!.findings[0]!.updated).toBe(D);
  });

  it("C51 a finding is stored as the spec says: catch_up, depth item, no brief, recorded and added on the push date, English only", async () => {
    const r = await verify(world());
    const f = r.records!.findings[0]!;
    expect(f).toMatchObject({
      id: "bio-2026-0004", catch_up: true, depth: "item", history: false, first_brief: null, briefs: [], applications: [], since_then: [], ledger_frame: null,
      updated: D, rung: "checked", first_published: "2026-03-02", disclosure: false, title: { zh: null }, terms: ["antimicrobial-resistance"],
    });
    expect(f.rung_history).toEqual([{ rung: "checked", date: "2026-03-02", recorded: D, source_id: "s1", route: "peer_review", checks: [], by: "catch_up", note: null }]);
    expect(f.sources[0]).toMatchObject({ seen_as: "fetched", added: D });
    expect(Object.hasOwn(f, "longlist_id")).toBe(false);
  });

  it("C52 the special issue is as the spec says, with its provenance from the stamp and the newest metrics file", async () => {
    const r = await verify(world());
    const i = r.records!.issue;
    expect(i).toMatchObject({
      id: "2026-so-far", format: "special", date: D, covers: { from: "2026-01-01", to: "2026-12-07" }, languages: { en: true, zh: false }, late: false, ladder: [], waiting: [],
      waiting_total: 0, learn: LEARN_SLUG, didnt_hold: [], disclosure: [], published_at: STAMP.publishedAt,
      provenance: { run_id: "20261210-060000", code_commit: CODE_COMMIT, data_cutoff: "2026-11-15" }, trend: { chart: "pace", metrics_file: "metrics/2026-11-20.json" },
      computed: { development_count: 2 },
    });
    expect(i.developments.map((d) => [d.finding_id, d.field, d.significance, d.rung, d.route])).toEqual([
      ["bio-2026-0004", "biology", "major", "checked", "peer_review"], ["phys-2026-0005", "physics", "notable", "preprint", null],
    ]);
    expect(i.status_note?.en).toContain("English-only");
    expect(i.week.zh).toBeNull();
  });

  it("C52b disclosure follows the text: a finding that names Claude, the issue's own words and a Learn piece that names Anthropic", async () => {
    const plain = await verify(world());
    expect(plain.records!.findings.map((f) => f.disclosure)).toEqual([false, false]);
    expect(plain.records!.learn[0]!.disclosure).toBe(false);
    const set = edited((s) => {
      s.findings[FILE_BIO]!.explainer.background += " Some labs use Claude to rank molecules.";
      s.issue.week += " Anthropic is named once in this issue.";
      s.issue.trend.text += " Anthropic is named here too.";
      s.learn[LEARN_SLUG]!.text += "\n\nAnthropic publishes notes on how its models are tested.";
    });
    const r = await verify(world(set));
    expect(errorsOf(r.issues)).toEqual([]);
    expect(r.records!.findings.map((f) => f.disclosure)).toEqual([true, false]);
    // The paths of the issue are its week, then each development (its own words or its finding's disclosure), then its trend, then each didnt_hold, in that order.
    expect(r.records!.issue.disclosure).toEqual(["week", "developments.0", "trend"]);
    expect(r.records!.learn[0]!.disclosure).toBe(true);
  });

  it("C52d first_used is the push day for the piece the issue names and null for every other piece", async () => {
    const other = "a-second-note-on-a-preprint";
    const set = edited((s) => {
      const copy = structuredClone(s.learn[LEARN_SLUG]!);
      copy.title = "A second note on a preprint";
      s.learn[other] = copy;
      s.issue.learn = other;
    });
    const r = await verify(world(set));
    expect(errorsOf(r.issues)).toEqual([]);
    const byId = new Map(r.records!.learn.map((p) => [p.id, p]));
    expect(byId.get(r.records!.learnIds.get(other)!)!.first_used).toBe(D);
    expect(byId.get(r.records!.learnIds.get(LEARN_SLUG)!)!.first_used).toBeNull();
    // The archive index says the same.
    const used = new Map(r.records!.archive.learn.map((x) => [x.id, x.first_used]));
    expect(used.get(r.records!.learnIds.get(other)!)).toBe(D);
    expect(used.get(r.records!.learnIds.get(LEARN_SLUG)!)).toBeNull();
  });

  it("C52e a Learn piece's disclosure follows the finding it is based on, and only that finding", async () => {
    // The piece is based on the physics file. The biology file naming Claude changes nothing for it; the physics file naming Claude does.
    const other = edited((s) => { s.findings[FILE_BIO]!.explainer.background += " Some labs use Claude to rank molecules."; });
    const a = await verify(world(other));
    expect(errorsOf(a.issues)).toEqual([]);
    expect(a.records!.findings.map((f) => f.disclosure)).toEqual([true, false]);
    expect(a.records!.learn[0]!.disclosure).toBe(false);
    const based = edited((s) => { s.findings[FILE_PHYS]!.explainer.background += " Some labs use Claude to rank molecules."; });
    const b = await verify(world(based));
    expect(errorsOf(b.issues)).toEqual([]);
    expect(b.records!.findings.map((f) => f.disclosure)).toEqual([false, true]);
    expect(b.records!.learn[0]!.disclosure).toBe(true);
  });

  it("C52c a figure, a note on a rung entry and a check become the stored forms: English only, the other language null", () => {
    const f = catchUpSet().findings[FILE_BIO]!;
    f.figure = {
      source_id: "s1", image_url: "https://media.springernature.com/ut-sample/catchup-figure-1.png", licence: "CC-BY-4.0",
      licence_quote: "This article is licensed under a Creative Commons Attribution 4.0 International License", credit: "Figure 1 from the Verran Research team (SAMPLE), CC BY 4.0",
      alt: "A plate with the infection on one side and a clear patch on the other.",
    };
    f.rung_history[0].note = "The journal published it after peer review.";
    const item = { name: `findings/${FILE_BIO}.json`, stem: FILE_BIO, file: f as never };
    const built = catchUpFindingOf(item, "bio-2026-0004", [], STAMP, config);
    expect(built.figure).toMatchObject({ source_id: "s1", alt: { en: "A plate with the infection on one side and a clear patch on the other.", zh: null } });
    expect(built.rung_history[0]!.note).toEqual({ en: "The journal published it after peer review.", zh: null });
  });

  it("C53 the archive index lists the issue and the Learn piece, and each new address with its ids and the hash of its page", async () => {
    const r = await verify(world());
    const a = r.records!.archive;
    expect(a.issues.map((x) => x.id)).toContain("2026-so-far");
    expect(a.learn.map((x) => x.id)).toEqual([LEARN_SLUG]);
    expect(a.learn[0]).toMatchObject({ kind: "concept", published: D, first_used: D, corrected: false });
    const entry = a.urls[PREPRINT_URL]!;
    expect(entry).toMatchObject({ first_cited: D, refs: ["phys-2026-0005", `learn/${LEARN_SLUG}`], last_check: null });
    expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(entry.hashed_at).not.toBeNull();
    expect(a.urls[PAPER_URL]!.refs).toEqual(["bio-2026-0004"]);
    // The keys stay in code-unit order and the stored addresses stay where they were.
    expect(Object.keys(a.urls)).toEqual([...Object.keys(a.urls)].sort());
  });

  it("C54 an address the index already holds keeps its first_cited and its hash, and gains the new ids; without --verify a new one has no hash", async () => {
    const base = storedWorld();
    base.archive.urls[PREPRINT_URL] = { first_cited: "2026-02-01", refs: ["bio-2026-0001"], sha256: null, hashed_at: null, last_check: null };
    base.archive.urls = Object.fromEntries(Object.entries(base.archive.urls).sort(([x], [y]) => (x < y ? -1 : 1)));
    const w = world(catchUpSet(), base);
    const r = await verify(w);
    expect(r.records!.archive.urls[PREPRINT_URL]).toEqual({
      first_cited: "2026-02-01", refs: ["bio-2026-0001", "phys-2026-0005", `learn/${LEARN_SLUG}`], sha256: null, hashed_at: null, last_check: null,
    });
    const quick = await verify(w, { verify: false });
    expect(quick.records!.archive.urls[PAPER_URL]).toMatchObject({ first_cited: D, sha256: null, hashed_at: null });
  });
});

// ── The stamp and the helpers ────────────────────────────────────────────────────────────────────

describe("the stamp", () => {
  it("C55 a dry run's stamp is fixed by the date and the checkout; a push's is the Taipei time of its start", () => {
    expect(STAMP).toEqual({ date: D, publishedAt: `${D}T${DRY_RUN_TIME}+08:00`, runId: "20261210-060000", codeCommit: CODE_COMMIT });
    expect(dryRunStamp(D, "not a commit").codeCommit).toBe("0".repeat(40));
    expect(liveStamp(new Date("2026-12-10T02:03:04Z"), CODE_COMMIT)).toEqual({ date: D, publishedAt: `${D}T10:03:04+08:00`, runId: "20261210-100304", codeCommit: CODE_COMMIT });
    // After 16:00 UTC it is already the next day in Taipei.
    expect(liveStamp(new Date("2026-12-10T17:30:00Z"), CODE_COMMIT)).toMatchObject({ date: "2026-12-11", publishedAt: "2026-12-11T01:30:00+08:00", runId: "20261211-013000" });
  });

  it("C56 headCommit is the checkout's HEAD, and 40 zeros where there is no checkout", () => {
    expect(headCommit(ROOT)).toMatch(/^[0-9a-f]{40}$/);
    expect(headCommit(os.tmpdir())).toBe("0".repeat(40));
  });

  it("C57 newestMetrics is the newest file on or before the date, with its data cutoff", () => {
    const w = world();
    expect(newestMetrics(w.content, D)).toEqual({ file: "metrics/2026-11-20.json", dataCutoff: "2026-11-15" });
    expect(newestMetrics(w.content, "2026-11-19")).toEqual({ file: "metrics/2026-11-19.json", dataCutoff: "2026-11-15" });
    expect(newestMetrics(w.content, "2026-11-17")).toBeNull();
    expect(newestMetrics(path.join(w.root, "nowhere"), D)).toBeNull();
  });

  it("C58 a content folder with no metrics file, or one that already holds the special issue, fails", async () => {
    const none = world();
    fs.rmSync(path.join(none.content, "metrics"), { recursive: true });
    expect(errorsOf((await verify(none)).issues).map((i) => [i.code, i.path])).toEqual([["SCHEMA", "(metrics)"]]);
    const held = world();
    fs.mkdirSync(path.join(held.content, "issues"), { recursive: true });
    fs.copyFileSync(path.join(ROOT, "fixtures", "site-content", "issues", "2026-so-far.json"), path.join(held.content, "issues", "2026-so-far.json"));
    const r = await verify(held);
    expect(errorsOf(r.issues).map((i) => [i.code, i.path])).toEqual([["SCHEMA", "issues/2026-so-far.json"]]);
    expect(r.issues[0]!.message).toContain("publishes once");
  });
});

// ── The command: arguments, hours, the lock ──────────────────────────────────────────────────────

describe("the command line", () => {
  it("C59 parse reads every flag, and a mistake is a usage error", () => {
    expect(parse(["--in", "seed/catchup"])).toEqual({ inDir: "seed/catchup", verify: false, dryRun: false, push: false, date: null, json: false });
    expect(parse(["--in", "x", "--verify", "--dry-run", "--date", "2026-12-10", "--json"])).toEqual({ inDir: "x", verify: true, dryRun: true, push: false, date: "2026-12-10", json: true });
    expect(parse(["--in", "x", "--verify", "--push", "--json"])).toEqual({ inDir: "x", verify: true, dryRun: false, push: true, date: null, json: true });
    for (const bad of [[], ["--verify"], ["--in"], ["--in", ""], ["--in", "x", "--in", "y"], ["--in", "x", "--verify", "--verify"], ["--in", "x", "extra"], ["--in", "x", "--date", "2026-13-40"],
      ["--in", "x", "--date", ""], ["--in", "x", "--out", "y"]]) {
      expect(() => parse(bad), bad.join(" ")).toThrow();
    }
    expect(() => parse(["--in", "x", "--date", "tomorrow"])).toThrow(UsageError);
  });

  it("C60 a usage error is exit 2 with the usage text, and nothing is read", async () => {
    const w = world();
    const c = counting();
    for (const argv of [[], ["--in", "seed/catchup", "--bogus"], ["--in", "seed/catchup", "--date", "2026-02-30"]]) {
      const r = await run(w, argv, { fetch: c.fn });
      expect(r.code, argv.join(" ")).toBe(2);
      expect(r.errText).toContain("Usage: npm run catchup");
    }
    expect(c.urls).toEqual([]);
  });

  it("C61 --push without --verify, with --dry-run or with --date is a usage error (exit 2): nothing is read, locked or written (the push's own cases are in tests/catchup-push.test.ts)", async () => {
    const w = world();
    const c = counting();
    for (const argv of [["--in", "seed/catchup", "--push"], ["--in", "seed/catchup", "--verify", "--push", "--dry-run"], ["--in", "seed/catchup", "--verify", "--push", "--date", D]]) {
      const r = await run(w, argv, { fetch: c.fn });
      expect(r.code, argv.join(" ")).toBe(2);
      expect(r.errText).toContain("Usage: npm run catchup");
    }
    expect(c.urls).toEqual([]);
    expect(fs.existsSync(path.join(w.root, "logs"))).toBe(false);
  });

  it("C62 a valid set without --verify prints its summary and the warning, and exits 0", async () => {
    const w = world();
    const c = counting();
    const r = await run(w, ["--in", "seed/catchup", "--date", D], { fetch: c.fn });
    expect(r.code).toBe(0);
    expect(c.urls).toEqual([]);
    expect(r.out[0]).toMatch(/^warning INPUT_MISSING \(verify\): Without --verify no page is read/);
    expect(r.out.at(-1)).toBe("Valid: 2 findings, 1 Learn piece, 1 new term, the special issue (133 words) (no page was read).");
  });

  it("C63 --verify prints the summary without the 'no page' note, and an invalid set prints each issue as a line", async () => {
    const ok = await run(world(), ["--in", "seed/catchup", "--verify", "--date", D]);
    expect(ok.out).toEqual(["Valid: 2 findings, 1 Learn piece, 1 new term, the special issue (133 words)."]);
    const bad = await run(world(edited((s) => { s.issue.developments.reverse(); })), ["--in", "seed/catchup", "--verify", "--date", D]);
    expect(bad.code).toBe(1);
    expect(bad.out[0]).toMatch(/^ERROR ISSUE_ORDER issue\.json: developments\[1\]\.significance: /);
    expect(bad.out.at(-1)).toBe("1 error: nothing was written.");
  });

  it("C64 the date defaults to today in Taipei, and --date overrides it", async () => {
    const w = world();
    const r = await run(w, ["--in", "seed/catchup", "--dry-run", "--json"], { now: testClock(Date.parse("2026-12-10T10:00:00+08:00")) });
    expect(JSON.parse(r.text).date).toBe("2026-12-10");
    const o = await run(w, ["--in", "seed/catchup", "--dry-run", "--json", "--date", "2026-12-12"], { now: testClock(Date.parse("2026-12-10T10:00:00+08:00")) });
    expect(JSON.parse(o.text).date).toBe("2026-12-12");
  });
});

describe("the hours and the lock", () => {
  const verifyArgs = ["--in", "seed/catchup", "--verify", "--date", D];
  const lockFile = (w: World): string => path.join(w.root, "logs", ".lock");

  it("C65 inHours: from 05:30, and until 01:40 the next day", () => {
    expect(HOURS).toEqual({ from: "05:30", until: "01:40" });
    for (const t of ["05:30", "05:31", "12:00", "23:59", "00:00", "00:30", "01:39", "01:40"]) expect(inHours(t), t).toBe(true);
    for (const t of ["01:41", "02:00", "03:00", "03:15", "04:30", "05:00", "05:29"]) expect(inHours(t), t).toBe(false);
  });

  it("C66 --verify and --dry-run are refused with exit 1 from 01:41 to 05:29, and nothing is read or written", async () => {
    for (const hhmm of ["01:41", "03:15", "04:30", "05:29"]) {
      for (const flag of ["--verify", "--dry-run"]) {
        const w = world();
        const c = counting();
        const r = await run(w, ["--in", "seed/catchup", flag, "--date", D], { now: testClock(AT(hhmm)), fetch: c.fn });
        expect(r.code, `${hhmm} ${flag}`).toBe(1);
        expect(r.text).toContain(`REFUSED It is ${hhmm} Taipei`);
        expect(r.text).toContain("from 05:30 and by 01:40");
        expect(c.urls).toEqual([]);
        expect(fs.existsSync(path.join(w.root, "logs"))).toBe(false);
        expect(fs.existsSync(path.join(w.root, DRY_RUN_DIR))).toBe(false);
      }
    }
  });

  it("C67 and allowed at 05:30, at 01:40 and in the evening", async () => {
    for (const hhmm of ["05:30", "10:00", "23:00", "01:40"]) {
      const r = await run(world(), [...verifyArgs, "--dry-run"], { now: testClock(AT(hhmm)) });
      expect(r.code, `${hhmm}: ${r.text}`).toBe(0);
    }
  });

  it("C68 a plain check, which reads no page and writes nothing, runs at any hour", async () => {
    const r = await run(world(), ["--in", "seed/catchup", "--date", D], { now: testClock(AT("03:15")) });
    expect(r.code).toBe(0);
  });

  it("C69 a refusal under --json is a JSON object with the reason", async () => {
    const r = await run(world(), [...verifyArgs, "--json"], { now: testClock(AT("04:00")) });
    expect(r.code).toBe(1);
    expect(JSON.parse(r.text)).toEqual({ ok: false, refused: expect.stringContaining("It is 04:00 Taipei") });
  });

  it("C70 while a run holds logs/.lock nothing is read or written, and the lock is left to its holder", async () => {
    const w = world();
    expect(acquireLock(lockFile(w), AT("10:00")).acquired).toBe(true);
    try {
      const c = counting();
      const r = await run(w, [...verifyArgs, "--dry-run"], { fetch: c.fn });
      expect(r.code).toBe(1);
      expect(r.text).toMatch(/REFUSED The run lock logs\/\.lock is held \(pid \d+ since /);
      expect(c.urls).toEqual([]);
      expect(fs.existsSync(path.join(w.root, DRY_RUN_DIR))).toBe(false);
      expect(fs.existsSync(lockFile(w))).toBe(true);
    } finally {
      releaseLock(lockFile(w));
    }
  });

  it("C71 the command takes the lock for its own run and frees it after: on success, on an invalid set and on an input it cannot read", async () => {
    for (const [set, argv, code] of [
      [catchUpSet(), [...verifyArgs, "--dry-run"], 0],
      [edited((s) => { s.issue.developments.reverse(); }), verifyArgs, 1],
      [catchUpSet(), ["--in", "seed/nowhere", "--verify", "--date", D], 2],
    ] as const) {
      const w = world(set);
      const seen: boolean[] = [];
      const r = await run(w, [...argv], { fetch: (async (url: string, options?: FetchOptions) => { seen.push(fs.existsSync(lockFile(w))); return fetchFeed(url, options); }) as typeof fetchFeed });
      expect(r.code, r.text + r.errText).toBe(code);
      expect(fs.existsSync(lockFile(w))).toBe(false);
      if (code === 0) expect(seen.length).toBeGreaterThan(0);
      expect(seen.every(Boolean)).toBe(true);
    }
  });

  it("C72 a stale lock (its holder is gone) is replaced", async () => {
    const w = world();
    fs.mkdirSync(path.dirname(lockFile(w)), { recursive: true });
    fs.writeFileSync(lockFile(w), JSON.stringify({ pid: 2 ** 22 + 12345, started: new Date(AT("09:00")).toISOString() }));
    const r = await run(w, verifyArgs);
    expect(r.code, r.text).toBe(0);
    expect(fs.existsSync(lockFile(w))).toBe(false);
  });
});

// ── The Learn pieces' own sources and terms (SPEC §4.12 "The new records under the other codes") ───

describe("a Learn piece's own sources", () => {
  const learnAt = (k: number): string => `learn/${LEARN_SLUG}.json: sources[${k}].url`;
  const source = (id: string, kind: string, url: string, over: Record<string, unknown> = {}) => ({
    id, kind, title: "SAMPLE: a page the card cites", publisher: "PLOS ONE", affiliation: null, url, doi: null, published_at: "2026-03-02T22:00:00+08:00", ...over,
  });
  const withSources = (...sources: Record<string, unknown>[]) => edited((s) => { s.learn[LEARN_SLUG]!.sources = sources; });

  it("L1 a source that answers 404 fails SEED_SOURCES at the piece, and the control with a page that answers passes", async () => {
    const control = await verify(world(withSources(source("l1", "paper", PAPER_URL))));
    expect(errorsOf(control.issues)).toEqual([]);
    const set = withSources(source("l1", "paper", MISSING_URL));
    const r = await verify(world(set));
    expect(errorsOf(r.issues).map((i) => [i.code, i.path])).toEqual([["SEED_SOURCES", learnAt(0)]]);
    expect(r.records).toBeNull();
    // Without --verify no page is read: the warning of C8 says so, and no source is judged on a page.
    const quick = await verify(world(set), { verify: false });
    expect(errorsOf(quick.issues)).toEqual([]);
  });

  it("L2 a press page fails PRIMARY_ONLY at the piece, with and without --verify", async () => {
    const set = withSources(source("l1", "paper", "https://www.nytimes.com/2026/03/09/science/new-structures.html"));
    for (const verifyPages of [true, false]) {
      const r = await verify(world(set), { verify: verifyPages });
      expect(errorsOf(r.issues).map((i) => [i.code, i.path]), String(verifyPages)).toEqual([["PRIMARY_ONLY", learnAt(0)]]);
    }
  });

  it("L3 an http address, a redirect link and a user name in the address fail SOURCE_URL; a link shortener fails BLOCKED_HOST", async () => {
    for (const [url, code, text] of [
      [PAPER_URL.replace("https://", "http://"), "SOURCE_URL", "uses http"],
      ["https://l.facebook.com/l.php?u=abc123", "SOURCE_URL", "redirect link"],
      [`https://reader:secret@${PAPER_URL.slice("https://".length)}`, "SOURCE_URL", "user name or password"],
      ["https://t.co/abc123", "BLOCKED_HOST", "blocked list"],
    ] as const) {
      const r = await verify(world(withSources(source("l1", "paper", url))), { verify: false });
      const e = errorsOf(r.issues);
      expect(e.map((i) => [i.code, i.path]), url).toEqual([[code, learnAt(0)]]);
      expect(e[0]!.message, url).toContain(text);
    }
  });

  it("L4 ids with a gap fail SOURCE_IDS at the first id out of place, and l1, l2 pass", async () => {
    const gap = await verify(world(withSources(source("l1", "preprint", PREPRINT_URL), source("l5", "paper", PAPER_URL))));
    expect(errorsOf(gap.issues).map((i) => [i.code, i.path])).toEqual([["SOURCE_IDS", `learn/${LEARN_SLUG}.json: sources[1].id`]]);
    const ok = await verify(world(withSources(source("l1", "preprint", PREPRINT_URL), source("l2", "paper", PAPER_URL))));
    expect(errorsOf(ok.issues)).toEqual([]);
    expect(ok.records!.learn[0]!.sources.map((s) => s.id)).toEqual(["l1", "l2"]);
  });

  it("L5 the same page twice fails SOURCE_URL on the second, though a finding may cite the page the piece cites", async () => {
    const twice = await verify(world(withSources(source("l1", "preprint", PREPRINT_URL), source("l2", "preprint", `${PREPRINT_URL}?utm_source=x`))), { verify: false });
    expect(errorsOf(twice.issues).map((i) => [i.code, i.path])).toEqual([["SOURCE_URL", learnAt(1)]]);
    expect(errorsOf(twice.issues)[0]!.message).toContain("same URL as l1");
    // The control is the valid set: its card and the physics file both cite the arXiv page.
    expect(errorsOf((await verify(world())).issues)).toEqual([]);
  });

  it("L6 a retraction notice cited as a paper fails PRIMARY_ONLY's type check with --verify, and passes as a notice", async () => {
    const asPaper = await verify(world(withSources(source("l1", "paper", FALL_NOTICE_URL))));
    expect(errorsOf(asPaper.issues).map((i) => [i.code, i.path])).toEqual([["PRIMARY_ONLY", learnAt(0)]]);
    // The URL test alone cannot tell: without --verify no page is read, so no type is known.
    expect(errorsOf((await verify(world(withSources(source("l1", "paper", FALL_NOTICE_URL))), { verify: false })).issues)).toEqual([]);
    const asNotice = await verify(world(withSources(source("l1", "notice", FALL_NOTICE_URL))));
    expect(errorsOf(asNotice.issues)).toEqual([]);
  });

  it("L7 a post that answers a login wall fails SEED_SOURCES at the piece", async () => {
    const post = source("l2", "post", POST_URL, { publisher: "Wren Placeholder (SAMPLE)", affiliation: "Kestrel College", published_at: "2026-03-10T09:00:00+08:00" });
    const r = await verify(world(withSources(source("l1", "preprint", PREPRINT_URL), post)));
    expect(errorsOf(r.issues).map((i) => [i.code, i.path])).toEqual([["SEED_SOURCES", learnAt(1)]]);
    expect(fs.existsSync(snapshotFile(w0(), POST_URL))).toBe(false);
  });

  it("L8 a source with a page snapshot gives its address a hash in the archive, so a fetched source is never stored with no hash", async () => {
    const r = await verify(world(withSources(source("l1", "preprint", PREPRINT_URL), source("l2", "paper", PAPER_URL))));
    expect(errorsOf(r.issues)).toEqual([]);
    const urls = r.records!.archive.urls;
    for (const url of [PREPRINT_URL, PAPER_URL]) {
      expect(urls[url]!.sha256, url).toMatch(/^[0-9a-f]{64}$/);
      expect(urls[url]!.refs.some((x) => x === `learn/${LEARN_SLUG}`), url).toBe(true);
    }
  });
});

/** A root path the L7 check of "no snapshot kept" reads from: the last world a test made. */
function w0(): string {
  return roots.at(-1)!;
}

describe("TERM_DEFINED on a Learn piece", () => {
  const term = (name: string, definition = "A plain definition."): { new: true; term: string; definition: string } => ({ new: true, term: name, definition });
  const text = (s: CatchUpSet): string => s.learn[LEARN_SLUG]!.text;

  it("L9 a listed term that the text never uses fails at the term, and passes once the text uses it", async () => {
    const unused = await verify(world(edited((s) => { s.learn[LEARN_SLUG]!.terms = [term("preprint server")]; })));
    expect(errorsOf(unused.issues).map((i) => [i.code, i.path])).toEqual([["TERM_DEFINED", `learn/${LEARN_SLUG}.json: terms[0]`]]);
    expect(errorsOf(unused.issues)[0]!.message).toContain("never uses it");
    const used = await verify(world(edited((s) => { s.learn[LEARN_SLUG]!.terms = [term("preprint server")]; s.learn[LEARN_SLUG]!.text += "\n\nA preprint server is where authors post."; })));
    expect(errorsOf(used.issues)).toEqual([]);
  });

  it("L10 a jargon word the text uses without listing it fails at the text, and passes once it is listed", async () => {
    const more = (s: CatchUpSet): void => { s.learn[LEARN_SLUG]!.text += "\n\nA lattice is a regular grid of points."; };
    const bare = await verify(world(edited(more)));
    const e = errorsOf(bare.issues);
    expect(e.map((i) => [i.code, i.path])).toEqual([["TERM_DEFINED", `learn/${LEARN_SLUG}.json: text`]]);
    expect(e[0]!.message).toContain('"lattice"');
    // `lattice` is in the stored glossary: listing its id is enough.
    const listed = await verify(world(edited((s) => { more(s); s.learn[LEARN_SLUG]!.terms = [{ new: false, id: "lattice" }]; })));
    expect(errorsOf(listed.issues)).toEqual([]);
    // A new term of the card's own passes too.
    const own = await verify(world(edited((s) => { more(s); s.learn[LEARN_SLUG]!.terms = [term("lattice", "A regular grid of points.")]; })));
    expect(errorsOf(own.issues).map((i) => i.code)).toEqual(["TERM_DEFINED"]);
    expect(errorsOf(own.issues)[0]!.message).toContain("already in the glossary");
  });

  it("L11 a new term's definition that uses a jargon word no term defines fails at the definition, and passes when the card lists that word", async () => {
    const extra = (s: CatchUpSet, definition: string): void => {
      s.learn[LEARN_SLUG]!.text += "\n\nA preprint server is where authors post.";
      s.learn[LEARN_SLUG]!.terms = [term("preprint server", definition)];
    };
    const bad = await verify(world(edited((s) => { extra(s, "A server that holds a manifold of papers."); })));
    const e = errorsOf(bad.issues);
    expect(e.map((i) => [i.code, i.path])).toEqual([["TERM_DEFINED", `learn/${LEARN_SLUG}.json: terms[0].definition`]]);
    expect(e[0]!.message).toContain('"manifold"');
    // A word that the glossary or another new term defines is no problem in a definition.
    const known = await verify(world(edited((s) => { extra(s, "A server that holds a lattice of papers."); })));
    expect(errorsOf(known.issues)).toEqual([]);
    expect(text(catchUpSet())).not.toContain("manifold");
  });
});

describe("a term defined again by a later file", () => {
  const ARM = "antimicrobial-resistance";
  /** The physics file defines the biology file's term again, as new, and uses it in its explainer. */
  const again = (s: CatchUpSet, as: "new" | "listed"): void => {
    s.findings[FILE_PHYS]!.terms = [as === "new" ? { new: true, term: "antimicrobial resistance", definition: "Germs that survive the medicines." } : { new: false, id: ARM }];
    s.findings[FILE_PHYS]!.explainer.could_lead += " The same idea may help in the fight against antimicrobial resistance.";
  };
  // A Thursday and a Tuesday (the frame date is the date itself) and a Sunday and a Monday (the frame date moves to the next Tuesday).
  const DAYS = ["2026-12-10", "2026-12-15", "2026-12-13", "2026-12-14"] as const;

  it("L12 fails with TERM_DEFINED at the later file on every weekday, told once, and the first file's definition stands", async () => {
    for (const day of DAYS) {
      const r = await verify(world(edited((s) => { again(s, "new"); })), { stamp: dryRunStamp(day, CODE_COMMIT) });
      expect(errorsOf(r.issues).map((i) => [i.code, i.path]), day).toEqual([["TERM_DEFINED", `findings/${FILE_PHYS}.json: terms[0]`]]);
      expect(errorsOf(r.issues)[0]!.message, day).toContain("defined by an earlier catch-up file");
    }
  });

  it("L13 listing the term with new: false passes on the same weekdays, and the definition is the first file's", async () => {
    for (const day of DAYS) {
      const r = await verify(world(edited((s) => { again(s, "listed"); })), { stamp: dryRunStamp(day, CODE_COMMIT) });
      expect(errorsOf(r.issues), day).toEqual([]);
      expect(r.records!.terms.find((t) => t.id === ARM)).toMatchObject({ first_finding: "bio-2026-0004", en: { definition: "When germs survive the medicines that used to kill them." } });
    }
  });

  it("L14 a term the glossary already holds is an error as a new term on every weekday, even when the glossary defined it on that very date", async () => {
    for (const day of DAYS) {
      const w = world(edited((s) => {
        s.findings[FILE_PHYS]!.terms = [{ new: true, term: "lattice", definition: "A grid of light that holds atoms in place." }];
        s.findings[FILE_PHYS]!.explainer.could_lead += " Its first target is a lattice that holds atoms in place.";
      }));
      // The stored `lattice` term is first defined on the day itself: the draft rules read that as an earlier run of the same edition and let it be defined again.
      const file = path.join(w.content, "glossary.json");
      const g = JSON.parse(fs.readFileSync(file, "utf8")) as { terms: { id: string; first_date: string }[] };
      g.terms.find((t) => t.id === "lattice")!.first_date = day;
      fs.writeFileSync(file, `${JSON.stringify(g, null, 2)}\n`);
      const r = await verify(w, { stamp: dryRunStamp(day, CODE_COMMIT) });
      expect(errorsOf(r.issues).map((i) => [i.code, i.path]), day).toEqual([["TERM_DEFINED", `findings/${FILE_PHYS}.json: terms[0]`]]);
      expect(errorsOf(r.issues)[0]!.message, day).toContain("already in the glossary");
    }
  });
});

describe("no figure in the special issue's own words", () => {
  const issueOf = (week: string, trend: string) => ({ week, trend: { text: trend, chart: "pace" as const } });

  it("L15 a figure in the trend note fails SCHEMA at trend.text, and so does a count in the week", async () => {
    const trend = await verify(world(edited((s) => { s.issue.trend.text = "The Pace line reads 4.3% now, up from 0.6% in 2015 to 2019. Only findings at Checked or above are counted."; })));
    const e = errorsOf(trend.issues);
    expect(e.map((i) => [i.code, i.path])).toEqual([["SCHEMA", "issue.json: trend.text"]]);
    expect(e[0]!.message).toContain('"4.3%"');
    expect(e[0]!.message).toContain('"0.6%"');
    const week = await verify(world(edited((s) => { s.issue.week = "This special issue lists 44 results from 2026 that the daily briefs did not cover."; })));
    expect(errorsOf(week.issues).map((i) => [i.code, i.path])).toEqual([["SCHEMA", "issue.json: week"]]);
    expect(errorsOf(week.issues)[0]!.message).toContain("computed.development_count");
  });

  it("L16 a year, a date and a number from two to ten written as a word are no figure; a word above ten and any digit figure are", () => {
    expect(issueFigureIssues(issueOf("In 2026 the first of two charts fell on 7 December. Eight of them held.", "Look at the line from 2015 to 2019."))).toEqual([]);
    expect(issueFigureIssues(issueOf("Forty-four results are listed.", "Look at the line.")).map((i) => i.path)).toEqual(["issue.json: week"]);
    expect(issueFigureIssues(issueOf("What fell.", "It moved 3 points.")).map((i) => i.path)).toEqual(["issue.json: trend.text"]);
    expect(issueFigureIssues(issueOf("Twelve months of results.", "It moved by half.")).map((i) => i.path)).toEqual(["issue.json: week"]);
    expect(issueFigureIssues(catchUpSet().issue as never)).toEqual([]);
  });
});

describe("the time the pages are read in", () => {
  it("L17 the limit is 77 minutes, the longest a dry-run morning holds the lock", () => {
    expect(VERIFY_LIMIT_MS).toBe(77 * 60_000);
  });

  it("L18 a reading whose time has run out starts no request: each page has no snapshot, SEED_SOURCES fails the files and the run is not ok", async () => {
    const w = world();
    const c = counting();
    const r = await verify(w, { fetch: c.fn, limitMs: 0 });
    expect(c.urls).toEqual([]);
    expect(r.ok).toBe(false);
    expect(errorsOf(r.issues).map((i) => [i.code, i.path])).toEqual([
      ["SEED_SOURCES", `findings/${FILE_BIO}.json: sources[0].url`],
      ["SEED_SOURCES", `findings/${FILE_PHYS}.json: sources[0].url`],
      ["SEED_SOURCES", `learn/${LEARN_SLUG}.json: sources[0].url`],
    ]);
    // With the time left (the default) the same world reads every page and passes.
    const again = counting();
    const ok = await verify(world(), { fetch: again.fn });
    expect(ok.ok).toBe(true);
    expect(again.urls.length).toBe(2);
  });
});

// ── A result that fell ───────────────────────────────────────────────────────────────────────────

/** Reads the world's files the way `--verify` does and builds the records, with no page read and no rule run: for what the builders alone decide. */
function built(set: CatchUpSet, over: (folder: CatchUpFolder) => void = () => {}) {
  const w = world(set);
  const read = readCatchUpFiles(w.seed);
  expect(read.issues).toEqual([]);
  over(read.folder);
  const stored = readStored(w.content);
  const metrics = newestMetrics(w.content, D)!;
  const result = buildCatchUpRecords({ folder: read.folder, config, stored, stamp: STAMP, metrics, hashes: {} });
  return { w, folder: read.folder, stored, ...result };
}

describe("a result that was checked and then retracted (withFall)", () => {
  const argv = ["--in", "seed/catchup", "--verify", "--dry-run", "--date", D];

  it("F1 passes --verify: its two pages are read, the retraction notice as a notice, and the issue lists it among the results that did not hold", async () => {
    const c = counting();
    const r = await verify(world(withFall(catchUpSet())), { fetch: c.fn });
    expect(errorsOf(r.issues)).toEqual([]);
    expect(r.ok).toBe(true);
    expect(c.urls.filter((u) => u.includes("ut-sample-catchup-0002")).sort()).toEqual([FALL_NOTICE_URL, FALL_PAPER_URL].sort());
    const fell = r.records!.findings.find((f) => f.rung === "retracted")!;
    expect(r.records!.ids.get(FILE_FALL)).toBe(fell.id);
    expect(fell).toMatchObject({ field: "chemistry", catch_up: true, significance: "notable", rung: "retracted" });
    expect(fell.rung_history.map((e) => [e.rung, e.route, e.by])).toEqual([["checked", "peer_review", "catch_up"], ["retracted", null, "catch_up"]]);
    const i = r.records!.issue;
    expect(i.didnt_hold.map((d) => d.finding_id)).toEqual([fell.id]);
    expect(i.developments.find((d) => d.finding_id === fell.id)).toMatchObject({ rung: "retracted", route: null, field: "chemistry", significance: "notable" });
    expect(i.computed.development_count).toBe(3);
    // A retracted finding is no big claim waiting, and the issue's disclosure names none of its parts.
    expect(i.waiting).toEqual([]);
    expect(i.disclosure).toEqual([]);
  });

  it("F2 a didnt_hold entry's text that names Anthropic is a disclosure of that entry, at its own index", async () => {
    const r = await verify(world(edited((s) => { withFall(s); s.issue.didnt_hold[0].text += " Anthropic is named in this note."; })));
    expect(errorsOf(r.issues)).toEqual([]);
    expect(r.records!.issue.disclosure).toEqual(["didnt_hold.0"]);
  });

  it("F3 a fallen development with no didnt_hold entry fails ISSUE_SECTIONS, and the entry puts it right", async () => {
    const bad = await verify(world(edited((s) => { withFall(s); s.issue.didnt_hold = []; })));
    const e = errorsOf(bad.issues);
    expect(e.map((x) => [x.code, x.path])).toEqual([["ISSUE_SECTIONS", "issue.json: didnt_hold"]]);
    expect(e[0]!.message).toMatch(/retracted|did not hold|fell/i);
    expect((await verify(world(withFall(catchUpSet())))).ok).toBe(true);
  });

  it("F4 the notice cited as the paper fails PRIMARY_ONLY's type check, so a retraction can not stand in for the result it retracts", async () => {
    const r = await verify(world(edited((s) => { withFall(s); s.findings[FILE_FALL]!.sources[0].url = FALL_NOTICE_URL; })));
    expect(errorsOf(r.issues).some((x) => x.code === "PRIMARY_ONLY" && x.path.includes(FILE_FALL))).toBe(true);
  });

  it("F5 --dry-run writes the three findings, and validateAll() finds no error on the tree (the retracted one included)", async () => {
    const w = world(withFall(catchUpSet()));
    const r = await run(w, [...argv, "--json"]);
    expect(r.code, r.text).toBe(0);
    const j = JSON.parse(r.text);
    expect(j.findings).toHaveLength(3);
    expect(j.files.filter((f: string) => f.startsWith("findings/"))).toHaveLength(3);
    const dir = path.join(w.root, DRY_RUN_DIR);
    const fell = j.files.filter((f: string) => f.startsWith("findings/")).map((f: string) => Finding.parse(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")))).find((f: { rung: string }) => f.rung === "retracted");
    expect(fell.rung_history.map((e: { rung: string }) => e.rung)).toEqual(["checked", "retracted"]);
    expect(errorsOf(validateAll(dir, { config }).issues)).toEqual([]);
  });
});

// ── The waiting list, past its cap ───────────────────────────────────────────────────────────────

describe("the big claims waiting, past the issue's cap", () => {
  const BIG = "If it holds, labs could find new materials in weeks, not years.";
  /** `n` big-claim preprints, each a copy of the physics file with its own date and title; the last two share a date, named by the later development first. */
  function manyBig(): { set: CatchUpSet; stems: string[] } {
    const set = catchUpSet();
    const base = set.findings[FILE_PHYS]!;
    const stems: string[] = [];
    const add = (stem: string, k: number): void => {
      const f = structuredClone(base);
      const date = stem.slice(0, 10);
      Object.assign(f, { first_published: date, longlist_id: `L-1${String(k).padStart(2, "0")}`, title: `SAMPLE: Big claim number ${k}`, big_if_holds: BIG });
      f.rung_history[0].date = date;
      f.sources[0].published_at = `${date}T22:00:00+08:00`;
      set.findings[stem] = f;
      set.issue.developments.push({ ref: `cu:${stem}`, text: `On ${date} a team posted a preprint that claims a large step in materials search.` });
      stems.push(stem);
    };
    for (let k = 1; k <= 10; k++) add(`2026-04-${String(k).padStart(2, "0")}-01`, k);
    // The same day twice, the second file named first: the id order (the development order) breaks the tie, not the file name.
    add("2026-04-20-02", 11);
    add("2026-04-20-01", 12);
    return { set, stems };
  }

  it("K1 lists the newest ten, a date tie by id, and counts all twelve", () => {
    const { set } = manyBig();
    const b = built(set);
    expect(b.issues).toEqual([]);
    const ids = b.records!.ids;
    const expected = ["2026-04-20-02", "2026-04-20-01", "2026-04-10-01", "2026-04-09-01", "2026-04-08-01", "2026-04-07-01", "2026-04-06-01", "2026-04-05-01", "2026-04-04-01", "2026-04-03-01"]
      .map((stem) => ids.get(stem));
    expect(b.records!.issue.waiting).toEqual(expected);
    expect(b.records!.issue.waiting).toHaveLength(ISSUE_WAITING_MAX);
    expect(b.records!.issue.waiting_total).toBe(12);
    // Two of the twelve are cut from the list and counted: the oldest two.
    expect(b.records!.issue.waiting).not.toContain(ids.get("2026-04-01-01"));
    expect(b.records!.issue.waiting).not.toContain(ids.get("2026-04-02-01"));
    // The same day's two files are in the development order's id order, the earlier id first.
    expect(compareFindingIds(ids.get("2026-04-20-02")!, ids.get("2026-04-20-01")!)).toBeLessThan(0);
  });

  it("K2 ten and fewer are all listed, with a total that matches (the cap is no off-by-one)", () => {
    const { set, stems } = manyBig();
    for (const stem of stems.slice(10)) {
      delete set.findings[stem];
      set.issue.developments = set.issue.developments.filter((d: { ref: string }) => d.ref !== `cu:${stem}`);
    }
    const b = built(set);
    expect(b.issues).toEqual([]);
    expect(b.records!.issue.waiting).toHaveLength(10);
    expect(b.records!.issue.waiting_total).toBe(10);
  });
});

// ── Keep: a file with no AI role ─────────────────────────────────────────────────────────────────

describe("a Keep file with no AI role", () => {
  /** The physics file as a Landmark made without AI, with a frame entry, named by no development; decided.md says Keep. */
  function keepSet(): CatchUpSet {
    const set = catchUpSet();
    set.decided = decidedText("Keep");
    const f = set.findings[FILE_PHYS]!;
    f.ai = { role: "none", confidence: null, systems: [], evidence: [] };
    f.explainer.ai_helped = null;
    f.significance = "landmark";
    f.ledger_frame = "science-boty-2026";
    set.issue.developments = set.issue.developments.filter((d: { ref: string }) => d.ref !== `cu:${FILE_PHYS}`);
    set.learn[LEARN_SLUG]!.based_on = [];
    return set;
  }

  it("N1 passes the structure checks under Keep and fails them under Drop, at the file's ai.role and ledger_frame", () => {
    const w = world(keepSet());
    const read = readCatchUpFiles(w.seed);
    expect(read.issues).toEqual([]);
    const keep = parseDecided(decidedText("Keep")).decided;
    const drop = parseDecided(decidedText("Drop")).decided;
    expect(structureIssues(read.folder, keep, { findings: [] })).toEqual([]);
    expect(structureIssues(read.folder, drop, { findings: [] }).map((x) => x.path).sort()).toEqual([`findings/${FILE_PHYS}.json: ai.role`, `findings/${FILE_PHYS}.json: ledger_frame`].sort());
  });

  it("N2 is built as a catch_up Landmark with its frame, in the Ledger's id order after the developments, and is no development, no waiting entry and no Learn basis", () => {
    const b = built(keepSet());
    expect(b.issues).toEqual([]);
    const kept = b.records!.findings.find((f) => f.ai.role === "none")!;
    expect(kept).toMatchObject({ catch_up: true, significance: "landmark", ledger_frame: "science-boty-2026", big_if_holds: null, first_brief: null });
    expect(b.records!.issue.developments.map((d) => d.finding_id)).toEqual([b.records!.ids.get(FILE_BIO)]);
    expect(b.records!.issue.developments.map((d) => d.finding_id)).not.toContain(kept.id);
    expect(b.records!.issue.waiting).toEqual([]);
    expect(b.records!.issue.computed.development_count).toBe(1);
    expect(b.records!.learn[0]!.based_on).toEqual([]);
    // The ids: the one development first, then the file no development names.
    expect([...b.records!.ids.keys()]).toEqual([FILE_BIO, FILE_PHYS]);
  });

  it("N3 under Keep a development that names it still fails, and so does a Learn piece that is based on it", () => {
    const set = keepSet();
    set.issue.developments.push({ ref: `cu:${FILE_PHYS}`, text: "A result that was made without AI." });
    set.learn[LEARN_SLUG]!.based_on = [`cu:${FILE_PHYS}`];
    const w = world(set);
    const read = readCatchUpFiles(w.seed);
    const keep = parseDecided(decidedText("Keep")).decided;
    const paths = structureIssues(read.folder, keep, { findings: [] }).map((x) => x.path);
    expect(paths).toContain("issue.json: developments[1].ref");
    expect(paths).toContain(`learn/${LEARN_SLUG}.json: based_on[0]`);
  });
});

// ── The dry run's tree ───────────────────────────────────────────────────────────────────────────

describe("the dry run's tree", () => {
  const argv = ["--in", "seed/catchup", "--verify", "--dry-run", "--date", D];

  it("T1 a tree and a content folder inside one another throw InputError, and nothing is removed", () => {
    const w = world();
    const tree = path.join(w.root, DRY_RUN_DIR);
    fs.mkdirSync(tree, { recursive: true });
    fs.writeFileSync(path.join(tree, "mine.json"), "{}\n");
    const records = { files: new Map([["a.json", "{}\n"]]), issue: { id: "2026-so-far" } };
    for (const contentDir of [path.join(tree, "content"), path.join(w.root, "logs"), tree, w.root]) {
      expect(() => dryRun(w.root, { contentDir, config, records } as never), contentDir).toThrow(InputError);
      expect(fs.existsSync(path.join(tree, "mine.json")), contentDir).toBe(true);
    }
    // The control: a content folder beside the tree is fine, and the tree is rebuilt.
    const result = dryRun(w.root, { contentDir: w.content, config, records } as never);
    expect(result.tree).toBe(tree);
    expect(fs.existsSync(path.join(tree, "mine.json"))).toBe(false);
    expect(result.files).toEqual(["a.json"]);
  });

  it("T2 a file whose related names its own stem fails SCHEMA, 'names the file itself', and another file's stem passes", async () => {
    const own = await verify(world(edited((s) => { s.findings[FILE_BIO]!.related = [`cu:${FILE_BIO}`]; })));
    const e = errorsOf(own.issues);
    expect(e.map((x) => [x.code, x.path])).toEqual([["SCHEMA", `findings/${FILE_BIO}.json: related[0]`]]);
    expect(e[0]!.message).toContain("names the file itself");
    const other = await verify(world(edited((s) => { s.findings[FILE_BIO]!.related = [`cu:${FILE_PHYS}`]; })));
    expect(errorsOf(other.issues).filter((x) => x.message.includes("names the file itself"))).toEqual([]);
  });

  it("T3 a failed rerun removes the tree of the run before it and says so, instead of 'nothing was written' beside a tree that is still there", async () => {
    const w = world();
    expect((await run(w, argv)).code).toBe(0);
    expect(fs.existsSync(path.join(w.root, DRY_RUN_DIR, "issues", "2026-so-far.json"))).toBe(true);
    // The same root, the set now wrong: the stale tree must not be left for the site build to read.
    writeSet(w.seed, edited((s) => { s.issue.developments[0].ref = "cu:2026-03-03-01"; }));
    const r = await run(w, argv);
    expect(r.code).toBe(1);
    expect(fs.existsSync(path.join(w.root, DRY_RUN_DIR))).toBe(false);
    expect(r.text).toMatch(/nothing was written/);
    expect(r.text).toContain("dry-run tree of an earlier run");
    expect(r.text).toContain("was removed");
    const json = await run(world(), [...argv, "--json"]);
    expect(JSON.parse(json.text).removed_tree).toBe(false);
  });

  it("T4 a failed first run has no tree to remove, and says no more than it did: nothing was written", async () => {
    const w = world(edited((s) => { s.issue.developments[0].ref = "cu:2026-03-03-01"; }));
    const r = await run(w, argv);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/nothing was written\.$/);
    expect(r.text).not.toContain("earlier run");
    const j = JSON.parse((await run(w, [...argv, "--json"])).text);
    expect(j).toMatchObject({ ok: false, tree: null, files: [], removed_tree: false });
  });

  it("T5 a tree that validateAll() fails is reported as written, and is kept for the reader of the errors", async () => {
    const w = world();
    // A stored file that does not parse is left out by the reader, so the records build; validateAll() finds it on the tree.
    fs.writeFileSync(path.join(w.content, "findings", "bio-2026-0099.json"), "{}\n");
    const r = await run(w, argv);
    expect(r.code, r.text).toBe(1);
    expect(r.text).toMatch(/findings\/bio-2026-0099\.json/);
    expect(r.text).toContain("was written but is not to be used");
    expect(r.text).not.toMatch(/nothing was written/);
    expect(fs.existsSync(path.join(w.root, DRY_RUN_DIR, "issues", "2026-so-far.json"))).toBe(true);
    const j = JSON.parse((await run(w, [...argv, "--json"])).text);
    expect(j).toMatchObject({ ok: false, tree: DRY_RUN_DIR, removed_tree: false });
  });
});

// ── The words rules read a development with its finding ──────────────────────────────────────────

describe("the special issue's words are judged with their finding", () => {
  /** What `newRecordIssues()` finds in the set's records, built with no page read and no draft rule run. */
  function judged(set: CatchUpSet) {
    const b = built(set);
    expect(b.issues).toEqual([]);
    return { b, found: newRecordIssues(b.records!, b.stored, config) };
  }
  const devPath = (b: ReturnType<typeof built>, stem: string): string => {
    const k = b.records!.issue.developments.findIndex((d) => d.finding_id === b.records!.ids.get(stem));
    return `issues/2026-so-far.json: developments[${k}].text.en`;
  };
  /** The physics preprint as the first, highest development (a Landmark is first), the biology paper after it. */
  const landmarkFirst = (s: CatchUpSet): void => {
    s.findings[FILE_PHYS]!.significance = "landmark";
    s.issue.developments.reverse();
  };

  it("W1 a Landmark's development may say 'breakthrough', and the same word in a Notable finding's development fails HYPE_WORDS", () => {
    const text = "A breakthrough in how structures are proposed. The work is posted as a preprint.";
    const landmark = judged(edited((s) => { landmarkFirst(s); s.issue.developments[0].text = text; }));
    expect(landmark.found.filter((x) => x.code === "HYPE_WORDS")).toEqual([]);
    expect(landmark.found).toEqual([]);
    // The control: the same words about a finding filed Notable.
    const notable = judged(edited((s) => { s.issue.developments[1].text = text; }));
    expect(notable.found.map((x) => [x.code, x.path])).toEqual([["HYPE_WORDS", devPath(notable.b, FILE_PHYS)]]);
    // Another hype word is no Landmark's word: it fails on a Landmark too.
    const other = judged(edited((s) => { landmarkFirst(s); s.issue.developments[0].text = "A groundbreaking result in how structures are proposed. The work is posted as a preprint."; }));
    expect(other.found.map((x) => x.code)).toEqual(["HYPE_WORDS"]);
  });

  it("W2 numbered steps in a biology development fail DUAL_USE, and the same words in a physics development pass", () => {
    const steps = "Step 1: the team grew the cells. Step 2: the team counted the cells.";
    const biology = judged(edited((s) => { s.issue.developments[0].text = steps; }));
    expect(biology.found.map((x) => [x.code, x.path])).toEqual([["DUAL_USE", devPath(biology.b, FILE_BIO)]]);
    expect(biology.found[0]!.message).toContain("numbered step");
    const physics = judged(edited((s) => { s.issue.developments[1].text = steps; }));
    expect(physics.found).toEqual([]);
  });

  it("W3 a finding's own pages in the pass are context only: what the pass finds in a finding, a brief or a correction is left out", () => {
    // The finding's explainer holds a hype word, which draft mode judges (HYPE_WORDS at the file) and the new-records pass must not tell again at `findings/`.
    const { found } = judged(edited((s) => { s.findings[FILE_BIO]!.explainer.background += " It is a groundbreaking field."; }));
    expect(found.filter((x) => /^(?:findings|briefs)\//.test(x.path) || x.path.startsWith("corrections.json"))).toEqual([]);
  });

  it("W4 a discovery is graded with its first finding's terms, so a term's own name is no hard word in it, and a concept card has no such finding", () => {
    const text = "Antimicrobial resistance, antimicrobial resistance, antimicrobial resistance: antimicrobial resistance.";
    const card = (kind: "discovery" | "concept") => (s: CatchUpSet): void => {
      const piece = s.learn[LEARN_SLUG]!;
      piece.kind = kind;
      piece.based_on = [`cu:${FILE_BIO}`];
      piece.text = text;
    };
    const reading = (j: ReturnType<typeof judged>): string[] => j.found.filter((x) => x.code === "READING_LEVEL" && x.severity === "error").map((x) => x.path);
    const discovery = judged(edited(card("discovery")));
    const concept = judged(edited(card("concept")));
    expect(reading(discovery)).toEqual([]);
    expect(reading(concept)).toEqual([`learn/${LEARN_SLUG}.json: text.en`]);
  });
});
