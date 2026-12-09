// The Sunday deep dive (SPEC §7 "DeepDive", `#deep-dive`): why this finding today (`deepdive.whyLabel`, then `whyToday()`: "New this week",
// "Anniversary" or "From the Ledger"), the deep dive's text with a paragraph break at each blank line (each paragraph a counted span,
// and the paragraphs add up to the text's words), the finding's card with the link to its page, the `[n]` numbers of the brief
// sources the text rests on, and `DISCLOSURE` when the brief's `disclosure` lists `deep_dive`. The caller leaves the whole section out
// when the finding is not one the loader kept, as the chat edition does: a text about a finding the site does not show would stand
// alone.
//
// New for this project; Cyber has no counterpart.
import Link from "next/link";
import { Disclosure } from "@/components/finding/parts";
import type { FindingView } from "@/components/finding/props";
import { findingLinkName, namedLink } from "@/components/finding/text";
import { Counted } from "@/components/ui/Counted";
import { t, type Lang } from "@/lib/i18n";
import { pageText, whyToday } from "@/lib/page-text";
import type { WeekdayBrief } from "@/lib/schema/brief";
import { findingPath } from "@/lib/site";
import { FindingCard, paragraphsOf, SourceRefs, type SourceIndex } from "./brief-parts";

export interface DeepDiveProps {
  dive: NonNullable<WeekdayBrief["deep_dive"]>;
  /** The deep dive's finding. */
  view: FindingView;
  index: SourceIndex;
  /** `brief.disclosure`. */
  disclosure: readonly string[];
  lang: Lang;
}

export function DeepDive({ dive, view, index, disclosure, lang }: DeepDiveProps) {
  const refs = [...new Set(dive.source_ids)].filter((id) => Object.hasOwn(index, id));
  return (
    <div>
      <p className="font-mono text-[12px] uppercase tracking-[0.08em]">
        <span className="text-muted">{pageText("deepdive.whyLabel", lang)}</span>
        {" · "}<span className="text-fg">{whyToday(dive.why_today)[lang]}</span>
      </p>
      <div className="mt-4 flex flex-col gap-4">
        {paragraphsOf(t(dive.text, lang)).map((paragraph, i) => (
          <p key={i} className="prose-serif [text-wrap:pretty]"><Counted text={paragraph} /></p>
        ))}
      </div>
      {refs.length === 0 ? null : (
        <p className="mt-4 text-[13px] leading-[24px] text-muted">
          <span className="kicker">{pageText("brief.sources", lang)}</span>{" "}
          <SourceRefs ids={refs} index={index} lang={lang} />
        </p>
      )}
      <div className="mt-6">
        <FindingCard view={view} lang={lang}>
          <p className="mt-3 text-[14px] leading-[24px]">
            <Link href={findingPath(view.finding.id)} aria-label={namedLink("finding.readFull", findingLinkName(view, lang), lang)}>{pageText("finding.readFull", lang)}</Link>
          </p>
        </FindingCard>
      </div>
      {disclosure.includes("deep_dive") ? <Disclosure lang={lang} className="mt-2" /> : null}
    </div>
  );
}
