// The Verification Ladder as code (SPEC §3, §4.3, §4.4, §4.12 RUNG_EVIDENCE and RUNG_ORDER, §5.8): the rung order and the
// counted rungs, a finding's rung from its `rung_history` (now, and as the record stood on a date), the table of what may
// cite a rung (RUNG_EVIDENCE) with its extra conditions as plain-value facts, and the pure parts of the rung watch: the
// order findings are checked in, the findings the fast routes read for outside checks (R3) and their three fixed notes, the fixed
// notes of a script change in both languages, and the decision between a script change and a proposal to the agent. Pure: no file,
// no network, no clock; every date, setting and fact is an argument.
// Never here: fetching a Crossref record, the RUNG_EVIDENCE, RUNG_ORDER and WHO_SAYS rules themselves (lib/rules/, which compute
// the facts a route needs), and the files the watch writes.
// From R1 (SPEC §4.12, §5.10) it also holds the routes: the RUNG_EVIDENCE table keyed by rung and route (with today's table kept as
// RUNG_EVIDENCE_V04 for entries stored before R1), `legacyRoute()` and `routeOf()`, `changeEntry()`, and Pace C's old Landmark bar.
// The one lookup that reads a `checkers.json` entry from a URL is `checkerEntryFor()`, over the entries the caller passes.
// New for this project: the ladder, the evidence table and the rung watch have no counterpart in Cyber's lib/.

import { addDays } from "./dates";
import { shortDate, zhDate } from "./format";
import type { L10n } from "./i18n";
import { byCodeUnit, compareFindingIds } from "./ids";
// A cycle with ./items: that file reads the rung helpers below and this one reads `filedAs()`, each only inside a function.
import { filedAs, type Filable, type FilingCorrection } from "./items";
import { hostMatches, matchPath, normalizeDoi, normalizeUrl, underDenyPath } from "./urls";
import type { RungChange } from "./schema/brief";
import type { IsoDate, RungEntry, WrittenRungEntry } from "./schema/common";
import type { RungProposal } from "./schema/context";
import type { Checker } from "./schema/config";
import {
  COUNTED_RUNGS, FELL_RUNGS, RUNGS, routesOfRung, type CountedRung, type FellRung, type LadderRung, type Rung, type RungRoute,
  type SourceKind,
} from "./vocab";

// ── The ladder ───────────────────────────────────────────────────────────────────────────────────

/** Where a rung sits on the ladder, 0 for Claimed to 4 for Applied; null for Disputed and Retracted, which are off it. */
export function ladderIndex(rung: Rung): number | null {
  const i = (RUNGS as readonly string[]).indexOf(rung);
  return i < 0 ? null : i;
}

/** True for Checked, Confirmed and Applied: only these count in any number (SPEC §4.4). */
export function isCountedRung(rung: Rung): rung is CountedRung {
  return (COUNTED_RUNGS as readonly string[]).includes(rung);
}

/** True for Disputed and Retracted: the rungs a finding falls to (What didn't hold up). */
export function isFellRung(rung: Rung): rung is FellRung {
  return (FELL_RUNGS as readonly string[]).includes(rung);
}

/** True for Claimed and Preprint: the rungs that cap a finding at Notable (CLAIMED_CAP) and that D's cases start from. */
export function isClaimedRung(rung: Rung): rung is Extract<LadderRung, "claimed" | "preprint"> {
  return rung === "claimed" || rung === "preprint";
}

/** How a finding's rung moved: `fell` to Disputed or Retracted, `recovered` from one of them back onto the ladder, else up or down the ladder. */
export type RungMove = "climbed" | "lowered" | "fell" | "recovered" | "same";

/** The kind of move from one rung to another; `same` when they are the same rung. */
export function rungMove(from: Rung, to: Rung): RungMove {
  if (from === to) return "same";
  const a = ladderIndex(from);
  const b = ladderIndex(to);
  if (b === null) return "fell";
  if (a === null) return "recovered";
  return b > a ? "climbed" : "lowered";
}

/** A finding's `rung`: the last entry of its `rung_history` (§4.4). Throws on an empty history, which no finding has. */
export function rungOf(history: readonly Pick<RungEntry, "rung">[]): Rung {
  const last = history[history.length - 1];
  if (last === undefined) throw new RangeError("A finding has at least one rung entry");
  return last.rung;
}

/** The date of the last entry of `rung_history`: the date a new entry may not precede (RUNG_ORDER). Throws on an empty history. */
export function lastRungDate(history: readonly Pick<RungEntry, "date">[]): IsoDate {
  const last = history[history.length - 1];
  if (last === undefined) throw new RangeError("A finding has at least one rung entry");
  return last.date;
}

/**
 * The rung the record showed on `date`: the last entry of `rung_history` whose `recorded` is on or before it (SPEC §5.6),
 * so a rung climbed later does not count, however early the event happened. Null when no entry was recorded by then.
 */
export function rungAt(history: readonly Pick<RungEntry, "rung" | "recorded">[], date: IsoDate): Rung | null {
  let found: Rung | null = null;
  for (const entry of history) if (entry.recorded <= date) found = entry.rung;
  return found;
}

/** Why an entry dated `date` breaks RUNG_ORDER: after today, or before the entry that came before it; null when it does not. */
export type RungDateProblem = "after_today" | "before_last";

/** The date problem of an entry dated `date` that follows an entry dated `lastDate`, on the edition dated `today`. */
export function rungDateProblem(lastDate: IsoDate, date: IsoDate, today: IsoDate): RungDateProblem | null {
  if (date > today) return "after_today";
  if (date < lastDate) return "before_last";
  return null;
}

/** The first entry that breaks RUNG_ORDER's date test: its index and the problem, or null when the dates run in order and none is after `today`. */
export function rungOrderProblem(
  history: readonly Pick<RungEntry, "date">[], today: IsoDate,
): { index: number; problem: RungDateProblem } | null {
  let last: IsoDate | null = null;
  for (const [index, entry] of history.entries()) {
    // The first entry has none before it, so only `today` can break its date.
    const problem = rungDateProblem(last ?? entry.date, entry.date, today);
    if (problem !== null) return { index, problem };
    last = entry.date;
  }
  return null;
}

// ── What may cite a rung (RUNG_EVIDENCE) ─────────────────────────────────────────────────────────

/**
 * What a route needs besides the source's kind (SPEC §4.12): `setback` (the finding is filed as one), `lists_rung` (the source
 * is on a `checkers.json` entry that lists the rung), `independent` (the source is from a team other than the original's: a paper's
 * publisher differs from the finding's `who` names and the paper is not an original source; another kind's publisher differs from the
 * original sources' publishers and the `who` names; widened in §4.12 for a preprint, dataset, post), `trial` (the finding names a
 * trial, so its paper or statement may report the endpoint met), and from R1:
 * - `outside`: the source is not the finding's own team (a post's person and affiliation, a checker's name, none a name in `who`);
 * - `two_experts`: a second outside post, with the entry's `checks`, from another person and affiliation, dated no later than the entry;
 * - `accepted`: a proof was accepted outside the team (a mathlib page or `master` path, a curator's record or an outside post);
 * - `open`: the finding is Open (`isOpen()`, lib/items.ts) on the entry's `recorded` date;
 * - `second_route`: a different Checked route from a different party than an earlier Checked entry (`two_routes` only).
 * This file holds only the table and the names; the validator computes each fact (lib/rules/ladder-ai.ts) and passes it in `RouteFacts`.
 */
export type EvidenceNeed =
  | "setback" | "lists_rung" | "independent" | "trial"
  | "outside" | "two_experts" | "accepted" | "open" | "second_route";

/** One way to support a rung under today's table (RUNG_EVIDENCE_V04): a source of this kind, with every need met. */
export interface LegacyEvidenceRoute {
  readonly kind: SourceKind;
  readonly needs: readonly EvidenceNeed[];
}

/** One way to support a rung (SPEC §4.12): an entry with this `route` cites a source of this kind, with every need met. */
export interface EvidenceRoute extends LegacyEvidenceRoute {
  /** The entry's `route`: one of the rung's routes on checked and confirmed, null on every other rung. */
  readonly route: RungRoute | null;
}

const legacy = (kind: SourceKind, ...needs: EvidenceNeed[]): LegacyEvidenceRoute => ({ kind, needs });
const route = (route: RungRoute | null, kind: SourceKind, ...needs: EvidenceNeed[]): EvidenceRoute => ({ route, kind, needs });

/**
 * §4.12 RUNG_EVIDENCE as it stood before R1, verbatim: the kinds that support each rung, with no route. It judges every stored rung
 * entry that has no `route` key, in both modes, so nothing stored can start to fail (SPEC §4.3). Only the source's kind and these
 * facts are checked, never what the source says (STYLE.md §3).
 */
export const RUNG_EVIDENCE_V04: Readonly<Record<Rung, readonly LegacyEvidenceRoute[]>> = {
  claimed: [legacy("statement"), legacy("lab_post")],
  preprint: [legacy("preprint")],
  checked: [legacy("paper"), legacy("proof"), legacy("checker", "lists_rung"), legacy("notice", "setback"), legacy("statement", "setback")],
  confirmed: [
    legacy("paper", "independent"), legacy("statement", "independent"), legacy("checker", "independent"),
    legacy("paper", "trial"), legacy("statement", "trial"),
  ],
  applied: [legacy("checker", "lists_rung"), legacy("statement", "independent")],
  disputed: [legacy("notice"), legacy("paper"), legacy("statement")],
  retracted: [legacy("notice")],
};

/** The kinds a Checked route takes, in the table's order and without repeats: what a `two_routes` entry may cite (its second route decides which). */
const CHECKED_KINDS: readonly SourceKind[] = ["paper", "proof", "checker", "preprint", "dataset", "post", "notice", "statement"];

/**
 * SPEC §4.12's "RUNG_EVIDENCE's routes and needs" as data, keyed by rung and listing, for each, the routes that support it, one row for each kind
 * a route takes. A rung entry with a `route` cites a source that fits the row of that route. Disputed's `post` rows (two outside
 * posts of different persons and affiliations) and `rerun`'s widened `independent` are the validator's to compute.
 */
export const RUNG_EVIDENCE: Readonly<Record<Rung, readonly EvidenceRoute[]>> = {
  claimed: [route(null, "statement"), route(null, "lab_post"), route(null, "dataset"), route(null, "proof")],
  preprint: [route(null, "preprint")],
  checked: [
    route("peer_review", "paper"),
    route("machine_proof", "proof", "accepted"), route("machine_proof", "checker", "accepted"),
    route("rerun", "paper", "independent", "open"), route("rerun", "preprint", "independent", "open"),
    route("rerun", "dataset", "independent", "open"), route("rerun", "post", "independent", "open"),
    route("experts", "post", "outside", "two_experts"),
    route("curator", "checker", "lists_rung", "outside"),
    route("record", "notice", "setback"), route("record", "statement", "setback"),
  ],
  confirmed: [
    route("independent_paper", "paper", "independent"), route("independent_paper", "statement", "independent"),
    route("independent_paper", "checker", "independent"),
    route("trial", "paper", "trial"), route("trial", "statement", "trial"),
    ...CHECKED_KINDS.map((kind) => route("two_routes", kind, "second_route")),
  ],
  applied: [route(null, "checker", "lists_rung"), route(null, "statement", "independent")],
  disputed: [
    route(null, "notice"), route(null, "paper"), route(null, "statement"),
    route(null, "post", "outside", "two_experts"),
  ],
  retracted: [route(null, "notice")],
};

/** True when `route` is a value an entry at `rung` may carry: null off Checked and Confirmed, else one of that rung's routes (RUNG_EVIDENCE's first condition). */
export function routeFitsRung(rung: Rung, route: RungRoute | null): boolean {
  const routes = routesOfRung(rung);
  return routes.length === 0 ? route === null : route !== null && routes.includes(route);
}

/** The facts about a cited source and its finding that today's table needs; the caller reads them from the record and `checkers.json`. */
export interface EvidenceFacts {
  /** The finding is filed as a setback (`filedAs()`, §4.10). */
  readonly setback: boolean;
  /** The rungs of the `checkers.json` entry that lists the source's URL; null when no entry does. */
  readonly checkerRungs: readonly Rung[] | null;
  /** The source is from a team other than the original's (`isIndependent()`). */
  readonly independent: boolean;
  /** The finding names a trial in `artefacts.trial`. */
  readonly trial: boolean;
}

/** The facts the routes of R1 add (SPEC §4.12): each computed by the validator from the record, the checkers and the entry's dates, never read from a page. */
export interface RouteFacts extends EvidenceFacts {
  /** The source is not the finding's own team (`outside`). */
  readonly outside: boolean;
  /** The entry's `checks` hold two counted outside posts of two persons and two affiliations, dated on or before the entry (`two_experts`). */
  readonly two_experts: boolean;
  /** The proof was accepted outside the team (`accepted`). */
  readonly accepted: boolean;
  /** The finding is Open on the entry's `recorded` date (`open`). */
  readonly open: boolean;
  /** The source is a second, different Checked route from a different party than an earlier Checked entry (`second_route`). */
  readonly second_route: boolean;
}

function needMet(need: EvidenceNeed, rung: Rung, facts: EvidenceFacts | RouteFacts): boolean {
  switch (need) {
    case "setback":
      return facts.setback;
    case "lists_rung":
      return facts.checkerRungs !== null && facts.checkerRungs.includes(rung);
    case "independent":
      return facts.independent;
    case "trial":
      return facts.trial;
    // The facts R1 adds: a caller that passes today's four facts alone meets none of them, so a route that needs one fails closed.
    case "outside":
    case "two_experts":
    case "accepted":
    case "open":
    case "second_route":
      return (facts as Partial<RouteFacts>)[need] === true;
  }
}

/**
 * True when an entry at `rung` with this `route` fits a source of `kind` with these facts: some row of `RUNG_EVIDENCE[rung]` has that
 * route and kind and every need met (SPEC §4.12). The old three-argument form, `evidenceFits(rung, kind, facts)`, reads
 * RUNG_EVIDENCE_V04 and stays for the entries stored without a `route` (`evidenceFitsV04()`).
 */
export function evidenceFits(rung: Rung, route: RungRoute | null, kind: SourceKind, facts: RouteFacts): boolean;
export function evidenceFits(rung: Rung, kind: SourceKind, facts: EvidenceFacts): boolean;
export function evidenceFits(rung: Rung, ...rest: [RungRoute | null, SourceKind, RouteFacts] | [SourceKind, EvidenceFacts]): boolean {
  if (rest.length === 2) return evidenceFitsV04(rung, rest[0], rest[1]);
  const [route, kind, facts] = rest;
  return RUNG_EVIDENCE[rung].some((r) => r.route === route && r.kind === kind && r.needs.every((need) => needMet(need, rung, facts)));
}

/** True when a source of `kind` supports `rung` for a finding with these facts under RUNG_EVIDENCE_V04, today's table: the judge of an entry stored without `route`. */
export function evidenceFitsV04(rung: Rung, kind: SourceKind, facts: EvidenceFacts): boolean {
  return RUNG_EVIDENCE_V04[rung].some((r) => r.kind === kind && r.needs.every((need) => needMet(need, rung, facts)));
}

/** Every kind some row of `rung` takes, in table order and without repeats, for a rule's message: those of one `route` when it is given (RUNG_EVIDENCE), else of the whole rung. */
export function evidenceKinds(rung: Rung, route?: RungRoute | null): SourceKind[] {
  const rows = route === undefined ? RUNG_EVIDENCE[rung] : RUNG_EVIDENCE[rung].filter((r) => r.route === route);
  return [...new Set(rows.map((r) => r.kind))];
}

/** Every kind some row of RUNG_EVIDENCE_V04 takes for `rung`, in table order and without repeats. */
export function evidenceKindsV04(rung: Rung): SourceKind[] {
  return [...new Set(RUNG_EVIDENCE_V04[rung].map((r) => r.kind))];
}

/** One source of the original claim's record, as the same-paper test reads it. */
export interface OriginalSource {
  readonly id: string;
  readonly url: string;
  /** The source's `doi`, as §4.1 stores it, or null. */
  readonly doi: string | null;
}

/** What the original claim's record names: the publishers of its sources, its sources' addresses and the `who` names of the finding. */
export interface OriginalRecord {
  readonly publishers: readonly string[];
  readonly who: readonly string[];
  /** The original's sources, for the same-paper test of a confirming paper; left out, a paper is never the same paper as another source. */
  readonly sources?: readonly OriginalSource[];
}

/** The address of the confirming source, for the same-paper test of a paper. */
export interface ConfirmingPaper {
  readonly url: string;
  readonly doi: string | null;
}

/** Why a confirming source is not from a team other than the original's: what it clashes with. */
export type IndependenceClash =
  | { readonly by: "publisher"; readonly name: string }
  | { readonly by: "who"; readonly name: string }
  | { readonly by: "same_paper"; readonly id: string };

/** The addresses a paper is known by: its normal URL and its DOI (given, or read from a doi.org URL). */
function paperKeys(url: string, doi: string | null): string[] {
  const keys = [`url:${normalizeUrl(url)}`];
  const read = (doi === null ? null : normalizeDoi(doi)) ?? normalizeDoi(url);
  if (read !== null) keys.push(`doi:${read}`);
  return keys;
}

/**
 * What a confirming source clashes with, or null when it is from a team other than the original's (§4.12 RUNG_EVIDENCE). A source
 * carries no authors, so the test reads what the record shows, names compared after `nameKey()`:
 * - a `paper`'s publisher is a journal, which does not identify a team, so it is compared with the finding's `who` names only
 *   (an institution or team named there is the original's own), and a paper whose URL or DOI is an original source's is the same
 *   paper (`confirming`, with `original.sources`). That two papers in one journal are by different teams is the drafting agent's
 *   and the seed writers' check of the author lists (STYLE.md §3); the validator cannot see authors;
 * - any other kind's publisher is an institution, compared with the original sources' publishers and the `who` names.
 */
export function independenceClash(
  publisher: string, kind: SourceKind, original: OriginalRecord, confirming?: ConfirmingPaper,
): IndependenceClash | null {
  const key = nameKey(publisher);
  const who = original.who.find((name) => nameKey(name) === key);
  if (kind === "paper") {
    if (who !== undefined) return { by: "who", name: who };
    if (confirming !== undefined && original.sources !== undefined) {
      const mine = new Set(paperKeys(confirming.url, confirming.doi));
      const same = original.sources.find((s) => paperKeys(s.url, s.doi).some((k) => mine.has(k)));
      if (same !== undefined) return { by: "same_paper", id: same.id };
    }
    return null;
  }
  const named = original.publishers.find((name) => nameKey(name) === key);
  if (named !== undefined) return { by: "publisher", name: named };
  return who === undefined ? null : { by: "who", name: who };
}

/** True when `independenceClash()` finds none: the confirming source comes from a team other than the original's. */
export function isIndependent(
  publisher: string, kind: SourceKind, original: OriginalRecord, confirming?: ConfirmingPaper,
): boolean {
  return independenceClash(publisher, kind, original, confirming) === null;
}

/** A name as the rules compare it too: Unicode compatibility form, lower case, runs of space collapsed (SPEC §4.12, `outside`). Exported so a rule and this file compare alike. */
export const nameKey = (name: string): string => name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** True when two names are the same after `nameKey()`. */
export const sameName = (a: string, b: string): boolean => nameKey(a) === nameKey(b);

// ── Routes: reading stored entries (SPEC §4.4 "A rung entry's route") ────────────────────────

/** What a finding's source list shows of a source for the route readers: its id, kind and address. */
export interface RouteSource {
  readonly id: string;
  readonly kind: SourceKind;
  readonly url: string;
}

/** What `legacyRoute()` and `routeOf()` read of a finding: the six values `filedAs()` refiles, its sources and the trials it names. A stored `Finding` fits. */
export interface RouteFinding extends Filable {
  readonly sources: readonly RouteSource[];
  readonly artefacts: { readonly trial: readonly string[] };
}

/** What they read of a rung entry; a stored `RungEntry` fits, with `route` absent when it was recorded before R1. */
export type RouteEntry = Pick<RungEntry, "rung" | "recorded" | "source_id" | "route">;

/** The https address a `checkers.json` entry compares: the host in lower case without a trailing dot, and `matchPath()` of the path. Null for anything but an https URL with no user info and no port. */
function checkerAddress(url: string): { host: string; path: string } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username !== "" || u.password !== "" || u.port !== "") return null;
  return { host: u.hostname.replace(/\.$/, ""), path: matchPath(u.pathname) };
}

/**
 * The first `checkers.json` entry that lists `url`, in file order, after the entry's `deny_paths` (SPEC §4.11, "What R1 folds into the
 * main sections"), or null. It is `checkerFor()` (lib/primary.ts) over the entries alone, so a metrics run needs no other config: the
 * host, one of the entry's `paths` as a prefix, and no `deny_paths` prefix of the rest of the path (read after the entry's own prefix,
 * and also as a whole path). A URL under a deny prefix is listed by no entry, so it gets neither `legacyRoute()` row 4 nor row 5.
 */
export function checkerEntryFor(url: string, checkers: readonly Checker[]): Checker | null {
  const a = checkerAddress(url);
  if (a === null) return null;
  for (const c of checkers) {
    if (!c.hosts.some((h) => hostMatches(a.host, h))) continue;
    const listed = c.paths.some((p) => {
      const prefix = matchPath(p);
      if (!a.path.startsWith(prefix)) return false;
      const rest = (prefix.endsWith("/") ? "/" : "") + a.path.slice(prefix.length);
      return !c.deny_paths.some((d) => underDenyPath(rest, d) || underDenyPath(a.path, d));
    });
    if (listed) return c;
  }
  return null;
}

/**
 * The route of a rung entry recorded before R1 (no `route` key), mapped from what the stored record already holds (SPEC §4.4 "A rung entry's route", `legacyRoute()`'s table,
 * the first matching row winning): the entry's rung, the kind of the source it cites, whether the finding is filed as a setback on the
 * entry's `recorded` date, whether `artefacts.trial` is non-empty and, for a `checker` source, the `route` of the `checkers.json` entry
 * that lists its URL. Pure: no network, nothing written. An entry that cites no source of the finding, or fits no row, gets null (row 10).
 *
 * Rows: 1 claimed, preprint: null. 2 checked + paper: peer_review. 3 checked + proof: machine_proof. 4 checked + checker whose entry's
 * route is machine_proof: machine_proof. 5 checked + checker, any other entry that lists it: curator (a URL no entry lists, which `deny_paths`
 * make of a thread, an issue or a pull request, gets neither row and so null). 6 checked + notice or
 * statement, filed as a setback: record. 7 confirmed + paper or statement, with a trial: trial. 8 confirmed + paper, statement or
 * checker: independent_paper. 9 applied, disputed, retracted: null. 10 anything else: null.
 */
export function legacyRoute(
  entry: RouteEntry, finding: RouteFinding, corrections: readonly FilingCorrection[], checkers: readonly Checker[],
): RungRoute | null {
  const source = finding.sources.find((s) => s.id === entry.source_id);
  if (source === undefined) return null;
  switch (entry.rung) {
    case "checked":
      if (source.kind === "paper") return "peer_review";
      if (source.kind === "proof") return "machine_proof";
      if (source.kind === "checker") {
        // Rows 4 and 5 read an entry after its deny_paths: a URL no entry lists (a thread, an issue, a pull request) gets neither row, so row 10's null.
        const listed = checkerEntryFor(source.url, checkers);
        if (listed === null) return null;
        return listed.route === "machine_proof" ? "machine_proof" : "curator";
      }
      if (source.kind === "notice" || source.kind === "statement") {
        return filedAs(finding, corrections, entry.recorded).kind === "setback" ? "record" : null;
      }
      return null;
    case "confirmed":
      // Row 7 before row 8: the validator cannot see authors, so a team's own trial paper must not read "another team".
      if ((source.kind === "paper" || source.kind === "statement") && finding.artefacts.trial.length > 0) return "trial";
      if (source.kind === "paper" || source.kind === "statement" || source.kind === "checker") return "independent_paper";
      return null;
    default:
      return null;
  }
}

/**
 * The route of a rung entry, the one reader every consumer uses (SPEC §4.4 "A rung entry's route"): the stored `route` when the entry has the key (null
 * included), else `legacyRoute()`. `checkers` is `config/checkers.json`'s entries.
 */
export function routeOf(
  entry: RouteEntry, finding: RouteFinding, corrections: readonly FilingCorrection[], checkers: readonly Checker[],
): RungRoute | null {
  return entry.route !== undefined ? entry.route : legacyRoute(entry, finding, corrections, checkers);
}

/**
 * The entry that put `finding` on its rung: the newest entry holding that rung, else the last entry (SPEC §4.2 "The route badge").
 * The route a finding shows is `routeOf()` of this entry. Moved here from `components/pages/fell-data.ts`, so the site and the metrics share it.
 */
export function changeEntry<E extends Pick<RungEntry, "rung">>(finding: { readonly rung: Rung; readonly rung_history: readonly E[] }): E {
  const history = finding.rung_history;
  for (let i = history.length - 1; i >= 0; i -= 1) if (history[i]!.rung === finding.rung) return history[i]!;
  return history[history.length - 1]!;
}

/**
 * A finding's rung and the entry that put it there, as the record stood on `date` (SPEC §5.6: an entry recorded later does not count): `rungAt()` over the
 * entries recorded on or before `date`, and `changeEntry()` over those entries. An issue keeps what it said on its own morning, so a rerun of an older Saturday,
 * after the finding climbed again, still reads the rung of that day, and so does the issue context the agent is shown for it (`buildIssueContext()`). When no
 * entry was recorded by `date` (a record that was not yet stored on it) the whole history is read, so the result is always an entry of the record.
 * Moved here from lib/apply-issue.ts, which still exports it for its test (the context must not import the issue's writer). The generic form reads
 * a record, or a test's entry the stored-record rules would refuse on a whole record (a later entry on the same rung by another route).
 */
export function standingOn<E extends Pick<RungEntry, "rung" | "recorded">>(
  finding: { readonly rung_history: readonly E[] }, date: IsoDate,
): { rung: Rung; entry: E } {
  const cut = finding.rung_history.filter((r) => r.recorded <= date);
  const history = cut.length > 0 ? cut : finding.rung_history;
  const rung = rungAt(history, date) ?? history[history.length - 1]!.rung;
  return { rung, entry: changeEntry({ rung, rung_history: history }) };
}

// ── Reactions and Pace C's old bar (SPEC §4.12 "The Landmark bar", §5.5) ───────────────────────

/** A reaction as `independentAffiliations()` reads it; the two flags are set when a `removed` correction rewrote that field's text. */
export interface AffiliationReaction {
  readonly who: string;
  readonly affiliation: string;
  readonly whoRemoved?: boolean;
  readonly affiliationRemoved?: boolean;
}

/**
 * How many different affiliations stand behind the reactions that are not the finding's own people (LANDMARK_BASIS, SPEC §4.12): a
 * reaction whose `who` or `affiliation` is a name of `team` (the finding's `who` names, those a removal rewrote left out) does not
 * count, and one whose affiliation a removal rewrote counts as an affiliation of its own, each by itself, since it cannot be compared.
 * Names are compared as `nameKey()` reads them. Moved here from lib/rules/ladder-ai.ts so the metrics need not import the rules.
 */
export function independentAffiliations(team: readonly string[], reactions: readonly AffiliationReaction[]): number {
  const found = new Set<string>();
  reactions.forEach((r, index) => {
    if (r.affiliationRemoved === true) {
      found.add(`removed:${index}`);
    } else if (!team.some((name) => (r.whoRemoved !== true && sameName(name, r.who)) || sameName(name, r.affiliation))) {
      found.add(nameKey(r.affiliation));
    }
  });
  return found.size;
}

/** The 18 `checkers.json` ids of v0.4, frozen: Pace C's bar never reads the growing file (SPEC §5, "What counts in the numbers"). */
export const V04_CHECKER_IDS: readonly string[] = [
  "erdosproblems", "erdosproblems-data", "lean-mathlib-repo", "lean-mathlib-docs", "nobel-prize", "breakthrough-prize", "fields-medal",
  "abel-prize", "wolf-prize", "kavli-prize", "lasker-awards", "vesuvius-challenge", "casp", "fda", "ema", "taiwan-fda", "pmda",
  "clinicaltrials-gov-results",
];

/** What `meetsOldLandmarkBar()` reads of a Landmark: what `routeOf()` reads, its history, its `who` and its reactions. A stored `Finding` fits. */
export interface OldBarFinding extends RouteFinding {
  readonly rung_history: readonly (RouteEntry & { readonly checks?: readonly unknown[] })[];
  readonly who: readonly { readonly name: string }[];
  readonly reactions: readonly { readonly source_id: string; readonly who: string; readonly affiliation: string }[];
}

/**
 * True when the entry has an old route, one Pace C counted before v0.5 (SPEC §4.12): an entry without `route`, or whose route is
 * `peer_review`, `machine_proof`, `record`, `independent_paper` or `trial`, or `curator` on a checker in `V04_CHECKER_IDS`, or an
 * `applied` entry, in each case citing no `post`. `rerun`, `experts` and `two_routes` are never old.
 */
export function hasOldRoute(entry: RouteEntry, finding: RouteFinding, checkers: readonly Checker[]): boolean {
  const source = finding.sources.find((s) => s.id === entry.source_id);
  if (source?.kind === "post") return false;
  if (entry.route === undefined) return true;
  switch (entry.route) {
    case "peer_review":
    case "machine_proof":
    case "record":
    case "independent_paper":
    case "trial":
      return true;
    case "curator": {
      const checker = source === undefined ? null : checkerEntryFor(source.url, checkers);
      return checker !== null && V04_CHECKER_IDS.includes(checker.id);
    }
    case null:
      return entry.rung === "applied";
    default:
      return false;
  }
}

/**
 * Pace C's record-level test, the pre-v0.5 Landmark bar (SPEC §5 "What counts in the numbers", §5.5). `finding` is as `filedAs()`
 * files it; `date` is D - 1, and only entries recorded on or before it are read. It is an exclusion, so a Landmark that C counted before
 * R1 stays counted: true unless (a) none of its entries at a counted rung has an old route (`hasOldRoute()`), or (b) its basis needs a
 * post: it has no confirmed or applied entry with an old route, at least one reaction cites a `post`, and the reactions that cite no
 * `post` come from fewer than 2 outside affiliations. Reactions are frozen at first publication, so all are read. `_corrections` is in the
 * signature SPEC §5.10 names and is not read: the entries' own `route` keys, or their absence, decide, and `finding` is already filed. `checkers` is
 * `config/checkers.json`'s entries, for a `curator` entry's checker id; left out, no checker is found, so a `curator` entry is not old.
 */
export function meetsOldLandmarkBar(
  finding: OldBarFinding, _corrections: readonly FilingCorrection[], date: IsoDate, checkers: readonly Checker[] = [],
): boolean {
  const counted = finding.rung_history.filter((e) => e.recorded <= date && isCountedRung(e.rung));
  if (!counted.some((e) => hasOldRoute(e, finding, checkers))) return false;
  const high = counted.some((e) => (e.rung === "confirmed" || e.rung === "applied") && hasOldRoute(e, finding, checkers));
  if (high) return true;
  const isPost = (r: { readonly source_id: string }): boolean => finding.sources.find((s) => s.id === r.source_id)?.kind === "post";
  const posts = finding.reactions.filter(isPost);
  if (posts.length === 0) return true;
  return independentAffiliations(finding.who.map((w) => w.name), finding.reactions.filter((r) => !isPost(r))) >= 2;
}

// ── The rung watch: which findings, in what order (§5.8) ─────────────────────────────────────────

/** The rung watch follows every finding but a retracted one, history entries included. */
export function isFollowed(rung: Rung): boolean {
  return rung !== "retracted";
}

/** What the order reads of a stored finding. */
export interface WatchCandidate {
  readonly id: string;
  readonly rung: Rung;
  readonly first_brief: IsoDate | null;
  /** True for a waiting big claim, `isBigClaimWaiting()` (SPEC §4.4); absent reads as false, so a caller that sends no flag gets the order without the second group. */
  readonly big_if_holds?: boolean;
}

/**
 * The ids to check this morning, at most `max` (`rung_watch_max`), in three groups (SPEC §5.8):
 * 1. the followed findings first briefed on D - 14 to D - 1, newest first (ties by id);
 * 2. the followed waiting big claims not already listed (`big_if_holds`), by their last check, least recent first, a finding never
 *    checked before any other (ties by id), so a claim the front page lists is checked every morning while `rung_watch_max` holds
 *    groups 1 and 2 together;
 * 3. every other followed finding, by the same last-check order.
 * `checked` is `cache/rung-watch.json`'s `checked`: a finding not in it was never checked.
 */
export function rungWatchOrder(
  findings: readonly WatchCandidate[], checked: Readonly<Record<string, IsoDate>>, date: IsoDate, max: number,
): string[] {
  if (!Number.isInteger(max) || max < 0) throw new RangeError(`rung_watch_max must be a non-negative integer, got ${max}`);
  const from = addDays(date, -14);
  const to = addDays(date, -1);
  const followed = findings.filter((f) => isFollowed(f.rung));
  const isRecent = (f: WatchCandidate): f is WatchCandidate & { readonly first_brief: IsoDate } =>
    f.first_brief !== null && f.first_brief >= from && f.first_brief <= to;
  const recent = followed.filter(isRecent).sort((a, b) => byCodeUnit(b.first_brief, a.first_brief) || compareFindingIds(a.id, b.id));
  // A finding never checked has the empty string, which sorts before every date. Own properties only: `checked["constructor"]` is not a date.
  const lastCheck = (f: WatchCandidate): string => (Object.hasOwn(checked, f.id) ? checked[f.id] : "");
  const byLastCheck = (a: WatchCandidate, b: WatchCandidate): number => byCodeUnit(lastCheck(a), lastCheck(b)) || compareFindingIds(a.id, b.id);
  const rest = followed.filter((f) => !isRecent(f));
  const waiting = rest.filter((f) => f.big_if_holds === true).sort(byLastCheck);
  const others = rest.filter((f) => f.big_if_holds !== true).sort(byLastCheck);
  return [...recent, ...waiting, ...others].slice(0, max).map((f) => f.id);
}

// ── The rung watch: the fast routes, which open claims to read (§5.8) ────────────────────────────

/**
 * The routes the watch has a script read for: a merged mathlib pull request or a file on `master` (`machine_proof`), a curator's page that
 * changed (`curator`) and a work citing an Open finding that names a reproduction (`rerun`). `experts` has none: no platform on
 * `config/post-hosts.json` offers a search without signing in, and the run never signs in (SPEC §0.2), so posts enter only through the
 * filing pass's own search.
 */
export type FastRead = "machine_proof" | "curator" | "rerun";

/** The reads in the order the watch makes them. */
export const FAST_READS: readonly FastRead[] = ["machine_proof", "curator", "rerun"];

/** The route each read looks for an outside record of: a read that finds one gives a proposal toward that route. */
export const FAST_ROUTE_ROUTE: Readonly<Record<FastRead, RungRoute>> = { machine_proof: "machine_proof", curator: "curator", rerun: "rerun" };

/** What `fastRouteFindings()` reads of a stored finding; `scripts/lib/fast-routes.ts` builds one for each. */
export interface FastCandidate {
  readonly id: string;
  /** The stored rung: only `claimed`, `preprint` and `checked` are ever selected. */
  readonly rung: Rung;
  readonly first_published: IsoDate;
  /** `isBigClaimWaiting()`. */
  readonly big_if_holds: boolean;
  /** `hasAiRole()` of the finding as `filedAs()` files it today. */
  readonly ai: boolean;
  /** The reads the finding has a target for; none means there is nothing to read. */
  readonly reads: readonly FastRead[];
  /** The routes of its rung entries at Checked or above, by `routeOf()`: what a second outside check would have to differ from. */
  readonly held: readonly RungRoute[];
  /** The last morning all of the finding's reads were sent (`cache/rung-watch.json` `fast`); null when it never was. */
  readonly last_read: IsoDate | null;
}

/**
 * The ids whose outside checks the rung watch looks for this morning, at most `max` (`budgets.fast_route_max`), in this order (SPEC §5.8,
 * "Fast routes"). Only findings with an AI role and at least one read are taken, and never a `confirmed`, `applied`, `disputed` or
 * `retracted` one. First the findings at `claimed` or `preprint`: the waiting big claims, then the others; after them the findings at
 * `checked` for which some read looks for a route the finding does not hold yet (that second route is what `two_routes` needs). Inside each
 * of these three groups the finding whose reads were sent longest ago goes first, one never read before any other, then the newest
 * `first_published`, then the id: the order is a rotation, so what a budget did not reach has its turn the next morning. The groups fill
 * the cap in that order, so a Checked finding takes only a place no claim needs.
 */
export function fastRouteFindings(findings: readonly FastCandidate[], max: number): string[] {
  if (!Number.isInteger(max) || max < 0) throw new RangeError(`fast_route_max must be a non-negative integer, got ${max}`);
  const readable = findings.filter((f) => f.ai && f.reads.length > 0);
  const claims = readable.filter((f) => isClaimedRung(f.rung));
  const second = readable.filter((f) => f.rung === "checked" && f.reads.some((read) => !f.held.includes(FAST_ROUTE_ROUTE[read])));
  // A finding never read has the empty string, which sorts before every date.
  const turn = (a: FastCandidate, b: FastCandidate): number =>
    byCodeUnit(a.last_read ?? "", b.last_read ?? "") || byCodeUnit(b.first_published, a.first_published) || compareFindingIds(a.id, b.id);
  const ordered = [
    ...claims.filter((f) => f.big_if_holds).sort(turn),
    ...claims.filter((f) => !f.big_if_holds).sort(turn),
    ...second.sort(turn),
  ];
  return ordered.slice(0, max).map((f) => f.id);
}

/**
 * The fixed notes of the three proposal kinds the fast routes add (SPEC §5.8): English templates of at most 300 characters that say what was
 * found and what the filing pass must check before any rung change, never text from the record itself.
 */
export const FAST_PROPOSAL_NOTES = {
  proof_accepted: "A merged mathlib pull request names this finding's paper. Check that it proves the stated result before any rung change.",
  curator_record: "A curator's page this finding cites has changed. Check whether it now records the result as solved or checked.",
  rerun_candidate: "A newer work citing this finding mentions reproducing it. Check that another team reran it with the released code, data or weights.",
} as const;

// ── The rung watch: script changes and proposals (§5.8) ──────────────────────────────────────────

/** What a record found for a finding would change: a retraction notice, an expression of concern, or a journal version of a preprint. */
export type ChangeKind = "retraction" | "expression_of_concern" | "journal_version";

/** The order a finding's candidates are tried in: its one script change a morning is the first that applies. */
export const CHANGE_ORDER: readonly ChangeKind[] = ["retraction", "expression_of_concern", "journal_version"];

/** The rung each kind of change moves a finding to. */
export const CHANGE_RUNG: Readonly<Record<ChangeKind, Rung>> = {
  retraction: "retracted",
  expression_of_concern: "disputed",
  journal_version: "checked",
};

/** What the decision reads of a followed finding; DOIs as §4.1 stores them (lower case, without `https://doi.org/`). */
export interface WatchedFinding {
  readonly id: string;
  readonly rung: Rung;
  /** The date of the finding's last `rung_history` entry. */
  readonly lastRungDate: IsoDate;
  /** The DOIs of the sources the finding already cites. */
  readonly sourceDois: readonly string[];
  /** `artefacts.doi`: the finding's own records, never the DOIs of papers it only cites. */
  readonly ownDois: readonly string[];
}

interface WatchRecordBase {
  /** The notice's DOI, or the published paper's. */
  readonly doi: string;
  /** False when the record has no Crossref record of its own (the Retraction Watch row, an `updated-by` entry without a record). */
  readonly hasRecord: boolean;
  /** The Crossref record's first `title`, null when it has none. */
  readonly title: string | null;
  /** The publisher or journal the note names (§5.8), null when the record has none. */
  readonly publisher: string | null;
  /** The record's `published` date when it is a full date; null for a year alone, a year and a month, or none. */
  readonly date: IsoDate | null;
  /** The notice, paper or page to fetch and cite, or null when there is none. */
  readonly url: string | null;
}

/** A retraction notice or an expression of concern. */
export interface NoticeRecord extends WatchRecordBase {
  readonly kind: "retraction" | "expression_of_concern";
}

/** A published journal version of a preprint. */
export interface JournalRecord extends WatchRecordBase {
  readonly kind: "journal_version";
  /** Its Crossref type is `journal-article` and its URL passes `isPrimary(url, "paper")`. */
  readonly primary: boolean;
  /** Another stored finding already holds its DOI in `artefacts.doi`. */
  readonly heldByOther: boolean;
}

export type WatchRecord = NoticeRecord | JournalRecord;

/** A script change (§5.8): certain from the record itself. The caller adds the source (`doi`, `title`, `publisher`, `date`) and writes the rung entry. */
export interface ScriptChange {
  readonly finding_id: string;
  readonly kind: ChangeKind;
  readonly from: Rung;
  readonly to: Rung;
  /** The notice's or the paper's own date: the date of the rung entry. */
  readonly date: IsoDate;
  readonly doi: string;
  readonly title: string;
  readonly publisher: string;
  readonly note: L10n;
}

/** Why a change goes to the agent as a proposal (§5.8's three cases, no record of its own, and a DOI another finding holds). */
export type ProposalReason = "no_record" | "own_doi" | "doi_held" | "incomplete_record" | "date_order";

export type RungDecision =
  | { readonly action: "none" }
  | { readonly action: "change"; readonly change: ScriptChange }
  | { readonly action: "proposal"; readonly proposal: RungProposal };

const FOUND: Readonly<Record<ChangeKind, string>> = {
  retraction: "A retraction notice was found for this finding.",
  expression_of_concern: "An expression of concern was found for this finding.",
  journal_version: "A journal version of this finding's preprint was found.",
};

const WHY: Readonly<Record<ProposalReason, string>> = {
  no_record: "It has no Crossref record of its own, so the script could not add it as a source.",
  own_doi: "Its DOI is one of the finding's own, so the publisher marked the paper itself.",
  doi_held: "Another stored finding already holds its DOI.",
  incomplete_record: "Its Crossref record lacks a title, a publisher or a full date.",
  date_order: "Its date is after today or before the finding's last rung entry.",
};

/** The proposal's note: a fixed template of what was found and why the script left it to the agent, never text from the record. */
export function proposalNote(kind: ChangeKind, reason: ProposalReason): string {
  return `${FOUND[kind]} ${WHY[reason]} The script left the rung to you.`;
}

/** `Retracted by <publisher> on <d Mon YYYY>.` and its Chinese form (§5.8); `date` is the notice's `published_at`. */
export function retractionNote(publisher: string, date: IsoDate): L10n {
  return { en: `Retracted by ${publisher} on ${shortDate(date)}.`, zh: `${publisher} 於 ${zhDate(date)}撤稿。` };
}

/** `<publisher> issued an expression of concern on <d Mon YYYY>.` and its Chinese form (§5.8). */
export function concernNote(publisher: string, date: IsoDate): L10n {
  return {
    en: `${publisher} issued an expression of concern on ${shortDate(date)}.`,
    zh: `${publisher} 於 ${zhDate(date)}發布關注聲明。`,
  };
}

/** `Published in <journal> after peer review.` and its Chinese form (§5.8); `journal` is the paper source's `publisher`. */
export function climbNote(journal: string): L10n {
  return { en: `Published in ${journal} after peer review.`, zh: `經同儕審查後發表於《${journal}》。` };
}

function noteFor(kind: ChangeKind, publisher: string, date: IsoDate): L10n {
  if (kind === "retraction") return retractionNote(publisher, date);
  if (kind === "expression_of_concern") return concernNote(publisher, date);
  return climbNote(publisher);
}

/** Whether a record can change this finding at all: by the finding's rung, and not when its DOI is already among the finding's sources (a notice changes a rung once). */
function applies(finding: WatchedFinding, record: WatchRecord): boolean {
  if (finding.sourceDois.some((doi) => doi.toLowerCase() === record.doi.toLowerCase())) return false;
  switch (record.kind) {
    case "retraction":
      return isFollowed(finding.rung);
    case "expression_of_concern":
      return finding.rung !== "retracted" && finding.rung !== "disputed";
    case "journal_version":
      return isClaimedRung(finding.rung) && record.primary;
  }
}

/** The first reason the record cannot be a script change, in the order §5.8 lists them; null when it can. */
function proposalReason(finding: WatchedFinding, record: WatchRecord, today: IsoDate): ProposalReason | null {
  if (!record.hasRecord) return "no_record";
  if (record.kind === "journal_version") {
    if (record.heldByOther) return "doi_held";
  } else if (finding.ownDois.some((doi) => doi.toLowerCase() === record.doi.toLowerCase())) {
    return "own_doi";
  }
  if (!record.title?.trim() || !record.publisher?.trim() || record.date === null) return "incomplete_record";
  if (rungDateProblem(finding.lastRungDate, record.date, today) !== null) return "date_order";
  return null;
}

/**
 * What this morning's records do to one finding (§5.8): the first record that applies decides, tried in CHANGE_ORDER (a
 * retraction, then an expression of concern, then a climb; within a kind, in the order given). A finding takes at most one
 * script change a morning, and when the first record that applies must go to the agent the finding takes none. A disputed
 * finding takes only a retraction, a climb applies only to a claimed or preprint finding, and a record whose DOI the finding
 * already cites changes nothing. `none` when no record applies.
 */
export function decideRungChange(finding: WatchedFinding, records: readonly WatchRecord[], today: IsoDate): RungDecision {
  const ordered = CHANGE_ORDER.flatMap((kind) => records.filter((r) => r.kind === kind));
  for (const record of ordered) {
    if (!applies(finding, record)) continue;
    const reason = proposalReason(finding, record, today);
    const to = CHANGE_RUNG[record.kind];
    if (reason !== null) {
      return {
        action: "proposal",
        proposal: {
          finding_id: finding.id, kind: record.kind, to, date: record.date, url: record.url,
          note: proposalNote(record.kind, reason),
        },
      };
    }
    const publisher = record.publisher!;
    const date = record.date!;
    return {
      action: "change",
      change: {
        finding_id: finding.id, kind: record.kind, from: finding.rung, to, date, doi: record.doi,
        title: record.title!, publisher, note: noteFor(record.kind, publisher, date),
      },
    };
  }
  return { action: "none" };
}

/** The route a script change's entry carries (SPEC §5.8): a journal version of a preprint is `peer_review`; a retraction and an expression of concern are null. */
export const CHANGE_ROUTE: Readonly<Record<ChangeKind, RungRoute | null>> = {
  retraction: null,
  expression_of_concern: null,
  journal_version: "peer_review",
};

/**
 * The rung entry a script change writes into `rung_history`: dated by the record, recorded by the edition, citing the source the change
 * added. From R1 it carries `route` (`CHANGE_ROUTE`) and `checks` [] as every entry publish writes does (`WrittenRungEntry`, SPEC §4.3).
 */
export function scriptRungEntry(change: ScriptChange, sourceId: string, recorded: IsoDate): WrittenRungEntry {
  return {
    rung: change.to, date: change.date, recorded, source_id: sourceId, route: CHANGE_ROUTE[change.kind], checks: [],
    by: "script", note: change.note,
  };
}

/** The brief's `rung_changes` entry for a script change (§4.5). */
export function scriptRungChange(change: ScriptChange): RungChange {
  return { finding_id: change.finding_id, from: change.from, to: change.to, date: change.date, by: "script" };
}
