// A list of findings as the Ledger, a facet page and the page of what fell print them (SPEC §6 `/ledger`, `/ledger/[facet]/[value]`): each
// row is the finding's title as a link to its page, its first-published date and the kicker row of chips (field code, significance, AI role,
// ladder rung), always with words (SPEC §7 Accessibility). A finding is passed as `filedFinding()` files it, so every chip shows the filed
// field, significance, kind, role and confidence. The chip row is the finding lane's `KickerRow`, the one `FindingBlock` and `FindingPage` draw,
// with the maker `chipMakers()` leaves it (none once a `removed` correction took the maker's name), so a row reads as the finding's own page does.
// The title goes through `PlainText` (`REMOVED_TEXT` once a `removed` correction took it, as on the finding's own page), the date through `dateIn()`;
// the link is `findingPath()`.
//
// New for this project; Cyber's item rows (components/brief) have no counterpart.
import Link from "next/link";
import { KickerRow } from "@/components/finding/KickerRow";
import { removedPathsByFinding } from "@/components/finding/props";
import { dateIn, l10nOrRemoved } from "@/components/finding/text";
import { chipMakers } from "@/components/pages/ledger-data";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import type { Finding } from "@/lib/schema/finding";
import type { Correction } from "@/lib/schema/misc";
import { findingPath } from "@/lib/site";

export interface FindingListProps {
  /** Filed findings, in the order to print them. */
  findings: readonly Finding[];
  /** The loaded corrections (`content.corrections`): a `removed` one takes a chip's maker away. */
  corrections: readonly Pick<Correction, "type" | "path" | "finding_id">[];
  lang: Lang;
}

export function FindingList({ findings, corrections, lang }: FindingListProps) {
  const makers = chipMakers(findings, corrections);
  const removed = removedPathsByFinding(corrections);
  return (
    <ol className="divide-y divide-line border-y border-line">
      {findings.map((finding) => (
        <li key={finding.id} className="py-3">
          <p className="kicker">{dateIn(finding.first_published, lang)}</p>
          <Link href={findingPath(finding.id)} className="display tap mt-1 flex items-center text-[19px] leading-snug">
            <span><PlainText text={t(l10nOrRemoved(finding.title, "title", removed.get(finding.id) ?? []), lang)} /></span>
          </Link>
          <KickerRow finding={finding} maker={makers.get(finding.id) ?? null} lang={lang} className="mt-2" />
        </li>
      ))}
    </ol>
  );
}
