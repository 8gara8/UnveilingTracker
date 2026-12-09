// The contract of the brief page (SPEC §7 "BriefView and section order"): `BriefViewProps`, which `/` and `/brief/[date]` spread into
// `<BriefView>`, and `briefPropsFor(content, date)`, which builds it. `BriefView` and its sections are written against these
// props (a sample brief, or a literal with `findings` resolved by hand); they render `FindingBlock` and the chips through
// `FindingView`, and `MondayCharts` through `ChartData`. `editionCorrections` and the hidden-term filter of `corrections` are built
// here, so that both routes and every test build the props one way.
//
// Cyber's components/brief/props.ts at the fork commit 3ced1fb, adapted: `BriefViewProps` and `briefPropsFor()` are Cyber's pattern
// (everything BriefView needs for one date, or null when no loaded brief has it); its gap and region fields give way to
// this project's resolved findings, corrections, charts and stale banner.

import type { Content } from "@/lib/content";
import type { Bilingual, L10n, Lang } from "@/lib/i18n";
import { issueTitle } from "@/lib/page-text";
import { isDayFile, type Brief } from "@/lib/schema/brief";
import type { IsoDate } from "@/lib/schema/common";
import type { Correction } from "@/lib/schema/misc";
import { chartDataFor, type ChartData } from "@/components/charts/props";
import { findingViewFor, type FindingView } from "@/components/finding/props";
import { staleBannerPropsFor } from "@/components/layout/frame";
import type { StaleBannerProps } from "@/components/layout/props";
import { briefByDate, correctionsForEdition, isNewestEdition, issueById, learnById, neighbours, termById, termName } from "@/lib/site-data";

/**
 * `BriefView` (SPEC §7, §7 "BriefView and section order" (A day file's page)) renders a day file (`format: "day"`) as: the masthead with the dateline `FORMATS.day` and its `note`, `#breaking`
 * (the Breaking finding as a story block, a fall with its `ClimbedOrFell` row above it), `#filed` (the other `items`), `#climbed-or-fell`, `#corrections`,
 * `#sources` and the older and newer links: no `#lead`, no `END_LINE` and no Pace sentence. A stored daily, Monday or Sunday brief it renders, with these section ids: `#lead`, `#story`, `#more`, `#climbed-or-fell`, `#ideas`, `#also`,
 * `#deep-dive` (Sunday), `#review` (Monday: big picture, remarkable, the charts, field counts, What didn't hold up this week,
 * `StrongestAgainst`), `#corrections`, `#sources` (a collapsed `<details>`), then `END_LINE`. A section with nothing to show is left out,
 * except the Lead. The edition's own notices (`status_note`, the data-only and English-only notices, a late or partial edition) and
 * its masthead (the date, `editionLabel()`, `editionTime()`) come first.
 */
export interface BriefViewProps {
  lang: Lang;
  brief: Brief;
  /**
   * Every finding the brief names that the loader kept, by id, each resolved as `findingViewFor()` builds it: the story, the items,
   * the deep dive's finding, the rung changes' findings, the Lead's citations, the review's remarkable, fell, setbacks and strongest
   * against ids, and the findings its corrections name. A section leaves out an id that has no entry (SPEC §6: a page leaves out
   * what it cannot find).
   */
  findings: Readonly<Record<string, FindingView>>;
  /**
   * The loaded corrections the brief lists (`brief.corrections` resolved by id, in the brief's order); a correction the loader left out
   * is not here, and neither is one that names a glossary term the loader did not keep: such a term's id holds the name that failed
   * DUAL_USE or BLOCKED_HOST (§8.9), so the id is never printed and its glossary entry does not exist (`lib/chat.ts shownCorrections()`
   * leaves it out of the chat edition the same way).
   */
  corrections: readonly Correction[];
  /**
   * The names of the glossary terms that `corrections` name, by term id (`termName()`: the English term until P6), so that the list prints a
   * term by its name and never by its id. A term the loader kept is here; a correction of one it did not keep is not in `corrections`.
   */
  termNames: Readonly<Record<string, L10n>>;
  /**
   * The loaded corrections whose `edition_date` is this edition's date (`correctionsForEdition()`), which SPEC §4.10 shows as banners on
   * that edition's page. Required, so that a caller who leaves it out fails the typecheck and does not silently lose the section.
   */
  editionCorrections: readonly Correction[];
  /** The dates of the loaded editions, newest first: the corrections list links only an edition the site has. */
  editionDates: readonly IsoDate[];
  /** `issueTitle()` of each loaded issue a listed correction names (`issue_id`), by issue id: a day file lists such a correction (SPEC §7). */
  issueTitles: Readonly<Record<string, Bilingual>>;
  /** The title of each loaded Learn piece a listed correction names (`learn_id`), by id. */
  learnTitles: Readonly<Record<string, L10n>>;
  /** The edition's charts for the Monday review (`brief.review` set and its metrics file loaded), else null. */
  charts: ChartData | null;
  /** True for the newest loaded brief: `BriefView` then shows `StaleBanner` (SPEC §6: on `/` and the newest `/brief/[date]`). */
  isLatest: boolean;
  /** The props of `StaleBanner` for the newest edition, set exactly when `isLatest` is true. */
  stale: StaleBannerProps | null;
  /** The loaded editions before and after this one, for the "Newer edition" and "Older edition" links. */
  prevDate: IsoDate | null;
  nextDate: IsoDate | null;
}

/** The ids of every finding a brief or a day file names (see `BriefViewProps.findings`), each once, in the order they are met. */
export function findingIdsOf(brief: Brief): string[] {
  const ids: string[] = [];
  if (isDayFile(brief)) {
    if (brief.breaking !== null) ids.push(brief.breaking);
    for (const item of brief.items) ids.push(item.finding_id);
    for (const change of brief.rung_changes) ids.push(change.finding_id);
    for (const c of brief.corrections) if (c.finding_id !== null) ids.push(c.finding_id);
    return [...new Set(ids)];
  }
  if (brief.story) ids.push(brief.story.finding_id);
  for (const item of brief.items) ids.push(item.finding_id);
  for (const line of brief.lead) ids.push(...line.finding_ids);
  for (const change of brief.rung_changes) ids.push(change.finding_id);
  if (brief.deep_dive) ids.push(brief.deep_dive.finding_id);
  if (brief.review) {
    const review = brief.review;
    if (review.remarkable) ids.push(review.remarkable.finding_id);
    ids.push(...review.fell, ...review.setbacks, ...review.strongest_against.finding_ids);
  }
  for (const c of brief.corrections) if (c.finding_id !== null) ids.push(c.finding_id);
  return [...new Set(ids)];
}

/** Everything `BriefView` needs for one date, or null when no loaded brief has it (the route then renders the 404). */
export function briefPropsFor(content: Content, date: IsoDate, lang: Lang = "en"): BriefViewProps | null {
  const brief = briefByDate(content, date);
  if (brief === undefined) return null;
  const { prev, next } = neighbours(content, date);
  const findings: Record<string, FindingView> = {};
  for (const id of findingIdsOf(brief)) {
    const view = findingViewFor(content, id);
    if (view !== null) findings[id] = view;
  }
  const byId = new Map(content.corrections.map((c) => [c.id, c]));
  const corrections = brief.corrections
    .flatMap((c) => byId.get(c.id) ?? [])
    .filter((c) => c.term_id === null || termById(content, c.term_id) !== undefined);
  const termNames: Record<string, L10n> = {};
  for (const c of corrections) {
    const term = c.term_id === null ? undefined : termById(content, c.term_id);
    if (term !== undefined) termNames[term.id] = termName(term);
  }
  const isLatest = isNewestEdition(content, date);
  const issueTitles: Record<string, Bilingual> = {};
  const learnTitles: Record<string, L10n> = {};
  for (const c of corrections) {
    const issue = c.issue_id === null ? undefined : issueById(content, c.issue_id);
    if (issue !== undefined) issueTitles[issue.id] = issueTitle(issue);
    const piece = c.learn_id === null ? undefined : learnById(content, c.learn_id);
    if (piece !== undefined) learnTitles[piece.id] = piece.title;
  }
  return {
    lang,
    brief,
    findings,
    corrections,
    termNames,
    editionCorrections: correctionsForEdition(content, date),
    editionDates: content.briefs.map((b) => b.date).reverse(),
    issueTitles,
    learnTitles,
    charts: isDayFile(brief) || brief.review === null ? null : chartDataFor(content, date),
    isLatest,
    stale: isLatest ? staleBannerPropsFor(content, lang) : null,
    prevDate: prev,
    nextDate: next,
  };
}
