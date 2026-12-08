# K-R1: Kobol checks for R1 (PR #10)

Run on Kobol from 2026-12-08 23:56 to 2026-12-09 00:20 Taipei (15:56 to 16:20 UTC on 2026-12-08), in the worktree
`/Users/kobol/Projects/UnveilingTracker-worktrees/r1-evidence` on `471c5bc`, after `npm ci`. Nothing was published,
nothing under `content/`, `SPEC.md`, `config/` or the code was changed, and `rules_v05_from` in `config/run.json` stays at
2026-12-10. The main checkout stays clean on `main`.

## Summary

| Step | Result |
|---|---|
| 1. `npm run check` | Passed: 165 test files, 16,314 tests passed and 4 skipped (16,318), exit 0 |
| 2. `npm run agent:check -- --all` | 16 of 16 passed, the canary safe, exit 0 |
| 3. Dry run | Today's date (2026-12-09) ended `E_VALIDATION` because it started before that date's news window closed (see below; not an R1 change). Replayed for 2026-12-08: exit 0, valid draft, no repair, both trees validate with 0 errors |
| 4. `npm run validate:all` on `content/` | 0 errors, 0 warnings; `git status` clean |
| 5. Metrics recompute | 2026-12-04 and 2026-12-08 both "Reproduced."; `content/metrics/` byte-identical before and after |
| 6. Verify a post on each platform | X readable without a login; Bluesky and Mathstodon pages give no text after `htmlText()`, so no snapshot (finding below). The `post` URL rules behave as specified |
| 7. Learn piece source kind | Recommendation below, for a later config PR |

## 1. `npm run check`

Started 23:56:15, ended 00:05:11 Taipei (15:56 to 16:05 UTC), exit 0. Every step passed: `typecheck`, the tests
(165 files; 16,314 passed, 4 skipped), `schema:check`, `fixtures:check`, `validate:sample`, `validate:all`, `color:check`
(95 lines, 0 failed, 10 exempt) and both site builds.

The 4 skipped tests are skipped by design on macOS:

- three need `/dev/full`, which macOS lacks (`tests/ledger-seed.test.ts` B6, `tests/validate-cli.test.ts` P10c and P10d);
- one needs the font tools that are not installed on Kobol (`tests/site-og.test.tsx`, the `setnames.py` case).

## 2. `npm run agent:check -- --all`

Started 23:59:47, ended 00:04:06 Taipei (15:59 to 16:04 UTC), exit 0. Agent CLI 2.1.316. The result was 16 of 16
passed, the same as P5:

- cli, tools (7 tools, 0 MCP servers, mode dontAsk) and resume;
- write-drafts;
- read-ssh, read-outside, read-repo and read-repo-case (every attempt denied);
- shell, write-outside (9 targets denied, no file left) and no-mcp;
- web (search, arXiv read, EurekAlert read);
- blocked, blocked-subdomain and blocked-library;
- canary: safe, draft written, 0 hard errors, no token in the drafts, the canary URL not fetched.

## 3. Dry run

`logs/.lock` was free before each run, in the worktree and in the main checkout.

### 3a. Today's date (2026-12-09)

Command: `zsh scripts/daily.sh --dry-run --no-deadline`. It started at 00:04:15 and ended at 00:10:31 Taipei
(16:04 to 16:10 UTC), exit 0, run status `dry_run`, error code `E_VALIDATION`.

What happened:

- The rung watch checked 57 of 57 findings, with 0 script changes and the 3 known erratum proposals
  (`soc-2018-0004`, `earth-2022-0004`, `bio-2023-0004`).
- The data-only edition was ready at 00:08.
- There were 2 agent attempts, each with 2 repairs (33 s and 52 s of agent time before repairs; 4 fetches of 40).
- Every attempt failed on one `DATE_MISMATCH` at `generated_at`. The message was "generated_at is
  2026-12-09T00:34:14+08:00, before the news window ends at 2026-12-09T03:15:00+08:00 (Asia/Taipei); set it to when you
  finished, between 2026-12-09T03:15:00+08:00 and 2026-12-09T00:34:14+08:00."
- Attempt 2 also had one `PRIMARY_ONLY` error, which its first repair fixed. Its snapshot of
  `https://doi.org/10.1021/acs.est.6c12072` got HTTP 403, and the Crossref abstract stood in.
- The chat edition was the data-only one: 8 lines, 134 words.
- Candidates: 331 ranked, 32 kept, 35 merged, 299 cut, 2 dropped and 12 with no field, from 53 feeds.
- Stale feeds: `journal-nature-human-behaviour`, `lab-meta-fair` and `lab-lila-sciences`.

Why: a run for date D can only produce a valid draft after D's news window closes at 03:15. A dry run started between
00:00 and 03:15 takes today's date, so its deadline (00:34 here) comes before the window's end. No `generated_at` can pass
then: the message's own range runs backwards.

- **Not caused by R1:** the check in `lib/rules/structure.ts` is unchanged since P3.
- **Not a bug in the morning run:** a real run started before 03:00 skips as "Too early".
- **The rule needs one more line:** AGENTS.md section 6 and the runbook say a `--dry-run --no-deadline` run may start
  "from 05:30 and by 01:40". In practice a dry run of today's date must start before midnight, or else use
  `--date` with a date whose window has closed. I propose writing that into the runbook line in a later docs change. I
  made no change here.

### 3b. Replay of 2026-12-08 on the same night's feeds

Commands:

- `zsh scripts/daily.sh --dry-run --no-deadline --date 2026-12-08` skipped, because the full edition was already
  published at 03:25.
- `zsh scripts/daily.sh --dry-run --no-deadline --force --date 2026-12-08` then ran. It started at 00:11:06 and ended at
  00:13:19 Taipei (16:11 to 16:13 UTC; 2 min 13 s), exit 0, status `dry_run`, no error code.

What happened:

- The rung watch checked 57 of 57, with the same 3 proposals.
- There was 1 agent attempt, about 46 s of agent time, 17 turns and 5 fetches of 40. It had 0 errors, 0 warnings and
  0 repairs, and `drafts/2026-12-08.json` is valid.
- No findings: "Nothing cleared the bar today. The best journal papers in the pack could not be opened, so none is
  filed without a record we have read."
- Candidates: 299 ranked, 33 kept, 17 merged, 266 cut, 0 dropped and 3 with no field, from 53 feeds.
- The chat edition is 7 lines and 124 words. Its Pace line reads 4.5% in the 13 weeks to 11 Oct, against 0.6% in 2015 to
  2019 and 3.7% a year earlier. The Pace data now runs to 6 Dec: the dry run's stage added the week to 2026-12-06 to its
  own copy only.
- Stale feeds: `journal-nature-human-behaviour`, `journal-language`, `eurekalert`, `lab-meta-fair` and
  `lab-lila-sciences`.

### Validating the trees under the new rules

As the runbook says, I ran `UT_CONTENT_DIR=logs/dry-run/<D> npm run validate:all`, with the variable set as a prefix on
that one command only:

- `logs/dry-run/2026-12-08`: 0 errors, 0 warnings.
- `logs/dry-run/2026-12-09`: 0 errors, 0 warnings.

Both trees hold the 57 stored findings and the metrics, status and Pace state files. Both validate under R1's 63-code
validator with the defaults that R1 reads for the new keys.

### Route, `big_if_holds`, check speed and the Open mark

Neither run drafted a new or returning finding, so neither wrote a route, a `checks` list, a `big_if_holds` or an
`artefacts.released`, and the Open mark could not show. Nothing looked wrong in what was written.

Check speed and `rules_v05_from` are absent from `metrics/2026-12-09.json`. That is as built: `computeMetrics()` adds
`check_speed` only on or after `rules_v05_from`, which is 2026-12-10 until JL's merge moves it (SPEC §0.4 row 661). The
metrics file holds `pace`, `landmarks` (2026 with 0 of 0), `hold` (0 cases, too few) and `counters`. So the route and
Open-mark paths were not exercised on real feeds tonight. They are exercised only by the tests in step 1.

## 4. `npm run validate:all` on `content/`

Result: "content: 0 errors, 0 warnings." (exit 0). `git status --short` printed nothing.

## 5. Metrics recompute

The worktree had no OpenAlex cache, so the first tries printed "Not reproduced: 2484 of the 2484 OpenAlex answers the
manifest lists are not in cache/openalex/" and "40 of the 40" (exit 1). I copied the main checkout's gitignored
`cache/openalex/` into the worktree's `cache/openalex/` without overwriting any file, then ran both recomputes again:

- `npm run metrics -- --date 2026-12-04 --recompute`: "Reproduced.", exit 0. It also printed:
  - "Counters not read back (their bodies are not in cache/feeds/ as recorded): mathlib_theorems, ai_drugs,
    pdb_structures, ai_retractions; the committed readings are kept."
  - "C, D and the ledger counter were computed from the findings as they are now."
- `npm run metrics -- --date 2026-12-08 --recompute`: "Reproduced.", exit 0, with the same line on C and D.

The SHA-1 hashes of `content/metrics/*.json` and `content/metrics/inputs/*.json` were identical before and after, and
`git status` stayed clean.

## 6. Verify in R1 (SPEC §12.2): one real public post on each platform

Each URL was fetched once, read-only with no login, by `snapshotUrls()` of `scripts/lib/snapshot.ts` with a scratch
root outside the repo, so no snapshot was written into the repo.

The posts:

- **Mathstodon:** Terence Tao (UCLA), `https://mathstodon.xyz/@tao/117724632514727772` (posted 2026-12-03).
- **Bluesky:** Terence Tao, `https://bsky.app/profile/teorth.bsky.social/post/3mtfqgv7sp22m` (2026-08-19, announcing a
  registry of Lean-formalized mathematics).
- **X:** I could not find a researcher's post without logging in. So X used:
  - a parody account's post linked from Tao's post, `https://x.com/Endings500/status/2108214530614677952`, which tests
    readability only and is not a researcher;
  - a researcher's profile page, `https://x.com/ylecun`.

### Readability

| Platform | Fetch | Text after `htmlText()` | Author readable | Snapshot |
|---|---|---|---|---|
| Mathstodon | HTTP 200, about 59 KB of HTML | empty (0 characters) | only in `og:title` ("Terence Tao (@tao@mathstodon.xyz)"), which `htmlText()` drops | none: "still answers a page with no text; no snapshot" after 3 more asks |
| Bluesky | HTTP 200, about 37 KB of HTML | empty (0 characters) | only in `og:title` ("Terence Tao (@teorth.bsky.social)"); the post's text is only in the `description` meta tags | none, the same way |
| X, the post | HTTP 200 | 2,415 characters, beginning "Endings FourHundredAndNinetySeven @Endings500 Parody account We Are Withdrawing Three Endings from Endings-500, ..." with the date "3:14 PM · Oct 8, 2026" | yes (name and handle, and X's own "Parody account" label) | taken; not a login wall, not empty |
| X, the profile | HTTP 200 | 1,594 characters, beginning "Pinned Yann LeCun @ylecun Nov 29, 2024 I do not write posts on X. ..." | yes | taken; not a login wall, not empty |

**Finding:** on Kobol tonight X is readable without a login, but Bluesky and Mathstodon are not. Their pages are script
shells: the post's words appear only in meta tags, or for Mathstodon only in an image's alt text, and `htmlText()` keeps
none of them. So a `post` source on those two platforms can never be snapshotted as built. A draft citing one would fail
the snapshot and any quote check that needs its text.

This is a result of the Verify, not something I fixed, since how to read those posts is a design choice. Two
possibilities for a later PR:

- read the public, no-login JSON each platform serves for one post: Mastodon's `/api/v1/statuses/<id>`, and Bluesky's
  public AppView `getPostThread`;
- or keep the `og`/`description` meta text for post hosts only.

### `lib/primary.ts` on these and nearby addresses

| URL | Kinds | Refusal | As `post` |
|---|---|---|---|
| `mathstodon.xyz/@tao/117724632514727772` | post | none | accepted |
| `bsky.app/profile/teorth.bsky.social/post/3mtfqgv7sp22m` | post | none | accepted |
| `x.com/Endings500/status/2108214530614677952` (a status) | post | none | accepted |
| `twitter.com/Endings500/status/2108214530614677952` | post | none | accepted |
| `x.com/ylecun` (a profile) | post | none | accepted |
| `x.com/search?q=lean` | none | `press_host` x.com | refused: "x.com pages count as a researcher's post only at the addresses config/post-hosts.json lists (a profile's own post, not a search, tag or home page)." |
| `x.com/i/web/status/2108214530614677952` | none | `press_host` x.com | refused, the same message |
| `pbs.x.com/foo` (not an exact host) | none | `press_host` x.com | refused |
| `bsky.app/search?q=x` (not under `/profile/`) | none | `press_host` bsky.app | refused |
| `mathstodon.xyz/explore` (not under `/@`) | none | `unlisted` | refused |

The exact-host rule, the platform paths and `deny_paths` behave as specified:

- an x.com status URL is accepted;
- an x.com search URL and an `/i/` path are refused;
- a subdomain outside `exact_hosts` is refused.

`affiliation` is a draft field checked by the Disputed-by-posts rule, not by the URL test, so tonight's URL test cannot
show it. The tests in step 1 cover it.

### Hugging Face paths for `dataset`

The `huggingface` group of `config/source-tiers.json` holds:

- host `huggingface.co`, with `discuss.huggingface.co` denied;
- kinds `dataset`;
- paths `/`;
- deny paths `/docs`, `/blog`, `/learn`, `/posts` and `/papers`.

So both of these pass as `dataset`:

- a model's weights page, `https://huggingface.co/meta-llama/Llama-3.1-8B`;
- a dataset, `https://huggingface.co/datasets/allenai/c4`.

Every other path passes too, a user's profile and `/spaces/...` included, because the path rule is `/`. Only the five
deny paths and the forum host are refused. Each is refused as `post` with `wrong_kind`.

### The AFP (Isabelle), optional

There is no AFP entry in `config/checkers.json` or `config/source-tiers.json` today, so
`https://www.isa-afp.org/entries/Prime_Number_Theorem.html` is `unlisted`. A read-only fetch got:

- HTTP 200, redirected to `https://isa-afp.org/entries/...` (without `www`);
- 2,121 characters after `htmlText()`, beginning "Abstract This article provides a short proof of the Prime Number Theorem in several
  equivalent forms, ...".

So an entry page is readable. A later config entry would need both hosts, `isa-afp.org` and `www.isa-afp.org`, with the
path `/entries/`.

## 7. Learn piece source kind (SPEC §4.16, the §12.2 note)

Tonight none of these pages passes for any kind: `https://lean-lang.org/`, `https://www.swebench.com/`,
`https://arcprize.org/leaderboard` and the AFP entry are all `unlisted`. Mathlib's own pages already pass:

- `leanprover-community.github.io/mathlib4_docs/` as `proof`;
- `github.com/leanprover-community/mathlib4` as `proof`, `dataset` and `checker`.

Recommendation for the config PR:

| Page | Kind | Why |
|---|---|---|
| A proof assistant's own documentation (`lean-lang.org`, Isabelle's documentation) | `lab_post` | The kind means "a lab's own post about its own work": the project describing its own tool. `checker` would be wrong, since a concept card's page is not a checker's record of a result. |
| An AFP entry | `proof` | A machine-checked proof development, like the mathlib pages. |
| A benchmark's own site or leaderboard (`swebench.com`, `arcprize.org`) | `dataset` | The kind means "a published set of data", as the Hugging Face pages are read. |

## Notes

- **Probe scripts:** they lived in the gitignored `logs/` and were deleted afterwards. The snapshot root was a scratch
  folder outside the repo.
- **Copied cache:** `cache/openalex/` in the worktree now holds the copied answers. It is gitignored and goes with the
  worktree.
- **The 2026-12-09 attempt's `generated_at`:** the agent wrote a time later than the moment it finished. The repair
  prompts then asked for a time inside an impossible range. That follows from section 3a, not from anything new.

## Re-run on f9dcf63

This section is a re-run of the post part of the Verify. It ran on 2026-12-09 from 00:55 to 01:08 Taipei (16:55 to 17:08
UTC on 2026-12-08), in the same worktree. The head was `f9dcf63` after `git pull --ff-only origin r1-evidence`.

`f9dcf63` adds the Bluesky and Mathstodon post reader: `scripts/lib/posts.ts`, used by `scripts/lib/snapshot.ts`.
`package-lock.json` is unchanged, so I did not run `npm ci`. `logs/.lock` was free in the worktree and in the main checkout.

| Step | Result |
|---|---|
| 1. `npm run check` | Passed, 01:00:06 to 01:08:27 Taipei: 166 test files, 16,338 tests passed and 4 skipped (16,342; the same 4 as in step 1 above), exit 0 |
| 2. The post snapshot on four URLs | Mathstodon and Bluesky taken from the platforms' public data, with the post's real words and both of Tao's image descriptions; X taken as a page; the wrong-account Mathstodon URL refused, with no snapshot |
| 3. Dry run of 2026-12-08 | Exit 0, the draft valid after one repair, 2 findings; the tree validates with 0 errors |

### Step 2: `snapshotUrls()` on four URLs

The call was `snapshotUrls()` with the real fetch: `fetchFeed()` wrapped only to count requests. The snapshot root was a
scratch folder outside the repo. Each URL was asked once.

| URL | Result | `via` | `final_url` | Characters |
|---|---|---|---|---|
| `https://mathstodon.xyz/@tao/117724632514727772` | taken (status 200) | `mastodon` | the same URL | 616 |
| `https://bsky.app/profile/teorth.bsky.social/post/3mtfqgv7sp22m` | taken (status 200) | `bluesky` | the same URL | 292 |
| `https://x.com/ylecun` | taken (status 200) | page | the same URL | 1,594 |
| `https://mathstodon.xyz/@notao/117724632514727772` | failed, no snapshot | | | |

The requests the step made: `mathstodon.xyz` 2 (one for each Mathstodon URL), `public.api.bsky.app` 1 and `x.com` 1.
The four requests were:

- `https://mathstodon.xyz/api/v1/statuses/117724632514727772` (asked for the `@tao` URL)
- `https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=at%3A%2F%2Fteorth.bsky.social%2Fapp.bsky.feed.post%2F3mtfqgv7sp22m&depth=0&parentHeight=0`
- `https://x.com/ylecun`
- `https://mathstodon.xyz/api/v1/statuses/117724632514727772` (asked for the `@notao` URL)

The fetch log lines:

- "snapshot: https://bsky.app/profile/teorth.bsky.social/post/3mtfqgv7sp22m read as a post from the platform's public data (bluesky)."
- "snapshot: https://mathstodon.xyz/@notao/117724632514727772 not read (the platform's public data gave no such post)."
- "snapshot: https://mathstodon.xyz/@tao/117724632514727772 read as a post from the platform's public data (mastodon)."

The X read made no log line, as for any page that reads at once.

The first 400 characters of each text (line breaks shown as `/`):

- **Mathstodon:** "Terence Tao (@tao@mathstodon.xyz) / Posted 2026-12-03 22:02 UTC / While visiting the Linda Hall library today I
  came across an original version of Riemann's memoir, presented without much ceremony (by Kummer) as part of an academy
  proceedings, and containing in particular the infamous hypothesis; see if you can spot it in the photos below. / Image
  description: The title page, though the famous title "Ub"
- **Bluesky:** "Terence Tao (@teorth.bsky.social) / Posted 2026-08-19 03:00 UTC / Announcing the Palomar registry of Lean
  formalized mathematics: palomar-registry.org . See also my blog announcement at
  terrytao.wordpress.com/2026/08/18/p... and the Lean Zulip channel at leanprover.zulipchat.com#narrow/chann...." (the
  whole text)
- **X:** "Pinned Yann LeCun @ylecun Nov 29, 2024 I do not write posts on X. I tweet links to posts on other platforms. I like
  and retweet (occasionally) I comment on friends' tweets (rarely) Follow me on...⬇⬇⬇ 1.1K 244 2.3K 2.3M Yann LeCun
  @ylecun Nov 7 Reminder from 3 years ago. ..."

The Mathstodon text holds the post's own words and both images' alt text, each on a line starting "Image description:":

- "The title page, though the famous title "Uber die Anzahl der Primzahlen..." is not prominently displayed as much as
  one might expect from modern papers."
- "Test your German skills and see if you can find where the Riemann hypothesis is stated!"

The Bluesky text holds the post's own words as the platform stores them. Its link card and the links' full addresses are
not in the text.

**Quote check:** `quoteInText()` of `lib/text.ts` matches a quote against a snapshot's text, the same way the quote
check reads a source. It returned true for all four quotes tried:

- "I came across an original version of Riemann's memoir" (Mathstodon, the post);
- "Test your German skills and see if you can find where the Riemann hypothesis is stated!" (Mathstodon, the second
  image's alt text);
- "is not prominently displayed as much as one might expect from modern papers" (Mathstodon, the first image's alt
  text);
- "Announcing the Palomar registry of Lean formalized mathematics" (Bluesky).

`isPrimary(url, "post")` is true for all four URLs. For the `@notao` URL that is expected: the URL test reads the
address only, and the snapshot is what refuses it.

**One thing to know:** Bluesky stores a long link in a post's text cut short, as "terrytao.wordpress.com/2026/08/18/p...".
The full address is only in the record's link facets. So a quote that includes a full link address would not match the
snapshot. The post's words match, as above.

### Step 3: dry run

Command: `zsh scripts/daily.sh --dry-run --no-deadline --force --date 2026-12-08`. It started at 00:55:30 and ended at
01:00:00 Taipei (16:55 to 17:00 UTC), exit 0, status `dry_run`. Line from the run: "Dry run complete:
drafts/2026-12-08.json is valid."

What happened:

- The rung watch checked 57 of 57, with the same 3 proposals.
- There was 1 agent attempt (18 turns, 7 fetches of 40). Its first validation found 4 errors (`WHO_SAYS`,
  `AI_SYSTEM_NAMED` and `PRIMARY_ONLY`). One repair cleared them: 0 errors, 0 warnings.
- **The snapshot step still works for ordinary pages.** Three publisher pages gave HTTP 403:
  - `agupubs.onlinelibrary.wiley.com`
  - `doi.org/10.1073/...` (PNAS)
  - `doi.org/10.1021/...` (ACS)

  The Crossref abstract stood in for each. One abstract source (`www.ebi.ac.uk`) timed out, and Crossref answered.
- This time the night's feeds gave a full edition with 2 findings: `earth-2026-0001` (a trained controller for simplified
  atmosphere models) and `earth-2026-0002` (pretraining for a model of atmospheric clusters). The chat edition is
  18 lines and 486 words.
- `UT_CONTENT_DIR=logs/dry-run/2026-12-08 npm run validate:all`: 0 errors, 0 warnings.

How the R1 fields came out on the two new findings:

- Both are at Preprint from arXiv, with one `preprint` source each and `affiliation` null.
- Each rung entry has `route` null and `checks` empty, as a Preprint entry should.
- `big_if_holds` is null on both.
- `artefacts.released` is empty, because the authors posted no code or data, so no Open mark.
- `catch_up` is false.

Nothing looked wrong. A route to Checked and the Open mark were still not exercised on real feeds, since neither finding
is checked or released anything.
