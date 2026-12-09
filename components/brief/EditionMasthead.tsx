// An edition's masthead (SPEC §7 "BriefView and section order", "Page frame"): the dateline with the format's label, the page's one `h1`
// (the edition's long Taipei date, `longDateText()`), the edition's kind and publish time (`editionLabel()` and `editionTime()`: "Full ·
// Published 03:56 Taipei", with "(late)" for a late edition and "English-only" for an edition whose Chinese is missing), the edition's
// own Pace sentence when the page is not the newest edition (the site masthead already shows the newest edition's; a day file has none,
// SPEC §12.5), a day file's one-line `note` as a paragraph under the kind and time ("Nothing filed today; 194 candidates screened."), and the
// edition's notice, `brief.status_note`, as a `role="note"`: the data-only, English-only or partial notice, all fixed templates of lib/vocab.ts.
// Nothing here is a model field, so nothing is counted (`data-words`). No `<header>` element: the page's one banner landmark is the site
// masthead (SPEC §7 Accessibility).
//
// Cyber's components/brief/EditionMasthead.tsx at the fork commit 3ced1fb, adapted: the dateline, the one `h1` and the `role="note"` notice
// are Cyber's; Cyber's Gap headline and counted masthead line give way to this project's edition label and time, and the Pace
// sentence of an older edition.
import { Dateline } from "@/components/layout/chrome";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import { editionLabel, editionTime, longDateText } from "@/lib/page-text";
import { isDayFile, type Brief } from "@/lib/schema/brief";
import { FORMAT_INFO, statusNote } from "@/lib/vocab";

export interface EditionMastheadProps {
  /** A stored daily, Monday or Sunday brief, or a day file (SPEC §12.5): the dateline is the format's label, `FORMAT_INFO.day` for a day file. */
  brief: Brief;
  /** True for the newest edition: its Pace sentence is the site masthead's, so it is not printed again here. */
  isLatest: boolean;
  lang: Lang;
}

/**
 * The edition's notice in `lang`: the brief's own `status_note`, else (a stored brief whose note is missing) the template its kind and
 * languages call for, so a data-only, partial or English-only edition always says so. Null for a full edition with its Chinese.
 */
export function editionNotice(brief: Pick<Brief, "edition" | "languages" | "status_note">, lang: Lang): string | null {
  if (brief.status_note !== null) return t(brief.status_note, lang);
  const note = statusNote({ edition: brief.edition, englishOnly: !brief.languages.zh, feeds: [] });
  return note === null ? null : note[lang];
}

export function EditionMasthead({ brief, isLatest, lang }: EditionMastheadProps) {
  const notice = editionNotice(brief, lang);
  const kind = editionLabel(brief.edition, !brief.languages.zh)[lang];
  const time = editionTime(brief.published_at, brief.late)[lang];
  const day = isDayFile(brief) ? brief : null;
  return (
    <div className="mb-2">
      <Dateline>{FORMAT_INFO[brief.format][lang]}</Dateline>
      <h1 className="brief-h1 mt-2">{longDateText(brief.date)[lang]}</h1>
      <p className="mt-2 font-mono text-[12px] tracking-[0.04em] text-muted tabular-nums">{kind} · {time}</p>
      {isDayFile(brief) || isLatest ? null : (
        <p className="mt-4 max-w-[72ch] font-display text-[17px] leading-[1.5] text-fg [text-wrap:pretty]">
          <PlainText text={t(brief.pace.sentence, lang)} />
        </p>
      )}
      {day === null || day.note === null ? null : (
        <p className="mt-4 max-w-[72ch] font-display text-[17px] leading-[1.5] text-fg [text-wrap:pretty]">
          <PlainText text={t(day.note, lang)} />
        </p>
      )}
      {notice === null ? null : (
        <p role="note" className="mt-3 max-w-[72ch] border-l-2 border-rule bg-badge px-3 py-2 text-[14px] leading-[1.5] text-fg">
          <PlainText text={notice} />
        </p>
      )}
    </div>
  );
}
