// STUB (foundation): lane pages replaces this file. STYLE.md's sections by number, the Pace method with its config versions, the journals and phrases counted, the ladder and AI roles, the primary-source rule, feed status and the corrections log (SPEC §6 `/methodology`). The only importer of lib/markdown.ts and components/Markdown.tsx.
//
// Pattern: Cyber's app/methodology/page.tsx at the fork commit 3ced1fb, which the pages lane adapts when it writes this file.
import { PageHeader } from "@/components/layout/chrome";
import { Todo } from "@/components/ui/Todo";
import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";

export interface MethodologyPageProps {
  content: Content;
  lang: Lang;
}

export function MethodologyPage({ lang }: MethodologyPageProps) {
  return (
    <div className="column">
      <PageHeader title={pageText("nav.methodology", lang)} />
      <Todo lane="pages" what="MethodologyPage" />
    </div>
  );
}
