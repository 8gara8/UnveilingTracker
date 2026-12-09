// The latest issue (SPEC §7 "FrontPage and the front blocks", `#latest-issue`): the newest issue, weekly or special: its format label (`ISSUE_FORMAT_INFO`), its title (`issueTitle()`,
// an `h3` linked to `/issues/<id>`), the first sentence of its `week` (the headline, as the issue stores it), then the titles of its first three developments whose
// findings have an AI role as filed, each linked to its finding, and the link `front.readIssue`. The issue's own words print as stored (publish rewrites them,
// §8.7); a development's title is the finding's, `REMOVED_TEXT` once a `removed` correction took it. Empty state `front.noIssue`.
//
// New for this project; Cyber has no counterpart.
import Link from "next/link";
import { Empty, Section } from "@/components/layout/chrome";
import { PlainText } from "@/components/ui/PlainText";
import { t, type Lang } from "@/lib/i18n";
import { issueTitle, pageText } from "@/lib/page-text";
import { findingPath, issuePath } from "@/lib/site";
import { ISSUE_FORMAT_INFO } from "@/lib/vocab";
import type { FrontIssueProps } from "./props";

export function LatestIssue({ issue, lang }: { issue: FrontIssueProps | null; lang: Lang }) {
  return (
    <Section id="latest-issue" title={pageText("front.latestIssue", lang)} className="column">
      {issue === null ? (
        <Empty>{pageText("front.noIssue", lang)}</Empty>
      ) : (
        <div>
          <p className="kicker">{ISSUE_FORMAT_INFO[issue.issue.format][lang]}</p>
          <h3 className="display mt-1 text-[22px] leading-[1.2] text-fg [text-wrap:balance]">
            <Link href={issuePath(issue.issue.id)} className="tap flex items-center">{issueTitle(issue.issue)[lang]}</Link>
          </h3>
          {issue.headline === null ? null : <p className="prose-serif mt-2 max-w-[72ch] [text-wrap:pretty]"><PlainText text={issue.headline} /></p>}
          {issue.developments.length === 0 ? null : (
            <ul className="mt-3 space-y-1">
              {issue.developments.map((d) => (
                <li key={d.id} className="text-[15px] leading-[24px]">
                  <Link href={findingPath(d.id)} className="font-semibold text-fg underline"><PlainText text={t(d.title, lang)} /></Link>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3">
            <Link href={issuePath(issue.issue.id)} className="tap inline-flex items-center text-[14px] font-semibold text-fg">
              {pageText("front.readIssue", lang)}<span aria-hidden="true">{" →"}</span>
            </Link>
          </p>
        </div>
      )}
    </Section>
  );
}
