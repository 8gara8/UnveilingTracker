// The engine's core (SPEC §4.12): builds the input a rule reads (`buildDraftInput()`, `buildPublishedInput()`) and runs the
// registered rules on it (`runRules()`). One engine serves every mode: it filters the rules by mode and by the run inputs they
// need, turns a rule that throws into one issue instead of a crash, holds each rule to the codes it declares, demotes the
// safety codes on records that are not being published (ARCHIVE_WARNING_CODES), and returns the issues in one stable order,
// without duplicates. The English-draft entry point is lib/validate.ts `validateDraft()`; the published and Chinese engines
// (validatePublished(), validateAll(), validateZh()) build their inputs the same way and call `runRules()`.
//
// Cyber's lib/validate.ts at the fork commit 3ced1fb, adapted: `runRules()`, `ENGINE_CODES`, `ARCHIVE_WARNING_CODES`,
// `DraftInputs` and the scope filter are Cyber's idea, made to read a mode list and a rule's `needs`; Cyber's best-effort run
// on a schema failure, its metrics-missing warning and its data-only filter have no counterpart here (a draft that fails the
// schema is judged by SCHEMA alone, a missing run input gives one INPUT_MISSING warning per input, and a rule that must skip a
// data-only edition reads `input.edition`).

import type { LoadedConfig } from "../config";
import { draftFilings, hasAiRole } from "../items";
import { byCodeUnit } from "../ids";
import type { Brief } from "../schema/brief";
import type { IsoDate } from "../schema/common";
import type { AgentContext } from "../schema/context";
import { dayAsBrief, isDraftDay, type DraftBrief, type DraftDay } from "../schema/draft";
import type { Finding } from "../schema/finding";
import type { Term } from "../schema/glossary";
import type { Issue } from "../schema/issue";
import type { LearnPiece } from "../schema/learn";
import type { MetricsFile } from "../schema/metrics";
import type { Correction, Evidence, Report } from "../schema/misc";
import type { Pack } from "../schema/pack";
import { RULES } from "./index";
import { editionKindOf, lacksInput } from "./shared";
import { NEW_PARTS, dayDraftInventory, draftInventory, judgedOf, publishedInventory } from "./strings";
import {
  error, plural, warning, type BeingPublished, type DraftInput, type NewParts, type PublishedInput, type Rule, type RuleInput, type RuleNeed,
  type StoredRecords, type ValidationIssue,
} from "./types";
import { buildViews } from "./views";

/** Codes the engine itself reports; the rules' codes are in lib/rules/ (RULE_CODE_TABLE). */
export const ENGINE_CODES = ["SCHEMA", "INPUT_MISSING", "RULE_ERROR"] as const;

/**
 * The codes that read the current safety lists (SPEC §4.12 "Stored records"): `dual-use.json` and BLOCKED_HOSTS. On a record
 * that is not being published their errors are warnings, so a list change never turns a PR red or makes publish refuse an
 * edition; the site still skips the record (§6). SECRET_LIKE and CANARY read no list and stay errors everywhere.
 */
export const ARCHIVE_WARNING_CODES: readonly string[] = ["DUAL_USE", "BLOCKED_HOST", "SOURCE_URL"];

// ── The English draft's input ────────────────────────────────────────────────────────────────────

/** Everything `validateDraft()` reads besides the draft, from memory (SPEC §8.2 stage 7) or from files through scripts/validate.ts. */
export interface DraftInputs {
  /** The copy in memory, never `drafts/context.json` (SPEC §4.15): a weekday brief's context, or from R3 a filing context. */
  context: AgentContext;
  /** `logs/D.evidence.json`; absent or null skips the rules that need it, with one INPUT_MISSING warning. */
  evidence?: Evidence | null;
  /** The metrics file for D, committed or staged; absent or null skips the rules that need it. */
  metrics?: MetricsFile | null;
  /** `packs/D.json`; absent or null skips the rules that need it. */
  pack?: Pack | null;
  /**
   * The stored findings the draft names and every stored correction and glossary term, which the stage reads from `content/`
   * (`StoredRecords`, types.ts). Absent or null: a stored finding is seen through the context alone, in part.
   */
  stored?: StoredRecords | null;
  config: LoadedConfig;
  /** The date in a `YYYY-MM-DD.json` file name, when a file is validated. */
  fileDate?: string | null;
  /** The rules to run; default RULES (tests pass their own). */
  rules?: readonly Rule[];
}

/**
 * The input of a rule for a parsed English draft. D is the context's date, and every finding is filed on it; the draft's own
 * corrections count as `filedAs()` reads them, dated D (SPEC §4.10), with ids that publish will give them. Given the stored
 * records, those are counted on from the highest stored id and the stored corrections file every finding too; without them
 * the ids count from C-0001 and the context's findings are already filed on D by the stored corrections.
 *
 * A day draft (`DraftDay`, from R3; SPEC §4.5, §4.12) is read through the same engine: its views come from `dayAsBrief()`, which has the
 * legacy keys empty, and its string inventory from `dayDraftInventory()`, which has the day's own table. The `DraftSide`'s `brief` is that
 * lift, so a rule that reads a draft's date, `generated_at` or corrections reads the same keys of either kind.
 */
export function buildDraftInput(draft: DraftBrief | DraftDay, inputs: DraftInputs): DraftInput {
  const { context } = inputs;
  const date = context.date;
  const stored = inputs.stored ?? null;
  const filing = [...(stored?.corrections ?? []), ...draftFilings(draft.corrections, stored?.corrections ?? [], date)];
  const brief = isDraftDay(draft) ? dayAsBrief(draft) : draft;
  return {
    mode: "draft",
    date,
    fileDate: inputs.fileDate ?? null,
    edition: editionKindOf({ format: context.format, weekFindings: context.format === "day" || context.week === null ? null : context.week.findings.length }),
    format: context.format,
    config: inputs.config,
    filing,
    views: buildViews({ mode: "draft", date, draft: brief, context, filing, stored }),
    inventory: isDraftDay(draft) ? dayDraftInventory(draft) : draftInventory(draft),
    draft: { brief, context, evidence: inputs.evidence ?? null, metrics: inputs.metrics ?? null, pack: inputs.pack ?? null, stored },
  };
}

// ── The published input ──────────────────────────────────────────────────────────────────────────

/** The stored records a published-mode run reads besides the brief: what the brief names and the files that name each other. */
export interface PublishedContent {
  readonly findings: readonly Finding[];
  readonly terms: readonly Term[];
  readonly corrections: readonly Correction[];
  readonly reports: readonly Report[];
  /** The stored issues and Learn pieces the run judges (SPEC §4.16); absent reads as none. */
  readonly issues?: readonly Issue[];
  readonly learn?: readonly LearnPiece[];
}

/**
 * The second form of `validateAll()`'s `publishing` (SPEC §8.14 "The push"): the stored special issue the 2026 catch-up is publishing, by
 * its id. No brief is being published then: the records being published are the issue, the catch-up findings it lists, the push's catch-up findings
 * with no AI role, the terms and the Learn pieces that go with them (`beingPublishedByIssue()`).
 */
export interface PublishingIssue {
  readonly issue: string;
}

/** What `validateAll()` is told it is publishing: an edition's date, or the special issue of the catch-up. */
export type Publishing = IsoDate | PublishingIssue;

/** True for the issue form of `Publishing`. */
export const isPublishingIssue = (publishing: Publishing | null | undefined): publishing is PublishingIssue =>
  typeof publishing === "object" && publishing !== null;

export interface PublishedOptions {
  config: LoadedConfig;
  /** The date in a `YYYY-MM-DD.json` file name, when a file is validated. */
  fileDate?: string | null;
  /**
   * The date being published (`validateAll()`'s `publishing`): the brief of that date, the findings first briefed on it (whole) or
   * given text by it (that text alone, `beingPublishedOf()`; a Ledger seed or a catch-up finding is one of these from its first brief), the terms first
   * used on it, the corrections dated on it and the reports decided on it are being published and are judged against `config/`
   * (SPEC §4.12 "Stored records"). Or `{ issue }`, the special issue of the 2026 catch-up (`PublishingIssue`). Absent or null: none is.
   */
  publishing?: Publishing | null;
  /** D for a run with no brief: the date a stored record is filed on. Ignored when there is a brief, whose own date is D. */
  date?: IsoDate;
  /** The rules to run; default RULES (tests pass their own). */
  rules?: readonly Rule[];
}

/**
 * The text edition `date` gave a stored finding: the `rung_history` entries it recorded, the `since_then` notes dated on it and the
 * sources it added (what a `returning` entry and an agent's rung change write, SPEC §8.7, and what a script change writes, §5.8).
 */
function newPartsOf(finding: Finding, date: IsoDate): NewParts {
  const indices = <T>(list: readonly T[], isNew: (item: T) => boolean): Set<number> => new Set(list.flatMap((item, i) => (isNew(item) ? [i] : [])));
  return {
    rung_history: indices(finding.rung_history, (entry) => entry.recorded === date),
    since_then: indices(finding.since_then, (note) => note.date === date),
    sources: indices(finding.sources, (source) => source.added === date),
  };
}

/** Nothing is being published: every stored record is an archived one. */
function beingNone(): BeingPublished {
  return { brief: false, findings: new Set(), parts: new Map(), terms: new Set(), corrections: new Set(), reports: new Set(), issues: new Set(), learn: new Set() };
}

/**
 * Which stored records the run judges against `config/` when the 2026 catch-up's special issue is the target (SPEC §8.14 "The push"): the issue
 * itself, each catch-up finding it lists (judged whole, as a finding first briefed on the issue's date that is no seed), the push's catch-up findings with
 * no AI role (they are no development of any issue, and their `catch_up` rung entries are recorded on the issue's date), the terms whose `first_finding` or
 * `first_learn` is one of those, and the Learn pieces published on the issue's date. No brief, correction or report is being published, and every other
 * record is archived. An issue the folder does not hold publishes nothing (`validateAll()` says so with one XREF at `(publishing)`).
 */
export function beingPublishedByIssue(content: PublishedContent, issueId: string): BeingPublished {
  const issue = (content.issues ?? []).find((i) => i.id === issueId);
  if (issue === undefined) return beingNone();
  const listed = new Set(issue.developments.map((d) => d.finding_id));
  const findings = new Set<string>();
  for (const f of content.findings) {
    if (!f.catch_up || f.history) continue;
    if (listed.has(f.id) || (!hasAiRole(f) && f.rung_history.some((e) => e.by === "catch_up" && e.recorded === issue.date))) findings.add(f.id);
  }
  const learn = new Set((content.learn ?? []).filter((l) => l.published === issue.date).map((l) => l.id));
  const ofRecords = (t: Term): boolean => (t.first_finding !== null && findings.has(t.first_finding)) || (t.first_learn !== null && learn.has(t.first_learn));
  const terms = new Set(content.terms.filter(ofRecords).map((t) => t.id));
  return { brief: false, findings, parts: new Map(), terms, corrections: new Set(), reports: new Set(), issues: new Set([issue.id]), learn };
}

/**
 * Which stored records the run judges against `config/` (SPEC §4.12 "Stored records"), given the date being published. A finding
 * first briefed on that date is judged whole, a Ledger seed (`history`, §8.13) and a catch-up finding (`catch_up`, §8.14) excepted: the
 * title, explainer and figure of each were written and judged when it was stored (the seeder's own check, the catch-up's push, which
 * judges the special issue's findings whole in `beingPublishedByIssue()`) and only a `removed` correction can rewrite them, so from its
 * first brief on a seed or a catch-up finding is a returning finding. A returning finding is being published when its `updated` is that date and the edition gave it text (`newPartsOf()`), and
 * then only that text is: the entries the edition recorded, dated or added, which are judged like a new finding's, while the rest of
 * the finding stays an archived record (`parts`). `updated` also moves when a `removed` correction rewrites a finding (§4.10) or the
 * Chinese backlog fills it (§4.6); neither adds text, so a finding changed only that way is no record being published.
 */
export function beingPublishedOf(brief: Brief | null, content: PublishedContent, publishing: Publishing | null): BeingPublished {
  const findings = new Set<string>();
  const parts = new Map<string, NewParts>();
  if (publishing === null) return beingNone();
  if (isPublishingIssue(publishing)) return beingPublishedByIssue(content, publishing.issue);
  for (const f of content.findings) {
    // A Ledger seed and a catch-up finding were judged when they were stored, so a day file that first files one (`first_brief` D) gave it new entries
    // only: the same line as `rollbackEdition()`'s (lib/apply.ts), which never takes either out as a finding D first published.
    if (f.first_brief === publishing && !f.history && !f.catch_up) {
      findings.add(f.id);
      continue;
    }
    if (f.updated !== publishing) continue;
    const added = newPartsOf(f, publishing);
    if (NEW_PARTS.every((part) => added[part].size === 0)) continue;
    findings.add(f.id);
    parts.set(f.id, added);
  }
  return {
    brief: brief !== null && brief.date === publishing,
    findings,
    parts,
    terms: new Set(content.terms.filter((t) => t.first_date === publishing).map((t) => t.id)),
    corrections: new Set(content.corrections.filter((c) => c.date === publishing).map((c) => c.id)),
    reports: new Set(content.reports.filter((r) => r.resolved_on === publishing).map((r) => r.id)),
    // An issue is being published on its date and a Learn piece on the day it was published (SPEC §4.16).
    issues: new Set((content.issues ?? []).filter((i) => i.date === publishing).map((i) => i.id)),
    learn: new Set((content.learn ?? []).filter((l) => l.published === publishing).map((l) => l.id)),
  };
}

/**
 * The input of a rule for a stored brief and the records it reads, or (with no brief, and `options.date`) for records no
 * brief names. The stored corrections file the findings (SPEC §4.10); a finding is read as filed on D, the brief's date.
 */
export function buildPublishedInput(brief: Brief, content: PublishedContent, options: PublishedOptions): PublishedInput;
export function buildPublishedInput(brief: null, content: PublishedContent, options: PublishedOptions & { date: IsoDate }): PublishedInput;
export function buildPublishedInput(brief: Brief | null, content: PublishedContent, options: PublishedOptions): PublishedInput {
  const date = brief === null ? options.date : brief.date;
  if (date === undefined) throw new Error("buildPublishedInput: records no brief names need `options.date`");
  const being = beingPublishedOf(brief, content, options.publishing ?? null);
  const strings = {
    brief, findings: content.findings, terms: content.terms, corrections: content.corrections, reports: content.reports, being,
    issues: content.issues ?? [], learn: content.learn ?? [],
  };
  const filing = content.corrections;
  return {
    mode: "published",
    date,
    fileDate: options.fileDate ?? null,
    edition: editionKindOf({ format: brief === null ? null : brief.format, dataOnly: brief !== null && brief.edition === "data_only" }),
    format: brief === null ? null : brief.format,
    config: options.config,
    filing,
    views: buildViews({ mode: "published", date, filing, ...strings }),
    inventory: publishedInventory(strings),
    published: { ...strings, publishing: being.brief },
  };
}

// ── Running the rules ────────────────────────────────────────────────────────────────────────────

/** What an INPUT_MISSING warning calls a missing input, the path it reports it at, and what its hint asks the caller to give. */
interface NeedLabel { name: string; path: string; hint: string }

const NEED_LABEL: Readonly<Record<RuleNeed, NeedLabel>> = {
  evidence: { name: "evidence", path: "(evidence)", hint: "Give the run's evidence (logs/D.evidence.json: the URLs it saw and the pages it fetched) and validate again." },
  metrics: { name: "metrics file", path: "(metrics)", hint: "Give the metrics for the date (content/metrics/D.json, else the staged copy) and validate again." },
  pack: { name: "source pack", path: "(pack)", hint: "Give the pack for the date (packs/D.json) and validate again." },
};
/**
 * The Chinese run's label. Its evidence is a file of its own, `logs/D.zh-evidence.json` (SPEC §8.2 stage 8), not the English run's, and
 * it is the one input a Chinese run can lack (`lacksInput()`), so this label stands for every missing input of a `zh` input.
 */
const ZH_EVIDENCE_LABEL: NeedLabel = {
  name: "Chinese evidence", path: "(evidence)",
  hint: "Give the Chinese pass's evidence (logs/D.zh-evidence.json: the 樂詞網 pages it fetched) and validate again.",
};
const NEEDS: readonly RuleNeed[] = ["evidence", "metrics", "pack"];

const MESSAGE_MAX = 200;

function ruleError(rule: Rule, message: string): ValidationIssue {
  return error("RULE_ERROR", `(rule ${rule.codes[0]})`, message,
    "This is a fault in the validator, not in the draft: report it. The other checks ran.");
}

/** The record an issue's path points into, and whether it is being published; a path that names no record counts as being published. */
function isPublishingPath(input: PublishedInput, path: string): boolean {
  const { being, terms, corrections, reports } = input.published;
  const found = /^([A-Za-z0-9_./-]+\.json): (.*)$/s.exec(path);
  if (found === null) return true;
  const [, file, rest] = found;
  const index = (key: string): number | null => {
    const m = new RegExp(`^${key}\\[(0|[1-9][0-9]*)\\]`).exec(rest!);
    return m === null ? null : Number(m[1]);
  };
  if (/^briefs\/[^/]+\.json$/.test(file!)) return being.brief;
  const finding = /^findings\/([^/]+)\.json$/.exec(file!);
  if (finding !== null) {
    // A returning finding is being published only where the edition gave it text: an entry of `rung_history`, `since_then` or `sources`.
    const judged = judgedOf(being, finding[1]!);
    if (typeof judged === "string") return judged === "whole";
    return NEW_PARTS.some((part) => {
      const at = index(part);
      return at !== null && judged[part].has(at);
    });
  }
  // An issue and a Learn piece are being published on the day they carry (`beingPublishedOf()`), or, for the catch-up's push, the special issue and the
  // pieces it publishes (`beingPublishedByIssue()`): every other one is an archived record, whose safety hits are warnings (SPEC §4.12 "Stored records").
  const issue = /^issues\/([^/]+)\.json$/.exec(file!);
  if (issue !== null) return being.issues.has(issue[1]!);
  const piece = /^learn\/([^/]+)\.json$/.exec(file!);
  if (piece !== null) return being.learn.has(piece[1]!);
  const records: Readonly<Record<string, { key: string; ids: readonly { id: string }[]; set: ReadonlySet<string> }>> = {
    "glossary.json": { key: "terms", ids: terms, set: being.terms },
    "corrections.json": { key: "corrections", ids: corrections, set: being.corrections },
    "reports.json": { key: "reports", ids: reports, set: being.reports },
  };
  const record = Object.hasOwn(records, file!) ? records[file!] : undefined;
  if (record === undefined) return true;
  const i = index(record.key);
  const id = i === null ? undefined : record.ids[i]?.id;
  return id === undefined ? true : record.set.has(id);
}

/** An error of ARCHIVE_WARNING_CODES on a stored record that is not being published is a warning (SPEC §4.12 "Stored records"). */
function demoted(input: RuleInput, issue: ValidationIssue): ValidationIssue {
  if (input.mode !== "published" || issue.severity !== "error" || !ARCHIVE_WARNING_CODES.includes(issue.code)) return issue;
  if (isPublishingPath(input, issue.path)) return issue;
  return { ...issue, severity: "warning", hint: issue.hint ?? "A record already published: the current lists flag it, so this is a warning, not an error." };
}

/** The INPUT_MISSING message for one missing input: the checks that did not run, and those that ran without it. */
function missingMessage(date: string, name: string, skipped: readonly string[], partial: readonly string[]): string {
  const parts: string[] = [];
  if (skipped.length > 0) parts.push(`${plural(skipped.length, "check")} did not run: ${skipped.join(", ")}`);
  if (partial.length > 0) parts.push(`${plural(partial.length, "check")} ran without it: ${partial.join(", ")}`);
  return `No ${name} for ${date}, so ${parts.join(", and ")}.`;
}

/**
 * Runs `rules` on one input. A rule runs when its scope lists the input's mode and the run inputs it needs are there (each
 * missing input gives one INPUT_MISSING warning naming the checks it skipped, and those of its `uses` that ran without it). A
 * rule that throws gives one RULE_ERROR issue and the others still run; so does a rule that reports a code it did not declare
 * (that code's issue is dropped). The result is sorted by path, then code, and holds no duplicate (same code, path and message).
 */
export function runRules(input: RuleInput, rules: readonly Rule[] = RULES): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const skipped = new Map<RuleNeed, string[]>();
  const partial = new Map<RuleNeed, string[]>();
  for (const rule of rules) {
    if (!rule.scope.includes(input.mode)) continue;
    const missing = rule.needs.filter((need) => lacksInput(input, need));
    if (missing.length > 0) {
      for (const need of missing) skipped.set(need, [...(skipped.get(need) ?? []), ...rule.codes]);
      continue;
    }
    for (const need of rule.uses ?? []) if (lacksInput(input, need)) partial.set(need, [...(partial.get(need) ?? []), ...rule.codes]);
    let found: ValidationIssue[];
    try {
      found = rule.check(input);
    } catch (err) {
      const why = (err instanceof Error ? err.message : String(err)).slice(0, MESSAGE_MAX);
      out.push(ruleError(rule, `The check ${rule.codes[0]} stopped with an error (${why}) and did not finish.`));
      continue;
    }
    for (const issue of found) {
      if (rule.codes.includes(issue.code)) out.push(demoted(input, issue));
      else out.push(ruleError(rule, `The check ${rule.codes[0]} reported ${issue.code}, a code it does not declare; the issue was dropped.`));
    }
  }
  for (const need of NEEDS) {
    const none = [...new Set(skipped.get(need) ?? [])];
    const some = [...new Set(partial.get(need) ?? [])].filter((code) => !none.includes(code));
    if (none.length === 0 && some.length === 0) continue;
    const label = input.mode === "zh" ? ZH_EVIDENCE_LABEL : NEED_LABEL[need];
    out.push(warning("INPUT_MISSING", label.path, missingMessage(input.date, label.name, none, some), label.hint));
  }
  return sortIssues(out);
}

// ── Order ────────────────────────────────────────────────────────────────────────────────────────

const TOKEN = /\[(0|[1-9][0-9]*)\]|\["((?:[^"\\]|\\.)*)"\]|\.?([A-Za-z_][A-Za-z0-9_]*)|([^])/gy;

/** `items[10].text` as ["items", 10, "text"]: an index is a number, so `items[2]` sorts before `items[10]`. */
function tokens(path: string): (string | number)[] {
  const out: (string | number)[] = [];
  for (const m of path.matchAll(TOKEN)) out.push(m[1] !== undefined ? Number(m[1]) : (m[2] ?? m[3] ?? m[4])!);
  return out;
}

/** Orders two issue paths by their parts, indices numerically, a stored record's file name first. */
export function comparePaths(a: string, b: string): number {
  const split = (p: string): [string, string] => {
    const m = /^([A-Za-z0-9_./-]+\.json): (.*)$/s.exec(p);
    return m === null ? ["", p] : [m[1]!, m[2]!];
  };
  const [fa, ra] = split(a);
  const [fb, rb] = split(b);
  if (fa !== fb) return byCodeUnit(fa, fb);
  const ta = tokens(ra);
  const tb = tokens(rb);
  for (let i = 0; i < Math.min(ta.length, tb.length); i++) {
    const x = ta[i]!;
    const y = tb[i]!;
    if (x === y) continue;
    if (typeof x === "number" && typeof y === "number") return x - y;
    if (typeof x === "number") return -1;
    if (typeof y === "number") return 1;
    return byCodeUnit(x, y);
  }
  return ta.length - tb.length;
}

/** The engine's order: by path, then code, then errors before warnings, then message; an issue repeating a code, path and message once is dropped. */
export function sortIssues(issues: readonly ValidationIssue[]): ValidationIssue[] {
  const sorted = [...issues].sort((x, y) =>
    comparePaths(x.path, y.path)
    || byCodeUnit(x.code, y.code)
    || (x.severity === y.severity ? 0 : x.severity === "error" ? -1 : 1)
    || byCodeUnit(x.message, y.message));
  const seen = new Set<string>();
  return sorted.filter((issue) => {
    const key = JSON.stringify([issue.code, issue.path, issue.message]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
