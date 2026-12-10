// One correction's banner (SPEC §4.10, §7 "FindingPage"): `role="note"`, a left rule on the panel colour. The type word and the date in
// mono ("Corrected 14 Oct 2026") and the part the correction names in words (`correctionPathLabel()` of lib/vocab.ts: "Development 3, text", never the stored
// path "developments.2.text"; SPEC §0.4 row 733; English until P6, so a Chinese page sets it in an English-language span), then what it now says, then the reason with the source link when it
// has one and, when it refiles the finding, the sentence that says so. What it now says is `correctionText()` of lib/site-data.ts: at a path that holds
// one id of a vocabulary (`field`, `kind`, `significance`, `ai.role`, `ai.confidence`) the id's label, "AI-solved", never `ai_solved`, with
// the label it replaces ("AI-tool → AI-solved"); at a free-text path the stored text, `now "<text>"`. A `removed` correction says which part
// was removed and why, never the text (its `after` is `REMOVED_TEXT`). The brief's corrections list and the Glossary use this banner too:
// it takes any correction, whatever record it names. Every piece of text goes through `PlainText`; the source through `ExternalLink`.
// Props: components/finding/props.ts.
//
// Cyber's components/brief/CorrectionBanner.tsx at the fork commit 3ced1fb, adapted: the `role="note"` banner on the panel with a left
// rule, the mono type word and date, and the source link are Cyber's; this project's banner is one correction (the page lists them, newest
// first), has no hold-back state, prints a vocabulary path's labels, adds the removed and refiled forms and its words are in both languages.
import { ExternalLink } from "@/components/ui/ExternalLink";
import { PlainText } from "@/components/ui/PlainText";
import { correctionWord, pageText } from "@/lib/page-text";
import { correctionText, isIdPath } from "@/lib/site-data";
import { correctionPathLabel } from "@/lib/vocab";
import type { CorrectionBannerProps } from "./props";
import { L10nText } from "./parts";
import { dateIn } from "./text";

/** The paths whose correction refiles a finding (SPEC §4.10): the five that hold one id of a vocabulary, and `subfield`. */
const REFILING_PATHS: readonly string[] = ["field", "subfield", "kind", "significance", "ai.role", "ai.confidence"];

export function CorrectionBanner({ correction, lang }: CorrectionBannerProps) {
  const after = correctionText(correction, "after", lang);
  const refiles = correction.type !== "removed" && REFILING_PATHS.includes(correction.path);
  return (
    <div id={correction.id} role="note" className="border-l-2 border-rule bg-panel px-3 py-2 text-[14px] leading-[1.6] text-soft">
      <p>
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-fg">
          {correctionWord(correction.type)[lang]} <time dateTime={correction.date}>{dateIn(correction.date, lang)}</time>
        </span>
        {" · "}
        <span className="font-mono text-[12px] [overflow-wrap:anywhere]" lang={lang === "zh" ? "en" : undefined}><PlainText text={correctionPathLabel(correction.path)} /></span>
      </p>
      <p className="mt-0.5 leading-[24px]">
        {correction.type === "removed" ? (
          <PlainText text={after} />
        ) : isIdPath(correction.path) ? (
          <><PlainText text={correctionText(correction, "before", lang)} />{" → "}<PlainText text={after} /></>
        ) : (
          <>{pageText("correction.now", lang)} <q><PlainText text={after} /></q></>
        )}
      </p>
      <p className="mt-0.5 leading-[24px]">
        <L10nText value={correction.reason} lang={lang} />
        {correction.source_url === null ? null : <>{" "}<ExternalLink href={correction.source_url}>{pageText("correction.source", lang)}</ExternalLink></>}
      </p>
      {refiles ? <p className="mt-1 text-[13px] text-muted">{pageText("correction.refiled", lang)}</p> : null}
    </div>
  );
}
