// A researcher's own post on Bluesky or Mathstodon, read from the platform's public data (SPEC §4.11 "Read and snapshotted, or it does not count"):
// scripts/lib/posts.ts, and its use by the snapshot step. Every request goes to a fake fetch; no test touches the network. The answers are the
// platforms' real shapes (K-R1, 2026-12-09) with invented people and prose.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { FetchOptions, FetchResult, fetchFeed } from "@/lib/feeds/http";
import { loadConfig } from "@/lib/config";
import { isPrimary } from "@/lib/primary";
import { snapshotFile, snapshotUrls, readSnapshot } from "@/scripts/lib/snapshot";
import {
  POST_ALTS_MAX, POST_TEXT_MAX, blueskyThreadUrl, mastodonStatusUrl, parseBluesky, parseMastodon, postRecordOf, postRefOf, postText,
  type PostRef,
} from "@/scripts/lib/posts";

const MASTODON_URL = "https://mathstodon.xyz/@sample/100000000000000001";
const BSKY_URL = "https://bsky.app/profile/sample.example.com/post/3sampleaaaaaa";
const HANDLE = "sample.example.com";
const DID = "did:plc:abcdefghijklmnopqrstuvwx";
const RKEY = "3sampleaaaaaa";

const status = (over: Record<string, unknown> = {}): string => JSON.stringify({
  id: "100000000000000001", created_at: "2026-12-03T08:15:42.000Z", edited_at: null, url: MASTODON_URL, spoiler_text: "", reblog: null,
  content: "<p>A SAMPLE result: the invented team <em>checked</em> the proof with a formal tool.<br>Details follow in the paper.</p>",
  account: { id: "1", acct: "sample", display_name: "Sample Researcher", url: "https://mathstodon.xyz/@sample" },
  media_attachments: [{ id: "9", type: "image", description: "A chart of invented counts." }], ...over,
});

const thread = (over: { post?: Record<string, unknown>; thread?: Record<string, unknown> } = {}): string => JSON.stringify({
  thread: {
    $type: "app.bsky.feed.defs#threadViewPost",
    post: {
      uri: `at://${DID}/app.bsky.feed.post/${RKEY}`, cid: "bafy",
      author: { did: DID, handle: "sample.example.com", displayName: "Sample Researcher" },
      record: { $type: "app.bsky.feed.post", text: "A SAMPLE note: the invented registry now lists 12 formal proofs.", createdAt: "2026-08-19T03:00:00.000Z", langs: ["en"] },
      embed: { $type: "app.bsky.embed.images#view", images: [{ alt: "A table of invented proofs.", thumb: "https://cdn.example/x.jpg" }] },
      ...(over.post ?? {}),
    },
    ...(over.thread ?? {}),
  },
});

const answer = (url: string, body: string | null, extra: Partial<FetchResult> = {}): FetchResult => ({
  ok: body !== null, status: body === null ? 404 : 200, finalUrl: url, body: body === null ? null : Buffer.from(body), contentType: "application/json",
  error: body === null ? "http_404" : null, detail: null, durationMs: 1, attempts: 1, ...extra,
});

function fakeFetch(replies: Record<string, string | null | "throw">, errors: Record<string, number> = {}) {
  const calls: { url: string; options: FetchOptions }[] = [];
  const fn = (async (url: string, options: FetchOptions = {}) => {
    calls.push({ url, options });
    const r = replies[url];
    if (r === "throw") throw new Error("boom");
    // an error answer: the shared fetch keeps no body for a status that is not 2xx (Bluesky answers a missing post 400 with error NotFound)
    if (errors[url] !== undefined) return answer(url, null, { status: errors[url]!, error: `http_${errors[url]}` as never });
    return answer(url, r ?? null);
  }) as typeof fetchFeed;
  return { calls, fn };
}
const env = (fn: typeof fetchFeed, log: string[] = []) => ({ fetch: fn, userAgent: "UnveilingTracker/1.0 (+https://github.com/8gara8/UnveilingTracker)", deadline: Date.now() + 60_000, log: (l: string) => log.push(l) });

const MREF = postRefOf(MASTODON_URL) as Extract<PostRef, { via: "mastodon" }>;
const BREF = postRefOf(BSKY_URL) as Extract<PostRef, { via: "bluesky" }>;

describe("postRefOf", () => {
  it("P1 a Mathstodon status URL gives its id, and a Bluesky post URL its authority and record key", () => {
    expect(MREF).toEqual({ via: "mastodon", host: "mathstodon.xyz", name: "sample", id: "100000000000000001" });
    expect(BREF).toEqual({ via: "bluesky", authority: "sample.example.com", rkey: RKEY });
    expect(postRefOf(`https://bsky.app/profile/${DID}/post/${RKEY}/`)).toEqual({ via: "bluesky", authority: DID, rkey: RKEY });
    expect(postRefOf(`${MASTODON_URL}/?x=1#y`)).toEqual(MREF);
    expect(postRefOf("https://BSKY.app/profile/Sample.Example.com/post/3sampleaaaaaa")).toEqual(BREF);
  });

  it("P2 anything else is no post: other hosts (X is read as a page), profiles, other paths, other schemes, ports, user info and bad authorities", () => {
    for (const url of [
      "https://x.com/someone/status/1", "https://twitter.com/someone/status/1", "https://mathstodon.xyz/@sample", "https://mathstodon.xyz/explore",
      "https://mathstodon.xyz/@sample/12abc", "https://bsky.app/profile/sample.example.com", "https://bsky.app/search?q=x", "https://bsky.app/profile/sample.example.com/post/",
      "http://mathstodon.xyz/@sample/1", "https://mathstodon.xyz:8443/@sample/1", "https://u:p@mathstodon.xyz/@sample/1", "https://other.social/@sample/1",
      "https://bsky.app/profile/localhost/post/3sampleaaaaaa", "https://bsky.app/profile/a_b.example.com/post/3sampleaaaaaa", "https://bsky.app/profile/did:key:z6Mk/post/3sampleaaaaaa",
      "https://bsky.app/profile/%zz/post/3sampleaaaaaa", "not a url",
    ]) expect(postRefOf(url), url).toBeNull();
  });
});

describe("parseMastodon", () => {
  it("M1 reads the author, time, words (HTML to text), and image descriptions of the status asked for", () => {
    const r = parseMastodon(Buffer.from(status()), MREF)!;
    expect(r).toMatchObject({ via: "mastodon", name: "Sample Researcher", handle: "sample@mathstodon.xyz", posted: "2026-12-03T08:15:42.000Z", alts: ["A chart of invented counts."] });
    expect(r.text).toBe("A SAMPLE result: the invented team checked the proof with a formal tool. Details follow in the paper.");
  });

  it("M2 keeps a content warning in front of the words, and an author with no display name", () => {
    const r = parseMastodon(Buffer.from(status({ spoiler_text: "Math talk", account: { acct: "sample", display_name: "" } })), MREF)!;
    expect(r.text.startsWith("Content warning: Math talk\n")).toBe(true);
    expect([r.name, r.handle]).toEqual(["", "sample@mathstodon.xyz"]);
  });

  it("M2b the account must be the one the URL names: another local account, or a remote account whose status the instance holds, gives no post", () => {
    expect(parseMastodon(Buffer.from(status({ account: { acct: "bob", display_name: "Bob" } })), MREF)).toBeNull();
    expect(parseMastodon(Buffer.from(status({ account: { acct: "sample@other.social", display_name: "Sample" } })), MREF)).toBeNull();
    expect(parseMastodon(Buffer.from(status({ account: { acct: "SAMPLE", display_name: "Sample" } })), MREF)).not.toBeNull();
    expect(parseMastodon(Buffer.from(status()), postRefOf("https://mathstodon.xyz/@Sample/100000000000000001") as Extract<PostRef, { via: "mastodon" }>)).not.toBeNull();
  });

  it("M3 is no post for another id, a boost, an error body, no text, no account, or something that is not JSON", () => {
    for (const body of [status({ id: "100000000000000002" }), status({ reblog: { id: "5" } }), JSON.stringify({ error: "Record not found" }), status({ content: "<p> </p>" }), status({ account: null }), "<html>", "[]", "null"]) {
      expect(parseMastodon(Buffer.from(body), MREF), body.slice(0, 40)).toBeNull();
    }
  });

  it("M4 cuts a long post and a long list of images, and removes invisible characters, so a record stays bounded and clean", () => {
    const long = `<p>${"word ".repeat(2_000)}</p>`;
    const media = Array.from({ length: 9 }, (_, i) => ({ description: `Image ${i}` }));
    const r = parseMastodon(Buffer.from(status({ content: long, media_attachments: media })), MREF)!;
    expect(r.text.length).toBeLessThanOrEqual(POST_TEXT_MAX);
    expect(r.alts).toHaveLength(POST_ALTS_MAX);
    const hidden = parseMastodon(Buffer.from(status({ content: "<p>Visible‮ words​ here</p>" })), MREF)!;
    expect(hidden.text).toBe("Visible words here");
  });
});

describe("parseBluesky", () => {
  it("B1 reads the author, time, words and image descriptions of the post asked for", () => {
    const r = parseBluesky(Buffer.from(thread()), HANDLE, RKEY)!;
    expect(r).toMatchObject({ via: "bluesky", name: "Sample Researcher", handle: "sample.example.com", posted: "2026-08-19T03:00:00.000Z", alts: ["A table of invented proofs."] });
    expect(r.text).toBe("A SAMPLE note: the invented registry now lists 12 formal proofs.");
  });

  it("B2 is no post for a blocked or missing thread, another record or another author, a record that is not a post, no text, or bad JSON", () => {
    const cases = [
      thread({ thread: { $type: "app.bsky.feed.defs#notFoundPost" } }),
      thread({ thread: { $type: "app.bsky.feed.defs#blockedPost" } }),
      thread({ post: { uri: `at://${DID}/app.bsky.feed.post/3otherrrrrrrr` } }),
      thread({ post: { uri: `at://did:plc:zzzzzzzzzzzzzzzzzzzzzzzz/app.bsky.feed.post/${RKEY}` } }),
      thread({ post: { author: { did: "did:plc:zzzzzzzzzzzzzzzzzzzzzzzz", handle: "x.example.com" }, uri: `at://did:plc:zzzzzzzzzzzzzzzzzzzzzzzz/app.bsky.feed.post/${RKEY}` } }),
      thread({ post: { author: { did: "not a did", handle: HANDLE }, uri: `at://not a did/app.bsky.feed.post/${RKEY}` } }),
      thread({ post: { record: { $type: "app.bsky.actor.profile", text: "x" } } }),
      thread({ post: { record: { $type: "app.bsky.feed.post", text: "  " } } }),
      JSON.stringify({ error: "NotFound", message: "Post not found" }), "{", "[]",
    ];
    for (const body of cases) expect(parseBluesky(Buffer.from(body), HANDLE, RKEY), body.slice(0, 60)).toBeNull();
  });

  it("B2b the author must be the handle or the DID the URL names: a handle that has changed hands, or another handle, gives no post", () => {
    expect(parseBluesky(Buffer.from(thread()), DID, RKEY)).not.toBeNull();
    expect(parseBluesky(Buffer.from(thread()), "other.example.com", RKEY)).toBeNull();
    expect(parseBluesky(Buffer.from(thread()), "did:plc:zzzzzzzzzzzzzzzzzzzzzzzz", RKEY)).toBeNull();
    expect(parseBluesky(Buffer.from(thread()), HANDLE, "3otherrrrrrrr")).toBeNull();
  });

  it("B3 keeps at most POST_ALTS_MAX image descriptions and reads a post with no images", () => {
    const images = Array.from({ length: 6 }, (_, i) => ({ alt: `Alt ${i}` }));
    expect(parseBluesky(Buffer.from(thread({ post: { embed: { images } } })), HANDLE, RKEY)!.alts).toHaveLength(POST_ALTS_MAX);
    expect(parseBluesky(Buffer.from(thread({ post: { embed: undefined } })), HANDLE, RKEY)!.alts).toEqual([]);
  });
});

describe("postText", () => {
  it("T1 puts who, when (UTC), the words and each image description on lines of their own", () => {
    expect(postText(parseBluesky(Buffer.from(thread()), HANDLE, RKEY)!)).toBe(
      "Sample Researcher (@sample.example.com)\nPosted 2026-08-19 03:00 UTC\nA SAMPLE note: the invented registry now lists 12 formal proofs.\nImage description: A table of invented proofs.",
    );
    expect(postText({ via: "mastodon", name: "", handle: "a@b.c", posted: "", text: "Hi", alts: [] })).toBe("@a@b.c\nHi");
  });
});

describe("postRecordOf", () => {
  it("R1 a Mastodon status is read from its own instance's API, once, and asked for JSON", async () => {
    const f = fakeFetch({ [mastodonStatusUrl(MREF)]: status() });
    const r = await postRecordOf(MREF, env(f.fn));
    expect(r?.handle).toBe("sample@mathstodon.xyz");
    expect(f.calls.map((c) => c.url)).toEqual(["https://mathstodon.xyz/api/v1/statuses/100000000000000001"]);
    expect(f.calls[0]!.options.accept).toBe("application/json");
    expect(f.calls[0]!.options.refuseRedirect?.("https://mathstodon.xyz/elsewhere")).toBeNull();
    expect(f.calls[0]!.options.refuseRedirect?.("https://evil.example/x")).toMatch(/redirect off mathstodon\.xyz/);
  });

  it("R2 a Bluesky post is read with one request at the public AppView, by the handle as the URL has it, and by DID when the URL has one", async () => {
    const f = fakeFetch({ [blueskyThreadUrl(HANDLE, RKEY)]: thread() });
    const r = await postRecordOf(BREF, env(f.fn));
    expect(r?.text).toContain("12 formal proofs");
    expect(f.calls.map((c) => c.url)).toEqual([
      `https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(`at://${HANDLE}/app.bsky.feed.post/${RKEY}`)}&depth=0&parentHeight=0`,
    ]);
    expect(f.calls[0]!.options.refuseRedirect?.("https://elsewhere.example/")).toMatch(/redirect off public\.api\.bsky\.app/);
    const g = fakeFetch({ [blueskyThreadUrl(DID, RKEY)]: thread() });
    expect(await postRecordOf({ via: "bluesky", authority: DID, rkey: RKEY }, env(g.fn))).not.toBeNull();
    expect(g.calls).toHaveLength(1);
  });

  it("R3 no post for a missing post (Bluesky answers it with HTTP 400), a failed fetch, a fetch that throws, or an answer that is another author's, and it never throws", async () => {
    expect(await postRecordOf(MREF, env(fakeFetch({}).fn))).toBeNull();
    expect(await postRecordOf(BREF, env(fakeFetch({}).fn))).toBeNull();
    expect(await postRecordOf(BREF, env(fakeFetch({}, { [blueskyThreadUrl(HANDLE, RKEY)]: 400 }).fn))).toBeNull();
    expect(await postRecordOf(MREF, env(fakeFetch({ [mastodonStatusUrl(MREF)]: "throw" }).fn))).toBeNull();
    expect(await postRecordOf(BREF, env(fakeFetch({ [blueskyThreadUrl(HANDLE, RKEY)]: "throw" }).fn))).toBeNull();
    const other = thread({ post: { author: { did: DID, handle: "someone.else.example" } } });
    expect(await postRecordOf(BREF, env(fakeFetch({ [blueskyThreadUrl(HANDLE, RKEY)]: other }).fn))).toBeNull();
  });
});

describe("the real answers Kobol saved (K-R1, 2026-12-09, docs/reports/r1-kobol/post-json/)", () => {
  // Not a fixtures/ folder: these are a record of what the platforms answered, with the links and addresses of real profiles that the fixture scan keeps out.
  const read = (name: string): Buffer => fs.readFileSync(path.join(__dirname, "..", "docs", "reports", "r1-kobol", "post-json", name));
  const TAO_M = postRefOf("https://mathstodon.xyz/@tao/117724632514727772") as Extract<PostRef, { via: "mastodon" }>;
  const TAO_B = "https://bsky.app/profile/teorth.bsky.social/post/3mtfqgv7sp22m";

  it("F1 a real Mastodon status gives its author, time, words and both image descriptions", () => {
    const r = parseMastodon(read("mastodon-tao.json"), TAO_M)!;
    expect(r).toMatchObject({ via: "mastodon", name: "Terence Tao", handle: "tao@mathstodon.xyz", posted: "2026-12-03T22:02:15.001Z" });
    expect(r.text).toContain("Linda Hall library");
    expect(r.text).not.toMatch(/<\/?p>/);
    expect(r.alts).toHaveLength(2);
    expect(postText(r).split("\n").slice(0, 2)).toEqual(["Terence Tao (@tao@mathstodon.xyz)", "Posted 2026-12-03 22:02 UTC"]);
  });

  it("F2 a real Bluesky thread gives the author, time and words, whether the URL names the handle or the DID", () => {
    const ref = postRefOf(TAO_B) as Extract<PostRef, { via: "bluesky" }>;
    const byHandle = parseBluesky(read("bsky-thread-handle.json"), ref.authority, ref.rkey)!;
    expect(byHandle).toMatchObject({ via: "bluesky", name: "Terence Tao", handle: "teorth.bsky.social", posted: "2026-08-19T03:00:05.732Z" });
    expect(byHandle.text.startsWith("Announcing the Palomar registry of Lean formalized mathematics")).toBe(true);
    expect(parseBluesky(read("bsky-thread-handle.json"), "did:plc:ure4qdue3bs7xqaugjwmw3nr", ref.rkey)).toEqual(byHandle);
  });

  it("F3 the two real error answers (Mastodon 404, Bluesky 400 NotFound) are no post", () => {
    expect(parseMastodon(read("mastodon-404.json"), TAO_M)).toBeNull();
    expect(parseBluesky(read("bsky-404.json"), "teorth.bsky.social", "3mtfqgv7sp22z")).toBeNull();
  });
});

describe("the snapshot step reads posts from the platforms' data", () => {
  const config = loadConfig();
  const soon = (): number => Date.now() + 60_000;
  const tmpRoot = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "ut-posts-"));

  it("S1 both post hosts are primary for `post`, so the step reads them", () => {
    expect(isPrimary(MASTODON_URL, "post", config)).toBe(true);
    expect(isPrimary(BSKY_URL, "post", config)).toBe(true);
  });

  it("S2 a Mathstodon post and a Bluesky post each give a snapshot whose text is the post and whose `via` names the platform; the page is never requested", async () => {
    const f = fakeFetch({
      [mastodonStatusUrl(MREF)]: status(), [blueskyThreadUrl(HANDLE, RKEY)]: thread(),
    });
    const root = tmpRoot();
    const r = await snapshotUrls({ root, urls: [MASTODON_URL, BSKY_URL], deadline: soon(), config, fetch: f.fn });
    expect(r.failed).toEqual([]);
    expect(r.taken.map((s) => [s.url, s.final_url, s.via, s.status, s.content_type, s.article_types])).toEqual([
      [MASTODON_URL, MASTODON_URL, "mastodon", 200, "text/plain; charset=utf-8", []],
      [BSKY_URL, BSKY_URL, "bluesky", 200, "text/plain; charset=utf-8", []],
    ]);
    expect(r.taken[0]!.text).toContain("checked the proof with a formal tool");
    expect(r.taken[1]!.text).toContain("12 formal proofs");
    expect(f.calls.map((c) => c.url)).not.toContain(MASTODON_URL);
    expect(f.calls.map((c) => c.url)).not.toContain(BSKY_URL);
    expect(readSnapshot(root, BSKY_URL)?.via).toBe("bluesky");
    expect(fs.existsSync(snapshotFile(root, MASTODON_URL))).toBe(true);
  });

  it("S3 a post the data does not give is a failure with no snapshot, and the page is not asked for as a fallback", async () => {
    const f = fakeFetch({});
    const root = tmpRoot();
    const r = await snapshotUrls({ root, urls: [MASTODON_URL], deadline: soon(), config, fetch: f.fn });
    expect(r).toMatchObject({ taken: [], failed: [MASTODON_URL] });
    expect(f.calls.map((c) => c.url)).toEqual([mastodonStatusUrl(MREF)]);
    expect(fs.existsSync(snapshotFile(root, MASTODON_URL))).toBe(false);
  });

  it("S3b a Bluesky post the data does not give (HTTP 400, NotFound) is a failure too, and only the AppView is asked", async () => {
    const f = fakeFetch({}, { [blueskyThreadUrl(HANDLE, RKEY)]: 400 });
    const r = await snapshotUrls({ root: tmpRoot(), urls: [BSKY_URL], deadline: soon(), config, fetch: f.fn });
    expect(r).toMatchObject({ taken: [], failed: [BSKY_URL] });
    expect(f.calls.map((c) => c.url)).toEqual([blueskyThreadUrl(HANDLE, RKEY)]);
  });

  it("S4 `abstracts: false` asks for the page alone, so a post is requested as a page", async () => {
    const f = fakeFetch({});
    await snapshotUrls({ root: tmpRoot(), urls: [MASTODON_URL], deadline: soon(), config, fetch: f.fn, abstracts: false, challengeRetryMs: 0 });
    expect(f.calls[0]!.url).toBe(MASTODON_URL);
  });

  it("S5 an X post is still read as a page (it is readable without a login), with no `via`", async () => {
    const x = "https://x.com/someone/status/123456789";
    const page = `<html><body><article>${"Someone posted a SAMPLE result with words enough to be a post. ".repeat(30)}</article></body></html>`;
    const f = {
      calls: [] as string[],
      fn: (async (url: string) => {
        f.calls.push(url);
        return answer(url, page, { contentType: "text/html; charset=utf-8" });
      }) as typeof fetchFeed,
    };
    const r = await snapshotUrls({ root: tmpRoot(), urls: [x], deadline: soon(), config, fetch: f.fn });
    expect(r.taken.map((s) => s.via)).toEqual([undefined]);
    expect(f.calls).toEqual([x]);
  });
});
