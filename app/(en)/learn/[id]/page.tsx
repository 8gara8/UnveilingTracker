// SPEC §12.5 route table, `/learn/[id]`: one Learn piece (`LearnPage`). Static params: each loaded piece's id; `dynamicParams` is false, so any other id renders the 404, and with
// no piece loaded there are no params and the build still passes. Next.js 16 passes `params` as a Promise. Title: the piece's English title; description: the first sentence of
// its text; Open Graph image `/og/learn/<id>`.
//
// New for this project; Cyber has no counterpart (app/(en)/findings/[id]/page.tsx is the pattern).
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { learnPropsFor } from "@/components/learn/props";
import { LearnPage } from "@/components/pages/LearnPage";
import { loadContent } from "@/lib/content";
import { learnPath, ogPath } from "@/lib/site";
import { learnById } from "@/lib/site-data";
import { pageMetadata } from "@/lib/site-meta";

export const dynamicParams = false;

export function generateStaticParams(): { id: string }[] {
  return loadContent().learn.map((piece) => ({ id: piece.id }));
}

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const piece = learnById(loadContent(), id);
  if (piece === undefined) return {};
  return pageMetadata({
    page: piece.title.en,
    path: learnPath(id),
    first: piece.text.en,
    image: ogPath("learn", id),
    type: "article",
  });
}

export default async function LearnRoute({ params }: Props) {
  const { id } = await params;
  const props = learnPropsFor(loadContent(), id);
  if (props === null) notFound();
  return <LearnPage {...props} />;
}
