// The explainer (SPEC §7 "Explainer", Appendix A.4, A.6): the finding's parts as small labelled rows, 12 px apart, so that a reader can
// skim the labels and stop anywhere (the label is Plex Sans 600, uppercase, 11 px, in `--ink-mute`; the text Newsreader at 17 to 18 px).
// `ai_helped` null shows `NO_AI_PART`. Background links each defined term, at its first occurrence, to `/glossary#<term id>` (the rule is in
// ./term-links.ts; a Chinese page's Background with no Chinese text is English, so it is in `<span lang="en">` and linked by the English rules). A part a
// `removed` correction names shows `REMOVED_TEXT` in its place (SPEC §4.10). Then, when `goDeeper` is not empty, Go deeper: the sources
// as links, "Paper, Nature", through `sourceLine()` of lib/sources.ts and `safeHref()`, each `<li>` carrying its anchor `src-<finding
// id>-<source id>` when the caller names the finding (a source listed twice has it once; ./source-anchors.ts). `afterParts` is where the figure goes, between the parts and Go deeper (SPEC §7
// "FindingPage": six parts, figure, Go deeper). Every piece of text goes through `PlainText`. Props: components/finding/props.ts, and
// two optional ones that the frozen props lack: `findingId`, for the anchors, and `afterParts`.
//
// New for this project; Cyber has no counterpart.
import type { ReactNode } from "react";
import Link from "next/link";
import { PlainText } from "@/components/ui/PlainText";
import { HTML_LANG, shownLang, t, type L10n, type Lang } from "@/lib/i18n";
import { glossaryPath } from "@/lib/site";
import { EXPLAINER_PART_INFO, GO_DEEPER_LABEL, NO_AI_PART, REMOVED_TEXT, type ExplainerPart } from "@/lib/vocab";
import { L10nText, SourceLink } from "./parts";
import type { ExplainerProps, TermRef } from "./props";
import { claimSourceAnchor } from "./source-anchors";
import { splitTermLinks } from "./term-links";
import { isRemoved } from "./text";

export interface ExplainerExtraProps {
  /** The finding's id: with it each Go deeper source gets its anchor. */
  findingId?: string;
  /** What goes between the parts and Go deeper: the figure. */
  afterParts?: ReactNode;
}

/**
 * A string with each defined term linked at its first occurrence to its place on the Glossary. It is read in the language it is actually in
 * (`shownLang()`): on a Chinese page a Background with no Chinese text is the English text, which is matched by the English rules (whole words)
 * against the English terms and, as `L10nText` does, set inside `<span lang="en">` so that the browser picks the right glyphs and a screen reader
 * the right voice (SPEC §6).
 */
function LinkedText({ value, terms, lang }: { value: L10n; terms: readonly TermRef[]; lang: Lang }) {
  const shown = shownLang(value, lang);
  const runs = splitTermLinks(t(value, lang), terms, shown).map((run, i) =>
    run.termId === null ? <PlainText key={i} text={run.text} /> : <Link key={i} href={glossaryPath(run.termId)}><PlainText text={run.text} /></Link>);
  return shown === lang ? <>{runs}</> : <span lang={HTML_LANG[shown]}>{runs}</span>;
}

function PartText({ part, explainer, terms, removedPaths, lang }: Pick<ExplainerProps, "explainer" | "terms" | "removedPaths" | "lang"> & { part: ExplainerPart }) {
  const value = explainer[part];
  if (value === null) return <PlainText text={NO_AI_PART[lang]} />;
  if (isRemoved(`explainer.${part}`, removedPaths)) return <PlainText text={REMOVED_TEXT[lang]} />;
  if (part === "background" && terms.length > 0) return <LinkedText value={value} terms={terms} lang={lang} />;
  return <L10nText value={value} lang={lang} />;
}

export function Explainer({ explainer, parts, goDeeper, terms, removedPaths, lang, findingId, afterParts }: ExplainerProps & ExplainerExtraProps) {
  // Go deeper is the first list of the page to print a source, so it claims each anchor first (a source listed twice gets its id once).
  const claimed = new Set<string>();
  return (
    <div className="mt-3 grid gap-3">
      <dl className="explainer">
        {parts.map((part) => (
          <div key={part} data-part={part}>
            <dt className="explainer-label">{EXPLAINER_PART_INFO[part][lang]}</dt>
            <dd className="m-0 mt-1">
              <p className="prose-serif [text-wrap:pretty]"><PartText part={part} explainer={explainer} terms={terms} removedPaths={removedPaths} lang={lang} /></p>
            </dd>
          </div>
        ))}
      </dl>
      {afterParts}
      {goDeeper.length > 0 ? (
        <dl className="explainer">
          <div data-part="go-deeper">
            <dt className="explainer-label">{GO_DEEPER_LABEL[lang]}</dt>
            <dd className="m-0 mt-1">
              <ul className="space-y-1.5 text-[15px] leading-[1.5]">
                {goDeeper.map((source, i) => (
                  <li key={`${i}-${source.id}`} id={claimSourceAnchor(claimed, findingId, goDeeper, source.id)} className="[overflow-wrap:anywhere]">
                    <SourceLink source={source} lang={lang} />
                    <span className="block text-[13px] text-muted"><PlainText text={source.title} /></span>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        </dl>
      ) : null}
    </div>
  );
}
