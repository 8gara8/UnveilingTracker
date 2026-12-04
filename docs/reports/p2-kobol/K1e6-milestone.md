# K1e-6 milestone (Kobol, 2026-12-03)

Worktree p2-feeds-ledger, pulled to e2b3d17 (ctgov asks for `pageSize` one more than its ids). Before the pull, I moved the untracked content/state and content/metrics, which were run2's files, to logs/k1e6/prepull/. After the pull, all three committed files were byte-identical to them. Only this file and K1e6-out/ are committed.

## 1. ctgov

```
npm run sources:check -- --id ctgov
```

```
id     state  status  bytes  items  newest  fresh  time   problem
ctgov  OK     ok      166    1      -       -      0.4 s  -
1 of 1 entries ok; 0 priority-1 problems.
```

ctgov now reads ok.

## 2. Third Pace backfill (from cache)

```
mv content/metrics logs/k1e6/before/metrics
npm run backfill -- --pace --out logs/k1e6/run3
cp -Rp logs/k1e6/before/metrics content/metrics   # restored; git status clean afterwards
```

- It ran from 22:38:16 to 22:38:34 +08:00 (18 s) and exited 0.
- `Pace: 621 weeks fetched or read from the cache (0 requests, 2484 cached, 0 credits)`. **0 requests, 0 credits.**
- `sha256(state/pace-weekly.json)` = `e698f89c909d5faca32a498d4cb03bec0a5c3711e28dce3cd69c0b9c6912f67f`, **unchanged** from runs 1 and 2.
- Metrics 2026-12-03: Pace ok, data to 2026-11-29. Every counter has a reading.

| counter | value | status | as_of | requests |
|---|---|---|---|---|
| erdos_ai | 69 | ok | 2026-06-30 | 0 |
| mathlib_theorems | 298277 | ok | 2026-12-03 | 1 |
| ai_drugs | 4 | ok | 2026-12-03 | 1 |
| pdb_structures | 21071 | ok | 2026-12-03 | 3 |
| ai_retractions | 287 | ok | 2026-12-03 | 1 |
| full_bibles | 20 | ok | 2025-08-01 | 0 |
| ancient_texts_ai | 0 | ok | 2026-12-02 | 0 |

**ai_drugs.** It made one request for all 9 NCT ids of config/ai-drugs.json, with `pageSize=10`:

```
https://clinicaltrials.gov/api/v2/studies?filter.ids=NCT05154240,NCT05552755,NCT05938920,NCT05975983,NCT06005974,NCT06012578,NCT06566079,NCT07265570,NCT07687459&pageSize=10&fields=NCTId,OverallStatus,Phase
```

It read value 4, with breakdown phase 1: 1, phase 2: 2, phase 3: 1, approved: 0, and source_url https://clinicaltrials.gov/.

### What differs from the committed run2 files (content/)

```
== metrics/2026-12-03.json: 8 differing leaves
.computed_at: "2026-12-03T22:30:50+08:00" -> "2026-12-03T22:38:17+08:00"
.counters[2].value: null -> 4
.counters[2].as_of: null -> "2026-12-03"
.counters[2].breakdown[0]: undefined -> {"key":"1","value":1}
.counters[2].breakdown[1]: undefined -> {"key":"2","value":2}
.counters[2].breakdown[2]: undefined -> {"key":"3","value":1}
.counters[2].breakdown[3]: undefined -> {"key":"approved","value":0}
.counters[2].status: "missing" -> "ok"
== metrics/inputs/2026-12-03.json: 10 differing leaves
.computed_at: "2026-12-03T22:30:50+08:00" -> "2026-12-03T22:38:17+08:00"
.counters[1].requests[0].fetched_at: "2026-12-03T22:30:50+08:00" -> "2026-12-03T22:38:17+08:00"
.counters[2].value: null -> 4
.counters[3].requests[0].fetched_at: "2026-12-03T22:30:50+08:00" -> "2026-12-03T22:38:17+08:00"
.counters[3].requests[0].sha256: "980f57d918f1e7305f36204454e47c7ca2d61978affed4e8ae8505564fbeb401" -> "5b3ecb1cf572aa5c2d718acdcb0460660cee10d2654dabd0801a57ca87f07972"
.counters[3].requests[1].fetched_at: "2026-12-03T22:30:50+08:00" -> "2026-12-03T22:38:17+08:00"
.counters[3].requests[1].sha256: "6ddc64a818cbb0c63228b31e9dfce72ef6c57162b701e07313f391c8ecf64fe4" -> "17cbc64529592e25cc9e63e2fae2d999c8e2669f7740484411f9b9513d50ca62"
.counters[3].requests[2].fetched_at: "2026-12-03T22:30:50+08:00" -> "2026-12-03T22:38:17+08:00"
.counters[4].requests[0].fetched_at: "2026-12-03T22:30:50+08:00" -> "2026-12-03T22:38:17+08:00"
```

(The tenth leaf of inputs/D.json, `.counters[2].requests[0]`, is ai_drugs' new request; its URL is shown above.)

The `metrics/D.json` diff is computed_at plus ai_drugs, which went from missing to ok. In `inputs/D.json`, besides computed_at and ai_drugs' new request, the other counters' fetched_at stamps changed. The two RCSB search bodies have new sha256 values, although they return the same counts (21,071; 2025: 19,319).
