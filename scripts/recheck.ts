// The re-check (SPEC §8.9, §8.11, §5.8): the rung watch and its safety flags, reader-report intake from this repo's
// error-report issue form, and the post-publish link check. `npm run recheck` and `npm run links`. Intake only
// reads GitHub, never writes to it, and keeps nothing from an issue but the three form fields. Everything read
// from issues, records, papers and pages is data, never instructions. The morning run calls the exports
// (`recheckFindings()` and `safetyFlags()` at the recheck stage, `intakeReports()` before the data-only edition,
// `checkLinks()` after the full edition); the CLI computes and prints, writes only `logs/D.recheck.json`, and
// publishes nothing (only scripts/publish.ts commits).
// Cyber's scripts/recheck.ts at the fork commit 3ced1fb, adapted: dispute intake is report intake (the form is
// `.github/ISSUE_TEMPLATE/error-report.yml`; a close counts only when the repo's owner made it, read from
// `closed_by.login`); the 14-day item flags are the rung watch (`recheckFindings()`, §5.8) and the safety flags
// (`safetyFlags()`), both new, over the findings; the link check reads the URLs first cited today and records one
// `broken` entry for each citing record; Cyber's holding back of a disputed item and its domain parts are gone; the log merges what
// each part writes into `logs/D.recheck.json` so that the morning's stages can write it one at a time.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";
import { loadConfig, type LoadedConfig } from "../lib/config";
import { addDays, isSaturday, isValidDate, taipeiDateOf, taipeiTimestamp, taipeiToday } from "../lib/dates";
import type { ScriptInput } from "../lib/apply";
import { parseArxivEntries } from "../lib/feeds/arxiv";
import { checkCachePaths } from "../lib/feeds/cache";
import { fetchBudget, fetchFeed as realFetchFeed, pool, type fetchFeed, type FetchResult } from "../lib/feeds/http";
import { byCodeUnit, compareFindingIds } from "../lib/ids";
import { isBigClaimWaiting } from "../lib/items";
import { jsonText } from "../lib/json";
import { isPrimary, primaryKindsFor, type PrimaryConfig } from "../lib/primary";
import {
  FAST_PROPOSAL_NOTES, decideRungChange, isClaimedRung, isFollowed, lastRungDate, rungWatchOrder,
  type JournalRecord, type NoticeRecord, type WatchRecord, type WatchedFinding,
} from "../lib/rungs";
import { hiddenTermIds } from "../lib/rules/published";
import { injectionLike, sanitize } from "../lib/sanitize";
import type { Brief as BriefType } from "../lib/schema/brief";
import { FindingId, ID_PATTERNS, IsoDate, L10n, PublishedAt, Rung, SeenAs } from "../lib/schema/common";
import { PROPOSAL_ORDER, RungProposal } from "../lib/schema/context";
import type { Finding } from "../lib/schema/finding";
import type { GlossaryFile } from "../lib/schema/glossary";
import type { LearnPiece } from "../lib/schema/learn";
import {
  FlaggedRecord, Report, type ArchiveIndex, type ArchiveRef, type Correction, type CorrectionsFile, type ReportsFile,
} from "../lib/schema/misc";
import { PROPOSED_MAX, RungWatchFile } from "../lib/schema/pack";
import { isRemovablePath, correctionRecord } from "../lib/schema/draft";
import { LinkCheck, type Recheck } from "../lib/schema/status";
import { contentDir as contentDirSetting } from "../lib/site";
import {
  readArchiveIndex, readBrief, readCorrections, readFinding, readFindings, readGlossary, readReports, metricsFor,
} from "../lib/run-inputs";
import { readLearnPiece } from "../lib/stored-records";
import { blockedEntry, doiUrl, isHttpsUrl, localTarget, normalizeDoi, normalizeUrl } from "../lib/urls";
import { leavesOut } from "../lib/content";
import { validateAll } from "../lib/validate-stored";
import { REPORT_KINDS, REPORT_KIND_INFO, SOURCE_KINDS, type ReportKind } from "../lib/vocab";
import { MIN, realDeadline, type Clock } from "./lib/clock";
import {
  CROSSREF_UPDATES_BATCH, CTGOV_BATCH, feedCtx, get, parseClass, readCrossrefUpdates, readCtgov, spendOf,
  type CrossrefNotice, type FeedCtx, type Spend,
} from "./lib/feeds";
import { cachedRetractions } from "./lib/feed-cache";
import { runPaths } from "./lib/paths";
import { lockHeld } from "./agent-check";
import { fastRouteWatch, arxivIdOf, type FastWatchResult, type OpenAlexReader } from "./lib/fast-routes";
import { createOpenAlexClient, paceQuery } from "./lib/openalex";
import { holdsAbstractHash, pageHash } from "./lib/page-hash";
import { SNAPSHOT_HEADERS, SNAPSHOT_LIMITS } from "./lib/snapshot";

const noop = (): void => {};

// ── The error-report issue form (§9.2) ───────────────────────────────────────────────────────────

export interface ReportForm {
  finding_id: string;
  kind: ReportKind;
  evidence_url: string | null;
}

/**
 * The English parts of the headings of `.github/ISSUE_TEMPLATE/error-report.yml`, as GitHub renders a submitted form: one
 * `### <English> · <Chinese>` heading per field, then the answer. Only the English part is read. tests/recheck.test.ts holds
 * these equal to the template.
 */
export const FORM_LABELS = {
  finding_id: "Finding id",
  what_is_wrong: "What is wrong",
  evidence_url: "Evidence link (optional)",
} as const;

/** What GitHub writes under a heading whose optional field was left empty. */
export const NO_RESPONSE = "_No response_";

const EVIDENCE_MAX = 500;

type FieldKey = keyof typeof FORM_LABELS;
const FIELD_BY_LABEL = new Map<string, FieldKey>((Object.entries(FORM_LABELS) as [FieldKey, string][]).map(([k, label]) => [label.toLowerCase(), k]));

/** The text of a heading before its ` · ` (the English part), trimmed and lower-cased. */
const englishPart = (text: string): string => text.split(" · ", 1)[0]!.trim().toLowerCase();

const isBlank = (c: string | undefined): boolean => c === " " || c === "\t";

/** `text` without the spaces and tabs at its end. A loop, not a pattern: a pattern that backtracks over a long run of spaces takes seconds on a line of 60,000. */
function trimBlankEnd(text: string): string {
  let end = text.length;
  while (end > 0 && isBlank(text[end - 1])) end -= 1;
  return text.slice(0, end);
}

/**
 * The text of a `### heading` line: after `###` one or more spaces or tabs and at least one more character, without the blanks at its end and
 * without a closing run of `#` that follows a blank (as Markdown has it); null for any other line. Linear in the line, however long.
 */
function headingText(line: string): string | null {
  if (!line.startsWith("###") || !isBlank(line[3]) || line.length < 5) return null;
  let start = 3;
  while (start < line.length - 1 && isBlank(line[start])) start += 1;
  const text = trimBlankEnd(line.slice(start));
  let hashes = text.length;
  while (hashes > 0 && text[hashes - 1] === "#") hashes -= 1;
  return hashes > 0 && hashes < text.length && isBlank(text[hashes - 1]) ? trimBlankEnd(text.slice(0, hashes)) : text;
}

/**
 * The three `### <label>` blocks, each its first non-empty line; null when a label appears twice. Text before the first heading,
 * under any other heading, and after a block's first line is never read.
 */
function formBlocks(body: string): Partial<Record<FieldKey, string>> | null {
  const out: Partial<Record<FieldKey, string>> = {};
  const seen = new Set<FieldKey>();
  let current: FieldKey | null = null;
  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const heading = headingText(raw);
    if (heading !== null) {
      const key = FIELD_BY_LABEL.get(englishPart(heading)) ?? null;
      if (key && seen.has(key)) return null;
      if (key) seen.add(key);
      current = key;
      continue;
    }
    if (current === null) continue;
    const line = raw.trim();
    if (line === "") continue;
    out[current] = line;
    current = null; // a block's first line is its answer; the rest of the block is never read
  }
  return out;
}

/**
 * An evidence link as §8.9 keeps it: https, at most 500 characters, no whitespace, not on BLOCKED_HOSTS as given and again once
 * normalised, and (unlike Cyber's) passing `isPrimary()` for some source kind but `post` (a post is its author's own view, not a record a report can point to); stored normalised, else null. There is no exploit-path
 * test here (§2).
 */
function evidenceUrl(value: string, config: PrimaryConfig): string | null {
  if (value.length > EVIDENCE_MAX || /\s/.test(value) || !/^https:/i.test(value) || !isHttpsUrl(value)) return null;
  if (blockedEntry(value) !== null) return null;
  const normal = normalizeUrl(value);
  if (normal.length > EVIDENCE_MAX || !isHttpsUrl(normal) || blockedEntry(normal) !== null) return null;
  // A primary host's address can still carry up to 500 characters a reporter chose: words aimed at an AI are data, so such a link is not kept.
  if (readsAsInstruction(value) || readsAsInstruction(normal)) return null;
  return primaryKindsFor(normal, config).some((k) => k !== "post") ? normal : null;
}

/** True when an address, percent-decoded, matches one of `injectionLike()`'s phrasings as it reads, or with every mark between its words made a space. */
function readsAsInstruction(url: string): boolean {
  let text = url;
  try {
    text = decodeURIComponent(url.replace(/\+/g, " "));
  } catch {
    // an address that is no valid percent-encoding is read as written
  }
  return injectionLike(text) || injectionLike(text.replace(/[^\p{L}\p{N}]+/gu, " "));
}

/**
 * The three blocks of the error-report form and nothing else; null when the issue is not parseable. `finding_id` must match §4.3's
 * finding id format (checked first) and name a stored finding (`findingExists`); `what is wrong` maps by its English part to exactly one
 * `REPORT_KINDS` code; `evidence_url` is as `evidenceUrl()` says. `o.config` defaults to `config/` under the working folder, read only
 * when there is a link to judge.
 */
export function parseReportForm(body: string, findingExists: (id: string) => boolean, o: { config?: PrimaryConfig } = {}): ReportForm | null {
  if (typeof body !== "string") return null;
  const blocks = formBlocks(body);
  if (!blocks) return null;
  const id = blocks.finding_id;
  if (id === undefined || !ID_PATTERNS.finding.test(id) || !findingExists(id)) return null;
  const answer = blocks.what_is_wrong;
  if (answer === undefined) return null;
  const english = answer.split(" · ", 1)[0]!.trim();
  const kind = REPORT_KINDS.find((k) => REPORT_KIND_INFO[k].en === english);
  if (kind === undefined) return null;
  const given = blocks.evidence_url;
  const evidence = given === undefined || given === NO_RESPONSE ? null : evidenceUrl(given, o.config ?? loadConfig());
  return { finding_id: id, kind, evidence_url: evidence };
}

// ── Report intake (§8.9) ─────────────────────────────────────────────────────────────────────────

/** One request's timeout, the page size, the page cap and the cap on single reads of an issue (§8.9). */
export const INTAKE_LIMITS = { timeoutMs: 10_000, perPage: 100, maxPages: 3, maxReads: 10 } as const;

export interface IntakeResult {
  /** False: "Report intake unavailable today." The list is then the stored one, unchanged. */
  ok: boolean;
  /** The whole list after intake (reports.json's `reports`), oldest first. */
  reports: Report[];
  /** New reports this run. */
  added: number;
  /** Reports the owner's close decided this run (open ones, and agent-rejected ones put right). */
  decided: number;
  /** Issue numbers logged `form not parseable`. */
  ignored: number[];
  /** Issue numbers logged `duplicate of R-NNNN`. */
  duplicates: number[];
  /** GitHub requests made (list pages and single reads). */
  requests: number;
}

/** The intake's `since`: the newest report's `received` as UTC `YYYY-MM-DDTHH:MM:SSZ`, else D - 30 at 00:00 UTC. */
export function intakeSince(reports: readonly Pick<Report, "received">[], date: string): string {
  let newest: number | null = null;
  for (const r of reports) {
    const ms = Date.parse(r.received);
    if (Number.isFinite(ms)) newest = newest === null ? ms : Math.max(newest, ms);
  }
  if (newest === null) return `${addDays(date, -30)}T00:00:00Z`;
  return `${new Date(newest).toISOString().slice(0, 19)}Z`;
}

/** Page N of the list read: page 1 has no `page` parameter. */
export function intakeUrl(repo: string, since: string, page = 1): string {
  return `https://api.github.com/repos/${repo}/issues?state=all&labels=error-report&since=${since}&per_page=${INTAKE_LIMITS.perPage}${page > 1 ? `&page=${page}` : ""}`;
}

/** The single read of one issue. */
export function issueUrl(repo: string, issue: number): string {
  return `https://api.github.com/repos/${repo}/issues/${issue}`;
}

/** The only issue fields intake looks at; the closer's login is compared with the owner's and never stored or logged. */
interface IssueEntry {
  number: number;
  body: string | null;
  closed: boolean;
  stateReason: string | null;
  createdAt: string;
  closedBy: string | null;
  pullRequest: boolean;
}

function issueEntry(v: unknown): IssueEntry | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const n = o.number;
  const created = o.created_at;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1) return null;
  if (typeof created !== "string" || !Number.isFinite(Date.parse(created))) return null;
  const closer = o.closed_by;
  const login = closer !== null && typeof closer === "object" ? (closer as Record<string, unknown>).login : null;
  return {
    number: n,
    body: typeof o.body === "string" ? o.body : null,
    closed: o.state === "closed",
    stateReason: typeof o.state_reason === "string" ? o.state_reason : null,
    createdAt: created,
    closedBy: typeof login === "string" && login !== "" ? login : null,
    pullRequest: o.pull_request !== undefined && o.pull_request !== null,
  };
}

interface Github {
  userAgent: string;
  fetchImpl: typeof fetch;
  log: (line: string) => void;
  /** Requests made. */
  requests: number;
}

/** One GET, unauthenticated; the parsed JSON, or null on any failure (a network error, a timeout, a non-2xx answer, a body that is not JSON). */
async function getJson(g: Github, url: string, what: string): Promise<unknown> {
  g.requests += 1;
  try {
    const res = await g.fetchImpl(url, {
      method: "GET",
      headers: { "User-Agent": g.userAgent, Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(INTAKE_LIMITS.timeoutMs),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      g.log(`intake: ${what} answered HTTP ${res.status}.`);
      return null;
    }
    return await res.json();
  } catch (e) {
    g.log(`intake: ${what} failed (${(e as Error).name ?? "error"}).`);
    return null;
  }
}

/** Every listed issue, at most 3 pages, or null on any failure. */
async function readIssues(g: Github, url: (page: number) => string): Promise<unknown[] | null> {
  const all: unknown[] = [];
  for (let page = 1; page <= INTAKE_LIMITS.maxPages; page++) {
    const list = await getJson(g, url(page), `page ${page}`);
    if (list === null) return null;
    if (!Array.isArray(list)) {
      g.log(`intake: page ${page} is not a list.`);
      return null;
    }
    all.push(...list);
    if (list.length < INTAKE_LIMITS.perPage) return all;
    if (page === INTAKE_LIMITS.maxPages) g.log(`intake: ${INTAKE_LIMITS.maxPages} full pages read; any further issues wait for a later run.`);
  }
  return all;
}

const reportId = (n: number): string => `R-${String(n).padStart(4, "0")}`;

/** Oldest first: by the time received, then by id. */
const oldestFirst = (a: Report, b: Report): number => Date.parse(a.received) - Date.parse(b.received) || byCodeUnit(a.id, b.id);

/** The decision an owner's close makes: completed upholds, not planned rejects; any other close decides nothing. */
const closeStatus = (stateReason: string | null): "upheld" | "rejected" | null =>
  stateReason === "completed" ? "upheld" : stateReason === "not_planned" ? "rejected" : null;

/**
 * GET `https://api.github.com/repos/<repos.repo>/issues?state=all&labels=error-report&since=<S>&per_page=100[&page=N]` through `fetchImpl`
 * (10 s each, at most 3 pages, `run.json`'s `user_agent`, no token), and never write to GitHub. New issue numbers become open reports
 * (`R-NNNN`, `received` the issue's `created_at` in Taipei), oldest first, when `parseReportForm()` reads them; an issue it does not read is
 * logged (`issue #N: form not parseable`) and left out, and one whose finding and kind already have a report that is open, or upheld
 * with no correction, is logged (`issue #N: duplicate of R-NNNN`) and left out. A close counts only when the repo's owner made it: for
 * each listed issue closed `completed` or `not_planned` whose report is new or open, and each closed `completed` whose report the
 * agent rejected, the owner is read from the list entry's `closed_by.login` when it has one, else from `GET .../issues/<n>` (at most
 * 10 a run, oldest report first); an owner's close sets `decided_by` "jl", `resolved_on` D and `reason` null, with the status the
 * close gives. Any other closer is logged (`issue #N: closed by someone other than the owner; ignored`), and a close whose read is
 * deferred by the cap, fails or shows no login is logged `issue #N: closer unknown`.
 */
export async function intakeReports(o: {
  date: string; contentDir: string; config: LoadedConfig; now?: Clock; fetchImpl: typeof fetch; log?: (line: string) => void;
}): Promise<IntakeResult> {
  const log = o.log ?? noop;
  const stored = readReports(o.contentDir);
  const stale = stored === null && fs.existsSync(path.join(o.contentDir, "reports.json"));
  const reports: Report[] = (stored?.reports ?? []).map((r) => ({ ...r }));
  const base: IntakeResult = { ok: false, reports, added: 0, decided: 0, ignored: [], duplicates: [], requests: 0 };
  if (stale) {
    log("intake: reports.json is not readable, so no report is added.");
    return base;
  }
  const repo = o.config.run.repos.repo;
  const owner = repo.split("/")[0]!.toLowerCase();
  const g: Github = { userAgent: o.config.run.user_agent, fetchImpl: o.fetchImpl, log, requests: 0 };
  const since = intakeSince(reports, o.date);

  const raw = await readIssues(g, (page) => intakeUrl(repo, since, page));
  if (raw === null) {
    log("Report intake unavailable today.");
    return { ...base, requests: g.requests };
  }
  const entries: IssueEntry[] = [];
  for (const v of raw) {
    const e = issueEntry(v);
    if (e && !e.pullRequest) entries.push(e);
  }

  const byNumber = new Map<number, Report>(reports.map((r) => [r.issue_number, r]));
  let next = reports.reduce((n, r) => Math.max(n, Number(/^R-(\d{4})$/.exec(r.id)?.[1] ?? 0)), 0);
  const exists = (id: string): boolean => fs.existsSync(path.join(o.contentDir, "findings", `${id}.json`));
  const ignored: number[] = [];
  const duplicates: number[] = [];
  const created = new Set<number>();
  const fresh = entries
    .filter((e) => !byNumber.has(e.number))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.number - b.number);
  for (const e of fresh) {
    if (created.has(e.number)) continue;
    created.add(e.number);
    const form = e.body === null ? null : parseReportForm(e.body, exists, { config: o.config });
    const report: Report | null = form === null ? null : (Report.safeParse({
      id: reportId(next + 1), received: taipeiTimestamp(new Date(e.createdAt)), issue_number: e.number, finding_id: form.finding_id,
      kind: form.kind, evidence_url: form.evidence_url, status: "open", decided_by: null, resolved_on: null, reason: null, correction_id: null,
    }).data ?? null);
    if (report === null) {
      ignored.push(e.number);
      log(`issue #${e.number}: form not parseable`);
      continue;
    }
    const same = reports.find((r) => r.finding_id === report.finding_id && r.kind === report.kind
      && (r.status === "open" || (r.status === "upheld" && r.correction_id === null)));
    if (same !== undefined) {
      duplicates.push(e.number);
      log(`issue #${e.number}: duplicate of ${same.id}`);
      continue;
    }
    next += 1;
    reports.push(report);
    byNumber.set(e.number, report);
  }
  const added = reports.length - (stored?.reports.length ?? 0);

  // Closes: only the owner's count (§8.9).
  const candidates = entries
    .filter((e) => e.closed && closeStatus(e.stateReason) !== null)
    .flatMap((e) => {
      const r = byNumber.get(e.number);
      if (r === undefined) return [];
      const fromNew = r.status === "open";
      const fromAgent = r.status === "rejected" && r.decided_by === "claude" && e.stateReason === "completed";
      return fromNew || fromAgent ? [{ e, r }] : [];
    })
    .sort((a, b) => oldestFirst(a.r, b.r));
  let reads = 0;
  let decided = 0;
  for (const { e, r } of candidates) {
    let status = closeStatus(e.stateReason)!;
    let login = e.closedBy;
    if (login === null) {
      if (reads >= INTAKE_LIMITS.maxReads) {
        log(`issue #${e.number}: closer unknown`);
        continue;
      }
      reads += 1;
      const one = issueEntry(await getJson(g, issueUrl(repo, e.number), `issue #${e.number}`));
      const closes = one !== null && one.number === e.number && one.closed ? closeStatus(one.stateReason) : null;
      if (one === null || closes === null || one.closedBy === null) {
        log(`issue #${e.number}: closer unknown`);
        continue;
      }
      status = closes;
      login = one.closedBy;
    }
    if (login.toLowerCase() !== owner) {
      log(`issue #${e.number}: closed by someone other than the owner; ignored`);
      continue;
    }
    if (r.status === "rejected" && status !== "upheld") continue;
    r.status = status;
    r.decided_by = "jl";
    r.resolved_on = o.date;
    r.reason = null;
    r.correction_id = null;
    decided += 1;
  }
  log(`intake: ${added} new report${added === 1 ? "" : "s"}, ${decided} decided by the owner, ${ignored.length} not parseable, ${duplicates.length} duplicate${duplicates.length === 1 ? "" : "s"}.`);
  return { ok: true, reports, added, decided, ignored, duplicates, requests: g.requests };
}

// ── The rung watch (§5.8) ────────────────────────────────────────────────────────────────────────

/**
 * The watch's time (§8.9): 3 minutes for the usual checks and, after them, 2 more of their own for the fast routes (§5.8), and the climb lookups' width (arXiv and
 * Crossref take one request at a time in `fetchFeed()`). `endLimit` still cuts both.
 */
export const RUNGS_LIMITS = { roundMs: 3 * MIN, fastMs: 2 * MIN, lookups: 4, arxivBatch: 100 } as const;

/** The least time the fast routes need to be worth starting: under 5 seconds left, they are skipped with a line. */
const FAST_MIN_MS = 5_000;

/** The proposals' fixed notes for the kinds a rung change does not settle (§5.8: "fixed templates of the same form"). */
export const PROPOSAL_NOTES = {
  correction: "A correction or erratum was filed for this finding's paper. The script left it to you; write a correction if the finding's text is now wrong.",
  trial_change: "The registry's status or phase for a trial of this finding changed since the last check. A rung change needs a paper or statement, so the script left it to you.",
  source_missing: "A page this finding cites did not answer at the link check. The script left it to you; correct or replace the source if it is gone.",
  source_changed: "A page this finding cites changed since it was first cited. The script left it to you; check that the finding still matches its source.",
  // The three kinds the fast routes add (§5.8, "Fast routes"): `lib/rungs.ts` holds their words, since a note is a fixed template of the kind alone.
  ...FAST_PROPOSAL_NOTES,
} as const;

export interface RungWatchOptions {
  root: string;
  date: string;
  contentDir: string;
  config: LoadedConfig;
  now: Clock;
  /** Epoch ms on the run's clock: the watch also stops here. Default none. */
  endLimit?: number;
  /** The fetcher; default `fetchFeed()` (fixture mode answers it from UT_FIXTURE_FEEDS). */
  fetch?: typeof fetchFeed;
  log?: (line: string) => void;
  /** Only a morning run's recheck stage writes the state files (§5.8); a dry run and a manual re-check leave them. */
  writeState?: boolean;
  /**
   * The OpenAlex key for the fast routes' rerun read (`readOpenAlexKey()`, §9.6); the morning run passes the one the metrics stage reads. Null or absent: the read is keyless (the
   * client adds no key), which a fixture run and the CLI use.
   */
  openalexKey?: string | null;
  /** The rerun read's OpenAlex client, for tests: an injected one wins over the key, and null means no OpenAlex read, so no finding has a rerun read. */
  openalex?: OpenAlexReader | null;
}

export interface RungWatchResult {
  /** The script changes, in finding id order, for the data-only edition. */
  script: ScriptInput[];
  /** The proposals for the agent, retractions first. */
  proposals: RungProposal[];
  /** Followed findings in this morning's list. */
  listed: number;
  /** Findings in the list all of whose checks answered (including one that took a script change). */
  findings_checked: number;
  /** Ids in the list that the 3 minutes or a budget did not reach, in id order. */
  not_reached: string[];
  /** The last-check file as this morning leaves it (written only with `writeState`). */
  checked: Record<string, string>;
  /** What the fast routes did (§5.8, "Fast routes"); null when they did not run this morning. */
  fast: FastWatchSummary | null;
}

/** The fast routes' part of a morning, as the run's log shows it: the findings whose reads were all sent, the ones a budget or the time did not reach, and the requests made. */
export interface FastWatchSummary {
  /** Ids whose reads were all sent this morning, in id order. */
  read: string[];
  /** Ids chosen for this morning that a budget or the time did not reach, in id order. */
  not_reached: string[];
  /** How many proposals the fast routes made. */
  proposals: number;
  /** Requests made, by what they asked of. */
  requests: { mathlib_prs: number; openalex: number; curator: number };
}

const emptyWatch = (checked: Record<string, string>, listed = 0, notReached: string[] = []): RungWatchResult =>
  ({ script: [], proposals: [], listed, findings_checked: 0, not_reached: notReached, checked, fast: null });

/** What `cache/rung-watch.json` holds (§5.8): the last complete check of each followed finding, the addresses the fast routes proposed, and the last morning a finding's fast reads were all sent. */
export interface RungWatchState {
  checked: Record<string, string>;
  proposed: Record<string, string[]>;
  fast: Record<string, string>;
}

const EMPTY_STATE = (): RungWatchState => ({ checked: {}, proposed: {}, fast: {} });

/** `cache/rung-watch.json` read whole; empty (every finding never checked, no proposal remembered) when the file is missing or fails its schema. */
export function readRungWatchState(root: string, log: (line: string) => void = noop): RungWatchState {
  const file = path.join(root, "cache", "rung-watch.json");
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return EMPTY_STATE();
  }
  try {
    const parsed = RungWatchFile.safeParse(JSON.parse(text));
    if (parsed.success) {
      return {
        checked: { ...parsed.data.checked },
        proposed: Object.fromEntries(Object.entries(parsed.data.proposed).map(([id, urls]) => [id, [...urls]])),
        fast: { ...parsed.data.fast },
      };
    }
  } catch {
    // not JSON
  }
  log("rung watch: cache/rung-watch.json is not valid; every finding counts as never checked.");
  return EMPTY_STATE();
}

/** `cache/rung-watch.json`'s `checked`; empty (every finding never checked) when the file is missing or fails its schema. */
export function readRungWatch(root: string, log: (line: string) => void = noop): Record<string, string> {
  return readRungWatchState(root, log).checked;
}

function writeFileAtomic(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

/** True for a whole state, false for the plain `checked` map older callers pass: a state's `checked` is an object, a map's value for such an id is a date. */
const isWatchState = (x: RungWatchState | Readonly<Record<string, string>>): x is RungWatchState => typeof (x as { checked?: unknown }).checked === "object" && (x as { checked?: unknown }).checked !== null;

/**
 * Writes `cache/rung-watch.json` in code-unit id order, through its schema. A plain map is the `checked` of a state with nothing proposed and
 * no fast read remembered (what every caller before R3 meant); a whole state is written as it is. The caller prunes ids that are no longer
 * stored findings (`recheckFindings()` does, so the file never keeps a retired id's list). A finding's list of proposed addresses is kept to
 * the newest `PROPOSED_MAX`, the oldest forgotten, so a long list never makes the write throw and lose the morning's state (§5.8).
 */
export function writeRungWatch(root: string, state: RungWatchState | Readonly<Record<string, string>>): void {
  const whole: RungWatchState = isWatchState(state) ? state : { checked: { ...state }, proposed: {}, fast: {} };
  const ordered = <T>(m: Readonly<Record<string, T>>): Record<string, T> => Object.fromEntries(Object.keys(m).sort(byCodeUnit).map((id) => [id, m[id]!]));
  const file = {
    schema_version: 1 as const,
    checked: ordered(whole.checked),
    proposed: ordered(Object.fromEntries(Object.entries(whole.proposed).filter(([, urls]) => urls.length > 0).map(([id, urls]) => [id, urls.slice(-PROPOSED_MAX)]))),
    fast: ordered(whole.fast),
  };
  writeFileAtomic(path.join(root, "cache", "rung-watch.json"), jsonText(file, RungWatchFile));
}

/**
 * Takes a morning's fast-route proposals back (§5.8): removes each proposal's address from `proposed` for its finding, and the finding's `fast` stamp, so the finding is read first the next
 * morning and the address can be proposed again. For a morning whose filing pass did not hand them to a published full edition (it failed, the run is `--data-only`, or the run was stopped before its
 * finish): `proposed` is written at the recheck stage, before the filing pass, so without this a proposal the agent never saw would never return.
 * `scripts/daily.ts` calls it at a run's finish and at the start of the next run's stage 4 (SPEC §8.2 "The re-check's memory"). Only the keys it names are changed;
 * a missing or invalid file is left as it is. Returns the number of addresses removed.
 */
export function forgetProposed(root: string, proposals: readonly Pick<RungProposal, "finding_id" | "url">[], log: (line: string) => void = noop): number {
  if (proposals.length === 0) return 0;
  const file = path.join(root, "cache", "rung-watch.json");
  if (!fs.existsSync(file)) return 0;
  const state = readRungWatchState(root, log);
  let removed = 0;
  for (const p of proposals) {
    const list = state.proposed[p.finding_id];
    if (list === undefined) continue;
    const kept = list.filter((u) => u !== p.url);
    // A proposal of another kind (a correction, a trial's change) is in the run's list too and names an address the fast routes never remembered: it takes nothing back.
    if (kept.length === list.length) continue;
    removed += list.length - kept.length;
    if (kept.length > 0) state.proposed[p.finding_id] = kept;
    else delete state.proposed[p.finding_id];
    delete state.fast[p.finding_id];
  }
  if (removed === 0) return 0;
  writeRungWatch(root, state);
  return removed;
}

/** The registry's status and phases of a trial the last time the watch saw it: the baseline a later difference is measured against. */
const TrialBaselineFile = z.strictObject({
  schema_version: z.literal(1),
  trials: z.record(z.string(), z.strictObject({ status: z.string(), phases: z.array(z.string()), seen: IsoDate })),
});
type TrialBaseline = z.infer<typeof TrialBaselineFile>["trials"];

const trialBaselinePath = (root: string): string => path.join(root, "cache", "rung-watch-trials.json");

function readTrialBaseline(root: string): TrialBaseline {
  try {
    const parsed = TrialBaselineFile.safeParse(JSON.parse(fs.readFileSync(trialBaselinePath(root), "utf8")));
    return parsed.success ? { ...parsed.data.trials } : {};
  } catch {
    return {};
  }
}

/** A Crossref work record as the watch reads it; every string is raw (sanitised where it is used). */
interface CrossrefRecord {
  doi: string;
  title: string | null;
  container: string | null;
  publisher: string | null;
  type: string | null;
  published: string | null;
  preprintOf: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const firstString = (v: unknown): string | null => {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" && s.trim() !== "" ? s : null;
};

/** The first `date-parts` list of a Crossref date; empty for anything else. */
const partsOf = (value: unknown): unknown[] =>
  isObj(value) && Array.isArray(value["date-parts"]) && Array.isArray(value["date-parts"][0]) ? (value["date-parts"][0] as unknown[]) : [];

/** `YYYY-MM-DD` of a Crossref `date-parts` value when it holds a whole real day; null for a year, a year and a month, or anything else. */
function fullDay(value: unknown): string | null {
  const parts = partsOf(value);
  if (parts.length < 3 || !parts.slice(0, 3).every((n) => typeof n === "number")) return null; // isValidDate() refuses what is not a whole real day
  const [y, m, d] = parts as number[];
  const text = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isValidDate(text) ? text : null;
}

/**
 * One Crossref work (`works/<doi>`); null when the body is no such record. `issued` stands in only for a record that has no `published` at all
 * (§5.8): a `published` that holds a year or a year and a month is no full date, whatever `issued` says (a date is never invented).
 */
export function parseCrossrefRecord(body: Buffer): CrossrefRecord | null {
  let root: unknown;
  try {
    root = JSON.parse(body.toString("utf8"));
  } catch {
    return null;
  }
  const m = isObj(root) ? root.message : null;
  if (!isObj(m)) return null;
  const doi = typeof m.DOI === "string" ? normalizeDoi(m.DOI) : null;
  if (doi === null) return null;
  const relation = isObj(m.relation) ? m.relation : {};
  const preprintOf = (Array.isArray(relation["is-preprint-of"]) ? relation["is-preprint-of"] : []).flatMap((r: unknown) => {
    const id = isObj(r) && typeof r.id === "string" ? normalizeDoi(r.id) : null;
    return id === null ? [] : [id];
  });
  return {
    doi, title: firstString(m.title), container: firstString(m["container-title"]), publisher: firstString(m.publisher),
    type: typeof m.type === "string" ? m.type : null, published: fullDay(typeof partsOf(m.published)[0] === "number" ? m.published : m.issued), preprintOf,
  };
}

/** The source title a script change adds: the record's first `title`, sanitised and cut to 200; null when nothing is left. */
const sourceTitle = (title: string | null): string | null => {
  const t = title === null ? "" : sanitize(title, { max: 200 });
  return t === "" ? null : t;
};

/**
 * The source publisher a script change adds: the record's first `container-title` (the journal), else its own `publisher` (the
 * company), sanitised and cut to 80, with each dash (`\p{Pd}`) made a hyphen-minus because the notes may not carry one; null when
 * nothing is left.
 */
const sourcePublisher = (container: string | null, publisher: string | null): string | null => {
  const t = sanitize(container ?? publisher ?? "", { max: 80 }).replace(/\p{Pd}/gu, "-");
  return t === "" ? null : t;
};

/** A DOI as the tail of a lookup's path: escaped as a URL component, so that its own `?`, `#` and `%` stay in the path, with the DOI's slash and colon kept. */
const doiPath = (doi: string): string => encodeURIComponent(doi).replaceAll("%2F", "/").replaceAll("%3A", ":");
const crossrefRecordUrl = (base: string, doi: string): string => `${base}/${doiPath(doi)}`;

function noticeRecord(kind: NoticeRecord["kind"], n: { doi: string; title: string | null; container: string | null; publisher: string | null; published: string | null }): NoticeRecord {
  return { kind, doi: n.doi, hasRecord: true, title: sourceTitle(n.title), publisher: sourcePublisher(n.container, n.publisher), date: n.published, url: doiUrl(n.doi) };
}

const noRecordNotice = (kind: NoticeRecord["kind"]): NoticeRecord => ({ kind, doi: "", hasRecord: false, title: null, publisher: null, date: null, url: null });

const doisOf = (f: Finding): string[] => [...new Set(f.artefacts.doi.map((d) => normalizeDoi(d)).filter((d): d is string => d !== null))].sort(byCodeUnit);
const sourceDoisOf = (f: Finding): string[] => f.sources.flatMap((s) => (s.doi === null ? [] : [s.doi.toLowerCase()]));

/**
 * A `disputed` finding is checked only for a retraction (§5.8: the first row of the table and the Retraction Watch row), so that no
 * script check climbs it back: no expression of concern, climb, correction, trial or cited page is looked for.
 */
const retractionOnly = (f: Pick<Finding, "rung">): boolean => f.rung === "disputed";

/** A stored correction on the finding that answers a notice: one that cites the notice as its source, or one dated on or after the notice's day. */
function answersNotice(corrections: readonly Correction[], id: string, n: { doi: string; published: string | null }): boolean {
  const url = normalizeUrl(doiUrl(n.doi));
  return corrections.some((c) => c.finding_id === id && ((c.source_url !== null && normalizeUrl(c.source_url) === url) || (n.published !== null && c.date >= n.published)));
}

/** The stopped result a request gets once the watch's time is spent: no request is made. */
const stoppedResult = (url: string): FetchResult =>
  ({ ok: false, status: null, finalUrl: url, body: null, contentType: null, error: "timeout", detail: "the re-check's time is spent", durationMs: 0, attempts: 0 });

/** A fetcher that sends nothing past `stop` (on the run's clock) and converts every deadline for `fetchFeed()`, which measures with Date.now(). */
function guardedFetch(real: typeof fetchFeed, now: Clock, stop: number): typeof fetchFeed {
  return async (url, opts = {}) => {
    if (now() >= stop) return stoppedResult(url);
    return real(url, { ...opts, deadline: realDeadline(now, Math.min(opts.deadline ?? Number.POSITIVE_INFINITY, stop)) });
  };
}

/** The server a preprint DOI of the shared 10.1101 and 10.64898 prefixes sits on, read from a source's host. */
function preprintServer(url: string): "biorxiv" | "medrxiv" | null {
  const host = (() => {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return "";
    }
  })();
  return host.endsWith("medrxiv.org") ? "medrxiv" : host.endsWith("biorxiv.org") ? "biorxiv" : null;
}

/** What one finding asks of the lookups for a climb: arXiv ids, bioRxiv and medRxiv DOIs (with the server when the source's host names it), other preprint DOIs. */
interface PreprintRefs {
  arxiv: string[];
  biorxiv: { doi: string; server: "biorxiv" | "medrxiv" | null }[];
  crossref: string[];
}

function preprintRefs(f: Finding): PreprintRefs {
  const out: PreprintRefs = { arxiv: [], biorxiv: [], crossref: [] };
  const arxiv = new Set<string>();
  const dois = new Map<string, string | null>();
  for (const a of f.artefacts.arxiv) {
    const id = arxivIdOf(a);
    if (id !== null) arxiv.add(id);
  }
  for (const s of f.sources) {
    if (s.kind === "preprint" && s.doi !== null) dois.set(s.doi.toLowerCase(), s.url);
  }
  for (const d of doisOf(f)) {
    if (/^10\.(?:1101|64898|48550)\//.test(d) && !dois.has(d)) dois.set(d, null);
  }
  for (const [doi, url] of dois) {
    const viaArxiv = /^10\.48550\/arxiv\.(.+)$/.exec(doi);
    if (viaArxiv !== null) {
      const id = arxivIdOf(viaArxiv[1]!);
      if (id !== null) arxiv.add(id);
    } else if (/^10\.(?:1101|64898)\//.test(doi)) {
      out.biorxiv.push({ doi, server: url === null ? null : preprintServer(url) });
    } else {
      out.crossref.push(doi);
    }
  }
  out.arxiv = [...arxiv].sort(byCodeUnit);
  out.biorxiv.sort((a, b) => byCodeUnit(a.doi, b.doi));
  out.crossref.sort(byCodeUnit);
  return out;
}

/**
 * The rung watch (§5.8, §8.9): script changes and proposals for at most `rung_watch_max` followed findings, chosen by
 * `rungWatchOrder()` from `cache/rung-watch.json`, and on Saturdays the Retraction Watch match for every finding not retracted. Crossref's
 * notice checks run first (on Saturdays the record of each matched Retraction Watch notice not yet among its finding's sources, then the
 * `updates:` batches, both inside `crossref-updates`' budget), then ClinicalTrials.gov (inside `ctgov`'s budget, less what the
 * `ai_drugs` counter spent today), then the climb lookups for claimed and preprint findings (arXiv, bioRxiv and medRxiv, Crossref); all
 * inside 3 minutes, and after them the fast routes (`fastRouteWatch()`, §5.8) inside 2 more, whose proposals join the others and whose state
 * (`proposed` and `fast`) is written with the rest. A finding all of whose checks answered is complete; with `writeState`, it takes D in `cache/rung-watch.json` unless
 * it has a script change. The proposals of a finding's other kinds (a correction, a trial's change, a page that broke or changed) are
 * made here too, from fixed templates; none is made for a `disputed` finding, which is watched for a retraction only, and a correction
 * notice is not proposed again for a finding whose stored correction cites it or is dated on or after its day.
 */
export async function recheckFindings(o: RungWatchOptions): Promise<RungWatchResult> {
  const log = o.log ?? noop;
  const { date, config } = o;
  const findings = readFindings(o.contentDir, log);
  const byId = new Map(findings.map((f) => [f.id, f]));
  const followed = findings.filter((f) => isFollowed(f.rung));
  const watchState = readRungWatchState(o.root, log);
  const checked = watchState.checked;
  const order = rungWatchOrder(
    findings.map((f) => ({ id: f.id, rung: f.rung, first_brief: f.briefs[0] ?? null, big_if_holds: isBigClaimWaiting(f) })),
    checked, date, config.run.budgets.rung_watch_max,
  );
  const listed = new Set(order);
  const stop = Math.min(o.now() + RUNGS_LIMITS.roundMs, o.endLimit ?? Number.POSITIVE_INFINITY);
  if (stop <= o.now()) {
    log("rung watch: no time left; nothing was checked.");
    return emptyWatch(checked, order.length, [...order].sort(compareFindingIds));
  }

  const feedOf = (id: string) => config.sources.feeds.find((x) => x.id === id);
  const ctx: FeedCtx = feedCtx(o.root, {
    fetch: guardedFetch(o.fetch ?? realFetchFeed, o.now, stop), budget: fetchBudget(RUNGS_LIMITS.roundMs), deadline: stop, now: o.now,
    log, paths: checkCachePaths(o.root),
  });
  /** The checks that did not answer, by finding id. */
  const incomplete = new Set<string>();
  const records = new Map<string, WatchRecord[]>();
  const extra = new Map<string, RungProposal[]>();
  const addRecord = (id: string, r: WatchRecord): void => {
    const list = records.get(id) ?? [];
    list.push(r);
    records.set(id, list);
  };
  const addExtra = (id: string, p: RungProposal): void => {
    const list = extra.get(id) ?? [];
    if (!list.some((x) => x.kind === p.kind && x.url === p.url && x.note === p.note)) list.push(p);
    extra.set(id, list);
  };

  // Crossref: one budget for the Saturday notice records and the `updates:` batches.
  const crossref = feedOf("crossref-updates");
  const crossrefSpend: Spend | null = crossref === undefined ? null : spendOf(crossref);
  // The match runs on the day the counters are read (`countersDue()`, §5.7): stage 3 has just fetched the Retraction Watch file, which the match reads back.
  const saturday = isSaturday(date);
  const saturdayMatches = saturday ? await retractionWatchMatches({ ...o, followed, ctx, crossref, spend: crossrefSpend, incomplete, addRecord }) : null;

  // The notice checks of the morning's list.
  const dois: string[] = [];
  const doiSeen = new Set<string>();
  for (const id of order) {
    for (const d of doisOf(byId.get(id)!)) {
      if (!doiSeen.has(d)) {
        doiSeen.add(d);
        dois.push(d);
      }
    }
  }
  const left = crossref === undefined || crossrefSpend === null ? 0 : Math.max(0, crossref.budget - crossrefSpend.used);
  const asked = dois.slice(0, left * CROSSREF_UPDATES_BATCH);
  let answered = new Set<string>();
  const notices: CrossrefNotice[] = [];
  if (crossref !== undefined && asked.length > 0) {
    const read = await readCrossrefUpdates({ ...crossref, budget: left }, ctx, asked);
    if (read.data !== null) {
      notices.push(...read.data.notices);
      answered = new Set(read.data.answered);
      if (read.data.truncated) log("rung watch: a notice answer held more notices than one page; the check of that DOI is as complete as Crossref allows.");
    }
    if (!read.ok) log(`rung watch: the Crossref notice check did not answer (${read.error ?? "error"}).`);
  } else if (dois.length > 0) {
    log("rung watch: no Crossref request is left for the notice checks.");
  }
  for (const id of order) {
    if (doisOf(byId.get(id)!).some((d) => !answered.has(d))) incomplete.add(id);
  }
  const holders = new Map<string, string[]>();
  for (const f of findings) {
    for (const d of doisOf(f)) holders.set(d, [...(holders.get(d) ?? []), f.id]);
  }
  const corrections = readCorrections(o.contentDir)?.corrections ?? [];
  for (const n of notices) {
    for (const u of n.updates) {
      const kind = u.type === "retraction" ? "retraction" : u.type === "expression_of_concern" ? "expression_of_concern" : null;
      const isCorrection = u.type === "correction" || u.type === "erratum";
      if (kind === null && !isCorrection) continue;
      for (const id of holders.get(u.doi) ?? []) {
        if (!listed.has(id)) continue;
        const f = byId.get(id)!;
        if (kind !== null) {
          if (isFollowed(f.rung)) addRecord(id, noticeRecord(kind, n));
        } else if (!retractionOnly(f) && !sourceDoisOf(f).includes(n.doi) && !answersNotice(corrections, id, n)) {
          addExtra(id, { finding_id: id, kind: "correction", to: null, date: n.published, url: doiUrl(n.doi), note: PROPOSAL_NOTES.correction });
        }
      }
    }
  }

  // ClinicalTrials.gov.
  const trialBaseline = readTrialBaseline(o.root);
  const newBaseline: TrialBaseline = { ...trialBaseline };
  await trialChecks({ ...o, order, byId, ctx, incomplete, addExtra, baseline: trialBaseline, newBaseline, feed: feedOf("ctgov") });

  // The climb lookups.
  await climbLookups({ ...o, order, byId, findings, ctx, incomplete, addRecord, feedOf });

  // The archive index: a cited page that broke or changed.
  const archive = readArchiveIndex(o.contentDir);
  if (archive !== null) {
    for (const id of order) {
      const f = byId.get(id)!;
      if (retractionOnly(f)) continue;
      for (const s of f.sources) {
        const check = archive.urls[normalizeUrl(s.url)]?.last_check;
        if (check === null || check === undefined || check.result === "ok" || check.result === "unknown") continue;
        if (check.date < addDays(date, -13) || check.date > date) continue;
        if (corrections.some((c) => c.finding_id === id && c.date >= check.date)) continue;
        const kind = check.result === "broken" ? "source_missing" : "source_changed";
        addExtra(id, { finding_id: id, kind, to: null, date: check.date, url: normalizeUrl(s.url), note: PROPOSAL_NOTES[kind] });
      }
    }
  }

  // The fast routes (§5.8): after the usual checks, inside their own 2 minutes, never shortening what came before and never touching `incomplete`, `checked`,
  // `findings_checked` or `not_reached`. A throw inside is logged and the watch goes on without them.
  let fastResult: FastWatchResult | null = null;
  if (config.run.budgets.fast_route_max > 0) {
    const fastStart = o.now();
    const fastStop = Math.min(fastStart + RUNGS_LIMITS.fastMs, o.endLimit ?? Number.POSITIVE_INFINITY);
    if (fastStop - fastStart < FAST_MIN_MS) {
      log("rung watch fast routes: no time left; they were not run.");
    } else {
      try {
        const fastFetch = guardedFetch(o.fetch ?? realFetchFeed, o.now, fastStop);
        const fastCtx: FeedCtx = feedCtx(o.root, { fetch: fastFetch, budget: fetchBudget(RUNGS_LIMITS.fastMs), deadline: fastStop, now: o.now, log, paths: checkCachePaths(o.root) });
        fastResult = await fastRouteWatch({
          root: o.root, date, config, findings, archive, corrections, ctx: fastCtx, stop: fastStop, proposed: watchState.proposed, last: watchState.fast,
          openalex: o.openalex !== undefined ? o.openalex : lazyOpenAlex(o, fastFetch), log,
        });
        for (const p of fastResult.proposals) addExtra(p.finding_id, p);
      } catch (e) {
        fastResult = null;
        log(`rung watch fast routes: stopped by an error (${e instanceof Error ? e.message.slice(0, 200) : "unknown"}); the watch goes on without them.`);
      }
    }
  }

  // Decide.
  const script: ScriptInput[] = [];
  const proposals: RungProposal[] = [];
  const withChange = new Set<string>();
  for (const id of [...new Set([...order, ...(saturdayMatches ?? [])])].sort(compareFindingIds)) {
    const f = byId.get(id);
    if (f === undefined || !isFollowed(f.rung)) continue;
    const watched: WatchedFinding = { id, rung: f.rung, lastRungDate: lastRungDate(f.rung_history), sourceDois: sourceDoisOf(f), ownDois: doisOf(f) };
    // Within a kind the first record that applies decides, so a notice with a Crossref record of its own (a certain change) goes before a
    // Retraction Watch row that has none (a proposal), whichever source found it first; the sort is stable, so the rest keep their order.
    const found = [...(records.get(id) ?? [])].sort((a, b) => Number(b.hasRecord) - Number(a.hasRecord));
    const decision = decideRungChange(watched, found, date);
    if (decision.action === "change") {
      const c = decision.change;
      script.push({
        change: c,
        source: { kind: c.kind === "journal_version" ? "paper" : "notice", title: c.title, publisher: c.publisher, url: doiUrl(c.doi), doi: c.doi, published_at: c.date, seen_as: "fetched" },
      });
      withChange.add(id);
    } else if (decision.action === "proposal") {
      proposals.push(decision.proposal);
    }
  }
  for (const [, list] of extra) proposals.push(...list);
  const valid = proposals.filter((p) => {
    const ok = RungProposal.safeParse(p).success;
    if (!ok) log(`rung watch: a proposal for ${p.finding_id} breaks its schema and is left out.`);
    return ok;
  });
  valid.sort((a, b) => PROPOSAL_ORDER.indexOf(a.kind) - PROPOSAL_ORDER.indexOf(b.kind) || compareFindingIds(a.finding_id, b.finding_id) || byCodeUnit(a.url ?? "", b.url ?? ""));

  // The state.
  const complete = order.filter((id) => !incomplete.has(id));
  const next: Record<string, string> = {};
  for (const f of followed) if (Object.hasOwn(checked, f.id)) next[f.id] = checked[f.id]!;
  for (const id of complete) if (!withChange.has(id)) next[id] = date;
  const notReached = order.filter((id) => incomplete.has(id)).sort(compareFindingIds);
  if (o.writeState === true) {
    // `proposed` and `fast` are kept as they were, less the ids that are no longer stored findings (§5.8).
    const stored = new Set(findings.map((f) => f.id));
    const kept = <T>(m: Readonly<Record<string, T>>): Record<string, T> => Object.fromEntries(Object.entries(m).filter(([id]) => stored.has(id)));
    writeRungWatch(o.root, { checked: next, proposed: kept(fastResult?.proposed ?? watchState.proposed), fast: kept(fastResult?.fast ?? watchState.fast) });
    const seen = Object.keys(newBaseline).length > 0 || Object.keys(trialBaseline).length > 0;
    if (seen) writeFileAtomic(trialBaselinePath(o.root), jsonText({ schema_version: 1, trials: Object.fromEntries(Object.keys(newBaseline).sort(byCodeUnit).map((k) => [k, newBaseline[k]!])) }, TrialBaselineFile));
  }
  log(`rung watch: ${complete.length} of ${order.length} findings checked, ${script.length} script change${script.length === 1 ? "" : "s"}, ${valid.length} proposal${valid.length === 1 ? "" : "s"}${notReached.length > 0 ? `, ${notReached.length} not reached` : ""}.`);
  const fast: FastWatchSummary | null = fastResult === null ? null : { read: fastResult.read, not_reached: fastResult.not_reached, proposals: fastResult.proposals.length, requests: fastResult.requests };
  return { script, proposals: valid, listed: order.length, findings_checked: complete.length, not_reached: notReached, checked: next, fast };
}

/**
 * The rerun read's OpenAlex client, made when the first request is asked (so a morning with no rerun read builds none): the run's key (null: keyless), the watch's guarded fetcher, which stops at the
 * fast routes' time and measures it on the run's clock, and no deadline of its own for the same reason. A client that cannot be made is a request that throws, which the read logs and leaves the
 * finding's turn.
 */
function lazyOpenAlex(o: RungWatchOptions, fetch: typeof realFetchFeed): OpenAlexReader {
  let client: OpenAlexReader | null = null;
  return {
    request(url, what) {
      client ??= createOpenAlexClient({
        cacheDir: checkCachePaths(o.root).openalexDir, query: paceQuery(o.config.index), provisionalWeeks: o.config.run.pace.provisional_weeks, today: o.date,
        apiKey: o.openalexKey ?? null, now: () => new Date(o.now()), fetch,
      });
      return client.request(url, what);
    },
  };
}

/**
 * The Saturday match of the Retraction Watch file (§5.8): for every followed finding with DOIs, the rows of nature `Retraction` or
 * `Expression of concern` whose `OriginalPaperDOI` is one of its DOIs. The notice's Crossref record is read first (inside the
 * `crossref-updates` budget) unless its DOI is already among the finding's sources; no record (404, or a row whose notice is no DOI) is a
 * `no_record` notice for the decision, and a read that failed leaves the finding's check incomplete. Skipped, with a line, when the
 * file was not fetched this morning. Returns the ids the match touched.
 */
async function retractionWatchMatches(o: {
  root: string; date: string; contentDir: string; followed: Finding[]; ctx: FeedCtx; crossref: LoadedConfig["sources"]["feeds"][number] | undefined; spend: Spend | null;
  incomplete: Set<string>; addRecord: (id: string, r: WatchRecord) => void; log?: (line: string) => void;
}): Promise<string[]> {
  const log = o.log ?? noop;
  const requests = metricsFor(o.root, o.contentDir, o.date)?.inputs?.counters.find((c) => c.id === "ai_retractions")?.requests ?? [];
  if (requests.length === 0 || taipeiDateOf(requests[0]!.fetched_at) !== o.date) {
    log("rung watch: the Retraction Watch file was not fetched this morning; its match is skipped.");
    return [];
  }
  const data = cachedRetractions(o.root, requests, o.date);
  if (data === null) {
    log("rung watch: this morning's Retraction Watch file could not be read back; its match is skipped.");
    return [];
  }
  const byOriginal = new Map<string, { kind: NoticeRecord["kind"]; notice: string | null }[]>();
  for (const row of data.rows) {
    const nature = row.nature.trim().toLowerCase();
    const kind = nature === "retraction" ? "retraction" : nature === "expression of concern" ? "expression_of_concern" : null;
    if (kind === null || row.original_doi === null) continue;
    byOriginal.set(row.original_doi, [...(byOriginal.get(row.original_doi) ?? []), { kind, notice: row.retraction_doi }]);
  }
  const records = new Map<string, NoticeRecord | "none" | "failed">();
  const touched: string[] = [];
  for (const f of o.followed) {
    const have = sourceDoisOf(f);
    for (const doi of doisOf(f)) {
      for (const row of byOriginal.get(doi) ?? []) {
        touched.push(f.id);
        if (row.notice === null) {
          o.addRecord(f.id, noRecordNotice(row.kind));
          continue;
        }
        if (have.includes(row.notice)) continue;
        const cacheKey = `${row.kind}|${row.notice}`;
        let rec = records.get(cacheKey);
        if (rec === undefined) {
          rec = o.crossref === undefined || o.spend === null ? "failed" : await noticeFromCrossref(o.ctx, o.crossref.url, o.spend, row.kind, row.notice);
          records.set(cacheKey, rec);
        }
        if (rec === "failed") o.incomplete.add(f.id);
        else o.addRecord(f.id, rec === "none" ? noRecordNotice(row.kind) : rec);
      }
    }
  }
  return [...new Set(touched)];
}

/** The Crossref record of a notice: its notice record, "none" when Crossref has no such record (404), "failed" when the read did not answer. */
async function noticeFromCrossref(ctx: FeedCtx, base: string, spend: Spend, kind: NoticeRecord["kind"], doi: string): Promise<NoticeRecord | "none" | "failed"> {
  const r = await get(ctx, spend, crossrefRecordUrl(base, doi));
  if (r.status === 404) return "none";
  if (!r.ok || r.body === null) return "failed";
  const rec = parseCrossrefRecord(r.body);
  return rec === null ? "failed" : noticeRecord(kind, rec);
}

/** The studies of the morning's trials against the baseline: a different status or phase list is a `trial_change` proposal. */
async function trialChecks(o: {
  root: string; date: string; contentDir: string; order: string[]; byId: Map<string, Finding>; ctx: FeedCtx; incomplete: Set<string>;
  addExtra: (id: string, p: RungProposal) => void; baseline: TrialBaseline; newBaseline: TrialBaseline; feed: LoadedConfig["sources"]["feeds"][number] | undefined;
}): Promise<void> {
  const trialsOf = (id: string): string[] => (retractionOnly(o.byId.get(id)!) ? [] : [...new Set(o.byId.get(id)!.artefacts.trial)].sort(byCodeUnit));
  const all: string[] = [];
  const seen = new Set<string>();
  for (const id of o.order) {
    for (const t of trialsOf(id)) {
      if (!seen.has(t)) {
        seen.add(t);
        all.push(t);
      }
    }
  }
  if (all.length === 0) return;
  if (o.feed === undefined) {
    for (const id of o.order) if (trialsOf(id).length > 0) o.incomplete.add(id);
    return;
  }
  const spentToday = (metricsFor(o.root, o.contentDir, o.date)?.inputs?.counters.find((c) => c.id === "ai_drugs")?.requests ?? [])
    .filter((r) => taipeiDateOf(r.fetched_at) === o.date).length;
  const left = Math.max(0, o.feed.budget - spentToday);
  const asked = all.slice(0, left * CTGOV_BATCH);
  const lookup = left === 0 ? new Map() : (await readCtgov({ ...o.feed, budget: left }, o.ctx, asked)).data ?? new Map();
  for (const id of o.order) {
    for (const nct of trialsOf(id)) {
      if (!lookup.has(nct)) {
        o.incomplete.add(id);
        continue;
      }
      const study = lookup.get(nct);
      if (study === null || study === undefined) continue;
      const now = { status: study.protocolSection?.statusModule?.overallStatus ?? "", phases: [...(study.protocolSection?.designModule?.phases ?? [])], seen: o.date };
      const before = o.baseline[nct];
      if (before !== undefined && (before.status !== now.status || before.phases.join("|") !== now.phases.join("|"))) {
        o.addExtra(id, { finding_id: id, kind: "trial_change", to: null, date: o.date, url: `https://clinicaltrials.gov/study/${nct}`, note: PROPOSAL_NOTES.trial_change });
      }
      o.newBaseline[nct] = now;
    }
  }
}

/** The published DOIs a claimed or preprint finding's preprints point to, asked of arXiv, bioRxiv and medRxiv and Crossref; each journal version found is read as a Crossref record. */
async function climbLookups(o: {
  date: string; config: LoadedConfig; order: string[]; byId: Map<string, Finding>; findings: Finding[]; ctx: FeedCtx; incomplete: Set<string>;
  addRecord: (id: string, r: WatchRecord) => void; feedOf: (id: string) => LoadedConfig["sources"]["feeds"][number] | undefined;
}): Promise<void> {
  const claimed = o.order.map((id) => o.byId.get(id)!).filter((f) => isClaimedRung(f.rung));
  if (claimed.length === 0) return;
  const refs = new Map(claimed.map((f) => [f.id, preprintRefs(f)] as const));
  /** finding id -> the published DOIs found for it. */
  const published = new Map<string, Set<string>>();
  const found = (id: string, doi: string | null): void => {
    if (doi === null) return;
    const set = published.get(id) ?? new Set<string>();
    set.add(doi);
    published.set(id, set);
  };
  const open = (id: string): void => void o.incomplete.add(id);
  const own = { id: "rung-watch-lookups", max: Number.POSITIVE_INFINITY, used: 0 } satisfies Spend;

  // arXiv: up to 100 ids a request, one request at a time.
  const arxivBase = o.feedOf("arxiv-math")?.url ?? "https://export.arxiv.org/api/query";
  const arxivIds = [...new Set([...refs.values()].flatMap((r) => r.arxiv))].sort(byCodeUnit);
  const arxivDoi = new Map<string, string | null>();
  for (let i = 0; i < arxivIds.length; i += RUNGS_LIMITS.arxivBatch) {
    const batch = arxivIds.slice(i, i + RUNGS_LIMITS.arxivBatch);
    const r = await get(o.ctx, own, `${arxivBase}?id_list=${batch.join(",")}&max_results=${batch.length}`);
    if (!r.ok || r.body === null) continue;
    try {
      const page = parseArxivEntries(r.body);
      for (const id of batch) arxivDoi.set(id, page.entries.find((e) => e.id === id)?.doi ?? null);
    } catch (e) {
      o.ctx.log(`rung watch: an arXiv answer did not parse (${parseClass(e)}).`);
    }
  }
  for (const [id, r] of refs) {
    for (const a of r.arxiv) {
      if (arxivDoi.has(a)) found(id, arxivDoi.get(a) ?? null);
      else open(id);
    }
  }

  // bioRxiv and medRxiv: one DOI a request.
  const biorxiv = [...refs.entries()].flatMap(([id, r]) => r.biorxiv.map((b) => ({ id, ...b })));
  await pool(biorxiv, RUNGS_LIMITS.lookups, async (b) => {
    const servers = b.server === null ? (["biorxiv", "medrxiv"] as const) : ([b.server] as const);
    let answeredOnce = false;
    for (const server of servers) {
      const base = (o.feedOf(server)?.url ?? `https://api.biorxiv.org/details/${server}`).replace("/details/", "/pubs/");
      const r = await get(o.ctx, own, `${base}/${doiPath(b.doi)}`);
      if (!r.ok || r.body === null) continue;
      answeredOnce = true;
      let doi: string | null = null;
      try {
        const root = JSON.parse(r.body.toString("utf8")) as unknown;
        const row = isObj(root) && Array.isArray(root.collection) ? root.collection.find((c: unknown) => isObj(c) && typeof c.published_doi === "string" && normalizeDoi(c.published_doi) !== null) : undefined;
        doi = isObj(row) && typeof row.published_doi === "string" ? normalizeDoi(row.published_doi) : null;
      } catch {
        answeredOnce = false;
      }
      if (doi !== null) {
        found(b.id, doi);
        return;
      }
    }
    if (!answeredOnce) open(b.id);
  });

  // Crossref: a preprint DOI's `is-preprint-of`.
  const crossref = o.feedOf("crossref-updates")?.url ?? "https://api.crossref.org/works";
  const asks = [...refs.entries()].flatMap(([id, r]) => r.crossref.map((doi) => ({ id, doi })));
  await pool(asks, RUNGS_LIMITS.lookups, async (a) => {
    const r = await get(o.ctx, own, crossrefRecordUrl(crossref, a.doi));
    if (r.status === 404) return;
    const rec = r.ok && r.body !== null ? parseCrossrefRecord(r.body) : null;
    if (rec === null) open(a.id);
    else for (const doi of rec.preprintOf) found(a.id, doi);
  });

  // Each distinct journal version, as a Crossref record, once.
  const dois = [...new Set([...published.values()].flatMap((s) => [...s]))].sort(byCodeUnit);
  const read = new Map<string, CrossrefRecord | "none" | "failed">();
  await pool(dois, RUNGS_LIMITS.lookups, async (doi) => {
    const r = await get(o.ctx, own, crossrefRecordUrl(crossref, doi));
    if (r.status === 404) read.set(doi, "none");
    else {
      const rec = r.ok && r.body !== null ? parseCrossrefRecord(r.body) : null;
      read.set(doi, rec ?? "failed");
    }
  });
  const holders = new Map<string, string[]>();
  for (const f of o.findings) for (const d of doisOf(f)) holders.set(d, [...(holders.get(d) ?? []), f.id]);
  for (const [id, set] of published) {
    for (const doi of [...set].sort(byCodeUnit)) {
      const rec = read.get(doi);
      if (rec === undefined || rec === "failed") {
        open(id);
        continue;
      }
      if (rec === "none") continue;
      const url = doiUrl(doi);
      const journal: JournalRecord = {
        kind: "journal_version", doi, hasRecord: true, title: sourceTitle(rec.title), publisher: sourcePublisher(rec.container, rec.publisher), date: rec.published, url,
        primary: rec.type === "journal-article" && isPrimary(url, "paper", o.config), heldByOther: (holders.get(doi) ?? []).some((other) => other !== id),
      };
      o.addRecord(id, journal);
    }
  }
}

// ── The safety flags (§8.9) ──────────────────────────────────────────────────────────────────────

/** `explainer.found.en` as `explainer.found` and `sources[0].title` as `sources.0.title`: a path inside a stored record as a correction names it. */
function correctionPath(inside: string): string {
  return inside.replace(/\[(0|[1-9][0-9]*)\]/g, ".$1").replace(/\.(?:en|zh)$/, "");
}

/**
 * `validateAll()` over the content folder, reading the current lists (§4.12 "Stored records"): each stored finding, brief (or day file), issue,
 * Learn piece or term that the site skips for `DUAL_USE`, or for `BLOCKED_HOST` on a URL in its text (`leavesOut()`), as the record a
 * correction names (one of its five targets, SPEC §4.10), the path in a correction's form and the code, never the matched text. A hit counts only at a path a `removed` correction may rewrite
 * (`isRemovablePath()`), so one in an id is never sent, and a term that fails either code in its own name is not sent at all (§8.9). Sorted
 * by record, path and code, each once. Null when the validator could not run (a bad config, say): the caller says so in the notes.
 */
export function safetyFlags(o: { contentDir: string; config: LoadedConfig; log?: (line: string) => void }): FlaggedRecord[] | null {
  const log = o.log ?? noop;
  let result: ReturnType<typeof validateAll>;
  try {
    result = validateAll(o.contentDir, { perFile: true, config: o.config });
  } catch (e) {
    log(`safety flags: the validator could not run (${(e as Error).name}).`);
    return null;
  }
  const terms = readGlossary(o.contentDir)?.terms ?? [];
  const glossary = result.files.find((f) => f.file === "glossary.json");
  const hidden = hiddenTermIds((glossary?.issues ?? []).map((i) => ({ ...i, path: `glossary.json: ${i.path}` })), terms);
  const out = new Map<string, FlaggedRecord>();
  const add = (target: Partial<Pick<FlaggedRecord, "finding_id" | "edition_date" | "term_id" | "issue_id" | "learn_id">>, inside: string, code: string): void => {
    const keys = { finding_id: null, edition_date: null, term_id: null, issue_id: null, learn_id: null, ...target };
    const record = correctionRecord(keys);
    if (record === null) return;
    const path = correctionPath(inside);
    if (!isRemovablePath(record, path)) return;
    const flagged = FlaggedRecord.safeParse({ ...keys, path, code });
    if (!flagged.success) return;
    out.set(JSON.stringify([keys.finding_id, keys.edition_date, keys.term_id, keys.issue_id, keys.learn_id, path, code]), flagged.data);
  };
  for (const file of result.files) {
    for (const issue of file.issues) {
      if (issue.code !== "DUAL_USE" && issue.code !== "BLOCKED_HOST") continue;
      if (!leavesOut(file.file, issue)) continue;
      const finding = /^findings\/(.+)\.json$/.exec(file.file)?.[1];
      const edition = /^briefs\/(\d{4}-\d{2}-\d{2})\.json$/.exec(file.file)?.[1];
      const issueFile = /^issues\/(.+)\.json$/.exec(file.file)?.[1];
      const learnFile = /^learn\/(.+)\.json$/.exec(file.file)?.[1];
      if (finding !== undefined) {
        add({ finding_id: finding }, issue.path, issue.code);
      } else if (edition !== undefined) {
        add({ edition_date: edition }, issue.path, issue.code);
      } else if (issueFile !== undefined) {
        add({ issue_id: issueFile }, issue.path, issue.code);
      } else if (learnFile !== undefined) {
        add({ learn_id: learnFile }, issue.path, issue.code);
      } else if (file.file === "glossary.json") {
        const m = /^terms\[(0|[1-9][0-9]*)\]\.(.+)$/.exec(issue.path);
        const term = m === null ? undefined : terms[Number(m[1])];
        if (term === undefined || hidden.has(term.id)) continue;
        add({ term_id: term.id }, m![2]!.replace(/^(?:en|zh)\./, ""), issue.code);
      }
    }
  }
  return [...out.values()].sort((a, b) =>
    compareFindingIds(a.finding_id ?? "~", b.finding_id ?? "~") || byCodeUnit(a.edition_date ?? "~", b.edition_date ?? "~")
    || byCodeUnit(a.term_id ?? "~", b.term_id ?? "~") || byCodeUnit(a.issue_id ?? "~", b.issue_id ?? "~") || byCodeUnit(a.learn_id ?? "~", b.learn_id ?? "~")
    || byCodeUnit(a.path, b.path) || byCodeUnit(a.code, b.code));
}

// ── Deleting a hidden term (§8.9) ────────────────────────────────────────────────────────────────

/** The records a PR that deletes hidden glossary terms changes (§0.2's one hand edit of `content/`). */
export interface TermWorld {
  glossary: GlossaryFile;
  findings: readonly Finding[];
  corrections: CorrectionsFile;
  briefs: readonly BriefType[];
  reports: ReportsFile;
  /** The stored Learn pieces, when the PR changes them: each loses the deleted terms from its `terms` as a finding does (SPEC §4.16). Absent leaves them out of the world. */
  learn?: readonly LearnPiece[];
}

export interface WithoutTerms {
  world: TermWorld;
  /** The ids of the corrections deleted with the terms. */
  removed: string[];
  /** Each kept correction's old id and its new one, where the two differ. */
  renumbered: Record<string, string>;
}

const correctionId = (n: number): string => `C-${String(n).padStart(4, "0")}`;

/**
 * The records after the PR that deletes the terms `ids`, which fail `DUAL_USE` or `BLOCKED_HOST` in their own name (§8.9): the terms leave
 * `glossary.json` and each finding's `terms`; every correction that names such a term by `term_id` leaves `corrections.json` and the
 * `corrections` of every brief that lists it (a correction names an existing record, XREF; its `before` and `after` are the text of the record
 * that is gone, and the site prints the term's id beside it, which holds the name); the corrections that remain are renumbered from C-0001 in
 * file order with no gap (XREF's sequence rule), the new ids carried into each brief's lines and each report's `correction_id`. A correction
 * about a term answers no report (a report's correction is on the report's finding, REPORT_UPHELD), so no report loses its correction.
 * The `seed/ledger/` files that list a term are edited by hand with it; they hold no corrections. Pure: the inputs are not changed.
 */
export function withoutTerms(world: TermWorld, ids: Iterable<string>): WithoutTerms {
  const gone = new Set(ids);
  const removed: string[] = [];
  const renumbered: Record<string, string> = {};
  const map = new Map<string, string>();
  const kept: CorrectionsFile["corrections"] = [];
  for (const c of world.corrections.corrections) {
    if (c.term_id !== null && gone.has(c.term_id)) {
      removed.push(c.id);
      continue;
    }
    const id = correctionId(kept.length + 1);
    map.set(c.id, id);
    if (id !== c.id) renumbered[c.id] = id;
    kept.push({ ...c, id });
  }
  const dropped = new Set(removed);
  return {
    world: {
      glossary: { ...world.glossary, terms: world.glossary.terms.filter((t) => !gone.has(t.id)).map((t) => ({ ...t })) },
      findings: world.findings.map((f) => ({ ...f, terms: f.terms.filter((t) => !gone.has(t)) })),
      corrections: { ...world.corrections, corrections: kept },
      briefs: world.briefs.map((b) => ({
        ...b,
        corrections: b.corrections.filter((l) => !dropped.has(l.id)).map((l) => ({ ...l, id: map.get(l.id) ?? l.id })),
      })),
      reports: { ...world.reports, reports: world.reports.reports.map((r) => ({ ...r, correction_id: r.correction_id === null ? null : map.get(r.correction_id) ?? null })) },
      ...(world.learn === undefined ? {} : { learn: world.learn.map((p) => ({ ...p, terms: p.terms.filter((t) => !gone.has(t)) })) }),
    },
    removed,
    renumbered,
  };
}

// ── The post-publish link check (§8.11) ──────────────────────────────────────────────────────────

/** §8.11: at most 300 URLs, 8 at a time, a 3-minute round, not started with under 6 minutes left. */
export const LINKS_LIMITS = { maxUrls: 300, concurrency: 8, roundMs: 3 * MIN, minLeftMs: 6 * MIN } as const;

export interface LinkResult {
  url: string;
  result: "ok" | "unknown" | "broken" | "changed";
  http: number | null;
  /** Set when a stored null hash was hashed. */
  sha256: string | null;
  hashed_at: string | null;
}

export interface LinksOutcome {
  record: LinkCheck;
  results: LinkResult[];
  notReached: number;
}

/** One URL the link check asks for: the string as a citing record stores it (else its key), its key and the records that cite it. */
export interface LinkTarget {
  url: string;
  key: string;
  refs: ArchiveRef[];
}

/**
 * Every URL first cited today (§8.11): the archive index's `urls` whose `first_cited` is D, in key code-unit order, each as the citing record
 * stores it (the first of its `refs` that holds it, else the key), without a URL on BLOCKED_HOSTS, at most 300. `total` counts them all.
 */
export function linkTargets(o: { contentDir: string; date: string; archive?: ArchiveIndex | null }): { targets: LinkTarget[]; total: number } {
  const archive = o.archive === undefined ? readArchiveIndex(o.contentDir) : o.archive;
  if (archive === null) return { targets: [], total: 0 };
  const briefs = new Map<string, BriefType | null>();
  const sourcesOf = (ref: string): readonly { url: string }[] => {
    if (ref.endsWith("/brief")) {
      const date = ref.slice(0, 10);
      if (!briefs.has(date)) briefs.set(date, readBrief(o.contentDir, date));
      return briefs.get(date)?.sources ?? [];
    }
    // A Learn piece's own source is read as a brief's (SPEC §4.16: the ref is `learn/<id>`).
    if (ref.startsWith("learn/")) return readLearnPiece(o.contentDir, ref.slice("learn/".length))?.sources ?? [];
    return readFinding(o.contentDir, ref)?.sources ?? [];
  };
  const all: LinkTarget[] = [];
  for (const key of Object.keys(archive.urls).sort(byCodeUnit)) {
    const entry = archive.urls[key]!;
    if (entry.first_cited !== o.date) continue;
    const url = entry.refs.flatMap((ref) => sourcesOf(ref).filter((s) => normalizeUrl(s.url) === key).map((s) => s.url))[0] ?? key;
    if (blockedEntry(url) !== null || blockedEntry(key) !== null) continue;
    all.push({ url, key, refs: [...entry.refs] });
  }
  return { targets: all.slice(0, LINKS_LIMITS.maxUrls), total: all.length };
}

/**
 * §8.11, by the status after redirects: 200 to 399 `ok`; 404, 410 and a host that does not resolve `broken`; anything else `unknown`. A
 * redirect `fetchFeed()` would not follow (more than 5, an invalid Location, a hop off https, a hop into a blocked host) is `unknown`.
 */
export function linkResultOf(r: Pick<FetchResult, "ok" | "status" | "error">): "ok" | "unknown" | "broken" {
  if (r.ok) return "ok";
  if (r.status === 404 || r.status === 410 || r.error === "dns") return "broken";
  if (r.error !== "redirects" && r.status !== null && r.status >= 200 && r.status < 400) return "ok";
  return "unknown";
}

/**
 * §8.11. Stops at min(now + 3 min, endLimit - 6 min) on the run's clock; each request's deadline is converted for `fetchFeed()`. Each URL is
 * requested as the citing record stores it, with the snapshot fetcher's headers and limits (15 s, 5 redirects, 3 MiB read for the hash,
 * the run's user agent), 8 at a time, and a redirect into a blocked host is not followed. An answer of HTML whose text hash differs from
 * the stored one is `changed`; a stored null hash is filled with this read's. A URL not started before the stop, or cut by it, is not
 * reached: counted and left as it was. The `broken` list holds one entry for each record that cites a `broken` or `changed` URL.
 * A stored hash is the page's only when the snapshot read the page: where the paper's own abstract stood in, or a Bluesky or Mathstodon post was read from its platform's data (`via` on its snapshot in
 * `<root>/cache/snapshots/`, or a PubMed record page, which a snapshot never requests), the stored hash is the abstract's, so the page's
 * text is neither compared with it nor stored over it.
 */
export async function checkLinks(o: {
  date: string; contentDir: string; config: LoadedConfig; now: Clock; endLimit: number; fetch?: typeof fetchFeed; log?: (line: string) => void;
  /** The repo root, for the snapshots of the morning; without it only a PubMed address is known to hold an abstract's hash. */
  root?: string;
}): Promise<LinksOutcome> {
  const log = o.log ?? noop;
  const fetchImpl = o.fetch ?? realFetchFeed;
  const archive = readArchiveIndex(o.contentDir);
  const { targets, total } = linkTargets({ contentDir: o.contentDir, date: o.date, archive });
  if (total > targets.length) log(`links: ${total - targets.length} URLs over the cap of ${LINKS_LIMITS.maxUrls} not checked.`);
  const stop = Math.min(o.now() + LINKS_LIMITS.roundMs, o.endLimit - LINKS_LIMITS.minLeftMs);
  const results: (LinkResult | null)[] = new Array(targets.length).fill(null);
  await pool(targets, LINKS_LIMITS.concurrency, async (t, i) => {
    if (o.now() >= stop) return;
    const r = await fetchImpl(t.url, {
      timeoutMs: SNAPSHOT_LIMITS.timeoutMs,
      maxBytes: SNAPSHOT_LIMITS.maxBytes,
      truncate: true,
      accept: SNAPSHOT_HEADERS.accept,
      acceptLanguage: SNAPSHOT_HEADERS.acceptLanguage,
      userAgent: o.config.run.user_agent,
      deadline: realDeadline(o.now, stop),
      // A redirect into a blocked host, or to a local address (localhost, an IP literal, `.local`, `.internal`, a port other than the default), is
      // not followed: the link is unknown, and that page is never read.
      refuseRedirect: (hop) => (blockedEntry(hop) !== null ? "the redirect leads to a blocked host" : localTarget(hop) !== null ? "the redirect leads to a local address" : null),
    });
    if (r.error === "timeout" && o.now() >= stop) return; // cut by the stop: not reached
    let result: LinkResult["result"] = linkResultOf(r);
    let sha256: string | null = null;
    let hashedAt: string | null = null;
    if (result === "ok" && !holdsAbstractHash(o.root, t.url)) {
      const h = pageHash(r);
      const stored = archive?.urls[t.key]?.sha256 ?? null;
      if (h !== null && stored === null) {
        sha256 = h;
        hashedAt = taipeiTimestamp(new Date(o.now()));
      } else if (h !== null && stored !== h) {
        result = "changed";
      }
    }
    results[i] = { url: t.url, result, http: r.status, sha256, hashed_at: hashedAt };
  });
  const reached: LinkResult[] = [];
  const broken: LinkCheck["broken"] = [];
  let ok = 0;
  let unknown = 0;
  results.forEach((r, i) => {
    if (!r) return;
    reached.push(r);
    if (r.result === "ok") ok++;
    else if (r.result === "unknown") unknown++;
    else for (const ref of targets[i]!.refs) broken.push({ url: r.url, ref, result: r.result, http: r.http });
  });
  const notReached = targets.length - reached.length;
  const changed = reached.filter((r) => r.result === "changed").length;
  const gone = reached.filter((r) => r.result === "broken").length;
  log(`links: ${reached.length} checked, ${ok} ok, ${unknown} unknown, ${gone} broken, ${changed} changed${notReached ? `, ${notReached} not reached` : ""}.`);
  return { record: { checked_at: taipeiTimestamp(new Date(o.now())), checked: reached.length, ok, unknown, broken }, results: reached, notReached };
}

/** `urls[key].last_check` = `{ date, result, http }`; a stored null hash gets `sha256` and `hashed_at`. Nothing else changes. */
export function applyLinkResults(ix: ArchiveIndex, date: string, results: readonly LinkResult[]): ArchiveIndex {
  const urls: ArchiveIndex["urls"] = { ...ix.urls };
  for (const r of results) {
    const key = normalizeUrl(r.url);
    const entry = urls[key];
    if (!entry) continue;
    const next = { ...entry, last_check: { date, result: r.result, http: r.http } };
    if (entry.sha256 === null && r.sha256 !== null) {
      next.sha256 = r.sha256;
      next.hashed_at = r.hashed_at;
    }
    urls[key] = next;
  }
  return { ...ix, urls };
}

// ── The run log ──────────────────────────────────────────────────────────────────────────────────

const ScriptInputLog = z.strictObject({
  change: z.strictObject({
    finding_id: FindingId, kind: z.enum(["retraction", "expression_of_concern", "journal_version"]), from: Rung, to: Rung, date: IsoDate,
    doi: z.string(), title: z.string(), publisher: z.string(), note: L10n,
  }),
  source: z.strictObject({
    kind: z.enum(SOURCE_KINDS), title: z.string(), publisher: z.string(), url: z.string(), doi: z.string().nullable(), published_at: PublishedAt, seen_as: SeenAs.optional(),
  }),
});

/**
 * logs/D.recheck.json: what the morning's re-check stages left (§8.9). `script` and `proposals` come from the rung watch, `flagged` from the
 * safety flags, `reports` is the whole list after intake (null when intake did not run or was unavailable), and `links` the link check's
 * outcome. The summaries are what the status file's `recheck` record counts. Each part is written when its stage ends, merged into the file.
 */
export const RecheckLog = z.strictObject({
  date: IsoDate,
  script: z.array(ScriptInputLog),
  proposals: z.array(RungProposal),
  flagged: z.array(FlaggedRecord),
  reports: z.array(Report).nullable(),
  rungs: z.strictObject({
    listed: z.int().min(0), findings_checked: z.int().min(0), not_reached: z.array(FindingId),
    // The fast routes' part (§5.8); absent or null when they did not run, and absent in a log written before R3.
    fast: z.strictObject({
      read: z.array(FindingId), not_reached: z.array(FindingId), proposals: z.int().min(0),
      requests: z.strictObject({ mathlib_prs: z.int().min(0), openalex: z.int().min(0), curator: z.int().min(0) }),
    }).nullable().optional(),
  }).nullable(),
  intake: z.strictObject({
    ok: z.boolean(), added: z.int().min(0), decided: z.int().min(0), ignored: z.array(z.int()), duplicates: z.array(z.int()), requests: z.int().min(0),
  }).nullable(),
  links: z.strictObject({
    record: LinkCheck,
    results: z.array(z.strictObject({
      url: z.string(), result: z.enum(["ok", "unknown", "broken", "changed"]), http: z.int().nullable(), sha256: z.string().nullable(), hashed_at: z.string().nullable(),
    })),
    not_reached: z.int().min(0),
  }).nullable(),
});
export type RecheckLog = z.infer<typeof RecheckLog>;

/** logs/D.recheck.json as written; null when it is missing, not JSON, or breaks its schema or is another date's. */
export function readRecheckLog(root: string, date: string): RecheckLog | null {
  try {
    const parsed = RecheckLog.safeParse(JSON.parse(fs.readFileSync(runPaths(root, date).recheck, "utf8")));
    return parsed.success && parsed.data.date === date ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Merges `part` into logs/D.recheck.json (a key given replaces the file's; the others stay, or start empty) and writes it whole. */
export function writeRecheckLog(root: string, date: string, part: Partial<Omit<RecheckLog, "date">>): RecheckLog {
  const had = readRecheckLog(root, date) ?? { date, script: [], proposals: [], flagged: [], reports: null, rungs: null, intake: null, links: null };
  const merged: RecheckLog = { ...had };
  for (const key of Object.keys(part) as (keyof typeof part)[]) {
    if (part[key] !== undefined) (merged as Record<string, unknown>)[key] = part[key];
  }
  writeFileAtomic(runPaths(root, date).recheck, jsonText(merged, RecheckLog));
  return merged;
}

/** The status file's `recheck` record (SPEC §4.8) from the log; null when no part of the re-check ran. */
export function recheckRecord(log: RecheckLog | null): Recheck | null {
  if (log === null || (log.rungs === null && log.intake === null && log.flagged.length === 0 && log.script.length === 0)) return null;
  return {
    findings_checked: log.rungs?.findings_checked ?? 0, rung_changes: log.script.length, proposals: log.proposals.length,
    reports_new: log.intake?.added ?? 0, reports_decided: log.intake?.decided ?? 0, flagged: log.flagged,
  };
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────────

const USAGE = "Usage: tsx scripts/recheck.ts --date YYYY-MM-DD [--rungs] [--intake] [--links] [--dry-run] [--json]";

/** What the CLI says, and exits 2, when a run holds logs/.lock and it was not asked for `--dry-run` (§8.9). */
export const LOCK_HELD_LINE = "A run holds logs/.lock; nothing written.";

/**
 * `--rungs` (the rung watch and the safety flags), `--intake`, `--links`, `--dry-run`, `--json`. No mode flag runs `--rungs` then `--intake`.
 * Reads the repo in the working folder and the content folder (`UT_CONTENT_DIR`). It never writes `cache/rung-watch.json` (only a morning run
 * does), never publishes and never writes to GitHub; `--links` prints the results and edits no archive index. Without `--dry-run`,
 * logs/D.recheck.json is written (merged); with it, nothing. Exit 0 done, 1 intake unavailable or an error, 2 usage or a run holding logs/.lock. `deps.fetch` replaces
 * `fetchFeed()` for the watch and the link check, `deps.fetchImpl` the fetch intake reads GitHub with.
 */
export async function main(argv: string[] = process.argv.slice(2), deps: { now?: Clock; fetchImpl?: typeof fetch; fetch?: typeof fetchFeed } = {}): Promise<number> {
  let values: { date?: string; rungs?: boolean; intake?: boolean; links?: boolean; "dry-run"?: boolean; json?: boolean };
  try {
    ({ values } = parseArgs({
      args: argv,
      options: { date: { type: "string" }, rungs: { type: "boolean" }, intake: { type: "boolean" }, links: { type: "boolean" }, "dry-run": { type: "boolean" }, json: { type: "boolean" } },
      strict: true,
      allowPositionals: false,
    }));
  } catch {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  const now = deps.now ?? Date.now;
  const date = values.date ?? taipeiToday(new Date(now()));
  if (!isValidDate(date)) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  const none = !values.rungs && !values.intake && !values.links;
  const doRungs = none || values.rungs === true;
  const doIntake = none || values.intake === true;
  const doLinks = values.links === true;
  const dryRun = values["dry-run"] === true;
  const root = process.cwd();
  // The CLI merges into the file the morning's stages write (§8.9): it never runs over a live run. It only reads the lock (agent:check's own test,
  // a lock held by a live process and under two hours old) and takes none, so it never stops a morning; a dry run writes nothing and may run.
  if (!dryRun && lockHeld(runPaths(root, date).lock, now())) {
    process.stderr.write(`${LOCK_HELD_LINE}\n`);
    return 2;
  }
  const lines: string[] = [];
  const log = (line: string): void => {
    if (!values.json) process.stderr.write(`${line}\n`);
  };
  try {
    const config = loadConfig(path.join(root, "config"));
    const content = path.resolve(root, contentDirSetting());
    const part: Partial<Omit<RecheckLog, "date">> = {};
    let intakeOk = true;
    if (doRungs) {
      const watch = await recheckFindings({ root, date, contentDir: content, config, now, fetch: deps.fetch, log });
      const flagged = safetyFlags({ contentDir: content, config, log });
      part.script = watch.script;
      part.proposals = watch.proposals;
      part.flagged = flagged ?? [];
      part.rungs = { listed: watch.listed, findings_checked: watch.findings_checked, not_reached: watch.not_reached, fast: watch.fast };
      lines.push(`Rungs: ${watch.findings_checked} of ${watch.listed} findings checked, ${watch.script.length} script changes, ${watch.proposals.length} proposals${watch.not_reached.length ? `, ${watch.not_reached.length} not reached` : ""}.`);
      lines.push(flagged === null ? "Flags: the validator could not run." : `Flags: ${flagged.length} flagged.`);
    }
    if (doIntake) {
      const intake = await intakeReports({ date, contentDir: content, config, now, fetchImpl: deps.fetchImpl ?? fetch, log });
      intakeOk = intake.ok;
      part.intake = { ok: intake.ok, added: intake.added, decided: intake.decided, ignored: intake.ignored, duplicates: intake.duplicates, requests: intake.requests };
      part.reports = intake.ok ? intake.reports : null;
      lines.push(intake.ok
        ? `Intake: ${intake.reports.length} reports, ${intake.added} new, ${intake.decided} decided by the owner, ${intake.ignored.length} not parseable, ${intake.duplicates.length} duplicates.`
        : "Report intake unavailable today.");
    }
    if (doLinks) {
      const links = await checkLinks({ date, contentDir: content, config, now, endLimit: Number.POSITIVE_INFINITY, fetch: deps.fetch, log, root });
      part.links = { record: links.record, results: links.results, not_reached: links.notReached };
      const gone = links.results.filter((r) => r.result === "broken").length;
      const changed = links.results.filter((r) => r.result === "changed").length;
      lines.push(`Links: ${links.record.checked} checked, ${links.record.ok} ok, ${links.record.unknown} unknown, ${gone} broken, ${changed} changed, ${links.notReached} not reached.`);
    }
    const out = dryRun ? { date, ...part } : writeRecheckLog(root, date, part);
    process.stdout.write(values.json ? jsonText(out) : `${lines.join("\n")}\n`);
    return intakeOk ? 0 : 1;
  } catch (e) {
    process.stderr.write(`recheck: ${e instanceof Error ? e.message : String(e)}\n`);
    return 1;
  }
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) void main().then((code) => { process.exitCode = code; });
