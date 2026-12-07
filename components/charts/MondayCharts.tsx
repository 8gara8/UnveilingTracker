// The Monday review's charts (SPEC §7 "Charts", Appendix A.6): the one dark panel of the site, `<section class="night">` at the full
// width of the reading column (`.column`, 640 px: A.6 gives the panel "full column width" and the charts of the Trends page, on paper,
// "up to 960 px") with 24 px padding. Inside it, top to bottom: A and B in `PaceSmallMultiples` (monthly), C in
// `LandmarkBars`, D in `HoldBar`, then `CounterRows` without `erdos_ai`, a frozen figure that is not a Monday counter. Each chart has
// a text summary for a screen reader from the same numbers as its figure and a visible caption. The panel redefines the tokens the
// paper uses (A.1), so the charts, which name no raw colour, draw in its night colours, and `--ai` draws lines and fills only, never
// text (A.5). No chart here is a counted string of the brief: nothing in the panel is marked `data-words`.
//
// Cyber's components/brief/GapPanel.tsx at the fork commit 3ced1fb, adapted: the one dark surface that holds the charts is Cyber's
// idea; the panel's contents, the empty states of its charts and its labelled region are new for this project.
import { pageText } from "@/lib/page-text";
import { CounterRows } from "./CounterRows";
import { HoldBar } from "./HoldBar";
import { LandmarkBars } from "./LandmarkBars";
import { PaceSmallMultiples } from "./PaceSmallMultiples";
import type { MondayChartsProps } from "./props";

/** The Monday review's dark panel with A and B (monthly), C, D and the counters. */
export function MondayCharts({ data, lang }: MondayChartsProps) {
  return (
    <section className="night night-panel column" aria-label={pageText("review.charts", lang)}>
      <PaceSmallMultiples data={data} lang={lang} view="monthly" />
      <LandmarkBars data={data} lang={lang} />
      <HoldBar data={data} lang={lang} />
      <CounterRows data={data} lang={lang} frozen="omit" />
    </section>
  );
}
