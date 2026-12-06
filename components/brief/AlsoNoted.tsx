// Also noted (SPEC §7 "AlsoNoted", `#also`): up to five one-line links, each the field's code, the line's title (a counted model field)
// linking the brief-level source that shows it (`ExternalLink`, so an address `safeHref()` refuses stays plain text), the source's
// publisher, its `[n]` number in the sources list, and `DISCLOSURE` under a line whose path (`also.<i>`) the brief's `disclosure`
// lists. A line has no page of its own and no "Report an error" link.
//
// Cyber's components/brief/Elsewhere.tsx at the fork commit 3ced1fb, adapted: the list of one-line links, the title as the link and the
// publisher after it are Cyber's; the cap is five lines (SPEC §4.5), each line begins with its field's code, and the title is counted.
import { FieldCode } from "@/components/finding/FieldCode";
import { Disclosure } from "@/components/finding/parts";
import { Counted } from "@/components/ui/Counted";
import { ExternalLink } from "@/components/ui/ExternalLink";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import type { Brief } from "@/lib/schema/brief";
import type { BriefSource } from "@/lib/schema/common";
import { SourceRefs, type SourceIndex } from "./brief-parts";

/** SPEC §4.5: at most five lines. */
export const ALSO_MAX = 5;

export interface AlsoNotedProps {
  also: Brief["also"];
  sourcesById: Readonly<Record<string, BriefSource>>;
  index: SourceIndex;
  /** `brief.disclosure`: the paths of the lines that mention Anthropic or Claude. */
  disclosure: readonly string[];
  lang: Lang;
}

export function AlsoNoted({ also, sourcesById, index, disclosure, lang }: AlsoNotedProps) {
  return (
    <ul className="flex flex-col">
      {also.slice(0, ALSO_MAX).map((line, i) => {
        const source = Object.hasOwn(sourcesById, line.source_id) ? sourcesById[line.source_id] : undefined;
        const title = <Counted text={t(line.title, lang)} />;
        return (
          <li key={i} className="border-b border-dotted border-line py-2 text-[15px] leading-[24px]">
            <span className="mr-2 inline-block align-middle"><FieldCode field={line.field} lang={lang} /></span>
            {source === undefined ? title : <ExternalLink href={source.url}>{title}</ExternalLink>}
            {source === undefined ? null : <span className="text-[13px] text-muted">{" · "}<PlainText text={source.publisher} /></span>}
            <SourceRefs ids={[line.source_id]} index={index} lang={lang} />
            {disclosure.includes(`also.${i}`) ? <Disclosure lang={lang} className="mt-2" /> : null}
          </li>
        );
      })}
    </ul>
  );
}
