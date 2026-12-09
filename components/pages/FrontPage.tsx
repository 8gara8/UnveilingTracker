// The front page (SPEC §7 "FrontPage and the front blocks"): above both orders the stale banner (the newest brief or day file, under today's rule), the page's one `h1`
// (`front.title`) and the week's span line (`frontSpan()`); then the eight blocks of a busy week (Lead, This week so far, Latest issue, On the ladder, Big claims,
// Trends, Learn something, AI landmarks) or the seven of a quiet one (the quiet line, Learn something, Trends, Big claims, Latest issue, On the ladder, AI landmarks).
// Each block is a `section` with its id and one `h2`; the findings inside are `h3`; a block with nothing to show keeps its heading and its empty line. Props:
// `frontPagePropsFor()` of components/front/props.ts; null props (no brief, day file or issue loaded) give `noEditionYet()` alone under the `h1`. A server component:
// the stale banner is the only client component it draws.
//
// New for this project; Cyber's `/` shows one brief and has no counterpart.
import type { ReactNode } from "react";
import { BigClaims } from "@/components/front/BigClaims";
import { Landmarks } from "@/components/front/Landmarks";
import { LatestIssue } from "@/components/front/LatestIssue";
import { LearnBlock } from "@/components/front/LearnBlock";
import { Lead } from "@/components/front/Lead";
import { OnTheLadder } from "@/components/front/OnTheLadder";
import type { FrontPageProps } from "@/components/front/props";
import { QuietLine } from "@/components/front/QuietLine";
import { ThisWeek } from "@/components/front/ThisWeek";
import { TrendsBlock } from "@/components/front/TrendsBlock";
import { Empty, PageHeader } from "@/components/layout/chrome";
import { StaleBanner } from "@/components/layout/StaleBanner";
import type { Lang } from "@/lib/i18n";
import { frontSpan, noEditionYet, pageText } from "@/lib/page-text";
import { STALE_AFTER } from "@/lib/site";

/** The ids of the blocks in each order (SPEC §7 "The two orders"). */
export const FRONT_ORDER = {
  busy: ["lead", "this-week", "latest-issue", "on-the-ladder", "big-claims", "trends", "learn", "landmarks"],
  quiet: ["quiet", "learn", "trends", "big-claims", "latest-issue", "on-the-ladder", "landmarks"],
} as const;

export interface FrontPageViewProps {
  /** `frontPagePropsFor()`'s result; null when nothing is loaded. */
  props: FrontPageProps | null;
  lang: Lang;
}

export function FrontPage({ props, lang }: FrontPageViewProps) {
  if (props === null) {
    return (
      <div className="column">
        <PageHeader title={pageText("front.title", lang)} />
        <Empty>{noEditionYet(STALE_AFTER)[lang]}</Empty>
      </div>
    );
  }
  const { week } = props;
  const blocks: Record<(typeof FRONT_ORDER)[keyof typeof FRONT_ORDER][number], ReactNode> = {
    lead: props.lead === null ? null : <Lead lead={props.lead} lang={lang} />,
    "this-week": <ThisWeek rows={props.thisWeek} week={week} lang={lang} />,
    quiet: <QuietLine week={week} screened={props.screened} alsoFiled={props.alsoFiled} lang={lang} />,
    "latest-issue": <LatestIssue issue={props.latest} lang={lang} />,
    "on-the-ladder": <OnTheLadder moves={props.moves} lang={lang} />,
    "big-claims": <BigClaims claims={props.claims} lang={lang} />,
    trends: <TrendsBlock trend={props.trend} lang={lang} />,
    learn: <LearnBlock piece={props.learn} lang={lang} />,
    landmarks: <Landmarks rows={props.landmarks} lang={lang} />,
  };
  return (
    <div>
      <div className="column">
        {props.stale === null ? null : <StaleBanner {...props.stale} />}
        <PageHeader title={pageText("front.title", lang)}>{frontSpan(week)[lang]}</PageHeader>
      </div>
      {FRONT_ORDER[props.order].map((id) => <div key={id} data-front-block={id}>{blocks[id]}</div>)}
    </div>
  );
}
