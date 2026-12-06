// STUB (foundation): lane finding replaces this file. A finding in a brief: kicker row, title, Explainer, FigureBlock for the story, returning-finding update, disclosure and "Report an error" (SPEC §7 "FindingBlock"). Props: components/finding/props.ts.
//
// Pattern: Cyber's components/brief/ItemCard.tsx at the fork commit 3ced1fb, which the finding lane adapts when it writes this file.
import { Todo } from "@/components/ui/Todo";
import type { FindingBlockProps } from "./props";

export function FindingBlock({ view, depth }: FindingBlockProps) {
  return (
    <article id={view.finding.id}>
      <Todo lane="finding" what={`FindingBlock ${view.finding.id} ${depth}`} />
    </article>
  );
}
