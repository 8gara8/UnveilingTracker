// Climbed or fell (SPEC §7 "ClimbedOrFell", `#climbed-or-fell`): one row for each rung change the brief lists, newest first as the brief
// stores them: the finding's title (linked to its page), the change in words (`rungChange()`, "Preprint → Checked"), the note that
// the finding's own rung history recorded for that change, the date, and "(script)" when the re-check script found it, not the agent
// (`change.byScript`). A fall to Disputed or Retracted reads in the fell colour and always in words. The note is the rung entry of the
// same rung and date, and no note when that entry has none; a note, or a title, that a `removed` correction names (`rung_history.<i>.note`,
// `title`) prints `REMOVED_TEXT` (SPEC §4.10), and the date is written in the page's language. A change whose finding the loader did not
// keep is left out. Nothing here is a counted model field: a rung note is stored with its finding, and `computed.word_count` leaves it out.
//
// New for this project; Cyber has no counterpart.
import Link from "next/link";
import type { FindingView } from "@/components/finding/props";
import { dateIn, l10nOrRemoved } from "@/components/finding/text";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import { pageText, rungChange } from "@/lib/page-text";
import type { Brief, RungChange } from "@/lib/schema/brief";
import type { RungEntry } from "@/lib/schema/common";
import { findingPath } from "@/lib/site";
import { FELL_RUNGS } from "@/lib/vocab";
import { findingTitle, viewOf } from "./brief-parts";

export interface ClimbedOrFellProps {
  changes: Brief["rung_changes"];
  findings: Readonly<Record<string, FindingView>>;
  lang: Lang;
}

/** The place in `history` of the entry that a change records: the entry of the same rung on the same date, else the newest entry of that rung; -1 for none. */
export function indexOfChange(history: readonly RungEntry[], change: Pick<RungChange, "to" | "date">): number {
  const at = history.findIndex((e) => e.rung === change.to && e.date === change.date);
  return at >= 0 ? at : history.findLastIndex((e) => e.rung === change.to);
}

/** The finding's rung entry that a change records: the entry of the same rung on the same date, else the newest entry of that rung. */
export function entryOfChange(history: readonly RungEntry[], change: Pick<RungChange, "to" | "date">): RungEntry | undefined {
  return history[indexOfChange(history, change)];
}

export function ClimbedOrFell({ changes, findings, lang }: ClimbedOrFellProps) {
  return (
    <ul className="flex flex-col">
      {changes.map((change, i) => {
        const view = viewOf(findings, change.finding_id);
        if (view === undefined) return null;
        const at = indexOfChange(view.finding.rung_history, change);
        const entry = view.finding.rung_history[at];
        const note = entry?.note == null ? null : l10nOrRemoved(entry.note, `rung_history.${at}.note`, view.removedPaths);
        const fell = (FELL_RUNGS as readonly string[]).includes(change.to);
        return (
          <li key={`${change.finding_id}-${change.date}-${i}`} className="border-b border-dotted border-line py-3 text-[15px] leading-[1.6]">
            <Link href={findingPath(change.finding_id)} className="font-display text-[17px] font-semibold">
              <PlainText text={findingTitle(view, lang)} />
            </Link>
            <p className="mt-1 font-mono text-[12px] uppercase tracking-[0.08em]">
              <span className={fell ? "text-fell" : "text-fg"}>{rungChange(change.from, change.to)[lang]}</span>
              <span className="text-muted">
                {" · "}<time dateTime={change.date}>{dateIn(change.date, lang)}</time>
                {change.by === "script" ? <>{" · "}{pageText("change.byScript", lang)}</> : null}
              </span>
            </p>
            {note === null ? null : <p className="mt-1 text-soft"><PlainText text={t(note, lang)} /></p>}
          </li>
        );
      })}
    </ul>
  );
}
