// The Verification Ladder as a chip (SPEC §7 "BriefView and section order" (LadderBar), §7 "BriefView and section order" (KickerRow, LadderBar, OpenBadge), Appendix A.3): five 10 px steps, Claimed to Applied, filled
// up to the current rung in `--rung-0` to `--rung-4`, with the rung's word beside it; Disputed and Retracted are off the ladder, so a brick
// chip with the word replaces the bar. From R2 the word is `routeBadge(rung, route)` ("Checked · rerun by another team") in English, and the
// rung's word alone when `route` is null (Claimed, Preprint, Applied, Disputed and Retracted). The accessible name is the sentence
// `ladderName(rung, route)` writes, "Verification: Checked (3 of 5), route: rerun by another team" (the steps are hidden from a screen
// reader, the name says the rung and the route). The word never wraps (`whitespace-nowrap`), so the badge breaks the kicker row between
// chips and never inside one; the longest badge must fit a 320 px line on its own, which at 12 px it does not (the bar, the gap and 31
// characters of 12 px mono with 0.08 em tracking are 323 px against the 288 px column), so a route badge's word is `ROUTE_WORD_CLASS`,
// 11 px with 0.03 em tracking (283 px). The steps' geometry is `ladder-geometry.ts`, which the share previews draw from too, without the
// word. Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart.
import { ladderName } from "@/lib/page-text";
import { LADDER_GAP_PX, ladderSteps } from "./ladder-geometry";
import type { LadderBarProps } from "./props";
import { rungBadge } from "./text";

/** The fill of each step, written out so that Tailwind finds every class: the rung's colour for the fill and its border. */
const FILLED = ["bg-rung-0 border-rung-0", "bg-rung-1 border-rung-1", "bg-rung-2 border-rung-2", "bg-rung-3 border-rung-3", "bg-rung-4 border-rung-4"] as const;

/** The word's classes with no route: 12 px mono capitals, tracking 0.08 em (A.3), as before R2. */
export const RUNG_WORD_CLASS = "whitespace-nowrap font-mono text-[12px] uppercase leading-none tracking-[0.08em]";
/** The word's classes when it carries a route: 11 px with 0.03 em tracking, so that the longest badge fits a 320 px line (see the header). */
export const ROUTE_WORD_CLASS = "whitespace-nowrap font-mono text-[11px] uppercase leading-none tracking-[0.03em]";

export function LadderBar({ rung, route, lang }: LadderBarProps) {
  // A route's Chinese label is P6's (`RUNG_ROUTE_INFO` has none), so only the English badge carries it.
  const routed = route !== null && lang === "en";
  const word = rungBadge(rung, route, lang);
  const name = ladderName(rung, route)[lang];
  const steps = ladderSteps(rung);
  if (steps === null) return <span role="img" aria-label={name} className="chip chip-fell">{word}</span>;
  return (
    <span role="img" aria-label={name} className="inline-flex items-center gap-2">
      <span aria-hidden="true" className="inline-flex" style={{ gap: `${LADDER_GAP_PX}px` }}>
        {steps.map((s) => <span key={s.index} className={`ladder-step ${s.filled ? FILLED[s.index] : "bg-transparent"}`} />)}
      </span>
      <span className={`${routed ? ROUTE_WORD_CLASS : RUNG_WORD_CLASS} ${rung === "applied" ? "text-rung-4" : "text-fg"}`}>{word}</span>
    </span>
  );
}
