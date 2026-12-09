// The contract of the front page (SPEC §7 "FrontPage and the front blocks"): `FrontPageProps`, which `FrontPage` renders, and `frontPagePropsFor(content, lang)`, the one
// builder for the page and its tests, as `briefPropsFor()` is for a brief. It reads the selectors of lib/site-data.ts (`frontWeek()`, `filedThisWeek()`,
// `isBusyWeek()`, `frontLead()`, `movesThisWeek()`, `bigClaimsWaiting()`, `aiLandmarks()`, `frontLearn()`, `screenedThisWeek()`), cuts each list to the length its
// block shows and resolves every finding a block prints (its route, its maker and the paths a `removed` correction took), so each component is written against
// plain data. The props hold the findings as `filedFinding()` files them on `newestDate()` and no model text but what a record stores; the words around them
// are `pageText()` keys and builders. It builds nothing from a clock: "now" is `newestDate()`.
//
// New for this project; Cyber's `/` shows one brief and has no counterpart.

import type { ClimbedChange } from "@/components/brief/ClimbedOrFell";
import { chartDataFor, type ChartData } from "@/components/charts/props";
import { findingViewFor, removedPathsByFinding, type FindingView } from "@/components/finding/props";
import { findingRoute, checkerEntries } from "@/components/finding/route";
import { l10nOrRemoved, makerShown } from "@/components/finding/text";
import { staleBannerPropsFor } from "@/components/layout/frame";
import type { StaleBannerProps } from "@/components/layout/props";
import type { Content } from "@/lib/content";
import { addDays } from "@/lib/dates";
import type { L10n, Lang } from "@/lib/i18n";
import { t } from "@/lib/i18n";
import { byCodeUnit, compareFindingIds } from "@/lib/ids";
import { isFellRung } from "@/lib/rungs";
import type { IsoDate } from "@/lib/schema/common";
import type { Finding } from "@/lib/schema/finding";
import { ISSUE_WAITING_MAX, type Issue } from "@/lib/schema/issue";
import type { LearnPiece } from "@/lib/schema/learn";
import {
  aiLandmarks, bigClaimsWaiting, claimedMaker, developmentsWithAiRole, filedThisWeek, frontLead, frontWeek, isBusyWeek, movesThisWeek, newestIssue,
  newestMetrics, newestWeeklyIssue, screenedThisWeek, frontLearn, type FrontLead, type FrontWeek,
} from "@/lib/site-data";
import { splitSentences } from "@/lib/text";
import { SIGNIFICANCE_INFO, type RungRoute } from "@/lib/vocab";

/** SPEC §7 "FrontPage and the front blocks" (the On the ladder row): the moves list shows at most 10. Big claims waiting shows at most `ISSUE_WAITING_MAX` (§4.16), also 10. */
export const FRONT_LIST_MAX = 10;
/** SPEC §7 "FrontPage and the front blocks" (the AI landmarks row): at most 5 rows. */
export const FRONT_LANDMARKS_MAX = 5;
/** SPEC §7 "FrontPage and the front blocks" (the Latest issue row): the titles of its first 3 developments whose findings have an AI role. */
export const FRONT_ISSUE_DEVELOPMENTS = 3;

/** One finding as a list row prints it: the finding as filed, its route, the maker its AI chip names and the paths a `removed` correction took (the title reads them). */
export interface FrontRowData {
  finding: Finding;
  route: RungRoute | null;
  maker: string | null;
  removedPaths: readonly string[];
}

/** A Big claims row: the finding's row and the sentence that would settle it (`big_if_holds`, null never for a waiting claim but kept total). */
export interface FrontClaimRow extends FrontRowData {
  sentence: L10n | null;
}

/** The Lead (SPEC §7 "FrontPage and the front blocks"): a Breaking Lead is a story, any other an item; a fall of the Breaking finding is drawn as a row above the block. */
export interface FrontLeadProps {
  kind: FrontLead["kind"];
  view: FindingView;
  depth: "story" | "item";
  /** The day file's `update` for a returning Breaking finding; null otherwise. */
  update: L10n | null;
  /** The Breaking finding's own rung change when it is a fall; null otherwise. */
  fall: ClimbedChange | null;
}

/** The Latest issue block: the issue, its headline (the first sentence of `week`) and up to three developments with an AI role, each as the finding's title. */
export interface FrontIssueProps {
  issue: Pick<Issue, "id" | "date" | "format" | "covers">;
  headline: string | null;
  developments: readonly { id: string; title: L10n }[];
}

/** The trend note of the newest weekly issue, with its link target. */
export interface FrontIssueTrend {
  id: string;
  text: L10n;
}

export interface FrontPageProps {
  lang: Lang;
  week: FrontWeek;
  /** `busy` or `quiet`: the order of the blocks (SPEC §7 "The two orders"). */
  order: "busy" | "quiet";
  /** The props of `StaleBanner` for the newest edition, or null with none. */
  stale: StaleBannerProps | null;
  /** Busy only: the Lead; null in a quiet week. */
  lead: FrontLeadProps | null;
  /** Busy only: the week's filed findings but the Lead, newest `first_brief` first, then significance rank, then id. */
  thisWeek: readonly FrontRowData[];
  /** Quiet only: the findings the week filed (all below Notable), as This week's rows. */
  alsoFiled: readonly FrontRowData[];
  /** `screenedThisWeek()`, for `quietWeek()`. */
  screened: { ranked: number | null; mornings: number };
  latest: FrontIssueProps | null;
  /** The first 10 rung changes of the week and how many more there are, with the views `ClimbedOrFell` reads (by finding id). */
  moves: { changes: readonly ClimbedChange[]; more: number; findings: Readonly<Record<string, FindingView>> };
  /** The first 10 big claims waiting and how many more there are. */
  claims: { rows: readonly FrontClaimRow[]; more: number };
  /** The newest loaded metrics file's chart data (null when none is loaded), and the newest weekly issue's trend note (null with no weekly issue). */
  trend: { data: ChartData | null; issue: FrontIssueTrend | null };
  learn: LearnPiece | null;
  landmarks: readonly FrontRowData[];
}

/** Newest `first_brief` first, then significance rank (highest first), then `compareFindingIds()`: the order of This week so far and the quiet list (SPEC §7). */
export function compareFiledRows(a: Finding, b: Finding): number {
  return byCodeUnit(b.first_brief ?? "", a.first_brief ?? "")
    || SIGNIFICANCE_INFO[b.significance].rank - SIGNIFICANCE_INFO[a.significance].rank
    || compareFindingIds(a.id, b.id);
}

/** The week the page reports: `frontWeek()`, or, when only an issue is loaded, the 7 days to the issue's date (no edition belongs to it, so the lists that read editions, the rung changes and the Breaking days, are empty; the lists that read each finding's `first_brief` still list what was filed in those days). */
function weekOf(content: Content): FrontWeek | null {
  const week = frontWeek(content);
  if (week !== null) return week;
  const issue = newestIssue(content);
  return issue === null ? null : { kind: "days", from: addDays(issue.date, -6), to: issue.date, issue: null };
}

/** Everything `FrontPage` needs, or null when no brief, day file or issue is loaded (the route then shows `noEditionYet()` alone). */
export function frontPagePropsFor(content: Content, lang: Lang = "en"): FrontPageProps | null {
  const week = weekOf(content);
  if (week === null) return null;
  const checkers = checkerEntries();
  const removed = removedPathsByFinding(content.corrections);
  const stored = new Map(content.findings.map((f) => [f.id, f]));
  const row = (finding: Finding): FrontRowData => {
    const removedPaths = removed.get(finding.id) ?? [];
    return {
      finding,
      // As FindingView reads it: the route comes from the stored finding, so a correction that refiles the finding later changes nothing.
      route: findingRoute(stored.get(finding.id) ?? finding, content.corrections, checkers),
      maker: makerShown({ maker: claimedMaker(finding), removedPaths }),
      removedPaths,
    };
  };

  const busy = isBusyWeek(content, week);
  const filed = [...filedThisWeek(content, week)].sort(compareFiledRows);

  let lead: FrontLeadProps | null = null;
  const picked = busy ? frontLead(content, week) : null;
  if (picked !== null) {
    const view = findingViewFor(content, picked.finding.id);
    if (view !== null) {
      const update = picked.day?.items.find((item) => item.finding_id === picked.finding.id)?.update ?? null;
      lead = {
        kind: picked.kind,
        view,
        depth: picked.kind === "breaking" ? "story" : "item",
        update,
        fall: picked.move !== null && isFellRung(picked.move.to) ? picked.move : null,
      };
    }
  }

  const issue = newestIssue(content);
  const latest: FrontIssueProps | null = issue === null ? null : {
    issue: { id: issue.id, date: issue.date, format: issue.format, covers: issue.covers },
    headline: splitSentences(t(issue.week, lang))[0] ?? null,
    developments: developmentsWithAiRole(content, issue).slice(0, FRONT_ISSUE_DEVELOPMENTS).map(({ finding }) => ({
      id: finding.id,
      title: l10nOrRemoved(finding.title, "title", removed.get(finding.id) ?? []),
    })),
  };

  const moves = movesThisWeek(content, week);
  const shownMoves = moves.slice(0, FRONT_LIST_MAX).map((m) => m.change);
  const moveViews: Record<string, FindingView> = {};
  for (const change of shownMoves) {
    const view = moveViews[change.finding_id] ?? findingViewFor(content, change.finding_id);
    if (view !== null) moveViews[change.finding_id] = view;
  }

  const claims = bigClaimsWaiting(content);
  const weekly = newestWeeklyIssue(content);
  return {
    lang,
    week,
    order: busy ? "busy" : "quiet",
    stale: staleBannerPropsFor(content, lang),
    lead,
    thisWeek: busy ? filed.filter((f) => f.id !== lead?.view.finding.id).map(row) : [],
    alsoFiled: busy ? [] : filed.map(row),
    screened: screenedThisWeek(content, week),
    latest,
    moves: { changes: shownMoves, more: Math.max(0, moves.length - FRONT_LIST_MAX), findings: moveViews },
    claims: {
      rows: claims.slice(0, ISSUE_WAITING_MAX).map((f) => ({ ...row(f), sentence: f.big_if_holds })),
      more: Math.max(0, claims.length - ISSUE_WAITING_MAX),
    },
    trend: { data: chartDataFor(content, newestMetrics(content)?.date ?? null), issue: weekly === null ? null : { id: weekly.id, text: weekly.trend.text } },
    learn: frontLearn(content),
    landmarks: aiLandmarks(content).slice(0, FRONT_LANDMARKS_MAX).map(row),
  };
}

/** The first date of an `IsoDate`'s year, for the Landmarks rows: "2026". */
export function yearOf(date: IsoDate): string {
  return date.slice(0, 4);
}
