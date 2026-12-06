// STUB (foundation): lane pages replaces this file. The Ledger: every finding, newest first, grouped by year, with the facet links (SPEC §6 `/ledger`).
//
// New for this project; Cyber has no counterpart.
import { Empty, PageHeader } from "@/components/layout/chrome";
import { Todo } from "@/components/ui/Todo";
import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";

export interface LedgerPageProps {
  content: Content;
  lang: Lang;
}

export function LedgerPage({ content, lang }: LedgerPageProps) {
  return (
    <div className="column">
      <PageHeader title={pageText("nav.ledger", lang)} />
      {content.findings.length === 0 ? <Empty>{pageText("empty.ledger", lang)}</Empty> : <Todo lane="pages" what={`LedgerPage ${content.findings.length} findings`} />}
    </div>
  );
}
