// The counters (SPEC §5.7, §7 "Charts" `CounterRows`): one row for each counter of `config/counters.json`, in its order, with the
// counter's own label, its value and unit, its date ("as of 7 Nov 2026") and a link to the primary record it comes from. A counter with a
// breakdown shows it under the value as "label: count" pairs: the drug counter as its phases and approvals, the structure and
// retraction counters with last year's count beside this year's, and the Bible counter with the total its figure gives. The
// keys `1`, `2`, `3`, `approved` and `total` take their labels from lib/page-text.ts (`breakdownLabel()`), a year key is shown as its
// year, and a row with any other key is left out (§0.4 row 129). A counter whose reading is `stale` says so (`counters.stale`) and
// keeps its last value and date; one that is `missing`, or has no reading in the file, shows `counters.missing` in place of a value.
//
// `erdos_ai` is a frozen figure, not a counter of the Monday panel (§0.4 row 346): the panel leaves it out (`frozen: "omit"`, the
// default), and the Trends page shows it as one dated line, "69 problems, as of 2026-06-30; its source is no longer updated"
// (`frozen: "line"`, `frozenCounterLine()` of lib/page-text.ts), from the figure `config/counters.json` holds (the manual value and
// date a PR set), since a manual counter's reading only copies it. Every number is a stored count printed with `fmtInt()`; nothing is
// computed here.
//
// A reading's `source_url` is a stored string of any shape (`z.string().min(1)`), so a row links the first of the reading's address and
// the config counter's own (an `HttpsUrl`) that `safeHref()` accepts, and shows the host of that one; when neither is safe the row has no
// source part at all, and no host is ever printed from an address the link renderer refused.
//
// New for this project; Cyber has no counterpart (its charts have no counters).
import { ExternalLink } from "@/components/ui/ExternalLink";
import type { Lang } from "@/lib/i18n";
import { fmtInt } from "@/lib/metrics/stats";
import { breakdownLabel, counterAsOf, frozenCounterLine, PAGE_TEXT_KEYS, pageText, type PageTextKey } from "@/lib/page-text";
import type { Counter } from "@/lib/schema/config";
import type { CounterReading } from "@/lib/schema/metrics";
import { safeHref } from "@/lib/urls";
import { FROZEN_COUNTERS, say } from "./labels";
import type { ChartData } from "./props";

export interface CounterRowsProps {
  data: ChartData;
  lang: Lang;
  /** What to do with the frozen counter `erdos_ai`: leave it out (the Monday panel, the default) or show it as a dated line (Trends). */
  frozen?: "omit" | "line";
  /** The block's title line (the default is "Counters"); pass `null` where the page's own heading says it. */
  title?: string | null;
  /**
   * `full` (the default) is the rows above. `trend` (SPEC §7 "FrontPage and the front blocks" (the Trends row) row, the front page's and the issue page's trend block) is each row compact (the label, the
   * value and unit and the date, with no breakdown and no source link) followed by the counter's fixed sentence `trend.counter.<id>`; the frozen counter is left out.
   */
  variant?: "full" | "trend";
}

/** The reading of a counter in the metrics file, or undefined when the file holds none. */
const readingOf = (data: ChartData, id: string): CounterReading | undefined => data.metrics.counters.find((c) => c.id === id);

/** The address a row links: the reading's own when `safeHref()` accepts it, else the config counter's, else null (no link and no host). */
function sourceOf(reading: CounterReading | undefined, counter: Counter): { url: string; host: string } | null {
  for (const url of [reading?.source_url, counter.source_url]) {
    if (url === undefined) continue;
    const safe = safeHref(url);
    if (safe !== null) return { url: safe, host: new URL(safe).host };
  }
  return null;
}

/** "Phase 1: 14", with the language's colon. */
const pair = (label: string, value: number, lang: Lang): string => `${label}${lang === "zh" ? "：" : ": "}${fmtInt(value)}`;

/** The breakdown of a reading as its labelled pairs, in the stored order: a key with no label leaves its row out. */
function breakdownPairs(reading: CounterReading, lang: Lang): string[] {
  const out: string[] = [];
  for (const row of reading.breakdown) {
    const label = breakdownLabel(row.key);
    if (label !== null) out.push(pair(say(label, lang), row.value, lang));
  }
  return out;
}

/** One counter's row. */
function Row({ counter, reading, lang, variant }: { counter: Counter; reading: CounterReading | undefined; lang: Lang; variant: "full" | "trend" }) {
  const value = reading?.value ?? null;
  const missing = reading === undefined || reading.status === "missing" || value === null;
  const stale = reading?.status === "stale";
  const trend = variant === "trend";
  const pairs = trend || reading === undefined || missing ? [] : breakdownPairs(reading, lang);
  const asOf = reading?.as_of ?? null;
  const source = trend ? null : sourceOf(reading, counter);
  const meaningKey = `trend.counter.${counter.id}`;
  const meaning = trend && (PAGE_TEXT_KEYS as readonly string[]).includes(meaningKey) ? pageText(meaningKey as PageTextKey, lang) : null;
  return (
    <li className="border-t border-line py-3" data-counter={counter.id}>
      <p className="font-sans text-[13px] text-soft">{say(counter.label, lang)}</p>
      {missing
        ? <p className="mt-0.5 font-mono text-[13px] text-fg">{pageText("counters.missing", lang)}</p>
        : (
          <p className="tabular mt-0.5 text-[20px] font-semibold leading-[1.3] text-fg">
            {fmtInt(value)} <span className="font-sans text-[13px] font-normal text-soft">{say(counter.unit, lang)}</span>
          </p>
        )}
      {pairs.length === 0
        ? null
        : <p className="tabular mt-1 flex flex-wrap gap-x-4 text-[12px] text-soft">{pairs.map((p) => <span key={p} className="whitespace-nowrap">{p}</span>)}</p>}
      {(asOf === null || missing) && !stale && source === null ? null : (
        <p className="mt-1 flex flex-wrap gap-x-3 font-mono text-[11px] leading-6 text-muted">
          {asOf === null || missing ? null : <span>{say(counterAsOf(asOf), lang)}</span>}
          {stale ? <span role="note" className="text-fg">{pageText("counters.stale", lang)}</span> : null}
          {source === null ? null : <span>{pageText("counters.source", lang)}: <ExternalLink href={source.url}>{source.host}</ExternalLink></span>}
        </p>
      )}
      {meaning === null ? null : <p className="mt-1 max-w-[60ch] text-[13px] leading-6 text-soft">{meaning}</p>}
    </li>
  );
}

/** The frozen counter's dated line (SPEC §7), from the figure the config holds, else the reading's. */
function FrozenLine({ counter, reading, lang }: { counter: Counter; reading: CounterReading | undefined; lang: Lang }) {
  const value = counter.value ?? reading?.value ?? null;
  const asOf = counter.value === null ? reading?.as_of ?? null : counter.as_of;
  return (
    <p className="mt-4 max-w-[72ch] border-t border-line pt-3 text-[13px] leading-6 text-soft" data-counter={counter.id}>
      <span className="font-semibold text-fg">{say(counter.label, lang)}</span>
      {lang === "zh" ? "：" : ": "}
      {value === null || asOf === null ? pageText("counters.missing", lang) : say(frozenCounterLine(value, counter.unit, asOf), lang)}
      {" · "}
      <ExternalLink href={counter.source_url}>{pageText("counters.source", lang)}</ExternalLink>
    </p>
  );
}

/** The counters: a row for each, and, on the Trends page, the frozen figure as a dated line under them. */
export function CounterRows({ data, lang, frozen = "omit", title, variant = "full" }: CounterRowsProps) {
  const live = data.counters.filter((c) => !FROZEN_COUNTERS.includes(c.id));
  const dated = frozen === "line" && variant === "full" ? data.counters.filter((c) => FROZEN_COUNTERS.includes(c.id)) : [];
  const heading = title === undefined ? pageText("charts.counters", lang) : title;
  return (
    <div id="counters" className="mt-7">
      {heading === null ? null : <p className="mb-1 font-sans text-[14px] font-semibold text-fg">{heading}</p>}
      <ul className="max-w-[40rem] border-b border-line">
        {live.map((counter) => <Row key={counter.id} counter={counter} reading={readingOf(data, counter.id)} lang={lang} variant={variant} />)}
      </ul>
      {dated.map((counter) => <FrozenLine key={counter.id} counter={counter} reading={readingOf(data, counter.id)} lang={lang} />)}
    </div>
  );
}
