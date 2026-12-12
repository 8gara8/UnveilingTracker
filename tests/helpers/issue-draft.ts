// The Saturday issue draft's inputs, built over the busy sample (`fixtures/site-content/`, SPEC §4.16, §8.6) for the tests of `validateIssueDraft()`, the validate
// CLI's `--issue` form and publish's `publishIssue()`. The sample's issue of Saturday 2026-10-31 is the valid draft: its own words, which the stored-record rules
// already passed, are the agent's draft. The context is built here from the stored records with `issueWindowFacts()` (the function the real builder reads too), so the
// draft is judged against the week the issue itself reports. Nothing is written to `fixtures/`: the sample is itself generated, and a generator must not read its
// own output, so these builders live with the tests.
//
// New for this project; Cyber has no issue.

import fs from "node:fs";
import path from "node:path";
import { addDays } from "@/lib/dates";
import type { StoredWorld } from "@/lib/apply";
import { rollbackIssue, standingOn } from "@/lib/apply-issue";
import { trendChartsOf } from "@/lib/context";
import { jsonText } from "@/lib/json";
import { issueWindowFacts } from "@/lib/issue-window";
import { filedAs } from "@/lib/items";
import { routeOf } from "@/lib/rungs";
import type { IssueContext, IssueFinding } from "@/lib/schema/context";
import type { DraftLearn } from "@/lib/schema/draft-issue";
import { DraftIssue } from "@/lib/schema/draft-issue";
import type { Finding } from "@/lib/schema/finding";
import type { Issue } from "@/lib/schema/issue";
import { IssueContext as IssueContextSchema } from "@/lib/schema/context";
import { Brief } from "@/lib/schema/brief";
import { GlossaryFile } from "@/lib/schema/glossary";
import { LearnPiece } from "@/lib/schema/learn";
import { MetricsFile } from "@/lib/schema/metrics";
import { ArchiveIndex, CorrectionsFile, type Evidence } from "@/lib/schema/misc";
import { normalizeUrl } from "@/lib/urls";
import { FIELDS } from "@/lib/vocab";
import { clone, config } from "./stored-world";
import { applyWorldOfFolder } from "./issue-world";

/** The sample's second weekly issue: a Saturday whose week has a Breaking finding, a rung move to Checked and a fall to Disputed. */
export const SATURDAY = "2026-10-31";
/** The Saturday before, whose issue first published its Learn piece. */
export const EARLIER_SATURDAY = "2026-10-24";
/** A stored concept card that no issue has named yet. */
export const UNUSED_PIECE = "sample-what-a-preprint-is-and-why-it-needs-checking";
/** The stored piece the sample's issue of `SATURDAY` names. */
export const NAMED_PIECE = "sample-how-an-ai-predicted-a-malaria-protein-s-shape";

const ROOT = path.resolve(__dirname, "..", "..");

/** The sample's metrics file for `date` (the issue's trend note quotes its `pace.quotable` figures). */
export const sampleMetrics = (date: string = SATURDAY): MetricsFile =>
  MetricsFile.parse(JSON.parse(fs.readFileSync(path.join(ROOT, "fixtures", "site-content", "metrics", `${date}.json`), "utf8")));

/** The busy sample's world, read fresh, with the corrections that name the issue of `SATURDAY` taken out (a forced replace refuses an issue a correction names). */
export function saturdayWorld(): StoredWorld {
  const w = applyWorldOfFolder("fixtures/site-content");
  return { ...w, corrections: w.corrections.filter((c) => c.issue_id !== SATURDAY) };
}

export const issueOfWorld = (w: StoredWorld, id: string = SATURDAY): Issue => w.issues!.find((i) => i.id === id)!;

/** A stored finding in English as the issue context lists it, with the rung and route that put it on its rung on `date` and the days of the week that show it. */
function issueFindingOf(f: Finding, w: StoredWorld, date: string, shownOn: readonly string[]): IssueFinding {
  const filed = filedAs(f, w.corrections, date);
  const e = f.explainer;
  const standing = standingOn(f, date);
  const checkers = config().checkers.checkers;
  return {
    id: f.id,
    title: f.title.en,
    field: filed.field,
    kind: filed.kind,
    significance: filed.significance,
    explainer: {
      found: e.found.en, matters: e.matters.en, ai_helped: e.ai_helped === null ? null : e.ai_helped.en, how_sure: e.how_sure.en,
      background: e.background.en, could_lead: e.could_lead.en,
    },
    ai: clone(filed.ai),
    big_if_holds: f.big_if_holds === null ? null : f.big_if_holds.en,
    released: [...f.artefacts.released],
    rung_history: f.rung_history.map((r) => ({ ...clone(r), route: routeOf(r, f, w.corrections, checkers), note: r.note === null ? null : r.note.en })),
    since_then: f.since_then.map((s) => ({ date: s.date, text: s.text.en, source_ids: [...s.source_ids] })),
    sources: clone(f.sources),
    first_published: f.first_published,
    rung: standing.rung,
    route: routeOf(standing.entry, f, w.corrections, checkers),
    catch_up: f.catch_up,
    briefs: [...shownOn],
  };
}

/** The issue context of Saturday `date` over `w`, as the builder would make it at 03:20 on the morning with a deadline at 04:10 (Asia/Taipei). */
export function issueContextOf(w: StoredWorld, date: string = SATURDAY, over: Partial<IssueContext> = {}): IssueContext {
  const facts = issueWindowFacts(w, date);
  const byId = new Map(w.findings.map((f) => [f.id, f] as const));
  const cfg = config();
  const issue = w.issues?.find((i) => i.id === date);
  const metrics = sampleMetrics(date);
  const stored = (w.learn ?? []).filter((l) => !(w.issues ?? []).some((i) => i.format === "weekly" && i.date < date && i.date >= addDays(date, -175) && i.learn === l.id));
  return IssueContextSchema.parse({
    date,
    built_at: `${date}T03:20:00+08:00`,
    deadline: `${date}T04:10:00+08:00`,
    covers: facts.covers,
    budgets: {
      developments_max: 12, issue_field_cap: 3, waiting_max: 5, web_fetches: 12,
      words: { week: 150, development: 70, trend: 120, didnt_hold: 40, page_target: 1000, page_max: 1500, learn_title: 12, discovery: [400, 500], concept: [200, 300] },
    },
    findings: facts.findingIds.map((id) => issueFindingOf(byId.get(id)!, w, date, facts.shownOn[id]!)),
    breaking: facts.breaking,
    ladder: facts.ladder,
    waiting: facts.waiting.map((id) => {
      const f = byId.get(id)!;
      return { finding_id: id, title: f.title.en, field: f.field, rung: f.rung, big_if_holds: f.big_if_holds?.en ?? "A claim that would matter if it holds." };
    }),
    waiting_total: facts.waiting_total,
    trend: {
      metrics_file: `metrics/${date}.json`, status: "ok", sentence: metrics.pace.sentence.en, quotable: metrics.pace.quotable,
      charts: trendChartsOf(metrics),
    },
    learn: {
      stored: stored.map((l) => ({ id: l.id, kind: l.kind, title: l.title.en, based_on: l.based_on, first_used: l.first_used })),
      candidates: [],
    },
    config: {
      hype_words: cfg.hypeWords.en, jargon: cfg.jargon.words.map((w) => w.en), fields: [...FIELDS].map((id) => ({ id, subfields: [] })) as never,
      source_kinds: [], allowlist: [], routes: [],
    } as never,
    ...over,
  });
}

/** A trend note whose every number is one of the sample metrics' quotable figures (6.7%, 1.1% and 4.9%). */
export const TREND_TEXT =
  "The Pace: 6.7% of papers in leading journals named AI methods in the newest weeks. That is up from 1.1% in 2015 to 2019, and up from 4.9% a year earlier. The line counts only findings at Checked or above.";

/** The sample issue's own words as the agent's draft: it passes `validateIssueDraft()` against `issueContextOf()` with the world's stored records. */
export function validIssueDraft(w: StoredWorld = saturdayWorld(), over: Record<string, unknown> = {}): DraftIssue {
  const issue = issueOfWorld(w);
  return DraftIssue.parse({
    schema_version: 1,
    date: issue.date,
    generated_at: `${issue.date}T04:05:00+08:00`,
    week: issue.week.en,
    developments: issue.developments.map((d) => ({ finding_id: d.finding_id, text: d.text.en })),
    // The sample's own trend note counts weeks and fields, numbers that no quotable figure holds; the agent's note uses figures of `pace.quotable` alone.
    trend: { text: TREND_TEXT, chart: issue.trend.chart },
    learn: { id: issue.learn, new: null },
    didnt_hold: issue.didnt_hold.map((d) => ({ finding_id: d.finding_id, text: d.text.en })),
    ...over,
  });
}

/** A plain run's evidence: every source of the week's findings was seen and fetched, with the stored findings' own quotes as page text. */
export function issueEvidenceOf(w: StoredWorld, context: IssueContext, extraUrls: readonly string[] = []): Evidence {
  const urls = [...new Set([...context.findings.flatMap((f) => f.sources.map((s) => s.url)), ...extraUrls])];
  return {
    urls,
    fetched: urls,
    texts: Object.fromEntries(urls.map((u) => [normalizeUrl(u), `A page of ${u} with no numbers on it.`])),
    seen_as: Object.fromEntries(urls.map((u) => [normalizeUrl(u), "search"])) as never,
    types: {},
    resolved: {},
  };
}

/** `n` short plain sentences in paragraphs of five: a concept card's text of about 10 n words that reads at an easy grade. */
export const conceptText = (n: number): string =>
  Array.from({ length: n }, (_, i) => `Each small step of a careful proof is checked by hand today${i % 2 === 0 ? "" : " too"}.`)
    .reduce((out, line, i) => `${out}${i === 0 ? "" : i % 5 === 0 ? "\n\n" : " "}${line}`, "");

/** A new concept card as the agent would write it: one source, a made-up preprint on a server the allowlist takes. */
export function newConceptCard(over: Partial<DraftLearn> = {}): DraftLearn {
  return {
    kind: "concept",
    title: "What a lab notebook is",
    text: conceptText(20),
    based_on: [],
    sources: [{
      id: "l1", kind: "preprint", title: "A made-up preprint on notebooks", publisher: "arXiv", affiliation: null, url: "https://arxiv.org/abs/2610.88888",
      doi: null, published_at: "2026-10-12",
    }],
    terms: [],
    ...over,
  };
}

/**
 * Writes the busy sample as a content folder that has no issue of `date`: the sample copied to `dest`, with the corrections that name the issue taken out and
 * `rollbackIssue()`'s result written over it (the issue's file and the Learn piece it first published gone, the piece it first used given back its unused state,
 * the glossary and the archive index as they stood before it). This is the tree a Saturday morning finds when the filing is done and the issue is not, and the one a
 * publish of the issue writes back to the sample.
 */
export function writeContentWithoutIssue(dest: string, date: string = SATURDAY): StoredWorld {
  fs.cpSync(path.join(ROOT, "fixtures", "site-content"), dest, { recursive: true });
  const world = saturdayWorld();
  const undone = rollbackIssue(world, date);
  fs.rmSync(path.join(dest, "issues", `${date}.json`), { force: true });
  for (const id of undone.learnDropped) fs.rmSync(path.join(dest, "learn", `${id}.json`), { force: true });
  for (const piece of undone.learnRewritten) fs.writeFileSync(path.join(dest, "learn", `${piece.id}.json`), jsonText(piece, LearnPiece));
  fs.writeFileSync(path.join(dest, "glossary.json"), jsonText({ schema_version: 1, terms: undone.world.glossary }, GlossaryFile));
  fs.writeFileSync(path.join(dest, "corrections.json"), jsonText({ schema_version: 1, corrections: undone.world.corrections }, CorrectionsFile));
  fs.writeFileSync(path.join(dest, "archive-index.json"), jsonText(undone.world.archive, ArchiveIndex));
  // A later day file that lists a correction of the issue would point at nothing: the tree is the one before that correction was made.
  const remaining = new Set(undone.world.corrections.map((c) => c.id));
  for (const b of undone.world.briefs) {
    const kept = b.corrections.filter((c) => remaining.has(c.id));
    if (kept.length !== b.corrections.length) fs.writeFileSync(path.join(dest, "briefs", `${b.date}.json`), jsonText({ ...b, corrections: kept }, Brief));
  }
  return undone.world;
}
