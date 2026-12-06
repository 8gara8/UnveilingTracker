// STUB (foundation): lane finding replaces this file. The paper's own figure with its credit and licence, never without both (SPEC §7 "FigureBlock"). Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart.
import { Todo } from "@/components/ui/Todo";
import { figureAllowed, type FigureBlockProps } from "./props";

export function FigureBlock({ figure, removedPaths }: FigureBlockProps) {
  if (!figureAllowed(figure, removedPaths)) return null;
  return <Todo lane="finding" what={`FigureBlock ${figure.source_id}`} />;
}
