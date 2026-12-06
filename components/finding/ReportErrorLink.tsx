// STUB (foundation): lane finding replaces this file. The "Report an error" link to the issue form, saying that it opens GitHub (SPEC §6 "Report an error"). Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart.
import { Todo } from "@/components/ui/Todo";
import type { ReportErrorLinkProps } from "./props";

export function ReportErrorLink({ findingId }: ReportErrorLinkProps) {
  return <Todo lane="finding" what={`ReportErrorLink ${findingId}`} />;
}
