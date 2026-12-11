// The issue edition's inputs (SPEC §4.15 "The issue context", §8.5): the context the Saturday pass of R3 reads, built from the R2 sample world
// (`site-r2.ts`: the busy folder's records as they stood on a Saturday morning), plus the metrics file and the evidence an issue draft is judged against.
//
//   issue-busy       the busy sample's Saturday 2026-10-31: five developments' worth of findings (a Breaking one, a fall to Disputed, a rung change by a
//                    curator's record), the big claims still waiting, one stored Learn piece the 25 earlier issues have not used and its candidates.
//   issue-quiet      the quiet sample's Saturday 2026-11-14, whose window holds no brief or day file: no finding, no Breaking, no rung move, the Pace
//                    sentence and one stored Learn piece (the one no issue has named).
//   issue-old-week   the busy sample's Saturday 2026-10-17, whose week is the seven old-format briefs: the story, items and rung changes of those
//                    briefs count and the Sunday deep dive's finding is not a development.
//   issue-no-stored  issue-busy with no Learn piece stored: `learn.stored` is empty and the candidates are the ones a new piece may retell.
//
// Nothing here calls `lib/context.ts` or `lib/issue-window.ts`: the window's facts, the Learn lists, the trend and the budgets are this file's own
// reading of §4.15 and §4.16, so `tests/context.test.ts` can hold the library to it. The world is read from the sample's own generated files (parsed
// with the schemas), rolled back to the Saturday's morning: a finding is the record `findingAsOf()` gives on that date, a correction, issue or Learn
// piece is kept when dated on or before it (an issue dated on it is not stored yet), and `first_used` after it reads null.
//
// New for this project; no Cyber counterpart.

import { addDays } from "../../lib/dates";
import { byCodeUnit, compareFindingIds } from "../../lib/ids";
import { compareSignificance, filedAs, isBigClaimWaiting, isBriefable, type FilingCorrection } from "../../lib/items";
import { jsonText } from "../../lib/json";
import type { IssueWindowFacts } from "../../lib/issue-window";
import { changeEntry, routeOf } from "../../lib/rungs";
import { Brief, type DayFile } from "../../lib/schema/brief";
import { IssueContext, type IssueFinding, type LearnCandidate, type StoredLearn } from "../../lib/schema/context";
import { Finding } from "../../lib/schema/finding";
import { Issue, type IssueRungMove } from "../../lib/schema/issue";
import { LearnPiece } from "../../lib/schema/learn";
import { MetricsFile } from "../../lib/schema/metrics";
import { CorrectionsFile, Evidence, type Correction } from "../../lib/schema/misc";
import { normalizeUrl } from "../../lib/urls";
import { REMOVED_TEXT, TREND_CHARTS } from "../../lib/vocab";
import type { Output } from "./build";
import { contextConfig, fixtureConfig, metricsFor, toStoredFindingWith } from "./inputs";
import { SAMPLE_RULES_FROM } from "./site";
import { buildR2, r2StoredAsOf } from "./site-r2";

/** The issue edition's context fixtures, in writing order. */
export const ISSUE_NAMES = ["issue-busy", "issue-quiet", "issue-old-week", "issue-no-stored"] as const;
export type IssueName = (typeof ISSUE_NAMES)[number];

interface Plan {
  readonly sample: "busy" | "quiet";
  readonly date: string;
  readonly learn: boolean;
}

const PLANS: Readonly<Record<IssueName, Plan>> = {
  "issue-busy": { sample: "busy", date: "2026-10-31", learn: true },
  "issue-quiet": { sample: "quiet", date: "2026-11-14", learn: true },
  "issue-old-week": { sample: "busy", date: "2026-10-17", learn: true },
  "issue-no-stored": { sample: "busy", date: "2026-10-31", learn: false },
};

/** The date of an issue edition's context. */
export const issueDateOf = (name: IssueName): string => PLANS[name].date;

/** The path of an issue edition's context. */
export const issueContextPath = (name: IssueName): string => `fixtures/context/${name}.json`;
/** The metrics file every issue fixture's draft is judged against: the busy Saturday's. */
export const ISSUE_METRICS_PATH = "fixtures/metrics/issue.json";
/** The evidence of the busy Saturday: the source pages of the findings its context lists. */
export const ISSUE_EVIDENCE_PATH = "fixtures/evidence/issue-busy.json";

/** The minute the context is built and the one the draft is due, Taipei on D: a Saturday run has finished its day file by then. */
const BUILT_AT = "03:42:00";
const DEADLINE = "04:10:00";

// ── The world of a Saturday morning ──────────────────────────────────────────────────────────────

export interface World {
  findings: Finding[];
  corrections: Correction[];
  briefs: Brief[];
  issues: Issue[];
  learn: LearnPiece[];
  metrics: MetricsFile;
}

/** What the window's facts read of a stored world. */
export interface WindowWorld {
  readonly findings: readonly Finding[];
  readonly corrections: readonly Correction[];
  readonly briefs: readonly Brief[];
}

function filesOf(sample: "busy" | "quiet"): Map<string, string> {
  return new Map(buildR2()[sample].outputs.map((o) => [o.path, o.text]));
}

function worldOf(plan: Plan): World {
  const files = filesOf(plan.sample);
  const dir = plan.sample === "busy" ? "fixtures/site-content" : "fixtures/site-quiet";
  const read = <T>(prefix: string, parse: (v: unknown) => T): T[] =>
    [...files].filter(([p]) => p.startsWith(`${dir}/${prefix}/`) && p.endsWith(".json") && p.split("/").length === dir.split("/").length + 2)
      .sort(([a], [b]) => byCodeUnit(a, b)).map(([, t]) => parse(JSON.parse(t)));
  const findings = r2StoredAsOf(plan.sample, plan.date);
  const corrections = CorrectionsFile.parse(JSON.parse(files.get(`${dir}/corrections.json`)!)).corrections.filter((c) => c.date <= plan.date);
  const from = addDays(plan.date, -6);
  const briefs = read("briefs", (v) => Brief.parse(v)).filter((b) => b.date >= from && b.date <= plan.date);
  const issues = read("issues", (v) => Issue.parse(v)).filter((i) => i.date < plan.date);
  const learn = plan.learn
    ? read("learn", (v) => LearnPiece.parse(v)).filter((p) => p.published <= plan.date)
      .map((p) => (p.first_used !== null && p.first_used > plan.date ? { ...p, first_used: null } : p))
    : [];
  const stored = files.get(`${dir}/metrics/${plan.date}.json`);
  const metrics = stored !== undefined
    ? MetricsFile.parse(JSON.parse(stored))
    : metricsFor(plan.date, { findings, corrections }, plan.sample === "busy" ? SAMPLE_RULES_FROM : null);
  return { findings, corrections, briefs, issues, learn, metrics };
}

// ── The window's facts (§4.16) ───────────────────────────────────────────────────────────────────

/**
 * The seven days' facts as this builder reads them: a brief or day file shows a finding by its story or items and names it in `rung_changes`
 * (the old formats' Sunday deep dive does neither); `shownOn` is those dates; the ladder joins each rung change to the finding's own entry for
 * `recorded` and `route`, newest recorded first; `waiting` is the big claims still waiting, newest first published and then id, at most 10; `breaking`
 * is the day files' Breaking ids, oldest first.
 */
function windowFacts(w: WindowWorld, date: string): { ids: string[]; shownOn: Map<string, string[]>; ladder: IssueRungMove[]; waiting: string[]; total: number; breaking: string[] } {
  const byId = new Map(w.findings.map((f) => [f.id, f] as const));
  const checkers = fixtureConfig().checkers.checkers;
  const from = addDays(date, -6);
  const days = w.briefs.filter((b) => b.date >= from && b.date <= date).sort((a, b) => byCodeUnit(a.date, b.date));
  const shownOn = new Map<string, string[]>();
  const show = (id: string, d: string): void => {
    const list = shownOn.get(id) ?? [];
    if (!list.includes(d)) list.push(d);
    shownOn.set(id, list);
  };
  const ladder: IssueRungMove[] = [];
  const breaking: string[] = [];
  for (const b of days) {
    if ("story" in b && b.story !== null) show(b.story.finding_id, b.date);
    for (const item of b.items) show(item.finding_id, b.date);
    for (const c of b.rung_changes) {
      show(c.finding_id, b.date);
      const f = byId.get(c.finding_id);
      const entry = f?.rung_history.find((r) => r.rung === c.to && r.date === c.date);
      ladder.push({
        finding_id: c.finding_id, from: c.from, to: c.to, date: c.date, recorded: entry?.recorded ?? b.date, by: c.by === "script" ? "script" : "agent",
        route: f === undefined || entry === undefined ? null : routeOf(entry, f, w.corrections, checkers),
      });
    }
    const day = b as DayFile;
    if (b.format === "day" && day.breaking !== null) breaking.push(day.breaking);
  }
  ladder.sort((a, b) => byCodeUnit(b.recorded, a.recorded) || compareFindingIds(a.finding_id, b.finding_id) || byCodeUnit(a.date, b.date));
  const waiting = w.findings.filter((f) => isBigClaimWaiting(f))
    .sort((a, b) => byCodeUnit(b.first_published, a.first_published) || compareFindingIds(a.id, b.id));
  return { ids: [...shownOn.keys()].sort(compareFindingIds), shownOn, ladder, waiting: waiting.slice(0, 10).map((f) => f.id), total: waiting.length, breaking };
}

// ── Learn (§4.15) ────────────────────────────────────────────────────────────────────────────────

/** The weekly issues before D, newest first. */
const earlierWeekly = (issues: readonly Issue[], date: string): Issue[] =>
  issues.filter((i) => i.format === "weekly" && i.date < date).sort((a, b) => byCodeUnit(b.date, a.date));

/** A discovery whose first `based_on` finding stands Disputed or Retracted on `date` is not offered (SPEC §4.15 `learn.stored`); a concept card, or a first finding that is not stored, stays. */
function firstFindingFell(w: World, p: LearnPiece, date: string): boolean {
  const first = p.kind === "discovery" ? w.findings.find((f) => f.id === p.based_on[0]) : undefined;
  if (first === undefined) return false;
  const stood = first.rung_history.filter((r) => r.recorded <= date).at(-1)?.rung;
  return stood === "disputed" || stood === "retracted";
}

/** The `learn.stored` list of a stored world on `date`, as this builder reads SPEC §4.15 (`tests/context-issue.test.ts` holds `storedLearn()` to it over a world with fallen findings). */
export function storedLearnOf(w: World, date: string): StoredLearn[] {
  const named = new Set(earlierWeekly(w.issues, date).slice(0, 25).flatMap((i) => (i.learn === null ? [] : [i.learn])));
  return w.learn.filter((p) => !named.has(p.id) && p.title.en !== REMOVED_TEXT.en && !firstFindingFell(w, p, date))
    .sort((a, b) => Number(a.first_used !== null) - Number(b.first_used !== null) || byCodeUnit(a.published, b.published) || byCodeUnit(a.id, b.id))
    .map((p) => ({ id: p.id, kind: p.kind, title: p.title.en, based_on: [...p.based_on], first_used: p.first_used }));
}

/** A finding is news when an entry of its own was recorded, a later fact dated or a source added in D - 6 to D; a catch-up's entries and sources are not. */
function isNews(f: Finding, date: string): boolean {
  const from = addDays(date, -6);
  const within = (d: string): boolean => d >= from && d <= date;
  const catchUpOn = f.rung_history.find((r) => r.by === "catch_up")?.recorded;
  return f.rung_history.some((r) => r.by !== "seed" && r.by !== "catch_up" && within(r.recorded))
    || f.since_then.some((s) => within(s.date))
    || f.sources.some((s) => s.seen_as !== "seed" && !(f.catch_up && s.added === catchUpOn) && within(s.added));
}

function isAnniversaryOf(f: Finding, date: string): boolean {
  for (let k = -3; k <= 3; k++) {
    const day = addDays(date, k);
    if (day.slice(5) === f.first_published.slice(5) && day.slice(0, 4) > f.first_published.slice(0, 4)) return true;
  }
  return false;
}

function candidatesOf(w: World, date: string): LearnCandidate[] {
  const corrections: FilingCorrection[] = w.corrections;
  const byId = new Map(w.findings.map((f) => [f.id, f] as const));
  const covered = new Set<string>();
  for (const issue of earlierWeekly(w.issues, date).slice(0, 6)) {
    const piece = w.learn.find((p) => p.id === issue.learn);
    const first = piece === undefined || piece.kind !== "discovery" ? undefined : byId.get(piece.based_on[0] ?? "");
    if (first !== undefined) covered.add(filedAs(first, corrections, date).field);
  }
  const retold = new Set(w.learn.flatMap((p) => (p.based_on.length === 0 ? [] : [p.based_on[0]!])));
  const youngest = addDays(date, -6);
  const rows: LearnCandidate[] = [];
  for (const f of w.findings) {
    if (!f.history && !(f.first_brief !== null && f.first_brief < youngest)) continue;
    if (retold.has(f.id)) continue;
    const filed = filedAs(f, corrections, date);
    if (!isBriefable(filed)) continue;
    const reasons: LearnCandidate["reasons"] = [];
    if (isNews(f, date)) reasons.push("news");
    if (isAnniversaryOf(f, date)) reasons.push("anniversary");
    if (!covered.has(filed.field)) reasons.push("rotation");
    if (reasons.length > 0) rows.push({ ...toStoredFindingWith(f, corrections, date), reasons });
  }
  const has = (r: LearnCandidate, why: "news" | "anniversary" | "rotation"): number => (r.reasons.includes(why) ? 0 : 1);
  rows.sort((a, b) => has(a, "news") - has(b, "news") || has(a, "anniversary") - has(b, "anniversary") || has(a, "rotation") - has(b, "rotation")
    || compareSignificance(a.significance, b.significance) || byCodeUnit(b.first_published, a.first_published) || compareFindingIds(a.id, b.id));
  return rows.slice(0, 10);
}

// ── The context ──────────────────────────────────────────────────────────────────────────────────

function buildIssueContext(name: IssueName): IssueContext {
  const plan = PLANS[name];
  const w = worldOf(plan);
  const date = plan.date;
  const config = fixtureConfig();
  const checkers = config.checkers.checkers;
  const facts = windowFacts(w, date);
  const byId = new Map(w.findings.map((f) => [f.id, f] as const));
  const findings: IssueFinding[] = facts.ids.flatMap((id) => {
    const f = byId.get(id);
    if (f === undefined) return [];
    return [{
      ...toStoredFindingWith(f, w.corrections, date), rung: f.rung, route: routeOf(changeEntry(f), f, w.corrections, checkers), catch_up: f.catch_up,
      briefs: [...facts.shownOn.get(id)!].sort(byCodeUnit),
    }];
  });
  const shown = new Set(findings.map((f) => f.id));
  const { field_cap: _fieldCap, ...rest } = contextConfig();
  const m = w.metrics;
  return IssueContext.parse({
    date,
    built_at: `${date}T${BUILT_AT}+08:00`,
    deadline: `${date}T${DEADLINE}+08:00`,
    covers: { from: addDays(date, -6), to: date },
    budgets: {
      developments_max: 12, issue_field_cap: 3, waiting_max: 10, web_fetches: config.run.budgets.issue_fetches,
      words: { week: 150, development: 70, trend: 120, didnt_hold: 40, page_target: 1000, page_max: 1500, learn_title: 12, discovery: [400, 500], concept: [200, 300] },
    },
    findings,
    breaking: facts.breaking.filter((id) => shown.has(id)),
    ladder: facts.ladder,
    waiting: facts.waiting.map((id) => {
      const f = byId.get(id)!;
      return { finding_id: id, title: f.title.en, field: filedAs(f, w.corrections, date).field, rung: f.rung, big_if_holds: f.big_if_holds!.en };
    }),
    waiting_total: facts.total,
    trend: {
      metrics_file: `metrics/${date}.json`,
      status: m.status,
      sentence: m.status === "missing" ? null : m.pace.sentence.en,
      quotable: { ...m.pace.quotable },
      charts: TREND_CHARTS.filter((c) => (c === "pace" ? m.status !== "missing" : c === "check_speed" ? m.check_speed !== undefined : c === "counters" ? m.counters.some((r) => r.value !== null) : true)),
    },
    learn: { stored: storedLearnOf(w, date), candidates: candidatesOf(w, date) },
    config: {
      hype_words: rest.hype_words, jargon: rest.jargon, fields: rest.fields, source_kinds: rest.source_kinds, allowlist: rest.allowlist, routes: rest.routes,
    },
  });
}

/** The stored world and the context of an issue edition, for the tests that hold `lib/context.ts` to this builder. */
export function issueWorld(name: IssueName): World & { date: string } {
  return { ...worldOf(PLANS[name]), date: PLANS[name].date };
}

/** The facts of an issue edition's week as this builder reads them (`tests/context.test.ts` compares `issueWindowFacts()` with them). */
export function issueFactsOf(name: IssueName): IssueWindowFacts {
  return issueFactsFromWorld(worldOf(PLANS[name]), PLANS[name].date);
}

/**
 * This builder's reading of a week's facts over any stored world, in the shape of `lib/issue-window.ts`'s `IssueWindowFacts`: the test seam that
 * stands in for `issueWindowFacts()` where a test runs `buildIssueContext()` before the library function is the one to trust, and the second reader
 * the parity test holds it to.
 */
export function issueFactsFromWorld(w: WindowWorld, date: string): IssueWindowFacts {
  const f = windowFacts(w, date);
  return {
    covers: { from: addDays(date, -6), to: date },
    findingIds: f.ids,
    shownOn: Object.fromEntries(f.ids.map((id) => [id, [...f.shownOn.get(id)!].sort(byCodeUnit)])),
    ladder: f.ladder,
    waiting: f.waiting,
    waiting_total: f.total,
    breaking: f.breaking,
  };
}

// ── Metrics and evidence ─────────────────────────────────────────────────────────────────────────

function buildEvidence(): Evidence {
  const context = issueContextOf("issue-busy");
  const urls: string[] = [];
  const fetched: string[] = [];
  const texts: Record<string, string> = {};
  const seenAs: Record<string, "fetched"> = {};
  for (const f of context.findings) {
    f.sources.forEach((s) => {
      const key = normalizeUrl(s.url);
      if (key in texts) return;
      const quotes = f.ai.evidence.filter((e) => e.source_id === s.id).map((e) => e.quote);
      urls.push(s.url);
      fetched.push(s.url);
      texts[key] = ["SAMPLE page, invented for tests and never fetched.", s.title, ...quotes, f.explainer.found].join(" ");
      seenAs[key] = "fetched";
    });
  }
  return Evidence.parse({ urls, fetched, texts, seen_as: seenAs, types: {}, resolved: {} });
}

const memo = new Map<IssueName, IssueContext>();

/** A fresh copy of an issue edition's context (`fixtures/context/<name>.json`). */
export function issueContextOf(name: IssueName): IssueContext {
  let value = memo.get(name);
  if (value === undefined) {
    value = buildIssueContext(name);
    memo.set(name, value);
  }
  return structuredClone(value);
}

/** A fresh copy of the metrics file the issue drafts are judged against (`fixtures/metrics/issue.json`): the busy Saturday's. */
export function issueMetrics(): MetricsFile {
  return structuredClone(worldOf(PLANS["issue-busy"]).metrics);
}

/** A fresh copy of the busy Saturday's evidence (`fixtures/evidence/issue-busy.json`). */
export function issueEvidence(): Evidence {
  return buildEvidence();
}

/** The builder's generator of the issue edition's context, metrics and evidence. */
export function issueOutputs(): Output[] {
  return [
    ...ISSUE_NAMES.map((name) => ({ path: issueContextPath(name), text: jsonText(issueContextOf(name), IssueContext) })),
    { path: ISSUE_METRICS_PATH, text: jsonText(issueMetrics(), MetricsFile) },
    { path: ISSUE_EVIDENCE_PATH, text: jsonText(issueEvidence(), Evidence) },
  ];
}
