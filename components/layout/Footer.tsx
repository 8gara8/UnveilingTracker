// STUB (foundation): lane pages replaces this file. The footer (SPEC §7 "Page frame"): "Written each morning by Claude, Anthropic's AI,
// without human review. Numbers are computed by scripts.", the data credits link, the repository link, the RSS link and the last-updated
// time. Props: components/layout/props.ts.
//
// Pattern: Cyber's components/layout/Footer.tsx at the fork commit 3ced1fb, which the pages lane adapts when it writes this file.
import { Todo } from "@/components/ui/Todo";
import type { FooterProps } from "./props";

export function Footer({ writtenText, updatedText }: FooterProps) {
  return (
    <footer className="mt-14 border-t border-line pt-4 text-muted">
      <p>{writtenText}</p>
      {updatedText ? <p>{updatedText}</p> : null}
      <Todo lane="pages" what="Footer" />
    </footer>
  );
}
