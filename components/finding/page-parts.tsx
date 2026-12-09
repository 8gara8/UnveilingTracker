// The parts only the finding page has (SPEC §7 "FindingPage"): the AI evidence quotes, the reactions with who and where, the dated notes of
// Since then, the reader reports with their status and reason, the finding's terms, its related findings, who did the work, the editions
// that reported it (briefs, day files and issues) and the share address. Each takes the finding or its resolved lists from `FindingView` and its `removedPaths`, so a path
// a `removed` correction names shows `REMOVED_TEXT` whatever the stored text holds (SPEC §4.10). Every piece of text goes through
// `PlainText`; every address through `ExternalLink` and `safeHref()`; no evidence link of a report is printed (SPEC §7). The three lists that
// cite sources carry the source's anchor `src-<finding id>-<source id>` at the first place the page prints it (./source-anchors.ts).
//
// New for this project; Cyber's components/pages/ItemPage.tsx at the fork commit 3ced1fb (its dated lists) is the pattern.
import Link from "next/link";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import { issueTitle, longDateText, pageText, reactionLine, reportStatus } from "@/lib/page-text";
import { editionPath, findingPath, glossaryPath, issuePath } from "@/lib/site";
import { termName } from "@/lib/site-data";
import { FORMAT_INFO, ISSUE_FORMAT_INFO, REPORT_KIND_INFO } from "@/lib/vocab";
import { L10nText, SourceRef } from "./parts";
import type { FindingView } from "./props";
import { claimSourceAnchor } from "./source-anchors";
import { dateIn, l10nOrRemoved, textOrRemoved } from "./text";

type View = Pick<FindingView, "finding" | "removedPaths">;

/**
 * What the three lists that cite sources (the AI evidence, the reactions and Since then) take besides their view: the source ids that the
 * lists above them on the page already anchor (`anchoredBefore()` of ./source-anchors.ts). Each list anchors, as `src-<finding id>-<source id>`,
 * every source it is the first on the page to print, so every source the page cites has one target (SPEC §6 "Link formats").
 */
export interface AnchorProps {
  anchoredElsewhere?: ReadonlySet<string>;
}

/** The quotes that show the AI role (`ai.evidence`), each with its source and a note when the source is the maker or a lab that benefits. */
export function AiEvidence({ finding, removedPaths, lang, anchoredElsewhere }: View & AnchorProps & { lang: Lang }) {
  const claimed = new Set<string>(anchoredElsewhere ?? []);
  return (
    <ul className="space-y-3">
      {finding.ai.evidence.map((e, i) => (
        <li key={i} className="text-[15px] leading-[24px]">
          <blockquote className="prose-serif text-soft"><q><PlainText text={textOrRemoved(e.quote, `ai.evidence.${i}.quote`, removedPaths, lang)} /></q></blockquote>
          <p id={claimSourceAnchor(claimed, finding.id, finding.sources, e.source_id)} className="mt-0.5 [overflow-wrap:anywhere]">
            <SourceRef sources={finding.sources} sourceId={e.source_id} removedPaths={removedPaths} lang={lang} />
            {e.from_claimant ? <span className="text-muted">{" · "}{pageText("finding.fromClaimant", lang)}</span> : null}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** The named scientists' own published reactions: who and where, the quote and the source. */
export function Reactions({ finding, removedPaths, lang, anchoredElsewhere }: View & AnchorProps & { lang: Lang }) {
  const claimed = new Set<string>(anchoredElsewhere ?? []);
  return (
    <ul className="space-y-3">
      {finding.reactions.map((r, i) => (
        <li key={i} className="text-[15px] leading-[24px]">
          <p className="font-semibold text-fg">
            <PlainText text={reactionLine(
              textOrRemoved(r.who, `reactions.${i}.who`, removedPaths, lang),
              textOrRemoved(r.affiliation, `reactions.${i}.affiliation`, removedPaths, lang),
            )[lang]} />
          </p>
          <blockquote className="prose-serif text-soft"><q><PlainText text={textOrRemoved(r.quote, `reactions.${i}.quote`, removedPaths, lang)} /></q></blockquote>
          <p id={claimSourceAnchor(claimed, finding.id, finding.sources, r.source_id)} className="mt-0.5 [overflow-wrap:anywhere]">
            <SourceRef sources={finding.sources} sourceId={r.source_id} removedPaths={removedPaths} lang={lang} />
          </p>
        </li>
      ))}
    </ul>
  );
}

/** The dated notes that came after publication (`since_then`), oldest first as stored, each with the sources that show it. */
export function SinceThen({ finding, removedPaths, lang, anchoredElsewhere }: View & AnchorProps & { lang: Lang }) {
  const claimed = new Set<string>(anchoredElsewhere ?? []);
  return (
    <ol className="space-y-4">
      {finding.since_then.map((note, i) => (
        <li key={i} className="text-[15px] leading-[24px]">
          <p><time dateTime={note.date} className="font-mono text-[12px] tracking-[0.04em] text-muted">{dateIn(note.date, lang)}</time></p>
          <p className="mt-0.5 text-soft"><L10nText value={l10nOrRemoved(note.text, `since_then.${i}.text`, removedPaths)} lang={lang} /></p>
          {note.source_ids.length === 0 ? null : (
            <p className="mt-0.5 [overflow-wrap:anywhere]">
              {note.source_ids.map((id, n) => (
                <span key={id} id={claimSourceAnchor(claimed, finding.id, finding.sources, id)}>
                  {n === 0 ? null : " · "}<SourceRef sources={finding.sources} sourceId={id} removedPaths={removedPaths} lang={lang} />
                </span>
              ))}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

/**
 * The reader reports on the finding: the kind of error the form named, the status and its date, and the reason when the report has one (an
 * open report and one that JL closed have none). Never the report's evidence link, and never anything the reader typed.
 */
export function ReportsList({ reports, lang }: Pick<FindingView, "reports"> & { lang: Lang }) {
  return (
    <ul className="space-y-3">
      {reports.map((r) => (
        <li key={r.id} className="text-[15px] leading-[24px]">
          <p>
            <span className="font-mono text-[12px] uppercase tracking-[0.08em] text-fg">{reportStatus(r.status)[lang]}</span>
            {" · "}
            <time dateTime={r.resolved_on ?? r.received.slice(0, 10)} className="font-mono text-[12px] tracking-[0.04em] text-muted">
              {dateIn(r.resolved_on ?? r.received.slice(0, 10), lang)}
            </time>
          </p>
          <p className="mt-0.5 text-soft">{REPORT_KIND_INFO[r.kind][lang]}</p>
          {r.reason === null ? null : <p className="mt-0.5 text-soft"><L10nText value={r.reason} lang={lang} /></p>}
        </li>
      ))}
    </ul>
  );
}

/** The glossary terms the finding defines: each term linked to its place on the Glossary, with its definition. */
export function TermsList({ terms, lang }: Pick<FindingView, "terms"> & { lang: Lang }) {
  // P4 builds the English site and reads no `zh` field (SPEC §0.4 row 345): a term is named through `termName()`, as `termRefs()` and the
  // glossary name it, and its definition is the English one.
  return (
    <dl className="space-y-3 text-[15px] leading-[24px]">
      {terms.map((term) => (
        <div key={term.id}>
          <dt className="font-semibold text-fg"><Link href={glossaryPath(term.id)}><PlainText text={t(termName(term), lang)} /></Link></dt>
          <dd className="m-0 text-soft"><PlainText text={term.en.definition} /></dd>
        </div>
      ))}
    </dl>
  );
}

/** The related findings, each as a link to its page with its title. */
export function RelatedList({ related, lang }: Pick<FindingView, "related"> & { lang: Lang }) {
  return (
    <ul className="space-y-1.5 text-[15px] leading-[24px]">
      {related.map((f) => (
        <li key={f.id}><Link href={findingPath(f.id)}><L10nText value={f.title} lang={lang} /></Link></li>
      ))}
    </ul>
  );
}

/** Who did the work: the names, nothing else (no country, no institution id; SPEC §7 "FindingPage"). */
export function WhoList({ finding, removedPaths, lang }: View & { lang: Lang }) {
  return (
    <ul className="space-y-1 text-[15px] leading-[24px]">
      {finding.who.map((w, i) => (
        <li key={i}><PlainText text={textOrRemoved(w.name, `who.${i}.name`, removedPaths, lang)} /></li>
      ))}
    </ul>
  );
}

/**
 * Where the finding was reported (SPEC §12.5 "Reported in"): the briefs and day files that show it and the issues that name it, newest first, each
 * linked: a brief or day file by its long date and its format label, an issue by `issueTitle()` and its format label. On one date an issue comes
 * before the brief or day file of that morning, since the issue is the product.
 */
export function EditionsList({ editions, issues, lang }: Pick<FindingView, "editions" | "issues"> & { lang: Lang }) {
  const rows = [
    ...issues.map((issue) => ({ key: `issue-${issue.id}`, date: issue.date, rank: 0, issue, edition: null })),
    ...editions.map((edition) => ({ key: `brief-${edition.date}`, date: edition.date, rank: 1, issue: null, edition })),
  ].sort((a, b) => (a.date === b.date ? a.rank - b.rank : a.date < b.date ? 1 : -1));
  return (
    <ul className="space-y-1.5 text-[15px] leading-[24px]">
      {rows.map((row) => (
        <li key={row.key}>
          {row.issue === null ? (
            <>
              <Link href={editionPath(row.edition.date)}>{longDateText(row.edition.date)[lang]}</Link>
              <span className="text-muted">{" · "}{FORMAT_INFO[row.edition.format][lang]}</span>
            </>
          ) : (
            <>
              <Link href={issuePath(row.issue.id)}>{issueTitle(row.issue)[lang]}</Link>
              <span className="text-muted">{" · "}{ISSUE_FORMAT_INFO[row.issue.format][lang]}</span>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
