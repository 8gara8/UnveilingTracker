// lib/context.ts, the issue part (SPEC §4.15 "The issue context", §8.5): `buildIssueContext()` and its parts `storedLearn()`, `learnCandidates()` and
// `trendChartsOf()`. The fixtures `fixtures/context/issue-*.json` are built by `fixtures/src/issue-inputs.ts` from the R2 sample world by its own
// reading of §4.15 and §4.16; the builder here, given the same stored records, must make the same context. The window's facts (`issueWindowFacts()`,
// `lib/issue-window.ts`) come from the fixture builder's reading through the seam `deps.windowFacts` in most tests, and the last tests hold the
// library's function to that reading and the context built from it (no seam) to the fixtures.
//
// Dates: D is the Saturday 2026-12-12 unless a test says otherwise. Findings are the stored world's first finding cloned and changed, parsed through the
// schema each time.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  LEARN_ROTATION_ISSUES, buildIssueContext, filingConfig, ledgerForSunday, learnCandidates, storedLearn, trendChartsOf, type IssueContextInput,
} from "../lib/context";
import { loadConfig } from "../lib/config";
import { addDays } from "../lib/dates";
import { compareFindingIds } from "../lib/ids";
import { issueWindowFacts, type IssueWindowFacts } from "../lib/issue-window";
import { printJson } from "../lib/json-schema";
import { changeEntry, routeOf } from "../lib/rungs";
import { ISSUE_FIELD_CAP, LEARN_REPEAT_ISSUES } from "../lib/rules/issues";
import { ISSUE_PAGE_MAX, ISSUE_PAGE_TARGET } from "../lib/rules/words";
import { LEDGER_CANDIDATES_MAX, IssueContext } from "../lib/schema/context";
import { Brief } from "../lib/schema/brief";
import { Finding } from "../lib/schema/finding";
import { ISSUE_DEVELOPMENTS_MAX, ISSUE_WAITING_MAX, type Issue } from "../lib/schema/issue";
import type { LearnPiece } from "../lib/schema/learn";
import { MetricsFile } from "../lib/schema/metrics";
import { REMOVED_TEXT, TREND_CHARTS, FIELDS, FIELD_CODE_OF, type FieldId, type Rung } from "../lib/vocab";
import { ISSUE_NAMES, issueContextOf, issueFactsFromWorld, issueWorld, storedLearnOf, type IssueName } from "../fixtures/src/issue-inputs";
import { fixtureConfig } from "../fixtures/src/inputs";
import { PROTEIN, clone, deepFreeze, findingOf, issueOf, learnOf, storedWorld, type Json } from "./helpers/stored-world";

const D = "2026-12-12";
const config = fixtureConfig();
const clock = (date: string, hhmm: string): number => Date.parse(`${date}T${hhmm}:00+08:00`);

// ── Builders ─────────────────────────────────────────────────────────────────────────────────────

const CODE_FIELD = Object.fromEntries(FIELDS.map((f) => [FIELD_CODE_OF[f], f])) as Record<string, FieldId>;
const BASE: Json = clone(findingOf(storedWorld(), PROTEIN));
const entry = (rung: Rung, recorded: string, over: Json = {}): Json => ({ rung, date: recorded, recorded, source_id: "s1", by: "agent", note: null, ...over });

/** A Ledger-seed style finding (it counts as a candidate without a brief), first published `published`, a Major result at Checked with an AI role. */
function hist(id: string, published: string, over: Json = {}): Finding {
  const field = CODE_FIELD[id.split("-")[0]!]!;
  return Finding.parse({
    ...clone(BASE), id, field, history: true, first_brief: null, briefs: [], first_published: published, rung: "checked",
    rung_history: [entry("preprint", "2026-01-12"), entry("checked", "2026-01-12")], since_then: [], ...over,
  });
}

const saturday = (n: number): string => addDays("2026-10-03", 7 * n);
/** A weekly issue on `date` that names `learn`. */
const weekly = (date: string, learn: string | null): Issue => issueOf({
  id: date, date, covers: { from: addDays(date, -6), to: date }, published_at: `${date}T04:05:00+08:00`, learn: learn ?? "unnamed-piece",
  trend: { text: { en: "The share of papers that name AI methods is higher.", zh: null }, chart: "pace", metrics_file: `metrics/${date}.json` },
  provenance: { run_id: `${date.replaceAll("-", "")}-031500`, code_commit: "0123456789abcdef0123456789abcdef01234567", data_cutoff: addDays(date, -6) },
});
const piece = (id: string, over: Json = {}): LearnPiece => learnOf({
  id, kind: "discovery", title: { en: `Title of ${id}`, zh: null }, based_on: [], published: "2026-10-01", first_used: null, updated: "2026-10-01", ...over,
});

// ── Parts: storedLearn, learnCandidates, trendChartsOf ───────────────────────────────────────────

describe("storedLearn(): the pieces the issue may name (SPEC §4.15)", () => {
  const pieces = (n: number): LearnPiece[] => Array.from({ length: n }, (_, k) => piece(`piece-${String(k).padStart(2, "0")}`, { published: addDays("2026-09-01", k), first_used: null, updated: addDays("2026-09-01", k) }));

  it("holds a piece that none of the 25 weekly issues before D names, and hides one that any of them names", () => {
    const issues = Array.from({ length: LEARN_REPEAT_ISSUES + 1 }, (_, k) => weekly(saturday(k), `piece-${String(k).padStart(2, "0")}`));
    const date = saturday(LEARN_REPEAT_ISSUES + 1);
    const got = storedLearn({ date, issues, learn: pieces(LEARN_REPEAT_ISSUES + 4) });
    // The oldest issue (the 26th back) is out of the 25: its piece may be named again; three pieces no issue names are free.
    expect(got.map((p) => p.id)).toEqual(["piece-00", "piece-26", "piece-27", "piece-28"]);
    // Without that oldest issue nothing names piece-00 either, so the same four are free.
    expect(storedLearn({ date, issues: issues.slice(1), learn: pieces(LEARN_REPEAT_ISSUES + 4) }).map((p) => p.id)).toEqual(["piece-00", "piece-26", "piece-27", "piece-28"]);
    // The 25th issue back still hides its piece: piece-01 stays out while the 25 issues hold it.
    expect(got.map((p) => p.id)).not.toContain("piece-01");
    expect(storedLearn({ date, issues: issues.slice(1), learn: pieces(2) }).map((p) => p.id)).toEqual(["piece-00"]);
    expect(storedLearn({ date: saturday(LEARN_REPEAT_ISSUES), issues, learn: pieces(2) }).map((p) => p.id)).toEqual([]);
  });

  it("counts only weekly issues dated before D: a special issue, D's own issue and a later one name nothing that hides a piece", () => {
    const special = { ...weekly("2026-10-10", "piece-00"), format: "special" as const };
    const own = weekly(D, "piece-01");
    const later = weekly(addDays(D, 7), "piece-02");
    const got = storedLearn({ date: D, issues: [special, own, later, weekly("2026-10-17", "piece-03")], learn: pieces(5) });
    expect(got.map((p) => p.id)).toEqual(["piece-00", "piece-01", "piece-02", "piece-04"]);
  });

  it("orders the unused first, then the oldest published, then id, and leaves out a piece whose title was removed", () => {
    const used = piece("zz-used", { published: "2026-08-01", first_used: "2026-08-02", updated: "2026-08-02" });
    const newer = piece("b-newer", { published: "2026-10-05", updated: "2026-10-05" });
    const older = piece("c-older", { published: "2026-10-01", updated: "2026-10-01" });
    const tieB = piece("tie-b", { published: "2026-10-03", updated: "2026-10-03" });
    const tieA = piece("tie-a", { published: "2026-10-03", updated: "2026-10-03" });
    const gone = piece("a-removed", { title: { en: REMOVED_TEXT.en, zh: null }, published: "2026-09-01", updated: "2026-09-01" });
    const got = storedLearn({ date: D, issues: [], learn: [newer, used, gone, tieB, older, tieA] });
    expect(got.map((p) => p.id)).toEqual(["c-older", "tie-a", "tie-b", "b-newer", "zz-used"]);
    expect(got[0]).toEqual({ id: "c-older", kind: "discovery", title: "Title of c-older", based_on: [], first_used: null });
    expect(Object.keys(got[0]!)).toEqual(["id", "kind", "title", "based_on", "first_used"]);
    expect(got.at(-1)!.first_used).toBe("2026-08-02");
  });

  it("is empty when every piece has been named, and copies based_on", () => {
    const issues = [weekly(saturday(1), "piece-00"), weekly(saturday(2), "piece-01")];
    expect(storedLearn({ date: saturday(3), issues, learn: pieces(2) })).toEqual([]);
    const withBase = piece("based", { kind: "discovery", based_on: [PROTEIN] });
    const [row] = storedLearn({ date: D, issues: [], learn: [withBase] });
    row!.based_on.push("x");
    expect(withBase.based_on).toEqual([PROTEIN]);
  });

  describe("a discovery whose first finding has fallen (SPEC §4.15 learn.stored)", () => {
    /** A stored finding whose rung history is `entries` (each [rung, recorded]), parsed through the schema. */
    const finding = (id: string, entries: [Rung, string][]): Finding =>
      hist(id, "2025-05-05", { rung: entries.at(-1)![0], rung_history: entries.map(([r, d]) => entry(r, d)) });
    const discovery = (id: string, first: string, over: Json = {}): LearnPiece => piece(id, { kind: "discovery", based_on: [first, "bio-2025-0009"], ...over });
    const ids = (rows: { id: string }[]): string[] => rows.map((r) => r.id);

    it("is not offered when its first finding is Retracted or Disputed on D, and is offered while it stands on the ladder", () => {
      const findings = [
        finding("bio-2025-0001", [["checked", "2025-06-01"], ["retracted", "2026-11-01"]]),
        finding("bio-2025-0002", [["checked", "2025-06-01"], ["disputed", "2026-11-01"]]),
        finding("bio-2025-0003", [["checked", "2025-06-01"]]),
      ];
      const learn = [discovery("p-retracted", "bio-2025-0001"), discovery("p-disputed", "bio-2025-0002"), discovery("p-standing", "bio-2025-0003")];
      expect(ids(storedLearn({ date: D, issues: [], learn, findings }))).toEqual(["p-standing"]);
    });

    it("reads the rung on D: a fall recorded after D is not yet known, and a recovery puts the piece back by itself", () => {
      const later = finding("bio-2025-0001", [["checked", "2025-06-01"], ["retracted", "2026-12-13"]]);
      const recovered = finding("bio-2025-0002", [["checked", "2025-06-01"], ["disputed", "2026-11-01"], ["checked", "2026-12-01"]]);
      const learn = [discovery("p-later", "bio-2025-0001"), discovery("p-recovered", "bio-2025-0002")];
      expect(ids(storedLearn({ date: D, issues: [], learn, findings: [later, recovered] }))).toEqual(["p-later", "p-recovered"]);
      // The fall of the same Saturday counts: an entry recorded on D is the rung on D.
      expect(ids(storedLearn({ date: D, issues: [], learn, findings: [finding("bio-2025-0001", [["checked", "2025-06-01"], ["retracted", D]]), recovered] }))).toEqual(["p-recovered"]);
    });

    it("keeps a concept card on a fallen finding, a discovery whose first finding is not stored, and every piece when no findings are given", () => {
      const fallen = finding("bio-2025-0001", [["checked", "2025-06-01"], ["retracted", "2026-11-01"]]);
      const learn = [
        piece("p-concept", { kind: "concept", based_on: ["bio-2025-0001"] }), discovery("p-missing", "bio-2025-0099"), discovery("p-fallen", "bio-2025-0001"),
        piece("p-nobase", { kind: "discovery", based_on: [] }),
      ];
      expect(ids(storedLearn({ date: D, issues: [], learn, findings: [fallen] })).sort()).toEqual(["p-concept", "p-missing", "p-nobase"]);
      expect(ids(storedLearn({ date: D, issues: [], learn })).sort()).toEqual(["p-concept", "p-fallen", "p-missing", "p-nobase"]);
    });

    it("judges only the first based_on: a fallen second finding leaves the piece offered", () => {
      const standing = finding("bio-2025-0003", [["checked", "2025-06-01"]]);
      const fallen = finding("bio-2025-0001", [["checked", "2025-06-01"], ["retracted", "2026-11-01"]]);
      const learn = [piece("p-second", { kind: "discovery", based_on: ["bio-2025-0003", "bio-2025-0001"] })];
      expect(ids(storedLearn({ date: D, issues: [], learn, findings: [standing, fallen] }))).toEqual(["p-second"]);
    });
  });
});

describe("learnCandidates(): the stored findings a new discovery may retell (SPEC §4.15)", () => {
  it("reads rotation over the last 6 weekly issues and the repeat rule over 25", () => {
    expect(LEARN_ROTATION_ISSUES).toBe(6);
    expect(LEARN_REPEAT_ISSUES).toBe(25);
  });

  const fresh = (id: string, published = "2025-05-05", over: Json = {}): Finding => hist(id, published, over);
  const base = { date: D, corrections: [], issues: [] as Issue[], learn: [] as LearnPiece[] };
  const ids = (rows: { id: string }[]): string[] => rows.map((r) => r.id);

  it("ranks as ledger_for_sunday does when no Learn piece and no issue is stored, and shows the same records", () => {
    const findings = [
      fresh("bio-2025-0100", "2025-05-05", { significance: "landmark" }), fresh("math-2025-0101", "2025-06-06"), fresh("phys-2024-0102", "2024-12-12", { significance: "landmark" }),
      fresh("earth-2025-0103", "2025-01-02", { since_then: [{ date: addDays(D, -2), text: { en: "A later fact.", zh: null }, source_ids: ["s1"] }] }),
    ];
    const learn = learnCandidates({ ...base, findings });
    const sunday = ledgerForSunday({ date: D, findings, corrections: [], briefs: [] });
    expect(learn).toEqual(sunday);
    expect(learn.length).toBe(4);
    expect(learn[0]!.reasons).toContain("news");
    expect(learn.map((r) => r.reasons.includes("anniversary"))).toContain(true);
  });

  it("leaves out a finding that is the first based_on of a stored piece, of any date, but not one that is only the second", () => {
    const [a, b, c] = ["bio-2025-0100", "math-2025-0101", "phys-2025-0102"].map((id) => fresh(id));
    const learn = [
      piece("p-one", { based_on: [a!.id, b!.id], published: "2025-01-01", updated: "2025-01-01" }),
      piece("p-future", { based_on: [c!.id], published: addDays(D, 30), updated: addDays(D, 30) }),
    ];
    expect(ids(learnCandidates({ ...base, findings: [a!, b!, c!], learn }))).toEqual([b!.id]);
    expect(ids(learnCandidates({ ...base, findings: [a!, b!, c!] })).sort()).toEqual([a!.id, b!.id, c!.id].sort());
  });

  it("reads rotation from the Learn pieces of the last 6 weekly issues: a discovery covers the field of its first finding, a concept card covers none", () => {
    const bio = fresh("bio-2025-0100");
    const math = fresh("math-2025-0101");
    const phys = fresh("phys-2025-0102");
    const pieces = [
      piece("on-bio", { based_on: [bio.id], published: "2026-01-01", updated: "2026-01-01" }),
      piece("on-math", { kind: "concept", based_on: [], published: "2026-01-02", updated: "2026-01-02" }),
      piece("old-phys", { based_on: [phys.id], published: "2026-01-03", updated: "2026-01-03" }),
    ];
    const recent = Array.from({ length: LEARN_ROTATION_ISSUES - 1 }, (_, k) => weekly(addDays(D, -7 * (k + 1)), null));
    const issues = [...recent, weekly(addDays(D, -7 * LEARN_ROTATION_ISSUES), "old-phys")];
    // piece "old-phys" is named by the 7th issue back: not read, so physics still has its rotation reason.
    issues[0] = weekly(addDays(D, -7), "on-bio");
    issues[1] = weekly(addDays(D, -14), "on-math");
    const unlockedFindings = [fresh("chem-2025-0103"), fresh("earth-2025-0104")];
    const got = learnCandidates({ ...base, findings: [bio, math, phys, ...unlockedFindings], issues, learn: pieces });
    // The retold findings (the first based_on of any piece) are out whatever their field; the rest keep rotation.
    expect(ids(got).sort()).toEqual(["chem-2025-0103", "earth-2025-0104", "math-2025-0101"].sort());
    expect(got.every((r) => r.reasons.includes("rotation"))).toBe(true);
    // A discovery named by one of the 6 issues takes its field out of rotation: add a second, unretold biology finding.
    const other = fresh("bio-2025-0105");
    const withOther = learnCandidates({ ...base, findings: [bio, other, math], issues, learn: pieces });
    expect(withOther.find((r) => r.id === other.id)).toBeUndefined();
    expect(withOther.find((r) => r.id === math.id)!.reasons).toEqual(["rotation"]);
    // The 7th issue back is out of the 6 the rotation reads: its discovery's field is back in rotation.
    const farIssues = [...Array.from({ length: LEARN_ROTATION_ISSUES }, (_, k) => weekly(addDays(D, -7 * (k + 1)), null)), weekly(addDays(D, -7 * (LEARN_ROTATION_ISSUES + 1)), "on-bio")];
    expect(ids(learnCandidates({ ...base, findings: [bio, other, math], issues: farIssues, learn: pieces }))).toContain(other.id);
  });

  it("a concept card covers no field even when it lists findings, and the same piece as a discovery covers the field of its first finding", () => {
    const first = fresh("math-2025-0101");
    const other = fresh("math-2025-0106");
    const named = [weekly(addDays(D, -7), "a-card")];
    const card = piece("a-card", { kind: "concept", based_on: [first.id], published: "2026-01-01", updated: "2026-01-01" });
    const asCard = learnCandidates({ ...base, findings: [first, other], issues: named, learn: [card] });
    expect(ids(asCard)).toEqual([other.id]);
    expect(asCard[0]!.reasons).toEqual(["rotation"]);
    const asDiscovery = learnCandidates({ ...base, findings: [first, other], issues: named, learn: [{ ...card, kind: "discovery" }] });
    expect(ids(asDiscovery)).toEqual([]);
  });

  it("does not count the special issue's piece, nor an issue dated D or later, for rotation, and reports a first finding that is not stored", () => {
    const bio = fresh("bio-2025-0100");
    const other = fresh("bio-2025-0105");
    const pieces = [piece("on-bio", { based_on: [bio.id], published: "2026-01-01", updated: "2026-01-01" })];
    const special = { ...weekly(addDays(D, -7), "on-bio"), format: "special" as const };
    expect(ids(learnCandidates({ ...base, findings: [bio, other], issues: [special], learn: pieces }))).toEqual([other.id]);
    expect(ids(learnCandidates({ ...base, findings: [bio, other], issues: [weekly(D, "on-bio"), weekly(addDays(D, 7), "on-bio")], learn: pieces }))).toEqual([other.id]);
    const notes: string[] = [];
    const missing = [piece("on-gone", { based_on: ["bio-2025-0999"], published: "2026-01-01", updated: "2026-01-01" })];
    const got = learnCandidates({ ...base, findings: [other], issues: [weekly(addDays(D, -7), "on-gone")], learn: missing }, (n) => notes.push(n));
    expect(ids(got)).toEqual([other.id]);
    expect(notes).toEqual([expect.stringMatching(/^CONTEXT_ROTATION_UNKNOWN .*bio-2025-0999/)]);
  });

  it("keeps at most 10", () => {
    const many = Array.from({ length: 14 }, (_, k) => fresh(`bio-2025-${String(100 + k).padStart(4, "0")}`, `2025-0${1 + (k % 9)}-10`));
    expect(learnCandidates({ ...base, findings: many })).toHaveLength(LEDGER_CANDIDATES_MAX);
  });
});

describe("trendChartsOf(): the charts a metrics file can draw (SPEC §4.15, §4.16 TrendChart)", () => {
  const metrics = issueWorld("issue-busy").metrics;
  it("lists all five, in the vocabulary's order, for a file with check speed and a counter reading", () => {
    expect(metrics.check_speed).not.toBeUndefined();
    expect(trendChartsOf(metrics)).toEqual([...TREND_CHARTS]);
    expect(trendChartsOf(metrics)).toEqual(["pace", "check_speed", "landmarks", "hold", "counters"]);
  });

  it("leaves out check_speed when the file has none, and counters when no counter has a value", () => {
    const noSpeed = clone(metrics);
    delete (noSpeed as Json).check_speed;
    expect(trendChartsOf(noSpeed)).toEqual(["pace", "landmarks", "hold", "counters"]);
    const noCounters = clone(metrics);
    noCounters.counters = noCounters.counters.map((c) => ({ ...c, value: null }));
    expect(trendChartsOf(noCounters)).toEqual(["pace", "check_speed", "landmarks", "hold"]);
    expect(trendChartsOf({ ...noCounters, check_speed: undefined } as MetricsFile)).toEqual(["pace", "landmarks", "hold"]);
    expect(trendChartsOf({ ...clone(metrics), status: "missing" } as MetricsFile)).toEqual(["check_speed", "landmarks", "hold", "counters"]);
    expect(trendChartsOf({ ...clone(metrics), status: "stale" } as MetricsFile)).toEqual([...TREND_CHARTS]);
    const oneReading = clone(metrics);
    oneReading.counters = oneReading.counters.map((c, i) => ({ ...c, value: i === 0 ? c.value ?? 1 : null }));
    expect(trendChartsOf(oneReading)).toContain("counters");
  });
});

// ── buildIssueContext ────────────────────────────────────────────────────────────────────────────

/** The inputs of an issue fixture's context: its world, the clock numbers and the repo's config. */
function inputOf(name: IssueName, over: Partial<IssueContextInput> = {}): IssueContextInput {
  const w = issueWorld(name);
  return {
    date: w.date, builtAt: clock(w.date, "03:42"), deadline: clock(w.date, "04:10"), config, findings: w.findings, corrections: w.corrections, briefs: w.briefs,
    issues: w.issues, learn: w.learn, metrics: w.metrics, ...over,
  };
}
const seam = { windowFacts: issueFactsFromWorld };
const build = (name: IssueName, over: Partial<IssueContextInput> = {}) => buildIssueContext(inputOf(name, over), undefined, seam);

describe("buildIssueContext(): the fixture Saturdays", () => {
  for (const name of ISSUE_NAMES) {
    it(`${name}: the same context, key for key, as the fixture, and the same printed file`, () => {
      const built = build(name);
      expect(built.context).toEqual(issueContextOf(name));
      expect(built.notes).toEqual([]);
      expect(built.text).toBe(`${printJson(built.context)}\n`);
      expect(built.text.endsWith("}\n")).toBe(true);
      expect(IssueContext.parse(JSON.parse(built.text))).toEqual(built.context);
      const file = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "fixtures", "context", `${name}.json`), "utf8"));
      expect(JSON.parse(built.text)).toEqual(file);
    });
  }

  it("has the keys of the schema in its order", () => {
    expect(Object.keys(build("issue-busy").context)).toEqual([
      "date", "built_at", "deadline", "covers", "budgets", "findings", "breaking", "ladder", "waiting", "waiting_total", "trend", "learn", "config",
    ]);
  });

  it("holds the week's findings once each in id order, with the rung, the route, the catch-up mark and the days that show it", () => {
    const { context } = build("issue-busy");
    const w = issueWorld("issue-busy");
    expect(context.covers).toEqual({ from: "2026-10-25", to: "2026-10-31" });
    expect(context.findings.map((f) => f.id)).toEqual(["math-2026-0153", "soc-2026-0155", "earth-2026-0156", "phys-2026-0157"]);
    expect(context.findings.map((f) => f.id)).toEqual([...context.findings.map((f) => f.id)].sort(compareFindingIds));
    for (const f of context.findings) {
      const stored = w.findings.find((x) => x.id === f.id)!;
      expect(f.rung).toBe(stored.rung);
      expect(f.route).toBe(routeOf(changeEntry(stored), stored, w.corrections, config.checkers.checkers));
      expect(f.catch_up).toBe(stored.catch_up);
      expect(f.briefs.length).toBeGreaterThan(0);
      expect(f.briefs.every((d) => d >= context.covers.from && d <= context.covers.to)).toBe(true);
      expect(f.briefs).toEqual([...f.briefs].sort());
      expect(f).not.toHaveProperty("subfield");
      expect(f).not.toHaveProperty("artefacts");
      expect(Object.keys(f)).toContain("released");
    }
    // The two findings that moved are named by the day files that report the move, and the Breaking one by its filing day.
    expect(context.findings.find((f) => f.id === "earth-2026-0156")!.briefs).toContain("2026-10-27");
    expect(context.findings.find((f) => f.id === "math-2026-0153")!.briefs).toContain("2026-10-29");
    expect(context.findings.find((f) => f.id === "soc-2026-0155")!.briefs).toContain("2026-10-30");
  });

  it("shows each finding as filed on D: the field, kind and significance after a correction on or before D, and none after", () => {
    const w = issueWorld("issue-busy");
    const target = "earth-2026-0156";
    const stored = w.findings.find((f) => f.id === target)!;
    const mkCorrection = (date: string, after: string) => ({
      id: `C-9${date.slice(-2)}`, date, finding_id: target, edition_date: null, term_id: null, issue_id: null, learn_id: null, type: "update" as const, path: "significance",
      before: { en: stored.significance, zh: null }, after: { en: after, zh: null }, reason: { en: "a reason", zh: null }, source_url: null, trigger: "editor" as const,
      report_id: null,
    });
    const filed = build("issue-busy", { corrections: [...w.corrections, mkCorrection("2026-10-30", "notable")] }).context;
    expect(filed.findings.find((f) => f.id === target)!.significance).toBe("notable");
    const later = build("issue-busy", { corrections: [...w.corrections, mkCorrection("2026-11-01", "notable")] }).context;
    expect(later.findings.find((f) => f.id === target)!.significance).toBe(stored.significance);
  });

  it("holds breaking, the ladder, the waiting claims and their total as the window's facts give them", () => {
    const { context } = build("issue-busy");
    const facts = issueFactsFromWorld(issueWorld("issue-busy"), "2026-10-31");
    expect(context.breaking).toEqual(facts.breaking);
    expect(context.breaking).toEqual(["earth-2026-0156"]);
    expect(context.ladder).toEqual(facts.ladder);
    expect(context.ladder.map((m) => [m.finding_id, m.to])).toEqual([["soc-2026-0155", "disputed"], ["math-2026-0153", "checked"]]);
    expect(context.waiting.map((x) => x.finding_id)).toEqual(facts.waiting);
    expect(context.waiting_total).toBe(facts.waiting_total);
    const w = issueWorld("issue-busy");
    for (const x of context.waiting) {
      const stored = w.findings.find((f) => f.id === x.finding_id)!;
      expect(x).toEqual({ finding_id: stored.id, title: stored.title.en, field: stored.field, rung: stored.rung, big_if_holds: stored.big_if_holds!.en });
    }
    // The seam's facts are copied, not re-read: a shorter list and a larger total come through as they are.
    const custom = (world: Parameters<typeof issueFactsFromWorld>[0], date: string): IssueWindowFacts => ({ ...issueFactsFromWorld(world, date), waiting: [], waiting_total: 7, breaking: [], ladder: [] });
    const own = buildIssueContext(inputOf("issue-busy"), undefined, { windowFacts: custom }).context;
    expect([own.waiting, own.waiting_total, own.breaking, own.ladder]).toEqual([[], 7, [], []]);
  });

  it("reports a finding the facts name that is not stored, and leaves it out of findings, breaking and waiting", () => {
    const facts = (world: Parameters<typeof issueFactsFromWorld>[0], date: string): IssueWindowFacts => {
      const real = issueFactsFromWorld(world, date);
      return {
        ...real, findingIds: [...real.findingIds, "bio-2026-0999"], shownOn: { ...real.shownOn, "bio-2026-0999": [date] }, breaking: [...real.breaking, "bio-2026-0999"],
        waiting: [...real.waiting, "bio-2026-0998"],
      };
    };
    const lines: string[] = [];
    const built = buildIssueContext(inputOf("issue-busy"), (l) => lines.push(l), { windowFacts: facts });
    expect(built.context.findings.map((f) => f.id)).toEqual(["math-2026-0153", "soc-2026-0155", "earth-2026-0156", "phys-2026-0157"]);
    expect(built.context.breaking).toEqual(["earth-2026-0156"]);
    expect(built.context.waiting.map((x) => x.finding_id)).toEqual(["math-2026-0151"]);
    expect(lines).toEqual(built.notes);
    expect(built.notes).toHaveLength(3);
    expect(built.notes.every((n) => n.startsWith("CONTEXT_ISSUE_UNKNOWN "))).toBe(true);
  });

  it("reports a waiting id whose finding is stored but holds no big claim, and leaves it out of waiting", () => {
    const w = issueWorld("issue-busy");
    const plain = w.findings.find((f) => f.big_if_holds === null)!;
    const facts = (world: Parameters<typeof issueFactsFromWorld>[0], date: string): IssueWindowFacts => {
      const real = issueFactsFromWorld(world, date);
      return { ...real, waiting: [...real.waiting, plain.id], waiting_total: real.waiting_total + 1 };
    };
    const built = buildIssueContext(inputOf("issue-busy"), undefined, { windowFacts: facts });
    expect(built.context.waiting.map((x) => x.finding_id)).toEqual(["math-2026-0151"]);
    expect(built.context.waiting_total).toBe(2);
    expect(built.notes).toEqual([`CONTEXT_ISSUE_UNKNOWN ${plain.id} waits for a check and has no stored big claim: it is left out of waiting`]);
  });

  it("holds the budgets of SPEC §4.12 and copies issue_fetches", () => {
    const { budgets } = build("issue-busy").context;
    expect(budgets).toEqual({
      developments_max: 12, issue_field_cap: 3, waiting_max: 10, web_fetches: config.run.budgets.issue_fetches,
      words: { week: 150, development: 70, trend: 120, didnt_hold: 40, page_target: 1000, page_max: 1500, learn_title: 12, discovery: [400, 500], concept: [200, 300] },
    });
    expect(budgets.developments_max).toBe(ISSUE_DEVELOPMENTS_MAX);
    expect(budgets.issue_field_cap).toBe(ISSUE_FIELD_CAP);
    expect(budgets.waiting_max).toBe(ISSUE_WAITING_MAX);
    expect(budgets.words.page_target).toBe(ISSUE_PAGE_TARGET);
    expect(budgets.words.page_max).toBe(ISSUE_PAGE_MAX);
    expect(config.run.budgets.issue_fetches).toBe(15);
    const other = loadConfig(undefined, { overrides: { run: { ...clone(config.run), budgets: { ...clone(config.run.budgets), issue_fetches: 9 } } } });
    expect(build("issue-busy", { config: other }).context.budgets.web_fetches).toBe(9);
  });

  it("holds the trend: ok and stale carry the Pace sentence and the quotable figures, missing carries no sentence", () => {
    const w = issueWorld("issue-busy");
    const ok = build("issue-busy").context.trend;
    expect(ok).toEqual({
      metrics_file: "metrics/2026-10-31.json", status: "ok", sentence: w.metrics.pace.sentence.en, quotable: w.metrics.pace.quotable,
      charts: ["pace", "check_speed", "landmarks", "hold", "counters"],
    });
    const stale = build("issue-busy", { metrics: { ...clone(w.metrics), status: "stale" } }).context.trend;
    expect(stale).toMatchObject({ status: "stale", sentence: w.metrics.pace.sentence.en, quotable: w.metrics.pace.quotable });
    const missing = build("issue-busy", { metrics: { ...clone(w.metrics), status: "missing" } }).context.trend;
    expect(missing.status).toBe("missing");
    expect(missing.sentence).toBeNull();
    expect(missing.metrics_file).toBe("metrics/2026-10-31.json");
    // The Pace chart has only its empty state then; C, D, check speed and the counters, which read the findings and their own records, can still be drawn.
    expect(missing.charts).toEqual(["check_speed", "landmarks", "hold", "counters"]);
    expect(stale.charts).toEqual(["pace", "check_speed", "landmarks", "hold", "counters"]);
    // A copy: changing the context's figures changes no metrics.
    ok.quotable["x.y"] = "1";
    expect(w.metrics.pace.quotable).not.toHaveProperty("x.y");
    // No check speed block: the chart is not offered.
    const noSpeed = clone(w.metrics);
    delete (noSpeed as Json).check_speed;
    expect(build("issue-busy", { metrics: noSpeed }).context.trend.charts).toEqual(["pace", "landmarks", "hold", "counters"]);
    expect(build("issue-quiet").context.trend.charts).toEqual(["pace", "landmarks", "hold", "counters"]);
  });

  it("holds the learn lists: the stored pieces and the candidates, the stored empty when none is stored, and the config as the filing context's, less four keys", () => {
    const busy = build("issue-busy").context;
    expect(busy.learn.stored.map((p) => p.first_used)).toEqual([null, "2026-10-20"]);
    expect(busy.learn.candidates.length).toBeGreaterThan(0);
    expect(busy.learn.candidates.length).toBeLessThanOrEqual(LEDGER_CANDIDATES_MAX);
    expect(build("issue-no-stored").context.learn.stored).toEqual([]);
    expect(build("issue-no-stored").context.learn.candidates.length).toBeGreaterThanOrEqual(busy.learn.candidates.length);
    const fc = filingConfig(config);
    expect(busy.config).toEqual({ hype_words: fc.hype_words, jargon: fc.jargon, fields: fc.fields, source_kinds: fc.source_kinds, allowlist: fc.allowlist, routes: fc.routes });
    expect(Object.keys(busy.config)).toEqual(["hype_words", "jargon", "fields", "source_kinds", "allowlist", "routes"]);
  });

  it("does not offer a stored discovery whose first finding has since fallen, and still offers a concept card on one (the context reads the stored findings)", () => {
    const w = issueWorld("issue-busy");
    const fall = (id: string, to: Rung): Finding => {
      const f = clone(w.findings.find((x) => x.id === id)!) as Json;
      f.rung_history = [...f.rung_history, { ...clone(f.rung_history.at(-1)), rung: to, date: "2026-10-25", recorded: "2026-10-25", note: null }];
      f.rung = to;
      return Finding.parse(f);
    };
    const offered = (findings: Finding[]): string[] => build("issue-busy", { findings }).context.learn.stored.map((p) => p.id);
    const swap = (changed: Finding): Finding[] => w.findings.map((f) => (f.id === changed.id ? changed : f));
    const MALARIA = "sample-how-an-ai-predicted-a-malaria-protein-s-shape";
    const CONCEPT = "sample-what-a-preprint-is-and-why-it-needs-checking";
    expect(offered(w.findings)).toEqual([CONCEPT, MALARIA]);
    // The malaria piece is based on bio-2026-0161: once that finding is Retracted the piece is not offered; Disputed does the same.
    expect(offered(swap(fall("bio-2026-0161", "retracted")))).toEqual([CONCEPT]);
    expect(offered(swap(fall("bio-2026-0161", "disputed")))).toEqual([CONCEPT]);
    // The concept card is based on math-2026-0153 as an example only: its fall does not hide the card.
    expect(offered(swap(fall("math-2026-0153", "retracted")))).toEqual([CONCEPT, MALARIA]);
    // The pieces and findings stored are not changed by the read.
    expect(w.learn.map((p) => p.id)).toContain(MALARIA);
  });

  it("the library and the fixture builder's own reading make the same learn.stored cut over a world with fallen first findings", () => {
    const w = issueWorld("issue-busy");
    const MALARIA_FIRST = "bio-2026-0161";
    const moved = (to: Rung, recorded: string): Finding[] => w.findings.map((f) => {
      if (f.id !== MALARIA_FIRST) return f;
      const copy = clone(f) as Json;
      copy.rung_history = [...copy.rung_history, { ...clone(copy.rung_history.at(-1)), rung: to, date: recorded, recorded, note: null }];
      copy.rung = to;
      return Finding.parse(copy);
    });
    const ids = (rows: { id: string }[]): string[] => rows.map((r) => r.id);
    const both = (findings: Finding[]): [string[], string[]] => [
      ids(storedLearn({ date: w.date, issues: w.issues, learn: w.learn, findings })),
      ids(storedLearnOf({ ...w, findings }, w.date)),
    ];
    // The cut must exist for the comparison to mean anything: the retracted world offers one piece fewer than the standing one.
    const [standing] = both(w.findings);
    expect(standing).toHaveLength(2);
    for (const [label, findings, offered] of [
      ["standing", w.findings, 2], ["retracted", moved("retracted", "2026-10-25"), 1], ["disputed", moved("disputed", "2026-10-25"), 1],
      ["a fall recorded after D", moved("retracted", "2026-11-05"), 2],
    ] as const) {
      const [library, fixture] = both(findings);
      expect([label, library]).toEqual([label, fixture]);
      expect([label, library.length]).toEqual([label, offered]);
    }
    // A recovery: retracted, then back at Checked, offers the piece again.
    const recovered = moved("retracted", "2026-10-20").map((f) => {
      if (f.id !== MALARIA_FIRST) return f;
      const copy = clone(f) as Json;
      copy.rung_history = [...copy.rung_history, { ...clone(copy.rung_history.at(-1)), rung: "checked", date: "2026-10-25", recorded: "2026-10-25", note: null }];
      copy.rung = "checked";
      return Finding.parse(copy);
    });
    const [library, fixture] = both(recovered);
    expect(library).toEqual(fixture);
    expect(library).toHaveLength(2);
  });

  it("reads a quiet week: no finding, no Breaking, no rung move, and the stored piece nothing has named", () => {
    const { context } = build("issue-quiet");
    expect(context.findings).toEqual([]);
    expect(context.breaking).toEqual([]);
    expect(context.ladder).toEqual([]);
    expect(context.learn.stored).toHaveLength(1);
  });

  it("reads a week of old-format briefs: their story, items and rung changes count", () => {
    const { context } = build("issue-old-week");
    const w = issueWorld("issue-old-week");
    expect(w.briefs.every((b) => b.format !== "day")).toBe(true);
    const named = new Set(w.briefs.flatMap((b) => [
      ...(b.format === "day" || b.story === null ? [] : [b.story.finding_id]), ...b.items.map((i) => i.finding_id), ...b.rung_changes.map((c) => c.finding_id),
    ]));
    expect(context.findings.map((f) => f.id).sort()).toEqual([...named].sort());
    expect(context.ladder.length).toBeGreaterThan(0);
    expect(context.breaking).toEqual([]);
  });

  it("leaves a Sunday deep dive's finding out of findings when no brief shows or names it (the window facts' reading)", () => {
    const w = issueWorld("issue-old-week");
    const sunday = Brief.parse(JSON.parse(fs.readFileSync(path.join(__dirname, "..", "fixtures", "site-content", "briefs", "2026-10-18.json"), "utf8")));
    if (sunday.format !== "sunday_deep_dive") throw new Error("the sample's 2026-10-18 is a Sunday brief");
    const shown = new Set([...(sunday.story === null ? [] : [sunday.story.finding_id]), ...sunday.items.map((i) => i.finding_id), ...sunday.rung_changes.map((c) => c.finding_id)]);
    const dived = w.findings.find((f) => !shown.has(f.id))!;
    const moved = { ...clone(sunday), date: "2026-10-17", deep_dive: { ...clone(sunday.deep_dive!), finding_id: dived.id } } as Brief;
    const facts = issueFactsFromWorld({ findings: w.findings, corrections: w.corrections, briefs: [moved] }, "2026-10-17");
    expect(facts.findingIds).not.toContain(dived.id);
    expect(facts.findingIds.sort()).toEqual([...shown].sort());
  });
});

describe("buildIssueContext(): refusals, inputs and the library's own facts", () => {
  it("throws for a date that is not a Saturday, for metrics of another date, and when the clock is not before the deadline", () => {
    const base = inputOf("issue-busy");
    expect(() => buildIssueContext({ ...base, date: "2026-10-28", metrics: { ...base.metrics, date: "2026-10-28" } }, undefined, seam)).toThrow("An issue context is built for a Saturday, and 2026-10-28 is not one.");
    expect(() => buildIssueContext({ ...base, date: "2026-11-01", metrics: { ...base.metrics, date: "2026-11-01" } }, undefined, seam)).toThrow(/is not one/);
    expect(() => buildIssueContext({ ...base, metrics: { ...base.metrics, date: "2026-10-30" } }, undefined, seam)).toThrow("The metrics are for 2026-10-30, not 2026-10-31.");
    expect(() => buildIssueContext({ ...base, builtAt: base.deadline }, undefined, seam)).toThrow("The issue context must be built before its deadline.");
    expect(() => buildIssueContext({ ...base, builtAt: base.deadline + 1 }, undefined, seam)).toThrow("The issue context must be built before its deadline.");
    expect(() => buildIssueContext({ ...base, builtAt: base.deadline - 1 }, undefined, seam)).not.toThrow();
  });

  it("changes no input and shares no object with it", () => {
    const input = inputOf("issue-busy");
    const frozen: IssueContextInput = {
      ...input, findings: deepFreeze(input.findings), corrections: deepFreeze(input.corrections), briefs: deepFreeze(input.briefs), issues: deepFreeze(input.issues),
      learn: deepFreeze(input.learn), metrics: deepFreeze(input.metrics),
    };
    const { context } = buildIssueContext(frozen, undefined, seam);
    const frozenNodes: string[] = [];
    const walk = (v: unknown, at: string): void => {
      if (v !== null && typeof v === "object") {
        if (Object.isFrozen(v)) frozenNodes.push(at);
        for (const [k, x] of Object.entries(v)) walk(x, `${at}.${k}`);
      }
    };
    walk(context, "context");
    expect(frozenNodes).toEqual([]);
  });

  it("prints the deadline and the build time as Taipei timestamps from epoch milliseconds", () => {
    const { context } = build("issue-busy", { builtAt: Date.parse("2026-10-30T19:42:30Z"), deadline: Date.parse("2026-10-30T20:10:00Z") });
    expect(context.built_at).toBe("2026-10-31T03:42:30+08:00");
    expect(context.deadline).toBe("2026-10-31T04:10:00+08:00");
  });

  // lib/issue-window.ts holds the function that publish's applyIssue() also calls: it must read each fixture week as the builder of the fixtures does,
  // and the context built from it (no seam) is the fixture.
  it.each([...ISSUE_NAMES])("%s: the library's issueWindowFacts() and the fixture builder's reading of the week agree, and the context is built from the library's", (name) => {
    const w = issueWorld(name);
    const world = { findings: w.findings, glossary: [], corrections: w.corrections, reports: [], briefs: w.briefs, archive: null, issues: w.issues, learn: w.learn };
    const theirs = issueFactsFromWorld(w, w.date);
    const ours = issueWindowFacts(world, w.date, config.checkers.checkers);
    expect(ours).toEqual(theirs);
    expect(buildIssueContext(inputOf(name)).context).toEqual(issueContextOf(name));
  });

  it("gives the window's facts the checkers.json entries, so a rung move with no stored route reads as publish reads it", () => {
    const seen: (readonly unknown[] | undefined)[] = [];
    buildIssueContext(inputOf("issue-busy"), undefined, { windowFacts: (w, d, c) => (seen.push(c), issueFactsFromWorld(w, d)) });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual(config.checkers.checkers);
    expect(seen[0]!.length).toBeGreaterThan(0);

    // The curator's record of math-2026-0153 is a Checked entry that cites a checker page: written before R1 (no `route` key) it reads "curator" through
    // checkers.json, and null without it. The ladder (the library's facts) and the finding's own route must both say so.
    const w = issueWorld("issue-busy");
    const findings = w.findings.map((f) => {
      if (f.id !== "math-2026-0153") return f;
      const copy = clone(f);
      for (const r of copy.rung_history as Json[]) delete r.route;
      return Finding.parse(copy);
    });
    const real = buildIssueContext(inputOf("issue-busy", { findings }));
    expect(real.context.ladder.find((m) => m.finding_id === "math-2026-0153")!.route).toBe("curator");
    expect(real.context.findings.find((f) => f.id === "math-2026-0153")!.route).toBe("curator");
    const without = issueWindowFacts({ findings, glossary: [], corrections: w.corrections, reports: [], briefs: w.briefs, archive: null, issues: w.issues, learn: w.learn }, w.date);
    expect(without.ladder.find((m) => m.finding_id === "math-2026-0153")!.route).toBeNull();
  });
});

// A past Saturday (SPEC §4.15 "IssueContext", §8.2 `--date D` on a dry run): the stored records are today's, and some of them were written after D. The context
// is built from each finding as the record stood on D (`recorded <= D`, SPEC §5.6), as `applyIssue()` writes the issue, so the agent is never shown a later
// confirmation, fall or note beside a rung that says otherwise.
describe("buildIssueContext(): a Saturday that is already in the past", () => {
  const SAT = "2026-10-31";
  const FELL_LATER = "math-2026-0153"; // Checked by a curator on 29 October: retracted on 3 November in these tests
  const WAITING = "math-2026-0151"; // a Preprint with a big claim, still waiting on D: Checked on 4 November in these tests

  /** `f` with a rung entry recorded on `recorded` and a note dated then appended, and its rung moved to match (what a later morning would store). */
  function laterOn(f: Finding, rung: Rung, recorded: string, route: string | null): Finding {
    const copy = clone(f) as Json;
    const source_id = copy.sources[0].id;
    copy.rung_history.push({ rung, date: recorded, recorded, source_id, route, checks: [], by: "agent", note: null });
    copy.since_then.push({ date: recorded, text: { en: "A later note that the Saturday could not know.", zh: null }, source_ids: [source_id] });
    copy.rung = rung;
    return Finding.parse(copy);
  }

  /** The busy Saturday's stored world with two findings written to after D, and the same world as it stood on D. */
  function worlds() {
    const asOnD = inputOf("issue-busy");
    const findings = asOnD.findings.map((f) =>
      f.id === FELL_LATER ? laterOn(f, "retracted", "2026-11-03", null) : f.id === WAITING ? laterOn(f, "checked", "2026-11-04", "peer_review") : f);
    return { asOnD, today: { ...asOnD, findings } };
  }

  it("reads each finding's rung and route as they stood on D, not today's", () => {
    const { today } = worlds();
    const stored = today.findings.find((f) => f.id === FELL_LATER)!;
    expect(stored.rung).toBe("retracted");
    const { context } = buildIssueContext(today);
    const shown = context.findings.find((f) => f.id === FELL_LATER)!;
    expect([shown.rung, shown.route]).toEqual(["checked", "curator"]);
  });

  it("leaves out the rung entries recorded after D and the notes dated after it, from the finding's record", () => {
    const { asOnD, today } = worlds();
    const shown = buildIssueContext(today).context.findings.find((f) => f.id === FELL_LATER)!;
    expect(shown.rung_history.map((r) => [r.rung, r.recorded])).toEqual([["preprint", "2026-10-20"], ["checked", "2026-10-29"]]);
    expect(shown.since_then.every((s) => s.date <= SAT)).toBe(true);
    expect(JSON.stringify(shown)).not.toContain("could not know");
    expect(shown).toEqual(buildIssueContext(asOnD).context.findings.find((f) => f.id === FELL_LATER));
  });

  it("reads a waiting claim's rung as on D, and keeps it waiting, as the facts do", () => {
    const { today } = worlds();
    const { context } = buildIssueContext(today);
    expect(context.waiting.map((w) => [w.finding_id, w.rung])).toEqual([[WAITING, "preprint"]]);
    expect(context.waiting_total).toBe(1);
  });

  it("is the same context, key for key, as the world as it stood on D gives (the Learn candidates read the same cut records)", () => {
    const { asOnD, today } = worlds();
    const onD = buildIssueContext(asOnD);
    const built = buildIssueContext(today);
    expect(built.context).toEqual(onD.context);
    expect(built.text).toBe(onD.text);
    // The candidates hold the waiting finding with its later entry cut, so this equality reads them too.
    const candidate = built.context.learn.candidates.find((c) => c.id === WAITING)!;
    expect(candidate.rung_history.map((r) => r.rung)).toEqual(["preprint"]);
  });

  it("keeps the whole history of a finding with no entry recorded by D (a Ledger seed written later), as standingOn() reads it", () => {
    const base = inputOf("issue-busy");
    const target = buildIssueContext(base).context.learn.candidates.find((c) => c.id !== FELL_LATER && c.id !== WAITING)!;
    expect(target).toBeDefined();
    const findings = base.findings.map((f) => {
      if (f.id !== target.id) return f;
      const copy = clone(f) as Json;
      for (const r of copy.rung_history) r.recorded = "2026-11-10";
      return Finding.parse(copy);
    });
    const stored = findings.find((f) => f.id === target.id)!;
    expect(stored.rung_history.every((r) => r.recorded > SAT)).toBe(true);
    const shown = buildIssueContext({ ...base, findings }).context.learn.candidates.find((c) => c.id === target.id)!;
    expect(shown.rung_history).toHaveLength(stored.rung_history.length);
    expect(shown.rung_history.every((r) => r.recorded === "2026-11-10")).toBe(true);
  });

  it("changes no input: the stored findings keep what was recorded after D", () => {
    const { today } = worlds();
    const frozen = { ...today, findings: deepFreeze(today.findings) };
    expect(() => buildIssueContext(frozen)).not.toThrow();
    expect(today.findings.find((f) => f.id === FELL_LATER)!.rung_history).toHaveLength(3);
  });

  it("is untouched on a real Saturday, where nothing was recorded after D: the very same records are read", () => {
    const input = inputOf("issue-busy");
    const direct = buildIssueContext(input);
    expect(direct.context).toEqual(issueContextOf("issue-busy"));
    for (const f of direct.context.findings) {
      const stored = input.findings.find((x) => x.id === f.id)!;
      expect(f.rung_history).toHaveLength(stored.rung_history.length);
      expect(f.since_then).toHaveLength(stored.since_then.length);
    }
  });
});
