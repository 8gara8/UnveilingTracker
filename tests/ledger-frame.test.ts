// scripts/lib/ledger-frame.ts (SPEC §8.15): the library of the 2026 Landmark frame. What a batch folder holds and what is a stray, the
// closed list of frame names, the decided file and every refusal it makes, the structure checks, the stored finding a file becomes (seed-shaped, provenance never
// stored), the ids and terms the push gives, the records built for `publishFrame()`, `--verify` with and without pages, and the report that reads Pace C's
// 2026 row before and after. Offline: the files are written to a temporary root that holds a copy of `config/` and a stored world as the content folder
// (tests/helpers/catchup-world.ts, `frameWorld()`), and the pages a verify run reads are answered from a folder of the test's own through `UT_FIXTURE_FEEDS`.
// The push itself (`publishFrame()`) has its tests in tests/ledger-frame-publish.test.ts. New for this project; Cyber has no frame.
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig, rulesV05From } from "@/lib/config";
import { addDays, daysBetween } from "@/lib/dates";
import type { fetchFeed } from "@/lib/feeds/http";
import { jsonText } from "@/lib/json";
import { compareFindingIds } from "@/lib/ids";
import { ancientTextsAi } from "@/lib/metrics/counters";
import { landmarkCounts } from "@/lib/metrics/ledger-stats";
import { Finding } from "@/lib/schema/finding";
import { Term } from "@/lib/schema/glossary";
import { ArchiveIndex } from "@/lib/schema/misc";
import { normalizeUrl } from "@/lib/urls";
import { validateAll, type ValidationIssue } from "@/lib/validate";
import { dryRunStamp, judgeCatchUpFinding, parseDecided, readStored, type Stored } from "@/scripts/lib/catchup";
import { decidedText } from "@/fixtures/src/catchup";
import { InputError } from "@/scripts/ledger-seed";
import {
  DROP_RATE_GAP, DROP_RATE_MIN_ROWS, DROP_REASONS, FRAME_DECIDED_FILE, FRAME_LISTS, buildLedgerFrameRecords, dropRateNotice, frameListProblem, frameLists, frameReport,
  frameStructureIssues, ledgerFrameFindingOf, parseFrameDecided, readFrameFiles, verifyLedgerFrame, type FrameCounts, type FrameDecided, type FrameFolder,
} from "@/scripts/lib/ledger-frame";
import type { FramePlan } from "@/scripts/publish";
import {
  CODE_COMMIT, FRAME_BATCH, FRAME_DECIDED_PATH, FRAME_FILE_AI, FRAME_FILE_NONE, FRAME_NONE_URL, PUSH_DAY, filesOf, frameAi, frameDecidedText, frameFeeds, frameNone, frameRows, frameWorld,
  removeCatchUpRoots, snapshotOf, type FrameRowText, type FrameWorld,
} from "./helpers/catchup-world";
import { deepFreeze, storedWorld, writeWorld } from "./helpers/stored-world";

vi.setConfig({ testTimeout: 60_000 });

const ROOT = path.join(__dirname, "..");
const config = loadConfig(path.join(ROOT, "config"));
const CHECKER_IDS = config.checkers.checkers.map((c) => c.id);
const D = PUSH_DAY;
const STAMP = dryRunStamp(D, CODE_COMMIT);
/** The ids the base batch is given: biology after the stored `phys-2026-0003`, then earth. */
const AI_ID = "bio-2026-0004";
const NONE_ID = "earth-2026-0005";

const savedFeeds = process.env.UT_FIXTURE_FEEDS;
afterEach(() => {
  if (savedFeeds === undefined) delete process.env.UT_FIXTURE_FEEDS;
  else process.env.UT_FIXTURE_FEEDS = savedFeeds;
});
afterAll(removeCatchUpRoots);

const errorsOf = (issues: readonly ValidationIssue[]): ValidationIssue[] => issues.filter((i) => i.severity === "error");
const warningsOf = (issues: readonly ValidationIssue[]): ValidationIssue[] => issues.filter((i) => i.severity === "warning");
const pairs = (issues: readonly ValidationIssue[]): [string, string][] => issues.map((i) => [i.code, i.path]);
const decidedOf = (w: FrameWorld): FrameDecided => parseFrameDecided(fs.readFileSync(path.join(w.root, FRAME_DECIDED_FILE), "utf8")).decided;

/** The structure checks of a world as the verify runs them, over what its folder and decided file hold. */
function structure(w: FrameWorld, runDate: string = D, checkerIds: readonly string[] = CHECKER_IDS): ValidationIssue[] {
  return frameStructureIssues(readFrameFiles(w.dir).folder, decidedOf(w), readStored(w.contentDir), { runDate, checkerIds });
}

/** A copy of a file builder's result with `change` applied. */
function edited(make: () => Record<string, any>, change: (f: Record<string, any>) => void): Record<string, any> {
  const f = make();
  change(f);
  return f;
}

/** The base table with one row changed. */
function rowsWith(id: string, change: Partial<FrameRowText>): FrameRowText[] {
  return frameRows().map((r) => (r.id === id ? { ...r, ...change } : r));
}

/** The records of a world's batch, built offline (no hashes). */
function build(w: FrameWorld, stored: Stored = readStored(w.contentDir)): ReturnType<typeof buildLedgerFrameRecords> {
  return buildLedgerFrameRecords({ folder: readFrameFiles(w.dir).folder, config, stored, stamp: STAMP, hashes: {} });
}

/** The stored world with a finding of another id added (a copy of the protein finding with `change` applied). */
function withStored(id: string, change: (f: Record<string, any>) => void) {
  const stored = storedWorld();
  const copy = structuredClone(stored.findings.find((f) => f.id === "bio-2026-0001")!) as unknown as Record<string, any>;
  copy.id = id;
  change(copy);
  stored.findings.push(Finding.parse(copy));
  return stored;
}

/** The stored world with the glossary term the AI file defines already in it (the glossary file is in id order, so the term is put in its place). */
function withTerm() {
  const stored = storedWorld();
  stored.terms.push(Term.parse({
    id: "antimicrobial-resistance", en: { term: "antimicrobial resistance", definition: "When germs survive the medicines that used to kill them." }, zh: null,
    fields: ["biology"], first_finding: "bio-2026-0001", first_learn: null, first_date: "2026-11-18",
  }));
  stored.terms.sort((a, b) => (a.id < b.id ? -1 : 1));
  return stored;
}

// ── Reading a batch folder ───────────────────────────────────────────────────────────────────────

describe("readFrameFiles: the folder of a batch", () => {
  it("FR1 a clean batch reads: the batch is the folder's name, the files load in name order, nothing is an issue", () => {
    const w = frameWorld();
    const r = readFrameFiles(w.dir);
    expect(r.issues).toEqual([]);
    expect(r.folder.batch).toBe(FRAME_BATCH);
    expect(r.folder.findings.map((f) => [f.name, f.stem, f.file.longlist_id])).toEqual([
      [`findings/${FRAME_FILE_AI}.json`, FRAME_FILE_AI, "L-101"],
      [`findings/${FRAME_FILE_NONE}.json`, FRAME_FILE_NONE, "L-102"],
    ]);
  });

  it("FR2 the batch name is the folder's name, read through lib/frame-batch.ts: capitals, underscores, a leading hyphen and 31 characters are refused", () => {
    for (const bad of ["PW-top10", "pw_top10", "-pw", "pw--top10", "pw-", "a".repeat(31)]) {
      const w = frameWorld({ batch: bad });
      const r = readFrameFiles(w.dir);
      expect(pairs(r.issues), bad).toEqual([["SCHEMA", "(batch)"]]);
      expect(r.folder.batch).toBe(bad);
    }
    // 30 characters is the limit and is a batch.
    const ok = frameWorld({ batch: "a".repeat(30) });
    expect(readFrameFiles(ok.dir).issues).toEqual([]);
  });

  it("FR3 a folder that cannot be read throws InputError", () => {
    const w = frameWorld();
    expect(() => readFrameFiles(path.join(w.root, "seed", "ledger-frame", "no-such-batch"))).toThrow(InputError);
  });

  it("FR4 issue.json and learn/ are strays of a frame batch, as is any other file or folder beside findings/", () => {
    const w = frameWorld();
    fs.writeFileSync(path.join(w.dir, "issue.json"), "{}");
    fs.mkdirSync(path.join(w.dir, "learn"));
    fs.writeFileSync(path.join(w.dir, "NOTES.txt"), "x");
    fs.mkdirSync(path.join(w.dir, "extra"));
    const r = readFrameFiles(w.dir);
    expect(pairs(r.issues)).toEqual([["SCHEMA", "NOTES.txt"], ["SCHEMA", "extra"], ["SCHEMA", "issue.json"], ["SCHEMA", "learn"]]);
    expect(r.issues.every((i) => i.severity === "error")).toBe(true);
    expect(r.issues.find((i) => i.path === "issue.json")!.message).toContain("holds findings/ and nothing else");
    // The files themselves still load, so a second problem is not hidden by the first.
    expect(r.folder.findings).toHaveLength(2);
  });

  it("FR5 a sub-folder, a file with a wrong name and a symbolic link inside findings/ are strays; a hidden file is not read", () => {
    const w = frameWorld();
    fs.mkdirSync(path.join(w.dir, "findings", "old"));
    fs.writeFileSync(path.join(w.dir, "findings", "draft.json"), "{}");
    fs.writeFileSync(path.join(w.dir, "findings", "2026-05-01-01.txt"), "x");
    fs.writeFileSync(path.join(w.dir, "findings", "2026-5-1-1.json"), "{}");
    fs.writeFileSync(path.join(w.dir, "findings", ".hidden.json"), "{}");
    fs.symlinkSync(path.join(w.dir, "findings", `${FRAME_FILE_AI}.json`), path.join(w.dir, "findings", "2026-05-02-01.json"));
    const r = readFrameFiles(w.dir);
    expect(pairs(r.issues)).toEqual([
      ["SCHEMA", "findings/2026-05-01-01.txt"], ["SCHEMA", "findings/2026-05-02-01.json"], ["SCHEMA", "findings/2026-5-1-1.json"],
      ["SCHEMA", "findings/draft.json"], ["SCHEMA", "findings/old"],
    ]);
    expect(r.issues[0]!.message).toContain("<first_published>-<nn>.json");
    expect(r.folder.findings.map((f) => f.stem)).toEqual([FRAME_FILE_AI, FRAME_FILE_NONE]);
  });

  it("FR6 a file whose name's date is not its first_published is an issue at that file, and is left out", () => {
    const w = frameWorld();
    fs.renameSync(path.join(w.dir, "findings", `${FRAME_FILE_NONE}.json`), path.join(w.dir, "findings", "2026-04-02-01.json"));
    const r = readFrameFiles(w.dir);
    expect(pairs(r.issues)).toEqual([["SCHEMA", "findings/2026-04-02-01.json: first_published"]]);
    expect(r.issues[0]!.message).toContain("named for 2026-04-02 but its first_published is 2026-04-01");
    expect(r.folder.findings.map((f) => f.stem)).toEqual([FRAME_FILE_AI]);
  });

  it("FR7 a file that is not JSON, breaks the CatchUpFinding schema or holds an invisible character is an issue at that file, said of the frame", () => {
    const w = frameWorld();
    fs.writeFileSync(path.join(w.dir, "findings", "2026-05-01-01.json"), "{ not json");
    w.put("2026-05-02-01", edited(frameNone, (f) => { f.first_published = "2026-05-02"; delete f.explainer; }));
    w.put("2026-05-03-01", edited(frameNone, (f) => { f.first_published = "2026-05-03"; f.title = `SAMPLE: A drilling team${String.fromCharCode(0x200b)} dates a layer`; }));
    const r = readFrameFiles(w.dir);
    const at = (p: string): ValidationIssue[] => r.issues.filter((i) => i.path === p || i.path.startsWith(`${p}: `));
    expect(at("findings/2026-05-01-01.json")).toHaveLength(1);
    expect(at("findings/2026-05-01-01.json")[0]!.message).toContain("not valid JSON");
    expect(at("findings/2026-05-01-01.json")[0]!.hint).toBe("A frame file is one JSON object.");
    expect(at("findings/2026-05-02-01.json").length).toBeGreaterThan(0);
    expect(at("findings/2026-05-03-01.json").length).toBeGreaterThan(0);
    expect(r.folder.findings.map((f) => f.stem)).toEqual([FRAME_FILE_AI, FRAME_FILE_NONE]);
  });

  it("FR8 a batch with no findings/ folder, and one with an empty findings/ folder, are issues", () => {
    const w = frameWorld();
    fs.rmSync(path.join(w.dir, "findings"), { recursive: true });
    expect(pairs(readFrameFiles(w.dir).issues)).toEqual([["SCHEMA", "findings"]]);
    fs.mkdirSync(path.join(w.dir, "findings"));
    const empty = readFrameFiles(w.dir);
    expect(pairs(empty.issues)).toEqual([["SCHEMA", "findings"]]);
    expect(empty.issues[0]!.message).toContain("holds no file");
    expect(empty.folder.findings).toEqual([]);
  });

  it("FR9 a findings entry that is a file and not a folder is an issue", () => {
    const w = frameWorld();
    fs.rmSync(path.join(w.dir, "findings"), { recursive: true });
    fs.writeFileSync(path.join(w.dir, "findings"), "x");
    expect(pairs(readFrameFiles(w.dir).issues)).toEqual([["SCHEMA", "findings"]]);
  });
});

// ── The closed list of frame names ───────────────────────────────────────────────────────────────

describe("the closed list of frame names", () => {
  it("FL1 FRAME_LISTS holds exactly the two fixed names", () => {
    expect([...FRAME_LISTS]).toEqual(["science-boty-2026", "physics-world-top10-2026"]);
  });

  it("FL2 frameLists() is the two fixed names and then checker:<id> for each id given, in order", () => {
    expect(frameLists(["a", "b"])).toEqual(["science-boty-2026", "physics-world-top10-2026", "checker:a", "checker:b"]);
    const all = frameLists(CHECKER_IDS);
    expect(all).toHaveLength(2 + config.checkers.checkers.length);
    expect(all).toContain("checker:nobel-prize");
    expect(all).toContain("checker:casp");
  });

  it("FL3 frameListProblem() accepts a fixed name and a checker id of config/checkers.json, and refuses everything else with its reason", () => {
    for (const ok of ["science-boty-2026", "physics-world-top10-2026", "checker:casp", "checker:nobel-prize"]) expect(frameListProblem(ok, CHECKER_IDS), ok).toBeNull();
    expect(frameListProblem("checker:no-such-checker", CHECKER_IDS)).toContain("names no entry of config/checkers.json");
    for (const bad of ["checker:", "checker:casp ", "checker:CASP"]) expect(frameListProblem(bad, CHECKER_IDS), bad).toContain("names no entry");
    for (const bad of ["science-boty-2025", "Science-BOTY-2026", "", "casp", "CHECKER:casp", " science-boty-2026"]) expect(frameListProblem(bad, CHECKER_IDS), bad).toContain("is not a frame name");
  });

  it("FL4 the checker ids are read at run time: a file listed by a checker the run does not have is refused, and the same file passes where the id exists", () => {
    const w = frameWorld({
      files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.ledger_frame = "checker:nobel-prize"; }) },
      decided: frameDecidedText(rowsWith("L-102", { list: "checker:nobel-prize" })),
    });
    expect(errorsOf(structure(w))).toEqual([]);
    const without = errorsOf(structure(w, D, ["casp"]));
    expect(pairs(without)).toEqual([
      ["SCHEMA", `findings/${FRAME_FILE_NONE}.json: ledger_frame`],
      ["SCHEMA", `${FRAME_DECIDED_FILE}: L-102: list`],
    ]);
    expect(without[0]!.message).toContain("names no entry of config/checkers.json");
  });

  it("FL5 a file with no frame name, with a name outside the list and with an unknown checker is refused at its ledger_frame", () => {
    for (const [value, text] of [[null, "names no frame list"], ["no-such-list", "is not a frame name"], ["checker:no-such-checker", "names no entry of config/checkers.json"]] as const) {
      const w = frameWorld({
        files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.ledger_frame = value; }) },
        // The row names the file's list, so the one difference is the list itself.
        decided: frameDecidedText(rowsWith("L-102", { list: value === null ? "science-boty-2026" : value })),
      });
      const found = errorsOf(structure(w)).filter((i) => i.path === `findings/${FRAME_FILE_NONE}.json: ledger_frame`);
      expect(found, String(value)).toHaveLength(1);
      expect(found[0]!.message).toContain(text);
    }
  });
});

// ── The decided file ─────────────────────────────────────────────────────────────────────────────

describe("parseFrameDecided: the saved decisions", () => {
  it("FD1 the base table reads: the answer is Keep, three rows, no issue", () => {
    const r = parseFrameDecided(frameDecidedText());
    expect(r.issues).toEqual([]);
    expect(r.decided.nonAi).toBe("keep");
    expect([...r.decided.rows.values()].map((x) => [x.id, x.list, x.date, x.role, x.mark, x.reason])).toEqual([
      ["L-101", "physics-world-top10-2026", "2026-03-02", "ai", "keep", null],
      ["L-102", "science-boty-2026", "2026-04-01", "none", "keep", null],
      ["L-103", "science-boty-2026", "unknown", "none", "drop", "not_a_result"],
    ]);
  });

  it("FD2 the answer line is required: without it, with Drop, with another word and twice are each refused", () => {
    const none = parseFrameDecided(frameDecidedText(frameRows(), ""));
    expect(pairs(errorsOf(none.issues))).toEqual([["SCHEMA", FRAME_DECIDED_FILE]]);
    expect(none.issues[0]!.message).toContain('has no line "Non-AI Landmarks answer: Keep"');
    expect(none.decided.nonAi).toBeNull();

    const drop = parseFrameDecided(frameDecidedText(frameRows(), "Non-AI Landmarks answer: Drop"));
    expect(drop.decided.nonAi).toBe("drop");
    expect(errorsOf(drop.issues)).toHaveLength(1);
    expect(drop.issues[0]!.message).toContain("says Drop, and the frame needs Keep");

    const other = parseFrameDecided(frameDecidedText(frameRows(), "Non-AI Landmarks answer: Maybe"));
    expect(other.decided.nonAi).toBeNull();
    expect(errorsOf(other.issues)).toHaveLength(1);

    const blank = parseFrameDecided(frameDecidedText(frameRows(), "Non-AI Landmarks answer:"));
    expect(blank.decided.nonAi).toBeNull();
    expect(errorsOf(blank.issues)).toHaveLength(1);

    const twice = parseFrameDecided(frameDecidedText(frameRows(), "Non-AI Landmarks answer: Keep\n\nNon-AI Landmarks answer: Keep"));
    expect(errorsOf(twice.issues)).toHaveLength(1);
    expect(twice.issues[0]!.message).toContain("has 2 lines");
    // A line that only mentions the question is not the answer.
    const prose = parseFrameDecided(`${frameDecidedText(frameRows(), "")}\nThe Non-AI Landmarks answer: Keep is recorded elsewhere.\n`);
    expect(errorsOf(prose.issues)).toHaveLength(1);
  });

  it("FD3 a Drop needs a reason of the closed vocabulary: none, an empty one, an unknown one, a differently cased one and a reason on a Keep are refused", () => {
    for (const [id, mark, text] of [
      ["L-103", "Drop", "Drop with no reason"], ["L-103", "Drop ()", "Drop with no reason"], ["L-103", "Drop (made_up)", "no reason of the vocabulary"],
      ["L-103", "Drop (No_Primary_Page)", "no reason of the vocabulary"], ["L-103", "Drop (the AI role)", "no reason of the vocabulary"],
      ["L-101", "Keep (no_primary_page)", "marked Keep with a reason"], ["L-103", "Maybe", "last cell"], ["L-103", "", "last cell"],
    ] as const) {
      const r = parseFrameDecided(frameDecidedText(rowsWith(id, { mark })));
      expect(pairs(errorsOf(r.issues)), mark).toEqual([["SCHEMA", `${FRAME_DECIDED_FILE}: ${id}`]]);
      expect(r.issues[0]!.message, mark).toContain(text);
      // A row with a wrong cell is left out of the table.
      expect(r.decided.rows.has(id), mark).toBe(false);
    }
  });

  it.each(DROP_REASONS)("FD4 the reason %s is accepted, and counted under its AI role", (reason) => {
    const r = parseFrameDecided(frameDecidedText([...frameRows(), { id: "L-104", list: "science-boty-2026", item: "SAMPLE: x", date: "unknown", role: "ai", mark: `Drop (${reason})` }]));
    expect(errorsOf(r.issues)).toEqual([]);
    expect(r.decided.rows.get("L-104")!.reason).toBe(reason);
    expect(r.decided.counts.byReason[reason].ai).toBe(1);
  });

  it("FD5 every row has an AI role cell, ai or none, dropped or kept: a missing cell, an empty one and another word are refused", () => {
    for (const role of ["", "maybe", "yes", "AI role"]) {
      const r = parseFrameDecided(frameDecidedText(rowsWith("L-103", { role })));
      expect(pairs(errorsOf(r.issues)), role).toEqual([["SCHEMA", `${FRAME_DECIDED_FILE}: L-103`]]);
      expect(r.issues[0]!.message).toContain("AI role cell");
    }
    // A row of five cells (the role column missing) and one of seven are refused for their cell count.
    const five = frameDecidedText().replace("| L-103 | science-boty-2026 | SAMPLE: A prize for a body of work | unknown | none | Drop (not_a_result) |", "| L-103 | science-boty-2026 | SAMPLE: A prize | unknown | Drop (not_a_result) |");
    const r5 = parseFrameDecided(five);
    expect(pairs(errorsOf(r5.issues))).toEqual([["SCHEMA", `${FRAME_DECIDED_FILE}: L-103`]]);
    expect(r5.issues[0]!.message).toContain("has 5 cells");
    const seven = frameDecidedText().replace("| none | Drop (not_a_result) |", "| none | Drop (not_a_result) | extra |");
    expect(errorsOf(parseFrameDecided(seven).issues)[0]!.message).toContain("has 7 cells");
    // Upper case is read as the same role.
    expect(parseFrameDecided(frameDecidedText(rowsWith("L-101", { role: "AI" }))).decided.rows.get("L-101")!.role).toBe("ai");
  });

  it("FD6 a row id is L- and three digits, from L-101, once: a repeat, a number below 101 and a malformed id are refused", () => {
    const dup = parseFrameDecided(frameDecidedText([...frameRows(), { ...frameRows()[0]! }]));
    expect(pairs(errorsOf(dup.issues))).toEqual([["SCHEMA", `${FRAME_DECIDED_FILE}: L-101`]]);
    expect(dup.issues[0]!.message).toContain("is a row twice");
    expect(dup.decided.rows.size).toBe(3);

    for (const [id, text] of [["L-097", "the catch-up's table"], ["L-001", "the catch-up's table"], ["L-100", "the catch-up's table"], ["L-1", "three digits"], ["L-0101", "three digits"], ["l-104", "three digits"]] as const) {
      const r = parseFrameDecided(frameDecidedText([...frameRows(), { ...frameRows()[0]!, id }]));
      expect(errorsOf(r.issues), id).toHaveLength(1);
      expect(r.issues[0]!.message, id).toContain(text);
      expect(r.decided.rows.size, id).toBe(3);
    }
    // The catch-up's own table is no frame table.
    const catchUp = parseFrameDecided(decidedText("Keep"));
    expect(catchUp.decided.rows.size).toBe(0);
    expect(errorsOf(catchUp.issues).length).toBeGreaterThan(0);
    // And a frame table is read by the catch-up's parser as before: parseDecided() is untouched.
    expect(parseDecided(decidedText("Keep")).decided.marks.get("L-001")).toBe("keep");
  });

  it("FD7 the date is a calendar date; unknown is allowed on a Drop and never on a Keep", () => {
    for (const date of ["2026-13-01", "2026-02-30", "2026-3-2", "", "March 2026"]) {
      const r = parseFrameDecided(frameDecidedText(rowsWith("L-101", { date })));
      expect(pairs(errorsOf(r.issues)), date).toEqual([["SCHEMA", `${FRAME_DECIDED_FILE}: L-101`]]);
      expect(r.issues[0]!.message).toContain("date cell");
    }
    expect(errorsOf(parseFrameDecided(frameDecidedText(rowsWith("L-101", { date: "unknown" }))).issues)).toHaveLength(1);
    expect(errorsOf(parseFrameDecided(frameDecidedText(rowsWith("L-103", { date: "unknown" }))).issues)).toEqual([]);
  });

  it("FD8 the list cell is a frame name by its pattern; the closed list itself is the structure check's", () => {
    for (const list of ["Science BOTY", "", "checker:", "science_boty"]) {
      const r = parseFrameDecided(frameDecidedText(rowsWith("L-103", { list })));
      expect(errorsOf(r.issues), list).toHaveLength(1);
      expect(r.issues[0]!.message).toContain("no frame name");
    }
    // A pattern-valid name outside the closed list parses.
    expect(errorsOf(parseFrameDecided(frameDecidedText(rowsWith("L-103", { list: "checker:no-such-checker" }))).issues)).toEqual([]);
  });

  it("FD9 the counts: kept and dropped by AI role, and dropped by reason and AI role", () => {
    const rows: FrameRowText[] = [
      ...frameRows(),
      { id: "L-104", list: "science-boty-2026", item: "a", date: "2026-05-01", role: "ai", mark: "Keep" },
      { id: "L-105", list: "science-boty-2026", item: "b", date: "unknown", role: "ai", mark: "Drop (bar_not_met)" },
      { id: "L-106", list: "science-boty-2026", item: "c", date: "unknown", role: "ai", mark: "Drop (bar_not_met)" },
      { id: "L-107", list: "science-boty-2026", item: "d", date: "unknown", role: "none", mark: "Drop (no_primary_page)" },
    ];
    const c = parseFrameDecided(frameDecidedText(rows)).decided.counts;
    expect(c.kept).toEqual({ ai: 2, none: 1 });
    expect(c.dropped).toEqual({ ai: 2, none: 2 });
    expect(c.byReason.bar_not_met).toEqual({ ai: 2, none: 0 });
    expect(c.byReason.no_primary_page).toEqual({ ai: 0, none: 1 });
    expect(c.byReason.not_a_result).toEqual({ ai: 0, none: 1 });
    expect(Object.keys(c.byReason)).toEqual([...DROP_REASONS]);
  });

  it("FD10 the decided file is docs/reports/frame-2026/decided.md, the path the test helper writes it to (the helper does not import the library)", () => {
    expect(FRAME_DECIDED_FILE).toBe("docs/reports/frame-2026/decided.md");
    expect(FRAME_DECIDED_FILE).toBe(FRAME_DECIDED_PATH);
  });
});

describe("the drop-rate notice: a pattern of drops that follows the AI role", () => {
  const counts = (keptAi: number, droppedAi: number, keptNone: number, droppedNone: number): Pick<FrameCounts, "kept" | "dropped"> => ({
    kept: { ai: keptAi, none: keptNone }, dropped: { ai: droppedAi, none: droppedNone },
  });

  it("FN1 'sharply' is a named constant: a gap of thirty points, when both groups have a row and one has at least three", () => {
    expect(DROP_RATE_GAP).toBe(0.3);
    expect(DROP_RATE_MIN_ROWS).toBe(3);
  });

  it("FN2 a gap of exactly DROP_RATE_GAP is a notice, and one just under it is none", () => {
    // 3 of 10 dropped with an AI role against 0 of 10 with none: 0.3 apart.
    const at = dropRateNotice(counts(7, 3, 10, 0));
    expect(at).not.toBeNull();
    expect(at!.severity).toBe("warning");
    expect(at!.code).toBe("SCHEMA");
    expect(at!.path).toBe(FRAME_DECIDED_FILE);
    expect(at!.message).toContain("3 of 10 rows with an AI role were dropped (30%)");
    expect(at!.message).toContain("0 of 10 rows with none (0%)");
    // 2 of 7 against 0 of 7 is 0.2857 apart.
    expect(dropRateNotice(counts(5, 2, 7, 0))).toBeNull();
  });

  it("FN2b a gap of exactly thirty points is a notice for every group size, not only where floating point agrees: 7 of 10 against 4 of 10 reads 0.2999... as a float", () => {
    // 0.7 - 0.4 is 0.29999999999999993 in floating point, so a comparison of the two rates in floats misses a gap that the spec says is a notice.
    const seven = dropRateNotice(counts(3, 7, 6, 4));
    expect(seven).not.toBeNull();
    expect(seven!.message).toContain("7 of 10 rows with an AI role were dropped (70%)");
    expect(seven!.message).toContain("4 of 10 rows with none (40%)");
    expect(seven!.message).toContain("a gap of 30 points");
    // Two other sizes where a gap of exactly thirty points misses in floats (2 of 5 against 7 of 10, and 14 of 20 against 2 of 5), the larger rate on either side.
    expect(dropRateNotice(counts(3, 2, 3, 7))).not.toBeNull();
    expect(dropRateNotice(counts(6, 14, 3, 2))).not.toBeNull();
    // Thirty points of two groups of 20 (55% against 25%) is a notice and twenty-five (55% against 30%) is none.
    expect(dropRateNotice(counts(9, 11, 15, 5))).not.toBeNull();
    expect(dropRateNotice(counts(9, 11, 14, 6))).toBeNull();
  });

  it("FN3 it works in both directions, and a group with no row or two small groups give none", () => {
    expect(dropRateNotice(counts(10, 0, 7, 3))).not.toBeNull();
    expect(dropRateNotice(counts(10, 0, 0, 3))).not.toBeNull();
    expect(dropRateNotice(counts(0, 2, 0, 10))).toBeNull();
    expect(dropRateNotice(counts(0, 0, 0, 0))).toBeNull();
    expect(dropRateNotice(counts(5, 5, 5, 5))).toBeNull();
    // A group with no row has no rate to compare, whatever the other holds.
    expect(dropRateNotice(counts(0, 0, 5, 5))).toBeNull();
    expect(dropRateNotice(counts(5, 5, 0, 0))).toBeNull();
    // Two groups that are both small (neither has three rows) are noise.
    expect(dropRateNotice(counts(1, 1, 2, 0))).toBeNull();
    expect(dropRateNotice(counts(0, 2, 2, 0))).toBeNull();
  });

  it("FN3b a small group is judged against a group of three or more: the usual case, a list that is mostly one role, is not a blind spot", () => {
    // 2 rows with an AI role, both kept, against 10 rows with none, all dropped: the pattern the notice is for. Each group is below the old bar of three in one case or the other.
    const pattern = dropRateNotice(counts(2, 0, 0, 10));
    expect(pattern).not.toBeNull();
    expect(pattern!.severity).toBe("warning");
    expect(pattern!.message).toContain("0 of 2 rows with an AI role were dropped (0%)");
    expect(pattern!.message).toContain("10 of 10 rows with none (100%)");
    expect(pattern!.message).toContain("a gap of 100 points");
    // And the other way round: one row with none dropped against ten rows with an AI role, all kept.
    expect(dropRateNotice(counts(10, 0, 0, 1))).not.toBeNull();
    // The same small group with alike rates is none, and so is a pattern with no drop at all.
    expect(dropRateNotice(counts(2, 0, 10, 0))).toBeNull();
    expect(dropRateNotice(counts(0, 2, 0, 10))).toBeNull();
    // It reaches the decided file's parse as a warning, with the table read in full.
    const rows: FrameRowText[] = [];
    for (let i = 0; i < 2; i += 1) rows.push({ id: `L-${101 + i}`, list: "science-boty-2026", item: "a", date: "2026-05-01", role: "ai", mark: "Keep" });
    for (let i = 0; i < 10; i += 1) rows.push({ id: `L-${103 + i}`, list: "science-boty-2026", item: "b", date: "unknown", role: "none", mark: "Drop (no_primary_page)" });
    const r = parseFrameDecided(frameDecidedText(rows));
    expect(errorsOf(r.issues)).toEqual([]);
    expect(warningsOf(r.issues).map((i) => [i.code, i.path])).toEqual([["SCHEMA", FRAME_DECIDED_FILE]]);
    expect(r.decided.rows.size).toBe(12);
  });

  it("FN4 parseFrameDecided carries the notice as a warning, never an error: the table is still read", () => {
    const rows: FrameRowText[] = [];
    for (let i = 0; i < 4; i += 1) rows.push({ id: `L-${101 + i}`, list: "science-boty-2026", item: "a", date: "unknown", role: "ai", mark: "Drop (bar_not_met)" });
    for (let i = 0; i < 4; i += 1) rows.push({ id: `L-${105 + i}`, list: "science-boty-2026", item: "b", date: "2026-05-01", role: "none", mark: "Keep" });
    const r = parseFrameDecided(frameDecidedText(rows));
    expect(errorsOf(r.issues)).toEqual([]);
    expect(warningsOf(r.issues)).toHaveLength(1);
    expect(r.issues[0]!.message).toContain("4 of 4 rows with an AI role were dropped (100%)");
    expect(r.decided.rows.size).toBe(8);
  });
});

// ── Structure ────────────────────────────────────────────────────────────────────────────────────

describe("frameStructureIssues: what the files and the decided file say of each other", () => {
  it("FS1 the base batch is clean: no error and no notice", () => {
    expect(structure(frameWorld())).toEqual([]);
  });

  it("FS2 a file that is not a Landmark is refused: the schema refuses a frame name on it at read, and without one the structure refuses both the significance and the missing name", () => {
    for (const significance of ["major", "notable"]) {
      const w = frameWorld({ files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.significance = significance; }) } });
      const read = readFrameFiles(w.dir);
      expect(read.issues.some((i) => i.path.startsWith(`findings/${FRAME_FILE_NONE}.json`) && i.severity === "error"), significance).toBe(true);
      expect(read.folder.findings.map((f) => f.stem)).toEqual([FRAME_FILE_AI]);

      const bare = frameWorld({
        files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.significance = significance; f.ledger_frame = null; }) },
      });
      const found = errorsOf(structure(bare));
      expect(pairs(found), significance).toEqual([
        ["SCHEMA", `findings/${FRAME_FILE_NONE}.json: significance`],
        ["SCHEMA", `findings/${FRAME_FILE_NONE}.json: ledger_frame`],
      ]);
      expect(found[0]!.message).toContain(`is filed ${significance}; a frame file is a Landmark`);
    }
  });

  it("FS3 first_published must be in 2026: a result first public in 2025 is refused whatever a later entry says", () => {
    const w = frameWorld({
      files: {
        [FRAME_FILE_AI]: frameAi(),
        "2025-12-30-01": edited(frameNone, (f) => {
          f.first_published = "2025-12-30";
          // The catch-up's own span would let this older result in, since an entry after the first is dated in 2026.
          f.rung_history = [
            { rung: "checked", date: "2025-12-30", source_id: "s1", route: "peer_review", checks: [], note: null },
            { rung: "confirmed", date: "2026-02-10", source_id: "s1", route: "independent_paper", checks: [], note: null },
          ];
        }),
      },
      decided: frameDecidedText(rowsWith("L-102", { date: "2025-12-30" })),
    });
    const found = errorsOf(structure(w));
    expect(pairs(found)).toEqual([["CATCHUP_SPAN", "findings/2025-12-30-01.json: first_published"]]);
    expect(found[0]!.message).toContain("not in 2026");
    // Without a later entry the answer is the same, once, in the same words.
    const bare = frameWorld({
      files: { [FRAME_FILE_AI]: frameAi(), "2025-12-30-01": edited(frameNone, (f) => { f.first_published = "2025-12-30"; f.rung_history[0].date = "2025-12-30"; }) },
      decided: frameDecidedText(rowsWith("L-102", { date: "2025-12-30" })),
    });
    const b = errorsOf(structure(bare));
    expect(pairs(b)).toEqual([["CATCHUP_SPAN", "findings/2025-12-30-01.json: first_published"]]);
    expect(b[0]!.message).toBe(found[0]!.message);
  });

  it("FS4 first_published after the run date is refused, and so is a rung entry dated after it", () => {
    const late = frameWorld({
      files: { [FRAME_FILE_AI]: frameAi(), "2026-12-11-01": edited(frameNone, (f) => { f.first_published = "2026-12-11"; f.rung_history[0].date = "2026-12-11"; }) },
      decided: frameDecidedText(rowsWith("L-102", { date: "2026-12-11" })),
    });
    const found = errorsOf(structure(late));
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((i) => i.code === "CATCHUP_SPAN" && i.path.startsWith("findings/2026-12-11-01.json: "))).toBe(true);
    expect(found.map((i) => i.path)).toContain("findings/2026-12-11-01.json: first_published");
    expect(found.find((i) => i.path.endsWith(": first_published"))!.message).toContain(`is after the run's date ${D}`);

    const entry = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.rung_history.push({ rung: "confirmed", date: "2026-12-11", source_id: "s1", route: "independent_paper", checks: [], note: null }); }), [FRAME_FILE_NONE]: frameNone() } });
    const g = errorsOf(structure(entry));
    expect(g.map((i) => i.code)).toEqual(["CATCHUP_SPAN"]);
    expect(g[0]!.path).toContain("rung_history");
    // The same entry is fine on a later run date.
    expect(errorsOf(structure(entry, "2026-12-11"))).toEqual([]);
  });

  it("FS5 the frame ends on 2026-12-31: a result first public on 2027-01-02 is refused even when the run is later", () => {
    const w = frameWorld({
      files: { [FRAME_FILE_AI]: frameAi(), "2027-01-02-01": edited(frameNone, (f) => { f.first_published = "2027-01-02"; f.rung_history[0].date = "2027-01-02"; }) },
      decided: frameDecidedText(rowsWith("L-102", { date: "2027-01-02" })),
    });
    const found = errorsOf(structure(w, "2027-01-05"));
    expect(pairs(found)).toEqual([["CATCHUP_SPAN", "findings/2027-01-02-01.json: first_published"]]);
    expect(found[0]!.message).toContain("not in 2026");
    // A result first public on the last day of 2026 is in.
    const last = frameWorld({
      files: { [FRAME_FILE_AI]: frameAi(), "2026-12-31-01": edited(frameNone, (f) => { f.first_published = "2026-12-31"; f.rung_history[0].date = "2026-12-31"; }) },
      decided: frameDecidedText(rowsWith("L-102", { date: "2026-12-31" })),
    });
    expect(errorsOf(structure(last, "2027-01-05"))).toEqual([]);
  });

  it("FS6 each Keep row is used by exactly one file: a Keep row with no file is a notice, a file for a Drop row, for no row and for a row used twice are refused", () => {
    const unused = frameWorld({ decided: frameDecidedText([...frameRows(), { id: "L-104", list: "science-boty-2026", item: "later", date: "2026-06-01", role: "ai", mark: "Keep" }]) });
    const notice = structure(unused);
    expect(pairs(notice)).toEqual([["SCHEMA", FRAME_DECIDED_FILE]]);
    expect(notice[0]!.severity).toBe("warning");
    expect(notice[0]!.message).toContain("L-104 is marked Keep, but no file of the batch");
    expect(notice[0]!.message).toContain("earlier or a later batch");

    const dropped = frameWorld({ decided: frameDecidedText(rowsWith("L-102", { mark: "Drop (bar_not_met)" })) });
    const d = errorsOf(structure(dropped));
    expect(pairs(d)).toEqual([["SCHEMA", `findings/${FRAME_FILE_NONE}.json: longlist_id`]]);
    expect(d[0]!.message).toContain("marks Drop");

    const unknown = frameWorld({ files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.longlist_id = "L-150"; }) } });
    const u = errorsOf(structure(unknown));
    expect(u.map((i) => i.path)).toContain(`findings/${FRAME_FILE_NONE}.json: longlist_id`);
    expect(u[0]!.message).toContain("no row of decided.md");

    const twice = frameWorld({ files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.longlist_id = "L-101"; }) } });
    expect(errorsOf(structure(twice)).some((i) => i.message.includes("both name L-101"))).toBe(true);
  });

  it("FS6b the Keep rows that no file names are one notice, however many: a later batch meets every earlier batch's rows again, and one line each would bury the notices that matter", () => {
    const row = (n: number): FrameRowText => ({ id: `L-${104 + n}`, list: "science-boty-2026", item: `earlier ${n}`, date: "2026-06-01", role: n % 2 === 0 ? "ai" : "none", mark: "Keep" });
    const few = frameWorld({ decided: frameDecidedText([...frameRows(), row(0), row(1), row(2)]) });
    const notice = structure(few);
    expect(pairs(notice)).toEqual([["SCHEMA", FRAME_DECIDED_FILE]]);
    expect(notice[0]!.severity).toBe("warning");
    expect(notice[0]!.message).toContain("3 rows are marked Keep (L-104, L-105, L-106), but no file of the batch");
    expect(notice[0]!.message).toContain("names them; they may belong to an earlier or a later batch");
    expect(notice[0]!.hint).toContain("Batches table of docs/LEDGER-FRAME.md");
    // Past ten the ids are cut and the rest are counted.
    const many = frameWorld({ decided: frameDecidedText([...frameRows(), ...Array.from({ length: 13 }, (_, n) => row(n))]) });
    const long = structure(many);
    expect(long).toHaveLength(1);
    expect(long[0]!.message).toContain("13 rows are marked Keep (L-104, L-105, L-106, L-107, L-108, L-109, L-110, L-111, L-112, L-113, and 3 more)");
    // The notice sits beside the errors of the same call and does not hide them: a Keep row with no file and a file with no row give both.
    const both = frameWorld({
      files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.longlist_id = "L-150"; }) },
      decided: frameDecidedText([...frameRows(), row(0)]),
    });
    const found = structure(both);
    expect(errorsOf(found).map((i) => i.path)).toContain(`findings/${FRAME_FILE_NONE}.json: longlist_id`);
    expect(warningsOf(found).map((i) => i.path)).toEqual([FRAME_DECIDED_FILE]);
  });

  it("FS7 a related ref names a file of the batch (cu:<stem>) or a stored finding; one that names neither, or the file itself, is refused, and the words are the batch's", () => {
    const fine = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.related = [`cu:${FRAME_FILE_NONE}`, "bio-2026-0001"]; }), [FRAME_FILE_NONE]: frameNone() } });
    expect(structure(fine)).toEqual([]);

    const missing = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.related = ["cu:2026-09-09-01"]; }), [FRAME_FILE_NONE]: frameNone() } });
    const m = errorsOf(structure(missing));
    expect(pairs(m)).toEqual([["SCHEMA", `findings/${FRAME_FILE_AI}.json: related[0]`]]);
    expect(m[0]!.message).toContain(`seed/ledger-frame/${FRAME_BATCH}/findings/ has no 2026-09-09-01.json`);
    expect(m[0]!.message).not.toContain("seed/catchup");

    const self = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.related = [`cu:${FRAME_FILE_AI}`]; }), [FRAME_FILE_NONE]: frameNone() } });
    expect(errorsOf(structure(self))[0]!.message).toContain("names the file itself");

    const stored = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.related = ["bio-2026-0999"]; }), [FRAME_FILE_NONE]: frameNone() } });
    expect(errorsOf(structure(stored))[0]!.message).toContain("neither a cu: ref to a file of the batch nor a stored finding");
  });

  it("FS8 the row agrees with the file: its AI role, its list and its date", () => {
    const role = errorsOf(structure(frameWorld({ decided: frameDecidedText(rowsWith("L-101", { role: "none" })) })));
    expect(pairs(role)).toEqual([["SCHEMA", `findings/${FRAME_FILE_AI}.json: ai.role`]]);
    expect(role[0]!.message).toContain('records the AI role "none" for L-101');

    const roleNone = errorsOf(structure(frameWorld({ decided: frameDecidedText(rowsWith("L-102", { role: "ai" })) })));
    expect(pairs(roleNone)).toEqual([["SCHEMA", `findings/${FRAME_FILE_NONE}.json: ai.role`]]);

    const list = errorsOf(structure(frameWorld({ decided: frameDecidedText(rowsWith("L-101", { list: "science-boty-2026" })) })));
    expect(pairs(list)).toEqual([["SCHEMA", `findings/${FRAME_FILE_AI}.json: ledger_frame`]]);

    const date = errorsOf(structure(frameWorld({ decided: frameDecidedText(rowsWith("L-101", { date: "2026-03-03" })) })));
    expect(pairs(date)).toEqual([["SCHEMA", `findings/${FRAME_FILE_AI}.json: first_published`]]);
  });

  it("FS9 every row's list, kept or dropped, is in the closed list", () => {
    const found = errorsOf(structure(frameWorld({ decided: frameDecidedText(rowsWith("L-103", { list: "checker:no-such-checker" })) })));
    expect(pairs(found)).toEqual([["SCHEMA", `${FRAME_DECIDED_FILE}: L-103: list`]]);
  });

  it("FS10 the structure checks read nothing and change nothing: frozen inputs give the same answer twice", () => {
    const w = frameWorld();
    const folder = deepFreeze(readFrameFiles(w.dir).folder);
    const decided = deepFreeze(decidedOf(w));
    const stored = deepFreeze(readStored(w.contentDir));
    const o = { runDate: D, checkerIds: CHECKER_IDS };
    expect(frameStructureIssues(folder, decided, stored, o)).toEqual(frameStructureIssues(folder, decided, stored, o));
  });

  it("FS11 the answer on non-AI Landmarks is checked here too: a decided file that is not Keep, or has no answer, is refused by a caller that skipped the parse", () => {
    const w = frameWorld();
    const folder = readFrameFiles(w.dir).folder;
    const stored = readStored(w.contentDir);
    const o = { runDate: D, checkerIds: CHECKER_IDS };
    expect(frameStructureIssues(folder, decidedOf(w), stored, o)).toEqual([]);
    for (const nonAi of [null, "drop"] as const) {
      const found = frameStructureIssues(folder, { ...decidedOf(w), nonAi }, stored, o);
      expect(pairs(found), String(nonAi)).toEqual([["SCHEMA", FRAME_DECIDED_FILE]]);
      expect(found[0]!.severity).toBe("error");
      expect(found[0]!.message).toContain(nonAi === null ? "is missing" : "is drop");
    }
  });

  it("FS12 a refusal never talks about the catch-up: the span, the refs and the rows are said of the frame", () => {
    const issueText = (issues: readonly ValidationIssue[]): string => issues.flatMap((i) => [i.message, i.hint ?? ""]).join("\n");
    const worlds: FrameWorld[] = [
      // first_published before 2026 with a later entry in span (the catch-up would let it in), and without one
      frameWorld({
        files: { [FRAME_FILE_AI]: frameAi(), "2025-12-30-01": edited(frameNone, (f) => { f.first_published = "2025-12-30"; f.rung_history = [
          { rung: "checked", date: "2025-12-30", source_id: "s1", route: "peer_review", checks: [], note: null },
          { rung: "confirmed", date: "2026-02-10", source_id: "s1", route: "independent_paper", checks: [], note: null },
        ]; }) },
        decided: frameDecidedText(rowsWith("L-102", { date: "2025-12-30" })),
      }),
      frameWorld({
        files: { [FRAME_FILE_AI]: frameAi(), "2025-12-30-01": edited(frameNone, (f) => { f.first_published = "2025-12-30"; f.rung_history[0].date = "2025-12-30"; }) },
        decided: frameDecidedText(rowsWith("L-102", { date: "2025-12-30" })),
      }),
      // first_published after the run date, and after the frame
      frameWorld({
        files: { [FRAME_FILE_AI]: frameAi(), "2026-12-11-01": edited(frameNone, (f) => { f.first_published = "2026-12-11"; f.rung_history[0].date = "2026-12-11"; }) },
        decided: frameDecidedText(rowsWith("L-102", { date: "2026-12-11" })),
      }),
      frameWorld({
        files: { [FRAME_FILE_AI]: frameAi(), "2027-01-02-01": edited(frameNone, (f) => { f.first_published = "2027-01-02"; f.rung_history[0].date = "2027-01-02"; }) },
        decided: frameDecidedText(rowsWith("L-102", { date: "2027-01-02" })),
      }),
      // a rung entry after the run date
      frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.rung_history.push({ rung: "confirmed", date: "2026-12-11", source_id: "s1", route: "independent_paper", checks: [], note: null }); }), [FRAME_FILE_NONE]: frameNone() } }),
      // refs: a file that is not there, one that is neither a file nor a stored finding, a file's own name
      frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.related = ["cu:2026-09-09-01", "bio-2026-0999", `cu:${FRAME_FILE_AI}`]; }), [FRAME_FILE_NONE]: frameNone() } }),
      // rows: a file for a Drop row, for no row and for a row used twice; a Keep row with no file
      frameWorld({ decided: frameDecidedText([...rowsWith("L-102", { mark: "Drop (bar_not_met)" }), { id: "L-104", list: "science-boty-2026", item: "later", date: "2026-06-01", role: "ai", mark: "Keep" }]) }),
      frameWorld({ files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.longlist_id = "L-101"; }) } }),
    ];
    let seen = 0;
    for (const [i, w] of worlds.entries()) {
      const found = structure(w);
      seen += found.length;
      expect(found.length, `world ${i}`).toBeGreaterThan(0);
      expect(issueText(found), `world ${i}`).not.toMatch(/catch-?up/i);
    }
    expect(seen).toBeGreaterThan(worlds.length);
  });
});

// ── The stored finding ───────────────────────────────────────────────────────────────────────────

/** Every value of every key `key` in a parsed record, at any depth. */
function valuesOf(value: unknown, key: string, out: unknown[] = []): unknown[] {
  if (Array.isArray(value)) value.forEach((v) => valuesOf(v, key, out));
  else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === key) out.push(v);
      valuesOf(v, key, out);
    }
  }
  return out;
}

describe("ledgerFrameFindingOf: a frame file as the stored finding", () => {
  const w = frameWorld();
  const folder = readFrameFiles(w.dir).folder;
  const ai = folder.findings.find((f) => f.stem === FRAME_FILE_AI)!;
  const none = folder.findings.find((f) => f.stem === FRAME_FILE_NONE)!;

  it("FB1 it is seed-shaped: history, not catch-up, no frame name, no brief, every rung entry and source a seed of the push day", () => {
    const f = ledgerFrameFindingOf(ai, AI_ID, [], STAMP, config);
    expect(Finding.parse(f)).toEqual(f);
    expect(f.id).toBe(AI_ID);
    expect(f).toMatchObject({
      history: true, catch_up: false, ledger_frame: null, first_brief: null, briefs: [], since_then: [], applications: [], updated: D,
      significance: "landmark", first_published: "2026-03-02", depth: "item", related: [], big_if_holds: null, rung: "checked",
    });
    expect(f.rung_history).toEqual(ai.file.rung_history.map((r) => ({ ...r, recorded: D, by: "seed" })));
    expect(f.sources.every((s) => s.seen_as === "seed" && s.added === D)).toBe(true);
    expect(f.sources.map((s) => s.id)).toEqual(ai.file.sources.map((s) => s.id));
    expect(f.reactions).toEqual(ai.file.reactions);
    expect(f.who).toEqual(ai.file.who);
    expect(f.kind).toBe(ai.file.kind);
    expect(f.artefacts).toEqual(ai.file.artefacts);
    expect(f.artefacts.doi.length).toBeGreaterThan(0);
    // The key set is the one every stored finding has.
    expect(Object.keys(f).sort()).toEqual(Object.keys(storedWorld().findings[0]!).sort());
  });

  it("FB2 the Chinese side is null throughout, and nothing of the provenance is stored", () => {
    for (const item of [ai, none]) {
      const f = ledgerFrameFindingOf(item, item === ai ? AI_ID : NONE_ID, [], STAMP, config);
      const zh = valuesOf(f, "zh");
      expect(zh.length).toBeGreaterThan(5);
      expect(zh.every((v) => v === null)).toBe(true);
      const text = JSON.stringify(f);
      expect(text).not.toContain(item.file.ledger_frame!);
      expect(text).not.toContain(item.file.longlist_id);
      expect(text).not.toContain("longlist");
    }
  });

  it("FB3 an AI file and a file with no AI role both build, and each keeps its own AI part", () => {
    const a = ledgerFrameFindingOf(ai, AI_ID, [], STAMP, config);
    const n = ledgerFrameFindingOf(none, NONE_ID, [], STAMP, config);
    expect(a.ai.role).toBe("ai_proposed");
    expect(a.ai.systems).toHaveLength(1);
    expect(n.ai).toEqual({ role: "none", confidence: null, systems: [], evidence: [] });
    expect(n.explainer.ai_helped).toBeNull();
    expect(n.field).toBe("earth");
  });

  it("FB4 the rung entry's route and checks are kept as the file has them, and recorded is the push day, not the entry's date", () => {
    const f = ledgerFrameFindingOf(none, NONE_ID, [], STAMP, config);
    expect(f.rung_history).toEqual([{ rung: "checked", date: "2026-04-01", recorded: D, source_id: "s1", route: "peer_review", checks: [], by: "seed", note: null }]);
    const dryRunLater = ledgerFrameFindingOf(none, NONE_ID, [], dryRunStamp("2026-12-24", CODE_COMMIT), config);
    expect(dryRunLater.rung_history[0]!.recorded).toBe("2026-12-24");
    expect(dryRunLater.updated).toBe("2026-12-24");
    expect(dryRunLater.sources.every((s) => s.added === "2026-12-24")).toBe(true);
  });

  it("FB5 related refs are the resolved ids it is given, and a file's own text is not changed", () => {
    const frozen = deepFreeze(structuredClone(ai));
    const f = ledgerFrameFindingOf(frozen, AI_ID, [NONE_ID, "bio-2026-0001"], STAMP, config);
    expect(f.related).toEqual([NONE_ID, "bio-2026-0001"]);
  });

  /** The loaded file `stem` of a world made of `files`, read as a run reads it: a file that does not load fails the test. */
  function loaded(files: Record<string, any>, stem: string) {
    const r = readFrameFiles(frameWorld({ files }).dir);
    expect(r.issues).toEqual([]);
    return r.folder.findings.find((f) => f.stem === stem)!;
  }

  it("FB17 every key of the file comes through as the file has it: kind, big_if_holds, the figure with its alt, the artefacts, the explainer, the AI part, the terms", () => {
    const rich = edited(frameAi, (f) => {
      f.kind = "capability";
      f.big_if_holds = "If the method scales to other drug families, it could shorten the search for new antibiotics.";
      f.figure = {
        source_id: "s1", image_url: "https://journals.plos.org/plosone/article/figure/image?id=ut-sample-frame-fig1", licence: "CC-BY-4.0",
        licence_quote: "This is an open access article distributed under the CC BY 4.0 licence", credit: "Figure 1 from SAMPLE (2026), PLOS ONE, CC BY 4.0",
        alt: "A bar chart that compares infected mice before and after treatment",
      };
      f.artefacts = { ...f.artefacts, trial: ["NCT01234567"], pdb: ["1ABC"] };
    });
    const item = loaded({ [FRAME_FILE_AI]: rich, [FRAME_FILE_NONE]: frameNone() }, FRAME_FILE_AI);
    const file = item.file;
    const f = ledgerFrameFindingOf(item, AI_ID, [], STAMP, config);
    expect(f.kind).toBe("capability");
    expect(f.big_if_holds).toEqual({ en: file.big_if_holds, zh: null });
    expect(f.big_if_holds!.en).toContain("shorten the search");
    expect(f.figure).toEqual({ ...file.figure!, alt: { en: file.figure!.alt, zh: null } });
    expect(f.figure!.alt.en).toContain("bar chart");
    expect(f.artefacts).toEqual(file.artefacts);
    expect(f.artefacts.trial).toEqual(["NCT01234567"]);
    expect(f.artefacts.pdb).toEqual(["1ABC"]);
    expect(f.title).toEqual({ en: file.title, zh: null });
    expect(f.explainer).toEqual(Object.fromEntries(Object.entries(file.explainer).map(([k, v]) => [k, v === null ? null : { en: v, zh: null }])));
    expect([f.field, f.subfield, f.significance, f.go_deeper, f.ai, f.who, f.reactions]).toEqual([file.field, file.subfield, file.significance, file.go_deeper, file.ai, file.who, file.reactions]);
    expect(f.terms).toEqual(["antimicrobial-resistance"]);
    expect(Finding.parse(f)).toEqual(f);
  });

  it("FB18 disclosure follows the text and the hosts: a plain file stores false; a file that names Claude, and one that cites an Anthropic page, store true", () => {
    const plain = (stem: string, file: Record<string, any>, other: Record<string, any>): boolean => {
      const files = stem === FRAME_FILE_AI ? { [FRAME_FILE_AI]: file, [FRAME_FILE_NONE]: other } : { [FRAME_FILE_AI]: other, [FRAME_FILE_NONE]: file };
      return ledgerFrameFindingOf(loaded(files, stem), stem === FRAME_FILE_AI ? AI_ID : NONE_ID, [], STAMP, config).disclosure;
    };
    expect(plain(FRAME_FILE_AI, frameAi(), frameNone())).toBe(false);
    expect(plain(FRAME_FILE_NONE, frameNone(), frameAi())).toBe(false);

    const names = edited(frameAi, (f) => { f.explainer.background += " Some labs use Claude to rank molecules."; });
    expect(plain(FRAME_FILE_AI, names, frameNone())).toBe(true);
    // Only the address changes: the page is on Anthropic's own host.
    const host = edited(frameNone, (f) => { f.sources[0].url = "https://www.anthropic.com/research/ut-sample-frame-0002"; });
    expect(plain(FRAME_FILE_NONE, host, frameAi())).toBe(true);

    // The records say the same, file by file.
    const both = build(frameWorld({ files: { [FRAME_FILE_AI]: names, [FRAME_FILE_NONE]: host } }));
    expect(both.issues).toEqual([]);
    expect(both.records!.findings.map((f) => f.disclosure)).toEqual([true, true]);
    expect(build(frameWorld()).records!.findings.map((f) => f.disclosure)).toEqual([false, false]);
    const one = build(frameWorld({ files: { [FRAME_FILE_AI]: names, [FRAME_FILE_NONE]: frameNone() } }));
    expect(one.records!.findings.map((f) => f.disclosure)).toEqual([true, false]);
  });
});

// ── The records ──────────────────────────────────────────────────────────────────────────────────

/** A content folder holding the stored world and the records' files, as the push would leave it. */
function treeOf(w: FrameWorld, files: ReadonlyMap<string, string>): string {
  const tree = path.join(w.root, "tree");
  fs.rmSync(tree, { recursive: true, force: true });
  writeWorld(tree, w.stored);
  for (const [rel, text] of files) {
    fs.mkdirSync(path.dirname(path.join(tree, rel)), { recursive: true });
    fs.writeFileSync(path.join(tree, rel), text);
  }
  return tree;
}

describe("buildLedgerFrameRecords: the findings, the terms and the archive index", () => {
  it("FB6 the built tree passes validateAll with the config and no publishing target, for an AI and a non-AI file together", () => {
    const w = frameWorld();
    const r = build(w);
    expect(r.issues).toEqual([]);
    const tree = treeOf(w, r.records!.files);
    const all = validateAll(tree, { config });
    expect(all.issues).toEqual([]);
    expect(all.ok).toBe(true);
    // Each file reads back as the record built.
    for (const f of r.records!.findings) expect(Finding.parse(JSON.parse(fs.readFileSync(path.join(tree, "findings", `${f.id}.json`), "utf8")))).toEqual(f);
  });

  it("FB7 ids run on from the highest stored id of the year, across fields, in file order", () => {
    const base = build(frameWorld());
    expect(base.records!.findings.map((f) => f.id)).toEqual([AI_ID, NONE_ID]);
    expect([...base.records!.ids]).toEqual([[FRAME_FILE_AI, AI_ID], [FRAME_FILE_NONE, NONE_ID]]);

    const w = frameWorld({ stored: withStored("bio-2026-0010", () => {}) });
    expect(build(w).records!.findings.map((f) => f.id)).toEqual(["bio-2026-0011", "earth-2026-0012"]);

    // A file dated earlier takes the earlier counter whatever order it was written in.
    const swapped = frameWorld({ files: { [FRAME_FILE_NONE]: frameNone(), [FRAME_FILE_AI]: frameAi() } });
    expect(build(swapped).records!.findings.map((f) => f.id)).toEqual([AI_ID, NONE_ID]);
    expect(compareFindingIds(AI_ID, NONE_ID)).toBeLessThan(0);
  });

  it("FB8 a new term becomes a glossary entry first used by its finding; a batch with no new term writes no glossary.json", () => {
    const r = build(frameWorld());
    expect(r.records!.terms.map((t) => [t.id, t.first_finding, t.first_learn, t.first_date, t.zh])).toEqual([["antimicrobial-resistance", AI_ID, null, D, null]]);
    expect(r.records!.terms[0]!.fields).toEqual(["biology"]);
    const glossary = JSON.parse(r.records!.files.get("glossary.json")!);
    expect(glossary.terms.map((t: { id: string }) => t.id)).toEqual([...readStored(frameWorld().contentDir).terms.map((t) => t.id), "antimicrobial-resistance"].sort());

    const noTerm = frameWorld({ files: { [FRAME_FILE_NONE]: frameNone() }, decided: frameDecidedText(frameRows().filter((r) => r.id !== "L-101")) });
    const n = build(noTerm);
    expect(n.records!.terms).toEqual([]);
    expect([...n.records!.files.keys()]).toEqual(["archive-index.json", `findings/${NONE_ID.replace("0005", "0004")}.json`]);
  });

  it("FB9 a term the glossary already holds refuses the batch with TERM_DEFINED, said of the batch, and builds nothing", () => {
    const stored = withTerm();
    const w = frameWorld({ stored });
    const r = build(w, readStored(w.contentDir));
    expect(r.records).toBeNull();
    expect(pairs(r.issues)).toEqual([["TERM_DEFINED", `findings/${FRAME_FILE_AI}.json: terms[0]`]]);
    expect(r.issues[0]!.message).toContain("already in the glossary");
    // Listing the term as an existing one is the way out.
    const listed = frameWorld({
      stored: withTerm(),
      files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.terms = [{ new: false, id: "antimicrobial-resistance" }]; }), [FRAME_FILE_NONE]: frameNone() },
    });
    expect(build(listed, readStored(listed.contentDir)).issues).toEqual([]);
  });

  it("FB10 the archive index gets URL rows only: no issue row, no Learn row, no edition row, and every row of the index before is kept", () => {
    const w = frameWorld();
    const stored = readStored(w.contentDir);
    const r = build(w, stored);
    const prev = stored.archive;
    const now = r.records!.archive;
    expect(now.issues).toEqual(prev.issues);
    expect(now.learn).toEqual(prev.learn);
    expect(now.editions).toEqual(prev.editions);
    const urls = new Set(r.records!.findings.flatMap((f) => f.sources.map((s) => normalizeUrl(s.url))));
    const added = Object.keys(now.urls).filter((u) => !Object.hasOwn(prev.urls, u));
    expect(new Set(added)).toEqual(urls);
    for (const [key, row] of Object.entries(prev.urls)) expect(now.urls[key], key).toEqual(row);
    for (const f of r.records!.findings) {
      for (const s of f.sources) {
        const row = now.urls[normalizeUrl(s.url)]!;
        expect(row.first_cited).toBe(D);
        expect(row.refs).toContain(f.id);
        expect(row.sha256).toBeNull();
        expect(row.last_check).toBeNull();
      }
    }
    expect(ArchiveIndex.parse(JSON.parse(r.records!.files.get("archive-index.json")!))).toEqual(now);
  });

  it("FB11 a row the index already holds keeps its first citation and gains the new finding as a ref; a snapshot's hash is set on a new row", () => {
    const stored = storedWorld();
    const key = normalizeUrl(FRAME_NONE_URL);
    stored.archive = ArchiveIndex.parse({
      ...stored.archive, urls: { ...stored.archive.urls, [key]: { first_cited: "2026-12-01", refs: ["bio-2026-0001"], sha256: "a".repeat(64), hashed_at: "2026-12-01T01:00:00+08:00", last_check: null } },
    });
    const w = frameWorld({ stored });
    const paper = normalizeUrl(frameAi().sources[0].url);
    const hashes = { [paper]: { sha256: "b".repeat(64), fetched_at: "2026-12-10T09:00:00+08:00" } };
    const r = buildLedgerFrameRecords({ folder: readFrameFiles(w.dir).folder, config, stored: readStored(w.contentDir), stamp: STAMP, hashes });
    const row = r.records!.archive.urls[key]!;
    expect(row.first_cited).toBe("2026-12-01");
    expect(row.refs).toEqual(["bio-2026-0001", NONE_ID]);
    expect(row.sha256).toBe("a".repeat(64));
    const fresh = r.records!.archive.urls[paper]!;
    expect(fresh.sha256).toBe("b".repeat(64));
    expect(fresh.hashed_at).toBe("2026-12-10T09:00:00+08:00");
    expect(fresh.first_cited).toBe(D);
  });

  it("FB12 the plan is a FramePlan: the batch, and the text of findings/<id>.json, glossary.json and archive-index.json under content/, in code-unit order, as jsonText writes them", () => {
    const w = frameWorld();
    const r = build(w);
    const plan: FramePlan = r.records!;
    expect(plan.batch).toBe(FRAME_BATCH);
    expect([...plan.files.keys()]).toEqual(["archive-index.json", `findings/${AI_ID}.json`, `findings/${NONE_ID}.json`, "glossary.json"]);
    for (const f of r.records!.findings) expect(plan.files.get(`findings/${f.id}.json`)).toBe(jsonText(f, Finding));
    expect([...plan.files.values()].every((t) => t.endsWith("\n") && !t.includes("\r"))).toBe(true);
    expect([...plan.files.keys()].some((k) => k.startsWith("issues/") || k.startsWith("learn/") || k.startsWith("briefs/"))).toBe(false);
  });

  it("FB13 building is deterministic and changes nothing it is given", () => {
    const w = frameWorld();
    const folder: FrameFolder = deepFreeze(readFrameFiles(w.dir).folder);
    const stored = deepFreeze(readStored(w.contentDir));
    const input = { folder, config, stored, stamp: STAMP, hashes: {} };
    const a = buildLedgerFrameRecords(input);
    const b = buildLedgerFrameRecords(input);
    expect([...a.records!.files]).toEqual([...b.records!.files]);
    expect(a.records!.findings).toEqual(b.records!.findings);
  });

  it("FB15 a cu: ref in a file's related becomes the id the push gives that file, and a stored id stays", () => {
    const w = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.related = [`cu:${FRAME_FILE_NONE}`, "bio-2026-0001"]; }), [FRAME_FILE_NONE]: frameNone() } });
    const r = build(w);
    expect(r.issues).toEqual([]);
    expect(r.records!.findings[0]!.related).toEqual([NONE_ID, "bio-2026-0001"]);
  });

  it("FB16 a file that does not make a stored finding is a SCHEMA issue at that file, not a throw", () => {
    // The structure checks refuse this ref first; built directly, the stored schema refuses a finding related to itself.
    const w = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.related = [AI_ID]; }), [FRAME_FILE_NONE]: frameNone() } });
    const r = build(w);
    expect(r.records).toBeNull();
    expect(r.issues.length).toBeGreaterThan(0);
    expect(r.issues.every((i) => i.code === "SCHEMA" && i.path.startsWith(`findings/${FRAME_FILE_AI}.json`))).toBe(true);
    expect(r.issues[0]!.message).toContain("does not make a finding");
  });

  it("FB14 a batch name that is no batch and an empty batch build nothing", () => {
    const w = frameWorld();
    const folder = readFrameFiles(w.dir).folder;
    const stored = readStored(w.contentDir);
    expect(buildLedgerFrameRecords({ folder: { ...folder, batch: "Bad_Batch" }, config, stored, stamp: STAMP, hashes: {} }).records).toBeNull();
    const empty = buildLedgerFrameRecords({ folder: { ...folder, findings: [] }, config, stored, stamp: STAMP, hashes: {} });
    expect(empty.records).toBeNull();
    expect(pairs(empty.issues)).toEqual([["SCHEMA", "findings"]]);
  });
});

// ── --verify ─────────────────────────────────────────────────────────────────────────────────────

/** `verifyLedgerFrame()` over a world, offline unless `verify`, which needs the feeds folder `UT_FIXTURE_FEEDS` names (or a `fetch` in `extra`). */
function verify(w: FrameWorld, verify = false, extra: Partial<Parameters<typeof verifyLedgerFrame>[0]> = {}): ReturnType<typeof verifyLedgerFrame> {
  return verifyLedgerFrame({ root: w.root, inDir: w.inDir, stamp: STAMP, verify, ...extra });
}

/** A page reader that fails and counts: a run that gets as far as a page calls it, and `verify` reports the page as unread. */
function failingFetch() {
  const spy = vi.fn(async () => { throw new Error("no page may be read in this test"); });
  return { spy, fetch: spy as unknown as typeof fetchFeed };
}

describe("verifyLedgerFrame, without pages", () => {
  it("FV1 a clean batch is ok offline: one warning that no page was read, the records built, nothing written", async () => {
    const w = frameWorld();
    const before = snapshotOf(w.root);
    const r = await verify(w);
    expect(r.ok).toBe(true);
    expect(pairs(r.issues)).toEqual([["INPUT_MISSING", "(verify)"]]);
    expect(r.issues[0]!.severity).toBe("warning");
    expect(r.records!.findings.map((f) => f.id)).toEqual([AI_ID, NONE_ID]);
    expect(r.folder.batch).toBe(FRAME_BATCH);
    expect(r.decided!.counts.kept).toEqual({ ai: 1, none: 1 });
    expect(r.snapshots.size).toBe(0);
    expect(r.contentDir).toBe(w.contentDir);
    expect(snapshotOf(w.root)).toEqual(before);
    expect(fs.existsSync(path.join(w.root, "cache"))).toBe(false);
  });

  it("FV2 the decided file's refusals stop the run before any page: no answer line, a Drop answer, a bad row, and a missing file", async () => {
    const cases: [string, string][] = [
      [frameDecidedText(frameRows(), ""), FRAME_DECIDED_FILE],
      [frameDecidedText(frameRows(), "Non-AI Landmarks answer: Drop"), FRAME_DECIDED_FILE],
      [frameDecidedText(rowsWith("L-103", { mark: "Drop" })), `${FRAME_DECIDED_FILE}: L-103`],
    ];
    for (const [decided, at] of cases) {
      const w = frameWorld({ decided });
      const { spy, fetch } = failingFetch();
      const r = await verify(w, true, { fetch });
      expect(r.ok).toBe(false);
      expect(r.records).toBeNull();
      expect(r.snapshots.size).toBe(0);
      // The decided file's own issue is the one to fix first: nothing else is read or checked against it, so it is the only error and the stored records are not read.
      expect(pairs(errorsOf(r.issues))).toEqual([["SCHEMA", at]]);
      expect(r.stored).toBeNull();
      expect(fs.existsSync(path.join(w.root, "cache"))).toBe(false);
      expect(spy).not.toHaveBeenCalled();
    }
    const w = frameWorld();
    fs.rmSync(path.join(w.root, FRAME_DECIDED_FILE));
    const { spy, fetch } = failingFetch();
    const missing = await verify(w, true, { fetch });
    expect(missing.ok).toBe(false);
    expect(missing.decided).toBeNull();
    expect(missing.issues[0]!.message).toContain("cannot be read");
    expect(spy).not.toHaveBeenCalled();
  });

  it("FV3 a stray stops the run before any page is read, with the strays as the issues", async () => {
    const w = frameWorld();
    fs.writeFileSync(path.join(w.dir, "issue.json"), "{}");
    const { spy, fetch } = failingFetch();
    const r = await verify(w, true, { fetch });
    expect(r.ok).toBe(false);
    expect(pairs(errorsOf(r.issues))).toEqual([["SCHEMA", "issue.json"]]);
    expect(r.records).toBeNull();
    expect(fs.existsSync(path.join(w.root, "cache"))).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  it("FV3b a structure error stops the run before any page is read: a non-Landmark, an unknown list, a first record in 2025, a Drop row's file and a missing ref each leave the page reader unused", async () => {
    const worlds: [string, FrameWorld][] = [
      ["significance", frameWorld({ files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.significance = "major"; f.ledger_frame = null; }) } })],
      ["list", frameWorld({ files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.ledger_frame = "checker:no-such-checker"; }) }, decided: frameDecidedText(rowsWith("L-102", { list: "checker:no-such-checker" })) })],
      ["2025", frameWorld({
        files: { [FRAME_FILE_AI]: frameAi(), "2025-12-30-01": edited(frameNone, (f) => { f.first_published = "2025-12-30"; f.rung_history[0].date = "2025-12-30"; }) },
        decided: frameDecidedText(rowsWith("L-102", { date: "2025-12-30" })),
      })],
      ["drop row", frameWorld({ decided: frameDecidedText(rowsWith("L-102", { mark: "Drop (bar_not_met)" })) })],
      ["ref", frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.related = ["cu:2026-09-09-01"]; }), [FRAME_FILE_NONE]: frameNone() } })],
    ];
    for (const [name, w] of worlds) {
      const { spy, fetch } = failingFetch();
      const r = await verify(w, true, { fetch });
      expect(r.ok, name).toBe(false);
      expect(r.records, name).toBeNull();
      expect(r.snapshots.size, name).toBe(0);
      expect(fs.existsSync(path.join(w.root, "cache")), name).toBe(false);
      expect(spy, name).not.toHaveBeenCalled();
    }
    // The control: the same reader is reached when nothing stops the run (a clean batch reads its pages), so the cases above stop for their shape and not because the reader is unreachable.
    const { spy, fetch } = failingFetch();
    await expect(verify(frameWorld(), true, { fetch })).rejects.toThrow("no page may be read");
    expect(spy).toHaveBeenCalled();
  });

  it("FV4 a folder that cannot be read rejects with InputError", async () => {
    const w = frameWorld();
    await expect(verifyLedgerFrame({ root: w.root, inDir: "seed/ledger-frame/no-such-batch", stamp: STAMP, verify: false })).rejects.toBeInstanceOf(InputError);
  });

  it("FV5 the structure checks run: a non-Landmark, an unknown list, a first record in 2025, a row that is marked Drop", async () => {
    const cases: [string, FrameWorld, string][] = [
      ["significance", frameWorld({ files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.significance = "major"; f.ledger_frame = null; }) } }), "significance"],
      ["list", frameWorld({ files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.ledger_frame = "checker:no-such-checker"; }) }, decided: frameDecidedText(rowsWith("L-102", { list: "checker:no-such-checker" })) }), "ledger_frame"],
      ["drop", frameWorld({ decided: frameDecidedText(rowsWith("L-102", { mark: "Drop (bar_not_met)" })) }), "longlist_id"],
    ];
    for (const [name, w, key] of cases) {
      const r = await verify(w);
      expect(r.ok, name).toBe(false);
      expect(r.records, name).toBeNull();
      expect(errorsOf(r.issues).some((i) => i.path === `findings/${FRAME_FILE_NONE}.json: ${key}`), name).toBe(true);
    }
    const old = frameWorld({
      files: { [FRAME_FILE_AI]: frameAi(), "2025-12-30-01": edited(frameNone, (f) => { f.first_published = "2025-12-30"; f.rung_history[0].date = "2025-12-30"; }) },
      decided: frameDecidedText(rowsWith("L-102", { date: "2025-12-30" })),
    });
    expect(pairs(errorsOf((await verify(old)).issues))).toEqual([["CATCHUP_SPAN", "findings/2025-12-30-01.json: first_published"]]);
  });

  it("FV6 the closed list reads config/checkers.json: checker:casp is accepted, an id the file does not have is refused", async () => {
    const ok = frameWorld({
      files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.ledger_frame = "checker:casp"; }) },
      decided: frameDecidedText(rowsWith("L-102", { list: "checker:casp" })),
    });
    expect(errorsOf((await verify(ok)).issues)).toEqual([]);
    const bad = frameWorld({
      files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.ledger_frame = "checker:no-such-checker"; }) },
      decided: frameDecidedText(rowsWith("L-102", { list: "checker:no-such-checker" })),
    });
    const r = await verify(bad);
    expect(r.ok).toBe(false);
    expect(errorsOf(r.issues).some((i) => i.message.includes("names no entry of config/checkers.json"))).toBe(true);
  });

  it("FV7 DUPLICATE: a stored finding of any age, here one of 2025 with the same title, refuses the file; a stored finding that shares nothing does not", async () => {
    const old = withStored("bio-2025-0001", (f) => {
      f.title = { en: frameAi().title, zh: null };
      f.briefs = ["2025-03-04"];
      f.first_brief = "2025-03-04";
      f.first_published = "2025-03-04";
    });
    const r = await verify(frameWorld({ stored: old }));
    expect(r.ok).toBe(false);
    expect(pairs(errorsOf(r.issues))).toEqual([["DUPLICATE", `findings/${FRAME_FILE_AI}.json: title`]]);
    expect(r.records).toBeNull();

    const other = await verify(frameWorld({ stored: withStored("bio-2026-0004", () => {}) }));
    expect(errorsOf(other.issues)).toEqual([]);
    // The stored id is taken, so the files take the next two.
    expect([...other.records!.ids.values()]).toEqual(["bio-2026-0005", "earth-2026-0006"]);
  });

  it("FV8 DUPLICATE: a stored finding with the same DOI refuses the file", async () => {
    const stored = withStored("bio-2026-0004", (f) => { f.artefacts.doi = [frameAi().artefacts.doi[0]]; f.sources[0].doi = frameAi().artefacts.doi[0]; });
    const r = await verify(frameWorld({ stored }));
    const dup = errorsOf(r.issues).filter((i) => i.code === "DUPLICATE");
    expect(dup.length).toBeGreaterThan(0);
    expect(dup.every((i) => i.path.startsWith(`findings/${FRAME_FILE_AI}.json`))).toBe(true);
    expect(dup[0]!.message).toContain("bio-2026-0004");
  });

  it("FV9 DUPLICATE: a title an earlier file of the batch holds, in the same field, refuses the later file only", async () => {
    const w = frameWorld({
      files: {
        [FRAME_FILE_AI]: frameAi(),
        [FRAME_FILE_NONE]: frameNone(),
        "2026-05-04-01": edited(frameAi, (f) => {
          f.longlist_id = "L-104";
          f.first_published = "2026-05-04";
          f.rung_history[0].date = "2026-05-04";
          f.sources = f.sources.map((s: Record<string, any>) => ({ ...s, url: `${s.url}-again`, doi: s.doi === null ? null : `${s.doi}-again` }));
          f.artefacts.doi = [`${f.artefacts.doi[0]}-again`];
          f.terms = [{ new: false, id: "antimicrobial-resistance" }];
        }),
      },
      decided: frameDecidedText([...frameRows(), { id: "L-104", list: "physics-world-top10-2026", item: "again", date: "2026-05-04", role: "ai", mark: "Keep" }]),
    });
    const r = await verify(w);
    const errors = errorsOf(r.issues);
    expect(errors.map((i) => [i.code, i.path])).toEqual([["DUPLICATE", "findings/2026-05-04-01.json: title"]]);
    expect(r.ok).toBe(false);
  });

  it("FV10 a term the glossary already holds is TERM_DEFINED once, at the term, and no records come back", async () => {
    const r = await verify(frameWorld({ stored: withTerm() }));
    expect(r.ok).toBe(false);
    expect(r.records).toBeNull();
    const defined = errorsOf(r.issues).filter((i) => i.code === "TERM_DEFINED");
    expect(defined.map((i) => i.path)).toEqual([`findings/${FRAME_FILE_AI}.json: terms[0]`]);
    expect(defined[0]!.message).toContain("already in the glossary");
  });

  it("FV11 a term another file of the batch defines first refuses the later file's definition, said of the batch", async () => {
    const w = frameWorld({
      files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.terms = frameAi().terms; }) },
    });
    const defined = errorsOf((await verify(w)).issues).filter((i) => i.code === "TERM_DEFINED");
    expect(defined.map((i) => i.path)).toEqual([`findings/${FRAME_FILE_NONE}.json: terms[0]`]);
    expect(defined[0]!.message).toContain("an earlier file of the batch");
    expect(defined[0]!.message).not.toContain("catch-up");
  });

  it("FV15 the run date bounds every date: a rung entry or a first record after the stamp's date is CATCHUP_SPAN, and the same files pass when the stamp is a day later", async () => {
    const dayAfter = addDays(D, 1);
    const verifyOn = (w: FrameWorld, date: string) => verifyLedgerFrame({ root: w.root, inDir: w.inDir, stamp: dryRunStamp(date, CODE_COMMIT), verify: false });

    const entry = frameWorld({
      files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.rung_history.push({ rung: "checked", date: dayAfter, source_id: "s1", route: "peer_review", checks: [], note: null }); }), [FRAME_FILE_NONE]: frameNone() },
    });
    const early = await verifyOn(entry, D);
    expect(early.ok).toBe(false);
    expect(early.records).toBeNull();
    expect(pairs(errorsOf(early.issues))).toEqual([["CATCHUP_SPAN", `findings/${FRAME_FILE_AI}.json: rung_history[1].date`]]);
    const onTime = await verifyOn(entry, dayAfter);
    expect(errorsOf(onTime.issues)).toEqual([]);
    expect(onTime.ok).toBe(true);

    const late = frameWorld({
      files: { [FRAME_FILE_AI]: frameAi(), [`${dayAfter}-01`]: edited(frameNone, (f) => { f.first_published = dayAfter; f.rung_history[0].date = dayAfter; }) },
      decided: frameDecidedText(rowsWith("L-102", { date: dayAfter })),
    });
    const tooSoon = await verifyOn(late, D);
    expect(tooSoon.ok).toBe(false);
    expect(errorsOf(tooSoon.issues).every((i) => i.code === "CATCHUP_SPAN")).toBe(true);
    expect(errorsOf(tooSoon.issues).map((i) => i.path)).toContain(`findings/${dayAfter}-01.json: first_published`);
    const fine = await verifyOn(late, dayAfter);
    expect(errorsOf(fine.issues)).toEqual([]);
    expect(fine.ok).toBe(true);
  });

  it("FV16 a stamp that is not a calendar date is one issue and stops the run", async () => {
    const w = frameWorld();
    const { spy, fetch } = failingFetch();
    const r = await verifyLedgerFrame({ root: w.root, inDir: w.inDir, stamp: { ...STAMP, date: "2026-02-30" }, verify: true, fetch });
    expect(r.ok).toBe(false);
    expect(pairs(errorsOf(r.issues))).toEqual([["SCHEMA", "(date)"]]);
    expect(r.records).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("verifyLedgerFrame: a Landmark that is below the bar is refused with the code of the rule it breaks", () => {
  /** The error codes at the none file (the base file for the earth Landmark) after an offline verify with it edited. */
  async function codesOf(change: (f: Record<string, any>) => void): Promise<{ codes: string[]; ok: boolean; paths: string[] }> {
    const r = await verify(frameWorld({ files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, change) } }));
    const found = errorsOf(r.issues);
    expect(found.every((i) => i.path.startsWith(`findings/${FRAME_FILE_NONE}.json`)), "the AI file is clean").toBe(true);
    expect(r.records).toBeNull();
    return { codes: [...new Set(found.map((i) => i.code))], ok: r.ok, paths: found.map((i) => i.path) };
  }

  it("FC1 LANDMARK_BASIS: a Checked Landmark with one reaction, or with two from the same affiliation, is refused", async () => {
    const one = await codesOf((f) => { f.reactions = f.reactions.slice(0, 1); f.sources = f.sources.slice(0, 2); });
    expect(one.ok).toBe(false);
    expect(one.codes).toEqual(["LANDMARK_BASIS"]);
    const same = await codesOf((f) => { f.reactions[1].affiliation = f.reactions[0].affiliation; });
    expect(same.codes).toEqual(["LANDMARK_BASIS"]);
    // The base file is clean, so the code is the edit's.
    const clean = await verify(frameWorld());
    expect(errorsOf(clean.issues)).toEqual([]);
  });

  it("FC2 RUNG_EVIDENCE: a route that a paper cannot show (machine-checked proof) is refused at the entry's source", async () => {
    const r = await codesOf((f) => { f.rung_history[0].route = "machine_proof"; });
    expect(r.codes).toEqual(["RUNG_EVIDENCE"]);
    expect(r.paths).toEqual([`findings/${FRAME_FILE_NONE}.json: rung_history[0].source_id`]);
  });

  it("FC3 SETBACK_MAJOR: a setback with no AI role is refused", async () => {
    const r = await codesOf((f) => { f.kind = "setback"; });
    expect(r.codes).toEqual(["SETBACK_MAJOR"]);
    expect(r.paths).toEqual([`findings/${FRAME_FILE_NONE}.json: ai.role`]);
  });

  it("FC4 a Landmark that is only at Preprint is refused for what it breaks: its label, its evidence, the cap on a claim and its basis", async () => {
    const r = await codesOf((f) => { f.rung_history[0].rung = "preprint"; f.rung_history[0].route = null; });
    expect(r.ok).toBe(false);
    expect([...r.codes].sort()).toEqual(["CLAIMED_CAP", "LANDMARK_BASIS", "RUNG_EVIDENCE", "WHO_SAYS"]);
  });

  it("FC5 NON_AI_LANDMARK_ONLY: a file with no AI role that is not filed a Landmark is refused by the structure check first, and the judge says the same code on it", async () => {
    const w = frameWorld({ files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.significance = "major"; f.ledger_frame = null; }) } });
    const r = await verify(w);
    expect(r.ok).toBe(false);
    expect(errorsOf(r.issues).some((i) => i.code === "SCHEMA" && i.path === `findings/${FRAME_FILE_NONE}.json: significance`)).toBe(true);
    // Called directly, the catch-up's judge (which the frame reuses unchanged, with its codes) names the rule too: removing the code from its list would show here.
    const item = readFrameFiles(w.dir).folder.findings.find((f) => f.stem === FRAME_FILE_NONE)!;
    const judged = judgeCatchUpFinding(item, { config, date: D, evidence: null, related: [], stored: { findings: [], corrections: [], terms: [] } });
    expect(judged.filter((i) => i.severity === "error").map((i) => i.code)).toContain("NON_AI_LANDMARK_ONLY");
  });
});

describe("verifyLedgerFrame, reading the pages", () => {
  beforeEach(() => {
    process.env.UT_FIXTURE_FEEDS = frameFeeds();
  });

  it("FV12 every source page is read and the batch is clean: the snapshots are kept, the archive rows carry their hashes", async () => {
    const w = frameWorld();
    const r = await verify(w, true);
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.snapshots.size).toBe(6);
    expect(fs.existsSync(path.join(w.root, "cache", "snapshots"))).toBe(true);
    for (const f of r.records!.findings) {
      for (const s of f.sources) expect(r.records!.archive.urls[normalizeUrl(s.url)]!.sha256, s.url).toMatch(/^[0-9a-f]{64}$/);
    }
    // The content folder is untouched.
    expect(filesOf(w.contentDir)).toEqual(filesOf(path.join(w.root, "content")));
  });

  it("FV13 a quote that is not on its page fails QUOTE_VERBATIM at that file", async () => {
    const w = frameWorld({
      files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.reactions[0].quote = "The tests were careful and nobody can repeat them"; }), [FRAME_FILE_NONE]: frameNone() },
    });
    const r = await verify(w, true);
    expect(r.ok).toBe(false);
    expect(r.records).toBeNull();
    const found = errorsOf(r.issues);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((i) => i.path.startsWith(`findings/${FRAME_FILE_AI}.json`))).toBe(true);
    expect(found.map((i) => i.code)).toContain("QUOTE_VERBATIM");
  });

  it("FV14 a page that cannot be read fails SEED_SOURCES with the batch's folder in its hint", async () => {
    const w = frameWorld({
      files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.sources[0].url = "https://journals.plos.org/plosone/article/ut-sample-frame-missing"; }) },
    });
    const r = await verify(w, true);
    expect(r.ok).toBe(false);
    const found = errorsOf(r.issues).filter((i) => i.path.startsWith(`findings/${FRAME_FILE_NONE}.json`));
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((i) => i.code === "SEED_SOURCES")).toBe(true);
    expect(found.every((i) => i.hint === null || !i.hint.includes("seed/catchup"))).toBe(true);
  });

  afterEach(() => {
    delete process.env.UT_FIXTURE_FEEDS;
  });
});

// ── The report ───────────────────────────────────────────────────────────────────────────────────

describe("frameReport: Pace C's 2026 row before and after", () => {
  /** The report of a world's batch, with the records built offline. */
  function report(w: FrameWorld, date: string = D) {
    const folder = readFrameFiles(w.dir).folder;
    const stored = readStored(w.contentDir);
    const records = buildLedgerFrameRecords({ folder, config, stored, stamp: dryRunStamp(date, CODE_COMMIT), hashes: {} }).records!;
    return { r: frameReport({ folder, records, decided: decidedOf(w), stored, config, date }), records, stored, folder };
  }

  it("FP1 the row before and after is what landmarkCounts() reads on the written tree, a day after the push", () => {
    const w = frameWorld();
    const { r, records } = report(w);
    const tree = treeOf(w, records.files);
    const read = (dir: string): Finding[] => (fs.existsSync(path.join(dir, "findings")) ? fs.readdirSync(path.join(dir, "findings")).sort().map((n) => Finding.parse(JSON.parse(fs.readFileSync(path.join(dir, "findings", n), "utf8")))) : []);
    const asOf = addDays(D, 1);
    const checkers = config.checkers.checkers;
    const after = landmarkCounts(read(tree), w.stored.corrections, checkers, asOf);
    const before = landmarkCounts(w.stored.findings, w.stored.corrections, checkers, asOf);
    expect(r.asOf).toBe(asOf);
    expect(r.date).toBe(D);
    expect(r.row.after).toEqual(after.landmarks.by_year.find((y) => y.year === 2026));
    expect(r.row.before).toEqual(before.landmarks.by_year.find((y) => y.year === 2026));
    expect(r.row.before).toEqual({ year: 2026, ai: 0, all: 0 });
    expect(r.row.after).toEqual({ year: 2026, ai: 1, all: 2 });
    expect(r.files.filter((f) => f.counted).map((f) => f.id)).toEqual(after.ids.filter((id) => records.findings.some((f) => f.id === id)));
  });

  it("FP2 each file is listed with its id, its list, its AI role and whether C counts it", () => {
    const { r } = report(frameWorld());
    expect(r.batch).toBe(FRAME_BATCH);
    expect(r.files).toEqual([
      { name: `findings/${FRAME_FILE_AI}.json`, stem: FRAME_FILE_AI, id: AI_ID, row: "L-101", list: "physics-world-top10-2026", role: "ai", first_published: "2026-03-02", counted: true, reason: null },
      { name: `findings/${FRAME_FILE_NONE}.json`, stem: FRAME_FILE_NONE, id: NONE_ID, row: "L-102", list: "science-boty-2026", role: "none", first_published: "2026-04-01", counted: true, reason: null },
    ]);
    expect(r.notices).toEqual([]);
  });

  it("FP3 the decided file's counts are in the report", () => {
    const w = frameWorld();
    const { r } = report(w);
    expect(r.decided).toEqual(decidedOf(w).counts);
    expect(r.decided.dropped.none).toBe(1);
    expect(r.decided.byReason.not_a_result.none).toBe(1);
  });

  it("FP4 a Landmark that C does not count yet is a warning with its reason, not a refusal, and it leaves the row as it was", () => {
    const w = frameWorld({
      files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, (f) => { f.rung_history[0].route = "rerun"; }) },
    });
    const { r } = report(w);
    expect(r.row.after).toEqual({ year: 2026, ai: 1, all: 1 });
    const file = r.files.find((f) => f.id === NONE_ID)!;
    expect(file.counted).toBe(false);
    expect(file.reason).toContain("pre-v0.5 bar of C");
    expect(r.notices.map((n) => [n.code, n.severity, n.path])).toEqual([["SCHEMA", "warning", `findings/${FRAME_FILE_NONE}.json`]]);
    expect(r.notices[0]!.message).toContain("is stored and shown in the Ledger, but Pace C does not count it yet");
    // The same file in the verify is not an error: the records are still built.
    const folder = readFrameFiles(w.dir).folder;
    expect(buildLedgerFrameRecords({ folder, config, stored: readStored(w.contentDir), stamp: STAMP, hashes: {} }).records).not.toBeNull();
  });

  it("FP5 check speed over the same window: when every counted entry predates rules_v05_from the batch adds no case and the cells do not move; without rules_v05_from there is no cell", () => {
    const w = frameWorld();
    const { r, folder, records, stored } = report(w);
    // The base files' counted entries are dated 2026-03-02 and 2026-04-01, before the rules date.
    expect(rulesV05From(config)! > "2026-04-01").toBe(true);
    expect(r.speed).not.toBeNull();
    expect(r.speed!.added).toEqual([]);
    expect(r.speed!.days).toEqual({});
    expect(r.speed!.after).toEqual(r.speed!.before);
    expect(r.speed!.window).toEqual({ from: addDays(addDays(D, 1), -7 * config.run.pace.check_speed_weeks), to: D });
    const replay = { checkers: config.checkers, counters: config.counters, run: { ...config.run, rules_v05_from: undefined } };
    const none = frameReport({ folder, records, decided: decidedOf(w), stored, config: replay as typeof config, date: D });
    expect(none.speed).toBeNull();
  });

  it("FP5b check speed moves when a file's first counted entry is dated on or after rules_v05_from: the AI file becomes a case with its days from its first public record; the file with no AI role is none", () => {
    const date = "2026-12-20";
    const entry = "2026-12-11";
    expect(rulesV05From(config)! <= entry).toBe(true);
    const w = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.rung_history[0].date = entry; }), [FRAME_FILE_NONE]: frameNone() } });
    const { r, folder, records, stored } = report(w, date);
    const days = daysBetween("2026-03-02", entry);
    expect(days).toBe(284);
    expect(r.speed!.window).toEqual({ from: addDays(addDays(date, 1), -7 * config.run.pace.check_speed_weeks), to: date });
    expect(r.speed!.added).toEqual([AI_ID]);
    expect(r.speed!.before).toEqual({ cases: 0, median_days: null, at_first_record: 0, too_few: true });
    // One case is fewer than check_speed_min_cases, so the cell has its count and no median ...
    expect(r.speed!.after).toEqual({ cases: 1, median_days: null, at_first_record: 0, too_few: true });
    // ... and the report still says how long the case is, so a long case is seen before the push and not only when enough cases make a median.
    expect(r.speed!.days).toEqual({ [AI_ID]: days });
    // With the minimum lowered to one, the median is the case's days.
    const lowered = { checkers: config.checkers, counters: config.counters, run: { ...config.run, pace: { ...config.run.pace, check_speed_min_cases: 1 } } } as typeof config;
    const one = frameReport({ folder, records, decided: decidedOf(w), stored, config: lowered, date });
    expect(one.speed!.before).toEqual({ cases: 0, median_days: null, at_first_record: 0, too_few: true });
    expect(one.speed!.after).toEqual({ cases: 1, median_days: days, at_first_record: 0, too_few: false });
    expect(one.speed!.added).toEqual([AI_ID]);
    expect(one.speed!.days).toEqual({ [AI_ID]: days });
    // A case is in the window by the date of its entry: the same file reported two years on has its entry before the window, so it is no case.
    const stale = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { f.rung_history[0].date = entry; }), [FRAME_FILE_NONE]: frameNone() } });
    expect(report(stale, "2028-12-20").r.speed!.added).toEqual([]);
  });

  it("FP8 the reason a Landmark is not counted names the test it fails: a setback, a rung C does not count, a basis that rests on a post, and an entry not yet recorded", () => {
    const cases: [string, (f: Record<string, any>) => void, string][] = [
      ["setback", (f) => { f.kind = "setback"; }, "it is filed as a setback, which C does not count"],
      ["preprint rung", (f) => { f.rung_history[0].rung = "preprint"; f.rung_history[0].route = null; }, "its rung is preprint, and C counts Checked, Confirmed and Applied only"],
      ["post basis", (f) => {
        f.sources[1] = { ...f.sources[1], kind: "post", publisher: f.reactions[0].who, affiliation: f.reactions[0].affiliation, url: "https://bsky.app/profile/dara.example.com/post/3kabc123" };
      }, "its basis rests on a post, and fewer than 2 outside affiliations stand behind its reactions that cite no post"],
    ];
    for (const [name, change, reason] of cases) {
      const w = frameWorld({ files: { [FRAME_FILE_AI]: frameAi(), [FRAME_FILE_NONE]: edited(frameNone, change) } });
      const { r } = report(w);
      const file = r.files.find((f) => f.id === NONE_ID)!;
      expect(file.counted, name).toBe(false);
      expect(file.reason, name).toBe(reason);
      expect(r.row.after, name).toEqual({ year: 2026, ai: 1, all: 1 });
      expect(r.files.find((f) => f.id === AI_ID)!.reason, name).toBeNull();
      expect(r.notices.map((n) => [n.severity, n.path]), name).toEqual([["warning", `findings/${FRAME_FILE_NONE}.json`]]);
      expect(r.notices[0]!.message, name).toContain(reason);
    }

    // Records stamped a few days after the date the report reads: no entry is recorded on or before that date.
    const w = frameWorld();
    const folder = readFrameFiles(w.dir).folder;
    const stored = readStored(w.contentDir);
    const later = buildLedgerFrameRecords({ folder, config, stored, stamp: dryRunStamp(addDays(D, 14), CODE_COMMIT), hashes: {} }).records!;
    const r = frameReport({ folder, records: later, decided: decidedOf(w), stored, config, date: D });
    expect(r.row.after).toEqual({ year: 2026, ai: 0, all: 0 });
    expect(r.files.map((f) => [f.counted, f.reason])).toEqual([[false, `no entry at Checked or above is recorded on or before ${D}`], [false, `no entry at Checked or above is recorded on or before ${D}`]]);
    expect(r.notices).toHaveLength(2);
  });

  it("FP9 a file that adds to the ledger counter ancient_texts_ai is a warning, since no date gates that counter: it names the counter, its figures and the recompute", () => {
    // A result of the humanities in ancient-texts, with an AI role, at a counted rung: the one shape the counter reads. The other file (no AI role) is the same shape without the role.
    const ancient = (f: Record<string, any>): void => { f.field = "humanities"; f.subfield = "ancient-texts"; };
    const w = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, ancient), [FRAME_FILE_NONE]: edited(frameNone, ancient) } });
    const { r, stored } = report(w);
    const counter = config.counters.counters.find((c) => c.id === "ancient_texts_ai")!;
    const was = ancientTextsAi(counter, stored.findings, stored.corrections, r.asOf).value!;
    const warned = r.notices.filter((n) => n.message.includes("ancient_texts_ai"));
    expect(warned.map((n) => [n.code, n.severity, n.path])).toEqual([["SCHEMA", "warning", `findings/${FRAME_FILE_AI}.json`]]);
    expect(warned[0]!.message).toContain(`(${was} before the batch, ${was + 1} after, as read for ${r.asOf})`);
    expect(warned[0]!.message).toContain("No date gates that counter");
    expect(warned[0]!.message).toContain("metrics --recompute of an earlier Saturday's file");
    // Nothing else in the report changes for it: C counts both files, and the one file with no AI role adds nothing to the counter.
    expect(r.files.map((f) => f.counted)).toEqual([true, true]);
    expect(r.notices).toHaveLength(1);
    // The same two files outside ancient-texts add nothing to it, and nor does an AI file there that is no result (the counter counts results only).
    expect(report(frameWorld()).r.notices).toEqual([]);
    const capability = frameWorld({ files: { [FRAME_FILE_AI]: edited(frameAi, (f) => { ancient(f); f.kind = "capability"; }), [FRAME_FILE_NONE]: frameNone() } });
    expect(report(capability).r.notices.filter((n) => n.message.includes("ancient_texts_ai"))).toEqual([]);
  });

  it("FP6 a push on the last day of 2026 reads the 2026 row at 2027-01-01, where C has a 2027 row too", () => {
    const w = frameWorld();
    const { r } = report(w, "2026-12-31");
    expect(r.asOf).toBe("2027-01-01");
    expect(r.row.after).toEqual({ year: 2026, ai: 1, all: 2 });
  });

  it("FP7 the report reads and changes nothing: frozen inputs give the same report twice", () => {
    const w = frameWorld();
    const folder = deepFreeze(readFrameFiles(w.dir).folder);
    const stored = deepFreeze(readStored(w.contentDir));
    const records = deepFreeze(buildLedgerFrameRecords({ folder, config, stored, stamp: STAMP, hashes: {} }).records!);
    const decided = deepFreeze(decidedOf(w));
    const a = frameReport({ folder, records, decided, stored, config, date: D });
    const b = frameReport({ folder, records, decided, stored, config, date: D });
    expect(a).toEqual(b);
  });
});
