// D of the Pace, the Hold rate (SPEC §5.6, §7 "Charts"): one stacked bar of the AI claims that were first briefed at least
// `hold_after_days` ago as only claimed or a preprint, in three parts, held up, fell and still open, each with its count printed in the
// key under the bar. While the cases are fewer than `min_cases` (D's `too_few`) the chart says "too few to judge yet" beside its
// counts and judges nothing (SPEC §0.4 row 109); the counts are drawn all the same, so a reader sees how few there are. With no case
// the bar is an empty outline. The parts differ by fill and by outline as well as by colour (held solid green, fell solid brick,
// still open an outlined strip), and the key names each. The bar's lengths are the counts' shares of the cases; the page prints no
// percentage, since the metrics file has none (SPEC §5.6). The svg is `role="img"` and its text summary is `holdSummary()`'s sentence,
// with "Too few to judge yet." added while `too_few`. Every colour is a semantic token (`--rung-4`, `--fell` and the panel's own).
//
// Cyber's components/charts/WindowChart.tsx at the fork commit 3ced1fb, adapted: only the idea of a small chart with a key and one
// caption is Cyber's; the stacked bar of three counts, the too-few state and the text summary are new for this project.
import type { Lang } from "@/lib/i18n";
import { fmtInt } from "@/lib/metrics/stats";
import { pageText } from "@/lib/page-text";
import { holdAlt, say } from "./labels";
import { ChartFigure, ChartSvg, KeySwatch } from "./parts";
import type { ChartData } from "./props";
import { M, PLOT_W, r2 } from "./scale";

export interface HoldBarProps {
  data: ChartData;
  lang: Lang;
  /** The figure's title line (the default is the chart's name); pass `null` where the page's own heading says it. */
  title?: string | null;
}

/** The bar's height, and the viewBox's. */
const BAR = 20;
const TOP = 6;
const HEIGHT = TOP * 2 + BAR;

/** One part of the bar: its label key, its count and how it is drawn. */
interface Part {
  key: "charts.held" | "charts.fell" | "charts.open";
  count: number;
  fill: string;
  /** The part's swatch in the key, the same fill and outline as the part. */
  stroke: string;
}

/** D: held up, fell and still open, as one bar. */
export function HoldBar({ data, lang, title }: HoldBarProps) {
  const { hold } = data.metrics;
  const parts: Part[] = [
    { key: "charts.held", count: hold.held, fill: "var(--rung-4)", stroke: "var(--ink)" },
    { key: "charts.fell", count: hold.fell, fill: "var(--fell)", stroke: "var(--ink)" },
    { key: "charts.open", count: hold.open, fill: "var(--bg)", stroke: "var(--ink)" },
  ];
  const label = say(holdAlt(hold, data.settings.holdAfterDays), lang);
  let x = M.l;
  const drawn = parts.map((p) => {
    const w = hold.cases === 0 ? 0 : (p.count / hold.cases) * PLOT_W;
    const at = x;
    x += w;
    return { ...p, x: at, w };
  });
  return (
    <ChartFigure
      id="hold"
      title={title === undefined ? pageText("charts.d", lang) : title}
      caption={(
        <>
          <span className="mt-1 block text-[13px] text-soft">{pageText("charts.holdCaption", lang)}</span>
          {hold.too_few
            ? <span role="note" className="mt-1 block font-mono text-[12px] uppercase tracking-[0.08em] text-fg">{pageText("charts.tooFew", lang)}</span>
            : null}
        </>
      )}
    >
      <div className="max-w-[28rem]">
        <ChartSvg label={label} height={HEIGHT}>
          {hold.cases === 0
            ? <rect x={M.l} y={TOP} width={PLOT_W} height={BAR} fill="none" stroke="var(--ink)" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
            : drawn.filter((p) => p.w > 0).map((p) => (
              <rect key={p.key} x={r2(p.x)} y={TOP} width={r2(p.w)} height={BAR} fill={p.fill} stroke={p.stroke} strokeWidth={1} vectorEffect="non-scaling-stroke">
                <title>{`${pageText(p.key, lang)}: ${fmtInt(p.count)}`}</title>
              </rect>
            ))}
        </ChartSvg>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 font-mono text-[12px] text-fg">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5">
            <KeySwatch><rect x={0} y={1} width={24} height={8} fill={p.fill} stroke={p.stroke} strokeWidth={1} /></KeySwatch>
            {pageText(p.key, lang)}
            <span className="tabular font-semibold">{fmtInt(p.count)}</span>
          </li>
        ))}
      </ul>
    </ChartFigure>
  );
}
