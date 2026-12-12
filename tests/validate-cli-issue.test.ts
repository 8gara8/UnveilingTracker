// The validator's issue form, `tsx scripts/validate.ts drafts/D.issue.json --issue [--context F] [--evidence F] [--json]` (SPEC §8.6): its defaults (the run's
// `logs/D.issue-context.json` and `logs/D.issue-evidence.json`, from the date in the file name, else the draft's own), the flags it shares with the English form,
// the refusal of the agent's own copy of the context (`drafts/issue-context.json`), the stored records and the whole stored world it hands `validateIssueDraft()`,
// the exit codes (0 valid, 1 invalid, 2 usage or an input the run cannot use), and `readStoredWorld()`, the strict reader of the world. The usage errors of the
// four forms and the usage text are in tests/validate-cli.test.ts; the rules themselves are in tests/validate-issue.test.ts.
//
// New for this project; the cases follow tests/validate-cli.test.ts's `cli()` helper and temporary roots.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compareFindingIds } from "@/lib/ids";
import { Evidence } from "@/lib/schema/misc";
import { IssueContext } from "@/lib/schema/context";
import { validateIssueDraft, type IssueDraftInputs } from "@/lib/validate-issue";
import { InputError, USAGE, main, readStoredWorld, type Io } from "@/scripts/validate";
import { SATURDAY, issueContextOf, issueEvidenceOf, saturdayWorld, validIssueDraft, writeContentWithoutIssue } from "./helpers/issue-draft";
import { applyWorldOfFolder } from "./helpers/issue-world";
import { removeTempDirs, tempDir, writeJson, writeRaw } from "./helpers/stored-world";

// The real engine, wrapped so a case can see what the command gave it.
vi.mock("@/lib/validate-issue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/validate-issue")>();
  return { ...actual, validateIssueDraft: vi.fn(actual.validateIssueDraft) };
});

// A case that validates a draft loads the config and runs every rule, which takes seconds on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

const ROOT = path.join(__dirname, "..");
const EM_DASH = String.fromCharCode(0x2014);
const issueSpy = vi.mocked(validateIssueDraft);
const REAL_ISSUE = issueSpy.getMockImplementation()!;

beforeEach(() => {
  vi.stubEnv("UT_CONTENT_DIR", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  issueSpy.mockReset().mockImplementation(REAL_ISSUE);
});
afterAll(() => {
  removeTempDirs();
});

interface Ran {
  code: number;
  out: string[];
  err: string[];
}

/** Runs the command in this process; it never prints an em dash of its own. */
function cli(argv: string[], root: string): Ran {
  const out: string[] = [];
  const err: string[] = [];
  const io: Io = { out: (s) => out.push(s), err: (s) => err.push(s), root };
  const code = main(argv, io);
  expect([...out, ...err].join("\n")).not.toContain(EM_DASH);
  return { code, out, err };
}

interface Finding4 {
  code: string;
  path: string;
  message: string;
  severity: string;
}
const found = (r: Ran): Finding4[] => {
  expect(r.out).toHaveLength(1);
  return JSON.parse(r.out[0]!) as Finding4[];
};

const DRAFT = `drafts/${SATURDAY}.issue.json`;
const CONTEXT = `logs/${SATURDAY}.issue-context.json`;
const EVIDENCE = `logs/${SATURDAY}.issue-evidence.json`;

/**
 * A temporary root laid out as a Saturday morning is when the filing is done and the issue is not: `config/` (a link), `content/` (the busy sample with no issue of
 * 2026-10-31), the agent's valid draft, and the run's context and evidence under `logs/`.
 */
function makeIssueRun(): { root: string } {
  const root = tempDir("vcli-issue");
  fs.symlinkSync(path.join(ROOT, "config"), path.join(root, "config"), "dir");
  const undone = writeContentWithoutIssue(path.join(root, "content"));
  const context = issueContextOf(undone, SATURDAY);
  const w = saturdayWorld();
  writeJson(root, DRAFT, validIssueDraft(w));
  writeJson(root, CONTEXT, context);
  writeJson(root, EVIDENCE, issueEvidenceOf(w, context));
  return { root };
}

const readJ = (root: string, rel: string): any => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));

/** The inputs of the last `validateIssueDraft()` call. */
const issueCall = (): IssueDraftInputs => {
  const call = issueSpy.mock.calls.at(-1);
  expect(call).toBeDefined();
  return call![1];
};

describe("the issue form: a valid draft, its defaults and its flags (SPEC §8.6)", () => {
  it("I1: a valid draft with the run's own files exits 0, in text and in --json", () => {
    const { root } = makeIssueRun();
    expect(cli([DRAFT, "--issue"], root)).toEqual({ code: 0, out: [`${DRAFT}: 0 errors, 0 warnings.`], err: [] });
    expect(cli([DRAFT, "--issue", "--json"], root)).toEqual({ code: 0, out: ["[]"], err: [] });
  });

  it("I2: the inputs default to logs/D.issue-context.json and logs/D.issue-evidence.json of the file name's date, and the engine is told that date", () => {
    const { root } = makeIssueRun();
    expect(cli([DRAFT, "--issue", "--json"], root).code).toBe(0);
    const call = issueCall();
    expect(call.context).toEqual(IssueContext.parse(readJ(root, CONTEXT)));
    expect(call.evidence).toEqual(Evidence.parse(readJ(root, EVIDENCE)));
    expect(call.fileDate).toBe(SATURDAY);
    // The metrics file is not an input of this form: the context carries the figures a draft may quote.
    expect(call.metrics).toBeUndefined();
    expect(call.config.run.schedule.publish_until).toBeDefined();
  });

  it("I3: --context and --evidence name other files, and then the defaults are not read", () => {
    const { root } = makeIssueRun();
    fs.mkdirSync(path.join(root, "elsewhere"));
    fs.renameSync(path.join(root, CONTEXT), path.join(root, "elsewhere", "c.json"));
    fs.renameSync(path.join(root, EVIDENCE), path.join(root, "elsewhere", "e.json"));
    expect(cli([DRAFT, "--issue", "--context", "elsewhere/c.json", "--evidence", "elsewhere/e.json", "--json"], root)).toEqual({ code: 0, out: ["[]"], err: [] });
    expect(issueCall().context.date).toBe(SATURDAY);
    // Only one of the two given: the other still defaults, and is missing here.
    expect(cli([DRAFT, "--issue", "--context", "elsewhere/c.json"], root)).toEqual({ code: 2, out: [], err: [`--evidence: ${EVIDENCE} was not found.`] });
  });

  it("I4: a draft file with no date in its name takes the draft's own date for the defaults, and the engine is told no file date", () => {
    const { root } = makeIssueRun();
    fs.copyFileSync(path.join(root, DRAFT), path.join(root, "drafts", "week.json"));
    expect(cli(["drafts/week.json", "--issue", "--json"], root)).toEqual({ code: 0, out: ["[]"], err: [] });
    expect(issueCall().fileDate).toBeNull();
    // A draft that names no real date, in a file that names none, cannot say which run's files to read.
    writeJson(root, "drafts/odd.json", { ...readJ(root, DRAFT), date: "2026-02-30" });
    const r = cli(["drafts/odd.json", "--issue"], root);
    expect(r.code).toBe(2);
    expect(r.err).toEqual([`Cannot tell the issue date of drafts/odd.json: name the file YYYY-MM-DD.issue.json, or give every input flag.\n${USAGE}`]);
    // With both inputs given, no date is needed.
    expect(cli(["drafts/odd.json", "--issue", "--context", CONTEXT, "--evidence", EVIDENCE, "--json"], root).code).toBe(1);
  });

  it("I5: a file named for a date reads that date's logs whatever the draft's own date is", () => {
    const { root } = makeIssueRun();
    const other = "2026-10-24";
    fs.copyFileSync(path.join(root, DRAFT), path.join(root, "drafts", `${other}.issue.json`));
    // The logs of 2026-10-24 are not there.
    expect(cli([`drafts/${other}.issue.json`, "--issue"], root)).toEqual({ code: 2, out: [], err: [`--context: logs/${other}.issue-context.json was not found.`] });
    fs.copyFileSync(path.join(root, CONTEXT), path.join(root, "logs", `${other}.issue-context.json`));
    fs.copyFileSync(path.join(root, EVIDENCE), path.join(root, "logs", `${other}.issue-evidence.json`));
    const r = cli([`drafts/${other}.issue.json`, "--issue", "--json"], root);
    expect(r.code).toBe(1);
    expect(found(r).map((i) => i.code)).toContain("DATE_MISMATCH");
    expect(issueCall().fileDate).toBe(other);
  });
});

describe("the issue form: an input the run cannot use is exit 2 with the message alone", () => {
  it("I6: a missing draft, context or evidence names the file or the flag, and a file of the wrong kind says what it is not", () => {
    const { root } = makeIssueRun();
    const validContext = fs.readFileSync(path.join(root, CONTEXT), "utf8");
    const validEvidence = fs.readFileSync(path.join(root, EVIDENCE), "utf8");
    expect(cli(["drafts/none.issue.json", "--issue"], root)).toEqual({ code: 2, out: [], err: ["Cannot read drafts/none.issue.json: it was not found."] });
    fs.rmSync(path.join(root, CONTEXT));
    expect(cli([DRAFT, "--issue"], root)).toEqual({ code: 2, out: [], err: [`--context: ${CONTEXT} was not found.`] });
    writeJson(root, CONTEXT, readJ(root, "content/briefs/2026-10-31.json"));
    const wrong = cli([DRAFT, "--issue"], root);
    expect(wrong.code).toBe(2);
    expect(wrong.err[0]).toMatch(new RegExp(`^--context: ${CONTEXT} is not an issue context \\(`));
    writeRaw(root, CONTEXT, validContext);
    fs.rmSync(path.join(root, EVIDENCE));
    expect(cli([DRAFT, "--issue"], root)).toEqual({ code: 2, out: [], err: [`--evidence: ${EVIDENCE} was not found.`] });
    writeJson(root, EVIDENCE, { urls: 3 });
    const bad = cli([DRAFT, "--issue"], root);
    expect(bad.code).toBe(2);
    expect(bad.err[0]).toMatch(new RegExp(`^--evidence: ${EVIDENCE} is not an evidence file \\(`));
    writeRaw(root, EVIDENCE, validEvidence);
    expect(cli([DRAFT, "--issue", "--json"], root)).toEqual({ code: 0, out: ["[]"], err: [] });
  });

  it("I7: a draft that is not JSON is one SCHEMA error at (file) that names the issue draft's schema, exit 1; a folder in its place is exit 2", () => {
    const { root } = makeIssueRun();
    writeRaw(root, DRAFT, "{ not json");
    const r = cli([DRAFT, "--issue", "--json"], root);
    expect(r.code).toBe(1);
    const items = found(r);
    expect(items.map((i) => `${i.code} ${i.path}`)).toEqual(["SCHEMA (file)"]);
    expect(items[0]!.message).toContain(`${DRAFT} is not valid JSON`);
    const text = cli([DRAFT, "--issue"], root);
    expect(text.out[0]).toMatch(/^ERROR SCHEMA \(file\): /);
    expect(text.out[0]).toContain("routine/schema/draft-issue.schema.json");
    fs.rmSync(path.join(root, DRAFT));
    fs.mkdirSync(path.join(root, DRAFT));
    expect(cli([DRAFT, "--issue"], root)).toEqual({ code: 2, out: [], err: [`Cannot read ${DRAFT}: it is a folder, not a file.`] });
  });

  it("I8: the agent's own copy of the context, drafts/issue-context.json, is refused by name and as the same file under another name, before anything is read", () => {
    const { root } = makeIssueRun();
    const MESSAGE = (given: string): string =>
      `--context: ${given} is the drafting agent's writable copy of a context and is never read; give the run's own copy in logs/ (logs/D.context.json, logs/D.zh-context.json or logs/D.issue-context.json).`;
    // The copy is gone: refused by its name.
    expect(cli([DRAFT, "--issue", "--context", "drafts/issue-context.json"], root)).toEqual({ code: 2, out: [], err: [MESSAGE("drafts/issue-context.json")] });
    // The copy is there and valid: still refused, as a link or a hard link to it is.
    fs.copyFileSync(path.join(root, CONTEXT), path.join(root, "drafts", "issue-context.json"));
    expect(cli([DRAFT, "--issue", "--context", "./drafts/issue-context.json"], root).err).toEqual([MESSAGE("./drafts/issue-context.json")]);
    fs.linkSync(path.join(root, "drafts", "issue-context.json"), path.join(root, "logs", "hard.json"));
    expect(cli([DRAFT, "--issue", "--context", "logs/hard.json"], root).err).toEqual([MESSAGE("logs/hard.json")]);
    fs.symlinkSync(path.join(root, "drafts", "issue-context.json"), path.join(root, "logs", "soft.json"));
    expect(cli([DRAFT, "--issue", "--context", "logs/soft.json"], root).err).toEqual([MESSAGE("logs/soft.json")]);
    // The refusal comes before the draft is read.
    expect(cli(["drafts/none.issue.json", "--issue", "--context", "drafts/issue-context.json"], root).err).toEqual([MESSAGE("drafts/issue-context.json")]);
    // The English form refuses it too (the copies are refused by name, whatever the form), and the run's own copy under logs/ is read.
    expect(cli(["drafts/none.json", "--context", "drafts/issue-context.json"], root).err).toEqual([MESSAGE("drafts/issue-context.json")]);
    expect(cli([DRAFT, "--issue", "--json"], root)).toEqual({ code: 0, out: ["[]"], err: [] });
  });

  it("I9: a stored record the run cannot read stops it with exit 2 and the file's name, whether or not the draft names it", () => {
    const { root } = makeIssueRun();
    const finding = fs.readdirSync(path.join(root, "content", "findings")).sort()[0]!;
    const original = fs.readFileSync(path.join(root, "content", "findings", finding), "utf8");
    writeRaw(root, `content/findings/${finding}`, "{ not json");
    const r = cli([DRAFT, "--issue"], root);
    expect(r.code).toBe(2);
    expect(r.out).toEqual([]);
    expect(r.err).toHaveLength(1);
    expect(r.err[0]).toContain(`Stored records: content/findings/${finding}`);
    expect(r.err[0]).toContain("The draft was not judged");
    writeRaw(root, `content/findings/${finding}`, original);

    const brief = "content/briefs/2026-10-30.json";
    const keep = fs.readFileSync(path.join(root, brief), "utf8");
    writeJson(root, brief, { not: "a brief" });
    const b = cli([DRAFT, "--issue"], root);
    expect(b.code).toBe(2);
    expect(b.err[0]).toMatch(/^Stored records: content\/briefs\/2026-10-30\.json is not a brief or a day file \(/);
    writeRaw(root, brief, keep);

    writeRaw(root, "content/issues/2026-10-24.json", "{ not json");
    const i = cli([DRAFT, "--issue"], root);
    expect(i.code).toBe(2);
    expect(i.err[0]).toMatch(/^Stored records: content\/issues\/2026-10-24\.json /);
  });
});

describe("the issue form: what the engine is given, and what it says", () => {
  it("I10: the stored records are the findings the draft and the context name with the corrections and the glossary, and the world is the whole tree with the day file", () => {
    const { root } = makeIssueRun();
    expect(cli([DRAFT, "--issue", "--json"], root).code).toBe(0);
    const call = issueCall();
    const draft = readJ(root, DRAFT);
    const named = new Set<string>([...draft.developments.map((d: { finding_id: string }) => d.finding_id), ...draft.didnt_hold.map((d: { finding_id: string }) => d.finding_id)]);
    const stored = call.stored!;
    expect(stored.findings.map((f) => f.id)).toEqual(expect.arrayContaining([...named]));
    expect(stored.terms.length).toBeGreaterThan(0);
    expect(stored.corrections.length).toBeGreaterThan(0);
    const world = call.world!;
    expect(world).not.toBeNull();
    expect(world.briefs.some((b) => b.date === SATURDAY)).toBe(true);
    expect(world.issues!.some((i) => i.id === SATURDAY)).toBe(false);
    expect(world.issues!.some((i) => i.id === "2026-10-24")).toBe(true);
    expect(world.findings.length).toBe(fs.readdirSync(path.join(root, "content", "findings")).length);
    expect(world.glossary.length).toBe(stored.terms.length);
    expect(world.archive).not.toBeNull();
  });

  it("I11: with no day file D in the content folder the world is not built (null), and the draft is judged by the other checks alone", () => {
    const { root } = makeIssueRun();
    fs.rmSync(path.join(root, "content", "briefs", `${SATURDAY}.json`));
    const r = cli([DRAFT, "--issue", "--json"], root);
    expect(r).toEqual({ code: 0, out: ["[]"], err: [] });
    expect(issueCall().world).toBeNull();
  });

  it("I12: a content folder that is missing gives no stored records and no world, and no error of its own", () => {
    const { root } = makeIssueRun();
    fs.rmSync(path.join(root, "content"), { recursive: true });
    const r = cli([DRAFT, "--issue", "--json"], root);
    expect(issueCall().stored).toBeNull();
    expect(issueCall().world).toBeNull();
    // The findings the draft names are in the context, so the draft is still judged; what it says is the engine's.
    expect(r.err).toEqual([]);
    expect(r.out).toHaveLength(1);
  });

  it("I13: a draft that breaks a rule is exit 1 with its code, errors first, in the engine's order, in text and in --json", () => {
    const { root } = makeIssueRun();
    const draft = readJ(root, DRAFT);
    draft.developments[1].finding_id = "math-2026-9999";
    writeJson(root, DRAFT, draft);
    const json = cli([DRAFT, "--issue", "--json"], root);
    expect(json.code).toBe(1);
    expect(json.err).toEqual([]);
    const items = found(json);
    expect(items.some((i) => i.code === "REF_UNKNOWN" && i.severity === "error" && i.path === "developments[1].finding_id")).toBe(true);
    const errors = items.filter((i) => i.severity === "error");
    expect(items.slice(0, errors.length)).toEqual(errors);
    const text = cli([DRAFT, "--issue"], root);
    expect(text.code).toBe(1);
    expect(text.out.at(-1)).toMatch(new RegExp(`^${DRAFT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}: \\d+ errors?, \\d+ warnings?\\.$`));
    expect(text.out.some((l) => l.startsWith("ERROR REF_UNKNOWN developments[1].finding_id: "))).toBe(true);
  });

  it("I14: a draft whose own date is not the file name's and the context's is DATE_MISMATCH at `date`, exit 1", () => {
    const { root } = makeIssueRun();
    const draft = readJ(root, DRAFT);
    draft.date = "2026-10-24";
    writeJson(root, DRAFT, draft);
    const r = cli([DRAFT, "--issue", "--json"], root);
    expect(r.code).toBe(1);
    expect(found(r).some((i) => i.code === "DATE_MISMATCH" && i.path === "date" && i.severity === "error")).toBe(true);
  });
});

describe("readStoredWorld(): the whole stored world, read strictly", () => {
  it("W1: the sample folder gives every record the loader gives, once each", () => {
    const world = readStoredWorld("fixtures/site-content");
    const loaded = applyWorldOfFolder("fixtures/site-content");
    const ids = (xs: readonly { id: string }[]): string[] => xs.map((x) => x.id).sort();
    expect(ids(world.findings)).toEqual(ids(loaded.findings));
    expect(ids(world.glossary)).toEqual(ids(loaded.glossary));
    expect(ids(world.corrections)).toEqual(ids(loaded.corrections));
    expect(ids(world.reports)).toEqual(ids(loaded.reports));
    expect(ids(world.issues!)).toEqual(ids(loaded.issues!));
    expect(ids(world.learn!)).toEqual(ids(loaded.learn!));
    expect(world.briefs.map((b) => b.date).sort()).toEqual(loaded.briefs.map((b) => b.date).sort());
    expect(world.archive).toEqual(loaded.archive);
    expect(world.findings.map((f) => f.id)).toEqual([...world.findings.map((f) => f.id)].sort(compareFindingIds));
  });

  it("W2: a folder that is not there is an empty world with no archive index, not an error", () => {
    const world = readStoredWorld(path.join(tempDir("vcli-world"), "missing"));
    expect(world).toEqual({ findings: [], glossary: [], corrections: [], reports: [], briefs: [], archive: null, issues: [], learn: [] });
  });

  it("W3: a record that is there and cannot be used is an InputError naming it, never a world without it", () => {
    const dir = tempDir("vcli-world");
    fs.cpSync(path.join(ROOT, "fixtures", "site-content"), dir, { recursive: true });
    const cases: [string, string, RegExp][] = [
      ["glossary.json", "{}", /^Stored records: .*glossary\.json is not a glossary file \(/],
      ["reports.json", "[", /^Stored records: .*reports\.json /],
      ["archive-index.json", JSON.stringify({ schema_version: 1 }), /^Stored records: .*archive-index\.json is not an archive index \(/],
      ["learn/sample-what-a-preprint-is-and-why-it-needs-checking.json", "{ nope", /cannot be read as a record/],
    ];
    for (const [rel, bytes, message] of cases) {
      const file = path.join(dir, rel);
      const keep = fs.readFileSync(file, "utf8");
      fs.writeFileSync(file, bytes);
      expect(() => readStoredWorld(dir, "content"), rel).toThrow(InputError);
      expect(() => readStoredWorld(dir, "content"), rel).toThrow(message);
      fs.writeFileSync(file, keep);
    }
    expect(() => readStoredWorld(dir)).not.toThrow();
    // A finding file that holds another record's id, and a brief dated other than its name.
    const finding = fs.readdirSync(path.join(dir, "findings")).sort();
    const first = JSON.parse(fs.readFileSync(path.join(dir, "findings", finding[0]!), "utf8"));
    fs.writeFileSync(path.join(dir, "findings", finding[1]!), JSON.stringify(first));
    expect(() => readStoredWorld(dir, "content")).toThrow(/holds the finding .*, not /);
    fs.cpSync(path.join(ROOT, "fixtures", "site-content", "findings", finding[1]!), path.join(dir, "findings", finding[1]!));
    fs.copyFileSync(path.join(dir, "briefs", "2026-10-30.json"), path.join(dir, "briefs", "2026-10-29.json"));
    expect(() => readStoredWorld(dir, "content")).toThrow(/holds the edition 2026-10-30, not 2026-10-29/);
  });

  it("W4: a name that is no record's is not read, and a link or folder where a record should be is refused", () => {
    const dir = tempDir("vcli-world");
    fs.cpSync(path.join(ROOT, "fixtures", "site-content"), dir, { recursive: true });
    writeRaw(dir, "findings/notes.json", "{ not json");
    writeRaw(dir, "briefs/readme.json", "{ not json");
    expect(() => readStoredWorld(dir)).not.toThrow();
    fs.mkdirSync(path.join(dir, "briefs", "2026-12-25.json"));
    expect(() => readStoredWorld(dir, "content")).toThrow(/^Stored records: content\/briefs\/2026-12-25\.json is not a regular file/);
  });
});

describe("the issue form as a process", () => {
  const TSX = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
  const SCRIPT = path.join(ROOT, "scripts", "validate.ts");

  it("P1: the script run in a root exits 0 on a valid issue draft and 1 on an invalid one, with the findings on standard output alone", () => {
    const { root } = makeIssueRun();
    const run = (): { code: number | null; out: string; err: string } => {
      const r = spawnSync(process.execPath, [TSX, SCRIPT, DRAFT, "--issue", "--json"], {
        cwd: root, encoding: "utf8", timeout: 120_000, env: { ...process.env, UT_CONTENT_DIR: "" },
      });
      return { code: r.status, out: r.stdout, err: r.stderr };
    };
    expect(run()).toEqual({ code: 0, out: "[]\n", err: "" });
    const draft = readJ(root, DRAFT);
    draft.week = `${draft.week} ${"word ".repeat(400)}`;
    writeJson(root, DRAFT, draft);
    const bad = run();
    expect(bad.code).toBe(1);
    expect(bad.err).toBe("");
    expect((JSON.parse(bad.out) as Finding4[]).map((i) => i.code)).toContain("WORDS");
  });
});
