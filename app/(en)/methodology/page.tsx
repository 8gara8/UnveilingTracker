// SPEC §6 route table, `/methodology`: STYLE.md sections by number, the Pace method, the ladder and AI roles, the primary-source rule, feed status and the corrections log. The page is `MethodologyPage` (components/pages/), the only importer of lib/markdown.ts.
//
// Cyber's app/methodology/page.tsx at the fork commit 3ced1fb, adapted: the route only loads the content and names the page in English; the sections
// are this project's and live in components/pages/.
import type { Metadata } from "next";
import { MethodologyPage } from "@/components/pages/MethodologyPage";
import { loadContent } from "@/lib/content";
import { pageText } from "@/lib/page-text";
import { otherPageMetadata } from "@/lib/site-meta";

export function generateMetadata(): Metadata {
  return otherPageMetadata(pageText("nav.methodology", "en"), "/methodology");
}

export default function MethodologyPageRoute() {
  return <MethodologyPage content={loadContent()} lang="en" />;
}
