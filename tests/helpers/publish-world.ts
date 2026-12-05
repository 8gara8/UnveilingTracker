// The world the publish tests run in (SPEC §8.7 "Tests"): the shared harness (tests/helpers/harness.ts: a bare remote and a clone) whose
// content/ holds the sample week's records as they stand just before the weekday edition of 2026-10-14, the morning's staged metrics
// files in cache/staged/D/, and a helper for each thing a test must do to the stand-in GitHub or to the clone. Everything here is built from
// the sample builder (`fixtures/src/site.ts`), so a commit the tests make is the real composers' work over a real, valid tree.
//
// Cyber's tests/helpers/publish-world.ts at the fork commit 3ced1fb, adapted: the tree is this project's sample week (briefs of the two
// days before D, the findings, glossary, corrections and reports stored before D, the metrics and status files of those days, and the
// archive index as it stood), where Cyber's is its own domain's; the remote helpers (`moveOnRemote`, `removeOnRemote`) are new, since
// SPEC §8.7's push loop checks what origin's moves do to a commit; the output capture of the CLI is Cyber's pattern.

import fs from "node:fs";
import path from "node:path";
import { afterEach, vi } from "vitest";
import { editionDraft } from "@/fixtures/src/drafts";
import { editionContext, editionEvidence, editionPack, paceState } from "@/fixtures/src/inputs";
import { SAMPLE_COMMIT, buildSample, type SampleDay, type SampleState } from "@/fixtures/src/site";
import { morningLeavesIt } from "@/fixtures/src/state";
import { CONFIG_DIR, loadConfig, type LoadedConfig } from "@/lib/config";
import { addDays, at, dataCutoffFor, lastSunday } from "@/lib/dates";
import { jsonText } from "@/lib/json";
import { normalizeUrl } from "@/lib/urls";
import { Brief } from "@/lib/schema/brief";
import { Finding } from "@/lib/schema/finding";
import { GlossaryFile } from "@/lib/schema/glossary";
import { InputsManifest, MetricsFile, PaceWeeklyFile } from "@/lib/schema/metrics";
import { ArchiveIndex, CorrectionsFile, ReportsFile } from "@/lib/schema/misc";
import { RunRecord, StatusFile } from "@/lib/schema/status";
import { MIN } from "@/scripts/lib/clock";
import { runPaths } from "@/scripts/lib/paths";
import { newRunRecord, runIdFor, setStage } from "@/scripts/lib/status";
import type { PublishOptions } from "@/scripts/publish";
import { PIPELINE_DATE, REPO, inRoot, makeHarness, type Harness, type HarnessOptions } from "./harness";

/** The edition the publish tests run for: the sample's weekday, 2026-10-14 (the harness's own date). */
export const D = PIPELINE_DATE;

/** The report that the re-check's intake brings in on D: stored before D, this one is not yet in `reports.json`. */
export const INTAKE_REPORT = "R-0002";

const clone = <T>(v: T): T => structuredClone(v);

/** The sample's day D: its stored brief, metrics, inputs and status, and the records stored just before it. */
export function sampleDayD(): SampleDay {
  const day = buildSample().days.find((x) => x.date === D);
  if (!day) throw new Error(`publish-world: the sample has no day ${D}`);
  return day;
}

/** The records stored before D, the reports intake of D brought in (what `publishFull()` is given as `intake`). */
export function recordsBeforeD(): SampleState {
  return clone(sampleDayD().before);
}

/**
 * The archive index as it stood before D: the sample's (the whole week's) cut back to the briefs and findings stored before D, each URL kept
 * only with the references that still exist and only when it was first cited before D.
 */
function archiveBeforeD(state: SampleState): ArchiveIndex {
  const sample = buildSample().archive;
  const briefDates = new Set(state.briefs.map((b) => b.date));
  const findingIds = new Set(state.findings.map((f) => f.id));
  const exists = (ref: string): boolean => (ref.endsWith("/brief") ? briefDates.has(ref.slice(0, 10)) : findingIds.has(ref));
  const urls = Object.fromEntries(
    Object.entries(sample.urls)
      .map(([url, e]) => [url, { ...e, refs: e.refs.filter(exists) }] as const)
      .filter(([, e]) => e.refs.length > 0 && e.first_cited < D),
  );
  return ArchiveIndex.parse({ ...sample, editions: sample.editions.filter((e) => briefDates.has(e.date)), urls });
}

/** Every file of content/ before D except the weekly state's seed copy: repo-relative to content/, with its bytes. */
export function contentBeforeD(): Map<string, string> {
  const sample = buildSample();
  const state = recordsBeforeD();
  const out = new Map<string, string>();
  for (const f of state.findings) out.set(`findings/${f.id}.json`, jsonText(f, Finding));
  out.set("glossary.json", jsonText({ schema_version: 1, terms: state.glossary }, GlossaryFile));
  out.set("corrections.json", jsonText({ schema_version: 1, corrections: state.corrections }, CorrectionsFile));
  out.set("reports.json", jsonText({ schema_version: 1, reports: state.reports.filter((r) => r.id !== INTAKE_REPORT) }, ReportsFile));
  for (const day of sample.days.filter((x) => x.date < D)) {
    out.set(`briefs/${day.date}.json`, jsonText(day.brief, Brief));
    out.set(`metrics/${day.date}.json`, jsonText(day.metrics, MetricsFile));
    out.set(`metrics/inputs/${day.date}.json`, jsonText(day.inputs, InputsManifest));
    out.set(`status/${day.date}.json`, jsonText(day.status, StatusFile));
  }
  out.set("archive-index.json", jsonText(archiveBeforeD(state), ArchiveIndex));
  // The weekly state D's morning leaves is the staged one; what is committed is the state as the day before left it.
  const cutoff = lastSunday(dataCutoffFor(D));
  out.set("state/pace-weekly.json", jsonText(morningLeavesIt(paceState(cutoff, addDays(D, -1))), PaceWeeklyFile));
  return out;
}

/** The files the metrics stage staged for D in cache/staged/D/ (SPEC §8.4), relative to that folder: the metrics file, its inputs, the Pace state. */
export function stagedFilesForD(): Map<string, string> {
  const day = sampleDayD();
  const out = new Map<string, string>();
  out.set(`metrics/${D}.json`, jsonText(day.metrics, MetricsFile));
  out.set(`metrics/inputs/${D}.json`, jsonText(day.inputs, InputsManifest));
  out.set("state/pace-weekly.json", fs.readFileSync(path.join(REPO, "fixtures", "state", "pace-weekly.json"), "utf8"));
  return out;
}

function writeAll(base: string, files: ReadonlyMap<string, string>): void {
  for (const [rel, text] of files) {
    const file = path.join(base, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
}

export interface PublishWorld {
  h: Harness;
  date: string;
  /** config/ of the clone, loaded. */
  config: LoadedConfig;
  /** The lines publish logged, oldest first. */
  lines: string[];
  /** The sample's day D. */
  day: SampleDay;
  /** The records stored before D, with the intake of D in `reports`. */
  before: SampleState;
  /** Runs `fn` in the clone with the harness's environment (`inRoot`). */
  run<T>(fn: () => Promise<T>): Promise<T>;
  /** A run record that started at the test clock's time (open: no outcome yet); `attempt` 1 unless given. */
  record(over?: { attempt?: number; runId?: string; startedAt?: number; trigger?: RunRecord["trigger"] }): RunRecord;
  /** A record as a finished run leaves it: closed, with the data-only stage ok. */
  closed(rec: RunRecord, outcome: NonNullable<RunRecord["outcome"]>, edition?: RunRecord["edition"]): RunRecord;
  /** The options every call shares; the clock, the remote, the config, the log, the instant sleep. */
  opts(over?: Partial<PublishOptions>): PublishOptions;
  /** The arguments `publishFull()` takes beyond `opts()`, for the sample's weekday draft. */
  fullArgs(): {
    force: false; edition: "full"; draft: ReturnType<typeof editionDraft>; context: ReturnType<typeof editionContext>;
    evidence: ReturnType<typeof editionEvidence>; snapshots: Record<string, { sha256: string; fetched_at: string }>; script: []; intake: SampleState["reports"]; feeds: string[];
  };
  /** Writes the run files the manual CLI reads: drafts/D.json, logs/D.context.json, logs/D.evidence.json and packs/D.json. */
  runFiles(over?: { draft?: unknown }): void;
  /** A commit on origin's main that moves `from` to `to` (paths in the repository) through a scratch clone; the hook is not run. */
  moveOnRemote(from: string, to: string, subject: string): string;
  /** The text of a file on origin's main, null when absent. */
  remote(rel: string): string | null;
  /** The commit subjects of origin's main after the seed, oldest first. */
  subjects(): string[];
  /** A local commit in the clone with the given files written (repo-relative), for a status or a state commit the loop left unpushed. */
  localCommit(files: Record<string, string>, subject: string): string;
  /** The clone's HEAD. */
  head(): string;
  dispose(): void;
}

let live: PublishWorld[] = [];
afterEach(() => {
  for (const w of live.splice(0)) w.dispose();
});

export interface WorldOptions extends Pick<HarnessOptions, "start"> {
  /** Stage D's metrics files in cache/staged/D/ (default true). */
  staged?: boolean;
}

export function makePublishWorld(o: WorldOptions = {}): PublishWorld {
  const tree = contentBeforeD();
  const h = makeHarness({
    date: D,
    start: o.start ?? "03:52",
    seed: (hh) => writeAll(path.join(hh.root, "content"), tree),
  });
  const config = loadConfig(path.join(h.root, CONFIG_DIR));
  const lines: string[] = [];
  const day = sampleDayD();
  if (o.staged !== false) writeAll(runPaths(h.root, D).staged, stagedFilesForD());

  const shell = (args: string[]): string => h.git(...args);
  const w: PublishWorld = {
    h,
    date: D,
    config,
    lines,
    day,
    before: recordsBeforeD(),
    run: (fn) => inRoot(h, fn),
    record(over = {}) {
      const startedAt = over.startedAt ?? h.clock();
      const rec = newRunRecord({
        runId: over.runId ?? runIdFor(startedAt), trigger: over.trigger ?? "schedule", attempt: over.attempt ?? 1, startedAt, codeCommit: SAMPLE_COMMIT,
      });
      setStage(rec, "preflight", { status: "ok", started: startedAt, ended: startedAt });
      return rec;
    },
    closed(rec, outcome, edition = null) {
      const out = clone(rec);
      out.outcome = outcome;
      out.edition = edition;
      out.finished_at = rec.started_at;
      return RunRecord.parse(out);
    },
    opts(over = {}) {
      return {
        root: h.root, date: D, deadline: at(D, "04:25"), now: h.clock, dryRun: false, repo: h.remote, config, records: [w.record()],
        log: (l: string) => void lines.push(l), sleep: h.deps.sleep, ...over,
      };
    },
    fullArgs() {
      return {
        force: false, edition: "full", draft: clone(editionDraft("weekday")), context: clone(editionContext("weekday")), evidence: clone(editionEvidence("weekday")),
        snapshots: {}, script: [], intake: clone(w.before.reports), feeds: [],
      };
    },
    runFiles(over = {}) {
      const P = runPaths(h.root, D);
      const files = new Map<string, string>([
        [path.relative(h.root, P.draft), jsonText(over.draft ?? editionDraft("weekday"))],
        [path.relative(h.root, P.contextLog), jsonText(editionContext("weekday"))],
        [path.relative(h.root, P.evidence), jsonText(editionEvidence("weekday"))],
        [path.relative(h.root, P.pack), jsonText(editionPack("weekday"))],
      ]);
      writeAll(h.root, files);
    },
    moveOnRemote(from, to, subject) {
      const dir = fs.mkdtempSync(path.join(h.base, "mv-"));
      try {
        h.git("-C", h.base, "clone", "-q", "--branch", "main", h.remote, dir);
        fs.mkdirSync(path.dirname(path.join(dir, to)), { recursive: true });
        h.git("-C", dir, "mv", from, to);
        h.git("-C", dir, "commit", "-q", "-m", subject);
        const sha = h.git("-C", dir, "rev-parse", "HEAD");
        h.git("-C", h.remote, "fetch", "-q", dir, "refs/heads/main:refs/heads/main");
        return sha;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
    remote: (rel) => h.remoteFile(rel),
    subjects: () => h.remoteLog().map((c) => c.subject),
    localCommit(files, subject) {
      writeAll(h.root, new Map(Object.entries(files)));
      shell(["add", "--", ...Object.keys(files)]);
      shell(["commit", "-q", "-m", subject]);
      return shell(["rev-parse", "HEAD"]);
    },
    head: () => shell(["rev-parse", "HEAD"]),
    dispose: () => h.dispose(),
  };
  live.push(w);
  return w;
}

/** What a CLI run wrote: standard output and standard error, line by line. */
export interface Captured {
  out: string[];
  err: string[];
  restore(): void;
}

/** Spies on process.stdout.write and process.stderr.write (the CLI's two streams) until restored. */
export function captureOutput(): Captured {
  const out: string[] = [];
  const err: string[] = [];
  const o = vi.spyOn(process.stdout, "write").mockImplementation(((chunk: string | Uint8Array) => {
    out.push(...String(chunk).split("\n").filter((l) => l !== ""));
    return true;
  }) as typeof process.stdout.write);
  const e = vi.spyOn(process.stderr, "write").mockImplementation(((chunk: string | Uint8Array) => {
    err.push(...String(chunk).split("\n").filter((l) => l !== ""));
    return true;
  }) as typeof process.stderr.write);
  return { out, err, restore: () => { o.mockRestore(); e.mockRestore(); } };
}

/** The URL keys a sample draft cites (for tests that give a snapshot hash): its sources, normalised. */
export const citedKeys = (draft: { sources: readonly { url: string }[] }): string[] => draft.sources.map((s) => normalizeUrl(s.url));

/** Minutes after the test clock's start, as an epoch ms on the same clock. */
export const after = (h: Harness, minutes: number): number => h.clock() + minutes * MIN;
