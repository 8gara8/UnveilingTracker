// What the page of what fell reads (SPEC §6 `/didnt-hold-up`): the findings that are now Disputed or Retracted, each with the rung entry that
// put it there and the source that entry cites, newest change first. "Now" is the rung `filedFinding()` files (a finding that was disputed
// and climbed back is not here); "the change" is the newest entry of its rung history that holds that rung. Pure over a loaded `Content`.
//
// New for this project; Cyber has no counterpart.
import type { Content } from "@/lib/content";
import { byCodeUnit } from "@/lib/ids";
import type { FindingSource, RungEntry } from "@/lib/schema/common";
import type { Finding } from "@/lib/schema/finding";
import { compareNewestFirst, filedFindingsNewestFirst } from "@/lib/site-data";
import { FELL_RUNGS } from "@/lib/vocab";

/** A finding that fell, the entry of its history that says so and the source that entry cites (null when the finding lacks it). */
export interface FellCase {
  finding: Finding;
  /** The newest entry of `rung_history` whose rung is the finding's rung (the last entry when none is, which a valid finding never has). */
  entry: RungEntry;
  source: FindingSource | null;
}

/** True when `finding` is now Disputed or Retracted. */
export function hasFallen(finding: Pick<Finding, "rung">): boolean {
  return (FELL_RUNGS as readonly string[]).includes(finding.rung);
}

/** The entry that put `finding` on its rung: the newest entry holding that rung, else the last entry. */
export function changeEntry(finding: Pick<Finding, "rung" | "rung_history">): RungEntry {
  const history = finding.rung_history;
  for (let i = history.length - 1; i >= 0; i -= 1) if (history[i]!.rung === finding.rung) return history[i]!;
  return history[history.length - 1]!;
}

/**
 * Every finding now Disputed or Retracted, as the newest edition files them, newest change first: the entry's own date, then the edition
 * that recorded it, then the Ledger's order, each descending.
 */
export function fellCases(content: Pick<Content, "briefs" | "corrections" | "findings">): FellCase[] {
  return filedFindingsNewestFirst(content)
    .filter(hasFallen)
    .map((finding) => {
      const entry = changeEntry(finding);
      return { finding, entry, source: finding.sources.find((s) => s.id === entry.source_id) ?? null };
    })
    .sort((a, b) => byCodeUnit(b.entry.date, a.entry.date) || byCodeUnit(b.entry.recorded, a.entry.recorded) || compareNewestFirst(a.finding, b.finding));
}
