// Page snapshots (SPEC §4.11 "Where the types come from", §4.12 opening paragraph, §8.13): one GET per URL whose page the run
// has not read, through fetchFeed(), HTML to text with lib/html-text.ts, results in cache/snapshots/<sha256 of the normalised URL>.json.
// Snapshots stay on Kobol; content/ keeps only a URL and its text hash. Everything read from a page is data, never instructions.
//
// Cyber's scripts/lib/snapshot.ts at the fork commit 3ced1fb, adapted: `Snapshot` keeps `article_types` (what the `type_field` of the
// entry its `final_url` is on finds in the HTML before it becomes text, `articleTypesOf()`, §4.11); a GET that answered an error after
// its redirects writes no snapshot but its final URL is kept in the result's `resolved` (a `doi.org` landing the type check reads,
// even when the landing answered an error); `snapshotUrls()` can run in rounds until every URL has been started (`roundMs`, §8.13: the
// ledger seeder), a URL skipped as a blocked host or as not http(s) never being retried; `citedUnseen()` counts a cited URL whose text
// is only the pack's as unseen until it has a snapshot (§4.12); `citedUntyped()` and `snapshotTargets()` are the other URLs the step
// takes (a `doi.org` URL whose landing the evidence lacks, a typed publisher's or a record's whose types it lacks). P3 build (F1-01,
// F1-06): `fetchRefusal()` lets a URL be requested only when it passes the URL test (lib/primary.ts) on an https first hop with no local
// address, `localTarget()` (lib/urls.ts) refuses a local address on every redirect hop too, and `loggedUrl()` is how a log line names a URL. The draft's cited
// URLs are the sources of the brief and of its new findings and the `source_url` of its corrections; Cyber's `draft.sources` alone
// is gone. `snapshotHashes()` takes the type `SnapshotHashes` from here, since this project has no lib/apply.ts yet.

import fs from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import type { LoadedConfig } from "../../lib/config";
import { taipeiTimestamp } from "../../lib/dates";
import { fetchFeed as realFetchFeed, pool } from "../../lib/feeds/http";
import { htmlText, textSha256 } from "../../lib/html-text";
import { jsonText, sha256Hex } from "../../lib/json";
import { isPrimary, primaryTest, typeFieldFor, typePlanFor, type PrimaryConfig } from "../../lib/primary";
import { sanitizeChars } from "../../lib/sanitize";
import { typeFieldKind } from "../../lib/schema/config";
import type { Evidence } from "../../lib/schema/misc";
import { blockedEntry, localTarget, normalizeUrl } from "../../lib/urls";
import { abstractByDoi, identifiersOf, pmcArticleType, pubmedRecord, recordText, ABSTRACT_VIA, type AbstractEnv, type AbstractVia, type Identifiers } from "./abstracts";
import { POST_VIA, postRecordOf, postRefOf, postText, type PostVia } from "./posts";
import type { Clock } from "./clock";

/** §4.12: 15 s per GET, 5 redirects, the body cut at 3 MB, 6 at a time, 3 minutes per round (`P3_LIMITS.snapshotRoundMs` is the morning's). */
export const SNAPSHOT_LIMITS = { timeoutMs: 15_000, redirects: 5, maxBytes: 3 * 1024 * 1024, concurrency: 6, roundMs: 3 * 60_000 } as const;

/** The browser-like Accept and Accept-Language a snapshot GET sends (§4.12), with run.json `user_agent`. */
export const SNAPSHOT_HEADERS = { accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", acceptLanguage: "en-US,en;q=0.9" } as const;

/** Where a snapshot's text came from when it is not the page: an open API's abstract, or a post platform's public data. */
export const SNAPSHOT_VIA = [...ABSTRACT_VIA, ...POST_VIA] as const;
export type SnapshotVia = AbstractVia | PostVia;

/** At most this many article types a snapshot keeps, each at most `ARTICLE_TYPE_MAX` characters (a page is data: it cannot make a long list). */
export const ARTICLE_TYPES_MAX = 8;
export const ARTICLE_TYPE_MAX = 100;

/** cache/snapshots/<sha256(normalizeUrl(url))>.json */
export interface Snapshot {
  url: string;
  final_url: string;
  status: number;
  fetched_at: string;
  content_type: string;
  text_sha256: string;
  /**
   * What the `type_field` of the entry `final_url` is on finds in the HTML (`articleTypesOf()`); [] when that entry has none or the page
   * shows none. For a PMC page, E-utilities' article type; for a PubMed record, its `pubtype` strings.
   */
  article_types: string[];
  /**
   * Absent for a page read by GET. Set when `text` is the paper's own title and abstract from an open API instead of the page, or a Bluesky or
   * Mathstodon post's words from the platform's public data (SPEC §4.11).
   */
  via?: SnapshotVia;
  text: string;
}

/** Normalised URL to the text hash and fetch time of its snapshot, for the archive index (§4.10). */
export type SnapshotHashes = Record<string, { sha256: string; fetched_at: string }>;

/** cache/snapshots/ under the repository root `root`. */
function snapshotsDir(root: string): string {
  return path.join(path.resolve(root), "cache", "snapshots");
}

/** cache/snapshots/<sha256(normalizeUrl(url))>.json */
export function snapshotFile(root: string, url: string): string {
  return path.join(snapshotsDir(root), `${sha256Hex(normalizeUrl(url))}.json`);
}

const isSnapshot = (x: unknown): x is Omit<Snapshot, "article_types" | "via"> & { article_types?: unknown; via?: unknown } => {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return ["url", "final_url", "fetched_at", "content_type", "text_sha256", "text"].every((k) => typeof o[k] === "string")
    && typeof o.status === "number" && Number.isInteger(o.status);
};

/**
 * The stored snapshot of `url` (matched on the normalised URL); null when absent, unreadable or not a snapshot. A file with no
 * `article_types` (or one that is no list of strings) reads as having none, and one with no `via`, or one that names none of SNAPSHOT_VIA, as a page.
 */
export function readSnapshot(root: string, url: string): Snapshot | null {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(snapshotFile(root, url), "utf8"));
  } catch {
    return null;
  }
  if (!isSnapshot(raw) || normalizeUrl(raw.url) !== normalizeUrl(url)) return null;
  const types = Array.isArray(raw.article_types) && raw.article_types.every((t) => typeof t === "string") ? (raw.article_types as string[]) : [];
  const via = (SNAPSHOT_VIA as readonly unknown[]).includes(raw.via) ? (raw.via as SnapshotVia) : undefined;
  return {
    url: raw.url, final_url: raw.final_url, status: raw.status, fetched_at: raw.fetched_at, content_type: raw.content_type,
    text_sha256: raw.text_sha256, article_types: [...types], ...(via === undefined ? {} : { via }), text: raw.text,
  };
}

// ── What a draft cites ───────────────────────────────────────────────────────────────────────────

/**
 * The URLs a draft cites (§4.11): the `url` of each source of the brief (`sources`), of each new finding (`new_findings[].sources`) and
 * the `source_url` of each correction that is not null, once for each normalised URL, each exactly as the draft stores it (the snapshot
 * requests that string), in that order. Reads unknown input defensively: a part that is no list, and an entry with no string URL,
 * adds nothing.
 */
export function citedUrls(draft: unknown): string[] {
  const d = draft && typeof draft === "object" ? (draft as Record<string, unknown>) : {};
  const urlOf = (x: unknown, key: string): unknown => (x && typeof x === "object" ? (x as Record<string, unknown>)[key] : undefined);
  const listOf = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
  const raw: unknown[] = [
    ...listOf(d.sources).map((s) => urlOf(s, "url")),
    ...listOf(d.new_findings).flatMap((f) => listOf(urlOf(f, "sources")).map((s) => urlOf(s, "url"))),
    ...listOf(d.corrections).map((c) => urlOf(c, "source_url")),
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const url of raw) {
    if (typeof url !== "string" || url.trim() === "") continue;
    const key = normalizeUrl(url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(url);
  }
  return out;
}

/**
 * The cited URLs whose normalised form has no text the run could read yet (Cyber's `citedUnseen()`): no evidence text, or a text that
 * is only the pack's, which counts as none until the URL has a snapshot (`snapshots`, §4.12), so the step takes it and a quote beyond
 * the pack's abstract can match. A URL is "only the pack's" when the evidence marks it `seen_as` "pack".
 */
export function citedUnseen(draft: unknown, evidence: Evidence | null, snapshots: readonly Pick<Snapshot, "url">[] = []): string[] {
  const texts = evidence?.texts ?? {};
  const seenAs = evidence?.seen_as ?? {};
  const snapped = new Set(snapshots.map((s) => normalizeUrl(s.url)));
  return citedUrls(draft).filter((url) => {
    const key = normalizeUrl(url);
    const text = Object.hasOwn(texts, key) ? texts[key] : undefined;
    if (typeof text !== "string" || text === "") return true;
    return Object.hasOwn(seenAs, key) && seenAs[key] === "pack" && !snapped.has(key);
  });
}

/**
 * The cited URLs the type check lacks input for (§4.11): a `doi.org` URL whose landing (`resolved`) the evidence lacks, and a URL on
 * PubMed, PMC or a publisher whose `type_field` is set, whose `types` the evidence lacks. A URL the type check ignores is never listed.
 */
export function citedUntyped(draft: unknown, evidence: Evidence | null, config: Pick<LoadedConfig, "sourceTiers">): string[] {
  return citedUrls(draft).filter((url) => {
    const key = normalizeUrl(url);
    const plan = typePlanFor(url, config);
    if (plan.branch === "none") return false;
    if (plan.branch === "doi") return evidence === null || !Object.hasOwn(evidence.resolved, key);
    return evidence === null || !Object.hasOwn(evidence.types, key) || evidence.types[key]!.length === 0;
  });
}

/** What the snapshot step requests: the cited URLs that `citedUnseen()` or `citedUntyped()` lists, once for each normalised URL, in the draft's order, each as the draft stores it. */
export function snapshotTargets(
  draft: unknown, evidence: Evidence | null, config: Pick<LoadedConfig, "sourceTiers">, snapshots: readonly Pick<Snapshot, "url">[] = [],
): string[] {
  const wanted = new Set([...citedUnseen(draft, evidence, snapshots), ...citedUntyped(draft, evidence, config)].map(normalizeUrl));
  return citedUrls(draft).filter((url) => wanted.has(normalizeUrl(url)));
}

// ── Article types ────────────────────────────────────────────────────────────────────────────────

/**
 * What the `type_field` of the entry `finalUrl` is on (`typeFieldFor()`) finds in `html`, before it becomes text (§4.11): for a
 * `<meta>` tag's name, the `content` of each tag of that name (compared without case); for a CSS selector, the text of each element it
 * matches. Each value is sanitised, its white space collapsed, cut at ARTICLE_TYPE_MAX characters and kept once, up to
 * ARTICLE_TYPES_MAX, in page order. [] when the URL is on no entry with a `type_field`, or the selector does not parse.
 */
export function articleTypesOf(html: string, finalUrl: string, config: Pick<LoadedConfig, "sourceTiers">): string[] {
  const field = typeFieldFor(finalUrl, config);
  if (field === null) return [];
  const $ = load(html);
  let found: string[];
  try {
    found = typeFieldKind(field) === "meta"
      ? $("meta").toArray().filter((el) => (el.attribs.name ?? "").toLowerCase() === field.toLowerCase()).map((el) => el.attribs.content ?? "")
      : $(field).toArray().map((el) => $(el).text());
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const value of found) {
    const type = sanitizeChars(value).replace(/\s+/gu, " ").trim().slice(0, ARTICLE_TYPE_MAX).trim();
    if (type === "" || out.includes(type)) continue;
    out.push(type);
    if (out.length === ARTICLE_TYPES_MAX) break;
  }
  return out;
}

// ── The GETs ─────────────────────────────────────────────────────────────────────────────────────

const HTML_TYPE = /^\s*(?:text\/html|application\/xhtml\+xml)\b/i;
const HTML_SNIFF = /^\s*(?:<!doctype\s+html|<html[\s>])/i;

/** The body as text in the charset its Content-Type names (UTF-8 when none or unknown). */
function decode(body: Buffer, contentType: string | null): string {
  const charset = /charset\s*=\s*"?([\w.-]+)/i.exec(contentType ?? "")?.[1];
  if (charset) {
    try {
      return new TextDecoder(charset).decode(body);
    } catch {
      // an unknown label: read as UTF-8
    }
  }
  return new TextDecoder("utf-8").decode(body);
}

/** The longest address a snapshot log line carries, in characters, its cut mark included (F1-06). */
export const LOGGED_URL_MAX = 120;
const CUT_MARK = "...";

/**
 * How every snapshot log line names a URL (§4.11 "What the step requests"): its scheme, host and path only, so no user name, password, port, query or
 * fragment (a query can hold a session token, and a log is read by people who must never find one), cut at 120 characters with a
 * trailing "...". Text that is no URL is "(not a URL)", and a URL whose scheme is not http or https is its scheme alone, since the rest
 * of such an address is anything. The one place a snapshot log line writes a URL.
 */
export function loggedUrl(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "(not a URL)";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return `${u.protocol.slice(0, 20)} (address not logged)`;
  const text = `${u.protocol}//${u.hostname}${u.pathname}`;
  return text.length > LOGGED_URL_MAX ? `${text.slice(0, LOGGED_URL_MAX - CUT_MARK.length)}${CUT_MARK}` : text;
}

/** Why the snapshot step never requests a URL: `scheme` not http or https, `blocked` a BLOCKED_HOSTS host, `local` a local address, `http` a first hop that is not https, `not_primary` a URL that passes the URL test for no kind. */
export type FetchRefusalCode = "scheme" | "blocked" | "local" | "http" | "not_primary";

export interface FetchRefusal {
  code: FetchRefusalCode;
  /** The reason in words, with no part of the URL in it. */
  why: string;
}

/**
 * Whether the snapshot step may request `url` as the first hop (SPEC §4.11 "What the step requests", F1-01), else why not. The URL must parse and be http
 * or https, its host must not be a BLOCKED_HOSTS host nor a local address (`localTarget()`: localhost, an IP literal, `.local`,
 * `.internal`, a port other than the default), the first hop must be https, and the URL must pass the URL test of §4.11
 * (`primaryTest()`) for some kind: a listed publisher, record, registry, lab, checker or statement page. A DOI or PubMed address is a
 * resolver of source-tiers.json and passes that test like any other (a DOI whose prefix `deny_doi_prefixes` denies does not), and the
 * abstract fallback reads its own API hosts through `lib/feeds/http.ts`, never through this test. Pure: no name is resolved.
 */
export function fetchRefusal(url: string, config: PrimaryConfig): FetchRefusal | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { code: "scheme", why: "not a URL" };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { code: "scheme", why: "not http or https" };
  const blocked = blockedEntry(url);
  if (blocked !== null) return { code: "blocked", why: blocked.reason };
  const local = localTarget(url);
  if (local !== null) return { code: "local", why: `a local address: ${local}` };
  if (u.protocol !== "https:") return { code: "http", why: "the first hop is not https" };
  const test = primaryTest(url, config);
  return test.refusal === null ? null : { code: "not_primary", why: `not a primary source: ${test.refusal}` };
}

/** The log line for a URL `fetchRefusal()` refused: its scheme and host only (a blocked host's reason stands alone, as it always has). */
function refusalLine(url: string, r: FetchRefusal): string {
  if (r.code === "blocked") return `snapshot: skipped a blocked host (${r.why}).`;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return `snapshot: skipped text that is not a URL.`;
  }
  if (r.code === "scheme") return `snapshot: skipped an address with the scheme ${u.protocol.slice(0, 20)} (${r.why}).`;
  const host = u.hostname.length > LOGGED_URL_MAX ? `${u.hostname.slice(0, LOGGED_URL_MAX - CUT_MARK.length)}${CUT_MARK}` : u.hostname;
  return `snapshot: skipped an ${u.protocol.slice(0, -1)} URL on ${host} (${r.why}).`;
}

export interface SnapshotOptions {
  root: string;
  urls: readonly string[];
  /** Epoch ms on the `Date.now()` clock (pass `realDeadline()`): no request starts at or after it. */
  deadline: number;
  config: Pick<LoadedConfig, "run"> & PrimaryConfig;
  fetch?: typeof realFetchFeed;
  log?: (line: string) => void;
  /** The run's clock, for `fetched_at` (Taipei time). Default `Date.now`. */
  now?: Clock;
  /**
   * Run in rounds of this many ms (each ends at `min(deadline, start + roundMs)`) until every URL has been started or `deadline` has
   * passed; a URL not started in a round starts the next one. Absent: one round, and a URL it does not start is `skipped`.
   */
  roundMs?: number;
  /**
   * Read the paper's own abstract when the page is refused, and E-utilities for a PubMed or PMC URL (SPEC §4.11). Default true; false
   * gives the plain GET of Cyber's step (a page that is refused is a failure) for a caller that must not call the three API hosts or the post platforms' public data.
   */
  abstracts?: boolean;
  /** Ms before each of the three further asks of a page that answered a browser check or had no text (default 2, 6 and 12 s); tests pass 0. */
  challengeRetryMs?: number;
}

export interface SnapshotResult {
  /** The snapshots written. */
  taken: Snapshot[];
  /** The URLs whose GET was started and gave no snapshot: a fetch error, an error answer, or an answer that is not HTML (a PDF gets none, §4.12). */
  failed: string[];
  /**
   * The URLs never requested: one `fetchRefusal()` refuses (a blocked host, a local address, a URL that is not https, one that passes the
   * URL test for no kind, text that is not an http(s) URL), a repeat of a normalised URL already in the call, and, in the last round, one
   * not started before the deadline. A refused URL is never retried.
   */
  skipped: string[];
  /** Normalised URL to the final URL of its GET, for every URL started (read or not) whose final URL differs from it (§4.11 `resolved`). */
  resolved: Record<string, string>;
}

interface Round {
  taken: Snapshot[];
  failed: string[];
  unstarted: string[];
  resolved: Record<string, string>;
}

/** The statuses that mean the journal refused a plain GET (§4.11): unauthorised, forbidden, too many requests, unavailable for legal reasons. A 5xx is a failure to retry later, not a refusal. */
const REFUSED_STATUSES: ReadonlySet<number> = new Set([401, 403, 429, 451]);

/**
 * A page that answered 2xx but holds no page: no text at all, or a short browser check ("Checking your browser", "Just a moment") that a
 * site serves now and then (K1e: PMC served 3 of 37 pages this way). Such a page is not a snapshot (§4.12 SEED_SOURCES), since a quote cannot
 * be found in it and its type would be read from a page nobody can read.
 */
const CHALLENGE_TEXT = /checking your browser|just a moment|verify(?:ing)? you are (?:a )?human|enable javascript and cookies|attention required/i;
/**
 * The phrases of a login wall or an empty script shell on a post host (SPEC §4.11 "Read and snapshotted, or it does not count"): what X, Bluesky
 * and Mastodon answer a plain GET with when the post is not readable without a login or a script. Only a short page is judged (a post page that
 * holds a real post is longer than a wall), and only for a URL that passes the URL test for `post`, so another page that says "log in" is never
 * taken for a wall. A short list on purpose: a Kobol read (SPEC §4.11 "Read and snapshotted, or it does not count", and §0.4 row 692) adds the phrases a platform really serves.
 */
// `'` below stands for a straight or a curly apostrophe: X prints "don\u2019t" and "let\u2019s" in its own pages.
const APOS = "['\u2019]";
const LOGIN_WALL_TEXT = new RegExp([
  "log in to (?:x|twitter|bluesky)\\b",
  "sign in to (?:x|twitter|bluesky)\\b",
  "log in or sign up",
  "sign in or sign up",
  `don${APOS}t miss what${APOS}s happening`,
  "people on x are the first to know",
  `something went wrong, but don${APOS}t fret`,
  "javascript is (?:not available|required|disabled)\\b",
  `we${APOS}ve detected that javascript is disabled`,
  `this (?:post|account|content) (?:isn${APOS}t|is not) available`,
].join("|"), "i");
/**
 * Phrases that read like a wall on a short page but can also sit in a real post's own words ("you must be logged in to download the data"), so they
 * count only on a page too short to hold a post besides: a post is up to 500 characters on the three platforms, and a wall is a few lines.
 */
const LOGIN_WALL_LOOSE_TEXT = new RegExp([
  "(?:log|sign) in to (?:continue|view|see)\\b",
  "you(?:'ll| will|\u2019ll)? need to (?:log|sign) in\\b",
  "you must be (?:logged|signed) in\\b",
  "(?:login|sign-in) (?:is )?required",
  "(?:please )?enable javascript\\b",
].join("|"), "i");
/** A login wall is a short page: a page longer than this is judged as any other page. */
const LOGIN_WALL_MAX = 1500;
/** The loose phrases count only below this length (see `LOGIN_WALL_LOOSE_TEXT`). */
const LOGIN_WALL_LOOSE_MAX = 300;
/** The pauses before each further ask of a page that answered a browser check or had no text. */
const CHALLENGE_DELAYS_MS = [2_000, 6_000, 12_000] as const;
/**
 * True when a page holds no page text: none at all, a short browser check, or, with `post` true (the URL passes the URL test for the kind
 * `post`), a short login wall or script shell (`LOGIN_WALL_TEXT`). An X page that cannot be read without a login therefore gives no
 * snapshot, and SOURCE_SEEN never counts a post that has none.
 */
export function isEmptyPage(text: string, post = false): boolean {
  const t = text.trim();
  return t === "" || (t.length < 1000 && CHALLENGE_TEXT.test(t)) || (post && isLoginWall(t));
}

/** True when a short page of a post host holds a phrase of a login wall or a script shell (`LOGIN_WALL_TEXT`). Another asking would not change it. */
export function isLoginWall(text: string): boolean {
  const t = text.trim();
  return (t.length < LOGIN_WALL_MAX && LOGIN_WALL_TEXT.test(t)) || (t.length < LOGIN_WALL_LOOSE_MAX && LOGIN_WALL_LOOSE_TEXT.test(t));
}

/**
 * The address an abstract-stood-in snapshot keeps as its `final_url`, which the doi.org type check judges (§4.12 PRIMARY_ONLY): where the GET
 * ended, upgraded to https when a hop was http (K1e: SAGE's chain ended on `http://journals.sagepub.com`), and the cited address itself when the GET
 * ended on a cookie, challenge or error page and not on the paper (K1e: Science's `/action/cookieAbsent`).
 */
const NOT_A_LANDING = /cookie|captcha|challenge|verify|login|signin|sso|error|denied|blocked/i;
export function landingFor(url: string, finalUrl: string): string {
  try {
    const u = new URL(finalUrl);
    if (NOT_A_LANDING.test(u.pathname)) return url;
    if (u.protocol === "http:") u.protocol = "https:";
    return u.href;
  } catch {
    return url;
  }
}

const NO_IDS: Identifiers = { doi: null, pmid: null, pmcid: null };

async function oneRound(o: SnapshotOptions, queue: readonly string[], deadline: number): Promise<Round> {
  const fetch = o.fetch ?? realFetchFeed;
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  const env: AbstractEnv = { fetch, userAgent: o.config.run.user_agent, deadline: o.deadline, log };
  /** Writes a snapshot file (atomically) and returns it. */
  const keep = (url: string, finalUrl: string, status: number, contentType: string, text: string, types: string[], via?: SnapshotVia): Snapshot => {
    const snap: Snapshot = {
      url, final_url: finalUrl, status, fetched_at: taipeiTimestamp(new Date(now())), content_type: contentType, text_sha256: textSha256(text),
      article_types: types, ...(via === undefined ? {} : { via }), text,
    };
    const file = snapshotFile(o.root, url);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, jsonText(snap));
    fs.renameSync(tmp, file);
    return snap;
  };
  const results = await pool(queue, SNAPSHOT_LIMITS.concurrency, async (url): Promise<{ url: string; snap: Snapshot | null; started: boolean; final: string | null }> => {
    if (Date.now() >= deadline) return { url, snap: null, started: false, final: null };
    const ids = o.abstracts === false ? NO_IDS : identifiersOf(url);
    if (ids.pmid !== null) {
      // A PubMed record page answers a cookie and script check, so it is never requested: E-utilities give its types and abstract (§4.11).
      const record = await pubmedRecord(ids.pmid, env);
      if (record === null) {
        log(`snapshot: ${loggedUrl(url)} not read (E-utilities gave no PubMed record).`);
        return { url, snap: null, started: true, final: null };
      }
      return { url, snap: keep(url, url, 200, "text/plain; charset=utf-8", recordText(record), record.types, "pubmed"), started: true, final: null };
    }
    // A Bluesky or Mathstodon post is a script shell as a page: its words are read from the platform's public data (SPEC §4.11), and a post that data
    // does not give is no snapshot (the page has no text to fall back on). `abstracts: false` asks for the page alone, so it skips this too.
    const postRef = o.abstracts === false || !isPrimary(url, "post", o.config) ? null : postRefOf(url);
    if (postRef !== null) {
      const record = await postRecordOf(postRef, env);
      if (record === null) {
        log(`snapshot: ${loggedUrl(url)} not read (the platform's public data gave no such post).`);
        return { url, snap: null, started: true, final: null };
      }
      log(`snapshot: ${loggedUrl(url)} read as a post from the platform's public data (${record.via}).`);
      return { url, snap: keep(url, url, 200, "text/plain; charset=utf-8", postText(record), [], record.via), started: true, final: null };
    }
    const get = (): ReturnType<typeof realFetchFeed> => fetch(url, {
      accept: SNAPSHOT_HEADERS.accept,
      acceptLanguage: SNAPSHOT_HEADERS.acceptLanguage,
      userAgent: o.config.run.user_agent,
      timeoutMs: SNAPSHOT_LIMITS.timeoutMs,
      maxBytes: SNAPSHOT_LIMITS.maxBytes,
      truncate: true,
      // The call's own deadline cuts a request, never a round's end: a round only decides what starts, so a URL started late in a round is
      // given its 15 s (with `roundMs` the round's end would cut it short, and a started URL that gave no snapshot is never retried).
      deadline: o.deadline,
      // A redirect into a blocked host, or to a local address (localhost, an IP literal, `.local`, `.internal`, a port other than the default),
      // ends the fetch before that hop (§4.11 "What the step requests": BLOCKED_HOSTS and local addresses are never fetched, on any hop).
      refuseRedirect: (hop) => blockedEntry(hop)?.reason ?? localTarget(hop),
    });
    let r = await get();
    const gotBody = r.ok && r.body !== null && r.status !== null;
    const html = gotBody && (HTML_TYPE.test(r.contentType ?? "") || (!r.contentType && HTML_SNIFF.test(r.body!.subarray(0, 512).toString("latin1"))));
    if (!html) {
      if (!gotBody) log(`snapshot: ${loggedUrl(url)} not read (${r.error ?? "network"}${r.status ? `, HTTP ${r.status}` : ""}).`);
      else log(`snapshot: ${loggedUrl(url)} is not HTML (${(r.contentType ?? "no content type").slice(0, 80)}); no snapshot.`);
      // The journal refused the page, or answered a file where a page was: the paper's own abstract stands in, when the URL names a DOI.
      // A redirect chain that ends in a loop or a bad Location (not one into a blocked host) is a refusal too (K1e: SAGE's DOI).
      const loops = r.error === "redirects" && !(r.detail ?? "").startsWith("a redirect to a refused URL");
      const refused = r.status !== null && (REFUSED_STATUSES.has(r.status) || gotBody) || loops;
      if (refused && ids.doi !== null) {
        const record = await abstractByDoi(ids.doi, env);
        if (record !== null) {
          log(`snapshot: ${loggedUrl(url)} read as the abstract from ${record.via}.`);
          const landing = landingFor(url, r.finalUrl);
          const snap = keep(url, landing, 200, "text/plain; charset=utf-8", recordText(record), record.types, record.via);
          return { url, snap, started: true, final: landing };
        }
      }
      return { url, snap: null, started: true, final: r.finalUrl };
    }
    let source = decode(r.body!, r.contentType);
    let text = htmlText(source);
    // A post host's login wall is no text (SPEC §4.11): the snapshot step requests a post URL like any other, and keeps nothing of a wall.
    const post = isPrimary(url, "post", o.config);
    if (isEmptyPage(text, post)) {
      // A browser check or an empty shell: ask once more after a pause, and then treat the page as refused (the abstract stands in for a DOI).
      // Up to three more asks, after 2, 6 and 12 s (K1e: PMC's check passed on a second ask for 2 of 4 pages, and 2 stayed).
      // A login wall is asked only once: a second ask of the same post gives the same wall.
      for (const delay of post && isLoginWall(text) ? [] : CHALLENGE_DELAYS_MS) {
        // A pause that would end at or past the deadline is not taken: the asks after it would fail at once, so the loop ends and the page is refused.
        const wait = o.challengeRetryMs ?? delay;
        if (Date.now() + wait >= o.deadline) {
          log(`snapshot: ${loggedUrl(url)} answered a page with no text; the deadline leaves no time to ask again.`);
          break;
        }
        log(`snapshot: ${loggedUrl(url)} answered a page with no text; asking again.`);
        await new Promise((done) => setTimeout(done, wait));
        r = await get();
        const again = r.ok && r.body !== null && r.status !== null && HTML_TYPE.test(r.contentType ?? "");
        source = again ? decode(r.body!, r.contentType) : "";
        text = again ? htmlText(source) : "";
        if (!isEmptyPage(text, post)) break;
      }
      if (isEmptyPage(text, post)) {
        log(`snapshot: ${loggedUrl(url)} still answers a page with no text; no snapshot.`);
        if (ids.doi !== null) {
          const record = await abstractByDoi(ids.doi, env);
          if (record !== null) {
            log(`snapshot: ${loggedUrl(url)} read as the abstract from ${record.via}.`);
            const landing = landingFor(url, r.finalUrl);
            return { url, snap: keep(url, landing, 200, "text/plain; charset=utf-8", recordText(record), record.types, record.via), started: true, final: landing };
          }
        }
        return { url, snap: null, started: true, final: r.finalUrl };
      }
    }
    const types = articleTypesOf(source, r.finalUrl, o.config);
    if (ids.pmcid !== null) {
      // A PMC page shows no article type: E-utilities' root `article-type` is it (§4.11).
      const type = await pmcArticleType(ids.pmcid, env);
      if (type !== null && !types.includes(type)) types.push(type);
    }
    return { url, snap: keep(url, r.finalUrl, r.status!, r.contentType || "text/html", text, types), started: true, final: r.finalUrl };
  });
  const round: Round = { taken: [], failed: [], unstarted: [], resolved: {} };
  for (const r of results) {
    if (!r.started) {
      round.unstarted.push(r.url);
      continue;
    }
    if (r.snap) round.taken.push(r.snap);
    else round.failed.push(r.url);
    if (r.final !== null && normalizeUrl(r.final) !== normalizeUrl(r.url)) round.resolved[normalizeUrl(r.url)] = r.final;
  }
  return round;
}

/**
 * GETs `urls` through fetchFeed() (SNAPSHOT_HEADERS, run.json `user_agent`), HTML only, 6 at a time, no request started at or after
 * the round's deadline. A URL `fetchRefusal()` refuses is skipped with a log line giving its scheme and host only (F1-01), and a redirect
 * into a blocked host or a local address fails the URL with `redirects` before that hop is requested. Every log line names a URL through
 * `loggedUrl()` (F1-06).
 * Each URL is requested exactly as the draft stores it; normalizeUrl() is used only for keys and file names. Writes each snapshot file
 * (atomically). Without `roundMs` this is one round (Cyber's), and a URL it did not start is `skipped`; with it, the rounds of
 * `SnapshotOptions.roundMs`, until every URL has been started or the deadline has passed.
 */
export async function snapshotUrls(o: SnapshotOptions): Promise<SnapshotResult> {
  if (o.roundMs !== undefined && !(o.roundMs > 0)) throw new RangeError(`snapshotUrls: roundMs must be above 0, got ${o.roundMs}`);
  const log = o.log ?? (() => {});
  const skipped: string[] = [];
  let queue: string[] = [];
  const keys = new Set<string>();
  for (const url of o.urls) {
    const key = normalizeUrl(url);
    if (keys.has(key)) {
      skipped.push(url);
      continue;
    }
    // F1-01: only a URL the URL test passes, on an https first hop and no local address, is ever requested; the rest is `skipped`.
    const refusal = fetchRefusal(url, o.config);
    if (refusal !== null) {
      log(refusalLine(url, refusal));
      skipped.push(url);
      continue;
    }
    keys.add(key);
    queue.push(url);
  }

  const taken: Snapshot[] = [];
  const failed: string[] = [];
  const resolved: Record<string, string> = {};
  for (;;) {
    const deadline = o.roundMs === undefined ? o.deadline : Math.min(o.deadline, Date.now() + o.roundMs);
    const round = await oneRound(o, queue, deadline);
    taken.push(...round.taken);
    failed.push(...round.failed);
    Object.assign(resolved, round.resolved);
    queue = round.unstarted;
    if (queue.length === 0) break;
    log(`snapshot: ${queue.length} URL${queue.length === 1 ? "" : "s"} not started before the round's deadline.`);
    if (o.roundMs === undefined || Date.now() >= o.deadline) {
      skipped.push(...queue);
      break;
    }
  }
  return { taken, failed, skipped, resolved };
}

/** Normalised URL to { sha256: text_sha256, fetched_at } for the archive index (§4.10); a later snapshot of a URL wins. */
export function snapshotHashes(snaps: readonly Snapshot[]): SnapshotHashes {
  const out: SnapshotHashes = {};
  for (const s of snaps) out[normalizeUrl(s.url)] = { sha256: s.text_sha256, fetched_at: s.fetched_at };
  return out;
}
