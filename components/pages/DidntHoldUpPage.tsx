// What didn't hold up (SPEC §6 `/didnt-hold-up`): the findings now Disputed or Retracted, newest change first, each with its kicker row (the
// finding page's `KickerRow`, as the finding's own page draws it, with the maker `chipMakers()` leaves it; the ladder bar shows the brick chip for the fall),
// what happened (the note of the entry that put it there and the source it cites, as a link to the primary record) and its rung history in full
// (`RungHistory`). Everything a `removed` correction took shows `REMOVED_TEXT`, as on the finding's own page: the title, the note, the source's
// words and address, and what the history prints (the finding's `removedPaths` go to `RungHistory` as `FindingPage` passes them). "Now" is the
// rung as `filedFinding()` files it; a finding that climbed back is not here. Empty state `empty.didntHoldUp`: "Nothing
// has fallen yet." The title, the note and the source's words are untrusted text, through `PlainText`; the source is an `ExternalLink`. The title's
// link carries the 44 px tap class itself, so the touch target is the link's and not its heading's.
//
// New for this project; Cyber's disputes page has no counterpart.
import Link from "next/link";
import { KickerRow } from "@/components/finding/KickerRow";
import { removedPathsByFinding } from "@/components/finding/props";
import { RungHistory } from "@/components/finding/RungHistory";
import { checkerEntries, entryRoutes, findingRoute } from "@/components/finding/route";
import { goDeeperShown, l10nOrRemoved } from "@/components/finding/text";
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
  const removed = removedPathsByFinding(content.corrections);
  const checkers = checkerEntries();
  // The route is read from the stored finding, as the finding's own page reads it.
  const stored = new Map(content.findings.map((f) => [f.id, f]));
  return (
    <div className="column">
      <PageHeader title={pageText("nav.didntHoldUp", lang)}>{cases.length > 0 ? pageText("fell.intro", lang) : null}</PageHeader>
      {cases.length === 0 ? (
        <Empty>{pageText("empty.didntHoldUp", lang)}</Empty>
      ) : (
        <ol className="space-y-8">
          {cases.map(({ finding, entry, source }) => {
            const removedPaths = removed.get(finding.id) ?? [];
            const storedFinding = stored.get(finding.id) ?? finding;
            const note = entry.note === null ? null : l10nOrRemoved(entry.note, `rung_history.${finding.rung_history.indexOf(entry)}.note`, removedPaths);
            const shown = source === null ? null : goDeeperShown({ finding, goDeeper: [source], removedPaths }, lang)[0]!;
            return (
              <li key={finding.id} id={finding.id} className="border-t border-rule pt-3">
                <p className="kicker"><time dateTime={entry.date}>{fellSince(entry.date)[lang]}</time></p>
                <h2 className="display mt-1 text-[22px] leading-snug">
                  <Link href={findingPath(finding.id)} className="tap flex items-center">
                    <PlainText text={t(l10nOrRemoved(finding.title, "title", removedPaths), lang)} />
                  </Link>
                </h2>
                <KickerRow finding={finding} route={findingRoute(storedFinding, content.corrections, checkers)} maker={makers.get(finding.id) ?? null} lang={lang} className="mt-2" />
                <div className="mt-4">
                  <h3 className="explainer-label">{pageText("fell.happened", lang)}</h3>
                  {note === null ? null : <p className="prose-serif mt-1"><PlainText text={t(note, lang)} /></p>}
                  {shown === null ? null : (
                    <p className="mt-1 text-[14px] leading-[24px] text-soft">
                      {pageText("fell.source", lang)}: <PlainText text={sourceLine(shown.kind, shown.publisher, lang)} />
                      {" · "}
                      <ExternalLink href={shown.url}><PlainText text={shown.title} /></ExternalLink>
                    </p>
                  )}
                </div>
                <div className="mt-4">
                  <h3 className="explainer-label">{pageText("finding.ladderHistory", lang)}</h3>
                  <RungHistory finding={finding} routes={entryRoutes(storedFinding, content.corrections, checkers)} lang={lang} removedPaths={removedPaths} />
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
