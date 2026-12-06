// STUB (foundation): lane pages replaces this file. Findings now Disputed or Retracted, newest change first, each with its rung history and what happened (SPEC §6 `/didnt-hold-up`).
//
// New for this project; Cyber has no counterpart.
import { PageHeader } from "@/components/layout/chrome";
import { Todo } from "@/components/ui/Todo";
import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";

export interface DidntHoldUpPageProps {
  content: Content;
  lang: Lang;
}

export function DidntHoldUpPage({ content, lang }: DidntHoldUpPageProps) {
  return (
    <div className="column">
      <PageHeader title={pageText("nav.didntHoldUp", lang)} />
      <Todo lane="pages" what={`DidntHoldUpPage ${content.findings.length} findings`} />
    </div>
  );
}
