// A list of findings on the front page (SPEC §7 "FrontPage and the front blocks": This week so far, the quiet line's also-filed list, Big claims waiting and AI landmarks all draw
// `FindingList` rows): each row is a line of mono text (the date it was filed, the year of a Landmark, or "Waiting since ..."), the finding's title as an `h3`
// linked to its page, and the kicker row with its badges (field code, pips, AI role, ladder rung with its route badge, the Open badge). `FindingList` is the
// Ledger's list and writes the title as a link without a heading level; the front page's blocks each hold an `h2`, so the findings inside them are `h3` (SPEC
// §7), which is why the row is drawn here, from the same parts. A title goes through `PlainText` and `l10nOrRemoved()` (a `removed` correction prints
// `REMOVED_TEXT`), a big claim's sentence likewise. Every row can carry something under the kicker row (`extra`).
//
// New for this project; Cyber has no counterpart.
import Link from "next/link";
import type { ReactNode } from "react";
import { KickerRow } from "@/components/finding/KickerRow";
import { l10nOrRemoved } from "@/components/finding/text";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import { findingPath } from "@/lib/site";
import type { FrontRowData } from "./props";

export interface FrontRowsProps {
  rows: readonly FrontRowData[];
  /** The mono line above a row's title: its filing date, its Landmark year or its waiting time. */
  line: (row: FrontRowData) => ReactNode;
  /** What goes under a row's kicker row (a big claim's sentence), or nothing. */
  extra?: (row: FrontRowData) => ReactNode;
  lang: Lang;
}

export function FrontRows({ rows, line, extra, lang }: FrontRowsProps) {
  return (
    <ol className="divide-y divide-line border-y border-line">
      {rows.map((row) => (
        <li key={row.finding.id} className="py-3" data-finding={row.finding.id}>
          <p className="kicker">{line(row)}</p>
          <h3 className="display mt-1 text-[19px] leading-snug">
            <Link href={findingPath(row.finding.id)} className="tap flex items-center">
              <span><PlainText text={t(l10nOrRemoved(row.finding.title, "title", row.removedPaths), lang)} /></span>
            </Link>
          </h3>
          <KickerRow finding={row.finding} route={row.route} maker={row.maker} lang={lang} className="mt-2" />
          {extra === undefined ? null : extra(row)}
        </li>
      ))}
    </ol>
  );
}
