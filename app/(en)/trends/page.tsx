// SPEC §6 route table, `/trends`: `TrendsPage` over the newest loaded metrics file (`chartDataFor(content, null)`); with none loaded,
// the empty state `empty.trends`. A static page, built once from the content folder.
//
// New for this project; Cyber has no counterpart.
import type { Metadata } from "next";
import { chartDataFor } from "@/components/charts/props";
import { TrendsPage } from "@/components/pages/TrendsPage";
import { loadContent } from "@/lib/content";
import { pageText } from "@/lib/page-text";
import { otherPageMetadata } from "@/lib/site-meta";

export function generateMetadata(): Metadata {
  return otherPageMetadata(pageText("nav.trends", "en"), "/trends");
}

export default function TrendsRoute() {
  return <TrendsPage data={chartDataFor(loadContent(), null)} lang="en" />;
}
