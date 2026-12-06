# K3c on Kobol: the timed dry run

Run on Kobol early on Sunday 6 December 2026, in the p3-pipeline worktree at d56fe36. Nothing of ours was running beforehand, there was no logs/.lock, and package-lock.json had not changed, so I did not run npm ci.

## Headline

PASS. `zsh scripts/daily.sh --dry-run` started at 03:10:32 Taipei and exited 0 at 03:13:48, after 3 min 16 s. It ended 71 minutes before the 04:25 hard stop and well clear of CyberTracker's 04:30 start. It made one agent attempt with one repair (WORDS), and the result was a valid partial (English-only) Sunday edition with a deep dive. It added no new findings. validate:all on the dry-run copy gave `logs/dry-run/2026-12-06: 0 errors, 0 warnings.` The agent printed no usage-limit message.

## Stage times (Taipei, from logs/2026-12-06.daily.log)

| Stage | Start | End | Length |
|---|---|---|---|
| Start, preflight (agent CLI 2.1.316 found, dry-run status written) | 03:10:33 | 03:10:34 | 1 s |
| Collect and rung watch (56 of 57 findings checked, 1 not reached, 3 proposals) | 03:10:34 | 03:12:34 | 2 min 0 s |
| Data-only edition written (6 files) | 03:12:35 | 03:12:35 | under 1 s |
| Agent attempt 1 (11 turns; tools Read 7, Grep 1, WebFetch 1, Write 1; fetches 1 of 40) | 03:12:35 | 03:13:40 | 65 s |
| Validate and snapshot (1 error: WORDS) | 03:13:40 | 03:13:41 | 1 s |
| Repair 1 | 03:13:41 | 03:13:48 | 7 s |
| Validate again (0 errors, 0 warnings), edition and status written, run ended | 03:13:48 | 03:13:48 | under 1 s |

runs.jsonl line: `"trigger":"dry_run","started":"2026-12-06T03:10:33+08:00","ended":"2026-12-06T03:13:48+08:00","outcome":"dry_run","edition":"partial","attempts":1,"repairs":1,"error_code":null,"duration_s":195`.

## The edition

- Format: Sunday deep dive on bio-2023-0007, the FDA's approval of Casgevy for sickle cell disease (8 December 2023, three years ago this week). The text states plainly that no AI was part of the work.
- Items: 0 new findings. Also noted: 2. Ideas and debate: 0. Sources: 3.
- Chat edition: 20 lines, 618 words (`wc -l`, `wc -w`), saved as K3c/chat.txt.
- logs/2026-12-06.context.json: 128669 bytes (not committed).

## Saved in docs/reports/p3-kobol/K3c/

- 2026-12-06.summary.md and 2026-12-06.daily.log
- chat.txt
- brief/briefs/2026-12-06.json. The find also matched metrics/2026-12-06.json, status/2026-12-06.json and metrics/inputs/2026-12-06.json, which are not the brief and are not saved.
- No findings folder, because the run added none (its findings folder holds the same 57 files as content/findings).

A grep of every saved file for `sk-ant`, `oauth` and `Bearer ` gave 0 matches.

## Surprising or worth a look

1. **The run did not wait for 03:15.** It started work at 03:10:33 and finished at 03:13:48, before the news window's end. That is by design: in scripts/daily.ts, windowWait returns 0 for a dry run, and the code comment there reads "A dry run never waits." So this run did not test the morning wait. A real scheduled run started at 03:10 would wait until 03:15.
2. **The trigger shows as "manual".** The first log line reads "(manual) (dry run)", because daily.sh adds `--trigger schedule` only when it gets no arguments. runs.jsonl records the trigger as dry_run.
3. **Crossref returned HTTP 429** at 03:12:34 on an `updates:` query, which is why the rung watch left 1 of 57 findings not reached.
4. **The AGU doi.org page returned HTTP 403** (10.1029/2026jd048095), and the snapshot fell back to Crossref's abstract.
5. **Stale feeds:** journal-jams, eurekalert, lab-meta-fair and lab-lila-sciences.

## Files created outside WT

- /Users/kobol/.unveiling/p2-scratch/k3c/: launch.sh (waits until 03:10:30, then starts daily.sh), launch.txt (start, pid, exit and end), run.out (daily.sh output), pid.
