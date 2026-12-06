"use client";
// STUB (foundation): lane pages replaces this file. The stale banner (SPEC §7 "Page frame"): nothing renders on the server or on the first
// render; then `isStale(new Date(), lastDate, staleAfter)` of lib/stale.ts runs in the reader's browser at once, every 60 seconds and on
// `visibilitychange`, and a stale edition shows `staleText()` in a full-width inverted `<div role="status">`. One of the two client
// components. Props: components/layout/props.ts. The stub renders nothing.
//
// Pattern: Cyber's components/layout/StaleBanner.tsx at the fork commit 3ced1fb, which the pages lane adapts when it writes this file.
import type { StaleBannerProps } from "./props";

export function StaleBanner({ lastDate }: StaleBannerProps) {
  void lastDate;
  return null;
}
