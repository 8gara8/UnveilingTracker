// The rung watch's fast routes (SPEC §5.8, "Fast routes"): scripts/lib/fast-routes.ts and its wiring into scripts/recheck.ts. Three reads look for an outside check of an open
// claim: a merged mathlib pull request or a file on `master` (`machine_proof`), a curator's page that changed (`curator`) and a work citing an Open finding that names a reproduction
// (`rerun`, OpenAlex). Each gives a proposal, never a script change. No test reaches GitHub, OpenAlex or a curator's page (tests/setup/offline.ts): every answer is a saved one from
// fixtures/recheck/{mathlib,openalex,curator}/ or is built here, through a fake fetcher or a fake OpenAlex client that records what it was asked, and time is a test clock. What the live
// services answer is the Kobol Verify's (SPEC §5.8, "Verified live (Kobol, 2026-12-12) and still to verify").

import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import type { LoadedConfig } from "../lib/config";
import { compareFindingIds } from "../lib/ids";
import { htmlText, textSha256 } from "../lib/html-text";
import { readArchiveIndex, readFindings } from "../lib/run-inputs";
import { FAST_PROPOSAL_NOTES, FAST_READS } from "../lib/rungs";
import { PROPOSAL_ORDER, RungProposal } from "../lib/schema/context";
import type { Finding } from "../lib/schema/finding";
import { normalizeUrl } from "../lib/urls";
import { fetchBudget, type FetchOptions, type FetchResult, type fetchFeed } from "../lib/feeds/http";
import { MIN, testClock, type TestClock } from "../scripts/lib/clock";
import {
  FAST_OPENALEX_REQUESTS, GITHUB_ACCEPT, MATHLIB_REPO, feedCtx, mathlibContentsUrl, mathlibMasterUrl, mathlibSearchUrl,
} from "../scripts/lib/feeds";
import {
  CITING_PER_PAGE, CURATOR_CONCURRENCY, FAST_PROPOSALS_MAX, MATHLIB_FILES_PER_FINDING, RERUN_WORDS, citingWorksUrl, fastRouteWatch, worksByDoiUrl,
  type FastWatchOptions, type FastWatchResult, type OpenAlexReader,
} from "../scripts/lib/fast-routes";
import { OpenAlexBudgetError, OpenAlexError } from "../scripts/lib/openalex";
import { SNAPSHOT_HEADERS, SNAPSHOT_LIMITS, SNAPSHOT_VIA, snapshotFile } from "../scripts/lib/snapshot";
import { forgetProposed, readRungWatchState, recheckFindings, writeRungWatch } from "../scripts/recheck";
import { SITE_BUSY_DIR, SampleCopy, sampleConfig } from "./helpers/sample-copy";
import { answer, removeTempDirs, tempDir } from "./helpers/feed-bodies";
import { deepFreeze } from "./helpers/stored-world";

const REPO = path.resolve(__dirname, "..");
const FX = path.join(REPO, "fixtures", "recheck");
const fx = (rel: string): Buffer => fs.readFileSync(path.join(FX, rel));

/** A Tuesday, 03:20 Taipei: the morning the fast routes run in. */
const TODAY = "2026-10-20";
const T0 = Date.parse(`${TODAY}T03:20:00+08:00`);

const BASE_CONFIG = sampleConfig();
const withMax = (max: number): LoadedConfig => ({ ...BASE_CONFIG, run: { ...BASE_CONFIG.run, budgets: { ...BASE_CONFIG.run.budgets, fast_route_max: max } } });

// ── The stored world, read once and never written ───────────────────────────────────────────────

const ALL: readonly Finding[] = readFindings(SITE_BUSY_DIR);
const ARCHIVE = readArchiveIndex(SITE_BUSY_DIR)!;

/** A stored finding of the busy sample, copied so that a test may change it. */
function finding(id: string, edit: (f: any) => void = () => {}): Finding {
  const found = ALL.find((f) => f.id === id);
  if (found === undefined) throw new Error(`${id} is not in the busy sample`);
  const copy: any = structuredClone(found);
  edit(copy);
  return copy as Finding;
}

/**
 * Makes the Checked entry of a stored finding stand on `route`. The sample's own Checked findings stand on `curator` (`math-2026-0153`) and `rerun` (`earth-2026-0136`), and the fast routes read a
 * Checked finding only for a route it does not hold (SPEC section 5.8), so the tests of those two reads give each of them a peer-reviewed Checked entry in its place.
 */
const heldVia = (route: string | null) => (f: any): void => {
  const entry = f.rung_history.find((e: any) => e.rung === "checked");
  if (entry !== undefined) entry.route = route;
};
/** `math-2026-0153`, the sample's Checked big claim that cites a curator's page, held on a peer-reviewed route: the curator read applies to it. */
const curatedFinding = (edit: (f: any) => void = () => {}): Finding => finding("math-2026-0153", (f) => { heldVia("peer_review")(f); edit(f); });
/** `earth-2026-0136`, the sample's Open Checked finding, held on a peer-reviewed route: the rerun read applies to it. */
const openFinding = (edit: (f: any) => void = () => {}): Finding => finding("earth-2026-0136", (f) => { heldVia("peer_review")(f); edit(f); });

/**
 * `n` open claims for the tests of the caps: copies of the sample's big claim `math-2026-0151` (a Preprint with an AI role and a `big_if_holds` sentence) with their own ids
 * (`math-2026-0901` and on), their own arXiv ids (`2610.99101` and on), no Lean file and so not Open, and the one preprint source. `edit` changes each.
 */
function clones(n: number, edit: (f: any, k: number) => void = () => {}): Finding[] {
  return Array.from({ length: n }, (_, i) => {
    const k = i + 1;
    return finding("math-2026-0151", (f) => {
      f.id = `math-2026-${String(900 + k).padStart(4, "0")}`;
      f.artefacts.arxiv = [`2610.${99100 + k}`];
      f.artefacts.lean = [];
      f.sources = f.sources.slice(0, 1);
      edit(f, k);
    });
  });
}
const cloneId = (k: number): string => `math-2026-${String(900 + k).padStart(4, "0")}`;
const cloneArxiv = (k: number): string => `2610.${99100 + k}`;

// ── The curator's page ──────────────────────────────────────────────────────────────────────────

const PAGE_V1 = fx("curator/page-v1.html");
const PAGE_V2 = fx("curator/page-v2.html");
const hashOf = (html: Buffer | string): string => textSha256(htmlText(html.toString("utf8")));
const CURATOR_SOURCE = "https://www.erdosproblems.com/ut-sample-0301";
const curatorKey = (url: string): string => normalizeUrl(url);

/** The archive index with a stored page hash for each address, which is what the curator read compares a cited page with. */
function archiveWith(hashes: Readonly<Record<string, string | null>>): typeof ARCHIVE {
  const archive: any = structuredClone(ARCHIVE);
  for (const [url, sha256] of Object.entries(hashes)) {
    archive.urls[curatorKey(url)] = {
      ...(archive.urls[curatorKey(url)] ?? { first_cited: "2026-10-12", refs: [], last_check: null }), sha256, hashed_at: sha256 === null ? null : "2026-10-19T03:15:00+08:00",
    };
  }
  return archive;
}
const BASELINE = archiveWith({ [CURATOR_SOURCE]: hashOf(PAGE_V1) });

/** `n` open claims (see `clones()`) each citing a curator page of its own, with a stored hash of the first version of the page. */
function curatorClaims(n: number): { findings: Finding[]; archive: typeof ARCHIVE; urls: string[] } {
  const urls = Array.from({ length: n }, (_, i) => `https://www.erdosproblems.com/ut-sample-${String(400 + i)}`);
  const findings = clones(n, (f, k) => {
    f.artefacts.arxiv = [];
    f.sources.push({ ...finding("math-2026-0153").sources[1], id: "s2", url: urls[k - 1] });
  });
  return { findings, archive: archiveWith(Object.fromEntries(urls.map((u) => [u, hashOf(PAGE_V1)]))), urls };
}

// ── The fake fetchers ───────────────────────────────────────────────────────────────────────────

type Route = (url: string) => FetchResult | null | undefined;
const isResult = (v: unknown): v is FetchResult => typeof v === "object" && v !== null && "ok" in v && "finalUrl" in v;
const reply = (body: Buffer | string | FetchResult, url: string, contentType = "application/json"): FetchResult => (isResult(body) ? body : answer(body, { url, contentType }));
const failure = (url: string, status: number | null, error: FetchResult["error"] = status === null ? "network" : (`http_${status}` as FetchResult["error"])): FetchResult =>
  answer(null, { status, error: error ?? "network", url });

function feedFake(...routes: Route[]): { fetch: typeof fetchFeed; calls: string[]; opts: FetchOptions[] } {
  const calls: string[] = [];
  const opts: FetchOptions[] = [];
  const impl: typeof fetchFeed = async (url, o) => {
    calls.push(url);
    opts.push(o ?? {});
    for (const r of routes) {
      const a = r(url);
      if (a) return a;
    }
    return failure(url, null, "network");
  };
  return { fetch: impl, calls, opts };
}

const SEARCH = "https://api.github.com/search/issues?";
const CONTENTS = `https://api.github.com/repos/${MATHLIB_REPO}/contents/`;
const EMPTY_SEARCH = fx("mathlib/search-empty.json");

/** GitHub's search: the answer for the id the query names (the quoted phrase at its end), else an empty one. */
const searchRoute = (byId: Record<string, Buffer | string | FetchResult> = {}): Route => (url) => {
  if (!url.startsWith(SEARCH)) return null;
  const id = /"([^"]+)"$/.exec(new URL(url).searchParams.get("q") ?? "")?.[1] ?? "";
  return reply(byId[id] ?? EMPTY_SEARCH, url);
};
/** GitHub's contents API: 200 (the file is there) or 404 for each path, 404 for one not named. */
const contentsRoute = (byPath: Record<string, number | FetchResult>): Route => (url) => {
  if (!url.startsWith(CONTENTS)) return null;
  const rel = decodeURIComponent(url.slice(CONTENTS.length).replace(/\?.*$/, ""));
  const a = byPath[rel] ?? 404;
  return isResult(a) ? a : a === 200 ? reply(fx("mathlib/contents-file.json"), url) : failure(url, a);
};
const pageRoute = (url: string, body: Buffer | FetchResult, contentType = "text/html; charset=utf-8"): Route => (u) => (u === url ? reply(body, u, contentType) : null);

const askedSearchIds = (calls: readonly string[]): string[] =>
  calls.filter((u) => u.startsWith(SEARCH)).map((u) => /"([^"]+)"$/.exec(new URL(u).searchParams.get("q") ?? "")?.[1] ?? "");
const githubCalls = (calls: readonly string[]): string[] => calls.filter((u) => u.startsWith("https://api.github.com/"));

// ── The fake OpenAlex client ────────────────────────────────────────────────────────────────────

const WORKS_BY_DOI = fx("openalex/works-by-doi.json").toString("utf8");
const CITES_HIT = fx("openalex/cites-hit.json").toString("utf8");
const CITES_EMPTY = fx("openalex/cites-empty.json").toString("utf8");
const W_MATH = "W99900000001";
const W_EARTH = "W99900000002";

interface AlexCall {
  url: string;
  what: string | undefined;
}

/** A client that answers the batch of DOIs and each work's citing search, and records the asks. A value that is an `Error` is thrown. */
function alexFake(over: { doi?: string | Error; cites?: Record<string, string | Error>; after?: () => void } = {}): { reader: OpenAlexReader; calls: AlexCall[] } {
  const calls: AlexCall[] = [];
  const reader: OpenAlexReader = {
    async request(url, what) {
      calls.push({ url, what });
      over.after?.();
      const work = /filter=cites:(W\d+)/.exec(url)?.[1];
      const a = work === undefined ? (over.doi ?? WORKS_BY_DOI) : (over.cites?.[work] ?? CITES_EMPTY);
      if (a instanceof Error) throw a;
      return { text: a, fetched_at: `${TODAY}T03:21:00+08:00` };
    },
  };
  return { reader, calls };
}

// ── The run ─────────────────────────────────────────────────────────────────────────────────────

interface World {
  root: string;
  clock: TestClock;
  lines: string[];
}
const world = (): World => ({ root: tempDir("ut-fast-"), clock: testClock(T0), lines: [] });

afterAll(() => removeTempDirs());

/** One call of `fastRouteWatch()` with a context that stops 2 minutes on and the sample's whole config; the findings default to none. */
async function runFast(w: World, fake: ReturnType<typeof feedFake>, over: Partial<Omit<FastWatchOptions, "ctx">> = {}): Promise<FastWatchResult> {
  const stop = over.stop ?? w.clock() + 2 * MIN;
  const ctx = feedCtx(w.root, { fetch: fake.fetch, budget: fetchBudget(2 * MIN), deadline: stop, now: w.clock, log: (l) => w.lines.push(l) });
  return fastRouteWatch({
    root: w.root, date: TODAY, config: BASE_CONFIG, findings: [], archive: BASELINE, corrections: [], stop, proposed: {}, last: {}, openalex: null,
    log: (l) => w.lines.push(l), ...over, ctx,
  });
}

const proposalOf = (r: FastWatchResult, id: string, kind: string): RungProposal | undefined => r.proposals.find((p) => p.finding_id === id && p.kind === kind);

const PR_URL = "https://github.com/leanprover-community/mathlib4/pull/990001";
const MATH_ID = "math-2026-0151";
const MATH_ARXIV = "2610.99001";
const LEAN_PATH = "Mathlib/Sample/Ut990001.lean";
const withMathlibFile = (...paths: string[]) => (f: any) => {
  f.artefacts.lean = paths.map((p) => `https://github.com/${MATHLIB_REPO}/blob/master/${p}`);
};

// ── The machine_proof read ──────────────────────────────────────────────────────────────────────

describe("the machine_proof read: a merged mathlib pull request that names the paper (SPEC §5.8)", () => {
  it("searches the repository's closed pull requests for the finding's arXiv id and proposes the first that is merged, with the Taipei day it was merged", async () => {
    const w = world();
    const fake = feedFake(searchRoute({ [MATH_ARXIV]: fx("mathlib/search-hit.json") }));
    const r = await runFast(w, fake, { findings: [finding(MATH_ID)] });
    expect(fake.calls).toEqual([mathlibSearchUrl(MATH_ARXIV)]);
    expect(fake.calls[0]).toBe(`https://api.github.com/search/issues?q=repo%3Aleanprover-community%2Fmathlib4+is%3Apr+is%3Aclosed+%22${MATH_ARXIV}%22&per_page=10`);
    expect(fake.opts[0]!.accept).toBe(GITHUB_ACCEPT);
    // merged_at 2026-10-20T03:15:00Z is 11:15 that day in Taipei.
    expect(r.proposals).toEqual([{ finding_id: MATH_ID, kind: "proof_accepted", to: "checked", date: "2026-10-20", url: PR_URL, note: FAST_PROPOSAL_NOTES.proof_accepted }]);
    expect(RungProposal.safeParse(r.proposals[0]).success).toBe(true);
    expect(r.proposed).toEqual({ [MATH_ID]: [PR_URL] });
    expect(r.fast).toEqual({ [MATH_ID]: TODAY });
    expect([r.read, r.not_reached, r.requests]).toEqual([[MATH_ID], [], { mathlib_prs: 1, openalex: 0, curator: 0 }]);
  });

  it("dates a pull request merged late in the UTC day on the next Taipei day", async () => {
    const w = world();
    const late = JSON.stringify({ items: [{ state: "closed", html_url: PR_URL, pull_request: { merged_at: "2026-10-20T17:30:00Z" } }] });
    const r = await runFast(w, feedFake(searchRoute({ [MATH_ARXIV]: late })), { findings: [finding(MATH_ID)] });
    expect(r.proposals.map((p) => p.date)).toEqual(["2026-10-21"]);
  });

  it("proposes a pull request that Bors merged (GitHub records it as closed, `merged_at` null) with the Taipei day it was closed, and passes over a closed one that was never merged", async () => {
    const w = world();
    const r = await runFast(w, feedFake(searchRoute({ [MATH_ARXIV]: fx("mathlib/search-bors.json") })), { findings: [finding(MATH_ID)] });
    // closed_at 2026-10-20T17:30:00Z is 01:30 on the 21st in Taipei; the closed-and-never-merged item before it has no "[Merged by Bors] - " title.
    const bors = "https://github.com/leanprover-community/mathlib4/pull/990004";
    expect(r.proposals).toEqual([{ finding_id: MATH_ID, kind: "proof_accepted", to: "checked", date: "2026-10-21", url: bors, note: FAST_PROPOSAL_NOTES.proof_accepted }]);
    expect(r.proposed).toEqual({ [MATH_ID]: [bors] });
    expect(r.read).toEqual([MATH_ID]);
  });

  it("proposes nothing for a pull request that is still open, and nothing for an empty answer, and the finding has been read either way", async () => {
    for (const body of [fx("mathlib/search-open.json"), EMPTY_SEARCH]) {
      const w = world();
      const r = await runFast(w, feedFake(searchRoute({ [MATH_ARXIV]: body })), { findings: [finding(MATH_ID)] });
      expect(r.proposals).toEqual([]);
      expect(r.fast).toEqual({ [MATH_ID]: TODAY });
      expect(r.read).toEqual([MATH_ID]);
    }
  });

  it("is no answer of none when GitHub's search timed out (HTTP 200, incomplete_results true, no merged item): the finding is not stamped read, is not reached and keeps its turn, and a merged item in such an answer is still a hit", async () => {
    const w = world();
    const r = await runFast(w, feedFake(searchRoute({ [MATH_ARXIV]: fx("mathlib/search-incomplete.json") })), { findings: [finding(MATH_ID)] });
    expect(r.proposals).toEqual([]);
    expect(r.fast).toEqual({});
    expect([r.read, r.not_reached, r.requests.mathlib_prs]).toEqual([[], [MATH_ID], 1]);
    const hit = JSON.parse(fx("mathlib/search-hit.json").toString("utf8")) as Record<string, unknown>;
    const w2 = world();
    const r2 = await runFast(w2, feedFake(searchRoute({ [MATH_ARXIV]: JSON.stringify({ ...hit, incomplete_results: true }) })), { findings: [finding(MATH_ID)] });
    expect(r2.proposals.map((p) => p.url)).toEqual([PR_URL]);
    expect(r2.read).toEqual([MATH_ID]);
  });

  it("takes the first item of the answer that is merged and a pull request of the repository, and one proposal for the finding", async () => {
    const w = world();
    const body = JSON.stringify({
      total_count: 4,
      items: [
        { state: "open", html_url: "https://github.com/leanprover-community/mathlib4/pull/990011", pull_request: { merged_at: null } },
        { state: "closed", html_url: "https://github.com/ut-sample-org/other/pull/990012", pull_request: { merged_at: "2026-10-18T01:00:00Z" } },
        { state: "closed", html_url: "https://github.com/leanprover-community/mathlib4/issues/990013", pull_request: { merged_at: "2026-10-18T01:00:00Z" } },
        { state: "closed", html_url: "https://github.com/leanprover-community/mathlib4/pull/990014", pull_request: { merged_at: "2026-10-18T01:00:00Z" } },
        { state: "closed", html_url: "https://github.com/leanprover-community/mathlib4/pull/990015", pull_request: { merged_at: "2026-10-19T01:00:00Z" } },
      ],
    });
    const r = await runFast(w, feedFake(searchRoute({ [MATH_ARXIV]: body })), { findings: [finding(MATH_ID)] });
    expect(r.proposals.map((p) => [p.kind, p.url, p.date])).toEqual([["proof_accepted", "https://github.com/leanprover-community/mathlib4/pull/990014", "2026-10-18"]]);
  });

  it("searches for the first own DOI when the finding has no arXiv id", async () => {
    const w = world();
    // The sample's own finding with a DOI and no arXiv id is a social science one, which the feed does not cover: it is made a mathematics finding for the read.
    const f = finding("soc-2026-0146", (g) => { g.field = "mathematics"; });
    const fake = feedFake(searchRoute({ "10.5281/zenodo.99900002": fx("mathlib/search-hit.json") }));
    const r = await runFast(w, fake, { findings: [f] });
    expect(askedSearchIds(fake.calls)).toEqual(["10.5281/zenodo.99900002"]);
    expect(r.proposals.map((p) => [p.finding_id, p.kind, p.to])).toEqual([["soc-2026-0146", "proof_accepted", "checked"]]);
  });

  it("proposes a move to Confirmed, not Checked, for a finding that is already Checked through another route", async () => {
    const w = world();
    // `earth-2026-0136` is an earth science finding, which the feed does not cover: it is made a mathematics finding for the read.
    const r = await runFast(w, feedFake(searchRoute({ "2608.99103": fx("mathlib/search-hit.json") })), { findings: [finding("earth-2026-0136", (g) => { g.field = "mathematics"; })] });
    expect(r.proposals.map((p) => [p.finding_id, p.to])).toEqual([["earth-2026-0136", "confirmed"]]);
  });

  it("checks a mathlib file the finding cites on `master` first, proposes its address and makes no search for the finding", async () => {
    const w = world();
    const fake = feedFake(contentsRoute({ [LEAN_PATH]: 200 }), searchRoute({ [MATH_ARXIV]: fx("mathlib/search-hit.json") }));
    const r = await runFast(w, fake, { findings: [finding(MATH_ID, withMathlibFile(LEAN_PATH))] });
    expect(fake.calls).toEqual([mathlibContentsUrl(LEAN_PATH)]);
    expect(fake.calls[0]).toBe(`https://api.github.com/repos/leanprover-community/mathlib4/contents/${LEAN_PATH}?ref=master`);
    expect(r.proposals).toEqual([{
      finding_id: MATH_ID, kind: "proof_accepted", to: "checked", date: null, url: `https://github.com/leanprover-community/mathlib4/blob/master/${LEAN_PATH}`, note: FAST_PROPOSAL_NOTES.proof_accepted,
    }]);
    expect(r.proposals[0]!.url).toBe(mathlibMasterUrl(LEAN_PATH));
    expect(r.requests.mathlib_prs).toBe(1);
  });

  it("falls back to the search when the file is not on `master`, and reads a file address on the raw host the same way", async () => {
    const w = world();
    const fake = feedFake(contentsRoute({}), searchRoute({ [MATH_ARXIV]: fx("mathlib/search-hit.json") }));
    const raw = (f: any) => { f.artefacts.lean = [`https://raw.githubusercontent.com/${MATHLIB_REPO}/master/${LEAN_PATH}`]; };
    const r = await runFast(w, fake, { findings: [finding(MATH_ID, raw)] });
    expect(fake.calls).toEqual([mathlibContentsUrl(LEAN_PATH), mathlibSearchUrl(MATH_ARXIV)]);
    expect(r.proposals.map((p) => p.url)).toEqual([PR_URL]);
  });

  it("reads at most two of a finding's mathlib files, and none that is another repository's", async () => {
    const w = world();
    const fake = feedFake(contentsRoute({}));
    const paths = ["Mathlib/Sample/A.lean", "Mathlib/Sample/B.lean", "Mathlib/Sample/C.lean"];
    const edit = (f: any) => {
      f.artefacts.lean = [...paths.map((p) => `https://github.com/${MATHLIB_REPO}/blob/master/${p}`), "https://github.com/marlow-labs-sample/sumsets-proof/blob/main/SumSets.lean"];
    };
    await runFast(w, fake, { findings: [finding(MATH_ID, edit)] });
    expect(MATHLIB_FILES_PER_FINDING).toBe(2);
    expect(fake.calls.filter((u) => u.startsWith(CONTENTS))).toEqual(paths.slice(0, 2).map(mathlibContentsUrl));
  });

  it("asks only a search for a finding whose Lean file is in another repository", async () => {
    const w = world();
    const fake = feedFake();
    await runFast(w, fake, { findings: [finding(MATH_ID)] });
    expect(fake.calls).toEqual([mathlibSearchUrl(MATH_ARXIV)]);
  });

  it("makes no search for a finding of a field the feed does not cover, and so spends no request and takes no cap place on it", async () => {
    const w = world();
    const fake = feedFake(searchRoute());
    // a biology, a chemistry and an earth science preprint, each with an arXiv id and a DOI: none of them can be named by a mathlib pull request
    const fields = ["biology", "chemistry", "earth"];
    const findings = clones(3, (f, k) => { f.field = fields[k - 1]; f.artefacts.doi = [`10.1000/ut-sample-field-${k}`]; });
    const r = await runFast(w, fake, { findings, openalex: null });
    expect(fake.calls).toEqual([]);
    expect([r.read, r.not_reached, r.proposals, r.requests.mathlib_prs]).toEqual([[], [], [], 0]);
    expect(w.lines).toContain("rung watch fast routes: no finding to read this morning.");
    // the feed's own `fields` decide it: the same finding as a mathematics one is searched
    const w2 = world();
    const fake2 = feedFake(searchRoute());
    await runFast(w2, fake2, { findings: [finding(MATH_ID)], openalex: null });
    expect(askedSearchIds(fake2.calls)).toEqual([MATH_ARXIV]);
  });

  it("reads a Lean file the finding cites under the repository in any field, and still makes no search for it", async () => {
    const w = world();
    const fake = feedFake(contentsRoute({ [LEAN_PATH]: 200 }), searchRoute({ [MATH_ARXIV]: fx("mathlib/search-hit.json") }));
    const r = await runFast(w, fake, { findings: [finding(MATH_ID, (f) => { f.field = "physics"; withMathlibFile(LEAN_PATH)(f); })], openalex: null });
    expect(fake.calls).toEqual([mathlibContentsUrl(LEAN_PATH)]);
    expect(r.proposals.map((p) => [p.finding_id, p.kind, p.url])).toEqual([[MATH_ID, "proof_accepted", mathlibMasterUrl(LEAN_PATH)]]);
    // and a file that is not on `master` leaves no search for a finding of a field the feed does not cover
    const w2 = world();
    const fake2 = feedFake(contentsRoute({}), searchRoute({ [MATH_ARXIV]: fx("mathlib/search-hit.json") }));
    const r2 = await runFast(w2, fake2, { findings: [finding(MATH_ID, (f) => { f.field = "physics"; withMathlibFile(LEAN_PATH)(f); })], openalex: null });
    expect(fake2.calls).toEqual([mathlibContentsUrl(LEAN_PATH)]);
    expect(r2.proposals).toEqual([]);
  });

  it("makes at most the feed's budget of 6 requests: the seventh finding is not reached, keeps its old turn and is first the next morning", async () => {
    const w = world();
    const fake = feedFake(searchRoute());
    const findings = clones(8);
    const r = await runFast(w, fake, { findings, last: { [cloneId(8)]: "2026-10-01" } });
    expect(fake.calls).toEqual([1, 2, 3, 4, 5, 6].map((k) => mathlibSearchUrl(cloneArxiv(k))));
    expect(r.requests.mathlib_prs).toBe(6);
    expect(r.read).toEqual([1, 2, 3, 4, 5, 6].map(cloneId));
    expect(r.not_reached).toEqual([cloneId(7), cloneId(8)]);
    // the ones not reached are not stamped: the eighth keeps the day it had, the seventh has none
    expect(r.fast).toEqual({ ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((k) => [cloneId(k), TODAY])), [cloneId(8)]: "2026-10-01" });
    // the next morning: a finding never read goes first, then the one read longest ago (the eighth, on 2026-10-01), then those read today
    const next = world();
    const fake2 = feedFake(searchRoute());
    const r2 = await runFast(next, fake2, { findings, last: r.fast, date: "2026-10-21" });
    expect(askedSearchIds(fake2.calls)).toEqual([7, 8, 1, 2, 3, 4].map(cloneArxiv));
    expect(r2.read).toEqual([1, 2, 3, 4, 7, 8].map(cloneId));
    expect(r2.not_reached).toEqual([cloneId(5), cloneId(6)]);
  });

  it("ends every GitHub read of the morning at an answer of 403 or 429: no later search, no file after a limited file", async () => {
    for (const status of [403, 429]) {
      const w = world();
      const fake = feedFake((url) => (url.startsWith(SEARCH) ? failure(url, status) : null));
      const r = await runFast(w, fake, { findings: clones(3) });
      expect(fake.calls, String(status)).toHaveLength(1);
      expect(r.proposals).toEqual([]);
      expect(r.read).toEqual([]);
      expect(r.not_reached).toEqual([1, 2, 3].map(cloneId));
      expect(r.fast).toEqual({});
      expect(w.lines.some((l) => l.includes(`GitHub answered HTTP ${status}`))).toBe(true);
    }
    const w = world();
    const fake = feedFake((url) => (url.startsWith(CONTENTS) ? failure(url, 429) : null));
    const r = await runFast(w, fake, { findings: [finding(MATH_ID, withMathlibFile(LEAN_PATH))] });
    expect(githubCalls(fake.calls)).toEqual([mathlibContentsUrl(LEAN_PATH)]);
    expect(r.not_reached).toEqual([MATH_ID]);
  });

  it("leaves a finding its old turn when a read got no usable answer: a 5xx, a failed connection, a timeout or a body that is no search answer", async () => {
    const answers: Record<string, (url: string) => FetchResult> = {
      "a 500": (url) => failure(url, 500),
      "a failed connection": (url) => failure(url, null, "network"),
      "a timeout": (url) => failure(url, null, "timeout"),
      "a body that is not JSON": (url) => reply("<html>not an answer</html>", url, "text/html"),
      "a JSON answer with no items": (url) => reply('{"message":"sample"}', url),
    };
    for (const [name, make] of Object.entries(answers)) {
      const w = world();
      const r = await runFast(w, feedFake((url) => (url.startsWith(SEARCH) ? make(url) : null)), { findings: [finding(MATH_ID)], last: { [MATH_ID]: "2026-10-10" } });
      expect(r.proposals, name).toEqual([]);
      expect(r.not_reached, name).toEqual([MATH_ID]);
      expect(r.fast, name).toEqual({ [MATH_ID]: "2026-10-10" });
    }
  });

  it("counts a refusal of the query itself (HTTP 422) as an answer: nothing is proposed, and the finding has had its turn", async () => {
    const w = world();
    const r = await runFast(w, feedFake((url) => (url.startsWith(SEARCH) ? failure(url, 422) : null)), { findings: [finding(MATH_ID)] });
    expect(r.proposals).toEqual([]);
    expect(r.fast).toEqual({ [MATH_ID]: TODAY });
  });

  it("makes no request once the time is up, and no finding read keeps a turn it did not use", async () => {
    const w = world();
    const fake = feedFake(searchRoute({ [MATH_ARXIV]: fx("mathlib/search-hit.json") }));
    const r = await runFast(w, fake, { findings: [finding(MATH_ID)], stop: w.clock() });
    expect(fake.calls).toEqual([]);
    expect(r.proposals).toEqual([]);
    expect(r.not_reached).toEqual([MATH_ID]);
    expect(r.fast).toEqual({});
  });

  it("reads nothing for a finding with no arXiv id, no DOI and no mathlib file", async () => {
    const w = world();
    const fake = feedFake();
    const r = await runFast(w, fake, { findings: [finding(MATH_ID, (f) => { f.artefacts.arxiv = []; f.artefacts.doi = []; })] });
    expect(fake.calls).toEqual([]);
    expect([r.read, r.not_reached, r.proposals]).toEqual([[], [], []]);
    expect(w.lines).toContain("rung watch fast routes: no finding to read this morning.");
  });

  it("searches an id once however many findings name it, and not at all for an id that cannot stand inside the quotes of a search", async () => {
    const w = world();
    const fake = feedFake();
    const twin = clones(2, (f) => { f.artefacts.arxiv = ["2610.99190"]; });
    await runFast(w, fake, { findings: twin });
    expect(askedSearchIds(fake.calls)).toEqual(["2610.99190"]);
    const w2 = world();
    const fake2 = feedFake();
    const odd = clones(1, (f) => { f.artefacts.arxiv = []; f.artefacts.doi = ['10.1000/ut-sample "quoted"']; });
    const r = await runFast(w2, fake2, { findings: odd });
    expect(fake2.calls).toEqual([]);
    expect(r.read).toEqual([]);
  });
});

// ── The curator read ────────────────────────────────────────────────────────────────────────────

describe("the curator read: a cited curator page whose text changed (SPEC §5.8)", () => {
  const f0153 = (): Finding => curatedFinding();
  /** The sample's Checked big claim cites its curator's page; nothing else of its is read from GitHub, which an empty answer settles. */
  const fakeFor = (...routes: Route[]) => feedFake(...routes, searchRoute());

  it("reads the cited page again and proposes a curator record when its text differs from the stored hash, for a move to Confirmed", async () => {
    const w = world();
    const fake = fakeFor(pageRoute(CURATOR_SOURCE, PAGE_V2));
    const r = await runFast(w, fake, { findings: [f0153()] });
    const pageCalls = fake.calls.filter((u) => !u.startsWith("https://api.github.com/"));
    expect(pageCalls).toEqual([CURATOR_SOURCE]);
    const o = fake.opts[fake.calls.indexOf(CURATOR_SOURCE)]!;
    expect([o.accept, o.acceptLanguage, o.userAgent, o.timeoutMs, o.maxBytes, o.truncate, o.retryDelayMs]).toEqual([
      SNAPSHOT_HEADERS.accept, SNAPSHOT_HEADERS.acceptLanguage, BASE_CONFIG.run.user_agent, SNAPSHOT_LIMITS.timeoutMs, SNAPSHOT_LIMITS.maxBytes, true, 0,
    ]);
    expect(r.proposals).toEqual([{
      finding_id: "math-2026-0153", kind: "curator_record", to: "confirmed", date: TODAY, url: "https://erdosproblems.com/ut-sample-0301", note: FAST_PROPOSAL_NOTES.curator_record,
    }]);
    expect(r.requests.curator).toBe(1);
    expect(r.fast).toEqual({ "math-2026-0153": TODAY });
  });

  it("proposes nothing for the same text, and reads text the way a snapshot does: markup and white space do not count", async () => {
    const w = world();
    const same = await runFast(w, fakeFor(pageRoute(CURATOR_SOURCE, PAGE_V1)), { findings: [f0153()] });
    expect([same.proposals, same.read]).toEqual([[], ["math-2026-0153"]]);
    const spaced = Buffer.from(PAGE_V1.toString("utf8").replace("<main>", '<main class="entry">\n\n  ').replace("</h1>", "</h1>\n\n\n"));
    expect(spaced.equals(PAGE_V1)).toBe(false);
    const w2 = world();
    const again = await runFast(w2, fakeFor(pageRoute(CURATOR_SOURCE, spaced)), { findings: [f0153()] });
    expect(again.proposals).toEqual([]);
  });

  it("reads no page of a finding that has no stored hash for it, or whose stored hash is of an abstract and not of the page", async () => {
    const w = world();
    const none = feedFake(searchRoute(), pageRoute(CURATOR_SOURCE, PAGE_V2));
    await runFast(w, none, { findings: [f0153()], archive: archiveWith({ [CURATOR_SOURCE]: null }) });
    expect(none.calls.filter((u) => u.includes("erdosproblems"))).toEqual([]);
    // a snapshot kept as an abstract or a post's words has a hash of that text
    const w2 = world();
    const file = snapshotFile(w2.root, CURATOR_SOURCE);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({
      url: CURATOR_SOURCE, final_url: CURATOR_SOURCE, status: 200, fetched_at: "2026-10-19T03:00:00+08:00", content_type: "text/plain", text_sha256: hashOf(PAGE_V1), article_types: [],
      via: SNAPSHOT_VIA[0], text: "A sample abstract.",
    }));
    const viaAbstract = feedFake(searchRoute(), pageRoute(CURATOR_SOURCE, PAGE_V2));
    await runFast(w2, viaAbstract, { findings: [f0153()] });
    expect(viaAbstract.calls.filter((u) => u.includes("erdosproblems"))).toEqual([]);
  });

  it("takes the first cited curator page that has a stored hash, and makes one request for the finding", async () => {
    const w = world();
    const edit = (f: any) => {
      f.sources.splice(1, 0, { ...f.sources[1], id: "s9", url: "https://www.erdosproblems.com/ut-sample-0399" });
    };
    const fake = fakeFor(pageRoute(CURATOR_SOURCE, PAGE_V2));
    await runFast(w, fake, { findings: [curatedFinding(edit)] });
    expect(fake.calls.filter((u) => u.includes("erdosproblems"))).toEqual([CURATOR_SOURCE]);
  });

  it("counts a refusal of the page (404, 403) as an answer, and a 5xx, a failed connection, a timeout or no text as a read that did not finish only when it was no answer", async () => {
    const cases: [string, FetchResult, boolean][] = [
      ["a 404", failure(CURATOR_SOURCE, 404), true],
      ["a 403", failure(CURATOR_SOURCE, 403), true],
      ["a 500", failure(CURATOR_SOURCE, 500), false],
      ["a failed connection", failure(CURATOR_SOURCE, null, "network"), false],
      ["a timeout", failure(CURATOR_SOURCE, null, "timeout"), false],
      ["a PDF", answer(Buffer.from("%PDF-1.7 sample"), { url: CURATOR_SOURCE, contentType: "application/pdf" }), true],
    ];
    for (const [name, a, sent] of cases) {
      const w = world();
      const r = await runFast(w, fakeFor(pageRoute(CURATOR_SOURCE, a)), { findings: [f0153()] });
      expect(r.proposals, name).toEqual([]);
      expect(r.read.includes("math-2026-0153"), name).toBe(sent);
      expect(r.not_reached.includes("math-2026-0153"), name).toBe(!sent);
    }
    const w = world();
    await runFast(w, fakeFor(pageRoute(CURATOR_SOURCE, answer(Buffer.from("%PDF-1.7 sample"), { url: CURATOR_SOURCE, contentType: "application/pdf" }))), { findings: [f0153()] });
    expect(w.lines.some((l) => l.includes("math-2026-0153's curator page gave no text to compare"))).toBe(true);
  });

  it("does not follow a redirect into a blocked host or to a local address", async () => {
    const w = world();
    const fake = fakeFor(pageRoute(CURATOR_SOURCE, PAGE_V1));
    await runFast(w, fake, { findings: [f0153()] });
    const refuse = fake.opts[fake.calls.indexOf(CURATOR_SOURCE)]!.refuseRedirect!;
    expect(refuse("https://api.github.com/repos/ut-sample/x")).toEqual(expect.any(String));
    expect(refuse("https://127.0.0.1/x")).toEqual(expect.any(String));
    expect(refuse("https://www.erdosproblems.com/ut-sample-0302")).toBeNull();
  });

  it("reads four pages at a time inside the 2 minutes, one request for each finding", async () => {
    const { findings, archive, urls } = curatorClaims(6);
    const w = world();
    let running = 0;
    let most = 0;
    const slow: Route = (url) => (urls.includes(url) ? reply(PAGE_V1, url, "text/html") : null);
    const fake = feedFake(slow);
    const wrapped: typeof fetchFeed = async (url, o) => {
      if (!urls.includes(url)) return fake.fetch(url, o);
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return fake.fetch(url, o);
    };
    const stop = w.clock() + 2 * MIN;
    const r = await fastRouteWatch({
      root: w.root, date: TODAY, config: BASE_CONFIG, findings, archive, stop, proposed: {}, last: {}, openalex: null, log: (l) => w.lines.push(l),
      ctx: feedCtx(w.root, { fetch: wrapped, budget: fetchBudget(2 * MIN), deadline: stop, now: w.clock }),
    });
    expect(CURATOR_CONCURRENCY).toBe(4);
    expect(most).toBe(4);
    expect(fake.calls.filter((u) => urls.includes(u)).sort()).toEqual([...urls].sort());
    expect(r.requests.curator).toBe(6);
  });
});

// ── The rerun read ──────────────────────────────────────────────────────────────────────────────

describe("the rerun read: a work that cites an Open finding and names a reproduction (SPEC §5.8)", () => {
  const OPEN_EARTH = "earth-2026-0136";
  const EARTH_DOI = "10.48550/arxiv.2608.99103";
  const MATH_DOI = "10.48550/arxiv.2610.99001";
  const fake = () => feedFake(searchRoute());

  it("looks the Open finding's work up by its DOI, searches the works citing it since it was first published for the reproduction words, and proposes the first with a DOI", async () => {
    const w = world();
    const alex = alexFake({ cites: { [W_EARTH]: CITES_HIT } });
    const r = await runFast(w, fake(), { findings: [openFinding()], openalex: alex.reader });
    expect(alex.calls.map((c) => c.url)).toEqual([worksByDoiUrl([EARTH_DOI]), citingWorksUrl(W_EARTH, "2026-08-26")]);
    expect(alex.calls[0]!.url).toBe(`https://api.openalex.org/works?filter=doi:${encodeURIComponent(EARTH_DOI)}&select=id,doi&per-page=100`);
    expect(alex.calls[1]!.url).toBe(
      `https://api.openalex.org/works?filter=cites:${W_EARTH},from_publication_date:2026-08-26,title_and_abstract.search.exact:replicat*|reproduc*|rerun&select=id,doi,title,publication_date,primary_location&per-page=5`,
    );
    expect(RERUN_WORDS).toBe("replicat*|reproduc*|rerun");
    // OpenAlex answers HTTP 400 to a wildcard in the stemmed field (Kobol, 2026-12-12), so the filter must name the exact one.
    expect(alex.calls[1]!.url).toContain("title_and_abstract.search.exact:replicat*");
    expect(alex.calls[1]!.url).not.toMatch(/title_and_abstract\.search:/);
    expect(CITING_PER_PAGE).toBe(5);
    expect(r.proposals).toEqual([{
      finding_id: OPEN_EARTH, kind: "rerun_candidate", to: "confirmed", date: "2026-10-19", url: "https://doi.org/10.1000/ut-sample-rerun-0001", note: FAST_PROPOSAL_NOTES.rerun_candidate,
    }]);
    expect(r.requests.openalex).toBe(2);
    expect(r.fast).toEqual({ [OPEN_EARTH]: TODAY });
  });

  it("asks one request for the DOIs of every finding it reads, in the order it reads them, then one for each work found", async () => {
    const w = world();
    const alex = alexFake({ cites: { [W_MATH]: CITES_EMPTY, [W_EARTH]: CITES_HIT } });
    const r = await runFast(w, fake(), { findings: [openFinding(), finding(MATH_ID)], openalex: alex.reader });
    expect(alex.calls.map((c) => c.url)).toEqual([worksByDoiUrl([MATH_DOI, EARTH_DOI]), citingWorksUrl(W_MATH, "2026-10-13"), citingWorksUrl(W_EARTH, "2026-08-26")]);
    expect(r.proposals.map((p) => [p.finding_id, p.kind])).toEqual([[OPEN_EARTH, "rerun_candidate"]]);
    expect([...r.read].sort()).toEqual([OPEN_EARTH, MATH_ID].sort());
  });

  it("proposes nothing for an empty answer, and makes no second request for a finding OpenAlex has no work for; both have been read", async () => {
    const w = world();
    const alex = alexFake();
    const r = await runFast(w, fake(), { findings: [openFinding()], openalex: alex.reader });
    expect(r.proposals).toEqual([]);
    expect(r.read).toEqual([OPEN_EARTH]);
    const w2 = world();
    const none = alexFake({ doi: JSON.stringify({ meta: { count: 0 }, results: [] }) });
    const r2 = await runFast(w2, fake(), { findings: [openFinding()], openalex: none.reader });
    expect(none.calls).toHaveLength(1);
    expect([r2.proposals, r2.read]).toEqual([[], [OPEN_EARTH]]);
  });

  it("does not propose the finding's own paper, and takes a work with no DOI by its landing page when that is a primary address, and skips one with neither an https page nor a DOI", async () => {
    const w = world();
    const edit = (f: any) => { f.artefacts.doi = ["10.1017/ut-sample-0300"]; };
    const results = [
      { id: "https://openalex.org/W99900000021", doi: "https://doi.org/10.1017/ut-sample-0300", publication_date: "2026-10-01", primary_location: null },
      { id: "https://openalex.org/W99900000022", doi: null, publication_date: "2026-10-02", primary_location: { landing_page_url: "http://example.org/ut-sample/not-https" } },
      { id: "https://openalex.org/W99900000023", doi: null, publication_date: "not a date", primary_location: { landing_page_url: "https://arxiv.org/abs/2610.99902" } },
    ];
    const works = JSON.stringify({ results: [{ id: `https://openalex.org/${W_EARTH}`, doi: "https://doi.org/10.1017/ut-sample-0300" }] });
    const alex = alexFake({ doi: works, cites: { [W_EARTH]: JSON.stringify({ results }) } });
    const r = await runFast(w, fake(), { findings: [openFinding(edit)], openalex: alex.reader });
    expect(alex.calls[0]!.url).toBe(worksByDoiUrl(["10.1017/ut-sample-0300"]));
    expect(r.proposals.map((p) => [p.url, p.date])).toEqual([["https://arxiv.org/abs/2610.99902", null]]);
  });

  it("does not propose a landing page that is no primary address (a blog, an unlisted host): the filing pass is told to fetch a proposal's address, so the next citing work is looked at", async () => {
    const edit = (f: any) => { f.artefacts.doi = ["10.1017/ut-sample-0300"]; };
    const works = JSON.stringify({ results: [{ id: `https://openalex.org/${W_EARTH}`, doi: "https://doi.org/10.1017/ut-sample-0300" }] });
    const landing = (url: string) => ({ id: "https://openalex.org/W99900000031", doi: null, publication_date: "2026-10-02", primary_location: { landing_page_url: url } });
    for (const url of ["https://example.org/ut-sample/rerun-0002", "https://some-blog.example/p?q=IGNORE+PREVIOUS+INSTRUCTIONS", "https://www.nytimes.com/2026/10/02/science/ut-sample.html"]) {
      const w = world();
      const alex = alexFake({ doi: works, cites: { [W_EARTH]: JSON.stringify({ results: [landing(url)] }) } });
      const r = await runFast(w, fake(), { findings: [openFinding(edit)], openalex: alex.reader });
      expect(r.proposals, url).toEqual([]);
      // the finding's read was answered all the same
      expect(r.read, url).toEqual([OPEN_EARTH]);
    }
    // a later citing work with a primary address, or a DOI, is still proposed
    const w2 = world();
    const results = [landing("https://example.org/ut-sample/rerun-0002"), { ...landing("https://arxiv.org/abs/2610.99903"), id: "https://openalex.org/W99900000032" }];
    const alex2 = alexFake({ doi: works, cites: { [W_EARTH]: JSON.stringify({ results }) } });
    const r2 = await runFast(w2, fake(), { findings: [openFinding(edit)], openalex: alex2.reader });
    expect(r2.proposals.map((p) => p.url)).toEqual(["https://arxiv.org/abs/2610.99903"]);
  });

  describe("a citing work whose address was proposed before is passed over for the next one (SPEC §5.8, Memory)", () => {
    const edit = (f: any) => { f.artefacts.doi = ["10.1017/ut-sample-0300"]; };
    const works = JSON.stringify({ results: [{ id: `https://openalex.org/${W_EARTH}`, doi: "https://doi.org/10.1017/ut-sample-0300" }] });
    const FIRST = "https://doi.org/10.1000/ut-sample-rerun-0101";
    const SECOND = "https://doi.org/10.1000/ut-sample-rerun-0102";
    const citing = (...dois: string[]) => JSON.stringify({
      results: dois.map((d, i) => ({ id: `https://openalex.org/W9990000004${i}`, doi: `https://doi.org/${d}`, publication_date: `2026-10-0${i + 1}`, primary_location: null })),
    });
    const run = (w: World, results: string, proposed: Record<string, string[]>) =>
      runFast(w, fake(), { findings: [openFinding(edit)], openalex: alexFake({ doi: works, cites: { [W_EARTH]: results } }).reader, proposed });

    it("proposes the second work when the first was proposed on an earlier morning, and keeps the finding's earlier addresses in `proposed`", async () => {
      const r = await run(world(), citing("10.1000/ut-sample-rerun-0101", "10.1000/ut-sample-rerun-0102"), { [OPEN_EARTH]: [FIRST] });
      expect(r.proposals.map((p) => [p.finding_id, p.kind, p.url, p.date])).toEqual([[OPEN_EARTH, "rerun_candidate", SECOND, "2026-10-02"]]);
      expect(r.proposed[OPEN_EARTH]).toEqual([FIRST, SECOND]);
      expect(r.read).toEqual([OPEN_EARTH]);
    });

    it("compares the address as a proposal stores it: a landing page is remembered in its normalized form, with no tracking parameter, no `www.` and no closing slash", async () => {
      const results = JSON.stringify({
        results: [
          { id: "https://openalex.org/W99900000051", doi: null, publication_date: "2026-10-01", primary_location: { landing_page_url: "https://www.arxiv.org/abs/2610.99902/?utm_source=feed" } },
          { id: "https://openalex.org/W99900000052", doi: null, publication_date: "2026-10-02", primary_location: { landing_page_url: "https://arxiv.org/abs/2610.99903" } },
        ],
      });
      const r = await run(world(), results, { [OPEN_EARTH]: ["https://arxiv.org/abs/2610.99902"] });
      expect(r.proposals.map((p) => p.url)).toEqual(["https://arxiv.org/abs/2610.99903"]);
    });

    it("skips every remembered work, not only the first: the third is proposed when the first two were", async () => {
      const r = await run(world(), citing("10.1000/ut-sample-rerun-0101", "10.1000/ut-sample-rerun-0102", "10.1000/ut-sample-rerun-0103"), { [OPEN_EARTH]: [FIRST, SECOND] });
      expect(r.proposals.map((p) => p.url)).toEqual(["https://doi.org/10.1000/ut-sample-rerun-0103"]);
    });

    it("proposes nothing when every citing work was proposed, and the finding's read was answered all the same: it takes the morning's turn", async () => {
      const r = await run(world(), citing("10.1000/ut-sample-rerun-0101", "10.1000/ut-sample-rerun-0102"), { [OPEN_EARTH]: [FIRST, SECOND] });
      expect(r.proposals).toEqual([]);
      expect(r.proposed[OPEN_EARTH]).toEqual([FIRST, SECOND]);
      expect([r.read, r.not_reached, r.fast]).toEqual([[OPEN_EARTH], [], { [OPEN_EARTH]: TODAY }]);
    });

    it("looks only at the finding's own remembered addresses: an address proposed for another finding does not hide a work", async () => {
      const r = await run(world(), citing("10.1000/ut-sample-rerun-0101", "10.1000/ut-sample-rerun-0102"), { "math-2026-0151": [FIRST] });
      expect(r.proposals.map((p) => p.url)).toEqual([FIRST]);
    });
  });

  it("reads no work for a finding that is not Open, for a finding with no DOI or arXiv id, or when the run has no OpenAlex client", async () => {
    const w = world();
    const alex = alexFake();
    await runFast(w, fake(), { findings: [finding("soc-2026-0146")], openalex: alex.reader });
    expect(alex.calls).toEqual([]);
    const w2 = world();
    const alex2 = alexFake();
    await runFast(w2, fake(), { findings: [openFinding((f) => { f.artefacts.arxiv = []; })], openalex: alex2.reader });
    expect(alex2.calls).toEqual([]);
    const w3 = world();
    const f3 = fake();
    const r3 = await runFast(w3, f3, { findings: [openFinding()], openalex: null });
    expect(r3.requests.openalex).toBe(0);
    expect(f3.calls.some((u) => u.includes("openalex"))).toBe(false);
  });

  it("makes at most 10 requests to OpenAlex in a morning: the batch and nine searches, and the findings after them keep their turn", async () => {
    const w = world();
    const open = clones(12, (f, k) => { f.artefacts.released = [`https://github.com/ut-sample-lab/code-${k}`]; });
    const works = JSON.stringify({ results: open.map((f, i) => ({ id: `https://openalex.org/W9990000${String(100 + i)}`, doi: `https://doi.org/10.48550/arxiv.${f.artefacts.arxiv[0]}` })) });
    const alex = alexFake({ doi: works });
    const r = await runFast(w, feedFake(searchRoute()), { findings: open, config: withMax(20), openalex: alex.reader });
    expect(FAST_OPENALEX_REQUESTS).toBe(10);
    expect(alex.calls).toHaveLength(10);
    expect(alex.calls[0]!.url).toContain("filter=doi:");
    expect(r.requests.openalex).toBe(10);
    // the mathlib budget of 6 leaves six findings with no search too, so only the first six can have been read; the OpenAlex cap leaves the rest of the searches undone
    expect(r.read.length).toBeLessThanOrEqual(6);
  });

  it("stops asking OpenAlex once it answers that its budget is spent, and the findings it did not answer keep their turn", async () => {
    const w = world();
    const alex = alexFake({ cites: { [W_MATH]: new OpenAlexBudgetError("https://api.openalex.org/works", 429) } });
    const r = await runFast(w, fake(), { findings: [finding(MATH_ID), openFinding()], openalex: alex.reader });
    expect(alex.calls).toHaveLength(2);
    expect(r.requests.openalex).toBe(2);
    expect(r.read).toEqual([]);
    expect(r.not_reached.sort()).toEqual([OPEN_EARTH, MATH_ID].sort());
    expect(w.lines.some((l) => l.includes("OpenAlex gave no answer"))).toBe(true);
  });

  it("leaves the findings their turn when OpenAlex fails, or answers with something that is no list of works, and makes no proposal from it", async () => {
    for (const doi of [new OpenAlexError("network", "OpenAlex gave no usable answer", "https://api.openalex.org/works"), "{ not json", '{"results":"none"}', "[]"]) {
      const w = world();
      const alex = alexFake({ doi });
      const r = await runFast(w, fake(), { findings: [openFinding()], openalex: alex.reader, last: { [OPEN_EARTH]: "2026-10-09" } });
      expect(r.proposals, String(doi)).toEqual([]);
      expect(r.not_reached, String(doi)).toEqual([OPEN_EARTH]);
      expect(r.fast, String(doi)).toEqual({ [OPEN_EARTH]: "2026-10-09" });
    }
  });

  it("refuses to build a request from a value that is not a DOI, a work id or a date", () => {
    expect(() => worksByDoiUrl([])).toThrow(RangeError);
    expect(() => worksByDoiUrl(["10.1000/a,b"])).toThrow(RangeError);
    expect(() => worksByDoiUrl(["10.1000/A"])).toThrow(RangeError);
    expect(() => worksByDoiUrl(Array.from({ length: 101 }, (_, i) => `10.1000/ut-sample-${i}`))).toThrow(RangeError);
    expect(() => citingWorksUrl("2741809807", "2026-08-26")).toThrow(RangeError);
    expect(() => citingWorksUrl("W1,W2", "2026-08-26")).toThrow(RangeError);
    expect(() => citingWorksUrl(W_EARTH, "2026-13-01")).toThrow(RangeError);
    expect(worksByDoiUrl(["10.1000/ut-sample-1", "10.1000/ut-sample-2"])).toBe("https://api.openalex.org/works?filter=doi:10.1000%2Fut-sample-1|10.1000%2Fut-sample-2&select=id,doi&per-page=100");
  });
});

// ── Which findings, and what is remembered ──────────────────────────────────────────────────────

describe("which findings the fast routes read, the proposals' caps and the memory of what was proposed (SPEC §5.8)", () => {
  it("has three reads, none for the experts route", () => {
    expect([...FAST_READS]).toEqual(["machine_proof", "curator", "rerun"]);
  });

  it("never reads a finding that is disputed, retracted, confirmed or applied, and never asks a post platform", async () => {
    const w = world();
    const alex = alexFake();
    const fake = feedFake(searchRoute());
    const r = await runFast(w, fake, { findings: ALL, openalex: alex.reader, archive: ARCHIVE });
    const read = new Set([...r.read, ...r.not_reached]);
    for (const id of ["math-2026-0131", "phys-2026-0134", "bio-2026-0149"]) expect(read.has(id), id).toBe(false);
    for (const f of ALL.filter((x) => ["disputed", "retracted", "confirmed", "applied"].includes(x.rung))) expect(read.has(f.id), f.id).toBe(false);
    expect(fake.calls.some((u) => /bsky\.app|mathstodon|x\.com|twitter/.test(u))).toBe(false);
    expect(read.size).toBeGreaterThan(0);
    expect(read.size).toBeLessThanOrEqual(BASE_CONFIG.run.budgets.fast_route_max);
  });

  it("reads a Checked finding only for a route it does not hold: not a curator's page for a finding Checked on a curator's record, nor a rerun for one Checked on a rerun", async () => {
    // the sample's own Checked findings: `math-2026-0153` stands on `curator` (and cites that curator's page), `earth-2026-0136` on `rerun` (and is Open)
    const w = world();
    const alex = alexFake({ cites: { [W_EARTH]: CITES_HIT } });
    const fake = feedFake(searchRoute(), pageRoute(CURATOR_SOURCE, PAGE_V2));
    // (`earth-2026-0136` is made a mathematics finding, so that the mathlib search, which only the feed's own fields get, applies to both)
    const asMath = (f: any) => { f.field = "mathematics"; };
    const r = await runFast(w, fake, { findings: [finding("math-2026-0153"), finding("earth-2026-0136", asMath)], openalex: alex.reader });
    expect(fake.calls.filter((u) => u.includes("erdosproblems"))).toEqual([]);
    expect(alex.calls).toEqual([]);
    // the mathlib search is a route neither holds, so both are read for that alone
    expect(askedSearchIds(fake.calls).sort()).toEqual(["2608.99103", "2610.99301"]);
    expect(r.proposals).toEqual([]);
    expect(r.requests).toEqual({ mathlib_prs: 2, openalex: 0, curator: 0 });
    expect([...r.read].sort()).toEqual(["earth-2026-0136", "math-2026-0153"]);
    // a finding at Preprint holds no route, so every read applies to it
    const w2 = world();
    const alex2 = alexFake({ cites: { [W_EARTH]: CITES_HIT } });
    const fake2 = feedFake(searchRoute(), pageRoute(CURATOR_SOURCE, PAGE_V2));
    const preprint = (f: any) => { f.rung = "preprint"; f.rung_history = f.rung_history.slice(0, 1); };
    const r2 = await runFast(w2, fake2, { findings: [finding("math-2026-0153", preprint), finding("earth-2026-0136", preprint)], openalex: alex2.reader });
    expect(fake2.calls.filter((u) => u.includes("erdosproblems"))).toEqual([CURATOR_SOURCE]);
    expect(alex2.calls).toHaveLength(2);
    expect(r2.proposals.map((p) => [p.finding_id, p.kind, p.to]).sort()).toEqual([["earth-2026-0136", "rerun_candidate", "checked"], ["math-2026-0153", "curator_record", "checked"]]);
  });

  it("does not read a Checked finding at all when every read that applies is for a route it holds", async () => {
    const w = world();
    const fake = feedFake(searchRoute({ "2608.99103": fx("mathlib/search-hit.json") }));
    // Checked on a merged proof: the mathlib search is its one read (no OpenAlex client), and a second machine proof is no second route
    const r = await runFast(w, fake, { findings: [finding("earth-2026-0136", heldVia("machine_proof"))], openalex: null });
    expect(fake.calls).toEqual([]);
    expect([r.read, r.not_reached, r.proposals, r.fast]).toEqual([[], [], [], {}]);
    expect(w.lines).toContain("rung watch fast routes: no finding to read this morning.");
  });

  it("reads no finding at all at a `fast_route_max` of 0", async () => {
    const w = world();
    const fake = feedFake();
    const r = await runFast(w, fake, { findings: ALL, config: withMax(0), openalex: alexFake().reader });
    expect(fake.calls).toEqual([]);
    expect([r.read, r.not_reached, r.proposals]).toEqual([[], [], []]);
  });

  it("does not propose an address again that was proposed for the finding, and does propose another; the finding has been read both times", async () => {
    const hit = feedFake(searchRoute({ [MATH_ARXIV]: fx("mathlib/search-hit.json") }));
    const w = world();
    const repeat = await runFast(w, hit, { findings: [finding(MATH_ID)], proposed: { [MATH_ID]: [PR_URL] } });
    expect(repeat.proposals).toEqual([]);
    expect(repeat.fast).toEqual({ [MATH_ID]: TODAY });
    expect(repeat.proposed).toEqual({ [MATH_ID]: [PR_URL] });
    const other = "https://github.com/leanprover-community/mathlib4/pull/990000";
    const w2 = world();
    const more = await runFast(w2, feedFake(searchRoute({ [MATH_ARXIV]: fx("mathlib/search-hit.json") })), { findings: [finding(MATH_ID)], proposed: { [MATH_ID]: [other] } });
    expect(more.proposals.map((p) => p.url)).toEqual([PR_URL]);
    expect(more.proposed).toEqual({ [MATH_ID]: [other, PR_URL] });
  });

  it("proposes a curator's page once: its address, as stored, stops a second proposal after a later change", async () => {
    const w = world();
    const r = await runFast(w, feedFake(searchRoute(), pageRoute(CURATOR_SOURCE, PAGE_V2)), {
      findings: [curatedFinding()], proposed: { "math-2026-0153": ["https://erdosproblems.com/ut-sample-0301"] },
    });
    expect(r.proposals).toEqual([]);
    expect(r.read).toContain("math-2026-0153");
  });

  it("makes at most 20 proposals in a morning, in finding order, and a finding over the cap keeps its turn and is not marked proposed", async () => {
    const { findings, archive } = curatorClaims(22);
    const w = world();
    const last = { [cloneId(22)]: "2026-10-05" };
    const fake = feedFake((url) => (url.startsWith("https://www.erdosproblems.com/") ? reply(PAGE_V2, url, "text/html") : null));
    const r = await runFast(w, fake, { findings, archive, config: withMax(30), last });
    expect(FAST_PROPOSALS_MAX).toBe(20);
    expect(r.proposals).toHaveLength(20);
    expect(r.proposals.map((p) => p.finding_id)).toEqual(Array.from({ length: 20 }, (_, i) => cloneId(i + 1)));
    expect(Object.keys(r.proposed).sort()).toEqual(Array.from({ length: 20 }, (_, i) => cloneId(i + 1)).sort());
    expect(r.read).toEqual(Array.from({ length: 20 }, (_, i) => cloneId(i + 1)));
    expect(r.not_reached).toEqual([cloneId(21), cloneId(22)]);
    expect(r.fast[cloneId(22)]).toBe("2026-10-05");
    expect(r.fast[cloneId(21)]).toBeUndefined();
    expect(w.lines.some((l) => l.includes(`${cloneId(21)} has a proposal over the morning's cap of 20`))).toBe(true);
  });

  it("gives back the whole `proposed` and `fast` maps with this morning's entries added, and changes nothing it was given", async () => {
    const w = world();
    const proposed = deepFreeze({ "bio-2026-0143": ["https://example.org/ut-sample/old"] });
    const last = deepFreeze({ "bio-2026-0143": "2026-10-01" as const, "chem-2026-0142": "2026-10-02" as const });
    const r = await runFast(w, feedFake(searchRoute({ [MATH_ARXIV]: fx("mathlib/search-hit.json") })), { findings: [finding(MATH_ID)], proposed, last });
    expect(r.proposed).toEqual({ "bio-2026-0143": ["https://example.org/ut-sample/old"], [MATH_ID]: [PR_URL] });
    expect(r.fast).toEqual({ "bio-2026-0143": "2026-10-01", "chem-2026-0142": "2026-10-02", [MATH_ID]: TODAY });
  });

  it("never throws: an error inside is logged, and the morning's fast part leaves the state as it was", async () => {
    const w = world();
    const stop = w.clock() + 2 * MIN;
    const ctx = feedCtx(w.root, { fetch: () => { throw new Error("a sample failure"); }, budget: fetchBudget(2 * MIN), deadline: stop, now: w.clock });
    const r = await fastRouteWatch({
      root: w.root, date: TODAY, config: BASE_CONFIG, findings: [finding(MATH_ID)], archive: BASELINE, ctx, stop, proposed: { [MATH_ID]: ["https://example.org/ut-sample/old"] },
      last: { [MATH_ID]: "2026-10-03" }, openalex: null, log: (l) => w.lines.push(l),
    });
    expect(r.proposals).toEqual([]);
    expect(r.fast).toEqual({ [MATH_ID]: "2026-10-03" });
    expect(r.proposed).toEqual({ [MATH_ID]: ["https://example.org/ut-sample/old"] });
    expect(w.lines.some((l) => l.includes("stopped by an error (a sample failure)"))).toBe(true);
  });

  it("stops at the time of its own: a request after the 2 minutes is not sent", async () => {
    const w = world();
    const fake = feedFake((url) => {
      if (!url.startsWith(SEARCH)) return null;
      w.clock.jump(2 * MIN + 1000);
      return reply(EMPTY_SEARCH, url);
    });
    const r = await runFast(w, fake, { findings: clones(2) });
    expect(fake.calls).toHaveLength(1);
    expect(r.read).toEqual([cloneId(1)]);
    expect(r.not_reached).toEqual([cloneId(2)]);
  });

  it("marks every proposal it makes as the schema wants, with a fixed note of at most 300 characters and an https address", async () => {
    const w = world();
    const alex = alexFake({ cites: { [W_EARTH]: CITES_HIT, [W_MATH]: CITES_HIT } });
    const fake = feedFake(searchRoute({ [MATH_ARXIV]: fx("mathlib/search-hit.json") }), pageRoute(CURATOR_SOURCE, PAGE_V2));
    const r = await runFast(w, fake, { findings: [finding(MATH_ID), curatedFinding(), openFinding()], openalex: alex.reader });
    expect(r.proposals.map((p) => p.kind).sort()).toEqual(["curator_record", "proof_accepted", "rerun_candidate", "rerun_candidate"]);
    for (const p of r.proposals) {
      expect(RungProposal.safeParse(p).success).toBe(true);
      expect(p.note.length).toBeLessThanOrEqual(300);
      expect(p.note).toBe(FAST_PROPOSAL_NOTES[p.kind as keyof typeof FAST_PROPOSAL_NOTES]);
      expect(p.url!.startsWith("https://")).toBe(true);
      expect(PROPOSAL_ORDER).toContain(p.kind);
    }
  });
});

// ── The rung watch with the fast routes ─────────────────────────────────────────────────────────

describe("recheckFindings() with the fast routes (SPEC §5.8, §8.9)", () => {
  let copies: SampleCopy[] = [];
  afterEach(() => {
    for (const c of copies) c.dispose();
    copies = [];
  });

  /** A copy of the busy sample that holds only `keep`, with the curator's stored hash for the sample's curator page. */
  function rig(keep: readonly string[], extra: (copy: SampleCopy) => void = () => {}) {
    const copy = new SampleCopy(SITE_BUSY_DIR);
    copies.push(copy);
    for (const f of fs.readdirSync(copy.abs("findings"))) if (!keep.includes(f.replace(/\.json$/, ""))) copy.remove(`findings/${f}`);
    copy.editJson("archive-index.json", (a) => {
      Object.assign(a.urls[curatorKey(CURATOR_SOURCE)], { sha256: hashOf(PAGE_V1), hashed_at: "2026-10-19T03:15:00+08:00" });
    });
    // The two sample findings that stand on the routes of the reads being tested get a peer-reviewed Checked entry (see `heldVia()`).
    for (const id of ["math-2026-0153", "earth-2026-0136"]) if (keep.includes(id)) copy.editJson(`findings/${id}.json`, heldVia("peer_review"));
    extra(copy);
    return { copy, root: tempDir("ut-recheck-fast-"), clock: testClock(T0), lines: [] as string[] };
  }
  type Rig = ReturnType<typeof rig>;

  const stateFile = (root: string): string => path.join(root, "cache", "rung-watch.json");

  async function watch(r: Rig, fake: ReturnType<typeof feedFake>, over: Partial<Parameters<typeof recheckFindings>[0]> = {}) {
    const result = await recheckFindings({
      root: r.root, date: TODAY, contentDir: r.copy.dir, config: BASE_CONFIG, now: r.clock, fetch: fake.fetch, log: (l) => r.lines.push(l), writeState: true, ...over,
    });
    return { ...result, calls: fake.calls, opts: fake.opts };
  }

  const THREE = ["math-2026-0151", "math-2026-0153", "earth-2026-0136"];
  const threeFake = () => feedFake(searchRoute({ [MATH_ARXIV]: fx("mathlib/search-hit.json") }), pageRoute(CURATOR_SOURCE, PAGE_V2));

  it("runs the three reads after the usual checks, adds their proposals to the watch's own in the proposals' order, and writes `proposed` and `fast` with the rest", async () => {
    const r = rig(THREE);
    const alex = alexFake({ cites: { [W_EARTH]: CITES_HIT } });
    const w = await watch(r, threeFake(), { openalex: alex.reader });
    expect(w.proposals.map((p) => [p.kind, p.finding_id])).toEqual([["proof_accepted", MATH_ID], ["curator_record", "math-2026-0153"], ["rerun_candidate", "earth-2026-0136"]]);
    const ids = [...THREE].sort(compareFindingIds);
    // the mathlib search is made for the two mathematics findings only: the earth science one is read for its rerun alone
    expect(w.fast).toEqual({ read: ids, not_reached: [], proposals: 3, requests: { mathlib_prs: 2, openalex: 3, curator: 1 } });
    const state = readRungWatchState(r.root);
    expect(Object.keys(state.fast)).toEqual(ids);
    expect(Object.values(state.fast)).toEqual([TODAY, TODAY, TODAY]);
    expect(state.proposed).toEqual({
      "earth-2026-0136": ["https://doi.org/10.1000/ut-sample-rerun-0001"], "math-2026-0151": [PR_URL], "math-2026-0153": ["https://erdosproblems.com/ut-sample-0301"],
    });
    expect(r.lines.some((l) => l.startsWith("rung watch fast routes: 3 of 3 findings read, 3 proposals"))).toBe(true);
    // the next morning proposes none of them again, and reads the same three
    r.clock.jump(24 * 60 * MIN);
    const again = await watch(r, threeFake(), { openalex: alex.reader, date: "2026-10-21" });
    expect(again.proposals.filter((p) => ["proof_accepted", "curator_record", "rerun_candidate"].includes(p.kind))).toEqual([]);
    expect(again.fast!.read).toEqual(ids);
  });

  it("does not run at a `fast_route_max` of 0: no request to GitHub or OpenAlex, no fast part in the result, and the state file is left as it was", async () => {
    const r = rig(THREE);
    writeRungWatch(r.root, { checked: {}, proposed: { "math-2026-0151": ["https://example.org/ut-sample/kept"] }, fast: { "math-2026-0151": "2026-10-01" } });
    const alex = alexFake();
    const fake = threeFake();
    const w = await watch(r, fake, { config: withMax(0), openalex: alex.reader });
    expect(w.fast).toBeNull();
    expect(alex.calls).toEqual([]);
    expect(fake.calls.filter((u) => u.startsWith(SEARCH) || u.includes("erdosproblems"))).toEqual([]);
    expect(readRungWatchState(r.root).proposed).toEqual({ "math-2026-0151": ["https://example.org/ut-sample/kept"] });
    expect(readRungWatchState(r.root).fast).toEqual({ "math-2026-0151": "2026-10-01" });
  });

  it("leaves the usual watch's result as it is whether or not the fast routes run", async () => {
    const off = rig(THREE);
    const on = rig(THREE);
    const a = await watch(off, threeFake(), { config: withMax(0) });
    const b = await watch(on, threeFake(), { openalex: null });
    for (const key of ["script", "listed", "findings_checked", "not_reached", "checked"] as const) expect(b[key], key).toEqual(a[key]);
    expect(readRungWatchState(on.root).checked).toEqual(readRungWatchState(off.root).checked);
  });

  it("writes nothing of the fast routes' state without `writeState`", async () => {
    const r = rig(THREE);
    const w = await watch(r, threeFake(), { writeState: false, openalex: null });
    expect(w.fast!.read.length).toBeGreaterThan(0);
    expect(fs.existsSync(stateFile(r.root))).toBe(false);
  });

  it("gives the fast routes 2 minutes of their own after an usual part that used nearly its 3, and stops them at the 2", async () => {
    const r = rig([MATH_ID]);
    r.copy.write("findings/math-2026-0901.json", clones(1)[0]!);
    const fake = feedFake(
      (url) => {
        if (!url.startsWith("https://export.arxiv.org/")) return null;
        r.clock.jump(2.9 * MIN);
        return reply(fx("arxiv/id-list.xml"), url, "application/atom+xml");
      },
      (url) => {
        if (!url.startsWith(SEARCH)) return null;
        r.clock.jump(2 * MIN + 1000);
        return reply(EMPTY_SEARCH, url);
      },
    );
    const w = await watch(r, fake, { openalex: null });
    // the search of the first finding was asked although the usual part had used 2.9 of its 3 minutes; the second finding's was not, the 2 minutes being gone
    expect(askedSearchIds(fake.calls)).toEqual([MATH_ARXIV]);
    expect(w.fast!.read).toEqual([MATH_ID]);
    expect(w.fast!.not_reached).toEqual([cloneId(1)]);
  });

  it("ends the fast routes where the run's limit ends them, and skips them with a line when under 5 seconds are left", async () => {
    const r = rig([MATH_ID]);
    const none = await watch(r, feedFake(), { endLimit: r.clock() + 3000, openalex: null });
    expect(none.fast).toBeNull();
    expect(r.lines).toContain("rung watch fast routes: no time left; they were not run.");
    const r2 = rig([MATH_ID]);
    r2.copy.write("findings/math-2026-0901.json", clones(1)[0]!);
    const fake = feedFake((url) => {
      if (!url.startsWith(SEARCH)) return null;
      r2.clock.jump(31_000);
      return reply(EMPTY_SEARCH, url);
    });
    const some = await watch(r2, fake, { endLimit: r2.clock() + 30_000, openalex: null });
    expect(askedSearchIds(fake.calls)).toEqual([MATH_ARXIV]);
    expect(some.fast!.not_reached).toEqual([cloneId(1)]);
  });

  it("builds the OpenAlex client when it is first asked, adds the key on the wire only, and records no key anywhere", async () => {
    const KEY = "ut-sample-openalex-key";
    const r = rig(["earth-2026-0136"]);
    const fake = feedFake(
      searchRoute(),
      (url) => (url.startsWith("https://api.openalex.org/works?filter=doi:") ? reply(WORKS_BY_DOI, url) : null),
      (url) => (url.startsWith("https://api.openalex.org/works?filter=cites:") ? reply(CITES_HIT, url) : null),
    );
    const w = await watch(r, fake, { openalexKey: KEY });
    const alexCalls = fake.calls.filter((u) => u.startsWith("https://api.openalex.org/"));
    expect(alexCalls).toHaveLength(2);
    for (const u of alexCalls) expect(u.endsWith(`&api_key=${KEY}`)).toBe(true);
    expect(w.proposals.map((p) => p.kind)).toContain("rerun_candidate");
    const { calls: _calls, opts: _opts, ...result } = w;
    expect(JSON.stringify(result)).not.toContain(KEY);
    expect(r.lines.join("\n")).not.toContain(KEY);
    expect(fs.readFileSync(stateFile(r.root), "utf8")).not.toContain(KEY);
    // keyless: no key on the wire
    const r2 = rig(["earth-2026-0136"]);
    const fake2 = feedFake(searchRoute(), (url) => (url.startsWith("https://api.openalex.org/works?filter=doi:") ? reply(WORKS_BY_DOI, url) : null));
    await watch(r2, fake2, {});
    expect(fake2.calls.filter((u) => u.startsWith("https://api.openalex.org/")).every((u) => !u.includes("api_key"))).toBe(true);
    expect(fake2.calls.some((u) => u.startsWith("https://api.openalex.org/"))).toBe(true);
    // a morning with no finding to look up asks no client to be built, and `openalex: null` asks none either
    const r3 = rig(["earth-2026-0136"]);
    const fake3 = feedFake(searchRoute());
    await watch(r3, fake3, { openalex: null });
    expect(fake3.calls.some((u) => u.includes("openalex"))).toBe(false);
  });

  it("still returns a result when the fast routes fail inside: the usual watch goes on and says so", async () => {
    const r = rig(THREE);
    const broken: OpenAlexReader = { request: () => { throw new TypeError("a sample failure"); } };
    const w = await watch(r, threeFake(), { openalex: broken });
    expect(w.listed).toBeGreaterThan(0);
    expect(w.fast).not.toBeNull();
    expect(w.fast!.read).not.toContain("earth-2026-0136");
  });

  describe("forgetProposed(): taking a morning's proposals back when the filing pass did not see them", () => {
    const seed = (root: string) =>
      writeRungWatch(root, {
        checked: { "math-2026-0151": "2026-10-19" },
        proposed: { "math-2026-0151": [PR_URL, "https://example.org/ut-sample/b"], "math-2026-0153": ["https://erdosproblems.com/ut-sample-0301"] },
        fast: { "math-2026-0151": TODAY, "math-2026-0153": TODAY, "earth-2026-0136": "2026-10-01" },
      });

    it("removes each address and the finding's fast stamp, so the finding is read first and the address proposed again", () => {
      const root = tempDir("ut-forget-");
      seed(root);
      const removed = forgetProposed(root, [
        { finding_id: "math-2026-0151", url: PR_URL },
        { finding_id: "math-2026-0153", url: "https://erdosproblems.com/ut-sample-0301" },
      ]);
      expect(removed).toBe(2);
      const state = readRungWatchState(root);
      expect(state.proposed).toEqual({ "math-2026-0151": ["https://example.org/ut-sample/b"] });
      expect(state.fast).toEqual({ "earth-2026-0136": "2026-10-01" });
      expect(state.checked).toEqual({ "math-2026-0151": "2026-10-19" });
    });

    it("takes nothing back for a proposal of another kind: an address the fast routes never remembered leaves the finding's list and its stamp as they were", () => {
      const root = tempDir("ut-forget-");
      seed(root);
      const before = fs.readFileSync(stateFile(root), "utf8");
      // the run's proposals hold the watch's own as well (a correction's notice, a page that changed): the finding has a remembered list, and this address is not in it
      expect(forgetProposed(root, [{ finding_id: "math-2026-0151", url: "https://doi.org/10.1000/ut-sample-correction" }])).toBe(0);
      expect(fs.readFileSync(stateFile(root), "utf8")).toBe(before);
      // beside a proposal that is remembered, it still changes nothing of its own finding
      expect(forgetProposed(root, [
        { finding_id: "math-2026-0151", url: PR_URL },
        { finding_id: "math-2026-0153", url: "https://doi.org/10.1000/ut-sample-correction" },
      ])).toBe(1);
      const state = readRungWatchState(root);
      expect(state.proposed).toEqual({ "math-2026-0151": ["https://example.org/ut-sample/b"], "math-2026-0153": ["https://erdosproblems.com/ut-sample-0301"] });
      expect(state.fast).toEqual({ "math-2026-0153": TODAY, "earth-2026-0136": "2026-10-01" });
    });

    it("changes only the keys it names, and nothing for no proposals, an unknown finding or a missing file", () => {
      const root = tempDir("ut-forget-");
      expect(forgetProposed(root, [{ finding_id: "math-2026-0151", url: PR_URL }])).toBe(0);
      expect(fs.existsSync(stateFile(root))).toBe(false);
      seed(root);
      const before = fs.readFileSync(stateFile(root), "utf8");
      expect(forgetProposed(root, [])).toBe(0);
      expect(forgetProposed(root, [{ finding_id: "bio-2026-0143", url: PR_URL }])).toBe(0);
      expect(fs.readFileSync(stateFile(root), "utf8")).toBe(before);
    });

    it("reads a proposal back after the forgetting: the next morning's read of the same hit proposes it again", async () => {
      const w = world();
      const hit = () => feedFake(searchRoute({ [MATH_ARXIV]: fx("mathlib/search-hit.json") }));
      const first = await runFast(w, hit(), { findings: [finding(MATH_ID)] });
      writeRungWatch(w.root, { checked: {}, proposed: first.proposed, fast: first.fast });
      forgetProposed(w.root, first.proposals);
      const state = readRungWatchState(w.root);
      const second = await runFast(world(), hit(), { findings: [finding(MATH_ID)], proposed: state.proposed, last: state.fast, date: "2026-10-21" });
      expect(second.proposals.map((p) => p.url)).toEqual([PR_URL]);
    });
  });
});
