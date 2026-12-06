// One edition (SPEC §7 "BriefView and section order", §6 `/` and `/brief/[date]`): the stale banner (the newest edition only) and the
// masthead, then, with these ids and in this order, `#lead`, `#story`, `#more`, `#climbed-or-fell`, `#ideas`, `#also`, `#deep-dive` (a
// Sunday's), `#review` (a Monday's), `#corrections` and `#sources` (a collapsed `<details>`), then `END_LINE` and the links to the
// editions either side. A section with nothing to show is left out, except the Lead, which says so in one line. The story and the items
// are `FindingBlock`s of the finding lane (the story at depth `story`, the others at `item`); the review's charts are `MondayCharts` of
// the charts lane. A finding the loader did not keep (`findings` has no entry for it) is left out wherever it is named, never shown as a
// bare id. Prose sits in the 640 px `.column`; only the review's chart panel uses the 960 px width. Every fixed word comes from
// lib/page-text.ts and lib/vocab.ts in the page's language `lang` (P4 passes "en"); every model string goes through `PlainText` or
// `Counted`, so the page's `data-words` spans hold exactly the strings `computed.word_count` counts, where this lane draws them.
//
// `editionCorrections` is an addition to the props of components/brief/props.ts, required so that a caller cannot leave it out: the loaded
// corrections whose `edition_date` is this edition's date (`correctionsForEdition()` of lib/site-data.ts), which SPEC §4.10 and the site
// tests require to show as banners on that edition's page. `briefViewPropsFor()` of ./view-props.ts builds both it and the rest, and
// both routes use it.
//
// Cyber's components/brief/BriefView.tsx at the fork commit 3ced1fb, adapted: the article of sections in a fixed order, `StaleBanner` and the
// masthead first, the foot blocks, the closing line and the previous and next links are Cyber's; the sections, the section ids, the
// numbering (none here) and every part of the content are this project's.
import Link from "next/link";
import { FindingBlock } from "@/components/finding/FindingBlock";
import { Section } from "@/components/layout/chrome";
import { StaleBanner } from "@/components/layout/StaleBanner";
import { longDateText, pageText } from "@/lib/page-text";
import type { Correction } from "@/lib/schema/misc";
import { editionPath } from "@/lib/site";
import { indexBy } from "@/lib/site-data";
import { END_LINE } from "@/lib/vocab";
import { AlsoNoted } from "./AlsoNoted";
import { sourceIndex } from "./brief-parts";
import { ClimbedOrFell } from "./ClimbedOrFell";
import { correctionLines, CorrectionsList } from "./CorrectionsList";
import { DeepDive } from "./DeepDive";
import { EditionMasthead } from "./EditionMasthead";
import { IdeasAndDebate } from "./IdeasAndDebate";
import { Lead } from "./Lead";
import type { BriefViewProps } from "./props";
import { ReviewBlock } from "./ReviewBlock";
import { SourcesList } from "./SourcesList";

export type { BriefViewProps } from "./props";

/** The props of components/brief/props.ts and the edition's own corrections (see the header). */
export type BriefViewComponentProps = BriefViewProps & { editionCorrections: readonly Correction[] };

export function BriefView({
  lang, brief, findings, corrections, editionDates, charts, isLatest, stale, prevDate, nextDate, editionCorrections,
}: BriefViewComponentProps) {
  const has = (id: string): boolean => Object.hasOwn(findings, id);
  const index = sourceIndex(brief.sources);
  const sourcesById = indexBy(brief.sources);
  const story = brief.story !== null && has(brief.story.finding_id) ? brief.story : null;
  const items = brief.items.filter((item) => has(item.finding_id));
  const shown = new Set([...(story === null ? [] : [story.finding_id]), ...items.map((item) => item.finding_id)]);
  const changes = brief.rung_changes.filter((change) => has(change.finding_id));
  const dive = brief.deep_dive !== null && has(brief.deep_dive.finding_id) ? brief.deep_dive : null;
  const showCorrections = editionCorrections.length > 0 || correctionLines(corrections, editionCorrections, findings).length > 0;
  const label = (key: Parameters<typeof pageText>[0]): string => pageText(key, lang);

  return (
    <article>
      <div className="column">
        {isLatest && stale !== null ? <StaleBanner {...stale} /> : null}
        <EditionMasthead brief={brief} isLatest={isLatest} lang={lang} />
      </div>

      <Section id="lead" title={label("brief.lead")} className="column">
        <Lead lead={brief.lead} findings={findings} shown={shown} lang={lang} />
      </Section>

      {story === null ? null : (
        <Section id="story" title={label("brief.story")} className="column">
          <FindingBlock view={findings[story.finding_id]!} depth="story" update={story.update} lang={lang} />
        </Section>
      )}

      {items.length === 0 ? null : (
        <Section id="more" title={label("brief.more")} className="column">
          <div className="flex flex-col gap-10">
            {items.map((item) => <FindingBlock key={item.finding_id} view={findings[item.finding_id]!} depth="item" update={item.update} lang={lang} />)}
          </div>
        </Section>
      )}

      {changes.length === 0 ? null : (
        <Section id="climbed-or-fell" title={label("brief.climbedOrFell")} className="column">
          <ClimbedOrFell changes={changes} findings={findings} lang={lang} />
        </Section>
      )}

      {brief.ideas.length === 0 ? null : (
        <Section id="ideas" title={label("brief.ideas")} note={label("ideas.unscored")} className="column">
          <IdeasAndDebate ideas={brief.ideas} sourcesById={sourcesById} index={index} disclosure={brief.disclosure} lang={lang} />
        </Section>
      )}

      {brief.also.length === 0 ? null : (
        <Section id="also" title={label("brief.also")} className="column">
          <AlsoNoted also={brief.also} sourcesById={sourcesById} index={index} disclosure={brief.disclosure} lang={lang} />
        </Section>
      )}

      {dive === null ? null : (
        <Section id="deep-dive" title={label("brief.deepDive")} className="column">
          <DeepDive dive={dive} view={findings[dive.finding_id]!} index={index} disclosure={brief.disclosure} lang={lang} />
        </Section>
      )}

      {brief.review === null ? null : (
        <ReviewBlock
          review={brief.review} findings={findings} charts={charts} sourcesById={sourcesById} index={index} disclosure={brief.disclosure} lang={lang}
        />
      )}

      {showCorrections ? (
        <Section id="corrections" title={label("brief.corrections")} className="column">
          <CorrectionsList corrections={corrections} editionCorrections={editionCorrections} findings={findings} editionDates={editionDates} lang={lang} />
        </Section>
      ) : null}

      {brief.sources.length === 0 ? null : (
        <div className="column">
          <SourcesList sources={brief.sources} lang={lang} />
        </div>
      )}

      <div className="column">
        <p className="mt-10 font-display text-[19px] italic text-soft">{END_LINE[lang]}</p>
        <nav
          aria-label={label("brief.otherEditions")}
          className="mt-6 flex flex-wrap justify-between gap-3 border-t border-rule pt-3 font-mono text-[12px] uppercase tracking-[0.08em]"
        >
          {prevDate === null ? <span /> : (
            <Link href={editionPath(prevDate)} className="tap inline-flex flex-col justify-center">
              <span className="text-muted">← {label("brief.older")}</span>
              <span>{longDateText(prevDate)[lang]}</span>
            </Link>
          )}
          {nextDate === null ? null : (
            <Link href={editionPath(nextDate)} className="tap inline-flex flex-col justify-center text-right">
              <span className="text-muted">{label("brief.newer")} →</span>
              <span>{longDateText(nextDate)[lang]}</span>
            </Link>
          )}
        </nav>
      </div>
    </article>
  );
}
