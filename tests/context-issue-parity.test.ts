// The parity test of the issue context and the issue (SPEC §4.15 "The issue context", §4.16, §8.7): the context's week facts (`ladder`, `waiting`,
// `waiting_total`) and each finding's `field`, `significance`, `rung` and `route` are read by `buildIssueContext()` through `issueWindowFacts()`
// and `routeOf()`, and `applyIssue()` writes the same fields into the stored issue through the same functions. The agent is shown the context and
// the issue is stored from the world, so the two must say the same thing: a run whose context lists a rung change that its stored issue does
// not hold (or the reverse) would pass the draft's checks and then tell the reader something other than what the agent was shown.
//
// Both sides read the busy sample (`fixtures/site-content/`): the context from the fixture builder's world of a Saturday morning (the records as the
// stored world stood on D), the issue from the whole sample world, as publish reads it. The checkers.json entries are the repo's config for both.

import { describe, expect, it } from "vitest";
import { applyIssue, type ApplyIssueInput } from "../lib/apply-issue";
import type { StoredWorld } from "../lib/apply";
import { buildIssueContext, type IssueContextInput } from "../lib/context";
import { DraftIssue } from "../lib/schema/draft-issue";
import type { Issue } from "../lib/schema/issue";
import { issueWorld, type IssueName } from "../fixtures/src/issue-inputs";
import { fixtureConfig } from "../fixtures/src/inputs";
import { loadContent } from "../lib/content";
import { clone, deepFreeze } from "./helpers/stored-world";
import { applyWorldOfFolder } from "./helpers/issue-world";

const config = fixtureConfig();
const SAMPLE = deepFreeze(applyWorldOfFolder("fixtures/site-content"));
const clock = (date: string, hhmm: string): number => Date.parse(`${date}T${hhmm}:00+08:00`);

const issueOf = (w: StoredWorld, id: string): Issue => w.issues!.find((x) => x.id === id)!;

/** The context the morning builds on a fixture Saturday. */
function contextOf(name: IssueName) {
  const w = issueWorld(name);
  const input: IssueContextInput = {
    date: w.date, builtAt: clock(w.date, "03:42"), deadline: clock(w.date, "04:10"), config, findings: w.findings, corrections: w.corrections,
    briefs: w.briefs, issues: w.issues, learn: w.learn, metrics: w.metrics,
  };
  return buildIssueContext(input).context;
}

/** The draft a stored issue's own words make, with the developments `named` (default: the issue's own). */
function draftOf(issue: Issue, over: Record<string, unknown> = {}): DraftIssue {
  return DraftIssue.parse({
    schema_version: 1,
    date: issue.date,
    generated_at: `${issue.date}T03:30:00+08:00`,
    week: issue.week.en,
    developments: issue.developments.map((d) => ({ finding_id: d.finding_id, text: d.text.en })),
    trend: { text: issue.trend.text.en, chart: issue.trend.chart },
    learn: { id: issue.learn, new: null },
    didnt_hold: issue.didnt_hold.map((d) => ({ finding_id: d.finding_id, text: d.text.en })),
    ...over,
  });
}

/** What the stored issue of a date holds when the run replaces it, with the world's corrections that name the issue taken out. */
function appliedOn(date: string, draft: DraftIssue): Issue {
  const stored = issueOf(SAMPLE, date);
  const world: StoredWorld = { ...SAMPLE, corrections: SAMPLE.corrections.filter((c) => c.issue_id !== date) };
  const input: ApplyIssueInput = {
    date, draft, context: { date } as unknown as ApplyIssueInput["context"], world, config, publishedAt: stored.published_at, runId: stored.provenance.run_id,
    codeCommit: stored.provenance.code_commit, snapshots: {}, force: true,
  };
  return applyIssue(input).issue;
}

describe("the issue context and the stored issue agree on the week (SPEC §4.15, §4.16)", () => {
  const date = "2026-10-31";
  const stored = issueOf(SAMPLE, date);
  const context = contextOf("issue-busy");
  const made = appliedOn(date, draftOf(stored));

  it("shows the agent the ladder that the issue stores, move for move", () => {
    expect(context.ladder.length).toBeGreaterThan(0);
    expect(made.ladder).toEqual(context.ladder);
  });

  it("shows the agent the big claims that the issue stores as waiting, in the same order, and how many wait", () => {
    expect(context.waiting.length).toBeGreaterThan(0);
    expect(made.waiting).toEqual(context.waiting.map((w) => w.finding_id));
    expect(made.waiting_total).toBe(context.waiting_total);
  });

  it("shows each finding the issue develops with the field, significance, rung and route that the issue stores for it", () => {
    expect(made.developments.length).toBeGreaterThan(0);
    for (const d of made.developments) {
      const shown = context.findings.find((f) => f.id === d.finding_id);
      expect(shown, `${d.finding_id} is in the context`).toBeDefined();
      expect({ field: shown!.field, significance: shown!.significance, rung: shown!.rung, route: shown!.route }).toEqual({
        field: d.field, significance: d.significance, rung: d.rung, route: d.route,
      });
    }
  });

  it("agrees with the sample's own stored issue too (the fixture world is the sample as it stood on the date)", () => {
    expect(stored.ladder).toEqual(context.ladder);
    expect(stored.waiting).toEqual(context.waiting.map((w) => w.finding_id));
    expect(stored.waiting_total).toBe(context.waiting_total);
  });

  it("agrees whether or not a rung entry has a stored route: an entry written before the routes reads through the config's checkers on both sides", () => {
    // Strip the route of the Checked entry a ladder move rests on, in the world both sides read, and the two readings still give the same move.
    const move = context.ladder.find((m) => m.route !== null);
    expect(move, "the busy Saturday has a ladder move with a route").toBeDefined();
    const world = clone(issueWorld("issue-busy"));
    const full = clone(SAMPLE) as StoredWorld;
    for (const w of [world.findings, full.findings]) {
      const f = w.find((x) => x.id === move!.finding_id)!;
      for (const e of f.rung_history) if (e.recorded === move!.recorded && e.rung === move!.to) delete (e as Record<string, unknown>).route;
    }
    const input: IssueContextInput = {
      date, builtAt: clock(date, "03:42"), deadline: clock(date, "04:10"), config, findings: world.findings, corrections: world.corrections,
      briefs: world.briefs, issues: world.issues, learn: world.learn, metrics: world.metrics,
    };
    const ctx = buildIssueContext(input).context;
    const world2: StoredWorld = { ...full, corrections: full.corrections.filter((c) => c.issue_id !== date) };
    const out = applyIssue({
      date, draft: draftOf(stored), context: { date } as unknown as ApplyIssueInput["context"], world: world2, config, publishedAt: stored.published_at,
      runId: stored.provenance.run_id, codeCommit: stored.provenance.code_commit, snapshots: {}, force: true,
    }).issue;
    expect(out.ladder).toEqual(ctx.ladder);
    expect(out.waiting).toEqual(ctx.waiting.map((w) => w.finding_id));
  });
});

// A Saturday that is already in the past (a dry run with `--date D` over today's `content/`, SPEC §8.2): the stored findings hold what was recorded after D.
// The issue is written from each finding as the record stood on D (`standingOn()`), so the context must show the same rung and route, and no later entry.
describe("a past Saturday read from the whole stored world: the context and the stored issue still agree (SPEC §4.15, §8.7)", () => {
  const date = "2026-10-24";
  const stored = issueOf(SAMPLE, date);
  const content = loadContent("fixtures/site-content", { fresh: true, log: () => {} });
  // The issue of the 24th first published its Learn piece, which a forced replace takes out first, so the rebuilt draft names a stored piece no issue has used.
  const made = appliedOn(date, draftOf(stored, { learn: { id: "sample-what-a-preprint-is-and-why-it-needs-checking", new: null } }));
  const input: IssueContextInput = {
    date, builtAt: clock(date, "03:42"), deadline: clock(date, "04:10"), config, findings: SAMPLE.findings, corrections: SAMPLE.corrections.filter((c) => c.issue_id !== date),
    briefs: SAMPLE.briefs, issues: SAMPLE.issues!, learn: SAMPLE.learn!, metrics: content.metrics.find((m) => m.date === date)!,
  };
  const context = buildIssueContext(input).context;

  it("is a real past-date case: a finding the issue develops has climbed since D", () => {
    const climbed = made.developments.filter((d) => SAMPLE.findings.find((f) => f.id === d.finding_id)!.rung !== d.rung);
    expect(climbed.length).toBeGreaterThan(0);
  });

  it("shows each developed finding with the rung and route that the issue stores for it", () => {
    // The sample's stored issue of the 24th also develops a finding that the window's briefs do not show (the sample was written by hand), so only the findings
    // the context lists are compared: the three that moved since D (a climb to Checked, a confirmation and a fall) are among them.
    const both = made.developments.filter((d) => context.findings.some((f) => f.id === d.finding_id));
    expect(both.map((d) => d.finding_id)).toEqual(expect.arrayContaining(["math-2026-0153", "bio-2026-0154", "soc-2026-0155"]));
    for (const d of both) {
      const shown = context.findings.find((f) => f.id === d.finding_id)!;
      expect({ rung: shown.rung, route: shown.route }, d.finding_id).toEqual({ rung: d.rung, route: d.route });
    }
  });

  it("shows the waiting claims at the rung the facts waited on, and no entry recorded after D anywhere in the findings or the candidates", () => {
    const rungOn = new Map(SAMPLE.findings.map((f) => [f.id, f.rung_history.filter((r) => r.recorded <= date).at(-1)?.rung] as const));
    for (const w of context.waiting) expect(w.rung, w.finding_id).toBe(rungOn.get(w.finding_id));
    for (const f of [...context.findings, ...context.learn.candidates]) {
      expect(f.rung_history.every((r) => r.recorded <= date), f.id).toBe(true);
      expect(f.since_then.every((s) => s.date <= date), f.id).toBe(true);
    }
    for (const f of context.findings) expect(f.rung, f.id).toBe(rungOn.get(f.id));
  });

  it("shows the ladder and the waiting list that the issue stores", () => {
    expect(context.ladder).toEqual(made.ladder);
    expect(context.waiting.map((w) => w.finding_id)).toEqual(made.waiting);
  });
});
