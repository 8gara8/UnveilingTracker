// scripts/pace-samples.ts (SPEC §10 P2 step 2): the draw list, the specs' filters and the local phrase hint. The draws themselves
// are OpenAlex's and are tested through `sampleWorks()` in tests/openalex.test.ts.
import { describe, expect, it } from "vitest";
import { FIELDS } from "@/lib/vocab";
import { AMBIGUOUS, DrawSpec, initialPlan, namedPhrases, recentPeriod, slug, toSampleSpec } from "@/scripts/pace-samples";

const TERMS = ["machine learning", "neural network", "diffusion model", "active learning"];
const BASE = { from: "2015-01-05", to: "2019-12-29" };

describe("pace-samples", () => {
  it("S1: the first plan draws the five phrases, each field in both periods and the recall of both, with distinct seeds", () => {
    const plan = initialPlan(FIELDS, 100);
    expect(plan).toHaveLength(AMBIGUOUS.length + FIELDS.length * 2 + 2);
    expect(new Set(plan.map((d) => d.name)).size).toBe(plan.length);
    expect(new Set(plan.map((d) => d.seed)).size).toBe(plan.length);
    for (const d of plan) expect(() => DrawSpec.parse(d)).not.toThrow();
    expect(plan.filter((d) => d.name.startsWith("alone-")).every((d) => d.n === 20 && d.period === "baseline")).toBe(true);
    expect(plan.filter((d) => d.terms === "any").every((d) => d.n === 30)).toBe(true);
    expect(plan.filter((d) => d.name.startsWith("recall-")).map((d) => [d.n, d.terms])).toEqual([[50, "none"], [50, "none"]]);
  });

  it("S2: alone takes the phrase and excludes every other one; any and none take them all", () => {
    const alone = toSampleSpec({ name: "a", period: "baseline", alone: "Neural Network", n: 20 }, TERMS, BASE, 5);
    expect(alone.include).toEqual(["Neural Network"]);
    expect(alone.exclude).toEqual(["machine learning", "diffusion model", "active learning"]);
    expect(alone.seed).toBe(5);
    expect(alone.scope).toBe("leading");
    const any = toSampleSpec({ name: "b", period: "baseline", fields: ["biology"], terms: "any", n: 30, seed: 9 }, TERMS, BASE, 5);
    expect(any.include).toEqual(TERMS);
    expect(any.exclude).toBeUndefined();
    expect(any.fields).toEqual(["biology"]);
    expect(any.seed).toBe(9);
    const none = toSampleSpec({ name: "c", period: "baseline", terms: "none", n: 50 }, TERMS, BASE, 5);
    expect(none.include).toBeUndefined();
    expect(none.exclude).toEqual(TERMS);
  });

  it("S3: the recent period is the newest 52 firm weeks, its end the Sunday of the last", () => {
    const weeks = Array.from({ length: 70 }, (_, i) => {
      const d = new Date(Date.UTC(2025, 0, 6 + 7 * i));
      return { week_start: d.toISOString().slice(0, 10), provisional: i >= 62 };
    });
    const r = recentPeriod(weeks);
    expect(r.from).toBe(weeks[62 - 52]!.week_start);
    expect(r.to).toBe(new Date(Date.UTC(2025, 0, 6 + 7 * 61 + 6)).toISOString().slice(0, 10));
    expect(() => recentPeriod(weeks.slice(0, 30))).toThrow(/fewer than 52/);
  });

  it("S4: the local hint names whole phrases, plurals and hyphens, not a longer word", () => {
    expect(namedPhrases("We train neural networks with Machine-Learning methods.", TERMS)).toEqual(["machine learning", "neural network"]);
    expect(namedPhrases("The hyperactive learning curve", TERMS)).toEqual([]);
    expect(slug("Active learning!")).toBe("active-learning");
  });
});
