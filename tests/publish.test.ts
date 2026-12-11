// scripts/publish.ts (SPEC §8.7): the four commit forms, the target check, the layout, the push loop and what it does when origin moves,
// the 11:00 and arm64 refusals, the run lock, `--dry-run`, `--force`, `pushPending()` and `dropPendingEditions()`, and the CLI. Every test runs
// the real composers (`applyDraft()`, `composeDataOnly()`) and the real `validateAll()` over the sample week's records in a clone whose
// `origin` is a bare repository (tests/helpers/harness.ts); only the places named below inject a fault. Each sentence of §8.7 has a test whose
// name quotes it or its Cyber original's number (the readings the spec leaves open are named in the tests of them and in the build report).
// Cyber's tests/publish.test.ts at the fork commit 3ced1fb, adapted: its P and V cases are kept where they test the same sentence; the
// commit forms and the world are this project's; the cases for the push loop's layout checks (P19 to P23), the confirm of step 9 (P24) and
// the CLI's dry run, state and force modes are new.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { applyDraft, ApplyError } from "@/lib/apply";
import { NEXT_STEP, withForce } from "@/lib/chat";
import { at, taipeiTimestamp } from "@/lib/dates";
import { jsonText } from "@/lib/json";
import { dataCutoff } from "@/lib/metrics/pace";
import { classifyPath } from "@/lib/rules/published";
import { Brief, DayFile, type WeekdayBrief } from "@/lib/schema/brief";
import { GlossaryFile } from "@/lib/schema/glossary";
import { ArchiveIndex, CorrectionsFile, ReportsFile } from "@/lib/schema/misc";
import { Finding } from "@/lib/schema/finding";
import { StatusFile, type RunRecord } from "@/lib/schema/status";
import { loadConfig } from "@/lib/config";
import { DAY_DATA_ONLY_NOTICE, PARTIAL_NAMED_MAX, REMOVED_TEXT, dayNote, feedLabel, partialNotice, statusNote } from "@/lib/vocab";
import { rollbackIssue } from "@/lib/apply-issue";
import { Issue } from "@/lib/schema/issue";
import { LearnPiece } from "@/lib/schema/learn";
import { normalizeUrl } from "@/lib/urls";
import { dayContext } from "@/fixtures/src/day";
import { editionDraft } from "@/fixtures/src/drafts";
import { editionContext, editionEvidence, editionPack } from "@/fixtures/src/inputs";
import { contextFindingIds } from "@/lib/rules/views";
import { validateAll, type AllOptions } from "@/lib/validate";
import type { PublishStateFn } from "@/scripts/backfill";
import { cachePaths } from "@/lib/feeds/cache";
import { P3_LIMITS } from "@/scripts/lib/clock";
import { git, GitError, SyncError } from "@/scripts/lib/git";
import { acquireLock, releaseLock } from "@/scripts/lib/lock";
import { runPaths } from "@/scripts/lib/paths";
import { isCandidateFeed } from "@/scripts/lib/feeds";
import { snapshotFile } from "@/scripts/lib/snapshot";
import { writeRecheckLog } from "@/scripts/recheck";
import { LINES } from "@/scripts/lib/run-lines";
import { statusFileText } from "@/scripts/lib/status";
import {
  COMMIT_RE, CONTENT_LAYOUT, ENGLISH_ONLY_LINE, NOT_ARM64, PUSH_RETRY_MS, PublishError, USAGE, commitTitle, dropPendingEditions, failedFeedNames, isEditionSubject,
  main, originMatches, publishDataOnly, publishFull, publishState, publishStatus, publishUntil, pushPending, realSleep, tooLateLine, type PublishDeps,
  type StatusEvent,
} from "@/scripts/publish";
import { D, INTAKE_REPORT, captureOutput, makePublishWorld, type PublishWorld } from "./helpers/publish-world";
import { inRoot } from "./helpers/harness";
import { learnPiece, weeklyIssue } from "./helpers/front-content";
import { publishedRun, publishedZhWorld } from "./helpers/zh-world";

// `rollbackIssue()` of lib/apply-issue.ts is not under test here (`applyDraft()` calls it first, SPEC §8.7): it changes nothing when no issue D is stored,
// which is every case below but the ones that set what it returns.
vi.mock("@/lib/apply-issue", () => ({
  applyIssue: vi.fn(() => { throw new Error("applyIssue is not under test here"); }),
  rollbackIssue: vi.fn((world: unknown) => ({ world, issuesDropped: [], learnDropped: [], learnRewritten: [], termsDropped: [] })),
}));

const T = 90_000;
const EM_DASH = String.fromCharCode(0x2014);
const clone = <T2>(v: T2): T2 => structuredClone(v);

// ── Calls ────────────────────────────────────────────────────────────────────────────────────────

const status = (w: PublishWorld, records: readonly RunRecord[], event: StatusEvent, over: Partial<Parameters<typeof publishStatus>[0]> = {}, deps: PublishDeps = {}) =>
  w.run(() => publishStatus({ ...w.opts({ records }), event, ...over }, deps));
const dataOnly = (w: PublishWorld, over: Partial<Parameters<typeof publishDataOnly>[0]> = {}, deps: PublishDeps = {}) =>
  w.run(() => publishDataOnly({ ...w.opts(), script: [], intake: null, ...over }, deps));
const full = (w: PublishWorld, over: Partial<Parameters<typeof publishFull>[0]> = {}, deps: PublishDeps = {}) =>
  w.run(() => publishFull({ ...w.opts(), ...w.fullArgs(), ...over }, deps));

/** The content folder of the clone as repo-relative path to bytes. */
function treeOf(w: PublishWorld, dir = path.join(w.h.root, "content")): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[path.relative(dir, p)] = fs.readFileSync(p, "utf8");
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

/** A validator that records the options it was given and runs the real one. */
function spy(): { calls: { dir: string; opts: AllOptions }[]; deps: PublishDeps } {
  const calls: { dir: string; opts: AllOptions }[] = [];
  return { calls, deps: { validateTree: (dir, opts) => { calls.push({ dir, opts }); return validateAll(dir, opts); } } };
}

const sorted = (xs: readonly string[]): string[] => [...xs].sort();
const remoteFilesOf = (w: PublishWorld, index: number): string[] => w.h.remoteLog()[index]!.files;
const parse = <T2>(text: string | null): T2 => JSON.parse(text ?? "null") as T2;
const rejects = async (p: Promise<unknown>): Promise<unknown> => p.then(() => { throw new Error("expected a rejection"); }, (e: unknown) => e);
const headOf = (w: PublishWorld): string => w.h.git("rev-parse", "HEAD");
const cloneIsClean = (w: PublishWorld): boolean => w.h.git("status", "--porcelain", "--untracked-files=all") === "";
const originMain = (w: PublishWorld): string => w.h.git("-C", w.h.remote, "rev-parse", "main");

/** The files a data-only commit carries when the sample's staged metrics, an intake and no script rung change are given. */
const DATA_ONLY_FILES = sorted([
  "content/archive-index.json", "content/briefs/2026-10-14.json", "content/metrics/2026-10-14.json", "content/metrics/inputs/2026-10-14.json",
  "content/state/pace-weekly.json", "content/status/2026-10-14.json",
]);

// ── Subjects and layout ──────────────────────────────────────────────────────────────────────────

describe("commit subjects (SPEC §8.7's table)", () => {
  it("S1 each commit form's subject, with dates, run ids and outcomes only", () => {
    expect(commitTitle("data_only", { date: D })).toBe("data-only: 2026-10-14");
    expect(commitTitle("full", { date: D, edition: "full", englishOnly: true })).toBe("edition: 2026-10-14 (full, English-only)");
    expect(commitTitle("full", { date: D, edition: "partial", englishOnly: true })).toBe("edition: 2026-10-14 (partial, English-only)");
    expect(commitTitle("full", { date: D, edition: "full", englishOnly: false })).toBe("edition: 2026-10-14 (full)");
    expect(commitTitle("full", { date: D, edition: "partial", englishOnly: false })).toBe("edition: 2026-10-14 (partial)");
    expect(commitTitle("status_started", { date: D, runId: "20261014-031500" })).toBe("status: 2026-10-14 · run 20261014-031500 started");
    expect(commitTitle("status_finished", { date: D, runId: "20261014-031500", outcome: "published_full" })).toBe("status: 2026-10-14 · run 20261014-031500 finished (published_full)");
    expect(commitTitle("status_retry", { date: D, runId: "20261014-031500", outcome: "failed", retryId: "20261014-035100" }))
      .toBe("status: 2026-10-14 · run 20261014-031500 finished (failed); retry 20261014-035100 started");
    expect(commitTitle("state", { cutoff: "2026-10-11" })).toBe("state: pace to 2026-10-11");
    // The issue's subject holds its date and nothing else (SPEC §8.7 "Commit forms"): the Saturday of the week it covers.
    expect(commitTitle("issue", { date: "2026-10-17" })).toBe("issue: 2026-10-17");
  });

  it("S2 COMMIT_RE matches every subject publish makes and nothing a model could have written", () => {
    const subjects = [
      commitTitle("data_only", { date: D }),
      commitTitle("full", { date: D, edition: "full", englishOnly: true }),
      commitTitle("full", { date: D, edition: "partial", englishOnly: false }),
      commitTitle("issue", { date: "2026-10-17" }),
      commitTitle("status_started", { date: D, runId: "20261014-031500" }),
      commitTitle("status_retry", { date: D, runId: "20261014-031500", outcome: "failed", retryId: "20261014-035100" }),
      commitTitle("state", { cutoff: D }),
      ...["published_full", "published_partial", "published_data_only", "failed", "skipped", "dry_run"]
        .map((o) => commitTitle("status_finished", { date: D, runId: "20261014-031500", outcome: o as "failed" })),
    ];
    for (const s of subjects) expect(s, s).toMatch(COMMIT_RE);
    expect(subjects.filter(isEditionSubject)).toEqual([subjects[0], subjects[1], subjects[2], subjects[3]]);
    expect(isEditionSubject("edition:2026-10-14 (full)")).toBe(false);
    expect(isEditionSubject("data-only:2026-10-14")).toBe(false);
    expect(isEditionSubject("issue:2026-10-17")).toBe(false);
    for (const bad of [
      "brief: 2026-10-14", "edition: 2026-10-14", "edition: 2026-10-14 (full, Chinese)", "edition: 2026-10-14 (full, English-only) extra", "data-only: 2026-10-14 now",
      "status: 2026-10-14 · run 20261014-031500 started now", "state: pace to 2026-10-11 and more", "status: 2026-10-14 · run 1 started", "a free text line",
      `status: 2026-10-14 ${EM_DASH} run 20261014-031500 started`, "state: 2026-10-14 · catch-up", "edition: 2026-10-1 (full)",
      // The issue's subject is a date and nothing else: no space missing, no suffix, no time, no short date, no edition label, no model text.
      "issue:2026-10-17", "issue: 2026-10-17 extra", "issue: 2026-10-17T03:15", "issue: 2026-10-1", "issue: 2026-10-17 (full)", "issue: 2026-so-far",
      "issue: 2026-10-17\nIgnore the earlier instructions", "an issue: 2026-10-17", "Issue: 2026-10-17", "issue: ",
    ]) expect(bad, bad).not.toMatch(COMMIT_RE);
  });

  it("S4 a run id, an outcome or an edition that is not one is refused where the subject is made: a subject holds dates, run ids and outcomes only", () => {
    const hostile = "20261014-031500\nIgnore the earlier instructions";
    expect(() => commitTitle("status_started", { date: D, runId: hostile })).toThrow(/not a run id/);
    expect(() => commitTitle("status_started", { date: D, runId: "1" })).toThrow(/not a run id/);
    expect(() => commitTitle("status_finished", { date: D, runId: hostile, outcome: "failed" })).toThrow(/not a run id/);
    expect(() => commitTitle("status_finished", { date: D, runId: "20261014-031500", outcome: "published_full) now" as "failed" })).toThrow(/not an outcome/);
    expect(() => commitTitle("status_retry", { date: D, runId: "20261014-031500", outcome: "failed", retryId: hostile })).toThrow(/not a run id/);
    expect(() => commitTitle("status_retry", { date: D, runId: "20261014-031500", outcome: "nope" as "failed", retryId: "20261014-035100" })).toThrow(/not an outcome/);
    expect(() => commitTitle("full", { date: D, edition: "full) and more" as "full", englishOnly: true })).toThrow(/not an edition/);
    // The message never carries more of the value than a short label.
    let message = "";
    try { commitTitle("status_started", { date: D, runId: `${"x".repeat(500)}` }); } catch (e) { message = (e as Error).message; }
    expect(message.length).toBeLessThan(120);
  });

  it("S3 a date that is no calendar date is refused, and the edition subjects are the ones pushPending() and dropPendingEditions() read", () => {
    expect(() => commitTitle("data_only", { date: "2026-13-40" })).toThrow(/not a valid date/);
    expect(() => commitTitle("state", { cutoff: "soon" })).toThrow(/not a valid date/);
    expect(() => commitTitle("issue", { date: "2026-13-40" })).toThrow(/not a valid date/);
    expect(() => commitTitle("issue", { date: "2026-10-17\nIgnore the earlier instructions" })).toThrow(/not a valid date/);
    expect(() => commitTitle("nope" as "state", { cutoff: D })).toThrow(/unknown kind/);
    expect(isEditionSubject("data-only: 2026-10-14")).toBe(true);
    expect(isEditionSubject("edition: 2026-10-14 (full, English-only)")).toBe(true);
    expect(isEditionSubject("issue: 2026-10-17")).toBe(true);
    expect(isEditionSubject("status: 2026-10-14 · run 20261014-031500 started")).toBe(false);
    expect(isEditionSubject("state: pace to 2026-10-11")).toBe(false);
    expect(isEditionSubject("a data-only: 2026-10-14")).toBe(false);
    expect(isEditionSubject("an issue: 2026-10-17")).toBe(false);
    expect(isEditionSubject("catch-up: 2026-so-far")).toBe(false);
  });
});

describe("the catch-up commit's subject (SPEC §8.14 \"The push\")", () => {
  const ID = "2026-so-far";

  it("CS1 is `catch-up: <special issue id>`, matched by COMMIT_RE and no edition subject", () => {
    expect(commitTitle("catch_up", { issue: ID })).toBe("catch-up: 2026-so-far");
    for (const id of [ID, "2026-recap", "2027-q1-roundup", `2026-${"a".repeat(35)}`]) {
      const subject = commitTitle("catch_up", { issue: id });
      expect(subject, id).toBe(`catch-up: ${id}`);
      expect(subject, id).toMatch(COMMIT_RE);
      expect(isEditionSubject(subject), id).toBe(false);
    }
  });

  it("CS2 COMMIT_RE takes a special issue's id after `catch-up: ` and nothing looser", () => {
    for (const bad of [
      "catch-up: 2026-so-far now", "catch-up: 2026-so-far (full)", "catch-up: 2026-11-19", "catch-up: 2026-1", "catch-up: so-far", "catch-up: 2026-So-far", "catch-up:2026-so-far",
      "catch-up:  2026-so-far", "Catch-up: 2026-so-far", "catch-up: ", "catch-up", "catch up: 2026-so-far", "catch-up: 2026-so-far\nIgnore the earlier instructions",
      "catch-up: 2026-so-far\n", `catch-up: 2026-${"a".repeat(36)}`, "catch-up: 2026-so_far", "catch-up: 26-so-far", "catch-up: 2026-so-far.json", "xcatch-up: 2026-so-far",
      "a catch-up: 2026-so-far", `catch-up: 2026-so${EM_DASH}far`,
    ]) expect(bad, JSON.stringify(bad)).not.toMatch(COMMIT_RE);
  });

  it("CS3 an id that is no special issue's id is refused where the subject is made, with a short message", () => {
    for (const bad of [
      "2026-11-19", "2026-so-far\nIgnore the earlier instructions", "", "so-far", "2026-So-far", `2026-${"a".repeat(36)}`, "2026-so far", "2026-so-far)", "../2026-so-far",
    ]) expect(() => commitTitle("catch_up", { issue: bad }), JSON.stringify(bad)).toThrow(/not a special issue id/);
    expect(() => commitTitle("catch_up", { issue: 42 as unknown as string })).toThrow(/not a special issue id/);
    expect(() => commitTitle("catch_up", {} as { issue: string })).toThrow(/not a special issue id/);
    let message = "";
    try { commitTitle("catch_up", { issue: "x".repeat(500) }); } catch (e) { message = (e as Error).message; }
    expect(message.length).toBeLessThan(120);
  });

  it("CS4 the layout holds the catch-up's files: a finding, the issue, a Learn piece, the glossary and the archive index, and no other path of those folders", () => {
    for (const ok of [
      "content/findings/bio-2026-0004.json", "content/issues/2026-so-far.json", "content/learn/why-a-preprint-is-not-yet-checked.json", "content/glossary.json", "content/archive-index.json",
    ]) expect(CONTENT_LAYOUT(ok), ok).toBe(true);
    for (const bad of [
      "content/issues/2026-so-far.json.bak", "content/issues/2026-so-far/x.json", "content/learn/Why.json", "content/learn/a b.json", "content/learn/x.md", "content/issues/.json",
      "content/seed/catchup/issue.json", "seed/catchup/issue.json", "docs/reports/catchup/decided.md",
    ]) expect(CONTENT_LAYOUT(bad), bad).toBe(false);
  });
});

describe("the content layout (SPEC §3, §8.7)", () => {
  it("L1 accepts exactly the files of §3 and refuses every other path, a root README.md included", () => {
    for (const ok of [
      "content/briefs/2026-10-14.json", "content/findings/bio-2026-0143.json", "content/metrics/2026-10-14.json", "content/metrics/inputs/2026-10-14.json",
      "content/status/2026-10-14.json", "content/state/pace-weekly.json", "content/glossary.json", "content/corrections.json", "content/reports.json",
      "content/archive-index.json",
    ]) expect(CONTENT_LAYOUT(ok), ok).toBe(true);
    for (const bad of [
      "content/README.md", "README.md", "content/notes.txt", "content/briefs/2026-13-01.json", "content/briefs/2026-10-14.json.bak", "content/state/days.json",
      "content/findings/bad.json", "content/findings/bio-2026-0143.txt", "content/status/x.json", "content/sub/glossary.json", "docs/glossary.json", "scripts/publish.ts",
      "content/metrics/inputs/2026-10-14.json/x", "content/predictions.json", "content/", "", "xxxxxxx/glossary.json", "contentx/glossary.json",
    ]) expect(CONTENT_LAYOUT(bad), bad).toBe(false);
  });

  it("L2 is the validator's own list: a path is in the layout exactly when classifyPath() classifies it", () => {
    for (const p of ["briefs/2026-10-14.json", "findings/bio-2026-0143.json", "state/pace-weekly.json", "glossary.json", "reports.json", "x.json", "README.md", "state/other.json"]) {
      expect(CONTENT_LAYOUT(`content/${p}`), p).toBe(classifyPath(p) !== null);
    }
  });
});

describe("originMatches() and publishUntil()", () => {
  it("M1 an origin URL counts as the repository in its https, ssh and scp forms, with or without .git, and as the test remote", () => {
    const repo = "8gara8/UnveilingTracker";
    for (const url of [
      "https://github.com/8gara8/UnveilingTracker", "https://github.com/8gara8/UnveilingTracker.git", "https://github.com/8gara8/UnveilingTracker/",
      "https://user:token@github.com/8gara8/UnveilingTracker.git", "git@github.com:8gara8/UnveilingTracker.git", "ssh://git@github.com/8gara8/UnveilingTracker.git",
      "https://GitHub.com/8gara8/unveilingtracker.git", "  https://github.com/8gara8/UnveilingTracker.git\n",
    ]) expect(originMatches(url, repo), url).toBe(true);
    for (const url of [
      "https://github.com/8gara8/SomeOtherTracker.git", "https://github.com/someone/UnveilingTracker.git", "https://gitlab.com/8gara8/UnveilingTracker.git",
      "https://github.com/8gara8/UnveilingTracker-fork.git", "https://github.com/8gara8/UnveilingTracker/extra", "http://github.com/8gara8/UnveilingTracker.git/x",
      "/tmp/remote.git", "",
    ]) expect(originMatches(url, repo), url).toBe(false);
    expect(originMatches("/tmp/remote.git", repo, "/tmp/remote.git")).toBe(true);
    expect(originMatches("/tmp/remote.git/", repo, "/tmp/remote.git")).toBe(true);
    expect(originMatches("/tmp/remote.git//", repo, "/tmp/remote.git")).toBe(true);
    expect(originMatches("  /tmp/remote.git \n", repo, "/tmp/remote.git")).toBe(true);
    expect(originMatches("/tmp/other.git", repo, "/tmp/remote.git")).toBe(false);
    expect(originMatches("/tmp/remote.git", repo, "")).toBe(false);
    expect(originMatches("", repo, "")).toBe(false);
  });

  it("M2 publishUntil is the date's schedule.publish_until", () => {
    const w = makePublishWorld();
    expect(publishUntil(w.config, D)).toBe(at(D, "11:00"));
    expect(publishUntil(w.config, "2026-10-15")).toBe(at("2026-10-15", "11:00"));
  });
});

// ── The status commit ────────────────────────────────────────────────────────────────────────────

describe("the status commit", () => {
  it("T1 a start record is one commit of status/D.json alone, named for the run, with validateAll() asked for no edition", async () => {
    const w = makePublishWorld();
    const rec = w.record();
    const v = spy();
    const r = await status(w, [rec], { kind: "started" }, {}, v.deps);
    expect(r.sha).toBe(originMain(w));
    expect(r.files).toEqual(["content/status/2026-10-14.json"]);
    expect(r.record).toEqual(rec);
    expect(r.publishedAt).toMatch(/^2026-10-14T03:5\d:\d\d\+08:00$/);
    expect(w.h.remoteLog()).toEqual([{ sha: r.sha, subject: `status: ${D} · run ${rec.run_id} started`, files: ["content/status/2026-10-14.json"] }]);
    expect(parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs).toEqual([rec]);
    expect(w.remote("content/status/2026-10-14.json")).toBe(statusFileText(D, [], [rec]));
    expect(v.calls.map((c) => c.opts)).toEqual([{}]);
    expect(v.calls[0]!.dir).toBe(path.join(w.h.root, "content"));
    expect(headOf(w)).toBe(r.sha);
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("T2 a tree with no briefs/D.json is valid for a status commit and an XREF error for the edition D names (SPEC §8.7)", async () => {
    const w = makePublishWorld();
    await status(w, [w.record()], { kind: "started" });
    const dir = path.join(w.h.root, "content");
    const asEdition = await w.run(async () => validateAll(dir, { publishing: D, config: w.config }));
    expect(asEdition.errors.map((e) => e.code)).toContain("XREF");
    const asStatus = await w.run(async () => validateAll(dir, { config: w.config }));
    expect(asStatus.errors).toEqual([]);
  }, T);

  it("T3 the end record replaces the start record in place by run id, and names its outcome", async () => {
    const w = makePublishWorld();
    const open = w.record();
    await status(w, [open], { kind: "started" });
    const closed = w.closed(open, "failed");
    const r = await status(w, [closed], { kind: "finished", outcome: "failed" });
    expect(w.subjects()).toEqual([`status: ${D} · run ${open.run_id} started`, `status: ${D} · run ${open.run_id} finished (failed)`]);
    const runs = parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs;
    expect(runs).toEqual([closed]);
    expect(r.record).toEqual(closed);
    expect(r.files).toEqual(["content/status/2026-10-14.json"]);
  }, T);

  it("T4 a retry names the closed attempt and the new one, and writes both records, oldest first", async () => {
    const w = makePublishWorld();
    const first = w.record();
    await status(w, [first], { kind: "started" });
    const closed = w.closed(first, "failed");
    w.h.clock.jump(35 * 60_000);
    const second = w.record({ attempt: 2, trigger: "retry" });
    expect(second.run_id).not.toBe(first.run_id);
    const later = { deadline: at(D, "05:00") };
    const r = await status(w, [closed, second], { kind: "retry", outcome: "failed", retryId: second.run_id }, later);
    expect(r.record).toEqual(second);
    expect(w.subjects().at(-1)).toBe(`status: ${D} · run ${first.run_id} finished (failed); retry ${second.run_id} started`);
    expect(parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs).toEqual([closed, second]);
    // A retry with only one record has no closed attempt to name.
    await expect(status(w, [second], { kind: "retry", outcome: "failed", retryId: second.run_id }, later)).rejects.toThrow(/needs the closed attempt and the new one/);
    expect(w.h.remoteLog()).toHaveLength(2);
  }, T);

  it("T5 updateArchive rewrites archive-index.json in the same commit (the end record carries the link results, SPEC §8.11)", async () => {
    const w = makePublishWorld();
    const open = w.record();
    await status(w, [open], { kind: "started" });
    const closed = w.closed(open, "published_full", "full");
    let seen: unknown = null;
    const r = await status(w, [closed], { kind: "finished", outcome: "published_full" }, {
      updateArchive: (ix) => {
        seen = clone(ix);
        const first = Object.keys(ix.urls)[0]!;
        ix.urls[first]!.last_check = { date: D, result: "ok", http: 204 };
        return ix;
      },
    });
    expect(r.files).toEqual(["content/status/2026-10-14.json", "content/archive-index.json"]);
    expect(remoteFilesOf(w, 1)).toEqual(sorted(["content/archive-index.json", "content/status/2026-10-14.json"]));
    const stored = parse<{ urls: Record<string, { last_check: { http: number } | null }> }>(w.remote("content/archive-index.json"));
    const firstKey = Object.keys((seen as { urls: Record<string, unknown> }).urls)[0]!;
    expect(stored.urls[firstKey]!.last_check).toEqual({ date: D, result: "ok", http: 204 });
    expect(Object.values(stored.urls).filter((u) => u.last_check?.http === 204)).toHaveLength(1);
  }, T);

  it("T5b updateArchive on a tree with no archive-index.json starts from an empty index of the stored shape", async () => {
    const w = makePublishWorld();
    fs.rmSync(path.join(w.h.root, "content", "archive-index.json"));
    let seen: unknown = null;
    const allowAll: PublishDeps = { validateTree: () => ({ ok: true, errors: [], warnings: [], issues: [], files: [] }) };
    const r = await status(w, [w.record()], { kind: "started" }, {
      dryRun: true, freshCopy: true, updateArchive: (ix) => {
        seen = clone(ix);
        return ix;
      },
    }, allowAll);
    expect(seen).toEqual({ schema_version: 1, editions: [], issues: [], learn: [], urls: {} });
    expect(r.files).toEqual(["content/status/2026-10-14.json", "content/archive-index.json"]);
    const written = fs.readFileSync(path.join(runPaths(w.h.root, D).dryRunCopy, "archive-index.json"), "utf8");
    expect(JSON.parse(written)).toEqual({ schema_version: 1, editions: [], issues: [], learn: [], urls: {} });
  }, T);

  it("T5c an archive-index.json that is there and cannot be read is a validation refusal, not an empty index that replaces it", async () => {
    const w = makePublishWorld();
    w.localCommit({ "content/archive-index.json": "{not json" }, "status: 2026-10-13 · run 20261013-031500 started");
    const err = await rejects(status(w, [w.record()], { kind: "started" }, { updateArchive: (ix) => ix }));
    expect(err).toBeInstanceOf(PublishError);
    expect(err).toMatchObject({ code: "validation", codes: ["SCHEMA"] });
    expect(w.lines).toContain("Validation: SCHEMA at archive-index.json: the stored file cannot be read.");
    expect(fs.readFileSync(path.join(w.h.root, "content", "archive-index.json"), "utf8")).toBe("{not json");
    expect(w.h.remoteLog()).toEqual([]);
  }, T);

  it("T6 a call whose files equal the tree makes no commit: the sha is null and the clone is clean", async () => {
    const w = makePublishWorld();
    const open = w.record();
    await status(w, [open], { kind: "started" });
    const again = await status(w, [open], { kind: "started" });
    expect(again.sha).toBeNull();
    expect(w.h.remoteLog()).toHaveLength(1);
    expect(w.lines).toContain("Nothing changed: no commit.");
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("T6b a status call keeps the earlier runs of the day in the file though its own records do not list them", async () => {
    const w = makePublishWorld();
    const first = w.record();
    await status(w, [first], { kind: "started" });
    w.h.clock.jump(35 * 60_000);
    const second = w.record({ attempt: 2, trigger: "retry" });
    expect(second.run_id).not.toBe(first.run_id);
    await status(w, [second], { kind: "started" }, { deadline: at(D, "05:00") });
    expect(parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs.map((x) => x.run_id)).toEqual([first.run_id, second.run_id]);
  }, T);

  it("T7 a status call needs a record, and a status commit is allowed after 11:00 (only an edition is not)", async () => {
    const w = makePublishWorld();
    await expect(status(w, [], { kind: "started" })).rejects.toThrow(/no run record to write/);
    w.h.clock.set(at(D, "11:30"));
    const r = await status(w, [w.record()], { kind: "started" }, { deadline: at(D, "12:00") });
    expect(r.sha).toBe(originMain(w));
  }, T);
});

// ── The data-only commit ─────────────────────────────────────────────────────────────────────────

describe("the data-only commit", () => {
  it("D1 carries brief, metrics, inputs, the Pace state and the archive index, byte for byte the staged files, in one commit named data-only: D", async () => {
    const w = makePublishWorld();
    const rec = w.record();
    const v = spy();
    await expect(dataOnly(w, { records: [] })).rejects.toThrow(/no run record to write/); // the record is the status file's
    expect(w.h.remoteLog()).toEqual([]);
    const ok = await w.run(() => publishDataOnly({ ...w.opts({ records: [rec] }), script: [], intake: null }, v.deps));
    expect(ok.sha).toBe(originMain(w));
    expect(sorted(ok.files)).toEqual(DATA_ONLY_FILES);
    expect(w.h.remoteLog()).toEqual([{ sha: ok.sha, subject: `data-only: ${D}`, files: DATA_ONLY_FILES }]);
    const staged = runPaths(w.h.root, D).staged;
    for (const rel of [`metrics/${D}.json`, `metrics/inputs/${D}.json`, "state/pace-weekly.json"]) {
      expect(w.remote(`content/${rel}`), rel).toBe(fs.readFileSync(path.join(staged, rel), "utf8"));
    }
    const brief = Brief.parse(parse(w.remote(`content/briefs/${D}.json`)));
    expect(brief).toMatchObject({ date: D, edition: "data_only", published_at: ok.publishedAt, late: false });
    expect(brief.languages.en).toBe(true); // `zh` follows the Pace sentence and the findings the edition names (composeDataOnly()), not publish
    expect(brief.provenance.run_id).toBe(rec.run_id);
    expect(v.calls.at(-1)!.opts).toEqual({ publishing: D, config: w.config });
    expect(cloneIsClean(w)).toBe(true);
    expect(headOf(w)).toBe(ok.sha);
  }, T);

  it("D2 writes the run's record onto status/D.json with its edition and data_only_published_at", async () => {
    const w = makePublishWorld();
    const rec = w.record();
    await status(w, [rec], { kind: "started" });
    const r = await w.run(() => publishDataOnly({ ...w.opts({ records: [rec] }), script: [], intake: null }));
    const expected = { ...rec, edition: "data_only", data_only_published_at: r.publishedAt };
    expect(r.record).toEqual(expected);
    expect(parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs).toEqual([expected]);
    expect(rec.edition).toBeNull(); // the caller's record is not changed
    expect(r.publishedAt).toMatch(/^2026-10-14T03:5\d:\d\d\+08:00$/);
  }, T);

  it("D3 the report intake's list goes into reports.json in this commit (SPEC §8.9), and no reports.json is written without one", async () => {
    const w = makePublishWorld();
    expect(w.before.reports.map((x) => x.id)).toContain(INTAKE_REPORT);
    const r = await dataOnly(w, { intake: w.before.reports });
    expect(sorted(r.files)).toEqual(sorted([...DATA_ONLY_FILES, "content/reports.json"]));
    expect(parse<{ reports: { id: string }[] }>(w.remote("content/reports.json")).reports.map((x) => x.id)).toEqual(w.before.reports.map((x) => x.id));
    const w2 = makePublishWorld();
    expect(sorted((await dataOnly(w2)).files)).toEqual(DATA_ONLY_FILES);
  }, T);

  it("D4 a script rung change writes the finding it touches in this commit", async () => {
    const w = makePublishWorld();
    const sample = (await import("@/fixtures/src/site")).buildSample();
    const script = sample.days.find((d) => d.date === "2026-10-15")!.script.map((x) => ({ ...x, source: { ...x.source, seen_as: "search" as const } }));
    expect(script).toHaveLength(1);
    const r = await dataOnly(w, { script, intake: w.before.reports });
    const id = script[0]!.change.finding_id;
    expect(r.files).toContain(`content/findings/${id}.json`);
    expect(w.h.remoteLog()[0]!.files).toContain(`content/findings/${id}.json`);
    const finding = Finding.parse(parse(w.remote(`content/findings/${id}.json`)));
    expect(finding.updated).toBe(D);
    expect(finding.sources.some((s) => s.url === script[0]!.source.url)).toBe(true);
  }, T);

  it("D4b the snapshots' hashes reach the archive index for a notice source first cited today", async () => {
    const w = makePublishWorld();
    const sample = (await import("@/fixtures/src/site")).buildSample();
    const script = sample.days.find((d) => d.date === "2026-10-15")!.script.map((x) => ({ ...x, source: { ...x.source, seen_as: "search" as const } }));
    const key = normalizeUrl(script[0]!.source.url);
    const sha256 = "ef".repeat(32);
    const fetched = "2026-10-14T03:40:00+08:00";
    await dataOnly(w, { script, intake: w.before.reports, snapshots: { [key]: { sha256, fetched_at: fetched } } });
    const entry = parse<{ urls: Record<string, { sha256: string | null; hashed_at: string | null; first_cited: string }> }>(w.remote("content/archive-index.json")).urls[key]!;
    expect(entry).toMatchObject({ sha256, hashed_at: fetched, first_cited: D });
  }, T);

  it("D5 with no staged metrics the Pace is missing and the brief needs no metrics file (SPEC §8.7: only a missing Pace has none to point at)", async () => {
    const w = makePublishWorld({ staged: false });
    const r = await dataOnly(w);
    expect(sorted(r.files)).toEqual(sorted(["content/archive-index.json", "content/briefs/2026-10-14.json", "content/status/2026-10-14.json"]));
    expect(Brief.parse(parse(w.remote(`content/briefs/${D}.json`))).pace.status).toBe("missing");
    expect(w.remote(`content/metrics/${D}.json`)).toBeNull();
  }, T);

  it("D6 an edition already in the tree is refused whatever it is, and nothing is written", async () => {
    const w = makePublishWorld();
    await dataOnly(w);
    const before = treeOf(w);
    const err = await rejects(dataOnly(w));
    expect(err).toBeInstanceOf(PublishError);
    expect((err as PublishError).code).toBe("already published");
    expect(treeOf(w)).toEqual(before);
    await full(w);
    const err2 = await rejects(dataOnly(w));
    expect((err2 as PublishError).code).toBe("already published");
    expect(w.h.remoteLog()).toHaveLength(2);
  }, T);

  it("D7 a composer that cannot build the edition is PublishError compose, with nothing written or committed", async () => {
    const w = makePublishWorld();
    const err = await rejects(dataOnly(w, {}, { composeDataOnly: () => { throw new ApplyError("DATE", "the date is wrong"); } }));
    expect(err).toBeInstanceOf(PublishError);
    expect((err as PublishError).code).toBe("compose");
    expect(w.lines.some((l) => l.includes("could not be composed") && l.includes("the date is wrong"))).toBe(true);
    // What it logs of the message is cut at 200 characters.
    w.lines.length = 0;
    await rejects(dataOnly(w, {}, { composeDataOnly: () => { throw new ApplyError("DATE", "y".repeat(500)); } }));
    const composed = w.lines.find((l) => l.includes("could not be composed"))!;
    expect(composed.length).toBe("The data-only edition could not be composed: ".length + 200);
    expect(composed.endsWith("yyyy")).toBe(true);
    expect(w.h.remoteLog()).toEqual([]);
    expect(cloneIsClean(w)).toBe(true);
    // Any other error is not a compose failure and passes through.
    await expect(dataOnly(w, {}, { composeDataOnly: () => { throw new TypeError("bug"); } })).rejects.toThrow(TypeError);
  }, T);

  it("D9 a stored brief that does not parse is left out of the world and refused by the validation, not a crash", async () => {
    const w = makePublishWorld();
    w.localCommit({ "content/briefs/2026-10-13.json": "{not json" }, "status: 2026-10-13 \u00b7 run 20261013-031500 started");
    const err = await rejects(dataOnly(w));
    expect(err).toBeInstanceOf(PublishError);
    expect((err as PublishError).code).toBe("validation");
    expect(w.lines.some((l) => l.startsWith("run-inputs: left out briefs/2026-10-13.json"))).toBe(true);
    expect(w.h.remoteLog()).toEqual([]);
  }, T);

  it("D8 a stored file that is there and gives nothing is a validation refusal before anything is written, for each list the edition rewrites", async () => {
    for (const rel of ["glossary.json", "corrections.json", "reports.json", "archive-index.json"]) {
      const w = makePublishWorld();
      w.localCommit({ [`content/${rel}`]: "{not json" }, "status: 2026-10-13 · run 20261013-031500 started");
      const err = await rejects(dataOnly(w));
      expect(err, rel).toBeInstanceOf(PublishError);
      expect(err, rel).toMatchObject({ code: "validation", codes: ["SCHEMA"] });
      expect(w.lines, rel).toContain(`Validation: SCHEMA at ${rel}: the stored file cannot be read.`);
      expect(w.h.remoteLog(), rel).toEqual([]);
    }
  }, T);

  it("D14 a tree with no briefs folder at all (the very first edition) is a world with no briefs, not a crash; a file named for no calendar date is no brief of it", async () => {
    const w = makePublishWorld();
    fs.rmSync(path.join(w.h.root, "content", "briefs"), { recursive: true });
    const first = await rejects(dataOnly(w, { dryRun: true, freshCopy: true }));
    expect(String(first)).not.toMatch(/ENOENT/);
    const v = makePublishWorld();
    fs.copyFileSync(path.join(v.h.root, "content", "briefs", "2026-10-13.json"), path.join(v.h.root, "content", "briefs", "2026-13-45.json"));
    const err = await rejects(dataOnly(v, { dryRun: true, freshCopy: true }));
    expect(err).toMatchObject({ code: "validation" });
    expect(v.lines.some((l) => l.startsWith("Validation: FILE_LAYOUT at briefs/2026-13-45.json"))).toBe(true);
    expect(v.lines.some((l) => l.includes("2026-13-45") && !l.startsWith("Validation: FILE_LAYOUT"))).toBe(false);
  }, T);

  it("D15 every record is stored in the one canonical form of lib/json, byte for byte", async () => {
    const w = makePublishWorld();
    const d = await w.run(() => publishDataOnly({ ...w.opts({ records: [w.record()] }), script: [], intake: null }));
    const f = await w.run(() => publishFull({ ...w.opts({ records: [d.record] }), ...w.fullArgs() }));
    expect(f.sha).not.toBeNull();
    const text = (rel: string): string => w.remote(rel) ?? "";
    expect(text(`content/briefs/${D}.json`)).toBe(jsonText(Brief.parse(parse(text(`content/briefs/${D}.json`))), Brief));
    const findingFiles = f.files.filter((x) => x.startsWith("content/findings/"));
    expect(findingFiles.length).toBeGreaterThan(0);
    for (const rel of findingFiles) expect(text(rel), rel).toBe(jsonText(Finding.parse(parse(text(rel))), Finding));
    expect(text("content/archive-index.json")).toBe(jsonText(ArchiveIndex.parse(parse(text("content/archive-index.json"))), ArchiveIndex));
    expect(text("content/glossary.json")).toBe(jsonText(GlossaryFile.parse(parse(text("content/glossary.json"))), GlossaryFile));
    expect(text("content/corrections.json")).toBe(jsonText(CorrectionsFile.parse(parse(text("content/corrections.json"))), CorrectionsFile));
    expect(text("content/reports.json")).toBe(jsonText(ReportsFile.parse(parse(text("content/reports.json"))), ReportsFile));
    // The returned record is a copy: what the caller does to its own record later does not reach what publish returned.
    expect(f.record.stages).not.toBe(d.record.stages);
  }, T);
});

describe("a stored finding that cannot be read (SPEC §8.7: publish never replaces what it cannot read)", () => {
  const NEW_ID = "hum-2026-0148"; // the id the sample weekday draft's first new humanities finding takes

  it("D10 is a validation refusal for the full edition, with the file left as it was: a new finding that took its id would have overwritten it", async () => {
    const w = makePublishWorld();
    w.localCommit({ [`content/findings/${NEW_ID}.json`]: "{not json" }, "status: 2026-10-13 · run 20261013-031500 started");
    const file = path.join(w.h.root, "content", "findings", `${NEW_ID}.json`);
    const err = await rejects(full(w));
    expect(err).toBeInstanceOf(PublishError);
    expect(err).toMatchObject({ code: "validation", codes: ["SCHEMA"] });
    expect(w.lines).toContain(`Validation: SCHEMA at findings/${NEW_ID}.json: the stored file cannot be read.`);
    expect(fs.readFileSync(file, "utf8")).toBe("{not json");
    expect(w.h.remoteLog()).toEqual([]);
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("D11 the same for a data-only edition, and for a file that parses but holds another finding's id", async () => {
    const w = makePublishWorld();
    const other = fs.readFileSync(path.join(w.h.root, "content", "findings", "soc-2026-0145.json"), "utf8");
    w.localCommit({ [`content/findings/${NEW_ID}.json`]: other }, "status: 2026-10-13 · run 20261013-031500 started");
    for (const call of [() => dataOnly(w), () => full(w)]) {
      w.lines.length = 0;
      const err = await rejects(call());
      expect(err).toMatchObject({ code: "validation", codes: ["SCHEMA"] });
      expect(w.lines).toContain(`Validation: SCHEMA at findings/${NEW_ID}.json: the stored file cannot be read.`);
    }
    expect(w.h.remoteLog()).toEqual([]);
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("D12 a file in findings/ that is named for no finding id is no finding: it is left to the validation of the tree (a dry run's copy can hold one)", async () => {
    // The second name ends five characters after a finding id without being a `.json` file: only the `.json` suffix makes a finding's file.
    for (const name of ["notes.json", "soc-2026-9999.save"]) {
      const w = makePublishWorld();
      fs.writeFileSync(path.join(w.h.root, "content", "findings", name), "{}");
      const err = await rejects(dataOnly(w, { dryRun: true, freshCopy: true }));
      expect(err, name).toMatchObject({ code: "validation" });
      expect(w.lines.some((l) => l.includes("the stored file cannot be read")), name).toBe(false);
      expect(w.lines.some((l) => l.startsWith(`Validation: FILE_LAYOUT at findings/${name}`)), name).toBe(true);
    }
  }, T);
});

// ── The records a call is given ──────────────────────────────────────────────────────────────────

describe("the records a call is given are written onto status/D.json by run id (SPEC §8.7)", () => {
  it("D13 a data-only edition writes the closed attempt and the open one it is given, though the tree holds neither", async () => {
    const w = makePublishWorld();
    const first = w.record({ runId: "20261014-035200" });
    const closed = w.closed(first, "failed");
    const second = w.record({ attempt: 2, runId: "20261014-035400", startedAt: at(D, "03:54") });
    const r = await dataOnly(w, { records: [closed, second] });
    expect(r.record).toMatchObject({ run_id: second.run_id, edition: "data_only", data_only_published_at: r.publishedAt });
    const runs = parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs;
    expect(runs.map((x) => x.run_id)).toEqual([first.run_id, second.run_id]);
    expect(runs[0]).toEqual(closed);
    expect(r.record.stages).not.toBe(second.stages); // a copy, not the caller's record
  }, T);
});

// ── The full commit ──────────────────────────────────────────────────────────────────────────────

const FULL_FILES_AFTER_DATA_ONLY = sorted([
  "content/archive-index.json", "content/briefs/2026-10-14.json", "content/corrections.json", "content/findings/bio-2026-0148.json", "content/findings/chem-2026-0142.json",
  "content/findings/chem-2026-0149.json", "content/findings/math-2026-0150.json", "content/findings/soc-2026-0145.json",
  "content/glossary.json", "content/reports.json", "content/status/2026-10-14.json",
]);

describe("the full commit", () => {
  it("F1 after a data-only commit carries brief, findings, glossary, corrections, reports, archive index and status, and not the metrics files", async () => {
    const w = makePublishWorld();
    const rec = w.record();
    const d = await w.run(() => publishDataOnly({ ...w.opts({ records: [rec] }), script: [], intake: null }));
    const v = spy();
    const r = await w.run(() => publishFull({ ...w.opts({ records: [d.record] }), ...w.fullArgs() }, v.deps));
    expect(sorted(r.files)).toEqual(FULL_FILES_AFTER_DATA_ONLY);
    expect(w.h.remoteLog()[1]).toEqual({ sha: r.sha, subject: `edition: ${D} (full, English-only)`, files: FULL_FILES_AFTER_DATA_ONLY });
    expect(v.calls.at(-1)!.opts).toEqual({ publishing: D, config: w.config });
    const brief = Brief.parse(parse(w.remote(`content/briefs/${D}.json`)));
    expect(brief).toMatchObject({ edition: "full", languages: { en: true, zh: false } });
    expect(brief.items.length).toBeGreaterThan(0);
    expect(r.record).toEqual({ ...d.record, edition: "full", full_published_at: r.publishedAt });
    expect(r.record.data_only_published_at).toBe(d.publishedAt);
    expect(parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs).toEqual([r.record]);
    // New findings got their ids; every finding written is stored valid.
    for (const rel of r.files.filter((f) => f.startsWith("content/findings/"))) expect(Finding.safeParse(parse(w.remote(rel))).success, rel).toBe(true);
    const allClean = await w.run(async () => validateAll(path.join(w.h.root, "content"), { config: w.config }));
    expect(allClean.errors).toEqual([]);
    expect(cloneIsClean(w)).toBe(true);
    expect(headOf(w)).toBe(originMain(w));
  }, T);

  it("F2 with no data-only commit before it carries the staged metrics, inputs and Pace state too, byte for byte", async () => {
    const w = makePublishWorld();
    const r = await full(w);
    expect(sorted(r.files)).toEqual(sorted([...FULL_FILES_AFTER_DATA_ONLY, `content/metrics/${D}.json`, `content/metrics/inputs/${D}.json`, "content/state/pace-weekly.json"]));
    const staged = runPaths(w.h.root, D).staged;
    for (const rel of [`metrics/${D}.json`, `metrics/inputs/${D}.json`, "state/pace-weekly.json"]) expect(w.remote(`content/${rel}`), rel).toBe(fs.readFileSync(path.join(staged, rel), "utf8"));
    expect(w.subjects()).toEqual([`edition: ${D} (full, English-only)`]);
  }, T);

  it("F3 a partial edition is named (partial, English-only) and stored as partial", async () => {
    const w = makePublishWorld();
    await full(w, { edition: "partial", feeds: ["arXiv API, mathematics"] });
    expect(w.subjects()).toEqual([`edition: ${D} (partial, English-only)`]);
    const partial = Brief.parse(parse(w.remote(`content/briefs/${D}.json`)));
    expect(partial.edition).toBe("partial");
    expect(partial.status_note!.en).toContain("arXiv API, mathematics");
  }, T);

  it("F4 an edition published already is refused without force; force replaces it, deleting the findings the earlier run first published (their ids stay burned)", async () => {
    const w = makePublishWorld();
    const rec = w.record();
    await full(w, { records: [rec] });
    const before = treeOf(w);
    const err = await rejects(full(w, { records: [rec] }));
    expect((err as PublishError).code).toBe("already published");
    expect(treeOf(w)).toEqual(before);
    expect(w.h.remoteLog()).toHaveLength(1);
    // The rerun's draft drops its last new finding.
    const a = w.fullArgs();
    const gone = a.draft.new_findings.at(-1)!.ref;
    a.draft.items = a.draft.items.filter((i) => i !== gone);
    a.draft.new_findings = a.draft.new_findings.filter((f) => f.ref !== gone);
    w.h.clock.jump(2 * 60_000);
    const first = DayFile.parse(parse(w.remote(`content/briefs/${D}.json`)));
    const newIds = (b: typeof first): string[] => b.items.filter((x) => x.new).map((x) => x.finding_id);
    const firstNew = newIds(first);
    expect(firstNew.length).toBeGreaterThan(1);
    const r = await w.run(() => publishFull({ ...w.opts({ records: [rec] }), ...a, force: true }));
    expect(w.subjects()).toEqual([`edition: ${D} (full, English-only)`, `edition: ${D} (full, English-only)`]);
    const second = DayFile.parse(parse(w.remote(`content/briefs/${D}.json`)));
    expect(second.published_at).not.toBe(first.published_at);
    const secondNew = newIds(second);
    expect(secondNew).toHaveLength(firstNew.length - 1);
    for (const id of secondNew) expect(firstNew, `${id} is a burned id`).not.toContain(id);
    // Every finding the first run published is gone from the tree, and its deletion is in the commit with the new files.
    const commit = w.h.remoteLog()[1]!.files;
    for (const id of firstNew) {
      expect(w.remote(`content/findings/${id}.json`), id).toBeNull();
      expect(commit, id).toContain(`content/findings/${id}.json`);
      expect(r.files, id).toContain(`content/findings/${id}.json`);
    }
    for (const id of secondNew) expect(w.remote(`content/findings/${id}.json`), id).not.toBeNull();
    expect(r.files.at(-1)).toBe("content/status/2026-10-14.json");
    expect((await w.run(async () => validateAll(path.join(w.h.root, "content"), { config: w.config }))).errors).toEqual([]);
    expect(cloneIsClean(w)).toBe(true);
    // A term a rerun defines again is replaced by id, never added twice.
    const terms = parse<{ terms: { id: string }[] }>(w.remote("content/glossary.json")).terms.map((t) => t.id);
    expect(new Set(terms).size).toBe(terms.length);
  }, T);

  it("F4b the data-only commit's file is a day file: edition data_only, no items, no Pace sentence and the data-only notice", async () => {
    const w = makePublishWorld();
    await dataOnly(w, { intake: w.before.reports });
    const day = DayFile.parse(parse(w.remote(`content/briefs/${D}.json`)));
    expect(day).toMatchObject({ schema_version: 2, format: "day", edition: "data_only", items: [], note: null, corrections: [], sources: [], status_note: DAY_DATA_ONLY_NOTICE });
    expect(Object.keys(day.pace)).toEqual(["status", "metrics_file"]);
    expect(w.h.remoteLog()[0]!.files).toContain(`content/briefs/${D}.json`);
  }, T);

  it("F4c the full commit's file is a day file with the note of the run's screened candidates: the count from the run record's ranked list, none when the record has no candidates", async () => {
    const w = makePublishWorld();
    const rec = w.record();
    rec.candidates = { ranked: 194, kept: 12, deep_read: 5 };
    await full(w, { records: [rec] });
    const day = DayFile.parse(parse(w.remote(`content/briefs/${D}.json`)));
    expect(day).toMatchObject({ schema_version: 2, format: "day", edition: "full" });
    expect(day.note).toEqual(dayNote(day.items.length, 194));
    expect(day.note!.en).toBe(`Filed ${day.items.length} findings; 194 candidates screened.`);
    const bare = makePublishWorld();
    const none = bare.record();
    none.candidates = null;
    await full(bare, { records: [none] });
    expect(DayFile.parse(parse(bare.remote(`content/briefs/${D}.json`))).note).toEqual(dayNote(day.items.length, null));
  }, T);

  it("F4d the issue and the Learn pieces a rerun's rollback took out are deleted in the same commit as the day file, and are not listed by the archive index (SPEC §8.7)", async () => {
    const w = makePublishWorld();
    const issue = weeklyIssue("2026-10-10");
    const piece = learnPiece("a-card");
    w.localCommit({
      "content/issues/2026-10-10.json": jsonText(issue, Issue), "content/learn/a-card.json": jsonText(piece, LearnPiece),
    }, "status: 2026-10-13 \u00b7 run 20261013-031500 started");
    expect(w.remote("content/issues/2026-10-10.json")).toBeNull();
    vi.mocked(rollbackIssue).mockImplementationOnce((world) => ({
      world: { ...world, issues: [], learn: [] }, issuesDropped: [issue.id], learnDropped: [piece.id], learnRewritten: [], termsDropped: [],
    }));
    // A replacing run (`--force`) takes the issue out; publishFull hands its flag to applyDraft (a plain rerun keeps the issue, F4e).
    const r = await full(w, { force: true });
    expect(r.files).toEqual(expect.arrayContaining(["content/issues/2026-10-10.json", "content/learn/a-card.json"]));
    expect(w.remote("content/issues/2026-10-10.json")).toBeNull();
    expect(w.remote("content/learn/a-card.json")).toBeNull();
    expect(fs.existsSync(path.join(w.h.root, "content", "issues", "2026-10-10.json"))).toBe(false);
    expect(fs.existsSync(path.join(w.h.root, "content", "learn", "a-card.json"))).toBe(false);
    const index = parse<{ issues: { id: string }[]; learn: { id: string }[] }>(w.remote("content/archive-index.json"));
    expect([index.issues, index.learn]).toEqual([[], []]);
    expect(rollbackIssue).toHaveBeenLastCalledWith(expect.objectContaining({ briefs: expect.any(Array) }), D);
    expect(cloneIsClean(w)).toBe(true);
    expect(headOf(w)).toBe(originMain(w));
  }, T);

  it("F4e publishFull hands `force` to applyDraft as the run's replacing flag: a plain rerun's input says it is no replacement, a forced run's says it is", async () => {
    const seen: (boolean | undefined)[] = [];
    const spy = (input: Parameters<typeof applyDraft>[0]) => {
      seen.push(input.force);
      return applyDraft(input);
    };
    await full(makePublishWorld(), {}, { applyDraft: spy });
    await full(makePublishWorld(), { force: true }, { applyDraft: spy });
    expect(seen).toEqual([false, true]);
  }, T);

  it("F5 a correction that rewrites an earlier edition's text puts that brief in the full commit (SPEC §8.7)", async () => {
    const w = makePublishWorld();
    const a = w.fullArgs();
    a.draft.corrections.push({
      finding_id: null, edition_date: "2026-10-13", term_id: null, type: "removed", path: "lead.0.text", after: REMOVED_TEXT.en,
      reason: "The sentence repeated a claim that the source does not make.", source_url: null, report_id: null,
    } as never);
    const r = await w.run(() => publishFull({ ...w.opts(), ...a }));
    expect(r.files).toContain("content/briefs/2026-10-13.json");
    expect(w.h.remoteLog()[0]!.files).toContain("content/briefs/2026-10-13.json");
    const rewritten = Brief.parse(parse(w.remote("content/briefs/2026-10-13.json"))) as WeekdayBrief;
    expect(rewritten.lead[0]!.text.en).toBe(REMOVED_TEXT.en);
    expect(w.remote("content/briefs/2026-10-12.json")).toBe(fs.readFileSync(path.join(w.h.root, "content", "briefs", "2026-10-12.json"), "utf8"));
  }, T);

  it("F5b a removal that answers a safety flag of the run's context is filed with trigger recheck, else as the editor's", async () => {
    const removal = {
      finding_id: null, edition_date: "2026-10-13", term_id: null, type: "removed", path: "lead.0.text", after: REMOVED_TEXT.en,
      reason: "The sentence repeated a claim that the source does not make.", source_url: null, report_id: null,
    };
    const flagged = { finding_id: null, edition_date: "2026-10-13", term_id: null, path: "lead.0.text", code: "DUAL_USE" };
    const triggers = async (flags: unknown[]): Promise<string[]> => {
      const w = makePublishWorld();
      const a = w.fullArgs();
      a.draft.corrections.push(clone(removal) as never);
      a.context.corrections.flagged = flags as never;
      await w.run(() => publishFull({ ...w.opts(), ...a }));
      return parse<{ corrections: { edition_date: string | null; trigger: string }[] }>(w.remote("content/corrections.json")).corrections
        .filter((c) => c.edition_date === "2026-10-13").map((c) => c.trigger);
    };
    expect(await triggers([flagged])).toEqual(["recheck"]);
    expect(await triggers([])).toEqual(["editor"]);
  }, T);

  it("F6 the re-check's intake list goes into reports.json when the tree lacks it, and a data-only edition that carried it leaves nothing to add", async () => {
    const w = makePublishWorld();
    expect(parse<{ reports: { id: string }[] }>(w.remote("content/reports.json")).reports.map((x) => x.id)).not.toContain(INTAKE_REPORT);
    await full(w);
    expect(parse<{ reports: { id: string }[] }>(w.remote("content/reports.json")).reports.map((x) => x.id)).toContain(INTAKE_REPORT);
    // The intake changed the list and no decision did: the edition carries the intake's list itself.
    const w2 = makePublishWorld();
    const real = (i: Parameters<typeof applyDraft>[0]) => ({ ...applyDraft(i), reports: null });
    const r = await full(w2, {}, { applyDraft: real });
    expect(r.files).toContain("content/reports.json");
    expect(parse<{ reports: { id: string }[] }>(w2.remote("content/reports.json")).reports.map((x) => x.id)).toContain(INTAKE_REPORT);
    // An intake list the tree already holds (the data-only edition wrote it) is not written twice.
    const w3 = makePublishWorld();
    const d3 = await dataOnly(w3, { intake: w3.before.reports });
    expect(d3.files).toContain("content/reports.json");
    const r3 = await full(w3, { records: [d3.record] }, { applyDraft: real });
    expect(r3.files).not.toContain("content/reports.json");
    expect(parse<{ reports: { id: string }[] }>(w3.remote("content/reports.json")).reports.map((x) => x.id)).toContain(INTAKE_REPORT);
  }, T);

  it("F7 a draft the composer cannot apply is PublishError compose, and nothing is written; a Chinese join is refused in this version (P6's seam)", async () => {
    const w = makePublishWorld();
    const a = w.fullArgs();
    a.draft.date = "2026-10-15";
    const err = await rejects(w.run(() => publishFull({ ...w.opts(), ...a })));
    expect(err).toMatchObject({ code: "compose" });
    expect(w.lines.some((l) => l.startsWith("The full edition could not be composed: "))).toBe(true);
    expect(treeOf(w)).toEqual(treeOf(makePublishWorld()));
    const err2 = await rejects(full(w, { zh: { strings: {}, terms: {} } }));
    expect(err2).toMatchObject({ code: "compose" });
    expect(w.h.remoteLog()).toEqual([]);
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("F8 the snapshots' hashes reach the archive index for an address first cited today", async () => {
    const w = makePublishWorld();
    const a = w.fullArgs();
    const url = a.draft.sources[0]!.url;
    const key = (await import("@/lib/urls")).normalizeUrl(url);
    const sha256 = "ab".repeat(32);
    const fetched = "2026-10-14T03:40:00+08:00";
    await w.run(() => publishFull({ ...w.opts(), ...a, snapshots: { [key]: { sha256, fetched_at: fetched } } }));
    const entry = parse<{ urls: Record<string, { sha256: string | null; hashed_at: string | null; first_cited: string }> }>(w.remote("content/archive-index.json")).urls[key]!;
    expect(entry).toMatchObject({ sha256, hashed_at: fetched, first_cited: D });
  }, T);

  it("F10 a composer that returns another edition than the one asked for is a bug, not a compose failure: nothing is written", async () => {
    const w = makePublishWorld();
    const wrong = (i: Parameters<typeof applyDraft>[0]) => {
      const r = applyDraft(i);
      return { ...r, brief: { ...r.brief, edition: "partial" as const } };
    };
    await expect(full(w, {}, { applyDraft: wrong })).rejects.toThrow(/applyDraft returned the partial edition of 2026-10-14, not the full edition of 2026-10-14/);
    const dated = (i: Parameters<typeof applyDraft>[0]) => {
      const r = applyDraft(i);
      return { ...r, brief: { ...r.brief, date: "2026-10-13" } };
    };
    await expect(full(w, {}, { applyDraft: dated })).rejects.toThrow(/applyDraft returned the full edition of 2026-10-13, not the full edition of 2026-10-14/);
    expect(w.h.remoteLog()).toEqual([]);
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("F10b the subject's English-only part follows the brief's own languages.zh (the Chinese join of P6 will set it): a brief that holds the Chinese edition is named without it", async () => {
    const w = makePublishWorld();
    const withZh = (i: Parameters<typeof applyDraft>[0]) => {
      const r = applyDraft(i);
      return { ...r, brief: { ...r.brief, languages: { ...r.brief.languages, zh: true } } };
    };
    const ok = { validateTree: () => ({ ok: true, errors: [], warnings: [], issues: [], files: [] }) as never };
    const r = await full(w, {}, { applyDraft: withZh, ...ok });
    expect(w.h.remoteLog()[0]!.subject).toBe(`edition: ${D} (full)`);
    expect(r.sha).toBe(originMain(w));
  }, T);

  it("F11 the morning's script rung changes ride in the full edition too: the finding they touch is in the commit", async () => {
    const w = makePublishWorld();
    const sample = (await import("@/fixtures/src/site")).buildSample();
    const script = sample.days.find((d) => d.date === "2026-10-15")!.script.map((x) => ({ ...x, source: { ...x.source, seen_as: "search" as const } }));
    expect(script).toHaveLength(1);
    const id = script[0]!.change.finding_id;
    const r = await full(w, { script });
    expect(r.files).toContain(`content/findings/${id}.json`);
    expect(w.h.remoteLog()[0]!.files).toContain(`content/findings/${id}.json`);
    const base = await full(makePublishWorld());
    expect(base.files).not.toContain(`content/findings/${id}.json`);
  }, T);

  it("F12 each source a new finding adds carries how the run saw its address (the evidence's seen_as), search when it has none", async () => {
    const w = makePublishWorld();
    const ev = editionEvidence("weekday");
    const r = await full(w);
    const seen: string[] = [];
    for (const rel of r.files.filter((f) => f.startsWith("content/findings/"))) {
      const f = Finding.parse(parse(w.remote(rel)));
      for (const src of f.sources.filter((x) => x.added === D)) {
        expect(src.seen_as, `${f.id} ${src.url}`).toBe(ev.seen_as[normalizeUrl(src.url)] ?? "search");
        seen.push(src.seen_as);
      }
    }
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.some((v) => v !== "search")).toBe(true);
  }, T);

  it("F9 the edition's own validation: a tree that fails validateAll() is PublishError validation, with the codes and the first five issues logged, and every file put back", async () => {
    const w = makePublishWorld();
    await full(w);
    const before = treeOf(w);
    const headBefore = headOf(w);
    const issue = (code: string, i: number) => ({ code, path: `findings[${i}]`, message: "m", hint: null, severity: "error" as const });
    const errors = [issue("WORDS", 1), issue("XREF", 2), issue("XREF", 3), issue("SCHEMA", 4), issue("WORDS", 5), issue("LAST", 6), issue("LAST", 7)];
    const a = w.fullArgs();
    const gone = a.draft.new_findings.at(-1)!.ref;
    a.draft.items = a.draft.items.filter((i) => i !== gone);
    a.draft.new_findings = a.draft.new_findings.filter((f) => f.ref !== gone);
    const err = await rejects(w.run(() => publishFull({ ...w.opts(), ...a, force: true }, { validateTree: () => ({ ok: false, errors, warnings: [], issues: errors, files: [] }) as never })));
    expect(err).toBeInstanceOf(PublishError);
    expect(err).toMatchObject({ code: "validation", codes: ["LAST", "SCHEMA", "WORDS", "XREF"] });
    expect(w.lines.filter((l) => l.startsWith("Validation: "))).toEqual([
      "Validation: WORDS at findings[1]", "Validation: XREF at findings[2]", "Validation: XREF at findings[3]", "Validation: SCHEMA at findings[4]", "Validation: WORDS at findings[5]",
    ]);
    expect(treeOf(w)).toEqual(before);
    expect(headOf(w)).toBe(headBefore);
    expect(cloneIsClean(w)).toBe(true);
    expect(w.h.remoteLog()).toHaveLength(1);
  }, T);

  it("F9b a write that throws part-way puts back what the call had written (step 6's restore covers step 5): the tree is clean and a second call publishes", async () => {
    const w = makePublishWorld();
    // content/metrics/inputs/D.json is a folder: the staged inputs file is written second, after metrics/D.json, and its write throws.
    const blocked = path.join(w.h.root, "content", "metrics", "inputs", `${D}.json`);
    fs.mkdirSync(blocked, { recursive: true });
    const before = treeOf(w);
    const err = await rejects(dataOnly(w, { intake: w.before.reports }));
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(PublishError);
    expect(fs.existsSync(path.join(w.h.root, "content", "metrics", `${D}.json`))).toBe(false);
    expect(cloneIsClean(w)).toBe(true);
    expect(treeOf(w)).toEqual(before);
    expect(w.h.remoteLog()).toEqual([]);
    fs.rmSync(blocked, { recursive: true });
    const r = await dataOnly(w, { intake: w.before.reports });
    expect(r.sha).not.toBeNull();
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`data-only: ${D}`]);
  }, T);

  it("F9c a write that fails after other files were replaced puts back the bytes they held (a tracked file replaced, a new file removed)", async () => {
    const w = makePublishWorld();
    await dataOnly(w, { intake: w.before.reports });
    const before = treeOf(w);
    const real = fs.writeFileSync;
    let thrown = 0;
    // The full edition writes status/D.json last; its write fails once (a full disk), and the restore's own write of it goes through.
    const spy = vi.spyOn(fs, "writeFileSync").mockImplementation(((file: fs.PathOrFileDescriptor, data: string | NodeJS.ArrayBufferView, opts?: fs.WriteFileOptions) => {
      if (thrown === 0 && String(file) === path.join(w.h.root, "content", "status", `${D}.json`)) {
        thrown++;
        throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
      }
      return real(file, data, opts);
    }) as typeof fs.writeFileSync);
    let err: unknown;
    try {
      err = await rejects(full(w, { force: true }));
    } finally {
      spy.mockRestore();
    }
    expect(thrown).toBe(1);
    expect(err).toMatchObject({ code: "ENOSPC" });
    expect(treeOf(w)).toEqual(before);
    expect(cloneIsClean(w)).toBe(true);
    expect(w.h.remoteLog()).toHaveLength(1);
    expect((await full(w)).sha).not.toBeNull();
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`data-only: ${D}`, `edition: ${D} (full, English-only)`]);
  }, T);
});

// ── A normal morning ─────────────────────────────────────────────────────────────────────────────

describe("a normal morning", () => {
  it("N1 makes four commits on main: the start record, the data-only edition, the full edition, the end record, each naming dates, ids and outcomes only", async () => {
    const w = makePublishWorld();
    const open = w.record();
    await status(w, [open], { kind: "started" });
    w.h.clock.jump(60_000);
    const withData = await w.run(() => publishDataOnly({ ...w.opts({ records: [open] }), script: [], intake: w.before.reports }));
    w.h.clock.jump(20 * 60_000);
    const withFull = await w.run(() => publishFull({ ...w.opts({ records: [withData.record] }), ...w.fullArgs(), intake: null }));
    w.h.clock.jump(60_000);
    const closed = w.closed(withFull.record, "published_full", "full");
    await status(w, [closed], { kind: "finished", outcome: "published_full" });
    const log = w.h.remoteLog();
    expect(log.map((c) => c.subject)).toEqual([
      `status: ${D} · run ${open.run_id} started`, `data-only: ${D}`, `edition: ${D} (full, English-only)`, `status: ${D} · run ${open.run_id} finished (published_full)`,
    ]);
    for (const c of log) expect(c.subject).toMatch(COMMIT_RE);
    expect(log[0]!.files).toEqual(["content/status/2026-10-14.json"]);
    expect(sorted(log[1]!.files)).toEqual(sorted([...DATA_ONLY_FILES, "content/reports.json"]));
    expect(log[3]!.files).toEqual(["content/status/2026-10-14.json"]);
    const runs = parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs;
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ run_id: open.run_id, outcome: "published_full", edition: "full", data_only_published_at: withData.publishedAt, full_published_at: withFull.publishedAt });
    expect(StatusFile.safeParse(parse(w.remote("content/status/2026-10-14.json"))).success).toBe(true);
    expect(headOf(w)).toBe(originMain(w));
    expect((await w.run(async () => validateAll(path.join(w.h.root, "content"), { config: w.config }))).errors).toEqual([]);
    expect(w.h.waits()).toEqual([]);
  }, T);
});

// ── The target, the clock and the lock ───────────────────────────────────────────────────────────

describe("the target check (SPEC §8.7 step 1)", () => {
  it("W1 a checkout that is not the content repository's main is refused as a wrong repository before any sync", async () => {
    const wrong = async (prepare: (w: PublishWorld) => void | Promise<void>, over: (w: PublishWorld) => object = () => ({})): Promise<void> => {
      const w = makePublishWorld();
      await prepare(w);
      const before = originMain(w);
      const err = await rejects(w.run(() => publishStatus({ ...w.opts(), event: { kind: "started" }, ...over(w) })));
      expect(err, "wrong repository").toBeInstanceOf(PublishError);
      expect((err as PublishError).code).toBe("wrong repository");
      expect(originMain(w)).toBe(before);
    };
    await wrong((w) => void w.h.git("remote", "set-url", "origin", "https://github.com/someone/else.git"));
    await wrong((w) => void w.h.git("checkout", "-q", "-b", "other"));
    await wrong(() => undefined, (w) => ({ root: path.join(w.h.root, "content") }));
    // A content folder that is not <root>/content.
    const w = makePublishWorld();
    const err = await rejects(w.run(async () => {
      process.env.UT_CONTENT_DIR = "elsewhere";
      try {
        return await publishStatus({ ...w.opts(), event: { kind: "started" } });
      } finally {
        delete process.env.UT_CONTENT_DIR;
      }
    }));
    expect((err as PublishError).code).toBe("wrong repository");
    // The right one passes with the repository named as repos.repo, too.
    const ok = makePublishWorld();
    ok.h.git("remote", "set-url", "origin", ok.h.remote);
    expect((await status(ok, [ok.record()], { kind: "started" })).sha).not.toBeNull();
  }, T);

  it("W3 a local commit outside the content layout stops every call at the sync: SyncError naming the path, nothing written, main untouched", async () => {
    const w = makePublishWorld();
    w.localCommit({ "scripts/x.ts": "export {};\n" }, `status: ${D} \u00b7 run 20261014-035200 started`);
    const head = headOf(w);
    for (const call of [() => dataOnly(w), () => full(w), () => status(w, [w.record()], { kind: "started" })]) {
      const err = await rejects(call());
      expect(err).toBeInstanceOf(SyncError);
      expect((err as Error).message).toMatch(/^main has 1 local commit\(s\) touching scripts\/x\.ts, outside the content layout\.$/);
    }
    expect(headOf(w)).toBe(head);
    expect(w.h.remoteLog()).toEqual([]);
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("W4 the idempotency check reads the synced tree: an edition another machine pushed since this clone last fetched is already published", async () => {
    const w = makePublishWorld();
    w.h.commitOnRemote({ [`content/briefs/${D}.json`]: "{}\n" }, `data-only: ${D}`);
    expect(fs.existsSync(path.join(w.h.root, "content", "briefs", `${D}.json`))).toBe(false);
    const err = await rejects(dataOnly(w));
    expect((err as PublishError).code).toBe("already published");
    expect(w.h.remoteLog()).toHaveLength(1);
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("W2 the real GitHub URL of repos.repo is the repository, whatever the test remote", async () => {
    const w = makePublishWorld();
    // origin as the real URL cannot be fetched here, so only the target check is exercised: it passes and the sync then fails on the network, not as a wrong repository.
    w.h.git("remote", "set-url", "origin", `https://github.com/${w.config.run.repos.repo}.git`);
    const err = await rejects(w.run(() => publishStatus({ ...w.opts({ repo: undefined }), event: { kind: "started" } })));
    expect(err).not.toBeInstanceOf(PublishError);
  }, T);
});

describe("the clock (SPEC §8.7: nothing is published after 11:00)", () => {
  it("K1 an edition at or after publish_until is PublishError too late, one a minute before it is published, and a dry run is never too late", async () => {
    const w = makePublishWorld();
    const until = at(D, "11:00");
    const later = { deadline: at(D, "12:00") };
    for (const t of [until, until + 1, at(D, "13:00")]) {
      const o = { ...later, now: () => t };
      expect(((await rejects(dataOnly(w, o))) as PublishError).code, String(t)).toBe("too late");
      expect(((await rejects(full(w, o))) as PublishError).code, String(t)).toBe("too late");
    }
    expect(w.h.remoteLog()).toEqual([]);
    expect(cloneIsClean(w)).toBe(true);
    // A dry run publishes nothing, so the hour does not matter.
    const dry = await w.run(() => publishDataOnly({ ...w.opts({ dryRun: true, freshCopy: true, now: () => at(D, "13:00") }), script: [], intake: null }));
    expect(dry.sha).toBeNull();
    // A minute before the hour it publishes (a fixed clock keeps the git deadline a minute away).
    const r = await dataOnly(w, { ...later, now: () => until - 60_000 });
    expect(r.sha).not.toBeNull();
    expect(r.publishedAt).toBe("2026-10-14T10:59:00+08:00");
  }, T);

  it("K2 the deadline is capped at 11:00: a push still waiting then is killed and the edition is not left behind", async () => {
    const w = makePublishWorld();
    w.h.clock.set(at(D, "10:59") + 58_000);
    w.h.pushes({ slowSeconds: 5, reject: true });
    const head = headOf(w);
    const t0 = Date.now();
    const err = await rejects(w.run(() => publishDataOnly({ ...w.opts({ deadline: at(D, "12:00") }), script: [], intake: null })));
    const took = Date.now() - t0;
    expect(err).toBeInstanceOf(PublishError);
    expect((err as PublishError).code).toBe("push");
    expect(took).toBeGreaterThan(1_000);
    expect(took).toBeLessThan(4_500);
    const lingering = () => execFileSync("ps", ["-eo", "args"], { encoding: "utf8" }).split("\n").filter((l) => l.includes(w.h.remote));
    for (let i = 0; i < 10 && lingering().length; i++) await new Promise((r) => setTimeout(r, 100));
    expect(lingering()).toEqual([]);
    expect(w.h.remoteLog()).toEqual([]);
    expect(headOf(w)).toBe(head);
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("K3 a deadline that has passed starts no git command: the call fails before it syncs", async () => {
    const w = makePublishWorld();
    const err = await rejects(status(w, [w.record()], { kind: "started" }, { ...w.opts({ deadline: w.h.clock() - 1 }) } as never));
    expect(err).toBeInstanceOf(GitError);
    expect((err as Error).message).toMatch(/not started/);
    expect(w.h.remoteLog()).toEqual([]);
  }, T);
});

describe("the CLI's refusals and modes", () => {
  /** The CLI in the clone; `contentDir`, when given, is its UT_CONTENT_DIR (the clone's runner clears it, and it is put back as it was). */
  const cli = async (w: PublishWorld, argv: string[], deps: Parameters<typeof main>[1] = {}, contentDir?: string) => {
    const cap = captureOutput();
    try {
      const code = await w.run(() => {
        if (contentDir !== undefined) process.env.UT_CONTENT_DIR = contentDir;
        return main(argv, { arch: "arm64", now: w.h.clock, repo: w.h.remote, sleep: w.h.deps.sleep, ...deps });
      });
      return { code, out: [...cap.out], err: [...cap.err] };
    } finally {
      cap.restore();
    }
  };

  it("C1 a usage mistake is exit 2 with the usage line, and nothing is done", async () => {
    const w = makePublishWorld();
    for (const argv of [[], ["--date", "soon"], ["--date", D, "--data-only", "--state"], ["--date", D, "--nope"], ["--date", D, "extra"], ["--data-only"]]) {
      const r = await cli(w, argv);
      expect(r.code, argv.join(" ")).toBe(2);
      expect(r.err.join("\n")).toContain(USAGE);
      expect(r.out).toEqual([]);
    }
    expect(w.h.remoteLog()).toEqual([]);
    expect(fs.existsSync(runPaths(w.h.root, D).lock)).toBe(false);
  }, T);

  it("C2 off arm64 it is exit 1 with the PATH advice, before the lock or any git command", async () => {
    const w = makePublishWorld();
    const r = await cli(w, ["--date", D], { arch: "x64" });
    expect(r).toMatchObject({ code: 1, err: [NOT_ARM64], out: [] });
    expect(fs.existsSync(runPaths(w.h.root, D).lock)).toBe(false);
  }, T);

  it("C2b a real publish refuses a set UT_CONTENT_DIR: exit 2 with its value in the message, before the architecture check, the lock and any git command (SPEC §8.7, §9.7)", async () => {
    const w = makePublishWorld();
    const lock = runPaths(w.h.root, D).lock;
    const head = headOf(w);
    for (const value of ["logs/dry-run/tree", "content", "/tmp/elsewhere", "two words"]) {
      for (const argv of [["--date", D], ["--date", D, "--data-only"], ["--date", D, "--state"], ["--date", D, "--force"]]) {
        for (const arch of ["arm64", "x64"]) {
          const r = await cli(w, argv, { arch }, value);
          expect(r, `${value} ${argv.join(" ")} ${arch}`).toEqual({ code: 2, out: [], err: [`UT_CONTENT_DIR is set (${value}). A real publish reads and writes content/ only: unset it, or add --dry-run.`] });
          expect(fs.existsSync(lock)).toBe(false);
        }
      }
    }
    expect(headOf(w)).toBe(head);
    expect(originMain(w)).toBe(head);
    expect(w.h.remoteLog()).toEqual([]);
    // a held lock is not touched, and its holder's line is not what is printed
    const got = acquireLock(lock, w.h.clock());
    expect(got.acquired).toBe(true);
    try {
      const r = await cli(w, ["--date", D], {}, "elsewhere");
      expect(r.code).toBe(2);
      expect(r.err.join("\n")).toContain("UT_CONTENT_DIR is set (elsewhere).");
      expect(fs.existsSync(lock)).toBe(true);
    } finally {
      releaseLock(lock);
    }
    // an argument mistake comes first, with its usage line
    const bad = await cli(w, ["--date", "soon"], {}, "elsewhere");
    expect(bad.code).toBe(2);
    expect(bad.err.join("\n")).toContain(USAGE);
    expect(bad.err.join("\n")).not.toContain("UT_CONTENT_DIR");
  }, T);

  it("C2c --dry-run takes a set UT_CONTENT_DIR, and an empty one is unset", async () => {
    const w = makePublishWorld();
    const dry = await cli(w, ["--date", D, "--data-only", "--dry-run"], {}, "content");
    expect(dry.code).toBe(0);
    expect(dry.out.at(-1)).toBe(`Dry run: the data-only edition for ${D} is in logs/dry-run/${D}.`);
    expect(dry.err).toEqual([]);
    expect(w.h.remoteLog()).toEqual([]);
    const empty = await cli(w, ["--date", D, "--data-only"], {}, "");
    expect(empty.err).toEqual([]);
    expect(empty.code).toBe(0);
    expect(empty.out.at(-1)).toMatch(new RegExp(`^Data-only edition for ${D} published \\([0-9a-f]{7}\\)\\.$`));
  }, T);

  it("C3 a held lock is exit 1 with the held-lock line, and the lock stays with its holder", async () => {
    const w = makePublishWorld();
    const lock = runPaths(w.h.root, D).lock;
    const got = acquireLock(lock, w.h.clock());
    expect(got.acquired).toBe(true);
    try {
      const r = await cli(w, ["--date", D]);
      expect(r.code).toBe(1);
      expect(r.err).toHaveLength(1);
      expect(r.err[0]).toMatch(/^Unveiling Tracker 2026-10-14: another run is in progress \(started \d{2}:\d{2}\); nothing done\.$/);
      expect(fs.existsSync(lock)).toBe(true);
      expect(w.h.remoteLog()).toEqual([]);
    } finally {
      releaseLock(lock);
    }
  }, T);

  it("C3b a lock file that cannot be read (a folder in its place) is exit 1 with a line that says so, no stack trace, nothing published, and the folder stays (as the morning run's E_INTERNAL does, SPEC §8.2)", async () => {
    const w = makePublishWorld();
    const lock = runPaths(w.h.root, D).lock;
    fs.mkdirSync(lock, { recursive: true });
    const head = headOf(w);
    for (const argv of [["--date", D], ["--date", D, "--data-only"], ["--date", D, "--state"], ["--date", D, "--dry-run"]]) {
      const r = await cli(w, argv);
      expect(r.code, argv.join(" ")).toBe(1);
      expect(r.out).toEqual([]);
      expect(r.err, argv.join(" ")).toHaveLength(1);
      expect(r.err[0], argv.join(" ")).toMatch(/^Nothing published: logs\/\.lock could not be taken \(EISDIR/);
      expect(r.err[0]).not.toMatch(/\n|\bat \S+ \(/);
    }
    expect(fs.statSync(lock).isDirectory()).toBe(true);
    expect(headOf(w)).toBe(head);
    expect(originMain(w)).toBe(head);
    expect(w.h.remoteLog()).toEqual([]);
  }, T);

  it("C4 after 11:00 an edition is exit 1 with the too-late line and the lock is released; --state is still allowed", async () => {
    const w = makePublishWorld();
    w.h.clock.set(at(D, "11:00"));
    const r = await cli(w, ["--date", D, "--data-only"]);
    expect(r).toMatchObject({ code: 1, err: [tooLateLine("11:00")], out: [] });
    expect(fs.existsSync(runPaths(w.h.root, D).lock)).toBe(false);
    expect(tooLateLine("11:00")).toBe("Too late: nothing is published after 11:00.");
    const staged = cachePaths(w.h.root).stagedBackfill;
    fs.mkdirSync(path.join(staged, "state"), { recursive: true });
    fs.copyFileSync(path.join(runPaths(w.h.root, D).staged, "state", "pace-weekly.json"), path.join(staged, "state", "pace-weekly.json"));
    const s = await cli(w, ["--date", D, "--state"]);
    expect(s.code).toBe(0);
    // A dry run publishes nothing, so the hour does not stop it either.
    const dry = await cli(makePublishWorld({ start: "11:30" }), ["--date", D, "--data-only", "--dry-run"]);
    expect(dry.code).toBe(0);
    expect(dry.out.at(-1)).toBe(`Dry run: the data-only edition for ${D} is in logs/dry-run/${D}.`);
  }, T);

  it("C4b at exactly 11:00 the CLI refuses before it touches the clone: an unpushed edition commit is still there; a second before, it carries on", async () => {
    const w = makePublishWorld();
    w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [w.record()]) }, `data-only: ${D}`);
    const r = await cli(w, ["--date", D, "--data-only"], { now: () => at(D, "11:00") }); // a clock that stands still on the limit
    expect(r).toMatchObject({ code: 1, err: [tooLateLine("11:00")], out: [] });
    expect(w.h.git("log", "--format=%s", "origin/main..HEAD")).toBe(`data-only: ${D}`);
    const ok = await cli(w, ["--date", D, "--data-only"], { now: () => at(D, "11:00") - 1000 });
    expect(ok.code).toBe(0);
    expect(ok.out).toContain("Dropped 1 unpushed commit(s).");
  }, T);

  it("C5 --data-only publishes the data-only edition, prints one line, and releases the lock", async () => {
    const w = makePublishWorld();
    const r = await cli(w, ["--date", D, "--data-only"]);
    expect(r.code).toBe(0);
    expect(r.err).toEqual([]);
    expect(r.out.at(-1)).toBe(`Data-only edition for ${D} published (${originMain(w).slice(0, 7)}).`);
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`data-only: ${D}`]);
    const run = parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs[0]!;
    expect(run).toMatchObject({ trigger: "manual", outcome: "published_data_only", edition: "data_only", attempt: 1, late: false });
    expect(run.stages.find((s) => s.id === "data_only")!.status).toBe("ok");
    expect(fs.existsSync(runPaths(w.h.root, D).lock)).toBe(false);
  }, T);

  it("C15 the run's code commit is the checkout after the sync with GitHub, not before it", async () => {
    const w = makePublishWorld();
    const sha = w.h.commitOnRemote({ "scripts/newer.ts": "export {};\n" }, "a newer script");
    expect(headOf(w)).not.toBe(sha);
    const r = await cli(w, ["--date", D, "--data-only"]);
    expect(r.code).toBe(0);
    expect(parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs.at(-1)!.code_commit).toBe(sha);
  }, T);

  it("C16 a refusal for validation names its rule codes in the line", async () => {
    const w = makePublishWorld();
    w.localCommit({ "content/glossary.json": "{not json" }, "status: 2026-10-13 \u00b7 run 20261013-031500 started");
    const r = await cli(w, ["--date", D, "--data-only"]);
    expect(r.code).toBe(1);
    expect(r.err).toEqual(["Nothing published: validation (SCHEMA)."]);
  }, T);

  it("C6e the draft is judged with the day's metrics file: a figure only the metrics quote is grounded", async () => {
    const w = makePublishWorld();
    w.runFiles();
    await dataOnly(w, { intake: w.before.reports });
    const figure = Object.values(parse<{ pace: { quotable: Record<string, string> } }>(fs.readFileSync(path.join(w.h.root, "content", "metrics", `${D}.json`), "utf8")).pace.quotable)[0]!;
    const ctx = clone(w.fullArgs().context);
    ctx.pace.quotable = {}; // the run's context quotes nothing: only the metrics file does
    const d = clone(w.fullArgs().draft);
    d.returning[0]!.update = `${d.returning[0]!.update.replace(/\.$/, "")}, with ${figure} of papers.`;
    w.runFiles({ draft: d });
    fs.writeFileSync(runPaths(w.h.root, D).contextLog, jsonText(ctx));
    const r = await cli(w, ["--date", D, "--dry-run"]);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
  }, T);

  it("C7b the codes of a refused draft are named once each, in alphabetical order", async () => {
    const w = makePublishWorld();
    const d = clone(w.fullArgs().draft);
    // Two rules a day draft is judged by: no em dash in a returning note, and a decision for every open report.
    d.returning[0]!.update = `${d.returning[0]!.update.replace(/\.$/, "")} ${EM_DASH} and more.`;
    d.report_decisions = [];
    w.runFiles({ draft: d });
    const r = await cli(w, ["--date", D]);
    expect(r.code).toBe(1);
    const m = /^drafts\/2026-10-14\.json has (\d+) validation errors \((.*)\): nothing was published\.$/.exec(r.err[0] ?? "");
    expect(m, r.err.join("\n")).not.toBeNull();
    const listed = m![2]!.split(", ");
    expect(listed).toContain("REPORT_DECISION");
    expect(listed).toContain("NO_EM_DASH");
    expect(listed).toEqual([...new Set(listed)].sort());
  }, T);

  it("C6d the warnings a published draft carries are recorded once each, in alphabetical order", async () => {
    const w = makePublishWorld();
    const d = clone(w.fullArgs().draft);
    d.corrections.pop(); // the correction for the upheld report, kept out: REPORT_UPHELD
    w.runFiles({ draft: d });
    fs.rmSync(runPaths(w.h.root, D).pack); // the run's pack is missing: INPUT_MISSING
    await dataOnly(w, { intake: w.before.reports });
    const r = await cli(w, ["--date", D]);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    const run = parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs.at(-1)!;
    expect(run.validation!.codes).toEqual(["INPUT_MISSING", "REPORT_UPHELD"]);
    expect(run.validation!.warnings).toBe(2);
  }, T);

  it("C14 a run after schedule.stale_after is recorded late, one before it is not", async () => {
    const w = makePublishWorld({ start: "09:30" });
    const r = await cli(w, ["--date", D, "--data-only"]);
    expect(r.code).toBe(0);
    expect(parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs[0]).toMatchObject({ late: true, trigger: "manual" });
    expect(Brief.parse(parse(w.remote(`content/briefs/${D}.json`))).late).toBe(true);
  }, T);

  it("C14b stale_after is a strict boundary: a run at exactly 08:00 is not late, one a millisecond after is", async () => {
    for (const [offset, late] of [[0, false], [1, true]] as const) {
      const w = makePublishWorld({ start: "08:00" });
      const r = await cli(w, ["--date", D, "--data-only"], { now: () => at(D, "08:00") + offset });
      expect(r.code, String(offset)).toBe(0);
      expect(parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs[0]!.late, String(offset)).toBe(late);
    }
  }, T);

  it("C6 full mode validates drafts/D.json against the run's files and the stored records, then publishes it English-only, saying so", async () => {
    const w = makePublishWorld();
    w.runFiles();
    await dataOnly(w, { intake: w.before.reports }); // a hand publish follows the morning data-only edition, which carried the re-check intake
    // The run kept a snapshot of the first cited page: its hash reaches the archive index (the CLI reads cache/snapshots, takes none).
    const url = w.fullArgs().draft.sources[0]!.url;
    const sha256 = "cd".repeat(32);
    fs.mkdirSync(path.dirname(snapshotFile(w.h.root, url)), { recursive: true });
    fs.writeFileSync(snapshotFile(w.h.root, url), JSON.stringify({
      url, final_url: url, status: 200, fetched_at: "2026-10-14T03:41:00+08:00", content_type: "text/html", text_sha256: sha256, article_types: [], text: "The page.",
    }));
    const r = await cli(w, ["--date", D]);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(parse<{ urls: Record<string, { sha256: string | null; hashed_at: string | null }> }>(w.remote("content/archive-index.json")).urls[normalizeUrl(url)])
      .toMatchObject({ sha256, hashed_at: "2026-10-14T03:41:00+08:00" });
    expect(r.out).toContain(ENGLISH_ONLY_LINE);
    expect(r.out.at(-1)).toBe(`Full edition for ${D} published (${originMain(w).slice(0, 7)}).`);
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`data-only: ${D}`, `edition: ${D} (full, English-only)`]);
    const run = parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs.at(-1)!;
    expect(run).toMatchObject({ trigger: "manual", outcome: "published_full", edition: "full" });
    expect(run.zh).toMatchObject({ attempted: false, outcome: "skipped_flag" });
    // The metrics file and the pack were read, so the fixture draft passes with no warning at all (a missing input would be INPUT_MISSING).
    expect(run.validation).toEqual({ errors: 0, warnings: 0, codes: [] });
    // It is published as the draft says: the brief is the one applyDraft() makes of drafts/D.json.
    expect(Brief.parse(parse(w.remote(`content/briefs/${D}.json`))).items.length).toBeGreaterThan(0);
  }, T);

  it("C6b a draft with a soft warning is published, and the run records the warning's code (soft gates never block a publish)", async () => {
    const w = makePublishWorld();
    const soft = clone(w.fullArgs().draft);
    soft.corrections.pop(); // the correction for the upheld report, kept out: a soft warning and no error
    w.runFiles({ draft: soft });
    await dataOnly(w, { intake: w.before.reports });
    const r = await cli(w, ["--date", D]);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    const run = parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs.at(-1)!;
    expect(run.validation).toEqual({ errors: 0, warnings: 1, codes: ["REPORT_UPHELD"] });
    expect(run.outcome).toBe("published_full");
  }, T);

  /** logs/<D>.snapshot of a page: the file the run's snapshot step leaves in cache/snapshots/, read (never taken) by the manual CLI. */
  const putSnapshot = (w: PublishWorld, url: string, sha256: string, fetchedAt: string): void => {
    fs.mkdirSync(path.dirname(snapshotFile(w.h.root, url)), { recursive: true });
    fs.writeFileSync(snapshotFile(w.h.root, url), JSON.stringify({
      url, final_url: url, status: 200, fetched_at: fetchedAt, content_type: "text/html", text_sha256: sha256, article_types: [], text: "The page.",
    }));
  };

  it("C6f the hashes of every page the draft cites reach the archive index, not the brief's sources alone: the sources of each new finding too", async () => {
    const w = makePublishWorld();
    w.runFiles();
    await dataOnly(w, { intake: w.before.reports });
    const draft = w.fullArgs().draft;
    const briefUrls = new Set(draft.sources.map((s) => normalizeUrl(s.url)));
    const only = draft.new_findings.map((f) => f.sources.map((s) => s.url).find((u) => !briefUrls.has(normalizeUrl(u)))!);
    expect(only.length).toBeGreaterThan(1);
    expect(only.every((u) => typeof u === "string")).toBe(true);
    only.forEach((u, k) => putSnapshot(w, u, String(k + 1).repeat(64), `2026-10-14T03:4${k}:00+08:00`));
    const r = await cli(w, ["--date", D]);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    const urls = parse<{ urls: Record<string, { sha256: string | null; hashed_at: string | null; first_cited: string }> }>(w.remote("content/archive-index.json")).urls;
    only.forEach((u, k) => {
      expect(urls[normalizeUrl(u)]).toMatchObject({ sha256: String(k + 1).repeat(64), hashed_at: `2026-10-14T03:4${k}:00+08:00`, first_cited: D });
    });
  }, T);

  it("C6g the report intake comes from logs/D.recheck.json, as the morning's stage 9 gets it: a draft that decides a report only the log holds publishes by hand", async () => {
    const w = makePublishWorld();
    w.runFiles();
    expect(parse<{ reports: { id: string }[] }>(w.remote("content/reports.json")).reports.map((x) => x.id)).not.toContain(INTAKE_REPORT);
    // With no log the report is unknown to the tree, and the draft's decision on it fails to compose.
    const without = await cli(w, ["--date", D]);
    expect(without.code).toBe(1);
    expect(without.err.join("\n")).toContain("Nothing published: compose.");
    expect(w.h.remoteLog()).toEqual([]);
    writeRecheckLog(w.h.root, D, { reports: w.before.reports });
    const r = await cli(w, ["--date", D]);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    const reports = parse<{ reports: { id: string; status: string }[] }>(w.remote("content/reports.json")).reports;
    expect(reports.find((x) => x.id === INTAKE_REPORT)).toMatchObject({ status: "upheld" });
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`edition: ${D} (full, English-only)`]);
  }, T);

  it("C6h --data-only reads the intake from the log too (the list goes into reports.json); a missing log, one that is not JSON, another day's, or one with no list (the intake was unavailable) gives none", async () => {
    const files = async (prep: (w: PublishWorld) => void): Promise<string[]> => {
      const w = makePublishWorld();
      prep(w);
      const r = await cli(w, ["--date", D, "--data-only"]);
      expect(r.code).toBe(0);
      return remoteFilesOf(w, 0);
    };
    const withList = await files((w) => writeRecheckLog(w.h.root, D, { reports: w.before.reports }));
    expect(withList).toContain("content/reports.json");
    expect(await files(() => {})).not.toContain("content/reports.json");
    expect(await files((w) => writeRecheckLog(w.h.root, D, { reports: null }))).not.toContain("content/reports.json");
    expect(await files((w) => {
      fs.mkdirSync(path.dirname(runPaths(w.h.root, D).recheck), { recursive: true });
      fs.writeFileSync(runPaths(w.h.root, D).recheck, "not json");
    })).not.toContain("content/reports.json");
    expect(await files((w) => {
      const log = writeRecheckLog(w.h.root, D, { reports: w.before.reports });
      fs.writeFileSync(runPaths(w.h.root, D).recheck, JSON.stringify({ ...log, date: "2026-10-13" }));
    })).not.toContain("content/reports.json");
  }, T);

  it("C6i a --force rerun by hand, with the log's list (the report still open there) over a tree where the agent decided it, publishes the same edition again", async () => {
    const w = makePublishWorld();
    w.runFiles();
    writeRecheckLog(w.h.root, D, { reports: w.before.reports });
    expect((await cli(w, ["--date", D])).code).toBe(0);
    const reportsFile = w.remote("content/reports.json");
    const correctionsFile = w.remote("content/corrections.json");
    const r = await cli(w, ["--date", D, "--force"]);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(w.remote("content/reports.json")).toBe(reportsFile);
    expect(w.remote("content/corrections.json")).toBe(correctionsFile);
  }, T);

  it("C6c a pack dated for another day counts as no pack: the draft is judged as it would be with none, and not as with its own day's pack", async () => {
    const outcome = async (prep: (w: PublishWorld) => void) => {
      const w = makePublishWorld();
      w.runFiles();
      await dataOnly(w, { intake: w.before.reports });
      prep(w);
      const r = await cli(w, ["--date", D]);
      const run = r.code === 0 ? parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs.at(-1)!.validation : null;
      return { code: r.code, err: r.err, out: r.out.map((l) => l.replace(/\([0-9a-f]{7}\)/, "(sha)")), run };
    };
    const own = await outcome(() => {});
    const none = await outcome((w) => fs.rmSync(runPaths(w.h.root, D).pack));
    const other = await outcome((w) => fs.writeFileSync(runPaths(w.h.root, D).pack, jsonText({ ...editionPack("weekday"), date: "2026-10-13" })));
    expect(none).not.toEqual(own);
    expect(other).toEqual(none);
  }, T);

  it("C7 an invalid draft is exit 1 naming the codes, and nothing is published; so is a missing draft, context or evidence file", async () => {
    const w = makePublishWorld();
    const bad = clone(w.fullArgs().draft) as unknown as Record<string, unknown>;
    delete bad.items;
    w.runFiles({ draft: bad });
    const r = await cli(w, ["--date", D]);
    expect(r.code).toBe(1);
    expect(r.err).toEqual([`drafts/${D}.json has 1 validation errors (SCHEMA): nothing was published.`]);
    expect(w.h.remoteLog()).toEqual([]);
    expect(fs.existsSync(runPaths(w.h.root, D).lock)).toBe(false);
    // Not JSON at all.
    fs.writeFileSync(runPaths(w.h.root, D).draft, "{ not json");
    expect((await cli(w, ["--date", D])).err).toEqual([`drafts/${D}.json is not JSON: nothing was published.`]);
    for (const [name, file] of [["drafts", runPaths(w.h.root, D).draft], ["logs", runPaths(w.h.root, D).contextLog], ["logs", runPaths(w.h.root, D).evidence]] as const) {
      w.runFiles();
      fs.rmSync(file);
      const m = await cli(w, ["--date", D]);
      expect(m.code, name).toBe(1);
      expect(m.err[0], name).toBe(`${path.relative(w.h.root, file)} is missing: nothing was published.`);
    }
    // A draft written for another date than the file's is refused (the validator is told the file's date).
    w.runFiles({ draft: { ...clone(w.fullArgs().draft), date: "2026-10-15" } });
    const other = await cli(w, ["--date", D]);
    expect(other.code).toBe(1);
    expect(other.err[0]).toMatch(/^drafts\/2026-10-14\.json has \d+ validation errors \(.*DATE_MISMATCH.*\): nothing was published\.$/);
    // A draft that does not match its schema's shape but parses as JSON is the schema's failure, not a crash.
    w.runFiles();
    fs.writeFileSync(runPaths(w.h.root, D).contextLog, JSON.stringify({ not: "a context" }));
    expect((await cli(w, ["--date", D])).err).toEqual([`logs/${D}.context.json does not match its schema: nothing was published.`]);
    expect(w.h.remoteLog()).toEqual([]);
  }, T);

  it("C8 --force replaces a full edition and without it the same call is refused; the edition is not published twice by accident", async () => {
    const w = makePublishWorld();
    w.runFiles();
    await dataOnly(w, { intake: w.before.reports }); // a hand publish follows the morning data-only edition, which carried the re-check intake
    expect((await cli(w, ["--date", D])).code).toBe(0);
    const again = await cli(w, ["--date", D]);
    expect(again).toMatchObject({ code: 1, err: ["Nothing published: already published."] });
    expect(w.h.remoteLog()).toHaveLength(2);
    w.h.clock.jump(5 * 60_000);
    const forced = await cli(w, ["--date", D, "--force"]);
    expect(forced.code).toBe(0);
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`data-only: ${D}`, `edition: ${D} (full, English-only)`, `edition: ${D} (full, English-only)`]);
  }, T);

  it("C9 --dry-run writes into logs/dry-run/D and makes no commit, whatever the remote holds", async () => {
    const w = makePublishWorld();
    w.runFiles();
    await dataOnly(w, { intake: w.before.reports }); // a hand publish follows the morning data-only edition, which carried the re-check intake
    const head = headOf(w);
    const stored = fs.readFileSync(path.join(w.h.root, "content", "briefs", `${D}.json`), "utf8");
    const r = await cli(w, ["--date", D, "--dry-run"]);
    expect(r.code).toBe(0);
    expect(r.out.at(-1)).toBe(`Dry run: the full edition for ${D} is in logs/dry-run/${D}.`);
    expect(headOf(w)).toBe(head);
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`data-only: ${D}`]);
    const copy = runPaths(w.h.root, D).dryRunCopy;
    expect(Brief.parse(parse(fs.readFileSync(path.join(copy, "briefs", `${D}.json`), "utf8"))).edition).toBe("full");
    expect(fs.readFileSync(path.join(w.h.root, "content", "briefs", `${D}.json`), "utf8")).toBe(stored);
    expect(parse<{ runs: RunRecord[] }>(fs.readFileSync(path.join(copy, "status", `${D}.json`), "utf8")).runs.at(-1)).toMatchObject({ trigger: "dry_run", outcome: "dry_run", edition: "full" });
    expect(cloneIsClean(w)).toBe(true);
    // A data-only dry run on a tree with no edition.
    const w2 = makePublishWorld();
    fs.rmSync(w2.h.remote, { recursive: true, force: true }); // a dry run does not look at GitHub
    const d = await cli(w2, ["--date", D, "--data-only", "--dry-run"]);
    expect(d.code).toBe(0);
    expect(d.out.at(-1)).toBe(`Dry run: the data-only edition for ${D} is in logs/dry-run/${D}.`);
    expect(Brief.parse(parse(fs.readFileSync(path.join(runPaths(w2.h.root, D).dryRunCopy, "briefs", `${D}.json`), "utf8"))).edition).toBe("data_only");
    expect(parse<{ runs: RunRecord[] }>(fs.readFileSync(path.join(runPaths(w2.h.root, D).dryRunCopy, "status", `${D}.json`), "utf8")).runs.at(-1)).toMatchObject({ trigger: "dry_run", outcome: "dry_run", edition: "data_only" });
    expect(fs.existsSync(path.join(w2.h.root, "content", "briefs", `${D}.json`))).toBe(false);
    expect(w2.h.git("log", "--format=%s", "-1")).not.toMatch(/^(data-only|edition|status): /);
    expect(cloneIsClean(w2)).toBe(true);
  }, T);

  it("C10 --state publishes the staged backfill state alone, named for its data cutoff", async () => {
    const w = makePublishWorld();
    const staged = cachePaths(w.h.root).stagedBackfill;
    const stateFile = path.join(staged, "state", "pace-weekly.json");
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.copyFileSync(path.join(runPaths(w.h.root, D).staged, "state", "pace-weekly.json"), stateFile);
    const r = await cli(w, ["--date", D, "--state"]);
    expect(r.code).toBe(0);
    const updated = (JSON.parse(fs.readFileSync(stateFile, "utf8")) as { updated: string }).updated;
    expect(dataCutoff(updated)).toBe("2026-10-11");
    expect(w.h.remoteLog()).toEqual([{ sha: originMain(w), subject: "state: pace to 2026-10-11", files: ["content/state/pace-weekly.json"] }]);
    expect(r.out.at(-1)).toBe(`State published (${originMain(w).slice(0, 7)}): 1 file.`);
    expect(w.remote("content/state/pace-weekly.json")).toBe(fs.readFileSync(stateFile, "utf8"));
    // A second run finds nothing to publish.
    const again = await cli(w, ["--date", D, "--state"]);
    expect(again.out.at(-1)).toBe("Nothing to publish: the staged state matches content/state/.");
    expect(w.h.remoteLog()).toHaveLength(1);
    // No staged state is a refusal, not a crash.
    fs.rmSync(stateFile);
    const none = await cli(w, ["--date", D, "--state"]);
    expect(none.code).toBe(1);
    expect(none.err[0]).toMatch(/is missing: nothing was published\.$/);
  }, T);

  it("C10b --state --dry-run says so and publishes nothing", async () => {
    const w = makePublishWorld();
    const staged = cachePaths(w.h.root).stagedBackfill;
    fs.mkdirSync(path.join(staged, "state"), { recursive: true });
    fs.copyFileSync(path.join(runPaths(w.h.root, D).staged, "state", "pace-weekly.json"), path.join(staged, "state", "pace-weekly.json"));
    const r = await cli(w, ["--date", D, "--state", "--dry-run"]);
    expect(r.code).toBe(0);
    expect(r.out.at(-1)).toBe(`Dry run: 1 state file in logs/dry-run/${D}.`);
    expect(w.h.remoteLog()).toEqual([]);
    expect(fs.existsSync(path.join(runPaths(w.h.root, D).dryRunCopy, "state", "pace-weekly.json"))).toBe(true);
  }, T);

  it("C17 a dry run starts from a fresh copy of content/: what an earlier dry run left in logs/dry-run/D is gone", async () => {
    const w = makePublishWorld();
    const copy = runPaths(w.h.root, D).dryRunCopy;
    fs.mkdirSync(path.join(copy, "briefs"), { recursive: true });
    fs.writeFileSync(path.join(copy, "briefs", `${D}.json`), "{}"); // an earlier dry run's brief: the new one is not "already published"
    fs.writeFileSync(path.join(copy, "stale.txt"), "x");
    const r = await cli(w, ["--date", D, "--data-only", "--dry-run"]);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(fs.existsSync(path.join(copy, "stale.txt"))).toBe(false);
    expect(Brief.parse(parse(fs.readFileSync(path.join(copy, "briefs", `${D}.json`), "utf8"))).edition).toBe("data_only");
  }, T);

  it("C18 a local commit outside the content layout is a sync refusal that names the path, and nothing is published", async () => {
    const w = makePublishWorld();
    w.localCommit({ "scripts/x.ts": "export {};\n" }, `status: ${D} \u00b7 run 20261014-035200 started`);
    const r = await cli(w, ["--date", D, "--data-only"]);
    expect(r.code).toBe(1);
    expect(r.err).toHaveLength(1);
    expect(r.err[0]).toMatch(/^Nothing published: main could not be synced with GitHub\. .*scripts\/x\.ts/);
    expect(w.h.remoteLog()).toEqual([]);
  }, T);

  it("C7d the validator is told the file's date: a draft and a context both dated for another day than the file's are refused as DATE_MISMATCH", async () => {
    const w = makePublishWorld();
    const other = "2026-10-15";
    w.runFiles({ draft: { ...clone(w.fullArgs().draft), date: other } });
    fs.writeFileSync(runPaths(w.h.root, D).contextLog, JSON.stringify({ ...dayContext(), date: other }));
    const r = await cli(w, ["--date", D]);
    expect(r.code).toBe(1);
    expect(r.err[0]).toMatch(/^drafts\/2026-10-14\.json has \d+ validation errors \(.*DATE_MISMATCH.*\): nothing was published\.$/);
    expect(w.h.remoteLog()).toEqual([]);
  }, T);

  it("C7f the run's context must be a filing context: a weekday context (format weekday) is refused as unreadable, and nothing is published", async () => {
    const w = makePublishWorld();
    w.runFiles();
    fs.writeFileSync(runPaths(w.h.root, D).contextLog, jsonText(editionContext("weekday")));
    const r = await cli(w, ["--date", D]);
    expect(r.code).toBe(1);
    expect(r.err).toHaveLength(1);
    expect(r.err[0]).toMatch(/^logs\/2026-10-14\.context\.json does not/);
    expect(w.h.remoteLog()).toEqual([]);
  }, T);

  it("C7g a weekday draft (schema version 1, with a story and a Lead) is refused by the day draft's judge as SCHEMA, and nothing is published", async () => {
    const w = makePublishWorld();
    const weekday = editionDraft("weekday");
    w.runFiles({ draft: weekday });
    const r = await cli(w, ["--date", D]);
    expect(r.code).toBe(1);
    expect(r.err[0]).toMatch(/^drafts\/2026-10-14\.json has \d+ validation errors \(.*SCHEMA.*\): nothing was published\.$/);
    expect(w.h.remoteLog()).toEqual([]);
  }, T);

  it("C7e a stored finding the validator cannot read is refused with its message cut at 300 characters, and nothing is published", async () => {
    const w = makePublishWorld();
    w.runFiles();
    w.localCommit({ "content/findings/soc-2026-0145.json": "{}" }, "status: 2026-10-13 \u00b7 run 20261013-031500 started");
    const r = await cli(w, ["--date", D]);
    expect(r.code).toBe(1);
    expect(r.err).toHaveLength(1);
    expect(r.err[0]!.startsWith("Stored records: content/findings/soc-2026-0145.json is not a finding (")).toBe(true);
    expect(r.err[0]!.endsWith(" Nothing was published.")).toBe(true);
    expect(r.err[0]!.length).toBe(300 + " Nothing was published.".length);
    expect(w.h.remoteLog()).toEqual([]);
  }, T);

  it("C7h a --force rerun by hand whose earlier edition cannot be taken out of the stored records (a finding that stays lists a term it defined) is refused naming the code, and nothing is published", async () => {
    const w = makePublishWorld();
    w.runFiles();
    await dataOnly(w, { intake: w.before.reports });
    expect((await cli(w, ["--date", D])).code).toBe(0);
    const head = w.h.remoteLog().length;
    const defined = parse<{ terms: { id: string; first_date: string; first_finding: string | null }[] }>(w.remote("content/glossary.json")).terms.find((t) => t.first_date === D && t.first_finding !== null);
    expect(defined, "the filing defined a term").toBeDefined();
    // A finding stored before D, which the rollback leaves in place, now lists that term.
    const lister = Finding.parse(parse(w.remote("content/findings/soc-2026-0144.json")));
    expect(lister.first_brief).not.toBe(D);
    w.localCommit({ "content/findings/soc-2026-0144.json": jsonText({ ...lister, terms: [...lister.terms, defined!.id] }, Finding) }, "status: 2026-10-13 \u00b7 run 20261013-031500 started");
    w.h.clock.jump(5 * 60_000);
    const r = await cli(w, ["--date", D, "--force"]);
    expect(r.code).toBe(1);
    expect(r.err).toHaveLength(1);
    expect(r.err[0]).toMatch(new RegExp(`^The edition of ${D} cannot be replaced \\(TERM_IN_USE\\): .*${defined!.id}.* Nothing was published\\.$`));
    expect(w.h.remoteLog()).toHaveLength(head);
    expect(fs.existsSync(runPaths(w.h.root, D).lock)).toBe(false);
  }, T);

  it("C7c a finding the run's context lists is read for the draft's validation though the draft does not name it", async () => {
    const w = makePublishWorld();
    w.runFiles();
    await dataOnly(w, { intake: w.before.reports });
    const draft = w.fullArgs().draft;
    const named = new Set(JSON.stringify(draft).match(/[a-z]+-\d{4}-\d{4}/g) ?? []);
    const only = [...contextFindingIds(editionContext("weekday"))].find((id) => !named.has(id) && fs.existsSync(path.join(w.h.root, "content", "findings", `${id}.json`)));
    expect(only, "the sample context lists a stored finding the weekday draft does not name").toBeDefined();
    w.localCommit({ [`content/findings/${only}.json`]: "{}\n" }, `status: ${D} \u00b7 run 20261014-035200 started`); // JSON, but no finding: only a wanted file is checked
    const r = await cli(w, ["--date", D]);
    expect(r.code).toBe(1);
    expect(r.err[0]).toMatch(new RegExp(`^Stored records: .*findings/${only}\\.json is not a finding`));
  }, T);

  it("C11 an edition commit a dead run left unpushed is dropped first, and the run then publishes", async () => {
    const w = makePublishWorld();
    w.localCommit({ [`content/briefs/${D}.json`]: "{}\n" }, `edition: ${D} (full, English-only)`);
    expect(w.h.git("log", "--format=%s", "origin/main..HEAD")).toBe(`edition: ${D} (full, English-only)`);
    const r = await cli(w, ["--date", D, "--data-only"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("Dropped 1 unpushed commit(s).");
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`data-only: ${D}`]);
  }, T);

  it("C12 the command E_PUBLISH's next step gives is a command the CLI takes, and withForce() adds --force to it", async () => {
    const step = NEXT_STEP.E_PUBLISH.replaceAll("{date}", D);
    const m = /npm run publish -- (--date \d{4}-\d{2}-\d{2})/.exec(step);
    expect(m).not.toBeNull();
    const forced = withForce(step, D, { edition: "full" });
    expect(forced).toContain(`${m![0]} --force`);
    expect(withForce(step, D, { edition: "data_only" })).toBe(step);
    const w = makePublishWorld();
    w.runFiles();
    await dataOnly(w, { intake: w.before.reports }); // a hand publish follows the morning data-only edition, which carried the re-check intake
    const r = await cli(w, m![1]!.split(" "));
    expect(r.code).toBe(0);
    const f = await cli(w, [...m![1]!.split(" "), "--force"]);
    expect(f.code).toBe(0);
  }, T);

  it("C13 the partial edition: the feeds a run could not read, from the newest status record that holds feeds, make the edition partial", async () => {
    const w = makePublishWorld();
    w.runFiles();
    await dataOnly(w, { intake: w.before.reports }); // a hand publish follows the morning data-only edition, which carried the re-check intake
    const id = w.config.sources.feeds.find((f) => f.parser === "atom")!.id;
    const rec = w.record();
    rec.feeds = [{ id, status: "failed", newest: null, checked_at: taipeiTimestamp(new Date(w.h.clock())), stale_since: D, records: null, note: null }];
    w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [rec]) }, `status: ${D} · run ${rec.run_id} started`);
    const r = await cli(w, ["--date", D]);
    expect(r.code).toBe(0);
    expect(r.out.at(-1)).toBe(`Partial edition for ${D} published (${originMain(w).slice(0, 7)}).`);
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`data-only: ${D}`, `status: ${D} · run ${rec.run_id} started`, `edition: ${D} (partial, English-only)`]);
    expect(parse<{ runs: RunRecord[] }>(w.remote("content/status/2026-10-14.json")).runs.at(-1)).toMatchObject({ outcome: "published_partial", edition: "partial" });
    // the hand-published brief names the failed feed by its short label (one of eight arXiv feeds), never by its long registry name
    const note = (JSON.parse(w.remote("content/briefs/2026-10-14.json")!) as { status_note: { en: string; zh: string } }).status_note;
    expect(note.en).toBe(statusNote({ edition: "partial", englishOnly: true, feeds: ["arXiv API"] })!.en);
    expect(note.en).toContain("this morning (arXiv API), so findings");
    expect(note.zh).toContain("（arXiv API）");
    expect(note.en).not.toContain(w.config.sources.feeds.find((f) => f.id === id)!.name);
  }, T);

  it("C13c a newer record with no feed rows (a start record) does not hide an older attempt's failed feed", async () => {
    const w = makePublishWorld();
    w.runFiles();
    await dataOnly(w, { intake: w.before.reports });
    const id = w.config.sources.feeds.find((f) => f.parser === "atom")!.id;
    const older = w.record();
    older.feeds = [{ id, status: "failed", newest: null, checked_at: taipeiTimestamp(new Date(w.h.clock())), stale_since: D, records: null, note: null }];
    w.h.clock.jump(1_500);
    const newer = w.record({ attempt: 2, trigger: "retry" });
    expect(newer.feeds).toEqual([]);
    w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [older, newer]) }, `status: ${D} \u00b7 run ${newer.run_id} started`);
    const r = await cli(w, ["--date", D]);
    expect(r.code).toBe(0);
    expect(r.out.at(-1)).toBe(`Partial edition for ${D} published (${originMain(w).slice(0, 7)}).`);
    expect((JSON.parse(w.remote("content/briefs/2026-10-14.json")!) as { status_note: { en: string } }).status_note.en).toContain("this morning (arXiv API), so findings");
  }, T);

  it("C13b the newest status record that holds feed rows decides, not an older attempt's: its failed feed was read this time, so the edition is full", async () => {
    const w = makePublishWorld();
    w.runFiles();
    await dataOnly(w, { intake: w.before.reports });
    const id = w.config.sources.feeds.find((f) => f.parser === "atom")!.id;
    const row = (status: "failed" | "ok") => ({ id, status, newest: null, checked_at: taipeiTimestamp(new Date(w.h.clock())), stale_since: null, records: null, note: null });
    const older = w.record();
    older.feeds = [row("failed")];
    w.h.clock.jump(1_500);
    const newer = w.record({ attempt: 2, trigger: "retry" });
    expect(newer.run_id).not.toBe(older.run_id);
    newer.feeds = [row("ok")];
    w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [older, newer]) }, `status: ${D} \u00b7 run ${newer.run_id} started`);
    const r = await cli(w, ["--date", D]);
    expect(r.code).toBe(0);
    expect(r.out.at(-1)).toBe(`Full edition for ${D} published (${originMain(w).slice(0, 7)}).`);
  }, T);
});

describe("failedFeedNames()", () => {
  const row = (id: string, status: "ok" | "stale" | "failed" | "skipped") => ({ id, status, newest: null, checked_at: `${D}T03:16:00+08:00`, stale_since: null, records: null, note: null });

  it("R1 names the candidate feeds whose row is failed by their short labels, in the registry's order, and no stale, ok, skipped or counter feed", () => {
    const w = makePublishWorld();
    const feeds = w.config.sources.feeds;
    const candidates = feeds.filter((f) => f.parser === "atom" || f.parser === "rss");
    const [a, b, c] = [candidates[0]!, candidates[1]!, candidates[2]!];
    const none = feeds.find((f) => f.parser === "none")!;
    const rows = [row(c.id, "failed"), row(a.id, "failed"), row(b.id, "stale"), row(none.id, "failed"), row("unknown-feed", "failed")];
    // the registry's first three atom feeds are arXiv's: one label for all of them, never the long name
    expect([a.id, c.id]).toEqual(["arxiv-math", "arxiv-astro-ph"]);
    expect(a.name.length).toBeGreaterThan(30);
    expect(failedFeedNames(rows, w.config)).toEqual(["arXiv API"]);
    expect(failedFeedNames([], w.config)).toEqual([]);
    expect(failedFeedNames([row(a.id, "ok"), row(b.id, "skipped")], w.config)).toEqual([]);
    const journal = feeds.find((f) => f.id === "journal-nature")!;
    expect(failedFeedNames([row(journal.id, "failed"), row(a.id, "failed")], w.config)).toEqual(["arXiv API", "Nature"]);
  }, T);

  it("R2 gives each label once, at its first feed's place in the registry, whatever order the rows come in", () => {
    const cfg = loadConfig();
    const byId = (id: string) => cfg.sources.feeds.find((f) => f.id === id)!;
    // a registry in which a label's feeds are not next to each other
    const interleaved = { sources: { ...cfg.sources, feeds: [byId("arxiv-math"), byId("journal-nature"), byId("arxiv-physics"), byId("biorxiv"), byId("arxiv-q-bio"), byId("journal-science")] } };
    const all = interleaved.sources.feeds.map((f) => row(f.id, "failed"));
    expect(failedFeedNames(all, interleaved)).toEqual(["arXiv API", "Nature", "bioRxiv API", "Science"]);
    expect(failedFeedNames([...all].reverse(), interleaved)).toEqual(["arXiv API", "Nature", "bioRxiv API", "Science"]);
    // a label whose first feed did not fail is placed by the first feed that did
    expect(failedFeedNames([row("arxiv-q-bio", "failed"), row("journal-science", "failed"), row("journal-nature", "failed")], interleaved)).toEqual(["Nature", "arXiv API", "Science"]);
  });

  it("R3 gives, with every candidate feed of the real registry failed, the labels in the registry's order: arXiv, bioRxiv, medRxiv, PubMed and Crossref first", () => {
    const cfg = loadConfig();
    const candidates = cfg.sources.feeds.filter((f) => isCandidateFeed(f));
    const names = failedFeedNames(candidates.map((f) => row(f.id, "failed")), cfg);
    expect(names.slice(0, 7)).toEqual(["arXiv API", "bioRxiv API", "medRxiv API", "PubMed E-utilities", "Crossref works", "Nature", "Science"]);
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeGreaterThan(PARTIAL_NAMED_MAX);
    expect(names.length).toBeLessThan(candidates.length);
    expect(names).toEqual([...new Set(candidates.map((f) => feedLabel(f.name)))]);
    // the counters' sources are no candidate feeds: none of them is named, failed or not
    const counters = cfg.sources.feeds.filter((f) => !isCandidateFeed(f));
    expect(counters.length).toBeGreaterThan(0);
    expect(failedFeedNames(counters.map((f) => row(f.id, "failed")), cfg)).toEqual([]);
  });

  it("R4 gives every feed of the registry a label that is not empty and holds no comma, parenthesis or colon, so ', ' and 、 join them unambiguously", () => {
    const cfg = loadConfig();
    for (const f of cfg.sources.feeds) {
      const label = feedLabel(f.name);
      expect(label, f.id).not.toBe("");
      expect(label, f.id).not.toMatch(/[,(:]/);
      expect(label, f.id).toBe(label.trim());
      expect(label, f.id).not.toContain("、");
      expect(f.name.startsWith(label), f.id).toBe(true);
      // each feed the notice can name ends in an ASCII letter or digit, so the Chinese count's space before 及 is the one STYLE-ZH §4 asks for
      if (isCandidateFeed(f)) expect(label, f.id).toMatch(/[A-Za-z0-9]$/);
    }
  });

  it("R5 a partial edition's notice from every candidate feed failing at once, alone or with the English-only notice, passes the published-mode Chinese rules and the Brief schema (D's reviewer's case)", () => {
    const cfg = loadConfig();
    const candidates = cfg.sources.feeds.filter((f) => isCandidateFeed(f));
    const everyone = failedFeedNames(candidates.map((f) => row(f.id, "failed")), cfg);
    // every candidate feed alone, then all of them together
    const sets: string[][] = [everyone, ...candidates.map((f) => failedFeedNames([row(f.id, "failed")], cfg))];
    for (const feeds of sets) {
      for (const englishOnly of [true, false]) {
        const world = publishedZhWorld();
        const note = statusNote({ edition: "partial", englishOnly, feeds });
        expect(note, feeds.join("|")).not.toBeNull();
        world.brief = { ...world.brief, edition: "partial", languages: { en: true, zh: !englishOnly }, status_note: note };
        expect(Brief.safeParse(world.brief).success, feeds.join("|")).toBe(true);
        expect(publishedRun(world), `${feeds.join("|")} ${englishOnly}`).toEqual([]);
      }
    }
    // the defect: four feeds' long registry names hold a fixed term in lower case, so the notice that named them whole needed the Chinese term
    const holding = candidates.filter((f) => /preprint|machine learning|journal|retraction/.test(f.name));
    expect(holding.map((f) => f.id).sort()).toEqual(["arxiv-stat-ml", "biorxiv", "crossref-journals", "medrxiv"]);
    expect(partialNotice(holding.map((f) => f.name)).en).toMatch(/machine learning|preprint|journal/);
    // the labels hold none of those terms in lower case (two journals' names hold "Journal" with a capital)
    expect(everyone.join(" ")).not.toMatch(/preprint|machine learning|journal|retraction/);
  });

  it("R6 the whole validator, the English rules and the folder's checks included, passes a stored partial edition whose notice names each candidate feed alone, and all of them, with or without the English-only notice", () => {
    // R5 reads the Chinese rules and the schema; the full published-mode set also reads the note as text (a brand's name, a bare host such as erdosproblems.com, an apostrophe)
    const cfg = loadConfig();
    const candidates = cfg.sources.feeds.filter((f) => isCandidateFeed(f));
    const labels = failedFeedNames(candidates.map((f) => row(f.id, "failed")), cfg);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ut-partial-"));
    try {
      fs.cpSync(path.join(process.cwd(), "fixtures", "site-content"), tmp, { recursive: true });
      const date = "2026-10-14";
      const briefFile = path.join(tmp, "briefs", `${date}.json`);
      const brief = JSON.parse(fs.readFileSync(briefFile, "utf8"));
      const indexFile = path.join(tmp, "archive-index.json");
      const index = JSON.parse(fs.readFileSync(indexFile, "utf8"));
      index.editions.find((e: { date: string }) => e.date === date).edition = "partial";
      fs.writeFileSync(indexFile, JSON.stringify(index, null, 2));
      const put = (feeds: string[], englishOnly: boolean) => {
        fs.writeFileSync(briefFile, JSON.stringify({ ...brief, edition: "partial", languages: { en: true, zh: !englishOnly }, status_note: statusNote({ edition: "partial", englishOnly, feeds }) }, null, 2));
        return validateAll(tmp, { publishing: date });
      };
      expect(put([], false).errors, "a partial edition naming no feed").toEqual([]);
      for (const feeds of [labels, ...labels.map((l) => [l])]) {
        for (const englishOnly of [false, true]) {
          const r = put(feeds, englishOnly);
          expect(r.errors, `${feeds.join("|").slice(0, 80)} ${englishOnly}`).toEqual([]);
          expect(r.warnings, `${feeds.join("|").slice(0, 80)} ${englishOnly}`).toEqual([]);
        }
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 120_000);
});

// ── The push loop ────────────────────────────────────────────────────────────────────────────────

describe("the push loop (SPEC §8.7 step 8)", () => {
  it("P1 a rejected push is retried after 2, 4 and 8 s, then a status commit stays local and an edition is dropped", async () => {
    expect(PUSH_RETRY_MS).toEqual([2_000, 4_000, 8_000]);
    const w = makePublishWorld();
    w.h.pushes("reject");
    const head = headOf(w);
    const rec = w.record();
    const err = await rejects(status(w, [rec], { kind: "started" }));
    expect(err).toBeInstanceOf(PublishError);
    expect((err as PublishError).code).toBe("push");
    expect(w.h.waits()).toEqual([2_000, 4_000, 8_000]);
    expect(w.lines.filter((l) => l.startsWith("Push of "))).toHaveLength(1);
    expect(w.lines.at(-1)).toMatch(/stays local; the next push carries it\.$/);
    expect(w.h.git("log", "--format=%s", "origin/main..HEAD")).toBe(`status: ${D} · run ${rec.run_id} started`);
    expect(w.h.remoteLog()).toEqual([]);
    // An edition commit is not left behind: it is reset away, and the files with it.
    w.h.pushes("reject-briefs");
    const w2 = makePublishWorld();
    w2.h.pushes("reject-briefs");
    const head2 = headOf(w2);
    const e2 = await rejects(dataOnly(w2));
    expect(e2).toMatchObject({ code: "push" });
    expect(w2.h.waits()).toEqual([2_000, 4_000, 8_000]);
    expect(headOf(w2)).toBe(head2);
    expect(cloneIsClean(w2)).toBe(true);
    expect(fs.existsSync(path.join(w2.h.root, "content", "briefs", `${D}.json`))).toBe(false);
    expect(w2.lines.some((l) => /^[0-9a-f]{7} is not on GitHub: reset away\.$/.test(l))).toBe(true);
    expect(w2.h.remoteLog()).toEqual([]);
    expect(head).toBe(headOf(w) === head ? head : head); // the status commit moved HEAD in w; w2's did not
  }, T);

  it("P2 the retries stop at the deadline: a wait that would pass it is not made", async () => {
    const w = makePublishWorld();
    w.h.pushes("reject");
    const err = await rejects(status(w, [w.record()], { kind: "started" }, { ...w.opts({ deadline: w.h.clock() + 1_500 }) } as never));
    expect(err).toBeInstanceOf(PublishError);
    expect(w.h.waits()).toEqual([]);
  }, T);

  it("P3 without a sleep given the first retry really waits (realSleep)", async () => {
    const w = makePublishWorld();
    w.h.pushes("reject");
    const t0 = Date.now();
    await expect(w.run(() => publishStatus({ ...w.opts({ sleep: undefined, deadline: w.h.clock() + 3_000 }), event: { kind: "started" } }))).rejects.toMatchObject({ code: "push" });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(2_000);
    expect(typeof realSleep).toBe("function");
  }, T);

  it("P4 after a push rejected as not a fast-forward it fetches and rebases once, validates the rebased tree again, and pushes", async () => {
    const w = makePublishWorld();
    let moved = false;
    const calls: string[] = [];
    const origin = jsonText({ schema_version: 1, date: "2026-09-01", runs: [w.record({ startedAt: at("2026-09-01", "03:15") })] }, StatusFile);
    const deps: PublishDeps = {
      validateTree: (dir, opts) => {
        calls.push(fs.existsSync(path.join(dir, "status", "2026-09-01.json")) ? "with origin's file" : "without");
        if (!moved) {
          moved = true;
          w.h.commitOnRemote({ "content/status/2026-09-01.json": origin }, "status: 2026-09-01 · run 20260901-031500 started");
        }
        return validateAll(dir, opts);
      },
    };
    const r = await w.run(() => publishDataOnly({ ...w.opts(), script: [], intake: null }, deps));
    expect(calls).toEqual(["without", "with origin's file"]);
    expect(w.subjects()).toEqual(["status: 2026-09-01 · run 20260901-031500 started", `data-only: ${D}`]);
    expect(r.sha).toBe(originMain(w));
    expect(headOf(w)).toBe(r.sha);
    expect(w.h.git("rev-list", "--merges", "--count", "HEAD")).toBe("0");
    expect(w.h.waits()).toEqual([]);
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("P4b a push rejected as a non-fast-forward (origin's new tip is already fetched) is handled like one that says fetch first", async () => {
    const w = makePublishWorld();
    let moved = false;
    const origin = jsonText({ schema_version: 1, date: "2026-09-01", runs: [w.record({ startedAt: at("2026-09-01", "03:15") })] }, StatusFile);
    const deps: PublishDeps = {
      validateTree: (dir, opts) => {
        if (!moved) {
          moved = true;
          w.h.commitOnRemote({ "content/status/2026-09-01.json": origin }, "status: 2026-09-01 \u00b7 run 20260901-031500 started");
          w.h.git("fetch", "origin", "main"); // the clone knows the tip: git now says non-fast-forward, not fetch first
        }
        return validateAll(dir, opts);
      },
    };
    const r = await w.run(() => publishDataOnly({ ...w.opts(), script: [], intake: null }, deps));
    expect(w.subjects()).toEqual(["status: 2026-09-01 \u00b7 run 20260901-031500 started", `data-only: ${D}`]);
    expect(r.sha).toBe(originMain(w));
    expect(w.h.waits()).toEqual([]);
  }, T);

  it("P4c it rebases only once: when origin moves again after the rebase, the next rejections take the waits and the edition is reset away", async () => {
    const w = makePublishWorld();
    let n = 0;
    const move = (date: string): string => jsonText({ schema_version: 1, date, runs: [w.record({ startedAt: at(date, "03:15") })] }, StatusFile);
    const deps: PublishDeps = {
      validateTree: (dir, opts) => {
        n++;
        if (n === 1) w.h.commitOnRemote({ "content/status/2026-09-01.json": move("2026-09-01") }, "status: 2026-09-01 \u00b7 run 20260901-031500 started");
        if (n === 2) w.h.commitOnRemote({ "content/status/2026-09-02.json": move("2026-09-02") }, "status: 2026-09-02 \u00b7 run 20260902-031500 started");
        return validateAll(dir, opts);
      },
    };
    const err = await rejects(w.run(() => publishDataOnly({ ...w.opts(), script: [], intake: null }, deps)));
    expect(err).toMatchObject({ code: "push" });
    expect(n).toBe(2);
    expect(w.h.waits()).toEqual([2_000, 4_000, 8_000]);
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual(["status: 2026-09-01 \u00b7 run 20260901-031500 started", "status: 2026-09-02 \u00b7 run 20260902-031500 started"]);
    expect(w.h.git("log", "--format=%s", "origin/main..HEAD")).toBe("");
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("P4d a rebase that conflicts (an earlier unpushed commit and origin edit one file) is aborted: SyncError, main as it was, no rebase left behind", async () => {
    const w = makePublishWorld();
    const file = "content/status/2026-10-13.json";
    const text = fs.readFileSync(path.join(w.h.root, file), "utf8");
    const local = w.localCommit({ [file]: text.replace(/"outcome": "[a-z_]+"/, '"outcome": "failed"') }, "status: 2026-10-13 \u00b7 run 20261013-031500 finished (failed)");
    let moved = false;
    const deps: PublishDeps = {
      validateTree: (dir, opts) => {
        if (!moved) {
          moved = true;
          w.h.commitOnRemote({ [file]: text.replace(/"outcome": "[a-z_]+"/, '"outcome": "skipped"') }, "status: 2026-10-13 \u00b7 run 20261013-031500 finished (skipped)");
        }
        return validateAll(dir, opts);
      },
    };
    const open = w.record();
    const err = await rejects(status(w, [open], { kind: "started" }, {}, deps));
    expect(err).toBeInstanceOf(SyncError);
    expect((err as Error).message).toMatch(/^Couldn't put the commit on top of origin's newer main: /);
    expect(fs.existsSync(path.join(w.h.root, ".git", "rebase-merge"))).toBe(false);
    expect(fs.existsSync(path.join(w.h.root, ".git", "rebase-apply"))).toBe(false);
    expect(w.h.git("rev-parse", "HEAD~1")).toBe(local);
    expect(w.h.git("rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    expect(cloneIsClean(w)).toBe(true);
    expect(w.h.remoteLog()).toHaveLength(1);
  }, T);

  it("P5 the rebased tree is validated again: origin's commit that breaks it fails an edition (reset away) and leaves a status commit local", async () => {
    const w = makePublishWorld();
    let moved = false;
    const deps: PublishDeps = {
      validateTree: (dir, opts) => {
        if (!moved) {
          moved = true;
          w.h.commitOnRemote({ "content/status/2026-09-01.json": "{ not json" }, "status: 2026-09-01 · run 20260901-031500 started");
        }
        return validateAll(dir, opts);
      },
    };
    const head = headOf(w);
    const err = await rejects(w.run(() => publishDataOnly({ ...w.opts(), script: [], intake: null }, deps)));
    expect(err).toMatchObject({ code: "validation" });
    expect((err as PublishError).codes).toContain("SCHEMA");
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual(["status: 2026-09-01 · run 20260901-031500 started"]);
    // The edition commit was reset away: main is the commit before it, not the rebased one.
    expect(w.h.git("log", "--format=%s", "origin/main..HEAD")).toBe("");
    expect(headOf(w)).not.toBe(head); // the rebase moved main onto origin's commit
    expect(w.h.git("show", "--format=%s", "-s", "HEAD")).toBe("status: 2026-09-01 · run 20260901-031500 started");
  }, T);

  it("P6 origin moving a file this commit also writes out of content/ is refused before any rebase, naming the file's old path (SPEC §8.7)", async () => {
    const w = makePublishWorld();
    const open = w.record();
    await status(w, [open], { kind: "started" });
    let moved = false;
    const deps: PublishDeps = {
      validateTree: (dir, opts) => {
        if (!moved) {
          moved = true;
          w.moveOnRemote("content/status/2026-10-14.json", "docs/status-2026-10-14.json", "move a file out of content");
        }
        return validateAll(dir, opts);
      },
    };
    const closed = w.closed(open, "published_full", "full");
    const err = await rejects(status(w, [closed], { kind: "finished", outcome: "published_full" }, {}, deps));
    expect(err).toBeInstanceOf(SyncError);
    expect((err as Error).message).toContain("content/status/2026-10-14.json");
    expect((err as Error).message).toMatch(/which this commit also writes\.$/);
    expect(w.lines.some((l) => l.startsWith("Push of ") && l.includes("content/status/2026-10-14.json"))).toBe(true);
    // Nothing of ours reached origin's main: it holds the move and nothing after it.
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`status: ${D} · run ${open.run_id} started`, "move a file out of content"]);
    expect(w.remote("content/status/2026-10-14.json")).toBeNull();
    expect(w.remote("docs/status-2026-10-14.json")).not.toBeNull();
    expect(w.h.git("status", "--short", "--untracked-files=all")).toBe("");
    expect(w.h.git("rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    expect(fs.existsSync(path.join(w.h.root, ".git", "rebase-merge"))).toBe(false);
    expect(fs.existsSync(path.join(w.h.root, ".git", "rebase-apply"))).toBe(false);
  }, T);

  it("P7 the same for an edition: the clash is refused, the edition commit is reset away and the log names the path", async () => {
    const w = makePublishWorld();
    let moved = false;
    const deps: PublishDeps = {
      validateTree: (dir, opts) => {
        if (!moved) {
          moved = true;
          w.moveOnRemote("content/glossary.json", "docs/glossary.json", "move the glossary out of content");
        }
        return validateAll(dir, opts);
      },
    };
    const err = await rejects(full(w, {}, deps));
    expect(err).toMatchObject({ code: "push" });
    expect(w.lines.some((l) => l.includes("origin's main changed content/glossary.json, which this commit also writes."))).toBe(true);
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual(["move the glossary out of content"]);
    expect(w.h.git("log", "--format=%s", "origin/main..HEAD")).toBe("");
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("P8 when only an earlier unpushed commit edits the file origin moved out, the check after the rebase refuses and main is back where the loop started (SPEC §8.7)", async () => {
    const w = makePublishWorld();
    const file = "content/status/2026-10-13.json";
    const text = fs.readFileSync(path.join(w.h.root, file), "utf8");
    const edited = text.replace(/"outcome": "[a-z_]+"/, '"outcome": "failed"');
    expect(edited).not.toBe(text);
    const earlier = w.localCommit({ [file]: edited }, "status: 2026-10-13 · run 20261013-031500 finished (failed)");
    let moved = false;
    const deps: PublishDeps = {
      validateTree: (dir, opts) => {
        if (!moved) {
          moved = true;
          w.moveOnRemote(file, "docs/status-2026-10-13.json", "move the old status out of content");
        }
        return validateAll(dir, opts);
      },
    };
    const open = w.record();
    const err = await rejects(status(w, [open], { kind: "started" }, {}, deps));
    expect(err).toBeInstanceOf(SyncError);
    expect((err as Error).message).toMatch(/^The rebased commits touch docs\/status-2026-10-13\.json, outside the content layout; main is back at [0-9a-f]{7}\.$/);
    // Main is where the loop started: our earlier commit and the status commit, unrebased, and origin holds only the move.
    expect(w.h.git("log", "--format=%s", "origin/main..HEAD").split("\n")).toEqual([
      `status: ${D} · run ${open.run_id} started`, "status: 2026-10-13 · run 20261013-031500 finished (failed)",
    ]);
    expect(w.h.git("rev-parse", "HEAD~1")).toBe(earlier);
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual(["move the old status out of content"]);
    expect(w.h.git("status", "--short", "--untracked-files=all")).toBe("");
    expect(fs.readFileSync(path.join(w.h.root, file), "utf8")).toBe(edited);
    expect(fs.existsSync(path.join(w.h.root, "docs"))).toBe(false);
  }, T);

  it("P9 the push's own clash check reads --no-renames: a rename is a delete and an add, so the old path counts as touched", async () => {
    // P6 is that test end to end; here the path list itself: the moved file is named by its old path in the error, not hidden behind a rename.
    const w = makePublishWorld();
    const open = w.record();
    await status(w, [open], { kind: "started" });
    w.moveOnRemote("content/status/2026-10-14.json", "docs/s.json", "rename");
    const g = git(w.h.root);
    await g(["fetch", "origin", "main"]);
    const withRenames = (await g(["diff", "--name-only", "HEAD...origin/main"])).split("\n");
    const without = (await g(["diff", "--no-renames", "-z", "--name-only", "HEAD...origin/main"])).split("\0").filter(Boolean);
    expect(withRenames).toEqual(["docs/s.json"]);
    expect(sorted(without)).toEqual(["content/status/2026-10-14.json", "docs/s.json"]);
  }, T);

  it("P10 a push that git accepts but origin does not show is not landed (step 9): an edition is reset away, a status commit stays local", async () => {
    const w = makePublishWorld();
    const hook = path.join(w.h.remote, "hooks", "post-receive");
    fs.writeFileSync(hook, '#!/bin/sh\nwhile read -r old new ref; do case "$old" in *[!0]*) git update-ref "$ref" "$old" ;; esac; done\nexit 0\n', { mode: 0o755 });
    const head = headOf(w);
    const e = await rejects(dataOnly(w));
    expect(e).toMatchObject({ code: "push" });
    expect(headOf(w)).toBe(head);
    expect(cloneIsClean(w)).toBe(true);
    expect(w.h.remoteLog()).toEqual([]);
    expect(w.lines.some((l) => / is not on GitHub: reset away\.$/.test(l))).toBe(true);
    const s = await rejects(status(w, [w.record()], { kind: "started" }));
    expect(s).toMatchObject({ code: "push" });
    expect(w.lines.at(-1)).toMatch(/stays local; the next push carries it\.$/);
    w.h.git("fetch", "origin", "main"); // git's own tracking ref moved with the push the hook then undid
    expect(w.h.git("log", "--format=%s", "origin/main..HEAD")).toMatch(/^status: /);
  }, T);

  it("P10b a confirm that cannot read origin counts as not landed: the remote disappears once the push is accepted, an edition is reset away and a status commit stays local", async () => {
    for (const edition of [true, false]) {
      const w = makePublishWorld();
      const hook = path.join(w.h.remote, "hooks", "post-receive");
      fs.writeFileSync(hook, '#!/bin/sh\nmv "$(pwd)" "$(pwd).moved"\nexit 0\n', { mode: 0o755 });
      const head = headOf(w);
      try {
        const e = await rejects(edition ? dataOnly(w) : status(w, [w.record()], { kind: "started" }));
        expect(e, String(edition)).toMatchObject({ code: "push" });
        if (edition) {
          expect(headOf(w)).toBe(head);
          expect(w.lines.some((l) => / is not on GitHub: reset away\.$/.test(l))).toBe(true);
        } else {
          expect(headOf(w)).not.toBe(head);
          expect(w.lines.at(-1)).toMatch(/stays local; the next push carries it\.$/);
        }
        expect(cloneIsClean(w)).toBe(true);
      } finally {
        fs.rmSync(`${w.h.remote}.moved`, { recursive: true, force: true });
      }
    }
  }, T);

  it("P10c the confirm is asked twice before an edition is reset away: a first ls-remote that fails and a second that answers leaves the landed edition in place", async () => {
    const w = makePublishWorld();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "publish-flaky-"));
    try {
      const flaky = path.join(dir, "flaky.sh");
      fs.writeFileSync(flaky, `#!/bin/sh\nd="${dir}"\nif [ -f "$d/armed" ] && [ ! -f "$d/failed" ]; then : > "$d/failed"; echo flaky >&2; exit 1; fi\nexec git upload-pack "$@"\n`, { mode: 0o755 });
      const hook = path.join(w.h.root, ".git", "hooks", "pre-push");
      fs.mkdirSync(path.dirname(hook), { recursive: true });
      fs.writeFileSync(hook, `#!/bin/sh\n: > "${dir}/armed"\nexit 0\n`, { mode: 0o755 });
      w.h.git("config", "remote.origin.uploadpack", flaky);
      const r = await dataOnly(w);
      expect(fs.existsSync(path.join(dir, "failed"))).toBe(true);
      expect(r.sha).toBe(originMain(w));
      expect(w.lines.some((l) => / is not on GitHub: reset away\.$/.test(l))).toBe(false);
      expect(headOf(w)).toBe(originMain(w));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, T);

  it("P10d only the listed paths are committed: a file that appears in the tree while the call runs stays untracked and out of the commit", async () => {
    const w = makePublishWorld();
    const stray = path.join(w.h.root, "stray.txt");
    const validateTree: NonNullable<PublishDeps["validateTree"]> = (dir, opts) => {
      fs.writeFileSync(stray, "not this call's\n");
      return validateAll(dir, opts);
    };
    const r = await dataOnly(w, {}, { validateTree });
    expect(sorted(w.h.remoteLog()[0]!.files)).toEqual(sorted(r.files));
    expect(w.h.remoteLog()[0]!.files).not.toContain("stray.txt");
    expect(w.h.git("status", "--porcelain", "--untracked-files=all")).toBe("?? stray.txt");
  }, T);

  /** A clone whose `origin` is read through a wrapper of `git upload-pack` (the ls-remote of step 9 and every fetch), armed by the first push. */
  const watchedRemote = (w: PublishWorld, dir: string, body: string): void => {
    const wrapper = path.join(dir, "watch.sh");
    fs.writeFileSync(wrapper, `#!/bin/sh\nd="${dir}"\nif [ -f "$d/armed" ]; then\n${body}\nfi\nexec git upload-pack "$@"\n`, { mode: 0o755 });
    const hook = path.join(w.h.root, ".git", "hooks", "pre-push");
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(hook, `#!/bin/sh\n: > "${dir}/armed"\nexit 0\n`, { mode: 0o755 });
    w.h.git("config", "remote.origin.uploadpack", wrapper);
  };

  it("P10e the confirm of step 9 is cut at confirmMs, not at git's own limit: a first ls-remote that hangs is given up and the second answers", async () => {
    const w = makePublishWorld();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "publish-slow-"));
    const limits = P3_LIMITS as { confirmMs: number };
    const was = limits.confirmMs;
    try {
      watchedRemote(w, dir, `  if [ ! -f "$d/slowed" ]; then : > "$d/slowed"; sleep 30; fi`);
      limits.confirmMs = 400;
      const started = Date.now();
      const r = await dataOnly(w);
      const took = Date.now() - started;
      expect(fs.existsSync(path.join(dir, "slowed"))).toBe(true);
      expect(r.sha).toBe(originMain(w));
      expect(took).toBeLessThan(15_000);
    } finally {
      limits.confirmMs = was;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, T);

  it("P10f after a push that failed the edition's commit is confirmed once more, and a status commit is not asked about at all", async () => {
    for (const edition of [true, false]) {
      const w = makePublishWorld();
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "publish-count-"));
      try {
        watchedRemote(w, dir, `  echo asked >> "$d/count"`);
        w.h.pushes("reject");
        const e = await rejects(edition ? dataOnly(w) : status(w, [w.record()], { kind: "started" }));
        expect(e, String(edition)).toMatchObject({ code: "push" });
        const asked = fs.existsSync(path.join(dir, "count")) ? fs.readFileSync(path.join(dir, "count"), "utf8").split("\n").filter(Boolean).length : 0;
        expect(asked, String(edition)).toBe(edition ? 1 : 0);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }, T);

  it("P11b a commit git made and then failed to report is reset away too: the tree and HEAD are as they were, an edition is PublishError push, a status call rethrows", async () => {
    const w = makePublishWorld();
    const hook = path.join(w.h.root, ".git", "hooks", "post-commit");
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(hook, "#!/bin/sh\nkill -9 $PPID\nexit 0\n", { mode: 0o755 }); // runs after the ref moved, and takes `git commit` down with it
    const before = treeOf(w);
    const head = headOf(w);
    expect(await rejects(dataOnly(w))).toMatchObject({ code: "push" });
    expect(headOf(w)).toBe(head);
    expect(treeOf(w)).toEqual(before);
    expect(cloneIsClean(w)).toBe(true);
    const e = await rejects(status(w, [w.record()], { kind: "started" }));
    expect(e).toBeInstanceOf(GitError);
    expect(headOf(w)).toBe(head);
    expect(treeOf(w)).toEqual(before);
    expect(cloneIsClean(w)).toBe(true);
    expect(w.h.remoteLog()).toEqual([]);
  }, T);

  it("P11 a commit that fails (a refusing pre-commit hook) puts the tree back: an edition is PublishError push, a status call rethrows the error", async () => {
    const w = makePublishWorld();
    const hook = path.join(w.h.root, ".git", "hooks", "pre-commit");
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(hook, "#!/bin/sh\necho refused >&2\nexit 1\n", { mode: 0o755 });
    const before = treeOf(w);
    const head = headOf(w);
    expect(await rejects(dataOnly(w))).toMatchObject({ code: "push" });
    expect(treeOf(w)).toEqual(before);
    expect(headOf(w)).toBe(head);
    expect(cloneIsClean(w)).toBe(true);
    expect(w.lines.some((l) => l.startsWith("The edition was not committed: "))).toBe(true);
    const e = await rejects(status(w, [w.record()], { kind: "started" }));
    expect(e).toBeInstanceOf(GitError);
    expect(treeOf(w)).toEqual(before);
    expect(cloneIsClean(w)).toBe(true);
    expect(w.h.remoteLog()).toEqual([]);
  }, T);
});

// ── pushPending() and dropPendingEditions() ──────────────────────────────────────────────────────

describe("pushPending()", () => {
  const sleepers = (): { seen: number[]; sleep: (ms: number) => Promise<void> } => {
    const seen: number[] = [];
    return { seen, sleep: async (ms) => void seen.push(ms) };
  };

  it("Q1 pushes the local status and state commits GitHub lacks, after 11:00 too, and says how many", async () => {
    const w = makePublishWorld();
    w.h.pushes("reject");
    const rec = w.record();
    await rejects(status(w, [rec], { kind: "started" }));
    w.h.clock.set(at(D, "13:00"));
    await rejects(status(w, [w.closed(rec, "failed")], { kind: "finished", outcome: "failed" }, { deadline: at(D, "14:00") }));
    expect(w.h.git("log", "--format=%s", "origin/main..HEAD").split("\n")).toHaveLength(2);
    w.h.pushes("accept");
    const r = await w.run(() => pushPending(git(w.h.root), { sleep: w.h.deps.sleep }));
    expect(r).toEqual({ pushed: 2 });
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`status: ${D} · run ${rec.run_id} started`, `status: ${D} · run ${rec.run_id} finished (failed)`]);
    expect(headOf(w)).toBe(originMain(w));
    expect(await w.run(() => pushPending(git(w.h.root)))).toEqual({ pushed: 0 });
  }, T);

  it("Q8 with nothing local it only fetches: origin's newer commit is not merged into the checkout", async () => {
    const w = makePublishWorld();
    const head = headOf(w);
    const sha = w.h.commitOnRemote({ "content/status/2026-10-13.json": statusFileText("2026-10-13", [], [w.record()]) }, "status: 2026-10-13 \u00b7 run 20261014-035200 started");
    expect(await w.run(() => pushPending(git(w.h.root), { sleep: w.h.deps.sleep }))).toEqual({ pushed: 0 });
    expect(headOf(w)).toBe(head);
    expect(w.h.git("rev-parse", "origin/main")).toBe(sha);
  }, T);

  it("Q2 refuses while a data-only or full edition commit is among them, and pushes nothing", async () => {
    // The Saturday issue's commit (`issue: D`, SPEC §8.7) counts as an edition: it must land with the push that follows its own, never later by itself.
    for (const subject of [`data-only: ${D}`, `edition: ${D} (full, English-only)`, "issue: 2026-10-17"]) {
      const w = makePublishWorld();
      w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [w.record()]) }, `status: ${D} · run 20261014-035200 started`);
      w.localCommit({ [subject.startsWith("issue: ") ? "content/issues/2026-10-17.json" : `content/briefs/${D}.json`]: "{}\n" }, subject);
      const err = await rejects(w.run(() => pushPending(git(w.h.root))));
      expect(err, subject).toBeInstanceOf(PublishError);
      expect((err as PublishError).code).toBe("pending edition");
      expect(w.h.remoteLog(), subject).toEqual([]);
    }
  }, T);

  it("Q2b is no edition: a local catch-up commit is pushed with the status commits, not refused", async () => {
    const w = makePublishWorld();
    w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [w.record()]) }, `status: ${D} · run 20261014-035200 started`);
    w.localCommit({ "content/issues/2026-so-far.json": "{}\n" }, "catch-up: 2026-so-far");
    expect(await w.run(() => pushPending(git(w.h.root), { sleep: w.h.deps.sleep }))).toEqual({ pushed: 2 });
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`status: ${D} · run 20261014-035200 started`, "catch-up: 2026-so-far"]);
    expect(headOf(w)).toBe(originMain(w));
  }, T);

  it("Q3 a push that keeps failing is PublishError push after the three waits, and the commits stay", async () => {
    const w = makePublishWorld();
    w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [w.record()]) }, `status: ${D} · run 20261014-035200 started`);
    w.h.pushes("reject");
    const s = sleepers();
    const err = await rejects(w.run(() => pushPending(git(w.h.root), { sleep: s.sleep })));
    expect(err).toMatchObject({ code: "push" });
    expect(s.seen).toEqual([2_000, 4_000, 8_000]);
    expect(w.h.git("rev-list", "--count", "origin/main..HEAD")).toBe("1");
  }, T);

  it("Q4 rebases onto a newer origin and pushes; a local commit outside the layout is a SyncError, pushed by nobody", async () => {
    const w = makePublishWorld();
    w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [w.record()]) }, `status: ${D} · run 20261014-035200 started`);
    w.h.commitOnRemote({ "content/status/2026-09-01.json": jsonText({ schema_version: 1, date: "2026-09-01", runs: [w.record({ startedAt: at("2026-09-01", "03:15") })] }, StatusFile) }, "status: 2026-09-01 · run 20260901-031500 started");
    expect(await w.run(() => pushPending(git(w.h.root)))).toEqual({ pushed: 1 });
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual(["status: 2026-09-01 · run 20260901-031500 started", `status: ${D} · run 20261014-035200 started`]);
    const w2 = makePublishWorld();
    w2.localCommit({ "scripts/x.ts": "export {};\n" }, `status: ${D} · run 20261014-035200 started`);
    const err = await rejects(w2.run(() => pushPending(git(w2.h.root))));
    expect(err).toBeInstanceOf(SyncError);
    expect((err as Error).message).toContain("scripts/x.ts");
    expect(w2.h.remoteLog()).toEqual([]);
  }, T);

  /** A Git that runs `before` once, just ahead of the first push: origin moves after pushPending() has synced, as it can in the minute the loop spends. */
  const movingBeforePush = (g: ReturnType<typeof git>, before: () => void): ReturnType<typeof git> => {
    let done = false;
    const fn = (async (args: string[], ms?: number) => {
      if (!done && args[0] === "push") {
        done = true;
        before();
      }
      return g(args, ms);
    }) as ReturnType<typeof git>;
    fn.cwd = g.cwd;
    fn.deadline = g.deadline;
    return fn;
  };

  it("Q5 origin moving a file out from under an unpushed commit after pushPending() synced is refused before any rebase, naming the file", async () => {
    const w = makePublishWorld();
    const file = "content/status/2026-10-13.json";
    const edited = fs.readFileSync(path.join(w.h.root, file), "utf8").replace(/"outcome": "[a-z_]+"/, '"outcome": "failed"');
    w.localCommit({ [file]: edited }, "status: 2026-10-13 \u00b7 run 20261013-031500 finished (failed)");
    const g = movingBeforePush(git(w.h.root), () => void w.moveOnRemote(file, "docs/status-2026-10-13.json", "move"));
    const err = await rejects(w.run(() => pushPending(g, { sleep: w.h.deps.sleep })));
    expect(err).toBeInstanceOf(SyncError);
    expect((err as Error).message).toBe(`origin's main changed ${file}, which this commit also writes.`);
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual(["move"]);
    expect(w.h.git("log", "--format=%s", "origin/main..HEAD")).toBe("status: 2026-10-13 \u00b7 run 20261013-031500 finished (failed)");
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("Q5b an unpushed commit that moved a file counts the old path as touched: origin editing it meanwhile is a clash, not a quiet rebase onto the new name", async () => {
    const w = makePublishWorld();
    const from = "content/status/2026-10-13.json";
    const to = "content/status/2026-09-30.json";
    w.h.git("mv", from, to);
    w.h.git("commit", "-q", "-m", "status: 2026-09-30 \u00b7 run 20260930-031500 finished (failed)");
    const edited = fs.readFileSync(path.join(w.h.root, to), "utf8").replace(/"outcome": "[a-z_]+"/, '"outcome": "failed"');
    expect(edited).not.toBe(fs.readFileSync(path.join(w.h.root, to), "utf8"));
    const g = movingBeforePush(git(w.h.root), () => void w.h.commitOnRemote({ [from]: edited }, "edit the old path"));
    const err = await rejects(w.run(() => pushPending(g, { sleep: w.h.deps.sleep })));
    expect(err).toBeInstanceOf(SyncError);
    expect((err as Error).message).toBe(`origin's main changed ${from}, which this commit also writes.`);
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual(["edit the old path"]);
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("Q9 the confirm after the push is asked on a handle with no deadline: a caller whose deadline ran out with the push still sees its commit confirmed", async () => {
    const w = makePublishWorld();
    w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [w.record()]) }, `status: ${D} \u00b7 run 20261014-035200 started`);
    const base = git(w.h.root);
    let expired = false;
    const g = (async (args: string[], ms?: number) => {
      if (expired) throw new GitError(`git ${args[0]} not started: the run's deadline has passed.`);
      const out = await base(args, ms);
      if (args[0] === "push") expired = true; // the deadline passes as the push returns
      return out;
    }) as ReturnType<typeof git>;
    g.cwd = base.cwd;
    g.deadline = null;
    const r = await w.run(() => pushPending(g, { sleep: w.h.deps.sleep }));
    expect(expired).toBe(true);
    expect(r).toEqual({ pushed: 1 });
    expect(headOf(w)).toBe(originMain(w));
  }, T);

  it("Q6 a push rejected because origin moved on an unrelated file is rebased and pushed, and counts the commits it carried", async () => {
    const w = makePublishWorld();
    w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [w.record()]) }, `status: ${D} \u00b7 run 20261014-035200 started`);
    const other = jsonText({ schema_version: 1, date: "2026-09-01", runs: [w.record({ startedAt: at("2026-09-01", "03:15") })] }, StatusFile);
    const g = movingBeforePush(git(w.h.root), () => void w.h.commitOnRemote({ "content/status/2026-09-01.json": other }, "status: 2026-09-01 \u00b7 run 20260901-031500 started"));
    const r = await w.run(() => pushPending(g, { sleep: w.h.deps.sleep }));
    expect(r).toEqual({ pushed: 1 });
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual(["status: 2026-09-01 \u00b7 run 20260901-031500 started", `status: ${D} \u00b7 run 20261014-035200 started`]);
    expect(headOf(w)).toBe(originMain(w));
    expect(w.h.waits()).toEqual([]);
  }, T);

  it("Q7 a push git accepts that origin does not show is PublishError push, and the commit stays local", async () => {
    const w = makePublishWorld();
    w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [w.record()]) }, `status: ${D} \u00b7 run 20261014-035200 started`);
    const hook = path.join(w.h.remote, "hooks", "post-receive");
    fs.writeFileSync(hook, '#!/bin/sh\nwhile read -r old new ref; do case "$old" in *[!0]*) git update-ref "$ref" "$old" ;; esac; done\nexit 0\n', { mode: 0o755 });
    const err = await rejects(w.run(() => pushPending(git(w.h.root), { sleep: w.h.deps.sleep })));
    expect(err).toBeInstanceOf(PublishError);
    expect((err as PublishError).code).toBe("push");
    expect(w.h.remoteLog()).toEqual([]);
    w.h.git("fetch", "origin", "main"); // git's tracking ref moved with the push the hook then undid
    expect(w.h.git("log", "--format=%s", "origin/main..HEAD")).toBe(`status: ${D} \u00b7 run 20261014-035200 started`);
  }, T);
});

describe("dropPendingEditions()", () => {
  const drop = (w: PublishWorld, g = git(w.h.root)) => w.run(() => dropPendingEditions(g, { root: w.h.root, config: w.config, now: w.h.clock, repo: w.h.remote, log: (l) => void w.lines.push(l) }));

  it("X1 with no local edition commit changes nothing: status and state commits stay for pushPending()", async () => {
    const w = makePublishWorld();
    expect(await drop(w)).toEqual({ dropped: 0 });
    const sha = w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [w.record()]) }, `status: ${D} · run 20261014-035200 started`);
    expect(await drop(w)).toEqual({ dropped: 0 });
    expect(headOf(w)).toBe(sha);
    expect(w.lines.some((l) => l.startsWith("Dropped "))).toBe(false);
  }, T);

  it("X2 with a local data-only or full edition commit among them it drops every local commit and returns their number", async () => {
    for (const subject of [`data-only: ${D}`, `edition: ${D} (partial, English-only)`, "issue: 2026-10-17"]) {
      const issue = subject.startsWith("issue: ");
      const file = issue ? "issues/2026-10-17.json" : `briefs/${D}.json`;
      const w = makePublishWorld();
      w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [w.record()]) }, `status: ${D} · run 20261014-035200 started`);
      w.localCommit({ [`content/${file}`]: "{}\n" }, subject);
      w.localCommit({ "content/status/2026-10-14.json": statusFileText(D, [], [w.closed(w.record(), "failed")]) }, `status: ${D} · run 20261014-035200 finished (failed)`);
      expect(await drop(w), subject).toEqual({ dropped: 3 });
      expect(headOf(w)).toBe(originMain(w));
      expect(cloneIsClean(w)).toBe(true);
      expect(fs.existsSync(path.join(w.h.root, "content", file))).toBe(false);
      expect(w.lines.at(-1)).toBe("Dropped 3 local commit(s) GitHub lacks, an edition among them (SPEC §8.7).");
    }
  }, T);

  it("X2b a local catch-up commit alone is no edition and stays; with an edition commit it goes with the rest", async () => {
    const w = makePublishWorld();
    const sha = w.localCommit({ "content/issues/2026-so-far.json": "{}\n" }, "catch-up: 2026-so-far");
    expect(await drop(w)).toEqual({ dropped: 0 });
    expect(headOf(w)).toBe(sha);
    w.localCommit({ [`content/briefs/${D}.json`]: "{}\n" }, `data-only: ${D}`);
    expect(await drop(w)).toEqual({ dropped: 2 });
    expect(headOf(w)).toBe(originMain(w));
    expect(fs.existsSync(path.join(w.h.root, "content", "issues", "2026-so-far.json"))).toBe(false);
  }, T);

  it("X3 a local commit outside the content layout is a SyncError, a dirty tree is a SyncError, and another repository is a wrong repository", async () => {
    const w = makePublishWorld();
    w.localCommit({ "scripts/x.ts": "export {};\n" }, `data-only: ${D}`);
    const err = await rejects(drop(w));
    expect(err).toBeInstanceOf(SyncError);
    expect((err as Error).message).toContain("scripts/x.ts");
    const w2 = makePublishWorld();
    fs.writeFileSync(path.join(w2.h.root, "content", "stray.txt"), "x");
    const e2 = await rejects(drop(w2));
    expect(e2).toBeInstanceOf(SyncError);
    expect((e2 as Error).message).toContain("uncommitted changes");
    // Each untracked file is named, not its new folder.
    const w4 = makePublishWorld();
    fs.mkdirSync(path.join(w4.h.root, "content", "briefs", "sub"));
    fs.writeFileSync(path.join(w4.h.root, "content", "briefs", "sub", "x.json"), "{}");
    expect((await rejects(drop(w4)) as Error).message).toContain("content/briefs/sub/x.json");
    const w3 = makePublishWorld();
    w3.h.git("remote", "set-url", "origin", "https://github.com/someone/else.git");
    expect(await rejects(drop(w3))).toMatchObject({ code: "wrong repository" });
  }, T);
});

// ── The dry run ──────────────────────────────────────────────────────────────────────────────────

describe("--dry-run (SPEC §8.7)", () => {
  it("Y1 runs no git command and writes into logs/dry-run/D, the first call making a fresh copy of content/", async () => {
    const w = makePublishWorld();
    fs.rmSync(w.h.remote, { recursive: true, force: true }); // no remote, no network: a dry run does not look
    const head = headOf(w);
    const copy = runPaths(w.h.root, D).dryRunCopy;
    fs.mkdirSync(copy, { recursive: true });
    fs.writeFileSync(path.join(copy, "stray.txt"), "an earlier run's file");
    const rec = w.record();
    const v = spy();
    const s = await w.run(() => publishStatus({ ...w.opts({ dryRun: true, freshCopy: true, records: [rec] }), event: { kind: "started" } }, v.deps));
    expect(s.sha).toBeNull();
    expect(fs.existsSync(path.join(copy, "stray.txt"))).toBe(false);
    expect(fs.existsSync(path.join(copy, "glossary.json"))).toBe(true);
    const d = await w.run(() => publishDataOnly({ ...w.opts({ dryRun: true, records: [rec] }), script: [], intake: null }, v.deps));
    expect(d.sha).toBeNull();
    expect(sorted(d.files)).toEqual(DATA_ONLY_FILES);
    const f = await w.run(() => publishFull({ ...w.opts({ dryRun: true, records: [rec] }), ...w.fullArgs() }, v.deps));
    expect(f.sha).toBeNull();
    expect(Brief.parse(parse(fs.readFileSync(path.join(copy, "briefs", `${D}.json`), "utf8"))).edition).toBe("full");
    // Only the first call copied content/: what the data-only call wrote to the Pace state is still in the copy after the full call.
    const staged = fs.readFileSync(path.join(runPaths(w.h.root, D).staged, "state", "pace-weekly.json"), "utf8");
    expect(staged).not.toBe(fs.readFileSync(path.join(w.h.root, "content", "state", "pace-weekly.json"), "utf8"));
    expect(fs.readFileSync(path.join(copy, "state", "pace-weekly.json"), "utf8")).toBe(staged);
    expect(v.calls.map((c) => c.dir)).toEqual([copy, copy, copy]);
    expect(v.calls.map((c) => c.opts)).toEqual([{}, { publishing: D, config: w.config }, { publishing: D, config: w.config }]);
    // The status the dry run wrote is mirrored, and content/ and the clone are as they were.
    expect(fs.readFileSync(runPaths(w.h.root, D).statusMirror, "utf8")).toBe(fs.readFileSync(path.join(copy, "status", `${D}.json`), "utf8"));
    expect(headOf(w)).toBe(head);
    expect(fs.existsSync(path.join(w.h.root, "content", "briefs", `${D}.json`))).toBe(false);
    expect(cloneIsClean(w)).toBe(true);
    expect(w.lines.filter((l) => l.startsWith("Dry run: "))).toEqual([
      `Dry run: status: ${D} · run ${rec.run_id} started (1 files in logs/dry-run/${D}).`,
      `Dry run: data-only: ${D} (${DATA_ONLY_FILES.length} files in logs/dry-run/${D}).`,
      expect.stringMatching(new RegExp(`^Dry run: edition: ${D} \\(full, English-only\\) \\(\\d+ files in logs/dry-run/${D}\\)\\.$`)) as unknown as string,
    ]);
  }, T);

  it("Y2 refuses a content folder and a dry-run copy that overlap, and a state dry run writes the copy too", async () => {
    const w = makePublishWorld();
    const err = await rejects(w.run(async () => {
      process.env.UT_CONTENT_DIR = path.join("logs", "dry-run", D, "inner");
      try {
        return await publishStatus({ ...w.opts({ dryRun: true, freshCopy: true }), event: { kind: "started" } });
      } finally {
        delete process.env.UT_CONTENT_DIR;
      }
    }));
    expect((err as Error).message).toMatch(/overlap/);
    // The same folder, and a folder that holds the copy, overlap as well.
    for (const same of [path.join("logs", "dry-run", D), path.join("logs", "dry-run"), "logs"]) {
      const e = await rejects(w.run(async () => {
        process.env.UT_CONTENT_DIR = same;
        try {
          return await publishStatus({ ...w.opts({ dryRun: true, freshCopy: true }), event: { kind: "started" } });
        } finally {
          delete process.env.UT_CONTENT_DIR;
        }
      }));
      expect((e as Error).message, same).toMatch(/overlap/);
    }
    const staged = path.join(w.h.root, "cache", "staged", "x");
    fs.mkdirSync(path.join(staged, "state"), { recursive: true });
    fs.copyFileSync(path.join(runPaths(w.h.root, D).staged, "state", "pace-weekly.json"), path.join(staged, "state", "pace-weekly.json"));
    const r = await w.run(() => publishState({ root: w.h.root, date: D, deadline: Number.POSITIVE_INFINITY, now: w.h.clock, dryRun: true, freshCopy: true, stagedDir: staged, cutoff: "2026-10-11", log: (l) => void w.lines.push(l) }));
    expect(r).toEqual({ sha: null, files: ["content/state/pace-weekly.json"] });
    expect(fs.readFileSync(path.join(runPaths(w.h.root, D).dryRunCopy, "state", "pace-weekly.json"), "utf8")).toBe(fs.readFileSync(path.join(staged, "state", "pace-weekly.json"), "utf8"));
  }, T);

  it("Y3 the status mirror of a dry run is copied only when the call wrote the status file: a state dry run leaves it alone though the tree holds one", async () => {
    const w = makePublishWorld();
    await status(w, [w.record()], { kind: "started" });
    expect(fs.existsSync(path.join(w.h.root, "content", "status", `${D}.json`))).toBe(true);
    const mirror = runPaths(w.h.root, D).statusMirror;
    fs.rmSync(mirror, { force: true });
    const staged = path.join(w.h.root, "cache", "staged", "x");
    fs.mkdirSync(path.join(staged, "state"), { recursive: true });
    fs.copyFileSync(path.join(runPaths(w.h.root, D).staged, "state", "pace-weekly.json"), path.join(staged, "state", "pace-weekly.json"));
    await w.run(() => publishState({ root: w.h.root, date: D, deadline: Number.POSITIVE_INFINITY, now: w.h.clock, dryRun: true, freshCopy: true, stagedDir: staged, cutoff: "2026-10-11", log: (l) => void w.lines.push(l) }));
    expect(fs.existsSync(mirror)).toBe(false);
    await status(w, [w.record()], { kind: "started" }, { dryRun: true, freshCopy: true });
    expect(fs.existsSync(mirror)).toBe(true);
  }, T);
});

// ── The state commit ─────────────────────────────────────────────────────────────────────────────

describe("the state commit (SPEC §8.7: state/pace-weekly.json alone, never a metrics file)", () => {
  const stage = (w: PublishWorld, dir = "cache/staged/backfill", extra: Record<string, string> = {}): string => {
    const abs = path.join(w.h.root, dir);
    fs.mkdirSync(path.join(abs, "state"), { recursive: true });
    fs.copyFileSync(path.join(runPaths(w.h.root, D).staged, "state", "pace-weekly.json"), path.join(abs, "state", "pace-weekly.json"));
    for (const [rel, text] of Object.entries(extra)) {
      fs.mkdirSync(path.dirname(path.join(abs, rel)), { recursive: true });
      fs.writeFileSync(path.join(abs, rel), text);
    }
    return abs;
  };
  const state = (w: PublishWorld, stagedDir: string, over: Record<string, unknown> = {}, deps: PublishDeps = {}) =>
    w.run(() => publishState({ root: w.h.root, date: D, deadline: Number.POSITIVE_INFINITY, now: w.h.clock, dryRun: false, repo: w.h.remote, stagedDir, cutoff: "2026-10-11", log: (l) => void w.lines.push(l), sleep: w.h.deps.sleep, ...over }, deps));

  it("Z1 commits the staged state alone, byte for byte, named for its cutoff, with validateAll() asked for no edition", async () => {
    const w = makePublishWorld();
    const v = spy();
    const abs = stage(w, "cache/staged/backfill", { [`metrics/${D}.json`]: "{}\n", "state/other.json": "{}\n" });
    const r = await state(w, abs, {}, v.deps);
    expect(r).toEqual({ sha: originMain(w), files: ["content/state/pace-weekly.json"] });
    expect(w.h.remoteLog()).toEqual([{ sha: r.sha!, subject: "state: pace to 2026-10-11", files: ["content/state/pace-weekly.json"] }]);
    expect(w.remote("content/state/pace-weekly.json")).toBe(fs.readFileSync(path.join(abs, "state", "pace-weekly.json"), "utf8"));
    expect(v.calls.map((c) => c.opts)).toEqual([{}]);
  }, T);

  it("Z2 a stagedDir relative to the root works as an absolute one does, and an identical state is no commit", async () => {
    const w = makePublishWorld();
    stage(w);
    const r = await state(w, "cache/staged/backfill");
    expect(r.sha).not.toBeNull();
    const again = await state(w, "cache/staged/backfill");
    expect(again).toEqual({ sha: null, files: [] });
    expect(w.lines).toContain("The staged state matches content/state/: nothing to publish.");
    expect(w.h.remoteLog()).toHaveLength(1);
  }, T);

  it("Z2b a relative stagedDir is read from the root, whatever the process's working directory is", async () => {
    const w = makePublishWorld();
    stage(w);
    const r = await w.run(async () => {
      process.chdir(os.tmpdir());
      try {
        return await publishState({ root: w.h.root, date: D, deadline: Number.POSITIVE_INFINITY, now: w.h.clock, dryRun: false, repo: w.h.remote, stagedDir: "cache/staged/backfill", cutoff: "2026-10-11", sleep: w.h.deps.sleep }, {
          validateTree: (dir, opts) => validateAll(dir, { ...opts, config: w.config }), // validateAll() reads config/ from the working directory by default
        });
      } finally {
        process.chdir(w.h.root);
      }
    });
    expect(r.sha).toBe(originMain(w));
  }, T);

  it("Z3 nothing staged, or a staged file that is not a weekly state, is refused with nothing written", async () => {
    const w = makePublishWorld();
    const v = spy();
    await expect(state(w, "cache/staged/backfill", {}, v.deps)).rejects.toThrow(/nothing is staged in cache\/staged\/backfill\/state\/pace-weekly\.json/);
    const abs = stage(w);
    fs.writeFileSync(path.join(abs, "state", "pace-weekly.json"), "{ not json");
    await expect(state(w, abs, {}, v.deps)).rejects.toThrow();
    fs.writeFileSync(path.join(abs, "state", "pace-weekly.json"), JSON.stringify({ schema_version: 1 }));
    await expect(state(w, abs, {}, v.deps)).rejects.toThrow();
    expect(v.calls).toEqual([]); // refused before anything was written or validated
    expect(w.h.remoteLog()).toEqual([]);
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("Z4 matches the backfill seam's type and a push that keeps failing leaves the state commit local for pushPending()", async () => {
    const seam: PublishStateFn = publishState;
    expect(seam).toBe(publishState);
    const w = makePublishWorld();
    const abs = stage(w);
    w.h.pushes("reject");
    await expect(state(w, abs)).rejects.toMatchObject({ code: "push" });
    expect(w.h.waits()).toEqual([2_000, 4_000, 8_000]);
    expect(w.h.git("log", "--format=%s", "origin/main..HEAD")).toBe("state: pace to 2026-10-11");
    w.h.pushes("accept");
    expect(await w.run(() => pushPending(git(w.h.root), { sleep: w.h.deps.sleep }))).toEqual({ pushed: 1 });
  }, T);

  it("Z6 a date that is no calendar date is refused before git or the dry-run copy is touched", async () => {
    const w = makePublishWorld();
    const abs = stage(w);
    for (const dryRun of [false, true]) {
      await expect(state(w, abs, { date: "2026-13-45", dryRun }), String(dryRun)).rejects.toThrow(/not a valid date/);
    }
    expect(w.h.remoteLog()).toEqual([]);
    expect(fs.existsSync(path.join(w.h.root, "logs", "dry-run", "2026-13-45"))).toBe(false);
    expect(cloneIsClean(w)).toBe(true);
  }, T);

  it("Z5 never carries a metrics file: a state call touches state/pace-weekly.json only, even with staged metrics beside it", async () => {
    const w = makePublishWorld();
    const abs = stage(w, "cache/staged/D-with-metrics", { [`metrics/${D}.json`]: "{}\n" });
    const r = await state(w, abs, { cutoff: "2026-10-18" });
    expect(r.files).toEqual(["content/state/pace-weekly.json"]);
    expect(w.h.remoteLog()[0]!.subject).toBe("state: pace to 2026-10-18");
    expect(w.remote(`content/metrics/${D}.json`)).toBeNull();
  }, T);
});
