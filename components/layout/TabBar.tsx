"use client";
// The masthead's two tab rows (SPEC §7 "Page frame" `Masthead`, and §7's opening paragraph: `TabBar` is one of the two client components,
// because `usePathname()` is the only way to learn the page's path in a layout). The sibling row (`variant="trackers"`) lists ME, Europe,
// Cyber and this site; this site's own tab (`current`) is filled and marked `aria-current="true"`, a sibling's is a plain `<a>` to its own
// address. The main row (`variant="main"`) lists the ten tabs of `MAIN_TABS` (This week, Issues, Learn, Ledger, Trends, Glossary, What didn't hold
// up, Archive, Methodology and About); the tab that `activeHref(pathname, items)` names is filled and marked `aria-current="page"`: This week on `/` only,
// Issues on `/issues/*`, Learn on `/learn/*`, Archive on `/archive` and `/brief/*` (a brief or a day file is an archive record), Ledger on its facet
// pages, none on a finding page or on a URL that matches no route (a 404 under a tab's own path, such as an unknown `/brief/<date>`, has
// that path in the browser and marks that tab: tests/site-layout.test.tsx pins the limit). The two rows are separate `<nav>` landmarks
// with the distinct names of their `label` props. Mono 11 px caps, 44 px tall, scrolling sideways on a phone with the scroll bar hidden.
// The main row, with its ten tabs, is far wider than a phone (343 px of room), so once the page has drawn, and again when the marked
// tab changes, an effect scrolls the row until the marked tab is wholly in view, centred; a row that already shows it is left where the
// reader put it. Keyboard focus does the same for the tab it lands on: a tab that is only partly in view (the browser's own focus scroll
// leaves a partly visible target where it is, so Tab and Shift+Tab could stop on a tab with a sliver showing) is brought wholly in, by the
// nearest edge; a mouse press or a tap does not move the row. Both set the row's `scrollLeft` and never call `scrollIntoView`, which would
// also move the page up or down. A tab whose item says `prefetch: false` (the Trends tab: its page data is about ten times another page's)
// is not fetched when it comes into view, nor is the tab of the page the reader is on; every other tab keeps the framework's default, so a
// tap on it is instant. The graph of imports holds react, no node module, no config and no lib/site (tests/site.test.tsx pins the exact set
// it reaches): the labels and links arrive as props from components/layout/frame.ts.
//
// Cyber's components/layout/TabBar.tsx at the fork commit 3ced1fb, adapted: the tab list and its match rule are data the server passes in
// (`TabBarProps`, `activeHref()` of ./props), since the labels are `pageText()` strings and a client component carries no page text; four
// siblings instead of two; 44 px instead of 40 px tall; a path the build cannot read marks no tab (Cyber's marked Today); the effect that
// brings the marked tab into view is new (Cyber's row held four tabs and fitted).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type FocusEvent } from "react";
import { activeHref, type TabBarProps } from "./props";

const BAR = "flex items-stretch overflow-x-auto font-mono text-[11px] uppercase tracking-[0.16em] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
// The focus ring is drawn inside the tab (offset -4px): the nav scrolls sideways, so it clips anything outside a tab. On a filled tab the
// ring takes the page colour, so it still contrasts.
const TAB = "flex min-h-11 items-center whitespace-nowrap border-r border-line px-3 no-underline md:px-4 focus-visible:-outline-offset-4";
const ACTIVE = "bg-fg text-bg focus-visible:outline-bg";
const IDLE = "text-fg hover:underline";

/** A path on this site (not `//host`): the tabs that stay on the site are `Link`s, the siblings' addresses plain anchors. */
const isSitePath = (href: string): boolean => href.startsWith("/") && !href.startsWith("//");

/**
 * Scrolls the row sideways so that its marked tab (`aria-current`) is wholly in view, centred, and does nothing when it already is or when
 * no tab is marked. Positions come from `getBoundingClientRect()`, so the row needs no positioning of its own, and only `scrollLeft` is set.
 */
function revealMarkedTab(nav: HTMLElement): void {
  const tab = nav.querySelector<HTMLElement>("[aria-current]");
  if (!tab) return;
  const box = tab.getBoundingClientRect();
  // The tab's left edge in the row's own (scrolling) coordinates.
  const left = box.left - nav.getBoundingClientRect().left + nav.scrollLeft;
  if (left >= nav.scrollLeft && left + box.width <= nav.scrollLeft + nav.clientWidth) return;
  nav.scrollLeft = Math.max(0, left - (nav.clientWidth - box.width) / 2);
}

/**
 * Brings the tab that keyboard focus has just reached wholly into view when it is partly clipped by an edge of the row (the browser's own
 * focus scroll leaves a partly visible tab where it is). `:focus-visible` is the keyboard (and its likes): a mouse press or a tap focuses a
 * link too, and moving the row under the pointer before the click lands would be a jolt. Only `scrollLeft` is set.
 */
function nudgeFocusedTab(event: FocusEvent<HTMLElement>): void {
  const nav = event.currentTarget;
  const tab = event.target;
  if (!tab.matches(":focus-visible")) return;
  const box = tab.getBoundingClientRect();
  const row = nav.getBoundingClientRect();
  if (box.right > row.right) nav.scrollLeft += Math.ceil(box.right - row.right);
  else if (box.left < row.left) nav.scrollLeft -= Math.ceil(row.left - box.left);
}

export function TabBar({ variant, label, items, pathname }: TabBarProps) {
  const current = usePathname();
  const navRef = useRef<HTMLElement>(null);
  // The main row marks the tab of the page's path. A path that cannot be read marks none: a wrong "Today" is worse than no mark.
  const active = variant === "main" ? activeHref(pathname ?? current ?? "", items) : null;
  useEffect(() => {
    if (navRef.current) revealMarkedTab(navRef.current);
  }, [active]);
  const barClass = variant === "trackers" ? `${BAR} mb-[10px] border-b border-line` : `${BAR} border-b border-line`;
  return (
    <nav ref={navRef} aria-label={label} className={barClass} onFocus={nudgeFocusedTab}>
      {items.map((item) => {
        const here = variant === "main" ? item.href === active : item.current === true;
        const className = `${TAB} ${here ? ACTIVE : IDLE}`;
        const ariaCurrent = here ? (variant === "main" ? "page" : "true") : undefined;
        return isSitePath(item.href) ? (
          <Link key={item.href} href={item.href} prefetch={here ? false : item.prefetch} aria-current={ariaCurrent} className={className}>{item.label}</Link>
        ) : (
          <a key={item.href} href={item.href} aria-current={ariaCurrent} className={className}>{item.label}</a>
        );
      })}
    </nav>
  );
}
