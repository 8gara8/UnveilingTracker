// The facts of an issue's week, read from the stored records (SPEC §4.15, §4.16, §8.7): the findings the week shows, the days each was shown
// on, the rung moves (the ladder), the big claims waiting and the falls that count as Breaking. One pure function, `issueWindowFacts()`,
// feeds both the issue context (lib/context.ts `buildIssueContext()`) and the issue's own records (lib/apply-issue.ts `applyIssue()`), so the
// context the agent reads and the issue that is stored cannot disagree.
//
// Pure: no file, no clock, no network. Every input is an argument, and the same records give the same facts. It does not check that
// `date` is a Saturday: `applyIssue()` refuses a day that is not one (NOT_SATURDAY), and a context for a day that is not one is never built.
// Never here: the developments' text, rung and route (an issue's own S fields, built by `applyIssue()`), the Learn piece, and the
// facts of the old Monday review (`weekReview()` in lib/apply.ts, which reads seven editions and not the seven days of an issue).

import { addDays } from "./dates";
import { compareFindingIds } from "./ids";
import { isBigClaimWaiting } from "./items";
import { rungAt, routeOf } from "./rungs";
import type { StoredWorld } from "./apply";
import type { Brief } from "./schema/brief";
import { isDayFile } from "./schema/brief";
import type { IsoDate } from "./schema/common";
import type { Checker } from "./schema/config";
import type { Finding } from "./schema/finding";
import { ISSUE_WAITING_MAX, type IssueRungMove } from "./schema/issue";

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

/**
 * The finding ids a stored brief or day file shows or names, for the week an issue reads (SPEC §4.16 item 2): its story and items, and the
 * findings it names in `rung_changes`. A deep dive's finding is not one of them (an issue ranks the week's news, and a Sunday's deep dive
 * is a Ledger entry the week did not report), and neither is a finding a Lead line, a correction or a report only points at.
 */
function weekIdsOf(brief: Brief): string[] {
  const ids: string[] = [];
  if (!isDayFile(brief) && brief.story !== null) ids.push(brief.story.finding_id);
  for (const item of brief.items) ids.push(item.finding_id);
  for (const change of brief.rung_changes) ids.push(change.finding_id);
  return ids;
}

/**
 * Whether a rung entry is a change in the sense of SPEC §4.5 and §4.16: not a finding's first entry, not the seed's or the catch-up's,
 * and, for a finding a draft created (`history` false), not recorded in the edition that first showed it. The same test as
 * `weekReview()`'s, so the ladder and the old Monday review read one definition.
 */
function isChange(f: Finding, index: number): boolean {
  const entry = f.rung_history[index]!;
  if (index === 0 || entry.by === "seed" || entry.by === "catch_up") return false;
  return !(entry.recorded === f.first_brief && !f.history);
}

/**
 * The facts of the week that ends on D (a Saturday), from the stored records alone (SPEC §4.15 "The issue context", §4.16, §8.7).
 *
 * - `covers`: D minus 6 to D.
 * - `findingIds`, `shownOn`: each finding that a stored brief or day file dated in `covers` shows (its story or items) or names in its
 *   `rung_changes`, each once, in id order, with the dates of the window it was shown or named on, ascending. A day file's `breaking`
 *   finding is one of them even when the day's items leave it out, so the Breaking rule can always be met.
 * - `ladder`: every rung entry recorded in `covers`, on any stored finding, that is a change (`isChange()`), as `IssueRungMove`s (the
 *   route is `routeOf()` of the entry, over the `checkers` entries of `config/checkers.json`, which only an entry written before
 *   R1 needs), newest `recorded` first, then `date`, then finding id, then the entry's place in its finding's history.
 * - `waiting`, `waiting_total`: the stored findings, as on D (the rung `rungAt()` reads for D), whose `big_if_holds` is set and whose
 *   rung is Claimed or Preprint, newest `first_published` first, then finding id; the first `ISSUE_WAITING_MAX` and the count before the cut.
 * - `breaking`: each day file's `breaking` finding dated in `covers`, each once, oldest first.
 *
 * A stored finding that is missing from `world.findings` is left out of `ladder` and `waiting` (there is nothing to read) but still named in
 * `findingIds`, so the caller can say so; the folder rule XREF is the one that fails a stored issue for it.
 */
export function issueWindowFacts(world: StoredWorld, date: IsoDate, checkers: readonly Checker[] = []): IssueWindowFacts {
  const covers = { from: addDays(date, -6), to: date };
  const inWindow = (d: IsoDate): boolean => d >= covers.from && d <= covers.to;

  // The week's findings and the days each was shown on.
  const briefs = world.briefs.filter((b) => inWindow(b.date)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const shown = new Map<string, Set<IsoDate>>();
  const breaking: string[] = [];
  const show = (id: string, on: IsoDate): void => {
    const days = shown.get(id);
    if (days === undefined) shown.set(id, new Set([on]));
    else days.add(on);
  };
  for (const brief of briefs) {
    for (const id of weekIdsOf(brief)) show(id, brief.date);
    if (isDayFile(brief) && brief.breaking !== null) {
      if (!breaking.includes(brief.breaking)) breaking.push(brief.breaking);
      show(brief.breaking, brief.date);
    }
  }
  const findingIds = [...shown.keys()].sort(compareFindingIds);
  const shownOn: Record<string, IsoDate[]> = {};
  for (const id of findingIds) shownOn[id] = [...shown.get(id)!].sort();

  // The week's rung changes.
  const moves: { move: IssueRungMove; index: number }[] = [];
  for (const f of world.findings) {
    f.rung_history.forEach((entry, index) => {
      if (!inWindow(entry.recorded) || !isChange(f, index)) return;
      moves.push({
        move: {
          finding_id: f.id,
          from: f.rung_history[index - 1]!.rung,
          to: entry.rung,
          date: entry.date,
          recorded: entry.recorded,
          by: entry.by as IssueRungMove["by"],
          route: routeOf(entry, f, world.corrections, checkers),
        },
        index,
      });
    });
  }
  moves.sort((a, b) =>
    (a.move.recorded < b.move.recorded ? 1 : a.move.recorded > b.move.recorded ? -1 : 0)
    || (a.move.date < b.move.date ? -1 : a.move.date > b.move.date ? 1 : 0)
    || compareFindingIds(a.move.finding_id, b.move.finding_id)
    || a.index - b.index);

  // The big claims waiting on D.
  const waitingAll = world.findings
    .filter((f) => {
      const rung = rungAt(f.rung_history, date);
      return rung !== null && isBigClaimWaiting({ big_if_holds: f.big_if_holds, rung });
    })
    .sort((a, b) => (a.first_published < b.first_published ? 1 : a.first_published > b.first_published ? -1 : 0) || compareFindingIds(a.id, b.id));

  return {
    covers,
    findingIds,
    shownOn,
    ladder: moves.map((m) => m.move),
    waiting: waitingAll.slice(0, ISSUE_WAITING_MAX).map((f) => f.id),
    waiting_total: waitingAll.length,
    breaking,
  };
}
