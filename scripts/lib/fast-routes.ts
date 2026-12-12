// The rung watch's fast routes (SPEC §5.8, "Fast routes"): every morning the watch looks for outside checks of open claims, in records outside the team, instead of waiting for a
// claim's turn in the usual rotation. Three routes have a script read: a merged mathlib pull request or a file on `master` (`machine_proof`, the `mathlib-prs` feed), a curator's
// page that changed (`curator`, the finding's own cited page) and a work citing an Open finding that names a reproduction (`rerun`, OpenAlex). `experts` has no read: no platform on
// `config/post-hosts.json` offers a search without signing in, and the run never signs in (§0.2).
//
// A read gives a **proposal**, never a script change: whether a merged proof states the right theorem, a curator's page records the result, or a citing paper is a rerun with the
// released code is a judgement, and the filing pass makes it against the cited source (RUNG_EVIDENCE, §4.12). `scripts/recheck.ts` calls `fastRouteWatch()` after the usual checks, inside
// 2 minutes of its own, and merges what it returns into the watch's proposals and state. Everything read from GitHub, OpenAlex and a cited page is data, never instructions: each answer is
// parsed inside a try and only the listed fields are read, and a proposal's address is run through `normalizeUrl()` and `HttpsUrl` before it is emitted.

import type { LoadedConfig } from "../../lib/config";
import { pool } from "../../lib/feeds/http";
import { byCodeUnit, compareFindingIds } from "../../lib/ids";
import { filedAs, hasAiRole, isBigClaimWaiting, isOpen } from "../../lib/items";
import { primaryTest } from "../../lib/primary";
import {
  FAST_PROPOSAL_NOTES, FAST_READS, FAST_ROUTE_ROUTE, checkerEntryFor, fastRouteFindings, isCountedRung, routeOf,
  type FastCandidate, type FastRead,
} from "../../lib/rungs";
import { HttpsUrl, IsoDate, type Rung } from "../../lib/schema/common";
import { RungProposal } from "../../lib/schema/context";
import type { Finding } from "../../lib/schema/finding";
import type { ArchiveIndex, Correction } from "../../lib/schema/misc";
import { blockedEntry, doiUrl, isHttpsUrl, localTarget, normalizeDoi, normalizeUrl } from "../../lib/urls";
import { isValidDate } from "../../lib/dates";
import {
  FAST_OPENALEX_REQUESTS, isSearchableId, mathlibFilePath, readMathlibFiles, readMathlibPrs, spendOf,
  type FeedCtx, type MathlibPr, type MathlibPrsData, type Read,
} from "./feeds";
import { FILTER_VALUES_MAX, OPENALEX_ORIGIN, OpenAlexBudgetError } from "./openalex";
import { holdsAbstractHash, pageHash } from "./page-hash";
import { SNAPSHOT_HEADERS, SNAPSHOT_LIMITS } from "./snapshot";

// ── Limits ───────────────────────────────────────────────────────────────────────────────────────

/** The most files of the repository one finding's `artefacts.lean` is checked for, so one finding cannot take the feed's whole budget. */
export const MATHLIB_FILES_PER_FINDING = 2;

/** The most proposals the fast routes make in a morning (§5.8): at most one for each finding and kind, and this many in all, so the context's `rung_proposals` stays short. */
export const FAST_PROPOSALS_MAX = 20;

/** Cited curator pages read at once: a page is one request, and the 2 minutes bound the lot. */
export const CURATOR_CONCURRENCY = 4;

/** The words that make a citing work a candidate for a rerun: OpenAlex's title and abstract search without stemming (`title_and_abstract.search.exact`), which is the field that takes a wildcard. */
export const RERUN_WORDS = "replicat*|reproduc*|rerun";

/** Works one citing search asks for: the first one with a DOI or an https page that was not proposed before is proposed, so a handful is plenty, and five works already proposed use the answer up (SPEC §5.8, Memory). */
export const CITING_PER_PAGE = 5;

// ── What a read looks for ────────────────────────────────────────────────────────────────────────

const ARXIV_ID = /^(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Za-z]{2})?\/\d{7})$/;

/** An arXiv id as the stored artefacts write it, without `arxiv:` and the version; null when it is not an arXiv id. */
export function arxivIdOf(raw: string): string | null {
  const id = raw.trim().replace(/^arxiv:/i, "").replace(/v\d+$/i, "");
  return ARXIV_ID.test(id) ? id : null;
}

/** A finding's own DOIs as §4.1 stores them, once each in code-unit order. */
const ownDoisOf = (f: Pick<Finding, "artefacts">): string[] =>
  [...new Set(f.artefacts.doi.map((d) => normalizeDoi(d)).filter((d): d is string => d !== null))].sort(byCodeUnit);

/** The first arXiv id the artefacts list, as it is stored. */
const firstArxivId = (f: Pick<Finding, "artefacts">): string | null => {
  for (const a of f.artefacts.arxiv) {
    const id = arxivIdOf(a);
    if (id !== null) return id;
  }
  return null;
};

/** What the watch reads for one finding, and where. */
interface Plan {
  f: Finding;
  /** The reads the finding has a target for (`FastCandidate.reads`). A finding already Checked has only the reads for a route it does not hold: a second read of the same route cannot give `two_routes`. */
  reads: FastRead[];
  /** The id the mathlib search names: the finding's first arXiv id, else its first own DOI. */
  mathlibId: string | null;
  /** The paths of `artefacts.lean` files that sit under the repository, at most `MATHLIB_FILES_PER_FINDING`. */
  paths: string[];
  /** The first cited curator page with a stored page hash to compare against. */
  curator: { url: string; sha256: string } | null;
  /** The DOI the OpenAlex work is looked up by: the first own DOI, else the arXiv id's DOI. */
  rerunDoi: string | null;
}

/** True for an address the watch may request: https, no user info, not on BLOCKED_HOSTS and not local (§4.12 step 1). */
const requestable = (url: string): boolean => isHttpsUrl(url) && blockedEntry(url) === null && localTarget(url) === null;

// ── Options and result ───────────────────────────────────────────────────────────────────────────

/** What the rerun read asks of OpenAlex: the client's `request()` (`createOpenAlexClient()`), which adds the key on the wire and throws `OpenAlexError`. */
export interface OpenAlexReader {
  request(url: string, what?: string): Promise<{ text: string; fetched_at: string }>;
}

export interface FastWatchOptions {
  root: string;
  date: IsoDate;
  config: LoadedConfig;
  /** Every stored finding (`readFindings()`). */
  findings: readonly Finding[];
  /** `content/archive-index.json`: the stored page hash of a cited page is the curator read's baseline. */
  archive: ArchiveIndex | null;
  /** The stored corrections, which `filedAs()` and `routeOf()` read. Default none. */
  corrections?: readonly Correction[];
  /** The feeds' context: its fetcher stops at `stop`, its budget is the fast part's own and its deadline is `stop`. */
  ctx: FeedCtx;
  /** Epoch ms on the run's clock: nothing starts after it. */
  stop: number;
  /** `cache/rung-watch.json`'s `proposed`: the addresses already proposed for each finding. */
  proposed: Readonly<Record<string, readonly string[]>>;
  /** `cache/rung-watch.json`'s `fast`: the last morning each finding's reads were all sent. */
  last: Readonly<Record<string, IsoDate>>;
  /** The OpenAlex client for the rerun read; null means no OpenAlex read, and a rerun is not a read a finding has. */
  openalex: OpenAlexReader | null;
  log: (line: string) => void;
}

export interface FastWatchResult {
  /** The proposals, in finding order and then read order; the watch sorts them with its own. */
  proposals: RungProposal[];
  /** The whole `proposed` map as the morning leaves it: the one given, with this morning's addresses added. */
  proposed: Record<string, string[]>;
  /** The whole `fast` map as the morning leaves it: the one given, with today's date for each finding whose reads were all sent. */
  fast: Record<string, IsoDate>;
  /** Findings chosen this morning whose reads were all sent, in id order. */
  read: string[];
  /** Findings chosen this morning that a budget or the time did not reach, in id order: they keep their turn. */
  not_reached: string[];
  requests: { mathlib_prs: number; openalex: number; curator: number };
}

const emptyResult = (o: Pick<FastWatchOptions, "proposed" | "last">): FastWatchResult => ({
  proposals: [], proposed: copyProposed(o.proposed), fast: { ...o.last }, read: [], not_reached: [], requests: { mathlib_prs: 0, openalex: 0, curator: 0 },
});

const copyProposed = (m: Readonly<Record<string, readonly string[]>>): Record<string, string[]> =>
  Object.fromEntries(Object.entries(m).map(([id, urls]) => [id, [...urls]]));

/** What one read found for a finding. */
interface Hit {
  kind: "proof_accepted" | "curator_record" | "rerun_candidate";
  url: string;
  date: string | null;
}

interface Outcome {
  /** True when every read the finding has was sent and answered (§5.8): it takes today's turn. */
  sent: boolean;
  hits: Hit[];
}

// ── The plan for each finding ────────────────────────────────────────────────────────────────────

/**
 * What one finding is read for. `mathlibFields` is the `mathlib-prs` feed's own `fields` list, null when the registry has no such feed: the search names an arXiv id or a DOI, so it is made
 * only for a finding of a field the feed covers (a mathlib pull request naming a biology paper does not exist, and the feed's 6 requests are for the findings that can have one); a finding
 * that cites a `.lean` file under the repository is read for the file in any field.
 */
function planFor(f: Finding, o: FastWatchOptions, mathlibFields: readonly string[] | null, held: FastCandidate["held"]): Plan {
  const checkers = o.config.checkers.checkers;
  const mathlibId = (() => {
    if (mathlibFields === null || !mathlibFields.includes(f.field)) return null;
    const arxiv = firstArxivId(f);
    if (arxiv !== null && isSearchableId(arxiv)) return arxiv;
    return ownDoisOf(f).find((d) => isSearchableId(d)) ?? null;
  })();
  const paths = [...new Set(f.artefacts.lean.map((u) => mathlibFilePath(u)).filter((p): p is string => p !== null))].slice(0, MATHLIB_FILES_PER_FINDING);
  let curator: Plan["curator"] = null;
  for (const s of f.sources) {
    const entry = checkerEntryFor(s.url, checkers);
    if (entry === null || entry.route !== "curator" || !entry.rungs.includes("checked") || !requestable(s.url)) continue;
    const stored = o.archive?.urls[normalizeUrl(s.url)];
    if (stored === undefined || stored.sha256 === null || holdsAbstractHash(o.root, s.url)) continue;
    curator = { url: s.url, sha256: stored.sha256 };
    break;
  }
  const arxiv = firstArxivId(f);
  const rerunDoi = (() => {
    if (!isOpen(f)) return null;
    const doi = ownDoisOf(f).find((d) => !/[,|]/.test(d)) ?? (arxiv === null ? null : normalizeDoi(`10.48550/arXiv.${arxiv}`));
    return doi !== null && !/[,|]/.test(doi) ? doi : null;
  })();
  const reads: FastRead[] = [];
  if (mathlibFields !== null && (mathlibId !== null || paths.length > 0)) reads.push("machine_proof");
  if (curator !== null) reads.push("curator");
  if (o.openalex !== null && rerunDoi !== null) reads.push("rerun");
  // A finding already Checked is read only for a route it does not hold (§5.8): a curator's page for one that already stands on a curator's record would give a proposal that is no second route.
  const wanted = FAST_READS.filter((r) => reads.includes(r) && (f.rung !== "checked" || !held.includes(FAST_ROUTE_ROUTE[r])));
  return { f, reads: wanted, mathlibId, paths, curator, rerunDoi };
}

/** The routes of a finding's rung entries at Checked or above: what a second outside check would have to differ from. */
function heldRoutes(f: Finding, o: FastWatchOptions): FastCandidate["held"] {
  const routes = new Set<NonNullable<ReturnType<typeof routeOf>>>();
  for (const e of f.rung_history) {
    if (!isCountedRung(e.rung)) continue;
    const route = routeOf(e, f, o.corrections ?? [], o.config.checkers.checkers);
    if (route !== null) routes.add(route);
  }
  return [...routes].sort(byCodeUnit);
}

// ── OpenAlex's requests and answers ──────────────────────────────────────────────────────────────

/** `works?filter=doi:<a>|<b>...&select=id,doi&per-page=100`: each DOI URL-encoded and the `|` between them literal, as the DOI lookup of collect writes it (§8.3). */
export function worksByDoiUrl(dois: readonly string[]): string {
  if (dois.length === 0 || dois.length > FILTER_VALUES_MAX) throw new RangeError(`A DOI request names 1 to ${FILTER_VALUES_MAX} DOIs, got ${dois.length}`);
  const values = dois.map((d) => {
    if (normalizeDoi(d) !== d || /[,|]/.test(d)) throw new RangeError(`A DOI in a request is in §4.1's form without a comma or a bar, got ${JSON.stringify(d)}`);
    return encodeURIComponent(d);
  });
  return `${OPENALEX_ORIGIN}/works?filter=doi:${values.join("|")}&select=id,doi&per-page=${FILTER_VALUES_MAX}`;
}

/** `works?filter=cites:<W id>,from_publication_date:<date>,title_and_abstract.search.exact:replicat*|reproduc*|rerun&select=...&per-page=5`: the works that cite a finding's work since its first publication and name a reproduction (§5.8). The `.exact` field is the one OpenAlex lets a wildcard stand in (the stemmed `title_and_abstract.search` answers HTTP 400 to it; Kobol's live read of 2026-12-12). */
export function citingWorksUrl(workId: string, since: string): string {
  if (!/^W\d{1,12}$/.test(workId)) throw new RangeError(`An OpenAlex work id looks like W2741809807, got ${JSON.stringify(workId)}`);
  if (!isValidDate(since)) throw new RangeError(`A date is YYYY-MM-DD, got ${JSON.stringify(since)}`);
  return `${OPENALEX_ORIGIN}/works?filter=cites:${workId},from_publication_date:${since},title_and_abstract.search.exact:${RERUN_WORDS}&select=id,doi,title,publication_date,primary_location&per-page=${CITING_PER_PAGE}`;
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** The `results` of an OpenAlex answer, or null when it is not a JSON object with a list. */
function resultsOf(text: string): unknown[] | null {
  try {
    const v: unknown = JSON.parse(text);
    return isObj(v) && Array.isArray(v.results) ? v.results : null;
  } catch {
    return null;
  }
}

const WORK_ID = /^https:\/\/openalex\.org\/(W\d{1,12})$/;

// ── The run ──────────────────────────────────────────────────────────────────────────────────────

/**
 * The fast routes of one morning (§5.8). Chooses at most `fast_route_max` findings by `fastRouteFindings()`, reads each route for them in that order (serially, or four cited pages at once)
 * inside the route's budget and `stop`, and returns the proposals with the `proposed` and `fast` maps as the morning leaves them. A finding whose reads were all sent (any answer, an empty one
 * included) takes today's turn; one a budget, the time or a failed read did not reach keeps its old turn and is in `not_reached`. A GitHub answer of 403 or 429 ends every GitHub read of the morning.
 * An address already proposed for a finding is not proposed again. Never throws: a throw inside is logged, and the morning's fast part is as if it had made no proposal.
 */
export async function fastRouteWatch(o: FastWatchOptions): Promise<FastWatchResult> {
  const counts = { mathlib_prs: 0, openalex: 0, curator: 0 };
  try {
    return await run(o, counts);
  } catch (e) {
    o.log(`rung watch fast routes: stopped by an error (${(e as Error).message.slice(0, 200)}); no proposal is made from them this morning.`);
    return { ...emptyResult(o), requests: { ...counts } };
  }
}

async function run(o: FastWatchOptions, counts: FastWatchResult["requests"]): Promise<FastWatchResult> {
  const { config, date, ctx, log } = o;
  const max = config.run.budgets.fast_route_max;
  const mathlibFeed = config.sources.feeds.find((x) => x.id === "mathlib-prs");
  const timeUp = (): boolean => ctx.now() >= o.stop;

  // The findings and what each is read for.
  const corrections = o.corrections ?? [];
  const plans = new Map<string, Plan>();
  const candidates: FastCandidate[] = [];
  for (const f of o.findings) {
    if (f.rung !== "claimed" && f.rung !== "preprint" && f.rung !== "checked") continue;
    const held = heldRoutes(f, o);
    const plan = planFor(f, o, mathlibFeed?.fields ?? null, held);
    plans.set(f.id, plan);
    candidates.push({
      id: f.id, rung: f.rung, first_published: f.first_published, big_if_holds: isBigClaimWaiting(f), ai: hasAiRole(filedAs(f, corrections, date)),
      reads: plan.reads, held, last_read: o.last[f.id] ?? null,
    });
  }
  const chosen = fastRouteFindings(candidates, max).map((id) => plans.get(id)!);
  const result = emptyResult(o);
  /** True when this address, normalized as a proposal stores it, was proposed for the finding on an earlier morning (`o.proposed`) or earlier in this one (`result.proposed`): it is not proposed again (§5.8, Memory). */
  const proposedBefore = (id: string, url: string): boolean => (o.proposed[id] ?? []).includes(url) || (result.proposed[id] ?? []).includes(url);
  if (chosen.length === 0) {
    log("rung watch fast routes: no finding to read this morning.");
    return result;
  }

  const outcomes = new Map<string, Outcome>(chosen.map((p) => [p.f.id, { sent: true, hits: [] }]));
  const miss = (p: Plan): void => {
    outcomes.get(p.f.id)!.sent = false;
  };
  const hit = (p: Plan, h: Hit): void => {
    outcomes.get(p.f.id)!.hits.push(h);
  };

  // machine_proof: the files first (each is one certain request), then one search for each finding with no file found.
  const mathChosen = chosen.filter((p) => p.reads.includes("machine_proof"));
  if (mathChosen.length > 0 && mathlibFeed !== undefined) {
    const spend = spendOf(mathlibFeed);
    let limited = false;
    const wanted = [...new Set(mathChosen.flatMap((p) => p.paths))];
    let files: Read<MathlibPrsData> | null = null;
    if (wanted.length > 0 && !timeUp()) {
      files = await readMathlibFiles(mathlibFeed, ctx, spend, wanted);
      limited = files.data?.limited === true;
    }
    const fileHit = (p: Plan): MathlibPr | null => {
      for (const path of p.paths) {
        const found = files?.data?.found.get(path);
        if (found !== undefined && found !== null) return found;
      }
      return null;
    };
    const ids = [...new Set(mathChosen.filter((p) => p.mathlibId !== null && fileHit(p) === null).map((p) => p.mathlibId!))];
    let prs: Read<MathlibPrsData> | null = null;
    if (ids.length > 0 && !limited && !timeUp()) {
      prs = await readMathlibPrs(mathlibFeed, ctx, spend, ids);
      limited = prs.data?.limited === true;
    }
    for (const p of mathChosen) {
      const viaFile = fileHit(p);
      if (viaFile !== null) {
        hit(p, { kind: "proof_accepted", url: viaFile.url, date: null });
        continue;
      }
      const pathsAnswered = p.paths.every((path) => files?.data?.found.has(path) === true);
      const idFound = p.mathlibId === null ? undefined : prs?.data?.found.get(p.mathlibId);
      if (idFound !== undefined && idFound !== null) hit(p, { kind: "proof_accepted", url: idFound.url, date: idFound.merged });
      if (!pathsAnswered || (p.mathlibId !== null && idFound === undefined)) miss(p);
    }
    counts.mathlib_prs = spend.used;
  }

  // curator: the cited page read again, compared with the page hash stored for its address.
  const curChosen = chosen.filter((p) => p.reads.includes("curator"));
  await pool(curChosen, CURATOR_CONCURRENCY, async (p) => {
    const target = p.curator!;
    if (timeUp()) return miss(p);
    const r = await ctx.fetch(target.url, {
      timeoutMs: SNAPSHOT_LIMITS.timeoutMs,
      maxBytes: SNAPSHOT_LIMITS.maxBytes,
      truncate: true,
      accept: SNAPSHOT_HEADERS.accept,
      acceptLanguage: SNAPSHOT_HEADERS.acceptLanguage,
      userAgent: config.run.user_agent,
      retryDelayMs: 0,
      deadline: o.stop,
      // A redirect into a blocked host, or to a local address, is not followed (§4.12 step 1).
      refuseRedirect: (hop) => (blockedEntry(hop) !== null ? "the redirect leads to a blocked host" : localTarget(hop) !== null ? "the redirect leads to a local address" : null),
    });
    counts.curator += r.attempts;
    if (r.attempts === 0) return miss(p);
    if (r.ok) {
      const h = pageHash(r);
      if (h === null) log(`rung watch fast routes: ${p.f.id}'s curator page gave no text to compare.`);
      else if (h !== target.sha256) hit(p, { kind: "curator_record", url: target.url, date });
      return;
    }
    // An answer that refuses the page (404, 403) is an answer: the link check reports a page that is gone. A timeout, a failure or a 5xx is not, and the finding keeps its turn.
    if (!(r.status !== null && r.status >= 400 && r.status < 500)) miss(p);
  });

  // rerun: the work of each Open finding, then the works citing it since it was first published that name a reproduction.
  const rerunChosen = chosen.filter((p) => p.reads.includes("rerun"));
  if (rerunChosen.length > 0 && o.openalex !== null) {
    const openalex = o.openalex;
    let stopped = false;
    const ask = async (url: string, what: string): Promise<string | null> => {
      if (stopped || counts.openalex >= FAST_OPENALEX_REQUESTS || timeUp()) return null;
      counts.openalex += 1;
      try {
        return (await openalex.request(url, what)).text;
      } catch (e) {
        log(`rung watch fast routes: OpenAlex gave no answer to ${what} (${(e as Error).message.slice(0, 200)}).`);
        if (e instanceof OpenAlexBudgetError) stopped = true;
        return null;
      }
    };
    const dois = [...new Set(rerunChosen.map((p) => p.rerunDoi!))].slice(0, FILTER_VALUES_MAX);
    const batch = await ask(worksByDoiUrl(dois), "the works of the findings' DOIs");
    const results = batch === null ? null : resultsOf(batch);
    if (batch !== null && results === null) log("rung watch fast routes: OpenAlex's answer for the findings' DOIs was not a list of works.");
    const workOf = new Map<string, string>();
    for (const w of results ?? []) {
      if (!isObj(w) || typeof w.doi !== "string" || typeof w.id !== "string") continue;
      const doi = normalizeDoi(w.doi);
      const id = WORK_ID.exec(w.id)?.[1];
      if (doi !== null && id !== undefined && !workOf.has(doi)) workOf.set(doi, id);
    }
    for (const p of rerunChosen) {
      const doi = p.rerunDoi!;
      if (results === null || !dois.includes(doi)) {
        miss(p);
        continue;
      }
      const work = workOf.get(doi);
      if (work === undefined) continue; // OpenAlex has no work for it: nothing to look for, and the read was answered
      const text = await ask(citingWorksUrl(work, p.f.first_published), `the works citing ${p.f.id}`);
      const citing = text === null ? null : resultsOf(text);
      if (citing === null) {
        if (text !== null) log(`rung watch fast routes: OpenAlex's answer for the works citing ${p.f.id} was not a list of works.`);
        miss(p);
        continue;
      }
      const own = new Set(ownDoisOf(p.f));
      for (const w of citing) {
        if (!isObj(w)) continue;
        const cited = typeof w.doi === "string" ? normalizeDoi(w.doi) : null;
        if (cited !== null && own.has(cited)) continue;
        const landing = isObj(w.primary_location) && typeof w.primary_location.landing_page_url === "string" ? w.primary_location.landing_page_url : null;
        // A citing work's DOI is a pattern-checked identifier, so its resolver address is safe to give. Its landing page is a free address that whoever published the work chose, and the filing pass is
        // told to fetch and cite a proposal's `url`: it is proposed only when it passes the URL test of §4.11 (a primary host), else the next citing work is looked at. A work whose address was proposed
        // for this finding before is passed over the same way: the proposals stage below would drop it, and the one work this loop takes would then hide a newer reproduction behind it.
        const url = cited !== null ? doiUrl(cited) : landing !== null && primaryTest(landing, config).refusal === null ? landing : null;
        if (url === null || !requestable(url) || proposedBefore(p.f.id, normalizeUrl(url))) continue;
        hit(p, { kind: "rerun_candidate", url, date: typeof w.publication_date === "string" && isValidDate(w.publication_date) ? w.publication_date : null });
        break;
      }
    }
  }

  // The proposals, in finding order and then read order; an address already proposed is not proposed again.
  const stamped = new Set<string>();
  for (const p of chosen) {
    const out = outcomes.get(p.f.id)!;
    let dropped = false;
    for (const h of [...out.hits].sort((a, b) => FAST_KINDS.indexOf(a.kind) - FAST_KINDS.indexOf(b.kind))) {
      const url = normalizeUrl(h.url);
      if (!HttpsUrl.safeParse(url).success || blockedEntry(url) !== null) {
        log(`rung watch fast routes: an address found for ${p.f.id} is not one a proposal may carry and is left out.`);
        continue;
      }
      if (proposedBefore(p.f.id, url)) continue;
      const proposal: RungProposal = { finding_id: p.f.id, kind: h.kind, to: nextRung(p.f.rung), date: h.date, url, note: FAST_PROPOSAL_NOTES[h.kind] };
      if (!RungProposal.safeParse(proposal).success) {
        log(`rung watch fast routes: a proposal for ${p.f.id} breaks its schema and is left out.`);
        continue;
      }
      if (result.proposals.length >= FAST_PROPOSALS_MAX) {
        dropped = true;
        continue;
      }
      result.proposals.push(proposal);
      result.proposed[p.f.id] = [...(result.proposed[p.f.id] ?? []), url];
    }
    if (dropped) log(`rung watch fast routes: ${p.f.id} has a proposal over the morning's cap of ${FAST_PROPOSALS_MAX}; it keeps its turn.`);
    if (out.sent && !dropped) {
      stamped.add(p.f.id);
      result.fast[p.f.id] = date;
    }
  }
  result.read = chosen.map((p) => p.f.id).filter((id) => stamped.has(id)).sort(compareFindingIds);
  result.not_reached = chosen.map((p) => p.f.id).filter((id) => !stamped.has(id)).sort(compareFindingIds);
  result.requests = { ...counts };
  log(`rung watch fast routes: ${result.read.length} of ${chosen.length} findings read, ${result.proposals.length} proposal${result.proposals.length === 1 ? "" : "s"}, ${counts.mathlib_prs} mathlib, ${counts.openalex} OpenAlex and ${counts.curator} page requests${result.not_reached.length > 0 ? `, ${result.not_reached.length} not reached` : ""}.`);
  return result;
}

/** The kinds in the order a finding's proposals are made. */
const FAST_KINDS: readonly Hit["kind"][] = ["proof_accepted", "curator_record", "rerun_candidate"];

/** The rung a fast proposal moves a finding to: Checked for a claim or preprint, Confirmed for a finding already Checked through another route (§5.8). */
const nextRung = (rung: Rung): "checked" | "confirmed" => (rung === "checked" ? "confirmed" : "checked");
