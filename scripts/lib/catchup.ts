// The 2026 catch-up's records and the checks that come before them (SPEC §12.7): what `scripts/catchup.ts` reads, checks and, for the
// dry run, writes, and what the push package (`--push`, `publishCatchUp()`) imports unchanged, so that what the dry run showed is what
// the push commits. New for this project; Cyber has no catch-up. It follows `scripts/ledger-seed.ts` (SPEC §8.13), which is the model
// for reading a folder of files, judging each as a one-finding draft and writing byte-stable records.
//
//   readCatchUpFiles(dir)       the files of `seed/catchup/` as `CatchUpFinding`, `CatchUpLearn` and `CatchUpIssue` (shape, invisible characters)
//   parseDecided(text)          `docs/reports/catchup/decided.md`: JL's answer on non-AI Landmarks and the marks of the longlist rows
//   structureIssues(...)        every ref names a file, who is a development, `ai.role` none and `ledger_frame` against decided.md, `longlist_id`
//   spanIssues(file, runDate)   CATCHUP_SPAN, a pure function over one file
//   planIds(...)                the finding ids the push would give: the issue's developments order, the year of `first_published`
//   catchUpFindingOf(...)       one file as the stored `Finding` (SPEC §12.7 "Ids and dates publish writes")
//   buildCatchUpRecords(...)    the findings, the special issue, the Learn pieces, the new terms and the archive index, and their file texts
//   judgeCatchUpFinding(...)    the finding rules in draft mode on one file, DUPLICATE against every stored finding of any age
//   learnSourceIssues(...)      a Learn piece's own sources: SOURCE_IDS, SOURCE_URL, BLOCKED_HOST, PRIMARY_ONLY and, with `--verify`, SEED_SOURCES
//   learnTermIssues(...)        a Learn piece's terms: TERM_DEFINED (each listed term used, each jargon word listed, a definition free of undefined jargon)
//   issueFigureIssues(...)      no figure in the special issue's `week` and `trend.text`
//   verifyCatchUp(...)          the whole of `--verify`, in the spec's order, returning the records when nothing is wrong
//
// The builder is pure and deterministic: every date and stamp it writes comes from its inputs (`Stamp`), so a dry run is byte-identical
// on a rerun and the push passes the real time.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ZodError } from "zod";
import { loadConfig, type LoadedConfig } from "../../lib/config";
import { dataCutoffFor, isValidDate, lastSunday } from "../../lib/dates";
import { byCodeUnit, compareFindingIds, termIdOf } from "../../lib/ids";
import { hasAiRole, isBigClaimWaiting } from "../../lib/items";
import { jsonText } from "../../lib/json";
import { changeEntry } from "../../lib/rungs";
import { findingDisclosure, issueComputed, issueRow, learnRow, sortIssueRows, sortLearnRows } from "../../lib/apply";
import { buildPublishedInput, runRules } from "../../lib/rules/run";
import { subfieldIssue } from "../../lib/rules/history";
import { shown } from "../../lib/rules/shared";
import { sourceUrlProblem } from "../../lib/rules/sources";
import { jargonUsed, sameTerm, usesTerm } from "../../lib/rules/words";
import { articleTypeFits, primaryProblem } from "../../lib/primary";
import {
  issueOrderProblems, issueSectionsProblems, learnBasisProblems, learnFirstFacts, type Problem,
} from "../../lib/rules/issues";
import { RULES } from "../../lib/rules";
import { error, list, warning, type ValidationIssue } from "../../lib/rules/types";
import { readArchiveIndex, readCorrections, readFindings, readGlossary } from "../../lib/run-inputs";
import {
  CATCHUP_COVERS, CATCHUP_ISSUE_ID, SPECIAL_DEVELOPMENTS_MAX, ISSUE_WAITING_MAX, Issue,
} from "../../lib/schema/issue";
import {
  CATCHUP_FILE_RE, CatchUpFinding, CatchUpIssue, CatchUpLearn, parseCatchUpRef,
} from "../../lib/schema/catchup";
import { Finding } from "../../lib/schema/finding";
import { GlossaryFile, Term } from "../../lib/schema/glossary";
import { LearnPiece } from "../../lib/schema/learn";
import { ARCHIVE_REFS_MAX, ArchiveIndex, type Correction } from "../../lib/schema/misc";
import { MetricsFile } from "../../lib/schema/metrics";
import type { Rule } from "../../lib/rules/types";
import { readIssues, readLearnPieces } from "../../lib/stored-records";
import { mentionsAnthropicText, countWords, numbersIn } from "../../lib/text";
import { blockedEntry, normalizeUrl } from "../../lib/urls";
import { doorIssues, invisibleIssues, schemaIssues, validateDraft } from "../../lib/validate";
import { FIELDS, FIELD_CODE_OF, statusNote, type FieldId } from "../../lib/vocab";
import { ENGLISH_CODES, InputError, contextFor, frameDate, newTermId, rulesFor } from "../ledger-seed";
import { buildEvidence } from "./evidence";
import { SNAPSHOT_LIMITS, readSnapshot, snapshotHashes, snapshotUrls, type Snapshot, type SnapshotHashes } from "./snapshot";
import { MIN, realDeadline, type Clock } from "./clock";
import type { fetchFeed } from "../../lib/feeds/http";

// ── Constants ────────────────────────────────────────────────────────────────────────────────────

/** Where the saved decisions are, relative to the repository root (SPEC §12.7 "Saved decision"). */
export const DECIDED_FILE = "docs/reports/catchup/decided.md";

/** The codes that judge a catch-up file as a new finding in draft mode (SPEC §12.7): the seeder's list, plus R1's BIG_IF_HOLDS and DUPLICATE (against every stored finding of any age). */
export const CATCHUP_CODES: ReadonlySet<string> = new Set([...ENGLISH_CODES, "BIG_IF_HOLDS", "DUPLICATE"]);

/** The codes of the in-memory pass over the special issue and the Learn pieces: their word budgets and the safety lists (published-mode rules over the new records). */
const NEW_RECORD_CODES: ReadonlySet<string> = new Set([
  "WORDS", "SENTENCE_LENGTH", "HYPE_WORDS", "NO_EM_DASH", "READING_LEVEL", "DUAL_USE", "SECRET_LIKE", "CANARY", "BLOCKED_HOST",
]);

/** The time of day a dry run stamps its records with, so a rerun on the same files is byte-identical (the push stamps the real time). */
export const DRY_RUN_TIME = "06:00:00";

/** A longlist row as `decided.md` marks it. */
export type Mark = "keep" | "drop" | "unmarked";

// ── The saved decisions ──────────────────────────────────────────────────────────────────────────

/** What `docs/reports/catchup/decided.md` records: JL's answer on non-AI Landmarks and the mark of each longlist row. */
export interface Decided {
  /** `Non-AI Landmarks answer: Keep|Drop`. An unanswered question is Drop (SPEC §12.7). */
  nonAi: "keep" | "drop";
  /** False when the line is missing, so the answer is the default. */
  answered: boolean;
  /** Each `| L-nnn | ... | <mark> |` row of the table: a last cell that is `**Keep**` (or `Keep`) is kept, one that starts `Drop` is dropped, any other (empty, `Keep?`, a note) is unmarked. */
  marks: ReadonlyMap<string, Mark>;
}

/** Reads the text of `decided.md`; the issues are an answer that is neither Keep nor Drop. */
export function parseDecided(text: string): { decided: Decided; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  let nonAi: "keep" | "drop" = "drop";
  let answered = false;
  const answer = /^Non-AI Landmarks answer:[ \t]*(.*?)[ \t]*$/m.exec(text);
  if (answer !== null) {
    const value = answer[1]!.toLowerCase();
    if (value === "keep" || value === "drop") {
      nonAi = value;
      answered = true;
    } else {
      issues.push(error("SCHEMA", DECIDED_FILE, `The line "Non-AI Landmarks answer:" ends with "${answer[1]!.slice(0, 40)}"; it is Keep or Drop.`,
        "JL's answer is recorded as Keep or Drop (SPEC §12.7 The shortlist JL reviews); an unanswered question is Drop."));
    }
  }
  const marks = new Map<string, Mark>();
  for (const line of text.split(/\r?\n/)) {
    if (!/^\|\s*L-\d{3}\s*\|/.test(line)) continue;
    const cells = line.split("|").slice(1, line.trimEnd().endsWith("|") ? -1 : undefined).map((c) => c.trim());
    const id = cells[0]!;
    const cell = cells.at(-1) ?? "";
    marks.set(id, /^(?:\*\*)?keep(?:\*\*)?\.?$/i.test(cell) ? "keep" : /^(?:\*\*)?drop\b/i.test(cell) ? "drop" : "unmarked");
  }
  return { decided: { nonAi, answered, marks }, issues };
}

/** `decided.md` under `root` (or `file`); a missing or unreadable file is one issue, since nothing can be checked against JL's decisions without it. */
export function readDecided(root: string, file: string = DECIDED_FILE): { decided: Decided | null; issues: ValidationIssue[] } {
  let text: string;
  try {
    text = fs.readFileSync(path.resolve(root, file), "utf8");
  } catch {
    return { decided: null, issues: [error("SCHEMA", file, `${file} cannot be read; it records JL's answer on non-AI Landmarks and the marks of the longlist (SPEC §12.7 Saved decision).`,
      "Restore the file from the catchup-2026 PR.")] };
  }
  const parsed = parseDecided(text);
  return { decided: parsed.decided, issues: parsed.issues };
}

// ── Reading the files ────────────────────────────────────────────────────────────────────────────

/** One finding file that loaded: its path in the folder (`findings/2026-03-02-01.json`), its stem (the name without `.json`) and its record. */
export interface LoadedFinding {
  name: string;
  stem: string;
  file: CatchUpFinding;
}

/** One Learn file that loaded: its path (`learn/what-is-a-preprint.json`), its slug and its record. */
export interface LoadedLearn {
  name: string;
  slug: string;
  piece: CatchUpLearn;
}

/** The whole of `seed/catchup/`. */
export interface CatchUpFolder {
  findings: LoadedFinding[];
  learn: LoadedLearn[];
  issue: CatchUpIssue | null;
}

/** A file's issue: the path names the file first (`findings/2026-03-02-01.json: explainer.found`), as validateAll() names a stored file. */
function inFile(name: string, issue: ValidationIssue): ValidationIssue {
  return { ...issue, path: issue.path === "(root)" ? name : `${name}: ${issue.path}` };
}

type Reader<T> = { ok: true; value: T } | { ok: false; issues: ValidationIssue[] };

/** Parses one file as `schema` and runs the invisible-character door over it (SPEC §4.1), as validateDraft() does. */
function readOne<T>(abs: string, name: string, schema: { safeParse: (x: unknown) => { success: true; data: T } | { success: false; error: ZodError } }): Reader<T> {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(abs, "utf8"));
  } catch {
    return { ok: false, issues: [error("SCHEMA", name, `${name} is not valid JSON.`, "A catch-up file is one JSON object.")] };
  }
  const parsed = schema.safeParse(raw);
  const invisible = invisibleIssues(raw);
  if (!parsed.success || invisible.listed.length > 0) {
    return { ok: false, issues: doorIssues(parsed.success ? [] : schemaIssues(parsed.error, raw), invisible).map((i) => inFile(name, i)) };
  }
  return { ok: true, value: parsed.data };
}

/** The regular, non-hidden entries of a folder, in code-unit order; null when the folder is missing. */
function entriesOf(dir: string): fs.Dirent[] | null {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith(".")).sort((a, b) => byCodeUnit(a.name, b.name));
  } catch {
    return null;
  }
}

/**
 * Reads `seed/catchup/` (SPEC §12.7): `findings/<first_published>-<nn>.json` (each the `first_published` of its name), `learn/<slug>.json`
 * and `issue.json`. A file that does not parse, or holds an invisible character, is an issue at its path and is left out. Throws `InputError`
 * for a folder that cannot be read. A missing `findings/` or `learn/` is an empty list; a missing `issue.json` is one issue.
 */
export function readCatchUpFiles(dir: string): { folder: CatchUpFolder; issues: ValidationIssue[] } {
  const top = entriesOf(dir);
  if (top === null) throw new InputError(`Cannot read the catch-up folder ${dir}.`);
  const issues: ValidationIssue[] = [];
  const folder: CatchUpFolder = { findings: [], learn: [], issue: null };

  for (const e of top) {
    if (e.name === "findings" || e.name === "learn") {
      if (!e.isDirectory()) issues.push(error("SCHEMA", e.name, `${e.name} is not a folder.`, "seed/catchup/ holds findings/, learn/ and issue.json."));
    } else if (e.name === "issue.json") {
      if (!e.isFile()) issues.push(error("SCHEMA", e.name, "issue.json is not a regular file."));
    } else {
      issues.push(error("SCHEMA", e.name, `${e.name} is not part of the catch-up folder: it holds findings/, learn/ and issue.json.`, "Move the file out of seed/catchup/."));
    }
  }

  for (const e of entriesOf(path.join(dir, "findings")) ?? []) {
    const name = `findings/${e.name}`;
    const match = CATCHUP_FILE_RE.exec(e.name);
    if (!e.isFile() || match === null) {
      issues.push(error("SCHEMA", name, `${name} is not a catch-up finding file: a regular file named <first_published>-<nn>.json, such as 2026-03-02-01.json (SPEC §12.7).`,
        "Rename the file, or move it out of seed/catchup/findings/."));
      continue;
    }
    const read = readOne(path.join(dir, name), name, CatchUpFinding);
    if (!read.ok) {
      issues.push(...read.issues);
    } else if (read.value.first_published !== match[1]) {
      issues.push(error("SCHEMA", `${name}: first_published`, `The file ${e.name} is named for ${match[1]} but its first_published is ${read.value.first_published}.`,
        "A catch-up file is named <first_published>-<nn>.json and keeps its name (SPEC §12.7)."));
    } else {
      folder.findings.push({ name, stem: e.name.slice(0, -".json".length), file: read.value });
    }
  }

  for (const e of entriesOf(path.join(dir, "learn")) ?? []) {
    const name = `learn/${e.name}`;
    const match = LEARN_FILE_RE.exec(e.name);
    if (!e.isFile() || match === null) {
      issues.push(error("SCHEMA", name, `${name} is not a Learn file: a regular file named <slug>.json in lower case words with hyphens.`, "Rename the file, or move it out of seed/catchup/learn/."));
      continue;
    }
    const read = readOne(path.join(dir, name), name, CatchUpLearn);
    if (!read.ok) issues.push(...read.issues);
    else folder.learn.push({ name, slug: match[1]!, piece: read.value });
  }

  const issuePath = path.join(dir, "issue.json");
  if (fs.existsSync(issuePath) && fs.statSync(issuePath).isFile()) {
    const read = readOne(issuePath, "issue.json", CatchUpIssue);
    if (!read.ok) issues.push(...read.issues);
    else folder.issue = read.value;
  } else if (!top.some((e) => e.name === "issue.json")) {
    issues.push(error("SCHEMA", "issue.json", "issue.json is missing: the special issue's text (SPEC §12.7) is one file of the folder.", "Write seed/catchup/issue.json."));
  }
  return { folder, issues };
}

// ── CATCHUP_SPAN ─────────────────────────────────────────────────────────────────────────────────

/**
 * CATCHUP_SPAN (SPEC §12.7): a file is in span when its `first_published`, or the date of a rung entry after its first (a check, a
 * confirmation or a fall), is from 2026-01-01 to 2026-12-07, and later entries may follow it; and no entry is dated after the run's
 * date. A pure function over the two parts of a file it reads. The paths are inside the file (`first_published`, `rung_history[2].date`);
 * the caller puts the file in front of them. The registry row of the code is the lead's.
 */
export function spanIssues(
  file: { readonly first_published: string; readonly rung_history: readonly { readonly date: string }[] }, runDate: string,
): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const inSpan = (date: string): boolean => date >= CATCHUP_COVERS.from && date <= CATCHUP_COVERS.to;
  if (!inSpan(file.first_published) && !file.rung_history.slice(1).some((e) => inSpan(e.date))) {
    out.push(error("CATCHUP_SPAN", "first_published",
      `first_published is ${file.first_published}, outside the catch-up's span ${CATCHUP_COVERS.from} to ${CATCHUP_COVERS.to}, and no rung entry after the first is dated in it.`,
      "A catch-up result is in span when its first public record, or the record that checked, confirmed or fell it, is dated in the span (SPEC §12.7 Span)."));
  }
  file.rung_history.forEach((e, i) => {
    if (e.date > runDate) {
      out.push(error("CATCHUP_SPAN", `rung_history[${i}].date`,
        `rung_history[${i}] is dated ${e.date}, after the run's date ${runDate}; a finding's history runs to the day it is published, no later.`,
        "Date each entry by its own record, and leave out a record that does not exist yet."));
    }
  });
  return out;
}

/** A Learn file's name: `<slug>.json`, the slug lower-case words joined by hyphens (the Learn id's own shape, `ID_PATTERNS.learn`). Group 1 is the slug. */
const LEARN_FILE_RE = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.json$/;

// ── Refs and structure ───────────────────────────────────────────────────────────────────────────

/** The stem a `cu:<stem>` ref names, or null for a stored finding id (or anything else). */
export const stemOfRef = (ref: string): string | null => {
  const parsed = parseCatchUpRef(ref);
  return parsed?.kind === "file" ? parsed.stem : null;
};

/**
 * "No figure" in the special issue's own words (SPEC §12.7 "The special issue"): `week` gives no count, since the page prints
 * `computed.development_count`, and the trend note states no figure, since the Pace figures move each week and C counts the catch-up's own
 * Landmarks only from the next morning's metrics file. A number is a figure unless it is a year or a date (`numbersIn()` reads neither) or one of
 * the words two to ten, the same exemption NUMBER_SOURCED gives our own prose. SCHEMA issues at the file's own paths.
 */
export function issueFigureIssues(issue: Pick<CatchUpIssue, "week" | "trend">): ValidationIssue[] {
  const figuresIn = (text: string): string[] => numbersIn(text, { words: true }).filter((n) => !(n.word && n.value <= 10)).map((n) => `"${n.raw}"`);
  const out: ValidationIssue[] = [];
  const week = figuresIn(issue.week);
  if (week.length > 0) {
    out.push(error("SCHEMA", "issue.json: week", `issue.json: week states ${list(week)}; the week gives no count, since the page prints the number of developments itself (computed.development_count).`,
      "Say what 2026 brought, what was checked and what fell in words; a number from two to ten written as a word, a year and a date are allowed (SPEC §12.7 The special issue)."));
  }
  const trend = figuresIn(issue.trend.text);
  if (trend.length > 0) {
    out.push(error("SCHEMA", "issue.json: trend.text", `issue.json: trend.text states ${list(trend)}; the trend note states no figure, since the Pace figures move each week and the push prints the newest Pace sentence beside it.`,
      "Name the chart and say in words what to look for; a number from two to ten written as a word, a year and a date are allowed (SPEC §12.7 The special issue)."));
  }
  return out;
}

/** What the structure checks read of the stored content. */
export interface StoredFindings {
  /** Every stored finding, of any age. */
  readonly findings: readonly Pick<Finding, "id" | "ai">[];
}

/**
 * The first checks of `--verify` (SPEC §12.7 "Shape"), after the files load: every ref names a file, each file with an AI role is named by
 * exactly one development and a file with `ai.role` none by none (nor by a `based_on`), a file with `ai.role` none exists only when
 * `decided.md` records Keep, `ledger_frame` is non-null only on a file filed `landmark` and null on every file under Drop, and each
 * `longlist_id` is a row marked Keep, used once. All SCHEMA issues, at the file's path.
 */
export function structureIssues(folder: CatchUpFolder, decided: Decided, stored: StoredFindings): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const stems = new Map(folder.findings.map((f) => [f.stem, f]));
  const slugs = new Set(folder.learn.map((l) => l.slug));
  const storedBy = new Map(stored.findings.map((f) => [f.id, f]));
  const bad = (path: string, message: string, hint: string | null = null): void => void out.push(error("SCHEMA", path, message, hint));

  /** The finding a ref names: a file of this folder, a stored finding, or none (an issue is raised). */
  const check = (ref: string, path: string, own: string | null): { ai: boolean } | null => {
    const stem = stemOfRef(ref);
    if (stem !== null) {
      const hit = stems.get(stem);
      if (hit === undefined) {
        bad(path, `${ref} names no file: seed/catchup/findings/ has no ${stem}.json.`, "A ref is cu: and the file's name without .json.");
        return null;
      }
      if (own !== null && stem === own) {
        bad(path, `${ref} names the file itself; a finding is never related to itself.`);
        return null;
      }
      return { ai: hasAiRole(hit.file) };
    }
    const have = storedBy.get(ref);
    if (have === undefined) {
      bad(path, `${ref} is neither a cu: ref to a catch-up file nor a stored finding (content/findings/ has no ${ref}).`, "Name a stored finding by its id, or a catch-up file as cu:<file stem>.");
      return null;
    }
    return { ai: hasAiRole(have) };
  };

  const longlist = new Map<string, string>();
  for (const f of folder.findings) {
    f.file.related.forEach((ref, i) => void check(ref, `${f.name}: related[${i}]`, f.stem));

    const none = !hasAiRole(f.file);
    if (none && decided.nonAi === "drop") {
      bad(`${f.name}: ai.role`, `${f.name} has ai.role none, but decided.md records Drop for non-AI Landmarks${decided.answered ? "" : " (the question is unanswered, which is Drop)"}; a file with no AI role exists only when the answer is Keep.`,
        "Take the file out of seed/catchup/findings/ (SPEC §12.7 The question first).");
    }
    if (f.file.ledger_frame !== null) {
      if (decided.nonAi === "drop") {
        bad(`${f.name}: ledger_frame`, `${f.name} has ledger_frame ${JSON.stringify(f.file.ledger_frame)}, but decided.md records Drop, so every catch-up file has ledger_frame null and Pace C counts no 2026 catch-up Landmark.`,
          "Set ledger_frame to null; the card keeps the frame entry for the later PR that adds the frame's full 2026 set.");
      } else if (f.file.significance !== "landmark") {
        bad(`${f.name}: ledger_frame`, `${f.name} has a ledger_frame but is filed ${f.file.significance}; a frame entry belongs only to a file filed landmark.`);
      }
    }
    const mark = decided.marks.get(f.file.longlist_id);
    if (mark === undefined) {
      bad(`${f.name}: longlist_id`, `${f.name} names ${f.file.longlist_id}, which is no row of decided.md.`, "A file comes from a longlist row; add the row to decided.md, or fix the id.");
    } else if (mark !== "keep") {
      bad(`${f.name}: longlist_id`, `${f.name} names ${f.file.longlist_id}, which decided.md ${mark === "drop" ? "marks Drop" : "leaves unmarked, and an unmarked row is dropped"}; only a row marked Keep is written.`);
    }
    const first = longlist.get(f.file.longlist_id);
    if (first !== undefined) bad(`${f.name}: longlist_id`, `${f.name} and ${first} both name ${f.file.longlist_id}; each longlist row is one file.`);
    else longlist.set(f.file.longlist_id, f.name);
  }

  for (const l of folder.learn) {
    l.piece.based_on.forEach((ref, i) => {
      const hit = check(ref, `${l.name}: based_on[${i}]`, null);
      if (hit !== null && !hit.ai) {
        bad(`${l.name}: based_on[${i}]`, `${ref} has no AI role, so no Learn piece is based on it; a finding without an AI role is never a basis (SPEC §12.7 If JL answers Keep).`);
      }
    });
  }

  const issue = folder.issue;
  if (issue !== null) {
    const named = new Map<string, number>();
    issue.developments.forEach((d, i) => {
      const path = `issue.json: developments[${i}].ref`;
      const stem = stemOfRef(d.ref);
      const hit = stem === null ? undefined : stems.get(stem);
      if (stem === null || hit === undefined) {
        bad(path, `${d.ref} names no file: seed/catchup/findings/ has no such file.`, "A development names a catch-up file as cu:<file stem>.");
        return;
      }
      if (!hasAiRole(hit.file)) {
        bad(path, `${d.ref} has ai.role none, so it is no development of any issue.`, "A finding with no AI role is never a development or waiting entry (SPEC §12.7 If JL answers Keep).");
      }
      const before = named.get(stem);
      if (before !== undefined) bad(path, `${d.ref} is a development twice (developments[${before}] and developments[${i}]); each file is named once.`);
      else named.set(stem, i);
    });
    for (const f of folder.findings) {
      if (hasAiRole(f.file) && !named.has(f.stem)) {
        bad(`issue.json: developments`, `${f.name} has an AI role but no development names it; every catch-up file with an AI role is a development, once.`, `Add { "ref": "cu:${f.stem}", ... } to developments.`);
      }
    }
    issue.didnt_hold.forEach((d, i) => {
      const stem = stemOfRef(d.ref);
      if (stem === null || !stems.has(stem)) bad(`issue.json: didnt_hold[${i}].ref`, `${d.ref} names no file: seed/catchup/findings/ has no such file.`);
    });
    if (issue.learn !== null && !slugs.has(issue.learn)) {
      bad("issue.json: learn", `learn is ${issue.learn}, which names no file: seed/catchup/learn/ has no ${issue.learn}.json.`, "Name the slug of a Learn file, or null.");
    }
    if (issue.developments.length > SPECIAL_DEVELOPMENTS_MAX) {
      bad("issue.json: developments", `developments holds ${issue.developments.length}; a special issue holds at most ${SPECIAL_DEVELOPMENTS_MAX}.`);
    }
    out.push(...issueFigureIssues(issue));
  }
  return out;
}

// ── Ids ──────────────────────────────────────────────────────────────────────────────────────────

/** The ids the push would give, and the order it gives them in. */
export interface IdPlan {
  /** Finding file stem to finding id. */
  ids: ReadonlyMap<string, string>;
  /** The stems in the order the ids were given: the issue's developments, then any file no development names, in file order. */
  order: readonly string[];
}

const FINDING_ID_COUNTER = /^[a-z]+-(\d{4})-(\d{4})$/;

/**
 * The finding ids (SPEC §12.7 "Ids and dates publish writes"): in the special issue's `developments` order (its display order), then the
 * files no development names (a non-AI file under Keep) in file order; each id the field's code, the year of `first_published` and a
 * counter across all fields of that year, running on from the highest stored id of the year.
 */
export function planIds(folder: CatchUpFolder, storedIds: Iterable<string>): IdPlan {
  const high = new Map<string, number>();
  for (const id of storedIds) {
    const m = FINDING_ID_COUNTER.exec(id);
    if (m !== null) high.set(m[1]!, Math.max(high.get(m[1]!) ?? 0, Number(m[2])));
  }
  const byStem = new Map(folder.findings.map((f) => [f.stem, f]));
  const order: string[] = [];
  for (const d of folder.issue?.developments ?? []) {
    const stem = stemOfRef(d.ref);
    if (stem !== null && byStem.has(stem) && !order.includes(stem)) order.push(stem);
  }
  for (const f of folder.findings) if (!order.includes(f.stem)) order.push(f.stem);
  const ids = new Map<string, string>();
  for (const stem of order) {
    const f = byStem.get(stem)!.file;
    const year = f.first_published.slice(0, 4);
    const n = (high.get(year) ?? 0) + 1;
    high.set(year, n);
    ids.set(stem, `${FIELD_CODE_OF[f.field]}-${year}-${String(n).padStart(4, "0")}`);
  }
  return { ids, order };
}

/** A ref as the id it becomes: a `cu:` ref the file's id, a stored id itself. */
export const resolveRef = (ref: string, ids: ReadonlyMap<string, string>): string => {
  const stem = stemOfRef(ref);
  return stem === null ? ref : (ids.get(stem) ?? ref);
};

/** The Learn ids: `termIdOf()` of each title, a taken id given -2, -3 and on (SPEC §4.16). */
export function planLearnIds(learn: readonly LoadedLearn[], taken: Iterable<string>): Map<string, string> {
  const used = new Set(taken);
  const out = new Map<string, string>();
  for (const l of learn) {
    const base = termIdOf(l.piece.title);
    let id = base;
    for (let n = 2; used.has(id) && n <= 99; n += 1) id = `${base}-${n}`;
    used.add(id);
    out.set(l.slug, id);
  }
  return out;
}

// ── The stored world a build reads ───────────────────────────────────────────────────────────────

/** The stored records a build and a judging run read (all read-only). */
export interface Stored {
  findings: readonly Finding[];
  terms: readonly Term[];
  /** The ids of the terms whose stored file carries a `first_learn` key (the glossary keeps every other stored term as it was written). */
  termsKeyed: ReadonlySet<string>;
  corrections: readonly Correction[];
  archive: ArchiveIndex;
  /** The ids of the stored Learn pieces. */
  learnIds: readonly string[];
  /** The ids of the stored issues. */
  issueIds: readonly string[];
}

/** The empty archive index. */
const EMPTY_ARCHIVE: ArchiveIndex = { schema_version: 1, editions: [], issues: [], learn: [], urls: {} };

/** Reads the stored records of a content folder (a missing file reads as none; a file that does not parse is left out, as loadContent() leaves it). */
export function readStored(contentDir: string): Stored {
  const glossary = readGlossary(contentDir);
  let keyed = new Set<string>();
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(contentDir, "glossary.json"), "utf8")) as { terms?: { id: string }[] };
    keyed = new Set((raw.terms ?? []).filter((t) => Object.hasOwn(t, "first_learn")).map((t) => t.id));
  } catch {
    keyed = new Set();
  }
  return {
    findings: readFindings(contentDir),
    terms: glossary?.terms ?? [],
    termsKeyed: keyed,
    corrections: readCorrections(contentDir)?.corrections ?? [],
    archive: readArchiveIndex(contentDir) ?? EMPTY_ARCHIVE,
    learnIds: readLearnPieces(contentDir).map((p) => p.id),
    issueIds: readIssues(contentDir).map((i) => i.id),
  };
}

/** The newest `metrics/YYYY-MM-DD.json` on or before `date` (SPEC §4.16: a special issue's trend), with the `data_cutoff` it carries; null when there is none. */
export function newestMetrics(contentDir: string, date: string): { file: string; dataCutoff: string } | null {
  let names: string[];
  try {
    names = fs.readdirSync(path.join(contentDir, "metrics"));
  } catch {
    return null;
  }
  const dated = names.flatMap((n) => {
    const m = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(n);
    return m !== null && isValidDate(m[1]!) && m[1]! <= date ? [m[1]!] : [];
  }).sort(byCodeUnit);
  for (const d of dated.reverse()) {
    try {
      const parsed = MetricsFile.safeParse(JSON.parse(fs.readFileSync(path.join(contentDir, "metrics", `${d}.json`), "utf8")));
      if (parsed.success && parsed.data.date === d) return { file: `metrics/${d}.json`, dataCutoff: parsed.data.data_cutoff };
    } catch {
      // A metrics file that does not read is passed over: the next older one is the newest that does.
    }
  }
  return null;
}

// ── The stamp ────────────────────────────────────────────────────────────────────────────────────

/** What the push (or a dry run) puts on its records: the special issue's date D, the commit's time, the run id and the checkout's HEAD. */
export interface Stamp {
  date: string;
  publishedAt: string;
  runId: string;
  codeCommit: string;
}

const COMMIT = /^[0-9a-f]{40}$/;

/** A dry run's stamp: the same on every run of one date and checkout, so a rerun is byte-identical. */
export function dryRunStamp(date: string, codeCommit: string): Stamp {
  const clock = DRY_RUN_TIME;
  return { date, publishedAt: `${date}T${clock}+08:00`, runId: `${date.replaceAll("-", "")}-${clock.replaceAll(":", "")}`, codeCommit: COMMIT.test(codeCommit) ? codeCommit : "0".repeat(40) };
}

/** The push's stamp: the Taipei time of its start (`now`) is the commit's time and the run id (SPEC §12.7: `run_id` is the push's start in `YYYYMMDD-HHMMSS`). */
export function liveStamp(now: Date, codeCommit: string): Stamp {
  const taipei = new Date(now.getTime() + 8 * 3_600_000).toISOString();
  const date = taipei.slice(0, 10);
  const time = taipei.slice(11, 19);
  return { date, publishedAt: `${date}T${time}+08:00`, runId: `${date.replaceAll("-", "")}-${time.replaceAll(":", "")}`, codeCommit };
}

/** The checkout's HEAD commit (40 hex), or 40 zeros when `root` is no git checkout or git does not answer (a dry run in a bare folder still stamps a valid record). */
export function headCommit(root: string): string {
  try {
    const out = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }).trim();
    return COMMIT.test(out) ? out : "0".repeat(40);
  } catch {
    return "0".repeat(40);
  }
}

// ── Terms ────────────────────────────────────────────────────────────────────────────────────────

/** The new glossary terms the files make, and what is wrong with the files' use of terms. */
export function planTerms(
  folder: CatchUpFolder, plan: IdPlan, learnIds: ReadonlyMap<string, string>, stored: readonly Pick<Term, "id">[], date: string,
  fieldOfId: (id: string) => FieldId | null,
): { terms: Term[]; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  const have = new Set(stored.map((t) => t.id));
  interface Made { term: string; definition: string; first_finding: string | null; first_learn: string | null; fields: Set<FieldId> }
  const made = new Map<string, Made>();
  const byStem = new Map(folder.findings.map((f) => [f.stem, f]));

  // The first file (in id order) that defines a term owns it; every file that lists it, new or by id, adds its field. A later file that defines the
  // same id again is an error whatever the weekday: the draft rules' own test (a term first defined on the draft's date may be defined again, a
  // rerun's) reads the frame date, which moves with the weekday, so the verdict is made here, as it is for a Learn piece. An id that gives no
  // stored term (no letter, too long) is the draft rules' to report.
  const ordered = plan.order.map((stem) => byStem.get(stem)!);
  for (const f of ordered) {
    f.file.terms.forEach((t, j) => {
      if (!t.new) return;
      const id = newTermId(t.term);
      if (id === null) return;
      if (have.has(id) || made.has(id)) {
        const at = `${f.name}: terms[${j}]`;
        issues.push(error("TERM_DEFINED", at, `${at} defines the term "${t.term}", whose id "${id}" is already ${have.has(id) ? "in the glossary" : "defined by an earlier catch-up file"}. List the existing term (new: false, with its id), or give this one another English name.`));
        return;
      }
      made.set(id, { term: t.term, definition: t.definition, first_finding: plan.ids.get(f.stem)!, first_learn: null, fields: new Set() });
    });
  }
  for (const f of ordered) {
    for (const t of f.file.terms) {
      const id = t.new ? newTermId(t.term) : t.id;
      if (id !== null) made.get(id)?.fields.add(f.file.field);
    }
  }
  // A concept card may define a term nothing else does (SPEC §4.9): its fields are those of the findings it is based on, or every field.
  for (const l of folder.learn) {
    const own = new Set<FieldId>();
    for (const ref of l.piece.based_on) {
      const field = fieldOfId(resolveRef(ref, plan.ids));
      if (field !== null) own.add(field);
    }
    l.piece.terms.forEach((t, j) => {
      const at = `${l.name}: terms[${j}]`;
      if (t.new) {
        const id = newTermId(t.term);
        if (id === null) {
          issues.push(error("TERM_DEFINED", at, `${at} defines the term "${t.term}", which gives no id: it has no letter or digit in English.`, "Give the term an English name of plain words."));
        } else if (have.has(id) || made.has(id)) {
          issues.push(error("TERM_DEFINED", at, `${at} defines the term "${t.term}", whose id "${id}" is already ${have.has(id) ? "in the glossary" : "defined by a catch-up file"}. List the existing term (new: false, with its id), or give this one another English name.`));
        } else {
          made.set(id, { term: t.term, definition: t.definition, first_finding: null, first_learn: learnIds.get(l.slug)!, fields: new Set(own.size > 0 ? own : FIELDS) });
        }
      } else if (!have.has(t.id) && !made.has(t.id)) {
        issues.push(error("TERM_DEFINED", at, `${at} lists the term "${t.id}" as existing, but the glossary does not hold it and no catch-up file defines it.`,
          "Define the term (new: true, with its definition) in the first file that uses it, or list a glossary id."));
      }
    });
  }
  const terms = [...made.entries()].sort(([a], [b]) => byCodeUnit(a, b)).map(([id, m]) => Term.parse({
    id, en: { term: m.term, definition: m.definition }, zh: null, fields: FIELDS.filter((f) => m.fields.has(f)),
    first_finding: m.first_finding, first_learn: m.first_learn, first_date: date,
  }));
  return { terms, issues };
}

// ── The records ──────────────────────────────────────────────────────────────────────────────────

/** `disclosure` of a text-and-sources record (a Learn piece): any English string of it, or a source on an Anthropic host (SPEC §4.4, §4.16). */
function mentionsOf(record: object, sources: readonly { readonly url: string }[], config: Pick<LoadedConfig, "labs">): boolean {
  return findingDisclosure({ ...record, sources } as unknown as Pick<Finding, "sources">, config);
}

/** The English words every file of a record uses, for the disclosure of a text: `mentionsAnthropicText()` over it. */
const mentions = (text: string): boolean => mentionsAnthropicText(text);

/**
 * One catch-up file as the stored finding the push writes (SPEC §12.7 "Ids and dates publish writes"), `id` and the resolved `related` given. A throw is a
 * `ZodError` of the stored schema (`Finding`).
 */
export function catchUpFindingOf(item: LoadedFinding, id: string, related: readonly string[], stamp: Stamp, config: Pick<LoadedConfig, "labs">): Finding {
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
      rung: r.rung, date: r.date, recorded: stamp.date, source_id: r.source_id, route: r.route, checks: r.checks, by: "catch_up" as const,
      note: r.note === null ? null : l10n(r.note),
    })),
    since_then: [],
    sources: f.sources.map((s) => ({ ...s, seen_as: "fetched" as const, added: stamp.date })),
    reactions: f.reactions,
    artefacts: f.artefacts,
    figure: f.figure === null ? null : { ...f.figure, alt: l10n(f.figure.alt) },
    who: f.who,
    terms: f.terms.flatMap((t) => (t.new ? (newTermId(t.term) ?? []) : [t.id])),
    related: [...related],
    first_published: f.first_published,
    first_brief: null,
    briefs: [] as string[],
    history: false,
    catch_up: true,
    ledger_frame: f.ledger_frame,
    applications: [] as [],
    updated: stamp.date,
  };
  return Finding.parse({ ...record, disclosure: findingDisclosure(record as unknown as Pick<Finding, "sources">, config) });
}

/** Everything `buildCatchUpRecords()` reads. */
export interface BuildInput {
  folder: CatchUpFolder;
  config: Pick<LoadedConfig, "labs">;
  stored: Stored;
  stamp: Stamp;
  /** The newest metrics file on or before the stamp's date (`newestMetrics()`). */
  metrics: { file: string; dataCutoff: string };
  /** The hash of each source page's snapshot, by `normalizeUrl()`; absent for a page nobody read (no `--verify`). */
  hashes: SnapshotHashes;
}

/** The records the push writes and the text of each file under `content/`. */
export interface CatchUpRecords {
  /** In the order the ids were given. */
  findings: Finding[];
  issue: Issue;
  learn: LearnPiece[];
  /** The glossary terms the files add, by id. */
  terms: Term[];
  glossary: GlossaryFile;
  archive: ArchiveIndex;
  /** Finding file stem to id, and Learn slug to id. */
  ids: ReadonlyMap<string, string>;
  learnIds: ReadonlyMap<string, string>;
  /** The file texts, keyed by path under `content/` (`findings/<id>.json`, `issues/2026-so-far.json`, `learn/<id>.json`, `glossary.json` when it gains a term, `archive-index.json`), in code-unit order of the key. */
  files: ReadonlyMap<string, string>;
}

/** The glossary file's text: a stored term keeps the keys it was written with (it gains no `first_learn: null`), and a term the catch-up adds carries `first_learn` (SPEC §4.1 "A stored record may lack a key that R1 added"). */
export function glossaryText(terms: readonly Term[], keyed: ReadonlySet<string>, added: ReadonlySet<string>): string {
  const parsed = GlossaryFile.parse({ schema_version: 1, terms });
  const out = parsed.terms.map((t) => {
    if (t.first_learn !== null || keyed.has(t.id) || added.has(t.id)) return t;
    const { first_learn: _l, ...rest } = t;
    return rest;
  });
  return jsonText({ ...parsed, terms: out });
}

/**
 * The archive index after the catch-up (SPEC §12.7 "The publish path"): each source URL of a new finding and a new Learn piece with `first_cited` the date
 * (an address already there keeps its own, or an earlier one), its finding or `learn/<id>` among its `refs`, and `sha256` and `hashed_at` from its snapshot
 * (both or neither); the special issue and each piece in the `issues` and `learn` lists. The other entries stay as they were.
 */
export function catchUpArchive(
  prev: ArchiveIndex, o: { date: string; findings: readonly Finding[]; learn: readonly LearnPiece[]; issue: Issue; hashes: SnapshotHashes },
): ArchiveIndex {
  const entries = new Map(Object.entries(prev.urls).map(([k, e]) => [k, { ...structuredClone(e), refs: [...e.refs] }]));
  const records = [
    ...o.findings.map((f) => ({ ref: f.id, urls: f.sources.map((s) => s.url) })),
    ...o.learn.map((p) => ({ ref: `learn/${p.id}`, urls: p.sources.map((s) => s.url) })),
  ];
  for (const { ref, urls } of records) {
    for (const url of new Set(urls.map(normalizeUrl))) {
      let e = entries.get(url);
      if (e === undefined) {
        const snap = Object.hasOwn(o.hashes, url) ? o.hashes[url]! : null;
        e = { first_cited: o.date, refs: [], sha256: snap?.sha256 ?? null, hashed_at: snap?.fetched_at ?? null, last_check: null };
        entries.set(url, e);
      } else if (e.sha256 === null && e.first_cited === o.date && Object.hasOwn(o.hashes, url)) {
        e.sha256 = o.hashes[url]!.sha256;
        e.hashed_at = o.hashes[url]!.fetched_at;
      }
      e.refs.push(ref);
    }
  }
  const urls: ArchiveIndex["urls"] = {};
  for (const key of [...entries.keys()].sort(byCodeUnit)) {
    const e = entries.get(key)!;
    urls[key] = { ...e, refs: [...new Set(e.refs)].sort(compareFindingIds).slice(-ARCHIVE_REFS_MAX) };
  }
  return ArchiveIndex.parse({
    schema_version: 1,
    editions: prev.editions,
    issues: sortIssueRows([...prev.issues.filter((i) => i.id !== o.issue.id), issueRow(o.issue, false)]),
    learn: sortLearnRows([...prev.learn.filter((l) => !o.learn.some((p) => p.id === l.id)), ...o.learn.map((p) => learnRow(p, false))]),
    urls,
  });
}

/**
 * The records of the catch-up (SPEC §12.7, "Ids and dates publish writes" and "The special issue"), built from files that passed the checks. A schema
 * failure of a record it builds is returned as SCHEMA issues at the file's path (`records` null), never thrown: a file that reads as a `CatchUpFinding`
 * can still fail the stored `Finding` (a refinement across keys).
 */
export function buildCatchUpRecords(i: BuildInput): { records: CatchUpRecords | null; issues: ValidationIssue[] } {
  const { folder, stamp } = i;
  const issues: ValidationIssue[] = [];
  const plan = planIds(folder, i.stored.findings.map((f) => f.id));
  const learnIds = planLearnIds(folder.learn, i.stored.learnIds);
  const issueFile = folder.issue;
  if (issueFile === null) return { records: null, issues: [error("SCHEMA", "issue.json", "issue.json is missing.")] };

  const byStem = new Map(folder.findings.map((f) => [f.stem, f]));
  const findingBy = new Map<string, Finding>();
  for (const stem of plan.order) {
    const item = byStem.get(stem)!;
    try {
      findingBy.set(stem, catchUpFindingOf(item, plan.ids.get(stem)!, item.file.related.map((r) => resolveRef(r, plan.ids)), stamp, i.config));
    } catch (e) {
      if (!(e instanceof ZodError)) throw e;
      for (const x of schemaIssues(e)) issues.push(inFile(item.name, { ...x, message: `${item.name} does not make a finding: ${x.message}` }));
    }
  }
  if (issues.length > 0) return { records: null, issues };

  const storedFinding = new Map(i.stored.findings.map((f) => [f.id, f]));
  const fieldOfId = (id: string): FieldId | null => {
    const mine = [...findingBy.values()].find((f) => f.id === id);
    return (mine ?? storedFinding.get(id))?.field ?? null;
  };
  const termPlan = planTerms(folder, plan, learnIds, i.stored.terms, stamp.date, fieldOfId);
  issues.push(...termPlan.issues);
  const termIds = (terms: readonly ({ new: true; term: string } | { new: false; id: string })[]): string[] =>
    terms.flatMap((t) => (t.new ? (newTermId(t.term) ?? []) : [t.id]));

  // The Learn pieces.
  const learn: LearnPiece[] = [];
  for (const l of folder.learn) {
    try {
      const sources = l.piece.sources.map((s) => ({ ...s, seen_as: "fetched" as const, added: stamp.date }));
      const based = l.piece.based_on.map((r) => resolveRef(r, plan.ids));
      const probe = { title: l.piece.title, text: l.piece.text, terms: l.piece.terms };
      learn.push(LearnPiece.parse({
        schema_version: 1,
        id: learnIds.get(l.slug)!,
        kind: l.piece.kind,
        title: { en: l.piece.title, zh: null },
        text: { en: l.piece.text, zh: null },
        based_on: based,
        sources,
        terms: termIds(l.piece.terms),
        disclosure: mentionsOf(probe, sources, i.config) || based.some((id) => (findingBy.get(stemOfId(plan, id) ?? "") ?? storedFinding.get(id))?.disclosure === true),
        published: stamp.date,
        first_used: issueFile.learn === l.slug ? stamp.date : null,
        updated: stamp.date,
      }));
    } catch (e) {
      if (!(e instanceof ZodError)) throw e;
      for (const x of schemaIssues(e)) issues.push(inFile(l.name, { ...x, message: `${l.name} does not make a Learn piece: ${x.message}` }));
    }
  }

  // The special issue.
  const developments = issueFile.developments.map((d) => {
    const f = findingBy.get(stemOfRef(d.ref) ?? "");
    return f === undefined ? null : { d, f };
  }).filter((x): x is { d: (typeof issueFile.developments)[number]; f: Finding } => x !== null);
  const text = (en: string): { en: string; zh: null } => ({ en, zh: null });
  const waitingAll = developments.map((x) => x.f).filter((f) => isBigClaimWaiting(f))
    .sort((a, b) => byCodeUnit(b.first_published, a.first_published) || compareFindingIds(a.id, b.id));
  const didntHold = issueFile.didnt_hold.map((d) => ({ finding_id: resolveRef(d.ref, plan.ids), text: text(d.text) }));
  const disclosure: string[] = [];
  if (mentions(issueFile.week)) disclosure.push("week");
  developments.forEach((x, k) => { if (mentions(x.d.text) || x.f.disclosure) disclosure.push(`developments.${k}`); });
  if (mentions(issueFile.trend.text)) disclosure.push("trend");
  issueFile.didnt_hold.forEach((d, k) => {
    const f = findingBy.get(stemOfRef(d.ref) ?? "");
    if (mentions(d.text) || f?.disclosure === true) disclosure.push(`didnt_hold.${k}`);
  });
  let issue: Issue;
  try {
    const body = {
      week: text(issueFile.week),
      developments: developments.map(({ d, f }) => {
        const entry = changeEntry(f);
        return { finding_id: f.id, text: text(d.text), field: f.field, significance: f.significance, rung: f.rung, route: entry.route ?? null };
      }),
      trend: { text: text(issueFile.trend.text), chart: issueFile.trend.chart, metrics_file: i.metrics.file },
      didnt_hold: didntHold,
      languages: { en: true as const, zh: false },
    };
    issue = Issue.parse({
      schema_version: 1,
      id: CATCHUP_ISSUE_ID,
      format: "special",
      date: stamp.date,
      covers: { ...CATCHUP_COVERS },
      languages: body.languages,
      published_at: stamp.publishedAt,
      late: false,
      week: body.week,
      developments: body.developments,
      ladder: [],
      waiting: waitingAll.slice(0, ISSUE_WAITING_MAX).map((f) => f.id),
      waiting_total: waitingAll.length,
      trend: body.trend,
      learn: issueFile.learn === null ? null : (learnIds.get(issueFile.learn) ?? null),
      didnt_hold: body.didnt_hold,
      disclosure,
      status_note: statusNote({ edition: "full", englishOnly: true, feeds: [] }),
      computed: issueComputed(body),
      provenance: { run_id: stamp.runId, code_commit: stamp.codeCommit, data_cutoff: i.metrics.dataCutoff },
    });
  } catch (e) {
    if (!(e instanceof ZodError)) throw e;
    for (const x of schemaIssues(e)) issues.push(inFile("issue.json", { ...x, message: `issue.json does not make the special issue: ${x.message}` }));
    return { records: null, issues };
  }
  if (issues.length > 0) return { records: null, issues };

  const findings = plan.order.map((stem) => findingBy.get(stem)!);
  const added = new Set(termPlan.terms.map((t) => t.id));
  const merged = [...i.stored.terms.filter((t) => !added.has(t.id)), ...termPlan.terms].sort((a, b) => byCodeUnit(a.id, b.id));
  const glossary = GlossaryFile.parse({ schema_version: 1, terms: merged });
  const archive = catchUpArchive(i.stored.archive, { date: stamp.date, findings, learn, issue, hashes: i.hashes });

  const files = new Map<string, string>();
  for (const f of findings) files.set(`findings/${f.id}.json`, jsonText(f, Finding));
  files.set(`issues/${issue.id}.json`, jsonText(issue, Issue));
  for (const p of learn) files.set(`learn/${p.id}.json`, jsonText(p, LearnPiece));
  if (termPlan.terms.length > 0) files.set("glossary.json", glossaryText(merged, i.stored.termsKeyed, added));
  files.set("archive-index.json", jsonText(archive, ArchiveIndex));
  const sorted = new Map([...files.entries()].sort(([a], [b]) => byCodeUnit(a, b)));
  return { records: { findings, issue, learn, terms: termPlan.terms, glossary, archive, ids: plan.ids, learnIds, files: sorted }, issues };
}

/** The stem of a catch-up id, or null for a stored one. */
function stemOfId(plan: IdPlan, id: string): string | null {
  for (const [stem, given] of plan.ids) if (given === id) return stem;
  return null;
}

// ── Judging a file ───────────────────────────────────────────────────────────────────────────────

/** The draft's place of the file: the English run judges each file as the one finding of a draft (as ledger-seed.ts judges a seed). */
const DRAFT_FINDING = "new_findings[0]";

/** The draft of one file: its finding as `new-1`, an item, with `related` as the ids the push would give. */
function draftOf(f: CatchUpFinding, related: readonly string[], date: string): Record<string, unknown> {
  return {
    schema_version: 1,
    date,
    generated_at: `${date}T04:00:00+08:00`,
    lead: [],
    story: null,
    items: ["new-1"],
    new_findings: [{
      ref: "new-1", field: f.field, subfield: f.subfield, kind: f.kind, title: f.title, explainer: f.explainer, go_deeper: f.go_deeper, ai: f.ai,
      significance: f.significance, big_if_holds: f.big_if_holds, rung_history: f.rung_history, sources: f.sources, reactions: f.reactions,
      artefacts: f.artefacts, figure: f.figure, who: f.who, terms: f.terms, related: [...related], first_published: f.first_published,
    }],
    returning: [],
    rung_changes: [],
    ideas: [],
    also: [],
    deep_dive: null,
    review: null,
    corrections: [],
    report_decisions: [],
    sources: [],
  };
}

/** An issue of the English run, moved from the draft's `new_findings[0]` to the file: `findings/<name>: <path in the file>`. */
function fileIssue(issue: ValidationIssue, name: string): ValidationIssue {
  const rest = issue.path.startsWith(DRAFT_FINDING) ? issue.path.slice(DRAFT_FINDING.length) : null;
  const path = rest === null ? `${name}: ${issue.path}` : rest === "" ? name : `${name}: ${rest.startsWith(".") ? rest.slice(1) : rest}`;
  // A path inside the finding reads as the issue's own path ("findings/<name>: terms[0]"); a bare mention of the finding as its file name.
  const message = issue.message.replaceAll(`${DRAFT_FINDING}.`, `${name}: `).replaceAll(DRAFT_FINDING, name).replace(/\bnew-1\b/g, name);
  return { ...issue, path, message };
}

/** What `judgeCatchUpFinding()` is given besides the file. */
export interface Judging {
  config: LoadedConfig;
  /** The date the run is for (the special issue's date); the draft is judged on the next Tuesday-to-Saturday date, as a seed is (`frameDate()`). */
  date: string;
  /** The evidence of the file's own pages, or null when no page was read (no `--verify`, or a source with no snapshot). */
  evidence: ReturnType<typeof buildEvidence> | null;
  /** The ids `related` resolves to. */
  related: readonly string[];
  /** Every stored finding and each catch-up file before this one (as the push would give them), compared for DUPLICATE whatever their age. */
  stored: { findings: readonly Finding[]; corrections: readonly Correction[]; terms: readonly Term[] };
}

/**
 * The finding rules on one file in draft mode, as `ledger-seed.ts` judges a seed (SPEC §12.7 "The finding rules in draft mode"): `CATCHUP_CODES` (every §4.12 code that
 * judges a new finding, R1's included) on the file as a one-finding draft, and `subfieldIssue()` called directly. DUPLICATE is read against every stored finding of any
 * age: each is given as briefed on the frame date, so a title the mornings filed long ago is compared too (DUPLICATE's own window is the last 90 days). The issues are
 * at `findings/<name>: <path>`.
 */
export function judgeCatchUpFinding(item: LoadedFinding, j: Judging): ValidationIssue[] {
  const date = frameDate(j.date);
  const out: ValidationIssue[] = [];
  const sub = subfieldIssue(j.config, item.file.field, item.file.subfield, `${item.name}: subfield`, `of ${item.name}`);
  if (sub !== null) out.push(sub);
  const widened = j.stored.findings.map((f) => ({ ...f, briefs: [date] }));
  const result = validateDraft(draftOf(item.file, j.related, date), {
    context: contextFor(j.config, date),
    evidence: j.evidence,
    config: j.config,
    stored: { findings: widened, corrections: j.stored.corrections, terms: j.stored.terms },
    rules: rulesFor("draft", CATCHUP_CODES),
  });
  for (const issue of result.issues) {
    if (issue.code === "INPUT_MISSING") continue;
    // The frame's own parts (the Lead, the lists of the day) judge no file; SCHEMA and RULE_ERROR are never the frame's.
    if (!issue.path.startsWith(DRAFT_FINDING) && issue.code !== "SCHEMA" && issue.code !== "RULE_ERROR") continue;
    out.push(fileIssue(issue, item.name));
  }
  return out;
}

// ── The Learn pieces' own sources and terms ─────────────────────────────────────────────────────

const PRIMARY_HINT = "Cite a page that the allowlist lists for the source's kind (a paper's page on its publisher, a preprint server, a registry, the lab's or institution's own site), never press.";

/** SEED_SOURCES' issue for one source with no page snapshot, a finding's or a Learn piece's (`name` is the file). */
function noSnapshotIssue(name: string, path: string, s: { readonly id: string; readonly url: string }): ValidationIssue {
  return error("SEED_SOURCES", path,
    `${name}: the source ${s.id} (${s.url}) has no page snapshot: the page did not answer 2xx with HTML that holds page text (a PDF, a browser check, a login wall or an empty page fails too).`,
    "Cite the record's landing page, or the same record on a page that answers (a post's own page, or its PubMed or PMC record where that passes PRIMARY_ONLY and holds the quotes); if no source answers, the item stays out of seed/catchup/ (SPEC §4.12 SEED_SOURCES).");
}

/** What the page checks of a Learn piece read: whether pages were read (`--verify`), the snapshot of a URL and the landings that answered an error. */
export interface LearnPages {
  verify: boolean;
  snapshotOf: (url: string) => Snapshot | undefined;
  resolved: Readonly<Record<string, string>>;
}

/**
 * The Learn pieces' own sources (SPEC §4.12 "The new records under the other codes": the catch-up wires in what R1's rules read as strings), judged
 * as a finding's sources are: SOURCE_IDS (`l1` to `lN` in order, no gaps), SOURCE_URL (https, no user info, no redirect or archive link, no URL twice
 * in one piece), BLOCKED_HOST, PRIMARY_ONLY (the URL test for the source's kind) and, with `--verify`, SEED_SOURCES (each page has a snapshot with page
 * text) and PRIMARY_ONLY's type check on those snapshots. One code for each problem: a URL that SOURCE_URL fails is not judged again. The issues are at
 * `learn/<slug>.json: sources[k].url`.
 */
export function learnSourceIssues(learn: readonly LoadedLearn[], config: LoadedConfig, pages: LearnPages): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  for (const l of learn) {
    const sources = l.piece.sources;
    const misplaced = sources.flatMap((s, i) => (s.id === `l${i + 1}` ? [] : [i]));
    if (misplaced.length > 0) {
      const first = misplaced[0]!;
      const more = misplaced.length > 1 ? ` ${misplaced.length} of the ${sources.length} sources are out of place.` : "";
      out.push(error("SOURCE_IDS", `${l.name}: sources[${first}].id`,
        `${l.name}: sources[${first}].id is "${sources[first]!.id}" but must be "l${first + 1}": source ids run l1, l2, l3 in array order with no gaps or repeats.${more}`,
        "Renumber the sources."));
    }
    const firstOf = new Map<string, string>();
    const sound: number[] = [];
    sources.forEach((s, k) => {
      const at = `${l.name}: sources[${k}].url`;
      const problem = sourceUrlProblem(s.url);
      if (problem !== null) out.push(error("SOURCE_URL", at, `${s.id}'s URL ${problem}. Found: ${shown(s.url)}`));
      const key = normalizeUrl(s.url);
      const earlier = firstOf.get(key);
      if (earlier === undefined) firstOf.set(key, s.id);
      else out.push(error("SOURCE_URL", at, `${s.id} has the same URL as ${earlier} (${shown(key)}). Cite one source once: remove ${s.id} and renumber the later ids.`));
      if (problem !== null) return;
      const blocked = blockedEntry(s.url);
      if (blocked !== null) {
        out.push(error("BLOCKED_HOST", at, `${at} holds the address ${shown(s.url)}, whose host is on the blocked list (${blocked.pattern}: ${blocked.reason}). Remove it.`,
          "Cite the primary source itself (the journal, the preprint server, the lab or the institution); a blocked host is never linked or fetched."));
        return;
      }
      const refused = primaryProblem(s.url, s.kind, config);
      if (refused !== null) {
        out.push(error("PRIMARY_ONLY", at, `${s.id} (kind "${s.kind}"): ${refused.message}`, PRIMARY_HINT));
        return;
      }
      sound.push(k);
    });
    if (!pages.verify) continue;
    const unread = sound.filter((k) => pages.snapshotOf(sources[k]!.url) === undefined);
    for (const k of unread) out.push(noSnapshotIssue(l.name, `${l.name}: sources[${k}].url`, sources[k]!));
    if (unread.length > 0) {
      out.push(warning("INPUT_MISSING", l.name, `${l.name}: the type check of the sources was skipped, since ${unread.length === 1 ? "a source has" : "some sources have"} no snapshot.`));
      continue;
    }
    const evidence = buildEvidence({ snapshots: sound.flatMap((k) => pages.snapshotOf(sources[k]!.url) ?? []), resolved: pages.resolved });
    for (const k of sound) {
      const s = sources[k]!;
      const check = articleTypeFits(s.url, s.kind, evidence, config);
      if (check.status !== "fail") continue;
      const landing = check.landing === null ? "" : ` It lands on ${shown(check.landing)}.`;
      out.push(error("PRIMARY_ONLY", `${l.name}: sources[${k}].url`, `${s.id} (kind "${s.kind}"): ${check.message}${landing}`, PRIMARY_HINT));
    }
  }
  return out;
}

/**
 * TERM_DEFINED on the Learn pieces (SPEC §4.16 "Terms": a piece's jargon words are listed terms, as an explainer's are): each listed term is used in
 * the text, each `jargon.json` word the text uses is a listed term of the piece, and a new term's definition uses no jargon word that no term defines
 * (the piece's own terms, every new term of the catch-up and the glossary). Whether a listed id exists, and a new term's id, are `planTerms()`'s.
 * `glossary` is the stored terms and `made` the terms the catch-up adds; the issues are at `learn/<slug>.json: text` and `terms[j]`.
 */
export function learnTermIssues(
  learn: readonly LoadedLearn[], config: Pick<LoadedConfig, "jargon">, glossary: readonly Pick<Term, "id" | "en">[], made: readonly Pick<Term, "id" | "en">[],
): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const jargon = config.jargon.words.map((w) => w.en).sort((a, b) => b.length - a.length);
  const nameOf = new Map([...glossary, ...made].map((t) => [t.id, t.en.term] as const));
  const defined = [...nameOf.values()];
  for (const l of learn) {
    const own = l.piece.terms.map((t) => (t.new ? t.term : (nameOf.get(t.id) ?? t.id.replaceAll("-", " "))));
    own.forEach((name, j) => {
      if (!usesTerm(l.piece.text, name)) {
        const at = `${l.name}: terms[${j}]`;
        out.push(error("TERM_DEFINED", at, `${at} lists the term "${name}", but the text never uses it. Use it where the reader first meets it, or take it off the list.`));
      }
    });
    const unlisted = jargonUsed(l.piece.text, jargon).filter((w) => !own.some((n) => sameTerm(w, n)));
    if (unlisted.length > 0) {
      out.push(error("TERM_DEFINED", `${l.name}: text`,
        `${l.name}: text uses the technical ${unlisted.length === 1 ? "word" : "words"} ${list(unlisted.map((w) => `"${w}"`))} without defining ${unlisted.length === 1 ? "it" : "them"}. List ${unlisted.length === 1 ? "it" : "each"} in the piece's terms (a new term with a definition, or a glossary id), or use a plainer word.`));
    }
    l.piece.terms.forEach((t, j) => {
      if (!t.new) return;
      const bad = jargonUsed(t.definition, jargon).filter((w) => ![...own, ...defined].some((n) => sameTerm(w, n)));
      if (bad.length > 0) {
        const at = `${l.name}: terms[${j}].definition`;
        out.push(error("TERM_DEFINED", at, `${at} explains a term with the technical ${bad.length === 1 ? "word" : "words"} ${list(bad.map((w) => `"${w}"`))}, which no listed term defines. Use a plainer word, or list ${bad.length === 1 ? "it" : "each"} as a term of this piece too.`));
      }
    });
  }
  return out;
}

// ── The new records ──────────────────────────────────────────────────────────────────────────────

const problemIssues = (code: string, file: string, problems: readonly Problem[]): ValidationIssue[] =>
  problems.map((p) => error(code, `${file}: ${p.path}`, p.message, p.hint));

/**
 * The checks of the new records (SPEC §12.7 "The new records"), on records built from files that passed the first checks: LEARN_BASIS on each Learn piece
 * (its first `based_on` at a counted rung and no setback on the piece's `published` date), ISSUE_SECTIONS and ISSUE_ORDER on the special issue with the
 * ids the push would give, and the word budgets and safety lists of §4.12 on the issue's and the pieces' text (WORDS, SENTENCE_LENGTH, HYPE_WORDS, NO_EM_DASH,
 * READING_LEVEL, DUAL_USE, SECRET_LIKE, CANARY and BLOCKED_HOST, run in published mode over the new records alone).
 */
export function newRecordIssues(records: CatchUpRecords, stored: Pick<Stored, "findings" | "corrections">, config: LoadedConfig): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const all = new Map<string, Finding>([...stored.findings, ...records.findings].map((f) => [f.id, f]));

  const issue = records.issue;
  out.push(...problemIssues("ISSUE_SECTIONS", "issue.json", issueSectionsProblems(issue, { weekFindings: null, breaking: [], earlierLearn: [] })));
  out.push(...problemIssues("ISSUE_ORDER", "issue.json", issueOrderProblems(issue.developments)));

  const names = new Map<string, string>([...records.learnIds].map(([slug, id]) => [id, `learn/${slug}.json`]));
  for (const piece of records.learn) {
    const firstId = piece.based_on[0];
    const finding = firstId === undefined ? undefined : all.get(firstId);
    const first = finding === undefined ? null : learnFirstFacts(finding, stored.corrections, piece.published);
    out.push(...problemIssues("LEARN_BASIS", names.get(piece.id) ?? `learn/${piece.id}.json`, learnBasisProblems(
      { id: piece.id, kind: piece.kind, title: piece.title.en, based_on: piece.based_on, published: piece.published }, first,
    )));
  }

  // The findings are given as context: a development's words are judged with its finding (HYPE_WORDS lets a Landmark's development say
  // "breakthrough", DUAL_USE reads numbered steps in a biology or chemistry finding's development, READING_LEVEL lets a discovery use its first
  // finding's terms). They are no records being judged here: the catch-up's own findings were judged in draft mode, and what the pass finds in a
  // `findings/` file is left out, as is anything on a stored correction.
  const rules: Rule[] = RULES.filter((r) => r.scope.includes("published") && r.codes.some((c) => NEW_RECORD_CODES.has(c)));
  const input = buildPublishedInput(null, {
    findings: [...stored.findings, ...records.findings], terms: records.terms, corrections: stored.corrections, reports: [], issues: [issue], learn: records.learn,
  }, { config, date: issue.date, publishing: issue.date });
  for (const found of runRules(input, rules)) {
    if (found.code === "INPUT_MISSING" || CONTEXT_PATH.test(found.path)) continue;
    out.push(found);
  }
  return out;
}

/** A path of a record that is only context in the new-records pass: a finding, a correction, a report or a brief. */
const CONTEXT_PATH = /^(?:findings\/|briefs\/|corrections\.json|reports\.json)/;

// ── --verify ─────────────────────────────────────────────────────────────────────────────────────

export interface VerifyOptions {
  /** The repository root `config/`, `cache/snapshots/` and `docs/reports/catchup/decided.md` are read from. */
  root: string;
  /** The catch-up folder (`--in`), relative to `root` unless absolute. */
  inDir: string;
  /** The content folder the stored records are read from; default `config/run.json`'s `paths.content_dir` under `root`. */
  contentDir?: string;
  /** D: the special issue's date (`--date`; the push day). */
  stamp: Stamp;
  /** `--verify`: read every source page (a snapshot in `cache/snapshots/`, else taken now). Without it no page is read, and the checks that read one are skipped with a warning. */
  verify: boolean;
  /** Overrides `docs/reports/catchup/decided.md` (tests). */
  decidedFile?: string;
  /** The most the reading of the pages may take, ms (default `VERIFY_LIMIT_MS`); pages not started by then have no snapshot. Tests. */
  limitMs?: number;
  /** Tests: the GET (default fetchFeed(), which reads `UT_FIXTURE_FEEDS` when it is set) and the clock for a snapshot's `fetched_at`. */
  fetch?: typeof fetchFeed;
  now?: Clock;
  log?: (line: string) => void;
}

export interface VerifyResult {
  /** True when no issue is an error. */
  ok: boolean;
  issues: ValidationIssue[];
  folder: CatchUpFolder;
  /** The records the push would write; null when anything is an error. */
  records: CatchUpRecords | null;
  /** The snapshots read or taken, by `normalizeUrl()`. */
  snapshots: ReadonlyMap<string, Snapshot>;
  /** The content folder the stored records were read from (absolute). */
  contentDir: string;
  /** The config the run loaded. */
  config: LoadedConfig;
}

const errorsOf = (issues: readonly ValidationIssue[]): ValidationIssue[] => issues.filter((x) => x.severity === "error");

/**
 * The most `--verify` reads pages for: 77 minutes, the longest a `--dry-run --no-deadline` morning holds `logs/.lock` (SPEC §9.3), so that a run started
 * by 01:40 (the last start the hours allow) is over before 03:00 and never meets the morning's run. Pages not started in time have no snapshot, so
 * SEED_SOURCES fails them and the run exits 1.
 */
export const VERIFY_LIMIT_MS = 77 * MIN;

/** Every source URL of the files: the findings' and the Learn pieces', each once, in file order. */
export function pagesOf(folder: CatchUpFolder): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const urls = [...folder.findings.flatMap((f) => f.file.sources), ...folder.learn.flatMap((l) => l.piece.sources)].map((s) => s.url);
  for (const url of urls) {
    const key = normalizeUrl(url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(url);
  }
  return out;
}

/**
 * `--verify` (SPEC §12.7 "Validation"), in the spec's order: the shape of every file, the refs and what `decided.md` says, the finding rules in draft mode, the
 * page-text checks (with `verify`), the new records and CATCHUP_SPAN. Reads only; the records of a clean run come back for the dry run and the push to write.
 * Throws `InputError` for a catch-up folder that cannot be read.
 */
export async function verifyCatchUp(o: VerifyOptions): Promise<VerifyResult> {
  const config = loadConfig(path.join(o.root, "config"));
  const log = o.log ?? (() => {});
  const inDir = path.resolve(o.root, o.inDir);
  const contentDir = path.resolve(o.root, o.contentDir ?? config.run.paths.content_dir);
  const stamp = o.stamp;
  const issues: ValidationIssue[] = [];
  const empty: CatchUpFolder = { findings: [], learn: [], issue: null };
  const stop = (folder: CatchUpFolder, snapshots: ReadonlyMap<string, Snapshot> = new Map()): VerifyResult =>
    ({ ok: errorsOf(issues).length === 0, issues, folder, records: null, snapshots, contentDir, config });

  // (a) Shape and invisible characters.
  const read = readCatchUpFiles(inDir);
  issues.push(...read.issues);
  const decided = readDecided(o.root, o.decidedFile);
  issues.push(...decided.issues);
  // A file that did not load is missing from the order that gives ids, so every check that reads another file would be wrong: its own issue is the one to fix first.
  if (read.issues.length > 0 || decided.decided === null || decided.issues.length > 0) return stop(read.issues.length > 0 ? empty : read.folder);
  const folder = read.folder;

  if (!isValidDate(stamp.date)) {
    issues.push(error("SCHEMA", "(date)", `${stamp.date} is not a date; --date is a calendar date.`));
    return stop(folder);
  }
  const stored = readStored(contentDir);
  if (stored.issueIds.includes(CATCHUP_ISSUE_ID)) {
    issues.push(error("SCHEMA", `issues/${CATCHUP_ISSUE_ID}.json`, `The content folder already holds the special issue ${CATCHUP_ISSUE_ID}; the catch-up publishes once.`,
      "A mistake in a published record is put right by a correction (SPEC §4.10), never by writing the catch-up again."));
    return stop(folder);
  }

  // (b) Refs and what decided.md says.
  issues.push(...structureIssues(folder, decided.decided, stored));
  const metrics = newestMetrics(contentDir, stamp.date);
  if (metrics === null) {
    issues.push(error("SCHEMA", "(metrics)", `The content folder holds no metrics file dated on or before ${stamp.date}, so the special issue has no trend file to name (SPEC §4.16).`,
      "A morning's run writes content/metrics/D.json; run it, or use the date of a later push."));
  } else if (metrics.dataCutoff > lastSunday(dataCutoffFor(stamp.date))) {
    issues.push(error("SCHEMA", `${metrics.file}: data_cutoff`, `The newest metrics file's data_cutoff ${metrics.dataCutoff} is later than the newest Sunday on or before ${stamp.date} minus 2 days.`));
  }
  if (errorsOf(issues).length > 0 || metrics === null) return stop(folder);

  const plan = planIds(folder, stored.findings.map((f) => f.id));
  const learnIds = planLearnIds(folder.learn, stored.learnIds);

  // (d, first half) The pages: a snapshot in cache/snapshots/ is read, the rest are taken in rounds until each has been started.
  const snapshots = new Map<string, Snapshot>();
  const resolved: Record<string, string> = {};
  if (o.verify) {
    const missing: string[] = [];
    for (const url of pagesOf(folder)) {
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
      "Run it with --verify on Kobol before the catch-up is written to content/."));
  }
  const snapshotOf = (url: string): Snapshot | undefined => snapshots.get(normalizeUrl(url));

  // The findings as the push would build them, so each file is judged against the files before it (and every stored finding).
  const byStem = new Map(folder.findings.map((f) => [f.stem, f]));
  const built: Finding[] = [];
  const termsBefore: Term[] = [...stored.terms];
  const fieldOfId = (id: string): FieldId | null => [...built, ...stored.findings].find((f) => f.id === id)?.field ?? null;
  const termPlan = planTerms(folder, plan, learnIds, stored.terms, stamp.date, (id) => {
    const stem = stemOfId(plan, id);
    return stem !== null ? (byStem.get(stem)?.file.field ?? null) : fieldOfId(id);
  });
  issues.push(...termPlan.issues);

  // A term that planTerms() has told is told once: the draft rules' own test of a term another file already defined reads the frame date, which moves with the
  // weekday, so planTerms()'s verdict stands whatever the day, and the same path is not told again by the draft rules or by the Learn pass.
  const told = new Set(termPlan.issues.map((x) => x.path));

  // (c, d) The finding rules in draft mode, in the order the ids were given, each file seeing the terms and findings before it.
  for (const stem of plan.order) {
    const item = byStem.get(stem)!;
    const related = item.file.related.map((r) => resolveRef(r, plan.ids));
    let evidence: Judging["evidence"] = null;
    if (o.verify) {
      const unread = item.file.sources.flatMap((s, k) => (snapshotOf(s.url) === undefined ? [{ s, k }] : []));
      for (const { s, k } of unread) issues.push(noSnapshotIssue(item.name, `${item.name}: sources[${k}].url`, s));
      if (unread.length === 0) evidence = buildEvidence({ snapshots: item.file.sources.flatMap((s) => snapshotOf(s.url) ?? []), resolved });
      else issues.push(warning("INPUT_MISSING", item.name, `${item.name}: the page-text checks were skipped, since ${unread.length === 1 ? "a source has" : "some sources have"} no snapshot.`));
    }
    issues.push(...judgeCatchUpFinding(item, {
      config, date: stamp.date, evidence, related,
      stored: { findings: [...stored.findings, ...built], corrections: stored.corrections, terms: termsBefore },
    }).filter((x) => !(x.code === "TERM_DEFINED" && told.has(x.path))));
    issues.push(...spanIssues(item.file, stamp.date).map((x) => ({ ...x, path: `${item.name}: ${x.path}` })));
    try {
      built.push(catchUpFindingOf(item, plan.ids.get(stem)!, related, stamp, config));
    } catch (e) {
      if (!(e instanceof ZodError)) throw e;
      for (const x of schemaIssues(e)) issues.push(inFile(item.name, { ...x, message: `${item.name} does not make a finding: ${x.message}` }));
    }
    for (const t of termPlan.terms.filter((x) => x.first_finding === plan.ids.get(stem))) termsBefore.push(t);
  }

  // The Learn pieces' own sources and terms, which the draft rules do not read (SPEC §4.12 "The new records under the other codes").
  issues.push(...learnSourceIssues(folder.learn, config, { verify: o.verify, snapshotOf, resolved }));
  issues.push(...learnTermIssues(folder.learn, config, stored.terms, termPlan.terms).filter((x) => !told.has(x.path)));
  if (errorsOf(issues).length > 0) return stop(folder, snapshots);

  // (e) The new records, with the ids the push would give.
  const hashes = snapshotHashes([...snapshots.values()]);
  const built2 = buildCatchUpRecords({ folder, config, stored, stamp, metrics, hashes });
  issues.push(...built2.issues);
  if (built2.records === null) return stop(folder, snapshots);
  issues.push(...newRecordIssues(built2.records, stored, config));
  if (errorsOf(issues).length > 0) return stop(folder, snapshots);
  return { ok: true, issues, folder, records: built2.records, snapshots, contentDir, config };
}

/** Counts for a summary line: the number of words of the special issue's own text and of every Learn text (for the report). */
export function wordCounts(records: Pick<CatchUpRecords, "issue" | "learn">): { issue: number; learn: number } {
  return {
    issue: records.issue.computed.word_count,
    learn: records.learn.reduce((n, p) => n + countWords(p.text.en), 0),
  };
}
