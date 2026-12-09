// The links to the editions either side (SPEC §7 "BriefView and section order" (A day file's page)): "Older edition" and "Newer edition" with the long
// date of each, across briefs and day files. The one nav that a stored brief and a day file both end with.
//
// New for this project; Cyber has no counterpart (the previous and next links were BriefView's own, which both views now share through this file).
import Link from "next/link";
import type { Lang } from "@/lib/i18n";
import { longDateText, pageText } from "@/lib/page-text";
import type { IsoDate } from "@/lib/schema/common";
import { editionPath } from "@/lib/site";

export function EditionLinks({ prevDate, nextDate, lang }: { prevDate: IsoDate | null; nextDate: IsoDate | null; lang: Lang }) {
  const label = (key: Parameters<typeof pageText>[0]): string => pageText(key, lang);
  return (
    <nav
      aria-label={label("brief.otherEditions")}
      className="mt-6 flex flex-wrap justify-between gap-3 border-t border-rule pt-3 font-mono text-[12px] uppercase tracking-[0.08em]"
    >
      {prevDate === null ? <span /> : (
        <Link href={editionPath(prevDate)} className="tap inline-flex flex-col justify-center">
          <span className="text-muted">← {label("brief.older")}</span>
          <span>{longDateText(prevDate)[lang]}</span>
        </Link>
      )}
      {nextDate === null ? null : (
        <Link href={editionPath(nextDate)} className="tap inline-flex flex-col justify-center text-right">
          <span className="text-muted">{label("brief.newer")} →</span>
          <span>{longDateText(nextDate)[lang]}</span>
        </Link>
      )}
    </nav>
  );
}
