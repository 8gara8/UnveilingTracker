// The contract of the page frame (SPEC §7 "Page frame"): the typed plain-data props of `Masthead`, `Footer`, `TabBar`,
// `StaleBanner` and `SampleBanner`, and `activeHref()`, the main tab row's rule for marking the current page. The two client
// components (`TabBar`, `StaleBanner`) import this file, so it holds only types and one pure function: no node import and no
// config (lib/site.ts is server code). The server-side builders of these props are in components/layout/frame.ts, and the components
// are written against these props.
//
// Cyber's components/layout/TabBar.tsx at the fork commit 3ced1fb, adapted: its tab list and `activeMainTab()` become data the
// server passes in, since the labels are `pageText()` strings and a client component should not carry the page text.

/** One tab of a tab row: where it links and its label, in the page's language. */
export interface TabItem {
  /** A site path for a tab of this site, an https address for a sibling. */
  href: string;
  label: string;
  /** True for the current sibling tab (this site's own, `aria-current="true"`); not read in the main row, where `activeHref()` decides. */
  current?: boolean;
  /**
   * `false` for a tab whose page is heavy: its link is not prefetched when it comes into view, so a tap fetches the page then. Absent: the
   * framework's default (the page is fetched in the background, so a tap is instant). `TabBar` also never prefetches the page it is on.
   */
  prefetch?: false;
}

/**
 * `TabBar` (a client component, the only one besides `StaleBanner`): the masthead's two rows. `trackers` is the sibling row
 * (ME, Europe, Cyber, Unveiling; the current one marked `aria-current="true"` and filled; a sibling's tab is a plain `<a>`, this
 * site's a `Link`); `main` is the page row (This week, Issues, Learn, Ledger, Trends, Glossary, What didn't hold up, Archive, Methodology, About), the
 * current tab marked `aria-current="page"` by `activeHref(pathname, items)` with `usePathname()` as the pathname. Mono 11 px caps,
 * at least 44 px tall (SPEC §7 Accessibility), scrolling sideways with a hidden scrollbar.
 */
export interface TabBarProps {
  variant: "trackers" | "main";
  /** The nav's accessible name: `pageText("nav.trackers")` or `pageText("nav.main")`. */
  label: string;
  items: readonly TabItem[];
  /** The path to mark in the main row, for tests; default `usePathname()`. */
  pathname?: string;
}

/**
 * The href of the main tab that marks `pathname` (SPEC §12.5 "Page frame", R2): This week on `/` only; Issues on `/issues` and the pages under it; Learn
 * likewise; Archive on `/archive` and `/brief/*`, since a brief or day file is an archive record; every other tab on its own route and the pages under it
 * (Ledger on `/ledger/field/biology`); and none on a finding page, the 404 or any other path. A trailing slash is ignored. `items` are the main row's tabs,
 * whose hrefs are English paths (`MAIN_TABS` of lib/page-text.ts).
 */
export function activeHref(pathname: string, items: readonly { href: string }[]): string | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === "/") return items.find((i) => i.href === "/")?.href ?? null;
  const target = path.startsWith("/brief/") ? "/archive" : path;
  return items.find((i) => i.href !== "/" && (target === i.href || target.startsWith(`${i.href}/`)))?.href ?? null;
}

/**
 * `Masthead` (SPEC §7): the sibling `TabBar`, the wordmark (Newsreader 600, first word italic) linking `/`, the tagline, the Taipei
 * date and edition time of the newest edition, the Pace sentence, and the main `TabBar`. No language switch before P6, no day count.
 */
export interface MastheadProps {
  siteName: string;
  tagline: string;
  /** The newest loaded edition's, brief's or day file's, date (`longDateText()`) and time (`editionTime()`), or null with no edition. */
  edition: { dateText: string; timeText: string } | null;
  /** The newest metrics file's stored Pace sentence in the page's language, or null with no metrics file (SPEC §12.5 "Page frame"). */
  paceSentence: string | null;
  trackers: TabBarProps;
  main: TabBarProps;
}

/**
 * `Footer` (SPEC §7): `footer.written`, the data credits link (`/about#credits`), the repository link, the RSS link and the
 * last-updated time (`lastUpdated()`, none with no edition).
 */
export interface FooterProps {
  writtenText: string;
  creditsLabel: string;
  repoLabel: string;
  repoHref: string;
  rssLabel: string;
  /** `lastUpdated()` of the newest edition, or null with no edition. */
  updatedText: string | null;
}

/**
 * `StaleBanner` (a client component): nothing renders on the server or on the first render; then `isStale(new Date(), lastDate,
 * staleAfter)` of lib/stale.ts (Taipei's clock, never the device's) runs at once, every 60 seconds and on `visibilitychange`.
 * Stale: a full-width `<div role="status">`, inverted, with `text`. `FrontPage` shows it on `/` and `BriefView` on the newest `/brief/[date]`
 * (SPEC §12.5 "Page frame").
 */
export interface StaleBannerProps {
  /** The newest valid brief's date. */
  lastDate: string;
  /**
   * The banner's words in the page's language, built on the server by `staleBannerPropsFor()` from `staleBanner(date, published_at)`
   * of lib/page-text.ts ("Not updated today. Last edition: 7 Nov 2026, 05:12 Taipei"), so the browser gets no page text.
   */
  text: string;
  /** `STALE_AFTER` of lib/site.ts: run.json `schedule.stale_after` ("08:00"). */
  staleAfter: string;
}

/**
 * `SampleBanner`: a `role="note"` banner reading `banner.sample` then the content folder in mono ("Preview data, not the published
 * brief · fixtures/site-content"). The layout shows it, and robots noindex, only in sample mode (`isSampleData()`, SPEC §6).
 */
export interface SampleBannerProps {
  /** `contentDir()`, as given. */
  dir: string;
  /** `pageText("banner.sample", "en")`. */
  text: string;
}
