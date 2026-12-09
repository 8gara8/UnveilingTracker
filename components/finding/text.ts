// Small pure helpers the finding components share (SPEC §4.10 "The one rewrite: `removed`", §7 "BriefView and section order" (FindingBlock), "FindingPage"): the date as
// a page writes it in a language, the text a `removed` correction takes the place of (a string, a pair of strings, the Go deeper sources), and the finding's own title
// and description as the route's metadata reads them. No JSX, no React, no file and no clock. Server code: it imports lib/vocab.ts and lib/page-text.ts only.
//
// A `removed` correction makes publish rewrite the stored text at its path to `REMOVED_TEXT` (§4.10), and XREF checks that the stored
// text holds it. These helpers are the second line: a page given a removed path shows `REMOVED_TEXT` whatever the stored text holds,
// so a finding the loader read before its rewrite landed, or a copy that was edited by hand, still never prints what was taken out.
//
// New for this project; Cyber has no counterpart.

import { t, type Lang, type L10n } from "@/lib/i18n";
import { pageText, shortDateText } from "@/lib/page-text";
import type { FindingSource } from "@/lib/schema/common";
import { REMOVED_TEXT, RUNG_INFO, routeBadge, type Rung, type RungRoute } from "@/lib/vocab";
import type { FindingView } from "./props";

/**
 * A date as a page writes it: "14 Oct 2026" and 「2026 年 10 月 14 日」. Throws on a date that does not exist. The one place a page turns a
 * date into words in one language; `shortDateText()` of lib/page-text.ts, which it reads, is the same date in both.
 */
export function dateIn(date: string, lang: Lang): string {
  return shortDateText(date)[lang];
}

/** True when a `removed` correction names `path`. */
export function isRemoved(path: string, removedPaths: readonly string[]): boolean {
  return removedPaths.includes(path);
}

/** True for the text a `removed` correction leaves in place, in either language. */
export function isRemovedText(text: string): boolean {
  return text === REMOVED_TEXT.en || text === REMOVED_TEXT.zh;
}

/** `value`, or `REMOVED_TEXT` in both languages when a `removed` correction names `path`: for a string a model wrote in both languages. */
export function l10nOrRemoved(value: L10n, path: string, removedPaths: readonly string[]): L10n {
  return isRemoved(path, removedPaths) ? { en: REMOVED_TEXT.en, zh: REMOVED_TEXT.zh } : value;
}

/**
 * The name a link gives its finding: the finding's title as a page prints it (`REMOVED_TEXT` when a `removed` correction names `title`), with
 * its white space collapsed, or the finding's id when nothing is left, so that one odd record never leaves a link unnamed.
 */
export function findingLinkName(view: Pick<FindingView, "finding" | "removedPaths">, lang: Lang): string {
  const title = t(l10nOrRemoved(view.finding.title, "title", view.removedPaths), lang).replace(/\s+/g, " ").trim();
  return title === "" ? view.finding.id : title;
}

/**
 * The accessible name of a link whose visible words are the same in every block of a page, "Read the full explainer" and "Report an error",
 * so that a list of a page's links tells them apart: the words, then the finding's name, "Read the full explainer: <name>" and
 * 「閱讀完整解說：<name>」. It starts with the visible words, so a reader who says them to a voice control still reaches the link (WCAG 2.5.3).
 * `name` is `findingLinkName()`'s, stored text used as an attribute's text and never as markup.
 */
export function namedLink(key: "finding.readFull" | "finding.report", name: string, lang: Lang): string {
  return `${pageText(key, lang)}${lang === "zh" ? "：" : ": "}${name}`;
}

/**
 * A rung as a page writes it with its route (SPEC §7 "BriefView and section order" (KickerRow, LadderBar, OpenBadge)): `routeBadge(rung, route)` in English ("Checked · rerun by another team"), the rung's word
 * alone with `route` null. A route's Chinese label is P6's (`RUNG_ROUTE_INFO` has none), so a Chinese page names the rung alone until then.
 */
export function rungBadge(rung: Rung, route: RungRoute | null, lang: Lang): string {
  return route !== null && lang === "en" ? routeBadge(rung, route) : RUNG_INFO[rung][lang];
}

/** `value`, or `REMOVED_TEXT` in `lang` when a `removed` correction names `path`: for a plain string (a quote, a name, a credit). */
export function textOrRemoved(value: string, path: string, removedPaths: readonly string[], lang: Lang): string {
  return isRemoved(path, removedPaths) ? REMOVED_TEXT[lang] : value;
}

/**
 * The finding's Go deeper sources as the page prints them: a source whose `url`, `title` or `publisher` a `removed` correction names
 * (`sources.<i>.url`, `i` being its place in `finding.sources`) has `REMOVED_TEXT` in that field, so its address is no link (`safeHref()`
 * refuses text that is no address) and its words are not printed. A source in no `finding.sources` is left as it is.
 */
export function goDeeperShown(view: Pick<FindingView, "finding" | "goDeeper" | "removedPaths">, lang: Lang): FindingSource[] {
  return view.goDeeper.map((source) => {
    const at = view.finding.sources.findIndex((s) => s.id === source.id);
    if (at < 0) return source;
    const shown = (field: "url" | "title" | "publisher"): string => textOrRemoved(source[field], `sources.${at}.${field}`, view.removedPaths, lang);
    return { ...source, url: shown("url"), title: shown("title"), publisher: shown("publisher") };
  });
}

/**
 * The maker a claimed AI role names, as the chip prints it: `view.maker` unless a `removed` correction took out the first system's
 * name or maker, then null (the chip then has no "claimed by" part).
 */
export function makerShown(view: Pick<FindingView, "maker" | "removedPaths">): string | null {
  if (isRemoved("ai.systems.0.maker", view.removedPaths) || isRemoved("ai.systems.0.name", view.removedPaths)) return null;
  return view.maker;
}

/** The page title and the description of a finding's route (SPEC §6 "Metadata"): its English title and its "What was found" text, each `REMOVED_TEXT` or none once removed. */
export function findingMetaText(view: Pick<FindingView, "finding" | "removedPaths">): { page: string; first: string | null } {
  const { finding, removedPaths } = view;
  return {
    page: isRemoved("title", removedPaths) ? REMOVED_TEXT.en : finding.title.en,
    first: isRemoved("explainer.found", removedPaths) ? null : finding.explainer.found.en,
  };
}
