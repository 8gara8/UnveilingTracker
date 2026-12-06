// STUB (foundation): lane charts replaces this file. The one dark panel of the Monday review: A and B monthly, then C and D, then the counters without `erdos_ai`, each chart with a text summary (SPEC §7 "Charts"). Props: components/charts/props.ts.
//
// Pattern: Cyber's components/brief/GapPanel.tsx at the fork commit 3ced1fb, which the charts lane adapts when it writes this file.
import { Todo } from "@/components/ui/Todo";
import { pageText } from "@/lib/page-text";
import type { MondayChartsProps } from "./props";

export function MondayCharts({ data, lang }: MondayChartsProps) {
  return (
    <section className="night night-panel wide" aria-label={pageText("review.charts", lang)}>
      <Todo lane="charts" what={`MondayCharts ${data.metrics.date}`} />
    </section>
  );
}
