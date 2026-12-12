// applyDraft() with the real rollbackIssue() (SPEC §8.7, "A rerun of D"): a --force rerun of a morning whose issue D is stored takes the issue
// out first, with the Learn piece only it published and the glossary terms that piece first defined, and the filing then validates as a stored
// record over a tree with no issue D. A plain rerun (the resume of a data-only day file, no `force`) keeps the issue, which was written from that
// very day file, unless the new day file's Breaking finding would break the issue's own rules (`issueStandsBeside()`), and then it replaces it
// as a forced run does. The tests of applyDraft() in tests/apply.test.ts replace rollbackIssue() by a function that changes nothing; this file runs
// the two together, so nothing here mocks `@/lib/apply-issue`.
//
// New for this project.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyDraft, issueStandsBeside, paceInputOf, type ApplyInput, type StoredWorld } from "@/lib/apply";
import { composeDataOnly } from "@/lib/data-only";
import { issueSectionsProblems } from "@/lib/rules/issues";
import type { DraftDay } from "@/lib/schema/draft";
import { Finding } from "@/lib/schema/finding";
import { byCodeUnit, compareFindingIds } from "@/lib/ids";
import type { LearnPiece } from "@/lib/schema/learn";
import type { Term } from "@/lib/schema/glossary";
import { editionDraft } from "@/fixtures/src/drafts";
import { editionMetrics, fixtureConfig } from "@/fixtures/src/inputs";
import { SAMPLE_COMMIT, worldPublished, worldState } from "@/fixtures/src/site";
import { normalizeUrl } from "@/lib/urls";
import { dayDraftOf } from "./helpers/day-world";
import { dayFile, learnPiece, specialIssue, weeklyIssue } from "./helpers/front-content";

const config = fixtureConfig();
const clone = <T>(v: T): T => structuredClone(v);
// A Saturday (an issue is dated on one); the weekday sample edition is filed on it, which its data cutoff (Sunday 2026-10-11) allows.
const D = "2026-10-17";
const BODY = Array.from({ length: 16 }, () => "A preprint is a paper that is shared before a journal has checked it.").join(" ");
const text = { en: BODY, zh: null };

/** The input of a filing of D over `world`: the sample weekday's day draft, a replacing run (`--force`) unless `over` says otherwise. */
function input(world: StoredWorld, over: Partial<ApplyInput> = {}): ApplyInput {
  const oracle = worldPublished("weekday");
  const draft = dayDraftOf(editionDraft("weekday"));
  draft.date = D;
  return {
    date: D, edition: "full", draft, world, config, pace: paceInputOf(editionMetrics("weekday")),
    publishedAt: `${D}T03:41:18+08:00`, runId: oracle.brief.provenance.run_id, codeCommit: SAMPLE_COMMIT, force: true, ...over,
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

describe("applyDraft over a stored issue D (the real rollbackIssue)", () => {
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

// ── A plain rerun keeps the issue; a forced one replaces it (SPEC §8.7 "A rerun of D") ────────────

/** A Saturday whose filing failed, its issue written from the data-only day file: the stored world a plain rerun finds (the Learn piece and its term included). */
function dataOnlyWithIssue(): { world: StoredWorld; piece: LearnPiece } {
  const oracle = worldPublished("weekday");
  const base: StoredWorld = { ...clone(worldState("weekday")), archive: null };
  const dataOnly = composeDataOnly({
    date: D, config, world: base, pace: paceInputOf(editionMetrics("weekday")), script: [], intake: null, publishedAt: `${D}T03:25:00+08:00`,
    runId: oracle.brief.provenance.run_id, codeCommit: SAMPLE_COMMIT,
  });
  expect(dataOnly.brief.edition).toBe("data_only");
  const piece = learnPiece("a-card", "concept", { text, published: D, first_used: D, updated: D });
  const glossary = [...dataOnly.world.glossary, term({ id: "ink-reader" })].sort((a, b) => byCodeUnit(a.id, b.id));
  return { world: { ...clone(dataOnly.world), glossary, issues: [weeklyIssue(D, { learn: piece.id })], learn: [piece] }, piece };
}

/** A filing that files nothing, so no finding is Breaking and the issue (which lists no development) has nothing to disagree with. */
const quietDraft = (): DraftDay => ({
  ...dayDraftOf(editionDraft("weekday")), date: D, items: [], new_findings: [], returning: [], rung_changes: [], corrections: [], report_decisions: [], sources: [],
});

describe("a plain rerun of a Saturday whose filing failed but whose issue published", () => {
  it("keeps the issue, its Learn piece and the term that piece defined: nothing is dropped and the archive index still lists them", () => {
    const { world, piece } = dataOnlyWithIssue();
    const rerun = applyDraft(input(world, { draft: quietDraft(), force: undefined }));
    expect(rerun.brief).toMatchObject({ edition: "full", breaking: null });
    expect(rerun.issuesDropped).toEqual([]);
    expect(rerun.learnDropped).toEqual([]);
    expect(rerun.learn).toEqual([]);
    expect(rerun.issues).toEqual([]);
    expect(rerun.world.issues!.map((x) => x.id)).toEqual([D]);
    expect(rerun.world.learn!.map((x) => x.id)).toEqual([piece.id]);
    expect(rerun.world.glossary.map((t) => t.id)).toContain("ink-reader");
    expect(rerun.glossary).toBeNull();
    expect(rerun.archiveIndex.issues.map((r) => r.id)).toEqual([D]);
    expect(rerun.archiveIndex.learn.map((r) => r.id)).toEqual([piece.id]);
    expect(rerun.validation.ok).toBe(true);
  });

  it("`force: false` is a plain rerun too", () => {
    const { world } = dataOnlyWithIssue();
    expect(applyDraft(input(world, { draft: quietDraft(), force: false })).issuesDropped).toEqual([]);
  });

  it("replaces both with --force: the issue, the piece only it published and the term it defined go, exactly as over a full edition", () => {
    const { world, piece } = dataOnlyWithIssue();
    const rerun = applyDraft(input(world, { draft: quietDraft(), force: true }));
    expect(rerun.issuesDropped).toEqual([D]);
    expect(rerun.learnDropped).toEqual([piece.id]);
    expect(rerun.world.issues).toEqual([]);
    expect(rerun.world.learn).toEqual([]);
    expect(rerun.glossary!.terms.map((t) => t.id)).not.toContain("ink-reader");
    expect(rerun.archiveIndex.issues).toEqual([]);
    expect(rerun.validation.ok).toBe(true);
  });

  it("replaces the issue as a forced run does when the new day file's Breaking finding is none of its developments: the filing would otherwise end beside an issue ISSUE_SECTIONS refuses", () => {
    const { world, piece } = dataOnlyWithIssue();
    // The sample weekday's filing makes a new Landmark Breaking; the issue, written from the data-only day file, could not list a finding the filing creates.
    const rerun = applyDraft(input(world, { force: undefined }));
    expect(rerun.brief.breaking).not.toBeNull();
    expect(rerun.issuesDropped).toEqual([D]);
    expect(rerun.learnDropped).toEqual([piece.id]);
    expect(rerun.world.issues).toEqual([]);
    expect(rerun.validation.ok).toBe(true);
    // The composition done again is a forced run's, whole: the same records and writes as `--force` over the same stored world, and the first
    // composition changed nothing it could have carried into the second (the input world and draft are the caller's).
    expect(JSON.stringify(rerun)).toBe(JSON.stringify(applyDraft(input(dataOnlyWithIssue().world, { force: true }))));
  });

  it("is judged by the stored-record rules' own function: the issue it replaces would have drawn ISSUE_SECTIONS for the day file's Breaking finding", () => {
    const { world } = dataOnlyWithIssue();
    const forced = applyDraft(input(world));
    const breaking = forced.brief.breaking!;
    expect(breaking).toBeTruthy();
    const problems = issueSectionsProblems(world.issues![0]!, { weekFindings: null, breaking: [breaking], earlierLearn: [] });
    expect(problems.map((x) => x.path)).toEqual(["developments"]);
    expect(problems[0]!.message).toContain(breaking);
  });
});

describe("issueStandsBeside: what a new day file can change under a stored weekly issue", () => {
  const sample = worldState("weekday");
  const field = sample.findings[0]!.field;
  /** `n` findings of one field, ids `f-1` to `f-n` (only the id and the field are read). */
  const findingsOf = (ids: readonly string[]): Finding[] => ids.map((id) => ({ ...clone(sample.findings[0]!), id, field }));
  const development = (id: string): Record<string, unknown> => ({ finding_id: id, text: { en: "A line.", zh: null }, field, significance: "major", rung: "checked", route: null });
  const issueWith = (ids: readonly string[]) => weeklyIssue(D, { developments: ids.map(development) });
  const days = (...breaking: [string, string | null][]) => breaking.map(([date, id]) => dayFile(date, { breaking: id }));
  const ids = ["bio-2026-0201", "bio-2026-0202", "bio-2026-0203", "bio-2026-0204"];

  it("is true when no day file of the window is Breaking, and when the Breaking one is a development", () => {
    expect(issueStandsBeside(issueWith([]), { briefs: days([D, null]), findings: findingsOf(ids), corrections: [] })).toBe(true);
    expect(issueStandsBeside(issueWith([ids[0]!]), { briefs: days(["2026-10-15", ids[0]!], [D, null]), findings: findingsOf(ids), corrections: [] })).toBe(true);
  });

  it("is false when a day file of the window is Breaking and the issue does not list that finding", () => {
    expect(issueStandsBeside(issueWith([]), { briefs: days([D, ids[0]!]), findings: findingsOf(ids), corrections: [] })).toBe(false);
    expect(issueStandsBeside(issueWith([ids[1]!]), { briefs: days(["2026-10-15", ids[0]!]), findings: findingsOf(ids), corrections: [] })).toBe(false);
  });

  it("ignores a day file outside the window, and has no rule for a special issue", () => {
    expect(issueStandsBeside(issueWith([]), { briefs: days(["2026-10-09", ids[0]!]), findings: findingsOf(ids), corrections: [] })).toBe(true);
    expect(issueStandsBeside(specialIssue("2026-12-20"), { briefs: days([D, ids[0]!]), findings: findingsOf(ids), corrections: [] })).toBe(true);
  });

  it("is false when more Breaking findings of one field than the cap fill the field and the issue lists another of it (ISSUE_FIELD_CAP)", () => {
    const four = ids.slice(0, 4);
    const briefs = days(["2026-10-12", four[0]!], ["2026-10-13", four[1]!], ["2026-10-14", four[2]!], ["2026-10-15", four[3]!]);
    const other = "bio-2026-0299";
    const findings = findingsOf([...four, other]);
    expect(issueStandsBeside(issueWith(four), { briefs, findings, corrections: [] })).toBe(true);
    expect(issueStandsBeside(issueWith([...four, other]), { briefs, findings, corrections: [] })).toBe(false);
  });
});

// ── A catch-up finding the day file listed is not a finding D first published ────────────────────

describe("a --force rerun of a day that listed a catch-up finding as an item (the real rollbackEdition)", () => {
  // The sample's catch-up finding (first published 2026-03-12, `catch_up` true, no first brief and no briefs): the catch-up, not a morning, published it.
  const catchUp = (): Finding => Finding.parse(JSON.parse(fs.readFileSync(path.join(process.cwd(), "fixtures", "site-content", "findings", "bio-2026-0161.json"), "utf8")));
  const draftOf = (id: string, sourceId: string): DraftDay => ({
    ...quietDraft(), items: [id], new_findings: [],
    returning: [{ finding_id: id, update: "The authors posted a note about the second figure.", source_ids: [sourceId], rung: null, released: [] }],
  } as DraftDay);
  const worldWith = (f: Finding): StoredWorld => ({ ...clone(worldState("weekday")), archive: null, findings: [...worldState("weekday").findings, f] });

  it("keeps the finding and its file: the rerun files the same item again over it, and the finding is never in `dropped`", () => {
    const f = catchUp();
    const inp = input(worldWith(f), { draft: draftOf(f.id, f.sources[0]!.id), force: false });
    const first = applyDraft(inp);
    expect(first.world.findings.find((x) => x.id === f.id)).toMatchObject({ catch_up: true, first_brief: D, briefs: [D] });
    const rerun = applyDraft({ ...inp, world: first.world, force: true });
    expect(rerun.dropped).toEqual([]);
    expect(rerun.world.findings.find((x) => x.id === f.id)).toMatchObject({ catch_up: true, history: false, first_brief: D, briefs: [D] });
    expect(rerun.brief.items.map((x) => x.finding_id)).toEqual([f.id]);
    expect(rerun.validation.ok).toBe(true);
  });

  it("keeps it too when the rerun's draft no longer names it: only D leaves its briefs, and its entries of the catch-up stay", () => {
    const f = catchUp();
    const first = applyDraft(input(worldWith(f), { draft: draftOf(f.id, f.sources[0]!.id), force: false }));
    const rerun = applyDraft(input(first.world, { draft: quietDraft(), force: true }));
    expect(rerun.dropped).toEqual([]);
    const kept = rerun.world.findings.find((x) => x.id === f.id)!;
    expect(kept).toMatchObject({ catch_up: true, first_brief: null, briefs: [] });
    expect(kept.rung_history).toEqual(f.rung_history);
    expect(rerun.validation.ok).toBe(true);
  });
});

// ── A catch-up finding a day file first files is judged like a seed (SPEC §4.12 "Stored records") ───

describe("a day file that first files a catch-up finding: only the text the edition gives it is judged", () => {
  // The catch-up judged the finding whole when it stored it (SPEC §8.14), so its explainer is an archived record from its first brief on, as a Ledger seed's
  // is. A hype word that the list gained after the push, and that the stored explainer holds ("malaria"), must not stop the edition that files the finding.
  const catchUp = (): Finding => Finding.parse(JSON.parse(fs.readFileSync(path.join(process.cwd(), "fixtures", "site-content", "findings", "bio-2026-0161.json"), "utf8")));
  const HYPE = "malaria";
  const drifted = { ...config, hypeWords: { ...config.hypeWords, en: [...config.hypeWords.en, HYPE] } } as typeof config;
  const draftOf = (f: Finding, update: string, over: Partial<DraftDay["sources"][number]> = {}): DraftDay => ({
    ...quietDraft(), items: [f.id], new_findings: [],
    returning: [{ finding_id: f.id, update, source_ids: ["b1"], rung: null, released: [] }],
    sources: [{ id: "b1", kind: "preprint", title: "A note on the second figure", publisher: "arXiv", url: "https://arxiv.org/abs/2610.00001", doi: null, published_at: D, affiliation: null, ...over }],
  } as DraftDay);
  const worldWith = (f: Finding): StoredWorld => ({ ...clone(worldState("weekday")), archive: null, findings: [...worldState("weekday").findings, f] });
  const refusal = (run: () => unknown): { code: string; message: string } => {
    try {
      run();
    } catch (e) {
      return { code: (e as { code?: string }).code ?? "", message: (e as Error).message };
    }
    throw new Error("the edition was applied");
  };
  const NOTE = "The authors posted a note about the second figure.";

  it("the stored explainer is not read as new text: the first run and the --force rerun both publish, on a list that gained a word the explainer holds", () => {
    const f = catchUp();
    expect(JSON.stringify(f.explainer)).toContain(HYPE);
    expect(config.hypeWords.en).not.toContain(HYPE);
    const inp = input(worldWith(f), { draft: draftOf(f, NOTE), config: drifted, force: false });
    const first = applyDraft(inp);
    expect(first.validation.ok).toBe(true);
    // What is stored is as before: the finding keeps `catch_up`, gets D as its first brief and its note, and its explainer is the catch-up's.
    const filed = first.world.findings.find((x) => x.id === f.id)!;
    expect(filed).toMatchObject({ catch_up: true, history: false, first_brief: D, briefs: [D], updated: D });
    expect(filed.since_then.map((n) => n.date)).toEqual([D]);
    expect(filed.explainer).toEqual(f.explainer);
    const rerun = applyDraft({ ...inp, world: first.world, force: true });
    expect(rerun.validation.ok).toBe(true);
    expect(rerun.dropped).toEqual([]);
    expect(rerun.world.findings.find((x) => x.id === f.id)).toMatchObject({ catch_up: true, first_brief: D, briefs: [D] });
  });

  it("still judges what the edition gives it: a note with the hype word, and a source that is no primary record, are refused at their own paths", () => {
    const f = catchUp();
    const note = refusal(() => applyDraft(input(worldWith(f), { draft: draftOf(f, `The authors posted a ${HYPE} note about the second figure.`), config: drifted, force: false })));
    expect(note.code).toBe("STORED_INVALID");
    expect(note.message).toMatch(/HYPE_WORDS at findings\/bio-2026-0161\.json: since_then\[0\]\.text/);
    expect(note.message).not.toMatch(/explainer|title\.en/);
    // The drift is no part of this case: a source that is press, on today's config, is refused in the stored finding as the edition gave it.
    const press = { url: "https://www.nytimes.com/2026/10/17/science/ut-sample.html" };
    const source = refusal(() => applyDraft(input(worldWith(f), { draft: draftOf(f, NOTE, press), config, force: false })));
    expect(source.code).toBe("STORED_INVALID");
    expect(source.message).toMatch(/PRIMARY_ONLY at findings\/bio-2026-0161\.json: sources\[1\]/);
    // The same filing with a primary source is applied: the refusal above is the new source's, not the finding's.
    expect(applyDraft(input(worldWith(f), { draft: draftOf(f, NOTE), config, force: false })).validation.ok).toBe(true);
  });

  it("judges a finding the catch-up did not publish whole when the day file first files it, as before", () => {
    // The same record with `catch_up` false is an ordinary new finding of D (a first brief D, no seed): its explainer is judged whole, so the word is refused there.
    const f = { ...catchUp(), catch_up: false, ledger_frame: null, first_published: D, id: "bio-2026-0161" } as Finding;
    const err = refusal(() => applyDraft(input(worldWith({ ...f, rung_history: f.rung_history.map((r) => ({ ...r, by: "agent" as const })) }), { draft: draftOf(f, NOTE), config: drifted, force: false })));
    expect(err.code).toBe("STORED_INVALID");
    expect(err.message).toMatch(/HYPE_WORDS at findings\/bio-2026-0161\.json: explainer\./);
  });
});

// ── A term that a finding stored after the first run lists ─────────────────────────────────────

describe("a --force rerun that would take out a term another stored finding lists", () => {
  it("is refused with TERM_IN_USE naming the term, its first finding and the finding that lists it, and nothing is composed", () => {
    const first = applyDraft(input({ ...clone(worldState("weekday")), archive: null }, { force: false }));
    const defined = first.world.glossary.find((t) => t.first_date === D && t.first_finding !== null);
    expect(defined, "the sample filing defines a term").toBeDefined();
    // A finding that stays (shown by an earlier edition) lists it, as a catch-up finding stored the same morning would.
    const lister = "soc-2026-0145";
    const world: StoredWorld = { ...clone(first.world), findings: first.world.findings.map((f) => (f.id === lister ? { ...f, terms: [...f.terms, defined!.id] } : f)) };
    let err: unknown = null;
    try {
      applyDraft(input(world));
    } catch (e) {
      err = e;
    }
    expect(err).toMatchObject({ name: "ApplyError", code: "TERM_IN_USE" });
    const message = (err as Error).message;
    expect(message).toContain(defined!.id);
    expect(message).toContain(defined!.first_finding!);
    expect(message).toContain(lister);
    // Without that finding listing it, the same rerun is applied.
    expect(applyDraft(input(clone(first.world))).validation.ok).toBe(true);
  });
});
