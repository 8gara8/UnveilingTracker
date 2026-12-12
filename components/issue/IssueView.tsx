// One issue (SPEC §7 "IssueView and the issue pages", §4.16): the masthead (`IssueMasthead`, no `StaleBanner`), then, with these ids and in this order, `#week`,
// `#developments` (one article for each development, anchored by its finding's id), `#ladder` (four groups by the new rung: Checked, Confirmed or Applied,
// Disputed or Retracted, and other moves; left out in a special issue, which has no ladder), `#waiting` (the big claims waiting, with "and N more" past the
// list), `#trend` (the text, the chart in the one dark panel and the link to Trends), `#learn` (the Learn piece's card), `#didnt-hold` (`NONE_FOUND` when
// nothing fell), `#corrections` (a banner for each correction that names the issue), then the links to the older and newer issue across both formats. An
// issue has no `#sources`: it holds no sources of its own (§4.16). A section with nothing to show is left out, except `#week`, `#trend` and `#didnt-hold`;
// a finding the loader did not keep is left out wherever the issue names it, never shown as a bare id. `DISCLOSURE` follows each section whose path the
// issue's `disclosure` lists (`week`, `trend`, `developments.<i>`, `didnt_hold.<i>`, the index being the stored one). Prose sits in the 640 px `.column`
// and the trend chart's panel is a `.column` of its own, outside the section's prose, as the Monday review draws its charts (Appendix A.6). Every stored
// text goes through `PlainText`, every fixed word comes from lib/page-text.ts and lib/vocab.ts, and a development's words and the waiting sentence are printed
// as stored. A server component, no state.
//
// New for this project; Cyber has no counterpart (components/brief/BriefView.tsx is the pattern).
import Link from "next/link";
import { ClimbedOrFell } from "@/components/brief/ClimbedOrFell";
import { findingTitle, paragraphsOf, viewOf } from "@/components/brief/brief-parts";
import { IssueTrendChart } from "@/components/charts/IssueTrendChart";
import { CorrectionBanner } from "@/components/finding/CorrectionBanner";
import { LadderBar } from "@/components/finding/LadderBar";
import { Disclosure } from "@/components/finding/parts";
import { Section } from "@/components/layout/chrome";
import { LearnCard } from "@/components/learn/LearnCard";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import { andMore, pageText } from "@/lib/page-text";
import { isFellRung } from "@/lib/rungs";
import type { Rung, TrendChart } from "@/lib/schema/common";
import type { IssueRungMove } from "@/lib/schema/issue";
import { findingPath, issuePath } from "@/lib/site";
import { NONE_FOUND } from "@/lib/vocab";
import { IssueMasthead } from "./IssueMasthead";
import { DevelopmentArticle, WaitingRows } from "./parts";
import type { IssueLink, IssueViewProps } from "./props";

export type { IssueViewProps } from "./props";

/** The four groups of `#ladder` (§7), each the label key and the rungs a move to it lands on; a group with no move is left out. */
export const LADDER_GROUPS = [
  { key: "issue.ladderChecked", to: ["checked"] },
  { key: "issue.ladderConfirmed", to: ["confirmed", "applied"] },
  { key: "issue.ladderFell", to: ["disputed", "retracted"] },
  { key: "issue.ladderOther", to: ["claimed", "preprint"] },
] as const satisfies readonly { key: Parameters<typeof pageText>[0]; to: readonly Rung[] }[];

/** The place on `/trends` of each chart an issue's trend may draw (the ids of components/pages/TrendsPage.tsx). */
export const TREND_ANCHORS: Record<TrendChart, string> = {
  pace: "#pace",
  check_speed: "#check-speed",
  landmarks: "#landmarks-section",
  hold: "#hold-section",
  counters: "#counters-section",
};

/** The older or newer issue as a link: "← Older issue" or "Newer issue →" over the issue's title. */
function IssueNav({ older, newer, lang }: { older: IssueLink | null; newer: IssueLink | null; lang: Lang }) {
  return (
    <nav
      aria-label={pageText("issue.otherIssues", lang)}
      className="mt-6 flex flex-wrap justify-between gap-3 border-t border-rule pt-3 font-mono text-[12px] uppercase tracking-[0.08em]"
    >
      {older === null ? <span /> : (
        <Link href={issuePath(older.id)} className="tap inline-flex flex-col justify-center">
          <span className="text-muted">← {pageText("issue.older", lang)}</span>
          <span>{older.title[lang]}</span>
        </Link>
      )}
      {newer === null ? null : (
        <Link href={issuePath(newer.id)} className="tap inline-flex flex-col justify-center text-right">
          <span className="text-muted">{pageText("issue.newer", lang)} →</span>
          <span>{newer.title[lang]}</span>
        </Link>
      )}
    </nav>
  );
}

export function IssueView({ lang, issue, findings, filed, corrections, chart, learn, older, newer }: IssueViewProps) {
  const label = (key: Parameters<typeof pageText>[0]): string => pageText(key, lang);
  const special = issue.format === "special";
  const developments = issue.developments.flatMap((development, index) => {
    const view = viewOf(findings, development.finding_id);
    const filedOn = Object.hasOwn(filed, development.finding_id) ? filed[development.finding_id] : undefined;
    return view === undefined || filedOn === undefined ? [] : [{ development, index, view, filed: filedOn }];
  });
  const moves = issue.ladder.filter((move) => viewOf(findings, move.finding_id) !== undefined);
  const groups = LADDER_GROUPS.map((group) => ({ key: group.key, moves: moves.filter((move) => (group.to as readonly Rung[]).includes(move.to)) }))
    .filter((group) => group.moves.length > 0);
  const waiting = issue.waiting.flatMap((id) => viewOf(findings, id) ?? []);
  const more = issue.waiting_total - issue.waiting.length;
  const fell = issue.didnt_hold.flatMap((entry, index) => {
    const view = viewOf(findings, entry.finding_id);
    return view === undefined ? [] : [{ entry, index, view }];
  });
  const trendHref = issue.trend.chart === null ? "/trends" : `/trends${TREND_ANCHORS[issue.trend.chart]}`;

  return (
    <article>
      <div className="column">
        <IssueMasthead issue={issue} lang={lang} />
      </div>

      <Section id="week" title={label(special ? "issue.special" : "issue.week")} className="column">
        <div className="flex flex-col gap-4">
          {paragraphsOf(t(issue.week, lang)).map((paragraph, i) => (
            <p key={i} className="prose-serif [text-wrap:pretty]"><PlainText text={paragraph} /></p>
          ))}
        </div>
        {issue.disclosure.includes("week") ? <Disclosure lang={lang} className="mt-2" /> : null}
      </Section>

      {developments.length === 0 ? null : (
        <Section id="developments" title={label("issue.developments")} className="column">
          <div className="flex flex-col gap-10">
            {developments.map((row) => (
              <DevelopmentArticle
                key={row.development.finding_id} development={row.development} view={row.view} filed={row.filed} special={special}
                disclosed={issue.disclosure.includes(`developments.${row.index}`)} lang={lang}
              />
            ))}
          </div>
        </Section>
      )}

      {special || groups.length === 0 ? null : (
        <Section id="ladder" title={label("issue.ladder")} className="column">
          <div className="flex flex-col gap-6">
            {groups.map((group) => (
              <div key={group.key}>
                <h3 className="kicker mb-1 text-fg">{label(group.key)}</h3>
                <ClimbedOrFell changes={group.moves as IssueRungMove[]} findings={findings} lang={lang} />
              </div>
            ))}
          </div>
        </Section>
      )}

      {waiting.length === 0 ? null : (
        <Section id="waiting" title={label("issue.waiting")} className="column">
          <WaitingRows views={waiting} lang={lang} />
          {more > 0 ? <p className="mt-3 text-[14px] leading-[24px] text-soft">{andMore(more)[lang]}</p> : null}
        </Section>
      )}

      <section id="trend" className="mt-9">
        <div className="column">
          <h2 className="mb-4 flex items-baseline gap-3 border-t border-rule pt-2">
            <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.22em] text-fg">{label("issue.trend")}</span>
          </h2>
          <div className="flex flex-col gap-4">
            {paragraphsOf(t(issue.trend.text, lang)).map((paragraph, i) => (
              <p key={i} className="prose-serif [text-wrap:pretty]"><PlainText text={paragraph} /></p>
            ))}
          </div>
          {issue.disclosure.includes("trend") ? <Disclosure lang={lang} className="mt-2" /> : null}
        </div>
        {issue.trend.chart === null || chart === null ? null : (
          <div className="mt-6">
            <IssueTrendChart chart={issue.trend.chart} data={chart} lang={lang} />
          </div>
        )}
        <div className="column">
          <p className="mt-4">
            <Link href={trendHref} className="tap inline-flex items-center text-[14px] font-semibold text-fg">
              {label("issue.toTrends")}<span aria-hidden="true">{" →"}</span>
            </Link>
          </p>
        </div>
      </section>

      {learn === null ? null : (
        <Section id="learn" title={label("issue.learn")} className="column">
          <LearnCard piece={learn} lang={lang} />
        </Section>
      )}

      <Section id="didnt-hold" title={label(special ? "issue.didntHold" : "review.fell")} className="column">
        {fell.length === 0 ? (
          <p className="text-[15px] leading-[24px] text-soft">{NONE_FOUND[lang]}</p>
        ) : (
          <ul className="flex flex-col">
            {fell.map(({ entry, index, view }) => {
              // The chip shows the fall this issue records: the new rung of the finding's move to disputed or retracted, else the rung it stands at.
              const move = issue.ladder.find((m) => m.finding_id === entry.finding_id && isFellRung(m.to));
              return (
                <li key={entry.finding_id} className="border-b border-dotted border-line py-3">
                  <Link href={findingPath(entry.finding_id)} className="display tap flex items-center text-[19px] leading-snug">
                    <PlainText text={findingTitle(view, lang)} />
                  </Link>
                  <div className="mt-1"><LadderBar rung={move?.to ?? view.finding.rung} route={move === undefined ? view.route : move.route} lang={lang} /></div>
                  <p className="mt-2 max-w-[72ch] text-[15px] leading-[1.6]"><PlainText text={t(entry.text, lang)} /></p>
                  {issue.disclosure.includes(`didnt_hold.${index}`) ? <Disclosure lang={lang} className="mt-2" /> : null}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {corrections.length === 0 ? null : (
        <Section id="corrections" title={label("brief.corrections")} className="column">
          <div className="flex flex-col gap-4">
            {corrections.map((c) => <CorrectionBanner key={c.id} correction={c} lang={lang} />)}
          </div>
        </Section>
      )}

      <div className="column">
        <IssueNav older={older} newer={newer} lang={lang} />
      </div>
    </article>
  );
}
