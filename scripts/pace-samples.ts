// The Pace precision and recall samples (SPEC §10 P2 step 2):
//   tsx scripts/pace-samples.ts --plan initial --out DIR [--seed N]
//   tsx scripts/pace-samples.ts --spec FILE --out DIR
//
// It only DRAWS: each draw is one OpenAlex request (10 credits, from the same daily budget as the backfill's, §5.1) and is written to
// `DIR/<name>.json` with the drawn papers' OpenAlex ids, DOIs, titles, abstracts and dates, plus the AI phrases each paper's own title
// and abstract names (a local check, a hint for the reader: OpenAlex stems words, so it may miss a form the search matched). Claude
// reads the papers and writes the judgments; this script judges nothing.
//
// `--plan initial` is the draw list of §10 P2 step 2, all from A's papers (the journals with `in_pace` true, §5.1's filters):
//   `alone-<phrase>`   up to 20 papers of 2015 to 2019 that match that phrase and no other of the in_pace phrases, for each of
//                      "neural network", "reinforcement learning", "generative model", "diffusion model" and "active learning"
//   `<field>-baseline` and `<field>-recent`: up to 30 matches of any in_pace phrase in each field, from 2015 to 2019 and from the
//                      newest 52 firm weeks of `content/state/pace-weekly.json`
//   `recall-baseline` and `recall-recent`: 50 papers the in_pace phrases did not match, from each period
// `--spec FILE` draws what a JSON list of specs names, for the follow-ups the step asks for (a phrase alone within a field and period,
// a narrower phrase, a second sample of a field and period). A spec is
//   { "name": "...", "period": "baseline" | "recent", "fields"?: ["biology"], "terms"?: "any" | "none",
//     "alone"?: "phrase" (that phrase and none of the other in_pace phrases), "include"?: [...], "exclude"?: [...],
//     "n": 20, "seed"?: N }
// where `terms` any is `include` = every in_pace phrase and none is `exclude` = every one; `include` and `exclude` name phrases directly
// (a candidate phrase that is not yet in `ai-terms.json` too). Exit 0 all drawn, 1 a draw failed (the ones before it are written), 2 usage.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";
import { CONFIG_DIR, loadConfig } from "../lib/config";
import { addDays } from "../lib/dates";
import { cachePaths } from "../lib/feeds/cache";
import { jsonText } from "../lib/json";
import { PACE_BASELINE } from "../lib/schema/metrics";
import { FIELDS, type FieldId } from "../lib/vocab";
import { createOpenAlexClient, paceQuery, readOpenAlexKey, sampleWorks, SEED_MAX, type SampleSpec, type SampledWork } from "./lib/openalex";

const PERIODS = ["baseline", "recent"] as const;
export type Period = (typeof PERIODS)[number];

export const DrawSpec = z.strictObject({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  period: z.enum(PERIODS),
  fields: z.array(z.enum(FIELDS)).min(1).optional(),
  terms: z.enum(["any", "none"]).optional(),
  alone: z.string().min(1).optional(),
  include: z.array(z.string().min(1)).optional(),
  exclude: z.array(z.string().min(1)).optional(),
  n: z.int().min(1).max(100),
  seed: z.int().min(0).max(SEED_MAX).optional(),
});
export type DrawSpec = z.infer<typeof DrawSpec>;

/** The five phrases whose seeded precision the step samples alone. */
export const AMBIGUOUS = ["neural network", "reinforcement learning", "generative model", "diffusion model", "active learning"] as const;

export const slug = (phrase: string): string => phrase.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** The newest 52 firm weeks of the stored state: the first Monday to the last Sunday. */
export function recentPeriod(weeks: readonly { week_start: string; provisional: boolean }[]): { from: string; to: string } {
  const firm = weeks.filter((w) => !w.provisional).map((w) => w.week_start).sort();
  if (firm.length < 52) throw new RangeError(`The state holds ${firm.length} firm weeks, fewer than 52`);
  return { from: firm[firm.length - 52]!, to: addDays(firm[firm.length - 1]! as never, 6) };
}

/** §10 P2 step 2's first draws; `seed` is the report's base seed and each draw takes the next number. */
export function initialPlan(fields: readonly FieldId[], seed: number): DrawSpec[] {
  const specs: Omit<DrawSpec, "seed">[] = [];
  for (const p of AMBIGUOUS) specs.push({ name: `alone-${slug(p)}`, period: "baseline", alone: p, n: 20 });
  for (const f of fields) for (const period of PERIODS) specs.push({ name: `${f}-${period}`, period, fields: [f], terms: "any", n: 30 });
  for (const period of PERIODS) specs.push({ name: `recall-${period}`, period, terms: "none", n: 50 });
  return specs.map((s, i) => ({ ...s, seed: seed + i }));
}

/** The phrases of `phrases` that `text` names: whole words, a plural `s`, a space or a hyphen between words. */
export function namedPhrases(text: string, phrases: readonly string[]): string[] {
  return phrases.filter((p) => {
    const body = p.split(/[ -]/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[ -]");
    return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?:s|es)?(?![\\p{L}\\p{N}])`, "iu").test(text);
  });
}

/** One draw as OpenAlex's sampler takes it. */
export function toSampleSpec(d: DrawSpec, terms: readonly string[], period: { from: string; to: string }, defaultSeed: number): SampleSpec {
  let include = d.include ?? [];
  let exclude = d.exclude ?? [];
  if (d.terms === "any") include = [...terms];
  if (d.terms === "none") exclude = [...terms];
  if (d.alone !== undefined) {
    include = [d.alone];
    exclude = terms.filter((t) => t.toLowerCase() !== d.alone!.toLowerCase());
  }
  return {
    from: period.from as never, to: period.to as never, scope: "leading", n: d.n, seed: d.seed ?? defaultSeed,
    ...(d.fields === undefined ? {} : { fields: d.fields }),
    ...(include.length > 0 ? { include } : {}), ...(exclude.length > 0 ? { exclude } : {}),
  };
}

export interface DrawnPaper extends SampledWork { names: string[] }

function usage(msg: string): number {
  process.stderr.write(`${msg}\nusage: pace-samples.ts (--plan initial | --spec FILE) --out DIR [--seed N]\n`);
  return 2;
}

export async function main(argv: string[], root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")): Promise<number> {
  let args;
  try {
    args = parseArgs({ args: argv, options: { plan: { type: "string" }, spec: { type: "string" }, out: { type: "string" }, seed: { type: "string" } }, strict: true });
  } catch (e) {
    return usage(e instanceof Error ? e.message : String(e));
  }
  const v = args.values;
  if ((v.plan === undefined) === (v.spec === undefined)) return usage("give --plan or --spec, not both");
  if (v.plan !== undefined && v.plan !== "initial") return usage(`unknown plan ${v.plan}`);
  if (v.out === undefined) return usage("--out DIR is required");
  const baseSeed = v.seed === undefined ? 20261203 : Number(v.seed);
  if (!Number.isInteger(baseSeed) || baseSeed < 0 || baseSeed > SEED_MAX - 100) return usage(`--seed is a whole number from 0 to ${SEED_MAX - 100}`);

  const config = loadConfig(path.join(root, CONFIG_DIR));
  const query = paceQuery(config.index);
  const state = JSON.parse(fs.readFileSync(path.join(root, "content", "state", "pace-weekly.json"), "utf8")) as { weeks: { week_start: string; provisional: boolean }[] };
  const periods: Record<Period, { from: string; to: string }> = { baseline: { ...PACE_BASELINE }, recent: recentPeriod(state.weeks) };

  let specs: DrawSpec[];
  try {
    specs = v.plan !== undefined
      ? initialPlan(FIELDS, baseSeed)
      : z.array(DrawSpec).parse(JSON.parse(fs.readFileSync(path.resolve(v.spec!), "utf8")));
  } catch (e) {
    return usage(`the spec is not valid: ${e instanceof Error ? e.message : String(e)}`);
  }

  const out = path.resolve(v.out);
  fs.mkdirSync(out, { recursive: true });
  const client = createOpenAlexClient({
    cacheDir: cachePaths(root).openalexDir, query, provisionalWeeks: config.run.pace.provisional_weeks, apiKey: readOpenAlexKey(),
  });
  process.stdout.write(`Periods: baseline ${periods.baseline.from} to ${periods.baseline.to}, recent ${periods.recent.from} to ${periods.recent.to}.\n`);
  process.stdout.write(`Phrases in use (${query.phrases.length}): ${query.phrases.join(", ")}\n`);
  const summary: unknown[] = [];
  let code = 0;
  for (const d of specs) {
    const spec = toSampleSpec(d, query.phrases, periods[d.period], baseSeed);
    try {
      const r = await sampleWorks(client, spec);
      const known = [...new Set([...query.phrases, ...(d.include ?? []), ...(d.alone === undefined ? [] : [d.alone])])];
      const works: DrawnPaper[] = r.works.map((w) => ({ ...w, names: namedPhrases(`${w.title ?? ""} ${w.abstract ?? ""}`, known) }));
      const file = path.join(out, `${d.name}.json`);
      fs.writeFileSync(file, jsonText({ name: d.name, spec, method: r.method, matched: r.matched, requests: r.requests, urls: r.urls, works }));
      summary.push({ name: d.name, drawn: works.length, requested: d.n, method: r.method, seed: spec.seed });
      process.stdout.write(`${d.name}: ${works.length} of ${d.n} (${r.method}, seed ${spec.seed})\n`);
    } catch (e) {
      process.stderr.write(`${d.name}: failed: ${e instanceof Error ? e.message : String(e)}\n`);
      code = 1;
      break;
    }
  }
  const s = client.stats();
  process.stdout.write(`OpenAlex: ${s.requests} requests, about ${s.credits} credits.\n`);
  fs.writeFileSync(path.join(out, `_summary-${path.basename(v.plan !== undefined ? "initial" : path.basename(v.spec!, ".json"))}.json`), jsonText({ base_seed: baseSeed, periods, draws: summary, requests: s.requests, credits: s.credits }));
  return code;
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`); process.exit(1); });
}
