// The Learn list (SPEC §7 "LearnPage and the Learn pages"): the `h1` `nav.learn`, the line `learn.intro`, then two groups from `learnByKind()`, `learn.discoveries` and `learn.concepts`,
// each piece a `LearnCard` (the title linked, the first sentence) and under it "First used in" (`glossary.firstUsed`) with the issue's link, or `learn.unused`. A group
// with no piece is left out; with no piece at all the page says `empty.learn`. A piece whose `first_used` date has no loaded issue prints the date as plain text.
// A server component.
//
// New for this project; Cyber has no counterpart.
import Link from "next/link";
import { dateIn } from "@/components/finding/text";
import { Empty, PageHeader, Section } from "@/components/layout/chrome";
import { LearnCard } from "@/components/learn/LearnCard";
import type { LearnListProps, LearnRow } from "@/components/learn/props";
import { pageText } from "@/lib/page-text";
import { issuePath } from "@/lib/site";
import type { Lang } from "@/lib/i18n";

function Group({ id, title, rows, lang }: { id: string; title: string; rows: readonly LearnRow[]; lang: Lang }) {
  if (rows.length === 0) return null;
  return (
    <Section id={id} title={title}>
      <div className="divide-y divide-line border-y border-line">
        {rows.map(({ piece, issue }) => (
          <LearnCard key={piece.id} piece={piece} lang={lang}>
            <p className="mt-2 font-mono text-[12px] uppercase tracking-[0.08em] text-muted">
              {piece.first_used === null ? (
                <span>{pageText("learn.unused", lang)}</span>
              ) : (
                <>
                  <span>{pageText("glossary.firstUsed", lang)}</span>{" "}
                  {issue === null
                    ? <time dateTime={piece.first_used} className="text-fg">{dateIn(piece.first_used, lang)}</time>
                    : <Link href={issuePath(issue.id)} className="tap inline-flex items-center text-fg">{issue.title[lang]}</Link>}
                </>
              )}
            </p>
          </LearnCard>
        ))}
      </div>
    </Section>
  );
}

export function LearnList({ lang, discovery, concept }: LearnListProps) {
  const empty = discovery.length === 0 && concept.length === 0;
  return (
    <div className="column">
      <PageHeader title={pageText("nav.learn", lang)}>{empty ? null : pageText("learn.intro", lang)}</PageHeader>
      {empty ? (
        <Empty>{pageText("empty.learn", lang)}</Empty>
      ) : (
        <>
          <Group id="discoveries" title={pageText("learn.discoveries", lang)} rows={discovery} lang={lang} />
          <Group id="concepts" title={pageText("learn.concepts", lang)} rows={concept} lang={lang} />
        </>
      )}
    </div>
  );
}
