// SPEC §12.5 route table, `/learn`: every Learn piece in two groups, discoveries then concepts, each with its first sentence and the issue that first used it (or "Not yet in
// an issue"); empty state `empty.learn`. The page is `LearnList` (components/pages/), from `learnListPropsFor()`.
//
// New for this project; Cyber has no counterpart.
import type { Metadata } from "next";
import { learnListPropsFor } from "@/components/learn/props";
import { LearnList } from "@/components/pages/LearnList";
import { loadContent } from "@/lib/content";
import { pageText } from "@/lib/page-text";
import { otherPageMetadata } from "@/lib/site-meta";

export function generateMetadata(): Metadata {
  return otherPageMetadata(pageText("nav.learn", "en"), "/learn");
}

export default function LearnListRoute() {
  return <LearnList {...learnListPropsFor(loadContent(), "en")} />;
}
