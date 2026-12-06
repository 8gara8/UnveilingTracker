// SPEC §6: the 404 page. Its body is drawn for `notFound()` inside the English group (an unknown `/brief/[date]`, `/findings/[id]` or
// `/ledger/[facet]/[value]`, since `dynamicParams` is false on each) and, through `app/global-not-found.tsx`, for a URL that matches no
// route at all, which Next.js 16 draws without the layout (SPEC §6 "Verify in P4"). So the default export takes no props and is drawn
// inside `PageFrame` either way: the page's one `h1` ("Not found"), a line saying there is no page here, and two ways out, the archive
// and the home page. The main tab row marks no tab on a URL that matches no route (`activeHref()` knows no 404 path); under a tab's own
// path (an unknown `/brief/<date>`) it reads the browser's path and marks that tab, a limit of a layout that cannot tell the two apart
// (tests/site-layout.test.tsx pins it). Every word is `notFound.*` of lib/page-text.ts; Next.js adds `noindex` itself. It also exports `metadata` (the shared title `Not found · Unveiling Tracker`, SPEC §6
// "Metadata", and the tagline), the same two values as `app/global-not-found.tsx`, so the 404 inside the group is not left with the layout's
// fallback title; `global-not-found.tsx` imports only the default export, which it draws itself.
//
// Cyber's app/not-found.tsx at the fork commit 3ced1fb, adapted: the page is Cyber's; its words are page text, a second link goes home, and
// the metadata is new.
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/chrome";
import { pageText, pageTitle } from "@/lib/page-text";
import { SITE_NAME, SITE_TAGLINE } from "@/lib/site";

export const metadata: Metadata = {
  title: pageTitle(pageText("notFound.title", "en"), SITE_NAME),
  description: SITE_TAGLINE.en,
};

export default function NotFound() {
  return (
    <div className="column">
      <PageHeader title={pageText("notFound.title", "en")} />
      <p className="text-[15px]">{pageText("notFound.body", "en")}</p>
      <p className="mt-3 flex flex-wrap gap-x-5 text-[15px]">
        <Link href="/archive" className="tap inline-flex items-center">{pageText("notFound.link", "en")}</Link>
        <Link href="/" className="tap inline-flex items-center">{pageText("notFound.home", "en")}</Link>
      </p>
    </div>
  );
}
