// Corrections (SPEC §4.10, §7 "BriefView and section order", `#corrections`): first the banner of each correction of this edition's own
// text (`edition_date` is this edition's date: `CorrectionBanner`, newest first), then one line for each other
// correction the brief lists, `<id> · <type word> · <target> · <reason>`, where the target is the finding's title linked to its page, the
// glossary term linked to its entry, an issue (`issueTitle()`) or a Learn piece linked to its page (a day file lists the corrections that name them,
// SPEC §12.5), or an edition (`editionTarget()`), linked only when the site has it, since a link to a skipped
// edition would be a 404. A correction is shown once: one that corrects this edition shows as its banner and not as a line. A line whose
// finding the loader did not keep is left out, and so is one whose glossary term it did not keep (a hidden term's id holds the name that
// failed DUAL_USE or BLOCKED_HOST, so `briefPropsFor()` of ./props.ts drops that correction before it gets here). A finding's title
// is read through `findingTitle()`, so a `removed` correction of it shows `REMOVED_TEXT`, and a term is printed by its name (`termNames`),
// never by its id. Corrections are stored text, not a counted model field.
//
// Cyber's components/brief/CorrectionsList.tsx at the fork commit 3ced1fb, adapted: the foot block's lines of id, edition, target, type
// word and reason are Cyber's; this project's target is a finding, an edition or a term, the banners of the edition's own corrections come
// first, and Cyber's per-claim state marks have no counterpart.
import Link from "next/link";
import { CorrectionBanner } from "@/components/finding/CorrectionBanner";
import type { FindingView } from "@/components/finding/props";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Bilingual, type L10n, type Lang } from "@/lib/i18n";
import { correctionWord, editionTarget } from "@/lib/page-text";
import type { IsoDate } from "@/lib/schema/common";
import type { Correction } from "@/lib/schema/misc";
import { editionPath, findingPath, glossaryPath, issuePath, learnPath } from "@/lib/site";
import { findingTitle } from "./brief-parts";

export interface CorrectionsListProps {
  /** The corrections the brief lists (`BriefViewProps.corrections`), in the brief's order. */
  corrections: readonly Correction[];
  /** The loaded corrections whose `edition_date` is this edition's date, newest first: they show as banners. */
  editionCorrections: readonly Correction[];
  findings: Readonly<Record<string, FindingView>>;
  /** The names of the glossary terms the corrections name, by id (`BriefViewProps.termNames`). */
  termNames: Readonly<Record<string, L10n>>;
  /** The dates of the loaded editions: only one of them is linked. */
  editionDates: readonly IsoDate[];
  /** The titles (`issueTitle()`) of the loaded issues a correction may name, by issue id; with none, a correction of an issue is not listed (default none). */
  issueTitles?: Readonly<Record<string, Bilingual>>;
  /** The titles of the loaded Learn pieces a correction may name, by id (default none). */
  learnTitles?: Readonly<Record<string, L10n>>;
  lang: Lang;
}

/** The lines of the list: the brief's corrections that are not banners, each whose target the site can name (a finding or a term the page was given). */
export function correctionLines(
  corrections: readonly Correction[], editionCorrections: readonly Pick<Correction, "id">[], findings: Readonly<Record<string, FindingView>>,
  termNames: Readonly<Record<string, L10n>>, issueTitles: Readonly<Record<string, Bilingual>> = {}, learnTitles: Readonly<Record<string, L10n>> = {},
): Correction[] {
  const banners = new Set(editionCorrections.map((c) => c.id));
  return corrections.filter((c) =>
    !banners.has(c.id)
    && (c.finding_id === null || Object.hasOwn(findings, c.finding_id))
    && (c.term_id === null || Object.hasOwn(termNames, c.term_id))
    && (c.issue_id === null || Object.hasOwn(issueTitles, c.issue_id))
    && (c.learn_id === null || Object.hasOwn(learnTitles, c.learn_id)));
}

function Target({ correction, findings, termNames, editionDates, issueTitles, learnTitles, lang }: {
  correction: Correction; findings: Readonly<Record<string, FindingView>>; termNames: Readonly<Record<string, L10n>>; editionDates: readonly IsoDate[];
  issueTitles: Readonly<Record<string, Bilingual>>; learnTitles: Readonly<Record<string, L10n>>; lang: Lang;
}) {
  if (correction.finding_id !== null) {
    const view = findings[correction.finding_id];
    return view === undefined ? null : <Link href={findingPath(correction.finding_id)}><PlainText text={findingTitle(view, lang)} /></Link>;
  }
  if (correction.term_id !== null) {
    // Named by its name, never by its id; a term with no name here is one the page was not given, so nothing names it.
    return Object.hasOwn(termNames, correction.term_id)
      ? <Link href={glossaryPath(correction.term_id)}><PlainText text={t(termNames[correction.term_id]!, lang)} /></Link>
      : null;
  }
  if (correction.issue_id !== null) {
    return Object.hasOwn(issueTitles, correction.issue_id)
      ? <Link href={issuePath(correction.issue_id)}>{issueTitles[correction.issue_id]![lang]}</Link>
      : null;
  }
  if (correction.learn_id !== null) {
    return Object.hasOwn(learnTitles, correction.learn_id)
      ? <Link href={learnPath(correction.learn_id)}><PlainText text={t(learnTitles[correction.learn_id]!, lang)} /></Link>
      : null;
  }
  if (correction.edition_date === null) return null;
  const text = editionTarget(correction.edition_date)[lang];
  return editionDates.includes(correction.edition_date) ? <Link href={editionPath(correction.edition_date)}>{text}</Link> : <span>{text}</span>;
}

export function CorrectionsList({ corrections, editionCorrections, findings, termNames, editionDates, issueTitles = {}, learnTitles = {}, lang }: CorrectionsListProps) {
  const lines = correctionLines(corrections, editionCorrections, findings, termNames, issueTitles, learnTitles);
  return (
    <div className="flex flex-col gap-4">
      {editionCorrections.map((c) => <CorrectionBanner key={c.id} correction={c} lang={lang} />)}
      {lines.length === 0 ? null : (
        <ol className="flex flex-col gap-1.5 text-[14px] leading-[24px] text-soft">
          {lines.map((c) => (
            <li key={c.id}>
              <span className="font-mono text-[12px] text-fg">{c.id}</span>
              {" · "}<span className="font-mono text-[11px] uppercase tracking-[0.1em] text-fg">{correctionWord(c.type)[lang]}</span>
              {" · "}<Target correction={c} findings={findings} termNames={termNames} editionDates={editionDates} issueTitles={issueTitles} learnTitles={learnTitles} lang={lang} />
              {" · "}<PlainText text={t(c.reason, lang)} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
