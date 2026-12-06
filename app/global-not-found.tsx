// The 404 of a URL that matches no route (SPEC §6 "Two languages", "Verify in P4"). With a root layout only inside a route group and no
// `app/layout.tsx`, Next.js 16.4 draws such a URL with its own bare page (no `lang`, no masthead, no styles); this file replaces it, and
// `experimental.globalNotFound` in next.config.ts turns it on. Next.js renders it without the layout, so it imports the styles itself and
// draws the whole document through `PageFrame`, around the same 404 content as a `notFound()` call inside the group
// (`app/(en)/not-found.tsx`, whose default export takes no props). P6's `/zh/` 404 is a question for that phase (the Chinese group has its
// own layout, so an unmatched `/zh/...` URL still gets this English page unless P6 decides otherwise). Next.js adds `noindex` itself.
//
// New for this project; Cyber had one root layout, so its `app/not-found.tsx` was enough.
import type { Metadata, Viewport } from "next";
import NotFound from "@/app/(en)/not-found";
import { PageFrame } from "@/components/layout/PageFrame";
import { pageText, pageTitle } from "@/lib/page-text";
import { SITE_NAME, SITE_TAGLINE, THEME_COLOR } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  title: pageTitle(pageText("notFound.title", "en"), SITE_NAME),
  description: SITE_TAGLINE.en,
};

export const viewport: Viewport = {
  themeColor: THEME_COLOR,
};

export default function GlobalNotFound() {
  return (
    <PageFrame>
      <NotFound />
    </PageFrame>
  );
}
