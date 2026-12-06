// A counted string on a brief page (SPEC §4.5 `computed.word_count`): a `<span data-words>` whose text content is exactly the counted
// string (a model field in the total, or a lib/page-text.ts output), so a test can sum `countWords()` over every `[data-words]`
// element and compare the brief's `computed.word_count`. Never nest one inside another, never put hidden words, pips or labels
// inside one, and never mark anything in components/charts/. Owner: P4 foundation; every lane uses it and none edits it.
//
// Cyber's components/ui/Counted.tsx at the fork commit 3ced1fb, adapted: the same component; this project's spec has no
// page-level word-count test in P4, so a lane marks a string only where the word count includes it.
import { PlainText } from "./PlainText";

/** The attribute itself, for elements that are not a <span>: `<p {...COUNTED}>`. */
export const COUNTED = { "data-words": "" } as const;

export interface CountedProps {
  text: string;
  /** A source's `language`, or the other language's tag. */
  lang?: string;
  /** Fixed classes only. */
  className?: string;
}

/** A <span data-words> holding `text` through PlainText. */
export function Counted({ text, lang, className }: CountedProps) {
  return <span {...COUNTED} lang={lang} className={className}><PlainText text={text} /></span>;
}
