// The reads the morning's stages share (SPEC §3 `lib/run-inputs.ts`; §4.15 and §8.5 for the context, §8.2's stages for who reads
// what): the stored brief and status of a date, the recent briefs, the stored findings, corrections, reader reports, glossary and
// archive index in `content/`, and the day's metrics file, committed or staged in `cache/staged/D/` by `runMetrics()`. The pack
// is read by the stages themselves (`Pack.parse` on `packs/D.json`), and the standing stories come with the config
// (`config.standingStories`), so neither has a reader here.
//
// Pure reads: nothing here writes, and a file that is missing, is not JSON or breaks its schema is `null` (or left out of a list),
// never a throw: a stage that needs a file says so in its own words (`E_*`), and the validator, which reads the stored records
// itself (`scripts/validate.ts`, SPEC §8.6), is the one that stops a run on an unreadable record. `readFindings()`, `readBrief()`
// and `readHistory()` say what they left out, through an optional `log`, since a finding or an edition missing from a list would
// otherwise change a context without a trace (a brief that is not there at all is no news: most days have one, some do not).
// `contentDir` is an absolute folder (`RunPaths.content`); `root` is the repo root holding `cache/`.
//
// Cyber's lib/run-inputs.ts at the fork commit 3ced1fb, adapted: `readBrief()`, `readHistory()`, `readStatus()`,
// `readCorrections()`, `readArchiveIndex()` and `metricsFor()` keep their names, signatures and behaviour (the file parsed with its
// schema, a date other than the file name's refused, the committed metrics preferred to the staged; the two brief readers gain the
// optional `log` last); the readers of the lists
// this project keeps in files (`readReports()`, `readGlossary()`, `readFinding()`, `readFindings()`) and `briefDatesBefore()` are
// new. Cyber's domain parts (its exploited-flaw index, its regions base, its claims file, and the reads of earlier editions built
// on them) go with its domain, and so does `standingLast()`: a standing story here is a list of findings, which the config holds.

import fs from "node:fs";
import path from "node:path";
import type { z } from "zod";
import { addDays, isValidDate } from "./dates";
import { cachePaths } from "./feeds/cache";
import { compareFindingIds, byCodeUnit } from "./ids";
import { Brief } from "./schema/brief";
import { ID_PATTERNS } from "./schema/common";
import { Finding } from "./schema/finding";
import { GlossaryFile } from "./schema/glossary";
import { InputsManifest, MetricsFile } from "./schema/metrics";
import { ArchiveIndex, CorrectionsFile, ReportsFile } from "./schema/misc";
import { StatusFile } from "./schema/status";

/** Why a file gave nothing: it is not there, it cannot be read as JSON text, or its JSON breaks its schema. */
type Why = "missing" | "unreadable" | "not JSON" | "breaks its schema";

type Parsed<S extends z.ZodType> = { ok: true; text: string; value: z.output<S> } | { ok: false; why: Why };

/** The file parsed with `schema`, with its text, or the reason it gave nothing. */
function parseFile<S extends z.ZodType>(file: string, schema: S): Parsed<S> {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return { ok: false, why: code === "ENOENT" ? "missing" : "unreadable" };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, why: "not JSON" };
  }
  const r = schema.safeParse(json);
  return r.success ? { ok: true, text, value: r.data } : { ok: false, why: "breaks its schema" };
}

/** The file's value parsed with `schema`; null when it is missing, not JSON or fails the schema. */
function readParsed<S extends z.ZodType>(file: string, schema: S): z.output<S> | null {
  const r = parseFile(file, schema);
  return r.ok ? r.value : null;
}

// ── Editions ─────────────────────────────────────────────────────────────────────────────────────

/**
 * briefs/D.json; null when missing, invalid, or dated other than its file name. A file that is there and gives nothing is reported to
 * `log` as `run-inputs: left out briefs/D.json (<why>)`, why being unreadable, not JSON, breaks its schema or holds the edition X;
 * one that is not there is not.
 */
export function readBrief(contentDir: string, date: string, log?: (line: string) => void): Brief | null {
  if (!isValidDate(date)) return null;
  const parsed = parseFile(path.join(contentDir, "briefs", `${date}.json`), Brief);
  if (!parsed.ok) {
    if (parsed.why !== "missing") log?.(`run-inputs: left out briefs/${date}.json (${parsed.why})`);
    return null;
  }
  if (parsed.value.date !== date) {
    log?.(`run-inputs: left out briefs/${date}.json (holds the edition ${parsed.value.date})`);
    return null;
  }
  return parsed.value;
}

/** The briefs dated D - days to D - 1 that exist and parse, newest first; `log` is `readBrief()`'s. */
export function readHistory(contentDir: string, date: string, days: number, log?: (line: string) => void): Brief[] {
  const out: Brief[] = [];
  for (let i = 1; i <= days; i++) {
    const brief = readBrief(contentDir, addDays(date, -i), log);
    if (brief !== null) out.push(brief);
  }
  return out;
}

/** The dates of the `briefs/YYYY-MM-DD.json` files in `contentDir` dated before `date`, oldest first; the files are not read. */
export function briefDatesBefore(contentDir: string, date: string): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(path.join(contentDir, "briefs"));
  } catch {
    return [];
  }
  return names
    .map((name) => /^(\d{4}-\d{2}-\d{2})\.json$/.exec(name)?.[1])
    .filter((d): d is string => d !== undefined && isValidDate(d) && d < date)
    .sort(byCodeUnit);
}

/** status/D.json; null when missing, invalid, or dated other than its file name. */
export function readStatus(contentDir: string, date: string): StatusFile | null {
  if (!isValidDate(date)) return null;
  const status = readParsed(path.join(contentDir, "status", `${date}.json`), StatusFile);
  return status !== null && status.date === date ? status : null;
}

// ── The stored lists ─────────────────────────────────────────────────────────────────────────────

/** corrections.json; null when missing or invalid. */
export function readCorrections(contentDir: string): CorrectionsFile | null {
  return readParsed(path.join(contentDir, "corrections.json"), CorrectionsFile);
}

/** reports.json (the reader reports, SPEC §4.10); null when missing or invalid. */
export function readReports(contentDir: string): ReportsFile | null {
  return readParsed(path.join(contentDir, "reports.json"), ReportsFile);
}

/** glossary.json; null when missing or invalid. */
export function readGlossary(contentDir: string): GlossaryFile | null {
  return readParsed(path.join(contentDir, "glossary.json"), GlossaryFile);
}

/** archive-index.json; null when missing or invalid. */
export function readArchiveIndex(contentDir: string): ArchiveIndex | null {
  return readParsed(path.join(contentDir, "archive-index.json"), ArchiveIndex);
}

// ── Findings ─────────────────────────────────────────────────────────────────────────────────────

/** findings/<id>.json; null when `id` is not a finding id, or the file is missing, invalid, or holds another id. */
export function readFinding(contentDir: string, id: string): Finding | null {
  if (!ID_PATTERNS.finding.test(id)) return null;
  const finding = readParsed(path.join(contentDir, "findings", `${id}.json`), Finding);
  return finding !== null && finding.id === id ? finding : null;
}

/**
 * Every finding in `contentDir/findings/`, in `compareFindingIds()` order: a file whose name is not `<finding id>.json` is not one
 * (it is passed over unread), and one that is missing at the read, unreadable, not JSON, breaking its schema or holding another id
 * is left out, each reported to `log` as `run-inputs: left out findings/<name> (<why>)` so that a context built without it says so.
 */
export function readFindings(contentDir: string, log?: (line: string) => void): Finding[] {
  let names: string[];
  try {
    names = fs.readdirSync(path.join(contentDir, "findings"));
  } catch {
    return [];
  }
  const out: Finding[] = [];
  for (const name of names.sort(byCodeUnit)) {
    const m = /^(.+)\.json$/.exec(name);
    if (m === null || !ID_PATTERNS.finding.test(m[1]!)) continue;
    const parsed = parseFile(path.join(contentDir, "findings", name), Finding);
    if (!parsed.ok) {
      log?.(`run-inputs: left out findings/${name} (${parsed.why})`);
    } else if (parsed.value.id !== m[1]) {
      log?.(`run-inputs: left out findings/${name} (holds the finding ${parsed.value.id})`);
    } else {
      out.push(parsed.value);
    }
  }
  return out.sort((a, b) => compareFindingIds(a.id, b.id));
}

// ── The day's metrics ────────────────────────────────────────────────────────────────────────────

/** What metricsFor() returns: the file parsed, where it came from, its bytes as text, and D's inputs manifest. */
export interface MetricsForResult {
  metrics: MetricsFile;
  /** True when metrics/D.json is committed under contentDir; false when it is staged. */
  committed: boolean;
  /** The metrics file's text, exactly as stored. */
  text: string;
  /** metrics/inputs/D.json, committed, else staged; null when neither parses. */
  inputs: InputsManifest | null;
}

/**
 * metrics/D.json committed under contentDir, else staged in cache/staged/D/metrics/D.json (`runMetrics()`'s layout, SPEC §8.4);
 * null when neither exists and parses for D. The inputs manifest is read the same way, from the same place first.
 */
export function metricsFor(root: string, contentDir: string, date: string): MetricsForResult | null {
  if (!isValidDate(date)) return null;
  const staged = cachePaths(root).stagedMetrics(date);
  const fileOf = (dir: string) => {
    const r = parseFile(path.join(dir, "metrics", `${date}.json`), MetricsFile);
    return r.ok && r.value.date === date ? r : null;
  };
  const manifestOf = (dir: string) => {
    const manifest = readParsed(path.join(dir, "metrics", "inputs", `${date}.json`), InputsManifest);
    return manifest !== null && manifest.date === date ? manifest : null;
  };
  const committed = fileOf(contentDir);
  const found = committed ?? fileOf(staged);
  if (found === null) return null;
  return { metrics: found.value, committed: committed !== null, text: found.text, inputs: manifestOf(contentDir) ?? manifestOf(staged) };
}
