// The five issue rules of lib/rules/issues.ts (SPEC §4.12: ISSUE_SECTIONS, ISSUE_FIELD_CAP, ISSUE_ORDER, LEARN_BASIS, BREAKING), each as
// (a) a pure exported check over plain arrays, which R3's draft mode and the catch-up call, and (b) the published-mode rule that reads
// the stored issues, Learn pieces and day files of a folder. Every sentence of a rule has a passing and a failing named case.

import { describe, expect, it } from "vitest";
import {
  BreakingDay, CONCEPT_BASIS_MAX, DISCOVERY_BASIS_MAX, ISSUE_FIELD_CAP, LEARN_REPEAT_ISSUES, LEARN_TITLE_ID_MAX, breakingFacts, breakingProblems,
  issueFieldCapProblems, issueLearnChoiceProblems, issueOrderProblems, issueSectionsProblems, issueTrendChartProblems, issuesRules, learnBasisProblems, learnFirstFacts,
  type SectionsContext, type SectionsIssue,
} from "@/lib/rules/issues";
import { codeInfo } from "@/lib/rules";
import { REMOVED_TEXT } from "@/lib/vocab";
import { buildPublishedInput, runRules } from "@/lib/rules/run";
import type { PublishedInput, Rule, StoredFile, ValidationIssue } from "@/lib/rules/types";
import {
  BILINGUAL, LEARN_ID, LIGHT, PROTEIN, SATURDAY, addBrief, addIssue, addLearn, addRemoval, addWeek, clone, config, contentOf, dayFileOf, findingOf, issueOf,
  learnOf, l, storedWorld, worldFiles, type StoredWorld,
} from "./helpers/stored-world";

const ruleOf = (code: string): Rule => {
  const found = issuesRules.find((r) => r.codes[0] === code);
  if (found === undefined) throw new Error(`no rule ${code}`);
  return found;
};

/** The input of `validateAll()`'s whole-folder run over a world. */
function folderInput(world: StoredWorld): PublishedInput {
  const input = buildPublishedInput(null, contentOf(world), { config: config(), date: SATURDAY });
  const files: StoredFile[] = worldFiles(world).map(([path]) => ({
    path, regular: true, parsed: true, id: /^(?:findings|issues|learn)\//.test(path) ? path.slice(path.indexOf("/") + 1, -".json".length) : null,
  }));
  return { ...input, published: { ...input.published, folder: { files, briefs: world.briefs, issues: world.issues, learn: world.learn, archive: world.archive, hiddenTerms: new Set() } } };
}

const run = (code: string, world: StoredWorld): ValidationIssue[] => runRules(folderInput(world), [ruleOf(code)]);
const week = (): StoredWorld => addWeek(storedWorld());

const SECTIONS: SectionsIssue = {
  format: "weekly",
  developments: [{ finding_id: "a", rung: "checked" }, { finding_id: "b", rung: "checked" }],
  ladder: [],
  learn: "what-is-a-preprint",
  didnt_hold: [],
};
const CTX: SectionsContext = { weekFindings: new Set(["a", "b"]), breaking: [], earlierLearn: [] };
const messages = (problems: { message: string }[]): string => problems.map((p) => p.message).join("\n");

describe("the code table", () => {
  it("lists the five issue codes as published-mode, hard rules of the structure group, four of them also in the issue scope of the Saturday draft", () => {
    for (const code of ["ISSUE_SECTIONS", "ISSUE_FIELD_CAP", "ISSUE_ORDER", "LEARN_BASIS", "BREAKING"]) {
      const row = codeInfo(code);
      expect(row, code).toBeDefined();
      expect(row!.group, code).toBe("structure");
      expect(row!.severity, code).toBe("H");
      // BREAKING judges the day file, a stored record in every mode; the other four also judge the Saturday issue's draft (SPEC §4.12 "Modes")
      expect(row!.scopes, code).toEqual(code === "BREAKING" ? ["published"] : ["published", "issue"]);
    }
    expect(issuesRules.map((r) => r.codes[0])).toEqual(["ISSUE_SECTIONS", "ISSUE_FIELD_CAP", "ISSUE_ORDER", "LEARN_BASIS", "BREAKING"]);
  });
});

describe("ISSUE_SECTIONS, the pure check", () => {
  it("passes a weekly issue with two distinct developments of the week and a fresh Learn piece", () => {
    expect(issueSectionsProblems(SECTIONS, CTX)).toEqual([]);
  });
  it("passes a weekly issue with no development (a quiet week)", () => {
    expect(issueSectionsProblems({ ...SECTIONS, developments: [] }, CTX)).toEqual([]);
  });
  it("fails a weekly issue with more than the weekly maximum of developments", () => {
    const many = Array.from({ length: 61 }, (_, i) => ({ finding_id: `f${i}`, rung: "checked" as const }));
    const out = issueSectionsProblems({ ...SECTIONS, developments: many }, { ...CTX, weekFindings: null });
    expect(out.some((p) => p.path === "developments" && /holds 61 developments/.test(p.message))).toBe(true);
  });
  it("fails a finding listed twice, at the second place", () => {
    const out = issueSectionsProblems({ ...SECTIONS, developments: [{ finding_id: "a", rung: "checked" }, { finding_id: "a", rung: "checked" }] }, CTX);
    expect(out.map((p) => p.path)).toEqual(["developments[1].finding_id"]);
  });
  it("fails a development that is not one of the week's findings in a draft, and passes the same on a stored issue (XREF's test)", () => {
    const ctx = { ...CTX, weekFindings: new Set(["a"]) };
    expect(issueSectionsProblems(SECTIONS, ctx).map((p) => p.path)).toEqual(["developments[1].finding_id"]);
    expect(issueSectionsProblems(SECTIONS, { ...ctx, weekFindings: null })).toEqual([]);
  });
  it("fails a weekly issue that leaves out a Breaking finding of its window, and passes one that lists it", () => {
    expect(issueSectionsProblems(SECTIONS, { ...CTX, breaking: ["z"] }).map((p) => p.path)).toEqual(["developments"]);
    expect(issueSectionsProblems(SECTIONS, { ...CTX, breaking: ["b"] })).toEqual([]);
  });
  it("fails a Learn piece one of the earlier weekly issues named, and passes another piece", () => {
    expect(issueSectionsProblems(SECTIONS, { ...CTX, earlierLearn: ["what-is-a-preprint"] }).map((p) => p.path)).toEqual(["learn"]);
    expect(issueSectionsProblems(SECTIONS, { ...CTX, earlierLearn: ["other-piece"] })).toEqual([]);
  });
  it("fails a weekly issue with no Learn piece (a draft can reach it), and passes a special issue with none", () => {
    expect(issueSectionsProblems({ ...SECTIONS, learn: null }, { ...CTX, earlierLearn: ["x"] }).map((p) => p.path)).toEqual(["learn"]);
    expect(issueSectionsProblems({ ...SECTIONS, format: "special", learn: null }, CTX)).toEqual([]);
  });
  it("fails a fall in the ladder that didnt_hold does not repeat, and a didnt_hold entry with no fall; passes the pair in the ladder's order", () => {
    const fall = { ...SECTIONS, ladder: [{ finding_id: "a", to: "retracted" as const }, { finding_id: "b", to: "disputed" as const }] };
    expect(issueSectionsProblems(fall, CTX).map((p) => p.path)).toEqual(["didnt_hold"]);
    const wrong = { ...SECTIONS, didnt_hold: [{ finding_id: "a" }] };
    expect(issueSectionsProblems(wrong, CTX).map((p) => p.path)).toEqual(["didnt_hold"]);
    expect(issueSectionsProblems({ ...fall, didnt_hold: [{ finding_id: "b" }, { finding_id: "a" }] }, CTX).map((p) => p.path)).toEqual(["didnt_hold"]);
    expect(issueSectionsProblems({ ...fall, didnt_hold: [{ finding_id: "a" }, { finding_id: "b" }] }, CTX)).toEqual([]);
  });
  it("fails a special issue with no development, with a ladder, and with a fallen development missing from didnt_hold", () => {
    const special: SectionsIssue = { ...SECTIONS, format: "special", learn: null };
    expect(issueSectionsProblems({ ...special, developments: [] }, { ...CTX, weekFindings: null }).map((p) => p.path)).toEqual(["developments"]);
    expect(issueSectionsProblems({ ...special, ladder: [{ finding_id: "a", to: "checked" }] }, CTX).map((p) => p.path)).toEqual(["ladder"]);
    const fell = { ...special, developments: [{ finding_id: "a", rung: "retracted" as const }] };
    expect(issueSectionsProblems(fell, CTX).map((p) => p.path)).toEqual(["didnt_hold"]);
  });
  it("passes a special issue's didnt_hold entries in any order, and fails one that misses a fallen development", () => {
    const special: SectionsIssue = {
      format: "special", ladder: [], learn: null,
      developments: [{ finding_id: "a", rung: "retracted" }, { finding_id: "b", rung: "checked" }, { finding_id: "c", rung: "disputed" }],
      didnt_hold: [{ finding_id: "c" }, { finding_id: "a" }],
    };
    expect(issueSectionsProblems(special, { ...CTX, weekFindings: null })).toEqual([]);
    expect(issueSectionsProblems({ ...special, didnt_hold: [{ finding_id: "c" }] }, { ...CTX, weekFindings: null }).map((p) => p.path)).toEqual(["didnt_hold"]);
    expect(issueSectionsProblems({ ...special, didnt_hold: [{ finding_id: "c" }, { finding_id: "a" }, { finding_id: "b" }] }, { ...CTX, weekFindings: null }).map((p) => p.path)).toEqual(["didnt_hold"]);
  });
  it("passes a special issue whose fallen development has its didnt_hold entry", () => {
    const special: SectionsIssue = { format: "special", developments: [{ finding_id: "a", rung: "retracted" }], ladder: [], learn: null, didnt_hold: [{ finding_id: "a" }] };
    expect(issueSectionsProblems(special, CTX)).toEqual([]);
  });
});

describe("the draft's trend chart", () => {
  it("passes a chart the context offers, and null whatever is offered", () => {
    expect(issueTrendChartProblems("pace", ["pace", "hold"])).toEqual([]);
    expect(issueTrendChartProblems("hold", ["pace", "hold"])).toEqual([]);
    expect(issueTrendChartProblems(null, ["pace", "hold"])).toEqual([]);
    expect(issueTrendChartProblems(null, [])).toEqual([]);
  });
  it("fails a chart the context does not offer, at trend.chart, naming the offered list", () => {
    const found = issueTrendChartProblems("counters", ["pace", "hold"]);
    expect(found.map((p) => p.path)).toEqual(["trend.chart"]);
    expect(found[0]!.message).toContain("trend.chart is counters");
    expect(found[0]!.message).toContain("offers pace, hold");
    expect(found[0]!.message).toContain("set chart to null");
    expect(issueTrendChartProblems("pace", [])[0]!.message).toContain("offers none");
  });
});

describe("the draft's Learn choice", () => {
  it("passes a stored piece named by id and a new piece written when none is stored", () => {
    expect(issueLearnChoiceProblems({ id: "p", isNew: false }, ["p", "q"], [])).toEqual([]);
    expect(issueLearnChoiceProblems({ id: null, isNew: true }, [], [])).toEqual([]);
  });
  it("fails both set, neither set, a new piece while stored ones are eligible, an unlisted id and a repeated one", () => {
    expect(issueLearnChoiceProblems({ id: "p", isNew: true }, ["p"], []).map((p) => p.path)).toEqual(["learn"]);
    expect(issueLearnChoiceProblems({ id: null, isNew: false }, ["p"], []).map((p) => p.path)).toEqual(["learn"]);
    expect(issueLearnChoiceProblems({ id: null, isNew: true }, ["p"], []).map((p) => p.path)).toEqual(["learn.new"]);
    expect(issueLearnChoiceProblems({ id: "z", isNew: false }, ["p"], []).map((p) => p.path)).toEqual(["learn.id"]);
    expect(issueLearnChoiceProblems({ id: "p", isNew: false }, ["p"], ["p"]).map((p) => p.path)).toEqual(["learn.id"]);
  });
  it("keeps the repeat gap at 25 weekly issues", () => {
    expect(LEARN_REPEAT_ISSUES).toBe(25);
  });
});

describe("ISSUE_FIELD_CAP, the pure check", () => {
  const dev = (id: string, field: "biology" | "physics") => ({ finding_id: id, field });
  const weekly = (...ds: ReturnType<typeof dev>[]) => ({ format: "weekly" as const, developments: ds });
  it("passes three developments of one field and fails a fourth, at the fourth's place", () => {
    expect(issueFieldCapProblems(weekly(dev("a", "biology"), dev("b", "biology"), dev("c", "biology")), [])).toEqual([]);
    const out = issueFieldCapProblems(weekly(dev("a", "biology"), dev("b", "biology"), dev("c", "biology"), dev("d", "biology")), []);
    expect(out.map((p) => p.path)).toEqual(["developments[3].field"]);
    expect(ISSUE_FIELD_CAP).toBe(3);
  });
  it("lets a field hold as many developments as it has Breaking findings when those are more than the cap, and no others", () => {
    const four = ["a", "b", "c", "d"].map((id) => dev(id, "biology"));
    const breaking = four.map((d) => ({ id: d.finding_id, field: "biology" as const }));
    expect(issueFieldCapProblems(weekly(...four), breaking)).toEqual([]);
    const out = issueFieldCapProblems(weekly(...four, dev("e", "biology")), breaking);
    expect(out.map((p) => p.path)).toEqual(["developments[4].field"]);
  });
  it("has no cap on a special issue", () => {
    const many = ["a", "b", "c", "d", "e"].map((id) => dev(id, "physics"));
    expect(issueFieldCapProblems({ format: "special", developments: many }, [])).toEqual([]);
  });
});

describe("ISSUE_ORDER, the pure check", () => {
  const d = (id: string, significance: "landmark" | "major" | "notable" | "watch") => ({ finding_id: id, significance });
  it("passes a falling order and equal levels, and fails a development above the one before it, once for each", () => {
    expect(issueOrderProblems([d("a", "landmark"), d("b", "major"), d("c", "major"), d("d", "notable")])).toEqual([]);
    const out = issueOrderProblems([d("a", "notable"), d("b", "major"), d("c", "landmark")]);
    expect(out.map((p) => p.path)).toEqual(["developments[1].significance", "developments[2].significance"]);
  });
  it("passes an empty list and one development", () => {
    expect(issueOrderProblems([])).toEqual([]);
    expect(issueOrderProblems([d("a", "watch")])).toEqual([]);
  });
});

describe("LEARN_BASIS, the pure check", () => {
  const piece = (over: Partial<Parameters<typeof learnBasisProblems>[0]> = {}) => ({
    id: "what-is-a-preprint", kind: "concept" as const, title: "What is a preprint", based_on: [], published: "2026-11-21", ...over,
  });
  const counted = { rung: "checked" as const, kind: "result" as const };
  it("passes a concept card with up to five examples and fails six", () => {
    expect(learnBasisProblems(piece({ based_on: ["a", "b", "c", "d", "e"] }), null)).toEqual([]);
    expect(learnBasisProblems(piece({ based_on: ["a", "b", "c", "d", "e", "f"] }), null).map((p) => p.path)).toEqual(["based_on"]);
    expect(CONCEPT_BASIS_MAX).toBe(5);
  });
  it("passes a discovery of one to three findings whose first is Checked, and fails none and four", () => {
    expect(learnBasisProblems(piece({ kind: "discovery", based_on: ["a"] }), counted)).toEqual([]);
    expect(learnBasisProblems(piece({ kind: "discovery", based_on: ["a", "b", "c"] }), counted)).toEqual([]);
    expect(learnBasisProblems(piece({ kind: "discovery", based_on: [] }), null).map((p) => p.path)).toEqual(["based_on"]);
    expect(learnBasisProblems(piece({ kind: "discovery", based_on: ["a", "b", "c", "d"] }), counted).map((p) => p.path)).toEqual(["based_on"]);
    expect(DISCOVERY_BASIS_MAX).toBe(3);
  });
  it("fails a discovery whose first finding was only a preprint or had no rung that day, and passes Confirmed and Applied", () => {
    const base = piece({ kind: "discovery", based_on: ["a"] });
    expect(learnBasisProblems(base, { rung: "preprint", kind: "result" }).map((p) => p.path)).toEqual(["based_on[0]"]);
    expect(learnBasisProblems(base, { rung: null, kind: "result" }).map((p) => p.path)).toEqual(["based_on[0]"]);
    expect(learnBasisProblems(base, { rung: "confirmed", kind: "result" })).toEqual([]);
    expect(learnBasisProblems(base, { rung: "applied", kind: "result" })).toEqual([]);
  });
  it("fails a discovery whose first finding is filed as a setback that day", () => {
    const out = learnBasisProblems(piece({ kind: "discovery", based_on: ["a"] }), { rung: "checked", kind: "setback" });
    expect(out.map((p) => p.path)).toEqual(["based_on[0]"]);
    expect(messages(out)).toMatch(/setback/);
  });
  it("fails a title that gives no id or one over 57 characters, and passes the id with a suffix, never another id", () => {
    expect(learnBasisProblems(piece({ title: "!!!" }), null).map((p) => p.path)).toEqual(["title"]);
    expect(learnBasisProblems(piece({ title: "a".repeat(LEARN_TITLE_ID_MAX + 1), id: null }), null).map((p) => p.path)).toEqual(["title"]);
    expect(learnBasisProblems(piece({ id: "what-is-a-preprint-2" }), null)).toEqual([]);
    expect(learnBasisProblems(piece({ id: "what-is-a-preprint-99" }), null)).toEqual([]);
    expect(learnBasisProblems(piece({ id: "what-is-a-preprint-1" }), null).map((p) => p.path)).toEqual(["id"]);
    expect(learnBasisProblems(piece({ id: "something-else" }), null).map((p) => p.path)).toEqual(["id"]);
    expect(learnBasisProblems(piece({ id: null }), null)).toEqual([]);
  });
});

describe("BREAKING, the pure check", () => {
  const day = (over: Partial<BreakingDay> = {}): BreakingDay => ({
    date: "2026-11-19", edition: "full", breaking: "a", items: [{ finding_id: "a", new: true }], rung_changes: [], ...over,
  });
  const facts = (over: Partial<Parameters<typeof breakingProblems>[1] & object> = {}) => ({
    significance: "major" as const, ai: true, rung: "checked" as const, reachedToday: false, ...over,
  });
  it("passes a null breaking and a finding the run does not know (XREF's)", () => {
    expect(breakingProblems(day({ breaking: null }), facts())).toEqual([]);
    expect(breakingProblems(day(), null)).toEqual([]);
  });
  it("passes a Major finding with an AI role that the day's items show as new, and fails a Notable one", () => {
    expect(breakingProblems(day(), facts())).toEqual([]);
    expect(breakingProblems(day(), facts({ significance: "landmark" }))).toEqual([]);
    expect(breakingProblems(day(), facts({ significance: "notable" })).map((p) => p.path)).toEqual(["breaking"]);
  });
  it("fails a finding with no AI role, a Landmark made without AI included", () => {
    expect(breakingProblems(day(), facts({ significance: "landmark", ai: false })).map((p) => p.path)).toEqual(["breaking"]);
  });
  it("passes an item that is not new when it reached its counted rung today, and fails one that did not", () => {
    const old = day({ items: [{ finding_id: "a", new: false }] });
    expect(breakingProblems(old, facts({ reachedToday: true }))).toEqual([]);
    expect(breakingProblems(old, facts({ reachedToday: false })).map((p) => p.path)).toEqual(["breaking"]);
  });
  it("fails a finding the day's items do not show, and one at a rung that does not count", () => {
    expect(breakingProblems(day({ items: [] }), facts()).map((p) => p.path)).toEqual(["breaking"]);
    expect(breakingProblems(day(), facts({ rung: "preprint" })).map((p) => p.path)).toEqual(["breaking"]);
  });
  it("passes a fall the day's rung_changes record, also in a data-only day file, and fails a data-only day file with an item", () => {
    const fell = day({ items: [], rung_changes: [{ finding_id: "a", to: "retracted" }] });
    expect(breakingProblems(fell, facts({ rung: "retracted" }))).toEqual([]);
    expect(breakingProblems({ ...fell, edition: "data_only" }, facts({ rung: "retracted" }))).toEqual([]);
    expect(breakingProblems(day({ edition: "data_only" }), facts()).map((p) => p.path)).toEqual(["breaking"]);
  });
});

describe("the published rules over a folder with a weekly issue", () => {
  it("pass the world's own week", () => {
    const world = week();
    for (const code of ["ISSUE_SECTIONS", "ISSUE_FIELD_CAP", "ISSUE_ORDER", "LEARN_BASIS", "BREAKING"]) expect(run(code, world), code).toEqual([]);
  });

  it("ISSUE_SECTIONS fails a stored issue that lists a finding twice, with the issue's file in the path", () => {
    const world = week();
    const issue = clone(world.issues[0]!);
    issue.developments.push(clone(issue.developments[0]!));
    world.issues = [issue];
    const out = run("ISSUE_SECTIONS", world);
    expect(out.map((i) => i.code)).toEqual(["ISSUE_SECTIONS"]);
    expect(out[0]!.path).toBe(`issues/${SATURDAY}.json: developments[2].finding_id`);
  });

  it("ISSUE_SECTIONS fails a weekly issue that leaves out a day file's Breaking finding of its window", () => {
    const world = week();
    addBrief(world, dayFileOf("2026-11-17", { breaking: PROTEIN, items: [{ finding_id: PROTEIN, new: true, update: null }] }));
    const issue = clone(world.issues[0]!);
    issue.developments = issue.developments.filter((d) => d.finding_id !== PROTEIN);
    issue.computed.development_count = issue.developments.length;
    world.issues = [issue];
    expect(run("ISSUE_SECTIONS", world).some((i) => /was Breaking in the window/.test(i.message))).toBe(true);
  });

  it("ISSUE_SECTIONS fails a Learn piece a weekly issue 7 days earlier already named, and passes a world with no earlier issue", () => {
    const world = week();
    const earlier = issueOf({
      id: "2026-11-14", date: "2026-11-14", published_at: "2026-11-14T04:05:00+08:00", covers: { from: "2026-11-08", to: "2026-11-14" }, developments: [], learn: LEARN_ID,
      trend: { text: l("The share is higher."), chart: "pace", metrics_file: "metrics/2026-11-14.json" },
      computed: { word_count: 50, zh_chars: null, development_count: 0 },
      provenance: { ...issueOf().provenance, run_id: "20261114-031500", data_cutoff: "2026-11-08" },
    });
    addIssue(world, earlier);
    expect(run("ISSUE_SECTIONS", world).some((i) => i.path === `issues/${SATURDAY}.json: learn`)).toBe(true);
    const lone = week();
    expect(run("ISSUE_SECTIONS", lone)).toEqual([]);
  });

  it("ISSUE_FIELD_CAP fails a stored weekly issue with four developments of one field", () => {
    const world = week();
    const issue = clone(world.issues[0]!);
    const more = Array.from({ length: 3 }, (_, i) => ({ ...clone(issue.developments[0]!), finding_id: `bio-2026-010${i}` }));
    issue.developments = [issue.developments[0]!, ...more];
    issue.computed.development_count = 4;
    world.issues = [issue];
    expect(run("ISSUE_FIELD_CAP", folderWorld(world)).map((i) => i.code)).toEqual(["ISSUE_FIELD_CAP"]);
  });

  it("ISSUE_ORDER fails a stored issue that lists a Notable development before a Major one, and passes the right order", () => {
    const world = week();
    const issue = clone(world.issues[0]!);
    issue.developments.reverse();
    world.issues = [issue];
    const out = run("ISSUE_ORDER", world);
    expect(out.map((i) => i.path)).toEqual([`issues/${SATURDAY}.json: developments[1].significance`]);
    expect(run("ISSUE_ORDER", week())).toEqual([]);
  });

  it("LEARN_BASIS fails a discovery whose first finding was not Checked on the piece's date, and passes a concept card", () => {
    const world = week();
    expect(run("LEARN_BASIS", world)).toEqual([]);
    const piece = learnOf({ id: "a-protein-result", kind: "discovery", title: l("A protein result"), based_on: [LIGHT], published: "2026-11-01", first_used: SATURDAY });
    addLearn(world, piece);
    const out = run("LEARN_BASIS", world);
    expect(out.every((i) => i.code === "LEARN_BASIS" && i.path.startsWith("learn/a-protein-result.json: "))).toBe(true);
  });

  it("LEARN_BASIS skips the title-to-id check once a valid removal rewrote the title, and still fails the same title without a correction", () => {
    const world = week();
    const piece = world.learn[0]!;
    piece.title = { ...REMOVED_TEXT };
    expect(run("LEARN_BASIS", world).map((i) => i.path)).toEqual([`learn/${piece.id}.json: id`]);
    addRemoval(world, { learn_id: piece.id }, "title");
    expect(run("LEARN_BASIS", world)).toEqual([]);
  });

  it("LEARN_BASIS still judges the basis of a piece whose title was removed", () => {
    expect(learnBasisProblems({ id: "x-y", kind: "concept", title: "[removed]", based_on: ["a", "b", "c", "d", "e", "f"], published: "2026-11-21", titleRemoved: true }, null).map((p) => p.path)).toEqual(["based_on"]);
  });

  it("BREAKING reads a day file's breaking finding in a one-brief run and fails a Notable finding", () => {
    const world = storedWorld();
    const finding = findingOf(world, LIGHT);
    finding.significance = "notable";
    const day = dayFileOf("2026-11-19", { breaking: LIGHT, items: [{ finding_id: LIGHT, new: false, update: l("Moved.") }] });
    const input = buildPublishedInput(day, contentOf(world), { config: config() });
    const out = runRules(input, [ruleOf("BREAKING")]);
    expect(out.map((i) => i.code)).toEqual(["BREAKING"]);
    expect(out[0]!.path).toBe("briefs/2026-11-19.json: breaking");
    const quiet = buildPublishedInput(dayFileOf("2026-11-19"), contentOf(world), { config: config() });
    expect(runRules(quiet, [ruleOf("BREAKING")])).toEqual([]);
  });

  it("the facts helpers read a finding as it stood on a date", () => {
    const world = storedWorld();
    const finding = findingOf(world, PROTEIN);
    const corrections = world.corrections;
    expect(learnFirstFacts(finding, corrections, BILINGUAL).kind).toBe("result");
    expect(breakingFacts(finding, corrections, BILINGUAL).ai).toBe(true);
  });
});

/** The folder run reads each stored finding the issue names; extra ids a test invents need no record, since the field cap reads Breaking only. */
function folderWorld(world: StoredWorld): StoredWorld {
  return world;
}
