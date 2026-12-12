// The only direct writer of content/ on main (SPEC §8.7): the status, data-only, full, state and issue commits, pushPending() and
// dropPendingEditions(), and the CLI for the manual steps NEXT_STEP names (the full edition, the data-only edition, the state and, from R3,
// the Saturday issue: `--issue`).
//
// Every call runs §8.7's steps: (1) the target check, (2) syncMain, (3) idempotency on the synced tree, (4) compose in memory
// (lib/apply.ts and lib/data-only.ts are pure: this file reads the stored records and writes the files they return), (5) write
// each file through its schema (staged files byte for byte), (6) validateAll on the tree as it will stand, restoring what this
// call wrote on any error, (7) commit only the listed paths, (8) push within the deadline, with one fetch and rebase on a
// non-fast-forward rejection, and (9) the confirm, where an edition commit that is not on GitHub is reset away. Edition calls cap
// the deadline at publishUntil and confirm and reset with a second git handle that has no deadline. A dry run runs no git command
// and does steps 3 to 6 in logs/dry-run/D/. The push loop checks what a rebase would write the way syncMain() does: its clash check
// reads the incoming commits with --no-renames, and straight after its rebase it resets main to where the loop started and
// refuses when a rebased commit touches a path outside the content layout.
//
// English first (SPEC §0.4 row 345): every edition this version publishes is English-only (`languages.zh` false). The Chinese
// join is P6's: `publishFull()` takes an optional `zh` (always null in P3, which `applyDraft()` refuses otherwise), the commit
// subject's `, English-only` follows the brief's own `languages.zh`, and the manual CLI looks at no Chinese draft (it says so).
//
// Cyber's scripts/publish.ts at the fork commit 3ced1fb, adapted: the commit forms and subjects are this project's (§8.7's
// table), the stored records are read into a `StoredWorld` and composed by `applyDraft()` and `composeDataOnly()` (Cyber's
// composers read the folder themselves), the layout is `classifyPath()`'s, a finding the composer drops is deleted in the same
// commit, and the push loop and `pushPending()` gained the checks above. Cyber's domain parts and its soft pass in the manual path
// are not here, so `dropPendingEditions()` has nothing to make again after its reset and the manual CLI validates the draft with
// `validateDay()`.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import {
  ApplyError, applyDraft, lateOf, missingPaceInput, paceInputOf, type ApplyInput, type ContentChanges, type ScriptInput, type SnapshotHashes, type StoredWorld, type ZhJoin,
} from "../lib/apply";
import { applyIssue, rollbackIssue, type ApplyIssueInput, type IssueChanges } from "../lib/apply-issue";
import { heldLockLine } from "../lib/chat";
import { CONFIG_DIR, loadConfig, type LoadedConfig } from "../lib/config";
import { composeDataOnly, type DataOnlyChanges, type DataOnlyInput } from "../lib/data-only";
import { at, isSaturday, isValidDate, taipeiTimestamp } from "../lib/dates";
import { cachePaths } from "../lib/feeds/cache";
import { FRAME_BATCH_MAX, FRAME_BATCH_PATTERN, FRAME_SUBJECT_PREFIX, isFrameBatch } from "../lib/frame-batch";
import { byCodeUnit } from "../lib/ids";
import { jsonText } from "../lib/json";
import { readIssues, readLearnPieces, unreadableRecords } from "../lib/stored-records";
import { dataCutoff } from "../lib/metrics/pace";
import { classifyPath } from "../lib/rules/published";
import { contextFindingIds } from "../lib/rules/views";
import {
  metricsFor, readArchiveIndex, readBrief, readCorrections, readFindings, readGlossary, readReports, readStatus,
} from "../lib/run-inputs";
import { Brief } from "../lib/schema/brief";
import { ID_PATTERNS, ISSUE_ID_MAX } from "../lib/schema/common";
import { AgentContext, FilingContext, IssueContext } from "../lib/schema/context";
import type { DraftDay } from "../lib/schema/draft";
import type { DraftIssue } from "../lib/schema/draft-issue";
import { Finding } from "../lib/schema/finding";
import { Issue } from "../lib/schema/issue";
import { LearnPiece } from "../lib/schema/learn";
import { PaceWeeklyFile } from "../lib/schema/metrics";
import { ArchiveIndex, CorrectionsFile, Evidence, ReportsFile, type Report } from "../lib/schema/misc";
import { GlossaryFile } from "../lib/schema/glossary";
import { Pack } from "../lib/schema/pack";
import { RUN_OUTCOMES, RunRecord, type RunOutcome } from "../lib/schema/status";
import { contentDir } from "../lib/site";
import { validateAll, validateDay, type AllOptions, type AllResult, type StoredRecords } from "../lib/validate";
import { issueCitedUrls, validateIssueDraft } from "../lib/validate-issue";
import { feedLabel } from "../lib/vocab";
import { isCandidateFeed } from "./lib/feeds";
import { P3_LIMITS, realDeadline, type Clock } from "./lib/clock";
import { ensureIdentity, git, GitError, pathsOutside, porcelainPaths, SyncError, syncMain, type Git, type Layout as GitLayout } from "./lib/git";
import { acquireLock, releaseLock } from "./lib/lock";
import { runPaths } from "./lib/paths";
import { citedUrls, readSnapshot, snapshotHashes, type Snapshot } from "./lib/snapshot";
import { readRecheckLog } from "./recheck";
import { closeRecord, failedFeedNames, newRunRecord, runIdFor, setStage, statusFileText, zhNotRun } from "./lib/status";
import { beforeEarlierRun } from "./lib/validate-loop";
import { findingIdsIn, InputError, readStoredRecords, readStoredWorld } from "./validate";

/**
 * "compose": `applyDraft()`, `composeDataOnly()` or `applyIssue()` could not build the edition (an ApplyError), nothing written. "not a Saturday" and
 * "no day file" are `publishIssue()`'s own refusals (SPEC §8.7): the issue is for a Saturday, and it is written on that morning's stored day file.
 */
export type PublishCode =
  | "wrong repository" | "too late" | "already published" | "validation" | "push" | "pending edition" | "pending commits" | "compose" | "not a Saturday" | "no day file";

/** A code-only error: message === code; `codes` holds rule codes only (validation), never messages. */
export class PublishError extends Error {
  constructor(readonly code: PublishCode, readonly codes: readonly string[] = []) {
    super(code);
    this.name = "PublishError";
  }
}

/** Re-export of git.ts Layout: a repo-relative path to whether sync and commit accept it. */
export type Layout = GitLayout;

/**
 * SPEC §3 and §4.5: content/briefs/D.json (a brief or a day file), content/findings/<id>.json, content/issues/<id>.json,
 * content/learn/<id>.json, content/metrics/D.json, content/metrics/inputs/D.json, content/status/D.json, content/state/pace-weekly.json,
 * content/glossary.json, content/corrections.json, content/reports.json and content/archive-index.json. Nothing else. `classifyPath()`
 * (lib/rules/published.ts) is the one list, so the validator's FILE_LAYOUT and this refusal cannot differ.
 */
export const CONTENT_LAYOUT: Layout = (repoRelativePath: string): boolean =>
  repoRelativePath.startsWith("content/") && classifyPath(repoRelativePath.slice("content/".length)) !== null;

export type CommitArgs = {
  data_only: { date: string };
  full: { date: string; edition: "full" | "partial"; englishOnly: boolean };
  status_started: { date: string; runId: string };
  status_finished: { date: string; runId: string; outcome: RunOutcome };
  status_retry: { date: string; runId: string; outcome: RunOutcome; retryId: string };
  state: { cutoff: string };
  /** The 2026 catch-up's one commit (SPEC §8.14 "The push"): the special issue's id, which must be one (§4.3's special-id pattern). */
  catch_up: { issue: string };
  /** The 2026 Landmark frame's commit for one batch (SPEC §8.15): the batch's name (lib/frame-batch.ts), which is all its subject holds. */
  ledger_frame: { batch: string };
  /** The Saturday issue's commit (SPEC §8.7 "Commit forms"): the issue's date, which is all its subject holds. */
  issue: { date: string };
};

/** The run id or outcome of a status subject, checked where the subject is made: a subject holds dates, run ids and outcomes and nothing else. */
function subjectPart(what: "a run id" | "an outcome" | "a special issue id" | "a ledger-frame batch", value: string, ok: boolean): string {
  if (!ok) throw new Error(`commitTitle: not ${what}: ${JSON.stringify(value).slice(0, 40)}`);
  return value;
}
const runIdIn = (v: string): string => subjectPart("a run id", v, ID_PATTERNS.runId.test(v));
const outcomeIn = (v: string): string => subjectPart("an outcome", v, (RUN_OUTCOMES as readonly string[]).includes(v));

/** §8.7's commit subjects: dates, run ids and outcomes only, never model text (a run id or outcome that is not one is refused). */
export function commitTitle<K extends keyof CommitArgs>(kind: K, args: CommitArgs[K]): string {
  if (kind === "catch_up") {
    // The catch-up's subject holds the special issue's id and nothing else: an id that is no special id (a date, a word with a space or a line
    // break in it, one past `ISSUE_ID_MAX`) is refused where the subject is made, so no model text can reach it.
    const id = (args as CommitArgs["catch_up"]).issue;
    return `catch-up: ${subjectPart("a special issue id", typeof id === "string" ? id : String(id), typeof id === "string" && ID_PATTERNS.specialIssue.test(id) && id.length <= ISSUE_ID_MAX)}`;
  }
  if (kind === "ledger_frame") {
    // The frame's subject holds the batch's name and nothing else (SPEC §8.15): a name that is no batch (a path, a space, a line break, a capital, one past
    // FRAME_BATCH_MAX) is refused where the subject is made, so no page or model text can reach it.
    const batch = (args as CommitArgs["ledger_frame"]).batch;
    return `${FRAME_SUBJECT_PREFIX}${subjectPart("a ledger-frame batch", typeof batch === "string" ? batch : String(batch), isFrameBatch(batch))}`;
  }
  const a = args as Exclude<CommitArgs[keyof CommitArgs], CommitArgs["catch_up"] | CommitArgs["ledger_frame"]>;
  const date = "date" in a ? a.date : a.cutoff;
  if (!isValidDate(date)) throw new Error(`commitTitle: not a valid date: ${JSON.stringify(date)}`);
  switch (kind) {
    case "data_only":
      return `data-only: ${date}`;
    case "full": {
      const f = a as CommitArgs["full"];
      if (f.edition !== "full" && f.edition !== "partial") throw new Error(`commitTitle: not an edition: ${JSON.stringify(String(f.edition)).slice(0, 40)}`);
      return `edition: ${date} (${f.edition}${f.englishOnly ? ", English-only" : ""})`;
    }
    case "status_started":
      return `status: ${date} · run ${runIdIn((a as CommitArgs["status_started"]).runId)} started`;
    case "status_finished": {
      const e = a as CommitArgs["status_finished"];
      return `status: ${date} · run ${runIdIn(e.runId)} finished (${outcomeIn(e.outcome)})`;
    }
    case "status_retry": {
      const r = a as CommitArgs["status_retry"];
      return `status: ${date} · run ${runIdIn(r.runId)} finished (${outcomeIn(r.outcome)}); retry ${runIdIn(r.retryId)} started`;
    }
    case "state":
      return `state: pace to ${date}`;
    case "issue":
      return `issue: ${date}`;
    default:
      throw new Error(`commitTitle: unknown kind ${String(kind)}`);
  }
}

/** Every commit subject publish makes (§8.7 test 6). */
export const COMMIT_RE = new RegExp(
  "^(?:status: \\d{4}-\\d{2}-\\d{2} · run \\d{8}-\\d{6} (?:started|finished \\([a-z_]+\\)(?:; retry \\d{8}-\\d{6} started)?)"
  + "|data-only: \\d{4}-\\d{2}-\\d{2}"
  + "|edition: \\d{4}-\\d{2}-\\d{2} \\((?:full|partial)(?:, English-only)?\\)"
  + "|state: pace to \\d{4}-\\d{2}-\\d{2}"
  + "|issue: \\d{4}-\\d{2}-\\d{2}"
  // A special issue's id (§4.3): a year, a hyphen, a letter and up to 34 more lower-case letters, digits and hyphens (at most ISSUE_ID_MAX characters).
  + "|catch-up: \\d{4}-[a-z][a-z0-9-]{0,34}"
  // A ledger-frame batch's name (lib/frame-batch.ts): the lookahead holds it to FRAME_BATCH_MAX characters, the pattern to words joined by single hyphens.
  + `|${FRAME_SUBJECT_PREFIX}(?=[a-z0-9-]{1,${FRAME_BATCH_MAX}}$)${FRAME_BATCH_PATTERN})$`,
);

/**
 * A data-only, full edition or issue commit: the subjects `pushPending()` refuses and `dropPendingEditions()` drops (SPEC §8.7). A `state:`, `catch-up:` or
 * `ledger-frame:` commit is not one: `publishCatchUp()` and `publishFrame()` drop their own commit when its push fails (§8.14, §8.15), so none waits for the morning's
 * `pushPending()`, which pushes a lone one that a kill left behind.
 */
export const isEditionSubject = (subject: string): boolean => subject.startsWith("data-only: ") || subject.startsWith("edition: ") || subject.startsWith("issue: ");

export interface PublishOptions {
  root: string;
  date: string;
  /** Epoch ms on `now`'s clock. Edition calls cap it at publishUntil = at(date, schedule.publish_until). */
  deadline: number;
  now: Clock;
  dryRun: boolean;
  /** Dry runs only: replace logs/dry-run/D/ with a fresh copy of contentDir() first (the run's first call). */
  freshCopy?: boolean;
  /** An origin URL that counts as repos.repo (tests: the bare remote's path). */
  repo?: string;
  /** The config the run loaded at its start. */
  config: LoadedConfig;
  /** This run's records, oldest first; the last is the current one. Written onto status/D.json by run_id (replace in place, else append). */
  records: readonly RunRecord[];
  log?: (line: string) => void;
  /** The push retries' wait (default realSleep); tests pass an instant one. */
  sleep?: Sleep;
}

/** Waits `ms` milliseconds. */
export type Sleep = (ms: number) => Promise<void>;
/** The production wait: a real timer. */
export const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** §8.7 step 8: the waits before the second, third and fourth push. */
export const PUSH_RETRY_MS: readonly number[] = [2_000, 4_000, 8_000];

export interface PublishResult {
  /** null in a dry run, and when the call's files equal the tree (no commit). */
  sha: string | null;
  /** taipeiTimestamp(now()) at compose time. */
  publishedAt: string;
  /** The last record as written to status/D.json (edition, data_only_published_at or full_published_at set by an edition call). */
  record: RunRecord;
  /** The repo-relative paths the call wrote (content/...), in the order written. */
  files: string[];
}

export interface PublishDeps {
  /** default lib/data-only.ts */
  composeDataOnly?: typeof composeDataOnly;
  /** default lib/apply.ts */
  applyDraft?: typeof applyDraft;
  /** default lib/apply-issue.ts */
  applyIssue?: typeof applyIssue;
  /** default validateAll */
  validateTree?: (dir: string, opts: AllOptions) => AllResult;
}

// ── Shared steps ─────────────────────────────────────────────────────────────────────────────────────

/** The CLI's usage line (§8.7). */
export const USAGE = "Usage: tsx scripts/publish.ts --date YYYY-MM-DD [--data-only | --state | --issue] [--force] [--dry-run]";
/** Every CLI mode's first check (§8.7, Appendix C). */
export const NOT_ARM64 = "Not native arm64: put /opt/homebrew/bin first on the PATH (SPEC Appendix C).";
/** The CLI's refusal of an edition after publishUntil. */
export const tooLateLine = (publishUntilHhmm: string): string => `Too late: nothing is published after ${publishUntilHhmm}.`;
/** What the CLI says of the language, since the Chinese pass is P6's (SPEC §10 P6). */
export const ENGLISH_ONLY_LINE = "English-only edition: this version builds no Chinese edition (SPEC §10 P6).";

/** publishUntil for edition date D: at(D, schedule.publish_until), epoch ms. */
export function publishUntil(config: LoadedConfig, date: string): number {
  return at(date, config.run.schedule.publish_until);
}

/**
 * Whether `url` (origin's URL) is the repository `repo` ("owner/name") on GitHub, in its https, ssh or scp form, with or without
 * `.git`; or, when given, exactly `alt` (the tests' bare remote).
 */
export function originMatches(url: string, repo: string, alt?: string): boolean {
  const u = url.trim();
  const bare = (s: string) => s.replace(/\/+$/, "");
  if (alt !== undefined && alt !== "" && bare(u) === bare(alt.trim())) return true;
  const m = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(u);
  return m !== null && m[1]!.toLowerCase() === repo.toLowerCase();
}

/** The dates that have a briefs/YYYY-MM-DD.json file in `dir`, oldest first. */
function briefDates(dir: string): string[] {
  const briefs = path.join(dir, "briefs");
  if (!fs.existsSync(briefs)) return [];
  return fs.readdirSync(briefs).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).map((n) => n.slice(0, 10)).filter(isValidDate).sort();
}

const lines = (s: string): string[] => s.split("\n").map((l) => l.trim()).filter(Boolean);
const nulSplit = (s: string): string[] => s.split("\0").filter(Boolean);
const sha7 = (sha: string) => sha.slice(0, 7);
const statusRel = (date: string) => `status/${date}.json`;
const STATE_REL = "state/pace-weekly.json";
const NON_FAST_FORWARD_RE = /\((?:fetch first|non-fast-forward)\)|non-fast-forward/;

type Bytes = string | Buffer;
/** Content-relative path to the bytes to write, or null to delete the file. */
type Files = Map<string, Bytes | null>;

interface Ctx {
  root: string;
  /** The folder steps 3 to 6 run in: <root>/content, or logs/dry-run/D/ in a dry run. */
  dir: string;
  /** Deadline-capped; null in a dry run. */
  g: Git | null;
  /** No deadline: the confirm, the reset and the clean-ups; null in a dry run. */
  free: Git | null;
  date: string;
  dryRun: boolean;
  edition: boolean;
  /** What an edition-like call is named in the log (default "edition"; the catch-up's is "catch-up"). */
  what?: string;
  log: (line: string) => void;
  sleep: Sleep;
}

interface Plan {
  files: Files;
  title: string;
  validate: AllOptions;
  /** The commit holds exactly these files: when it would hold any other (a path that was staged), the call is refused before it commits (the catch-up's). */
  exact?: boolean;
}

type OpenOptions = Pick<PublishOptions, "root" | "date" | "deadline" | "now" | "dryRun" | "freshCopy" | "repo" | "config" | "log" | "sleep">;

/** Step 1: this checkout is the content repository's main, with its content folder at <root>/content. */
async function checkTarget(g: Git, root: string, config: LoadedConfig, repo?: string): Promise<void> {
  const wrong = () => new PublishError("wrong repository");
  if (path.resolve(root, contentDir()) !== path.join(root, "content")) throw wrong();
  const ask = async (args: string[]): Promise<string> => {
    try {
      return await g(args);
    } catch (e) {
      // A command refused for the deadline is not a wrong repository.
      if (e instanceof GitError && /not started/.test(e.message)) throw e;
      throw wrong();
    }
  };
  const top = await ask(["rev-parse", "--show-toplevel"]);
  let same = false;
  try {
    same = fs.realpathSync(top) === fs.realpathSync(root);
  } catch {
    same = false;
  }
  if (!same) throw wrong();
  if (!originMatches(await ask(["remote", "get-url", "origin"]), config.run.repos.repo, repo)) throw wrong();
  if ((await ask(["rev-parse", "--abbrev-ref", "HEAD"])) !== config.run.repos.branch) throw wrong();
}

/** Whether the content folder and a dry run's copy of it (`paths.dryRunCopy`) are one folder or one holds the other (§8.7); daily.ts refuses such a dry run up front (§8.2). */
export function dryRunOverlap(src: string, copy: string): boolean {
  return src === copy || copy.startsWith(`${src}${path.sep}`) || src.startsWith(`${copy}${path.sep}`);
}

/** The dry run's copy of the content folder (§8.7): replaced when `fresh`, else made only if missing. */
function dryRunDir(root: string, date: string, fresh: boolean): string {
  const p = runPaths(root, date);
  const src = p.content;
  const copy = p.dryRunCopy;
  if (dryRunOverlap(src, copy)) {
    throw new Error(`publish: the content folder ${src} and the dry-run copy ${copy} overlap`);
  }
  if (fresh) fs.rmSync(copy, { recursive: true, force: true });
  if (!fs.existsSync(copy)) {
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    if (fs.existsSync(src)) fs.cpSync(src, copy, { recursive: true });
    else fs.mkdirSync(copy, { recursive: true });
  }
  return copy;
}

/** Steps 1 and 2 (or the dry-run copy), with the edition calls' too-late refusal and capped deadline. */
async function open(o: OpenOptions, edition: boolean): Promise<Ctx> {
  const root = path.resolve(o.root);
  const log = o.log ?? (() => {});
  const sleep = o.sleep ?? realSleep;
  if (!isValidDate(o.date)) throw new Error(`publish: not a valid date: ${JSON.stringify(o.date)}`);
  if (o.dryRun) {
    return { root, dir: dryRunDir(root, o.date, !!o.freshCopy), g: null, free: null, date: o.date, dryRun: true, edition, log, sleep };
  }
  let deadline = o.deadline;
  if (edition) {
    const until = publishUntil(o.config, o.date);
    if (o.now() >= until) throw new PublishError("too late");
    deadline = Math.min(deadline, until);
  }
  const g = git(root, { deadline: realDeadline(o.now, deadline) });
  await checkTarget(g, root, o.config, o.repo);
  await syncMain(g, CONTENT_LAYOUT);
  return { root, dir: path.join(root, "content"), g, free: git(root), date: o.date, dryRun: false, edition, log, sleep };
}

interface Written {
  rel: string;
  before: Buffer | null;
}

/**
 * Step 5: writes (or deletes) the files, pushing what each path held before onto `out` ahead of the write, so a failed call can put
 * it back. `out` is the caller's, so that a write that throws part-way still leaves the record of every file touched so far.
 */
function writeFiles(dir: string, files: Files, out: Written[]): void {
  for (const [rel, bytes] of files) {
    const file = path.join(dir, rel);
    out.push({ rel, before: fs.existsSync(file) ? fs.readFileSync(file) : null });
    if (bytes === null) {
      fs.rmSync(file, { force: true });
      continue;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }
}

/** Puts back what writeFiles() replaced or deleted and removes what it added (the §8.7 step 6 restore). */
function restore(dir: string, written: readonly Written[]): void {
  for (const w of [...written].reverse()) {
    const file = path.join(dir, w.rel);
    if (w.before === null) fs.rmSync(file, { force: true });
    else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, w.before);
    }
  }
}

/** Step 6: throws PublishError("validation", codes) on any error; the caller restores. */
function check(ctx: Ctx, opts: AllOptions, deps: PublishDeps): void {
  const r = (deps.validateTree ?? validateAll)(ctx.dir, opts);
  if (r.errors.length === 0) return;
  for (const e of r.errors.slice(0, 5)) ctx.log(`Validation: ${e.code} at ${e.path}`);
  throw new PublishError("validation", [...new Set(r.errors.map((e) => e.code))].sort());
}

/** One `git ls-remote` on a deadline-free handle: is origin's main exactly `sha`? */
async function confirm(free: Git, sha: string): Promise<boolean> {
  try {
    const line = await free(["ls-remote", "origin", "refs/heads/main"], P3_LIMITS.confirmMs);
    return line.split(/\s+/)[0] === sha;
  } catch {
    return false;
  }
}

/**
 * Step 8: push within g's deadline, retrying after PUSH_RETRY_MS (2, 4 and 8 s, waited through `sleep`). A non-fast-forward
 * rejection fetches and rebases once when the incoming commits touch none of `paths`: the clash check reads them with
 * --no-renames, so a path of this commit that origin has moved counts as touched. Straight after the rebase, before
 * `revalidate()`, `pathsOutside()` reads what the rebased commits touch, and when one touches a path outside the content layout
 * (a local edit followed a file that origin moved out of it) main is reset to where the loop started and a SyncError is thrown.
 * That reset and a failed rebase's abort use the deadline-free handle, so they still run once the run's deadline has passed.
 */
async function pushLoop(g: Git, free: Git, paths: ReadonlySet<string>, revalidate: () => void, sleep: Sleep): Promise<void> {
  const delays = PUSH_RETRY_MS;
  const start = await free(["rev-parse", "HEAD"]);
  let rebased = false;
  let attempt = 0;
  for (;;) {
    try {
      await g(["push", "origin", "main"], 120_000);
      return;
    } catch (e) {
      if (!rebased && e instanceof GitError && NON_FAST_FORWARD_RE.test(e.message)) {
        rebased = true;
        await g(["fetch", "origin", "main"], P3_LIMITS.gitMs);
        const clash = nulSplit(await g(["diff", "--no-renames", "-z", "--name-only", "HEAD...origin/main"])).filter((p) => paths.has(p));
        if (clash.length) throw new SyncError(`origin's main changed ${clash.slice(0, 3).join(", ")}, which this commit also writes.`);
        try {
          await g(["rebase", "origin/main"]);
        } catch (re) {
          await free(["rebase", "--abort"]).catch(() => {});
          throw new SyncError(`Couldn't put the commit on top of origin's newer main: ${(re as Error).message}`);
        }
        const outside = await pathsOutside(g, CONTENT_LAYOUT);
        if (outside.length) {
          await free(["reset", "-q", "--hard", start]);
          throw new SyncError(`The rebased commits touch ${outside.slice(0, 3).join(", ")}, outside the content layout; main is back at ${sha7(start)}.`);
        }
        revalidate();
        continue;
      }
      const wait = delays[attempt++];
      if (wait === undefined || (g.deadline !== null && Date.now() + wait >= g.deadline)) throw e;
      await sleep(wait);
    }
  }
}

/**
 * Steps 7 to 9 for a written and validated plan. Returns the commit on GitHub, or null when nothing changed. An edition commit that
 * is not on GitHub at the end is reset away (PublishError "push"); any other commit whose push fails stays local for the next push
 * (PublishError "push" too, or the SyncError itself when the loop refused the rebase).
 */
async function land(ctx: Ctx, plan: Plan, written: readonly Written[], deps: PublishDeps): Promise<string | null> {
  const g = ctx.g!;
  const free = ctx.free!;
  const repoPaths = [...plan.files.keys()].map((rel) => `content/${rel}`);
  let before: string | null = null;
  let sha: string;
  try {
    before = await g(["rev-parse", "HEAD"]);
    await ensureIdentity(g);
    await g(["add", "--", ...repoPaths]);
    const staged = await g(["diff", "--cached", "--name-only", "--no-renames", "-z"]);
    if (staged === "") {
      ctx.log("Nothing changed: no commit.");
      return null;
    }
    if (plan.exact) {
      const held = new Set(nulSplit(staged));
      const extra = [...held].filter((p) => !repoPaths.includes(p));
      if (extra.length) throw new Error(`publish: ${extra.slice(0, 3).join(", ")} is staged but is no file of this commit.`);
    }
    await g(["commit", "-q", "-m", plan.title]);
    sha = await g(["rev-parse", "HEAD"]);
  } catch (e) {
    // The tree was clean before the call: put it back as it was.
    const head = await free(["rev-parse", "HEAD"]).catch(() => before);
    if (before !== null && head !== before) await free(["reset", "-q", "--hard", before]).catch(() => {});
    else {
      await free(["reset", "-q"]).catch(() => {});
      restore(ctx.dir, written);
    }
    if (ctx.edition) {
      ctx.log(`The ${ctx.what ?? "edition"} was not committed: ${(e as Error).message.slice(0, 200)}`);
      throw new PublishError("push");
    }
    throw e;
  }

  let pushError: unknown = null;
  try {
    await pushLoop(g, free, new Set(repoPaths), () => check(ctx, plan.validate, deps), ctx.sleep);
  } catch (e) {
    pushError = e;
    ctx.log(`Push of ${sha7(sha)} failed: ${(e as Error).message.slice(0, 200)}`);
  }
  const head = (await free(["rev-parse", "HEAD"]).catch(() => sha)) || sha;
  let landed = pushError === null && (await confirm(free, head));
  if (!landed && ctx.edition) {
    // §8.7 step 9: once more, then the edition commit goes; it never waits locally for a later push.
    landed = await confirm(free, head);
    if (!landed) {
      await free(["reset", "-q", "--hard", "HEAD^"]);
      ctx.log(`${sha7(head)} is not on GitHub: reset away.`);
      if (pushError instanceof PublishError) throw pushError;
      throw new PublishError("push");
    }
  }
  if (!landed) {
    ctx.log(`${sha7(head)} stays local; the next push carries it.`);
    if (pushError instanceof PublishError || pushError instanceof SyncError) throw pushError;
    throw new PublishError("push");
  }
  return head;
}

/** Steps 5 to 9 for a plan: the layout check, write, validate (restore on failure), then commit and push, or the dry run's mirror. */
async function runPlan(ctx: Ctx, plan: Plan, deps: PublishDeps): Promise<string | null> {
  for (const rel of plan.files.keys()) {
    if (!CONTENT_LAYOUT(`content/${rel}`)) throw new Error(`publish: content/${rel} is outside the content layout`);
  }
  const written: Written[] = [];
  try {
    writeFiles(ctx.dir, plan.files, written);
    check(ctx, plan.validate, deps);
  } catch (e) {
    restore(ctx.dir, written);
    throw e;
  }
  if (ctx.dryRun) {
    const status = path.join(ctx.dir, statusRel(ctx.date));
    if (plan.files.has(statusRel(ctx.date)) && fs.existsSync(status)) {
      const mirror = runPaths(ctx.root, ctx.date).statusMirror;
      fs.mkdirSync(path.dirname(mirror), { recursive: true });
      fs.copyFileSync(status, mirror);
    }
    ctx.log(`Dry run: ${plan.title} (${plan.files.size} files in ${path.relative(ctx.root, ctx.dir) || "."}).`);
    return null;
  }
  return land(ctx, plan, written, deps);
}

// ── Inputs ───────────────────────────────────────────────────────────────────────────────────────────

function lastOf(records: readonly RunRecord[]): RunRecord {
  const last = records.at(-1);
  if (!last) throw new Error("publish: no run record to write");
  return last;
}

/** status/D.json as synced, with each record written by run_id (replaced in place, else appended). */
function statusText(dir: string, date: string, records: readonly RunRecord[]): string {
  return statusFileText(date, readStatus(dir, date)?.runs ?? [], records);
}

/** packs/D.json, null when missing or invalid. */
function readPack(root: string, date: string): Pack | null {
  try {
    const p = Pack.parse(JSON.parse(fs.readFileSync(runPaths(root, date).pack, "utf8")));
    return p.date === date ? p : null;
  } catch {
    return null;
  }
}

/** A stored file that is there and gives nothing: publish never replaces what it cannot read (the list it would write would lose it). */
function readable<T>(ctx: Ctx, rel: string, read: () => T | null): T | null {
  const value = read();
  if (value === null && fs.existsSync(path.join(ctx.dir, rel))) {
    ctx.log(`Validation: SCHEMA at ${rel}: the stored file cannot be read.`);
    throw new PublishError("validation", ["SCHEMA"]);
  }
  return value;
}

/**
 * The stored findings, every one: a finding file named for a finding id that cannot be read (it is not JSON, breaks its schema or holds
 * another id) is a validation refusal, as `readable()` makes it for the lists. `readFindings()` leaves such a file out, and a new finding
 * could then take its id, since the ids count from the findings read, and its file would be overwritten and the validation of the tree
 * would pass: a published record gone with no trace but one log line.
 */
function readableFindings(ctx: Ctx): Finding[] {
  const findings = readFindings(ctx.dir, ctx.log);
  const read = new Set(findings.map((f) => f.id));
  let names: string[];
  try {
    names = fs.readdirSync(path.join(ctx.dir, "findings"));
  } catch {
    return findings;
  }
  for (const name of names.sort(byCodeUnit)) {
    const id = name.endsWith(".json") ? name.slice(0, -".json".length) : "";
    if (!ID_PATTERNS.finding.test(id) || read.has(id)) continue;
    ctx.log(`Validation: SCHEMA at findings/${name}: the stored file cannot be read.`);
    throw new PublishError("validation", ["SCHEMA"]);
  }
  return findings;
}

/**
 * The stored issues and Learn pieces (SPEC §4.16), every one: a file of `issues/` or `learn/` that names a record but cannot be read as one is
 * a validation refusal, as `readableFindings()` makes it for a finding, since the archive index lists exactly the stored records and a list
 * made without it would drop its row.
 */
function readableIssuesAndLearn(ctx: Ctx): { issues: Issue[]; learn: LearnPiece[] } {
  for (const rel of unreadableRecords(ctx.dir)) {
    ctx.log(`Validation: SCHEMA at ${rel}: the stored file cannot be read.`);
    throw new PublishError("validation", ["SCHEMA"]);
  }
  return { issues: readIssues(ctx.dir, ctx.log), learn: readLearnPieces(ctx.dir, ctx.log) };
}

/** Every stored record of the synced tree (or the dry run's copy), as `applyDraft()` and `composeDataOnly()` take them. */
function readWorld(ctx: Ctx): StoredWorld {
  const briefs: Brief[] = [];
  for (const d of briefDates(ctx.dir)) {
    const b = readBrief(ctx.dir, d, ctx.log);
    if (b !== null) briefs.push(b);
  }
  return {
    findings: readableFindings(ctx),
    glossary: readable(ctx, "glossary.json", () => readGlossary(ctx.dir))?.terms ?? [],
    corrections: readable(ctx, "corrections.json", () => readCorrections(ctx.dir))?.corrections ?? [],
    reports: readable(ctx, "reports.json", () => readReports(ctx.dir))?.reports ?? [],
    briefs,
    archive: readable(ctx, "archive-index.json", () => readArchiveIndex(ctx.dir)),
    ...readableIssuesAndLearn(ctx),
  };
}

/**
 * The staged metrics and inputs of cache/staged/D/, and with `state` (the default) the Pace state, byte for byte, unless metrics/D.json is already in the
 * tree. The issue's commit joins the metrics file and the inputs manifest alone (SPEC §8.7 "Commit forms"): the Pace state is published by the
 * morning's data-only edition or by `--state`, never by the issue.
 */
function stagedFiles(ctx: Ctx, date: string, o: { state: boolean } = { state: true }): Files {
  const out: Files = new Map();
  if (fs.existsSync(path.join(ctx.dir, "metrics", `${date}.json`))) return out;
  const staged = runPaths(ctx.root, date).staged;
  for (const rel of [`metrics/${date}.json`, `metrics/inputs/${date}.json`, ...(o.state ? [STATE_REL] : [])]) {
    const file = path.join(staged, rel);
    if (fs.existsSync(file)) out.set(rel, fs.readFileSync(file));
  }
  return out;
}

/** The Pace the brief shows: the day's metrics file (committed, else staged), or the fixed missing one when none was staged (E_METRICS). */
function paceOf(ctx: Ctx, date: string) {
  const mf = metricsFor(ctx.root, ctx.dir, date);
  return mf === null ? missingPaceInput(date) : paceInputOf(mf.metrics);
}

/** Runs a composer; an ApplyError is logged (it holds ids, paths and rule codes only) and becomes PublishError("compose") before anything is written. */
function composed<T>(ctx: Ctx, edition: string, compose: () => T): T {
  try {
    return compose();
  } catch (e) {
    if (!(e instanceof ApplyError)) throw e;
    ctx.log(`The ${edition} edition could not be composed: ${e.message.slice(0, 200)}`);
    throw new PublishError("compose");
  }
}

/**
 * The files a composer's result writes: the day file (or an older brief), the findings written, the issues and Learn pieces a removal or a
 * rollback rewrote, and the lists it changed (each only when it did). A file is written through its schema, so a stored record without a key R1
 * added gains its default. What a rerun's rollback takes out is deleted in the same commit (`null`): the findings only the earlier run published
 * (`dropped`), the issue D it wrote (`issuesDropped`) and the Learn pieces only that issue published (`learnDropped`; SPEC §8.7).
 */
function changeFiles(
  brief: Brief, findings: readonly Finding[],
  more: {
    glossary?: GlossaryFile | null; corrections?: CorrectionsFile | null; reports?: ReportsFile | null; issues?: readonly Issue[]; learn?: readonly LearnPiece[];
    rewritten?: readonly Brief[]; dropped?: readonly string[]; issuesDropped?: readonly string[]; learnDropped?: readonly string[];
  },
  archive: ArchiveIndex,
): Files {
  const out: Files = new Map();
  out.set(`briefs/${brief.date}.json`, jsonText(brief, Brief));
  for (const f of findings) out.set(`findings/${f.id}.json`, jsonText(f, Finding));
  for (const x of more.issues ?? []) out.set(`issues/${x.id}.json`, jsonText(x, Issue));
  for (const x of more.learn ?? []) out.set(`learn/${x.id}.json`, jsonText(x, LearnPiece));
  if (more.glossary) out.set("glossary.json", jsonText(more.glossary, GlossaryFile));
  if (more.corrections) out.set("corrections.json", jsonText(more.corrections, CorrectionsFile));
  if (more.reports) out.set("reports.json", jsonText(more.reports, ReportsFile));
  out.set("archive-index.json", jsonText(archive, ArchiveIndex));
  for (const b of more.rewritten ?? []) out.set(`briefs/${b.date}.json`, jsonText(b, Brief));
  for (const id of more.dropped ?? []) out.set(`findings/${id}.json`, null);
  for (const id of more.issuesDropped ?? []) out.set(`issues/${id}.json`, null);
  for (const id of more.learnDropped ?? []) out.set(`learn/${id}.json`, null);
  return out;
}

// ── The exports of §8.7 ──────────────────────────────────────────────────────────────────────────────

export async function publishDataOnly(o: PublishOptions & {
  /** The morning's script rung changes with the notice sources they add (§5.8). */
  script: readonly ScriptInput[];
  /** The reports list after the re-check's intake (§8.9), or null when the intake did not run or changed nothing. */
  intake: readonly Report[] | null;
  /** The snapshots' hashes, for the archive index entry of a notice first cited today. */
  snapshots?: SnapshotHashes;
}, deps: PublishDeps = {}): Promise<PublishResult> {
  const last = lastOf(o.records);
  const ctx = await open(o, true);
  const D = o.date;
  if (fs.existsSync(path.join(ctx.dir, "briefs", `${D}.json`))) throw new PublishError("already published");
  const publishedAt = taipeiTimestamp(new Date(o.now()));
  const input: DataOnlyInput = {
    date: D, config: o.config, world: readWorld(ctx), pace: paceOf(ctx, D), script: o.script, intake: o.intake, publishedAt,
    runId: last.run_id, codeCommit: last.code_commit, ...(o.snapshots === undefined ? {} : { snapshots: o.snapshots }),
  };
  const changes: DataOnlyChanges = composed(ctx, "data-only", () => (deps.composeDataOnly ?? composeDataOnly)(input));
  const files: Files = new Map([...stagedFiles(ctx, D), ...changeFiles(changes.brief, changes.findings, { reports: changes.reports }, changes.archiveIndex)]);
  const record: RunRecord = { ...structuredClone(last), edition: changes.brief.edition, data_only_published_at: publishedAt };
  files.set(statusRel(D), statusText(ctx.dir, D, [...o.records.slice(0, -1), record]));
  const sha = await runPlan(ctx, { files, title: commitTitle("data_only", { date: D }), validate: { publishing: D, config: o.config } }, deps);
  return { sha, publishedAt, record, files: [...files.keys()].map((rel) => `content/${rel}`) };
}

export async function publishFull(o: PublishOptions & {
  force: boolean;
  edition: "full" | "partial";
  /** The validated day draft, held in memory. */
  draft: DraftDay;
  /** The in-memory copy: its `corrections.flagged` marks which `removed` corrections answer a safety flag. */
  context: AgentContext;
  /** logs/D.evidence.json: how the run saw each cited address (`seen_as`). */
  evidence: Evidence | null;
  /** The snapshots' hashes, for the archive index entries of addresses first cited today. */
  snapshots: SnapshotHashes;
  /** The morning's script rung changes: applied where the findings do not hold them yet (a data-only edition that did not go out). */
  script: readonly ScriptInput[];
  /** The reports list after the re-check's intake, or null when the tree already holds it (the data-only edition wrote it). */
  intake: readonly Report[] | null;
  /** The names of the feeds that failed, for a partial edition's notice. */
  feeds: readonly string[];
  /** P6's Chinese join; always null or absent in P3 (applyDraft refuses any other). */
  zh?: ZhJoin | null;
}, deps: PublishDeps = {}): Promise<PublishResult> {
  const last = lastOf(o.records);
  const ctx = await open(o, true);
  const D = o.date;
  const stored = readBrief(ctx.dir, D);
  if (stored && stored.edition !== "data_only" && !o.force) throw new PublishError("already published");
  const publishedAt = taipeiTimestamp(new Date(o.now()));
  const tree = readWorld(ctx);
  const world: StoredWorld = o.intake === null ? tree : { ...tree, reports: [...o.intake] };
  const input: ApplyInput = {
    date: D, edition: o.edition, draft: o.draft, ...(o.zh === undefined ? {} : { zh: o.zh }), world, config: o.config, pace: paceOf(ctx, D), publishedAt,
    runId: last.run_id, codeCommit: last.code_commit, feeds: o.feeds, flagged: o.context.corrections.flagged, evidence: o.evidence,
    snapshots: o.snapshots, script: o.script, screened: last.candidates?.ranked ?? null, force: o.force,
  };
  const changes: ContentChanges = composed(ctx, "full", () => (deps.applyDraft ?? applyDraft)(input));
  if (changes.brief.date !== D || changes.brief.edition !== o.edition) throw new Error(`publish: applyDraft returned the ${changes.brief.edition} edition of ${changes.brief.date}, not the ${o.edition} edition of ${D}`);
  const files: Files = new Map([...stagedFiles(ctx, D), ...changeFiles(changes.brief, changes.findings, changes, changes.archiveIndex)]);
  if (changes.reports === null && o.intake !== null && !isDeepStrictEqual([...o.intake], [...tree.reports])) {
    // The intake changed the list but no decision did: the edition carries it, as the data-only edition would have.
    files.set("reports.json", jsonText(ReportsFile.parse({ schema_version: 1, reports: changes.world.reports }), ReportsFile));
  }
  const record: RunRecord = { ...structuredClone(last), edition: changes.brief.edition, full_published_at: publishedAt };
  files.set(statusRel(D), statusText(ctx.dir, D, [...o.records.slice(0, -1), record]));
  const title = commitTitle("full", { date: D, edition: o.edition, englishOnly: !changes.brief.languages.zh });
  const sha = await runPlan(ctx, { files, title, validate: { publishing: D, config: o.config } }, deps);
  return { sha, publishedAt, record, files: [...files.keys()].map((rel) => `content/${rel}`) };
}

/**
 * Publishes the Saturday issue (SPEC §8.7): `issues/D.json`, the Learn piece it names, the glossary terms a new piece adds and the archive
 * index, in one commit titled `issue: D`, on a tree that already holds D's day file; the hand form is
 * `npm run publish -- --date D --issue` (`--force` replaces an issue already stored). It writes no status file: the end-of-run status commit
 * carries the run's `issue` record.
 *
 * Before anything is written it refuses a date that is no Saturday (`PublishError("not a Saturday")`), a tree with no `briefs/D.json`
 * (`"no day file"`) and an `issues/D.json` already stored unless `force` (`"already published"`). It composes the issue in memory
 * (`applyIssue()`, an ApplyError being `PublishError("compose")`), then writes through `runPlan()` these files and no other: the metrics file and
 * the inputs manifest that stage 3 staged when the tree lacks them (never the Pace state), `issues/D.json`, the Learn piece when it is new or gains
 * its first use (`learnWritten`), each piece a replaced issue's rollback gave back its unused state and the new issue does not name, `glossary.json` when a
 * new piece adds a term, `archive-index.json`, and the deletion of each piece and file the rollback dropped. The tree is judged as it will stand with
 * `publishing: D`, as for an edition.
 */
export async function publishIssue(o: PublishOptions & {
  force: boolean;
  /** The validated issue draft, held in memory. */
  draft: DraftIssue;
  /** The in-memory copy of the issue context the draft was validated against. */
  context: IssueContext;
  /** logs/D.issue-evidence.json: how the run saw each cited address (`seen_as`). */
  evidence: Evidence | null;
  /** The snapshots' hashes, for the archive index entries of addresses first cited today. */
  snapshots: SnapshotHashes;
}, deps: PublishDeps = {}): Promise<PublishResult> {
  const last = lastOf(o.records);
  const ctx = await open(o, true);
  ctx.what = "issue";
  const D = o.date;
  if (!isSaturday(D)) throw new PublishError("not a Saturday");
  if (!fs.existsSync(path.join(ctx.dir, "briefs", `${D}.json`))) throw new PublishError("no day file");
  if (fs.existsSync(path.join(ctx.dir, "issues", `${D}.json`)) && !o.force) throw new PublishError("already published");
  const publishedAt = taipeiTimestamp(new Date(o.now()));
  const input: ApplyIssueInput = {
    date: D, draft: o.draft, context: o.context, evidence: o.evidence, world: readWorld(ctx), config: o.config, publishedAt,
    runId: last.run_id, codeCommit: last.code_commit, snapshots: o.snapshots, force: o.force,
  };
  const changes: IssueChanges = composed(ctx, "issue", () => (deps.applyIssue ?? applyIssue)(input));
  if (changes.issue.id !== D || changes.issue.format !== "weekly") {
    throw new Error(`publish: applyIssue returned the ${changes.issue.format} issue ${changes.issue.id}, not the weekly issue of ${D}`);
  }
  const files: Files = new Map(stagedFiles(ctx, D, { state: false }));
  files.set(`issues/${D}.json`, jsonText(changes.issue, Issue));
  if (changes.learnWritten) files.set(`learn/${changes.learn.id}.json`, jsonText(changes.learn, LearnPiece));
  for (const piece of changes.learnRewritten) files.set(`learn/${piece.id}.json`, jsonText(piece, LearnPiece));
  if (changes.glossary !== null) files.set("glossary.json", jsonText(changes.glossary, GlossaryFile));
  files.set("archive-index.json", jsonText(changes.archiveIndex, ArchiveIndex));
  for (const id of changes.learnDropped) files.set(`learn/${id}.json`, null);
  const sha = await runPlan(ctx, { files, title: commitTitle("issue", { date: D }), validate: { publishing: D, config: o.config } }, deps);
  return { sha, publishedAt, record: last, files: [...files.keys()].map((rel) => `content/${rel}`) };
}

export type StatusEvent =
  | { kind: "started" }
  | { kind: "finished"; outcome: RunOutcome }
  /** records = [closed attempt 1, open attempt 2] */
  | { kind: "retry"; outcome: RunOutcome; retryId: string };

function statusTitle(date: string, records: readonly RunRecord[], event: StatusEvent): string {
  const last = lastOf(records);
  switch (event.kind) {
    case "started":
      return commitTitle("status_started", { date, runId: last.run_id });
    case "finished":
      return commitTitle("status_finished", { date, runId: last.run_id, outcome: event.outcome });
    case "retry": {
      const closed = records.at(-2);
      if (!closed) throw new Error("publishStatus: a retry needs the closed attempt and the new one");
      return commitTitle("status_retry", { date, runId: closed.run_id, outcome: event.outcome, retryId: event.retryId });
    }
  }
}

export async function publishStatus(o: PublishOptions & {
  event: StatusEvent;
  /** Applied to archive-index.json in the same commit (the end record carries the link results, §8.11). */
  updateArchive?: (ix: ArchiveIndex) => ArchiveIndex;
}, deps: PublishDeps = {}): Promise<PublishResult> {
  const last = lastOf(o.records);
  const title = statusTitle(o.date, o.records, o.event);
  const ctx = await open(o, false);
  const D = o.date;
  const publishedAt = taipeiTimestamp(new Date(o.now()));
  const files: Files = new Map([[statusRel(D), statusText(ctx.dir, D, o.records)]]);
  if (o.updateArchive) {
    const ix = readable(ctx, "archive-index.json", () => readArchiveIndex(ctx.dir)) ?? { schema_version: 1 as const, editions: [], issues: [], learn: [], urls: {} };
    files.set("archive-index.json", jsonText(o.updateArchive(structuredClone(ix)), ArchiveIndex));
  }
  const sha = await runPlan(ctx, { files, title, validate: {} }, deps);
  return { sha, publishedAt, record: last, files: [...files.keys()].map((rel) => `content/${rel}`) };
}

/**
 * Publishes the staged Pace state (cache/staged/backfill/state/pace-weekly.json; `backfill --push` and the CLI's `--state`, both under
 * the run lock, §8.4): `state/pace-weekly.json` alone, never a metrics file. The shape is `PublishStateFn`'s (scripts/backfill.ts).
 * `{ sha: null, files: [] }` when the tree already holds this state.
 */
export async function publishState(o: Omit<PublishOptions, "records" | "config"> & {
  /** A folder holding `state/pace-weekly.json`: relative to root, or absolute. */
  stagedDir: string;
  /** The state's data cutoff: the subject is `state: pace to <cutoff>`. */
  cutoff: string;
  /** The config the target check reads the repository and branch from (the tree is validated with the working directory's config/, as for a status call); default config/ of the root. */
  config?: LoadedConfig;
}, deps: PublishDeps = {}): Promise<{ sha: string | null; files: string[] }> {
  const config = o.config ?? loadConfig(path.join(path.resolve(o.root), CONFIG_DIR));
  const title = commitTitle("state", { cutoff: o.cutoff });
  const ctx = await open({ ...o, config }, false);
  const staged = path.join(path.resolve(ctx.root, o.stagedDir), STATE_REL);
  if (!fs.existsSync(staged)) throw new Error(`publishState: nothing is staged in ${path.relative(ctx.root, staged) || staged}`);
  const bytes = fs.readFileSync(staged);
  PaceWeeklyFile.parse(JSON.parse(bytes.toString("utf8")));
  const current = path.join(ctx.dir, STATE_REL);
  if (fs.existsSync(current) && fs.readFileSync(current).equals(bytes)) {
    ctx.log("The staged state matches content/state/: nothing to publish.");
    return { sha: null, files: [] };
  }
  const sha = await runPlan(ctx, { files: new Map([[STATE_REL, bytes]]), title, validate: {} }, deps);
  return { sha, files: [`content/${STATE_REL}`] };
}

// ── The 2026 catch-up (SPEC §8.14 "The push") ───────────────────────────────────────────────

/** The folder, under the checkout's root, where the catch-up's copy of `content/` is validated before a file of `content/` is written (`logs/` is gitignored). */
export const CATCHUP_PUSH_DIR = "logs/catchup-push";

/** What `publishCatchUp()`'s `prepare` hands back: the special issue's id and the text of every file of the commit, by path under `content/`. */
export interface CatchUpPlan {
  issueId: string;
  files: ReadonlyMap<string, string>;
}

/** The synced checkout `prepare` reads: its root, its content folder and the commit it is at. */
export interface CatchUpTree {
  root: string;
  dir: string;
  head: string;
}

/** Registers a clean-up that must run, synchronously, if a signal stops the process; returns the function that takes it off again (scripts/catchup.ts's registry). */
export type OnStop = (cleanup: () => void) => () => void;

/**
 * The files the catch-up's commit may hold (§8.14): `findings/<id>.json` for each new finding, `issues/<issueId>.json`, `learn/<id>.json` for each piece,
 * `glossary.json` and `archive-index.json`; the issue and the archive index must be there. Any other path (a status, brief, metrics, corrections or reports
 * file, another issue) is refused by the layout the validator uses (`classifyPath()`), and a record a stored file already holds is never overwritten.
 */
function checkCatchUpFiles(ctx: Ctx, files: Iterable<string>, issueId: string): void {
  const seen = new Set<string>();
  for (const rel of files) {
    const c = classifyPath(rel);
    const ok = c !== null && (c.kind === "finding" || c.kind === "learn" || c.kind === "glossary" || c.kind === "archive" || (c.kind === "issue" && c.key === issueId));
    if (!ok) throw new Error(`publishCatchUp: content/${rel} is no file of the catch-up's commit.`);
    if ((c.kind === "finding" || c.kind === "learn" || c.kind === "issue") && fs.existsSync(path.join(ctx.dir, rel))) {
      ctx.log(`content/${rel} already exists: a published record is never written again.`);
      throw new PublishError("already published");
    }
    seen.add(rel);
  }
  for (const need of [`issues/${issueId}.json`, "archive-index.json"]) {
    if (!seen.has(need)) throw new Error(`publishCatchUp: the catch-up's files hold no ${need}.`);
  }
}

/** Removes the folders of the catch-up's records that did not exist before and are empty now. */
function removeEmptyCreated(dir: string, created: readonly string[]): void {
  for (const d of created) {
    try {
      fs.rmdirSync(path.join(dir, d));
    } catch {
      // Not empty, or not there: left as it is.
    }
  }
}

/**
 * What a signal undoes (synchronously: the handler of a stopped process cannot wait): a rebase in progress, a commit this call made (main goes back to
 * `before`), the staged files and the files written, each put back as it was, and the folders it made removed again. Exported for the tests, which run it
 * in the states a signal can leave (a rebase stopped half way, files staged and not yet committed).
 */
export function catchUpRollback(root: string, dir: string, rels: Iterable<string>, before: string): () => void {
  const prior = new Map<string, Buffer | null>();
  for (const rel of rels) {
    const file = path.join(dir, rel);
    prior.set(rel, fs.existsSync(file) ? fs.readFileSync(file) : null);
  }
  const created = ["findings", "issues", "learn"].filter((d) => !fs.existsSync(path.join(dir, d)));
  return () => {
    const sh = (args: string[]): string => {
      try {
        return execFileSync("git", args, { cwd: root, stdio: ["ignore", "pipe", "ignore"], encoding: "utf8", timeout: 30_000 }).trim();
      } catch {
        return "";
      }
    };
    sh(["rebase", "--abort"]);
    const head = sh(["rev-parse", "HEAD"]);
    if (head !== "" && head !== before) sh(["reset", "-q", "--hard", before]);
    else sh(["reset", "-q"]);
    for (const [rel, bytes] of prior) {
      const file = path.join(dir, rel);
      if (bytes === null) fs.rmSync(file, { force: true });
      else fs.writeFileSync(file, bytes);
    }
    removeEmptyCreated(dir, created);
  };
}

/**
 * Publishes the 2026 catch-up (SPEC §8.14 "The push"): one commit, `catch-up: <special issue id>`, holding the files `prepare` returns and
 * nothing else, pushed to `main` with the edition calls' loop. The caller holds the run lock (`logs/.lock`), as for `publishState()`. In order: the
 * 11:00 limit, the target check and `syncMain()` (as every call opens); a refusal (`PublishError` "pending commits") when `main` then holds a commit that GitHub
 * lacks, since the push would carry it too and no one watches it; `prepare()` on the synced tree (the checks of `--verify` and the records, which the
 * caller does: this file knows no catch-up file); the layout and what a stored record already holds; the whole tree as it will stand, validated in a
 * copy under `logs/catchup-push/` with `{ issue }` as the target before a file of `content/` is touched; then the files written and validated again on
 * the tree itself, the commit by explicit path (a refusal if any other path is staged) and the push. A refusal or a failure at any step leaves `content/`
 * as it was, and a push that fails, once its retries are used, drops the commit again: it never waits locally (§8.7 step 9), since a later push of it would
 * be an unsupervised publish. `onStop` takes a synchronous clean-up for a signal. Throws `PublishError` ("too late", "wrong repository", "pending commits",
 * "already published", "validation", "push"), `SyncError`, or what `prepare` throws.
 *
 * `publishFrame()` below is its sibling for the 2026 Landmark frame (SPEC §8.15): the same private helpers in the same order, for a commit of new findings
 * alone, so a change to a step here (the order of the refusals, the copy, the roll-back, the push) is a change there too.
 */
export async function publishCatchUp(o: Omit<PublishOptions, "records" | "dryRun" | "freshCopy"> & {
  /** Reads the synced tree and builds the plan; throws to refuse (nothing has been written). */
  prepare: (tree: CatchUpTree) => Promise<CatchUpPlan>;
  onStop?: OnStop;
}, deps: PublishDeps = {}): Promise<{ sha: string; files: string[]; subject: string }> {
  const ctx = await open({ ...o, dryRun: false }, true);
  ctx.what = "catch-up";
  // The push sends every commit GitHub lacks, so it may not run over one that is not its own: a data-only or full edition commit left by a morning that was
  // killed between its commit and its push would be published here with no one watching. The morning's start pushes or drops those (SPEC §8.7); this call waits.
  const waiting = lines(await ctx.free!(["log", "--format=%h %s", "origin/main..HEAD"]));
  if (waiting.length > 0) {
    ctx.log(`main holds ${waiting.length} commit${waiting.length === 1 ? "" : "s"} that GitHub lacks (git log origin/main..HEAD: ${waiting.slice(0, 3).map((l) => l.slice(0, 60)).join("; ")}${waiting.length > 3 ? "; ..." : ""}). `
      + "The catch-up pushes its own commit alone: the morning's start pushes or drops those first.");
    throw new PublishError("pending commits");
  }
  const head = await ctx.free!(["rev-parse", "HEAD"]);
  const plan = await o.prepare({ root: ctx.root, dir: ctx.dir, head });
  // The verify reads pages, which can take minutes: the 11:00 limit is checked again before anything is written.
  if (o.now() >= publishUntil(o.config, o.date)) throw new PublishError("too late");
  const subject = commitTitle("catch_up", { issue: plan.issueId });
  const rels = [...plan.files.keys()].sort(byCodeUnit);
  for (const rel of rels) {
    if (!CONTENT_LAYOUT(`content/${rel}`)) throw new Error(`publishCatchUp: content/${rel} is outside the content layout`);
  }
  checkCatchUpFiles(ctx, rels, plan.issueId);
  const validate: AllOptions = { publishing: { issue: plan.issueId }, config: o.config };

  // The tree as it will stand, in a copy: content/ is not touched unless this passes.
  const copy = path.join(ctx.root, CATCHUP_PUSH_DIR);
  fs.rmSync(copy, { recursive: true, force: true });
  try {
    fs.mkdirSync(copy, { recursive: true });
    const tree = path.join(copy, "content");
    fs.cpSync(ctx.dir, tree, { recursive: true });
    writeFiles(tree, new Map(rels.map((rel) => [rel, plan.files.get(rel)!])), []);
    check({ ...ctx, dir: tree }, validate, deps);
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }

  const created = ["findings", "issues", "learn"].filter((d) => !fs.existsSync(path.join(ctx.dir, d)));
  const off = o.onStop?.(catchUpRollback(ctx.root, ctx.dir, rels, head));
  let sha: string | null;
  try {
    sha = await runPlan(ctx, { files: new Map(rels.map((rel) => [rel, plan.files.get(rel)!])), title: subject, validate, exact: true }, deps);
  } catch (e) {
    removeEmptyCreated(ctx.dir, created);
    throw e;
  } finally {
    off?.();
  }
  if (sha === null) throw new Error("publishCatchUp: the files changed nothing, so nothing was committed.");
  return { sha, files: rels.map((rel) => `content/${rel}`), subject };
}

// ── The 2026 Landmark frame (SPEC §8.15) ────────────────────────────────────────────────────────

/** The folder, under the checkout's root, where a ledger-frame batch's copy of `content/` is validated before a file of `content/` is written (`logs/` is gitignored). */
export const FRAME_PUSH_DIR = "logs/ledger-frame-push";

/**
 * What `publishFrame()`'s `prepare` hands back: the batch's name and the text of every file of the commit, by path under `content/`. A batch holds findings only,
 * so where `CatchUpPlan` names a special issue this names a batch, and `files` holds exactly these paths: `findings/<id>.json` for each new finding (at least one),
 * `glossary.json` when a new term is listed (the caller leaves it out when none is) and `archive-index.json` (always).
 *
 * The glossary and the archive index are whole files that replace the stored ones, and `publishFrame()` checks only that the tree they make validates, not that they
 * keep what was stored: the caller must build both additively (every stored term as it was, every stored address's row as it was but for a new finding's ref), as
 * `catchUpArchive()` does. A published record is corrected, never edited, so the caller's tests pin that, as `checkLedgerFrameFiles()` pins it for a finding.
 */
export interface FramePlan {
  /** The batch's name (lib/frame-batch.ts): all the commit's subject holds, `ledger-frame: <batch>`. `commitTitle()` refuses a name that is no batch. */
  batch: string;
  /** The text of every file of the commit, by path under `content/`; `checkLedgerFrameFiles()` says which paths are allowed. */
  files: ReadonlyMap<string, string>;
}

/** The synced checkout `prepare` reads, as `publishCatchUp()` gives it: its root, its content folder and the commit it is at. */
export type FrameTree = CatchUpTree;

/**
 * The files a ledger-frame commit may hold (SPEC §8.15): `findings/<id>.json` for each new finding, `glossary.json` and `archive-index.json`; the archive index and at
 * least one finding must be there. Every other path of the content layout (a brief or day file, an issue, a Learn piece, a metrics, status, corrections or reports
 * file, the Pace state) is refused, and a finding a stored file already holds is never written again (`PublishError` "already published"): a published record is
 * corrected, never edited, so a batch adds new files and rewrites none of its findings. A path outside the layout is the caller's refusal, made before this one.
 */
export function checkLedgerFrameFiles(ctx: { dir: string; log: (line: string) => void }, files: Iterable<string>): void {
  // The kind of every file is read before any is looked up, so a stranger is refused whatever its place in the list; then a stored finding; then what must be there.
  const rels = [...files];
  const findings: string[] = [];
  for (const rel of rels) {
    const c = classifyPath(rel);
    if (c === null || (c.kind !== "finding" && c.kind !== "glossary" && c.kind !== "archive")) throw new Error(`publishFrame: content/${rel} is no file of a ledger-frame commit.`);
    if (c.kind === "finding") findings.push(rel);
  }
  for (const rel of findings) {
    if (entryExists(path.join(ctx.dir, rel))) {
      ctx.log(`content/${rel} already exists: a published record is never written again.`);
      throw new PublishError("already published");
    }
  }
  if (!rels.includes("archive-index.json")) throw new Error("publishFrame: the commit's files hold no archive-index.json.");
  if (findings.length === 0) throw new Error("publishFrame: the commit's files hold no finding.");
}

/** Whether anything is at `file`, a link that points nowhere included (`fs.existsSync()` follows links and would say no). */
function entryExists(file: string): boolean {
  try {
    fs.lstatSync(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether a commit whose whole subject is `subject` is in origin's main or in HEAD, which is how a batch that was pushed once is told from a new one. The subjects are
 * read NUL-separated and compared as whole strings, so no pattern is built from them and a trailing space is no match.
 */
async function subjectIsPushed(free: Git, subject: string): Promise<boolean> {
  const subjects = (await free(["log", "-z", "--format=%s", "origin/main", "HEAD"])).split("\0");
  return subjects.includes(subject);
}

/**
 * Whether the batch's commit, `ledger-frame: <batch>`, is already in origin's main or in HEAD, as the checkout last fetched it: the check `publishFrame()` makes before it
 * writes, for a caller that would rather refuse before it reads pages. A caller whose `prepare` reads pages should call it first, right after the arguments are read:
 * a batch that was pushed is refused in one clear line there, where the same refusal inside `publishFrame()` comes only after `prepare`, which on a repeat may fail on
 * the batch's own stored findings first. Its answer is as fresh as the checkout's last fetch; the call inside `publishFrame()`, after the sync, stays the backstop.
 * A name that is no batch throws, as `commitTitle()` does.
 */
export async function frameBatchPushed(g: Git, batch: string): Promise<boolean> {
  return subjectIsPushed(g, commitTitle("ledger_frame", { batch }));
}

/**
 * Publishes one batch of the 2026 Landmark frame (SPEC §8.15): one commit, `ledger-frame: <batch>`, holding the new findings `prepare` returns, the glossary when a
 * term is new and the archive index, and nothing else, pushed to `main` with the edition calls' loop. The caller holds the run lock (`logs/.lock`), as for
 * `publishCatchUp()`, whose steps these are. In order: the 11:00 limit, the target check and `syncMain()` (as every call opens); a refusal (`PublishError` "pending commits")
 * when `main` then holds a commit that GitHub lacks, since the push would carry it too and no one watches it; `prepare()` on the synced tree (the checks of `--verify` and
 * the records, which the caller does: this file knows no frame file); the 11:00 limit again, since the verify reads pages; a refusal (`PublishError` "already published")
 * when a commit with exactly this subject is in origin's main or in HEAD, since a batch is pushed once and a correction goes in a new batch; the layout and what a stored
 * record already holds (`checkLedgerFrameFiles()`); the whole tree as it will stand, validated in a copy under `logs/ledger-frame-push/` with the config and no
 * publishing target, so that every record is judged as stored, before a file of `content/` is touched; then the files written and validated again on the tree itself, the
 * commit by explicit path (a refusal if any other path is staged) and the push, whose rebase after a rejection is checked and validated again. A refusal or a failure at any
 * step leaves `content/` as it was, and a push that fails, once its retries are used, drops the commit again: it never waits locally (§8.7 step 9). `onStop` takes a synchronous
 * clean-up for a signal (`catchUpRollback()`, which undoes a commit that creates nothing but findings, the glossary and the archive index as well as the catch-up's). Throws
 * `PublishError` ("too late", "wrong repository", "pending commits", "already published", "validation", "push"), `SyncError`, or what `prepare` throws. Its sibling is
 * `publishCatchUp()` above: a change to a step of one is a change to the other.
 */
export async function publishFrame(o: Omit<PublishOptions, "records" | "dryRun" | "freshCopy"> & {
  /** Reads the synced tree and builds the plan; throws to refuse (nothing has been written). */
  prepare: (tree: FrameTree) => Promise<FramePlan>;
  onStop?: OnStop;
}, deps: PublishDeps = {}): Promise<{ sha: string; files: string[]; subject: string }> {
  const ctx = await open({ ...o, dryRun: false }, true);
  ctx.what = "ledger-frame";
  // The push sends every commit GitHub lacks, so it may not run over one that is not its own (see publishCatchUp()).
  const waiting = lines(await ctx.free!(["log", "--format=%h %s", "origin/main..HEAD"]));
  if (waiting.length > 0) {
    ctx.log(`main holds ${waiting.length} commit${waiting.length === 1 ? "" : "s"} that GitHub lacks (git log origin/main..HEAD: ${waiting.slice(0, 3).map((l) => l.slice(0, 60)).join("; ")}${waiting.length > 3 ? "; ..." : ""}). `
      + "A ledger-frame batch pushes its own commit alone: the morning's start pushes or drops those first.");
    throw new PublishError("pending commits");
  }
  const head = await ctx.free!(["rev-parse", "HEAD"]);
  const plan = await o.prepare({ root: ctx.root, dir: ctx.dir, head });
  // The verify reads pages, which can take minutes: the 11:00 limit is checked again before anything is written.
  if (o.now() >= publishUntil(o.config, o.date)) throw new PublishError("too late");
  const subject = commitTitle("ledger_frame", { batch: plan.batch });
  if (await subjectIsPushed(ctx.free!, subject)) {
    ctx.log(`${subject} is already in main's history: a batch is pushed once, and a correction goes in a new batch.`);
    throw new PublishError("already published");
  }
  const rels = [...plan.files.keys()].sort(byCodeUnit);
  for (const rel of rels) {
    if (!CONTENT_LAYOUT(`content/${rel}`)) throw new Error(`publishFrame: content/${rel} is outside the content layout`);
  }
  checkLedgerFrameFiles(ctx, rels);
  // No publishing target: every record is judged as stored (the seeds' way), so a dangerous-detail hit (DUAL_USE), a blocked host (BLOCKED_HOST) or a source address
  // problem (SOURCE_URL) on a new finding is a warning here, not an error (ARCHIVE_WARNING_CODES, lib/rules/run.ts); a secret-like string and the canary stay errors
  // everywhere. This call is therefore no strict text check: `prepare` must have judged each new file strictly before it returns the plan.
  const validate: AllOptions = { config: o.config };

  // The tree as it will stand, in a copy: content/ is not touched unless this passes.
  const copy = path.join(ctx.root, FRAME_PUSH_DIR);
  fs.rmSync(copy, { recursive: true, force: true });
  try {
    fs.mkdirSync(copy, { recursive: true });
    const tree = path.join(copy, "content");
    fs.cpSync(ctx.dir, tree, { recursive: true });
    writeFiles(tree, new Map(rels.map((rel) => [rel, plan.files.get(rel)!])), []);
    check({ ...ctx, dir: tree }, validate, deps);
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }

  const created = ["findings"].filter((d) => !fs.existsSync(path.join(ctx.dir, d)));
  const off = o.onStop?.(catchUpRollback(ctx.root, ctx.dir, rels, head));
  let sha: string | null;
  try {
    sha = await runPlan(ctx, { files: new Map(rels.map((rel) => [rel, plan.files.get(rel)!])), title: subject, validate, exact: true }, deps);
  } catch (e) {
    removeEmptyCreated(ctx.dir, created);
    throw e;
  } finally {
    off?.();
  }
  if (sha === null) throw new Error("publishFrame: the files changed nothing, so nothing was committed.");
  return { sha, files: rels.map((rel) => `content/${rel}`), subject };
}

interface LocalCommit {
  sha: string;
  subject: string;
}

async function localCommits(g: Git): Promise<LocalCommit[]> {
  return lines(await g(["log", "--reverse", "--format=%H%x1f%s", "origin/main..HEAD"])).map((l) => {
    const [sha, subject] = l.split("\x1f") as [string, string];
    return { sha, subject: subject ?? "" };
  });
}

/**
 * Pushes local status and state commits GitHub lacks (after 11:00 too). A data-only or full edition commit among them:
 * PublishError("pending edition"), nothing pushed. `o.sleep` is the retries' wait (default realSleep).
 */
export async function pushPending(g: Git, o: { sleep?: Sleep } = {}): Promise<{ pushed: number }> {
  const free = git(g.cwd);
  await g(["fetch", "origin", "main"], P3_LIMITS.gitMs);
  const local = await localCommits(g);
  if (local.length === 0) return { pushed: 0 };
  if (local.some((c) => isEditionSubject(c.subject))) throw new PublishError("pending edition");
  const { ahead } = await syncMain(g, CONTENT_LAYOUT);
  if (ahead === 0) return { pushed: 0 };
  const paths = new Set(nulSplit(await g(["diff", "--no-renames", "-z", "--name-only", "origin/main...HEAD"])));
  try {
    await pushLoop(g, free, paths, () => {}, o.sleep ?? realSleep);
  } catch (e) {
    if (e instanceof SyncError) throw e;
    throw new PublishError("push");
  }
  const head = await free(["rev-parse", "HEAD"]);
  if (!(await confirm(free, head))) throw new PublishError("push");
  return { pushed: ahead };
}

/**
 * Drops what a run killed between its edition commit and its push left (§8.7's table). With no local data-only or full edition
 * commit it changes nothing and returns zero. Otherwise, after a fetch (`SyncError` when a local commit touches a path outside
 * the content layout, read commit by commit as syncMain() reads it), it resets main to origin's, dropping every local commit: a
 * dead run's status commits are not replayed. Returns `{ dropped }`, the number of commits dropped.
 */
export async function dropPendingEditions(g: Git, o: {
  root: string; config: LoadedConfig; now: Clock; repo?: string; log?: (line: string) => void;
}): Promise<{ dropped: number }> {
  const root = path.resolve(o.root);
  const log = o.log ?? (() => {});
  await checkTarget(g, root, o.config, o.repo);
  const dirty = porcelainPaths(await g(["status", "--porcelain", "--untracked-files=all"]));
  if (dirty.length) throw new SyncError(`the working tree has uncommitted changes: ${dirty.slice(0, 3).join(", ")}${dirty.length > 3 ? ", ..." : ""}`);
  await g(["fetch", "origin", "main"], P3_LIMITS.gitMs);
  const local = await localCommits(g);
  if (local.length === 0) return { dropped: 0 };
  const outside = await pathsOutside(g, CONTENT_LAYOUT);
  if (outside.length) throw new SyncError(`main has ${local.length} local commit(s) touching ${outside.slice(0, 3).join(", ")}, outside the content layout.`);
  if (!local.some((c) => isEditionSubject(c.subject))) return { dropped: 0 };
  await g(["reset", "-q", "--hard", "origin/main"]);
  log(`Dropped ${local.length} local commit(s) GitHub lacks, an edition among them (SPEC §8.7).`);
  return { dropped: local.length };
}

// ── The CLI ──────────────────────────────────────────────────────────────────────────────────────────

class CliUsage extends Error {}
class CliRefusal extends Error {}

interface CliArgs {
  date: string;
  mode: "full" | "data_only" | "state" | "issue";
  force: boolean;
  dryRun: boolean;
}

function parseCli(argv: string[]): CliArgs {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        date: { type: "string" }, "data-only": { type: "boolean" }, state: { type: "boolean" }, issue: { type: "boolean" }, force: { type: "boolean" }, "dry-run": { type: "boolean" },
      },
      strict: true,
      allowPositionals: true,
    });
  } catch (e) {
    throw new CliUsage((e as Error).message);
  }
  const { values, positionals } = parsed;
  if (positionals.length) throw new CliUsage(`Unexpected argument: ${positionals[0]}`);
  if (!values.date || !isValidDate(values.date)) throw new CliUsage("--date YYYY-MM-DD is required.");
  if ([values["data-only"], values.state, values.issue].filter(Boolean).length > 1) throw new CliUsage("--data-only, --state and --issue cannot be used together.");
  const mode = values.state ? "state" : values["data-only"] ? "data_only" : values.issue ? "issue" : "full";
  return { date: values.date, mode, force: !!values.force, dryRun: !!values["dry-run"] };
}

/** The CLI's own record: opened and closed in the same commit, every stage skipped but its own. */
function cliRecord(o: { date: string; at: number; trigger: "manual" | "dry_run"; codeCommit: string; outcome: RunOutcome; stage: "data_only" | "publish"; config: LoadedConfig }): RunRecord {
  const rec = newRunRecord({ runId: runIdFor(o.at), trigger: o.trigger, attempt: 1, startedAt: o.at, codeCommit: o.codeCommit });
  setStage(rec, o.stage, { status: "ok", started: o.at, ended: o.at });
  if (o.stage === "publish") rec.zh = zhNotRun("skipped_flag");
  closeRecord(rec, { outcome: o.outcome, errorCode: null, edition: null, late: o.at > at(o.date, o.config.run.schedule.stale_after), finishedAt: o.at });
  return RunRecord.parse(rec);
}

/** Moved to scripts/lib/status.ts (the chat edition's day line reads it too); re-exported so the publish path and its tests keep their import. */
export { failedFeedNames };

/** The failed feeds' names from GitHub's newest status record that holds feeds (a start record holds none). */
function failedFeedsOf(contentFolder: string, date: string, config: LoadedConfig): string[] {
  const rec = [...(readStatus(contentFolder, date)?.runs ?? [])].reverse().find((r) => r.feeds.length > 0);
  return rec ? failedFeedNames(rec.feeds, config) : [];
}

function readJsonOf<T>(file: string, root: string, schema: { parse(v: unknown): T }): T {
  const rel = path.relative(root, file);
  if (!fs.existsSync(file)) throw new CliRefusal(`${rel} is missing: nothing was published.`);
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw new CliRefusal(`${rel} is not JSON: nothing was published.`);
  }
  try {
    return schema.parse(raw);
  } catch {
    throw new CliRefusal(`${rel} does not match its schema: nothing was published.`);
  }
}

function failureLine(e: unknown): string {
  if (e instanceof PublishError) return `Nothing published: ${e.code}${e.codes.length ? ` (${e.codes.join(", ")})` : ""}.`;
  if (e instanceof CliRefusal) return e.message;
  if (e instanceof SyncError) return `Nothing published: main could not be synced with GitHub. ${e.message.slice(0, 300)}`;
  return `Publish failed: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`;
}

/** Validates drafts/D.json against the run's files and the stored records (SPEC §8.6's defaults), as the CLI's full mode needs. */
function validateManualDraft(root: string, date: string, config: LoadedConfig): { draft: DraftDay; context: FilingContext; evidence: Evidence; warnings: string[] } {
  const P = runPaths(root, date);
  const raw = readJsonOf(P.draft, root, { parse: (v: unknown) => v });
  const context = readJsonOf(P.contextLog, root, FilingContext);
  const evidence = readJsonOf(P.evidence, root, Evidence);
  const mf = metricsFor(root, P.content, date);
  const ids = new Set([...findingIdsIn(raw), ...contextFindingIds(context)]);
  let stored;
  try {
    stored = beforeEarlierRun(readStoredRecords(P.content, { date: context.date, ids }, "content"), context.date);
  } catch (e) {
    if (e instanceof InputError) throw new CliRefusal(`${e.message.slice(0, 300)} Nothing was published.`);
    // The earlier edition of D cannot be taken out of the stored records as they stand (`rollbackEdition()`, TERM_IN_USE): a refusal, as `applyDraft()`'s would be.
    if (e instanceof ApplyError) throw new CliRefusal(`The edition of ${date} cannot be replaced (${e.code}): ${e.message.slice(0, 200)} Nothing was published.`);
    throw e;
  }
  const result = validateDay(raw, { context, evidence, metrics: mf?.metrics ?? null, pack: readPack(root, date), stored, config, fileDate: date });
  if (!result.ok || result.draft === null) {
    const codes = [...new Set(result.errors.map((e) => e.code))].sort();
    throw new CliRefusal(`drafts/${date}.json has ${result.errors.length} validation errors (${codes.join(", ")}): nothing was published.`);
  }
  return { draft: result.draft, context, evidence, warnings: [...new Set(result.warnings.map((w) => w.code))].sort() };
}

/**
 * Validates drafts/D.issue.json against the run's issue files and the stored records (SPEC §8.6's issue form and defaults), as the CLI's `--issue` mode needs:
 * `logs/D.issue-context.json`, `logs/D.issue-evidence.json` and the content folder, through `validateIssueDraft()`, which also builds the issue in memory on the
 * whole stored world. With `force` that world is first seen as it stands after `rollbackIssue()` took out the issue already stored, since the replacing run
 * judges the new issue on a tree with none; a rollback the stored records refuse (a correction names the issue) is a refusal here.
 */
function validateManualIssue(root: string, date: string, config: LoadedConfig, force: boolean): {
  draft: DraftIssue; context: IssueContext; evidence: Evidence; stored: StoredRecords | null; warnings: string[];
} {
  const P = runPaths(root, date);
  const raw = readJsonOf(P.issueDraft, root, { parse: (v: unknown) => v });
  const context = readJsonOf(P.issueContextLog, root, IssueContext);
  const evidence = readJsonOf(P.issueEvidence, root, Evidence);
  const ids = new Set([...findingIdsIn(raw), ...context.findings.map((f) => f.id)]);
  let stored: StoredRecords | null;
  let world: StoredWorld;
  try {
    stored = readStoredRecords(P.content, { date: null, ids }, "content");
    world = readStoredWorld(P.content, "content");
  } catch (e) {
    if (e instanceof InputError) throw new CliRefusal(`${e.message.slice(0, 300)} Nothing was published.`);
    throw e;
  }
  if (force) {
    try {
      world = rollbackIssue(world, date).world;
    } catch (e) {
      if (e instanceof ApplyError) throw new CliRefusal(`The issue of ${date} cannot be replaced (${e.code}): ${e.message.slice(0, 200)} Nothing was published.`);
      throw e;
    }
  }
  const result = validateIssueDraft(raw, { context, evidence, stored, config, fileDate: date, world });
  if (!result.ok || result.draft === null) {
    const codes = [...new Set(result.errors.map((e) => e.code))].sort();
    throw new CliRefusal(`drafts/${date}.issue.json has ${result.errors.length} validation errors (${codes.join(", ")}): nothing was published.`);
  }
  return { draft: result.draft, context, evidence, stored, warnings: [...new Set(result.warnings.map((w) => w.code))].sort() };
}

/** The CLI. deps.arch defaults to process.arch, deps.sleep to realSleep; exit 0 published, 1 refused or failed, 2 usage. */
export async function main(argv: string[], deps: { arch?: string; now?: Clock; repo?: string; sleep?: Sleep } = {}): Promise<number> {
  const err = (line: string) => void process.stderr.write(`${line}\n`);
  const out = (line: string) => void process.stdout.write(`${line}\n`);
  let a: CliArgs;
  try {
    a = parseCli(argv);
  } catch (e) {
    err(`${(e as Error).message}\n${USAGE}`);
    return 2;
  }
  // A real publish reads and writes content/ only (SPEC §8.7, §9.7): the steps below read the stored records from contentDir(), and
  // checkTarget() would only refuse a folder other than <root>/content after they had. An empty value is unset, as contentDir() reads it.
  const elsewhere = process.env.UT_CONTENT_DIR;
  if (elsewhere && !a.dryRun) {
    err(`UT_CONTENT_DIR is set (${elsewhere}). A real publish reads and writes content/ only: unset it, or add --dry-run.`);
    return 2;
  }
  if ((deps.arch ?? process.arch) !== "arm64") {
    err(NOT_ARM64);
    return 1;
  }
  const now = deps.now ?? Date.now;
  const root = path.resolve(process.cwd());
  const P = runPaths(root, a.date);
  let got: ReturnType<typeof acquireLock>;
  try {
    got = acquireLock(P.lock, now());
  } catch (e) {
    // A lock file that cannot be read (a folder in its place): a refusal with its reason, as the morning run's E_INTERNAL is (SPEC §8.2), not a stack trace.
    err(`Nothing published: logs/.lock could not be taken (${(e as NodeJS.ErrnoException).code ?? (e instanceof Error ? e.name : "Error")}).`);
    return 1;
  }
  if (!got.acquired) {
    err(heldLockLine(a.date, got.holder.started));
    return 1;
  }
  try {
    const config = loadConfig(path.join(root, CONFIG_DIR));
    const until = publishUntil(config, a.date);
    if (a.mode !== "state" && !a.dryRun && now() >= until) {
      err(tooLateLine(config.run.schedule.publish_until));
      return 1;
    }
    const D = a.date;
    const base = { root, date: D, now, dryRun: a.dryRun, freshCopy: a.dryRun, repo: deps.repo, config, log: out, sleep: deps.sleep };
    if (!a.dryRun) {
      const r = await dropPendingEditions(git(root), { root, config, now, repo: deps.repo, log: out });
      if (r.dropped) out(`Dropped ${r.dropped} unpushed commit(s).`);
      await syncMain(git(root), CONTENT_LAYOUT);
    }

    if (a.mode === "state") {
      const stagedDir = cachePaths(root).stagedBackfill;
      const staged = readJsonOf(path.join(stagedDir, STATE_REL), root, PaceWeeklyFile);
      const r = await publishState({ ...base, deadline: Number.POSITIVE_INFINITY, stagedDir, cutoff: dataCutoff(staged.updated) });
      out(r.sha ? `State published (${sha7(r.sha)}): ${r.files.length} file.` : a.dryRun ? `Dry run: ${r.files.length} state file in logs/dry-run/${D}.` : "Nothing to publish: the staged state matches content/state/.");
      return 0;
    }

    // The report intake is what the morning's re-check left in logs/D.recheck.json (null when the file is missing or unreadable, or when the
    // intake did not run or was unavailable), the same list the morning's stage 9 passes, so a report only that log holds lands with the edition.
    const intake = readRecheckLog(root, D)?.reports ?? null;
    const codeCommit = await git(root)(["rev-parse", "HEAD"]);
    const trigger = a.dryRun ? "dry_run" : "manual";
    const startedAt = now();
    if (a.mode === "data_only") {
      const rec = cliRecord({ date: D, at: startedAt, trigger, codeCommit, outcome: a.dryRun ? "dry_run" : "published_data_only", stage: "data_only", config });
      const r = await publishDataOnly({ ...base, deadline: until, records: [rec], script: [], intake });
      out(r.sha ? `Data-only edition for ${D} published (${sha7(r.sha)}).` : `Dry run: the data-only edition for ${D} is in logs/dry-run/${D}.`);
      return 0;
    }

    if (a.mode === "issue") {
      // The Saturday issue by hand: refused off Saturdays and without the day file before the draft is read (SPEC §8.7), then drafts/D.issue.json validated
      // against the run's issue logs and the stored records, with no new fetch, and published as the morning would.
      if (!isSaturday(D)) throw new CliRefusal(`Nothing published: ${D} is not a Saturday.`);
      if (!fs.existsSync(path.join(P.content, "briefs", `${D}.json`))) throw new CliRefusal(`Nothing published: content/briefs/${D}.json is not stored, and the issue is written on the day file.`);
      const checked = validateManualIssue(root, D, config, a.force);
      const urls = issueCitedUrls(checked.draft, checked.context, checked.stored);
      const snaps = urls.map((u) => readSnapshot(root, u)).filter((s): s is Snapshot => s !== null);
      const rec = cliRecord({ date: D, at: startedAt, trigger, codeCommit, outcome: a.dryRun ? "dry_run" : "published_full", stage: "publish", config });
      const r = await publishIssue({
        ...base, deadline: until, records: [rec], force: a.force, draft: checked.draft, context: checked.context, evidence: checked.evidence, snapshots: snapshotHashes(snaps),
      });
      out(a.dryRun ? `Dry run: the issue for ${D} is in logs/dry-run/${D}.` : r.sha ? `Issue for ${D} published (${sha7(r.sha)}).` : `Nothing to publish: the stored issue of ${D} already holds this draft.`);
      return 0;
    }

    // Full mode: drafts/D.json validated against the run's logs, the metrics and the stored records, with no new fetch.
    const checked = validateManualDraft(root, D, config);
    const snaps = citedUrls(checked.draft).map((u) => readSnapshot(root, u)).filter((s): s is Snapshot => s !== null);
    const feeds = failedFeedsOf(P.content, D, config);
    const edition = feeds.length ? "partial" : "full";
    const rec = cliRecord({
      date: D, at: startedAt, trigger, codeCommit, outcome: a.dryRun ? "dry_run" : edition === "partial" ? "published_partial" : "published_full", stage: "publish", config,
    });
    rec.validation = { errors: 0, warnings: checked.warnings.length, codes: checked.warnings };
    out(ENGLISH_ONLY_LINE);
    const r = await publishFull({
      ...base, deadline: until, records: [rec], force: a.force, edition, draft: checked.draft, context: checked.context, evidence: checked.evidence,
      snapshots: snapshotHashes(snaps), script: [], intake, feeds,
    });
    out(r.sha ? `${edition === "partial" ? "Partial" : "Full"} edition for ${D} published (${sha7(r.sha)}).` : `Dry run: the ${edition} edition for ${D} is in logs/dry-run/${D}.`);
    return 0;
  } catch (e) {
    err(failureLine(e));
    return 1;
  } finally {
    releaseLock(P.lock);
  }
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) void main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
