// `npm run catchup -- --in seed/catchup [--verify] [--dry-run] [--push] [--date D] [--json]` (SPEC §12.7): checks the 2026 catch-up's files,
// builds the records the push would commit and, for `--dry-run`, writes them into a copy of the content folder. New for this project; Cyber
// has no catch-up. It follows `scripts/ledger-seed.ts` (SPEC §8.13): the `Io` seam, `UsageError`, the strict argument parser, the
// `startedAsScript()` guard and the output-stream handling are that script's, reused by name where it exports them.
//
//   --in DIR       the catch-up folder (`findings/`, `learn/`, `issue.json`), relative to the working directory unless absolute (required)
//   --verify       read every source page (a snapshot in cache/snapshots/, else taken now) and run the page-text checks; without it no page
//                  is read and a warning says so
//   --dry-run      write the records into `logs/dry-run/catchup/` (a copy of the content folder with the catch-up added), run validateAll()
//                  on the copy and print what the commit would hold, with the special issue's trend note and the newest metrics file's Pace
//                  sentence beside it (the words Claude checks before the push); a rerun on the same files is byte-identical
//                  A dry run that fails removes the tree of the run before it, so no earlier tree is left to be read as this run's
//   --push         the real publish (SPEC §12.7 "The publish path"): `npm run catchup -- --in seed/catchup --verify --push` in the main checkout on
//                  Kobol, after JL has merged the PR. It is a usage error without `--verify` (a push always reads the pages) and with `--dry-run` or
//                  `--date` (the push day is today, Taipei). Refused before any work (exit 1, one line, nothing written): with a set `UT_CONTENT_DIR`, with
//                  an `--in` that is not this checkout's `seed/catchup` (the folder the merged PR holds), off native arm64, outside 05:30 to 11:00 Taipei,
//                  when `content/issues/2026-so-far.json` exists (the catch-up publishes once), in a worktree, off `main`, with uncommitted changes, with a file in
//                  `seed/catchup/` that git ignores and while `logs/.lock` is held. Then, under the lock: `syncMain()` (a refusal if `main` then holds a commit GitHub lacks: the push carries its own
//                  commit alone), every check of `--verify` on the tree as it stands (the pages are read only while the 11:00 limit leaves a minute), the records
//                  (`buildCatchUpRecords()`, the dry run's own builder, with the push's stamp), the trend note and the newest Pace sentence printed, `validateAll()`
//                  with `{ issue }` as the target on a copy, the files written, the commit `catch-up: 2026-so-far` and publish's push loop (`publishCatchUp()`,
//                  scripts/publish.ts). A refusal or a failure at any step leaves `content/` as it was and exits 1; the lock is freed on every path, a SIGTERM,
//                  SIGINT or SIGHUP included (exit 128 plus the signal's number).
//   --date D       the special issue's date (the push day); default today, Taipei; a usage error with `--push`
//   --json         print the result as JSON
//
// `--verify` and `--dry-run` take `logs/.lock` and run from 05:30 to 01:40 Taipei, as a `--dry-run --no-deadline` morning does (SPEC §9.3), so
// that they never meet a morning's run or the siblings'. Exit 0 valid (or pushed), 1 invalid or refused, 2 usage or an input that cannot be read.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CONFIG_DIR, ConfigError, loadConfig } from "../lib/config";
import { isValidDate, taipeiToday } from "../lib/dates";
import { CATCHUP_ISSUE_ID } from "../lib/schema/issue";
import { MetricsFile } from "../lib/schema/metrics";
import { contentDir } from "../lib/site";
import { validateAll } from "../lib/validate-stored";
import type { ValidationIssue } from "../lib/rules/types";
import { type Io, InputError, UsageError, exitWith, watchWriteErrors } from "./ledger-seed";
import { dryRunStamp, headCommit, liveStamp, newestMetrics, verifyCatchUp, wordCounts, type CatchUpRecords, type VerifyResult } from "./lib/catchup";
import { hhmm } from "./lib/clock";
import { SyncError, git, pushCheckoutProblem } from "./lib/git";
import { acquireLock, releaseLock } from "./lib/lock";
import { killChildren } from "./lib/run";
import { NOT_ARM64, PublishError, publishCatchUp, publishUntil, type OnStop, type PublishDeps, type Sleep } from "./publish";

export { InputError, UsageError };

export const USAGE = "Usage: npm run catchup -- --in DIR [--verify] [--dry-run] [--push] [--date D] [--json]";

/** The dry run's tree, relative to the repository root (SPEC §12.7). */
export const DRY_RUN_DIR = "logs/dry-run/catchup";

/** The hours the reading and the dry run keep to, Taipei: from `FROM` to the next day's `UNTIL` (SPEC §9.3, §12.7). */
export const HOURS = { from: "05:30", until: "01:40" } as const;

/**
 * The seam of the command: ledger-seed's `Io`, and a fixed checkout commit for tests (else `git rev-parse HEAD` of the root, or 40 zeros). The rest is
 * the push's (tests give each): the architecture, an origin URL besides GitHub's (a bare remote's path), the push retries' wait, publish's own seams
 * (its validator) and the registry that a stopping signal's clean-ups are put in (default: this module's, which `installStopGuards()` runs).
 */
export interface CatchUpIo extends Io {
  codeCommit?: string;
  arch?: string;
  repo?: string;
  sleep?: Sleep;
  publishDeps?: PublishDeps;
  onStop?: OnStop;
}

const DEFAULT_IO: CatchUpIo = { out: (line) => process.stdout.write(`${line}\n`), err: (line) => process.stderr.write(`${line}\n`) };

const OPTIONS = {
  in: { type: "string" },
  verify: { type: "boolean" },
  "dry-run": { type: "boolean" },
  push: { type: "boolean" },
  date: { type: "string" },
  json: { type: "boolean" },
} as const;

export interface Parsed {
  inDir: string;
  verify: boolean;
  dryRun: boolean;
  push: boolean;
  date: string | null;
  json: boolean;
}

/** The command line, strictly: an unknown flag, a repeated flag, a flag with no value or a stray argument is a usage error. */
export function parse(argv: string[]): Parsed {
  const { values, positionals, tokens } = parseArgs({ args: argv, allowPositionals: true, strict: true, tokens: true, options: OPTIONS });
  const seen = new Set<string>();
  const flags = new Set(["verify", "dry-run", "push", "json"]);
  for (const token of tokens ?? []) {
    if (token.kind !== "option") continue;
    if (seen.has(token.name)) throw new UsageError(`--${token.name} is given twice.`);
    seen.add(token.name);
    if (!flags.has(token.name) && token.value === "") throw new UsageError(`--${token.name} needs a value.`);
  }
  if (positionals.length > 0) throw new UsageError(`Unexpected argument ${JSON.stringify(positionals[0])}.`);
  if (values.in === undefined) throw new UsageError("--in DIR is required.");
  if (values.date !== undefined && !isValidDate(values.date)) throw new UsageError(`--date ${JSON.stringify(values.date)} is not a calendar date (YYYY-MM-DD).`);
  if (values.push === true) {
    // A push always reads the pages, publishes for today in Taipei and is the real thing (SPEC §12.7 "The publish path").
    if (values.verify !== true) throw new UsageError("--push needs --verify: a push always reads the pages.");
    if (values["dry-run"] === true) throw new UsageError("--push and --dry-run cannot be used together: --dry-run is the rehearsal, --push the real thing.");
    if (values.date !== undefined) throw new UsageError("--push takes no --date: the push day is today in Taipei.");
  }
  return {
    inDir: values.in, verify: values.verify === true, dryRun: values["dry-run"] === true, push: values.push === true,
    date: values.date ?? null, json: values.json === true,
  };
}

/** True when `t` ("HH:MM", Taipei) is inside the hours the reading and the dry run run in: from 05:30, or up to 01:40. */
export const inHours = (t: string): boolean => t >= HOURS.from || t <= HOURS.until;

function line(issue: ValidationIssue): string {
  return `${issue.severity === "error" ? "ERROR" : "warning"} ${issue.code} ${issue.path}: ${issue.message}${issue.hint ? ` (${issue.hint})` : ""}`;
}

/** Writes `text` to `file`, making its folders. */
function writeText(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** The path of `inner` is inside (or is) `outer`. */
function isInside(outer: string, inner: string): boolean {
  const rel = path.relative(outer, inner);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** The dry-run tree of `root`, which must be no part of the content folder and hold none of it: it is removed and rebuilt, so a folder inside it would be lost. */
function dryRunTree(root: string, contentDir: string): string {
  const tree = path.resolve(root, DRY_RUN_DIR);
  if (isInside(contentDir, tree) || isInside(tree, contentDir)) {
    throw new InputError(`The dry-run tree ${tree} and the content folder ${contentDir} are inside one another.`);
  }
  return tree;
}

/** A refusal before any work: one line (`REFUSED <reason>`, or the JSON object under `--json`) and exit 1. */
function refusal(args: Pick<Parsed, "json">, io: Io, message: string): 1 {
  if (args.json) io.out(JSON.stringify({ ok: false, refused: message }, null, 2));
  else io.out(`REFUSED ${message}`);
  return 1;
}

// ── Stopping (a SIGTERM, SIGINT or SIGHUP) ───────────────────────────────────────────────────────

/** The signals that stop a command, with their numbers: a process ended by one exits with 128 plus the number (scripts/daily.ts's `STOP_SIGNALS`). */
export const STOP_SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 } as const;

const stopHooks = new Set<() => void>();

/** The registry of the clean-ups a stopping signal runs (the run lock's release, the push's roll-back); returns the function that takes one off again. */
export const onStop: OnStop = (cleanup) => {
  stopHooks.add(cleanup);
  return () => void stopHooks.delete(cleanup);
};

/** Runs every registered clean-up once, the newest first (the push's roll-back before the lock's release); a clean-up that throws does not stop the others. */
export function runStopHooks(): void {
  for (const cleanup of [...stopHooks].reverse()) {
    stopHooks.delete(cleanup);
    try {
      cleanup();
    } catch {
      // The process is stopping: nothing more can be done about it.
    }
  }
}

/** The parts of `process` that `installStopGuards()` touches (a stand-in in the tests). */
export type GuardedProcess = Pick<NodeJS.Process, "on" | "off" | "exit">;

/**
 * On SIGTERM, SIGINT and SIGHUP: kills the children the command started (a `git push` that is still running would hold `.git/index.lock` against the roll-back, as
 * scripts/daily.ts's handler does before it frees its lock), runs the registered clean-ups and exits with 128 plus the signal's number. Returns a function that
 * takes the handlers off again (the tests).
 */
export function installStopGuards(proc: GuardedProcess = process): () => void {
  const undo: (() => void)[] = [];
  for (const [name, n] of Object.entries(STOP_SIGNALS)) {
    const stop = (): void => {
      killChildren();
      runStopHooks();
      proc.exit(128 + n);
    };
    proc.on(name as NodeJS.Signals, stop);
    undo.push(() => proc.off(name as NodeJS.Signals, stop));
  }
  return () => {
    for (const f of undo) f();
  };
}

export interface DryRunResult {
  /** Where the tree is, absolute. */
  tree: string;
  /** The paths under `content/` the commit would hold, in code-unit order. */
  files: string[];
  /** What validateAll() found on the copy. */
  issues: ValidationIssue[];
}

/**
 * The dry run (SPEC §12.7): a copy of the content folder with the records written into it, under `logs/dry-run/catchup/` of the root, checked
 * by `validateAll()` with the push's own target, `{ issue }` (SPEC §12.7 "The publish path"): the special issue, the catch-up findings and the pieces are
 * judged as the records being published, every other record as archived, exactly as the push judges the tree it commits. The tree is removed first, so
 * a rerun on the same files and the same stored content is byte-identical.
 */
export function dryRun(root: string, v: VerifyResult & { records: CatchUpRecords }): DryRunResult {
  const tree = dryRunTree(root, v.contentDir);
  fs.rmSync(tree, { recursive: true, force: true });
  fs.mkdirSync(tree, { recursive: true });
  if (fs.existsSync(v.contentDir)) fs.cpSync(v.contentDir, tree, { recursive: true });
  for (const [rel, text] of v.records.files) writeText(path.join(tree, rel), text);
  const result = validateAll(tree, { config: v.config, publishing: { issue: v.records.issue.id } });
  return { tree, files: [...v.records.files.keys()], issues: result.issues };
}

/** What a run says about the records, for the summary line. */
function counts(records: CatchUpRecords): string {
  const w = wordCounts(records);
  return `${records.findings.length} finding${records.findings.length === 1 ? "" : "s"}, ${records.learn.length} Learn piece${records.learn.length === 1 ? "" : "s"}, `
    + `${records.terms.length} new term${records.terms.length === 1 ? "" : "s"}, the special issue (${w.issue} words)`;
}

// ── --push ───────────────────────────────────────────────────────────────────────────────────────

/** The hours a push runs in, Taipei: after this morning's run and the siblings' (05:30), before publish's own 11:00 limit (SPEC §12.7 "The publish path"). */
export const PUSH_HOURS = { from: "05:30", until: "11:00" } as const;

/** What the 11:00 limit keeps free of page reading, ms: the validations, the write, the commit and the push still have to run after the last page (SPEC §12.7). */
export const READ_MARGIN_MS = 60_000;

/** True when `t` ("HH:MM", Taipei) is inside the push's hours: from 05:30 and before 11:00. */
export const inPushHours = (t: string): boolean => t >= PUSH_HOURS.from && t < PUSH_HOURS.until;

/** What `--verify` found when it did not come out clean in a push: the issues, with nothing written or pushed. */
class NotPushable extends Error {
  constructor(readonly issues: readonly ValidationIssue[]) {
    super("the catch-up's files did not pass --verify");
  }
}

interface Trend {
  note: string;
  metrics_file: string;
  pace_sentence: string | null;
}

/**
 * The special issue's trend note, and the newest metrics file's Pace sentence beside it (SPEC §12.7 "The special issue": the note states no figure, so the two
 * are read together). `content` is the content folder the metrics file is read from.
 */
function trendOf(content: string, records: CatchUpRecords): Trend {
  const file = records.issue.trend.metrics_file;
  let sentence: string | null = null;
  try {
    const parsed = MetricsFile.safeParse(JSON.parse(fs.readFileSync(path.join(content, file), "utf8")));
    if (parsed.success) sentence = parsed.data.pace.sentence.en;
  } catch {
    sentence = null;
  }
  return { note: records.issue.trend.text.en, metrics_file: file, pace_sentence: sentence };
}

/** The two lines Claude reads before anything is committed: the dry run prints them, and so does the push, before it writes a file. */
const trendLines = (t: Trend): string[] => [
  `Trend note (${t.metrics_file}): ${t.note}`,
  `The newest metrics file says: ${t.pace_sentence ?? "(its Pace sentence could not be read)"}`,
];

/** The folder a push reads, relative to the checkout (SPEC §12.7: the merged PR's `seed/catchup/`). */
export const PUSH_INPUT = "seed/catchup";

/**
 * True when `--in` names the checkout's own `seed/catchup/` (a trailing slash, `./` and the absolute form of the same folder included). A push publishes what
 * the merged PR held and no other folder: one outside the checkout, in another clone or ignored by git is no part of what `git status` calls clean, so no one
 * has reviewed it.
 */
function isPushInput(root: string, inDir: string): boolean {
  const given = path.resolve(root, inDir);
  let real = root;
  try {
    real = fs.realpathSync(root);
  } catch {
    // The checkout is read next; a root that cannot be resolved is refused there.
  }
  return given === path.join(root, PUSH_INPUT) || given === path.join(real, PUSH_INPUT);
}

/**
 * The first file of `seed/catchup/` that git ignores, or null. A clean `git status` does not list an ignored file, and the command reads every file of the folder,
 * so a file there that no PR held (a rule of `.git/info/exclude` hides it) would be published unreviewed.
 */
async function ignoredInInput(root: string): Promise<string | null> {
  const out = await git(root)(["ls-files", "--others", "--ignored", "--exclude-standard", "-z", "--", PUSH_INPUT]);
  return out.split("\0").find((f) => f !== "") ?? null;
}

/**
 * Why `content/issues/<id>.json` is there. Most often the catch-up was published (origin's `main` holds it). After a stop that could not be caught (SIGKILL, a power
 * cut) between the commit and the push, only a local commit holds it, and the plain "published once" line would be false.
 */
async function storedIssueMessage(root: string): Promise<string> {
  const rel = `content/issues/${CATCHUP_ISSUE_ID}.json`;
  const g = git(root);
  const has = async (rev: string): Promise<boolean> => {
    try {
      await g(["cat-file", "-e", `${rev}:${rel}`]);
      return true;
    } catch {
      return false;
    }
  };
  if (!(await has("origin/main")) && (await has("HEAD"))) {
    return `${rel} is in a commit that GitHub lacks (git log origin/main..HEAD): an earlier push was stopped between its commit and its push, and nothing is written again. `
      + "The next morning's start pushes that commit; `git reset --hard origin/main` drops it.";
  }
  return `${rel} already exists: the catch-up publishes once. A mistake in it is put right by a correction (SPEC §4.10), never by writing it again.`;
}

/**
 * `--push` (SPEC §12.7 "The publish path"). The refusals come before any work and write nothing; then, under the run lock, `publishCatchUp()` syncs `main`,
 * calls back for the checks of `--verify` and the records on the synced tree, validates the tree as it will stand in a copy, writes, commits and pushes.
 * Returns 0 pushed, 1 refused or failed; an unreadable input folder or config is thrown (exit 2).
 */
async function push(args: Parsed, io: CatchUpIo, root: string, clock: () => number): Promise<number> {
  const start = clock();
  const log = (line: string): void => (args.json ? io.err : io.out)(line);
  const refuse = (message: string): number => refusal(args, io, message);

  const elsewhere = process.env.UT_CONTENT_DIR;
  if (elsewhere) return refuse(`UT_CONTENT_DIR is set (${elsewhere}). --push reads and writes content/ only: unset it.`);
  if (!isPushInput(root, args.inDir)) return refuse(`--push reads only ${PUSH_INPUT} of the main checkout, the folder the merged PR holds (--in is ${JSON.stringify(args.inDir)}).`);
  if ((io.arch ?? process.arch) !== "arm64") return refuse(NOT_ARM64);
  const t = hhmm(start);
  if (!inPushHours(t)) {
    return refuse(`It is ${t} Taipei. --push runs from ${PUSH_HOURS.from} and before ${PUSH_HOURS.until}, after this morning's run and the siblings' and inside publish's own limit (SPEC §12.7).`);
  }
  if (fs.existsSync(path.join(path.resolve(root, contentDir()), "issues", `${CATCHUP_ISSUE_ID}.json`))) return refuse(await storedIssueMessage(root));
  const problem = await pushCheckoutProblem(root);
  if (problem !== null) return refuse(problem);
  const hidden = await ignoredInInput(root);
  if (hidden !== null) return refuse(`--push reads only what git tracks in ${PUSH_INPUT}, and git ignores ${JSON.stringify(hidden)}: no PR held it.`);

  const lockFile = path.join(root, "logs", ".lock");
  let lock: ReturnType<typeof acquireLock>;
  try {
    lock = acquireLock(lockFile, start);
  } catch (e) {
    return refuse(`logs/.lock could not be taken (${(e as NodeJS.ErrnoException).code ?? (e instanceof Error ? e.name : "Error")}); nothing was read or written.`);
  }
  if (!lock.acquired) return refuse(`The run lock logs/.lock is held (pid ${lock.holder.pid} since ${lock.holder.started}); nothing was read or written.`);
  const register = io.onStop ?? onStop;
  const off = register(() => releaseLock(lockFile));
  let records: CatchUpRecords | null = null;
  let trend: Trend | null = null;
  try {
    const config = loadConfig(path.join(root, CONFIG_DIR));
    const date = taipeiToday(new Date(start));
    const until = publishUntil(config, date);
    const done = await publishCatchUp({
      root, date, deadline: until, now: clock, config, ...(io.repo === undefined ? {} : { repo: io.repo }),
      ...(io.sleep === undefined ? {} : { sleep: io.sleep }), log, onStop: register,
      prepare: async (tree) => {
        // The tree is as the sync left it: every check of --verify runs on it, DUPLICATE included, with the pages from cache/snapshots/. The pages are read only
        // while the 11:00 limit leaves the rest of the push a minute: a page not read has no snapshot, so SEED_SOURCES stops the push before any file is written.
        const v = await verifyCatchUp({
          root, inDir: args.inDir, verify: true, fetch: io.fetch, now: io.now, log: io.err, stamp: liveStamp(new Date(start), tree.head),
          limitMs: Math.max(0, until - clock() - READ_MARGIN_MS),
        });
        if (!v.ok || v.records === null) throw new NotPushable(v.issues);
        records = v.records;
        // Claude reads these two lines in the transcript above the commit, as the dry run's reader does: nothing has been written yet.
        trend = trendOf(tree.dir, v.records);
        if (!args.json) for (const l of trendLines(trend)) io.out(l);
        return { issueId: v.records.issue.id, files: v.records.files };
      },
    }, io.publishDeps);
    const made = records as CatchUpRecords | null;
    if (made === null || trend === null) throw new Error("the push built no records");
    if (args.json) {
      io.out(JSON.stringify({
        ok: true, pushed: true, date, subject: done.subject, sha: done.sha, issue: made.issue.id, findings: made.findings.map((f) => f.id),
        learn: made.learn.map((p) => p.id), terms: made.terms.map((x) => x.id), files: done.files, trend,
      }, null, 2));
    } else {
      io.out(`Pushed "${done.subject}" (${done.sha.slice(0, 7)}) to main for ${date}: ${counts(made)}.`);
      io.out(`The special issue ${made.issue.id} is dated ${made.issue.date}. The commit holds ${done.files.length} files:`);
      for (const f of done.files) io.out(`  ${f}`);
    }
    return 0;
  } catch (e) {
    if (e instanceof InputError || e instanceof ConfigError) throw e;
    const why = e instanceof NotPushable
      ? null
      : e instanceof PublishError
        ? `${e.code}${e.codes.length ? ` (${e.codes.join(", ")})` : ""}`
        : e instanceof SyncError
          ? `main could not be synced with GitHub. ${e.message.slice(0, 300)}`
          : (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 300);
    if (args.json) {
      io.out(JSON.stringify({
        ok: false, pushed: false, ...(why === null ? {} : { failed: why }), errors: e instanceof NotPushable ? e.issues.filter((x) => x.severity === "error") : [],
        warnings: e instanceof NotPushable ? e.issues.filter((x) => x.severity === "warning") : [],
      }, null, 2));
    } else if (e instanceof NotPushable) {
      for (const issue of e.issues) io.out(line(issue));
      const n = e.issues.filter((x) => x.severity === "error").length;
      io.out(`${n} error${n === 1 ? "" : "s"}: nothing was written and nothing was pushed.`);
    } else {
      io.out(`Nothing was pushed: ${(why ?? "").replace(/\.+$/, "")}. content/ is as it was.`);
    }
    return 1;
  } finally {
    off();
    releaseLock(lockFile);
  }
}

/**
 * The command. Returns the exit code and never exits: 0 valid (written, for a dry run; pushed, for `--push`), 1 invalid, refused or a push that failed,
 * 2 usage or an input that cannot be read.
 */
export async function main(argv: string[] = process.argv.slice(2), io: CatchUpIo = DEFAULT_IO): Promise<number> {
  let lockFile: string | null = null;
  let offStop: (() => void) | null = null;
  try {
    const args = parse(argv);
    const root = path.resolve(io.root ?? process.cwd());
    const clock = io.now ?? (() => Date.now());
    const date = args.date ?? taipeiToday(new Date(clock()));

    if (args.push) return await push(args, io, root, clock);

    const reads = args.verify || args.dryRun;
    if (reads) {
      const t = hhmm(clock());
      const refuse = (message: string): number => refusal(args, io, message);
      if (!inHours(t)) {
        return refuse(`It is ${t} Taipei. The reading and the dry run run from ${HOURS.from} and by ${HOURS.until}, so that they never meet a morning's run (SPEC §9.3, §12.7).`);
      }
      lockFile = path.join(root, "logs", ".lock");
      const lock = acquireLock(lockFile, clock());
      if (!lock.acquired) {
        const held = lockFile;
        lockFile = null;
        return refuse(`The run lock ${path.relative(root, held)} is held (pid ${lock.holder.pid} since ${lock.holder.started}); nothing was read or written.`);
      }
      const held = lockFile;
      offStop = (io.onStop ?? onStop)(() => releaseLock(held));
    }

    const result = await verifyCatchUp({
      root, inDir: args.inDir, verify: args.verify, fetch: io.fetch, now: io.now, log: io.err,
      stamp: dryRunStamp(date, io.codeCommit ?? headCommit(root)),
    });
    let dry: DryRunResult | null = null;
    let issues = result.issues;
    if (args.dryRun && result.ok && result.records !== null) {
      dry = dryRun(root, result as VerifyResult & { records: CatchUpRecords });
      issues = [...issues, ...dry.issues];
    }
    const errors = issues.filter((x) => x.severity === "error");
    const ok = errors.length === 0;
    // A dry run that fails leaves no tree of an earlier run to be mistaken for this one (KC3 builds the site from the tree): it is removed, and the output says so.
    let removed = false;
    if (args.dryRun && dry === null && !ok) {
      const tree = dryRunTree(root, result.contentDir);
      removed = fs.existsSync(tree);
      fs.rmSync(tree, { recursive: true, force: true });
    }

    // The trend note and the newest Pace sentence of a dry run that built its tree: the words Claude checks before the push (SPEC §12.7 "The special issue").
    const trend = dry !== null && result.records !== null ? trendOf(result.contentDir, result.records) : null;
    if (args.json) {
      io.out(JSON.stringify({
        ok, date, verified: args.verify, dry_run: args.dryRun,
        findings: result.records?.findings.map((f) => f.id) ?? [], learn: result.records?.learn.map((p) => p.id) ?? [],
        tree: dry === null ? null : path.relative(root, dry.tree), files: dry?.files ?? [], removed_tree: removed, trend,
        errors, warnings: issues.filter((x) => x.severity === "warning"),
      }, null, 2));
    } else {
      for (const issue of issues) io.out(line(issue));
      if (!ok) {
        const n = `${errors.length} error${errors.length === 1 ? "" : "s"}`;
        if (dry !== null) io.out(`${n}: the tree in ${path.relative(root, dry.tree)}/ was written but is not to be used; validateAll() found the errors on it.`);
        else io.out(`${n}: nothing was written.${removed ? ` The dry-run tree of an earlier run (${DRY_RUN_DIR}/) was removed, so that it cannot be mistaken for this run's.` : ""}`);
      } else if (dry !== null && result.records !== null) {
        io.out(`Dry run for ${date}: ${counts(result.records)}.`);
        io.out(`The commit "catch-up: ${result.records.issue.id}" would hold ${dry.files.length} files under content/:`);
        for (const f of dry.files) io.out(`  content/${f}`);
        io.out(`Wrote the tree to ${path.relative(root, dry.tree)}/ and validateAll() found no error on it.`);
        if (trend !== null) for (const l of trendLines(trend)) io.out(l);
      } else if (result.records !== null) {
        io.out(`Valid: ${counts(result.records)}${args.verify ? "" : " (no page was read)"}.`);
      }
    }
    return ok ? 0 : 1;
  } catch (e) {
    const code = (e as { code?: unknown }).code;
    if (e instanceof UsageError || (typeof code === "string" && code.startsWith("ERR_PARSE_ARGS"))) io.err(`${(e as Error).message}\n${USAGE}`);
    else if (e instanceof InputError) io.err(e.message);
    else if (e instanceof ConfigError) io.err(e.message);
    else io.err(e instanceof Error ? (e.stack ?? e.message) : String(e));
    return 2;
  } finally {
    offStop?.();
    if (lockFile !== null) releaseLock(lockFile);
  }
}

/** The extensions `tsx` and Node add to a started name that has none: `tsx scripts/catchup` runs `scripts/catchup.ts`. */
const OMITTED_EXTENSIONS = ["", ".ts", ".mts", ".cts", ".tsx", ".js", ".mjs", ".cjs"] as const;

function realPathOrNull(file: string): string | null {
  try {
    return fs.realpathSync(file);
  } catch {
    return null;
  }
}

/** True when this file is the script that was started, not one that imported it (compared by real names, as scripts/validate.ts does). */
function startedAsScript(): boolean {
  const started = process.argv[1];
  if (started === undefined) return false;
  const self = realPathOrNull(fileURLToPath(import.meta.url));
  for (const ext of OMITTED_EXTENSIONS) {
    const real = realPathOrNull(started + ext);
    if (real !== null) return real === self;
  }
  return false;
}

/**
 * What the script does when it is started: takes the stop signals (so that a SIGTERM, SIGINT or SIGHUP during a push rolls it back and frees the lock), watches
 * the output streams for write errors and runs the command. Returns the exit code. Exported so that a test can see the guards installed (`proc` is a stand-in there).
 */
export function start(proc: GuardedProcess & Pick<NodeJS.Process, "stdout" | "stderr" | "exitCode"> = process, argv: string[] = process.argv.slice(2), io: CatchUpIo = DEFAULT_IO): Promise<number> {
  installStopGuards(proc);
  watchWriteErrors([proc.stdout, proc.stderr], () => { proc.exitCode = 2; }, (text) => { proc.stderr.write(`${text}\n`); });
  return main(argv, io);
}

if (startedAsScript()) void start().then(exitWith);
