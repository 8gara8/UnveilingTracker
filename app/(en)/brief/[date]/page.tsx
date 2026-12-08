// SPEC §6 route table, `/brief/[date]`: one edition through `BriefView` (`StaleBanner` only on the newest, which `BriefView` decides from
// `isLatest`). Static params: each loaded brief's date; `dynamicParams` is false, so any other date renders the 404. Next.js 16 passes
// `params` as a Promise. Title: the edition's long date ("Sunday 18 October 2026 · Unveiling Tracker"); description, Open Graph and image
// through `editionMetadata()`. The page's props are `briefPropsFor()`'s: they carry the edition's own corrections, which `BriefView`
// shows as banners.
//
// Cyber's app/brief/[date]/page.tsx at the fork commit 3ced1fb, adapted: the metadata builder and the props selector are this project's.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BriefView } from "@/components/brief/BriefView";
import { briefPropsFor } from "@/components/brief/props";
import { editionMetadata } from "@/components/pages/edition-meta";
import { loadContent, weekdayBriefs } from "@/lib/content";
import { editionPath } from "@/lib/site";
import { briefByDate } from "@/lib/site-data";

export const dynamicParams = false;

export function generateStaticParams(): { date: string }[] {
  return weekdayBriefs(loadContent()).map((b) => ({ date: b.date }));
}

type Props = { params: Promise<{ date: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { date } = await params;
  const brief = briefByDate(loadContent(), date);
  return brief === undefined ? {} : editionMetadata(brief, editionPath(date));
}

export default async function BriefPage({ params }: Props) {
  const { date } = await params;
  const content = loadContent();
  const props = briefPropsFor(content, date);
  if (props === null) notFound();
  return <BriefView {...props} />;
}
