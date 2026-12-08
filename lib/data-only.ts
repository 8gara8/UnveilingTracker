// composeDataOnly() (SPEC §4.5 "data-only", §8.2 stage 5, §8.7): the data-only edition the script writes when the drafting agent's run
// cannot go on (E_DATA_ONLY, or a run that ends after its metrics). It is the pure half of `publishDataOnly()` in scripts/publish.ts:
// every input is passed in and nothing is read, written or timed here.
//
// What it composes, and nothing else (§4.5: a data-only brief leaves lead, story, items, ideas, also, deep_dive, review, corrections,
// sources and disclosure empty or null):
//   - the Pace: the metrics file's sentence and status, and the Sunday its data runs to;
//   - the script's rung changes (§5.8): the notice joins its finding as the next source and the finding gets the script's entry (the
//     same `applyScriptChanges()` the full edition uses, so an entry a data-only edition wrote is not written again by the full one);
//   - the reports intake: the reports list as the re-check's intake left it (JL's closes, new reports), written when it changed, and
//     the brief lists each report decided on D;
//   - the data-only notice (`DATA_ONLY_NOTICE`), `late`, `computed` (all zero) and the provenance.
// Every finding written gets `updated` D and its `disclosure` (§4.4), and the archive index gets the references of the findings written
// and of the brief.
//
// `languages.zh` is true unless something the brief names has no Chinese: LANG_PARITY asks a data-only edition (it names findings
// through `rung_changes` and `reports`) for the title of each finding it names and each rung note recorded on D, so a finding whose
// `title.zh` is null, or whose D note has no `zh`, makes the brief English-only. The notice is the data-only notice either way (§4.5).
// In P3 every finding a morning publishes is English-only, so a data-only edition that names one is `languages.zh` false; a Ledger
// seed has both languages and a data-only edition that names only seeds is `languages.zh` true. The Chinese join is P6's (SPEC §10 P6).
//
// Cyber's lib/data-only.ts at the fork commit 3ced1fb, adapted: its `composeDataOnly()` result (the brief, the findings written, the
// archive index) and its idempotent script changes are the pattern; its domain-specific blocks and intake are Cyber's
// domain parts and are not here. `fixtures/src/site.ts` `publishDataOnly()` is the sample's own version of this function:
// `tests/data-only.test.ts` holds this one to it.

import { isDeepStrictEqual } from "node:util";
import type { LoadedConfig } from "./config";
import { weekday } from "./dates";
import { byCodeUnit, compareFindingIds } from "./ids";
import {
  ApplyError, applyScriptChanges, findingDisclosure, lateOf, sortedWorld, updateArchiveIndex, type PaceInput, type ScriptInput, type SnapshotHashes, type StoredWorld,
} from "./apply";
import { WeekdayBrief } from "./schema/brief";
import type { IsoDate } from "./schema/common";
import { Finding } from "./schema/finding";
import { Report, ReportsFile, type ArchiveIndex } from "./schema/misc";
import { validatePublished } from "./validate-stored";
import type { ValidationResult } from "./validate";
import { formatForWeekday, statusNote } from "./vocab";

export interface DataOnlyInput {
  readonly date: IsoDate;
  readonly config: LoadedConfig;
  /** Everything stored before the edition (`StoredWorld`, lib/apply.ts); `reports` is as stored before the intake. */
  readonly world: StoredWorld;
  /** From the day's metrics file (`paceInputOf()`), or `missingPaceInput()`. */
  readonly pace: PaceInput;
  /** The morning's script rung changes (§5.8). */
  readonly script: readonly ScriptInput[];
  /**
   * The whole reports list after the re-check's intake of the morning (SPEC §8.9), or null when the intake did not run or changed
   * nothing. It replaces `world.reports` and is written (`reports` of the result) only when it differs from it.
   */
  readonly intake: readonly Report[] | null;
  /** The Taipei timestamp of the commit. */
  readonly publishedAt: string;
  readonly runId: string;
  readonly codeCommit: string;
  /** The snapshots' hashes, for the archive index entry of a notice first cited today. */
  readonly snapshots?: SnapshotHashes;
}

/** What a data-only edition writes. A file's field is null when the edition leaves it as it was. */
export interface DataOnlyChanges {
  /** briefs/D.json: a weekday brief (the day file is R3's writer, SPEC §12.3). */
  readonly brief: WeekdayBrief;
  /** The findings the script rung changes touched, in id order. */
  readonly findings: readonly Finding[];
  /** reports.json, when the intake changed it. */
  readonly reports: ReportsFile | null;
  readonly archiveIndex: ArchiveIndex;
  /** Every record as stored after the edition. */
  readonly world: StoredWorld;
  /** The stored-record rules over the result: always `ok`; the warnings are the rules' soft findings. */
  readonly validation: ValidationResult;
}

/**
 * The data-only edition of a day (see the header). Throws `ApplyError` for a script change on a finding that is not stored and, last,
 * when the result fails `validatePublished()` ("STORED_INVALID").
 */
export function composeDataOnly(i: DataOnlyInput): DataOnlyChanges {
  const { date, config, world } = i;
  const findings = new Map(world.findings.map((f) => [f.id, structuredClone(f)]));
  const touched = new Set<string>();

  const lines = applyScriptChanges(findings, i.script, date, touched);
  const stored = i.intake === null || isDeepStrictEqual([...i.intake], [...world.reports])
    ? world.reports
    : i.intake.map((r) => {
      const parsedReport = Report.safeParse(r);
      if (!parsedReport.success) throw new ApplyError("SCHEMA", `the report ${r.id} of the intake does not parse`);
      return parsedReport.data;
    });
  const reportsChanged = stored !== world.reports;

  const finalFindings = new Map<string, Finding>();
  for (const f of findings.values()) {
    if (!touched.has(f.id)) {
      finalFindings.set(f.id, f);
      continue;
    }
    f.updated = date;
    f.disclosure = findingDisclosure(f, config);
    const ok = Finding.safeParse(f);
    if (!ok.success) throw new ApplyError("SCHEMA", `the finding ${f.id} does not parse after its rung change`);
    finalFindings.set(f.id, ok.data);
  }

  const decided = stored.filter((r) => r.resolved_on === date && r.status !== "open").sort((a, b) => byCodeUnit(a.id, b.id));
  const named = new Set([...lines.map((l) => l.finding_id), ...decided.map((r) => r.finding_id)]);
  const zhOk = i.pace.sentence.zh !== null && [...named].every((id) => {
    const f = finalFindings.get(id);
    if (f === undefined) throw new ApplyError("NO_FINDING", `${id} is named by the edition but is not stored`);
    return f.title.zh !== null && f.rung_history.every((r) => r.recorded !== date || r.note === null || r.note.zh !== null);
  });

  const made = WeekdayBrief.safeParse({
    schema_version: 1,
    date,
    edition: "data_only",
    format: formatForWeekday(weekday(date)),
    languages: { en: true, zh: zhOk },
    published_at: i.publishedAt,
    late: lateOf(date, i.publishedAt, config),
    pace: { sentence: { ...i.pace.sentence }, status: i.pace.status, metrics_file: `metrics/${date}.json` },
    lead: [],
    story: null,
    items: [],
    rung_changes: [...lines].sort((a, b) => byCodeUnit(b.date, a.date)),
    ideas: [],
    also: [],
    deep_dive: null,
    review: null,
    corrections: [],
    reports: decided.map((r) => ({ id: r.id, finding_id: r.finding_id, status: r.status as "upheld" | "rejected" })),
    sources: [],
    disclosure: [],
    status_note: statusNote({ edition: "data_only", englishOnly: false, feeds: [] }),
    computed: { word_count: 0, zh_chars: zhOk ? 0 : null, finding_count: 0, source_count: 0 },
    provenance: { run_id: i.runId, code_commit: i.codeCommit, data_cutoff: i.pace.data_cutoff },
  });
  if (!made.success) throw new ApplyError("SCHEMA", `the data-only brief does not parse (${made.error.issues[0]?.path.join(".") ?? "(root)"})`);
  const brief = made.data;

  const touchedFindings = [...touched].sort(compareFindingIds).map((id) => finalFindings.get(id)!);
  const archiveIndex = updateArchiveIndex(world.archive, {
    brief, findings: touchedFindings, rewritten: [], snapshots: i.snapshots ?? {}, corrections: world.corrections, briefs: world.briefs,
    ...(world.issues === undefined ? {} : { issues: world.issues }), ...(world.learn === undefined ? {} : { learn: world.learn }),
  });
  const after = sortedWorld({
    findings: finalFindings.values(), glossary: world.glossary, corrections: world.corrections, reports: stored,
    briefs: [...world.briefs.filter((b) => b.date !== date), brief], archive: archiveIndex,
    ...(world.issues === undefined ? {} : { issues: world.issues }), ...(world.learn === undefined ? {} : { learn: world.learn }),
  });
  const validation = validatePublished(brief, {
    findings: after.findings, terms: after.glossary, corrections: after.corrections, reports: after.reports, issues: after.issues ?? [], learn: after.learn ?? [],
    config, publishing: date, fileDate: date,
  });
  if (!validation.ok) {
    const shown = validation.errors.slice(0, 5).map((x) => `${x.code} at ${x.path}`.slice(0, 140)).join("; ");
    throw new ApplyError("STORED_INVALID", `the ${date} data-only brief and its records fail the stored-record rules (${validation.errors.length} errors: ${shown})`, validation.errors);
  }

  return {
    brief,
    findings: touchedFindings,
    reports: reportsChanged ? ReportsFile.parse({ schema_version: 1, reports: after.reports }) : null,
    archiveIndex,
    world: after,
    validation: { ok: validation.ok, errors: validation.errors, warnings: validation.warnings, issues: validation.issues },
  };
}
