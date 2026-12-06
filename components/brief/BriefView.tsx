// STUB (foundation): lane brief replaces this file. One edition: the Lead, the story, More, Climbed or fell, Ideas and debate, Also noted, the deep dive, the Monday review (with `MondayCharts`), corrections, the collapsed sources and `END_LINE`, in the section order of SPEC §7 "BriefView and section order". Shows `StaleBanner` when `isLatest`. Props: components/brief/props.ts.
//
// Pattern: Cyber's components/brief/BriefView.tsx at the fork commit 3ced1fb, which the brief lane adapts when it writes this file.
import { Todo } from "@/components/ui/Todo";
import { longDateText } from "@/lib/page-text";
import type { BriefViewProps } from "./props";

export function BriefView({ brief, lang }: BriefViewProps) {
  return (
    <div className="column">
      <h1 className="brief-h1">{longDateText(brief.date)[lang]}</h1>
      <Todo lane="brief" what={`BriefView ${brief.date} ${brief.edition}`} />
    </div>
  );
}
