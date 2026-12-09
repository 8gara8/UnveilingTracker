// The Trends page (SPEC §6 `/trends`, §7 "Charts"), on paper: A and B per field, monthly and then the newest 52 weeks in 13 blocks of 4
// weeks (never single weeks or days, §0.4 row 346), each with the markers' key under it; then C, D and the counters, `erdos_ai`
// among them as one dated line ("69 problems, as of 2026-06-30; its source is no longer updated"). With no metrics file loaded
// (`data` null) the page shows "The Pace history is not available yet." once in place of every chart; with the Pace itself missing,
// that line takes the place of A and B only, and C, D and the counters, which come from their own records, still show. A `stale`
// Pace is drawn from the reused weekly state with its note printed once above both views (the figures themselves do not repeat it),
// and each panel has a closed table of its figures, since a month's or block's figure is otherwise a hover title only. A page's
// sections are ruled `h2`s; each chart has its caption and a text summary for a screen reader (components/charts/).
//
// R2 (SPEC §12.4 "What Trends and the trend block show", §12.5): the sections run `#pace`, `#check-speed` (new: `CheckSpeedTable`, left out for a file
// with no `check_speed`), `#landmarks-section` (C, whose caption gains the old-bar sentence), `#hold-section` and `#counters-section`. The dated note
// (`rulesWidened()`) prints once under the page's heading, under check speed, under D and under the counters, and never under C; it prints only when the
// metrics file shown holds `rules_v05_from`, with that file's date.
//
// New for this project; Cyber has no counterpart (its Trends page does not exist).
import { CheckSpeedTable } from "@/components/charts/CheckSpeedTable";
import { CounterRows } from "@/components/charts/CounterRows";
import { HoldBar } from "@/components/charts/HoldBar";
import { LandmarkBars } from "@/components/charts/LandmarkBars";
import { PaceSmallMultiples, PaceStaleNote } from "@/components/charts/PaceSmallMultiples";
import type { TrendsPageProps } from "@/components/charts/props";
import { RulesNote } from "@/components/charts/RulesNote";
import { paceAvailable } from "@/components/charts/series";
import { Empty, PageHeader, Section } from "@/components/layout/chrome";
import { pageText } from "@/lib/page-text";

export function TrendsPage({ data, lang }: TrendsPageProps) {
  return (
    <div className="wide">
      <PageHeader title={pageText("nav.trends", lang)}>{data?.metrics.rules_v05_from === undefined ? null : <RulesNote data={data} lang={lang} />}</PageHeader>
      {data === null
        ? <Empty>{pageText("empty.trends", lang)}</Empty>
        : (
          <>
            <Section id="pace" title={pageText("charts.paceTitle", lang)}>
              {paceAvailable(data)
                ? (
                  <>
                    {data.metrics.status === "stale" ? <PaceStaleNote lang={lang} /> : null}
                    <PaceSmallMultiples data={data} lang={lang} view="monthly" title={pageText("charts.monthly", lang)} staleNote={false} figures />
                    <PaceSmallMultiples data={data} lang={lang} view="blocks" title={pageText("charts.blocks", lang)} staleNote={false} figures />
                  </>
                )
                : <Empty>{pageText("empty.trends", lang)}</Empty>}
            </Section>
            {data.metrics.check_speed === undefined
              ? null
              : (
                <Section id="check-speed" title={pageText("charts.checkSpeed", lang)}>
                  <CheckSpeedTable data={data} lang={lang} title={null} />
                </Section>
              )}
            <Section id="landmarks-section" title={pageText("charts.c", lang)}>
              <LandmarkBars data={data} lang={lang} title={null} />
            </Section>
            <Section id="hold-section" title={pageText("charts.d", lang)}>
              <HoldBar data={data} lang={lang} title={null} />
              <RulesNote data={data} lang={lang} />
            </Section>
            <Section id="counters-section" title={pageText("charts.counters", lang)}>
              <CounterRows data={data} lang={lang} frozen="line" title={null} />
              <RulesNote data={data} lang={lang} />
            </Section>
          </>
        )}
    </div>
  );
}
