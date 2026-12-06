// SPEC §6 route table, `/feed.xml`: RSS 2.0 of the last 30 valid briefs, built once at build time (`force-static`; nothing runs per request).
// The body is `feedXml()` of components/pages/feed.ts over every loaded brief; with none, a valid channel with no items. English only in
// P4 (`/zh/feed.xml` is P6's). Owner: lane pages (a foundation stub of the shape).
//
// Cyber's app/feed.xml/route.ts at the fork commit 3ced1fb, adapted: the channel's title and description are the site's name and tagline.
import { feedXml } from "@/components/pages/feed";
import { loadContent } from "@/lib/content";
import { SITE_NAME, SITE_TAGLINE, siteUrl } from "@/lib/site";

export const dynamic = "force-static";

export function GET(): Response {
  const xml = feedXml(loadContent().briefs, siteUrl(), SITE_NAME, SITE_TAGLINE.en);
  return new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
}
