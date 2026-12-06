// The root layout of the English site, the only one in P4 (SPEC §6 "Two languages", §7 "Page frame"): the document is `PageFrame`
// (`<html lang="en">`, the three fonts, `data-accent`, the skip link, the sample banner, the masthead, the main landmark and the footer);
// this file adds the metadata every page inherits (the base address, the title and description, the RSS link, noindex in sample mode),
// the one `<meta name="ut-edition" content="DATE EDITION PUBLISHED_AT">` the deploy check reads (no tag when no brief is loaded) and the
// viewport's theme colour. P6 adds `app/(zh)/zh/layout.tsx` beside this one (a second root layout, with no `app/layout.tsx`). The stale
// banner is not here: `BriefView` shows it on `/` and the newest edition (SPEC §6). An unmatched URL does not reach this layout:
// `app/global-not-found.tsx` draws that 404.
//
// Cyber's app/layout.tsx at the fork commit 3ced1fb, adapted: the metadata and the viewport are Cyber's; the group, the edition meta and
// the move of the document into `PageFrame` are this project's.
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { PageFrame } from "@/components/layout/PageFrame";
import { loadContent } from "@/lib/content";
import { FEED_PATH, SITE_NAME, SITE_TAGLINE, THEME_COLOR, isSampleData, siteUrl } from "@/lib/site";
import { newestBrief } from "@/lib/site-data";
import { EDITION_META_NAME, editionMarker } from "@/lib/site-meta";
import "../globals.css";

export function generateMetadata(): Metadata {
  const brief = newestBrief(loadContent());
  return {
    metadataBase: new URL(siteUrl()),
    // A page sets its own absolute title (`pageMetadata()`); this one is the fallback for a route that sets none.
    title: `${SITE_NAME}: ${SITE_TAGLINE.en}`,
    description: SITE_TAGLINE.en,
    alternates: { types: { "application/rss+xml": [{ url: FEED_PATH, title: SITE_NAME }] } },
    // Sample mode (§6): the banner and noindex always together.
    robots: isSampleData() ? { index: false, follow: false } : undefined,
    // The deploy check's marker (§6, §8.2 stage 10): on every page, the newest loaded brief's date, edition and published_at.
    ...(brief === null ? {} : { other: { [EDITION_META_NAME]: editionMarker(brief) } }),
  };
}

export const viewport: Viewport = {
  themeColor: THEME_COLOR,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <PageFrame>{children}</PageFrame>;
}
