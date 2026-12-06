// STUB (foundation): lane pages replaces this file. The Ledger filtered by one facet: `/ledger/field/<id>`, `rung/<id>`, `role/<id>` or `year/<yyyy>` (SPEC §6 `/ledger/[facet]/[value]`).
//
// New for this project; Cyber has no counterpart.
import { PageHeader } from "@/components/layout/chrome";
import { Todo } from "@/components/ui/Todo";
import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import { facetHeading, type Facet } from "@/lib/page-text";
import { facetLabel } from "@/lib/site-data";

export interface FacetPageProps {
  content: Content;
  facet: Facet;
  value: string;
  lang: Lang;
}

export function FacetPage({ facet, value, lang }: FacetPageProps) {
  const label = facetLabel(facet, value);
  return (
    <div className="column">
      <PageHeader title={label === null ? value : facetHeading(facet, label)[lang]} />
      <Todo lane="pages" what={`FacetPage ${facet}/${value}`} />
    </div>
  );
}
