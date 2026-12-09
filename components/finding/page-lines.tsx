// The three lines R2 adds to a finding (SPEC §7 "BriefView and section order" (KickerRow, LadderBar, OpenBadge) and "FindingPage" (the catch-up line)): "Big if it holds" with its sentence
// while the claim waits for a check (`isBigClaimWaiting()`), the catch-up line on a finding the catch-up published, and the list of the
// finding's own released code, data or weights. `FindingBlock` and `FindingPage` both draw the first two under the kicker row; `FindingPage`'s
// How sure we are draws the third before the AI evidence. A finding's words go through `l10nOrRemoved()` (a `removed` correction on
// `big_if_holds` prints `REMOVED_TEXT`), every piece of text through `PlainText`, every outside address through `ExternalLink` and `safeHref()`.
//
// New for this project; Cyber has no counterpart.
import { ExternalLink } from "@/components/ui/ExternalLink";
import { PlainText } from "@/components/ui/PlainText";
import type { Lang } from "@/lib/i18n";
import { isBigClaimWaiting } from "@/lib/items";
import { catchUpLine, pageText } from "@/lib/page-text";
import { blockedEntry, normalizeUrl, safeHref } from "@/lib/urls";
import { REMOVED_TEXT } from "@/lib/vocab";
import type { IsoDate } from "@/lib/schema/common";
import type { Finding } from "@/lib/schema/finding";
import { L10nText } from "./parts";
import { l10nOrRemoved } from "./text";

/**
 * "Big if it holds" and the `big_if_holds` sentence, under the kicker row, only while `isBigClaimWaiting()` is true. The test is the rung,
 * never the field alone, so a claim that climbed or fell shows no stale line though its file still holds the sentence (SPEC §4.4).
 */
export function BigIfHolds({ finding, removedPaths, lang, className = "mt-3" }: {
  finding: Pick<Finding, "big_if_holds" | "rung">; removedPaths: readonly string[]; lang: Lang; className?: string;
}) {
  if (!isBigClaimWaiting(finding) || finding.big_if_holds === null) return null;
  return (
    <p className={`${className} max-w-[72ch] text-[15px] leading-[24px] text-soft`}>
      <span className="explainer-label mr-2">{pageText("finding.bigIfHolds", lang)}</span>
      <L10nText value={l10nOrRemoved(finding.big_if_holds, "big_if_holds", removedPaths)} lang={lang} />
    </p>
  );
}

/**
 * The catch-up line (`catchUpLine()`): "Catch-up: reported on 20 Dec 2026, first record 14 Mar 2026". For a finding whose `catch_up` is true and
 * that a loaded special issue names (`reported`, the issue's date); nothing for any other finding. `first` is the finding's `first_published`.
 */
export function CatchUpLine({ finding, reported, lang, className = "mt-3" }: {
  finding: Pick<Finding, "catch_up" | "first_published">; reported: IsoDate | null; lang: Lang; className?: string;
}) {
  if (!finding.catch_up || reported === null) return null;
  return <p className={`${className} font-mono text-[12px] tracking-[0.04em] text-muted`}>{catchUpLine(reported, finding.first_published)[lang]}</p>;
}

/**
 * The released addresses the page may show: each `artefacts.released` entry that `safeHref()` accepts and `blockedEntry()` does not block, and that
 * no `removed` correction took away. Publish rewrites a removed source's address but not the `released` entry that equals it (SPEC §0.4 row 649: a
 * source whose address such a correction rewrote counts as the match), so the page is the second line: when a source's `url` is removed (its
 * `sources.<i>.url` path is named, or it already holds `REMOVED_TEXT`) an entry is shown only if a source whose address is not removed has the same
 * normalised address. An address that is refused is never printed as plain text.
 */
export function releasedShown(finding: Pick<Finding, "artefacts" | "sources">, removedPaths: readonly string[]): string[] {
  const isGone = (url: string, i: number): boolean => removedPaths.includes(`sources.${i}.url`) || url === REMOVED_TEXT.en || url === REMOVED_TEXT.zh;
  const gone = finding.sources.some((s, i) => isGone(s.url, i));
  const live = new Set(finding.sources.flatMap((s, i) => (isGone(s.url, i) ? [] : [normalizeUrl(s.url)])));
  return finding.artefacts.released.filter((url) => safeHref(url) !== null && blockedEntry(url) === null && (!gone || live.has(normalizeUrl(url))));
}

/**
 * The finding's own released code, data or weights (`artefacts.released`), each address as a link through `ExternalLink`, under the line
 * `finding.released`. Nothing when the list is empty or `releasedShown()` leaves nothing.
 */
export function ReleasedList({ finding, removedPaths = [], lang }: { finding: Pick<Finding, "artefacts" | "sources">; removedPaths?: readonly string[]; lang: Lang }) {
  const released = releasedShown(finding, removedPaths);
  if (released.length === 0) return null;
  return (
    <>
      <h3 className="explainer-label mb-2 mt-5 first:mt-0">{pageText("finding.released", lang)}</h3>
      <ul className="space-y-1.5 text-[15px] leading-[24px]">
        {released.map((url) => (
          <li key={url} className="[overflow-wrap:anywhere]"><ExternalLink href={url}><PlainText text={url} /></ExternalLink></li>
        ))}
      </ul>
    </>
  );
}
