// The issues list (SPEC §7 "IssueView and the issue pages"): the `h1` `nav.issues`, then every issue, weekly or special, newest first (`issuesNewestFirst()`), one row each: the
// title linked to the issue, the format's label, the span it covers (`issueCovers()`), the development count (`findingCount()`), "Corrected" when a stored correction
// names it, the time it was published and the title of its first development (a stored text, through `PlainText`, `REMOVED_TEXT` once a `removed` correction took it).
// Empty state `empty.issues`. A server component.
//
// New for this project; Cyber has no counterpart (components/pages/ArchivePage.tsx is the pattern).
import Link from "next/link";
import { Empty, PageHeader } from "@/components/layout/chrome";
import { issueRowsFor } from "@/components/issue/props";
import { PlainText } from "@/components/ui/PlainText";
import type { Content } from "@/lib/content";
import { t, type Lang } from "@/lib/i18n";
import { findingCount, pageText } from "@/lib/page-text";
import { issuePath } from "@/lib/site";
import { ISSUE_FORMAT_INFO } from "@/lib/vocab";

export interface IssuesPageProps {
  content: Pick<Content, "briefs" | "corrections" | "findings" | "issues">;
  lang: Lang;
}

export function IssuesPage({ content, lang }: IssuesPageProps) {
  const rows = issueRowsFor(content);
  return (
    <div className="column">
      <PageHeader title={pageText("nav.issues", lang)} />
      {rows.length === 0 ? (
        <Empty>{pageText("empty.issues", lang)}</Empty>
      ) : (
        <ol className="divide-y divide-line border-y border-line">
          {rows.map((row) => (
            <li key={row.issue.id} className="py-3">
              <Link href={issuePath(row.issue.id)} className="display tap flex items-center text-[19px] leading-snug">{row.title[lang]}</Link>
              <p className="kicker mt-1">
                <span>{ISSUE_FORMAT_INFO[row.issue.format][lang]}</span>
                {" · "}
                <span>{row.covers[lang]}</span>
                {" · "}
                <span>{findingCount(row.developments)[lang]}</span>
                {row.corrected ? <>{" · "}<span>{pageText("correction.corrected", lang)}</span></> : null}
              </p>
              <p className="mt-1 text-[13px] text-muted">{row.published[lang]}</p>
              {row.first === null ? null : <p className="mt-1 text-[15px] leading-snug"><PlainText text={t(row.first, lang)} /></p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
