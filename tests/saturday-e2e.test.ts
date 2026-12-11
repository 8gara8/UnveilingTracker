// A whole Saturday morning of the weekly pipeline, end to end (SPEC §8.2 "A Saturday morning", stage 9a; §8.7 `publishIssue()`; §8.8 the issue as the chat edition).
// tests/daily.test.ts D99 to D123 run the same morning harness for a Saturday but stand in for the issue's four seams: `runIssueStage()` (lane C2's issue loop),
// `publishIssue()` (lane B3) and `buildIssueContext()` (lane C1) are mocks there, and the stand-in `publishIssue()` makes an empty `issue: D` commit. Nothing in this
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
import { at } from "@/lib/dates";
import { Issue } from "@/lib/schema/issue";
import type { IssueContext } from "@/lib/schema/context";
import { StatusFile, type RunRecord } from "@/lib/schema/status";
import { validateAll } from "@/lib/validate-stored";
import { runAgent } from "@/scripts/lib/agent";
import { MIN } from "@/scripts/lib/clock";
import { NOTES } from "@/scripts/lib/status";
import { issueChatFromContent } from "@/scripts/chat";
import type { Harness } from "./helpers/harness";
import type { PipelineFeeds } from "./helpers/pipeline-world";
import { fakeMorning, issueDraftOf, issuePass, morning, probeIssueContext, rankedFindings, S, saturdayFeeds, saturdayHarness } from "./helpers/saturday-world";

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
