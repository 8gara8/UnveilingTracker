// SPEC §6 route table, `/ledger/[facet]/[value]`: the Ledger filtered by one facet. Static params: `field/<id>`, `rung/<id>`, `role/<id>` and
// `year/<yyyy>` for each value with at least one finding, as the newest edition files the findings (`ledgerFacetParams()`); `dynamicParams`
// false, so any other pair renders the 404. Next.js 16 passes `params` as a Promise. Title: `facetHeading()` ("Field: Biology and
// medicine"). Owner: lane pages (a foundation stub of the shape).
//
// New for this project; Cyber has no counterpart.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FacetPage } from "@/components/pages/FacetPage";
import { loadContent } from "@/lib/content";
import { facetHeading, type Facet } from "@/lib/page-text";
import { ledgerFacetPath } from "@/lib/site";
import { facetLabel, isFacet, ledgerFacetParams } from "@/lib/site-data";
import { otherPageMetadata } from "@/lib/site-meta";

export const dynamicParams = false;

export function generateStaticParams(): { facet: Facet; value: string }[] {
  return ledgerFacetParams(loadContent());
}

type Props = { params: Promise<{ facet: string; value: string }> };

/** The facet and value of the route when the loaded content has such a page, else null. */
function known(facet: string, value: string): { facet: Facet; value: string } | null {
  if (!isFacet(facet)) return null;
  return ledgerFacetParams(loadContent()).some((p) => p.facet === facet && p.value === value) ? { facet, value } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { facet, value } = await params;
  const page = known(facet, value);
  const label = page === null ? null : facetLabel(page.facet, page.value);
  if (page === null || label === null) return {};
  return otherPageMetadata(facetHeading(page.facet, label).en, ledgerFacetPath(page.facet, page.value));
}

export default async function FacetRoute({ params }: Props) {
  const { facet, value } = await params;
  const page = known(facet, value);
  if (page === null) notFound();
  return <FacetPage content={loadContent()} facet={page.facet} value={page.value} lang="en" />;
}
