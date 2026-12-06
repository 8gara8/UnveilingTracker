// Corrections (SPEC §4.10, §7 "BriefView and section order", `#corrections`): first the banner of each correction of this edition's own
// text (`edition_date` is this edition's date: `CorrectionBanner` of the finding lane, newest first), then one line for each other
// correction the brief lists, `<id> · <type word> · <target> · <reason>`, where the target is the finding's title linked to its page, the
// glossary term linked to its entry, or an edition (`editionTarget()`), linked only when the site has it, since a link to a skipped
// edition would be a 404. A correction is shown once: one that corrects this edition shows as its banner and not as a line. A line whose
// finding the loader did not keep is left out, and so is one whose glossary term it did not keep (a hidden term's id holds the name that
// failed DUAL_USE or BLOCKED_HOST, so `briefViewPropsFor()` of ./view-props.ts drops that correction before it gets here). A finding's title
// is read through `findingTitle()`, so a `removed` correction of it shows `REMOVED_TEXT`. Corrections are stored text, not a counted model field.
//
// Cyber's components/brief/CorrectionsList.tsx at the fork commit 3ced1fb, adapted: the foot block's lines of id, edition, target, type
// word and reason are Cyber's; this project's target is a finding, an edition or a term, the banners of the edition's own corrections come
// first, and Cyber's per-claim state marks have no counterpart.
import Link from "next/link";
import { CorrectionBanner } from "@/components/finding/CorrectionBanner";
import type { FindingView } from "@/components/finding/props";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import { correctionWord, editionTarget } from "@/lib/page-text";
import type { IsoDate } from "@/lib/schema/common";
import type { Correction } from "@/lib/schema/misc";
import { editionPath, findingPath, glossaryPath } from "@/lib/site";
import { findingTitle } from "./brief-parts";

export interface CorrectionsListProps {
  /** The corrections the brief lists (`BriefViewProps.corrections`), in the brief's order. */
  corrections: readonly Correction[];
  /** The loaded corrections whose `edition_date` is this edition's date, newest first: they show as banners. */
  editionCorrections: readonly Correction[];
  findings: Readonly<Record<string, FindingView>>;
  /** The dates of the loaded editions: only one of them is linked. */
  editionDates: readonly IsoDate[];
  lang: Lang;
}

/** The lines of the list: the brief's corrections that are not banners, each whose target the site can name. */
export function correctionLines(
  corrections: readonly Correction[], editionCorrections: readonly Pick<Correction, "id">[], findings: Readonly<Record<string, FindingView>>,
): Correction[] {
  const banners = new Set(editionCorrections.map((c) => c.id));
  return corrections.filter((c) => !banners.has(c.id) && (c.finding_id === null || Object.hasOwn(findings, c.finding_id)));
}

function Target({ correction, findings, editionDates, lang }: { correction: Correction; findings: Readonly<Record<string, FindingView>>; editionDates: readonly IsoDate[]; lang: Lang }) {
  if (correction.finding_id !== null) {
    const view = findings[correction.finding_id];
    return view === undefined ? null : <Link href={findingPath(correction.finding_id)}><PlainText text={findingTitle(view, lang)} /></Link>;
  }
  if (correction.term_id !== null) {
    return <Link href={glossaryPath(correction.term_id)} className="font-mono text-[12px]"><PlainText text={correction.term_id} /></Link>;
  }
  if (correction.edition_date === null) return null;
  const text = editionTarget(correction.edition_date)[lang];
  return editionDates.includes(correction.edition_date) ? <Link href={editionPath(correction.edition_date)}>{text}</Link> : <span>{text}</span>;
}

export function CorrectionsList({ corrections, editionCorrections, findings, editionDates, lang }: CorrectionsListProps) {
  const lines = correctionLines(corrections, editionCorrections, findings);
  return (
    <div className="flex flex-col gap-4">
      {editionCorrections.map((c) => <CorrectionBanner key={c.id} correction={c} lang={lang} />)}
      {lines.length === 0 ? null : (
        <ol className="flex flex-col gap-1.5 text-[14px] leading-[24px] text-soft">
          {lines.map((c) => (
            <li key={c.id}>
              <span className="font-mono text-[12px] text-fg">{c.id}</span>
              {" · "}<span className="font-mono text-[11px] uppercase tracking-[0.1em] text-fg">{correctionWord(c.type)[lang]}</span>
              {" · "}<Target correction={c} findings={findings} editionDates={editionDates} lang={lang} />
              {" · "}<PlainText text={t(c.reason, lang)} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
