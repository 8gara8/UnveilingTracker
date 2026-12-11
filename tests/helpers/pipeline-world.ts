// The pipeline draft and its world (SPEC §8.2 "Tests", §10 P3 item 1: "P3 writes this project's" pipeline drafts): the sample weekday
// draft of fixtures/src/drafts.ts, derived at test time, for the morning of 2026-10-14 that tests/daily.test.ts runs end to end, and the
// fixture feeds that morning reads. Nothing is stored: the draft is `editionDraft("weekday")` with its `generated_at` set and the parts
// that need a reader's report taken out, turned into the day draft a filing writes from R3 on (`dayDraftOf()`, SPEC §4.5), and the pages
// are written from the sample evidence's texts, so the texts, the article types and the sources a rule reads are the sample's own, and the
// pipeline's collect, snapshot, evidence and validator stages are the real ones.
// Cyber's tests/helpers/pipeline-world.ts is the pattern (`transcriptJsonl`, a world built by the real stages); its drafts folder is not
// copied (SPEC §10 P3 item 1).
//
// What the world holds, and why each part is as it is (tests/pipeline-draft.test.ts pins them):
//  - The records stored before D: `contentBeforeD()` of tests/helpers/publish-world.ts (the sample week's findings, glossary, briefs,
//    metrics, status and archive index), which already holds the report JL closed before the run and leaves out the one brought in on D,
//    so the draft has no open report to answer.
//  - The draft: the weekday draft, as a day draft (no Lead, story, ideas, deep dive or review; the story's finding is the first item), less its report decision and the correction that decision answers (the report it answers is brought in on
//    D, and the world does not store it), and less the ids the real context cannot list. The correction for the report JL closed before the
//    run stays, since that report is stored. Every other part stays.
//  - The feeds: a copy of fixtures/feeds with one page for each URL the draft cites, so that `snapshotUrls()` finds the text and, for a
//    Nature or Springer page, the `dc.type` meta of the sample's article types. The fake agent reports each cited URL as a fetch.
// Everything read back is data.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { editionDraft } from "@/fixtures/src/drafts";
import { WEEKDAY_DECISION } from "@/fixtures/src/world";
import { editionEvidence } from "@/fixtures/src/inputs";
import { CONFIG_DIR, loadConfig, type LoadedConfig } from "@/lib/config";
import { buildContext } from "@/lib/context";
import { at } from "@/lib/dates";
import { windowAnnouncement } from "@/lib/feeds/arxiv";
import { metricsFor } from "@/lib/run-inputs";
import type { AgentContext } from "@/lib/schema/context";
import type { DraftBrief, DraftDay } from "@/lib/schema/draft";
import type { MetricsFile } from "@/lib/schema/metrics";
import { CandidateLogFile } from "@/lib/collect";
import { Pack } from "@/lib/schema/pack";
import { normalizeUrl } from "@/lib/urls";
import { readContextInput } from "@/scripts/build-context";
import { collect } from "@/scripts/collect";
import { arxivApiUrl } from "@/scripts/lib/feeds";
import { runPaths, type RunPaths } from "@/scripts/lib/paths";
import { citedUrls } from "@/scripts/lib/snapshot";
import { runMetrics } from "@/scripts/metrics";
import { PIPELINE_DATE, REPO, TEST_IDENTITY, type Harness } from "./harness";
import { dayDraftOf } from "./day-world";
import { contentBeforeD } from "./publish-world";

/** A pipeline draft's `generated_at` when none is given: inside the news window's end and the deadline of every normal start from 03:20 to 03:40. */
export const PIPELINE_GENERATED_AT = "2026-10-14T03:41:18+08:00";

/**
 * The pipeline's Saturday (SPEC §8.2 stage 9a): a Saturday of the sample's calendar with no stored issue (the sample's own issue is dated
 * 2026-10-24), run over the records stored before 2026-10-14 like the Wednesday, with the feeds of `buildPipelineFeeds(PIPELINE_SATURDAY)`.
 */
export const PIPELINE_SATURDAY = "2026-10-17";

/**
 * A Saturday filing's `generated_at`: inside the news window's end (03:15) and the context's deadline, which a filing that starts from 03:20 to
 * 03:25 gets as 03:39 (`filingBudget()` ends 12 + 4 minutes before `issueStartBy`, less the 5 minute context reserve).
 */
export const SATURDAY_GENERATED_AT = `${PIPELINE_SATURDAY}T03:36:00+08:00`;

/**
 * The Saturday's day draft (SPEC §4.5 `DraftDay`): a quiet day, no finding filed, no rung change and no decision. It keeps the one correction that
 * answers the report JL closed before the run (the weekday draft's own), so that the validator has no REPORT_UPHELD to repair and the only page the
 * agent reads is that correction's. `date` and `generatedAt` replace the Saturday's.
 */
export function pipelineSaturdayDraft(o: { date?: string; generatedAt?: string } = {}): Record<string, unknown> {
  const { corrections } = filteredWeekdayDraft({});
  return {
    schema_version: 2, date: o.date ?? PIPELINE_SATURDAY, generated_at: o.generatedAt ?? SATURDAY_GENERATED_AT,
    items: [], new_findings: [], returning: [], rung_changes: [], corrections, report_decisions: [], sources: [],
  };
}

/** Every URL the Saturday's draft cites: what the fake agent reports as fetched. */
export const pipelineSaturdayUrls = (): string[] => citedUrls(pipelineSaturdayDraft());

/**
 * The stored findings that no brief of the 30 days before D carries (their `briefs` are empty in the sample): the sample's context lists them
 * as recent anyway, but the real context lists only the findings a recent brief carries (`recentFindings()`, SPEC §4.15), so the pipeline
 * draft names none of them.
 */
export const UNLISTED_IDS: readonly string[] = ["math-2026-0131", "bio-2026-0143", "soc-2026-0145"];

/**
 * The weekday draft of the sample after the filters of the header, still a `DraftBrief` (the legacy shape the sample builder writes): the
 * report decision and its correction out unless `answerOpenReport`, and the ids the real context cannot list out.
 */
function filteredWeekdayDraft(o: { generatedAt?: string; answerOpenReport?: boolean }): DraftBrief {
  const draft = editionDraft("weekday") as unknown as DraftBrief & Record<string, unknown>;
  draft.generated_at = o.generatedAt ?? PIPELINE_GENERATED_AT;
  if (o.answerOpenReport !== true) {
    // The correction at the decision's index answers the open report (it carries no `report_id` itself); both go. The other correction answers
    // the report JL closed before the run, which is stored, so it stays. With `answerOpenReport` the draft keeps both, for a morning whose
    // intake brings that report in (the sample's own R-0002, on the tilings finding).
    draft.corrections = draft.corrections.filter((_, i) => i !== WEEKDAY_DECISION.correction);
    draft.report_decisions = [];
  }
  draft.returning = draft.returning.filter((r) => !UNLISTED_IDS.includes(r.finding_id));
  draft.items = draft.items.filter((ref) => !UNLISTED_IDS.includes(ref));
  for (const l of draft.lead) l.refs = l.refs.filter((ref) => !UNLISTED_IDS.includes(ref));
  for (const f of draft.new_findings) f.related = f.related.filter((id) => !UNLISTED_IDS.includes(id));
  return draft;
}

/**
 * The sample draft of the weekday, ready for the pipeline, as a day draft (SPEC §4.5 `DraftDay`, the form a filing writes from R3 on): see the
 * header. `generatedAt` replaces the draft's own. A day file has no Lead, story, ideas, deep dive or review, so `dayDraftOf()` takes those out
 * and files the story's finding as an item.
 */
export function pipelineDraft(o: { generatedAt?: string; answerOpenReport?: boolean } = {}): Record<string, unknown> {
  return dayDraftOf(filteredWeekdayDraft(o)) as unknown as Record<string, unknown>;
}

/** Every URL the pipeline draft cites, as the draft writes it: what the fake agent reports as fetched and what the feeds hold a page for. */
export const pipelineUrls = (o: { answerOpenReport?: boolean } = {}): string[] => citedUrls(pipelineDraft(o));

const escapeHtml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A page whose `htmlText()` is the sample text and whose `dc.type` metas are the sample's article types. */
export function pageHtml(text: string, types: readonly string[]): string {
  const lines = text.split("\n").filter((l) => l.trim() !== "");
  return [
    "<!DOCTYPE html>",
    '<html lang="en"><head><meta charset="utf-8">',
    `<title>${escapeHtml(lines[0] ?? "SAMPLE page")}</title>`,
    ...types.map((t) => `<meta name="dc.type" content="${escapeHtml(t)}">`),
    "</head><body>",
    "<nav>SAMPLE site menu</nav>",
    `<article>${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("")}</article>`,
    "<footer>SAMPLE footer</footer>",
    "</body></html>",
    "",
  ].join("\n");
}

/** The feeds' fixture morning: the window the P2 fixtures were made for. */
export const FEED_FIXTURE_DATE = "2026-10-22";

/** The days between the feeds' fixture morning and `date`: 8 for the pipeline's Wednesday (2026-10-14), 5 for its Saturday. */
export const feedShiftDays = (date: string): number => Math.round((Date.parse(`${FEED_FIXTURE_DATE}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);

/** `url` with every `2026-10-20` or `2026/10/20` date it carries moved back by `days` (arXiv's windows are not shifted: those feeds stay stale). */
function shiftedBack(url: string, days: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return url.replace(/(?<!\d)(\d{4})([-/])(\d{2})\2(\d{2})(?!\d)/g, (_, y: string, sep: string, m: string, d: string) => {
    const t = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d) - days));
    return `${t.getUTCFullYear()}${sep}${pad(t.getUTCMonth() + 1)}${sep}${pad(t.getUTCDate())}`;
  });
}

export interface PipelineFeeds {
  /** What UT_FIXTURE_FEEDS names: a copy of fixtures/feeds plus the draft's pages. */
  dir: string;
  /** The URLs added, as the draft cites them. */
  urls: string[];
  /** The pages added besides those: what the draft that answers the open report cites and the plain draft does not. */
  answerUrls: string[];
  dispose(): void;
}

/**
 * Writes the feeds folder (about 700 KB) under the system temp folder; the caller disposes it. `date` is the morning the feeds are for (the
 * pipeline's Wednesday by default, or `PIPELINE_SATURDAY`): the date-bearing requests of that morning answer with the fixture morning's bodies.
 */
export function buildPipelineFeeds(date: string = PIPELINE_DATE): PipelineFeeds {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ut-pipeline-feeds-")));
  fs.cpSync(path.join(REPO, "fixtures", "feeds"), dir, { recursive: true });
  const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")) as Record<string, { file?: string; content_type?: string; status?: number }>;
  // The date-bearing requests of the morning (bioRxiv, medRxiv, PubMed, Crossref) are answered with the fixture morning's bodies, so that no
  // feed fails: a failed feed makes the edition partial (SPEC §4.5) and tests/daily.test.ts D-PARTIAL reads that case alone.
  const days = feedShiftDays(date);
  for (const [key, entry] of Object.entries(index)) {
    const shifted = shiftedBack(key, days);
    if (shifted !== key && !Object.hasOwn(index, shifted)) index[shifted] = entry;
  }
  if (date !== PIPELINE_DATE) {
    // arXiv reads the announcement of the morning's window in full and fails the feed when it cannot (SPEC §4.13); the fixtures hold the lists of
    // the fixture morning only, so a morning on another date is given an empty list for each arXiv feed's window, which is a valid empty list.
    const feeds = loadConfig(path.join(REPO, CONFIG_DIR)).sources;
    const win = windowAnnouncement(date, feeds.arxiv_skipped);
    if (win !== null) {
      for (const feed of feeds.feeds.filter((f) => f.id.startsWith("arxiv-"))) {
        index[arxivApiUrl(feed.url, feed.id, win)] = { file: "arxiv/empty.xml", content_type: "application/atom+xml; charset=UTF-8" };
      }
    }
  }
  const evidence = editionEvidence("weekday");
  const urls = pipelineUrls();
  const answerUrls = pipelineUrls({ answerOpenReport: true }).filter((u) => !urls.includes(u));
  [...urls, ...answerUrls].forEach((url, i) => {
    const key = normalizeUrl(url);
    const text = evidence.texts[key];
    if (text === undefined) throw new Error(`pipeline-world: the sample evidence holds no text for ${url}`);
    if (Object.hasOwn(index, url)) throw new Error(`pipeline-world: fixtures/feeds already holds ${url}`);
    const file = path.join("pages", `pipeline-${String(i + 1).padStart(2, "0")}.html`);
    fs.writeFileSync(path.join(dir, file), pageHtml(text, evidence.types[key] ?? []));
    index[url] = { file, content_type: "text/html; charset=utf-8" };
  });
  fs.writeFileSync(path.join(dir, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
  return { dir, urls, answerUrls, dispose: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

/**
 * The records stored before D for the harness's `seed` (SPEC §8.2 stage 7's `stored`): `contentBeforeD()`, written under h.root/content (not
 * committed: the harness's one seed commit takes them), and the repo's `seed/ledger/` beside them, which the finish reads to name the seeds a
 * `removed` correction left holding text (SPEC §8.13). The report that the intake of D brings in on the sample's day is not among them.
 */
export function seedBeforeD(h: Harness): void {
  for (const [rel, text] of contentBeforeD()) {
    const file = path.join(h.root, "content", rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  fs.cpSync(path.join(REPO, "seed", "ledger"), path.join(h.root, "seed", "ledger"), { recursive: true });
}

/**
 * A stream-json transcript in the shape scripts/lib/transcript.ts reads (SPEC §8.12), as the fake agent reports one: each `fetches` URL a
 * WebFetch call with a non-error result, each `failed` URL a WebFetch call whose result is an error, and each `searches` entry a WebSearch
 * call whose result lists its URLs. No model field. Cyber's `transcriptJsonl()`, kept as it is.
 */
export function transcriptJsonl(o: {
  fetches?: readonly string[]; failed?: readonly string[]; searches?: readonly { query: string; urls: readonly string[] }[];
}): string {
  const lines: unknown[] = [{
    type: "system", subtype: "init", session_id: "ut-test-session", tools: ["Read", "Write", "Edit", "Glob", "Grep", "WebFetch", "WebSearch"], mcp_servers: [],
  }];
  let n = 0;
  const call = (name: string, input: Record<string, unknown>, result: string, isError: boolean) => {
    const id = `toolu_ut_${++n}`;
    lines.push({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
    lines.push({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: result, is_error: isError }] } });
  };
  for (const url of o.fetches ?? []) call("WebFetch", { url, prompt: "Summarise the page." }, "SAMPLE page summary.", false);
  for (const url of o.failed ?? []) call("WebFetch", { url, prompt: "Summarise the page." }, "Request failed with status code 403", true);
  for (const s of o.searches ?? []) call("WebSearch", { query: s.query }, s.urls.map((u, k) => `${k + 1}. SAMPLE result ${u}`).join("\n"), false);
  lines.push({ type: "result", subtype: "success", is_error: false, num_turns: n + 1, result: "Draft written." });
  return `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`;
}

/**
 * A draft the validator turns down with exactly one error, HYPE_WORDS in the `found` part of the second new finding, for a repair round (the
 * first is the sample's Landmark, which HYPE_WORDS lets carry the one word, SPEC §4.12).
 */
export function pipelineInvalidDraft(o: { generatedAt?: string } = {}): Record<string, unknown> {
  const draft = pipelineDraft(o) as unknown as DraftDay & Record<string, unknown>;
  const first = draft.new_findings[1]!;
  const found = first.explainer.found;
  first.explainer.found = `A breakthrough ${found.charAt(0).toLowerCase()}${found.slice(1)}`;
  return draft;
}

export interface PipelineWorld {
  root: string;
  date: string;
  /** at(D, "03:20"): when collect ran. */
  start: number;
  paths: RunPaths;
  config: LoadedConfig;
  feeds: PipelineFeeds;
  pack: Pack;
  /** packs/D.candidates.json: what collect merged, kept and cut. */
  candidates: CandidateLogFile;
  metrics: MetricsFile;
  /** What the morning's draft stage builds: `readContextInput()` then `buildContext()` with a deadline 29 minutes after the start, less the 5 minute reserve. */
  context: AgentContext;
  /** Restores the environment and removes the root and the feeds folder. */
  dispose(): void;
}

/**
 * The fixture morning as the pipeline sees it before the agent runs (SPEC §8.2 stages 2, 3 and 6's context): a temporary root holding config/,
 * routine/ and the records stored before D, a git repository for the metrics' code_commit, then `collect()` over the pipeline feeds at 03:20
 * Taipei, `runMetrics()` staging into cache/staged/D/ four minutes later, and the context. Offline: the feeds come from UT_FIXTURE_FEEDS, and
 * OpenAlex is not in them, so the Pace is stale. The re-check is not run: its log is absent, so the context carries the stored reports.
 */
export async function buildPipelineWorld(): Promise<PipelineWorld> {
  const date = PIPELINE_DATE;
  const start = at(date, "03:20");
  const keys = ["UT_FIXTURE_FEEDS", "UT_CONTENT_DIR", "NODE_ENV"] as const;
  const saved = new Map(keys.map((k) => [k, process.env[k]] as const));
  const env = process.env as Record<string, string | undefined>;
  const restore = () => {
    for (const [k, v] of saved) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
  };
  const feeds = buildPipelineFeeds();
  env.UT_FIXTURE_FEEDS = feeds.dir;
  env.NODE_ENV = "test";
  delete env.UT_CONTENT_DIR;
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ut-pipeline-world-")));
  const cleanUp = () => {
    restore();
    fs.rmSync(root, { recursive: true, force: true });
    feeds.dispose();
  };
  try {
    fs.cpSync(path.join(REPO, "config"), path.join(root, "config"), { recursive: true });
    fs.cpSync(path.join(REPO, "routine"), path.join(root, "routine"), { recursive: true });
    fs.cpSync(path.join(REPO, "fixtures", "state"), path.join(root, "content", "state"), { recursive: true });
    for (const [rel, text] of contentBeforeD()) {
      const file = path.join(root, "content", rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
    fs.writeFileSync(path.join(root, ".gitignore"), "/cache/\n/packs/\n/logs/\n/drafts/\n");
    const sh = (...args: string[]) => execFileSync("git", [
      "-c", `user.name=${TEST_IDENTITY.name}`, "-c", `user.email=${TEST_IDENTITY.email}`, "-c", "commit.gpgsign=false", ...args,
    ], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    sh("init", "-q", "-b", "main");
    sh("add", "-A");
    sh("commit", "-q", "-m", "fixture state", "--date", "2026-10-13T12:00:00Z");

    let clock = start;
    await collect({ date, deadline: start + 300_000, root, deps: { now: () => clock } });
    clock += 4 * 60_000;
    const r = await runMetrics({ date, root, now: new Date(clock) });
    if (r.code !== 0) throw new Error(`buildPipelineWorld: runMetrics exited ${r.code}: ${r.lines.join(" | ")}`);

    const paths = runPaths(root, date);
    const config = loadConfig(path.join(root, CONFIG_DIR));
    const pack = Pack.parse(JSON.parse(fs.readFileSync(paths.pack, "utf8")));
    const candidates = CandidateLogFile.parse(JSON.parse(fs.readFileSync(paths.candidatesLog, "utf8")));
    const m = metricsFor(root, paths.content, date);
    if (!m) throw new Error("buildPipelineWorld: no staged metrics");
    const context = buildContext(readContextInput({ root, date, deadline: start + 24 * 60_000 })).context;
    return { root, date, start, paths, config, feeds, pack, candidates, metrics: m.metrics, context, dispose: cleanUp };
  } catch (e) {
    cleanUp();
    throw e;
  }
}
