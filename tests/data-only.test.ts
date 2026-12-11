// composeDataOnly() (lib/data-only.ts; SPEC §4.5 "data-only", §8.2 stage 5, §8.7): the data-only day file the script writes when the drafting
// agent's run cannot go on, tested against the sample builder's own version of the same function (`publishDataOnly()` in
// fixtures/src/site.ts, which still writes the weekday brief: the two are compared on the fields a day file and a weekday brief share),
// against the stored-record rules (`validatePublished()`) and against the full edition that may follow it. Each sentence of the spec's
// description of a data-only day file has a test whose name quotes it; the readings the spec leaves open (when a data-only day file is
// `languages.zh`, what the reports intake writes, a rerun) are named in the tests of them and listed in the report of the build.
// Everything is offline and pure: no file is read except the fixtures, no clock and no network.
// Cyber's tests/data-only.test.ts at the fork commit 3ced1fb, adapted: its habit of holding the composer to the sample's own data-only
// editions and of reading the result back through the validator is kept; its domain-specific rows, headline templates and blocks
// are Cyber's domain parts and are not here.

import type { DayFile, WeekdayBrief } from "@/lib/schema/brief";
import { DayFile as DayFileSchema } from "@/lib/schema/brief";
import { describe, expect, it, vi } from "vitest";
import { ApplyError, applyDraft, correctionId, missingPaceInput, nextCorrectionNumber, paceInputOf, type ScriptInput, type StoredWorld } from "@/lib/apply";
import { composeDataOnly, type DataOnlyInput } from "@/lib/data-only";
import { byCodeUnit } from "@/lib/ids";
import { CHANGE_ROUTE, climbNote } from "@/lib/rungs";
import { Correction, Report, ReportsFile } from "@/lib/schema/misc";
import type { SeenAs } from "@/lib/schema/common";
import { normalizeUrl } from "@/lib/urls";
import { validatePublished } from "@/lib/validate-stored";
import { DAY_DATA_ONLY_NOTICE, RUN_FORMAT } from "@/lib/vocab";
import { editionDraft } from "@/fixtures/src/drafts";
import { editionMetrics, fixtureConfig, metricsFor } from "@/fixtures/src/inputs";
import { SAMPLE_COMMIT, buildSample, publishDataOnly, worldPublished, worldState } from "@/fixtures/src/site";
import { EDITION_NAMES } from "@/fixtures/src/world";
import { dayDraftOf, dayView, weekdayView } from "./helpers/day-world";
import { deepFreeze } from "./helpers/stored-world";

// `rollbackIssue()` of lib/apply-issue.ts is not under test here (applyDraft calls it first, SPEC §8.7): it changes nothing when no issue D is stored.
vi.mock("@/lib/apply-issue", () => ({
  applyIssue: vi.fn(() => { throw new Error("applyIssue is not under test here"); }),
  rollbackIssue: vi.fn((world: StoredWorld) => ({ world, issuesDropped: [], learnDropped: [], learnRewritten: [], termsDropped: [] })),
}));

const config = fixtureConfig();
const clone = <T>(v: T): T => structuredClone(v);
const THURSDAY = "2026-10-15";

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────────

interface Case {
  readonly date: string;
  readonly input: DataOnlyInput;
  /** The sample builder's own data-only edition over the same records and script. */
  readonly oracle: ReturnType<typeof publishDataOnly>;
  /** What the oracle was given, so a test can change a record, the Pace or the script and ask both builders again. */
  readonly oracleInput: Parameters<typeof publishDataOnly>[0];
}

/** How the oracle saw each address its edition cited that day: what the run's evidence would say. */
const seenOf = (o: ReturnType<typeof publishDataOnly>, date: string): Record<string, SeenAs> => {
  const seen: Record<string, SeenAs> = {};
  for (const s of o.state.findings.flatMap((f) => f.sources)) if (s.added === date) seen[normalizeUrl(s.url)] = s.seen_as;
  return seen;
};

/** The sample's Thursday: a data-only edition with one script rung change (a retraction notice for a Ledger seed). */
function thursday(): Case {
  const sample = buildSample();
  const day = sample.days.find((d) => d.date === THURSDAY)!;
  const state = clone(day.before);
  const metrics = metricsFor(THURSDAY, { findings: state.findings, corrections: state.corrections });
  const common = { publishedAt: day.brief.published_at, runId: day.brief.provenance.run_id };
  const oracleInput = { date: THURSDAY, state: clone(state), pace: { sentence: metrics.pace.sentence, status: metrics.status }, script: day.script, ...common };
  const oracle = publishDataOnly(clone(oracleInput));
  const seen = seenOf(oracle, THURSDAY);
  const script: ScriptInput[] = day.script.map((x) => ({ ...x, source: { ...x.source, seen_as: seen[normalizeUrl(x.source.url)]! } }));
  return {
    date: THURSDAY,
    oracle,
    oracleInput,
    input: { date: THURSDAY, config, world: { ...state, archive: null }, pace: paceInputOf(metrics), script, intake: null, codeCommit: SAMPLE_COMMIT, ...common },
  };
}

/** A copy of a case's input with changes. */
const withInput = (c: Case, over: Partial<DataOnlyInput>): DataOnlyInput => ({ ...clone(c.input), ...over });

const fail = (fn: () => unknown): ApplyError => {
  try {
    fn();
  } catch (err) {
    if (err instanceof ApplyError) return err;
    throw err;
  }
  throw new Error("expected an ApplyError");
};

const stored = (w: StoredWorld, id: string) => w.findings.find((f) => f.id === id)!;

/** What a data-only day file and the oracle's weekday brief share, for `toEqual`: the day file's side first. */
const shared = (m: { brief: DayFile }, o: { brief: WeekdayBrief }) => [dayView(m.brief), weekdayView(o.brief)] as const;
const sameBrief = (m: { brief: DayFile }, o: { brief: WeekdayBrief }, what?: string): void => {
  const [a, b] = shared(m, o);
  expect(a, what).toEqual(b);
};

// ── Agreement with the sample builder ────────────────────────────────────────────────────────────

describe("agreement with the sample builder (fixtures/src/site.ts publishDataOnly)", () => {
  it("composes the sample's Thursday as publishDataOnly() does: the day file on the fields it shares with the brief, the finding the retraction notice touched, every stored finding, 0 stored-record errors", () => {
    const c = thursday();
    const m = composeDataOnly(c.input);
    sameBrief(m, c.oracle);
    expect(m.findings).toEqual(c.oracle.written);
    expect(m.world.findings).toEqual(c.oracle.state.findings);
    expect(m.world.briefs.at(-1)).toEqual(m.brief);
    expect(m.validation.ok).toBe(true);
    expect(m.validation.errors).toEqual([]);
    expect(m.reports).toBeNull();
  });

  it("composes a data-only edition of each of the four world editions' dates with no script as publishDataOnly() does", () => {
    for (const name of EDITION_NAMES) {
      const published = worldPublished(name);
      const date = published.brief.date;
      const state = worldState(name);
      const metrics = editionMetrics(name);
      const common = { publishedAt: published.brief.published_at, runId: published.brief.provenance.run_id };
      const oracle = publishDataOnly({ date, state: clone(state), pace: { sentence: metrics.pace.sentence, status: metrics.status }, script: [], ...common });
      const m = composeDataOnly({ date, config, world: { ...clone(state), archive: null }, pace: paceInputOf(metrics), script: [], intake: null, codeCommit: SAMPLE_COMMIT, ...common });
      sameBrief(m, oracle, name);
      expect(m.findings, name).toEqual([]);
      expect(m.world.findings, name).toEqual(state.findings);
      expect(m.validation.ok, name).toBe(true);
    }
  });

  // `languages.zh` (SPEC §4.5, §4.12 LANG_PARITY): the two builders must give the same answer for the same input. Each case below changes
  // one record, the Pace or the script and asks both, so a builder that tests less than the other (the sample builder once tested titles
  // only) shows as a difference here and not only in the composer's own tests of `languages.zh`.
  const bothWith = (c: Case, oracle: Partial<Case["oracleInput"]>, over: Partial<DataOnlyInput>) => ({
    o: publishDataOnly({ ...clone(c.oracleInput), ...oracle }),
    m: composeDataOnly(withInput(c, over)),
  });
  type Titled = { title: { en: string; zh: string | null } };

  it("agrees on the order when two findings change: the findings written in finding id order (the counter before the field, whatever order the script lists them in), the brief's lines newest first", () => {
    const c = thursday();
    const first = c.oracleInput.script![0]!;
    expect(first.change.finding_id).toBe("phys-2026-0134");
    // The same notice, filed against a second finding with a later date: the sample's evidence knows no other address.
    const change = { ...first.change, finding_id: "bio-2026-0143", date: "2026-10-09" };
    const source = { ...first.source };
    const seen = c.input.script[0]!.source.seen_as;
    const o = publishDataOnly({ ...clone(c.oracleInput), script: [{ change, source }, first] });
    const m = composeDataOnly(withInput(c, { script: [{ change, source: { ...source, seen_as: seen } }, c.input.script[0]!] }));
    // The script lists bio-2026-0143 first; finding id order puts phys-2026-0134 (counter 0134) before it (0143), where code unit order would not.
    expect(o.written.map((f) => f.id)).toEqual(["phys-2026-0134", "bio-2026-0143"]);
    expect(o.brief.rung_changes.map((x) => [x.finding_id, x.date])).toEqual([["bio-2026-0143", "2026-10-09"], ["phys-2026-0134", "2026-10-08"]]);
    expect(m.findings).toEqual(o.written);
    sameBrief(m, o);
    // The day file puts the script's lines in the same order, each with its route (a retraction has none).
    expect(m.brief.rung_changes.map((x) => [x.finding_id, x.date, x.route])).toEqual([["bio-2026-0143", "2026-10-09", null], ["phys-2026-0134", "2026-10-08", null]]);
    expect(m.validation.ok).toBe(true);
  });

  it("does not read the Pace for languages.zh, which the weekday builder does: a day file has no Pace sentence, so one without Chinese leaves true, whether or not the edition names a finding", () => {
    const c = thursday();
    const sentence = { en: c.input.pace.sentence.en, zh: null };
    // The oracle's weekday brief reads its Pace sentence's Chinese into languages.zh; the day file's pace is a status and a file, and says nothing in a language.
    const named = bothWith(c, { pace: { sentence, status: c.oracleInput.pace.status } }, { pace: { ...c.input.pace, sentence } });
    expect(named.o.brief.languages).toEqual({ en: true, zh: false });
    expect(named.m.brief.languages).toEqual({ en: true, zh: true });
    expect(Object.keys(named.m.brief.pace)).toEqual(["status", "metrics_file"]);
    const none = bothWith(c, { pace: { sentence, status: c.oracleInput.pace.status }, script: [] }, { pace: { ...c.input.pace, sentence }, script: [] });
    expect(none.o.brief.rung_changes).toEqual([]);
    expect(none.m.brief.languages).toEqual({ en: true, zh: true });
    // With the sample's own sentence, which has Chinese, the two agree on the whole of what they share.
    expect(c.oracle.brief.languages).toEqual({ en: true, zh: true });
    sameBrief(composeDataOnly(c.input), c.oracle);
    const noneWithZh = bothWith(c, { script: [] }, { script: [] });
    expect(noneWithZh.o.brief.languages.zh).toBe(true);
    sameBrief(noneWithZh.m, noneWithZh.o);
  });

  it("agrees on languages.zh false when a rung note recorded on D has no Chinese, and the note is the one the finding holds", () => {
    const c = thursday();
    const s = c.input.script[0]!;
    const note = { en: s.change.note.en, zh: null };
    const { o, m } = bothWith(
      c,
      { script: c.oracleInput.script!.map((x) => ({ ...x, change: { ...x.change, note } })) },
      { script: [{ ...s, change: { ...s.change, note } }] },
    );
    expect(o.written[0]!.rung_history.at(-1)!.recorded).toBe(THURSDAY);
    expect(o.written[0]!.rung_history.at(-1)!.note).toEqual(note);
    expect(o.brief.languages).toEqual({ en: true, zh: false });
    expect(o.brief.computed.zh_chars).toBeNull();
    sameBrief(m, o);
    expect(m.findings).toEqual(o.written);
  });

  it("agrees that only the notes recorded on D count: an earlier note without Chinese on the named finding leaves languages.zh true in both", () => {
    const c = thursday();
    const state = clone(c.oracleInput.state);
    const f = state.findings.find((x) => x.id === "phys-2026-0134")!;
    const earlier = f.rung_history.find((r) => r.recorded !== THURSDAY)!;
    (earlier as { note: { en: string; zh: string | null } | null }).note = { en: "An earlier note, recorded on another day.", zh: null };
    const world = clone(c.input.world);
    const g = world.findings.find((x) => x.id === "phys-2026-0134")!;
    (g.rung_history.find((r) => r.recorded !== THURSDAY) as { note: { en: string; zh: string | null } | null }).note = { en: "An earlier note, recorded on another day.", zh: null };
    const { o, m } = bothWith(c, { state }, { world });
    expect(o.brief.languages.zh).toBe(true);
    sameBrief(m, o);
  });

  it("agrees on languages.zh for the title of the named finding: false when it has no Chinese, true when only another finding lacks it", () => {
    const c = thursday();
    const titled = (id: string) => {
      const state = clone(c.oracleInput.state);
      const world = clone(c.input.world);
      for (const x of [state.findings.find((f) => f.id === id)!, world.findings.find((f) => f.id === id)!]) (x as Titled).title = { en: x.title.en, zh: null };
      return { state, world };
    };
    const named = titled("phys-2026-0134");
    const a = bothWith(c, { state: named.state }, { world: named.world });
    expect(a.o.brief.languages.zh).toBe(false);
    sameBrief(a.m, a.o);
    const other = titled("math-2026-0151");
    const b = bothWith(c, { state: other.state }, { world: other.world });
    expect(b.o.brief.languages.zh).toBe(true);
    sameBrief(b.m, b.o);
  });

  it("agrees that a finding named only through a report decided on D counts for languages.zh: false when its title has no Chinese, true when it has or when the report was decided on another day", () => {
    const c = thursday();
    // R-0001 is about earth-2026-0141, which no rung change of Thursday names; it was decided on Tuesday, so Thursday's edition does not list it.
    const REPORT = "R-0001";
    const FINDING = "earth-2026-0141";
    expect(c.input.script.map((x) => x.change.finding_id)).not.toContain(FINDING);
    const decidedOnD = (noChinese: boolean, resolvedOn: string) => {
      const state = clone(c.oracleInput.state);
      const world = clone(c.input.world);
      for (const x of [state, world]) {
        (x.reports.find((r) => r.id === REPORT)! as { resolved_on: string }).resolved_on = resolvedOn;
        const f = x.findings.find((y) => y.id === FINDING)! as Titled;
        if (noChinese) f.title = { en: f.title.en, zh: null };
      }
      return bothWith(c, { state }, { world });
    };
    const missing = decidedOnD(true, THURSDAY);
    expect(missing.o.brief.reports.map((r) => r.id)).toEqual([REPORT]);
    expect(missing.o.brief.languages).toEqual({ en: true, zh: false });
    expect(missing.o.brief.computed.zh_chars).toBeNull();
    sameBrief(missing.m, missing.o);
    const present = decidedOnD(false, THURSDAY);
    expect(present.o.brief.reports.map((r) => r.id)).toEqual([REPORT]);
    expect(present.o.brief.languages.zh).toBe(true);
    sameBrief(present.m, present.o);
    // The same title without Chinese, but the report decided on Tuesday: Thursday names no such finding, and both say true.
    const other = decidedOnD(true, "2026-10-13");
    expect(other.o.brief.reports).toEqual([]);
    expect(other.o.brief.languages.zh).toBe(true);
    sameBrief(other.m, other.o);
  });
});

// ── What a data-only brief is (SPEC §4.5) ────────────────────────────────────────────────────────

describe("the day file", () => {
  it("is edition data_only, a version 2 day file with no items, note, correction or source, no Pace sentence, and the data-only notice", () => {
    const b = composeDataOnly(thursday().input).brief;
    expect(DayFileSchema.safeParse(b).success).toBe(true);
    expect(b.edition).toBe("data_only");
    expect([b.schema_version, b.format]).toEqual([2, "day"]);
    expect(b.items).toEqual([]);
    expect(b.note).toBeNull();
    expect(b.corrections).toEqual([]);
    expect(b.sources).toEqual([]);
    expect(b.status_note).toEqual(DAY_DATA_ONLY_NOTICE);
    expect(b.date).toBe(THURSDAY);
    // None of the weekday brief's prose is a key of a day file.
    for (const key of ["lead", "story", "ideas", "also", "deep_dive", "review", "disclosure"]) expect(key in b, key).toBe(false);
    expect(Object.keys(b)).toEqual([
      "schema_version", "date", "edition", "format", "languages", "published_at", "late", "pace", "items", "rung_changes", "breaking", "note",
      "corrections", "reports", "sources", "status_note", "computed", "provenance",
    ]);
  });

  it("counts nothing: every computed number is 0, and the Chinese characters 0 when the day file has Chinese and null when it has none", () => {
    const zh = composeDataOnly(thursday().input).brief;
    expect(zh.languages).toEqual({ en: true, zh: true });
    expect(zh.computed).toEqual({ word_count: 0, zh_chars: 0, finding_count: 0, source_count: 0 });
    const c = thursday();
    const world = clone(c.input.world);
    const f = world.findings.find((x) => x.id === "phys-2026-0134")!;
    (f as { title: { en: string; zh: string | null } }).title = { en: f.title.en, zh: null };
    const en = composeDataOnly(withInput(c, { world })).brief;
    expect(en.languages).toEqual({ en: true, zh: false });
    expect(en.computed).toEqual({ word_count: 0, zh_chars: null, finding_count: 0, source_count: 0 });
  });

  it("has the run's format on every day of a week, whatever the weekday: a data-only Monday has no review and a data-only Sunday no deep dive, since no day file has either", () => {
    const c = thursday();
    const days = ["2026-10-15", "2026-10-16", "2026-10-17", "2026-10-18", "2026-10-19", "2026-10-20", "2026-10-21"];
    for (const date of days) {
      const world = { ...clone(c.input.world), briefs: [] };
      const m = composeDataOnly(withInput(c, { date, world, script: [], intake: null, pace: missingPaceInput(date) }));
      expect(m.brief.format, date).toBe(RUN_FORMAT);
      expect(m.brief.format, date).toBe("day");
      expect("review" in m.brief || "deep_dive" in m.brief, date).toBe(false);
      expect(m.brief.pace.metrics_file, date).toBe(`metrics/${date}.json`);
    }
  });

  it("carries the Pace's status and the metrics file it came from and no sentence, and the run's id, the code commit and the Sunday the data runs to as provenance", () => {
    const c = thursday();
    const m = composeDataOnly(c.input).brief;
    expect(m.pace).toEqual({ status: c.input.pace.status, metrics_file: `metrics/${THURSDAY}.json` });
    expect(m.provenance).toEqual({ run_id: c.input.runId, code_commit: SAMPLE_COMMIT, data_cutoff: c.input.pace.data_cutoff });
    const missing = missingPaceInput(THURSDAY);
    const out = composeDataOnly(withInput(c, { pace: missing })).brief;
    expect(out.pace).toEqual({ status: "missing", metrics_file: `metrics/${THURSDAY}.json` });
    expect(out.provenance.data_cutoff).toBe(missing.data_cutoff);
  });

  it("is late when it is published after 08:00 Taipei on its own date, at the second", () => {
    const c = thursday();
    expect(composeDataOnly(withInput(c, { publishedAt: "2026-10-15T07:59:59+08:00" })).brief.late).toBe(false);
    expect(composeDataOnly(withInput(c, { publishedAt: "2026-10-15T08:00:00+08:00" })).brief.late).toBe(false);
    expect(composeDataOnly(withInput(c, { publishedAt: "2026-10-15T08:00:01+08:00" })).brief.late).toBe(true);
    expect(composeDataOnly(withInput(c, { publishedAt: "2026-10-15T00:00:01Z" })).brief.late).toBe(true);
    expect(composeDataOnly(withInput(c, { publishedAt: "2026-10-14T23:59:59Z" })).brief.late).toBe(false);
    expect(composeDataOnly(c.input).brief.published_at).toBe(c.input.publishedAt);
  });

  it("lists the script's rung changes newest first (by the notice's date), each with by script and the route of its change", () => {
    const c = thursday();
    const base = c.input.script[0]!;
    const second: ScriptInput = {
      change: { ...base.change, finding_id: "soc-2026-0144", date: "2026-10-13" },
      source: { ...base.source, url: "https://doi.org/10.1007/ut-sample-0099", doi: "10.1007/ut-sample-0099", seen_as: "fetched" },
    };
    const third: ScriptInput = {
      change: { ...base.change, finding_id: "chem-2026-0142", from: "confirmed", date: "2026-10-14" },
      source: { ...base.source, url: "https://doi.org/10.1007/ut-sample-0098", doi: "10.1007/ut-sample-0098", seen_as: "fetched" },
    };
    const m = composeDataOnly(withInput(c, { script: [base, second, third] }));
    expect(m.brief.rung_changes.map((r) => [r.finding_id, r.date, r.by, r.route])).toEqual([
      ["chem-2026-0142", "2026-10-14", "script", null], ["soc-2026-0144", "2026-10-13", "script", null], ["phys-2026-0134", "2026-10-08", "script", null],
    ]);
    expect(m.findings.map((f) => f.id)).toEqual(["phys-2026-0134", "chem-2026-0142", "soc-2026-0144"]);
  });

  it("gives a journal version's line the route peer_review, a retraction's and an expression of concern's none (CHANGE_ROUTE), and the finding's entry the same route", () => {
    const world = { ...clone(worldState("weekday")), archive: null };
    const date = worldPublished("weekday").brief.date;
    const doi = "10.1234/ut-sample-climb";
    const climb: ScriptInput = {
      change: { finding_id: "soc-2026-0146", kind: "journal_version", from: "preprint", to: "checked", date: "2026-10-13", doi, title: "A published paper", publisher: "Sample Journal", note: climbNote("Sample Journal") },
      source: { kind: "paper", title: "A published paper", publisher: "Sample Journal", url: `https://doi.org/${doi}`, doi, published_at: "2026-10-13", seen_as: "fetched" },
    };
    const input: DataOnlyInput = {
      date, config, world, pace: paceInputOf(editionMetrics("weekday")), script: [climb], intake: null,
      publishedAt: "2026-10-14T03:20:00+08:00", runId: worldPublished("weekday").brief.provenance.run_id, codeCommit: SAMPLE_COMMIT,
    };
    const m = composeDataOnly(input);
    expect(m.brief.rung_changes.map((r) => [r.finding_id, r.route])).toEqual([["soc-2026-0146", "peer_review"]]);
    expect(CHANGE_ROUTE.journal_version).toBe("peer_review");
    expect(stored(m.world, "soc-2026-0146").rung_history.at(-1)!.route).toBe("peer_review");
    const t = thursday();
    for (const kind of ["retraction", "expression_of_concern"] as const) {
      const s = t.input.script[0]!;
      const out = composeDataOnly(withInput(t, { script: [{ ...s, change: { ...s.change, kind } }] }));
      expect(out.brief.rung_changes[0]!.route, kind).toBe(CHANGE_ROUTE[kind]);
    }
  });
});

describe("breaking", () => {
  // SPEC §4.5: a data-only day file holds no filing, so its `breaking` is a fall among the script's lines: a Major or Landmark finding with an
  // AI role that fell. The front page can lead with it even when the filing fails; the full commit recomputes it over the day's whole file.
  it("names the finding of a fall the script lists when it is a Major or Landmark with an AI role", () => {
    const c = thursday();
    const m = composeDataOnly(c.input);
    expect(m.brief.rung_changes.map((r) => r.to)).toEqual(["retracted"]);
    expect(m.brief.breaking).toBe("phys-2026-0134");
  });

  it("is null for a climb, which a data-only day file never leads with, and for a fall of a finding that is not Major or Landmark", () => {
    const world = { ...clone(worldState("weekday")), archive: null };
    const date = worldPublished("weekday").brief.date;
    const doi = "10.1234/ut-sample-climb";
    const climb: ScriptInput = {
      change: { finding_id: "soc-2026-0146", kind: "journal_version", from: "preprint", to: "checked", date: "2026-10-13", doi, title: "A published paper", publisher: "Sample Journal", note: climbNote("Sample Journal") },
      source: { kind: "paper", title: "A published paper", publisher: "Sample Journal", url: `https://doi.org/${doi}`, doi, published_at: "2026-10-13", seen_as: "fetched" },
    };
    const common = { publishedAt: "2026-10-14T03:20:00+08:00", runId: worldPublished("weekday").brief.provenance.run_id, codeCommit: SAMPLE_COMMIT };
    const up = composeDataOnly({ date, config, world, pace: paceInputOf(editionMetrics("weekday")), script: [climb], intake: null, ...common });
    expect(up.brief.rung_changes).toHaveLength(1);
    expect(up.brief.breaking).toBeNull();
    // chem-2026-0142 is Notable: its fall is a line of the file and not a Breaking item.
    const base = thursday().input.script[0]!;
    const notable: ScriptInput = { change: { ...base.change, finding_id: "chem-2026-0142", date: "2026-10-13", note: { en: "Retracted by Sample Physics Letters on 13 Oct 2026.", zh: null } }, source: { ...base.source, seen_as: "fetched" } };
    const down = composeDataOnly({ date, config, world, pace: paceInputOf(editionMetrics("weekday")), script: [notable], intake: null, ...common });
    expect(down.brief.rung_changes.map((r) => r.finding_id)).toEqual(["chem-2026-0142"]);
    expect(down.brief.breaking).toBeNull();
  });

  it("is null when no finding is named, and is read from the findings as this commit stores them", () => {
    const c = thursday();
    expect(composeDataOnly(withInput(c, { script: [], pace: missingPaceInput(THURSDAY) })).brief.breaking).toBeNull();
    // The same fall of a finding stored as Notable is no Breaking item.
    const world = clone(c.input.world);
    (world.findings.find((x) => x.id === "phys-2026-0134")! as { significance: string }).significance = "notable";
    expect(composeDataOnly(withInput(c, { world })).brief.breaking).toBeNull();
  });

  it("is a finding the day's stored corrections have not refiled: a significance correction of the finding that is in force takes it out", () => {
    const c = thursday();
    const world = clone(c.input.world);
    const fix = Correction.parse({
      id: correctionId(nextCorrectionNumber(world.corrections)), date: "2026-10-14", finding_id: "phys-2026-0134", edition_date: null, term_id: null, type: "update",
      path: "significance", before: { en: "major", zh: null }, after: { en: "notable", zh: null }, reason: { en: "A plainer weight.", zh: null }, source_url: null, trigger: "editor", report_id: null,
    });
    const f = world.findings.find((x) => x.id === "phys-2026-0134")! as { significance: string };
    f.significance = "notable";
    expect(composeDataOnly(withInput(c, { world: { ...world, corrections: [...world.corrections, fix] } })).brief.breaking).toBeNull();
  });
});

// ── The script's rung changes (SPEC §5.8) ────────────────────────────────────────────────────────

describe("the script's rung changes", () => {
  it("adds the notice to its finding as the next source (seen_as and added D) and the script's entry, sets the rung and updated D, and leaves the other findings as stored", () => {
    const c = thursday();
    const before = stored(c.input.world, "phys-2026-0134");
    const m = composeDataOnly(c.input);
    const f = stored(m.world, "phys-2026-0134");
    const s = c.input.script[0]!;
    expect(f.sources).toHaveLength(before.sources.length + 1);
    expect(f.sources.at(-1)).toEqual({
      id: `s${before.sources.length + 1}`, kind: s.source.kind, title: s.source.title, publisher: s.source.publisher, url: s.source.url, doi: s.source.doi,
      published_at: s.source.published_at, seen_as: s.source.seen_as, added: THURSDAY, affiliation: null,
    });
    expect(f.rung_history).toHaveLength(before.rung_history.length + 1);
    expect(f.rung_history.at(-1)).toEqual({
      rung: "retracted", date: "2026-10-08", recorded: THURSDAY, source_id: `s${before.sources.length + 1}`, route: null, checks: [], by: "script", note: s.change.note,
    });
    expect([f.rung, f.updated]).toEqual(["retracted", THURSDAY]);
    expect(f.title).toEqual(before.title);
    for (const other of m.world.findings.filter((x) => x.id !== f.id)) expect(other, other.id).toEqual(stored(c.input.world, other.id));
    expect(m.findings).toEqual([f]);
  });

  it("adds the DOI of a journal version to the finding's own DOIs, once, so the notice checks follow the paper; a retraction adds none", () => {
    const world = { ...clone(worldState("weekday")), archive: null };
    const pace = paceInputOf(editionMetrics("weekday"));
    const date = worldPublished("weekday").brief.date;
    const doi = "10.1234/ut-sample-climb";
    const climb: ScriptInput = {
      change: { finding_id: "soc-2026-0146", kind: "journal_version", from: "preprint", to: "checked", date: "2026-10-13", doi, title: "A published paper", publisher: "Sample Journal", note: climbNote("Sample Journal") },
      source: { kind: "paper", title: "A published paper", publisher: "Sample Journal", url: `https://doi.org/${doi}`, doi, published_at: "2026-10-13", seen_as: "fetched" },
    };
    const input: DataOnlyInput = { date, config, world, pace, script: [climb], intake: null, publishedAt: "2026-10-14T03:20:00+08:00", runId: worldPublished("weekday").brief.provenance.run_id, codeCommit: SAMPLE_COMMIT };
    const before = stored(world, "soc-2026-0146").artefacts.doi;
    const m = composeDataOnly(input);
    expect(stored(m.world, "soc-2026-0146").artefacts.doi).toEqual([...before, doi]);
    expect(m.validation.ok).toBe(true);
    // The edition run again over its own world: the entry is held, the DOI is not listed twice.
    const again = composeDataOnly({ ...input, world: clone(m.world) });
    expect(stored(again.world, "soc-2026-0146").artefacts.doi).toEqual([...before, doi]);
    // A retraction notice is a record about the paper, not one of the finding's own.
    const c = thursday();
    const f = composeDataOnly(c.input).findings[0]!;
    expect(f.artefacts).toEqual(stored(c.input.world, f.id).artefacts);
  });

  it("takes the notice's seen_as from the run and reads an unstated one as fetched, the re-check having read the record itself", () => {
    const c = thursday();
    const search = composeDataOnly(withInput(c, { script: [{ ...c.input.script[0]!, source: { ...c.input.script[0]!.source, seen_as: "search" } }] }));
    expect(search.findings[0]!.sources.at(-1)!.seen_as).toBe("search");
    const dflt = composeDataOnly(withInput(c, { script: [{ ...c.input.script[0]!, source: { ...c.input.script[0]!.source, seen_as: undefined } }] }));
    expect(dflt.findings[0]!.sources.at(-1)!.seen_as).toBe("fetched");
  });

  it("recomputes the finding's disclosure from its sources: a notice that names Claude makes it true", () => {
    const c = thursday();
    expect(composeDataOnly(c.input).findings[0]!.disclosure).toBe(false);
    const s = c.input.script[0]!;
    const lab: ScriptInput = { ...s, source: { ...s.source, title: "SAMPLE: Retraction: A paper drafted with Claude" } };
    const m = composeDataOnly(withInput(c, { script: [lab] }));
    expect(m.findings[0]!.disclosure).toBe(true);
    expect(stored(m.world, "phys-2026-0134").disclosure).toBe(true);
    // A day file has no disclosure list of its own: each written finding carries its flag, and the day file names none.
    expect("disclosure" in m.brief).toBe(false);
  });

  it("does not write a change its finding already holds, and lists it again: a rerun over the edition's own world changes nothing", () => {
    const c = thursday();
    const first = composeDataOnly(c.input);
    const again = composeDataOnly({ ...c.input, world: first.world });
    expect(again.findings).toEqual([]);
    expect(again.brief).toEqual(first.brief);
    expect(again.world.findings).toEqual(first.world.findings);
    expect(again.world.briefs.filter((b) => b.date === THURSDAY)).toHaveLength(1);
    expect(stored(again.world, "phys-2026-0134").rung_history).toEqual(stored(first.world, "phys-2026-0134").rung_history);
    expect(stored(again.world, "phys-2026-0134").updated).toBe(THURSDAY);
  });

  it("refuses a change on a finding that is not stored (NO_FINDING), naming the id and none of the notice's text", () => {
    const c = thursday();
    const s = c.input.script[0]!;
    const err = fail(() => composeDataOnly(withInput(c, { script: [{ ...s, change: { ...s.change, finding_id: "phys-2026-0999" } }] })));
    expect(err.code).toBe("NO_FINDING");
    expect(err.message).toContain("phys-2026-0999");
    expect(err.message).not.toContain(s.change.title);
  });
});

// ── The reports intake (SPEC §8.9) ───────────────────────────────────────────────────────────────

describe("the reports intake", () => {
  const rep = (id: string, over: Partial<Report>): Report => Report.parse({ ...clone(thursday().input.world.reports[0]!), id, ...over });

  it("writes reports.json only when the intake differs from the stored list, null when it is null or equal", () => {
    const c = thursday();
    expect(composeDataOnly(c.input).reports).toBeNull();
    expect(composeDataOnly(withInput(c, { intake: clone(c.input.world.reports) })).reports).toBeNull();
    const m = composeDataOnly(withInput(c, { intake: [...clone(c.input.world.reports)].reverse() }));
    expect(m.reports).not.toBeNull();
    expect(m.reports!.reports.map((r) => r.id)).toEqual(["R-0001", "R-0002"]);
    const closed: Report[] = [...clone(c.input.world.reports)];
    closed[1] = { ...closed[1]!, status: "rejected", decided_by: "claude", resolved_on: THURSDAY, reason: { en: "The report does not name a record.", zh: null }, correction_id: null };
    const out = composeDataOnly(withInput(c, { intake: closed }));
    expect(out.reports).toEqual(ReportsFile.parse({ schema_version: 1, reports: out.world.reports }));
  });

  it("replaces the stored reports with the intake's list, sorted by id, in the world and in the file", () => {
    const c = thursday();
    const added = [...clone(c.input.world.reports), rep("R-0003", { finding_id: "math-2026-0140", status: "open", decided_by: null, resolved_on: null, reason: null, correction_id: null })];
    const m = composeDataOnly(withInput(c, { intake: [added[2]!, added[0]!, added[1]!] }));
    expect(m.world.reports.map((r) => r.id)).toEqual(["R-0001", "R-0002", "R-0003"]);
    expect(m.reports!.reports).toEqual(m.world.reports);
    expect(m.reports!.schema_version).toBe(1);
    expect(m.brief.reports).toEqual([]);
  });

  it("lists on the brief each report decided on D, upheld or rejected, by id, and none that is open or was decided another day", () => {
    const c = thursday();
    const reports = [
      ...clone(c.input.world.reports),
      rep("R-0004", { finding_id: "math-2026-0140", status: "rejected", decided_by: "claude", resolved_on: THURSDAY, reason: { en: "No change is needed.", zh: "不需變更。" }, correction_id: null }),
      rep("R-0003", { finding_id: "earth-2026-0141", status: "upheld", decided_by: "jl", resolved_on: THURSDAY, correction_id: null }),
      rep("R-0005", { finding_id: "math-2026-0140", status: "open", decided_by: null, resolved_on: null, reason: null, correction_id: null }),
    ];
    const m = composeDataOnly(withInput(c, { intake: reports }));
    expect(m.brief.reports).toEqual([
      { id: "R-0003", finding_id: "earth-2026-0141", status: "upheld" },
      { id: "R-0004", finding_id: "math-2026-0140", status: "rejected" },
    ]);
    expect(m.validation.ok).toBe(true);
  });

  it("refuses an intake report that does not parse (SCHEMA), naming its id and not its text", () => {
    const c = thursday();
    const bad = { ...clone(c.input.world.reports[1]!), status: "maybe-later" } as unknown as Report;
    const err = fail(() => composeDataOnly(withInput(c, { intake: [c.input.world.reports[0]!, bad] })));
    expect(err.code).toBe("SCHEMA");
    expect(err.message).toContain(bad.id);
    expect(err.message).not.toContain("maybe-later");
  });

  it("refuses a decided report that names a finding that is not stored (NO_FINDING)", () => {
    const c = thursday();
    const orphan = rep("R-0003", { finding_id: "math-2026-0999", status: "upheld", decided_by: "jl", resolved_on: THURSDAY, correction_id: null });
    const err = fail(() => composeDataOnly(withInput(c, { intake: [...clone(c.input.world.reports), orphan] })));
    expect(err.code).toBe("NO_FINDING");
    expect(err.message).toContain("math-2026-0999");
  });
});

// ── Chinese or not (SPEC §4.5, §4.12 LANG_PARITY) ────────────────────────────────────────────────

describe("languages.zh", () => {
  it("is true when every finding the day file names has a Chinese title and a Chinese note for each entry recorded on D", () => {
    const m = composeDataOnly(thursday().input);
    expect(m.brief.languages).toEqual({ en: true, zh: true });
    expect(m.brief.status_note).toEqual(DAY_DATA_ONLY_NOTICE);
    expect(m.validation.ok).toBe(true);
  });

  it("is true for a data-only day file that names no finding at all", () => {
    const c = thursday();
    const m = composeDataOnly(withInput(c, { script: [], pace: missingPaceInput(THURSDAY) }));
    expect(m.brief.languages.zh).toBe(true);
    expect(m.brief.rung_changes).toEqual([]);
    expect(m.brief.reports).toEqual([]);
    expect(m.findings).toEqual([]);
  });

  it("is not changed by the Pace sentence: a day file has none, so the Pace has no say in a language (SPEC §4.5)", () => {
    const c = thursday();
    const m = composeDataOnly(withInput(c, { pace: { ...c.input.pace, sentence: { en: c.input.pace.sentence.en, zh: null } } }));
    expect(m.brief.languages).toEqual({ en: true, zh: true });
    expect(m.brief.status_note).toEqual(DAY_DATA_ONLY_NOTICE);
    // ... but a finding it names with no Chinese title still makes the day file English-only.
    const world = clone(c.input.world);
    const f = world.findings.find((x) => x.id === "phys-2026-0134")!;
    (f as { title: { en: string; zh: string | null } }).title = { en: f.title.en, zh: null };
    expect(composeDataOnly(withInput(c, { world, pace: { ...c.input.pace, sentence: { en: c.input.pace.sentence.en, zh: null } } })).brief.languages.zh).toBe(false);
  });

  it("is false when a finding the script names has no Chinese title", () => {
    const c = thursday();
    const world = clone(c.input.world);
    const f = world.findings.find((x) => x.id === "phys-2026-0134")!;
    (f as { title: { en: string; zh: string | null } }).title = { en: f.title.en, zh: null };
    const m = composeDataOnly(withInput(c, { world }));
    expect(m.brief.languages).toEqual({ en: true, zh: false });
    expect(m.brief.computed.zh_chars).toBeNull();
    // A finding the edition does not name may lack Chinese without touching the brief.
    const other = clone(c.input.world);
    const g = other.findings.find((x) => x.id === "math-2026-0151")!;
    (g as { title: { en: string; zh: string | null } }).title = { en: g.title.en, zh: null };
    expect(composeDataOnly(withInput(c, { world: other })).brief.languages.zh).toBe(true);
  });

  it("is false when the script's note for the entry has no Chinese", () => {
    const c = thursday();
    const s = c.input.script[0]!;
    const m = composeDataOnly(withInput(c, { script: [{ ...s, change: { ...s.change, note: { en: s.change.note.en, zh: null } } }] }));
    expect(m.brief.languages).toEqual({ en: true, zh: false });
  });

  it("reads a finding a report decided on D as named: its title must have Chinese too", () => {
    const c = thursday();
    const decided = Report.parse({
      ...clone(c.input.world.reports[0]!), id: "R-0003", finding_id: "math-2026-0140", status: "upheld", decided_by: "jl", resolved_on: THURSDAY, correction_id: null,
    });
    const intake = [...clone(c.input.world.reports), decided];
    expect(composeDataOnly(withInput(c, { intake })).brief.languages.zh).toBe(true);
    const world = clone(c.input.world);
    const f = world.findings.find((x) => x.id === "math-2026-0140")!;
    (f as { title: { en: string; zh: string | null } }).title = { en: f.title.en, zh: null };
    const m = composeDataOnly(withInput(c, { world, intake }));
    expect(m.brief.languages.zh).toBe(false);
    // The same report decided on another day names nothing today.
    const old = Report.parse({ ...decided, resolved_on: "2026-10-14" });
    expect(composeDataOnly(withInput(c, { world, intake: [...clone(c.input.world.reports), old] })).brief.languages.zh).toBe(true);
  });

  it("reads only the notes recorded on D: an earlier entry of a named finding that has no Chinese note does not make the edition English-only", () => {
    const c = thursday();
    const world = clone(c.input.world);
    const f = world.findings.find((x) => x.id === "phys-2026-0134")!;
    const earlier = f.rung_history.find((r) => r.recorded !== THURSDAY)!;
    (earlier as { note: { en: string; zh: string | null } | null }).note = { en: "An earlier note, recorded on another day.", zh: null };
    expect(composeDataOnly(withInput(c, { world })).brief.languages.zh).toBe(true);
  });

  it("is false in an English-only world: the findings P3 publishes have no Chinese title, so a data-only edition that names one is English-only", () => {
    const state = worldState("weekday");
    const published = worldPublished("weekday");
    const note = { en: "Retracted by Sample Physics Letters on 13 Oct 2026.", zh: null };
    const base = thursday().input.script[0]!;
    const script: ScriptInput = {
      change: { ...base.change, finding_id: "soc-2026-0144", date: "2026-10-13", note }, source: { ...base.source, seen_as: "fetched" },
    };
    const m = composeDataOnly({
      date: "2026-10-14", config, world: { ...clone(state), archive: null }, pace: paceInputOf(editionMetrics("weekday")), script: [script], intake: null,
      publishedAt: published.brief.published_at, runId: published.brief.provenance.run_id, codeCommit: SAMPLE_COMMIT,
    });
    expect(stored(m.world, "soc-2026-0144").title.zh).toBeNull();
    expect(m.brief.languages).toEqual({ en: true, zh: false });
    expect(m.validation.ok).toBe(true);
  });
});

// ── The archive index (SPEC §4.10) ───────────────────────────────────────────────────────────────

describe("the archive index", () => {
  it("gets a row for the edition (data_only, no findings shown) and the notice's address with the finding as its reference and first_cited D", () => {
    const c = thursday();
    const m = composeDataOnly(c.input);
    const key = normalizeUrl(c.input.script[0]!.source.url);
    expect(m.archiveIndex.editions[0]).toEqual({ date: THURSDAY, edition: "data_only", published_at: c.input.publishedAt, finding_count: 0, corrected: false });
    expect(m.archiveIndex.urls[key]).toEqual({ first_cited: THURSDAY, refs: ["phys-2026-0134"], sha256: null, hashed_at: null, last_check: null });
    expect(m.world.archive).toEqual(m.archiveIndex);
  });

  it("keeps the snapshot's hash and read time for the notice when the run has one, and takes none from an address cited earlier", () => {
    const c = thursday();
    const key = normalizeUrl(c.input.script[0]!.source.url);
    const at = "2026-10-15T03:19:10+08:00";
    const sha = "c".repeat(64);
    const m = composeDataOnly(withInput(c, { snapshots: { [key]: { sha256: sha, fetched_at: at }, "https://example.org/other": { sha256: "d".repeat(64), fetched_at: at } } }));
    expect(m.archiveIndex.urls[key]).toMatchObject({ sha256: sha, hashed_at: at });
    expect(Object.keys(m.archiveIndex.urls)).not.toContain("https://example.org/other");
  });

  it("replaces an earlier row of the same date, marks a corrected edition, and rebuilds the other rows from the stored briefs when no index exists", () => {
    const c = thursday();
    const first = composeDataOnly(c.input);
    const again = composeDataOnly({ ...c.input, world: first.world });
    expect(again.archiveIndex.editions.filter((e) => e.date === THURSDAY)).toHaveLength(1);
    expect(again.archiveIndex.editions.map((e) => e.date)).toEqual([...again.archiveIndex.editions.map((e) => e.date)].sort(byCodeUnit).reverse());
    const sample = buildSample();
    const prior = sample.days.filter((d) => d.date < THURSDAY).map((d) => clone(d.brief));
    const m = composeDataOnly(withInput(c, { world: { ...clone(c.input.world), briefs: prior } }));
    expect(m.archiveIndex.editions.map((e) => e.date)).toEqual([THURSDAY, ...prior.map((b) => b.date).sort(byCodeUnit).reverse()]);
    const weekdayBrief = prior.find((b) => b.date === "2026-10-14")! as WeekdayBrief; // a stored weekday brief stays readable, and a correction may name it
    const edition = Correction.parse({
      id: correctionId(nextCorrectionNumber(c.input.world.corrections)), date: "2026-10-14", finding_id: null, edition_date: "2026-10-14", term_id: null, type: "clarification",
      path: "lead.0.text", before: weekdayBrief.lead[0]!.text, after: { en: "The lead, worded more plainly.", zh: null }, reason: { en: "A plainer wording.", zh: null },
      source_url: null, trigger: "editor", report_id: null,
    });
    const named = composeDataOnly(withInput(c, { world: { ...clone(c.input.world), briefs: prior, corrections: [...clone(c.input.world.corrections), edition] } }));
    expect(named.archiveIndex.editions.map((e) => [e.date, e.corrected])).toEqual([[THURSDAY, false], ["2026-10-14", true], ["2026-10-13", false], ["2026-10-12", false]]);
    expect(m.archiveIndex.editions.every((e) => !e.corrected)).toBe(true);
  });
});

// ── The stored-record rules (SPEC §4.12) ─────────────────────────────────────────────────────────

describe("validation", () => {
  it("validates what it composed as the stored-record rules do, and its result is the same records read back", () => {
    const c = thursday();
    const m = composeDataOnly(c.input);
    const again = validatePublished(m.brief, {
      findings: m.world.findings, terms: m.world.glossary, corrections: m.world.corrections, reports: m.world.reports, config, publishing: THURSDAY, fileDate: THURSDAY,
    });
    expect(again.ok).toBe(true);
    expect(m.validation.errors).toEqual(again.errors);
    expect(m.validation.warnings).toEqual(again.warnings);
  });

  it("refuses a result that fails the stored-record rules (STORED_INVALID) with the rule codes and paths and never a record's text", () => {
    const c = thursday();
    const world = clone(c.input.world);
    const f = world.findings.find((x) => x.id === "phys-2026-0134")!;
    (f as { explainer: { matters: { en: string; zh: string | null } } }).explainer.matters = { en: "Zebra.", zh: null };
    const err = fail(() => composeDataOnly(withInput(c, { world })));
    expect(err.code).toBe("STORED_INVALID");
    expect(err.issues.length).toBeGreaterThan(0);
    expect(err.message).toMatch(/^apply: STORED_INVALID: /);
    expect(err.message).not.toContain("Zebra");
    expect(err.name).toBe("ApplyError");
    // The message gives the count and up to five of the rules' codes and places, each as `CODE at path`.
    expect(err.message).toContain(`(${err.issues.length} errors: `);
    for (const x of err.issues.slice(0, 5)) expect(err.message).toContain(`${x.code} at ${x.path}`);
  });

  it("refuses a Pace status that does not make a day file (SCHEMA)", () => {
    const c = thursday();
    const err = fail(() => composeDataOnly(withInput(c, { pace: { ...c.input.pace, status: "nonsense" as never } })));
    expect(err.code).toBe("SCHEMA");
    expect(err.message).toMatch(/pace\.status/);
  });
});

// ── The world it returns, and the full edition that may follow ──────────────────────────────────

describe("the world", () => {
  it("replaces a stored brief of the same date and keeps the others, the glossary and the corrections as they were", () => {
    const c = thursday();
    const sample = buildSample();
    const earlier = sample.days.filter((d) => d.date < THURSDAY).map((d) => clone(d.brief));
    const stale = { ...clone(sample.days.find((d) => d.date === THURSDAY)!.brief), status_note: null };
    const world = { ...clone(c.input.world), briefs: [...earlier, stale] };
    const m = composeDataOnly(withInput(c, { world }));
    expect(m.world.briefs.map((b) => b.date)).toEqual([...earlier.map((b) => b.date), THURSDAY]);
    expect(m.world.briefs.at(-1)).toEqual(m.brief);
    expect(m.world.glossary).toEqual(world.glossary);
    expect(m.world.corrections).toEqual(world.corrections);
    expect(m.world.reports).toEqual(world.reports);
  });

  it("changes none of its inputs and gives the same result twice", () => {
    const c = thursday();
    const frozen = deepFreeze(clone(c.input));
    const once = composeDataOnly(frozen);
    const twice = composeDataOnly(frozen);
    expect(twice).toEqual(once);
    expect(frozen).toEqual(c.input);
    once.brief.rung_changes.push({ finding_id: "x" } as never);
    once.brief.status_note!.en = "changed";
    once.world.findings[0]!.title.en = "changed";
    expect(composeDataOnly(c.input).world.findings[0]!.title.en).not.toBe("changed");
  });

  it("is carried by the full edition of the same day: the script's line is listed again, its finding is not written twice, and the brief of the day is the full one", () => {
    const published = worldPublished("weekday");
    const date = published.brief.date;
    const state = worldState("weekday");
    const base = thursday().input.script[0]!;
    const script: ScriptInput = {
      change: { ...base.change, finding_id: "soc-2026-0144", date: "2026-10-13", note: { en: "Retracted by Sample Physics Letters on 13 Oct 2026.", zh: null } },
      source: { ...base.source, seen_as: "fetched" },
    };
    const common = { publishedAt: published.brief.published_at, runId: published.brief.provenance.run_id, codeCommit: SAMPLE_COMMIT };
    const dataOnly = composeDataOnly({ date, config, world: { ...clone(state), archive: null }, pace: paceInputOf(editionMetrics("weekday")), script: [script], intake: null, ...common });
    expect(dataOnly.brief.edition).toBe("data_only");
    const seen: Record<string, SeenAs> = {};
    for (const s of [...published.brief.sources, ...published.state.findings.flatMap((f) => f.sources)]) if (s.added === date) seen[normalizeUrl(s.url)] = s.seen_as;
    const full = applyDraft({
      date, edition: "full", draft: dayDraftOf(editionDraft("weekday")), world: clone(dataOnly.world), config, pace: paceInputOf(editionMetrics("weekday")), script: [script],
      evidence: { seen_as: seen }, ...common,
    });
    const f = stored(full.world, "soc-2026-0144");
    expect(f.rung_history.filter((r) => r.by === "script" && r.recorded === date)).toHaveLength(1);
    expect(f.sources.filter((s) => s.url === script.source.url)).toHaveLength(1);
    expect(full.brief.edition).toBe("full");
    expect(full.brief.rung_changes.filter((r) => r.by === "script").map((r) => r.finding_id)).toEqual(["soc-2026-0144"]);
    expect(full.world.briefs.filter((b) => b.date === date)).toHaveLength(1);
    expect(full.world.briefs.find((b) => b.date === date)!.edition).toBe("full");
    expect(full.validation.ok).toBe(true);
  });
});
