// An issue's masthead (SPEC §7 "IssueView and the issue pages", built like `EditionMasthead`): the dateline with the format's label (`ISSUE_FORMAT_INFO`), the page's
// one `h1` (`issueTitle()`), the span the issue covers (`issueCovers()`), the time it was published (`editionTime()`, "(late)" after the hour) and the issue's
// own `status_note` as a `role="note"` when it has one. No `StaleBanner`: an issue is a weekly record, and staleness is the front page's. The notice is a
// stored text, through `PlainText`; every fixed word comes from lib/page-text.ts and lib/vocab.ts. No `<header>` element: the page's one banner landmark is
// the site masthead (SPEC §7 Accessibility).
//
// New for this project; Cyber has no counterpart (components/brief/EditionMasthead.tsx is the pattern).
import { Dateline } from "@/components/layout/chrome";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import { editionTime, issueCovers, issueTitle } from "@/lib/page-text";
import type { Issue } from "@/lib/schema/issue";
import { ISSUE_FORMAT_INFO } from "@/lib/vocab";

export interface IssueMastheadProps {
  issue: Pick<Issue, "id" | "format" | "date" | "covers" | "published_at" | "late" | "status_note">;
  lang: Lang;
}

export function IssueMasthead({ issue, lang }: IssueMastheadProps) {
  return (
    <div className="mb-2">
      <Dateline>{ISSUE_FORMAT_INFO[issue.format][lang]}</Dateline>
      <h1 className="brief-h1 mt-2">{issueTitle(issue)[lang]}</h1>
      <p className="mt-2 font-mono text-[12px] tracking-[0.04em] text-muted tabular-nums">
        <span>{issueCovers(issue)[lang]}</span>
        {" · "}
        <span>{editionTime(issue.published_at, issue.late)[lang]}</span>
      </p>
      {issue.status_note === null ? null : (
        <p role="note" className="mt-3 max-w-[72ch] border-l-2 border-rule bg-badge px-3 py-2 text-[14px] leading-[1.5] text-fg">
          <PlainText text={t(issue.status_note, lang)} />
        </p>
      )}
    </div>
  );
}
