// The chart of an issue's trend section (SPEC §7 "IssueView and the issue pages" item 5 `#trend`, §4.16 "The sections, in order" item 5, `trend`): the chart the issue's `trend.chart` names,
// drawn from the issue's own metrics file inside the one dark panel (`night night-panel column`, Appendix A.6), as the Monday review draws its charts. `pace`
// is `PaceSmallMultiples` (monthly), `landmarks` is `LandmarkBars`, `hold` is `HoldBar`, `counters` is `CounterRows` without `erdos_ai` and `check_speed` is
// `CheckSpeedTable`. After a Hold, counters or check speed chart the dated note follows once, when the file holds `rules_v05_from` (never after Pace A, B or C).
// A `check_speed` chart over a file with no `check_speed` draws nothing. The text of the note and the links around the section are the issue page's.
//
// New for this project; Cyber has no counterpart.
import type { Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";
import type { TrendChart } from "@/lib/schema/common";
import { CheckSpeedTable } from "./CheckSpeedTable";
import { CounterRows } from "./CounterRows";
import { HoldBar } from "./HoldBar";
import { LandmarkBars } from "./LandmarkBars";
import { PaceSmallMultiples } from "./PaceSmallMultiples";
import type { ChartData } from "./props";
import { RulesNote } from "./RulesNote";

export interface IssueTrendChartProps {
  /** The chart the issue names (`trend.chart`). */
  chart: TrendChart;
  /** The chart data of the issue's metrics file (`chartDataFor(content, trend.metrics_file)`). */
  data: ChartData;
  lang: Lang;
}

/** The chart of `chart` in the dark panel, or null when the file cannot draw it. */
export function IssueTrendChart({ chart, data, lang }: IssueTrendChartProps) {
  if (chart === "check_speed" && data.metrics.check_speed === undefined) return null;
  return (
    <section className="night night-panel column" aria-label={pageText("review.charts", lang)} data-trend-chart={chart}>
      {chart === "pace" ? <PaceSmallMultiples data={data} lang={lang} view="monthly" /> : null}
      {chart === "landmarks" ? <LandmarkBars data={data} lang={lang} /> : null}
      {chart === "hold" ? (<><HoldBar data={data} lang={lang} /><RulesNote data={data} lang={lang} /></>) : null}
      {chart === "counters" ? (<><CounterRows data={data} lang={lang} frozen="omit" /><RulesNote data={data} lang={lang} /></>) : null}
      {chart === "check_speed" ? <CheckSpeedTable data={data} lang={lang} /> : null}
    </section>
  );
}
