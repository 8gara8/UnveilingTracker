// A finding as a story under a front-page block's own `h2` (SPEC §7 "FrontPage and the front blocks": "a Breaking finding is drawn as a `FindingBlock` story (all six parts
// and `FigureBlock`)", and "each block is a section with its id and one `h2`; the findings inside are `h3`"). `FindingBlock` writes its story's title as an `h2`,
// which beside the block's own `h2` would be two of the same rank, so the Lead's story is composed here from the same parts `FindingBlock` uses (the kicker row,
// "Big if it holds", the catch-up line, the `Explainer` with all six parts and the figure, `DISCLOSURE`, the links), with the title an `h3`. The markup, the anchor
// `#<finding id>` and the words are `FindingBlock`'s story, so a change of that component's story should be made here too. An item Lead is `FindingBlock`'s own
// item form, which already has an `h3`. A returning Breaking finding shows "Back with new facts" and its update, as a story does on a day file's page.
//
// New for this project; Cyber has no counterpart.
import Link from "next/link";
import { Explainer } from "@/components/finding/Explainer";
import { FigureBlock } from "@/components/finding/FigureBlock";
import { KickerRow } from "@/components/finding/KickerRow";
import { ReportErrorLink } from "@/components/finding/ReportErrorLink";
import { BigIfHolds, CatchUpLine } from "@/components/finding/page-lines";
import { Disclosure, L10nText } from "@/components/finding/parts";
import { termRefs, type FindingView } from "@/components/finding/props";
import { findingLinkName, goDeeperShown, l10nOrRemoved, makerShown, namedLink } from "@/components/finding/text";
import type { L10n, Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";
import { findingPath } from "@/lib/site";
import { EXPLAINER_PARTS } from "@/lib/vocab";

export interface FindingStoryProps {
  view: FindingView;
  /** A returning finding's update; null on a finding new to the week. */
  update: L10n | null;
  lang: Lang;
}

export function FindingStory({ view, update, lang }: FindingStoryProps) {
  const { finding, removedPaths } = view;
  const returning = update !== null;
  const name = findingLinkName(view, lang);
  return (
    <article id={finding.id} className="pt-1 pb-6">
      <KickerRow finding={finding} route={view.route} maker={makerShown(view)} lang={lang} />
      <BigIfHolds finding={finding} removedPaths={removedPaths} lang={lang} />
      <CatchUpLine finding={finding} reported={view.reported} lang={lang} />
      <h3 className="display mt-3 text-[26px] leading-[1.15] text-fg [text-wrap:balance] md:text-[32px]">
        <L10nText value={l10nOrRemoved(finding.title, "title", removedPaths)} lang={lang} />
      </h3>
      {returning ? (
        <div className="mt-3">
          <p className="explainer-label">{pageText("finding.back", lang)}</p>
          <p className="prose-serif mt-1 [text-wrap:pretty]"><L10nText value={update} lang={lang} /></p>
        </div>
      ) : (
        <Explainer
          explainer={finding.explainer}
          parts={EXPLAINER_PARTS}
          goDeeper={goDeeperShown(view, lang)}
          terms={termRefs(view.terms)}
          removedPaths={removedPaths}
          lang={lang}
          findingId={finding.id}
          afterParts={<FigureBlock figure={finding.figure} removedPaths={removedPaths} lang={lang} />}
        />
      )}
      {finding.disclosure ? <Disclosure lang={lang} /> : null}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
        {returning ? (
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
