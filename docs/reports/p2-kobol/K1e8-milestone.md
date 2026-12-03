# K1e-8 milestone: the Pace rebuilt with ai_terms version 2 (Kobol, 2026-12-04)

These are the runs in the p2-feeds-ledger worktree after `git pull --no-rebase` to 1bc8ab1 (`config/ai-terms.json` version 2, SPEC §0.4 row 351). I edited nothing under config/, content/, lib/, scripts/ or fixtures/. Every new file is in `docs/reports/p2-kobol/K1e8-out/`.

## Headline

- The rebuild is done. The **state hash is identical on two runs**: `870ae4f166709e9c32aa71a34d540a4796f566e75c440f1051c0b61873a6b31a`.
- The recompute gives `Reproduced.`, and `validate:all` gives 0 errors.
- **The new Pace sentence (D = 2026-12-04):** "The Pace: 4.3% of papers in leading journals named AI methods in the 13 weeks to 4 Oct. That is up from 0.6% in 2015 to 2019, and up from 3.6% a year earlier. Clearly above the pre-AI level in 3 of 7 fields. Too few cases to judge in 4."
- **The old sentence (v1, 2026-12-03)** read 4.7%, 0.8% and 4.0%.
- **One bug in the code** (section 6): the backfill's own metrics run left the four API counters stale. The second run read them.

## 1. The edition date D, and when each part ran

The relay came at 23:51 Taipei on 2026-12-03. A first run then would have crossed midnight, and the second run would have fallen on a different Taipei date. So I started just after 00:00, and **D = 2026-12-04**: data to 2026-11-29, the same cutoff as the 2026-12-03 edition.

| Step | Taipei time (+08:00) | Result |
|---|---|---|
| `npm run collect -- --date 2026-12-04` | 00:00:37 to 00:02:41 | exit 0. Pack: 32 candidates (11 to read closely) from 54 of 54 feeds. Stale: lab-meta-fair (newest 2026-07-27) and lab-lila-sciences (no date). |
| `npm run backfill -- --pace --out docs/reports/p2-kobol/K1e8-out` | 00:02:41 to 00:24:44 | exit 0. 621 weeks, 2015-01-05 to 2026-11-23. **1,260 requests, 1,224 cached, 12,438 credits.** No budget refusal. Wrote the state, `metrics/2026-12-04.json` and `metrics/inputs/2026-12-04.json`. |
| `npm run backfill -- --pace --out <scratch>/run2` | 00:25:17 to 00:25:35 | exit 0. 0 requests, 2,484 cached, 0 credits. |

- **Why there were cache hits.** The 1,224 hits are the denominator requests, which hold no AI phrase: the papers per week and per field. Those answers from K1e-4 are still valid, so only the AI-numerator requests were fetched again.
- **The cache.** I kept the old answers in `cache/openalex/` and deleted nothing. I did not use `--refresh`.

## 2. Credits

12,438 credits on this run (the 1,260 numerator requests), against 13,662 for the full fetch in K1e-4. The run made 0 requests beyond the Pace and needed no resume.

## 3. The state hash, twice

| Run | sha256 of `state/pace-weekly.json` |
|---|---|
| run 1 (K1e8-out) | `870ae4f166709e9c32aa71a34d540a4796f566e75c440f1051c0b61873a6b31a` |
| run 2 (from the cache) | `870ae4f166709e9c32aa71a34d540a4796f566e75c440f1051c0b61873a6b31a` |

**Identical.** The state's versions are `{"ai_terms":2,"journals":2,"fields":1}`, and `updated` is 2026-12-04. Run 2's metrics file is the same as run 1's apart from `computed_at` and the counters (section 6).

## 4. Recompute and validate:all

**The scratch copy.** I made it at `~/.unveiling/p2-scratch/k1e8/content`, outside the repo: a copy of the worktree's `content/`, with three changes:
- `metrics/2026-12-03.json` and `metrics/inputs/2026-12-03.json` deleted;
- K1e8-out's `metrics/2026-12-04.json` and `metrics/inputs/2026-12-04.json` added;
- `state/pace-weekly.json` replaced with the new state.

**The recompute.** I pointed the run at that copy with `UT_CONTENT_DIR`:

```
UT_CONTENT_DIR=<scratch>/content npm run metrics -- --date 2026-12-04 --recompute
Reproduced.
C, D and the ledger counter were computed from the findings as they are now.
```

**What the recompute read.** The copy is outside git, so no commit added the metrics file. The recompute therefore read the working tree's config, which is 1bc8ab1's `ai-terms.json` version 2 (the same files as the build), and the state as it lies in the copy. K1e-5 did the same, uncommitted. Once the cloud commits these files with 1bc8ab1's config, the recompute will read that commit's config, which is the same.

**validate:all:**

```
UT_CONTENT_DIR=<scratch>/content npx tsx scripts/validate.ts --all
/Users/kobol/.unveiling/p2-scratch/k1e8/content: 0 errors, 0 warnings.
```

**Must the old 2026-12-03 metrics be deleted?** validate:all does not require it. A second copy that kept the 2026-12-03 files beside the new state and the 2026-12-04 files also gave 0 errors, 0 warnings. But the recompute of the old edition then fails:

```
UT_CONTENT_DIR=<copy with 2026-12-03 kept> npm run metrics -- --date 2026-12-03 --recompute
Not reproduced: the weekly state differs from the answers in the cache at weeks[0].all.physics[0].
```

The old files were made with ai_terms version 1. So **delete or replace content/metrics/2026-12-03.json and its inputs** when the new state goes in.

**Run 2's metrics.** Run 2 has the counters read today (section 6). I copied its metrics into a second scratch copy and checked it the same way: `Reproduced.` and 0 errors, 0 warnings. Its files are in `K1e8-out/run2/metrics/`.

## 5. The reference files

```
UT_CONTENT_DIR=<scratch>/content npm run backfill -- --save-reference docs/reports/p2-kobol/K1e8-out/fixtures --edition 2026-12-04
Reference of 2026-12-04: 136 answers for 34 weeks, and pace-reference.json (known_differences the defaults of scripts/lib/reference.ts).
Wrote 138 files to docs/reports/p2-kobol/K1e8-out/fixtures.
```

This was offline. It wrote `fixtures/reference/pace-reference.json`, `fixtures/openalex/index.json` and the 136 answers. Nothing went into the real `fixtures/`.

**Why `UT_CONTENT_DIR`.** `--save-reference` reads the edition from the content folder, and the worktree's `content/` still holds the version 1 files.

## 6. The new figures beside the old

A is the share of papers in the leading journals; "all" is the share in all journals. The baseline is 2015-01-05 to 2019-12-23 (260 weeks). The newest 52 firm weeks are 2025-10-06 to 2026-09-28 in both states. The denominators are the same in both states, so only the AI counts changed.

**A, the leading journals:**

| Field | Baseline, old v1 | Baseline, new v2 | 52 firm weeks, old v1 | 52 firm weeks, new v2 |
|---|---|---|---|---|
| Mathematics | 1.73% (10/579) | 1.21% (7/579) | 5.71% (8/140) | 5.00% (7/140) |
| Physics | 0.88% (104/11881) | 0.68% (81/11881) | 2.10% (61/2900) | 1.38% (40/2900) |
| Chemistry and materials | 0.52% (68/13164) | 0.43% (57/13164) | 3.49% (136/3898) | 3.41% (133/3898) |
| Biology and medicine | 0.80% (187/23346) | 0.50% (117/23346) | 4.88% (237/4861) | 4.07% (198/4861) |
| Earth and climate | 0.82% (163/19825) | 0.60% (119/19825) | 6.94% (404/5823) | 6.53% (380/5823) |
| Social science | 1.05% (35/3321) | 0.57% (19/3321) | 5.01% (38/758) | 4.35% (33/758) |
| Theology and humanities | 0.95% (21/2216) | 0.63% (14/2216) | 0.80% (3/375) | 0.53% (2/375) |
| **Pooled** | **0.79% (588/74332)** | **0.56% (414/74332)** | **4.73% (887/18755)** | **4.23% (793/18755)** |

**All journals (B's population), for comparison:**

| Field | Baseline, old v1 | Baseline, new v2 | 52 firm weeks, old v1 | 52 firm weeks, new v2 |
|---|---|---|---|---|
| Mathematics | 0.81% | 0.52% | 3.89% | 2.93% |
| Physics | 1.01% | 0.72% | 6.73% | 5.59% |
| Chemistry and materials | 0.52% | 0.41% | 5.03% | 4.71% |
| Biology and medicine | 0.63% | 0.51% | 5.03% | 4.84% |
| Earth and climate | 1.23% | 0.94% | 7.56% | 7.21% |
| Social science | 0.51% | 0.31% | 5.88% | 5.55% |
| Theology and humanities | 0.17% | 0.13% | 2.37% | 2.24% |
| **Pooled** | **0.59%** | **0.43%** | **5.33%** | **5.04%** |

**How A moved.** The baseline fell more than the recent figure: pooled A went from 0.79% to 0.56% (down 29%) against 4.73% to 4.23% (down 11%). So the ratio of recent to baseline rose, from about 6.0 to about 7.6. That is what K1e-7 expected: the dropped phrases matched non-AI senses far more in 2015 to 2019. Recent physics lost the most, 2.10% to 1.38% (61 to 40 papers), as K1e-7 predicted for "neural network".

**The Pace sentence, from the new metrics file** (window 2026-07-06 to 2026-10-04):

> The Pace: 4.3% of papers in leading journals named AI methods in the 13 weeks to 4 Oct. That is up from 0.6% in 2015 to 2019, and up from 3.6% a year earlier. Clearly above the pre-AI level in 3 of 7 fields. Too few cases to judge in 4.

Pooled A in the window is 211/4866, 4.34% (80% interval 3.98% to 4.73%). The baseline is 414/74332, 0.56%; the year before is 158/4421, 3.57%. The verdicts are higher than the baseline and up on the year.

## 7. The size of K1e8-out

7.3 MB in 143 files:

| Part | Size |
|---|---|
| `state/` | 608 KB |
| `metrics/` (run 1) | 2.8 MB |
| `run2/metrics/` | 2.9 MB |
| `fixtures/` (138 files) | 1.1 MB |

## 8. Anything odd

1. **The backfill's metrics run read none of the four API counters.** Run 1 printed "its source gave no reading today" for mathlib_theorems, ai_drugs, pdb_structures and ai_retractions. It kept their 2026-12-03 readings as stale, and the manifest lists no request of D for them.
   - **The cause:** `runBackfill` passes the run's start time as `now` to `runMetrics` (scripts/backfill.ts, the `runMetrics({ … now, … })` call). Since `o.now` is set, `runMetrics` keeps the counters' clock fixed at that start (scripts/metrics.ts, the `readApiCounters(… o.now === undefined ? () => Date.now() : () => now.getTime() …)` line). The 240 s budget therefore ends at 00:06:41. `fetchFeed` measures that deadline on the real clock, which was 00:24, so no request went out.
   - **fda2d43 fixed the plain `metrics` run, not the backfill's.** This is the same failure as K1e-4's, on the path a test's fixed clock was meant to keep.
   - **Run 2 reads them fine,** because it took 18 s: mathlib 298,277, ai_drugs 4, pdb 21,071 and retractions 287, all ok and dated 2026-12-04.
   - **A suggested fix for the cloud:** let the backfill pass no `now` for the counters, or pass a separate counter clock.
   - **Which files to use.** Run 1's metrics are the build the relay asked for. Run 2's (`K1e8-out/run2/metrics/`) have the same Pace and the counters read today; both reproduce and validate. I'd take run 2's into `content/`.
2. **Nothing else stood out.** The run had no budget refusal.
