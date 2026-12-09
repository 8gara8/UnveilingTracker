// The contract of the issue page and the issues list (SPEC §12.5 "The issue page `/issues/[id]` and the list `/issues`"): `IssueViewProps`, which
// `/issues/[id]` spreads into `<IssueView>`, `issuePropsFor(content, id)`, the one builder for the page and its tests, and `issueRowsFor(content)`,
// which builds the rows of `/issues`. `IssueView` and its parts are written against these props (a sample issue, or a literal with `findings` resolved
// by hand). Nothing here reads a clock, a network or a file but through the `Content` it is given and `config/` (`chartDataFor()`).
//
// New for this project; Cyber has no counterpart (its `briefPropsFor()` is the pattern: everything one page needs for one id, or null).

import { chartDataFor, type ChartData } from "@/components/charts/props";
import { findingViewFor, removedPathsForFinding, type FindingView } from "@/components/finding/props";
import { l10nOrRemoved } from "@/components/finding/text";
import type { Content } from "@/lib/content";
import type { Bilingual, L10n, Lang } from "@/lib/i18n";
import { editionTime, issueCovers, issueTitle } from "@/lib/page-text";
import type { IsoDate } from "@/lib/schema/common";
import type { Finding } from "@/lib/schema/finding";
import type { Issue } from "@/lib/schema/issue";
import type { LearnPiece } from "@/lib/schema/learn";
import type { Correction } from "@/lib/schema/misc";
import { correctionsForIssue, filedFindingById, findingFiledOn, issueById, issuesNewestFirst, learnById } from "@/lib/site-data";

/** An issue named by a link: the older and the newer issue of the page, or the issue that first used a Learn piece. */
export interface IssueLink {
  id: string;
  date: IsoDate;
  /** `issueTitle()`: "Issue of Saturday 31 October 2026" or "2026 so far". */
  title: Bilingual;
}

/**
 * `IssueView` (SPEC §12.5): the masthead, then in this order, with these ids, `#week`, `#developments`, `#ladder` (a weekly issue's), `#waiting`, `#trend`,
 * `#learn`, `#didnt-hold` and `#corrections`, then the links to the older and newer issue. A section with nothing to show is left out, except `#week`,
 * `#trend` and `#didnt-hold` (which says `NONE_FOUND`). A finding the loader did not keep is left out wherever the issue names it.
 */
export interface IssueViewProps {
  lang: Lang;
  issue: Issue;
  /**
   * Every finding the issue names that the loader kept, by id, as `findingViewFor()` builds it (today's rung and route, its title with a `removed`
   * correction applied): the developments, the ladder, the waiting list and the entries of `didnt_hold`.
   */
  findings: Readonly<Record<string, FindingView>>;
  /** Each development's finding as the loaded corrections file it on the issue's date (`findingFiledOn()`), by id: its AI chip is the one of that date. */
  filed: Readonly<Record<string, Finding>>;
  /** The loaded corrections that name this issue (`correctionsForIssue()`), newest first: the banners of `#corrections`. */
  corrections: readonly Correction[];
  /**
   * The chart data of the issue's metrics file (`chartDataFor()`), or null when `trend.chart` is null or the loader skipped the file (the chart is then
   * left out and `issuePropsFor()` logs a build warning).
   */
  chart: ChartData | null;
  /** The Learn piece the issue names, or null when `learn` is null or the piece is not loaded. */
  learn: LearnPiece | null;
  /** The loaded issue just before this one and the one just after it, across both formats (`issuesNewestFirst()` order). */
  older: IssueLink | null;
  newer: IssueLink | null;
}

/** The ids of every finding an issue names (each once, in the order they are met). */
export function findingIdsOfIssue(issue: Pick<Issue, "developments" | "ladder" | "waiting" | "didnt_hold">): string[] {
  const ids = [
    ...issue.developments.map((d) => d.finding_id),
    ...issue.ladder.map((m) => m.finding_id),
    ...issue.waiting,
    ...issue.didnt_hold.map((d) => d.finding_id),
  ];
  return [...new Set(ids)];
}

/** The link to an issue (its id, date and title). */
export function issueLinkOf(issue: Pick<Issue, "id" | "date" | "format">): IssueLink {
  return { id: issue.id, date: issue.date, title: issueTitle(issue) };
}

/** The date in a metrics file name, `metrics/2026-10-31.json` → `2026-10-31`. */
export function metricsDateOf(file: string): IsoDate {
  return file.replace(/^metrics\//, "").replace(/\.json$/, "");
}

/**
 * Everything `IssueView` needs for issue `id`, or null when no loaded issue has it (the route then renders the 404). The trend chart's data is
 * `chartDataFor()` of the issue's own metrics file; when `trend.chart` is set and the loader skipped that file the chart is null and one build warning goes to
 * `log` (default `console.warn`), as the loader's own skip lines do.
 */
export function issuePropsFor(content: Content, id: string, lang: Lang = "en", log: (line: string) => void = (line) => console.warn(line)): IssueViewProps | null {
  const issue = issueById(content, id);
  if (issue === undefined) return null;
  const findings: Record<string, FindingView> = {};
  for (const fid of findingIdsOfIssue(issue)) {
    const view = findingViewFor(content, fid);
    if (view !== null) findings[fid] = view;
  }
  const filed: Record<string, Finding> = {};
  for (const d of issue.developments) {
    const finding = findingFiledOn(content, d.finding_id, issue.date);
    if (finding !== undefined) filed[d.finding_id] = finding;
  }
  let chart: ChartData | null = null;
  if (issue.trend.chart !== null) {
    chart = chartDataFor(content, metricsDateOf(issue.trend.metrics_file));
    if (chart === null) log(`issue ${issue.id}: the ${issue.trend.chart} chart is left out, ${issue.trend.metrics_file} is not loaded`);
  }
  const order = issuesNewestFirst(content);
  const at = order.findIndex((i) => i.id === issue.id);
  const older = order[at + 1];
  const newer = at > 0 ? order[at - 1] : undefined;
  return {
    lang,
    issue,
    findings,
    filed,
    corrections: correctionsForIssue(content, issue.id),
    chart,
    learn: issue.learn === null ? null : (learnById(content, issue.learn) ?? null),
    older: older === undefined ? null : issueLinkOf(older),
    newer: newer === undefined ? null : issueLinkOf(newer),
  };
}

// ── The list ─────────────────────────────────────────────────────────────────────────────────────

/** One row of `/issues` (SPEC §12.5): the title, the format label's issue, the span, the development count, whether a correction names it, the time and the first title. */
export interface IssueRow {
  issue: Pick<Issue, "id" | "format" | "date">;
  /** `issueTitle()`. */
  title: Bilingual;
  /** `issueCovers()`. */
  covers: Bilingual;
  /** The number of developments the issue lists (`findingCount()` prints it). */
  developments: number;
  /** True when a stored correction names the issue (`issue_id`). */
  corrected: boolean;
  /** `editionTime()` of `published_at`. */
  published: Bilingual;
  /** The title of the first development whose finding is loaded, a `removed` correction applied; null with none. */
  first: L10n | null;
}

/** Every loaded issue as a row of `/issues`, newest first (`issuesNewestFirst()`). */
export function issueRowsFor(content: Pick<Content, "briefs" | "corrections" | "findings" | "issues">): IssueRow[] {
  return issuesNewestFirst(content).map((issue) => {
    let first: L10n | null = null;
    for (const d of issue.developments) {
      const finding = filedFindingById(content, d.finding_id);
      if (finding === undefined) continue;
      first = l10nOrRemoved(finding.title, "title", removedPathsForFinding(content, finding.id));
      break;
    }
    return {
      issue: { id: issue.id, format: issue.format, date: issue.date },
      title: issueTitle(issue),
      covers: issueCovers(issue),
      developments: issue.developments.length,
      corrected: content.corrections.some((c) => c.issue_id === issue.id),
      published: editionTime(issue.published_at, issue.late),
      first,
    };
  });
}
