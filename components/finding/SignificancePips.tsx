// The significance chip, `●●●○ MAJOR` (SPEC §7 "SignificancePips", Appendix A.3): the pips and the word in mono, the word always shown,
// the four treatments of A.3 as the chip classes of app/globals.css (Landmark a filled ink chip, Major tinted with an ink border, Notable an
// ink outline, Watch muted text with no box). The pips are U+25CF and U+25CB, hidden from a screen reader beside the word. The visible
// text is exactly `significanceChip()` of lib/page-text.ts. Props: components/finding/props.ts.
//
// Cyber's components/ui/SeverityPips.tsx at the fork commit 3ced1fb, adapted: the four treatments and the aria-hidden pips beside the word
// are Cyber's; the scale is this project's four significance levels, the words come from `significanceChip()`, and there is no region
// scale, no hidden "3 of 4" words (the word itself says the level) and no landmark flag.
import { significanceChip } from "@/lib/page-text";
import { SIGNIFICANCE_INFO, type Significance } from "@/lib/vocab";
import type { SignificancePipsProps } from "./props";

/** The chip classes of each level (app/globals.css, A.3). */
const TREATMENT = {
  landmark: "chip chip-landmark",
  major: "chip chip-major",
  notable: "chip chip-notable",
  watch: "chip chip-watch",
} as const satisfies Record<Significance, string>;

export function SignificancePips({ significance, lang }: SignificancePipsProps) {
  const { pips } = SIGNIFICANCE_INFO[significance];
  const text = significanceChip(significance)[lang];
  const word = text.startsWith(pips) ? text.slice(pips.length).trim() : text;
  return (
    <span className={TREATMENT[significance]}>
      {text.startsWith(pips) ? <><span className="pips" aria-hidden="true">{pips}</span>{" "}</> : null}
      {word}
    </span>
  );
}
