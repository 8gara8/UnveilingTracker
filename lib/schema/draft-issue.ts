// The English agent's Saturday file, `drafts/D.issue.json` (SPEC §4.5, `DraftIssue`), from which `npm run schema:gen` generates
// `routine/schema/draft-issue.schema.json`. R1 built the schema and its type; the Saturday issue pass (SPEC §8.2, A Saturday morning) writes the draft.
//
// Only M fields, English strings only, as draft.ts explains: the draft has no key for the issue's id, `covers`, ladder, waiting
// list or snapshots, which publish fills from the stored records on the date. It has no corrections either: the morning's day
// draft carries any correction of the day, an issue's included. A draft that writes a key for an S field fails SCHEMA
// ("Unknown key"). The rules (word budgets, ISSUE_SECTIONS, LEARN_BASIS, REF_UNKNOWN, NUMBER_SOURCED) are lib/rules', and the
// budgets appear in `.describe()` text for the agent.
//
// `DraftLearn` is a new Learn piece inside the draft; the 2026 catch-up writes its Learn pieces in the same shape (SPEC §4.5, `DraftLearn`).

import { z } from "zod";
import { DraftLearnSource, FindingId, IsoDate, IsoTimestamp, LearnId, LearnKind, TrendChart, words } from "./common";
import { DraftTerm } from "./draft";

/** A Learn piece the agent writes: its id, its terms' ids and its dates are publish's. */
export const DraftLearn = z.strictObject({
  kind: LearnKind,
  title: words("At most 12 words, plain, no hype word"),
  text: words("A discovery 400 to 500 words, a concept 200 to 300; short paragraphs in one string, a blank line between them"),
  based_on: z.array(FindingId).describe("A discovery 1 to 3 finding ids, the first the finding it retells; a concept 0 to 5 examples"),
  sources: z.array(DraftLearnSource).describe("l1 to lN, in order, no gaps: what the text cites beyond the findings it is based on"),
  terms: z.array(DraftTerm).describe("The glossary terms the text uses: a new one with its definition, or an existing one by id"),
});

export const DraftIssueDevelopment = z.strictObject({
  finding_id: FindingId.describe("A finding of the issue context's findings"),
  text: words("2 or 3 sentences, at most 70 words: new words, never the finding's own text"),
});

export const DraftIssueDidntHold = z.strictObject({
  finding_id: FindingId.describe("A finding that fell this week, in the order of the issue context's ladder"),
  text: words("At most 40 words: what fell and who says so"),
});

export const DraftIssueTrend = z.strictObject({
  text: words("At most 120 words; every number is one of the metrics file's quotable values"),
  chart: TrendChart.nullable().describe("The chart the page draws beside the text, or null"),
});

/** The piece the issue names: exactly one of a stored piece and a new one. */
export const DraftIssueLearn = z.strictObject({
  id: LearnId.nullable().describe("The id of a stored piece of the issue context's learn.stored, or null"),
  new: DraftLearn.nullable().describe("A new piece, only when learn.stored is empty; else null"),
}).refine((l) => (l.id === null) !== (l.new === null), { error: "Exactly one of id and new is set: a stored piece, or a new one", path: [] });

export const DraftIssue = z.strictObject({
  schema_version: z.literal(1),
  date: IsoDate.describe("The Saturday, from the issue context"),
  generated_at: IsoTimestamp.describe("When you finished: after the issue context's built_at and before its deadline"),
  week: words("At most 150 words, one paragraph: what moved, and whether it was busy or quiet"),
  developments: z.array(DraftIssueDevelopment).describe("Ranked, most important first; at most 12, at most 3 for each field"),
  trend: DraftIssueTrend,
  learn: DraftIssueLearn,
  didnt_hold: z.array(DraftIssueDidntHold).describe("Exactly one for each ladder move to disputed or retracted, in the ladder's order"),
});

export type DraftLearn = z.infer<typeof DraftLearn>;
export type DraftIssueDevelopment = z.infer<typeof DraftIssueDevelopment>;
export type DraftIssueDidntHold = z.infer<typeof DraftIssueDidntHold>;
export type DraftIssueTrend = z.infer<typeof DraftIssueTrend>;
export type DraftIssueLearn = z.infer<typeof DraftIssueLearn>;
export type DraftIssue = z.infer<typeof DraftIssue>;
