// The only renderer of a content URL (SPEC §7 "Untrusted text"): `safeHref()` of lib/urls.ts decides, and an unsafe or unparseable
// URL renders its children as plain text, never a link. A link opens in the same tab, never `target="_blank"`, with
// `rel="noopener noreferrer"`. Owner: P4 foundation; every lane uses it and none edits it.
//
// Cyber's components/ui/ExternalLink.tsx at the fork commit 3ced1fb, adapted: unchanged in behaviour. `safeHref()` is this
// project's (SPEC §7: no github.com path check, https only, no credentials, at most 2,000 characters, not on `BLOCKED_HOSTS`).
import type { ReactNode } from "react";
import { safeHref } from "@/lib/urls";

export interface ExternalLinkProps {
  /** The content URL, untrusted. */
  href: string;
  children: ReactNode;
  /** A source's `language` only (a BCP 47 subset), for its title. */
  lang?: string;
  /** Fixed classes only, never content. */
  className?: string;
  /** Text only. */
  title?: string;
}

export function ExternalLink({ href, children, lang, className, title }: ExternalLinkProps) {
  const safe = safeHref(href);
  if (safe === null) return <span lang={lang} className={className} title={title}>{children}</span>;
  return <a href={safe} rel="noopener noreferrer" lang={lang} className={className} title={title}>{children}</a>;
}
