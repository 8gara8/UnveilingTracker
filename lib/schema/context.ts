// The English agent's contexts (SPEC §4.15), which the builders in lib/context.ts build in memory for each attempt and write for the agent to
// read. The validator uses only the copy in memory (or the one the stage keeps in `logs/`), never the file the agent can write. Untrusted
// strings carry the pack's `<untrusted>` wrapper.
//
// From R3 there are two contexts and one legacy shape. `FilingContext` (`drafts/context.json`, `format: "day"`) is the morning's: the
// candidates, the Pace, the last 30 days' findings, the open claims, the rung proposals, the open reports and the budgets, for the day file's
// draft. `IssueContext` (`drafts/issue-context.json`) is the Saturday pass's: the week's findings, the ladder, the big claims waiting, the
// trend figures and the Learn pieces and candidates. `LegacyAgentContext` is the weekday brief's context as built before R3, in the three
// formats; no run builds it any more, but the stored fixtures, `validateDraft()` and the readers of the old shape still parse it, so
// `AgentContext` is the union of it and `FilingContext`, told apart by `format` (`isFilingContext()` narrows).
//
// The agent cannot read `content/` (§9.5), so everything it needs from the stored record is here, in English. Every field, subfield, kind
// and significance is the value `filedAs()` gives on D (§4.10), which the schemas cannot check and the builders' tests do. The Chinese pass
// has its own context, `ZhContext` (draft-zh.ts).
//
// Shape only, as common.ts explains: which candidates a Sunday keeps and in what order, which reports the agent sees (§8.9), which proposals
// the rung watch makes (§5.8), which claims are open and which Learn pieces are candidates are the builders' logic, tested in
// `tests/context.test.ts`; the rules that read a context are in lib/rules. What a context says about itself is checked here: a legacy
// context's format is its date's, only a Monday has a week, only a Sunday has candidates, and a report's text is its finding's; an issue
// context's window is the seven days up to its Saturday. The config values (§4.11) a context copies are shown only as they are used
// (`budgets` and `config`); §4.15 names them without fixing the shape, so each key is the simplest object that carries what the agent and
// the rules read.
//
// Cyber's lib/schema/context.ts at the fork commit 3ced1fb, adapted: its metrics, regions preview, watch windows,
// recent items, yesterday, claims and tier config give way to this project's Pace values, recent findings, Sunday
// candidates, week, rung proposals, reports and config; `corrections.flagged` and the `pack` block are Cyber's in
// shape, `standing_stories` is Cyber's with this project's `{ id, finding_ids, rule }`; the candidate is the pack's
// (pack.ts) with its text wrapped. The filing and issue contexts are new in R3.

import { z } from "zod";
import { addDays, weekday } from "../dates";
import { formatForWeekday } from "../vocab";
import {
  AiInfo, Artefacts, BriefFormat, ConfigId, Count, FieldId, FindingId, FindingKind, FindingSource, IsoDate, IsoTimestamp, LearnId, LearnKind,
  MetricPath, ReportId, ReportKind, Rung, RungEntry, RungRoute, Significance, SourceKind, SubfieldId, TrendChart, realDates,
} from "./common";
import { FieldCounts, RungChange, WhyToday } from "./brief";
import { SinceThen } from "./finding";
import { IssueRungMove } from "./issue";
import { FlaggedRecord } from "./misc";
import { Candidate, TimeWindow } from "./pack";

/** A Sunday's context holds at most this many candidates for the deep dive (§4.15). */
export const LEDGER_CANDIDATES_MAX = 10;

const Text = z.string().min(1);

// ── Budgets and the Pace ─────────────────────────────────────────────────────────────────────────

/** The limits of `run.json`'s `budgets` that the agent and the rules read (§4.11), under their `run.json` names. */
export const ContextBudgets = z.strictObject({
  web_fetches: Count.describe("The most pages you may fetch"),
  findings_max: Count.describe("Story plus items, at most"),
  typical_findings: z.tuple([Count, Count]).refine(([lo, hi]) => lo <= hi, { error: "typical_findings is [from, to] with from <= to" })
    .describe("A normal day's story plus items, from and to"),
  deep_read_max: Count.describe("The candidates marked deep_read, at most"),
  words_target: Count,
  words_max: Count,
  reading_grade_soft: z.number().min(0),
  reading_grade_max: z.number().min(0),
});

/**
 * A pack candidate as the agent sees it: its title, abstract, journal (when it has one) and each article type carry the `<untrusted>`
 * wrapper, so the pack's character cap does not apply (SPEC §4.15, §4.14).
 */
export const ContextCandidate = Candidate.extend({
  title: Text.describe("Untrusted, wrapped"),
  abstract: z.string().describe("Untrusted, wrapped"),
  journal: z.string().min(1).nullable().describe("Untrusted, wrapped"),
  types: z.array(z.string().min(1).describe("Untrusted, wrapped")).describe("The article types its feed gives (§4.11), each wrapped; [] for a feed that gives none"),
});

/** The Pace line and the figures prose may quote, from the day's metrics (§5.2). */
export const ContextPace = z.strictObject({
  sentence: Text.describe("The Pace sentence in English, verbatim: never rewrite it"),
  quotable: z.record(MetricPath, Text).describe("The only metric numbers prose may use, by path; quote them verbatim"),
});

// ── Stored findings ──────────────────────────────────────────────────────────────────────────────

/**
 * A finding in the last 30 days, as filed on D (§4.15). From R1 it also carries what it stands on (SPEC §4.3 "RungEntry.route", "Copies"): `route` is
 * `routeOf()` of the entry that put it on its rung (null on a rung with no route), `big_if_holds` its English sentence or null, and `artefacts` hold
 * its `released` URLs, so the agent sees whether it is Open and which claims wait for a check.
 */
export const RecentFinding = z.strictObject({
  id: FindingId,
  title: Text,
  field: FieldId,
  rung: Rung,
  route: RungRoute.nullable().describe("The route of the entry that put the finding on its rung, as routeOf() reads it; null on a rung with no route"),
  significance: Significance,
  big_if_holds: Text.nullable().describe("What would settle a big claim, in English, or null"),
  artefacts: Artefacts,
});

const StoredExplainer = z.strictObject({
  found: Text,
  matters: Text,
  ai_helped: Text.nullable(),
  how_sure: Text,
  background: Text,
  could_lead: Text,
});

/**
 * One rung entry of a stored finding as the context shows it: the stored entry with its `route` always present, as `routeOf()` reads it
 * (a stored route, else `legacyRoute()`), so an entry recorded before R1 shows the route the old rules gave it (SPEC §4.15).
 */
export const ContextRungEntry = RungEntry.extend({
  route: RungRoute.nullable(),
  note: Text.nullable(),
});

/**
 * A stored finding's record in English (§4.15): what a Sunday candidate and an open or upheld report carry, since the agent
 * cannot read `content/`. Its field, kind and significance are as `filedAs()` files it on D. `ai` is here beyond §4.15's
 * list because a report of kind `rung` is about the rung or the AI role, and a deep dive explains the AI part. From R1 it carries
 * each rung entry's route and checks, each source's affiliation (a post's person's institution), the `released` URLs and `big_if_holds`.
 */
export const StoredFinding = z.strictObject({
  id: FindingId,
  title: Text,
  field: FieldId,
  kind: FindingKind,
  significance: Significance,
  explainer: StoredExplainer,
  ai: AiInfo,
  big_if_holds: Text.nullable().describe("What would settle a big claim, in English, or null"),
  released: z.array(z.string().min(1)).describe("The https URLs of the team's own released code, data or model weights (artefacts.released)"),
  rung_history: z.array(ContextRungEntry).min(1, { error: "A finding has at least one rung entry" }),
  since_then: z.array(SinceThen.extend({ text: Text })),
  sources: z.array(FindingSource),
  first_published: IsoDate,
});

/** A Sunday candidate for the deep dive: a stored finding and the reasons it is a candidate (§4.15). */
export const LedgerCandidate = StoredFinding.extend({
  reasons: z.array(WhyToday).min(1, { error: "A candidate has at least one reason" })
    .refine((a) => new Set(a).size === a.length, { error: "reasons must not repeat" })
    .describe("news, anniversary or rotation: the deep dive's why_today is one of them"),
});

/** An open report, or one JL upheld that has no correction yet, with the finding's stored text (§8.9). */
export const ContextReport = z.strictObject({
  id: ReportId,
  status: z.enum(["open", "upheld"]),
  finding_id: FindingId,
  kind: ReportKind,
  evidence_url: z.string().min(1).max(500).nullable().describe("A primary link the reader gave, normalised, or null; fetch it if you need it"),
  finding: StoredFinding,
}).superRefine((r, ctx) => {
  if (r.finding.id !== r.finding_id) {
    ctx.addIssue({ code: "custom", message: "finding is the report's finding", path: ["finding", "id"] });
  }
});

// ── The week ─────────────────────────────────────────────────────────────────────────────────────

/** A finding in the story or items of the seven editions D - 7 to D - 1, each counted once, as filed on D (§4.5). */
export const WeekFinding = z.strictObject({
  id: FindingId,
  title: Text,
  field: FieldId,
  kind: FindingKind,
  significance: Significance,
  rung: Rung,
});

/**
 * A Monday's week (§4.5, §4.15). Its falls are the rung changes to disputed or retracted, and its setbacks are the findings
 * filed as setbacks that were first briefed in those seven days. The big picture's cap is the long one with 3 or more
 * findings and the short one with fewer.
 */
export const WeekContext = z.strictObject({
  findings: z.array(WeekFinding),
  rung_changes: z.array(RungChange).describe("The seven editions' rung changes; those to disputed or retracted are the week's falls"),
  setbacks: z.array(FindingId).describe("The week's findings filed as setbacks"),
  field_counts: FieldCounts,
});

// ── Proposals, standing stories and the config ───────────────────────────────────────────────────

/**
 * What a rung-watch check found that no script change settles (§5.8): the agent decides, and cites a source. The array's order is the
 * order proposals are sorted in (`PROPOSAL_ORDER`), so a kind is added where it belongs, not at the end.
 */
export const PROPOSAL_KINDS = [
  "retraction", "expression_of_concern", "journal_version", "proof_accepted", "curator_record", "rerun_candidate",
  "correction", "trial_change", "source_missing", "source_changed",
] as const;
export const ProposalKind = z.enum(PROPOSAL_KINDS);
/** The kinds in the order the rung watch sorts its proposals by (§5.8): the array's own order, one home for scripts/recheck.ts and the context. */
export const PROPOSAL_ORDER: readonly ProposalKind[] = PROPOSAL_KINDS;

export const RungProposal = z.strictObject({
  finding_id: FindingId,
  kind: ProposalKind,
  to: Rung.nullable().describe("The rung the record would move the finding to, or null when it shows none"),
  date: IsoDate.nullable().describe("The notice's, paper's or record's own date, or null when it has no full date"),
  url: Text.max(2000).nullable().describe("The notice, paper, record or page that shows it, to fetch and cite, or null when there is none"),
  note: Text.max(300).describe("A fixed template saying what was found and why the script left it to you, never raw text from the record"),
});

/** A long-running story that returns only on new facts (`config/standing-stories.json`, §4.11). */
export const ContextStory = z.strictObject({
  id: ConfigId,
  finding_ids: z.array(FindingId),
  rule: Text,
});

export const ContextField = z.strictObject({
  id: FieldId,
  subfields: z.array(z.strictObject({ id: SubfieldId, name: Text })).describe("The ids a finding's subfield may take under this field, with their names"),
});

export const ContextSourceKind = z.strictObject({
  id: SourceKind,
  label: Text,
  means: Text,
});

/** A publisher, resolver or registry whose pages pass `isPrimary()` for these source kinds (`config/source-tiers.json`). */
export const ContextPublisher = z.strictObject({
  id: ConfigId,
  name: Text,
  hosts: z.array(Text).min(1, { error: "A publisher has at least one host" }),
  kinds: z.array(SourceKind).min(1, { error: "A publisher has at least one source kind" }),
});

/**
 * One row of the route table the agent follows (SPEC §4.12 "RUNG_EVIDENCE's routes and needs", §4.15): the routes a rung may carry, the source kinds a
 * route takes and what it needs, in words. Rows of one rung and route with different needs are separate rows (Applied's two). The validator
 * reads `RUNG_EVIDENCE` (lib/rungs.ts), which this table is built from.
 */
export const ContextRoute = z.strictObject({
  rung: Rung,
  route: RungRoute.nullable().describe("The route an entry at this rung names; null on a rung with no route"),
  kinds: z.array(SourceKind).min(1, { error: "A route takes at least one source kind" }),
  needs: z.array(Text).describe("What the route needs besides the kind, in words; [] when it needs nothing more"),
});

/** The config the rules read and the agent follows (§4.15). */
export const ContextConfig = z.strictObject({
  hype_words: z.array(Text).describe("English words that may not appear (HYPE_WORDS)"),
  jargon: z.array(Text).describe("Technical words that must be defined where a finding uses them (TERM_DEFINED)"),
  field_cap: Count.describe("An informational copy of FIELD_CAP, the most findings of one field in story and items; the rule reads its own constant, not this value"),
  fields: z.array(ContextField),
  source_kinds: z.array(ContextSourceKind),
  allowlist: z.array(ContextPublisher).describe("A summary of the primary-source allowlist: where a source of each kind may be"),
  routes: z.array(ContextRoute).describe("The route table: for each rung and route the source kinds it takes and what it needs, so you pick a route the validator takes"),
});

/** The pack's paths and state: Cyber's block. */
export const ContextPack = z.strictObject({
  md: Text.describe("Path"),
  json: Text.describe("Path"),
  degraded: z.boolean(),
  failed_feeds: z.array(ConfigId),
});

// ── The context ──────────────────────────────────────────────────────────────────────────────────

// ── The filing context's one more block: stored findings the agent may look at for a second route ──

/**
 * One stored finding whose big claim waits, or whose rung a second route could lift, as the filing context lists it (SPEC §4.15 "FilingContext"):
 * enough for the agent to fetch the open claim's own record and file it as an update. Every field is the value `filedAs()` gives on D.
 */
export const OpenClaim = z.strictObject({
  id: FindingId,
  title: Text,
  field: FieldId,
  kind: FindingKind,
  significance: Significance,
  rung: Rung,
  big_if_holds: Text.nullable().describe("What would settle a big claim, in English, or null"),
  first_published: IsoDate,
  ai: AiInfo,
  artefacts: Artefacts.pick({ doi: true, arxiv: true, lean: true, released: true }),
  open: z.boolean().describe("The derived Open mark, as isOpen() reads it"),
  sources: z.array(z.strictObject({ kind: SourceKind, publisher: Text, url: Text })),
});

/** The config a filing context copies: every key of `ContextConfig` except `field_cap`, since a day has no per-field cap (SPEC §4.15). */
export const FilingConfig = ContextConfig.omit({ field_cap: true });

// ── The context ──────────────────────────────────────────────────────────────────────────────────

/** The schemas both contexts hold under the same key, in one place so the two shapes cannot drift apart; each context lists its keys in its own order. */
const shared = {
  date: IsoDate.describe("Taipei edition date"),
  window: TimeWindow.describe("As the pack's"),
  deadline: IsoTimestamp.describe("By which the draft must be written"),
  candidates: z.array(ContextCandidate).describe("Ranked; the best have deep_read true"),
  recent_findings: z.array(RecentFinding).describe("The last 30 days, as filed on D"),
  corrections: z.strictObject({
    flagged: z.array(FlaggedRecord).describe("From the safety check of stored records (§8.9): write a removed correction on each"),
  }),
};

const uniqueCandidates = (c: { candidates: readonly { id: string }[] }, ctx: z.RefinementCtx): void => {
  c.candidates.forEach((cand, i) => {
    if (c.candidates.findIndex((o) => o.id === cand.id) !== i) {
      ctx.addIssue({ code: "custom", message: `Candidate ${cand.id} appears twice`, path: ["candidates", i, "id"] });
    }
  });
};

/**
 * The context a weekday brief's run built, `drafts/context.json` before R3 (§4.15): its `format` is its date's weekday format, only a Monday has a
 * week and only a Sunday has candidates. R3's runs build a `FilingContext` instead; this shape stays so a stored or fixture context of the old formats
 * still reads, and `validateDraft()` still judges a weekday draft against it (SPEC §8.6).
 */
export const LegacyAgentContext = z.strictObject({
  date: shared.date,
  format: BriefFormat,
  window: shared.window,
  deadline: shared.deadline,
  budgets: ContextBudgets,
  candidates: shared.candidates,
  pace: ContextPace,
  recent_findings: shared.recent_findings,
  ledger_for_sunday: z.array(LedgerCandidate).max(LEDGER_CANDIDATES_MAX, { error: `At most ${LEDGER_CANDIDATES_MAX} candidates` })
    .describe("Sundays only: the candidates for the deep dive, ranked; [] on any other day"),
  week: WeekContext.nullable().describe("Mondays only: the seven editions' findings, rung changes, setbacks and field counts; null on any other day"),
  rung_proposals: z.array(RungProposal),
  corrections: shared.corrections,
  reports: z.array(ContextReport),
  standing_stories: z.array(ContextStory),
  pack: ContextPack,
  config: ContextConfig,
}).superRefine((c, ctx) => {
  if (realDates(c.date)) {
    const format = formatForWeekday(weekday(c.date));
    if (c.format !== format) ctx.addIssue({ code: "custom", message: `The format of ${c.date} is ${format}`, path: ["format"] });
  }
  if ((c.week !== null) !== (c.format === "monday_review")) {
    ctx.addIssue({
      code: "custom",
      message: c.format === "monday_review" ? "A Monday's context has its week" : "Only a Monday's context has a week",
      path: ["week"],
    });
  }
  if (c.ledger_for_sunday.length > 0 && c.format !== "sunday_deep_dive") {
    ctx.addIssue({ code: "custom", message: "Only a Sunday's context has deep dive candidates", path: ["ledger_for_sunday"] });
  }
  uniqueCandidates(c, ctx);
});

/**
 * The context of a run from R3 on (SPEC §4.15 "FilingContext"): the same file `drafts/context.json`, `format` always `day` whatever the weekday, so
 * it has no `week`, no Sunday candidates and no per-field cap, and it adds `open_claims`: the stored findings whose big claim waits, for the agent to
 * look at for a second route. The builder trims `open_claims` to `budgets.open_claims_max`; the schema holds the shape only.
 */
export const FilingContext = z.strictObject({
  date: shared.date,
  format: z.literal("day"),
  window: shared.window,
  deadline: shared.deadline,
  budgets: ContextBudgets,
  candidates: shared.candidates,
  pace: ContextPace,
  recent_findings: shared.recent_findings,
  open_claims: z.array(OpenClaim).describe("The stored findings whose big claim waits or whose rung a second route could lift, waiting claims first; at most budgets.open_claims_max"),
  rung_proposals: z.array(RungProposal),
  corrections: shared.corrections,
  reports: z.array(ContextReport),
  standing_stories: z.array(ContextStory),
  pack: ContextPack,
  config: FilingConfig,
}).superRefine((c, ctx) => {
  uniqueCandidates(c, ctx);
  c.open_claims.forEach((claim, i) => {
    if (c.open_claims.findIndex((o) => o.id === claim.id) !== i) {
      ctx.addIssue({ code: "custom", message: `Open claim ${claim.id} appears twice`, path: ["open_claims", i, "id"] });
    }
  });
});

/** `drafts/context.json`: a `FilingContext` for a run from R3 on, a `LegacyAgentContext` for the weekday formats before it, told apart by `format` (SPEC §4.15). */
export const AgentContext = z.discriminatedUnion("format", [LegacyAgentContext, FilingContext]);

/** Narrows an `AgentContext` to the filing context of R3's runs: true exactly when its `format` is `day`. */
export function isFilingContext(c: AgentContext): c is FilingContext {
  return c.format === "day";
}

// ── The issue's context ──────────────────────────────────────────────────────────────────────────

/**
 * A finding of the issue's window as the issue context shows it (SPEC §4.15 "IssueContext"): the stored finding's English record with its rung and the
 * route that put it there, whether it came from the 2026 catch-up, and the dates of the briefs or day files of the window that show or name it. The
 * record carries its `released` URLs but no subfield.
 */
export const IssueFinding = StoredFinding.extend({
  rung: Rung,
  route: RungRoute.nullable().describe("The route of the entry that put the finding on its rung, as routeOf() reads it; null on a rung with no route"),
  catch_up: z.boolean().describe("Whether the finding is one of the 2026 catch-up's, written in a batch and not in a day's run"),
  briefs: z.array(IsoDate).min(1, { error: "A finding of the window is shown by at least one day" })
    .describe("The dates of the briefs or day files of the window that show or name it"),
});

/** A stored Learn piece as the issue context lists it: enough for the agent to pick one to link and to see when it was last used (SPEC §4.15). */
export const StoredLearn = z.strictObject({
  id: LearnId,
  kind: LearnKind,
  title: Text,
  based_on: z.array(FindingId),
  first_used: IsoDate.nullable().describe("The date of the issue that first named it, or null while no issue has"),
});

/** A stored finding a new Learn piece may be written about, with the reasons it is a candidate: the Sunday candidate's shape (SPEC §4.15). */
export const LearnCandidate = LedgerCandidate;

/**
 * The issue's context, `drafts/issue-context.json` (SPEC §4.15 "IssueContext"), built on a Saturday for the second agent pass: the week's findings, its
 * Breaking items, its rung moves, the big claims still waiting, the trend's figures and the Learn pieces and candidates. The budgets are counts the
 * builder copies from the rules' constants, so this schema imports no rule: a test of the builder pins the equality.
 */
export const IssueContext = z.strictObject({
  date: IsoDate.describe("The Saturday the issue is written on"),
  built_at: IsoTimestamp,
  deadline: IsoTimestamp.describe("By which the issue draft must be written"),
  covers: z.strictObject({ from: IsoDate, to: IsoDate }).describe("The run dates the issue covers, the date minus 6 to the date: the news of Saturday to Friday"),
  budgets: z.strictObject({
    developments_max: Count,
    issue_field_cap: Count,
    waiting_max: Count,
    web_fetches: Count,
    words: z.strictObject({
      week: Count, development: Count, trend: Count, didnt_hold: Count, page_target: Count, page_max: Count, learn_title: Count,
      discovery: z.tuple([Count, Count]), concept: z.tuple([Count, Count]),
    }),
  }),
  findings: z.array(IssueFinding).describe("The findings first filed or moved on a rung in the window, each with the days that show it"),
  breaking: z.array(FindingId).describe("The window's Breaking findings: a subset of `findings`"),
  ladder: z.array(IssueRungMove).describe("The window's rung changes, newest recorded first"),
  waiting: z.array(z.strictObject({ finding_id: FindingId, title: Text, field: FieldId, rung: Rung, big_if_holds: Text }))
    .describe("The big claims still waiting, at most budgets.waiting_max"),
  waiting_total: Count.describe("How many big claims wait in all; at least the length of `waiting`"),
  trend: z.strictObject({
    metrics_file: Text.describe("The metrics file the issue's trend is held to"),
    status: z.enum(["ok", "stale", "missing"]),
    sentence: Text.nullable().describe("The Pace sentence in English, verbatim, or null when the Pace is missing"),
    quotable: z.record(Text, Text).describe("The only metric numbers prose may use, by path"),
    charts: z.array(TrendChart).describe("The charts the trend page may draw beside its text"),
  }),
  learn: z.strictObject({
    stored: z.array(StoredLearn),
    candidates: z.array(LearnCandidate).max(LEDGER_CANDIDATES_MAX, { error: `At most ${LEDGER_CANDIDATES_MAX} candidates` }),
  }),
  config: FilingConfig.pick({ hype_words: true, jargon: true, fields: true, source_kinds: true, allowlist: true, routes: true }),
}).superRefine((c, ctx) => {
  if (realDates(c.date, c.covers.from, c.covers.to)) {
    if (c.covers.to !== c.date) ctx.addIssue({ code: "custom", message: "The window ends on the issue's date", path: ["covers", "to"] });
    if (c.covers.from !== addDays(c.date, -6)) ctx.addIssue({ code: "custom", message: "The window is the seven days up to the issue's date", path: ["covers", "from"] });
  }
  const ids = new Set(c.findings.map((f) => f.id));
  if (ids.size !== c.findings.length) ctx.addIssue({ code: "custom", message: "A finding appears twice", path: ["findings"] });
  c.breaking.forEach((id, i) => {
    if (!ids.has(id)) ctx.addIssue({ code: "custom", message: `Breaking finding ${id} is not one of the window's findings`, path: ["breaking", i] });
  });
  if (c.waiting.length > c.waiting_total) ctx.addIssue({ code: "custom", message: "waiting_total is at least the number of waiting claims", path: ["waiting_total"] });
});

export type ContextBudgets = z.infer<typeof ContextBudgets>;
export type ContextCandidate = z.infer<typeof ContextCandidate>;
export type ContextPace = z.infer<typeof ContextPace>;
export type RecentFinding = z.infer<typeof RecentFinding>;
export type StoredFinding = z.infer<typeof StoredFinding>;
export type LedgerCandidate = z.infer<typeof LedgerCandidate>;
export type ContextReport = z.infer<typeof ContextReport>;
export type WeekFinding = z.infer<typeof WeekFinding>;
export type WeekContext = z.infer<typeof WeekContext>;
export type ProposalKind = z.infer<typeof ProposalKind>;
export type RungProposal = z.infer<typeof RungProposal>;
export type ContextStory = z.infer<typeof ContextStory>;
export type ContextField = z.infer<typeof ContextField>;
export type ContextSourceKind = z.infer<typeof ContextSourceKind>;
export type ContextPublisher = z.infer<typeof ContextPublisher>;
export type ContextRoute = z.infer<typeof ContextRoute>;
export type ContextRungEntry = z.infer<typeof ContextRungEntry>;
export type ContextConfig = z.infer<typeof ContextConfig>;
export type ContextPack = z.infer<typeof ContextPack>;
export type OpenClaim = z.infer<typeof OpenClaim>;
export type FilingConfig = z.infer<typeof FilingConfig>;
export type LegacyAgentContext = z.infer<typeof LegacyAgentContext>;
export type FilingContext = z.infer<typeof FilingContext>;
export type AgentContext = z.infer<typeof AgentContext>;
export type IssueFinding = z.infer<typeof IssueFinding>;
export type StoredLearn = z.infer<typeof StoredLearn>;
export type LearnCandidate = z.infer<typeof LearnCandidate>;
export type IssueContext = z.infer<typeof IssueContext>;
