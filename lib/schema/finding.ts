// The finding file, `content/findings/<id>.json` (SPEC §4.4): one file per finding, written only by publish (and by
// `ledger-seed.ts` in P2). `DraftFinding` (the agent's M fields, §4.5) is in draft.ts; publish adds the S fields.
//
// Shape only, as common.ts explains: the explainer's word budgets, `COUNTS` (reactions, related), `GO_DEEPER` (1 to
// 3 sources), `RUNG_ORDER`, `SOURCE_IDS`, `SUBFIELD_UNKNOWN` and the rest of §4.12 are rules in lib/rules. What a
// finding's own fields say about each other and no rule owns is checked here: the AI part, the id against the
// field and the dates, the brief list against `first_brief`, a finding is never related to itself, and a Ledger frame entry sits
// only on a catch-up finding published as a Landmark (SPEC §8.14).
//
// New for this project; Cyber's lib/schema/item.ts (items, CVE ids, regions) has no counterpart. The refinement
// idiom is Cyber's `superRefine` with `path`, and an unrefined `FindingBase` stays for `.pick()` and `.shape`.

import { z } from "zod";
import { FIELD_CODE_OF } from "../vocab";
import {
  AiInfo, Artefacts, FieldId, Figure, FindingId, FindingKind, FindingSource, FindingSourceId, IsoDate, L10n, LedgerFrame, Reaction, Rung,
  RungEntry, Significance, SubfieldId, TermId, Who,
} from "./common";

/**
 * The sources a reaction may cite are the finding's own; one that cites a `post` repeats that source's person (`publisher`) and
 * affiliation as its `who` and `affiliation` (SPEC §4.3, SCHEMA). Shared by `Finding` and `DraftFinding`.
 */
export function postReactionProblems(
  reactions: readonly { source_id: string; who: string; affiliation: string }[],
  sources: readonly { id: string; kind: string; publisher: string; affiliation: string | null }[],
): { index: number; key: "who" | "affiliation"; message: string }[] {
  const out: { index: number; key: "who" | "affiliation"; message: string }[] = [];
  reactions.forEach((reaction, index) => {
    const source = sources.find((s) => s.id === reaction.source_id);
    if (source === undefined || source.kind !== "post") return;
    if (reaction.who !== source.publisher) {
      out.push({ index, key: "who", message: `A reaction that cites a post repeats the post's person: who is ${JSON.stringify(source.publisher)}` });
    }
    if (reaction.affiliation !== source.affiliation) {
      out.push({ index, key: "affiliation", message: `A reaction that cites a post repeats the post's affiliation: affiliation is ${JSON.stringify(source.affiliation)}` });
    }
  });
  return out;
}

/** `story` when the finding was the story of the day on its first publication, else `item` (§4.4). */
export const DEPTHS = ["story", "item"] as const;
export const Depth = z.enum(DEPTHS);

/** The six parts of the explainer, frozen at first publication (§4.4); `ai_helped` is null exactly when `ai.role` is none. */
export const Explainer = z.strictObject({
  found: L10n,
  matters: L10n,
  ai_helped: L10n.nullable(),
  how_sure: L10n,
  background: L10n,
  could_lead: L10n,
});

/** A dated later fact about a finding, with the sources that show it (§4.4, §4.5's returning entries). */
export const SinceThen = z.strictObject({
  date: IsoDate,
  text: L10n,
  source_ids: z.array(FindingSourceId),
});

export const FindingBase = z.strictObject({
  schema_version: z.literal(1),
  id: FindingId,
  field: FieldId,
  subfield: SubfieldId,
  kind: FindingKind,
  title: L10n,
  depth: Depth,
  explainer: Explainer,
  go_deeper: z.array(FindingSourceId),
  ai: AiInfo,
  significance: Significance,
  big_if_holds: L10n.nullable().default(null).describe("One or two sentences, at most 30 words, on what would settle an unchecked claim that would matter if it holds; null otherwise and on a finding stored before R1 (SPEC §4.4)"),
  rung: Rung,
  rung_history: z.array(RungEntry).min(1, { error: "A finding has at least one rung entry" }),
  since_then: z.array(SinceThen),
  sources: z.array(FindingSource),
  reactions: z.array(Reaction),
  artefacts: Artefacts,
  figure: Figure.nullable(),
  who: z.array(Who).min(1, { error: "A finding has at least one who entry" }).max(8, { error: "A finding has at most 8 who entries" }),
  terms: z.array(TermId),
  related: z.array(FindingId),
  first_published: IsoDate,
  first_brief: IsoDate.nullable(),
  briefs: z.array(IsoDate),
  history: z.boolean(),
  catch_up: z.boolean().default(false).describe("true on each finding the 2026 catch-up publishes (SPEC §4.16); a stored finding without the key reads false"),
  ledger_frame: LedgerFrame.nullable().default(null).describe("S: the entry of the Ledger's own frame that lists a catch-up Landmark (for example \"science-boty-2026\"), which lets Pace C count it; null on every other finding and on a stored finding without the key (SPEC §4.4, §5.5, §8.14)"),
  disclosure: z.boolean(),
  applications: z.tuple([]),
  updated: IsoDate,
});

/** The year part of a finding id, or null when the id has none (its own issue stands then). */
function idYear(id: string): string | null {
  return /^[a-z]+-(\d{4})-\d{4}$/.exec(id)?.[1] ?? null;
}

export const Finding = FindingBase.superRefine((f, ctx) => {
  const none = f.ai.role === "none";
  if (none !== (f.explainer.ai_helped === null)) {
    ctx.addIssue({
      code: "custom",
      message: none ? "ai_helped is null when ai.role is none" : "ai_helped is set when ai.role is an AI role",
      path: ["explainer", "ai_helped"],
    });
  }
  if (f.related.includes(f.id)) {
    ctx.addIssue({ code: "custom", message: "A finding is never related to itself", path: ["related"] });
  }
  f.briefs.forEach((date, i) => {
    if (i > 0 && date <= f.briefs[i - 1]!) {
      ctx.addIssue({ code: "custom", message: "briefs run oldest first with no repeats", path: ["briefs", i] });
    }
  });
  if (f.first_brief !== (f.briefs[0] ?? null)) {
    ctx.addIssue({ code: "custom", message: "first_brief is the first of briefs, or null when briefs is empty", path: ["first_brief"] });
  }
  if (!f.history && !f.catch_up && f.first_brief === null) {
    ctx.addIssue({ code: "custom", message: "Only a history entry or a catch-up finding may have no first brief", path: ["first_brief"] });
  }
  // The frame entry is a catch-up Landmark's alone: Pace C counts only those (SPEC §5.5 exclusion (c)), and a frame lists Landmarks.
  if (f.ledger_frame !== null && (!f.catch_up || f.significance !== "landmark")) {
    ctx.addIssue({
      code: "custom",
      message: !f.catch_up ? "ledger_frame is null on a finding that is no catch-up finding" : "ledger_frame is null on a catch-up finding that was not published as a Landmark",
      path: ["ledger_frame"],
    });
  }
  // A `by: "catch_up"` entry is a record of a result's past that the catch-up wrote at once (§4.16), so it sits only on its own finding.
  f.rung_history.forEach((entry, i) => {
    if (entry.by === "catch_up" && !f.catch_up) {
      ctx.addIssue({ code: "custom", message: "A catch_up entry sits only on a catch_up finding", path: ["rung_history", i, "by"] });
    }
  });
  for (const problem of postReactionProblems(f.reactions, f.sources)) {
    ctx.addIssue({ code: "custom", message: problem.message, path: ["reactions", problem.index, problem.key] });
  }
  // The id keeps the field and the year it was given, whatever a later correction says (§4.3).
  if (f.id.split("-")[0] !== FIELD_CODE_OF[f.field]) {
    ctx.addIssue({ code: "custom", message: `The id of a ${f.field} finding starts with ${FIELD_CODE_OF[f.field]}-`, path: ["id"] });
  }
  const year = idYear(f.id);
  const dated = f.history || f.catch_up ? f.first_published : f.first_brief;
  if (year !== null && dated !== null && dated.slice(0, 4) !== year) {
    ctx.addIssue({
      code: "custom",
      message: f.history || f.catch_up ? "A history entry's or a catch-up finding's id carries the year of first_published" : "The id carries the year of the first brief",
      path: ["id"],
    });
  }
});

export type Depth = z.infer<typeof Depth>;
export type Explainer = z.infer<typeof Explainer>;
export type SinceThen = z.infer<typeof SinceThen>;
export type Finding = z.infer<typeof Finding>;
