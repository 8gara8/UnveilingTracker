// STUB (foundation): lane finding replaces this file. The AI role chip: filled gold when confirmed, an outline and `claimed by <maker>` when claimed, grey for none (SPEC §7 "AiChip", A.3). Props: components/finding/props.ts.
//
// Pattern: Cyber's components/ui/AIChip.tsx at the fork commit 3ced1fb, which the finding lane adapts when it writes this file.
import { Todo } from "@/components/ui/Todo";
import type { AiChipProps } from "./props";

export function AiChip({ role, confidence }: AiChipProps) {
  return <Todo lane="finding" what={`AiChip ${role} ${confidence ?? "none"}`} />;
}
