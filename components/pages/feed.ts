// The RSS 2.0 body of `/feed.xml` (SPEC §6 route table, §6 "The feed", "Link formats"), kept out of the route file, which may export only what Next.js
// allows. `feedXml()` is called once at build time by app/feed.xml/route.ts over the loaded content and gives a channel (the site's name, its
// address, its tagline, language `en`, an Atom self link) and the newest `FEED_SIZE` items by `published_at`, newest first. The feed follows the product,
// not the scan (§7): each issue, weekly or special (`issueTitle()`, the issue's address, the first sentence of `week`); each day file with `breaking` set
// (`feedBreakingTitle()` of the finding's title, the day file's address, the finding's "What was found" first sentence through `findingMetaText()`); each
// other day file that filed at least one finding (`feedDayTitle(date, n)`, the day file's address, the filed findings' titles joined by "; ", at most three,
// then `andMore()`); and each stored weekday brief as before: `title` the edition's long date (`feedItemTitle()` of lib/page-text.ts, with the kind after
// it when it is not a full one), `link` and `guid` the edition's address `<site>/brief/YYYY-MM-DD` (the guid is a permalink, and a full edition that
// replaces a data-only one keeps it), `pubDate` the item's `published_at` as an RFC 822 date, `description` the Lead's first sentence (else the edition's
// own notice, else the tagline). A day file that filed nothing and has no Breaking is not an item, so the issues are not buried under "Nothing filed today"
// lines; a Saturday gives two items, its day file when it filed and its issue. For an edition with a Lead that is the same sentence the page puts in its metadata.
// For a stored brief with none (a data-only edition) the feed differs from the page's metadata, which gives the tagline: the item reads the edition's
// whole notice (`status_note`, a few short sentences), since the tagline repeated on every such item would tell a feed reader nothing, and
// SPEC §6 is silent on a feed item's description. With nothing loaded it is a valid channel with no items.
// Every value is escaped by `escapeXml()`: model text is never written into the XML as markup, and a character XML 1.0 forbids is dropped.
// An item's description is escaped twice, first as HTML text (`htmlText()`) and then for XML, because RSS readers take a description to be
// entity-encoded HTML: the XML text node a reader gets then holds `&lt;` and `&amp;`, which as HTML show the characters `<` and `&` and
// build no element, so a `<script>` or an `<a href>` in a Lead's first sentence reaches a reader as text. "The same sentence" above is
// what a reader shows, not the XML text node, which differs from the page's metadata when the sentence holds `&`, `<` or `>`.
// A finding's title and sentence are read through `findingMetaText()` with the finding's `removed` paths, so a removed one is never printed.
//
// Cyber's components/pages/feed.ts at the fork commit 3ced1fb, adapted: the shape (the escape, FEED_SIZE, the channel and the items, the
// newest 30 first) is Cyber's; the item's title, link and description are this project's (the long date and kind, `editionPath()`, the
// Lead's first sentence, and from R2 the issue and day file items), the escape also drops a lone surrogate and U+FFFE and U+FFFF, `rfc822()` lives here (Cyber's is in lib/format.ts),
// and the channel has an Atom self link.
import { removedPathsForFinding } from "@/components/finding/props";
import { findingMetaText } from "@/components/finding/text";
import { weekdayBriefs, type Content } from "@/lib/content";
import { andMore, feedBreakingTitle, feedDayTitle, feedItemTitle, issueTitle, metaDescription } from "@/lib/page-text";
import { isDayFile, type DayFile, type WeekdayBrief } from "@/lib/schema/brief";
import { FEED_PATH, editionPath, issuePath } from "@/lib/site";
import { filedFindingById } from "@/lib/site-data";
import { firstSentence } from "@/lib/site-meta";

/** The most items a feed holds (SPEC §6 "The feed"). */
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

/** What the feed reads of the content (SPEC §6 "The feed"): every brief and day file, issue, and the findings and corrections their titles are read through. */
export type FeedContent = Pick<Content, "briefs" | "issues" | "findings" | "corrections">;

/** One feed item before it is written: the page's path, its `published_at` and its title and description as plain text. */
interface FeedItem {
  title: string;
  path: string;
  publishedAt: string;
  description: string;
}

/**
 * A stored brief's description: its Lead's first sentence, else its whole own notice (a data-only edition has no Lead; unlike its page's
 * metadata, which gives the tagline, and unlike a first sentence, the notice is kept whole), else the tagline.
 */
function itemDescription(brief: Pick<WeekdayBrief, "lead" | "status_note">, tagline: string): string {
  const lead = firstSentence(brief.lead[0]?.text.en);
  return metaDescription(lead ?? brief.status_note?.en, tagline);
}

/** The most titles a day file's description lists before `andMore()` (SPEC §6 "The feed"). */
const DAY_TITLES_MAX = 3;

/**
 * The item of a day file, or null when it is not an item (SPEC §6 "The feed"). One with `breaking` set whose finding loaded is a Breaking item; one
 * that filed at least one finding is a "Filed n findings" item; a day file that filed nothing and has no Breaking is none. A Breaking day file whose
 * finding the loader left out cannot be titled, so it falls back to the filed form when it filed anything, else it is no item.
 */
function dayFileItem(content: FeedContent, day: DayFile, tagline: string): FeedItem | null {
  const base = { path: editionPath(day.date), publishedAt: day.published_at };
  const titleOf = (id: string): string | null => {
    const finding = filedFindingById(content, id);
    return finding === undefined ? null : findingMetaText({ finding, removedPaths: removedPathsForFinding(content, id) }).page;
  };
  if (day.breaking !== null) {
    const finding = filedFindingById(content, day.breaking);
    if (finding !== undefined) {
      const meta = findingMetaText({ finding, removedPaths: removedPathsForFinding(content, finding.id) });
      return { ...base, title: feedBreakingTitle(meta.page).en, description: metaDescription(firstSentence(meta.first) ?? day.note?.en, tagline) };
    }
  }
  const n = day.items.length;
  if (n === 0) return null;
  // The first three items whose findings loaded (an unloaded one is skipped, not counted among the three); `n` still counts every filed finding.
  const titles = day.items.map((item) => titleOf(item.finding_id)).filter((t): t is string => t !== null).slice(0, DAY_TITLES_MAX);
  const list = n > DAY_TITLES_MAX ? [...titles, andMore(n - DAY_TITLES_MAX).en] : titles;
  return { ...base, title: feedDayTitle(day.date, n).en, description: metaDescription(titles.length === 0 ? day.note?.en : list.join("; "), tagline) };
}

/** Every item of the feed, newest `published_at` first (ties by path), cut to `FEED_SIZE` (SPEC §6 "The feed"). Throws on a timestamp that is not real. */
function feedItems(content: FeedContent, tagline: string): FeedItem[] {
  const items: FeedItem[] = [];
  for (const issue of content.issues) {
    items.push({
      title: issueTitle(issue).en,
      path: issuePath(issue.id),
      publishedAt: issue.published_at,
      description: metaDescription(firstSentence(issue.week.en), tagline),
    });
  }
  for (const brief of content.briefs) {
    if (isDayFile(brief)) {
      const item = dayFileItem(content, brief, tagline);
      if (item !== null) items.push(item);
    }
  }
  for (const brief of weekdayBriefs(content)) {
    items.push({
      title: feedItemTitle(brief.date, brief.edition).en,
      path: editionPath(brief.date),
      publishedAt: brief.published_at,
      description: itemDescription(brief, tagline),
    });
  }
  const dated = items.map((item) => ({ item, when: Date.parse(rfc822(item.publishedAt)) }));
  dated.sort((a, b) => b.when - a.when || (a.item.path < b.item.path ? -1 : a.item.path > b.item.path ? 1 : 0));
  return dated.slice(0, FEED_SIZE).map((d) => d.item);
}

/**
 * The whole feed for `content`, a site at `siteUrl`, and the channel's title and description (the site's name and tagline): the newest `FEED_SIZE` items of
 * the issues, the day files that filed or have a Breaking finding and the stored weekday briefs, newest `published_at` first (SPEC §6 "The feed").
 */
export function feedXml(content: FeedContent, siteUrl: string, title: string, description: string): string {
  const base = siteUrl.replace(/\/+$/, "");
  const items = feedItems(content, description).map((item) => {
    const link = escapeXml(`${base}${item.path}`);
    return [
      "    <item>",
      `      <title>${escapeXml(item.title)}</title>`,
      `      <link>${link}</link>`,
      `      <guid isPermaLink="true">${link}</guid>`,
      `      <pubDate>${escapeXml(rfc822(item.publishedAt))}</pubDate>`,
      `      <description>${escapeXml(htmlText(item.description))}</description>`,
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
