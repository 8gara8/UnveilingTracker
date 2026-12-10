// `npm run catchup -- --in seed/catchup [--verify] [--dry-run] [--push] [--date D] [--json]` (SPEC §12.7): checks the 2026 catch-up's files,
// builds the records the push would commit and, for `--dry-run`, writes them into a copy of the content folder. New for this project; Cyber
// has no catch-up. It follows `scripts/ledger-seed.ts` (SPEC §8.13): the `Io` seam, `UsageError`, the strict argument parser, the
// `startedAsScript()` guard and the output-stream handling are that script's, reused by name where it exports them.
//
//   --in DIR       the catch-up folder (`findings/`, `learn/`, `issue.json`), relative to the working directory unless absolute (required)
//   --verify       read every source page (a snapshot in cache/snapshots/, else taken now) and run the page-text checks; without it no page
//                  is read and a warning says so
//   --dry-run      write the records into `logs/dry-run/catchup/` (a copy of the content folder with the catch-up added), run validateAll()
//                  on the copy and print what the commit would hold; a rerun on the same files is byte-identical
//                  A dry run that fails removes the tree of the run before it, so no earlier tree is left to be read as this run's
//   --push         the real publish; built in the next package, so it exits 2 here
//   --date D       the special issue's date (the push day); default today, Taipei
//   --json         print the result as JSON
//
// `--verify` and `--dry-run` take `logs/.lock` and run from 05:30 to 01:40 Taipei, as a `--dry-run --no-deadline` morning does (SPEC §9.3), so
// that they never meet a morning's run or the siblings'. Exit 0 valid, 1 invalid or refused, 2 usage or an input that cannot be read.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ConfigError } from "../lib/config";
import { isValidDate, taipeiToday } from "../lib/dates";
import { validateAll } from "../lib/validate-stored";
import type { ValidationIssue } from "../lib/rules/types";
import { type Io, InputError, UsageError, exitWith, watchWriteErrors } from "./ledger-seed";
import { dryRunStamp, headCommit, verifyCatchUp, wordCounts, type CatchUpRecords, type VerifyResult } from "./lib/catchup";
import { hhmm } from "./lib/clock";
import { acquireLock, releaseLock } from "./lib/lock";

export { InputError, UsageError };

export const USAGE = "Usage: npm run catchup -- --in DIR [--verify] [--dry-run] [--push] [--date D] [--json]";

/** The dry run's tree, relative to the repository root (SPEC §12.7). */
export const DRY_RUN_DIR = "logs/dry-run/catchup";

/** The hours the reading and the dry run keep to, Taipei: from `FROM` to the next day's `UNTIL` (SPEC §9.3, §12.7). */
export const HOURS = { from: "05:30", until: "01:40" } as const;

/** The seam of the command: ledger-seed's `Io`, and a fixed checkout commit for tests (else `git rev-parse HEAD` of the root, or 40 zeros). */
export interface CatchUpIo extends Io {
  codeCommit?: string;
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
 * by `validateAll()`. The tree is removed first, so a rerun on the same files and the same stored content is byte-identical. Until the push
 * package gives `validateAll()` its `{ issue }` publishing target, the copy is judged as stored records only (the special issue and the
 * pieces are archived, not "being published"); the new-record checks of `--verify` have already judged them as new.
 */
export function dryRun(root: string, v: VerifyResult & { records: CatchUpRecords }): DryRunResult {
  const tree = dryRunTree(root, v.contentDir);
  fs.rmSync(tree, { recursive: true, force: true });
  fs.mkdirSync(tree, { recursive: true });
  if (fs.existsSync(v.contentDir)) fs.cpSync(v.contentDir, tree, { recursive: true });
  for (const [rel, text] of v.records.files) writeText(path.join(tree, rel), text);
  const result = validateAll(tree, { config: v.config });
  return { tree, files: [...v.records.files.keys()], issues: result.issues };
}

/** What a run says about the records, for the summary line. */
function counts(records: CatchUpRecords): string {
  const w = wordCounts(records);
  return `${records.findings.length} finding${records.findings.length === 1 ? "" : "s"}, ${records.learn.length} Learn piece${records.learn.length === 1 ? "" : "s"}, `
    + `${records.terms.length} new term${records.terms.length === 1 ? "" : "s"}, the special issue (${w.issue} words)`;
}

/**
 * The command. Returns the exit code and never exits: 0 valid (and written, for a dry run), 1 invalid or refused, 2 usage or an input that
 * cannot be read.
 */
export async function main(argv: string[] = process.argv.slice(2), io: CatchUpIo = DEFAULT_IO): Promise<number> {
  let lockFile: string | null = null;
  try {
    const args = parse(argv);
    if (args.push) throw new InputError("--push is not built yet: the push is built in the next package. Use --verify and --dry-run until then.");
    const root = path.resolve(io.root ?? process.cwd());
    const clock = io.now ?? (() => Date.now());
    const date = args.date ?? taipeiToday(new Date(clock()));

    const reads = args.verify || args.dryRun;
    if (reads) {
      const t = hhmm(clock());
      const refuse = (message: string): number => {
        if (args.json) io.out(JSON.stringify({ ok: false, refused: message }, null, 2));
        else io.out(`REFUSED ${message}`);
        return 1;
      };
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

    if (args.json) {
      io.out(JSON.stringify({
        ok, date, verified: args.verify, dry_run: args.dryRun,
        findings: result.records?.findings.map((f) => f.id) ?? [], learn: result.records?.learn.map((p) => p.id) ?? [],
        tree: dry === null ? null : path.relative(root, dry.tree), files: dry?.files ?? [], removed_tree: removed,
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

if (startedAsScript()) {
  watchWriteErrors([process.stdout, process.stderr], () => { process.exitCode = 2; }, (text) => { process.stderr.write(`${text}\n`); });
  main().then(exitWith);
}
