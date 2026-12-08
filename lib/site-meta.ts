// The page metadata every route builds the same way (SPEC §6 "Metadata"): `pageMetadata()` gives a page its `title`
// (`<page> · Unveiling Tracker`), `description` and Open Graph block (`title`, `description`, `url`, `locale`, `siteName`, `type`,
// `images`), and `editionMarker()` writes the content of the layout's `ut-edition` meta (`DATE EDITION PUBLISHED_AT`). A page's
// `openGraph` replaces the layout's wholly in Next.js, so a page never writes one by hand: it calls `pageMetadata()`. No page sets
// `other` (the layout's `ut-edition` meta lives there and a child's `other` would replace it), no `alternates.languages` (the
// Chinese pages are P6's) and no favicon, robots, sitemap or manifest (SPEC §6; the layout sets `robots` in sample mode).
// Pure over its arguments and lib/site.ts; no file, clock or network.
//
// Cyber's components/pages/edition-meta.ts at the fork commit 3ced1fb, adapted: `editionMarker()` is Cyber's with this
// project's meta name; the metadata builder (shared by every route, with an image) is new.

import type { Metadata } from "next";
import { loadContent } from "./content";
import { OG_LOCALE } from "./i18n";
import { metaDescription, pageTitle } from "./page-text";
import type { WeekdayBrief } from "./schema/brief";
import { SITE_NAME, SITE_TAGLINE, ogPath } from "./site";
import { newestBrief } from "./site-data";
import { splitSentences } from "./text";

/** The `name` of the layout's marker meta, read by the deploy check (`EDITION_META_NAME` of scripts/lib/deploy.ts, which the app never imports). */
export const EDITION_META_NAME = "ut-edition";

/** The marker's content: "2026-10-18 full 2026-10-18T04:12:00+08:00": the date, the edition kind and `published_at`, as the deploy check parses them. */
export function editionMarker(brief: Pick<WeekdayBrief, "date" | "edition" | "published_at">): string {
  return `${brief.date} ${brief.edition} ${brief.published_at}`;
}

/** The first sentence of `text` (lib/text.ts `splitSentences()`), or null for a blank text: what a description is made from (SPEC §6). */
export function firstSentence(text: string | null | undefined): string | null {
  return splitSentences(text ?? "")[0] ?? null;
}

export interface PageMeta {
  /** The page's name in English: the title is `<page> · Unveiling Tracker`. */
  page: string;
  /** The page's own path (`/`, `/brief/2026-10-18`), the Open Graph `url`. */
  path: string;
  /** A finding's "What was found" first sentence, or an edition's Lead first sentence; else the tagline. */
  first?: string | null;
  /** The share preview's path (`ogPath()`): the page's own for a finding or an edition, the newest edition's for any other page; none when no edition exists. */
  image?: string | null;
  /** `article` for a finding and an edition, `website` (the default) for the rest. */
  type?: "website" | "article";
}

/** A page's `Metadata`: title, description and Open Graph, all text. The title is absolute, so the layout's default is not repeated. */
export function pageMetadata(meta: PageMeta): Metadata {
  const title = pageTitle(meta.page, SITE_NAME);
  const description = metaDescription(firstSentence(meta.first), SITE_TAGLINE.en);
  return {
    title: { absolute: title },
    description,
    openGraph: {
      title,
      description,
      url: meta.path,
      siteName: SITE_NAME,
      locale: OG_LOCALE.en,
      type: meta.type ?? "website",
      ...(meta.image ? { images: [{ url: meta.image, width: 1200, height: 630 }] } : {}),
    },
  };
}

/** The share preview path of a brief, `/og/brief/<date>`. */
export function briefImage(brief: Pick<WeekdayBrief, "date">): string {
  return ogPath("brief", brief.date);
}

/**
 * The metadata of a page that has no edition or finding of its own (SPEC §6: "other pages the newest edition's" image): `page` and
 * `path` as `pageMetadata()` takes them, the newest loaded edition's `/og/brief/<date>` image, none with no edition. Reads the content
 * folder when called, never at import, so a test sets `UT_CONTENT_DIR` first.
 */
export function otherPageMetadata(page: string, path: string): Metadata {
  const brief = newestBrief(loadContent());
  return pageMetadata({ page, path, image: brief === null ? null : briefImage(brief) });
}
