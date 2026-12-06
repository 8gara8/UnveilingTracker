// SPEC §6 route table, `/didnt-hold-up`: findings now Disputed or Retracted, newest change first; empty state `empty.didntHoldUp`. Owner: lane pages (a foundation stub of the shape).
//
// New for this project; Cyber has no counterpart.
import type { Metadata } from "next";
import { DidntHoldUpPage } from "@/components/pages/DidntHoldUpPage";
import { loadContent } from "@/lib/content";
import { pageText } from "@/lib/page-text";
import { otherPageMetadata } from "@/lib/site-meta";

export function generateMetadata(): Metadata {
  return otherPageMetadata(pageText("nav.didntHoldUp", "en"), "/didnt-hold-up");
}

export default function DidntHoldUpPageRoute() {
  return <DidntHoldUpPage content={loadContent()} lang="en" />;
}
