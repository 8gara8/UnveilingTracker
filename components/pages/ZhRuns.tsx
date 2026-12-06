// Chinese on an English page (SPEC Appendix A.4): each run of Han characters in a string that is read on an English page sits inside an element with
// `lang="zh-Hant-TW"`, so the browser picks Traditional Chinese glyph forms and not the Simplified or Japanese ones that the page's `lang="en"` could
// give it. The lane's own text can hold such a run: a credit line of docs/SOURCES.md ("Terms from 樂詞網, ..."), and the name of a feed, a journal or
// an allowlist entry that config writes in its own language. `zhRuns()` cuts a string into plain and Chinese runs (a Chinese run takes the CJK
// punctuation and full-width forms around its Han characters, since they take the same glyphs); `ZhRuns` draws them. The text is React text only: the
// string is never parsed as markup, and a string with no Han character comes out as the same text. `PlainText` (components/ui/, frozen) wraps a whole
// string in one `lang`, which is wrong for text that mixes the two scripts, so this lane has its own helper.
//
// New for this project; Cyber's pages hold no Chinese.
import { Fragment } from "react";
import { HTML_LANG } from "@/lib/i18n";

/** A maximal run of Han characters and the CJK punctuation (U+3000 to U+303F) and full-width forms (U+FF00 to U+FFEF) beside them. */
const CJK_RUN = /[\p{Script=Han}　-〿＀-￯]+/gu;
const HAN = /\p{Script=Han}/u;

/** One part of a string: `chinese` is true for a run that holds a Han character. */
export interface TextRun {
  chinese: boolean;
  text: string;
}

/**
 * `text` cut into runs, in order, empty runs left out: each maximal run of Han characters (with the CJK punctuation beside it) is a `chinese` run, and
 * the text between them is not. Punctuation or a full-width form with no Han character beside it stays in a plain run.
 */
export function zhRuns(text: string): TextRun[] {
  const out: TextRun[] = [];
  let last = 0;
  for (const m of text.matchAll(CJK_RUN)) {
    if (!HAN.test(m[0])) continue;
    if (m.index > last) out.push({ chinese: false, text: text.slice(last, m.index) });
    out.push({ chinese: true, text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ chinese: false, text: text.slice(last) });
  return out;
}

export interface ZhRunsProps {
  text: string;
}

/** `text` as React text, each run of Han characters in a `<span lang="zh-Hant-TW">`. */
export function ZhRuns({ text }: ZhRunsProps) {
  return (
    <>
      {zhRuns(text).map((run, i) => (run.chinese ? <span key={i} lang={HTML_LANG.zh}>{run.text}</span> : <Fragment key={i}>{run.text}</Fragment>))}
    </>
  );
}
