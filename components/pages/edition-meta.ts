// The metadata `/` and `/brief/[date]` set for an edition (SPEC §6 "Metadata"): the title is the edition's long date, the description
// its Lead's first sentence (the site's tagline when the Lead has none, as on a data-only edition), and the Open Graph block names its
// `/og/brief/<date>` image. The layout writes the `ut-edition` meta itself (`editionMarker()` of lib/site-meta.ts), so no page sets
// `other`, and no page sets `alternates`: the `/zh/` counterpart does not exist before P6. Text only; Next.js escapes every value.
//
// Cyber's components/pages/edition-meta.ts at the fork commit 3ced1fb, adapted: the page sets no marker (the layout does, on every page),
// the title is `longDateText()` and the description the Lead's first line, read as the English text.
import type { Metadata } from "next";
import { longDateText } from "@/lib/page-text";
import type { WeekdayBrief } from "@/lib/schema/brief";
import { briefImage, pageMetadata } from "@/lib/site-meta";

/** Title, description and Open Graph of an edition's page at `path` (`/` or `/brief/<date>`). */
export function editionMetadata(brief: WeekdayBrief, path: string): Metadata {
  return pageMetadata({ page: longDateText(brief.date).en, path, first: brief.lead[0]?.text.en ?? null, image: briefImage(brief), type: "article" });
}
