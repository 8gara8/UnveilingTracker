// STUB (foundation): lane pages replaces this file. Who writes it, how, the data credits (each `Credit:` line of docs/SOURCES.md, in a section with the id `credits`), how to report an error and every report with its status (SPEC §6 `/about`).
//
// Pattern: Cyber's app/about/page.tsx at the fork commit 3ced1fb, which the pages lane adapts when it writes this file.
import { PageHeader } from "@/components/layout/chrome";
import { Todo } from "@/components/ui/Todo";
import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";

export interface AboutPageProps {
  content: Content;
  lang: Lang;
}

export function AboutPage({ lang }: AboutPageProps) {
  return (
    <div className="column">
      <PageHeader title={pageText("nav.about", lang)} />
      <Todo lane="pages" what="AboutPage" />
    </div>
  );
}
