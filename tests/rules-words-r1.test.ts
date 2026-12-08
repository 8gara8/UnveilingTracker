// The words rules on the new records (SPEC §12.2 "Big if it holds > Strings", §12.3 "Budgets" and "Existing codes on the new
// records"): the issue, the Learn piece and a finding's `big_if_holds`. Each rule is checked in two ways, as the spec note says:
//   (a) published mode, over the stored issues and Learn pieces of a run (`buildPublishedInput()` and `runRules()`), and
//   (b) the pure functions R3's draft run and the catch-up call over plain entries (`issueWordIssues()`, `gradeIssueStrings()`),
// each with a passing and a failing named case. The draft form of the Saturday issue has no run of its own before R3 wires it.

import { describe, expect, it } from "vitest";
import { buildPublishedInput, runRules } from "../lib/rules/run";
import { draftIssueInventory, publishedInventory, type StringEntry } from "../lib/rules/strings";
import type { ValidationIssue } from "../lib/rules/types";
import { ISSUE_PAGE_MAX, ISSUE_PAGE_TARGET, gradeIssueStrings, issueWordIssues, wordsRules } from "../lib/rules/words";
import { IssueBase, type Issue } from "../lib/schema/issue";
import { LearnPieceBase, type LearnPiece } from "../lib/schema/learn";
import { DraftIssue } from "../lib/schema/draft-issue";
import { countWords } from "../lib/text";
import { D, config } from "./helpers/rule-world";
import { make } from "./helpers/schema-synth";

const PLAIN = ["the", "team", "ran", "a", "test", "and", "saw", "small", "gains", "in", "the", "work"];

/** `n` plain words in sentences of `per` words: no jargon word, no hype word and a very low reading grade. */
function plain(n: number, per = 8): string {
  const out: string[] = [];
  for (let i = 0; i < n; i += 1) {
    let w = PLAIN[i % PLAIN.length]!;
    if (i % per === 0) w = w.charAt(0).toUpperCase() + w.slice(1);
    if (i % per === per - 1 || i === n - 1) w += ".";
    out.push(w);
  }
  return out.join(" ");
}
/** `n` words as `sentences` sentences. */
const sentences = (n: number, sentences: number): string => {
  const per = Math.ceil(n / sentences);
  return plain(n, per);
};
const l = (en: string): { en: string; zh: string } => ({ en, zh: "範例。" });
const SATURDAY = "2026-12-12";

const issueOf = (over: (i: any) => void = () => {}): Issue => {
  const i = structuredClone(make<Issue>(IssueBase).value) as any;
  i.id = SATURDAY;
  i.date = SATURDAY;
  i.week = l(plain(100, 10));
  i.developments.forEach((d: any) => { d.text = l(sentences(50, 3)); });
  i.trend.text = l(plain(100, 10));
  i.didnt_hold.forEach((d: any) => { d.text = l(plain(30, 10)); });
  over(i);
  return i;
};
const learnOf = (over: (p: any) => void = () => {}): LearnPiece => {
  const p = structuredClone(make<LearnPiece>(LearnPieceBase).value) as any;
  p.id = "what-a-preprint-is";
  p.kind = "discovery";
  p.title = l(plain(8));
  p.text = l(plain(450));
  p.published = SATURDAY;
  over(p);
  return p;
};

function run(issues: Issue[], learn: LearnPiece[] = [], publishing: string | null = SATURDAY): ValidationIssue[] {
  const input = buildPublishedInput(null, { findings: [], terms: [], corrections: [], reports: [], issues, learn }, { config: config(), date: SATURDAY, publishing });
  return runRules(input, wordsRules).filter((i) => i.code === "WORDS" || i.code === "READING_LEVEL" || i.code === "SENTENCE_LENGTH" || i.code === "HYPE_WORDS" || i.code === "NO_EM_DASH");
}
const codes = (issues: ValidationIssue[]): string[] => issues.map((i) => `${i.severity} ${i.code} ${i.path}`);
const entriesOf = (issues: Issue[], learn: LearnPiece[] = [], being = true): readonly StringEntry[] =>
  publishedInventory({
    brief: null, findings: [], terms: [], corrections: [], reports: [], issues, learn,
    being: { brief: false, findings: new Set(), parts: new Map(), terms: new Set(), corrections: new Set(), reports: new Set(), issues: new Set(being ? issues.map((i) => i.id) : []), learn: new Set(being ? learn.map((p) => p.id) : []) },
  }).entries;

describe("WORDS on an issue (published mode)", () => {
  it("passes an issue whose week, developments, trend note and didn't-hold entries are inside their budgets", () => {
    expect(run([issueOf()])).toEqual([]);
  });

  it.each([
    ["the week", 151, (i: any, t: string) => { i.week = l(t); }, "week.en", "The issue's week", 150],
    ["a development's text", 71, (i: any, t: string) => { i.developments[0].text = l(t); }, "developments[0].text.en", "A development's text", 70],
    ["the trend note", 121, (i: any, t: string) => { i.trend.text = l(t); }, "trend.text.en", "The trend note", 120],
    ["a didn't-hold entry", 41, (i: any, t: string) => { i.didnt_hold[1].text = l(t); }, "didnt_hold[1].text.en", "A didn't-hold entry", 40],
  ] as const)("fails %s one word over its cap, once, and passes it at the cap", (_label, over, set, path, label, cap) => {
    const bad = run([issueOf((i) => set(i, over === 71 ? sentences(over, 3) : plain(over, 10)))]);
    const hit = bad.filter((x) => x.path.endsWith(`: ${path}`) && x.code === "WORDS");
    expect(hit, codes(bad).join("\n")).toHaveLength(1);
    expect(hit[0]!.message).toContain(label);
    expect(run([issueOf((i) => set(i, cap === 70 ? sentences(cap, 3) : plain(cap, 10)))]).filter((x) => x.severity === "error")).toEqual([]);
  });

  it("fails a week of two paragraphs and passes one paragraph", () => {
    const two = run([issueOf((i) => { i.week = l(`${plain(40, 10)}\n\n${plain(40, 10)}`); })]);
    expect(two.filter((x) => x.code === "WORDS" && x.message.includes("one paragraph"))).toHaveLength(1);
    expect(run([issueOf()]).some((x) => x.message.includes("one paragraph"))).toBe(false);
  });

  it("fails a development of 1 or 4 sentences and passes 2 and 3", () => {
    const sentenceCount = (n: number): ValidationIssue[] =>
      run([issueOf((i) => { i.developments[0].text = l(plain(n === 1 ? 20 : 12 * n, n === 1 ? 20 : 12)); })]).filter((x) => x.code === "WORDS" && x.message.includes("sentence"));
    expect(sentenceCount(1)).toHaveLength(1);
    expect(sentenceCount(4)).toHaveLength(1);
    expect(sentenceCount(2)).toEqual([]);
    expect(sentenceCount(3)).toEqual([]);
  });

  it("warns past the page target on an issue that is being published, fails past the limit, and only fails one that is not being published", () => {
    // week 150 + 12 developments is impossible in the made issue (two); push the page with the trend and didn't-hold caps instead
    const page = (i: any, n: number): void => {
      i.week = l(plain(150, 10));
      i.developments.forEach((d: any) => { d.text = l(sentences(70, 3)); });
      i.trend.text = l(plain(120, 10));
      i.didnt_hold.forEach((d: any) => { d.text = l(plain(40, 10)); });
      for (let k = 0; k < n; k += 1) i.developments.push({ ...i.developments[0] });
    };
    const total = (i: any): number => countWords(i.week.en) + i.developments.reduce((n: number, d: any) => n + countWords(d.text.en), 0) + countWords(i.trend.text.en) + i.didnt_hold.reduce((n: number, d: any) => n + countWords(d.text.en), 0);
    const base = issueOf((i) => page(i, 0));
    expect(total(base)).toBeLessThanOrEqual(ISSUE_PAGE_TARGET);
    expect(run([base]).filter((x) => x.severity === "error")).toEqual([]);
    const over = issueOf((i) => page(i, 8));
    expect(total(over)).toBeGreaterThan(ISSUE_PAGE_TARGET);
    expect(total(over)).toBeLessThanOrEqual(ISSUE_PAGE_MAX);
    const warned = run([over]).filter((x) => x.message.includes("page has"));
    expect(codes(warned)).toEqual([`warning WORDS issues/${SATURDAY}.json`]);
    expect(run([over], [], null).filter((x) => x.message.includes("page has"))).toEqual([]);
    const huge = issueOf((i) => page(i, 15));
    expect(total(huge)).toBeGreaterThan(ISSUE_PAGE_MAX);
    expect(run([huge], [], null).filter((x) => x.message.includes("page has")).map((x) => x.severity)).toEqual(["error"]);
    expect(run([huge]).filter((x) => x.message.includes("page has")).map((x) => x.severity)).toEqual(["error"]);
  });

  it("gives a special issue, whose id is a year and a word, no page total", () => {
    const special = issueOf((i) => {
      i.id = "2026-so-far";
      i.week = l(plain(150, 10));
      i.developments = Array.from({ length: 12 }, () => ({ ...i.developments[0], text: l(sentences(70, 3)) }));
    });
    expect(run([special], [], null).filter((x) => x.message.includes("page has"))).toEqual([]);
  });
});

describe("WORDS on a Learn piece (published mode)", () => {
  it("passes a discovery of 400 and of 500 words and a concept of 200 and of 300", () => {
    for (const [kind, n] of [["discovery", 400], ["discovery", 500], ["concept", 200], ["concept", 300]] as const) {
      expect(run([], [learnOf((p) => { p.kind = kind; p.text = l(plain(n)); })]), `${kind} ${n}`).toEqual([]);
    }
  });

  it("fails a discovery of 399 and of 501 words and a concept of 199 and of 301, by the kind", () => {
    for (const [kind, n] of [["discovery", 399], ["discovery", 501], ["concept", 199], ["concept", 301]] as const) {
      const found = run([], [learnOf((p) => { p.kind = kind; p.text = l(plain(n)); })]).filter((x) => x.code === "WORDS");
      expect(found, `${kind} ${n}`).toHaveLength(1);
      expect(found[0]!.severity).toBe("error");
      expect(found[0]!.path).toBe("learn/what-a-preprint-is.json: text.en");
    }
    // 250 words is a concept and not a discovery
    expect(run([], [learnOf((p) => { p.kind = "concept"; p.text = l(plain(250)); })])).toEqual([]);
    expect(run([], [learnOf((p) => { p.kind = "discovery"; p.text = l(plain(250)); })]).filter((x) => x.code === "WORDS")).toHaveLength(1);
  });

  it("fails a Learn title of 13 words and passes 12", () => {
    expect(run([], [learnOf((p) => { p.title = l(plain(12, 12)); })])).toEqual([]);
    const found = run([], [learnOf((p) => { p.title = l(plain(13, 13)); })]).filter((x) => x.code === "WORDS");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("The Learn title");
  });
});

describe("issueWordIssues over plain entries (the form R3's draft run calls)", () => {
  const draft = (over: (d: any) => void = () => {}) => {
    const d = structuredClone(make<any>(DraftIssue).value);
    d.date = SATURDAY;
    d.week = plain(100, 10);
    d.developments.forEach((x: any) => { x.text = sentences(50, 3); });
    d.trend.text = plain(100, 10);
    d.didnt_hold.forEach((x: any) => { x.text = plain(30, 10); });
    d.learn = { id: null, new: { ...d.learn.new, kind: "discovery", title: plain(8), text: plain(450) } };
    over(d);
    return draftIssueInventory(d).entries;
  };

  it("passes a draft inside every budget and fails a week with a blank line, once", () => {
    expect(issueWordIssues(draft())).toEqual([]);
    const bad = issueWordIssues(draft((d) => { d.week = `${plain(30, 10)}\n\n${plain(30, 10)}`; }));
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatchObject({ code: "WORDS", severity: "error", path: "week" });
  });

  it("fails a draft's new Learn text out of its kind's range and passes it in range, by the draft's own kind", () => {
    expect(issueWordIssues(draft((d) => { d.learn.new.kind = "concept"; d.learn.new.text = plain(260); }))).toEqual([]);
    const bad = issueWordIssues(draft((d) => { d.learn.new.kind = "concept"; d.learn.new.text = plain(450); }));
    expect(bad.map((x) => `${x.code} ${x.path}`)).toEqual(["WORDS learn.new.text"]);
  });

  it("reads a weekly draft's page total at the root and leaves any other record's entries alone", () => {
    const d = (n: number) => draft((x) => { x.week = plain(150, 10); x.developments.forEach((y: any) => { y.text = sentences(70, 3); }); for (let k = 0; k < n; k += 1) x.developments.push({ ...x.developments[0] }); x.trend.text = plain(120, 10); });
    expect(issueWordIssues(d(0)).filter((x) => x.message.includes("page has"))).toEqual([]);
    const over = issueWordIssues(d(16)).filter((x) => x.message.includes("page has"));
    expect(over.map((x) => [x.severity, x.path])).toEqual([["error", ""]]);
    expect(issueWordIssues(entriesOf([], [], true))).toEqual([]);
  });
});

describe("READING_LEVEL on the new strings", () => {
  const SOFT_S = "The team measured how the material changed under heat and found that its structure stayed stable through several repeated experiments.";
  const HARD_S = "Researchers measured how quickly the material changed under extreme temperature and reported that its internal structure remained stable.";
  const limits = { soft: 12, max: 14 };

  it("passes plain text, warns at a soft grade and fails a hard one, on the week, a development and a Learn text", () => {
    const entries = entriesOf([issueOf()], [learnOf()]);
    expect(gradeIssueStrings(entries, () => [], limits)).toEqual([]);
    const set = (week: string, dev: string, text: string): readonly StringEntry[] =>
      entriesOf([issueOf((i) => { i.week = l(week); i.developments[0].text = l(dev); })], [learnOf((p) => { p.text = l(text); })]);
    const soft = gradeIssueStrings(set(SOFT_S, EASY(), EASY()), () => [], limits);
    expect(codes(soft)).toEqual([`warning READING_LEVEL issues/${SATURDAY}.json: week.en`]);
    const hard = gradeIssueStrings(set(EASY(), HARD_S, HARD_S), () => [], limits);
    expect(codes(hard)).toEqual([`error READING_LEVEL issues/${SATURDAY}.json: developments[0].text.en`, "error READING_LEVEL learn/what-a-preprint-is.json: text.en"]);
  });

  it("does not grade the trend note, a didn't-hold entry or a Learn title", () => {
    const entries = entriesOf([issueOf((i) => { i.trend.text = l(HARD_S); i.didnt_hold[0].text = l(HARD_S); })], [learnOf((p) => { p.title = l(HARD_S); })]);
    expect(gradeIssueStrings(entries, () => [], limits)).toEqual([]);
  });

  it("is run by the rule itself over the stored records of a published run", () => {
    const found = run([issueOf((i) => { i.week = l(HARD_S); })]).filter((x) => x.code === "READING_LEVEL");
    expect(codes(found)).toEqual([`error READING_LEVEL issues/${SATURDAY}.json: week.en`]);
    expect(D).toBeTruthy();
  });
});

function EASY(): string { return "The team measured how the material changed under heat."; }

// ── A finding's big_if_holds, a source's affiliation and a rung check's quote ────────────────────

import { storedFinding, storedWorld } from "./helpers/rule-world";
import type { Finding } from "../lib/schema/finding";

const EM_DASH = String.fromCharCode(0x2014);
const BIO = "bio-2026-0001";
const withFinding = (edit: (f: any) => void, issues: Issue[] = [], learn: LearnPiece[] = []): ValidationIssue[] => {
  const f = structuredClone(storedFinding(BIO)) as any;
  edit(f);
  const w = storedWorld();
  const input = buildPublishedInput(w.brief, { findings: [f as Finding], terms: [], corrections: [], reports: [], issues, learn }, { config: config(), publishing: D });
  return runRules(input, wordsRules);
};
const at = (found: ValidationIssue[], code: string, tail: string): ValidationIssue[] => found.filter((x) => x.code === code && x.path.endsWith(tail));

describe("Big if it holds, as a string of a finding", () => {
  it("passes 30 words, fails 31 as WORDS once, and reads a null as no string", () => {
    expect(at(withFinding((f) => { f.big_if_holds = l(plain(30, 10)); }), "WORDS", "big_if_holds.en")).toEqual([]);
    const bad = at(withFinding((f) => { f.big_if_holds = l(plain(31, 10)); }), "WORDS", "big_if_holds.en");
    expect(bad).toHaveLength(1);
    expect(bad[0]!.message).toContain("Big if it holds");
    expect(withFinding((f) => { f.big_if_holds = null; }).filter((x) => x.path.includes("big_if_holds"))).toEqual([]);
  });

  it("is read by SENTENCE_LENGTH, HYPE_WORDS and NO_EM_DASH, and still bans breakthrough", () => {
    const long = at(withFinding((f) => { f.big_if_holds = l(plain(30, 30)); }), "SENTENCE_LENGTH", "big_if_holds.en");
    expect(long).toHaveLength(1);
    const hype = at(withFinding((f) => { f.big_if_holds = l("A breakthrough in plain words."); }), "HYPE_WORDS", "big_if_holds.en");
    expect(hype).toHaveLength(1);
    const dash = at(withFinding((f) => { f.big_if_holds = l(`It holds ${EM_DASH} maybe.`); }), "NO_EM_DASH", "big_if_holds.en");
    expect(dash).toHaveLength(1);
    expect(at(withFinding((f) => { f.big_if_holds = l(plain(20, 10)); }), "HYPE_WORDS", "big_if_holds.en")).toEqual([]);
  });
});

describe("A source's affiliation and a rung check's quote", () => {
  it("are names and quotes: a hype word or a dash in an affiliation is no HYPE_WORDS error, and a quote is skipped by HYPE_WORDS and NO_EM_DASH", () => {
    const found = withFinding((f) => {
      f.sources[0].affiliation = "Breakthrough Institute";
      f.rung_history[0].checks = [{ source_id: f.sources[0].id, quote: `A breakthrough ${EM_DASH} said the team.` }];
    });
    expect(found.filter((x) => x.code === "HYPE_WORDS" && /affiliation|checks/.test(x.path))).toEqual([]);
    expect(found.filter((x) => x.code === "NO_EM_DASH" && /checks/.test(x.path))).toEqual([]);
    // the same dash in the rung's note is still caught
    const note = withFinding((f) => { f.rung_history[0].note = l(`It held ${EM_DASH} twice.`); });
    expect(note.filter((x) => x.code === "NO_EM_DASH" && x.path.includes("rung_history[0].note"))).toHaveLength(1);
  });
});

describe("HYPE_WORDS on an issue", () => {
  it("fails a hype word in the week, passes the same text with a plain word, and does not read a Learn piece's title as a landmark text", () => {
    const hype = (text: string) => at(run([issueOf((i) => { i.week = l(text); })]), "HYPE_WORDS", "week.en");
    expect(hype("A breakthrough week for the field.")).toHaveLength(1);
    expect(hype("A quiet week for the field.")).toEqual([]);
  });

  it("lets breakthrough stand in a development of a Landmark finding and fails it in a development of any other", () => {
    const landmark = (isLandmark: boolean) => {
      const f = structuredClone(storedFinding(BIO)) as any;
      f.significance = isLandmark ? "landmark" : "notable";
      const issue = issueOf((i) => { i.developments[0].finding_id = BIO; i.developments[0].text = l("It was a breakthrough. The team agrees."); });
      const input = buildPublishedInput(null, { findings: [f as Finding], terms: [], corrections: [], reports: [], issues: [issue], learn: [] }, { config: config(), date: SATURDAY, publishing: SATURDAY });
      return at(runRules(input, wordsRules), "HYPE_WORDS", "developments[0].text.en");
    };
    expect(landmark(true)).toEqual([]);
    expect(landmark(false)).toHaveLength(1);
  });
});
