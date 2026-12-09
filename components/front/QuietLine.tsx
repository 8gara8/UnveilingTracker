// The quiet line (SPEC §7 "FrontPage and the front blocks", `#quiet`, quiet weeks only): a `role="note"` paragraph, `quietWeek(week, screened)`: nothing cleared the bar and what was
// screened, never "nothing happened". When the week filed findings below Notable, a short list follows under `front.alsoFiled`, as This week's rows. The block has no
// heading key of its own, so its `h2` is This week's (`front.thisWeek`, or `front.thisWeekDone` once the week's issue is out), the week it reports on. It always has
// its line.
//
// New for this project; Cyber has no counterpart.
import { Section } from "@/components/layout/chrome";
import type { Lang } from "@/lib/i18n";
import { longDateText, pageText, quietWeek } from "@/lib/page-text";
import type { FrontWeek } from "@/lib/site-data";
import { FrontRows } from "./FrontRows";
import type { FrontRowData } from "./props";
import { thisWeekKey } from "./ThisWeek";

export interface QuietLineProps {
  week: FrontWeek;
  screened: { ranked: number | null; mornings: number };
  alsoFiled: readonly FrontRowData[];
  lang: Lang;
}

export function QuietLine({ week, screened, alsoFiled, lang }: QuietLineProps) {
  return (
    <Section id="quiet" title={pageText(thisWeekKey(week), lang)} className="column">
      <p role="note" className="max-w-[72ch] text-[16px] leading-[24px] text-fg">{quietWeek(week, screened)[lang]}</p>
      {alsoFiled.length === 0 ? null : (
        <div className="mt-6">
          <p className="explainer-label mb-2">{pageText("front.alsoFiled", lang)}</p>
          <FrontRows
            rows={alsoFiled}
            lang={lang}
            line={(row) => <time dateTime={row.finding.first_brief ?? undefined}>{row.finding.first_brief === null ? "" : longDateText(row.finding.first_brief)[lang]}</time>}
          />
        </div>
      )}
    </Section>
  );
}
