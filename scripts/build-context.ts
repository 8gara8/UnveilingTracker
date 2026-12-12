// `tsx scripts/build-context.ts --date D [--issue] [--deadline HH:MM] [--out FILE]` (SPEC §8.5): for manual and dry runs, writes what the
// morning builds in memory for the English pass. Without `--issue` that is the filing context (§4.15, lib/context.ts `buildContext()`),
// default `drafts/context.json`, from packs/D.json, the day's metrics (committed, else staged), every stored finding, the stored
// corrections, the stored issues, the stored reports, config/ and logs/D.recheck.json when it exists. With `--issue` it is the issue context
// (`buildIssueContext()`), default `drafts/issue-context.json`, for a Saturday D, from config/, every stored finding, correction, issue and
// Learn piece, the briefs and day files dated D − 6 to D and the day's metrics (committed, else staged); a date that is not a Saturday is a
// usage error. `--deadline` is HH:MM Taipei on D and defaults to now + 30 min. `--date` is required. Exit 0 written, 1 error (a missing or
// unusable input, or a live run holding logs/.lock while the file named is one that run reads its context from: drafts/context.json or
// logs/D.context.json, and with `--issue` drafts/issue-context.json or logs/D.issue-context.json), 2 usage. `--zh`, the Chinese context
// (SPEC §4.6), is P6's: it is refused as a usage error here, and P6 adds `buildZhContext()` to lib/context.ts and its branch to this file.
//
// Cyber's scripts/build-context.ts at the fork commit 3ced1fb, adapted: this project's inputs (every finding, the stored reports) in
// place of Cyber's flaw, region and standing-story reads; the re-check's proposals, flagged records and reports come from
// `readRecheckLog()` (scripts/recheck.ts); `--date` has no default; no size trim. `readContextInput()` and `readIssueContextInput()` are the
// reading itself, so that the morning's stages and this CLI cannot read differently.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ZodError } from "zod";
import { CONFIG_DIR, loadConfig } from "../lib/config";
import { buildContext, buildIssueContext, type ContextInput, type IssueContextInput } from "../lib/context";
import { at, isSaturday, isValidDate } from "../lib/dates";
import { metricsFor, readBrief, readCorrections, readFindings, readHistory, readReports } from "../lib/run-inputs";
import { Pack } from "../lib/schema/pack";
import { readIssues, readLearnPieces } from "../lib/stored-records";
import { MIN, hhmm, type Clock } from "./lib/clock";
import { STALE_AFTER_MS } from "./lib/lock";
import { runPaths } from "./lib/paths";
import { readRecheckLog } from "./recheck";

const USAGE = "Usage: tsx scripts/build-context.ts --date YYYY-MM-DD [--issue] [--deadline HH:MM] [--out FILE]";
const ZH_REFUSED = "--zh builds the Chinese pass's context, which this version does not have: the Chinese pass is P6's (SPEC §8.5, §10 P6).";
const DEFAULT_DEADLINE_MS = 30 * MIN;
/** The days before D that the issue's window reads besides D's own file: D minus 6 to D minus 1 (SPEC §4.15 "IssueContext"). */
const ISSUE_WINDOW_DAYS = 6;

/**
 * The run that holds the run lock right now: its `started` time when logs/.lock names a live process and is under two hours old,
 * else null (no lock, an unreadable one, a dead process or a stale one). Reads only, so it can never take the lock a starting
 * run is about to take (scripts/lib/lock.ts `acquireLock()` reads the lock the same way).
 */
function liveLockStart(file: string, nowMs: number): string | null {
  let holder: { pid?: unknown; started?: unknown };
  try {
    holder = JSON.parse(fs.readFileSync(file, "utf8")) as typeof holder;
  } catch {
    return null;
  }
  if (typeof holder.pid !== "number" || typeof holder.started !== "string" || !(nowMs - Date.parse(holder.started) < STALE_AFTER_MS)) return null;
  try {
    process.kill(holder.pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EPERM") return null;
  }
  return holder.started;
}

/** A message about an error that holds no text of the data it read: a Zod error is summarised by its count and first path. */
function reason(err: unknown): string {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return `the data breaks its schema (${err.issues.length} problem${err.issues.length === 1 ? "" : "s"}${first ? `, first at ${first.path.join(".") || "the top"}` : ""}).`;
  }
  return (err instanceof Error ? err.message : String(err)).split("\n")[0]!.slice(0, 300);
}

/** packs/D.json parsed with the schema; an Error with a fixed message when it is missing, not JSON or breaks the schema. */
function readPack(file: string, rel: string, date: string): Pack {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new Error(`${rel} is missing: run npm run collect -- --date ${date} first.`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`${rel} is not JSON.`);
  }
  const parsed = Pack.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new Error(`${rel} breaks its schema (${parsed.error.issues.length} problem${parsed.error.issues.length === 1 ? "" : "s"}${first ? `, first at ${first.path.join(".") || "the top"}` : ""}).`);
  }
  return parsed.data;
}

/**
 * What the English pass's context is built from (SPEC §4.15, §8.5), read from `root` for edition date `date`: the pack; the day's
 * metrics, committed else staged (an Error when neither exists); every stored finding; the stored corrections; the stored issues (which date a
 * catch-up finding); the reports, which are the re-check's list after intake when logs/D.recheck.json holds one, else the stored ones; and the
 * re-check's rung proposals and flagged records (`recheck` null when there is no usable log). The filing context reads no brief: `recent_findings`
 * reads each finding's own `briefs`. `log` gets the readers' lines (a record left out as unreadable) and one line for a log that exists but
 * cannot be used. Reads files only: no clock, no network.
 */
export function readContextInput(o: { root: string; date: string; deadline: number; log?: (line: string) => void }): ContextInput {
  const log = o.log ?? (() => {});
  const p = runPaths(o.root, o.date);
  const config = loadConfig(path.join(p.root, CONFIG_DIR));
  const pack = readPack(p.pack, path.relative(p.root, p.pack), o.date);
  const m = metricsFor(p.root, p.content, o.date);
  if (!m) throw new Error(`metrics/${o.date}.json is neither committed nor staged in ${path.relative(p.root, p.staged)}.`);
  const recheck = readRecheckLog(p.root, o.date);
  if (recheck === null && fs.existsSync(p.recheck)) log(`build-context: ${path.relative(p.root, p.recheck)} is not usable, so the context carries no re-check.`);
  return {
    date: o.date,
    deadline: o.deadline,
    pack,
    metrics: m.metrics,
    config,
    findings: readFindings(p.content, log),
    corrections: readCorrections(p.content)?.corrections ?? [],
    // The stored issues date a catch-up finding for `recent_findings` (SPEC §4.16 "Duplicates on later mornings"); [] until the catch-up publishes one.
    issues: readIssues(p.content, log),
    reports: recheck?.reports ?? readReports(p.content)?.reports ?? [],
    recheck: recheck === null ? null : { proposals: recheck.proposals, flagged: recheck.flagged },
  };
}

/**
 * The issue context's inputs for a Saturday (SPEC §4.15, §8.5): the config, every stored finding, correction, issue and Learn piece, the briefs
 * and day files dated D minus 6 to D (oldest first, D's own file last) and `metrics/D.json`, committed else staged (an Error whose message names
 * it when neither exists). `contentDir` is the folder the stored records are read from, default the run's content folder (`runPaths(root, date).content`);
 * a dry run passes its dry-run copy (`runPaths(root, date).dryRunCopy`), where stage 9 wrote D's day file and `content/` does not hold it. `log`
 * gets the readers' lines. Reads files only: no clock, no network.
 */
export function readIssueContextInput(o: { root: string; date: string; builtAt: number; deadline: number; contentDir?: string; log?: (line: string) => void }): IssueContextInput {
  const log = o.log ?? (() => {});
  const p = runPaths(o.root, o.date);
  const dir = o.contentDir ?? p.content;
  const config = loadConfig(path.join(p.root, CONFIG_DIR));
  const m = metricsFor(p.root, dir, o.date);
  if (!m) throw new Error(`metrics/${o.date}.json is neither committed nor staged in ${path.relative(p.root, p.staged)}.`);
  const own = readBrief(dir, o.date, log);
  return {
    date: o.date,
    builtAt: o.builtAt,
    deadline: o.deadline,
    config,
    findings: readFindings(dir, log),
    corrections: readCorrections(dir)?.corrections ?? [],
    briefs: [...readHistory(dir, o.date, ISSUE_WINDOW_DAYS, log).reverse(), ...(own === null ? [] : [own])],
    issues: readIssues(dir, log),
    learn: readLearnPieces(dir, log),
    metrics: m.metrics,
  };
}

/** 0 written, 1 error, 2 usage. */
export async function main(argv: string[] = process.argv.slice(2), deps?: { now?: Clock; root?: string }): Promise<number> {
  const now = deps?.now ?? Date.now;
  const root = path.resolve(deps?.root ?? process.cwd());
  let values: { date?: string; deadline?: string; out?: string; zh?: boolean; issue?: boolean };
  try {
    ({ values } = parseArgs({
      args: argv,
      options: { date: { type: "string" }, deadline: { type: "string" }, out: { type: "string" }, zh: { type: "boolean" }, issue: { type: "boolean" } },
      strict: true,
    }));
  } catch {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  if (values.zh) {
    process.stderr.write(`${ZH_REFUSED}\n${USAGE}\n`);
    return 2;
  }
  const date = values.date;
  if (
    date === undefined || !isValidDate(date) || values.out === "" ||
    (values.deadline !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(values.deadline)) ||
    (values.issue === true && !isSaturday(date))
  ) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  const p = runPaths(root, date);
  const issue = values.issue === true;
  const copy = issue ? p.issueContextCopy : p.contextCopy;
  const out = path.resolve(root, values.out ?? path.relative(root, copy));
  // The two files a run reads its context from (the agent's drafts/context.json, the validator's copy in logs/; the issue's two beside them) are
  // not rewritten under a run that is using them: a manual context built then would change what the agent reads (SPEC §8.2 stages 6 and 9a).
  // Another --out is free.
  const started = out === copy || out === (issue ? p.issueContextLog : p.contextLog) ? liveLockStart(p.lock, now()) : null;
  if (started !== null) {
    process.stderr.write(`build-context: a run holds ${path.relative(root, p.lock)} (started ${hhmm(Date.parse(started))}) and ${path.relative(root, out)} is its input, so nothing was written; use --out for another file.\n`);
    return 1;
  }
  try {
    const log = (line: string): void => { process.stderr.write(`${line}\n`); };
    const builtAt = now();
    const deadline = values.deadline ? at(date, values.deadline) : builtAt + DEFAULT_DEADLINE_MS;
    const built = issue
      ? buildIssueContext(readIssueContextInput({ root, date, builtAt, deadline, log }), log)
      : buildContext(readContextInput({ root, date, deadline, log }), log);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, built.text);
    process.stdout.write(`Wrote ${path.relative(root, out) || out} (${Buffer.byteLength(built.text)} bytes).\n`);
    return 0;
  } catch (err) {
    process.stderr.write(`build-context: ${reason(err)}\n`);
    return 1;
  }
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) void main().then((code) => { process.exitCode = code; });
