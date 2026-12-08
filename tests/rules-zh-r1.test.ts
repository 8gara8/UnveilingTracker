// ZH_CHARS on the new records (SPEC §12.2 "Big if it holds", §12.3 "Budgets"): every English budget the redesign adds has a cap on
// its Chinese, the budget's words times `zh_factor` rounded up (`zhCap()`), so 30 words are 54 characters at the factor of 1.8. The
// rows are written here by their numbers, so the tests read no spec file; tests/rules-zh.test.ts keeps the older rows against
// SPEC §4.12's table. Published mode over stored records (the form the catch-up and R3's published run use).

import { describe, expect, it } from "vitest";
import { buildPublishedInput, runRules } from "@/lib/rules/run";
import type { ValidationIssue } from "@/lib/rules/types";
import { ISSUE_PAGE_MAX } from "@/lib/rules/words";
import { zhCap, zhRules } from "@/lib/rules/zh";
import { IssueBase, type Issue } from "@/lib/schema/issue";
import { LearnPieceBase, type LearnPiece } from "@/lib/schema/learn";
import type { Finding } from "@/lib/schema/finding";
import { D, config, storedFinding, storedWorld } from "./helpers/rule-world";
import { make } from "./helpers/schema-synth";

const HAN = (n: number): string => "字".repeat(n);
const SAT = "2026-12-12";
const factor = (): number => config().run.budgets.zh_factor;
const zhChars = zhRules.filter((r) => r.codes.includes("ZH_CHARS"));

const issueOf = (over: (i: any) => void = () => {}): Issue => {
  const i = structuredClone(make<Issue>(IssueBase).value) as any;
  i.id = SAT;
  i.date = SAT;
  const short = { en: "Short.", zh: HAN(10) };
  i.week = { ...short };
  i.developments.forEach((d: any) => { d.text = { ...short }; });
  i.trend.text = { ...short };
  i.didnt_hold.forEach((d: any) => { d.text = { ...short }; });
  over(i);
  return i;
};
const learnOf = (over: (p: any) => void = () => {}): LearnPiece => {
  const p = structuredClone(make<LearnPiece>(LearnPieceBase).value) as any;
  p.id = "what-a-preprint-is";
  p.published = SAT;
  p.title = { en: "Short.", zh: HAN(5) };
  p.text = { en: "Short.", zh: HAN(50) };
  over(p);
  return p;
};
function zhRun(issues: Issue[], learn: LearnPiece[] = [], findings: Finding[] = [], publishing: string | null = SAT): ValidationIssue[] {
  const world = storedWorld();
  const brief = findings.length > 0 ? world.brief : null;
  const input = brief === null
    ? buildPublishedInput(null, { findings, terms: [], corrections: [], reports: [], issues, learn }, { config: config(), date: SAT, publishing })
    : buildPublishedInput(brief, { findings, terms: [], corrections: [], reports: [], issues, learn }, { config: config(), publishing: D });
  return runRules(input, zhChars);
}
const own = (found: ValidationIssue[], tail: string): ValidationIssue[] => found.filter((x) => x.path.endsWith(`: ${tail}`) && x.code === "ZH_CHARS");

interface Row { name: string; words: number; tail: string; set: (r: any, zh: string) => void; record: "issue" | "learn" | "finding" }
const ROWS: Row[] = [
  { name: "Big if it holds", words: 30, tail: "big_if_holds.zh", record: "finding", set: (f, zh) => { f.big_if_holds = { en: "A short claim.", zh }; } },
  { name: "the issue's week", words: 150, tail: "week.zh", record: "issue", set: (i, zh) => { i.week.zh = zh; } },
  { name: "a development's text", words: 70, tail: "developments[0].text.zh", record: "issue", set: (i, zh) => { i.developments[0].text.zh = zh; } },
  { name: "the trend note", words: 120, tail: "trend.text.zh", record: "issue", set: (i, zh) => { i.trend.text.zh = zh; } },
  { name: "a didn't-hold entry", words: 40, tail: "didnt_hold[0].text.zh", record: "issue", set: (i, zh) => { i.didnt_hold[0].text.zh = zh; } },
  { name: "a Learn title", words: 12, tail: "title.zh", record: "learn", set: (p, zh) => { p.title.zh = zh; } },
  { name: "a discovery's text", words: 500, tail: "text.zh", record: "learn", set: (p, zh) => { p.kind = "discovery"; p.text.zh = zh; } },
  { name: "a concept card's text", words: 300, tail: "text.zh", record: "learn", set: (p, zh) => { p.kind = "concept"; p.text.zh = zh; } },
];

describe("ZH_CHARS: the caps of the rows R1 adds", () => {
  it("is 54 characters for Big if it holds at the factor of 1.8", () => {
    expect(factor()).toBe(1.8);
    expect(zhCap(30, factor())).toBe(54);
  });

  it.each(ROWS.map((r) => [r.name, r] as const))("passes %s at its cap and one under it, and fails one over, once, naming the cap", (_name, r) => {
    const cap = zhCap(r.words, factor());
    const run = (zh: string): ValidationIssue[] => {
      if (r.record === "finding") {
        const f = structuredClone(storedFinding("bio-2026-0001")) as any;
        r.set(f, zh);
        return own(zhRun([], [], [f]), r.tail);
      }
      if (r.record === "issue") { const i = issueOf((x) => r.set(x, zh)); return own(zhRun([i]), r.tail); }
      const p = learnOf((x) => r.set(x, zh));
      return own(zhRun([], [p]), r.tail);
    };
    expect(run(HAN(cap)), "at the cap").toEqual([]);
    expect(run(HAN(cap - 1)), "one under").toEqual([]);
    const over = run(HAN(cap + 1));
    expect(over, "one over").toHaveLength(1);
    expect(over[0]!.message).toContain(`has ${cap + 1} characters`);
    expect(over[0]!.message).toContain(`the limit is ${cap}`);
    expect(over[0]!.severity).toBe("error");
  });

});

describe("ZH_CHARS: a weekly issue's Chinese page total", () => {
  const cap = (): number => zhCap(ISSUE_PAGE_MAX, factor());
  const page = (total: number): Issue => issueOf((i) => {
    // spread `total` characters over the four fields of the page, each inside its own cap
    i.week.zh = HAN(Math.min(total, zhCap(150, factor())));
    let left = total - i.week.zh.length;
    for (const d of i.developments) { const n = Math.min(left, zhCap(70, factor())); d.text.zh = HAN(n); left -= n; }
    const t = Math.min(left, zhCap(120, factor())); i.trend.text.zh = HAN(t); left -= t;
    for (const d of i.didnt_hold) { const n = Math.min(left, zhCap(40, factor())); d.text.zh = HAN(n); left -= n; }
    for (let k = 0; left > 0; k += 1) {
      const n = Math.min(left, zhCap(70, factor()));
      i.developments.push({ ...i.developments[0], text: { en: "Short.", zh: HAN(n) } });
      left -= n;
    }
  });
  const totals = (found: ValidationIssue[]): ValidationIssue[] => found.filter((x) => x.message.includes("Chinese page text"));

  it("passes a total at the cap and fails one over, once, at the issue's file", () => {
    expect(cap()).toBe(Math.ceil(ISSUE_PAGE_MAX * factor()));
    expect(totals(zhRun([page(cap())]))).toEqual([]);
    const over = totals(zhRun([page(cap() + 1)]));
    expect(over).toHaveLength(1);
    expect(over[0]).toMatchObject({ path: `issues/${SAT}.json`, severity: "error" });
    expect(over[0]!.message).toContain(`has ${cap() + 1} characters`);
  });

  it("gives a special issue no page total and counts no Learn piece in one", () => {
    const special = page(cap() + 50);
    (special as any).id = "2026-so-far";
    expect(totals(zhRun([special]))).toEqual([]);
    const withLearn = totals(zhRun([page(cap())], [learnOf((p) => { p.text.zh = HAN(zhCap(500, factor())); })]));
    expect(withLearn).toEqual([]);
  });

  it("judges only an issue that is being published, as every stored record is", () => {
    expect(totals(zhRun([page(cap() + 1)], [], [], null))).toEqual([]);
    expect(totals(zhRun([page(cap() + 1)], [], [], SAT))).toHaveLength(1);
  });
});
