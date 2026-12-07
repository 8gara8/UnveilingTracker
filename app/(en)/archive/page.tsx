// SPEC §6 route table, `/archive`: every edition, newest first, with its edition kind and finding count; empty state `empty.archive`. The page is `ArchivePage` (components/pages/).
//
// Cyber's app/archive/page.tsx at the fork commit 3ced1fb, adapted: the route only loads the content and names the page in English; the rows are
// this project's (an edition's kind and finding count) and live in components/pages/.
import type { Metadata } from "next";
import { ArchivePage } from "@/components/pages/ArchivePage";
import { loadContent } from "@/lib/content";
import { pageText } from "@/lib/page-text";
import { otherPageMetadata } from "@/lib/site-meta";

export function generateMetadata(): Metadata {
  return otherPageMetadata(pageText("nav.archive", "en"), "/archive");
}

export default function ArchivePageRoute() {
  return <ArchivePage content={loadContent()} lang="en" />;
}
