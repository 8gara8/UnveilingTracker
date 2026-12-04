# K1e-4 milestone (Kobol, 2026-12-03)

Run on Kobol in the p2-feeds-ledger worktree. Nothing under content/ or cache/ is committed; the backfill's files stay in the working tree.

## 1. sources:check (21:21–21:24 +08:00)

56 of 61 entries ok; 0 priority-1 problems. The entries that were not OK:

```
id                              state   status    bytes     items  newest                     fresh       time     problem
journal-jams                    FAIL    http_403  0         0      -                          -           0.4 s    Failed: http_403.
lab-meta-fair                   STALE   ok        202245    5      2026-07-27T00:00:00.000Z   no (129 d)  1.9 s    Stale: newest item 2026-07-27.
lab-lila-sciences               NODATE  ok        423168    5      -                          -           0.4 s    Stale: no readable dates.
ctgov                           FAIL    schema    0         0      -                          -           0.4 s    Failed: schema.
erdos                           FAIL    http_502  0         0      -                          -           4.3 s    Failed: http_502.
naer-terms                      SKIP    -         0         0      -                          -           -        -
56 of 61 entries ok; 0 priority-1 problems.
```

Six arXiv feeds (astro-ph, cond-mat, quant-ph, q-bio, physics.chem-ph, stat.ML) used the fallback URL; each was ok and fresh.

## 2. collect --date 2026-12-03

- Pack: 31 candidates, 10 to read closely, from 53 of 54 feeds.
- Failed: journal-jams (http_403). Stale: journal-language (no date), eurekalert (no date), lab-meta-fair (newest 2026-07-27), lab-lila-sciences (no date).
- Ranked 602, kept 31; cut 571 (all `field_full`: biology 464, physics 80, mathematics 27); merged 38 (arxiv 33, doi 3, title 2); 18 with no field; 0 dropped.
- Kept by feed: arxiv-math 10/642, arxiv-physics 6/330, pubmed 8/945, crossref-journals 4/337, arxiv-astro-ph 2/140, arxiv-cond-mat 1/137.
- injection_like: **none**. 0 hits over 658 titles and pack abstracts; the pack's injection_flags is 0.

## 3. backfill --pace --out content

- Ran once: 21:27:36 to 22:09:49 +08:00 (2,533 s), exit 0. There was no budget refusal.
- 621 weeks, 2015-01-05 to 2026-11-23 (data to 2026-11-29); 2,484 requests, 0 cached, 13,662 credits.
- Metrics 2026-12-03: Pace ok. It wrote content/state/pace-weekly.json, content/metrics/2026-12-03.json and content/metrics/inputs/2026-12-03.json.
- shasum -a 256 of content/state/pace-weekly.json: `e698f89c909d5faca32a498d4cb03bec0a5c3711e28dce3cd69c0b9c6912f67f`, saved to p2-scratch/pace-hash-1.
- `npm run validate:all` on the result: 0 errors, 0 warnings.

## Contradicts the spec

1. **The four API counters got no reading, with zero requests made.** mathlib_theorems, ai_drugs, pdb_structures and ai_retractions have value null and `requests: []` in the manifest. The run loaded the code before fda2d43 (PR #3 review round 1), so the counters' 240 s budget started at the backfill's fixed clock (21:27) and had expired when they were read about 42 minutes later. This is PR #3's first P1 comment, seen in a live run; fda2d43 fixes it. The ledger counters (erdos_ai 69, full_bibles 20, ancient_texts_ai 0) are unaffected.
2. **ctgov fails with `schema`** in sources:check. The cause is not diagnosed in this step.
3. **erdos http_502 and journal-jams http_403** are source-side failures; neither was worked around.
