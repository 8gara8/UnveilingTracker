// Content for the front page's selectors and pages (R2, SPEC §12.5): a minimal valid weekly issue, special issue, day file and Learn piece,
// built through the schemas of lib/schema/ with the builders of stored-world.ts, and `withFront()`, which attaches them to a copy of the
// sample (`copyOfSample()`), so a case can have a week that the sample's seven weekday briefs lack. The sample runs from Monday 2026-10-12 to
// Sunday 2026-10-18 (its newest edition is 2026-10-18); the Saturday 2026-10-17 and the Saturday 2026-10-10 sit inside and just before it.
// Nothing here reads a clock or a file.
//
// New in R2; the FRONT lane's page tests reuse it.

import type { Content } from "@/lib/content";
import { addDays, dataCutoffFor, lastSunday } from "@/lib/dates";
import type { Brief, DayFile } from "@/lib/schema/brief";
import type { Issue } from "@/lib/schema/issue";
import type { LearnPiece } from "@/lib/schema/learn";
import type { Finding } from "@/lib/schema/finding";
import { copyOfSample } from "./chat-world";
import { dayFileOf, issueOf, learnOf } from "./stored-world";

type Json = Record<string, unknown>;

/** A Saturday: `weeklyIssue()` and `dayFile()` take any date, but a weekly issue is valid only on one. */
export const SAT_BEFORE = "2026-10-10";
/** The Saturday inside the sample's week (10-12 to 10-18). */
export const SAT_INSIDE = "2026-10-17";
/** The Saturday after the sample's newest edition. */
export const SAT_AFTER = "2026-10-24";

/** A weekly issue dated `date` (a Saturday) that covers the 7 days to it and names the Learn piece `a-card`, ranks no development unless `over` lists some. */
export function weeklyIssue(date: string, over: Json = {}): Issue {
  return issueOf({
    id: date,
    date,
    covers: { from: addDays(date, -6), to: date },
    published_at: `${date}T04:05:00+08:00`,
    developments: [],
    learn: "a-card",
    trend: { text: { en: "The share is higher.", zh: null }, chart: "pace", metrics_file: `metrics/${date}.json` },
    computed: { word_count: 60, zh_chars: null, development_count: 0 },
    provenance: { run_id: `${date.replaceAll("-", "")}-031500`, code_commit: "0000000000000000000000000000000000000000", data_cutoff: lastSunday(dataCutoffFor(date)) },
    ...over,
  });
}

/** The special issue `2026-so-far`, dated `date`, covering the catch-up's span; `over` says the rest (its `learn` is null unless set). */
export function specialIssue(date = "2026-12-20", over: Json = {}): Issue {
  return issueOf({
    id: "2026-so-far",
    format: "special",
    date,
    covers: { from: "2026-01-01", to: "2026-12-07" },
    published_at: `${date}T04:05:00+08:00`,
    developments: [],
    learn: null,
    trend: { text: { en: "The share is higher.", zh: null }, chart: null, metrics_file: `metrics/${date}.json` },
    computed: { word_count: 60, zh_chars: null, development_count: 0 },
    provenance: { run_id: `${date.replaceAll("-", "")}-031500`, code_commit: "0000000000000000000000000000000000000000", data_cutoff: lastSunday(dataCutoffFor(date)) },
    ...over,
  });
}

/** A day file for `date` (R3's weekday record); `over` says the rest, a `breaking` finding id among it. */
export function dayFile(date: string, over: Json = {}): DayFile {
  return dayFileOf(date, over);
}

/** A Learn piece `id`; `kind` `discovery` is given the finding it retells, a concept card none. */
export function learnPiece(id: string, kind: "discovery" | "concept" = "concept", over: Json = {}): LearnPiece {
  return learnOf({
    id,
    kind,
    title: { en: `Title of ${id}`, zh: null },
    text: { en: `First sentence of ${id}. A second sentence.`, zh: null },
    based_on: kind === "discovery" ? ["phys-2026-0147"] : [],
    published: "2026-12-12",
    first_used: null,
    updated: "2026-12-12",
    ...over,
  });
}

/** What `withFront()` adds to a copy of the sample. */
export interface FrontParts {
  issues?: readonly Issue[];
  learn?: readonly LearnPiece[];
  /** Day files, added to the sample's briefs. */
  days?: readonly DayFile[];
  /** Only the sample's briefs for which this is true stay (the others are dropped; `days` are added after it). */
  keepBriefs?: (brief: Brief) => boolean;
  /** Changes each stored finding in place before the result is returned. */
  edit?: (finding: Finding) => void;
}

/** A copy of the sample with `parts` attached; the sample itself is never written. Briefs stay oldest first, issues newest first, Learn pieces by id. */
export function withFront(parts: FrontParts = {}): Content {
  const content = copyOfSample() as Content & { briefs: Brief[]; issues: Issue[]; learn: LearnPiece[] };
  if (parts.keepBriefs !== undefined) content.briefs = content.briefs.filter(parts.keepBriefs);
  content.briefs = [...content.briefs, ...(parts.days ?? [])].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  content.issues = [...(parts.issues ?? [])].sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? 1 : -1));
  content.learn = [...(parts.learn ?? [])].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (parts.edit !== undefined) for (const finding of content.findings) parts.edit(finding);
  return content;
}
