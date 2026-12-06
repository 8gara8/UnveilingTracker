// The server SVG parts the charts share (SPEC §7 "Charts"): the figure with its caption, the svg whose accessible name is the chart's text
// summary, the y grid and the x axis ticks, a line that breaks where a bucket has no papers, the dashed baseline band, the hatch of
// the provisional weeks, the markers as thin rules with a letter and their key, one transparent hover rect per bucket with its
// title, and the key swatches. No library and no client JavaScript. Every colour is a semantic token (`var(--ai)`, `var(--ink)`,
// `var(--muted)`, `var(--border)`, `var(--bg)`), so the same parts draw on paper and, inside `.night`, on the Monday panel, where
// `--ai` draws only lines and fills, never text (Appendix A.2). No rx anywhere (square corners), and nothing here is marked as
// counted (it is not part of a brief's word count).
//
// One accessibility pattern for every chart: the svg is `role="img"` and its `aria-label` is the text summary built from the same
// numbers as the figure (components/charts/labels.ts), and the visible `figcaption` says what is plotted.
//
// Cyber's components/charts/parts.tsx at the fork commit 3ced1fb, adapted: `LinePath` (a line broken at every null), the y grid,
// the hover columns, the halo and the hatch pattern are Cyber's idiom; the week scale gives way to a time axis in days, the marker
// key links each event's own primary source, the band is dashed (the 2015 to 2019 baseline), and the data tables are left out
// (the text summary of each chart carries its numbers).
import type { ReactNode } from "react";
import { dateIn } from "@/components/finding/text";
import { ExternalLink } from "@/components/ui/ExternalLink";
import { t, type Lang } from "@/lib/i18n";
import type { IsoDate } from "@/lib/schema/common";
import type { Marker } from "@/lib/schema/config";
import { say } from "./labels";
import { M, PLOT_BOTTOM, PLOT_H, PLOT_RIGHT, W, dayIndex, fmtShareTick, letter, r2, runs, type TimeAxis } from "./scale";

const AXIS_FONT = 11;
const LABEL_FONT = 12;
const MONO = "var(--font-mono)";
/** A halo in the panel colour behind label text, so that a label stays legible where it crosses a mark. */
const HALO = { stroke: "var(--bg)", strokeWidth: 3, strokeLinejoin: "round" as const, paintOrder: "stroke" };

// ── Figure and svg ───────────────────────────────────────────────────────────────────────────────

export interface ChartFigureProps {
  /** The figure's anchor id (`pace-monthly`, `landmarks`, `hold`). */
  id: string;
  /** The chart's title line, or null when the page puts it in a heading above. */
  title: string | null;
  /** What is plotted: the visible caption lines under the title. */
  caption: ReactNode;
  /** The svgs and the key. */
  children: ReactNode;
}

/** A chart: a `figure` whose `figcaption` holds the title and the caption, then the plot. */
export function ChartFigure({ id, title, caption, children }: ChartFigureProps) {
  return (
    <figure id={id} className="mt-7 @container">
      <figcaption className="mb-3 max-w-[72ch]">
        {title === null ? null : <span className="block font-sans text-[14px] font-semibold text-fg">{title}</span>}
        {caption}
      </figcaption>
      {children}
    </figure>
  );
}

export interface ChartSvgProps {
  /** The chart's text summary, from the same numbers as the figure: the svg's accessible name. */
  label: string;
  width?: number;
  height: number;
  children: ReactNode;
}

/** `<svg role="img" aria-label={summary}>`: the one pattern every chart uses, so that a screen reader gets the numbers as text. */
export function ChartSvg({ label, width = W, height, children }: ChartSvgProps) {
  return <svg viewBox={`0 0 ${width} ${height}`} className="block w-full" role="img" aria-label={label}>{children}</svg>;
}

// ── Axes ─────────────────────────────────────────────────────────────────────────────────────────

/** Gridlines at the y ticks (var(--border), dashed 1 3) with the share ticks to the left in mono. */
export function YGrid({ ticks, y }: { ticks: readonly number[]; y: (v: number) => number }) {
  return (
    <g>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={M.l} x2={PLOT_RIGHT} y1={r2(y(t))} y2={r2(y(t))} stroke="var(--border)" strokeWidth={1} strokeDasharray="1 3" vectorEffect="non-scaling-stroke" />
          <text x={M.l - 4} y={r2(y(t) + 3.5)} textAnchor="end" fontSize={AXIS_FONT} fontFamily={MONO} fill="var(--muted)">{fmtShareTick(t)}</text>
        </g>
      ))}
    </g>
  );
}

/** An x axis tick: a date, and its label when it has one. */
export interface AxisTick {
  date: IsoDate;
  label: string | null;
  /** True for the tick at the axis's start, whose label starts at the tick instead of centring on it. */
  first: boolean;
}

/** Faint vertical gridlines at the ticks and the labels under the plot, mono and muted. */
export function XTicks({ axis, ticks }: { axis: TimeAxis; ticks: readonly AxisTick[] }) {
  return (
    <g>
      {ticks.map((t) => {
        const x = r2(axis.xOf(t.date) ?? axis.x(dayIndex(t.date)));
        return (
          <g key={t.date}>
            {t.first ? null : <line x1={x} x2={x} y1={M.t} y2={PLOT_BOTTOM} stroke="var(--border)" strokeWidth={1} strokeDasharray="1 3" vectorEffect="non-scaling-stroke" />}
            {t.label === null ? null : (
              <text x={x} y={PLOT_BOTTOM + 13} textAnchor={t.first ? "start" : "middle"} fontSize={AXIS_FONT} fontFamily={MONO} fill="var(--muted)">{t.label}</text>
            )}
          </g>
        );
      })}
    </g>
  );
}

// ── Marks ────────────────────────────────────────────────────────────────────────────────────────

/** "M x,y L x,y ...": through the given points. */
function polyline(idx: readonly number[], x: (i: number) => number, yOf: (i: number) => number): string {
  return idx.map((i, k) => `${k === 0 ? "M" : "L"}${r2(x(i))},${r2(yOf(i))}`).join("");
}

/** A line broken at every missing value (a bucket with no papers); a lone point between gaps is a small dot. */
export function LinePath({ values, x, y, stroke, width = 1.5 }: {
  values: readonly (number | null)[]; x: (i: number) => number; y: (v: number) => number; stroke: string; width?: number;
}) {
  const segs = runs(values.length, (i) => values[i] !== null);
  return (
    <g>
      {segs.map((seg) => (seg.length === 1
        ? <circle key={seg[0]} cx={r2(x(seg[0]!))} cy={r2(y(values[seg[0]!]!))} r={1.5} fill={stroke} />
        : <path key={seg[0]} d={polyline(seg, x, (i) => y(values[i]!))} fill="none" stroke={stroke} strokeWidth={width} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />))}
    </g>
  );
}

/** The thinnest a baseline band is drawn, in viewBox units: an 80% interval of a baseline of hundreds of thousands of papers is a hairline. */
const MIN_BAND = 2;

/**
 * The 2015 to 2019 baseline as a dashed band across the whole plot: a faint fill between the interval's bounds and a dashed edge at each.
 * `lo` and `hi` are the baseline share's 80% interval as stored; the drawing is at least `MIN_BAND` units thick so that it stays visible.
 */
export function BaselineBand({ lo, hi, y, stroke }: { lo: number; hi: number; y: (v: number) => number; stroke: string }) {
  const mid = (y(lo) + y(hi)) / 2;
  const half = Math.max(Math.abs(y(lo) - y(hi)) / 2, MIN_BAND / 2);
  const top = r2(mid - half);
  const bottom = r2(mid + half);
  return (
    <g>
      <rect x={M.l} y={top} width={PLOT_RIGHT - M.l} height={r2(bottom - top)} fill={stroke} fillOpacity={0.16} />
      {[top, bottom].map((yy) => (
        <line key={yy} x1={M.l} x2={PLOT_RIGHT} y1={yy} y2={yy} stroke={stroke} strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
      ))}
    </g>
  );
}

/** The hatch of the provisional weeks: a 45 degree pattern in `var(--muted)`, its id prefixed with the panel's. */
export function HatchDefs({ id }: { id: string }) {
  return (
    <defs>
      <pattern id={id} patternUnits="userSpaceOnUse" width={4} height={4} patternTransform="rotate(45)">
        <line x1={0} y1={0} x2={0} y2={4} stroke="var(--muted)" strokeWidth={1.2} />
      </pattern>
    </defs>
  );
}

/** The provisional weeks, hatched, from `x` to the right end of the plot. */
export function ProvisionalHatch({ x, id }: { x: number; id: string }) {
  return <rect x={r2(x)} y={M.t} width={r2(PLOT_RIGHT - x)} height={PLOT_H} fill={`url(#${id})`} />;
}

// ── Markers ──────────────────────────────────────────────────────────────────────────────────────

/** A marker that falls on the axis: its letter, the marker and its x. */
export interface PlacedMarker {
  key: string;
  marker: Marker;
  x: number;
}

/** The markers whose date is on the axis, lettered a, b, c... in date order (`markers.json` runs oldest first). */
export function placeMarkers(markers: readonly Marker[], axis: TimeAxis): PlacedMarker[] {
  const on: { marker: Marker; x: number }[] = [];
  for (const marker of markers) {
    const x = axis.xOf(marker.date);
    if (x !== null) on.push({ marker, x: r2(x) });
  }
  return on.map((m, i) => ({ key: letter(i), marker: m.marker, x: m.x }));
}

/** Each marker as a thin dashed rule (muted) from the top of the plot to its bottom, with its letter above. */
export function Markers({ placed }: { placed: readonly PlacedMarker[] }) {
  if (placed.length === 0) return null;
  return (
    <g>
      {placed.map((m) => (
        <g key={m.key}>
          <line x1={m.x} x2={m.x} y1={M.t - 2} y2={PLOT_BOTTOM} stroke="var(--muted)" strokeWidth={1} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
          <text x={m.x} y={M.t - 5} textAnchor="middle" fontSize={AXIS_FONT} fontFamily={MONO} fill="var(--muted)">{m.key}</text>
        </g>
      ))}
    </g>
  );
}

/** The key under the panels: "a · 30 Nov 2020 · AlphaFold 2 at CASP14", the event's name linking its own primary source. */
export function MarkerKey({ placed, lang }: { placed: readonly PlacedMarker[]; lang: Lang }) {
  if (placed.length === 0) return null;
  return (
    <ul className="mt-3 font-mono text-[11px] leading-6 text-muted">
      {placed.map((m) => (
        <li key={m.key}>
          {m.key} · {dateIn(m.marker.date, lang)} · <ExternalLink href={m.marker.source_url}>{t(m.marker.label, lang)}</ExternalLink>
        </li>
      ))}
    </ul>
  );
}

// ── Hover and labels ─────────────────────────────────────────────────────────────────────────────

/** A transparent rect per bucket over the plot, its `<title>` giving that bucket's figures. Drawn last, so that it is on top. */
export function HoverColumns({ columns }: { columns: readonly { x1: number; x2: number; title: string }[] }) {
  return (
    <g fill="transparent">
      {columns.map((c) => (
        <rect key={c.x1} x={r2(c.x1)} y={M.t} width={r2(Math.max(c.x2 - c.x1, 1))} height={PLOT_H}><title>{c.title}</title></rect>
      ))}
    </g>
  );
}

/** A series' letter at the right end of its line, ink, mono, bold, with a halo. It is never gold text (A.2): the legend names the series. */
export function SeriesLetter({ y, text }: { y: number; text: string }) {
  return (
    <text x={PLOT_RIGHT + 5} y={r2(y + 4)} textAnchor="start" fontSize={LABEL_FONT} fontWeight={600} fontFamily={MONO} fill="var(--ink)" {...HALO}>{text}</text>
  );
}

// ── Key swatches ─────────────────────────────────────────────────────────────────────────────────

/** A small mark of the chart's key, 24 by 10 units: decorative (the words beside it name the series). */
export function KeySwatch({ children }: { children: ReactNode }) {
  return <svg viewBox="0 0 24 10" width={24} height={10} className="inline-block shrink-0" aria-hidden="true" focusable="false">{children}</svg>;
}
