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
import { filedFinding, filedFindings, weekdayBriefs } from "./content";
import { t, type Bilingual, type L10n, type Lang } from "./i18n";
import { byCodeUnit } from "./ids";
import { yearLabel, type Facet } from "./page-text";
import type { WeekdayBrief } from "./schema/brief";
import type { Finding } from "./schema/finding";
import type { IsoDate } from "./schema/common";
import type { Correction, Report } from "./schema/misc";
import type { Term } from "./schema/glossary";
import { ALL_RUNGS, AI_ROLES, AI_ROLE_INFO, FIELDS, FIELD_INFO, ID_PATHS, RUNG_INFO, idLabel, type IdPath } from "./vocab";

/** id → record. */
export function indexBy<T extends { id: string }>(items: readonly T[]): Record<string, T> {
  return Object.fromEntries(items.map((x) => [x.id, x]));
}

// ── Editions ─────────────────────────────────────────────────────────────────────────────────────

// Until R2 the site draws weekday briefs alone (SPEC §12.1): a stored day file, issue or Learn piece is not drawn, and a content
// folder that holds one must not change or crash a route. Every selector below that reads `content.briefs` reads `weekdayBriefs()`
// of it, and `newestWeekdayDate()` stands in for `newestDate()` where findings are filed.

/** The date of the newest weekday brief, or null with none: the date every page files its findings on (a day file's date never counts). */
export function newestWeekdayDate(content: Pick<Content, "briefs">): IsoDate | null {
  return weekdayBriefs(content).reduce<IsoDate | null>((newest, b) => (newest === null || b.date > newest ? b.date : newest), null);
}

/** The newest loaded weekday brief, which `/` shows and the `ut-edition` meta names, or null when none loaded. */
export function newestBrief(content: Pick<Content, "briefs">): WeekdayBrief | null {
  return weekdayBriefs(content).at(-1) ?? null;
}

/** The loaded weekday brief of `date`, or undefined (a day file of that date is not drawn before R2). */
export function briefByDate(content: Pick<Content, "briefs">, date: string): WeekdayBrief | undefined {
  return weekdayBriefs(content).find((b) => b.date === date);
}

/** The editions before and after `date` among the loaded weekday briefs (oldest first), or null at either end. */
export function neighbours(content: Pick<Content, "briefs">, date: string): { prev: IsoDate | null; next: IsoDate | null } {
  const dates = weekdayBriefs(content).map((b) => b.date);
  const i = dates.indexOf(date);
  return { prev: i > 0 ? dates[i - 1]! : null, next: i >= 0 && i < dates.length - 1 ? dates[i + 1]! : null };
}

/** True when `date` is the newest loaded weekday edition: the only one that shows `StaleBanner` besides `/` (SPEC §6). */
export function isNewestEdition(content: Pick<Content, "briefs">, date: string): boolean {
  return newestWeekdayDate(content) === date;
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

/** Every loaded finding as `filedFinding()` files it on the newest edition's date, newest first (`compareNewestFirst()`). */
export function filedFindingsNewestFirst(content: Pick<Content, "briefs" | "corrections" | "findings">): Finding[] {
  return filedFindings(content, newestWeekdayDate(content)).sort(compareNewestFirst);
}

/** The loaded finding `id` as `filedFinding()` files it, or undefined when there is none or the loader left it out. */
export function filedFindingById(content: Pick<Content, "briefs" | "corrections" | "findings">, id: string): Finding | undefined {
  const finding = content.findings.find((f) => f.id === id);
  return finding === undefined ? undefined : filedFinding(content, finding, newestWeekdayDate(content));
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

/** The loaded editions that reported `finding` (its `briefs`, which the loader may hold more of than it kept), newest first. */
export function editionsOfFinding(content: Pick<Content, "briefs">, finding: Pick<Finding, "briefs">): WeekdayBrief[] {
  const reported = new Set<string>(finding.briefs);
  return weekdayBriefs(content).filter((b) => reported.has(b.date)).reverse();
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
  const findings = filedFindings(content, newestWeekdayDate(content));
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
