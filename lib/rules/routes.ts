// What each route needs, as the validator judges it (SPEC §4.12 "RUNG_EVIDENCE's routes and needs"): the rung entries that carry a
// `route`. An entry without the key is an older record and is judged by today's table (`RUNG_EVIDENCE_V04`, lib/rungs.ts), which
// lib/rules/ladder-ai.ts keeps. The table of kinds and needs is lib/rungs.ts `RUNG_EVIDENCE`; this file computes the facts a need
// reads from the record, the `checkers.json` entries and the entry's dates, never from a page, and words what is unmet.
//
// What it judges for one entry (each as its own issue, all coded RUNG_EVIDENCE):
//   route      null exactly off Checked and Confirmed, else one of the rung's routes (`routeFitsRung()`)
//   note       a `rerun`, `experts` or `two_routes` entry has a note that says what the outside party did
//   checks     an `experts` entry, a `two_routes` entry citing a post and a Disputed entry citing a post hold at least 2 counted posts of
//              two persons and two affiliations, one of them the entry's own source, none repeated, the entry citing the latest-dated and
//              dated no earlier than each; every other entry holds none
//   source     the cited source has a kind the route takes and meets each need (outside, two_experts, accepted, open, second_route, and
//              today's setback, lists_rung, independent, trial; `independent` widened)
// The comparisons of names and affiliations and the `checkers.json` lookups run on the entries being published (`RungView.publishing`)
// and count as met on any other entry (SPEC §4.12 "Other conditions"), as `lists_rung` does today (§4.12 "Stored records"). A name or a
// URL that a stored `removed` correction rewrote is not compared (§4.12 "Removed text").
//
// New for this project.

import { checkerFor, checkerRungsFor, checkersFor } from "../primary";
import {
  evidenceFits, evidenceKinds, independenceClash, legacyRoute, nameKey, routeFitsRung, RUNG_EVIDENCE, sameName,
  type EvidenceNeed, type IndependenceClash, type RouteFacts, type RouteFinding,
} from "../rungs";
import { ID_PATTERNS, type IsoDate } from "../schema/common";
import { normalizeUrl } from "../urls";
import { CHECKED_ROUTES, COUNTED_RUNGS, RUNG_INFO, RUNG_ROUTE_INFO, SOURCE_KIND_INFO, routesOfRung, type CountedRung, type FindingKind, type Rung, type RungRoute, type SourceKind } from "../vocab";
import { draftRungEntries, extendPath, resolveSource } from "./shared";
import { error, type RuleInput, type ValidationIssue } from "./types";
import type { FindingView, RungView, SourceView } from "./views";

// ── What the evidence rules share ────────────────────────────────────────────────────────────────

const quote = (text: string): string => `"${text}"`;

/** "a", "a or b", "a, b or c". */
export function orList(items: readonly string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

export const kindName = (kind: SourceKind): string => SOURCE_KIND_INFO[kind].en.toLowerCase();
export const rungName = (rung: Rung): string => RUNG_INFO[rung].en;
const routeName = (route: RungRoute): string => RUNG_ROUTE_INFO[route].en;

/**
 * True when a stored `removed` correction rewrote the string at `place` of the finding's record (a correction's dotted form,
 * `sources.0.url`): a rule that reads such a value from the view leaves it out (SPEC §4.12 "Removed text"), so a removal never
 * makes a stored finding fail a rule it passed.
 */
export const gone = (finding: FindingView, place: string): boolean => finding.removed.has(place);

/** `gone()` for one field of a cited source: an `s` id sits in the finding's own list, a `b` id in the brief's (`resolveSource()`). */
export function sourceGone(input: RuleInput, owner: FindingView, source: SourceView, field: "url" | "publisher" | "affiliation"): boolean {
  const removed = ID_PATTERNS.briefSource.test(source.id) ? input.views.brief.removed : owner.removed;
  return removed.has(`sources.${source.index}.${field}`);
}

/**
 * The entries of `finding` ahead of `entry`, oldest first: those before it in its own history, and for a stored finding in a draft
 * its stored history then the draft's earlier entries (`draftRungEntries()`).
 */
export function entriesBefore(input: RuleInput, finding: FindingView, entry: RungView): RungView[] {
  if (input.mode === "draft" && finding.origin === "stored") {
    const added = draftRungEntries(input.views, finding.key);
    return [...(finding.rung_history ?? []), ...added.slice(0, Math.max(0, added.indexOf(entry)))];
  }
  return (finding.rung_history ?? []).filter((e) => e.index < entry.index);
}

/** The rungs below Confirmed on the ladder: an entry at one of them cites the original claim's own evidence. */
const BELOW_CONFIRMED: readonly Rung[] = ["claimed", "preprint", "checked"];

/**
 * The earlier entry below Confirmed (Claimed, Preprint or Checked) that cites the same source as `entry`, or null. That source
 * is the original claim's own evidence, so citing it again is no confirmation from a team other than the authors, whoever else the
 * finding lists (SPEC §4.12 RUNG_EVIDENCE: the publisher and `who` "differ from the original's").
 */
export function originalCitation(input: RuleInput, finding: FindingView, entry: RungView): RungView | null {
  return entriesBefore(input, finding, entry).find((e) => e.source_id === entry.source_id && BELOW_CONFIRMED.includes(e.rung)) ?? null;
}

/** The finding's `who` names, leaving out one a removal rewrote. */
const whoNames = (finding: FindingView): string[] => (finding.who ?? []).filter((w) => !gone(finding, `who.${w.index}.name`)).map((w) => w.name);

// ── The facts a route's needs read ───────────────────────────────────────────────────────────────

/** What every fact of one entry reads: the run, the finding, the entry, the source it cites and whether the name and `checkers.json` tests run. */
interface Ctx {
  readonly input: RuleInput;
  readonly finding: FindingView;
  readonly entry: RungView;
  readonly source: SourceView;
  readonly recorded: IsoDate;
  /** True for an entry being published (always in a draft): the tests that read `checkers.json` and compare names run (SPEC §4.12 "Other conditions"). */
  readonly lookups: boolean;
}

/** True when the source is not the finding's own team (`outside`): a post's person and affiliation, or a checker's name, are none of the finding's `who` names. */
function isOutside(c: Ctx, source: SourceView): boolean {
  if (!c.lookups) return true;
  const team = whoNames(c.finding);
  if (source.kind === "checker") {
    if (sourceGone(c.input, c.finding, source, "url")) return true;
    const checker = checkerFor(source.url, c.input.config);
    return checker === null || !team.some((name) => sameName(name, checker.name));
  }
  const names: string[] = [];
  if (!sourceGone(c.input, c.finding, source, "publisher")) names.push(source.publisher);
  if (source.affiliation !== null && !sourceGone(c.input, c.finding, source, "affiliation")) names.push(source.affiliation);
  return !names.some((n) => team.some((t) => sameName(t, n)));
}

/** The `released` URLs the finding holds at the entry: its record's, and in a draft those its returning entries add. */
function releasedUrls(c: Ctx): string[] {
  const own = c.finding.artefacts?.released ?? [];
  const added = c.input.mode === "draft" ? c.input.views.brief.returning.filter((r) => r.finding_id === c.finding.key).flatMap((r) => r.released) : [];
  return [...own, ...added];
}

/**
 * `open`: the finding is Open on the entry's `recorded` date (`isOpen()`, lib/items.ts: released code, data or weights, or a Lean file;
 * never a PDB deposit). A released URL counts from the date the finding's own source at that URL was added. A finding whose artefacts the run
 * does not show counts as Open, as every rule leaves what it cannot know.
 */
function openFact(c: Ctx): boolean {
  const artefacts = c.finding.artefacts;
  if (artefacts === null) return true;
  if (artefacts.lean.length > 0) return true;
  return releasedUrls(c).some((url) => {
    const own = (c.finding.sources ?? []).find((s) => normalizeUrl(s.url) === normalizeUrl(url));
    return own === undefined || own.added === null || own.added <= c.recorded;
  });
}

/**
 * The rungs the `checkers.json` entries of route `curator` that list `url` can give, in `COUNTED_RUNGS` order; null when none lists it. An
 * entry whose route is `machine_proof` (the Lean mathlib repository and its documentation) is left out: a page of it is no curator's record,
 * so a commit, a branch or a file of an unmerged pull request there never shows Checked as one (SPEC §4.12 `curator`, `accepted`).
 */
function curatorRungsFor(url: string, config: RuleInput["config"]): CountedRung[] | null {
  const found = checkersFor(url, config).filter((e) => e.route !== "machine_proof");
  if (found.length === 0) return null;
  return COUNTED_RUNGS.filter((r) => found.some((e) => e.rungs.includes(r)));
}

/** True for a mathlib repository URL on the `master` branch, `/blob/master/` or `/tree/master/` after `/leanprover-community/mathlib4` (SPEC §4.12 `accepted`). */
export function isMathlibMasterPath(url: string): boolean {
  let path: string;
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    return false;
  }
  const base = "/leanprover-community/mathlib4";
  return path.startsWith(`${base}/blob/master/`) || path.startsWith(`${base}/tree/master/`);
}

/**
 * `accepted` (SPEC §4.12): the proof was accepted outside the team. Any one of: the cited URL is a `lean-mathlib-docs` page, or a
 * `lean-mathlib-repo` URL on the `master` branch; the finding holds, by the entry's `recorded` date, a `checker` source that lists Checked
 * and meets `outside` (a curator recorded it); or it holds a `post` that meets `outside`. A pull request, an issue or another branch never
 * meets the first, merged or not (a `deny_paths` entry lists no entry for the first two).
 */
function acceptedFact(c: Ctx): boolean {
  if (!c.lookups) return true;
  if (sourceGone(c.input, c.finding, c.source, "url")) return true;
  const checker = checkerFor(c.source.url, c.input.config);
  if (checker !== null && (checker.id === "lean-mathlib-docs" || (checker.id === "lean-mathlib-repo" && isMathlibMasterPath(c.source.url)))) return true;
  const held = [...(c.finding.sources ?? []), c.source].filter((s, i, all) => all.findIndex((o) => o.id === s.id) === i)
    .filter((s) => s.added === null || s.added <= c.recorded);
  return held.some((s) => {
    if (s.kind === "post") return isOutside(c, s);
    if (s.kind !== "checker" || sourceGone(c.input, c.finding, s, "url")) return false;
    // A curator's record: a mathlib page is no curator's, so its master path and its documentation are judged above and no other mathlib page counts here.
    return (curatorRungsFor(s.url, c.input.config) ?? []).includes("checked") && isOutside(c, s);
  });
}

// ── `independent`, widened ───────────────────────────────────────────────────────────────────────

/** Why the source is not independent: today's clashes, the finding's own released repository, or a post that fails `outside`. */
type Clash = IndependenceClash | { readonly by: "released"; readonly url: string } | { readonly by: "outside" };

interface Independence {
  readonly met: boolean;
  /** The earlier entry below Confirmed that cites the same source: the original's own. */
  readonly own: RungView | null;
  readonly clash: Clash | null;
}

/** The kinds compared as a paper is: a journal, arXiv, GitHub, Zenodo or Hugging Face names no team in its publisher (SPEC §4.12 `independent`, widened). */
const PAPER_LIKE: readonly SourceKind[] = ["paper", "preprint", "dataset"];

/** True when `url` is a released repository's URL or lies under it. */
function underReleased(url: string, released: readonly string[]): string | null {
  const key = normalizeUrl(url);
  return released.map(normalizeUrl).find((r) => key === r || key.startsWith(`${r.replace(/\/$/, "")}/`)) ?? null;
}

/**
 * `independent` (SPEC §4.12): the source is from a team other than the original's. A paper, preprint or dataset names no team in its
 * publisher, so each is compared as a paper is: the publisher is no name in `who`, it is not the source an earlier entry below Confirmed
 * cites, its URL and DOI are not another source's the finding held when the entry was recorded, and for a repository it does not lie
 * under the finding's own released repository. A post meets it when it meets `outside`. Every other kind keeps today's test against the other
 * sources' publishers.
 */
function independence(c: Ctx): Independence {
  const { input, finding, entry, source } = c;
  const own = originalCitation(input, finding, entry);
  if (source.kind === "post") {
    const met = isOutside(c, source);
    return { met, own: null, clash: met ? null : { by: "outside" } };
  }
  if (sourceGone(input, finding, source, "publisher")) return { met: true, own: null, clash: null };
  const original = (finding.sources ?? []).filter((s) =>
    s.id !== source.id && s.kind !== "reaction" && (s.added === null || s.added <= c.recorded) && !gone(finding, `sources.${s.index}.publisher`));
  const sources = original.filter((s) => !gone(finding, `sources.${s.index}.url`)).map((s) => ({ id: s.id, url: s.url, doi: s.doi }));
  const urlGone = sourceGone(input, finding, source, "url");
  let clash: Clash | null = own !== null ? null : independenceClash(
    source.publisher, PAPER_LIKE.includes(source.kind) ? "paper" : source.kind,
    { publishers: original.map((s) => s.publisher), who: whoNames(finding), sources },
    urlGone ? undefined : { url: source.url, doi: source.doi },
  );
  if (clash === null && own === null && source.kind === "dataset" && !urlGone && c.lookups) {
    const released = underReleased(source.url, releasedUrls(c));
    if (released !== null) clash = { by: "released", url: released };
  }
  return { met: own === null && clash === null, own, clash };
}

// ── `checks` and `two_experts` ───────────────────────────────────────────────────────────────────

/** One problem of an entry's `checks`: where, and what is wrong. */
interface CheckProblem {
  readonly path: string;
  readonly message: string;
}

/** True for the entries that must carry `checks`: `experts`, a `two_routes` entry citing a post, and a Disputed entry citing a post (SPEC §4.12 "Other conditions"). */
function needsChecks(entry: RungView, source: SourceView | null): boolean {
  if (entry.route === "experts") return true;
  if (source === null) return false;
  return source.kind === "post" && (entry.route === "two_routes" || entry.rung === "disputed");
}

/**
 * What is wrong with an entry's `checks` (SPEC §4.3 "`checks`", `two_experts`): fewer than 2; a check that names no post of the finding,
 * a post repeated, the entry's own source missing; the posts' persons and affiliations (fewer than 2 different of each, one that is the
 * team's own); a post added after the entry's `recorded` date; the entry not citing the latest-dated post, or dated before one's
 * `published_at`. The comparisons of names run on `lookups` only. Empty when the checks stand.
 */
function checkProblems(c: Ctx): CheckProblem[] {
  const { input, finding, entry } = c;
  const out: CheckProblem[] = [];
  const at = (i: number): string => extendPath(entry.where, "checks", i, "source_id");
  if (entry.checks.length < 2) {
    out.push({ path: extendPath(entry.where, "checks"), message: `The entry has ${entry.checks.length === 0 ? "no checks" : "1 check"}; it needs at least 2, each a counted post of the finding.` });
  }
  const counted: { source: SourceView; index: number }[] = [];
  const seen = new Set<string>();
  entry.checks.forEach((check, i) => {
    if (seen.has(check.source_id)) {
      out.push({ path: at(i), message: `${check.source_id} is counted twice. Each check names a different post.` });
      return;
    }
    seen.add(check.source_id);
    const { source } = resolveSource(input.views, finding, check.source_id);
    if (source === null) return; // an id its container lacks is SOURCE_IDS's
    if (source.kind !== "post") {
      out.push({ path: at(i), message: `${check.source_id} is a ${kindName(source.kind)}, not a post. Only a researcher's post is counted.` });
      return;
    }
    counted.push({ source, index: i });
  });
  if (entry.checks.length > 0 && !entry.checks.some((x) => x.source_id === entry.source_id)) {
    out.push({ path: extendPath(entry.where, "checks"), message: `The entry cites ${entry.source_id}, which is none of its checks. One of the counted posts is the entry's own source.` });
  }
  for (const { source, index } of counted) {
    if (source.added !== null && source.added > c.recorded) {
      out.push({ path: at(index), message: `${source.id} was added on ${source.added}, after the entry was recorded on ${c.recorded}. A check counts only a post the finding already held.` });
    }
  }
  if (c.lookups) {
    for (const { source, index } of counted) {
      if (!isOutside(c, source)) {
        out.push({ path: at(index), message: `${source.id} is by ${quote(source.publisher)}${source.affiliation === null ? "" : ` of ${quote(source.affiliation)}`}, a name in the finding's who. A check comes from outside the team.` });
      }
    }
    const persons = new Set(counted.filter(({ source }) => !sourceGone(input, finding, source, "publisher")).map(({ source }) => nameKey(source.publisher)));
    const affiliations = new Set(counted.filter(({ source }) => source.affiliation !== null && !sourceGone(input, finding, source, "affiliation")).map(({ source }) => nameKey(source.affiliation!)));
    const removed = counted.some(({ source }) => sourceGone(input, finding, source, "publisher") || sourceGone(input, finding, source, "affiliation"));
    if (counted.length >= 2 && !removed && persons.size < 2) {
      out.push({ path: extendPath(entry.where, "checks"), message: `The counted posts are by ${persons.size === 1 ? "one person" : "no one"}; the checks name at least 2 different persons.` });
    }
    if (counted.length >= 2 && !removed && affiliations.size < 2) {
      out.push({ path: extendPath(entry.where, "checks"), message: `The counted posts come from ${affiliations.size === 1 ? "one affiliation" : "no affiliation"}; the checks name at least 2 different affiliations.` });
    }
  }
  const dated = counted.filter(({ source }) => source.published_at !== null);
  for (const { source, index } of counted) {
    if (source.published_at === null) out.push({ path: at(index), message: `${source.id} has no published_at, so the order of the checks cannot be read.` });
  }
  if (dated.length > 0 && counted.length === dated.length) {
    const latest = dated.map(({ source }) => source.published_at!).reduce((a, b) => (a >= b ? a : b));
    const own = counted.find(({ source }) => source.id === entry.source_id);
    if (own !== undefined && own.source.published_at !== latest) {
      out.push({ path: extendPath(entry.where, "source_id"), message: `The entry cites ${entry.source_id}, dated ${own.source.published_at}, but the latest of its checks is dated ${latest}. The entry cites the latest-dated of its counted posts.` });
    }
    for (const { source } of dated) {
      if (entry.date < source.published_at!) {
        out.push({ path: extendPath(entry.where, "date"), message: `The entry is dated ${entry.date}, before ${source.id}'s published_at ${source.published_at}. The check exists only once the second expert has spoken.` });
      }
    }
  }
  return out;
}

// ── `second_route` ───────────────────────────────────────────────────────────────────────────────

/** The route of an earlier entry as `routeOf()` reads it: the stored `route` when it has the key, else `legacyRoute()` over what the view shows of the record. */
function routeOfEarlier(c: Ctx, earlier: RungView): RungRoute | null {
  if (earlier.route !== undefined) return earlier.route;
  const { input, finding } = c;
  const facts = finding.published;
  const record = {
    id: finding.key, field: facts.field ?? "biology", subfield: facts.subfield ?? "", kind: facts.kind ?? "result",
    significance: facts.significance ?? "notable", ai: { role: facts.role ?? "none", confidence: facts.confidence },
    sources: (finding.sources ?? []).map((s) => ({ id: s.id, kind: s.kind, url: s.url })),
    artefacts: { trial: finding.artefacts?.trial ?? [] },
  } as unknown as RouteFinding;
  return legacyRoute(
    { rung: earlier.rung, recorded: earlier.recorded ?? input.date, source_id: earlier.source_id, route: undefined },
    record, input.filing, input.config.checkers.checkers,
  );
}

/**
 * `second_route` (SPEC §4.12): the history holds an earlier Checked entry with a route, the cited source, judged on its own, fits a
 * different Checked route (it would meet that route's kinds and needs), and it is independent of the earlier entry's source. Two
 * posts that already made an earlier entry `experts` do not count again. `facts` are the entry's, with `second_route` unset.
 */
function secondRouteFact(c: Ctx, facts: RouteFacts): boolean {
  const { input, finding, source } = c;
  for (const earlier of entriesBefore(input, finding, c.entry).filter((e) => e.rung === "checked")) {
    const first = routeOfEarlier(c, earlier);
    if (first === null) continue;
    if (first === "experts" && earlier.checks.some((x) => x.source_id === source.id)) continue;
    const before = resolveSource(input.views, finding, earlier.source_id).source;
    if (before === null) continue;
    // The independent test, with the earlier source in place of the original (a post: it must meet `outside`).
    const apart = (() => {
      if (source.id === before.id) return false;
      if (source.kind === "post") return isOutside(c, source);
      if (!c.lookups) return true;
      if (sourceGone(input, finding, source, "publisher") || sourceGone(input, finding, before, "publisher")) return true;
      const kind = PAPER_LIKE.includes(source.kind) ? "paper" : source.kind;
      const original = { publishers: [before.publisher], who: whoNames(finding), sources: [{ id: before.id, url: before.url, doi: before.doi }] };
      return independenceClash(source.publisher, kind, original, sourceGone(input, finding, source, "url") ? undefined : { url: source.url, doi: source.doi }) === null;
    })();
    if (!apart) continue;
    // `lists_rung` reads the checker's rungs against the rung asked, which here is Checked.
    const as = { ...facts, second_route: false, checkerRungs: c.lookups ? facts.checkerRungs : ["checked" as Rung] };
    // the `curator` route reads the entries of route `curator` alone, whichever route the entry itself has
    const asCurator = c.lookups && !sourceGone(input, finding, source, "url") ? { ...as, checkerRungs: curatorRungsFor(source.url, input.config) } : as;
    if (CHECKED_ROUTES.some((route) => route !== first && evidenceFits("checked", route, source.kind, route === "curator" ? asCurator : as))) return true;
  }
  return false;
}

// ── The facts of one entry ───────────────────────────────────────────────────────────────────────

interface Computed {
  readonly facts: RouteFacts;
  readonly kind: FindingKind | null;
  readonly independence: Independence;
  readonly checks: readonly CheckProblem[];
}

function computeFacts(c: Ctx): Computed {
  const { input, finding, entry, source } = c;
  const kind = finding.filedOn(c.recorded).kind;
  const urlGone = sourceGone(input, finding, source, "url");
  const indep = independence(c);
  const checks = entry.checks.length > 0 || needsChecks(entry, source) ? checkProblems(c) : [];
  const base: RouteFacts = {
    setback: kind === null || kind === "setback",
    // A removed URL is not an address to look up: the need counts as met. An entry not being published reads no list, as today.
    checkerRungs: c.lookups && !urlGone ? (entry.route === "curator" ? curatorRungsFor(source.url, input.config) : checkerRungsFor(source.url, input.config)) : [entry.rung],
    independent: indep.met,
    trial: finding.artefacts === null || finding.artefacts.trial.length > 0,
    outside: isOutside(c, source),
    two_experts: entry.checks.length >= 2 && checks.length === 0,
    accepted: acceptedFact(c),
    open: openFact(c),
    second_route: false,
  };
  return { facts: { ...base, second_route: entry.rung === "confirmed" && entry.route === "two_routes" ? secondRouteFact(c, base) : false }, kind, independence: indep, checks };
}

// ── The messages ─────────────────────────────────────────────────────────────────────────────────

/** What a need asks, worded for the message. */
function needText(need: EvidenceNeed, kind: SourceKind): string {
  switch (need) {
    case "setback":
      return "for a setback";
    case "lists_rung":
      return "that config/checkers.json lists for that rung";
    case "independent":
      return PAPER_LIKE.includes(kind)
        ? "from a team other than the authors: its publisher is no name in the finding's who, it is not a source the finding already cites, and it is no part of the finding's own released repository"
        : kind === "post"
          ? "from a researcher outside the finding's own team"
          : "from a team other than the authors: its publisher and the finding's who differ from the original's";
    case "trial":
      return "that reports a trial endpoint met, on a finding that names a trial in artefacts.trial";
    case "outside":
      return "from outside the finding's own team: no name in its who is the person, the person's affiliation or the checker";
    case "two_experts":
      return "backed by the entry's checks: two outside posts of two persons and two affiliations, the entry citing the latest";
    case "accepted":
      return "accepted outside the team: a mathlib page or master path, a curator's record or an outside post";
    case "open":
      return "of a finding that is Open (released code, data or weights, or a Lean file)";
    case "second_route":
      return "that is a second, different Checked route from a different party than an earlier Checked entry";
  }
}

/** Why a need is unmet, worded for the message; "" when it is met. The verdict is `evidenceFits()`'s, never this. */
function unmetReason(need: EvidenceNeed, c: Ctx, r: Computed): string {
  const { source } = c;
  switch (need) {
    case "setback":
      return r.facts.setback ? "" : `the finding is filed as a ${r.kind === null ? "setback" : r.kind.replace("_", " ")}, not a setback`;
    case "lists_rung": {
      if (r.facts.checkerRungs !== null && r.facts.checkerRungs.includes(c.entry.rung)) return "";
      const own = c.entry.route === "curator" ? checkerFor(source.url, c.input.config) : null;
      return own?.route === "machine_proof"
        ? `${source.url} is a page of ${own.name}, which shows Checked by a machine proof and is no curator's record`
        : `no config/checkers.json entry lists ${source.url} for ${rungName(c.entry.rung)}`;
    }
    case "independent": {
      if (r.facts.independent) return "";
      const { own, clash } = r.independence;
      if (own !== null) return `${source.id} is also the source of the earlier ${rungName(own.rung)} entry, so it is the original's own`;
      if (clash?.by === "same_paper") return `${source.id} is the same paper as ${clash.id}, a source the finding already has, so it is the original's own`;
      if (clash?.by === "released") return `${source.id} lies under ${clash.url}, the finding's own released repository`;
      if (clash?.by === "outside") return `${quote(source.publisher)} is a name in the finding's who`;
      if (clash?.by === "who") return `${quote(clash.name)} is a who name of the finding`;
      return `${quote(source.publisher)} is the publisher of another source or a who name of the finding`;
    }
    case "trial":
      return r.facts.trial ? "" : "the finding names no trial in artefacts.trial";
    case "outside":
      return r.facts.outside ? "" : source.kind === "checker"
        ? `${source.id}'s checker is a name in the finding's who`
        : `${quote(source.publisher)}${source.affiliation === null ? "" : ` or ${quote(source.affiliation)}`} is a name in the finding's who`;
    case "two_experts":
      return r.facts.two_experts ? "" : "its checks do not show two outside experts (see the checks)";
    case "accepted":
      return r.facts.accepted ? "" : `${source.id} is no mathlib documentation page or master path, and the finding holds no outside curator's record or outside post that accepts the proof`;
    case "open":
      return r.facts.open ? "" : "the finding is not Open (it lists no released code, data or weights and no Lean file)";
    case "second_route":
      return r.facts.second_route ? "" : "no earlier Checked entry has a different route and a different party from this source";
  }
}

// ── The entry's issues ───────────────────────────────────────────────────────────────────────────

/** The routes that an entry at `rung` may carry, for a message. */
const routesText = (rung: Rung): string => {
  const routes = routesOfRung(rung);
  return routes.length === 0 ? "null" : orList(routes.map((r) => `"${r}"`));
};

/** The routes that need a note saying what the outside party did (SPEC §4.12 "Other conditions"). */
const NOTE_ROUTES: readonly RungRoute[] = ["rerun", "experts", "two_routes"];

/**
 * The RUNG_EVIDENCE issues of one entry that has a `route` (SPEC §4.3): the route against the rung, the note, the checks, and the cited
 * source against the table row of the route. One issue for each thing wrong.
 */
export function routeEvidenceIssues(input: RuleInput, finding: FindingView, entry: RungView): ValidationIssue[] {
  const route = entry.route;
  if (route === undefined) return [];
  const out: ValidationIssue[] = [];
  const rung = rungName(entry.rung);
  const routePath = extendPath(entry.where, "route");
  if (!routeFitsRung(entry.rung, route)) {
    out.push(error(
      "RUNG_EVIDENCE", routePath,
      `The ${rung} entry has route ${route === null ? "null" : quote(route)}. A ${rung} entry's route is ${routesText(entry.rung)}${routesOfRung(entry.rung).length === 0 ? ": only Checked and Confirmed entries have one" : ""}.`,
      routesOfRung(entry.rung).length === 0 ? "Set route to null." : `Set route to the one that says how the finding reached ${rung}: ${routesText(entry.rung)}.`,
    ));
    return out;
  }
  const found = resolveSource(input.views, finding, entry.source_id).source;
  const c: Ctx | null = found === null ? null : {
    input, finding, entry, source: found, recorded: entry.recorded ?? input.date, lookups: entry.publishing,
  };
  if (route !== null && NOTE_ROUTES.includes(route) && (entry.note === null || entry.note.en.trim() === "")) {
    out.push(error(
      "RUNG_EVIDENCE", extendPath(entry.where, "note"),
      `The ${rung} entry by ${routeName(route)} has no note. An entry on this route says what the outside party did.`,
      'Write a note of at most 25 words, such as "Reran the released code and matched the reported accuracy."',
    ));
  }
  // An id its container lacks is SOURCE_IDS's, and a container the context does not show cannot be read.
  if (c === null) {
    if (route === "experts" && entry.checks.length === 0) {
      out.push(error("RUNG_EVIDENCE", extendPath(entry.where, "checks"), "An outside experts entry has no checks. It needs at least 2, each a counted post of the finding.", "List the counted posts in checks, each with a quote of the author's words of checking."));
    }
    return out;
  }
  const source = c.source;
  const done = computeFacts(c);
  if (needsChecks(entry, source)) {
    for (const p of done.checks) out.push(error("RUNG_EVIDENCE", p.path, `The ${rung} entry's checks: ${p.message}`, "Count at least 2 outside posts of different persons and affiliations, one of them the entry's own source, and cite the latest-dated; date the entry on or after each post."));
  } else if (entry.checks.length > 0) {
    out.push(error(
      "RUNG_EVIDENCE", extendPath(entry.where, "checks"),
      `The ${rung} entry${route === null ? "" : ` by ${routeName(route)}`} has ${entry.checks.length} ${entry.checks.length === 1 ? "check" : "checks"}. Only an outside experts entry, a two outside checks entry that cites a post and a Disputed entry that cites a post carry checks.`,
      "Set checks to [].",
    ));
  }
  if (evidenceFits(entry.rung, route, source.kind, done.facts)) return out;
  // The need that checks already explained is not reported a second time.
  const rows = RUNG_EVIDENCE[entry.rung].filter((r) => r.route === route && r.kind === source.kind);
  const unmet = rows.map((r) => r.needs.map((n) => unmetReason(n, c, done)).filter((t) => t !== ""));
  if (rows.length > 0 && done.checks.length > 0 && needsChecks(entry, source) && unmet.every((u) => u.every((t) => t.endsWith("(see the checks)")))) return out;
  const how = route === null ? rung : `${rung} by ${routeName(route)}`;
  const cited = `The ${rung} entry cites ${source.id}, a ${kindName(source.kind)} from ${quote(source.publisher)}`;
  const kinds = evidenceKinds(entry.rung, route);
  let why: string;
  if (rows.length === 0) {
    why = `A ${kindName(source.kind)} cannot show ${how}; it takes ${orList(kinds.map(kindName))}.${source.kind === "post" && (entry.rung === "claimed" || entry.rung === "preprint")
      ? " A post never supports Claimed or Preprint: a result announced only in its maker's post waits for a record." : ""}`;
  } else {
    why = `A ${kindName(source.kind)} shows ${how} only ${rows.map((r) => (r.needs.length === 0 ? "as is" : r.needs.map((n) => needText(n, r.kind)).join(", "))).join(" or ")}, and here ${
      unmet.map((u) => orList(u)).join(", or ")}.`;
  }
  out.push(error(
    "RUNG_EVIDENCE", extendPath(entry.where, "source_id"), `${cited}. ${why}`,
    `Cite a source of a kind that fits ${how} (${orList(kinds.map(kindName))}), or give the entry the route its source shows.`,
  ));
  return out;
}
