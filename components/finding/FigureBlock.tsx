// The paper's own figure with its credit and licence (SPEC §7 "FigureBlock"): a `<figure>` holding `<img loading="lazy"
// referrerPolicy="no-referrer" alt>` and a `<figcaption>` with the credit and the licence. Never shown without both, so a figure with a
// blank credit or no licence is left out; never when a `removed` correction rewrote its `image_url` or its credit (§4.10); never when its
// address is on `BLOCKED_HOSTS` (`Content` marks no such figure, so the component tests the address itself with `blockedEntry()`, §4.12),
// is not an https address or carries a user name (`safeHref()`). The image host must be one of the site's `figure_hosts`, which the
// Content-Security-Policy's `img-src` lists (next.config.ts), so a host outside it would not load anyway. Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart.
import { PlainText } from "@/components/ui/PlainText";
import { t } from "@/lib/i18n";
import { figureCaption } from "@/lib/page-text";
import { blockedEntry, safeHref } from "@/lib/urls";
import { REMOVED_TEXT } from "@/lib/vocab";
import { figureAllowed, type FigureBlockProps } from "./props";
import { isRemoved, isRemovedText } from "./text";

export function FigureBlock({ figure, removedPaths, lang }: FigureBlockProps) {
  if (!figureAllowed(figure, removedPaths)) return null;
  // `safeHref()` refuses a blocked host too; the explicit `blockedEntry()` is the spec's own test, and `safeHref()` adds https only and no credentials.
  if (blockedEntry(figure.image_url) !== null || safeHref(figure.image_url) === null) return null;
  // A stored rewrite (`REMOVED_TEXT`) counts as no credit even when the loader did not keep the correction that made it.
  if (figure.credit.trim() === "" || isRemovedText(figure.credit) || !figure.licence) return null;
  const alt = isRemoved("figure.alt", removedPaths) ? REMOVED_TEXT[lang] : t(figure.alt, lang);
  return (
    <figure className="my-1">
      {/* The address is checked above and `figure_hosts` is the CSP's `img-src`; no width or height is stored, so the picture scales to the column. */}
      <img src={figure.image_url} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="block h-auto w-full border border-line bg-panel" />
      <figcaption className="mt-1.5 text-[13px] leading-[1.5] text-muted"><PlainText text={figureCaption(figure.credit, figure.licence)[lang]} /></figcaption>
    </figure>
  );
}
