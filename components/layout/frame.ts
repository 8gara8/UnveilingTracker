// The server-side builders of the page frame's props (SPEC §7 "Page frame"): what the layout, the brief page and the footer hand to
// `Masthead`, `Footer`, `TabBar`, `StaleBanner` and `SampleBanner`. Pure over a loaded `Content` and lib/site.ts's settings, so the
// components are tested on literal props and these builders on the sample and the empty folder. Server code: lib/site.ts imports
// node:path.
//
// New for this project; Cyber's Masthead and Footer read lib/site.ts themselves, which leaves nothing for a test to hand them.

import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import { MAIN_TABS, SIBLING_TABS, editionTime, lastUpdated, longDateText, pageText, staleBanner } from "@/lib/page-text";
import {
  SITE_NAME, SITE_TAGLINE, STALE_AFTER, contentDir, repoUrl, siblingLinks,
} from "@/lib/site";
import { newestBrief, newestMetrics } from "@/lib/site-data";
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

/**
 * The main tabs whose link is not prefetched when it comes into view: the Trends page holds the charts, and its page data was 81 KB in the
 * sample build against 5 to 8 KB for each other tab's, so it would be the biggest download of every page's first minute on a phone. A tap on
 * it fetches the page then; the other tabs keep the framework's default, so a tap on them is instant.
 */
const HEAVY_TABS: readonly string[] = ["/trends"];

/** The main row (SPEC §7 "Page frame", R2): This week, Issues, Learn, Ledger, Trends, Glossary, What didn't hold up, Archive, Methodology, About. */
export function mainTabs(lang: Lang): TabBarProps {
  return {
    variant: "main",
    label: pageText("nav.main", lang),
    items: MAIN_TABS.map((tab) => ({
      href: tab.path,
      label: pageText(tab.key, lang),
      ...(HEAVY_TABS.includes(tab.path) ? { prefetch: false as const } : {}),
    })),
  };
}

/**
 * Everything `Masthead` shows (SPEC §7 "Page frame", R2): the date and time of the newest loaded edition, a brief or a day file (none: no date, no time),
 * and the Pace sentence of the newest metrics file's `pace.sentence`, since a day file has none (§4.5). The text is the same as a weekday brief's `pace.sentence`, which stores that
 * sentence; with no metrics file the line is left out.
 */
export function mastheadPropsFor(content: Pick<Content, "briefs" | "metrics">, lang: Lang = "en"): MastheadProps {
  const brief = newestBrief(content);
  const metrics = newestMetrics(content);
  return {
    siteName: SITE_NAME,
    tagline: SITE_TAGLINE[lang],
    edition: brief === null ? null : { dateText: longDateText(brief.date)[lang], timeText: editionTime(brief.published_at, brief.late)[lang] },
    paceSentence: metrics === null ? null : t(metrics.pace.sentence, lang),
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

/**
 * What `StaleBanner` needs: the newest loaded edition's date and the banner's words in `lang` (`staleBanner()` of lib/page-text.ts from the
 * edition's date and `published_at`, built here so the client file carries no page text), or null with no edition (nothing to be stale about).
 */
export function staleBannerPropsFor(content: Pick<Content, "briefs">, lang: Lang = "en"): StaleBannerProps | null {
  const brief = newestBrief(content);
  return brief === null ? null : { lastDate: brief.date, text: staleBanner(brief.date, brief.published_at)[lang], staleAfter: STALE_AFTER };
}

/** What `SampleBanner` shows: the folder as given and the banner's words. */
export function sampleBannerProps(lang: Lang = "en"): SampleBannerProps {
  return { dir: contentDir(), text: pageText("banner.sample", lang) };
}
