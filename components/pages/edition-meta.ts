// STUB (foundation): lane brief replaces this file when it needs more than this. The metadata `/` and `/brief/[date]` set for an edition
// (SPEC §6 "Metadata"): the title is the edition's long date, the description its Lead's first sentence, the Open Graph block names its
// `/og/brief/<date>` image. The layout writes the `ut-edition` meta itself (lib/site-meta.ts `editionMarker()`), so no page sets `other`.
// Text only; Next.js escapes every value.
//
// Cyber's components/pages/edition-meta.ts at the fork commit 3ced1fb, adapted: the page sets no marker (the layout does, on every page).
import type { Metadata } from "next";
import { longDateText } from "@/lib/page-text";
import type { Brief } from "@/lib/schema/brief";
import { briefImage, pageMetadata } from "@/lib/site-meta";

/** Title, description and Open Graph of an edition's page at `path` (`/` or `/brief/<date>`). */
export function editionMetadata(brief: Brief, path: string): Metadata {
  return pageMetadata({ page: longDateText(brief.date).en, path, first: brief.lead[0]?.text.en ?? null, image: briefImage(brief), type: "article" });
}
