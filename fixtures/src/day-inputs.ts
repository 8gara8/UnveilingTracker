// The day edition's inputs (SPEC §4.15 "The filing context", §8.5): the context a filing run (R3) gives the agent, built for the weekday's
// date, 2026-10-14, a Wednesday, from the one fixture world, with the pack, metrics and evidence the weekday has.
//
//   day        the weekday's inputs as the filing context shows them: `format` "day", no `ledger_for_sunday` or `week`, no `config.field_cap`, and
//              `open_claims` (below). The pack, metrics file and evidence are the weekday's, byte for byte, so a day draft that cites what the
//              weekday cites finds its pages here.
//   day-quiet  a morning with nothing to read: an empty pack, no stored finding the context lists, no report, no proposal, no open claim, and the
//              metrics file of the weekday (the Pace is still there) with empty evidence.
//
// `open_claims` is read here from the world on its own: the stored findings with an AI role, as `filedAs()` files them on D, at `claimed` or `preprint`
// (the big claims waiting first, then the newest `first_published`, then id) and then at `checked` (newest `first_published`, then id), at most
// `open_claims_max`. `lib/context.ts` reads the same sentence; `tests/context.test.ts` holds the two to each other. The brief's "two open claims" was an
// estimate: the world holds six findings with an AI role at those rungs (two claimed or preprint, four checked).
//
// New for this project; no Cyber counterpart.

import { filedAs, hasAiRole, isBigClaimWaiting, isOpen } from "../../lib/items";
import { byCodeUnit, compareFindingIds } from "../../lib/ids";
import { jsonText } from "../../lib/json";
import { isClaimedRung } from "../../lib/rungs";
import { FilingContext, type OpenClaim } from "../../lib/schema/context";
import type { Finding } from "../../lib/schema/finding";
import { MetricsFile } from "../../lib/schema/metrics";
import { Evidence } from "../../lib/schema/misc";
import { Pack } from "../../lib/schema/pack";
import type { Output } from "./build";
import { editionContext, editionEvidence, editionMetrics, editionPack, fixtureConfig } from "./inputs";
import { EDITIONS, storedFindingsBefore, storedWeekdayCorrections } from "./world";

/** The day edition's fixtures, in writing order. */
export const DAY_NAMES = ["day", "day-quiet"] as const;
export type DayName = (typeof DAY_NAMES)[number];

/** The date of both: the weekday's, a Wednesday. */
export const DAY_DATE: string = EDITIONS.weekday.date;

/** The path of a day edition's input in `folder`. */
export const dayInputPath = (folder: "context" | "evidence" | "metrics" | "packs", name: DayName): string => `fixtures/${folder}/${name}.json`;

/** The open claims of the stored world on the weekday's date, by this builder's own reading of §4.15. */
export function dayOpenClaims(date: string = DAY_DATE, max: number = fixtureConfig().run.budgets.open_claims_max): OpenClaim[] {
  const corrections = date > EDITIONS.weekday.date ? storedWeekdayCorrections() : [];
  const rows = storedFindingsBefore(date).flatMap((f: Finding) => {
    const filed = filedAs(f, corrections, date);
    return hasAiRole(filed) ? [{ f, filed }] : [];
  });
  const newest = (a: Finding, b: Finding): number => byCodeUnit(b.first_published, a.first_published) || compareFindingIds(a.id, b.id);
  const claimed = rows.filter((r) => isClaimedRung(r.f.rung)).sort((a, b) => Number(isBigClaimWaiting(b.f)) - Number(isBigClaimWaiting(a.f)) || newest(a.f, b.f));
  const checked = rows.filter((r) => r.f.rung === "checked").sort((a, b) => newest(a.f, b.f));
  return [...claimed, ...checked].slice(0, max).map(({ f, filed }) => ({
    id: f.id,
    title: f.title.en,
    field: filed.field,
    kind: filed.kind,
    significance: filed.significance,
    rung: f.rung,
    big_if_holds: f.big_if_holds === null ? null : f.big_if_holds.en,
    first_published: f.first_published,
    ai: structuredClone(filed.ai),
    artefacts: { doi: [...f.artefacts.doi], arxiv: [...f.artefacts.arxiv], lean: [...f.artefacts.lean], released: [...f.artefacts.released] },
    open: isOpen(f),
    sources: f.sources.map((s) => ({ kind: s.kind, publisher: s.publisher, url: s.url })),
  }));
}

function buildContext(name: DayName): FilingContext {
  const legacy = editionContext("weekday");
  const { ledger_for_sunday: _ledger, week: _week, config, ...rest } = legacy;
  const { field_cap: _fieldCap, ...filingConfig } = config;
  const base = { ...rest, format: "day" as const, config: filingConfig };
  if (name === "day") return FilingContext.parse({ ...base, open_claims: dayOpenClaims() });
  return FilingContext.parse({
    ...base,
    candidates: [],
    recent_findings: [],
    open_claims: [],
    rung_proposals: [],
    reports: [],
    pack: { ...base.pack, degraded: false, failed_feeds: [] },
  });
}

function buildPack(name: DayName): Pack {
  const pack = editionPack("weekday");
  return name === "day" ? pack : Pack.parse({ ...pack, candidates: [], injection_flags: 0, degraded: false });
}

function buildEvidence(name: DayName): Evidence {
  return name === "day" ? editionEvidence("weekday") : Evidence.parse({ urls: [], fetched: [], texts: {}, seen_as: {}, types: {}, resolved: {} });
}

const cached = <T>(build: (name: DayName) => T): ((name: DayName) => T) => {
  const memo = new Map<DayName, T>();
  return (name) => {
    let value = memo.get(name);
    if (value === undefined) {
      value = build(name);
      memo.set(name, value);
    }
    return structuredClone(value);
  };
};

/** A fresh copy of a day edition's context (`fixtures/context/<name>.json`). */
export const dayContext: (name: DayName) => FilingContext = cached(buildContext);
/** A fresh copy of a day edition's pack (`fixtures/packs/<name>.json`). */
export const dayPack: (name: DayName) => Pack = cached(buildPack);
/** A fresh copy of a day edition's evidence (`fixtures/evidence/<name>.json`). */
export const dayEvidence: (name: DayName) => Evidence = cached(buildEvidence);
/** A fresh copy of a day edition's metrics file (`fixtures/metrics/<name>.json`): the weekday's. */
export const dayMetrics: (name: DayName) => MetricsFile = cached(() => editionMetrics("weekday"));

/** The builder's generator of the day edition's four inputs for each of its two names. */
export function dayOutputs(): Output[] {
  return DAY_NAMES.flatMap((name) => [
    { path: dayInputPath("context", name), text: jsonText(dayContext(name), FilingContext) },
    { path: dayInputPath("packs", name), text: jsonText(dayPack(name), Pack) },
    { path: dayInputPath("metrics", name), text: jsonText(dayMetrics(name), MetricsFile) },
    { path: dayInputPath("evidence", name), text: jsonText(dayEvidence(name), Evidence) },
  ]);
}
