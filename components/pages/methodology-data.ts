// What `/methodology` reads besides lib/vocab.ts and the STYLE.md sections (SPEC §6 `/methodology`): which STYLE.md sections the page renders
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
import { removedPathsOf } from "@/components/finding/props";
import { byCodeUnit } from "@/lib/ids";
import { editionPath, findingPath, glossaryPath } from "@/lib/site";
import { briefByDate, correctionsForFinding, filedFindingById, termById } from "@/lib/site-data";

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

/** Every correction, newest first (date, then id, both descending). */
export function correctionsNewestFirst(corrections: readonly Correction[]): Correction[] {
  return [...corrections].sort((a, b) => byCodeUnit(b.date, a.date) || byCodeUnit(b.id, a.id));
}

/**
 * What one correction of the log names: a finding, an edition or a glossary term, with the words to print for it and where it links.
 * `label` is null for a record the site does not show (a finding or a term the loader left out, or whose title a `removed` correction took),
 * and then nothing names it: a term the loader hid for its own name has an id that can hold that name (§6), so the log never prints one.
 */
export interface LogTarget {
  kind: "finding" | "edition" | "term";
  /** The finding's title (an `L10n`), the term's English name, or the edition's date; null when the record is not shown. */
  label: L10n | null;
  /** The edition's date, when the target is an edition (printed as its long date). */
  date: string | null;
  /** The page it links to, or null. */
  href: string | null;
}

/** The target of a correction, resolved against what the site loaded. */
export function logTarget(content: Pick<Content, "briefs" | "corrections" | "findings" | "terms">, c: Pick<Correction, "finding_id" | "edition_date" | "term_id">): LogTarget {
  if (c.finding_id !== null) {
    const finding = filedFindingById(content, c.finding_id);
    if (finding === undefined) return { kind: "finding", label: null, date: null, href: null };
    const titleRemoved = removedPathsOf(correctionsForFinding(content, finding.id)).includes("title");
    return { kind: "finding", label: titleRemoved ? null : finding.title, date: null, href: findingPath(finding.id) };
  }
  if (c.edition_date !== null) {
    const loaded = briefByDate(content, c.edition_date) !== undefined;
    return { kind: "edition", label: null, date: c.edition_date, href: loaded ? editionPath(c.edition_date) : null };
  }
  const term = c.term_id === null ? undefined : termById(content, c.term_id);
  if (term === undefined) return { kind: "term", label: null, date: null, href: null };
  return { kind: "term", label: { en: term.en.term, zh: null }, date: null, href: glossaryPath(term.id) };
}
