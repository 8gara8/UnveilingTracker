// The Verification Ladder as a chip (SPEC §7 "LadderBar", Appendix A.3): five 10 px steps, Claimed to Applied, filled up to the current
// rung in `--rung-0` to `--rung-4`, with the rung's word beside it; Disputed and Retracted are off the ladder, so a brick chip with the
// word replaces the bar. The accessible name is the sentence `ladderName()` writes, "Verification: Checked (3 of 5)" (the steps are
// hidden from a screen reader, the name says the rung). The steps' geometry is `ladder-geometry.ts`, which the share previews draw from
// too, without the word. Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart.
import { ladderName } from "@/lib/page-text";
import { RUNG_INFO } from "@/lib/vocab";
import { LADDER_GAP_PX, ladderSteps } from "./ladder-geometry";
import type { LadderBarProps } from "./props";

/** The fill of each step, written out so that Tailwind finds every class: the rung's colour for the fill and its border. */
const FILLED = ["bg-rung-0 border-rung-0", "bg-rung-1 border-rung-1", "bg-rung-2 border-rung-2", "bg-rung-3 border-rung-3", "bg-rung-4 border-rung-4"] as const;

export function LadderBar({ rung, lang }: LadderBarProps) {
  const word = RUNG_INFO[rung][lang];
  const name = ladderName(rung)[lang];
  const steps = ladderSteps(rung);
  if (steps === null) return <span role="img" aria-label={name} className="chip chip-fell">{word}</span>;
  return (
    <span role="img" aria-label={name} className="inline-flex items-center gap-2">
      <span aria-hidden="true" className="inline-flex" style={{ gap: `${LADDER_GAP_PX}px` }}>
        {steps.map((s) => <span key={s.index} className={`ladder-step ${s.filled ? FILLED[s.index] : "bg-transparent"}`} />)}
      </span>
      <span className={`font-mono text-[12px] uppercase leading-none tracking-[0.08em] ${rung === "applied" ? "text-rung-4" : "text-fg"}`}>{word}</span>
    </span>
  );
}
