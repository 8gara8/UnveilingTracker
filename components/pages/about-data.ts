// What `/about` reads besides lib/page-text.ts (SPEC §6 `/about`): the data credits and the reader reports. The credits are the `Credit:` lines of
// docs/SOURCES.md, each once in the order the file first gives it (the same credit stands under every feed of one publisher), read at build time
// by `readCredits()`; `parseCredits()` is the pure part. A report row is a stored reader report as About shows it: its id, the issue it came from,
// the finding it names (a link only when the site loaded that finding), the kind of error the form named, its status, its dates and the reason when
// it has one. Never the report's evidence link and never a word the reader typed (the run reads only the form's fields, §8.9).
//
// New for this project; Cyber's About page shows no credits or reports, so it has no counterpart.
import fs from "node:fs";
import path from "node:path";
import type { Content } from "@/lib/content";
import { taipeiDateOf } from "@/lib/dates";
import type { L10n } from "@/lib/i18n";
import { byCodeUnit } from "@/lib/ids";
import type { Report, ReportStatus } from "@/lib/schema/misc";
import { filedFindingById } from "@/lib/site-data";
import type { ReportKind } from "@/lib/vocab";
import { removedPathsForFinding } from "@/components/finding/props";
import { isRemoved } from "@/components/finding/text";

/** A line of docs/SOURCES.md that starts a credit: `Credit:` and the text after it (the Chinese `Credit (zh):` line is not one). */
const CREDIT_LINE = /^Credit: ?(.*\S)\s*$/;

/**
 * Every `Credit:` line of the document's text, its credit alone, each once and in the order the file first gives it. A line that only says
 * `Credit:` (nothing after it) is not a credit.
 */
export function parseCredits(markdown: string): string[] {
  const seen = new Set<string>();
  const credits: string[] = [];
  for (const line of markdown.split("\n")) {
    const credit = CREDIT_LINE.exec(line)?.[1];
    if (credit === undefined || seen.has(credit)) continue;
    seen.add(credit);
    credits.push(credit);
  }
  return credits;
}

/** The credits of docs/SOURCES.md as the working folder holds it (read at build time, never bundled, SPEC §6). */
export function readCredits(): string[] {
  // turbopackIgnore: SOURCES.md is read at build time, never bundled.
  return parseCredits(fs.readFileSync(path.join(/*turbopackIgnore: true*/ process.cwd(), "docs", "SOURCES.md"), "utf8"));
}

/** One reader report as About lists it. */
export interface ReportRow {
  id: string;
  /** The GitHub issue the form opened. */
  issueNumber: number;
  findingId: string;
  /** True when the site loaded the finding, so its page exists and the row links to it. */
  findingLoaded: boolean;
  /** The finding's title when the site loaded it and no `removed` correction took it (an `L10n`), else null: the row then names the id alone. */
  findingTitle: L10n | null;
  kind: ReportKind;
  status: ReportStatus;
  /** The Taipei date the report was received. */
  received: string;
  /** The date it was decided, or null while it is open. */
  resolvedOn: string | null;
  /** The agent's reason (at most 40 words), or null (an open report, and one JL closed, have none). */
  reason: L10n | null;
}

/**
 * Every stored report, newest received first (the id breaks a tie, both descending). A report whose finding the loader left out keeps its
 * row, with no title and no link; so does one whose finding's title a `removed` correction took.
 */
export function reportRows(content: Pick<Content, "reports" | "briefs" | "findings" | "corrections">): ReportRow[] {
  return [...content.reports]
    .sort((a: Report, b: Report) => Date.parse(b.received) - Date.parse(a.received) || byCodeUnit(b.id, a.id))
    .map((r) => {
      const finding = filedFindingById(content, r.finding_id);
      const titleRemoved = finding !== undefined && isRemoved("title", removedPathsForFinding(content, finding.id));
      return {
        id: r.id,
        issueNumber: r.issue_number,
        findingId: r.finding_id,
        findingLoaded: finding !== undefined,
        findingTitle: finding === undefined || titleRemoved ? null : finding.title,
        kind: r.kind,
        status: r.status,
        received: taipeiDateOf(r.received),
        resolvedOn: r.resolved_on,
        reason: r.reason,
      };
    });
}
