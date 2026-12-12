// Every per-run file of the English morning (SPEC §8.2, §8.8, §9.8, §3 "Gitignored"), in one table for all P3 modules, so no module
// spells a run path itself. The cache paths come from cachePaths() (lib/feeds/cache.ts) and the pack and log paths from run.json's
// `paths`, as scripts/collect.ts writes them. Pure: builds paths, touches no file. contentDir() (UT_CONTENT_DIR) is read when
// runPaths() is called.
//
// Cyber's scripts/lib/paths.ts at the fork commit 3ced1fb, adapted: this project's names (`logs/D.reply.md` for the reply file, the
// dependency stamp `node_modules/.ut-lock-sha`, `cache/rung-watch.json`, `logs/recompute/D`); Cyber's domain files go (its regions
// input, its record folder, its second candidates file). P6 adds the Chinese pass's files beside the English ones: `drafts/D.zh.json`,
// `drafts/D.zh-context.json`, `logs/D.zh-context.json`, `logs/D.zh-evidence.json` and its transcript `logs/D.zh.jsonl` (SPEC §8.2
// stage 8, §9.4). R3's Saturday issue has its own files beside the English ones (SPEC §8.2 stage 9a, §9.4): `drafts/D.issue.json`, the
// context's two copies, the evidence, the validation report and the transcripts `logs/D.issue-1.jsonl` and `logs/D.issue-1-repair-K.jsonl`.

import path from "node:path";
import run from "../../config/run.json";
import { isValidDate } from "../../lib/dates";
import { cachePaths } from "../../lib/feeds/cache";
import { contentDir } from "../../lib/site";

export interface RunPaths {
  root: string;
  date: string;
  /** path.resolve(root, contentDir()) */
  content: string;
  /** logs/.lock */
  lock: string;
  /** logs/D.daily.log */
  dailyLog: string;
  /** logs/D.summary.md: the chat edition (§8.8) */
  summary: string;
  /** logs/D.reply.md: what a reader's reply is answered from (§8.8) */
  reply: string;
  /** logs/runs.jsonl */
  runsJsonl: string;
  /** logs/D.collect.log (collect writes it) */
  collectLog: string;
  /** logs/D.metrics.log */
  metricsLog: string;
  /** logs/D.candidates.json: the cut list (collect writes it) */
  candidatesLog: string;
  /** logs/D.context.json: what the validator used */
  contextLog: string;
  /** logs/D.evidence.json */
  evidence: string;
  /** logs/D.validation.json */
  validation: string;
  /** logs/D.dropped.json */
  dropped: string;
  /** drafts/D.issue.json: the Saturday issue's draft, which the issue pass writes (SPEC §8.2 stage 9a) */
  issueDraft: string;
  /** drafts/issue-context.json: the issue pass's own copy of its context */
  issueContextCopy: string;
  /** logs/D.issue-context.json: what the issue validator and a hand publish use */
  issueContextLog: string;
  /** logs/D.issue-evidence.json */
  issueEvidence: string;
  /** logs/D.issue-validation.json: the issue validator's last report */
  issueValidation: string;
  /** logs/D.recheck.json */
  recheck: string;
  /** logs/D.status.json (dry runs) */
  statusMirror: string;
  /** logs/dry-run/D */
  dryRunCopy: string;
  /** logs/dry-run/tree */
  dryRunTree: string;
  /** logs/agent-check */
  agentCheckDir: string;
  /** logs/recompute/D (cachePaths(root).recompute(D)) */
  recompute: string;
  /** drafts/D.json */
  draft: string;
  /** drafts/context.json */
  contextCopy: string;
  /** packs/D.json */
  pack: string;
  /** packs/D.md */
  packMd: string;
  /** needs-review/D */
  needsReview: string;
  /** cache/staged/D (cachePaths(root).stagedMetrics(D)) */
  staged: string;
  /** cache/snapshots */
  snapshotsDir: string;
  /** cache/feeds/index.json (cachePaths(root).feedIndex) */
  feedIndex: string;
  /** cache/rung-watch.json */
  rungWatch: string;
  /** node_modules/.ut-lock-sha */
  lockSha: string;
  /** package-lock.json */
  packageLock: string;
}

/** The run files for edition date `date` under the repo root `root`. Throws on a malformed date. */
export function runPaths(root: string, date: string): RunPaths {
  if (!isValidDate(date)) throw new Error(`runPaths: not a valid date: ${JSON.stringify(date)}`);
  const r = path.resolve(root);
  const logs = path.join(r, run.paths.logs);
  const drafts = path.join(r, run.paths.drafts);
  const packs = path.join(r, run.paths.packs);
  const cache = cachePaths(r);
  return {
    root: r,
    date,
    content: path.resolve(r, contentDir()),
    lock: path.join(logs, ".lock"),
    dailyLog: path.join(logs, `${date}.daily.log`),
    summary: path.join(logs, `${date}.summary.md`),
    reply: path.join(logs, `${date}.reply.md`),
    runsJsonl: path.join(logs, "runs.jsonl"),
    collectLog: path.join(logs, `${date}.collect.log`),
    metricsLog: path.join(logs, `${date}.metrics.log`),
    candidatesLog: path.join(logs, `${date}.candidates.json`),
    contextLog: path.join(logs, `${date}.context.json`),
    evidence: path.join(logs, `${date}.evidence.json`),
    validation: path.join(logs, `${date}.validation.json`),
    dropped: path.join(logs, `${date}.dropped.json`),
    issueDraft: path.join(drafts, `${date}.issue.json`),
    issueContextCopy: path.join(drafts, "issue-context.json"),
    issueContextLog: path.join(logs, `${date}.issue-context.json`),
    issueEvidence: path.join(logs, `${date}.issue-evidence.json`),
    issueValidation: path.join(logs, `${date}.issue-validation.json`),
    recheck: path.join(logs, `${date}.recheck.json`),
    statusMirror: path.join(logs, `${date}.status.json`),
    dryRunCopy: path.join(logs, "dry-run", date),
    dryRunTree: path.join(logs, "dry-run", "tree"),
    agentCheckDir: path.join(logs, "agent-check"),
    recompute: cache.recompute(date),
    draft: path.join(drafts, `${date}.json`),
    contextCopy: path.join(drafts, "context.json"),
    pack: path.join(packs, `${date}.json`),
    packMd: path.join(packs, `${date}.md`),
    needsReview: path.join(r, run.paths.needs_review, date),
    staged: cache.stagedMetrics(date),
    snapshotsDir: cache.snapshotsDir,
    feedIndex: cache.feedIndex,
    rungWatch: cache.rungWatch,
    lockSha: path.join(r, "node_modules", ".ut-lock-sha"),
    packageLock: path.join(r, "package-lock.json"),
  };
}

/** logs/D.agent-N.jsonl, or logs/D.agent-N-repair-K.jsonl for repair round K (the English agent's transcripts, §9.4). */
export function agentTranscript(p: RunPaths, attempt: number, repair?: number): string {
  if (!Number.isInteger(attempt) || attempt < 1) throw new Error(`agentTranscript: attempt must be 1 or more, got ${attempt}`);
  if (repair !== undefined && (!Number.isInteger(repair) || repair < 1)) throw new Error(`agentTranscript: repair must be 1 or more, got ${repair}`);
  const name = repair === undefined ? `${p.date}.agent-${attempt}.jsonl` : `${p.date}.agent-${attempt}-repair-${repair}.jsonl`;
  return path.join(path.dirname(p.dailyLog), name);
}

/**
 * logs/D.issue-1.jsonl, or logs/D.issue-1-repair-K.jsonl for repair round K: the Saturday issue pass's transcripts (SPEC §8.2 stage 9a, §9.4).
 * The pass has one attempt on a Saturday, so the attempt number is fixed at 1; the `.stderr` twin of each is the caller's, as for `agentTranscript()`.
 */
export function issueTranscript(p: RunPaths, repair?: number): string {
  if (repair !== undefined && (!Number.isInteger(repair) || repair < 1)) throw new Error(`issueTranscript: repair must be 1 or more, got ${repair}`);
  const name = repair === undefined ? `${p.date}.issue-1.jsonl` : `${p.date}.issue-1-repair-${repair}.jsonl`;
  return path.join(path.dirname(p.dailyLog), name);
}
