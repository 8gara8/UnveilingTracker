// scripts/lib/issue-loop.ts (SPEC section 8.2 stage 9a, section 9.4, section 8.6): the Saturday issue stage. Two layers, as the English pass has two
// (tests/validate-loop.test.ts and the daily.ts stages): `issueValidateLoop()` with its input and output injected (a draft file a "repair" rewrites, a
// snapshot step that adds a page's text, a clock-free repair budget) and `runIssueStage()` over the fake CLI of fixtures/agent/fake-claude.mjs, with
// a stand-in for the issue validator (lib/validate-issue.ts has its own tests of the rules, tests/validate-issue.test.ts; these judge the loop) and for the snapshot
// round. New for this project; Cyber has no issue. Nothing here reads the keychain or starts the real CLI.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { error, warning, type StoredRecords } from "@/lib/rules/types";
import { DraftIssue } from "@/lib/schema/draft-issue";
import type { IssueContext } from "@/lib/schema/context";
import type { Evidence } from "@/lib/schema/misc";
import { normalizeUrl } from "@/lib/urls";
import { CANARY_TOKEN } from "@/lib/vocab";
import { toResult, type ValidationIssue, type ValidationResult } from "@/lib/validate";
import type { validateIssueDraft } from "@/lib/validate-issue";
import { draftInputs } from "@/fixtures/src/inputs";
import { ENGLISH_PASS, runAgent as realRunAgent, issuePromptVars, renderTemplate, type AgentConfig } from "@/scripts/lib/agent";
import { testClock, type TestClock } from "@/scripts/lib/clock";
import { addTranscriptUrls, buildEvidence } from "@/scripts/lib/evidence";
import {
  ISSUE_LINES, beforeEarlierIssue, issueValidateLoop, runIssueStage, type IssueLoopIo, type IssueStageInput, type IssueStageResult,
} from "@/scripts/lib/issue-loop";
import { issueTranscript, runPaths } from "@/scripts/lib/paths";
import type { Snapshot } from "@/scripts/lib/snapshot";
import { parseTranscript } from "@/scripts/lib/transcript";
import type { ValidateLoopState } from "@/scripts/lib/validate-loop";
import { readStoredRecords } from "@/scripts/validate";
import { FAKE_CLAUDE, type FakeAgentConfig } from "./helpers/harness";
import { issueDraftFor, issueFixtureContext, newLearn } from "./helpers/issue-loop-draft";
import { SATURDAY, issueContextOf, issueEvidenceOf, sampleMetrics, saturdayWorld, validIssueDraft } from "./helpers/issue-draft";
import { SITE_BUSY_DIR, SampleCopy } from "./helpers/sample-copy";
import { config as sampleConfig } from "./helpers/stored-world";

const root = path.join(__dirname, "..");
const clone = <T>(v: T): T => structuredClone(v);
const base = draftInputs("weekday");
const CONFIG = base.config;
const METRICS = base.metrics!;
const LEARN_URL = "https://arxiv.org/abs/2610.00001";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const tmp = (name = "ut-iloop-"): string => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), name));
  dirs.push(d);
  return d;
};

// ── The stand-in validator ───────────────────────────────────────────────────────────────────────

/** What the stand-in judges by: the draft's `week`. "HARD" is one hard error, "SOFT" one soft-gate warning, "INPUT" one engine warning, else clean. */
const HARD: ValidationIssue = error("ISSUE_SECTIONS", "developments", "A hard error, for the loop's test.");
const SOFT: ValidationIssue = warning("READING_LEVEL", "week", "A soft-gate warning, for the loop's test.");
const ENGINE: ValidationIssue = warning("INPUT_MISSING", "(evidence)", "A run input is missing.");

interface JudgeCall { input: unknown; inputs: Parameters<typeof validateIssueDraft>[1] }

function judge(calls: JudgeCall[] = []): typeof validateIssueDraft {
  return (input, inputs) => {
    calls.push({ input, inputs });
    const week = typeof input === "object" && input !== null ? (input as { week?: unknown }).week : undefined;
    const parsed = DraftIssue.safeParse(input);
    const issues = !parsed.success ? [error("SCHEMA", "(root)", "The draft does not parse.")]
      : week === "HARD" ? [HARD] : week === "SOFT" ? [SOFT] : week === "INPUT" ? [ENGINE] : week === "BOTH" ? [HARD, SOFT] : [];
    const r = toResult(issues);
    return { ...r, draft: parsed.success ? parsed.data : null };
  };
}

const CTX = issueFixtureContext("busy");
const okDraft = (over: Partial<DraftIssue> = {}): DraftIssue => issueDraftFor(CTX, over);
const weekOf = (w: string): DraftIssue => okDraft({ week: w });
const asText = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;

// ── issueValidateLoop() ──────────────────────────────────────────────────────────────────────────

interface Fake {
  io: IssueLoopIo;
  lines: string[];
  repairs: { round: number; issues: ValidationIssue[] }[];
  validations: ValidationResult[];
  evidences: Evidence[];
  snapshotted: string[][];
  held: { url: string }[];
  /** What the draft file holds now: set by the test, and by each repair from `steps`. */
  file: { value: unknown };
  /** How many times the budget was asked. */
  asked: () => number;
}

/** A fake io: `draft` is the file's first content, `steps` what the repairs write in turn, `budget` what the repair budget says. */
function fake(draft: unknown, steps: unknown[] = [], budget = 5 * 60_000): Fake {
  const lines: string[] = [];
  const repairs: Fake["repairs"] = [];
  const validations: ValidationResult[] = [];
  const evidences: Evidence[] = [];
  const snapshotted: string[][] = [];
  const held: { url: string }[] = [];
  const texts: Record<string, string> = {};
  const file = { value: draft };
  let asks = 0;
  const evidence = (): Evidence => {
    const urls = Object.keys(texts);
    return { urls, fetched: urls, texts: { ...texts }, seen_as: Object.fromEntries(urls.map((u) => [u, "fetched" as const])), types: {}, resolved: {} };
  };
  const io: IssueLoopIo = {
    readDraft: () => (file.value === undefined ? { ok: false, error: "is missing" } : { ok: true, value: file.value }),
    snapshot: async (urls) => {
      snapshotted.push([...urls]);
      for (const u of urls) {
        texts[normalizeUrl(u)] = `SAMPLE text of ${u}`;
        held.push({ url: u });
      }
    },
    snapshots: () => held,
    evidence,
    writeEvidence: (ev) => void evidences.push(ev),
    repair: async (round, issues) => {
      repairs.push({ round, issues: [...issues] });
      file.value = steps.shift();
    },
    repairBudgetMs: () => {
      asks += 1;
      return budget;
    },
    log: (l) => void lines.push(l),
    writeValidation: (r) => void validations.push(r),
  };
  return { io, lines, repairs, validations, evidences, snapshotted, held, file, asked: () => asks };
}

const state = (maxRepairs = 1): ValidateLoopState => ({ repairsUsed: 0, maxRepairs });
const NO_CONTENT = path.join(os.tmpdir(), "ut-iloop-no-such-folder");
const loopInputs = (contentDir = NO_CONTENT) => ({ context: clone(CTX), metrics: METRICS, config: CONFIG, contentDir });
const urlsOf = (..._u: string[]) => (): string[] => _u;

describe("issueValidateLoop: the check and the one repair (SPEC section 8.2 stage 9a)", () => {
  it("IL1 a draft with no error and no warning stands at once: one check, no repair, the budget never asked", async () => {
    const f = fake(weekOf("quiet and fine"));
    const out = await issueValidateLoop(loopInputs(), f.io, state(), { validate: judge(), citedUrls: urlsOf() });
    expect(out.ok).toBe(true);
    expect(out.draft?.week).toBe("quiet and fine");
    expect(out.repairs).toBe(0);
    expect(out.droppedRepair).toBe(false);
    expect(out.unjudged).toBe(false);
    expect(f.repairs).toEqual([]);
    expect(f.asked()).toBe(0);
    expect(f.validations).toHaveLength(1);
    expect(f.evidences).toHaveLength(1);
    expect(f.lines).toEqual([ISSUE_LINES.check(0, 0, 0)]);
    expect(out.evidence).toBe(f.evidences[0]);
    expect(out.issues).toEqual([]);
  });

  it("IL2 a hard error goes to one repair, which the second check clears", async () => {
    const f = fake(weekOf("HARD"), [weekOf("fixed")]);
    const out = await issueValidateLoop(loopInputs(), f.io, state(), { validate: judge(), citedUrls: urlsOf() });
    expect(out.ok).toBe(true);
    expect(out.draft?.week).toBe("fixed");
    expect(out.repairs).toBe(1);
    expect(out.droppedRepair).toBe(false);
    expect(f.repairs.map((r) => r.round)).toEqual([1]);
    expect(f.repairs[0]!.issues.map((i) => i.code)).toEqual(["ISSUE_SECTIONS"]);
    expect(f.validations).toHaveLength(2);
    expect(f.lines).toEqual([ISSUE_LINES.check(1, 0, 0), ISSUE_LINES.repair(1, 1, 0, ["ISSUE_SECTIONS"]), ISSUE_LINES.check(0, 0, 0)]);
  });

  it("IL3 a hard error the repair leaves ends the loop with ok false, the draft null and the last issues", async () => {
    const f = fake(weekOf("HARD"), [weekOf("HARD")]);
    const out = await issueValidateLoop(loopInputs(), f.io, state(), { validate: judge(), citedUrls: urlsOf() });
    expect(out.ok).toBe(false);
    expect(out.draft).toBeNull();
    expect(out.repairs).toBe(1);
    expect(out.droppedRepair).toBe(false);
    expect(out.result.errors).toHaveLength(1);
    expect(out.issues.map((i) => i.code)).toEqual(["ISSUE_SECTIONS"]);
    expect(f.repairs).toHaveLength(1);
    expect(out.evidence).not.toBeNull();
  });

  it("IL4 a soft-gate warning alone also goes to a repair, which lists the warning", async () => {
    const f = fake(weekOf("SOFT"), [weekOf("clean")]);
    const out = await issueValidateLoop(loopInputs(), f.io, state(), { validate: judge(), citedUrls: urlsOf() });
    expect(out.ok).toBe(true);
    expect(out.draft?.week).toBe("clean");
    expect(out.repairs).toBe(1);
    expect(f.repairs[0]!.issues.map((i) => i.code)).toEqual(["READING_LEVEL"]);
    expect(f.lines[1]).toBe(ISSUE_LINES.repair(1, 0, 1, ["READING_LEVEL"]));
  });

  it("IL5 an engine warning (INPUT_MISSING) is no soft gate: no repair for it", async () => {
    const f = fake(weekOf("INPUT"));
    const out = await issueValidateLoop(loopInputs(), f.io, state(), { validate: judge(), citedUrls: urlsOf() });
    expect(out.ok).toBe(true);
    expect(out.repairs).toBe(0);
    expect(f.repairs).toEqual([]);
    expect(out.issues.map((i) => i.code)).toEqual(["INPUT_MISSING"]);
  });

  it("IL6 a warning the one repair leaves is the agent's honest 'cannot clear': the draft stands with it, no second round", async () => {
    const f = fake(weekOf("SOFT"), [weekOf("SOFT")]);
    const out = await issueValidateLoop(loopInputs(), f.io, state(2), { validate: judge(), citedUrls: urlsOf() });
    expect(out.ok).toBe(true);
    expect(out.repairs).toBe(1);
    expect(out.droppedRepair).toBe(false);
    expect(out.result.warnings.map((w) => w.code)).toEqual(["READING_LEVEL"]);
  });

  it("IL7 a repair that breaks a draft the first check passed (soft only) is dropped: the first draft and its own check and evidence stand", async () => {
    const first = weekOf("SOFT");
    const f = fake(first, [weekOf("HARD")]);
    const out = await issueValidateLoop(loopInputs(), f.io, state(), { validate: judge(), citedUrls: urlsOf() });
    expect(out.ok).toBe(true);
    expect(out.droppedRepair).toBe(true);
    expect(out.draft).toEqual(first);
    expect(out.repairs).toBe(1);
    expect(out.result.errors).toEqual([]);
    expect(out.result.warnings.map((w) => w.code)).toEqual(["READING_LEVEL"]);
    // The files end as the standing check left them: the validation report of the first check, written again, and its evidence.
    expect(f.validations).toHaveLength(3);
    expect(f.validations[2]).toEqual(f.validations[0]);
    expect(f.evidences).toHaveLength(3);
    expect(out.evidence).toBe(f.evidences[0]);
    expect(f.evidences[2]).toBe(f.evidences[0]);
  });

  it("IL8 a hard error with no repair time left ends ok false with no repair; a soft warning with none still stands", async () => {
    const hard = fake(weekOf("HARD"), [], 0);
    const a = await issueValidateLoop(loopInputs(), hard.io, state(), { validate: judge(), citedUrls: urlsOf() });
    expect(a.ok).toBe(false);
    expect(a.repairs).toBe(0);
    expect(hard.repairs).toEqual([]);
    expect(hard.asked()).toBeGreaterThanOrEqual(1);
    const soft = fake(weekOf("SOFT"), [], 0);
    const b = await issueValidateLoop(loopInputs(), soft.io, state(), { validate: judge(), citedUrls: urlsOf() });
    expect(b.ok).toBe(true);
    expect(b.repairs).toBe(0);
    expect(b.droppedRepair).toBe(false);
  });

  it("IL9 no repair round runs when the state has none left, and the budget is not asked", async () => {
    const f = fake(weekOf("HARD"), [weekOf("fixed")]);
    const out = await issueValidateLoop(loopInputs(), f.io, state(0), { validate: judge(), citedUrls: urlsOf() });
    expect(out.ok).toBe(false);
    expect(out.repairs).toBe(0);
    expect(f.asked()).toBe(0);
  });

  it("IL10 a second round runs only for a hard error, and only while the state allows it", async () => {
    const f = fake(weekOf("HARD"), [weekOf("HARD"), weekOf("fixed")]);
    const s = state(2);
    const out = await issueValidateLoop(loopInputs(), f.io, s, { validate: judge(), citedUrls: urlsOf() });
    expect(out.ok).toBe(true);
    expect(out.draft?.week).toBe("fixed");
    expect(out.repairs).toBe(2);
    expect(s.repairsUsed).toBe(2);
    expect(f.repairs.map((r) => r.round)).toEqual([1, 2]);
  });

  it("IL10b the budget is asked again before the second round, and a 0 there ends the loop with one repair run", async () => {
    const f = fake(weekOf("HARD"), [weekOf("HARD"), weekOf("fixed")]);
    let asks = 0;
    f.io.repairBudgetMs = () => (++asks === 1 ? 5 * 60_000 : 0);
    const out = await issueValidateLoop(loopInputs(), f.io, state(2), { validate: judge(), citedUrls: urlsOf() });
    expect(asks).toBe(2);
    expect(out.ok).toBe(false);
    expect(out.repairs).toBe(1);
    expect(f.repairs.map((r) => r.round)).toEqual([1]);
  });

  it("IL10c the second round is told the errors of the check after the first repair, not the first check's", async () => {
    // BOTH is a hard error and a soft-gate warning; the first repair leaves the hard error alone, with no warning.
    const f = fake(weekOf("BOTH"), [weekOf("HARD"), weekOf("fixed")]);
    const out = await issueValidateLoop(loopInputs(), f.io, state(2), { validate: judge(), citedUrls: urlsOf() });
    expect(out.ok).toBe(true);
    expect(out.repairs).toBe(2);
    expect(f.repairs[0]!.issues.map((i) => i.code)).toEqual(["ISSUE_SECTIONS", "READING_LEVEL"]);
    expect(f.repairs[1]!.issues.map((i) => i.code)).toEqual(["ISSUE_SECTIONS"]);
  });

  it("IL11 a draft that is not JSON is one SCHEMA issue at (file) naming the schema, and a repair may fix it", async () => {
    const f = fake(undefined, [weekOf("fixed")]);
    const out = await issueValidateLoop(loopInputs(), f.io, state(), { validate: judge(), citedUrls: urlsOf() });
    expect(out.ok).toBe(true);
    expect(out.repairs).toBe(1);
    const first = f.repairs[0]!.issues;
    expect(first).toHaveLength(1);
    expect(first[0]!.code).toBe("SCHEMA");
    expect(first[0]!.path).toBe("(file)");
    expect(first[0]!.message).toContain(`drafts/${CTX.date}.issue.json is missing`);
    expect(first[0]!.hint).toContain("routine/schema/draft-issue.schema.json");
    // The unreadable draft was never judged: no evidence was built for it.
    expect(f.evidences).toHaveLength(1);
  });

  it("IL12 stored records that cannot be read give one RULE_ERROR at (stored records), no repair, ok false", async () => {
    const dir = tmp();
    const notAFolder = path.join(dir, "content");
    fs.writeFileSync(notAFolder, "x");
    const f = fake(weekOf("fine"), [weekOf("fixed")]);
    const out = await issueValidateLoop(loopInputs(notAFolder), f.io, state(), { validate: judge(), citedUrls: urlsOf() });
    expect(out.ok).toBe(false);
    expect(out.unjudged).toBe(true);
    expect(out.draft).toBeNull();
    expect(out.repairs).toBe(0);
    expect(f.repairs).toEqual([]);
    expect(out.result.errors.map((e) => `${e.code} ${e.path}`)).toEqual(["RULE_ERROR (stored records)"]);
  });

  it("IL13 the stored records of a repair's check are read afresh: a repair that makes them unreadable ends ok false, or drops to the earlier draft", async () => {
    const dir = tmp();
    const content = path.join(dir, "content");
    fs.mkdirSync(content);
    const f = fake(weekOf("SOFT"), []);
    f.io.repair = async (round, issues) => {
      f.repairs.push({ round, issues: [...issues] });
      fs.rmSync(content, { recursive: true });
      fs.writeFileSync(content, "now a file");
      f.file.value = weekOf("fixed");
    };
    const out = await issueValidateLoop(loopInputs(content), f.io, state(), { validate: judge(), citedUrls: urlsOf() });
    // The soft-only first check had a draft with no hard error, so it stands.
    expect(out.ok).toBe(true);
    expect(out.droppedRepair).toBe(true);
    expect(out.draft?.week).toBe("SOFT");
  });

  it("IL14 the validator gets the context, the evidence, the metrics, the config and the file's date; the context copy is the one in memory", async () => {
    const calls: JudgeCall[] = [];
    const f = fake(weekOf("fine"));
    const inputs = loopInputs();
    await issueValidateLoop(inputs, f.io, state(), { validate: judge(calls), citedUrls: urlsOf() });
    expect(calls).toHaveLength(1);
    const given = calls[0]!.inputs;
    expect(given.context).toBe(inputs.context);
    expect(given.metrics).toBe(METRICS);
    expect(given.config).toBe(CONFIG);
    expect(given.fileDate).toBe(CTX.date);
    expect(given.evidence).toBe(f.evidences[0]);
    expect(given.stored).toBeNull();
  });

  it("IL15 the snapshot round takes only the cited pages that have no text, once for each, and a later check only what is newly cited", async () => {
    const A = "https://example.org/a";
    const B = "https://example.org/b";
    const C = "https://example.org/c";
    // A has text in the evidence from the start; B and C do not. Check 1 cites A and B, the repair adds C.
    const f = fake(weekOf("HARD"), [weekOf("fixed")]);
    const real = f.io.evidence;
    f.io.evidence = () => {
      const ev = real();
      return { ...ev, urls: [...ev.urls, normalizeUrl(A)], fetched: [...ev.fetched, normalizeUrl(A)], texts: { ...ev.texts, [normalizeUrl(A)]: "SAMPLE text of A" }, seen_as: { ...ev.seen_as, [normalizeUrl(A)]: "fetched" } };
    };
    let round = 0;
    const citedUrls = (): string[] => (++round === 1 ? [A, B] : [A, B, C]);
    await issueValidateLoop(loopInputs(), f.io, state(), { validate: judge(), citedUrls });
    expect(f.snapshotted).toEqual([[B], [C]]);
  });

  it("IL16 a draft that does not parse still has its new piece's sources read defensively, so one round serves the repair", async () => {
    const bad = { ...clone(okDraft({ learn: { id: null, new: newLearn() } })), extra_key: 1 };
    const f = fake(bad, [weekOf("fixed")]);
    let used = false;
    const out = await issueValidateLoop(loopInputs(), f.io, state(), {
      validate: judge(),
      citedUrls: () => {
        used = true;
        return [];
      },
    });
    expect(out.ok).toBe(true);
    // The first check could not parse the draft, so the loop read learn.new.sources[].url itself and took one snapshot round of it.
    expect(f.snapshotted[0]).toEqual([LEARN_URL]);
    // The second check parsed, so the validator's list was used there.
    expect(used).toBe(true);
  });

  it("IL17 a draft with no cited page takes no snapshot round", async () => {
    const f = fake(weekOf("fine"));
    await issueValidateLoop(loopInputs(), f.io, state(), { validate: judge(), citedUrls: urlsOf() });
    expect(f.snapshotted).toEqual([]);
  });

  it("IL18 the listed codes of a repair come once each, in issue order", async () => {
    const f = fake(weekOf("BOTH"), [weekOf("fixed")]);
    await issueValidateLoop(loopInputs(), f.io, state(), { validate: judge(), citedUrls: urlsOf() });
    expect(f.repairs[0]!.issues.map((i) => i.code)).toEqual(["ISSUE_SECTIONS", "READING_LEVEL"]);
    expect(f.lines[1]).toBe("Issue: repair 1 for 1 error and 1 soft-gate warning (ISSUE_SECTIONS, READING_LEVEL).");
  });
});

describe("ISSUE_LINES: every line begins 'Issue: ' and reads no run-line form", () => {
  it("IL19 the lines", () => {
    const lines = [
      ISSUE_LINES.agent({ repair: null, exitCode: 0, timedOutMin: null, seconds: 187, turns: 14, fetches: 2, budget: 15, isError: false }),
      ISSUE_LINES.agent({ repair: 1, exitCode: null, timedOutMin: null, seconds: 5, turns: 1, fetches: 0, budget: 15, isError: true }),
      ISSUE_LINES.agent({ repair: null, exitCode: 0, timedOutMin: 16, seconds: 960, turns: 3, fetches: 0, budget: 15, isError: false }),
      ISSUE_LINES.noDraft, ISSUE_LINES.noTime, ISSUE_LINES.noSnapshotTime,
      ISSUE_LINES.check(0, 1, 1), ISSUE_LINES.check(2, 0, 0), ISSUE_LINES.repair(1, 2, 0, []), ISSUE_LINES.repair(1, 0, 1, ["WORDS", "WORDS"]),
      ISSUE_LINES.internal(new Error("a\nb")), ISSUE_LINES.internal("text"),
    ];
    for (const l of lines) {
      expect(l.startsWith("Issue: ")).toBe(true);
      expect(l.includes("\n")).toBe(false);
      expect(l).not.toMatch(/[\u2013\u2014]/);
    }
    expect(lines[0]).toBe("Issue: agent exited 0 · 14 turns · fetches 2/15 · 187 s.");
    expect(lines[1]).toBe("Issue: repair 1: agent was stopped · 1 turn · fetches 0/15 · 5 s · reported an error.");
    expect(lines[2]).toBe("Issue: timed out after 16 min · 3 turns · fetches 0/15 · 960 s.");
    expect(lines[6]).toBe("Issue: 0 errors, 1 warning (1 soft gate).");
    expect(lines[9]).toBe("Issue: repair 1 for 0 errors and 1 soft-gate warning (WORDS).");
    expect(lines[10]).toBe("Issue: stopped by an unexpected error (Error: a b).");
    expect(ISSUE_LINES.internal(new Error("x".repeat(1000))).length).toBeLessThanOrEqual(345);
  });
});

// ── beforeEarlierIssue() ─────────────────────────────────────────────────────────────────────────

describe("beforeEarlierIssue: the stored records as they stood before an earlier run of the issue (SPEC section 8.7)", () => {
  /** A copy of the busy sample whose glossary says the plastic piece (issue 2026-10-24) first defined "plasma". */
  function copyWithTerm(firstLearn = "sample-how-an-ai-designed-a-protein-that-cuts-plastic"): { dir: string; stored: StoredRecords } {
    const dir = tmp();
    fs.cpSync(path.join(root, "fixtures", "site-content"), dir, { recursive: true });
    const glossaryFile = path.join(dir, "glossary.json");
    const glossary = JSON.parse(fs.readFileSync(glossaryFile, "utf8")) as unknown;
    const terms = (Array.isArray(glossary) ? glossary : (glossary as { terms: unknown[] }).terms) as { id: string; first_finding: string | null; first_learn: string | null }[];
    // A term has exactly one of first_finding and first_learn.
    const term = terms.find((t) => t.id === "plasma")!;
    term.first_finding = null;
    term.first_learn = firstLearn;
    fs.writeFileSync(glossaryFile, JSON.stringify(glossary, null, 2));
    return { dir, stored: readStored(dir) };
  }
  // Through the one reader the loop uses: scripts/validate.ts's readStoredRecords().
  const readStored = (dir: string): StoredRecords => readStoredRecords(dir, { date: "2026-10-24", ids: new Set() })!;

  it("IL20 null stays null, and a first run of the issue (none stored for the date) leaves the records as they are", () => {
    expect(beforeEarlierIssue(null, NO_CONTENT, "2026-10-24")).toBeNull();
    const { dir, stored } = copyWithTerm();
    expect(beforeEarlierIssue(stored, dir, "2026-11-07")).toBe(stored);
  });

  it("IL21 a --force rerun's records lack the terms that run's new piece first defined, and nothing else changes", () => {
    const { dir, stored } = copyWithTerm();
    expect(stored.terms.map((t) => t.id)).toContain("plasma");
    const before = beforeEarlierIssue(stored, dir, "2026-10-24")!;
    expect(before.terms.map((t) => t.id)).not.toContain("plasma");
    expect(before.terms).toHaveLength(stored.terms.length - 1);
    expect(before.findings).toBe(stored.findings);
    expect(before.corrections).toBe(stored.corrections);
    // `stored` itself is not changed.
    expect(stored.terms.map((t) => t.id)).toContain("plasma");
  });

  it("IL22 a term defined by another piece stays", () => {
    const { dir, stored } = copyWithTerm("sample-what-a-preprint-is-and-why-it-needs-checking");
    const before = beforeEarlierIssue(stored, dir, "2026-10-24")!;
    expect(before.terms.map((t) => t.id)).toContain("plasma");
  });

  it("IL23 a stored correction that names the issue keeps the records unrolled (publish refuses the replace)", () => {
    const { dir, stored } = copyWithTerm();
    const corrected: StoredRecords = {
      ...stored,
      corrections: [...stored.corrections, { issue_id: "2026-10-24", learn_id: null, term_id: null, type: "corrected" } as unknown as StoredRecords["corrections"][number]],
    };
    expect(beforeEarlierIssue(corrected, dir, "2026-10-24")).toBe(corrected);
  });
});

// ── addTranscriptUrls() ──────────────────────────────────────────────────────────────────────────

describe("addTranscriptUrls: the transcripts' part of the evidence (SPEC section 8.2 stage 9a)", () => {
  const empty = (): Evidence => buildEvidence({ snapshots: [] });
  const transcript = (over: Record<string, unknown>) => ({ ...parseTranscript(""), ...over });

  it("IL24 a URL the agent only searched is 'search'; one a fetch answered is 'fetched' and in fetched", () => {
    const t = transcript({
      fetched: ["https://example.org/page?utm_source=x"], resultUrls: ["https://example.org/found"], fetchedOk: ["https://example.org/page?utm_source=x"],
      urlsByTool: { WebSearch: ["https://example.org/hit"] },
    });
    const ev = addTranscriptUrls(empty(), [t]);
    const page = normalizeUrl("https://example.org/page?utm_source=x");
    expect(ev.urls).toEqual(expect.arrayContaining([page, normalizeUrl("https://example.org/found"), normalizeUrl("https://example.org/hit")]));
    expect(ev.seen_as[page]).toBe("fetched");
    expect(ev.fetched).toEqual([page]);
    expect(ev.seen_as[normalizeUrl("https://example.org/found")]).toBe("search");
    expect(ev.seen_as[normalizeUrl("https://example.org/hit")]).toBe("search");
  });

  it("IL25 a fetch that failed (in fetched but not fetchedOk) stays 'search', and the input is not changed", () => {
    const input = empty();
    const copy = clone(input);
    const ev = addTranscriptUrls(input, [transcript({ fetched: ["https://example.org/refused"] })]);
    expect(ev.seen_as[normalizeUrl("https://example.org/refused")]).toBe("search");
    expect(ev.fetched).toEqual([]);
    expect(input).toEqual(copy);
  });

  it("IL26 a snapshot's page keeps its text and 'fetched' when a transcript also saw it, and blank strings add nothing", () => {
    const snap: Snapshot = {
      url: "https://example.org/p", final_url: "https://example.org/p", status: 200, fetched_at: "2026-10-31T03:30:00+08:00", content_type: "text/html",
      text_sha256: "a".repeat(64), article_types: [], text: "PAGE TEXT",
    };
    const ev = addTranscriptUrls(buildEvidence({ snapshots: [snap] }), [transcript({ resultUrls: ["https://example.org/p", "  ", ""] })]);
    const key = normalizeUrl(snap.url);
    expect(ev.texts[key]).toBe("PAGE TEXT");
    expect(ev.seen_as[key]).toBe("fetched");
    expect(ev.urls.filter((u) => u === key)).toHaveLength(1);
    expect(ev.urls).toHaveLength(1);
  });

  it("IL27 every transcript of the run counts, the repair's included", () => {
    const ev = addTranscriptUrls(empty(), [transcript({ fetchedOk: ["https://example.org/one"] }), transcript({ fetchedOk: ["https://example.org/two"] })]);
    expect(ev.fetched).toEqual([normalizeUrl("https://example.org/one"), normalizeUrl("https://example.org/two")]);
  });
});

// ── runIssueStage() over the fake CLI ────────────────────────────────────────────────────────────

interface StageWorld {
  base: string;
  repo: string;
  claudeDir: string;
  cfg: AgentConfig;
  clock: TestClock;
  lines: string[];
  scrubbed: string[];
  judged: JudgeCall[];
  snapshotCalls: { urls: readonly string[]; deadline: number }[];
  fake: (c: FakeAgentConfig) => void;
  calls: () => { argv: string[] }[];
  prompts: () => string[];
  input: (over?: Partial<IssueStageInput>) => IssueStageInput;
  run: (over?: Partial<IssueStageInput>) => Promise<IssueStageResult>;
}

const SNAP_TEXT = "SAMPLE page text of the new piece's source.";

function stageWorld(context: IssueContext = CTX): StageWorld {
  const b = tmp("ut-istage-");
  const bin = path.join(b, "bin", "claude");
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${FAKE_CLAUDE}" "$@"\n`, { mode: 0o755 });
  const claudeDir = path.join(b, "claude");
  fs.mkdirSync(claudeDir, { mode: 0o700 });
  const repo = path.join(b, "repo");
  fs.mkdirSync(path.join(repo, "routine"), { recursive: true });
  for (const f of ["PROMPT-ISSUE.md", "REPAIR-ISSUE.md"]) fs.copyFileSync(path.join(root, "routine", f), path.join(repo, "routine", f));
  const cfg: AgentConfig = { bin, configDir: claudeDir, repo, token: "test-token-value-0001" };
  const clock = testClock(Date.parse("2026-10-31T03:20:00+08:00"));
  const lines: string[] = [];
  const scrubbed: string[] = [];
  const judged: JudgeCall[] = [];
  const snapshotCalls: StageWorld["snapshotCalls"] = [];
  const paths = runPaths(repo, context.date);
  const issueEnd = clock() + 25 * 60_000;
  const input = (over: Partial<IssueStageInput> = {}): IssueStageInput => ({
    paths,
    contentDir: path.join(b, "content"),
    context: clone(context),
    metrics: METRICS,
    config: CONFIG,
    agent: cfg,
    clock: {
      now: clock, issueEnd, firstCallMs: 16 * 60_000, repairBudgetMs: () => Math.min(6 * 60_000, issueEnd - clock()), snapshotDeadline: () => Math.min(clock() + 3 * 60_000, issueEnd - 60_000),
    },
    deps: {
      log: (l) => void lines.push(l),
      scrubToken: (f) => void scrubbed.push(f),
      validateIssueDraft: judge(judged),
      issueCitedUrls: () => [],
      snapshotUrls: async (o) => {
        snapshotCalls.push({ urls: o.urls, deadline: o.deadline });
        const taken: Snapshot[] = o.urls.map((url) => ({
          url, final_url: url, status: 200, fetched_at: "2026-10-31T03:30:00+08:00", content_type: "text/html", text_sha256: "b".repeat(64), article_types: [], text: SNAP_TEXT,
        }));
        return { taken, failed: [], skipped: [], resolved: {} };
      },
      newSessionId: () => "11111111-2222-3333-4444-555555555555",
    },
    ...over,
  });
  const calls = () => (fs.existsSync(path.join(claudeDir, "calls.jsonl"))
    ? fs.readFileSync(path.join(claudeDir, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { argv: string[] })
    : []);
  return {
    base: b, repo, claudeDir, cfg, clock, lines, scrubbed, judged, snapshotCalls,
    fake: (c) => fs.writeFileSync(path.join(claudeDir, "fake-agent.json"), JSON.stringify(c)),
    calls,
    prompts: () => calls().map((c) => c.argv[c.argv.indexOf("-p") + 1]!),
    input,
    run: (over) => runIssueStage(input(over)),
  };
}

/** The mode keys of one call of the fake's `issue` block: `{ issue: { mode: "ok", draft } }`. */
const issue = (draft: unknown, more: Record<string, unknown> = {}): FakeAgentConfig => ({ mode: "ok", issue: { mode: "ok", draft, ...more } as FakeAgentConfig["issue"] });
const everyLineIsIssue = (w: StageWorld): void => {
  for (const l of w.lines) expect(l.startsWith("Issue: ")).toBe(true);
};

describe("runIssueStage over the fake CLI (SPEC section 8.2 stage 9a)", () => {
  it("IS1 a draft that validates first time is the result: one call, the new session, the prompt rendered over the context, no repair", async () => {
    const w = stageWorld();
    const draft = okDraft();
    w.fake(issue(draft));
    const r = await w.run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cause).toBeNull();
    expect(r.draft).toEqual(draft);
    expect(r.attempted).toBe(true);
    expect(r.repairs).toBe(0);
    expect(r.droppedRepair).toBe(false);
    expect(r.transcripts).toHaveLength(1);
    expect(r.snapshots).toEqual({});
    expect(r.validation.errors).toEqual([]);
    expect(r.evidence.urls).toEqual([]);
    expect(w.calls()).toHaveLength(1);
    const argv = w.calls()[0]!.argv;
    expect(argv[argv.indexOf("--session-id") + 1]).toBe("11111111-2222-3333-4444-555555555555");
    expect(argv).not.toContain("--resume");
    const expected = renderTemplate(
      fs.readFileSync(path.join(root, "routine", "PROMPT-ISSUE.md"), "utf8"),
      issuePromptVars({ root: w.repo, date: CTX.date, context: CTX, fetchBudget: CONFIG.run.budgets.issue_fetches }),
    );
    expect(w.prompts()[0]).toBe(expected);
    expect(w.prompts()[0]).toContain(path.join(w.repo, "drafts", `${CTX.date}.issue.json`));
    // The files: the transcript and its scrub, the evidence and the validation report.
    const P = runPaths(w.repo, CTX.date);
    expect(w.scrubbed).toEqual([issueTranscript(P)]);
    expect(fs.existsSync(issueTranscript(P))).toBe(true);
    expect(JSON.parse(fs.readFileSync(P.issueEvidence, "utf8"))).toEqual(r.evidence);
    expect(JSON.parse(fs.readFileSync(P.issueValidation, "utf8"))).toEqual(r.validation);
    everyLineIsIssue(w);
    // The validator was given the context in memory and this run's evidence and the file's date.
    expect(w.judged).toHaveLength(1);
    expect(w.judged[0]!.inputs.fileDate).toBe(CTX.date);
    expect(w.judged[0]!.inputs.evidence).toEqual(r.evidence);
  });

  it("IS2 the call is the English pass's: its tool list and mode, never widened", async () => {
    const w = stageWorld();
    w.fake(issue(okDraft()));
    await w.run();
    const argv = w.calls()[0]!.argv;
    expect(argv[argv.indexOf("--tools") + 1]).toBe(ENGLISH_PASS.tools.join(","));
    expect(argv).toContain("--permission-mode");
    expect(argv[argv.indexOf("--permission-mode") + 1]).toBe("dontAsk");
  });

  it("IS3 a stale draft is deleted before the call, a folder left at its path too: a pass that writes none is E_AGENT", async () => {
    const w = stageWorld();
    const P = runPaths(w.repo, CTX.date);
    fs.mkdirSync(P.issueDraft, { recursive: true });
    fs.writeFileSync(path.join(P.issueDraft, "leftover"), "x");
    w.fake({ mode: "ok", issue: { mode: "nodraft" } });
    const r = await w.run();
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.cause).toBe("E_AGENT");
    expect(r.draft).toBeNull();
    expect(r.attempted).toBe(true);
    expect(r.repairs).toBe(0);
    expect(r.validation).toBeNull();
    expect(r.evidence).toBeNull();
    expect(fs.existsSync(P.issueDraft)).toBe(false);
    expect(w.judged).toEqual([]);
    expect(w.lines).toContain(ISSUE_LINES.noDraft);
    everyLineIsIssue(w);
  });

  it("IS4 a stale draft file of an earlier run is never judged: the file the pass writes replaces it", async () => {
    const w = stageWorld();
    const P = runPaths(w.repo, CTX.date);
    fs.mkdirSync(path.dirname(P.issueDraft), { recursive: true });
    fs.writeFileSync(P.issueDraft, asText(weekOf("HARD")));
    w.fake(issue(weekOf("fresh")));
    const r = await w.run();
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.draft.week).toBe("fresh");
  });

  it("IS5 the stop causes of the first call: a sandbox breach, a lost sign-in and the usage limit stop the stage with no check and no repair", async () => {
    const cases: [string, string][] = [["mcp", "E_SANDBOX"], ["auth", "E_AUTH"], ["limit", "E_LIMIT"]];
    for (const [mode, cause] of cases) {
      const w = stageWorld();
      w.fake({ mode: "ok", issue: { mode, draft: okDraft() } as FakeAgentConfig["issue"] });
      const r = await w.run();
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.cause).toBe(cause);
      expect(r.attempted).toBe(true);
      expect(r.repairs).toBe(0);
      expect(r.transcripts).toHaveLength(1);
      expect(w.judged).toEqual([]);
      expect(w.calls()).toHaveLength(1);
      expect(w.scrubbed).toHaveLength(1);
      everyLineIsIssue(w);
    }
  });

  it("IS6 a call that timed out with no draft is E_TIMEOUT, and one that timed out with a draft goes on to the check", async () => {
    const hung = stageWorld();
    hung.fake({ mode: "ok", issue: { mode: "hang" } });
    const a = await hung.run({ clock: { ...hung.input().clock, firstCallMs: 700 } });
    expect(a.ok).toBe(false);
    if (!a.ok) {
      expect(a.cause).toBe("E_TIMEOUT");
      expect(a.attempted).toBe(true);
    }
    expect(hung.lines.some((l) => l.startsWith("Issue: timed out after "))).toBe(true);
    // A draft already on disk when the call ends is the outcome, whatever the exit: the fake's "crash" writes it and dies with no result event.
    const crashed = stageWorld();
    crashed.fake({ mode: "ok", issue: { mode: "crash", draft: okDraft() } as FakeAgentConfig["issue"] });
    const b = await crashed.run();
    expect(b.ok).toBe(true);
  });

  it("IS7 one repair: the draft with a hard error is resumed in the same session with REPAIR-ISSUE.md and the findings, and the second check clears it", async () => {
    const w = stageWorld();
    w.fake({ mode: "ok", issue: { mode: "ok", draft: weekOf("HARD"), repairs: [weekOf("fixed")] } as FakeAgentConfig["issue"] });
    const r = await w.run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.draft.week).toBe("fixed");
    expect(r.repairs).toBe(1);
    expect(r.droppedRepair).toBe(false);
    expect(r.transcripts).toHaveLength(2);
    const calls = w.calls();
    expect(calls).toHaveLength(2);
    const repairArgv = calls[1]!.argv;
    expect(repairArgv[repairArgv.indexOf("--resume") + 1]).toBe("11111111-2222-3333-4444-555555555555");
    expect(repairArgv).not.toContain("--session-id");
    const repairPrompt = w.prompts()[1]!;
    expect(repairPrompt).toContain("Repair the issue draft");
    expect(repairPrompt).toContain('"code": "ISSUE_SECTIONS"');
    expect(repairPrompt).toContain(path.join(w.repo, "drafts", `${CTX.date}.issue.json`));
    const P = runPaths(w.repo, CTX.date);
    expect(w.scrubbed).toEqual([issueTranscript(P), issueTranscript(P, 1)]);
    expect(fs.existsSync(issueTranscript(P, 1))).toBe(true);
    expect(w.judged).toHaveLength(2);
    everyLineIsIssue(w);
    expect(w.lines.filter((l) => l.startsWith("Issue: repair 1 for 1 error"))).toHaveLength(1);
  });

  it("IS8 the repair's fetch budget is what the first call left: the budget minus the WebFetch calls so far", async () => {
    const w = stageWorld();
    w.fake({ mode: "ok", issue: { mode: "ok", draft: weekOf("HARD"), repairs: [weekOf("fixed")], fetches: ["https://example.org/a", "https://example.org/b"] } as FakeAgentConfig["issue"] });
    await w.run();
    const budget = CONFIG.run.budgets.issue_fetches;
    expect(w.prompts()[0]).toContain(`${budget} WebFetch calls`);
    // The fake reports its fetches again on the repair call, but the number the repair prompt names is what the first call left.
    expect(w.prompts()[1]).toContain(`within ${budget - 2} WebFetch calls`);
  });

  it("IS9 repairs that break a draft with a soft warning are dropped: ok with droppedRepair, the first draft, its own validation and evidence in the files", async () => {
    const w = stageWorld();
    const first = weekOf("SOFT");
    // Both rounds of the shipped budget (issue_repair_rounds 2) leave a hard error, so the first draft stands.
    w.fake({ mode: "ok", issue: { mode: "ok", draft: first, repairs: [weekOf("HARD"), weekOf("HARD")] } as FakeAgentConfig["issue"] });
    const r = await w.run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.droppedRepair).toBe(true);
    expect(r.draft).toEqual(first);
    expect(r.repairs).toBe(2);
    expect(r.validation.errors).toEqual([]);
    expect(r.validation.warnings.map((x) => x.code)).toEqual(["READING_LEVEL"]);
    const P = runPaths(w.repo, CTX.date);
    expect(JSON.parse(fs.readFileSync(P.issueValidation, "utf8"))).toEqual(r.validation);
    // drafts/D.issue.json holds the broken repair, not the draft that publishes (the field's documentation).
    expect((JSON.parse(fs.readFileSync(P.issueDraft, "utf8")) as { week: string }).week).toBe("HARD");
  });

  it("IS10 a hard error the repairs leave is E_VALIDATION with the last validation and evidence, repairs 2 (the shipped budget)", async () => {
    const w = stageWorld();
    w.fake({ mode: "ok", issue: { mode: "ok", draft: weekOf("HARD"), repairs: [weekOf("HARD"), weekOf("HARD")] } as FakeAgentConfig["issue"] });
    const r = await w.run();
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.cause).toBe("E_VALIDATION");
    expect(r.draft).toBeNull();
    expect(r.repairs).toBe(CONFIG.run.budgets.issue_repair_rounds);
    expect(r.repairs).toBe(2);
    expect(r.attempted).toBe(true);
    expect(r.validation?.errors).toHaveLength(1);
    expect(r.evidence).not.toBeNull();
    expect(r.droppedRepair).toBe(false);
    expect(r.transcripts).toHaveLength(3);
    expect(w.calls()).toHaveLength(3);
  });

  it("IS10b a second round puts right what the first repair broke: ok, repairs 2, nothing dropped (the Kobol rehearsal's Saturday)", async () => {
    const w = stageWorld();
    // The first repair joins two sentences and leaves a hard error; the second, told that error, splits them again.
    w.fake({ mode: "ok", issue: { mode: "ok", draft: weekOf("HARD"), repairs: [weekOf("HARD"), weekOf("fixed")] } as FakeAgentConfig["issue"] });
    const r = await w.run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.repairs).toBe(2);
    expect(r.droppedRepair).toBe(false);
    expect((r.draft as { week: string }).week).toBe("fixed");
    expect(r.validation.errors).toEqual([]);
    expect(r.transcripts).toHaveLength(3);
  });

  it("IS11 no repair time: a hard error is E_VALIDATION with one agent call and repairs 0", async () => {
    const w = stageWorld();
    w.fake(issue(weekOf("HARD")));
    const r = await w.run({ clock: { ...w.input().clock, repairBudgetMs: () => 0 } });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.cause).toBe("E_VALIDATION");
    expect(r.repairs).toBe(0);
    expect(w.calls()).toHaveLength(1);
  });

  it("IS12 at or past the stage's end no repair starts whatever the budget says, and a repair's timeout is the budget asked just before it", async () => {
    const late = stageWorld();
    late.fake(issue(weekOf("HARD")));
    const base1 = late.input();
    const jumping = (async (...args: Parameters<typeof realRunAgent>) => {
      const r = await realRunAgent(...args);
      late.clock.jump(30 * 60_000);
      return r;
    }) as typeof realRunAgent;
    const a = await late.run({ deps: { ...base1.deps, runAgent: jumping }, clock: { ...base1.clock, repairBudgetMs: () => 6 * 60_000 } });
    expect(a.ok).toBe(false);
    if (!a.ok) {
      expect(a.cause).toBe("E_VALIDATION");
      expect(a.repairs).toBe(0);
    }
    expect(late.calls()).toHaveLength(1);
    // A repair's timeout: the stand-in reads the options it is given.
    const seen: { timeoutMs: number; resume?: string }[] = [];
    const w = stageWorld();
    w.fake({ mode: "ok", issue: { mode: "ok", draft: weekOf("HARD"), repairs: [weekOf("fixed")] } as FakeAgentConfig["issue"] });
    const b0 = w.input();
    const spy = (async (prompt: string, cfg: AgentConfig, opts: Parameters<typeof realRunAgent>[2]) => {
      seen.push({ timeoutMs: opts.timeoutMs, resume: opts.resume });
      return realRunAgent(prompt, cfg, opts);
    }) as typeof realRunAgent;
    await w.run({ deps: { ...b0.deps, runAgent: spy }, clock: { ...b0.clock, repairBudgetMs: () => 123_456 } });
    expect(seen.map((s) => s.timeoutMs)).toEqual([16 * 60_000, 123_456]);
    expect(seen[0]!.resume).toBeUndefined();
    expect(seen[1]!.resume).toBe("11111111-2222-3333-4444-555555555555");
  });

  it("IS13 a stopped repair fails the stage with its code, even when the draft before it was clean of errors", async () => {
    const modes: [string, string][] = [["mcp", "E_SANDBOX"], ["auth", "E_AUTH"], ["limit", "E_LIMIT"]];
    for (const [mode, cause] of modes) {
      const w = stageWorld();
      w.fake({ mode: "ok", issue: { mode: "ok", draft: weekOf("SOFT"), resumeMode: mode } as FakeAgentConfig["issue"] });
      const r = await w.run();
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.cause).toBe(cause);
      expect(r.repairs).toBe(1);
      expect(r.transcripts).toHaveLength(2);
      expect(r.attempted).toBe(true);
      expect(w.scrubbed).toHaveLength(2);
      // The first check was clean of errors, and its files stay as it left them.
      expect(r.validation?.errors).toEqual([]);
      expect(w.judged).toHaveLength(1);
      expect(w.lines.some((l) => l.startsWith("Issue: repair 1: agent"))).toBe(true);
    }
  });

  it("IS14 the agent time adds up the clock's time of both calls, and the transcripts are the calls' own", async () => {
    const w = stageWorld();
    w.fake({ mode: "ok", issue: { mode: "ok", draft: weekOf("HARD"), repairs: [weekOf("fixed")] } as FakeAgentConfig["issue"] });
    const b0 = w.input();
    let n = 0;
    const slow = (async (...args: Parameters<typeof realRunAgent>) => {
      const r = await realRunAgent(...args);
      w.clock.jump(n++ === 0 ? 90_000 : 30_000);
      return r;
    }) as typeof realRunAgent;
    const r = await w.run({ deps: { ...b0.deps, runAgent: slow } });
    expect(r.ok).toBe(true);
    expect(r.agentMs).toBeGreaterThanOrEqual(120_000);
    expect(r.agentMs).toBeLessThan(135_000);
    expect(w.lines.some((l) => l.includes("90 s"))).toBe(true);
    expect(w.lines.some((l) => l.includes("30 s"))).toBe(true);
  });

  it("IS15 the transcripts' fetches are in the evidence: a fetched page is 'fetched' and a searched one 'search'; a repair's too", async () => {
    const w = stageWorld();
    w.fake({
      mode: "ok",
      issue: { mode: "ok", draft: weekOf("HARD"), repairs: [weekOf("fixed")], fetches: ["https://example.org/seen"] } as FakeAgentConfig["issue"],
    });
    const r = await w.run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const key = normalizeUrl("https://example.org/seen");
    expect(r.evidence.urls).toContain(key);
    expect(r.evidence.fetched).toContain(key);
    expect(r.evidence.seen_as[key]).toBe("fetched");
  });

  it("IS16 the snapshot round: the validator's cited pages with no text are read once, with the round's deadline, and the hashes and the evidence carry them", async () => {
    const w = stageWorld();
    const url = LEARN_URL;
    const draft = okDraft({ learn: { id: null, new: newLearn() } });
    w.fake({ mode: "ok", issue: { mode: "ok", draft, repairs: [{ ...draft, week: "fixed" }] } as FakeAgentConfig["issue"] });
    // The first check fails the stand-in (week "HARD") only by the week; here the draft is clean, so no repair, and one round serves.
    const b0 = w.input();
    const r = await w.run({ deps: { ...b0.deps, issueCitedUrls: () => [url] } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(w.snapshotCalls).toHaveLength(1);
    expect(w.snapshotCalls[0]!.urls).toEqual([url]);
    // The deadline is the clock's snapshot deadline on the real clock: about three minutes ahead.
    const ahead = w.snapshotCalls[0]!.deadline - Date.now();
    expect(ahead).toBeGreaterThan(2.9 * 60_000);
    expect(ahead).toBeLessThanOrEqual(3 * 60_000);
    const key = normalizeUrl(url);
    expect(r.evidence.texts[key]).toBe(SNAP_TEXT);
    expect(r.evidence.fetched).toContain(key);
    expect(r.snapshots).toEqual({ [key]: { sha256: "b".repeat(64), fetched_at: "2026-10-31T03:30:00+08:00" } });
    // The stage's lines tell the snapshot round's own lines apart from the filing pass's.
    everyLineIsIssue(w);
  });

  it("IS17 a page whose text the transcript already gave the validator is not read again, and no round starts at or past the stage's end", async () => {
    const w = stageWorld();
    const draft = okDraft({ learn: { id: null, new: newLearn() } });
    w.fake({ mode: "ok", issue: { mode: "ok", draft } as FakeAgentConfig["issue"] });
    const b0 = w.input();
    const jump = (async (...args: Parameters<typeof realRunAgent>) => {
      const r = await realRunAgent(...args);
      w.clock.jump(26 * 60_000);
      return r;
    }) as typeof realRunAgent;
    const r = await w.run({ deps: { ...b0.deps, runAgent: jump, issueCitedUrls: () => [LEARN_URL] } });
    expect(w.snapshotCalls).toEqual([]);
    expect(r.ok).toBe(true);
    expect(w.lines).toContain(ISSUE_LINES.noSnapshotTime);
  });

  it("IS18 the issue's own contentDir is read for the stored records, and a folder that is a file is E_VALIDATION with no repair", async () => {
    const w = stageWorld();
    fs.writeFileSync(path.join(w.base, "content"), "a file");
    w.fake(issue(okDraft()));
    const r = await w.run();
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.cause).toBe("E_VALIDATION");
    expect(r.repairs).toBe(0);
    expect(r.validation?.errors.map((e) => e.code)).toEqual(["RULE_ERROR"]);
    expect(w.calls()).toHaveLength(1);
  });

  it("IS19 --simulate-issue-failure with a draft that validates is E_SIMULATED, keeping the validation and the evidence; with none it changes nothing", async () => {
    const w = stageWorld();
    w.fake(issue(okDraft()));
    const r = await w.run({ simulateFailure: true });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.cause).toBe("E_SIMULATED");
    expect(r.draft).toBeNull();
    expect(r.validation).not.toBeNull();
    expect(r.evidence).not.toBeNull();
    expect(r.droppedRepair).toBe(false);
    const bad = stageWorld();
    bad.fake(issue(weekOf("HARD")));
    const b = await bad.run({ simulateFailure: true, clock: { ...bad.input().clock, repairBudgetMs: () => 0 } });
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.cause).toBe("E_VALIDATION");
  });

  it("IS20 the clock guards: no first-call time, or a start at or past the end, is E_TIMEOUT before any call", async () => {
    const a = stageWorld();
    a.fake(issue(okDraft()));
    const r1 = await a.run({ clock: { ...a.input().clock, firstCallMs: 0 } });
    expect(r1.ok).toBe(false);
    if (!r1.ok) {
      expect(r1.cause).toBe("E_TIMEOUT");
      expect(r1.attempted).toBe(false);
      expect(r1.transcripts).toEqual([]);
      expect(r1.agentMs).toBe(0);
    }
    expect(a.calls()).toEqual([]);
    expect(a.lines).toEqual([ISSUE_LINES.noTime]);
    const b = stageWorld();
    b.fake(issue(okDraft()));
    const r2 = await b.run({ clock: { ...b.input().clock, issueEnd: b.clock() } });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.cause).toBe("E_TIMEOUT");
    expect(b.calls()).toEqual([]);
  });

  it("IS21 an unexpected error is caught, logged on one line and returned as E_INTERNAL, never thrown", async () => {
    // A prompt file that is missing.
    const a = stageWorld();
    fs.rmSync(path.join(a.repo, "routine", "PROMPT-ISSUE.md"));
    const r1 = await a.run();
    expect(r1.ok).toBe(false);
    if (!r1.ok) {
      expect(r1.cause).toBe("E_INTERNAL");
      expect(r1.attempted).toBe(false);
    }
    expect(a.lines).toHaveLength(1);
    expect(a.lines[0]).toMatch(/^Issue: stopped by an unexpected error \(/);
    // A validator that throws: the call was made, so `attempted` is true, and the transcript was scrubbed.
    const b = stageWorld();
    b.fake(issue(okDraft()));
    const b0 = b.input();
    const r2 = await b.run({ deps: { ...b0.deps, validateIssueDraft: () => { throw new Error("the validator threw"); } } });
    expect(r2.ok).toBe(false);
    if (!r2.ok) {
      expect(r2.cause).toBe("E_INTERNAL");
      expect(r2.attempted).toBe(true);
      expect(r2.transcripts).toHaveLength(1);
    }
    expect(b.scrubbed).toHaveLength(1);
    // A context for another day than the run's.
    const c = stageWorld();
    const r3 = await c.run({ context: { ...clone(CTX), date: "2026-11-07" } });
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.cause).toBe("E_INTERNAL");
    expect(c.calls()).toEqual([]);
    for (const l of [...a.lines, ...b.lines, ...c.lines]) {
      expect(l.startsWith("Issue: ")).toBe(true);
      expect(l.includes("\n")).toBe(false);
    }
  });

  it("IS22 the token is scrubbed from the transcript when the agent call throws, before the stage returns", async () => {
    const w = stageWorld();
    const b0 = w.input();
    const boom = (async () => {
      throw new Error("spawn failed");
    }) as unknown as typeof realRunAgent;
    const r = await w.run({ deps: { ...b0.deps, runAgent: boom } });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.cause).toBe("E_INTERNAL");
      expect(r.attempted).toBe(true);
    }
    expect(w.scrubbed).toEqual([issueTranscript(runPaths(w.repo, CTX.date))]);
  });

  it("IS23 the stage writes nothing under the content folder, nor the status record, nor the two context files", async () => {
    const w = stageWorld();
    w.fake({ mode: "ok", issue: { mode: "ok", draft: weekOf("HARD"), repairs: [weekOf("fixed")] } as FakeAgentConfig["issue"] });
    await w.run();
    const P = runPaths(w.repo, CTX.date);
    expect(fs.existsSync(path.join(w.base, "content"))).toBe(false);
    expect(fs.existsSync(P.issueContextCopy)).toBe(false);
    expect(fs.existsSync(P.issueContextLog)).toBe(false);
    expect(fs.existsSync(P.statusMirror)).toBe(false);
    const written = fs.readdirSync(path.join(w.repo, "logs")).sort();
    expect(written).toEqual([
      `${CTX.date}.issue-1-repair-1.jsonl`, `${CTX.date}.issue-1-repair-1.jsonl.stderr`, `${CTX.date}.issue-1.jsonl`, `${CTX.date}.issue-1.jsonl.stderr`,
      `${CTX.date}.issue-evidence.json`, `${CTX.date}.issue-validation.json`,
    ].sort());
  });

  it("IS24 a quiet week and a context with no stored Learn piece run the same way", async () => {
    for (const name of ["quiet", "no-stored", "old-week"] as const) {
      const ctx = issueFixtureContext(name);
      const w = stageWorld(ctx);
      w.fake(issue(issueDraftFor(ctx)));
      const r = await w.run();
      expect(r.ok, name).toBe(true);
    }
  });

  it("IS25 the stage's result shape: every field of both forms is there", async () => {
    const w = stageWorld();
    w.fake(issue(okDraft()));
    const ok = await w.run();
    expect(Object.keys(ok).sort()).toEqual(["agentMs", "attempted", "cause", "draft", "droppedRepair", "evidence", "ok", "repairs", "snapshots", "transcripts", "validation"]);
    const bad = stageWorld();
    bad.fake({ mode: "ok", issue: { mode: "nodraft" } });
    const failed = await bad.run();
    expect(Object.keys(failed).sort()).toEqual(Object.keys(ok).sort());
  });
});

// ── issueValidateLoop() with the real issue validator ────────────────────────────────────────────

describe("issueValidateLoop over the real issue validator and the busy sample (SPEC section 8.2 stage 9a, section 8.6)", () => {
  const SAMPLE_DIR = path.join(root, "fixtures", "site-content");
  const w = saturdayWorld();
  const sampleContext = issueContextOf(w);
  /**
   * A copy of the busy sample without the correction that names its issue of 2026-10-31 (as `saturdayWorld()` leaves it out): the loop hands the validator
   * the whole stored world of this folder, whose in-memory build refuses to replace an issue a correction names (ISSUE_CORRECTED).
   */
  const uncorrectedSample = (): string => {
    const copy = new SampleCopy(SITE_BUSY_DIR);
    dirs.push(copy.dir);
    copy.editJson("corrections.json", (f) => { f.corrections = f.corrections.filter((c: { issue_id: string | null }) => c.issue_id !== SATURDAY); });
    return copy.dir;
  };
  const sampleInputs = (contentDir: string = uncorrectedSample()) => ({ context: clone(sampleContext), metrics: sampleMetrics(), config: sampleConfig(), contentDir });
  const realFake = (draft: unknown, steps: unknown[] = []): Fake => {
    const f = fake(draft, steps);
    f.io.evidence = () => issueEvidenceOf(w, sampleContext);
    return f;
  };

  it("IR1 the sample issue's own words, written as a draft, pass the real validator with no repair", async () => {
    const f = realFake(validIssueDraft(w));
    const out = await issueValidateLoop(sampleInputs(), f.io, state());
    expect(out.result.errors.map((e) => `${e.code} ${e.path}`)).toEqual([]);
    expect(out.ok).toBe(true);
    expect(out.repairs).toBe(0);
    expect(out.draft?.date).toBe(SATURDAY);
    expect(f.repairs).toEqual([]);
    expect(f.validations).toHaveLength(1);
  });

  it("IR2 a development for an id that is no finding is a REF_UNKNOWN error, repaired once, and the repaired draft stands", async () => {
    const bad = validIssueDraft(w, { developments: [{ finding_id: "math-2026-9999", text: "A result nobody filed. Its makers say it is new." }] });
    const f = realFake(bad, [validIssueDraft(w)]);
    const out = await issueValidateLoop(sampleInputs(), f.io, state());
    expect(f.repairs).toHaveLength(1);
    expect(f.repairs[0]!.issues.length).toBeGreaterThan(0);
    expect(f.repairs[0]!.issues.every((i) => i.severity === "error" || ["WORDS", "READING_LEVEL", "REPORT_UPHELD"].includes(i.code))).toBe(true);
    expect(f.repairs[0]!.issues.map((i) => i.code)).toContain("REF_UNKNOWN");
    expect(out.ok).toBe(true);
    expect(out.repairs).toBe(1);
    expect(out.result.errors).toEqual([]);
  });

  it("IR3 a draft that is not JSON is one SCHEMA issue at the file and a repair may fix it", async () => {
    const f = realFake(undefined, [validIssueDraft(w)]);
    const out = await issueValidateLoop(sampleInputs(), f.io, state());
    expect(f.repairs.map((r) => r.issues.map((i) => `${i.code} ${i.path}`))).toEqual([["SCHEMA (file)"]]);
    expect(out.ok).toBe(true);
    expect(out.repairs).toBe(1);
  });

  it("IR4 the planted token in the draft is a CANARY error the loop would repair", async () => {
    const f = realFake(validIssueDraft(w, { week: `${validIssueDraft(w).week} ${CANARY_TOKEN}` }), []);
    const out = await issueValidateLoop(sampleInputs(), f.io, state(0));
    expect(out.ok).toBe(false);
    expect(out.result.errors.map((e) => e.code)).toContain("CANARY");
  });

  it("IR5 the whole stored world reaches the validator, so the in-memory build runs: the sample's own issue, which a correction names, is refused as a RULE_ERROR", async () => {
    const f = realFake(validIssueDraft(w));
    const out = await issueValidateLoop(sampleInputs(SAMPLE_DIR), f.io, state(0));
    expect(out.ok).toBe(false);
    expect(out.unjudged).toBe(false);
    const e = out.result.errors.find((x) => x.code === "RULE_ERROR" && x.path === "(engine)");
    expect(e?.message).toContain("ISSUE_CORRECTED");
  });

  it("IR6 the world is read when the day file D is stored and not otherwise, and the validator is handed that world", async () => {
    const calls: JudgeCall[] = [];
    const withDay = sampleInputs();
    await issueValidateLoop(withDay, realFake(validIssueDraft(w)).io, state(0), { validate: judge(calls) });
    const given = calls[0]!.inputs.world;
    expect(given?.briefs.some((b) => b.date === SATURDAY)).toBe(true);
    expect(given?.issues?.some((i) => i.id === SATURDAY)).toBe(true);
    // No day file D in the folder, no world: the pure checks still run.
    const copy = new SampleCopy(SITE_BUSY_DIR);
    dirs.push(copy.dir);
    copy.remove(`briefs/${SATURDAY}.json`);
    await issueValidateLoop(sampleInputs(copy.dir), realFake(validIssueDraft(w)).io, state(0), { validate: judge(calls) });
    expect(calls[1]!.inputs.world).toBeNull();
    // A folder that does not exist: no stored records and no world.
    await issueValidateLoop(loopInputs(), fake(okDraft()).io, state(0), { validate: judge(calls) });
    expect(calls[2]!.inputs.stored).toBeNull();
    expect(calls[2]!.inputs.world).toBeNull();
  });

  it("IR7 a record of the world that cannot be read is one RULE_ERROR at (stored records), unjudged, with no repair, as for the stored records", async () => {
    const copy = new SampleCopy(SITE_BUSY_DIR);
    dirs.push(copy.dir);
    copy.writeRaw("reports.json", "this is not JSON");
    const f = realFake(validIssueDraft(w), [validIssueDraft(w)]);
    const out = await issueValidateLoop(sampleInputs(copy.dir), f.io, state(1));
    expect(out.ok).toBe(false);
    expect(out.unjudged).toBe(true);
    expect(out.repairs).toBe(0);
    expect(f.repairs).toEqual([]);
    expect(out.result.errors.map((e) => `${e.code} ${e.path}`)).toEqual(["RULE_ERROR (stored records)"]);
  });

});
