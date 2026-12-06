// STUB (foundation): lane pages replaces this file. The RSS 2.0 feed of the last 30 valid briefs (SPEC §6 `/feed.xml`): `feedXml()` is called
// once at build time by app/feed.xml/route.ts. The stub gives a valid channel with no items, which is also the final empty state.
//
// Cyber's components/pages/feed.ts at the fork commit 3ced1fb, adapted by the lane: the items are the lane's.
import type { Brief } from "@/lib/schema/brief";

/** The most editions a feed holds (SPEC §6). */
export const FEED_SIZE = 30;

/** `text` for an XML text node or attribute: the five predefined entities, and no control character. */
export function escapeXml(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** The feed's XML for `briefs` (oldest first, as loaded), a site at `siteUrl`, the channel's title and description. */
export function feedXml(briefs: readonly Brief[], siteUrl: string, title: string, description: string): string {
  void briefs;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    "<channel>",
    `<title>${escapeXml(title)}</title>`,
    `<link>${escapeXml(siteUrl)}/</link>`,
    `<description>${escapeXml(description)}</description>`,
    "</channel>",
    "</rss>",
    "",
  ].join("\n");
}
