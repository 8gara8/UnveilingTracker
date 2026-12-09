// A list of findings as the Ledger, a facet page and the page of what fell print them (SPEC §6 `/ledger`, `/ledger/[facet]/[value]`): each
// row is the finding's title as a link to its page, its first-published date and the kicker row of chips (field code, significance, AI role,
// ladder rung with its route badge, the Open badge when the finding is Open: SPEC §7), always with words (SPEC §7 Accessibility). A finding is passed as `filedFinding()` files it, so every chip shows the filed
// field, significance, kind, role and confidence. The chip row is `KickerRow`, the one `FindingBlock` and `FindingPage` draw,
// with the maker `chipMakers()` leaves it (none once a `removed` correction took the maker's name), so a row reads as the finding's own page does.
// The title goes through `PlainText` (`REMOVED_TEXT` once a `removed` correction took it, as on the finding's own page), the date through `dateIn()`;
// the link is `findingPath()`.
//
// New for this project; Cyber's item rows (components/brief) have no counterpart.
import Link from "next/link";
import { KickerRow } from "@/components/finding/KickerRow";
import { removedPathsByFinding } from "@/components/finding/props";
import { checkerEntries, findingRoute } from "@/components/finding/route";
import { dateIn, l10nOrRemoved } from "@/components/finding/text";
import { chipMakers } from "@/components/pages/ledger-data";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import type { Finding } from "@/lib/schema/finding";
import type { FilingCorrection } from "@/lib/items";
import { findingPath } from "@/lib/site";

export interface FindingListProps {
  /** Filed findings, in the order to print them. */
  findings: readonly Finding[];
  /** The loaded corrections (`content.corrections`): a `removed` one takes a chip's maker away, and `routeOf()` reads them to map an old entry's route. */
  corrections: readonly FilingCorrection[];
  /**
   * The stored findings (`content.findings`). The route badge is read from a row's stored finding, as the finding's own page, the blocks and the front
   * page read it (a correction that refiles a finding later does not change which setback rule maps an old entry); a row with no stored copy here reads
   * the finding it was given.
   */
  stored?: readonly Finding[];
  lang: Lang;
}

export function FindingList({ findings, corrections, stored, lang }: FindingListProps) {
  const makers = chipMakers(findings, corrections);
  const removed = removedPathsByFinding(corrections);
  // The config's checkers are read once for the list, not once for each row.
  const checkers = checkerEntries();
  const storedById = new Map((stored ?? []).map((f) => [f.id, f]));
  return (
    <ol className="divide-y divide-line border-y border-line">
      {findings.map((finding) => (
        <li key={finding.id} className="py-3">
          <p className="kicker">{dateIn(finding.first_published, lang)}</p>
          <Link href={findingPath(finding.id)} className="display tap mt-1 flex items-center text-[19px] leading-snug">
            <span><PlainText text={t(l10nOrRemoved(finding.title, "title", removed.get(finding.id) ?? []), lang)} /></span>
          </Link>
          <KickerRow finding={finding} route={findingRoute(storedById.get(finding.id) ?? finding, corrections, checkers)} maker={makers.get(finding.id) ?? null} lang={lang} className="mt-2" />
        </li>
      ))}
    </ol>
  );
}
