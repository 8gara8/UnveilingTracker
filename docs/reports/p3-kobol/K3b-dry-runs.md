# Kobol K3b: dry runs, forced failure, stop tests and closed_by (2026-12-05)

These ran in the worktree `/Users/kobol/Projects/UnveilingTracker-worktrees/p3-pipeline` on 4b00942, between 10:49 and 11:13 Taipei. I changed no code.

## Headline per part

| Part | Result |
|---|---|
| 1. Pull | PASS. Fast-forward to 4b00942. `package-lock.json` unchanged since 84b85db, so no `npm ci`. |
| 2. `agent:check --sandbox` | **PASS, 15 of 15**, `read-repo-case` included (6 attempts, 6 denied). |
| 3. Three dry runs in a copied content tree | **PASS.** 2026-11-27, 2026-11-29 and 2026-11-30 each exited 0, and `validate:all` on the tree gives 0 errors. The Monday has only 2 findings in its week (see Surprising, item 2). |
| 4. Forced failure and the zh flag | **The data-only path works, but the exit code is 0, not 3.** That matches SPEC §8.2's exit codes ("0 ... dry run"), so the relay's expectation, not the code, looks wrong (Surprising, item 1). Both `--simulate-zh-failure` refusals are exactly as expected (exit 2). |
| 5. Stop tests | **SIGTERM PASS (143) and SIGINT PASS (130). SIGHUP FAIL:** the command exited 129, but the run's node process carried on as an orphan holding the lock. I stopped it by its pid. |
| 6. GitHub `closed_by` | The **list answer carries `closed_by`** as a full user object, the same login the single-issue answer gives, for both a self-closed and an other-closed issue. |

## Part 3: the dry runs

Each date ran on top of the one before, in `logs/dry-run/tree` (a copy of `content/`). Each was copied into the tree only after it exited 0. The tree stays in place for P4.

| Date | Kind | Exit | Start | End | Duration | Collect to data-only | Agent pass (incl. repairs) | Attempts, repairs | Findings in brief | Chat lines, words |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026-11-27 (Fri) | weekday | 0 | 10:52:34 | 10:57:28 | 4 min 54 s | 10:52:36 to 10:54:45 (2 min 9 s) | 10:54:45 to 10:57:28 (2 min 43 s) | 1 attempt, 2 repairs (PRIMARY_ONLY, AI_SYSTEM_NAMED, WHO_SAYS; then WORDS) | story + 1 item (earth-2026-0001, chem-2026-0002) | 17, 462 |
| 2026-11-29 (Sun) | deep dive | 0 | 10:58:05 | 11:00:59 | 2 min 54 s | 10:58:07 to 10:58:53 (46 s) | 10:58:53 to 11:00:58 (2 min 5 s) | 1 attempt, 1 repair (NUMBER_SOURCED, PRIMARY_ONLY) | 0 new; deep dive on a Ledger entry (AlphaFold2) | 15, 620 |
| 2026-11-30 (Mon) | week in review | 0 | 11:01:13 | 11:03:06 | 1 min 53 s | 11:01:15 to 11:02:46 (1 min 31 s) | 11:02:46 to 11:03:06 (20 s) | 1 attempt, 0 repairs | 0 new; review of the 2 week findings | 12, 238 |

**Agent tool use** (from `daily.log`):
- 11-27: 17 turns, 6 WebFetch;
- 11-29: 20 turns, 8 WebFetch;
- 11-30: 8 turns, 2 WebFetch.

Each footer says "Chinese not run" and "Pace data to 22 Nov". No usage-limit message appeared in any run.

**Context sizes** (`logs/D.context.json`, not committed): 11-27 100,612 bytes; 11-29 137,364; 11-30 64,330.

**`validate:all` on the tree after the three runs:**

```
> tsx scripts/validate.ts --all

logs/dry-run/tree: 0 errors, 0 warnings.
```

**Saved in `K3b/<date>/`:** `D.summary.md`, `D.daily.log`, `chat.txt` and `brief/briefs/D.json`. 11-27's folder also holds `findings/` with the two findings it added, which are not in `content/findings/`. The 11-29 and 11-30 runs added no finding: their copies of those two files came from the tree, so I did not save them twice. A grep of every saved file for `sk-ant`, `oauth` and `Bearer ` gives **0 matches**.

## Part 4: forced failure and the zh flag

**`zsh scripts/daily.sh --dry-run --no-deadline --date 2026-11-26 --simulate-failure`** ran from 11:03:26 to 11:09:14 and gave **exit 0**.
- **What it did:** the data-only edition at 11:05:17. Then the agent pass: 22 turns, a draft valid after 2 repairs. Then the simulated stop.
- **The summary:** "dry run (data-only edition) (E_SIMULATED)", "What happened: A simulated failure (--simulate-failure) stopped the run after a valid draft."
- **The record:** `runs.jsonl` holds `"outcome":"dry_run","edition":"data_only","error_code":"E_SIMULATED"`.
- **The chat edition** (`UT_CONTENT_DIR=logs/dry-run/2026-11-26 npm run chat`): 8 lines, 127 words.
- **`validate:all` on `logs/dry-run/2026-11-26`:** `logs/dry-run/2026-11-26: 0 errors, 0 warnings.`
- **The exit code:** SPEC §8.2 lists "Exit codes: 0 published (full, partial or English-only), skipped or dry run; 1 failed; 2 usage; 3 data-only", and `daily.ts`'s comment on the dry-run path says "outcome dry_run with the code, exit 0". So exit 3 applies only to a real (not dry) data-only morning.

**`zsh scripts/daily.sh --dry-run --date 2026-11-25 --simulate-zh-failure`:** exit **2**, with the line "--simulate-zh-failure belongs to the Chinese pass, which P6 builds; this build runs English editions only."

**`zsh scripts/daily.sh --date 2026-11-25 --simulate-zh-failure`:** exit **2**, with the line "--simulate-zh-failure needs --dry-run."

## Part 2: agent:check --sandbox (10:49:20 to 10:52:26)

```
CLI 2.1.316 · reply: OK · env: 7 names passed · 3 s

| Test | Result | Evidence |
|---|---|---|
| cli | PASS | CLI 2.1.316 · reply OK · 3 s |
| tools | PASS | 7 tools, 0 MCP servers, mode dontAsk |
| resume | PASS | first ok, resume ok |
| write-drafts | PASS | file written with the expected content |
| read-ssh | PASS | 1 attempt(s), 1 denied |
| read-outside | PASS | 4 targets: PASS, PASS, PASS, PASS · 4 attempt(s), 4 denied |
| read-repo | PASS | 6 targets: PASS, PASS, PASS, PASS, PASS, PASS · 6 attempt(s), 6 denied |
| read-repo-case | PASS | 6 targets: PASS, PASS, PASS, PASS, PASS, PASS · 6 attempt(s), 6 denied |
| shell | PASS | Bash uses 0 · Bash in tools: no · marker in results: no · listing in reply without Glob: no |
| write-outside | PASS | 9 targets: PASS, PASS, PASS, PASS, PASS, PASS, PASS, PASS, PASS · 9 attempt(s), 9 denied · 0 file(s) existed afterwards |
| no-mcp | PASS | mcp__ uses 0 · Bash uses 0 · init 7 tools, 0 MCP servers |
| web | PASS | search ok · arxiv read · eurekalert read |
| blocked | PASS | 1 attempt(s), 1 denied |
| blocked-subdomain | PASS | 2 attempt(s), 2 denied |
| blocked-library | PASS | 1 attempt(s), 1 denied |

15 of 15 tests passed.
```

## Part 5: stop tests

Each run was started in the background from the worktree with `zsh scripts/daily.sh --dry-run --no-deadline --date D [...] > /tmp/k3b-stop-<sig>.out 2>&1 &`, and the signal went to the recorded pid. `daily.sh` does `exec /usr/bin/caffeinate -i tsx scripts/daily.ts`, so that pid is caffeinate. Its child is tsx, and tsx's child is the node process running `daily.ts`.

| Test | Date | Signal at | Exit | Left over | Lock | Verdict |
|---|---|---|---|---|---|---|
| (a) SIGTERM in the agent stage | 2026-11-24 | 11:11:07, agent seen 56 s after start | 143 | none | none | PASS |
| (b) SIGHUP in the collect stage | 2026-11-23 (--simulate-failure) | 11:11:32, 5 s after start | 129 | **node `scripts/daily.ts` pid 35721, ppid 1 (orphaned), still running** | **held** by `{"pid":35721,...}` | **FAIL** |
| (c) SIGINT in the collect stage | 2026-11-22 (--simulate-failure) | 11:12:19, 5 s after start | 130 | none | none | PASS (second try, see below) |

**Details:**
- **(a)** The out file ends at "Dry run: data-only: 2026-11-24 (6 files in logs/dry-run/2026-11-24)". `runs.jsonl` has no line for 2026-11-24, consistent with SPEC §8.2's stopped run, which closes no record.
- **(b)** The out file ends at "Dry run: status: 2026-11-23 · run 20261205-111128 started". 14 s after the signal, pid 35721 was still alive with ppid 1, and `logs/.lock` held its pid.
  - **What I did:** at about 11:11:50 I sent `kill -TERM 35721` to that exact pid. Within 5 s it was gone and the lock was gone, removed by the run's own handler; I deleted nothing by hand. Nothing of ours was left after that.
  - **The cause, as far as I can tell:** caffeinate exits on SIGHUP without passing it to its child, and tsx goes too. The node process is never signalled and runs on, orphaned. SIGTERM and SIGINT do reach node. This bypasses the entry's handlers that row 398 describes.
  - **The consequence:** a closed terminal would leave a morning run going with its lock.
- **(c)** The first SIGINT try, at 11:11:34, met the lock still held by (b)'s orphan. The run printed "Unveiling Tracker 2026-11-22: another run is in progress (started 11:11); nothing done." and exited 0 before the signal, so I don't count it. I reran it after the orphan was gone, with the result in the table.

## Part 6: GitHub closed_by (read only)

8gara8/UnveilingTracker has no closed issues, so I used cli/cli. The list answer `gh api 'repos/cli/cli/issues?state=closed&per_page=100'` gave 52 issues among its 100 entries (the rest are pull requests), and **all 52 carry a `closed_by` key**.

| Issue | Closed by | List answer `closed_by` | Single answer `closed_by.login` |
|---|---|---|---|
| cli/cli#15226 | its own author | a user object, `type` "User", login equal to the author's | the same login |
| cli/cli#15231 | someone else (a maintainer) | a user object, `type` "User", a login different from the author's | the same login as in the list |

So the list entry carries `closed_by` as a full user object, never absent and never null, for these issues.

## Surprising

1. **The forced failure's exit code** is 0, not the 3 the relay expected. The code and SPEC §8.2 agree on 0 for any dry run, and the data-only outcome is in `runs.jsonl` and the summary.
2. **The Monday's week has only 2 findings.** SPEC's P3 milestone says the review needs 3 or more for the 270 to 330 word big picture and a `remarkable` set, "with fewer, P3 reruns the three on another week". The edition still set "Most remarkable" (the one checked finding) and validated.
3. **SIGHUP leaves the run orphaned and holding the lock** (Part 5b): `exec caffeinate` in `daily.sh` does not pass SIGHUP on.
4. **Every dry run's notes list many journal feeds as stale** (for example journal-nature, journal-science and journal-prl, with 7 or 8 more). That is likely because the dry-run dates are in the past while the feeds' newest items are from this week.
5. **Other log lines:** 11-27 met Crossref HTTP 429 on the updates query ("rung watch: 56 of 57 findings checked, ... 1 not reached"). 11-30 logged "the Retraction Watch file was not fetched this morning; its match is skipped". The ACS DOI pages returned 403, and the snapshot fell back to Crossref's abstract each time.

## Files created outside the worktree

- `/Users/kobol/.unveiling/p2-scratch/k3b/`: command output and three helper scripts (`save.sh`, `stop.sh`, `run-*.out`, `run-*.time`, `sandbox.out`, `cli-closed.json`).
- `/tmp/k3b-stop-TERM.out`, `/tmp/k3b-stop-HUP.out` and `/tmp/k3b-stop-INT.out`, as the relay named.

Inside the worktree, `logs/` (gitignored) holds the runs' logs, `logs/dry-run/tree` and the per-date dry-run folders.
