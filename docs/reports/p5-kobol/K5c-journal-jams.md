# K5c on Kobol: why journal-jams fails, and what could replace it

Read on Kobol on Monday 7 December 2026, 10:47 Taipei, from the worktree
`/Users/kobol/Projects/UnveilingTracker-worktrees/p5-golive`. These were read-only checks: I saved no response body in the
repo and edited no code or config.

## The source check

`npm run sources:check -- --id journal-jams` (10:47:00):

| id | state | status | bytes | items | newest | fresh | time | problem |
|---|---|---|---|---|---|---|---|---|
| journal-jams | FAIL | http_403 | 0 | 0 | - | - | 0.2 s | Failed: http_403. |

`0 of 1 entries ok; 0 priority-1 problems.` Exit 0, because the feed is priority 2.

## The curl reads (10:47:09 to 10:47:10)

Every read sent the project's user agent from `config/run.json` (`UnveilingTracker/1.0 (+https://github.com/8gara8/UnveilingTracker)`),
with `Accept: */*`, as `lib/feeds/http.ts` sends it. The Crossref reads add no e-mail, and neither does the code.

| Read | Status | Content type | Server | Newest item | First title |
|---|---|---|---|---|---|
| (a) `https://www.ams.org/rss/jams.rss` | 403 | `text/html; charset=UTF-8` (28,663 bytes) | cloudflare | none | page title "Verifying your connection :: American Mathematical Society" |
| (b) `https://www.ams.org/journals/jams/` | 403 | `text/html; charset=UTF-8` (28,669 bytes) | cloudflare | none | the same challenge page |
| (c) Crossref, ISSN 1088-6834 (`/journals/1088-6834/works?rows=5&sort=published&order=desc&select=DOI,title,published,type`) | 200 | `application/json` | Jetty | 2026-12-04, `10.1090/jams/1089` (an issue record dated 2027-01 sorts first) | "On the exponential type conjecture" |
| (c) Crossref, ISSN 0894-0347 (same query) | 200 | `application/json` | Jetty | 2026-12-04, `10.1090/jams/1089` | "On the exponential type conjecture" |

- **Crossref totals:** 1,284 works under 1088-6834 and 1,384 under 0894-0347.
- **Crossref items:** the five newest are the same under both ISSNs. Besides the issue record, they are the articles of
  2026-12-04, 11-28 ("Strong convergence of uniformly random permutation representations of surface groups"), 11-26
  ("Breaking the cubic barrier in the Solovay-Kitaev algorithm") and 11-18 ("Unramified Gromov–Witten and Gopakumar–Vafa
  invariants").
- **Crossref rate limit:** the headers say 5 requests per 1 s.

**Not run:** the second read of (a), with a desktop-browser user agent. The safety check on Kobol refused that command. A
browser agent would be trying to get past a Cloudflare challenge that already answered the project's honest agent with
403, so I left it out and tried no other way around it.

## Reading

- **Why it fails:** the AMS site (both the RSS and the journal page) sits behind a Cloudflare "Verifying your connection"
  challenge. It answers an automated client with a 403 HTML page whatever the path. That is not a broken URL, and nothing
  in our request would fix it honestly.
- **What could replace it:** JAMS is already covered.
  - `config/journals.json` lists `jams` with ISSN `0894-0347`, so the daily `crossref-journals` feed already asks Crossref
    for JAMS articles published since the window's first day.
  - Crossref answers for JAMS with current items: the newest article is dated 2026-12-04, three days ago.
  - The RSS feed therefore adds nothing that Crossref does not give, and its failure makes every edition partial.
- **Suggested fix** (the cloud's call, in a PR):
  - drop `journal-jams` from `config/sources.yaml`, or give it the Crossref answer as its source, and let Crossref carry the
    journal;
  - if the cloud wants a belt-and-braces check, `crossref-journals` could list its per-journal answers so a quiet JAMS week is
    visible.
- **A small note:** the issue record (`journal-issue`, dated 2027-01) sorts first under `sort=published`. The feed's own
  query filters by `from-pub-date` and keeps records with a title, so an untitled issue record should not reach the
  pack.
