// The RSS 2.0 body of `/feed.xml` (SPEC §6 route table and "Link formats"), kept out of the route file, which may export only what Next.js
// allows. `feedXml()` is called once at build time by app/feed.xml/route.ts over every loaded brief and gives a channel (the site's name, its
// address, its tagline, language `en`, an Atom self link) and one item for each of the last 30 editions, newest first, data-only and partial
// ones included: `title` the edition's long date (`feedItemTitle()` of lib/page-text.ts, with the kind after it when it is not a full one),
// `link` and `guid` the edition's address `<site>/brief/YYYY-MM-DD` (the guid is a permalink, and a full edition that replaces a data-only
// one keeps it), `pubDate` the brief's `published_at` as an RFC 822 date, `description` the Lead's first sentence (else the edition's own
// notice, else the tagline). For an edition with a Lead that is the same sentence the page puts in its metadata.
// For one with none (a data-only edition) the feed differs from the page's metadata, which gives the tagline: the item reads the edition's
// whole notice (`status_note`, a few short sentences), since the tagline repeated on every such item would tell a feed reader nothing, and
// SPEC §6 is silent on a feed item's description. With no brief it is a valid channel with no items.
// Every value is escaped by `escapeXml()`: model text is never written into the XML as markup, and a character XML 1.0 forbids is dropped.
// An item's description is escaped twice, first as HTML text (`htmlText()`) and then for XML, because RSS readers take a description to be
// entity-encoded HTML: the XML text node a reader gets then holds `&lt;` and `&amp;`, which as HTML show the characters `<` and `&` and
// build no element, so a `<script>` or an `<a href>` in a Lead's first sentence reaches a reader as text. "The same sentence" above is
// what a reader shows, not the XML text node, which differs from the page's metadata when the sentence holds `&`, `<` or `>`.
//
// Cyber's components/pages/feed.ts at the fork commit 3ced1fb, adapted: the shape (the escape, FEED_SIZE, the channel and the items, the
// newest 30 first) is Cyber's; the item's title, link and description are this project's (the long date and kind, `editionPath()`, the
// Lead's first sentence), the escape also drops a lone surrogate and U+FFFE and U+FFFF, `rfc822()` lives here (Cyber's is in lib/format.ts),
// and the channel has an Atom self link.
import { feedItemTitle, metaDescription } from "@/lib/page-text";
import { isDayFile, type Brief, type WeekdayBrief } from "@/lib/schema/brief";
import { FEED_PATH, editionPath } from "@/lib/site";
import { firstSentence } from "@/lib/site-meta";

/** The most editions a feed holds (SPEC §6). */
export const FEED_SIZE = 30;

/** What XML 1.0 does not allow in text: the C0 controls but tab, line feed and carriage return, DEL, U+FFFE, U+FFFF and an unpaired surrogate. */
const FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** `text` for an XML text node or attribute: the five predefined entities, and no character XML 1.0 forbids. */
export function escapeXml(text: string): string {
  return text
    .replace(FORBIDDEN, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** `text` as HTML text (`&`, `<` and `>` as entities): a reader that renders a description as HTML shows its characters, never markup. */
export function htmlText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * A timestamp as an RFC 822 date in GMT: "2026-10-18T03:55:26+08:00" gives "Sat, 17 Oct 2026 19:55:26 GMT". Throws on a timestamp that
 * is not one, so a bad `published_at` never reaches the feed as "Invalid Date".
 */
export function rfc822(timestamp: string): string {
  const ms = Date.parse(timestamp);
  if (Number.isNaN(ms)) throw new Error(`Invalid timestamp: ${JSON.stringify(timestamp)}`);
  return new Date(ms).toUTCString();
}

/**
 * An edition's description: its Lead's first sentence, else its whole own notice (a data-only edition has no Lead; unlike its page's
 * metadata, which gives the tagline, and unlike a first sentence, the notice is kept whole), else the tagline.
 */
function itemDescription(brief: Pick<WeekdayBrief, "lead" | "status_note">, tagline: string): string {
  const lead = firstSentence(brief.lead[0]?.text.en);
  return metaDescription(lead ?? brief.status_note?.en, tagline);
}

/**
 * The whole feed for `briefs` (any order, a day file left out until R2; the newest `FEED_SIZE` by date go in, newest first), a site at `siteUrl`, and the channel's
 * title and description (the site's name and tagline).
 */
export function feedXml(briefs: readonly Brief[], siteUrl: string, title: string, description: string): string {
  const base = siteUrl.replace(/\/+$/, "");
  const items = briefs.filter((b): b is WeekdayBrief => !isDayFile(b))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, FEED_SIZE)
    .map((brief) => {
      const link = escapeXml(`${base}${editionPath(brief.date)}`);
      return [
        "    <item>",
        `      <title>${escapeXml(feedItemTitle(brief.date, brief.edition).en)}</title>`,
        `      <link>${link}</link>`,
        `      <guid isPermaLink="true">${link}</guid>`,
        `      <pubDate>${escapeXml(rfc822(brief.published_at))}</pubDate>`,
        `      <description>${escapeXml(htmlText(itemDescription(brief, description)))}</description>`,
        "    </item>",
      ].join("\n");
    });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${escapeXml(title)}</title>`,
    `    <link>${escapeXml(base)}/</link>`,
    `    <description>${escapeXml(description)}</description>`,
    "    <language>en</language>",
    `    <atom:link href="${escapeXml(`${base}${FEED_PATH}`)}" rel="self" type="application/rss+xml"/>`,
    ...items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}
