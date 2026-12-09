# Raw public post answers (Mastodon and Bluesky)

Fetched on Kobol on 2026-12-09 at 00:25 and 00:26 Taipei (16:25 and 16:26 UTC on 2026-12-08), read-only and with no
login. Each address had one request, no retry and a 15 s timeout. Every request sent run.json's `user_agent`,
`Accept: application/json` and `Accept-Language: en-US,en;q=0.9`. They are kept as samples of each platform's answer
shape for R1's post reader (follow-up to `../K-R1-checks.md`, step 6). The files are the bodies exactly as the servers
sent them.

How they were fetched:

- **The four 200 answers:** through `fetchFeed()` of `lib/feeds/http.ts`, the helper the snapshot step uses, with
  `retryDelayMs: 0` so that it makes one request only.
- **The two error answers:** that helper keeps no body when the status is not 2xx. So I fetched them with Node's plain
  `fetch`, with the same headers and timeout and redirects refused, to keep the body.

| File | Request | HTTP status | Content type | Bytes |
|---|---|---|---|---|
| `mastodon-tao.json` | `GET https://mathstodon.xyz/api/v1/statuses/117724632514727772` (Terence Tao, 2026-12-03) | 200 | `application/json; charset=utf-8` | 4,992 |
| `bsky-thread-handle.json` | `GET https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=at://teorth.bsky.social/app.bsky.feed.post/3mtfqgv7sp22m&depth=0&parentHeight=0` | 200 | `application/json; charset=utf-8` | 2,352 |
| `bsky-resolve.json` | `GET https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=teorth.bsky.social` | 200 | `application/json; charset=utf-8` | 42 |
| `bsky-thread-did.json` | the same `getPostThread` with `at://did:plc:ure4qdue3bs7xqaugjwmw3nr/...` in place of the handle | 200 | `application/json; charset=utf-8` | 2,352 |
| `mastodon-404.json` | `GET https://mathstodon.xyz/api/v1/statuses/117724632514727773` (the real id with its last digit changed) | 404 | `application/json; charset=utf-8` | 21 |
| `bsky-404.json` | `getPostThread` for `at://did:plc:ure4qdue3bs7xqaugjwmw3nr/app.bsky.feed.post/3mtfqgv7sp22z` (the real rkey with its last character changed) | 400 | `application/json; charset=utf-8` | 119 |

## What the answers show

- **Bluesky, the handle form:** it worked. `bsky-thread-handle.json` and `bsky-thread-did.json` are byte-identical,
  and the post's own `uri` in both carries the did. Resolving the handle first is not needed for a public post.
- **Bluesky, a missing post:** the answer is HTTP 400, not 404, with the body
  `{"error":"NotFound","message":"Post not found: at://..."}`. A reader should treat the `error` value `NotFound` as
  missing.
- **Mastodon, a missing status:** the answer is HTTP 404 with `{"error":"Not Found"}`.
- **Mastodon, the post itself:**
  - The text is HTML in `content`.
  - The author is in `account` (`acct` "tao", `display_name` "Terence Tao", `url`).
  - The post's own address is `url` (`https://mathstodon.xyz/@tao/117724632514727772`) and its time is `created_at`.
  - It has two images, each with alt text in `media_attachments[].description`.
  - `card` is null.
- **Bluesky, the post itself:**
  - The text is `thread.post.record.text`.
  - The author is `thread.post.author`, which holds `handle`, `displayName`, `did` and a Bluesky verification record.
  - The time is `record.createdAt`.
  - The post carries a link card: `record.embed` is `app.bsky.embed.external`, with `uri`, `title` and `description`.
    Its rendered copy is in `thread.post.embed`. Link facets are in `record.facets`.

Tao's two posts already cover item 4: the Mathstodon post has two images with alt text, and the Bluesky post has a link
card. So no other post was fetched, and there is no `mastodon-media.json` or `bsky-media.json`.

## Contents check

Every file holds only what the two platforms serve publicly, without a login, for these posts and the author's public
profile:

- the post text, media descriptions and link card;
- the public profile fields, such as the home page, blog and bio;
- public counts and the avatar and header image addresses.

They hold no e-mail address, token, cookie or other private data. The text in them is data, not instructions.
