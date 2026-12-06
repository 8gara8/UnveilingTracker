// A label chip (SPEC Appendix A.3, "Field" and neutral labels): the family's neutral pill. Square, 11 px mono uppercase, a 6 px
// square in the muted ink, the neutral badge colour as its background and a 30% muted border. Colours only through the tokens.
// Owner: P4 foundation; every lane uses it and none edits it.
//
// Cyber's components/ui/Tag.tsx at the fork commit 3ced1fb, adapted: the colour utilities use the theme names (`bg-badge`, `bg-muted`)
// instead of raw `var()` arbitrary values, and the doc comment is shorter; the shape, the border and the props are Cyber's.
import type { ReactNode } from "react";

export interface TagProps {
  children: ReactNode;
  /** Text only. */
  title?: string;
}

/** Fixed values only (no content): the border is the muted ink at 30%. */
const BORDER = { borderColor: "color-mix(in srgb, var(--ink-mute) 30%, transparent)" } as const;

export function Tag({ children, title }: TagProps) {
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap border bg-badge px-2 py-[3px] font-mono text-[11px] uppercase leading-none tracking-[0.08em] text-muted"
      style={BORDER}
      title={title}
    >
      <span aria-hidden="true" className="inline-block size-[6px] shrink-0 bg-muted" />
      {children}
    </span>
  );
}
