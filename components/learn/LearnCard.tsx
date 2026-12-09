// The Learn piece's card (SPEC §7 "LearnPage and the Learn pages", "FrontPage and the front blocks" (the Learn something row), "IssueView and the issue pages"): the kind's label (`LEARN_KIND_INFO`), the title as an `h3` linked
// to `/learn/<id>`, and the first sentence of its text. The front page's Learn block, the issue page's `#learn` section and the `/learn` list all draw it, so a
// piece reads the same everywhere; `front.moreLearn` is the front page's own link and is not part of the card. The words go through `PlainText`: a Learn
// piece's own text is rewritten by publish (§8.7) and printed as stored, as an edition's own text is. A server component, no state.
//
// New for this project; Cyber has no Learn piece.
import Link from "next/link";
import type { ReactNode } from "react";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import type { LearnPiece } from "@/lib/schema/learn";
import { learnPath } from "@/lib/site";
import { splitSentences } from "@/lib/text";
import { LEARN_KIND_INFO } from "@/lib/vocab";

export interface LearnCardProps {
  /** The piece, as stored: only its id, kind, title and text are read. */
  piece: Pick<LearnPiece, "id" | "kind" | "title" | "text">;
  lang: Lang;
  /** A line under the sentence that the caller adds (the `/learn` list's "First used in" line). */
  children?: ReactNode;
}

export function LearnCard({ piece, lang, children }: LearnCardProps) {
  const sentence = splitSentences(t(piece.text, lang))[0] ?? null;
  return (
    <article className="py-3">
      <p className="kicker">{LEARN_KIND_INFO[piece.kind][lang]}</p>
      <h3 className="display mt-1 text-[19px] leading-snug">
        <Link href={learnPath(piece.id)} className="tap flex items-center"><PlainText text={t(piece.title, lang)} /></Link>
      </h3>
      {sentence === null ? null : <p className="mt-1 max-w-[72ch] text-[15px] leading-snug"><PlainText text={sentence} /></p>}
      {children}
    </article>
  );
}
