// SPEC §6 route table, `/about`: who writes it, how, the data credits, how to report an error and every report with its status. The page is `AboutPage` (components/pages/).
//
// Cyber's app/about/page.tsx at the fork commit 3ced1fb, adapted: the route only loads the content and names the page in English; the sections, the
// credits and the reports are this project's and live in components/pages/.
import type { Metadata } from "next";
import { AboutPage } from "@/components/pages/AboutPage";
import { loadContent } from "@/lib/content";
import { pageText } from "@/lib/page-text";
import { otherPageMetadata } from "@/lib/site-meta";

export function generateMetadata(): Metadata {
  return otherPageMetadata(pageText("nav.about", "en"), "/about");
}

export default function AboutPageRoute() {
  return <AboutPage content={loadContent()} lang="en" />;
}
