// Strongest evidence against (SPEC §7 "BriefView and section order", the last part of `#review`): the week's setbacks, falls and counter-
// evidence. It shows the text (a counted model field, which reads `NONE_FOUND` when the week has no setback and no fall), then a link to
// each finding in `review.setbacks`, then `review.fell`, then the other `finding_ids`, each finding once, and then its sources: the
// brief sources the text rests on, each as a line with its title, publisher and kind and its `[n]` number. A finding or source the
// loader did not keep is left out.
//
// New for this project; Cyber has no counterpart.
import type { FindingView } from "@/components/finding/props";
import { Counted } from "@/components/ui/Counted";
import { t, type Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";
import type { WeekReview } from "@/lib/schema/brief";
import type { BriefSource } from "@/lib/schema/common";
import { BriefSourceLine, FindingLinkList, SourceRefs, type SourceIndex } from "./brief-parts";

export interface StrongestAgainstProps {
  review: Pick<WeekReview, "strongest_against" | "setbacks" | "fell">;
  findings: Readonly<Record<string, FindingView>>;
  sourcesById: Readonly<Record<string, BriefSource>>;
  index: SourceIndex;
  lang: Lang;
}

/** The finding ids the block links, each once: the setbacks, then the falls, then the evidence's other findings. */
export function againstIds(review: Pick<WeekReview, "strongest_against" | "setbacks" | "fell">): string[] {
  return [...new Set([...review.setbacks, ...review.fell, ...review.strongest_against.finding_ids])];
}

export function StrongestAgainst({ review, findings, sourcesById, index, lang }: StrongestAgainstProps) {
  const against = review.strongest_against;
  const sources = [...new Set(against.source_ids)].flatMap((id) => (Object.hasOwn(sourcesById, id) ? [sourcesById[id]!] : []));
  const linked = againstIds(review).filter((id) => Object.hasOwn(findings, id));
  return (
    <div id="strongest-against">
      <h3 className="kicker mb-2 text-fg">{pageText("review.against", lang)}</h3>
      <p className="prose-serif [text-wrap:pretty]"><Counted text={t(against.text, lang)} /></p>
      {linked.length === 0 ? null : (
        <div className="mt-3">
          <FindingLinkList ids={linked} findings={findings} lang={lang} />
        </div>
      )}
      {sources.length === 0 ? null : (
        <div className="mt-4">
          <p className="kicker">{pageText("brief.sources", lang)}</p>
          <ul className="mt-1 flex flex-col">
            {sources.map((source) => (
              <li key={source.id} className="border-b border-dotted border-line py-2 text-[14px] leading-[24px]">
                <BriefSourceLine source={source} lang={lang} />
                <SourceRefs ids={[source.id]} index={index} lang={lang} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
