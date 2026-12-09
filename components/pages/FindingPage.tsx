// A finding in full (SPEC §7 "FindingPage", §7 "BriefView and section order" (KickerRow, LadderBar, OpenBadge), §6 route `/findings/[id]`), in the spec's order: the title (`h1`) with its kind
// and, on a catch-up finding, the catch-up line, the kicker row (field code, significance, AI role, ladder with its route badge, the Open badge), the
// "Big if it holds" line while the claim waits, all six explainer parts, the figure when it may be shown, Go deeper, `DISCLOSURE` when the
// finding mentions Anthropic or Claude; then How sure we are, in full (the ladder history as a dated list with each entry's route and source, the
// finding's released code, data or weights, the AI evidence quotes, the reactions with who and where); Since then (the dated notes); Corrections (a banner each, newest first); Reports (status and
// reason, no evidence link); the finding's terms; related findings; who did the work (names only, no country labels); the editions that
// reported it (briefs, day files and issues); "Report an error"; and the share address as plain text, not a link. A section with nothing to show is left out. The finding
// is read as `findingViewFor()` files it (SPEC §6: a correction of the field, significance, kind or AI role shows in the kicker). Every
// piece of text goes through `PlainText`; every fixed word through lib/page-text.ts or lib/vocab.ts. The page has no `header`, `footer` or `main`
// of its own: the frame (components/layout/PageFrame.tsx) has the one of each. Props: components/finding/props.ts.
//
// Cyber's components/pages/ItemPage.tsx at the fork commit 3ced1fb, adapted: the page header with one `h1`, the ruled `Section`s and the
// dated lists are Cyber's pattern; the sections themselves, the figure, the corrections and reports, the language prop and the share
// address are this project's, and there is no hold-back state, timeline or record links.
import { Dateline, Section } from "@/components/layout/chrome";
import { Explainer } from "@/components/finding/Explainer";
import { FigureBlock } from "@/components/finding/FigureBlock";
import { CorrectionBanner } from "@/components/finding/CorrectionBanner";
import { KickerRow } from "@/components/finding/KickerRow";
import { BigIfHolds, CatchUpLine, ReleasedList } from "@/components/finding/page-lines";
import { ReportErrorLink } from "@/components/finding/ReportErrorLink";
import { RungHistory } from "@/components/finding/RungHistory";
import { Disclosure, L10nText } from "@/components/finding/parts";
import {
  AiEvidence, EditionsList, Reactions, RelatedList, ReportsList, SinceThen, TermsList, WhoList,
} from "@/components/finding/page-parts";
import { termRefs, type FindingPageProps } from "@/components/finding/props";
import { anchoredBefore } from "@/components/finding/source-anchors";
import { goDeeperShown, l10nOrRemoved, makerShown } from "@/components/finding/text";
import { KIND_INFO, EXPLAINER_PARTS } from "@/lib/vocab";
import { pageText } from "@/lib/page-text";

/** A small heading inside a section: the explainer label's style, an `h3` so that the page's outline stays h1, h2, h3. */
function SubHeading({ children }: { children: string }) {
  return <h3 className="explainer-label mb-2 mt-5 first:mt-0">{children}</h3>;
}

export function FindingPage({ view, shareUrl, lang }: FindingPageProps) {
  const { finding, removedPaths } = view;
  // Each source the page cites gets one anchor, at the first list that prints it (components/finding/source-anchors.ts).
  const anchored = anchoredBefore(finding, view.goDeeper.map((s) => s.id));
  return (
    <article className="column">
      <div className="mb-6">
        <Dateline>{KIND_INFO[finding.kind][lang]}</Dateline>
        <CatchUpLine finding={finding} reported={view.reported} lang={lang} className="mt-2" />
        <h1 className="brief-h1 mt-2"><L10nText value={l10nOrRemoved(finding.title, "title", removedPaths)} lang={lang} /></h1>
        <KickerRow finding={finding} route={view.route} maker={makerShown(view)} lang={lang} className="mt-3" />
        <BigIfHolds finding={finding} removedPaths={removedPaths} lang={lang} />
      </div>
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
      {finding.disclosure ? <Disclosure lang={lang} /> : null}

      <Section id="how-sure" title={pageText("finding.howSureFull", lang)}>
        <SubHeading>{pageText("finding.ladderHistory", lang)}</SubHeading>
        <RungHistory finding={finding} routes={view.routes} lang={lang} findingId={finding.id} anchoredElsewhere={anchored.rungHistory} removedPaths={removedPaths} />
        <ReleasedList finding={finding} removedPaths={removedPaths} lang={lang} />
        {finding.ai.evidence.length === 0 ? null : (
          <>
            <SubHeading>{pageText("finding.aiEvidence", lang)}</SubHeading>
            <AiEvidence finding={finding} removedPaths={removedPaths} lang={lang} anchoredElsewhere={anchored.aiEvidence} />
          </>
        )}
        {finding.reactions.length === 0 ? null : (
          <>
            <SubHeading>{pageText("finding.reactions", lang)}</SubHeading>
            <Reactions finding={finding} removedPaths={removedPaths} lang={lang} anchoredElsewhere={anchored.reactions} />
          </>
        )}
      </Section>

      {finding.since_then.length === 0 ? null : (
        <Section id="since-then" title={pageText("finding.sinceThen", lang)}>
          <SinceThen finding={finding} removedPaths={removedPaths} lang={lang} anchoredElsewhere={anchored.sinceThen} />
        </Section>
      )}

      {view.corrections.length === 0 ? null : (
        <Section id="corrections" title={pageText("finding.corrections", lang)}>
          <div className="space-y-3">
            {view.corrections.map((c) => <CorrectionBanner key={c.id} correction={c} lang={lang} />)}
          </div>
        </Section>
      )}

      {view.reports.length === 0 ? null : (
        <Section id="reports" title={pageText("finding.reports", lang)}>
          <ReportsList reports={view.reports} lang={lang} />
        </Section>
      )}

      {view.terms.length === 0 ? null : (
        <Section id="terms" title={pageText("finding.terms", lang)}>
          <TermsList terms={view.terms} lang={lang} />
        </Section>
      )}

      {view.related.length === 0 ? null : (
        <Section id="related" title={pageText("finding.related", lang)}>
          <RelatedList related={view.related} lang={lang} />
        </Section>
      )}

      <Section id="who" title={pageText("finding.who", lang)}>
        <WhoList finding={finding} removedPaths={removedPaths} lang={lang} />
      </Section>

      {view.editions.length === 0 && view.issues.length === 0 ? null : (
        <Section id="editions" title={pageText("finding.briefs", lang)}>
          <EditionsList editions={view.editions} issues={view.issues} lang={lang} />
        </Section>
      )}

      <div className="mt-9 border-t border-rule pt-3">
        <ReportErrorLink findingId={finding.id} lang={lang} />
        <p className="mt-2 text-[13px] leading-[1.5] text-muted">
          {pageText("finding.share", lang)}
          {": "}
          <span className="font-mono text-[12px] [overflow-wrap:anywhere]">{shareUrl}</span>
        </p>
      </div>
    </article>
  );
}
