// A and B of the Pace (SPEC §7 "Charts", §5): seven small panels, one for each field, on one time axis from 2015 to the cutoff. In each, A
// is the line of papers in the leading journals (the accent, `--ai`) and B the line of all papers in the field (ink), labelled
// "All papers: adoption, not discovery"; the 2015 to 2019 baseline of each is a dashed band across the plot, the provisional weeks
// are hatched from the metrics file's `provisional_from`, and the `markers.json` events are thin rules with a letter and a key
// under the panels. Monthly by default; the "blocks" view is the newest 52 weeks in 13 blocks of 4 weeks (never single weeks, never
// days, SPEC §0.4 row 346). A month or block with no papers has no point, so the line breaks there, and its hover title reads "no
// papers" (SPEC §5.3). The figures at the top of each panel are the window's shares as the Pace sentence and `quotable` print them
// (`fmtPct1` of the cell's counts); each panel's svg is `role="img"` with a text summary built from the same cells. Each panel has
// its own scale (the caption says so), the y axis topping at the next 1, 2 or 5 times a power of ten above its highest point.
// With the Pace missing, or the weekly state not loaded, the figure is the empty state of `/trends`. A `stale` Pace (OpenAlex failed, the
// last good weekly state is drawn up to its own cutoff, SPEC §4.7, §5.3) is drawn with its note, once per figure; the Trends page, which
// shows two figures, prints it once above both (`PaceStaleNote`, `staleNote={false}`). A month's or block's figure is a hover title on
// the plot, which a touch, keyboard or screen-reader user cannot reach, so a panel's summary names the months or blocks with no papers
// and, with `figures`, a closed `details` holds a table of every bucket's figures (the Trends page turns it on; the Monday panel is a
// glance and leaves it off). Server only; no client script.
//
// Cyber's components/charts/FloodChart.tsx and WindowChart.tsx at the fork commit 3ced1fb, adapted: the idea (hand-written svg, a
// line that breaks at a null, a band, hatching, markers, hover titles) is Cyber's; the seven panels, the two series, the baseline
// bands, the day axis, the 4-week blocks and the text summaries are new for this project.
import { Empty } from "@/components/layout/chrome";
import type { Lang } from "@/lib/i18n";
import { fmtPct1 } from "@/lib/metrics/stats";
import { pageText } from "@/lib/page-text";
import type { PaceCell } from "@/lib/schema/metrics";
import { FIELDS, FIELD_INFO, type FieldId } from "@/lib/vocab";
import { bucketHover, bucketLabel, figureParts, paceDataLine, paceSummary, say } from "./labels";
import {
  BaselineBand, ChartFigure, ChartSvg, HatchDefs, HoverColumns, KeySwatch, LinePath, MarkerKey, Markers, ProvisionalHatch, SeriesLetter, XTicks, YGrid,
  placeMarkers,
} from "./parts";
import type { ChartData } from "./props";
import { M, PLOT_BOTTOM, dayIndex, niceMax, ticks, timeAxis, yScale } from "./scale";
import { axisTicks } from "./ticks";
import { midOffset, paceSeries, shareOf, type Bucket, type PaceSeries, type PaceView } from "./series";

export interface PaceSmallMultiplesProps {
  data: ChartData;
  lang: Lang;
  /** `monthly` (the default) or `blocks`, the newest 52 weeks in 13 blocks of 4 weeks. */
  view?: PaceView;
  /** The figure's title line; the default names the Pace and the view. Pass `null` where the page's own heading says it. */
  title?: string | null;
  /** True (the default) to print the note of a `stale` Pace under the title; a page that shows two figures prints it once itself (`PaceStaleNote`). */
  staleNote?: boolean;
  /** True to add, under each panel, a closed `details` with a table of every month's or block's figures (default false). */
  figures?: boolean;
}

/** The two series' strokes: A the accent (a line and fill only, never text, A.5), B ink. */
const A_STROKE = "var(--ai)";
const B_STROKE = "var(--ink)";

/** The shortest gap, in viewBox units, between the two series letters at the right of a panel. */
const LETTER_GAP = 12;

/** The figure of one series at the top of a panel: "8.2%" (the window's share) or "no papers". */
function windowFigure(cell: PaceCell | undefined, lang: Lang): string {
  const w = cell?.window;
  return w === undefined || w.n === 0 ? pageText("charts.noPapers", lang) : fmtPct1(w.k, w.n);
}

/** The y of each series' letter: at its last point, pushed apart when the two would touch, and kept inside the plot. */
function letterYs(ya: number | null, yb: number | null): { a: number | null; b: number | null } {
  if (ya === null || yb === null) return { a: ya, b: yb };
  if (Math.abs(ya - yb) >= LETTER_GAP) return { a: ya, b: yb };
  const mid = (ya + yb) / 2;
  const top = Math.min(Math.max(mid - LETTER_GAP / 2, M.t + 4), PLOT_BOTTOM - LETTER_GAP - 4);
  return ya <= yb ? { a: top, b: top + LETTER_GAP } : { a: top + LETTER_GAP, b: top };
}

interface PanelProps {
  field: FieldId;
  data: ChartData;
  series: PaceSeries;
  lang: Lang;
  /** The prefix of the panel's ids: `pace-monthly-biology` gives the hatch `pace-monthly-biology-hatch`. */
  id: string;
  figures: boolean;
}

/** The note of a `stale` Pace, a `role="note"`: "Today's Pace figures are not available. These are the latest ones we have." */
export function PaceStaleNote({ lang }: { lang: Lang }) {
  return <p role="note" className="mb-4 max-w-[72ch] text-[13px] text-fg">{pageText("charts.paceStale", lang)}</p>;
}

/**
 * The figures table's styling, set once on the table so that its 140 rows stay light: rules between the rows, a little padding, a
 * muted second line (the counts, "provisional") under a figure or a month.
 */
const TABLE_CLASS = "tabular mb-2 w-full text-left text-[11px] leading-[1.5] text-fg "
  + "[&_tbody_tr]:border-b [&_tbody_tr]:border-line [&_thead_tr]:border-b [&_thead_tr]:border-line "
  + "[&_th]:py-1 [&_th]:pr-2 [&_th]:text-left [&_th]:align-top [&_th]:font-normal [&_td]:py-1 [&_td]:pr-2 [&_td]:align-top "
  + "[&_span]:block [&_span]:text-muted";

/**
 * Every month's or block's figures of one panel as a table in a closed `details`, newest first: the same numbers as the hover titles
 * (`figureParts()`), so that they can be read without a pointer. A bucket with no papers reads "no papers".
 */
function FigureTable({ field, series, lang }: { field: FieldId; series: PaceSeries; lang: Lang }) {
  const rows = [...series.buckets].reverse();
  const provisional = pageText("charts.provisional", lang);
  const cell = (counts: Bucket["leading"][FieldId]) => {
    const parts = figureParts(counts);
    return (
      <td>
        {say(parts.share, lang)}
        {parts.counts === null ? null : <span>{say(parts.counts, lang)}</span>}
      </td>
    );
  };
  return (
    <details className="mt-2">
      <summary className="tap flex cursor-pointer items-center font-mono text-[11px] text-soft">
        {pageText(series.view === "monthly" ? "charts.figuresMonthly" : "charts.figuresBlocks", lang)}
      </summary>
      <table className={TABLE_CLASS}>
        <caption className="sr-only">{FIELD_INFO[field][lang]}</caption>
        <thead>
          <tr className="text-muted">
            <th scope="col">{pageText("charts.period", lang)}</th>
            <th scope="col">A · {pageText("charts.leadingJournals", lang)}</th>
            <th scope="col">B · {pageText("charts.allPapers", lang)}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((bucket) => (
            <tr key={bucket.from}>
              <th scope="row">
                {say(bucketLabel(bucket, series.view), lang)}
                {bucket.provisional ? <span>{provisional}</span> : null}
              </th>
              {cell(bucket.leading[field])}
              {cell(bucket.all[field])}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** One field's panel: its name and the window's two figures, then the svg (and, with `figures`, the table of its figures). */
function Panel({ field, data, series, lang, id, figures }: PanelProps) {
  const { pace } = data.metrics;
  const cellA = pace.leading.by_field[field];
  const cellB = pace.all.by_field[field];
  const axis = timeAxis(series.from, series.end);
  const placed = placeMarkers(data.markers, axis);
  const bucketX = (b: Bucket) => axis.x(dayIndex(b.from) + midOffset(b));
  const a = series.buckets.map((b) => shareOf(b.leading[field]));
  const b = series.buckets.map((bk) => shareOf(bk.all[field]));
  const bandA = cellA !== undefined && cellA.baseline.n > 0 ? cellA.baseline.ci80 : null;
  const bandB = cellB !== undefined && cellB.baseline.n > 0 ? cellB.baseline.ci80 : null;
  const top = niceMax(Math.max(0, ...a.filter((v): v is number => v !== null), ...b.filter((v): v is number => v !== null), bandA?.[1] ?? 0, bandB?.[1] ?? 0));
  const y = yScale(top);
  const idx = (i: number) => bucketX(series.buckets[i]!);
  const lastOf = (values: readonly (number | null)[]) => values.findLastIndex((v) => v !== null);
  const la = lastOf(a);
  const lb = lastOf(b);
  const letters = letterYs(la < 0 ? null : y(a[la]!), lb < 0 ? null : y(b[lb]!));
  const label = say(paceSummary({
    field,
    leading: cellA,
    all: cellB,
    windowTo: pace.window.to,
    windowWeeks: data.settings.windowWeeks,
    provisionalWeeks: data.settings.provisionalWeeks,
  }, series), lang);
  const columns = series.buckets.map((bk) => ({
    x1: axis.x(dayIndex(bk.from)),
    x2: axis.x(dayIndex(bk.to) + 1),
    title: say(bucketHover(bk, field, series.view), lang),
  }));
  const hatch = `${id}-hatch`;
  return (
    <div>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-sans text-[13px] font-semibold text-fg">{FIELD_INFO[field][lang]}</span>
        <span className="tabular text-[12px] font-semibold text-fg">A {windowFigure(cellA, lang)} · B {windowFigure(cellB, lang)}</span>
      </p>
      <ChartSvg label={label} height={150}>
        <HatchDefs id={hatch} />
        <YGrid ticks={ticks(top)} y={y} />
        <XTicks axis={axis} ticks={axisTicks(series, lang)} />
        {series.provisionalFrom === null ? null : <ProvisionalHatch x={axis.x(dayIndex(series.provisionalFrom))} id={hatch} />}
        <Markers placed={placed} />
        {bandB === null ? null : <BaselineBand lo={bandB[0]} hi={bandB[1]} y={y} stroke={B_STROKE} />}
        {bandA === null ? null : <BaselineBand lo={bandA[0]} hi={bandA[1]} y={y} stroke={A_STROKE} />}
        <LinePath values={b} x={idx} y={y} stroke={B_STROKE} width={1.25} />
        <LinePath values={a} x={idx} y={y} stroke={A_STROKE} width={2} />
        {letters.a === null ? null : <SeriesLetter y={letters.a} text="A" />}
        {letters.b === null ? null : <SeriesLetter y={letters.b} text="B" />}
        <HoverColumns columns={columns} />
      </ChartSvg>
      {figures ? <FigureTable field={field} series={series} lang={lang} /> : null}
    </div>
  );
}

/** The key above the panels: A's line, B's line, the dashed baseline band and the hatch, each with its words. */
function Key({ lang, id }: { lang: Lang; id: string }) {
  const hatch = `${id}-key-hatch`;
  return (
    <ul className="mb-4 flex flex-wrap gap-x-5 gap-y-1.5 font-mono text-[11px] text-soft">
      <li className="flex items-center gap-1.5">
        <KeySwatch><line x1={0} y1={5} x2={24} y2={5} stroke={A_STROKE} strokeWidth={2} /></KeySwatch>
        A · {pageText("charts.a", lang)}
      </li>
      <li className="flex items-center gap-1.5">
        <KeySwatch><line x1={0} y1={5} x2={24} y2={5} stroke={B_STROKE} strokeWidth={1.25} /></KeySwatch>
        B · {pageText("charts.b", lang)}
      </li>
      <li className="flex items-center gap-1.5">
        <KeySwatch>
          <rect x={0} y={2} width={24} height={6} fill="var(--muted)" fillOpacity={0.16} />
          <line x1={0} y1={2} x2={24} y2={2} stroke="var(--muted)" strokeWidth={1} strokeDasharray="4 3" />
          <line x1={0} y1={8} x2={24} y2={8} stroke="var(--muted)" strokeWidth={1} strokeDasharray="4 3" />
        </KeySwatch>
        {pageText("charts.baseline", lang)}
      </li>
      <li className="flex items-center gap-1.5">
        <KeySwatch>
          <defs>
            <pattern id={hatch} patternUnits="userSpaceOnUse" width={4} height={4} patternTransform="rotate(45)">
              <line x1={0} y1={0} x2={0} y2={4} stroke="var(--muted)" strokeWidth={1.2} />
            </pattern>
          </defs>
          <rect x={0} y={0} width={24} height={10} fill={`url(#${hatch})`} />
        </KeySwatch>
        {pageText("charts.provisional", lang)}
      </li>
    </ul>
  );
}

/**
 * The seven Pace panels of a view (A and B), or the empty state when the Pace cannot be drawn: the metrics file's Pace is `missing`,
 * the weekly state is not loaded, or it holds no week up to the cutoff.
 */
export function PaceSmallMultiples({ data, lang, view = "monthly", title, staleNote = true, figures = false }: PaceSmallMultiplesProps) {
  const series = paceSeries(data, view);
  if (series === null) return <Empty>{pageText("empty.trends", lang)}</Empty>;
  const defaultTitle = `${pageText("charts.paceTitle", lang)} · ${pageText(view === "monthly" ? "charts.monthly" : "charts.blocks", lang)}`;
  const id = `pace-${view}`;
  const axis = timeAxis(series.from, series.end);
  const placed = placeMarkers(data.markers, axis);
  const stale = data.metrics.status === "stale";
  const line = say(paceDataLine(data.metrics.pace.window.to, data.settings.windowWeeks, data.metrics.data_cutoff), lang);
  return (
    <ChartFigure
      id={id}
      title={title === undefined ? defaultTitle : title}
      caption={(
        <>
          {stale && staleNote ? <span role="note" className="mt-1 block text-[13px] text-fg">{pageText("charts.paceStale", lang)}</span> : null}
          <span className="mt-1 block text-[13px] text-soft">{pageText(view === "monthly" ? "charts.paceCaption" : "charts.blocksCaption", lang)}</span>
        </>
      )}
    >
      <Key lang={lang} id={id} />
      <div className="grid grid-cols-1 gap-x-5 gap-y-6 @[34rem]:grid-cols-2 @[56rem]:grid-cols-3">
        {FIELDS.map((field) => <Panel key={field} field={field} data={data} series={series} lang={lang} id={`${id}-${field}`} figures={figures} />)}
      </div>
      <MarkerKey placed={placed} lang={lang} />
      <p className="mt-3 max-w-[72ch] font-mono text-[11px] leading-[1.6] text-muted">{line} {pageText("charts.provisionalNote", lang)}</p>
    </ChartFigure>
  );
}
