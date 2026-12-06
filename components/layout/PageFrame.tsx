// The document every page of the English site is drawn in (SPEC §7 "Page frame"): `<html lang="en">` with the three font variables and
// `data-accent` from `siteAccent()` (blue only; gold is A.1's default and sets none), a skip link to `#main`, the sample banner in
// sample mode, a 960 px wrapper holding the masthead, `<main id="main">` and the footer. A page puts its prose in `.column` (640 px) and a
// chart section in `.wide` (960 px), Appendix A.6. The root layout wraps every route in it, and `app/global-not-found.tsx` wraps the 404
// of an unmatched URL in it, since Next.js renders that page without the layout. Server component. Owner: P4 foundation; the lanes use it
// and none edits it.
//
// Cyber's app/layout.tsx at the fork commit 3ced1fb, adapted: the frame (skip link, banner, masthead, main, footer) is Cyber's; the
// accent, the props the frame components take and the move out of the layout (so that two files can use it) are this project's.
import type { ReactNode } from "react";
import { pageText } from "@/lib/page-text";
import { loadContent } from "@/lib/content";
import { isSampleData, siteAccent } from "@/lib/site";
import { fontClassNames } from "./fonts";
import { Footer } from "./Footer";
import { Masthead } from "./Masthead";
import { SampleBanner } from "./SampleBanner";
import { footerPropsFor, mastheadPropsFor, sampleBannerProps } from "./frame";

export function PageFrame({ children }: { children: ReactNode }) {
  const content = loadContent();
  const accent = siteAccent();
  return (
    <html lang="en" data-accent={accent === "blue" ? "blue" : undefined} className={fontClassNames}>
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-fg focus:px-3 focus:py-2 focus:font-mono focus:text-[12px] focus:text-bg"
        >
          {pageText("nav.skip", "en")}
        </a>
        {isSampleData() ? <SampleBanner {...sampleBannerProps()} /> : null}
        <div className="mx-auto w-full max-w-[960px] px-4 pt-5 pb-10 sm:px-6">
          <Masthead {...mastheadPropsFor(content)} />
          <main id="main" className="mt-6">{children}</main>
          <Footer {...footerPropsFor(content)} />
        </div>
      </body>
    </html>
  );
}
