// lib/schema/learn.ts (SPEC §4.16): the Learn piece, `content/learn/<id>.json`. A discovery and a concept card, built by
// hand, and a failing value for each constraint the schema itself holds: the keys, the id and kind formats and the dates in
// order. The word budgets and LEARN_BASIS are lib/rules'; inline data.

import { describe, expect, expectTypeOf, it } from "vitest";
import { jsonText } from "@/lib/json";
import type { L10n } from "@/lib/schema/common";
import { LearnPiece, LearnPieceBase, type LearnPiece as LearnPieceType } from "@/lib/schema/learn";
import { expectIssue, expectMutationFails, expectValid } from "./helpers/zod-issues";

const l = (en: string): L10n => ({ en, zh: null });

const KEYS = [
  "schema_version", "id", "kind", "title", "text", "based_on", "sources", "terms", "disclosure", "published", "first_used", "updated",
];

const lsource = (n: number) => ({
  id: `l${n}`, kind: "paper", title: "A made-up paper", publisher: "Example Journal", affiliation: null, url: `https://example.org/paper/${n}`,
  doi: null, published_at: "2026-11-20", seen_as: "pack", added: "2026-12-12",
});

const discovery = () => ({
  schema_version: 1,
  id: "how-a-proof-was-checked",
  kind: "discovery",
  title: l("How a proof was checked"),
  text: l("A retold discovery.\n\nA second short paragraph."),
  based_on: ["math-2026-0002", "math-2026-0001"],
  sources: [lsource(1), lsource(2)],
  terms: ["enzyme"],
  disclosure: false,
  published: "2026-12-12",
  first_used: null,
  updated: "2026-12-12",
});

const concept = () => ({
  ...discovery(),
  id: "what-is-a-preprint",
  kind: "concept",
  title: l("What is a preprint"),
  based_on: [],
  sources: [],
  terms: [],
  first_used: "2026-12-12",
});

describe("LearnPiece: the valid pieces", () => {
  it("accepts a discovery and a concept card, each through LearnPieceBase too", () => {
    for (const p of [discovery(), concept()]) {
      expectValid(LearnPiece, p);
      expectValid(LearnPieceBase, p);
    }
    expectValid(LearnPiece, { ...concept(), first_used: "2026-12-19", updated: "2026-12-19" });
    expectValid(LearnPiece, { ...discovery(), disclosure: true });
    expectValid(LearnPiece, { ...discovery(), sources: [{ ...lsource(1), kind: "post", affiliation: "Example Lab" }] });
  });

  it("keeps the keys in the spec's order, so a file printed through the schema is stable", () => {
    expect(Object.keys(LearnPieceBase.shape)).toEqual(KEYS);
    const shuffled = Object.fromEntries(Object.entries(discovery()).reverse());
    expect(Object.keys(LearnPiece.parse(shuffled))).toEqual(KEYS);
    expect(JSON.parse(jsonText(shuffled, LearnPiece)).id).toBe("how-a-proof-was-checked");
    expectTypeOf<LearnPieceType["kind"]>().toEqualTypeOf<"discovery" | "concept">();
  });
});

describe("LearnPiece: keys, nulls and unknown keys", () => {
  it("needs every key and refuses an unknown one", () => {
    for (const key of KEYS) expectMutationFails(LearnPiece, discovery(), (p) => delete p[key], key);
    expectMutationFails(LearnPiece, discovery(), (p) => { p.extra = 1; }, "", "Unrecognized key");
    expectMutationFails(LearnPiece, discovery(), (p) => { p.schema_version = 2; }, "schema_version");
  });

  it("allows a null only in first_used", () => {
    for (const key of KEYS.filter((k) => k !== "first_used")) expectMutationFails(LearnPiece, discovery(), (p) => { p[key] = null; }, key);
    expectValid(LearnPiece, { ...discovery(), first_used: null });
    expectMutationFails(LearnPiece, discovery(), (p) => { p.title.en = null; }, "title.en");
  });
});

describe("LearnPiece: the id, the kind, the lists and the sources", () => {
  it("has an id in kebab case of at most 60 characters, and one of the two kinds", () => {
    for (const bad of ["What Is", "what_is", "-what", "", "what is a preprint"]) expectMutationFails(LearnPiece, discovery(), (p) => { p.id = bad; }, "id");
    expectIssue(LearnPiece, { ...discovery(), id: "a".repeat(61) }, "id");
    expectMutationFails(LearnPiece, discovery(), (p) => { p.kind = "essay"; }, "kind");
  });

  it("lists finding ids and glossary term ids, each once", () => {
    expectMutationFails(LearnPiece, discovery(), (p) => { p.based_on = ["math-2026-0002", "math-2026-0002"]; }, "based_on");
    expectMutationFails(LearnPiece, discovery(), (p) => { p.based_on = ["x"]; }, "based_on.0");
    expectMutationFails(LearnPiece, discovery(), (p) => { p.terms = ["Enzyme"]; }, "terms.0");
    expectMutationFails(LearnPiece, discovery(), (p) => { p.terms = ["enzyme", "enzyme"]; }, "terms");
  });

  it("names its sources l1 to lN, never s or b", () => {
    expectValid(LearnPiece, { ...discovery(), sources: [lsource(1)] });
    for (const id of ["s1", "b1", "l0", "l01", "L1"]) {
      expectMutationFails(LearnPiece, discovery(), (p) => { p.sources[0].id = id; }, "sources.0.id");
    }
    expectMutationFails(LearnPiece, discovery(), (p) => { p.sources[0].kind = "zine"; }, "sources.0.kind");
    expectMutationFails(LearnPiece, discovery(), (p) => { p.sources[0].url = ""; }, "sources.0.url");
  });

  it("names an affiliation on a post and on no other source", () => {
    expectMutationFails(LearnPiece, discovery(), (p) => { p.sources[0].kind = "post"; }, "sources.0.affiliation");
    expectMutationFails(LearnPiece, discovery(), (p) => { p.sources[0].affiliation = "Example Lab"; }, "sources.0.affiliation");
  });
});

describe("LearnPiece: the dates", () => {
  it("has real dates, updated no earlier than published, and first_used no earlier than published", () => {
    expectMutationFails(LearnPiece, discovery(), (p) => { p.published = "2026-02-30"; }, "published");
    expectMutationFails(LearnPiece, discovery(), (p) => { p.updated = "2026-12-11"; }, "updated", "on or after published");
    expectMutationFails(LearnPiece, concept(), (p) => { p.first_used = "2026-12-11"; }, "first_used", "on or after published");
  });

  it("holds updated at or after first_used, since setting it changes the file", () => {
    expectMutationFails(LearnPiece, concept(), (p) => { p.first_used = "2026-12-19"; }, "updated", "first_used");
    expectValid(LearnPiece, { ...concept(), first_used: "2026-12-19", updated: "2026-12-20" });
  });
});
