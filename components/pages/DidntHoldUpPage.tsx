// What didn't hold up (SPEC §6 `/didnt-hold-up`): the findings now Disputed or Retracted, newest change first, each with its kicker row (the finding
// lane's `KickerRow`, as the finding's own page draws it, with the maker `chipMakers()` leaves it; the ladder bar shows the brick chip for the fall),
// what happened (the note of the entry that put it there and the source it cites, as a link to the primary record) and its rung history in full
// (`RungHistory`). "Now" is the rung as `filedFinding()` files it; a finding that climbed back is not here. Empty state `empty.didntHoldUp`: "Nothing
// has fallen yet." The title, the note and the source's words are untrusted text, through `PlainText`; the source is an `ExternalLink`. The title's
// link carries the 44 px tap class itself, so the touch target is the link's and not its heading's.
//
// New for this project; Cyber's disputes page has no counterpart.
import Link from "next/link";
import { KickerRow } from "@/components/finding/KickerRow";
import { RungHistory } from "@/components/finding/RungHistory";
import { Empty, PageHeader } from "@/components/layout/chrome";
import { fellCases } from "@/components/pages/fell-data";
import { chipMakers } from "@/components/pages/ledger-data";
import { ExternalLink } from "@/components/ui/ExternalLink";
import { PlainText } from "@/components/ui/PlainText";
import type { Content } from "@/lib/content";
import { t, type Lang } from "@/lib/i18n";
import { fellSince, pageText } from "@/lib/page-text";
import { findingPath } from "@/lib/site";
import { sourceLine } from "@/lib/sources";

export interface DidntHoldUpPageProps {
  content: Content;
  lang: Lang;
}

export function DidntHoldUpPage({ content, lang }: DidntHoldUpPageProps) {
  const cases = fellCases(content);
  const makers = chipMakers(cases.map((c) => c.finding), content.corrections);
  return (
    <div className="column">
      <PageHeader title={pageText("nav.didntHoldUp", lang)}>{cases.length > 0 ? pageText("fell.intro", lang) : null}</PageHeader>
      {cases.length === 0 ? (
        <Empty>{pageText("empty.didntHoldUp", lang)}</Empty>
      ) : (
        <ol className="space-y-8">
          {cases.map(({ finding, entry, source }) => (
            <li key={finding.id} id={finding.id} className="border-t border-rule pt-3">
              <p className="kicker"><time dateTime={entry.date}>{fellSince(entry.date)[lang]}</time></p>
              <h2 className="display mt-1 text-[22px] leading-snug">
                <Link href={findingPath(finding.id)} className="tap flex items-center"><PlainText text={t(finding.title, lang)} /></Link>
              </h2>
              <KickerRow finding={finding} maker={makers.get(finding.id) ?? null} lang={lang} className="mt-2" />
              <div className="mt-4">
                <h3 className="explainer-label">{pageText("fell.happened", lang)}</h3>
                {entry.note === null ? null : <p className="prose-serif mt-1"><PlainText text={t(entry.note, lang)} /></p>}
                {source === null ? null : (
                  <p className="mt-1 text-[14px] text-soft">
                    {pageText("fell.source", lang)}: <PlainText text={sourceLine(source.kind, source.publisher, lang)} />
                    {" · "}
                    <ExternalLink href={source.url}><PlainText text={source.title} /></ExternalLink>
                  </p>
                )}
              </div>
              <div className="mt-4">
                <h3 className="explainer-label">{pageText("finding.ladderHistory", lang)}</h3>
                <RungHistory finding={finding} lang={lang} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
