// The trend block (SPEC §12.5 "Front page" row "Trends (`#trends`)", §12.4 "What Trends and the trend block show"): the one block that the front page and
// the issue page's trend note both draw from the newest loaded metrics file, so their words are one. In this order: Pace A's stored sentence (`PaceLine`),
// the headline, with its meaning sentence `trend.paceMeans`; check speed beside it, `checkSpeedLine()` from the overall cell with `trend.checkSpeedMeans`,
// then the dated note `rulesWidened()` once (the file holds `rules_v05_from` exactly when it holds `check_speed`); the counters as compact rows (the
// label, the value and unit and the date, `erdos_ai` left out) each followed by its fixed sentence `trend.counter.<id>`. C and D stay on Trends. The block
// holds no model text: the Pace sentence is the one the script stored and every other word is a page-text key or builder. The front page adds its own
// pieces around it (the newest weekly issue's trend note, `front.issueTrend`, and the link `front.toTrends`), which are not part of this block.
//
// Empty states: with no metrics file (`data` null) the block is the empty state `empty.trends`; a Pace that is `missing` drops Pace A's sentence and its
// meaning sentence and keeps check speed and the counters, as Trends does; a file with no `check_speed` leaves out check speed, its meaning sentence and
// the note; a `stale` Pace keeps its sentence and says so once (`charts.paceStale`). Server component, no client script.
//
// New for this project; Cyber has no counterpart.
import { Empty } from "@/components/layout/chrome";
import type { Lang } from "@/lib/i18n";
import { t } from "@/lib/i18n";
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

/** The newest file's stored Pace sentence, the headline of the block (SPEC §5.2: the only Pace text any page prints). */
function PaceLine({ sentence }: { sentence: string }) {
  return <p className="max-w-[72ch] font-display text-[18px] leading-snug text-fg md:text-[20px]" data-trend="pace">{sentence}</p>;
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
          <div>
            {metrics.status === "stale" ? <PaceStaleNote lang={lang} /> : null}
            <PaceLine sentence={t(metrics.pace.sentence, lang)} />
            <Meaning>{pageText("trend.paceMeans", lang)}</Meaning>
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
