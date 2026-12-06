// The contract of the charts lane (SPEC §7 "Charts"): the typed plain-data props of `MondayCharts` (the one dark panel of the
// Monday review) and `TrendsPage`, the `ChartData` both draw from, and `chartDataFor()`, which builds it from a loaded `Content`
// and `config/`. The brief lane renders `MondayCharts` from the `charts` prop of `BriefView`; the charts lane writes the
// components and tests them against `ChartData` literals or the sample's. Owner: P4 foundation; the lanes read this file and none
// edits it (a change goes to the foundation as a request).
//
// `ChartData` holds the stored records as they are (the metrics file of an edition, the weekly Pace state, the markers, the
// counters' config): every number a chart draws and every text summary comes from them and from lib/page-text.ts, and no chart
// reads the clock or the network. A chart's pure helpers (scales, labels, monthly sums) live beside it in components/charts/.
//
// New for this project; Cyber's components/charts/ has three charts with their own props, which the Pace, C, D and the counters replace.

import { loadConfig } from "@/lib/config";
import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import type { MetricsFile, PaceWeeklyFile } from "@/lib/schema/metrics";
import type { Counter, Marker } from "@/lib/schema/config";
import type { IsoDate } from "@/lib/schema/common";

/** The Pace's settings of `config/run.json` `pace` that a chart reads: the window and provisional weeks, D's `min_cases` and `hold_after_days`. */
export interface ChartSettings {
  windowWeeks: number;
  provisionalWeeks: number;
  minCases: number;
  holdAfterDays: number;
}

/** What the charts draw: one edition's metrics file, the weekly state behind A and B, the markers and the counters' config. */
export interface ChartData {
  /** `metrics/D.json`: the Pace block (A and B and the sentence), C (`landmarks`), D (`hold`) and the counters' readings. */
  metrics: MetricsFile;
  /** `state/pace-weekly.json`, every week from 2015-01-05 to the cutoff; null when it is missing or left out (A and B then say so). */
  weeks: PaceWeeklyFile | null;
  /** `config/markers.json`, oldest first: the dated events drawn as thin rules with their labels. */
  markers: readonly Marker[];
  /** `config/counters.json`, in order: each counter's label, unit, source and (for `full_bibles`) annual figures; the readings are in `metrics.counters`. */
  counters: readonly Counter[];
  settings: ChartSettings;
}

/**
 * `MondayCharts` (SPEC §7): the one dark panel (`.night`, full column width, 24 px padding) with A and B monthly in
 * `PaceSmallMultiples`, then C (`LandmarkBars`) and D (`HoldBar`), then `CounterRows` without `erdos_ai`. Each chart has a text
 * summary for screen readers from the same numbers. On this panel `--ai` draws lines and fills only, never text (A.2).
 */
export interface MondayChartsProps {
  data: ChartData;
  lang: Lang;
}

/**
 * `TrendsPage` (SPEC §6, §7): A and B per field, C, D, the counters (with `erdos_ai` as a dated line) and the markers, on paper;
 * A and B monthly and also the newest 52 weeks in 13 blocks of 4. With `data` null it shows `pageText("empty.trends")`.
 */
export interface TrendsPageProps {
  data: ChartData | null;
  lang: Lang;
}

/**
 * The chart data of edition `date` (its metrics file, SPEC §4.7), or, with `date` null, of the newest loaded metrics file: null when
 * the file is not loaded. The config is read from `config/` (`loadConfig()`, cached while its files stay the same).
 */
export function chartDataFor(content: Pick<Content, "metrics" | "pace">, date: IsoDate | null): ChartData | null {
  const metrics = date === null ? content.metrics.at(-1) : content.metrics.find((m) => m.date === date);
  if (metrics === undefined) return null;
  const config = loadConfig();
  return {
    metrics,
    weeks: content.pace,
    markers: config.markers.markers,
    counters: config.counters.counters,
    settings: {
      windowWeeks: config.run.pace.window_weeks,
      provisionalWeeks: config.run.pace.provisional_weeks,
      minCases: config.run.pace.min_cases,
      holdAfterDays: config.run.pace.hold_after_days,
    },
  };
}
