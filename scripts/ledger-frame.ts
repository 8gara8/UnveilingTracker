// `npm run ledger:frame -- --in seed/ledger-frame/<batch> [--verify] [--dry-run] [--push] [--date D] [--json]` (SPEC §8.15): checks one batch of the 2026 Landmark frame,
// builds the records its push would commit and, for `--dry-run`, writes them into a copy of the content folder. New for this project; Cyber has no frame. It follows
// `scripts/catchup.ts` (SPEC §8.14) step for step: the `Io` seam, the strict argument parser, the refusals before any work, the dry run's tree, the stop guards and
// the push's closing lines are that script's, imported by name where it exports them and written again where it does not. The records, the checks and the report are
// `scripts/lib/ledger-frame.ts`'s; the commit is `publishFrame()`'s (scripts/publish.ts).
//
//   --in DIR       the batch folder, `seed/ledger-frame/<batch>` (`findings/` and nothing else), relative to the working directory unless absolute (required). The last
//                  part of the path is the batch's name (lib/frame-batch.ts): the folder is named for the batch, the batch is the whole variable part of the commit's subject
//   --verify       read every source page (a snapshot in cache/snapshots/, else taken now) and run the page-text checks; without it no page is read and a warning says so
//   --dry-run      write the records into `logs/dry-run/ledger-frame/<batch>/` (a copy of the content folder with the batch's files added), run validateAll() on the copy
//                  with the config and no publishing target (every record is judged as stored, as the push judges the tree it commits) and print what the commit would hold
//                  and the report: Pace C's 2026 row before and after, the change in check speed, each file counted or not and why, and the decided file's counts. A rerun
//                  on the same files is byte-identical. A dry run that fails removes the tree of the run before it, so no earlier tree is left to be read as this run's
//   --push         the real publish (SPEC §8.15 "The push"): `npm run ledger:frame -- --in seed/ledger-frame/<batch> --verify --push` in the main checkout on Kobol, after
//                  JL has merged the batch's PR. It is a usage error without `--verify` (a push always reads the pages) and with `--dry-run` or `--date` (the push day is
//                  today, Taipei). Refused before any work (exit 1, one line `REFUSED <reason>`, nothing written), in this order: with a set `UT_CONTENT_DIR`; with an `--in`
//                  that is not this checkout's `seed/ledger-frame/<batch>`; off native arm64; outside 05:30 to 11:00 Taipei; in a worktree, off `main` or with uncommitted
//                  changes; with a file that git ignores in the batch folder, or the decided file ignored; when the batch was pushed before (`ledger-frame: <batch>` is in main's
//                  history, or only in a commit that GitHub lacks, which says so), before any page is read; and while `logs/.lock` is held. Then, under the lock: `syncMain()` (a
//                  refusal if `main` then holds a commit GitHub lacks), every check of `--verify` on the tree as it stands (the pages are read only while the 11:00 limit leaves a
//                  minute), the report printed, the files written, the commit `ledger-frame: <batch>` and publish's push loop (`publishFrame()`). A refusal or a failure at any
//                  step leaves `content/` as it was and exits 1, except an input folder or a config that cannot be read, which exits 2 even once the push has begun; the lock is
//                  freed on every path, a SIGTERM, SIGINT or SIGHUP included (exit 128 plus the signal's number).
//   --date D       the push day D, for a dry run (the day the records are stamped with, and the day before the metrics file that reads them); default today, Taipei; a usage
//                  error with `--push`
//   --json         print the result as JSON
//
// `--verify` and `--dry-run` take `logs/.lock` and run from 05:30 to 01:40 Taipei, as a `--dry-run --no-deadline` morning does (SPEC §9.3), so that they never meet a morning's
// run or the siblings'. Exit 0 valid (or pushed), 1 invalid or refused, 2 usage or an input that cannot be read.
//
// Every file is judged strictly by `verifyLedgerFrame()` (the finding rules in draft mode, DUAL_USE, SECRET_LIKE, CANARY and BLOCKED_HOST among them) before a record is built,
// and the push runs that same check on the synced tree: `publishFrame()` validates with no publishing target, which reads a stored record's DUAL_USE, BLOCKED_HOST and
// SOURCE_URL as warnings (ARCHIVE_WARNING_CODES), so this check is the strict one.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CONFIG_DIR, ConfigError, loadConfig, type LoadedConfig } from "../lib/config";
import { isValidDate, taipeiToday } from "../lib/dates";
import { FRAME_FOLDER, frameBatchFolder, isFrameBatch } from "../lib/frame-batch";
import type { ValidationIssue } from "../lib/rules/types";
import type { CheckSpeed, LandmarkYear, SpeedCell } from "../lib/schema/metrics";
import { validateAll } from "../lib/validate-stored";
import { HOURS, PUSH_HOURS, READ_MARGIN_MS, STOP_SIGNALS, inHours, inPushHours, installStopGuards, onStop, runStopHooks, type GuardedProcess } from "./catchup";
import { type Io, InputError, UsageError, exitWith, watchWriteErrors } from "./ledger-seed";
import { dryRunStamp, headCommit, liveStamp } from "./lib/catchup";
import { hhmm } from "./lib/clock";
import { SyncError, git, pushCheckoutProblem } from "./lib/git";
import { acquireLock, releaseLock } from "./lib/lock";
import { FRAME_DECIDED_FILE, frameReport, verifyLedgerFrame, type FrameRecords, type FrameReport, type FrameVerifyResult } from "./lib/ledger-frame";
import { NOT_ARM64, PublishError, commitTitle, frameBatchPushed, publishFrame, publishUntil, type OnStop, type PublishDeps, type Sleep } from "./publish";

export { HOURS, InputError, PUSH_HOURS, READ_MARGIN_MS, STOP_SIGNALS, UsageError, inHours, inPushHours, installStopGuards, onStop, runStopHooks };
export type { GuardedProcess };

export const USAGE = "Usage: npm run ledger:frame -- --in seed/ledger-frame/BATCH [--verify] [--dry-run] [--push] [--date D] [--json]";

/** The folder, relative to the repository root, that holds the dry run's tree of each batch: `logs/dry-run/ledger-frame/<batch>/` (SPEC §8.15). */
export const DRY_RUN_DIR = "logs/dry-run/ledger-frame";

/** The dry-run tree of a batch, relative to the repository root. */
export const dryRunDir = (batch: string): string => `${DRY_RUN_DIR}/${batch}`;

/**
 * The seam of the command: ledger-seed's `Io`, and a fixed checkout commit for tests (else `git rev-parse HEAD` of the root, or 40 zeros). The rest is the push's (tests give
 * each): the architecture, an origin URL besides GitHub's (a bare remote's path), the push retries' wait, publish's own seams (its validator) and the registry that a
 * stopping signal's clean-ups are put in (default: scripts/catchup.ts's, which `installStopGuards()` runs).
 */
export interface FrameIo extends Io {
  codeCommit?: string;
  arch?: string;
  repo?: string;
  sleep?: Sleep;
  publishDeps?: PublishDeps;
  onStop?: OnStop;
}

const DEFAULT_IO: FrameIo = { out: (line) => process.stdout.write(`${line}\n`), err: (line) => process.stderr.write(`${line}\n`) };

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
  /** The batch's name: the last part of `inDir`. */
  batch: string;
  verify: boolean;
  dryRun: boolean;
  push: boolean;
  date: string | null;
  json: boolean;
}

/** The command line, strictly: an unknown flag, a repeated flag, a flag with no value, a stray argument or an `--in` that is not named for a batch is a usage error. */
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
  // The folder is named for the batch (lib/frame-batch.ts): its last part is the whole variable part of the commit's subject.
  const batch = path.basename(values.in);
  if (!isFrameBatch(batch)) {
    throw new UsageError(`--in ${JSON.stringify(values.in)} does not end in a batch name: the folder is named for its batch (lower-case words and digits joined by single hyphens, at most 30 characters), as in ${FRAME_FOLDER}/pw-top10.`);
  }
  if (values.date !== undefined && !isValidDate(values.date)) throw new UsageError(`--date ${JSON.stringify(values.date)} is not a calendar date (YYYY-MM-DD).`);
  if (values.push === true) {
    // A push always reads the pages, publishes for today in Taipei and is the real thing (SPEC §8.15 "The push").
    if (values.verify !== true) throw new UsageError("--push needs --verify: a push always reads the pages.");
    if (values["dry-run"] === true) throw new UsageError("--push and --dry-run cannot be used together: --dry-run is the rehearsal, --push the real thing.");
    if (values.date !== undefined) throw new UsageError("--push takes no --date: the push day is today in Taipei.");
  }
  return {
    inDir: values.in, batch, verify: values.verify === true, dryRun: values["dry-run"] === true, push: values.push === true,
    date: values.date ?? null, json: values.json === true,
  };
}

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

/**
 * The dry-run tree of `batch` under `root`, which must be no part of the content folder and hold none of it, and no part of the batch's own folder and hold none of it: the tree is
 * removed and rebuilt, so a folder inside it would be lost, the input folder included.
 */
function dryRunTree(root: string, contentFolder: string, input: string, batch: string): string {
  const tree = path.resolve(root, dryRunDir(batch));
  if (isInside(contentFolder, tree) || isInside(tree, contentFolder)) {
    throw new InputError(`The dry-run tree ${tree} and the content folder ${contentFolder} are inside one another.`);
  }
  if (isInside(input, tree) || isInside(tree, input)) {
    throw new InputError(`The dry-run tree ${tree} and the batch folder ${input} are inside one another.`);
  }
  return tree;
}

/** A refusal before any work: one line (`REFUSED <reason>`, or the JSON object under `--json`) and exit 1. */
function refusal(args: Pick<Parsed, "json">, io: Io, message: string): 1 {
  if (args.json) io.out(JSON.stringify({ ok: false, refused: message }, null, 2));
  else io.out(`REFUSED ${message}`);
  return 1;
}

// ── The dry run ──────────────────────────────────────────────────────────────────────────────────

export interface DryRunResult {
  /** Where the tree is, absolute. */
  tree: string;
  /** The paths under `content/` the commit would hold, in code-unit order. */
  files: string[];
  /** What validateAll() found on the copy. */
  issues: ValidationIssue[];
}

/** What the dry run reads of a verified batch: the content folder, the config and the records (the batch's name and the text of each file). */
export interface DryRunInput {
  contentDir: string;
  config: LoadedConfig;
  records: Pick<FrameRecords, "batch" | "files">;
}

/**
 * The dry run (SPEC §8.15): a copy of the content folder with the records written into it, under `logs/dry-run/ledger-frame/<batch>/` of the root, checked by `validateAll()` with the
 * config and no publishing target, as the push judges the tree it commits (`publishFrame()`: every record is judged as stored). The tree is removed first, so a rerun on the same
 * files and the same stored content is byte-identical. `input` is the batch folder (absolute), which the tree may not hold or lie in.
 */
export function dryRun(root: string, v: DryRunInput, input: string = path.join(root, FRAME_FOLDER, v.records.batch)): DryRunResult {
  const tree = dryRunTree(root, v.contentDir, input, v.records.batch);
  fs.rmSync(tree, { recursive: true, force: true });
  fs.mkdirSync(tree, { recursive: true });
  if (fs.existsSync(v.contentDir)) fs.cpSync(v.contentDir, tree, { recursive: true });
  for (const [rel, text] of v.records.files) writeText(path.join(tree, rel), text);
  const result = validateAll(tree, { config: v.config });
  return { tree, files: [...v.records.files.keys()], issues: result.issues };
}

/** What a run says about the records, for the summary line. */
function counts(records: Pick<FrameRecords, "findings" | "terms">): string {
  return `${records.findings.length} finding${records.findings.length === 1 ? "" : "s"}, ${records.terms.length} new term${records.terms.length === 1 ? "" : "s"}`;
}

// ── The report ───────────────────────────────────────────────────────────────────────────────────

const plural = (n: number, one: string, many: string = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Pace C's 2026 row as a phrase: `N of M Landmarks have an AI role`, or that C has no such row. */
function rowText(row: LandmarkYear | null): string {
  return row === null ? "no row" : `${row.ai} of ${plural(row.all, "Landmark")} with an AI role`;
}

function cellText(cell: SpeedCell): string {
  if (cell.too_few) return `${plural(cell.cases, "case")}, too few for a median`;
  return `${plural(cell.cases, "case")}, median ${plural(cell.median_days ?? 0, "day")}, ${cell.at_first_record} at the first record`;
}

const windowText = (w: CheckSpeed["window"]): string => `${w.from} to ${w.to}`;

/** Pace C's 2026 row before and after, as the metrics file of the day after the push will read it: the line the dry run and the push both close on. */
function rowLine(r: FrameReport): string {
  return `Pace C, the row of 2026, as the metrics file of ${r.asOf} reads it: before ${rowText(r.row.before)}; after ${rowText(r.row.after)}.`;
}

/**
 * The report of a batch as lines (SPEC §8.15 "The report"): C's 2026 row before and after, check speed over the same window, each file with its id, its list, its AI role and
 * whether C counts it (with the reason when it does not), and the decided file's counts. The words are `frameReport()`'s facts and no more: what the batch does to check
 * speed is what the numbers say.
 */
export function reportLines(r: FrameReport): string[] {
  const out: string[] = [rowLine(r)];
  if (r.speed === null) {
    out.push("Check speed was not read: config/run.json has no rules_v05_from.");
  } else {
    out.push(`Check speed, overall, over ${windowText(r.speed.window)}: before ${cellText(r.speed.before)}; after ${cellText(r.speed.after)}; `
      + `${r.speed.added.length === 0 ? "the batch adds no case" : `the batch adds ${plural(r.speed.added.length, "case")} (${r.speed.added.map((id) => `${id}: ${plural(r.speed!.days[id] ?? 0, "day")}`).join(", ")})`}.`);
  }
  out.push(`Files of the batch ${r.batch} (${r.files.length}):`);
  for (const f of r.files) {
    out.push(`  ${f.name}: ${f.id}, row ${f.row}, list ${f.list}, AI role ${f.role}, first public record ${f.first_published}: ${f.counted ? "counted by Pace C" : `not counted by Pace C yet (${f.reason})`}`);
  }
  const d = r.decided;
  out.push(`The decided file (${FRAME_DECIDED_FILE}): kept ${d.kept.ai} with an AI role and ${d.kept.none} with none; dropped ${d.dropped.ai} with an AI role and ${d.dropped.none} with none.`);
  for (const [reason, n] of Object.entries(d.byReason)) {
    if (n.ai + n.none > 0) out.push(`  dropped for ${reason}: ${n.ai} with an AI role, ${n.none} with none`);
  }
  return out;
}

// ── --push ───────────────────────────────────────────────────────────────────────────────────────

/** What `--verify` found when it did not come out clean in a push: the issues, with nothing written or pushed. */
class NotPushable extends Error {
  constructor(readonly issues: readonly ValidationIssue[]) {
    super("the batch's files did not pass --verify");
  }
}

/**
 * True when `--in` names the checkout's own `seed/ledger-frame/<batch>` (a trailing slash, `./` and the absolute form of the same folder included). A push publishes what the
 * merged PR held and no other folder: one outside the checkout, in another clone or ignored by git is no part of what `git status` calls clean, so no one has reviewed it.
 */
function isPushInput(root: string, inDir: string, batch: string): boolean {
  const given = path.resolve(root, inDir);
  let real = root;
  try {
    real = fs.realpathSync(root);
  } catch {
    // The checkout is read next; a root that cannot be resolved is refused there.
  }
  return given === path.join(root, frameBatchFolder(batch)) || given === path.join(real, frameBatchFolder(batch));
}

/**
 * The first file at or under `target` (the batch folder, or the decided file) that git ignores, or null. A clean `git status` does not list an ignored file, and the command reads
 * every file of the folder and the decided file, so one there that no PR held (a rule of `.git/info/exclude` hides it) would be published unreviewed.
 */
async function ignoredIn(root: string, target: string): Promise<string | null> {
  const out = await git(root)(["ls-files", "--others", "--ignored", "--exclude-standard", "-z", "--", target]);
  return out.split("\0").find((f) => f !== "") ?? null;
}

/**
 * Where a batch's commit is once `frameBatchPushed()` has found it: in GitHub's `main` as last fetched ("github"), or only in a commit that GitHub lacks ("local"). That check reads
 * `origin/main` and HEAD together, so a push that was stopped between its commit and its push (a SIGKILL, a power cut) also reads as pushed, and the plain "pushed before" line
 * would be false for it: nothing reached GitHub, and the next morning's start pushes that commit (scripts/catchup.ts says the same of its own).
 */
async function pushedWhere(root: string, subject: string): Promise<"github" | "local"> {
  const subjects = (await git(root)(["log", "-z", "--format=%s", "origin/main"])).split("\0");
  return subjects.includes(subject) ? "github" : "local";
}

/** The records, the report and the warnings a push holds once its `prepare` has run: what the closing lines print. */
interface Made {
  records: FrameRecords;
  report: FrameReport;
  warnings: ValidationIssue[];
}

/**
 * `--push` (SPEC §8.15 "The push"). The refusals come before any work and write nothing; then, under the run lock, `publishFrame()` syncs `main`, calls back for the checks of
 * `--verify` and the records on the synced tree, validates the tree as it will stand in a copy, writes, commits and pushes. Returns 0 pushed, 1 refused or failed; an unreadable
 * input folder or config is thrown (exit 2).
 */
async function push(args: Parsed, io: FrameIo, root: string, clock: () => number): Promise<number> {
  const start = clock();
  const log = (text: string): void => (args.json ? io.err : io.out)(text);
  const refuse = (message: string): number => refusal(args, io, message);
  const folder = frameBatchFolder(args.batch);
  const subject = commitTitle("ledger_frame", { batch: args.batch });

  const elsewhere = process.env.UT_CONTENT_DIR;
  if (elsewhere) return refuse(`UT_CONTENT_DIR is set (${elsewhere}). --push reads and writes content/ only: unset it.`);
  // The last part of --in is read as the batch's name, so a wrong path may name a folder that is nobody's (`.../pw-top10/findings` reads as the batch `findings`): the line says
  // what a push reads in general, and prints the --in it was given.
  if (!isPushInput(root, args.inDir, args.batch)) return refuse(`--push reads only ${FRAME_FOLDER}/<batch> of the main checkout, the folder the merged PR holds, with the batch's name as the last part of --in (--in is ${JSON.stringify(args.inDir)}).`);
  if ((io.arch ?? process.arch) !== "arm64") return refuse(NOT_ARM64);
  const t = hhmm(start);
  if (!inPushHours(t)) {
    return refuse(`It is ${t} Taipei. --push runs from ${PUSH_HOURS.from} and before ${PUSH_HOURS.until}, after this morning's run and the siblings' and inside publish's own limit (SPEC §8.15).`);
  }
  const problem = await pushCheckoutProblem(root);
  if (problem !== null) return refuse(problem);
  // Both inputs the push reads: the batch folder and the decided file (the Keep answer and the drop audit are read from it).
  for (const target of [folder, FRAME_DECIDED_FILE]) {
    const hidden = await ignoredIn(root, target);
    if (hidden !== null) return refuse(`--push reads only what git tracks in ${target}, and git ignores ${JSON.stringify(hidden)}: no PR held it.`);
  }
  // A batch is pushed once: its subject in main's history is the whole answer, so no page is read for a batch that is already there (publishFrame() keeps the same check as the backstop).
  let where: "github" | "local" | null = null;
  try {
    if (await frameBatchPushed(git(root), args.batch)) where = await pushedWhere(root, subject);
  } catch (e) {
    return refuse(`Whether ${JSON.stringify(subject)} is already in main's history could not be read (${(e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 200)}); nothing was read or written.`);
  }
  if (where === "github") return refuse(`The batch ${args.batch} was pushed before: ${JSON.stringify(subject)} is already in main's history. A batch is pushed once, and a correction goes in a new batch (SPEC §8.15).`);
  if (where === "local") {
    return refuse(`The batch ${args.batch} is in a commit that GitHub lacks (${JSON.stringify(subject)} is in git log origin/main..HEAD): an earlier push was stopped between its commit and its push, and nothing is written again. `
      + "The next morning's start pushes that commit; `git reset --hard origin/main` drops it (SPEC §8.15).");
  }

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
  const made: { value: Made | null } = { value: null };
  try {
    const config = loadConfig(path.join(root, CONFIG_DIR));
    const date = taipeiToday(new Date(start));
    const until = publishUntil(config, date);
    const done = await publishFrame({
      root, date, deadline: until, now: clock, config, ...(io.repo === undefined ? {} : { repo: io.repo }),
      ...(io.sleep === undefined ? {} : { sleep: io.sleep }), log, onStop: register,
      prepare: async (tree) => {
        // The tree is as the sync left it: every check of --verify runs on it, DUPLICATE included, with the pages from cache/snapshots/. The pages are read only while the 11:00
        // limit leaves the rest of the push a minute: a page not read has no snapshot, so SEED_SOURCES stops the push before any file is written. Every file is judged strictly
        // here (publishFrame() validates with no publishing target, which reads a stored record's DUAL_USE, BLOCKED_HOST and SOURCE_URL as warnings).
        const v = await verifyLedgerFrame({
          root, inDir: args.inDir, verify: true, fetch: io.fetch, now: io.now, log: io.err, stamp: liveStamp(new Date(start), tree.head),
          limitMs: Math.max(0, until - clock() - READ_MARGIN_MS),
        });
        if (!v.ok || v.records === null || v.decided === null || v.stored === null) throw new NotPushable(v.issues);
        const report = frameReport({ folder: v.folder, records: v.records, decided: v.decided, stored: v.stored, config: v.config, date });
        const warnings = [...v.issues.filter((x) => x.severity === "warning"), ...report.notices];
        made.value = { records: v.records, report, warnings };
        // Claude reads these lines in the transcript above the commit, as the dry run's reader does: nothing has been written yet.
        if (!args.json) for (const l of [...warnings.map(line), ...reportLines(report)]) io.out(l);
        return { batch: v.records.batch, files: v.records.files };
      },
    }, io.publishDeps);
    const m = made.value;
    if (m === null) throw new Error("the push built no records");
    if (args.json) {
      io.out(JSON.stringify({
        ok: true, pushed: true, date, batch: args.batch, subject: done.subject, sha: done.sha, findings: m.records.findings.map((f) => f.id),
        terms: m.records.terms.map((x) => x.id), files: done.files, report: m.report, warnings: m.warnings,
      }, null, 2));
    } else {
      io.out(`Pushed "${done.subject}" (${done.sha.slice(0, 7)}) to main for ${date}: ${counts(m.records)}.`);
      io.out(`The commit holds ${done.files.length} files:`);
      for (const f of done.files) io.out(`  ${f}`);
      io.out(rowLine(m.report));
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

// ── The command ──────────────────────────────────────────────────────────────────────────────────

/**
 * The command. Returns the exit code and never exits: 0 valid (written, for a dry run; pushed, for `--push`), 1 invalid, refused or a push that failed, 2 usage or an input that
 * cannot be read.
 */
export async function main(argv: string[] = process.argv.slice(2), io: FrameIo = DEFAULT_IO): Promise<number> {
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
        return refuse(`It is ${t} Taipei. The reading and the dry run run from ${HOURS.from} and by ${HOURS.until}, so that they never meet a morning's run (SPEC §9.3, §8.15).`);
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

    const result: FrameVerifyResult = await verifyLedgerFrame({
      root, inDir: args.inDir, verify: args.verify, fetch: io.fetch, now: io.now, log: io.err,
      stamp: dryRunStamp(date, io.codeCommit ?? headCommit(root)),
    });
    const input = path.resolve(root, args.inDir);
    let dry: DryRunResult | null = null;
    let report: FrameReport | null = null;
    let issues = result.issues;
    if (args.dryRun && result.ok && result.records !== null && result.decided !== null && result.stored !== null) {
      dry = dryRun(root, { contentDir: result.contentDir, config: result.config, records: result.records }, input);
      report = frameReport({ folder: result.folder, records: result.records, decided: result.decided, stored: result.stored, config: result.config, date });
      issues = [...issues, ...dry.issues, ...report.notices];
    }
    const errors = issues.filter((x) => x.severity === "error");
    const ok = errors.length === 0;
    // A dry run that fails leaves no tree of an earlier run to be mistaken for this one (the looks build the site from the tree): it is removed, and the output says so.
    let removed = false;
    if (args.dryRun && dry === null && !ok) {
      const tree = dryRunTree(root, result.contentDir, input, args.batch);
      removed = fs.existsSync(tree);
      fs.rmSync(tree, { recursive: true, force: true });
    }

    if (args.json) {
      io.out(JSON.stringify({
        ok, date, batch: args.batch, verified: args.verify, dry_run: args.dryRun,
        findings: result.records?.findings.map((f) => f.id) ?? [], terms: result.records?.terms.map((x) => x.id) ?? [],
        tree: dry === null ? null : path.relative(root, dry.tree), files: dry?.files ?? [], removed_tree: removed, report,
        errors, warnings: issues.filter((x) => x.severity === "warning"),
      }, null, 2));
    } else {
      for (const issue of issues) io.out(line(issue));
      if (!ok) {
        const n = `${errors.length} error${errors.length === 1 ? "" : "s"}`;
        if (dry !== null) io.out(`${n}: the tree in ${path.relative(root, dry.tree)}/ was written but is not to be used; validateAll() found the errors on it.`);
        else io.out(`${n}: nothing was written.${removed ? ` The dry-run tree of an earlier run (${dryRunDir(args.batch)}/) was removed, so that it cannot be mistaken for this run's.` : ""}`);
      } else if (dry !== null && result.records !== null && report !== null) {
        io.out(`Dry run for ${date}: ${counts(result.records)}.`);
        io.out(`The commit "${commitTitle("ledger_frame", { batch: args.batch })}" would hold ${dry.files.length} files under content/:`);
        for (const f of dry.files) io.out(`  content/${f}`);
        io.out(`Wrote the tree to ${path.relative(root, dry.tree)}/ and validateAll() found no error on it.`);
        for (const l of reportLines(report)) io.out(l);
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

/** The extensions `tsx` and Node add to a started name that has none: `tsx scripts/ledger-frame` runs `scripts/ledger-frame.ts`. */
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
 * What the script does when it is started: takes the stop signals (so that a SIGTERM, SIGINT or SIGHUP during a push rolls it back and frees the lock), watches the output
 * streams for write errors and runs the command. Returns the exit code. Exported so that a test can see the guards installed (`proc` is a stand-in there).
 */
export function start(proc: GuardedProcess & Pick<NodeJS.Process, "stdout" | "stderr" | "exitCode"> = process, argv: string[] = process.argv.slice(2), io: FrameIo = DEFAULT_IO): Promise<number> {
  installStopGuards(proc);
  watchWriteErrors([proc.stdout, proc.stderr], () => { proc.exitCode = 2; }, (text) => { proc.stderr.write(`${text}\n`); });
  return main(argv, io);
}

if (startedAsScript()) void start().then(exitWith);
