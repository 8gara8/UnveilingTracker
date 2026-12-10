// The 2026 catch-up's own file forms (SPEC §8.14 "The files"): `seed/catchup/findings/<first_published>-<nn>.json` (a
// `CatchUpFinding`), `seed/catchup/learn/<slug>.json` (a `CatchUpLearn`) and `seed/catchup/issue.json` (a `CatchUpIssue`, the special
// issue's written text). English only: the Chinese backlog fills the stored records in P6 (§4.6). `SeedFinding` (seed.ts) cannot serve,
// since it asks for both languages in every string and `by: "seed"` entries, and no file is added to `seed/ledger/` after P2.
//
// Shape only, as common.ts explains: the word budgets, the counts, the source and route rules and the rest of §4.12 are the rules'
// (`scripts/catchup.ts` runs each file as a `DraftFinding` through them, as `ledger-seed.ts` does for a seed), so each rule's fixture
// fails with exactly its own code. What a file says about itself and no rule owns is checked here, as `DraftFinding` and `Finding`
// do: the AI part, that a reaction citing a post repeats its person and affiliation, and that a Ledger frame entry sits only on a
// Landmark. Whether a file with no AI role may exist, and whether any `ledger_frame` may be set, depend on JL's answer in
// `docs/reports/catchup/decided.md` (`Non-AI Landmarks answer:`, Drop since 2026-12-10: no file has either), which the script reads; no
// schema can.
//
// The forms are the draft's own parts reused (`DraftFindingBase`, `DraftLearn`, the issue draft's text parts) with three differences:
// a file has no `ref` (the script gives it `new-<n>` in the check) and has a `longlist_id`; its related findings and a Learn piece's
// `based_on` may name another catch-up file by `cu:<file stem>` as well as a stored finding id (publish resolves the ref to the id it
// gives, §8.14 "Ids and dates the push writes"); and its rung entries are `CatchUpRung`. New in the catch-up; Cyber has no counterpart.

import { z } from "zod";
import { isValidDate } from "../dates";
import { DraftFigure, DraftExplainer, DraftFindingBase, DraftFindingRung, DraftTerm } from "./draft";
import { DraftIssueDevelopment, DraftIssueDidntHold, DraftIssueTrend, DraftLearn } from "./draft-issue";
import { postReactionProblems } from "./finding";
import { CATCHUP_ISSUE_ID } from "./issue";
import { DraftFindingSource, DraftLearnSource, ID_PATTERNS, LearnId, LedgerFrame, words } from "./common";

// ── File names and refs ──────────────────────────────────────────────────────────────────────────

/** The date and counter of a catch-up finding's file name, `<first_published>-<nn>` with `nn` from 01 to 99 (SPEC §8.14, as the Ledger's seeds, §3). */
const STEM_SOURCE = "(\\d{4}-\\d{2}-\\d{2})-(0[1-9]|[1-9]\\d)";

/** A catch-up finding file's stem: `2026-03-01-02`. Group 1 is the date, group 2 the counter. */
export const CATCHUP_STEM_RE = new RegExp(`^${STEM_SOURCE}$`);

/** A catch-up finding file's name: `<first_published>-<nn>.json`. Group 1 is the date, group 2 the counter. */
export const CATCHUP_FILE_RE = new RegExp(`^${STEM_SOURCE}\\.json$`);

/** The prefix of a ref to another catch-up file (`cu:2026-03-01-02`). */
export const CATCHUP_REF_PREFIX = "cu:";

/** A longlist row's id (SPEC §8.14 `longlist_id`): `L-017`. */
export const LONGLIST_ID_RE = /^L-\d{3}$/;

/** A stem whose date part is a real calendar date (the pattern alone lets `2026-13-45` through). */
const realStem = (stem: string): boolean => {
  const m = CATCHUP_STEM_RE.exec(stem);
  return m !== null && isValidDate(m[1]!);
};

/**
 * The stem of the `n`th (from 1) catch-up finding file with `first_published` `date`: `2026-03-01-02`. Throws a `RangeError` unless the
 * stem it makes is one this module reads back (`realStem()`: a real calendar date and a counter from 1 to 99), so the name a script writes
 * is always one `CATCHUP_FILE_RE` accepts, and a date such as `../x` can never reach a path.
 */
export function catchUpStem(date: string, n: number): string {
  const stem = `${date}-${String(n).padStart(2, "0")}`;
  if (!realStem(stem)) {
    throw new RangeError(`Not a catch-up file stem: date ${JSON.stringify(date)} and counter ${String(n)} (a real date as YYYY-MM-DD and a whole counter from 1 to 99)`);
  }
  return stem;
}

/** The file name for the `n`th (from 1) catch-up finding with `first_published` `date`: `2026-03-01-02.json`. Throws as `catchUpStem()` does. */
export function catchUpFileName(date: string, n: number): string {
  return `${catchUpStem(date, n)}.json`;
}

/** The ref that names the catch-up finding file with this stem: `cu:2026-03-01-02`. Throws a `RangeError` for a string that is no real stem. */
export function catchUpRef(stem: string): string {
  if (!realStem(stem)) throw new RangeError(`Not a catch-up file stem: ${JSON.stringify(stem)} (a real date as YYYY-MM-DD, a hyphen and a counter from 01 to 99)`);
  return `${CATCHUP_REF_PREFIX}${stem}`;
}

/** What a ref names: a catch-up file by its stem, or a stored finding by its id; null for any other string. */
export type ParsedCatchUpRef = { readonly kind: "file"; readonly stem: string } | { readonly kind: "finding"; readonly id: string };

export function parseCatchUpRef(ref: string): ParsedCatchUpRef | null {
  if (ref.startsWith(CATCHUP_REF_PREFIX)) {
    const stem = ref.slice(CATCHUP_REF_PREFIX.length);
    return realStem(stem) ? { kind: "file", stem } : null;
  }
  return ID_PATTERNS.finding.test(ref) ? { kind: "finding", id: ref } : null;
}

/** A ref to a catch-up file: `cu:<file stem>`, the stem's date a real date. */
export const CatchUpFileRef = z.string()
  .regex(new RegExp(`^${CATCHUP_REF_PREFIX}${STEM_SOURCE}$`), { error: "Expected a ref to a catch-up file like cu:2026-03-01-02 (cu: and the file's name without .json)" })
  .refine((ref) => realStem(ref.slice(CATCHUP_REF_PREFIX.length)), { error: "Not a real calendar date in the file stem" });

/** A ref to a finding: a stored finding's id (`bio-2026-0012`), or a catch-up file (`cu:2026-03-01-02`). */
export const CatchUpRef = z.string().refine((ref) => parseCatchUpRef(ref) !== null, {
  error: "Expected the id of a stored finding such as bio-2026-0012, or a ref to a catch-up file such as cu:2026-03-01-02",
});

// ── A catch-up finding ───────────────────────────────────────────────────────────────────────────

const base = DraftFindingBase.shape;
const rungBase = DraftFindingRung.shape;

/**
 * A rung entry of a catch-up finding (SPEC §8.14): dated by the record that shows it, with its route and the posts an `experts` entry stands
 * on written in the file itself. Publish writes `by: "catch_up"` and `recorded` (the special issue's date) on each. The keys are in the
 * order of the spec's interface.
 */
export const CatchUpRung = z.strictObject({
  rung: rungBase.rung,
  date: rungBase.date.describe("The record's own date: a preprint's posting, a merge commit, a curator's entry, a post's timestamp, a notice's date; never after the push day"),
  source_id: rungBase.source_id,
  route: rungBase.route,
  note: rungBase.note.describe("At most 25 words saying what the record shows, or null"),
  checks: rungBase.checks,
});

/** A catch-up finding, one file of `seed/catchup/findings/` (SPEC §8.14). Unrefined, for `.shape`; `CatchUpFinding` is the checked form. */
export const CatchUpFindingBase = z.strictObject({
  longlist_id: z.string().regex(LONGLIST_ID_RE, { error: "Expected a longlist id like L-017" })
    .describe("Its row of docs/reports/catchup/decided.md; publish drops it"),
  field: base.field,
  subfield: base.subfield,
  kind: base.kind,
  title: base.title,
  explainer: DraftExplainer,
  go_deeper: base.go_deeper,
  ai: base.ai,
  significance: base.significance,
  big_if_holds: base.big_if_holds,
  ledger_frame: LedgerFrame.nullable()
    .describe("The Ledger frame entry that lists a Landmark (for example \"science-boty-2026\"), written from the Kobol read of the frame's own page, only when the frame's full 2026 set is published with it; else null (SPEC §8.14). Publish keeps it"),
  rung_history: z.array(CatchUpRung).min(1, { error: "A finding has at least one rung entry" }).describe("Oldest first, each dated by its own record"),
  sources: z.array(DraftFindingSource).describe("s1 to sN, in order, no gaps; a post names its person's affiliation"),
  reactions: base.reactions,
  artefacts: base.artefacts,
  figure: DraftFigure.nullable(),
  who: base.who,
  terms: z.array(DraftTerm),
  related: z.array(CatchUpRef).describe("At most 5: stored finding ids, or refs cu:<file stem> to other catch-up files"),
  first_published: base.first_published,
});

export const CatchUpFinding = CatchUpFindingBase.superRefine((f, ctx) => {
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
  // A frame lists Landmarks, and Pace C counts only a Landmark that has one (SPEC §5.5 exclusion (c)): `Finding` allows it on a catch-up Landmark alone.
  if (f.ledger_frame !== null && f.significance !== "landmark") {
    ctx.addIssue({ code: "custom", message: "ledger_frame is null on a catch-up finding that is not filed as a Landmark", path: ["ledger_frame"] });
  }
});

// ── A catch-up Learn piece ───────────────────────────────────────────────────────────────────────

/**
 * One file of `seed/catchup/learn/` (SPEC §8.14 "Learn pieces"): the draft's Learn piece (`DraftLearn`) with `based_on` allowed to name a
 * catch-up file, and a Learn piece's own `l` sources. Publish gives it its id (`termIdOf()` of the title), `published`, `updated` and `first_used`.
 */
export const CatchUpLearn = z.strictObject({
  kind: DraftLearn.shape.kind,
  title: DraftLearn.shape.title,
  text: DraftLearn.shape.text,
  based_on: z.array(CatchUpRef).describe("A discovery 1 to 3, the first the finding it retells; a concept 0 to 5, its examples: stored finding ids, or refs cu:<file stem>"),
  sources: z.array(DraftLearnSource).describe("l1 to lN, in order, no gaps: what the text cites beyond the findings it is based on"),
  terms: DraftLearn.shape.terms,
});

// ── The special issue's text ─────────────────────────────────────────────────────────────────────

/** One development of the special issue: a catch-up file with an AI role and the new words about it. */
export const CatchUpDevelopment = z.strictObject({
  ref: CatchUpFileRef.describe("A catch-up file with an AI role, once"),
  text: DraftIssueDevelopment.shape.text,
});

/** What fell, in a development whose last rung is disputed or retracted. */
export const CatchUpDidntHold = z.strictObject({
  ref: CatchUpFileRef.describe("A development whose last rung is disputed or retracted"),
  text: DraftIssueDidntHold.shape.text,
});

/**
 * `seed/catchup/issue.json`: the written text of the special issue "2026 so far" (SPEC §8.14 "The special issue"). Publish writes the rest:
 * `date`, `covers`, the ladder, the waiting list, the snapshots of each development and the counts.
 */
export const CatchUpIssue = z.strictObject({
  id: z.literal(CATCHUP_ISSUE_ID),
  week: words("At most 150 words, one paragraph: what 2026 brought, what was checked, what fell; no count (the page prints one)"),
  developments: z.array(CatchUpDevelopment).describe("Ranked; every catch-up file with an AI role once"),
  trend: DraftIssueTrend,
  learn: LearnId.nullable().describe("The slug of a file in seed/catchup/learn/, or null; the strongest discovery is the default"),
  didnt_hold: z.array(CatchUpDidntHold).describe("One for each development whose last rung is disputed or retracted"),
});

export type CatchUpFileRef = z.infer<typeof CatchUpFileRef>;
export type CatchUpRef = z.infer<typeof CatchUpRef>;
export type CatchUpRung = z.infer<typeof CatchUpRung>;
export type CatchUpFinding = z.infer<typeof CatchUpFinding>;
export type CatchUpLearn = z.infer<typeof CatchUpLearn>;
export type CatchUpDevelopment = z.infer<typeof CatchUpDevelopment>;
export type CatchUpDidntHold = z.infer<typeof CatchUpDidntHold>;
export type CatchUpIssue = z.infer<typeof CatchUpIssue>;
