// The shared geometry of the Pace panels, the Landmark rows and the Hold bar (SPEC §7 "Charts", Appendix A.6): the viewBox and its
// margins, a time axis in days (so one axis serves the weekly state's months and its 4-week blocks, and a marker or a hatch can sit
// on its own date), the nice top of a y scale, the three y ticks and the text of a tick, the runs a missing value breaks a line
// into, a marker's letter and the rounding of a coordinate. Pure: no clock, no time zone (a date is a "YYYY-MM-DD" calendar day), no
// network, no React.
//
// Cyber's components/charts/scale.ts at the fork commit 3ced1fb, adapted: `niceMax()`, `yScale()`, `ticks()`, `runs()`, `letter()`
// and `r2()` are Cyber's; the week scale becomes `timeAxis()` (days, not week slots), the viewBox is a small panel (320 by 150) and
// a tick is a share in percent (`fmtShareTick()`); Cyber's latest point, its count ticks and its share helpers (which read Cyber's
// stored shares) are left out, since this project's charts print only what the metrics file prints.
import { daysBetween } from "@/lib/dates";
import type { IsoDate } from "@/lib/schema/common";

/** The viewBox of one Pace panel and its margins (room on the left for tick text and on the right for the series letters). */
export const W = 320;
export const H = 150;
export const M = { l: 36, r: 24, t: 16, b: 20 } as const;
export const PLOT_W = W - M.l - M.r; // 260
export const PLOT_H = H - M.t - M.b; // 114
/** The right end of the plot, where the series letters start. */
export const PLOT_RIGHT = M.l + PLOT_W;
/** The bottom of the plot, where the axis text starts. */
export const PLOT_BOTTOM = M.t + PLOT_H;

/** Days since 1970-01-01 of a "YYYY-MM-DD" date (UTC calendar days, never the machine's zone). */
export function dayIndex(date: IsoDate): number {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
}

/** The next 1, 2 or 5 times 10^n at or above `v` (1 for 0 or less). Works for fractions: 0.082 gives 0.1, 0.031 gives 0.05. */
export function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** A time axis over the days from `from` (its first day) to `end` (the day after its last), drawn across `width` units from `left`. */
export interface TimeAxis {
  from: IsoDate;
  /** The day after the last day the axis holds. */
  end: IsoDate;
  /** The x of a day index. */
  x(day: number): number;
  /** The x of a date, or null when the date is off the axis (before `from` or on or after `end`). */
  xOf(date: IsoDate): number | null;
}

export function timeAxis(from: IsoDate, end: IsoDate, left: number = M.l, width: number = PLOT_W): TimeAxis {
  const d0 = dayIndex(from);
  const span = Math.max(daysBetween(from, end), 1);
  const x = (day: number) => left + ((day - d0) / span) * width;
  return {
    from,
    end,
    x,
    xOf: (date: IsoDate) => {
      const day = dayIndex(date);
      return day >= d0 && day < d0 + span ? x(day) : null;
    },
  };
}

/** A y scale from 0 to `top` over a plot `height` high that starts at `plotTop`. */
export function yScale(top: number, height: number = PLOT_H, plotTop: number = M.t): (v: number) => number {
  return (v: number) => plotTop + height * (1 - v / top);
}

/** The three y ticks: 0, half the top and the top. */
export function ticks(top: number): number[] {
  return [0, top / 2, top];
}

/** A share tick in percent, as short as it reads: 0.1 gives "10%", 0.025 gives "2.5%", 0.0025 gives "0.25%". An axis label, not a statistic. */
export function fmtShareTick(v: number): string {
  return `${Math.round(v * 10_000) / 100}%`;
}

/** Runs of consecutive indices where `ok(i)` holds: the segments a missing value breaks a line into. */
export function runs(length: number, ok: (i: number) => boolean): number[][] {
  const out: number[][] = [];
  let cur: number[] = [];
  for (let i = 0; i < length; i++) {
    if (ok(i)) cur.push(i);
    else if (cur.length) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

/** "a", "b", ... "z", then "aa", "ab": a marker's letter by its place in date order. */
export function letter(i: number): string {
  const a = "a".charCodeAt(0);
  return i < 26 ? String.fromCharCode(a + i) : letter(Math.floor(i / 26) - 1) + String.fromCharCode(a + (i % 26));
}

/** Rounds a coordinate to two decimals, so the markup stays short and stable. */
export function r2(v: number): number {
  return Math.round(v * 100) / 100;
}
