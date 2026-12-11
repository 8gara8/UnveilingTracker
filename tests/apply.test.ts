// applyDraft() and its helpers (lib/apply.ts; SPEC §8.7, §4.3 to §4.6, §4.9, §4.10): what a validated English draft becomes when an edition
// is published, tested against the sample builder's own version of the same function (`fixtures/src/site.ts`), against the stored-record
// rules (`validatePublished()`), against the validator's own page total (`pageProseOf()`) and against the Ledger seeder's disclosure
// reading (`scripts/ledger-seed.ts`). Each sentence of SPEC §8.7's description of `applyDraft()` has a test whose name quotes it; the
// readings of those sentences that the spec leaves open are named in the tests of them and listed in the report of the build.
// Everything is offline and pure: no file is read except the fixtures, no clock and no network.
// Cyber's tests/apply.test.ts at the fork commit 3ced1fb, adapted: its habit of rebuilding the sample's editions from the fixture drafts
// and holding the result to the builder and to the validator is kept; its domain-specific blocks are Cyber's domain parts
// and are not here.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  ApplyError, applyDraft, applyScriptChanges, briefComputed, briefDisclosure, correctionId, findingDisclosure, findingIdsFor, lateOf, localize, markCorrected,
  missingPaceInput, nextCorrectionNumber, paceInputOf, rollbackEdition, seenAsOf, sortCorrections, updateArchiveIndex, weekReview, withEdition,
  type ApplyInput, type ContentChanges, type ScriptInput, type StoredWorld,
} from "@/lib/apply";
import { composeDataOnly } from "@/lib/data-only";
import { addDays, dataCutoffFor, lastSunday } from "@/lib/dates";
import { byCodeUnit, compareFindingIds, termIdOf } from "@/lib/ids";
import { buildPublishedInput } from "@/lib/rules/run";
import { pageProseOf } from "@/lib/rules/shared";
import type { WeekdayBrief as Brief } from "@/lib/schema/brief";
import type { SeenAs } from "@/lib/schema/common";
import type { DraftBrief } from "@/lib/schema/draft";
import { Finding } from "@/lib/schema/finding";
import type { Term } from "@/lib/schema/glossary";
import { climbNote } from "@/lib/rungs";
import type { ArchiveIndex, Correction, Report } from "@/lib/schema/misc";
import { countWords } from "@/lib/text";
import { normalizeUrl } from "@/lib/urls";
import { validateAll, validatePublished } from "@/lib/validate-stored";
import { ENGLISH_ONLY_NOTICE, FIELDS, NONE_FOUND, REMOVED_BEFORE, REMOVED_TEXT, idLabel, partialNotice } from "@/lib/vocab";
import { countZhChars } from "@/lib/zh";
import { disclosureOf } from "@/scripts/ledger-seed";
import { editionDraft } from "@/fixtures/src/drafts";
import { editionMetrics, fixtureConfig, metricsFor } from "@/fixtures/src/inputs";
import { SAMPLE_COMMIT, buildSample, publishDataOnly, publishDraft, weekFacts, worldPublished, worldState, type SampleState } from "@/fixtures/src/site";
import { EDITION_NAMES, REPO_ROOT, reportsBeforeWeekday, type EditionName } from "@/fixtures/src/world";
import { R2_IDS } from "@/fixtures/src/site-r2";
import { deepFreeze } from "./helpers/stored-world";

const config = fixtureConfig();
const clone = <T>(v: T): T => structuredClone(v);
const EM_DASH = String.fromCharCode(0x2014);
const EN_DASH = String.fromCharCode(0x2013);

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────────

/** Mine has the two fixed strings' Chinese filled where the oracle (English-only, every zh null) leaves it null. */
function norm<T>(v: T): T {
  if (Array.isArray(v)) return v.map(norm) as T;
  if (typeof v === "object" && v !== null) {
    const o = v as Record<string, unknown>;
    if (Object.keys(o).length === 2 && typeof o.en === "string" && "zh" in o && (o.en === NONE_FOUND.en || o.en === REMOVED_TEXT.en)) return { en: o.en, zh: null } as T;
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, norm(x)])) as T;
  }
  return v;
}

/** Replaces each of mine's new finding ids with the sample's own (the sample week's ids are hand-picked, not the counter's), in one pass. */
function realign<T>(value: T, from: Readonly<Record<string, string>>, to: Readonly<Record<string, string>>): T {
  const map = new Map(Object.entries(from).map(([ref, id]) => [id, to[ref]!]));
  return JSON.parse(JSON.stringify(value).replace(/\b(?:math|phys|chem|bio|earth|soc|hum)-\d{4}-\d{4}\b/g, (m) => map.get(m) ?? m)) as T;
}

const byId = <T extends { id: string }>(rows: readonly T[]): T[] => [...rows].sort((a, b) => compareFindingIds(a.id, b.id));

/** How the oracle saw each address cited on `date`: what the run's evidence file would say. */
function evidenceOf(o: { brief: { sources: readonly { url: string; seen_as: SeenAs; added: string }[] }; state: SampleState }, date: string): { seen_as: Record<string, SeenAs> } {
  const seen: Record<string, SeenAs> = {};
  for (const s of [...o.brief.sources, ...o.state.findings.flatMap((f) => f.sources)]) if (s.added === date) seen[normalizeUrl(s.url)] = s.seen_as;
  return { seen_as: seen };
}

/** `StoredWorld` with its lists open to the test's changes. */
type MutableWorld = { -readonly [K in keyof StoredWorld]: StoredWorld[K] extends readonly (infer U)[] ? U[] : StoredWorld[K] };

/** A copy of a stored world whose lists the test may change. */
const openWorld = (w: StoredWorld): MutableWorld => clone(w) as MutableWorld;

interface Setup {
  readonly name: EditionName;
  readonly date: string;
  draft: DraftBrief;
  world: MutableWorld;
  input: Omit<ApplyInput, "draft" | "world">;
}

/** One of the four world editions: its valid draft, the records stored before it and the run's inputs, each a fresh copy a test may change. */
function setup(name: EditionName): Setup {
  const oracle = worldPublished(name);
  const date = oracle.brief.date;
  return {
    name,
    date,
    draft: clone(editionDraft(name)),
    world: { ...clone(worldState(name)), archive: null },
    input: {
      date, edition: "full", config, pace: paceInputOf(editionMetrics(name)), publishedAt: oracle.brief.published_at, runId: oracle.brief.provenance.run_id,
      codeCommit: SAMPLE_COMMIT, evidence: evidenceOf(oracle, date),
    },
  };
}

const run = (s: Setup, over: Partial<ApplyInput> = {}): ContentChanges => applyDraft({ ...s.input, draft: s.draft, world: s.world, ...over });
const finding = (w: { findings: readonly Finding[] }, id: string): Finding => w.findings.find((f) => f.id === id)!;
const fail = (fn: () => unknown): ApplyError => {
  try {
    fn();
  } catch (err) {
    if (err instanceof ApplyError) return err;
    throw err;
  }
  throw new Error("expected an ApplyError");
};

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** The sample week day by day through applyDraft() and composeDataOnly(), as the chain test does it, and the stored world after the last day. */
function chainWeek(): StoredWorld {
  const sample = buildSample();
  let oracle: SampleState = clone(sample.days[0]!.before);
  let mine: StoredWorld = { ...clone(oracle), archive: null };
  for (const day of sample.days) {
    const date = day.date;
    const intake = date === "2026-10-13" ? [reportsBeforeWeekday()[0]!] : date === "2026-10-14" ? [reportsBeforeWeekday()[1]!] : [];
    const reportsIn = [...oracle.reports.filter((r) => !intake.some((x) => x.id === r.id)), ...clone(intake)].sort((a, b) => byCodeUnit(a.id, b.id));
    oracle = { ...oracle, reports: reportsIn };
    mine = { ...mine, reports: clone(reportsIn) };
    const metrics = metricsFor(date, { findings: oracle.findings, corrections: oracle.corrections });
    const draft = sample.drafts[date];
    const common = { publishedAt: day.brief.published_at, runId: day.brief.provenance.run_id };
    const pace = { sentence: metrics.pace.sentence, status: metrics.status };
    if (draft === null || draft === undefined) {
      const o = publishDataOnly({ date, state: oracle, pace, script: day.script, ...common });
      const ev = evidenceOf(o, date);
      const script = day.script.map((x) => ({ ...x, source: { ...x.source, seen_as: ev.seen_as[normalizeUrl(x.source.url)]! } }));
      const m = composeDataOnly({ date, config, world: mine, pace: paceInputOf(metrics), script, intake: null, codeCommit: SAMPLE_COMMIT, ...common });
      oracle = o.state;
      mine = m.world;
      continue;
    }
    const o = publishDraft({ draft, state: oracle, zh: null, ids: day.ids, pace, script: day.script, ...common });
    const ev = evidenceOf(o, date);
    const script = day.script.map((x) => ({ ...x, source: { ...x.source, seen_as: ev.seen_as[normalizeUrl(x.source.url)]! } }));
    const raw = applyDraft({ date, edition: "full", draft, world: mine, config, pace: paceInputOf(metrics), script, evidence: ev, codeCommit: SAMPLE_COMMIT, ...common });
    const m = realign(raw, raw.ids, day.ids);
    oracle = o.state;
    mine = { ...m.world, findings: byId(m.world.findings) };
  }
  return mine;
}

// ── Agreement with the sample builder ────────────────────────────────────────────────────────────

describe("agreement with the sample builder (fixtures/src/site.ts)", () => {
  it("publishes each of the four world editions as publishDraft() does, with the ids the counter gives and 0 stored-record errors", () => {
    for (const name of EDITION_NAMES) {
      const s = setup(name);
      const o = worldPublished(name);
      const m = run(s);
      expect(norm(m.brief), name).toEqual(o.brief);
      expect(norm(m.findings), name).toEqual(o.written);
      expect(norm(byId(m.world.findings)), name).toEqual(o.state.findings);
      expect(norm(m.world.glossary), name).toEqual(o.state.glossary);
      expect(norm(m.world.corrections), name).toEqual(o.state.corrections);
      expect(norm(m.world.reports), name).toEqual(o.state.reports);
      expect(m.validation.ok, name).toBe(true);
      expect(m.validation.errors, name).toEqual([]);
    }
  });

  it("publishes the whole sample week day by day (a Monday review, a Sunday deep dive, corrections, reports, a returning seed, a data-only day) as the builder does", () => {
    const sample = buildSample();
    let oracle: SampleState = clone(sample.days[0]!.before);
    let mine: StoredWorld = { ...clone(oracle), archive: null };
    for (const day of sample.days) {
      const date = day.date;
      const intake = date === "2026-10-13" ? [reportsBeforeWeekday()[0]!] : date === "2026-10-14" ? [reportsBeforeWeekday()[1]!] : [];
      const reportsIn = [...oracle.reports.filter((r) => !intake.some((x) => x.id === r.id)), ...clone(intake)].sort((a, b) => byCodeUnit(a.id, b.id));
      oracle = { ...oracle, reports: reportsIn };
      mine = { ...mine, reports: clone(reportsIn) };
      const metrics = metricsFor(date, { findings: oracle.findings, corrections: oracle.corrections });
      const draft = sample.drafts[date];
      const common = { publishedAt: day.brief.published_at, runId: day.brief.provenance.run_id };
      const pace = { sentence: metrics.pace.sentence, status: metrics.status };
      if (draft === null || draft === undefined) {
        const o = publishDataOnly({ date, state: oracle, pace, script: day.script, ...common });
        const ev = evidenceOf(o, date);
        const script = day.script.map((x) => ({ ...x, source: { ...x.source, seen_as: ev.seen_as[normalizeUrl(x.source.url)]! } }));
        const m = composeDataOnly({ date, config, world: mine, pace: paceInputOf(metrics), script, intake: null, codeCommit: SAMPLE_COMMIT, ...common });
        expect(norm(m.brief), date).toEqual(o.brief);
        expect(m.findings, date).toEqual(o.written);
        oracle = o.state;
        mine = m.world;
        continue;
      }
      const o = publishDraft({ draft, state: oracle, zh: null, ids: day.ids, pace, script: day.script, ...common });
      const ev = evidenceOf(o, date);
      const script = day.script.map((x) => ({ ...x, source: { ...x.source, seen_as: ev.seen_as[normalizeUrl(x.source.url)]! } }));
      const raw = applyDraft({ date, edition: "full", draft, world: mine, config, pace: paceInputOf(metrics), script, evidence: ev, codeCommit: SAMPLE_COMMIT, ...common });
      const m = realign(raw, raw.ids, day.ids);
      expect(norm(m.brief), date).toEqual(o.brief);
      expect(norm(byId(m.findings)), date).toEqual(o.written);
      expect(norm(byId(m.world.findings)), date).toEqual(o.state.findings);
      expect(norm(m.world.glossary), date).toEqual(o.state.glossary);
      expect(norm(m.world.corrections), date).toEqual(o.state.corrections);
      expect(norm(m.world.reports), date).toEqual(o.state.reports);
      oracle = o.state;
      mine = { ...m.world, findings: byId(m.world.findings) };
    }
  });

  it("reproduces the sample's English-only Tuesday exactly as stored in fixtures/site-content", () => {
    const sample = buildSample();
    const day = sample.days.find((d) => d.date === "2026-10-13")!;
    const metrics = metricsFor(day.date, { findings: day.before.findings, corrections: day.before.corrections });
    const o = publishDraft({
      draft: sample.drafts[day.date]!, state: day.before, zh: null, ids: day.ids, pace: { sentence: metrics.pace.sentence, status: metrics.status },
      publishedAt: day.brief.published_at, runId: day.brief.provenance.run_id,
    });
    const raw = applyDraft({
      date: day.date, edition: "full", draft: sample.drafts[day.date]!, world: { ...clone(day.before), archive: null }, config, pace: paceInputOf(metrics),
      evidence: evidenceOf(o, day.date), codeCommit: SAMPLE_COMMIT, publishedAt: day.brief.published_at, runId: day.brief.provenance.run_id,
    });
    expect(realign(raw.brief, raw.ids, day.ids)).toEqual(day.brief);
  });

  it("leaves a whole tree that validateAll() accepts: the sample's metrics and status files with every brief, finding, term, correction, report and archive entry the chain wrote", () => {
    const mine = chainWeek();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ut-apply-tree-"));
    scratch.push(dir);
    fs.cpSync(path.join(REPO_ROOT, "fixtures", "site-content"), dir, { recursive: true });
    for (const sub of ["briefs", "findings", "issues", "learn"]) fs.rmSync(path.join(dir, sub), { recursive: true, force: true });
    // R2's sample goes on past the week (SPEC §7): its day files' metrics and status, and the one inputs manifest, are not this chain's.
    for (const d of R2_IDS.dayFileDates) for (const sub of ["metrics", "status"]) fs.rmSync(path.join(dir, sub, `${d}.json`), { force: true });
    fs.rmSync(path.join(dir, "metrics", "inputs", `${R2_IDS.newestDate}.json`), { force: true });
    const put = (rel: string, value: unknown): void => {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), `${JSON.stringify(value, null, 2)}\n`);
    };
    for (const b of mine.briefs) put(`briefs/${b.date}.json`, b);
    for (const f of mine.findings) put(`findings/${f.id}.json`, f);
    put("glossary.json", { schema_version: 1, terms: mine.glossary });
    put("corrections.json", { schema_version: 1, corrections: mine.corrections });
    put("reports.json", { schema_version: 1, reports: mine.reports });
    put("archive-index.json", mine.archive);
    const all = validateAll(dir);
    expect(all.errors).toEqual([]);
    expect(all.ok).toBe(true);
    // The chain starts from no index, so it holds only what the week cited, and the post-publish link check (not run here) fills `last_check`:
    // for each address it has, the first brief that cited it and the findings that did are the sample's own.
    const stored = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "fixtures", "site-content", "archive-index.json"), "utf8")) as ArchiveIndex;
    // R2's sample adds day files, issues and Learn pieces to the stored index (SPEC §7): compare only what the week's chain could have written.
    const weekDates = new Set(mine.archive!.editions.map((e) => e.date));
    expect(mine.archive!.editions).toEqual(stored.editions.filter((e) => weekDates.has(e.date)));
    const chainRefs = new Set(Object.values(mine.archive!.urls).flatMap((e) => e.refs));
    const cited = (e: { first_cited: string; refs: readonly string[] } | undefined, keep: (r: string) => boolean): unknown =>
      (e === undefined ? null : { first_cited: e.first_cited, refs: e.refs.filter(keep) });
    for (const [url, entry] of Object.entries(mine.archive!.urls)) {
      expect({ url, ...(cited(entry, () => true) as object) }).toEqual({ url, ...(cited(stored.urls[url], (r) => chainRefs.has(r)) as object) });
    }
  });
});

// ── New findings: ids, depth, first_brief, briefs, terms, seen_as, added (SPEC §4.3, §8.7) ───────

describe("new findings", () => {
  it("gives each new finding its id: the field's code, the year of D, and a counter across all fields that continues after the highest stored one, in display order (story, then items)", () => {
    const s = setup("weekday");
    const m = run(s);
    // The stored findings hold counters up to 0147 (across fields and dates); display order is new-1 (the story), then the items.
    expect(m.ids).toEqual({ "new-1": "hum-2026-0148", "new-2": "bio-2026-0149", "new-3": "chem-2026-0150", "new-4": "math-2026-0151" });
    expect(m.brief.story!.finding_id).toBe("hum-2026-0148");
    expect(m.brief.items.map((i) => i.finding_id)).toEqual(["bio-2026-0149", "chem-2026-0150", "math-2026-0151", "soc-2026-0145"]);
  });

  it("assigns ids in display order, whatever order the draft's new_findings are in", () => {
    const s = setup("weekday");
    s.draft.items = ["new-4", "new-3", "new-2", "soc-2026-0145"];
    s.draft.new_findings.reverse();
    const m = run(s);
    expect(m.ids).toEqual({ "new-1": "hum-2026-0148", "new-4": "math-2026-0149", "new-3": "chem-2026-0150", "new-2": "bio-2026-0151" });
  });

  it("counts a stored id of another field and another day, never an id of another year, and never reuses one", () => {
    const s = setup("weekday");
    s.world.findings.push(Finding.parse({ ...clone(finding(s.world, "math-2026-0131")), id: "math-2026-0300", briefs: ["2026-09-01"], first_brief: "2026-09-01" }));
    s.world.findings.push(Finding.parse({ ...clone(finding(s.world, "math-2026-0131")), id: "math-2025-9000", briefs: ["2025-09-01"], first_brief: "2025-09-01" }));
    expect(run(s).ids["new-1"]).toBe("hum-2026-0301");
  });

  it("starts the counter again in a new year and refuses one past 9999 (findingIdsFor)", () => {
    const draft = { story: "new-1", items: ["new-2", "bio-2026-0005"], new_findings: [{ ref: "new-1", field: "mathematics" }, { ref: "new-2", field: "earth" }] } as unknown as Pick<DraftBrief, "story" | "items" | "new_findings">;
    expect(findingIdsFor(draft, [{ id: "bio-2026-0200" }, { id: "math-2026-0007" }], "2027-01-05")).toEqual({ "new-1": "math-2027-0001", "new-2": "earth-2027-0002" });
    expect(findingIdsFor(draft, [{ id: "bio-2027-0041" }], "2027-01-05")).toEqual({ "new-1": "math-2027-0042", "new-2": "earth-2027-0043" });
    expect(findingIdsFor(draft, [{ id: "bio-2026-9997" }], "2026-12-30")).toEqual({ "new-1": "math-2026-9998", "new-2": "earth-2026-9999" });
    expect(fail(() => findingIdsFor(draft, [{ id: "bio-2026-9998" }], "2026-12-30")).code).toBe("ID_RANGE");
  });

  it("gives a shown new ref that new_findings does not define an ApplyError", () => {
    const s = setup("weekday");
    s.draft.new_findings = s.draft.new_findings.filter((f) => f.ref !== "new-3");
    expect(fail(() => run(s)).code).toBe("NO_REF");
  });

  it("sets depth (story only for the story of the day), first_brief, briefs, history, updated, an empty since_then and the last rung entry's rung", () => {
    const m = run(setup("weekday"));
    const story = finding(m.world, "hum-2026-0148");
    const item = finding(m.world, "bio-2026-0149");
    expect(story.depth).toBe("story");
    expect(item.depth).toBe("item");
    for (const f of [story, item]) {
      expect([f.first_brief, f.briefs, f.history, f.updated, f.since_then, f.applications]).toEqual(["2026-10-14", ["2026-10-14"], false, "2026-10-14", [], []]);
      expect(f.rung).toBe(f.rung_history.at(-1)!.rung);
    }
    expect(item.rung_history).toHaveLength(2);
    expect(item.rung_history.map((r) => [r.recorded, r.by])).toEqual([["2026-10-14", "agent"], ["2026-10-14", "agent"]]);
  });

  it("sets seen_as from the run's evidence by normalised address, search when the run has none, and added D on every source", () => {
    const s = setup("weekday");
    const nf = s.draft.new_findings[0]!;
    const url = nf.sources[0]!.url;
    s.input = { ...s.input, evidence: { seen_as: { [normalizeUrl(url)]: "fetched" } } };
    // The address as the draft writes it differs from the evidence key in its fragment and tracking parameter only.
    nf.sources[0]!.url = `${url}?utm_source=x#top`;
    const m = run(s);
    const f = finding(m.world, "hum-2026-0148");
    expect(f.sources.map((x) => x.seen_as)).toEqual(["fetched", "search", "search", "search"]);
    expect(new Set(f.sources.map((x) => x.added))).toEqual(new Set(["2026-10-14"]));
    expect(seenAsOf(null, "https://example.org/a")).toBe("search");
    expect(seenAsOf({ seen_as: { "https://example.org/a": "pack" } }, "https://www.example.org/a/#x")).toBe("pack");
  });

  it("stores each new term under termIdOf() of its English term, with the finding that first used it, the date, the finding's field and no Chinese yet; a known term is listed by id and added nowhere", () => {
    const s = setup("weekday");
    const m = run(s);
    const story = finding(m.world, "hum-2026-0148");
    expect(story.terms).toEqual(["virtual unwrapping", "papyrus"].map((t) => termIdOf(t)));
    expect(m.glossary!.terms.map((t) => t.id)).toEqual(["antimicrobial-resistance", "cryo-electron-microscopy", "numerical-weather-prediction", "papyrus", "plasma", "proof-assistant", "virtual-unwrapping"]);
    const unwrapping = m.glossary!.terms.find((t) => t.id === "virtual-unwrapping")!;
    expect(unwrapping).toEqual({
      id: "virtual-unwrapping", en: { term: "virtual unwrapping", definition: expect.stringContaining("Scanning a rolled scroll") }, zh: null, fields: ["humanities"],
      first_finding: "hum-2026-0148", first_learn: null, first_date: "2026-10-14",
    });
    // A known term: the draft names an id already in the glossary, which is then not added again.
    const k = setup("weekday");
    k.world.glossary.push({
      id: "virtual-unwrapping", en: { term: "virtual unwrapping", definition: "Defined on an earlier day." }, zh: null, fields: ["physics"], first_finding: "phys-2026-0134", first_learn: null, first_date: "2026-10-01",
    });
    k.world.glossary.sort((a, b) => byCodeUnit(a.id, b.id));
    k.draft.new_findings[0]!.terms = [{ new: false, id: "virtual-unwrapping" }, k.draft.new_findings[0]!.terms[1]!];
    const km = run(k);
    expect(finding(km.world, "hum-2026-0148").terms).toEqual(["virtual-unwrapping", "papyrus"]);
    expect(km.world.glossary.filter((t) => t.id === "virtual-unwrapping")).toEqual([k.world.glossary.find((t) => t.id === "virtual-unwrapping")]);
  });

  it("replaces a term whose first_date is D by id (an earlier run of this edition wrote it) and never adds it twice; a term of another date is an ApplyError", () => {
    const s = setup("weekday");
    s.world.glossary.push({
      id: "papyrus", en: { term: "papyrus", definition: "An older definition an earlier run wrote." }, zh: null, fields: ["humanities"], first_finding: "hum-2026-0999", first_learn: null, first_date: "2026-10-14",
    });
    s.world.glossary.sort((a, b) => byCodeUnit(a.id, b.id));
    const m = run(s);
    const rows = m.glossary!.terms.filter((t) => t.id === "papyrus");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.en.definition).toBe("A writing sheet made from the papyrus plant, used in the ancient Mediterranean world.");
    expect(rows[0]!.first_finding).toBe("hum-2026-0148");
    const other = setup("weekday");
    other.world.glossary.push({ id: "papyrus", en: { term: "papyrus", definition: "Defined on another day." }, zh: null, fields: ["humanities"], first_finding: "phys-2026-0134", first_learn: null, first_date: "2026-10-01" });
    other.world.glossary.sort((a, b) => byCodeUnit(a.id, b.id));
    expect(fail(() => run(other)).code).toBe("TERM_EXISTS");
  });

  it("leaves glossary.json alone (null) when no term is new or changed", () => {
    const s = setup("sunday");
    expect(run(s).glossary).toBeNull();
  });
});

// ── Returning findings, sources and rung entries (SPEC §8.7) ─────────────────────────────────────

/** The script change the sample's Thursday applies, re-aimed at a finding of the weekday world that a notice could retract. */
function retraction(findingId: string, from: "checked", date = "2026-10-13"): ScriptInput {
  const day = buildSample().days.find((d) => d.date === "2026-10-15")!;
  const base = day.script[0]!;
  return { change: { ...base.change, finding_id: findingId, from, date }, source: { ...base.source, seen_as: "fetched" } };
}

describe("returning findings: a dated note, new sources and rung entries", () => {
  it("copies a brief-level source that a returning note cites into the finding with the next s id, its seen_as and added D, and rewrites the note's source_ids to it", () => {
    const s = setup("weekday");
    const m = run(s);
    const f = finding(m.world, "soc-2026-0145");
    const b1 = s.draft.sources[0]!;
    expect(f.sources).toHaveLength(2);
    expect(f.sources[1]).toEqual({
      id: "s2", kind: b1.kind, title: b1.title, publisher: b1.publisher, affiliation: null, url: b1.url, doi: b1.doi, published_at: b1.published_at,
      seen_as: s.input.evidence!.seen_as[normalizeUrl(b1.url)], added: "2026-10-14",
    });
    const note = s.draft.returning[0]!.update;
    expect(f.since_then).toEqual([{ date: "2026-10-14", text: { en: note, zh: null }, source_ids: ["s2"] }]);
    expect(m.brief.items.at(-1)).toEqual({ finding_id: "soc-2026-0145", new: false, update: { en: note, zh: null } });
    // The brief keeps its own copy of the source under its b id.
    expect(m.brief.sources[0]).toMatchObject({ id: "b1", url: b1.url, added: "2026-10-14" });
  });

  it("does not add a source whose address the finding already holds (by normalizeUrl) and cites the finding's own id for it", () => {
    const s = setup("weekday");
    const held = finding(s.world, "soc-2026-0145").sources[0]!;
    expect(held.url).toContain("://www.");
    s.draft.sources[0]!.url = `${held.url.replace("://www.", "://WWW.")}/?utm_source=x#frag`;
    s.draft.returning[0]!.source_ids = ["b1"];
    const f = finding(run(s).world, "soc-2026-0145");
    expect(f.sources.map((x) => x.id)).toEqual(["s1"]);
    expect(f.since_then[0]!.source_ids).toEqual(["s1"]);
  });

  it("continues the id list across the sources a note and a rung entry add, the rung entry's source first and each address once", () => {
    const s = setup("weekday");
    const r = s.draft.returning[0]!;
    r.rung = { rung: "checked", date: "2026-10-13", source_id: "b2", route: "peer_review", checks: [], note: "A second record shows the rule is final." };
    r.source_ids = ["b1", "b2"];
    const m = run(s);
    const f = finding(m.world, "soc-2026-0145");
    expect(f.sources.map((x) => [x.id, x.url])).toEqual([["s1", f.sources[0]!.url], ["s2", s.draft.sources[1]!.url], ["s3", s.draft.sources[0]!.url]]);
    expect(f.rung_history.at(-1)).toEqual({ rung: "checked", date: "2026-10-13", recorded: "2026-10-14", source_id: "s2", by: "agent", route: "peer_review", checks: [], note: { en: "A second record shows the rule is final.", zh: null } });
    expect(f.rung).toBe("checked");
    // The note cites b1 (new, s3) and b2 (already added for the rung entry, s2): each address is held once.
    expect(f.since_then[0]!.source_ids).toEqual(["s3", "s2"]);
    expect(m.brief.rung_changes.find((c) => c.finding_id === "soc-2026-0145")).toEqual({ finding_id: "soc-2026-0145", from: "claimed", to: "checked", date: "2026-10-13", by: "agent" });
  });

  it("keeps an s id of the finding as it is, and refuses an s or b id that does not exist", () => {
    const own = setup("weekday");
    own.draft.returning[0]!.source_ids = ["s1"];
    expect(finding(run(own).world, "soc-2026-0145").since_then[0]!.source_ids).toEqual(["s1"]);
    const noS = setup("weekday");
    noS.draft.returning[0]!.source_ids = ["s9"];
    expect(fail(() => run(noS)).code).toBe("NO_SOURCE");
    const noB = setup("weekday");
    noB.draft.returning[0]!.source_ids = ["b9"];
    expect(fail(() => run(noB)).code).toBe("NO_SOURCE");
  });

  it("refuses a returning finding that is not stored and a shown existing finding with no returning entry", () => {
    const gone = setup("weekday");
    gone.draft.returning[0]!.finding_id = "soc-2026-0999";
    expect(fail(() => run(gone)).code).toBe("NO_FINDING");
    const bare = setup("weekday");
    bare.draft.returning = [];
    expect(fail(() => run(bare)).code).toBe("NO_REF");
  });

  it("writes an agent's rung change on a finding the brief does not show: the entry, its copied source, the new rung and the brief's line, with updated D and briefs untouched", () => {
    const s = setup("weekday");
    const before = clone(finding(s.world, "chem-2026-0142"));
    const m = run(s);
    const f = finding(m.world, "chem-2026-0142");
    const b2 = s.draft.sources[1]!;
    expect(f.sources.at(-1)).toMatchObject({ id: "s2", url: b2.url, added: "2026-10-14" });
    expect(f.rung_history.at(-1)).toMatchObject({ rung: "confirmed", recorded: "2026-10-14", source_id: "s2", by: "agent" });
    expect(f.rung).toBe("confirmed");
    expect([f.updated, f.briefs, f.first_brief, f.depth]).toEqual(["2026-10-14", before.briefs, before.first_brief, before.depth]);
    expect(m.brief.rung_changes).toEqual([{ finding_id: "chem-2026-0142", from: "checked", to: "confirmed", date: "2026-10-13", by: "agent" }]);
  });

  it("applies a script rung change first: the notice is the finding's next source (seen_as fetched unless the run says otherwise), the entry is the script's, and the brief lists it before an agent's at the same date", () => {
    const s = setup("weekday");
    const script = retraction("soc-2026-0144", "checked");
    const m = run(s, { script: [script] });
    const f = finding(m.world, "soc-2026-0144");
    expect(f.sources.at(-1)).toMatchObject({ id: "s3", url: script.source.url, seen_as: "fetched", added: "2026-10-14" });
    expect(f.rung_history.at(-1)).toEqual({ rung: "retracted", date: "2026-10-13", recorded: "2026-10-14", source_id: "s3", by: "script", route: null, checks: [], note: script.change.note });
    expect([f.rung, f.updated]).toEqual(["retracted", "2026-10-14"]);
    expect(m.brief.rung_changes.map((c) => [c.finding_id, c.by, c.date])).toEqual([["soc-2026-0144", "script", "2026-10-13"], ["chem-2026-0142", "agent", "2026-10-13"]]);
    // The notice's own seen_as is kept when the run gives one.
    const seen = run(setup("weekday"), { script: [{ ...script, source: { ...script.source, seen_as: "search" } }] });
    expect(finding(seen.world, "soc-2026-0144").sources.at(-1)!.seen_as).toBe("search");
    const dflt = run(setup("weekday"), { script: [{ ...script, source: { ...script.source, seen_as: undefined } }] });
    expect(finding(dflt.world, "soc-2026-0144").sources.at(-1)!.seen_as).toBe("fetched");
  });

  it("lists the rung changes newest first, whatever order they were found in", () => {
    const s = setup("weekday");
    const early = retraction("soc-2026-0144", "checked", "2026-10-09");
    const m = run(s, { script: [early] });
    expect(m.brief.rung_changes.map((c) => c.date)).toEqual(["2026-10-13", "2026-10-09"]);
    expect(m.brief.rung_changes.map((c) => c.by)).toEqual(["agent", "script"]);
  });

  it("does not write a script change twice when the finding already holds it, and still lists it (applyScriptChanges)", () => {
    const script = retraction("soc-2026-0144", "checked");
    const findings = new Map(worldState("weekday").findings.map((f) => [f.id, clone(f)]));
    const touched = new Set<string>();
    const first = applyScriptChanges(findings, [script], "2026-10-14", touched);
    const held = clone(findings.get("soc-2026-0144")!);
    const again = applyScriptChanges(findings, [script], "2026-10-14", new Set());
    expect(findings.get("soc-2026-0144")).toEqual(held);
    expect(again).toEqual(first);
    expect([...touched]).toEqual(["soc-2026-0144"]);
    expect(fail(() => applyScriptChanges(findings, [{ ...script, change: { ...script.change, finding_id: "soc-2026-0999" } }], "2026-10-14", new Set())).code).toBe("NO_FINDING");
  });

  it("carries a stored data-only edition's script lines into the full edition and does not write their findings again", () => {
    const s = setup("weekday");
    const script = retraction("soc-2026-0144", "checked");
    const dataOnly = composeDataOnly({
      date: s.date, config, world: s.world, pace: s.input.pace, script: [script], intake: null, publishedAt: "2026-10-14T03:20:00+08:00", runId: s.input.runId, codeCommit: SAMPLE_COMMIT,
    });
    const withDay = (): Setup => ({ ...s, world: openWorld(dataOnly.world) });
    // The same script again: the entry stays single and the line is listed once.
    const again = run(withDay(), { script: [script] });
    expect(finding(again.world, "soc-2026-0144").rung_history.filter((r) => r.by === "script")).toHaveLength(1);
    expect(again.brief.rung_changes.filter((c) => c.by === "script")).toHaveLength(1);
    // The stored line and another change of the same day on another finding: both are listed, each once.
    const more = run(withDay(), { script: [script, climb()] });
    expect(more.brief.rung_changes.filter((c) => c.by === "script").map((c) => c.finding_id).sort(compareFindingIds)).toEqual(["soc-2026-0144", "soc-2026-0146"]);
    expect(finding(more.world, "soc-2026-0144").rung_history.filter((r) => r.by === "script")).toHaveLength(1);
    expect(finding(more.world, "soc-2026-0146").rung).toBe("checked");
    // No script this time (a resumed run): the stored edition's line is still listed.
    const resumed = run(withDay());
    expect(resumed.brief.rung_changes.map((c) => [c.finding_id, c.by])).toEqual([["soc-2026-0144", "script"], ["chem-2026-0142", "agent"]]);
    expect(resumed.brief.edition).toBe("full");
    expect(resumed.world.briefs.filter((b) => b.date === s.date)).toHaveLength(1);
    expect(resumed.findings.map((f) => f.id)).not.toContain("soc-2026-0144");
  });
});

// ── Which findings the edition shows (SPEC §8.7, row 117) ────────────────────────────────────────

describe("briefs and first_brief", () => {
  it("adds D to briefs for each finding the edition shows (story, items, deep dive), keeping briefs in date order, and to first_brief where that is null", () => {
    const m = run(setup("weekday"));
    expect(finding(m.world, "soc-2026-0145").briefs).toEqual(["2026-10-10", "2026-10-14"]);
    expect(finding(m.world, "soc-2026-0145").first_brief).toBe("2026-10-10");
    const sunday = run(setup("sunday"));
    const dive = finding(sunday.world, "bio-2026-0143");
    expect(dive.briefs.at(-1)).toBe("2026-10-18");
    expect(dive.briefs).toEqual([...dive.briefs].sort(byCodeUnit));
    expect(sunday.findings.map((f) => f.id)).toContain("bio-2026-0143");
    expect(dive.updated).toBe("2026-10-18");
  });

  it("keeps the briefs of a finding the brief only names (the review, the Lead, a correction, a rung change) and does not write it", () => {
    const s = setup("monday");
    const named = ["bio-2026-0143", "phys-2026-0134", "soc-2026-0144"];
    const before = named.map((id) => clone(finding(s.world, id)));
    const m = run(s);
    expect(m.findings.map((f) => f.id)).not.toEqual(expect.arrayContaining(named));
    named.forEach((id, k) => expect(finding(m.world, id)).toEqual(before[k]));
    const w = setup("weekday");
    const c = clone(finding(w.world, "earth-2026-0141"));
    const wm = run(w);
    expect(finding(wm.world, "earth-2026-0141").briefs).toEqual(c.briefs);
  });

  it("sets first_brief from the first of briefs for a Ledger seed that the edition shows first, which keeps history true", () => {
    const sample = buildSample();
    const policy = sample.state.findings.find((f) => f.id === "soc-2026-0145")!;
    expect(policy.history).toBe(true);
    expect([policy.first_brief, policy.briefs.at(0)]).toEqual(["2026-10-14", "2026-10-14"]);
  });
});

// ── Corrections (SPEC §4.10, §8.7) ───────────────────────────────────────────────────────────────

type DraftCorrection = DraftBrief["corrections"][number];
const corr = (over: Partial<DraftCorrection>): DraftCorrection => ({
  finding_id: null, edition_date: null, term_id: null, issue_id: null, learn_id: null, type: "correction", path: "", after: "", reason: "A reader reported it, and the source page says so.",
  source_url: null, report_id: null, ...over,
});

/** The Sunday world with no new finding, so that the same edition can be applied again over what it wrote without a second set of new findings. */
function plainSunday(): Setup {
  const s = setup("sunday");
  s.draft.items = [];
  s.draft.new_findings = [];
  s.draft.lead = s.draft.lead.map((l) => ({ ...l, refs: l.refs.filter((r) => !r.startsWith("new-")) }));
  return s;
}

const SUNDAY = "2026-10-18";
const MATTERS = "It could help forecasters plan ahead, though the tests used past weather only.";

describe("corrections: ids, before, after and what each answers", () => {
  it("gives each correction the next C-NNNN after the highest stored number, in the draft's order, and lists it in the brief with its target, type and reason", () => {
    const s = plainSunday();
    s.draft.corrections = [
      corr({ finding_id: "earth-2026-0141", type: "clarification", path: "explainer.matters", after: MATTERS }),
      corr({ finding_id: "math-2026-0140", type: "update", path: "explainer.matters", after: MATTERS }),
    ];
    expect(nextCorrectionNumber(s.world.corrections)).toBe(3);
    expect(correctionId(7)).toBe("C-0007");
    const m = run(s);
    expect(m.world.corrections.map((c) => c.id)).toEqual(["C-0001", "C-0002", "C-0003", "C-0004"]);
    expect(m.corrections!.corrections).toEqual(m.world.corrections);
    expect(m.brief.corrections).toEqual([
      { id: "C-0003", finding_id: "earth-2026-0141", edition_date: null, term_id: null, issue_id: null, learn_id: null, type: "clarification", reason: { en: s.draft.corrections[0]!.reason, zh: null } },
      { id: "C-0004", finding_id: "math-2026-0140", edition_date: null, term_id: null, issue_id: null, learn_id: null, type: "update", reason: { en: s.draft.corrections[1]!.reason, zh: null } },
    ]);
    const stored = m.world.corrections.at(-2)!;
    expect(stored).toMatchObject({ id: "C-0003", date: SUNDAY, path: "explainer.matters", source_url: null, trigger: "editor", report_id: null, after: { en: MATTERS, zh: null } });
  });

  it("copies before from the stored record when no correction came earlier at that path, and from the latest earlier correction's after when one did (SPEC §8.7)", () => {
    const s = plainSunday();
    const earth = finding(s.world, "earth-2026-0141");
    const c2 = s.world.corrections.find((c) => c.id === "C-0002")!;
    s.draft.corrections = [
      corr({ finding_id: "earth-2026-0141", path: "explainer.matters", after: MATTERS }),
      corr({ finding_id: "earth-2026-0141", path: "explainer.matters", after: `${MATTERS} The service has not yet replaced its own system.` }),
      corr({ finding_id: "earth-2026-0141", path: "explainer.how_sure", after: `${c2.after.en} Checks continue.` }),
      corr({ finding_id: "earth-2026-0141", path: "explainer.matters", after: `${MATTERS} The service has not yet replaced its own system, and says so.` }),
    ];
    const m = run(s);
    const [one, two, three, four] = m.world.corrections.slice(2);
    expect(one!.before).toEqual(earth.explainer.matters);
    expect(two!.before).toEqual(one!.after);
    // A third correction at one path copies the latest earlier one's after, not the first's.
    expect(four!.before).toEqual(two!.after);
    expect(four!.before).not.toEqual(one!.after);
    // The stored C-0002 corrected how_sure on 2026-10-14: its after is the text just before, not the finding's own.
    expect(three!.before).toEqual(c2.after);
    expect(three!.before).not.toEqual(earth.explainer.how_sure);
    // The finding itself is untouched by a correction that is no removal.
    expect(finding(m.world, "earth-2026-0141")).toEqual(earth);
  });

  it("copies a before that is no L10n as English text and refuses a path the stored record has no value at", () => {
    const s = plainSunday();
    s.draft.corrections = [corr({ finding_id: "earth-2026-0141", type: "update", path: "first_published", after: "2026-10-05" })];
    const m = run(s);
    expect(m.world.corrections.at(-1)!.before).toEqual({ en: finding(s.world, "earth-2026-0141").first_published, zh: null });
    const nullValue = plainSunday();
    nullValue.draft.corrections = [corr({ finding_id: "math-2026-0140", path: "explainer.ai_helped", after: "AI helped." })];
    expect(fail(() => run(nullValue)).code).toBe("NO_VALUE");
    const noIndex = plainSunday();
    noIndex.draft.corrections = [corr({ finding_id: "earth-2026-0141", path: "sources.9.title", after: "A title" })];
    expect(fail(() => run(noIndex)).code).toBe("NO_VALUE");
    // The error names the path and the record it asked, and nothing of the text: a finding, then an edition.
    expect(fail(() => run(nullValue)).message).toBe("apply: NO_VALUE: explainer.ai_helped of math-2026-0140 holds no single value to copy as before");
    const noLine = plainSunday();
    noLine.world.briefs = [clone(worldPublished("weekday").brief)];
    noLine.draft.corrections = [corr({ edition_date: "2026-10-14", type: "clarification", path: "ideas.9.text", after: "A line." })];
    expect(fail(() => run(noLine)).message).toBe("apply: NO_VALUE: ideas.9.text of the 2026-10-14 edition holds no single value to copy as before");
    // A number, a true or a false is copied as its text; a list index counts only as written (`01` and `x` are no index).
    const flag = plainSunday();
    flag.draft.corrections = [corr({ finding_id: "earth-2026-0141", type: "update", path: "history", after: "true" })];
    expect(run(flag).world.corrections.at(-1)!.before).toEqual({ en: "false", zh: null });
    const count = plainSunday();
    count.world.briefs = [clone(worldPublished("weekday").brief)];
    count.draft.corrections = [corr({ edition_date: "2026-10-14", type: "update", path: "computed.word_count", after: "100" })];
    expect(run(count).world.corrections.at(-1)!.before).toEqual({ en: String(worldPublished("weekday").brief.computed.word_count), zh: null });
    expect(finding(plainSunday().world, "earth-2026-0141").sources.length).toBeGreaterThan(1);
    for (const path of ["sources.01.title", "sources.x.title"]) {
      const odd = plainSunday();
      odd.draft.corrections = [corr({ finding_id: "earth-2026-0141", path, after: "A title" })];
      expect(fail(() => run(odd)).code, path).toBe("NO_VALUE");
    }
    // A path that runs through a null, or past a key the record lacks, has no value either (an ApplyError, never a TypeError).
    for (const path of ["explainer.ai_helped.en", "explainer.nothing.en", "title.en.x"]) {
      const through = plainSunday();
      through.draft.corrections = [corr({ finding_id: "math-2026-0140", path, after: "A text." })];
      expect(fail(() => run(through)).code, path).toBe("NO_VALUE");
      const gone = plainSunday();
      gone.draft.corrections = [removal({ finding_id: "math-2026-0140", path })];
      expect(fail(() => run(gone)).code, path).toBe("NO_VALUE");
    }
  });

  it("keeps the ids of a vocabulary path in English with the id's fixed Chinese label, for after and before (a subfield's from config/fields.json), and files by the latest correction", () => {
    const s = plainSunday();
    s.draft.corrections = [
      corr({ finding_id: "math-2026-0140", type: "update", path: "significance", after: "major" }),
      corr({ finding_id: "phys-2026-0134", type: "update", path: "subfield", after: "quantum" }),
      corr({ finding_id: "math-2026-0140", type: "update", path: "significance", after: "notable" }),
    ];
    const m = run(s);
    const [a, b, c] = m.world.corrections.slice(2);
    expect(a!.before).toEqual({ en: "landmark", zh: idLabel("significance", "landmark")!.zh });
    expect(a!.after).toEqual({ en: "major", zh: idLabel("significance", "major")!.zh });
    expect(b!.before).toEqual({ en: "condensed-matter", zh: config.fields.fields.flatMap((f) => f.subfields).find((x) => x.id === "condensed-matter")!.zh });
    expect(b!.after.zh).toBe(config.fields.fields.flatMap((f) => f.subfields).find((x) => x.id === "quantum")!.zh);
    // filedAs() over the earlier corrections: the second correction of significance starts from the first one's value.
    expect(c!.before).toEqual(a!.after);
    expect(finding(m.world, "math-2026-0140").significance).toBe("landmark");
  });

  it("refuses a vocabulary path whose value the finding does not have (ai.confidence of a finding with no AI role)", () => {
    const s = plainSunday();
    s.draft.corrections = [corr({ finding_id: "math-2026-0140", type: "update", path: "ai.confidence", after: "confirmed" })];
    expect(fail(() => run(s)).code).toBe("NO_VALUE");
  });

  it("corrects an edition's brief: before is that brief's text, the edition is the correction's target, and the archive index marks the edition corrected", () => {
    const s = plainSunday();
    const weekday = worldPublished("weekday").brief as Brief;
    s.world.briefs = [clone(weekday)];
    s.draft.corrections = [corr({ edition_date: "2026-10-14", type: "clarification", path: "ideas.0.text", after: "The idea is the speaker's own view, not a finding." })];
    const m = run(s);
    const stored = m.world.corrections.at(-1)!;
    expect(stored).toMatchObject({ finding_id: null, edition_date: "2026-10-14", term_id: null, path: "ideas.0.text", before: weekday.ideas[0]!.text });
    expect(m.brief.corrections.at(-1)).toMatchObject({ edition_date: "2026-10-14", finding_id: null, term_id: null });
    expect(m.archiveIndex.editions.map((e) => [e.date, e.corrected])).toEqual([[SUNDAY, false], ["2026-10-14", true]]);
    expect(m.rewritten).toEqual([]);
    const missing = plainSunday();
    missing.draft.corrections = [corr({ edition_date: "2026-10-01", path: "lead.0.text", after: "A line." })];
    expect(fail(() => run(missing)).code).toBe("NO_EDITION");
  });

  it("corrects the edition being published: before is the text the brief now has", () => {
    const s = plainSunday();
    s.draft.corrections = [corr({ edition_date: SUNDAY, type: "update", path: "lead.0.text", after: "A shorter first line." })];
    const m = run(s);
    expect(m.world.corrections.at(-1)!.before).toEqual(m.brief.lead[0]!.text);
  });

  it("corrects a glossary term: before is its English term or definition, with the Chinese when the term has one", () => {
    const s = plainSunday();
    s.world.glossary.find((t) => t.id === "plasma")!.zh = { term: "電漿", definition: "一種帶電的氣體。", official: null, official_url: null };
    s.draft.corrections = [
      corr({ term_id: "plasma", type: "clarification", path: "definition", after: "A hot gas whose atoms have lost some electrons." }),
      corr({ term_id: "antimicrobial-resistance", type: "clarification", path: "definition", after: "When germs survive a drug that once killed them." }),
      corr({ term_id: "plasma", type: "update", path: "term", after: "plasma physics" }),
    ];
    const m = run(s);
    const [def, noZh, term] = m.world.corrections.slice(2);
    const plasma = s.world.glossary.find((t) => t.id === "plasma")!;
    expect(def!.before).toEqual({ en: plasma.en.definition, zh: "一種帶電的氣體。" });
    expect(noZh!.before).toEqual({ en: s.world.glossary.find((t) => t.id === "antimicrobial-resistance")!.en.definition, zh: null });
    expect(term!.before).toEqual({ en: "plasma", zh: "電漿" });
    expect(m.glossary).toBeNull();
  });

  it("sets trigger reader_report when a correction answers a report (through a decision or its own report_id), recheck for a removal at a flagged record and path, else editor", () => {
    const w = setup("weekday");
    const m = run(w);
    expect(m.world.corrections.map((c) => [c.id, c.trigger, c.report_id])).toEqual([["C-0001", "reader_report", "R-0002"], ["C-0002", "reader_report", "R-0001"]]);
    const s = plainSunday();
    s.draft.corrections = [
      corr({ finding_id: "earth-2026-0141", type: "removed", path: "explainer.matters", after: REMOVED_TEXT.en }),
      corr({ finding_id: "earth-2026-0141", type: "removed", path: "explainer.found", after: REMOVED_TEXT.en }),
      corr({ finding_id: "earth-2026-0141", type: "clarification", path: "explainer.background", after: MATTERS }),
    ];
    const flagged = [
      { finding_id: "earth-2026-0141", edition_date: null, term_id: null, issue_id: null, learn_id: null, path: "explainer.matters", code: "DUAL_USE" as const },
      { finding_id: "earth-2026-0141", edition_date: null, term_id: null, issue_id: null, learn_id: null, path: "explainer.background", code: "DUAL_USE" as const },
    ];
    const f = run(s, { flagged });
    expect(f.world.corrections.slice(2).map((c) => c.trigger)).toEqual(["recheck", "editor", "editor"]);
    expect(run(s).world.corrections.slice(2).map((c) => c.trigger)).toEqual(["editor", "editor", "editor"]);
  });

  it("does not add a correction the stored corrections already hold for D, so a rerun of the same edition writes none twice", () => {
    const s = plainSunday();
    s.draft.corrections = [corr({ finding_id: "earth-2026-0141", type: "clarification", path: "explainer.matters", after: MATTERS })];
    const first = run(s);
    expect(first.corrections).not.toBeNull();
    const again = run({ ...s, world: openWorld(first.world) });
    expect(again.corrections).toBeNull();
    expect(again.world.corrections).toEqual(first.world.corrections);
    expect(again.brief).toEqual(first.brief);
    expect(again.brief.corrections.map((c) => c.id)).toEqual(["C-0003"]);
    // A draft that repeats one correction twice stores it once.
    const twice = plainSunday();
    twice.draft.corrections = [twice.draft.corrections[0] ?? s.draft.corrections[0]!, s.draft.corrections[0]!];
    expect(run(twice).world.corrections.filter((c) => c.date === SUNDAY)).toHaveLength(1);
  });
});

describe("reports: decisions and the corrections that answer them", () => {
  it("sets status, reason, decided_by claude, resolved_on D and correction_id from a decision, and gives a JL-upheld report the id of the correction with its report_id", () => {
    const m = run(setup("weekday"));
    const r1 = m.world.reports.find((r) => r.id === "R-0001")!;
    const r2 = m.world.reports.find((r) => r.id === "R-0002")!;
    expect(r2).toMatchObject({ status: "upheld", decided_by: "claude", resolved_on: "2026-10-14", correction_id: "C-0001", reason: { en: expect.stringContaining("plane only"), zh: null } });
    expect(r1).toMatchObject({ status: "upheld", decided_by: "jl", resolved_on: "2026-10-13", reason: null, correction_id: "C-0002" });
    expect(m.reports!.reports).toEqual(m.world.reports);
    expect(m.brief.reports).toEqual([{ id: "R-0001", finding_id: r1.finding_id, status: "upheld" }].filter(() => false).concat([{ id: "R-0002", finding_id: r2.finding_id, status: "upheld" }]));
  });

  it("gives a rejected report no correction, and lists the reports decided on D (JL's closes of the intake too), sorted by id", () => {
    const s = setup("weekday");
    s.draft.corrections.shift();
    s.draft.corrections[0]!.report_id = "R-0001";
    s.draft.report_decisions = [{ report_id: "R-0002", outcome: "rejected", reason: "The paper's page says what the first text said.", correction: null }];
    s.world.reports.find((r) => r.id === "R-0001")!.resolved_on = "2026-10-14";
    const m = run(s);
    const r2 = m.world.reports.find((r) => r.id === "R-0002")!;
    expect([r2.status, r2.correction_id, r2.decided_by]).toEqual(["rejected", null, "claude"]);
    expect(m.brief.reports.map((r) => [r.id, r.status])).toEqual([["R-0001", "upheld"], ["R-0002", "rejected"]]);
    expect(m.brief.corrections.map((c) => c.id)).toEqual(["C-0001"]);
  });

  it("refuses a decision on a report that is not open, one that does not exist, a report_id that is not a report JL upheld, and a correction that answers two reports", () => {
    const decided = plainSunday();
    decided.draft.corrections = [corr({ finding_id: "earth-2026-0141", path: "explainer.matters", after: MATTERS })];
    decided.draft.report_decisions = [{ report_id: "R-0002", outcome: "upheld", reason: "It is right.", correction: 0 }];
    expect(fail(() => run(decided)).code).toBe("REPORT_STATE");
    const none = plainSunday();
    none.draft.report_decisions = [{ report_id: "R-0009", outcome: "rejected", reason: "No.", correction: null }];
    expect(fail(() => run(none)).code).toBe("NO_REPORT");
    const open = setup("weekday");
    open.draft.corrections[1]!.report_id = "R-0002";
    open.draft.report_decisions = [];
    expect(fail(() => run(open)).code).toBe("REPORT_STATE");
    const claimed = setup("weekday");
    claimed.world.reports.find((r) => r.id === "R-0001")!.correction_id = "C-0099";
    expect(fail(() => run(claimed)).code).toBe("REPORT_STATE");
    const two = setup("weekday");
    two.draft.corrections[0]!.report_id = "R-0001";
    const twoErr = fail(() => run(two));
    expect(twoErr.code).toBe("REPORT_STATE");
    expect(twoErr.message).toMatch(/correction 0 of the draft answers more than one report/);
  });

  it("applies the same edition again over what it wrote (a rerun): the report the earlier run decided is decided again and its correction is the same", () => {
    const first = setup("weekday");
    const a = run(first);
    // A rerun starts from the records before the edition's findings, with the corrections and reports the earlier run wrote.
    const second = setup("weekday");
    second.world = { ...second.world, corrections: [...clone(a.world.corrections)], reports: [...clone(a.world.reports)], glossary: [...clone(a.world.glossary)] };
    const b = run(second);
    expect(b.corrections).toBeNull();
    expect(b.world.corrections).toEqual(a.world.corrections);
    expect(b.world.reports).toEqual(a.world.reports);
    expect(b.world.glossary).toEqual(a.world.glossary);
    expect(b.brief).toEqual(a.brief);
    expect(b.findings).toEqual(a.findings);
  });
});

// ── The removal: the one rewrite (SPEC §4.10) ────────────────────────────────────────────────────

/** The Sunday world with its weekday brief stored and an archive index built over it. */
function withArchive(s: Setup): ArchiveIndex {
  const weekday = worldPublished("weekday").brief as Brief;
  s.world.briefs = [clone(weekday)];
  return updateArchiveIndex(null, { brief: weekday, findings: s.world.findings, rewritten: [], snapshots: {}, corrections: s.world.corrections, briefs: [] });
}

const removal = (over: Partial<DraftCorrection>): DraftCorrection => corr({ type: "removed", after: REMOVED_TEXT.en, ...over });

describe("a removed correction rewrites its path (SPEC §4.10)", () => {
  it("replaces an L10n of a finding with REMOVED_TEXT in both languages, stores REMOVED_BEFORE and never the old text, and writes the finding with updated D", () => {
    const s = plainSunday();
    const old = clone(finding(s.world, "earth-2026-0141"));
    s.draft.corrections = [removal({ finding_id: "earth-2026-0141", path: "explainer.how_sure" })];
    const m = run(s);
    const f = finding(m.world, "earth-2026-0141");
    expect(f.explainer.how_sure).toEqual(REMOVED_TEXT);
    expect(f.explainer.found).toEqual(old.explainer.found);
    expect([f.updated, f.briefs, f.rung, f.sources]).toEqual([SUNDAY, old.briefs, old.rung, old.sources]);
    expect(m.findings.map((x) => x.id)).toContain("earth-2026-0141");
    const c = m.world.corrections.at(-1)!;
    expect([c.before, c.after, c.type, c.trigger]).toEqual([REMOVED_BEFORE, REMOVED_TEXT, "removed", "editor"]);
    // The new correction never holds the removed text (an earlier correction at the same path still holds it: see the report's spec issues).
    expect(JSON.stringify(c)).not.toContain(old.explainer.how_sure.en);
  });

  it("replaces a plain string of free text with REMOVED_TEXT's English (a source's title, a person's name, an AI system's name)", () => {
    const s = plainSunday();
    s.draft.corrections = [
      removal({ finding_id: "earth-2026-0141", path: "sources.1.title" }),
      removal({ finding_id: "earth-2026-0141", path: "who.0.name" }),
      removal({ finding_id: "earth-2026-0141", path: "ai.systems.0.name" }),
    ];
    const f = finding(run(s).world, "earth-2026-0141");
    expect([f.sources[1]!.title, f.who[0]!.name, f.ai.systems[0]!.name]).toEqual([REMOVED_TEXT.en, REMOVED_TEXT.en, REMOVED_TEXT.en]);
    expect(f.sources[0]!.title).toBe(finding(s.world, "earth-2026-0141").sources[0]!.title);
  });

  it("removes a source's url and takes the finding's reference off that address in the archive index, dropping the entry when no reference is left", () => {
    const s = plainSunday();
    const url = finding(s.world, "earth-2026-0141").sources[1]!.url;
    const prev = withArchive(s);
    expect(prev.urls[normalizeUrl(url)]!.refs).toEqual(["earth-2026-0141"]);
    s.draft.corrections = [removal({ finding_id: "earth-2026-0141", path: "sources.1.url" })];
    const m = run(s, { world: { ...s.world, archive: prev } });
    expect(finding(m.world, "earth-2026-0141").sources[1]!.url).toBe(REMOVED_TEXT.en);
    expect(m.archiveIndex.urls[normalizeUrl(url)]).toBeUndefined();
    expect(Object.keys(m.archiveIndex.urls)).not.toContain(REMOVED_TEXT.en);
    expect(Object.keys(m.archiveIndex.urls).length).toBe(Object.keys(prev.urls).length - 1);
  });

  it("keeps an address's entry when another record still cites it", () => {
    const s = plainSunday();
    const shared = finding(s.world, "earth-2026-0141").sources[1]!;
    const other = finding(s.world, "math-2026-0140");
    other.sources.push({ ...clone(shared), id: `s${other.sources.length + 1}` });
    const prev = withArchive(s);
    s.draft.corrections = [removal({ finding_id: "earth-2026-0141", path: "sources.1.url" })];
    const m = run(s, { world: { ...s.world, archive: prev } });
    expect(m.archiveIndex.urls[normalizeUrl(shared.url)]!.refs).toEqual(["math-2026-0140"]);
  });

  it("removes a figure's image and credit, and a reaction's quote", () => {
    const s = plainSunday();
    const f = finding(s.world, "earth-2026-0141");
    f.figure = { source_id: "s1", image_url: "https://www.science.org/ut-sample/figure-1.png", licence: "CC-BY-4.0", licence_quote: "Figures are licensed CC BY 4.0.", credit: "Figure 1, SAMPLE", alt: { en: "A map of ten-day forecasts.", zh: null } };
    s.draft.corrections = [removal({ finding_id: "earth-2026-0141", path: "figure.image_url" }), removal({ finding_id: "earth-2026-0141", path: "figure.credit" }), removal({ finding_id: "earth-2026-0141", path: "figure.alt" })];
    const g = finding(run(s).world, "earth-2026-0141");
    expect(g.figure).toMatchObject({ image_url: REMOVED_TEXT.en, credit: REMOVED_TEXT.en, alt: REMOVED_TEXT, licence: "CC-BY-4.0" });
  });

  it("recomputes the finding's disclosure after a removal", () => {
    const s = plainSunday();
    const f = finding(s.world, "earth-2026-0141");
    f.explainer.matters = { en: "Anthropic wrote the first version of the model.", zh: null };
    f.disclosure = true;
    s.draft.corrections = [removal({ finding_id: "earth-2026-0141", path: "explainer.matters" })];
    expect(finding(run(s).world, "earth-2026-0141").disclosure).toBe(false);
    const host = plainSunday();
    const h = finding(host.world, "earth-2026-0141");
    h.sources[1]!.url = "https://www.anthropic.com/research/ut-sample";
    h.disclosure = true;
    host.draft.corrections = [removal({ finding_id: "earth-2026-0141", path: "explainer.matters" })];
    expect(finding(run(host).world, "earth-2026-0141").disclosure).toBe(true);
  });

  it("rewrites the brief being published in place and counts its computed again (a removed text counts none)", () => {
    const base = plainSunday();
    const without = run(base);
    const s = plainSunday();
    s.draft.corrections = [removal({ edition_date: SUNDAY, path: "lead.0.text" })];
    const m = run(s);
    expect(m.brief.lead[0]!.text).toEqual(REMOVED_TEXT);
    expect(m.rewritten).toEqual([]);
    expect(m.brief.computed.word_count).toBe(without.brief.computed.word_count - countWords(without.brief.lead[0]!.text.en));
    expect(m.brief.corrections.at(-1)).toMatchObject({ type: "removed", edition_date: SUNDAY });
  });

  it("rewrites an earlier brief: it joins the result, its computed is counted again, and its own edition is marked corrected", () => {
    const s = plainSunday();
    const prev = withArchive(s);
    const weekday = clone(s.world.briefs[0]!) as Brief;
    s.draft.corrections = [removal({ edition_date: "2026-10-14", path: "ideas.0.text" })];
    const m = run(s, { world: { ...s.world, archive: prev } });
    expect(m.rewritten).toHaveLength(1);
    const rb = m.rewritten[0]! as Brief;
    expect(rb.date).toBe("2026-10-14");
    expect(rb.ideas[0]!.text).toEqual(REMOVED_TEXT);
    expect(rb.ideas[1]).toEqual(weekday.ideas[1]);
    expect(rb.computed.word_count).toBe(weekday.computed.word_count - countWords(weekday.ideas[0]!.text.en));
    expect(rb.computed.source_count).toBe(weekday.computed.source_count);
    expect(m.world.briefs.map((b) => b.date)).toEqual(["2026-10-14", SUNDAY]);
    expect(m.world.briefs[0]).toEqual(rb);
    expect(m.archiveIndex.editions.map((e) => [e.date, e.corrected])).toEqual([[SUNDAY, false], ["2026-10-14", true]]);
    // The input's brief is not changed.
    expect(s.world.briefs[0]).toEqual(weekday);
  });

  it("removes a brief source's address, and with it the brief's reference in the archive index", () => {
    const s = plainSunday();
    const prev = withArchive(s);
    const url = s.world.briefs[0]!.sources[2]!.url;
    expect(prev.urls[normalizeUrl(url)]!.refs).toContain("2026-10-14/brief");
    s.draft.corrections = [removal({ edition_date: "2026-10-14", path: "sources.2.url" })];
    const m = run(s, { world: { ...s.world, archive: prev } });
    expect(m.rewritten[0]!.sources[2]!.url).toBe(REMOVED_TEXT.en);
    expect(m.archiveIndex.urls[normalizeUrl(url)]).toBeUndefined();
  });

  it("replaces a term's definition in English and, when the term has a Chinese form, in Chinese; the glossary file is written", () => {
    const s = plainSunday();
    const plasma = s.world.glossary.find((t) => t.id === "plasma")!;
    plasma.zh = { term: "電漿", definition: "一種帶電的氣體。", official: null, official_url: null };
    s.draft.corrections = [removal({ term_id: "plasma", path: "definition" }), removal({ term_id: "antimicrobial-resistance", path: "definition" })];
    const m = run(s);
    const got = m.glossary!.terms.find((t) => t.id === "plasma")!;
    expect(got.en).toEqual({ term: "plasma", definition: REMOVED_TEXT.en });
    expect(got.zh).toEqual({ term: "電漿", definition: REMOVED_TEXT.zh, official: null, official_url: null });
    expect(m.glossary!.terms.find((t) => t.id === "antimicrobial-resistance")!.zh).toBeNull();
    expect(m.glossary!.terms.find((t) => t.id === "antimicrobial-resistance")!.en.definition).toBe(REMOVED_TEXT.en);
  });

  it("refuses a removal where the record has no text (a null value, a missing index, an unknown finding, term or edition)", () => {
    const nullValue = plainSunday();
    nullValue.draft.corrections = [removal({ finding_id: "math-2026-0140", path: "explainer.ai_helped" })];
    expect(fail(() => run(nullValue)).code).toBe("NO_VALUE");
    const noIndex = plainSunday();
    noIndex.draft.corrections = [removal({ finding_id: "earth-2026-0141", path: "who.5.name" })];
    expect(fail(() => run(noIndex)).code).toBe("NO_VALUE");
    const noFinding = plainSunday();
    noFinding.draft.corrections = [removal({ finding_id: "earth-2026-0999", path: "title" })];
    expect(fail(() => run(noFinding)).code).toBe("NO_FINDING");
    const noTerm = plainSunday();
    noTerm.draft.corrections = [removal({ term_id: "no-such-term", path: "definition" })];
    expect(fail(() => run(noTerm)).code).toBe("NO_VALUE");
    const noEdition = plainSunday();
    noEdition.draft.corrections = [removal({ edition_date: "2026-10-01", path: "lead.0.text" })];
    expect(fail(() => run(noEdition)).code).toBe("NO_EDITION");
    const noText = plainSunday();
    noText.draft.corrections = [removal({ finding_id: "earth-2026-0141", path: "explainer" })];
    expect(fail(() => run(noText)).code).toBe("NO_VALUE");
    expect(fail(() => run(noText)).message).toBe("apply: NO_VALUE: explainer of earth-2026-0141 holds no text to remove");
    const noLine = plainSunday();
    noLine.world.briefs = [clone(worldPublished("weekday").brief)];
    noLine.draft.corrections = [removal({ edition_date: "2026-10-14", path: "ideas" })];
    expect(fail(() => run(noLine)).message).toBe("apply: NO_VALUE: ideas of the 2026-10-14 edition holds no text to remove");
  });
});

// ── Disclosure (SPEC §4.4) ───────────────────────────────────────────────────────────────────────

const readFindings = (dir: string): Finding[] =>
  fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort().map((n) => Finding.parse(JSON.parse(fs.readFileSync(path.join(dir, n), "utf8"))));

describe("disclosure", () => {
  it("reads a finding as the Ledger seeder does: the same answer on every stored finding of content/ and of the sample", () => {
    const stored = readFindings(path.join(REPO_ROOT, "content", "findings"));
    const sample = readFindings(path.join(REPO_ROOT, "fixtures", "site-content", "findings"));
    const all = [...stored, ...sample];
    expect(all.length).toBeGreaterThan(60);
    for (const f of all) expect(findingDisclosure(f, config), f.id).toBe(disclosureOf(f, config));
    // No sample finding names a lab, so the agreement on the sample is on the false answer; the true answer is held to the seeder below.
    // content/ is not pinned to the false answer: the 2026 catch-up stores findings that rest on a lab's own systems and say so (SPEC §8.14).
    expect(sample.every((f) => !disclosureOf(f, config))).toBe(true);
    const named = clone(all[0]!);
    named.explainer.matters = { en: `${named.explainer.matters.en} Anthropic is named.`, zh: named.explainer.matters.zh };
    expect(disclosureOf(named, config)).toBe(true);
    expect(findingDisclosure(named, config)).toBe(true);
    const linked = clone(all[0]!);
    linked.sources[0]!.url = "https://www.anthropic.com/research/ut-sample";
    expect(findingDisclosure(linked, config)).toBe(disclosureOf(linked, config));
    expect(findingDisclosure(linked, config)).toBe(true);
  });

  it("is true for Anthropic or Claude as whole words in any English string of the finding, and for a source on an Anthropic host, and false for a person named Claude or a Chinese-only mention", () => {
    const base = (): Finding => clone(finding(worldState("weekday"), "earth-2026-0141"));
    const text = base();
    text.explainer.matters = { en: "The model was trained by Anthropic and tested by others.", zh: null };
    expect(findingDisclosure(text, config)).toBe(true);
    const claude = base();
    claude.explainer.matters = { en: "Claude helped draft the abstract of the paper.", zh: null };
    expect(findingDisclosure(claude, config)).toBe(true);
    const maker = base();
    maker.ai.systems[0]!.maker = "Anthropic";
    expect(findingDisclosure(maker, config)).toBe(true);
    const title = base();
    title.sources[0]!.title = "A report from Anthropic";
    expect(findingDisclosure(title, config)).toBe(true);
    for (const host of ["https://www.anthropic.com/research/ut-sample", "https://anthropic.com/news/ut-sample", "https://claude.com/blog/ut-sample"]) {
      const h = base();
      h.sources[0]!.url = host;
      expect(findingDisclosure(h, config), host).toBe(true);
    }
    const person = base();
    person.explainer.matters = { en: "Claude Shannon founded information theory, and the paper builds on it.", zh: null };
    expect(findingDisclosure(person, config)).toBe(false);
    const zhOnly = base();
    zhOnly.explainer.matters = { en: "It could help forecasters plan ahead.", zh: "Anthropic 協助撰寫。" };
    expect(findingDisclosure(zhOnly, config)).toBe(false);
    const word = base();
    word.explainer.matters = { en: "The Anthropically named principle is a idea in cosmology.", zh: null };
    expect(findingDisclosure(word, config)).toBe(false);
    expect(findingDisclosure(base(), config)).toBe(false);
  });

  const BSRC = (id: string, url = "https://example.org/a", title = "A title", publisher = "A publisher"): Brief["sources"][number] => ({
    id, kind: "paper", title, publisher, affiliation: null, url, doi: null, published_at: "2026-10-01", seen_as: "search", added: "2026-10-14",
  });
  const L = (en: string): { en: string; zh: null } => ({ en, zh: null });
  const mini = (over: Partial<Pick<Brief, "ideas" | "also" | "deep_dive" | "review" | "sources">>): Pick<Brief, "ideas" | "also" | "deep_dive" | "review" | "sources"> => ({
    ideas: [], also: [], deep_dive: null, review: null, sources: [], ...over,
  });
  const noFindings = new Map<string, { disclosure: boolean }>();

  it("names the brief-level paths that match: ideas.<i>, also.<i>, deep_dive and review, in that order, by text, by who, by a cited source's title or publisher, and by an Anthropic host", () => {
    const brief = mini({
      sources: [BSRC("b1"), BSRC("b2", "https://example.org/b", "Anthropic's note"), BSRC("b3", "https://example.org/c", "T", "Claude Press"), BSRC("b4", "https://www.anthropic.com/news/x")],
      ideas: [
        { text: L("Claude could change how proofs are written."), who: "A. Person", source_id: "b1" },
        { text: L("A plain idea."), who: "A. Person", source_id: "b1" },
        { text: L("A plain idea."), who: "Anthropic's chief scientist", source_id: "b1" },
        { text: L("A plain idea."), who: "A. Person", source_id: "b2" },
        { text: L("A plain idea."), who: "A. Person", source_id: "b3" },
        { text: L("A plain idea."), who: "A. Person", source_id: "b4" },
      ],
      also: [{ title: L("A plain title."), field: "physics", source_id: "b1" }, { title: L("Anthropic releases a model."), field: "physics", source_id: "b1" }, { title: L("A plain title."), field: "physics", source_id: "b4" }],
      deep_dive: { finding_id: "x-1", text: L("A plain dive."), source_ids: ["b1", "b2"], why_today: "news" },
      review: { big_picture: L("A plain week."), remarkable: null, strongest_against: { text: NONE_FOUND, finding_ids: [], source_ids: [] }, field_counts: [], fell: [], setbacks: [] },
    });
    expect(briefDisclosure(brief, new Map([["x-1", { disclosure: false }]]), config)).toEqual(["ideas.0", "ideas.2", "ideas.3", "ideas.4", "ideas.5", "also.1", "also.2", "deep_dive"]);
    expect(briefDisclosure(mini({}), noFindings, config)).toEqual([]);
  });

  it("names the deep dive by its finding's disclosure, and the review by its big picture, remarkable note, strongest evidence, a source of it or its remarkable finding's disclosure", () => {
    const dive = (id: string): Pick<Brief, "deep_dive"> => ({ deep_dive: { finding_id: id, text: L("A plain dive."), source_ids: [], why_today: "news" } });
    expect(briefDisclosure(mini(dive("x-1")), new Map([["x-1", { disclosure: true }]]), config)).toEqual(["deep_dive"]);
    expect(briefDisclosure(mini(dive("x-1")), new Map([["x-1", { disclosure: false }]]), config)).toEqual([]);
    expect(fail(() => briefDisclosure(mini(dive("x-2")), noFindings, config)).code).toBe("NO_FINDING");
    const review = (over: Partial<NonNullable<Brief["review"]>>): Pick<Brief, "review"> => ({
      review: { big_picture: L("A plain week."), remarkable: null, strongest_against: { text: L("A plain setback."), finding_ids: [], source_ids: [] }, field_counts: [], fell: [], setbacks: [], ...over },
    });
    const sources = [BSRC("b1", "https://www.anthropic.com/news/x")];
    expect(briefDisclosure(mini(review({ big_picture: L("Claude was mentioned.") })), noFindings, config)).toEqual(["review"]);
    expect(briefDisclosure(mini(review({ remarkable: { finding_id: "x-1", note: L("Anthropic built it.") } })), new Map([["x-1", { disclosure: false }]]), config)).toEqual(["review"]);
    expect(briefDisclosure(mini(review({ remarkable: { finding_id: "x-1", note: L("A note.") } })), new Map([["x-1", { disclosure: true }]]), config)).toEqual(["review"]);
    expect(briefDisclosure(mini(review({ strongest_against: { text: L("Claude erred."), finding_ids: [], source_ids: [] } })), noFindings, config)).toEqual(["review"]);
    expect(briefDisclosure({ ...mini(review({ strongest_against: { text: L("A plain setback."), finding_ids: [], source_ids: ["b1"] } })), sources }, noFindings, config)).toEqual(["review"]);
    expect(briefDisclosure(mini(review({})), noFindings, config)).toEqual([]);
  });

  it("writes the brief's disclosure paths and each written finding's disclosure into the result", () => {
    const s = setup("sunday");
    s.draft.deep_dive!.text = `${s.draft.deep_dive!.text} Anthropic is one of the labs named.`;
    const m = run(s);
    expect(m.brief.disclosure).toEqual(["deep_dive"]);
    for (const f of m.findings) expect(f.disclosure, f.id).toBe(findingDisclosure(f, config));
    // A finding the deep dive is about that mentions Anthropic makes the deep dive carry the notice.
    const t = setup("sunday");
    const stored = finding(t.world, "bio-2026-0143");
    stored.explainer.matters = { en: `${stored.explainer.matters.en} Claude proposed the molecules.`, zh: stored.explainer.matters.zh };
    expect(run(t).brief.disclosure).toEqual(["deep_dive"]);
  });
});

// ── The page total and the other counts (SPEC §4.5 computed; §4.12 WORDS, ZH_CHARS) ──────────────

describe("computed", () => {
  const sample = buildSample();
  const findingBy = new Map(sample.state.findings.map((f) => [f.id, f]));

  it("recounts each stored brief of the sample as it was written: words, Chinese characters, findings shown and sources", () => {
    for (const day of sample.days) expect(briefComputed(day.brief, findingBy), day.date).toEqual(day.brief.computed);
  });

  it("counts the words and Chinese characters of exactly what the validator's own page total counts", () => {
    for (const day of sample.days) {
      const b = day.brief;
      const input = buildPublishedInput(b, { findings: sample.state.findings, terms: sample.state.glossary, corrections: sample.state.corrections, reports: sample.state.reports }, { config, publishing: day.date });
      const page = pageProseOf(input);
      const c = briefComputed(b, findingBy);
      expect(c.word_count, day.date).toBe(page.reduce((n, e) => n + countWords(e.text), 0));
      if (b.languages.zh) {
        const place = (e: { readonly record: unknown; readonly at: string }): string => `${JSON.stringify(e.record)}|${e.at}`;
        const shown = new Set(page.map(place));
        const twins = input.inventory.entries.filter((e) => e.lang === "zh" && e.kind === "prose" && !e.removed && shown.has(place(e)));
        expect(c.zh_chars, day.date).toBe(twins.reduce((n, e) => n + countZhChars(e.text), 0));
      } else {
        expect(c.zh_chars, day.date).toBeNull();
      }
    }
  });

  it("counts the findings the story and items show, and the brief's sources with those that its new findings added that day, not later ones", () => {
    const day = sample.days.find((d) => d.date === "2026-10-14")!;
    const b = day.brief as Brief;
    const c = briefComputed(b, findingBy);
    expect(c.finding_count).toBe(1 + b.items.length);
    const newIds = [b.story!, ...b.items].filter((i) => i.new).map((i) => i.finding_id);
    expect(c.source_count).toBe(b.sources.length + newIds.reduce((n, id) => n + findingBy.get(id)!.sources.filter((s) => s.added === "2026-10-14").length, 0));
    // A source added to a new finding on a later day is not counted for this brief.
    const later = new Map(findingBy);
    const f = clone(findingBy.get(newIds[0]!)!);
    f.sources.push({ ...clone(f.sources[0]!), id: `s${f.sources.length + 1}`, url: "https://example.org/later", added: "2026-10-16" });
    later.set(f.id, f);
    expect(briefComputed(b, later).source_count).toBe(c.source_count);
  });

  it("counts a removed text as none, and a brief with no Chinese as zh_chars null", () => {
    const day = sample.days.find((d) => d.date === "2026-10-14")!;
    const b = clone(day.brief) as Brief;
    const full = briefComputed(b, findingBy);
    const gone = b.lead[0]!.text.en;
    b.lead[0]!.text = { ...REMOVED_TEXT };
    const less = briefComputed(b, findingBy);
    expect(less.word_count).toBe(full.word_count - countWords(gone));
    expect(less.zh_chars).toBe(full.zh_chars! - countZhChars((day.brief as Brief).lead[0]!.text.zh!));
    b.languages = { en: true, zh: false };
    expect(briefComputed(b, findingBy).zh_chars).toBeNull();
  });

  it("refuses a new item whose finding is not stored", () => {
    const b = clone(sample.days.find((d) => d.date === "2026-10-14")!.brief);
    expect(fail(() => briefComputed(b, new Map())).code).toBe("NO_FINDING");
  });

  it("counts the words of a Monday's review, NONE_FOUND included, as the validator does", () => {
    const m = run(setup("monday-short"));
    expect(m.brief.review!.strongest_against.text).toEqual(NONE_FOUND);
    const world = new Map(m.world.findings.map((f) => [f.id, f]));
    const input = buildPublishedInput(m.brief, { findings: m.world.findings, terms: m.world.glossary, corrections: m.world.corrections, reports: m.world.reports }, { config, publishing: m.brief.date });
    expect(briefComputed(m.brief, world).word_count).toBe(pageProseOf(input).reduce((n, e) => n + countWords(e.text), 0));
    expect(m.brief.computed.word_count).toBe(briefComputed(m.brief, world).word_count);
  });
});

// ── The week in review (SPEC §4.5) ───────────────────────────────────────────────────────────────

describe("weekReview", () => {
  const D = "2026-10-19";
  const base = finding(worldState("monday"), "math-2026-0131");
  const entry = (rung: string, recorded: string, by = "agent"): Finding["rung_history"][number] =>
    ({ rung, date: recorded, recorded, source_id: "s1", by, note: null }) as Finding["rung_history"][number];
  const fnd = (id: string, over: Partial<Finding> = {}): Finding => {
    const f = { ...clone(base), id, history: false, ...over } as Finding;
    f.rung = f.rung_history.at(-1)!.rung;
    return f;
  };
  const counts = (r: ReturnType<typeof weekReview>): Record<string, [number, number]> =>
    Object.fromEntries(r.field_counts.filter((c) => c.reported > 0).map((c) => [c.field, [c.reported, c.counted]]));

  it("counts, for each field in order, the findings first briefed in the seven editions D - 7 to D - 1 (never a history entry), and those of them not filed as setbacks whose rung is counted", () => {
    const inside = fnd("math-2026-1001", { first_brief: "2026-10-12", briefs: ["2026-10-12"], rung_history: [entry("checked", "2026-10-12")] });
    const dayBefore = fnd("math-2026-1002", { first_brief: "2026-10-18", briefs: ["2026-10-18"], rung_history: [entry("claimed", "2026-10-18")] });
    const tooEarly = fnd("math-2026-1003", { first_brief: "2026-10-11", briefs: ["2026-10-11"], rung_history: [entry("checked", "2026-10-11")] });
    const today = fnd("math-2026-1004", { first_brief: D, briefs: [D], rung_history: [entry("checked", D)] });
    const seed = fnd("math-2026-1005", { first_brief: "2026-10-13", briefs: ["2026-10-13"], history: true, rung_history: [entry("checked", "2026-10-13")] });
    const setback = fnd("math-2026-1006", { first_brief: "2026-10-14", briefs: ["2026-10-14"], kind: "setback", rung_history: [entry("confirmed", "2026-10-14")] });
    const applied = fnd("phys-2026-1007", { field: "physics", subfield: "quantum", first_brief: "2026-10-15", briefs: ["2026-10-15"], rung_history: [entry("applied", "2026-10-15")] });
    const r = weekReview([inside, dayBefore, tooEarly, today, seed, setback, applied], [], D);
    expect(r.field_counts.map((c) => c.field)).toEqual([...FIELDS]);
    expect(counts(r)).toEqual({ mathematics: [3, 1], physics: [1, 1] });
    expect(r.setbacks).toEqual(["math-2026-1006"]);
    expect(r.fell).toEqual([]);
  });

  it("lists a finding that fell in the week once, sorted: a later entry recorded in the week at disputed or retracted, never the first entry, a seed's, one recorded on the first brief of a finding a draft created, or one outside the week", () => {
    const fell = fnd("math-2026-2001", { first_brief: "2026-10-01", rung_history: [entry("checked", "2026-10-01"), entry("disputed", "2026-10-15"), entry("retracted", "2026-10-16")] });
    const fell2 = fnd("bio-2026-2008", { field: "biology", subfield: "drugs", first_brief: "2026-10-01", rung_history: [entry("checked", "2026-10-01"), entry("retracted", "2026-10-18")] });
    const first = fnd("math-2026-2002", { first_brief: "2026-10-15", rung_history: [entry("retracted", "2026-10-15")] });
    const seed = fnd("math-2026-2003", { first_brief: "2026-10-01", rung_history: [entry("checked", "2026-10-01"), entry("disputed", "2026-10-15", "seed")] });
    const same = fnd("math-2026-2004", { first_brief: "2026-10-15", rung_history: [entry("claimed", "2026-10-15"), entry("disputed", "2026-10-15")] });
    const early = fnd("math-2026-2005", { first_brief: "2026-10-01", rung_history: [entry("checked", "2026-10-01"), entry("disputed", "2026-10-11")] });
    const late = fnd("math-2026-2006", { first_brief: "2026-10-01", rung_history: [entry("checked", "2026-10-01"), entry("disputed", D)] });
    const climbed = fnd("math-2026-2007", { first_brief: "2026-10-01", rung_history: [entry("claimed", "2026-10-01"), entry("checked", "2026-10-15")] });
    const r = weekReview([fell, fell2, first, seed, same, early, late, climbed], [], D);
    // Finding id order: the counter before the field, so math-2026-2001 comes before bio-2026-2008 (code unit order would reverse them).
    expect(r.fell).toEqual(["math-2026-2001", "bio-2026-2008"]);
    expect(weekReview([fell2, fell], [], D).fell).toEqual(["math-2026-2001", "bio-2026-2008"]);
  });

  it("lists the setbacks in finding id order, the counter before the field", () => {
    const setback = (id: string, over: Partial<Finding> = {}): Finding =>
      fnd(id, { first_brief: "2026-10-15", briefs: ["2026-10-15"], kind: "setback", rung_history: [entry("checked", "2026-10-15")], ...over });
    const list = [setback("soc-2026-1013", { field: "social", subfield: "economics" }), setback("bio-2026-1015", { field: "biology", subfield: "drugs" }), setback("math-2026-1011")];
    expect(weekReview(list, [], D).setbacks).toEqual(["math-2026-1011", "soc-2026-1013", "bio-2026-1015"]);
    expect(weekReview([...list].reverse(), [], D).setbacks).toEqual(["math-2026-1011", "soc-2026-1013", "bio-2026-1015"]);
  });

  it("counts a Ledger seed's retraction recorded on the day an edition first shows it as a fall (SPEC §4.5): the seed's own entry is the baseline, the exclusion is for a finding a draft created", () => {
    const seedEntry = entry("checked", "2026-06-01", "seed");
    const shown = "2026-10-15";
    // The data-only edition has recorded the retraction and no edition has shown the finding yet (`first_brief` null); then the full
    // edition of the same morning shows it and sets `first_brief`: the Monday review says the same either way.
    for (const by of ["script", "agent"]) {
      for (const firstBrief of [null, shown]) {
        const seed = fnd("bio-2025-5001", {
          field: "biology", subfield: "drugs", history: true, first_brief: firstBrief, briefs: firstBrief === null ? [] : [firstBrief],
          rung_history: [seedEntry, entry("retracted", shown, by)],
        });
        expect(weekReview([seed], [], D).fell, `${by} ${firstBrief}`).toEqual(["bio-2025-5001"]);
      }
    }
    // The twin that is not a seed: the same entries on a finding a draft created, recorded on its first brief, are no fall.
    const created = fnd("bio-2026-5002", { field: "biology", subfield: "drugs", first_brief: shown, briefs: [shown], rung_history: [seedEntry, entry("retracted", shown, "script")] });
    expect(weekReview([created], [], D).fell).toEqual([]);
    // The seed's own entries are no fall, whatever their date, `first_brief` and `history` say.
    const own = fnd("bio-2025-5003", { field: "biology", subfield: "drugs", history: true, first_brief: shown, briefs: [shown], rung_history: [seedEntry, entry("retracted", shown, "seed")] });
    expect(weekReview([own], [], D).fell).toEqual([]);
    // Its first entry is no fall, and neither is an entry outside the week or one at a rung that is not a fall.
    const only = fnd("bio-2025-5004", { field: "biology", subfield: "drugs", history: true, first_brief: shown, briefs: [shown], rung_history: [entry("retracted", shown, "script")] });
    const early = fnd("bio-2025-5005", { field: "biology", subfield: "drugs", history: true, first_brief: "2026-10-11", briefs: ["2026-10-11"], rung_history: [seedEntry, entry("retracted", "2026-10-11", "script")] });
    const today = fnd("bio-2025-5006", { field: "biology", subfield: "drugs", history: true, first_brief: D, briefs: [D], rung_history: [seedEntry, entry("retracted", D, "script")] });
    const climbed = fnd("bio-2025-5007", { field: "biology", subfield: "drugs", history: true, first_brief: shown, briefs: [shown], rung_history: [entry("preprint", "2026-06-01", "seed"), entry("checked", shown, "script")] });
    expect(weekReview([only, early, today, climbed], [], D).fell).toEqual([]);
  });

  it("excepts a catch-up finding's entries as it excepts the seed's (SPEC §4.16, finding 19)", () => {
    const shown = "2026-10-15";
    const entries = [entry("preprint", "2026-03-01", "catch_up"), entry("retracted", shown, "catch_up")];
    const caught = fnd("bio-2026-5008", { field: "biology", subfield: "drugs", history: false, catch_up: true, first_brief: null, briefs: [], rung_history: entries });
    expect(weekReview([caught], [], D).fell).toEqual([]);
    // The same entries written by the script are a fall: only `by` "catch_up" is excepted.
    const scripted = fnd("bio-2026-5009", { field: "biology", subfield: "drugs", history: false, catch_up: true, first_brief: null, briefs: [], rung_history: [entry("preprint", "2026-03-01", "catch_up"), entry("retracted", shown, "script")] });
    expect(weekReview([scripted], [], D).fell).toEqual(["bio-2026-5009"]);
  });

  it("is read the same way by the sample builder's weekFacts() on a Ledger seed's first showing: the same fell, setbacks and field counts for each case", () => {
    const seedEntry = entry("checked", "2026-06-01", "seed");
    const shown = "2026-10-15";
    const seedOf = (id: string, over: Partial<Finding>): Finding => fnd(id, { field: "biology", subfield: "drugs", history: true, first_brief: shown, briefs: [shown], ...over });
    const cases: Record<string, Finding[]> = {
      "the script's retraction on the seed's first brief": [seedOf("bio-2025-5201", { rung_history: [seedEntry, entry("retracted", shown, "script")] })],
      "the data-only morning, no first brief yet": [seedOf("bio-2025-5202", { first_brief: null, briefs: [], rung_history: [seedEntry, entry("retracted", shown, "script")] })],
      "the same entries on a finding a draft created": [fnd("bio-2026-5203", { field: "biology", subfield: "drugs", first_brief: shown, briefs: [shown], rung_history: [seedEntry, entry("retracted", shown, "script")] })],
      "the seed's own entry on its first brief": [seedOf("bio-2025-5204", { rung_history: [seedEntry, entry("retracted", shown, "seed")] })],
      "a setback seed first shown in the week": [seedOf("bio-2025-5205", { kind: "setback", rung_history: [seedEntry, entry("disputed", shown, "agent")] })],
      "a retraction on another day than the first brief": [seedOf("bio-2025-5206", { rung_history: [seedEntry, entry("retracted", "2026-10-16", "agent")] })],
      // The edition is the day the entry was recorded, not the date of its notice (`date`): a draft-created finding's entry recorded on its
      // first brief is no fall whatever the notice's date, and one recorded the day after is a fall.
      "a notice dated before the first brief of a draft-created finding, recorded in it": [
        fnd("bio-2026-5207", { field: "biology", subfield: "drugs", first_brief: shown, briefs: [shown], rung_history: [entry("claimed", shown), { ...entry("retracted", shown, "script"), date: "2026-10-01" }] }),
      ],
      "a notice dated on the first brief, recorded the day after": [
        fnd("bio-2026-5208", { field: "biology", subfield: "drugs", first_brief: shown, briefs: [shown], rung_history: [entry("claimed", shown), { ...entry("retracted", "2026-10-16", "script"), date: shown }] }),
      ],
      "a seed's retraction recorded on its first brief with an older notice date": [
        seedOf("bio-2025-5209", { rung_history: [seedEntry, { ...entry("retracted", shown, "script"), date: "2026-10-01" }] }),
      ],
      // A first entry is never a change, whoever wrote it: a Ledger seed whose one entry is a script's retraction recorded in the week.
      "a history finding whose only entry is a script's retraction in the week": [seedOf("bio-2025-5213", { rung_history: [entry("retracted", shown, "script")] })],
      // Finding id order is the counter before the field: math-2026-5211 comes before bio-2026-5212, which code unit order would reverse.
      "two falls, listed in the order the records come in": [
        fnd("bio-2026-5212", { field: "biology", subfield: "drugs", first_brief: "2026-10-01", briefs: ["2026-10-01"], rung_history: [entry("checked", "2026-10-01"), entry("retracted", "2026-10-16", "agent")] }),
        fnd("math-2026-5211", { first_brief: "2026-10-01", briefs: ["2026-10-01"], rung_history: [entry("checked", "2026-10-01"), entry("disputed", "2026-10-17", "script")] }),
      ],
    };
    for (const [name, list] of Object.entries(cases)) {
      const { findings: _count, ...facts } = weekFacts(list, [], D);
      expect(facts, name).toEqual(weekReview(list, [], D));
    }
    expect(weekFacts(cases["the script's retraction on the seed's first brief"]!, [], D).fell).toEqual(["bio-2025-5201"]);
    expect(weekFacts(cases["the data-only morning, no first brief yet"]!, [], D).fell).toEqual(["bio-2025-5202"]);
    expect(weekFacts(cases["the same entries on a finding a draft created"]!, [], D).fell).toEqual([]);
    expect(weekFacts(cases["the seed's own entry on its first brief"]!, [], D).fell).toEqual([]);
    expect(weekFacts(cases["a setback seed first shown in the week"]!, [], D)).toMatchObject({ fell: ["bio-2025-5205"], setbacks: [] });
    expect(weekFacts(cases["a notice dated before the first brief of a draft-created finding, recorded in it"]!, [], D).fell).toEqual([]);
    expect(weekFacts(cases["a notice dated on the first brief, recorded the day after"]!, [], D).fell).toEqual(["bio-2026-5208"]);
    expect(weekFacts(cases["a seed's retraction recorded on its first brief with an older notice date"]!, [], D).fell).toEqual(["bio-2025-5209"]);
    expect(weekFacts(cases["a history finding whose only entry is a script's retraction in the week"]!, [], D).fell).toEqual([]);
    expect(weekFacts(cases["two falls, listed in the order the records come in"]!, [], D).fell).toEqual(["math-2026-5211", "bio-2026-5212"]);
    // `findings` counts the findings with a brief in the week: one shown before it and in it counts once, one shown only outside does not.
    const spread = fnd("bio-2026-5210", { field: "biology", subfield: "drugs", first_brief: "2026-10-01", briefs: ["2026-10-01", shown], rung_history: [entry("checked", "2026-10-01")] });
    const outside = fnd("bio-2026-5211", { field: "biology", subfield: "drugs", first_brief: "2026-10-01", briefs: ["2026-10-01"], rung_history: [entry("checked", "2026-10-01")] });
    expect(weekFacts([spread, outside, ...cases["a setback seed first shown in the week"]!], [], D).findings).toBe(2);
  });

  it("still leaves a Ledger seed out of the week's setbacks and field counts when an edition of the week first shows it, though its retraction there is a fall", () => {
    const shown = "2026-10-15";
    const seed = fnd("bio-2025-5101", {
      field: "biology", subfield: "drugs", history: true, kind: "setback", first_brief: shown, briefs: [shown],
      rung_history: [entry("checked", "2026-06-01", "seed"), entry("retracted", shown, "script")],
    });
    const r = weekReview([seed], [], D);
    expect(r.fell).toEqual(["bio-2025-5101"]);
    expect(r.setbacks).toEqual([]);
    expect(counts(r)).toEqual({});
  });

  it("reads each finding as corrections file it on D: a refiled field moves its counts and a refiled kind makes it a setback", () => {
    const a = fnd("phys-2026-3001", { field: "physics", subfield: "quantum", first_brief: "2026-10-13", rung_history: [entry("checked", "2026-10-13")] });
    const b = fnd("math-2026-3002", { first_brief: "2026-10-14", rung_history: [entry("checked", "2026-10-14")] });
    const refile = (id: string, finding_id: string, p: string, after: string, date = "2026-10-15"): Correction =>
      ({ id, date, finding_id, edition_date: null, term_id: null, issue_id: null, learn_id: null, type: "update", path: p, before: { en: "x", zh: null }, after: { en: after, zh: null }, reason: { en: "r", zh: null }, source_url: null, trigger: "editor", report_id: null });
    expect(counts(weekReview([a, b], [], D))).toEqual({ mathematics: [1, 1], physics: [1, 1] });
    const cs = [refile("C-0001", "phys-2026-3001", "field", "chemistry"), refile("C-0002", "math-2026-3002", "kind", "setback")];
    const r = weekReview([a, b], cs, D);
    expect(counts(r)).toEqual({ chemistry: [1, 1], mathematics: [1, 0] });
    expect(r.setbacks).toEqual(["math-2026-3002"]);
    // A correction dated after D files nothing yet.
    expect(counts(weekReview([a, b], [refile("C-0001", "phys-2026-3001", "field", "chemistry", "2026-10-20")], D))).toEqual({ mathematics: [1, 1], physics: [1, 1] });
  });

  it("agrees with the sample builder's own week facts on every date of the sample week", () => {
    const state = buildSample().state;
    for (const d of ["2026-10-13", "2026-10-14", "2026-10-15", "2026-10-16", "2026-10-17", "2026-10-18", "2026-10-19"]) {
      const { findings: _count, ...expected } = weekFacts(state.findings, state.corrections, d);
      expect(weekReview(state.findings, state.corrections, d), d).toEqual(expected);
    }
  });

  it("writes a Monday's field counts, fell and setbacks into the brief from the stored findings, and nothing on another day", () => {
    const m = run(setup("monday"));
    expect(m.brief.review!.field_counts.map((c) => c.field)).toEqual([...FIELDS]);
    expect(m.brief.review!.fell).toEqual(["phys-2026-0134"]);
    expect(m.brief.review!.setbacks).toEqual(["soc-2026-0144"]);
    expect(run(setup("weekday")).brief.review).toBeNull();
  });
});

// ── Late, the Pace and the language fields ───────────────────────────────────────────────────────

describe("late, the Pace and the English-only edition", () => {
  it("is late when published after schedule.stale_after on the brief's date, at the second, however the time is written", () => {
    expect(config.run.schedule.stale_after).toBe("08:00");
    const d = "2026-10-14";
    expect(lateOf(d, "2026-10-14T07:59:59+08:00", config)).toBe(false);
    expect(lateOf(d, "2026-10-14T08:00:00+08:00", config)).toBe(false);
    expect(lateOf(d, "2026-10-14T08:00:01+08:00", config)).toBe(true);
    expect(lateOf(d, "2026-10-13T23:59:59Z", config)).toBe(false);
    expect(lateOf(d, "2026-10-14T00:00:01Z", config)).toBe(true);
    // The brief carries it.
    expect(run(setup("weekday")).brief.late).toBe(false);
    const s = setup("weekday");
    s.input = { ...s.input, publishedAt: "2026-10-14T09:05:00+08:00" };
    expect(run(s).brief.late).toBe(true);
  });

  it("is read the same way by the sample builders, publishDraft() and publishDataOnly(): late only strictly after 08:00:00 Taipei on the edition's date, at the second, whatever offset the time is written in", () => {
    const sample = buildSample();
    const full = sample.days.find((d) => d.date === "2026-10-13")!;
    const only = sample.days.find((d) => d.date === "2026-10-15")!;
    const times = (d: string): [string, boolean][] => [
      [`${d}T07:59:59+08:00`, false], [`${d}T08:00:00+08:00`, false], [`${d}T08:00:01+08:00`, true], [`${d}T09:05:00+08:00`, true],
      [`${addDays(d, -1)}T23:59:59Z`, false], [`${d}T00:00:01Z`, true],
    ];
    for (const [t, late] of times(full.date)) {
      const metrics = metricsFor(full.date, { findings: full.before.findings, corrections: full.before.corrections });
      const o = publishDraft({
        draft: sample.drafts[full.date]!, state: clone(full.before), zh: null, ids: full.ids, pace: { sentence: metrics.pace.sentence, status: metrics.status },
        publishedAt: t, runId: full.brief.provenance.run_id,
      });
      expect([t, o.brief.late], `publishDraft ${t}`).toEqual([t, late]);
      expect(lateOf(full.date, t, config), `lateOf ${t}`).toBe(late);
    }
    for (const [t, late] of times(only.date)) {
      const metrics = metricsFor(only.date, { findings: only.before.findings, corrections: only.before.corrections });
      const o = publishDataOnly({
        date: only.date, state: clone(only.before), pace: { sentence: metrics.pace.sentence, status: metrics.status }, script: only.script,
        publishedAt: t, runId: only.brief.provenance.run_id,
      });
      expect([t, o.brief.late], `publishDataOnly ${t}`).toEqual([t, late]);
      expect(lateOf(only.date, t, config), `lateOf ${t}`).toBe(late);
    }
  });

  it("takes the Pace from the metrics file and the date of its data from provenance, and states a missing Pace with the fixed sentence and the newest cutoff the date allows", () => {
    const m = metricsFor("2026-10-14");
    const p = paceInputOf(m);
    expect(p).toEqual({ sentence: m.pace.sentence, status: m.status, data_cutoff: m.data_cutoff });
    p.sentence.en = "changed";
    expect(m.pace.sentence.en).not.toBe("changed");
    const missing = missingPaceInput("2026-10-14");
    expect(missing).toEqual({ sentence: { en: expect.any(String), zh: expect.any(String) }, status: "missing", data_cutoff: lastSunday(dataCutoffFor("2026-10-14")) });
    const s = setup("weekday");
    s.input = { ...s.input, pace: missing };
    const out = run(s);
    expect(out.brief.pace).toEqual({ sentence: missing.sentence, status: "missing", metrics_file: "metrics/2026-10-14.json" });
    expect(out.brief.provenance.data_cutoff).toBe(missing.data_cutoff);
    const stale = setup("weekday");
    stale.input = { ...stale.input, pace: { ...paceInputOf(editionMetrics("weekday")), status: "stale", data_cutoff: addDays(missing.data_cutoff, -7) } };
    expect(run(stale).brief.provenance.data_cutoff).toBe(addDays(missing.data_cutoff, -7));
  });

  it("is English-only in P3: languages.zh false, the English-only notice, zh_chars null, and no Chinese anywhere but in the fixed strings", () => {
    for (const name of EDITION_NAMES) {
      const m = run(setup(name));
      expect(m.brief.languages, name).toEqual({ en: true, zh: false });
      expect(m.brief.status_note, name).toEqual(ENGLISH_ONLY_NOTICE);
      expect(m.brief.computed.zh_chars, name).toBeNull();
      const fixed = new Set<string>([NONE_FOUND.en, REMOVED_TEXT.en, ENGLISH_ONLY_NOTICE.en, m.brief.pace.sentence.en]);
      const walk = (v: unknown, where: string): void => {
        if (Array.isArray(v)) v.forEach((x, k) => walk(x, `${where}[${k}]`));
        else if (typeof v === "object" && v !== null) {
          const o = v as Record<string, unknown>;
          if (Object.keys(o).length === 2 && typeof o.en === "string" && "zh" in o) {
            if (o.zh !== null) expect(fixed.has(o.en as string), `${name} ${where}`).toBe(true);
          } else {
            for (const [k, x] of Object.entries(o)) walk(x, `${where}.${k}`);
          }
        }
      };
      walk([m.brief, m.findings, m.glossary, m.corrections, m.reports], name);
    }
  });

  it("fills the two fixed strings' Chinese and nothing else (localize)", () => {
    expect(localize("lead.0", "A sentence.")).toEqual({ en: "A sentence.", zh: null });
    expect(localize("review.strongest_against", NONE_FOUND.en)).toEqual(NONE_FOUND);
    expect(localize("corrections.0.after", REMOVED_TEXT.en)).toEqual(REMOVED_TEXT);
    expect(localize("lead.0", `${NONE_FOUND.en} `)).toEqual({ en: `${NONE_FOUND.en} `, zh: null });
    expect(localize("lead.0", NONE_FOUND.en.toLowerCase())).toEqual({ en: NONE_FOUND.en.toLowerCase(), zh: null });
    expect(run(setup("monday-short")).brief.review!.strongest_against.text).toEqual(NONE_FOUND);
  });

  it("names the feeds of a partial edition ahead of the English-only notice, and lists the edition as partial", () => {
    const s = setup("weekday");
    const m = run(s, { edition: "partial", feeds: ["nature", "arxiv"] });
    expect(m.brief.edition).toBe("partial");
    expect(m.brief.status_note!.en).toBe(`${partialNotice(["nature", "arxiv"]).en} ${ENGLISH_ONLY_NOTICE.en}`);
    expect(m.brief.status_note!.zh).toBe(`${partialNotice(["nature", "arxiv"]).zh}${ENGLISH_ONLY_NOTICE.zh}`);
    expect(m.archiveIndex.editions[0]).toMatchObject({ date: "2026-10-14", edition: "partial" });
  });

  it("refuses a Chinese join (P6's) and a draft of another date", () => {
    const s = setup("weekday");
    expect(fail(() => run(s, { zh: { strings: {}, terms: {} } })).code).toBe("ZH_NOT_BUILT");
    expect(fail(() => run(s, { date: "2026-10-15" })).code).toBe("DATE");
    expect(() => run(s, { zh: null })).not.toThrow();
  });
});

// ── The archive index (SPEC §4.10) ───────────────────────────────────────────────────────────────

describe("the archive index", () => {
  const D = "2026-10-14";
  const AT = "2026-10-14T03:50:00+08:00";
  const SHA = "a".repeat(64);
  const SHA2 = "b".repeat(64);
  const base = worldPublished("weekday") as unknown as { brief: Brief; [k: string]: unknown };
  const baseFinding = finding(worldState("weekday"), "math-2026-0131");
  const okCheck = { date: "2026-10-13", result: "ok", http: 200 } as const;
  const fsrc = (id: string, url: string, added: string): Finding["sources"][number] => ({ ...clone(baseFinding.sources[0]!), id, url, added });
  const bsrc = (id: string, url: string, added: string): Brief["sources"][number] => ({ ...clone(base.brief.sources[0]!), id, url, added });
  const fnd = (id: string, sources: Finding["sources"]): Finding => ({ ...clone(baseFinding), id, sources });
  const bf = (sources: Brief["sources"], date = D): Brief => ({ ...clone(base.brief), date, sources });
  const entry = (over: Partial<ArchiveIndex["urls"][string]> = {}): ArchiveIndex["urls"][string] =>
    ({ first_cited: "2026-10-01", refs: ["math-2026-0131"], sha256: null, hashed_at: null, last_check: null, ...over });
  const idx = (urls: ArchiveIndex["urls"], editions: ArchiveIndex["editions"] = []): ArchiveIndex => ({ schema_version: 1, editions, issues: [], learn: [], urls });
  type Opts = Parameters<typeof updateArchiveIndex>[1];
  const upd = (prev: ArchiveIndex | null, o: Partial<Opts> = {}): ArchiveIndex =>
    updateArchiveIndex(prev, { brief: bf([]), findings: [], rewritten: [], snapshots: {}, corrections: [], briefs: [], ...o });
  const URL1 = "https://example.org/ut-sample/one";
  const K1 = normalizeUrl(URL1);
  const URL2 = "https://example.org/ut-sample/two";
  const K2 = normalizeUrl(URL2);

  it("gives an address new to the index its earliest added date, the snapshot's hash and read time when the run has one (both or neither), and no link check", () => {
    const f = fnd("math-2026-0150", [fsrc("s1", URL1, "2026-10-12"), fsrc("s2", `${URL1}#frag`, "2026-10-10")]);
    const withSnap = upd(null, { findings: [f], snapshots: { [K1]: { sha256: SHA, fetched_at: AT } } });
    expect(withSnap.urls[K1]).toEqual({ first_cited: "2026-10-10", refs: ["math-2026-0150"], sha256: SHA, hashed_at: AT, last_check: null });
    const without = upd(null, { findings: [f] });
    expect(without.urls[K1]).toEqual({ first_cited: "2026-10-10", refs: ["math-2026-0150"], sha256: null, hashed_at: null, last_check: null });
    // Each address of a record is keyed by its normalised form: the two sources above are one entry.
    expect(Object.keys(without.urls)).toEqual([K1]);
  });

  it("keeps a known address's link check and hash, takes an earlier first_cited, and fills a missing hash only for an address first cited on the edition's date", () => {
    const prev = idx({ [K1]: entry({ first_cited: "2026-10-13", refs: ["math-2026-0131"], last_check: okCheck }) });
    const f = fnd("math-2026-0150", [fsrc("s1", URL1, "2026-10-12")]);
    const earlier = upd(prev, { findings: [f], snapshots: { [K1]: { sha256: SHA, fetched_at: AT } } });
    expect(earlier.urls[K1]).toEqual({ first_cited: "2026-10-12", refs: ["math-2026-0131", "math-2026-0150"], sha256: null, hashed_at: null, last_check: okCheck });
    const today = idx({ [K1]: entry({ first_cited: D, refs: ["math-2026-0131"] }) });
    const g = fnd("math-2026-0150", [fsrc("s1", URL1, D)]);
    expect(upd(today, { findings: [g], snapshots: { [K1]: { sha256: SHA, fetched_at: AT } } }).urls[K1]).toMatchObject({ first_cited: D, sha256: SHA, hashed_at: AT });
    expect(upd(today, { findings: [g] }).urls[K1]).toMatchObject({ sha256: null, hashed_at: null });
    const hashed = idx({ [K1]: entry({ first_cited: D, refs: ["math-2026-0131"], sha256: SHA2, hashed_at: "2026-10-14T03:40:00+08:00" }) });
    expect(upd(hashed, { findings: [g], snapshots: { [K1]: { sha256: SHA, fetched_at: AT } } }).urls[K1]).toMatchObject({ sha256: SHA2, hashed_at: "2026-10-14T03:40:00+08:00" });
  });

  it("takes a written record's old references off every address and puts its current sources back; an address left with no reference is dropped", () => {
    const prev = idx({
      [K1]: entry({ refs: ["math-2026-0131", "bio-2026-0140"] }),
      [K2]: entry({ refs: ["math-2026-0131"], last_check: okCheck }),
    });
    const out = upd(prev, { findings: [fnd("math-2026-0131", [fsrc("s1", URL1, "2026-10-01")])] });
    expect(Object.keys(out.urls)).toEqual([K1]);
    expect(out.urls[K1]!.refs).toEqual(["math-2026-0131", "bio-2026-0140"]);
    // A record the edition did not write keeps its references.
    expect(upd(prev, { findings: [fnd("math-2026-0150", [])] }).urls).toEqual(prev.urls);
  });

  it("takes the brief's own references, and those of each earlier brief a removal rewrote, as <date>/brief", () => {
    const prev = idx({
      [K1]: entry({ refs: ["2026-10-13/brief"] }),
      [K2]: entry({ refs: ["2026-10-13/brief", "2026-10-14/brief"] }),
    });
    const out = upd(prev, {
      brief: bf([bsrc("b1", URL1, D)]),
      rewritten: [bf([bsrc("b1", URL2, "2026-10-13")], "2026-10-13")],
    });
    expect(out.urls[K1]!.refs).toEqual(["2026-10-14/brief"]);
    expect(out.urls[K2]!.refs).toEqual(["2026-10-13/brief"]);
    expect(out.urls[K1]!.first_cited).toBe("2026-10-01");
  });

  it("lists the references of an address with the finding ids first and then each edition's brief, at most 20, the newest kept", () => {
    const ids = Array.from({ length: 20 }, (_, i) => `math-2026-${String(101 + i).padStart(4, "0")}`);
    const prev = idx({ [K1]: entry({ refs: ids }) });
    const mixed = upd(idx({ [K1]: entry({ refs: ["math-2026-0131"] }) }), { findings: [fnd("bio-2026-0120", [fsrc("s1", URL1, D)])], brief: bf([bsrc("b1", URL1, D)]) });
    expect(mixed.urls[K1]!.refs).toEqual(["bio-2026-0120", "math-2026-0131", "2026-10-14/brief"]);
    const full = upd(prev, { findings: [fnd("math-2026-0150", [fsrc("s1", URL1, D)])] });
    expect(full.urls[K1]!.refs).toEqual([...ids.slice(1), "math-2026-0150"]);
    expect(full.urls[K1]!.refs).toHaveLength(20);
    // An older reference arriving at a full list is the one that drops.
    const older = upd(prev, { findings: [fnd("math-2026-0090", [fsrc("s1", URL1, D)])] });
    expect(older.urls[K1]!.refs).toEqual(ids);
    // The brief's reference is the newest of all.
    const withBrief = upd(prev, { brief: bf([bsrc("b1", URL1, D)]) });
    expect(withBrief.urls[K1]!.refs).toEqual([...ids.slice(1), "2026-10-14/brief"]);
  });

  it("never indexes a removed address, and keys the index in code-unit order", () => {
    const f = fnd("math-2026-0150", [fsrc("s1", REMOVED_TEXT.en, D), fsrc("s2", URL2, D), fsrc("s3", URL1, D)]);
    const out = upd(null, { findings: [f] });
    expect(Object.keys(out.urls)).toEqual([K1, K2].sort(byCodeUnit));
    expect(Object.keys(out.urls)).not.toContain(REMOVED_TEXT.en);
  });

  it("replaces the edition's row (newest first, one for each date), counts the story and items it shows, and marks corrected every edition a correction names by edition_date", () => {
    const rows: ArchiveIndex["editions"] = [
      { date: "2026-10-13", edition: "full", published_at: "2026-10-13T03:50:00+08:00", finding_count: 5, corrected: true },
      { date: D, edition: "partial", published_at: "2026-10-14T03:00:00+08:00", finding_count: 99, corrected: false },
      { date: "2026-10-12", edition: "full", published_at: "2026-10-12T03:50:00+08:00", finding_count: 4, corrected: false },
    ].sort((a, b) => byCodeUnit(b.date, a.date)) as ArchiveIndex["editions"];
    const out = upd(idx({}, rows), { brief: base.brief, corrections: [{ edition_date: "2026-10-12" }, { edition_date: null }] });
    expect(out.editions.map((e) => e.date)).toEqual([D, "2026-10-13", "2026-10-12"]);
    expect(out.editions[0]).toEqual({
      date: D, edition: base.brief.edition, published_at: base.brief.published_at, finding_count: (base.brief.story === null ? 0 : 1) + base.brief.items.length, corrected: false,
    });
    expect(out.editions.map((e) => e.corrected)).toEqual([false, false, true]);
    expect(out.editions[1]).toMatchObject({ finding_count: 5 });
  });

  it("builds the edition rows from the stored briefs when there is no index yet, and the edition's own row from the new brief", () => {
    const old = (date: string, over: Partial<Brief> = {}): Brief => ({ ...clone(base.brief), date, ...over });
    const out = upd(null, { brief: base.brief, briefs: [old("2026-10-12"), old("2026-10-13", { edition: "data_only", story: null, items: [] }), old(D, { items: [] })] });
    expect(out.editions.map((e) => [e.date, e.edition, e.finding_count])).toEqual([
      [D, base.brief.edition, (base.brief.story === null ? 0 : 1) + base.brief.items.length],
      ["2026-10-13", "data_only", 0],
      ["2026-10-12", base.brief.edition, (base.brief.story === null ? 0 : 1) + base.brief.items.length],
    ]);
    expect(upd(idx({}, []), { brief: base.brief, briefs: [old("2026-10-12")] }).editions.map((e) => e.date)).toEqual([D]);
  });

  it("withEdition puts one row for the brief's date, newest first, counting a story and each item; markCorrected sets and clears the flag from the corrections", () => {
    const b = base.brief;
    const rowsOf = withEdition([], b);
    expect(rowsOf).toEqual([{ date: b.date, edition: b.edition, published_at: b.published_at, finding_count: (b.story === null ? 0 : 1) + b.items.length, corrected: false }]);
    const noStory = withEdition(rowsOf, { ...b, date: "2026-10-15", story: null, items: [] });
    expect(noStory.map((e) => [e.date, e.finding_count])).toEqual([["2026-10-15", 0], [b.date, rowsOf[0]!.finding_count]]);
    const again = withEdition(noStory, { ...b, date: "2026-10-15", story: null, items: b.items.slice(0, 2) });
    expect(again.map((e) => [e.date, e.finding_count])).toEqual([["2026-10-15", 2], [b.date, rowsOf[0]!.finding_count]]);
    const flagged = noStory.map((e) => ({ ...e, corrected: true }));
    expect(markCorrected(flagged, [{ edition_date: b.date }, { edition_date: null }]).map((e) => [e.date, e.corrected])).toEqual([["2026-10-15", false], [b.date, true]]);
    expect(markCorrected(noStory, []).every((e) => !e.corrected)).toBe(true);
  });

  it("builds the sample's archive index over its whole week from the index of the seeds: the builder's references, first dates and editions, and no link check yet", () => {
    const sample = buildSample();
    const seedUrls = new Map<string, { first: string; refs: string[] }>();
    for (const f of sample.days[0]!.before.findings) {
      for (const s of f.sources) {
        const key = normalizeUrl(s.url);
        const e = seedUrls.get(key) ?? { first: s.added, refs: [] };
        if (s.added < e.first) e.first = s.added;
        if (!e.refs.includes(f.id)) e.refs.push(f.id);
        seedUrls.set(key, e);
      }
    }
    const seeds = idx(Object.fromEntries([...seedUrls].sort(([a], [b]) => byCodeUnit(a, b)).map(([k, e]) => [k, entry({ first_cited: e.first, refs: e.refs.sort(compareFindingIds) })])));
    let oracle: SampleState = clone(sample.days[0]!.before);
    let mine: StoredWorld = { ...clone(oracle), archive: seeds };
    for (const day of sample.days) {
      const date = day.date;
      const intake = date === "2026-10-13" ? [reportsBeforeWeekday()[0]!] : date === "2026-10-14" ? [reportsBeforeWeekday()[1]!] : [];
      const reportsIn = [...oracle.reports.filter((r) => !intake.some((x) => x.id === r.id)), ...clone(intake)].sort((a, b) => byCodeUnit(a.id, b.id));
      oracle = { ...oracle, reports: reportsIn };
      mine = { ...mine, reports: clone(reportsIn) };
      const metrics = metricsFor(date, { findings: oracle.findings, corrections: oracle.corrections });
      const draft = sample.drafts[date];
      const common = { publishedAt: day.brief.published_at, runId: day.brief.provenance.run_id };
      const pace = { sentence: metrics.pace.sentence, status: metrics.status };
      if (draft === null || draft === undefined) {
        const o = publishDataOnly({ date, state: oracle, pace, script: day.script, ...common });
        const ev = evidenceOf(o, date);
        const script = day.script.map((x) => ({ ...x, source: { ...x.source, seen_as: ev.seen_as[normalizeUrl(x.source.url)]! } }));
        mine = composeDataOnly({ date, config, world: mine, pace: paceInputOf(metrics), script, intake: null, codeCommit: SAMPLE_COMMIT, ...common }).world;
        oracle = o.state;
        continue;
      }
      const o = publishDraft({ draft, state: oracle, zh: null, ids: day.ids, pace, script: day.script, ...common });
      const ev = evidenceOf(o, date);
      const script = day.script.map((x) => ({ ...x, source: { ...x.source, seen_as: ev.seen_as[normalizeUrl(x.source.url)]! } }));
      const raw = applyDraft({ date, edition: "full", draft, world: mine, config, pace: paceInputOf(metrics), script, evidence: ev, codeCommit: SAMPLE_COMMIT, ...common });
      const m = realign(raw, raw.ids, day.ids);
      oracle = o.state;
      mine = { ...m.world, findings: byId(m.world.findings) };
    }
    const sortRefs = (a: ArchiveIndex): ArchiveIndex => ({
      ...a, urls: Object.fromEntries(Object.entries(a.urls).map(([k, e]) => [k, { ...e, refs: [...e.refs].sort(compareFindingIds), last_check: null }])),
    });
    expect(mine.archive!.editions).toEqual(sample.archive.editions);
    expect(sortRefs(mine.archive!)).toEqual(sortRefs(sample.archive));
    expect(Object.values(mine.archive!.urls).every((e) => e.last_check === null && e.sha256 === null && e.hashed_at === null)).toBe(true);
    expect(Object.keys(mine.archive!.urls)).toEqual(Object.keys(mine.archive!.urls).sort(byCodeUnit));
  });

  it("is what applyDraft returns: the stored index with the edition's records put back, and the world's index is the same object content", () => {
    const s = setup("weekday");
    const first = run(s);
    expect(first.world.archive).toEqual(first.archiveIndex);
    expect(first.archiveIndex).toEqual(updateArchiveIndex(null, {
      brief: first.brief, findings: first.findings, rewritten: first.rewritten, snapshots: {}, corrections: first.world.corrections, briefs: s.world.briefs,
    }));
    // A rerun over the first run's index (the findings it wrote taken out of the world) gives the same index.
    const world: StoredWorld = { ...s.world, archive: first.archiveIndex };
    expect(run(s, { world }).archiveIndex).toEqual(first.archiveIndex);
    // The run's snapshots reach the entries first cited that day.
    const key = normalizeUrl(first.brief.sources[0]!.url);
    const hashed = run(s, { snapshots: { [key]: { sha256: SHA, fetched_at: AT } } });
    expect(hashed.archiveIndex.urls[key]).toMatchObject({ sha256: SHA, hashed_at: AT });
    expect(hashed.archiveIndex.urls[key]!.first_cited).toBe(D);
  });
});

// ── Refusals, purity and determinism ─────────────────────────────────────────────────────────────

describe("refusals", () => {
  it("refuses a result that fails the stored-record rules (STORED_INVALID), its message naming rule codes and paths and never the text it read", () => {
    const s = setup("sunday");
    const stored = finding(s.world, "bio-2026-0143");
    stored.explainer.matters = { en: "Zebra.", zh: null };
    const err = fail(() => run(s));
    expect(err.code).toBe("STORED_INVALID");
    expect(err.issues.length).toBeGreaterThan(0);
    expect(err.issues.map((x) => x.code)).toContain("WORDS");
    expect(err.message).toMatch(/^apply: STORED_INVALID: /);
    expect(err.message).toMatch(/WORDS at findings\/bio-2026-0143\.json/);
    expect(err.message).not.toContain("Zebra");
    // The message gives the count and up to five of the rules' codes and places, each as `CODE at path`.
    expect(err.issues.length).toBeGreaterThan(1);
    expect(err.message).toContain(`(${err.issues.length} errors: `);
    for (const x of err.issues.slice(0, 5)) expect(err.message).toContain(`${x.code} at ${x.path}`);
    expect(err.name).toBe("ApplyError");
  });

  it("refuses a draft or a pace that does not parse as a brief (SCHEMA) and names the path, never the value", () => {
    const s = setup("weekday");
    const err = fail(() => run(s, { pace: { ...s.input.pace, sentence: { en: "", zh: null } } }));
    expect(err.code).toBe("SCHEMA");
    expect(err.message).toMatch(/pace\.sentence\.en/);
    expect(err.issues).toEqual([]);
  });

  it("states a code for each way the input is wrong, with no issues unless the stored-record rules refused", () => {
    const s = setup("weekday");
    expect(fail(() => run(s, { date: "2026-10-15" })).issues).toEqual([]);
    expect(fail(() => run(s, { zh: { strings: {}, terms: {} } })).message).toMatch(/ZH_NOT_BUILT/);
  });
});

describe("purity and determinism", () => {
  it("changes none of its inputs (frozen worlds, drafts and inputs) and reads no clock: the same inputs give the same result twice", () => {
    for (const name of EDITION_NAMES) {
      const s = setup(name);
      const frozen = deepFreeze({ draft: clone(s.draft), world: clone(s.world), input: clone(s.input) });
      const once = applyDraft({ ...frozen.input, draft: frozen.draft, world: frozen.world });
      const twice = applyDraft({ ...frozen.input, draft: frozen.draft, world: frozen.world });
      expect(twice, name).toEqual(once);
      expect(frozen.draft, name).toEqual(s.draft);
      expect(frozen.world, name).toEqual(s.world);
    }
  });

  it("returns records that share nothing with its inputs: changing the result leaves the stored world as it was", () => {
    const s = setup("weekday");
    const before = clone(s.world);
    const m = run(s);
    for (const f of m.world.findings) f.title.en = "changed";
    for (const b of m.world.briefs as Brief[]) b.lead = [];
    m.brief.sources.length = 0;
    expect(s.world).toEqual(before);
  });

  it("is the same on every call for each of the four editions, whichever order the world's records arrive in", () => {
    for (const name of EDITION_NAMES) {
      const s = setup(name);
      const a = run(s);
      const shuffled: StoredWorld = {
        ...s.world, findings: [...s.world.findings].reverse(), glossary: [...s.world.glossary].reverse(), corrections: [...s.world.corrections].reverse(), reports: [...s.world.reports].reverse(),
      };
      const b = run(s, { world: shuffled });
      expect(b.brief, name).toEqual(a.brief);
      expect(b.findings, name).toEqual(a.findings);
      expect(b.world, name).toEqual(a.world);
      expect(b.archiveIndex, name).toEqual(a.archiveIndex);
    }
  });
});

// ── Readings the mutation pass found open ───────────────────────────────────────────────────────

describe("readings that stand on their own", () => {
  const LAB_HOST = "lab.example.test";
  const labConfig = {
    labs: { ...config.labs, labs: config.labs.labs.map((l) => (l.id === "anthropic" ? { ...l, hosts: [...l.hosts, LAB_HOST] } : l)) },
  };
  const some = (): Finding => clone(finding(worldState("weekday"), "earth-2026-0141"));

  it("reads a cited source on a host that labs.json gives Anthropic as a disclosure even when the host's name has neither word, and not on any other host", () => {
    const f = some();
    f.sources[0]!.url = `https://${LAB_HOST}/ut-sample/notes`;
    expect(findingDisclosure(f, labConfig)).toBe(true);
    expect(findingDisclosure(f, config)).toBe(false);
    expect(disclosureOf(f, labConfig as never)).toBe(true);
    const other = some();
    other.sources[0]!.url = "https://other.example.test/ut-sample/notes";
    expect(findingDisclosure(other, labConfig)).toBe(false);
    const brief = {
      ideas: [{ text: { en: "A plain idea.", zh: null }, who: "A. Person", source_id: "b1" }], also: [], deep_dive: null, review: null,
      sources: [{ id: "b1", kind: "paper", title: "A title", publisher: "A publisher", url: `https://${LAB_HOST}/ut-sample/x`, doi: null, published_at: "2026-10-01", seen_as: "search", added: "2026-10-14" }],
    } as unknown as Pick<Brief, "ideas" | "also" | "deep_dive" | "review" | "sources">;
    expect(briefDisclosure(brief, new Map(), labConfig)).toEqual(["ideas.0"]);
    expect(briefDisclosure(brief, new Map(), config)).toEqual([]);
  });

  it("lists the brief-level disclosure paths in the order ideas, also, deep_dive, review, however many of them match", () => {
    const L = (en: string): { en: string; zh: null } => ({ en, zh: null });
    const brief = {
      ideas: [{ text: L("Claude is named."), who: "A. Person", source_id: "b1" }],
      also: [{ title: L("Anthropic is named."), field: "physics", source_id: "b1" }],
      deep_dive: { finding_id: "x-1", text: L("Claude is named."), source_ids: [], why_today: "news" },
      review: { big_picture: L("Claude is named."), remarkable: null, strongest_against: { text: NONE_FOUND, finding_ids: [], source_ids: [] }, field_counts: [], fell: [], setbacks: [] },
      sources: [{ id: "b1", kind: "paper", title: "A title", publisher: "A publisher", url: "https://example.org/a", doi: null, published_at: "2026-10-01", seen_as: "search", added: "2026-10-14" }],
    } as unknown as Pick<Brief, "ideas" | "also" | "deep_dive" | "review" | "sources">;
    expect(briefDisclosure(brief, new Map([["x-1", { disclosure: false }]]), config)).toEqual(["ideas.0", "also.0", "deep_dive", "review"]);
  });

  it("sorts corrections by date and then by number, whatever order they are given in", () => {
    const c = (id: string, date: string): Pick<Correction, "id" | "date"> => ({ id, date });
    const given = [c("C-0003", "2026-10-12"), c("C-0001", "2026-10-14"), c("C-0010", "2026-10-12"), c("C-0002", "2026-10-12"), c("C-0004", "2026-10-13")];
    expect(sortCorrections(given).map((x) => x.id)).toEqual(["C-0002", "C-0003", "C-0010", "C-0004", "C-0001"]);
    expect(given.map((x) => x.id)).toEqual(["C-0003", "C-0001", "C-0010", "C-0002", "C-0004"]);
    expect(nextCorrectionNumber(given)).toBe(11);
    expect(nextCorrectionNumber([])).toBe(1);
    expect(correctionId(11)).toBe("C-0011");
    expect(correctionId(12345)).toBe("C-12345");
  });

  const notice = (to: "disputed" | "retracted", date: string, doi: string): ScriptInput => {
    const base = buildSample().days.find((d) => d.date === "2026-10-15")!.script[0]!;
    return {
      change: { ...base.change, finding_id: "soc-2026-0144", kind: to === "disputed" ? "expression_of_concern" : "retraction", from: "checked", to, date, doi },
      source: { ...base.source, url: `https://doi.org/${doi}`, doi, seen_as: "fetched" },
    };
  };

  it("writes two changes of one finding to the same rung that carry different notice dates, each as its own entry and source", () => {
    const findings = new Map(worldState("weekday").findings.map((f) => [f.id, clone(f)]));
    const touched = new Set<string>();
    const first = notice("disputed", "2026-10-08", "10.1007/ut-sample-0071");
    const second = notice("disputed", "2026-10-10", "10.1007/ut-sample-0072");
    const lines = applyScriptChanges(findings, [first, second], "2026-10-14", touched);
    const f = findings.get("soc-2026-0144")!;
    const entries = f.rung_history.filter((r) => r.by === "script");
    expect(entries.map((r) => [r.rung, r.date, r.recorded])).toEqual([["disputed", "2026-10-08", "2026-10-14"], ["disputed", "2026-10-10", "2026-10-14"]]);
    expect(entries.map((r) => r.source_id)).toEqual([`s${f.sources.length - 1}`, `s${f.sources.length}`]);
    expect(lines.map((l) => l.date)).toEqual(["2026-10-08", "2026-10-10"]);
  });

  it("counts a script entry as held only when it was recorded on D: the same notice recorded on an earlier day is written again today", () => {
    const findings = new Map(worldState("weekday").findings.map((f) => [f.id, clone(f)]));
    const change = notice("retracted", "2026-10-08", "10.1007/ut-sample-0073");
    applyScriptChanges(findings, [change], "2026-10-13", new Set());
    const f = findings.get("soc-2026-0144")!;
    const before = f.rung_history.length;
    const touched = new Set<string>();
    applyScriptChanges(findings, [change], "2026-10-14", touched);
    expect(f.rung_history).toHaveLength(before + 1);
    expect(f.rung_history.at(-1)).toMatchObject({ by: "script", recorded: "2026-10-14" });
    expect([...touched]).toEqual(["soc-2026-0144"]);
  });

  /** The Sunday world with a correction of D already stored (an earlier run of the edition wrote it) and the draft making the same one. */
  const repeat = (over: Partial<Correction>): Setup => {
    const t = plainSunday();
    const c = t.world.corrections.find((x) => x.id === "C-0002")!;
    t.world.corrections.push({ ...clone(c), id: "C-0003", date: SUNDAY, before: clone(c.after), trigger: "editor", report_id: null, ...over });
    t.draft.corrections = [corr({ finding_id: c.finding_id, type: c.type, path: c.path, after: c.after.en, reason: c.reason.en })];
    return t;
  };

  it("reuses a stored correction only when the same edition made the same one: date, target, type, path, text, reason and report all match, else it writes a new one", () => {
    const same = run(repeat({}));
    expect(same.corrections).toBeNull();
    expect(same.brief.corrections.map((c) => c.id)).toEqual(["C-0003"]);
    // Another day's correction with the same words is a new correction today.
    const earlier = run(repeat({ date: "2026-10-15" }));
    expect(earlier.corrections).not.toBeNull();
    expect(earlier.brief.corrections.map((c) => c.id)).toEqual(["C-0004"]);
    // The same words for another reason.
    const reason = run(repeat({ reason: { en: "A different reason, given by the editor.", zh: null } }));
    expect(reason.corrections).not.toBeNull();
    expect(reason.brief.corrections.map((c) => c.id)).toEqual(["C-0003", "C-0004"]);
    // The same words answering a report the stored one did not answer.
    const t = repeat({});
    const c2 = t.world.corrections.find((x) => x.id === "C-0002")!;
    const base = t.world.reports.find((r) => r.id === "R-0001")!;
    t.world.reports.push({ ...clone(base), id: "R-0003", finding_id: c2.finding_id!, correction_id: null });
    t.draft.corrections[0]!.report_id = "R-0003";
    const answering = run(t);
    expect(answering.corrections).not.toBeNull();
    expect(answering.brief.corrections.map((c) => c.id)).toEqual(["C-0003", "C-0004"]);
    expect(answering.world.corrections.find((c) => c.id === "C-0004")).toMatchObject({ trigger: "reader_report", report_id: "R-0003" });
    expect(answering.world.reports.find((r) => r.id === "R-0003")!.correction_id).toBe("C-0004");
  });

  it("refuses a correction that names a report which was not upheld by JL, even when its status is upheld (decided by the agent)", () => {
    const t = plainSunday();
    expect(t.world.reports.find((r) => r.id === "R-0002")).toMatchObject({ status: "upheld", decided_by: "claude" });
    t.draft.corrections = [corr({ finding_id: "earth-2026-0141", path: "explainer.matters", after: MATTERS, report_id: "R-0002" })];
    const err = fail(() => run(t));
    expect(err.code).toBe("REPORT_STATE");
    expect(err.message).toMatch(/R-0002 is not a report that JL upheld/);
  });

  it("writes reports.json only when a decision or a correction changed a report", () => {
    expect(run(plainSunday()).reports).toBeNull();
    const t = plainSunday();
    t.draft.corrections = [corr({ finding_id: "earth-2026-0141", path: "explainer.matters", after: MATTERS })];
    expect(run(t).reports).toBeNull();
    expect(run(setup("weekday")).reports).not.toBeNull();
  });

  it("puts a returning finding's new dated note after the notes it already holds", () => {
    const t = setup("weekday");
    const f = finding(t.world, "soc-2026-0145");
    f.since_then = [{ date: "2026-10-10", text: { en: "An earlier note.", zh: null }, source_ids: ["s1"] }];
    const m = run(t);
    const out = finding(m.world, "soc-2026-0145");
    expect(out.since_then.map((x) => x.date)).toEqual(["2026-10-10", "2026-10-14"]);
    expect(out.since_then[0]!.text.en).toBe("An earlier note.");
  });

  it("takes the Pace's status and cutoff from the metrics file as they stand", () => {
    const m = metricsFor("2026-10-14");
    const stale = paceInputOf({ ...m, status: "stale", data_cutoff: addDays(m.data_cutoff, -7) });
    expect(stale.status).toBe("stale");
    expect(stale.data_cutoff).toBe(addDays(m.data_cutoff, -7));
  });

  it("counts a first rung entry as a fall only through the other rules: one recorded in the week for a finding first briefed earlier is still nobody's fall", () => {
    const D = "2026-10-19";
    const base = finding(worldState("monday"), "math-2026-0131");
    const g = { ...clone(base), id: "math-2026-4001", history: false, first_brief: "2026-10-01", briefs: ["2026-10-01"] } as Finding;
    g.rung_history = [{ rung: "retracted", date: "2026-10-15", recorded: "2026-10-15", source_id: "s1", by: "agent", note: null }] as Finding["rung_history"];
    g.rung = "retracted";
    expect(weekReview([g], [], D).fell).toEqual([]);
    g.rung_history = [
      { rung: "checked", date: "2026-10-01", recorded: "2026-10-01", source_id: "s1", by: "agent", note: null },
      { rung: "retracted", date: "2026-10-15", recorded: "2026-10-15", source_id: "s1", by: "agent", note: null },
    ] as Finding["rung_history"];
    expect(weekReview([g], [], D).fell).toEqual(["math-2026-4001"]);
  });
});

// ── A script climb adds the paper's DOI (SPEC §5.8, §4.4 `artefacts`) ────────────────────────────

/** A climb the re-check would find: the preprint `soc-2026-0146` of the weekday world published in a journal. */
function climb(over: Partial<ScriptInput["change"]> = {}): ScriptInput {
  const doi = "10.1234/ut-sample-climb";
  return {
    change: { finding_id: "soc-2026-0146", kind: "journal_version", from: "preprint", to: "checked", date: "2026-10-13", doi, title: "A published paper", publisher: "Sample Journal", note: climbNote("Sample Journal"), ...over },
    source: { kind: "paper", title: "A published paper", publisher: "Sample Journal", url: `https://doi.org/${doi}`, doi, published_at: "2026-10-13" },
  };
}

describe("a script climb: the published paper's DOI joins the finding's artefacts", () => {
  it("adds the DOI of a journal version to artefacts.doi once, and none for a retraction or an expression of concern", () => {
    const findings = new Map(worldState("weekday").findings.map((f) => [f.id, clone(f)]));
    const before = clone(findings.get("soc-2026-0146")!.artefacts);
    expect(before.doi).toEqual(["10.5281/zenodo.99900002"]);
    applyScriptChanges(findings, [climb()], "2026-10-14", new Set());
    expect(findings.get("soc-2026-0146")!.artefacts).toEqual({ ...before, doi: [...before.doi, "10.1234/ut-sample-climb"] });
    // Held already (the data-only edition wrote it): written again nowhere.
    applyScriptChanges(findings, [climb()], "2026-10-14", new Set());
    expect(findings.get("soc-2026-0146")!.artefacts.doi).toEqual([...before.doi, "10.1234/ut-sample-climb"]);
    // A DOI the finding already holds is not listed twice.
    const held = new Map(worldState("weekday").findings.map((f) => [f.id, clone(f)]));
    held.get("soc-2026-0146")!.artefacts.doi.push("10.1234/ut-sample-climb");
    applyScriptChanges(held, [climb()], "2026-10-14", new Set());
    expect(held.get("soc-2026-0146")!.artefacts.doi).toEqual(["10.5281/zenodo.99900002", "10.1234/ut-sample-climb"]);
    // A notice is a record about the paper, never one of the finding's own.
    const notice = new Map(worldState("weekday").findings.map((f) => [f.id, clone(f)]));
    const r = retraction("soc-2026-0144", "checked");
    applyScriptChanges(notice, [r, { ...r, change: { ...r.change, finding_id: "soc-2026-0146", kind: "expression_of_concern", from: "preprint", to: "disputed" } }], "2026-10-14", new Set());
    expect(notice.get("soc-2026-0144")!.artefacts).toEqual(finding(worldState("weekday"), "soc-2026-0144").artefacts);
    expect(notice.get("soc-2026-0146")!.artefacts).toEqual(before);
  });

  it("writes it in the data-only edition and in the full one that follows, a valid result either way, and not a second time", () => {
    const s = setup("weekday");
    const dataOnly = composeDataOnly({
      date: s.date, config, world: s.world, pace: s.input.pace, script: [climb()], intake: null, publishedAt: "2026-10-14T03:20:00+08:00", runId: s.input.runId, codeCommit: SAMPLE_COMMIT,
    });
    expect(dataOnly.validation.ok).toBe(true);
    const f = dataOnly.findings.find((x) => x.id === "soc-2026-0146")!;
    expect([f.rung, f.artefacts.doi, f.sources.at(-1)!.doi]).toEqual(["checked", ["10.5281/zenodo.99900002", "10.1234/ut-sample-climb"], "10.1234/ut-sample-climb"]);
    const full = run({ ...s, world: openWorld(dataOnly.world) }, { script: [climb()] });
    expect(finding(full.world, "soc-2026-0146").artefacts.doi).toEqual(["10.5281/zenodo.99900002", "10.1234/ut-sample-climb"]);
    // The E_DATA_ONLY path: no data-only edition went out, so the full one writes the climb.
    const alone = run(setup("weekday"), { script: [climb()] });
    expect(finding(alone.world, "soc-2026-0146").artefacts.doi).toEqual(["10.5281/zenodo.99900002", "10.1234/ut-sample-climb"]);
    expect(alone.validation.ok).toBe(true);
  });
});

// ── A rerun of the edition over what it wrote (SPEC §8.7: --force) ──────────────────────────────

describe("a rerun of the edition over what it wrote (--force)", () => {
  const rerun = (s: Setup, first: ContentChanges, over: Partial<ApplyInput> = {}): ContentChanges =>
    applyDraft({ ...s.input, draft: s.draft, world: openWorld(first.world), ...over });

  it("writes a returning finding's dated note, its agent rung entries and their sources once, and renumbers nothing it did not drop: the second run is the first apart from the new findings' numbers", () => {
    const s = setup("weekday");
    const first = run(s);
    expect(first.dropped).toEqual([]);
    const second = rerun(s, first);
    expect(second.dropped).toEqual(Object.values(first.ids).sort(compareFindingIds));
    // The dropped findings' numbers stay used (SPEC §4.3: an id is never reused), so the new findings number on from them.
    expect(second.ids).toEqual({ "new-1": "hum-2026-0152", "new-2": "bio-2026-0153", "new-3": "chem-2026-0154", "new-4": "math-2026-0155" });
    for (const id of second.dropped) expect(second.world.findings.map((f) => f.id)).not.toContain(id);
    const again = realign(second, second.ids, first.ids);
    expect(again.brief).toEqual(first.brief);
    expect(byId(again.findings)).toEqual(byId(first.findings));
    expect(byId(again.world.findings)).toEqual(byId(first.world.findings));
    expect(again.world.glossary).toEqual(first.world.glossary);
    expect(again.world.corrections).toEqual(first.world.corrections);
    expect(again.world.reports).toEqual(first.world.reports);
    expect(again.archiveIndex).toEqual(first.archiveIndex);
    expect(second.validation.ok).toBe(true);
    // The one note and the one rung entry the first run wrote are still single.
    const note = finding(second.world, "soc-2026-0145");
    expect(note.since_then.map((n) => n.date)).toEqual(["2026-10-14"]);
    expect(note.sources.map((x) => x.id)).toEqual(["s1", "s2"]);
    const rung = finding(second.world, "chem-2026-0142");
    expect(rung.rung_history.filter((r) => r.recorded === s.date && r.by === "agent")).toHaveLength(1);
    expect(rung.rung_history).toEqual(finding(first.world, "chem-2026-0142").rung_history);
    // Nothing of the dropped findings is left in the archive index.
    const refs = Object.values(second.archiveIndex.urls).flatMap((e) => e.refs);
    for (const id of second.dropped) expect(refs).not.toContain(id);
    // A third run is the second again, and a fourth: the rerun is a fixed point.
    const third = rerun(s, second);
    expect(realign(third.brief, third.ids, second.ids)).toEqual(second.brief);
    expect(third.dropped).toEqual(Object.values(second.ids).sort(compareFindingIds));
  });

  it("leaves a first run exactly as it was: nothing carries the marks of an earlier run, so nothing is dropped, rolled back or touched", () => {
    for (const name of EDITION_NAMES) {
      const s = setup(name);
      const m = run(s);
      expect(m.dropped, name).toEqual([]);
      const before = new Map(s.world.findings.map((f) => [f.id, f]));
      for (const f of m.world.findings) if (!m.findings.some((x) => x.id === f.id)) expect(f, name).toEqual(before.get(f.id));
    }
  });

  it("takes the note, the rung entry, the source and the briefs entry back from a finding that the rerun no longer shows, and writes it with updated D", () => {
    const s = setup("weekday");
    const first = run(s);
    const draft = clone(s.draft);
    draft.items = draft.items.filter((r) => r !== "soc-2026-0145");
    draft.returning = [];
    const second = applyDraft({ ...s.input, draft, world: openWorld(first.world) });
    const f = finding(second.world, "soc-2026-0145");
    const was = finding(s.world, "soc-2026-0145");
    expect(f).toEqual({ ...was, updated: s.date });
    expect(second.findings.map((x) => x.id)).toContain("soc-2026-0145");
    expect(second.brief.items.map((x) => x.finding_id)).not.toContain("soc-2026-0145");
    expect(second.validation.ok).toBe(true);
  });

  it("keeps the script's entries of D and their notice sources while it takes the agent's out, and lists the script's line once", () => {
    const s = setup("weekday");
    const script = retraction("soc-2026-0144", "checked");
    const first = run(s, { script: [script] });
    const second = rerun(s, first, { script: [script] });
    const f = finding(second.world, "soc-2026-0144");
    expect(f).toEqual(finding(first.world, "soc-2026-0144"));
    expect(f.rung_history.filter((r) => r.by === "script")).toHaveLength(1);
    expect(second.brief.rung_changes.filter((c) => c.by === "script")).toHaveLength(1);
    // The resumed run too: no script given, the stored brief's line is carried.
    const resumed = rerun(s, first);
    expect(resumed.brief.rung_changes.filter((c) => c.by === "script")).toHaveLength(1);
    expect(finding(resumed.world, "soc-2026-0144")).toEqual(f);
  });

  it("reruns over a world with no archive index (an index lost or never made) and builds it from this run alone, the dropped findings in none of it", () => {
    const s = setup("weekday");
    const first = run(s);
    const second = rerun(s, first, { world: { ...openWorld(first.world), archive: null } });
    expect(second.dropped).toHaveLength(4);
    const refs = Object.values(second.archiveIndex.urls).flatMap((e) => e.refs);
    for (const id of second.dropped) expect(refs).not.toContain(id);
    expect(refs).toContain("soc-2026-0145");
    expect(second.archiveIndex.editions.map((e) => e.date)).toEqual([s.date]);
    expect(second.validation.ok).toBe(true);
  });

  it("does not change its inputs: the world of the first run is read, never written", () => {
    const s = setup("weekday");
    const first = run(s);
    const frozen = deepFreeze(clone(first.world));
    const second = applyDraft({ ...s.input, draft: s.draft, world: frozen });
    expect(second.dropped.length).toBe(4);
    expect(frozen).toEqual(first.world);
  });
});

describe("rollbackEdition: what an earlier run of edition D wrote", () => {
  const D = "2026-10-14";
  const base = (): { findings: Map<string, Finding>; glossary: Map<string, Term> } => {
    const w = worldState("weekday");
    return { findings: new Map(w.findings.map((f) => [f.id, clone(f)])), glossary: new Map(w.glossary.map((t) => [t.id, clone(t)])) };
  };
  const mine = (f: Finding): Finding => f;

  it("drops a finding first published on D that no later edition shows, with the terms it first used, and leaves its number to the caller", () => {
    const { findings, glossary } = base();
    const f = findings.get("soc-2026-0146")!;
    Object.assign(f, { first_brief: D, briefs: [D], history: false });
    const kept = [...glossary.values()].find((t) => t.first_finding !== f.id)!;
    glossary.set("a-new-term", { id: "a-new-term", en: { term: "A new term", definition: "A word." }, zh: null, fields: ["social"], first_finding: f.id, first_learn: null, first_date: D });
    glossary.set("an-old-term", { id: "an-old-term", en: { term: "An old term", definition: "A word." }, zh: null, fields: ["social"], first_finding: f.id, first_learn: null, first_date: "2026-10-01" });
    glossary.set("another-new-term", { id: "another-new-term", en: { term: "Another new term", definition: "A word." }, zh: null, fields: ["social"], first_finding: "soc-2026-0145", first_learn: null, first_date: D });
    const r = rollbackEdition(findings, glossary, D);
    expect(r.dropped).toEqual(["soc-2026-0146"]);
    expect(findings.has("soc-2026-0146")).toBe(false);
    expect([...glossary.keys()]).not.toContain("a-new-term");
    expect(glossary.has("an-old-term")).toBe(true);
    expect(glossary.has("another-new-term")).toBe(true);
    expect(glossary.has(kept.id)).toBe(true);
    expect(r.termsDropped).toBe(true);
    expect([...r.touched]).toEqual([]);
  });

  it("leaves a finding first published on D that a later edition shows too, as it is", () => {
    const { findings, glossary } = base();
    const f = findings.get("soc-2026-0146")!;
    Object.assign(f, { first_brief: D, briefs: [D, "2026-10-15"], history: false });
    const copy = clone(f);
    const r = rollbackEdition(findings, glossary, D);
    expect(r.dropped).toEqual([]);
    expect(r.termsDropped).toBe(false);
    expect([...r.touched]).toEqual([]);
    expect(findings.get("soc-2026-0146")).toEqual(copy);
  });

  it("puts a Ledger seed that D showed first back: no briefs, no first brief, and history stays true", () => {
    const { findings, glossary } = base();
    const f = findings.get("math-2026-0131")!;
    Object.assign(f, { history: true, first_brief: D, briefs: [D] });
    const r = rollbackEdition(findings, glossary, D);
    expect(r.dropped).toEqual([]);
    expect([...r.touched]).toEqual(["math-2026-0131"]);
    expect(mine(findings.get("math-2026-0131")!)).toMatchObject({ history: true, first_brief: null, briefs: [] });
  });

  it("takes the agent's rung entries recorded D, the note dated D and the trailing sources only they cited out of a finding, keeping the script's entry and its notice", () => {
    const { findings, glossary } = base();
    const f = findings.get("soc-2026-0144")!;
    const was = clone(f);
    const src = (id: string): Finding["sources"][number] => ({ ...clone(f.sources[0]!), id, url: `https://example.org/ut-sample/${id}`, added: D, seen_as: "fetched" });
    f.sources.push(src("s3"), src("s4"));
    f.rung_history.push(
      { rung: "disputed", date: "2026-10-13", recorded: D, source_id: "s3", route: null, checks: [], by: "script", note: null },
      { rung: "retracted", date: "2026-10-13", recorded: D, source_id: "s4", route: null, checks: [], by: "agent", note: null },
    );
    f.rung = "retracted";
    f.since_then.push({ date: D, text: { en: "A note.", zh: null }, source_ids: ["s4"] });
    f.briefs = [...f.briefs, D];
    const r = rollbackEdition(findings, glossary, D);
    expect([...r.touched]).toEqual(["soc-2026-0144"]);
    const g = findings.get("soc-2026-0144")!;
    expect(g.sources.map((x) => x.id)).toEqual([...was.sources.map((x) => x.id), "s3"]);
    expect(g.rung_history.map((x) => [x.rung, x.by])).toEqual([...was.rung_history.map((x) => [x.rung, x.by]), ["disputed", "script"]]);
    expect(g.rung).toBe("disputed");
    expect(g.since_then).toEqual(was.since_then);
    expect(g.briefs).toEqual(was.briefs);
    expect(g.first_brief).toBe(was.first_brief);
  });

  it("lists what it drops in id order (year, counter, code) whatever order the stored findings come in", () => {
    const { findings, glossary } = base();
    const template = clone(findings.get("soc-2026-0146")!);
    findings.delete("soc-2026-0146");
    const ids = ["soc-2026-0160", "bio-2026-0159", "soc-2026-0101", "bio-2026-0158"];
    for (const id of ids) findings.set(id, { ...clone(template), id, first_brief: D, briefs: [D], history: false });
    expect(rollbackEdition(findings, glossary, D).dropped).toEqual(["soc-2026-0101", "bio-2026-0158", "bio-2026-0159", "soc-2026-0160"]);
    expect([...findings.keys()].filter((k) => ids.includes(k))).toEqual([]);
  });

  it("keeps a trailing source that a note, an AI evidence entry, a reaction or the figure of the finding still cites", () => {
    const cites: Record<string, (f: Finding) => void> = {
      note: (f) => {
        f.briefs = f.briefs.filter((b) => b !== D);
        f.since_then.push({ date: D, text: { en: "A dated step.", zh: null }, source_ids: ["s3"] });
      },
      evidence: (f) => { f.ai.evidence.push({ source_id: "s3", quote: "A quote.", from_claimant: false }); },
      reaction: (f) => { f.reactions.push({ source_id: "s3", who: "A. Person", affiliation: "A Lab", quote: "A quote." }); },
      figure: (f) => {
        f.figure = { source_id: "s3", image_url: "https://example.org/ut-sample/figure.png", licence: "cc_by", licence_quote: "CC BY.", credit: "Figure 1", alt: { en: "A figure.", zh: null } } as unknown as Finding["figure"];
      },
    };
    for (const [how, cite] of Object.entries(cites)) {
      const { findings, glossary } = base();
      const f = findings.get("soc-2026-0144")!;
      const was = f.sources.map((x) => x.id);
      if (how !== "note") f.briefs = [...f.briefs, D];
      f.sources.push({ ...clone(f.sources[0]!), id: "s3", url: "https://example.org/ut-sample/s3", added: D, seen_as: "fetched" });
      cite(f);
      rollbackEdition(findings, glossary, D);
      expect(findings.get("soc-2026-0144")!.sources.map((x) => x.id), how).toEqual([...was, "s3"]);
    }
  });

  it("keeps a source another record of the finding still cites, a source that was not added on D and a seed's, and a note dated D on a finding D did not show", () => {
    const { findings, glossary } = base();
    const f = findings.get("soc-2026-0144")!;
    const was = clone(f);
    // A note dated D on a finding D did not show is not a note of this edition (an event's date, say): kept, and nothing is touched.
    f.since_then.push({ date: D, text: { en: "A dated step.", zh: null }, source_ids: ["s1"] });
    expect([...rollbackEdition(findings, glossary, D).touched]).toEqual([]);
    expect(findings.get("soc-2026-0144")!.since_then).toHaveLength(was.since_then.length + 1);
    // A trailing source added on D that a go_deeper entry cites stays, so does one added earlier, so does a seed's.
    const added = (id: string, over: Partial<Finding["sources"][number]>): Finding["sources"][number] => ({ ...clone(f.sources[0]!), id, url: `https://example.org/ut-sample/${id}`, added: D, seen_as: "fetched", ...over });
    f.briefs = [...f.briefs, D];
    f.since_then = was.since_then;
    f.sources.push(added("s3", {}));
    f.go_deeper = [...f.go_deeper, "s3"];
    rollbackEdition(findings, glossary, D);
    expect(findings.get("soc-2026-0144")!.sources.map((x) => x.id)).toEqual([...was.sources.map((x) => x.id), "s3"]);
    for (const over of [{ added: "2026-10-12" }, { seen_as: "seed" as const }]) {
      const { findings: fs2, glossary: gl2 } = base();
      const g = fs2.get("soc-2026-0144")!;
      g.briefs = [...g.briefs, D];
      g.sources.push(added("s3", over));
      rollbackEdition(fs2, gl2, D);
      expect(fs2.get("soc-2026-0144")!.sources.map((x) => x.id)).toEqual([...was.sources.map((x) => x.id), "s3"]);
    }
  });
});

// ── The files (SPEC §0.4: no em dash, an en dash only between digits) ───────────────────────────

describe("the files", () => {
  const files = ["lib/apply.ts", "lib/data-only.ts", "tests/apply.test.ts", "tests/data-only.test.ts"];
  it("has no em dash and no en dash that is not between two digits, and each file starts with its header comment naming the spec and the fork", () => {
    for (const f of files) {
      const text = fs.readFileSync(path.join(REPO_ROOT, f), "utf8");
      expect(text.includes(EM_DASH), `${f} has an em dash`).toBe(false);
      const bad = [...text.matchAll(new RegExp(EN_DASH, "g"))].filter((m) => !/\d/.test(text[m.index! - 1] ?? "") || !/\d/.test(text[m.index! + 1] ?? ""));
      expect(bad.length, `${f} has an en dash outside a number range`).toBe(0);
      expect(text.startsWith("//"), f).toBe(true);
      const header = text.split("\n").slice(0, text.split("\n").findIndex((line) => !line.startsWith("//"))).join("\n");
      expect(header, f).toMatch(/SPEC §/);
      expect(header, f).toMatch(/Cyber's [\w./-]+ at the fork commit 3ced1fb, adapted:|New for this project/);
    }
  });
});
