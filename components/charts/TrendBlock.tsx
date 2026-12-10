// The trend block (SPEC §7 "FrontPage and the front blocks" row "Trends (`#trends`)", §7 "Charts"): the one block that the front page draws from the
// newest loaded metrics file. In this order: what Pace A means, `trend.paceMeans`, which points up at the Pace line in the masthead (the block does not print
// Pace A's stored sentence again, since the masthead holds it on every page, §0.4 row 731); check speed beside it, `checkSpeedLine()` from the overall cell
// with `trend.checkSpeedMeans`, then the dated note `rulesWidened()` once (the file holds `rules_v05_from` exactly when it holds `check_speed`); the counters
// as compact rows (the label, the value and unit and the date, `erdos_ai` left out) each followed by its fixed sentence `trend.counter.<id>`. C and D stay on
// Trends. The block holds no model text: every word is a page-text key or builder. The front page adds its own pieces around it (the newest weekly issue's
// trend note, `front.issueTrend`, and the link `front.toTrends`), which are not part of this block.
//
// Empty states: with no metrics file (`data` null) the block is the empty state `empty.trends`; a Pace that is `missing` drops Pace A's meaning sentence and
// keeps check speed and the counters, as Trends does; a file with no `check_speed` leaves out check speed, its meaning sentence and the note; a `stale` Pace
// keeps its meaning sentence and says so once (`charts.paceStale`). Server component, no client script.
//
// New for this project; Cyber has no counterpart.
import { Empty } from "@/components/layout/chrome";
import type { Lang } from "@/lib/i18n";
import { checkSpeedLine, pageText } from "@/lib/page-text";
import { CounterRows } from "./CounterRows";
import { checkSpeedSince, say } from "./labels";
import { PaceStaleNote } from "./PaceSmallMultiples";
import type { ChartData } from "./props";
import { RulesNote } from "./RulesNote";

export interface TrendBlockProps {
  /** The chart data of the newest loaded metrics file (`chartDataFor(content, null)`), or null when none is loaded. */
  data: ChartData | null;
  lang: Lang;
}

/** What a figure means, in one plain sentence under it. */
const Meaning = ({ children }: { children: string }) => <p className="mt-1 max-w-[72ch] text-[13px] leading-6 text-soft">{children}</p>;

/** The trend block of the front page and the issue page, from the newest metrics file. */
export function TrendBlock({ data, lang }: TrendBlockProps) {
  if (data === null) return <Empty>{pageText("empty.trends", lang)}</Empty>;
  const { metrics } = data;
  const speed = metrics.check_speed;
  return (
    <div data-trend-block className="space-y-6">
      {metrics.status === "missing"
        ? null
        : (
          <div data-trend="pace">
            {metrics.status === "stale" ? <PaceStaleNote lang={lang} /> : null}
            <p className="max-w-[72ch] text-[15px] leading-6 text-fg">{pageText("trend.paceMeans", lang)}</p>
          </div>
        )}
      {speed === undefined
        ? null
        : (
          <div data-trend="check-speed">
            <p className="max-w-[72ch] text-[15px] leading-6 text-fg">{say(checkSpeedLine(speed.overall, speed.waiting, speed.overall.at_first_record, checkSpeedSince(speed, metrics.rules_v05_from)), lang)}</p>
            <Meaning>{pageText("trend.checkSpeedMeans", lang)}</Meaning>
            <RulesNote data={data} lang={lang} />
          </div>
        )}
      <CounterRows data={data} lang={lang} frozen="omit" variant="trend" />
    </div>
  );
}
