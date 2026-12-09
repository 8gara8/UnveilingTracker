// Big claims waiting (SPEC §7 "FrontPage and the front blocks", `#big-claims`): `front.bigClaimsIntro`, then `bigClaimsWaiting()`, at most 10: each a row (the "Waiting since" line,
// the title, the kicker row), then `front.bigIfLabel` and the finding's `big_if_holds` sentence, which prints `REMOVED_TEXT` once a `removed` correction took it. Past
// 10, `andMore(n)`. The intro is shown with the empty line too, so a reader learns what the block is for. Empty state `front.noClaims`.
//
// New for this project; Cyber has no counterpart.
import { l10nOrRemoved } from "@/components/finding/text";
import { Empty, Section } from "@/components/layout/chrome";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import { andMore, pageText, waitingSince } from "@/lib/page-text";
import { FrontRows } from "./FrontRows";
import type { FrontClaimRow, FrontPageProps } from "./props";

export function BigClaims({ claims, lang }: { claims: FrontPageProps["claims"]; lang: Lang }) {
  const byId = new Map<string, FrontClaimRow>(claims.rows.map((row) => [row.finding.id, row]));
  return (
    <Section id="big-claims" title={pageText("front.bigClaims", lang)} className="column">
      <p className="mb-4 max-w-[72ch] text-[15px] leading-[24px] text-soft">{pageText("front.bigClaimsIntro", lang)}</p>
      {claims.rows.length === 0 ? (
        <Empty>{pageText("front.noClaims", lang)}</Empty>
      ) : (
        <>
          <FrontRows
            rows={claims.rows}
            lang={lang}
            line={(row) => waitingSince(row.finding.first_published)[lang]}
            extra={(row) => {
              const sentence = byId.get(row.finding.id)?.sentence ?? null;
              return sentence === null ? null : (
                <p className="mt-2 max-w-[72ch] text-[15px] leading-[24px] text-soft">
                  <span className="explainer-label mr-1">{pageText("front.bigIfLabel", lang)}</span>{" "}
                  <PlainText text={t(l10nOrRemoved(sentence, "big_if_holds", row.removedPaths), lang)} />
                </p>
              );
            }}
          />
          {claims.more === 0 ? null : <p className="mt-3 text-[14px] leading-[24px] text-soft">{andMore(claims.more)[lang]}</p>}
        </>
      )}
    </Section>
  );
}
