// STUB (foundation): lane charts replaces this file. The Trends page: A and B per field (monthly and the newest 52 weeks), C, D, the counters and the markers on paper (SPEC §6, §7 "Charts"). Props: components/charts/props.ts.
//
// New for this project; Cyber has no counterpart.
import { Empty, PageHeader } from "@/components/layout/chrome";
import { Todo } from "@/components/ui/Todo";
import { pageText } from "@/lib/page-text";
import type { TrendsPageProps } from "@/components/charts/props";

export function TrendsPage({ data, lang }: TrendsPageProps) {
  return (
    <div className="wide">
      <PageHeader title={pageText("nav.trends", lang)} />
      {data === null ? <Empty>{pageText("empty.trends", lang)}</Empty> : <Todo lane="charts" what={`TrendsPage ${data.metrics.date}`} />}
    </div>
  );
}
