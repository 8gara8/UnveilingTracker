# K1e-5 milestone (Kobol, 2026-12-03)

Worktree p2-feeds-ledger, pulled to 02671ce (it includes fda2d43, the counter-clock fix, and ec210a1). All runs were on the same Taipei date as K1e-4's first run. Only this file and K1e5-out/ are committed; nothing under content/, cache/ or logs/ is.

## 1. Second Pace backfill

```
npm run backfill -- --pace --out logs/k1e5/run2
```

- **First attempt, 22:30:27 +08:00, 2 s, exit 0.** It reported `Pace: 621 weeks fetched or read from the cache (0 requests, 2484 cached, 0 credits)` and then `metrics/2026-12-03.json exists`. It wrote only `state/pace-weekly.json`. By design, the backfill writes no metrics file while `content/metrics/D.json` exists, whatever `--out` names.
- **Second attempt.** I moved the first run's `content/metrics/` to `logs/k1e5/run1/metrics/` and copied `content/state/` to `logs/k1e5/run1/state/`, then reran the same command. It took 18 s (end 22:31:07 +08:00) and exited 0, with the same `0 requests, 2484 cached, 0 credits`. It printed `Metrics 2026-12-03: Pace ok, data to 2026-11-29` and wrote 3 files. After that I copied `content/metrics/` back from run1.
- **State hash.** `sha256(state/pace-weekly.json)` = `e698f89c909d5faca32a498d4cb03bec0a5c3711e28dce3cd69c0b9c6912f67f` in both run1 (pace-hash-1) and run2: **identical**.

### What differs between run1 and run2

`metrics/2026-12-03.json` has 14 differing leaves:

```
.computed_at: "2026-12-03T21:27:37+08:00" -> "2026-12-03T22:30:50+08:00"
.counters[1].value: null -> 298277
.counters[1].as_of: null -> "2026-12-03"
.counters[1].status: "missing" -> "ok"
.counters[3].value: null -> 21071
.counters[3].as_of: null -> "2026-12-03"
.counters[3].breakdown[0]: undefined -> {"key":"2025","value":19319}
.counters[3].breakdown[1]: undefined -> {"key":"2026","value":21071}
.counters[3].status: "missing" -> "ok"
.counters[4].value: null -> 287
.counters[4].as_of: null -> "2026-12-03"
.counters[4].breakdown[0]: undefined -> {"key":"2025","value":1276}
.counters[4].breakdown[1]: undefined -> {"key":"2026","value":287}
.counters[4].status: "missing" -> "ok"
```

`metrics/inputs/2026-12-03.json` has 9 differing leaves: `computed_at`, plus the new `requests` entries and `value` of counters[1], [3] and [4]. The counter readings are the only change apart from the timestamp. The Pace section is byte-for-byte the same.

### Counters in run2

| counter | value | status | as_of | requests |
|---|---|---|---|---|
| erdos_ai | 69 | ok | 2026-06-30 | 0 |
| mathlib_theorems | 298277 | ok | 2026-12-03 | 1 |
| ai_drugs | null | missing | null | 0 |
| pdb_structures | 21071 | ok | 2026-12-03 | 3 |
| ai_retractions | 287 | ok | 2026-12-03 | 1 |
| full_bibles | 20 | ok | 2025-08-01 | 0 |
| ancient_texts_ai | 0 | ok | 2026-12-02 | 0 |

Three of the four API counters that had no reading in run1 now have one; fda2d43 fixes the clock bug. ai_drugs still has none, because it reads ctgov (section 3).

## 2. Recompute and validate

```
npm run metrics -- --date 2026-12-03 --recompute
```

I ran this against run1's content in the worktree. Nothing is committed, so it used the working tree's state. Exit 0, **`Reproduced.`**

Then I copied run2's `state/pace-weekly.json`, `metrics/2026-12-03.json` and `metrics/inputs/2026-12-03.json` over the worktree's `content/`; the originals stay in `logs/k1e5/run1/`. `npm run validate:all` gave **`content: 0 errors, 0 warnings.`**

## 3. ctgov `schema` failure

`npm run sources:check -- --id ctgov --json` gives `FAIL`, `schema`, 1 request. The check's harness drops the reader's log (`log: () => {}`), so I called `checkFeeds({ id: "ctgov", deps: { log } })` from a scratch script, without changing any code. The reader's line:

```
ctgov: https://clinicaltrials.gov/api/v2/studies?filter.ids=NCT04280705&pageSize=1&fields=NCTId,OverallStatus,Phase did not parse: ClinicalTrials.gov: the answer is paged, so it is not the whole list
```

I then requested 3 NCT ids from config/ai-drugs.json with plain curl, with the user agent `UnveilingTracker/1.0`:

| request | HTTP | content-type | top-level keys | nextPageToken | studies |
|---|---|---|---|---|---|
| `filter.ids=NCT05154240,NCT05552755,NCT05938920&pageSize=3&fields=NCTId,OverallStatus,Phase` | 200 | application/json | studies, nextPageToken | present | 3 |
| same ids, `pageSize=4` | 200 | application/json | studies | absent | 3 |

The first 600 characters of the body with `pageSize=3`:

```
{"studies":[
{"protocolSection":{"identificationModule":{"nctId":"NCT05154240"},"statusModule":{"overallStatus":"COMPLETED"},"designModule":{"phases":["PHASE1"]}}},
{"protocolSection":{"identificationModule":{"nctId":"NCT05938920"},"statusModule":{"overallStatus":"COMPLETED"},"designModule":{"phases":["PHASE2"]}}},
{"protocolSection":{"identificationModule":{"nctId":"NCT05552755"},"statusModule":{"overallStatus":"RECRUITING"},"designModule":{"phases":["PHASE1","PHASE2"]}}}
],"nextPageToken":"ZVNj7o2Elu8o3lp9C929o7LumpOQJJxtbfas1fIdkA"}
```

The body with `pageSize=4` is the same 3 studies and has no `nextPageToken`.

**Cause.** ClinicalTrials.gov API v2 returns a `nextPageToken` whenever a page is full (studies == pageSize), even when no further study matches. `ctgovUrl` sets `pageSize` to exactly the number of ids asked. So every answer in which all the asked ids exist is full, carries a token, and `parseCtgov` rejects it as paged. ai_drugs therefore never gets a reading.

**Proposed fix (not made).**
1. In `ctgovUrl`, set `pageSize=${ncts.length + 1}`. That is at most 101 for a batch of 100, well under the API's limit of 1,000. With this, a token can only mean a real further page, so `parseCtgov`'s paged check stays as it is.
2. Add a reader test: a full page of n studies with a token at pageSize n, and n studies with no token at pageSize n + 1.
3. Update SPEC §4.13 (line 3151, "`pageSize` set to their number") and the note near line 3209 (`pageSize=100`) to say "their number plus one", with a §0.4 row.
