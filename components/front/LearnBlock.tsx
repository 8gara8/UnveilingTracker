// Learn something (SPEC §7 "FrontPage and the front blocks", `#learn`): `frontLearn()`'s piece as the Learn card (the kind label, the title as an `h3` linked to `/learn/<id>`, the first
// sentence of its text), then `front.moreLearn` linked to `/learn`. Empty state `empty.learn`.
//
// New for this project; Cyber has no counterpart.
import Link from "next/link";
import { Empty, Section } from "@/components/layout/chrome";
import { LearnCard } from "@/components/learn/LearnCard";
import type { Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";
import type { LearnPiece } from "@/lib/schema/learn";

export function LearnBlock({ piece, lang }: { piece: LearnPiece | null; lang: Lang }) {
  return (
    <Section id="learn" title={pageText("front.learn", lang)} className="column">
      {piece === null ? (
        <Empty>{pageText("empty.learn", lang)}</Empty>
      ) : (
        <>
          <LearnCard piece={piece} lang={lang} />
          <p className="mt-2">
            <Link href="/learn" className="tap inline-flex items-center text-[14px] font-semibold text-fg">
              {pageText("front.moreLearn", lang)}<span aria-hidden="true">{" →"}</span>
            </Link>
          </p>
        </>
      )}
    </Section>
  );
}
