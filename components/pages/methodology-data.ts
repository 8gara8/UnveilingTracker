// What `/methodology` reads besides lib/vocab.ts and the STYLE.md sections (SPEC §6 `/methodology`, §7 for the routes table): which STYLE.md sections the page renders
// and where, the config versions the Pace was built with, the journals it counts (`in_pace` true) and those left out, the
// primary-source allowlist's groups, the feed-status rows from the last 14 status files and the corrections log. Pure over a loaded
// `Content` and config: no file, no clock and no Markdown (only MethodologyPage imports lib/markdown, SPEC §7 "Untrusted text").
//
// Cyber's components/pages/methodology-data.ts at the fork commit 3ced1fb, adapted: `STYLE_SECTIONS` (the numbers of this project's
// routine/STYLE.md), `FEED_DAYS`, `lastStatusDays()` and `feedRows()` are Cyber's; the config versions, the journal split, the allowlist
// groups and the log's targets are this project's (Cyber's Gap parameters, regions and finders have no counterpart).
import type { LoadedConfig } from "@/lib/config";
import type { Content } from "@/lib/content";
import type { L10n } from "@/lib/i18n";
import type { AllowlistGroup } from "@/lib/page-text";
import type { Correction } from "@/lib/schema/misc";
import type { FeedRecord, StatusFile } from "@/lib/schema/status";
import type { JournalEntry } from "@/lib/schema/config";
import { removedPathsForFinding } from "@/components/finding/props";
import { isRemoved } from "@/components/finding/text";
import { issueTitle } from "@/lib/page-text";
import { editionPath, findingPath, glossaryPath, issuePath, learnPath } from "@/lib/site";
import { briefByDate, filedFindingById, issueById, learnById, termById, termName } from "@/lib/site-data";
import { CHECKED_ROUTES, RUNG_ROUTES, routeBadge, type RungRoute } from "@/lib/vocab";

/**
 * The routine/STYLE.md section numbers (§11) that Methodology renders through `section(md, n)`: "What counts" and "Dangerous detail" under
 * How the brief is written, then the ladder, the AI role and Sources under their own headings. A test checks their titles.
 */
export const STYLE_SECTIONS = { counts: 2, ladder: 3, role: 4, sources: 7, dangerous: 9 } as const;

/** The section numbers in the order the spec lists them (2, 3, 4, 7 and 9). */
export const STYLE_NUMBERS: readonly number[] = [
  STYLE_SECTIONS.counts, STYLE_SECTIONS.ladder, STYLE_SECTIONS.role, STYLE_SECTIONS.sources, STYLE_SECTIONS.dangerous,
];

/** How many status files the feeds table reads (§6 `/methodology`: feed status, 14 days). */
export const FEED_DAYS = 14;

/**
 * One feeds-table row: a feed of `config/sources.yaml` and its record in each of the last status files, from each day's last run record
 * that lists feeds (a skipped rerun or a start record lists none).
 */
export interface FeedRow {
  id: string;
  name: string;
  /** The newest status file's record (its last run that lists feeds), or null when that run did not list the feed. */
  latest: FeedRecord | null;
  /** Days whose last run that lists feeds had the feed "ok". */
  okDays: number;
  /** Status files read (at most FEED_DAYS). */
  days: number;
}

/**
 * The last FEED_DAYS valid status files, oldest first, each with the feeds by id of its last run record that lists feeds; an empty map
 * when no record that day lists feeds, so the day reads "not run".
 */
export function lastStatusDays(status: readonly StatusFile[]): { date: string; feeds: Map<string, FeedRecord> }[] {
  return status.slice(-FEED_DAYS).map((s) => {
    const run = [...s.runs].reverse().find((r) => r.feeds.length > 0);
    return { date: s.date, feeds: new Map((run?.feeds ?? []).map((f) => [f.id, f])) };
  });
}

/** A row for every feed of the registry, in its order, from the last FEED_DAYS status files. */
export function feedRows(status: readonly StatusFile[], sources: Pick<LoadedConfig["sources"], "feeds">): FeedRow[] {
  const days = lastStatusDays(status);
  const newest = days.at(-1);
  return sources.feeds.map((feed) => ({
    id: feed.id,
    name: feed.name,
    latest: newest?.feeds.get(feed.id) ?? null,
    okDays: days.filter((d) => d.feeds.get(feed.id)?.status === "ok").length,
    days: days.length,
  }));
}

/** The config files whose versions the Pace is built with, and the source allowlist's, with the version each has now. */
export interface ConfigVersionRow {
  file: string;
  version: number;
}

/** `ai-terms.json`, `journals.json`, `fields.json` and `counters.json` (the versions a metrics file records, §4.7), then `source-tiers.json`. */
export function configVersionRows(config: Pick<LoadedConfig, "versions" | "sourceTiers">): ConfigVersionRow[] {
  return [
    { file: "ai-terms.json", version: config.versions.ai_terms },
    { file: "journals.json", version: config.versions.journals },
    { file: "fields.json", version: config.versions.fields },
    { file: "counters.json", version: config.versions.counters },
    { file: "source-tiers.json", version: config.sourceTiers.version },
  ];
}

/** The journals A counts (`in_pace` true) and the ones the tracker follows but A leaves out, each in the file's order. */
export function journalSplit(journals: readonly JournalEntry[]): { counted: JournalEntry[]; left: JournalEntry[] } {
  return { counted: journals.filter((j) => j.in_pace), left: journals.filter((j) => !j.in_pace) };
}

/** One group of the primary-source allowlist: its kind and the names of its entries, in the file's order. */
export interface AllowlistRow {
  group: AllowlistGroup;
  names: string[];
}

/** The allowlist's four named groups: publishers, registries, identifier resolvers and expert-reaction sources (`config/source-tiers.json`). */
export function allowlistRows(config: Pick<LoadedConfig, "sourceTiers">): AllowlistRow[] {
  const t = config.sourceTiers;
  return [
    { group: "publishers", names: t.publishers.map((p) => p.name) },
    { group: "registries", names: t.registries.map((r) => r.name) },
    { group: "resolvers", names: t.resolvers.map((r) => r.name) },
    { group: "reactions", names: t.reaction_sources.map((r) => r.name) },
  ];
}

/**
 * What one correction of the log names: a finding, an edition, a glossary term, an issue or a Learn piece (SPEC §7: the log's two new targets), with the words to print for it and where it links.
 * `label` is null for a record the site does not show (a finding or a term the loader left out, or whose title a `removed` correction took),
 * and then nothing names it: a term the loader hid for its own name has an id that can hold that name (§6), so the log never prints one.
 */
export interface LogTarget {
  kind: "finding" | "edition" | "term" | "issue" | "learn";
  /** The finding's title (an `L10n`), the term's English name, the issue's title (`issueTitle()`), the Learn piece's title or the edition's date; null when the record is not shown. */
  label: L10n | null;
  /** The edition's date, when the target is an edition (printed as its long date). */
  date: string | null;
  /** The page it links to, or null. */
  href: string | null;
}

/** The target of a correction, resolved against what the site loaded. */
export function logTarget(
  content: Pick<Content, "briefs" | "corrections" | "findings" | "terms" | "issues" | "learn">,
  c: Pick<Correction, "finding_id" | "edition_date" | "term_id" | "issue_id" | "learn_id">,
): LogTarget {
  if (c.finding_id !== null) {
    const finding = filedFindingById(content, c.finding_id);
    if (finding === undefined) return { kind: "finding", label: null, date: null, href: null };
    const titleRemoved = isRemoved("title", removedPathsForFinding(content, finding.id));
    return { kind: "finding", label: titleRemoved ? null : finding.title, date: null, href: findingPath(finding.id) };
  }
  if (c.edition_date !== null) {
    const loaded = briefByDate(content, c.edition_date) !== undefined;
    return { kind: "edition", label: null, date: c.edition_date, href: loaded ? editionPath(c.edition_date) : null };
  }
  if (c.issue_id !== null) {
    const issue = issueById(content, c.issue_id);
    return issue === undefined ? { kind: "issue", label: null, date: null, href: null } : { kind: "issue", label: issueTitle(issue), date: null, href: issuePath(issue.id) };
  }
  if (c.learn_id !== null) {
    const piece = learnById(content, c.learn_id);
    if (piece === undefined) return { kind: "learn", label: null, date: null, href: null };
    // A `removed` correction that took the piece's title leaves it unnamed, as a finding's is (SPEC §4.10).
    const titleRemoved = content.corrections.some((x) => x.learn_id === piece.id && x.type === "removed" && x.path === "title");
    return { kind: "learn", label: titleRemoved ? null : piece.title, date: null, href: learnPath(piece.id) };
  }
  const term = c.term_id === null ? undefined : termById(content, c.term_id);
  if (term === undefined) return { kind: "term", label: null, date: null, href: null };
  return { kind: "term", label: termName(term), date: null, href: glossaryPath(term.id) };
}

/**
 * What each route means, as the route table of SPEC §4.2 words it (the record that lifted a finding to its rung, public and by someone outside the team); the page
 * prints it beside the route's badge (SPEC §7 "Charts" (Methodology, as R2 left it): `methodology.routes`). English only until P6, like the route labels.
 */
export const ROUTE_MEANINGS: Record<RungRoute, string> = {
  peer_review: "A paper in a journal or a refereed conference",
  machine_proof: "A Lean, Coq or Isabelle proof accepted outside the team: merged into mathlib, recorded by a curator, or confirmed by a named outside mathematician to state the right theorem",
  rerun: "Another team reports reproducing the result with the released code, data or weights",
  experts: "Two or more named researchers from different institutions, outside the finding's team, each say in their own post or page that they checked it",
  curator: "A problem-list curator, a competition or benchmark organizer, or a prize body records the result",
  record: "A setback only: a retraction notice, or a statement from the publisher of the papers it reports",
  independent_paper: "A paper, statement or checker's record from a team other than the authors",
  two_routes: "Two Checked routes from different parties",
  trial: "A trial endpoint met, in a paper or statement",
};

/** One row of the routes table: the route's id, its badge ("Checked · peer review") and what it means. */
export interface RouteRow {
  route: RungRoute;
  badge: string;
  meaning: string;
}

/** A row for every route of `RUNG_ROUTES`, in its order (Checked's six, then Confirmed's three), each with `routeBadge()` of its rung and route. */
export function routeRows(): RouteRow[] {
  return RUNG_ROUTES.map((route) => ({
    route,
    badge: routeBadge((CHECKED_ROUTES as readonly string[]).includes(route) ? "checked" : "confirmed", route),
    meaning: ROUTE_MEANINGS[route],
  }));
}
