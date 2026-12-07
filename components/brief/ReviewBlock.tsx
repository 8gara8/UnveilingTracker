// The Monday review (SPEC §7 "BriefView and section order", `#review`), in order: the big picture (each paragraph a counted span), the
// most remarkable finding (its card and its note, left out when `remarkable` is null, §4.5), the charts (`MondayCharts`, the one dark
// panel, drawn in the same 640 px `.column` as the prose, SPEC Appendix A.6), the field counts (`<n> reported, <m> counted` for each field, then
// the note that says what the two mean), What didn't hold up this week (a link to each finding that fell, or `NONE_FOUND`), and
// `StrongestAgainst`; `DISCLOSURE` closes the section when the brief's `disclosure` lists `review`. Each part sits in a 640 px
// `.column` (the panel is a `.column` itself), inside the section's box, which is the page frame's width. The heading is `Section`'s of
// components/layout/chrome.tsx in the same classes (a test pins that), written here only because `Section` puts its children in one box.
//
// New for this project; Cyber has no counterpart (its Gap panel is the pattern for the dark panel of the charts).
import type { ReactNode } from "react";
import { MondayCharts } from "@/components/charts/MondayCharts";
import type { ChartData } from "@/components/charts/props";
import { Disclosure } from "@/components/finding/parts";
import type { FindingView } from "@/components/finding/props";
import { Counted } from "@/components/ui/Counted";
import { t, type Lang } from "@/lib/i18n";
import { fieldCount, pageText } from "@/lib/page-text";
import type { WeekReview } from "@/lib/schema/brief";
import type { BriefSource } from "@/lib/schema/common";
import { FIELD_INFO, NONE_FOUND } from "@/lib/vocab";
import { FindingCard, FindingLinkList, paragraphsOf, viewOf, type SourceIndex } from "./brief-parts";
import { StrongestAgainst } from "./StrongestAgainst";

export interface ReviewBlockProps {
  review: WeekReview;
  findings: Readonly<Record<string, FindingView>>;
  /** The edition's charts, or null when its metrics file is not loaded (the charts are then left out). */
  charts: ChartData | null;
  sourcesById: Readonly<Record<string, BriefSource>>;
  index: SourceIndex;
  /** `brief.disclosure`. */
  disclosure: readonly string[];
  lang: Lang;
}

/** An `h3` that names a part of the review, as the labels of `Section` are but one level down. */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-8 first:mt-0">
      <h3 className="kicker mb-2 text-fg">{title}</h3>
      {children}
    </div>
  );
}

export function ReviewBlock({ review, findings, charts, sourcesById, index, disclosure, lang }: ReviewBlockProps) {
  const remarkable = review.remarkable === null ? undefined : { note: review.remarkable.note, view: viewOf(findings, review.remarkable.finding_id) };
  const fellShown = review.fell.some((id) => viewOf(findings, id) !== undefined);
  return (
    <section id="review" className="mt-9">
      <div className="column">
        <h2 className="mb-4 flex items-baseline gap-3 border-t border-rule pt-2">
          <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.22em] text-fg">{pageText("brief.review", lang)}</span>
        </h2>
        <Part title={pageText("review.bigPicture", lang)}>
          <div className="flex flex-col gap-4">
            {paragraphsOf(t(review.big_picture, lang)).map((paragraph, i) => (
              <p key={i} className="prose-serif [text-wrap:pretty]"><Counted text={paragraph} /></p>
            ))}
          </div>
        </Part>
        {remarkable?.view === undefined ? null : (
          <Part title={pageText("review.remarkable", lang)}>
            <FindingCard view={remarkable.view} lang={lang} as="h4">
              <p className="prose-serif mt-3 [text-wrap:pretty]"><Counted text={t(remarkable.note, lang)} /></p>
            </FindingCard>
          </Part>
        )}
      </div>
      {charts === null ? null : (
        <div className="mt-8">
          <div className="column">
            <h3 className="kicker mb-2 text-fg">{pageText("review.charts", lang)}</h3>
          </div>
          <MondayCharts data={charts} lang={lang} />
        </div>
      )}
      <div className="column">
        <div className="mt-8">
          <h3 className="kicker mb-2 text-fg">{pageText("review.fieldCounts", lang)}</h3>
          <ul className="flex flex-col">
            {review.field_counts.map((row) => (
              <li key={row.field} className="flex items-baseline justify-between gap-4 border-b border-dotted border-line py-2 text-[15px] leading-[24px]">
                <span>{FIELD_INFO[row.field][lang]}</span>
                <span className="font-mono text-[13px] tabular-nums text-soft">{fieldCount(row.reported, row.counted)[lang]}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[13px] leading-[1.5] text-muted">{pageText("review.countedNote", lang)}</p>
        </div>
        {review.fell.length === 0 || fellShown ? (
          <Part title={pageText("review.fell", lang)}>
            {review.fell.length === 0 ? (
              <p className="text-[15px] text-soft">{NONE_FOUND[lang]}</p>
            ) : (
              <FindingLinkList ids={review.fell} findings={findings} lang={lang} />
            )}
          </Part>
        ) : null}
        <div className="mt-8">
          <StrongestAgainst review={review} findings={findings} sourcesById={sourcesById} index={index} lang={lang} />
        </div>
        {disclosure.includes("review") ? <Disclosure lang={lang} className="mt-2" /> : null}
      </div>
    </section>
  );
}
