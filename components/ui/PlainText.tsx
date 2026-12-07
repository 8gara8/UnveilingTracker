// Every prose field goes through PlainText (SPEC §7 "Untrusted text"): React text only, never `dangerouslySetInnerHTML`. Defanged
// indicators (hxxp://, hxxps://, [.], (.), [@], [:]) are never linked: each whitespace-delimited token holding one renders in
// <code>, the rest as React text. Every component that prints a model, feed or stored string uses it.
//
// Cyber's components/ui/PlainText.tsx at the fork commit 3ced1fb, adapted: `plainTextParts()` reads the text in linear time (SPEC §4.12
// "Cost": a hostile string can be megabytes long, and the site builds from stored text with no length cap). Cyber's one pattern,
// `\S*(?:marker)\S*`, backtracks over a long token with no white space once for each of its characters, so a 100,000 character token
// took seconds to render; here the tokens are cut first and each is tested for a marker. What it returns is the same.
import { Fragment } from "react";

/** A defanged form: a token that holds one renders as code. No leading or trailing `\S*`, so a test of a token reads each character a fixed number of times. */
export const DEFANGED_FORM = /hxxps?:\/\/|\[\.\]|\(\.\)|\[@\]|\[:\]/;

/** A whitespace-delimited token (white space as `\s` reads it, which is what the split has always meant). */
const TOKEN = /\S+/g;

/** The text cut into plain runs and defanged tokens, in order (empty runs dropped). */
export function plainTextParts(text: string): { code: boolean; text: string }[] {
  const out: { code: boolean; text: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (!DEFANGED_FORM.test(m[0])) continue;
    if (m.index > last) out.push({ code: false, text: text.slice(last, m.index) });
    out.push({ code: true, text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ code: false, text: text.slice(last) });
  return out;
}

export interface PlainTextProps {
  text: string;
  /** A source's `language`, or `zh-Hant-TW` or `en` for text in the other language. With it the text is wrapped in a <span lang>. */
  lang?: string;
}

export function PlainText({ text, lang }: PlainTextProps) {
  const parts = plainTextParts(text).map((p, i) =>
    p.code ? <code key={i} className="font-mono text-[0.9em] [overflow-wrap:anywhere]">{p.text}</code> : <Fragment key={i}>{p.text}</Fragment>);
  return lang ? <span lang={lang}>{parts}</span> : <>{parts}</>;
}
