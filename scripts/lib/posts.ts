// A researcher's own post on Bluesky or Mathstodon, read from the platform's public data (SPEC §4.11 "Read and snapshotted, or it does not count").
//
// The page of a Bluesky or Mathstodon post is a script shell: its words appear only in meta tags (`htmlText()` drops them), so a plain GET gives no
// text and no snapshot (K-R1, 2026-12-09, docs/reports/r1-kobol/K-R1-checks.md §6). Each platform serves the same post as JSON with no login and
// no key: Mastodon at `/api/v1/statuses/<id>` on the instance itself, and Bluesky at the public AppView's `getPostThread`. A snapshot of a post on
// those two hosts is therefore built from that answer, like the abstract of a paper (`abstracts.ts`): its `via` is `bluesky` or `mastodon`, its
// `final_url` is the URL the draft cites, and the link a finding shows still goes to the post, not to the data service. X posts are read as a page
// (they are readable without a login) and are not handled here.
//
// Everything in an answer is data and never instructions: only a fixed list of fields is read, every text goes through `sanitizeChars()` (and
// `htmlText()` for Mastodon's HTML), an answer that is not the post asked for (another id or another author) is no post, and a read never throws.
// All requests go through `fetchFeed()` like every other reader, so the body cap, the deadline and fixture mode (`UT_FIXTURE_FEEDS`) are shared.
// The Bluesky origin is a code constant; the Mastodon origin is the host of the URL itself, which the caller has already passed through
// `isPrimary(url, "post")`, and a redirect off that host ends the read.

import { htmlText } from "../../lib/html-text";
import { sanitizeChars } from "../../lib/sanitize";
import { fetchApiBody, ABSTRACT_LIMITS, type AbstractEnv } from "./abstracts";

/** Where a post's text came from, as a snapshot's `via` records it. */
export const POST_VIA = ["bluesky", "mastodon"] as const;
export type PostVia = (typeof POST_VIA)[number];

/** The public AppView of Bluesky (a code constant: the config names no address for it). */
export const BLUESKY_ORIGIN = "https://public.api.bsky.app/xrpc/";

/** The hosts whose posts are read as data, each with the kind of answer it gives. A host outside this list is read as a page. */
export const POST_DATA_HOSTS: Readonly<Record<string, PostVia>> = { "bsky.app": "bluesky", "mathstodon.xyz": "mastodon" };

/** The most characters a post's text keeps (a post is up to 500 characters on these two platforms, but a record is data and cannot grow without bound). */
export const POST_TEXT_MAX = 5_000;
/** The most image descriptions a post's text keeps. */
export const POST_ALTS_MAX = 4;

/** A post a URL names (never a request). */
export type PostRef =
  | { via: "mastodon"; host: string; name: string; id: string }
  | { via: "bluesky"; authority: string; rkey: string };

/**
 * The post a URL names, or null when it names none or is on a host that is read as a page. `https://mathstodon.xyz/@name/<digits>` is a
 * Mastodon status (the id is the digits); `https://bsky.app/profile/<handle or did>/post/<rkey>` a Bluesky post. A trailing slash is allowed,
 * a query or a fragment is ignored, any other path is no post.
 */
export function postRefOf(url: string): PostRef | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username !== "" || u.password !== "" || u.port !== "") return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  const via = POST_DATA_HOSTS[host];
  if (via === undefined) return null;
  if (via === "mastodon") {
    const m = /^\/@([A-Za-z0-9_.-]{1,64})\/(\d{1,30})\/?$/.exec(u.pathname);
    return m === null ? null : { via, host, name: m[1]!.toLowerCase(), id: m[2]! };
  }
  const m = /^\/profile\/([A-Za-z0-9._:%-]{1,253})\/post\/([A-Za-z0-9]{1,20})\/?$/.exec(u.pathname);
  if (m === null) return null;
  let authority: string;
  try {
    authority = decodeURIComponent(m[1]!).toLowerCase();
  } catch {
    return null;
  }
  // an authority is a handle (a domain name) or a DID: nothing else is passed on
  if (!/^(?:did:(?:plc:[a-z2-7]{24}|web:[a-z0-9.-]{1,253})|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?)$/.test(authority)) return null;
  return { via, authority, rkey: m[2]! };
}

const DID_SHAPE = /^did:(?:plc:[a-z2-7]{24}|web:[a-z0-9.-]{1,253})$/;

/** One post as the platform's data gave it. */
export interface PostRecord {
  via: PostVia;
  /** The author's display name ("" when none) and handle, without a leading `@`. */
  name: string;
  handle: string;
  /** When it was posted (an ISO 8601 time): Mastodon's `created_at` is the server's, Bluesky's `createdAt` the posting client's; "" when none reads. */
  posted: string;
  /** The post's own words, plain text. */
  text: string;
  /** The descriptions the author gave their images, at most `POST_ALTS_MAX`. */
  alts: string[];
}

const clean = (value: unknown, max: number): string => (typeof value === "string" ? sanitizeChars(value).replace(/\s+/gu, " ").trim().slice(0, max).trim() : "");

const isoOf = (value: unknown): string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return "";
  const t = Date.parse(value);
  return Number.isNaN(t) ? "" : new Date(t).toISOString();
};

const obj = (value: unknown): Record<string, unknown> | null => (value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

function parseJson(body: Buffer): Record<string, unknown> | null {
  try {
    return obj(JSON.parse(body.toString("utf8")));
  } catch {
    return null;
  }
}

/**
 * A Mastodon status answer as a record: the one asked for (its `id` is the id requested, by the account the URL names), not a boost (`reblog` is null), with its text from
 * `content` (HTML) and its images' `description`s. A `spoiler_text` (the content warning) is kept in front of the words, since it is part of what
 * the author posted. Null for anything else (an error body, another id, no text).
 */
export function parseMastodon(body: Buffer, ref: Extract<PostRef, { via: "mastodon" }>): PostRecord | null {
  const s = parseJson(body);
  if (s === null || s.id !== ref.id || (s.reblog !== null && s.reblog !== undefined)) return null;
  const account = obj(s.account);
  if (account === null) return null;
  const acct = clean(account.acct, 200).replace(/^@/, "");
  // the account must be the one the URL names: the instance answers for any status it holds, a remote account's included (its `acct` has an `@`)
  if (acct.toLowerCase() !== ref.name) return null;
  // a local account's `acct` has no instance in it: the handle is the full form, as Mastodon prints it elsewhere
  const handle = acct === "" ? "" : acct.includes("@") ? acct : `${acct}@${ref.host}`;
  const content = typeof s.content === "string" ? htmlText(s.content).slice(0, POST_TEXT_MAX).trim() : "";
  const warning = clean(s.spoiler_text, 500);
  const text = [warning === "" ? "" : `Content warning: ${warning}`, content].filter((t) => t !== "").join("\n");
  if (handle === "" || text === "") return null;
  const media = Array.isArray(s.media_attachments) ? s.media_attachments : [];
  const alts = media.flatMap((m) => {
    const d = clean(obj(m)?.description, 1_000);
    return d === "" ? [] : [d];
  }).slice(0, POST_ALTS_MAX);
  return { via: "mastodon", name: clean(account.display_name, 200), handle, posted: isoOf(s.created_at), text, alts };
}

/**
 * A Bluesky `getPostThread` answer as a record: the thread's own post (`app.bsky.feed.defs#threadViewPost`, not a blocked or missing one) whose
 * `uri` is the record key asked for and whose author is the one asked for (`authority`, a handle or a DID: the author's current handle or DID
 * must equal it, so a handle that has changed hands gives no post), a text post (`app.bsky.feed.post`), with its images' `alt` text. Null
 * for anything else.
 */
export function parseBluesky(body: Buffer, authority: string, rkey: string): PostRecord | null {
  const thread = obj(parseJson(body)?.thread);
  if (thread === null || thread.$type !== "app.bsky.feed.defs#threadViewPost") return null;
  const post = obj(thread.post);
  if (post === null) return null;
  const record = obj(post.record);
  const author = obj(post.author);
  if (record === null || author === null) return null;
  const did = typeof author.did === "string" ? author.did : "";
  const handle = clean(author.handle, 253).replace(/^@/, "");
  if (!DID_SHAPE.test(did) || post.uri !== `at://${did}/app.bsky.feed.post/${rkey}`) return null;
  if (authority !== did && authority !== handle.toLowerCase()) return null;
  if (record.$type !== undefined && record.$type !== "app.bsky.feed.post") return null;
  const text = clean(record.text, POST_TEXT_MAX);
  if (text === "" || handle === "") return null;
  const embed = obj(post.embed);
  const images = Array.isArray(embed?.images) ? embed.images : [];
  const alts = images.flatMap((i) => {
    const d = clean(obj(i)?.alt, 1_000);
    return d === "" ? [] : [d];
  }).slice(0, POST_ALTS_MAX);
  return { via: "bluesky", name: clean(author.displayName, 200), handle, posted: isoOf(record.createdAt), text, alts };
}

/**
 * The text a snapshot keeps for a post: who wrote it, when (UTC), its words, and its image descriptions, one to a line. Quote checks read
 * this text, so a quotation of the post's words is found in it.
 */
export function postText(record: PostRecord): string {
  const who = record.name === "" ? `@${record.handle}` : `${record.name} (@${record.handle})`;
  const when = record.posted === "" ? "" : `Posted ${record.posted.slice(0, 16).replace("T", " ")} UTC`;
  return [who, when, record.text, ...record.alts.map((a) => `Image description: ${a}`)].filter((t) => t !== "").join("\n");
}

const sameHost = (expected: string) => (hop: string): string | null => {
  try {
    return new URL(hop).hostname.toLowerCase() === expected ? null : `a redirect off ${expected}`;
  } catch {
    return "a redirect to a bad address";
  }
};

const component = (v: string): string => encodeURIComponent(v);

/** The URL of a Mastodon status's data on its instance. */
export const mastodonStatusUrl = (ref: Extract<PostRef, { via: "mastodon" }>): string => `https://${ref.host}/api/v1/statuses/${component(ref.id)}`;
/** The URL of one Bluesky post's thread (depth 0, no parents) at the public AppView; the AppView takes a handle or a DID in the record's address. */
export const blueskyThreadUrl = (authority: string, rkey: string): string =>
  `${BLUESKY_ORIGIN}app.bsky.feed.getPostThread?uri=${component(`at://${authority}/app.bsky.feed.post/${rkey}`)}&depth=0&parentHeight=0`;

/**
 * The post a ref names, read from the platform's public data; null when it could not be read (a deleted or hidden post, which Bluesky answers
 * with HTTP 400 and error `NotFound`, an answer that is not that post, a network error). Never throws. One request for each post: Bluesky's
 * AppView takes the handle as it stands in the URL (K-R1: the answer for a handle and for its DID are byte-identical), and `parseBluesky()` checks that
 * the answer's author is that handle or DID.
 */
export async function postRecordOf(ref: PostRef, env: AbstractEnv): Promise<PostRecord | null> {
  try {
    if (ref.via === "mastodon") {
      const body = await fetchApiBody(env, mastodonStatusUrl(ref), { refuseRedirect: sameHost(ref.host), maxBytes: ABSTRACT_LIMITS.maxBytes });
      return body === null ? null : parseMastodon(body, ref);
    }
    const body = await fetchApiBody(env, blueskyThreadUrl(ref.authority, ref.rkey), { refuseRedirect: sameHost("public.api.bsky.app") });
    return body === null ? null : parseBluesky(body, ref.authority, ref.rkey);
  } catch {
    return null;
  }
}
