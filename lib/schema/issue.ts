// The issue, `content/issues/<id>.json` (SPEC §4.16), written only by publish: the weekly issue that R3's Saturday run writes,
// and the special issue (the 2026 catch-up's `2026-so-far`, SPEC §12.7). R1 builds the schema before any phase writes one, so
// the validator, the loader and the site can be built and tested against sample issues.
//
// Shape and what an issue says about itself, as common.ts explains: the id against the format, the date and the covered days,
// the metrics file against the date, the paths `disclosure` lists, the weekly issue's Saturday and its Learn piece. The rules of
// SPEC §4.12's table (ISSUE_SECTIONS, ISSUE_FIELD_CAP, ISSUE_ORDER, LEARN_BASIS) and XREF (that each finding, Learn piece and
// metrics file exists) are lib/rules', so each rule's fixture fails with exactly its own code. The snapshots a development and
// the ladder hold (`field`, `significance`, `rung`, `route`) are the record of the issue's date: no rule recomputes them on a
// stored issue (SPEC §4.16 "Frozen at publish").
//
// New in R1; Cyber has no issue. The `<Name>Base` of a refined schema is the unrefined object, as in brief.ts.

import { z } from "zod";
import { addDays, dataCutoffFor, lastSunday, weekday } from "../dates";
import { BriefLanguages, BriefProvenance, RungChangeBy } from "./brief";
import {
  Count, FieldId, FindingId, ID_PATTERNS, IsoDate, IsoTimestamp, IssueFormat, IssueId, L10n, LearnId, Rung, RungRoute, Significance,
  TrendChart, realDates, uniqueArray,
} from "./common";

/** A weekly issue lists at most this many developments (SPEC §4.12, ISSUE_SECTIONS reads it; ISSUE_FIELD_CAP and Breaking may keep fewer or more per field). */
export const ISSUE_DEVELOPMENTS_MAX = 12;
/** A special issue lists 1 to this many developments, with no field cap (SPEC §4.16). */
export const SPECIAL_DEVELOPMENTS_MAX = 60;
/** An issue's waiting list holds at most this many big claims (SPEC §4.16, section 4). */
export const ISSUE_WAITING_MAX = 10;
/** The 2026 catch-up's special issue and the span it covers, whatever its date (SPEC §4.16, §12.7). */
export const CATCHUP_ISSUE_ID = "2026-so-far";
export const CATCHUP_COVERS = { from: "2026-01-01", to: "2026-12-07" } as const;

const MetricsFile = z.string().regex(/^metrics\/\d{4}-\d{2}-\d{2}\.json$/, { error: 'Expected "metrics/YYYY-MM-DD.json"' });

// ── The parts of an issue ────────────────────────────────────────────────────────────────────────

/**
 * One finding the week moved, with new prose and the snapshot of how it stood on the issue's date (SPEC §4.16): `field` and
 * `significance` as `filedAs()` files it, and its `rung` with the `route` of the entry that rests on (§4.12), so an archived
 * issue keeps the ladder of its week.
 */
export const Development = z.strictObject({
  finding_id: FindingId,
  text: L10n.describe("2 or 3 sentences, at most 70 words: new words, never the finding's own text"),
  field: FieldId,
  significance: Significance,
  rung: Rung,
  route: RungRoute.nullable(),
});

/** A rung change of the week, as the issue's `ladder` keeps it: `RungChange` plus the entry's `recorded` date and route (SPEC §4.16). */
export const IssueRungMove = z.strictObject({
  finding_id: FindingId,
  from: Rung,
  to: Rung,
  date: IsoDate,
  recorded: IsoDate,
  by: RungChangeBy,
  route: RungRoute.nullable(),
});

/** What fell this week and who says so: one entry for each `ladder` move to `disputed` or `retracted` (ISSUE_SECTIONS). */
export const DidntHold = z.strictObject({
  finding_id: FindingId,
  text: L10n.describe("At most 40 words: what fell and who says so"),
});

/** The week's one figure: the note, the chart the page draws beside it and the metrics file it is held to (NUMBER_SOURCED). */
export const IssueTrend = z.strictObject({
  text: L10n.describe("At most 120 words"),
  chart: TrendChart.nullable().describe("The chart the page draws beside the text, or null"),
  metrics_file: MetricsFile.describe("A weekly issue's is metrics/<its date>.json; a special issue's is the newest metrics file on or before its date"),
});

export const IssueCovers = z.strictObject({ from: IsoDate, to: IsoDate });

export const IssueComputed = z.strictObject({
  word_count: Count,
  zh_chars: Count.nullable().describe("null on an English-only issue"),
  development_count: Count,
});

/**
 * The model-prose paths `mentionsAnthropic()` matched (SPEC §4.16): `week`, `trend`, `developments.<i>` and `didnt_hold.<i>`,
 * each once; a path must name a part this issue has (checked on `Issue`).
 */
const DISCLOSURE_PATH = /^(?:(week)|(trend)|(developments|didnt_hold)\.(0|[1-9][0-9]*))$/;
const DisclosurePath = z.string().regex(DISCLOSURE_PATH, { error: "Expected week, trend, developments.<i> or didnt_hold.<i>" });

// ── The issue ────────────────────────────────────────────────────────────────────────────────────

export const IssueBase = z.strictObject({
  schema_version: z.literal(1),
  id: IssueId.describe("S: a weekly issue's is its date (a Saturday); a special issue's is never date-shaped (2026-so-far)"),
  format: IssueFormat.describe("S"),
  date: IsoDate.describe("S: the Taipei date publish wrote it; equals id when weekly"),
  covers: IssueCovers.describe("S: weekly, date minus 6 to date; special, the catch-up's span as it sets it"),
  languages: BriefLanguages,
  published_at: IsoTimestamp,
  late: z.boolean().describe("As a brief's; a special issue's is false"),
  week: L10n.describe("M: the week in one paragraph, at most 150 words"),
  developments: z.array(Development).describe("Ranked, most important first (ISSUE_ORDER)"),
  ladder: z.array(IssueRungMove).describe("The week's rung changes, newest recorded first; [] in a special issue"),
  waiting: uniqueArray(FindingId, "waiting").max(ISSUE_WAITING_MAX, { error: `At most ${ISSUE_WAITING_MAX} big claims wait` })
    .describe("Big claims waiting, as finding ids, newest first_published first"),
  waiting_total: Count.describe("How many were waiting on the date, so the page can say and N more"),
  trend: IssueTrend,
  learn: LearnId.nullable().describe("The id of one Learn piece; null only in a special issue"),
  didnt_hold: z.array(DidntHold).describe("One for each ladder move to disputed or retracted; may be []"),
  disclosure: uniqueArray(DisclosurePath, "disclosure"),
  status_note: L10n.nullable().describe("The English-only template while languages.zh is false, else null"),
  computed: IssueComputed,
  provenance: BriefProvenance,
});

export const Issue = IssueBase.superRefine((it, ctx) => {
  const issue = (message: string, path: (string | number)[]) => ctx.addIssue({ code: "custom", message, path });
  const weekly = it.format === "weekly";

  if (weekly) {
    if (it.id !== it.date) issue("A weekly issue's id is its date", ["id"]);
    if (!ID_PATTERNS.issue.test(it.id) || ID_PATTERNS.specialIssue.test(it.id)) issue("A weekly issue's id is a date", ["id"]);
    if (realDates(it.date)) {
      if (weekday(it.date) !== 6) issue("A weekly issue is dated on a Saturday", ["date"]);
      if (realDates(it.covers.from, it.covers.to) && (it.covers.from !== addDays(it.date, -6) || it.covers.to !== it.date)) {
        issue(`A weekly issue covers its date minus 6 days to its date (${addDays(it.date, -6)} to ${it.date})`, ["covers"]);
      }
    }
    if (it.trend.metrics_file !== `metrics/${it.date}.json`) {
      issue(`trend.metrics_file is the file of this issue's date: metrics/${it.date}.json`, ["trend", "metrics_file"]);
    }
    if (it.learn === null) issue("A weekly issue names a Learn piece", ["learn"]);
  } else {
    if (!ID_PATTERNS.specialIssue.test(it.id)) issue("A special issue's id is a year, a hyphen and a word, never a date (2026-so-far)", ["id"]);
    if (it.late) issue("A special issue is never late", ["late"]);
    if (it.ladder.length > 0) issue("A special issue has no ladder", ["ladder"]);
    if (realDates(it.covers.from, it.covers.to) && it.covers.from > it.covers.to) issue("covers.from is on or before covers.to", ["covers"]);
    if (it.id === CATCHUP_ISSUE_ID && (it.covers.from !== CATCHUP_COVERS.from || it.covers.to !== CATCHUP_COVERS.to)) {
      issue(`The catch-up issue covers ${CATCHUP_COVERS.from} to ${CATCHUP_COVERS.to}`, ["covers"]);
    }
    const file = /^metrics\/(\d{4}-\d{2}-\d{2})\.json$/.exec(it.trend.metrics_file);
    if (file !== null && realDates(file[1]!, it.date) && file[1]! > it.date) {
      issue("trend.metrics_file is the newest metrics file on or before the issue's date", ["trend", "metrics_file"]);
    }
  }

  if (it.waiting_total < it.waiting.length) issue("waiting_total is at least the number of waiting findings listed", ["waiting_total"]);

  it.ladder.forEach((move, i) => {
    const before = i > 0 ? it.ladder[i - 1]! : null;
    if (before !== null && move.recorded > before.recorded) issue("ladder runs newest recorded first", ["ladder", i, "recorded"]);
  });

  it.disclosure.forEach((path, i) => {
    const m = DISCLOSURE_PATH.exec(path);
    if (m === null) return; // its format has its own issue
    const list = m[3] as "developments" | "didnt_hold" | undefined;
    if (list !== undefined && Number(m[4]) >= it[list].length) issue(`disclosure names ${path}, which this issue does not have`, ["disclosure", i]);
  });

  const cutoff = it.provenance.data_cutoff;
  if (realDates(it.date, cutoff)) {
    if (weekday(cutoff) !== 0) issue("data_cutoff is a Sunday", ["provenance", "data_cutoff"]);
    else if (cutoff > lastSunday(dataCutoffFor(it.date))) {
      issue(`data_cutoff is no later than the newest Sunday on or before the date minus 2 days (${lastSunday(dataCutoffFor(it.date))})`, ["provenance", "data_cutoff"]);
    }
  }
});

export type Development = z.infer<typeof Development>;
export type IssueRungMove = z.infer<typeof IssueRungMove>;
export type DidntHold = z.infer<typeof DidntHold>;
export type IssueTrend = z.infer<typeof IssueTrend>;
export type IssueCovers = z.infer<typeof IssueCovers>;
export type IssueComputed = z.infer<typeof IssueComputed>;
export type Issue = z.infer<typeof Issue>;
