// A finding in a brief (SPEC §7 "BriefView and section order" (FindingBlock), §7 "BriefView and section order" (KickerRow, LadderBar, OpenBadge)): the kicker row (field code, significance pips, AI role chip, ladder bar
// with its route badge, the Open badge when the finding is Open), then, while `isBigClaimWaiting()` is true, the "Big if it holds" line and the
// sentence, and, on a catch-up finding, the catch-up line; the title as an `h2` for the story of the day and an `h3` for any other finding,
// then the `Explainer`. The story shows all six parts, then `FigureBlock`
// and Go deeper; an item shows the first four parts and a "Read the full explainer" link to its page. A returning finding (one whose brief
// entry has an `update`) is not explained again (STYLE.md §2, SPEC §4.4): it shows "Back with new facts", the update and the link, and
// neither the parts nor the figure. `DISCLOSURE` follows when the finding's `disclosure` is true; "Report an error" is at the foot. The
// element is `<article id="<finding id>">`, the anchor `#<id>` of SPEC §6, and each source it lists (the story's Go deeper) has the anchor
// `#src-<finding id>-<source id>`. Props: components/finding/props.ts.
//
// Cyber's components/brief/ItemCard.tsx at the fork commit 3ced1fb, adapted: the `<article id>` with a rule above it, the kicker, the `h3`
// headline and the foot row of links are Cyber's; the explainer, the figure, the returning form, the disclosure and the language are this
// project's, and there is no details block, impact line, word counting or hold-back state.
import Link from "next/link";
import { pageText } from "@/lib/page-text";
import { findingPath } from "@/lib/site";
import { EXPLAINER_PARTS, ITEM_PARTS } from "@/lib/vocab";
import { Explainer } from "./Explainer";
import { FigureBlock } from "./FigureBlock";
import { KickerRow } from "./KickerRow";
import { ReportErrorLink } from "./ReportErrorLink";
import { BigIfHolds, CatchUpLine } from "./page-lines";
import { Disclosure, L10nText } from "./parts";
import { termRefs, type FindingBlockProps } from "./props";
import { findingLinkName, goDeeperShown, l10nOrRemoved, makerShown, namedLink } from "./text";

/** The title's size: the story's is larger than an item's. */
const TITLE_CLASS = {
  story: "display mt-3 text-[26px] leading-[1.15] text-fg [text-wrap:balance] md:text-[32px]",
  item: "display mt-3 text-[22px] leading-[1.2] text-fg [text-wrap:balance] md:text-[24px]",
} as const;

export function FindingBlock({ view, depth, update, lang }: FindingBlockProps) {
  const { finding, removedPaths } = view;
  const Heading = depth === "story" ? "h2" : "h3";
  const returning = update !== null;
  // Only an item or a returning story has a longer record to point to: a story that is new shows everything its page does.
  const linked = returning || depth === "item";
  // The two links below say the same words in every block of a brief, so each is named for its finding as well.
  const name = findingLinkName(view, lang);
  return (
    <article id={finding.id} className="border-t border-line pt-5 pb-6 first:border-t-0 first:pt-0">
      <KickerRow finding={finding} route={view.route} maker={makerShown(view)} lang={lang} />
      <BigIfHolds finding={finding} removedPaths={removedPaths} lang={lang} />
      <CatchUpLine finding={finding} reported={view.reported} lang={lang} />
      <Heading className={TITLE_CLASS[depth]}>
        <L10nText value={l10nOrRemoved(finding.title, "title", removedPaths)} lang={lang} />
      </Heading>
      {returning ? (
        <div className="mt-3">
          <p className="explainer-label">{pageText("finding.back", lang)}</p>
          <p className="prose-serif mt-1 [text-wrap:pretty]"><L10nText value={update} lang={lang} /></p>
        </div>
      ) : (
        <Explainer
          explainer={finding.explainer}
          parts={depth === "story" ? EXPLAINER_PARTS : ITEM_PARTS}
          goDeeper={depth === "story" ? goDeeperShown(view, lang) : []}
          terms={termRefs(view.terms)}
          removedPaths={removedPaths}
          lang={lang}
          findingId={finding.id}
          afterParts={depth === "story" ? <FigureBlock figure={finding.figure} removedPaths={removedPaths} lang={lang} /> : null}
        />
      )}
      {finding.disclosure ? <Disclosure lang={lang} /> : null}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
        {linked ? (
          <Link href={findingPath(finding.id)} aria-label={namedLink("finding.readFull", name, lang)} className="tap inline-flex items-center text-[14px] font-semibold text-fg">
            {pageText("finding.readFull", lang)}
            <span aria-hidden="true">{" →"}</span>
          </Link>
        ) : null}
        <ReportErrorLink findingId={finding.id} name={name} lang={lang} />
      </div>
    </article>
  );
}
