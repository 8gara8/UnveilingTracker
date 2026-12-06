// STUB (foundation): lane pages replaces this file. Every loaded edition, newest first, with its edition kind and finding count (SPEC §6 `/archive`).
//
// Pattern: Cyber's app/archive/page.tsx at the fork commit 3ced1fb, which the pages lane adapts when it writes this file.
import { Empty, PageHeader } from "@/components/layout/chrome";
import { Todo } from "@/components/ui/Todo";
import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";

export interface ArchivePageProps {
  content: Content;
  lang: Lang;
}

export function ArchivePage({ content, lang }: ArchivePageProps) {
  return (
    <div className="column">
      <PageHeader title={pageText("nav.archive", lang)} />
      {content.briefs.length === 0 ? <Empty>{pageText("empty.archive", lang)}</Empty> : <Todo lane="pages" what={`ArchivePage ${content.briefs.length} editions`} />}
    </div>
  );
}
