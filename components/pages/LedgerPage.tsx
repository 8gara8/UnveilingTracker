// The Ledger (SPEC §6 `/ledger`): every finding, newest first, grouped by year (the year of its id), with the facet links ("Browse by": field,
// rung, AI role and year, each a static page of its own). Every finding is read as `filedFinding()` files it on the newest edition's date.
// Empty state `empty.ledger`: "No findings yet." The page's one `h1` is the tab's label; the line under it is `ledgerLine()`.
//
// New for this project; Cyber's Items page (a client filter over every item) has no counterpart.
import { Empty, PageHeader, Section } from "@/components/layout/chrome";
import { FacetNav } from "@/components/pages/FacetNav";
import { FindingList } from "@/components/pages/FindingList";
import { facetGroups, groupByYear } from "@/components/pages/ledger-data";
import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import { findingCount, ledgerLine, pageText, yearLabel } from "@/lib/page-text";
import { filedFindingsNewestFirst } from "@/lib/site-data";

export interface LedgerPageProps {
  content: Content;
  lang: Lang;
}

export function LedgerPage({ content, lang }: LedgerPageProps) {
  const findings = filedFindingsNewestFirst(content);
  return (
    <div className="column">
      <PageHeader title={pageText("nav.ledger", lang)}>{findings.length > 0 ? ledgerLine(findings.length)[lang] : null}</PageHeader>
      {findings.length === 0 ? (
        <Empty>{pageText("empty.ledger", lang)}</Empty>
      ) : (
        <>
          <Section id="browse" title={pageText("ledger.browse", lang)}>
            <FacetNav groups={facetGroups(content)} current={null} lang={lang} />
          </Section>
          {groupByYear(findings).map((group) => (
            <Section key={group.year} id={`year-${group.year}`} title={yearLabel(group.year)[lang]} right={findingCount(group.findings.length)[lang]}>
              <FindingList findings={group.findings} corrections={content.corrections} stored={content.findings} lang={lang} />
            </Section>
          ))}
        </>
      )}
    </div>
  );
}
