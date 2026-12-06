// The geometry of the ladder bar, in one place (SPEC §7 "LadderBar", Appendix A.3): five 10 px steps in `--rung-0` to `--rung-4`,
// filled up to the current rung, with a fixed gap between them. `LadderBar` (components/finding/LadderBar.tsx) draws it as HTML and the
// share-preview routes (SPEC §7 "Share previews", app/og/) draw the same bar as `next/og` elements without its word, so both read this
// file and the two drawings cannot drift apart. No JSX and no React here: plain numbers and names, which a route may import. The OG
// routes cannot read a CSS variable, so they map each step's token to the literal value A.1 gives it (their header says so).
//
// New for this project; Cyber has no counterpart.

import { ladderIndex } from "@/lib/rungs";
import { RUNGS, type Rung } from "@/lib/vocab";

/** How many steps the bar has: Claimed, Preprint, Checked, Confirmed and Applied. */
export const LADDER_STEP_COUNT: number = RUNGS.length;

/** A step's side in pixels (A.3: "five 10 px steps"). */
export const LADDER_STEP_PX = 10;

/** The space between two steps, in pixels. */
export const LADDER_GAP_PX = 3;

/** The bar's width in pixels: the steps and the gaps between them. */
export const LADDER_BAR_WIDTH_PX: number = LADDER_STEP_COUNT * LADDER_STEP_PX + (LADDER_STEP_COUNT - 1) * LADDER_GAP_PX;

/** The custom property of each step's fill, in step order (`app/globals.css`, A.1): grey for Claimed to deep green for Applied. */
export const LADDER_STEP_TOKENS = ["--rung-0", "--rung-1", "--rung-2", "--rung-3", "--rung-4"] as const;

/** One step of the bar. */
export interface LadderStep {
  /** 0 for Claimed to 4 for Applied. */
  readonly index: number;
  /** True for the steps up to and including the current rung's: they take their rung's colour, the others stay empty. */
  readonly filled: boolean;
  /** The custom property this step is filled with, whether or not it is filled now. */
  readonly token: (typeof LADDER_STEP_TOKENS)[number];
  /** The step's left edge in pixels from the bar's left edge. */
  readonly x: number;
}

/**
 * The five steps for `rung`, left to right, filled up to and including the rung's own (Checked fills three). Null for Disputed and
 * Retracted, which are off the ladder: the page draws a brick chip with the word in place of the bar, and a share preview does the same.
 */
export function ladderSteps(rung: Rung): readonly LadderStep[] | null {
  const at = ladderIndex(rung);
  if (at === null) return null;
  return LADDER_STEP_TOKENS.map((token, index) => ({ index, filled: index <= at, token, x: index * (LADDER_STEP_PX + LADDER_GAP_PX) }));
}
