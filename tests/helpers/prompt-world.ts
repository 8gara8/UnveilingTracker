// Contexts for the prompt, agent and fake-agent tests of the filing and issue passes (SPEC §4.15, §8.5, §11): a filing context ("format":
// "day") derived from one of the legacy contexts the older tests build, and the smallest valid issue context. Built here, in code, so a
// test of a prompt's variables needs no fixture file; the generated fixtures (`fixtures/context/day*.json`, `issue-*.json`) are the context
// builders' own and are read by their tests. Nothing here is a claim about a real finding: every record is invented.
import { FilingContext, IssueContext, LegacyAgentContext, type OpenClaim } from "../../lib/schema/context";
import { DraftDay } from "../../lib/schema/draft";
import { weekdayContext } from "./rule-world";

/** An invented open claim: a waiting preprint with a big claim, from one source of kind preprint. */
export function openClaim(id = "math-2026-0002", over: Partial<OpenClaim> = {}): OpenClaim {
  return {
    id,
    title: "A made-up proof",
    field: "mathematics",
    kind: "result",
    significance: "notable",
    rung: "preprint",
    big_if_holds: "A referee's report or an independent rerun of the released code would settle it.",
    first_published: "2026-10-02",
    ai: {
      role: "ai_solved",
      confidence: "claimed",
      systems: [{ name: "Example Prover", maker: "Example Lab" }],
      evidence: [{ source_id: "s1", quote: "The system found the proof.", from_claimant: true }],
    },
    artefacts: { doi: [], arxiv: ["2610.00001"], lean: [], released: [] },
    open: false,
    sources: [{ kind: "preprint", publisher: "arXiv", url: "https://example.org/preprint/1" }],
    ...over,
  };
}

/**
 * The filing context of a run from R3 on (`format: "day"`) built from a legacy context: the same window, deadline, budgets, candidates, Pace,
 * records and config, without `ledger_for_sunday`, `week` or `config.field_cap`, and with `open_claims`. Any weekday's legacy context
 * gives a valid one, since the day format does not depend on the weekday.
 */
export function dayContextFrom(legacy: LegacyAgentContext = weekdayContext(), openClaims: readonly OpenClaim[] = [openClaim()]): FilingContext {
  const { ledger_for_sunday: _sunday, week: _week, config, format: _format, ...rest } = structuredClone(legacy);
  const { field_cap: _cap, ...filingConfig } = config;
  return FilingContext.parse({ ...rest, format: "day", open_claims: structuredClone([...openClaims]), config: filingConfig });
}

/**
 * The day file's draft (`schema_version` 2, SPEC §4.5) derived from one of the legacy valid drafts: the story, when there is one, joins the items as their
 * first, and the keys of the reader-facing prose (`lead`, `story`, `ideas`, `also`, `deep_dive`, `review`) are gone. It is a valid
 * `DraftDay` for the prompt tests, which judge its keys and times and no rule; the generated day drafts are the fixture builders' own.
 */
export function dayDraftFrom(legacy: Record<string, unknown>): DraftDay {
  const { lead: _lead, story, ideas: _ideas, also: _also, deep_dive: _deep, review: _review, items, ...rest } = structuredClone(legacy);
  return DraftDay.parse({ ...rest, schema_version: 2, items: story === null ? items : [story, ...(items as unknown[])] });
}

/** The Saturday the issue helpers use, 2026-11-28, and the Friday before it. */
export const SATURDAY = "2026-11-28";

/**
 * The smallest valid issue context for a Saturday: a quiet week (no finding, no Breaking item, no fall, nothing waiting), a trend with one
 * quotable figure and no chart, and nothing stored or proposed for Learn. `deadline` is the time `DEADLINE_LOCAL` prints.
 */
export function issueContextMin(over: Record<string, unknown> = {}): IssueContext {
  const config = weekdayContext().config;
  return IssueContext.parse({
    date: SATURDAY,
    built_at: "2026-11-28T03:50:00+08:00",
    deadline: "2026-11-28T04:05:00+08:00",
    covers: { from: "2026-11-22", to: SATURDAY },
    budgets: {
      developments_max: 12, issue_field_cap: 3, waiting_max: 10, web_fetches: 15,
      words: { week: 150, development: 70, trend: 120, didnt_hold: 40, page_target: 1000, page_max: 1500, learn_title: 12, discovery: [400, 500], concept: [200, 300] },
    },
    findings: [],
    breaking: [],
    ladder: [],
    waiting: [],
    waiting_total: 0,
    trend: { metrics_file: `metrics/${SATURDAY}.json`, status: "ok", sentence: "A made-up Pace sentence.", quotable: { "pace.share": "4.3%" }, charts: [] },
    learn: { stored: [], candidates: [] },
    config: {
      hype_words: config.hype_words, jargon: config.jargon, fields: config.fields, source_kinds: config.source_kinds, allowlist: config.allowlist, routes: config.routes,
    },
    ...over,
  });
}
