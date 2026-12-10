import { resolve as resolvePath } from "node:path";
import { run, type RunResult } from "./run";

// Git through child processes (SPEC §8.7). Never prompts: GIT_TERMINAL_PROMPT=0 makes a missing
// credential fail fast instead of hanging an unattended run. A deadline caps every command's timeout,
// so publishing can't run past the hard stop. Output is kept up to GIT_STDOUT_MAX_BYTES (`git show` of a
// state or metrics file can pass run()'s 1 MB default); output cut at the limit is a GitOutputCut error,
// never a string that looks whole. Cyber's scripts/lib/git.ts at the fork commit, adapted: the fallback
// commit identity names this project, and syncMain() checks the paths of each local commit and of the
// rebase's result, where Cyber's reads only the tip's diff (SPEC §8.7, docs/PROVENANCE.md).

export class GitError extends Error {}

/** The command's stdout ran past the limit, so what was kept is not the whole output. */
export class GitOutputCut extends GitError {}

/** Bytes of a git command's stdout kept (64 MiB: a state file such as the weekly Pace counts can pass 1 MB, §4.7). */
export const GIT_STDOUT_MAX_BYTES = 64 * 1024 * 1024;

/** Main can't be brought up to date automatically; retrying won't help. */
export class SyncError extends GitError {}

export interface Git {
  (args: string[], timeoutMs?: number): Promise<string>;
  cwd: string;
  deadline: number | null;
}

export function git(cwd: string, opts: { deadline?: number; maxStdoutBytes?: number } = {}): Git {
  const deadline = opts.deadline ?? null;
  const maxStdoutBytes = opts.maxStdoutBytes ?? GIT_STDOUT_MAX_BYTES;
  const fn = (async (args: string[], timeoutMs = 60_000) => {
    const ms = deadline === null ? timeoutMs : Math.min(timeoutMs, deadline - Date.now());
    if (ms <= 0) throw new GitError(`git ${args[0]} not started: the run's deadline has passed.`);
    const r: RunResult = await run("git", args, { cwd, timeoutMs: ms, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, maxStdoutBytes });
    if (r.code !== 0) throw new GitError(`git ${args.join(" ")} failed (${r.timedOut ? "timeout" : `exit ${r.code}`}): ${r.stderr.trim().slice(0, 400)}`);
    if (r.stdoutCut) throw new GitOutputCut(`git ${args.join(" ").slice(0, 200)}: the output passed ${maxStdoutBytes} bytes and was cut.`);
    // Only the end is trimmed: `status --porcelain` lines start with a meaningful space.
    return r.stdout.replace(/\s+$/, "");
  }) as Git;
  fn.cwd = cwd;
  fn.deadline = deadline;
  return fn;
}

export async function isClean(g: Git): Promise<boolean> {
  return (await g(["status", "--porcelain"])) === "";
}

/** Runs `fn`, retrying after each delay unless the error is fatal or the next try would start past the deadline. */
export async function withRetry<T>(fn: () => Promise<T>, delays: number[], deadline: number | null, fatal: (e: unknown) => boolean = () => false): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (fatal(e)) throw e;
      last = e;
      const wait = delays[attempt];
      if (wait === undefined || (deadline !== null && Date.now() + wait >= deadline)) break;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw last;
}

/** Sets a local commit identity only when none is configured (a fresh CI machine), so a commit never fails on it. */
export async function ensureIdentity(g: Git): Promise<void> {
  for (const [key, value] of [["user.name", "UnveilingTracker"], ["user.email", "run@unveilingtracker.invalid"]] as const) {
    try {
      await g(["config", key]);
    } catch {
      await g(["config", key, value]);
    }
  }
}

/** Pushes with retries at 2 s, 4 s and 8 s. */
export async function pushWithRetry(g: Git, args: string[], delays = [2_000, 4_000, 8_000]): Promise<void> {
  await withRetry(() => g(["push", ...args], 120_000), delays, g.deadline);
}

/** The paths a branch may hold: a path is allowed when it equals an entry or sits under an entry ending in "/". */
export type Layout = (path: string) => boolean;

/** Paths listed by `git status --porcelain` (renames give the new path). */
export function porcelainPaths(status: string): string[] {
  return status
    .split("\n")
    .filter((l) => l.length > 3)
    .map((l) => {
      const p = l.slice(3);
      const arrow = p.indexOf(" -> ");
      return (arrow >= 0 ? p.slice(arrow + 4) : p).replace(/^"|"$/g, "");
    });
}

/**
 * The paths outside `layout` that main's unpushed commits touch: those of each non-merge commit in
 * origin/main..HEAD on its own, since the rebase replays each one (a change and its revert, or a side branch
 * merged with `-s ours`, leave the tip's tree clean), and the tip's tree against the merge base, which holds a
 * merge commit's own changes. A rename counts as a delete and an add; -z keeps names unquoted, and
 * --no-show-signature keeps a log.showSignature setting from adding lines.
 */
export async function pathsOutside(g: Git, layout: Layout): Promise<string[]> {
  const names = async (args: string[]) => (await g(args)).split("\0").filter(Boolean);
  const touched = [
    ...(await names(["log", "--no-merges", "--no-renames", "--no-show-signature", "-z", "--format=", "--name-only", "origin/main..HEAD"])),
    ...(await names(["diff", "--no-renames", "-z", "--name-only", "origin/main...HEAD"])),
  ];
  return [...new Set(touched)].filter((f) => !layout(f));
}

/**
 * Brings the checked-out main up to date with origin's (SPEC §8.7, Cyber's §8.7 step 2). Refuses (SyncError) when the
 * working tree is dirty, with untracked files counted, or when a local commit origin lacks touches a path
 * outside `layout` (pathsOutside()). With no local commits it fast-forwards (`merge --ff-only`); otherwise it
 * rebases them onto origin's main, aborting and throwing on conflict, and puts main back where it was and
 * throws when the rebased commits touch such a path (a local edit follows a file origin has moved out of the
 * layout). No `--autostash`: staged files live in cache/, so a clean tree is all a sync ever needs. `moved`
 * is true when local commits now sit on newer commits from origin.
 */
export async function syncMain(g: Git, layout: Layout): Promise<{ ahead: number; moved: boolean }> {
  const dirty = porcelainPaths(await g(["status", "--porcelain", "--untracked-files=all"]));
  if (dirty.length) throw new SyncError(`the working tree has uncommitted changes: ${dirty.slice(0, 3).join(", ")}${dirty.length > 3 ? ", ..." : ""}`);
  await g(["fetch", "origin", "main"], 60_000);
  const ahead = (await g(["rev-list", "origin/main..HEAD"])).split("\n").filter(Boolean).length;
  if (!ahead) {
    await g(["merge", "--ff-only", "origin/main"]);
    return { ahead, moved: false };
  }
  const other = await pathsOutside(g, layout);
  if (other.length) throw new SyncError(`main has ${ahead} local commit(s) touching ${other.slice(0, 3).join(", ")}, outside the content layout.`);
  const before = await g(["rev-parse", "HEAD"]);
  // A rebase writes commits, so it needs a committer identity, which a fresh machine may lack.
  await ensureIdentity(g);
  try {
    await g(["rebase", "origin/main"]);
  } catch (e) {
    await g(["rebase", "--abort"]).catch(() => {});
    throw new SyncError(`Couldn't put main's unpushed commits on top of origin's main: ${(e as Error).message}`);
  }
  // The rebase carries a local edit to wherever origin has since moved the file, so check what it wrote too.
  // The tree was clean before the rebase, so the reset loses nothing.
  const replayed = await pathsOutside(g, layout);
  if (replayed.length) {
    await g(["reset", "-q", "--hard", before]);
    throw new SyncError(`main's rebased commits touch ${replayed.slice(0, 3).join(", ")}, outside the content layout; main is back at ${before.slice(0, 7)}.`);
  }
  return { ahead, moved: (await g(["rev-parse", "HEAD"])) !== before };
}

/**
 * Why a `--push` command (`backfill --push`, SPEC §8.4; `catchup --push`, §8.14) may not run in `root`, or null when `root` is the main checkout on
 * `main` with nothing uncommitted: not a git checkout it can read, a worktree (its git directory is not the common one), another branch, or
 * uncommitted changes (an untracked file counts). One line of plain words, named for the flag, so that both commands refuse in the same words.
 */
export async function pushCheckoutProblem(root: string): Promise<string | null> {
  const g = git(root);
  let dir: string;
  let common: string;
  let branch: string;
  let status: string;
  try {
    [dir, common, branch, status] = await Promise.all([
      g(["rev-parse", "--absolute-git-dir"]), g(["rev-parse", "--path-format=absolute", "--git-common-dir"]),
      g(["rev-parse", "--abbrev-ref", "HEAD"]), g(["status", "--porcelain"]),
    ]);
  } catch (e) {
    const why = (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 300);
    return `--push needs the main checkout, and git could not be read here: ${why}`;
  }
  if (resolvePath(dir) !== resolvePath(common)) return "--push runs in the main checkout, not a worktree.";
  if (branch !== "main") return `--push runs on main (this checkout is on ${branch}).`;
  if (status !== "") return "--push needs a clean checkout: commit or stash the changes first.";
  return null;
}

/** True when origin's `main`, asked live with ls-remote, is exactly `sha` (SPEC §8.7, Cyber's §8.7 steps 8 and 9). */
export async function onOriginMain(g: Git, sha: string): Promise<boolean> {
  const line = await g(["ls-remote", "origin", "refs/heads/main"], 60_000);
  return line.split(/\s+/)[0] === sha;
}
