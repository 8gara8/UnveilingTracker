// The page text's hash as a snapshot stores it (SPEC §4.12, §8.9, §8.11): the link check compares it with the archive index's `sha256`, and the rung watch's curator read
// (`scripts/lib/fast-routes.ts`, §5.8) does the same for a cited curator page. One home, so both read a page the way the snapshot step does.

import { htmlText, textSha256 } from "../../lib/html-text";
import type { FetchResult } from "../../lib/feeds/http";
import { identifiersOf } from "./abstracts";
import { readSnapshot } from "./snapshot";

export const HTML_TYPE = /^\s*(?:text\/html|application\/xhtml\+xml)\b/i;
const HTML_SNIFF = /^\s*(?:<!doctype\s+html|<html[\s>])/i;

/** The body as text in the charset its Content-Type names (UTF-8 when none or unknown), as the snapshot fetcher reads it. */
export function decode(body: Buffer, contentType: string | null): string {
  const charset = /charset\s*=\s*"?([\w.:-]+)/i.exec(contentType ?? "")?.[1];
  if (charset) {
    try {
      return new TextDecoder(charset).decode(body);
    } catch {
      // an unknown label: read as UTF-8
    }
  }
  return new TextDecoder("utf-8").decode(body);
}

/** The page text's hash as a snapshot would store it; null when the answer is not HTML or holds no text. */
export function pageHash(r: FetchResult): string | null {
  if (!r.ok || !r.body || r.body.length === 0) return null;
  const html = HTML_TYPE.test(r.contentType ?? "") || (!r.contentType && HTML_SNIFF.test(r.body.subarray(0, 512).toString("latin1")));
  if (!html) return null;
  const text = htmlText(decode(r.body, r.contentType));
  return text === "" ? null : textSha256(text);
}

/** True when the hash stored for `url` is of the paper's own abstract and not of its page: a PubMed record page (never requested by a snapshot), or a snapshot kept with a `via` (an abstract, or a Bluesky or Mathstodon post read from its platform's public data). */
export function holdsAbstractHash(root: string | undefined, url: string): boolean {
  return identifiersOf(url).pmid !== null || (root !== undefined && readSnapshot(root, url)?.via !== undefined);
}

