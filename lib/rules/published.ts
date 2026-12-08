// The published-mode rules that read stored records against each other (SPEC §4.12): XREF, LANG_PARITY and FILE_LAYOUT. Every
// other rule judges one string, one finding or one brief. These three judge how the records name each other, which strings of
// a bilingual edition have Chinese, and where the files lie, so each reads everything a published-mode run was given: the
// brief, the findings, the glossary, the corrections and the reports and, in `validateAll()`'s run over a whole folder, the
// folder's own facts (`PublishedFolder`, types.ts: every file found, every brief or day file, every issue and Learn piece, the
// archive index, the terms hidden for their name). A run for one brief (`validatePublished()`) has no folder: the rules then judge what they were given alone and skip what
// needs the rest (an edition other than the brief's, the file list, the archive index).
//
// XREF covers these references. A brief's finding ids (lead, story, items, rung changes, deep dive, review, the finding of a
// correction line, the finding of a report line) name a finding that exists; a brief's correction and report lines name stored
// records that exist, for the same target; a correction line's edition and term exist. Each finding's `briefs` lists every
// brief that shows it (its story, items or deep dive) and only editions that name it (SPEC §4.6); its `related` ids and its
// `terms` exist. A glossary term's `first_finding` exists. A stored correction names a finding, edition or term that exists and,
// when it answers a report, a report that exists; a report names a finding that exists and, when decided with a correction, a
// correction that exists; correction ids and report ids run C-0001, C-0002 and R-0001, R-0002 in file order. The path of each
// `removed` correction holds REMOVED_TEXT in the record it names (SPEC §4.12 "Removed text"; `removalProblem()`, lib/rules/strings.ts, the one
// definition of a removed string, which every other rule's skip reads too). The archive index lists exactly the
// stored briefs, each with its edition and publish time, and each ref in it names a finding or an edition that exists.
// From R1 (SPEC §4.12, the XREF row and "The new records under the other codes") it also reads the issues and Learn pieces of a whole folder: an issue's
// finding ids, Learn piece and metrics file exist, a weekly issue has a brief or day file of its own date that shows or names each
// development, each `catch_up` finding is a development of exactly one special issue, a Learn piece's `based_on` ids exist and its
// `first_used` is the date of the earliest issue naming it, a term's `first_learn` and a correction's `issue_id` and `learn_id` name
// stored records, the archive index lists exactly the stored briefs, issues and Learn pieces, and no old-format brief is dated after
// the earliest day file. On a run
// over the whole folder each stored brief also has the files it points at: its metrics file (`pace.metrics_file`, unless its Pace
// status is "missing") and its day's status file. XREF does not check that a term's `first_date`, a correction's `date` or a
// report's `resolved_on` is a stored edition, that a correction's `report_id` and the report's `correction_id` name each other, or
// the archive index's `finding_count` and `corrected`.
//
// LANG_PARITY follows its row word for word: in a brief with `languages.zh` true, a non-null `zh` on each `L10n` of the brief's
// own, on the `after` of each correction it lists, on the title of each finding it names, on the explainer, figure alt and terms
// of each finding it first published (a term hidden for its own name, SPEC §8.9, excepted), and on each rung note recorded on
// its date in a finding it names. Every one is fixed once published, so an English-only edition later never fails an older brief.
//
// FILE_LAYOUT allows only the paths of SPEC §3 under the content folder: a stray path, a dated file without a real date in its
// name, a finding file not named by its id, a link or a folder that could not be read as a file.
//
// Cyber's lib/validate.ts at the fork commit 3ced1fb, adapted: its `FILE_UNEXPECTED` layout check and its cross-file reference
// checks (the briefs' item ids, the archive index, the sequential correction ids) are the pattern; the references, the
// bilingual check and the removed-text check are this project's. Every function here is pure.

import { addDays, inRange, isValidDate, weekday } from "../dates";
import { isDayFile, type Brief } from "../schema/brief";
import { ID_PATTERNS, ISSUE_ID_MAX, TERM_ID_MAX } from "../schema/common";
import type { Finding } from "../schema/finding";
import type { Term } from "../schema/glossary";
import type { Issue } from "../schema/issue";
import type { LearnPiece } from "../schema/learn";
import { REMOVED_TEXT } from "../vocab";
import { isPublished } from "./shared";
import { files, removalProblem } from "./strings";
import { defineRule, error, formatPath, plural, type PublishedInput, type Rule, type ValidationIssue } from "./types";

// ── The paths of SPEC §3 ─────────────────────────────────────────────────────────────────────────

export type ContentKind =
  | "brief" | "finding" | "issue" | "learn" | "metrics" | "inputs" | "status" | "pace" | "glossary" | "corrections" | "reports" | "archive";

/** What a path under the content folder is: the kind of file, and the date or finding id in its name (null for a file of one fixed name). */
export interface ContentPath {
  readonly kind: ContentKind;
  readonly key: string | null;
}

export const ARCHIVE_FILE = "archive-index.json";

const FIXED_FILES: Readonly<Record<string, ContentKind>> = {
  "state/pace-weekly.json": "pace",
  [files.glossary]: "glossary",
  [files.corrections]: "corrections",
  [files.reports]: "reports",
  [ARCHIVE_FILE]: "archive",
};

/** The folders whose files are named by a date; `metrics/inputs/` comes before `metrics/`, which it lies under. */
const DATED_DIRS: readonly { readonly prefix: string; readonly kind: ContentKind }[] = [
  { prefix: "metrics/inputs/", kind: "inputs" },
  { prefix: "briefs/", kind: "brief" },
  { prefix: "metrics/", kind: "metrics" },
  { prefix: "status/", kind: "status" },
];

const DATED_NAME = /^(\d{4}-\d{2}-\d{2})\.json$/;
const FINDINGS_DIR = "findings/";
const ISSUES_DIR = "issues/";
const LEARN_DIR = "learn/";
const DATED_ID = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Whether `id` names an issue file (SPEC §4.3): a real calendar date that is a Saturday (a weekly issue), or a special id (a year, a
 * hyphen and a word, never date-shaped) of at most `ISSUE_ID_MAX` characters.
 */
const isIssueFileId = (id: string): boolean =>
  DATED_ID.test(id) ? isValidDate(id) && weekday(id) === 6 : ID_PATTERNS.specialIssue.test(id) && id.length <= ISSUE_ID_MAX;

/** The kind and key of a path of SPEC §3 and §4.9 (`briefs/2026-11-24.json`, `findings/math-2026-0142.json`, `issues/2026-12-05.json`, `learn/what-is-a-preprint.json`, `glossary.json`), else null. */
export function classifyPath(rel: string): ContentPath | null {
  if (Object.hasOwn(FIXED_FILES, rel)) return { kind: FIXED_FILES[rel]!, key: null };
  for (const dir of DATED_DIRS) {
    if (!rel.startsWith(dir.prefix)) continue;
    const m = DATED_NAME.exec(rel.slice(dir.prefix.length));
    return m !== null && isValidDate(m[1]!) ? { kind: dir.kind, key: m[1]! } : null;
  }
  if (rel.startsWith(FINDINGS_DIR)) {
    const m = /^([^/]+)\.json$/.exec(rel.slice(FINDINGS_DIR.length));
    return m !== null && ID_PATTERNS.finding.test(m[1]!) ? { kind: "finding", key: m[1]! } : null;
  }
  if (rel.startsWith(ISSUES_DIR)) {
    const m = /^([^/]+)\.json$/.exec(rel.slice(ISSUES_DIR.length));
    return m !== null && isIssueFileId(m[1]!) ? { kind: "issue", key: m[1]! } : null;
  }
  if (rel.startsWith(LEARN_DIR)) {
    const m = /^([^/]+)\.json$/.exec(rel.slice(LEARN_DIR.length));
    return m !== null && ID_PATTERNS.learn.test(m[1]!) && m[1]!.length <= TERM_ID_MAX ? { kind: "learn", key: m[1]! } : null;
  }
  return null;
}

const LAYOUT_LIST = "briefs/, findings/, issues/, learn/, metrics/, metrics/inputs/, status/, state/pace-weekly.json, glossary.json, corrections.json, reports.json and archive-index.json";

/** Why a path that `classifyPath()` refuses is refused, and what to do. */
function layoutProblem(rel: string): { message: string; hint: string } {
  const dated = DATED_DIRS.find((d) => rel.startsWith(d.prefix) && !rel.slice(d.prefix.length).includes("/"));
  if (dated !== undefined) {
    return { message: `${rel} must be named YYYY-MM-DD.json with a real calendar date.`, hint: "Rename it to the date of its edition, or delete it." };
  }
  if (rel.startsWith(FINDINGS_DIR) && !rel.slice(FINDINGS_DIR.length).includes("/")) {
    return { message: `${rel} must be named by the finding's id, such as math-2026-0142.json.`, hint: "Rename it to the id the finding holds, or delete it." };
  }
  if (rel.startsWith(ISSUES_DIR) && !rel.slice(ISSUES_DIR.length).includes("/")) {
    return {
      message: `${rel} must be named by the issue's id: the date of a weekly issue (a Saturday), such as 2026-12-05.json, or a special issue's id, such as 2026-so-far.json.`,
      hint: "Rename it to the id the issue holds, or delete it.",
    };
  }
  if (rel.startsWith(LEARN_DIR) && !rel.slice(LEARN_DIR.length).includes("/")) {
    return {
      message: `${rel} must be named by the Learn piece's id (its English title in kebab case, at most ${TERM_ID_MAX} characters), such as what-is-a-preprint.json.`,
      hint: "Rename it to the id the piece holds, or delete it.",
    };
  }
  return {
    message: `${rel} is outside content/'s layout (${LAYOUT_LIST}).`,
    hint: "Delete it or move it out of the content folder; publish never stages it.",
  };
}

// ── What a brief names and shows ─────────────────────────────────────────────────────────────────

/** One finding id in a brief, with its path inside the brief (`lead[0].finding_ids[1]`, `story.finding_id`). */
export interface BriefRef {
  readonly id: string;
  readonly path: string;
}

/**
 * Every finding id a brief holds, in the order of SPEC §4.6's list of what a brief names: its lead, story, items, rung changes,
 * deep dive, review (the remarkable finding, the strongest-against findings, the fallen and the setbacks), the findings of its
 * correction lines and of its report lines.
 */
export function findingRefs(brief: Brief): BriefRef[] {
  const out: BriefRef[] = [];
  const add = (id: string, ...segments: (string | number)[]): void => {
    out.push({ id, path: formatPath(segments) });
  };
  if (isDayFile(brief)) {
    // A day file (SPEC §4.5) names its items, its rung changes, its Breaking finding, and the findings of its correction and report lines.
    brief.items.forEach((item, i) => add(item.finding_id, "items", i, "finding_id"));
    brief.rung_changes.forEach((change, i) => add(change.finding_id, "rung_changes", i, "finding_id"));
    if (brief.breaking !== null) add(brief.breaking, "breaking");
    brief.corrections.forEach((line, i) => {
      if (line.finding_id !== null) add(line.finding_id, "corrections", i, "finding_id");
    });
    brief.reports.forEach((line, i) => add(line.finding_id, "reports", i, "finding_id"));
    return out;
  }
  brief.lead.forEach((line, i) => line.finding_ids.forEach((id, j) => add(id, "lead", i, "finding_ids", j)));
  if (brief.story !== null) add(brief.story.finding_id, "story", "finding_id");
  brief.items.forEach((item, i) => add(item.finding_id, "items", i, "finding_id"));
  brief.rung_changes.forEach((change, i) => add(change.finding_id, "rung_changes", i, "finding_id"));
  if (brief.deep_dive !== null) add(brief.deep_dive.finding_id, "deep_dive", "finding_id");
  const review = brief.review;
  if (review !== null) {
    if (review.remarkable !== null) add(review.remarkable.finding_id, "review", "remarkable", "finding_id");
    review.strongest_against.finding_ids.forEach((id, i) => add(id, "review", "strongest_against", "finding_ids", i));
    review.fell.forEach((id, i) => add(id, "review", "fell", i));
    review.setbacks.forEach((id, i) => add(id, "review", "setbacks", i));
  }
  brief.corrections.forEach((line, i) => {
    if (line.finding_id !== null) add(line.finding_id, "corrections", i, "finding_id");
  });
  brief.reports.forEach((line, i) => add(line.finding_id, "reports", i, "finding_id"));
  return out;
}

/** The findings a brief names (SPEC §4.6), each once, in the order `findingRefs()` meets them. */
export function namedFindingIds(brief: Brief): string[] {
  return [...new Set(findingRefs(brief).map((ref) => ref.id))];
}

/**
 * The findings a brief shows as entries, each once with the first part that shows it: its story, its items and its deep dive. A
 * lead line, a rung change, the review, a correction line or a report line only points at a finding, so a finding listed in
 * `briefs` only because of those is not asked of XREF.
 */
export function shownFindingParts(brief: Brief): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  const add = (id: string, part: string): void => {
    if (!out.has(id)) out.set(id, part);
  };
  if (isDayFile(brief)) {
    for (const item of brief.items) add(item.finding_id, "its items");
    return out;
  }
  if (brief.story !== null) add(brief.story.finding_id, "its story");
  for (const item of brief.items) add(item.finding_id, "its items");
  if (brief.deep_dive !== null) add(brief.deep_dive.finding_id, "its deep dive");
  return out;
}

// ── The shape of an L10n ─────────────────────────────────────────────────────────────────────────

interface L10nShape {
  readonly en: string;
  readonly zh: string | null;
}

/** True for an `L10n` as stored: an object with exactly the keys `en` (text) and `zh` (text or null). Total: any value at all, null and undefined included, gives true or false. */
export function isL10nShape(value: unknown): value is L10nShape {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  const o = value as Record<string, unknown>;
  return keys.length === 2 && keys.includes("en") && keys.includes("zh") && typeof o.en === "string" && (o.zh === null || typeof o.zh === "string");
}

// ── XREF ─────────────────────────────────────────────────────────────────────────────────────────

const sequenceId = (prefix: "C" | "R", n: number): string => `${prefix}-${String(n).padStart(4, "0")}`;

/** The five keys that name what a correction is about (`hasOneTarget()`); a stored correction without the last two reads them null. */
interface Target {
  readonly finding_id: string | null;
  readonly edition_date: string | null;
  readonly term_id: string | null;
  readonly issue_id?: string | null;
  readonly learn_id?: string | null;
}

const describeTarget = (t: Target): string =>
  t.finding_id !== null ? `the finding ${t.finding_id}`
    : t.edition_date !== null ? `the edition ${t.edition_date}`
      : t.term_id !== null ? `the term ${t.term_id}`
        : (t.issue_id ?? null) !== null ? `the issue ${t.issue_id}` : `the Learn piece ${t.learn_id}`;

const sameTarget = (a: Target, b: Target): boolean =>
  a.finding_id === b.finding_id && a.edition_date === b.edition_date && a.term_id === b.term_id
  && (a.issue_id ?? null) === (b.issue_id ?? null) && (a.learn_id ?? null) === (b.learn_id ?? null);

/**
 * The files a stored brief points at beside the records it names, on a run over the whole folder (SPEC §3, §4.5, §8.7): the metrics
 * file of its Pace (`pace.metrics_file`) and the status file of its day. Publish commits the status file before any edition and the
 * metrics with the data-only edition, so every stored brief has both, a data-only one included. The one exception is a Pace whose
 * status is "missing", which has no metrics to point at (a version mismatch, `E_METRICS`, SPEC §8.2). A file that is there but does
 * not parse is the SCHEMA issue of its own file, as for any other record, and is not reported again here.
 */
function fileIssues(brief: Brief, hasFile: (path: string) => boolean): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const metrics = brief.pace.metrics_file;
  if (brief.pace.status !== "missing" && !hasFile(metrics)) {
    out.push(error("XREF", `${files.brief(brief.date)}: ${formatPath(["pace", "metrics_file"])}`,
      `${metrics} holds this edition's Pace numbers (status ${brief.pace.status}), but it does not exist.`,
      `Publish commits the day's metrics with the data-only edition. Restore ${metrics} from git history.`));
  }
  const status = `status/${brief.date}.json`;
  if (!hasFile(status)) {
    out.push(error("XREF", `${files.brief(brief.date)}: (status)`, `${status} is the status file of this edition's run, but it does not exist.`,
      `Publish writes the day's status file before any edition. Restore ${status} from git history.`));
  }
  return out;
}

function xrefIssues(input: PublishedInput): ValidationIssue[] {
  const { folder, findings, terms, corrections, reports } = input.published;
  const briefs = folder !== undefined ? folder.briefs : input.published.brief === null ? [] : [input.published.brief];
  const findingBy = new Map(findings.map((f) => [f.id, f]));
  const termBy = new Map(terms.map((t) => [t.id, t]));
  const correctionBy = new Map(corrections.map((c) => [c.id, c]));
  const reportBy = new Map(reports.map((r) => [r.id, r]));
  const briefBy = new Map(briefs.map((b) => [b.date, b]));
  const issueBy = new Map((folder?.issues ?? []).map((i) => [i.id, i]));
  const learnBy = new Map((folder?.learn ?? []).map((p) => [p.id, p]));
  const fileBy = new Map((folder?.files ?? []).map((f) => [f.path, f]));
  const namedBy = new Map(briefs.map((b) => [b.date, new Set(namedFindingIds(b))]));

  // What is known to be missing. A file that exists but did not parse holds records the run cannot see: its ids count as present,
  // and a whole file that did not parse (the glossary, the corrections, the reports) makes the checks that read it skip.
  const hasFile = (path: string): boolean => fileBy.get(path)?.regular === true;
  const unreadable = (path: string): boolean => fileBy.get(path)?.parsed === false;
  const findingMissing = (id: string): boolean => !findingBy.has(id) && !hasFile(files.finding(id));
  const termMissing = (id: string): boolean => !unreadable(files.glossary) && !termBy.has(id);
  const correctionMissing = (id: string): boolean => !unreadable(files.corrections) && !correctionBy.has(id);
  const reportMissing = (id: string): boolean => !unreadable(files.reports) && !reportBy.has(id);
  const editionMissing = (date: string): boolean => folder !== undefined && !briefBy.has(date) && !hasFile(files.brief(date));
  // A run for one brief holds no issue or Learn piece, so it cannot tell a missing one from one it was not given (as for an edition).
  const issueMissing = (id: string): boolean => folder !== undefined && !issueBy.has(id) && !hasFile(files.issue(id));
  const learnMissing = (id: string): boolean => folder !== undefined && !learnBy.has(id) && !hasFile(files.learn(id));

  const out: ValidationIssue[] = [];
  const add = (path: string, message: string, hint: string | null = null): void => {
    out.push(error("XREF", path, message, hint));
  };

  // A brief's references.
  for (const brief of briefs) {
    const at = (...segments: (string | number)[]): string => `${files.brief(brief.date)}: ${formatPath(segments)}`;
    if (folder !== undefined) out.push(...fileIssues(brief, hasFile));
    for (const ref of findingRefs(brief)) {
      if (findingMissing(ref.id)) {
        add(`${files.brief(brief.date)}: ${ref.path}`, `${ref.id} is named here, but findings/${ref.id}.json does not exist.`,
          "Publish writes a finding's file in the same commit as the brief that names it. Restore the file, or take the id out of the brief.");
      }
    }
    brief.corrections.forEach((line, i) => {
      if (line.edition_date !== null && editionMissing(line.edition_date)) {
        add(at("corrections", i, "edition_date"), `${line.id} names the edition ${line.edition_date}, but briefs/${line.edition_date}.json does not exist.`);
      }
      if (line.term_id !== null && termMissing(line.term_id)) {
        add(at("corrections", i, "term_id"), `${line.id} names the term ${line.term_id}, but glossary.json has no such term.`);
      }
      if ((line.issue_id ?? null) !== null && issueMissing(line.issue_id!)) {
        add(at("corrections", i, "issue_id"), `${line.id} names the issue ${line.issue_id}, but issues/${line.issue_id}.json does not exist.`);
      }
      if ((line.learn_id ?? null) !== null && learnMissing(line.learn_id!)) {
        add(at("corrections", i, "learn_id"), `${line.id} names the Learn piece ${line.learn_id}, but learn/${line.learn_id}.json does not exist.`);
      }
      const stored = correctionBy.get(line.id);
      if (stored === undefined) {
        if (correctionMissing(line.id)) {
          add(at("corrections", i, "id"), `${line.id} is listed here, but corrections.json has no such correction.`,
            "Publish files each correction in corrections.json as it lists it in the brief.");
        }
      } else if (!sameTarget(line, stored)) {
        add(at("corrections", i, "id"), `${line.id} is listed here for ${describeTarget(line)}, but corrections.json files it on ${describeTarget(stored)}.`);
      }
    });
    brief.reports.forEach((line, i) => {
      const stored = reportBy.get(line.id);
      if (stored === undefined) {
        if (reportMissing(line.id)) add(at("reports", i, "id"), `${line.id} is listed here, but reports.json has no such report.`);
      } else if (stored.finding_id !== line.finding_id) {
        add(at("reports", i, "id"), `${line.id} is listed here for ${line.finding_id}, but reports.json has it on ${stored.finding_id}.`);
      }
    });
    // Each finding the brief shows lists the brief.
    for (const [id, part] of shownFindingParts(brief)) {
      const finding = findingBy.get(id);
      if (finding !== undefined && !finding.briefs.includes(brief.date)) {
        add(`${files.finding(id)}: briefs`, `Its briefs list does not have ${brief.date}, but briefs/${brief.date}.json shows this finding in ${part}.`,
          "A finding lists every edition that reported it, oldest first (SPEC §4.4).");
      }
    }
  }

  // A finding's references.
  for (const finding of findings) {
    const at = (...segments: (string | number)[]): string => `${files.finding(finding.id)}: ${formatPath(segments)}`;
    finding.related.forEach((id, i) => {
      if (findingMissing(id)) add(at("related", i), `Names ${id} as related, but findings/${id}.json does not exist.`);
    });
    finding.terms.forEach((id, i) => {
      if (termMissing(id)) add(at("terms", i), `Lists the term ${id}, but glossary.json has no such term.`);
    });
    finding.briefs.forEach((date, i) => {
      const brief = briefBy.get(date);
      if (brief === undefined) {
        if (editionMissing(date)) add(at("briefs", i), `Lists ${date}, but briefs/${date}.json does not exist.`);
      } else if (!namedBy.get(date)!.has(finding.id)) {
        add(at("briefs", i), `Lists ${date}, but briefs/${date}.json does not name this finding.`,
          "A finding lists only the editions that reported it (SPEC §4.4, §4.6).");
      }
    });
  }

  // A glossary term's first finding.
  terms.forEach((term, i) => {
    if (term.first_finding !== null && findingMissing(term.first_finding)) {
      add(`${files.glossary}: ${formatPath(["terms", i, "first_finding"])}`, `Names ${term.first_finding} as the finding that first used it, but findings/${term.first_finding}.json does not exist.`);
    }
    if (term.first_learn !== null && learnMissing(term.first_learn)) {
      add(`${files.glossary}: ${formatPath(["terms", i, "first_learn"])}`, `Names ${term.first_learn} as the Learn piece that first defined it, but learn/${term.first_learn}.json does not exist.`);
    }
  });

  // Stored corrections.
  corrections.forEach((c, i) => {
    const at = (...segments: (string | number)[]): string => `${files.corrections}: ${formatPath(["corrections", i, ...segments])}`;
    if (c.finding_id !== null && findingMissing(c.finding_id)) add(at("finding_id"), `${c.id} names ${c.finding_id}, but findings/${c.finding_id}.json does not exist.`);
    if (c.edition_date !== null && editionMissing(c.edition_date)) add(at("edition_date"), `${c.id} names the edition ${c.edition_date}, but briefs/${c.edition_date}.json does not exist.`);
    if (c.term_id !== null && termMissing(c.term_id)) add(at("term_id"), `${c.id} names the term ${c.term_id}, but glossary.json has no such term.`);
    if ((c.issue_id ?? null) !== null && issueMissing(c.issue_id!)) add(at("issue_id"), `${c.id} names the issue ${c.issue_id}, but issues/${c.issue_id}.json does not exist.`);
    if ((c.learn_id ?? null) !== null && learnMissing(c.learn_id!)) add(at("learn_id"), `${c.id} names the Learn piece ${c.learn_id}, but learn/${c.learn_id}.json does not exist.`);
    if (c.report_id !== null && reportMissing(c.report_id)) add(at("report_id"), `${c.id} answers ${c.report_id}, but reports.json has no such report.`);
    if (c.type === "removed") {
      const record: Finding | Brief | Term | Issue | LearnPiece | undefined = c.finding_id !== null ? findingBy.get(c.finding_id)
        : c.edition_date !== null ? briefBy.get(c.edition_date) : c.term_id !== null ? termBy.get(c.term_id)
          : (c.issue_id ?? null) !== null ? issueBy.get(c.issue_id!) : (c.learn_id ?? null) !== null ? learnBy.get(c.learn_id!) : undefined;
      const problem = record === undefined ? null : removalProblem(record, c.path);
      if (problem !== null) {
        const where = c.finding_id !== null ? files.finding(c.finding_id) : c.edition_date !== null ? files.brief(c.edition_date)
          : c.term_id !== null ? `the term ${c.term_id}` : (c.issue_id ?? null) !== null ? files.issue(c.issue_id!) : files.learn(c.learn_id!);
        add(at("path"), problem === "missing"
          ? `${c.id} removes ${c.path} in ${where}, but the record has no value at that path.`
          : `${c.id} removes ${c.path} in ${where}, but the record still holds other text there; a removal rewrites the text with "${REMOVED_TEXT.en}".`,
        "Apply the removal to the record, or correct the path; the removed text is never copied into a message.");
      }
    }
  });
  out.push(...sequenceIssues(corrections, files.corrections, "corrections", "C"));

  // Stored reports.
  reports.forEach((r, i) => {
    const at = (...segments: (string | number)[]): string => `${files.reports}: ${formatPath(["reports", i, ...segments])}`;
    if (findingMissing(r.finding_id)) add(at("finding_id"), `${r.id} is about ${r.finding_id}, but findings/${r.finding_id}.json does not exist.`);
    if (r.correction_id !== null && correctionMissing(r.correction_id)) add(at("correction_id"), `${r.id} names ${r.correction_id}, but corrections.json has no such correction.`);
  });
  out.push(...sequenceIssues(reports, files.reports, "reports", "R"));

  if (folder !== undefined) {
    out.push(...issueIssues(input, { findingMissing, learnMissing, hasFile, findingBy }));
    out.push(...archiveIssues(input, briefBy, findingMissing, editionMissing, learnMissing));
  }
  return out;
}

/** What `issueIssues()` asks of `xrefIssues()`'s view of the folder. */
interface IssueLookups {
  readonly findingMissing: (id: string) => boolean;
  readonly learnMissing: (id: string) => boolean;
  readonly hasFile: (path: string) => boolean;
  readonly findingBy: ReadonlyMap<string, Finding>;
}

/**
 * XREF's checks of the new records on a run over a whole folder (SPEC §4.12, the XREF row and "The new records under the other codes"): an issue's
 * references, the weekly issue's own day and the days it covers, the catch-up findings against the special issues, a Learn piece's
 * references and its `first_used`, and the order of the formats. Each reports at the path that holds the fault.
 */
function issueIssues(input: PublishedInput, lookup: IssueLookups): ValidationIssue[] {
  const folder = input.published.folder!;
  const { findingMissing, learnMissing, hasFile, findingBy } = lookup;
  const out: ValidationIssue[] = [];
  const add = (path: string, message: string, hint: string | null = null): void => {
    out.push(error("XREF", path, message, hint));
  };
  const briefBy = new Map(folder.briefs.map((b) => [b.date, b]));
  const unreadableBrief = (date: string): boolean => folder.files.some((f) => f.path === files.brief(date) && f.regular && !f.parsed);

  for (const issue of folder.issues) {
    const at = (...segments: (string | number)[]): string => `${files.issue(issue.id)}: ${formatPath(segments)}`;
    const weekly = issue.format === "weekly";
    const missing = (id: string, path: string, what: string): void => {
      if (findingMissing(id)) add(path, `${id} is named as ${what}, but findings/${id}.json does not exist.`, "Restore the finding's file, or correct the issue's id.");
    };
    issue.developments.forEach((d, i) => missing(d.finding_id, at("developments", i, "finding_id"), "a development"));
    issue.ladder.forEach((m, i) => missing(m.finding_id, at("ladder", i, "finding_id"), "a rung move"));
    issue.waiting.forEach((id, i) => missing(id, at("waiting", i), "a waiting claim"));
    issue.didnt_hold.forEach((d, i) => missing(d.finding_id, at("didnt_hold", i, "finding_id"), "what did not hold"));
    if (issue.learn !== null && learnMissing(issue.learn)) {
      add(at("learn"), `Names the Learn piece ${issue.learn}, but learn/${issue.learn}.json does not exist.`, "Restore the piece's file, or correct the issue's learn.");
    }
    if (!hasFile(issue.trend.metrics_file)) {
      add(at("trend", "metrics_file"), `${issue.trend.metrics_file} holds this issue's figures, but it does not exist.`, `Restore ${issue.trend.metrics_file} from git history.`);
    }

    if (weekly) {
      const own = briefBy.get(issue.date);
      if (own === undefined && !hasFile(files.brief(issue.date))) {
        add(at("date"), `A weekly issue is published on the morning of its date, but briefs/${issue.date}.json does not exist.`,
          "Publish writes the day's brief or day file before the issue. Restore it from git history.");
      }
      // Each development's finding is shown, or named in `rung_changes`, by a brief or day file dated in `covers`. A window with a
      // brief that did not parse holds records the run cannot see, so the check waits for that file's own SCHEMA issue.
      let blind = false;
      for (let day = issue.covers.from; day <= issue.covers.to && !blind; day = addDays(day, 1)) blind = unreadableBrief(day);
      if (!blind) {
        const window = folder.briefs.filter((b) => inRange(b.date, issue.covers.from, issue.covers.to));
        const reached = new Set<string>();
        for (const b of window) {
          for (const id of shownFindingParts(b).keys()) reached.add(id);
          for (const change of b.rung_changes) reached.add(change.finding_id);
        }
        issue.developments.forEach((d, i) => {
          if (!findingMissing(d.finding_id) && !reached.has(d.finding_id)) {
            add(at("developments", i, "finding_id"),
              `${d.finding_id} is a development, but no brief or day file dated ${issue.covers.from} to ${issue.covers.to} shows it or names it in rung_changes.`,
              "A weekly issue ranks only the week's findings: the ones its days showed or moved on the ladder.");
          }
        });
      }
    } else {
      issue.developments.forEach((d, i) => {
        const finding = findingBy.get(d.finding_id);
        if (finding !== undefined && !finding.catch_up) {
          add(at("developments", i, "finding_id"), `${d.finding_id} is a development of a special issue, but it is no catch_up finding.`,
            "A special issue lists the findings the catch-up published, and only those.");
        }
      });
    }
  }

  // Each catch_up finding is a development of exactly one special issue.
  const specials = folder.issues.filter((i) => i.format === "special");
  for (const finding of findingBy.values()) {
    if (!finding.catch_up) continue;
    const naming = specials.filter((i) => i.developments.some((d) => d.finding_id === finding.id));
    if (naming.length === 0) {
      add(`${files.finding(finding.id)}: catch_up`, `This catch-up finding is a development of no special issue.`, "The catch-up publishes each finding with the special issue that lists it.");
    } else if (naming.length > 1) {
      add(`${files.finding(finding.id)}: catch_up`, `This catch-up finding is a development of ${naming.length} special issues (${naming.map((i) => i.id).join(", ")}); it belongs to exactly one.`);
    }
  }

  // A Learn piece's references and its first use.
  const unreadableIssue = folder.files.some((f) => f.path.startsWith("issues/") && f.regular && !f.parsed);
  const earliest = new Map<string, string>();
  for (const issue of folder.issues) {
    if (issue.learn === null) continue;
    const date = earliest.get(issue.learn);
    if (date === undefined || issue.date < date) earliest.set(issue.learn, issue.date);
  }
  for (const piece of folder.learn) {
    const at = (...segments: (string | number)[]): string => `${files.learn(piece.id)}: ${formatPath(segments)}`;
    piece.based_on.forEach((id, i) => {
      if (findingMissing(id)) add(at("based_on", i), `Is based on ${id}, but findings/${id}.json does not exist.`);
    });
    const first = earliest.get(piece.id) ?? null;
    // An issue file that did not parse may be the one that names the piece: its own SCHEMA error stands, and no second one is added here.
    if (piece.first_used !== first && !unreadableIssue) {
      add(at("first_used"),
        first === null ? `first_used is ${piece.first_used}, but no stored issue names this piece.` : `first_used is ${piece.first_used ?? "null"}, but the earliest issue that names this piece is dated ${first}.`,
        "first_used is the date of the earliest stored issue whose learn names the piece, or null.");
    }
  }

  // No brief of an old format is dated after the earliest day file.
  const days = folder.briefs.filter(isDayFile).map((b) => b.date).sort();
  if (days.length > 0) {
    for (const b of folder.briefs) {
      if (!isDayFile(b) && b.date > days[0]!) {
        add(`${files.brief(b.date)}: format`, `This brief is in the format ${b.format}, but it is dated after ${days[0]}, the earliest day file.`,
          "From the first day file on, every edition is a day file (SPEC §4.5).");
      }
    }
  }
  return out;
}

/** Correction ids and report ids run C-0001, C-0002 and R-0001, R-0002 in file order: a repeat is reported where it recurs, a gap or a reordering once. */
function sequenceIssues(
  items: readonly { readonly id: string }[], file: string, key: "corrections" | "reports", prefix: "C" | "R",
): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const first = new Map<string, number>();
  let outOfOrder = false;
  items.forEach((item, i) => {
    const path = `${file}: ${formatPath([key, i, "id"])}`;
    const earlier = first.get(item.id);
    if (earlier !== undefined) {
      out.push(error("XREF", path, `${item.id} is used twice (also at ${key}[${earlier}]); ids are unique.`));
      return;
    }
    first.set(item.id, i);
    const expected = sequenceId(prefix, i + 1);
    if (item.id !== expected && !outOfOrder) {
      outOfOrder = true;
      out.push(error("XREF", path, `${item.id} stands where ${expected} is due; ids run ${sequenceId(prefix, 1)}, ${sequenceId(prefix, 2)} and on in file order, with no gap and no repeat.`));
    }
  });
  return out;
}

const BRIEF_REF = /^(\d{4}-\d{2}-\d{2})\/brief$/;
const LEARN_REF = /^learn\/([a-z0-9]+(?:-[a-z0-9]+)*)$/;

/** The archive index against the briefs: its editions are the stored briefs, newest first, and its refs name findings and editions that exist. */
function archiveIssues(
  input: PublishedInput, briefBy: ReadonlyMap<string, Brief>, findingMissing: (id: string) => boolean, editionMissing: (date: string) => boolean,
  learnMissing: (id: string) => boolean,
): ValidationIssue[] {
  const folder = input.published.folder!;
  const out: ValidationIssue[] = [];
  const add = (path: string, message: string, hint: string | null = null): void => {
    out.push(error("XREF", `${ARCHIVE_FILE}: ${path}`, message, hint));
  };
  const archive = folder.archive;
  if (archive === null) {
    const counts = [
      folder.briefs.length > 0 ? plural(folder.briefs.length, "brief") : null,
      folder.issues.length > 0 ? plural(folder.issues.length, "issue") : null,
      folder.learn.length > 0 ? plural(folder.learn.length, "Learn piece") : null,
    ].filter((c): c is string => c !== null);
    if (!folder.files.some((f) => f.path === ARCHIVE_FILE) && counts.length > 0) {
      const total = folder.briefs.length + folder.issues.length + folder.learn.length;
      add("(file)", `${ARCHIVE_FILE} is missing but ${counts.join(" and ")} ${total === 1 ? "exists" : "exist"}.`,
        "Publish writes archive-index.json with every edition, issue and Learn piece.");
    }
    return out;
  }
  const listed = new Set<string>();
  archive.editions.forEach((edition, i) => {
    listed.add(edition.date);
    const brief = briefBy.get(edition.date);
    if (brief === undefined) {
      if (editionMissing(edition.date)) add(formatPath(["editions", i, "date"]), `${edition.date} is listed, but briefs/${edition.date}.json does not exist.`);
      return;
    }
    if (edition.edition !== brief.edition) {
      add(formatPath(["editions", i, "edition"]), `${edition.date} is listed as ${edition.edition}, but briefs/${edition.date}.json is a ${brief.edition} edition.`);
    }
    if (Date.parse(edition.published_at) !== Date.parse(brief.published_at)) {
      add(formatPath(["editions", i, "published_at"]), `${edition.date} is listed as published at ${edition.published_at}, but briefs/${edition.date}.json says ${brief.published_at}.`);
    }
  });
  for (const brief of folder.briefs) {
    if (!listed.has(brief.date)) {
      add("editions", `briefs/${brief.date}.json is not listed.`, "Publish adds every edition to archive-index.json.");
    }
  }
  // The issues and Learn pieces: exactly the stored ones (SPEC §4.10 "The archive index"). A file that did not parse is not missing.
  const storedIssues = new Set(folder.issues.map((i) => i.id));
  const listedIssues = new Set<string>();
  // A stored correction names an issue or a Learn piece by `issue_id` or `learn_id`: its entry says `corrected` (SPEC §4.10).
  const correctedIssues = new Set(input.published.corrections.flatMap((c) => ((c.issue_id ?? null) === null ? [] : [c.issue_id!])));
  const correctedLearn = new Set(input.published.corrections.flatMap((c) => ((c.learn_id ?? null) === null ? [] : [c.learn_id!])));
  const storedIssueBy = new Map(folder.issues.map((i) => [i.id, i]));
  archive.issues.forEach((entry, i) => {
    listedIssues.add(entry.id);
    const issue = storedIssueBy.get(entry.id);
    if (issue === undefined) {
      if (!folder.files.some((f) => f.path === files.issue(entry.id) && f.regular)) {
        add(formatPath(["issues", i, "id"]), `${entry.id} is listed, but issues/${entry.id}.json does not exist.`);
      }
      return;
    }
    const wrong = (key: string, listedValue: unknown, storedValue: unknown): void => {
      add(formatPath(["issues", i, key]), `${entry.id} is listed with ${key} ${String(listedValue)}, but issues/${entry.id}.json has ${String(storedValue)}.`);
    };
    if (entry.format !== issue.format) wrong("format", entry.format, issue.format);
    if (entry.date !== issue.date) wrong("date", entry.date, issue.date);
    if (Date.parse(entry.published_at) !== Date.parse(issue.published_at)) wrong("published_at", entry.published_at, issue.published_at);
    if (entry.development_count !== issue.developments.length) wrong("development_count", entry.development_count, issue.developments.length);
    if (entry.corrected !== correctedIssues.has(issue.id)) wrong("corrected", entry.corrected, correctedIssues.has(issue.id));
  });
  for (const issue of folder.issues) {
    if (!listedIssues.has(issue.id)) add("issues", `issues/${issue.id}.json is not listed.`, "Publish adds every issue to archive-index.json.");
  }
  const listedLearn = new Set<string>();
  const storedLearnBy = new Map(folder.learn.map((p) => [p.id, p]));
  archive.learn.forEach((entry, i) => {
    listedLearn.add(entry.id);
    const piece = storedLearnBy.get(entry.id);
    if (piece === undefined) {
      if (learnMissing(entry.id)) add(formatPath(["learn", i, "id"]), `${entry.id} is listed, but learn/${entry.id}.json does not exist.`);
      return;
    }
    const wrong = (key: string, listedValue: unknown, storedValue: unknown): void => {
      add(formatPath(["learn", i, key]), `${entry.id} is listed with ${key} ${String(listedValue)}, but learn/${entry.id}.json has ${String(storedValue)}.`);
    };
    if (entry.kind !== piece.kind) wrong("kind", entry.kind, piece.kind);
    if (entry.published !== piece.published) wrong("published", entry.published, piece.published);
    if (entry.first_used !== piece.first_used) wrong("first_used", entry.first_used, piece.first_used);
    if (entry.corrected !== correctedLearn.has(piece.id)) wrong("corrected", entry.corrected, correctedLearn.has(piece.id));
  });
  for (const piece of folder.learn) {
    if (!listedLearn.has(piece.id)) add("learn", `learn/${piece.id}.json is not listed.`, "Publish adds every Learn piece to archive-index.json.");
  }
  for (const [url, entry] of Object.entries(archive.urls)) {
    entry.refs.forEach((ref, i) => {
      const path = formatPath(["urls", url, "refs", i]);
      const edition = BRIEF_REF.exec(ref);
      const piece = LEARN_REF.exec(ref);
      if (piece !== null) {
        if (learnMissing(piece[1]!)) add(path, `${ref} names a Learn piece's own source, but learn/${piece[1]}.json does not exist.`);
      } else if (edition !== null) {
        if (editionMissing(edition[1]!)) add(path, `${ref} names the brief-level text of ${edition[1]}, but briefs/${edition[1]}.json does not exist.`);
      } else if (findingMissing(ref)) {
        add(path, `${ref} is cited here, but findings/${ref}.json does not exist.`);
      }
    });
  }
  return out;
}

// ── LANG_PARITY ──────────────────────────────────────────────────────────────────────────────────

/** The path (with the language) of each `L10n` inside `value` whose `zh` is null, in document order. */
function nullZhPaths(value: unknown, segments: readonly (string | number)[] = []): (string | number)[][] {
  if (Array.isArray(value)) return value.flatMap((item, i) => nullZhPaths(item, [...segments, i]));
  if (typeof value !== "object" || value === null) return [];
  if (isL10nShape(value)) return value.zh === null ? [[...segments, "zh"]] : [];
  return Object.entries(value).flatMap(([key, inner]) => nullZhPaths(inner, [...segments, key]));
}

/**
 * An issue in both languages (`languages.zh` true) has a Chinese string on each `L10n` of its own: the week, each development, the
 * trend note, each `didnt_hold` entry and the notice (SPEC §4.12 "The new records under the other codes"). A Learn piece has no
 * `languages` and so no parity check until the Chinese pass (P6) gives it one.
 */
function issueLangParity(issues: readonly Issue[]): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  for (const issue of issues) {
    if (!issue.languages.zh) continue;
    for (const segments of nullZhPaths(issue)) {
      out.push(error("LANG_PARITY", `${files.issue(issue.id)}: ${formatPath(segments)}`,
        `issues/${issue.id}.json is in both languages (languages.zh is true), so ${formatPath(segments.slice(0, -1))} needs a Chinese string.`,
        "An issue in both languages has Chinese for each of these strings; the Chinese pass writes it before publish. Without it the issue is published English-only, with languages.zh false."));
    }
  }
  return out;
}

function langParityIssues(input: PublishedInput): ValidationIssue[] {
  const { folder, findings, terms, corrections } = input.published;
  const issuesOut = issueLangParity(folder?.issues ?? []);
  const briefs = folder !== undefined ? folder.briefs : input.published.brief === null ? [] : [input.published.brief];
  const hidden = folder?.hiddenTerms ?? new Set<string>();
  const findingBy = new Map(findings.map((f) => [f.id, f]));
  const termIndex = new Map(terms.map((t, i) => [t.id, i]));
  const correctionIndex = new Map(corrections.map((c, i) => [c.id, i]));
  const out: ValidationIssue[] = [...issuesOut];

  for (const brief of briefs) {
    if (!brief.languages.zh) continue;
    const date = brief.date;
    const both = `briefs/${date}.json is in both languages (languages.zh is true), so `;
    const hint = "An edition in both languages has Chinese for each of these strings; the Chinese pass writes it before publish (SPEC §4.6). Without it the edition is published English-only, with languages.zh false.";
    const add = (path: string, message: string): void => {
      out.push(error("LANG_PARITY", path, message, hint));
    };

    // Each `L10n` of the brief's own.
    for (const segments of nullZhPaths(brief)) {
      add(`${files.brief(date)}: ${formatPath(segments)}`, `${both}${formatPath(segments.slice(0, -1))} needs a Chinese string.`);
    }
    // The `after` of each correction it lists.
    for (const line of brief.corrections) {
      const i = correctionIndex.get(line.id);
      if (i !== undefined && corrections[i]!.after.zh === null) {
        add(`${files.corrections}: ${formatPath(["corrections", i, "after", "zh"])}`, `${both}the after text of ${line.id}, which it lists, needs a Chinese string.`);
      }
    }
    // The title of each finding it names, and each rung note recorded on its date.
    for (const id of namedFindingIds(brief)) {
      const finding = findingBy.get(id);
      if (finding === undefined) continue;
      if (finding.title.zh === null) add(`${files.finding(id)}: ${formatPath(["title", "zh"])}`, `${both}the title of ${id}, which it names, needs a Chinese string.`);
      finding.rung_history.forEach((entry, i) => {
        if (entry.recorded === date && entry.note !== null && entry.note.zh === null) {
          add(`${files.finding(id)}: ${formatPath(["rung_history", i, "note", "zh"])}`, `${both}the rung note of ${id} recorded on ${date} needs a Chinese string.`);
        }
      });
    }
    // The explainer, figure alt text and terms of each finding it first published.
    for (const finding of findings) {
      if (finding.first_brief !== date) continue;
      const own = (segments: readonly (string | number)[], what: string): void =>
        add(`${files.finding(finding.id)}: ${formatPath(segments)}`, `${both}${what} of ${finding.id}, which it first published, needs a Chinese string.`);
      for (const segments of nullZhPaths(finding.explainer, ["explainer"])) own(segments, `the explainer part ${String(segments[1])}`);
      for (const segments of nullZhPaths(finding.figure?.alt ?? null, ["figure", "alt"])) own(segments, "the figure's alt text");
      for (const id of finding.terms) {
        const i = termIndex.get(id);
        if (i !== undefined && terms[i]!.zh === null && !hidden.has(id)) {
          add(`${files.glossary}: ${formatPath(["terms", i, "zh"])}`, `${both}the term ${id}, which ${finding.id} lists and it first published, needs a Chinese form.`);
        }
      }
    }
  }
  return out;
}

// ── FILE_LAYOUT ──────────────────────────────────────────────────────────────────────────────────

function fileLayoutIssues(input: PublishedInput): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  for (const file of input.published.folder?.files ?? []) {
    const at = (rest: string): string => `${file.path}: ${rest}`;
    if (!file.regular) {
      out.push(error("FILE_LAYOUT", at("(file)"), `${file.path} is a link, a special file or a folder that could not be read, not a file of content/.`,
        "Delete it; content/ holds regular files only."));
      continue;
    }
    const kind = classifyPath(file.path);
    if (kind === null) {
      const problem = layoutProblem(file.path);
      out.push(error("FILE_LAYOUT", at("(file)"), problem.message, problem.hint));
    } else if ((kind.kind === "finding" || kind.kind === "issue" || kind.kind === "learn") && file.id !== null && file.id !== kind.key) {
      const what = kind.kind === "finding" ? "the finding" : kind.kind === "issue" ? "the issue" : "the Learn piece";
      out.push(error("FILE_LAYOUT", at("id"), `${file.path} holds ${what} ${file.id}, so it must be named ${file.id}.json.`,
        `${kind.kind === "finding" ? "A finding" : kind.kind === "issue" ? "An issue" : "A Learn piece"}'s file is named by the id it holds.`));
    }
  }
  return out;
}

// ── Terms hidden for their own name ──────────────────────────────────────────────────────────────

const TERM_NAME_PATH = /^glossary\.json: terms\[(0|[1-9][0-9]*)\]\.(?:id|en\.term|zh\.term|zh\.official|zh\.official_url)$/;

/**
 * The ids of the glossary terms that fail DUAL_USE or BLOCKED_HOST in their own name (SPEC §8.9): the term's `id`, its `term` in
 * either language, its `official` or its `official_url`. Read from the issues of those two codes, at either severity, on
 * `glossary.json`'s `terms[i]` name paths; the safety rules say what fails, this only maps it back to the term.
 */
export function hiddenTermIds(issues: readonly ValidationIssue[], terms: readonly Pick<Term, "id">[]): Set<string> {
  const out = new Set<string>();
  for (const issue of issues) {
    if (issue.code !== "DUAL_USE" && issue.code !== "BLOCKED_HOST") continue;
    const m = TERM_NAME_PATH.exec(issue.path);
    const term = m === null ? undefined : terms[Number(m[1])];
    if (term !== undefined) out.add(term.id);
  }
  return out;
}

// ── The rules ────────────────────────────────────────────────────────────────────────────────────

const xref = defineRule({
  code: "XREF",
  scope: "published",
  check: (input) => (isPublished(input) ? xrefIssues(input) : []),
});

const langParity = defineRule({
  code: "LANG_PARITY",
  scope: "published",
  check: (input) => (isPublished(input) ? langParityIssues(input) : []),
});

const fileLayout = defineRule({
  code: "FILE_LAYOUT",
  scope: "published",
  check: (input) => (isPublished(input) ? fileLayoutIssues(input) : []),
});

/** The published group, in the code table's order: XREF, LANG_PARITY, FILE_LAYOUT. */
export const publishedRules: Rule[] = [xref, langParity, fileLayout];
