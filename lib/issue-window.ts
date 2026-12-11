// The facts of an issue's week, read from the stored records (SPEC §4.15, §4.16, §8.7): the findings the week shows, the days each was shown
// on, the rung moves (the ladder), the big claims waiting and the falls that count as Breaking. One pure function, `issueWindowFacts()`,
// feeds both the issue context (lib/context.ts `buildIssueContext()`) and the issue's own records (lib/apply-issue.ts `applyIssue()`), so the
// context the agent reads and the issue that is stored cannot disagree.
//
// Seam stub (R3's foundation commit): the type is the contract; the function throws until the publish lane builds it.

import type { StoredWorld } from "./apply";
import type { IsoDate } from "./schema/common";
import type { IssueRungMove } from "./schema/issue";

/** What the stored records say of the seven days that end on a Saturday D (D minus 6 to D). */
export interface IssueWindowFacts {
  /** The window: D minus 6 to D. */
  covers: { from: IsoDate; to: IsoDate };
  /** The finding ids the week shows, in id order (year, counter, field code). */
  findingIds: string[];
  /** For each of those ids, the dates of the window on which a brief or day file shows it, ascending. */
  shownOn: Record<string, IsoDate[]>;
  /** The week's rung changes, newest recorded first. */
  ladder: IssueRungMove[];
  /** The big claims still waiting at D, newest first published first, cut to the issue's waiting maximum. */
  waiting: string[];
  /** How many big claims wait in all, before the cut. */
  waiting_total: number;
  /** The findings the window's day files name as Breaking, oldest first. */
  breaking: string[];
}

/** The facts of the week that ends on D (a Saturday), from the stored records alone. */
export function issueWindowFacts(_world: StoredWorld, _date: IsoDate): IssueWindowFacts {
  throw new Error("R3: not built");
}
