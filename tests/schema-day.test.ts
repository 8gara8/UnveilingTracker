// The R1 draft forms (SPEC §12.3 "The draft forms"): `DraftDay`, the day file's draft; `DraftIssue` and `DraftLearn`, the
// Saturday file; and the correction paths of an issue and a Learn piece. Built by hand, with a failing value for each
// constraint the schemas hold themselves; the day file and the stored issue have their own test files; inline data.

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { REMOVED_TEXT } from "@/lib/vocab";
import { DraftCorrection, DraftDay, correctionProblems, correctionRecord } from "@/lib/schema/draft";
import { DraftIssue, DraftIssueDevelopment, DraftIssueDidntHold, DraftIssueLearn, DraftIssueTrend, DraftLearn } from "@/lib/schema/draft-issue";
import { expectIssue, expectMutationFails, expectOnlyIssue, expectValid } from "./helpers/zod-issues";

const DAY_KEYS = ["schema_version", "date", "generated_at", "items", "new_findings", "returning", "rung_changes", "corrections", "report_decisions", "sources"];
const ISSUE_KEYS = ["schema_version", "date", "generated_at", "week", "developments", "trend", "learn", "didnt_hold"];

const draftSource = (n: number) => ({
  id: `s${n}`, kind: "paper", title: "A made-up paper", publisher: "Example Journal", affiliation: null, url: `https://example.org/paper/${n}`,
  doi: n === 1 ? "10.1234/example.1" : null, published_at: "2026-11-20",
});
const briefSource = (n: number) => ({
  id: `b${n}`, kind: "statement", title: "A made-up statement", publisher: "Example Institute", affiliation: null, url: `https://example.org/statement/${n}`,
  doi: null, published_at: "2026-11-23",
});
const learnSource = (n: number) => ({ ...draftSource(n), id: `l${n}`, doi: null });

const newFinding = (ref = "new-1") => ({
  ref, field: "biology", subfield: "proteins", kind: "result", title: "A sample protein result",
  explainer: {
    found: "Sample found text.", matters: "Sample matters text.", ai_helped: "Sample System 3, from Example Lab, did the work.",
    how_sure: "Checked by Example Journal.", background: "Sample background text.", could_lead: "It could lead to sample uses.",
  },
  go_deeper: ["s1"],
  ai: {
    role: "ai_solved", confidence: "confirmed", systems: [{ name: "Sample System 3", maker: "Example Lab" }],
    evidence: [{ source_id: "s1", quote: "the system solved it", from_claimant: false }],
  },
  significance: "major",
  big_if_holds: null,
  rung_history: [{ rung: "checked", date: "2026-11-20", source_id: "s1", route: "peer_review", checks: [], note: null }],
  sources: [draftSource(1)],
  reactions: [],
  artefacts: { doi: ["10.1234/example.1"], arxiv: [], lean: [], trial: [], pdb: [], released: [] },
  figure: null,
  who: [{ name: "Example Lab", ror: null }],
  terms: [{ new: true, term: "protein folding", definition: "How a chain of amino acids curls into a shape." }],
  related: [],
  first_published: "2026-11-20",
});

const correction = (over: Record<string, unknown> = {}) => ({
  finding_id: "chem-2026-0004", edition_date: null, term_id: null, issue_id: null, learn_id: null, type: "correction", path: "explainer.how_sure",
  after: "Checked by Example Journal.", reason: "The wording was wrong.", source_url: null, report_id: null, ...over,
});

const day = () => ({
  schema_version: 2,
  date: "2026-12-16",
  generated_at: "2026-12-16T03:20:00+08:00",
  items: ["new-1", "math-2026-0002"],
  new_findings: [newFinding("new-1")],
  returning: [{
    finding_id: "math-2026-0002", update: "A journal published the proof.", source_ids: ["b1"],
    rung: { rung: "checked", date: "2026-12-15", source_id: "b1", route: "peer_review", checks: [], note: null }, released: [],
  }],
  rung_changes: [{ finding_id: "phys-2026-0003", rung: { rung: "disputed", date: "2026-12-15", source_id: "b1", route: null, checks: [], note: "The lab posted a notice." } }],
  corrections: [correction()],
  report_decisions: [{ report_id: "R-0001", outcome: "rejected", reason: "The source says this.", correction: null }],
  sources: [briefSource(1)],
});

const quietDay = () => ({ ...day(), items: [], new_findings: [], returning: [], rung_changes: [], corrections: [], report_decisions: [], sources: [] });

describe("DraftDay: the day file's draft", () => {
  it("accepts a day with findings and a quiet day", () => {
    expectValid(DraftDay, day());
    expectValid(DraftDay, quietDay());
  });

  it("keeps the keys in order, has no reader-facing prose and needs schema_version 2", () => {
    expect(Object.keys(DraftDay.shape)).toEqual(DAY_KEYS);
    for (const key of ["lead", "story", "ideas", "also", "deep_dive", "review"]) {
      expectMutationFails(DraftDay, day(), (d) => { d[key] = null; }, "", "Unrecognized key");
    }
    expectMutationFails(DraftDay, day(), (d) => { d.schema_version = 1; }, "schema_version");
    for (const key of DAY_KEYS) expectMutationFails(DraftDay, day(), (d) => delete d[key], key);
    expectMutationFails(DraftDay, day(), (d) => { d.disclosure = []; }, "", "Unrecognized key");
  });

  it("writes a new finding's route and checks in its rung entries, and the published keys nowhere", () => {
    expectMutationFails(DraftDay, day(), (d) => { delete d.new_findings[0].rung_history[0].route; }, "new_findings.0.rung_history.0.route");
    expectMutationFails(DraftDay, day(), (d) => { delete d.new_findings[0].rung_history[0].checks; }, "new_findings.0.rung_history.0.checks");
    expectMutationFails(DraftDay, day(), (d) => { d.new_findings[0].rung_history[0].route = "luck"; }, "new_findings.0.rung_history.0.route");
    expectMutationFails(DraftDay, day(), (d) => { d.new_findings[0].rung_history[0].recorded = "2026-12-16"; }, "new_findings.0.rung_history.0", "Unrecognized key");
    expectMutationFails(DraftDay, day(), (d) => { delete d.new_findings[0].big_if_holds; }, "new_findings.0.big_if_holds");
    expectMutationFails(DraftDay, day(), (d) => { delete d.new_findings[0].artefacts.released; }, "new_findings.0.artefacts.released");
    expectMutationFails(DraftDay, day(), (d) => { delete d.new_findings[0].sources[0].affiliation; }, "new_findings.0.sources.0.affiliation");
    expectMutationFails(DraftDay, day(), (d) => { delete d.returning[0].released; }, "returning.0.released");
  });

  it("holds a correction to the day's own record, with every target key written", () => {
    expectValid(DraftDay, { ...day(), corrections: [correction({ finding_id: null, issue_id: "2026-12-12", path: "week" })] });
    expectValid(DraftDay, { ...day(), corrections: [correction({ finding_id: null, learn_id: "what-is-a-preprint", path: "text" })] });
    expectMutationFails(DraftDay, day(), (d) => { delete d.corrections[0].issue_id; }, "corrections.0.issue_id");
    expectMutationFails(DraftDay, day(), (d) => { delete d.corrections[0].learn_id; }, "corrections.0.learn_id");
  });
});

describe("DraftCorrection: an issue or a Learn piece as the target (SPEC §4.10 \"A correction never moves a snapshot\")", () => {
  const issue = (over: Record<string, unknown> = {}) => correction({ finding_id: null, issue_id: "2026-12-12", path: "week", after: "A corrected week.", ...over });
  const learn = (over: Record<string, unknown> = {}) => correction({ finding_id: null, learn_id: "what-is-a-preprint", path: "title", after: "What a preprint is", ...over });

  it("names exactly one of five targets, and says which record it is", () => {
    expect(correctionRecord(correction())).toBe("finding");
    expect(correctionRecord(issue())).toBe("issue");
    expect(correctionRecord(learn())).toBe("learn");
    expect(correctionRecord(correction({ finding_id: null, edition_date: "2026-12-12" }))).toBe("edition");
    expect(correctionRecord(correction({ finding_id: null, term_id: "enzyme" }))).toBe("term");
    expect(correctionRecord(correction({ finding_id: null }))).toBeNull();
    expect(correctionRecord(issue({ learn_id: "what-is-a-preprint" }))).toBeNull();
    expectValid(DraftCorrection, issue());
    expectValid(DraftCorrection, learn());
    expectMutationFails(DraftCorrection, issue(), (c) => { c.learn_id = "what-is-a-preprint"; }, "", "Exactly one");
    expectMutationFails(DraftCorrection, issue(), (c) => { c.issue_id = null; }, "", "Exactly one");
    expectMutationFails(DraftCorrection, issue(), (c) => { c.issue_id = "so far"; }, "issue_id");
    expectMutationFails(DraftCorrection, learn(), (c) => { c.learn_id = "What Is"; }, "learn_id");
  });

  it("walks the path against the issue's and the Learn piece's own shape", () => {
    for (const path of ["week", "trend.text", "developments.0.text", "didnt_hold.2.text", "status_note"]) expectValid(DraftCorrection, issue({ path }));
    for (const path of ["title", "text", "sources.0.title", "sources.1.url"]) expectValid(DraftCorrection, learn({ path }));
    expectMutationFails(DraftCorrection, issue(), (c) => { c.path = "lead"; }, "path");
    expectMutationFails(DraftCorrection, issue(), (c) => { c.path = "developments.text"; }, "path");
    expectMutationFails(DraftCorrection, issue(), (c) => { c.path = "developments"; }, "path", "group");
    expectMutationFails(DraftCorrection, learn(), (c) => { c.path = "week"; }, "path");
    expectIssue(DraftCorrection, learn({ type: "removed", path: "kind", after: REMOVED_TEXT.en }), "path", "removed");
  });

  it("never rewrites an issue's snapshots of its date, which a finding's own page refiles", () => {
    for (const path of ["ladder", "ladder.0.to", "waiting", "waiting.0", "developments.0.rung", "developments.0.route", "developments.0.field", "developments.0.significance"]) {
      expect(correctionProblems(issue({ path, type: "update" })).map((p) => p.path), path).toEqual([["path"]]);
    }
    const problems = correctionProblems(issue({ path: "developments.0.route", type: "update" }));
    expect(problems[0]!.message).toContain("record of its date");
    expect(correctionProblems(issue({ path: "developments.0.text", type: "update" }))).toEqual([]);
  });

  it("lets a removed correction rewrite an issue's text with the removed-text string only", () => {
    expectValid(DraftCorrection, issue({ type: "removed", after: REMOVED_TEXT.en, path: "week" }));
    expectValid(DraftCorrection, learn({ type: "removed", after: REMOVED_TEXT.en, path: "text" }));
    expectMutationFails(DraftCorrection, issue({ type: "removed", after: REMOVED_TEXT.en }), (c) => { c.after = "Gone."; }, "after");
    expectMutationFails(DraftCorrection, issue({ type: "removed", after: REMOVED_TEXT.en }), (c) => { c.path = "learn"; }, "path");
  });
});

const learnDraft = () => ({
  kind: "concept",
  title: "What is a preprint",
  text: "A concept card.\n\nA second paragraph.",
  based_on: [],
  sources: [learnSource(1)],
  terms: [{ new: false, id: "enzyme" }],
});

const issueDraft = () => ({
  schema_version: 1,
  date: "2026-12-12",
  generated_at: "2026-12-12T03:50:00+08:00",
  week: "A busy week.",
  developments: [{ finding_id: "bio-2026-0001", text: "A sample development." }],
  trend: { text: "The share rose.", chart: "pace" },
  learn: { id: "what-is-a-preprint", new: null },
  didnt_hold: [{ finding_id: "phys-2026-0003", text: "The lab withdrew the claim." }],
});

describe("DraftIssue: the Saturday file's draft", () => {
  it("accepts a draft that names a stored Learn piece and one that writes a new piece", () => {
    expectValid(DraftIssue, issueDraft());
    expectValid(DraftIssue, { ...issueDraft(), learn: { id: null, new: learnDraft() } });
    expectValid(DraftIssue, { ...issueDraft(), developments: [], didnt_hold: [], trend: { text: "Quiet.", chart: null } });
  });

  it("keeps the keys in order, and has none of the stored issue's published keys", () => {
    expect(Object.keys(DraftIssue.shape)).toEqual(ISSUE_KEYS);
    for (const key of ISSUE_KEYS) expectMutationFails(DraftIssue, issueDraft(), (d) => delete d[key], key);
    for (const key of ["id", "format", "covers", "ladder", "waiting", "waiting_total", "corrections", "disclosure", "computed", "provenance"]) {
      expectMutationFails(DraftIssue, issueDraft(), (d) => { d[key] = []; }, "", "Unrecognized key");
    }
    expectMutationFails(DraftIssue, issueDraft(), (d) => { d.developments[0].field = "biology"; }, "developments.0", "Unrecognized key");
    expectMutationFails(DraftIssue, issueDraft(), (d) => { d.developments[0].rung = "checked"; }, "developments.0", "Unrecognized key");
    expectMutationFails(DraftIssue, issueDraft(), (d) => { d.trend.metrics_file = "metrics/2026-12-12.json"; }, "trend", "Unrecognized key");
  });

  it("holds each part to its shape, English strings only", () => {
    expect(Object.keys(DraftIssueDevelopment.shape)).toEqual(["finding_id", "text"]);
    expect(Object.keys(DraftIssueDidntHold.shape)).toEqual(["finding_id", "text"]);
    expect(Object.keys(DraftIssueTrend.shape)).toEqual(["text", "chart"]);
    expectOnlyIssue(DraftIssueDevelopment, { finding_id: "x", text: "A." }, "finding_id");
    expectOnlyIssue(DraftIssueDevelopment, { finding_id: "bio-2026-0001", text: "" }, "text");
    expectOnlyIssue(DraftIssueDevelopment, { finding_id: "bio-2026-0001", text: { en: "A.", zh: null } }, "text");
    expectOnlyIssue(DraftIssueDidntHold, { finding_id: "bio-2026-0001", text: "" }, "text");
    expectOnlyIssue(DraftIssueTrend, { text: "A.", chart: "pie" }, "chart");
    expectValid(DraftIssueTrend, { text: "A.", chart: null });
    expectMutationFails(DraftIssue, issueDraft(), (d) => { d.week = ""; }, "week");
    expectMutationFails(DraftIssue, issueDraft(), (d) => { d.date = "2026-02-30"; }, "date");
    expectMutationFails(DraftIssue, issueDraft(), (d) => { d.generated_at = "2026-12-12T03:50:00"; }, "generated_at");
  });

  it("names exactly one of a stored piece and a new one", () => {
    expectIssue(DraftIssueLearn, { id: null, new: null }, "", "Exactly one");
    expectIssue(DraftIssueLearn, { id: "what-is-a-preprint", new: learnDraft() }, "", "Exactly one");
    expectOnlyIssue(DraftIssueLearn, { id: "What Is", new: null }, "id");
    expectMutationFails(DraftIssue, issueDraft(), (d) => { d.learn = { id: null, new: null }; }, "learn", "Exactly one");
    expectMutationFails(DraftIssue, issueDraft(), (d) => { d.learn = { id: "what-is-a-preprint" }; }, "learn.new");
  });
});

describe("DraftLearn: a new Learn piece", () => {
  it("has the agent's keys only: no id, no dates, no disclosure flag", () => {
    expectValid(DraftLearn, learnDraft());
    expectValid(DraftLearn, { ...learnDraft(), kind: "discovery", based_on: ["math-2026-0002"], terms: [{ new: true, term: "preprint", definition: "A paper posted before review." }] });
    expect(Object.keys(DraftLearn.shape)).toEqual(["kind", "title", "text", "based_on", "sources", "terms"]);
    for (const key of ["id", "published", "first_used", "updated", "disclosure", "schema_version"]) {
      expectMutationFails(DraftLearn, learnDraft(), (d) => { d[key] = null; }, "", "Unrecognized key");
    }
    for (const key of Object.keys(learnDraft())) expectMutationFails(DraftLearn, learnDraft(), (d) => delete d[key], key);
  });

  it("names its sources l1 to lN, and writes its terms as a draft does", () => {
    expectMutationFails(DraftLearn, learnDraft(), (d) => { d.sources[0].id = "s1"; }, "sources.0.id");
    expectMutationFails(DraftLearn, learnDraft(), (d) => { d.sources[0].id = "b1"; }, "sources.0.id");
    expectMutationFails(DraftLearn, learnDraft(), (d) => { delete d.sources[0].affiliation; }, "sources.0.affiliation");
    expectMutationFails(DraftLearn, learnDraft(), (d) => { d.sources[0].kind = "post"; }, "sources.0.affiliation");
    expectMutationFails(DraftLearn, learnDraft(), (d) => { d.kind = "essay"; }, "kind");
    expectMutationFails(DraftLearn, learnDraft(), (d) => { d.based_on = ["x"]; }, "based_on.0");
    expectMutationFails(DraftLearn, learnDraft(), (d) => { d.terms = [{ new: true, term: "preprint" }]; }, "terms.0.definition");
    expectMutationFails(DraftLearn, learnDraft(), (d) => { d.title = ""; }, "title");
  });

  it("makes a JSON Schema for both drafts", () => {
    for (const schema of [DraftDay, DraftIssue]) {
      const json = z.toJSONSchema(schema, { target: "draft-2020-12", unrepresentable: "throw" }) as any;
      expect(json.type).toBe("object");
      expect(json.additionalProperties).toBe(false);
      expect(json.required).toEqual(expect.arrayContaining(schema === DraftDay ? DAY_KEYS : ISSUE_KEYS));
    }
  });
});
