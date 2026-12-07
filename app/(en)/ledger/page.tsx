// SPEC §6 route table, `/ledger`: every finding, newest first, grouped by year, with the facet links; empty state `empty.ledger`.
// The page is `LedgerPage` (components/pages/), which reads the content `loadContent()` gives and the English words.
//
// New for this project; Cyber has no counterpart.
import type { Metadata } from "next";
import { LedgerPage } from "@/components/pages/LedgerPage";
import { loadContent } from "@/lib/content";
import { pageText } from "@/lib/page-text";
import { otherPageMetadata } from "@/lib/site-meta";

export function generateMetadata(): Metadata {
  return otherPageMetadata(pageText("nav.ledger", "en"), "/ledger");
}

export default function LedgerRoute() {
  return <LedgerPage content={loadContent()} lang="en" />;
}
