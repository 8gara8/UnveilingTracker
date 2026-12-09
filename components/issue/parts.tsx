// The two parts of the issue page that draw findings (SPEC §7 "IssueView and the issue pages"): `DevelopmentArticle` and `WaitingRows`.
//
// A development is an `<article id="<finding id>">` (the anchor `#<finding id>` of §6 "Link formats") with the kicker row built from the development's own snapshot
// (`field`, `significance`, `rung`, `route`, as the issue stored them on its date) and the finding's AI chip as filed on that date, with no Open badge (a
// snapshot has no artefacts); the finding's title (an `h3`, linked to its page, `REMOVED_TEXT` when a `removed` correction took it); the development's own
// words; in a special issue the finding's first record; and, when the finding's rung or route today differs from the snapshot, "Now:" and today's badge
// (`rungBadge()`, which is `routeBadge()` in English). `DISCLOSURE` follows when the issue lists this development's path.
//
// A waiting row is a `FindingList` row (date, title link, kicker row) with the finding's `big_if_holds` sentence under it (`BigIfHolds`, which says nothing
// once the finding climbed or fell, since the test is the rung), or, for a finding that has since climbed or fallen, "Now:" and its badge in the sentence's
// place. The rows are drawn here and not by `FindingList` because that list takes no per-row line; they use its classes and the same chips.
//
// Stored texts go through `PlainText`; every fixed word is from lib/page-text.ts. Server components, no state.
//
// New for this project; Cyber has no counterpart.
import Link from "next/link";
import { findingTitle } from "@/components/brief/brief-parts";
import { KickerRow } from "@/components/finding/KickerRow";
import { BigIfHolds } from "@/components/finding/page-lines";
import { Disclosure } from "@/components/finding/parts";
import type { FindingView } from "@/components/finding/props";
import { dateIn, makerShown, rungBadge } from "@/components/finding/text";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import { isBigClaimWaiting } from "@/lib/items";
import { firstRecord, pageText } from "@/lib/page-text";
import type { Finding } from "@/lib/schema/finding";
import type { Development } from "@/lib/schema/issue";
import { findingPath } from "@/lib/site";
import { claimedMaker } from "@/lib/site-data";

/** True when the finding's rung or route today differs from the development's snapshot (§7: then the article says where it stands now). */
export function movedSince(development: Pick<Development, "rung" | "route">, view: Pick<FindingView, "finding" | "route">): boolean {
  return view.finding.rung !== development.rung || view.route !== development.route;
}

/** "Now: Checked · rerun by another team", the line of a finding that moved since the issue. */
function NowAt({ view, lang, className }: { view: Pick<FindingView, "finding" | "route">; lang: Lang; className: string }) {
  return (
    <p className={className}>
      <span className="text-muted">{pageText("issue.nowAt", lang)}</span>{" "}
      <span className="text-fg">{rungBadge(view.finding.rung, view.route, lang)}</span>
    </p>
  );
}

export interface DevelopmentArticleProps {
  development: Development;
  /** The finding as it stands today (its rung, its route, the `removed` paths of its title). */
  view: FindingView;
  /** The finding as filed on the issue's date: only its AI role and confidence are read, for the chip. */
  filed: Finding;
  /** True in a special issue: the article prints the finding's first record. */
  special: boolean;
  /** True when the issue's `disclosure` lists this development. */
  disclosed: boolean;
  lang: Lang;
}

export function DevelopmentArticle({ development, view, filed, special, disclosed, lang }: DevelopmentArticleProps) {
  const id = development.finding_id;
  return (
    <article id={id} className="border-t border-line pt-5 first:border-t-0 first:pt-0">
      <KickerRow
        finding={{ field: development.field, significance: development.significance, rung: development.rung, ai: filed.ai }}
        route={development.route}
        maker={makerShown({ maker: claimedMaker(filed), removedPaths: view.removedPaths })}
        lang={lang}
      />
      <h3 className="display mt-3 text-[22px] leading-[1.2] text-fg [text-wrap:balance] md:text-[24px]">
        <Link href={findingPath(id)} className="tap flex items-center"><PlainText text={findingTitle(view, lang)} /></Link>
      </h3>
      {special ? <p className="kicker mt-1">{firstRecord(view.finding.first_published)[lang]}</p> : null}
      <p className="prose-serif mt-2 [text-wrap:pretty]"><PlainText text={t(development.text, lang)} /></p>
      {movedSince(development, view) ? <NowAt view={view} lang={lang} className="mt-2 font-mono text-[12px] uppercase tracking-[0.08em]" /> : null}
      {disclosed ? <Disclosure lang={lang} /> : null}
    </article>
  );
}

export interface WaitingRowsProps {
  /** The waiting findings the loader kept, in the issue's order (newest `first_published` first). */
  views: readonly FindingView[];
  lang: Lang;
}

export function WaitingRows({ views, lang }: WaitingRowsProps) {
  return (
    <ol className="divide-y divide-line border-y border-line">
      {views.map((view) => (
        <li key={view.finding.id} className="py-3">
          <p className="kicker">{dateIn(view.finding.first_published, lang)}</p>
          <Link href={findingPath(view.finding.id)} className="display tap mt-1 flex items-center text-[19px] leading-snug">
            <span><PlainText text={findingTitle(view, lang)} /></span>
          </Link>
          <KickerRow finding={view.finding} route={view.route} maker={makerShown(view)} lang={lang} className="mt-2" />
          {isBigClaimWaiting(view.finding)
            ? <BigIfHolds finding={view.finding} removedPaths={view.removedPaths} lang={lang} className="mt-2" />
            : <NowAt view={view} lang={lang} className="mt-2 font-mono text-[12px] uppercase tracking-[0.08em]" />}
        </li>
      ))}
    </ol>
  );
}
