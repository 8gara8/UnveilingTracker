// STUB (foundation): lane pages replaces this file. Every term with its first finding and the banners of the corrections on it (SPEC §6 `/glossary`).
//
// New for this project; Cyber has no counterpart.
import { Empty, PageHeader } from "@/components/layout/chrome";
import { Todo } from "@/components/ui/Todo";
import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";

export interface GlossaryPageProps {
  content: Content;
  lang: Lang;
}

export function GlossaryPage({ content, lang }: GlossaryPageProps) {
  return (
    <div className="column">
      <PageHeader title={pageText("nav.glossary", lang)} />
      {content.terms.length === 0 ? <Empty>{pageText("empty.glossary", lang)}</Empty> : <Todo lane="pages" what={`GlossaryPage ${content.terms.length} terms`} />}
    </div>
  );
}
