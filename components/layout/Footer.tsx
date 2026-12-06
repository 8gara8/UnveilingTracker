// The footer (SPEC §7 "Page frame" `Footer`): "Written each morning by Claude, Anthropic's AI, without human review. Numbers are computed by
// scripts." (`footer.written`), then the data credits link (the literal `/about#credits`, the About page's credits section), the
// repository link, the RSS link and the last-updated time of the newest edition (`lastUpdated()`, left out with no edition). Its words and
// the repository address are props (`footerPropsFor()` of ./frame.ts); the repository goes through `ExternalLink`, so it carries
// `rel="noopener noreferrer"` and is plain text if `safeHref()` ever refuses it. It is a `<footer>` with no `<nav>`: the only two navs of a
// page are the masthead's. Server component.
//
// Cyber's components/layout/Footer.tsx at the fork commit 3ced1fb, adapted: the mono footer and its link row are Cyber's; the contents are
// this project's (Cyber's data line, audit-trail link, methodology, corrections and about links are dropped), and the words come from
// lib/page-text.ts through props.
import Link from "next/link";
import { ExternalLink } from "@/components/ui/ExternalLink";
import { FEED_PATH } from "@/lib/site";
import type { FooterProps } from "./props";

/** The data credits' address: the About page's credits section (`id="credits"`, SPEC §6 `/about`). */
const CREDITS_HREF = "/about#credits";

export function Footer({ writtenText, creditsLabel, repoLabel, repoHref, rssLabel, updatedText }: FooterProps) {
  return (
    <footer className="mt-14 border-t border-line pt-4 text-[13px] text-muted">
      <p className="max-w-[72ch]">{writtenText}</p>
      <ul className="mt-2 flex flex-wrap gap-x-5 font-mono text-[11px] uppercase tracking-[0.12em]">
        <li><Link href={CREDITS_HREF} className="tap inline-flex items-center">{creditsLabel}</Link></li>
        <li><ExternalLink href={repoHref} className="tap inline-flex items-center">{repoLabel}</ExternalLink></li>
        <li><a href={FEED_PATH} className="tap inline-flex items-center">{rssLabel}</a></li>
      </ul>
      {updatedText ? <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.12em]">{updatedText}</p> : null}
    </footer>
  );
}
