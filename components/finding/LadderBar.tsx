// STUB (foundation): lane finding replaces this file. Five ladder steps and the rung's word; a brick chip for Disputed and Retracted (SPEC §7 "LadderBar", A.3). Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart.
import { Todo } from "@/components/ui/Todo";
import type { LadderBarProps } from "./props";

export function LadderBar({ rung }: LadderBarProps) {
  return <Todo lane="finding" what={`LadderBar ${rung}`} />;
}
