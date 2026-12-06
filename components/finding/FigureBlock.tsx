// The paper's own figure with its credit and licence (SPEC §7 "FigureBlock"): a `<figure>` holding `<img loading="lazy"
// referrerPolicy="no-referrer" alt>` and a `<figcaption>` with the credit and the licence. Never shown without both, so a figure with a
// blank credit or no licence is left out; never when a `removed` correction rewrote its `image_url` or its credit (§4.10); never when its
// address is on `BLOCKED_HOSTS` (`Content` marks no such figure, so the component tests the address itself with `blockedEntry()`, §4.12),
// is not an https address or carries a user name (`safeHref()`), and never when its host is not one of the site's `figure_hosts`
// (`config/source-tiers.json`, the list the Content-Security-Policy's `img-src` is built from, next.config.ts): a stored figure is not judged
// against today's list by the validator (FIGURE_LICENCE judges a new finding only), so without this test a host dropped from the list later
// would leave a broken image under a caption that still claims a licence. The `<img>` takes the address `safeHref()` returns, so a form a
// browser would read as a path on this site (`https:host/x.png`) is never the source. Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart.
import { PlainText } from "@/components/ui/PlainText";
import { loadConfig } from "@/lib/config";
import { t } from "@/lib/i18n";
import { figureCaption } from "@/lib/page-text";
import { blockedEntry, safeHref } from "@/lib/urls";
import { REMOVED_TEXT } from "@/lib/vocab";
import { figureAllowed, type FigureBlockProps } from "./props";
import { isRemoved, isRemovedText } from "./text";

/** The host of `src` as `URL.host` gives it (a port other than the default stays, so it never equals a `figure_hosts` entry, which the policy's `https://<host>` source names alone); null for no URL. */
function hostOf(src: string): string | null {
  try {
    return new URL(src).host;
  } catch {
    return null;
  }
}

export function FigureBlock({ figure, removedPaths, lang }: FigureBlockProps) {
  if (!figureAllowed(figure, removedPaths)) return null;
  // `safeHref()` refuses a blocked host too; the explicit `blockedEntry()` is the spec's own test, and `safeHref()` adds https only and no credentials.
  const src = safeHref(figure.image_url);
  if (blockedEntry(figure.image_url) !== null || src === null) return null;
  // The host must be one of `figure_hosts` exactly. A config that cannot be read throws and fails the build, as it does for every page that reads it.
  const host = hostOf(src);
  if (host === null || !loadConfig().index.figureHosts.has(host)) return null;
  // A stored rewrite (`REMOVED_TEXT`) counts as no credit even when the loader did not keep the correction that made it.
  if (figure.credit.trim() === "" || isRemovedText(figure.credit) || !figure.licence) return null;
  const alt = isRemoved("figure.alt", removedPaths) ? REMOVED_TEXT[lang] : t(figure.alt, lang);
  return (
    <figure className="my-1">
      {/* The address is checked above and `figure_hosts` is the CSP's `img-src`; no width or height is stored, so the picture scales to the column. */}
      <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="block h-auto w-full border border-line bg-panel" />
      <figcaption className="mt-1.5 text-[13px] leading-[1.5] text-muted"><PlainText text={figureCaption(figure.credit, figure.licence)[lang]} /></figcaption>
    </figure>
  );
}
