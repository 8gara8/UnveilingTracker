// The "Report an error" link (SPEC §6 "Report an error", §7 "FindingBlock"): it opens the repository's error-report form with the finding's
// id filled in (`issueFormUrl()` of lib/site.ts, §9.2), and its words say that it opens GitHub and needs a free GitHub account
// (`finding.report` of lib/page-text.ts). It is a link of the site's own to a fixed address, not a content URL, so it does not go through
// `safeHref()`. Props: components/finding/props.ts.
//
// Cyber's components/brief/item-parts.tsx at the fork commit 3ced1fb (`CardLinks`), adapted: the same plain link to the repository's issue
// form, with this project's form, a finding's id and its words in both languages.
import { pageText } from "@/lib/page-text";
import { issueFormUrl } from "@/lib/site";
import type { ReportErrorLinkProps } from "./props";
import { namedLink } from "./text";

export function ReportErrorLink({ findingId, name, lang }: ReportErrorLinkProps) {
  return (
    <a
      href={issueFormUrl(findingId)}
      rel="noopener noreferrer"
      aria-label={name === undefined ? undefined : namedLink("finding.report", name, lang)}
      className="tap inline-flex items-center text-[13px] leading-[1.4] text-soft"
    >
      {pageText("finding.report", lang)}
    </a>
  );
}
