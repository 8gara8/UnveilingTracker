// SPEC §6 route table, `/findings/[id]`: one finding in full (`FindingPage`). Static params: each valid finding's id; `dynamicParams`
// false, so any other id renders the 404. Next.js 16 passes `params` as a Promise. Title: the finding's English title; description:
// its "What was found" first sentence (each `REMOVED_TEXT`, or none, once a `removed` correction names it, via `findingMetaText()`);
// Open Graph image `/og/findings/<id>`. Owner: lane finding.
//
// Cyber's app/items/[id]/page.tsx at the fork commit 3ced1fb, adapted: every loaded finding has a page, as Cyber's items that
// qualify do; the view is `findingViewFor()`.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { findingViewFor } from "@/components/finding/props";
import { findingMetaText } from "@/components/finding/text";
import { FindingPage } from "@/components/pages/FindingPage";
import { loadContent } from "@/lib/content";
import { findingPath, findingUrl, ogPath } from "@/lib/site";
import { pageMetadata } from "@/lib/site-meta";

export const dynamicParams = false;

export function generateStaticParams(): { id: string }[] {
  return loadContent().findings.map((f) => ({ id: f.id }));
}

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const view = findingViewFor(loadContent(), id);
  if (view === null) return {};
  const { page, first } = findingMetaText(view);
  return pageMetadata({
    page,
    path: findingPath(id),
    first,
    image: ogPath("findings", id),
    type: "article",
  });
}

export default async function FindingRoute({ params }: Props) {
  const { id } = await params;
  const view = findingViewFor(loadContent(), id);
  if (view === null) notFound();
  return <FindingPage view={view} shareUrl={findingUrl(id)} lang="en" />;
}
