// The route a finding shows (SPEC §7 "BriefView and section order" (KickerRow, LadderBar, OpenBadge) and "FindingPage" (the catch-up line), §4.4 "A rung entry's route"): the route of the
// entry that put the finding on its rung (`changeEntry()`), read through `routeOf()`, so a stored entry with no `route` key is mapped by
// `legacyRoute()` and one that has the key (null included) is read as stored. Pure over its arguments: `checkers` is the entries of
// `config/checkers.json`, read once by the caller (`checkerEntries()`), never once for each row of a long list.
//
// New for this project; Cyber has no counterpart.
import { loadConfig } from "@/lib/config";
import { changeEntry, routeOf, type RouteEntry, type RouteFinding } from "@/lib/rungs";
import type { Checker } from "@/lib/schema/config";
import type { Rung, RungRoute } from "@/lib/vocab";
import type { FilingCorrection } from "@/lib/items";

/** What a route is read from: a finding's rung, its history and what `legacyRoute()` reads of it. A stored or a filed `Finding` fits. */
export type RoutedFinding = RouteFinding & { readonly rung: Rung; readonly rung_history: readonly RouteEntry[] };

/** The entries of `config/checkers.json` that `routeOf()` reads (the config is cached while its files stay the same). */
export function checkerEntries(): readonly Checker[] {
  return loadConfig().checkers.checkers;
}

/** SPEC §7: the route of the finding's `changeEntry()` through `routeOf()`; null on a rung with no route (Claimed, Preprint, Applied, Disputed, Retracted). */
export function findingRoute(finding: RoutedFinding, corrections: readonly FilingCorrection[], checkers: readonly Checker[] = checkerEntries()): RungRoute | null {
  return routeOf(changeEntry(finding), finding, corrections, checkers);
}

/**
 * The route of each entry of the finding's `rung_history`, in the history's order (SPEC §7 "BriefView and section order" (KickerRow, LadderBar, OpenBadge): `RungHistory` prints each entry's
 * badge, so a finding Confirmed by `two_routes` shows both checks): `routeOf()` of the entry, as the stored key or `legacyRoute()` gives it.
 */
export function entryRoutes(finding: RoutedFinding, corrections: readonly FilingCorrection[], checkers: readonly Checker[] = checkerEntries()): (RungRoute | null)[] {
  return finding.rung_history.map((entry) => routeOf(entry, finding, corrections, checkers));
}
