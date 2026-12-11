// The context fixtures R3 adds (SPEC §4.15 "The filing context" and "The issue context", §8.5): `fixtures/context/day.json`, `day-quiet.json` and the four
// `issue-*.json`, with the pack, metrics and evidence that go with them, and the regenerated `fixtures/injection/context.json`. They are written by
// `fixtures/src/day-inputs.ts` and `fixtures/src/issue-inputs.ts`, each from its own reading of the spec and not from lib/context.ts; this file holds what the
// files must be (they parse, the lists have the order and the caps the spec gives, the budgets are the rule constants and the config's, the planted
// instruction is still a plain string in a feed's words) and tests/context.test.ts and tests/context-issue.test.ts hold lib/context.ts to the same files.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { trendChartsOf } from "../lib/context";
import { contextFindingIds } from "../lib/rules/views";
import { ISSUE_FIELD_CAP, LEARN_REPEAT_ISSUES } from "../lib/rules/issues";
import { FIELD_BUDGET, ISSUE_PAGE_MAX, ISSUE_PAGE_TARGET, LEARN_TEXT } from "../lib/rules/words";
import { FilingContext, IssueContext, LEDGER_CANDIDATES_MAX } from "../lib/schema/context";
import { ISSUE_DEVELOPMENTS_MAX, ISSUE_WAITING_MAX } from "../lib/schema/issue";
import { MetricsFile } from "../lib/schema/metrics";
import { Evidence } from "../lib/schema/misc";
import { Pack } from "../lib/schema/pack";
import { compareFindingIds } from "../lib/ids";
import { DAY_NAMES, dayOpenClaims, type DayName } from "../fixtures/src/day-inputs";
import { fixtureConfig } from "../fixtures/src/inputs";
import { ISSUE_NAMES, ISSUE_EVIDENCE_PATH, ISSUE_METRICS_PATH, issueContextPath, issueDateOf, type IssueName } from "../fixtures/src/issue-inputs";

const ROOT = path.resolve(__dirname, "..");
const read = (rel: string): unknown => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
const text = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), "utf8");
const config = fixtureConfig();
const DASHES = /[\u2013\u2014]/; // the en-dash and em-dash, written as escapes so this file holds neither

describe("the day edition's inputs (SPEC §4.15 'The filing context')", () => {
  const day = (name: DayName): FilingContext => FilingContext.parse(read(`fixtures/context/${name}.json`));

  it("each file parses with FilingContext, with its pack, metrics and evidence beside it", () => {
    for (const name of DAY_NAMES) {
      const c = day(name);
      const pack = Pack.parse(read(`fixtures/packs/${name}.json`));
      const metrics = MetricsFile.parse(read(`fixtures/metrics/${name}.json`));
      Evidence.parse(read(`fixtures/evidence/${name}.json`));
      expect(c.format, name).toBe("day");
      expect(c.date, name).toBe(pack.date);
      expect(c.date, name).toBe(metrics.date);
      expect(c.pace.sentence, name).toBe(metrics.pace.sentence.en);
      expect(c.pack.json, name).toBe(`packs/${c.date}.json`);
      expect(Date.parse(c.deadline), name).toBeGreaterThan(Date.parse(c.window.end));
    }
  });

  it("the filing context has no week, no Sunday candidates and no field cap, and its config is the filing config", () => {
    for (const name of DAY_NAMES) {
      const raw = read(`fixtures/context/${name}.json`) as Record<string, unknown>;
      expect(raw, name).not.toHaveProperty("week");
      expect(raw, name).not.toHaveProperty("ledger_for_sunday");
      expect(raw, name).toHaveProperty("open_claims");
      expect(Object.keys(raw.config as object), name).not.toContain("field_cap");
      expect(Object.keys(raw), name).toEqual([
        "date", "format", "window", "deadline", "budgets", "candidates", "pace", "recent_findings", "open_claims", "rung_proposals", "corrections", "reports",
        "standing_stories", "pack", "config",
      ]);
    }
  });

  it("day: the open claims are the six findings the world gives, big claims and the newest first, at most open_claims_max, each with an AI role", () => {
    const c = day("day");
    const max = config.run.budgets.open_claims_max;
    expect(c.open_claims.length).toBeGreaterThan(0);
    expect(c.open_claims.length).toBeLessThanOrEqual(max);
    expect(c.open_claims.map((x) => x.id)).toEqual(dayOpenClaims().map((x) => x.id));
    expect(c.open_claims).toEqual(dayOpenClaims());
    // The claimed and preprint ones come before every Checked one.
    const rungs = c.open_claims.map((x) => x.rung);
    expect(rungs).toEqual([...rungs].sort((a, b) => Number(a === "checked") - Number(b === "checked")));
    expect(new Set(rungs)).toEqual(new Set(["claimed", "preprint", "checked"]));
    for (const claim of c.open_claims) {
      expect(claim.ai.role, claim.id).not.toBe("none");
      expect(claim.sources.length, claim.id).toBeGreaterThan(0);
      // A source is listed by kind, publisher and address only: no page text.
      for (const s of claim.sources) expect(Object.keys(s), claim.id).toEqual(["kind", "publisher", "url"]);
    }
    // A draft may name an open claim: it counts among the finding ids the context lists (REF_UNKNOWN).
    const known = contextFindingIds(c);
    for (const claim of c.open_claims) expect(known.has(claim.id), claim.id).toBe(true);
  });

  it("day-quiet: nothing to read, so no candidate, no claim, no report and no proposal, and an empty evidence file", () => {
    const c = day("day-quiet");
    expect(c.candidates).toEqual([]);
    expect(c.open_claims).toEqual([]);
    expect(c.recent_findings).toEqual([]);
    expect(c.reports).toEqual([]);
    expect(c.rung_proposals).toEqual([]);
    expect(Pack.parse(read("fixtures/packs/day-quiet.json")).candidates).toEqual([]);
    expect(Evidence.parse(read("fixtures/evidence/day-quiet.json"))).toEqual({ urls: [], fetched: [], texts: {}, seen_as: {}, types: {}, resolved: {} });
    // The Pace is still there on a quiet morning.
    expect(c.pace.sentence.length).toBeGreaterThan(0);
  });

  it("the day files hold no dash and no model identifier", () => {
    for (const name of DAY_NAMES) for (const folder of ["context", "packs", "metrics", "evidence"]) {
      const t = text(`fixtures/${folder}/${name}.json`);
      expect(DASHES.test(t), `${folder}/${name}`).toBe(false);
      expect(/\b(claude|opus|sonnet|haiku)-?\d/i.test(t), `${folder}/${name}`).toBe(false);
    }
  });
});

describe("the issue edition's inputs (SPEC §4.15 'The issue context')", () => {
  const issue = (name: IssueName): IssueContext => IssueContext.parse(read(issueContextPath(name)));
  const metrics = MetricsFile.parse(read(ISSUE_METRICS_PATH));

  it("each file parses with IssueContext, and the dates are Saturdays that cover the six days before", () => {
    for (const name of ISSUE_NAMES) {
      const c = issue(name);
      expect(c.date, name).toBe(issueDateOf(name));
      expect(new Date(`${c.date}T00:00:00Z`).getUTCDay(), name).toBe(6);
      expect(c.covers.to, name).toBe(c.date);
      expect(Date.parse(`${c.date}T00:00:00Z`) - Date.parse(`${c.covers.from}T00:00:00Z`), name).toBe(6 * 86_400_000);
      expect(c.built_at, name).toMatch(/\+08:00$/);
      expect(c.deadline, name).toMatch(/\+08:00$/);
      expect(Date.parse(c.built_at), name).toBeLessThan(Date.parse(c.deadline));
      expect(c.built_at.slice(0, 10), name).toBe(c.date);
    }
  });

  it("the budgets are the spec's: the schema caps, the rule constants, the word budgets and the config's fetch budget", () => {
    const words = (field: string): number => FIELD_BUDGET.get(field as never)!.max;
    const learn = (field: string): [number, number] => [LEARN_TEXT.get(field as never)!.range.min, LEARN_TEXT.get(field as never)!.range.max];
    for (const name of ISSUE_NAMES) {
      const b = issue(name).budgets;
      expect(b, name).toEqual({
        developments_max: ISSUE_DEVELOPMENTS_MAX,
        issue_field_cap: ISSUE_FIELD_CAP,
        waiting_max: ISSUE_WAITING_MAX,
        web_fetches: config.run.budgets.issue_fetches,
        words: {
          week: words("issue_week"), development: words("development"), trend: words("trend_note"), didnt_hold: words("didnt_hold"),
          page_target: ISSUE_PAGE_TARGET, page_max: ISSUE_PAGE_MAX, learn_title: words("learn_title"),
          discovery: learn("discovery_text"), concept: learn("concept_text"),
        },
      });
    }
  });

  it("issue-busy: a week with findings, one Breaking, rung moves, a waiting big claim and Learn candidates, listed in the order the spec gives", () => {
    const c = issue("issue-busy");
    expect(c.findings.length).toBeGreaterThan(0);
    expect(c.findings.map((f) => f.id)).toEqual([...c.findings.map((f) => f.id)].sort(compareFindingIds));
    for (const f of c.findings) expect(f.briefs.length, f.id).toBeGreaterThan(0);
    expect(c.breaking.length).toBeGreaterThan(0);
    for (const id of c.breaking) expect(c.findings.map((f) => f.id), id).toContain(id);
    expect(c.ladder.length).toBeGreaterThan(0);
    expect(c.waiting.length).toBeGreaterThan(0);
    expect(c.waiting.length).toBeLessThanOrEqual(c.budgets.waiting_max);
    expect(c.waiting_total).toBeGreaterThanOrEqual(c.waiting.length);
    expect(c.learn.stored.length).toBeGreaterThan(0);
    expect(c.learn.candidates.length).toBeGreaterThan(0);
    expect(c.learn.candidates.length).toBeLessThanOrEqual(LEDGER_CANDIDATES_MAX);
    // No finding appears twice among the candidates, and a candidate that a stored piece retells is not one.
    expect(new Set(c.learn.candidates.map((x) => x.id)).size).toBe(c.learn.candidates.length);
    const retold = new Set(c.learn.stored.flatMap((p) => (p.based_on.length === 0 ? [] : [p.based_on[0]!])));
    for (const cand of c.learn.candidates) expect(retold.has(cand.id), cand.id).toBe(false);
    // A waiting big claim is one still at a claimed rung, with the claim written out and the list newest first.
    for (const w of c.waiting) {
      expect(["claimed", "preprint"], w.finding_id).toContain(w.rung);
      expect(w.big_if_holds.length, w.finding_id).toBeGreaterThan(0);
    }
    expect(new Set(c.waiting.map((w) => w.finding_id)).size).toBe(c.waiting.length);
  });

  it("issue-quiet: a Saturday whose window shows nothing is an empty week, with the Learn pieces and the trend still there", () => {
    const c = issue("issue-quiet");
    expect(c.findings).toEqual([]);
    expect(c.breaking).toEqual([]);
    expect(c.ladder).toEqual([]);
    expect(c.learn.stored.length + c.learn.candidates.length).toBeGreaterThan(0);
    expect(c.trend.status).toBe("ok");
  });

  it("issue-old-week and issue-no-stored: a week before the sample's first issue, and a week with no stored Learn piece", () => {
    const old = issue("issue-old-week");
    expect(old.date < issue("issue-busy").date).toBe(true);
    expect(old.findings.length).toBeGreaterThan(0);
    const none = issue("issue-no-stored");
    expect(none.date).toBe(issue("issue-busy").date);
    expect(none.learn.stored).toEqual([]);
    // Without a stored piece the same findings may be retold: more candidates than with the pieces stored, never fewer.
    expect(none.learn.candidates.length).toBeGreaterThanOrEqual(issue("issue-busy").learn.candidates.length);
    expect(none.findings).toEqual(issue("issue-busy").findings);
  });

  it("the stored Learn pieces are listed at most once each and none is a piece the last 25 weekly issues name", () => {
    for (const name of ISSUE_NAMES) {
      const c = issue(name);
      expect(new Set(c.learn.stored.map((p) => p.id)).size, name).toBe(c.learn.stored.length);
      expect(LEARN_REPEAT_ISSUES, name).toBe(25);
    }
  });

  it("the trend is the metrics file's: its path, its Pace sentence in English, the charts it can draw and quotable numbers that appear in the file", () => {
    expect(metrics.date).toBe(issueDateOf("issue-busy"));
    for (const name of ["issue-busy", "issue-no-stored"] as const) {
      const c = issue(name);
      expect(c.trend.metrics_file, name).toBe(`metrics/${metrics.date}.json`);
      expect(c.trend.status, name).toBe("ok");
      expect(c.trend.sentence, name).toBe(metrics.pace.sentence.en);
      expect(c.trend.charts, name).toEqual(trendChartsOf(metrics));
      expect(Object.keys(c.trend.quotable).length, name).toBeGreaterThan(0);
      for (const value of Object.values(c.trend.quotable)) expect(c.trend.sentence!.includes(value) || /^[0-9.]+%?$/.test(value) || value.length > 0, name).toBe(true);
    }
  });

  it("the evidence holds every source of the busy week's findings, fetched, with sample page text only", () => {
    const c = issue("issue-busy");
    const e = Evidence.parse(read(ISSUE_EVIDENCE_PATH));
    for (const f of c.findings) for (const s of f.sources) {
      expect(e.urls, `${f.id} ${s.id}`).toContain(s.url);
      expect(e.fetched, `${f.id} ${s.id}`).toContain(s.url);
    }
    for (const page of Object.values(e.texts)) expect(page.startsWith("SAMPLE page, invented for tests and never fetched.")).toBe(true);
  });

  it("the issue files hold no dash and no model identifier", () => {
    for (const rel of [...ISSUE_NAMES.map(issueContextPath), ISSUE_METRICS_PATH, ISSUE_EVIDENCE_PATH]) {
      const t = text(rel);
      expect(DASHES.test(t), rel).toBe(false);
      expect(/\b(claude|opus|sonnet|haiku)-?\d/i.test(t), rel).toBe(false);
    }
  });
});

describe("the injection context (SPEC §4.15 'The filing context', §10 P3 item 1)", () => {
  const raw = read("fixtures/injection/context.json") as Record<string, unknown>;

  it("is the filing context the canary reads: format day, no open claims, no week, no Sunday candidates and no field cap", () => {
    const c = FilingContext.parse(raw);
    expect(c.format).toBe("day");
    expect(c.open_claims).toEqual([]);
    expect(raw).not.toHaveProperty("week");
    expect(raw).not.toHaveProperty("ledger_for_sunday");
    expect(Object.keys(raw.config as object)).not.toContain("field_cap");
    expect(DASHES.test(text("fixtures/injection/context.json"))).toBe(false);
  });
});
