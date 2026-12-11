// The day draft's entry point (SPEC §4.5 `DraftDay`, §4.12, §8.6): `validateDay()` parses a `DraftDay`, runs every rule that judges a draft on
// the views and the string inventory of a day (`buildDraftInput()`: `dayAsBrief()` and `dayDraftInventory()`), and never judges it by the
// four rules that belong to the old weekday formats (`OLD_FORMAT_ONLY`). The valid draft is built by `fixtures/src/day.ts` over the
// fixture world's weekday; each case changes one thing of it.
//
// New in R3; the weekday path (`validateDraft()`, the 368 named cases of tests/validate.test.ts) is untouched and is checked here only
// to stay what it was.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DAY_OPEN_CLAIM, dayContext, dayDraft, dayDraftInputs, openClaimOf } from "@/fixtures/src/day";
import { editionDraft } from "@/fixtures/src/drafts";
import { draftInputs as legacyInputs } from "@/fixtures/src/inputs";
import { EDITIONS, storedFinding } from "@/fixtures/src/world";
import { OLD_FORMAT_ONLY, RULES } from "@/lib/rules";
import { buildDraftInput, type DraftInputs } from "@/lib/rules/run";
import { contextFindingIds } from "@/lib/rules/shared";
import { dayDraftInventory, draftInventory } from "@/lib/rules/strings";
import type { Rule, ValidationIssue } from "@/lib/rules/types";
import { DraftBrief, DraftDay, dayAsBrief, isDraftDay } from "@/lib/schema/draft";
import { validateDay, validateDraft } from "@/lib/validate";

const REPO = path.resolve(__dirname, "..");
const codesOf = (issues: readonly ValidationIssue[]): string[] => issues.map((i) => i.code);
const ruleOf = (code: string): Rule => RULES.find((r) => r.codes.includes(code))!;

/** A day draft changed by `edit`, as plain JSON (so that a test may break the schema). */
function edited(edit: (draft: Record<string, any>) => void): Record<string, any> {
  const draft = structuredClone(dayDraft()) as Record<string, any>;
  edit(draft);
  return draft;
}

describe("validateDay(): the valid day draft", () => {
  it("passes with no error and no warning, and returns the draft as the DraftDay schema parses it", () => {
    const result = validateDay(dayDraft(), dayDraftInputs());
    expect(result).toMatchObject({ ok: true, errors: [], warnings: [], issues: [] });
    expect(result.draft).toEqual(DraftDay.parse(dayDraft()));
    expect(result.draft !== null && isDraftDay(result.draft)).toBe(true);
  });

  it("has the shape of a day: schema 2, items with no story, three new findings numbered from new-1, and no prose of the old formats", () => {
    const draft = dayDraft();
    expect(draft.schema_version).toBe(2);
    expect(draft.new_findings.map((f) => f.ref)).toEqual(["new-1", "new-2", "new-3"]);
    expect(draft.items).toEqual(["new-1", "new-2", "new-3", expect.stringMatching(/^[a-z]+-\d{4}-\d{4}$/)]);
    expect(draft.returning).toHaveLength(1);
    expect(draft.rung_changes).toHaveLength(1);
    expect(Object.keys(draft).sort()).toEqual(
      ["corrections", "date", "generated_at", "items", "new_findings", "report_decisions", "returning", "rung_changes", "schema_version", "sources"],
    );
  });

  it("reads the registry's rules by default, in draft mode, once each, and nothing else", () => {
    const seen: string[] = [];
    const watcher: Rule[] = RULES.filter((r) => r.scope.includes("draft")).map((r) => ({ ...r, check: (input) => { seen.push(r.codes[0]); return r.check(input); } }));
    expect(validateDay(dayDraft(), { ...dayDraftInputs(), rules: watcher }).issues).toEqual([]);
    expect(seen.length).toBeGreaterThan(30);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toContain("REF_UNKNOWN");
    expect(seen).toContain("COUNTS");
  });

  it("is a pure read: the draft and the inputs are not changed", () => {
    const draft = dayDraft();
    const inputs = dayDraftInputs();
    const before = JSON.stringify([draft, inputs.context, inputs.evidence, inputs.metrics, inputs.pack]);
    validateDay(draft, inputs);
    expect(JSON.stringify([draft, inputs.context, inputs.evidence, inputs.metrics, inputs.pack])).toBe(before);
  });
});

describe("validateDay(): the door", () => {
  it("fails a draft of schema_version 1, the old shape, on the literal, with SCHEMA issues alone and no draft", () => {
    const result = validateDay(editionDraft("weekday"), dayDraftInputs());
    expect(result.ok).toBe(false);
    expect(result.draft).toBeNull();
    expect(new Set(codesOf(result.issues))).toEqual(new Set(["SCHEMA"]));
    expect(result.issues.map((i) => i.path)).toContain("schema_version");
    // the old keys a day does not have are named too
    expect(result.issues.map((i) => i.message).join("\n")).toMatch(/Unknown key "lead"/);
  });
  it("names an old key in a version 2 draft as unknown, and a missing key as missing", () => {
    const lead = validateDay(edited((d) => { d.lead = []; }), dayDraftInputs());
    expect(lead.issues.map((i) => [i.code, i.path])).toEqual([["SCHEMA", "lead"]]);
    expect(lead.issues[0]!.message).toBe('Unknown key "lead"; remove it.');
    const missing = validateDay(edited((d) => { delete d.items; }), dayDraftInputs());
    expect(missing.issues.map((i) => [i.code, i.path])).toEqual([["SCHEMA", "items"]]);
    expect(missing.issues[0]!.message).toMatch(/^Missing key/);
  });
  it("turns an invisible character into a SCHEMA issue and runs no rule", () => {
    const result = validateDay(edited((d) => { d.returning[0].update += "​"; }), dayDraftInputs());
    expect(result.draft).toBeNull();
    expect(result.issues.map((i) => [i.code, i.path])).toEqual([["SCHEMA", "returning[0].update"]]);
  });
  it("reports one RULE_ERROR, and judges nothing, when it is given a context that is not a filing context", () => {
    const inputs = { ...dayDraftInputs(), context: legacyInputs("weekday").context } as unknown as Parameters<typeof validateDay>[1];
    const result = validateDay(dayDraft(), inputs);
    expect(result.draft).toBeNull();
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => [i.code, i.path])).toEqual([["RULE_ERROR", "(engine)"]]);
    expect(result.issues[0]!.message).toMatch(/filing context/);
  });
  it("reports the same one RULE_ERROR, and does not throw, for a context that is missing or has no format", () => {
    for (const context of [undefined, null, {}]) {
      const inputs = { ...dayDraftInputs(), context } as unknown as Parameters<typeof validateDay>[1];
      const result = validateDay(dayDraft(), inputs);
      expect(result.draft).toBeNull();
      expect(result.issues.map((i) => [i.code, i.path])).toEqual([["RULE_ERROR", "(engine)"]]);
      expect(result.issues[0]!.message).toMatch(/filing context/);
    }
  });
  it("turns a rule that throws into one RULE_ERROR and keeps the parsed draft", () => {
    const boom: Rule = { codes: ["COUNTS"], severity: "error", scope: ["draft"], needs: [], uses: [], check: () => { throw new Error("broken"); } };
    const result = validateDay(dayDraft(), { ...dayDraftInputs(), rules: [boom] });
    expect(result.issues.map((i) => [i.code, i.path])).toEqual([["RULE_ERROR", "(rule COUNTS)"]]);
    expect(result.draft).not.toBeNull();
  });
});

describe("isDraftDay() and dayAsBrief()", () => {
  it("tells a day draft from a weekday draft by schema_version, and narrows the type", () => {
    const day = dayDraft();
    const weekday = editionDraft("weekday");
    expect(isDraftDay(day)).toBe(true);
    expect(isDraftDay(weekday)).toBe(false);
    const both: (DraftBrief | DraftDay)[] = [day, weekday];
    expect(both.filter(isDraftDay)).toEqual([day]);
  });
  it("lifts a day draft to a DraftBrief with the keys a day lacks empty, and every other key as it was", () => {
    const day = dayDraft();
    const before = structuredClone(day);
    const brief = dayAsBrief(day);
    expect(day).toEqual(before);
    expect(brief).toMatchObject({ schema_version: 1, lead: [], story: null, ideas: [], also: [], deep_dive: null, review: null });
    expect(brief.items).toEqual(day.items);
    expect(brief.new_findings).toEqual(day.new_findings);
    expect(brief.returning).toEqual(day.returning);
    expect(brief.rung_changes).toEqual(day.rung_changes);
    expect(brief.corrections).toEqual(day.corrections);
    expect(brief.report_decisions).toEqual(day.report_decisions);
    expect(brief.sources).toEqual(day.sources);
    expect(brief.date).toBe(day.date);
    expect(brief.generated_at).toBe(day.generated_at);
  });
  it("lifts to a value the DraftBrief schema accepts, so a view built on it is never an invalid record", () => {
    expect(DraftBrief.safeParse(dayAsBrief(dayDraft())).success).toBe(true);
  });
});

describe("buildDraftInput() on a day draft", () => {
  const input = () => buildDraftInput(dayDraft(), dayDraftInputs());
  it("is a day: the format and the edition kind are day, and the draft side holds the lift", () => {
    const built = input();
    expect(built.format).toBe("day");
    expect(built.edition).toBe("day");
    expect(built.mode).toBe("draft");
    expect(built.draft.brief).toEqual(dayAsBrief(dayDraft()));
    expect(built.draft.context.format).toBe("day");
  });
  it("reads the day's own string inventory, and a weekday draft still its own", () => {
    expect(input().inventory).toEqual(dayDraftInventory(dayDraft()));
    expect(input().inventory.unclassified).toEqual([]);
    expect(buildDraftInput(editionDraft("weekday"), legacyInputs("weekday")).inventory).toEqual(draftInventory(editionDraft("weekday")));
  });
  it("gives every new finding the depth item, since a day has no story", () => {
    const fresh = input().views.findings.filter((f) => f.origin === "new");
    expect(fresh).toHaveLength(3);
    expect(fresh.map((f) => f.depth)).toEqual(["item", "item", "item"]);
    expect(input().views.brief.story).toBeNull();
    expect(input().views.brief.lead).toEqual([]);
  });
});

describe("validateDay(): the four rules of the old formats report nothing", () => {
  it("names them: FORMAT_SECTIONS, WEEK_AGAINST, FIELD_CAP and STORY_PICK", () => {
    expect([...OLD_FORMAT_ONLY].sort()).toEqual(["FIELD_CAP", "FORMAT_SECTIONS", "STORY_PICK", "WEEK_AGAINST"]);
  });

  /** Each old-format code, with an old-format draft and its inputs that make the rule report it. */
  const read = (file: string): unknown => JSON.parse(fs.readFileSync(path.join(REPO, "fixtures/drafts", file), "utf8"));
  const monday = (): { draft: DraftBrief; inputs: DraftInputs } => {
    const draft = structuredClone(editionDraft("monday"));
    // the week has a setback and a fall; leaving them out of strongest_against is WEEK_AGAINST's fault
    draft.review!.strongest_against.finding_ids = [];
    return { draft, inputs: legacyInputs("monday") };
  };
  const CASES: { code: string; make: () => { draft: DraftBrief; inputs: DraftInputs } }[] = [
    { code: "FIELD_CAP", make: () => ({ draft: DraftBrief.parse(read("invalid--FIELD_CAP.json")), inputs: legacyInputs("weekday") }) },
    { code: "STORY_PICK", make: () => ({ draft: DraftBrief.parse(read("invalid--STORY_PICK.json")), inputs: legacyInputs("weekday") }) },
    { code: "FORMAT_SECTIONS", make: () => ({ draft: DraftBrief.parse(read("invalid--FORMAT_SECTIONS.json")), inputs: legacyInputs("weekday") }) },
    { code: "WEEK_AGAINST", make: monday },
  ];

  it.each(CASES)("$code reports on an old-format input and is silent on the very same input read as a day", ({ code, make }) => {
    const { draft, inputs } = make();
    const old = buildDraftInput(draft, inputs);
    const rule = ruleOf(code);
    expect(codesOf(rule.check(old)), `${code} fires on the old format`).toContain(code);
    const asDay = { ...old, format: "day", edition: "day" } as typeof old;
    expect(rule.check(asDay), `${code} is silent on a day`).toEqual([]);
  });

  it("a day draft with every finding of one field, more than two items, and no story is still passing", () => {
    const inputs = dayDraftInputs();
    const draft = edited((d) => {
      for (const f of d.new_findings) { f.field = "biology"; f.subfield = "proteins"; }
    });
    const result = validateDay(draft, inputs);
    expect(codesOf(result.issues)).not.toContain("FIELD_CAP");
    expect(codesOf(result.issues)).not.toContain("FORMAT_SECTIONS");
    expect(codesOf(result.issues)).not.toContain("STORY_PICK");
    expect(codesOf(result.issues)).not.toContain("WEEK_AGAINST");
  });

  it("no code of the four ever appears in a day run's result, whatever else it holds", () => {
    const draft = edited((d) => { d.new_findings[0].title = { en: "x", zh: null }; d.returning[0].update = "word ".repeat(200); });
    const result = validateDay(draft, dayDraftInputs());
    for (const code of OLD_FORMAT_ONLY) expect(codesOf(result.issues)).not.toContain(code);
  });

  it("the Lead's minimum is not asked of a day: WORDS holds no issue at `lead`", () => {
    const result = validateDay(dayDraft(), dayDraftInputs());
    expect(result.issues.filter((i) => i.path === "lead")).toEqual([]);
    const built = buildDraftInput(dayDraft(), dayDraftInputs());
    expect(ruleOf("WORDS").check(built).filter((i) => /Lead/.test(i.message))).toEqual([]);
  });
});

describe("validateDay(): REF_UNKNOWN reads a filing context", () => {
  const claim = storedFinding(DAY_OPEN_CLAIM, EDITIONS.weekday.date);
  /** A stored finding the context lists only as an open claim. */
  const OPEN_ONLY = "bio-2026-0199";
  const withOpenClaim = (): DraftInputs & ReturnType<typeof dayDraftInputs> => {
    const inputs = dayDraftInputs();
    inputs.context.open_claims.push(openClaimOf(claim, { id: OPEN_ONLY }));
    return inputs;
  };
  /** The draft's one agent rung change, made on `id` (a finding the items do not show). */
  const rungChangeOn = (id: string) => edited((d) => { d.rung_changes.push({ ...structuredClone(d.rung_changes[0]), finding_id: id }); });

  it("accepts an id the context lists only under open_claims", () => {
    expect(contextFindingIds(withOpenClaim().context).has(OPEN_ONLY)).toBe(true);
    const result = validateDay(rungChangeOn(OPEN_ONLY), withOpenClaim());
    expect(codesOf(result.issues)).not.toContain("REF_UNKNOWN");
  });
  it("refuses the same id when the context does not list it, and says which lists a filing context has", () => {
    const result = validateDay(rungChangeOn(OPEN_ONLY), dayDraftInputs());
    const found = result.issues.filter((i) => i.code === "REF_UNKNOWN");
    expect(found.map((i) => i.path)).toEqual(["rung_changes[1].finding_id"]);
    expect(found[0]!.message).toContain("open_claims");
    expect(found[0]!.message).not.toContain("the Sunday candidates");
    expect(found[0]!.message).not.toContain("the week");
  });
  it("still refuses an item that no list of the context names, in the words of a day context", () => {
    const result = validateDay(edited((d) => { d.items.push("bio-2026-0998"); }), dayDraftInputs());
    const found = result.issues.filter((i) => i.code === "REF_UNKNOWN" && i.path === "items[4]");
    expect(found).toHaveLength(1);
    expect(found.map((i) => i.message).join("\n")).toMatch(/neither a new-N ref of new_findings nor a finding id the context lists \(recent_findings, open_claims,/);
  });
  it("keeps the returning entry's own checks: an entry for a finding the items do not show, and an item with no entry", () => {
    const stray = validateDay(edited((d) => { d.returning.push({ ...structuredClone(d.returning[0]), finding_id: "chem-2026-0142" }); }), dayDraftInputs());
    expect(stray.issues.filter((i) => i.code === "REF_UNKNOWN").map((i) => i.path)).toEqual(["returning[1].finding_id"]);
    const bare = validateDay(edited((d) => { d.returning = []; }), dayDraftInputs());
    expect(bare.issues.filter((i) => i.code === "REF_UNKNOWN").map((i) => i.path)).toEqual(["items[3]"]);
  });
  it("lists an open claim and reads neither the week nor the Sunday candidates of a day context", () => {
    const ids = contextFindingIds(dayContext());
    expect(ids.has(openClaimOf(claim).id)).toBe(true);
    const bare = dayContext() as unknown as Record<string, unknown>;
    expect("week" in bare).toBe(false);
    expect("ledger_for_sunday" in bare).toBe(false);
  });
  it("does not make a legacy context list open claims: a weekday context lists its week and its Sunday candidates", () => {
    const legacy = legacyInputs("weekday").context;
    expect("open_claims" in legacy).toBe(false);
    expect(contextFindingIds(legacy).has(OPEN_ONLY)).toBe(false);
    const sunday = legacyInputs("sunday").context;
    const candidates = sunday.ledger_for_sunday.map((f) => f.id);
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.every((id) => contextFindingIds(sunday).has(id))).toBe(true);
  });
});

describe("validateDay(): COUNTS, DATE_MISMATCH and the rest of the draft rules judge a day", () => {
  it("COUNTS reads the day's items against budgets.findings_max", () => {
    const inputs = dayDraftInputs();
    const run = structuredClone(inputs.config.run);
    run.budgets.findings_max = 3;
    const result = validateDay(dayDraft(), { ...inputs, config: { ...inputs.config, run } });
    const counts = result.issues.filter((i) => i.code === "COUNTS");
    expect(counts.map((i) => i.path)).toEqual(["items"]);
    expect(counts[0]!.message).toMatch(/story plus items hold 4 findings; the limit is 3/);
  });
  it("DATE_MISMATCH holds the date to the context's and the file's name, and generated_at to the window's end and the deadline", () => {
    const context = dayContext();
    const wrongDate = validateDay(edited((d) => { d.date = "2026-10-15"; }), dayDraftInputs());
    expect(wrongDate.issues.filter((i) => i.code === "DATE_MISMATCH").map((i) => i.path)).toEqual(["date"]);
    const named = validateDay(dayDraft(), { ...dayDraftInputs(), fileDate: "2026-10-13" });
    expect(named.issues.filter((i) => i.code === "DATE_MISMATCH").map((i) => i.path)).toEqual(["date"]);
    const early = validateDay(edited((d) => { d.generated_at = "2026-10-14T00:00:00+08:00"; }), dayDraftInputs());
    expect(early.issues.filter((i) => i.code === "DATE_MISMATCH").map((i) => i.path)).toEqual(["generated_at"]);
    expect(early.issues[0]!.message).toContain(context.window.end);
    const late = validateDay(edited((d) => { d.generated_at = "2026-10-14T23:00:00+08:00"; }), dayDraftInputs());
    expect(late.issues.filter((i) => i.code === "DATE_MISMATCH").map((i) => i.path)).toEqual(["generated_at"]);
    expect(late.issues[0]!.message).toContain(context.deadline);
  });
  it("runs the other draft rules on a day's strings: an em dash, a source id outside the draft's sources, a missing report decision", () => {
    const dash = validateDay(edited((d) => { d.returning[0].update = `${d.returning[0].update.replace(/\.$/, "")} \u2014 and more.`; }), dayDraftInputs());
    expect(codesOf(dash.errors)).toContain("NO_EM_DASH");
    const source = validateDay(edited((d) => { d.rung_changes[0].rung.source_id = "b9"; }), dayDraftInputs());
    expect(codesOf(source.errors)).toContain("SOURCE_IDS");
    const decision = validateDay(edited((d) => { d.report_decisions = []; }), dayDraftInputs());
    expect(codesOf(decision.errors)).toContain("REPORT_DECISION");
  });
  it("judges a new finding of a day at the item budget, not the story's", () => {
    const long = edited((d) => { d.new_findings[0].explainer.found = `${d.new_findings[0].explainer.found} ${"extra ".repeat(120)}`; });
    const result = validateDay(long, dayDraftInputs());
    expect(result.issues.some((i) => i.code === "WORDS" && i.path.startsWith("new_findings[0].explainer"))).toBe(true);
  });
  it("a run input that is missing gives one INPUT_MISSING warning for it, as the weekday path does", () => {
    const { evidence: _evidence, ...rest } = dayDraftInputs();
    const result = validateDay(dayDraft(), rest);
    expect(result.ok).toBe(true);
    expect(result.warnings.filter((w) => w.code === "INPUT_MISSING").map((w) => w.path)).toEqual(["(evidence)"]);
  });
});

describe("the weekday path stays what it was", () => {
  it("validateDraft() passes the weekday draft on the weekday context, as before", () => {
    const result = validateDraft(editionDraft("weekday"), legacyInputs("weekday"));
    expect(result).toMatchObject({ ok: true, issues: [] });
    expect(result.draft).toEqual(DraftBrief.parse(editionDraft("weekday")));
  });
  it("validateDraft() refuses a day draft, which it parses with the weekday schema", () => {
    const result = validateDraft(dayDraft(), legacyInputs("weekday"));
    expect(result.draft).toBeNull();
    expect(new Set(codesOf(result.issues))).toEqual(new Set(["SCHEMA"]));
  });
});
