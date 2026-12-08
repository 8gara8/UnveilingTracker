// Ideas and debate (SPEC §7 "IdeasAndDebate", `#ideas`): each line is a named person's own published argument, never a finding and never
// scored: the line's text (a counted model field), who made the argument (`argumentBy()`), the link to the brief-level source that
// shows it (title and publisher, through `ExternalLink`) with its `[n]` number in the sources list, and `DISCLOSURE` under a line whose
// path (`ideas.<i>`) the brief's `disclosure` lists. The section's note is the fixed label "Unscored: arguments, not findings". The
// "Argued by" line goes through `PlainText` whole, since the name is a model string; a name with nothing in it (`argumentBy()` throws on
// one) leaves the line out, so one odd record never fails the build. The line that holds the links is 24px tall (SPEC §7, Accessibility).
//
// New for this project; Cyber has no counterpart.
import type { ReactNode } from "react";
import { Disclosure } from "@/components/finding/parts";
import { Counted } from "@/components/ui/Counted";
import { ExternalLink } from "@/components/ui/ExternalLink";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import { argumentBy } from "@/lib/page-text";
import type { WeekdayBrief } from "@/lib/schema/brief";
import type { BriefSource } from "@/lib/schema/common";
import { SourceRefs, type SourceIndex } from "./brief-parts";

export interface IdeasAndDebateProps {
  ideas: WeekdayBrief["ideas"];
  /** The brief's own sources by id (an idea's `source_id` names one). */
  sourcesById: Readonly<Record<string, BriefSource>>;
  index: SourceIndex;
  /** `brief.disclosure`: the paths of the lines that mention Anthropic or Claude. */
  disclosure: readonly string[];
  lang: Lang;
}

export function IdeasAndDebate({ ideas, sourcesById, index, disclosure, lang }: IdeasAndDebateProps): ReactNode {
  return (
    <ul className="flex flex-col">
      {ideas.map((idea, i) => {
        const source = Object.hasOwn(sourcesById, idea.source_id) ? sourcesById[idea.source_id] : undefined;
        const who = idea.who.trim() === "" ? null : argumentBy(idea.who)[lang];
        return (
          <li key={i} className="border-b border-dotted border-line py-3">
            <p className="prose-serif [text-wrap:pretty]"><Counted text={t(idea.text, lang)} /></p>
            <p className="mt-1 text-[13px] leading-[24px] text-muted">
              {who === null ? null : <PlainText text={who} />}
              {source === undefined ? null : (
                <>
                  {who === null ? null : " · "}
                  <ExternalLink href={source.url} className="text-soft"><PlainText text={source.title} /></ExternalLink>
                  {" · "}<PlainText text={source.publisher} />
                </>
              )}
              <SourceRefs ids={[idea.source_id]} index={index} lang={lang} />
            </p>
            {disclosure.includes(`ideas.${i}`) ? <Disclosure lang={lang} className="mt-2" /> : null}
          </li>
        );
      })}
    </ul>
  );
}
