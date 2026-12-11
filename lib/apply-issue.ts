// Builds the Saturday issue's records in memory (SPEC §4.10, §4.16, §8.7): `applyIssue()` turns a validated `DraftIssue` and the stored world
// into the issue, its Learn piece, the glossary and the archive index, and `rollbackIssue()` takes a day's issue back out of the world (a
// forced rerun, or a day file replaced by a full edition). Pure like lib/apply.ts: it reads no file and no clock, and scripts/publish.ts
// writes what it returns.
//
// What `applyIssue()` does, by the sentence of SPEC §8.7:
//   - refuses a day that is no Saturday (NOT_SATURDAY), a date with no stored day file or brief (NO_DAY), an issue D that is already stored
//     unless the run replaces it (ISSUE_EXISTS), and a draft or context of another date (DATE); a replacing run first calls
//     `rollbackIssue()`, which refuses (ISSUE_CORRECTED) when a stored correction names the issue or a record the rollback would drop;
//   - writes publish's S fields: `id`, `format` weekly, `covers`, `languages`, `published_at`, `late`, each development's `field` and
//     `significance` (as corrections file the finding on D), `rung` and `route` (as the record stood on D), and `ladder`, `waiting` and
//     `waiting_total`, which come from `issueWindowFacts()`, the one function the issue context reads too, so the two cannot disagree;
//     `trend.metrics_file` (`metrics/D.json`), `disclosure`, `status_note`, `computed` and `provenance`;
//   - writes the Learn piece the issue names: a new one in full (its id `termIdOf()` of its title, `-2` to `-99` when taken; `l1` to `lN`
//     sources with `seen_as` and `added`; its new terms, `first_learn` the piece; `published`, `first_used` and `updated` D), or a stored
//     one that gains `first_used` D (and `updated`) when it had none, and is otherwise left as it is;
//   - writes `glossary.json` only when the terms changed, and the archive index with its `issues` and `learn` lists and the new piece's
//     sources registered under `learn/<id>`;
//   - judges all of it again as stored (`validatePublished()` with the issue and the piece as the records being published) before it
//     returns, so a caller never commits a record the stored-record rules would refuse.
//
// Pattern: lib/apply.ts (`applyDraft()`, `rollbackEdition()`, `updateArchiveIndex()`) and scripts/lib/catchup.ts (`buildCatchUpRecords()`, which builds
// an `Issue` and its `LearnPiece`s the same way for the special issue).

import { ZodError, type ZodType } from "zod";
import type { LoadedConfig } from "./config";
import {
  ApplyError, findingDisclosure, issueComputed, lateOf, localize, seenAsOf, sortedWorld, updateArchiveIndex,
  type ApplyErrorCode, type SnapshotHashes, type StoredWorld,
} from "./apply";
import { isSaturday } from "./dates";
import { byCodeUnit, termIdOf } from "./ids";
import { issueWindowFacts } from "./issue-window";
import { filedAs } from "./items";
import { changeEntry, rungAt, routeOf } from "./rungs";
import type { Brief } from "./schema/brief";
import type { IssueContext } from "./schema/context";
import type { FieldId, IsoDate, Rung } from "./schema/common";
import type { DraftIssue } from "./schema/draft-issue";
import type { Finding } from "./schema/finding";
import { GlossaryFile, Term } from "./schema/glossary";
import { Issue } from "./schema/issue";
import { LearnPiece } from "./schema/learn";
import { ArchiveIndex, type Evidence } from "./schema/misc";
import { mentionsAnthropicText } from "./text";
import { validatePublished } from "./validate-stored";
import type { ValidationResult } from "./validate";
import { FIELDS, statusNote } from "./vocab";

/** Everything `applyIssue()` reads: the draft and its context, the stored world, and the run's own facts. */
export interface ApplyIssueInput {
  date: IsoDate;
  draft: DraftIssue;
  context: IssueContext;
  /** How the run saw each cited address (`seen_as`), from `logs/D.issue-evidence.json`. */
  evidence?: Pick<Evidence, "seen_as"> | null;
  world: StoredWorld;
  config: LoadedConfig;
  publishedAt: string;
  runId: string;
  codeCommit: string;
  snapshots: SnapshotHashes;
  /** Replace an issue that is already stored (the hand `--issue --force`). */
  force?: boolean;
}

/**
 * What `applyIssue()` returns: the records to write and what the replaced issue's rollback dropped.
 *
 * The files to write are `issue` (`issues/D.json`, always), `learn` when `learnWritten`, each of `learnRewritten` (a piece that a rollback gave
 * back its unused state and the new issue does not name), `glossary` when it is not null and `archiveIndex`; the files to delete are
 * `learnDropped`'s (`learn/<id>.json`). `issuesDropped` is always empty: a replaced issue D is overwritten, not deleted, and `replaced` says
 * that it was. A Learn piece the new issue names again is in neither `learnDropped` nor `learnRewritten`, so no file is deleted and then written.
 */
export interface IssueChanges {
  issue: Issue;
  /** The Learn piece the issue names: a new one, or a stored one that gains `first_used`. */
  learn: LearnPiece;
  /** True when `learn` is a new piece the draft wrote (`draft.learn.new`); false when the draft names a stored piece. */
  learnIsNew: boolean;
  /** True when `learn` differs from the stored file (or there is none), so its file is written; false when the stored piece is left as it is. */
  learnWritten: boolean;
  /** True when an issue D was stored and this call replaced it (`force`). */
  replaced: boolean;
  /** The glossary after the new piece's terms, or null when it did not change. */
  glossary: GlossaryFile | null;
  archiveIndex: ArchiveIndex;
  /** The world with the issue and its Learn piece applied. */
  world: StoredWorld;
  issuesDropped: string[];
  learnDropped: string[];
  learnRewritten: LearnPiece[];
  validation: ValidationResult;
}

/** What `rollbackIssue()` returns: the world without the day's issue, and what it removed. */
export interface RollbackIssueResult {
  world: StoredWorld;
  issuesDropped: string[];
  learnDropped: string[];
  learnRewritten: LearnPiece[];
  termsDropped: string[];
}

// ── Helpers (lib/apply.ts keeps its own copies unexported) ────────────────────────────────────────

/** The rules' verdict as an error: the codes and places only, never a message (a message may name text). */
function invalid(what: string, result: ValidationResult): ApplyError {
  const shown = result.errors.slice(0, 5).map((x) => `${x.code} at ${x.path}`.slice(0, 140)).join("; ");
  return new ApplyError("STORED_INVALID", `${what} fails the stored-record rules (${result.errors.length} errors: ${shown})`, result.errors);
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

function must<T>(value: T | undefined | null, code: ApplyErrorCode, message: string): T {
  if (value === undefined || value === null) throw new ApplyError(code, message);
  return value;
}

const clone = <T>(value: T): T => structuredClone(value);

/** A value as JSON with every object's keys in code-unit order, so two records that differ only in key order compare equal. */
const stable = (value: unknown): string =>
  JSON.stringify(value, (_k, x: unknown) => (x !== null && typeof x === "object" && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => byCodeUnit(a, b))) : x));

const newestDate = (...dates: readonly IsoDate[]): IsoDate => dates.reduce((a, b) => (b > a ? b : a));

// ── rollbackIssue() ──────────────────────────────────────────────────────────────────────────────

/**
 * Takes the issue of `date` out of the world, with the Learn piece and glossary terms only it introduced (SPEC §8.7 "`--force` on a
 * Saturday"). What goes:
 *   - `issues/D.json`;
 *   - the Learn piece the issue names when it was first published on D and no other stored issue names it, with the glossary terms it first
 *     defined (`first_learn` that piece), and its rows and source references in the archive index;
 *   - the `first_used` the issue set on a stored piece (published earlier): the piece goes back to unused (`first_used` null, or the date of the
 *     earliest other issue that names it), and its `updated` to the newest of `published`, a `removed` correction of the piece, and `first_used`:
 *     `updated` is never null, and it was last moved by D's first use.
 * Refuses (`ApplyError` ISSUE_CORRECTED) when a stored correction names the issue, the dropped piece or a dropped term: the correction is a
 * published record that would point at nothing. The world it returns shares every record it did not change. A first run (no issue D stored)
 * is a no-op: the same `world` and empty lists.
 */
export function rollbackIssue(world: StoredWorld, date: IsoDate): RollbackIssueResult {
  const issues = world.issues ?? [];
  const mine = issues.find((x) => x.id === date);
  if (mine === undefined) return { world, issuesDropped: [], learnDropped: [], learnRewritten: [], termsDropped: [] };

  const learn = world.learn ?? [];
  const named = mine.learn === null ? undefined : learn.find((p) => p.id === mine.learn);
  const others = named === undefined ? [] : issues.filter((x) => x.id !== date && x.learn === named.id);
  const learnDropped: string[] = [];
  const learnRewritten: LearnPiece[] = [];
  if (named !== undefined) {
    if (named.published === date && others.length === 0) {
      learnDropped.push(named.id);
    } else if (named.first_used === date) {
      const firstUsed = others.length === 0 ? null : others.map((x) => x.date).sort(byCodeUnit)[0]!;
      const removals = world.corrections.filter((c) => c.learn_id === named.id && c.type === "removed").map((c) => c.date);
      const updated = newestDate(named.published, ...removals, ...(firstUsed === null ? [] : [firstUsed]));
      learnRewritten.push(parsed(LearnPiece, { ...clone(named), first_used: firstUsed, updated }, `the Learn piece ${named.id}`));
    }
  }

  const goneLearn = new Set(learnDropped);
  const termsDropped = world.glossary.filter((t) => t.first_learn !== null && goneLearn.has(t.first_learn)).map((t) => t.id).sort(byCodeUnit);
  const goneTerms = new Set(termsDropped);
  for (const c of world.corrections) {
    const about = c.issue_id === date ? `the issue ${date}`
      : (c.learn_id ?? null) !== null && goneLearn.has(c.learn_id!) ? `the Learn piece ${c.learn_id}`
        : c.term_id !== null && goneTerms.has(c.term_id) ? `the term ${c.term_id}` : null;
    if (about !== null) throw new ApplyError("ISSUE_CORRECTED", `${c.id} corrects ${about}, which the rollback of the issue ${date} would drop, so the issue is not replaced`);
  }

  const rewritten = new Map(learnRewritten.map((p) => [p.id, p]));
  const learnAfter = world.learn === undefined ? undefined : learn.filter((p) => !goneLearn.has(p.id)).map((p) => rewritten.get(p.id) ?? p);
  const archive = world.archive === null ? null : archiveAfterRollback(world.archive, date, goneLearn, rewritten);
  return {
    world: {
      ...world,
      glossary: goneTerms.size === 0 ? world.glossary : world.glossary.filter((t) => !goneTerms.has(t.id)),
      issues: issues.filter((x) => x.id !== date),
      ...(learnAfter === undefined ? {} : { learn: learnAfter }),
      archive,
    },
    issuesDropped: [date],
    learnDropped,
    learnRewritten,
    termsDropped,
  };
}

/** The archive index without issue D's row, a dropped piece's row and `learn/<id>` references, and with a rewritten piece's `first_used` (SPEC §4.10). */
function archiveAfterRollback(archive: ArchiveIndex, date: IsoDate, goneLearn: ReadonlySet<string>, rewritten: ReadonlyMap<string, LearnPiece>): ArchiveIndex {
  const gone = new Set([...goneLearn].map((id) => `learn/${id}`));
  const urls: ArchiveIndex["urls"] = {};
  for (const [url, e] of Object.entries(archive.urls)) {
    const refs = e.refs.filter((r) => !gone.has(r));
    // An address left with no reference is dropped, as `updateArchiveIndex()` drops it.
    if (refs.length > 0 || e.refs.length === 0) urls[url] = refs.length === e.refs.length ? e : { ...e, refs };
  }
  return parsed(ArchiveIndex, {
    ...archive,
    issues: archive.issues.filter((r) => r.id !== date),
    learn: archive.learn.filter((r) => !goneLearn.has(r.id)).map((r) => (rewritten.has(r.id) ? { ...r, first_used: rewritten.get(r.id)!.first_used } : r)),
    urls,
  }, "archive-index.json");
}

// ── applyIssue() ─────────────────────────────────────────────────────────────────────────────────

/**
 * A finding's rung and the entry that put it there, as the record stood on `date` (SPEC §5.6: an entry recorded later does not count). An issue keeps
 * what it said on its own morning, so a rerun of an older Saturday, after the finding climbed again, still reads the rung of that day.
 * Exported for its test, which reads an entry the stored-record rules would refuse on a whole record (a later entry on the same rung by another route).
 */
export function standingOn(f: Finding, date: IsoDate): { rung: Rung; entry: Finding["rung_history"][number] } {
  const cut = f.rung_history.filter((r) => r.recorded <= date);
  const history = cut.length > 0 ? cut : f.rung_history;
  const rung = rungAt(history, date) ?? history[history.length - 1]!.rung;
  return { rung, entry: changeEntry({ rung, rung_history: history }) };
}

/** The fields of the findings a piece is based on, in vocabulary order; every field when it is based on none (a concept card covers no field). */
function fieldsOfPiece(based: readonly string[], findingBy: ReadonlyMap<string, Finding>, f: (finding: Finding) => FieldId): FieldId[] {
  const own = new Set(based.flatMap((id) => (findingBy.has(id) ? [f(findingBy.get(id)!)] : [])));
  return FIELDS.filter((x) => (own.size === 0 ? true : own.has(x)));
}

/**
 * Builds the issue of Saturday `date` from a validated draft. Throws an `ApplyError` when the date is no Saturday (NOT_SATURDAY), the draft or the
 * context is for another date (DATE), the day file or brief is absent (NO_DAY), an issue D is stored and `force` is not set (ISSUE_EXISTS), a
 * rollback would orphan a correction (ISSUE_CORRECTED), a development names no stored finding (NO_FINDING), the draft names no stored Learn piece
 * (NO_LEARN), a new term already exists (TERM_EXISTS), a record does not parse (SCHEMA), the Learn id has no free suffix (ID_RANGE) or the
 * result fails the stored-record rules (STORED_INVALID).
 */
export function applyIssue(i: ApplyIssueInput): IssueChanges {
  const { date, draft, context, config, world } = i;
  if (!isSaturday(date)) throw new ApplyError("NOT_SATURDAY", `${date} is not a Saturday: the weekly issue is written on Saturdays`);
  if (draft.date !== date) throw new ApplyError("DATE", "the draft is for another date");
  if (context.date !== date) throw new ApplyError("DATE", "the issue context is for another date");
  const day: Brief = must(world.briefs.find((b) => b.date === date), "NO_DAY", `no day file or brief is stored for ${date}, so there is nothing for an issue to cover`);
  const replaced = (world.issues ?? []).some((x) => x.id === date);
  if (replaced && i.force !== true) throw new ApplyError("ISSUE_EXISTS", `the issue ${date} is already stored; only a forced run replaces it`);

  // A forced run takes the earlier issue out first (SPEC §8.7): the Learn piece only it published, the terms only that piece defined, the first use it set.
  const undone = rollbackIssue(world, date);
  const base = undone.world;
  const checkers = config.checkers.checkers;
  const findingBy = new Map(base.findings.map((f) => [f.id, f]));
  const filing = (f: Finding): Finding => filedAs(f, base.corrections, date);
  const mentions = (text: string): boolean => mentionsAnthropicText(text);

  // The week's facts: the same function the issue context reads, so `ladder`, `waiting` and `waiting_total` are what the agent was shown.
  const facts = issueWindowFacts(base, date, checkers);

  const developments = draft.developments.map((d, k) => {
    const f = must(findingBy.get(d.finding_id), "NO_FINDING", `${d.finding_id} is a development but is not stored`);
    const filed = filing(f);
    const standing = standingOn(f, date);
    return {
      finding_id: f.id,
      text: localize(`developments.${k}.text`, d.text),
      field: filed.field,
      significance: filed.significance,
      rung: standing.rung,
      route: routeOf(standing.entry, f, base.corrections, checkers),
    };
  });
  const week = localize("week", draft.week);
  const trend = { text: localize("trend.text", draft.trend.text), chart: draft.trend.chart, metrics_file: `metrics/${date}.json` };
  const didntHold = draft.didnt_hold.map((d, k) => ({ finding_id: d.finding_id, text: localize(`didnt_hold.${k}.text`, d.text) }));
  const disclosure: string[] = [];
  if (mentions(draft.week)) disclosure.push("week");
  draft.developments.forEach((d, k) => { if (mentions(d.text) || findingBy.get(d.finding_id)?.disclosure === true) disclosure.push(`developments.${k}`); });
  if (mentions(draft.trend.text)) disclosure.push("trend");
  draft.didnt_hold.forEach((d, k) => { if (mentions(d.text) || findingBy.get(d.finding_id)?.disclosure === true) disclosure.push(`didnt_hold.${k}`); });

  // The Learn piece the issue names, and the terms a new one defines.
  const glossary = new Map(base.glossary.map((t) => [t.id, t]));
  const storedLearn = new Map((base.learn ?? []).map((p) => [p.id, p]));
  const fresh = draft.learn.new;
  let piece: LearnPiece;
  if (fresh === null) {
    const named = must(storedLearn.get(draft.learn.id!), "NO_LEARN", `the Learn piece ${draft.learn.id} is not stored`);
    // A stored piece gains its first use, and `updated` with it; one that was used before is left exactly as it is.
    piece = named.first_used !== null ? named : parsed(LearnPiece, { ...clone(named), first_used: date, updated: newestDate(named.updated, date) }, `the Learn piece ${named.id}`);
  } else {
    const baseId = termIdOf(fresh.title);
    let id = baseId;
    for (let n = 2; storedLearn.has(id) && n <= 99; n += 1) id = `${baseId}-${n}`;
    if (storedLearn.has(id)) throw new ApplyError("ID_RANGE", `the Learn id ${baseId} and its suffixes -2 to -99 are all taken`);
    const sources = fresh.sources.map((s) => ({ ...s, affiliation: s.affiliation ?? null, seen_as: seenAsOf(i.evidence, s.url), added: date }));
    const fields = fieldsOfPiece(fresh.based_on, findingBy, (f) => filing(f).field);
    const termIds = fresh.terms.map((t) => {
      if (!t.new) return t.id;
      const tid = termIdOf(t.term);
      if (glossary.has(tid)) throw new ApplyError("TERM_EXISTS", `the term ${tid} is already in the glossary: list it by id, or give the new term another name`);
      glossary.set(tid, parsed(Term, {
        id: tid, en: { term: t.term, definition: t.definition }, zh: null, fields, first_finding: null, first_learn: id, first_date: date,
      }, `the term ${tid}`));
      return tid;
    });
    const probe = { title: fresh.title, text: fresh.text, terms: fresh.terms };
    piece = parsed(LearnPiece, {
      schema_version: 1,
      id,
      kind: fresh.kind,
      title: localize("learn.title", fresh.title),
      text: localize("learn.text", fresh.text),
      based_on: fresh.based_on,
      sources,
      terms: termIds,
      disclosure: findingDisclosure({ ...probe, sources } as unknown as Pick<Finding, "sources">, config) || fresh.based_on.some((fid) => findingBy.get(fid)?.disclosure === true),
      published: date,
      first_used: date,
      updated: date,
    }, `the new Learn piece ${id}`);
  }

  const issue = parsed(Issue, {
    schema_version: 1,
    id: date,
    format: "weekly",
    date,
    covers: facts.covers,
    languages: { en: true, zh: false },
    published_at: i.publishedAt,
    late: lateOf(date, i.publishedAt, config),
    week,
    developments,
    ladder: facts.ladder,
    waiting: facts.waiting,
    waiting_total: facts.waiting_total,
    trend,
    learn: piece.id,
    didnt_hold: didntHold,
    disclosure,
    status_note: statusNote({ edition: "full", englishOnly: true, feeds: [] }),
    computed: issueComputed({ languages: { en: true, zh: false }, week, developments, trend, didnt_hold: didntHold }),
    provenance: { run_id: i.runId, code_commit: i.codeCommit, data_cutoff: day.provenance.data_cutoff },
  }, `the issue ${date}`);

  // The world after the issue, the glossary and the archive index, and the stored-record rules over all of it.
  const terms = [...glossary.values()].sort((a, b) => byCodeUnit(a.id, b.id));
  const termsChanged = stable(terms) !== stable(world.glossary);
  const issuesAfter = [...(base.issues ?? []).filter((x) => x.id !== date), issue];
  const learnAfter = [...(base.learn ?? []).filter((p) => p.id !== piece.id), piece];
  const archiveIndex = updateArchiveIndex(base.archive, {
    brief: day, findings: [], rewritten: [], snapshots: i.snapshots, corrections: base.corrections, briefs: base.briefs,
    issues: issuesAfter, learn: learnAfter, learnWritten: fresh === null ? [] : [piece],
  });
  const after = sortedWorld({
    findings: base.findings, glossary: terms, corrections: base.corrections, reports: base.reports, briefs: base.briefs, archive: archiveIndex,
    issues: issuesAfter, learn: learnAfter,
  });
  const validation = validatePublished(day, {
    findings: after.findings, terms: after.glossary, corrections: after.corrections, reports: after.reports, issues: after.issues ?? [], learn: after.learn ?? [],
    config, publishing: date, fileDate: date,
  });
  if (!validation.ok) throw invalid(`the ${date} issue and its records`, validation);

  const before = (world.learn ?? []).find((p) => p.id === piece.id);
  return {
    issue,
    learn: piece,
    learnIsNew: fresh !== null,
    learnWritten: before === undefined || stable(before) !== stable(piece),
    replaced,
    glossary: termsChanged ? parsed(GlossaryFile, { schema_version: 1, terms }, "glossary.json") : null,
    archiveIndex,
    world: after,
    issuesDropped: [],
    // The piece the new issue names is overwritten or left as it was, so no file of it is deleted or restored.
    learnDropped: undone.learnDropped.filter((id) => id !== piece.id),
    learnRewritten: undone.learnRewritten.filter((p) => p.id !== piece.id),
    validation: { ok: validation.ok, errors: validation.errors, warnings: validation.warnings, issues: validation.issues },
  };
}
