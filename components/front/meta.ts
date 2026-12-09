// The metadata of `/` (SPEC §12.5 "Metadata of `/`"): the title is `front.title` (`<page> · Unveiling Tracker`); the description is the Lead finding's "What was found"
// first sentence (`findingMetaText()`, so a removed sentence gives the tagline), else the first sentence of the newest issue's `week`, else the tagline; the Open Graph
// image is the newest issue's card (`/og/issues/<id>`), else the newest edition's (`/og/brief/<date>`), else none (`fallbackImage()`). Text only; Next.js escapes every value.
//
// New for this project; Cyber's `/` uses the edition's metadata and has no counterpart.
import type { Metadata } from "next";
import { findingMetaText } from "@/components/finding/text";
import type { Content } from "@/lib/content";
import { pageText } from "@/lib/page-text";
import { fallbackImage, pageMetadata } from "@/lib/site-meta";
import { newestIssue } from "@/lib/site-data";
import type { FrontPageProps } from "./props";

export function frontMetadata(content: Pick<Content, "briefs" | "issues">, props: FrontPageProps | null): Metadata {
  const lead = props?.lead ?? null;
  const first = lead === null ? (newestIssue(content)?.week.en ?? null) : (findingMetaText(lead.view).first ?? null);
  return pageMetadata({ page: pageText("front.title", "en"), path: "/", first, image: fallbackImage(content) });
}
