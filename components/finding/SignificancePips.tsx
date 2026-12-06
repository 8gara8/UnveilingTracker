// STUB (foundation): lane finding replaces this file. The significance chip, `●●●○ MAJOR`, in A.3's four treatments (SPEC §7 "SignificancePips"). Props: components/finding/props.ts.
//
// Pattern: Cyber's components/ui/SeverityPips.tsx at the fork commit 3ced1fb, which the finding lane adapts when it writes this file.
import { Todo } from "@/components/ui/Todo";
import type { SignificancePipsProps } from "./props";

export function SignificancePips({ significance }: SignificancePipsProps) {
  return <Todo lane="finding" what={`SignificancePips ${significance}`} />;
}
