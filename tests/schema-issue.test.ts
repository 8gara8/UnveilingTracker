// lib/schema/issue.ts (SPEC §4.16): the issue, `content/issues/<id>.json`. A weekly issue and the catch-up's special issue,
// built by hand, and a failing value for each constraint the schema itself holds: the id against the format, the covered days,
// the metrics file, the disclosure paths, the Saturday and the data cutoff. The rules of ISSUE_SECTIONS and the like are
// lib/rules', and tested with them; inline data.

import { describe, expect, expectTypeOf, it } from "vitest";
import { jsonText } from "@/lib/json";
import type { L10n } from "@/lib/schema/common";
import {
  CATCHUP_COVERS, CATCHUP_ISSUE_ID, DidntHold, Development, ISSUE_DEVELOPMENTS_MAX, ISSUE_WAITING_MAX, Issue, IssueBase, IssueComputed,
  IssueCovers, IssueRungMove, IssueTrend, SPECIAL_DEVELOPMENTS_MAX, type Issue as IssueType,
} from "@/lib/schema/issue";
import { expectIssue, expectMutationFails, expectOnlyIssue, expectValid } from "./helpers/zod-issues";

const l = (en: string): L10n => ({ en, zh: null });

const KEYS = [
  "schema_version", "id", "format", "date", "covers", "languages", "published_at", "late", "week", "developments", "ladder", "waiting",
  "waiting_total", "trend", "learn", "didnt_hold", "disclosure", "status_note", "computed", "provenance",
];

const development = (n: number) => ({
  finding_id: `bio-2026-000${n}`, text: l("A sample development, in new words."), field: "biology", significance: "major", rung: "checked",
  route: "peer_review",
});

/** A weekly issue: Saturday 2026-12-12, covering 2026-12-06 to 2026-12-12, with two developments, one fall and a Learn piece. */
const weekly = () => ({
  schema_version: 1,
  id: "2026-12-12",
  format: "weekly",
  date: "2026-12-12",
  covers: { from: "2026-12-06", to: "2026-12-12" },
  languages: { en: true, zh: false },
  published_at: "2026-12-12T03:40:00+08:00",
  late: false,
  week: l("A busy week: two findings moved, and one fell."),
  developments: [development(1), { ...development(2), field: "physics", significance: "notable", rung: "disputed", route: null }],
  ladder: [
    { finding_id: "phys-2026-0003", from: "checked", to: "disputed", date: "2026-12-11", recorded: "2026-12-11", by: "script", route: null },
    { finding_id: "bio-2026-0001", from: "preprint", to: "checked", date: "2026-12-08", recorded: "2026-12-09", by: "script", route: "peer_review" },
  ],
  waiting: ["math-2026-0007", "chem-2026-0005"],
  waiting_total: 3,
  trend: { text: l("The share of leading papers that use AI rose."), chart: "pace", metrics_file: "metrics/2026-12-12.json" },
  learn: "what-is-a-preprint",
  didnt_hold: [{ finding_id: "phys-2026-0003", text: l("The lab's own notice withdrew the claim.") }],
  disclosure: ["week", "developments.0", "didnt_hold.0", "trend"],
  status_note: l("English-only edition."),
  computed: { word_count: 520, zh_chars: null, development_count: 2 },
  provenance: { run_id: "20261212-031500", code_commit: "a".repeat(40), data_cutoff: "2026-12-06" },
});

/** The catch-up's special issue, dated the day it is published. */
const special = () => ({
  ...weekly(),
  id: CATCHUP_ISSUE_ID,
  format: "special",
  date: "2026-12-14",
  covers: { ...CATCHUP_COVERS },
  developments: Array.from({ length: 40 }, (_, i) => ({ ...development(1), finding_id: `bio-2026-${String(i + 1).padStart(4, "0")}` })),
  ladder: [],
  waiting: [],
  waiting_total: 0,
  trend: { text: l("The share rose across the year."), chart: "pace", metrics_file: "metrics/2026-12-14.json" },
  learn: null,
  didnt_hold: [],
  disclosure: [],
  computed: { word_count: 5000, zh_chars: null, development_count: 40 },
  provenance: { run_id: "20261214-031500", code_commit: "a".repeat(40), data_cutoff: "2026-12-06" },
});

describe("Issue: the valid issues", () => {
  it("accepts a weekly issue and the special issue, and each through IssueBase", () => {
    for (const i of [weekly(), special()]) {
      expectValid(Issue, i);
      expectValid(IssueBase, i);
    }
    expectValid(Issue, { ...weekly(), late: true, published_at: "2026-12-12T08:20:00+08:00" });
    expectValid(Issue, { ...weekly(), languages: { en: true, zh: true }, status_note: null, computed: { ...weekly().computed, zh_chars: 600 } });
    expectValid(Issue, { ...weekly(), didnt_hold: [], ladder: [], developments: [], disclosure: ["week", "trend"] });
  });

  it("keeps the keys in the spec's order, so a file printed through the schema is stable", () => {
    expect(Object.keys(IssueBase.shape)).toEqual(KEYS);
    const shuffled = Object.fromEntries(Object.entries(weekly()).reverse());
    expect(Object.keys(Issue.parse(shuffled))).toEqual(KEYS);
    expect(JSON.parse(jsonText(shuffled, Issue)).id).toBe("2026-12-12");
    expectTypeOf<IssueType["format"]>().toEqualTypeOf<"weekly" | "special">();
  });

  it("names the catch-up and its span, and the section sizes", () => {
    expect(CATCHUP_ISSUE_ID).toBe("2026-so-far");
    expect(CATCHUP_COVERS).toEqual({ from: "2026-01-01", to: "2026-12-07" });
    expect([ISSUE_DEVELOPMENTS_MAX, SPECIAL_DEVELOPMENTS_MAX, ISSUE_WAITING_MAX]).toEqual([12, 60, 10]);
  });
});

describe("Issue: keys, nulls and unknown keys", () => {
  it("needs every key and refuses an unknown one", () => {
    for (const key of KEYS) expectMutationFails(Issue, weekly(), (i) => delete i[key], key);
    expectMutationFails(Issue, weekly(), (i) => { i.extra = 1; }, "", "Unrecognized key");
    expectMutationFails(Issue, weekly(), (i) => { i.schema_version = 2; }, "schema_version");
  });

  it("allows a null only where the spec does", () => {
    const nullable = new Set(["learn", "status_note"]);
    for (const key of KEYS.filter((k) => !nullable.has(k))) expectMutationFails(Issue, weekly(), (i) => { i[key] = null; }, key);
    expectValid(Issue, { ...weekly(), status_note: null });
    expectMutationFails(Issue, weekly(), (i) => { i.week.en = null; }, "week.en");
    expectMutationFails(Issue, weekly(), (i) => { i.computed.zh_chars = "x"; }, "computed.zh_chars");
  });

  it("holds a development's, a rung move's, a fall's and a trend's keys exactly", () => {
    expect(Object.keys(Development.shape)).toEqual(["finding_id", "text", "field", "significance", "rung", "route"]);
    expect(Object.keys(IssueRungMove.shape)).toEqual(["finding_id", "from", "to", "date", "recorded", "by", "route"]);
    expect(Object.keys(DidntHold.shape)).toEqual(["finding_id", "text"]);
    expect(Object.keys(IssueTrend.shape)).toEqual(["text", "chart", "metrics_file"]);
    expect(Object.keys(IssueCovers.shape)).toEqual(["from", "to"]);
    expect(Object.keys(IssueComputed.shape)).toEqual(["word_count", "zh_chars", "development_count"]);
    for (const key of Object.keys(development(1))) expectMutationFails(Development, development(1), (d) => delete d[key], key);
    for (const key of Object.keys(weekly().ladder[0]!)) expectMutationFails(IssueRungMove, weekly().ladder[0], (m) => delete m[key], key);
    expectOnlyIssue(Development, { ...development(1), route: "luck" }, "route");
    expectOnlyIssue(Development, { ...development(1), field: "astronomy" }, "field");
    expectOnlyIssue(Development, { ...development(1), rung: "verified" }, "rung");
    expectOnlyIssue(Development, { ...development(1), finding_id: "bio-26-1" }, "finding_id");
    expectOnlyIssue(IssueRungMove, { ...weekly().ladder[0], by: "bot" }, "by");
    expectOnlyIssue(IssueTrend, { ...weekly().trend, chart: "pie" }, "chart");
    expectOnlyIssue(IssueTrend, { ...weekly().trend, metrics_file: "metrics/latest.json" }, "metrics_file");
    expectValid(IssueTrend, { ...weekly().trend, chart: null });
  });
});

describe("Issue: the id, the date and the days it covers", () => {
  it("is dated on a Saturday, and a weekly issue's id is its date", () => {
    expectMutationFails(Issue, weekly(), (i) => { i.id = "2026-12-05"; }, "id", "its date");
    expectMutationFails(Issue, weekly(), (i) => { i.id = "2026-so-far"; }, "id");
    expectMutationFails(Issue, weekly(), (i) => { i.id = "2026-12-13"; i.date = "2026-12-13"; i.trend.metrics_file = "metrics/2026-12-13.json"; }, "date", "Saturday");
    expectMutationFails(Issue, weekly(), (i) => { i.date = "2026-12-19"; }, "id", "its date");
  });

  it("covers the date minus 6 days to the date for a weekly issue", () => {
    expectMutationFails(Issue, weekly(), (i) => { i.covers.from = "2026-12-05"; }, "covers", "minus 6");
    expectMutationFails(Issue, weekly(), (i) => { i.covers.to = "2026-12-11"; }, "covers", "minus 6");
    expectMutationFails(Issue, weekly(), (i) => { i.covers = { from: "2026-12-05", to: "2026-12-11" }; }, "covers", "minus 6");
    expectOnlyIssue(IssueCovers, { from: "2026-02-30", to: "2026-03-01" }, "from");
  });

  it("gives a special issue an id that is never a date, and the catch-up its own span", () => {
    expectMutationFails(Issue, special(), (i) => { i.id = "2026-12-14"; }, "id", "never a date");
    expectMutationFails(Issue, special(), (i) => { i.id = "so far"; }, "id");
    expectMutationFails(Issue, special(), (i) => { i.covers.from = "2026-01-02"; }, "covers", "catch-up");
    expectMutationFails(Issue, special(), (i) => { i.covers.to = "2026-12-08"; }, "covers", "catch-up");
    expectValid(Issue, { ...special(), id: "2027-so-far", covers: { from: "2027-01-01", to: "2027-06-30" } });
    expectMutationFails(Issue, { ...special(), id: "2027-so-far", covers: { from: "2027-01-01", to: "2027-06-30" } }, (i) => { i.covers = { from: "2027-07-01", to: "2027-06-30" }; }, "covers", "on or before");
    expectMutationFails(Issue, special(), (i) => { i.late = true; }, "late");
    expectMutationFails(Issue, special(), (i) => { i.ladder = weekly().ladder; }, "ladder", "no ladder");
  });

  it("holds an id of at most 40 characters", () => {
    expectIssue(Issue, { ...special(), id: `2026-${"a".repeat(40)}` }, "id");
  });
});

describe("Issue: the metrics file, the Learn piece and the waiting list", () => {
  it("holds a weekly issue to the metrics file of its date, and a special one to a file on or before it", () => {
    expectMutationFails(Issue, weekly(), (i) => { i.trend.metrics_file = "metrics/2026-12-05.json"; }, "trend.metrics_file", "metrics/2026-12-12.json");
    expectValid(Issue, { ...special(), trend: { ...special().trend, metrics_file: "metrics/2026-12-07.json" } });
    expectMutationFails(Issue, special(), (i) => { i.trend.metrics_file = "metrics/2026-12-15.json"; }, "trend.metrics_file", "on or before");
  });

  it("names a Learn piece in a weekly issue, and may leave it null in a special one", () => {
    expectMutationFails(Issue, weekly(), (i) => { i.learn = null; }, "learn", "names a Learn piece");
    expectValid(Issue, { ...special(), learn: "what-is-a-preprint" });
    expectMutationFails(Issue, weekly(), (i) => { i.learn = "What Is"; }, "learn");
  });

  it("keeps the waiting list to ten finding ids, no id twice, and a total that is at least its length", () => {
    expectMutationFails(Issue, weekly(), (i) => { i.waiting_total = 1; }, "waiting_total", "at least");
    const eleven = Array.from({ length: 11 }, (_, n) => `math-2026-${String(n + 1).padStart(4, "0")}`);
    expectMutationFails(Issue, weekly(), (i) => { i.waiting = eleven; i.waiting_total = 11; }, "waiting", "At most 10");
    expectMutationFails(Issue, weekly(), (i) => { i.waiting = ["math-2026-0007", "math-2026-0007"]; }, "waiting");
    expectMutationFails(Issue, weekly(), (i) => { i.waiting = ["x"]; }, "waiting.0");
  });

  it("runs the ladder newest recorded first", () => {
    expectMutationFails(Issue, weekly(), (i) => { i.ladder.reverse(); }, "ladder.1.recorded", "newest recorded first");
  });
});

describe("Issue: the disclosure paths", () => {
  it("lists week, trend, developments.<i> and didnt_hold.<i>, each once, naming a part the issue has", () => {
    expectValid(Issue, { ...weekly(), disclosure: ["week", "trend", "developments.1", "didnt_hold.0"] });
    for (const bad of ["lead", "learn", "developments", "developments.01", "developments.-1", "didnt_hold.x", "week.0"]) {
      expectMutationFails(Issue, weekly(), (i) => { i.disclosure = [bad]; }, "disclosure.0");
    }
    expectMutationFails(Issue, weekly(), (i) => { i.disclosure = ["developments.2"]; }, "disclosure.0", "does not have");
    expectMutationFails(Issue, weekly(), (i) => { i.disclosure = ["didnt_hold.1"]; }, "disclosure.0", "does not have");
    expectMutationFails(Issue, weekly(), (i) => { i.disclosure = ["week", "week"]; }, "disclosure");
  });
});

describe("Issue: the data cutoff", () => {
  it("is a Sunday no later than the newest Sunday on or before the date minus 2 days", () => {
    expectValid(Issue, { ...weekly(), provenance: { ...weekly().provenance, data_cutoff: "2026-11-29" } });
    expectMutationFails(Issue, weekly(), (i) => { i.provenance.data_cutoff = "2026-12-07"; }, "provenance.data_cutoff", "Sunday");
    expectMutationFails(Issue, weekly(), (i) => { i.provenance.data_cutoff = "2026-12-13"; }, "provenance.data_cutoff", "no later than");
    expectOnlyIssue(IssueComputed, { word_count: -1, zh_chars: null, development_count: 0 }, "word_count");
  });
});
