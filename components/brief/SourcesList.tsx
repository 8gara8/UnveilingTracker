// The brief's own sources (SPEC §7 "BriefView and section order", `#sources`): a collapsed `<details>` whose summary reads "Sources (12)"
// (`sourcesSummary()`), then the numbered list, each `<li id="src-b<k>">` (the anchor `briefSourceAnchor()` writes, which the `[n]`
// links of the ideas, the also-noted lines, the deep dive and the strongest evidence against point to) with its number, title as a link
// (`ExternalLink`), publisher, kind of record and date. Left out by the caller when the brief has no source. A finding's own sources are
// on its block and its page, with their own anchors, not here.
//
// Cyber's components/brief/sources.tsx at the fork commit 3ced1fb, adapted: the numbered `<ol>` of `<li id="src-...">` lines, the number in
// brackets and the closed `<details>` with a counted summary are Cyber's; this project's line is the title, publisher, kind and date of
// a primary record (no outlet, tier, language or state label), and its words come from lib/page-text.ts and lib/vocab.ts.
import type { Lang } from "@/lib/i18n";
import { sourcesSummary } from "@/lib/page-text";
import type { BriefSource } from "@/lib/schema/common";
import { briefSourceAnchor } from "@/lib/site";
import { BriefSourceLine } from "./brief-parts";

export interface SourcesListProps {
  sources: readonly BriefSource[];
  lang: Lang;
}

export function SourcesList({ sources, lang }: SourcesListProps) {
  return (
    <details id="sources" className="mt-9">
      <summary className="tap flex cursor-pointer items-center border-t border-rule pt-2 font-sans text-[11px] font-semibold uppercase tracking-[0.22em] text-fg">
        {sourcesSummary(sources.length)[lang]}
      </summary>
      <ol className="mt-3">
        {sources.map((source, i) => (
          <li key={source.id} id={briefSourceAnchor(source.id).slice(1)} className="flex gap-2.5 border-b border-dotted border-line py-2 text-[14px] leading-[24px]">
            <span className="tabular shrink-0 pt-px text-[12px] text-muted">[{i + 1}]</span>
            <span className="min-w-0 [overflow-wrap:anywhere]"><BriefSourceLine source={source} lang={lang} /></span>
          </li>
        ))}
      </ol>
    </details>
  );
}
