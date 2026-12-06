// The x axis ticks of the Pace panels (SPEC §7 "Charts": one time axis from 2015 to the cutoff). The monthly view marks each 1 January,
// labelling every second year from the first so that the labels do not touch at a phone's width; the 52-week view marks each 1st of a
// month and labels every third. Pure: the dates are calendar days and the labels come from lib/format.ts and lib/page-text.ts, in
// the page's language.
//
// New for this project; Cyber has no counterpart. Cyber's year ticks (one label at each 1 January of a weekly axis) are the idea, not the code.
import { monthShort } from "@/lib/format";
import type { Lang } from "@/lib/i18n";
import { yearLabel } from "@/lib/page-text";
import type { IsoDate } from "@/lib/schema/common";
import { M, timeAxis } from "./scale";
import type { AxisTick } from "./parts";
import type { PaceSeries } from "./series";

/** A label counts only when it starts this many units right of the plot's left edge, so it never touches the y tick text. */
const MIN_LABEL_X = 26;

const pad = (n: number): string => String(n).padStart(2, "0");

/** The 1st of each month after `from` and before `end`, oldest first. */
function monthStarts(from: IsoDate, end: IsoDate): IsoDate[] {
  const out: IsoDate[] = [];
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7)) + 1;
  for (;;) {
    if (month > 12) {
      month = 1;
      year += 1;
    }
    const date = `${year}-${pad(month)}-01`;
    if (date >= end) return out;
    out.push(date);
    month += 1;
  }
}

/** A month tick's label: the month, with its year in January and at the first label ("Oct 2025", "Jan 2026", "Apr"). */
function monthLabel(date: IsoDate, withYear: boolean, lang: Lang): string {
  const [year, month] = date.split("-").map(Number) as [number, number];
  if (lang === "zh") return withYear ? `${year} 年 ${month} 月` : `${month} 月`;
  return withYear ? `${monthShort(month)} ${year}` : monthShort(month);
}

/** The ticks of a series' axis, oldest first, for the page's language. */
export function axisTicks(series: Pick<PaceSeries, "view" | "from" | "end">, lang: Lang): AxisTick[] {
  const axis = timeAxis(series.from, series.end);
  if (series.view === "monthly") {
    const firstYear = Number(series.from.slice(0, 4));
    const ticks: AxisTick[] = [{ date: series.from, label: yearLabel(firstYear)[lang], first: true }];
    for (let year = firstYear + 1; `${year}-01-01` < series.end; year++) {
      ticks.push({ date: `${year}-01-01`, label: (year - firstYear) % 2 === 0 ? yearLabel(year)[lang] : null, first: false });
    }
    return ticks;
  }
  const ticks: AxisTick[] = [];
  let labelled = 0;
  monthStarts(series.from, series.end).forEach((date, i) => {
    const x = axis.xOf(date);
    const wanted = i % 3 === 0 && x !== null && x - M.l >= MIN_LABEL_X;
    const first = wanted && labelled === 0;
    if (wanted) labelled += 1;
    ticks.push({ date, label: wanted ? monthLabel(date, first || date.endsWith("-01-01"), lang) : null, first: false });
  });
  return ticks;
}
