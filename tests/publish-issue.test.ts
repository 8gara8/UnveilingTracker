// scripts/publish.ts, the Saturday issue (SPEC §8.7): `publishIssue()`, its refusals before anything is written (a date that is no Saturday, a tree with no
// day file D, an issue already stored), the files of its one commit `issue: D` (the issue, the Learn piece, the glossary and the archive index, the staged
// metrics without the Pace state, the deletions of a replaced issue's dropped piece), the clock and the push, a dry run, `--force`, and the hand form
// `npm run publish -- --date D --issue` with its refusals and exit codes. Every test runs the real composer (`applyIssue()`) and the real `validateAll()` over the
// busy sample as it stands on the Saturday morning when the filing is done and the issue is not (tests/helpers/issue-draft.ts), in a clone whose `origin` is a
// bare repository (tests/helpers/harness.ts); only the places named below inject a fault.
//
// The commit subject's own tests (`commitTitle("issue")`, `COMMIT_RE`, `isEditionSubject()`) are in tests/publish.test.ts. New for this project; the harness
// calls and the CLI helper follow that file's.

import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ApplyError } from "@/lib/apply";
import { loadConfig, CONFIG_DIR, type LoadedConfig } from "@/lib/config";
import { at } from "@/lib/dates";
import { Issue } from "@/lib/schema/issue";
import { LearnPiece } from "@/lib/schema/learn";
import { GlossaryFile } from "@/lib/schema/glossary";
import { ArchiveIndex } from "@/lib/schema/misc";
import { normalizeUrl } from "@/lib/urls";
import { validateAll, type AllOptions } from "@/lib/validate";
import { MIN } from "@/scripts/lib/clock";
import { acquireLock, releaseLock } from "@/scripts/lib/lock";
import { runPaths } from "@/scripts/lib/paths";
import {
  COMMIT_RE, CONTENT_LAYOUT, NOT_ARM64, PublishError, USAGE, commitTitle, main, publishIssue, tooLateLine, type PublishDeps, type PublishOptions,
} from "@/scripts/publish";
import { newRunRecord, runIdFor, setStage } from "@/scripts/lib/status";
import { makeHarness, inRoot, type Harness } from "./helpers/harness";
import { captureOutput } from "./helpers/publish-world";
import {
  NAMED_PIECE, SATURDAY, UNUSED_PIECE, conceptText, issueContextOf, issueEvidenceOf, newConceptCard, saturdayWorld, sampleMetrics, validIssueDraft,
  writeContentWithoutIssue,
} from "./helpers/issue-draft";
import type { StoredWorld } from "@/lib/apply";
import type { DraftIssue } from "@/lib/schema/draft-issue";
import type { Evidence } from "@/lib/schema/misc";
import type { IssueContext } from "@/lib/schema/context";
import { jsonText } from "@/lib/json";
import { InputsManifest, MetricsFile } from "@/lib/schema/metrics";

const T = 120_000;
const D = SATURDAY;
const EM_DASH = String.fromCharCode(0x2014);
const sorted = (xs: readonly string[]): string[] => [...xs].sort();

// ── The world ────────────────────────────────────────────────────────────────────────────────────

interface IssueWorld {
  h: Harness;
  config: LoadedConfig;
  lines: string[];
  /** The stored world as the morning finds it: the filing done, no issue D. */
  world: StoredWorld;
  context: IssueContext;
  evidence: Evidence;
  draft: DraftIssue;
  run<T>(fn: () => Promise<T>): Promise<T>;
  opts(over?: Partial<PublishOptions>): PublishOptions;
  /** The arguments `publishIssue()` takes beyond `opts()`. */
  args(): { force: false; draft: DraftIssue; context: IssueContext; evidence: Evidence; snapshots: Record<string, never> };
  /** Writes the files the hand form reads (drafts/D.issue.json, logs/D.issue-context.json, logs/D.issue-evidence.json). */
  runFiles(over?: { draft?: unknown }): void;
  head(): string;
  originMain(): string;
  clean(): boolean;
  tree(): Record<string, string>;
}

let live: IssueWorld[] = [];
afterEach(() => {
  for (const w of live.splice(0)) w.h.dispose();
});

interface WorldOptions {
  /** The clock's start, Taipei "HH:MM" of D (default 03:52). */
  start?: string;
  /** Leave metrics/D.json and its inputs out of the tree and stage them in cache/staged/D/ (with a Pace state), as the morning after E_METRICS finds it. */
  staged?: boolean;
  /** Leave the day file D out of the tree. */
  noDay?: boolean;
}

function makeIssueWorld(o: WorldOptions = {}): IssueWorld {
  let world!: StoredWorld;
  const staging: { files: Map<string, string> | null } = { files: null };
  const h = makeHarness({
    date: D,
    start: o.start ?? "03:52",
    seed: (hh) => {
      const content = path.join(hh.root, "content");
      world = writeContentWithoutIssue(content);
      if (o.noDay === true) fs.rmSync(path.join(content, "briefs", `${D}.json`));
      if (o.staged === true) {
        const files = new Map<string, string>();
        staging.files = files;
        files.set(`metrics/${D}.json`, fs.readFileSync(path.join(content, "metrics", `${D}.json`), "utf8"));
        fs.rmSync(path.join(content, "metrics", `${D}.json`));
        // The sample keeps an inputs manifest for its first week and a few later days only, so a staged one is another day's, re-dated.
        const manifest = JSON.parse(fs.readFileSync(path.join(content, "metrics", "inputs", "2026-10-18.json"), "utf8")) as Record<string, unknown>;
        manifest.date = D;
        files.set(`metrics/inputs/${D}.json`, jsonText(InputsManifest.parse(manifest)));
        files.set("state/pace-weekly.json", fs.readFileSync(path.join(content, "state", "pace-weekly.json"), "utf8"));
      }
    },
  });
  const config = loadConfig(path.join(h.root, CONFIG_DIR));
  const lines: string[] = [];
  const context = issueContextOf(world, D);
  const full = saturdayWorld();
  const draft = validIssueDraft(full);
  const evidence = issueEvidenceOf(full, context);
  if (staging.files !== null) {
    for (const [rel, text] of staging.files) {
      const file = path.join(runPaths(h.root, D).staged, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
  }
  const record = () => {
    const startedAt = h.clock();
    const rec = newRunRecord({ runId: runIdFor(startedAt), trigger: "schedule", attempt: 1, startedAt, codeCommit: "0123456789abcdef0123456789abcdef01234567" });
    setStage(rec, "preflight", { status: "ok", started: startedAt, ended: startedAt });
    return rec;
  };
  const w: IssueWorld = {
    h, config, lines, world, context, evidence, draft,
    run: (fn) => inRoot(h, fn),
    opts: (over = {}) => ({
      root: h.root, date: D, deadline: at(D, "04:25"), now: h.clock, dryRun: false, repo: h.remote, config, records: [record()], log: (l: string) => void lines.push(l),
      sleep: h.deps.sleep, ...over,
    }),
    args: () => ({ force: false, draft: structuredClone(draft), context: structuredClone(context), evidence: structuredClone(evidence), snapshots: {} }),
    runFiles(over = {}) {
      const P = runPaths(h.root, D);
      const files = new Map<string, string>([
        [path.relative(h.root, P.issueDraft), jsonText(over.draft ?? draft)],
        [path.relative(h.root, P.issueContextLog), jsonText(context)],
        [path.relative(h.root, P.issueEvidence), jsonText(evidence)],
      ]);
      for (const [rel, text] of files) {
        fs.mkdirSync(path.dirname(path.join(h.root, rel)), { recursive: true });
        fs.writeFileSync(path.join(h.root, rel), text);
      }
    },
    head: () => h.git("rev-parse", "HEAD"),
    originMain: () => h.git("-C", h.remote, "rev-parse", "main"),
    clean: () => h.git("status", "--porcelain", "--untracked-files=all") === "",
    tree: () => treeOf(path.join(h.root, "content")),
  };
  live.push(w);
  return w;
}

/** A content folder as repo-relative path to bytes. */
function treeOf(dir: string): Record<string, string> {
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

const issue = (w: IssueWorld, over: Partial<Parameters<typeof publishIssue>[0]> = {}, deps: PublishDeps = {}) =>
  w.run(() => publishIssue({ ...w.opts(), ...w.args(), ...over }, deps));
const rejects = async (p: Promise<unknown>): Promise<unknown> => p.then(() => { throw new Error("expected a rejection"); }, (e: unknown) => e);
const parse = <T>(text: string | null): T => JSON.parse(text ?? "null") as T;

/** A validator that records the options it was given and runs the real one. */
function spy(): { calls: { dir: string; opts: AllOptions }[]; deps: PublishDeps } {
  const calls: { dir: string; opts: AllOptions }[] = [];
  return { calls, deps: { validateTree: (dir, opts) => { calls.push({ dir, opts }); return validateAll(dir, opts); } } };
}

/**
 * The files the sample's issue commit carries: the issue and the archive index. Its Learn piece is a stored one that was used before (2026-10-20), so it is not
 * written again.
 */
const ISSUE_FILES = sorted(["content/archive-index.json", `content/issues/${D}.json`]);

// ── publishIssue() ───────────────────────────────────────────────────────────────────────────────

describe("publishIssue(): the issue's one commit (SPEC §8.7 \"Commit forms\")", () => {
  it("I1: writes the issue and the archive index in one commit `issue: D`, and no status file", async () => {
    const w = makeIssueWorld();
    const before = w.tree();
    const sp = spy();
    const r = await issue(w, {}, sp.deps);
    expect(r.sha).toBe(w.head());
    expect(w.originMain()).toBe(r.sha);
    const log = w.h.remoteLog();
    expect(log).toHaveLength(1);
    expect(log[0]!.subject).toBe(`issue: ${D}`);
    expect(COMMIT_RE.test(log[0]!.subject)).toBe(true);
    expect(sorted(log[0]!.files)).toEqual(ISSUE_FILES);
    expect(sorted(r.files)).toEqual(ISSUE_FILES);
    expect(r.files.every((f) => CONTENT_LAYOUT(f))).toBe(true);
    expect(r.publishedAt).toMatch(/^2026-10-31T0[34]:\d\d:\d\d\+08:00$/);
    expect(Issue.parse(parse(w.h.remoteFile(`content/issues/${D}.json`))).published_at).toBe(r.publishedAt);
    expect(w.clean()).toBe(true);
    // The tree was judged as it will stand, with the issue's date as the day being published.
    expect(sp.calls.length).toBeGreaterThan(0);
    expect(sp.calls[0]!.opts.publishing).toBe(D);
    // No status file is written: the end-of-run status commit carries the run's issue record.
    const after = w.tree();
    expect(Object.keys(after).filter((k) => k.startsWith("status/"))).toEqual(Object.keys(before).filter((k) => k.startsWith("status/")));
    for (const rel of Object.keys(before).filter((k) => k.startsWith("status/"))) expect(after[rel]).toBe(before[rel]);
    // The record is the run's own, unchanged.
    expect(r.record.outcome).toBeNull();
  }, T);

  it("I2: the issue it stores is the weekly issue of D built from the draft, with publish's own fields", async () => {
    const w = makeIssueWorld();
    const r = await issue(w);
    const stored = Issue.parse(parse(w.h.remoteFile(`content/issues/${D}.json`)));
    expect(stored.id).toBe(D);
    expect(stored.format).toBe("weekly");
    expect(stored.date).toBe(D);
    expect(stored.languages).toEqual({ en: true, zh: false });
    expect(stored.published_at).toBe(r.publishedAt);
    expect(stored.developments.map((d) => d.finding_id)).toEqual(w.draft.developments.map((d) => d.finding_id));
    expect(stored.learn).toBe(NAMED_PIECE);
    expect(stored.didnt_hold.map((d) => d.finding_id)).toEqual(w.draft.didnt_hold.map((d) => d.finding_id));
    expect(stored.ladder.length).toBe(w.context.ladder.length);
    expect(stored.waiting_total).toBe(w.context.waiting_total);
    expect(stored.trend.metrics_file).toBe(`metrics/${D}.json`);
    expect(stored.provenance.run_id).toMatch(/^\d{8}-\d{6}$/);
    expect(stored.provenance.code_commit).toBe("0123456789abcdef0123456789abcdef01234567");
    // The piece it names was first used on 2026-10-20: it keeps that, and its file is not written.
    const piece = LearnPiece.parse(parse(w.h.remoteFile(`content/learn/${NAMED_PIECE}.json`)));
    expect(piece.first_used).toBe("2026-10-20");
    expect(piece.updated).toBe("2026-10-20");
    const index = ArchiveIndex.parse(parse(w.h.remoteFile("content/archive-index.json")));
    expect(index.issues.some((i) => i.id === D)).toBe(true);
  }, T);

  it("I3: a new Learn piece is written in full with its new terms in the glossary and its sources in the archive index", async () => {
    const w = makeIssueWorld();
    const url = "https://arxiv.org/abs/2610.88888";
    const text = `A lab notebook is a book where a scientist writes each step of the work. ${conceptText(21)}`;
    const piece = newConceptCard({
      text,
      terms: [{ new: true, term: "lab notebook", definition: "A book where a scientist writes down each step of the work as it happens." }],
    });
    const draft = validIssueDraft(saturdayWorld(), { learn: { id: null, new: piece } });
    const evidence = issueEvidenceOf(saturdayWorld(), w.context, [url]);
    const hash = { sha256: "a".repeat(64), fetched_at: `${D}T03:30:00+08:00` };
    const r = await issue(w, { draft, evidence, snapshots: { [normalizeUrl(url)]: hash } });
    const log = w.h.remoteLog();
    expect(log.map((c) => c.subject)).toEqual([`issue: ${D}`]);
    const id = "what-a-lab-notebook-is";
    expect(sorted(log[0]!.files)).toEqual(sorted(["content/archive-index.json", "content/glossary.json", `content/issues/${D}.json`, `content/learn/${id}.json`]));
    expect(sorted(r.files)).toEqual(sorted(log[0]!.files));
    const stored = LearnPiece.parse(parse(w.h.remoteFile(`content/learn/${id}.json`)));
    expect(stored.published).toBe(D);
    expect(stored.first_used).toBe(D);
    expect(stored.sources.map((s) => s.id)).toEqual(["l1"]);
    const glossary = GlossaryFile.parse(parse(w.h.remoteFile("content/glossary.json")));
    const term = glossary.terms.find((t) => t.first_learn === id);
    expect(term).toBeDefined();
    expect(term!.first_date).toBe(D);
    const index = ArchiveIndex.parse(parse(w.h.remoteFile("content/archive-index.json")));
    expect(index.learn.some((l) => l.id === id)).toBe(true);
    expect(index.urls[normalizeUrl(url)]?.refs).toContain(`learn/${id}`);
    expect(Issue.parse(parse(w.h.remoteFile(`content/issues/${D}.json`))).learn).toBe(id);
  }, T);

  it("I4: a stored piece that no issue has used gains its first use and is written; one that has a first use already is not written again", async () => {
    const w = makeIssueWorld();
    const before = w.tree()[`learn/${NAMED_PIECE}.json`];
    const draft = validIssueDraft(saturdayWorld(), { learn: { id: UNUSED_PIECE, new: null } });
    const r = await issue(w, { draft });
    expect(sorted(r.files)).toEqual(sorted(["content/archive-index.json", `content/issues/${D}.json`, `content/learn/${UNUSED_PIECE}.json`]));
    const piece = LearnPiece.parse(parse(w.h.remoteFile(`content/learn/${UNUSED_PIECE}.json`)));
    expect(piece.first_used).toBe(D);
    expect(piece.updated).toBe(D);
    expect(w.tree()[`learn/${NAMED_PIECE}.json`]).toBe(before);
    expect(Issue.parse(parse(w.h.remoteFile(`content/issues/${D}.json`))).learn).toBe(UNUSED_PIECE);
  }, T);
});

describe("publishIssue(): the metrics a stage 3 staged (SPEC §8.7 \"Commit forms\")", () => {
  it("S1: the staged metrics file and inputs manifest join the commit when the tree lacks them, byte for byte, and the Pace state never does", async () => {
    const w = makeIssueWorld({ staged: true });
    expect(w.tree()[`metrics/${D}.json`]).toBeUndefined();
    const staged = runPaths(w.h.root, D).staged;
    expect(fs.existsSync(path.join(staged, "state", "pace-weekly.json"))).toBe(true);
    const stateBefore = w.tree()["state/pace-weekly.json"];
    const r = await issue(w);
    expect(sorted(r.files)).toEqual(sorted([...ISSUE_FILES, `content/metrics/${D}.json`, `content/metrics/inputs/${D}.json`]));
    expect(sorted(w.h.remoteLog()[0]!.files)).toEqual(sorted(r.files));
    expect(w.h.remoteFile(`content/metrics/${D}.json`)).toBe(fs.readFileSync(path.join(staged, "metrics", `${D}.json`), "utf8"));
    expect(w.h.remoteFile(`content/metrics/inputs/${D}.json`)).toBe(fs.readFileSync(path.join(staged, "metrics", "inputs", `${D}.json`), "utf8"));
    expect(w.tree()["state/pace-weekly.json"]).toBe(stateBefore);
    expect(w.h.remoteLog()[0]!.files).not.toContain("content/state/pace-weekly.json");
    // The staged files are the sample's own, so they are the figures the context quoted.
    expect(MetricsFile.parse(parse(w.h.remoteFile(`content/metrics/${D}.json`))).date).toBe(D);
    expect(InputsManifest.parse(parse(w.h.remoteFile(`content/metrics/inputs/${D}.json`))).date).toBe(D);
    expect(sampleMetrics(D).date).toBe(D);
  }, T);

  it("S2: staged files are not written when the tree already holds the day's metrics", async () => {
    const w = makeIssueWorld();
    const staged = runPaths(w.h.root, D).staged;
    fs.mkdirSync(path.join(staged, "metrics", "inputs"), { recursive: true });
    fs.writeFileSync(path.join(staged, "metrics", `${D}.json`), "{ not the stored file");
    const r = await issue(w);
    expect(sorted(r.files)).toEqual(ISSUE_FILES);
  }, T);
});

describe("publishIssue(): what it refuses before anything is written (SPEC §8.7)", () => {
  const nothingChanged = (w: IssueWorld, before: Record<string, string>): void => {
    expect(w.tree()).toEqual(before);
    expect(w.h.remoteLog()).toEqual([]);
    expect(w.originMain()).toBe(w.head());
    expect(w.clean()).toBe(true);
  };

  it("R1: a date that is no Saturday is PublishError(\"not a Saturday\"), whatever else the tree holds", async () => {
    const w = makeIssueWorld();
    const before = w.tree();
    // Dates after the clock, so that "too late" (the 11:00 limit of D) does not come first.
    for (const day of ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"]) {
      const e = await rejects(issue(w, { date: day, deadline: at(day, "04:25") }));
      expect(e, day).toBeInstanceOf(PublishError);
      expect((e as PublishError).code, day).toBe("not a Saturday");
      expect((e as PublishError).codes, day).toEqual([]);
    }
    nothingChanged(w, before);
  }, T);

  it("R2: a tree with no day file D is PublishError(\"no day file\")", async () => {
    const w = makeIssueWorld({ noDay: true });
    const before = w.tree();
    const e = await rejects(issue(w));
    expect(e).toBeInstanceOf(PublishError);
    expect((e as PublishError).code).toBe("no day file");
    nothingChanged(w, before);
  }, T);

  it("R3: an issue already stored is PublishError(\"already published\") unless force, and nothing is written", async () => {
    const w = makeIssueWorld();
    await issue(w);
    const before = w.tree();
    const head = w.head();
    const e = await rejects(issue(w));
    expect(e).toBeInstanceOf(PublishError);
    expect((e as PublishError).code).toBe("already published");
    expect(w.tree()).toEqual(before);
    expect(w.head()).toBe(head);
    expect(w.h.remoteLog()).toHaveLength(1);
  }, T);

  it("R4: after 11:00 it is PublishError(\"too late\"), before the tree is read", async () => {
    const w = makeIssueWorld({ start: "11:05" });
    const before = w.tree();
    const e = await rejects(issue(w));
    expect(e).toBeInstanceOf(PublishError);
    expect((e as PublishError).code).toBe("too late");
    nothingChanged(w, before);
  }, T);

  it("R5: the Saturday and day-file refusals come after the target check: another repository is refused first", async () => {
    const w = makeIssueWorld();
    const e = await rejects(issue(w, { repo: "/nowhere/else.git", date: "2026-11-02", deadline: at("2026-11-02", "04:25") }));
    expect((e as PublishError).code).toBe("wrong repository");
  }, T);

  it("R6: a composer that refuses is PublishError(\"compose\"), logged without text, and nothing is written", async () => {
    const w = makeIssueWorld();
    const before = w.tree();
    const e = await rejects(issue(w, {}, { applyIssue: () => { throw new ApplyError("NO_FINDING", "the issue names no stored finding"); } }));
    expect(e).toBeInstanceOf(PublishError);
    expect((e as PublishError).code).toBe("compose");
    expect(w.lines.some((l) => l.includes("The issue edition could not be composed") || l.includes("could not be composed"))).toBe(true);
    nothingChanged(w, before);
    // An error that is not an ApplyError is the caller's bug and is not hidden.
    const bug = await rejects(issue(w, {}, { applyIssue: () => { throw new TypeError("boom"); } }));
    expect(bug).toBeInstanceOf(TypeError);
  }, T);

  it("R7: a draft for another date than D is the composer's refusal, PublishError(\"compose\")", async () => {
    const w = makeIssueWorld();
    const before = w.tree();
    const draft = validIssueDraft(saturdayWorld(), { date: "2026-10-24" });
    const e = await rejects(issue(w, { draft }));
    expect((e as PublishError).code).toBe("compose");
    nothingChanged(w, before);
  }, T);
});

describe("publishIssue(): the tree is validated as it will stand, and the push (SPEC §8.7 steps 6 to 9)", () => {
  it("V1: a validation error after the write is PublishError(\"validation\") with the codes, and every file is put back", async () => {
    const w = makeIssueWorld();
    const before = w.tree();
    const e = await rejects(issue(w, {}, {
      validateTree: () => ({ ok: false, errors: [{ code: "XREF", path: "issues/x.json", message: "m", severity: "error", hint: null }], warnings: [], issues: [], files: 0 }) as never,
    }));
    expect(e).toBeInstanceOf(PublishError);
    expect((e as PublishError).code).toBe("validation");
    expect((e as PublishError).codes).toEqual(["XREF"]);
    expect(w.tree()).toEqual(before);
    expect(w.h.remoteLog()).toEqual([]);
    expect(w.clean()).toBe(true);
  }, T);

  it("V2: an issue commit that cannot be pushed is reset away, as an edition's is: PublishError(\"push\"), main back where it was", async () => {
    const w = makeIssueWorld();
    const head = w.head();
    w.h.pushes("reject");
    const e = await rejects(issue(w));
    expect(e).toBeInstanceOf(PublishError);
    expect((e as PublishError).code).toBe("push");
    expect(w.head()).toBe(head);
    expect(w.h.remoteLog()).toEqual([]);
    expect(w.tree()[`issues/${D}.json`]).toBeUndefined();
  }, T);

  it("V3: the call writes only paths of the content layout", async () => {
    const w = makeIssueWorld({ staged: true });
    const r = await issue(w);
    for (const f of r.files) expect(CONTENT_LAYOUT(f), f).toBe(true);
    expect(r.files.every((f) => f.startsWith("content/"))).toBe(true);
  }, T);
});

describe("publishIssue(): a dry run (SPEC §8.7)", () => {
  it("D1: writes the files into logs/dry-run/D/ and runs no git command: no commit, content/ untouched", async () => {
    const w = makeIssueWorld();
    const before = w.tree();
    const head = w.head();
    const r = await issue(w, { dryRun: true, freshCopy: true });
    expect(r.sha).toBeNull();
    expect(sorted(r.files)).toEqual(ISSUE_FILES);
    const copy = path.join(w.h.root, "logs", "dry-run", D);
    expect(fs.existsSync(path.join(copy, "issues", `${D}.json`))).toBe(true);
    expect(w.tree()).toEqual(before);
    expect(w.head()).toBe(head);
    expect(w.h.remoteLog()).toEqual([]);
    expect(w.lines.some((l) => l.startsWith("Dry run: issue: "))).toBe(true);
  }, T);

  it("D2: a dry run refuses what a real one refuses, in the copy", async () => {
    const w = makeIssueWorld({ noDay: true });
    const e = await rejects(issue(w, { dryRun: true, freshCopy: true }));
    expect((e as PublishError).code).toBe("no day file");
    const monday = await rejects(issue(w, { dryRun: true, freshCopy: true, date: "2026-11-02" }));
    expect((monday as PublishError).code).toBe("not a Saturday");
  }, T);
});

describe("publishIssue() with force: a stored issue is replaced (SPEC §8.7 \"--force on a Saturday\")", () => {
  it("F1: the second call replaces issues/D.json in a second commit `issue: D`, and a piece the new issue names again is not deleted", async () => {
    const w = makeIssueWorld();
    await issue(w);
    w.h.clock.jump(2 * MIN);
    const draft = validIssueDraft(saturdayWorld(), { generated_at: `${D}T04:07:00+08:00` });
    const r = await issue(w, { force: true, draft });
    const log = w.h.remoteLog();
    expect(log.map((c) => c.subject)).toEqual([`issue: ${D}`, `issue: ${D}`]);
    expect(r.sha).toBe(w.head());
    expect(r.files).toContain(`content/issues/${D}.json`);
    expect(w.tree()[`learn/${NAMED_PIECE}.json`]).toBeDefined();
    expect(Issue.parse(parse(w.h.remoteFile(`content/issues/${D}.json`))).published_at).toBe(r.publishedAt);
  }, T);

  it("F2: a new piece of the first issue that the replacement does not name is deleted in the same commit, with the terms only it defined", async () => {
    const w = makeIssueWorld();
    const url = "https://arxiv.org/abs/2610.88888";
    const piece = newConceptCard({
      text: `A lab notebook is a book where a scientist writes each step of the work. ${conceptText(21)}`,
      terms: [{ new: true, term: "lab notebook", definition: "A book where a scientist writes down each step of the work as it happens." }],
    });
    const first = validIssueDraft(saturdayWorld(), { learn: { id: null, new: piece } });
    await issue(w, { draft: first, evidence: issueEvidenceOf(saturdayWorld(), w.context, [url]) });
    const id = "what-a-lab-notebook-is";
    expect(w.tree()[`learn/${id}.json`]).toBeDefined();
    w.h.clock.jump(2 * MIN);
    const r = await issue(w, { force: true, draft: validIssueDraft(saturdayWorld(), { generated_at: `${D}T04:07:00+08:00` }) });
    expect(w.tree()[`learn/${id}.json`]).toBeUndefined();
    expect(w.h.remoteFile(`content/learn/${id}.json`)).toBeNull();
    expect(r.files).toContain(`content/learn/${id}.json`);
    expect(GlossaryFile.parse(parse(w.h.remoteFile("content/glossary.json"))).terms.some((t) => t.first_learn === id)).toBe(false);
    expect(Issue.parse(parse(w.h.remoteFile(`content/issues/${D}.json`))).learn).toBe(NAMED_PIECE);
    expect(w.clean()).toBe(true);
  }, T);

  it("F3: a correction that names the issue stops a replacement, PublishError(\"compose\"), and nothing is written", async () => {
    const w = makeIssueWorld();
    await issue(w);
    // A correction of the issue is made on the stored tree (as the sample's C-0003 is).
    const file = path.join(w.h.root, "content", "corrections.json");
    const stored = parse<{ corrections: Record<string, unknown>[] }>(fs.readFileSync(file, "utf8"));
    stored.corrections.push({
      id: "C-0009", finding_id: null, edition_date: null, term_id: null, issue_id: D, learn_id: null, type: "correction", date: "2026-11-01",
      reason: { en: "The text left out a limit.", zh: null }, published_at: "2026-11-01T03:30:00+08:00",
    });
    const before = w.tree();
    const e = await rejects(issue(w, { force: true }, { applyIssue: (input) => {
      if (input.world.corrections.length >= 0) throw new ApplyError("ISSUE_CORRECTED", "a correction names the issue");
      throw new Error("unreachable");
    } }));
    expect((e as PublishError).code).toBe("compose");
    expect(w.tree()).toEqual(before);
    expect(stored.corrections.at(-1)!.id).toBe("C-0009");
  }, T);
});

// ── The hand form ────────────────────────────────────────────────────────────────────────────────

describe("npm run publish -- --date D --issue (SPEC §8.7 \"By hand\")", () => {
  const cli = async (w: IssueWorld, argv: string[], deps: Parameters<typeof main>[1] = {}, contentDir?: string) => {
    const cap = captureOutput();
    try {
      const code = await w.run(() => {
        if (contentDir !== undefined) process.env.UT_CONTENT_DIR = contentDir;
        return main(argv, { arch: "arm64", now: w.h.clock, repo: w.h.remote, sleep: w.h.deps.sleep, ...deps });
      });
      expect([...cap.out, ...cap.err].join("\n")).not.toContain(EM_DASH);
      return { code, out: [...cap.out], err: [...cap.err] };
    } finally {
      cap.restore();
    }
  };

  it("H1: USAGE names --issue beside --data-only and --state, and the flags are exclusive", async () => {
    expect(USAGE).toBe("Usage: tsx scripts/publish.ts --date YYYY-MM-DD [--data-only | --state | --issue] [--force] [--dry-run]");
    const w = makeIssueWorld();
    for (const argv of [["--date", D, "--issue", "--data-only"], ["--date", D, "--issue", "--state"], ["--date", D, "--data-only", "--state", "--issue"]]) {
      const r = await cli(w, argv);
      expect(r.code, argv.join(" ")).toBe(2);
      expect(r.err.join("\n")).toContain("--data-only, --state and --issue cannot be used together.");
      expect(r.err.join("\n")).toContain(USAGE);
      expect(r.out).toEqual([]);
    }
    expect(w.h.remoteLog()).toEqual([]);
    expect(fs.existsSync(runPaths(w.h.root, D).lock)).toBe(false);
  }, T);

  it("H2: publishes a valid drafts/D.issue.json against the run's logs and the stored records: exit 0 and one commit `issue: D`", async () => {
    const w = makeIssueWorld();
    w.runFiles();
    const r = await cli(w, ["--date", D, "--issue"]);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out.join("\n")).toMatch(new RegExp(`Issue for ${D} published \\([0-9a-f]{7}\\)\\.`));
    const log = w.h.remoteLog();
    expect(log.map((c) => c.subject)).toEqual([`issue: ${D}`]);
    expect(sorted(log[0]!.files)).toEqual(ISSUE_FILES);
    expect(fs.existsSync(runPaths(w.h.root, D).lock)).toBe(false);
    expect(w.clean()).toBe(true);
  }, T);

  it("H3: off a Saturday and with no day file it is exit 1 before the draft is read, with the reason", async () => {
    const w = makeIssueWorld();
    const monday = await cli(w, ["--date", "2026-11-02", "--issue"]);
    expect(monday).toEqual({ code: 1, out: [], err: ["Nothing published: 2026-11-02 is not a Saturday."] });
    const noDay = makeIssueWorld({ noDay: true });
    const r = await cli(noDay, ["--date", D, "--issue"]);
    expect(r).toEqual({ code: 1, out: [], err: [`Nothing published: content/briefs/${D}.json is not stored, and the issue is written on the day file.`] });
    expect(w.h.remoteLog()).toEqual([]);
    expect(noDay.h.remoteLog()).toEqual([]);
  }, T);

  it("H4: a missing draft, context or evidence is exit 1 naming the file, and an invalid draft names its codes", async () => {
    const w = makeIssueWorld();
    expect(await cli(w, ["--date", D, "--issue"])).toEqual({ code: 1, out: [], err: [`drafts/${D}.issue.json is missing: nothing was published.`] });
    w.runFiles();
    fs.rmSync(runPaths(w.h.root, D).issueContextLog);
    expect(await cli(w, ["--date", D, "--issue"])).toEqual({ code: 1, out: [], err: [`logs/${D}.issue-context.json is missing: nothing was published.`] });
    w.runFiles();
    fs.rmSync(runPaths(w.h.root, D).issueEvidence);
    expect(await cli(w, ["--date", D, "--issue"])).toEqual({ code: 1, out: [], err: [`logs/${D}.issue-evidence.json is missing: nothing was published.`] });
    const bad = structuredClone(w.draft) as DraftIssue;
    bad.developments[1]!.finding_id = "math-2026-9999";
    w.runFiles({ draft: bad });
    const r = await cli(w, ["--date", D, "--issue"]);
    expect(r.code).toBe(1);
    expect(r.err).toHaveLength(1);
    expect(r.err[0]).toMatch(new RegExp(`^drafts/${D}\\.issue\\.json has \\d+ validation errors \\(.*REF_UNKNOWN.*\\): nothing was published\\.$`));
    expect(w.h.remoteLog()).toEqual([]);
    expect(w.clean()).toBe(true);
  }, T);

  it("H5: a draft that is not JSON or does not match its schema is exit 1, nothing published", async () => {
    const w = makeIssueWorld();
    w.runFiles();
    fs.writeFileSync(runPaths(w.h.root, D).issueDraft, "{ not json");
    expect(await cli(w, ["--date", D, "--issue"])).toEqual({ code: 1, out: [], err: [`drafts/${D}.issue.json is not JSON: nothing was published.`] });
    fs.writeFileSync(runPaths(w.h.root, D).issueContextLog, JSON.stringify({ date: D }));
    w.runFiles({ draft: w.draft });
    fs.writeFileSync(runPaths(w.h.root, D).issueContextLog, JSON.stringify({ date: D }));
    expect(await cli(w, ["--date", D, "--issue"])).toEqual({ code: 1, out: [], err: [`logs/${D}.issue-context.json does not match its schema: nothing was published.`] });
  }, T);

  it("H6: after 11:00, off arm64, with a held lock and with UT_CONTENT_DIR set it is refused as the other forms are", async () => {
    const late = makeIssueWorld({ start: "11:05" });
    late.runFiles();
    expect(await cli(late, ["--date", D, "--issue"])).toEqual({ code: 1, out: [], err: [tooLateLine("11:00")] });
    const w = makeIssueWorld();
    w.runFiles();
    expect(await cli(w, ["--date", D, "--issue"], { arch: "x64" })).toEqual({ code: 1, out: [], err: [NOT_ARM64] });
    const elsewhere = await cli(w, ["--date", D, "--issue"], {}, "logs/dry-run/tree");
    expect(elsewhere).toEqual({ code: 2, out: [], err: ["UT_CONTENT_DIR is set (logs/dry-run/tree). A real publish reads and writes content/ only: unset it, or add --dry-run."] });
    const lock = runPaths(w.h.root, D).lock;
    const got = acquireLock(lock, w.h.clock());
    expect(got.acquired).toBe(true);
    try {
      const held = await cli(w, ["--date", D, "--issue"]);
      expect(held.code).toBe(1);
      expect(held.err).toHaveLength(1);
      expect(held.err[0]).toMatch(new RegExp(`^Unveiling Tracker ${D}: another run is in progress \\(started \\d{2}:\\d{2}\\); nothing done\\.$`));
      expect(fs.existsSync(lock)).toBe(true);
    } finally {
      releaseLock(lock);
    }
    expect(w.h.remoteLog()).toEqual([]);
  }, T);

  it("H7: --dry-run writes into logs/dry-run/D/ and commits nothing", async () => {
    const w = makeIssueWorld();
    w.runFiles();
    const before = w.tree();
    const head = w.head();
    const r = await cli(w, ["--date", D, "--issue", "--dry-run"]);
    expect(r).toMatchObject({ code: 0 });
    expect(r.out).toContain(`Dry run: the issue for ${D} is in logs/dry-run/${D}.`);
    expect(fs.existsSync(path.join(w.h.root, "logs", "dry-run", D, "issues", `${D}.json`))).toBe(true);
    expect(w.tree()).toEqual(before);
    expect(w.head()).toBe(head);
    expect(w.h.remoteLog()).toEqual([]);
  }, T);

  it("H8: a stored issue is refused without --force (exit 1) and replaced with it (a second commit)", async () => {
    const w = makeIssueWorld();
    w.runFiles();
    expect((await cli(w, ["--date", D, "--issue"])).code).toBe(0);
    const again = await cli(w, ["--date", D, "--issue"]);
    expect(again).toEqual({ code: 1, out: [], err: ["Nothing published: already published."] });
    w.h.clock.jump(2 * MIN);
    const forced = await cli(w, ["--date", D, "--issue", "--force"]);
    expect(forced.err).toEqual([]);
    expect(forced.code).toBe(0);
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`issue: ${D}`, `issue: ${D}`]);
  }, T);

  it("H9: --force is refused, exit 1, when a stored correction names the issue", async () => {
    const w = makeIssueWorld();
    w.runFiles();
    expect((await cli(w, ["--date", D, "--issue"])).code).toBe(0);
    // A correction of the issue arrives on origin and is synced.
    // The sample's own correction of this issue (the rolled-back tree lacks it), so the record is a valid one.
    const sample = parse<{ corrections: Record<string, unknown>[] }>(fs.readFileSync(path.join("fixtures", "site-content", "corrections.json"), "utf8"));
    const named = sample.corrections.find((c) => c.issue_id === D);
    expect(named).toBeDefined();
    const corrections = parse<{ corrections: Record<string, unknown>[] }>(w.h.remoteFile("content/corrections.json"));
    corrections.corrections.push(named!);
    w.h.commitOnRemote({ "content/corrections.json": `${JSON.stringify(corrections, null, 2)}\n` }, "status: test correction");
    w.h.clock.jump(2 * MIN);
    const r = await cli(w, ["--date", D, "--issue", "--force"]);
    expect(r.code).toBe(1);
    expect(r.err).toHaveLength(1);
    expect(r.err[0]).toMatch(new RegExp(`^The issue of ${D} cannot be replaced \\(ISSUE_CORRECTED\\)`));
    expect(r.err[0]).toMatch(/Nothing was published\.$/);
    expect(w.h.remoteLog().map((c) => c.subject)).toEqual([`issue: ${D}`, "status: test correction"]);
  }, T);
});

describe("the issue commit's place among the commit forms", () => {
  it("C1: commitTitle(\"issue\") is `issue: D` and refuses a date that is not one", () => {
    expect(commitTitle("issue", { date: D })).toBe(`issue: ${D}`);
    expect(() => commitTitle("issue", { date: "soon" })).toThrow(/not a valid date/);
    expect(() => commitTitle("issue", { date: `${D}\nedition: ${D} (full)` })).toThrow(/not a valid date/);
    expect(COMMIT_RE.test(`issue: ${D}`)).toBe(true);
    expect(COMMIT_RE.test(`issue: ${D} (late)`)).toBe(false);
  });
});
