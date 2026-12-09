// AI landmarks (SPEC §7 "FrontPage and the front blocks", `#landmarks`): `aiLandmarks()`, at most 5, as rows with the year of `first_published`, then `front.toLedger` linked to
// `/ledger`. Landmarks without an AI role stay in the Ledger and off this page (JL's default, §4.12). Empty state `front.noLandmarks`.
//
// New for this project; Cyber has no counterpart.
import Link from "next/link";
import { Empty, Section } from "@/components/layout/chrome";
import type { Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";
import { FrontRows } from "./FrontRows";
import { yearOf, type FrontRowData } from "./props";

export function Landmarks({ rows, lang }: { rows: readonly FrontRowData[]; lang: Lang }) {
  return (
    <Section id="landmarks" title={pageText("front.landmarks", lang)} className="column">
      {rows.length === 0 ? (
        <Empty>{pageText("front.noLandmarks", lang)}</Empty>
      ) : (
        <FrontRows rows={rows} lang={lang} line={(row) => yearOf(row.finding.first_published)} />
      )}
      <p className="mt-3">
        <Link href="/ledger" className="tap inline-flex items-center text-[14px] font-semibold text-fg">
          {pageText("front.toLedger", lang)}<span aria-hidden="true">{" →"}</span>
        </Link>
      </p>
    </Section>
  );
}
