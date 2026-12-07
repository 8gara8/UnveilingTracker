"use client";
// The stale banner (SPEC §7 "Page frame" `StaleBanner`, and §7's opening paragraph: one of the two client components, since a static page
// cannot know today's date). The props are baked in at build; the check runs only in the reader's browser. On the server and on the first
// render nothing is drawn (so hydration matches); then an effect reads the reader's clock, `isStale(new Date(), lastDate, staleAfter)` of
// lib/stale.ts (Taipei's clock whatever the device's zone), at once, every 60 seconds and whenever the page becomes visible again or hidden
// (`visibilitychange`), so a tab left open overnight turns stale by itself. Stale: a full-width inverted `<div role="status">` holding the
// `text` prop (`staleBanner()` of lib/page-text.ts, built on the server by `staleBannerPropsFor()` of ./frame.ts: "Not updated today.
// Last edition: 7 Nov 2026, 05:12 Taipei"). The rule reads `schedule.stale_after` (`staleAfter` of the props, `STALE_AFTER` of
// lib/site.ts). `BriefView` shows the banner on `/` and on the newest `/brief/[date]` only (SPEC §6). The imports are react, lib/stale
// (lib/dates behind it) and the props types: no node module, no config and no page text reach the browser (tests/site.test.tsx pins the
// exact set of modules the two client components reach).
//
// Cyber's components/layout/StaleBanner.tsx at the fork commit 3ced1fb, adapted: the logic is Cyber's; the props type is
// ./props.ts (shared with the server-side builders), and the text is a prop, `staleBanner()` of lib/page-text.ts built by the server
// instead of Cyber's vocabulary.
import { useEffect, useState } from "react";
import { isStale } from "@/lib/stale";
import type { StaleBannerProps } from "./props";

/** How often an open page checks again (SPEC §7: every 60 seconds). */
const RECHECK_MS = 60_000;

export function StaleBanner({ lastDate, text, staleAfter }: StaleBannerProps) {
  const [stale, setStale] = useState(false);

  useEffect(() => {
    const check = () => setStale(isStale(new Date(), lastDate, staleAfter));
    check();
    const timer = window.setInterval(check, RECHECK_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [lastDate, staleAfter]);

  if (!stale) return null;
  return (
    <div role="status" className="mb-4 w-full bg-fg px-3 py-2 font-mono text-[12px] uppercase tracking-[0.12em] text-bg">
      {text}
    </div>
  );
}
