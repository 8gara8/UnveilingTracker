// Where an Explainer's Background links its defined terms (SPEC §7 "Explainer": "Background links each defined term to
// `/glossary#<term id>`"): a pure splitter that cuts a text into plain runs and term runs. No JSX and no React; the Explainer renders the runs.
//
// The rule, in the order it is applied:
//  1. A term is its words in the language it is read in, trimmed; a blank term is skipped, and so is a repeat of an id already linked.
//  2. The terms are taken longest first (by the length of the trimmed words). Terms of the same length keep the order they were given in
//     (the sort is stable), so that order breaks a tie between two such terms that overlap, and no other tie; for terms of different lengths the
//     order given does not matter.
//  3. A term is matched without regard to case ("AI" finds "ai" and "graph" finds "Graph") and, in English, as whole words: a run of letters,
//     digits and hyphens that holds it is no occurrence ("graph" in "paragraph", "graph-based" or "re-graph"). Chinese has no spaces between
//     words, so a Chinese term needs no boundary. Its characters are literal, never a pattern.
//  4. A term is linked at its first occurrence, by position and whatever the case, that no link already made overlaps. So a shorter term is linked
//     at a later occurrence when a longer term covers its first one, and gets no link when the longer terms cover every occurrence of it.
//  5. Each term is linked once; the runs joined give the text back exactly, in its own spelling.
//
// New for this project; Cyber has no counterpart.

import { t, type Lang } from "@/lib/i18n";
import type { TermRef } from "./props";

/** One run of a text: plain, or the occurrence of a term (`termId` set), in the text's own spelling. */
export interface TermRun {
  text: string;
  termId: string | null;
}

const escapeForRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * An English word is a run of letters, digits and hyphens: a term inside a longer word ("AI" in "paid") or a hyphenated compound
 * ("AI" in "AI-run") is not an occurrence. Chinese has no spaces between words, so a Chinese term needs no boundary.
 */
function patternFor(term: string, lang: Lang): RegExp {
  const body = escapeForRegExp(term);
  return lang === "zh" ? new RegExp(body, "giu") : new RegExp(`(?<![\\p{L}\\p{N}-])${body}(?![\\p{L}\\p{N}-])`, "giu");
}

/**
 * `text` cut into runs, in order, the runs joined giving `text` back exactly. A term of `terms` (read in `lang`) is linked at its first
 * occurrence that no longer term's occurrence covers; a term that does not occur, or whose text is blank, gives no run.
 */
export function splitTermLinks(text: string, terms: readonly TermRef[], lang: Lang): TermRun[] {
  const claimed: { start: number; end: number; id: string }[] = [];
  const wanted = terms
    .map((ref) => ({ id: ref.id, word: t(ref.term, lang).trim() }))
    .filter((w) => w.word !== "")
    .sort((a, b) => b.word.length - a.word.length);
  const seen = new Set<string>();
  for (const { id, word } of wanted) {
    if (seen.has(id)) continue;
    for (const m of text.matchAll(patternFor(word, lang))) {
      const start = m.index;
      const end = start + m[0].length;
      if (claimed.some((c) => start < c.end && c.start < end)) continue;
      claimed.push({ start, end, id });
      seen.add(id);
      break;
    }
  }
  claimed.sort((a, b) => a.start - b.start);
  const runs: TermRun[] = [];
  let at = 0;
  for (const c of claimed) {
    if (c.start > at) runs.push({ text: text.slice(at, c.start), termId: null });
    runs.push({ text: text.slice(c.start, c.end), termId: c.id });
    at = c.end;
  }
  if (at < text.length) runs.push({ text: text.slice(at), termId: null });
  return runs;
}
