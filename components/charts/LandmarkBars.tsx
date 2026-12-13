// C of the Pace (SPEC §5.5, §7 "Charts", §7 "Charts"): one bar for every calendar year from 2015 to the edition's year, oldest first, each as the
// Landmarks of that year with an AI role (filled) among all the year's Landmarks (the bar's whole length), the counts printed beside
// it ("5 of 9"). A year with no Landmark reads "0 of 0" and has no bar (§0.4 row 130), and a year the stored file lacks is drawn as
// such a year. The bars share one scale, the busiest year's count of all Landmarks, so that two years compare by eye. The caption
// under the chart is `landmarkCompare()`: this year's count against the 2015 to 2019 total, as two counts and never as a verdict
// (the page prints no figure the scripts did not compute: every number here is a count that `metrics.landmarks` holds). From R2 the
// caption adds one more sentence, `charts.landmarksOldBar`, dated from the file's `rules_v05_from` ("Counted by the Landmark bar in force before 21 Dec 2026,
// so the years compare fairly with 2015 to 2019."), then the two on C's 2026 row: it takes in Landmarks from the Ledger's own 2026 lists as they are
// added, in batches, so it can still change, and the 2026 catch-up's findings stay out (SPEC §5.5, §8.14); a file with no `rules_v05_from` has neither. The svg is
// `role="img"` with the same rows as its text summary. Filled against outlined tells the two parts apart without colour, and every
// colour is a semantic token, so the chart draws the same on paper and on the Monday panel.
//
// Cyber's components/charts/AiCreditedChart.tsx at the fork commit 3ced1fb, adapted: the idea of a small bar chart with the counts
// printed and one caption is Cyber's; the yearly rows, the 0 of 0 years, the filled and outlined parts and the text summary are new
// for this project.
import type { Lang } from "@/lib/i18n";
import { landmarkCompare, pageText, rulesDated, yearLabel } from "@/lib/page-text";
import { PACE_BASELINE, type LandmarkYear } from "@/lib/schema/metrics";
import { landmarkRow, landmarkSummary, say } from "./labels";
import { ChartFigure, ChartSvg, KeySwatch } from "./parts";
import type { ChartData } from "./props";
import { M, PLOT_W, r2 } from "./scale";

export interface LandmarkBarsProps {
  data: ChartData;
  lang: Lang;
  /** The figure's title line (the default is the chart's name); pass `null` where the page's own heading says it. */
  title?: string | null;
}

/** The first year C draws (SPEC §5.5): the first year of the Pace baseline, 2015. */
const FIRST_YEAR = Number(PACE_BASELINE.from.slice(0, 4));
/** The height of a year's row, the bar's height inside it, and the space under the title row, in viewBox units. */
const ROW = 20;
const BAR = 12;
const TOP = 4;
/** The longest a bar can be: the plot's width less the room the count's text takes at its end (more in Chinese, whose count reads longer). */
const barMax = (lang: Lang): number => PLOT_W - (lang === "zh" ? 96 : 56);
/** The width of C's viewBox: the Pace panel's, so that its text keeps the size of the panels' text. */
const WIDTH = 320;

/** The year of an edition's date. */
const yearOf = (date: string): number => Number(date.slice(0, 4));

/** The rows C draws: a row for every year from 2015 to the edition's year, oldest first, a missing year as 0 of 0. */
export function landmarkRows(by_year: readonly LandmarkYear[], editionYear: number): LandmarkYear[] {
  const rows: LandmarkYear[] = [];
  for (let year = FIRST_YEAR; year <= editionYear; year++) rows.push(by_year.find((r) => r.year === year) ?? { year, ai: 0, all: 0 });
  return rows;
}

/** C: the Landmarks with an AI role among all Landmarks, a bar for each year. */
export function LandmarkBars({ data, lang, title }: LandmarkBarsProps) {
  const { landmarks, date, rules_v05_from: rulesFrom } = data.metrics;
  const year = yearOf(date);
  const rows = landmarkRows(landmarks.by_year, year);
  const busiest = Math.max(0, ...rows.map((r) => r.all));
  const scale = (n: number) => (busiest === 0 ? 0 : (n / busiest) * barMax(lang));
  const height = TOP * 2 + rows.length * ROW;
  const label = say(landmarkSummary(rows, landmarks.baseline, year), lang);
  const sentence = say(landmarkCompare({ year, ai: rows.at(-1)?.ai ?? 0, all: rows.at(-1)?.all ?? 0 }, landmarks.baseline), lang);
  const compare = sentence.charAt(0).toUpperCase() + sentence.slice(1);
  return (
    <ChartFigure
      id="landmarks"
      title={title === undefined ? pageText("charts.c", lang) : title}
      caption={(
        <>
          <span className="mt-1 block text-[13px] text-soft">{pageText("charts.landmarksCaption", lang)}</span>
          <span className="mt-1 block font-mono text-[12px] text-fg">{compare}</span>
          {rulesFrom === undefined ? null : <span data-old-bar className="mt-1 block text-[13px] text-soft">{say(rulesDated("charts.landmarksOldBar", rulesFrom), lang)}</span>}
        </>
      )}
    >
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1.5 font-mono text-[11px] text-soft">
        <li className="flex items-center gap-1.5">
          <KeySwatch><rect x={0} y={1} width={24} height={8} fill="var(--ai)" stroke="var(--ink)" strokeWidth={1} /></KeySwatch>
          {pageText("charts.withAi", lang)}
        </li>
        <li className="flex items-center gap-1.5">
          <KeySwatch><rect x={0} y={1} width={24} height={8} fill="var(--bg)" stroke="var(--ink)" strokeWidth={1} /></KeySwatch>
          {pageText("charts.withoutAi", lang)}
        </li>
      </ul>
      <div className="max-w-[28rem]">
        <ChartSvg label={label} width={WIDTH} height={height}>
          <line x1={M.l} x2={M.l} y1={TOP} y2={height - TOP} stroke="var(--ink)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          {rows.map((row, i) => {
            const y = TOP + i * ROW;
            const aiW = scale(row.ai);
            const allW = scale(row.all);
            const text = say(landmarkRow(row.ai, row.all), lang);
            return (
              <g key={row.year}>
                <text x={M.l - 6} y={r2(y + ROW / 2 + 4)} textAnchor="end" fontSize={11} fontFamily="var(--font-mono)" fill="var(--muted)">{say(yearLabel(row.year), lang)}</text>
                {allW > aiW ? <rect x={M.l} y={y + (ROW - BAR) / 2} width={r2(allW)} height={BAR} fill="var(--bg)" stroke="var(--ink)" strokeWidth={1} vectorEffect="non-scaling-stroke" /> : null}
                {aiW > 0 ? <rect x={M.l} y={y + (ROW - BAR) / 2} width={r2(aiW)} height={BAR} fill="var(--ai)" stroke="var(--ink)" strokeWidth={1} vectorEffect="non-scaling-stroke" /> : null}
                <text x={r2(M.l + allW + 6)} y={r2(y + ROW / 2 + 4)} fontSize={11} fontFamily="var(--font-mono)" fill="var(--fg)">{text}</text>
                <rect x={0} y={y} width={WIDTH} height={ROW} fill="transparent"><title>{`${say(yearLabel(row.year), lang)}: ${text}`}</title></rect>
              </g>
            );
          })}
        </ChartSvg>
      </div>
    </ChartFigure>
  );
}
