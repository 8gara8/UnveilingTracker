// STUB (foundation): lane pages replaces this file. The renderer of routine/STYLE.md's sections for the Methodology page (SPEC §6
// `/methodology`, §7 "Untrusted text"): React text only; a link keeps its href only when it is a site path (`/...` or `#...`) or passes
// `safeHref()`. Imported only by components/pages/MethodologyPage.tsx. The stub renders each block's plain text.
//
// Cyber's components/Markdown.tsx at the fork commit 3ced1fb, adapted by the lane: the stub only shows that the parser's blocks arrive.
import { Todo } from "@/components/ui/Todo";
import type { Block } from "@/lib/markdown";

export function Markdown({ blocks }: { blocks: Block[]; skipTables?: boolean }) {
  return <Todo lane="pages" what={`Markdown ${blocks.length} blocks`} />;
}
