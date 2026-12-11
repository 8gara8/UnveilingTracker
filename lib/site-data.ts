// The loaders and selectors that two or more pages of the site share (SPEC §6 "Content loading", "Route table"; §7): the newest
// edition, an edition's neighbours, the findings as the newest edition files them, the facets of `/ledger/[facet]/[value]` and
// their static params, a finding's terms, related findings, editions, corrections and reports, and a correction's text as a page
// prints it. Every function is pure over a loaded `Content` (or the pieces of one), so a test runs it on the sample, the empty
// folder or a copy without a request, a clock or a file. Server code only: lib/content.ts
// reads the content folder with node:fs, so a client component takes plain props.
//
// Cyber's lib/site-data.ts at the fork commit 3ced1fb, adapted: `indexBy()` and `neighbours()` are Cyber's; its item pages, item
// history, masks for hidden items and held corrections have no counterpart; the filed views, the facet selector, the finding-level lookups
// and the correction text are this project's (SPEC §6: every page reads a finding as `filedFinding()` files it).

import type { Content } from "./content";
import { filedFinding, filedFindings, newestDate } from "./content";

export { issuesNaming } from "./content";
import { addDays, daysBetween, weekday } from "./dates";
import { t, type Bilingual, type L10n, type Lang } from "./i18n";
import { byCodeUnit, compareFindingIds } from "./ids";
import { hasAiRole, isBigClaimWaiting } from "./items";
import { yearLabel, type Facet } from "./page-text";
import { isCountedRung } from "./rungs";
import { isDayFile, type Brief, type DayFile, type DayRungChange, type RungChange } from "./schema/brief";
import type { Finding } from "./schema/finding";
import type { MetricsFile } from "./schema/metrics";
import type { IsoDate } from "./schema/common";
import type { Development, Issue } from "./schema/issue";
import type { LearnPiece } from "./schema/learn";
import type { Correction, Report } from "./schema/misc";
import type { Term } from "./schema/glossary";
import { ALL_RUNGS, AI_ROLES, AI_ROLE_INFO, FIELDS, FIELD_INFO, ID_PATHS, RUNG_INFO, SIGNIFICANCE_INFO, idLabel, type IdPath } from "./vocab";

/** id → record. */
export function indexBy<T extends { id: string }>(items: readonly T[]): Record<string, T> {
  return Object.fromEntries(items.map((x) => [x.id, x]));
}

// ── Editions ─────────────────────────────────────────────────────────────────────────────────────

// An edition is a stored brief of the three old formats or a day file (SPEC §4.5, §7): every selector below reads `content.briefs` whole, so a
// day file is an edition like any other, and "now" is `newestDate()` of lib/content.ts, the date of the newest of them. Nothing here reads a clock.

/**
 * The newest loaded edition, a brief or a day file, or null with none: what the masthead's date and time, the footer's last-updated time, the stale banner
 * and the layout's `ut-edition` marker read. Since R2 `/` is the front page and no longer shows it (SPEC §7); the newest edition is one click away at
 * `/brief/<date>`.
 */
export function newestBrief(content: Pick<Content, "briefs">): Brief | null {
  const date = newestDate(content);
  return date === null ? null : (content.briefs.find((b) => b.date === date) ?? null);
}

/** The loaded edition of `date`, a brief or a day file, or undefined. */
export function briefByDate(content: Pick<Content, "briefs">, date: string): Brief | undefined {
  return content.briefs.find((b) => b.date === date);
}

/** The editions before and after `date` among the loaded briefs and day files, or null at either end (oldest first, as `content.briefs` lists them). */
export function neighbours(content: Pick<Content, "briefs">, date: string): { prev: IsoDate | null; next: IsoDate | null } {
  const dates = content.briefs.map((b) => b.date).sort(byCodeUnit);
  const i = dates.indexOf(date);
  return { prev: i > 0 ? dates[i - 1]! : null, next: i >= 0 && i < dates.length - 1 ? dates[i + 1]! : null };
}

/** True when `date` is the newest loaded edition: the only one that shows `StaleBanner` besides `/` (SPEC §7 "Page frame"). */
export function isNewestEdition(content: Pick<Content, "briefs">, date: string): boolean {
  return newestDate(content) === date;
}

// ── Findings, as the newest edition files them ──────────────────────────────────────────────────

/** The year in a finding's id (`math-2026-0142` gives "2026"): the year of its first brief, or of `first_published` for a history entry (SPEC §4.3). */
export function findingYear(id: string): string {
  const year = /^[a-z]+-(\d{4})-\d{4}$/.exec(id)?.[1];
  if (year === undefined) throw new Error(`Not a finding id: ${JSON.stringify(id)}`);
  return year;
}

/** Newest first: the id's year, then `first_published`, then the id, each descending. The Ledger's order, and so every facet page's. */
export function compareNewestFirst(a: Pick<Finding, "id" | "first_published">, b: Pick<Finding, "id" | "first_published">): number {
  return byCodeUnit(findingYear(b.id), findingYear(a.id)) || byCodeUnit(b.first_published, a.first_published) || byCodeUnit(b.id, a.id);
}

/** Every loaded finding as `filedFinding()` files it on `newestDate()`, newest first (`compareNewestFirst()`). */
export function filedFindingsNewestFirst(content: Pick<Content, "briefs" | "corrections" | "findings">): Finding[] {
  return filedFindings(content, newestDate(content)).sort(compareNewestFirst);
}

/** The loaded finding `id` as `filedFinding()` files it, or undefined when there is none or the loader left it out. */
export function filedFindingById(content: Pick<Content, "briefs" | "corrections" | "findings">, id: string): Finding | undefined {
  const finding = content.findings.find((f) => f.id === id);
  return finding === undefined ? undefined : filedFinding(content, finding, newestDate(content));
}

/** The loaded finding `id` filed on `date`, the date of the edition a page shows (a brief's page may file on its own date). Undefined when not loaded. */
export function findingFiledOn(content: Pick<Content, "briefs" | "corrections" | "findings">, id: string, date: IsoDate): Finding | undefined {
  const finding = content.findings.find((f) => f.id === id);
  return finding === undefined ? undefined : filedFinding(content, finding, date);
}

/** The findings `finding` lists as related that the loader kept, filed, in the order it lists them. */
export function relatedFindings(content: Pick<Content, "briefs" | "corrections" | "findings">, finding: Pick<Finding, "related">): Finding[] {
  return finding.related.flatMap((id) => filedFindingById(content, id) ?? []);
}

/** The glossary terms `finding` lists that the loader kept, in the order the finding lists them. */
export function termsOfFinding(content: Pick<Content, "terms">, finding: Pick<Finding, "terms">): Term[] {
  const byId = indexBy(content.terms);
  return finding.terms.flatMap((id) => byId[id] ?? []);
}

/** The loaded term `id`, or undefined. */
export function termById(content: Pick<Content, "terms">, id: string): Term | undefined {
  return content.terms.find((t) => t.id === id);
}

/**
 * A term's name as a page prints it: its English term, and no Chinese one yet, since P4 builds the English site and reads no stored record's
 * `zh` field (SPEC §0.4 row 345; P6 fills it from `term.zh?.term`). `termRefs()` (the Explainer's links), the brief's corrections list and the
 * corrections log all name a term through it.
 */
export function termName(term: Pick<Term, "en">): L10n {
  return { en: term.en.term, zh: null };
}

/** The loaded editions, briefs and day files, that reported `finding` (its `briefs`, which the loader may hold more of than it kept), newest first. */
export function editionsOfFinding(content: Pick<Content, "briefs">, finding: Pick<Finding, "briefs">): Brief[] {
  const reported = new Set<string>(finding.briefs);
  return content.briefs.filter((b) => reported.has(b.date)).sort((a, b) => byCodeUnit(b.date, a.date));
}

/** The maker a claimed AI role names (`claimed by <maker>`, A.3), or null with no named system or a confirmed role. */
export function claimedMaker(finding: Pick<Finding, "ai">): string | null {
  return finding.ai.confidence === "claimed" ? (finding.ai.systems[0]?.maker ?? null) : null;
}

// ── Corrections and reports ──────────────────────────────────────────────────────────────────────

const newestCorrectionFirst = (a: Correction, b: Correction) => byCodeUnit(b.date, a.date) || byCodeUnit(b.id, a.id);

/** Every correction of `corrections`, newest first (date, then id, both descending), as a copy: the corrections log of Methodology and every list below. */
export function correctionsNewestFirst(corrections: readonly Correction[]): Correction[] {
  return [...corrections].sort(newestCorrectionFirst);
}

/** The loaded corrections of finding `id`, newest first (date, then id): the banners of FindingPage (SPEC §7). */
export function correctionsForFinding(content: Pick<Content, "corrections">, id: string): Correction[] {
  return content.corrections.filter((c) => c.finding_id === id).sort(newestCorrectionFirst);
}

/** The loaded corrections of edition `date`'s brief-level text, newest first: BriefView's `#corrections` banners. */
export function correctionsForEdition(content: Pick<Content, "corrections">, date: string): Correction[] {
  return content.corrections.filter((c) => c.edition_date === date).sort(newestCorrectionFirst);
}

/** The loaded corrections of glossary term `termId`, newest first: the Glossary's banners. */
export function correctionsForTerm(content: Pick<Content, "corrections">, termId: string): Correction[] {
  return content.corrections.filter((c) => c.term_id === termId).sort(newestCorrectionFirst);
}

/** The loaded corrections that name issue `id` (their `issue_id`), newest first: the banners of the issue page (SPEC §7 "IssueView and the issue pages"). */
export function correctionsForIssue(content: Pick<Content, "corrections">, id: string): Correction[] {
  return content.corrections.filter((c) => c.issue_id === id).sort(newestCorrectionFirst);
}

/** The loaded corrections that name Learn piece `id` (their `learn_id`), newest first: the banners of the Learn page. */
export function correctionsForLearn(content: Pick<Content, "corrections">, id: string): Correction[] {
  return content.corrections.filter((c) => c.learn_id === id).sort(newestCorrectionFirst);
}

/** The loaded reader reports on finding `id`, in the file's order (`R-0001` first). */
export function reportsForFinding(content: Pick<Content, "reports">, id: string): Report[] {
  return content.reports.filter((r) => r.finding_id === id);
}

/** True for one of the five finding paths that hold one id of a vocabulary (`ID_PATHS` of lib/vocab.ts); any other correction path holds free text. */
export function isIdPath(path: string): path is IdPath {
  return Object.hasOwn(ID_PATHS, path);
}

/**
 * One side of a correction as a page prints it, in `lang`: at a path that holds one id of a vocabulary (`field`, `kind`,
 * `significance`, `ai.role`, `ai.confidence`, SPEC §4.10) the id's label ("AI-solved", never `ai_solved`), else the stored
 * text (a free-text path such as `explainer.how_sure`, and `REMOVED_BEFORE` and `REMOVED_TEXT` for a removed one). A stored `zh`
 * of null prints the English text, as `t()` does. Never throws: a path outside the five, or a value that is no id of its
 * vocabulary, prints the stored text.
 */
export function correctionText(correction: Pick<Correction, "path" | "before" | "after">, side: "before" | "after", lang: Lang): string {
  const value = correction[side];
  const label = isIdPath(correction.path) ? idLabel(correction.path, value.en) : null;
  if (label !== null) return label[lang];
  return t(value, lang);
}

// ── The facets of /ledger/[facet]/[value] (SPEC §6) ─────────────────────────────────────────────

/** The four facets, in the order the Ledger lists them. */
export const FACETS = ["field", "rung", "role", "year"] as const satisfies readonly Facet[];

/** True for one of the four facets: a route's `facet` param is checked with it. */
export function isFacet(value: string): value is Facet {
  return (FACETS as readonly string[]).includes(value);
}

/** The value of a (filed) finding for a facet: its field id, rung id, AI role id or the year of its id. */
export function facetValueOf(finding: Pick<Finding, "id" | "field" | "rung" | "ai">, facet: Facet): string {
  switch (facet) {
    case "field": return finding.field;
    case "rung": return finding.rung;
    case "role": return finding.ai.role;
    case "year": return findingYear(finding.id);
  }
}

/** A facet value's label in both languages, or null when `value` is not a value of that facet (an unknown id, a year not of four digits). */
export function facetLabel(facet: Facet, value: string): Bilingual | null {
  switch (facet) {
    case "field": return (FIELDS as readonly string[]).includes(value) ? FIELD_INFO[value as keyof typeof FIELD_INFO] : null;
    case "rung": return (ALL_RUNGS as readonly string[]).includes(value) ? RUNG_INFO[value as keyof typeof RUNG_INFO] : null;
    case "role": return (AI_ROLES as readonly string[]).includes(value) ? AI_ROLE_INFO[value as keyof typeof AI_ROLE_INFO] : null;
    case "year": return /^\d{4}$/.test(value) ? yearLabel(value) : null;
  }
}

/** The vocabulary's own order of a facet's values; years are not listed (they come from the findings, newest first). */
const FACET_ORDER: Record<Exclude<Facet, "year">, readonly string[]> = { field: FIELDS, rung: ALL_RUNGS, role: AI_ROLES };

/**
 * The values of each facet that at least one loaded finding has, as the newest edition files them: fields, rungs and roles in
 * the vocabulary's order, years newest first. These are the static params of `/ledger/[facet]/[value]` and the Ledger's links.
 */
export function ledgerFacetValues(content: Pick<Content, "briefs" | "corrections" | "findings">): Record<Facet, string[]> {
  const findings = filedFindings(content, newestDate(content));
  const has = (facet: Facet) => new Set(findings.map((f) => facetValueOf(f, facet)));
  const ordered = (facet: Exclude<Facet, "year">) => FACET_ORDER[facet].filter((v) => has(facet).has(v));
  return {
    field: ordered("field"),
    rung: ordered("rung"),
    role: ordered("role"),
    year: [...has("year")].sort((a, b) => byCodeUnit(b, a)),
  };
}

/** `generateStaticParams()` of `/ledger/[facet]/[value]`: one `{ facet, value }` for each value with at least one finding. */
export function ledgerFacetParams(content: Pick<Content, "briefs" | "corrections" | "findings">): { facet: Facet; value: string }[] {
  const values = ledgerFacetValues(content);
  return FACETS.flatMap((facet) => values[facet].map((value) => ({ facet, value })));
}

/** The findings, filed as the newest edition files them and newest first, that have `value` for `facet`; empty for a value no finding has. */
export function findingsForFacet(content: Pick<Content, "briefs" | "corrections" | "findings">, facet: Facet, value: string): Finding[] {
  return filedFindingsNewestFirst(content).filter((f) => facetValueOf(f, facet) === value);
}

/** The newest loaded metrics file (by `date`), or null with none: the masthead's Pace sentence, the trend block and Trends read it (SPEC §7 Charts and FrontPage and the front blocks). */
export function newestMetrics(content: Pick<Content, "metrics">): MetricsFile | null {
  return content.metrics.reduce<MetricsFile | null>((newest, m) => (newest === null || m.date > newest.date ? m : newest), null);
}

// ── Issues and Learn pieces (SPEC §7 "Selectors of the other pages") ──────────────────────────────────────────────

/** Every loaded issue, weekly or special, newest `date` first, then by `id` (SPEC §4.16). */
export function issuesNewestFirst(content: Pick<Content, "issues">): Issue[] {
  return [...content.issues].sort((a, b) => byCodeUnit(b.date, a.date) || byCodeUnit(a.id, b.id));
}

/** The issue with the newest `date`, weekly or special, or null when none is loaded. */
export function newestIssue(content: Pick<Content, "issues">): Issue | null {
  return issuesNewestFirst(content)[0] ?? null;
}

/** The weekly issue with the newest `date`, or null. A special issue never starts a week (SPEC §4.16), so it is not looked at. */
export function newestWeeklyIssue(content: Pick<Content, "issues">): Issue | null {
  return issuesNewestFirst(content).find((issue) => issue.format === "weekly") ?? null;
}

/** The loaded issue `id` (a Saturday's date or a special id), or undefined. */
export function issueById(content: Pick<Content, "issues">, id: string): Issue | undefined {
  return content.issues.find((issue) => issue.id === id);
}

/**
 * The Learn pieces in two lists, `discovery` then `concept`, each with the pieces an issue has used first (newest `first_used` first, then newest `published`,
 * then `id`) and then the unused ones (newest `published` first, then `id`).
 */
export function learnByKind(content: Pick<Content, "learn">): { discovery: LearnPiece[]; concept: LearnPiece[] } {
  const order = (a: LearnPiece, b: LearnPiece): number => {
    if ((a.first_used === null) !== (b.first_used === null)) return a.first_used === null ? 1 : -1;
    const used = a.first_used === null || b.first_used === null ? 0 : byCodeUnit(b.first_used, a.first_used);
    return used || byCodeUnit(b.published, a.published) || byCodeUnit(a.id, b.id);
  };
  const of = (kind: LearnPiece["kind"]) => content.learn.filter((p) => p.kind === kind).sort(order);
  return { discovery: of("discovery"), concept: of("concept") };
}

/** The loaded Learn piece `id`, or undefined. */
export function learnById(content: Pick<Content, "learn">, id: string): LearnPiece | undefined {
  return content.learn.find((p) => p.id === id);
}

// ── The front page's week (SPEC §7 "FrontPage and the front blocks") ───────────────────────────────────────

/**
 * The week the front page reports (SPEC §7 "The week"): `open` when a weekly issue W is loaded and `newestDate()` is after W's date (the week runs from
 * the day after W to `newestDate()`), `issue` on W's own day or any date before it (W's `covers.from` to W's date), `days` when no weekly issue is loaded
 * (the 7 days ending `newestDate()`). `from` and `to` bound the dates of the briefs and day files that belong to the week.
 */
export interface FrontWeek {
  kind: "open" | "issue" | "days";
  from: IsoDate;
  to: IsoDate;
  /** The newest weekly issue; null when `kind` is "days". */
  issue: Issue | null;
}

/** The `FrontWeek` of the content, or null when no brief or day file is loaded. Reads no clock: "now" is `newestDate()`. */
export function frontWeek(content: Pick<Content, "briefs" | "issues">): FrontWeek | null {
  const newest = newestDate(content);
  if (newest === null) return null;
  const issue = newestWeeklyIssue(content);
  if (issue === null) return { kind: "days", from: addDays(newest, -6), to: newest, issue: null };
  if (newest > issue.date) return { kind: "open", from: addDays(issue.date, 1), to: newest, issue };
  return { kind: "issue", from: issue.covers.from, to: issue.date, issue };
}

/** The loaded finding `id` as `filedFinding()` files it on `newestDate()`, or undefined when the loader did not keep it. */
function filedNow(content: Pick<Content, "briefs" | "corrections" | "findings">, id: string): Finding | undefined {
  return filedFindingById(content, id);
}

/** The briefs and day files dated in the week, oldest first. */
function editionsInWeek(content: Pick<Content, "briefs">, week: Pick<FrontWeek, "from" | "to">): Brief[] {
  return content.briefs.filter((b) => b.date >= week.from && b.date <= week.to).sort((a, b) => byCodeUnit(a.date, b.date));
}

/**
 * The findings first shown in the week (SPEC §7 "Filed this week"): `first_brief` dated `from` to `to`, not a history entry, not a catch-up finding, and
 * with an AI role as `filedFinding()` files it on `newestDate()`, since a Landmark made without AI stays in the Ledger, off the front page (JL's default,
 * NON_AI_LANDMARK_ONLY). In `content.findings` order (`compareFindingIds()`); each block sorts them its own way.
 */
export function filedThisWeek(
  content: Pick<Content, "briefs" | "corrections" | "findings">, week: Pick<FrontWeek, "from" | "to">,
): Finding[] {
  return filedFindings(content, newestDate(content)).filter((f) =>
    !f.history && !f.catch_up && f.first_brief !== null && f.first_brief >= week.from && f.first_brief <= week.to && hasAiRole(f));
}

/** The finding a day file's `breaking` names, as filed on `newestDate()`, when the loader kept it and it has an AI role as filed; else undefined. */
function breakingFinding(content: Pick<Content, "briefs" | "corrections" | "findings">, day: DayFile): Finding | undefined {
  if (day.breaking === null) return undefined;
  const finding = filedNow(content, day.breaking);
  return finding !== undefined && hasAiRole(finding) ? finding : undefined;
}

/** The day files dated in the week that carry a Breaking finding passing the AI-role clause, newest first. */
function breakingDays(content: Pick<Content, "briefs" | "corrections" | "findings">, week: Pick<FrontWeek, "from" | "to">): { day: DayFile; finding: Finding }[] {
  return editionsInWeek(content, week).reverse().flatMap((b) => {
    if (!isDayFile(b)) return [];
    const finding = breakingFinding(content, b);
    return finding === undefined ? [] : [{ day: b, finding }];
  });
}

/**
 * The busy test (SPEC §7 "The busy test"): at least one finding filed in the week at Notable or above (`SIGNIFICANCE_INFO` rank 2 or more), or a day file
 * dated in it with a `breaking` that names a finding the loader kept with an AI role as filed. Every other week is quiet, a week with no edition included.
 */
export function isBusyWeek(content: Pick<Content, "briefs" | "corrections" | "findings">, week: Pick<FrontWeek, "from" | "to">): boolean {
  return filedThisWeek(content, week).some((f) => SIGNIFICANCE_INFO[f.significance].rank >= SIGNIFICANCE_INFO.notable.rank)
    || breakingDays(content, week).length > 0;
}

/** The Lead of a busy week (SPEC §7 "FrontPage and the front blocks"): the finding, how it was picked, and for a Breaking Lead the day file and the rung change it lists. */
export interface FrontLead {
  /** `breaking`: a day file's Breaking finding; `issue`: the issue's first development with an AI role; `week`: the week's top filed finding. */
  kind: "breaking" | "issue" | "week";
  /** As `filedFinding()` files it on `newestDate()`. */
  finding: Finding;
  /** The day file whose `breaking` names the finding (kind `breaking`), else null. */
  day: DayFile | null;
  /** That day file's rung change for the finding, a Breaking climb or fall of an earlier finding, else null; the page draws a fall with its row above the block. */
  move: DayRungChange | null;
}

/** Significance rank, a counted rung before an uncounted one, newest `first_brief`, then `compareFindingIds()`: the Lead rule's step (3). */
function compareLeadCandidates(a: Finding, b: Finding): number {
  return SIGNIFICANCE_INFO[b.significance].rank - SIGNIFICANCE_INFO[a.significance].rank
    || Number(isCountedRung(b.rung)) - Number(isCountedRung(a.rung))
    || byCodeUnit(b.first_brief ?? "", a.first_brief ?? "")
    || compareFindingIds(a.id, b.id);
}

/**
 * The Lead (SPEC §7 "FrontPage and the front blocks"), or null in a quiet week: (1) the finding of the newest day file of the week whose `breaking` passes the busy test's
 * AI-role clause; (2) else, in an `issue` week, the finding of the issue's first development that has an AI role as filed; (3) else the week's filed findings
 * ordered by significance rank (highest first), a counted rung before an uncounted one, newest `first_brief`, then `compareFindingIds()`, the first.
 */
export function frontLead(content: Pick<Content, "briefs" | "corrections" | "findings">, week: FrontWeek): FrontLead | null {
  if (!isBusyWeek(content, week)) return null;
  const breaking = breakingDays(content, week)[0];
  if (breaking !== undefined) {
    const move = breaking.day.rung_changes.find((c) => c.finding_id === breaking.finding.id) ?? null;
    return { kind: "breaking", finding: breaking.finding, day: breaking.day, move };
  }
  if (week.kind === "issue" && week.issue !== null) {
    for (const development of week.issue.developments) {
      const finding = filedNow(content, development.finding_id);
      if (finding !== undefined && hasAiRole(finding)) return { kind: "issue", finding, day: null, move: null };
    }
  }
  const top = [...filedThisWeek(content, week)].sort(compareLeadCandidates)[0];
  return top === undefined ? null : { kind: "week", finding: top, day: null, move: null };
}

/** One rung change of the week and the date of the edition that lists it. */
export interface WeekMove {
  /** The date of the brief or day file that lists the change. */
  date: IsoDate;
  /** A day file's change carries the entry's `route`; an old brief's has none, so read it through `routeOf()`. */
  change: RungChange | DayRungChange;
}

/**
 * The rung changes of the week (SPEC §7 "FrontPage and the front blocks" (the On the ladder row)), but those of a finding the loader did not keep or that has no AI role as filed (a Landmark made
 * without AI stays in the Ledger, off the front page; this reads `rung_changes`, not filings, so it needs its own clause). Newest edition first, then in each
 * edition's order. All of them: the block shows 10 and says `andMore()` of the rest.
 */
export function movesThisWeek(content: Pick<Content, "briefs" | "corrections" | "findings">, week: Pick<FrontWeek, "from" | "to">): WeekMove[] {
  return editionsInWeek(content, week).reverse().flatMap((edition) =>
    edition.rung_changes.flatMap((change): WeekMove[] => {
      const finding = filedNow(content, change.finding_id);
      return finding !== undefined && hasAiRole(finding) ? [{ date: edition.date, change }] : [];
    }));
}

/**
 * The findings for which `isBigClaimWaiting()` is true, newest `first_published` first, then `compareFindingIds()`, as filed on `newestDate()`. A weekly
 * issue's `waiting` uses the same order (SPEC §4.16).
 */
export function bigClaimsWaiting(content: Pick<Content, "briefs" | "corrections" | "findings">): Finding[] {
  return filedFindings(content, newestDate(content))
    .filter((f) => isBigClaimWaiting(f))
    .sort((a, b) => byCodeUnit(b.first_published, a.first_published) || compareFindingIds(a.id, b.id));
}

/**
 * The AI landmarks of the Ledger (SPEC §7 "FrontPage and the front blocks"): findings filed `landmark` with an AI role at a counted rung, newest `first_published` first, then
 * `compareFindingIds()`. Landmarks without an AI role stay in the Ledger and off the front page (JL's default). The Landmark bar here is the new one: Pace C
 * alone keeps the old bar (SPEC §7 Charts and Page text).
 */
export function aiLandmarks(content: Pick<Content, "briefs" | "corrections" | "findings">): Finding[] {
  return filedFindings(content, newestDate(content))
    .filter((f) => f.significance === "landmark" && hasAiRole(f) && isCountedRung(f.rung))
    .sort((a, b) => byCodeUnit(b.first_published, a.first_published) || compareFindingIds(a.id, b.id));
}

/** A development of an issue whose finding the loader kept, with an AI role as filed on `newestDate()`, and that finding: what the Latest issue block lists. */
export function developmentsWithAiRole(
  content: Pick<Content, "briefs" | "corrections" | "findings">, issue: Pick<Issue, "developments">,
): { development: Development; finding: Finding }[] {
  return issue.developments.flatMap((development) => {
    const finding = filedNow(content, development.finding_id);
    return finding !== undefined && hasAiRole(finding) ? [{ development, finding }] : [];
  });
}

/** The Learn rotation's first Saturday when no special issue is loaded (SPEC §7 "FrontPage and the front blocks" (the Learn something row)). */
export const LEARN_ROTATION_START: IsoDate = "2026-01-03";

/** The Saturday on or before `date` (a Saturday is its own day). */
function saturdayOnOrBefore(date: IsoDate): IsoDate {
  return addDays(date, -((weekday(date) + 1) % 7));
}

const learnOrder = (a: LearnPiece, b: LearnPiece): number => byCodeUnit(a.published, b.published) || byCodeUnit(a.id, b.id);

/**
 * The Learn rotation's order (SPEC §7 "FrontPage and the front blocks" (the Learn something row)): the newest special issue's `learn` piece when it is set and loaded; then each discovery whose
 * first `based_on` finding is a development of that issue, in the issue's development order; then every other piece, concept cards included, by `published`
 * and `id`. Each piece appears once, at its first place. With no special issue it is every piece by `published` and `id`.
 */
export function learnRotation(content: Pick<Content, "issues" | "learn">): LearnPiece[] {
  const special = issuesNewestFirst(content).find((issue) => issue.format === "special") ?? null;
  const out: LearnPiece[] = [];
  const add = (piece: LearnPiece | undefined) => {
    if (piece !== undefined && !out.includes(piece)) out.push(piece);
  };
  if (special !== null) {
    if (special.learn !== null) add(learnById(content, special.learn));
    for (const development of special.developments) {
      for (const piece of [...content.learn].sort(learnOrder)) {
        if (piece.kind === "discovery" && piece.based_on[0] === development.finding_id) add(piece);
      }
    }
  }
  for (const piece of [...content.learn].sort(learnOrder)) add(piece);
  return out;
}

/**
 * The Learn piece of the front page (SPEC §7 "FrontPage and the front blocks" (the Learn something row)), or null with no piece loaded: the piece the newest weekly issue names in `learn`; with no
 * weekly issue (or one whose piece the loader left out), the weekly rotation of `learnRotation()` at index floor(`daysBetween(S, newestDate())` / 7) mod the
 * count, where S is the Saturday on or before the newest special issue's `date`, or `LEARN_ROTATION_START` with none. The rotation turns on Saturdays, needs no
 * clock and gives every build of the same content the same piece. With no brief or day file loaded the week count is 0.
 */
export function frontLearn(content: Pick<Content, "briefs" | "issues" | "learn">): LearnPiece | null {
  const weekly = newestWeeklyIssue(content);
  const named = weekly?.learn == null ? undefined : learnById(content, weekly.learn);
  if (named !== undefined) return named;
  const rotation = learnRotation(content);
  if (rotation.length === 0) return null;
  const special = issuesNewestFirst(content).find((issue) => issue.format === "special") ?? null;
  const start = special === null ? LEARN_ROTATION_START : saturdayOnOrBefore(special.date);
  const now = newestDate(content);
  const weeks = now === null ? 0 : Math.floor(daysBetween(start, now) / 7);
  return rotation[((weeks % rotation.length) + rotation.length) % rotation.length]!;
}

/**
 * What the quiet line says of the status files (SPEC §7 "FrontPage and the front blocks"): the sum, over the status files dated in the week that hold one, of the
 * `candidates.ranked` of each file's newest run record that has candidates (a later record with none, such as an issue-only rerun, which skips collect, or a skipped
 * Run now, does not take the morning's count away, as the chat edition's day line reads it), and how many such files there are; `ranked` is null when none does.
 * A candidate ranked on two mornings counts twice, and the line says so.
 */
export function screenedThisWeek(
  content: Pick<Content, "status">, week: Pick<FrontWeek, "from" | "to">,
): { ranked: number | null; mornings: number } {
  const counts = content.status
    .filter((file) => file.date >= week.from && file.date <= week.to)
    .flatMap((file) => {
      const ranked = file.runs.findLast((run) => run.candidates !== null)?.candidates?.ranked;
      return ranked === undefined ? [] : [ranked];
    });
  return { ranked: counts.length === 0 ? null : counts.reduce((sum, n) => sum + n, 0), mornings: counts.length };
}
