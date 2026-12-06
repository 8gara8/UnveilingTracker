// The small pieces the sections of a brief page share (SPEC §7 "BriefView and section order"): a text's paragraphs, the disclosure
// line, the "↓" and "→" links to a finding, the numbered links to the brief's own sources, a source as the line that names its
// title, publisher and kind, and the compact finding card that the deep dive and the review's remarkable finding use. Every
// piece of model text goes through `PlainText` or `Counted`, every link to a source through `ExternalLink`, and every fixed
// word comes from lib/page-text.ts or lib/vocab.ts, so the page reads the same in the language `lang` names. Colours only through
// the tokens of app/globals.css.
//
// A finding's title is read through `findingTitle()`, and the maker its chip names through `makerShown()`, so a page that is given a path
// that a `removed` correction names (SPEC §4.10) prints `REMOVED_TEXT`, never the stored words, as the finding lane's components do. A
// date goes through `dateIn()`, so it is written in the page's language.
//
// Cyber's components/brief/brief-parts.tsx at the fork commit 3ced1fb, adapted: `ReadLink` (the "↓" link named for its headline)
// and the id-checked anchors are Cyber's; Cyber's Aside, ItemRef and FootBlock give way to this project's finding card, source
// refs and sections, and a link's name is `readTitle()` of lib/page-text.ts.
import Link from "next/link";
import type { ReactNode } from "react";
import { AiChip } from "@/components/finding/AiChip";
import { FieldCode } from "@/components/finding/FieldCode";
import { LadderBar } from "@/components/finding/LadderBar";
import type { FindingView } from "@/components/finding/props";
import { SignificancePips } from "@/components/finding/SignificancePips";
import { dateIn, l10nOrRemoved, makerShown } from "@/components/finding/text";
import { ExternalLink } from "@/components/ui/ExternalLink";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import { readTitle, sourceNumber } from "@/lib/page-text";
import type { BriefSource } from "@/lib/schema/common";
import { briefSourceAnchor, findingAnchor, findingPath } from "@/lib/site";
import { DISCLOSURE, FELL_RUNGS, RUNG_INFO, SOURCE_KIND_INFO } from "@/lib/vocab";

/** A model text's paragraphs: it breaks at each blank line (SPEC §7 DeepDive), and a paragraph's text has no white space around it. */
export function paragraphsOf(text: string): string[] {
  return text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p !== "");
}

/** `DISCLOSURE` (SPEC §4.2, §4.4) under a line or section whose path the brief's `disclosure` lists, in `lang`. */
export function DisclosureLine({ lang }: { lang: Lang }) {
  return <p className="mt-2 text-[13px] italic leading-[1.5] text-muted">{DISCLOSURE[lang]}</p>;
}

/** The finding `id` as the page was given it, or undefined: an own key only, so an id like `constructor` is one the page does not know. */
export function viewOf(findings: Readonly<Record<string, FindingView>>, id: string): FindingView | undefined {
  return Object.hasOwn(findings, id) ? findings[id] : undefined;
}

/**
 * A finding's title as a page prints it: the stored title, or `REMOVED_TEXT` when a `removed` correction names `title` (the second line
 * of defence of SPEC §4.10: a page given a removed path never prints the stored words).
 */
export function findingTitle(view: Pick<FindingView, "finding" | "removedPaths">, lang: Lang): string {
  return t(l10nOrRemoved(view.finding.title, "title", view.removedPaths), lang);
}

/**
 * The link from a sentence or a line to a finding: "↓" to its block on this page when `onPage` (the id is the block's anchor), else
 * "→" to its own page. Named by `readTitle()`, so a screen reader hears where it goes, not the arrow. A title with nothing but white
 * space in it (`readTitle()` throws on one) names the link by the finding's id instead, so one odd record never fails the build.
 */
export function ReadLink({ id, title, onPage, lang }: { id: string; title: string; onPage: boolean; lang: Lang }) {
  const className = "ml-1 inline-block px-1 font-mono text-[13px] no-underline hover:underline";
  const label = readTitle(title.trim() === "" ? id : title)[lang];
  return onPage
    ? <a href={findingAnchor(id)} aria-label={label} className={className}>↓</a>
    : <Link href={findingPath(id)} aria-label={label} className={className}>→</Link>;
}

/** A source id → its number in the brief's own source list (counted from 1, the order of `brief.sources`). */
export type SourceIndex = Readonly<Record<string, number>>;

/** The numbers of a brief's sources, by id. */
export function sourceIndex(sources: readonly Pick<BriefSource, "id">[]): SourceIndex {
  return Object.fromEntries(sources.map((s, i) => [s.id, i + 1]));
}

/**
 * Bracketed links to the numbered source list, `[1][4]`, each to `#src-b<k>` (the anchor of `SourcesList`), named "Source 1". An id that
 * is not in the list is left out, and an id given twice shows once.
 */
export function SourceRefs({ ids, index, lang }: { ids: readonly string[]; index: SourceIndex; lang: Lang }) {
  const known = [...new Set(ids)].filter((id) => Object.hasOwn(index, id));
  if (known.length === 0) return null;
  return (
    <span className="whitespace-nowrap font-mono text-[11px]">
      {known.map((id) => (
        <a key={id} href={briefSourceAnchor(id)} aria-label={sourceNumber(index[id]!)[lang]} className="ml-1 px-0.5 align-super text-fg no-underline hover:underline">
          [{index[id]}]
        </a>
      ))}
    </span>
  );
}

/** A brief source as the one line that names it: its title as the link, then the publisher and the kind of record, in muted mono. */
export function BriefSourceLine({ source, lang }: { source: BriefSource; lang: Lang }) {
  return (
    <>
      <ExternalLink href={source.url}><PlainText text={source.title} /></ExternalLink>
      <span className="text-muted">
        {" · "}<PlainText text={source.publisher} />{" · "}{SOURCE_KIND_INFO[source.kind][lang]}
        {source.published_at === null ? null : <>{" · "}<time dateTime={source.published_at}>{dateIn(source.published_at.slice(0, 10), lang)}</time></>}
      </span>
    </>
  );
}

/**
 * A finding as a compact card: the kicker row (the field's code, the significance pips, the AI chip and the ladder bar, all as the
 * finding is filed), its title as a heading (`h3` by default, `h4` inside a section that has its own `h3`) linked to its page, and what
 * `children` add. The deep dive and the review's
 * remarkable finding use it; the full explainer stays on the finding's page.
 */
export function FindingCard({ view, lang, as: Heading = "h3", children }: { view: FindingView; lang: Lang; as?: "h3" | "h4"; children?: ReactNode }) {
  const f = view.finding;
  return (
    <div className="card">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <FieldCode field={f.field} lang={lang} />
        <SignificancePips significance={f.significance} lang={lang} />
        <AiChip role={f.ai.role} confidence={f.ai.confidence} maker={makerShown(view)} lang={lang} />
        <LadderBar rung={f.rung} lang={lang} />
      </div>
      <Heading className="display mt-3 text-[20px] leading-[1.25]">
        <Link href={findingPath(f.id)}><PlainText text={findingTitle(view, lang)} /></Link>
      </Heading>
      {children}
    </div>
  );
}

/**
 * A list of findings, each once and in the order given, as the title linked to its page with the rung it stands at now in words (in the fell
 * colour for Disputed and Retracted). An id the loader did not keep is left out; with none left the list is too (null).
 */
export function FindingLinkList({ ids, findings, lang }: { ids: readonly string[]; findings: Readonly<Record<string, FindingView>>; lang: Lang }) {
  const views = [...new Set(ids)].flatMap((id) => viewOf(findings, id) ?? []);
  if (views.length === 0) return null;
  return (
    <ul className="flex flex-col">
      {views.map((view) => (
        <li key={view.finding.id} className="border-b border-dotted border-line py-2 text-[15px] leading-[24px]">
          <Link href={findingPath(view.finding.id)} className="font-display text-[17px] font-semibold"><PlainText text={findingTitle(view, lang)} /></Link>
          {" "}
          <span className={`ml-1 font-mono text-[12px] uppercase tracking-[0.08em] ${(FELL_RUNGS as readonly string[]).includes(view.finding.rung) ? "text-fell" : "text-muted"}`}>
            {RUNG_INFO[view.finding.rung][lang]}
          </span>
        </li>
      ))}
    </ul>
  );
}
