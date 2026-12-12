// The deploy check (scripts/lib/deploy.ts; SPEC §8.2 stage 10 and its TIMEOUTS, §6's `ut-edition` meta). Every GET goes to an injected
// fetchImpl (a scripted one here, the harness router in one case), never the network; the wait runs on a test clock whose sleep jumps
// it, so no case waits 20 s for real. `deployWaitMs()` is §8.2's `deployWait`. R3: a Saturday's check also reads the `ut-issue` meta from the same GET
// (`issueDate`, `shows_issue`, `deployShortfall()`), and both meta names are pinned to the ones `lib/site-meta.ts` writes.

import { afterEach, describe, expect, it, vi } from "vitest";
import run from "@/config/run.json";
import { at } from "@/lib/dates";
import type { Issue } from "@/lib/schema/issue";
import { siteUrl } from "@/lib/site";
import type { Edition } from "@/lib/vocab";
import { MIN, P3_LIMITS, testClock } from "@/scripts/lib/clock";
import { EDITION_META_NAME as SITE_EDITION_META_NAME, ISSUE_META_NAME as SITE_ISSUE_META_NAME, editionMarker, issueMarker } from "@/lib/site-meta";
import {
  DEPLOY_WAIT_ENV, EDITION_META_NAME, ISSUE_META_NAME, deployShortfall, deployWaitMs, parseEditionMeta, parseIssueMeta, waitForEdition, type EditionMeta,
} from "@/scripts/lib/deploy";
import { inRoot, makeHarness, type Harness } from "./helpers/harness";

const D = "2026-10-14";
const SITE = siteUrl();

const page = (meta: string | null) =>
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">${meta ?? ""}<title>Unveiling Tracker</title></head><body><p>SAMPLE</p></body></html>`;
const metaTag = (m: EditionMeta) => `<meta name="ut-edition" content="${m.date} ${m.edition} ${m.published_at}">`;
const shown = (edition: Edition, date = D): EditionMeta => ({ date, edition, published_at: `${date}T03:56:44+08:00` });

/** A page that carries both markers: `edition` may be null (no ut-edition meta) and `issue` may be null (no ut-issue meta). */
interface Both { edition: EditionMeta | null; issue: string | null }
type Answer = EditionMeta | Both | null | 404 | "throw";
const isBoth = (a: Answer): a is Both => a !== null && a !== 404 && a !== "throw" && "issue" in a;
const issueTag = (date: string) => `<meta name="ut-issue" content="${date}">`;

interface Call { url: string; method: string; signal: AbortSignal | null; init: RequestInit }

/** A fetch that answers each GET with the next item: a meta, null (a 200 page with no meta), 404, or "throw". The last item repeats. */
function scripted(answers: Answer[]) {
  const calls: Call[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? "GET", signal: init?.signal ?? null, init: init ?? {} });
    const a = answers[Math.min(calls.length - 1, answers.length - 1)];
    if (a === "throw") throw new TypeError("fetch failed");
    if (a === 404) return new Response("Not found", { status: 404 });
    if (a !== null && isBoth(a)) return new Response(page(`${a.edition ? metaTag(a.edition) : ""}${a.issue ? issueTag(a.issue) : ""}`), { status: 200, headers: { "Content-Type": "text/html" } });
    return new Response(page(a ? metaTag(a) : null), { status: 200, headers: { "Content-Type": "text/html" } });
  }) as typeof fetch;
  return { impl, calls };
}

function clockAt(hhmm: string) {
  const clock = testClock(at(D, hhmm));
  return { clock, sleep: async (ms: number) => clock.jump(ms) };
}

let h: Harness | null = null;
const savedEnv = process.env[DEPLOY_WAIT_ENV];
afterEach(() => {
  h?.dispose();
  h = null;
  vi.useRealTimers();
  if (savedEnv === undefined) delete process.env[DEPLOY_WAIT_ENV];
  else process.env[DEPLOY_WAIT_ENV] = savedEnv;
});

describe("waitForEdition", () => {
  it("sees D and the edition: returns at that GET with ready_at set and shows true", async () => {
    const { clock, sleep } = clockAt("03:58");
    const t0 = clock();
    const { impl, calls } = scripted([404, shown("data_only"), shown("full")]);
    const d = await waitForEdition(D, "full", 8 * MIN, { now: clock, fetchImpl: impl, sleep });
    expect(d).toMatchObject({ shows: true, shows_date: D, shows_edition: "full" });
    expect(calls).toHaveLength(3);
    expect(calls.every((c) => c.url === `${SITE}/` && c.method === "GET" && c.signal !== null)).toBe(true);
    const ready = Date.parse(d.ready_at!);
    expect(ready).toBeGreaterThanOrEqual(t0 + 40_000 - 1_000);
    expect(ready).toBeLessThan(t0 + 40_000 + 5_000);
    expect(d.ready_at).toMatch(/^2026-10-14T03:58:\d\d\+08:00$/);
  });

  it("reads the site's address from siteUrl() and sends the project's user agent, with no cache and redirects followed", async () => {
    const { clock } = clockAt("03:58");
    const { impl, calls } = scripted([shown("full")]);
    await waitForEdition(D, "full", 0, { now: clock, fetchImpl: impl });
    expect(calls[0]!.url).toBe(`${run.site.url.replace(/\/+$/, "")}/`);
    expect(calls[0]!.init).toMatchObject({
      method: "GET", redirect: "follow", cache: "no-store", headers: { Accept: "text/html", "User-Agent": run.user_agent } });
    expect(run.user_agent).toMatch(/^UnveilingTracker\//);
  });

  it("uses the site address it is given, with trailing slashes trimmed to exactly one", async () => {
    for (const site of ["https://example.test", "https://example.test/", "https://example.test///"]) {
      const { clock } = clockAt("03:58");
      const { impl, calls } = scripted([shown("full")]);
      await waitForEdition(D, "full", 0, { now: clock, fetchImpl: impl, siteUrl: site });
      expect(calls[0]!.url, site).toBe("https://example.test/");
    }
  });

  it("against the harness router: the site's meta for D, and a 404 before any brief", async () => {
    h = makeHarness();
    const harness = h;
    await inRoot(harness, async () => {
      harness.site(shown("partial"));
      expect(await waitForEdition(D, "partial", 0, { now: harness.clock, fetchImpl: harness.deps.fetchImpl })).toMatchObject({
        shows: true, shows_date: D, shows_edition: "partial" });
      harness.site("from-remote");   // no briefs/D.json on the remote: 404
      expect(await waitForEdition(D, "data_only", 0, { now: harness.clock, fetchImpl: harness.deps.fetchImpl })).toEqual({
        ready_at: null, shows_date: null, shows_edition: null, shows: false, shows_issue: null });
    });
    expect(harness.requests().filter((r) => r.url === `${SITE}/`)).toHaveLength(2);
  });

  it("a wrong edition until the end: shows false, the last response's fields filled, a GET every 20 s and one at the end", async () => {
    const { clock, sleep } = clockAt("04:10");
    const { impl, calls } = scripted([shown("full", "2026-10-13"), shown("data_only")]);
    const d = await waitForEdition(D, "full", 60_000, { now: clock, fetchImpl: impl, sleep });
    expect(d).toEqual({ ready_at: null, shows_date: D, shows_edition: "data_only", shows: false, shows_issue: null });
    expect(calls).toHaveLength(4);   // at 0, 20, 40 and 60 s

    // A last GET that fails leaves the fields of the last response that arrived.
    const c2 = clockAt("04:10");
    const s2 = scripted([shown("data_only"), "throw"]);
    expect(await waitForEdition(D, "full", 30_000, { now: c2.clock, fetchImpl: s2.impl, sleep: c2.sleep })).toEqual({
      ready_at: null, shows_date: D, shows_edition: "data_only", shows: false, shows_issue: null });
    expect(s2.calls).toHaveLength(3);   // at 0, 20 and 30 s
    // A page without the meta is a response that shows nothing.
    const c3 = clockAt("04:10");
    expect(await waitForEdition(D, "full", 20_000, { now: c3.clock, fetchImpl: scripted([shown("data_only"), null]).impl, sleep: c3.sleep }))
      .toEqual({ ready_at: null, shows_date: null, shows_edition: null, shows: false, shows_issue: null });
  });

  it("the right date with the wrong edition does not match, and neither does the right edition for another date", async () => {
    const { clock, sleep } = clockAt("04:10");
    expect(await waitForEdition(D, "full", 20_000, { now: clock, fetchImpl: scripted([shown("partial")]).impl, sleep })).toMatchObject({ shows: false });
    expect(await waitForEdition(D, "full", 20_000, { now: clock, fetchImpl: scripted([shown("full", "2026-10-15")]).impl, sleep })).toMatchObject({ shows: false });
    expect(await waitForEdition(D, "data_only", 20_000, { now: clock, fetchImpl: scripted([shown("data_only")]).impl, sleep })).toMatchObject({ shows: true });
  });

  it("a request that fails does not end the wait: the next poll can still match", async () => {
    const { clock, sleep } = clockAt("04:10");
    const { impl, calls } = scripted(["throw", 404, shown("full")]);
    const d = await waitForEdition(D, "full", 5 * MIN, { now: clock, fetchImpl: impl, sleep });
    expect(d.shows).toBe(true);
    expect(calls).toHaveLength(3);
  });

  it("sleeps the poll interval (20 s) between GETs and no longer than the time left", async () => {
    const { clock, sleep } = clockAt("04:10");
    const slept: number[] = [];
    const { impl } = scripted([404]);
    await waitForEdition(D, "full", 50_000, { now: clock, fetchImpl: impl, sleep: async (ms) => { slept.push(ms); await sleep(ms); } });
    // The test clock also moves with real time, so the last sleep is the 10 s that remain less the few ms the test itself took.
    expect(slept).toHaveLength(3);
    expect(slept.slice(0, 2)).toEqual([20_000, 20_000]);
    expect(slept[2]).toBeLessThanOrEqual(10_000);
    expect(slept[2]).toBeGreaterThan(9_500);
    expect(P3_LIMITS.deployPollMs).toBe(20_000);
  });

  it("honours a poll interval and a GET limit it is given, and a poll interval below 1 ms is raised to 1", async () => {
    const { clock, sleep } = clockAt("04:10");
    const slept: number[] = [];
    const { impl, calls } = scripted([404]);
    await waitForEdition(D, "full", 5_000, { now: clock, fetchImpl: impl, pollMs: 2_000, sleep: async (ms) => { slept.push(ms); await sleep(ms); } });
    expect(slept).toHaveLength(3);
    expect(slept.slice(0, 2)).toEqual([2_000, 2_000]);
    expect(slept[2]).toBeLessThanOrEqual(1_000);
    expect(slept[2]).toBeGreaterThan(500);
    expect(calls).toHaveLength(4);
    const c = clockAt("04:10");
    const s: number[] = [];
    await waitForEdition(D, "full", 3, { now: c.clock, fetchImpl: scripted([404]).impl, pollMs: 0, sleep: async (ms) => { s.push(ms); await c.sleep(ms); } });
    expect(s.every((ms) => ms >= 1)).toBe(true);
    // With plenty of time left the raised interval is exactly 1 ms (also for a negative one), not 0 and not more.
    for (const pollMs of [0, -50]) {
      const c2 = clockAt("04:10");
      const s2: number[] = [];
      await waitForEdition(D, "full", 5_000, { now: c2.clock, fetchImpl: scripted([404]).impl, pollMs, sleep: async (ms) => { s2.push(ms); await c2.sleep(ms); } });
      expect(s2.length, String(pollMs)).toBeGreaterThan(2);
      expect(s2[0], String(pollMs)).toBe(1);
    }
  });

  it("the end of the wait is exact on a clock that moves only when the wait sleeps: a GET at every poll and one at the end, none after it", async () => {
    const run1 = async (maxMs: number, pollMs?: number) => {
      let t = at(D, "04:10");
      const slept: number[] = [];
      const { impl, calls } = scripted([404]);
      await waitForEdition(D, "full", maxMs, { now: () => t, fetchImpl: impl, pollMs, sleep: async (ms) => { slept.push(ms); t += ms; } });
      return { slept, gets: calls.length };
    };
    // Exactly the time of one poll: a GET at 0 and one at 20 s, then nothing is left.
    expect(await run1(20_000)).toEqual({ slept: [20_000], gets: 2 });
    // One ms more: a short sleep of 1 ms and a third GET.
    expect(await run1(20_001)).toEqual({ slept: [20_000, 1], gets: 3 });
    // One ms less than a poll: the sleep is cut to what is left, and the GET after it is the last.
    expect(await run1(19_999)).toEqual({ slept: [19_999], gets: 2 });
    // The smallest wait: 1 ms is one sleep of 1 ms and a second GET.
    expect(await run1(1)).toEqual({ slept: [1], gets: 2 });
    expect(await run1(1, 0)).toEqual({ slept: [1], gets: 2 });
    // A shorter poll interval than the default.
    expect(await run1(5_000, 2_000)).toEqual({ slept: [2_000, 2_000, 1_000], gets: 4 });
  });

  it("with no sleep given it waits for real: a second GET only when the 20 s have passed (fake timers)", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response(page(null), { status: 200 });
    }) as typeof fetch;
    let done = false;
    const p = waitForEdition(D, "full", 60_000, { now: () => Date.now(), fetchImpl }).then((d) => { done = true; return d; });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(P3_LIMITS.deployPollMs - 1);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toBe(2);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(calls).toBe(4);   // at 0, 20, 40 and 60 s
    expect(done).toBe(true);
    expect(await p).toEqual({ ready_at: null, shows_date: null, shows_edition: null, shows: false, shows_issue: null });
  });

  it("maxMs 0 (or less, not a number or not finite) makes one GET only", async () => {
    for (const maxMs of [0, -5_000, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const { clock, sleep } = clockAt("04:28");
      const slept: number[] = [];
      const { impl, calls } = scripted([shown("data_only")]);
      const d = await waitForEdition(D, "full", maxMs, { now: clock, fetchImpl: impl, sleep: async (ms) => { slept.push(ms); await sleep(ms); } });
      expect(calls, String(maxMs)).toHaveLength(1);
      expect(slept).toEqual([]);
      expect(d).toEqual({ ready_at: null, shows_date: D, shows_edition: "data_only", shows: false, shows_issue: null });
    }
  });

  it("with nothing published for D (edition null), a site that shows another day matches it, with ready_at still null; one claiming D does not", async () => {
    const { clock } = clockAt("04:28");
    expect(await waitForEdition(D, null, 0, { now: clock, fetchImpl: scripted([shown("full", "2026-10-13")]).impl })).toEqual({
      ready_at: null, shows_date: "2026-10-13", shows_edition: "full", shows: true, shows_issue: null });
    expect(await waitForEdition(D, null, 0, { now: clock, fetchImpl: scripted([404]).impl })).toEqual({
      ready_at: null, shows_date: null, shows_edition: null, shows: true, shows_issue: null });
    expect(await waitForEdition(D, null, 0, { now: clock, fetchImpl: scripted([null]).impl })).toMatchObject({ shows: true });
    expect(await waitForEdition(D, null, 0, { now: clock, fetchImpl: scripted([shown("data_only")]).impl })).toMatchObject({ shows: false });
    // A request that fails shows nothing, so it neither matches nor claims D.
    expect(await waitForEdition(D, null, 0, { now: clock, fetchImpl: scripted(["throw"]).impl })).toEqual({
      ready_at: null, shows_date: null, shows_edition: null, shows: false, shows_issue: null });
  });

  it("each GET is cut at 15 s: the request is aborted and the wait goes on", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | null = null;
    let calls = 0;
    const hang = ((_: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      signal = init?.signal ?? null;
      return new Promise<Response>(() => {});   // never answers, and ignores the signal
    }) as typeof fetch;
    const now = () => at(D, "04:12");
    let done = false;
    const p = waitForEdition(D, "full", 0, { now, fetchImpl: hang }).then((d) => { done = true; return d; });
    await vi.advanceTimersByTimeAsync(P3_LIMITS.deployGetMs - 1);
    expect(done).toBe(false);
    expect(signal!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(signal!.aborted).toBe(true);
    expect(calls).toBe(1);
    expect(await p).toEqual({ ready_at: null, shows_date: null, shows_edition: null, shows: false, shows_issue: null });
    expect(P3_LIMITS.deployGetMs).toBe(15_000);
  });

  it("a GET that honours the abort and rejects is also a response that did not arrive", async () => {
    vi.useFakeTimers();
    const onAbort = ((_: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    })) as typeof fetch;
    const p = waitForEdition(D, "full", 0, { now: () => at(D, "04:12"), fetchImpl: onAbort, getMs: 5_000 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await p).toEqual({ ready_at: null, shows_date: null, shows_edition: null, shows: false, shows_issue: null });
  });

  it("a cut GET is followed by the next poll, with the default 20 s between GETs", async () => {
    vi.useFakeTimers();
    let t = at(D, "04:12");
    const now = () => t;
    let calls = 0;
    const fetchImpl = ((_: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      if (calls === 1) return new Promise<Response>(() => {});
      expect(init?.signal?.aborted).toBe(false);
      return Promise.resolve(new Response(page(metaTag(shown("full"))), { status: 200 }));
    }) as typeof fetch;
    const p = waitForEdition(D, "full", 120_000, {
      now, fetchImpl, sleep: async (ms) => { t += ms; await new Promise((r) => setTimeout(r, ms)); },
    });
    await vi.advanceTimersByTimeAsync(15_000);   // the first GET is cut
    t += 15_000;
    await vi.advanceTimersByTimeAsync(20_000);   // the poll interval
    const d = await p;
    expect(calls).toBe(2);
    expect(d).toMatchObject({ shows: true, shows_edition: "full" });
  });

  it("reads a page only for its one meta: a page that holds another edition's text is data, not a match", async () => {
    const { clock } = clockAt("04:12");
    const decoy = (async () => new Response(`<html><body>ut-edition ${D} full ${D}T03:56:44+08:00 <!-- ${D} full --></body></html>`, { status: 200 })) as typeof fetch;
    expect(await waitForEdition(D, "full", 0, { now: clock, fetchImpl: decoy })).toMatchObject({ shows: false, shows_date: null });
  });
});

describe("deployWaitMs (§8.2's deployWait)", () => {
  const now = at(D, "03:58");
  const endLimit = at(D, "04:25");

  it("is the configured wait in minutes when the variable is not set (8 minutes in config/run.json)", () => {
    expect(run.budgets.deploy_wait_minutes).toBe(8);
    expect(deployWaitMs({ env: {}, minutes: run.budgets.deploy_wait_minutes, endLimit, now })).toBe(8 * MIN);
    expect(deployWaitMs({ env: {}, minutes: 3, endLimit, now })).toBe(3 * MIN);
  });

  it("takes UT_DEPLOY_WAIT_MS in ms in place of the configured minutes", () => {
    expect(DEPLOY_WAIT_ENV).toBe("UT_DEPLOY_WAIT_MS");
    expect(deployWaitMs({ env: { UT_DEPLOY_WAIT_MS: "0" }, minutes: 8, endLimit, now })).toBe(0);
    expect(deployWaitMs({ env: { UT_DEPLOY_WAIT_MS: "45000" }, minutes: 8, endLimit, now })).toBe(45_000);
    expect(deployWaitMs({ env: { UT_DEPLOY_WAIT_MS: " 1000 " }, minutes: 8, endLimit, now })).toBe(1_000);
  });

  it("ignores a blank or non-numeric variable", () => {
    for (const bad of ["", "   ", "soon", "8m", "NaN", "Infinity", "-Infinity"]) {
      expect(deployWaitMs({ env: { UT_DEPLOY_WAIT_MS: bad }, minutes: 8, endLimit, now }), JSON.stringify(bad)).toBe(8 * MIN);
    }
    expect(deployWaitMs({ env: { UT_DEPLOY_WAIT_MS: undefined }, minutes: 8, endLimit, now })).toBe(8 * MIN);
  });

  it("is 0, never NaN, when the minutes, the limit or the clock is not a number (waitForEdition() then makes one GET)", () => {
    expect(deployWaitMs({ env: {}, minutes: Number.NaN, endLimit, now })).toBe(0);
    expect(deployWaitMs({ env: {}, minutes: 8, endLimit: Number.NaN, now })).toBe(0);
    expect(deployWaitMs({ env: {}, minutes: 8, endLimit, now: Number.NaN })).toBe(0);
    expect(deployWaitMs({ env: { UT_DEPLOY_WAIT_MS: "45000" }, minutes: 8, endLimit, now: Number.NaN })).toBe(0);
    // A wait with no end at all (endless minutes and an endless limit) is not a number of ms to sleep: 0, one GET.
    expect(deployWaitMs({ env: {}, minutes: Number.POSITIVE_INFINITY, endLimit: Number.POSITIVE_INFINITY, now })).toBe(0);
    // A limit with no end (a run with no deadline) leaves the configured wait whole.
    expect(deployWaitMs({ env: {}, minutes: 8, endLimit: Number.POSITIVE_INFINITY, now })).toBe(8 * MIN);
    expect(deployWaitMs({ env: { UT_DEPLOY_WAIT_MS: "45000" }, minutes: 8, endLimit: Number.POSITIVE_INFINITY, now })).toBe(45_000);
  });

  it("is cut to endLimit less now less 90 s: min(UT_DEPLOY_WAIT_MS, endLimit - now - 90 s)", () => {
    expect(P3_LIMITS.deployReserveMs).toBe(90_000);
    // 27 min left, less 90 s: the configured 8 minutes fits.
    expect(deployWaitMs({ env: {}, minutes: 8, endLimit, now })).toBe(8 * MIN);
    // 04:20: 5 min left, less 90 s is 3 min 30 s.
    expect(deployWaitMs({ env: {}, minutes: 8, endLimit, now: at(D, "04:20") })).toBe(3 * MIN + 30_000);
    // The variable is cut the same way.
    expect(deployWaitMs({ env: { UT_DEPLOY_WAIT_MS: String(60 * MIN) }, minutes: 8, endLimit, now: at(D, "04:20") })).toBe(3 * MIN + 30_000);
    // Exactly the reserve left: nothing to wait.
    expect(deployWaitMs({ env: {}, minutes: 8, endLimit, now: endLimit - 90_000 })).toBe(0);
    // One millisecond more than the reserve left: one millisecond.
    expect(deployWaitMs({ env: {}, minutes: 8, endLimit, now: endLimit - 90_001 })).toBe(1);
  });

  it("is never below 0, whatever is left, so waitForEdition() then makes one GET", () => {
    expect(deployWaitMs({ env: {}, minutes: 8, endLimit, now: endLimit - 30_000 })).toBe(0);
    expect(deployWaitMs({ env: {}, minutes: 8, endLimit, now: endLimit })).toBe(0);
    expect(deployWaitMs({ env: {}, minutes: 8, endLimit, now: endLimit + 5 * MIN })).toBe(0);
    expect(deployWaitMs({ env: { UT_DEPLOY_WAIT_MS: "-5000" }, minutes: 8, endLimit, now })).toBe(0);
  });

  it("measures against the limit the caller gives: a later publishUntil leaves the full wait", () => {
    const publishUntil = at(D, "11:00");
    expect(deployWaitMs({ env: {}, minutes: 8, endLimit: publishUntil, now: at(D, "10:55") })).toBe(3 * MIN + 30_000);
    expect(deployWaitMs({ env: {}, minutes: 8, endLimit: publishUntil, now: at(D, "05:40") })).toBe(8 * MIN);
  });
});

describe("parseEditionMeta", () => {
  it("names the meta `ut-edition`, the one P4's layout writes", () => {
    expect(EDITION_META_NAME).toBe("ut-edition");
    // The app never imports scripts/lib/deploy.ts, so the two spellings are two constants held equal by this test.
    expect(EDITION_META_NAME).toBe(SITE_EDITION_META_NAME);
  });

  it("reads the ut-edition meta in its variants and refuses malformed ones", () => {
    const want = { date: D, edition: "full", published_at: "2026-10-14T03:56:44+08:00" };
    expect(parseEditionMeta(page(metaTag(shown("full"))))).toEqual(want);
    // Attribute order, quotes, case of the name, extra white space, the meta in the body.
    expect(parseEditionMeta(`<meta content='2026-10-14 full 2026-10-14T03:56:44+08:00' name='ut-edition'>`)).toEqual(want);
    expect(parseEditionMeta(`<META NAME="UT-Edition" CONTENT="  2026-10-14   full\t2026-10-14T03:56:44+08:00 ">`)).toEqual(want);
    expect(parseEditionMeta(`<meta name=" ut-edition " content="2026-10-14 full 2026-10-14T03:56:44+08:00">`)).toEqual(want);
    expect(parseEditionMeta(`<html><body><meta name="ut-edition" content="2026-10-14 full 2026-10-14T03:56:44+08:00"></body></html>`)).toEqual(want);
    expect(parseEditionMeta(`<meta name="ut-edition" content="2026-10-15 data_only 2026-10-14T19:00:00Z">`)).toEqual({
      date: "2026-10-15", edition: "data_only", published_at: "2026-10-14T19:00:00Z" });
    expect(parseEditionMeta(`<meta name="ut-edition" content="2026-10-13 partial 2026-10-13T03:58:02.250+08:00">`)?.edition).toBe("partial");
    // The first meta wins; other metas are ignored.
    expect(parseEditionMeta(`<meta name="description" content="2026-10-01 full 2026-10-01T05:00:00+08:00">${metaTag(shown("full"))}`
      + `<meta name="ut-edition" content="2026-10-13 partial 2026-10-13T03:58:02+08:00">`)).toEqual(want);
    // Refused: none, empty, a word missing or extra, a date that is not real, an unknown edition, not a timestamp.
    for (const bad of [
      page(null), "", "not html at all", `<meta name="ut-edition">`, `<meta name="ut-edition" content="">`,
      `<meta name="ut-edition" content="2026-10-14 full">`, `<meta name="ut-edition" content="2026-10-14 full 2026-10-14T03:56:44+08:00 extra">`,
      `<meta name="ut-edition" content="2026-02-30 full 2026-02-28T03:56:44+08:00">`, `<meta name="ut-edition" content="2026-10-14 FULL 2026-10-14T03:56:44+08:00">`,
      `<meta name="ut-edition" content="2026-10-14 weekly 2026-10-14T03:56:44+08:00">`, `<meta name="ut-edition" content="2026-10-14 full 03:56">`,
      `<meta name="ut-edition" content="2026-10-14 full 2026-10-14T03:56:44">`, `<meta property="ut-edition" content="2026-10-14 full 2026-10-14T03:56:44+08:00">`,
      `<meta name="ut-edition" content="2026-10-14 full 2026-13-45T03:56:44+08:00">`, `<meta name="ut-edition" content="2026-10-14 full 2026-10-14T03:56:44+0800">`,
    ]) {
      expect(parseEditionMeta(bad), bad).toBeNull();
    }
  });

  it("does not read a sibling's meta name, so a page of another tracker shows nothing", () => {
    expect(parseEditionMeta(`<meta name="ct-edition" content="2026-10-14 full 2026-10-14T05:07:44+08:00">`)).toBeNull();
    expect(parseEditionMeta(`<meta name="edition" content="2026-10-14 full 2026-10-14T05:07:44+08:00">`)).toBeNull();
  });

  it("reads all three editions the site shows", () => {
    for (const edition of ["full", "partial", "data_only"] as const) {
      expect(parseEditionMeta(page(metaTag(shown(edition))))?.edition).toBe(edition);
    }
  });

  it("never throws on broken markup", () => {
    for (const html of ["<<<>>>", "<meta", "<meta name=", `<meta name="ut-edition" content="`, "\u0000\u0001", "<!--", "<meta name='ut-edition' content=2026-10-14>"]) {
      expect(() => parseEditionMeta(html), html).not.toThrow();
      expect(parseEditionMeta(html), html).toBeNull();
    }
  });
});

// ── R3: the Saturday's second marker, `ut-issue` (SPEC §8.2 "Deploy check", §7 "Page frame") ──────────────────────────────────────────────

const SAT = "2026-10-17";
const SAT_BEFORE = "2026-10-10";
const both = (edition: Edition | null, issue: string | null, date = SAT): Both => ({ edition: edition === null ? null : shown(edition, date), issue });

describe("parseIssueMeta and the two meta names", () => {
  it("names the meta `ut-issue`, the one the site's layout writes, and holds both names equal to lib/site-meta.ts's", () => {
    expect(ISSUE_META_NAME).toBe("ut-issue");
    expect(ISSUE_META_NAME).toBe(SITE_ISSUE_META_NAME);
    expect(EDITION_META_NAME).toBe(SITE_EDITION_META_NAME);
    expect(ISSUE_META_NAME).not.toBe(EDITION_META_NAME);
  });

  it("reads back what the site's own writers put in the two metas, on the one page", () => {
    const brief = { date: SAT, edition: "full" as const, published_at: `${SAT}T03:56:44+08:00` };
    const issue = { id: SAT, date: SAT, format: "weekly" } as unknown as Issue;
    const html = page(`<meta name="${SITE_EDITION_META_NAME}" content="${editionMarker(brief)}"><meta name="${SITE_ISSUE_META_NAME}" content="${issueMarker({ issues: [issue] })}">`);
    expect(parseEditionMeta(html)).toEqual({ date: SAT, edition: "full", published_at: `${SAT}T03:56:44+08:00` });
    expect(parseIssueMeta(html)).toEqual({ date: SAT });
    // The layout writes no ut-issue when no weekly issue is loaded: the marker is null and a page without the tag has none to read.
    expect(issueMarker({ issues: [] })).toBeNull();
    expect(parseIssueMeta(page(`<meta name="${SITE_EDITION_META_NAME}" content="${editionMarker(brief)}">`))).toBeNull();
  });

  it("reads the ut-issue meta in its variants and refuses malformed ones", () => {
    const want = { date: SAT };
    expect(parseIssueMeta(page(issueTag(SAT)))).toEqual(want);
    // Attribute order, quotes, case of the name, white space around the date, the meta in the body.
    expect(parseIssueMeta(`<meta content='${SAT}' name='ut-issue'>`)).toEqual(want);
    expect(parseIssueMeta(`<META NAME="UT-Issue" CONTENT="  ${SAT}\t">`)).toEqual(want);
    expect(parseIssueMeta(`<meta name=" ut-issue " content="${SAT}">`)).toEqual(want);
    expect(parseIssueMeta(`<html><body><meta name="ut-issue" content="${SAT}"></body></html>`)).toEqual(want);
    // The first meta wins; other metas, even with a date, are ignored.
    expect(parseIssueMeta(`<meta name="description" content="${SAT_BEFORE}">${issueTag(SAT)}${issueTag(SAT_BEFORE)}`)).toEqual(want);
    // Refused: none, empty, a second word, a date that is not real, a timestamp, a differently written date, another attribute, another name.
    for (const bad of [
      page(null), "", "not html at all", `<meta name="ut-issue">`, `<meta name="ut-issue" content="">`, `<meta name="ut-issue" content="   ">`,
      `<meta name="ut-issue" content="${SAT} full">`, `<meta name="ut-issue" content="${SAT} ${SAT_BEFORE}">`, `<meta name="ut-issue" content="2026-02-30">`,
      `<meta name="ut-issue" content="2026-13-01">`, `<meta name="ut-issue" content="${SAT}T03:56:44+08:00">`, `<meta name="ut-issue" content="17 Oct 2026">`,
      `<meta name="ut-issue" content="2026-10-7">`, `<meta property="ut-issue" content="${SAT}">`, `<meta name="ct-issue" content="${SAT}">`,
      `<meta name="issue" content="${SAT}">`, `<meta name="ut-edition" content="${SAT}">`,
    ]) {
      expect(parseIssueMeta(bad), bad).toBeNull();
    }
  });

  it("is not fooled by the ut-edition meta, and parseEditionMeta is not fooled by the ut-issue one", () => {
    expect(parseIssueMeta(page(metaTag(shown("full", SAT))))).toBeNull();
    expect(parseEditionMeta(page(issueTag(SAT)))).toBeNull();
  });

  it("never throws on broken markup", () => {
    for (const html of ["<<<>>>", "<meta", "<meta name=", `<meta name="ut-issue" content="`, "\u0000\u0001", "<!--", "<meta name='ut-issue' content=2026-10-17>"]) {
      expect(() => parseIssueMeta(html), html).not.toThrow();
    }
    expect(parseIssueMeta("<meta name='ut-issue' content=2026-10-17>")).toEqual({ date: SAT });
    expect(parseIssueMeta("<<<>>>")).toBeNull();
  });
});

describe("waitForEdition with an issue date (a Saturday whose issue published)", () => {
  it("matches only when one GET shows both D's edition and the issue, and says so with ready_at, shows_date, shows_edition and shows_issue", async () => {
    const { clock, sleep } = clockAt("04:05");
    const { impl, calls } = scripted([both("full", SAT_BEFORE), both("full", null), both("full", SAT)]);
    const d = await waitForEdition(SAT, "full", 8 * MIN, { now: clock, fetchImpl: impl, sleep, issueDate: SAT });
    expect(d).toMatchObject({ shows: true, shows_date: SAT, shows_edition: "full", shows_issue: SAT });
    expect(d.ready_at).toMatch(/^2026-10-14T04:05:\d\d\+08:00$/);
    expect(calls).toHaveLength(3);
    // Still one URL and one GET per poll: the page carries both metas.
    expect(new Set(calls.map((c) => c.url))).toEqual(new Set([`${SITE}/`]));
  });

  it("an edition that shows with the previous issue, or none, does not match: the check goes on and ends with shows false and the last issue it saw", async () => {
    const { clock, sleep } = clockAt("04:05");
    const { impl, calls } = scripted([both("full", SAT_BEFORE)]);
    const d = await waitForEdition(SAT, "full", 60_000, { now: clock, fetchImpl: impl, sleep, issueDate: SAT });
    expect(d).toEqual({ ready_at: null, shows_date: SAT, shows_edition: "full", shows: false, shows_issue: SAT_BEFORE });
    expect(calls).toHaveLength(4);   // at 0, 20, 40 and 60 s
    // No ut-issue meta at all: shows_issue is null.
    const c2 = clockAt("04:05");
    expect(await waitForEdition(SAT, "full", 20_000, { now: c2.clock, fetchImpl: scripted([both("full", null)]).impl, sleep: c2.sleep, issueDate: SAT })).toEqual({
      ready_at: null, shows_date: SAT, shows_edition: "full", shows: false, shows_issue: null });
  });

  it("the issue alone is not enough: the right ut-issue with another day's edition, a wrong edition or no ut-edition does not match", async () => {
    const wrong: Answer[] = [both("full", SAT, "2026-10-16"), both("partial", SAT), both("data_only", SAT), both(null, SAT)];
    for (const a of wrong) {
      const { clock, sleep } = clockAt("04:05");
      const d = await waitForEdition(SAT, "full", 20_000, { now: clock, fetchImpl: scripted([a]).impl, sleep, issueDate: SAT });
      expect(d.shows, JSON.stringify(a)).toBe(false);
      expect(d.ready_at).toBeNull();
      expect(d.shows_issue).toBe(SAT);
    }
  });

  it("a later issue date than the one asked for does not match either: the issue is compared for equality", async () => {
    const { clock, sleep } = clockAt("04:05");
    const d = await waitForEdition(SAT, "full", 0, { now: clock, fetchImpl: scripted([both("full", "2026-10-24")]).impl, sleep, issueDate: SAT });
    expect(d).toMatchObject({ shows: false, shows_issue: "2026-10-24" });
  });

  it("a failed or cut GET and a 404 show no issue; shows_issue keeps the last response that arrived", async () => {
    const { clock, sleep } = clockAt("04:05");
    expect(await waitForEdition(SAT, "full", 0, { now: clock, fetchImpl: scripted(["throw"]).impl, sleep, issueDate: SAT })).toEqual({
      ready_at: null, shows_date: null, shows_edition: null, shows: false, shows_issue: null });
    expect(await waitForEdition(SAT, "full", 0, { now: clock, fetchImpl: scripted([404]).impl, sleep, issueDate: SAT })).toEqual({
      ready_at: null, shows_date: null, shows_edition: null, shows: false, shows_issue: null });
    const c2 = clockAt("04:05");
    expect(await waitForEdition(SAT, "full", 30_000, { now: c2.clock, fetchImpl: scripted([both("full", SAT_BEFORE), "throw"]).impl, sleep: c2.sleep, issueDate: SAT }))
      .toEqual({ ready_at: null, shows_date: SAT, shows_edition: "full", shows: false, shows_issue: SAT_BEFORE });
    // A later 404 is a response that arrived and shows nothing: it replaces the issue the earlier one showed.
    const c3 = clockAt("04:05");
    expect(await waitForEdition(SAT, "full", 20_000, { now: c3.clock, fetchImpl: scripted([both("full", SAT_BEFORE), 404]).impl, sleep: c3.sleep, issueDate: SAT }))
      .toEqual({ ready_at: null, shows_date: null, shows_edition: null, shows: false, shows_issue: null });
  });

  it("with no issue date (or null) the wait is the old one: the edition alone matches, and shows_issue stays null even when the page has a ut-issue", async () => {
    for (const o of [{}, { issueDate: null }, { issueDate: undefined }]) {
      const { clock, sleep } = clockAt("04:05");
      const d = await waitForEdition(SAT, "full", 0, { now: clock, fetchImpl: scripted([both("full", SAT)]).impl, sleep, ...o });
      expect(d, JSON.stringify(o)).toMatchObject({ shows: true, shows_date: SAT, shows_edition: "full", shows_issue: null });
      const c2 = clockAt("04:05");
      const miss = await waitForEdition(SAT, "full", 0, { now: c2.clock, fetchImpl: scripted([both("partial", SAT)]).impl, sleep: c2.sleep, ...o });
      expect(miss, JSON.stringify(o)).toEqual({ ready_at: null, shows_date: SAT, shows_edition: "partial", shows: false, shows_issue: null });
    }
  });

  it("maxMs 0 makes one GET with an issue date too, and the poll interval and GET limit are the same", async () => {
    const { clock } = clockAt("04:05");
    const slept: number[] = [];
    const { impl, calls } = scripted([both("full", SAT_BEFORE), both("full", SAT)]);
    const d = await waitForEdition(SAT, "full", 0, { now: clock, fetchImpl: impl, sleep: async (ms) => { slept.push(ms); }, issueDate: SAT });
    expect(d.shows).toBe(false);
    expect(calls).toHaveLength(1);
    expect(slept).toEqual([]);
  });

  it("an edition of null (nothing published for D) with an issue date matches a site that does not show D and shows the issue", async () => {
    const { clock } = clockAt("04:05");
    expect(await waitForEdition(SAT, null, 0, { now: clock, fetchImpl: scripted([both("full", SAT, "2026-10-16")]).impl, issueDate: SAT })).toMatchObject({
      shows: true, ready_at: null, shows_issue: SAT });
    expect(await waitForEdition(SAT, null, 0, { now: clock, fetchImpl: scripted([both("full", SAT_BEFORE, "2026-10-16")]).impl, issueDate: SAT })).toMatchObject({
      shows: false, shows_issue: SAT_BEFORE });
  });
});

describe("deployShortfall", () => {
  const miss = (shows_date: string | null, shows_edition: Edition | null) => ({ shows: false, shows_date, shows_edition });

  it("is null when the site shows what was asked", () => {
    expect(deployShortfall({ shows: true, shows_date: SAT, shows_edition: "full" }, { date: SAT, edition: "full", issueDate: SAT })).toBeNull();
    expect(deployShortfall({ shows: true, shows_date: null, shows_edition: null }, { date: SAT, edition: null, issueDate: null })).toBeNull();
  });

  it("is 'issue' when the site shows D's edition and the run asked for an issue, so the note says 'this issue'", () => {
    expect(deployShortfall(miss(SAT, "full"), { date: SAT, edition: "full", issueDate: SAT })).toBe("issue");
    expect(deployShortfall(miss(SAT, "partial"), { date: SAT, edition: "partial", issueDate: SAT })).toBe("issue");
  });

  it("is 'edition' when the edition itself was not showing, whatever the issue did", () => {
    expect(deployShortfall(miss(null, null), { date: SAT, edition: "full", issueDate: SAT })).toBe("edition");
    expect(deployShortfall(miss(SAT_BEFORE, "full"), { date: SAT, edition: "full", issueDate: SAT })).toBe("edition");
    expect(deployShortfall(miss(SAT, "data_only"), { date: SAT, edition: "full", issueDate: SAT })).toBe("edition");
    expect(deployShortfall(miss(SAT, "full"), { date: SAT, edition: null, issueDate: SAT })).toBe("edition");
  });

  it("is 'edition' on a run that published no issue, even when D's edition shows (it cannot then have missed an issue)", () => {
    expect(deployShortfall(miss(SAT, "full"), { date: SAT, edition: "full", issueDate: null })).toBe("edition");
    expect(deployShortfall(miss(null, null), { date: SAT, edition: "full", issueDate: null })).toBe("edition");
  });
});
