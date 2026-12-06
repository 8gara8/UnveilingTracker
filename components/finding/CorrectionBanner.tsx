// STUB (foundation): lane finding replaces this file. One correction's banner: type word, date, reason and before and after as `correctionText()` prints them (SPEC §4.10, §7 "FindingPage"). Props: components/finding/props.ts.
//
// Pattern: Cyber's components/brief/CorrectionBanner.tsx at the fork commit 3ced1fb, which the finding lane adapts when it writes this file.
import { Todo } from "@/components/ui/Todo";
import type { CorrectionBannerProps } from "./props";

export function CorrectionBanner({ correction }: CorrectionBannerProps) {
  return <Todo lane="finding" what={`CorrectionBanner ${correction.id}`} />;
}
