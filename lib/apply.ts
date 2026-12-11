// applyDraft() (SPEC §8.7, §4.3 to §4.6, §4.9, §4.10): the pure step that turns a validated English day draft into the records a morning's
// filing writes: the day file with its S and C fields, the new and changed findings, the glossary, the corrections, the reports and the
// archive index. Nothing here reads a file, the clock or the network: every input is passed in, and the result is validated again as
// stored (`validatePublished()`) before it is returned, so a caller never commits a record the stored-record rules would refuse.
//
// What it does, by the sentence of SPEC §8.7:
//   - new findings get their id (§4.3: the field's code, the year of D, a counter across all fields, in the order of the draft's `items`),
//     `depth` `item`, `first_brief`, `briefs`, `terms`, `seen_as` and `added`; returning findings get their `since_then` note, new sources
//     (ids continuing their list) and rung entries; every finding written gets `updated` D and its `disclosure`;
//   - a brief-level source (`b` id) that a returning note or an agent's rung entry cites is copied into that finding as its next
//     `s` source, unless the finding already holds the address (`normalizeUrl()`), whose id is then cited;
//   - terms new to the glossary are stored under `termIdOf()`; a term whose `first_date` is D (an earlier run of this edition
//     wrote it) is replaced by id and never added twice; a term of any other date is an `ApplyError`;
//   - `briefs` and `first_brief`: D joins `briefs` for each finding the day file files (the draft's `items`, new and returning), and
//     `first_brief` is set where it is null (a Ledger seed that the day file files first keeps `history` true); a finding the day
//     file only names (a rung change, a correction, a report) keeps its `briefs`;
//   - corrections get `C-NNNN` after the highest stored number, `before` copied from the value at the path just before (the `after`
//     of the latest earlier correction there, by `date` then id, else the stored record's; `REMOVED_BEFORE` for a `removed` one;
//     for the six filing paths the id the finding was filed with, `filedAs()`); a `removed` correction rewrites its path in the
//     finding, the day file or brief, the glossary term, the issue or the Learn piece, and an earlier brief it rewrites is returned in `rewritten`;
//   - report decisions set status, reason, `decided_by` "claude", `resolved_on` D and `correction_id`; a correction that answers a
//     report (through an upheld decision or its own `report_id`) is stored with trigger `reader_report` and that report's id, and
//     the report gets the correction's id;
//   - the day file's `computed` fields are written (`zh_chars` null in P3, since every edition is English-only until P6), its `note`
//     is the fixed template of `dayNote()` (the findings filed and the candidates the run screened) and its `breaking` is the finding
//     `breakingOf()` (lib/items.ts) picks over the day's whole file, or null (SPEC §4.5);
//   - a rerun of the edition (`--force`, SPEC §8.7) first takes out what an earlier run of D wrote, in `rollbackIssue()` (the issue
//     D, the Learn piece only it published with its terms, the `first_used` it set; SPEC §8.7) and `rollbackEdition()`: the findings
//     only that run published (returned in `dropped`, whose files the commit deletes, their ids burned, §4.3), its agent rung entries,
//     its dated note and the trailing sources only those cited on the findings it filed again, and the terms it first used; the
//     script's entries, the corrections and the reports stay. Run on a world that has no earlier run of D, both change nothing;
//   - a script climb to a journal version adds the published paper's DOI to the finding's `artefacts.doi` (§5.8, §4.4), so that the
//     notice checks follow the paper.
//
// From R1 (SPEC §4.3, §4.16) it also: writes `route` and `checks` on every rung entry it adds (an agent's from the draft, a script's from
// `scriptRungEntry()`) and never adds `route` to an older entry; writes `big_if_holds`, `catch_up` false, `ledger_frame` null and each source's `affiliation`
// on a new finding and appends a returning entry's `released` URLs to `artefacts.released`; files a correction under any of its five
// targets (a finding, an edition's brief or day file, a term, an issue, a Learn piece) and rewrites a removed text in an issue or a Learn
// piece as in a brief; refuses a correction on a rung entry's `route` or on an issue's snapshot (`correctionTruthProblem()`); and keeps the
// archive index's `issues` and `learn` lists (and a Learn piece's `learn/<id>` refs) as it keeps the editions.
//
// From R3 a run writes the day file (`format` "day", `schema_version` 2; SPEC §4.5) and no weekday brief: the weekday formats, the Monday
// review, the Sunday deep dive, the Lead and the Pace sentence are gone from what a run writes, and every stored brief of those formats is
// still read, judged and corrected as before (a correction may name one; `briefComputed()` and `withEdition()` read both shapes). Each rung
// line of the day file carries the `route` of the entry it reports. The issue and the Learn piece are written by `applyIssue()`
// (lib/apply-issue.ts) and the catch-up, whose records this module reads and corrects.
//
// The Chinese join (the Chinese draft's strings and terms by key, the backlog's findings and terms, `zh_chars`) is P6's (SPEC §10
// P6). The input `zh` exists so that P6 adds the join without changing this file's shape: P3 always passes null, a non-null join
// is an `ApplyError` ("ZH_NOT_BUILT"), every `L10n` this module makes goes through `localize()` with the key §4.6 gives it, and
// the three places that read a language (`languages`, `status_note`, `computed.zh_chars`) read `englishOnly`. What is fixed in both
// languages without the Chinese pass (`NONE_FOUND`, `REMOVED_TEXT`, a vocabulary id's label) is filled here, as §4.6 says publish does.
//
// Cyber's lib/apply.ts at the fork commit 3ced1fb, adapted: its corrections composer (ids after the highest, `before` from the
// archived value, a rerun's identical correction not added twice), its archive-index update (`withEdition()`, `markCorrected()`,
// refs capped at 20, a rerun's references dropped) and its `ContentChanges` result (the brief, the archived briefs a rewrite
// changed, the files that changed or null, the archive index) are the pattern; its item freezing and the rest of Cyber's domain
// parts are not here. `fixtures/src/site.ts` `publishDraft()` is the sample's own version of the weekday function: `tests/apply.test.ts`
// holds this one to it for the findings, the glossary, the corrections and the reports of the four valid drafts.

import { ZodError, type ZodType } from "zod";
import type { LoadedConfig } from "./config";
import { addDays, at, dataCutoffFor, lastSunday } from "./dates";
import { byCodeUnit, compareFindingIds, termIdOf } from "./ids";
import { rollbackIssue } from "./apply-issue";
import { breakingOf, filedAs, isFilingPath, type FilingPath } from "./items";
import type { MetricsFile } from "./schema/metrics";
import { PACE_MISSING } from "./metrics/pace";
import { issueFieldCapProblems, issueSectionsProblems } from "./rules/issues";
import { isL10nShape } from "./rules/published";
import { CHANGE_ROUTE, isCountedRung, isFellRung, rungOf, scriptRungChange, scriptRungEntry, type ScriptChange } from "./rungs";
import { Brief, DayFile, isDayFile, type BriefComputed, type DayRungChange, type WeekReview, type WeekdayBrief } from "./schema/brief";
import type { DataStatus, DraftSource, IsoDate, L10n, SeenAs } from "./schema/common";
import { ID_PATTERNS } from "./schema/common";
import { correctionTruthProblem, type DraftDay, type DraftRung } from "./schema/draft";
import { Finding } from "./schema/finding";
import { GlossaryFile, Term } from "./schema/glossary";
import { Issue } from "./schema/issue";
import { LearnPiece } from "./schema/learn";
import {
  ARCHIVE_REFS_MAX, ArchiveIndex, Correction, CorrectionsFile, Report, ReportsFile, type ArchiveIssue, type ArchiveLearn, type Evidence, type FlaggedRecord,
} from "./schema/misc";
import { countWords, mentionsAnthropicText } from "./text";
import { hostMatches, hostOf, normalizeUrl } from "./urls";
import { validatePublished } from "./validate-stored";
import type { ValidationIssue } from "./rules/types";
import type { ValidationResult } from "./validate";
import {
  FIELDS, FIELD_CODE_OF, NONE_FOUND, REMOVED_BEFORE, REMOVED_TEXT, RUN_FORMAT, dayNote, idLabel, statusNote,
} from "./vocab";
import { countZhChars } from "./zh";

// ── Errors ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Why applyDraft() or composeDataOnly() refused its input. A draft that passed validation never raises one except
 * "STORED_INVALID" (the records it makes do not pass the stored-record rules as a whole), "NO_VALUE" (a correction names a path
 * the stored record has no value at: no rule reads a non-`removed` path against the stored record, so only the write notices) and
 * "REPORT_STATE" (the report a decision or a correction names is not in the state it needs). A message holds ids, paths and rule
 * codes, never text from a draft or a record.
 */
export type ApplyErrorCode =
  | "DATE" | "ZH_NOT_BUILT" | "NO_FINDING" | "NO_SOURCE" | "NO_REF" | "NO_VALUE" | "NO_EDITION" | "NO_REPORT" | "REPORT_STATE"
  | "NO_ISSUE" | "NO_LEARN" | "TERM_EXISTS" | "TERM_IN_USE" | "ID_RANGE" | "SCHEMA" | "STORED_INVALID"
  // The Saturday issue's (lib/apply-issue.ts, SPEC §8.7): no day file D is stored, D is no Saturday, an issue D is stored and the run does not replace
  // it, a stored correction names the issue or a record a rollback would drop.
  | "NO_DAY" | "NOT_SATURDAY" | "ISSUE_EXISTS" | "ISSUE_CORRECTED";

export class ApplyError extends Error {
  readonly code: ApplyErrorCode;
  /** The validator's issues, for "STORED_INVALID"; [] for every other code. */
  readonly issues: readonly ValidationIssue[];
  constructor(code: ApplyErrorCode, message: string, issues: readonly ValidationIssue[] = []) {
    super(`apply: ${code}: ${message}`);
    this.name = "ApplyError";
    this.code = code;
    this.issues = issues;
  }
}

function must<T>(value: T | undefined | null, code: ApplyErrorCode, message: string): T {
  if (value === undefined || value === null) throw new ApplyError(code, message);
  return value;
}

/** Parses with a schema; a failure is one `ApplyError` that names the paths and the schema's own messages (never the input). */
function parsed<T>(schema: ZodType<T>, value: unknown, what: string): T {
  try {
    return schema.parse(value);
  } catch (err) {
    if (!(err instanceof ZodError)) throw err;
    const where = err.issues.slice(0, 3).map((x) => `${x.path.join(".") || "(root)"}: ${x.message}`.slice(0, 160)).join("; ");
    throw new ApplyError("SCHEMA", `${what} does not parse (${where})`);
  }
}

const clone = <T>(value: T): T => structuredClone(value);

// ── The inputs and the result ────────────────────────────────────────────────────────────────────

/** Everything stored before the edition, as `validateAll()` would read it from `content/`. */
export interface StoredWorld {
  readonly findings: readonly Finding[];
  readonly glossary: readonly Term[];
  readonly corrections: readonly Correction[];
  readonly reports: readonly Report[];
  /**
   * The stored briefs. At least each brief the draft's corrections name by `edition_date`, and brief D itself when a data-only
   * edition stands (its script rung changes are carried into the full edition's `rung_changes`, which a resumed or forced run
   * would otherwise lose). Any other brief is only carried into the archive index's edition list when there is no index yet. A stored brief
   * is a weekday brief or, from R3, a day file (SPEC §4.5).
   */
  readonly briefs: readonly Brief[];
  /** `archive-index.json`; null before the first publish. */
  readonly archive: ArchiveIndex | null;
  /** The stored issues (SPEC §4.10), for the archive index and the corrections that name one; absent reads as none (no issue is stored before the catch-up). */
  readonly issues?: readonly Issue[];
  /** The stored Learn pieces (SPEC §4.16), as `issues`. */
  readonly learn?: readonly LearnPiece[];
}

/** Normalised URL to the text hash and fetch time of its snapshot, for the archive index (§4.10). `scripts/lib/snapshot.ts` has the same type. */
export type SnapshotHashes = Readonly<Record<string, { sha256: string; fetched_at: string }>>;

/** The Pace as a brief carries it: the metrics file's sentence and status, and the Sunday its data runs to (§4.5, §4.7). */
export interface PaceInput {
  readonly sentence: L10n;
  readonly status: DataStatus;
  readonly data_cutoff: IsoDate;
}

/** The Pace of a metrics file (committed or staged). */
export const paceInputOf = (m: Pick<MetricsFile, "status" | "data_cutoff" | "pace">): PaceInput => ({
  sentence: { ...m.pace.sentence }, status: m.status, data_cutoff: m.data_cutoff,
});

/** The Pace of a morning with no metrics file at all (E_METRICS stages none, §4.7): the fixed sentence and the newest cutoff the date allows. */
export const missingPaceInput = (date: IsoDate): PaceInput => ({
  sentence: { ...PACE_MISSING }, status: "missing", data_cutoff: lastSunday(dataCutoffFor(date)),
});

/**
 * A script rung change (§5.8) with the notice source it adds to its finding. `seen_as` is how the run saw the notice's address; the
 * re-check reads the record itself, so it defaults to "fetched".
 */
export interface ScriptInput {
  readonly change: ScriptChange;
  readonly source: Pick<DraftSource, "kind" | "title" | "publisher" | "url" | "doi" | "published_at"> & { readonly affiliation?: string | null; readonly seen_as?: SeenAs };
}

/**
 * The Chinese join (SPEC §4.6): the Chinese draft's strings by context key and its terms by id. P6 builds the join; P3 always
 * passes null, and a join is refused (see the header).
 */
export interface ZhJoin {
  readonly strings: Readonly<Record<string, string>>;
  readonly terms: Readonly<Record<string, { zh: string; definition: string; official: string | null; official_url: string | null }>>;
}

export interface ApplyInput {
  readonly date: IsoDate;
  /** "partial" when feeds failed: the notice names `feeds`. */
  readonly edition: "full" | "partial";
  /** A valid day draft (`validateDay()` passed it, SPEC §4.5 "The draft forms"). */
  readonly draft: DraftDay;
  /** Always null in P3 (every edition is English-only). */
  readonly zh?: ZhJoin | null;
  readonly world: StoredWorld;
  readonly config: LoadedConfig;
  /** From the day's metrics file (`paceInputOf()`), or `missingPaceInput()`. */
  readonly pace: PaceInput;
  /** The Taipei timestamp of the commit. */
  readonly publishedAt: string;
  readonly runId: string;
  readonly codeCommit: string;
  /** The names of the feeds that failed, for a partial edition's notice. */
  readonly feeds?: readonly string[];
  /** The context's `corrections.flagged`: a `removed` correction at one of these records and paths has trigger `recheck`. */
  readonly flagged?: readonly FlaggedRecord[];
  /** The run's evidence (`logs/D.evidence.json`): how the run saw each cited address. */
  readonly evidence?: Pick<Evidence, "seen_as"> | null;
  /** The snapshots' hashes, for the archive index entry of an address first cited today. */
  readonly snapshots?: SnapshotHashes;
  /** The morning's script rung changes: applied here when the findings do not hold them yet (E_DATA_ONLY), listed in `rung_changes` either way. */
  readonly script?: readonly ScriptInput[];
  /**
   * The candidates the run screened (`candidates.ranked` of the run record, SPEC §4.8), for the day file's `note` (`dayNote()`); null or absent
   * when the record has none, which leaves the note's second clause out.
   */
  readonly screened?: number | null;
  /**
   * The run replaces what an earlier run of D wrote (`--force`, and a dry run, which works on a copy; SPEC §8.7): the issue D stored goes out with
   * the edition (`rollbackIssue()`), since it names the earlier edition's findings. Absent or false, a plain rerun (the `resume` of a data-only day
   * file) keeps the issue D, which was written from that very day file, unless the new day file's Breaking finding or a field's places would break the
   * issue's own rules (`issueStandsBeside()`); the issue then goes out as on a forced run, and stage 9a writes a new one.
   */
  readonly force?: boolean;
}

/** What an edition writes. A file's field is null when the edition leaves it as it was. */
export interface ContentChanges {
  /** briefs/D.json: the day file (SPEC §4.5). */
  readonly brief: DayFile;
  /** Earlier briefs (weekday briefs or day files) a `removed` correction rewrote, oldest first: they join the full commit. */
  readonly rewritten: readonly Brief[];
  /** The stored issues a `removed` correction rewrote, by date then id: they join the full commit (SPEC §4.10). */
  readonly issues: readonly Issue[];
  /**
   * The stored Learn pieces a `removed` correction rewrote (each has `updated` D, SPEC §4.10) and those a rolled-back issue's `first_used`
   * was taken off (`rollbackIssue()`), by id: they join the full commit.
   */
  readonly learn: readonly LearnPiece[];
  /** The findings written (new, returning, rung-changed, deep-dived, rewritten by a removal), in id order. */
  readonly findings: readonly Finding[];
  /**
   * The stored findings an earlier run of this edition published and this run takes out (`rollbackEdition()`): the commit deletes their
   * files. Empty on a first run of the edition.
   */
  readonly dropped: readonly string[];
  /** The ids (dates) of the stored issues an earlier run's issue D the rerun takes out (`rollbackIssue()`): the commit deletes their files. Empty on a first run. */
  readonly issuesDropped: readonly string[];
  /** The ids of the Learn pieces only that issue published (`rollbackIssue()`): the commit deletes their files. Empty on a first run. */
  readonly learnDropped: readonly string[];
  readonly glossary: GlossaryFile | null;
  readonly corrections: CorrectionsFile | null;
  readonly reports: ReportsFile | null;
  readonly archiveIndex: ArchiveIndex;
  /** The id publish gave each `new-N` ref. */
  readonly ids: Readonly<Record<string, string>>;
  /** Every record as stored after the edition (briefs without the data-only day file D replaced). */
  readonly world: StoredWorld;
  /** The stored-record rules over the result: always `ok`; the warnings are the rules' soft findings. */
  readonly validation: ValidationResult;
}

// ── Language: the one place an `L10n` is made ────────────────────────────────────────────────────

/** The fixed Chinese of a string that is exactly one of the two fixed strings (§4.6: `buildZhContext()` leaves them out, publish fills them). */
function fixedZh(en: string): string | null {
  if (en === NONE_FOUND.en) return NONE_FOUND.zh;
  if (en === REMOVED_TEXT.en) return REMOVED_TEXT.zh;
  return null;
}

/**
 * The `L10n` of a string a model wrote, filed under the §4.6 key it would carry in the Chinese context (`lead.0`,
 * `new.new-1.title`, `corrections.0.after`). P3 has no Chinese pass, so `zh` is null unless the string is a fixed one; P6 looks
 * the key up in the Chinese draft here.
 */
export function localize(_key: string, en: string): L10n {
  return { en, zh: fixedZh(en) };
}

/** The Chinese label of a vocabulary id at a filing path: the vocabulary's (`lib/vocab.ts`), a subfield's from `config/fields.json`; null for an id the path does not accept. */
function filingLabelZh(config: Pick<LoadedConfig, "fields">, path: FilingPath, id: string): string | null {
  if (path === "subfield") return config.fields.fields.flatMap((f) => f.subfields).find((x) => x.id === id)?.zh ?? null;
  return idLabel(path, id)?.zh ?? null;
}

/**
 * A draft correction's stored `after`: an id of the vocabulary its path holds keeps the id in `en` and takes the id's Chinese label
 * in `zh` (SPEC §4.6, §4.10), as `removed`'s fixed string takes its own; any other text goes through `localize()`.
 */
function correctionAfter(config: Pick<LoadedConfig, "fields">, c: { finding_id: string | null; type: string; path: string; after: string }, k: number): L10n {
  if (c.type !== "removed" && c.finding_id !== null && isFilingPath(c.path)) {
    const zh = filingLabelZh(config, c.path, c.after);
    if (zh !== null) return { en: c.after, zh };
  }
  return localize(`corrections.${k}.after`, c.after);
}

// ── Dates and times ──────────────────────────────────────────────────────────────────────────────

/** `late` (§4.5): published after `schedule.stale_after` on the brief's date. */
export function lateOf(date: IsoDate, publishedAt: string, config: Pick<LoadedConfig, "run">): boolean {
  return Date.parse(publishedAt) > at(date, config.run.schedule.stale_after);
}

// ── Disclosure (§4.4) ────────────────────────────────────────────────────────────────────────────

/** Every English string of a value: a plain string, and the `en` of an `L10n`; the Chinese half is never read. */
function englishStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) englishStrings(v, out);
  else if (isL10nShape(value)) out.push(value.en);
  else if (typeof value === "object" && value !== null) for (const v of Object.values(value)) englishStrings(v, out);
  return out;
}

const anthropicHosts = (config: Pick<LoadedConfig, "labs">): readonly string[] => config.labs.labs.find((l) => l.id === "anthropic")?.hosts ?? [];

/** True when `url` is on a host of `labs.json`'s `anthropic` entry. */
function onAnthropicHost(url: string, config: Pick<LoadedConfig, "labs">): boolean {
  const host = hostOf(url);
  return host !== null && anthropicHosts(config).some((h) => hostMatches(host, h));
}

/**
 * `mentionsAnthropic()` of a finding (§4.4): Anthropic or Claude as whole words in any English string of it (its sources' titles and
 * addresses and an `ai.systems` maker included), or a cited source on a host of `labs.json`'s `anthropic` entry. The same reading as
 * `disclosureOf()` in `scripts/ledger-seed.ts`, which `tests/apply.test.ts` holds this to on every stored finding.
 */
export function findingDisclosure(finding: Pick<Finding, "sources">, config: Pick<LoadedConfig, "labs">): boolean {
  return englishStrings(finding).some((s) => mentionsAnthropicText(s)) || finding.sources.some((s) => onAnthropicHost(s.url, config));
}

// ── Paths: the value a correction names ──────────────────────────────────────────────────────────

const INDEX = /^(?:0|[1-9][0-9]*)$/;

/** The value at a dotted path (`explainer.how_sure`, `sources.1.url`; list indices from 0), or null when the record has none. */
function valueAt(record: unknown, path: string): { readonly value: unknown } | null {
  let cur: unknown = record;
  for (const key of path.split(".")) {
    if (Array.isArray(cur)) {
      if (!INDEX.test(key) || Number(key) >= cur.length) return null;
      cur = cur[Number(key)];
    } else if (typeof cur === "object" && cur !== null && Object.hasOwn(cur, key)) {
      cur = (cur as Record<string, unknown>)[key];
    } else {
      return null;
    }
  }
  return { value: cur };
}

/** Sets the value at a dotted path of a record that has it (the parent exists, since `valueAt()` found the path). */
function setAt(record: unknown, path: string, value: unknown): void {
  const keys = path.split(".");
  const last = keys.pop()!;
  let cur = record as Record<string, unknown>;
  for (const key of keys) cur = (Array.isArray(cur) ? cur[Number(key)] : cur[key]) as Record<string, unknown>;
  if (Array.isArray(cur)) cur[Number(last)] = value;
  else cur[last] = value;
}

// ── Sources ──────────────────────────────────────────────────────────────────────────────────────

/** How the run saw an address (§8.12): the evidence's `seen_as` for the normalised URL, else "search", the weakest way. */
export function seenAsOf(evidence: Pick<Evidence, "seen_as"> | null | undefined, url: string): SeenAs {
  return evidence?.seen_as[normalizeUrl(url)] ?? "search";
}

/** A source as a draft or a script gives it; `affiliation` is a post's person's institution and absent (null) on every other kind (SPEC §4.3). */
type SourceFields = Pick<DraftSource, "kind" | "title" | "publisher" | "url" | "doi" | "published_at"> & { readonly affiliation?: string | null };

/**
 * The id, in the finding, of a source: the finding's own when it already holds the address (by `normalizeUrl()`), else the source
 * joins it as its next `s` source with `seen_as` and `added` D.
 */
function citeSource(f: Finding, src: SourceFields, seen: SeenAs, date: IsoDate): string {
  const held = f.sources.find((s) => normalizeUrl(s.url) === normalizeUrl(src.url));
  if (held !== undefined) return held.id;
  const id = `s${f.sources.length + 1}`;
  f.sources.push({
    id, kind: src.kind, title: src.title, publisher: src.publisher, affiliation: src.affiliation ?? null, url: src.url, doi: src.doi,
    published_at: src.published_at, seen_as: seen, added: date,
  });
  return id;
}

// ── The script's rung changes (§5.8) ─────────────────────────────────────────────────────────────

/**
 * The day file's `rung_changes` line for a script change (SPEC §4.5): the change as the brief listed it, with the `route` its entry carries
 * (`CHANGE_ROUTE`: a journal version of a preprint is `peer_review`, a retraction and an expression of concern have none).
 */
export function scriptDayRungChange(change: ScriptChange): DayRungChange {
  return { ...scriptRungChange(change), route: CHANGE_ROUTE[change.kind] };
}

/**
 * Writes each script rung change into its finding unless the finding already holds it (a data-only day file wrote it, or an earlier
 * run of this edition): the notice joins the finding as its next source, and the entry is the script's, recorded D. Returns the
 * day file's `rung_changes` lines (each with its route) for all of them, held or written, and marks the findings written in `touched`.
 */
export function applyScriptChanges(
  findings: Map<string, Finding>, script: readonly ScriptInput[], date: IsoDate, touched: Set<string>,
): DayRungChange[] {
  const lines: DayRungChange[] = [];
  for (const s of script) {
    const f = must(findings.get(s.change.finding_id), "NO_FINDING", `${s.change.finding_id} has a script rung change but is not stored`);
    const held = f.rung_history.some((r) => r.by === "script" && r.recorded === date && r.rung === s.change.to && r.date === s.change.date);
    if (!held) {
      const sid = citeSource(f, s.source, s.source.seen_as ?? "fetched", date);
      f.rung_history.push(clone(scriptRungEntry(s.change, sid, date)));
      f.rung = s.change.to;
      // A climb adds the published paper's DOI to the finding's own records, so that the notice checks follow it (SPEC §5.8, §4.4 `artefacts`).
      if (s.change.kind === "journal_version" && !f.artefacts.doi.includes(s.change.doi)) f.artefacts.doi.push(s.change.doi);
      touched.add(f.id);
    }
    lines.push(scriptDayRungChange(s.change));
  }
  return lines;
}

// ── A rerun of an edition (SPEC §8.7 `--force`) ──────────────────────────────────────────────────

/**
 * Takes what an earlier run of edition D wrote out of the stored findings and the glossary, so that a `--force` rerun of the edition
 * writes it again and not on top of it (SPEC §8.7: publish replaces a full edition only with `--force`). An earlier run left in a
 * finding that the edition names:
 *   - a finding it first published (`first_brief` D, no history, shown by no later edition): the file goes, and the glossary terms
 *     whose first finding it was go with it (this run defines the ones it needs again). It is returned in `dropped`; the caller
 *     deletes its file in the same commit. Its id stays used: ids are never reused (§4.3), so the rerun's new findings number on from it;
 *   - in any other finding: the agent's rung entries recorded D, the dated note D and the sources that only those cited, and D in
 *     `briefs` (with `first_brief` and `rung` following), so a returning note or a rung entry is never written twice. The finding is
 *     returned in `touched` and gets `updated` D.
 * The script's entries recorded D stay: the data-only edition wrote them, and `applyScriptChanges()` holds them. Corrections, reports and
 * the other terms stay as the earlier run left them (a correction is a published record, §4.10). On a first run of the edition nothing
 * carries these marks and nothing changes.
 *
 * A history seed or a catch-up finding that the earlier run listed as an item was not first published on D: it takes the second branch, so its
 * file stays and only D, the agent's entries and the dated note D come out. A term a dropped finding first used stays out of the drop only if no
 * finding that stays lists it; otherwise the rerun is refused (`ApplyError` TERM_IN_USE, naming the term and the finding), since the stored finding
 * would name a term the glossary no longer holds. The maps are changed in place, and a refusal leaves them as they were after the finding loop.
 */
export function rollbackEdition(
  findings: Map<string, Finding>, glossary: Map<string, Term>, date: IsoDate,
): { readonly dropped: string[]; readonly touched: Set<string>; readonly termsDropped: boolean } {
  const dropped: string[] = [];
  const touched = new Set<string>();
  for (const f of [...findings.values()]) {
    // A history seed or a catch-up finding was first published long before D whatever `first_brief` says (the schema dates both by `first_published`,
    // SPEC §4.3), so a day file that listed it only gave it D among its `briefs`: it is taken out of that list below, never deleted.
    if (f.first_brief === date && !f.history && !f.catch_up) {
      if (f.briefs.every((b) => b === date)) {
        findings.delete(f.id);
        dropped.push(f.id);
      }
      continue;
    }
    const shown = f.briefs.includes(date);
    const rungs = f.rung_history.filter((r) => !(r.by === "agent" && r.recorded === date));
    const notes = shown ? f.since_then.filter((n) => n.date !== date) : f.since_then;
    const cited = new Set<string>([
      ...rungs.map((r) => r.source_id), ...rungs.flatMap((r) => r.checks.map((c) => c.source_id)), ...notes.flatMap((n) => n.source_ids), ...f.go_deeper,
      ...f.ai.evidence.map((e) => e.source_id),
      ...f.reactions.map((r) => r.source_id), ...(f.figure === null ? [] : [f.figure.source_id]),
    ]);
    let sources = f.sources;
    while (sources.length > 0) {
      const last = sources[sources.length - 1]!;
      if (last.added !== date || last.seen_as === "seed" || cited.has(last.id)) break;
      sources = sources.slice(0, -1);
    }
    const briefs = f.briefs.filter((b) => b !== date);
    // A release the earlier run appended names a source it added (§4.12): once that source is gone the release goes with it.
    const held = new Set(sources.map((x) => normalizeUrl(x.url)));
    const released = sources.length === f.sources.length ? f.artefacts.released : f.artefacts.released.filter((u) => held.has(normalizeUrl(u)));
    if (rungs.length === f.rung_history.length && notes.length === f.since_then.length && sources.length === f.sources.length && briefs.length === f.briefs.length) continue;
    f.rung_history = rungs;
    f.since_then = notes;
    f.sources = sources;
    f.artefacts.released = released;
    f.briefs = briefs;
    f.rung = rungOf(rungs);
    f.first_brief = briefs[0] ?? null;
    touched.add(f.id);
  }
  const gone = new Set(dropped);
  const outTerms = [...glossary.values()].filter((t) => t.first_date === date && t.first_finding !== null && gone.has(t.first_finding));
  // A term the rerun takes out must be listed by no finding that stays: the stored finding would name a term the glossary lacks (XREF). That is a finding
  // another edition showed or one stored after D (such as a catch-up finding), so the rerun is refused, by ids, and a person resolves it first (SPEC §8.7).
  for (const t of outTerms) {
    const user = [...findings.values()].find((f) => f.terms.includes(t.id));
    if (user !== undefined) {
      throw new ApplyError("TERM_IN_USE", `the term ${t.id} was first used by ${t.first_finding}, which the rerun of ${date} takes out, and ${user.id} still lists it, so the edition is not replaced`);
    }
  }
  for (const t of outTerms) glossary.delete(t.id);
  return { dropped: dropped.sort(compareFindingIds), touched, termsDropped: outTerms.length > 0 };
}

// ── Ids (§4.3) ───────────────────────────────────────────────────────────────────────────────────

const pad4 = (n: number): string => String(n).padStart(4, "0");

/**
 * The id publish gives each `new-N` ref of a day draft: the field's code, the year of D and a counter across all fields within the
 * year, continuing after the highest counter any stored finding of that year holds (a stored id is never reused), assigned in
 * the order of the draft's `items` (the agent's; a day file has no story, SPEC §4.5).
 */
export function findingIdsFor(draft: Pick<DraftDay, "items" | "new_findings">, stored: readonly { readonly id: string }[], date: IsoDate): Record<string, string> {
  const year = date.slice(0, 4);
  let counter = 0;
  for (const f of stored) {
    const m = /^[a-z]+-(\d{4})-(\d{4})$/.exec(f.id);
    if (m !== null && m[1] === year) counter = Math.max(counter, Number(m[2]));
  }
  const ids: Record<string, string> = {};
  for (const ref of draft.items) {
    if (!ID_PATTERNS.newRef.test(ref)) continue;
    const nf = must(draft.new_findings.find((f) => f.ref === ref), "NO_REF", `${ref} is shown but new_findings does not define it`);
    counter += 1;
    if (counter > 9999) throw new ApplyError("ID_RANGE", `the ${year} counter is past 9999`);
    ids[ref] = `${FIELD_CODE_OF[nf.field]}-${year}-${pad4(counter)}`;
  }
  return ids;
}

// ── Corrections (§4.10) ──────────────────────────────────────────────────────────────────────────

const correctionNumber = (id: string): number => Number(/^C-(\d+)$/.exec(id)?.[1] ?? 0);
export const correctionId = (n: number): string => `C-${pad4(n)}`;
/** The next free C-NNNN number after `corrections`. */
export const nextCorrectionNumber = (corrections: readonly Pick<Correction, "id">[]): number =>
  corrections.reduce((n, c) => Math.max(n, correctionNumber(c.id)), 0) + 1;

/** Corrections by `date`, then id (§4.10). */
export function sortCorrections<C extends Pick<Correction, "id" | "date">>(cs: readonly C[]): C[] {
  return [...cs].sort((a, b) => byCodeUnit(a.date, b.date) || correctionNumber(a.id) - correctionNumber(b.id));
}

/** The order of corrections (§4.10): by `date`, then id. */
const compareCorrections = (a: Pick<Correction, "id" | "date">, b: Pick<Correction, "id" | "date">): number =>
  byCodeUnit(a.date, b.date) || correctionNumber(a.id) - correctionNumber(b.id);

/** A value a correction names, copied as its `before`: an `L10n` whole, any other single value as English text. */
function l10nOfValue(value: unknown, where: string): L10n {
  if (isL10nShape(value)) return { en: value.en, zh: value.zh };
  if (typeof value === "string") return { en: value, zh: null };
  if (typeof value === "number" || typeof value === "boolean") return { en: String(value), zh: null };
  throw new ApplyError("NO_VALUE", `${where} holds no single value to copy as before`);
}

/** The five keys that name the record a correction is about; exactly one is set (SPEC §4.10). */
type Target = Pick<Correction, "finding_id" | "edition_date" | "term_id" | "issue_id" | "learn_id">;
const sameTarget = (a: Target, b: Target): boolean =>
  a.finding_id === b.finding_id && a.edition_date === b.edition_date && a.term_id === b.term_id && a.issue_id === b.issue_id && a.learn_id === b.learn_id;
const targetName = (t: Target): string =>
  t.finding_id !== null ? t.finding_id
    : t.edition_date !== null ? `the ${t.edition_date} edition`
      : t.term_id !== null ? `the term ${t.term_id}`
        : t.issue_id !== null ? `the issue ${t.issue_id}` : `the Learn piece ${t.learn_id}`;

// ── The archive index (§4.10) ────────────────────────────────────────────────────────────────────

/**
 * An edition's row, replacing any row of its date: newest first; `finding_count` is the findings its story and items show, and for a day
 * file (which has no story) its `items` (SPEC §4.5, the day file: `finding_count` is the length of `items`).
 */
export function withEdition(
  editions: ArchiveIndex["editions"],
  b: Pick<WeekdayBrief, "date" | "edition" | "published_at" | "story" | "items"> | Pick<DayFile, "date" | "edition" | "published_at" | "items">,
): ArchiveIndex["editions"] {
  const story = "story" in b ? b.story : null;
  const row = { date: b.date, edition: b.edition, published_at: b.published_at, finding_count: (story === null ? 0 : 1) + b.items.length, corrected: false };
  return [...editions.filter((e) => e.date !== b.date), row].sort((a, c) => byCodeUnit(c.date, a.date));
}

/** Sets every edition's `corrected` from the corrections that name it by `edition_date` (§4.10). */
export function markCorrected(editions: ArchiveIndex["editions"], corrections: readonly Pick<Correction, "edition_date">[]): ArchiveIndex["editions"] {
  const dates = new Set(corrections.map((c) => c.edition_date));
  return editions.map((e) => ({ ...e, corrected: dates.has(e.date) }));
}

/** The addresses a record cites with the date each was added: a finding's or a brief's sources, never a removed address. */
function citedBy(sources: readonly { readonly url: string; readonly added: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of sources) {
    if (s.url === REMOVED_TEXT.en) continue;
    const key = normalizeUrl(s.url);
    const have = out.get(key);
    if (have === undefined || s.added < have) out.set(key, s.added);
  }
  return out;
}

/**
 * `archive-index.json` after an edition (§4.10). For each record the edition wrote (`findings`, the brief of D and the earlier
 * briefs it rewrote) the record's old references are taken off every address and its current sources put back: an address new to
 * the index gets `first_cited` (the earliest date a source of it was added), the snapshot's hash and read time when the run has one
 * (both or neither), and no link check yet; a known address keeps its `first_cited` (or takes an earlier one) and its check. A
 * reference is a finding id or `D/brief`; an address left with none is dropped (a removed address, a rerun's old citation); the
 * references of one address are in `compareFindingIds()` order and at most 20, the newest kept. The edition's row replaces any row of
 * its date, and `corrected` is set on every edition. Keys are in code-unit order.
 *
 * From R1 (SPEC §4.16) the index also lists `issues` (newest date first, then by id) and `learn` (by id): the lists given in `o.issues` and
 * `o.learn` (every stored one after the edition), else the previous index's own with `corrected` set again; a Learn piece in
 * `o.learnWritten` (written or rewritten by the call) has its sources registered under the ref `learn/<id>`, as a brief's under `D/brief`.
 * An issue cites no source, so it has no ref. A brief may be a day file. The references in `o.droppedRefs` (records the call takes out) are
 * taken off every address before the records above are put back.
 */
export function updateArchiveIndex(
  prev: ArchiveIndex | null,
  o: {
    readonly brief: Brief;
    readonly findings: readonly Finding[];
    readonly rewritten: readonly Brief[];
    readonly snapshots: SnapshotHashes;
    readonly corrections: readonly (Pick<Correction, "edition_date"> & { readonly issue_id?: string | null; readonly learn_id?: string | null })[];
    /** The stored briefs, for the edition rows of an index that does not exist yet. */
    readonly briefs: readonly Brief[];
    /** Every stored issue after the call; absent keeps the previous index's list. */
    readonly issues?: readonly Issue[];
    /** Every stored Learn piece after the call; absent keeps the previous index's list. */
    readonly learn?: readonly LearnPiece[];
    /** The Learn pieces the call wrote or rewrote: their sources are registered under `learn/<id>`. */
    readonly learnWritten?: readonly LearnPiece[];
    /**
     * References of records the call takes out (a finding id, a Learn piece's `learn/<id>`): taken off every address first, and an address left with
     * none is dropped, as a record the call rewrites loses its old references (SPEC §8.7: a rerun's rollback).
     */
    readonly droppedRefs?: readonly string[];
  },
): ArchiveIndex {
  const gone = new Set(o.droppedRefs ?? []);
  const entries = new Map(Object.entries(prev?.urls ?? {}).map(([k, e]) => [k, { ...clone(e), refs: e.refs.filter((r) => !gone.has(r)) }]));
  const records: { ref: string; cited: Map<string, string> }[] = [
    ...o.findings.map((f) => ({ ref: f.id, cited: citedBy(f.sources) })),
    ...[o.brief, ...o.rewritten].map((b) => ({ ref: `${b.date}/brief`, cited: citedBy(b.sources) })),
    ...(o.learnWritten ?? []).map((p) => ({ ref: `learn/${p.id}`, cited: citedBy(p.sources) })),
  ];
  const refs = new Set(records.map((r) => r.ref));
  for (const e of entries.values()) e.refs = e.refs.filter((r) => !refs.has(r));
  for (const { ref, cited } of records) {
    for (const [key, added] of cited) {
      let e = entries.get(key);
      if (e === undefined) {
        const snap = o.snapshots[key] ?? null;
        e = { first_cited: added, refs: [], sha256: snap?.sha256 ?? null, hashed_at: snap?.fetched_at ?? null, last_check: null };
        entries.set(key, e);
      } else if (added < e.first_cited) {
        e.first_cited = added;
      }
      if (e.sha256 === null && e.first_cited === o.brief.date) {
        const snap = o.snapshots[key] ?? null;
        if (snap !== null) {
          e.sha256 = snap.sha256;
          e.hashed_at = snap.fetched_at;
        }
      }
      e.refs.push(ref);
    }
  }
  const urls: ArchiveIndex["urls"] = {};
  for (const key of [...entries.keys()].sort(byCodeUnit)) {
    const e = entries.get(key)!;
    if (e.refs.length === 0) continue;
    urls[key] = { ...e, refs: [...new Set(e.refs)].sort(compareFindingIds).slice(-ARCHIVE_REFS_MAX) };
  }
  const base = prev?.editions ?? o.briefs.filter((b) => b.date !== o.brief.date).reduce<ArchiveIndex["editions"]>((rows, b) => withEdition(rows, b), []);
  const issueIds = new Set(o.corrections.map((c) => c.issue_id ?? null));
  const learnIds = new Set(o.corrections.map((c) => c.learn_id ?? null));
  const issues = o.issues === undefined
    ? (prev?.issues ?? []).map((e) => ({ ...e, corrected: issueIds.has(e.id) }))
    : sortIssueRows(o.issues.map((i) => issueRow(i, issueIds.has(i.id))));
  const learn = o.learn === undefined
    ? (prev?.learn ?? []).map((e) => ({ ...e, corrected: learnIds.has(e.id) }))
    : sortLearnRows(o.learn.map((p) => learnRow(p, learnIds.has(p.id))));
  return parsed(ArchiveIndex, { schema_version: 1, editions: markCorrected(withEdition(base, o.brief), o.corrections), issues, learn, urls }, "archive-index.json");
}

/** An issue's row of the archive index (SPEC §4.10): `corrected` is true when a stored correction names it by `issue_id`. */
export const issueRow = (i: Pick<Issue, "id" | "format" | "date" | "published_at" | "developments">, corrected: boolean): ArchiveIssue =>
  ({ id: i.id, format: i.format, date: i.date, published_at: i.published_at, development_count: i.developments.length, corrected });

/** A Learn piece's row of the archive index (SPEC §4.10): `corrected` is true when a stored correction names it by `learn_id`. */
export const learnRow = (p: Pick<LearnPiece, "id" | "kind" | "published" | "first_used">, corrected: boolean): ArchiveLearn =>
  ({ id: p.id, kind: p.kind, published: p.published, first_used: p.first_used, corrected });

/** The index's issue rows: newest `date` first, then by id (SPEC §4.16). */
export const sortIssueRows = (rows: readonly ArchiveIssue[]): ArchiveIssue[] => [...rows].sort((a, b) => byCodeUnit(b.date, a.date) || byCodeUnit(a.id, b.id));

/** The index's Learn rows: by id (SPEC §4.16). */
export const sortLearnRows = (rows: readonly ArchiveLearn[]): ArchiveLearn[] => [...rows].sort((a, b) => byCodeUnit(a.id, b.id));

// ── The page total (§4.12 WORDS, ZH_CHARS) ───────────────────────────────────────────────────────

const isRemoved = (v: L10n): boolean => v.en === REMOVED_TEXT.en && v.zh === REMOVED_TEXT.zh;

/**
 * The brief's `computed` (§4.5): `word_count` is the English words of the model prose its page shows (the Lead, an update, an idea,
 * an Also noted title, the deep dive, the big picture, the remarkable note and the strongest evidence against, and the title and
 * first four explainer parts of each finding it shows as new, with the story's background and could-lead too; a removed text counts
 * none); `zh_chars` the Chinese characters over the same strings, null for an English-only brief; `finding_count` the findings its
 * story and items show; `source_count` its own sources and those that its new findings added. A day file (SPEC §4.5) has no Lead, ideas,
 * also-noted lines, deep dive or review, and no story: its words are the updates and the new findings' parts, its `finding_count` its `items`.
 */
export function briefComputed(brief: Brief, findingBy: ReadonlyMap<string, Finding>): BriefComputed {
  const story = isDayFile(brief) ? null : brief.story;
  const shown = [...(story === null ? [] : [story]), ...brief.items];
  const parts: L10n[] = [...shown.flatMap((x) => (x.update === null ? [] : [x.update]))];
  if (!isDayFile(brief)) {
    parts.unshift(...brief.lead.map((x) => x.text));
    parts.push(...brief.ideas.map((x) => x.text), ...brief.also.map((x) => x.title), ...(brief.deep_dive === null ? [] : [brief.deep_dive.text]));
    const review = brief.review;
    if (review !== null) parts.push(review.big_picture, review.strongest_against.text, ...(review.remarkable === null ? [] : [review.remarkable.note]));
  }
  let newSources = 0;
  for (const item of shown) {
    if (!item.new) continue;
    const f = must(findingBy.get(item.finding_id), "NO_FINDING", `${item.finding_id} is shown as new but is not stored`);
    const e = f.explainer;
    parts.push(f.title, e.found, e.matters, ...(e.ai_helped === null ? [] : [e.ai_helped]), e.how_sure);
    if (story?.finding_id === f.id) parts.push(e.background, e.could_lead);
    newSources += f.sources.filter((s) => s.added === brief.date).length;
  }
  const counted = parts.filter((p) => !isRemoved(p));
  return {
    word_count: counted.reduce((n, p) => n + countWords(p.en), 0),
    zh_chars: brief.languages.zh ? counted.reduce((n, p) => n + countZhChars(p.zh ?? ""), 0) : null,
    finding_count: shown.length,
    source_count: brief.sources.length + newSources,
  };
}

// ── The issue's computed counts (§4.16) ──────────────────────────────────────────────────────────

/**
 * An issue's `computed` after a `removed` correction rewrote a text of it: `word_count` is the English words of its model prose (the week, each
 * development's text, the trend note and each `didnt_hold` entry; a removed text counts none), `zh_chars` the Chinese characters over the same
 * strings (null while the issue is English-only), `development_count` the length of `developments`. SPEC §4.16 does not say how an issue's
 * counts are made (they are not checked, as a brief's are not); this is the brief's own reading applied to the issue's page total.
 */
export function issueComputed(issue: Pick<Issue, "languages" | "week" | "developments" | "trend" | "didnt_hold">): Issue["computed"] {
  const parts = [issue.week, ...issue.developments.map((d) => d.text), issue.trend.text, ...issue.didnt_hold.map((d) => d.text)].filter((p) => !isRemoved(p));
  return {
    word_count: parts.reduce((n, p) => n + countWords(p.en), 0),
    zh_chars: issue.languages.zh ? parts.reduce((n, p) => n + countZhChars(p.zh ?? ""), 0) : null,
    development_count: issue.developments.length,
  };
}

// ── The week in review (§4.5) ────────────────────────────────────────────────────────────────────

/**
 * The S fields of a Monday review: the seven editions D - 7 to D - 1, each counted once, with every finding as corrections file it on
 * `date`. `field_counts` has a row for each field in `FIELDS` order: `reported` the findings (never a history entry) first briefed
 * in the week, `counted` those of them not filed as setbacks whose rung is now counted. `fell` is each finding with a rung entry
 * recorded in the week at disputed or retracted that is no first entry, no seed entry, no catch-up entry (`by` "catch_up", SPEC §4.16) and, for a finding a draft created (`history`
 * false), no entry of its own first brief (the lines the week's briefs list in `rung_changes`; a Ledger seed's entry recorded on the
 * day an edition first shows it is a change); `setbacks` the findings first briefed in the week, history entries left out, and filed
 * as setbacks.
 */
export function weekReview(
  findings: readonly Finding[], corrections: readonly Correction[], date: IsoDate,
): Pick<WeekReview, "field_counts" | "fell" | "setbacks"> {
  const from = addDays(date, -7);
  const inWeek = (d: string): boolean => d >= from && d < date;
  const first = findings.filter((f) => !f.history && f.first_brief !== null && inWeek(f.first_brief));
  const filed = (f: Finding): Finding => filedAs(f, corrections, date);
  const fell = new Set<string>();
  for (const f of findings) {
    f.rung_history.forEach((r, i) => {
      if (i === 0 || r.by === "seed" || r.by === "catch_up" || !inWeek(r.recorded) || (r.recorded === f.first_brief && !f.history)) return;
      if (isFellRung(r.rung)) fell.add(f.id);
    });
  }
  return {
    field_counts: FIELDS.map((field) => {
      const mine = first.filter((f) => filed(f).field === field);
      return { field, reported: mine.length, counted: mine.filter((f) => filed(f).kind !== "setback" && isCountedRung(f.rung)).length };
    }),
    fell: [...fell].sort(compareFindingIds),
    setbacks: first.filter((f) => filed(f).kind === "setback").map((f) => f.id).sort(compareFindingIds),
  };
}

// ── applyDraft() ─────────────────────────────────────────────────────────────────────────────────

export const sortedWorld = (w: {
  findings: Iterable<Finding>; glossary: Iterable<Term>; corrections: readonly Correction[]; reports: readonly Report[]; briefs: Iterable<Brief>; archive: ArchiveIndex | null;
  issues?: Iterable<Issue>; learn?: Iterable<LearnPiece>;
}): StoredWorld => ({
  findings: [...w.findings].sort((a, b) => compareFindingIds(a.id, b.id)),
  glossary: [...w.glossary].sort((a, b) => byCodeUnit(a.id, b.id)),
  corrections: sortCorrections(w.corrections),
  reports: [...w.reports].sort((a, b) => byCodeUnit(a.id, b.id)),
  briefs: [...w.briefs].sort((a, b) => byCodeUnit(a.date, b.date)),
  archive: w.archive,
  // Issues newest date first and Learn pieces by id, as the loader and the archive index order them (SPEC §4.10); absent stays absent.
  ...(w.issues === undefined ? {} : { issues: [...w.issues].sort((a, b) => byCodeUnit(b.date, a.date) || byCodeUnit(a.id, b.id)) }),
  ...(w.learn === undefined ? {} : { learn: [...w.learn].sort((a, b) => byCodeUnit(a.id, b.id)) }),
});

/** The rules' verdict as an error: the codes and places only, never a message (a message may name text). */
function invalid(what: string, result: ValidationResult): ApplyError {
  const shown = result.errors.slice(0, 5).map((x) => `${x.code} at ${x.path}`.slice(0, 140)).join("; ");
  return new ApplyError("STORED_INVALID", `${what} fails the stored-record rules (${result.errors.length} errors: ${shown})`, result.errors);
}

/**
 * Whether the stored weekly issue D can stand beside `after`, the world after a plain rerun's filing (SPEC §8.7 "A rerun of D"). The issue was written
 * from the day file D it found stored, a data-only one, so what the new day file changes under it that the issue's own rules read from the day files of
 * its window is the Breaking findings, which ISSUE_SECTIONS and ISSUE_FIELD_CAP ask. Both rules are asked with the stored issue and the window's Breaking
 * findings as `after` holds them, the functions the stored-record rules run, so this answer and `validateAll()`'s never differ on those two codes. An issue
 * that is not weekly has no such rule. A rung entry the filing records on D for the first finding of a Learn piece the issue published (LEARN_BASIS) is
 * not asked here: it is rare, and stage 9's `validateAll()` of the tree judges it.
 */
export function issueStandsBeside(issue: Issue, after: Pick<StoredWorld, "briefs" | "findings" | "corrections">): boolean {
  if (issue.format !== "weekly") return true;
  const ids = [...new Set(after.briefs
    .filter((b) => b.date >= issue.covers.from && b.date <= issue.covers.to)
    .flatMap((b) => (isDayFile(b) && b.breaking !== null ? [b.breaking] : [])))];
  const findingBy = new Map(after.findings.map((f) => [f.id, f]));
  const breaking = ids.flatMap((id) => {
    const f = findingBy.get(id);
    return f === undefined ? [] : [{ id, field: filedAs(f, after.corrections, issue.date).field }];
  });
  return issueSectionsProblems(issue, { weekFindings: null, breaking: ids, earlierLearn: [] }).length === 0 && issueFieldCapProblems(issue, breaking).length === 0;
}

/**
 * The records a morning's filing writes (SPEC §8.7; see the header): the day file and what it files. Does not check the draft: the
 * caller has validated it. Throws `ApplyError` for an input it cannot write and, last, when the result fails `validatePublished()`.
 *
 * A run that replaces an earlier run of D (`input.force`) takes the issue D out first. A plain rerun, the `resume` of a data-only day file, keeps it:
 * the issue stands beside the new day file when `issueStandsBeside()` says so, and otherwise the run is composed again as a replacement, so stage 9a
 * finds no issue and writes a new one, and the rerun does not end with a tree the stored-record rules refuse.
 */
export function applyDraft(i: ApplyInput): ContentChanges {
  const replace = i.force === true;
  const kept = applyEdition(i, replace);
  const issue = replace ? undefined : (i.world.issues ?? []).find((x) => x.id === i.date);
  if (issue === undefined || issueStandsBeside(issue, kept.world)) return kept;
  return applyEdition(i, true);
}

/** `applyDraft()`'s composition. `replaceIssue` runs `rollbackIssue()`: the issue D stored goes out of the world, with what only it wrote. */
function applyEdition(i: ApplyInput, replaceIssue: boolean): ContentChanges {
  const { date, draft, config, world } = i;
  if (i.zh !== undefined && i.zh !== null) throw new ApplyError("ZH_NOT_BUILT", "the Chinese join is built in P6; P3 passes no Chinese draft");
  if (draft.date !== date) throw new ApplyError("DATE", "the draft is for another date");
  const d = clone(draft);
  const englishOnly = true;
  const lt = localize;
  // A correction on a rung entry's route or on an issue's snapshot is the record of its date, put right only by a new dated entry or on the
  // finding's own page (SPEC §4.5, the correction path paragraph; §4.10 "A correction never moves a snapshot"): the validator refuses it (SCHEMA), and so does the write, whatever its caller.
  d.corrections.forEach((c, k) => {
    const problem = correctionTruthProblem(c);
    if (problem !== null) throw new ApplyError("SCHEMA", `correction ${k} of the draft is refused: ${problem.slice(0, 160)}`);
  });

  // A rerun of the edition first takes the earlier run's writes out: the issue D and what only it introduced, when the run replaces it
  // (`rollbackIssue()`, which changes nothing when no issue D is stored; a plain rerun keeps the issue, `applyDraft()`), then what the earlier filing
  // wrote (`rollbackEdition()`). The counter still counts the findings it drops, since an id is never reused (§4.3).
  const issueUndone: ReturnType<typeof rollbackIssue> = replaceIssue
    ? rollbackIssue(world, date)
    : { world, issuesDropped: [], learnDropped: [], learnRewritten: [], termsDropped: [] };
  const base = issueUndone.world;
  const findings = new Map(base.findings.map((f) => [f.id, clone(f)]));
  const glossary = new Map(base.glossary.map((t) => [t.id, clone(t)]));
  const storedIssues = new Map((base.issues ?? []).map((x) => [x.id, x]));
  const storedLearn = new Map((base.learn ?? []).map((x) => [x.id, x]));
  const storedDay = world.briefs.find((b) => b.date === date) ?? null;
  const touched = new Set<string>();
  const get = (id: string): Finding => must(findings.get(id), "NO_FINDING", `${id} is named but is not stored`);
  const seen = (url: string): SeenAs => seenAsOf(i.evidence, url);

  const undone = rollbackEdition(findings, glossary, date);
  for (const id of undone.touched) touched.add(id);

  const ids = findingIdsFor(d, world.findings, date);
  const idOf = (ref: string): string => (ID_PATTERNS.newRef.test(ref) ? must(ids[ref], "NO_REF", `${ref} has no id`) : ref);
  const briefSource = (sid: string): DraftDay["sources"][number] => must(d.sources.find((s) => s.id === sid), "NO_SOURCE", `the draft has no source ${sid}`);
  /** A source a returning note or an agent's rung entry cites: a finding's own (`s`), else a brief-level one (`b`) copied in. */
  const ownSource = (f: Finding, sid: string): string => {
    if (sid.startsWith("s")) return must(f.sources.find((s) => s.id === sid), "NO_SOURCE", `${f.id} has no source ${sid}`).id;
    const b = briefSource(sid);
    return citeSource(f, b, seen(b.url), date);
  };

  const changes: DayRungChange[] = [];
  const addRung = (f: Finding, r: DraftRung, key: string): void => {
    const from = f.rung;
    // `route` and `checks` are written on every entry from R1 (§4.3); each counted post of `checks` is one of the finding's own sources, or a
    // brief-level one copied in, as the entry's own source is. The day file's line carries the route of the entry it reports (§4.5).
    const source_id = ownSource(f, r.source_id);
    f.rung_history.push({
      rung: r.rung, date: r.date, recorded: date, source_id, route: r.route, checks: r.checks.map((c) => ({ source_id: ownSource(f, c.source_id), quote: c.quote })),
      by: "agent", note: r.note === null ? null : lt(key, r.note),
    });
    f.rung = r.rung;
    changes.push({ finding_id: f.id, from, to: r.rung, date: r.date, by: "agent", route: r.route });
  };

  // 1. The morning's script rung changes (§5.8), applied where the findings do not hold them yet, listed either way, with those a
  // stored data-only day file of D already lists. A line carried from a stored day file keeps its stored route; one carried from a stored
  // brief of an old format (the data-only edition of the morning R3 first ran) has none to keep.
  const carried: DayRungChange[] = (storedDay?.rung_changes ?? []).filter((c) => c.by === "script")
    .map((c): DayRungChange => ({ finding_id: c.finding_id, from: c.from, to: c.to, date: c.date, by: c.by, route: (c as Partial<DayRungChange>).route ?? null }));
  const scriptLines = applyScriptChanges(findings, i.script ?? [], date, touched);
  const lines = [...carried];
  for (const l of scriptLines) {
    if (!lines.some((c) => c.finding_id === l.finding_id && c.to === l.to && c.date === l.date)) lines.push(l);
  }
  changes.unshift(...lines);

  // 2. New findings, and the glossary terms they define.
  let glossaryChanged = undone.termsDropped || issueUndone.termsDropped.length > 0;
  for (const nf of d.new_findings) {
    const fid = idOf(nf.ref);
    const key = `new.${nf.ref}`;
    const f = parsed(Finding, {
      schema_version: 1,
      id: fid,
      field: nf.field,
      subfield: nf.subfield,
      kind: nf.kind,
      title: lt(`${key}.title`, nf.title),
      // A day file has no story: every finding a run writes is an item, and the 250-word story explainer never applies (SPEC §4.5, §4.12).
      depth: "item",
      explainer: {
        found: lt(`${key}.explainer.found`, nf.explainer.found),
        matters: lt(`${key}.explainer.matters`, nf.explainer.matters),
        ai_helped: nf.explainer.ai_helped === null ? null : lt(`${key}.explainer.ai_helped`, nf.explainer.ai_helped),
        how_sure: lt(`${key}.explainer.how_sure`, nf.explainer.how_sure),
        background: lt(`${key}.explainer.background`, nf.explainer.background),
        could_lead: lt(`${key}.explainer.could_lead`, nf.explainer.could_lead),
      },
      go_deeper: nf.go_deeper,
      ai: nf.ai,
      significance: nf.significance,
      big_if_holds: nf.big_if_holds === null ? null : lt(`${key}.big_if_holds`, nf.big_if_holds),
      rung: nf.rung_history.at(-1)!.rung,
      rung_history: nf.rung_history.map((r, k) => ({
        rung: r.rung, date: r.date, recorded: date, source_id: r.source_id, route: r.route, checks: r.checks.map((c) => ({ source_id: c.source_id, quote: c.quote })),
        by: "agent", note: r.note === null ? null : lt(`${key}.rung.${k}`, r.note),
      })),
      since_then: [],
      sources: nf.sources.map((s) => ({ ...s, seen_as: seen(s.url), added: date })),
      reactions: nf.reactions,
      artefacts: nf.artefacts,
      figure: nf.figure === null ? null : { ...nf.figure, alt: lt(`${key}.figure.alt`, nf.figure.alt) },
      who: nf.who,
      terms: nf.terms.map((t) => (t.new ? termIdOf(t.term) : t.id)),
      related: nf.related,
      first_published: nf.first_published,
      first_brief: date,
      briefs: [date],
      history: false,
      catch_up: false,
      ledger_frame: null,
      disclosure: false,
      applications: [],
      updated: date,
    }, `the new finding ${nf.ref}`);
    findings.set(fid, f);
    touched.add(fid);
    for (const t of nf.terms) {
      if (!t.new) {
        // A term only the issue D's Learn piece defined, which the rerun's rollback took out with the piece, and which this finding lists as an
        // existing one (the filing context shows the glossary as stored): the finding is now where it was first used, so the term stays (SPEC §8.7).
        const gone = glossary.has(t.id) || !issueUndone.termsDropped.includes(t.id) ? undefined : world.glossary.find((x) => x.id === t.id);
        if (gone !== undefined) {
          const fields = FIELDS.filter((x) => x === nf.field || gone.fields.includes(x));
          glossary.set(t.id, parsed(Term, { ...clone(gone), fields, first_finding: fid, first_learn: null, first_date: date }, `the term ${t.id}`));
          glossaryChanged = true;
        }
        continue;
      }
      const id = termIdOf(t.term);
      const have = glossary.get(id);
      if (have !== undefined && have.first_date !== date) throw new ApplyError("TERM_EXISTS", `the term ${id} is already in the glossary from another date`);
      glossary.set(id, parsed(Term, { id, en: { term: t.term, definition: t.definition }, zh: null, fields: [nf.field], first_finding: fid, first_date: date }, `the term ${id}`));
      glossaryChanged = true;
    }
  }

  // 3. Returning findings (a dated note, its new sources, a rung entry) and the agent's rung changes on findings not shown.
  for (const r of d.returning) {
    const f = get(r.finding_id);
    if (r.rung !== null) addRung(f, r.rung, `returning.${f.id}.rung`);
    f.since_then.push({ date, text: lt(`returning.${f.id}.update`, r.update), source_ids: r.source_ids.map((sid) => ownSource(f, sid)) });
    // The team's own released code, data or weights that this update adds join the finding's `artefacts.released` (§4.3), none twice.
    for (const url of r.released) {
      if (!f.artefacts.released.some((held) => normalizeUrl(held) === normalizeUrl(url))) f.artefacts.released.push(url);
    }
    touched.add(f.id);
  }
  for (const c of d.rung_changes) {
    const f = get(c.finding_id);
    addRung(f, c.rung, `rung.${f.id}`);
    touched.add(f.id);
  }

  // 4. Each finding the day file files (the draft's `items`) has D among its briefs, and a first brief. A finding that is only named (a rung
  // change, a correction, a report) keeps its `briefs`.
  for (const fid of new Set(d.items.map(idOf))) {
    const f = get(fid);
    if (!f.briefs.includes(date)) f.briefs = [...f.briefs, date].sort(byCodeUnit);
    f.first_brief = f.briefs[0]!;
    touched.add(fid);
  }

  // 5. Corrections get their ids, trigger and report here; `before` and the removals come after the day file exists (step 8).
  const decisions = d.report_decisions;
  const answeredBy = (k: number): string | null => {
    const own = d.corrections[k]!.report_id;
    const named = new Set([...(own === null ? [] : [own]), ...decisions.filter((x) => x.correction === k && x.outcome === "upheld").map((x) => x.report_id)]);
    if (named.size > 1) throw new ApplyError("REPORT_STATE", `correction ${k} of the draft answers more than one report`);
    return [...named][0] ?? null;
  };
  const flagged = i.flagged ?? [];
  const all: Correction[] = [...world.corrections];
  const fresh: Correction[] = [];
  const correctionIds: string[] = [];
  let nextNo = nextCorrectionNumber(world.corrections);
  d.corrections.forEach((c, k) => {
    const reportId = answeredBy(k);
    const after = correctionAfter(config, c, k);
    const reason = lt(`corrections.${k}.reason`, c.reason);
    const same = all.find((x) =>
      x.date === date && sameTarget(x, c) && x.type === c.type && x.path === c.path && x.after.en === after.en && x.reason.en === reason.en && x.report_id === reportId);
    if (same !== undefined) {
      correctionIds.push(same.id);
      return;
    }
    const recheck = c.type === "removed" && flagged.some((x) => sameTarget(x, c) && x.path === c.path);
    const made = parsed(Correction, {
      id: correctionId(nextNo++), date, finding_id: c.finding_id, edition_date: c.edition_date, term_id: c.term_id, issue_id: c.issue_id, learn_id: c.learn_id,
      type: c.type, path: c.path,
      before: { ...REMOVED_BEFORE }, after, reason, source_url: c.source_url, trigger: reportId !== null ? "reader_report" : recheck ? "recheck" : "editor", report_id: reportId,
    }, `the correction ${k}`);
    correctionIds.push(made.id);
    all.push(made);
    fresh.push(made);
  });

  // 6. Reports: the agent's decisions, and the correction that JL's upheld reports now have.
  const reports = world.reports.map((r) => clone(r));
  const reportBy = new Map(reports.map((r) => [r.id, r]));
  const reportsChanged = new Set<string>();
  const reportOf = (id: string): Report => must(reportBy.get(id), "NO_REPORT", `${id} is named but is not stored`);
  for (const x of decisions) {
    const r = reportOf(x.report_id);
    const rerun = r.status !== "open" && r.decided_by === "claude" && r.resolved_on === date;
    if (r.status !== "open" && !rerun) throw new ApplyError("REPORT_STATE", `${r.id} is not open`);
    r.status = x.outcome;
    r.decided_by = "claude";
    r.resolved_on = date;
    r.reason = lt(`reports.${r.id}.reason`, x.reason);
    r.correction_id = x.correction === null ? null : must(correctionIds[x.correction], "NO_REF", `decision on ${r.id} names correction ${x.correction}, which the draft lacks`);
    reportsChanged.add(r.id);
  }
  d.corrections.forEach((c, k) => {
    if (c.report_id === null) return;
    const r = reportOf(c.report_id);
    if (r.status !== "upheld" || r.decided_by !== "jl") throw new ApplyError("REPORT_STATE", `${r.id} is not a report that JL upheld`);
    const id = correctionIds[k]!;
    if (r.correction_id !== null && r.correction_id !== id) throw new ApplyError("REPORT_STATE", `${r.id} already has the correction ${r.correction_id}`);
    r.correction_id = id;
    reportsChanged.add(r.id);
  });
  const finalReports = reports.map((r) => (reportsChanged.has(r.id) ? parsed(Report, r, `the report ${r.id}`) : r));

  // 7. The day file, with its S fields. Its text is written here; `before`, the removals, `breaking` and `computed` follow.
  const item = (ref: string): DayFile["items"][number] => {
    const fid = idOf(ref);
    if (ID_PATTERNS.newRef.test(ref)) return { finding_id: fid, new: true, update: null };
    const r = must(d.returning.find((x) => x.finding_id === fid), "NO_REF", `${fid} is shown without a returning entry`);
    return { finding_id: fid, new: false, update: lt(`returning.${fid}.update`, r.update) };
  };
  const briefSources = d.sources.map((s) => ({ ...s, seen_as: seen(s.url), added: date }));
  const dayCorrections = sortCorrections(all.filter((x) => x.date === date));
  const items = d.items.map(item);
  // Newest first; a stable sort keeps the script's lines ahead of the agent's at one date (the order they were made in, SPEC §4.5).
  const sortedChanges = [...changes].sort((a, c) => byCodeUnit(c.date, a.date));
  const note = dayNote(items.length, i.screened ?? null);
  const b: DayFile = {
    schema_version: 2,
    date,
    edition: i.edition,
    format: RUN_FORMAT,
    languages: { en: true, zh: !englishOnly },
    published_at: i.publishedAt,
    late: lateOf(date, i.publishedAt, config),
    pace: { status: i.pace.status, metrics_file: `metrics/${date}.json` },
    items,
    rung_changes: sortedChanges,
    breaking: null,
    note: { ...note },
    corrections: dayCorrections.map((x) => ({
      id: x.id, finding_id: x.finding_id, edition_date: x.edition_date, term_id: x.term_id, issue_id: x.issue_id, learn_id: x.learn_id, type: x.type, reason: clone(x.reason),
    })),
    reports: finalReports.filter((r) => r.resolved_on === date && r.status !== "open")
      .sort((a, c) => byCodeUnit(a.id, c.id)).map((r) => ({ id: r.id, finding_id: r.finding_id, status: r.status as "upheld" | "rejected" })),
    sources: briefSources,
    status_note: statusNote({ edition: i.edition, englishOnly, feeds: i.feeds ?? [] }),
    computed: { word_count: 0, zh_chars: null, finding_count: 0, source_count: 0 },
    provenance: { run_id: i.runId, code_commit: i.codeCommit, data_cutoff: i.pace.data_cutoff },
  };

  // 8. Each new correction's `before`, then each `removed` one's rewrite (the finding, the edition's day file or brief, the term, the issue or
  // the Learn piece it names).
  const rewritten = new Map<string, Brief>();
  const rewrittenIssues = new Map<string, Issue>();
  const rewrittenLearn = new Map<string, LearnPiece>();
  const readIssue = (id: string): Issue =>
    rewrittenIssues.get(id) ?? must(storedIssues.get(id), "NO_ISSUE", `the issue ${id} is not stored`);
  const writeIssue = (id: string): Issue => {
    const held = rewrittenIssues.get(id);
    if (held !== undefined) return held;
    const copy = clone(must(storedIssues.get(id), "NO_ISSUE", `the issue ${id} is not stored`));
    rewrittenIssues.set(id, copy);
    return copy;
  };
  const readLearn = (id: string): LearnPiece =>
    rewrittenLearn.get(id) ?? must(storedLearn.get(id), "NO_LEARN", `the Learn piece ${id} is not stored`);
  const writeLearn = (id: string): LearnPiece => {
    const held = rewrittenLearn.get(id);
    if (held !== undefined) return held;
    const copy = clone(must(storedLearn.get(id), "NO_LEARN", `the Learn piece ${id} is not stored`));
    rewrittenLearn.set(id, copy);
    return copy;
  };
  const readBrief = (on: IsoDate): Brief => {
    if (on === date) return b;
    return rewritten.get(on) ?? must(world.briefs.find((x) => x.date === on), "NO_EDITION", `the ${on} edition is not stored`);
  };
  const writeBrief = (on: IsoDate): Brief => {
    if (on === date) return b;
    const held = rewritten.get(on);
    if (held !== undefined) return held;
    const copy = clone(must(world.briefs.find((x) => x.date === on), "NO_EDITION", `the ${on} edition is not stored`));
    rewritten.set(on, copy);
    return copy;
  };
  const beforeOf = (c: Correction): L10n => {
    if (c.type === "removed") return { ...REMOVED_BEFORE };
    const where = `${c.path} of ${targetName(c)}`;
    const earlierOnes = all.filter((x) => compareCorrections(x, c) < 0 && x.date <= date);
    if (c.finding_id !== null && isFilingPath(c.path)) {
      const id = valueAt(filedAs(get(c.finding_id), earlierOnes, date), c.path)?.value;
      if (typeof id !== "string") throw new ApplyError("NO_VALUE", `${where} has no value to copy as before`);
      return { en: id, zh: filingLabelZh(config, c.path, id) };
    }
    const earlier = earlierOnes.filter((x) => sameTarget(x, c) && x.path === c.path).sort(compareCorrections).at(-1);
    if (earlier !== undefined) return clone(earlier.after);
    if (c.finding_id !== null) return l10nOfValue(valueAt(get(c.finding_id), c.path)?.value, where);
    if (c.edition_date !== null) return l10nOfValue(valueAt(readBrief(c.edition_date), c.path)?.value, where);
    if (c.issue_id !== null) return l10nOfValue(valueAt(readIssue(c.issue_id), c.path)?.value, where);
    if (c.learn_id !== null) return l10nOfValue(valueAt(readLearn(c.learn_id), c.path)?.value, where);
    const t = must(glossary.get(c.term_id!), "NO_VALUE", `the term ${c.term_id} is not in the glossary`);
    return c.path === "term" ? { en: t.en.term, zh: t.zh?.term ?? null } : { en: t.en.definition, zh: t.zh?.definition ?? null };
  };
  const rewriteText = (record: unknown, c: Correction): void => {
    const held = valueAt(record, c.path)?.value;
    if (isL10nShape(held)) setAt(record, c.path, { ...REMOVED_TEXT });
    else if (typeof held === "string") setAt(record, c.path, REMOVED_TEXT.en);
    else throw new ApplyError("NO_VALUE", `${c.path} of ${targetName(c)} holds no text to remove`);
  };
  for (const c of [...fresh].sort(compareCorrections)) {
    c.before = beforeOf(c);
    if (c.type !== "removed") continue;
    if (c.finding_id !== null) {
      rewriteText(get(c.finding_id), c);
      touched.add(c.finding_id);
    } else if (c.edition_date !== null) {
      rewriteText(writeBrief(c.edition_date), c);
    } else if (c.issue_id !== null) {
      rewriteText(writeIssue(c.issue_id), c);
    } else if (c.learn_id !== null) {
      const piece = writeLearn(c.learn_id);
      rewriteText(piece, c);
      piece.updated = date; // `updated` is the last date that changed the file: a removed correction is one (SPEC §4.10)
    } else {
      const t = must(glossary.get(c.term_id!), "NO_VALUE", `the term ${c.term_id} is not in the glossary`);
      if (c.path !== "definition") throw new ApplyError("NO_VALUE", `${c.path} of the term ${c.term_id} cannot be removed`);
      t.en.definition = REMOVED_TEXT.en;
      if (t.zh !== null) t.zh.definition = REMOVED_TEXT.zh;
      glossaryChanged = true;
    }
  }

  // 9. Every finding written gets `updated` D and its `disclosure`; then the day file's `breaking` and `computed`, and an earlier brief's `computed` again.
  const finalFindings = new Map<string, Finding>();
  for (const f of findings.values()) {
    if (touched.has(f.id)) {
      f.updated = date;
      f.disclosure = findingDisclosure(f, config);
      finalFindings.set(f.id, parsed(Finding, f, `the finding ${f.id}`));
    } else {
      finalFindings.set(f.id, f);
    }
  }
  // `breaking` is the finding `breakingOf()` picks over the day's whole file (the script's lines carried from a data-only day file included),
  // from the findings as this commit stores them and every correction in force, the day's own among them (SPEC §4.5, §4.12 BREAKING): a
  // `significance` or `ai.role` correction of the day counts, and so does a fall the data-only day file already named, which stays while it is a candidate.
  b.breaking = breakingOf({ date, edition: i.edition, items: b.items, rung_changes: b.rung_changes }, { findings: finalFindings, corrections: all }, date);
  b.computed = briefComputed(b, finalFindings);
  const brief = parsed(DayFile, b, "the day file");
  const rewrittenBriefs = [...rewritten.values()].sort((x, y) => byCodeUnit(x.date, y.date)).map((rb) => {
    rb.computed = briefComputed(rb, finalFindings);
    return parsed(Brief, rb, `the ${rb.date} brief`);
  });
  // An issue or a Learn piece a removal rewrote: its counts again (an issue), the schema's check, and the Learn piece's `updated` (set above).
  const rewrittenIssueList = [...rewrittenIssues.values()].map((x) => parsed(Issue, { ...x, computed: issueComputed(x) }, `the issue ${x.id}`))
    .sort((x, y) => byCodeUnit(y.date, x.date) || byCodeUnit(x.id, y.id));
  const rewrittenLearnList = [...rewrittenLearn.values()].map((x) => parsed(LearnPiece, x, `the Learn piece ${x.id}`)).sort((x, y) => byCodeUnit(x.id, y.id));
  // The pieces a rolled-back issue's `first_used` was taken off join the pieces a removal rewrote (a piece both did is the removal's, which started from the rolled-back one).
  const rewrittenLearnIds = new Set(rewrittenLearnList.map((x) => x.id));
  const learnWritten = [...issueUndone.learnRewritten.filter((x) => !rewrittenLearnIds.has(x.id)), ...rewrittenLearnList].sort((x, y) => byCodeUnit(x.id, y.id));

  // 10. The world after the filing, the archive index, and the stored-record rules over all of it.
  const touchedFindings = [...touched].sort(compareFindingIds).map((id) => finalFindings.get(id)!);
  const finalCorrections = sortCorrections(all);
  const goneRefs = [...undone.dropped, ...issueUndone.learnDropped.map((id) => `learn/${id}`)];
  // The issues and Learn pieces after the call: the stored ones (less what the rollback took out) with the rewritten ones in place (absent when the world holds none to list).
  const issuesAfter = base.issues === undefined ? undefined : [...base.issues.filter((x) => !rewrittenIssues.has(x.id)), ...rewrittenIssueList];
  const learnAfter = base.learn === undefined ? undefined : [...base.learn.filter((x) => !rewrittenLearn.has(x.id)), ...rewrittenLearnList];
  const archiveIndex = updateArchiveIndex(base.archive, {
    brief, findings: touchedFindings, rewritten: rewrittenBriefs, snapshots: i.snapshots ?? {}, corrections: finalCorrections, briefs: world.briefs,
    ...(issuesAfter === undefined ? {} : { issues: issuesAfter }), ...(learnAfter === undefined ? {} : { learn: learnAfter }), learnWritten: rewrittenLearnList,
    droppedRefs: goneRefs,
  });
  const keptBriefs = world.briefs.filter((x) => x.date !== date && !rewritten.has(x.date));
  const after = sortedWorld({
    findings: finalFindings.values(), glossary: glossary.values(), corrections: finalCorrections, reports: finalReports,
    briefs: [...keptBriefs, ...rewrittenBriefs, brief], archive: archiveIndex,
    ...(issuesAfter === undefined ? {} : { issues: issuesAfter }), ...(learnAfter === undefined ? {} : { learn: learnAfter }),
  });
  const inputs = {
    findings: after.findings, terms: after.glossary, corrections: after.corrections, reports: after.reports, issues: after.issues ?? [], learn: after.learn ?? [], config,
  };
  const validation = validatePublished(brief, { ...inputs, publishing: date, fileDate: date });
  if (!validation.ok) throw invalid(`the ${date} day file and its records`, validation);
  for (const rb of rewrittenBriefs) {
    const result = validatePublished(rb, { ...inputs, publishing: null, fileDate: rb.date });
    if (!result.ok) throw invalid(`the rewritten ${rb.date} brief`, result);
  }

  return {
    brief,
    rewritten: rewrittenBriefs,
    issues: rewrittenIssueList,
    learn: learnWritten,
    findings: touchedFindings,
    dropped: undone.dropped,
    issuesDropped: issueUndone.issuesDropped,
    learnDropped: issueUndone.learnDropped,
    glossary: glossaryChanged ? parsed(GlossaryFile, { schema_version: 1, terms: after.glossary }, "glossary.json") : null,
    corrections: fresh.length > 0 ? parsed(CorrectionsFile, { schema_version: 1, corrections: after.corrections }, "corrections.json") : null,
    reports: reportsChanged.size > 0 ? parsed(ReportsFile, { schema_version: 1, reports: after.reports }, "reports.json") : null,
    archiveIndex,
    ids,
    world: after,
    validation: { ok: validation.ok, errors: validation.errors, warnings: validation.warnings, issues: validation.issues },
  };
}
