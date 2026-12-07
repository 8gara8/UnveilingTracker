// About (SPEC §6 `/about`): who writes the brief, how it is made, the data credits (each `Credit:` line of docs/SOURCES.md, once, in a section with the
// id `credits`, and a link to that file for each source's terms and limits), how to report an error (the issue form's link with its fields, and the
// five kinds of error it asks about) and every reader report with its status, newest first: its id, the GitHub issue, the finding it names, the kind,
// the status, its dates and the reason when it has one (never the evidence link, never what the reader typed). "No reports yet." when there are none.
// The page is the same every day except the reports. English only in P4: it reads the Chinese of no stored record. A credit that names a source in
// Chinese (the term database's name) goes through `ZhRuns`, so each Chinese run sits in `lang="zh-Hant-TW"` (Appendix A.4).
//
// Cyber's app/about/page.tsx at the fork commit 3ced1fb, adapted: the sections, the credits and the reports are this project's; Cyber's sibling
// list and audit-trail paragraph have no counterpart (the masthead's tabs link the siblings, SPEC §7), and the page takes `content` and `lang`.
import Link from "next/link";
import { PageHeader, Section } from "@/components/layout/chrome";
import { readCredits, reportRows } from "@/components/pages/about-data";
import { ZhRuns } from "@/components/pages/ZhRuns";
import { ExternalLink } from "@/components/ui/ExternalLink";
import { PlainText } from "@/components/ui/PlainText";
import type { Content } from "@/lib/content";
import { t, type Lang } from "@/lib/i18n";
import { pageText, reportDates, reportStatus } from "@/lib/page-text";
import { findingPath, issueFormUrl, repoFileUrl, repoUrl } from "@/lib/site";
import { REPORT_KIND_INFO, REPORT_KINDS } from "@/lib/vocab";

export interface AboutPageProps {
  content: Content;
  lang: Lang;
  /** The credit lines to list; default the `Credit:` lines of docs/SOURCES.md, read at build time. */
  credits?: readonly string[];
}

const prose = "max-w-[72ch] text-[15px]";

export function AboutPage({ content, lang, credits = readCredits() }: AboutPageProps) {
  const reports = reportRows(content);
  const steps = ["about.how1", "about.how2", "about.how3", "about.how4", "about.how5"] as const;
  return (
    <div className="column">
      <PageHeader title={pageText("nav.about", lang)}>{pageText("about.intro", lang)}</PageHeader>

      <Section id="who" title={pageText("about.who", lang)}>
        <p className={`${prose} prose-serif`}>{pageText("about.writer", lang)}</p>
      </Section>

      <Section id="how" title={pageText("about.how", lang)}>
        <ol className={`${prose} list-decimal space-y-2 pl-5`}>
          {steps.map((key) => <li key={key}>{pageText(key, lang)}</li>)}
        </ol>
      </Section>

      <Section id="credits" title={pageText("about.credits", lang)} note={pageText("about.creditsNote", lang)}>
        <ul className={`${prose} list-disc space-y-1.5 pl-5`}>
          {credits.map((credit) => <li key={credit}><ZhRuns text={credit} /></li>)}
        </ul>
        <p className={`${prose} mt-3`}>
          <ExternalLink href={repoFileUrl("docs/SOURCES.md")}>{pageText("about.creditsTerms", lang)}</ExternalLink>
        </p>
      </Section>

      <Section id="report" title={pageText("about.report", lang)}>
        <p className={prose}>{pageText("about.reportText", lang)}</p>
        <p className="tap mt-3 flex items-center text-[15px] font-semibold">
          <ExternalLink href={issueFormUrl()}>{pageText("finding.report", lang)}</ExternalLink>
        </p>
        <p className={`${prose} mt-3`}>{pageText("about.reportKinds", lang)}</p>
        <ul className={`${prose} mt-1 list-disc space-y-1 pl-5`}>
          {REPORT_KINDS.map((kind) => <li key={kind}>{REPORT_KIND_INFO[kind][lang]}</li>)}
        </ul>
      </Section>

      <Section id="reports" title={pageText("about.reports", lang)}>
        {reports.length === 0 ? (
          <p className="text-[15px] text-soft">{pageText("about.noReports", lang)}</p>
        ) : (
          <ol className="space-y-4 text-[15px]">
            {reports.map((r) => (
              <li key={r.id} id={r.id} className="border-t border-line pt-3">
                <p>
                  <span className="font-mono text-[12px] font-semibold uppercase tracking-[0.08em]">{reportStatus(r.status)[lang]}</span>
                  {" · "}
                  <span className="font-mono text-[12px]">{r.id}</span>
                  {" · "}
                  <ExternalLink href={`${repoUrl()}/issues/${r.issueNumber}`} className="font-mono text-[12px]">{`#${r.issueNumber}`}</ExternalLink>
                </p>
                <p className="mt-1">
                  {r.findingLoaded ? (
                    <Link href={findingPath(r.findingId)}>{r.findingTitle === null ? r.findingId : <PlainText text={t(r.findingTitle, lang)} />}</Link>
                  ) : (
                    <span>{r.findingId}</span>
                  )}
                </p>
                <p className="mt-0.5 text-soft">{REPORT_KIND_INFO[r.kind][lang]}</p>
                <p className="mt-0.5 text-[13px] text-muted">{reportDates(r.received, r.resolvedOn)[lang]}</p>
                {r.reason === null ? null : <p className="mt-1 text-soft"><PlainText text={t(r.reason, lang)} /></p>}
              </li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  );
}
