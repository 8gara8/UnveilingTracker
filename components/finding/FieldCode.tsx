// STUB (foundation): lane finding replaces this file. The field's code in mono capitals (SPEC §7 "FindingBlock", Appendix A.3). Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart.
import { Todo } from "@/components/ui/Todo";
import type { FieldCodeProps } from "./props";

export function FieldCode({ field }: FieldCodeProps) {
  return <Todo lane="finding" what={`FieldCode ${field}`} />;
}
