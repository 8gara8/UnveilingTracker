// Methodology (SPEC §6 `/methodology`; R2 adds the routes table, check speed and the rules-widened paragraph, §7 Charts, Page text and Trends, as R2 left it): the rules the site keeps, rendered from the same files the validator enforces, in this order (R2 puts check speed after the Pace and the routes table after the ladder):
// routine/STYLE.md's "What counts" and "Dangerous detail" (How the brief is written), the Pace method with its config versions, the journals
// and AI phrases it counts (`in_pace` true), named plainly ("16 leading journals", with the 14 left out and why) and how it treats a week's
// uneven counts (§5.4), the ladder and the AI role (STYLE.md sections 3 and 4), the primary-source rule (section 7) with a summary of the
// allowlist, the feed status of the last 14 days and the corrections log. STYLE.md is read at build time and drawn through `section()`,
// `parseBlocks()` and `Markdown`: this file is the only importer of lib/markdown.ts (SPEC §7 "Untrusted text"). The corrections log never
// prints the id of a glossary term the site does not show, since a hidden term's id can hold the name that hid it (§6). English only in P4.
//
// Cyber's app/methodology/page.tsx at the fork commit 3ced1fb, adapted: the `style()` reader, the `Defs`, the feeds table and the corrections
// log are Cyber's pattern; the sections, the Pace prose, the journal and phrase lists, the allowlist summary and every word are this
// project's (read from lib/page-text.ts), and the page takes `content` and `lang` and its two inputs (config, STYLE.md text) as props. A name that
// config writes partly in Chinese (the term database's feed) goes through `ZhRuns`, so each Chinese run sits in `lang="zh-Hant-TW"` (Appendix A.4).
import fs from "node:fs";
import path from "node:path";
import Link from "next/link";
import type { ReactNode } from "react";
import { Markdown } from "@/components/Markdown";
import { dateIn } from "@/components/finding/text";
import { PageHeader, Section } from "@/components/layout/chrome";
import {
  allowlistRows, configVersionRows, FEED_DAYS, feedRows, journalSplit, lastStatusDays, logTarget, routeRows, STYLE_SECTIONS,
} from "@/components/pages/methodology-data";
import { ZhRuns } from "@/components/pages/ZhRuns";
import { PlainText } from "@/components/ui/PlainText";
import { loadConfig, type LoadedConfig } from "@/lib/config";
import type { Content } from "@/lib/content";
import { t, type Lang } from "@/lib/i18n";
import { parseBlocks, section } from "@/lib/markdown";
import {
  allowlistGroup, correctionWord, feedDaysOk, feedsNote, feedStatusLabel, fewerStatusDays, journalsCounted, longDateText, paceVerdicts,
  paceWindows, pageText, rulesDated,
} from "@/lib/page-text";
import { correctionsNewestFirst } from "@/lib/site-data";

export interface MethodologyPageProps {
  content: Content;
  lang: Lang;
  /** The config the page describes; default `loadConfig()`. */
  config?: LoadedConfig;
  /** The text of routine/STYLE.md; default the file, read at build time. */
  style?: string;
}

/** routine/STYLE.md as the working folder holds it (read at build time, never bundled, SPEC §6). */
function readStyle(): string {
  // turbopackIgnore: STYLE.md is read at build time, never bundled.
  return fs.readFileSync(path.join(/*turbopackIgnore: true*/ process.cwd(), "routine", "STYLE.md"), "utf8");
}

/** The "## N. Title" section of STYLE.md, parsed for `Markdown`; null when the outline lacks it. */
function styleSection(md: string, n: number): { title: string; blocks: ReturnType<typeof parseBlocks> } | null {
  const found = section(md, n);
  return found === null ? null : { title: found.title, blocks: parseBlocks(found.body) };
}

const th = "border-b border-rule py-1.5 pr-3 text-left align-bottom font-mono text-[10px] font-normal uppercase tracking-[0.14em] text-muted";
const td = "border-b border-line py-1.5 pr-3 align-top text-[14px]";
const sub = "kicker mb-1 mt-5 text-fg";
const prose = "mt-3 max-w-[72ch] text-[15px]";

/** A list of plain names, two columns from a tablet's width. */
function NameList({ names }: { names: readonly string[] }) {
  return (
    <ul className="grid gap-x-6 gap-y-1 text-[14px] sm:grid-cols-2">
      {names.map((name) => <li key={name}><ZhRuns text={name} /></li>)}
    </ul>
  );
}

/** One STYLE.md section's body under a heading of the page's own, or nothing when the outline lacks it. */
function StyleBody({ md, n }: { md: string; n: number }): ReactNode {
  const found = styleSection(md, n);
  return found === null ? null : <Markdown blocks={found.blocks} />;
}

export function MethodologyPage({ content, lang, config = loadConfig(), style = readStyle() }: MethodologyPageProps) {
  const pace = config.run.pace;
  const { counted, left } = journalSplit(config.journals.journals);
  const days = lastStatusDays(content.status);
  const rows = feedRows(content.status, config.sources);
  const log = correctionsNewestFirst(content.corrections);
  const counts = styleSection(style, STYLE_SECTIONS.counts);
  const dangerous = styleSection(style, STYLE_SECTIONS.dangerous);
  // The date the rules widened is the newest metrics file's own `rules_v05_from` (SPEC §7 "Charts" (Methodology, as R2 left it)); with none, the two paragraphs that carry it are left out.
  const rulesFrom = content.metrics.at(-1)?.rules_v05_from;

  return (
    <div className="column">
      <PageHeader title={pageText("nav.methodology", lang)}>{pageText("methodology.intro", lang)}</PageHeader>

      <Section id="written" title={pageText("methodology.written", lang)}>
        {counts === null ? null : (<><h3 className={sub}>{counts.title}</h3><Markdown blocks={counts.blocks} /></>)}
        {dangerous === null ? null : (<><h3 className={sub}>{dangerous.title}</h3><Markdown blocks={dangerous.blocks} /></>)}
      </Section>

      <Section id="pace" title={pageText("methodology.pace", lang)}>
        <p className={prose.replace("mt-3 ", "")}>{pageText("methodology.paceA", lang)}</p>
        <p className={prose}>{pageText("methodology.paceB", lang)}</p>
        <p className={prose}>{pageText("methodology.paceCD", lang)}</p>
        <p className={prose}>{paceWindows(pace.window_weeks, pace.provisional_weeks)[lang]}</p>
        <p className={prose}>{paceVerdicts(pace.min_cases, pace.min_ratio)[lang]}</p>
        <p className={prose}>{pageText("methodology.paceUneven", lang)}</p>
      </Section>

      {rulesFrom === undefined ? null : (
        <Section id="check-speed" title={pageText("methodology.checkSpeedTitle", lang)}>
          <p className={prose.replace("mt-3 ", "")}>{rulesDated("methodology.checkSpeed", rulesFrom)[lang]}</p>
        </Section>
      )}

      <Section id="versions" title={pageText("methodology.versions", lang)} note={pageText("methodology.versionsNote", lang)}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-[14px]">
          {configVersionRows(config).flatMap((row) => [
            <dt key={`${row.file}-name`} className="font-mono text-[13px]">{row.file}</dt>,
            <dd key={`${row.file}-version`} className="tabular">v{row.version}</dd>,
          ])}
        </dl>
      </Section>

      <Section id="journals" title={pageText("methodology.journals", lang)} note={journalsCounted(counted.length, left.length)[lang]}>
        <h3 className={sub}>{pageText("methodology.counted", lang)} ({counted.length})</h3>
        <NameList names={counted.map((j) => j.name)} />
        <h3 className={sub}>{pageText("methodology.leftOut", lang)} ({left.length})</h3>
        <NameList names={left.map((j) => j.name)} />
      </Section>

      <Section id="phrases" title={pageText("methodology.phrases", lang)} note={pageText("methodology.phrasesNote", lang)}>
        <ul className="flex flex-wrap gap-2 text-[14px]">
          {config.index.pacePhrases.map((phrase) => <li key={phrase} className="border border-line bg-panel px-2 py-1"><ZhRuns text={phrase} /></li>)}
        </ul>
      </Section>

      <Section id="ladder" title={pageText("methodology.ladder", lang)}>
        <StyleBody md={style} n={STYLE_SECTIONS.ladder} />
      </Section>

      <Section id="routes" title={pageText("methodology.routes", lang)}>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={pageText("methodology.routes", lang)}>
          <table className="w-full">
            <tbody>
              {routeRows().map((row) => (
                <tr key={row.route} data-route={row.route}>
                  <th scope="row" className={`${td} whitespace-nowrap text-left font-semibold`}>{lang === "en" ? row.badge : <span lang="en">{row.badge}</span>}</th>
                  <td className={td}>{lang === "en" ? row.meaning : <span lang="en">{row.meaning}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rulesFrom === undefined ? null : <p className={prose}>{rulesDated("methodology.rulesWidened", rulesFrom)[lang]}</p>}
      </Section>

      <Section id="roles" title={pageText("methodology.roles", lang)}>
        <StyleBody md={style} n={STYLE_SECTIONS.role} />
      </Section>

      <Section id="primary" title={pageText("methodology.primary", lang)}>
        <StyleBody md={style} n={STYLE_SECTIONS.sources} />
      </Section>

      <Section id="allowlist" title={pageText("methodology.allowlist", lang)} note={pageText("methodology.allowlistNote", lang)}>
        {allowlistRows(config).map((row) => (
          <details key={row.group} className="mt-2 border-t border-line pt-2">
            <summary className="tap flex cursor-pointer items-center py-2 text-[15px] font-semibold">{allowlistGroup(row.group, row.names.length)[lang]}</summary>
            <div className="mt-2"><NameList names={row.names} /></div>
          </details>
        ))}
        <p className={prose}>{pageText("methodology.blocked", lang)}</p>
      </Section>

      <Section id="feeds" title={pageText("methodology.feeds", lang)}>
        {days.length === 0 ? (
          <p className="text-[15px] text-soft">{pageText("methodology.noStatus", lang)}</p>
        ) : (
          <>
            <p className="text-[15px]">{feedsNote(days.length, days[0]!.date, days.at(-1)!.date)[lang]}</p>
            <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label={pageText("methodology.feeds", lang)}>
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>{pageText("methodology.colFeed", lang)}</th>
                    <th className={th}>{pageText("methodology.colLatest", lang)}</th>
                    <th className={th}>{pageText("methodology.colDaysOk", lang)}</th>
                    <th className={th}>{pageText("methodology.colStale", lang)}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className={td}><ZhRuns text={row.name} /></td>
                      <td className={`${td} font-mono text-[12px] uppercase`}>{feedStatusLabel(row.latest?.status ?? "not_run")[lang]}</td>
                      <td className={`${td} tabular whitespace-nowrap text-[12px]`}>{feedDaysOk(row.okDays, row.days)[lang]}</td>
                      <td className={`${td} tabular whitespace-nowrap text-[12px]`}>{row.latest?.stale_since ? dateIn(row.latest.stale_since, lang) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {days.length < FEED_DAYS ? <p className="mt-2 text-[13px] text-muted">{fewerStatusDays(FEED_DAYS)[lang]}</p> : null}
          </>
        )}
      </Section>

      <Section id="corrections" title={pageText("methodology.corrections", lang)} note={pageText("methodology.correctionsNote", lang)}>
        {log.length === 0 ? (
          <p className="text-[15px] text-soft">{pageText("methodology.noCorrections", lang)}</p>
        ) : (
          <ol className="space-y-3 text-[15px]">
            {log.map((correction) => {
              const target = logTarget(content, correction);
              const kind = pageText(`log.${target.kind}`, lang);
              const name = target.kind === "edition" && target.date !== null ? longDateText(target.date)[lang] : target.label === null ? null : t(target.label, lang);
              const shown = name === null ? kind : <PlainText text={name} />;
              return (
                <li key={correction.id}>
                  <time dateTime={correction.date} className="tabular text-[13px] text-muted">{dateIn(correction.date, lang)}</time>
                  {" · "}
                  <span className="font-mono text-[12px]">{correction.id}</span>
                  {" · "}
                  <span>{name === null ? null : `${kind}: `}{target.href === null ? shown : <Link href={target.href}>{shown}</Link>}</span>
                  {" · "}
                  <span className="font-mono text-[12px] font-semibold uppercase">{correctionWord(correction.type)[lang]}</span>
                  {" · "}
                  <PlainText text={t(correction.reason, lang)} />
                </li>
              );
            })}
          </ol>
        )}
      </Section>
    </div>
  );
}
