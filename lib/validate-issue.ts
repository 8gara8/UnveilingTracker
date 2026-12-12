// The validator's entry point for the Saturday issue's draft (SPEC §4.5, §4.12, §8.6): `validateIssueDraft()` and `issueCitedUrls()`.
//
// An issue draft (`drafts/D.issue.json`, `DraftIssue`) is judged against the issue context the pass was given (`IssueContext`, SPEC §4.15), the run's
// evidence, the metrics file and the stored records the stage reads from `content/`. The door is the English draft's (SCHEMA, then the invisible characters),
// and the rules are the issue's own: the pure checks of lib/rules/issues.ts (ISSUE_SECTIONS, ISSUE_FIELD_CAP, ISSUE_ORDER, LEARN_BASIS) over the draft's
// paths, the pure word, reading and number checks (`fieldBudgetIssues()`, `issueWordIssues()`, `gradeIssueStrings()`, `numberSourcedIssues()`) and the
// safety lists over `draftIssueInventory()`, run as the registry's own rules (SENTENCE_LENGTH, HYPE_WORDS, NO_EM_DASH, DUAL_USE, SECRET_LIKE, CANARY and
// BLOCKED_HOST, in published mode on an input whose strings are the draft's), so that the draft is judged by the code that judges the stored issue. The new
// Learn piece's sources (SOURCE_IDS, SOURCE_URL, PRIMARY_ONLY, SOURCE_SEEN) and terms (TERM_DEFINED) are judged here, since no stored record holds them yet.
//
// Last, when the caller gives the stored world (`IssueDraftInputs.world`), the issue is built in memory with `applyIssue()` and judged as publish will
// judge it (`validatePublished()` with the issue, the piece and the terms as the records being published): what that finds on the issue, the new piece
// and its new terms is reported at the draft's own paths, so that a text rule that only runs on stored records is repaired and not first met at publish
// (SPEC §8.2 stage 9a). No code is added: each issue is the code the stored-record run gives it.
//
// Pure: no file, no clock, no network; every input is an argument.

import { ApplyError, type SnapshotHashes, type StoredWorld } from "./apply";
import { applyIssue } from "./apply-issue";
import type { LoadedConfig } from "./config";
import { termIdOf } from "./ids";
import { articleTypeFits, primaryProblem } from "./primary";
import { rungAt } from "./rungs";
import {
  issueFieldCapProblems, issueLearnChoiceProblems, issueOrderProblems, issueSectionsProblems, issueTrendChartProblems, learnBasisProblems, learnFirstFacts,
  type Problem,
} from "./rules/issues";
import { RULES } from "./rules/index";
import { buildPublishedInput, runRules, sortIssues } from "./rules/run";
import { shown } from "./rules/shared";
import { sourceUrlProblem } from "./rules/sources";
import { draftIssueInventory, readingStrings, modelProse } from "./rules/strings";
import { error, list, plural, warning, type PublishedInput, type StoredRecords, type ValidationIssue } from "./rules/types";
import { fieldBudgetIssues, gradeIssueStrings, issueWordIssues, jargonUsed, sameTerm, usesTerm } from "./rules/words";
import { numberSourcedIssues, type NumberSubject } from "./rules/grounding";
import type { Finding } from "./schema/finding";
import type { IssueContext } from "./schema/context";
import { TERM_ID_MAX } from "./schema/common";
import { DraftIssue, type DraftLearn } from "./schema/draft-issue";
import type { MetricsFile } from "./schema/metrics";
import type { Evidence } from "./schema/misc";
import { blockedEntry, normalizeUrl } from "./urls";
import { doorIssues, invisibleIssues, schemaIssues, toResult, type ValidationResult } from "./validate";

/** Everything `validateIssueDraft()` reads besides the draft, from memory (SPEC §8.2 stage 9a) or from files through scripts/validate.ts. */
export interface IssueDraftInputs {
  /** The copy in memory, never `drafts/issue-context.json` (SPEC §4.15). */
  context: IssueContext;
  /** `logs/D.issue-evidence.json`; absent or null skips the rules that need it, with one INPUT_MISSING warning. */
  evidence?: Evidence | null;
  /** The metrics file for D, committed or staged; absent or null skips the rules that need it. */
  metrics?: MetricsFile | null;
  /** The stored records the draft names, which the stage reads from `content/`; null when they could not be read. */
  stored: StoredRecords | null;
  config: LoadedConfig;
  /** The date in a `YYYY-MM-DD.issue.json` file name, when a file is validated. */
  fileDate?: string | null;
  /**
   * The whole stored world as publish reads it (`readWorld()`), for the in-memory publish check; absent or null skips that check (the pure checks still
   * run). An issue D that the world already stores is replaced in memory, as a forced rerun replaces it.
   */
  world?: StoredWorld | null;
  /** What the in-memory publish check stamps on the issue it builds and never stores; each has a default that passes the schema (the run id of the date at 00:00:00, an all-zero commit). */
  publish?: { publishedAt?: string; runId?: string; codeCommit?: string; snapshots?: SnapshotHashes };
}

// ── The rules that read the draft's strings ──────────────────────────────────────────────────────

/**
 * The codes the registry's own rules judge on the draft's strings (SPEC §4.12 "Stored records": each reads `input.inventory` and the findings' views, so a
 * published-mode input with `draftIssueInventory()` for its inventory is judged by the code that judges the stored issue). WORDS, READING_LEVEL and
 * NUMBER_SOURCED are the pure functions above and TERM_DEFINED and the sources are this file's, since each reads the draft's own record.
 */
const STRING_RULE_CODES: ReadonlySet<string> = new Set(["SENTENCE_LENGTH", "HYPE_WORDS", "NO_EM_DASH", "DUAL_USE", "SECRET_LIKE", "CANARY", "BLOCKED_HOST"]);

/** What a draft run reads of the stored findings: the views of a development's finding (a Landmark may say "breakthrough", numbered steps are read on a biology finding). */
function stringInput(draft: DraftIssue, inputs: IssueDraftInputs): PublishedInput {
  const stored = inputs.stored;
  const base = buildPublishedInput(null, {
    findings: stored?.findings ?? [], terms: stored?.terms ?? [], corrections: stored?.corrections ?? [], reports: [], issues: [], learn: [],
  }, { config: inputs.config, date: draft.date, publishing: draft.date });
  return { ...base, inventory: draftIssueInventory(draft) };
}

// ── What the context and the stored records say of a finding ─────────────────────────────────────

interface Facts {
  readonly context: ReadonlyMap<string, IssueContext["findings"][number]>;
  readonly stored: ReadonlyMap<string, Finding>;
  /** Every id the run knows besides the context's findings: the ladder's, the waiting claims', the Learn candidates' and the stored findings'. */
  readonly known: ReadonlySet<string>;
  /** True when the stored findings were given, so an id outside every list is certainly no finding. */
  readonly complete: boolean;
}

function factsOf(context: IssueContext, stored: StoredRecords | null): Facts {
  const inContext = new Map(context.findings.map((f) => [f.id, f] as const));
  const inStored = new Map((stored?.findings ?? []).map((f) => [f.id, f] as const));
  const known = new Set<string>([
    ...inContext.keys(), ...inStored.keys(), ...context.ladder.map((m) => m.finding_id), ...context.waiting.map((w) => w.finding_id),
    ...context.learn.candidates.map((c) => c.id), ...context.breaking,
  ]);
  return { context: inContext, stored: inStored, known, complete: stored !== null };
}

/** The sources of a finding the run can read: the context's copy, else the stored record's. */
function sourcesOf(facts: Facts, id: string): { label: string; url: string }[] {
  const sources = facts.context.get(id)?.sources ?? facts.stored.get(id)?.sources ?? [];
  return sources.map((s) => ({ label: `${id} ${s.id}`, url: s.url }));
}

const problemIssues = (code: string, problems: readonly Problem[], at: (path: string) => string = (p) => p): ValidationIssue[] =>
  problems.map((p) => error(code, at(p.path), p.message, p.hint));

/** Re-aims the paths of problems found on a filtered list of developments at the draft's own indices. */
function remapped(problems: readonly Problem[], keep: readonly number[]): Problem[] {
  return problems.map((p) => ({ ...p, path: p.path.replace(/^developments\[(\d+)\]/, (_m, n: string) => `developments[${keep[Number(n)] ?? Number(n)}]`) }));
}

// ── DATE_MISMATCH ────────────────────────────────────────────────────────────────────────────────

/**
 * DATE_MISMATCH on an issue draft (SPEC §4.12): its `date` is the issue context's and the file's name when it has one; its `generated_at` is within the
 * context's `built_at` and `deadline`, both inclusive (the pass starts after the context is built and must finish by its deadline).
 */
function dateIssues(draft: DraftIssue, inputs: IssueDraftInputs): ValidationIssue[] {
  const { context, fileDate } = inputs;
  const out: ValidationIssue[] = [];
  if (draft.date !== context.date) {
    out.push(error("DATE_MISMATCH", "date", `date is ${draft.date} but the issue context's date is ${context.date}; set "date" to "${context.date}".`,
      "The issue date is the context's date, the Saturday, never the date of the news."));
  } else if (fileDate !== undefined && fileDate !== null && draft.date !== fileDate) {
    out.push(error("DATE_MISMATCH", "date", `date is ${draft.date} but the file is named ${fileDate}.issue.json; they must match.`));
  }
  // A timestamp that does not parse is NaN, and every comparison with NaN is false: the schema reports it, not this rule.
  const written = Date.parse(draft.generated_at);
  const range = `between ${context.built_at} and ${context.deadline}`;
  if (written < Date.parse(context.built_at)) {
    out.push(error("DATE_MISMATCH", "generated_at",
      `generated_at is ${draft.generated_at}, before the issue context was built at ${context.built_at} (Asia/Taipei); set it to when you finished, ${range}.`));
  } else if (written > Date.parse(context.deadline)) {
    out.push(error("DATE_MISMATCH", "generated_at",
      `generated_at is ${draft.generated_at}, after the deadline ${context.deadline} (Asia/Taipei); set it to when you finished, ${range}.`));
  }
  return out;
}

// ── REF_UNKNOWN, ISSUE_SECTIONS, ISSUE_FIELD_CAP, ISSUE_ORDER ────────────────────────────────────

/** The index of each development, didn't-hold entry and based-on id that names no finding the run knows (REF_UNKNOWN). */
function refIssues(draft: DraftIssue, facts: Facts): { issues: ValidationIssue[]; unknownDevelopments: Set<number> } {
  const out: ValidationIssue[] = [];
  const unknownDevelopments = new Set<number>();
  const unknown = (id: string): boolean => !facts.known.has(id);
  const listed = "the context's findings, ladder, waiting claims or Learn candidates, or a stored finding";
  draft.developments.forEach((d, i) => {
    if (!unknown(d.finding_id)) return;
    unknownDevelopments.add(i);
    out.push(error("REF_UNKNOWN", `developments[${i}].finding_id`,
      `developments[${i}].finding_id is ${shown(d.finding_id)}, which is no finding of the issue context (${listed}). Name a finding of the context's findings list; never invent an id.`));
  });
  draft.didnt_hold.forEach((d, i) => {
    if (!unknown(d.finding_id)) return;
    out.push(error("REF_UNKNOWN", `didnt_hold[${i}].finding_id`,
      `didnt_hold[${i}].finding_id is ${shown(d.finding_id)}, which is no finding of the issue context (${listed}). Name a finding of the context's ladder that fell; never invent an id.`));
  });
  // A based_on id may be any stored finding, so it is judged only by a run that holds them.
  draft.learn.new?.based_on.forEach((id, i) => {
    if (!facts.complete || !unknown(id)) return;
    out.push(error("REF_UNKNOWN", `learn.new.based_on[${i}]`,
      `learn.new.based_on[${i}] is ${shown(id)}, which is no stored finding and no finding of the issue context. Name a finding that exists; never invent an id.`));
  });
  return { issues: out, unknownDevelopments };
}

function structureIssues(draft: DraftIssue, inputs: IssueDraftInputs, facts: Facts): ValidationIssue[] {
  const { context } = inputs;
  const out: ValidationIssue[] = [];
  const refs = refIssues(draft, facts);
  out.push(...refs.issues);

  const sections = issueSectionsProblems({
    format: "weekly",
    developments: draft.developments.map((d) => ({ finding_id: d.finding_id, rung: facts.context.get(d.finding_id)?.rung ?? "preprint" })),
    ladder: context.ladder.map((m) => ({ finding_id: m.finding_id, to: m.to })),
    learn: draft.learn.id ?? (draft.learn.new === null ? null : termIdOf(draft.learn.new.title)),
    didnt_hold: draft.didnt_hold.map((d) => ({ finding_id: d.finding_id })),
  }, { weekFindings: new Set(context.findings.map((f) => f.id)), breaking: context.breaking, earlierLearn: [] })
    // An id that names no finding at all is REF_UNKNOWN's, not also a finding that is not of the week.
    .filter((p) => {
      const at = /^developments\[(\d+)\]\.finding_id$/.exec(p.path);
      return !(at !== null && refs.unknownDevelopments.has(Number(at[1])) && p.message.includes("not one of the week's findings"));
    });
  out.push(...problemIssues("ISSUE_SECTIONS", sections));
  out.push(...problemIssues("ISSUE_SECTIONS", issueLearnChoiceProblems(
    { id: draft.learn.id, isNew: draft.learn.new !== null }, context.learn.stored.map((l) => l.id), [],
  )));
  out.push(...problemIssues("ISSUE_SECTIONS", issueTrendChartProblems(draft.trend.chart, context.trend.charts)));

  const known: number[] = [];
  draft.developments.forEach((d, i) => { if (facts.context.has(d.finding_id)) known.push(i); });
  const filed = known.map((i) => facts.context.get(draft.developments[i]!.finding_id)!);
  out.push(...problemIssues("ISSUE_FIELD_CAP", remapped(issueFieldCapProblems(
    { format: "weekly", developments: filed.map((f) => ({ finding_id: f.id, field: f.field })) },
    context.breaking.flatMap((id) => { const f = facts.context.get(id); return f === undefined ? [] : [{ id, field: f.field }]; }),
  ), known)));
  out.push(...problemIssues("ISSUE_ORDER", remapped(issueOrderProblems(filed.map((f) => ({ finding_id: f.id, significance: f.significance }))), known)));
  return out;
}

// ── The new Learn piece ──────────────────────────────────────────────────────────────────────────

/** LEARN_BASIS on `learn.new`: its first finding's rung and kind on the issue's date, read from the stored record when the run holds it, else the context's. */
function learnBasisIssues(draft: DraftIssue, inputs: IssueDraftInputs, facts: Facts): ValidationIssue[] {
  const piece = draft.learn.new;
  if (piece === null) return [];
  const firstId = piece.based_on[0];
  let first = null;
  if (firstId !== undefined) {
    const stored = facts.stored.get(firstId);
    const context = facts.context.get(firstId);
    if (stored !== undefined) first = learnFirstFacts(stored, inputs.stored?.corrections ?? [], draft.date);
    else if (context !== undefined) first = { rung: rungAt(context.rung_history, draft.date), kind: context.kind };
  }
  return problemIssues("LEARN_BASIS", learnBasisProblems({ id: null, kind: piece.kind, title: piece.title, based_on: piece.based_on, published: draft.date }, first),
    (p) => `learn.new.${p}`);
}

/**
 * The new piece's sources, judged as a finding's are (SPEC §4.12 "The new records under the other codes"): SOURCE_IDS (`l1` to `lN` in order, no gaps), SOURCE_URL
 * (https, no user info, no redirect or archive link, no URL twice in the piece), PRIMARY_ONLY (the URL test for the source's kind and, with the run's evidence, the
 * type check) and SOURCE_SEEN (the address is in the evidence, and a post has page text there). BLOCKED_HOST is the registry rule's, over the inventory. One code
 * for each problem: a URL that SOURCE_URL fails or that a blocked host matches is not judged again.
 */
function sourceIssues(piece: DraftLearn, inputs: IssueDraftInputs): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const { config } = inputs;
  const evidence = inputs.evidence ?? null;
  const misplaced = piece.sources.flatMap((s, i) => (s.id === `l${i + 1}` ? [] : [i]));
  if (misplaced.length > 0) {
    const first = misplaced[0]!;
    const more = misplaced.length > 1 ? ` ${misplaced.length} of the ${piece.sources.length} sources are out of place.` : "";
    out.push(error("SOURCE_IDS", `learn.new.sources[${first}].id`,
      `learn.new.sources[${first}].id is "${piece.sources[first]!.id}" but must be "l${first + 1}": source ids run l1, l2, l3 in array order with no gaps or repeats.${more}`,
      "Renumber the sources."));
  }
  const firstOf = new Map<string, string>();
  const seenKeys = new Set(evidence?.urls.map((u) => normalizeUrl(u)) ?? []);
  piece.sources.forEach((s, k) => {
    const at = `learn.new.sources[${k}].url`;
    const problem = sourceUrlProblem(s.url);
    if (problem !== null) out.push(error("SOURCE_URL", at, `${s.id}'s URL ${problem}. Found: ${shown(s.url)}`));
    const key = normalizeUrl(s.url);
    const earlier = firstOf.get(key);
    if (earlier === undefined) firstOf.set(key, s.id);
    else out.push(error("SOURCE_URL", at, `${s.id} has the same URL as ${earlier} (${shown(key)}). Cite ${earlier} wherever ${s.id} is cited, remove ${s.id} and renumber the later ids.`));
    if (problem !== null || blockedEntry(s.url) !== null) return;
    const refused = primaryProblem(s.url, s.kind, config);
    if (refused !== null) {
      out.push(error("PRIMARY_ONLY", at, `${s.id} (kind "${s.kind}"): ${refused.message}`,
        "Cite a page that the allowlist in your context lists for the source's kind (a paper's page on its publisher, a preprint server, a registry, the lab's or institution's own site), never press."));
    } else if (evidence !== null) {
      const check = articleTypeFits(s.url, s.kind, evidence, config);
      if (check.status === "fail") {
        const landing = check.landing === null ? "" : ` It lands on ${shown(check.landing)}.`;
        out.push(error("PRIMARY_ONLY", at, `${s.id} (kind "${s.kind}"): ${check.message}${landing}`,
          "Cite a page that the allowlist in your context lists for the source's kind (a paper's page on its publisher, a preprint server, a registry, the lab's or institution's own site), never press."));
      }
    }
    if (evidence === null) return;
    if (!seenKeys.has(key)) {
      out.push(error("SOURCE_SEEN", at,
        `${s.id}'s URL ${shown(s.url)} is not in the source pack, a page you fetched or a search result you saw. Cite only URLs you actually saw, or remove ${s.id}.`,
        "Copy the URL exactly as the pack, the fetch or the search result gave it, or open the page first."));
    } else if (s.kind === "post" && !snapshotWithText(evidence, s.url)) {
      out.push(error("SOURCE_SEEN", at,
        `${s.id} is a post (${shown(s.url)}) with no page text in this run's snapshots: the page was not fetched, or it showed a login wall, a challenge page or an empty shell. A post counts only when you read its text. Open the post and cite it only if the page gives its words, or remove ${s.id}.`,
        "Cite a post only when its page was fetched and gave text; a post that asks for a login never counts."));
    }
  });
  return out;
}

/** True when the evidence holds a page snapshot of the URL with page text (SOURCE_SEEN's post test). */
function snapshotWithText(evidence: Evidence, url: string): boolean {
  const key = normalizeUrl(url);
  return evidence.fetched.some((u) => normalizeUrl(u) === key) && textOfEvidence(evidence, url).trim() !== "";
}

/** The text the run saw at a URL: `evidence.texts[normalizeUrl(url)]` or "" (an own property only). */
function textOfEvidence(evidence: Evidence | null, url: string): string {
  const key = normalizeUrl(url);
  if (evidence === null || !Object.hasOwn(evidence.texts, key)) return "";
  const text: unknown = evidence.texts[key];
  return typeof text === "string" ? text : "";
}

/**
 * TERM_DEFINED on `learn.new` (SPEC §4.12 "The new records under the other codes": a piece's jargon words are listed terms, as an explainer's are): each listed
 * term is used in the text, each `jargon.json` word the text uses is a listed term of the piece, a new term's definition uses no jargon word that no term defines
 * (the piece's own terms and the glossary's), and a new term gives publish an id it can store: not empty, at most `TERM_ID_MAX` characters, not another new term's and
 * not the glossary's (unless a Learn piece of the issue's own date first defined the glossary entry, a rerun of the issue). A listed id is a glossary term when the run holds the glossary.
 */
function termIssues(piece: DraftLearn, draft: DraftIssue, inputs: IssueDraftInputs): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const glossary = inputs.stored?.terms ?? null;
  const held = new Map((glossary ?? []).map((t) => [t.id, t] as const));
  const jargon = inputs.config.jargon.words.map((w) => w.en).sort((a, b) => b.length - a.length);
  const names = piece.terms.map((t) => (t.new ? t.term : (held.get(t.id)?.en.term ?? t.id.replaceAll("-", " "))));
  names.forEach((name, j) => {
    if (!usesTerm(piece.text, name)) {
      const at = `learn.new.terms[${j}]`;
      out.push(error("TERM_DEFINED", at, `${at} lists the term "${name}", but the text never uses it. Use it where the reader first meets it, or take it off the list.`));
    }
  });
  const unlisted = jargonUsed(piece.text, jargon).filter((w) => !names.some((n) => sameTerm(w, n)));
  if (unlisted.length > 0) {
    out.push(error("TERM_DEFINED", "learn.new.text",
      `learn.new.text uses the technical ${unlisted.length === 1 ? "word" : "words"} ${list(unlisted.map((w) => `"${w}"`))} without defining ${unlisted.length === 1 ? "it" : "them"}. List ${unlisted.length === 1 ? "it" : "each"} in the piece's terms (a new term with a definition, or a glossary id), or use a plainer word.`));
  }
  const firstIdOf = new Map<string, string>();
  const newIds = new Set(piece.terms.flatMap((t) => (t.new ? [termIdOf(t.term)] : [])));
  piece.terms.forEach((t, j) => {
    const at = `learn.new.terms[${j}]`;
    if (!t.new) {
      if (glossary !== null && !held.has(t.id) && !newIds.has(t.id)) {
        out.push(error("TERM_DEFINED", at, `${at} lists the glossary id "${t.id}", which is no term of the glossary and which this piece does not define as a new term. Use a new term with a definition, or an id from the glossary.`));
      }
      return;
    }
    const id = termIdOf(t.term);
    if (id === "") {
      out.push(error("TERM_DEFINED", at, `${at} defines the term "${t.term}", which gives an empty id: a term's id is its English term in kebab case, made from the letters a to z and the digits 0 to 9 in it. Give the term an English name with at least one of them.`));
    } else if (id.length > TERM_ID_MAX) {
      out.push(error("TERM_DEFINED", at, `${at} defines the term "${t.term}", whose id (its English term in kebab case) has ${id.length} characters; the limit is ${TERM_ID_MAX}. Give the term a shorter English name.`));
    } else if (firstIdOf.has(id)) {
      out.push(error("TERM_DEFINED", at, `${at} defines the term "${t.term}", whose id "${id}" is already the id of the new term at ${firstIdOf.get(id)}. List that term again with its id (new: false), or give this one another English name.`));
    } else {
      firstIdOf.set(id, at);
      const existing = held.get(id);
      // A glossary entry that a Learn piece first defined on the issue's own date is the earlier issue's own, which a rerun takes out and replaces. One that is no
      // Learn piece's (`first_learn` null: the day file of that morning defined it) stays, so a new term of the same name is a clash that publish would refuse.
      const rerun = existing !== undefined && existing.first_learn !== null && existing.first_date === draft.date;
      if (existing !== undefined && !rerun) {
        out.push(error("TERM_DEFINED", at, `${at} defines the term "${t.term}", whose id "${id}" is already in the glossary. List the existing term (new: false, with its id), or give this one another English name.`));
      }
    }
    const bad = jargonUsed(t.definition, jargon).filter((w) => ![...names, ...(glossary ?? []).map((g) => g.en.term)].some((n) => sameTerm(w, n)));
    if (bad.length > 0) {
      out.push(error("TERM_DEFINED", `${at}.definition`,
        `${at}.definition explains a term with the technical ${bad.length === 1 ? "word" : "words"} ${list(bad.map((w) => `"${w}"`))}, which no listed term defines. Use a plainer word, or list ${bad.length === 1 ? "it" : "each"} as a term of this piece too.`));
    }
  });
  return out;
}

// ── The words, the reading level and the numbers ─────────────────────────────────────────────────

/** WORDS and READING_LEVEL on the draft's strings: the budgets of §4.12 through the pure functions the stored-record run reads too. */
function wordIssues(draft: DraftIssue, inputs: IssueDraftInputs, stringsInput: PublishedInput): ValidationIssue[] {
  const entries = stringsInput.inventory.entries;
  const { reading_grade_soft: soft, reading_grade_max: max } = inputs.config.run.budgets;
  const firstBasis = draft.learn.new?.based_on[0];
  const termNames = (id: string | undefined): string[] => (id === undefined ? [] : (stringsInput.views.find(id)?.terms ?? []).map((t) => t.name));
  return [
    ...fieldBudgetIssues(entries),
    ...issueWordIssues(entries),
    // A discovery is read with the terms of the finding it retells, its first `based_on`, as a deep dive is with its finding's.
    ...gradeIssueStrings(readingStrings({ entries, unclassified: [] }), (e) => (e.field === "discovery_text" ? termNames(firstBasis) : []), { soft, max }),
  ];
}

/**
 * NUMBER_SOURCED on the issue's model prose (SPEC §4.12 "Which sources a string is held to"): a development and a didn't-hold entry are held to their finding's sources,
 * the week to those of every finding in its developments and in the context's ladder, the trend note to the quotable figures alone, and a new Learn piece's strings to its own sources and its `based_on`
 * findings'. The quotable figures are the context's and the metrics file's. Runs only with the run's evidence (it reads the fetched text).
 */
function numberIssues(draft: DraftIssue, inputs: IssueDraftInputs, facts: Facts, stringsInput: PublishedInput): ValidationIssue[] {
  const evidence = inputs.evidence ?? null;
  if (evidence === null) return [];
  const ofFindings = (ids: readonly string[]): { label: string; url: string }[] => ids.flatMap((id) => sourcesOf(facts, id));
  // The week is held to the sources of every finding in `developments` and `ladder` (SPEC §4.12 "Which sources a string is held to"): a climb that is no development is one.
  const ranked = [...draft.developments.map((d) => d.finding_id), ...inputs.context.ladder.map((m) => m.finding_id), ...draft.didnt_hold.map((d) => d.finding_id)];
  const own = (draft.learn.new?.sources ?? []).map((s) => ({ label: s.id, url: s.url }));
  const learnPages = [...own, ...ofFindings(draft.learn.new?.based_on ?? [])];
  const subjects: NumberSubject[] = modelProse(stringsInput.inventory).map((entry) => {
    const hold = /^didnt_hold\[(\d+)\]/.exec(entry.path);
    let pages: { label: string; url: string }[] = [];
    if (entry.field === "development" && entry.about !== null) pages = ofFindings([entry.about]);
    else if (entry.field === "didnt_hold" && hold !== null) pages = ofFindings([draft.didnt_hold[Number(hold[1])]!.finding_id]);
    else if (entry.field === "issue_week") pages = ofFindings(ranked);
    else if (entry.record.type === "learn") pages = learnPages;
    const seen = new Set<string>();
    return { path: entry.path, text: entry.text, pages: pages.filter((p) => { const k = normalizeUrl(p.url); if (seen.has(k)) return false; seen.add(k); return true; }) };
  });
  const quotable = [...Object.values(inputs.context.trend.quotable), ...Object.values(inputs.metrics?.pace.quotable ?? {})];
  return numberSourcedIssues(subjects, quotable, (url) => textOfEvidence(evidence, url));
}

// ── Missing inputs ───────────────────────────────────────────────────────────────────────────────

/** The one INPUT_MISSING warning of a run with no evidence (the engine's wording): the checks that did not run, and those that ran without it. */
function missingEvidence(draft: DraftIssue, inputs: IssueDraftInputs): ValidationIssue[] {
  if ((inputs.evidence ?? null) !== null) return [];
  const parts = [
    `${plural(2, "check")} did not run: SOURCE_SEEN, NUMBER_SOURCED`,
    `${plural(1, "check")} ran without it: PRIMARY_ONLY`,
  ];
  return [warning("INPUT_MISSING", "(evidence)", `No evidence for ${draft.date}, so ${parts.join(", and ")}.`,
    "Give the run's evidence (logs/D.issue-evidence.json: the URLs it saw and the pages it fetched) and validate again.")];
}

// ── The in-memory publish check ──────────────────────────────────────────────────────────────────

/**
 * Where a stored record's path points in the draft: the issue's own keys keep their place, the new Learn piece's sit under `learn.new`, its new terms under
 * `learn.new.terms`. A stored string is bilingual (`week.en`) and the draft's is English alone (`week`), so the `.en` step of a path is dropped.
 */
function draftPathOf(path: string, draft: DraftIssue): string | null {
  const found = /^([A-Za-z0-9_./-]+\.json): (.*)$/s.exec(path);
  if (found === null) return null;
  const [, file, rest] = found;
  const english = (p: string): string => p.replace(/\.en(?=$|[.[])/g, "");
  if (file === `issues/${draft.date}.json`) return /^(?:week|developments|trend|didnt_hold|learn)\b/.test(rest!) ? english(rest!) : path;
  const piece = /^learn\/([^/]+)\.json$/.exec(file!);
  if (piece !== null) {
    const id = piece[1]!;
    if (draft.learn.new !== null) {
      const base = termIdOf(draft.learn.new.title);
      return id === base || id.startsWith(`${base}-`) ? `learn.new.${english(rest!)}` : null;
    }
    return id === draft.learn.id ? `learn.id` : null;
  }
  if (file === "glossary.json" && draft.learn.new?.terms.some((t) => t.new) === true) return "learn.new.terms";
  return null;
}

/**
 * Builds the issue in memory with `applyIssue()` on the stored world and reports what the stored-record rules say of the issue, its new piece and its new
 * terms, at the draft's paths and not twice (an issue that a draft-level check already reported at the same place and code is left out). What they say of any
 * other stored record is the world's own condition and publish's to refuse, not a fault of the draft. An `ApplyError` that is not a verdict of those rules (a date
 * that is no Saturday, a missing day file, a record that does not parse) is one issue when nothing else was found.
 */
function storedIssues(draft: DraftIssue, inputs: IssueDraftInputs, reported: readonly ValidationIssue[]): ValidationIssue[] {
  const world = inputs.world ?? null;
  if (world === null) return [];
  const taken = new Set(reported.map((i) => `${i.code}|${i.path}`));
  const publish = inputs.publish ?? {};
  try {
    applyIssue({
      date: draft.date, draft, context: inputs.context, evidence: inputs.evidence ?? null, world, config: inputs.config,
      publishedAt: publish.publishedAt ?? draft.generated_at, runId: publish.runId ?? `${draft.date.replaceAll("-", "")}-000000`,
      codeCommit: publish.codeCommit ?? "0".repeat(40),
      snapshots: publish.snapshots ?? {}, force: true,
    });
    return [];
  } catch (err) {
    if (!(err instanceof ApplyError)) throw err;
    if (err.code !== "STORED_INVALID") {
      if (reported.some((i) => i.severity === "error")) return [];
      if (err.code === "SCHEMA") return [error("SCHEMA", "(publish)", err.message.slice(0, 400), "The issue the draft makes does not parse as a stored issue; change the field the message names.")];
      return [error("RULE_ERROR", "(engine)", `The issue could not be built in memory: ${err.message.slice(0, 300)}.`,
        "This is a fault in the validator's inputs (the stored records or the context), not in the draft: report it.")];
    }
    const out: ValidationIssue[] = [];
    for (const issue of err.issues) {
      if (issue.severity !== "error") continue;
      const at = draftPathOf(issue.path, draft);
      if (at === null || taken.has(`${issue.code}|${at}`)) continue;
      // The glossary's entries do not say which of the piece's terms they are, so a verdict on them stands only when no term of the draft has the same code already.
      if (at === "learn.new.terms" && [...taken].some((k) => k.startsWith(`${issue.code}|learn.new.terms`))) continue;
      taken.add(`${issue.code}|${at}`);
      out.push({ ...issue, path: at, hint: issue.hint ?? "Found when the issue was built as publish will store it." });
    }
    return out;
  }
}

// ── The entry point ──────────────────────────────────────────────────────────────────────────────

function issueRules(draft: DraftIssue, inputs: IssueDraftInputs): ValidationIssue[] {
  const facts = factsOf(inputs.context, inputs.stored);
  const stringsInput = stringInput(draft, inputs);
  const rules = RULES.filter((r) => r.scope.includes("published") && r.codes.every((c) => STRING_RULE_CODES.has(c)));
  const piece = draft.learn.new;
  const found: ValidationIssue[] = [
    ...dateIssues(draft, inputs),
    ...structureIssues(draft, inputs, facts),
    ...learnBasisIssues(draft, inputs, facts),
    ...(piece === null ? [] : sourceIssues(piece, inputs)),
    ...(piece === null ? [] : termIssues(piece, draft, inputs)),
    ...wordIssues(draft, inputs, stringsInput),
    ...numberIssues(draft, inputs, facts, stringsInput),
    // The registry's string rules, on the draft's own inventory; an input they cannot read is not this draft's fault and is dropped, as the catch-up's pass does.
    ...runRules(stringsInput, rules).filter((i) => i.code !== "INPUT_MISSING"),
    ...missingEvidence(draft, inputs),
  ];
  return sortIssues([...found, ...storedIssues(draft, inputs, found)]);
}

/** Validates the Saturday issue's draft: SCHEMA (`DraftIssue`) and the invisible characters at the door, then the issue rules (SPEC §4.12). */
export function validateIssueDraft(input: unknown, inputs: IssueDraftInputs): ValidationResult & { draft: DraftIssue | null } {
  const parsed = DraftIssue.safeParse(input);
  const invisible = invisibleIssues(input);
  if (!parsed.success || invisible.listed.length > 0) {
    return { ...toResult(doorIssues(parsed.success ? [] : schemaIssues(parsed.error, input), invisible)), draft: null };
  }
  let issues: ValidationIssue[];
  try {
    issues = issueRules(parsed.data, inputs);
  } catch (err) {
    const why = (err instanceof Error ? err.message : String(err)).slice(0, 200);
    issues = [error("RULE_ERROR", "(engine)", `The validator could not read its inputs (${why}).`, "This is a fault in the validator or its inputs, not in the draft: report it.")];
  }
  return { ...toResult(issues), draft: parsed.data };
}

/**
 * The addresses the validator needs page text for (SPEC §8.2 stage 9a): every source the issue draft cites, the new Learn piece's own sources included, and the
 * sources of each finding its developments, its didn't-hold entries, the context's ladder (the week is held to it) and a new piece's `based_on` name (NUMBER_SOURCED reads their text, and a snapshot of a source
 * older than `KEEP_DAYS` is pruned). A finding is read from the context, else from the stored records (null reads none); each address once, by `normalizeUrl()`,
 * in the order the draft names them.
 */
export function issueCitedUrls(draft: DraftIssue, context: IssueContext, stored: StoredRecords | null): string[] {
  const facts = factsOf(context, stored);
  const urls: string[] = [];
  const seen = new Set<string>();
  const add = (url: string): void => {
    const key = normalizeUrl(url);
    if (seen.has(key)) return;
    seen.add(key);
    urls.push(url);
  };
  for (const d of draft.developments) sourcesOf(facts, d.finding_id).forEach((s) => add(s.url));
  for (const d of draft.didnt_hold) sourcesOf(facts, d.finding_id).forEach((s) => add(s.url));
  for (const m of context.ladder) sourcesOf(facts, m.finding_id).forEach((s) => add(s.url));
  for (const id of draft.learn.new?.based_on ?? []) sourcesOf(facts, id).forEach((s) => add(s.url));
  for (const s of draft.learn.new?.sources ?? []) add(s.url);
  return urls;
}
