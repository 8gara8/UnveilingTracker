// Check speed (SPEC §7 "Charts", §5.10): a captioned table, not an svg, so that its text is its own summary for a
// screen reader. The overall row comes first ("All routes"), then one row for each group of `CHECK_SPEED_GROUPS` in that order, each labelled by
// `routeBadge()` of the group's rung and route ("Checked · peer review", "Confirmed · another team") and `applied` by the rung's label "Applied"; each row
// holds the results, the median days and the results already checked when first public (`at_first_record`, which stay in the median as 0 days). A cell
// that is `too_few` prints its results and "too few" (`charts.tooFewCell`, short so that the cell stays one line on a phone; the line under the table says the rest) in place of the median. Under the table come the line of
// `checkSpeedLine()` (the median, the at-first count and the claims still waiting, from the overall cell), the window ("52 weeks to 20 Dec 2026") and the
// dated note. With no `check_speed` in the file (one dated before `rules_v05_from`) the table is left out; with an empty overall (0 results) the section
// prints `checkSpeedLine()`'s too-few form alone. Every figure is the file's, printed with `fmtInt()`; nothing is computed here but the window's length.
// A route label is English until P6, so a Chinese page sets it in an English-language span.
//
// New for this project; Cyber has no counterpart.
import type { ReactNode } from "react";
import type { Lang } from "@/lib/i18n";
import { fmtInt } from "@/lib/metrics/stats";
import { checkSpeedLine, pageText } from "@/lib/page-text";
import { CHECK_SPEED_GROUPS, type SpeedCell } from "@/lib/schema/metrics";
import { routeBadge } from "@/lib/vocab";
import { CHECK_SPEED_BADGE, checkSpeedSince, checkSpeedWindow, say } from "./labels";
import type { ChartData } from "./props";
import { RulesNote } from "./RulesNote";

export interface CheckSpeedTableProps {
  data: ChartData;
  lang: Lang;
  /** The title line in the caption (the default is the chart's name); pass `null` where the page's own heading says it. */
  title?: string | null;
  /** Whether the dated note follows the table (the default); the front page's block and the issue page place it themselves. */
  note?: boolean;
}

/** The header cells and body cells (a class string in a JSX attribute, so that no sentence-like literal sits in the file). */
const Th = ({ children }: { children: string }) => (
  <th scope="col" className="border-b border-rule py-1.5 pr-3 text-left align-bottom font-mono text-[10px] font-normal uppercase tracking-[0.14em] text-muted">{children}</th>
);
const ThRight = ({ children }: { children: string }) => (
  <th scope="col" className="border-b border-rule py-1.5 pr-3 text-right align-bottom font-mono text-[10px] font-normal uppercase tracking-[0.14em] text-muted">{children}</th>
);
const Num = ({ children }: { children: ReactNode }) => <td className="tabular border-b border-line py-1.5 pr-3 text-right align-top text-[14px]">{children}</td>;

/** One row: its label, then the cell's three figures. */
function Row({ label, cell, lang, group }: { label: ReactNode; cell: SpeedCell; lang: Lang; group: string }) {
  return (
    <tr data-group={group}>
      <th scope="row" className="border-b border-line py-1.5 pr-3 text-left align-top text-[14px] font-normal">{label}</th>
      <Num>{fmtInt(cell.cases)}</Num>
      <Num>{cell.too_few || cell.median_days === null ? <span className="font-sans text-[13px] text-soft">{pageText("charts.tooFewCell", lang)}</span> : fmtInt(cell.median_days)}</Num>
      <Num>{fmtInt(cell.at_first_record)}</Num>
    </tr>
  );
}

/** A group's label: the route badge, in the page's language where there is one (the route's label is English only until P6). */
function groupLabel(group: (typeof CHECK_SPEED_GROUPS)[number], lang: Lang): ReactNode {
  const { rung, route } = CHECK_SPEED_BADGE[group];
  const badge = routeBadge(rung, route);
  return lang === "en" ? badge : <span lang="en">{badge}</span>;
}

/** Check speed as a table with its caption, the line under it, the window and (by default) the dated note; null for a file with no `check_speed`. */
export function CheckSpeedTable({ data, lang, title, note = true }: CheckSpeedTableProps) {
  const speed = data.metrics.check_speed;
  if (speed === undefined) return null;
  const heading = title === undefined ? pageText("charts.checkSpeed", lang) : title;
  const since = checkSpeedSince(speed, data.metrics.rules_v05_from);
  const line = say(checkSpeedLine(speed.overall, speed.waiting, speed.overall.at_first_record, since), lang);
  return (
    <div id="check-speed-table" className="mt-7">
      {speed.overall.cases === 0
        ? (
          <>
            {heading === null ? null : <p className="mb-1 font-sans text-[14px] font-semibold text-fg">{heading}</p>}
            <p className="max-w-[72ch] text-[14px] leading-6 text-fg">{line}</p>
          </>
        )
        : (
          <>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={heading ?? pageText("charts.checkSpeedTableName", lang)}>
              <table className="w-full max-w-[44rem]">
                <caption className="mb-3 max-w-[72ch] text-left">
                  {heading === null ? null : <span className="block font-sans text-[14px] font-semibold text-fg">{heading}</span>}
                  <span className="mt-1 block text-[13px] text-soft">{pageText("charts.checkSpeedCaption", lang)}</span>
                </caption>
                <thead>
                  <tr>
                    <Th>{pageText("charts.route", lang)}</Th>
                    <ThRight>{pageText("charts.cases", lang)}</ThRight>
                    <ThRight>{pageText("charts.median", lang)}</ThRight>
                    <ThRight>{pageText("charts.atFirst", lang)}</ThRight>
                  </tr>
                </thead>
                <tbody>
                  <Row label={pageText("charts.allRoutes", lang)} cell={speed.overall} lang={lang} group="overall" />
                  {CHECK_SPEED_GROUPS.map((group) => {
                    const cell = speed.by_route[group];
                    return cell === undefined ? null : <Row key={group} label={groupLabel(group, lang)} cell={cell} lang={lang} group={group} />;
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 max-w-[72ch] text-[14px] leading-6 text-fg">{line}</p>
            <p className="mt-1 font-mono text-[12px] text-soft">{say(checkSpeedWindow(speed.window.from, speed.window.to), lang)}</p>
          </>
        )}
      {note ? <RulesNote data={data} lang={lang} /> : null}
    </div>
  );
}
