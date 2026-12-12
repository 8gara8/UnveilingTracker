// The worlds the catch-up's publish path is tested in (SPEC §8.14 "The push"): the catch-up files of `fixtures/src/catchup.ts` written as a
// run finds them (`seed/catchup/`, `docs/reports/catchup/decided.md`), a stored world as `content/`, the tree the dry run writes (which is what a push
// commits, with the stored records beside it), and a harness (a bare remote and a clone, tests/helpers/harness.ts) seeded with all of it. Nothing here
// touches the network: every page the files cite is answered from `fixtures/feeds/` through `UT_FIXTURE_FEEDS`.
// New for this project; Cyber has no catch-up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { catchUpSet, findingBio, type CatchUpSet, type FindingData } from "@/fixtures/src/catchup";
import { loadConfig, type LoadedConfig } from "@/lib/config";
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

// ── The 2026 Landmark frame (SPEC §8.15) ─────────────────────────────────────────────────────────

/**
 * Where the frame's decided file is, written here as a literal so that this helper, which every catch-up test loads, does not import the frame's library:
 * tests/ledger-frame.test.ts checks that `FRAME_DECIDED_FILE` of the library is this path.
 */
export const FRAME_DECIDED_PATH = "docs/reports/frame-2026/decided.md";
/** The batch name of the frame worlds: the folder under `seed/ledger-frame/`. */
export const FRAME_BATCH = "pw-top10";
/** The two files of the base frame batch, as `findings/<stem>.json`: an AI Landmark of biology and a Landmark of earth made without AI. */
export const FRAME_FILE_AI = "2026-03-02-01";
export const FRAME_FILE_NONE = "2026-04-01-01";
/** The pages the AI file cites: its paper (a page of `fixtures/feeds/`) and two expert reactions (pages the verify tests write into their own feeds folder). */
export const FRAME_REACTION_1 = "https://www.sciencemediacentre.org/expert-reaction-to-ut-sample-frame-antibiotic/";
export const FRAME_REACTION_2 = "https://www.sciencemediacentre.org/expert-reaction-to-ut-sample-frame-antibiotic-two/";
export const FRAME_NONE_URL = "https://journals.plos.org/plosone/article/ut-sample-frame-0002";
export const FRAME_NONE_DOI = "10.1371/ut-sample-frame-0002";
export const FRAME_NONE_REACTION_1 = "https://www.sciencemediacentre.org/expert-reaction-to-ut-sample-frame-glacier/";
export const FRAME_NONE_REACTION_2 = "https://www.sciencemediacentre.org/expert-reaction-to-ut-sample-frame-glacier-two/";
/** The quotes of the reactions, as the pages the verify tests write say them. */
export const FRAME_QUOTE_1 = "The tests were careful, and the result deserves a repeat in other labs";
export const FRAME_QUOTE_2 = "A cleared infection in mice is a real step that still needs a safety trial";

const reactionSource = (id: string, url: string, title: string, at: string): Record<string, any> => ({
  id, kind: "reaction", title, publisher: "Science Media Centre", affiliation: null, url, doi: null, published_at: at,
});

/**
 * The AI Landmark of the base batch (row L-101, listed by Physics World's Top 10): `findingBio()`'s paper (so a verify run reads a page of `fixtures/feeds/`),
 * filed as a Landmark, with the two reactions from two outside affiliations that LANDMARK_BASIS asks for. Biology, first public on 2026-03-02.
 */
export function frameAi(): FindingData {
  const f = findingBio();
  return {
    ...f,
    longlist_id: "L-101",
    significance: "landmark",
    ledger_frame: "physics-world-top10-2026",
    sources: [
      ...f.sources,
      reactionSource("s2", FRAME_REACTION_1, "SAMPLE: Expert reaction to a model-proposed antibiotic", "2026-03-03T10:00:00+08:00"),
      reactionSource("s3", FRAME_REACTION_2, "SAMPLE: A second expert reaction to a model-proposed antibiotic", "2026-03-03T14:00:00+08:00"),
    ],
    reactions: [
      { source_id: "s2", who: "Oren Nominal (SAMPLE)", affiliation: "Kestrel College", quote: FRAME_QUOTE_1 },
      { source_id: "s3", who: "Sana Provisional (SAMPLE)", affiliation: "Northgate University", quote: FRAME_QUOTE_2 },
    ],
  };
}

/**
 * The Landmark of the base batch made without AI (row L-102, listed by the science magazine's Breakthrough of the Year): earth, peer review, two outside
 * reactions, first public on 2026-04-01. Its sources are pages no fixture serves, so only the offline checks and the build read it.
 */
export function frameNone(): FindingData {
  return {
    longlist_id: "L-102",
    field: "earth",
    subfield: "geology",
    kind: "result",
    title: "SAMPLE: A drilling team dates a buried ice layer",
    explainer: {
      found: "A field team drilled a core from a buried ice layer. Their dating placed the layer about 4,000 years earlier than older maps had it. The team measured 12 samples.",
      matters: "The date of the last thaw sets the start of many climate records. A shift of 4,000 years moves every record that is tied to it.",
      ai_helped: null,
      how_sure: "Checked. PLOS ONE published the paper after peer review. The drilling team wrote it, and no other team has drilled the same core.",
      background: "Ice layers keep a record of the air and the weather that fell on them long ago.",
      could_lead: "If the date holds, other climate records may be moved to match. Other teams must date their own cores first.",
    },
    go_deeper: ["s1"],
    ai: { role: "none", confidence: null, systems: [], evidence: [] },
    significance: "landmark",
    big_if_holds: null,
    ledger_frame: "science-boty-2026",
    rung_history: [{ rung: "checked", date: "2026-04-01", source_id: "s1", route: "peer_review", checks: [], note: null }],
    sources: [
      {
        id: "s1", kind: "paper", title: "SAMPLE: A buried ice layer is about 4,000 years older than mapped", publisher: "PLOS ONE", affiliation: null,
        url: FRAME_NONE_URL, doi: FRAME_NONE_DOI, published_at: "2026-04-01T22:00:00+08:00",
      },
      reactionSource("s2", FRAME_NONE_REACTION_1, "SAMPLE: Expert reaction to a dated ice layer", "2026-04-02T10:00:00+08:00"),
      reactionSource("s3", FRAME_NONE_REACTION_2, "SAMPLE: A second expert reaction to a dated ice layer", "2026-04-02T14:00:00+08:00"),
    ],
    reactions: [
      { source_id: "s2", who: "Dara Placeholder (SAMPLE)", affiliation: "Eastvale Institute", quote: "The dating method is sound and the samples were handled well" },
      { source_id: "s3", who: "Ilan Stand-in (SAMPLE)", affiliation: "Ravenhurst University", quote: "A shift this size will make every team revisit its own cores" },
    ],
    artefacts: { doi: [FRAME_NONE_DOI], arxiv: [], lean: [], trial: [], pdb: [], released: [] },
    figure: null,
    who: [{ name: "Sample Drilling Team (SAMPLE)", ror: null }],
    terms: [],
    related: [],
    first_published: "2026-04-01",
  };
}

/** One row of a decided file as the tests write it (the cells as the file holds them, so a test can break one). */
export interface FrameRowText {
  id: string;
  list: string;
  item: string;
  date: string;
  role: string;
  mark: string;
}

/** The base table: the two kept rows of the batch and one dropped row. */
export function frameRows(): FrameRowText[] {
  return [
    { id: "L-101", list: "physics-world-top10-2026", item: "SAMPLE: A model proposes an antibiotic that works in mice", date: "2026-03-02", role: "ai", mark: "Keep" },
    { id: "L-102", list: "science-boty-2026", item: "SAMPLE: A drilling team dates a buried ice layer", date: "2026-04-01", role: "none", mark: "Keep" },
    { id: "L-103", list: "science-boty-2026", item: "SAMPLE: A prize for a body of work", date: "unknown", role: "none", mark: "Drop (not_a_result)" },
  ];
}

/** `docs/reports/frame-2026/decided.md` as the frame writes it: the answer line, then the table. */
export function frameDecidedText(rows: readonly FrameRowText[] = frameRows(), answer = "Non-AI Landmarks answer: Keep"): string {
  return [
    "# SAMPLE decisions on the 2026 Landmark frame",
    "",
    "A sample of `docs/reports/frame-2026/decided.md`, invented for tests.",
    "",
    ...(answer === "" ? [] : [answer, ""]),
    "| ID | List | Item | First public record | AI role | Mark |",
    "|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${[r.id, r.list, r.item, r.date, r.role, r.mark].join(" | ")} |`),
    "",
  ].join("\n");
}

/** What `frameWorld()` is given. */
export interface FrameWorldOptions {
  /** The batch's finding files by stem; default the two of the base batch. */
  files?: Record<string, FindingData>;
  /** The text of the decided file; default `frameDecidedText()`. */
  decided?: string;
  /** The stored world written as `content/`; default `storedWorld()`. */
  stored?: StoredWorld;
  /** The batch name, the folder under `seed/ledger-frame/`; default `FRAME_BATCH`. */
  batch?: string;
}

/** A temporary root laid out as a frame run finds it. */
export interface FrameWorld {
  /** The repository root: `config/`, `content/`, `seed/ledger-frame/<batch>/` and `docs/reports/frame-2026/decided.md`. */
  root: string;
  batch: string;
  /** The batch folder, absolute. */
  dir: string;
  /** The batch folder as `--in` names it, relative to the root. */
  inDir: string;
  contentDir: string;
  config: LoadedConfig;
  stored: StoredWorld;
  /** Writes (or replaces) one finding file of the batch. */
  put: (stem: string, value: unknown) => void;
  /** Replaces the decided file. */
  setDecided: (text: string) => void;
}

/**
 * A frame world: a copy of `config/`, the stored world as `content/`, the batch's files under `seed/ledger-frame/<batch>/findings/` and the decided file. The
 * folder is under the system's temporary folder and `removeCatchUpRoots()` deletes it. Nothing is read from the network.
 */
export function frameWorld(o: FrameWorldOptions = {}): FrameWorld {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ut-frame-"));
  roots.push(root);
  fs.cpSync(path.join(REPO, "config"), path.join(root, "config"), { recursive: true });
  const stored = o.stored ?? storedWorld();
  const contentDir = path.join(root, "content");
  writeWorld(contentDir, stored);
  const batch = o.batch ?? FRAME_BATCH;
  const inDir = `seed/ledger-frame/${batch}`;
  const dir = path.join(root, inDir);
  const putFile = (stem: string, value: unknown): void => put(path.join(dir, "findings", `${stem}.json`), value);
  fs.mkdirSync(path.join(dir, "findings"), { recursive: true });
  for (const [stem, value] of Object.entries(o.files ?? { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: frameNone() })) putFile(stem, value);
  const setDecided = (text: string): void => {
    fs.mkdirSync(path.join(root, path.dirname(FRAME_DECIDED_PATH)), { recursive: true });
    fs.writeFileSync(path.join(root, FRAME_DECIDED_PATH), text);
  };
  setDecided(o.decided ?? frameDecidedText());
  return { root, batch, dir, inDir, contentDir, config: loadConfig(path.join(root, "config")), stored, put: putFile, setDecided };
}

const feedPage = (title: string, ...paras: string[]): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="citation_article_type" content="Research Article">`
  + `<meta name="citation_doi" content="${FRAME_NONE_DOI}"></head><body><article><h1>${title}</h1>${paras.map((p) => `<p>${p}</p>`).join("")}</article></body></html>`;

/**
 * A folder for `UT_FIXTURE_FEEDS` that answers every page the base batch cites: the catch-up fixture's paper (the AI file's), the two reactions to it, the
 * earth file's paper and its two reactions. The pages say what the files quote and the numbers their explainers use, and nothing else. A folder under the
 * system's temporary folder, which `removeCatchUpRoots()` deletes.
 */
export function frameFeeds(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ut-frame-feeds-"));
  roots.push(dir);
  fs.mkdirSync(path.join(dir, "pages"));
  const index: Record<string, { file: string; content_type: string }> = {};
  const add = (url: string, name: string, html: string): void => {
    fs.writeFileSync(path.join(dir, "pages", name), html);
    index[url] = { file: `pages/${name}`, content_type: "text/html; charset=utf-8" };
  };
  const fixtures = JSON.parse(fs.readFileSync(path.join(FEEDS_DIR, "index.json"), "utf8")) as Record<string, { file: string }>;
  const paper = findingBio().sources[0].url as string;
  add(paper, "paper.html", fs.readFileSync(path.join(FEEDS_DIR, fixtures[paper]!.file), "utf8"));
  add(FRAME_REACTION_1, "reaction-1.html", feedPage("SAMPLE: Expert reaction", `Oren Nominal (SAMPLE), Kestrel College, said: ${FRAME_QUOTE_1}.`));
  add(FRAME_REACTION_2, "reaction-2.html", feedPage("SAMPLE: A second expert reaction", `Sana Provisional (SAMPLE), Northgate University, said: ${FRAME_QUOTE_2}.`));
  add(FRAME_NONE_URL, "none-paper.html", feedPage(
    "SAMPLE: A buried ice layer is about 4,000 years older than mapped",
    "A field team drilled a core from a buried ice layer. Their dating placed the layer about 4,000 years earlier than older maps had it. The team measured 12 samples.",
    `DOI ${FRAME_NONE_DOI}.`,
  ));
  add(FRAME_NONE_REACTION_1, "none-reaction-1.html", feedPage("SAMPLE: Expert reaction", "Dara Placeholder (SAMPLE), Eastvale Institute, said: The dating method is sound and the samples were handled well."));
  add(FRAME_NONE_REACTION_2, "none-reaction-2.html", feedPage("SAMPLE: A second expert reaction", "Ilan Stand-in (SAMPLE), Ravenhurst University, said: A shift this size will make every team revisit its own cores."));
  fs.writeFileSync(path.join(dir, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
  return dir;
}
