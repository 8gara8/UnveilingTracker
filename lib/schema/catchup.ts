// STAND-IN (package CW2): the 2026 catch-up's own file forms (SPEC §12.7 "Writing each kept item"), English only. Package CW1 owns
// this file in `catchup-2026`; this copy is a faithful transcription of the spec's interfaces so that `scripts/catchup.ts` and its
// tests can run in a worktree that does not hold CW1's work. When the two merge, CW1's file wins and this one is dropped: the names
// exported here (`CatchUpFinding`, `CatchUpRung`, `CatchUpLearn`, `CatchUpIssue`, `CATCHUP_FINDING_FILE_RE`, `CATCHUP_LEARN_FILE_RE`)
// are the ones scripts/catchup.ts and scripts/lib/catchup.ts import.
//
// Shape only, as common.ts explains: the word budgets, the source rules and the rest of §4.12 are the validator's, run by the script.
// What a file says about itself and no rule owns is checked here: the AI part (as `DraftFinding`), a post's reactions, the file's
// names. A file has no `ref`, no `depth`, no `schema_version` and none of a stored finding's S fields, which the push writes.
//
// `SeedFinding` cannot be used (it needs both languages in every string and `by: "seed"` entries); `CatchUpRung` carries `route` and
// `checks` itself, as `DraftFindingRung` does, so an `experts` route or a dispute by posts is written and validated as on any finding.

import { z } from "zod";
import { DraftFindingBase, DraftTerm, DraftFindingRung } from "./draft";
import { postReactionProblems } from "./finding";
import { DraftLearnSource, LearnKind, TrendChart, words } from "./common";

/** One entry of a catch-up finding's history: `DraftFindingRung` (rung, date, source, route, checks, note); publish writes `by: "catch_up"` and `recorded`. */
export const CatchUpRung = DraftFindingRung;

/** A `cu:<file stem>` ref to another catch-up file (SPEC §12.7); the stem is the file name without `.json`. */
export const CATCHUP_REF_RE = /^cu:(\d{4}-\d{2}-\d{2}-(?:0[1-9]|[1-9]\d))$/;

/** What `related` and `based_on` may hold: a stored finding id, or a ref to another catch-up file. */
export const CatchUpFindingRef = z.string().regex(/^(?:[a-z]+-\d{4}-\d{4}|cu:\d{4}-\d{2}-\d{2}-(?:0[1-9]|[1-9]\d))$/, {
  error: 'Expected a stored finding id such as math-2026-0142, or a ref "cu:<file stem>" such as cu:2026-03-01-01',
});

/** The row of `docs/reports/catchup/decided.md` a file comes from: L-001, L-002, ... (never reused). */
export const LONGLIST_ID_RE = /^L-\d{3}$/;

/** A file of `seed/catchup/findings/`: `<first_published>-<nn>.json` (the Ledger's naming, SPEC §3), `nn` 01, 02, ... for one date. */
export const CATCHUP_FINDING_FILE_RE = /^(\d{4}-\d{2}-\d{2})-(0[1-9]|[1-9]\d)\.json$/;

/** A file of `seed/catchup/learn/`: `<slug>.json`, a slug being a Learn id's shape (lower case words with hyphens). */
export const CATCHUP_LEARN_FILE_RE = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.json$/;

const base = DraftFindingBase.shape;

/** A file of `seed/catchup/findings/`; the keys are in the order of the finding file they become (SPEC §4.4). */
export const CatchUpFinding = z.strictObject({
  longlist_id: z.string().regex(LONGLIST_ID_RE, { error: "Expected a longlist id such as L-012" }).describe("Its row of docs/reports/catchup/decided.md; publish drops it"),
  field: base.field,
  subfield: base.subfield,
  kind: base.kind,
  title: base.title,
  explainer: base.explainer,
  go_deeper: base.go_deeper,
  ai: base.ai,
  significance: base.significance,
  big_if_holds: base.big_if_holds,
  ledger_frame: z.string().min(1).nullable().describe('The frame entry (e.g. "science-boty-2026", "checker:<id>") when the frame\'s full 2026 set is published; else null'),
  rung_history: z.array(CatchUpRung).min(1, { error: "A finding has at least one rung entry" }).describe("Oldest first, each dated by its own record"),
  sources: base.sources,
  reactions: base.reactions,
  artefacts: base.artefacts,
  figure: base.figure,
  who: base.who,
  terms: z.array(DraftTerm),
  related: z.array(CatchUpFindingRef).describe('Stored finding ids, or refs "cu:<file stem>" to other catch-up files'),
  first_published: base.first_published,
}).superRefine((f, ctx) => {
  const none = f.ai.role === "none";
  if (none !== (f.explainer.ai_helped === null)) {
    ctx.addIssue({
      code: "custom",
      message: none ? "ai_helped is null when ai.role is none" : "ai_helped is set when ai.role is an AI role",
      path: ["explainer", "ai_helped"],
    });
  }
  for (const problem of postReactionProblems(f.reactions, f.sources)) {
    ctx.addIssue({ code: "custom", message: problem.message, path: ["reactions", problem.index, problem.key] });
  }
});

/** A file of `seed/catchup/learn/`: `DraftLearn` (SPEC §12.3) with `based_on` refs. */
export const CatchUpLearn = z.strictObject({
  kind: LearnKind,
  title: words("At most 12 words, plain, no hype word"),
  text: words("A discovery 400 to 500 words, a concept 200 to 300; short paragraphs in one string, a blank line between them"),
  based_on: z.array(CatchUpFindingRef).describe('Stored finding ids or "cu:<file stem>"'),
  sources: z.array(DraftLearnSource).describe("l1 to lN, in order, no gaps"),
  terms: z.array(DraftTerm),
});

/** One development of the special issue's text: the ref of a catch-up file and the new words about it. */
export const CatchUpDevelopment = z.strictObject({
  ref: z.string().regex(CATCHUP_REF_RE, { error: 'Expected a ref "cu:<file stem>" such as cu:2026-03-01-01' }),
  text: words("2 or 3 sentences, at most 70 words: new words, never the finding's own text"),
});

/** `seed/catchup/issue.json`: the special issue's M text. */
export const CatchUpIssue = z.strictObject({
  id: z.literal("2026-so-far"),
  week: words("At most 150 words, one paragraph; it gives no count"),
  developments: z.array(CatchUpDevelopment).describe("Ranked; every catch-up file with an AI role once"),
  trend: z.strictObject({
    text: words("At most 120 words; states no figure"),
    chart: TrendChart.nullable(),
  }),
  learn: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { error: "Expected the slug of a file in seed/catchup/learn/" }).nullable()
    .describe("The slug of a file in seed/catchup/learn/, or null"),
  didnt_hold: z.array(CatchUpDevelopment).describe("One for each development whose last rung is disputed or retracted"),
});

export type CatchUpRung = z.infer<typeof CatchUpRung>;
export type CatchUpFinding = z.infer<typeof CatchUpFinding>;
export type CatchUpLearn = z.infer<typeof CatchUpLearn>;
export type CatchUpIssue = z.infer<typeof CatchUpIssue>;
