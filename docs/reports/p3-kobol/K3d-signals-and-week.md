# K3d on Kobol: stop tests on the fixed daily.sh, and a whole dry-run week

Run on Kobol on Saturday 5 December 2026, 11:31 to 11:57 Taipei, in the p3-pipeline worktree at 75f0e33 ("Start Node itself from daily.sh so a SIGHUP to the command's pid reaches the run..."). package-lock.json did not change since eceb0a6, so npm ci was not run.

## Headline

| Part | Result |
|---|---|
| 0. Pull and clear | PASS. On 75f0e33; daily.sh ends with the two expected lines; no run of ours, no lock; dry-run folders 2026-11-2x and tree removed. |
| A. Stop tests | PASS. TERM 143, HUP 129, INT 130. Nothing left over, no lock, every time. The K3b HUP orphan is fixed. |
| A. Sleep guard on a normal run | PASS. caffeinate -i -w was present during the 11-23 run and gone after it exited. |
| B. Eight dry runs in date order | PASS. All eight exited 0, one attempt each. 4 new findings across the week. |
| B. validate:all on the tree | PASS. `logs/dry-run/tree: 0 errors, 0 warnings.` |
| B. Monday 11-30 | PASS. Week holds 4 new findings (5 counting an older finding first briefed in Sunday's deep dive). Big picture 299 words. `remarkable` is set. |

The agent printed no usage-limit message in any run.

## Part 0

- `git log --oneline -1`: `75f0e33 Start Node itself from daily.sh so a SIGHUP to the command's pid reaches the run, after Kobol's stop test left an orphan`
- Last lines of scripts/daily.sh:

```
/usr/bin/caffeinate -i -w $$ </dev/null >/dev/null 2>&1 &!
exec /opt/homebrew/bin/node --import tsx scripts/daily.ts "$@"
```

- `pgrep -fl daily.ts`: nothing. logs/.lock: absent.
- Removed: logs/dry-run/2026-11-22, -23, -24, -26, -27, -29 and logs/dry-run/tree. logs/dry-run/2026-11-30 (from K3b) is not matched by `2026-11-2[0-9]` and was left; a dry run replaces its own dated copy at the start (freshCopy), so the 11-30 run below did not use it.

## Part A: stop tests

Each run was started from WT with `zsh scripts/daily.sh --dry-run --no-deadline --date D [--simulate-failure] > /tmp/k3d-stop-<sig>.out 2>&1 &`, one at a time.

Before the signal in test (a), pid 51441:

```
  PID  PPID COMMAND
51441 51439 /opt/homebrew/bin/node --import tsx scripts/daily.ts --dry-run --no-deadline --date 2026-11-20
```

caffeinate lines naming that pid:

```
51444 /usr/bin/caffeinate -i -w 51441
```

`pmset -g assertions | grep -i -B1 -A1 caffeinate`:

```
Listed by owning process:
   pid 51444(caffeinate): [0x001efb7100019718] 00:00:02 PreventUserIdleSystemSleep named: "caffeinate command-line tool"
	Details: caffeinate asserting on behalf of Process ID 51441
	Created for PID: 51441.
	Localized=THE CAFFEINATE TOOL IS PREVENTING SLEEP.
   pid 26277(Claude): [0x001c2b77000199b8] 51:11:55 NoIdleSleepAssertion named: "Electron"
```

(The last line is the Claude app's own assertion, caught by `-A1`; not ours.)

| Signal | Date | Stage at signal | Signal time | Exit | Left over | Lock | Verdict |
|---|---|---|---|---|---|---|---|
| TERM | 2026-11-20 | agent (claude CLI seen after about 104 s) | 11:33:55 | 143 (about 1 s) | none | none | PASS |
| HUP | 2026-11-21, --simulate-failure | collect, 5 s in | 11:34:08 | 129 (about 1 s) | none | none | PASS |
| INT | 2026-11-22, --simulate-failure | collect, 5 s in | 11:34:21 | 130 (about 1 s) | none | none | PASS |

"Left over" means `pgrep -fl 'scripts/daily.ts|\.unveiling/cli'` was empty and no `caffeinate -i -w <pid>` remained for that run's pid. No run finished before its signal. No stopped run wrote a runs.jsonl line: the last line after all three was still the K3b 11-26 forced-failure line, as SPEC 8.2 says for a stopped run.

Last lines of each .out file:

TERM (2026-11-20):

```
11:32:09 Unveiling Tracker daily run for 2026-11-20 (manual) (dry run); Pace data to 2026-11-15; hard stop 12:47; retry cutoff 12:12.
11:32:10 Dry run: the branch and uncommitted files were left as they were.
11:32:10 Agent CLI 2.1.316 (Claude Code).
11:32:10 Dry run: status: 2026-11-20 · run 20261205-113209 started (1 files in logs/dry-run/2026-11-20).
11:33:54 rung watch: 57 of 57 findings checked, 0 script changes, 3 proposals.
11:33:55 Dry run: data-only: 2026-11-20 (6 files in logs/dry-run/2026-11-20).
```

HUP (2026-11-21):

```
11:34:03 Unveiling Tracker daily run for 2026-11-21 (manual) (dry run); Pace data to 2026-11-15; hard stop 12:49; retry cutoff 12:14.
11:34:04 Dry run: the branch and uncommitted files were left as they were.
11:34:04 Agent CLI 2.1.316 (Claude Code).
11:34:04 Dry run: status: 2026-11-21 · run 20261205-113403 started (1 files in logs/dry-run/2026-11-21).
```

INT (2026-11-22):

```
11:34:16 Unveiling Tracker daily run for 2026-11-22 (manual) (dry run); Pace data to 2026-11-15; hard stop 12:49; retry cutoff 12:14.
11:34:17 Dry run: the branch and uncommitted files were left as they were.
11:34:17 Agent CLI 2.1.316 (Claude Code).
11:34:17 Dry run: status: 2026-11-22 · run 20261205-113416 started (1 files in logs/dry-run/2026-11-22).
```

### Sleep guard on a normal run

During the 11-23 run, 8 s in:

```
51820 /usr/bin/caffeinate -i -w 51818
51818 /opt/homebrew/bin/node --import tsx scripts/daily.ts --dry-run --no-deadline --date 2026-11-23
```

After it exited (exit 0), `pgrep -x caffeinate` listed no process at all, so caffeinate 51820 was gone.

## Part B: one whole week in date order

`cp -R content logs/dry-run/tree` (57 findings), then each date run on its own with `UT_CONTENT_DIR=logs/dry-run/tree PATH=/opt/homebrew/bin:$PATH zsh scripts/daily.sh --dry-run --no-deadline --date D`, and after exit 0 `cp -R logs/dry-run/D/. logs/dry-run/tree/`. "Findings added" counts files in logs/dry-run/D/findings that were not in the tree before that run and are not in content/findings.

| Date | Exit | Start | End | Duration | Attempts, repairs | Findings added | Chat lines, words |
|---|---|---|---|---|---|---|---|
| 11-23 Mon | 0 | 11:34:55 | 11:36:30 | 96 s | 1, 0 | 0 | 11, 239 |
| 11-24 Tue | 0 | 11:36:44 | 11:38:32 | 108 s | 1, 0 | 0 | 7, 129 |
| 11-25 Wed | 0 | 11:38:41 | 11:41:21 | 160 s | 1, 1 | 1 (hum-2026-0001) | 16, 434 |
| 11-26 Thu | 0 | 11:41:29 | 11:45:02 | 213 s | 1, 1 | 2 (chem-2026-0003, earth-2026-0002) | 17, 455 |
| 11-27 Fri | 0 | 11:45:08 | 11:48:41 | 213 s | 1, 1 | 1 (bio-2026-0004) | 16, 412 |
| 11-28 Sat | 0 | 11:48:49 | 11:50:25 | 96 s | 1, 0 | 0 | 7, 125 |
| 11-29 Sun, deep dive | 0 | 11:50:32 | 11:53:05 | 153 s | 1, 1 | 0 | 19, 616 |
| 11-30 Mon, review | 0 | 11:53:10 | 11:56:05 | 175 s | 1, 1 | 0 | 20, 490 |

Every run's edition was `partial` (English-only, "Chinese not run"), outcome `dry_run`, error_code null.

logs/D.context.json sizes (not committed): 11-23 90313, 11-24 89308, 11-25 95559, 11-26 103070, 11-27 100437, 11-28 91962, 11-29 137942, 11-30 65397 bytes.

Saved per date in docs/reports/p3-kobol/K3d/D/: D.summary.md, D.daily.log, chat.txt, brief/briefs/D.json, and findings/ for the new findings. A grep of every saved file for `sk-ant`, `oauth` and `Bearer ` gives 0 matches.

validate:all on the tree:

```
> unveilingtracker@0.1.0 validate:all
> tsx scripts/validate.ts --all

logs/dry-run/tree: 0 errors, 0 warnings.
```

logs/dry-run/tree is left in place for P4 (61 findings).

## Monday 11-30

- **Findings in the week 11-23 to 11-29:** counted by `first_brief` in the tree's findings files. 5 have a first_brief in that range: hum-2026-0001 (11-25), chem-2026-0003 and earth-2026-0002 (11-26), bio-2026-0004 (11-27), and bio-2020-0004 (11-29). The first four are new this week. bio-2020-0004 (AlphaFold2 at CASP14) is an older finding from content/ that got its first brief in Sunday's deep dive. The review itself says "Four findings made the record this week".
- **Big picture:** 299 words, counted as `wc -w` of `review.big_picture.en` in logs/dry-run/tree/briefs/2026-11-30.json, printed with node and piped to wc. Inside 270 to 330.
- **remarkable:** set: `finding_id` hum-2026-0001, with an English note; its `zh` is null, as for the whole English-only edition.
- **Chat edition as printed** (docs/reports/p3-kobol/K3d/2026-11-30/chat.txt):

```
**Unveiling Tracker 2026-11-30 · dry run (partial edition, English-only)**
The Pace: 4.4% of papers in leading journals named AI methods in the 13 weeks to 27 Sep. That is up from 0.6% in 2015 to 2019, and up from 3.8% a year earlier. Clearly above the pre-AI level in 3 of 7 fields. Too few cases to judge in 4.
Nothing this Monday cleared the bar for a full finding. Two new papers are listed under Also noted, each with its journal record.
No new findings today.
**The week in review**
Four findings made the record this week, one each in the humanities, earth science, chemistry and biology. They show AI doing quite different jobs. They also show how unevenly the evidence has matured.
In the humanities, two teams read first letters in both halves of a buried scroll. That finding sits at Checked. Two teams reaching a result is the kind of cross-check the ladder values most, because one group's mistake is harder to miss.
In chemistry, a machine learning model simulated how a free electron reacts in water. That finding is also Checked. Here the model works as a simulation tool, which is a quieter role than proposing new ideas.
In biology, AI designed working proteins that speed up chemical reactions, starting from goals set at the level of atoms. That finding is Checked too.
In earth science, a satellite AI tool was reported to help stop methane leaks at six sites. That one is only a preprint, a paper not yet peer reviewed, so it stays Notable at most and is not counted.
Checked rests on peer review, which is a real check but not an outside repeat. None of these findings has reached Confirmed, where a different team reproduces the work. The week therefore adds results more than it adds certainty.
The week held no setback and no finding that fell, so the evidence against the hope of faster discovery is thin here. That is not proof that the hope is met. Four findings are a small sample, and a single week cannot show a trend.
Watch next for the methane preprint to pass peer review, and for other labs to test the designed proteins. Either step would move a finding up the ladder. Until then, treat this week's results as checked once, not yet repeated.
Most remarkable: Two teams read first letters in both halves of a buried scroll · Two teams each read first letters from a buried scroll. An independent cross-check this early is rare, and it is what the ladder rewards. https://unveilingtracker.vercel.app/findings/hum-2026-0001
Strongest evidence against: None found this week.
Charts: https://unveilingtracker.vercel.app/brief/2026-11-30#review
Ideas and debate (0) · Also noted (2): https://unveilingtracker.vercel.app/brief/2026-11-30
Dry run: nothing was published; files in logs/dry-run/2026-11-30/
Notes: feeds stale: journal-nature, journal-science, journal-prl, journal-nature-physics, journal-nature-materials and 8 more
Run 11:53–11:56 · data-only 11:54 · 1 attempt, 1 repair · Chinese not run · 2 sources · Pace data to 22 Nov
```

## Surprising or worth a look

1. **The review says "Four findings" and then that the methane one "is not counted".** It counts four in the opening, then says the preprint is Notable at most and not counted. A reader may take that as three counted findings. Worth a wording check.
2. **Every edition is partial and English-only ("Chinese not run").** Same as in K3b; I assume the dry run skips the Chinese pass by design, but I did not check the spec.
3. **The Monday 11-23 brief also has a week in review**, stating the record is empty for the week before. That is correct for a fresh copy of content/, just noting it.
4. **In the TERM test the log shows "Dry run: data-only: 2026-11-20 (6 files...)" at 11:33:55**, the same second as the signal. It looks like the normal data-only fallback written before the agent pass, not something the stop handler wrote. No runs.jsonl line was written.
5. **Feed and fetch notes:** stale-feed notes on every date (the dry-run dates are in the past); Retraction Watch not fetched on 11-23 and 11-30; several doi.org snapshots returned HTTP 403 (ACS, PNAS, AGU, Science) on 11-26 and 11-27; one Crossref `updates:` fetch failed on 11-28.

6. **`npm run check` before the push failed on one test**, tests/agent.test.ts "A6: the first init is the one judged: a breach there stops the call even if a clean init follows": `expected 10223 to be less than 8000` (14251 passed, 1 failed, 3 skipped). Run on its own twice it failed the same way (10242 and 10060 ms), so it is not a one-off. The same check passed at 11:22 today on eceb0a6, and scripts/lib/agent.ts, scripts/lib/run.ts and tests/agent.test.ts did not change since then (only SPEC.md, two docs, scripts/daily.sh and tests/daily.test.ts did). About 10 s is the kill grace, so the group SIGTERM to the fake CLI (sh plus `sleep 20`) seems not to end it and only the SIGKILL does. A plain node test of the same detached spawn and group SIGTERM ended in 0.5 s, so I could not reproduce it outside vitest. I did not change code. This commit adds only report files, so it cannot affect that test.

## Files created outside WT

- /tmp/k3d-stop-TERM.out, /tmp/k3d-stop-HUP.out, /tmp/k3d-stop-INT.out
- /Users/kobol/.unveiling/p2-scratch/k3d/: stop.sh, day.sh, fake.sh (helpers), day-2026-11-23.txt, pre-2026-11-2x.txt and pre-2026-11-30.txt (tree findings lists before each run), run-2026-11-2x.out and run-2026-11-30.out (daily.sh output).

Inside WT but gitignored and not committed: logs/2026-11-20 to 11-30 run files, logs/dry-run/2026-11-20 to 11-30, logs/dry-run/tree, and the runs.jsonl lines for the eight runs.
