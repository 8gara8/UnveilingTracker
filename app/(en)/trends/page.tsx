// SPEC §6 route table, `/trends`: `TrendsPage` over the newest loaded metrics file; empty state `empty.trends`. Owner: lane charts (a foundation stub of the shape).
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
