// SPEC Appendix D: the reference numbers of the backfill's edition (2026-12-04, from Kobol's K1e-8), reproduced offline from the real files:
// `fixtures/reference/pace-reference.json`, the 136 saved group-by answers of `fixtures/openalex/`, and the stored state and metrics in
// `content/`. Nothing here is fetched. Four things are checked: the files are well-formed and cover the 34 weeks the edition reads besides the
// baseline; the window's and the year-ago window's tallies are the sums of the saved answers, field by field; the baseline's tallies are the
// sums of the stored weekly state over 2015 to 2019; and the reference file is exactly what the builder makes from the stored metrics and
// manifest (so its verdicts, sentence, Landmark counts and Hold rate are the metrics file's own).
// New for this project; written after Kobol saved the files (tests/reference-build.test.ts tests the builder on a synthetic world).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "@/lib/config";
import { addDays } from "@/lib/dates";
import { InputsManifest, MetricsFile, PaceWeeklyFile } from "@/lib/schema/metrics";
import { OpenAlexFixtureIndex, PaceReferenceFile, openalexFixtureWeeks, paceRequestOf, referenceWeeks } from "@/lib/schema/reference";
import { FIELDS, type FieldId } from "@/lib/vocab";
import { mapGroups, parseGroupBy } from "@/scripts/lib/openalex";
import { buildPaceReference } from "@/scripts/lib/reference";

const ROOT = path.resolve(__dirname, "..");
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
const config = loadConfig(path.join(ROOT, "config"));

const reference = PaceReferenceFile.parse(readJson("fixtures/reference/pace-reference.json"));
const D = reference.inputs.edition_date;
const rawIndex = readJson("fixtures/openalex/index.json") as Record<string, { file: string }>;
const metrics = MetricsFile.parse(readJson(`content/metrics/${D}.json`));
const manifest = InputsManifest.parse(readJson(`content/metrics/inputs/${D}.json`));
const state = PaceWeeklyFile.parse(readJson("content/state/pace-weekly.json"));

type Sums = Record<FieldId, number>;
const zero = (): Sums => Object.fromEntries(FIELDS.map((f) => [f, 0])) as Sums;

/** The saved answers' counts per field for one request kind, over the Mondays `from` to `to`. */
function fromAnswers(kind: "leading_ai" | "leading_total" | "all_ai" | "all_total", from: string, to: string): Sums {
  const sums = zero();
  for (const [url, entry] of Object.entries(rawIndex)) {
    const r = paceRequestOf(url);
    if (r === null || r.request !== kind || r.week_start < from || r.week_start > to) continue;
    const { groups } = parseGroupBy(fs.readFileSync(path.join(ROOT, "fixtures", "openalex", entry.file), "utf8"), url);
    const mapped = mapGroups(groups, config.index.openalexFields).counts;
    for (const f of FIELDS) sums[f] += mapped[f];
  }
  return sums;
}

describe("Appendix D: the files of the edition", () => {
  it("D1: the reference is the edition 2026-12-04 built with the shipped config, and the stored metrics are that edition's", () => {
    expect(D).toBe("2026-12-04");
    expect(reference.inputs.versions).toEqual(metrics.versions);
    expect(reference.inputs.versions).toEqual({
      ai_terms: config.aiTerms.version, journals: config.journals.version, fields: config.fields.version, counters: config.counters.version,
    });
    expect(reference.inputs.data_cutoff).toBe(metrics.data_cutoff);
    expect(reference.inputs.requests).toBe(manifest.openalex.length);
    expect(state.versions).toEqual({ ai_terms: config.aiTerms.version, journals: config.journals.version, fields: config.fields.version });
    expect(metrics.status).toBe("ok");
  });

  it("D2: the saved answers are 136, four for each of the 34 weeks the edition reads besides the baseline, each a readable group-by answer", () => {
    OpenAlexFixtureIndex.parse(rawIndex);
    const weeks = referenceWeeks(reference);
    expect(weeks).toHaveLength(34);
    expect(openalexFixtureWeeks(rawIndex)).toEqual(weeks);
    expect(Object.keys(rawIndex)).toHaveLength(136);
    const files = fs.readdirSync(path.join(ROOT, "fixtures", "openalex")).filter((f) => f !== "index.json").sort();
    expect(files).toEqual(Object.values(rawIndex).map((e) => e.file).sort());
    for (const [url, entry] of Object.entries(rawIndex)) {
      const { total, groups } = parseGroupBy(fs.readFileSync(path.join(ROOT, "fixtures", "openalex", entry.file), "utf8"), url);
      expect(groups.length, entry.file).toBeGreaterThan(0);
      expect(total, entry.file).not.toBeNull();
    }
  });

  it("D3: no saved request holds a key, and the AI requests carry the shipped phrase list (version 2: five phrases off, seven on)", () => {
    const phrases = config.index.pacePhrases;
    for (const url of Object.keys(rawIndex)) {
      expect(url).not.toMatch(/api_key|mailto|@/);
      const r = paceRequestOf(url)!;
      const search = decodeURIComponent(/title_and_abstract\.search:([^,&]+)/.exec(url)?.[1] ?? "");
      if (r.request.endsWith("_ai")) expect(search, url).toBe(phrases.map((p) => `"${p}"`).join(" OR "));
      else expect(search, url).toBe("");
    }
    expect(phrases).toContain("artificial neural network");
    expect(phrases).not.toContain("neural network");
  });
});

describe("Appendix D: the figures are reproduced from the saved answers and the stored state", () => {
  const { window, year_ago: yearAgo } = reference.pace;

  it("D4: the window's and the year-ago window's tallies, A and B, field by field, are the sums of the saved answers", () => {
    for (const [span, part] of [[window, "window"], [yearAgo, "year_ago"]] as const) {
      const from = span.from;
      const lastMonday = addDays(span.to as never, -6);
      const sets = [
        ["leading", fromAnswers("leading_ai", from, lastMonday), fromAnswers("leading_total", from, lastMonday)],
        ["all", fromAnswers("all_ai", from, lastMonday), fromAnswers("all_total", from, lastMonday)],
      ] as const;
      for (const [kind, ai, total] of sets) {
        for (const f of FIELDS) {
          const cell = reference.pace[kind].by_field[f][part];
          expect({ k: cell.k, n: cell.n }, `${kind} ${f} ${part}`).toEqual({ k: ai[f], n: total[f] });
        }
        const pooled = reference.pace[kind].pooled[part];
        expect({ k: pooled.k, n: pooled.n }, `${kind} pooled ${part}`).toEqual({
          k: FIELDS.reduce((a, f) => a + ai[f], 0), n: FIELDS.reduce((a, f) => a + total[f], 0),
        });
      }
    }
  });

  it("D5: the baseline's tallies, A and B, are the stored weekly state summed over 2015-01-05 to 2019-12-29", () => {
    const weeks = state.weeks.filter((w) => w.week_start >= reference.baseline.from && w.week_start <= reference.baseline.to);
    expect(weeks).toHaveLength(260);
    for (const kind of ["leading", "all"] as const) {
      for (const f of FIELDS) {
        const k = weeks.reduce((a, w) => a + w[kind][f][0], 0);
        const n = weeks.reduce((a, w) => a + w[kind][f][1], 0);
        const cell = reference.baseline[kind].by_field[f];
        expect({ k: cell.k, n: cell.n }, `${kind} ${f}`).toEqual({ k, n });
      }
    }
  });

  it("D6: the reference file is what the builder makes from the stored metrics and manifest, so its verdicts, sentence, Landmark counts and Hold rate are the metrics file's", () => {
    expect(buildPaceReference(metrics, manifest, reference.known_differences)).toEqual(reference);
    expect(reference.pace.sentence.en).toBe(metrics.pace.sentence.en);
    expect(reference.pace.sentence.en).toMatch(/^The Pace: /);
    expect(reference.known_differences.length).toBeGreaterThan(0);
  });
});
