// The 2026 Landmark frame's records and the checks that come before them (SPEC §8.15): what `scripts/ledger-frame.ts` reads, checks and, for the dry run, writes,
// and what the push (`publishFrame()`, scripts/publish.ts) commits. New for this project; Cyber has no frame. A frame batch is a folder of Landmark files
// (`seed/ledger-frame/<batch>/findings/<first_published>-<nn>.json`, the catch-up's `CatchUpFinding` form) that a person chose from a list the Ledger's own frame names
// (Physics World's Top 10, a science magazine's Breakthrough of the Year, a prize body of `config/checkers.json`); the push stores each as a history finding in the form of the
// 57 Ledger seeds, so Pace C (SPEC §5.5) counts it in the row of its year. It reuses the catch-up's reader, judge and builders by import and changes none of them
// (`scripts/lib/catchup.ts` is imported by `scripts/catchup.ts`, the tests and this file, never by the morning).
//
//   FRAME_LISTS, frameLists()       the closed list of frame names: two fixed ones and `checker:<id>` for each id of `config/checkers.json`
//   readFrameFiles(dir)             `findings/` of one batch as `CatchUpFinding`, and every stray of the batch folder (SPEC §8.15 "The batch")
//   parseFrameDecided(text)         `docs/reports/frame-2026/decided.md`: the answer on non-AI Landmarks (Keep is required) and one row for each candidate considered,
//                                   with its list, its first public record's date, its AI role and Keep or Drop with a reason from a closed vocabulary
//   frameStructureIssues(...)       the catch-up's ref and row checks, and: a Landmark, a frame name in the closed list, a first public record in 2026, the row agrees with the file
//   ledgerFrameFindingOf(...)       one file as the stored history `Finding` the push writes
//   buildLedgerFrameRecords(...)    the findings, the new glossary terms and the archive index (URL rows only), and the text of each file, as the `FramePlan` of publish
//   verifyLedgerFrame(...)          the whole of `--verify`, in the spec's order, returning the records when nothing is wrong
//   frameReport(...)                what the dry run shows JL before the go: C's 2026 row before and after, check speed, each file counted or not, the decided counts
//
// Pure and deterministic where it builds: every date and stamp it writes comes from its inputs (`Stamp`), so a dry run is byte-identical on a rerun.

import fs from "node:fs";
import path from "node:path";
import { ZodError } from "zod";
import { loadConfig, rulesV05From, type LoadedConfig } from "../../lib/config";
import { addDays, isValidDate } from "../../lib/dates";
import { frameBatchFolder, isFrameBatch, FRAME_FOLDER } from "../../lib/frame-batch";
import { byCodeUnit } from "../../lib/ids";
import { hasAiRole, isCounted } from "../../lib/items";
import { jsonText } from "../../lib/json";
import { findingDisclosure } from "../../lib/apply";
import { ancientTextsAi } from "../../lib/metrics/counters";
import { checkSpeed, landmarkCounts, type CheckSpeedSettings } from "../../lib/metrics/ledger-stats";
import { hasOldRoute, independentAffiliations, isCountedRung } from "../../lib/rungs";
import { catchUpSpanIssues } from "../../lib/rules/catchup";
import { error, warning, type ValidationIssue } from "../../lib/rules/types";
import { CATCHUP_FILE_RE, CatchUpFinding } from "../../lib/schema/catchup";
import type { IsoDate } from "../../lib/schema/common";
import type { Checker } from "../../lib/schema/config";
import { Finding } from "../../lib/schema/finding";
import { GlossaryFile, Term } from "../../lib/schema/glossary";
import type { CheckSpeed, LandmarkYear, SpeedCell } from "../../lib/schema/metrics";
import { ArchiveIndex } from "../../lib/schema/misc";
import { normalizeUrl } from "../../lib/urls";
import { schemaIssues } from "../../lib/validate";
import type { FieldId } from "../../lib/vocab";
import { InputError, newTermId } from "../ledger-seed";
import {
  archiveUrls, entriesOf, errorsOf, glossaryText, inFile, judgeCatchUpFinding, noSnapshotIssue, pagesOf, planIds, planTerms, readOne, readStored, resolveRef, stemOfId,
  structureIssues, VERIFY_LIMIT_MS, type CatchUpFolder, type Judging, type LoadedFinding, type Mark, type Stamp, type Stored, type StoredFindings, type VerifyOptions,
} from "./catchup";
import { buildEvidence } from "./evidence";
import { realDeadline } from "./clock";
import { SNAPSHOT_LIMITS, readSnapshot, snapshotHashes, snapshotUrls, type Snapshot, type SnapshotHashes } from "./snapshot";
import type { FramePlan } from "../publish";

// ── Constants ────────────────────────────────────────────────────────────────────────────────────

/** Where the saved decisions of every batch are, relative to the repository root (SPEC §8.15 "The decided file"). */
export const FRAME_DECIDED_FILE = "docs/reports/frame-2026/decided.md";

/** The first and the last day of the frame: a result is in it when its first public record is dated in 2026 (an earlier year's row of Pace C is closed, SPEC §5.5). */
export const FRAME_FROM = "2026-01-01";
export const FRAME_TO = "2026-12-31";

/** The frame names that no file of `config/` lists: the Ledger's own lists of 2026. A `checker:<id>` name is added for each id of `config/checkers.json` (`frameLists()`). */
export const FRAME_LISTS = ["science-boty-2026", "physics-world-top10-2026"] as const;

/** What a frame name starts with when it names a prize body or a registry of `config/checkers.json`. */
export const FRAME_CHECKER_PREFIX = "checker:";

/** How many row ids the one notice about Keep rows with no file names; the rest are counted. */
const UNUSED_ROWS_SHOWN = 10;

/** The first row of the frame's decided file: `L-001` to `L-097` are the catch-up's rows (`docs/reports/catchup/decided.md`), so a frame row is `L-101` and up. */
export const FRAME_FIRST_ROW = 101;

/**
 * Why a candidate row is dropped: a closed vocabulary that never names the AI role (SPEC §8.15 "The decided file"), so the table shows whether the 2026 row was selected by it.
 * `no_primary_page`: no page that the allowlist lists for the result; `bar_not_met`: no entry at Checked or above, or fewer than two outside affiliations (LANDMARK_BASIS);
 * `first_record_before_2026`: the result is older than the frame; `dangerous_detail`: the page needs detail that AGENTS.md rule 10 keeps out; `duplicate_of_stored`: a stored finding
 * already holds it (DUPLICATE); `list_not_readable`: the list or its item could not be read; `not_a_result`: the list honours a person, a body of work or a plan, not a result.
 */
export const DROP_REASONS = [
  "no_primary_page", "bar_not_met", "first_record_before_2026", "dangerous_detail", "duplicate_of_stored", "list_not_readable", "not_a_result",
] as const;
export type DropReason = (typeof DROP_REASONS)[number];

/**
 * "Sharply" (SPEC §8.15): the drop rates of the rows with an AI role and the rows without differ by at least this much (a fraction: 0.3 is thirty points), when both groups have a row and
 * at least one of them has `DROP_RATE_MIN_ROWS` rows. A notice, never a refusal: the reviewer reads the table. The small group needs only one row, since a list that is mostly one role
 * (Physics World's Top 10 has few AI items) is the usual case, and a group of two that is all kept against a group of ten that is all dropped is the pattern to see; its rate is coarse,
 * so the notice is read and not trusted.
 */
export const DROP_RATE_GAP = 0.3;
export const DROP_RATE_MIN_ROWS = 3;

/** The AI role of a candidate row: `ai` for any role but none, `none` for a result made without AI. */
export type FrameRole = "ai" | "none";

// ── The closed list of frame names ───────────────────────────────────────────────────────────────

/** The closed list for this run: the fixed names, then `checker:<id>` for each id of `config/checkers.json`, in the file's order. */
export function frameLists(checkerIds: Iterable<string>): string[] {
  return [...FRAME_LISTS, ...[...checkerIds].map((id) => `${FRAME_CHECKER_PREFIX}${id}`)];
}

/** What is wrong with a frame name, or null when it is in the closed list. A `checker:` name must name an id of `config/checkers.json`. */
export function frameListProblem(name: string, checkerIds: Iterable<string>): string | null {
  const lists = frameLists(checkerIds);
  if (lists.includes(name)) return null;
  if (name.startsWith(FRAME_CHECKER_PREFIX)) return `${JSON.stringify(name)} names no entry of config/checkers.json`;
  return `${JSON.stringify(name)} is not a frame name (${FRAME_LISTS.join(", ")} or checker:<id> of config/checkers.json)`;
}

// ── The saved decisions ──────────────────────────────────────────────────────────────────────────

/** One candidate row of the decided file. */
export interface FrameRow {
  /** `L-101` and up. */
  id: string;
  /** The frame name of the list that put the candidate up (a pattern check here; the closed list is `frameStructureIssues()`'s). */
  list: string;
  item: string;
  /** The first public record's date, or `unknown` on a dropped row. */
  date: string;
  role: FrameRole;
  mark: "keep" | "drop";
  /** The reason of a dropped row; null on a kept one. */
  reason: DropReason | null;
}

/** Rows counted by AI role. */
export interface RoleCounts {
  ai: number;
  none: number;
}

/** The decided file's counts: what the report prints and the drop-rate notice reads. */
export interface FrameCounts {
  kept: RoleCounts;
  dropped: RoleCounts;
  /** Dropped rows by reason and AI role, every reason of the vocabulary present. */
  byReason: Record<DropReason, RoleCounts>;
}

/** What `docs/reports/frame-2026/decided.md` records. */
export interface FrameDecided {
  /** `Non-AI Landmarks answer: Keep|Drop`; null when the line is missing or says anything else. The frame needs Keep: parsing without it is an error. */
  nonAi: "keep" | "drop" | null;
  /** Each row of the table, by id, in the file's order. */
  rows: ReadonlyMap<string, FrameRow>;
  counts: FrameCounts;
}

const emptyRoles = (): RoleCounts => ({ ai: 0, none: 0 });

/** Counts the rows by mark, reason and AI role. */
export function frameCounts(rows: Iterable<FrameRow>): FrameCounts {
  const counts: FrameCounts = { kept: emptyRoles(), dropped: emptyRoles(), byReason: Object.fromEntries(DROP_REASONS.map((r) => [r, emptyRoles()])) as Record<DropReason, RoleCounts> };
  for (const row of rows) {
    if (row.mark === "keep") counts.kept[row.role] += 1;
    else {
      counts.dropped[row.role] += 1;
      if (row.reason !== null) counts.byReason[row.reason][row.role] += 1;
    }
  }
  return counts;
}

const percent = (x: number): string => `${Math.round(x * 100)}%`;

/**
 * The notice (a warning, never a refusal) when the drop rate of the rows with an AI role and of the rows with none differ sharply (`DROP_RATE_GAP`; both groups have a row and at least one
 * has `DROP_RATE_MIN_ROWS`): a pattern of drops that follows the AI role is how a frame's 2026 row would come to be selected by it. Null when the rates are alike, a group has no row or both
 * groups are small. The gap is compared in whole numbers (`dropped.ai / total.ai - dropped.none / total.none` against thirty points, each side multiplied out), since in floating point a gap of
 * exactly thirty points (7 of 10 against 4 of 10) reads as 0.2999... and would pass unseen.
 */
export function dropRateNotice(counts: Pick<FrameCounts, "kept" | "dropped">): ValidationIssue | null {
  const total = (role: FrameRole): number => counts.kept[role] + counts.dropped[role];
  const ai = total("ai");
  const none = total("none");
  if (ai === 0 || none === 0 || Math.max(ai, none) < DROP_RATE_MIN_ROWS) return null;
  // |dropped.ai / ai - dropped.none / none| >= GAP, times ai * none and 100: |dropped.ai * none - dropped.none * ai| * 100 >= GAP points * ai * none.
  const cross = Math.abs(counts.dropped.ai * none - counts.dropped.none * ai);
  if (cross * 100 < Math.round(DROP_RATE_GAP * 100) * ai * none) return null;
  const rate = (role: FrameRole): number => counts.dropped[role] / total(role);
  return warning("SCHEMA", FRAME_DECIDED_FILE,
    `The candidates dropped differ by AI role: ${counts.dropped.ai} of ${ai} rows with an AI role were dropped (${percent(rate("ai"))}) and ${counts.dropped.none} of ${none} rows with none (${percent(rate("none"))}), a gap of ${Math.round((cross * 100) / (ai * none))} points.`,
    "Read the table: a drop reason that follows the AI role would select the 2026 row by it.");
}

const ANSWER = /^Non-AI Landmarks answer:[ \t]*(.*?)[ \t]*$/gm;
/** A last cell: `Keep`, or `Drop (reason)`, with optional bold marks and a closing full stop. Group 1 is the word, group 2 the text in the brackets. */
const MARK = /^(?:\*\*)?(keep|drop)(?:\*\*)?(?:[ \t]*\([ \t]*([^()]*?)[ \t]*\))?\.?$/i;
const ROW_ID = /^L-(\d{3})$/;
/** The pattern of a frame name, as the schema holds it (`ID_PATTERNS.ledgerFrame`): checked here so that a row's list is a name before the closed list is read. */
const LIST_NAME = /^(?:checker:)?[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** The cells of a row: its id, list, item, first public record's date, AI role and mark. */
const ROW_CELLS = 6;

/**
 * Reads the text of the frame's decided file (SPEC §8.15 "The decided file"). The line `Non-AI Landmarks answer: Keep` is required (the frame's default, SPEC §0.4 row 875; a missing line, any
 * other value or a second line is an error, so a later change to Drop is a visible edit that the tool refuses). Every line of the table that starts `| L-` is a candidate row of six
 * cells: the row id (`L-101` and up, each once), the list (a frame name), the item, the first public record's date (a calendar date, or `unknown` on a dropped row), the AI role
 * (`ai` or `none`) and the mark, which is `Keep` or `Drop (<reason>)` with a reason of `DROP_REASONS`. A row with a wrong cell is an error at its id and is left out of the table.
 * The drop-rate notice (`dropRateNotice()`) is among the issues as a warning.
 */
export function parseFrameDecided(text: string): { decided: FrameDecided; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  const bad = (at: string, message: string, hint: string | null = null): void => void issues.push(error("SCHEMA", at, message, hint));

  let nonAi: "keep" | "drop" | null = null;
  const answers = [...text.matchAll(ANSWER)];
  if (answers.length === 0) {
    bad(FRAME_DECIDED_FILE, `${FRAME_DECIDED_FILE} has no line "Non-AI Landmarks answer: Keep"; the frame needs the answer on Landmarks made without AI.`,
      "Restore the line from the frame's PR; a frame batch is refused without it.");
  } else {
    if (answers.length > 1) bad(FRAME_DECIDED_FILE, `${FRAME_DECIDED_FILE} has ${answers.length} lines "Non-AI Landmarks answer:"; it has one.`);
    const value = answers[0]![1]!.toLowerCase();
    if (value === "keep") nonAi = "keep";
    else if (value === "drop") {
      nonAi = "drop";
      bad(FRAME_DECIDED_FILE, `The line "Non-AI Landmarks answer:" says Drop, and the frame needs Keep: with Drop the Landmarks made without AI would be left out of the 2026 row.`,
        "The answer is JL's; a change from Keep is a decision for a new PR, and the tool refuses the batch until then.");
    } else {
      bad(FRAME_DECIDED_FILE, `The line "Non-AI Landmarks answer:" ends with "${answers[0]![1]!.slice(0, 40)}"; it is Keep.`, "The frame's answer is Keep (SPEC §8.15).");
    }
  }

  const rows = new Map<string, FrameRow>();
  for (const line of text.split(/\r?\n/)) {
    if (!/^\|\s*L-/i.test(line)) continue;
    const cells = line.split("|").slice(1, line.trimEnd().endsWith("|") ? -1 : undefined).map((c) => c.trim());
    const id = cells[0]!;
    const at = `${FRAME_DECIDED_FILE}: ${id}`;
    const number = ROW_ID.exec(id);
    if (number === null) {
      bad(at, `A row's id is L- and three digits, such as L-101; this row starts ${JSON.stringify(id.slice(0, 20))}.`);
      continue;
    }
    if (Number(number[1]) < FRAME_FIRST_ROW) {
      bad(at, `${id} is a row of the catch-up's table: the frame's rows are L-${FRAME_FIRST_ROW} and up.`, "Number the frame's candidates from L-101.");
      continue;
    }
    if (rows.has(id)) {
      bad(at, `${id} is a row twice; each candidate is one row.`);
      continue;
    }
    if (cells.length !== ROW_CELLS) {
      bad(at, `${id} has ${cells.length} cells; a row has ${ROW_CELLS}: the id, the list, the item, the first public record's date, the AI role (ai or none) and Keep or Drop (<reason>).`);
      continue;
    }
    const [, list, item, date, roleCell, markCell] = cells as [string, string, string, string, string, string];
    let ok = true;
    if (!LIST_NAME.test(list)) {
      bad(at, `${id}'s list is ${JSON.stringify(list.slice(0, 60))}, which is no frame name (science-boty-2026, or checker:<id>, in lower case with hyphens).`);
      ok = false;
    }
    if (item === "") {
      bad(at, `${id} has an empty item cell.`);
      ok = false;
    }
    const role = roleCell.toLowerCase();
    if (role !== "ai" && role !== "none") {
      bad(at, `${id}'s AI role cell is ${JSON.stringify(roleCell.slice(0, 40))}; it is ai or none, for every row, dropped or kept.`,
        "The AI role is a column of the audit: no row is left without it.");
      ok = false;
    }
    const mark = MARK.exec(markCell);
    let reason: DropReason | null = null;
    let kind: "keep" | "drop" = "keep";
    if (mark === null) {
      bad(at, `${id}'s last cell is ${JSON.stringify(markCell.slice(0, 60))}; it is Keep, or Drop (<reason>) with a reason of ${DROP_REASONS.join(", ")}.`);
      ok = false;
    } else {
      kind = mark[1]!.toLowerCase() === "keep" ? "keep" : "drop";
      const given = mark[2];
      if (kind === "keep" && given !== undefined) {
        bad(at, `${id} is marked Keep with a reason in brackets; only a Drop has a reason.`);
        ok = false;
      } else if (kind === "drop" && (given === undefined || given === "")) {
        bad(at, `${id} is marked Drop with no reason; a drop gives one of ${DROP_REASONS.join(", ")}.`, "A dropped row's reason is on record, so the frame can be audited for selection by AI role.");
        ok = false;
      } else if (kind === "drop" && !(DROP_REASONS as readonly string[]).includes(given!)) {
        bad(at, `${id} is dropped for ${JSON.stringify(given!.slice(0, 40))}, which is no reason of the vocabulary (${DROP_REASONS.join(", ")}).`,
          "The reasons are closed, and none of them is an AI role.");
        ok = false;
      } else if (kind === "drop") {
        reason = given as DropReason;
      }
    }
    // A date is a calendar date. A dropped row may say `unknown` (a list or an item that could not be read has no first record to date); a kept row never does.
    // Only when the mark itself read: a row whose last cell is wrong is refused for that cell alone.
    if (mark !== null && !isValidDate(date) && !(date === "unknown" && kind === "drop")) {
      bad(at, `${id}'s date cell is ${JSON.stringify(date.slice(0, 40))}; it is the first public record's date as YYYY-MM-DD${kind === "drop" ? ", or unknown" : ""}.`);
      ok = false;
    }
    if (ok) rows.set(id, { id, list, item, date, role: role as FrameRole, mark: kind, reason });
  }

  const counts = frameCounts(rows.values());
  const notice = dropRateNotice(counts);
  if (notice !== null) issues.push(notice);
  return { decided: { nonAi, rows, counts }, issues };
}

/** The frame's decided file under `root` (or `file`); a missing or unreadable file is one issue, since nothing can be checked against the decisions without it. */
export function readFrameDecided(root: string, file: string = FRAME_DECIDED_FILE): { decided: FrameDecided | null; issues: ValidationIssue[] } {
  let text: string;
  try {
    text = fs.readFileSync(path.resolve(root, file), "utf8");
  } catch {
    return { decided: null, issues: [error("SCHEMA", file, `${file} cannot be read; it records the answer on non-AI Landmarks and a row for each candidate the frame considered (SPEC §8.15).`,
      "Restore the file from the frame's PR.")] };
  }
  return parseFrameDecided(text);
}

// ── Reading the files ────────────────────────────────────────────────────────────────────────────

/** One batch: its name (the folder's) and the finding files that loaded. A frame batch holds `findings/` and nothing else. */
export interface FrameFolder {
  batch: string;
  findings: LoadedFinding[];
}

/** The batch as the catch-up's helpers read a folder: findings only, no Learn piece and no special issue. */
export const asCatchUpFolder = (folder: FrameFolder): CatchUpFolder => ({ findings: folder.findings, learn: [], issue: null });

/**
 * Reads one batch folder (SPEC §8.15 "The batch"): `findings/<first_published>-<nn>.json`, each the `first_published` of its name. The folder's own name is the batch (`lib/frame-batch.ts`).
 * Every stray is an issue at its path, and a file that does not parse or holds an invisible character is left out: `issue.json` and `learn/` (a catch-up's parts, never a frame's), any other
 * file or folder beside `findings/`, a sub-folder or a file of `findings/` that is no `<first_published>-<nn>.json`, and a file whose name's date differs from its `first_published`. A batch
 * with no finding file is an issue too. Throws `InputError` for a folder that cannot be read.
 */
export function readFrameFiles(dir: string): { folder: FrameFolder; issues: ValidationIssue[] } {
  const abs = path.resolve(dir);
  const top = entriesOf(abs);
  if (top === null) throw new InputError(`Cannot read the ledger-frame folder ${dir}.`);
  const batch = path.basename(abs);
  const folder: FrameFolder = { batch, findings: [] };
  const issues: ValidationIssue[] = [];
  if (!isFrameBatch(batch)) {
    issues.push(error("SCHEMA", "(batch)", `The folder name ${JSON.stringify(batch.slice(0, 40))} is no batch name: lower-case words and digits joined by single hyphens, at most 30 characters.`,
      "The folder's name is the whole variable part of the commit's subject (SPEC §8.15)."));
  }

  for (const e of top) {
    if (e.name === "findings") {
      if (!e.isDirectory()) issues.push(error("SCHEMA", e.name, "findings is not a folder.", "A frame batch holds findings/ and nothing else."));
    } else {
      issues.push(error("SCHEMA", e.name, `${e.name} is not part of a frame batch: it holds findings/ and nothing else (no issue.json, no learn/, no other file or folder).`,
        "Move it out of the batch folder."));
    }
  }
  const findingsDir = top.find((e) => e.name === "findings");
  if (findingsDir === undefined) issues.push(error("SCHEMA", "findings", "findings/ is missing: a batch is the Landmark files of its findings/ folder.", "Write the batch's files under findings/."));

  const files = findingsDir?.isDirectory() === true ? entriesOf(path.join(abs, "findings")) : null;
  if (files !== null && files.length === 0) issues.push(error("SCHEMA", "findings", "findings/ holds no file; a batch holds at least one finding.", "A batch with nothing in it is not pushed."));
  for (const e of files ?? []) {
    const name = `findings/${e.name}`;
    const match = CATCHUP_FILE_RE.exec(e.name);
    if (!e.isFile() || match === null) {
      issues.push(error("SCHEMA", name, `${name} is not a frame finding file: a regular file named <first_published>-<nn>.json, such as 2026-03-02-01.json (SPEC §8.15).`,
        "Rename the file, or move it out of the batch folder."));
      continue;
    }
    const read = readOne(path.join(abs, name), name, CatchUpFinding);
    if (!read.ok) {
      issues.push(...read.issues.map((x) => ({ ...x, hint: inBatch(batch, x.hint) })));
    } else if (read.value.first_published !== match[1]) {
      issues.push(error("SCHEMA", `${name}: first_published`, `The file ${e.name} is named for ${match[1]} but its first_published is ${read.value.first_published}.`,
        "A frame file is named <first_published>-<nn>.json and keeps its name (SPEC §8.15)."));
    } else {
      folder.findings.push({ name, stem: e.name.slice(0, -".json".length), file: read.value });
    }
  }
  return { folder, issues };
}

// ── Structure ────────────────────────────────────────────────────────────────────────────────────

/** What the structure checks read besides the files: the run's date D (the push day) and the ids of `config/checkers.json`. */
export interface FrameStructureOptions {
  runDate: IsoDate;
  checkerIds: Iterable<string>;
}

/** The catch-up's own words about its folder, said of the batch's. */
function inBatch(batch: string, text: string): string;
function inBatch(batch: string, text: string | null): string | null;
function inBatch(batch: string, text: string | null): string | null {
  return text === null ? null : text
    .replaceAll("seed/catchup/findings/", `${isFrameBatch(batch) ? frameBatchFolder(batch) : `${FRAME_FOLDER}/<batch>`}/findings/`)
    .replaceAll("A catch-up file is one JSON object", "A frame file is one JSON object")
    .replaceAll("an earlier catch-up file", "an earlier file of the batch")
    .replaceAll("no catch-up file defines it", "no file of the batch defines it")
    .replaceAll("a cu: ref to a catch-up file", "a cu: ref to a file of the batch")
    .replaceAll("a catch-up file as cu:<file stem>", "a file of the batch as cu:<file stem>");
}

/** An issue of a reused catch-up function, said of the batch. */
const saidOf = (batch: string) => (x: ValidationIssue): ValidationIssue => ({ ...x, message: inBatch(batch, x.message), hint: inBatch(batch, x.hint) });

/**
 * The checks that come after the files load and before any page is read (SPEC §8.15 "Checks"), all issues at the file's path unless said:
 * - the catch-up's own checks, by import (`structureIssues()` with the frame's marks): every `related` ref names a file of the batch or a stored finding and never the file itself, each
 *   file's `longlist_id` is a row of the decided file marked Keep, and each row is used by one file; a row marked Drop has no file;
 * - every file is filed a Landmark (the frame lists Landmarks, and Pace C counts only those);
 * - `ledger_frame` is set and in the closed list (`frameLists()`: a `checker:<id>` names an id of `config/checkers.json`); it is read for provenance and for the report and is never stored;
 * - `first_published` is dated in 2026 and not after D (CATCHUP_SPAN, in the frame's own words: a result first public in 2025 is refused whatever a later entry says, since it
 *   belongs to a closed row of Pace C, where the catch-up's span would let it in on a later entry), and no rung entry is dated after D (CATCHUP_SPAN, by
 *   `catchUpSpanIssues(file, D, { from, to: D })`, whose other issues, at `first_published`, are left to the frame's);
 * - the row agrees with the file: its list is the file's `ledger_frame`, its date the file's `first_published` and its AI role the file's `ai.role` (the table is the audit of the 2026 row);
 * - every row's list is in the closed list (at the row's path in the decided file).
 * The rows marked Keep that no file of the batch names are one notice (a warning), since each may belong to an earlier or a later batch. Pure: nothing is read.
 */
export function frameStructureIssues(folder: FrameFolder, decided: FrameDecided, stored: StoredFindings, o: FrameStructureOptions): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const checkerIds = [...o.checkerIds];
  const bad = (code: string, at: string, message: string, hint: string | null = null): void => void out.push(error(code, at, message, hint));

  // The frame's answer on non-AI Landmarks is Keep. `parseFrameDecided()` refuses any other, and verify stops on that; a caller that skipped the parse is told here too.
  if (decided.nonAi !== "keep") {
    bad("SCHEMA", FRAME_DECIDED_FILE, `The decided file's answer on non-AI Landmarks is ${decided.nonAi ?? "missing"}, and the frame needs Keep.`,
      "Read the decided file with parseFrameDecided(), which refuses a batch without the line \"Non-AI Landmarks answer: Keep\".");
  }

  const marks = new Map<string, Mark>([...decided.rows].map(([id, row]) => [id, row.mark]));
  for (const x of structureIssues(asCatchUpFolder(folder), { nonAi: "keep", answered: true, marks }, stored)) {
    // The frame's own check of the entry follows; the catch-up's reads it as a catch-up file's.
    if (x.path.endsWith(": ledger_frame")) continue;
    out.push({ ...x, message: inBatch(folder.batch, x.message), hint: inBatch(folder.batch, x.hint) });
  }

  const used = new Set<string>();
  for (const f of folder.findings) {
    const at = (key: string): string => `${f.name}: ${key}`;
    const file = f.file;
    used.add(file.longlist_id);

    if (file.significance !== "landmark") {
      bad("SCHEMA", at("significance"), `${f.name} is filed ${file.significance}; a frame file is a Landmark, since the frame lists Landmarks and Pace C counts only those.`,
        "A result that is not a Landmark is the morning's own work, or the catch-up's.");
    }
    if (file.ledger_frame === null) {
      bad("SCHEMA", at("ledger_frame"), `${f.name} names no frame list; a frame file's ledger_frame is the list that honours it (${frameLists(checkerIds).join(", ")}).`);
    } else {
      const problem = frameListProblem(file.ledger_frame, checkerIds);
      if (problem !== null) bad("SCHEMA", at("ledger_frame"), `${f.name}: ${problem}.`, "The list is read for provenance and is not stored.");
    }

    // The span: a result first public in 2026 and on or before D, and no entry dated after D. The first record is the frame's own check, since the catch-up's span lets an older
    // result in on a later entry, and its words are the catch-up's; the entries' check is the catch-up's, whose message names neither.
    const first = file.first_published;
    if (first < FRAME_FROM || first > FRAME_TO) {
      bad("CATCHUP_SPAN", at("first_published"), `first_published ${first} is not in 2026: the frame covers results first public from ${FRAME_FROM} to ${FRAME_TO}, and the rows of Pace C for other years are closed.`,
        "A result first public before 2026 is left out of the frame, and the decided file drops it as first_record_before_2026.");
    } else if (first > o.runDate) {
      bad("CATCHUP_SPAN", at("first_published"), `first_published ${first} is after the run's date ${o.runDate}: a result is in the frame once its first public record is dated, and not before.`,
        "Leave this result to a later batch, run on or after its first public day.");
    }
    for (const x of catchUpSpanIssues(file, o.runDate, { from: FRAME_FROM, to: o.runDate })) {
      if (x.path !== "first_published") out.push({ ...x, path: at(x.path) });
    }

    // The row agrees with the file.
    const row = decided.rows.get(file.longlist_id);
    if (row !== undefined && row.mark === "keep") {
      const role: FrameRole = hasAiRole(file) ? "ai" : "none";
      if (row.role !== role) {
        bad("SCHEMA", at("ai.role"), `${f.name} has ${role === "ai" ? `ai.role ${file.ai.role}` : "ai.role none"}, but decided.md records the AI role "${row.role}" for ${row.id}.`,
          "The table is the audit of the 2026 row: its AI role is the file's.");
      }
      if (file.ledger_frame !== null && row.list !== file.ledger_frame) {
        bad("SCHEMA", at("ledger_frame"), `${f.name} has ledger_frame ${JSON.stringify(file.ledger_frame)}, but decided.md records the list ${JSON.stringify(row.list)} for ${row.id}.`);
      }
      if (row.date !== file.first_published) {
        bad("SCHEMA", at("first_published"), `${f.name} has first_published ${file.first_published}, but decided.md records the date ${row.date} for ${row.id}.`);
      }
    }
  }

  const unused: string[] = [];
  for (const row of decided.rows.values()) {
    const at = `${FRAME_DECIDED_FILE}: ${row.id}`;
    const problem = frameListProblem(row.list, checkerIds);
    if (problem !== null) bad("SCHEMA", `${at}: list`, `${row.id}'s list: ${problem}.`);
    if (row.mark === "keep" && !used.has(row.id)) unused.push(row.id);
  }
  // One notice for all of them, at the decided file: the file holds every batch's rows, and nothing marks a row as used by a pushed batch (a stored frame finding keeps no row id), so each
  // later batch meets the earlier batches' Keep rows again. One line each would bury the notices that matter (the drop rates, a Landmark C does not count yet).
  if (unused.length > 0) {
    const shown = unused.slice(0, UNUSED_ROWS_SHOWN).join(", ") + (unused.length > UNUSED_ROWS_SHOWN ? `, and ${unused.length - UNUSED_ROWS_SHOWN} more` : "");
    const batch = JSON.stringify(folder.batch);
    out.push(warning("SCHEMA", FRAME_DECIDED_FILE, unused.length === 1
      ? `${shown} is marked Keep, but no file of the batch ${batch} names it; it may belong to an earlier or a later batch.`
      : `${unused.length} rows are marked Keep (${shown}), but no file of the batch ${batch} names them; they may belong to an earlier or a later batch.`,
    "The Batches table of docs/LEDGER-FRAME.md says which rows a pushed batch used; a Keep row that no batch used is a file still to be written."));
  }
  return out;
}

// ── The stored finding ───────────────────────────────────────────────────────────────────────────

/**
 * One frame file as the stored finding the push writes (SPEC §8.15 "The stored finding"), `id` and the resolved `related` given. It is the form of the 57 Ledger seeds, with the keys
 * R1 added: `history` true, `catch_up` false, `ledger_frame` null (the file's frame name is provenance and is never stored: `Finding` allows one only on a catch-up Landmark),
 * `first_brief` null, `briefs`, `since_then` and `applications` empty, every rung entry `by: "seed"` and `recorded` the push date (its route and its checks kept), every source
 * `seen_as: "seed"` and `added` the push date, `updated` the push date, and `zh` null throughout (English only until P6). A throw is a `ZodError` of the stored schema (`Finding`).
 */
export function ledgerFrameFindingOf(item: LoadedFinding, id: string, related: readonly string[], stamp: Pick<Stamp, "date">, config: Pick<LoadedConfig, "labs">): Finding {
  const f = item.file;
  const l10n = (en: string): { en: string; zh: null } => ({ en, zh: null });
  const record = {
    schema_version: 1 as const,
    id,
    field: f.field,
    subfield: f.subfield,
    kind: f.kind,
    title: l10n(f.title),
    depth: "item" as const,
    explainer: {
      found: l10n(f.explainer.found), matters: l10n(f.explainer.matters), ai_helped: f.explainer.ai_helped === null ? null : l10n(f.explainer.ai_helped),
      how_sure: l10n(f.explainer.how_sure), background: l10n(f.explainer.background), could_lead: l10n(f.explainer.could_lead),
    },
    go_deeper: f.go_deeper,
    ai: f.ai,
    significance: f.significance,
    big_if_holds: f.big_if_holds === null ? null : l10n(f.big_if_holds),
    rung: f.rung_history.at(-1)!.rung,
    rung_history: f.rung_history.map((r) => ({
      rung: r.rung, date: r.date, recorded: stamp.date, source_id: r.source_id, route: r.route, checks: r.checks, by: "seed" as const,
      note: r.note === null ? null : l10n(r.note),
    })),
    since_then: [],
    sources: f.sources.map((s) => ({ ...s, seen_as: "seed" as const, added: stamp.date })),
    reactions: f.reactions,
    artefacts: f.artefacts,
    figure: f.figure === null ? null : { ...f.figure, alt: l10n(f.figure.alt) },
    who: f.who,
    terms: f.terms.flatMap((t) => (t.new ? (newTermId(t.term) ?? []) : [t.id])),
    related: [...related],
    first_published: f.first_published,
    first_brief: null,
    briefs: [] as string[],
    history: true,
    catch_up: false,
    ledger_frame: null,
    applications: [] as [],
    updated: stamp.date,
  };
  return Finding.parse({ ...record, disclosure: findingDisclosure(record as unknown as Pick<Finding, "sources">, config) });
}

// ── The records ──────────────────────────────────────────────────────────────────────────────────

/** Everything `buildLedgerFrameRecords()` reads. */
export interface FrameBuildInput {
  folder: FrameFolder;
  config: Pick<LoadedConfig, "labs">;
  stored: Stored;
  /** The push day D (`stamp.date`) is every date the records carry; a dry run's is `dryRunStamp()`'s. */
  stamp: Pick<Stamp, "date">;
  /** The hash of each source page's snapshot, by `normalizeUrl()`; absent for a page nobody read (no `--verify`). */
  hashes: SnapshotHashes;
}

/** The records the push writes, and the `FramePlan` that `publishFrame()` takes (`batch`, and the text of each file under `content/`). */
export interface FrameRecords extends FramePlan {
  /** In the order the ids were given (file order). */
  findings: Finding[];
  /** The glossary terms the files add, by id. */
  terms: Term[];
  glossary: GlossaryFile;
  archive: ArchiveIndex;
  /** Finding file stem to id. */
  ids: ReadonlyMap<string, string>;
}

/**
 * The records of the batch (SPEC §8.15 "The push"), built from files that passed the checks: the stored findings (ids from `planIds()`: the field's code, the year of `first_published` and
 * a counter across all fields of that year, running on from the highest stored id), the new glossary terms (`planTerms()`: a term a stored finding or the morning already defined refuses
 * with TERM_DEFINED) and the archive index with URL rows only (each source's `first_cited` the push day, its finding among its `refs`, the hash from its snapshot; no issue row, no Learn row,
 * every other entry as it was). `files` holds `findings/<id>.json` for each finding, `glossary.json` only when a term is new and `archive-index.json`, in code-unit order. A schema failure of a record
 * is returned as SCHEMA issues at the file's path (`records` null), never thrown.
 */
export function buildLedgerFrameRecords(i: FrameBuildInput): { records: FrameRecords | null; issues: ValidationIssue[] } {
  const { folder, stamp } = i;
  const issues: ValidationIssue[] = [];
  if (!isFrameBatch(folder.batch)) return { records: null, issues: [error("SCHEMA", "(batch)", `${JSON.stringify(folder.batch.slice(0, 40))} is no batch name.`)] };
  if (folder.findings.length === 0) return { records: null, issues: [error("SCHEMA", "findings", "The batch holds no finding.")] };

  const catchUp = asCatchUpFolder(folder);
  const plan = planIds(catchUp, i.stored.findings.map((f) => f.id));
  const byStem = new Map(folder.findings.map((f) => [f.stem, f]));
  const built = new Map<string, Finding>();
  for (const stem of plan.order) {
    const item = byStem.get(stem)!;
    try {
      built.set(stem, ledgerFrameFindingOf(item, plan.ids.get(stem)!, item.file.related.map((r) => resolveRef(r, plan.ids)), stamp, i.config));
    } catch (e) {
      if (!(e instanceof ZodError)) throw e;
      for (const x of schemaIssues(e)) issues.push(inFile(item.name, { ...x, message: `${item.name} does not make a finding: ${x.message}` }));
    }
  }
  if (issues.length > 0) return { records: null, issues };

  const storedFinding = new Map(i.stored.findings.map((f) => [f.id, f]));
  const fieldOfId = (id: string): FieldId | null => ([...built.values()].find((f) => f.id === id) ?? storedFinding.get(id))?.field ?? null;
  const termPlan = planTerms(catchUp, plan, new Map(), i.stored.terms, stamp.date, fieldOfId);
  issues.push(...termPlan.issues.map(saidOf(folder.batch)));
  if (issues.length > 0) return { records: null, issues };

  const findings = plan.order.map((stem) => built.get(stem)!);
  const added = new Set(termPlan.terms.map((t) => t.id));
  const merged = [...i.stored.terms.filter((t) => !added.has(t.id)), ...termPlan.terms].sort((a, b) => byCodeUnit(a.id, b.id));
  const glossary = GlossaryFile.parse({ schema_version: 1, terms: merged });
  const prev = i.stored.archive;
  const archive = ArchiveIndex.parse({
    schema_version: 1, editions: prev.editions, issues: prev.issues, learn: prev.learn,
    urls: archiveUrls(prev, { date: stamp.date, records: findings.map((f) => ({ ref: f.id, urls: f.sources.map((s) => s.url) })), hashes: i.hashes }),
  });

  const files = new Map<string, string>();
  for (const f of findings) files.set(`findings/${f.id}.json`, jsonText(f, Finding));
  if (termPlan.terms.length > 0) files.set("glossary.json", glossaryText(merged));
  files.set("archive-index.json", jsonText(archive, ArchiveIndex));
  const sorted = new Map([...files.entries()].sort(([a], [b]) => byCodeUnit(a, b)));
  return { records: { batch: folder.batch, findings, terms: termPlan.terms, glossary, archive, ids: plan.ids, files: sorted }, issues };
}

// ── --verify ─────────────────────────────────────────────────────────────────────────────────────

/** What `verifyLedgerFrame()` is given: the catch-up's options (`inDir` is the batch folder, `decidedFile` overrides `FRAME_DECIDED_FILE`, `stamp.date` is D). */
export type FrameVerifyOptions = VerifyOptions;

export interface FrameVerifyResult {
  /** True when no issue is an error. */
  ok: boolean;
  issues: ValidationIssue[];
  folder: FrameFolder;
  /** The decided file as read; null when it could not be read. */
  decided: FrameDecided | null;
  /** The records the push would write; null when anything is an error. */
  records: FrameRecords | null;
  /** The snapshots read or taken, by `normalizeUrl()`. */
  snapshots: ReadonlyMap<string, Snapshot>;
  /** The content folder the stored records were read from (absolute). */
  contentDir: string;
  /** The config the run loaded. */
  config: LoadedConfig;
  /** The stored records the run read: what the report compares the new ones with. */
  stored: Stored | null;
}

/** `noSnapshotIssue()` of the catch-up, with its hint said of the batch. */
function frameNoSnapshot(batch: string, name: string, at: string, s: { readonly id: string; readonly url: string }): ValidationIssue {
  const x = noSnapshotIssue(name, at, s);
  return { ...x, hint: x.hint === null ? null : x.hint.replace("stays out of seed/catchup/", `stays out of ${isFrameBatch(batch) ? frameBatchFolder(batch) : FRAME_FOLDER}/`) };
}

/**
 * `--verify` (SPEC §8.15 "Checks"), in the spec's order: the shape of every file and the decided file, the structure checks (`frameStructureIssues()`), the pages (a snapshot in
 * `cache/snapshots/`, else taken now; none without `verify`, which says so in a warning), the finding rules in draft mode on each file as the one finding of a draft
 * (`judgeCatchUpFinding()`, unchanged: DUPLICATE against every stored finding of any age and every earlier file of the batch, LANDMARK_BASIS, RUNG_EVIDENCE, NON_AI_LANDMARK_ONLY
 * and the rest), and the records the push would write. Reads only; the records of a clean run come back for the dry run and the push to write. Throws `InputError`
 * for a batch folder that cannot be read.
 */
export async function verifyLedgerFrame(o: FrameVerifyOptions): Promise<FrameVerifyResult> {
  const config = loadConfig(path.join(o.root, "config"));
  const log = o.log ?? (() => {});
  const inDir = path.resolve(o.root, o.inDir);
  const contentDir = path.resolve(o.root, o.contentDir ?? config.run.paths.content_dir);
  const stamp = o.stamp;
  const issues: ValidationIssue[] = [];
  const empty: FrameFolder = { batch: path.basename(inDir), findings: [] };
  const stop = (folder: FrameFolder, decided: FrameDecided | null, stored: Stored | null, snapshots: ReadonlyMap<string, Snapshot> = new Map()): FrameVerifyResult =>
    ({ ok: errorsOf(issues).length === 0, issues, folder, decided, records: null, snapshots, contentDir, config, stored });

  // (a) Shape and invisible characters, and the decided file.
  const read = readFrameFiles(inDir);
  issues.push(...read.issues);
  const decided = readFrameDecided(o.root, o.decidedFile);
  issues.push(...decided.issues);
  // A file that did not load is missing from the order that gives ids, so every check that reads another file would be wrong: its own issue is the one to fix first.
  if (errorsOf(read.issues).length > 0 || decided.decided === null || errorsOf(decided.issues).length > 0) return stop(errorsOf(read.issues).length > 0 ? empty : read.folder, decided.decided, null);
  const folder = read.folder;

  if (!isValidDate(stamp.date)) {
    issues.push(error("SCHEMA", "(date)", `${stamp.date} is not a date; --date is a calendar date.`));
    return stop(folder, decided.decided, null);
  }
  const stored = readStored(contentDir);

  // (b) Refs, the closed list, the span and what the decided file says.
  issues.push(...frameStructureIssues(folder, decided.decided, stored, { runDate: stamp.date, checkerIds: config.checkers.checkers.map((c) => c.id) }));
  if (errorsOf(issues).length > 0) return stop(folder, decided.decided, stored);

  const catchUp = asCatchUpFolder(folder);
  const plan = planIds(catchUp, stored.findings.map((f) => f.id));

  // (c, first half) The pages: a snapshot in cache/snapshots/ is read, the rest are taken in rounds until each has been started.
  const snapshots = new Map<string, Snapshot>();
  const resolved: Record<string, string> = {};
  if (o.verify) {
    const missing: string[] = [];
    for (const url of pagesOf(catchUp)) {
      const snap = readSnapshot(o.root, url);
      if (snap !== null) snapshots.set(normalizeUrl(url), snap);
      else missing.push(url);
    }
    if (missing.length > 0) {
      const clock = o.now ?? Date.now;
      const deadline = realDeadline(clock, clock() + (o.limitMs ?? VERIFY_LIMIT_MS));
      const taken = await snapshotUrls({ root: o.root, urls: missing, deadline, roundMs: SNAPSHOT_LIMITS.roundMs, config, fetch: o.fetch, now: o.now, log });
      for (const s of taken.taken) snapshots.set(normalizeUrl(s.url), s);
      Object.assign(resolved, taken.resolved);
    }
  } else {
    issues.push(warning("INPUT_MISSING", "(verify)",
      "Without --verify no page is read, so SEED_SOURCES and the checks that read a page (QUOTE_VERBATIM, NUMBER_SOURCED, ARTEFACT_FORMAT's artefact test, PRIMARY_ONLY's type check) were skipped.",
      "Run it with --verify on Kobol before the batch is written to content/."));
  }
  const snapshotOf = (url: string): Snapshot | undefined => snapshots.get(normalizeUrl(url));

  // The findings as the push would build them, so each file is judged against the files before it (and every stored finding).
  const byStem = new Map(folder.findings.map((f) => [f.stem, f]));
  const built: Finding[] = [];
  const termsBefore: Term[] = [...stored.terms];
  const termPlan = planTerms(catchUp, plan, new Map(), stored.terms, stamp.date, (id) => {
    const stem = stemOfId(plan, id);
    return stem !== null ? (byStem.get(stem)?.file.field ?? null) : ([...built, ...stored.findings].find((f) => f.id === id)?.field ?? null);
  });
  issues.push(...termPlan.issues.map(saidOf(folder.batch)));

  // A term that planTerms() has told is told once: the draft rules' own test of a term another file already defined reads the frame date, which moves with the weekday.
  const told = new Set(termPlan.issues.map((x) => x.path));

  // (c, d) The finding rules in draft mode, in the order the ids were given, each file seeing the terms and findings before it.
  for (const stem of plan.order) {
    const item = byStem.get(stem)!;
    const related = item.file.related.map((r) => resolveRef(r, plan.ids));
    let evidence: Judging["evidence"] = null;
    if (o.verify) {
      const unread = item.file.sources.flatMap((s, k) => (snapshotOf(s.url) === undefined ? [{ s, k }] : []));
      for (const { s, k } of unread) issues.push(frameNoSnapshot(folder.batch, item.name, `${item.name}: sources[${k}].url`, s));
      if (unread.length === 0) evidence = buildEvidence({ snapshots: item.file.sources.flatMap((s) => snapshotOf(s.url) ?? []), resolved });
      else issues.push(warning("INPUT_MISSING", item.name, `${item.name}: the page-text checks were skipped, since ${unread.length === 1 ? "a source has" : "some sources have"} no snapshot.`));
    }
    issues.push(...judgeCatchUpFinding(item, {
      config, date: stamp.date, evidence, related,
      stored: { findings: [...stored.findings, ...built], corrections: stored.corrections, terms: termsBefore },
    }).filter((x) => !(x.code === "TERM_DEFINED" && told.has(x.path))).map(saidOf(folder.batch)));
    try {
      built.push(ledgerFrameFindingOf(item, plan.ids.get(stem)!, related, stamp, config));
    } catch (e) {
      if (!(e instanceof ZodError)) throw e;
      for (const x of schemaIssues(e)) issues.push(inFile(item.name, { ...x, message: `${item.name} does not make a finding: ${x.message}` }));
    }
    for (const t of termPlan.terms.filter((x) => x.first_finding === plan.ids.get(stem))) termsBefore.push(t);
  }
  if (errorsOf(issues).length > 0) return stop(folder, decided.decided, stored, snapshots);

  // (e) The records, with the ids the push would give.
  const hashes = snapshotHashes([...snapshots.values()]);
  const made = buildLedgerFrameRecords({ folder, config, stored, stamp, hashes });
  issues.push(...made.issues);
  if (made.records === null || errorsOf(issues).length > 0) return stop(folder, decided.decided, stored, snapshots);
  return { ok: true, issues, folder, decided: decided.decided, records: made.records, snapshots, contentDir, config, stored };
}

// ── The report ───────────────────────────────────────────────────────────────────────────────────

/** One file of the batch in the report: what it is, and whether Pace C counts it from the next morning's metrics file. */
export interface FrameFileReport {
  name: string;
  stem: string;
  /** The finding id the push would give. */
  id: string;
  /** The decided file's row. */
  row: string;
  /** The frame name the file's `ledger_frame` gives (provenance: it is not stored). */
  list: string;
  role: FrameRole;
  first_published: string;
  /** True when `landmarkCounts()` counts it in the metrics file of the day after the push. */
  counted: boolean;
  /** Why not, when it is not counted. */
  reason: string | null;
}

/** What the dry run shows before the push (SPEC §8.15 "The report"). */
export interface FrameReport {
  batch: string;
  /** D: the push day. */
  date: IsoDate;
  /** D + 1: the date of the first metrics file that reads the new entries, since an entry recorded on D is read from D + 1 on (`landmarkCounts()` reads entries recorded on or before the day before). */
  asOf: IsoDate;
  /** C's row of 2026 at `asOf`, over the stored findings and over the stored and the new; null when C has no such row. */
  row: { before: LandmarkYear | null; after: LandmarkYear | null };
  /**
   * Check speed over the same window (the overall cell), the ids of the new findings that became cases and each one's days; null when `config/run.json` has no `rules_v05_from` (a replayed config).
   * The change is zero when every new file's first counted entry predates `rules_v05_from`, and not otherwise: a file first public in March whose first counted entry is dated on or after
   * `rules_v05_from` (a journal version, say) is a case with its days from the first public record. `days` is the case's own length, which the overall cell hides while it is too few for a median.
   */
  speed: { window: CheckSpeed["window"]; before: SpeedCell; after: SpeedCell; added: string[]; days: Record<string, number> } | null;
  files: FrameFileReport[];
  /** The decided file's counts by mark, reason and AI role. */
  decided: FrameCounts;
  /**
   * A warning for each file Pace C does not count yet (stored and shown in the Ledger, never refused), and for each file that adds to the ledger counter `ancient_texts_ai`, which no date
   * gates (SPEC §8.15 "Effects").
   */
  notices: ValidationIssue[];
}

/** The year of the frame's row of C. */
const FRAME_YEAR = Number(FRAME_FROM.slice(0, 4));

const rowOf = (landmarks: { by_year: readonly LandmarkYear[] }): LandmarkYear | null => landmarks.by_year.find((r) => r.year === FRAME_YEAR) ?? null;

/**
 * Why Pace C does not count a stored Landmark on `asOf` (D), or null when none of its tests names a reason: setback, a rung C does not count, no entry with a route of the pre-v0.5 bar, or a
 * basis that rests on a post with fewer than two outside affiliations behind the reactions that cite none (`meetsOldLandmarkBar()`, `isCounted()`).
 */
function notCountedReason(f: Finding, checkers: readonly Checker[], asOf: IsoDate): string | null {
  if (f.kind === "setback") return "it is filed as a setback, which C does not count";
  if (!isCounted(f)) return `its rung is ${f.rung}, and C counts Checked, Confirmed and Applied only`;
  const counted = f.rung_history.filter((e) => e.recorded <= asOf && isCountedRung(e.rung));
  if (counted.length === 0) return `no entry at Checked or above is recorded on or before ${asOf}`;
  if (!counted.some((e) => hasOldRoute(e, f, checkers))) {
    return "no entry at Checked or above has a route that the pre-v0.5 bar of C accepts (peer review, machine proof, a record, an independent paper, a trial, a curator's record on one of the earlier checkers, or Applied), or the entry cites a post";
  }
  const high = counted.some((e) => (e.rung === "confirmed" || e.rung === "applied") && hasOldRoute(e, f, checkers));
  const isPost = (r: { readonly source_id: string }): boolean => f.sources.find((s) => s.id === r.source_id)?.kind === "post";
  if (!high && f.reactions.some(isPost) && independentAffiliations(f.who.map((w) => w.name), f.reactions.filter((r) => !isPost(r))) < 2) {
    return "its basis rests on a post, and fewer than 2 outside affiliations stand behind its reactions that cite no post";
  }
  return null;
}

/** What `frameReport()` reads. */
export interface FrameReportInput {
  folder: FrameFolder;
  records: Pick<FrameRecords, "batch" | "findings" | "ids">;
  decided: FrameDecided;
  stored: Pick<Stored, "findings" | "corrections">;
  config: Pick<LoadedConfig, "checkers" | "run" | "counters">;
  /** D: the push day. */
  date: IsoDate;
}

/** The id of the one ledger counter that reads stored findings (SPEC §5.7). */
const LEDGER_COUNTER = "ancient_texts_ai";

/**
 * The report of a batch (SPEC §8.15 "The report"): Pace C's 2026 row before and after, as the next morning's metrics file reads it (`landmarkCounts()` at D + 1, over the stored findings and
 * over the stored and the new); the change in check speed's overall cell over the same window; each file with its id, its frame list, its AI role and whether C counts it, with the reason
 * when not; and the decided file's counts. A Landmark that C does not count yet is a notice (a warning), never a refusal: it is stored and shown in the Ledger, and the rung watch may move it later.
 * Pure: nothing is read or written.
 */
export function frameReport(i: FrameReportInput): FrameReport {
  const asOf = addDays(i.date, 1);
  const checkers = i.config.checkers.checkers;
  const corrections = i.stored.corrections;
  const all = [...i.stored.findings, ...i.records.findings];
  const before = landmarkCounts(i.stored.findings, corrections, checkers, asOf);
  const after = landmarkCounts(all, corrections, checkers, asOf);

  const idOf = (stem: string): string => i.records.ids.get(stem)!;
  const files: FrameFileReport[] = i.folder.findings.map((item) => {
    const finding = i.records.findings.find((f) => f.id === idOf(item.stem))!;
    const counted = after.ids.includes(finding.id);
    return {
      name: item.name, stem: item.stem, id: finding.id, row: item.file.longlist_id, list: item.file.ledger_frame ?? "", role: hasAiRole(item.file) ? "ai" : "none",
      first_published: item.file.first_published, counted,
      reason: counted ? null : (notCountedReason(finding, checkers, addDays(asOf, -1)) ?? "C does not count it, and none of the tests of its bar names a reason"),
    };
  });
  const notices = files.filter((f) => !f.counted).map((f) => warning("SCHEMA", f.name,
    `${f.name} (${f.id}) is stored and shown in the Ledger, but Pace C does not count it yet: ${f.reason}.`,
    "The rung watch may move it later; the push is not refused for it."));

  // The ledger counter reads every stored finding in the humanities' ancient-texts with an AI role at a counted rung, with no test of when it was filed or recorded (`ancientTextsAi()`), so
  // a frame finding there moves it at the next Saturday's reading, and a `metrics --recompute` of an earlier Saturday's file, which reads the findings as they are now, differs in it.
  const counter = i.config.counters.counters.find((c) => c.id === LEDGER_COUNTER);
  if (counter !== undefined) {
    const was = ancientTextsAi(counter, i.stored.findings, corrections, asOf).value;
    const now = ancientTextsAi(counter, all, corrections, asOf).value;
    for (const f of files) {
      const finding = i.records.findings.find((x) => x.id === f.id)!;
      if (ancientTextsAi(counter, [finding], corrections, asOf).value === 0) continue;
      notices.push(warning("SCHEMA", f.name,
        `${f.name} (${f.id}) is a result of the humanities in ancient-texts with an AI role at a counted rung, so the ledger counter ${LEDGER_COUNTER} counts it (${was} before the batch, ${now} after, as read for ${asOf}). `
        + "No date gates that counter: it moves at the next Saturday's reading, and a metrics --recompute of an earlier Saturday's file, which reads the findings as they are now, would differ in it.",
        "The push is not refused for it; the counter is a figure of the Trends page and the issues."));
    }
  }

  let speed: FrameReport["speed"] = null;
  const from = rulesV05From(i.config);
  if (from !== null) {
    const settings: CheckSpeedSettings = { check_speed_weeks: i.config.run.pace.check_speed_weeks, check_speed_min_cases: i.config.run.pace.check_speed_min_cases, rules_v05_from: from };
    const was = checkSpeed(i.stored.findings, corrections, checkers, asOf, settings);
    const now = checkSpeed(all, corrections, checkers, asOf, settings);
    const added = now.case_ids.filter((id) => !was.case_ids.includes(id));
    // A case's own length: check speed over that finding alone, with one case enough for a median, so the cell's too_few does not hide it and no test of the case is written twice.
    const days: Record<string, number> = {};
    for (const id of added) {
      const alone = checkSpeed(all.filter((f) => f.id === id), corrections, checkers, asOf, { ...settings, check_speed_min_cases: 1 });
      days[id] = alone.check_speed.overall.median_days ?? 0;
    }
    speed = { window: now.check_speed.window, before: was.check_speed.overall, after: now.check_speed.overall, added, days };
  }
  return { batch: i.records.batch, date: i.date, asOf, row: { before: rowOf(before.landmarks), after: rowOf(after.landmarks) }, speed, files, decided: i.decided.counts, notices };
}
