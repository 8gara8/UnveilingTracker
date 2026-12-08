// SPEC §6 route table, `/feed.xml`: RSS 2.0 of the last 30 valid briefs, in English, built once at build time (`force-static`; nothing runs
// per request) and answered as `application/rss+xml; charset=utf-8`. The body is `feedXml()` of components/pages/feed.ts over every loaded
// weekday brief (a day file is not drawn before R2), with the site's name and tagline as the channel's title and description; with no brief, a valid channel with no items. English
// only in P4 (`/zh/feed.xml` is P6's).
//
// Cyber's app/feed.xml/route.ts at the fork commit 3ced1fb, adapted: the route is Cyber's; the channel's title and description are the
// site's name and tagline, which this project has in two languages (the English one here).
import { feedXml } from "@/components/pages/feed";
import { loadContent, weekdayBriefs } from "@/lib/content";
import { SITE_NAME, SITE_TAGLINE, siteUrl } from "@/lib/site";

export const dynamic = "force-static";

export function GET(): Response {
  const xml = feedXml(weekdayBriefs(loadContent()), siteUrl(), SITE_NAME, SITE_TAGLINE.en);
  return new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
}
