// The metadata `/brief/[date]` sets for an edition (SPEC §6 "Metadata", §7 "BriefView and section order" (A day file's page)): the title is the edition's long date, the description
// its Lead's first sentence for a stored brief, and for a day file the "What was found" first sentence of its lead finding (the Breaking one, else the
// first of its `items` that the loader kept, as `findingMetaText()` reads it, so a removed sentence is never printed), else the day file's own `note`; the site's tagline when
// there is none, as on a data-only edition. The Open Graph block names its `/og/brief/<date>` image. The layout writes the `ut-edition` meta itself
// (`editionMarker()` of lib/site-meta.ts), so no page sets `other`, and no page sets `alternates`: the `/zh/` counterpart does not exist before P6.
// Text only; Next.js escapes every value.
//
// Cyber's components/pages/edition-meta.ts at the fork commit 3ced1fb, adapted: the page sets no marker (the layout does, on every page),
// the title is `longDateText()` and the description the Lead's first line, read as the English text.
import type { Metadata } from "next";
import { findingMetaText } from "@/components/finding/text";
import { removedPathsForFinding } from "@/components/finding/props";
import type { Content } from "@/lib/content";
import { longDateText } from "@/lib/page-text";
import { isDayFile, type Brief } from "@/lib/schema/brief";
import { briefImage, pageMetadata } from "@/lib/site-meta";
import { filedFindingById } from "@/lib/site-data";

/** The first sentence a day file's description reads, or null: its lead finding's "What was found" (Breaking first, else the first item), else its `note`. */
export function dayFileFirst(content: Pick<Content, "briefs" | "corrections" | "findings">, brief: Brief): string | null {
  if (!isDayFile(brief)) return null;
  // The Breaking finding, else the first item, the loader having kept it (as the Archive's `titleFinding()` reads them).
  const ids = [...(brief.breaking === null ? [] : [brief.breaking]), ...brief.items.map((item) => item.finding_id)];
  for (const id of ids) {
    const finding = filedFindingById(content, id);
    if (finding === undefined) continue;
    const first = findingMetaText({ finding, removedPaths: removedPathsForFinding(content, finding.id) }).first;
    if (first !== null) return first;
    break;
  }
  return brief.note?.en ?? null;
}

/** Title, description and Open Graph of an edition's page at `path` (`/brief/<date>`); `content` is read only for a day file's lead finding. */
export function editionMetadata(brief: Brief, path: string, content?: Pick<Content, "briefs" | "corrections" | "findings">): Metadata {
  const first = isDayFile(brief) ? (content === undefined ? (brief.note?.en ?? null) : dayFileFirst(content, brief)) : (brief.lead[0]?.text.en ?? null);
  return pageMetadata({ page: longDateText(brief.date).en, path, first, image: briefImage(brief), type: "article" });
}
