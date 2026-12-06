// SPEC §6 route table, `/archive`: every edition, newest first, with its edition kind and finding count; empty state `empty.archive`. Owner: lane pages (a foundation stub of the shape).
//
// Pattern: Cyber's app/archive/page.tsx at the fork commit 3ced1fb, which the pages lane adapts when it writes this file.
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
