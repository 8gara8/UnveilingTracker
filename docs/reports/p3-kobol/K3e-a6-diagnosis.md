# K3e on Kobol: why the A6 first-init test took 10 s

Run on Kobol on Saturday 5 December 2026, 12:17 to 12:24 Taipei, in the p3-pipeline worktree at 97fac89. Diagnosis only: no tracked file was changed. The scratch test was created and deleted, and `git status --short` was empty at the start and at the end.

## Headline

The test is flaky on macOS, not broken. When it fails, the fake CLI's `/bin/sh` dies from the group SIGTERM as intended, but its child `sleep 20` survives. That `sleep` is still in the process group (pgid is the dead shell's pid) and has been re-parented to launchd (ppid 1). It does not ignore SIGTERM: when I sent it one myself, it died at once and the test passed in about 130 ms. So the group SIGTERM never reached it. The likeliest cause is a race: the signal is sent to the group while the shell is inside `fork()` for `sleep`. The new child was not in the group when the signal was sent, and the parent gets the signal as soon as fork returns. Linux closes this race in the kernel by restarting a fork that a signal interrupts. macOS (XNU) does not, which fits the cloud container passing every time. Only the SIGKILL 10 s later ends the orphan and closes the pipe, hence about 10 050 ms. I reproduced the race outside vitest with plain node too: 3 orphans in 600 runs.

## Part 0

- `git merge --ff-only origin/p3-pipeline`: already up to date, at 97fac89.
- `git status --short`: empty. `pgrep -fl 'daily.ts|vitest'`: nothing. logs/.lock: absent.

## Part 1, facts

```
Darwin MacBookPro 27.2.0 Darwin Kernel Version 27.2.0: Thu Oct 15 00:02:46 PDT 2026; root:xnu-13432.41.4~25/RELEASE_ARM64_T6000 arm64
ProductName:		macOS
ProductVersion:		27.2.1
BuildVersion:		26B131
-rwxr-xr-x  1 root  wheel  166576 Nov  6 13:22 /bin/sh
lrwxr-xr-x  1 root  wheel       9 Nov  6 13:22 /private/var/select/sh -> /bin/bash
/bin/sh -c 'echo $BASH_VERSION $ZSH_VERSION': 3.2.57(1)-release
12:17  up 23 days, 12:46, 2 users, load averages: 1.47 2.43 3.38
kern.maxproc: 4000
kern.maxprocperuid: 2666
```

`ps -axo pid,ppid,pgid,stat,etime,command | grep -E 'sleep|fake-claude|vitest|tsx'`: no lines. No leftover `sleep 20` before I started.

So /bin/sh on Kobol is bash 3.2.57 in sh mode. On Linux it is usually dash.

## Part 2, the test file alone, twice

`npx vitest run tests/agent.test.ts --reporter=verbose`, the A6 lines:

| A6 test | Run 1 | Run 2 |
|---|---|---|
| mcp mode: the guard stops the child within 2 s of init with SIGTERM | pass, 133 ms | pass, 138 ms |
| a caller's onLine returning stop also stops the child | pass, 114 ms | pass, 115 ms |
| the guard also sees the init event when the caller's onLine ... returns nothing | pass, 114 ms | pass, 116 ms |
| the guard reads only a system init event ... | pass, 113 ms | pass, 114 ms |
| only a system init event is the init: lookalikes ... | pass, 49 ms | pass, 42 ms |
| **the first init is the one judged: a breach there stops the call even if a clean init follows** | **pass, 39 ms** | **FAIL, 10054 ms** |
| a child that ignores SIGTERM is killed after P3_LIMITS.killGraceMs | pass, 446 ms | pass, 454 ms |
| A6b agentStopCode (4 tests) | pass, 0 to 8 ms | pass, 0 to 8 ms |

Totals: run 1 `Tests 98 passed (98)`. Run 2 `Tests 1 failed | 97 passed (98)`.

More runs of the same thing, done to catch the failure in the act:

- With `-t "first init is the one judged"` (that test alone): 14 runs, all passed, 43 to 71 ms.
- The whole file with a process watcher: 4 runs, all 4 failed (10071, 10054, 10054, 10054 ms).
- The whole file with a watcher that sent SIGTERM to the orphan: 2 runs, both passed (130 and 125 ms), because my signal ended it.

Overall, in whole-file runs today the test failed 5 of 7 times. Run alone it passed every time.

### What survives (watcher, once a second, whole-file runs)

`ps -axo pid,ppid,pgid,stat,lstart,command` lines matching ` sleep 20$`:

| File run | Result | pid | ppid | pgid | stat | started |
|---|---|---|---|---|---|---|
| 1 | FAIL 10071 ms | 55645 | 1 | 55644 | S | 12:21:03 |
| 2 | FAIL 10054 ms | 55865 | 1 | 55864 | S | 12:21:20 |
| 3 | FAIL 10054 ms | 56077 | 1 | 56076 | S | 12:21:37 |
| 4 | FAIL 10054 ms | 56301 | 1 | 56300 | S | 12:21:55 |

In each case the pgid is pid minus 1: the fake CLI's shell, which led the group and is gone. The watcher also showed a second `sleep 20` later in runs 2 to 4 (for example `55966 55965 55965 S`), whose parent is still alive. That one belongs to the A5 timeout test, which ends normally, and is not part of the problem.

### Does the orphan ignore SIGTERM?

Whole-file runs with a watcher that found the orphan (`sleep 20`, ppid 1) and sent it `kill -TERM` itself:

```
 ✓ 130ms  (file run 1)
12:22:33 orphan sleep 20 pid 56626 (ppid 1); 56626 56625 S    sleep 20
  gone after my SIGTERM: it does not ignore SIGTERM
 ✓ 125ms  (file run 2)
12:22:40 orphan sleep 20 pid 56837 (ppid 1); 56837 56836 S    sleep 20
  gone after my SIGTERM: it does not ignore SIGTERM
```

So the orphan dies on SIGTERM. The group SIGTERM from run() simply did not reach it.

## Part 3, probe inside and outside vitest

A scratch test, `tests/zz-k3e-probe.test.ts` (since deleted), imported a probe from /Users/kobol/.unveiling/p2-scratch/k3e/probe-core.mts. For each of `#!/bin/sh`, `#!/bin/bash` and `#!/bin/zsh`, it wrote a script into os.tmpdir() that does `printf '%s\n' '{"x":1}'` then `sleep 20`. It then called `run(bin, [], { timeoutMs: 30000, killGraceMs: 10000, onLine: stop on "x" })` from scripts/lib/run.ts, five times per shell, first with the inherited environment and then with `env: { PATH: '/usr/bin:/bin' }`. It took ps snapshots at 1 s, 3 s and 6 s. The same probe then ran outside vitest with `node --import tsx`.

| Where | Env | sh | bash | zsh |
|---|---|---|---|---|
| inside vitest | inherited | 255, 8, 6, 6, 5 ms | 234, 3, 3, 3, 2 ms | 235, 8, 7, 6, 5 ms |
| inside vitest | PATH=/usr/bin:/bin | 55, 7, 7, 7, 6 ms | 42, 4, 3, 4, 3 ms | 38, 4, 4, 3, 4 ms |
| outside vitest | inherited | 48, 4, 3, 3, 4 ms | 39, 2, 3, 2, 2 ms | 41, 4, 4, 4, 3 ms |
| outside vitest | PATH=/usr/bin:/bin | 41, 6, 4, 5, 4 ms | 40, 4, 3, 3, 3 ms | 37, 4, 3, 3, 3 ms |

Every run ended with signal SIGTERM, code null, stopped true. No ps snapshot was taken, because every run ended before 1 s. Nothing was left after either probe. So the probe did not hit the race in 60 runs, inside or outside vitest. There was no difference between inside and outside vitest, nor between the shells, nor between the two environments.

Two extra probes in plain node, no vitest and no run(), each spawning the same script detached and sending the group SIGTERM after the first stdout line, with a group SIGKILL soon after:

- The SIGTERM sent 0 to 12 ms after the line, by setTimeout, 39 runs per shell: no survivor in any shell.
- The SIGTERM sent synchronously inside the first `data` handler, as run() does, 200 runs per shell:

```
#!/bin/sh: 200 runs, outlived SIGTERM in 0
#!/bin/bash: 200 runs, outlived SIGTERM in 1
#!/bin/zsh: 200 runs, outlived SIGTERM in 2
```

So a child outliving the group SIGTERM happens outside vitest as well, and with zsh as well as bash. It is rare when the signal lands at a random moment and common when it lands right as the shell forks. The window is narrow (the fork itself), so the rate depends on how fast the parent reacts to the line. In the warmed-up whole-file vitest worker it lands in that window most of the time. With `-t` alone, or in a cold probe, it mostly does not.

## Part 4

Not run, because Part 2 did not pass both times. The K3d check at about 12:05 failed on this test, 1 failed out of 14 255.

## My reading of the cause

1. The fake CLI prints the bad init line with the `printf` builtin, then forks `sleep 20` straight away.
2. run() reads the line and sends SIGTERM to the whole group at once. Sometimes that happens while the shell is inside `fork()`.
3. On macOS the group signal is delivered to the members that exist at that moment. The new child is created a moment later, so it is not signalled. The parent receives the signal when fork returns and dies.
4. The child execs `sleep 20`, re-parented to launchd, still in the group, still holding the stdout and stderr pipes. run() waits for the pipes to close, which happens only at the SIGKILL to the group 10 s later.
5. Linux restarts a fork that a signal interrupts, so the child never escapes there. That fits the cloud container's clean pass.

This is a test timing race, not a fault in how the real agent is stopped. The real agent is a node process that does not fork at the moment of its init line. It would still affect the real stop path if the CLI ever forked a child at the exact instant of a group SIGTERM, and the 10 s SIGKILL already covers that case.

Possible fixes, for the cloud to choose. I changed nothing.

- In run(), send the group SIGTERM a second time about 100 ms after the first, before the SIGKILL timer.
- Or have the fake script sleep a moment before printing the line, or `trap` and re-signal, so the line and the fork are not back to back.
- Or loosen the A6 bound (it now allows 8 s).

The first fix also closes the window in production for any CLI that forks at the wrong moment.

## Files created outside WT

- /Users/kobol/.unveiling/p2-scratch/k3e/:
  - probe-core.mts, outside.mts, sweep.mjs, sweep2.mjs (probes)
  - inside.txt, outside.txt (probe output)
  - watch-1.txt to watch-8.txt, fullwatch-1.txt to fullwatch-4.txt, termtest-1.txt and termtest-2.txt (watcher output)
- Temporary scripts in os.tmpdir() (k3e-*.sh, k3e-sweep*.sh), each deleted by the probe that made it.

Inside WT: tests/zz-k3e-probe.test.ts was created and deleted. No other file was created there apart from this report.
