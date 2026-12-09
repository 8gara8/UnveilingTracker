// The contract of the Learn pages (SPEC §7 "LearnPage and the Learn pages"): `LearnPageProps`, which `/learn/[id]` spreads into `<LearnPage>`,
// `learnPropsFor(content, id)`, its one builder, and `LearnListProps` with `learnListPropsFor(content)` for `/learn`. The components are written against these
// props (a sample piece, or a literal with the findings resolved by hand). Pure over a loaded `Content`: no clock, no file, no network.
//
// New for this project; Cyber has no Learn piece (components/brief/props.ts is the pattern).

import type { Content } from "@/lib/content";
import type { L10n, Lang } from "@/lib/i18n";
import type { Finding } from "@/lib/schema/finding";
import type { LearnPiece } from "@/lib/schema/learn";
import type { Correction } from "@/lib/schema/misc";
import { correctionsForLearn, filedFindingById, learnById, learnByKind, termById, termName } from "@/lib/site-data";
import { issueLinkOf, type IssueLink } from "@/components/issue/props";

/**
 * The issue that first used a piece: the loaded issue whose `learn` names it and whose `date` is the piece's `first_used`. Null while `first_used` is null,
 * and null when no loaded issue matches (the date is then printed without a link).
 */
export function firstUsedIssue(content: Pick<Content, "issues">, piece: Pick<LearnPiece, "id" | "first_used">): IssueLink | null {
  if (piece.first_used === null) return null;
  const issue = content.issues.find((i) => i.learn === piece.id && i.date === piece.first_used);
  return issue === undefined ? null : issueLinkOf(issue);
}

/** `LearnPage` (SPEC §7): one piece with what its sections need. */
export interface LearnPageProps {
  lang: Lang;
  piece: LearnPiece;
  /** The issue linked from "First used in the issue of ...", or null (see `firstUsedIssue()`). */
  issue: IssueLink | null;
  /** The findings `based_on` names that the loader kept, as filed, in `based_on` order. */
  basedOn: readonly Finding[];
  /** True when the piece's first `based_on` finding is among `basedOn` (a discovery's "finding it retells"). */
  retellsLoaded: boolean;
  /** Every loaded correction (`content.corrections`): `FindingList` reads them for a row's maker and route. */
  allCorrections: readonly Correction[];
  /** The stored copies of `basedOn` (`content.findings`): `FindingList` reads a row's route badge from the stored finding, as the finding's own page does. */
  stored?: readonly Finding[];
  /** The glossary terms of `terms` that the loader kept, each as its id and name (`termName()`): a hidden term is never listed. */
  terms: readonly { id: string; name: L10n }[];
  /** The loaded corrections that name this piece (`correctionsForLearn()`), newest first. */
  corrections: readonly Correction[];
}

/** Everything `LearnPage` needs for piece `id`, or null when no loaded piece has it (the route then renders the 404). */
export function learnPropsFor(content: Content, id: string, lang: Lang = "en"): LearnPageProps | null {
  const piece = learnById(content, id);
  if (piece === undefined) return null;
  const basedOn = piece.based_on.flatMap((fid) => filedFindingById(content, fid) ?? []);
  return {
    lang,
    piece,
    issue: firstUsedIssue(content, piece),
    basedOn,
    retellsLoaded: piece.based_on.length > 0 && basedOn.some((f) => f.id === piece.based_on[0]),
    allCorrections: content.corrections,
    stored: content.findings.filter((f) => piece.based_on.includes(f.id)),
    terms: piece.terms.flatMap((tid) => {
      const term = termById(content, tid);
      return term === undefined ? [] : [{ id: term.id, name: termName(term) }];
    }),
    corrections: correctionsForLearn(content, id),
  };
}

/** One row of `/learn`: the piece and the issue that first used it (null: unused, or no loaded issue for the date). */
export interface LearnRow {
  piece: LearnPiece;
  issue: IssueLink | null;
}

/** `LearnList` (SPEC §7 "LearnPage and the Learn pages"): the two groups in `learnByKind()`'s order. */
export interface LearnListProps {
  lang: Lang;
  discovery: readonly LearnRow[];
  concept: readonly LearnRow[];
}

/** Everything `LearnList` needs, from every loaded piece. */
export function learnListPropsFor(content: Pick<Content, "issues" | "learn">, lang: Lang = "en"): LearnListProps {
  const groups = learnByKind(content);
  const rows = (pieces: readonly LearnPiece[]): LearnRow[] => pieces.map((piece) => ({ piece, issue: firstUsedIssue(content, piece) }));
  return { lang, discovery: rows(groups.discovery), concept: rows(groups.concept) };
}
