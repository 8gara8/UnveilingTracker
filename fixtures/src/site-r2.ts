// The R2 sample (SPEC §7 "Site tests (R2)"): the seven old briefs of 2026-10-12 to 2026-10-18 stay, and this file adds, in the layout of
// `content/`, a day file for every date from 2026-10-19 to 2026-11-04, two weekly issues (2026-10-24 and 2026-10-31), the special issue
// `2026-so-far`, three Learn pieces, one correction naming an issue, the findings of `site-r2-data.ts` and a metrics file and status file for
// every new date. It writes TWO folders: `fixtures/site-content/` (the busy sample: a Breaking finding before the newest weekly issue, and
// Notable findings, a Landmark made without AI and a rung change after it, with check speed in the newest metrics file) and
// `fixtures/site-quiet/` (the same history up to 2026-10-31, then an open week that holds one Watch finding with an AI role, no Breaking, no
// Notable filing, and a newest metrics file without check speed). `site.ts` keeps the old week's files; this file replaces the three it extends
// (the archive index, the corrections and the Pace state) and adds the rest.
//
// The timeline (Taipei dates):
//   2026-10-19 Mon .. 10-24 Sat  week A. 10-20 files math-2026-0153 (a preprint with `big_if_holds`); the catch-up's special issue and two
//                                of its findings are dated 10-20; 10-21 files bio-2026-0154 (a preprint); 10-22 files soc-2026-0155
//                                (Checked); 10-23 bio-0154 climbs to Checked (peer review); 10-24 is the first weekly issue (covers 10-18
//                                to 10-24, so it names the old Sunday brief's two findings too).
//   2026-10-25 Sun .. 10-31 Sat  week B. 10-27 files earth-2026-0156, Breaking; 10-28 files phys-2026-0157 (a stored entry with no `route`);
//                                10-29 math-0153 climbs to Checked (a curator's record); 10-30 soc-0155 falls to Disputed; 10-31 is the
//                                second weekly issue.
//   2026-11-01 Sun .. 11-04 Wed  the open week. Busy: 11-02 chem-2026-0158, 11-03 hum-2026-0159 (a Landmark with no AI role) and bio-0154
//                                climbs to Confirmed, 11-04 phys-2026-0160 (Major). Quiet: 11-03 hum-2026-0163 (Watch), nothing else.
//   Every other day file files nothing ("Nothing filed today; N candidates screened.").
//
// New for this project; no Cyber counterpart (Cyber has no issue, no Learn piece and no day file).

import { addDays, dataCutoffFor, lastSunday } from "../../lib/dates";
import { compareFindingIds, byCodeUnit, termIdOf } from "../../lib/ids";
import { isBigClaimWaiting, hasAiRole } from "../../lib/items";
import { jsonText } from "../../lib/json";
import { changeEntry, routeOf } from "../../lib/rungs";
import { Brief, type DayFile } from "../../lib/schema/brief";
import type { Rung, RungRoute } from "../../lib/schema/common";
import { Finding } from "../../lib/schema/finding";
import { GlossaryFile } from "../../lib/schema/glossary";
import { CATCHUP_COVERS, CATCHUP_ISSUE_ID, Issue } from "../../lib/schema/issue";
import { LearnPiece } from "../../lib/schema/learn";
import { InputsManifest, MetricsFile, PaceWeeklyFile } from "../../lib/schema/metrics";
import { ArchiveIndex, Correction, CorrectionsFile, ReportsFile } from "../../lib/schema/misc";
import { StatusFile, type RunRecord } from "../../lib/schema/status";
import { countWords } from "../../lib/text";
import { normalizeUrl } from "../../lib/urls";
import { dayNote, statusNote } from "../../lib/vocab";
import type { Output } from "./build";
import { metricsFor, paceState, fixtureConfig } from "./inputs";
import { R2_FINDINGS, R2_SOURCES, type R2Finding, type R2SourceKey, type Variant } from "./site-r2-data";
import {
  DEVELOPMENT_TEXT, DIDNT_HOLD_TEXT, ISSUE_CORRECTION, LEARN_SOURCE, LEARN_TEXT, TREND_TAIL, WEEK_TEXT,
} from "./site-r2-text";
import {
  EMPTY_DIR, SAMPLE_COMMIT, SAMPLE_RULES_FROM, SITE_DIR, buildSample, clock, emptyOutputs, manifestOf, morningOf, must, ordered, runIdOf, runOf,
  sampleWeekOutputs, sitePathsIn, type SampleState,
} from "./site";
import { morningLeavesIt } from "./state";

// ── The ids the other packages read ──────────────────────────────────────────────────────────────

/** The second generated folder: the sample with a quiet open week (SPEC §7). */
export const QUIET_DIR = "fixtures/site-quiet";

export interface R2Ids {
  /** The newest date of both samples: a day file, a metrics file and a status file. */
  readonly newestDate: string;
  /** The first new day file; the old briefs stop on 2026-10-18. */
  readonly firstDayFile: string;
  /** Every new day file's date, oldest first. */
  readonly dayFileDates: readonly string[];
  /** The Breaking day file's date and its finding. */
  readonly breakingDate: string;
  readonly breaking: string;
  /** A finding whose current rung entry took each route (the busy sample); `independent_paper` and `trial` and `two_routes` are Confirmed routes. */
  readonly routes: Readonly<Record<RungRoute, string>>;
  /** Checked, but its rung entry has no `route` key: `legacyRoute()` maps it (a paper reads as peer review). */
  readonly noRoute: string;
  /** Confirmed through `two_routes`. */
  readonly twoRoutes: string;
  /** An Open finding that lists released code, and one that lists a Lean file (a third Open finding is the waiting big claim, whose preprint lists a Lean file). */
  readonly open: string;
  readonly openAlso: string;
  /** The big claim still waiting (a preprint with `big_if_holds`), and the one that climbed to Checked on 2026-10-29. */
  readonly waitingBigClaim: string;
  readonly climbedBigClaim: string;
  /** The two catch-up findings, the second Disputed. */
  readonly catchUp: readonly [string, string];
  readonly catchUpDisputed: string;
  /** A Landmark with no AI role, filed in the open week (busy only). */
  readonly nonAiLandmark: string;
  /** The open week's Notable and Major findings with an AI role (busy only); the second is the Lead. */
  readonly openWeekNotable: string;
  readonly openWeekLead: string;
  /** The finding whose rung changed in the open week (busy only: Confirmed on 2026-11-03). */
  readonly rungChangeOpenWeek: string;
  /** The finding that fell (Checked to Disputed on 2026-10-30, so in the second issue's `ladder` and `didnt_hold`). */
  readonly fell: string;
  /** The quiet sample's one Watch finding. */
  readonly quietWatch: string;
  readonly issues: {
    readonly weekly: readonly [string, string];
    readonly special: string;
    /** The special issue's date (before the first weekly issue, so it never starts a week). */
    readonly specialDate: string;
  };
  readonly learn: {
    /** The two discoveries and the concept card. */
    readonly discoveryMalaria: string;
    readonly discoveryPlastic: string;
    readonly concept: string;
    /** The piece each issue names, and the unused one. */
    readonly byIssue: Readonly<Record<string, string>>;
    readonly unused: string;
  };
  /** The correction that names an issue, and the day file that lists it. */
  readonly correction: { readonly id: string; readonly issue: string; readonly date: string; readonly path: string };
  /** The newest metrics file of the busy sample (check speed, with one route too few) and of the quiet one (none). */
  readonly newestMetrics: string;
}

const LEARN_IDS = {
  malaria: termIdOf(LEARN_TEXT.malaria.title),
  plastic: termIdOf(LEARN_TEXT.plastic.title),
  preprint: termIdOf(LEARN_TEXT.preprint.title),
};

/** SPEC §7 "Site tests (R2)": every id of the R2 sample, with its role (the FIXTURES note says what each is for). */
export const R2_IDS: R2Ids = {
  newestDate: "2026-11-04",
  firstDayFile: "2026-10-19",
  dayFileDates: Array.from({ length: 17 }, (_, i) => addDays("2026-10-19", i)),
  breakingDate: "2026-10-27",
  breaking: "earth-2026-0156",
  routes: {
    peer_review: "earth-2026-0156",
    machine_proof: "math-2026-0132",
    rerun: "earth-2026-0136",
    experts: "phys-2026-0135",
    curator: "math-2026-0153",
    record: "soc-2026-0144",
    independent_paper: "chem-2026-0142",
    trial: "bio-2026-0143",
    two_routes: "math-2026-0132",
  },
  noRoute: "phys-2026-0157",
  twoRoutes: "math-2026-0132",
  open: "earth-2026-0136",
  openAlso: "math-2026-0132",
  waitingBigClaim: "math-2026-0151",
  climbedBigClaim: "math-2026-0153",
  catchUp: ["bio-2026-0161", "soc-2026-0162"],
  catchUpDisputed: "soc-2026-0162",
  nonAiLandmark: "hum-2026-0159",
  openWeekNotable: "chem-2026-0158",
  openWeekLead: "phys-2026-0160",
  rungChangeOpenWeek: "bio-2026-0154",
  fell: "soc-2026-0155",
  quietWatch: "hum-2026-0163",
  issues: { weekly: ["2026-10-24", "2026-10-31"], special: CATCHUP_ISSUE_ID, specialDate: "2026-10-20" },
  learn: {
    discoveryMalaria: LEARN_IDS.malaria,
    discoveryPlastic: LEARN_IDS.plastic,
    concept: LEARN_IDS.preprint,
    byIssue: { "2026-10-24": LEARN_IDS.plastic, "2026-10-31": LEARN_IDS.malaria, [CATCHUP_ISSUE_ID]: LEARN_IDS.malaria },
    unused: LEARN_IDS.preprint,
  },
  correction: { id: ISSUE_CORRECTION.id, issue: ISSUE_CORRECTION.issue_id, date: ISSUE_CORRECTION.date, path: ISSUE_CORRECTION.path },
  newestMetrics: "2026-11-04",
};

// ── Small helpers ────────────────────────────────────────────────────────────────────────────────

const DATES = R2_IDS.dayFileDates;
const ENGLISH_ONLY = { en: true, zh: false } as const;
const l10n = (en: string): { en: string; zh: null } => ({ en, zh: null });
const inVariant = (v: Variant, of: Variant): boolean => v === "both" || v === of;
const PUBLISHED_TIME = (index: number): string => `03:${String(31 + Math.floor(index / 6)).padStart(2, "0")}:${String(10 + (index % 6) * 7).padStart(2, "0")}`;
/** The Taipei date's clock of the day file of the `index`th new date: the run's generated time (03:20 and on) leaves its publish near 03:33. */
const generatedOf = (index: number): string => `03:${String(20 + Math.floor(index / 5)).padStart(2, "0")}:${String(5 + (index % 5) * 9).padStart(2, "0")}`;

const specsOf = (v: Variant): R2Finding[] => R2_FINDINGS.filter((s) => inVariant(s.variant, v));
const dayDates = (s: R2Finding, v: Variant): string[] => s.days.filter((d) => inVariant(d.variant, v)).map((d) => d.date);

/** The stored form of a spec on `asOf` (inclusive) in sample `v`, or null when no edition has stored it yet. */
function findingAsOf(spec: R2Finding, v: Variant, asOf: string): Finding | null {
  if (!inVariant(spec.variant, v)) return null;
  const allSources = spec.sources.filter((s) => inVariant(s.variant, v));
  const sid = (k: R2SourceKey): string => {
    const i = allSources.findIndex((s) => s.key === k);
    if (i < 0) throw new Error(`site-r2: ${spec.id} cites ${k} in no source of ${v}`);
    return `s${i + 1}`;
  };
  const rungs = spec.rungs.filter((r) => inVariant(r.variant, v) && r.recorded <= asOf);
  if (rungs.length === 0) return null;
  const days = spec.days.filter((d) => inVariant(d.variant, v) && d.date <= asOf);
  if (!spec.catch_up && days.length === 0) return null;
  const sources = allSources.filter((s) => s.added <= asOf);
  const known = new Set(sources.map((s) => s.key));
  const e = spec.explainer;
  const last = rungs.at(-1)!;
  const briefs = days.map((d) => d.date);
  const stamps = [...rungs.map((r) => r.recorded), ...briefs, ...sources.map((s) => s.added)];
  return Finding.parse({
    schema_version: 1,
    id: spec.id,
    field: spec.field,
    subfield: spec.subfield,
    kind: "result",
    title: l10n(spec.title),
    depth: "item",
    explainer: {
      found: l10n(e.found), matters: l10n(e.matters), ai_helped: e.ai_helped === null ? null : l10n(e.ai_helped), how_sure: l10n(e.how_sure),
      background: l10n(e.background), could_lead: l10n(e.could_lead),
    },
    go_deeper: spec.go_deeper.filter((k) => known.has(k)).map(sid),
    ai: spec.ai.role === "none"
      ? { role: "none", confidence: null, systems: [], evidence: [] }
      : {
        role: spec.ai.role, confidence: "claimed", systems: [must(spec.ai.system, `${spec.id} system`)],
        evidence: [{ source_id: sid(must(spec.ai.evidence, `${spec.id} evidence`).source), quote: spec.ai.evidence!.quote, from_claimant: true }],
      },
    significance: spec.significance,
    big_if_holds: spec.big_if_holds === null ? null : l10n(spec.big_if_holds),
    rung: last.rung,
    rung_history: rungs.map((r) => ({
      rung: r.rung, date: r.date, recorded: r.recorded, source_id: sid(r.source),
      ...(r.route === undefined ? {} : { route: r.route }),
      ...(r.route === undefined ? {} : { checks: [] }),
      by: spec.catch_up ? "catch_up" : "agent", note: r.note === null ? null : l10n(r.note),
    })),
    since_then: days.filter((d) => d.update !== null).map((d) => ({
      date: d.date, text: l10n(d.update!), source_ids: rungs.filter((r) => r.recorded === d.date).map((r) => sid(r.source)),
    })),
    sources: sources.map((s) => {
      const src = R2_SOURCES[s.key];
      return {
        id: sid(s.key), kind: src.kind, title: src.title, publisher: src.publisher, affiliation: src.affiliation, url: src.url, doi: src.doi,
        published_at: src.published_at, seen_as: s.seen, added: s.added,
      };
    }),
    reactions: (spec.reactions ?? []).map((r) => ({ source_id: sid(r.source), who: R2_SOURCES[r.source].publisher, affiliation: must(R2_SOURCES[r.source].affiliation, "a reaction's affiliation"), quote: r.quote })),
    artefacts: { doi: [], arxiv: spec.id === "math-2026-0153" ? ["2610.99301"] : [], lean: [], trial: [], pdb: [], released: [] },
    figure: null,
    who: [{ name: spec.who, ror: null }],
    terms: [],
    related: [],
    first_published: spec.first_published,
    first_brief: briefs[0] ?? null,
    briefs,
    history: false,
    catch_up: spec.catch_up,
    ledger_frame: null,
    disclosure: false,
    applications: [],
    updated: stamps.reduce((a, b) => (a > b ? a : b)),
  });
}

/**
 * The findings of sample `v` as they stood after the filing of `date`: the old week's records as they are and each R2 finding as `findingAsOf()` reads it
 * (the issue fixtures of `issue-inputs.ts` read the world of a Saturday morning from it).
 */
export function r2StoredAsOf(v: "busy" | "quiet", date: string): Finding[] {
  return [...buildSample().state.findings, ...specsOf(v).flatMap((s) => { const f = findingAsOf(s, v, date); return f === null ? [] : [f]; })];
}

// ── One sample (busy or quiet) ───────────────────────────────────────────────────────────────────

interface Built {
  readonly outputs: Output[];
  readonly findings: readonly Finding[];
  readonly days: readonly DayFile[];
}

function buildSampleFolder(v: "busy" | "quiet", dir: string): Built {
  const base = buildSample();
  const P = sitePathsIn(dir);
  const config = fixtureConfig();
  const checkers = config.checkers.checkers;
  const specs = specsOf(v);
  const oldFindings = base.state.findings;
  const correctionOf = Correction.parse({
    id: ISSUE_CORRECTION.id, date: ISSUE_CORRECTION.date, finding_id: null, edition_date: null, term_id: null, issue_id: ISSUE_CORRECTION.issue_id, learn_id: null,
    type: "correction", path: ISSUE_CORRECTION.path, before: l10n(ISSUE_CORRECTION.before), after: l10n(ISSUE_CORRECTION.after),
    reason: l10n(ISSUE_CORRECTION.reason), source_url: ISSUE_CORRECTION.source_url, trigger: "editor", report_id: null,
  });
  const corrections = [...base.state.corrections, correctionOf];
  const correctionsAsOf = (date: string) => (date >= ISSUE_CORRECTION.date ? corrections : base.state.corrections);
  const newAsOf = (date: string): Finding[] => specs.flatMap((s) => { const f = findingAsOf(s, v, date); return f === null ? [] : [f]; });
  const storedAsOf = (date: string): Finding[] => [...oldFindings, ...newAsOf(date)];
  const finals = newAsOf("2026-12-31");
  const allFindings = [...oldFindings, ...finals];

  const out: Output[] = [...sampleWeekOutputs(dir).filter((o) => ![P.corrections, P.archive, P.pace].includes(o.path as never)), ];
  const days: DayFile[] = [];
  const briefSourcesByDate = new Map<string, { key: R2SourceKey; added: string }[]>();
  const checkedDates = new Set<string>([...base.days.map((d) => d.date), ...DATES]);
  const issueRunId = (date: string): string => runIdOf(date, DATES.indexOf(date));
  const cutoffOf = (date: string): string => lastSunday(dataCutoffFor(date));
  const specialMetrics = new Map<string, MetricsFile>();

  DATES.forEach((date, index) => {
    const before = addDays(date, -1);
    const stored = storedAsOf(before);
    const rulesFrom = v === "quiet" && date === R2_IDS.newestDate ? null : SAMPLE_RULES_FROM;
    const metrics = metricsFor(date, { findings: stored, corrections: correctionsAsOf(before) }, rulesFrom);
    specialMetrics.set(date, metrics);
    out.push({ path: P.metrics(date), text: jsonText(metrics, MetricsFile) });
    if (date === R2_IDS.newestDate) {
      const state: SampleState = { ...base.state, findings: stored, corrections: correctionsAsOf(before) };
      out.push({ path: P.inputs(date), text: jsonText(manifestOf(date, metrics, state), InputsManifest) });
    }

    // The day file: what the specs file or move on this date.
    const items = specs.flatMap((s) => s.days.filter((d) => d.date === date && inVariant(d.variant, v)).map((d) => ({
      finding_id: s.id, new: d.update === null, update: d.update === null ? null : l10n(d.update),
    })));
    const changes = specs.flatMap((s) => {
      const rungs = s.rungs.filter((r) => inVariant(r.variant, v));
      return rungs.flatMap((r, i) => (i > 0 && r.recorded === date
        ? [{ finding_id: s.id, from: rungs[i - 1]!.rung as Rung, to: r.rung, date: r.date, by: "agent" as const, route: r.route === undefined ? legacy(s, v, date) : r.route }]
        : []));
    }).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const cited: { key: R2SourceKey; added: string }[] = [];
    for (const s of specs) {
      for (const r of s.rungs) {
        if (inVariant(r.variant, v) && r.recorded === date && s.rungs.filter((x) => inVariant(x.variant, v)).indexOf(r) > 0) cited.push({ key: r.source, added: date });
      }
    }
    briefSourcesByDate.set(date, cited);
    const ranked = date === "2026-10-22" || date === "2026-10-26" ? null : 30 + ((index * 7) % 23);
    const morning = morningOf(index, "full", generatedOf(index));
    const publishedAt = clock(date, must(morning.stages.publish, "the publish stage")[1]);
    const note = dayNote(items.length, ranked);
    const status = statusNote({ edition: "full", englishOnly: true, feeds: [] })!;
    const sources = cited.map((c, i) => {
      const src = R2_SOURCES[c.key];
      return {
        id: `b${i + 1}`, kind: src.kind, title: src.title, publisher: src.publisher, affiliation: src.affiliation, url: src.url, doi: src.doi,
        published_at: src.published_at, seen_as: "fetched" as const, added: date,
      };
    });
    const breaking = date === R2_IDS.breakingDate ? R2_IDS.breaking : null;
    const listed = date === ISSUE_CORRECTION.date
      ? [{ id: ISSUE_CORRECTION.id, finding_id: null, edition_date: null, term_id: null, issue_id: ISSUE_CORRECTION.issue_id, learn_id: null, type: "correction" as const, reason: l10n(ISSUE_CORRECTION.reason) }]
      : [];
    const words = countWords(note.en) + items.reduce((n, i) => n + (i.update === null ? 0 : countWords(i.update.en)), 0);
    const day = Brief.parse({
      schema_version: 2, date, edition: "full", format: "day", languages: ENGLISH_ONLY, published_at: publishedAt, late: false,
      pace: { status: "ok", metrics_file: `metrics/${date}.json` },
      items, rung_changes: changes, breaking, note: { en: note.en, zh: note.zh }, corrections: listed, reports: [], sources,
      status_note: { en: status.en, zh: status.zh },
      computed: { word_count: words, zh_chars: null, finding_count: items.length, source_count: sources.length },
      provenance: { run_id: runIdOf(date, index), code_commit: SAMPLE_COMMIT, data_cutoff: cutoffOf(date) },
    }) as DayFile;
    days.push(day);
    out.push({ path: P.brief(date), text: jsonText(day, Brief) });

    // The status file: an English-only morning, no Chinese pass (not a failure before P6).
    const newUrls = new Set<string>();
    for (const f of newAsOf(date)) for (const s of f.sources) if (s.added === date) newUrls.add(normalizeUrl(s.url));
    for (const s of sources) newUrls.add(normalizeUrl(s.url));
    const rec = runOf({
      index, date, brief: day, morning, newUrls: newUrls.size, zhRecord: { attempted: false, repair_rounds: 0, strings: 0, backlog: 0, outcome: "skipped_flag" },
      reportsNew: 0, scriptChanges: 0, proposals: 0, findingsChecked: stored.length,
    });
    const record: RunRecord = {
      ...rec,
      error_code: null,
      stages: rec.stages.map((s) => (s.id === "zh" ? { ...s, status: "skipped" as const, started_at: null, ended_at: null } : s)),
      budgets: { ...rec.budgets, zh_agent_seconds: 0 },
      candidates: ranked === null ? null : { ranked, kept: 12 + (index % 5), deep_read: 6 + (index % 4) },
    };
    out.push({ path: P.status(date), text: jsonText(StatusFile.parse({ schema_version: 1, date, runs: [record] }), StatusFile) });
  });

  // The findings.
  for (const f of finals) out.push({ path: P.finding(f.id), text: jsonText(f, Finding) });

  // The corrections.
  out.push({ path: P.corrections, text: jsonText({ schema_version: 1, corrections: ordered(corrections) }, CorrectionsFile) });

  // The Learn pieces and the issues.
  const findingAt = (id: string, date: string): Finding => {
    const f = [...oldFindings, ...newAsOf(date)].find((x) => x.id === id);
    return must(f, `${id} on ${date}`);
  };
  const learn = (key: keyof typeof LEARN_IDS, kind: "discovery" | "concept", published: string, firstUsed: string | null, basedOn: string[]) => {
    const srcKey = LEARN_SOURCE[key];
    const src = R2_SOURCES[srcKey];
    return LearnPiece.parse({
      schema_version: 1, id: LEARN_IDS[key], kind, title: l10n(LEARN_TEXT[key].title), text: l10n(LEARN_TEXT[key].text), based_on: basedOn,
      sources: [{
        id: "l1", kind: src.kind, title: src.title, publisher: src.publisher, affiliation: src.affiliation, url: src.url, doi: src.doi,
        published_at: src.published_at, seen_as: "fetched", added: published,
      }],
      terms: [], disclosure: false, published, first_used: firstUsed, updated: firstUsed ?? published,
    });
  };
  const pieces = [
    learn("malaria", "discovery", "2026-10-20", "2026-10-20", [R2_IDS.catchUp[0]]),
    learn("plastic", "discovery", "2026-10-24", "2026-10-24", [R2_IDS.rungChangeOpenWeek]),
    learn("preprint", "concept", "2026-10-20", null, [R2_IDS.climbedBigClaim]),
  ].sort((a, b) => byCodeUnit(a.id, b.id));
  for (const p of pieces) out.push({ path: P.learn(p.id), text: jsonText(p, LearnPiece) });

  const snapshot = (id: string, date: string) => {
    const f = findingAt(id, date);
    const entry = changeEntry(f);
    return { finding_id: id, field: f.field, significance: f.significance, rung: f.rung, route: routeOf(entry, f, base.state.corrections, checkers) };
  };
  const ladderOf = (from: string, to: string) => specs.filter((s) => !s.catch_up).flatMap((s) => {
    const rungs = s.rungs.filter((r) => inVariant(r.variant, v));
    return rungs.flatMap((r, i) => (i > 0 && r.recorded >= from && r.recorded <= to
      ? [{ finding_id: s.id, from: rungs[i - 1]!.rung as Rung, to: r.rung, date: r.date, recorded: r.recorded, by: "agent" as const, route: routeAt(s, v, r) }]
      : []));
  }).sort((a, b) => (a.recorded < b.recorded ? 1 : a.recorded > b.recorded ? -1 : 0));
  const waitingOf = (date: string) => {
    const waiting = storedAsOf(date).filter((f) => isBigClaimWaiting(f)).sort((a, b) => (a.first_published < b.first_published ? 1 : a.first_published > b.first_published ? -1 : byCodeUnit(a.id, b.id)));
    return { ids: waiting.slice(0, 10).map((f) => f.id), total: waiting.length };
  };
  const issue = (id: string, format: "weekly" | "special", date: string, order: string[], chart: "pace" | "check_speed" | "landmarks", learnId: string) => {
    const covers = format === "weekly" ? { from: addDays(date, -6), to: date } : { ...CATCHUP_COVERS };
    const texts = DEVELOPMENT_TEXT[id as keyof typeof DEVELOPMENT_TEXT] as Readonly<Record<string, string>>;
    const developments = order.map((fid) => ({ ...snapshot(fid, date), text: l10n(texts[fid]!) }));
    const ladder = format === "weekly" ? ladderOf(covers.from, covers.to) : [];
    const hold = (DIDNT_HOLD_TEXT as Readonly<Record<string, Readonly<Record<string, string>>>>)[id] ?? {};
    const fallen = format === "weekly" ? ladder.filter((m) => m.to === "disputed" || m.to === "retracted").map((m) => m.finding_id) : developments.filter((d) => d.rung === "disputed" || d.rung === "retracted").map((d) => d.finding_id);
    const didnt = fallen.map((fid) => ({ finding_id: fid, text: l10n(must(hold[fid], `${id} didnt_hold ${fid}`)) }));
    const { ids, total } = waitingOf(date);
    const metrics = must(specialMetrics.get(date), `metrics of ${date}`);
    const trend = { text: l10n(`${metrics.pace.sentence.en} ${TREND_TAIL}`), chart, metrics_file: `metrics/${date}.json` };
    const week = WEEK_TEXT[id as keyof typeof WEEK_TEXT];
    const status = statusNote({ edition: "full", englishOnly: true, feeds: [] })!;
    const words = countWords(week) + developments.reduce((n, d) => n + countWords(d.text.en), 0) + countWords(trend.text.en) + didnt.reduce((n, d) => n + countWords(d.text.en), 0);
    const index = DATES.indexOf(date);
    return Issue.parse({
      schema_version: 1, id, format, date, covers, languages: ENGLISH_ONLY, published_at: clock(date, PUBLISHED_TIME(index)), late: false,
      week: l10n(week), developments, ladder, waiting: ids, waiting_total: total, trend, learn: learnId, didnt_hold: didnt, disclosure: [],
      status_note: { en: status.en, zh: status.zh }, computed: { word_count: words, zh_chars: null, development_count: developments.length },
      provenance: { run_id: issueRunId(date), code_commit: SAMPLE_COMMIT, data_cutoff: cutoffOf(date) },
    });
  };
  const issues = [
    issue("2026-10-24", "weekly", "2026-10-24", ["bio-2026-0143", "bio-2026-0154", "math-2026-0153", "soc-2026-0155", "hum-2026-0152"], "pace", LEARN_IDS.plastic),
    issue("2026-10-31", "weekly", "2026-10-31", ["earth-2026-0156", "math-2026-0153", "phys-2026-0157", "soc-2026-0155"], "check_speed", LEARN_IDS.malaria),
    issue(CATCHUP_ISSUE_ID, "special", R2_IDS.issues.specialDate, [R2_IDS.catchUp[0], R2_IDS.catchUp[1]], "landmarks", LEARN_IDS.malaria),
  ];
  for (const i of issues) out.push({ path: P.issue(i.id), text: jsonText(i, Issue) });

  // The archive index: the old week's editions and URLs, the day files, the issues and the Learn pieces.
  const urls = new Map<string, { first: string; refs: Set<string> }>();
  const cite = (url: string, added: string, ref: string): void => {
    const key = normalizeUrl(url);
    const e = urls.get(key) ?? { first: added, refs: new Set<string>() };
    if (added < e.first) e.first = added;
    e.refs.add(ref);
    urls.set(key, e);
  };
  for (const f of allFindings) for (const s of f.sources) cite(s.url, s.added, f.id);
  for (const b of base.state.briefs) for (const s of b.sources) cite(s.url, s.added, `${b.date}/brief`);
  for (const d of days) for (const s of d.sources) cite(s.url, s.added, `${d.date}/brief`);
  for (const p of pieces) for (const s of p.sources) cite(s.url, s.added, `learn/${p.id}`);
  const corrected = new Set(corrections.map((c) => c.edition_date).filter((x): x is string => x !== null));
  const correctedIssues = new Set(corrections.map((c) => c.issue_id).filter((x): x is string => x !== null));
  const editions = [
    ...base.state.briefs.map((b) => ({
      date: b.date, edition: b.edition, published_at: b.published_at, finding_count: (b.story === null ? 0 : 1) + b.items.length, corrected: corrected.has(b.date),
    })),
    ...days.map((d) => ({ date: d.date, edition: d.edition, published_at: d.published_at, finding_count: d.items.length, corrected: corrected.has(d.date) })),
  ].sort((a, b) => byCodeUnit(b.date, a.date));
  const archive = ArchiveIndex.parse({
    schema_version: 1,
    editions,
    issues: issues.map((i) => ({ id: i.id, format: i.format, date: i.date, published_at: i.published_at, development_count: i.developments.length, corrected: correctedIssues.has(i.id) }))
      .sort((a, b) => (a.date !== b.date ? byCodeUnit(b.date, a.date) : byCodeUnit(a.id, b.id))),
    learn: pieces.map((p) => ({ id: p.id, kind: p.kind, published: p.published, first_used: p.first_used, corrected: false })),
    urls: Object.fromEntries([...urls].sort(([a], [b]) => byCodeUnit(a, b)).map(([url, e]) => [url, {
      first_cited: e.first, refs: [...e.refs].sort(compareFindingIds), sha256: null, hashed_at: null,
      last_check: checkedDates.has(e.first) ? { date: e.first, result: "ok", http: 200 } : null,
    }])),
  });
  out.push({ path: P.archive, text: jsonText(archive, ArchiveIndex) });

  // The Pace state the newest run leaves.
  out.push({
    path: P.pace,
    text: jsonText(morningLeavesIt(paceState(lastSunday(dataCutoffFor(R2_IDS.newestDate)), R2_IDS.newestDate)), PaceWeeklyFile),
  });
  void [GlossaryFile, ReportsFile, hasAiRole];
  return { outputs: out, findings: allFindings, days };
}

/** The route a stored entry reads as: its own `route`, or the mapped one for an entry with no key (a paper reads as peer review). */
function routeAt(spec: R2Finding, v: Variant, entry: R2Finding["rungs"][number]): RungRoute | null {
  if (entry.route !== undefined) return entry.route;
  void [spec, v];
  return entry.source !== undefined && R2_SOURCES[entry.source].kind === "paper" && entry.rung === "checked" ? "peer_review" : null;
}
function legacy(spec: R2Finding, v: Variant, date: string): RungRoute | null {
  const entry = spec.rungs.find((r) => inVariant(r.variant, v) && r.recorded === date)!;
  return routeAt(spec, v, entry);
}

// ── The generator ────────────────────────────────────────────────────────────────────────────────

let BUILT: { busy: Built; quiet: Built } | undefined;

/** Both folders, built once. */
export function buildR2(): { busy: Built; quiet: Built } {
  BUILT ??= { busy: buildSampleFolder("busy", SITE_DIR), quiet: buildSampleFolder("quiet", QUIET_DIR) };
  return BUILT;
}

/**
 * The builder's generator for the sample site (SPEC §7, byte-stable): `fixtures/site-content/` (the busy sample), `fixtures/site-quiet/` (the
 * quiet one) and the empty folder. It replaces `site.ts`'s generator of the old week alone.
 */
export function siteOutputs(): Output[] {
  const { busy, quiet } = buildR2();
  return [...busy.outputs, ...quiet.outputs, ...emptyOutputs()];
}

export { EMPTY_DIR };
