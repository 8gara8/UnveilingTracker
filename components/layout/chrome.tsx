// The page chrome every page shares (SPEC §7 "Page frame"): the kicker line (`Dateline`), a page's header with its one `h1`
// (`PageHeader`), a ruled section with its `h2` (`Section`) and the empty state (`Empty`). Colours only through the tokens, ink for
// rules and labels, since gold means AI and nothing else (A.1). It takes its words as props: the caller reads them from
// lib/page-text.ts, lib/vocab.ts or an `L10n` value, so none is written here. Owner: P4 foundation; the lanes use it and none edits it.
//
// Cyber's components/layout/chrome.tsx at the fork commit 3ced1fb, adapted: `Dateline`, `PageHeader`, `Section` and `Empty` are
// Cyber's without its section numbers; `Stamp` (the rubber-stamp label of the masthead) is dropped, since this masthead has none.
import type { ReactNode } from "react";
import { SITE_NAME } from "@/lib/site";

/** The kicker line above a page or brief title: an ink bar and mono text. */
export function Dateline({ children }: { children: ReactNode }) {
  return (
    <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-fg">
      <span aria-hidden="true">▮ </span>{children}
    </p>
  );
}

/** A page's Dateline kicker (default the site's name), its one `h1` and an optional line under it. */
export function PageHeader({ title, kicker, children }: { title: string; kicker?: string; children?: ReactNode }) {
  return (
    <div className="mb-6">
      <Dateline>{kicker ?? SITE_NAME}</Dateline>
      <h1 className="brief-h1 mt-2 max-w-[24ch]">{title}</h1>
      {children ? <div className="mt-3 max-w-[72ch] text-[14px] leading-[24px] text-soft">{children}</div> : null}
    </div>
  );
}

/**
 * A section with the family's rule: a 1 px ink line, the label (Plex Sans 600, 11 px uppercase, tracking 0.22em) in an `h2` and
 * right-side meta. `id` is the anchor (`#lead`, `#story`, ...); the label is the caller's text, in the page's language.
 */
export function Section({ id, title, children, note, right, className }: {
  id?: string; title: string; children: ReactNode; note?: ReactNode; right?: ReactNode; className?: string;
}) {
  return (
    <section id={id} className={`mt-9${className ? ` ${className}` : ""}`}>
      <h2 className="mb-4 flex items-baseline gap-3 border-t border-rule pt-2">
        <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.22em] text-fg">{title}</span>
        {right ? <span className="kicker ml-auto text-right">{right}</span> : null}
      </h2>
      {note ? <p className="-mt-2 mb-4 max-w-[72ch] text-[13px] text-muted">{note}</p> : null}
      {children}
    </section>
  );
}

/** An empty state: a dashed box with a mono line. */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="border border-dashed border-line bg-panel px-4 py-6 text-center font-mono text-[11px] uppercase tracking-[0.12em] text-muted">{children}</p>;
}
