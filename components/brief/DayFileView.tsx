// A day file's page (SPEC §12.5 "Day files on /brief/[date] and in the Archive", §4.5): the stale banner (the newest edition only) and the masthead
// (the dateline `FORMAT_INFO.day`, the long date as the one `h1`, the kind and time line, the `note` as a paragraph and the notice), then, with these ids
// and in this order, `#breaking` (the Breaking finding as a `FindingBlock` story, with the `ClimbedOrFell` row of a fall above it), `#filed` (the other
// `items` as `FindingBlock` items, a returning entry as "Back with new facts"), `#climbed-or-fell`, `#corrections` and `#sources` (a collapsed
// `<details>`), then the links to the editions either side. No `#lead`, no `END_LINE` (that line stays on the stored briefs) and no Pace sentence: a day
// file has none, and the site masthead reads the newest metrics file. A section with nothing to show is left out, and so is a finding the loader did
// not keep. A fall that `#breaking` draws is not drawn again under `#climbed-or-fell`. Every fixed word comes from lib/page-text.ts and lib/vocab.ts.
//
// New for this project; Cyber has no counterpart.
import { FindingBlock } from "@/components/finding/FindingBlock";
import { Section } from "@/components/layout/chrome";
import { StaleBanner } from "@/components/layout/StaleBanner";
import { pageText } from "@/lib/page-text";
import { isFellRung } from "@/lib/rungs";
import type { DayFile } from "@/lib/schema/brief";
import { ClimbedOrFell } from "./ClimbedOrFell";
import { correctionLines, CorrectionsList } from "./CorrectionsList";
import { EditionLinks } from "./EditionLinks";
import { EditionMasthead } from "./EditionMasthead";
import type { BriefViewProps } from "./props";
import { SourcesList } from "./SourcesList";

export type DayFileViewProps = Omit<BriefViewProps, "brief" | "charts"> & { brief: DayFile };

export function DayFileView({
  lang, brief, findings, corrections, termNames, editionDates, issueTitles, learnTitles, isLatest, stale, prevDate, nextDate, editionCorrections,
}: DayFileViewProps) {
  const has = (id: string): boolean => Object.hasOwn(findings, id);
  const breaking = brief.breaking !== null && has(brief.breaking) ? brief.breaking : null;
  const breakingItem = breaking === null ? undefined : brief.items.find((item) => item.finding_id === breaking);
  const filed = brief.items.filter((item) => has(item.finding_id) && item.finding_id !== breaking);
  const changes = brief.rung_changes.filter((change) => has(change.finding_id));
  // A fall of the Breaking finding is drawn above its block, so the list of changes leaves it out.
  const fall = changes.filter((change) => change.finding_id === breaking && isFellRung(change.to));
  const others = changes.filter((change) => !fall.includes(change));
  const showCorrections = editionCorrections.length > 0
    || correctionLines(corrections, editionCorrections, findings, termNames, issueTitles, learnTitles).length > 0;
  const label = (key: Parameters<typeof pageText>[0]): string => pageText(key, lang);

  return (
    <article>
      <div className="column">
        {isLatest && stale !== null ? <StaleBanner {...stale} /> : null}
        <EditionMasthead brief={brief} isLatest={isLatest} lang={lang} />
      </div>

      {breaking === null ? null : (
        <Section id="breaking" title={label("front.breaking")} className="column">
          {fall.length === 0 ? null : <div className="mb-4"><ClimbedOrFell changes={fall} findings={findings} lang={lang} /></div>}
          <FindingBlock view={findings[breaking]!} depth="story" update={breakingItem?.update ?? null} lang={lang} />
        </Section>
      )}

      {filed.length === 0 ? null : (
        <Section id="filed" title={label("brief.filed")} className="column">
          <div className="flex flex-col gap-10">
            {filed.map((item) => <FindingBlock key={item.finding_id} view={findings[item.finding_id]!} depth="item" update={item.update} lang={lang} />)}
          </div>
        </Section>
      )}

      {others.length === 0 ? null : (
        <Section id="climbed-or-fell" title={label("brief.climbedOrFell")} className="column">
          <ClimbedOrFell changes={others} findings={findings} lang={lang} />
        </Section>
      )}

      {showCorrections ? (
        <Section id="corrections" title={label("brief.corrections")} className="column">
          <CorrectionsList
            corrections={corrections} editionCorrections={editionCorrections} findings={findings} termNames={termNames} editionDates={editionDates}
            issueTitles={issueTitles} learnTitles={learnTitles} lang={lang}
          />
        </Section>
      ) : null}

      {brief.sources.length === 0 ? null : (
        <div className="column">
          <SourcesList sources={brief.sources} lang={lang} />
        </div>
      )}

      <div className="column">
        <EditionLinks prevDate={prevDate} nextDate={nextDate} lang={lang} />
      </div>
    </article>
  );
}
