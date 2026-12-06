// STUB (foundation): lane finding replaces this file. The ladder history as a dated list with each entry's source (SPEC §7 "FindingPage", How sure we are, in full). Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart.
import { Todo } from "@/components/ui/Todo";
import type { RungHistoryProps } from "./props";

export function RungHistory({ finding }: RungHistoryProps) {
  return <Todo lane="finding" what={`RungHistory ${finding.rung_history.length} entries`} />;
}
