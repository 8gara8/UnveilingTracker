// SPEC §12.5 route table, `/issues/[id]`: one issue, weekly or special, through `IssueView`. Static params: each loaded issue's `id` (a Saturday's date or a special id);
// `dynamicParams` is false, so any other id renders the 404, and with no issue loaded there are no params and the build still passes. Next.js 16 passes `params` as a
// Promise. Title: `issueTitle()` in English; description: the first sentence of the issue's `week`; Open Graph image `/og/issues/<id>`. The props are `issuePropsFor()`'s.
//
// New for this project; Cyber has no counterpart (app/(en)/brief/[date]/page.tsx is the pattern).
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IssueView } from "@/components/issue/IssueView";
import { issuePropsFor } from "@/components/issue/props";
import { loadContent } from "@/lib/content";
import { issueTitle } from "@/lib/page-text";
import { issuePath } from "@/lib/site";
import { issueById } from "@/lib/site-data";
import { issueImage, pageMetadata } from "@/lib/site-meta";

export const dynamicParams = false;

export function generateStaticParams(): { id: string }[] {
  return loadContent().issues.map((issue) => ({ id: issue.id }));
}

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const issue = issueById(loadContent(), id);
  if (issue === undefined) return {};
  return pageMetadata({
    page: issueTitle(issue).en,
    path: issuePath(id),
    first: issue.week.en,
    image: issueImage(issue),
    type: "article",
  });
}

export default async function IssueRoute({ params }: Props) {
  const { id } = await params;
  const props = issuePropsFor(loadContent(), id);
  if (props === null) notFound();
  return <IssueView {...props} />;
}
