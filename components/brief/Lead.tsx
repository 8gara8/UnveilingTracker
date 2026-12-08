// The Lead (SPEC §7 "BriefView and section order", `#lead`): one paragraph, a sentence after sentence, each sentence a counted span (a
// model field that `computed.word_count` includes) followed by one link for each finding it cites: "↓" to the finding's block when the
// page shows it (the story or an item), "→" to its own page otherwise, each named "Read: <title>" (`readTitle()`). A cited finding the
// site could not load has no link (SPEC §6: a page leaves out what it cannot find). With no sentence, as on a data-only edition, the
// section says so in one fixed line (`brief.leadNone`), because the Lead is the one section never left out.
//
// Cyber's components/brief/Lead.tsx at the fork commit 3ced1fb, adapted: the paragraph of counted sentences each followed by its "↓" link
// is Cyber's; the links go to findings, on this page or on their own, and the empty Lead has a fixed line, not Cyber's Gap link.
import { Fragment } from "react";
import type { FindingView } from "@/components/finding/props";
import { Empty } from "@/components/layout/chrome";
import { Counted } from "@/components/ui/Counted";
import { t, type Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";
import type { WeekdayBrief } from "@/lib/schema/brief";
import { findingTitle, ReadLink, viewOf } from "./brief-parts";

export interface LeadProps {
  lead: WeekdayBrief["lead"];
  /** The findings the brief names that the loader kept, by id (`BriefViewProps.findings`). */
  findings: Readonly<Record<string, FindingView>>;
  /** The ids of the findings this page shows as a block: the story and the items. A link to one of them is "↓". */
  shown: ReadonlySet<string>;
  lang: Lang;
}

export function Lead({ lead, findings, shown, lang }: LeadProps) {
  if (lead.length === 0) return <Empty>{pageText("brief.leadNone", lang)}</Empty>;
  return (
    <p className="prose-serif [text-wrap:pretty]">
      {lead.map((line, i) => (
        <Fragment key={i}>
          {i === 0 ? "" : " "}
          <Counted text={t(line.text, lang)} />
          {[...new Set(line.finding_ids)].map((id) => {
            const view = viewOf(findings, id);
            return view === undefined ? null : (
              <ReadLink key={id} id={id} title={findingTitle(view, lang)} onPage={shown.has(id)} lang={lang} />
            );
          })}
        </Fragment>
      ))}
    </p>
  );
}
