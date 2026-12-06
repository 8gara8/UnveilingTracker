// SPEC §6 route table, `/methodology`: STYLE.md sections by number, the Pace method, the ladder and AI roles, the primary-source rule, feed status and the corrections log. Owner: lane pages (a foundation stub of the shape).
//
// Pattern: Cyber's app/methodology/page.tsx at the fork commit 3ced1fb, which the pages lane adapts when it writes this file.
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
