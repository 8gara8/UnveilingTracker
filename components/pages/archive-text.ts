// The Archive's rows (SPEC §6 `/archive`): one for every edition the site loaded, newest first (never `archive-index.json`, so a brief the loader
// skipped is never linked), each with the edition's kind, its finding count, whether a stored correction names the edition (the archive
// index's `corrected`, §4.10), the time it was published and the title of its story of the day when that finding is loaded. Pure over a
// loaded `Content`: no file, no clock, no markup.
//
// Cyber's components/pages/archive-text.ts at the fork commit 3ced1fb, adapted: the rows are this project's (an edition's kind and its
// finding count in place of Cyber's kicker with its AI-linked count); `editionsLine()` moved into lib/page-text.ts, which both languages read.
import { filedFindingById } from "@/lib/site-data";
import { weekdayBriefs, type Content } from "@/lib/content";
import type { Bilingual, L10n, Lang } from "@/lib/i18n";
import { editionLabel, editionTime } from "@/lib/page-text";
import type { Edition } from "@/lib/schema/common";
import { removedPathsForFinding } from "@/components/finding/props";
import { isRemoved } from "@/components/finding/text";

/** One edition's row. */
export interface ArchiveRow {
  date: string;
  edition: Edition;
  /** `editionLabel()`: "Full", "Partial", "Data-only", with "English-only" after it on a Chinese page for an edition with no Chinese. */
  kind: Bilingual;
  /** The findings its story and items show (`computed.finding_count`). */
  findings: number;
  /** True when a stored correction names the edition by `edition_date` (a correction of a finding or a term in it does not mark it). */
  corrected: boolean;
  /** `editionTime()`: "Published 04:12 Taipei", with " (late)" for a late edition. */
  published: Bilingual;
  /** The story of the day's title, or null when the edition has no story, the finding is not loaded, or a `removed` correction took its title. */
  story: L10n | null;
}

/**
 * Every loaded edition as an archive row, newest first. `lang` decides only whether "English-only" follows the kind: it does on a Chinese
 * page for an edition whose `languages.zh` is false (§6), never on the English page, where it says nothing.
 */
export function archiveRows(content: Pick<Content, "briefs" | "corrections" | "findings">, lang: Lang): ArchiveRow[] {
  return weekdayBriefs(content).reverse().map((brief) => {
    const finding = brief.story === null ? undefined : filedFindingById(content, brief.story.finding_id);
    const titleRemoved = finding !== undefined && isRemoved("title", removedPathsForFinding(content, finding.id));
    return {
      date: brief.date,
      edition: brief.edition,
      kind: editionLabel(brief.edition, lang === "zh" && !brief.languages.zh),
      findings: brief.computed.finding_count,
      corrected: content.corrections.some((c) => c.edition_date === brief.date),
      published: editionTime(brief.published_at, brief.late),
      story: finding === undefined || titleRemoved ? null : finding.title,
    };
  });
}
