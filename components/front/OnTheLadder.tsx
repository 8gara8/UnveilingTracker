// On the ladder (SPEC §7 "FrontPage and the front blocks", `#on-the-ladder`): the rung changes of the week (`movesThisWeek()`, those of a finding with no AI role left out), newest edition
// first, at most 10, each a `ClimbedOrFell` row whose new rung carries its route badge; past 10, `andMore(n)` linked to `/archive` (its visually hidden tail, `front.allMoves`, makes the link's name "and 2 more rung changes, in the Archive"). Empty state `front.noMoves`.
//
// New for this project; Cyber has no counterpart.
import Link from "next/link";
import { ClimbedOrFell } from "@/components/brief/ClimbedOrFell";
import { Empty, Section } from "@/components/layout/chrome";
import type { Lang } from "@/lib/i18n";
import { andMore, pageText } from "@/lib/page-text";
import type { FrontPageProps } from "./props";

export function OnTheLadder({ moves, lang }: { moves: FrontPageProps["moves"]; lang: Lang }) {
  return (
    <Section id="on-the-ladder" title={pageText("front.onTheLadder", lang)} className="column">
      {moves.changes.length === 0 ? (
        <Empty>{pageText("front.noMoves", lang)}</Empty>
      ) : (
        <>
          <ClimbedOrFell changes={moves.changes} findings={moves.findings} lang={lang} />
          {moves.more === 0 ? null : (
            <p className="mt-3">
              <Link href="/archive" className="tap inline-flex items-center text-[14px] font-semibold text-fg">{andMore(moves.more)[lang]}<span className="sr-only">{lang === "en" ? " " : ""}{pageText("front.allMoves", lang)}</span></Link>
            </p>
          )}
        </>
      )}
    </Section>
  );
}
