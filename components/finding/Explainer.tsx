// STUB (foundation): lane finding replaces this file. The explainer's labelled rows, Background's glossary links and Go deeper (SPEC §7 "Explainer", Appendix A.4). Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart.
import { Todo } from "@/components/ui/Todo";
import type { ExplainerProps } from "./props";

export function Explainer({ parts }: ExplainerProps) {
  return <Todo lane="finding" what={`Explainer ${parts.join(" ")}`} />;
}
