// A Learn piece (SPEC §7 "LearnPage and the Learn pages", §4.16): the dateline with the kind's label (`LEARN_KIND_INFO`), the title as the page's one `h1`, the line
// `learnDates()` ("Published 12 Dec 2026 · First used in the issue of 19 Dec 2026", the first-used phrase linked to the issue; "Held for a later issue" while no issue has used
// it), the text in `.prose-serif` with a paragraph at each blank line (as `DeepDive` does), `DISCLOSURE` when `disclosure` is true, then, with these ids, `#based-on`
// (each `based_on` finding as a `FindingList` row with its badges; in a discovery the first, the finding it retells, is headed `learn.retells` and the others `learn.alsoBasedOn`), `#terms` (each term
// linked to `/glossary#<id>`), `#sources` (the piece's own sources, numbered, each `<li id="src-l<n>">` with `sourceLine()` as the link), `#corrections` (a banner for each
// correction that names the piece), and `learn.report`, linked to the report section of About. A section with nothing to show is left out; a finding or a term the
// loader did not keep is left out, never shown as a bare id. Every stored text goes through `PlainText`, every address through `ExternalLink`. A server component.
//
// New for this project; Cyber has no Learn piece (components/brief/DeepDive.tsx and SourcesList.tsx are the patterns).
import Link from "next/link";
import { paragraphsOf } from "@/components/brief/brief-parts";
import { CorrectionBanner } from "@/components/finding/CorrectionBanner";
import { Disclosure } from "@/components/finding/parts";
import { Dateline, Section } from "@/components/layout/chrome";
import type { LearnPageProps } from "@/components/learn/props";
import { FindingList } from "@/components/pages/FindingList";
import { ExternalLink } from "@/components/ui/ExternalLink";
import { PlainText } from "@/components/ui/PlainText";
import { t } from "@/lib/i18n";
import { learnDates, pageText } from "@/lib/page-text";
import { glossaryPath, issuePath, learnSourceAnchor } from "@/lib/site";
import { sourceLine } from "@/lib/sources";
import { LEARN_KIND_INFO } from "@/lib/vocab";

/** The "Published ..." line: with an issue the piece was first used in, the first-used phrase (after the dot) is the link to it. */
function DatesLine({ piece, issue, lang }: Pick<LearnPageProps, "piece" | "issue" | "lang">) {
  const line = learnDates(piece.published, piece.first_used)[lang];
  if (issue === null) return <>{line}</>;
  const cut = line.indexOf(" · ");
  return (
    <>
      {line.slice(0, cut + 3)}
      <Link href={issuePath(issue.id)}>{line.slice(cut + 3)}</Link>
    </>
  );
}

export function LearnPage({ lang, piece, issue, basedOn, retellsLoaded, allCorrections, stored, terms, corrections }: LearnPageProps) {
  const label = (key: Parameters<typeof pageText>[0]): string => pageText(key, lang);
  const retold = piece.kind === "discovery" && retellsLoaded ? basedOn.find((f) => f.id === piece.based_on[0]) : undefined;
  const others = basedOn.filter((f) => f !== retold);
  return (
    <article className="column">
      <div className="mb-2">
        <Dateline>{LEARN_KIND_INFO[piece.kind][lang]}</Dateline>
        <h1 className="brief-h1 mt-2"><PlainText text={t(piece.title, lang)} /></h1>
        <p className="mt-2 font-mono text-[12px] leading-[24px] tracking-[0.04em] text-muted tabular-nums"><DatesLine piece={piece} issue={issue} lang={lang} /></p>
      </div>

      <div className="mt-6 flex flex-col gap-4">
        {paragraphsOf(t(piece.text, lang)).map((paragraph, i) => (
          <p key={i} className="prose-serif [text-wrap:pretty]"><PlainText text={paragraph} /></p>
        ))}
      </div>
      {piece.disclosure ? <Disclosure lang={lang} /> : null}

      {basedOn.length === 0 ? null : (
        <Section id="based-on" title={label("learn.basedOn")}>
          {retold === undefined ? null : (
            <div className="mb-4">
              <h3 className="kicker mb-2 text-fg">{label("learn.retells")}</h3>
              <FindingList findings={[retold]} corrections={allCorrections} stored={stored} lang={lang} />
            </div>
          )}
          {others.length === 0 ? null : (
            <div>
              {/* A discovery's other findings have their own heading, so a screen reader does not file them under "The finding it retells"; a concept card's findings need none. */}
              {retold === undefined ? null : <h3 className="kicker mb-2 text-fg">{label("learn.alsoBasedOn")}</h3>}
              <FindingList findings={others} corrections={allCorrections} stored={stored} lang={lang} />
            </div>
          )}
        </Section>
      )}

      {terms.length === 0 ? null : (
        <Section id="terms" title={label("finding.terms")}>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[15px] leading-[24px]">
            {terms.map((term) => (
              <li key={term.id}><Link href={glossaryPath(term.id)} className="tap inline-flex items-center"><PlainText text={t(term.name, lang)} /></Link></li>
            ))}
          </ul>
        </Section>
      )}

      {piece.sources.length === 0 ? null : (
        <Section id="sources" title={label("brief.sources")}>
          <ol>
            {piece.sources.map((source, i) => (
              <li key={source.id} id={learnSourceAnchor(source.id).slice(1)} className="flex gap-2.5 border-b border-dotted border-line py-2 text-[14px] leading-[24px]">
                <span className="tabular shrink-0 pt-px text-[12px] text-muted">[{i + 1}]</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <ExternalLink href={source.url} title={source.title}><PlainText text={sourceLine(source.kind, source.publisher, lang)} /></ExternalLink>
                </span>
              </li>
            ))}
          </ol>
        </Section>
      )}

      {corrections.length === 0 ? null : (
        <Section id="corrections" title={label("brief.corrections")}>
          <div className="flex flex-col gap-4">
            {corrections.map((c) => <CorrectionBanner key={c.id} correction={c} lang={lang} />)}
          </div>
        </Section>
      )}

      <p className="mt-8 text-[14px] leading-[24px]">
        <Link href="/about#report" className="tap inline-flex items-center font-semibold">{label("learn.report")}</Link>
      </p>
    </article>
  );
}
