// The rules of the weekly issue, the Learn piece and Breaking (SPEC §4.12, the code table): ISSUE_SECTIONS, ISSUE_FIELD_CAP,
// ISSUE_ORDER, LEARN_BASIS and BREAKING (whose test and facts live in lib/items.ts with `breakingOf()`, so that publish's pick and the rule read
// one predicate; this file words its causes). They belong to the structure group (the shape and the counts of a record), and
// lib/rules/structure.ts adds `issuesRules` to its own list.
//
// Two layers, so that each rule is written once for the stored record and for the draft that will become it:
//   - A PURE CHECK FUNCTION over plain values (`issueSectionsProblems()`, `issueFieldCapProblems()`, `issueOrderProblems()`,
//     `learnBasisProblems()`, `breakingProblems()`, `issueLearnChoiceProblems()` and `issueTrendChartProblems()`). It reads no input, no file and
//     no clock, and names each problem by a path inside the record it judges. `validateIssueDraft()` (`lib/validate-issue.ts`, SPEC §4.12 "The
//     issue scope") wires the issue's checks (all but `breakingProblems()`, which judges a day file) to the issue context for a draft
//     issue (SPEC §4.15, `IssueContext`), and the 2026 catch-up wires them to its own file forms (§8.14), with no redesign: they take
//     plain arrays.
//   - A RULE in published mode, over the stored records of a whole content folder (`PublishedFolder`, types.ts): every stored issue
//     with the briefs and day files of its week, every stored Learn piece with the findings it is based on, and every stored day
//     file with the finding it calls Breaking. These run on the run over every stored record (`validateAll()`); a run for one
//     brief has no folder and holds no issue. BREAKING alone reads a day file, so it also runs in the run of that one brief.
//
// What a stored issue's S snapshots say (`field`, `significance`, `rung`, `route` of a development, `ladder`, `waiting`) is the
// record of its date and is never recomputed (SPEC §4.16 "Frozen at publish"), with one reading: ISSUE_FIELD_CAP reads a
// development's own `field`, and a Breaking finding that is not a development is filed on the issue's date (`filedAs()`).
//
// New in R1; Cyber has no issue, no Learn piece and no Breaking. Cyber's lib/rules/items.ts `checkCap` is the idiom of the cap.

import { termIdOf } from "../ids";
import { breakingCause, breakingFacts, filedAs, significanceAtLeast, type BreakingDay, type BreakingFacts } from "../items";
import { isCountedRung, isFellRung, rungAt } from "../rungs";
import type { Brief, DayFile } from "../schema/brief";
import type { FieldId, FindingKind, IsoDate, Rung, Significance } from "../schema/common";
import type { Finding } from "../schema/finding";
import { ISSUE_DEVELOPMENTS_MAX, SPECIAL_DEVELOPMENTS_MAX, type Issue } from "../schema/issue";
import type { LearnPiece } from "../schema/learn";
import { isDayFile } from "../schema/brief";
import { isPublished } from "./shared";
import { files, removedPaths } from "./strings";
import { defineRule, error, list, plural, type PublishedInput, type Rule, type ValidationIssue } from "./types";

// Breaking's test and its facts moved to lib/items.ts in R3 (`breakingOf()` needs them and cannot import this file); they are named here as before.
export { breakingFacts };
export type { BreakingDay, BreakingFacts };

// ── The constants of the rules ───────────────────────────────────────────────────────────────────

/** ISSUE_FIELD_CAP: at most this many developments of one field in a weekly issue (SPEC §4.12; the rule's own constant, as FIELD_CAP's 2). */
export const ISSUE_FIELD_CAP = 3;
/** ISSUE_SECTIONS: a weekly issue's Learn piece is named by none of this many weekly issues before it (SPEC §4.12 section 6). */
export const LEARN_REPEAT_ISSUES = 25;
/** LEARN_BASIS: a discovery retells 1 to this many findings, and a concept card uses at most `CONCEPT_BASIS_MAX` as examples. */
export const DISCOVERY_BASIS_MAX = 3;
export const CONCEPT_BASIS_MAX = 5;
/** LEARN_BASIS: a title's id is at most this long, so that publish's suffix up to -99 keeps within the term id's 60 characters (SPEC §4.3). */
export const LEARN_TITLE_ID_MAX = 57;
/** The longest suffix of a taken Learn id: `-2` to `-99`. */
const LEARN_SUFFIX = /^-(?:[2-9]|[1-9][0-9])$/;

/** One problem a pure check finds: where in the record it sits (an issue path such as `developments[2].finding_id`) and what to do. */
export interface Problem {
  readonly path: string;
  readonly message: string;
  readonly hint: string | null;
}

const problem = (path: string, message: string, hint: string | null = null): Problem => ({ path, message, hint });

// ── ISSUE_SECTIONS ───────────────────────────────────────────────────────────────────────────────

/** What ISSUE_SECTIONS reads of an issue: its format, the findings it names in each list, the rung of each development and its Learn piece. */
export interface SectionsIssue {
  readonly format: "weekly" | "special";
  readonly developments: readonly { readonly finding_id: string; readonly rung: Rung }[];
  readonly ladder: readonly { readonly finding_id: string; readonly to: Rung }[];
  readonly learn: string | null;
  readonly didnt_hold: readonly { readonly finding_id: string }[];
}

/** What ISSUE_SECTIONS reads besides the issue. */
export interface SectionsContext {
  /**
   * The findings of the week, as a draft's context lists them (`findings`, SPEC §4.15, `IssueContext`); null on a stored issue, whose test that each
   * development is one of the week's is XREF's (a stored brief or day file dated in `covers` shows or names it), so it is not made twice.
   */
  readonly weekFindings: ReadonlySet<string> | null;
  /** Every day file's `breaking` finding in the window, each once; each is a development of a weekly issue. */
  readonly breaking: readonly string[];
  /** The Learn pieces the weekly issues before this one named, in any order: at most the 25 weekly issues before it (a weekly issue only). */
  readonly earlierLearn: readonly string[];
}

/**
 * ISSUE_SECTIONS (SPEC §4.12). A weekly issue: 0 to `ISSUE_DEVELOPMENTS_MAX` developments, each finding once and each one of the
 * week's (`weekFindings`), every day file's `breaking` finding of the window among them; its `learn` set and named by none of the 25
 * weekly issues before it; `didnt_hold` exactly one entry for each move in `ladder` to disputed or retracted, in `ladder`'s order.
 * A special issue: 1 to `SPECIAL_DEVELOPMENTS_MAX` developments, each finding once, `ladder` empty and `didnt_hold` one entry for each
 * development whose rung is disputed or retracted (in any order).
 */
export function issueSectionsProblems(issue: SectionsIssue, ctx: SectionsContext): Problem[] {
  const out: Problem[] = [];
  const weekly = issue.format === "weekly";
  const max = weekly ? ISSUE_DEVELOPMENTS_MAX : SPECIAL_DEVELOPMENTS_MAX;
  const n = issue.developments.length;
  if (n > max) {
    out.push(problem("developments", `developments holds ${plural(n, "development")}; ${weekly ? "a weekly issue" : "a special issue"} holds at most ${max}. Cut at least ${n - max}, the least important first.`));
  } else if (!weekly && n === 0) {
    out.push(problem("developments", "developments is empty; a special issue lists every finding it publishes, from 1 to 60. List them, or do not publish the issue."));
  }
  const seen = new Map<string, number>();
  issue.developments.forEach((d, i) => {
    const path = `developments[${i}].finding_id`;
    const first = seen.get(d.finding_id);
    if (first !== undefined) {
      out.push(problem(path, `${d.finding_id} is a development twice (developments[${first}] and developments[${i}]); each finding is listed once. Merge the two and delete one.`));
      return;
    }
    seen.set(d.finding_id, i);
    if (ctx.weekFindings !== null && !ctx.weekFindings.has(d.finding_id)) {
      out.push(problem(path, `${d.finding_id} is not one of the week's findings (the context's findings list); a development is a finding of the week. Name a listed finding, or delete the development.`));
    }
  });
  if (weekly) {
    for (const id of ctx.breaking) {
      if (!seen.has(id)) {
        out.push(problem("developments", `${id} was Breaking in the window, so it is a development of this issue; it is not. Add it, in the place its significance gives it.`,
          "Every day file's breaking finding of the window is one of the week's developments (SPEC §4.12)."));
      }
    }
    if (issue.learn === null) {
      out.push(problem("learn", "learn is null; a weekly issue names one Learn piece (only a special issue may have none). Name a stored piece, or write a new one."));
    } else if (ctx.earlierLearn.includes(issue.learn)) {
      out.push(problem("learn", `learn is ${issue.learn}, a piece one of the ${LEARN_REPEAT_ISSUES} weekly issues before this one already named; a piece is named again only after that gap. Name another piece.`));
    }
    const falls = issue.ladder.filter((m) => isFellRung(m.to));
    const held = issue.didnt_hold.map((d) => d.finding_id);
    const wanted = falls.map((m) => m.finding_id);
    if (held.join("\n") !== wanted.join("\n")) {
      out.push(problem("didnt_hold", `didnt_hold lists ${held.length === 0 ? "no finding" : held.join(", ")}, but the ladder has ${wanted.length === 0 ? "no move" : plural(wanted.length, "move")} to disputed or retracted${wanted.length === 0 ? "" : ` (${wanted.join(", ")})`}. Write exactly one entry for each, in the ladder's order.`,
        "A fall is in ladder and in didnt_hold, by design: ladder is the record, didnt_hold the sentence on it."));
    }
  } else {
    if (issue.ladder.length > 0) out.push(problem("ladder", `ladder holds ${plural(issue.ladder.length, "move")}; a special issue has no ladder. Empty it.`));
    // SPEC §4.16 asks for one entry for each such development and sets no order for a special issue, so the two lists are compared as sets of ids.
    const wanted = issue.developments.filter((d) => isFellRung(d.rung)).map((d) => d.finding_id);
    const held = issue.didnt_hold.map((d) => d.finding_id);
    if ([...held].sort().join("\n") !== [...wanted].sort().join("\n")) {
      out.push(problem("didnt_hold", `didnt_hold lists ${held.length === 0 ? "no finding" : held.join(", ")}, but ${wanted.length === 0 ? "no development" : plural(wanted.length, "development")} of this special issue is disputed or retracted${wanted.length === 0 ? "" : ` (${wanted.join(", ")})`}. Write exactly one entry for each.`));
    }
  }
  return out;
}

/**
 * The draft form of ISSUE_SECTIONS' Learn test (SPEC §4.5, `DraftIssue`, and the issue context of §4.15): `learn.id` names a piece of the issue
 * context's `learn.stored`, and `learn.new` is set only when `learn.stored` is empty; exactly one of the two is set. A stored piece
 * is also named by none of the 25 weekly issues before it (`earlierLearn`).
 */
export function issueLearnChoiceProblems(
  choice: { readonly id: string | null; readonly isNew: boolean }, stored: readonly string[], earlierLearn: readonly string[],
): Problem[] {
  const out: Problem[] = [];
  if ((choice.id === null) === !choice.isNew) {
    out.push(problem("learn", choice.isNew ? "learn names a stored piece and also writes a new one; set exactly one of id and new." : "learn names no piece; set exactly one of id and new."));
    return out;
  }
  if (choice.isNew) {
    if (stored.length > 0) {
      out.push(problem("learn.new", `learn.new writes a new piece, but ${plural(stored.length, "stored piece")} ${stored.length === 1 ? "is" : "are"} eligible (${list(stored)}). Name one of them in learn.id, and set new to null.`,
        "A new piece is written only when no stored piece is eligible (SPEC §4.12)."));
    }
    return out;
  }
  const id = choice.id!;
  if (!stored.includes(id)) {
    out.push(problem("learn.id", `learn.id is ${id}, which is not a stored piece the context lists (${stored.length === 0 ? "none" : list(stored)}). Name a listed piece; never invent an id.`));
  } else if (earlierLearn.includes(id)) {
    out.push(problem("learn.id", `learn.id is ${id}, which one of the ${LEARN_REPEAT_ISSUES} weekly issues before this one named. Name another piece.`));
  }
  return out;
}

/**
 * The draft form of ISSUE_SECTIONS' chart test (SPEC §4.12, §4.15 "IssueContext"): a `trend.chart` that is set is one of the issue context's
 * `trend.charts`, the charts the metrics file can draw (`trendChartsOf()`); null (no chart) is always allowed. The issue is judged as it
 * was written, so a stored issue's chart is never held to the list: the list is the context's, and the context of that Saturday is not stored.
 */
export function issueTrendChartProblems(chart: string | null, offered: readonly string[]): Problem[] {
  if (chart === null || offered.includes(chart)) return [];
  return [problem("trend.chart", `trend.chart is ${chart}, which the metrics file cannot draw this week; the context's trend.charts offers ${offered.length === 0 ? "none" : list(offered)}. Name one of them, or set chart to null.`,
    "The page draws the chart the metrics file holds (SPEC §4.15 trend.charts); a chart with no data is an empty box.")];
}

// ── ISSUE_FIELD_CAP ──────────────────────────────────────────────────────────────────────────────

/**
 * ISSUE_FIELD_CAP (SPEC §4.12): at most `ISSUE_FIELD_CAP` developments of one field in a weekly issue, by each development's `field`,
 * or as many as the field's Breaking findings in the window when those are more (each must be a development, ISSUE_SECTIONS), with no
 * other development of that field. A special issue has no field cap. `breaking` is each Breaking finding of the window with its field
 * as filed on the issue's date.
 */
export function issueFieldCapProblems(
  issue: { readonly format: "weekly" | "special"; readonly developments: readonly { readonly finding_id: string; readonly field: FieldId }[] },
  breaking: readonly { readonly id: string; readonly field: FieldId }[],
): Problem[] {
  if (issue.format !== "weekly") return [];
  const out: Problem[] = [];
  const byField = new Map<FieldId, number[]>();
  issue.developments.forEach((d, i) => byField.set(d.field, [...(byField.get(d.field) ?? []), i]));
  const breakingBy = new Map<FieldId, Set<string>>();
  for (const b of breaking) breakingBy.set(b.field, (breakingBy.get(b.field) ?? new Set<string>()).add(b.id));
  for (const [field, at] of byField) {
    const own = breakingBy.get(field) ?? new Set<string>();
    if (own.size > ISSUE_FIELD_CAP) {
      // The field had more Breaking findings than the cap: they all stay and fill the field's places, and no other finding does.
      for (const i of at) {
        const id = issue.developments[i]!.finding_id;
        if (!own.has(id)) {
          out.push(problem(`developments[${i}].field`, `${field} had ${plural(own.size, "Breaking finding")} in the window, more than the cap of ${ISSUE_FIELD_CAP}, so they fill all of its places and ${id}, which is not one of them, cannot be a development. Cut it.`));
        }
      }
    } else if (at.length > ISSUE_FIELD_CAP) {
      const extra = at.length - ISSUE_FIELD_CAP;
      out.push(problem(`developments[${at[ISSUE_FIELD_CAP]}].field`, `${plural(at.length, "development")} are filed under ${field} (${at.map((i) => issue.developments[i]!.finding_id).join(", ")}); the limit is ${ISSUE_FIELD_CAP} per field. Cut at least ${extra}, the least important first.`));
    }
  }
  return out;
}

// ── ISSUE_ORDER ──────────────────────────────────────────────────────────────────────────────────

/**
 * ISSUE_ORDER (SPEC §4.12): each development's `significance` is at most the one before it, so the most important comes first; within
 * one level the agent's order stands. One problem for each development that outranks the one before it.
 */
export function issueOrderProblems(developments: readonly { readonly finding_id: string; readonly significance: Significance }[]): Problem[] {
  const out: Problem[] = [];
  developments.forEach((d, i) => {
    const before = i > 0 ? developments[i - 1]! : null;
    if (before !== null && !significanceAtLeast(before.significance, d.significance)) {
      out.push(problem(`developments[${i}].significance`, `developments[${i}] (${d.finding_id}) is ${d.significance}, above developments[${i - 1}] (${before.finding_id}), which is ${before.significance}. Rank the most important first: move ${d.finding_id} up.`));
    }
  });
  return out;
}

// ── LEARN_BASIS ──────────────────────────────────────────────────────────────────────────────────

/** What LEARN_BASIS reads of a piece (a stored one, or the draft's new one, whose `id` is null: publish gives it one). */
export interface LearnBasisPiece {
  readonly id: string | null;
  readonly kind: "discovery" | "concept";
  /** The English title. */
  readonly title: string;
  readonly based_on: readonly string[];
  /** The piece's `published` date (a draft's: the issue's date): the date its first finding is read on. */
  readonly published: IsoDate;
  /** The title was rewritten by a valid `removed` correction (`removedPaths()`): its words no longer give the id, so the title-to-id checks are skipped. Absent reads as false. */
  readonly titleRemoved?: boolean;
}

/** What LEARN_BASIS reads of the first `based_on` finding, as the record stood on the piece's `published` date; null when the run does not know the finding (XREF's, not this rule's). */
export interface LearnFirstFacts {
  /** The rung of its newest `rung_history` entry recorded on or before the date; null when no entry was recorded by then. */
  readonly rung: Rung | null;
  /** Its kind as `filedAs()` files it on that date. */
  readonly kind: FindingKind;
}

/** The first finding of a piece as the record stood on `date` (SPEC §4.12 LEARN_BASIS): its rung then, and its kind as filed then, so a later fall never fails a frozen piece. */
export function learnFirstFacts(finding: Finding, corrections: Parameters<typeof filedAs>[1], date: IsoDate): LearnFirstFacts {
  return { rung: rungAt(finding.rung_history, date), kind: filedAs(finding, corrections, date).kind };
}

/**
 * LEARN_BASIS (SPEC §4.12): a discovery has 1 to 3 `based_on` ids and its first is a finding whose rung on the piece's `published` date
 * is in COUNTED_RUNGS and that `filedAs()` does not file as a setback on that date; a concept card has 0 to 5. A new piece's English
 * title gives a non-empty `termIdOf()` of at most 57 characters, so publish's id with a suffix up to -99 stays within 60; a stored
 * piece's `id` is that id or that id with a suffix -2 to -99. Every lesson is a real discovery.
 */
export function learnBasisProblems(piece: LearnBasisPiece, first: LearnFirstFacts | null): Problem[] {
  const out: Problem[] = [];
  const base = termIdOf(piece.title);
  if (piece.titleRemoved === true) {
    // A valid `removed` correction keeps the id and replaces the title with REMOVED_TEXT (SPEC §4.12 "Removed text"): the id no longer follows from the title.
  } else if (base === "") {
    out.push(problem("title", "The title gives no id: it has no letter or digit in English. Write a title of plain words."));
  } else if (base.length > LEARN_TITLE_ID_MAX) {
    out.push(problem("title", `The title's id is ${base.length} characters; the limit is ${LEARN_TITLE_ID_MAX}, so that publish can add a suffix up to -99 and stay within 60. Shorten the title by at least ${base.length - LEARN_TITLE_ID_MAX} characters.`));
  } else if (piece.id !== null && piece.id !== base && !(piece.id.startsWith(base) && LEARN_SUFFIX.test(piece.id.slice(base.length)))) {
    out.push(problem("id", `id is ${piece.id}, but the title's id is ${base}; a piece's id is the title's, with -2, -3 and on when that is taken.`));
  }
  const n = piece.based_on.length;
  if (piece.kind === "discovery") {
    if (n < 1 || n > DISCOVERY_BASIS_MAX) {
      out.push(problem("based_on", `based_on has ${plural(n, "finding")}; a discovery retells 1 to ${DISCOVERY_BASIS_MAX}, the first the finding it retells. ${n === 0 ? "Name the finding it retells." : `Cut at least ${n - DISCOVERY_BASIS_MAX}.`}`));
    }
    if (n >= 1 && first !== null) {
      if (first.rung === null || !isCountedRung(first.rung)) {
        out.push(problem("based_on[0]", `${piece.based_on[0]} was at ${first.rung === null ? "no rung" : first.rung} on ${piece.published}; the finding a discovery retells is Checked or above that day. Retell a finding that had reached it, or write a concept card.`,
          "Every lesson is a real discovery (SPEC §4.12). A later fall shows on the finding's own page and never fails a frozen piece."));
      } else if (first.kind === "setback") {
        out.push(problem("based_on[0]", `${piece.based_on[0]} is filed as a setback on ${piece.published}; a setback reports harm to science and is not a discovery. Retell a discovery, or write a concept card.`));
      }
    }
  } else if (n > CONCEPT_BASIS_MAX) {
    out.push(problem("based_on", `based_on has ${plural(n, "finding")}; a concept card uses at most ${CONCEPT_BASIS_MAX} as examples. Cut at least ${n - CONCEPT_BASIS_MAX}.`));
  }
  return out;
}

// ── BREAKING ─────────────────────────────────────────────────────────────────────────────────────

/**
 * BREAKING (SPEC §4.5): a day file's `breaking` is null or names a finding that is filed Major or Landmark with an AI role on the
 * date, and either (a) the day file's items show it, at a counted rung, new or reached that counted rung through an entry recorded on
 * the date, or (b) the day file's `rung_changes` move it to disputed or retracted. A data-only day file may hold only a fall (b). A
 * Landmark made without AI is never Breaking. `facts` is null when the finding is not known (XREF's, not this rule's).
 * The test itself is `breakingCause()` (lib/items.ts), which `breakingOf()` asks too, so that the pick and this rule never disagree;
 * this function words each cause as a problem at the path `breaking`.
 */
export function breakingProblems(day: BreakingDay, facts: BreakingFacts | null): Problem[] {
  const id = day.breaking;
  const cause = breakingCause(day, facts);
  if (id === null || facts === null || cause === null) return [];
  const at = "breaking";
  switch (cause) {
    case "significance":
      return [problem(at, `breaking is ${id}, filed as ${facts.significance} on ${day.date}; only a Major or Landmark finding can be Breaking. Set breaking to null.`)];
    case "no_ai":
      return [problem(at, `breaking is ${id}, which has no AI role as filed on ${day.date}; a finding with no AI role is never Breaking, a Landmark made without AI included (it stays in the Ledger). Set breaking to null.`)];
    case "data_only":
      return [problem(at, `breaking is ${id}, but a data-only day file holds only a fall: a Major or Landmark finding the day's rung_changes move to disputed or retracted. Set breaking to null.`)];
    case "not_shown":
      return [problem(at, `breaking is ${id}, which neither the day file's items show nor its rung_changes move to disputed or retracted. Name a finding it files today, or set breaking to null.`)];
    case "rung":
      return [problem(at, `breaking is ${id}, at ${facts.rung === null ? "no rung" : facts.rung} on ${day.date}; a Breaking finding is Checked or above, or one that fell today. Set breaking to null.`)];
    case "not_new":
      return [problem(at, `breaking is ${id}, a returning finding that did not reach ${facts.rung} today (no rung entry recorded on ${day.date} moved it there); only a new finding or one that reached a counted rung this morning is Breaking. Set breaking to null.`)];
  }
}

// ── The published rules ──────────────────────────────────────────────────────────────────────────

const inRange = (date: IsoDate, from: IsoDate, to: IsoDate): boolean => date >= from && date <= to;

/** The stored briefs and day files dated in an issue's `covers`. */
const windowBriefs = (briefs: readonly Brief[], issue: Issue): Brief[] => briefs.filter((b) => inRange(b.date, issue.covers.from, issue.covers.to));

/** Each day file's `breaking` finding in the window, each once, in date order. */
function breakingIds(briefs: readonly Brief[]): string[] {
  return [...new Set(briefs.flatMap((b) => (isDayFile(b) && b.breaking !== null ? [b.breaking] : [])))];
}

/** The learn pieces named by the (at most) 25 weekly issues dated before `issue`, newest first. */
function earlierLearnOf(issues: readonly Issue[], issue: Issue): string[] {
  return issues
    .filter((o) => o.format === "weekly" && o.date < issue.date)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, LEARN_REPEAT_ISSUES)
    .flatMap((o) => (o.learn === null ? [] : [o.learn]));
}

const at = (issue: Pick<Issue, "id">, path: string): string => `${files.issue(issue.id)}: ${path}`;
const learnAt = (piece: Pick<LearnPiece, "id">, path: string): string => `${files.learn(piece.id)}: ${path}`;

/** The problems as issues of `code`: the paths gain the file in front. */
const asIssues = (code: string, file: (path: string) => string, problems: readonly Problem[]): ValidationIssue[] =>
  problems.map((p) => error(code, file(p.path), p.message, p.hint));

function sectionsIssues(input: PublishedInput): ValidationIssue[] {
  const folder = input.published.folder;
  if (folder === undefined) return [];
  const out: ValidationIssue[] = [];
  for (const issue of folder.issues) {
    const weekly = issue.format === "weekly";
    const ctx: SectionsContext = {
      weekFindings: null,
      breaking: weekly ? breakingIds(windowBriefs(folder.briefs, issue)) : [],
      earlierLearn: weekly ? earlierLearnOf(folder.issues, issue) : [],
    };
    out.push(...asIssues("ISSUE_SECTIONS", (p) => at(issue, p), issueSectionsProblems(issue, ctx)));
  }
  return out;
}

function fieldCapIssues(input: PublishedInput): ValidationIssue[] {
  const folder = input.published.folder;
  if (folder === undefined) return [];
  const findingBy = new Map(input.published.findings.map((f) => [f.id, f]));
  const out: ValidationIssue[] = [];
  for (const issue of folder.issues) {
    if (issue.format !== "weekly") continue;
    const breaking = breakingIds(windowBriefs(folder.briefs, issue)).flatMap((id) => {
      const finding = findingBy.get(id);
      return finding === undefined ? [] : [{ id, field: filedAs(finding, input.filing, issue.date).field }];
    });
    out.push(...asIssues("ISSUE_FIELD_CAP", (p) => at(issue, p), issueFieldCapProblems(issue, breaking)));
  }
  return out;
}

function orderIssues(input: PublishedInput): ValidationIssue[] {
  const folder = input.published.folder;
  if (folder === undefined) return [];
  return folder.issues.flatMap((issue) => asIssues("ISSUE_ORDER", (p) => at(issue, p), issueOrderProblems(issue.developments)));
}

function learnBasisIssues(input: PublishedInput): ValidationIssue[] {
  const folder = input.published.folder;
  if (folder === undefined) return [];
  const findingBy = new Map(input.published.findings.map((f) => [f.id, f]));
  const removed = removedPaths(input.published.corrections, {
    findings: input.published.findings, briefs: [], terms: [], issues: folder.issues, learn: folder.learn,
  });
  const out: ValidationIssue[] = [];
  for (const piece of folder.learn) {
    const firstId = piece.based_on[0];
    const finding = firstId === undefined ? undefined : findingBy.get(firstId);
    const first = finding === undefined ? null : learnFirstFacts(finding, input.filing, piece.published);
    out.push(...asIssues("LEARN_BASIS", (p) => learnAt(piece, p), learnBasisProblems(
      {
        id: piece.id, kind: piece.kind, title: piece.title.en, based_on: piece.based_on, published: piece.published,
        titleRemoved: removed.get(`learn:${piece.id}`)?.has("title") === true,
      }, first,
    )));
  }
  return out;
}

function breakingIssues(input: PublishedInput): ValidationIssue[] {
  const brief = input.published.brief;
  if (brief === null || !isDayFile(brief) || brief.breaking === null) return [];
  const finding = input.published.findings.find((f) => f.id === brief.breaking);
  const facts = finding === undefined ? null : breakingFacts(finding, input.filing, brief.date);
  return asIssues("BREAKING", (p) => `${files.brief(brief.date)}: ${p}`, breakingProblems(dayOf(brief), facts));
}

function dayOf(day: DayFile): BreakingDay {
  return {
    date: day.date, edition: day.edition, breaking: day.breaking,
    items: day.items.map((i) => ({ finding_id: i.finding_id, new: i.new })),
    rung_changes: day.rung_changes.map((c) => ({ finding_id: c.finding_id, to: c.to })),
  };
}

/** The rules of this file, in the code table's order: ISSUE_SECTIONS, ISSUE_FIELD_CAP, ISSUE_ORDER, LEARN_BASIS, BREAKING. */
export const issuesRules: Rule[] = [
  defineRule({ code: "ISSUE_SECTIONS", scope: "published", check: (input) => (isPublished(input) ? sectionsIssues(input) : []) }),
  defineRule({ code: "ISSUE_FIELD_CAP", scope: "published", check: (input) => (isPublished(input) ? fieldCapIssues(input) : []) }),
  defineRule({ code: "ISSUE_ORDER", scope: "published", check: (input) => (isPublished(input) ? orderIssues(input) : []) }),
  defineRule({ code: "LEARN_BASIS", scope: "published", check: (input) => (isPublished(input) ? learnBasisIssues(input) : []) }),
  defineRule({ code: "BREAKING", scope: "published", check: (input) => (isPublished(input) ? breakingIssues(input) : []) }),
];
