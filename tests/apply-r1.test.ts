// What R1 adds to applyDraft() and its helpers (lib/apply.ts; SPEC §4.3, §4.16): the route and checks of a rung entry, `big_if_holds`,
// `catch_up`, a source's `affiliation`, the released artefacts of a returning entry, the five correction targets, and the `issues` and
// `learn` lists of the archive index. The case names quote the spec's wording.
//
// The fixture drafts of fixtures/src/drafts.ts are written in the shape of the version before R1, so this file keeps its own copy of the
// weekday draft with the keys R1 makes required (`upgraded()`): the draft schema's `parse` is let through for that one builder, then the
// real schema checks the upgraded draft itself. Nothing here reads a fixture that the redesign has still to rebuild. From R3 a run files a
// day draft (SPEC §4.5): `run()` turns the upgraded weekday draft into one (`dayDraftOf()`, the story filed as an item), so every case still
// reads the same findings, sources and corrections.
//
// New for this project.

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/schema/draft", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/schema/draft")>();
  return { ...real, DraftBrief: Object.assign(Object.create(real.DraftBrief), { parse: (x: unknown) => x }) };
});

import { editionDraft } from "@/fixtures/src/drafts";
import { fixtureConfig } from "@/fixtures/src/inputs";
import { worldState } from "@/fixtures/src/site";
import {
  ApplyError, applyDraft, issueComputed, issueRow, learnRow, missingPaceInput, rollbackEdition, sortIssueRows, sortLearnRows, updateArchiveIndex,
  type ApplyInput, type ContentChanges, type StoredWorld,
} from "@/lib/apply";
import { composeDataOnly } from "@/lib/data-only";
import { Brief, DayFile } from "@/lib/schema/brief";
import { DraftBrief } from "@/lib/schema/draft";
import { Finding } from "@/lib/schema/finding";
import { Term } from "@/lib/schema/glossary";
import { Issue } from "@/lib/schema/issue";
import { LearnPiece } from "@/lib/schema/learn";
import type { ArchiveIndex } from "@/lib/schema/misc";
import { countWords } from "@/lib/text";
import { normalizeUrl } from "@/lib/urls";
import { REMOVED_BEFORE, REMOVED_TEXT } from "@/lib/vocab";
import { dayDraftOf } from "./helpers/day-world";

// `applyDraft()` calls `rollbackIssue()` of lib/apply-issue.ts first (SPEC §8.7); it changes nothing when no issue D is stored, which is every case below.
vi.mock("@/lib/apply-issue", () => ({
  applyIssue: vi.fn(() => { throw new Error("applyIssue is not under test here"); }),
  rollbackIssue: vi.fn((world: StoredWorld) => ({ world, issuesDropped: [], learnDropped: [], learnRewritten: [], termsDropped: [] })),
}));

const config = fixtureConfig();
const clone = <T>(v: T): T => structuredClone(v);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

const RUN_ID = "20261014-031500";
const COMMIT = "a".repeat(40);

/** The weekday draft of the fixture world, with the keys R1 makes required: a route and no checks on each rung entry, no release, no affiliation. */
function upgraded(): DraftBrief {
  const d = editionDraft("weekday") as Loose;
  for (const f of d.new_findings) {
    f.big_if_holds = null;
    for (const r of f.rung_history) {
      const kind = f.sources.find((x: Loose) => x.id === r.source_id).kind as string;
      r.route = r.rung === "checked" ? (kind === "paper" ? "peer_review" : "record") : r.rung === "confirmed" ? "independent_paper" : null;
      r.checks = [];
    }
    for (const s of f.sources) s.affiliation = null;
    for (const r of f.reactions) r.affiliation ??= null;
    f.artefacts.released ??= [];
  }
  for (const r of d.returning) {
    r.released = [];
    if (r.rung) Object.assign(r.rung, { route: r.rung.rung === "confirmed" ? "independent_paper" : null, checks: [] });
  }
  for (const r of d.rung_changes) Object.assign(r.rung, { route: r.rung.rung === "confirmed" ? "independent_paper" : null, checks: [] });
  for (const c of d.corrections) Object.assign(c, { issue_id: null, learn_id: null });
  for (const s of d.sources) s.affiliation ??= null;
  return DraftBrief.parse(d);
}

/** The stored records before the weekday edition, read through today's schemas so each key R1 added reads its default. */
function world(): StoredWorld {
  const st = worldState("weekday") as Loose;
  return {
    findings: st.findings.map((f: unknown) => Finding.parse(f)),
    glossary: st.glossary.map((t: unknown) => Term.parse({ first_learn: null, ...(t as object) })),
    corrections: st.corrections,
    reports: st.reports,
    briefs: st.briefs.map((b: unknown) => Brief.parse(b)),
    archive: null,
  } as StoredWorld;
}

const inputOf = (draft: DraftBrief, w: StoredWorld, over: Partial<ApplyInput> = {}): ApplyInput => ({
  date: draft.date, edition: "full", draft: dayDraftOf(draft), world: w, config, pace: missingPaceInput(draft.date), publishedAt: `${draft.date}T03:30:00+08:00`,
  runId: RUN_ID, codeCommit: COMMIT, ...over,
});
const run = (draft: DraftBrief, w: StoredWorld, over: Partial<ApplyInput> = {}): ContentChanges => applyDraft(inputOf(draft, w, over));
const fail = (fn: () => unknown): ApplyError => {
  try {
    fn();
  } catch (err) {
    if (err instanceof ApplyError) return err;
    throw err;
  }
  throw new Error("expected an ApplyError");
};
const findingOf = (w: { findings: readonly Finding[] }, id: string): Finding => w.findings.find((f) => f.id === id)!;

// ── A new finding (SPEC §4.12) ───────────────────────────────────────────────────────────────

describe("a new finding's R1 keys", () => {
  const draft = upgraded();
  const m = run(draft, world());
  const created = m.findings.filter((f) => f.first_brief === draft.date && !f.history);

  it("writes each rung entry's route and checks as the draft names them", () => {
    expect(created.length).toBe(draft.new_findings.length);
    const routes = created.flatMap((f) => f.rung_history.map((r) => [r.rung, r.route]));
    expect(routes).toContainEqual(["checked", "peer_review"]);
    expect(routes).toContainEqual(["checked", "record"]);
    expect(routes).toContainEqual(["confirmed", "independent_paper"]);
    expect(routes).toContainEqual(["preprint", null]);
    for (const f of created) for (const r of f.rung_history) expect(r.checks).toEqual([]);
  });

  it("writes route null as a key (not an absent one) on an entry that has no route", () => {
    const preprint = created.flatMap((f) => f.rung_history).find((r) => r.rung === "preprint")!;
    expect("route" in preprint).toBe(true);
    expect(preprint.route).toBeNull();
  });

  it("writes catch_up false, big_if_holds null and affiliation null on a finding the draft leaves them off", () => {
    for (const f of created) {
      expect(f.catch_up).toBe(false);
      expect(f.big_if_holds).toBeNull();
      for (const s of f.sources) expect(s.affiliation).toBeNull();
    }
  });

  it("writes a draft's big_if_holds as an English text with no Chinese", () => {
    const d = clone(draft) as Loose;
    const target = d.new_findings.find((f: Loose) => f.rung_history.at(-1).rung === "preprint")!;
    target.big_if_holds = "A repeat run in another lab would settle whether the effect is real.";
    const out = run(d, world());
    const f = out.findings.find((x) => x.title.en === target.title)!;
    expect(f.big_if_holds).toEqual({ en: "A repeat run in another lab would settle whether the effect is real.", zh: null });
  });

  it("writes a source's affiliation as the draft names it", () => {
    const d = clone(draft) as Loose;
    const target = d.new_findings[0];
    target.sources[0].affiliation = null;
    const out = run(d, world());
    expect(out.findings.find((x) => x.title.en === target.title)!.sources[0]!.affiliation).toBeNull();
  });

  it("is a day file the day schema accepts, with 0 stored-record errors", () => {
    expect(DayFile.safeParse(m.brief).success).toBe(true);
    expect(m.validation.ok).toBe(true);
    expect(m.validation.errors).toEqual([]);
  });
});

// ── Older records stay as they were (SPEC §4.12, §4.16 "no rewrite") ───────────────────────────────

describe("a record stored before R1 is not rewritten", () => {
  it("leaves a stored rung entry without a route key when the edition rewrites its finding", () => {
    const w = world();
    const older = w.findings.find((f) => f.rung_history.length > 0)!;
    expect(older.rung_history.every((r) => r.route === undefined)).toBe(true);
    const m = run(upgraded(), w);
    const touched = m.findings.filter((f) => f.id === older.id);
    for (const f of touched) for (const r of f.rung_history.filter((x) => older.rung_history.some((o) => o.recorded === x.recorded && o.rung === x.rung && o.source_id === x.source_id))) {
      expect(r.route, `${f.id} ${r.rung}`).toBeUndefined();
    }
  });

  it("writes no finding the edition does not name", () => {
    const w = world();
    const m = run(upgraded(), w);
    const named = new Set(m.findings.map((f) => f.id));
    expect(named.size).toBeLessThan(w.findings.length + m.findings.length);
    for (const f of w.findings) if (!named.has(f.id)) expect(m.world.findings.find((x) => x.id === f.id)).toEqual(f);
  });

  it("leaves the archive index with empty issues and learn lists when the world holds none", () => {
    const m = run(upgraded(), world());
    expect(m.archiveIndex.issues).toEqual([]);
    expect(m.archiveIndex.learn).toEqual([]);
    expect(m.issues).toEqual([]);
    expect(m.learn).toEqual([]);
  });
});

// ── A returning entry's released artefacts (SPEC §4.4 "Open") ─────────────────────────────────────

describe("a returning entry's released artefacts", () => {
  const RELEASE = "https://zenodo.org/records/99900003";

  /** The upgraded draft whose first returning entry also cites the brief's dataset source (Zenodo, one of its Also noted links) and lists it as released. */
  function releasing(): DraftBrief {
    const d = clone(upgraded());
    const dataset = d.sources.find((x) => x.url === RELEASE)!;
    d.returning[0]!.source_ids = [...d.returning[0]!.source_ids, dataset.id];
    d.returning[0]!.released = [RELEASE];
    return d;
  }
  const idOf = (d: DraftBrief): string => d.returning[0]!.finding_id;

  it("appends the URLs a returning entry lists to the finding's artefacts.released", () => {
    const d = releasing();
    const m = run(d, world());
    expect(findingOf(m.world, idOf(d)).artefacts.released.map(normalizeUrl)).toEqual([normalizeUrl(RELEASE)]);
  });

  it("leaves artefacts.released as stored when the entry lists none", () => {
    const d = upgraded();
    const w = world();
    const before = clone(findingOf(w, idOf(d)).artefacts.released);
    const m = run(d, w);
    expect(findingOf(m.world, idOf(d)).artefacts.released).toEqual(before);
  });

  it("holds a URL once when the entry lists it twice or a rerun lists it again", () => {
    const d = releasing();
    d.returning[0]!.released = [RELEASE, RELEASE];
    const first = run(d, world());
    expect(findingOf(first.world, idOf(d)).artefacts.released).toHaveLength(1);
    const again = run(d, first.world as StoredWorld);
    expect(findingOf(again.world, idOf(d)).artefacts.released).toHaveLength(1);
  });

  it("takes a release off again when a --force rerun no longer cites the source that carried it", () => {
    const first = run(releasing(), world());
    expect(findingOf(first.world, idOf(upgraded())).artefacts.released).toHaveLength(1);
    const second = run(upgraded(), first.world as StoredWorld);
    expect(findingOf(second.world, idOf(upgraded())).artefacts.released).toEqual([]);
  });
});

describe("rollbackEdition() and the R1 keys", () => {
  const stored = (): Finding => {
    const f = clone(findingOf(world(), "math-2026-0131"));
    return f;
  };

  it("keeps a source a rung entry's check cites, so a check never loses its post", () => {
    const f = stored();
    const date = "2026-10-14";
    const post = { ...clone(f.sources[0]!), id: `s${f.sources.length + 1}`, added: date, seen_as: "fetched" as const };
    f.sources.push(post);
    f.rung_history.push({ ...clone(f.rung_history.at(-1)!), by: "script", recorded: "2026-10-13", checks: [{ source_id: post.id, quote: "I reran it and it held." }] });
    const findings = new Map([[f.id, f]]);
    rollbackEdition(findings, new Map(), date);
    expect(findings.get(f.id)!.sources.some((s) => s.id === post.id)).toBe(true);
  });

  it("takes a release off with the source an earlier run added for it, and keeps a release another source holds", () => {
    const f = stored();
    const date = "2026-10-14";
    const added = { ...clone(f.sources[0]!), id: `s${f.sources.length + 1}`, url: "https://example.org/ut-sample/released-code", added: date, seen_as: "fetched" as const };
    f.sources.push(added);
    f.artefacts.released = [added.url, f.sources[0]!.url];
    f.briefs = [date];
    f.rung_history.push({ ...clone(f.rung_history.at(-1)!), by: "agent", recorded: date, source_id: added.id });
    f.first_brief = f.briefs[0]!;
    f.history = true;
    const findings = new Map([[f.id, f]]);
    rollbackEdition(findings, new Map(), date);
    const out = findings.get(f.id)!;
    expect(out.sources.some((s) => s.id === added.id)).toBe(false);
    expect(out.artefacts.released).toEqual([f.sources[0]!.url]);
  });

  it("keeps every release when no source was taken off", () => {
    const f = stored();
    f.artefacts.released = [f.sources[0]!.url];
    f.briefs = ["2026-10-14"];
    f.first_brief = "2026-10-14";
    f.history = true;
    f.since_then.push({ ...clone(f.since_then[0] ?? { date: "2026-10-14", text: { en: "A note.", zh: null }, source_ids: [f.sources[0]!.id] }), date: "2026-10-14" });
    const findings = new Map([[f.id, f]]);
    rollbackEdition(findings, new Map(), "2026-10-14");
    expect(findings.get(f.id)!.artefacts.released).toEqual([f.sources[0]!.url]);
  });

  it("keeps a term that has no first finding, whoever is dropped", () => {
    const t = clone(world().glossary[0]!);
    t.first_finding = null;
    t.first_learn = "what-is-a-preprint";
    t.first_date = "2026-10-14";
    const glossary = new Map([[t.id, t]]);
    const out = rollbackEdition(new Map(), glossary, "2026-10-14");
    expect(out.termsDropped).toBe(false);
    expect(glossary.has(t.id)).toBe(true);
  });
});

// ── Corrections on the five targets (SPEC §4.5, the correction path paragraph; §4.10 "A correction never moves a snapshot") ─────────────────────────

/** `n` short plain sentences of ten words, in paragraphs of five, as a Learn concept card of about 10 n words reads. */
const TEXT_OF = (n: number): string =>
  Array.from({ length: n }, (_, i) => `Each small step of a careful proof is checked by hand today${i % 2 === 0 ? "" : " too"}.`.replace(/\.$/, ".")).reduce((out, line, i) => `${out}${i === 0 ? "" : i % 5 === 0 ? "\n\n" : " "}${line}`, "");

/** A stored special issue that lists one finding of the world, as the issue's own snapshot keeps it. */
function storedIssue(w: StoredWorld): Issue {
  const f = findingOf(w, "math-2026-0131");
  return Issue.parse({
    schema_version: 1, id: "2026-spring", format: "special", date: "2026-10-10", covers: { from: "2026-03-01", to: "2026-05-31" },
    languages: { en: true, zh: false }, published_at: "2026-10-10T03:30:00+08:00", late: false,
    week: { en: "A look back at the spring.", zh: null },
    developments: [{
      finding_id: f.id, text: { en: "The proof of the tiling result was posted in the spring. A journal later checked it and printed it.", zh: null }, field: f.field, significance: f.significance, rung: f.rung,
      route: f.rung_history.at(-1)!.route ?? null,
    }],
    ladder: [], waiting: [], waiting_total: 0,
    trend: { text: { en: "The share of AI-aided papers rose a little.", zh: null }, chart: null, metrics_file: "metrics/2026-10-09.json" },
    learn: null, didnt_hold: [], disclosure: [], status_note: null,
    computed: { word_count: 0, zh_chars: null, development_count: 1 },
    provenance: { run_id: "20261010-031500", code_commit: COMMIT, data_cutoff: "2026-10-04" },
  });
}

/** A stored concept card that cites one source of its own. */
function storedLearn(w: StoredWorld): LearnPiece {
  const src = clone(findingOf(w, "math-2026-0131").sources[0]!);
  return LearnPiece.parse({
    schema_version: 1, id: "what-is-a-proof", kind: "concept", title: { en: "What is a proof", zh: null }, text: { en: TEXT_OF(24), zh: null },
    based_on: [], sources: [{ ...src, id: "l1", affiliation: null }], terms: [], disclosure: false, published: "2026-10-10", first_used: null, updated: "2026-10-10",
  });
}

describe("a correction's five targets", () => {
  const base = (): DraftBrief => upgraded();
  const withCorrection = (c: Record<string, unknown>): DraftBrief => {
    const d = clone(base());
    d.corrections = [...d.corrections, c as never];
    return d;
  };
  const target = { finding_id: null, edition_date: null, term_id: null, issue_id: null, learn_id: null };
  const removal = { type: "removed", after: REMOVED_TEXT.en, reason: "The text names a method we should not publish.", source_url: null, report_id: null };

  it("files the draft's own correction with issue_id and learn_id null on the stored record and on the brief's line", () => {
    const m = run(base(), world());
    const fresh = m.world.corrections.filter((c) => c.date === base().date);
    expect(fresh.length).toBeGreaterThan(0);
    for (const c of fresh) expect([c.issue_id, c.learn_id]).toEqual([null, null]);
    for (const line of m.brief.corrections) expect([line.issue_id, line.learn_id]).toEqual([null, null]);
  });

  it("refuses a correction on a rung entry's route (SCHEMA), as it does one on a rung", () => {
    const w = world();
    const f = w.findings[0]!;
    for (const path of ["rung_history.0.route", "rung_history.0.rung", "rung"]) {
      const d = withCorrection({ ...target, finding_id: f.id, type: "clarification", path, after: "checked", reason: "Wrong rung.", source_url: null, report_id: null });
      const err = fail(() => run(d, w));
      expect(err.code, path).toBe("SCHEMA");
      expect(err.message, path).toContain("refused");
    }
  });

  it("refuses a correction on an issue's snapshot (SCHEMA): its ladder, its waiting list and each development's field, significance, rung and route", () => {
    const w = { ...world() };
    w.issues = [storedIssue(w)];
    for (const path of ["ladder", "waiting", "developments.0.rung", "developments.0.route", "developments.0.field", "developments.0.significance"]) {
      const d = withCorrection({ ...target, issue_id: "2026-spring", type: "clarification", path, after: "checked", reason: "Wrong.", source_url: null, report_id: null });
      expect(fail(() => run(d, w)).code, path).toBe("SCHEMA");
    }
  });

  it("files a removed correction on an issue's text: the text becomes the removed string, the counts are made again and the archive row says corrected", () => {
    const w = { ...world() };
    const issue = storedIssue(w);
    w.issues = [issue];
    const d = withCorrection({ ...target, issue_id: "2026-spring", path: "developments.0.text", ...removal });
    const m = run(d, w);
    expect(m.issues).toHaveLength(1);
    expect(m.issues[0]!.developments[0]!.text).toEqual(REMOVED_TEXT);
    expect(m.issues[0]!.computed.word_count).toBe(issueComputed(issue).word_count - countWords(issue.developments[0]!.text.en));
    expect(m.issues[0]!.computed.development_count).toBe(1);
    const stored = m.world.corrections.find((c) => c.issue_id === "2026-spring")!;
    expect([stored.finding_id, stored.edition_date, stored.term_id, stored.learn_id]).toEqual([null, null, null, null]);
    expect(stored.before).toEqual(REMOVED_BEFORE);
    expect(m.archiveIndex.issues).toEqual([{ id: "2026-spring", format: "special", date: "2026-10-10", published_at: issue.published_at, development_count: 1, corrected: true }]);
  });

  it("refuses a correction on an issue that is not stored (NO_ISSUE) and on a Learn piece that is not stored (NO_LEARN)", () => {
    const w = world();
    const issueOnly = withCorrection({ ...target, issue_id: "2026-spring", path: "week", ...removal });
    expect(fail(() => run(issueOnly, w)).code).toBe("NO_ISSUE");
    const learnOnly = withCorrection({ ...target, learn_id: "what-is-a-proof", path: "text", ...removal });
    expect(fail(() => run(learnOnly, w)).code).toBe("NO_LEARN");
  });

  it("files a removed correction on a Learn piece: the text is removed, `updated` is the edition's date and the archive row says corrected", () => {
    const w = { ...world() };
    const piece = storedLearn(w);
    w.learn = [piece];
    const d = withCorrection({ ...target, learn_id: piece.id, path: "text", ...removal });
    const m = run(d, w);
    expect(m.learn).toHaveLength(1);
    expect(m.learn[0]!.text).toEqual(REMOVED_TEXT);
    expect(m.learn[0]!.updated).toBe(base().date);
    expect(m.learn[0]!.published).toBe(piece.published);
    expect(m.archiveIndex.learn).toEqual([{ id: piece.id, kind: "concept", published: piece.published, first_used: null, corrected: true }]);
  });

  it("registers a rewritten Learn piece's sources under the ref learn/<id> in the archive index", () => {
    const w = { ...world() };
    const piece = storedLearn(w);
    w.learn = [piece];
    const m = run(withCorrection({ ...target, learn_id: piece.id, path: "text", ...removal }), w);
    const key = normalizeUrl(piece.sources[0]!.url);
    expect(m.archiveIndex.urls[key]!.refs).toContain(`learn/${piece.id}`);
  });

  it("does not write an issue or a Learn piece no correction names, and lists them unchanged with corrected false", () => {
    const w = { ...world() };
    w.issues = [storedIssue(w)];
    w.learn = [storedLearn(w)];
    const m = run(base(), w);
    expect(m.issues).toEqual([]);
    expect(m.learn).toEqual([]);
    expect(m.archiveIndex.issues.map((r) => [r.id, r.corrected])).toEqual([["2026-spring", false]]);
    expect(m.archiveIndex.learn.map((r) => [r.id, r.corrected])).toEqual([["what-is-a-proof", false]]);
  });

  it("refuses a correction on a null big_if_holds (NO_VALUE) and files one on a big_if_holds the finding holds", () => {
    const w = world();
    const open = w.findings.find((f) => ["claimed", "preprint"].includes(f.rung_history.at(-1)!.rung) && f.big_if_holds === null)!;
    const mk = (id: string): DraftBrief => withCorrection({
      ...target, finding_id: id, type: "clarification", path: "big_if_holds", after: "A repeat run would settle it.", reason: "The wording was loose.", source_url: null, report_id: null,
    });
    expect(fail(() => run(mk(open.id), w)).code).toBe("NO_VALUE");
    open.big_if_holds = { en: "A repeat run in another lab would settle it.", zh: null };
    const m = run(mk(open.id), w);
    const c = m.world.corrections.find((x) => x.path === "big_if_holds")!;
    expect(c.before).toEqual({ en: "A repeat run in another lab would settle it.", zh: null });
    expect(c.after.en).toBe("A repeat run would settle it.");
  });
});

// ── The archive index's lists and an issue's counts (SPEC §4.10) ───────────────────────────────────

describe("the archive index's issues and learn lists", () => {
  const w = world();
  const issue = storedIssue(w);
  const piece = storedLearn(w);
  const brief = run(upgraded(), world()).brief;
  const upd = (prev: ArchiveIndex | null, o: Partial<Parameters<typeof updateArchiveIndex>[1]> = {}): ArchiveIndex =>
    updateArchiveIndex(prev, { brief, findings: [], rewritten: [], snapshots: {}, corrections: [], briefs: [], ...o });
  const prevOf = (over: Partial<ArchiveIndex> = {}): ArchiveIndex => ({
    schema_version: 1, editions: [], issues: [], learn: [], urls: {}, ...over,
  });

  it("starts both lists empty when there is no earlier index and no record to list", () => {
    const out = upd(null);
    expect(out.issues).toEqual([]);
    expect(out.learn).toEqual([]);
  });

  it("keeps the earlier index's lists when the call names no issues or learn, with `corrected` set again from the corrections", () => {
    const prev = prevOf({ issues: [issueRow(issue, false)], learn: [learnRow(piece, false)] });
    const same = upd(prev);
    expect(same.issues).toEqual(prev.issues);
    expect(same.learn).toEqual(prev.learn);
    const flagged = upd(prev, { corrections: [{ edition_date: null, issue_id: issue.id, learn_id: piece.id }] });
    expect(flagged.issues[0]!.corrected).toBe(true);
    expect(flagged.learn[0]!.corrected).toBe(true);
    const cleared = upd(prevOf({ issues: [issueRow(issue, true)], learn: [learnRow(piece, true)] }));
    expect(cleared.issues[0]!.corrected).toBe(false);
    expect(cleared.learn[0]!.corrected).toBe(false);
  });

  it("lists the issues and Learn pieces the call gives, in their order, one row each", () => {
    const later = Issue.parse({ ...clone(issue), id: "2026-summer", date: "2026-10-11" });
    const out = upd(null, { issues: [issue, later], learn: [piece] });
    expect(out.issues.map((r) => r.id)).toEqual(["2026-summer", "2026-spring"]);
    expect(out.learn.map((r) => r.id)).toEqual(["what-is-a-proof"]);
  });

  it("registers a written Learn piece's sources under learn/<id>, and registers none for an issue", () => {
    const withPiece = upd(null, { learn: [piece], learnWritten: [piece] });
    expect(withPiece.urls[normalizeUrl(piece.sources[0]!.url)]!.refs).toContain("learn/what-is-a-proof");
    const withoutWrite = upd(null, { learn: [piece], issues: [issue] });
    expect(Object.values(withoutWrite.urls).flatMap((e) => e.refs).filter((r) => r.startsWith("learn/"))).toEqual([]);
    expect(Object.values(withoutWrite.urls).flatMap((e) => e.refs).filter((r) => r.includes("2026-spring"))).toEqual([]);
  });

  it("takes a Learn piece's old references off again when the piece is written, so a removed source leaves none", () => {
    const key = normalizeUrl(piece.sources[0]!.url);
    const prev = prevOf({ learn: [learnRow(piece, false)], urls: { [key]: { first_cited: "2026-10-10", refs: ["learn/what-is-a-proof"], sha256: null, hashed_at: null, last_check: null } } });
    const gone = LearnPiece.parse({ ...clone(piece), sources: [] });
    const out = upd(prev, { learn: [gone], learnWritten: [gone] });
    expect(out.urls[key]).toBeUndefined();
  });

  it("builds an issue row from the issue: its id, format, date, publication time and development count", () => {
    expect(issueRow(issue, false)).toEqual({ id: "2026-spring", format: "special", date: "2026-10-10", published_at: issue.published_at, development_count: 1, corrected: false });
    expect(issueRow(issue, true).corrected).toBe(true);
  });

  it("builds a Learn row from the piece: its id, kind, published date and first use", () => {
    expect(learnRow(piece, false)).toEqual({ id: "what-is-a-proof", kind: "concept", published: "2026-10-10", first_used: null, corrected: false });
    expect(learnRow({ ...piece, first_used: "2026-10-17" }, false).first_used).toBe("2026-10-17");
  });

  it("sorts issue rows newest date first then by id, and Learn rows by id", () => {
    const rows = [
      { ...issueRow(issue, false), id: "2026-b", date: "2026-10-10" }, { ...issueRow(issue, false), id: "2026-a", date: "2026-10-10" }, { ...issueRow(issue, false), id: "2026-c", date: "2026-10-17" },
    ];
    expect(sortIssueRows(rows).map((r) => r.id)).toEqual(["2026-c", "2026-a", "2026-b"]);
    const learn = [{ ...learnRow(piece, false), id: "b-card" }, { ...learnRow(piece, false), id: "a-card" }];
    expect(sortLearnRows(learn).map((r) => r.id)).toEqual(["a-card", "b-card"]);
  });
});

describe("issueComputed()", () => {
  const issue = storedIssue(world());
  const two = (n: string) => ({ en: n, zh: null });

  it("counts the English words of the week, each development, the trend note and each didnt_hold entry", () => {
    const i = clone(issue);
    i.week = two("One two three.");
    i.developments[0]!.text = two("Four five six seven.");
    i.trend.text = two("Eight nine.");
    i.didnt_hold = [{ finding_id: i.developments[0]!.finding_id, text: two("Ten.") }];
    expect(issueComputed(i)).toEqual({ word_count: 10, zh_chars: null, development_count: 1 });
  });

  it("counts a removed text as none", () => {
    const i = clone(issue);
    i.week = two("One two three.");
    i.developments[0]!.text = { ...REMOVED_TEXT };
    i.trend.text = { ...REMOVED_TEXT };
    expect(issueComputed(i).word_count).toBe(3);
  });

  it("counts Chinese characters only when the issue has Chinese, and null when it has none", () => {
    const i = clone(issue);
    i.languages = { en: true, zh: true };
    i.week = { en: "One.", zh: "\u4e00\u4e8c\u4e09" };
    i.developments[0]!.text = { en: "Two.", zh: "\u56db\u4e94" };
    i.trend.text = { en: "Three.", zh: "\u516d" };
    expect(issueComputed(i).zh_chars).toBe(6);
    i.languages = { en: true, zh: false };
    expect(issueComputed(i).zh_chars).toBeNull();
  });

  it("takes development_count from the length of developments", () => {
    const i = clone(issue);
    i.developments = [i.developments[0]!, clone(i.developments[0]!), clone(i.developments[0]!)];
    expect(issueComputed(i).development_count).toBe(3);
  });
});

// ── The data-only edition (SPEC §4.5) ───────────────────────────────────────────────────────────

describe("a data-only edition and the stored issues and Learn pieces", () => {
  const date = "2026-10-14";
  const dataOnly = (w: StoredWorld) => composeDataOnly({
    date, config, world: w, pace: missingPaceInput(date), script: [], intake: null, publishedAt: `${date}T03:30:00+08:00`, runId: RUN_ID, codeCommit: COMMIT,
  });

  it("is a day file, with empty issues and learn lists in the index when the world holds none", () => {
    const m = dataOnly(world());
    expect(m.brief.edition).toBe("data_only");
    expect(DayFile.safeParse(m.brief).success).toBe(true);
    expect(m.archiveIndex.issues).toEqual([]);
    expect(m.archiveIndex.learn).toEqual([]);
  });

  it("lists the stored issues and Learn pieces in the index, as the edition leaves them", () => {
    const w = { ...world() };
    w.issues = [storedIssue(w)];
    w.learn = [storedLearn(w)];
    const m = dataOnly(w);
    expect(m.archiveIndex.issues.map((r) => [r.id, r.corrected])).toEqual([["2026-spring", false]]);
    expect(m.archiveIndex.learn.map((r) => [r.id, r.corrected])).toEqual([["what-is-a-proof", false]]);
  });
});
