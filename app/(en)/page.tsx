// SPEC §6 route table, `/`: the newest valid brief through `BriefView` (which shows `StaleBanner` when `isLatest`), or the empty state
// `noEditionYet()` when no brief is loaded. "Today" is the newest loaded brief: if today's was skipped, `/` shows yesterday's, and the stale
// banner appears in the reader's browser after 08:00 Taipei. Static: built from the content folder, nothing per request. The metadata is
// the edition's (`editionMetadata()`); the layout writes the `ut-edition` meta tag itself.
//
// Cyber's app/page.tsx at the fork commit 3ced1fb, adapted: the empty state reads `noEditionYet()` of lib/page-text.ts, the metadata is
// `editionMetadata()`, and the page's props are `briefViewPropsFor()`'s, which add the edition's own corrections to `BriefView`'s.
import type { Metadata } from "next";
import { BriefView } from "@/components/brief/BriefView";
import { briefViewPropsFor } from "@/components/brief/view-props";
import { Empty, PageHeader } from "@/components/layout/chrome";
import { editionMetadata } from "@/components/pages/edition-meta";
import { loadContent } from "@/lib/content";
import { noEditionYet, pageText } from "@/lib/page-text";
import { STALE_AFTER } from "@/lib/site";
import { newestBrief } from "@/lib/site-data";
import { otherPageMetadata } from "@/lib/site-meta";

export function generateMetadata(): Metadata {
  const brief = newestBrief(loadContent());
  return brief === null ? otherPageMetadata(pageText("nav.today", "en"), "/") : editionMetadata(brief, "/");
}

export default function TodayPage() {
  const content = loadContent();
  const brief = newestBrief(content);
  if (brief === null) {
    return (
      <div className="column">
        <PageHeader title={pageText("nav.today", "en")} />
        <Empty>{noEditionYet(STALE_AFTER).en}</Empty>
      </div>
    );
  }
  return <BriefView {...briefViewPropsFor(content, brief.date)!} />;
}
