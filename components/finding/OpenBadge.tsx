// The Open badge (SPEC §7 "BriefView and section order" (KickerRow, LadderBar, OpenBadge) and "FindingPage" (the catch-up line), §4.4 "Open"): a chip with the word `OPEN_BADGE` ("Open"),
// drawn after `LadderBar` in `KickerRow` when `isOpen(finding)` is true, that is when the finding's own released code, data or weights or a
// Lean file can be rerun by anyone. Its accessible name is `badge.openName`, which says what the word means. Derived, never stored: it reads
// the finding as stored, so an archived page shows a finding Open once its code is out, and Open only ever turns on. A dashed ink outline,
// so that it reads as a mark beside the ladder and not as a rung or as the gold AI role (gold means AI and nothing else, A.1). The share
// cards draw no Open chip. Server component. Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart.
import { pageText } from "@/lib/page-text";
import { OPEN_BADGE } from "@/lib/vocab";
import type { OpenBadgeProps } from "./props";

export function OpenBadge({ lang }: OpenBadgeProps) {
  // The word is English until P6 (`OPEN_BADGE.zh` is null); a Chinese page shows the English word inside the chip's own name.
  return <span role="img" aria-label={pageText("badge.openName", lang)} className="chip border-dashed border-fg text-fg">{OPEN_BADGE.en}</span>;
}
