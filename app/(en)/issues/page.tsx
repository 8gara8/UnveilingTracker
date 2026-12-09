// SPEC §12.5 route table, `/issues`: every issue, newest first, with its format, span, development count and first title; empty state `empty.issues`. The page is
// `IssuesPage` (components/pages/).
//
// New for this project; Cyber has no counterpart.
import type { Metadata } from "next";
import { IssuesPage } from "@/components/pages/IssuesPage";
import { loadContent } from "@/lib/content";
import { pageText } from "@/lib/page-text";
import { otherPageMetadata } from "@/lib/site-meta";

export function generateMetadata(): Metadata {
  return otherPageMetadata(pageText("nav.issues", "en"), "/issues");
}

export default function IssuesPageRoute() {
  return <IssuesPage content={loadContent()} lang="en" />;
}
