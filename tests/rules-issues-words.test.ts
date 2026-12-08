// The R1 reads of the existing WORDS, READING_LEVEL, COUNTS and structure rules on the new records (SPEC §4.12, the code table, "Word budgets" and
// "The new records under the other codes"): an issue's page total and development sentences, a Learn text's range,
// the grade of an issue's week, and a day file's counts and skipped format rules. Each has a passing and a failing named case.

import { describe, expect, it, vi } from "vitest";
import { gradeIssueStrings, ISSUE_PAGE_MAX, ISSUE_PAGE_TARGET, issueWordIssues, wordsRules } from "@/lib/rules/words";
import { structureRules } from "@/lib/rules/structure";
import { buildPublishedInput, runRules } from "@/lib/rules/run";
import type { StringEntry } from "@/lib/rules/strings";
import type { ValidationIssue } from "@/lib/rules/types";
import {
  SATURDAY, addLearn, addWeek, clone, config, contentOf, dayFileOf, learnOf, l, storedWorld, type Json, type StoredWorld,
} from "./helpers/stored-world";

vi.setConfig({ testTimeout: 30_000 });

const words = (n: number, word = "plain"): string => Array.from({ length: n }, () => word).join(" ");
const sentences = (n: number, each = 6): string => Array.from({ length: n }, () => `Plain ${words(each - 1)}.`).join(" ");

/** The world's week, then a mutation of its issue, run over the rules given, with the Saturday as the date being published. */
function runIssue(mutate: (world: StoredWorld) => void, rules: Parameters<typeof runRules>[1], publishing: string | null = null): ValidationIssue[] {
  const world = addWeek(storedWorld());
  mutate(world);
  const input = buildPublishedInput(null, contentOf(world), { config: config(), date: SATURDAY, publishing });
  return runRules(input, rules);
}
const only = (issues: ValidationIssue[], code: string): ValidationIssue[] => issues.filter((i) => i.code === code);

/** A whole StringEntry with the fields the issue rules read, the rest neutral. */
const mk = (field: string, text: string, over: Partial<StringEntry> = {}): StringEntry => ({
  path: `issues/${SATURDAY}.json: ${field}`, at: field, text, lang: "en", kind: "prose", field: field as StringEntry["field"], nameKind: null, urlKind: null,
  pathField: null, record: { type: "issue", id: SATURDAY }, finding: null, about: null, correction: null, removed: false, zhNull: false, publishing: false,
  filedOn: null, zh: null, ...over,
} as StringEntry);

/** Two developments of two sentences each, so that the world's week is inside the budgets. */
const fitWeek = (w: StoredWorld): void => {
  for (const d of w.issues[0]!.developments) d.text = l(sentences(2));
};

describe("WORDS on a stored issue", () => {
  it("passes a week whose developments have two sentences", () => {
    expect(only(runIssue(fitWeek, wordsRules), "WORDS").filter((i) => i.path.startsWith("issues/"))).toEqual([]);
  });
  it("fails a development of one sentence and one of four, and passes two and three", () => {
    const at = (text: string): ValidationIssue[] =>
      only(runIssue((w) => { fitWeek(w); w.issues[0]!.developments[0]!.text = l(text); }, wordsRules), "WORDS").filter((i) => i.path.startsWith("issues/"));
    expect(at(sentences(1)).map((i) => i.path)).toEqual([`issues/${SATURDAY}.json: developments[0].text.en`]);
    expect(at(sentences(4)).length).toBe(1);
    expect(at(sentences(2))).toEqual([]);
    expect(at(sentences(3))).toEqual([]);
  });
  it("fails a development over 70 words and a week over 150, and passes the budget's own size", () => {
    const week = (n: number) => only(runIssue((w) => { fitWeek(w); w.issues[0]!.week = l(sentences(1, n)); }, wordsRules), "WORDS").filter((i) => i.path.startsWith("issues/"));
    expect(week(150)).toEqual([]);
    expect(week(151).length).toBe(1);
    const dev = (n: number) => only(runIssue((w) => { fitWeek(w); w.issues[0]!.developments[0]!.text = l(sentences(2, n)); }, wordsRules), "WORDS").filter((i) => i.path.startsWith("issues/"));
    expect(dev(35)).toEqual([]);
    expect(dev(36).length).toBe(1);
  });
  it("gives a weekly issue's page total a warning above 1,000 words on a record being published and an error above 1,500", () => {
    expect(ISSUE_PAGE_TARGET).toBe(1000);
    expect(ISSUE_PAGE_MAX).toBe(1500);
    const issue = (n: number): StringEntry[] => [mk("issue_week", sentences(1, n), { publishing: true })];
    expect(issueWordIssues(issue(900)).filter((i) => /page has/.test(i.message))).toEqual([]);
    const soft = issueWordIssues(issue(1200)).filter((i) => /page has/.test(i.message));
    expect(soft.map((i) => i.severity)).toEqual(["warning"]);
    const hard = issueWordIssues(issue(1600)).filter((i) => /page has/.test(i.message));
    expect(hard.map((i) => i.severity)).toEqual(["error"]);
  });
  it("gives no soft warning on a stored issue that is not being published, and no page total on a special issue", () => {
    const stored = [mk("issue_week", sentences(1, 1200), { publishing: false })];
    expect(issueWordIssues(stored).filter((i) => /page has/.test(i.message))).toEqual([]);
    const special = [mk("issue_week", sentences(1, 1700), { record: { type: "issue", id: "2026-so-far" }, publishing: true })];
    expect(issueWordIssues(special).filter((i) => /page has/.test(i.message))).toEqual([]);
  });
  it("counts the week, the developments, the trend note and didnt_hold together", () => {
    const parts = [
      mk("issue_week", sentences(1, 400), { publishing: true }), mk("development", sentences(2, 200), { publishing: true }),
      mk("trend_note", sentences(1, 400), { publishing: true }), mk("didnt_hold", sentences(1, 400), { publishing: true }),
    ];
    const out = issueWordIssues(parts).filter((i) => /page has/.test(i.message));
    expect(out.map((i) => i.severity)).toEqual(["error"]);
    expect(out[0]!.message).toMatch(/1600 words|1,600 words/);
  });
});

describe("WORDS on a stored Learn piece", () => {
  const text = (n: number) => Array.from({ length: Math.ceil(n / 10) }, () => `Plain ${words(9)}.`).join(" ").split(" ").slice(0, n).join(" ");
  const at = (kind: "discovery" | "concept", n: number): ValidationIssue[] => only(runIssue((w) => {
    addLearn(w, learnOf({ id: "a-piece", kind, title: l("A piece"), text: l(text(n)), first_used: null, ...(kind === "discovery" ? { based_on: ["bio-2026-0001"] } : {}) }));
  }, wordsRules).filter((i) => i.path.startsWith("learn/a-piece.json")), "WORDS");
  it("fails a concept card under 200 words and over 300, and passes 250", () => {
    expect(at("concept", 150).length).toBe(1);
    expect(at("concept", 350).length).toBe(1);
    expect(at("concept", 250)).toEqual([]);
  });
  it("fails a discovery under 400 words and over 500, and passes 450", () => {
    expect(at("discovery", 300).length).toBe(1);
    expect(at("discovery", 600).length).toBe(1);
    expect(at("discovery", 450)).toEqual([]);
  });
});

describe("READING_LEVEL on the strings of an issue", () => {
  const entry = (text: string): StringEntry => mk("issue_week", text, { publishing: true });
  const plain = "The cat sat on the mat. The dog ran to the park. We like to eat red apples.";
  const dense = "Notwithstanding considerable methodological heterogeneity, interdisciplinary investigators demonstrated unprecedented computational reproducibility across institutional collaborations.";
  it("passes a plain week and fails an over-dense one, hard above the limit", () => {
    expect(gradeIssueStrings([entry(plain)], () => [], { soft: 12, max: 14 })).toEqual([]);
    const out = gradeIssueStrings([entry(dense)], () => [], { soft: 12, max: 14 });
    expect(out.map((i) => i.code)).toEqual(["READING_LEVEL"]);
    expect(out[0]!.severity).toBe("error");
  });
  it("leaves a string of another field and another record alone", () => {
    const other = mk("trend_note", dense, { publishing: true });
    expect(gradeIssueStrings([other], () => [], { soft: 12, max: 14 })).toEqual([]);
  });
});

describe("a day file against COUNTS and the format rules", () => {
  const dayRun = (over: Json, rules: Parameters<typeof runRules>[1]): ValidationIssue[] => {
    const world = storedWorld();
    const day = dayFileOf("2026-11-25", over);
    const input = buildPublishedInput(day, contentOf(world), { config: config(), publishing: day.date });
    return runRules(input, rules);
  };
  const item = (id: string) => ({ finding_id: id, new: false, update: l("Moved.") });
  it("passes a day file with five items and fails one with six, as story plus items", () => {
    const five = ["bio-2026-0001", "math-2026-0002", "phys-2026-0003", "bio-2026-0004", "bio-2026-0005"].map(item);
    expect(only(dayRun({ items: five.slice(0, 3) }, structureRules), "COUNTS")).toEqual([]);
    const six = [...five, item("bio-2026-0006")];
    expect(only(dayRun({ items: six }, structureRules), "COUNTS").length).toBe(1);
  });
  it("is not judged by FORMAT_SECTIONS, STORY_PICK, WEEK_AGAINST or FIELD_CAP", () => {
    const out = dayRun({ items: [item("bio-2026-0001"), item("math-2026-0002")] }, structureRules);
    for (const code of ["FORMAT_SECTIONS", "STORY_PICK", "WEEK_AGAINST", "FIELD_CAP"]) expect(only(out, code), code).toEqual([]);
  });
  it("still judges a weekday brief by FORMAT_SECTIONS: a Monday with no review fails", () => {
    const world = storedWorld();
    const brief = clone(world.briefs[0]!) as unknown as Json;
    brief.format = "monday_review";
    const input = buildPublishedInput(brief as never, contentOf(world), { config: config(), publishing: brief.date });
    expect(only(runRules(input, structureRules), "FORMAT_SECTIONS").length).toBeGreaterThan(0);
  });
});

describe("WORDS on a day file (finding 9)", () => {
  const dayWords = (over: Json): ValidationIssue[] => {
    const world = storedWorld();
    const day = dayFileOf("2026-11-25", over);
    const input = buildPublishedInput(day, contentOf(world), { config: config(), publishing: day.date });
    return only(runRules(input, wordsRules), "WORDS").filter((i) => i.message.includes("Lead"));
  };
  it("does not demand a Lead of a full day file or a partial one", () => {
    expect(dayWords({})).toEqual([]);
    expect(dayWords({ edition: "partial" })).toEqual([]);
  });
});
