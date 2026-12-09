// The Learn piece, `content/learn/<id>.json` (SPEC §4.16), written only by publish: before R3 by the 2026 catch-up's publish,
// from R3 also by the Saturday run when no unused piece fits. A piece is a `discovery` (it retells a finding or a Ledger entry,
// with what has happened since) or a `concept` card (what a preprint is, what Lean is, how a benchmark can mislead).
//
// Shape only, as common.ts explains: the word budgets (WORDS), the count and the first finding of `based_on` (LEARN_BASIS),
// that each `based_on` finding, term and source exists (XREF, TERM_DEFINED, SOURCE_IDS), and that the id is `termIdOf()` of the
// English title (LEARN_BASIS) are rules in lib/rules. What a piece says about itself is checked here: the dates in order.
//
// New in R1; Cyber has no Learn piece.

import { z } from "zod";
import { FindingId, IsoDate, L10n, LearnId, LearnKind, LearnSource, TermId, realDates, uniqueArray } from "./common";

export const LearnPieceBase = z.strictObject({
  schema_version: z.literal(1),
  id: LearnId.describe("S: termIdOf() of the English title, at most 60 characters; a taken id gets -2, -3, ..."),
  kind: LearnKind.describe("M"),
  title: L10n.describe("M: at most 12 words, plain words, no hype word"),
  text: L10n.describe("M: a discovery 400 to 500 words, a concept 200 to 300; short paragraphs in one string, a blank line between them"),
  based_on: uniqueArray(FindingId, "based_on").describe("M: finding ids; a discovery 1 to 3, the first the finding it retells; a concept 0 to 5, its examples"),
  sources: z.array(LearnSource).describe("M then S: l1 to lN, primary only: what the text cites beyond the findings it is based on"),
  terms: uniqueArray(TermId, "terms").describe("S: the glossary term ids the text uses (TERM_DEFINED)"),
  disclosure: z.boolean().describe("S: mentionsAnthropic() matched its text, its sources or a based_on finding"),
  published: IsoDate.describe("S: the date publish wrote it"),
  first_used: IsoDate.nullable().describe("S: the date of the first issue whose learn names it; null until one does"),
  updated: IsoDate.describe("S: the last date that changed the file"),
});

export const LearnPiece = LearnPieceBase.superRefine((p, ctx) => {
  if (realDates(p.published, p.updated) && p.updated < p.published) {
    ctx.addIssue({ code: "custom", message: "updated is on or after published", path: ["updated"] });
  }
  if (p.first_used !== null && realDates(p.published, p.first_used) && p.first_used < p.published) {
    ctx.addIssue({ code: "custom", message: "first_used is on or after published", path: ["first_used"] });
  }
  if (p.first_used !== null && realDates(p.first_used, p.updated) && p.updated < p.first_used) {
    ctx.addIssue({ code: "custom", message: "updated is on or after first_used: setting first_used changes the file", path: ["updated"] });
  }
});

export type LearnPiece = z.infer<typeof LearnPiece>;
