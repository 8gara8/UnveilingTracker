// The Archive's rows (SPEC §6 `/archive`, §7 "BriefView and section order" (A day file's page)): one for every brief and day file the site loaded, newest first (never `archive-index.json`,
// so a brief the loader skipped is never linked), each with the edition's kind, its finding count, whether a stored correction names the edition (the
// archive index's `corrected`, §4.10), the time it was published and a title: a stored brief's story of the day when that finding is loaded; for a day
// file the Breaking finding's title, else the first filed finding's title (a finding the loader kept), else the day file's `note`. Issues are listed on
// `/issues`, not here. Pure over a loaded `Content`: no file, no clock, no markup.
//
// Cyber's components/pages/archive-text.ts at the fork commit 3ced1fb, adapted: the rows are this project's (an edition's kind and its
// finding count in place of Cyber's kicker with its AI-linked count); `editionsLine()` moved into lib/page-text.ts, which both languages read.
import { filedFindingById } from "@/lib/site-data";
import type { Content } from "@/lib/content";
import type { Bilingual, L10n, Lang } from "@/lib/i18n";
import { editionLabel, editionTime } from "@/lib/page-text";
import { isDayFile, type Brief } from "@/lib/schema/brief";
import type { Edition } from "@/lib/schema/common";
import type { Finding } from "@/lib/schema/finding";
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
  /**
   * The title column: a stored brief's story of the day's title, or null when the edition has no story, the finding is not loaded, or a `removed` correction
   * took its title; for a day file the Breaking finding's title, else the first filed finding's, else the day file's `note` (null on a data-only day file).
   */
  story: L10n | null;
}

/** The finding whose title heads the row: a brief's story; a day file's Breaking finding, else its first filed finding, the loader having kept it. */
function titleFinding(content: Pick<Content, "corrections" | "findings" | "briefs">, brief: Brief): Finding | undefined {
  if (!isDayFile(brief)) return brief.story === null ? undefined : filedFindingById(content, brief.story.finding_id);
  const ids = [...(brief.breaking === null ? [] : [brief.breaking]), ...brief.items.map((item) => item.finding_id)];
  for (const id of ids) {
    const finding = filedFindingById(content, id);
    if (finding !== undefined) return finding;
  }
  return undefined;
}

/** The title of a row with no finding: a day file's `note`, else nothing (a stored brief with no story or an unloaded one has none). */
function noteOf(brief: Brief): L10n | null {
  return isDayFile(brief) ? brief.note : null;
}

/**
 * Every loaded edition as an archive row, newest first. `lang` decides only whether "English-only" follows the kind: it does on a Chinese
 * page for an edition whose `languages.zh` is false (§6), never on the English page, where it says nothing.
 */
export function archiveRows(content: Pick<Content, "briefs" | "corrections" | "findings">, lang: Lang): ArchiveRow[] {
  return [...content.briefs].reverse().map((brief) => {
    const finding = titleFinding(content, brief);
    const titleRemoved = finding !== undefined && isRemoved("title", removedPathsForFinding(content, finding.id));
    return {
      date: brief.date,
      edition: brief.edition,
      kind: editionLabel(brief.edition, lang === "zh" && !brief.languages.zh),
      findings: brief.computed.finding_count,
      corrected: content.corrections.some((c) => c.edition_date === brief.date),
      published: editionTime(brief.published_at, brief.late),
      story: finding === undefined ? noteOf(brief) : titleRemoved ? null : finding.title,
    };
  });
}
