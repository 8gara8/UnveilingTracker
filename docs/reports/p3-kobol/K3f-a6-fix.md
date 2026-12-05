# K3f on Kobol: the A6 fix holds

Run on Kobol on Saturday 5 December 2026, 12:32 to 12:42 Taipei, in the p3-pipeline worktree at c119e8a ("Send a child's group a second SIGTERM after 200 ms, after Kobol found a forked sleep surviving the first"). `git status --short` was empty. package-lock.json did not change, so I did not run npm ci. No run of ours was going and there was no logs/.lock.

**Verdict: the fix holds. A6 "first init is the one judged" passed in 7 of 7 whole-file runs, in 242 to 457 ms (it had failed in 5 of 7 at about 10 s), and the full `npm run check` passed.**

## 1. tests/agent.test.ts, whole file, seven times

| Run | "A6: the first init is the one judged ..." | File totals |
|---|---|---|
| 1 | pass, 457 ms | 98 passed (98) |
| 2 | pass, 249 ms | 98 passed (98) |
| 3 | pass, 244 ms | 98 passed (98) |
| 4 | pass, 242 ms | 98 passed (98) |
| 5 | pass, 245 ms | 98 passed (98) |
| 6 | pass, 245 ms | 98 passed (98) |
| 7 | pass, 244 ms | 98 passed (98) |

The steady 242 to 249 ms is just over the 200 ms retry. That suggests the forked `sleep` still misses the first group SIGTERM in most whole-file runs, and the second one ends it. Before the fix those same runs took about 10 s, until the SIGKILL.

## 2. tests/run.test.ts, three times

| Run | T1: a stop sends SIGTERM again | T2: the timeout does the same | T3: a child that ignores both ends by SIGKILL | File totals |
|---|---|---|---|---|
| 1 | pass, 441 ms | pass, 610 ms | pass, 965 ms | 13 passed (13) |
| 2 | pass, 256 ms | pass, 612 ms | pass, 803 ms | 13 passed (13) |
| 3 | pass, 246 ms | pass, 613 ms | pass, 773 ms | 13 passed (13) |

## 3. Full `npm run check`, foreground, 12:33:27 to 12:41:20

Exit 0.

```
 Test Files  134 passed (134)
      Tests  14255 passed | 3 skipped (14258)
...
> tsx scripts/validate.ts --all

content: 0 errors, 0 warnings.
```

No test failed.

## Files created outside WT

- /Users/kobol/.unveiling/p2-scratch/k3e/k3f-check.txt (the full check output)
