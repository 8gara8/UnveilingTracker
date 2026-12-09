// SPEC §12.5 route table, `/`: the front page, `FrontPage` with the props `frontPagePropsFor()` builds, or `noEditionYet()` alone when no brief, day file or issue is
// loaded. Since R2 `/` is no longer the newest brief: that edition is one click away at `/brief/<date>`. Static: built from the content folder, nothing per request.
// The metadata is `frontMetadata()` (the title `front.title`, the Lead's first sentence or the newest issue's, the newest issue's share card); the layout writes the
// `ut-edition` and `ut-issue` meta tags itself.
//
// Cyber's app/page.tsx at the fork commit 3ced1fb, adapted: the page body is the front page's, and the page's props are `frontPagePropsFor()`'s.
import type { Metadata } from "next";
import { frontPagePropsFor } from "@/components/front/props";
import { frontMetadata } from "@/components/front/meta";
import { FrontPage } from "@/components/pages/FrontPage";
import { loadContent } from "@/lib/content";

export function generateMetadata(): Metadata {
  const content = loadContent();
  return frontMetadata(content, frontPagePropsFor(content));
}

export default function TodayPage() {
  return <FrontPage props={frontPagePropsFor(loadContent())} lang="en" />;
}
