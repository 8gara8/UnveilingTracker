// This week so far (SPEC §7 "FrontPage and the front blocks", `#this-week`, busy weeks only): the week's filed findings but the Lead, newest `first_brief` first, each a row with
// the long date it was filed, its title (`h3`, linked to `/findings/<id>`) and its kicker row with the route and Open badges. Headed `front.thisWeek` in an
// `open` or `days` week and `front.thisWeekDone` in an `issue` week. Empty state `front.onlyLead`: the week filed nothing but the Lead, or its Lead is a Breaking
// climb or fall of an earlier finding and it filed nothing.
//
// New for this project; Cyber has no counterpart.
import { Empty, Section } from "@/components/layout/chrome";
import type { Lang } from "@/lib/i18n";
import { longDateText, pageText } from "@/lib/page-text";
import type { FrontWeek } from "@/lib/site-data";
import { FrontRows } from "./FrontRows";
import type { FrontRowData } from "./props";

/** The heading key of the block that reports the week's filings: "This week so far" while the week is open, "This week" once its issue is out. */
export const thisWeekKey = (week: Pick<FrontWeek, "kind">) => (week.kind === "issue" ? "front.thisWeekDone" : "front.thisWeek");

export function ThisWeek({ rows, week, lang }: { rows: readonly FrontRowData[]; week: Pick<FrontWeek, "kind">; lang: Lang }) {
  return (
    <Section id="this-week" title={pageText(thisWeekKey(week), lang)} className="column">
      {rows.length === 0 ? (
        <Empty>{pageText("front.onlyLead", lang)}</Empty>
      ) : (
        <FrontRows
          rows={rows}
          lang={lang}
          line={(row) => <time dateTime={row.finding.first_brief ?? undefined}>{row.finding.first_brief === null ? "" : longDateText(row.finding.first_brief)[lang]}</time>}
        />
      )}
    </Section>
  );
}
