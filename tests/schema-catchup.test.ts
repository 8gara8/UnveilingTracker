// lib/schema/catchup.ts (SPEC §12.7 "Writing each kept item"): the three file forms of the 2026 catch-up, English only, and the helpers that
// name their files and refs. A valid value of each, and a failing value for each constraint the schema owns: the keys in the spec's order,
// the nulls, the id and ref formats, the AI part, a reaction that cites a post, and a frame entry that sits only on a Landmark. The word
// budgets, the counts and the source rules are the rules' (scripts/catchup.ts runs them), so no case here asks for them.

import { describe, expect, expectTypeOf, it } from "vitest";
import {
  CATCHUP_FILE_RE, CATCHUP_REF_PREFIX, CATCHUP_STEM_RE, CatchUpDevelopment, CatchUpFileRef, CatchUpFinding, CatchUpFindingBase, CatchUpIssue,
  CatchUpLearn, CatchUpRef, CatchUpRung, LONGLIST_ID_RE, catchUpFileName, catchUpRef, catchUpStem, parseCatchUpRef,
  type CatchUpFinding as CatchUpFindingType, type CatchUpIssue as CatchUpIssueType, type CatchUpRung as CatchUpRungType,
} from "@/lib/schema/catchup";
import { Finding } from "@/lib/schema/finding";
import { CATCHUP_ISSUE_ID } from "@/lib/schema/issue";
import { expectIssue, expectMutationFails, expectOnlyIssue, expectValid, issuesOf } from "./helpers/zod-issues";

const FINDING_KEYS = [
  "longlist_id", "field", "subfield", "kind", "title", "explainer", "go_deeper", "ai", "significance", "big_if_holds", "ledger_frame",
  "rung_history", "sources", "reactions", "artefacts", "figure", "who", "terms", "related", "first_published",
];

const RUNG_KEYS = ["rung", "date", "source_id", "route", "note", "checks"];

const source = (n: number) => ({
  id: `s${n}`, kind: "paper", title: "A made-up paper", publisher: "Example Journal", affiliation: null, url: `https://example.org/paper/${n}`,
  doi: n === 1 ? "10.1234/example.1" : null, published_at: "2026-03-01",
});

const postSource = (n: number) => ({
  id: `s${n}`, kind: "post", title: "A made-up post", publisher: "A. Scientist", affiliation: "Example University", url: `https://example.org/post/${n}`,
  doi: null, published_at: "2026-03-05",
});

/** A catch-up finding with an AI role, as a writer files it: checked by peer review, a Landmark with no frame entry (the Drop answer). */
const finding = (): any => ({
  longlist_id: "L-017",
  field: "biology",
  subfield: "proteins",
  kind: "result",
  title: "A sample protein result",
  explainer: {
    found: "Sample found text.",
    matters: "Sample matters text.",
    ai_helped: "Sample System 3, from Example Lab, did the work.",
    how_sure: "Checked: a journal published it after peer review.",
    background: "Sample background text.",
    could_lead: "It could lead to sample uses.",
  },
  go_deeper: ["s1"],
  ai: {
    role: "ai_solved",
    confidence: "confirmed",
    systems: [{ name: "Sample System 3", maker: "Example Lab" }],
    evidence: [{ source_id: "s1", quote: "the system solved it", from_claimant: false }],
  },
  significance: "landmark",
  big_if_holds: null,
  ledger_frame: null,
  rung_history: [
    { rung: "preprint", date: "2026-03-01", source_id: "s1", route: null, note: null, checks: [] },
    { rung: "checked", date: "2026-06-12", source_id: "s1", route: "peer_review", note: "Published after peer review.", checks: [] },
  ],
  sources: [source(1)],
  reactions: [],
  artefacts: { doi: ["10.1234/example.1"], arxiv: [], lean: [], trial: [], pdb: [], released: [] },
  figure: null,
  who: [{ name: "Example Lab", ror: null }],
  terms: [{ new: true, term: "protein folding", definition: "How a chain of amino acids curls into a shape." }, { new: false, id: "enzyme" }],
  related: ["bio-2026-0002", "cu:2026-03-01-02"],
  first_published: "2026-03-01",
});

/** A catch-up finding with no AI role: no confidence, no system, no evidence and no How AI helped. */
const noRole = (): any => {
  const f = finding();
  f.ai = { role: "none", confidence: null, systems: [], evidence: [] };
  f.explainer.ai_helped = null;
  return f;
};

const learn = (): any => ({
  kind: "discovery",
  title: "How a sample protein result was checked",
  text: "A made-up retelling of a result.",
  based_on: ["cu:2026-03-01-01", "bio-2026-0002"],
  sources: [{ id: "l1", kind: "paper", title: "A made-up paper", publisher: "Example Journal", affiliation: null, url: "https://example.org/paper/9", doi: null, published_at: "2026-03-01" }],
  terms: [{ new: false, id: "enzyme" }],
});

const issue = (): any => ({
  id: "2026-so-far",
  week: "A made-up paragraph about what 2026 brought.",
  developments: [{ ref: "cu:2026-03-01-01", text: "A made-up development, in new words." }, { ref: "cu:2026-04-02-01", text: "Another made-up development." }],
  trend: { text: "Look at the Pace chart for the share of papers that use AI methods.", chart: "pace" },
  learn: "how-a-sample-protein-result-was-checked",
  didnt_hold: [{ ref: "cu:2026-04-02-01", text: "A made-up result that fell, and who says so." }],
});

describe("CatchUpFinding: the valid file", () => {
  it("accepts a finding with an AI role, one without, and one with a frame entry on a Landmark", () => {
    expectValid(CatchUpFinding, finding());
    expectValid(CatchUpFindingBase, finding());
    expectValid(CatchUpFinding, noRole());
    expectValid(CatchUpFinding, { ...finding(), ledger_frame: "science-boty-2026" });
    expectValid(CatchUpFinding, { ...finding(), ledger_frame: "checker:nobel-prize" });
  });

  it("keeps the keys in the spec's order", () => {
    expect(Object.keys(CatchUpFindingBase.shape)).toEqual(FINDING_KEYS);
    expect(Object.keys(CatchUpRung.shape)).toEqual(RUNG_KEYS);
    expect(Object.keys(finding())).toEqual(FINDING_KEYS);
  });

  it("has the types the spec gives", () => {
    expectTypeOf<CatchUpFindingType["ledger_frame"]>().toEqualTypeOf<string | null>();
    expectTypeOf<CatchUpFindingType["big_if_holds"]>().toEqualTypeOf<string | null>();
    expectTypeOf<CatchUpFindingType["longlist_id"]>().toEqualTypeOf<string>();
    expectTypeOf<CatchUpFindingType["related"]>().toEqualTypeOf<string[]>();
    expectTypeOf<NonNullable<CatchUpFindingType["figure"]>["alt"]>().toEqualTypeOf<string>();
    expectTypeOf<CatchUpFindingType["title"]>().toEqualTypeOf<string>();
    expectTypeOf<CatchUpRungType["note"]>().toEqualTypeOf<string | null>();
    expectTypeOf<CatchUpRungType["checks"][number]>().toEqualTypeOf<{ source_id: string; quote: string }>();
    expectTypeOf<CatchUpIssueType["id"]>().toEqualTypeOf<"2026-so-far">();
  });
});

describe("CatchUpFinding: keys, nulls and unknown keys", () => {
  it("needs every key", () => {
    for (const key of FINDING_KEYS) expectMutationFails(CatchUpFinding, finding(), (f) => delete f[key], key);
    for (const key of RUNG_KEYS) expectMutationFails(CatchUpFinding, finding(), (f) => delete f.rung_history[0][key], `rung_history.0.${key}`);
  });

  it("refuses null where the spec has no null", () => {
    const nullable = new Set(["big_if_holds", "ledger_frame", "figure"]);
    for (const key of FINDING_KEYS.filter((k) => !nullable.has(k))) expectMutationFails(CatchUpFinding, finding(), (f) => { f[key] = null; }, key);
    for (const key of ["rung", "date", "source_id", "checks"]) expectMutationFails(CatchUpFinding, finding(), (f) => { f.rung_history[0][key] = null; }, `rung_history.0.${key}`);
    for (const key of nullable) expectValid(CatchUpFinding, { ...finding(), [key]: null });
    expectValid(CatchUpFinding, { ...finding(), rung_history: [{ ...finding().rung_history[0], route: null, note: null }] });
  });

  it("refuses a key the spec does not list: the stored finding's own keys, a draft's ref, a publisher's by and recorded", () => {
    for (const extra of ["ref", "id", "depth", "catch_up", "history", "first_brief", "briefs", "rung", "seeded", "updated"]) {
      expectMutationFails(CatchUpFinding, finding(), (f) => { f[extra] = extra === "ref" ? "new-1" : null; }, "", "Unrecognized key");
    }
    for (const extra of ["by", "recorded"]) {
      expectMutationFails(CatchUpFinding, finding(), (f) => { f.rung_history[0][extra] = "catch_up"; }, "rung_history.0", "Unrecognized key");
    }
    // the text keys are plain strings: an L10n object is the stored form, not this one
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.title = { en: "A title", zh: null }; }, "title");
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.explainer.found = { en: "Found", zh: null }; }, "explainer.found");
  });

  it("needs at least one rung entry", () => {
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.rung_history = []; }, "rung_history", "at least one rung entry");
  });

  it("takes a rung entry's route from the route vocabulary and its checks from a finding's own sources", () => {
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.rung_history[1].route = "magic"; }, "rung_history.1.route");
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.rung_history[1].source_id = "b1"; }, "rung_history.1.source_id");
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.rung_history[1].date = "2026-02-30"; }, "rung_history.1.date");
    expectValid(CatchUpFinding, {
      ...finding(),
      sources: [source(1), postSource(2), postSource(3)],
      rung_history: [{
        rung: "checked", date: "2026-03-09", source_id: "s2", route: "experts", note: null,
        checks: [{ source_id: "s2", quote: "I reran it and the numbers match" }, { source_id: "s3", quote: "I checked the proof line by line" }],
      }],
    });
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.rung_history[1].checks = [{ source_id: "b1", quote: "q" }]; }, "rung_history.1.checks.0.source_id");
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.rung_history[1].checks = [{ source_id: "s1", quote: "" }]; }, "rung_history.1.checks.0.quote");
  });

  it("takes sources with a finding's own s ids and, on a post, an affiliation", () => {
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.sources[0].id = "l1"; }, "sources.0.id");
    expectMutationFails(CatchUpFinding, finding(), (f) => { delete f.sources[0].affiliation; }, "sources.0.affiliation");
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.sources[0].affiliation = "Example University"; }, "sources.0.affiliation", "Only a post has an affiliation");
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.sources.push({ ...postSource(2), affiliation: null }); }, "sources.1.affiliation", "affiliation");
  });

  it("needs released on the artefacts, as every record a script writes does", () => {
    expectMutationFails(CatchUpFinding, finding(), (f) => { delete f.artefacts.released; }, "artefacts.released");
  });
});

describe("CatchUpFinding: the longlist id", () => {
  it("is L- and three digits", () => {
    for (const ok of ["L-001", "L-017", "L-100", "L-999"]) expect(LONGLIST_ID_RE.test(ok), ok).toBe(true);
    for (const ok of ["L-001", "L-068"]) expectValid(CatchUpFinding, { ...finding(), longlist_id: ok });
    for (const bad of ["L-17", "L-0017", "l-017", "X-017", "L017", "L-01a", " L-017", "L-017 ", ""]) {
      expect(LONGLIST_ID_RE.test(bad), bad).toBe(false);
      expectMutationFails(CatchUpFinding, finding(), (f) => { f.longlist_id = bad; }, "longlist_id");
    }
  });
});

describe("CatchUpFinding: the AI part", () => {
  it("has a null How AI helped exactly when ai.role is none", () => {
    expectOnlyIssue(CatchUpFinding, { ...noRole(), explainer: { ...noRole().explainer, ai_helped: "Sample System 3 did it." } }, "explainer.ai_helped", "ai_helped is null when ai.role is none");
    expectOnlyIssue(CatchUpFinding, { ...finding(), explainer: { ...finding().explainer, ai_helped: null } }, "explainer.ai_helped", "ai_helped is set when ai.role is an AI role");
  });

  it("needs an evidence entry with an AI role", () => {
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.ai.evidence = []; }, "ai.evidence", "needs at least one evidence entry");
  });
});

describe("CatchUpFinding: a reaction that cites a post repeats its person and affiliation (SPEC §4.3)", () => {
  const withPost = (): any => ({
    ...finding(),
    sources: [source(1), postSource(2)],
    reactions: [{ source_id: "s2", who: "A. Scientist", affiliation: "Example University", quote: "I reran it and the numbers match" }],
  });

  it("passes when the reaction names the post's person and institution, and leaves other kinds of source alone", () => {
    expectValid(CatchUpFinding, withPost());
    expectValid(CatchUpFinding, { ...finding(), reactions: [{ source_id: "s1", who: "Someone Else", affiliation: "Other University", quote: "A fine result" }] });
  });

  it("fails a different person or institution, each at its own key", () => {
    expectMutationFails(CatchUpFinding, withPost(), (f) => { f.reactions[0].who = "B. Scientist"; }, "reactions.0.who", "repeats the post's person");
    expectMutationFails(CatchUpFinding, withPost(), (f) => { f.reactions[0].affiliation = "Other University"; }, "reactions.0.affiliation", "repeats the post's affiliation");
  });
});

describe("CatchUpFinding: the Ledger frame entry (SPEC §12.7, §5.5 exclusion (c))", () => {
  it("is null or a non-empty string, on a Landmark", () => {
    expectValid(CatchUpFinding, { ...finding(), ledger_frame: null });
    expectValid(CatchUpFinding, { ...finding(), ledger_frame: "science-boty-2026" });
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.ledger_frame = ""; }, "ledger_frame");
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.ledger_frame = 7; }, "ledger_frame");
  });

  it("fails a frame entry that is not a frame list's name: blank, padded, multi-line, capitalised, spaced or a bare checker prefix", () => {
    // Pace C counts a catch-up Landmark on whether this is non-null (SPEC §5.5 exclusion (c)), so a writer's typo must not count one.
    for (const bad of [" ", "\t", "\n", " science-boty-2026", "science-boty-2026 ", "science-boty-2026\n", "science-boty\n2026", "Science-BOTY-2026", "science boty 2026",
      "science--boty-2026", "-science-boty-2026", "science-boty-2026-", "checker:", "checker:nobel prize", "checker: nobel-prize", "checker:nobel-prize\n", "checker:checker:nobel-prize",
      "Checker:nobel-prize", "science_boty_2026"]) {
      expectMutationFails(CatchUpFinding, finding(), (f) => { f.ledger_frame = bad; }, "ledger_frame");
    }
    for (const good of ["science-boty-2026", "checker:nobel-prize", "physics-world-boty-2026-winner", "checker:erdosproblems-data", "x1"]) {
      expectValid(CatchUpFinding, { ...finding(), ledger_frame: good });
    }
  });

  it("fails a frame entry on a finding filed below Landmark, whatever its other fields", () => {
    for (const significance of ["watch", "notable", "major"]) {
      expectOnlyIssue(CatchUpFinding, { ...finding(), significance, ledger_frame: "science-boty-2026" }, "ledger_frame", "not filed as a Landmark");
      // with no frame entry the same finding is valid: only the frame is refused
      expectValid(CatchUpFinding, { ...finding(), significance, ledger_frame: null });
    }
  });

  it("is a frame the stored Finding accepts on a published catch-up Landmark, and only there (the two schemas agree)", () => {
    const stored = (over: Record<string, unknown>) => ({
      schema_version: 1, id: "bio-2026-0003", depth: "item", significance: "landmark", rung: "checked", since_then: [], first_brief: null, briefs: [], history: false,
      catch_up: true, disclosure: false, applications: [], updated: "2026-12-20", ledger_frame: "science-boty-2026", ...over,
    });
    const rungs = [{ rung: "checked", date: "2026-03-01", recorded: "2026-12-20", source_id: "s1", route: "peer_review", checks: [], by: "catch_up", note: null }];
    const full = (over: Record<string, unknown>) => {
      const f = finding();
      return {
        ...stored(over), field: f.field, subfield: f.subfield, kind: f.kind, title: { en: f.title, zh: null },
        explainer: Object.fromEntries(Object.entries(f.explainer).map(([k, v]) => [k, v === null ? null : { en: v, zh: null }])),
        go_deeper: f.go_deeper, ai: f.ai, big_if_holds: null, rung_history: rungs,
        sources: f.sources.map((s: any) => ({ ...s, seen_as: "fetched", added: "2026-12-20" })), reactions: [], artefacts: f.artefacts, figure: null,
        who: f.who, terms: ["enzyme"], related: [], first_published: f.first_published, ...over,
      };
    };
    expect(issuesOf(Finding, full({}))).toEqual([]);
    expect(issuesOf(Finding, full({ significance: "major" })).map((i) => i.path)).toEqual(["ledger_frame"]);
    expect(issuesOf(Finding, full({ catch_up: false, first_brief: "2026-12-20", briefs: ["2026-12-20"], rung_history: [{ ...rungs[0], by: "agent" }] })).map((i) => i.path)).toEqual(["ledger_frame"]);
  });
});

describe("the ids, file names and refs of the catch-up", () => {
  it("names a finding file <first_published>-<nn>.json with nn from 01 to 99", () => {
    for (const ok of ["2026-03-01-01.json", "2026-03-01-09.json", "2026-03-01-10.json", "2026-03-01-99.json"]) expect(CATCHUP_FILE_RE.test(ok), ok).toBe(true);
    for (const bad of ["2026-03-01-00.json", "2026-03-01-100.json", "2026-03-01-1.json", "2026-3-01-01.json", "2026-03-01-01.JSON", "2026-03-01-01.json.bak", "x2026-03-01-01.json", "2026-03-01.json", "issue.json", "README.md"]) {
      expect(CATCHUP_FILE_RE.test(bad), bad).toBe(false);
    }
    expect(CATCHUP_FILE_RE.exec("2026-03-01-07.json")![1]).toBe("2026-03-01");
    expect(CATCHUP_FILE_RE.exec("2026-03-01-07.json")![2]).toBe("07");
    expect(catchUpFileName("2026-03-01", 7)).toBe("2026-03-01-07.json");
    expect(catchUpStem("2026-03-01", 12)).toBe("2026-03-01-12");
    expect(CATCHUP_STEM_RE.test(catchUpStem("2026-03-01", 12))).toBe(true);
    expect(CATCHUP_STEM_RE.test("2026-03-01-12.json")).toBe(false);
    expect(catchUpRef("2026-03-01-12")).toBe("cu:2026-03-01-12");
    expect(CATCHUP_REF_PREFIX).toBe("cu:");
  });

  it("refuses to make a stem, file name or ref the reader would refuse: a counter out of 1 to 99, a fraction, a bad date or a path", () => {
    for (const n of [1, 9, 10, 99]) {
      expect(CATCHUP_FILE_RE.test(catchUpFileName("2026-03-01", n)), String(n)).toBe(true);
      expect(CATCHUP_STEM_RE.test(catchUpStem("2026-03-01", n)), String(n)).toBe(true);
    }
    for (const n of [0, 100, 1000, -1, 1.5, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 1e21]) {
      expect(() => catchUpStem("2026-03-01", n), String(n)).toThrow(RangeError);
      expect(() => catchUpFileName("2026-03-01", n), String(n)).toThrow(RangeError);
    }
    for (const date of ["../x", "../../etc/x", "2026-03-01/..", "2026-13-45", "2026-02-30", "2026-3-1", "26-03-01", "", " 2026-03-01", "2026-03-01\n", "2026-03-01-02", "/tmp/x"]) {
      expect(() => catchUpStem(date, 1), JSON.stringify(date)).toThrow(RangeError);
      expect(() => catchUpFileName(date, 1), JSON.stringify(date)).toThrow(RangeError);
    }
    expect(() => catchUpFileName("../x", 1)).toThrow(/Not a catch-up file stem/);
    // a ref is made from a stem the reader reads back, and from nothing else
    for (const stem of ["2026-03-01-01", "2026-12-07-99"]) expect(parseCatchUpRef(catchUpRef(stem))).toEqual({ kind: "file", stem });
    for (const stem of ["2026-03-01", "2026-03-01-00", "2026-03-01-100", "2026-13-45-01", "2026-03-01-02.json", "cu:2026-03-01-02", "../x", "", "bio-2026-0012"]) {
      expect(() => catchUpRef(stem), JSON.stringify(stem)).toThrow(RangeError);
    }
  });

  it("reads a ref as a catch-up file or a stored finding, and nothing else", () => {
    expect(parseCatchUpRef("cu:2026-03-01-02")).toEqual({ kind: "file", stem: "2026-03-01-02" });
    expect(parseCatchUpRef("bio-2026-0012")).toEqual({ kind: "finding", id: "bio-2026-0012" });
    for (const bad of ["cu:", "cu:2026-03-01", "cu:2026-03-01-00", "cu:2026-03-01-100", "cu:2026-13-45-01", "cu:2026-02-30-01", "cu:2026-03-01-02.json", "CU:2026-03-01-02", "new-1", "bio-26-12", "bio-2026-12", "x-2026-0012", "", " bio-2026-0012"]) {
      expect(parseCatchUpRef(bad), bad).toBeNull();
    }
  });

  it("takes a ref in `related` and `based_on`, and a file ref alone in the issue", () => {
    expectValid(CatchUpRef, "bio-2026-0012");
    expectValid(CatchUpRef, "cu:2026-03-01-02");
    expectIssue(CatchUpRef, "new-1", "");
    expectIssue(CatchUpRef, "cu:2026-13-45-01", "");
    expectValid(CatchUpFileRef, "cu:2026-03-01-02");
    expectIssue(CatchUpFileRef, "bio-2026-0012", "", "cu:");
    expectIssue(CatchUpFileRef, "cu:2026-13-45-01", "", "real calendar date");
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.related = ["new-1"]; }, "related.0");
    expectMutationFails(CatchUpFinding, finding(), (f) => { f.related = ["cu:2026-03-01-00"]; }, "related.0");
    expectMutationFails(CatchUpLearn, learn(), (l) => { l.based_on = ["cu:2026-03-01"]; }, "based_on.0");
    expectMutationFails(CatchUpIssue, issue(), (i) => { i.developments[0].ref = "bio-2026-0012"; }, "developments.0.ref");
    expectMutationFails(CatchUpIssue, issue(), (i) => { i.didnt_hold[0].ref = "bio-2026-0012"; }, "didnt_hold.0.ref");
  });
});

describe("CatchUpLearn", () => {
  it("accepts a discovery and a concept card with no `based_on`", () => {
    expectValid(CatchUpLearn, learn());
    expectValid(CatchUpLearn, { ...learn(), kind: "concept", based_on: [], sources: [], terms: [] });
  });

  it("has the keys of the draft's Learn piece, in its order, and no stored key", () => {
    expect(Object.keys(CatchUpLearn.shape)).toEqual(["kind", "title", "text", "based_on", "sources", "terms"]);
    for (const key of ["kind", "title", "text", "based_on", "sources", "terms"]) expectMutationFails(CatchUpLearn, learn(), (l) => delete l[key], key);
    for (const extra of ["id", "published", "first_used", "updated", "disclosure", "schema_version"]) {
      expectMutationFails(CatchUpLearn, learn(), (l) => { l[extra] = extra === "id" ? "a-piece" : null; }, "", "Unrecognized key");
    }
  });

  it("takes a kind of the vocabulary, a Learn piece's own l sources and plain strings", () => {
    expectMutationFails(CatchUpLearn, learn(), (l) => { l.kind = "essay"; }, "kind");
    expectMutationFails(CatchUpLearn, learn(), (l) => { l.sources[0].id = "s1"; }, "sources.0.id");
    expectMutationFails(CatchUpLearn, learn(), (l) => { l.title = { en: "A title", zh: null }; }, "title");
    expectMutationFails(CatchUpLearn, learn(), (l) => { l.text = ""; }, "text");
  });
});

describe("CatchUpIssue", () => {
  it("accepts the special issue's text, with no learn piece too", () => {
    expectValid(CatchUpIssue, issue());
    expectValid(CatchUpIssue, { ...issue(), learn: null, didnt_hold: [], trend: { text: "Look at the Pace chart.", chart: null } });
  });

  it("has the spec's keys in its order and no key that publish writes", () => {
    expect(Object.keys(CatchUpIssue.shape)).toEqual(["id", "week", "developments", "trend", "learn", "didnt_hold"]);
    for (const key of ["id", "week", "developments", "trend", "learn", "didnt_hold"]) expectMutationFails(CatchUpIssue, issue(), (i) => delete i[key], key);
    for (const extra of ["date", "format", "covers", "ladder", "waiting", "schema_version"]) {
      expectMutationFails(CatchUpIssue, issue(), (i) => { i[extra] = null; }, "", "Unrecognized key");
    }
    expect(Object.keys(CatchUpDevelopment.shape)).toEqual(["ref", "text"]);
  });

  it("is the special issue 2026-so-far, and nothing else", () => {
    expect(issue().id).toBe(CATCHUP_ISSUE_ID);
    for (const bad of ["2026-12-12", "2027-so-far", "2026-so-far-2", ""]) expectMutationFails(CatchUpIssue, issue(), (i) => { i.id = bad; }, "id");
  });

  it("takes a chart of the vocabulary, a kebab-case slug or null for the Learn piece, and plain strings", () => {
    expectMutationFails(CatchUpIssue, issue(), (i) => { i.trend.chart = "bars"; }, "trend.chart");
    expectMutationFails(CatchUpIssue, issue(), (i) => { i.learn = "Not A Slug"; }, "learn");
    expectMutationFails(CatchUpIssue, issue(), (i) => { i.week = { en: "A week", zh: null }; }, "week");
    expectMutationFails(CatchUpIssue, issue(), (i) => { i.developments[0].text = ""; }, "developments.0.text");
  });
});
