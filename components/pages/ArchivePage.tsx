// The Archive (SPEC §6 `/archive`): "N editions, newest first.", then every loaded edition, newest first, as its long date linking to
// `editionPath()`, its kind (Full, Partial, Data-only), its finding count, "Corrected" when a stored correction names the edition, the time
// it was published and the title of its story of the day. Empty state `empty.archive`: "No editions yet."
//
// Cyber's app/archive/page.tsx at the fork commit 3ced1fb, adapted: the rows (archive-text.ts) show this project's edition kind and finding
// count in place of Cyber's top story with its severity pips; the words come from lib/page-text.ts and the page takes `lang`.
import Link from "next/link";
import { Empty, PageHeader } from "@/components/layout/chrome";
import { archiveRows } from "@/components/pages/archive-text";
import { PlainText } from "@/components/ui/PlainText";
import type { Content } from "@/lib/content";
import { t, type Lang } from "@/lib/i18n";
import { editionsLine, findingCount, longDateText, pageText } from "@/lib/page-text";
import { editionPath } from "@/lib/site";

export interface ArchivePageProps {
  content: Content;
  lang: Lang;
}

export function ArchivePage({ content, lang }: ArchivePageProps) {
  const rows = archiveRows(content, lang);
  return (
    <div className="column">
      <PageHeader title={pageText("nav.archive", lang)}>{rows.length > 0 ? editionsLine(rows.length)[lang] : null}</PageHeader>
      {rows.length === 0 ? (
        <Empty>{pageText("empty.archive", lang)}</Empty>
      ) : (
        <ol className="divide-y divide-line border-y border-line">
          {rows.map((row) => (
            <li key={row.date} className="py-3">
              <Link href={editionPath(row.date)} className="display tap flex items-center text-[19px] leading-snug">{longDateText(row.date)[lang]}</Link>
              <p className="kicker mt-1">
                <span>{row.kind[lang]}</span>
                {" · "}
                <span>{findingCount(row.findings)[lang]}</span>
                {row.corrected ? <>{" · "}<span>{pageText("correction.corrected", lang)}</span></> : null}
              </p>
              <p className="mt-1 text-[13px] text-muted">{row.published[lang]}</p>
              {row.story === null ? null : <p className="mt-1 text-[15px] leading-snug"><PlainText text={t(row.story, lang)} /></p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
