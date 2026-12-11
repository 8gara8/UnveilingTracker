// applyDraft() with the real rollbackIssue() (SPEC §8.7, "A rerun of D"): a --force rerun of a morning whose issue D is stored takes the issue
// out first, with the Learn piece only it published and the glossary terms that piece first defined, and the filing then validates as a stored
// record over a tree with no issue D. Lane B2's tests replace rollbackIssue() by a function that changes nothing; this file runs the two
// together, so nothing here mocks `@/lib/apply-issue`. Until the issue lane's body lands the foundation's stub throws "R3: not built", and the
// whole file is skipped; once it is in, the cases run for real.
//
// New for this project.

import { describe, expect, it } from "vitest";
import { rollbackIssue } from "@/lib/apply-issue";
import { applyDraft, paceInputOf, type ApplyInput, type StoredWorld } from "@/lib/apply";
import { byCodeUnit, compareFindingIds } from "@/lib/ids";
import type { LearnPiece } from "@/lib/schema/learn";
import type { Term } from "@/lib/schema/glossary";
import { editionDraft } from "@/fixtures/src/drafts";
import { editionMetrics, fixtureConfig } from "@/fixtures/src/inputs";
import { SAMPLE_COMMIT, worldPublished, worldState } from "@/fixtures/src/site";
import { normalizeUrl } from "@/lib/urls";
import { dayDraftOf } from "./helpers/day-world";
import { learnPiece, weeklyIssue } from "./helpers/front-content";

const config = fixtureConfig();
const clone = <T>(v: T): T => structuredClone(v);
// A Saturday (an issue is dated on one); the weekday sample edition is filed on it, which its data cutoff (Sunday 2026-10-11) allows.
const D = "2026-10-17";
const BODY = Array.from({ length: 16 }, () => "A preprint is a paper that is shared before a journal has checked it.").join(" ");
const text = { en: BODY, zh: null };

function input(world: StoredWorld): ApplyInput {
  const oracle = worldPublished("weekday");
  const draft = dayDraftOf(editionDraft("weekday"));
  draft.date = D;
  return {
    date: D, edition: "full", draft, world, config, pace: paceInputOf(editionMetrics("weekday")),
    publishedAt: `${D}T03:41:18+08:00`, runId: oracle.brief.provenance.run_id, codeCommit: SAMPLE_COMMIT,
  };
}

const term = (over: Partial<Term> & { id: string }): Term => ({
  en: { term: "ink reader", definition: "A made-up term only the Learn piece defined." }, zh: null, fields: ["humanities"], first_finding: null, first_learn: "a-card",
  first_date: D, ...over,
} as Term);

/** The world a first run of D leaves, then the issue D and its Learn piece (and the term the piece defined) added: what a rerun finds stored. */
function storedWithIssue(over: { piece?: LearnPiece; other?: LearnPiece; withTerm?: boolean } = {}): { first: ReturnType<typeof applyDraft>; world: StoredWorld } {
  const first = applyDraft(input({ ...clone(worldState("weekday")), archive: null }));
  const piece = over.piece ?? learnPiece("a-card", "concept", { text, published: D, first_used: D, updated: D });
  const learn = [piece, ...(over.other === undefined ? [] : [over.other])];
  const glossary = [...first.world.glossary, ...(over.withTerm === false ? [] : [term({ id: "ink-reader" })])].sort((a, b) => byCodeUnit(a.id, b.id));
  const world: StoredWorld = { ...clone(first.world), glossary, issues: [weeklyIssue(D, { learn: piece.id })], learn: learn.sort((a, b) => byCodeUnit(a.id, b.id)) };
  return { first, world };
}

/** False while `rollbackIssue()` is still the foundation's stub. */
const rollbackBuilt = ((): boolean => {
  try {
    rollbackIssue({ findings: [], glossary: [], corrections: [], reports: [], briefs: [], archive: null }, D);
    return true;
  } catch (e) {
    return !(e instanceof Error && e.message === "R3: not built");
  }
})();

describe.skipIf(!rollbackBuilt)("applyDraft over a stored issue D (the real rollbackIssue)", () => {
  it("takes the issue, the Learn piece only it published and that piece's term out, and files the same day as the first run did", () => {
    const { first, world } = storedWithIssue();
    const rerun = applyDraft(input(world));
    expect(rerun.issuesDropped).toEqual([D]);
    expect(rerun.learnDropped).toEqual(["a-card"]);
    expect(rerun.world.issues).toEqual([]);
    expect(rerun.world.learn).toEqual([]);
    expect(rerun.glossary).not.toBeNull();
    expect(rerun.glossary!.terms.map((t) => t.id)).not.toContain("ink-reader");
    expect(rerun.world.glossary.map((t) => t.id)).toEqual(first.world.glossary.map((t) => t.id));
    // The ids the first run gave its new findings are burned (§4.3): the rerun's drop them and number again after them.
    expect(rerun.dropped).toEqual(Object.values(first.ids).sort(compareFindingIds));
    expect(rerun.brief.items.length).toBe(first.brief.items.length);
    expect(rerun.validation.ok).toBe(true);
    expect(rerun.archiveIndex.issues).toEqual([]);
    expect(rerun.archiveIndex.learn).toEqual([]);
  });

  it("puts a stored Learn piece the issue first used back to unused, and writes it", () => {
    const other = learnPiece("b-card", "concept", { text, published: "2026-10-10", first_used: D, updated: D });
    const { world } = storedWithIssue({ piece: learnPiece("a-card", "concept", { text, published: "2026-10-10", first_used: D, updated: D }), other, withTerm: false });
    const rerun = applyDraft(input(world));
    expect(rerun.issuesDropped).toEqual([D]);
    expect(rerun.learnDropped).toEqual([]);
    expect(rerun.learn.map((p) => [p.id, p.first_used, p.updated])).toEqual([["a-card", null, "2026-10-10"]]);
    expect(rerun.world.learn!.map((p) => [p.id, p.first_used])).toEqual([["a-card", null], ["b-card", D]]);
    expect(rerun.archiveIndex.learn.map((r) => [r.id, r.first_used])).toEqual([["a-card", null], ["b-card", D]]);
    expect(rerun.validation.ok).toBe(true);
  });

  it("drops the dropped piece's source addresses from the archive index", () => {
    const url = "https://example.org/ut-sample/learn-source";
    const piece = learnPiece("a-card", "concept", {
      text, published: D, first_used: D, updated: D,
      sources: [{ id: "l1", kind: "lab_post", title: "A source", publisher: "Example", url, published_at: D, doi: null, seen_as: "fetched", added: D }],
    });
    const { first, world } = storedWithIssue({ piece, withTerm: false });
    const key = normalizeUrl(url);
    const withUrl: StoredWorld = { ...world, archive: { ...clone(first.archiveIndex), urls: { ...first.archiveIndex.urls, [key]: { first_cited: D, refs: ["learn/a-card"], sha256: null, hashed_at: null, last_check: null } } } };
    const rerun = applyDraft(input(withUrl));
    expect(Object.keys(rerun.archiveIndex.urls)).not.toContain(key);
    expect(rerun.validation.ok).toBe(true);
  });

  it("keeps a term only the dropped piece defined when a new finding of the rerun lists it: the finding becomes its first use, and the whole filing still validates", () => {
    const { world } = storedWithIssue();
    const inp = input(world);
    const nf = inp.draft.new_findings[0]!;
    (nf.terms as unknown[]).push({ new: false, id: "ink-reader" });
    const rerun = applyDraft(inp);
    expect(rerun.validation.ok).toBe(true);
    expect(rerun.learnDropped).toEqual(["a-card"]);
    expect(rerun.world.glossary.find((t) => t.id === "ink-reader")).toMatchObject({ first_finding: rerun.ids[nf.ref], first_learn: null, first_date: D });
    expect(rerun.glossary!.terms.map((t) => t.id)).toContain("ink-reader");
  });

  it("does nothing to a world with no issue D", () => {
    const { first } = storedWithIssue();
    const again = applyDraft(input(clone(first.world)));
    expect([again.issuesDropped, again.learnDropped, again.learn, again.issues]).toEqual([[], [], [], []]);
    expect(again.brief.items.length).toBe(first.brief.items.length);
  });
});
