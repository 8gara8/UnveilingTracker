// STUB (foundation): lane finding replaces this file. A finding in full: the six parts, the ladder history, corrections, reports, terms, related findings, editions and the share URL (SPEC §7 "FindingPage"). Props: components/finding/props.ts.
//
// Pattern: Cyber's components/pages/ItemPage.tsx at the fork commit 3ced1fb, which the finding lane adapts when it writes this file.
import { Todo } from "@/components/ui/Todo";
import { PlainText } from "@/components/ui/PlainText";
import type { FindingPageProps } from "@/components/finding/props";
import { t } from "@/lib/i18n";

export function FindingPage({ view, shareUrl, lang }: FindingPageProps) {
  return (
    <div className="column">
      <h1 className="brief-h1"><PlainText text={t(view.finding.title, lang)} /></h1>
      <Todo lane="finding" what={`FindingPage ${shareUrl}`} />
    </div>
  );
}
