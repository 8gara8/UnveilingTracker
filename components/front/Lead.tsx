// The Lead (SPEC §7 "FrontPage and the front blocks", `#lead`, busy weeks only): headed `front.breaking` when a day file's Breaking finding leads, else `front.lead`. A Breaking
// finding is a story (all six parts and the figure; `FindingStory`, whose title is an `h3` under this block's `h2`), and a fall of it is drawn with its
// `ClimbedOrFell` row above the block; any other Lead is a `FindingBlock` item (four parts and "Read the full explainer"). A busy week always has a Lead, so the
// block has no empty state.
//
// New for this project; Cyber has no counterpart.
import { ClimbedOrFell } from "@/components/brief/ClimbedOrFell";
import { FindingBlock } from "@/components/finding/FindingBlock";
import { Section } from "@/components/layout/chrome";
import type { Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";
import { FindingStory } from "./FindingStory";
import type { FrontLeadProps } from "./props";

export function Lead({ lead, lang }: { lead: FrontLeadProps; lang: Lang }) {
  const { view } = lead;
  return (
    <Section id="lead" title={pageText(lead.kind === "breaking" ? "front.breaking" : "front.lead", lang)} className="column">
      {lead.fall === null ? null : (
        <div className="mb-4"><ClimbedOrFell changes={[lead.fall]} findings={{ [view.finding.id]: view }} lang={lang} /></div>
      )}
      {lead.depth === "story"
        ? <FindingStory view={view} update={lead.update} lang={lang} />
        : <FindingBlock view={view} depth="item" update={lead.update} lang={lang} />}
    </Section>
  );
}
