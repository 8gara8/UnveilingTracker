// The Ledger filtered by one facet (SPEC §6 `/ledger/[facet]/[value]`): `field/<id>`, `rung/<id>`, `role/<id>` or `year/<yyyy>`, a static page
// for each value that at least one finding has, so a link can be shared and no script runs. The findings are those whose filed value for
// the facet is `value` (`findingsForFacet()`: a finding whose `field` a correction changed is on its new field's page and not on its old
// one's), newest first. Under the heading, a "Browse by" section lists the other values of the same facet, with this one marked (so the headings run h1,
// h2, h3), and a link leads back to every finding. The heading is `facetHeading()` ("Field: Biology and medicine"); a value that is none of the facet's gets its raw text, and no list.
//
// New for this project; Cyber's Items page (a client filter over every item) has no counterpart.
import Link from "next/link";
import { Empty, PageHeader, Section } from "@/components/layout/chrome";
import { FacetNav } from "@/components/pages/FacetNav";
import { FindingList } from "@/components/pages/FindingList";
import { facetGroups } from "@/components/pages/ledger-data";
import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import { facetHeading, findingCount, pageText, type Facet } from "@/lib/page-text";
import { facetLabel, findingsForFacet } from "@/lib/site-data";

export interface FacetPageProps {
  content: Content;
  facet: Facet;
  value: string;
  lang: Lang;
}

export function FacetPage({ content, facet, value, lang }: FacetPageProps) {
  const label = facetLabel(facet, value);
  const findings = findingsForFacet(content, facet, value);
  const group = facetGroups(content).filter((g) => g.facet === facet);
  return (
    <div className="column">
      <PageHeader title={label === null ? value : facetHeading(facet, label)[lang]}>
        <span>{findingCount(findings.length)[lang]}</span>
        {" · "}
        <Link href="/ledger">{pageText("ledger.all", lang)}</Link>
      </PageHeader>
      {findings.length === 0 ? (
        <Empty>{pageText("empty.ledger", lang)}</Empty>
      ) : (
        <>
          <Section id="browse" title={pageText("ledger.browse", lang)}>
            <FacetNav groups={group} current={{ facet, value }} lang={lang} />
          </Section>
          <div className="mt-6"><FindingList findings={findings} corrections={content.corrections} stored={content.findings} lang={lang} /></div>
        </>
      )}
    </div>
  );
}
