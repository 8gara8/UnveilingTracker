// The server-side builders of the page frame's props (SPEC §7 "Page frame"): what the layout, the brief page and the footer hand to
// `Masthead`, `Footer`, `TabBar`, `StaleBanner` and `SampleBanner`. Pure over a loaded `Content` and lib/site.ts's settings, so the
// pages lane tests each component on literal props and the foundation tests these on the sample and the empty folder. Server code:
// lib/site.ts imports node:path. Owner: P4 foundation; the lanes read this file and none edits it.
//
// New for this project; Cyber's Masthead and Footer read lib/site.ts themselves, which leaves nothing for a test to hand them.

import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import { MAIN_TABS, SIBLING_TABS, editionTime, lastUpdated, longDateText, pageText } from "@/lib/page-text";
import {
  SITE_NAME, SITE_TAGLINE, STALE_AFTER, contentDir, repoUrl, siblingLinks,
} from "@/lib/site";
import { newestBrief } from "@/lib/site-data";
import { t } from "@/lib/i18n";
import type { FooterProps, MastheadProps, SampleBannerProps, StaleBannerProps, TabBarProps } from "./props";

/** The sibling row: ME, Europe, Cyber and this site, this site's own tab current. */
export function trackersTabs(lang: Lang): TabBarProps {
  const links = siblingLinks();
  return {
    variant: "trackers",
    label: pageText("nav.trackers", lang),
    items: SIBLING_TABS.map((tab) => {
      const link = links.find((l) => l.id === tab.id)!;
      return { href: link.href, label: pageText(tab.key, lang), current: link.current };
    }),
  };
}

/** The main row: Today, Ledger, Trends, Glossary, What didn't hold up, Archive, Methodology, About. */
export function mainTabs(lang: Lang): TabBarProps {
  return {
    variant: "main",
    label: pageText("nav.main", lang),
    items: MAIN_TABS.map((tab) => ({ href: tab.path, label: pageText(tab.key, lang) })),
  };
}

/** Everything `Masthead` shows, from the newest loaded edition (none: no date, no time, no Pace line). */
export function mastheadPropsFor(content: Pick<Content, "briefs">, lang: Lang = "en"): MastheadProps {
  const brief = newestBrief(content);
  return {
    siteName: SITE_NAME,
    tagline: SITE_TAGLINE[lang],
    edition: brief === null ? null : { dateText: longDateText(brief.date)[lang], timeText: editionTime(brief.published_at, brief.late)[lang] },
    paceSentence: brief === null ? null : t(brief.pace.sentence, lang),
    trackers: trackersTabs(lang),
    main: mainTabs(lang),
  };
}

/** Everything `Footer` shows. */
export function footerPropsFor(content: Pick<Content, "briefs">, lang: Lang = "en"): FooterProps {
  const brief = newestBrief(content);
  return {
    writtenText: pageText("footer.written", lang),
    creditsLabel: pageText("footer.credits", lang),
    repoLabel: pageText("footer.repo", lang),
    repoHref: repoUrl(),
    rssLabel: pageText("footer.rss", lang),
    updatedText: brief === null ? null : lastUpdated(brief.date, brief.published_at)[lang],
  };
}

/** What `StaleBanner` needs: the newest loaded edition's date and `published_at`, or null with no edition (nothing to be stale about). */
export function staleBannerPropsFor(content: Pick<Content, "briefs">): StaleBannerProps | null {
  const brief = newestBrief(content);
  return brief === null ? null : { lastDate: brief.date, lastPublishedAt: brief.published_at, staleAfter: STALE_AFTER };
}

/** What `SampleBanner` shows: the folder as given and the banner's words. */
export function sampleBannerProps(lang: Lang = "en"): SampleBannerProps {
  return { dir: contentDir(), text: pageText("banner.sample", lang) };
}
