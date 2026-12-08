// The post-publish link check (SPEC §8.11): `linkTargets()`, `linkResultOf()`, `checkLinks()` and `applyLinkResults()` of scripts/recheck.ts.
// Every answer is built here through a fake fetcher that records what it was asked (no test reaches the network, tests/setup/offline.ts);
// time is a test clock, and the archive index is a copy of the sample's (19 URLs first cited on 2026-10-14, all with no stored hash).
// Cyber's tests/recheck.test.ts at the fork commit 3ced1fb, adapted: its link-check cases (the 300-URL cap, 8 at a time, the 3-minute
// round, a result by the status after redirects) are these, with the project's page-text hash (a changed page is `changed`, a stored
// null hash is filled) and the stop at min(now + 3 min, endLimit - 6 min); the rung watch's use of the result is in tests/recheck.test.ts.

import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { FetchOptions, FetchResult, fetchFeed } from "../lib/feeds/http";
import { htmlText, textSha256 } from "../lib/html-text";
import { byCodeUnit } from "../lib/ids";
import { ArchiveIndex } from "../lib/schema/misc";
import { blockedEntry, normalizeUrl } from "../lib/urls";
import { MIN, testClock } from "../scripts/lib/clock";
import { SNAPSHOT_HEADERS, SNAPSHOT_LIMITS, snapshotFile } from "../scripts/lib/snapshot";
import { LINKS_LIMITS, applyLinkResults, checkLinks, linkResultOf, linkTargets, type LinkResult } from "../scripts/recheck";
import { BLOCKED_URL } from "./helpers/content-folder";
import { answer, removeTempDirs, tempDir } from "./helpers/feed-bodies";
import { SampleCopy, sampleConfig } from "./helpers/sample-copy";
import { deepFreeze } from "./helpers/stored-world";

const config = sampleConfig();
const DAY = "2026-10-14";
/** 03:20 Taipei on the morning after the sample's editions are published, as epoch ms. */
const T0 = Date.parse("2026-10-15T03:20:00+08:00");

let copies: SampleCopy[] = [];
const copyOf = (): SampleCopy => {
  const c = new SampleCopy();
  copies.push(c);
  return c;
};
afterEach(() => {
  for (const c of copies) c.dispose();
  copies = [];
  removeTempDirs();
});

const archiveOf = (c: SampleCopy): ArchiveIndex => c.readParsed("archive-index.json", ArchiveIndex);
const html = (text: string): string => `<html><head><title>t</title></head><body><main><p>${text}</p></main></body></html>`;
const page = (url: string, text = "A page of sample text."): FetchResult => answer(html(text), { contentType: "text/html; charset=utf-8", url });
const hashOf = (text: string): string => textSha256(htmlText(html(text)));
const gone = (status: number, url: string): FetchResult => answer(null, { status, error: `http_${status}`, url });

type Handler = (url: string, o: FetchOptions, n: number) => FetchResult | Promise<FetchResult>;

/** A fake `fetchFeed()`: `handler` answers each call; the calls and their options are kept in the order made. */
function fake(handler: Handler = (url) => page(url)): { fetch: typeof fetchFeed; calls: string[]; opts: FetchOptions[] } {
  const calls: string[] = [];
  const opts: FetchOptions[] = [];
  const fetch: typeof fetchFeed = async (url, o) => {
    calls.push(url);
    opts.push(o ?? {});
    return handler(url, o ?? {}, calls.length);
  };
  return { fetch, calls, opts };
}

interface Run {
  copy: SampleCopy;
  clock: ReturnType<typeof testClock>;
  lines: string[];
}

const rig = (): Run => ({ copy: copyOf(), clock: testClock(T0), lines: [] });

async function check(r: Run, f: ReturnType<typeof fake>, over: { date?: string; endLimit?: number } = {}) {
  return checkLinks({
    date: over.date ?? DAY, contentDir: r.copy.dir, config, now: r.clock, endLimit: over.endLimit ?? Number.POSITIVE_INFINITY, fetch: f.fetch, log: (l) => r.lines.push(l),
  });
}

/** `n` more URLs first cited on `date`, each cited by a finding that exists, keyed `https://example.org/ut-sample/pNNN`. */
function addUrls(c: SampleCopy, n: number, date = DAY): string[] {
  const keys: string[] = [];
  c.editJson("archive-index.json", (ix: any) => {
    for (let i = 0; i < n; i++) {
      const key = `https://example.org/ut-sample/p${String(i).padStart(3, "0")}`;
      ix.urls[key] = { first_cited: date, refs: ["phys-2026-0147"], sha256: null, hashed_at: null, last_check: null };
      keys.push(key);
    }
  });
  return keys;
}

// ── The URLs to check ────────────────────────────────────────────────────────────────────────────

describe("the URLs to check: linkTargets()", () => {
  const targets = (c: SampleCopy, date = DAY, archive?: ArchiveIndex | null) => linkTargets({ contentDir: c.dir, date, archive });

  it("holds the URLs first cited on the day, in key code-unit order, and no others", () => {
    const c = copyOf();
    const ix = archiveOf(c);
    const t = targets(c);
    const want = Object.keys(ix.urls).filter((k) => ix.urls[k]!.first_cited === DAY).sort(byCodeUnit);
    expect(want).toHaveLength(19);
    expect(t.total).toBe(19);
    expect(t.targets.map((x) => x.key)).toEqual(want);
    expect(t.targets.map((x) => x.refs)).toEqual(want.map((k) => ix.urls[k]!.refs));
    expect(targets(c, "2026-10-09").total).toBe(21); // the four seeds of the world cite 7 URLs and the four sample-only seeds of R1 14 more
    expect(targets(c, "2026-10-09").targets.map((x) => x.key)).toEqual(Object.keys(ix.urls).filter((k) => ix.urls[k]!.first_cited === "2026-10-09").sort(byCodeUnit));
    expect(targets(c, "2026-10-20")).toEqual({ targets: [], total: 0 });
  });

  it("gives each URL as the citing record stores it, and its key (the form a URL is compared in) apart", () => {
    const c = copyOf();
    const t = targets(c).targets;
    const rule = t.find((x) => x.key === "https://aldgate-council-sample.gov/ut-sample/ai-disclosure-final-rule")!;
    expect(rule.url).toBe("https://www.aldgate-council-sample.gov/ut-sample/ai-disclosure-final-rule");
    for (const x of t) expect(normalizeUrl(x.url), x.url).toBe(x.key);
  });

  it("takes the form from the first record of `refs` that cites the URL, the next when one does not, and the key when none does", () => {
    const c = copyOf();
    const key = "https://aldgate-council-sample.gov/ut-sample/ai-disclosure-final-rule";
    const form = (): string => targets(c).targets.find((x) => x.key === key)!.url;
    const FINDING_FORM = "https://www.aldgate-council-sample.gov/ut-sample/ai-disclosure-final-rule?utm_source=finding";
    const BRIEF_FORM = "https://aldgate-council-sample.gov/ut-sample/ai-disclosure-final-rule/?utm_source=brief";
    c.editJson("findings/soc-2026-0145.json", (f: any) => { f.sources.find((s: any) => normalizeUrl(s.url) === key).url = FINDING_FORM; });
    c.editJson("briefs/2026-10-14.json", (b: any) => { b.sources.find((s: any) => normalizeUrl(s.url) === key).url = BRIEF_FORM; });
    expect(archiveOf(c).urls[key]!.refs).toEqual(["soc-2026-0145", "2026-10-14/brief"]);
    expect(form()).toBe(FINDING_FORM);
    c.editJson("findings/soc-2026-0145.json", (f: any) => { f.sources.find((s: any) => normalizeUrl(s.url) === key).url = "https://example.org/ut-sample/other"; });
    expect(form()).toBe(BRIEF_FORM);
    c.editJson("briefs/2026-10-14.json", (b: any) => { b.sources.find((s: any) => normalizeUrl(s.url) === key).url = "https://example.org/ut-sample/other"; });
    expect(form()).toBe(key);
  });

  it("uses the key when the record that cites a URL is not there or cannot be read", () => {
    const c = copyOf();
    const key = "https://arxiv.org/abs/2610.99001";
    const form = (): string => targets(c).targets.find((x) => x.key === key)!.url;
    c.editJson("findings/math-2026-0151.json", (f: any) => { f.sources.find((s: any) => normalizeUrl(s.url) === key).url = `${key}?utm_medium=x`; });
    expect(form()).toBe(`${key}?utm_medium=x`);
    c.writeRaw("findings/math-2026-0151.json", "{ not json");
    expect(form()).toBe(key);
    c.remove("findings/math-2026-0151.json");
    expect(form()).toBe(key);
    c.editJson("archive-index.json", (ix: any) => { ix.urls[key].refs = ["2026-10-30/brief"]; });
    expect(form()).toBe(key);
  });

  it("leaves out a URL on the blocked list, and counts only the rest", () => {
    const c = copyOf();
    c.editJson("archive-index.json", (ix: any) => { ix.urls[normalizeUrl(BLOCKED_URL)] = { first_cited: DAY, refs: ["phys-2026-0147"], sha256: null, hashed_at: null, last_check: null }; });
    const t = targets(c);
    expect(t.total).toBe(19);
    expect(t.targets.map((x) => x.key)).not.toContain(normalizeUrl(BLOCKED_URL));
  });

  it("leaves out a URL when the form the record stores is blocked or its key is, either alone", () => {
    const blockedBoth = (stored: string, key: string): string[] => {
      const c = copyOf();
      c.editJson("findings/phys-2026-0147.json", (f: any) => { f.sources[0].url = stored; });
      c.editJson("archive-index.json", (ix: any) => { ix.urls[key] = { first_cited: DAY, refs: ["phys-2026-0147"], sha256: null, hashed_at: null, last_check: null }; });
      return targets(c).targets.map((x) => x.key);
    };
    const allowed = "https://link.springer.com/article/10.1007/ut-sample-0099";
    const archived = (inner: string): string => `https://web.archive.org/web/20260101000000/${inner}`;
    // A copy on an archive host is blocked as stored, though the page it holds is not: the copy is never asked.
    expect(blockedEntry(archived(allowed))).not.toBeNull();
    expect(blockedEntry(normalizeUrl(archived(allowed)))).toBeNull();
    expect(blockedBoth(archived(allowed), normalizeUrl(allowed))).toHaveLength(19);
    // Its key is blocked, the form stored is the archive's (also blocked): left out either way.
    expect(blockedBoth(archived(BLOCKED_URL), normalizeUrl(BLOCKED_URL))).toHaveLength(19);
    expect(blockedBoth(allowed, normalizeUrl(allowed))).toHaveLength(20);
  });

  it("checks at most 300, the first in key order, and says how many there are in all", () => {
    const c = copyOf();
    const extra = addUrls(c, 305);
    const t = targets(c);
    const all = [...Object.keys(archiveOf(c).urls).filter((k) => archiveOf(c).urls[k]!.first_cited === DAY)].sort(byCodeUnit);
    expect(all).toHaveLength(324);
    expect(t.total).toBe(324);
    expect(t.targets).toHaveLength(LINKS_LIMITS.maxUrls);
    expect(t.targets.map((x) => x.key)).toEqual(all.slice(0, 300));
    expect(extra).toHaveLength(305);
  });

  it("is empty when there is no archive index, or the one given is null, and reads the index given in place of the file's", () => {
    const c = copyOf();
    expect(targets(c, DAY, null)).toEqual({ targets: [], total: 0 });
    const given = archiveOf(c);
    given.urls = { "https://example.org/ut-sample/only": { first_cited: DAY, refs: [], sha256: null, hashed_at: null, last_check: null } };
    expect(targets(c, DAY, given).targets.map((x) => x.key)).toEqual(["https://example.org/ut-sample/only"]);
    c.remove("archive-index.json");
    expect(targets(c)).toEqual({ targets: [], total: 0 });
    c.writeRaw("archive-index.json", "{ not json");
    expect(targets(c)).toEqual({ targets: [], total: 0 });
  });

  it("holds the limits SPEC §8.11 gives", () => {
    expect(LINKS_LIMITS).toEqual({ maxUrls: 300, concurrency: 8, roundMs: 3 * MIN, minLeftMs: 6 * MIN });
  });
});

// ── A status as a result ─────────────────────────────────────────────────────────────────────────

describe("a status as a result: linkResultOf()", () => {
  const of = (o: { ok?: boolean; status: number | null; error?: FetchResult["error"] }) => linkResultOf({ ok: o.ok ?? false, status: o.status, error: o.error ?? null });

  it("is `ok` for a 200 to a 399, by the status after redirects", () => {
    expect(of({ ok: true, status: 200 })).toBe("ok");
    expect(of({ status: 200 })).toBe("ok");
    expect(of({ status: 204 })).toBe("ok");
    expect(of({ status: 301 })).toBe("ok");
    expect(of({ status: 399 })).toBe("ok");
  });

  it("is `broken` for a 404, a 410 and a host that does not resolve", () => {
    expect(of({ status: 404, error: "http_404" })).toBe("broken");
    expect(of({ status: 410, error: "http_410" })).toBe("broken");
    expect(of({ status: null, error: "dns" })).toBe("broken");
  });

  it("is `unknown` for anything else: other statuses, a timeout, a network or TLS failure, a page too large, a redirect it would not follow", () => {
    for (const status of [199, 400, 401, 403, 429, 451, 500, 502, 503, 599]) expect([status, of({ status, error: `http_${status}` })]).toEqual([status, "unknown"]);
    for (const error of ["timeout", "network", "tls", "too_large", "empty", "parse"] as const) expect([error, of({ status: null, error })]).toEqual([error, "unknown"]);
    expect(of({ status: 302, error: "redirects" })).toBe("unknown");
    expect(of({ status: null, error: "redirects" })).toBe("unknown");
    expect(of({ status: null })).toBe("unknown");
  });
});

// ── The check ────────────────────────────────────────────────────────────────────────────────────

describe("the link check: checkLinks()", () => {
  it("asks each URL as the citing record stores it, once, and counts every one ok when the pages answer", async () => {
    const r = rig();
    const f = fake();
    const out = await check(r, f);
    const t = linkTargets({ contentDir: r.copy.dir, date: DAY });
    expect(f.calls).toEqual(t.targets.map((x) => x.url));
    expect(new Set(f.calls).size).toBe(19);
    expect(out.record).toMatchObject({ checked: 19, ok: 19, unknown: 0, broken: [] });
    expect(out.record.checked_at).toMatch(/^2026-10-15T03:2\d:\d\d\+08:00$/);
    expect(out.notReached).toBe(0);
    expect(out.results.map((x) => x.url)).toEqual(f.calls);
    expect(out.results.every((x) => x.result === "ok" && x.http === 200)).toBe(true);
    expect(r.lines).toEqual(["links: 19 checked, 19 ok, 0 unknown, 0 broken, 0 changed."]);
  });

  it("sends the snapshot fetcher's headers and limits, the run's user agent, and a deadline of the 3-minute round on the real clock", async () => {
    const r = rig();
    const f = fake();
    const before = Date.now();
    await check(r, f);
    expect(f.opts).toHaveLength(19);
    for (const o of f.opts) {
      expect(o.timeoutMs).toBe(SNAPSHOT_LIMITS.timeoutMs);
      expect(o.timeoutMs).toBe(15_000);
      expect(o.maxBytes).toBe(3 * 1024 * 1024);
      expect(o.truncate).toBe(true);
      expect(o.accept).toBe(SNAPSHOT_HEADERS.accept);
      expect(o.acceptLanguage).toBe(SNAPSHOT_HEADERS.acceptLanguage);
      expect(o.userAgent).toBe(config.run.user_agent);
      expect(o.deadline).toBeGreaterThan(before + 3 * MIN - 5_000);
      expect(o.deadline).toBeLessThan(Date.now() + 3 * MIN + 5_000);
    }
  });

  it("stops at the earlier of 3 minutes from now and 6 minutes before the end limit", async () => {
    const deadlineIn = async (endLimit: number): Promise<number> => {
      const r = rig();
      const f = fake();
      await check(r, f, { endLimit });
      return f.opts[0]!.deadline! - Date.now();
    };
    expect(await deadlineIn(T0 + 60 * MIN)).toBeGreaterThan(3 * MIN - 5_000);
    expect(await deadlineIn(T0 + 60 * MIN)).toBeLessThan(3 * MIN + 5_000);
    expect(await deadlineIn(T0 + 9 * MIN)).toBeGreaterThan(3 * MIN - 5_000);
    expect(await deadlineIn(T0 + 9 * MIN)).toBeLessThan(3 * MIN + 5_000);
    expect(await deadlineIn(T0 + 8 * MIN)).toBeGreaterThan(2 * MIN - 5_000);
    expect(await deadlineIn(T0 + 8 * MIN)).toBeLessThan(2 * MIN + 5_000);
    expect(await deadlineIn(T0 + 7 * MIN)).toBeGreaterThan(MIN - 5_000);
    expect(await deadlineIn(T0 + 7 * MIN)).toBeLessThan(MIN + 5_000);
  });

  it("starts nothing when under 6 minutes are left, and counts every URL as not reached", async () => {
    for (const left of [0, 3 * MIN, 6 * MIN]) {
      const r = rig();
      const f = fake();
      const out = await check(r, f, { endLimit: T0 + left });
      expect([left, f.calls.length]).toEqual([left, 0]);
      expect(out.record).toMatchObject({ checked: 0, ok: 0, unknown: 0, broken: [] });
      expect(out.results).toEqual([]);
      expect(out.notReached).toBe(19);
      expect(r.lines).toEqual(["links: 0 checked, 0 ok, 0 unknown, 0 broken, 0 changed, 19 not reached."]);
    }
  });

  it("starts nothing when the clock stands exactly at the stop", async () => {
    const f = fake();
    const out = await checkLinks({ date: DAY, contentDir: copyOf().dir, config, now: () => T0, endLimit: T0 + 6 * MIN, fetch: f.fetch });
    expect(f.calls).toEqual([]);
    expect(out.notReached).toBe(19);
    const g = fake();
    const some = await checkLinks({ date: DAY, contentDir: copyOf().dir, config, now: () => T0, endLimit: T0 + 6 * MIN + 1, fetch: g.fetch });
    expect(g.calls).toHaveLength(19);
    expect(some.notReached).toBe(0);
  });

  it("starts nothing more once the stop has passed, leaves those URLs as they were and counts them", async () => {
    const r = rig();
    const f = fake((url, _o, n) => {
      if (n === 8) r.clock.jump(4 * MIN);
      return page(url);
    });
    const out = await check(r, f);
    expect(f.calls).toHaveLength(8);
    expect(out.results.map((x) => x.url)).toEqual(f.calls);
    expect(out.record.checked).toBe(8);
    expect(out.notReached).toBe(11);
    expect(r.lines.at(-1)).toBe("links: 8 checked, 8 ok, 0 unknown, 0 broken, 0 changed, 11 not reached.");
  });

  it("does not count a request the stop cut off (a timeout after the stop), and counts one that timed out before it as unknown", async () => {
    const cut = rig();
    const f1 = fake((url, _o, n) => {
      if (n === 1) {
        cut.clock.jump(4 * MIN);
        return answer(null, { error: "timeout", url });
      }
      return page(url);
    });
    const a = await check(cut, f1);
    expect(a.results.map((x) => x.url)).not.toContain(f1.calls[0]);
    expect(a.record.checked).toBe(a.results.length);
    expect(a.notReached).toBe(19 - a.results.length);
    expect(a.notReached).toBeGreaterThanOrEqual(1);

    const early = rig();
    const f2 = fake((url, _o, n) => (n === 1 ? answer(null, { error: "timeout", url }) : page(url)));
    const b = await check(early, f2);
    expect(b.record).toMatchObject({ checked: 19, ok: 18, unknown: 1, broken: [] });
    expect(b.results[0]).toEqual({ url: f2.calls[0], result: "unknown", http: null, sha256: null, hashed_at: null });
    expect(b.notReached).toBe(0);
  });

  it("asks 8 at a time, and no more", async () => {
    const r = rig();
    let inFlight = 0;
    let most = 0;
    const f = fake(async (url) => {
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight--;
      return page(url);
    });
    const out = await check(r, f);
    expect(most).toBe(8);
    expect(out.record.checked).toBe(19);
  });

  it("checks at most 300 URLs, says how many it left, and counts the not reached out of those it was to check", async () => {
    const r = rig();
    addUrls(r.copy, 305);
    const f = fake();
    const out = await check(r, f);
    expect(f.calls).toHaveLength(300);
    expect(out.record.checked).toBe(300);
    expect(out.notReached).toBe(0);
    expect(r.lines).toEqual(["links: 24 URLs over the cap of 300 not checked.", "links: 300 checked, 300 ok, 0 unknown, 0 broken, 0 changed."]);
  });

  it("reads each status as linkResultOf() does, with the status the answer gave", async () => {
    const r = rig();
    const keys = linkTargets({ contentDir: r.copy.dir, date: DAY }).targets.map((x) => x.url);
    const plan: Record<number, (url: string) => FetchResult> = {
      0: (u) => gone(404, u), 1: (u) => gone(410, u), 2: (u) => answer(null, { error: "dns", url: u }), 3: (u) => gone(500, u), 4: (u) => gone(403, u),
      5: (u) => answer(null, { error: "timeout", url: u }), 6: (u) => answer(null, { error: "network", url: u }), 7: (u) => answer(null, { error: "redirects", status: 302, url: u }),
    };
    const f = fake((url) => plan[keys.indexOf(url)]?.(url) ?? page(url));
    const out = await check(r, f);
    const by = (i: number): LinkResult => out.results[i]!;
    expect([by(0).result, by(0).http]).toEqual(["broken", 404]);
    expect([by(1).result, by(1).http]).toEqual(["broken", 410]);
    expect([by(2).result, by(2).http]).toEqual(["broken", null]);
    expect([by(3).result, by(3).http]).toEqual(["unknown", 500]);
    expect([by(4).result, by(4).http]).toEqual(["unknown", 403]);
    expect([by(5).result, by(5).http]).toEqual(["unknown", null]);
    expect([by(6).result, by(6).http]).toEqual(["unknown", null]);
    expect([by(7).result, by(7).http]).toEqual(["unknown", 302]);
    expect(out.record).toMatchObject({ checked: 19, ok: 11, unknown: 5 });
    expect(r.lines).toEqual(["links: 19 checked, 11 ok, 5 unknown, 3 broken, 0 changed."]);
  });

  it("lists one broken entry for each record that cites a broken URL, with the status, and none for an unknown one", async () => {
    const r = rig();
    const two = "https://www.aldgate-council-sample.gov/ut-sample/ai-disclosure-final-rule";
    const one = "https://arxiv.org/abs/2610.99001";
    const f = fake((url) => (url === two ? gone(404, url) : url === one ? answer(null, { error: "dns", url }) : url.includes("nature.com") ? gone(503, url) : page(url)));
    const out = await check(r, f);
    expect(archiveOf(r.copy).urls["https://aldgate-council-sample.gov/ut-sample/ai-disclosure-final-rule"]!.refs).toEqual(["soc-2026-0145", "2026-10-14/brief"]);
    expect(out.record.broken).toEqual([
      { url: one, ref: "math-2026-0151", result: "broken", http: null },
      { url: two, ref: "soc-2026-0145", result: "broken", http: 404 },
      { url: two, ref: "2026-10-14/brief", result: "broken", http: 404 },
    ].sort((a, b) => f.calls.indexOf(a.url) - f.calls.indexOf(b.url)));
    expect(out.record.broken.every((b) => b.http === null || b.http >= 100)).toBe(true);
    expect(out.record.unknown).toBe(2);
    expect(out.record.ok).toBe(19 - 2 - 2);
  });

  it("asks nothing and has nothing to say when no URL was first cited on the day, or the archive index is not there", async () => {
    const r = rig();
    const f = fake();
    const out = await check(r, f, { date: "2026-10-20" });
    expect(f.calls).toEqual([]);
    expect(out.record).toMatchObject({ checked: 0, ok: 0, unknown: 0, broken: [] });
    expect(out.notReached).toBe(0);
    r.copy.remove("archive-index.json");
    const g = fake();
    expect((await check(r, g)).record.checked).toBe(0);
    expect(g.calls).toEqual([]);
  });

  it("never follows a redirect into a blocked host: the fetcher is told to refuse it, and the link is unknown", async () => {
    const r = rig();
    const f = fake((url, o) => {
      const refusal = o.refuseRedirect?.(BLOCKED_URL);
      expect(typeof refusal).toBe("string");
      expect(o.refuseRedirect?.("https://example.org/ut-sample/fine")).toBeNull();
      // F1-01: a hop to a local address is refused the same way, whatever list its host is on.
      for (const hop of ["https://127.0.0.1/x", "https://localhost/x", "https://[::1]/x", "https://printer.local/x", "https://vault.internal/x", "https://www.nature.com:8443/x", "https://localhost../x", "https://127.0.0.1../x"]) {
        expect(typeof o.refuseRedirect?.(hop), hop).toBe("string");
      }
      return answer(null, { error: "redirects", status: 301, url });
    });
    const out = await check(r, f);
    expect(out.record).toMatchObject({ checked: 19, ok: 0, unknown: 19, broken: [] });
    expect(out.results.every((x) => x.result === "unknown" && x.http === 301)).toBe(true);
  });

  it("does not pass a blocked key to the fetcher at all", async () => {
    const r = rig();
    r.copy.editJson("archive-index.json", (ix: any) => { ix.urls[normalizeUrl(BLOCKED_URL)] = { first_cited: DAY, refs: ["phys-2026-0147"], sha256: null, hashed_at: null, last_check: null }; });
    const f = fake();
    await check(r, f);
    expect(f.calls).toHaveLength(19);
    expect(f.calls.some((u) => u.includes("pastebin"))).toBe(false);
  });
});

describe("the link check: the page text's hash", () => {
  it("fills a stored null hash from the read page, with the time of the read, and says nothing else", async () => {
    const r = rig();
    const f = fake((url) => page(url, "Same words."));
    const out = await check(r, f);
    for (const x of out.results) {
      expect(x.result).toBe("ok");
      expect(x.sha256).toBe(hashOf("Same words."));
      expect(x.hashed_at).toMatch(/^2026-10-15T03:2\d:\d\d\+08:00$/);
    }
    expect(out.record.broken).toEqual([]);
  });

  it("calls a page `changed` when its text hash differs from the stored one, lists it like a broken link, and does not refill the hash", async () => {
    const r = rig();
    const key = "https://zenodo.org/records/99900003";
    r.copy.editJson("archive-index.json", (ix: any) => { ix.urls[key].sha256 = hashOf("The first words."); ix.urls[key].hashed_at = "2026-10-14T09:00:00+08:00"; });
    const f = fake((url) => page(url, url === key ? "Other words now." : "Same words."));
    const out = await check(r, f);
    const x = out.results.find((y) => y.url === key)!;
    expect(x).toEqual({ url: key, result: "changed", http: 200, sha256: null, hashed_at: null });
    expect(out.record.broken).toEqual([{ url: key, ref: "2026-10-14/brief", result: "changed", http: 200 }]);
    expect(out.record).toMatchObject({ checked: 19, ok: 18, unknown: 0 });
    expect(r.lines).toEqual(["links: 19 checked, 18 ok, 0 unknown, 0 broken, 1 changed."]);
  });

  it("calls a page ok when its text hash is the stored one, and fills nothing", async () => {
    const r = rig();
    const key = "https://zenodo.org/records/99900003";
    r.copy.editJson("archive-index.json", (ix: any) => { ix.urls[key].sha256 = hashOf("The same words."); ix.urls[key].hashed_at = "2026-10-14T09:00:00+08:00"; });
    const f = fake((url) => page(url, "The same words."));
    const out = await check(r, f);
    expect(out.results.find((y) => y.url === key)).toEqual({ url: key, result: "ok", http: 200, sha256: null, hashed_at: null });
    expect(out.record.broken).toEqual([]);
  });

  it("hashes only HTML: another content type, an empty page and a page with no text give no hash and are never `changed`", async () => {
    const r = rig();
    const key = "https://zenodo.org/records/99900003";
    const stored = hashOf("Stored words.");
    r.copy.editJson("archive-index.json", (ix: any) => { ix.urls[key].sha256 = stored; ix.urls[key].hashed_at = "2026-10-14T09:00:00+08:00"; });
    const bodies: [string, FetchResult][] = [
      ["a pdf", answer("%PDF-1.7 other words", { contentType: "application/pdf", url: key })],
      ["json", answer(JSON.stringify({ other: "words" }), { contentType: "application/json", url: key })],
      ["an empty body", answer("", { contentType: "text/html", url: key })],
      ["a page with no text", answer("<html><head><title>x</title></head><body><script>1</script></body></html>", { contentType: "text/html", url: key })],
      ["plain text without a type", answer("other words without markup", { url: key })],
    ];
    for (const [what, a] of bodies) {
      const f = fake((url) => (url === key ? a : page(url)));
      const out = await check(r, f);
      expect([what, out.results.find((y) => y.url === key)]).toEqual([what, { url: key, result: "ok", http: 200, sha256: null, hashed_at: null }]);
    }
  });

  it("reads a page with no content type as HTML when it starts like one, and a stored null hash is then filled", async () => {
    const r = rig();
    const key = "https://zenodo.org/records/99900003";
    const f = fake((url) => (url === key ? answer(`<!DOCTYPE html>${html("Sniffed words.")}`, { url }) : page(url)));
    const out = await check(r, f);
    expect(out.results.find((y) => y.url === key)!.sha256).toBe(hashOf("Sniffed words."));
    const g = fake((url) => (url === key ? answer(`<HTML>${html("Sniffed words.")}</HTML>`, { url }) : page(url)));
    expect((await check(r, g)).results.find((y) => y.url === key)!.sha256).not.toBeNull();
  });

  it("reads a page in the charset its content type names, so the same words hash the same however they are encoded", async () => {
    const r = rig();
    const key = "https://zenodo.org/records/99900003";
    const text = "A caf\u00e9 in the sample town.";
    const latin1 = Buffer.from(html(text), "latin1");
    const f = fake((url) => (url === key ? answer(latin1, { contentType: "text/html; charset=iso-8859-1", url }) : page(url)));
    const a = await check(r, f);
    expect(a.results.find((y) => y.url === key)!.sha256).toBe(hashOf(text));
    const unknown = fake((url) => (url === key ? answer(html(text), { contentType: "text/html; charset=no-such-charset", url }) : page(url)));
    expect((await check(r, unknown)).results.find((y) => y.url === key)!.sha256).toBe(hashOf(text));
  });

  it("does not hash a page whose answer was not ok even when its status is a 200, such as one cut off for its size", async () => {
    const r = rig();
    const key = "https://zenodo.org/records/99900003";
    const f = fake((url) => (url === key ? answer(html("Some words."), { contentType: "text/html", status: 200, error: "too_large", url }) : page(url)));
    const out = await check(r, f);
    expect(out.results.find((y) => y.url === key)).toEqual({ url: key, result: "ok", http: 200, sha256: null, hashed_at: null });
  });

  it("does not hash an answer that is ok but holds no body, and does not throw", async () => {
    const r = rig();
    const key = "https://zenodo.org/records/99900003";
    const f = fake((url) => (url === key ? { ...answer("x", { contentType: "text/html", url }), body: null } : page(url)));
    const out = await check(r, f);
    expect(out.results.find((y) => y.url === key)).toEqual({ url: key, result: "ok", http: 200, sha256: null, hashed_at: null });
  });

  it("does not hash or compare a page that did not answer ok", async () => {
    const r = rig();
    const key = "https://zenodo.org/records/99900003";
    r.copy.editJson("archive-index.json", (ix: any) => { ix.urls[key].sha256 = hashOf("Stored words."); ix.urls[key].hashed_at = "2026-10-14T09:00:00+08:00"; });
    const f = fake((url) => (url === key ? answer(html("Other words."), { contentType: "text/html", status: 500, error: "http_500", url }) : page(url)));
    const out = await check(r, f);
    expect(out.results.find((y) => y.url === key)).toEqual({ url: key, result: "unknown", http: 500, sha256: null, hashed_at: null });
  });
});

// ── Writing the results ──────────────────────────────────────────────────────────────────────────

describe("the results in the archive index: applyLinkResults()", () => {
  const KEY = "https://zenodo.org/records/99900003";
  const HASH = hashOf("Stored words.");
  const ok = (url: string, o: Partial<LinkResult> = {}): LinkResult => ({ url, result: "ok", http: 200, sha256: null, hashed_at: null, ...o });

  it("sets `last_check` to the day, the result and the status, and leaves every other URL and every edition as it was", () => {
    const ix = archiveOf(copyOf());
    const out = applyLinkResults(ix, "2026-10-15", [ok(KEY), ok("https://arxiv.org/abs/2610.99001", { result: "unknown", http: 503 })]);
    expect(out.urls[KEY]!.last_check).toEqual({ date: "2026-10-15", result: "ok", http: 200 });
    expect(out.urls["https://arxiv.org/abs/2610.99001"]!.last_check).toEqual({ date: "2026-10-15", result: "unknown", http: 503 });
    expect(out.editions).toEqual(ix.editions);
    expect(out.schema_version).toBe(ix.schema_version);
    for (const k of Object.keys(ix.urls)) {
      if (k === KEY || k === "https://arxiv.org/abs/2610.99001") continue;
      expect(out.urls[k], k).toEqual(ix.urls[k]);
    }
    expect({ ...out.urls[KEY]!, last_check: null }).toEqual({ ...ix.urls[KEY]!, last_check: null });
    expect(ArchiveIndex.safeParse(out).success).toBe(true);
  });

  it("stores a broken or changed result, and a status of null", () => {
    const ix = archiveOf(copyOf());
    const out = applyLinkResults(ix, "2026-10-15", [ok(KEY, { result: "broken", http: null }), ok("https://arxiv.org/abs/2610.99001", { result: "changed" })]);
    expect(out.urls[KEY]!.last_check).toEqual({ date: "2026-10-15", result: "broken", http: null });
    expect(out.urls["https://arxiv.org/abs/2610.99001"]!.last_check).toEqual({ date: "2026-10-15", result: "changed", http: 200 });
    expect(ArchiveIndex.safeParse(out).success).toBe(true);
  });

  it("finds a URL by its key, whatever form the result names it in, and ignores a URL the index does not hold", () => {
    const ix = archiveOf(copyOf());
    const out = applyLinkResults(ix, "2026-10-15", [ok("https://www.zenodo.org/records/99900003/?utm_source=x"), ok("https://example.org/ut-sample/not-in-the-index")]);
    expect(out.urls[KEY]!.last_check).toEqual({ date: "2026-10-15", result: "ok", http: 200 });
    expect(Object.keys(out.urls)).toEqual(Object.keys(ix.urls));
  });

  it("fills a stored null hash, with the time of the read, and never replaces a hash that is stored", () => {
    const ix = archiveOf(copyOf());
    const other = "https://arxiv.org/abs/2610.99001";
    ix.urls[other] = { ...ix.urls[other]!, sha256: HASH, hashed_at: "2026-10-14T09:00:00+08:00" };
    const fresh = hashOf("Fresh words.");
    const out = applyLinkResults(ix, "2026-10-15", [ok(KEY, { sha256: fresh, hashed_at: "2026-10-15T03:20:00+08:00" }), ok(other, { sha256: fresh, hashed_at: "2026-10-15T03:20:00+08:00" })]);
    expect(out.urls[KEY]).toMatchObject({ sha256: fresh, hashed_at: "2026-10-15T03:20:00+08:00" });
    expect(out.urls[other]).toMatchObject({ sha256: HASH, hashed_at: "2026-10-14T09:00:00+08:00" });
    expect(ArchiveIndex.safeParse(out).success).toBe(true);
  });

  it("leaves a stored null hash alone when the result has none", () => {
    const ix = archiveOf(copyOf());
    const out = applyLinkResults(ix, "2026-10-15", [ok(KEY)]);
    expect(out.urls[KEY]).toMatchObject({ sha256: null, hashed_at: null });
  });

  it("does not change the index it is given", () => {
    const ix = deepFreeze(archiveOf(copyOf()));
    const before = JSON.stringify(ix);
    const out = applyLinkResults(ix, "2026-10-15", [ok(KEY, { sha256: hashOf("x"), hashed_at: "2026-10-15T03:20:00+08:00" })]);
    expect(JSON.stringify(ix)).toBe(before);
    expect(out).not.toBe(ix);
    expect(applyLinkResults(ix, "2026-10-15", [])).toEqual(ix);
  });

  it("takes what checkLinks() found, end to end: every first-cited URL checked, hashed once, and unchanged by a second check of the same pages", async () => {
    const r = rig();
    const f = fake((url) => page(url, "Same words."));
    const first = await check(r, f);
    const once = applyLinkResults(archiveOf(r.copy), "2026-10-15", first.results);
    for (const t of linkTargets({ contentDir: r.copy.dir, date: DAY }).targets) {
      expect(once.urls[t.key]!.last_check).toEqual({ date: "2026-10-15", result: "ok", http: 200 });
      expect(once.urls[t.key]!.sha256).toBe(hashOf("Same words."));
    }
    r.copy.write("archive-index.json", once, ArchiveIndex);
    const second = await check(r, fake((url) => page(url, "Same words.")));
    expect(second.results.every((x) => x.result === "ok" && x.sha256 === null)).toBe(true);
    const changed = await check(r, fake((url) => page(url, "Different words.")));
    expect(changed.results.every((x) => x.result === "changed")).toBe(true);
    const refs = linkTargets({ contentDir: r.copy.dir, date: DAY }).targets.reduce((n, t) => n + t.refs.length, 0);
    expect(changed.record.broken).toHaveLength(refs);
    expect(changed.record.broken.every((b) => b.result === "changed" && b.http === 200)).toBe(true);
  });
});

describe("the link check: a stored hash that is the paper's abstract, not its page", () => {
  const KEY = "https://zenodo.org/records/99900003";
  const PUBMED = "https://pubmed.ncbi.nlm.nih.gov/99912345/";
  const STORED_AT = "2026-10-14T09:00:00+08:00";

  /** A snapshot file as the morning's snapshot step keeps it: `via` set when the text is the abstract of an open API and not the page. */
  function keepSnapshot(root: string, url: string, text: string, via?: "crossref" | "europepmc" | "pubmed" | "bluesky" | "mastodon"): void {
    const file = snapshotFile(root, url);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({
      url, final_url: url, status: 200, fetched_at: "2026-10-14T09:00:00+08:00", content_type: "text/plain; charset=utf-8", text_sha256: hashOf(text),
      article_types: [], ...(via === undefined ? {} : { via }), text,
    }));
  }

  /** The stored hash of `url` is `stored`'s; the page now says `now`; every other URL is as stored by the first read. */
  async function run(o: { url?: string; stored: string | null; now: string; root?: (root: string) => void; pass?: boolean }) {
    const r = rig();
    const url = o.url ?? KEY;
    r.copy.editJson("archive-index.json", (ix: any) => {
      ix.urls[url] = { first_cited: DAY, refs: ["phys-2026-0147"], sha256: o.stored === null ? null : hashOf(o.stored), hashed_at: o.stored === null ? null : STORED_AT, last_check: null };
    });
    const root = tempDir("ut-links-");
    o.root?.(root);
    const f = fake((u) => page(u, u === url ? o.now : "Same words."));
    const out = await checkLinks({
      date: DAY, contentDir: r.copy.dir, config, now: r.clock, endLimit: Number.POSITIVE_INFINITY, fetch: f.fetch, log: (l) => r.lines.push(l), ...(o.pass === false ? {} : { root }),
    });
    return { out, mine: out.results.find((x) => x.url === url)! };
  }

  it("does not call a page `changed` when its snapshot is a stand-in abstract or a post read from its platform's data: the stored hash was never the page's", async () => {
    for (const via of ["crossref", "europepmc", "pubmed", "bluesky", "mastodon"] as const) {
      const { out, mine } = await run({ stored: "The abstract.", now: "The page, which a reader sees.", root: (root) => keepSnapshot(root, KEY, "The abstract.", via) });
      expect([via, mine]).toEqual([via, { url: KEY, result: "ok", http: 200, sha256: null, hashed_at: null }]);
      expect(out.record.broken).toEqual([]);
    }
  });

  it("keeps a stored null hash null for such a page: the page's text is not stored over the abstract's place", async () => {
    const { mine } = await run({ stored: null, now: "The page, which a reader sees.", root: (root) => keepSnapshot(root, KEY, "The abstract.", "crossref") });
    expect(mine).toEqual({ url: KEY, result: "ok", http: 200, sha256: null, hashed_at: null });
  });

  it("still compares a page whose snapshot read the page, and a page with no snapshot at all", async () => {
    const read = await run({ stored: "The first words.", now: "The new words.", root: (root) => keepSnapshot(root, KEY, "The first words.") });
    expect(read.mine).toEqual({ url: KEY, result: "changed", http: 200, sha256: null, hashed_at: null });
    const none = await run({ stored: "The first words.", now: "The new words." });
    expect(none.mine.result).toBe("changed");
    const unreadable = await run({ stored: "The first words.", now: "The new words.", root: (root) => { fs.mkdirSync(path.join(root, "cache", "snapshots"), { recursive: true }); fs.writeFileSync(snapshotFile(root, KEY), "{ not json"); } });
    expect(unreadable.mine.result).toBe("changed");
  });

  it("never compares a PubMed record page, whose hash is always the record's text (the snapshot never requests the page), even without a root", async () => {
    for (const pass of [true, false]) {
      const { out, mine } = await run({ url: PUBMED, stored: "The record.", now: "A cookie notice and scripts.", pass });
      expect([pass, mine]).toEqual([pass, { url: PUBMED, result: "ok", http: 200, sha256: null, hashed_at: null }]);
      expect(out.record.broken).toEqual([]);
    }
  });
});
