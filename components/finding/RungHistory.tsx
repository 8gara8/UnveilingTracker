// The ladder history as a dated list (SPEC §7 "FindingPage", How sure we are, in full): one entry for each time the finding's rung was
// recorded, oldest first, each with its date, its rung in words, who recorded it and when (`rungRecorded()`), its note when it has one and
// the source that shows it (`sourceLine()`, through `ExternalLink` and `safeHref()`). A fall to Disputed or Retracted is written in the
// brick colour, with its word. Every piece of text goes through `PlainText`. Props: components/finding/props.ts, and three optional ones
// that the frozen props lack: `findingId` and `anchoredElsewhere`, so that each source this list is the first to print on the page gets
// its anchor `src-<finding id>-<source id>` (a source that Go deeper already anchors does not get a second one, since an id is unique on a
// page; `claimSourceAnchor()` of ./source-anchors.ts decides), and `removedPaths`, so that a note, or a source's address, title or publisher, that a `removed` correction names shows `REMOVED_TEXT`
// (a removed address leaves the source as plain text).
//
// New for this project; Cyber has no counterpart.
import { rungRecorded } from "@/lib/page-text";
import { isFellRung } from "@/lib/rungs";
import { RUNG_INFO } from "@/lib/vocab";
import { L10nText, SourceRef } from "./parts";
import { claimSourceAnchor } from "./source-anchors";
import { dateIn, l10nOrRemoved } from "./text";
import type { RungHistoryProps } from "./props";

export interface RungHistoryExtraProps {
  findingId?: string;
  /** Source ids that the lists above this one on the page already anchor (Go deeper: `anchoredBefore()` of ./source-anchors.ts). */
  anchoredElsewhere?: ReadonlySet<string>;
  removedPaths?: readonly string[];
}

export function RungHistory({ finding, lang, findingId, anchoredElsewhere, removedPaths = [] }: RungHistoryProps & RungHistoryExtraProps) {
  const anchored = new Set<string>(anchoredElsewhere ?? []);
  return (
    <ol className="space-y-4">
      {finding.rung_history.map((entry, i) => {
        const at = finding.sources.findIndex((s) => s.id === entry.source_id);
        const source = at < 0 ? undefined : finding.sources[at];
        // The first entry to print a source carries its anchor; a caller that names no finding has none.
        const anchorId = claimSourceAnchor(anchored, findingId, finding.sources, entry.source_id);
        return (
          <li key={`${entry.date}-${entry.rung}-${i}`} className="text-[15px] leading-[1.5]">
            <p>
              <time dateTime={entry.date} className="font-mono text-[12px] tracking-[0.04em] text-muted">{dateIn(entry.date, lang)}</time>
              {" · "}
              <span className={`font-mono text-[12px] uppercase tracking-[0.08em] ${isFellRung(entry.rung) ? "text-fell" : "text-fg"}`}>{RUNG_INFO[entry.rung][lang]}</span>
            </p>
            {entry.note === null ? null : (
              <p className="mt-0.5 text-soft"><L10nText value={l10nOrRemoved(entry.note, `rung_history.${i}.note`, removedPaths)} lang={lang} /></p>
            )}
            {source === undefined ? null : (
              <p id={anchorId} className="mt-0.5 [overflow-wrap:anywhere]">
                <SourceRef sources={finding.sources} sourceId={source.id} removedPaths={removedPaths} lang={lang} />
              </p>
            )}
            <p className="mt-0.5 text-[13px] text-muted">{rungRecorded(entry.by, entry.recorded)[lang]}</p>
          </li>
        );
      })}
    </ol>
  );
}
