// A whole Saturday morning of the weekly pipeline, end to end (SPEC §8.2 "A Saturday morning", stage 9a; §8.7 `publishIssue()`; §8.8 the issue as the chat edition).
// tests/daily.test.ts D99 to D123 run the same morning harness for a Saturday but stand in for the issue's seams: `runIssueStage()` (scripts/lib/issue-loop.ts) and
// `publishIssue()` (scripts/publish.ts) are replaced there, `buildIssueContext()` (lib/context.ts) and `readIssue()` (lib/stored-records.ts) are spies that a case can replace, and the stand-in `publishIssue()` makes an empty `issue: D` commit. Nothing in this
// file is mocked: the fake agent CLI writes a valid day draft in stage 6 and an issue draft in stage 9a, the real issue loop snapshots, validates (the REAL
// `validateIssueDraft()` against the REAL issue context the run builds from its own tree), repairs and hands the draft to the REAL `publishIssue()`, which writes
// `issues/D.json`, the new Learn piece and the archive index into a commit the harness's remote takes; the status commit after it then judges the whole tree again.
// The only `vi.mock` is a pass-through spy on `runAgent()` so that a hung call can be cut to a second of real time and the run's clock moved by the whole budget it
// was given (as tests/daily.test.ts S1-01 does); no case stands in for a seam.
//
// Every case reads the same things back: the commits in order and their files, the run record's `issue`, the status file, the summary and the reply, the issue as the
// chat edition, `validateAll()` of the resulting tree (0 errors), and the site's `ut-issue` meta as the deploy check saw it.
// New for this project; Cyber has no issue.

import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadContent } from "@/lib/content";
import { at, taipeiTimestamp } from "@/lib/dates";
import { Issue } from "@/lib/schema/issue";
import type { IssueContext } from "@/lib/schema/context";
import { StatusFile, type RunRecord } from "@/lib/schema/status";
import { validateAll } from "@/lib/validate-stored";
import { runAgent } from "@/scripts/lib/agent";
import { main as publishMain } from "@/scripts/publish";
import { MIN, P3_LIMITS } from "@/scripts/lib/clock";
import { NOTES } from "@/scripts/lib/status";
import { issueChatFromContent, replyFromContent } from "@/scripts/chat";
import { inRoot, makeHarness, PIPELINE_DATE, type Harness } from "./helpers/harness";
import { buildPipelineFeeds, pipelineDraft, pipelineUrls, seedBeforeD, type PipelineFeeds } from "./helpers/pipeline-world";
import { pipelineSaturdayDraft, pipelineSaturdayUrls } from "./helpers/pipeline-world";
import { busyFiling, busyUrls, conceptText, developmentsOf, fakeMorning, generatedAfter, issueDraftOf, issuePass, LEARN_URL, morning, newCard, FALL_ID, probeIssueContext, rankedFindings, S, saturdayFeeds, saturdayHarness, seedWithFall } from "./helpers/saturday-world";

vi.mock("@/scripts/lib/agent", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/scripts/lib/agent")>();
  return { ...actual, runAgent: vi.fn(actual.runAgent) };
});

const TIMEOUT = 240_000;

let feeds: PipelineFeeds;
let ctx: IssueContext;
beforeAll(async () => {
  feeds = saturdayFeeds();
  const quiet = [vi.spyOn(console, "log").mockImplementation(() => {}), vi.spyOn(console, "error").mockImplementation(() => {})];
  try {
    ctx = await probeIssueContext(feeds);
  } finally {
    for (const spy of quiet) spy.mockRestore();
  }
}, TIMEOUT);
afterAll(() => feeds?.dispose());

const harnesses: Harness[] = [];
let logSpy: ReturnType<typeof vi.spyOn> | null = null;
let errSpy: ReturnType<typeof vi.spyOn> | null = null;
beforeEach(() => {
  logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(runAgent).mockClear();
});
afterEach(() => {
  logSpy?.mockRestore();
  errSpy?.mockRestore();
  while (harnesses.length) harnesses.pop()!.dispose();
});
function sat(o: Parameters<typeof saturdayHarness>[1] = {}): Harness {
  const h = saturdayHarness(feeds, o);
  harnesses.push(h);
  return h;
}

const subjects = (h: Harness) => h.remoteLog().map((c) => c.subject);
const statusOf = (h: Harness): StatusFile => StatusFile.parse(JSON.parse(h.remoteFile(`content/status/${S}.json`)!));
const lastRun = (h: Harness): RunRecord => statusOf(h).runs.at(-1)!;
/** The run's daily log and the issue stage's last validation, for the message of an assertion that fails. */
const logOf = (h: Harness) => {
  const validation = path.join(h.root, "logs", `${S}.issue-validation.json`);
  return `${fs.readFileSync(path.join(h.root, "logs", `${S}.daily.log`), "utf8")}${fs.existsSync(validation) ? `\n${fs.readFileSync(validation, "utf8")}` : ""}`;
};
const summaryOf = (h: Harness) => fs.readFileSync(path.join(h.root, "logs", `${S}.summary.md`), "utf8");
const replyOf = (h: Harness) => fs.readFileSync(path.join(h.root, "logs", `${S}.reply.md`), "utf8");
const agentRuns = (h: Harness) => h.agentCalls().filter((c) => c.argv[0] === "-p");
const issueCalls = (h: Harness) => agentRuns(h).filter((c) => /drafts\/[^\s`'"()<>]*\.issue\.json/.test(c.argv[c.argv.indexOf("-p") + 1] ?? ""));
const contentOf = (h: Harness) => loadContent(path.join(h.root, "content"), { fresh: true, log: () => {} });
const issueFile = (h: Harness): unknown => {
  const t = h.remoteFile(`content/issues/${S}.json`);
  return t === null ? null : JSON.parse(t);
};

/** Every commit the run pushed touches only content/. */
function expectContentOnly(h: Harness): void {
  for (const c of h.remoteLog()) for (const f of c.files) expect(f.startsWith("content/"), `${c.subject}: ${f}`).toBe(true);
}

/** The tree the run left is whole: the clone is clean, and `validateAll()` of its content gives no error. */
function expectWholeTree(h: Harness): void {
  expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
  const r = validateAll(path.join(h.root, "content"));
  expect(r.errors.map((e) => `${e.code} ${e.path}: ${e.message}`)).toEqual([]);
}

/** The deploy check's view: the site answered with the `ut-issue` meta of D (the harness serves the newest issue of its remote's main). */
function expectDeployShowsIssue(h: Harness): void {
  expect(lastRun(h).deploy).toMatchObject({ triggered: true, shows_date: S, shows_issue: S });
  expect(h.requests().some((r) => r.method === "GET" && r.url.endsWith("/"))).toBe(true);
}

describe("a clean Saturday, the real stage 9a end to end", () => {
  it("E1 files the day file, then the issue with its new Learn piece: five commits in order, the issue's files, the record, the reply, the chat edition and a whole tree", async () => {
    const h = sat();
    fakeMorning(h, issuePass(issueDraftOf(ctx)));
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);

    const log = h.remoteLog();
    expect(log.map((c) => c.subject.replace(/ run \d{8}-\d{6}/, "")), logOf(h)).toEqual([
      `status: ${S} · started`, `data-only: ${S}`, `edition: ${S} (full, English-only)`, `issue: ${S}`, `status: ${S} · finished (published_full)`,
    ]);
    const issueCommit = log[3]!;
    const stored = issueFile(h) as { id: string; learn: string; developments: unknown[] };
    expect(issueCommit.files.sort()).toEqual([
      "content/archive-index.json", `content/issues/${S}.json`, `content/learn/${stored.learn}.json`,
    ]);
    expectContentOnly(h);

    // The issue loads, parses as an Issue, covers the week's findings and names the new card.
    const issue = Issue.parse(stored);
    expect(issue).toMatchObject({ id: S, format: "weekly", date: S });
    expect(issue.developments.map((d) => d.finding_id)).toEqual(rankedFindings(ctx).map((f) => f.id));
    expect(issue.learn).toBe("what-a-lab-notebook-is");
    const content = contentOf(h);
    expect(content.issues.map((i) => i.id)).toContain(S);
    expect(content.learn.map((l) => l.id)).toContain("what-a-lab-notebook-is");
    expect(content.learn.find((l) => l.id === "what-a-lab-notebook-is")).toMatchObject({ first_used: S, published: S });

    // The run record: the issue ok, one call, no repair, nothing but the issue's own budgets added; the status file is the same record.
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", edition: "full", error_code: null });
    expect(r.issue).toMatchObject({ attempted: true, repair_rounds: 0, outcome: "ok", development_count: ctx.findings.length, learn: "new", note: null });
    expect(r.issue!.started_at).not.toBeNull();
    expect(r.issue!.ended_at).not.toBeNull();
    expect(r.budgets.issue_agent_seconds).toBeGreaterThanOrEqual(0);
    expect(issueCalls(h)).toHaveLength(1);
    expect(agentRuns(h)).toHaveLength(2);
    expectDeployShowsIssue(h);
    expect(logOf(h)).toMatch(new RegExp(`Issue published at \\d\\d:\\d\\d \\([0-9a-f]{7}\\): ${ctx.findings.length} developments, Learn piece new\\.`));

    // The reply: the issue as the chat edition, equal to the summary, and the same text a later `npm run chat` prints from the content alone.
    const summary = summaryOf(h);
    expect(summary).toContain("Unveiling Tracker");
    expect(summary).toContain(issue.week.en);
    expect(summary.split("\n").length).toBeLessThanOrEqual(40);
    expect(replyOf(h)).toContain(issue.week.en);
    const chat = issueChatFromContent(content, S);
    expect(chat).not.toBeNull();
    expect(chat).toContain(issue.week.en);
    expectWholeTree(h);
  }, TIMEOUT);
});

// ── Helpers of the failure cases ─────────────────────────────────────────────────────────────────

/** The `.issue.json` an agent call's prompt names is the issue pass's: its first call, or its repair. */
const isIssueCall = (prompt: string): boolean => /drafts\/[^\s`'"()<>]*\.issue\.json/.test(prompt);

/**
 * Makes each issue-pass call use its whole budget on the run's clock: the real call is cut to `realMs` (a hung fake is killed by that timeout), and the clock then
 * moves to the call's start plus the budget it was given (or to `to`, when the case wants the clock to stand somewhere else after the first call). The filing pass's
 * call is left as it is. `seen` records each call's kind, start and budget on the run's clock.
 */
function burnIssueTime(h: Harness, o: { realMs?: number; afterFirst?: number } = {}) {
  const call = vi.mocked(runAgent).getMockImplementation()!;
  const seen: { kind: "first" | "repair"; at: number; budget: number }[] = [];
  vi.mocked(runAgent).mockImplementation(async (prompt, cfg, opts) => {
    if (!isIssueCall(prompt)) return call(prompt, cfg, opts);
    const at0 = h.clock();
    seen.push({ kind: opts.resume ? "repair" : "first", at: at0, budget: opts.timeoutMs! });
    const r = await call(prompt, cfg, { ...opts, timeoutMs: Math.min(opts.timeoutMs!, o.realMs ?? 1_500) });
    h.clock.set(seen.length === 1 && o.afterFirst !== undefined ? at0 + o.afterFirst : at0 + opts.timeoutMs!);
    return r;
  });
  return { seen, restore: () => vi.mocked(runAgent).mockImplementation(call) };
}

/** An issue draft the real validator turns down with ISSUE_ORDER alone: the right developments, in the context's order, not ranked. */
const unrankedDraft = (): unknown => issueDraftOf(ctx, { developments: developmentsOf(ctx.findings) });

/** The repo's tree holds no file of the issue or a Learn piece, and the clone is the remote's main. */
function expectNoIssueFiles(h: Harness): void {
  expect(h.git("ls-files", "content/issues", "content/learn")).toBe("");
  expect(issueFile(h)).toBeNull();
  expect(h.git("rev-parse", "HEAD")).toBe(h.git("rev-parse", "origin/main"));
}

// ── The first draft is invalid ───────────────────────────────────────────────────────────────────

describe("an invalid issue draft and its repairs", () => {
  it("E2 the first draft fails ISSUE_ORDER, the one repair (the same session, resumed) fixes it, and the repaired draft is the one published: repair_rounds 1", async () => {
    const h = sat();
    fakeMorning(h, { mode: "repair", invalidDraft: unrankedDraft(), repair: issueDraftOf(ctx), fetches: issuePass(null).fetches });
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);

    const calls = issueCalls(h);
    expect(calls).toHaveLength(2);
    const first = calls[0]!.argv;
    const second = calls[1]!.argv;
    expect(first).toContain("--session-id");
    expect(second).toContain("--resume");
    expect(second[second.indexOf("--resume") + 1]).toBe(first[first.indexOf("--session-id") + 1]);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "edition", "issue", "status"]);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", error_code: null });
    expect(r.issue).toMatchObject({ attempted: true, repair_rounds: 1, outcome: "ok", note: null });
    const issue = Issue.parse(issueFile(h));
    expect(issue.developments.map((d) => d.finding_id)).toEqual(rankedFindings(ctx).map((f) => f.id));
    expect(logOf(h)).toMatch(/Issue: repair 1 for \d+ errors? and 0 soft-gate warnings \(ISSUE_ORDER\)\./);
    for (const f of [`${S}.issue-1.jsonl`, `${S}.issue-1-repair-1.jsonl`, `${S}.issue-evidence.json`, `${S}.issue-validation.json`]) {
      expect(fs.existsSync(path.join(h.root, "logs", f)), f).toBe(true);
    }
    expect(JSON.parse(fs.readFileSync(path.join(h.root, "logs", `${S}.issue-validation.json`), "utf8"))).toMatchObject({ ok: true, errors: [] });
    expect(r.budgets.issue_agent_seconds).toBeGreaterThanOrEqual(0);
    expect(fs.existsSync(path.join(h.root, "needs-review", S))).toBe(false);
    expectDeployShowsIssue(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E3 a draft the repairs cannot fix (two rounds, issue_repair_rounds 2) is E_ISSUE: the day file stands, exit 0, the reply names E_ISSUE and the next step, the bundle holds the issue's files, and no file of the issue is in content/", async () => {
    const h = sat();
    fakeMorning(h, { mode: "repair", invalidDraft: unrankedDraft(), repair: unrankedDraft(), fetches: issuePass(null).fetches });
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);

    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "edition", "status"]);
    expect(issueCalls(h)).toHaveLength(3);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", edition: "full", error_code: "E_ISSUE" });
    expect(r.issue).toMatchObject({ attempted: true, repair_rounds: 2, outcome: "failed", development_count: null, learn: null, note: NOTES.issueFailed("E_VALIDATION") });
    expect(r.deploy.shows_issue).toBeNull();
    expect(logOf(h)).toContain("Issue: failed (E_VALIDATION).");
    const summary = summaryOf(h);
    expect(summary).toContain("Weekly issue not published (E_ISSUE)");
    expect(summary).toContain("daily.sh --no-deadline");
    expect(replyOf(h)).toContain(S);
    expectNoIssueFiles(h);
    // The failure bundle: the draft that failed, both copies of the context, the last validation, the three transcripts.
    const bundle = fs.readdirSync(path.join(h.root, "needs-review", S));
    for (const f of [`${S}.issue.json`, "issue-context.json", `${S}.issue-context.json`, `${S}.issue-validation.json`, `${S}.issue-1.jsonl`, `${S}.issue-1-repair-1.jsonl`, `${S}.issue-1-repair-2.jsonl`, `${S}.daily.log`]) expect(bundle, f).toContain(f);
    expect(JSON.parse(fs.readFileSync(path.join(h.root, "needs-review", S, `${S}.issue-validation.json`), "utf8")).errors.map((e: { code: string }) => e.code)).toEqual(["ISSUE_ORDER", "ISSUE_ORDER"]);
    expectContentOnly(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E3b a first repair that leaves the draft broken is followed by a second, which fixes it: the issue is published, repair_rounds 2, and no error code (the second-round mechanism; the sentence-count trade is pinned in the validator and prompt tests)", async () => {
    const h = sat();
    fakeMorning(h, { mode: "repair", invalidDraft: unrankedDraft(), repairs: [unrankedDraft(), issueDraftOf(ctx)], fetches: issuePass(null).fetches });
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);

    expect(issueCalls(h)).toHaveLength(3);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "edition", "issue", "status"]);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", error_code: null });
    expect(r.issue).toMatchObject({ attempted: true, repair_rounds: 2, outcome: "ok", note: null });
    expect(logOf(h)).toMatch(/Issue: repair 2 for \d+ errors? and 0 soft-gate warnings \(ISSUE_ORDER\)\./);
    expect(fs.existsSync(path.join(h.root, "logs", `${S}.issue-1-repair-2.jsonl`))).toBe(true);
    expect(fs.existsSync(path.join(h.root, "needs-review", S))).toBe(false);
    expectDeployShowsIssue(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E4 a push the remote refuses after the issue validated is E_PUBLISH: the local commit is taken back, nothing of the issue is left in content/, the draft is kept for the hand publish", async () => {
    const h = sat();
    fakeMorning(h, issuePass(issueDraftOf(ctx)));
    h.pushes("reject-issues");
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "edition", "status"]);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", error_code: "E_ISSUE" });
    expect(r.issue).toMatchObject({ attempted: true, outcome: "failed", note: NOTES.issueFailed("E_PUBLISH") });
    expect(r.deploy.shows_issue).toBeNull();
    expect(logOf(h)).toContain("Issue: failed (E_PUBLISH).");
    expectNoIssueFiles(h);
    expect(fs.existsSync(path.join(h.root, "drafts", `${S}.issue.json`))).toBe(true);
    expect(fs.readdirSync(path.join(h.root, "needs-review", S))).toContain(`${S}.issue.json`);
    expect(summaryOf(h)).toContain("npm run publish -- --date 2026-10-17 --issue");
    expectWholeTree(h);
  }, TIMEOUT);
});

// ── The agent hangs ──────────────────────────────────────────────────────────────────────────────

describe("an issue pass that uses all its time", () => {
  it("E5 a first call that hangs is killed at its timeout (E_TIMEOUT), the stage makes no snapshot round and no repair, and the morning ends before 04:25 with the day file intact", async () => {
    const h = sat();
    fakeMorning(h, { mode: "hang", draft: issueDraftOf(ctx) });
    const b = burnIssueTime(h);
    try {
      expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
    } finally {
      b.restore();
    }
    expect(b.seen).toHaveLength(1);
    const first = b.seen[0]!;
    // 25 minutes of pass from a 03:20 start, the first call 16 of them.
    expect(first.budget).toBeGreaterThan(15.5 * MIN);
    expect(first.budget).toBeLessThanOrEqual(16 * MIN);
    expect(h.clock()).toBeLessThan(at(S, "04:25"));
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", error_code: "E_ISSUE" });
    expect(r.issue).toMatchObject({ attempted: true, repair_rounds: 0, outcome: "failed", note: NOTES.issueFailed("E_TIMEOUT") });
    expect(r.budgets.issue_agent_seconds).toBeGreaterThanOrEqual(0);
    expect(logOf(h)).toContain("Issue: failed (E_TIMEOUT).");
    expect(issueCalls(h)).toHaveLength(1);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "edition", "status"]);
    expect(Date.parse(r.finished_at!)).toBeLessThan(at(S, "04:25"));
    expectNoIssueFiles(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E6 a repair that starts with 3 minutes left of the pass is offered those 3 minutes, is killed when they are spent, and the stage returns by the end of the pass, plus one kill grace", async () => {
    const h = sat();
    fakeMorning(h, { mode: "repair", resumeMode: "hang", invalidDraft: unrankedDraft(), repair: issueDraftOf(ctx), fetches: issuePass(null).fetches });
    // The first call returns with the clock 22 minutes into the 25 minute pass.
    const b = burnIssueTime(h, { afterFirst: 22 * MIN });
    let start = 0;
    try {
      start = h.clock();
      expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
    } finally {
      b.restore();
    }
    expect(b.seen.map((x) => x.kind)).toEqual(["first", "repair"]);
    const repair = b.seen[1]!;
    // The pass began at about 03:20 and ends at 03:45: 22 minutes in, 3 are left.
    expect(repair.budget).toBeGreaterThan(2.5 * MIN);
    expect(repair.budget).toBeLessThanOrEqual(3 * MIN + 5_000);
    const issueEnd = at(S, "03:45");
    expect(repair.at + repair.budget).toBeLessThanOrEqual(issueEnd + 30_000);
    expect(h.clock()).toBeLessThanOrEqual(issueEnd + P3_LIMITS.killGraceMs + 60_000);
    expect(h.clock()).toBeGreaterThan(start);
    const r = lastRun(h);
    expect(r.issue).toMatchObject({ attempted: true, repair_rounds: 1, outcome: "failed", note: NOTES.issueFailed("E_VALIDATION") });
    expect(r).toMatchObject({ outcome: "published_full", error_code: "E_ISSUE" });
    expectNoIssueFiles(h);
    expectWholeTree(h);
  }, TIMEOUT);
});

// ── The start check and the flags ────────────────────────────────────────────────────────────────

describe("the start check of stage 9a and --no-issue", () => {
  it("E7 a run that reaches stage 9a after 04:00 makes no agent call at all: no filing (the budget is 0 after 03:34) and no issue (skipped_late), three commits, exit 3", async () => {
    const h = sat({ start: "04:01" });
    fakeMorning(h, issuePass(issueDraftOf(ctx, { generated_at: generatedAfter("04:01") })));
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(3);
    expect(agentRuns(h)).toEqual([]);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "status"]);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_TIMEOUT" });
    expect(r.issue).toEqual({ attempted: false, repair_rounds: 0, outcome: "skipped_late", started_at: null, ended_at: null, development_count: null, learn: null, note: NOTES.issueTooLate });
    expect(r.deploy.shows_issue).toBeNull();
    expect(logOf(h)).toContain("Issue: skipped (past 04:00).");
    expect(summaryOf(h)).toContain("Weekly issue not written");
    expectNoIssueFiles(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E8 a late wake at 03:40 files nothing (E_TIMEOUT, the data-only day file) and the issue is written from that day file at once: four commits, exit 3, the issue's context built from the data-only day", async () => {
    const h = sat({ start: "03:40" });
    fakeMorning(h, issuePass(issueDraftOf(ctx, { generated_at: generatedAfter("03:40") })));
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(3);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "issue", "status"]);
    expect(agentRuns(h)).toHaveLength(1);
    expect(issueCalls(h)).toHaveLength(1);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_data_only", edition: "data_only", error_code: "E_TIMEOUT" });
    expect(r.issue).toMatchObject({ outcome: "ok", attempted: true, learn: "new" });
    expect(JSON.parse(h.remoteFile(`content/briefs/${S}.json`)!)).toMatchObject({ format: "day", edition: "data_only" });
    expect(Issue.parse(issueFile(h))).toMatchObject({ id: S });
    expectDeployShowsIssue(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E9 --no-issue files the day file and writes no issue: skipped_flag, four commits, exit 0, one agent call, and the reply is the day's own one line", async () => {
    const h = sat();
    fakeMorning(h, issuePass(issueDraftOf(ctx)));
    expect(await morning(h, ["--trigger", "schedule", "--no-issue"]), logOf(h)).toBe(0);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "edition", "status"]);
    expect(agentRuns(h)).toHaveLength(1);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", error_code: null });
    expect(r.issue).toEqual({ attempted: false, repair_rounds: 0, outcome: "skipped_flag", started_at: null, ended_at: null, development_count: null, learn: null, note: NOTES.issueFlag });
    expect(logOf(h)).toContain("Issue: skipped (--no-issue or --data-only).");
    expect(summaryOf(h)).not.toContain("**This week**");
    expect(summaryOf(h)).toContain("Weekly issue not written");
    expectNoIssueFiles(h);
    expectWholeTree(h);
  }, TIMEOUT);
});

// ── A Saturday whose day file went out without metrics, and the rerun ───────────────────────────

const GOOD_STATE = fs.readFileSync(path.join(__dirname, "..", "fixtures", "state", "pace-weekly.json"), "utf8");
/** A seed whose Pace state was built with other config versions: the run's metrics stage ends E_METRICS (SPEC §5.4), for real. */
const staleStateSeed = (h: Harness): void => {
  seedBeforeD(h);
  const state = JSON.parse(GOOD_STATE) as { versions: Record<string, number> };
  state.versions.ai_terms = 1;
  fs.writeFileSync(path.join(h.root, "content", "state", "pace-weekly.json"), `${JSON.stringify(state, null, 2)}\n`);
};

describe("a Saturday without metrics, then the rerun", () => {
  it("E10 a Pace state of other config versions is a real E_METRICS: the data-only day file goes out with no metrics, the issue is failed with no call, exit 3", async () => {
    const h = sat({ seed: staleStateSeed });
    fakeMorning(h, issuePass(issueDraftOf(ctx)));
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(3);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "status"]);
    expect(h.remoteFile(`content/metrics/${S}.json`)).toBeNull();
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_METRICS" });
    expect(r.issue).toMatchObject({ attempted: false, outcome: "failed", note: NOTES.issueFailed("E_METRICS") });
    expect(agentRuns(h)).toEqual([]);
    expectNoIssueFiles(h);
  }, TIMEOUT);

  it("E11 the rerun after the state is mended resumes from the data-only day file: metrics staged, the full edition filed with the metrics, then the issue: six commits in order, exit 0", async () => {
    const h = sat({ seed: staleStateSeed });
    fakeMorning(h, issuePass(issueDraftOf(ctx)));
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(3);
    h.commitOnRemote({ "content/state/pace-weekly.json": GOOD_STATE }, "state: mended");
    h.git("pull", "-q", "--ff-only", "origin", "main");
    h.clock.set(h.clock() + 2 * MIN);
    expect(await morning(h, ["--trigger", "manual"]), logOf(h)).toBe(0);
    expect(subjects(h).map((x) => x.replace(/ run \d{8}-\d{6}/, ""))).toEqual([
      `status: ${S} · started`, `data-only: ${S}`, `status: ${S} · finished (published_data_only)`, "state: mended",
      `status: ${S} · started`, `edition: ${S} (full, English-only)`, `issue: ${S}`, `status: ${S} · finished (published_full)`,
    ]);
    const r = lastRun(h);
    expect(r).toMatchObject({ trigger: "manual", outcome: "published_full", edition: "full", error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok", attempted: true });
    const log = h.remoteLog();
    expect(log[5]!.files).toContain(`content/metrics/${S}.json`);
    expect(log[5]!.files).toContain(`content/metrics/inputs/${S}.json`);
    // The test world has no OpenAlex, so the metrics file is stale and stages no state (SPEC §8.4): the mended state stands as the remote has it.
    expect(log[5]!.files).not.toContain("content/state/pace-weekly.json");
    expect(log[6]!.files.sort()).toEqual(["content/archive-index.json", `content/issues/${S}.json`, "content/learn/what-a-lab-notebook-is.json"]);
    expectDeployShowsIssue(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E12 a rerun whose filing fails again keeps the data-only day file, and the issue's commit then carries the staged metrics file and its inputs manifest (never the Pace state)", async () => {
    const h = sat({ seed: staleStateSeed });
    fakeMorning(h, issuePass(issueDraftOf(ctx)));
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(3);
    h.commitOnRemote({ "content/state/pace-weekly.json": GOOD_STATE }, "state: mended");
    h.git("pull", "-q", "--ff-only", "origin", "main");
    h.clock.set(h.clock() + 2 * MIN);
    // The filing pass writes no draft; the issue pass is as before.
    h.fakeAgent({ mode: "nodraft", issue: issuePass(issueDraftOf(ctx, { generated_at: generatedAfter("03:22") })) });
    expect(await morning(h, ["--trigger", "manual"]), logOf(h)).toBe(3);
    expect(subjects(h).map((x) => x.replace(/ run \d{8}-\d{6}/, "")).slice(3)).toEqual([
      "state: mended", `status: ${S} · started`, `issue: ${S}`, `status: ${S} · finished (published_data_only)`,
    ]);
    const log = h.remoteLog();
    expect(log[5]!.files.sort()).toEqual([
      "content/archive-index.json", `content/issues/${S}.json`, "content/learn/what-a-lab-notebook-is.json", `content/metrics/${S}.json`, `content/metrics/inputs/${S}.json`,
    ]);
    const r = lastRun(h);
    expect(r).toMatchObject({ trigger: "manual", outcome: "published_data_only" });
    expect(r.issue).toMatchObject({ outcome: "ok", attempted: true });
    expect(JSON.parse(h.remoteFile(`content/briefs/${S}.json`)!)).toMatchObject({ edition: "data_only" });
    expectWholeTree(h);
  }, TIMEOUT);
});

// ── issue_due: a full day file and no issue ──────────────────────────────────────────────────────

describe("the issue_due rerun", () => {
  it("E13 after --no-issue, a plain rerun finds the full day file and no issue: no collect, no filing, no publish of the day, only the issue (three commits), published_full, the re-check writes no state", async () => {
    const h = sat();
    fakeMorning(h, issuePass(issueDraftOf(ctx)));
    expect(await morning(h, ["--trigger", "schedule", "--no-issue"]), logOf(h)).toBe(0);
    expect(subjects(h)).toHaveLength(4);
    const callsBefore = agentRuns(h).length;
    h.clock.set(h.clock() + 2 * MIN);
    // The issue draft's time stamp must lie inside the window a start at 03:22 leaves.
    h.fakeAgent({ mode: "ok", draft: pipelineSaturdayDraft(), fetches: pipelineSaturdayUrls(), issue: issuePass(issueDraftOf(ctx, { generated_at: generatedAfter("03:22") })) });
    expect(await morning(h, ["--trigger", "manual"]), logOf(h)).toBe(0);
    const s = subjects(h).map((x) => x.replace(/ run \d{8}-\d{6}/, ""));
    expect(s.slice(4)).toEqual([`status: ${S} · started`, `issue: ${S}`, `status: ${S} · finished (published_full)`]);
    expect(agentRuns(h).length - callsBefore).toBe(1);
    expect(issueCalls(h)).toHaveLength(1);
    const r = lastRun(h);
    expect(r).toMatchObject({ trigger: "manual", outcome: "published_full", edition: "full", error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok", attempted: true, learn: "new" });
    const stage = (name: string) => r.stages.find((x) => x.id === name)!;
    for (const n of ["collect", "data_only", "draft", "validate", "publish"]) expect(stage(n).status, n).toBe("skipped");
    expect(stage("preflight").note).toContain(NOTES.issueDue);
    expectDeployShowsIssue(h);
    expect(h.remoteLog()[5]!.files.sort()).toEqual(["content/archive-index.json", `content/issues/${S}.json`, "content/learn/what-a-lab-notebook-is.json"]);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E14 a failed issue (E_ISSUE) is rerun as issue_due once the agent behaves: the second run writes the issue from the stored day file, and the run no longer carries E_ISSUE", async () => {
    const h = sat();
    fakeMorning(h, { mode: "repair", invalidDraft: unrankedDraft(), repair: unrankedDraft(), fetches: issuePass(null).fetches });
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
    expect(lastRun(h).error_code).toBe("E_ISSUE");
    expect(subjects(h)).toHaveLength(4);
    h.clock.set(h.clock() + 2 * MIN);
    h.fakeAgent({ mode: "ok", draft: pipelineSaturdayDraft(), fetches: pipelineSaturdayUrls(), issue: issuePass(issueDraftOf(ctx, { generated_at: generatedAfter("03:22") })) });
    expect(await morning(h, ["--trigger", "manual"]), logOf(h)).toBe(0);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "edition", "status", "status", "issue", "status"]);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok" });
    expect(statusOf(h).runs).toHaveLength(2);
    expect(Issue.parse(issueFile(h))).toMatchObject({ id: S });
    expectDeployShowsIssue(h);
    expectWholeTree(h);
  }, TIMEOUT);
});

// ── A second run on a Saturday that already has its issue ────────────────────────────────────────

/** A clean first Saturday, then `after` minutes on the clock and the fake agent set for a second run. */
async function firstSaturday(h: Harness, after = 2): Promise<void> {
  fakeMorning(h, issuePass(issueDraftOf(ctx)));
  expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
  h.clock.set(h.clock() + after * MIN);
}

describe("a Saturday that already has an issue", () => {
  it("E15 a second run finds the full day file and the issue stored and publishes nothing: one status commit and nothing else, no agent call, the issue file byte for byte as it was", async () => {
    const h = sat();
    await firstSaturday(h);
    const before = { issue: h.remoteFile(`content/issues/${S}.json`), learn: h.remoteFile("content/learn/what-a-lab-notebook-is.json"), head: h.git("rev-parse", "origin/main"), calls: agentRuns(h).length };
    expect(await morning(h, ["--trigger", "manual"]), logOf(h)).toBe(0);
    expect(agentRuns(h).length).toBe(before.calls);
    expect(h.remoteFile(`content/issues/${S}.json`)).toBe(before.issue);
    expect(h.remoteFile("content/learn/what-a-lab-notebook-is.json")).toBe(before.learn);
    expect(h.remoteLog().slice(5).map((c) => c.subject.replace(/ run \d{8}-\d{6}/, ""))).toEqual([`status: ${S} · finished (skipped)`]);
    const r = lastRun(h);
    expect(r).toMatchObject({ trigger: "manual", outcome: "skipped", error_code: null, issue: null });
    expect(statusOf(h).runs).toHaveLength(2);
    expect(replyOf(h)).toContain(S);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E16 --force replaces both records: the edition commit drops the first issue, its Learn piece and the term that piece defined, then the issue is written again and the term is defined again with the new piece as its first_learn", async () => {
    const h = sat();
    const card = newCard({
      text: `A lab notebook is a dated record of what a lab did. ${conceptText(19)}`,
      terms: [{ new: true, term: "Lab notebook", definition: "A dated record of what a lab did and saw." }],
    });
    fakeMorning(h, issuePass(issueDraftOf(ctx, { learn: { id: null, new: card } })));
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
    const first = { issue: h.remoteFile(`content/issues/${S}.json`)!, glossary: JSON.parse(h.remoteFile("content/glossary.json")!) as { terms: { id: string; first_learn?: string | null }[] } };
    expect(first.glossary.terms.find((t) => t.id === "lab-notebook")).toMatchObject({ first_learn: "what-a-lab-notebook-is" });
    h.clock.set(h.clock() + 2 * MIN);
    // The first run stored the correction that answered the reader's report, so the new filing leaves it out (as daily.test.ts D110 does).
    h.fakeAgent({
      mode: "ok", draft: { ...pipelineSaturdayDraft(), corrections: [] }, fetches: pipelineSaturdayUrls(),
      issue: issuePass(issueDraftOf(ctx, { generated_at: generatedAfter("03:22"), learn: { id: null, new: card } })),
    });
    expect(await morning(h, ["--trigger", "manual", "--force"]), logOf(h)).toBe(0);
    expect(subjects(h).map((x) => x.replace(/ run \d{8}-\d{6}/, "")).slice(5)).toEqual([
      `status: ${S} · started`, `edition: ${S} (full, English-only)`, `issue: ${S}`, `status: ${S} · finished (published_full)`,
    ]);
    const log = h.remoteLog();
    const edition = log[6]!;
    expect(edition.files).toEqual(expect.arrayContaining([`content/briefs/${S}.json`, "content/glossary.json", "content/archive-index.json"]));
    expect(edition.files).toEqual(expect.arrayContaining([`content/issues/${S}.json`, "content/learn/what-a-lab-notebook-is.json"]));
    const r = lastRun(h);
    expect(r).toMatchObject({ trigger: "manual", outcome: "published_full", error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok", learn: "new" });
    expect(Issue.parse(issueFile(h))).toMatchObject({ id: S, learn: "what-a-lab-notebook-is" });
    const glossary = JSON.parse(h.remoteFile("content/glossary.json")!) as { terms: { id: string; first_learn?: string | null }[] };
    expect(glossary.terms.filter((t) => t.id === "lab-notebook")).toHaveLength(1);
    expect(glossary.terms.find((t) => t.id === "lab-notebook")).toMatchObject({ first_learn: "what-a-lab-notebook-is" });
    expect(contentOf(h).learn.find((l) => l.id === "what-a-lab-notebook-is")).toMatchObject({ first_used: S });
    expectDeployShowsIssue(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E18 a stored correction of the issue makes --force refuse the replacement: ISSUE_CORRECTED, the issue, the piece and the day file stand as they were, and the run says so", async () => {
    const h = sat();
    await firstSaturday(h);
    const corrections = JSON.parse(h.remoteFile("content/corrections.json")!) as { corrections: Record<string, unknown>[] };
    const stored = Issue.parse(issueFile(h));
    const next = `C-${String(Math.max(...corrections.corrections.map((c) => Number((c.id as string).slice(2)))) + 1).padStart(4, "0")}`;
    corrections.corrections.push({
      id: next, date: S, finding_id: null, edition_date: null, term_id: null, issue_id: S, learn_id: null, type: "correction", path: "developments.0.text",
      before: { en: "An older line.", zh: null }, after: { en: stored.developments[0]!.text.en, zh: null }, reason: { en: "The first text left something out.", zh: null },
      source_url: null, trigger: "editor", report_id: null,
    });
    const archive = JSON.parse(h.remoteFile("content/archive-index.json")!) as { issues: { id: string; corrected: boolean }[] };
    for (const i of archive.issues) if (i.id === S) i.corrected = true;
    h.commitOnRemote({ "content/corrections.json": `${JSON.stringify(corrections, null, 2)}\n`, "content/archive-index.json": `${JSON.stringify(archive, null, 2)}\n` }, "correction of the issue");
    h.git("pull", "-q", "--ff-only", "origin", "main");
    const before = { issue: h.remoteFile(`content/issues/${S}.json`), brief: h.remoteFile(`content/briefs/${S}.json`) };
    h.fakeAgent({ mode: "ok", draft: { ...pipelineSaturdayDraft(), corrections: [] }, fetches: pipelineSaturdayUrls(), issue: issuePass(issueDraftOf(ctx, { generated_at: generatedAfter("03:22") })) });
    expect(await morning(h, ["--trigger", "manual", "--force"]), logOf(h)).toBe(1);
    // The refusal is publish's compose step: nothing was written, so the issue, its piece and the day file are as the first run left them.
    expect(subjects(h).map((x) => x.replace(/ run \d{8}-\d{6}/, "")).slice(5)).toEqual([
      "correction of the issue", `status: ${S} · started`, `status: ${S} · finished (failed)`,
    ]);
    expect(h.remoteFile(`content/issues/${S}.json`)).toBe(before.issue);
    expect(h.remoteFile(`content/briefs/${S}.json`)).toBe(before.brief);
    expect(h.remoteFile("content/learn/what-a-lab-notebook-is.json")).not.toBeNull();
    const r = lastRun(h);
    expect(r).toMatchObject({ trigger: "manual", outcome: "failed", error_code: "E_PUBLISH", issue: null });
    expect(logOf(h)).toContain("ISSUE_CORRECTED");
    expect(logOf(h)).toContain("Issue: skipped (an issue is already stored).");
    expect(summaryOf(h)).toContain("E_PUBLISH");
    expectContentOnly(h);
    expectWholeTree(h);
  }, TIMEOUT);

  /** The card of E16: a concept card that defines one term, so a rollback of its issue would take the card, the term and the issue's file out. */
  const cardWithTerm = () => newCard({
    text: `A lab notebook is a dated record of what a lab did. ${conceptText(19)}`,
    terms: [{ new: true, term: "Lab notebook", definition: "A dated record of what a lab did and saw." }],
  });

  /** A Saturday whose filing failed (no draft) but whose issue was written from the data-only day file: four commits, exit 3, the clock two minutes on. */
  async function filingFailedIssuePublished(h: Harness): Promise<{ issue: string; learn: string; glossary: string }> {
    h.fakeAgent({ mode: "nodraft", issue: issuePass(issueDraftOf(ctx, { learn: { id: null, new: cardWithTerm() } })) });
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(3);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "issue", "status"]);
    expect(JSON.parse(h.remoteFile(`content/briefs/${S}.json`)!)).toMatchObject({ format: "day", edition: "data_only" });
    expect(lastRun(h).issue).toMatchObject({ outcome: "ok", learn: "new" });
    h.clock.set(h.clock() + 2 * MIN);
    return { issue: h.remoteFile(`content/issues/${S}.json`)!, learn: h.remoteFile("content/learn/what-a-lab-notebook-is.json")!, glossary: h.remoteFile("content/glossary.json")! };
  }

  it("E40 a plain rerun of a Saturday whose filing failed but whose issue published keeps the issue: the filing's edition commit deletes nothing of the issue, its Learn piece or its term, and stage 9a logs that the issue is stored", async () => {
    const h = sat();
    const first = await filingFailedIssuePublished(h);
    // The rerun's filing succeeds. Its day file replaces the data-only one; the issue was built from that day file and names none of the rerun's findings, so it stands.
    fakeMorning(h, issuePass(issueDraftOf(ctx, { generated_at: generatedAfter("03:22") })));
    const callsBefore = issueCalls(h).length;
    expect(await morning(h, ["--trigger", "manual"]), logOf(h)).toBe(0);
    expect(subjects(h).map((x) => x.replace(/ run \d{8}-\d{6}/, "")).slice(4)).toEqual([
      `status: ${S} · started`, `edition: ${S} (full, English-only)`, `status: ${S} · finished (published_full)`,
    ]);
    const log = h.remoteLog();
    expect(log[5]!.files).toContain(`content/briefs/${S}.json`);
    expect(log[5]!.files).not.toContain(`content/issues/${S}.json`);
    expect(log[5]!.files).not.toContain("content/learn/what-a-lab-notebook-is.json");
    expect(log[5]!.files).not.toContain("content/glossary.json");
    expect(h.remoteFile(`content/issues/${S}.json`)).toBe(first.issue);
    expect(h.remoteFile("content/learn/what-a-lab-notebook-is.json")).toBe(first.learn);
    expect(h.remoteFile("content/glossary.json")).toBe(first.glossary);
    expect(JSON.parse(h.remoteFile(`content/briefs/${S}.json`)!)).toMatchObject({ format: "day", edition: "full" });
    // Stage 9a finds the issue stored: no second issue pass, and the record of the earlier run stays the newest with an issue.
    expect(issueCalls(h)).toHaveLength(callsBefore);
    expect(logOf(h)).toContain("Issue: skipped (an issue is already stored).");
    const r = lastRun(h);
    expect(r).toMatchObject({ trigger: "manual", outcome: "published_full", error_code: null, issue: null });
    expect(statusOf(h).runs.find((x) => x.issue !== null)?.issue).toMatchObject({ outcome: "ok" });
    expect(Issue.parse(issueFile(h))).toMatchObject({ id: S, learn: "what-a-lab-notebook-is" });
    expect(contentOf(h).learn.find((l) => l.id === "what-a-lab-notebook-is")).toMatchObject({ first_used: S });
    // The run pushed the day file and no issue, so the deploy check waits for the edition alone (`shows_issue` is set only when an issue was waited for).
    expect(r.deploy).toMatchObject({ triggered: true, shows_date: S, shows_issue: null });
    expectContentOnly(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E41 the same rerun with --force replaces both records: the edition commit takes the issue, its Learn piece and its term out, and stage 9a writes the new issue and defines the term again", async () => {
    const h = sat();
    await filingFailedIssuePublished(h);
    const callsBefore = issueCalls(h).length;
    fakeMorning(h, issuePass(issueDraftOf(ctx, { generated_at: generatedAfter("03:22"), learn: { id: null, new: cardWithTerm() } })));
    expect(await morning(h, ["--trigger", "manual", "--force"]), logOf(h)).toBe(0);
    expect(subjects(h).map((x) => x.replace(/ run \d{8}-\d{6}/, "")).slice(4)).toEqual([
      `status: ${S} · started`, `edition: ${S} (full, English-only)`, `issue: ${S}`, `status: ${S} · finished (published_full)`,
    ]);
    const log = h.remoteLog();
    expect(log[5]!.files).toEqual(expect.arrayContaining([`content/briefs/${S}.json`, `content/issues/${S}.json`, "content/learn/what-a-lab-notebook-is.json", "content/glossary.json"]));
    expect(issueCalls(h)).toHaveLength(callsBefore + 1);
    expect(logOf(h)).not.toContain("Issue: skipped (an issue is already stored).");
    const r = lastRun(h);
    expect(r).toMatchObject({ trigger: "manual", outcome: "published_full", error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok", learn: "new" });
    expect(Issue.parse(issueFile(h))).toMatchObject({ id: S, learn: "what-a-lab-notebook-is" });
    const glossary = JSON.parse(h.remoteFile("content/glossary.json")!) as { terms: { id: string; first_learn?: string | null }[] };
    expect(glossary.terms.filter((t) => t.id === "lab-notebook")).toHaveLength(1);
    expect(glossary.terms.find((t) => t.id === "lab-notebook")).toMatchObject({ first_learn: "what-a-lab-notebook-is" });
    expect(contentOf(h).learn.find((l) => l.id === "what-a-lab-notebook-is")).toMatchObject({ first_used: S });
    expectDeployShowsIssue(h);
    expectContentOnly(h);
    expectWholeTree(h);
  }, TIMEOUT);
});

// ── Weekdays, and the week around the Saturday ───────────────────────────────────────────────────

const weekFeeds = new Map<string, PipelineFeeds>();
/** The feeds of the morning of `date`, built once and disposed with the file. */
function feedsOf(date: string): PipelineFeeds {
  let f = weekFeeds.get(date);
  if (f === undefined) {
    f = date === S ? feeds : buildPipelineFeeds(date);
    weekFeeds.set(date, f);
  }
  return f;
}
afterAll(() => {
  for (const [date, f] of weekFeeds) if (date !== S) f.dispose();
});

/** The quiet day draft of any morning but the Wednesday's: no finding, no decision, the correction only when `corrections` is true (the first morning of a world stores it). */
const quietDraft = (date: string, corrections = false): Record<string, unknown> => ({
  ...pipelineSaturdayDraft({ date, generatedAt: `${date}T03:36:00+08:00` }),
  ...(corrections ? {} : { corrections: [] }),
});

describe("a weekday morning", () => {
  it("E19 a Wednesday full run that is a Breaking morning files the day file and nothing else: four commits, no issue stage, issue null, no ut-issue meta, the Breaking block in the summary", async () => {
    const h = makeHarness({ start: "03:20", seed: seedBeforeD });
    harnesses.push(h);
    h.env.UT_FIXTURE_FEEDS = feedsOf(PIPELINE_DATE).dir;
    h.siteIssue("from-remote");
    h.fakeAgent({ mode: "ok", draft: pipelineDraft(), fetches: pipelineUrls() });
    expect(await morning(h, ["--trigger", "schedule"])).toBe(0);
    const W = PIPELINE_DATE;
    const log = h.remoteLog();
    expect(log.map((c) => c.subject.replace(/ run \d{8}-\d{6}/, ""))).toEqual([
      `status: ${W} · started`, `data-only: ${W}`, `edition: ${W} (full, English-only)`, `status: ${W} · finished (published_full)`,
    ]);
    const day = JSON.parse(h.remoteFile(`content/briefs/${W}.json`)!) as { format: string; edition: string; breaking: string | null };
    expect(day).toMatchObject({ format: "day", edition: "full", breaking: "hum-2026-0148" });
    expect(log.flatMap((c) => c.files).some((f) => f.startsWith("content/issues/") || f.startsWith("content/learn/"))).toBe(false);
    const r = StatusFile.parse(JSON.parse(h.remoteFile(`content/status/${W}.json`)!)).runs.at(-1)!;
    expect(r).toMatchObject({ outcome: "published_full", error_code: null, issue: null });
    expect(r.deploy).toMatchObject({ shows_date: W, shows_edition: "full", shows_issue: null });
    expect(r.budgets.issue_agent_seconds).toBe(0);
    expect(fs.existsSync(path.join(h.root, "drafts", "issue-context.json"))).toBe(false);
    expect(agentRuns(h)).toHaveLength(1);
    const dailyLog = fs.readFileSync(path.join(h.root, "logs", `${W}.daily.log`), "utf8");
    expect(dailyLog).not.toMatch(/Issue:/);
    // A Breaking morning: the day line, then the Breaking item in full (SPEC §8.8); the reply file holds every item for a question.
    const summary = fs.readFileSync(path.join(h.root, "logs", `${W}.summary.md`), "utf8");
    expect(summary).toContain("**Breaking: SAMPLE: A sealed scroll is read without being opened**");
    expect(summary.split("\n").length).toBeLessThanOrEqual(40);
    expect(fs.readFileSync(path.join(h.root, "logs", `${W}.reply.md`), "utf8")).toContain("Item 1 (Breaking)");
    expect(replyFromContent(loadContent(path.join(h.root, "content"), { fresh: true, log: () => {} }), W)).toContain("Item 1 (Breaking)");
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(validateAll(path.join(h.root, "content")).errors).toEqual([]);
  }, TIMEOUT);

  it("E20 the Saturday after a Friday whose filing failed: the Friday's data-only day file stands, the Saturday files and writes its issue on the same clone, 0 errors", async () => {
    const F = "2026-10-16";
    const h = makeHarness({ date: F, start: "03:20", seed: seedBeforeD });
    harnesses.push(h);
    h.env.UT_FIXTURE_FEEDS = feedsOf(F).dir;
    h.siteIssue("from-remote");
    h.fakeAgent({ mode: "nodraft", draft: quietDraft(F, true) });
    // Friday: the filing pass writes no draft in either of its attempts, so the data-only day file stands (the retry run is the same morning's).
    expect(await morning(h, ["--trigger", "schedule"])).toBe(3);
    const fridayStatus = StatusFile.parse(JSON.parse(h.remoteFile(`content/status/${F}.json`)!));
    expect(fridayStatus.runs.map((r) => r.outcome)).toEqual(["published_data_only", "published_data_only"]);
    expect(fridayStatus.runs[0]).toMatchObject({ error_code: "E_AGENT", issue: null });
    const fridayDay = h.remoteFile(`content/briefs/${F}.json`)!;
    expect(JSON.parse(fridayDay)).toMatchObject({ format: "day", edition: "data_only" });
    const fridayCommits = h.remoteLog().length;

    // Saturday, on the same clone: the clock moves on, the feeds are the Saturday's, and the site shows the Saturday's day file.
    h.clock.set(at(S, "03:20"));
    h.env.UT_FIXTURE_FEEDS = feedsOf(S).dir;
    h.siteDate(S);
    h.fakeAgent({ mode: "ok", draft: quietDraft(S, true), fetches: pipelineSaturdayUrls(), issue: issuePass(issueDraftOf(ctx)) });
    expect(await morning(h, ["--trigger", "schedule"])).toBe(0);
    expect(h.remoteLog().slice(fridayCommits).map((c) => c.subject.replace(/ run \d{8}-\d{6}/, ""))).toEqual([
      `status: ${S} · started`, `data-only: ${S}`, `edition: ${S} (full, English-only)`, `issue: ${S}`, `status: ${S} · finished (published_full)`,
    ]);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok", attempted: true, development_count: ctx.findings.length });
    expectDeployShowsIssue(h);
    // The Friday is not refiled by the Saturday, and the issue covers the week all the same.
    expect(h.remoteFile(`content/briefs/${F}.json`)).toBe(fridayDay);
    expect(Issue.parse(issueFile(h))).toMatchObject({ id: S });
    expectContentOnly(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E21 the week after the issue: a Sunday and a Monday file their day files on the same clone with no issue stage, the Saturday's issue stands and stays the newest, every tree whole", async () => {
    const h = sat();
    await firstSaturday(h, 0);
    const issueText = h.remoteFile(`content/issues/${S}.json`);
    for (const date of ["2026-10-18", "2026-10-19"]) {
      h.clock.set(at(date, "03:20"));
      h.env.UT_FIXTURE_FEEDS = feedsOf(date).dir;
      h.siteDate(date);
      h.fakeAgent({ mode: "ok", draft: quietDraft(date), fetches: pipelineSaturdayUrls() });
      const before = h.remoteLog().length;
      expect(await morning(h, ["--trigger", "schedule"]), date).toBe(0);
      expect(h.remoteLog().slice(before).map((c) => c.subject.replace(/ run \d{8}-\d{6}/, "")), date).toEqual([
        `status: ${date} · started`, `data-only: ${date}`, `edition: ${date} (full, English-only)`, `status: ${date} · finished (published_full)`,
      ]);
      const r = StatusFile.parse(JSON.parse(h.remoteFile(`content/status/${date}.json`)!)).runs.at(-1)!;
      expect(r, date).toMatchObject({ outcome: "published_full", error_code: null, issue: null });
      expect(r.deploy, date).toMatchObject({ shows_date: date, shows_edition: "full", shows_issue: null });
      const summary = fs.readFileSync(path.join(h.root, "logs", `${date}.summary.md`), "utf8");
      expect(summary, date).toContain("Nothing filed today");
      expect(summary.trim().split("\n"), date).toHaveLength(1);
      expect(h.remoteFile(`content/issues/${S}.json`), date).toBe(issueText);
      expect(h.git("status", "--porcelain", "--untracked-files=all"), date).toBe("");
      expect(validateAll(path.join(h.root, "content")).errors, date).toEqual([]);
    }
    // The issue is still the newest, and the site (as the harness serves it) still names it.
    expect(contentOf(h).issues.map((i) => i.id)).toEqual([S]);
  }, TIMEOUT);
});

// ── A dry run of the Saturday ────────────────────────────────────────────────────────────────────

describe("a dry run of the Saturday", () => {
  it("E22 --dry-run --clock-from 03:22 at a real 14:05: the whole morning runs on the offset clock, the records go into the dry-run copy and are read back from it, and nothing is committed or changed in content/", async () => {
    const h = sat({ start: "14:05" });
    fakeMorning(h, issuePass(issueDraftOf(ctx, { generated_at: generatedAfter("03:22") })));
    const contentBefore = h.git("ls-files", "content").split("\n").length;
    expect(await morning(h, ["--trigger", "schedule", "--dry-run", "--clock-from", "03:22"]), logOf(h)).toBe(0);
    // Nothing was committed, pushed or changed in the checkout's content/.
    expect(h.remoteLog()).toEqual([]);
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(h.git("ls-files", "content").split("\n")).toHaveLength(contentBefore);
    expect(fs.existsSync(path.join(h.root, "content", "issues", `${S}.json`))).toBe(false);
    expect(fs.existsSync(path.join(h.root, "content", "learn", "what-a-lab-notebook-is.json"))).toBe(false);
    expect(fs.existsSync(path.join(h.root, "content", "briefs", `${S}.json`))).toBe(false);
    // The dry-run copy holds the day file, the issue, the new piece and the dry run's own status file, and is a whole tree.
    const copy = path.join(h.root, "logs", "dry-run", S);
    expect(Issue.parse(JSON.parse(fs.readFileSync(path.join(copy, "issues", `${S}.json`), "utf8")))).toMatchObject({ id: S, learn: "what-a-lab-notebook-is" });
    expect(fs.existsSync(path.join(copy, "learn", "what-a-lab-notebook-is.json"))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(copy, "briefs", `${S}.json`), "utf8"))).toMatchObject({ format: "day", edition: "full" });
    expect(validateAll(copy).errors).toEqual([]);
    const r = StatusFile.parse(JSON.parse(fs.readFileSync(path.join(copy, "status", `${S}.json`), "utf8"))).runs.at(-1)!;
    expect(r).toMatchObject({ outcome: "dry_run", error_code: null });
    expect(r.issue).toMatchObject({ attempted: true, outcome: "ok", development_count: ctx.findings.length, learn: "new" });
    expect(r.deploy.triggered).toBe(false);
    // The log reads the morning's clock from 03:22; the lock took the real one (the harness began at 14:05).
    const log = fs.readFileSync(path.join(h.root, "logs", `${S}.daily.log`), "utf8");
    expect(log.split("\n")[0]).toMatch(/^03:22:\d\d Unveiling Tracker daily run for 2026-10-17 \(schedule\) \(dry run\); Pace data to 2026-10-11; hard stop 04:25; retry cutoff 03:50; issue by 04:00\.$/);
    expect(log).toMatch(/Issue: starting, to be started by 04:00; pass 25 min to 03:47, first call 16 min\./);
    expect(log).toMatch(/Issue published at 03:22: 6 developments, Learn piece new\./);
    expect(log).toContain(`Dry run: issue: ${S} (3 files in logs/dry-run/${S}).`);
    // The summary is the issue as the chat edition, read from the copy, headed as a dry run.
    const summary = summaryOf(h);
    expect(summary).toContain("dry run (weekly issue)");
    expect(summary).toContain("A fairly busy week");
    expect(fs.existsSync(path.join(h.root, "drafts", `${S}.issue.json`))).toBe(true);
  }, TIMEOUT);
});

// ── Two clean runs ───────────────────────────────────────────────────────────────────────────────

/** A clock that reads `base` for the first hour of real time, so that two runs a few seconds apart read the same instants (a stage that waits sees time stand still). */
const pinnedClock = (base: number) => {
  const t0 = Date.now();
  return () => base + Math.floor((Date.now() - t0) / 3_600_000) * 3_600_000;
};

/** Every file of the remote's main under content/, by path, as text. */
function remoteTree(h: Harness): Record<string, string> {
  const names = h.git("ls-tree", "-r", "--name-only", "origin/main", "content").split("\n").filter(Boolean);
  // `code_commit` is the sha of the harness's own seed commit, which differs between two worlds only by its commit time.
  return Object.fromEntries(names.map((n) => [n, h.remoteFile(n)!.replace(/"code_commit": "[0-9a-f]{40}"/g, '"code_commit": "SHA"')]));
}

describe("two clean Saturdays", () => {
  it("E23 two clean runs on the same world and a pinned clock publish the same bytes: every file under content/, the summary and the reply", async () => {
    const out: { tree: Record<string, string>; summary: string; reply: string; subjects: string[] }[] = [];
    for (let i = 0; i < 2; i++) {
      const h = sat();
      fakeMorning(h, issuePass(issueDraftOf(ctx)));
      expect(await morning(h, ["--trigger", "schedule"], { now: pinnedClock(at(S, "03:20")) }), logOf(h)).toBe(0);
      out.push({ tree: remoteTree(h), summary: summaryOf(h), reply: replyOf(h), subjects: subjects(h) });
    }
    const [a, b] = out as [typeof out[number], typeof out[number]];
    expect(Object.keys(a.tree)).toEqual(Object.keys(b.tree));
    for (const k of Object.keys(a.tree)) expect(a.tree[k] === b.tree[k], k).toBe(true);
    expect(a.subjects).toEqual(b.subjects);
    expect(a.summary).toBe(b.summary);
    expect(a.reply).toBe(b.reply);
    expect(Object.keys(a.tree)).toContain(`content/issues/${S}.json`);
  }, TIMEOUT);
});

// ── Every way the issue pass itself can end ──────────────────────────────────────────────────────

describe("the causes of a failed issue pass, with the real fake agent", () => {
  const modes = [
    ["mcp", "E_SANDBOX"], ["auth", "E_AUTH"], ["limit", "E_LIMIT"], ["nodraft", "E_AGENT"],
  ] as const;
  it.each(modes)("E24 the issue pass in mode %s ends as %s: the day file stands, the issue is failed with that cause's note, the run's code is E_ISSUE, and the bundle holds the issue's files", async (mode, cause) => {
    const h = sat();
    fakeMorning(h, { mode, draft: issueDraftOf(ctx), fetches: [LEARN_URL] });
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
    const r = lastRun(h);
    expect(r, mode).toMatchObject({ outcome: "published_full", error_code: "E_ISSUE" });
    expect(r.issue, mode).toMatchObject({ outcome: "failed", attempted: true, development_count: null, learn: null, note: NOTES.issueFailed(cause) });
    expect(subjects(h).map((x) => x.split(":")[0]), mode).toEqual(["status", "data-only", "edition", "status"]);
    expect(logOf(h), mode).toContain(`Issue: failed (${cause}).`);
    expect(summaryOf(h), mode).toContain("Weekly issue not published (E_ISSUE)");
    const bundle = fs.readdirSync(path.join(h.root, "needs-review", S));
    for (const f of ["issue-context.json", `${S}.issue-context.json`, `${S}.daily.log`]) expect(bundle, `${mode} ${f}`).toContain(f);
    // The context copies are one file's bytes.
    expect(fs.readFileSync(path.join(h.root, "needs-review", S, "issue-context.json"), "utf8")).toBe(fs.readFileSync(path.join(h.root, "needs-review", S, `${S}.issue-context.json`), "utf8"));
    expectNoIssueFiles(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E25 a pass that dies after its draft is on disk (the fake's crash: exit 1, no result event) is judged by the draft: valid, it is published and the run is clean", async () => {
    const h = sat();
    fakeMorning(h, { mode: "crash", draft: issueDraftOf(ctx), fetches: [LEARN_URL] });
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
    expect(lastRun(h)).toMatchObject({ outcome: "published_full", error_code: null });
    expect(lastRun(h).issue).toMatchObject({ outcome: "ok", attempted: true });
    expect(Issue.parse(issueFile(h))).toMatchObject({ id: S });
    expectDeployShowsIssue(h);
    expectWholeTree(h);
  }, TIMEOUT);
});

// ── Flags and the deploy check, with nothing stood in ────────────────────────────────────────────

describe("flags and the deploy check of a Saturday", () => {
  it("E26 --data-only stops after the data-only day file: three commits, no agent call, the issue skipped_flag, exit 3", async () => {
    const h = sat();
    fakeMorning(h, issuePass(issueDraftOf(ctx)));
    expect(await morning(h, ["--trigger", "schedule", "--data-only"]), logOf(h)).toBe(3);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "status"]);
    expect(agentRuns(h)).toEqual([]);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_data_only" });
    expect(r.issue).toMatchObject({ outcome: "skipped_flag", attempted: false, note: NOTES.issueFlag });
    expectNoIssueFiles(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E27 --simulate-failure on a Saturday stops the filing after a valid draft (E_SIMULATED, the data-only day file stands) and the issue is still written from it: four commits, exit 3", async () => {
    const h = sat();
    fakeMorning(h, issuePass(issueDraftOf(ctx)));
    expect(await morning(h, ["--trigger", "manual", "--simulate-failure"]), logOf(h)).toBe(3);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "issue", "status"]);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_SIMULATED" });
    expect(r.issue).toMatchObject({ outcome: "ok", attempted: true });
    expect(agentRuns(h)).toHaveLength(2);
    expectDeployShowsIssue(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E28 --simulate-issue-failure needs --dry-run (exit 2); in a dry run the real stage's valid draft is a failed issue with the simulated note, the run's code is E_ISSUE, and nothing is written to the checkout", async () => {
    const h = sat();
    fakeMorning(h, issuePass(issueDraftOf(ctx)));
    expect(await morning(h, ["--trigger", "schedule", "--simulate-issue-failure"])).toBe(2);
    expect(h.remoteLog()).toEqual([]);
    const g = sat({ start: "14:05" });
    fakeMorning(g, issuePass(issueDraftOf(ctx, { generated_at: generatedAfter("03:22") })));
    expect(await morning(g, ["--trigger", "schedule", "--dry-run", "--clock-from", "03:22", "--simulate-issue-failure"]), logOf(g)).toBe(0);
    expect(logOf(g)).toContain("Issue: failed (E_SIMULATED).");
    expect(g.remoteLog()).toEqual([]);
    expect(g.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    const copy = path.join(g.root, "logs", "dry-run", S);
    const r = StatusFile.parse(JSON.parse(fs.readFileSync(path.join(copy, "status", `${S}.json`), "utf8"))).runs.at(-1)!;
    expect(r).toMatchObject({ outcome: "dry_run", error_code: "E_ISSUE" });
    expect(r.issue).toMatchObject({ outcome: "failed", note: NOTES.issueSimulated });
    expect(fs.existsSync(path.join(copy, "issues", `${S}.json`))).toBe(false);
    expect(summaryOf(g)).toContain("E_ISSUE");
  }, TIMEOUT);

  it("E29 a site that shows the edition but not the issue leaves the issue published and the run clean, with the deploy noted as the issue not showing", async () => {
    const h = sat();
    h.siteIssue(null);
    fakeMorning(h, issuePass(issueDraftOf(ctx)));
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full" });
    expect(r.issue).toMatchObject({ outcome: "ok" });
    expect(r.deploy).toMatchObject({ triggered: true, shows_date: S, shows_edition: "full", shows_issue: null });
    expect(r.stages.find((x) => x.id === "deploy")).toMatchObject({ status: "ok", note: NOTES.siteNotShowing(0, "issue") });
    expect(Issue.parse(issueFile(h))).toMatchObject({ id: S });
    expectWholeTree(h);
  }, TIMEOUT);
});

// ── A Saturday that files findings the same morning ──────────────────────────────────────────────

describe("a Saturday whose own filing adds findings", () => {
  let busyCtx: IssueContext;
  beforeAll(async () => {
    const quiet = [vi.spyOn(console, "log").mockImplementation(() => {}), vi.spyOn(console, "error").mockImplementation(() => {})];
    try {
      busyCtx = await probeIssueContext(feeds, busyFiling());
    } finally {
      for (const spy of quiet) spy.mockRestore();
    }
  }, TIMEOUT);

  it("E30 the issue covers the findings the same morning's filing published: the context holds them, the issue lists them ranked, and the Breaking one leaves the numbered list in the chat edition", async () => {
    const h = sat();
    h.fakeAgent({ mode: "ok", draft: busyFiling(), fetches: busyUrls(), issue: issuePass(issueDraftOf(busyCtx)) });
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
    // The context the stage built after the day file went out holds the week's six stored findings and the four findings of this morning's filing.
    expect(busyCtx.findings.map((f) => f.id)).toEqual(expect.arrayContaining(["hum-2026-0148", "bio-2026-0149", "chem-2026-0150", "math-2026-0151"]));
    expect(busyCtx.findings).toHaveLength(10);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "edition", "issue", "status"]);
    const issue = Issue.parse(issueFile(h));
    expect(issue.developments.map((d) => d.finding_id)).toEqual(rankedFindings(busyCtx).map((f) => f.id));
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok", repair_rounds: 0, development_count: 10, learn: "new" });
    expectDeployShowsIssue(h);
    // The chat edition: the week, the Breaking item in full (its development leaves the numbered list), the other nine numbered, the ladder, the big claim waiting,
    // the trend, the Learn piece, the falls (none), the link, the day's own part, and it fits the 40 lines.
    const summary = summaryOf(h);
    expect(summary).toContain("weekly issue, 10 Oct to 16 Oct 2026");
    expect(summary).toContain("**Breaking: SAMPLE: A sealed scroll is read without being opened**");
    expect(summary.split("\n").filter((l) => /^\d+\. /.test(l))).toHaveLength(9);
    expect(summary).not.toMatch(/^\d+\. SAMPLE: A sealed scroll/m);
    expect(summary).toContain("On the ladder: ");
    expect(summary).toContain("Big claims waiting: ");
    expect(summary).toContain("Didn't hold up: None found this week.");
    expect(summary).toContain(`Full issue: https://unveilingtracker.vercel.app/issues/${S}`);
    expect(summary.split("\n").length).toBeLessThanOrEqual(40);
    expect(replyOf(h)).toContain("A fairly busy week");
    expectWholeTree(h);
  }, TIMEOUT);

  it("E31 --force on the busy Saturday: the rollback takes out the findings the first run filed (their ids stay used) and the issue that names them, the new filing gets the next ids, the new issue names those, and the tree is whole", async () => {
    const h = sat();
    h.fakeAgent({ mode: "ok", draft: busyFiling(), fetches: busyUrls(), issue: issuePass(issueDraftOf(busyCtx)) });
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
    const firstIssue = Issue.parse(issueFile(h));
    expect(firstIssue.developments.map((d) => d.finding_id)).toContain("hum-2026-0148");
    h.clock.set(h.clock() + 2 * MIN);
    // The forced run files the same four findings again. Their ids are the next ones (SPEC §8.7: the ids of the findings a rollback drops stay used), so the
    // issue draft names the moved ids. The first run's upheld correction is stored and stays, so the new filing does not repeat it.
    const moved: Record<string, string> = { "hum-2026-0148": "hum-2026-0152", "bio-2026-0149": "bio-2026-0153", "chem-2026-0150": "chem-2026-0154", "math-2026-0151": "math-2026-0155" };
    const forcedCtx: IssueContext = { ...busyCtx, findings: busyCtx.findings.map((f) => ({ ...f, id: moved[f.id] ?? f.id })) };
    h.fakeAgent({ mode: "ok", draft: { ...busyFiling(), corrections: [] }, fetches: busyUrls(), issue: issuePass(issueDraftOf(forcedCtx, { generated_at: generatedAfter("03:22") })) });
    expect(await morning(h, ["--trigger", "manual", "--force"]), logOf(h)).toBe(0);
    expect(subjects(h).map((x) => x.replace(/ run \d{8}-\d{6}/, "")).slice(5)).toEqual([
      `status: ${S} · started`, `edition: ${S} (full, English-only)`, `issue: ${S}`, `status: ${S} · finished (published_full)`,
    ]);
    const edition = h.remoteLog()[6]!;
    for (const old of Object.keys(moved)) expect(edition.files, old).toContain(`content/findings/${old}.json`);
    for (const next of Object.values(moved)) expect(edition.files, next).toContain(`content/findings/${next}.json`);
    for (const old of Object.keys(moved)) expect(h.remoteFile(`content/findings/${old}.json`), old).toBeNull();
    const r = lastRun(h);
    expect(r).toMatchObject({ trigger: "manual", outcome: "published_full", error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok", development_count: 10, learn: "new" });
    const issue = Issue.parse(issueFile(h));
    const ids = issue.developments.map((d) => d.finding_id);
    for (const next of Object.values(moved)) expect(ids, next).toContain(next);
    for (const old of Object.keys(moved)) expect(ids, old).not.toContain(old);
    expectDeployShowsIssue(h);
    expectContentOnly(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E32 a Breaking Wednesday, then the Saturday issue of the same week on the same clone: the Wednesday's findings and its Breaking one are in the issue, and the Saturday's quiet day file adds no Breaking block", async () => {
    const W = PIPELINE_DATE;
    const h = makeHarness({ date: W, start: "03:20", seed: seedBeforeD });
    harnesses.push(h);
    h.env.UT_FIXTURE_FEEDS = feedsOf(W).dir;
    h.siteIssue("from-remote");
    h.fakeAgent({ mode: "ok", draft: pipelineDraft(), fetches: pipelineUrls() });
    expect(await morning(h, ["--trigger", "schedule"]), "Wednesday").toBe(0);
    h.clock.set(at(S, "03:20"));
    h.env.UT_FIXTURE_FEEDS = feedsOf(S).dir;
    h.siteDate(S);
    h.fakeAgent({ mode: "ok", draft: quietDraft(S), fetches: pipelineSaturdayUrls(), issue: issuePass(issueDraftOf(busyCtx)) });
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
    const issue = Issue.parse(issueFile(h));
    const ids = issue.developments.map((d) => d.finding_id);
    expect(ids).toEqual(rankedFindings(busyCtx).map((f) => f.id));
    expect(ids).toContain("hum-2026-0148");
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_full", error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok", development_count: 10 });
    // The Saturday's own day file is quiet, so the chat edition has no Breaking block: the Wednesday's landmark is a numbered development like the others.
    const summary = summaryOf(h);
    expect(summary).not.toContain("**Breaking:");
    expect(summary.split("\n").filter((l) => /^\d+\. /.test(l))).toHaveLength(10);
    expect(summary).toMatch(/^2\. SAMPLE: A sealed scroll is read without being opened/m);
    expect(summary.split("\n").length).toBeLessThanOrEqual(40);
    expectDeployShowsIssue(h);
    expectContentOnly(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E33 a second Saturday with a quiet week lists no development and writes another new card, since the first card has been used (the context offers only unused pieces): both issues and both pieces stand, the tree is whole", async () => {
    const S2 = "2026-10-24";
    const h = sat();
    await firstSaturday(h, 0);
    h.clock.set(at(S2, "03:20"));
    h.env.UT_FIXTURE_FEEDS = feedsOf(S2).dir;
    h.siteDate(S2);
    const quietCtx: IssueContext = { ...ctx, date: S2, findings: [], ladder: [] };
    const draft = issueDraftOf(quietCtx, { learn: { id: null, new: newCard({ title: "What a lab record is" }) } });
    h.fakeAgent({ mode: "ok", draft: quietDraft(S2), fetches: pipelineSaturdayUrls(), issue: issuePass(draft, { fetches: [LEARN_URL] }) });
    expect(await morning(h, ["--trigger", "schedule"])).toBe(0);
    const log = fs.readFileSync(path.join(h.root, "logs", `${S2}.daily.log`), "utf8");
    const r = StatusFile.parse(JSON.parse(h.remoteFile(`content/status/${S2}.json`)!)).runs.at(-1)!;
    expect(r, log).toMatchObject({ outcome: "published_full", error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok", development_count: 0, learn: "new" });
    const second = Issue.parse(JSON.parse(h.remoteFile(`content/issues/${S2}.json`)!));
    expect(second).toMatchObject({ id: S2, learn: "what-a-lab-record-is", developments: [] });
    expect(contentOf(h).issues.map((i) => i.id).sort()).toEqual([S, S2]);
    expect(contentOf(h).learn.map((l) => l.id).sort()).toEqual(["what-a-lab-notebook-is", "what-a-lab-record-is"]);
    const summary = fs.readFileSync(path.join(h.root, "logs", `${S2}.summary.md`), "utf8");
    expect(summary).toContain("A quiet week");
    expect(summary).not.toMatch(/^\d+\. /m);
    expect(h.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(validateAll(path.join(h.root, "content")).errors).toEqual([]);
  }, TIMEOUT);
});

// ── The clock across the filing and the issue ────────────────────────────────────────────────────

describe("a filing that hangs, then the issue, on one clock", () => {
  it("E34 a filing call that uses its whole budget leaves the data-only day file (E_TIMEOUT) and the issue is written after it: the issue's budgets are cut from the clock the filing left, and the run ends before 04:25", async () => {
    const h = sat();
    h.fakeAgent({ mode: "hang", draft: pipelineSaturdayDraft(), fetches: pipelineSaturdayUrls(), issue: issuePass(issueDraftOf(ctx)) });
    const call = vi.mocked(runAgent).getMockImplementation()!;
    const seen: { kind: string; at: number; budget: number }[] = [];
    vi.mocked(runAgent).mockImplementation(async (prompt, cfg, opts) => {
      const at0 = h.clock();
      if (isIssueCall(prompt)) {
        // The issue's draft is stamped now: a time between the context's built_at and its deadline, whatever minute the filing left the clock at.
        h.fakeAgent({ mode: "hang", draft: pipelineSaturdayDraft(), fetches: pipelineSaturdayUrls(), issue: issuePass(issueDraftOf(ctx, { generated_at: taipeiTimestamp(new Date(at0)) })) });
        seen.push({ kind: "issue", at: at0, budget: opts.timeoutMs! });
        return call(prompt, cfg, opts);
      }
      seen.push({ kind: "filing", at: at0, budget: opts.timeoutMs! });
      const r = await call(prompt, cfg, { ...opts, timeoutMs: Math.min(opts.timeoutMs!, 1_500) });
      h.clock.set(at0 + opts.timeoutMs!);
      return r;
    });
    let code = -1;
    try {
      code = await morning(h, ["--trigger", "schedule"]);
    } finally {
      vi.mocked(runAgent).mockImplementation(call);
    }
    expect(code, logOf(h)).toBe(3);
    // The filing's one call is offered the time to 03:44 (24 minutes from a 03:20 start); the issue starts then, before issueStartBy (04:00), with its 25 minute
    // pass (to 04:09) and its 16 minute first call, so the publish reserve and the hard stop (04:25) are kept.
    expect(seen.map((x) => x.kind)).toEqual(["filing", "issue"]);
    expect(seen[0]!.budget).toBeGreaterThan(23 * MIN);
    expect(seen[0]!.budget).toBeLessThanOrEqual(24 * MIN);
    // (The test clock runs on with real time after each `set`, by a few milliseconds.)
    expect(Math.abs(seen[1]!.at - at(S, "03:44"))).toBeLessThan(5_000);
    expect(Math.abs(seen[1]!.budget - 16 * MIN)).toBeLessThan(5_000);
    expect(Math.abs(h.clock() - at(S, "03:44"))).toBeLessThan(5_000);
    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "issue", "status"]);
    const r = lastRun(h);
    expect(r).toMatchObject({ outcome: "published_data_only", error_code: "E_TIMEOUT" });
    expect(r.issue).toMatchObject({ outcome: "ok", attempted: true, development_count: ctx.findings.length });
    expect(logOf(h)).toContain("Attempt 1: timed out after 24 min");
    expect(logOf(h)).toContain("Issue: starting, to be started by 04:00; pass 25 min to 04:09, first call 16 min.");
    expect(Date.parse(r.issue!.ended_at!)).toBeLessThan(at(S, "04:25"));
    expectDeployShowsIssue(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E35 a manual --no-deadline rerun at 05:30 finds the full day file and no issue: the issue is written on that clock, its start limit is the manual rerun's hard stop less 25 minutes (06:20), three commits", async () => {
    const h = sat();
    fakeMorning(h, issuePass(issueDraftOf(ctx)));
    expect(await morning(h, ["--trigger", "schedule", "--no-issue"]), logOf(h)).toBe(0);
    h.clock.set(at(S, "05:30"));
    const call = vi.mocked(runAgent).getMockImplementation()!;
    const seen: { at: number; budget: number }[] = [];
    vi.mocked(runAgent).mockImplementation(async (prompt, cfg, opts) => {
      if (isIssueCall(prompt)) {
        const now = h.clock();
        h.fakeAgent({ mode: "ok", draft: pipelineSaturdayDraft(), fetches: pipelineSaturdayUrls(), issue: issuePass(issueDraftOf(ctx, { generated_at: taipeiTimestamp(new Date(now)) })) });
        seen.push({ at: now, budget: opts.timeoutMs! });
      }
      return call(prompt, cfg, opts);
    });
    let code = -1;
    try {
      code = await morning(h, ["--trigger", "manual", "--no-deadline"]);
    } finally {
      vi.mocked(runAgent).mockImplementation(call);
    }
    expect(code, logOf(h)).toBe(0);
    expect(subjects(h).map((x) => x.replace(/ run \d{8}-\d{6}/, "")).slice(4)).toEqual([`status: ${S} · started`, `issue: ${S}`, `status: ${S} · finished (published_full)`]);
    const r = lastRun(h);
    expect(r).toMatchObject({ trigger: "manual", outcome: "published_full", error_code: null });
    expect(r.issue).toMatchObject({ outcome: "ok", attempted: true });
    expect(seen).toHaveLength(1);
    expect(Math.abs(seen[0]!.at - at(S, "05:30"))).toBeLessThan(30_000);
    expect(seen[0]!.budget).toBeGreaterThan(10 * MIN);
    // The manual rerun's own clock: the first line shows its hard stop, and the issue's pass is the 25 minutes of a morning.
    expect(logOf(h)).toMatch(/05:30:\d\d Unveiling Tracker daily run for 2026-10-17 \(manual\); Pace data to 2026-10-11; hard stop 06:45; retry cutoff 06:10; issue by 06:20\./);
    expect(logOf(h)).toContain("Issue: starting, to be started by 06:20; pass 25 min to 05:55, first call 16 min.");
    expectDeployShowsIssue(h);
    expectWholeTree(h);
  }, TIMEOUT);
});

// ── The hand publish the failure's next step names ───────────────────────────────────────────────

describe("the hand publish of a Saturday's issue", () => {
  it("E36 after E_PUBLISH (the remote refused the issue's push) `publish --date D --issue` publishes the kept draft against the run's own logs: one issue commit with the same three files, the tree whole, the clone clean", async () => {
    const h = sat();
    fakeMorning(h, issuePass(issueDraftOf(ctx)));
    h.pushes("reject-issues");
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
    expect(lastRun(h).issue).toMatchObject({ outcome: "failed", note: NOTES.issueFailed("E_PUBLISH") });
    expectNoIssueFiles(h);
    h.pushes("accept");
    h.clock.set(at(S, "05:40"));
    const out = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const code = await inRoot(h, () => publishMain(["--date", S, "--issue"], { arch: "arm64", now: h.clock, repo: h.remote, sleep: h.deps.sleep }));
    expect(code).toBe(0);
    const log = h.remoteLog();
    expect(log.map((c) => c.subject.replace(/ run \d{8}-\d{6}/, "")).at(-1)).toBe(`issue: ${S}`);
    expect(log.at(-1)!.files.sort()).toEqual(["content/archive-index.json", `content/issues/${S}.json`, "content/learn/what-a-lab-notebook-is.json"]);
    expect(Issue.parse(issueFile(h))).toMatchObject({ id: S, learn: "what-a-lab-notebook-is" });
    expect(h.git("rev-parse", "HEAD")).toBe(h.git("rev-parse", "origin/main"));
    expectContentOnly(h);
    expectWholeTree(h);
    // The issue is now stored, so the same call again is refused without --force and changes nothing.
    const head = h.git("rev-parse", "origin/main");
    try {
      expect(await inRoot(h, () => publishMain(["--date", S, "--issue"], { arch: "arm64", now: h.clock, repo: h.remote, sleep: h.deps.sleep }))).toBe(1);
    } finally {
      out.mockRestore();
      err.mockRestore();
    }
    expect(h.git("rev-parse", "origin/main")).toBe(head);
  }, TIMEOUT);
});

// ── A Saturday whose edition is partial ──────────────────────────────────────────────────────────

describe("a Saturday with a failed feed", () => {
  it("E37 a feed that fails makes the Saturday's day file partial and the issue is still written from it: published_partial, the partial notice on the day file, the issue ok, exit 0", async () => {
    const f = saturdayFeeds();
    try {
      const indexFile = path.join(f.dir, "index.json");
      const index = JSON.parse(fs.readFileSync(indexFile, "utf8")) as Record<string, unknown>;
      for (const key of Object.keys(index)) if (key.includes("api.biorxiv.org")) delete index[key];
      fs.writeFileSync(indexFile, JSON.stringify(index, null, 2));
      const h = saturdayHarness(f);
      harnesses.push(h);
      fakeMorning(h, issuePass(issueDraftOf(ctx)));
      expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);
      expect(subjects(h).map((x) => x.replace(/ run \d{8}-\d{6}/, ""))).toEqual([
        `status: ${S} · started`, `data-only: ${S}`, `edition: ${S} (partial, English-only)`, `issue: ${S}`, `status: ${S} · finished (published_partial)`,
      ]);
      const r = lastRun(h);
      expect(r).toMatchObject({ outcome: "published_partial", edition: "partial", error_code: null });
      expect(r.issue).toMatchObject({ outcome: "ok", attempted: true, development_count: ctx.findings.length });
      expect(JSON.parse(h.remoteFile(`content/briefs/${S}.json`)!)).toMatchObject({ format: "day", edition: "partial" });
      expect(summaryOf(h)).toContain("Today: Nothing filed today; 0 screened. Corrections: 1; reports decided: 0. Partial edition: bioRxiv API, medRxiv API failed.");
      expectDeployShowsIssue(h);
      expectWholeTree(h);
    } finally {
      f.dispose();
    }
  }, TIMEOUT);
});

// ── A week with a fall ───────────────────────────────────────────────────────────────────────────

describe("a Saturday whose week has a fall", () => {
  let fallCtx: IssueContext;
  beforeAll(async () => {
    const quiet = [vi.spyOn(console, "log").mockImplementation(() => {}), vi.spyOn(console, "error").mockImplementation(() => {})];
    try {
      fallCtx = await probeIssueContext(feeds, undefined, seedWithFall);
    } finally {
      for (const spy of quiet) spy.mockRestore();
    }
  }, TIMEOUT);
  const fall = "This result fell. The journal has posted an expression of concern, and its checkers say the claim did not hold.";

  it("E38 the stored fall is in the context's ladder, the draft's didnt_hold line for it is published with the ladder record, the chat edition prints it, and the tree is whole", async () => {
    expect(fallCtx.ladder.map((m) => [m.finding_id, m.from, m.to, m.recorded])).toEqual([[FALL_ID, "checked", "disputed", "2026-10-15"]]);
    const h = sat({ seed: seedWithFall });
    fakeMorning(h, issuePass(issueDraftOf(fallCtx, { didnt_hold: [{ finding_id: FALL_ID, text: fall }] })));
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);

    expect(subjects(h).map((x) => x.split(":")[0])).toEqual(["status", "data-only", "edition", "issue", "status"]);
    const issue = Issue.parse(issueFile(h));
    expect(issue.didnt_hold.map((d) => [d.finding_id, d.text.en])).toEqual([[FALL_ID, fall]]);
    expect(issue.ladder.map((m) => [m.finding_id, m.to])).toEqual([[FALL_ID, "disputed"]]);
    expect(issue.developments.find((d) => d.finding_id === FALL_ID)).toMatchObject({ rung: "disputed" });
    expect(lastRun(h)).toMatchObject({ outcome: "published_full", error_code: null });
    expect(lastRun(h).issue).toMatchObject({ outcome: "ok", repair_rounds: 0, development_count: fallCtx.findings.length });
    expect(summaryOf(h)).toContain(fall);
    expect(replyOf(h)).toContain(fall);
    expect(issueChatFromContent(contentOf(h), S)).toContain(fall);
    expectDeployShowsIssue(h);
    expectWholeTree(h);
  }, TIMEOUT);

  it("E39 a draft that leaves the fall out is turned down by the real validator, and the one repair adds the didnt_hold line: repair_rounds 1", async () => {
    const h = sat({ seed: seedWithFall });
    fakeMorning(h, {
      mode: "repair", invalidDraft: issueDraftOf(fallCtx, { didnt_hold: [] }),
      repair: issueDraftOf(fallCtx, { didnt_hold: [{ finding_id: FALL_ID, text: fall }] }), fetches: issuePass(null).fetches,
    });
    expect(await morning(h, ["--trigger", "schedule"]), logOf(h)).toBe(0);

    expect(issueCalls(h)).toHaveLength(2);
    expect(logOf(h)).toMatch(/Issue: repair 1 for \d+ errors? and 0 soft-gate warnings \(ISSUE_SECTIONS\)\./);
    expect(lastRun(h).issue).toMatchObject({ outcome: "ok", repair_rounds: 1 });
    expect(Issue.parse(issueFile(h)).didnt_hold.map((d) => d.finding_id)).toEqual([FALL_ID]);
    expectWholeTree(h);
  }, TIMEOUT);
});
