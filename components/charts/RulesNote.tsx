// The dated note (SPEC §12.4 "The dated note", §12.5 "Trends, the dated note and Methodology"): one `role="note"` line, `rulesWidened(date)`, that says
// when the rules widened. It prints only where the metrics file being drawn holds the top-level `rules_v05_from`, with that file's own date, so the date
// shown is the one the numbers were computed under; a file from before the date prints nothing. Trends prints it under its heading, under check speed,
// under the Hold rate and under the counters, the front page's trend block under check speed, and an issue's trend section after a Hold, counters or
// check speed chart. It is never printed under Pace A, B or C (C's caption says the old bar instead), on a share card or on a stored Monday panel.
//
// New for this project; Cyber has no counterpart.
import type { Lang } from "@/lib/i18n";
import { rulesWidened } from "@/lib/page-text";
import { say } from "./labels";
import type { ChartData } from "./props";

export interface RulesNoteProps {
  data: ChartData;
  lang: Lang;
}

/** The note of §12.4 for the file in `data`, or nothing when the file has no `rules_v05_from`. */
export function RulesNote({ data, lang }: RulesNoteProps) {
  const date = data.metrics.rules_v05_from;
  if (date === undefined) return null;
  return <p role="note" data-rules-note className="mt-3 max-w-[72ch] text-[13px] leading-6 text-soft">{say(rulesWidened(date), lang)}</p>;
}
