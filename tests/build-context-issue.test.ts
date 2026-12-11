// scripts/build-context.ts with `--issue` (SPEC §8.5): the Saturday issue context written for a manual or dry run, and `readIssueContextInput()`, the reading the
// morning's issue stage shares with it. The day mode of the same script is tested in tests/context.test.ts; this file holds what `--issue` adds: the usage
// rule (a Saturday only), the default file `drafts/issue-context.json`, the window of briefs read (D minus 6 to D, oldest first, D's own file last), the
// lock rule for the issue's two files and the metrics' reason.
//
// The window's facts come from lib/issue-window.ts, lane B's function. Until it is built the module is replaced here by the same function with a fallback
// to the fixture builder's reading (`fixtures/src/issue-inputs.ts`); once the real function answers, the fallback is never taken and the mock changes nothing.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// The fallback is set after the imports below: a mock factory that imports the fixture builder itself would wait on the module it is replacing.
const fallback = vi.hoisted(() => ({ facts: null as null | ((world: unknown, date: string) => unknown) }));
vi.mock("../lib/issue-window", async (importOriginal) => {
  const real = await importOriginal<typeof import("../lib/issue-window")>();
  return {
    ...real,
    issueWindowFacts: (world: Parameters<typeof real.issueWindowFacts>[0], date: string) => {
      try {
        return real.issueWindowFacts(world, date);
      } catch (e) {
        if (e instanceof Error && e.message === "R3: not built" && fallback.facts !== null) return fallback.facts(world, date);
        throw e;
      }
    },
  };
});

import { buildIssueContext, type IssueContextInput } from "../lib/context";
import { loadConfig } from "../lib/config";
import { addDays, at } from "../lib/dates";
import { compareFindingIds } from "../lib/ids";
import { Brief } from "../lib/schema/brief";
import { IssueContext } from "../lib/schema/context";
import { Finding } from "../lib/schema/finding";
import { Issue } from "../lib/schema/issue";
import { LearnPiece } from "../lib/schema/learn";
import { MetricsFile } from "../lib/schema/metrics";
import { CorrectionsFile } from "../lib/schema/misc";
import { main as buildContextCli, readIssueContextInput } from "../scripts/build-context";
import { issueFactsFromWorld } from "../fixtures/src/issue-inputs";
import { clone, type Json } from "./helpers/stored-world";

fallback.facts = issueFactsFromWorld as (world: unknown, date: string) => unknown;

const REPO = path.resolve(__dirname, "..");
const D = "2026-10-31"; // a Saturday of the busy sample: it holds a stored issue, day files for the whole window and metrics/D.json
const FILE = "drafts/issue-context.json";
const USAGE = "Usage: tsx scripts/build-context.ts --date YYYY-MM-DD [--issue] [--deadline HH:MM] [--out FILE]\n";
const ZH_REFUSED = "--zh builds the Chinese pass's context, which this version does not have: the Chinese pass is P6's (SPEC §8.5, §10 P6).\n";
const seam = { windowFacts: issueFactsFromWorld };

describe("scripts/build-context.ts --issue (SPEC §8.5)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  /** A run's folder: config/ as it is and the busy sample as content/. An issue's context reads no pack. */
  function world(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ut-issue-context-cli-"));
    dirs.push(root);
    fs.cpSync(path.join(REPO, "config"), path.join(root, "config"), { recursive: true });
    fs.cpSync(path.join(REPO, "fixtures", "site-content"), path.join(root, "content"), { recursive: true });
    return root;
  }
  const at$ = (root: string, ...rel: string[]): string => path.join(root, ...rel);
  const json = (file: string): Json => JSON.parse(fs.readFileSync(file, "utf8")) as Json;
  const put = (file: string, value: unknown): void => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  };
  const NOW = at(D, "03:20") + 5_000;

  /** Runs `main()` with `argv` and the folder; the text written to each stream and the exit code. */
  async function cli(root: string, argv: string[], now = NOW): Promise<{ code: number; out: string; err: string }> {
    const out: string[] = [];
    const err: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation(((s: string | Uint8Array) => (out.push(String(s)), true)) as typeof process.stdout.write);
    vi.spyOn(process.stderr, "write").mockImplementation(((s: string | Uint8Array) => (err.push(String(s)), true)) as typeof process.stderr.write);
    try {
      const code = await buildContextCli(argv, { now: () => now, root });
      return { code, out: out.join(""), err: err.join("") };
    } finally {
      vi.restoreAllMocks();
    }
  }

  /** The inputs of the issue context read from the folder's files with the schemas alone (no reader of lib/run-inputs.ts or lib/stored-records.ts). */
  function inputsOf(root: string, over: Partial<IssueContextInput> = {}): IssueContextInput {
    const content = at$(root, "content");
    const names = (dir: string): string[] => (fs.existsSync(at$(content, dir)) ? fs.readdirSync(at$(content, dir)).filter((n) => n.endsWith(".json")).sort() : []);
    const window = Array.from({ length: 7 }, (_, k) => addDays(D, k - 6));
    return {
      date: D,
      builtAt: NOW,
      deadline: at(D, "03:45"),
      config: loadConfig(at$(root, "config")),
      findings: names("findings").map((n) => Finding.parse(json(at$(content, "findings", n)))).sort((a, b) => compareFindingIds(a.id, b.id)),
      corrections: CorrectionsFile.parse(json(at$(content, "corrections.json"))).corrections,
      briefs: window.filter((d) => fs.existsSync(at$(content, "briefs", `${d}.json`))).map((d) => Brief.parse(json(at$(content, "briefs", `${d}.json`)))),
      issues: names("issues").map((n) => Issue.parse(json(at$(content, "issues", n)))),
      learn: names("learn").map((n) => LearnPiece.parse(json(at$(content, "learn", n)))),
      metrics: MetricsFile.parse(json(at$(content, "metrics", `${D}.json`))),
      ...over,
    };
  }

  it("writes drafts/issue-context.json: the file parses with IssueContext and is the context of the files in the folder, byte for byte", async () => {
    const root = world();
    const r = await cli(root, ["--date", D, "--issue", "--deadline", "03:45"]);
    expect(r).toEqual({ code: 0, out: expect.stringMatching(/^Wrote drafts\/issue-context\.json \(\d+ bytes\)\.\n$/), err: "" });
    const text = fs.readFileSync(at$(root, FILE), "utf8");
    expect(r.out).toBe(`Wrote ${FILE} (${Buffer.byteLength(text)} bytes).\n`);
    const parsed = IssueContext.parse(JSON.parse(text));
    const expected = buildIssueContext(inputsOf(root), undefined, seam);
    expect(text).toBe(expected.text);
    expect(parsed).toEqual(expected.context);
    // The parts that a wrong read would change.
    expect(parsed.date).toBe(D);
    expect(parsed.built_at).toBe("2026-10-31T03:20:05+08:00");
    expect(parsed.deadline).toBe("2026-10-31T03:45:00+08:00");
    expect(parsed.covers).toEqual({ from: "2026-10-25", to: D });
    expect(parsed.findings.length).toBeGreaterThan(0);
    expect(parsed.trend.metrics_file).toBe(`metrics/${D}.json`);
    expect(parsed.trend.status).toBe("ok");
    expect(parsed.trend.sentence).toBe(MetricsFile.parse(json(at$(root, "content", "metrics", `${D}.json`))).pace.sentence.en);
    expect(parsed.learn.stored.length).toBeGreaterThan(0);
    // The day context's keys are not there.
    expect(parsed).not.toHaveProperty("pack");
    expect(parsed).not.toHaveProperty("open_claims");
    expect(parsed).not.toHaveProperty("week");
    // Nothing else is written: drafts/ holds the one file, and the folder is as it was.
    expect(fs.readdirSync(at$(root, "drafts"))).toEqual(["issue-context.json"]);
    expect(fs.readdirSync(at$(root)).sort()).toEqual(["config", "content", "drafts"]);
  });

  it("is the same file the day mode would not touch: drafts/context.json is neither written nor needed, and no pack is read", async () => {
    const root = world();
    expect(fs.existsSync(at$(root, "packs"))).toBe(false);
    expect((await cli(root, ["--date", D, "--issue", "--deadline", "03:45"])).code).toBe(0);
    expect(fs.existsSync(at$(root, "drafts", "context.json"))).toBe(false);
    // Without --issue the same Saturday asks for the day's pack, which this folder does not have.
    const day = await cli(root, ["--date", D, "--deadline", "03:45"]);
    expect(day.code).toBe(1);
    expect(day.err).toBe(`build-context: packs/${D}.json is missing: run npm run collect -- --date ${D} first.\n`);
  });

  it("--deadline is HH:MM Taipei on D; without it the deadline is the clock plus 30 minutes, with the seconds kept", async () => {
    const root = world();
    for (const [flag, want] of [["03:45", "2026-10-31T03:45:00+08:00"], ["04:10", "2026-10-31T04:10:00+08:00"], ["23:59", "2026-10-31T23:59:00+08:00"]] as const) {
      expect((await cli(root, ["--date", D, "--issue", "--deadline", flag])).code, flag).toBe(0);
      expect(IssueContext.parse(json(at$(root, FILE))).deadline, flag).toBe(want);
    }
    expect((await cli(root, ["--date", D, "--issue"], NOW)).code).toBe(0);
    const built = IssueContext.parse(json(at$(root, FILE)));
    expect(built.built_at).toBe("2026-10-31T03:20:05+08:00");
    expect(built.deadline).toBe("2026-10-31T03:50:05+08:00");
    // The clock is read once: another time of day gives the same file but for the two times.
    const a = fs.readFileSync(at$(root, FILE), "utf8");
    expect((await cli(root, ["--date", D, "--issue"], at(D, "01:00"))).code).toBe(0);
    const b = fs.readFileSync(at$(root, FILE), "utf8");
    const strip = (s: string): string => s.replace(/"built_at": "[^"]+"/, "").replace(/"deadline": "[^"]+"/, "");
    expect(strip(b)).toBe(strip(a));
  });

  it("a build that is not before its deadline is exit 1 with the reason, and nothing is written", async () => {
    const root = world();
    for (const flag of ["03:20", "03:00", "00:00"]) {
      const r = await cli(root, ["--date", D, "--issue", "--deadline", flag], at(D, "03:20"));
      expect(r, flag).toEqual({ code: 1, out: "", err: "build-context: The issue context must be built before its deadline.\n" });
    }
    expect(fs.existsSync(at$(root, "drafts"))).toBe(false);
    // One minute before the deadline is fine.
    expect((await cli(root, ["--date", D, "--issue", "--deadline", "03:21"], at(D, "03:20"))).code).toBe(0);
  });

  it("--out names the file: relative to the folder, nested folders are made, an absolute path inside it is printed relative, and drafts/ is not made then", async () => {
    const root = world();
    const nested = await cli(root, ["--date", D, "--issue", "--deadline", "03:45", "--out", "deep/er/issue.json"]);
    expect(nested.code).toBe(0);
    expect(nested.out).toMatch(/^Wrote deep\/er\/issue\.json \(\d+ bytes\)\.\n$/);
    const text = fs.readFileSync(at$(root, "deep", "er", "issue.json"), "utf8");
    expect(text).toBe(buildIssueContext(inputsOf(root), undefined, seam).text);
    expect(fs.existsSync(at$(root, "drafts"))).toBe(false);
    const abs = await cli(root, ["--date", D, "--issue", "--deadline", "03:45", "--out", at$(root, "abs.json")]);
    expect(abs.out).toBe(`Wrote abs.json (${Buffer.byteLength(text)} bytes).\n`);
    expect(fs.readFileSync(at$(root, "abs.json"), "utf8")).toBe(text);
    fs.writeFileSync(at$(root, "abs.json"), "old");
    expect((await cli(root, ["--date", D, "--issue", "--deadline", "03:45", "--out", "abs.json"])).code).toBe(0);
    expect(fs.readFileSync(at$(root, "abs.json"), "utf8")).toBe(text);
    expect((await cli(root, ["--date", D, "--issue", "--deadline", "03:45"])).out).toMatch(/^Wrote drafts\/issue-context\.json /);
    expect(fs.readFileSync(at$(root, FILE), "utf8")).toBe(text);
  });

  it("--issue is for a Saturday: any other date is a usage error (exit 2) with the usage line, and nothing is written", async () => {
    const root = world();
    for (let k = 1; k <= 6; k++) {
      const date = addDays(D, k); // Sunday to Friday
      expect(await cli(root, ["--date", date, "--issue", "--deadline", "03:45"]), date).toEqual({ code: 2, out: "", err: USAGE });
    }
    expect(await cli(root, ["--issue"])).toEqual({ code: 2, out: "", err: USAGE });
    expect(await cli(root, ["--date", "nope", "--issue"])).toEqual({ code: 2, out: "", err: USAGE });
    expect(await cli(root, ["--date", D, "--issue", "--deadline", "24:00"])).toEqual({ code: 2, out: "", err: USAGE });
    expect(await cli(root, ["--date", D, "--issue", "--out", ""])).toEqual({ code: 2, out: "", err: USAGE });
    expect(await cli(root, ["--date", D, "--issue", "extra"])).toEqual({ code: 2, out: "", err: USAGE });
    expect(fs.readdirSync(at$(root)).sort()).toEqual(["config", "content"]);
    // The day mode takes the same weekday: --issue is the only difference.
    const wednesday = await cli(root, ["--date", "2026-10-28", "--deadline", "03:45"]);
    expect(wednesday.code).toBe(1);
    expect(wednesday.err).toBe("build-context: packs/2026-10-28.json is missing: run npm run collect -- --date 2026-10-28 first.\n");
    // A Saturday is valid, with the edges of the deadline.
    for (const hhmm of ["00:00", "09:59", "23:59"]) expect((await cli(root, ["--date", D, "--issue", "--deadline", hhmm], at(D, "00:00") - 1)).code, hhmm).toBe(0);
  });

  it("--zh is refused first, before the Saturday rule, with --issue or without", async () => {
    const root = world();
    for (const argv of [["--zh", "--issue", "--date", D], ["--date", D, "--issue", "--zh"], ["--issue", "--zh"], ["--zh", "--issue", "--date", "2026-10-28"]]) {
      expect(await cli(root, argv), argv.join(" ")).toEqual({ code: 2, out: "", err: `${ZH_REFUSED}${USAGE}` });
    }
    expect(fs.readdirSync(at$(root)).sort()).toEqual(["config", "content"]);
  });

  it("the metrics are metrics/D.json, committed else staged in cache/staged/D; neither is exit 1 naming where it looked, and a file of another date is not D's", async () => {
    const reasonOf = async (setup: (root: string) => void): Promise<string> => {
      const root = world();
      setup(root);
      const r = await cli(root, ["--date", D, "--issue", "--deadline", "03:45"]);
      expect(r.code).toBe(1);
      expect(r.out).toBe("");
      expect(fs.existsSync(at$(root, "drafts"))).toBe(false);
      expect(r.err.startsWith("build-context: ")).toBe(true);
      expect(r.err.endsWith("\n")).toBe(true);
      return r.err.slice("build-context: ".length, -1);
    };
    const want = `metrics/${D}.json is neither committed nor staged in cache/staged/${D}.`;
    expect(await reasonOf((root) => fs.rmSync(at$(root, "content", "metrics", `${D}.json`)))).toBe(want);
    expect(await reasonOf((root) => fs.writeFileSync(at$(root, "content", "metrics", `${D}.json`), "{}"))).toBe(want);
    expect(await reasonOf((root) => put(at$(root, "content", "metrics", `${D}.json`), { ...json(at$(root, "content", "metrics", `${D}.json`)), date: "2026-10-30" }))).toBe(want);
    // Only staged: the same context; both: the committed file wins.
    const root = world();
    const committed = at$(root, "content", "metrics", `${D}.json`);
    const metrics = json(committed);
    const before = buildIssueContext(inputsOf(root), undefined, seam).text;
    const staged = at$(root, "cache", "staged", D, "metrics", `${D}.json`);
    fs.mkdirSync(path.dirname(staged), { recursive: true });
    fs.renameSync(committed, staged);
    expect((await cli(root, ["--date", D, "--issue", "--deadline", "03:45"])).code).toBe(0);
    expect(fs.readFileSync(at$(root, FILE), "utf8")).toBe(before);
    const other = clone(metrics) as Json & { pace: { sentence: { en: string } } };
    other.pace.sentence.en = "A staged sentence that the committed file outranks.";
    put(staged, other);
    put(committed, metrics);
    expect((await cli(root, ["--date", D, "--issue", "--deadline", "03:45"])).code).toBe(0);
    expect(IssueContext.parse(json(at$(root, FILE))).trend.sentence).toBe(MetricsFile.parse(metrics).pace.sentence.en);
    fs.rmSync(committed);
    expect((await cli(root, ["--date", D, "--issue", "--deadline", "03:45"])).code).toBe(0);
    expect(IssueContext.parse(json(at$(root, FILE))).trend.sentence).toBe("A staged sentence that the committed file outranks.");
  });

  it("a config that does not load is exit 1 with one line of at most 300 characters that holds none of the file's text", async () => {
    const root = world();
    fs.writeFileSync(at$(root, "config", "run.json"), "{ SECRET-LOOKING TEXT");
    const r = await cli(root, ["--date", D, "--issue", "--deadline", "03:45"]);
    expect(r.code).toBe(1);
    expect(r.out).toBe("");
    expect(r.err).not.toContain("SECRET");
    expect(r.err.startsWith("build-context: ")).toBe(true);
    expect(r.err.slice(0, -1)).not.toContain("\n");
    expect(r.err.length).toBeLessThanOrEqual("build-context: ".length + 301);
    expect(fs.existsSync(at$(root, "drafts"))).toBe(false);
  });

  it("readIssueContextInput(): the briefs and day files dated D minus 6 to D, oldest first with D's own last, and every stored issue, Learn piece and finding", () => {
    const root = world();
    const input = readIssueContextInput({ root, date: D, builtAt: NOW, deadline: at(D, "03:45") });
    expect(input.date).toBe(D);
    expect(input.builtAt).toBe(NOW);
    expect(input.deadline).toBe(at(D, "03:45"));
    expect(input.briefs.map((b) => b.date)).toEqual(Array.from({ length: 7 }, (_, k) => addDays(D, k - 6)));
    expect(input.briefs.at(-1)!.date).toBe(D);
    expect(input.issues.map((i) => i.id).sort()).toEqual(fs.readdirSync(at$(root, "content", "issues")).map((n) => n.replace(/\.json$/, "")).sort());
    expect(input.learn.map((p) => p.id).sort()).toEqual(fs.readdirSync(at$(root, "content", "learn")).map((n) => n.replace(/\.json$/, "")).sort());
    expect(input.findings.map((f) => f.id)).toEqual(inputsOf(root).findings.map((f) => f.id));
    expect(input.metrics).toEqual(MetricsFile.parse(json(at$(root, "content", "metrics", `${D}.json`))));
    expect(input.corrections).toEqual(inputsOf(root).corrections);
    // The briefs just outside the window are not read.
    expect(input.briefs.map((b) => b.date)).not.toContain(addDays(D, -7));
    // The config is the folder's, not the repository's.
    put(at$(root, "config", "run.json"), { ...json(at$(root, "config", "run.json")), task_name: "A task of this folder" });
    expect(readIssueContextInput({ root, date: D, builtAt: NOW, deadline: at(D, "03:45") }).config.run.task_name).toBe("A task of this folder");
  });

  it("a brief of the window that cannot be read is left out and logged; one outside the window is not read at all; D's own missing file is simply absent", async () => {
    const root = world();
    fs.writeFileSync(at$(root, "content", "briefs", "2026-10-28.json"), "{ broken");
    fs.writeFileSync(at$(root, "content", "briefs", `${addDays(D, -7)}.json`), "{ broken");
    const lines: string[] = [];
    const input = readIssueContextInput({ root, date: D, builtAt: NOW, deadline: at(D, "03:45"), log: (l) => lines.push(l) });
    expect(lines).toEqual(["run-inputs: left out briefs/2026-10-28.json (not JSON)"]);
    expect(input.briefs.map((b) => b.date)).toEqual(["2026-10-25", "2026-10-26", "2026-10-27", "2026-10-29", "2026-10-30", "2026-10-31"]);
    const r = await cli(root, ["--date", D, "--issue", "--deadline", "03:45"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("run-inputs: left out briefs/2026-10-28.json (not JSON)\n");
    expect(r.err).not.toContain(addDays(D, -7));
    expect(IssueContext.parse(json(at$(root, FILE))).covers).toEqual({ from: "2026-10-25", to: D });
    // D's own day file is absent (the morning builds the context before it is filed, or a rerun without one): the window is the six days.
    fs.rmSync(at$(root, "content", "briefs", `${D}.json`));
    const without = readIssueContextInput({ root, date: D, builtAt: NOW, deadline: at(D, "03:45") });
    expect(without.briefs.map((b) => b.date)).toEqual(["2026-10-25", "2026-10-26", "2026-10-27", "2026-10-29", "2026-10-30"]);
    expect((await cli(root, ["--date", D, "--issue", "--deadline", "03:45"])).code).toBe(0);
  });

  it("a finding that cannot be read is left out and logged on standard error; the context is still written and shows no such finding", async () => {
    const root = world();
    const shown = IssueContext.parse(JSON.parse(buildIssueContext(inputsOf(root), undefined, seam).text)).findings.map((f) => f.id);
    expect(shown.length).toBeGreaterThan(0);
    const victim = shown[0]!;
    fs.writeFileSync(at$(root, "content", "findings", `${victim}.json`), "{ broken");
    const r = await cli(root, ["--date", D, "--issue", "--deadline", "03:45"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(`run-inputs: left out findings/${victim}.json (not JSON)\n`);
    // The window's facts still name the finding the files showed: the context says so on the notes channel and leaves it out.
    expect(r.err).toContain(`CONTEXT_ISSUE_UNKNOWN the week shows ${victim}, which is not stored: it is not in the issue's findings\n`);
    expect(IssueContext.parse(json(at$(root, FILE))).findings.map((f) => f.id)).not.toContain(victim);
  });

  it("the stored corrections are read: a missing corrections.json is none, and a stored issue or Learn piece that does not parse is left out and logged", async () => {
    const root = world();
    expect(readIssueContextInput({ root, date: D, builtAt: NOW, deadline: at(D, "03:45") }).corrections.length).toBeGreaterThan(0);
    fs.rmSync(at$(root, "content", "corrections.json"));
    expect(readIssueContextInput({ root, date: D, builtAt: NOW, deadline: at(D, "03:45") }).corrections).toEqual([]);
    const learnFile = fs.readdirSync(at$(root, "content", "learn"))[0]!;
    fs.writeFileSync(at$(root, "content", "learn", learnFile), "{ broken");
    const lines: string[] = [];
    const input = readIssueContextInput({ root, date: D, builtAt: NOW, deadline: at(D, "03:45"), log: (l) => lines.push(l) });
    expect(input.learn.map((p) => `${p.id}.json`)).not.toContain(learnFile);
    expect(lines.some((l) => l.includes(`learn/${learnFile}`))).toBe(true);
    expect((await cli(root, ["--date", D, "--issue", "--deadline", "03:45"])).code).toBe(0);
  });

  it("a live run holding logs/.lock keeps the issue's two files: drafts/issue-context.json and logs/D.issue-context.json are not rewritten, another --out is, and the day context's files are not the issue's", async () => {
    const root = world();
    const lock = at$(root, "logs", ".lock");
    const now = at(D, "03:20");
    const mine = at$(root, FILE);
    fs.mkdirSync(path.dirname(mine), { recursive: true });
    fs.writeFileSync(mine, "the agent's file");
    put(lock, { pid: process.pid, started: new Date(at(D, "03:10")).toISOString() });
    const lockBytes = fs.readFileSync(lock, "utf8");
    const refused = (what: string) => ({ code: 1, out: "", err: `build-context: a run holds logs/.lock (started 03:10) and ${what} is its input, so nothing was written; use --out for another file.\n` });
    for (const argv of [
      ["--date", D, "--issue", "--deadline", "03:45"], ["--date", D, "--issue", "--out", FILE], ["--date", D, "--issue", "--out", "./drafts/../drafts/issue-context.json"],
      ["--date", D, "--issue", "--out", mine],
    ]) expect(await cli(root, argv, now), argv.join(" ")).toEqual(refused(FILE));
    expect(fs.readFileSync(mine, "utf8")).toBe("the agent's file");
    expect(await cli(root, ["--date", D, "--issue", "--out", `logs/${D}.issue-context.json`], now)).toEqual(refused(`logs/${D}.issue-context.json`));
    expect(fs.existsSync(at$(root, "logs", `${D}.issue-context.json`))).toBe(false);
    // The copy of another date is not that run's, the day context's files are not read by an issue pass, and any other file is free.
    expect((await cli(root, ["--date", D, "--issue", "--out", "logs/2026-10-24.issue-context.json"], now)).code).toBe(0);
    expect((await cli(root, ["--date", D, "--issue", "--out", "drafts/context.json"], now)).code).toBe(0);
    expect((await cli(root, ["--date", D, "--issue", "--deadline", "03:45", "--out", "mine.json"], now)).code).toBe(0);
    expect(fs.readFileSync(at$(root, "mine.json"), "utf8")).toBe(buildIssueContext(inputsOf(root, { builtAt: now }), undefined, seam).text);
    expect(fs.readFileSync(lock, "utf8")).toBe(lockBytes);
    // A lock that is not a live run's does not stop it: a gone process, two hours old, no file.
    const deadPid = Number(spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout);
    const iso = (ms: number): string => new Date(ms).toISOString();
    const stale: [string, () => void][] = [
      ["a gone process", () => put(lock, { pid: deadPid, started: iso(at(D, "03:10")) })],
      ["two hours old", () => put(lock, { pid: process.pid, started: iso(now - 2 * 3_600_000) })],
      ["not JSON", () => fs.writeFileSync(lock, "{ broken")],
      ["no file", () => fs.rmSync(lock)],
    ];
    for (const [name, make] of stale) {
      make();
      fs.rmSync(mine);
      expect(await cli(root, ["--date", D, "--issue", "--deadline", "03:45"], now), name).toMatchObject({ code: 0, err: "" });
      expect(fs.readFileSync(mine, "utf8"), name).toBe(buildIssueContext(inputsOf(root, { builtAt: now }), undefined, seam).text);
    }
  });

  it("the day mode's own files stay protected as before when --issue is not given, and the issue's files are free then", async () => {
    const root = world();
    fs.mkdirSync(at$(root, "packs"));
    fs.copyFileSync(path.join(REPO, "fixtures", "packs", "day.json"), at$(root, "packs", `${D}.json`));
    put(at$(root, "logs", ".lock"), { pid: process.pid, started: new Date(at(D, "03:10")).toISOString() });
    const day = await cli(root, ["--date", D, "--deadline", "03:45"], at(D, "03:20"));
    expect(day).toEqual({ code: 1, out: "", err: "build-context: a run holds logs/.lock (started 03:10) and drafts/context.json is its input, so nothing was written; use --out for another file.\n" });
    // The issue's file is not the day pass's input: the lock does not refuse it, so the build goes on to read the pack (which is another day's here) and fails on that.
    const free = await cli(root, ["--date", D, "--out", FILE, "--deadline", "03:45"], at(D, "03:20"));
    expect(free).toEqual({ code: 1, out: "", err: `build-context: The pack is for ${json(path.join(REPO, "fixtures", "packs", "day.json")).date as string}, not ${D}.\n` });
  });

  it("importing the module still runs nothing", async () => {
    vi.resetModules();
    const err = vi.spyOn(process.stderr, "write").mockImplementation((() => true) as typeof process.stderr.write);
    const exitCode = process.exitCode;
    await import("../scripts/build-context");
    expect(err).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(exitCode);
  });

  it("works as a script: the usage errors are exit 2 with the usage line, and a build that is not before its deadline is exit 1, with nothing on standard output", () => {
    const root = world();
    const tsx = path.join(REPO, "node_modules", "tsx", "dist", "cli.mjs");
    const run = (args: string[]) => spawnSync(process.execPath, [tsx, path.join(REPO, "scripts", "build-context.ts"), ...args], { cwd: root, encoding: "utf8", timeout: 120_000 });
    const wed = run(["--date", "2026-10-28", "--issue"]);
    expect(wed.status).toBe(2);
    expect(wed.stdout).toBe("");
    expect(wed.stderr).toBe(USAGE);
    const zh = run(["--zh", "--issue", "--date", D]);
    expect(zh.status).toBe(2);
    expect(zh.stdout).toBe("");
    expect(zh.stderr).toBe(`${ZH_REFUSED}${USAGE}`);
    // The script reads the real clock, and D is a Saturday in the past of every run of this test, so its deadline has gone: nothing is written.
    const late = run(["--date", D, "--issue", "--deadline", "04:10"]);
    expect(late.status).toBe(1);
    expect(late.stdout).toBe("");
    expect(late.stderr).toBe("build-context: The issue context must be built before its deadline.\n");
    expect(fs.existsSync(at$(root, "drafts"))).toBe(false);
  }, 180_000);
});
