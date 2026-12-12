// scripts/lib/paths.ts: every per-run file in one table (SPEC §8.2, §8.8, §9.8, §3 "Gitignored"). Pure path building: no file is read or
// written. The names are the ones collect and the cache helpers write, so a rename in either shows here.

import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import run from "@/config/run.json";
import { cachePaths } from "@/lib/feeds/cache";
import { agentTranscript, issueTranscript, runPaths } from "@/scripts/lib/paths";

const ROOT = "/work/ut";
const D = "2026-10-14";
const saved = process.env.UT_CONTENT_DIR;

afterEach(() => {
  if (saved === undefined) delete process.env.UT_CONTENT_DIR;
  else process.env.UT_CONTENT_DIR = saved;
});

describe("runPaths", () => {
  it("gives every run file its place under the repo root, named for the date", () => {
    delete process.env.UT_CONTENT_DIR;
    const p = runPaths(ROOT, D);
    expect(p).toEqual({
      root: ROOT,
      date: D,
      content: `${ROOT}/content`,
      lock: `${ROOT}/logs/.lock`,
      dailyLog: `${ROOT}/logs/${D}.daily.log`,
      summary: `${ROOT}/logs/${D}.summary.md`,
      reply: `${ROOT}/logs/${D}.reply.md`,
      runsJsonl: `${ROOT}/logs/runs.jsonl`,
      collectLog: `${ROOT}/logs/${D}.collect.log`,
      metricsLog: `${ROOT}/logs/${D}.metrics.log`,
      candidatesLog: `${ROOT}/logs/${D}.candidates.json`,
      contextLog: `${ROOT}/logs/${D}.context.json`,
      evidence: `${ROOT}/logs/${D}.evidence.json`,
      validation: `${ROOT}/logs/${D}.validation.json`,
      dropped: `${ROOT}/logs/${D}.dropped.json`,
      issueDraft: `${ROOT}/drafts/${D}.issue.json`,
      issueContextCopy: `${ROOT}/drafts/issue-context.json`,
      issueContextLog: `${ROOT}/logs/${D}.issue-context.json`,
      issueEvidence: `${ROOT}/logs/${D}.issue-evidence.json`,
      issueValidation: `${ROOT}/logs/${D}.issue-validation.json`,
      recheck: `${ROOT}/logs/${D}.recheck.json`,
      statusMirror: `${ROOT}/logs/${D}.status.json`,
      dryRunCopy: `${ROOT}/logs/dry-run/${D}`,
      dryRunTree: `${ROOT}/logs/dry-run/tree`,
      agentCheckDir: `${ROOT}/logs/agent-check`,
      recompute: `${ROOT}/logs/recompute/${D}`,
      draft: `${ROOT}/drafts/${D}.json`,
      contextCopy: `${ROOT}/drafts/context.json`,
      pack: `${ROOT}/packs/${D}.json`,
      packMd: `${ROOT}/packs/${D}.md`,
      needsReview: `${ROOT}/needs-review/${D}`,
      staged: `${ROOT}/cache/staged/${D}`,
      snapshotsDir: `${ROOT}/cache/snapshots`,
      feedIndex: `${ROOT}/cache/feeds/index.json`,
      rungWatch: `${ROOT}/cache/rung-watch.json`,
      lockSha: `${ROOT}/node_modules/.ut-lock-sha`,
      packageLock: `${ROOT}/package-lock.json`,
    });
  });

  it("follows config/run.json's folders and the cache helpers, so no module spells a path itself", () => {
    delete process.env.UT_CONTENT_DIR;
    const p = runPaths(ROOT, D);
    const cache = cachePaths(ROOT);
    expect(path.dirname(p.dailyLog)).toBe(path.join(ROOT, run.paths.logs));
    expect(path.dirname(p.draft)).toBe(path.join(ROOT, run.paths.drafts));
    expect(path.dirname(p.pack)).toBe(path.join(ROOT, run.paths.packs));
    expect(path.dirname(p.needsReview)).toBe(path.join(ROOT, run.paths.needs_review));
    expect(p.content).toBe(path.join(ROOT, run.paths.content_dir));
    expect(p.staged).toBe(cache.stagedMetrics(D));
    expect(p.recompute).toBe(cache.recompute(D));
    expect(p.feedIndex).toBe(cache.feedIndex);
    expect(p.rungWatch).toBe(cache.rungWatch);
    expect(p.snapshotsDir).toBe(cache.snapshotsDir);
  });

  it("names the files collect writes the way collect names them (packs/D.json, packs/D.md, logs/D.candidates.json, logs/D.collect.log)", () => {
    const p = runPaths(ROOT, "2026-01-02");
    expect(path.relative(ROOT, p.pack)).toBe("packs/2026-01-02.json");
    expect(path.relative(ROOT, p.packMd)).toBe("packs/2026-01-02.md");
    expect(path.relative(ROOT, p.candidatesLog)).toBe("logs/2026-01-02.candidates.json");
    expect(path.relative(ROOT, p.collectLog)).toBe("logs/2026-01-02.collect.log");
  });

  it("puts the content folder where UT_CONTENT_DIR says, relative to the root or absolute", () => {
    process.env.UT_CONTENT_DIR = "fixtures/site-content";
    expect(runPaths(ROOT, D).content).toBe(`${ROOT}/fixtures/site-content`);
    process.env.UT_CONTENT_DIR = "/elsewhere/content";
    expect(runPaths(ROOT, D).content).toBe("/elsewhere/content");
    process.env.UT_CONTENT_DIR = "";
    expect(runPaths(ROOT, D).content).toBe(`${ROOT}/content`);
    // Only the content folder moves: the run's own files stay under the root.
    process.env.UT_CONTENT_DIR = "fixtures/empty-content";
    expect(runPaths(ROOT, D).lock).toBe(`${ROOT}/logs/.lock`);
  });

  it("resolves a relative root and a root with a trailing slash to the same absolute paths", () => {
    delete process.env.UT_CONTENT_DIR;
    const a = runPaths(`${ROOT}/`, D);
    const b = runPaths(ROOT, D);
    expect(a).toEqual(b);
    expect(runPaths("some/where", D).root).toBe(path.resolve("some/where"));
    expect(path.isAbsolute(runPaths("some/where", D).dailyLog)).toBe(true);
  });

  it("throws on a date that is malformed or not on the calendar", () => {
    for (const bad of ["", "2026-1-4", "2026-02-30", "20261014", "2026-10-14 ", "../2026-10-14", "2026-13-01", "today"]) {
      expect(() => runPaths(ROOT, bad), JSON.stringify(bad)).toThrow(/^runPaths: not a valid date/);
    }
  });

  it("is pure: the same input gives equal output and no two dates share a per-date file", () => {
    delete process.env.UT_CONTENT_DIR;
    const a = runPaths(ROOT, "2026-10-14");
    const b = runPaths(ROOT, "2026-10-15");
    expect(runPaths(ROOT, "2026-10-14")).toEqual(a);
    const perDate = ["dailyLog", "summary", "reply", "collectLog", "metricsLog", "candidatesLog", "contextLog", "evidence", "validation", "dropped",
      "issueDraft", "issueContextLog", "issueEvidence", "issueValidation", "recheck", "statusMirror", "dryRunCopy", "recompute", "draft", "pack", "packMd", "needsReview", "staged"] as const;
    for (const k of perDate) {
      expect(a[k], k).not.toBe(b[k]);
      expect(a[k], k).toContain("2026-10-14");
    }
    // The undated files are shared by every date.
    for (const k of ["lock", "runsJsonl", "dryRunTree", "agentCheckDir", "contextCopy", "issueContextCopy", "snapshotsDir", "feedIndex", "rungWatch", "lockSha", "packageLock"] as const) {
      expect(a[k], k).toBe(b[k]);
      expect(a[k], k).not.toContain("2026-10");
    }
  });

  it("leaves nothing about the dry-run tree or the agent check dated, so pruning keeps them", () => {
    const p = runPaths(ROOT, D);
    expect(path.basename(p.dryRunTree)).toBe("tree");
    expect(path.dirname(p.dryRunCopy)).toBe(path.dirname(p.dryRunTree));
    expect(path.basename(p.dryRunCopy)).toBe(D);
  });
});

describe("agentTranscript", () => {
  it("names the first call logs/D.agent-N.jsonl and a repair logs/D.agent-N-repair-K.jsonl", () => {
    const p = runPaths(ROOT, D);
    expect(agentTranscript(p, 1)).toBe(`${ROOT}/logs/${D}.agent-1.jsonl`);
    expect(agentTranscript(p, 2)).toBe(`${ROOT}/logs/${D}.agent-2.jsonl`);
    expect(agentTranscript(p, 1, 1)).toBe(`${ROOT}/logs/${D}.agent-1-repair-1.jsonl`);
    expect(agentTranscript(p, 2, 2)).toBe(`${ROOT}/logs/${D}.agent-2-repair-2.jsonl`);
  });

  it("lies in the same folder as the daily log, so it is pruned with it", () => {
    const p = runPaths(ROOT, D);
    expect(path.dirname(agentTranscript(p, 1))).toBe(path.dirname(p.dailyLog));
  });

  it("throws on an attempt or a repair that is not a whole number of 1 or more", () => {
    const p = runPaths(ROOT, D);
    for (const bad of [0, -1, 1.5, Number.NaN]) expect(() => agentTranscript(p, bad), String(bad)).toThrow(/attempt must be 1 or more/);
    for (const bad of [0, -2, 0.5, Number.NaN]) expect(() => agentTranscript(p, 1, bad), String(bad)).toThrow(/repair must be 1 or more/);
  });
});

describe("issueTranscript (SPEC §8.2 stage 9a, §9.4)", () => {
  it("names the issue pass logs/D.issue-1.jsonl and its repair logs/D.issue-1-repair-K.jsonl, beside the daily log", () => {
    const p = runPaths(ROOT, D);
    expect(issueTranscript(p)).toBe(`${ROOT}/logs/${D}.issue-1.jsonl`);
    expect(issueTranscript(p, 1)).toBe(`${ROOT}/logs/${D}.issue-1-repair-1.jsonl`);
    expect(path.dirname(issueTranscript(p))).toBe(path.dirname(p.dailyLog));
    expect(path.dirname(issueTranscript(p, 1))).toBe(path.dirname(p.dailyLog));
  });

  it("is told apart from the filing pass's transcripts, so one never overwrites the other", () => {
    const p = runPaths(ROOT, D);
    const all = [agentTranscript(p, 1), agentTranscript(p, 1, 1), agentTranscript(p, 2), issueTranscript(p), issueTranscript(p, 1)];
    expect(new Set(all).size).toBe(all.length);
  });

  it("throws on a repair that is not a whole number of 1 or more", () => {
    const p = runPaths(ROOT, D);
    for (const bad of [0, -2, 0.5, Number.NaN]) expect(() => issueTranscript(p, bad), String(bad)).toThrow(/repair must be 1 or more/);
  });

  it("puts the issue's draft, context copies, evidence and validation where SPEC §8.2 stage 9a and §4.15 name them", () => {
    const p = runPaths(ROOT, D);
    expect(path.relative(ROOT, p.issueDraft)).toBe(`drafts/${D}.issue.json`);
    expect(path.relative(ROOT, p.issueContextCopy)).toBe("drafts/issue-context.json");
    expect(path.relative(ROOT, p.issueContextLog)).toBe(`logs/${D}.issue-context.json`);
    expect(path.relative(ROOT, p.issueEvidence)).toBe(`logs/${D}.issue-evidence.json`);
    expect(path.relative(ROOT, p.issueValidation)).toBe(`logs/${D}.issue-validation.json`);
  });
});
