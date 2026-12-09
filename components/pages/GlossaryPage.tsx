// The Glossary (SPEC §6 `/glossary`): every term the loader kept, in the file's order (by id), each with its plain definition, the fields it
// belongs to, the finding that first used it (a link to its page, and the date) and the banners of the corrections on it (§4.10), newest
// first. Each term has the anchor `#<term id>` that an Explainer's Background links to (`glossaryPath()`). A term the loader left out for
// its own name (`hiddenTerms`) is not here, and so is not its id. English only in P4: no stored record's `zh` field is read (SPEC §0.4 row
// 345). Empty state `empty.glossary`: "No terms yet."
//
// New for this project; Cyber has no glossary.
import Link from "next/link";
import { CorrectionBanner } from "@/components/finding/CorrectionBanner";
import { removedPathsForFinding } from "@/components/finding/props";
import { dateIn, l10nOrRemoved } from "@/components/finding/text";
import { Empty, PageHeader } from "@/components/layout/chrome";
import { PlainText } from "@/components/ui/PlainText";
import { Tag } from "@/components/ui/Tag";
import type { Content } from "@/lib/content";
import { t, type Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";
import type { Term } from "@/lib/schema/glossary";
import { findingPath } from "@/lib/site";
import { correctionsForTerm, filedFindingById, termName } from "@/lib/site-data";
import { FIELD_INFO } from "@/lib/vocab";

export interface GlossaryPageProps {
  content: Content;
  lang: Lang;
}

/** One term: its name as a heading with the anchor, the definition, its fields, where it was first used and the banners of its corrections. */
function TermEntry({ content, term, lang }: { content: Content; term: Term; lang: Lang }) {
  const first = term.first_finding === null ? undefined : filedFindingById(content, term.first_finding);
  const corrections = correctionsForTerm(content, term.id);
  return (
    <article id={term.id} className="border-t border-line py-4">
      <h2 className="display text-[22px] leading-snug"><PlainText text={t(termName(term), lang)} /></h2>
      <p className="prose-serif mt-1"><PlainText text={term.en.definition} /></p>
      <ul className="mt-2 flex flex-wrap gap-2" aria-label={pageText("facet.field", lang)}>
        {term.fields.map((field) => <li key={field}><Tag>{FIELD_INFO[field][lang]}</Tag></li>)}
      </ul>
      <p className="mt-2 text-[14px] leading-[24px] text-soft">
        {pageText("glossary.firstUsed", lang)}{" "}
        {first === undefined ? null : (
          <>
            <Link href={findingPath(first.id)}><PlainText text={t(l10nOrRemoved(first.title, "title", removedPathsForFinding(content, first.id)), lang)} /></Link>
            {", "}
          </>
        )}
        <time dateTime={term.first_date}>{dateIn(term.first_date, lang)}</time>
      </p>
      {corrections.length === 0 ? null : (
        <div className="mt-3 space-y-3">
          {corrections.map((correction) => <CorrectionBanner key={correction.id} correction={correction} lang={lang} />)}
        </div>
      )}
    </article>
  );
}

export function GlossaryPage({ content, lang }: GlossaryPageProps) {
  return (
    <div className="column">
      <PageHeader title={pageText("nav.glossary", lang)}>{content.terms.length > 0 ? pageText("glossary.intro", lang) : null}</PageHeader>
      {content.terms.length === 0 ? (
        <Empty>{pageText("empty.glossary", lang)}</Empty>
      ) : (
        <div>
          {content.terms.map((term) => <TermEntry key={term.id} content={content} term={term} lang={lang} />)}
        </div>
      )}
    </div>
  );
}
