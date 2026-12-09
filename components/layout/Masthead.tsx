// The masthead (SPEC §7 "Page frame" `Masthead`): the sibling tab row (ME, Europe, Cyber, Unveiling, this site's marked), the wordmark
// "Unveiling Tracker" (Newsreader 600, the first word in italic) linking `/`, the tagline, the newest edition's Taipei date and
// publishing time, the Pace sentence (`PaceLine`) and the main tab row (the ten tabs of `MAIN_TABS`; `activeHref()` of ./props marks the page's own). With no edition loaded the date, the time and the Pace sentence
// are left out and the rest stays. There is no language switch before P6 and no day count. The wordmark is a paragraph, not a heading:
// every page has one `h1`, and it is the page's own (SPEC §7 Accessibility). Everything it shows comes in as props (`mastheadPropsFor()`
// of ./frame.ts), already in the page's language, and is drawn as React text. Server component; the two rows are `TabBar`s, the only
// client code in it.
//
// Cyber's components/layout/Masthead.tsx at the fork commit 3ced1fb, adapted: the three-row family masthead is Cyber's (sibling row, the
// double-ruled wordmark row, main row); its rubber stamp and "Daily before 08:00" line are dropped; the edition's date and time and the
// Pace sentence are this project's; the wordmark splits at its first space ("Unveiling" italic, "Tracker" upright).
import Link from "next/link";
import { TabBar } from "./TabBar";
import type { MastheadProps } from "./props";

/** The wordmark's two parts: the first word (italic) and the rest, split at the first space of the site's name. */
function wordmark(name: string): [first: string, rest: string] {
  const i = name.indexOf(" ");
  return i < 0 ? [name, ""] : [name.slice(0, i), name.slice(i + 1)];
}

/** The newest edition's Pace sentence, as the brief stores it (script-written, SPEC §5.2). */
function PaceLine({ sentence }: { sentence: string }) {
  return <p className="mt-2 max-w-[72ch] font-display text-[16px] leading-snug text-soft md:text-[17px]">{sentence}</p>;
}

export function Masthead({ siteName, tagline, edition, paceSentence, trackers, main }: MastheadProps) {
  const [first, rest] = wordmark(siteName);
  return (
    <header className="mb-2">
      <TabBar {...trackers} />
      <div className="mb-3 border-b-[3px] border-double border-rule pb-3">
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <p className="font-display text-[23px] font-semibold leading-none tracking-[-0.02em] md:text-[28px]">
            <Link href="/" className="inline-flex min-h-11 items-center whitespace-nowrap text-fg no-underline">
              <span className="italic">{first}</span>{rest ? ` ${rest}` : null}
            </Link>
          </p>
          <p className="font-display text-[16px] text-muted md:text-[18px]">{tagline}</p>
        </div>
        {edition ? <p className="kicker mt-1">{`${edition.dateText} · ${edition.timeText}`}</p> : null}
        {paceSentence ? <PaceLine sentence={paceSentence} /> : null}
      </div>
      <TabBar {...main} />
    </header>
  );
}
