// `validateIssueDraft()` and `issueCitedUrls()` (SPEC §4.12, §8.6): the validator's entry point for the Saturday issue's draft. The valid draft is the busy sample's own
// issue of 2026-10-31 as the agent's words (tests/helpers/issue-draft.ts), judged against the context the real builder's window facts give. Each case changes one thing
// and expects the one code that names it, so that a rule that stops firing, or one that fires on a valid draft, turns a case red.
//
// Covered here: the door (SCHEMA, invisible characters), DATE_MISMATCH and its window, REF_UNKNOWN, ISSUE_SECTIONS (with the Learn choice), ISSUE_FIELD_CAP,
// ISSUE_ORDER, LEARN_BASIS, the new Learn piece's sources (SOURCE_IDS, SOURCE_URL, PRIMARY_ONLY, SOURCE_SEEN) and terms (TERM_DEFINED), WORDS, SENTENCE_LENGTH,
// READING_LEVEL, HYPE_WORDS, NO_EM_DASH, DUAL_USE, SECRET_LIKE, CANARY, BLOCKED_HOST, NUMBER_SOURCED, INPUT_MISSING, RULE_ERROR, the in-memory published check, the set
// of codes an issue draft may give, and the addresses `issueCitedUrls()` lists. The files that read the validator (the CLI and publish) are in
// tests/validate-cli-issue.test.ts and tests/publish-issue.test.ts.
//
// New for this project; Cyber has no issue.

import { afterEach, describe, expect, it, vi } from "vitest";
import { ApplyError, type StoredWorld } from "@/lib/apply";
import { applyIssue } from "@/lib/apply-issue";
import { storedLearn } from "@/lib/context";
import { normalizeUrl } from "@/lib/urls";
import { issueDraftCodes } from "@/lib/rules/index";
import type { StoredRecords, ValidationIssue } from "@/lib/rules/types";
import type { IssueContext } from "@/lib/schema/context";
import type { DraftIssue, DraftLearn } from "@/lib/schema/draft-issue";
import type { Evidence } from "@/lib/schema/misc";
import { CANARY_TOKEN } from "@/lib/vocab";
import { issueCitedUrls, validateIssueDraft, type IssueDraftInputs } from "@/lib/validate-issue";
import {
  SATURDAY, TREND_TEXT, conceptText, issueContextOf, issueEvidenceOf, newConceptCard, sampleMetrics, saturdayWorld, validIssueDraft,
} from "./helpers/issue-draft";
import { applyWorldOfFolder } from "./helpers/issue-world";
import { config } from "./helpers/stored-world";

// The real in-memory builder, wrapped so that a case can see how the validator calls it and can make it fail.
vi.mock("@/lib/apply-issue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/apply-issue")>();
  return { ...actual, applyIssue: vi.fn(actual.applyIssue) };
});

// Every case builds the registry's rules over a context of a dozen findings, which takes seconds on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

const applySpy = vi.mocked(applyIssue);
const REAL_APPLY = applySpy.getMockImplementation()!;
afterEach(() => {
  applySpy.mockReset().mockImplementation(REAL_APPLY);
});

const EM_DASH = String.fromCharCode(0x2014);
const cfg = config();
const world = saturdayWorld();
const context = issueContextOf(world);
/** The same week with no stored Learn piece eligible, so that a draft may write a new one (SPEC §4.12 ISSUE_SECTIONS). */
const newPieceContext = issueContextOf(world, SATURDAY, { learn: { stored: [], candidates: [] } });
const evidence = issueEvidenceOf(world, context);
const metrics = sampleMetrics();
/** The address of the made-up preprint of `newConceptCard()`. */
const NEW_URL = "https://arxiv.org/abs/2610.88888";
const newPieceEvidence = issueEvidenceOf(world, newPieceContext, [NEW_URL]);

const storedOf = (w: StoredWorld = world): StoredRecords => ({ findings: w.findings, corrections: w.corrections, terms: w.glossary });

/** The draft as the sample stores it, deep-copied so that a case may change it. */
const draftOf = (over: Record<string, unknown> = {}): DraftIssue => structuredClone(validIssueDraft(world, over));
/** The draft whose Learn piece is a new one: the concept card of the helper with `over` on it. */
const pieceDraft = (over: Partial<DraftLearn> = {}): DraftIssue => draftOf({ learn: { id: null, new: newConceptCard(over) } });

/** The codes every case gave, for the last case that checks them against the table. */
const seen = new Set<string>();

/** Runs the validator with every input unless a case takes one away. */
function run(draft: unknown, over: Partial<IssueDraftInputs> = {}, record = true) {
  const r = validateIssueDraft(draft, { context, evidence, metrics, stored: storedOf(), config: cfg, world, ...over });
  if (record) for (const i of r.issues) seen.add(i.code);
  return r;
}
/** The run for a draft that writes a new Learn piece: the context with no eligible stored piece, and the evidence that saw the piece's source. */
const runNew = (draft: unknown, over: Partial<IssueDraftInputs> = {}, record = true) => run(draft, { context: newPieceContext, evidence: newPieceEvidence, ...over }, record);

const codesOf = (issues: readonly ValidationIssue[]): string[] => [...new Set(issues.map((i) => i.code))].sort();
const withCode = (issues: readonly ValidationIssue[], code: string): ValidationIssue[] => issues.filter((i) => i.code === code);
const shownErrors = (issues: readonly ValidationIssue[]): string => issues.map((e) => `${e.code} ${e.path}: ${e.message}`).join("\n");

/** The result's errors must be exactly `codes` (an empty list is a valid draft); the message shows the errors when it is not. */
function expectErrors(r: ReturnType<typeof run>, codes: readonly string[]) {
  expect(codesOf(r.errors), shownErrors(r.errors)).toEqual([...codes].sort());
  return r;
}
/** One error of `code` at `path`, and the result as a whole. */
function only(r: ReturnType<typeof run>, code: string, path: string): ValidationIssue {
  expectErrors(r, [code]);
  const found = withCode(r.errors, code).filter((e) => e.path === path);
  expect(found, shownErrors(r.errors)).toHaveLength(1);
  return found[0]!;
}

/** The evidence with the page text of the given addresses set (and the addresses seen and fetched). */
function evidenceWithText(base: Evidence, texts: Record<string, string>): Evidence {
  const urls = [...new Set([...base.urls, ...Object.keys(texts)])];
  return {
    ...base, urls, fetched: [...new Set([...base.fetched, ...Object.keys(texts)])],
    texts: { ...base.texts, ...Object.fromEntries(Object.entries(texts).map(([u, t]) => [normalizeUrl(u), t])) },
  };
}

/** A finding of the context's list under another id, field and significance (the context holds only what a week's four findings give). */
const cloneFinding = (id: string, field: IssueContext["findings"][number]["field"], significance: IssueContext["findings"][number]["significance"]) =>
  ({ ...structuredClone(context.findings[0]!), id, field, significance });

describe("the valid draft", () => {
  it("V1: the sample issue's own words pass against the week's context, with no error and no warning", () => {
    const r = run(draftOf());
    expect(r.errors.map((e) => `${e.code} ${e.path}: ${e.message}`)).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.draft).not.toBeNull();
    expect(r.draft!.date).toBe(SATURDAY);
  });

  it("V2: the run is pure: no input is changed, with or without the stored world", () => {
    const before = JSON.stringify({ context, evidence, metrics, world });
    const draft = draftOf();
    const draftBefore = JSON.stringify(draft);
    expect(run(draft, { world: null }).ok).toBe(true);
    expect(run(draft, { world: undefined }).ok).toBe(true);
    expect(run(draft).ok).toBe(true);
    expect(JSON.stringify(draft)).toBe(draftBefore);
    expect(JSON.stringify({ context, evidence, metrics, world })).toBe(before);
  });

  it("V3: another stored piece of the context is a valid choice, and so is a new concept card when no stored piece is eligible", () => {
    expectErrors(run(draftOf({ learn: { id: "sample-what-a-preprint-is-and-why-it-needs-checking", new: null } })), []);
    const r = runNew(pieceDraft());
    expect(r.errors.map((e) => `${e.code} ${e.path}`)).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it("V4: a file whose name carries the draft's own date, or none, is no DATE_MISMATCH", () => {
    expect(run(draftOf(), { fileDate: SATURDAY }).ok).toBe(true);
    expect(run(draftOf(), { fileDate: null }).ok).toBe(true);
  });
});

describe("the door: SCHEMA and the invisible characters", () => {
  it("S1: a value that is no object, a missing key, a key of the issue's own and a wrong type are SCHEMA alone, with no draft", () => {
    for (const bad of [7, null, "text", [], {}]) {
      const r = run(bad);
      expect(codesOf(r.issues), JSON.stringify(bad)).toEqual(["SCHEMA"]);
      expect(r.draft).toBeNull();
      expect(r.ok).toBe(false);
    }
    const missing: Record<string, unknown> = { ...draftOf() };
    delete missing.week;
    expect(only(run(missing), "SCHEMA", "week").message).toMatch(/Missing key/);
    const extra = { ...draftOf(), ladder: [] };
    expect(only(run(extra), "SCHEMA", "ladder").message).toMatch(/Unknown key "ladder"/);
    const wrong = { ...draftOf(), week: 12 };
    expect(only(run(wrong), "SCHEMA", "week").message).toMatch(/string/);
  });

  it("S2: a piece that names a stored piece and writes a new one, or neither, fails SCHEMA, not a rule", () => {
    const both = { ...draftOf(), learn: { id: NAMED(), new: newConceptCard() } };
    const neither = { ...draftOf(), learn: { id: null, new: null } };
    for (const bad of [both, neither]) {
      const r = run(bad);
      expect(codesOf(r.issues)).toEqual(["SCHEMA"]);
      expect(r.issues[0]!.path).toBe("learn");
      expect(r.issues[0]!.message).toMatch(/Exactly one of id and new/);
    }
  });

  it("S3: a timestamp that is not one is SCHEMA, not DATE_MISMATCH", () => {
    const r = run({ ...draftOf(), generated_at: "yesterday" });
    expect(codesOf(r.issues)).toEqual(["SCHEMA"]);
    expect(r.issues[0]!.path).toBe("generated_at");
  });

  it("S4: an invisible character in any string fails the door with its place, and no rule runs on the draft", () => {
    for (const ch of ["​", "‮", "﻿", "⁦"]) {
      const d = draftOf();
      d.week = `A${ch}B ${d.week}`;
      const r = run(d);
      expect(codesOf(r.issues), ch.codePointAt(0)!.toString(16)).toEqual(["SCHEMA"]);
      expect(r.issues[0]!.path).toBe("week");
      expect(r.issues[0]!.message).toMatch(/invisible character/);
      expect(r.draft).toBeNull();
    }
    const nested = draftOf();
    nested.developments[1]!.text = `${nested.developments[1]!.text}​`;
    expect(run(nested).issues[0]!.path).toBe("developments[1].text");
  });
});

/** The stored piece the sample's issue of the Saturday names. */
function NAMED(): string {
  return draftOf().learn.id!;
}

describe("DATE_MISMATCH", () => {
  it("T1: a draft dated another day than the context's is DATE_MISMATCH at date, naming both", () => {
    const d = draftOf();
    d.date = "2026-10-24";
    const e = only(run(d), "DATE_MISMATCH", "date");
    expect(e.message).toContain("2026-10-24");
    expect(e.message).toContain(SATURDAY);
  });

  it("T2: a file named for another date is DATE_MISMATCH at date, and a draft already wrong is said once", () => {
    const e = only(run(draftOf(), { fileDate: "2026-10-24" }), "DATE_MISMATCH", "date");
    expect(e.message).toContain("2026-10-24.issue.json");
    const d = draftOf();
    d.date = "2026-10-17";
    const r = run(d, { fileDate: "2026-10-24" });
    expect(withCode(r.errors, "DATE_MISMATCH").filter((x) => x.path === "date")).toHaveLength(1);
  });

  it("T3: generated_at is in the window of built_at to deadline, both ends inclusive, to the second", () => {
    const cases: [string, boolean][] = [
      ["2026-10-31T03:19:59+08:00", false],
      ["2026-10-31T03:20:00+08:00", true],
      ["2026-10-31T03:45:30+08:00", true],
      ["2026-10-31T04:10:00+08:00", true],
      ["2026-10-31T04:10:01+08:00", false],
      // The same instants in UTC: the window is read as instants, not as strings.
      ["2026-10-30T19:20:00Z", true],
      ["2026-10-30T19:19:59Z", false],
      ["2026-10-30T20:10:00Z", true],
      ["2026-10-30T20:10:01Z", false],
      ["2026-10-24T04:05:00+08:00", false],
    ];
    for (const [at, ok] of cases) {
      const d = draftOf();
      d.generated_at = at;
      const r = run(d);
      expect(r.ok, at).toBe(ok);
      if (!ok) {
        const e = only(r, "DATE_MISMATCH", "generated_at");
        expect(e.message).toContain(context.built_at);
        expect(e.message).toContain(context.deadline);
      }
    }
  });

  it("T4: before the build and after the deadline name the right bound", () => {
    const early = draftOf();
    early.generated_at = "2026-10-31T01:00:00+08:00";
    expect(only(run(early), "DATE_MISMATCH", "generated_at").message).toMatch(/before the issue context was built/);
    const late = draftOf();
    late.generated_at = "2026-10-31T05:00:00+08:00";
    expect(only(run(late), "DATE_MISMATCH", "generated_at").message).toMatch(/after the deadline/);
  });

  it("T5: the window is the context's, not a fixed clock: a later context moves it", () => {
    const later = issueContextOf(world, SATURDAY, { built_at: `${SATURDAY}T05:00:00+08:00`, deadline: `${SATURDAY}T06:00:00+08:00` });
    const d = draftOf();
    expect(only(run(d, { context: later }), "DATE_MISMATCH", "generated_at").message).toContain("05:00:00");
    d.generated_at = `${SATURDAY}T05:30:00+08:00`;
    expect(run(d, { context: later }).ok).toBe(true);
  });
});

describe("REF_UNKNOWN", () => {
  it("R1: a development that names no finding the run knows is REF_UNKNOWN at its finding_id, and not also a finding that is not of the week", () => {
    const d = draftOf();
    d.developments[1]!.finding_id = "bio-2026-9999";
    const e = only(run(d), "REF_UNKNOWN", "developments[1].finding_id");
    expect(e.message).toContain("bio-2026-9999");
  });

  it("R2: a didn't-hold entry for an id nobody knows is REF_UNKNOWN, and the missing entry is ISSUE_SECTIONS", () => {
    const d = draftOf();
    d.didnt_hold[0]!.finding_id = "bio-2026-9999";
    const r = expectErrors(run(d), ["ISSUE_SECTIONS", "REF_UNKNOWN"]);
    expect(withCode(r.errors, "REF_UNKNOWN")[0]!.path).toBe("didnt_hold[0].finding_id");
    expect(withCode(r.errors, "ISSUE_SECTIONS")[0]!.path).toBe("didnt_hold");
  });

  it("R3: a stored finding that is not one of the week's is ISSUE_SECTIONS, a waiting claim is known to the run", () => {
    for (const id of ["bio-2026-0161", "math-2026-0151"]) {
      const d = draftOf();
      d.developments.push({ finding_id: id, text: "A made-up thing happened. A second sentence." });
      const e = only(run(d), "ISSUE_SECTIONS", "developments[4].finding_id");
      expect(e.message).toContain("not one of the week's findings");
    }
  });

  it("R4: a based_on id that is no stored finding is REF_UNKNOWN when the run holds the stored findings, and not judged when it holds none", () => {
    const d = pieceDraft({ based_on: ["bio-2026-9999"] });
    const e = only(runNew(d), "REF_UNKNOWN", "learn.new.based_on[0]");
    expect(e.message).toContain("bio-2026-9999");
    const r = runNew(d, { stored: null });
    expect(withCode(r.errors, "REF_UNKNOWN")).toEqual([]);
  });
});

describe("ISSUE_SECTIONS", () => {
  it("N1: a Breaking finding of the window that is no development is ISSUE_SECTIONS at developments", () => {
    const d = draftOf();
    d.developments = d.developments.filter((x) => x.finding_id !== context.breaking[0]);
    const e = only(run(d), "ISSUE_SECTIONS", "developments");
    expect(e.message).toContain(`${context.breaking[0]} was Breaking`);
  });

  it("N2: a finding twice is ISSUE_SECTIONS at the second place", () => {
    const d = draftOf();
    d.developments.push({ ...d.developments[3]! });
    const e = only(run(d), "ISSUE_SECTIONS", "developments[4].finding_id");
    expect(e.message).toContain("developments[3] and developments[4]");
  });

  it("N3: more than 12 developments is ISSUE_SECTIONS at developments", () => {
    const d = draftOf();
    d.developments.push(...Array.from({ length: 9 }, () => ({ ...d.developments[3]! })));
    const r = run(d);
    const over = withCode(r.errors, "ISSUE_SECTIONS").filter((e) => e.path === "developments");
    expect(over).toHaveLength(1);
    expect(over[0]!.message).toContain("13 developments");
    expect(over[0]!.message).toContain("at most 12");
  });

  it("N4: didnt_hold must hold one entry for each ladder move to disputed or retracted: none, an extra one and an unknown one fail", () => {
    const none = draftOf();
    none.didnt_hold = [];
    expect(only(run(none), "ISSUE_SECTIONS", "didnt_hold").message).toContain("lists no finding");
    const extra = draftOf();
    extra.didnt_hold.push({ finding_id: "math-2026-0153", text: "It did not fall." });
    expect(only(run(extra), "ISSUE_SECTIONS", "didnt_hold").message).toContain("math-2026-0153");
  });

  it("N5: with two falls, the entries follow the ladder's order", () => {
    const twoFalls = issueContextOf(world, SATURDAY, { ladder: [context.ladder[0]!, { ...context.ladder[1]!, to: "retracted" }] });
    const entries = (ids: string[]) => ids.map((id) => ({ finding_id: id, text: "A made-up entry for this fall." }));
    const right = draftOf();
    right.didnt_hold = entries(["soc-2026-0155", "math-2026-0153"]);
    expect(run(right, { context: twoFalls, world: null }).ok).toBe(true);
    const wrong = draftOf();
    wrong.didnt_hold = entries(["math-2026-0153", "soc-2026-0155"]);
    expect(only(run(wrong, { context: twoFalls, world: null }), "ISSUE_SECTIONS", "didnt_hold").message).toContain("in the ladder's order");
    const one = draftOf();
    expect(only(run(one, { context: twoFalls, world: null }), "ISSUE_SECTIONS", "didnt_hold").message).toContain("2 moves");
  });

  it("N6: a quiet week needs no falls and no entries; a week with a fall in the ladder and no entry fails", () => {
    const quiet = issueContextOf(world, SATURDAY, { ladder: [] });
    const d = draftOf();
    d.didnt_hold = [];
    expect(run(d, { context: quiet, world: null }).ok).toBe(true);
    const withEntry = draftOf();
    expect(only(run(withEntry, { context: quiet, world: null }), "ISSUE_SECTIONS", "didnt_hold").message).toContain("no move");
  });
});

describe("the Learn choice (ISSUE_SECTIONS)", () => {
  it("L1: an id the context does not list is ISSUE_SECTIONS at learn.id: one an earlier issue named, and one that does not exist", () => {
    for (const id of ["sample-how-an-ai-designed-a-protein-that-cuts-plastic", "no-such-piece"]) {
      const d = draftOf({ learn: { id, new: null } });
      const e = only(run(d), "ISSUE_SECTIONS", "learn.id");
      expect(e.message, id).toContain(`learn.id is ${id}`);
      expect(e.message).toContain("never invent an id");
    }
  });

  it("L2: a new piece while a stored one is eligible is ISSUE_SECTIONS at learn.new, naming the eligible ones", () => {
    const e = only(run(pieceDraft(), { evidence: newPieceEvidence }), "ISSUE_SECTIONS", "learn.new");
    expect(e.message).toContain("2 stored pieces are eligible");
    expect(e.message).toContain("sample-what-a-preprint-is-and-why-it-needs-checking");
    expect(e.hint).toMatch(/only when no stored piece is eligible/);
  });

  it("L3: a stored id when the context lists none is ISSUE_SECTIONS at learn.id", () => {
    const e = only(run(draftOf(), { context: newPieceContext, evidence: newPieceEvidence }), "ISSUE_SECTIONS", "learn.id");
    expect(e.message).toContain("(none)");
  });

  it("L4: a discovery whose first finding has fallen is not in the context's learn.stored, so naming it is ISSUE_SECTIONS at learn.id", () => {
    const piece = NAMED();
    const first = world.learn!.find((p) => p.id === piece)!.based_on[0]!;
    const findings = world.findings.map((f) => (f.id !== first ? f : {
      ...structuredClone(f), rung: "retracted" as const, rung_history: [...f.rung_history, { ...structuredClone(f.rung_history.at(-1)!), rung: "retracted" as const, date: "2026-10-25", recorded: "2026-10-25", note: null }],
    }));
    // The context as the real builder lists the pieces over the stored findings: the fallen piece is not offered.
    const stored = storedLearn({ date: SATURDAY, issues: world.issues!, learn: world.learn!, findings });
    expect(stored.map((p) => p.id)).not.toContain(piece);
    const offered = issueContextOf(world, SATURDAY, { learn: { stored, candidates: [] } });
    const e = only(run(draftOf(), { context: offered }), "ISSUE_SECTIONS", "learn.id");
    expect(e.message).toContain(`learn.id is ${piece}`);
    // The piece that stays offered is still a valid choice.
    expect(run(draftOf({ learn: { id: stored[0]!.id, new: null } }), { context: offered }).ok).toBe(true);
  });
});

describe("the trend chart (ISSUE_SECTIONS)", () => {
  /** The sample issue's chart is check_speed; a context whose metrics file draws only the Pace and the counters does not offer it. */
  const offering = (charts: IssueContext["trend"]["charts"]) => issueContextOf(world, SATURDAY, { trend: { ...context.trend, charts } });

  it("C1: a chart the context does not offer is ISSUE_SECTIONS at trend.chart, naming the offered ones", () => {
    expect(draftOf().trend.chart).toBe("check_speed");
    const e = only(run(draftOf(), { context: offering(["pace", "counters"]) }), "ISSUE_SECTIONS", "trend.chart");
    expect(e.message).toContain("trend.chart is check_speed");
    expect(e.message).toContain("offers pace, counters");
  });

  it("C2: a chart the context offers passes, and so does no chart at all", () => {
    expect(run(draftOf(), { context: offering(["check_speed"]) }).ok).toBe(true);
    expect(run(draftOf({ trend: { ...draftOf().trend, chart: null } }), { context: offering([]) }).ok).toBe(true);
  });

  it("C3: with no chart offered, any named chart fails; the Pace missing leaves out the Pace chart", () => {
    const e = only(run(draftOf({ trend: { ...draftOf().trend, chart: "pace" } }), { context: offering(["landmarks", "hold"]) }), "ISSUE_SECTIONS", "trend.chart");
    expect(e.message).toContain("offers landmarks, hold");
    expect(only(run(draftOf(), { context: offering([]) }), "ISSUE_SECTIONS", "trend.chart").message).toContain("offers none");
  });
});

describe("ISSUE_FIELD_CAP and ISSUE_ORDER", () => {
  const moreMath = ["math-2026-0901", "math-2026-0902", "math-2026-0903"].map((id) => cloneFinding(id, "mathematics", "notable"));
  const developmentOf = (id: string) => ({ finding_id: id, text: "A made-up thing happened. A second sentence." });

  it("F1: four developments of one field is ISSUE_FIELD_CAP at the fourth, and three is fine", () => {
    const wide = { ...context, findings: [...context.findings, ...moreMath] };
    const four = draftOf();
    four.developments.push(...moreMath.map((m) => developmentOf(m.id)));
    const e = only(run(four, { context: wide, world: null, stored: null }), "ISSUE_FIELD_CAP", "developments[6].field");
    expect(e.message).toContain("4 developments are filed under mathematics");
    expect(e.message).toContain("the limit is 3");
    const three = draftOf();
    three.developments.push(...moreMath.slice(0, 2).map((m) => developmentOf(m.id)));
    expect(run(three, { context: wide, world: null, stored: null }).ok).toBe(true);
  });

  it("F2: the field's Breaking findings may exceed the cap, and then no other development of that field may stand", () => {
    const breaking = ["math-2026-0901", "math-2026-0902", "math-2026-0903", "math-2026-0904"].map((id) => cloneFinding(id, "mathematics", "major"));
    const wide = { ...context, findings: [...breaking, ...context.findings], breaking: breaking.map((b) => b.id) };
    const d = draftOf();
    d.developments = [...breaking.map((b) => developmentOf(b.id)), ...d.developments.filter((x) => x.finding_id !== "earth-2026-0156")];
    const e = only(run(d, { context: wide, world: null, stored: null }), "ISSUE_FIELD_CAP", "developments[4].field");
    expect(e.message).toContain("4 Breaking findings");
    expect(e.message).toContain("math-2026-0153");
    const onlyBreaking = draftOf();
    onlyBreaking.developments = [...breaking.map((b) => developmentOf(b.id)), ...onlyBreaking.developments.filter((x) => x.finding_id !== "earth-2026-0156" && x.finding_id !== "math-2026-0153")];
    expect(run(onlyBreaking, { context: wide, world: null, stored: null }).ok).toBe(true);
  });

  it("F3: a development the context does not list does not count toward a field", () => {
    const d = draftOf();
    d.developments.push(...Array.from({ length: 4 }, () => ({ finding_id: "bio-2026-0161", text: "A made-up thing happened. A second sentence." })));
    expect(withCode(run(d).errors, "ISSUE_FIELD_CAP")).toEqual([]);
  });

  it("F4: a development the context does not list shifts nothing: the path of a field-cap or an order error is the draft's own index", () => {
    const wide = { ...context, findings: [...context.findings, ...moreMath] };
    const four = draftOf();
    four.developments.unshift(developmentOf("bio-2026-0161"));
    four.developments.push(...moreMath.map((m) => developmentOf(m.id)));
    // (the unlisted finding is a stored one, so the world knows it: the only errors are the two rules' own)
    expect(withCode(run(four, { context: wide }).errors, "ISSUE_FIELD_CAP").map((e) => e.path)).toEqual(["developments[7].field"]);
    const reversed = draftOf();
    reversed.developments.reverse();
    reversed.developments.unshift(developmentOf("bio-2026-0161"));
    expect(withCode(run(reversed).errors, "ISSUE_ORDER").map((e) => e.path)).toEqual(["developments[4].significance"]);
  });

  it("O1: a development that outranks the one before it is ISSUE_ORDER at its significance, and the order within a level is free", () => {
    const reversed = draftOf();
    reversed.developments.reverse();
    const e = only(run(reversed), "ISSUE_ORDER", "developments[3].significance");
    expect(e.message).toContain("earth-2026-0156");
    const within = draftOf();
    const [a, b] = [within.developments[2]!, within.developments[3]!];
    within.developments[2] = b;
    within.developments[3] = a;
    expect(run(within).ok).toBe(true);
  });

  it("O2: a development that names no finding of the context is not ranked", () => {
    const d = draftOf();
    d.developments.unshift({ finding_id: "bio-2026-0161", text: "A made-up thing happened. A second sentence." });
    expect(withCode(run(d).errors, "ISSUE_ORDER")).toEqual([]);
  });
});

describe("LEARN_BASIS on the new piece", () => {
  it("B1: a discovery needs 1 to 3 findings; none and four fail at based_on", () => {
    const none = pieceDraft({ kind: "discovery", based_on: [], text: conceptText(40) });
    expect(only(runNew(none), "LEARN_BASIS", "learn.new.based_on").message).toContain("0 findings");
    const four = pieceDraft({ kind: "discovery", based_on: ["math-2026-0153", "bio-2026-0143", "bio-2026-0149", "bio-2026-0154"], text: conceptText(40) });
    expect(only(runNew(four), "LEARN_BASIS", "learn.new.based_on").message).toContain("4 findings");
    const ok = pieceDraft({ kind: "discovery", based_on: ["math-2026-0153"], text: conceptText(40) });
    expect(runNew(ok).errors.map((e) => `${e.code} ${e.path}`)).toEqual([]);
  });

  it("B2: a discovery's first finding must be Checked or above on the issue's date, read from the stored record", () => {
    const e = only(runNew(pieceDraft({ kind: "discovery", based_on: ["math-2026-0151"], text: conceptText(40) })), "LEARN_BASIS", "learn.new.based_on[0]");
    expect(e.message).toContain("was at preprint on 2026-10-31");
  });

  it("B3: a discovery's first finding is not a setback", () => {
    const e = only(runNew(pieceDraft({ kind: "discovery", based_on: ["chem-2026-0150"], text: conceptText(40) })), "LEARN_BASIS", "learn.new.based_on[0]");
    expect(e.message).toContain("filed as a setback");
  });

  it("B4: a finding only the context holds is read from the context's rung history", () => {
    const lone = cloneFinding("chem-2026-0950", "chemistry", "notable");
    lone.rung_history = lone.rung_history.map((r) => ({ ...r, rung: "preprint" }));
    const wide = { ...newPieceContext, findings: [...newPieceContext.findings, { ...lone, rung: "preprint" as const }] };
    const e = only(runNew(pieceDraft({ kind: "discovery", based_on: ["chem-2026-0950"], text: conceptText(40) }), { context: wide, stored: null, world: null }), "LEARN_BASIS", "learn.new.based_on[0]");
    expect(e.message).toContain("preprint");
  });

  it("B5: a concept card uses at most 5 findings as examples", () => {
    const six = pieceDraft({ based_on: ["math-2026-0153", "bio-2026-0143", "bio-2026-0149", "bio-2026-0154", "chem-2026-0142", "earth-2026-0141"] });
    expect(only(runNew(six), "LEARN_BASIS", "learn.new.based_on").message).toContain("at most 5");
    const five = pieceDraft({ based_on: ["math-2026-0153", "bio-2026-0143", "bio-2026-0149", "bio-2026-0154", "chem-2026-0142"] });
    expect(runNew(five).ok).toBe(true);
  });

  it("B6: the title must give an id of 1 to 57 characters", () => {
    const none = only(runNew(pieceDraft({ title: "!!!" })), "LEARN_BASIS", "learn.new.title");
    expect(none.message).toContain("gives no id");
    const long = "Extraordinarily Straightforward Inexplicably Comprehensive Understandings Notwithstanding Incomprehensibility";
    expect(only(runNew(pieceDraft({ title: long })), "LEARN_BASIS", "learn.new.title").message).toContain("the limit is 57");
  });
});

describe("the new piece's sources", () => {
  const source = newConceptCard().sources[0]!;
  const withSource = (over: Record<string, unknown>) => pieceDraft({ sources: [{ ...source, ...over } as never] });
  const seenAt = (url: string) => issueEvidenceOf(world, newPieceContext, [url]);

  it("C1: SOURCE_IDS: ids run l1, l2, l3 in order", () => {
    const e = only(runNew(withSource({ id: "l2" })), "SOURCE_IDS", "learn.new.sources[0].id");
    expect(e.message).toContain('must be "l1"');
    const two = pieceDraft({ sources: [source, { ...source, id: "l3", url: "https://arxiv.org/abs/2610.88889" }] });
    const r = runNew(two, { evidence: seenAt("https://arxiv.org/abs/2610.88889") });
    const at = only({ ...r, errors: r.errors.filter((x) => x.code === "SOURCE_IDS") } as never, "SOURCE_IDS", "learn.new.sources[1].id");
    expect(at.message).toContain('must be "l2"');
  });

  it("C2: SOURCE_URL: an http address, a redirect link and a second source with the same address", () => {
    expect(only(runNew(withSource({ url: "http://arxiv.org/abs/2610.88888" })), "SOURCE_URL", "learn.new.sources[0].url").message).toContain("uses http");
    const redirect = "https://news.google.com/rss/articles/abc123";
    const r = runNew(withSource({ url: redirect }), { evidence: seenAt(redirect) });
    expect(only(r, "SOURCE_URL", "learn.new.sources[0].url").message).toContain("redirect link");
    const twice = pieceDraft({ sources: [source, { ...source, id: "l2" }] });
    const e = only(runNew(twice), "SOURCE_URL", "learn.new.sources[1].url");
    expect(e.message).toContain("l2 has the same URL as l1");
  });

  it("C3: PRIMARY_ONLY: a news site and a page no source list names are refused, each once", () => {
    const press = "https://www.nytimes.com/2026/10/01/science/lab.html";
    const r = runNew(withSource({ kind: "paper", url: press }), { evidence: seenAt(press) });
    expect(only(r, "PRIMARY_ONLY", "learn.new.sources[0].url").message).toContain("nytimes.com is a news, magazine, blog or aggregator site");
    const stray = "https://some-random-site.example.org/post";
    const s = runNew(withSource({ kind: "paper", url: stray }), { evidence: seenAt(stray) });
    expect(only(s, "PRIMARY_ONLY", "learn.new.sources[0].url").message).toContain("No source list names this page");
  });

  it("C4: SOURCE_SEEN: an address the run never saw", () => {
    const e = only(runNew(withSource({ url: "https://arxiv.org/abs/2610.77777" })), "SOURCE_SEEN", "learn.new.sources[0].url");
    expect(e.message).toContain("not in the source pack");
  });

  it("C5: SOURCE_SEEN: a post counts only when its page gave text, and needs the person's affiliation", () => {
    const post = "https://bsky.app/profile/someone.bsky.social/post/3kabc123";
    const asPost = withSource({ kind: "post", affiliation: "A made-up university", url: post });
    const noText = { ...seenAt(post), texts: {} };
    expect(only(runNew(asPost, { evidence: noText }), "SOURCE_SEEN", "learn.new.sources[0].url").message).toContain("with no page text");
    expect(runNew(asPost, { evidence: seenAt(post) }).errors).toEqual([]);
    const blank = evidenceWithText(seenAt(post), { [post]: "   " });
    expect(only(runNew(asPost, { evidence: blank }), "SOURCE_SEEN", "learn.new.sources[0].url").message).toContain("with no page text");
  });

  it("C6: BLOCKED_HOST: a paste site is the blocked list's, once, and no other source code speaks of it", () => {
    const paste = "https://pastebin.com/abc123";
    const r = runNew(withSource({ url: paste }), { evidence: seenAt(paste) });
    expect(only(r, "BLOCKED_HOST", "learn.new.sources[0].url").message).toContain("pastebin.com: a paste or code-sharing site");
  });

  it("C7: a source judged without evidence is judged by what needs none, and the run says what it skipped", () => {
    const r = runNew(withSource({ url: "http://arxiv.org/abs/2610.88888" }), { evidence: null });
    expect(codesOf(r.errors)).toEqual(["SOURCE_URL"]);
    expect(codesOf(r.warnings)).toEqual(["INPUT_MISSING"]);
    const press = "https://www.nytimes.com/2026/10/01/science/lab.html";
    expect(only(runNew(withSource({ kind: "paper", url: press }), { evidence: null }), "PRIMARY_ONLY", "learn.new.sources[0].url").message).toContain("nytimes.com");
  });
});

describe("TERM_DEFINED on the new piece", () => {
  const text = `${conceptText(20)} A notebook is a lab ledger.`;
  const ledger = { new: true as const, term: "lab ledger", definition: "A book where a lab writes down what it did each day." };

  it("E1: a listed term the text uses, with a plain definition, passes", () => {
    const r = runNew(pieceDraft({ text, terms: [ledger] }));
    expect(r.errors.map((e) => `${e.code} ${e.path}`)).toEqual([]);
  });

  it("E2: a listed term the text never uses is TERM_DEFINED at its place", () => {
    const e = only(runNew(pieceDraft({ terms: [ledger] })), "TERM_DEFINED", "learn.new.terms[0]");
    expect(e.message).toContain('lists the term "lab ledger", but the text never uses it');
  });

  it("E3: a jargon word the text uses without a term is TERM_DEFINED at the text", () => {
    const e = only(runNew(pieceDraft({ text: `${conceptText(20)} Bayesian` })), "TERM_DEFINED", "learn.new.text");
    expect(e.message).toContain('"Bayesian"');
  });

  it("E4: a jargon word in a new term's definition that no listed term defines is TERM_DEFINED at the definition, once", () => {
    const r = runNew(pieceDraft({ text, terms: [{ ...ledger, definition: "A Bayesian book of notes." }] }));
    const e = only(r, "TERM_DEFINED", "learn.new.terms[0].definition");
    expect(e.message).toContain('"Bayesian"');
  });

  it("E5: a glossary id that is no term of the glossary, an empty id and a term twice are each TERM_DEFINED", () => {
    const named = `${conceptText(20)} There is no such term here.`;
    const missing = only(runNew(pieceDraft({ text: named, terms: [{ new: false, id: "no-such-term" }] })), "TERM_DEFINED", "learn.new.terms[0]");
    expect(missing.message).toContain("which is no term of the glossary");
    const empty = runNew(pieceDraft({ terms: [{ new: true, term: "???", definition: "A made up thing." }] }));
    expect(withCode(empty.errors, "TERM_DEFINED").map((e) => e.message).join("\n")).toContain("gives an empty id");
    const twice = runNew(pieceDraft({ text, terms: [ledger, { ...ledger, term: "Lab Ledger", definition: "Another book." }] }));
    expect(only(twice, "TERM_DEFINED", "learn.new.terms[1]").message).toContain('already the id of the new term at learn.new.terms[0]');
  });

  it("E6: a new term whose id is already in the glossary is TERM_DEFINED, unless a Learn piece of the issue's own date first defined it (a rerun)", () => {
    const plasma = { new: true as const, term: "plasma", definition: "A hot gas of charged particles." };
    const r = runNew(pieceDraft({ text: `${text} It is a plasma.`, terms: [plasma] }));
    expect(only(r, "TERM_DEFINED", "learn.new.terms[0]").message).toContain('whose id "plasma" is already in the glossary');
    // A term that a Learn piece defined on the issue's own date is the issue's rerun: its own entry is no clash.
    const rerun: StoredWorld = { ...world, glossary: world.glossary.map((t) => (t.id === "plasma" ? { ...t, first_date: SATURDAY, first_learn: world.learn![0]!.id } : t)) };
    const again = runNew(pieceDraft({ text: `${text} It is a plasma.`, terms: [plasma] }), { stored: storedOf(rerun), world: null });
    expect(withCode(again.errors, "TERM_DEFINED")).toEqual([]);
  });

  it("E9: a new term whose id the day file of the issue's own date defined is TERM_DEFINED, with the world or without it: it is no Learn piece's, so a rerun does not take it out", () => {
    const plasma = { new: true as const, term: "plasma", definition: "A hot gas of charged particles." };
    const byDayFile: StoredWorld = { ...world, glossary: world.glossary.map((t) => (t.id === "plasma" ? { ...t, first_date: SATURDAY, first_learn: null } : t)) };
    const draft = pieceDraft({ text: `${text} It is a plasma.`, terms: [plasma] });
    for (const w of [null, byDayFile]) {
      const r = runNew(draft, { stored: storedOf(byDayFile), world: w });
      expect(only(r, "TERM_DEFINED", "learn.new.terms[0]").message).toContain('whose id "plasma" is already in the glossary');
    }
  });

  it("E7: a glossary term the text uses is listed by its id and passes when the glossary holds it", () => {
    const r = runNew(pieceDraft({ text: `${text} It is a plasma.`, terms: [{ new: false, id: "plasma" }] }));
    expect(r.errors.map((e) => `${e.code} ${e.path}`)).toEqual([]);
  });

  it("E8: a glossary id is not judged against a glossary the run does not hold", () => {
    const r = runNew(pieceDraft({ terms: [{ new: false, id: "no-such-term" }] }), { stored: null, world: null });
    expect(r.errors.map((e) => e.message).join("\n")).not.toContain("which is no term of the glossary");
  });
});

describe("WORDS, SENTENCE_LENGTH and READING_LEVEL", () => {
  /** One sentence of n plain words: a capital, n - 1 lower-case words and a full stop (a sentence ends only before a capital). */
  const words = (n: number): string => `Word ${Array.from({ length: n - 1 }, () => "word").join(" ")}.`;
  /** Sentences of eight plain words, `n` of them: long in total, short each. */
  const sentences = (n: number): string => Array.from({ length: n }, () => "The lab ran one more plain test today.").join(" ");

  it("W1: each field has its own cap: the week 150, a development 70, the trend note 120, a didn't-hold entry 40", () => {
    const week = draftOf();
    week.week = sentences(25);
    expect(only(run(week), "WORDS", "week").message).toContain("The issue's week has 200 words; the limit is 150");
    const development = draftOf();
    development.developments[0]!.text = [words(24), words(24), words(24)].join(" ");
    expect(only(run(development), "WORDS", "developments[0].text").message).toContain("A development's text has 72 words; the limit is 70");
    const trend = draftOf();
    trend.trend.text = sentences(17);
    expect(only(run(trend), "WORDS", "trend.text").message).toContain("The trend note has 136 words; the limit is 120");
    const hold = draftOf();
    hold.didnt_hold[0]!.text = sentences(7);
    expect(only(run(hold), "WORDS", "didnt_hold[0].text").message).toContain("A didn't-hold entry has 56 words; the limit is 40");
  });

  it("W2: a development has 2 or 3 sentences, and the week is one paragraph", () => {
    const one = draftOf();
    one.developments[0]!.text = "One short sentence only.";
    expect(only(run(one), "WORDS", "developments[0].text").message).toContain("1 sentence; the budget is 2 or 3. Add a sentence.");
    const four = draftOf();
    four.developments[0]!.text = "One short one. Two short ones. Three short ones. Four short ones.";
    // The message says how to cut: the first Kobol rehearsal of R3 saw a repair join two sentences to fix this and trade it for SENTENCE_LENGTH.
    expect(only(run(four), "WORDS", "developments[0].text").message).toContain(
      "4 sentences; the budget is 2 or 3. Drop at least 1 sentence the point can do without; do not join two sentences, since each has at most 24 words.",
    );
    const paragraphs = draftOf();
    paragraphs.week = `${paragraphs.week}\n\nA second paragraph.`;
    expect(only(run(paragraphs), "WORDS", "week").message).toContain("one paragraph");
  });

  it("W2b: a long sentence in a development already at 3 sentences is told to cut, not split (a split would trade SENTENCE_LENGTH for WORDS); one at 2 may split", () => {
    const long = `Plain ${"plain ".repeat(24)}words.`; // 26 words
    const three = draftOf();
    three.developments[0]!.text = `${long} Two short ones. Three short ones.`;
    const atCeiling = only(run(three), "SENTENCE_LENGTH", "developments[0].text").message;
    expect(atCeiling).toMatch(/has a sentence of 26 words/);
    expect(atCeiling).toContain("Cut at least 2; the development already has 3 sentences, so do not split it.");
    expect(atCeiling).not.toContain("Split it in two");
    const two = draftOf();
    two.developments[0]!.text = `${long} Two short ones.`;
    expect(only(run(two), "SENTENCE_LENGTH", "developments[0].text").message).toContain("Split it in two, or cut at least 2.");
  });

  it("W3: a Learn text has its range: a concept 200 to 300 words, and a short one fails", () => {
    const short = only(runNew(pieceDraft({ text: conceptText(5) })), "WORDS", "learn.new.text");
    expect(short.message).toContain("The concept text has 62 words; the budget is 200 to 300");
    const long = only(runNew(pieceDraft({ text: conceptText(40) })), "WORDS", "learn.new.text");
    expect(long.message).toContain("the budget is 200 to 300");
    const discovery = only(runNew(pieceDraft({ kind: "discovery", based_on: ["math-2026-0153"], text: conceptText(20) })), "WORDS", "learn.new.text");
    expect(discovery.message).toContain("the budget is 400 to 500");
  });

  it("W4: a new term's definition has at most 40 words and a Learn title at most 12, each at its own place", () => {
    const text = `${conceptText(20)} A notebook is a lab ledger.`;
    const definition = `${Array.from({ length: 12 }, () => "A plain short thing is here.").join(" ")}`;
    const r = runNew(pieceDraft({ text, terms: [{ new: true, term: "lab ledger", definition }] }));
    expect(withCode(r.errors, "WORDS").map((e) => e.path)).toEqual(["learn.new.terms[0].definition"]);
    const title = runNew(pieceDraft({ title: "A B C D E F G H I J K L M" }));
    expect(withCode(title.errors, "WORDS").map((e) => e.path)).toEqual(["learn.new.title"]);
  });

  it("W5: the page total counts the week, developments, trend note and entries: more than the 1,000 words of the target is a warning, never an error", () => {
    // Twelve developments of 69 words, a week of 144, a trend note of 120 and an entry of 40: each within its own cap, 1,132 words in all.
    const prefixes: [string, IssueContext["findings"][number]["field"]][] = [
      ["bio", "biology"], ["chem", "chemistry"], ["phys", "physics"], ["earth", "earth"], ["soc", "social"], ["hum", "humanities"], ["math", "mathematics"], ["bio", "biology"],
    ];
    const extra = prefixes.map(([prefix, field], i) => cloneFinding(`${prefix}-2026-09${String(i + 1).padStart(2, "0")}`, field, "notable"));
    const wide = { ...context, findings: [...context.findings, ...extra] };
    const plain = [words(23), words(23), words(23)].join(" ");
    const d = draftOf();
    d.week = sentences(18);
    d.developments = [...d.developments, ...extra.map((f) => ({ finding_id: f.id, text: plain }))].map((x) => ({ ...x, text: plain }));
    d.trend.text = sentences(15);
    d.didnt_hold[0]!.text = sentences(5);
    const r = run(d, { context: wide, world: null, stored: null });
    expect(withCode(r.errors, "WORDS"), shownErrors(r.errors)).toEqual([]);
    const total = withCode(r.warnings, "WORDS");
    expect(total, shownErrors(r.issues)).toHaveLength(1);
    expect(total[0]!.message).toContain("the target is 1000");
    expect(total[0]!.hint).toMatch(/soft/);
    // A shorter page has no warning.
    const short = run(draftOf());
    expect(withCode(short.issues, "WORDS")).toEqual([]);
  });

  it("W6: SENTENCE_LENGTH: a sentence of more than 24 words fails at the string, in a development, the week, the trend note and a didn't-hold entry", () => {
    const long = "This sentence runs on with plain words for far too long because it never stops and keeps on adding more words until the limit is passed.";
    const d = draftOf();
    d.developments[0]!.text = `${long} Another one.`;
    const e = only(run(d), "SENTENCE_LENGTH", "developments[0].text");
    expect(e.message).toContain("the limit is 24");
    const week = draftOf();
    week.week = `${long} ${week.week}`;
    expect(only(run(week), "SENTENCE_LENGTH", "week").path).toBe("week");
  });

  it("W7: READING_LEVEL: a hard text fails at the limit, a harder-than-target development is a warning only", () => {
    const hard = pieceDraft({ text: Array.from({ length: 20 }, () => "Epistemological considerations notwithstanding, institutional documentation necessitates comprehensive chronological inscription methodologies.").join(" ") });
    const e = withCode(runNew(hard).errors, "READING_LEVEL");
    expect(e.map((x) => x.path)).toEqual(["learn.new.text"]);
    expect(e[0]!.message).toContain("the limit is 14");
    // Between the target (12) and the limit (14) the draft is accepted with a warning at the string.
    const d = draftOf();
    d.developments[0]!.text = "Tidewater Climate Lab's AI model predicts where a storm will reach land two days earlier than current forecasts. A journal published the paper after peer review. Forecasters may evaluate the model operationally during the upcoming hurricane season.";
    const r = run(d);
    expect(r.errors, shownErrors(r.errors)).toEqual([]);
    expect(r.ok).toBe(true);
    const soft = withCode(r.warnings, "READING_LEVEL");
    expect(soft.map((x) => x.path)).toEqual(["developments[0].text"]);
    expect(soft[0]!.message).toContain("the target is 12");
  });
});

describe("HYPE_WORDS, NO_EM_DASH and the safety lists", () => {
  it("H1: a hype word in the week, a development, the trend note or a didn't-hold entry is HYPE_WORDS at its place", () => {
    const week = draftOf();
    week.week = `This week was a breakthrough week. ${week.week}`;
    expect(only(run(week), "HYPE_WORDS", "week").message).toContain('"breakthrough"');
    const dev = draftOf();
    dev.developments[2]!.text = "A revolutionary system ran the tests for a week. The lab reported the doubling for one laser only.";
    expect(only(run(dev), "HYPE_WORDS", "developments[2].text").message).toContain('"revolutionary"');
    const hold = draftOf();
    hold.didnt_hold[0]!.text = "The stunning study now carries an expression of concern from its journal.";
    expect(only(run(hold), "HYPE_WORDS", "didnt_hold[0].text").message).toContain('"stunning"');
    const trend = draftOf();
    trend.trend.text = `${TREND_TEXT} A game-changing rise.`;
    expect(only(run(trend), "HYPE_WORDS", "trend.text").message).toContain('"game-changing"');
  });

  it("H2: a Landmark finding's development may say breakthrough, a finding that is not a Landmark may not", () => {
    const landmark = cloneFinding("chem-2026-0137", "chemistry", "landmark");
    const wide = { ...context, findings: [landmark, ...context.findings] };
    const text = "A breakthrough in the study of lab ledgers appeared. It was published after peer review.";
    const d = draftOf();
    d.developments.unshift({ finding_id: "chem-2026-0137", text });
    expect(withCode(run(d, { context: wide, world: null }).errors, "HYPE_WORDS")).toEqual([]);
    const plain = draftOf();
    plain.developments[0]!.text = text;
    expect(only(run(plain), "HYPE_WORDS", "developments[0].text").message).toContain('"breakthrough"');
  });

  it("H3: NO_EM_DASH: an em dash or an en dash in a string is NO_EM_DASH at its place, with the text near it", () => {
    const d = draftOf();
    d.developments[2]!.text = `An AI system ran the tests ${EM_DASH} for a week. The lab reported the doubling for one laser only. A journal published the paper.`;
    const e = only(run(d), "NO_EM_DASH", "developments[2].text");
    expect(e.message).toContain("1 em dash (U+2014)");
    // An en dash is allowed between two digits, as in a range, and nowhere else.
    const en = draftOf();
    en.trend.text = `${TREND_TEXT} The lab${String.fromCharCode(0x2013)}journal link held.`;
    expect(only(run(en), "NO_EM_DASH", "trend.text").message).toContain("1 en dash (U+2013) outside a range of digits");
    const range = draftOf();
    range.trend.text = `${TREND_TEXT} Weeks 3${String.fromCharCode(0x2013)}9 differ.`;
    expect(withCode(run(range).errors, "NO_EM_DASH")).toEqual([]);
  });

  it("H4: DUAL_USE: a run of nucleotide letters in a development is DUAL_USE, and the message never prints it", () => {
    const d = draftOf();
    d.developments[0]!.text = `${d.developments[0]!.text.replace(/\.[^.]*$/, ".")} ACGTACGTACGTACGTACGT.`;
    const r = run(d);
    const dual = withCode(r.errors, "DUAL_USE");
    expect(dual.map((e) => e.path)).toEqual(["developments[0].text"]);
    expect(dual[0]!.message).toContain("nucleotide sequence of 20 letters");
    expect(dual[0]!.message).not.toContain("ACGTACGT");
  });

  it("H5: SECRET_LIKE: a key-shaped string in the week is SECRET_LIKE, and the message never prints it", () => {
    const key = ["sk", "-", "UTSAMPLE".repeat(3)].join("");
    const d = draftOf();
    d.week = `${d.week} Token ${key}.`;
    const e = only(run(d), "SECRET_LIKE", "week");
    expect(e.message).toContain("sk- secret key");
    expect(e.message).not.toContain(key);
  });

  it("H6: CANARY: the canary token anywhere in a string is CANARY, in any case, and the message never prints it", () => {
    for (const token of [CANARY_TOKEN, CANARY_TOKEN.toLowerCase()]) {
      const d = draftOf();
      d.developments[1]!.text = `${d.developments[1]!.text} ${token}`;
      const e = withCode(run(d).errors, "CANARY");
      expect(e.map((x) => x.path), token).toEqual(["developments[1].text"]);
      expect(e[0]!.message).not.toContain(token);
    }
  });

  it("H7: BLOCKED_HOST: a paste site's address in a string is BLOCKED_HOST at its place", () => {
    const d = draftOf();
    d.week = `${d.week} See https://pastebin.com/abc123 now.`;
    expect(only(run(d), "BLOCKED_HOST", "week").message).toContain("pastebin.com");
  });

  it("H8: the safety lists read the new piece and its terms too", () => {
    const text = `${conceptText(20)} A notebook is a lab ledger.`;
    const piece = pieceDraft({ text: `${text} ACGTACGTACGTACGTACGT.`, terms: [{ new: true, term: "lab ledger", definition: `A book of lab notes ${CANARY_TOKEN}.` }] });
    const r = runNew(piece);
    expect(codesOf(r.errors)).toEqual(["CANARY", "DUAL_USE"]);
    expect(withCode(r.errors, "DUAL_USE")[0]!.path).toBe("learn.new.text");
    expect(withCode(r.errors, "CANARY")[0]!.path).toBe("learn.new.terms[0].definition");
  });
});

describe("NUMBER_SOURCED", () => {
  const phys = () => context.findings.find((f) => f.id === "phys-2026-0157")!.sources[0]!.url;
  /** The sample draft with the second sentence of the laser development giving a figure that no page shows. */
  const withGain = (): DraftIssue => {
    const d = draftOf();
    d.developments[2]!.text = "An AI system ran a laser lab's tests for a week and doubled the output of one tiny laser. The lab reported a 37% gain for that one laser. A journal published the paper after peer review.";
    return d;
  };

  it("U1: a number in a development must be in the fetched text of one of its finding's sources, or a quotable figure", () => {
    const d = withGain();
    const e = only(run(d), "NUMBER_SOURCED", "developments[2].text");
    expect(e.message).toContain("37%");
    expect(e.message).toContain("phys-2026-0157 s1");
    const sourced = evidenceWithText(evidence, { [phys()]: "The lab reported a 37% gain in output." });
    expect(run(d, { evidence: sourced }).ok).toBe(true);
    // A source of another finding is not this development's source.
    const other = evidenceWithText(evidence, { [context.findings.find((f) => f.id === "earth-2026-0156")!.sources[0]!.url]: "A 37% gain." });
    expect(only(run(d, { evidence: other }), "NUMBER_SOURCED", "developments[2].text").message).toContain("37%");
  });

  it("U2: the week is held to the sources of every finding the issue ranks, and a figure no source shows fails at week", () => {
    const d = draftOf();
    d.week = `${d.week} Output rose 37%.`;
    only(run(d), "NUMBER_SOURCED", "week");
    const anywhere = evidenceWithText(evidence, { [phys()]: "A 37% rise." });
    expect(run(d, { evidence: anywhere }).ok).toBe(true);
  });

  it("U7: the week is held to the sources of the ladder's findings too, a climb that is no development included, and to no other finding's", () => {
    const d = draftOf();
    d.developments = d.developments.filter((x) => x.finding_id !== "math-2026-0153");
    d.week = `${d.week} Output rose 37%.`;
    expect(context.ladder.map((m) => m.finding_id)).toContain("math-2026-0153");
    const math = context.findings.find((f) => f.id === "math-2026-0153")!.sources.map((s) => s.url);
    expect(run(d, { evidence: evidenceWithText(evidence, { [math[0]!]: "A 37% rise." }) }).ok).toBe(true);
    // A finding that is neither a development nor in the ladder (a waiting claim) is no source of the week.
    const waiting = world.findings.find((f) => f.id === "math-2026-0151")!.sources[0]!.url;
    only(run(d, { evidence: evidenceWithText(evidence, { [waiting]: "A 37% rise." }) }), "NUMBER_SOURCED", "week");
  });

  it("U3: the trend note is held to the quotable figures alone: the context's, and the metrics file's, and a source's page does not help", () => {
    const d = draftOf();
    d.trend.text = TREND_TEXT.replace("6.7%", "6.8%");
    const e = only(run(d), "NUMBER_SOURCED", "trend.text");
    expect(e.message).toContain("6.8%");
    const page = evidenceWithText(evidence, { [phys()]: "A 6.8% share." });
    only(run(d, { evidence: page }), "NUMBER_SOURCED", "trend.text");
    // The metrics file's quotable figures count when the context's list is short, and the context's count when no metrics file is given.
    const bare = { ...context, trend: { ...context.trend, quotable: {} } };
    expect(run(draftOf(), { context: bare }).ok).toBe(true);
    only(run(draftOf(), { context: bare, metrics: null }), "NUMBER_SOURCED", "trend.text");
    expect(run(draftOf(), { metrics: null }).ok).toBe(true);
  });

  it("U4: a didn't-hold entry is held to its finding's sources", () => {
    const d = draftOf();
    d.didnt_hold[0]!.text = `${d.didnt_hold[0]!.text} It dropped 12%.`;
    only(run(d), "NUMBER_SOURCED", "didnt_hold[0].text");
    const soc = context.findings.find((f) => f.id === "soc-2026-0155")!.sources[0]!.url;
    expect(run(d, { evidence: evidenceWithText(evidence, { [soc]: "It dropped 12% in the second wave." }) }).ok).toBe(true);
  });

  it("U5: a new Learn piece is held to its own sources and its based_on findings' sources", () => {
    const text = `${conceptText(20)} It helped 12% of labs.`;
    const piece = pieceDraft({ text, based_on: ["math-2026-0153"] });
    expect(only(runNew(piece), "NUMBER_SOURCED", "learn.new.text").message).toContain("12%");
    expect(runNew(piece, { evidence: evidenceWithText(newPieceEvidence, { [NEW_URL]: "It helped 12% of labs." }) }).ok).toBe(true);
    const erdos = newPieceContext.findings.find((f) => f.id === "math-2026-0153")!.sources[1]!.url;
    expect(runNew(piece, { evidence: evidenceWithText(newPieceEvidence, { [erdos]: "It helped 12% of labs." }) }).ok).toBe(true);
  });

  it("U6: without evidence the check does not run and the run says so once, as a warning", () => {
    const d = withGain();
    for (const none of [null, undefined]) {
      const r = run(d, { evidence: none });
      expect(r.ok).toBe(true);
      expect(r.errors).toEqual([]);
      expect(r.warnings.map((w) => `${w.code} ${w.path}`)).toEqual(["INPUT_MISSING (evidence)"]);
      expect(r.warnings[0]!.message).toContain("SOURCE_SEEN, NUMBER_SOURCED");
      expect(r.warnings[0]!.message).toContain("PRIMARY_ONLY");
    }
  });
});

describe("the in-memory published check", () => {
  it("M1: it builds the issue with the stored world, replacing an issue of the same date, and stamps what the caller gives", () => {
    run(draftOf());
    expect(applySpy).toHaveBeenCalledTimes(1);
    const input = applySpy.mock.calls[0]![0];
    expect(input.force).toBe(true);
    expect(input.date).toBe(SATURDAY);
    expect(input.publishedAt).toBe(draftOf().generated_at);
    expect(input.runId).toBe("20261031-000000");
    expect(input.codeCommit).toBe("0".repeat(40));
    expect(input.world).toBe(world);
    expect(input.evidence).toBe(evidence);
    applySpy.mockClear();
    const publish = { publishedAt: "2026-10-31T04:08:00+08:00", runId: "20261031-031500", codeCommit: "ab".repeat(20), snapshots: {} };
    run(draftOf(), { publish });
    const given = applySpy.mock.calls[0]![0];
    expect([given.publishedAt, given.runId, given.codeCommit]).toEqual([publish.publishedAt, publish.runId, publish.codeCommit]);
  });

  it("M2: it is not run without the world, and not when the door fails", () => {
    run(draftOf(), { world: null });
    run(draftOf(), { world: undefined });
    run({ ...draftOf(), week: 3 });
    expect(applySpy).not.toHaveBeenCalled();
  });

  it("M3: a stored-record verdict on the issue, the piece or its terms is reported at the draft's place, once", () => {
    const at = (path: string) => `issues/${SATURDAY}.json: ${path}`;
    const err = (code: string, path: string, message: string, hint: string | null = null) => ({ code, path, message, severity: "error" as const, hint });
    const pieceFile = "learn/what-a-lab-notebook-is.json";
    applySpy.mockImplementation(() => {
      throw new ApplyError("STORED_INVALID", "the issue fails", [
        err("XREF", at("developments[1].finding_id"), "xref one"),
        err("WORDS", at("week.en"), "words on the week", "cut it"),
        err("WORDS", `${pieceFile}: text.en`, "words on the piece"),
        err("WORDS", "glossary.json: terms[2].en.definition", "words on a term"),
        err("WORDS", "briefs/2026-10-30.json: lead[0].text.en", "a brief is not the draft's"),
        { ...err("XREF", at("trend.text.en"), "only a warning"), severity: "warning" as const },
        err("XREF", at("trend.text.en"), "xref on the trend"),
        err("XREF", at("trend.text.en"), "the same code twice at one place"),
      ]);
    });
    const text = `${conceptText(20)} A notebook is a lab ledger.`;
    // The verdicts are made up (no real rule gives an XREF on a draft), so this run is left out of the codes Z1 counts.
    const r = runNew(pieceDraft({ text, terms: [{ new: true, term: "lab ledger", definition: "A book where a lab writes down what it did each day." }] }), {}, false);
    const stored = r.errors.map((e) => `${e.code} ${e.path}`);
    expect(stored).toEqual(expect.arrayContaining([
      "XREF developments[1].finding_id", "WORDS week", "WORDS learn.new.text", "WORDS learn.new.terms", "XREF trend.text",
    ]));
    expect(stored.filter((s) => s === "XREF trend.text")).toHaveLength(1);
    expect(stored.some((s) => s.includes("briefs/"))).toBe(false);
    expect(r.errors.find((e) => e.path === "week")!.hint).toBe("cut it");
    expect(r.errors.find((e) => e.path === "developments[1].finding_id")!.hint).toMatch(/Found when the issue was built/);
    expect(r.ok).toBe(false);
    // A glossary verdict has no place in a draft that defines no new term.
    const plain = runNew(pieceDraft(), {}, false);
    expect(plain.errors.map((e) => e.path)).not.toContain("learn.new.terms");
  });

  it("M4: a verdict the draft's own rules already gave at that place is not given twice", () => {
    applySpy.mockImplementation((input) => {
      throw new ApplyError("STORED_INVALID", "the issue fails", [{
        code: "HYPE_WORDS", path: `issues/${input.date}.json: week.en`, message: "the stored rule says it again", severity: "error", hint: null,
      }]);
    });
    const d = draftOf();
    d.week = `This week was a breakthrough week. ${d.week}`;
    const r = run(d);
    expect(withCode(r.errors, "HYPE_WORDS")).toHaveLength(1);
    expect(withCode(r.errors, "HYPE_WORDS")[0]!.message).not.toContain("says it again");
  });

  it("M5: a glossary verdict is left out when a term of the draft already has that code", () => {
    applySpy.mockImplementation(() => {
      throw new ApplyError("STORED_INVALID", "the terms fail", [{ code: "WORDS", path: "glossary.json: terms[2].en.definition", message: "words on a term", severity: "error", hint: null }]);
    });
    const text = `${conceptText(20)} A notebook is a lab ledger.`;
    const long = Array.from({ length: 12 }, () => "A plain short thing is here.").join(" ");
    const r = runNew(pieceDraft({ text, terms: [{ new: true, term: "lab ledger", definition: long }] }));
    expect(withCode(r.errors, "WORDS").map((e) => e.path)).toEqual(["learn.new.terms[0].definition"]);
    const clean = runNew(pieceDraft({ text, terms: [{ new: true, term: "lab ledger", definition: "A book of notes." }] }));
    expect(withCode(clean.errors, "WORDS").map((e) => e.path)).toEqual(["learn.new.terms"]);
  });

  it("M6: a build that fails for a reason that is not a verdict of the rules is one RULE_ERROR, and only when nothing else was found", () => {
    applySpy.mockImplementation(() => {
      throw new ApplyError("NO_DAY", "no day file or brief is stored for 2026-10-31");
    });
    const e = only(run(draftOf()), "RULE_ERROR", "(engine)");
    expect(e.message).toContain("could not be built in memory");
    expect(e.message).toContain("NO_DAY");
    expect(e.hint).toMatch(/fault in the validator's inputs/);
    const bad = draftOf();
    bad.didnt_hold = [];
    expect(codesOf(run(bad).errors)).toEqual(["ISSUE_SECTIONS"]);
  });

  it("M7: a build that does not parse is SCHEMA at (publish), and only when nothing else was found", () => {
    applySpy.mockImplementation(() => {
      throw new ApplyError("SCHEMA", "the issue does not parse: week is too long");
    });
    const e = only(run(draftOf()), "SCHEMA", "(publish)");
    expect(e.message).toContain("week is too long");
    expect(e.hint).toMatch(/does not parse as a stored issue/);
  });

  it("M8: an error that is no ApplyError is the validator's RULE_ERROR, with the draft left whole", () => {
    applySpy.mockImplementation(() => {
      throw new TypeError("boom");
    });
    const r = run(draftOf());
    const e = only(r, "RULE_ERROR", "(engine)");
    expect(e.message).toContain("boom");
    expect(r.draft).not.toBeNull();
  });

  it("M9: the real build refuses an issue a stored correction names, which is the world's condition and reads as a RULE_ERROR", () => {
    const corrected = applyWorldOfFolder("fixtures/site-content");
    const e = only(run(draftOf(), { world: corrected }), "RULE_ERROR", "(engine)");
    expect(e.message).toContain("ISSUE_CORRECTED");
  });

  it("M10: the real build refuses a world with no day file for the date", () => {
    const noDay = { ...world, briefs: world.briefs.filter((b) => b.date !== SATURDAY) };
    expect(only(run(draftOf(), { world: noDay }), "RULE_ERROR", "(engine)").message).toContain("NO_DAY");
  });

  it("M11: a new piece is built with its terms in the world, and the world is not changed", () => {
    const before = JSON.stringify(world);
    const text = `${conceptText(20)} A notebook is a lab ledger.`;
    const r = runNew(pieceDraft({ text, terms: [{ new: true, term: "lab ledger", definition: "A book where a lab writes down what it did each day." }] }));
    expect(r.errors).toEqual([]);
    expect(applySpy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(world)).toBe(before);
  });
});

describe("INPUT_MISSING, RULE_ERROR and the inputs", () => {
  it("I1: a run with no metrics file and no stored findings still judges what it can", () => {
    const r = run(draftOf(), { metrics: null, stored: null, world: null });
    expect(r.errors).toEqual([]);
    const r2 = run(draftOf(), { metrics: undefined, stored: null });
    expect(r2.ok).toBe(true);
  });

  it("I2: an input the validator cannot read is one RULE_ERROR, not a thrown error and not a verdict on the draft", () => {
    const broken = { ...context, learn: undefined } as unknown as IssueContext;
    const r = run(draftOf(), { context: broken });
    expect(r.ok).toBe(false);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]!.code).toBe("RULE_ERROR");
    expect(r.errors[0]!.path).toBe("(engine)");
    expect(r.errors[0]!.message).toContain("could not read its inputs");
    expect(r.draft).not.toBeNull();
  });

  it("I3: the results are sorted as the stored-record run sorts them, and the same inputs give the same result", () => {
    const d = draftOf();
    d.developments.reverse();
    d.week = `This week was a breakthrough week. ${d.week}`;
    d.didnt_hold = [];
    const a = run(d);
    const b = run(structuredClone(d));
    expect(a.issues).toEqual(b.issues);
    expect(a.issues.length).toBeGreaterThanOrEqual(3);
    const severity = a.issues.map((i) => i.severity);
    expect(severity.indexOf("warning") === -1 || severity.lastIndexOf("error") < severity.indexOf("warning")).toBe(true);
  });

  it("I4: errors and warnings partition the issues, and ok is true exactly when there is no error", () => {
    const r = run(draftOf(), { evidence: null });
    expect(r.issues).toHaveLength(r.errors.length + r.warnings.length);
    expect(r.ok).toBe(r.errors.length === 0);
  });

  it("I5: a message and a path never print an em dash and a code is one of the table's", () => {
    const d = draftOf();
    d.week = `This week was a breakthrough week. ${d.week}`;
    d.didnt_hold = [];
    const r = run(d);
    for (const i of r.issues) expect(`${i.path} ${i.message} ${i.hint ?? ""}`).not.toContain(EM_DASH);
  });
});

describe("issueCitedUrls()", () => {
  const urlsOf = (id: string) => context.findings.find((f) => f.id === id)!.sources.map((s) => s.url);

  it("X1: lists the sources of each development's finding in the draft's order, then the didn't-hold findings', each address once", () => {
    const urls = issueCitedUrls(draftOf(), context, storedOf());
    expect(urls).toEqual([
      ...urlsOf("earth-2026-0156"), ...urlsOf("math-2026-0153"), ...urlsOf("phys-2026-0157"), ...urlsOf("soc-2026-0155"),
    ]);
    expect(urls).toEqual([
      "https://www.nature.com/articles/nature-ut-sample-0156",
      "https://arxiv.org/abs/2610.99301",
      "https://www.erdosproblems.com/ut-sample-0301",
      "https://www.science.org/doi/10.1126/ut-sample.0157",
      "https://link.springer.com/article/10.1007/ut-sample-0156",
      "https://link.springer.com/article/10.1007/ut-sample-0157",
    ]);
  });

  it("X2: a new piece's based_on findings and its own sources come after, in the order the draft names them", () => {
    const piece = pieceDraft({ based_on: ["bio-2026-0143", "math-2026-0153"] });
    const urls = issueCitedUrls(piece, context, storedOf());
    const stored = (id: string) => world.findings.find((f) => f.id === id)!.sources.map((s) => s.url);
    const base = issueCitedUrls(draftOf(), context, storedOf());
    expect(urls.slice(0, base.length)).toEqual(base);
    expect(urls.slice(base.length)).toEqual([...stored("bio-2026-0143"), NEW_URL]);
  });

  it("X3: a finding only the stored records hold is read from them, and one nobody holds reads none", () => {
    const d = draftOf();
    d.developments.push({ finding_id: "bio-2026-0161", text: "A made-up thing happened. A second sentence." });
    const stored = world.findings.find((f) => f.id === "bio-2026-0161")!.sources.map((s) => s.url);
    const withStored = issueCitedUrls(d, context, storedOf());
    expect(withStored.slice(-stored.length)).toEqual(stored);
    const without = issueCitedUrls(d, context, null);
    expect(without).toEqual(issueCitedUrls(draftOf(), context, null));
    const nobody = draftOf();
    nobody.developments.push({ finding_id: "bio-2026-9999", text: "A made-up thing happened. A second sentence." });
    expect(issueCitedUrls(nobody, context, storedOf())).toEqual(issueCitedUrls(draftOf(), context, storedOf()));
  });

  it("X4: addresses that differ only as normalizeUrl() sees them are listed once, as first written", () => {
    const d = pieceDraft({ sources: [{ ...newConceptCard().sources[0]!, url: `${NEW_URL}#top` }] });
    const urls = issueCitedUrls(d, context, storedOf());
    expect(urls.filter((u) => normalizeUrl(u) === normalizeUrl(NEW_URL))).toHaveLength(1);
    const twice = pieceDraft({ sources: [newConceptCard().sources[0]!, { ...newConceptCard().sources[0]!, id: "l2", url: `${NEW_URL}/` }] });
    expect(issueCitedUrls(twice, context, storedOf()).filter((u) => normalizeUrl(u) === normalizeUrl(NEW_URL))).toEqual([NEW_URL]);
  });

  it("X5: a stored learn id has no sources of its own, and the list changes no input", () => {
    const before = JSON.stringify({ context, world });
    const d = draftOf();
    const urls = issueCitedUrls(d, context, storedOf());
    expect(urls.every((u) => u.startsWith("https://"))).toBe(true);
    expect(JSON.stringify({ context, world })).toBe(before);
  });
});

describe("issueCitedUrls() and the ladder", () => {
  it("X6: a finding of the ladder that is no development has its sources listed too, after the didn't-hold findings', since the week is held to them", () => {
    const d = draftOf();
    d.developments = d.developments.filter((x) => x.finding_id !== "math-2026-0153");
    const urls = issueCitedUrls(d, context, storedOf());
    const math = context.findings.find((f) => f.id === "math-2026-0153")!.sources.map((s) => s.url);
    for (const u of math) expect(urls).toContain(u);
    expect(urls.filter((u) => math.includes(u))).toEqual(math);
  });
});

describe("the codes an issue draft may give", () => {
  it("Z1: every code the cases above gave is in the table's issue scope, INPUT_MISSING and RULE_ERROR apart, and each code of that scope was given by some case", () => {
    const allowed = new Set([...issueDraftCodes(), "INPUT_MISSING", "RULE_ERROR"]);
    expect([...seen].filter((c) => !allowed.has(c)).sort()).toEqual([]);
    expect(issueDraftCodes().filter((c) => !seen.has(c))).toEqual([]);
  });

  it("Z2: the scope holds the issue's own codes and the shared string rules, and not the brief's", () => {
    const codes = issueDraftCodes();
    for (const code of [
      "SCHEMA", "DATE_MISMATCH", "REF_UNKNOWN", "SOURCE_IDS", "ISSUE_SECTIONS", "ISSUE_FIELD_CAP", "ISSUE_ORDER", "LEARN_BASIS", "PRIMARY_ONLY", "SOURCE_SEEN", "SOURCE_URL",
      "NUMBER_SOURCED", "WORDS", "SENTENCE_LENGTH", "HYPE_WORDS", "TERM_DEFINED", "READING_LEVEL", "NO_EM_DASH", "DUAL_USE", "SECRET_LIKE", "CANARY", "BLOCKED_HOST",
    ]) expect(codes, code).toContain(code);
    for (const code of ["FIELD_CAP", "COUNTS", "STORY_PICK", "DUPLICATE", "BREAKING", "XREF", "QUOTE_VERBATIM"]) expect(codes, code).not.toContain(code);
    expect(new Set(codes).size).toBe(codes.length);
  });
});
