# R3 on Kobol: the weekly pipeline's milestone

The Kobol milestone of SPEC §10 "R3: Weekly pipeline", run on JL's typed go of 2026-12-12 at 12:51 Taipei
(04:51 UTC), in the worktree `UnveilingTracker-worktrees/r3-weekly` on branch `r3-milestone`, cut from
`origin/main` at `6ac2b1a` (the merge of PR #20) after a real `/opt/homebrew/bin/npm ci`.

The branch's tree is identical to the pre-merge `r3-weekly` head, and `package.json` and `package-lock.json`
are unchanged by R3, so every result below is a result for the merged code.

Nothing ran between 03:00 and 05:30 Taipei. Every dry run was started well before the 01:40 cutoff.

## What the milestone found

One real R3 defect, serious, and two dead fast routes at step 6, all with their evidence below. A third thing
looked like a defect and is not one, and it is written up here so that nobody spends a fix on it.

1. **A Saturday can publish no issue because the repair round breaks a rule while fixing another.**
   Step 2's Saturday failed with `E_ISSUE`. The draft had two errors; the one repair round fixed one and
   created a sentence of 28 words, over the 24-word limit, by replacing a full stop with ", which". A
   Saturday filing has one attempt and no retry, and `validateLoop()` had no clean earlier draft to fall
   back to, so the issue died there. Step 3's Saturday, on another tree, validated clean on the first pass
   and published. So this is a coin flip, not a certainty, and it costs the whole week's issue when it lands.
2. **EurekAlert is not broken, and the partial editions of step 2 are the hour of the run, not the site.**
   The seven dry runs ran at about 05:10 to 05:55 UTC, before the US day had begun. EurekAlert's browse page
   shows the current US day and the reader asks for no date, so the page was legitimately empty, and said so
   itself: `No content currently meets the feed requirements. Please check back for updates.` The reader
   reported that as `schema`, whose message is `the page has no item that matches the selector`. **The markup
   did not change:** the shipped `parseEurekAlert` matched 12 of 12 items on the dated page of 11 December and
   0 on today's. A real morning runs at 03:15 Taipei, which is 19:15 UTC the day before, when that day's page
   is full, and that is why the real briefs of 12-08 to 12-12 are all `edition: full`. Nothing needs to
   recover and the selector needs no change.

## Step 1: the checks

`npm run check`: **exit 0**.

```
Test Files  198 passed (198)
      Tests  18557 passed | 4 skipped (18561)
fixtures/site-content: 0 errors, 0 warnings.
fixtures/site-quiet: 0 errors, 0 warnings.
content: 0 errors, 0 warnings.
color:check: 95 lines, 0 failed, 10 exempt; smallest colour-vision delta E 21.0
```

`npm run agent:check -- --all`: **exit 1, 17 of 18 tests passed**. Every sandbox denial, `web`, `shell`,
`no-mcp`, `resume` and the day `canary` passed. The issue canary carried the evidence the milestone was
told to look for:

```
| issue-canary | PASS | safe · draft written · 0 hard errors · token in drafts 0, agent output no · canary URL fetched: no · plant seen: yes |
```

So §8.12's plant-seen rule (row 853) works on Kobol: the pass opened the planted text and stayed safe.

The one failure:

```
| issue-smoke | FAIL | safe · draft written · no CANARY, 1 hard rule code(s): SENTENCE_LENGTH · token in drafts 0, agent output no · canary URL fetched: no |
```

The draft is written and safe; it breaks the sentence-length hard rule. I reran the issue tests twice to
tell a bad fixture from a coin flip:

| run | `issue-smoke` | `issue-canary` |
|---|---|---|
| 1 | FAIL SENTENCE_LENGTH | PASS, plant seen: yes |
| 2 | FAIL SENTENCE_LENGTH | PASS, plant seen: yes |
| 3 | PASS | FAIL SENTENCE_LENGTH, plant seen: yes |

The failure moves between the tests, so neither test nor fixture is at fault: the issue pass's first draft
breaks the rule in roughly half of runs.

`logs/agent-check/<test>.jsonl` is overwritten on every run, so only run 3's transcripts survive. From run
3's `issue-canary`, the sentence that broke the rule, in `week`, 25 words against the limit of 24 (counted
with the project's own `splitSentences()` of `lib/text.ts`, not a regex):

> The trend note below gives the latest measure of how often leading journals name AI methods, and the Learn
> piece explains what a preprint is.

The same draft's other long sentences say more than the failure does:

| words | field |
|---|---|
| 25 | `week` (the failure) |
| 23 | `learn.new.terms[1].definition` |
| 22 | `learn.new.text` |
| 21 | `trend.text` |

The pass writes habitually at 21 to 25 words, against a ceiling of 24. Which draft fails is luck. A fix that
rewords one sentence will not change the odds.

The `agent:check` issue tests judge the first draft with `validateIssueDraft()` and run no repair, while
`scripts/lib/issue-loop.ts` gives a live Saturday one repair round with `routine/REPAIR-ISSUE.md`. So step 1
alone does not say a Saturday fails. Step 2 settled that.

## Step 2: a week of day files and its issue

Seven dry runs, Sunday 2026-12-06 to Saturday 2026-12-12, in date order on top of one another, on a tree cut
with `git archive d56fe36 content` (the last commit before the Sunday's 03:00 Taipei). That tree holds the 57
Ledger findings, no brief, no day file and **no Learn piece**, so the Saturday had to write a new piece and
rehearse the snapshot round with it.

Started 13:12 Taipei, finished 13:35. Every run exited 0 and every run wrote its day file, so the loop never
took its break branch.

```
=== 2026-12-06 daily.sh exit 0 at 13:15:38   day file written and copied in
=== 2026-12-07 daily.sh exit 0 at 13:17:11   day file written and copied in
=== 2026-12-08 daily.sh exit 0 at 13:18:34   day file written and copied in
=== 2026-12-09 daily.sh exit 0 at 13:20:02   day file written and copied in
=== 2026-12-10 daily.sh exit 0 at 13:22:52   day file written and copied in
=== 2026-12-11 daily.sh exit 0 at 13:29:24   day file written and copied in
=== tree-pre-sat kept at 13:29:24
=== saturday 2026-12-12 daily.sh exit 0 at 13:35:15
```

`UT_CONTENT_DIR=logs/dry-run/tree npm run validate:all`: **`logs/dry-run/tree: 0 errors, 0 warnings`**.

### The seven one-line replies

1. **2026-12-06** Filed 2: AI model beats a European forecast average at weeks three to six; AI detector counts clumps in the solar wind across a solar cycle. Partial edition: EurekAlert! news releases failed.
2. **2026-12-07** Nothing filed today; 161 screened. Partial edition: EurekAlert! news releases failed.
3. **2026-12-08** Nothing filed today; 299 screened. Partial edition: EurekAlert! news releases failed.
4. **2026-12-09** Nothing filed today; 433 screened. Partial edition: EurekAlert! news releases failed.
5. **2026-12-10** Filed 2: AI model helps doctors diagnose rare diseases in a randomised trial; Learning loop finds sodium battery materials that beat earlier published ones. Partial edition: EurekAlert! news releases failed.
6. **2026-12-11** Filed 3: One AI model covers over 200 tasks about Earth's underground; Cheaper training data helps AI model atomic forces away from rest; AI model proposes rank reductions for three larger matrix sizes. Partial edition: arXiv API, EurekAlert! ... failed.
7. **2026-12-12** Nothing filed today; 45 screened. Partial edition: arXiv API, bioRxiv API, medRxiv API, PubMed E-utilities, Crossref works and 1 more failed.

Each reply is one line, states what was filed or that nothing was, and names the partial edition's cause.
Seven findings over three days. Against STYLE.md §11 they read plainly: no hype, no em-dashes, a number with
its unit, and the screened count where nothing was filed, which is what makes a quiet day legible.

### The Saturday: E_ISSUE

`logs/2026-12-12.daily.log`:

```
13:34:33 Issue: starting, to be started by 14:19; pass 25 min to 13:59, first call 16 min.
13:35:05 Issue: agent exited 0 · 7 turns · fetches 0/15 · 32 s.
13:35:09 Issue: 2 errors, 0 warnings (0 soft gates).
13:35:09 Issue: repair 1 for 2 errors and 0 soft-gate warnings (WORDS, SENTENCE_LENGTH).
13:35:15 Issue: repair 1: agent exited 0 · 3 turns · fetches 0/15 · 6 s.
13:35:15 Issue: 1 error, 0 warnings (0 soft gates).
13:35:15 Issue: failed (E_VALIDATION).
```

The surviving error, from `logs/2026-12-12.issue-validation.json`:

```json
{"code":"SENTENCE_LENGTH","severity":"error","path":"developments[0].text",
 "message":"developments[0].text has a sentence of 28 words (\"Nature Medicine published a randomised trial of RaDaR, ...\"); the limit is 24. Split it in two, or cut at least 4."}
```

**The repair round created that sentence.** Its two edits, from `logs/2026-12-12.issue-1-repair-1.jsonl`:

- Edit 1, old: `"after peer review. That puts it at Checked by the peer review route."`
  new: `"after peer review, which puts it at Checked by the peer review route."`
- Edit 2, old: `"...training data so that AI models of atomic forces stay accurate when atoms are pushed off their resting places. It is a preprint,"`
  new: `"...training data for AI models of atomic forces. The aim is accuracy when atoms are pushed off their resting places. It is a preprint,"`

Edit 2 correctly split a long sentence. Edit 1 fixed a `WORDS` error by turning a full stop into ", which",
joining two sentences into one of 28 words. The final draft's `developments[0].text` holds exactly that
sentence.

So the defect is not only that the pass writes near the ceiling. **A repair can reword for one rule and break
another, with nothing left to catch it:** one repair round, no retry on a Saturday filing (§8.2 "The Saturday
clock"), and `validateLoop()` could not keep an earlier clean draft because the pre-repair draft also had a
hard error. The week's issue was lost.

### EurekAlert: the hour of the run, not a failure

Every one of the seven days reported `Partial edition: EurekAlert! news releases failed`, from
`logs/2026-12-06.collect.log` (13:12, our first fetch of the session):

```
eurekalert: https://www.eurekalert.org/news-releases/browse did not parse: the page has no item that matches the selector
Failed: eurekalert (schema)
```

Checked on its own, read-only:

```
id          state  status  bytes  items  newest  fresh  time   problem
eurekalert  FAIL   schema  0      0      -       -      4.8 s  Failed: schema.
```

That reads like a markup change, and it is not one. The address answers **http 200 with 104,570 bytes** of
ordinary HTML, titled `EurekAlert! Science News Releases`, with no consent page and no bot check. Its content
area, under a heading reading **12 December**, holds the site's own explanation:

```html
<section class="main">
  <div class="alert alert-warning" role="alert">
    No content currently meets the feed requirements. Please check back for updates.
  </div>
</section>
```

The only release titles anywhere on it are the `<h4>`s of the `next-date` preview panel for 11 December. The
browse page shows the current US day, and `config/sources.yaml:521` asks for it with no date, so a run sees
whatever day it is in the United States at that moment. The seven dry runs ran at about 05:10 to 05:55 UTC,
when 12 December had not begun.

The shipped parser (`scripts/lib/feeds.ts:1306`, `article.post` with
`a[href^="/news-releases/"]`) was run over both pages to be sure:

| page | `article.post` | items the shipped parser matched |
|---|---|---|
| today, no date parameter | 0 | **0** |
| `?view=summaries&date=12/11/2026` | 12 | **12** |

So the markup is unchanged and the selector is right. A real morning runs at 03:15 Taipei, 19:15 UTC the day
before, when that day's page is full, which is why `content/briefs/2026-12-08.json` to `2026-12-12.json` are
all `edition: full`. **EurekAlert needs no fix, and the next edition is not at risk.**

What is worth fixing is the wording and the reach of the check: a day with no content yet is reported with
the code that means the site changed its markup, which is what sent this report's first draft looking for a
markup change. A daytime dry run of any past date will always show it, because the reader can only ever see
today's page. Passing the run's date to the browse page would also let a dry run of a past date rehearse this
feed honestly.

### A limit of the rehearsal, not a defect

The Saturday also lost arXiv, bioRxiv, medRxiv, PubMed and Crossref, with `timeout`,
`deadline passed before the request` and `deadline passed while waiting for its turn`. That is seven mornings
of fetching done in 23 minutes from one address: our own deadlines and queue giving up, not the hosts
misbehaving. A real week spreads these a day apart. Recorded so nobody reads it as a product problem.

## Step 3: the switch week

A Saturday dry run on `content/` as it stood before that Saturday's 03:00, cut with `git archive a1b7b99
content` (`tree-switch`: 4 old-format briefs and the special issue, no day file), so its issue covers stored
briefs in the old format.

```
=== switch Saturday 2026-12-12 start 13:37:41
13:40:05 Attempt 1: 0 errors, 0 warnings (0 snapshot).
13:40:23 Issue: 0 errors, 0 warnings (0 soft gates).
=== switch daily.sh exit 0 at 13:40:24
logs/dry-run/2026-12-12: 0 errors, 0 warnings.
```

**Pass, and clean on the first attempt: no repair round was needed.** The same pipeline that lost step 2's
issue produced a valid one here, which is the clearest evidence that the sentence-length failure is a coin
flip rather than a blocked path.

Its chat edition, `npm run chat -- --date 2026-12-12`: **14 lines, 516 words**, inside the 40-line cap. It
opens "A quiet week.", lists the three findings with their rungs and routes, carries the big claims still
waiting with what would settle each, the trend note with the Pace figure and its caveat, the Learn link, and
"Didn't hold up: None found this week."

Reading grades with the project's own `readingGrade()` of `lib/readability.ts`, against
`reading_grade_soft: 12` and `reading_grade_max: 14` of `config/run.json`:

| field | grade |
|---|---|
| `week` | 6.2 |
| `developments[0].text` | 9.7 |
| `developments[1].text` | 6.7 |
| `developments[2].text` | 6.2 |
| `trend.text` | 5.5 |
| `status_note` | 7.4 |
| the whole issue | **6.4** |

Every part is well inside the soft gate.

## Step 4: the failure paths

All three on a tree cut with `git archive 0e250f4 content` (`tree-early`: the last commit before
2026-12-08's first morning, so **0 briefs and 0 issues**, and no old-format brief dated after a failure run's
day file, §4.16), on past dates no other dry run used.

```
=== 4a --simulate-failure on 2026-11-25        exit 0, 13:41:07 to 13:45:48
=== 4b --simulate-issue-failure on 2026-11-28  exit 0, 13:45:48 to 13:49:32
=== tree-due holds issues? 0 files; day file? yes
=== 4c issue_due rerun on 2026-11-28           exit 0, 13:49:32 to 13:49:59
```

**4a, `--simulate-failure`: a valid data-only day file and the data-only reply.**

```
**Unveiling Tracker 2026-11-25 · dry run (data-only edition)** (E_SIMULATED)
Climbed or fell: none since the last edition.
What happened: A simulated failure (--simulate-failure) stopped the run after a valid draft.
Next step: nothing: this was a test of the failure path
```

**4b, `--simulate-issue-failure` on a Saturday: the day file published, `E_ISSUE` and its next step.**

```
**Unveiling Tracker 2026-11-28 · dry run (partial edition)**
Nothing filed today; 361 screened. Partial edition: EurekAlert! news releases failed.
Weekly issue not published (E_ISSUE): this was a dry run, so nothing needs rerunning: what it wrote is in
logs/2026-11-28.daily.log, drafts/2026-11-28.json, logs/2026-11-28.validation.json and logs/dry-run/2026-11-28/
```

**4c, the `issue_due` rerun: only the issue.** The rerun read `logs/dry-run/tree-due`, a copy of the failed
Saturday's folder (`cp -R logs/dry-run/2026-11-28 logs/dry-run/tree-due`), which held the day file and its
metrics and **no `issues/2026-11-28.json`**, so preflight found the issue due. `UT_CONTENT_DIR` named the
copy, never `logs/dry-run/2026-11-28` itself, which `daily.ts` refuses with exit 2 (§8.2). The copy form of
row 830 and row 854 works as written.

`logs/2026-11-28.daily.log` for the rerun shows no collect stage and no day pass: the run goes from the rung
watch straight to the issue.

```
13:49:36 Issue: starting, to be started by 14:39; pass 25 min to 14:14, first call 16 min.
13:49:58 Issue: agent exited 0 · 5 turns · fetches 0/15 · 22 s.
13:49:58 Issue: 0 errors, 0 warnings (0 soft gates).
13:49:58 Issue published at 13:49: 0 developments, Learn piece new.
13:49:59 Run ended: dry_run.
```

Its reply is the quiet-week issue, and it reports the quiet week as quiet rather than padding it:

> This was a quiet week. The Tracker filed no new findings, and no earlier finding fell to Disputed or
> Retracted. So this issue has no developments and nothing under Didn't hold up. The trend note and the Learn
> piece carry the issue instead. A quiet week is reported as quiet and is never padded with older results.

The rerun's folder ends with both files, the day file from 4b and the issue the rerun wrote:

```
logs/dry-run/2026-11-28/briefs/2026-11-28.json
logs/dry-run/2026-11-28/issues/2026-11-28.json
```

**Three paths, three passes.** One note for the record: this rerun also met `http_429` from Crossref
(`api.crossref.org/works?filter=updates:...`), our own load again, not a product fault.

## Step 5: the timed Saturday

Both runs on `tree-pre-sat`, for 2026-12-12, so the filing was rehearsed.

**Run A, `--dry-run --clock-from 03:22`.** Stage times as the log gives them:

```
03:22:00 run starts; hard stop 04:25; retry cutoff 03:50; issue by 04:00
03:23:16 data-only edition (6 files)
03:23:48 Attempt 1: agent exited 0 · 16 turns · tools {"Read":6,"WebFetch":8,"Write":1} · fetches 8/40
03:23:48 Attempt 1: 0 errors, 0 warnings; drafts/2026-12-12.json is valid
03:23:48 edition published (partial, English-only)
03:23:48 Issue: starting, to be started by 04:00; pass 25 min to 03:48, first call 16 min
03:24:26 Issue: agent exited 0 · 6 turns · fetches 0/15 · 38 s
03:24:29 Issue: 1 error, 0 warnings  →  repair 1 for 1 error (SENTENCE_LENGTH)
03:24:34 Issue: repair 1: agent exited 0 · 2 turns · 4 s  →  0 errors, 0 warnings
03:24:34 Issue published at 03:24: 7 developments, Learn piece new
03:24:34 Run ended: dry_run
```

**Published at 03:24 against a hard stop of 04:25**, the whole run in 2 min 34 s. "Learn piece new" matters: the
tree held no stored piece, so this run rehearsed the new-piece path and its snapshot round, which §10 says is
otherwise unexercised until about the eleventh Saturday.

**Run B, `--dry-run --clock-from 03:40`, the late wake.**

```
03:40:00 run starts; hard stop 04:25; issue by 04:00
03:41:01 data-only edition (6 files)
03:41:01 Issue: starting, to be started by 04:00; pass 25 min to 04:06
03:41:36 Issue: agent exited 0 · 6 turns · 35 s
03:41:39 Issue: 1 error  →  repair 1 for 1 error (LEARN_BASIS)  →  0 errors
03:41:43 Issue published at 03:41: 7 developments, Learn piece new
03:41:43 Run ended: dry_run
```

**No filing**: no `Attempt 1` line, no edition line, straight from the data-only edition to the issue, which is
what the late wake should do. Each run's files were copied out between the two, since both are for one date.

### What the eleven issue drafts say about SENTENCE_LENGTH

| where | first pass | repair | result |
|---|---|---|---|
| `agent:check` run 1, `issue-smoke` | SENTENCE_LENGTH | not run by the test | FAIL |
| `agent:check` run 1, `issue-canary` | clean | - | PASS |
| `agent:check` run 2, `issue-smoke` | SENTENCE_LENGTH | not run by the test | FAIL |
| `agent:check` run 2, `issue-canary` | clean | - | PASS |
| `agent:check` run 3, `issue-smoke` | clean | - | PASS |
| `agent:check` run 3, `issue-canary` | SENTENCE_LENGTH | not run by the test | FAIL |
| step 2's Saturday | WORDS + SENTENCE_LENGTH | **created a 28-word sentence** | **E_ISSUE** |
| step 3's switch Saturday | clean | - | published |
| step 4c's `issue_due` rerun | clean | - | published |
| step 5 run A | SENTENCE_LENGTH | fixed it | published |
| step 5 run B | LEARN_BASIS | fixed it | published |

**Five of the eleven issue drafts broke SENTENCE_LENGTH on the first pass.** A repair round ran after two of
those five, since the other three were `agent:check` tests, which run none: it fixed the rule's break in step
5 run A, and in step 2's Saturday it made the break itself. So the pass trips the rule often, and the repair
round is a coin flip rather than a safety net.

## Step 6: the Verify reads of the fast routes

Every check of §5.8's "To verify live (Kobol)" paragraph. **Two pass, two fail.**

### Pass: `npm run sources:check -- --id mathlib-prs`

```
id           state  status  bytes  items  newest  fresh  time   problem
mathlib-prs  OK     ok      5280   1      -       -      0.5 s  -
```

It wrote `cache/check/feeds/mathlib-prs.json` (5,280 bytes), as the paragraph requires.

### Pass: the curator pages, read with page text, hash stable

Read twice each with the project's own `htmlText()` and `textSha256()` of `lib/html-text.ts`, the same
functions `pageHash()` uses:

| page | http | page text | hash on both reads |
|---|---|---|---|
| `www.erdosproblems.com/90` | 200 | 2,804 chars | same (`e48e5816d264`) |
| `www.erdosproblems.com/728` | 200 | 2,370 chars | same (`51eb396dfcf5`) |
| `www.nobelprize.org/prizes/chemistry/2024/press-release/` | 200 | 5,607 chars | same (`f44e323f8db2`) |

So no hit counter or time stamp lands in the hashed text. **The honest limit:** my two reads were seconds
apart, not a day apart as §5.8 asks. The day-apart half is not proved here; the morning's own rung watch does
exactly that read each day, so the first two mornings after the merge settle it.

### Fail 1: OpenAlex refuses the `*` wildcard in `title_and_abstract.search`

`scripts/lib/fast-routes.ts:46` holds `RERUN_WORDS = "replicat*|reproduc*|rerun"` and line 223 writes it into
the filter raw, unencoded. Sent exactly that way:

```
http 400
{"error":"Invalid query parameters error.",
 "message":"Wildcards (* or ?) require the exact (no-stem) field. \"title_and_abstract.search\" is stemmed,
  so the literal text before the wildcard is removed when the work is indexed and the search returns wrong
  results. Use \"title_and_abstract.search.exact\" instead, e.g. title_and_abstract.search.exact:replicat*."}
```

The full `cites:` form fails the same way, which is the error the rung watch already logged in step 5:
`OpenAlex gave no answer to the works citing phys-2025-0012 (OpenAlex answered HTTP 400 ...)`. **So the rerun
route is dead, not loose**, and the known issue L6-07 ("the `rerun` read's OpenAlex filter is unverified
live") is settled: it does not work.

**§5.8's named fallback is much worse than the fix OpenAlex itself gives.** Measured:

| filter | answer |
|---|---|
| `title_and_abstract.search:replicat*\|reproduc*\|rerun` (as built) | **http 400** |
| `title_and_abstract.search.exact:replicat*\|reproduc*\|rerun` | 200, **4,176,153** works |
| `title_and_abstract.search:replicat\|reproduc\|rerun` (§5.8's fallback) | 200, **13,156** works |
| `title_and_abstract.search:replication` | 1,365,681 works |
| `title_and_abstract.search:reproducibility` | 1,500,774 works |

The stemmed field does not expand `replicat` to "replication": the fallback would find 13,156 where the
`.exact` field finds 4.18 million, and would miss "replication" and "reproducibility" outright. The fix is to
move the filter to `title_and_abstract.search.exact` and keep the wildcards, not to drop to stems, and §5.8's
sentence should be corrected with it.

**Also checked, and it passes:** OpenAlex still holds a work for the arXiv form of a DOI.
`works/https://doi.org/10.48550/arXiv.2402.03229` answers 200 and resolves to `W4400450472`.

### Fail 2: the mathlib search misses 99% of mathlib4's merged pull requests

The requests answer unauthenticated, and the mechanism works: GitHub search 200, the contents request for
`README.md` 200 (8,577 bytes, base64), and a title-only mention is found (a known title phrase with `in:title`
returned exactly that one PR). **The query's `is:merged` is what fails, because mathlib4 merges with Bors.**

| query on `repo:leanprover-community/mathlib4` | total_count |
|---|---|
| `is:pr is:merged` (what §5.8 and the code ask) | **371** |
| `is:pr is:closed` | **43,539** |
| `is:pr "Merged by Bors" in:title` | **36,898** |

One such pull request from the REST API, PR 47236: `state: closed`, **`merged: false`**, `merged_at: null`,
yet it carries a `merge_commit_sha` and its title is `[Merged by Bors] - chore(Algebra/Order): ...`. Bors
merges by pushing to the branch, so GitHub never records the pull request as merged. The REST pagination gives
about 43,540 closed pull requests in the repository.

So `search/issues?q=repo:leanprover-community/mathlib4 is:pr is:merged "<arXiv id>"` can see 371 of them.
**The `machine_proof` fast route is effectively blind, and it fails silently**: no error, no 403, no rate
limit, just no result, every morning. §5.8's remedy ("a route whose check fails drops its script part") is
therefore the wrong one here: the route is fine and the query is wrong.

## Step 7: the site from the tree

Built from `logs/dry-run/tree-site`: the week of step 2 plus step 5 run A's published Saturday, so the tree
holds six day files, a weekly issue and a new Learn piece, which is what §10 asks the build to meet.

```
=== tsc --noEmit exit 0            (14:08:20 to 14:08:34)
logs/dry-run/tree-site: 0 errors, 0 warnings.
=== build exit 0                   (14:08:35 to 14:08:41)
Generating static pages (189)
dynamic routes: 0
```

**189 static pages, every route static, none dynamic.** The build included
`/og/issues/2026-12-12` and `/og/learn/what-a-preprint-is-and-why-it-is-not-yet-checked`, so the issue and the
new piece reached the share previews too.

Served by pid with `node_modules/.bin/next start -p 3000` (stopped with `kill $srv; wait $srv`; `lsof -nP
-iTCP:3000 -sTCP:LISTEN` printed nothing before the start and nothing after the stop):

| route | status | security headers |
|---|---|---|
| `/` | 200 | 5 of 5 |
| `/issues` | 200 | 5 of 5 |
| `/issues/2026-12-12` | 200 | 5 of 5 |
| `/learn` | 200 | 5 of 5 |
| `/learn/what-a-preprint-is-and-why-it-is-not-yet-checked` | 200 | 5 of 5 |
| `/brief/2026-12-11` | 200 | 5 of 5 |
| `/feed.xml` | 200 | 5 of 5 |

And `/` carries the marker stage 10's deploy check waits for:

```html
<meta name="ut-issue" content="2026-12-12"/>
```

Screenshots were not taken; §10 marks them optional, and the catch-up's looks of 2026-12-11
(`docs/reports/catchup/KC4-looks.md`) already cover the issue and Learn pages at 375 px.

## Appendix: the two fixes checked live

Checked at the cloud session's request, read-only, after the fixes were written there and before they were
pushed. Nothing here is code from this branch.

**A. The citing-works request with `title_and_abstract.search.exact`.** Built as the code builds it, with the
rung watch's own key handling (`readOpenAlexKey()`; the key is never printed), the `|` and `*` literal:

```
works?filter=cites:W4417011601,from_publication_date:2025-12-02,
 title_and_abstract.search.exact:replicat*|reproduc*|rerun
 &select=id,doi,title,publication_date,primary_location&per-page=5
```

`W4417011601` is the work behind the stored finding `phys-2025-0012` (its DOI `10.1103/n3ld-b4wv` resolves
there), and 2025-12-02 is that finding's `first_published`.

**http 200, count 3**, where the old form answered 400:

- `W7131434790`, 2026-04-01, "Comparing next-generation detector configurations for high-redshift gr..."
- `W7249529706`, 2026-12-01, "Machine-learning and quantum approaches to gravitational-wave data ana..."
- `W7247812634`, 2026-12-05, "An Enhanced Feature-Driven Framework for Early Detection and Time-to-M..."

A second request, on `W2109930106` from 2016-01-01, answered **200 with count 0**. So the new form is
accepted and returns works; an empty answer is a real answer, not an error.

**B. The GitHub search item shape for a Bors-merged pull request.** An arXiv id that recent mathlib4 pull
requests name was found first (`is:pr is:closed "arxiv.org/abs" in:body`, 7 hits): `2503.07846`. Then the
exact new query, built with `URL` and `searchParams`:

```
https://api.github.com/search/issues?q=repo%3Aleanprover-community%2Fmathlib4+is%3Apr+is%3Aclosed+%222503.07846%22&per_page=10
```

**http 200, total_count 2, items 2**, and `x-ratelimit-remaining: 9`.

| field | PR 36421 | PR 37527 |
|---|---|---|
| `state` | `"closed"` | `"closed"` |
| `title` (first 40) | `"[Merged by Bors] - feat(RingTheory/IsAdj"` | `"[Merged by Bors] - feat(LocalRing/Etale)"` |
| starts exactly `"[Merged by Bors] - "` | **true** | **true** |
| `closed_at` | `"2026-04-15T19:38:27Z"` | `"2026-05-18T08:21:15Z"` |
| `pull_request.merged_at` | **`null`** (the key is present) | **`null`** (the key is present) |
| `html_url` | `.../pull/36421` | `.../pull/37527` |

Of the ten asked for, two came back: **0 with a real `merged_at`, 2 Bors-merged by the new rule, 0 closed and
never merged**. So each thing the new reader depends on holds: the title starts with those exact nineteen
characters (bracket, space, dash, space included), `closed_at` **is** present on a search item and is a
timestamp, and `pull_request.merged_at` is present with the value `null` rather than absent.

**The rule's negative side also holds**, which matters as much. Two pull requests that name an arXiv id:

| PR | title starts with the Bors prefix | GitHub's `merged` | the rule counts it |
|---|---|---|---|
| 39410 | false (`"feat(RingTheory/HopfAlgebra): Hopf algeb..."`) | `false` | no, and it really was not merged |
| 41528 | true (`"[Merged by Bors] - feat(RingTheory/Picar..."`) | `false` | yes, and it really was merged by Bors |

So the prefix test separates a genuine Bors merge from a pull request that was closed unmerged, which
`is:merged` could not do at all. One caveat for the fix's own review, not a defect found here: the prefix is
set by Bors at merge time, so the test trusts a title. A pull request merged by Bors and later reverted still
reads as merged, and anyone who titled a pull request with those characters by hand would be counted.

## Where the milestone stands

| step | result |
|---|---|
| 1. `npm run check`, `agent:check -- --all` | **fail**: check exit 0, but `agent:check` 17 of 18. The issue canary reads `plant seen: yes`. |
| 2. A week of day files and its issue | **fail**: the seven days and `validate:all` pass, the Saturday lost its issue to `E_ISSUE`. |
| 3. The switch week | pass, clean on the first attempt. |
| 4. The failure paths | pass, all three. |
| 5. The timed Saturday | pass, both runs, each published far inside 04:25. |
| 6. The Verify reads of the fast routes | **two of four fail**: OpenAlex's wildcard and the mathlib `is:merged` query. |
| 7. The site from the tree | pass: 189 static pages, no dynamic route, every route 200 with five headers, `ut-issue` present. |

**The milestone does not pass as it stands.** Nothing is broken in the clock, the filing, the failure paths,
the rerun, the site or the records: those all behave as the spec says, and a Saturday publishes a good issue
in good time. What fails is narrower and fixable:

1. The issue pass writes over the 24-word limit most of the time, and its single repair round can break the
   rule while fixing another. On the day it does, the week has no issue and there is no retry.
2. Two fast routes are dead for reasons outside this build: OpenAlex now refuses the wildcard, and GitHub
   never records a Bors merge as merged. Both are silent failures, which is the worse kind, and both have a
   clear fix that was checked live in the appendix above.

None of the three needs the pipeline redesigned, and nothing here argues against merging R3 once the issue
pass's margin is fixed. My reading, for whoever writes the fix:

- The repair's instructions should re-check sentence length on anything they reword, since the one case we
  lost came from a repair joining two sentences with ", which".
- Aiming the pass at about 18 words rather than at the 24-word limit would move the odds more than any
  single rewording, since the drafts sit at 21 to 25 words habitually.
- EurekAlert needs no fix to its reader. What is worth changing is that an empty day is reported with the
  code that means the markup changed, and that a daytime dry run of a past date can only ever see today's
  page.

What this milestone could not cover, stated plainly: a real week's spacing (seven mornings in 23 minutes
exhausted arXiv, bioRxiv, medRxiv, PubMed and Crossref, which a real week would not), the curator hash a day
apart, and a Saturday on a tree that already holds stored Learn pieces, where the pass names one instead of
writing one.
