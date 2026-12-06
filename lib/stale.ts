// The stale-banner rule (SPEC §7 "Page frame", "StaleBanner"; Site tests "Stale"). Pure: the clock is a parameter and Taipei's
// date and time come from Intl with an explicit time zone, never the device's, so the banner reads the same on a phone in New York
// as on Kobol. components/layout/StaleBanner.tsx (a client component) calls `isStale()` in the reader's browser, since a static page
// cannot know today's date; tests/stale.test.ts covers every case. A client component imports this file, so it holds no node-only
// import, reads no config and carries no page text: the stale hour is an argument (`STALE_AFTER` of lib/site.ts), and the banner's
// words are built on the server (`staleBannerPropsFor()` of components/layout/frame.ts, from `staleBanner()` of lib/page-text.ts) and
// arrive as a prop, so the page text's two languages never reach the browser. The only import is ./dates.
//
// Cyber's lib/stale.ts at the fork commit 3ced1fb, adapted: `taipeiClock()` and `isStale()` are Cyber's; Cyber's banner text is not
// here (this site's words are `staleBanner()` of lib/page-text.ts, built by the server).

import { addDays } from "./dates";

const TAIPEI_CLOCK = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Taipei",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** Taipei's calendar date ("2026-11-08") and clock time ("07:59") at `now`. */
export function taipeiClock(now: Date): { date: string; time: string } {
  const part: Record<string, string> = {};
  for (const p of TAIPEI_CLOCK.formatToParts(now)) part[p.type] = p.value;
  return { date: `${part.year}-${part.month}-${part.day}`, time: `${part.hour}:${part.minute}` };
}

/**
 * True when the newest edition is from before today in Taipei and either it is `staleAfter` ("08:00") or later today, or the newest
 * edition is older than yesterday. A `lastDate` of today or later is never stale.
 */
export function isStale(now: Date, lastDate: string, staleAfter: string): boolean {
  const { date, time } = taipeiClock(now);
  return lastDate < date && (time >= staleAfter || lastDate < addDays(date, -1));
}
