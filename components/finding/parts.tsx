// The small parts the finding block and the finding page share (SPEC §7 "FindingBlock", "Explainer", "FindingPage"): a bilingual string as
// plain text, the disclosure line, a source as the link `sourceLine()` writes, and the source's anchor id. Every piece of finding text goes
// through `PlainText`; every link through `ExternalLink` and `safeHref()`. Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart (Cyber's components/brief/sources.tsx is the pattern for `SourceLink`).
import { ExternalLink } from "@/components/ui/ExternalLink";
import { PlainText } from "@/components/ui/PlainText";
import { HTML_LANG, shownLang, t, type L10n, type Lang } from "@/lib/i18n";
import type { FindingSource } from "@/lib/schema/common";
import { sourceAnchor } from "@/lib/site";
import { sourceLine } from "@/lib/sources";
import { DISCLOSURE, REMOVED_TEXT } from "@/lib/vocab";
import { isRemoved } from "./text";

/**
 * A string a model wrote in both languages, as plain text in `lang`. A Chinese page shows the English text of a string whose `zh` is null
 * inside `<span lang="en">` (SPEC §6), so that the browser picks the right glyphs and a screen reader the right voice.
 */
export function L10nText({ value, lang }: { value: L10n; lang: Lang }) {
  const shown = shownLang(value, lang);
  return <PlainText text={t(value, lang)} lang={shown === lang ? undefined : HTML_LANG[shown]} />;
}

/**
 * `DISCLOSURE` (SPEC §4.2, §4.4): "This tracker is written by Claude, made by Anthropic.", under a finding that mentions Anthropic or Claude,
 * and under a line or section of a brief whose path the brief's `disclosure` lists (the brief page passes `className="mt-2"`). The one
 * element, so that the line is the same wherever it is printed; `className` is the margin above it.
 */
export function Disclosure({ lang, className = "mt-3" }: { lang: Lang; className?: string }) {
  return <p className={`${className} text-[13px] italic leading-[1.5] text-muted`}>{DISCLOSURE[lang]}</p>;
}

/** The `id` of a source's anchor, `src-<finding id>-<source id>` (SPEC §6 "Link formats"), without the `#` of its address. */
export function sourceDomId(findingId: string, sourceId: string): string {
  return sourceAnchor(findingId, sourceId).slice(1);
}

/** A source as the link `sourceLine()` writes it, "Paper, Nature": through `ExternalLink`, so an unsafe address is plain text. The title is the link's own title. */
export function SourceLink({ source, lang }: { source: FindingSource; lang: Lang }) {
  return (
    <ExternalLink href={source.url} title={source.title}>
      <PlainText text={sourceLine(source.kind, source.publisher, lang)} />
    </ExternalLink>
  );
}

/**
 * The finding's source `sourceId` as the line "Paper, Nature", a link unless a `removed` correction took its address out (SPEC §4.10): then the
 * line is plain text, and a removed publisher shows `REMOVED_TEXT`; a removed title is left off the link's own title. Null for a source the
 * finding lacks. `sources` is the finding's own list, so a source's place in it is the index its removed paths use (`sources.<i>.url`).
 */
export function SourceRef({ sources, sourceId, removedPaths, lang }: {
  sources: readonly FindingSource[]; sourceId: string; removedPaths: readonly string[]; lang: Lang;
}) {
  const at = sources.findIndex((s) => s.id === sourceId);
  const source = at < 0 ? undefined : sources[at];
  if (source === undefined) return null;
  const line = <PlainText text={isRemoved(`sources.${at}.publisher`, removedPaths) ? REMOVED_TEXT[lang] : sourceLine(source.kind, source.publisher, lang)} />;
  if (isRemoved(`sources.${at}.url`, removedPaths)) return line;
  return <ExternalLink href={source.url} title={isRemoved(`sources.${at}.title`, removedPaths) ? undefined : source.title}>{line}</ExternalLink>;
}
