// Trends (SPEC §12.5 "The blocks", `#trends`; §12.4 "What Trends and the trend block show"): the trend block of the newest metrics file (`TrendBlock`: Pace A's stored
// sentence and its meaning, check speed with its meaning and the dated note, the counters), then the newest weekly issue's trend note under `front.issueTrend`, linked
// to `/issues/<id>#trend`, and `front.toTrends` linked to `/trends`. §12.5 owns the block's place only: the block's pieces are D's. With no metrics file loaded the block
// is the empty state `empty.trends`. The issue's note is the issue's own stored text; no other model text is printed here.
//
// New for this project; Cyber has no counterpart.
import Link from "next/link";
import { TrendBlock } from "@/components/charts/TrendBlock";
import { Section } from "@/components/layout/chrome";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";
import { issuePath } from "@/lib/site";
import type { FrontPageProps } from "./props";

export function TrendsBlock({ trend, lang }: { trend: FrontPageProps["trend"]; lang: Lang }) {
  return (
    <Section id="trends" title={pageText("front.trends", lang)} className="column">
      <TrendBlock data={trend.data} lang={lang} />
      {trend.issue === null ? null : (
        <div className="mt-6" data-issue-trend>
          <Link href={`${issuePath(trend.issue.id)}#trend`} className="tap explainer-label inline-flex items-center">{pageText("front.issueTrend", lang)}</Link>
          <p className="mt-1 max-w-[72ch] text-[15px] leading-[24px]"><PlainText text={t(trend.issue.text, lang)} /></p>
        </div>
      )}
      <p className="mt-4">
        <Link href="/trends" className="tap inline-flex items-center text-[14px] font-semibold text-fg">
          {pageText("front.toTrends", lang)}<span aria-hidden="true">{" →"}</span>
        </Link>
      </p>
    </Section>
  );
}
