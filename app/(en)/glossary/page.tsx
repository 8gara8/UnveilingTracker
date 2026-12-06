// SPEC §6 route table, `/glossary`: every term with its first finding and the banners of the corrections on it; empty state `empty.glossary`. Owner: lane pages (a foundation stub of the shape).
//
// New for this project; Cyber has no counterpart.
import type { Metadata } from "next";
import { GlossaryPage } from "@/components/pages/GlossaryPage";
import { loadContent } from "@/lib/content";
import { pageText } from "@/lib/page-text";
import { otherPageMetadata } from "@/lib/site-meta";

export function generateMetadata(): Metadata {
  return otherPageMetadata(pageText("nav.glossary", "en"), "/glossary");
}

export default function GlossaryPageRoute() {
  return <GlossaryPage content={loadContent()} lang="en" />;
}
