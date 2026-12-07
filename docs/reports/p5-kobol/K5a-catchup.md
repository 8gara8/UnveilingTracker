# K5a on Kobol: the P5 Pace catch-up

Run on Kobol on Monday 7 December 2026, 09:41 to 10:27 Taipei, in the worktree
`/Users/kobol/Projects/UnveilingTracker-worktrees/p5-golive`, a new branch `p5-golive` from `origin/main` at `ec64033`.
The main checkout stayed clean on `main` at `ec64033`. No daily run was going and there was no `logs/.lock`. I edited no
source file.

## Headline

Everything asked for passed.
- **Catch-up:** `npm run backfill -- --pace --out content` exited 0: 621 weeks, 2,484 requests, 0 cached, 13,662 credits,
  09:42:40 to 10:24:51 (42 min 11 s). OpenAlex refused nothing.
- **Second run:** 0 requests, 2,484 cached, 0 credits. The state's sha256 was identical after both runs.
- **Recompute:** `npm run metrics -- --date 2026-12-07 --recompute` printed `Reproduced.`
- **validate:all:** `content: 0 errors, 0 warnings.`
- **Changed files:** exactly the three allowed.

## Guards (09:41 Taipei)

- No `logs/.lock`, no `daily.ts` process.
- Main checkout: `git status --porcelain` empty, on `main`, at `ec64033a16c9e8bc2df60aab867abcc3a38060c8`.
- On mains power, 737 GiB free.
- No `p5-golive` branch on origin before the run.

## Commands and results

1. **Worktree.** `git fetch origin`, then `git worktree add -b p5-golive <WT> origin/main` (HEAD `ec64033 Merge pull
   request #6 from 8gara8/p4-site`). `/opt/homebrew/bin/npm ci` finished. npm warned that the esbuild and fsevents install
   scripts are not covered by `allowScripts`; nothing failed.
2. **Stored state before the run** (`content/state/pace-weekly.json` on `main`): schema 1, versions `ai_terms 2`,
   `journals 2`, `fields 1`, `updated 2026-12-04`, 621 weeks, sha256 `870ae4f1...b6b31a`. The worktree had no
   `cache/`, so the catch-up was a full build. No version differed, and the command did not ask for a collected pack, so
   I did not run `collect`.
3. **Catch-up**, `npm run backfill -- --pace --out content` (no `--refresh`). Output:
   ```
   Backfill 2026-12-07: 621 weeks, 2015-01-05 to 2026-11-23 (data to 2026-11-29).
   Pace: 621 weeks fetched or read from the cache (2484 requests, 0 cached, 13662 credits).
   Metrics 2026-12-07: Pace ok, data to 2026-11-29.
   Wrote 2 files to content.
   Backfill wrote 3 files to content.
   ```
   Exit 0. Start 09:42:40, end 10:24:51 Taipei.
4. **Second run**, the same command, 10:25:05 to 10:25:07:
   ```
   Pace: 621 weeks fetched or read from the cache (0 requests, 2484 cached, 0 credits).
   metrics/2026-12-07.json exists
   Backfill wrote 1 files to content.
   ```
   Exit 0. sha256 of `content/state/pace-weekly.json` after run 1 and after run 2:
   `dadf3feee55cac1780bbc7efa7c8c2cf967eecffd84f578c4a458f87930ad1db` both times.
5. **Recompute**, `npm run metrics -- --date 2026-12-07 --recompute`: `Reproduced.` and "C, D and the ledger counter
   were computed from the findings as they are now." Exit 0.
6. **validate:all:** `content: 0 errors, 0 warnings.` Exit 0.

## The state after the catch-up

- Versions `ai_terms 2`, `journals 2`, `fields 1` (unchanged), `updated 2026-12-07`, 621 weeks (2015-01-05 to
  2026-11-23), 8 of them provisional, data cutoff 2026-11-29.
- The cutoff is the same as the 2026-12-04 edition's: both dates fall in the week after the one ending Sunday 29 November,
  so no new week was added. The catch-up refreshed every week's counts.
- What moved against `main`:
  - every week's `fetched` date (2026-12-03 to 2026-12-07), so every week shows in the diff;
  - the leading-journal counts in 22 weeks (2015-03-02 to 2026-11-16). Over all weeks the AI-named papers stayed at 3,518
    and the papers counted went from 183,380 to 183,369;
  - the all-journals counts in every week, by small amounts, as OpenAlex's index has moved since 3 December;
  - no week changed between provisional and settled.

## The Pace sentence of 2026-12-07

Identical, word for word, to the 2026-12-04 edition's:

> The Pace: 4.3% of papers in leading journals named AI methods in the 13 weeks to 4 Oct. That is up from 0.6% in 2015 to
> 2019, and up from 3.6% a year earlier. Clearly above the pre-AI level in 3 of 7 fields. Too few cases to judge in 4.

Window 2026-07-06 to 2026-10-04, provisional from 2026-10-05; pooled leading share 4.34% (211 of 4,861), baseline 0.56%
(414 of 74,333), a year earlier 3.57% (158 of 4,421).

## git status --short before the commit

```
 M content/state/pace-weekly.json
?? content/metrics/2026-12-07.json
?? content/metrics/inputs/2026-12-07.json
```

These are the three allowed files, plus this report.

## What was committed

Only this report. The rebuilt state, the 2026-12-07 metrics file and its inputs manifest were **not** committed.

- **Why not:** the cutoff did not move (2026-11-29 both times), so there was nothing to catch up. The rebuild only moved
  counts by OpenAlex's drift. A refreshed state also needs a new Appendix D reference edition, and one paper of drift does
  not justify that.
- **How it showed:** with the refreshed state in place, `npm run check` (10:26 to 10:34) exited 1 on one test,
  `tests/reference.test.ts` D5 ("the baseline's tallies, A and B, are the stored weekly state summed over 2015-01-05 to
  2019-12-29"), which said `leading biology: expected { k: 117, n: 23346 } to deeply equal { k: 117, n: 23347 }`.
  Test Files: 1 failed, 147 passed (148). Tests: 1 failed, 15,490 passed, 4 skipped (15,495).
- **Where the rebuilt files are:** outside the repo on Kobol, kept for calibration. The numbers in this report are the
  record.
- **The record:**
  - sha256 of the refreshed state: `dadf3feee55cac1780bbc7efa7c8c2cf967eecffd84f578c4a458f87930ad1db`;
  - sha256 of the committed state on `main`, unchanged: `870ae4f166709e9c32aa71a34d540a4796f566e75c440f1051c0b61873a6b31a`;
  - leading-journal counts changed in 22 weeks (2015-03-02 to 2026-11-16);
  - papers counted in the leading journals went from 183,380 to 183,369, and AI-named papers stayed at 3,518;
  - the all-journals counts drifted by small amounts in all 621 weeks;
  - the baseline's leading biology papers went from 23,347 to 23,346 (AI-named 117 both);
  - the Pace sentence did not change (above).
