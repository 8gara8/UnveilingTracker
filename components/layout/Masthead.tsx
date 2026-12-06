// STUB (foundation): lane pages replaces this file. The masthead (SPEC §7 "Page frame"): the sibling row, the wordmark (Newsreader 600, first
// word italic) linking `/`, the tagline, the Taipei date and edition time, the Pace sentence and the main row. No language switch before P6.
// Props: components/layout/props.ts.
//
// Pattern: Cyber's components/layout/Masthead.tsx at the fork commit 3ced1fb, which the pages lane adapts when it writes this file.
import Link from "next/link";
import { Todo } from "@/components/ui/Todo";
import { TabBar } from "./TabBar";
import type { MastheadProps } from "./props";

export function Masthead({ siteName, tagline, trackers, main }: MastheadProps) {
  return (
    <header className="mb-2">
      <TabBar {...trackers} />
      <p className="display text-[23px]"><Link href="/">{siteName}</Link></p>
      <p className="text-muted">{tagline}</p>
      <TabBar {...main} />
      <Todo lane="pages" what="Masthead" />
    </header>
  );
}
