// The 2026 Landmark frame in a world made of the real `content/` (SPEC §8.15, design WP5): not a hand-built stored world, as tests/ledger-frame.test.ts and
// tests/ledger-frame-publish.test.ts use, but a copy of the folder the site is built from, with one batch built over it by the library as the tool will build it
// (`verifyLedgerFrame()` on a batch folder and a decided file) and its files written into the copy as `publishFrame()` writes them. What the push does to the rest of the
// project is read off that copy: the validator and the loader, Pace C's row on the morning after, the stored metrics files and the one the morning after the push makes, the
// site's selectors, check speed, the ids, the Saturday issue's Learn candidates, the content pin of tests/ledger-stats.test.ts, a second batch, the morning's duplicate tests
// and the files a frame commit may hold. (The words the site prints about C's 2026 row are pinned in tests/page-text.test.ts and not again here.)
//
// The batch holds three Landmarks: an AI Landmark that C counts (peer review), a Landmark made without AI that C counts, and an AI Landmark that the site shows but C does
// not count yet, because its basis rests on a post (a Landmark at Preprint only cannot be in a batch at all: LANDMARK_BASIS, CLAIMED_CAP and RUNG_EVIDENCE refuse it, which
// tests/ledger-frame.test.ts FC4 pins). The batch is stamped with the push day P, the first Sunday after the newest dated file of the folder, so every date it writes is P and C
// reads its entries from P + 1.
//
// The real `content/` grows every morning, and a real frame batch will be pushed into it, so no case here is true of one day's tree only: P and the days that follow it are
// worked out from the folder, and every expected figure is the figure the folder gives before the batch plus what the batch itself adds (the stored 2026 row and its delta, not a
// literal), or a relation between the folder with and without the batch (the stored order kept, the new ids in their own order).
//
// Nothing here touches the network, `content/` or a clock: the batch is built without `--verify` (no page is read), every folder is a temporary copy, and the case that ends
// the file checks that the real `content/` is byte for byte what it was when the file started. The metrics files are compared by bytes and by the figures a recompute reads
// from the findings; the script's own `--recompute` needs the cached OpenAlex answers of `cache/openalex/` and the weekly state as each edition's own commit left it
// (`git show`), which a checkout without that history does not have, so the recompute here is `computeMetrics()` run in-process from each stored file's own manifest and the
// weekly state the folder holds (the function `--recompute` calls).
// New for this project; Cyber has no frame.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadConfig, rulesV05From } from "@/lib/config";
import { buildIssueContext, learnCandidates } from "@/lib/context";
import { loadContent, type Content } from "@/lib/content";
import { storedAsOf, storedFindingOf, storedIndex } from "@/lib/collect";
import { addDays, weekday } from "@/lib/dates";
import { compareFindingIds } from "@/lib/ids";
import { jsonText } from "@/lib/json";
import { filedAs, hasAiRole, isCounted } from "@/lib/items";
import { computeMetrics, stateCutoff } from "@/lib/metrics/index";
import { checkSpeed, landmarkCounts } from "@/lib/metrics/ledger-stats";
import { isCountedRung } from "@/lib/rungs";
import { Finding } from "@/lib/schema/finding";
import { InputsManifest, MetricsFile, PaceWeeklyFile } from "@/lib/schema/metrics";
import { aiLandmarks, bigClaimsWaiting, filedFindingsNewestFirst, filedThisWeek } from "@/lib/site-data";
import { validateAll, type ValidationIssue } from "@/lib/validate";
import { dryRunStamp, readStored } from "@/scripts/lib/catchup";
import { frameReport, verifyLedgerFrame, type FrameVerifyResult } from "@/scripts/lib/ledger-frame";
import { PublishError, checkLedgerFrameFiles } from "@/scripts/publish";
import {
  CODE_COMMIT, FRAME_FILE_AI, FRAME_FILE_NONE, filesOf, frameAi, frameDecidedText, frameNone, frameWorld, removeCatchUpRoots, type FrameRowText, type FrameWorld,
} from "./helpers/catchup-world";

vi.setConfig({ testTimeout: 120_000 });

const ROOT = path.join(__dirname, "..");
const REAL_CONTENT = path.join(ROOT, "content");
const config = loadConfig(path.join(ROOT, "config"));
const checkers = config.checkers.checkers;
const rulesDate = rulesV05From(config)!;

/** The dates of the files of the real folder that a morning writes (`briefs/`, `metrics/` and `status/` hold one file a day), as the newest of them stands now. */
const newestStored = ["briefs", "metrics", "status"]
  .flatMap((d) => fs.readdirSync(path.join(REAL_CONTENT, d)).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).map((n) => n.slice(0, 10)))
  .sort().at(-1)!;
const firstSundayAfter = (day: string): string => {
  let d = addDays(day, 1);
  while (weekday(d) !== 0) d = addDays(d, 1);
  return d;
};
/** The push day P: the first Sunday after the newest stored edition, so that no stored file is dated on or after it, and the morning after it. */
const P = firstSundayAfter(newestStored);
const NEXT = addDays(P, 1);
/** The Saturday of the issue whose context the batch's Landmarks reach, and the push day of a second batch (the Sunday after P). */
const SATURDAY = addDays(P, 6);
const P2 = addDays(P, 7);
/** The id of the term the base AI file defines, and whether the real glossary lacks it (when a morning has defined it since, the file lists it by its id as a real batch would). */
const TERM_ID = "antimicrobial-resistance";
const TERM_IS_NEW = !(JSON.parse(fs.readFileSync(path.join(REAL_CONTENT, "glossary.json"), "utf8")) as { terms: { id: string }[] }).terms.some((t) => t.id === TERM_ID);
/** The file stems of the batch: the AI Landmark C counts, the Landmark with no AI role, and the AI Landmark whose basis rests on a post. */
const FILE_POST = "2026-12-05-01";
/** A date after the rules widened, on which the post-basis file's entry is dated: it is a case of check speed. */
const POST_ENTRY = "2026-12-11";

type Data = Record<string, any>;

// ── The files of a batch ─────────────────────────────────────────────────────────────────────────

/**
 * A copy of a base file made another result: its own title, paper and reactions (addresses and DOI carry `n`), list, row and dates. Every other key is the base's, so
 * a variant of a file that passes the rules passes them too. `entry` is the date of its one rung entry.
 */
function variantOf(base: Data, o: { n: number; title: string; first: string; entry?: string; row: string; list: string; terms?: "keep" | "known" | "none" }): Data {
  const f = structuredClone(base);
  const entry = o.entry ?? o.first;
  const doi = `10.1371/ut-sample-frame-${String(o.n).padStart(4, "0")}`;
  f.title = o.title;
  f.longlist_id = o.row;
  f.ledger_frame = o.list;
  f.first_published = o.first;
  f.rung_history[0].date = entry;
  f.sources = f.sources.map((s: Data, i: number) => {
    const url = i === 0
      ? `https://journals.plos.org/plosone/article/ut-sample-frame-${String(o.n).padStart(4, "0")}`
      : String(s.url).replace(/\/?$/, `-v${o.n}/`);
    return { ...s, url, doi: i === 0 ? doi : null, published_at: i === 0 ? `${o.first}T22:00:00+08:00` : `${addDays(o.first, 1)}T10:00:00+08:00` };
  });
  f.artefacts = { ...f.artefacts, doi: [doi] };
  if (o.terms === "known") f.terms = [{ new: false, id: TERM_ID }];
  else if (o.terms !== "keep") f.terms = [];
  return f;
}

/** The AI Landmark whose basis rests on a post: C does not count it yet, the site shows it, and its entry is the one that check speed reads as a case. */
function framePost(): Data {
  const f = variantOf(frameAi(), {
    n: 3, title: "SAMPLE: A network designs an enzyme that keeps working when hot", first: "2026-12-05", entry: POST_ENTRY, row: "L-103", list: "checker:casp",
  });
  f.explainer.found = "A model proposed a new design. It kept working when hot in 8 of 10 test runs. The team built and tested 40 of the model's top designs.";
  f.explainer.matters = "Parts that survive heat make some factory steps cheaper, so makers want sturdier ones. The next step is a test at pilot scale.";
  f.explainer.ai_helped = "Verran Research built Verran Design, which ranks designs by their chance of staying steady when hot. People built and tested every design.";
  f.explainer.background = "Computers can now rank huge lists of designs before anyone builds one.";
  f.explainer.could_lead = "If later tests go well, it could become a factory tool. Other labs must repeat the tests first.";
  f.ai.evidence[0].quote = "Our model, Verran Design, ranked about 12 million designs for their chance of staying steady when hot";
  // The first reaction is a researcher's own post; the second stays an expert reaction page. LANDMARK_BASIS reads two affiliations, so the file passes; the old bar of C
  // reads the reactions that cite no post, finds one affiliation and does not count the Landmark (`meetsOldLandmarkBar()`, condition (b)).
  f.sources[1] = {
    ...f.sources[1], kind: "post", publisher: "Oren Nominal (SAMPLE)", affiliation: "Kestrel College", url: "https://bsky.app/profile/oren.example.com/post/3kframe0003",
    published_at: `${addDays("2026-12-05", 1)}T10:00:00+08:00`,
  };
  return f;
}

/** The base batch's files by stem, in the order their names sort. */
function batchFiles(): Record<string, Data> {
  const ai: Data = frameAi();
  if (!TERM_IS_NEW) ai.terms = [{ new: false, id: TERM_ID }];
  return { [FRAME_FILE_AI]: ai, [FRAME_FILE_NONE]: frameNone(), [FILE_POST]: framePost() };
}

/** The decided file's rows of the base batch (the AI and non-AI Landmarks kept, one row dropped for each role). */
function batchRows(): FrameRowText[] {
  return [
    { id: "L-101", list: "physics-world-top10-2026", item: "SAMPLE: A model proposes an antibiotic that works in mice", date: "2026-03-02", role: "ai", mark: "Keep" },
    { id: "L-102", list: "science-boty-2026", item: "SAMPLE: A drilling team dates a buried ice layer", date: "2026-04-01", role: "none", mark: "Keep" },
    { id: "L-103", list: "checker:casp", item: "SAMPLE: A network designs an enzyme that keeps working when hot", date: "2026-12-05", role: "ai", mark: "Keep" },
    { id: "L-104", list: "science-boty-2026", item: "SAMPLE: A prize for a body of work", date: "unknown", role: "none", mark: "Drop (not_a_result)" },
    { id: "L-105", list: "physics-world-top10-2026", item: "SAMPLE: A result with no page of its own", date: "unknown", role: "ai", mark: "Drop (no_primary_page)" },
  ];
}

// ── The world ────────────────────────────────────────────────────────────────────────────────────

const temps: string[] = [];

/** A temporary folder that the file's last hook removes. */
function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

/** A copy of a content folder. */
function copyContent(from: string): string {
  const dir = path.join(tempDir("ut-frame-world-"), "content");
  fs.cpSync(from, dir, { recursive: true });
  return dir;
}

/** Writes a plan's files under a content folder as `publishFrame()` does (`writeFiles()`): each path's folder made, each file written as the text the plan holds. */
function writePlan(dir: string, files: ReadonlyMap<string, string>): void {
  for (const [rel, text] of files) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
}

const loaded = (dir: string): Content => loadContent(dir, { fresh: true, config, log: () => {} });
const errorsOf = (issues: readonly ValidationIssue[]): ValidationIssue[] => issues.filter((i) => i.severity === "error");

/** One batch, verified without pages over a content folder, as the tool's dry run builds it. */
async function buildBatch(w: FrameWorld, contentDir: string, date: string): Promise<FrameVerifyResult> {
  return verifyLedgerFrame({ root: w.root, inDir: w.inDir, contentDir, stamp: dryRunStamp(date, CODE_COMMIT), verify: false });
}

interface World {
  /** The layout of the batch: `config/`, `seed/ledger-frame/<batch>/` and the decided file. */
  frame: FrameWorld;
  /** A copy of the real `content/` as it stands, with no stored file dated on or after P. */
  before: string;
  /** That copy with the batch's files written. */
  after: string;
  result: FrameVerifyResult;
  /** The batch's records by role, with the ids the push gave. */
  ai: Finding;
  none: Finding;
  post: Finding;
  /** The files the plan writes. */
  files: ReadonlyMap<string, string>;
  beforeContent: Content;
  afterContent: Content;
}

let world: World;
/** What the real content folder held when this file started: the last case compares it with the folder as it is then. */
let realAtStart: Map<string, string>;

beforeAll(async () => {
  realAtStart = filesOf(REAL_CONTENT);
  const frame = frameWorld({ files: batchFiles(), decided: frameDecidedText(batchRows()) });
  const before = copyContent(REAL_CONTENT);
  const result = await buildBatch(frame, before, P);
  if (result.records === null) throw new Error(`the base batch is refused:\n${errorsOf(result.issues).map((i) => `${i.code} ${i.path}: ${i.message}`).join("\n")}`);
  const after = copyContent(before);
  writePlan(after, result.records.files);
  const byStem = (stem: string): Finding => result.records!.findings.find((f) => f.id === result.records!.ids.get(stem))!;
  world = {
    frame, before, after, result, ai: byStem(FRAME_FILE_AI), none: byStem(FRAME_FILE_NONE), post: byStem(FILE_POST), files: result.records.files,
    beforeContent: loaded(before), afterContent: loaded(after),
  };
});

afterAll(() => {
  for (const d of temps.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  removeCatchUpRoots();
});

const NEW_IDS = (): string[] => [world.ai.id, world.none.id, world.post.id];

/** The year rows of C and the baseline as `landmarkCounts()` reads a folder's findings on `date`. */
const countsOn = (content: Content, date: string) => landmarkCounts(content.findings, content.corrections, checkers, date);

/** The row of one year of a count. */
const yearRow = (c: ReturnType<typeof countsOn>, year: number) => c.landmarks.by_year.find((r) => r.year === year);

// ── The batch and the tree it makes ──────────────────────────────────────────────────────────────

describe("the world: the real content/ and one batch built over it", () => {
  it("W0 the days are the days the cases say: the push day is a Sunday after every stored edition, the issue day a Saturday, and the batch's own dates fall before the push day", () => {
    expect([weekday(P), weekday(SATURDAY), weekday(P2)]).toEqual([0, 6, 0]);
    for (const dated of [world.beforeContent.briefs.map((b) => b.date), world.beforeContent.metrics.map((m) => m.date)]) {
      expect(dated.every((d) => d < P)).toBe(true);
    }
    expect(world.beforeContent.findings.every((f) => f.rung_history.every((e) => e.recorded < P))).toBe(true);
    // The dates the batch's files carry (first public, the post-basis entry, the second batch's first public days) are days that have passed by P.
    expect(["2026-12-05", POST_ENTRY].every((d) => d < P)).toBe(true);
    expect(P2 > "2026-12-15").toBe(true);
    expect(world.beforeContent.findings.length).toBeGreaterThan(80);
    expect(world.beforeContent.metrics.length).toBeGreaterThanOrEqual(3);
  });

  it("W1 the batch is built clean over the real stored records: three records with the ids that run on from the real 2026 counter, and the plan's files", () => {
    const r = world.result;
    expect(errorsOf(r.issues)).toEqual([]);
    expect(r.ok).toBe(true);
    const highest = Math.max(...world.beforeContent.findings.filter((f) => f.id.includes("-2026-")).map((f) => Number(f.id.slice(-4))));
    expect(highest).toBeGreaterThan(0);
    // File order is the order of the names, so the AI Landmark, the earth Landmark and the post-basis Landmark are the next three counters, across fields.
    expect(NEW_IDS()).toEqual([
      `bio-2026-${String(highest + 1).padStart(4, "0")}`, `earth-2026-${String(highest + 2).padStart(4, "0")}`, `bio-2026-${String(highest + 3).padStart(4, "0")}`,
    ]);
    // The files: each new finding, the glossary when the AI file defines a term the real glossary lacks, and the archive index, and nothing else.
    expect([...world.files.keys()]).toEqual([...NEW_IDS().map((id) => `findings/${id}.json`), "archive-index.json", ...(TERM_IS_NEW ? ["glossary.json"] : [])].sort());
  });

  it("W2 the three records are the form of a Ledger seed: history, no brief, entries and sources by the seed on the push day, the frame name never stored", () => {
    for (const f of [world.ai, world.none, world.post]) {
      expect([f.history, f.catch_up, f.ledger_frame, f.first_brief, f.briefs, f.updated, f.significance]).toEqual([true, false, null, null, [], P, "landmark"]);
      expect(f.rung_history.every((e) => e.by === "seed" && e.recorded === P)).toBe(true);
      expect(f.sources.every((s) => s.seen_as === "seed" && s.added === P)).toBe(true);
    }
    expect([world.ai, world.none, world.post].map((f) => hasAiRole(f))).toEqual([true, false, true]);
    expect([world.ai, world.none, world.post].map((f) => f.rung)).toEqual(["checked", "checked", "checked"]);
  });
});

// ── 1. The validator and the loader ──────────────────────────────────────────────────────────────

describe("the tree as the push leaves it", () => {
  it("T1 validateAll with the config and no publishing target finds nothing on the copy, before and after the batch, and loadContent keeps the new findings", () => {
    const was = validateAll(world.before, { config });
    expect(was.errors).toEqual([]);
    const now = validateAll(world.after, { config });
    expect(now.errors).toEqual([]);
    expect(now.ok).toBe(true);
    // The warnings are the real tree's: the batch adds none.
    expect(now.issues.filter((i) => i.severity === "warning").map((i) => [i.code, i.path])).toEqual(was.issues.filter((i) => i.severity === "warning").map((i) => [i.code, i.path]));
    const ids = new Set(world.afterContent.findings.map((f) => f.id));
    for (const id of NEW_IDS()) expect(ids.has(id), id).toBe(true);
    expect(world.afterContent.findings).toHaveLength(world.beforeContent.findings.length + 3);
    expect(world.afterContent.skipped).toEqual(world.beforeContent.skipped);
    expect(world.afterContent.warnings).toEqual(world.beforeContent.warnings);
    // Each file reads back as the record the library built.
    for (const f of [world.ai, world.none, world.post]) {
      expect(world.afterContent.findings.find((g) => g.id === f.id)).toEqual(f);
    }
  });

  it("T1b the glossary and the archive index were rewritten additively: every stored term and row stays as it was, the new term and the new addresses are added", () => {
    const was = world.beforeContent;
    const now = world.afterContent;
    expect(now.terms.filter((t) => was.terms.some((o) => o.id === t.id)).map((t) => JSON.stringify(t))).toEqual(was.terms.map((t) => JSON.stringify(t)));
    expect(now.terms.map((t) => t.id).filter((id) => !was.terms.some((o) => o.id === id))).toEqual(TERM_IS_NEW ? [TERM_ID] : []);
    expect(now.archive!.editions).toEqual(was.archive!.editions);
    expect(now.archive!.issues).toEqual(was.archive!.issues);
    expect(now.archive!.learn).toEqual(was.archive!.learn);
    for (const [url, row] of Object.entries(was.archive!.urls)) expect(now.archive!.urls[url], url).toEqual(row);
    const added = Object.keys(now.archive!.urls).filter((u) => !(u in was.archive!.urls));
    expect(added.length).toBeGreaterThanOrEqual(3);
    for (const u of added) expect(now.archive!.urls[u]!.first_cited, u).toBe(P);
  });
});

// ── 2. Pace C on the morning after ───────────────────────────────────────────────────────────────

describe("Pace C: the 2026 row on the morning after the push", () => {
  it("C1 on P the batch changes nothing (its entries are recorded on P, and C reads entries recorded on or before D - 1); on P + 1 the 2026 row takes the two Landmarks C counts", () => {
    const was = countsOn(world.beforeContent, P);
    const same = countsOn(world.afterContent, P);
    expect(same).toEqual(was);
    // The 2026 row before the batch is what the stored findings give (and what the newest stored metrics file holds, read on its own day); whatever it is, the batch is added to it.
    const newest = world.beforeContent.metrics.at(-1)!;
    expect(yearRow(countsOn(world.beforeContent, newest.date), 2026)).toEqual(newest.landmarks.by_year.find((r) => r.year === 2026));

    const next = countsOn(world.afterContent, NEXT);
    const base = countsOn(world.beforeContent, NEXT);
    const row0 = yearRow(base, 2026) ?? { year: 2026, ai: 0, all: 0 };
    // The AI Landmark and the Landmark with no AI role are counted; the post-basis Landmark is not (C's old bar).
    expect(yearRow(next, 2026)).toEqual({ year: 2026, ai: row0.ai + 1, all: row0.all + 2 });
    expect(next.ids).toEqual([...base.ids, world.ai.id, world.none.id].sort(compareFindingIds));
    expect(next.ids).not.toContain(world.post.id);
  });

  it("C2 the years 2015 to 2025 and the baseline do not move, on P and on P + 1", () => {
    for (const date of [P, NEXT, addDays(P, 30)]) {
      const was = countsOn(world.beforeContent, date);
      const now = countsOn(world.afterContent, date);
      expect(now.landmarks.baseline, date).toEqual(was.landmarks.baseline);
      for (let year = 2015; year <= 2025; year += 1) expect(yearRow(now, year), `${date} ${year}`).toEqual(yearRow(was, year));
    }
  });

  it("C3 the report of the dry run reads the same rows, the same counted files and the notice for the one C does not count", () => {
    const r = world.result;
    const report = frameReport({ folder: r.folder, records: r.records!, decided: r.decided!, stored: r.stored!, config, date: P });
    expect(report.asOf).toBe(NEXT);
    expect(report.row.before).toEqual(yearRow(countsOn(world.beforeContent, NEXT), 2026));
    expect(report.row.after).toEqual(yearRow(countsOn(world.afterContent, NEXT), 2026));
    expect(report.files.map((f) => [f.id, f.role, f.counted])).toEqual([[world.ai.id, "ai", true], [world.none.id, "none", true], [world.post.id, "ai", false]]);
    expect(report.files.map((f) => f.list)).toEqual(["physics-world-top10-2026", "science-boty-2026", "checker:casp"]);
    expect(report.files[2]!.reason).toContain("its basis rests on a post");
    expect(report.notices.map((n) => [n.severity, n.path])).toEqual([["warning", "findings/2026-12-05-01.json"]]);
    expect(report.decided.kept).toEqual({ ai: 2, none: 1 });
    expect(report.decided.dropped).toEqual({ ai: 1, none: 1 });
  });
});

// ── 3. The stored metrics files ──────────────────────────────────────────────────────────────────

/** The text of every file under `metrics/` of a content folder, by path. */
const metricsFiles = (dir: string): Map<string, string> => filesOf(path.join(dir, "metrics"));

/** The state the settings read: `config/run.json`'s Pace settings and the rules date, as `metricsSettings()` of scripts/metrics.ts builds them. */
const metricSettings = () => ({ ...config.run.pace, rules_v05_from: rulesV05From(config) });

/** What a recompute of a stored date gave: the two texts the script writes, or the reason the weekly state refused the date's own requests. */
type Recomputed = { metrics: string; manifest: string } | { refused: string };

/**
 * What `metrics --recompute` makes of a stored date, run in-process: `computeMetrics()` over the folder's findings with the file's own manifest, the weekly state the folder
 * holds and the config, as `recompute()` of scripts/metrics.ts calls it when no counter was read that day. The script itself needs `cache/openalex/` and a git history, which a
 * checkout does not have, so the function it calls is called here. A date whose own OpenAlex answers no longer agree with the folder's newest state (the state is the newest
 * one and a manifest keeps the answers of its day) is refused by `computeMetrics()`; that refusal is a result too, and it must be the same with the batch as without it.
 */
function recomputeOf(dir: string, content: Content, date: string): Recomputed {
  const committed = MetricsFile.parse(JSON.parse(fs.readFileSync(path.join(dir, "metrics", `${date}.json`), "utf8")));
  const manifest = InputsManifest.parse(JSON.parse(fs.readFileSync(path.join(dir, "metrics", "inputs", `${date}.json`), "utf8")));
  const state = PaceWeeklyFile.parse(JSON.parse(fs.readFileSync(path.join(dir, "state", "pace-weekly.json"), "utf8")));
  try {
    const result = computeMetrics({
      date, computedAt: committed.computed_at, settings: metricSettings(), versions: config.versions,
      weekly: committed.status === "ok" ? { kind: "current", state, requests: manifest.openalex } : committed.status === "stale" ? { kind: "reused", state } : { kind: "none" },
      findings: content.findings, corrections: content.corrections, checkers,
      counters: { config: config.counters.counters, readToday: false, attempts: {}, previous: { readings: committed.counters, inputs: manifest.counters } },
    });
    return { metrics: jsonText(result.metrics, MetricsFile), manifest: jsonText(result.manifest, InputsManifest) };
  } catch (e) {
    if (e instanceof RangeError) return { refused: e.message };
    throw e;
  }
}

/**
 * The ledger's blocks of a stored date and the id lists behind them, made again with no weekly state at all (`weekly: none`, which changes the Pace block and nothing the
 * batch can touch): C, D and check speed, and the manifest's `landmark_ids`, `hold_case_ids`, `check_speed_ids` and `check_speed_waiting_ids`.
 */
function ledgerBlocksOf(dir: string, content: Content, date: string) {
  const committed = MetricsFile.parse(JSON.parse(fs.readFileSync(path.join(dir, "metrics", `${date}.json`), "utf8")));
  const manifest = InputsManifest.parse(JSON.parse(fs.readFileSync(path.join(dir, "metrics", "inputs", `${date}.json`), "utf8")));
  const made = computeMetrics({
    date, computedAt: committed.computed_at, settings: metricSettings(), versions: config.versions, weekly: { kind: "none" },
    findings: content.findings, corrections: content.corrections, checkers,
    counters: { config: config.counters.counters, readToday: false, attempts: {}, previous: { readings: committed.counters, inputs: manifest.counters } },
  });
  const pick = (m: MetricsFile, i: InputsManifest) => ({
    landmarks: m.landmarks, hold: m.hold, rules_v05_from: m.rules_v05_from ?? null, check_speed: m.check_speed ?? null,
    landmark_ids: i.landmark_ids, hold_case_ids: i.hold_case_ids, check_speed_ids: i.check_speed_ids ?? null, check_speed_waiting_ids: i.check_speed_waiting_ids ?? null,
  });
  return { stored: pick(committed, manifest), made: pick(made.metrics, made.manifest) };
}

describe("the stored metrics files are never edited", () => {
  it("M1 the bytes of every file under metrics/ of the copy are what they were before the write: no metrics file, no manifest is in the plan", () => {
    const was = metricsFiles(world.before);
    const now = metricsFiles(world.after);
    expect(now).toEqual(was);
    expect(was.size).toBeGreaterThanOrEqual(6);
    expect([...world.files.keys()].filter((rel) => !rel.startsWith("findings/") && rel !== "glossary.json" && rel !== "archive-index.json")).toEqual([]);
    // And the folder as a whole: the only paths that differ are the plan's own.
    const folderWas = filesOf(world.before);
    const folderNow = filesOf(world.after);
    const changed = [...folderNow.keys()].filter((rel) => folderWas.get(rel) !== folderNow.get(rel)).sort();
    expect(changed).toEqual([...world.files.keys()].sort());
    expect([...folderWas.keys()].filter((rel) => !folderNow.has(rel))).toEqual([]);
  });

  it("M2 the three newest stored metrics files recompute the same with the batch present as without it: the same texts where the state agrees, the same refusal where it does not", () => {
    const dates = world.beforeContent.metrics.map((m) => m.date).sort().slice(-3);
    expect(dates).toHaveLength(3);
    const outcomes = dates.map((date) => {
      const was = recomputeOf(world.before, world.beforeContent, date);
      const now = recomputeOf(world.after, world.afterContent, date);
      expect(now, date).toEqual(was);
      if ("metrics" in was) {
        // Where the recompute runs it reproduces the stored files byte for byte.
        expect(was.metrics, date).toBe(fs.readFileSync(path.join(world.before, "metrics", `${date}.json`), "utf8"));
        expect(was.manifest, date).toBe(fs.readFileSync(path.join(world.before, "metrics", "inputs", `${date}.json`), "utf8"));
      }
      return was;
    });
    // The newest file is the one the folder's own state was built for, so it is recomputed in full: the case never passes on three refusals alone. (Once a state commit of its own has
    // moved the state on past the newest file, that file cannot be replayed from the folder any more, and the sameness with and without the batch is all this case can say.)
    const state = PaceWeeklyFile.parse(JSON.parse(fs.readFileSync(path.join(world.before, "state", "pace-weekly.json"), "utf8")));
    const newestFile = world.beforeContent.metrics.find((m) => m.date === dates.at(-1))!;
    if (stateCutoff(state) === newestFile.data_cutoff) expect("metrics" in outcomes.at(-1)!).toBe(true);
  });

  it("M2c the ledger blocks of the three newest stored files (C, D, check speed) and the id lists behind them are made again exactly as stored, with the batch present", () => {
    const dates = world.beforeContent.metrics.map((m) => m.date).sort().slice(-3);
    for (const date of dates) {
      const was = ledgerBlocksOf(world.before, world.beforeContent, date);
      const now = ledgerBlocksOf(world.after, world.afterContent, date);
      expect(was.made, `${date} before`).toEqual(was.stored);
      expect(now.made, `${date} after`).toEqual(now.stored);
      expect(now.stored, date).toEqual(was.stored);
      // The batch's findings are in none of the stored id lists.
      for (const list of [now.made.landmark_ids, now.made.check_speed_ids ?? [], now.made.check_speed_waiting_ids ?? [], now.made.hold_case_ids]) {
        for (const id of NEW_IDS()) expect(list, `${date} ${id}`).not.toContain(id);
      }
    }
  });

  it("M2b the figures the batch could move agree at every stored date: C, check speed and the ids behind them are the same with the batch present", () => {
    for (const m of world.beforeContent.metrics) {
      const was = countsOn(world.beforeContent, m.date);
      const now = countsOn(world.afterContent, m.date);
      expect(now, m.date).toEqual(was);
      expect(now.landmarks, m.date).toEqual(m.landmarks);
    }
  });

  /** The metrics file the morning of `date` would write over a folder: the weekly state reused (no OpenAlex read), the counters carried from the folder's newest stored file. */
  function morningMetrics(dir: string, content: Content, date: string): MetricsFile {
    const newest = content.metrics.map((m) => m.date).sort().at(-1)!;
    const previous = MetricsFile.parse(JSON.parse(fs.readFileSync(path.join(dir, "metrics", `${newest}.json`), "utf8")));
    const manifest = InputsManifest.parse(JSON.parse(fs.readFileSync(path.join(dir, "metrics", "inputs", `${newest}.json`), "utf8")));
    const state = PaceWeeklyFile.parse(JSON.parse(fs.readFileSync(path.join(dir, "state", "pace-weekly.json"), "utf8")));
    return computeMetrics({
      date, computedAt: `${date}T03:20:00+08:00`, settings: metricSettings(), versions: config.versions, weekly: { kind: "reused", state },
      findings: content.findings, corrections: content.corrections, checkers,
      counters: { config: config.counters.counters, readToday: false, attempts: {}, previous: { readings: previous.counters, inputs: manifest.counters } },
    }).metrics;
  }

  it("M3 the metrics file of the morning after the push differs from the one without the batch in C, check speed and the two quotable figures of them, and nowhere else: Pace A and B, D and the counters are the same", () => {
    const was = morningMetrics(world.before, world.beforeContent, NEXT);
    const now = morningMetrics(world.after, world.afterContent, NEXT);
    const { landmarks: landmarksWas, check_speed: speedWas, pace: paceWas, ...restWas } = was;
    const { landmarks: landmarksNow, check_speed: speedNow, pace: paceNow, ...restNow } = now;
    // Everything but C, check speed and the Pace block's quotable figures: the status and cutoff, D, the counters, the versions.
    expect(restNow).toEqual(restWas);
    const { quotable: quotableWas, ...pace0 } = paceWas;
    const { quotable: quotableNow, ...pace1 } = paceNow;
    expect(pace1).toEqual(pace0);
    // C: the baseline and the years before 2026 as they were, and the 2026 row with the batch's change.
    expect(landmarksNow.baseline).toEqual(landmarksWas.baseline);
    for (let year = 2015; year <= 2025; year += 1) {
      expect(landmarksNow.by_year.find((r) => r.year === year), String(year)).toEqual(landmarksWas.by_year.find((r) => r.year === year));
    }
    // Check speed: the window as it was, the batch's one case more.
    expect(speedNow!.window).toEqual(speedWas!.window);
    expect(speedNow!.overall.cases).toBe(speedWas!.overall.cases + 1);
    // The figures the agent may quote: only the Landmark figure of this year and the check speed figures move. `landmarks.this_year` is the row of the year of the file's date, which
    // takes the batch's one AI Landmark and two Landmarks while that year is 2026, and which nothing reaches after it.
    const ledger = (key: string): boolean => key === "landmarks.this_year" || key.startsWith("check_speed.");
    const rest = (q: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(q).filter(([key]) => !ledger(key)));
    expect(rest(quotableNow)).toEqual(rest(quotableWas));
    const year = Number(NEXT.slice(0, 4));
    const row0 = landmarksWas.by_year.find((r) => r.year === year) ?? { year, ai: 0, all: 0 };
    const [ai, all] = year === 2026 ? [row0.ai + 1, row0.all + 2] : [row0.ai, row0.all];
    expect(quotableWas["landmarks.this_year"]).toBe(row0.all > 0 ? `${row0.ai} of ${row0.all}` : undefined);
    expect(quotableNow["landmarks.this_year"]).toBe(all > 0 ? `${ai} of ${all}` : undefined);
  });
});

// ── 4. The site's selectors ──────────────────────────────────────────────────────────────────────

describe("the site's selectors", () => {
  it("S1 aiLandmarks() lists the batch's two AI Landmarks among the stored ones in the stored order, newest first_published first, and not the Landmark made without AI; the Ledger lists all three", () => {
    const was = aiLandmarks(world.beforeContent).map((f) => f.id);
    const now = aiLandmarks(world.afterContent).map((f) => f.id);
    // The stored AI Landmarks keep their order, and the two new ones stand among them by `first_published` (the post-basis file 2026-12-05, the AI file 2026-03-02), in that order.
    expect(now.filter((id) => was.includes(id))).toEqual(was);
    expect(now.filter((id) => !was.includes(id))).toEqual([world.post.id, world.ai.id]);
    expect(now).not.toContain(world.none.id);
    expect(was.length).toBeGreaterThan(0);
    const ledger = filedFindingsNewestFirst(world.afterContent).map((f) => f.id);
    for (const id of NEW_IDS()) expect(ledger, id).toContain(id);
    expect(ledger).toHaveLength(world.afterContent.findings.length);
    // The Ledger's order is the id's year, then first_published: the 2026 findings come first, the latest first_published first.
    const position = (id: string): number => ledger.indexOf(id);
    expect(position(world.post.id)).toBeLessThan(position(world.none.id));
    expect(position(world.none.id)).toBeLessThan(position(world.ai.id));
  });

  it("S2 filedThisWeek() leaves the batch out in any week (a history finding has no first brief), and the big claims waiting are the stored ones", () => {
    const anyWeek = { from: "2026-01-01", to: "2026-12-31" };
    const was = filedThisWeek(world.beforeContent, anyWeek).map((f) => f.id);
    const now = filedThisWeek(world.afterContent, anyWeek).map((f) => f.id);
    expect(now).toEqual(was);
    for (const id of NEW_IDS()) expect(now).not.toContain(id);
    const newest = world.afterContent.briefs.map((b) => b.date).sort().at(-1)!;
    const lastWeek = { from: addDays(newest, -6), to: newest };
    expect(filedThisWeek(world.afterContent, lastWeek).map((f) => f.id)).toEqual(filedThisWeek(world.beforeContent, lastWeek).map((f) => f.id));

    const waitingWas = bigClaimsWaiting(world.beforeContent).map((f) => f.id);
    expect(bigClaimsWaiting(world.afterContent).map((f) => f.id)).toEqual(waitingWas);
  });
});

// ── 5. Check speed ───────────────────────────────────────────────────────────────────────────────

describe("check speed", () => {
  const settings = {
    check_speed_weeks: config.run.pace.check_speed_weeks, check_speed_min_cases: config.run.pace.check_speed_min_cases, rules_v05_from: rulesDate,
  };
  const speedOn = (content: Content, date: string) => checkSpeed(content.findings, content.corrections, checkers, date, settings);

  /** The ids of the batch's findings that check speed's own definition makes cases on `date`, worked out from the records and the rules date alone. */
  function expectedCases(date: string): string[] {
    const asOf = addDays(date, -1);
    const from = addDays(date, -7 * settings.check_speed_weeks);
    return [world.ai, world.none, world.post].filter((f) => {
      const filed = filedAs(f, [], asOf);
      if (!["result", "capability", "check"].includes(filed.kind) || !hasAiRole(filed)) return false;
      const counted = f.rung_history.filter((e) => e.recorded <= asOf && isCountedRung(e.rung)).map((e) => e.date).sort();
      const first = counted[0];
      if (first === undefined || first < from || first > asOf) return false;
      return !(f.first_published < rulesDate && first < rulesDate);
    }).map((f) => f.id).sort();
  }

  it("K1 the change in check speed over the window is exactly the case the post-basis file adds, and the other two add none (the AI file was checked before the rules widened, the other has no AI role)", () => {
    expect(rulesDate <= POST_ENTRY).toBe(true);
    const was = speedOn(world.beforeContent, NEXT);
    const now = speedOn(world.afterContent, NEXT);
    expect(expectedCases(NEXT)).toEqual([world.post.id]);
    expect(now.case_ids.filter((id) => !was.case_ids.includes(id))).toEqual(expectedCases(NEXT));
    expect(was.case_ids.filter((id) => !now.case_ids.includes(id))).toEqual([]);
    expect(now.check_speed.overall.cases).toBe(was.check_speed.overall.cases + 1);
    expect(now.waiting_ids).toEqual(was.waiting_ids);
    // The route of its entry is peer review.
    expect(now.check_speed.by_route.peer_review.cases).toBe(was.check_speed.by_route.peer_review.cases + 1);
    // Its days run from the first public record, 2026-12-05, to the entry on 2026-12-11: six. The stored cases would hide them in a cell that is too few to give a median, so the three
    // new records are read alone with a floor of one case: one case, six days, none at its first record, in the overall cell and in the peer review cell.
    const alone = checkSpeed(world.afterContent.findings.filter((f) => NEW_IDS().includes(f.id)), [], checkers, NEXT, { ...settings, check_speed_min_cases: 1 });
    expect(alone.case_ids).toEqual([world.post.id]);
    expect(alone.check_speed.overall).toEqual({ cases: 1, median_days: 6, at_first_record: 0, too_few: false });
    expect(alone.check_speed.by_route.peer_review).toEqual({ cases: 1, median_days: 6, at_first_record: 0, too_few: false });
    // On P itself the entries are not yet read.
    expect(speedOn(world.afterContent, P)).toEqual(speedOn(world.beforeContent, P));
  });

  it("K2 frameReport()'s speed block agrees with the two checkSpeed() calls: the same window, cells and added ids", () => {
    const r = world.result;
    const report = frameReport({ folder: r.folder, records: r.records!, decided: r.decided!, stored: r.stored!, config, date: P });
    const was = speedOn(world.beforeContent, NEXT).check_speed;
    const now = speedOn(world.afterContent, NEXT).check_speed;
    expect(report.speed).not.toBeNull();
    expect(report.speed!.window).toEqual(now.window);
    expect(report.speed!.before).toEqual(was.overall);
    expect(report.speed!.after).toEqual(now.overall);
    expect(report.speed!.added).toEqual([world.post.id]);
  });
});

// ── 6. Ids, and a second batch ───────────────────────────────────────────────────────────────────

/** The titles of the second batch: far from every stored title, so only a case that means a duplicate makes one. */
const SECOND_NONE_TITLE = "SAMPLE: Seabird counts on a remote island fall by a third";
const SECOND_AI_TITLE = "SAMPLE: A learning system ranks drug leads by how well they bind";

/** A second batch's files: a result with no AI role and one with an AI role, first public after the first batch's. */
function secondFiles(over: { titleOfSecond?: string; doiOfSecond?: number } = {}): Record<string, Data> {
  const none = variantOf(frameNone(), { n: 6, title: SECOND_NONE_TITLE, first: "2026-12-14", row: "L-106", list: "science-boty-2026" });
  // The AI file's explainer uses the term the first batch defined, so it lists it by its glossary id.
  const ai = variantOf(frameAi(), {
    n: over.doiOfSecond ?? 7, title: over.titleOfSecond ?? SECOND_AI_TITLE, first: "2026-12-15", row: "L-107", list: "physics-world-top10-2026", terms: "known",
  });
  return { "2026-12-14-01": none, "2026-12-15-01": ai };
}

function secondRows(): FrameRowText[] {
  return [
    ...batchRows(),
    { id: "L-106", list: "science-boty-2026", item: SECOND_NONE_TITLE, date: "2026-12-14", role: "none", mark: "Keep" },
    { id: "L-107", list: "physics-world-top10-2026", item: SECOND_AI_TITLE, date: "2026-12-15", role: "ai", mark: "Keep" },
  ];
}

describe("ids and a second batch", () => {
  it("I1 a second batch on top of the first written copy continues the 2026 counter: no id repeats, the first batch's files stay byte for byte, and only the archive index and the glossary are rewritten", async () => {
    const second = frameWorld({ batch: "science-boty", files: secondFiles(), decided: frameDecidedText(secondRows()) });
    const r = await buildBatch(second, world.after, P2);
    expect(errorsOf(r.issues)).toEqual([]);
    expect(r.records).not.toBeNull();
    const ids = [...r.records!.ids.values()];
    const last = Number(world.post.id.slice(-4));
    expect(ids).toEqual([`earth-2026-${String(last + 1).padStart(4, "0")}`, `bio-2026-${String(last + 2).padStart(4, "0")}`]);
    const stored = new Set(world.afterContent.findings.map((f) => f.id));
    for (const id of ids) expect(stored.has(id), id).toBe(false);
    expect(new Set([...stored, ...ids]).size).toBe(stored.size + ids.length);
    // The second batch's plan holds new findings and the archive index (no new term: the second AI file lists the term the first batch defined by its glossary id).
    expect([...r.records!.files.keys()]).toEqual([...ids.map((id) => `findings/${id}.json`), "archive-index.json"].sort());

    const second2 = copyContent(world.after);
    const firstBatchFiles = new Map([...filesOf(world.after)].filter(([rel]) => NEW_IDS().some((id) => rel === `findings/${id}.json`)));
    expect(firstBatchFiles.size).toBe(3);
    writePlan(second2, r.records!.files);
    const now = filesOf(second2);
    for (const [rel, text] of firstBatchFiles) expect(now.get(rel), rel).toBe(text);
    expect(now.get("glossary.json")).toBe(filesOf(world.after).get("glossary.json"));
    // Every file of the first world is as it was but the archive index; nothing was deleted.
    const was = filesOf(world.after);
    expect([...now.keys()].filter((rel) => was.get(rel) !== undefined && was.get(rel) !== now.get(rel))).toEqual(["archive-index.json"]);
    expect([...was.keys()].filter((rel) => !now.has(rel))).toEqual([]);
    expect(validateAll(second2, { config }).errors).toEqual([]);
    // The second batch's row of C reads the Landmark with no AI role from the morning after its push day, on top of the stored row and the first batch.
    const content = loaded(second2);
    const row0 = yearRow(countsOn(world.beforeContent, addDays(P2, 1)), 2026) ?? { year: 2026, ai: 0, all: 0 };
    expect(yearRow(countsOn(content, addDays(P2, 1)), 2026)).toEqual({ year: 2026, ai: row0.ai + 2, all: row0.all + 4 });
    expect(yearRow(countsOn(content, P2), 2026)).toEqual({ year: 2026, ai: row0.ai + 1, all: row0.all + 2 });
  });

  it("I2 the same batch built again over the tree that holds it is refused file by file: each of its files duplicates the finding it became", async () => {
    const again = frameWorld({ files: batchFiles(), decided: frameDecidedText(batchRows()) });
    const r = await buildBatch(again, world.after, addDays(P, 1));
    expect(r.ok).toBe(false);
    expect(r.records).toBeNull();
    const duplicates = errorsOf(r.issues).filter((i) => i.code === "DUPLICATE");
    expect(new Set(duplicates.map((i) => i.path.split(":")[0])).size).toBe(3);
    for (const id of NEW_IDS()) expect(duplicates.some((i) => i.message.includes(id)), id).toBe(true);
  });

  it("I3 the same batch built again over the tree before it gives the same files, byte for byte (the dry run is deterministic)", async () => {
    const again = frameWorld({ files: batchFiles(), decided: frameDecidedText(batchRows()) });
    const r = await buildBatch(again, world.before, P);
    expect([...r.records!.files]).toEqual([...world.files]);
  });
});

// ── 7. The Saturday issue's Learn candidates ─────────────────────────────────────────────────────

describe("the Saturday issue", () => {
  /**
   * The issue context of the next Saturday over a folder, read from its stored records. Its metrics are made for that Saturday with no weekly state (status `missing`): the
   * candidates do not read the Pace, and a Saturday's own file does not exist yet on the push day.
   */
  function candidatesOn(dir: string, content: Content): string[] {
    const newest = content.metrics.map((m) => m.date).sort().at(-1)!;
    const previous = MetricsFile.parse(JSON.parse(fs.readFileSync(path.join(dir, "metrics", `${newest}.json`), "utf8")));
    const manifest = InputsManifest.parse(JSON.parse(fs.readFileSync(path.join(dir, "metrics", "inputs", `${newest}.json`), "utf8")));
    const { metrics } = computeMetrics({
      date: SATURDAY, computedAt: `${SATURDAY}T03:20:00+08:00`, settings: metricSettings(), versions: config.versions, weekly: { kind: "none" },
      findings: content.findings, corrections: content.corrections, checkers,
      counters: { config: config.counters.counters, readToday: false, attempts: {}, previous: { readings: previous.counters, inputs: manifest.counters } },
    });
    const built = buildIssueContext({
      date: SATURDAY, builtAt: Date.parse(`${SATURDAY}T03:42:00+08:00`), deadline: Date.parse(`${SATURDAY}T04:10:00+08:00`), config,
      findings: content.findings, corrections: content.corrections, briefs: content.briefs.filter((b) => b.date >= addDays(SATURDAY, -6) && b.date <= SATURDAY),
      issues: content.issues, learn: content.learn, metrics,
    });
    return built.context.learn.candidates.map((c) => c.id);
  }

  it("L1 the batch's Landmarks join the Learn candidates of the next Saturday's context without moving a stored one, and each is a candidate when no stored one outranks it", () => {
    const was = candidatesOn(world.before, world.beforeContent);
    const now = candidatesOn(world.after, world.afterContent);
    for (const id of NEW_IDS()) expect(was, id).not.toContain(id);
    expect(now.length).toBeLessThanOrEqual(10);
    // The ten are the first of one ranking: the stored candidates that stay are the first of the stored ones, in the stored order. Which of the new records reach the ten depends on
    // how many stored Landmarks outrank them (a real batch of 2026 Landmarks will fill the slots) and on which fields the last issues' discoveries cover, so presence is read below.
    const kept = now.filter((id) => !NEW_IDS().includes(id));
    expect(kept).toEqual(was.slice(0, kept.length));
    // Presence: ranked alone, with no stored issue to rotate on and no Learn piece to retell, every record of the batch is a candidate, on the rotation reason.
    const alone = learnCandidates({
      date: SATURDAY, findings: world.afterContent.findings.filter((f) => NEW_IDS().includes(f.id)), corrections: [], issues: [], learn: [], checkers,
    });
    expect(alone.map((c) => c.id).sort()).toEqual([...NEW_IDS()].sort());
    for (const c of alone) expect(c.reasons, c.id).toContain("rotation");
  });
});

// ── 8. The content pin of tests/ledger-stats.test.ts ─────────────────────────────────────────────

describe("the content pin of tests/ledger-stats.test.ts, over the copy with the batch present", () => {
  /** The pin's tally: Landmarks at a counted rung with an entry at a counted rung recorded on or before D - 1, by year (all, ai), with no Landmark bar. */
  function noBar(content: Content, date: string): Map<number, [number, number]> {
    const asOf = addDays(date, -1);
    const tally = new Map<number, [number, number]>();
    for (const finding of content.findings) {
      const filed = filedAs(finding, content.corrections, asOf);
      if (filed.significance !== "landmark" || !isCounted(filed)) continue;
      if (!filed.rung_history.some((e) => e.recorded <= asOf && isCountedRung(e.rung))) continue;
      const year = Number(filed.first_published.slice(0, 4));
      const row = tally.get(year) ?? [0, 0];
      row[1] += 1;
      if (hasAiRole(filed)) row[0] += 1;
      tally.set(year, row);
    }
    return tally;
  }

  it("P1 at every stored metrics date, C equals the tally with no bar and the stored file's own landmarks block, with the batch's entries recorded after those dates", () => {
    for (const file of world.afterContent.metrics) {
      const tally = noBar(world.afterContent, file.date);
      const { landmarks } = countsOn(world.afterContent, file.date);
      for (const row of landmarks.by_year) expect([row.ai, row.all], `${file.date} ${row.year}`).toEqual(tally.get(row.year) ?? [0, 0]);
      expect(landmarks, file.date).toEqual(file.landmarks);
    }
  });

  it("P2 the pin holds at the stored dates only because it reads entries by the day they were recorded: on P + 1 the tally with no bar counts the post-basis Landmark too, and C does not", () => {
    const t0 = noBar(world.beforeContent, NEXT).get(2026) ?? [0, 0];
    expect(noBar(world.afterContent, NEXT).get(2026)).toEqual([t0[0] + 2, t0[1] + 3]);
    const c0 = yearRow(countsOn(world.beforeContent, NEXT), 2026) ?? { year: 2026, ai: 0, all: 0 };
    const row = yearRow(countsOn(world.afterContent, NEXT), 2026)!;
    expect([row.ai, row.all]).toEqual([c0.ai + 1, c0.all + 2]);
    // A tally that skipped the recorded-date filter would count all three at the stored dates as well: the three records are 2026 Landmarks at a counted rung ...
    const unfiltered = (content: Content): number =>
      content.findings.filter((f) => f.significance === "landmark" && isCounted(f) && f.first_published.startsWith("2026")).length;
    expect(unfiltered(world.afterContent) - unfiltered(world.beforeContent)).toBe(NEW_IDS().length);
    // ... and yet, at the newest stored date, the pin's own tally with the batch present is the tally without it.
    const stored = world.afterContent.metrics.at(-1)!.date;
    expect(noBar(world.afterContent, stored).get(2026) ?? [0, 0]).toEqual(noBar(world.beforeContent, stored).get(2026) ?? [0, 0]);
  });
});

// ── 9. A morning that files what a batch holds ───────────────────────────────────────────────────

describe("a morning and a batch that file the same result", () => {
  /** The day the morning's finding was first public: two days before the push day. */
  const MORNING_FIRST = addDays(P, -2);
  /** The morning's finding of the push day: the first batch's AI record, filed as a new finding on P, with its own title, DOI and address. */
  function morningFinding(over: { title: string; doi: string; url: string }): Finding {
    const a = structuredClone(world.ai);
    const last = Number(world.post.id.slice(-4));
    return Finding.parse({
      ...a,
      id: `bio-2026-${String(last + 1).padStart(4, "0")}`,
      title: { en: over.title, zh: null },
      history: false,
      first_brief: P,
      briefs: [P],
      first_published: MORNING_FIRST,
      terms: a.terms,
      rung_history: a.rung_history.map((e) => ({ ...e, date: MORNING_FIRST, recorded: P, by: "agent" as const })),
      sources: a.sources.map((s, i) => ({ ...s, url: i === 0 ? over.url : s.url.replace(/\/?$/, "-morning/"), doi: i === 0 ? over.doi : null, seen_as: "pack" as const, added: P })),
      artefacts: { ...a.artefacts, doi: [over.doi] },
      updated: P,
    });
  }

  /** A copy of the tree after the first batch with a finding the morning of P filed. */
  function withMorning(f: Finding): string {
    const dir = copyContent(world.after);
    fs.writeFileSync(path.join(dir, "findings", `${f.id}.json`), jsonText(f, Finding));
    return dir;
  }

  const TITLE = SECOND_AI_TITLE;

  it("D1 a finding the morning filed on the push day with a batch file's title makes the second batch refuse that file with DUPLICATE and leaves the other file clean", async () => {
    const dir = withMorning(morningFinding({ title: TITLE, doi: "10.1371/ut-sample-frame-0009", url: "https://journals.plos.org/plosone/article/ut-sample-frame-0009" }));
    const second = frameWorld({ batch: "science-boty", files: secondFiles(), decided: frameDecidedText(secondRows()) });
    const r = await buildBatch(second, dir, P2);
    expect(r.ok).toBe(false);
    expect(r.records).toBeNull();
    const errors = errorsOf(r.issues);
    expect(errors.map((i) => i.code)).toEqual(["DUPLICATE"]);
    expect(errors[0]!.path.startsWith("findings/2026-12-15-01.json")).toBe(true);
    expect(errors[0]!.message).toContain("bio-2026-");
    // The same batch over the tree without the morning's finding is clean.
    expect(errorsOf((await buildBatch(second, world.after, P2)).issues)).toEqual([]);
  });

  it("D2 a DOI is caught in both directions: a batch file with the DOI of a morning's finding is refused, and a morning's pack candidate with the DOI of a batch finding is marked with that finding from the morning after the push", async () => {
    const morning = morningFinding({ title: "SAMPLE: A network names a new pairing of two drug classes", doi: "10.1371/ut-sample-frame-0010", url: "https://journals.plos.org/plosone/article/ut-sample-frame-0010" });
    const dir = withMorning(morning);
    const same = frameWorld({ batch: "science-boty", files: secondFiles({ doiOfSecond: 10 }), decided: frameDecidedText(secondRows()) });
    const r = await buildBatch(same, dir, P2);
    const errors = errorsOf(r.issues);
    expect(errors.map((i) => i.code)).toEqual(["DUPLICATE"]);
    expect(errors[0]!.path.startsWith("findings/2026-12-15-01.json")).toBe(true);
    expect(errors[0]!.message).toContain(morning.id);

    // The morning's side: a pack candidate with the DOI of a batch finding is marked with that finding, from the morning after the push (its sources were added on P).
    const doi = world.ai.artefacts.doi[0]!;
    const candidate = { doi, arxiv: null, trial: [] };
    const marked = (date: string): string | null => storedFindingOf(candidate, storedIndex(storedAsOf(world.afterContent.findings, date)));
    expect(marked(NEXT)).toBe(world.ai.id);
    expect(marked(P)).toBeNull();
    expect(storedFindingOf(candidate, storedIndex(storedAsOf(world.beforeContent.findings, NEXT)))).toBeNull();
  });
});

// ── 10. What a frame commit may hold ─────────────────────────────────────────────────────────────

describe("the files a frame commit may hold", () => {
  const log = (): ((line: string) => void) => () => {};

  it("F1 the plan the batch built is a legal commit over the tree before it, and the same plan is refused over the tree after it (its findings exist)", () => {
    expect(() => checkLedgerFrameFiles({ dir: world.before, log: log() }, world.files.keys())).not.toThrow();
    const lines: string[] = [];
    let thrown: unknown;
    try {
      checkLedgerFrameFiles({ dir: world.after, log: (l) => void lines.push(l) }, world.files.keys());
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(PublishError);
    expect((thrown as PublishError).message).toBe("already published");
    expect(lines[0]).toMatch(/^content\/findings\/.+\.json already exists: a published record is never written again\.$/);
  });

  it("F2 a stored file that is no finding, glossary or archive row is refused with its path: a brief, a day file, an issue, a Learn piece, a metrics file, an inputs manifest, a status file, a correction and the Pace state", () => {
    const real = (dir: string, sub: string): string => path.posix.join(sub, fs.readdirSync(path.join(dir, sub)).filter((n) => n.endsWith(".json")).sort()[0]!);
    const strangers = [
      real(world.before, "briefs"), real(world.before, "issues"), real(world.before, "learn"), real(world.before, "metrics"), real(world.before, "metrics/inputs"),
      real(world.before, "status"), "corrections.json", "reports.json", "state/pace-weekly.json",
    ];
    for (const rel of strangers) {
      const plan = [...world.files.keys(), rel];
      expect(() => checkLedgerFrameFiles({ dir: world.before, log: log() }, plan), rel).toThrow(`content/${rel} is no file of a ledger-frame commit.`);
      // A stranger is refused whatever its place in the list.
      expect(() => checkLedgerFrameFiles({ dir: world.before, log: log() }, [rel, ...world.files.keys()]), rel).toThrow(`content/${rel} is no file of a ledger-frame commit.`);
    }
  });

  it("F3 a plan with no archive index or no finding is not a frame commit", () => {
    const noIndex = [...world.files.keys()].filter((rel) => rel !== "archive-index.json");
    expect(() => checkLedgerFrameFiles({ dir: world.before, log: log() }, noIndex)).toThrow("no archive-index.json");
    expect(() => checkLedgerFrameFiles({ dir: world.before, log: log() }, ["archive-index.json", "glossary.json"])).toThrow("no finding");
  });
});

// ── 11. Writing the plan again ───────────────────────────────────────────────────────────────────

describe("writing the same plan twice", () => {
  it("R1 changes no byte: the folder after a second write is the folder after the first, and the validator says the same", () => {
    const dir = copyContent(world.after);
    const first = filesOf(dir);
    writePlan(dir, world.files);
    expect(filesOf(dir)).toEqual(first);
    expect(first).toEqual(filesOf(world.after));
    const a = validateAll(dir, { config });
    const b = validateAll(world.after, { config });
    expect(a.issues.map((i) => [i.code, i.severity, i.path])).toEqual(b.issues.map((i) => [i.code, i.severity, i.path]));
    expect(a.errors).toEqual([]);
  });
});

// ── The real content/ ────────────────────────────────────────────────────────────────────────────

describe("the real content/", () => {
  it("Z1 is byte for byte what it was when this file started: every case worked in a copy", () => {
    expect(filesOf(REAL_CONTENT)).toEqual(realAtStart);
    expect(realAtStart.size).toBeGreaterThan(100);
  });
});
