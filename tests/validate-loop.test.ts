// scripts/lib/validate-loop.ts (SPEC §8.2 stage 7, §4.11, §4.12 "Stored records"): the English validate loop as a state machine with its I/O
// injected. Each case runs the real `validateDay()` over the day draft and the filing context of the fixture world (fixtures/src/day.ts) with a
// fake io (a draft file that a "repair" rewrites, a snapshot step that adds a page's text, a clock-free repair budget). Cyber's
// tests/validate-loop.test.ts at the fork commit 3ced1fb, adapted:
// its soft pass and gated draft are not here (this spec has no step that drops a finding), and the cases for stored records, the stored-record
// fault, the repair on a soft warning alone, the earlier run of an edition and the filing context the loop refuses to judge without are new.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { dayDraft, dayDraftInputs } from "@/fixtures/src/day";
import { editionContext } from "@/fixtures/src/inputs";
import { worldState } from "@/fixtures/src/site";
import { jsonText } from "@/lib/json";
import { Finding } from "@/lib/schema/finding";
import type { DraftDay } from "@/lib/schema/draft";
import type { Evidence } from "@/lib/schema/misc";
import type { StoredRecords } from "@/lib/rules/types";
import { normalizeUrl } from "@/lib/urls";
import { snapshotTargets } from "@/scripts/lib/snapshot";
import { validateDay, type ValidationIssue, type ValidationResult } from "@/lib/validate";
import { P3_LIMITS } from "@/scripts/lib/clock";
import { readStoredRecords } from "@/scripts/validate";
import { contextFindingIds } from "@/lib/rules/views";
import { LINES } from "@/scripts/lib/run-lines";
import {
  beforeEarlierRun, findingsOf, readDraftFile, repairBudget, softGatesOf, validateLoop, type DraftRead, type ValidateLoopInputs, type ValidateLoopIo, type ValidateLoopState,
} from "@/scripts/lib/validate-loop";

const D = "2026-10-14";
const FILE = `drafts/${D}.json`;
const clone = <T>(v: T): T => structuredClone(v);

const all = dayDraftInputs();
const { evidence: fixtureEvidence, ...rest } = all;
const baseEvidence: Evidence = fixtureEvidence!;

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "ut-vloop-"));
  dirs.push(d);
  return d;
};

/** A content folder that does not exist: the loop then sees the stored records through the context alone (`readStoredRecords()` gives null). */
const NO_CONTENT = path.join(os.tmpdir(), "ut-vloop-no-such-folder");
const inputsFor = (contentDir = NO_CONTENT): ValidateLoopInputs => ({ ...clone(rest), contentDir });

const valid = (): DraftDay => dayDraft();
/** A draft with one hard error (SCHEMA: `items` is no list), a second kind (NO_EM_DASH) and one with a soft warning only (REPORT_UPHELD). */
const schemaBad = (): unknown => ({ ...valid(), items: "none" });
const EM = String.fromCharCode(0x2014);
const withDash = (d: DraftDay): DraftDay => {
  d.returning[0]!.update = `${d.returning[0]!.update.replace(/\.$/, "")} ${EM} and more.`;
  return d;
};
/** The correction for the upheld report is gone: the one warning REPORT_UPHELD, which no hard rule answers. */
const withoutUpheld = (d: DraftDay): DraftDay => {
  d.corrections.pop();
  return d;
};
const dashBad = (): unknown => withDash(valid());
const softOnly = (): unknown => withoutUpheld(valid());
/** A draft with a hard error (NO_EM_DASH) and a soft-gate warning (REPORT_UPHELD) at once. */
const mixedBad = (): unknown => withDash(withoutUpheld(valid()));

const UNPARSABLE = Symbol("unparsable");
type Step = unknown;

interface Fake {
  io: ValidateLoopIo;
  lines: string[];
  repairs: { round: number; issues: ValidationIssue[] }[];
  validations: ValidationResult[];
  calls: string[];
  snapshotted: string[][];
  /** The evidence the fake holds now. */
  evidence: Evidence;
  held: { url: string }[];
}

/**
 * `first` is drafts/D.json at the start; each repair writes the next of `after` (or leaves the file as it is). A snapshot round holds the
 * pages it was asked for and, with `restore`, gives back the text the fixture evidence has for each (a round that succeeds); without it the
 * evidence stays as it was (a round that failed) and the held pages only end the pack's "unseen".
 */
function fake(first: Step, after: Step[] = [], o: { budgetMs?: () => number; evidence?: Evidence; onRepair?: () => void; restore?: boolean } = {}): Fake {
  let current: Step = first;
  const queue = [...after];
  const f: Fake = { lines: [], repairs: [], validations: [], calls: [], snapshotted: [], evidence: o.evidence ?? clone(baseEvidence), held: [], io: undefined as unknown as ValidateLoopIo };
  f.io = {
    readDraft: (): DraftRead => (current === UNPARSABLE ? { ok: false, error: "is not JSON (Unexpected token } in JSON at position 12)" } : { ok: true, value: clone(current) }),
    snapshot: async (urls) => {
      f.calls.push("snapshot");
      f.snapshotted.push([...urls]);
      for (const url of urls) {
        const key = normalizeUrl(url);
        if (o.restore && Object.hasOwn(baseEvidence.texts, key)) f.evidence.texts[key] = baseEvidence.texts[key]!;
        f.held.push({ url });
      }
    },
    snapshots: () => f.held,
    evidence: () => {
      f.calls.push("evidence");
      return clone(f.evidence);
    },
    repair: async (round, issues) => {
      f.calls.push(`repair ${round}`);
      f.repairs.push({ round, issues: [...issues] });
      o.onRepair?.();
      if (queue.length) current = queue.shift()!;
    },
    repairBudgetMs: () => (o.budgetMs ? o.budgetMs() : 6 * 60_000),
    log: (l) => f.lines.push(l),
    writeValidation: (r) => f.validations.push(r),
  };
  return f;
}
const st = (repairsUsed = 0, maxRepairs = 2): ValidateLoopState => ({ repairsUsed, maxRepairs });
const codes = (xs: readonly { code: string }[]): string[] => xs.map((x) => x.code);
const line = (attempt: number, r: Pick<ValidationResult, "errors" | "warnings">): string => LINES.validation(attempt, r.errors.length, r.warnings.length, softGatesOf(r).length);

/** The pages the first check asks the snapshot step for, as the real `snapshotTargets()` lists them for a draft with the fixture evidence. */
const T0 = (draft: unknown = valid()): string[] => snapshotTargets(draft, baseEvidence, rest.config, []);

/** What `validateDay()` says of a draft with the fixture inputs and no stored records: the loop's own first check must agree. */
const direct = (draft: unknown): ValidationResult => {
  const v = validateDay(draft, { ...clone(rest), evidence: clone(baseEvidence), stored: null });
  return { ok: v.ok, errors: v.errors, warnings: v.warnings, issues: v.issues };
};

describe("validateLoop: the checks and the rounds of repair (SPEC §8.2 stage 7)", () => {
  it("V1 a valid draft passes at once: one check, no snapshot, no repair, the validation written and logged", async () => {
    const f = fake(valid());
    const out = await validateLoop(1, inputsFor(), f.io, st());
    const want = direct(valid());
    expect(want.errors).toEqual([]);
    expect(out.ok).toBe(true);
    expect(out.draft).toEqual(valid());
    expect(out.repairs).toBe(0);
    expect(out.result).toEqual(want);
    expect(out.issues).toEqual([...want.errors, ...want.warnings]);
    expect(f.validations).toEqual([want]);
    expect(f.lines).toEqual([line(1, want)]);
    // The fixture evidence has pages the pack alone showed: the first check takes one round for them (and the pages the type check lacks input for).
    expect(f.snapshotted).toEqual([T0()]);
    expect(f.snapshotted[0]!.length).toBeGreaterThan(0);
    expect(f.calls).toEqual(["evidence", "snapshot", "evidence"]);
    expect(f.repairs).toEqual([]);
    const d = valid();
    expect(out.softGates).toEqual({ checked: d.items.length, dropped: 0, by_code: {} });
  });

  it("V2 a hard error starts round 1 with the errors; the repaired draft passes and the loop stops", async () => {
    const f = fake(schemaBad(), [valid()]);
    const state = st();
    const out = await validateLoop(1, inputsFor(), f.io, state);
    const bad = direct(schemaBad());
    expect(codes(bad.errors)).toContain("SCHEMA");
    expect(out.ok).toBe(true);
    expect(out.draft).toEqual(valid());
    expect(out.repairs).toBe(1);
    expect(state.repairsUsed).toBe(1);
    expect(f.repairs).toEqual([{ round: 1, issues: [...bad.errors, ...softGatesOf(bad)] }]);
    expect(f.lines).toEqual([line(1, bad), LINES.repair(1, 1, bad.errors.length, softGatesOf(bad).length, codes([...bad.errors, ...softGatesOf(bad)])), line(1, direct(valid()))]);
    expect(f.validations).toHaveLength(2);
    expect(f.calls.filter((c) => c.startsWith("repair"))).toEqual(["repair 1"]);
    expect(f.calls.indexOf("repair 1")).toBeGreaterThan(f.calls.indexOf("snapshot"));
  });

  it("V3 a soft warning alone also starts round 1, with the warnings; a warning left after it spends no second round and the draft still publishes", async () => {
    const f = fake(softOnly(), []);
    const out = await validateLoop(1, inputsFor(), f.io, st());
    const soft = direct(softOnly());
    expect(soft.errors).toEqual([]);
    expect(codes(softGatesOf(soft))).toContain("REPORT_UPHELD");
    expect(f.repairs).toHaveLength(1);
    expect(f.repairs[0]!.round).toBe(1);
    expect(f.repairs[0]!.issues).toEqual(softGatesOf(soft));
    // The agent changed nothing: the warning is its honest "cannot clear", the draft stands, and there is no round 2.
    expect(out.repairs).toBe(1);
    expect(out.ok).toBe(true);
    expect(out.draft).not.toBeNull();
    expect(out.softGates.by_code).toEqual(Object.fromEntries([...new Set(codes(softGatesOf(soft)))].map((c) => [c, softGatesOf(soft).filter((w) => w.code === c).length])));
    expect(out.issues).toEqual([...soft.errors, ...soft.warnings]);
    expect(f.lines).toEqual([line(1, soft), LINES.repair(1, 1, 0, softGatesOf(soft).length, codes(softGatesOf(soft))), line(1, soft)]);
  });

  it("V4 a repair that clears the soft warning ends with no warning left", async () => {
    const f = fake(softOnly(), [valid()]);
    const out = await validateLoop(1, inputsFor(), f.io, st());
    expect(out.repairs).toBe(1);
    expect(out.softGates.by_code).toEqual({});
    expect(out.issues).toEqual([...direct(valid()).errors, ...direct(valid()).warnings]);
  });

  it("V5 round 2 runs when a hard error is left after round 1; two rounds of errors end the attempt unpublished", async () => {
    const f = fake(schemaBad(), [dashBad(), valid()]);
    const out = await validateLoop(1, inputsFor(), f.io, st());
    expect(out.ok).toBe(true);
    expect(out.repairs).toBe(2);
    expect(f.repairs.map((r) => r.round)).toEqual([1, 2]);
    expect(codes(f.repairs[1]!.issues)).toContain("NO_EM_DASH");
    expect(f.lines.filter((l) => l.startsWith("Attempt 1: ")).length).toBeGreaterThanOrEqual(3);
    // Two rounds that leave an error: no third round, ok false, no draft.
    const g = fake(schemaBad(), [dashBad(), schemaBad(), valid()]);
    const s = st();
    const out2 = await validateLoop(1, inputsFor(), g.io, s);
    expect(out2.ok).toBe(false);
    expect(out2.draft).toBeNull();
    expect(out2.repairs).toBe(2);
    expect(s.repairsUsed).toBe(2);
    expect(g.repairs).toHaveLength(2);
    expect(codes(out2.result.errors)).toContain("SCHEMA");
    expect(out2.issues).toEqual([...out2.result.errors, ...out2.result.warnings]);
  });

  it("V6 the rounds are counted across the attempt's loops: maxRepairs is shared, and none runs once it is used up", async () => {
    const one = fake(schemaBad(), [valid()]);
    const out = await validateLoop(1, inputsFor(), one.io, st(1, 2));
    expect(out.repairs).toBe(1);
    expect(out.ok).toBe(true);
    const none = fake(schemaBad(), [valid()]);
    const s = st(2, 2);
    const out2 = await validateLoop(1, inputsFor(), none.io, s);
    expect(out2.ok).toBe(false);
    expect(out2.repairs).toBe(0);
    expect(none.repairs).toEqual([]);
    expect(s.repairsUsed).toBe(2);
    expect(none.lines).toHaveLength(1);
    // A limit of 1 allows one round only.
    const lim = fake(schemaBad(), [dashBad(), valid()]);
    const out3 = await validateLoop(1, inputsFor(), lim.io, st(0, 1));
    expect(out3.repairs).toBe(1);
    expect(out3.ok).toBe(false);
  });

  it("V7 a round starts only while the repair budget is above 0, asked before each round", async () => {
    const f = fake(schemaBad(), [valid()], { budgetMs: () => 0 });
    const out = await validateLoop(1, inputsFor(), f.io, st());
    expect(out.ok).toBe(false);
    expect(out.repairs).toBe(0);
    expect(f.repairs).toEqual([]);
    // The budget runs out after round 1: round 2 is not started.
    let asked = 0;
    const g = fake(schemaBad(), [dashBad(), valid()], { budgetMs: () => (asked++ === 0 ? P3_LIMITS.repairMaxMs : 0) });
    const out2 = await validateLoop(1, inputsFor(), g.io, st());
    expect(out2.repairs).toBe(1);
    expect(out2.ok).toBe(false);
    expect(asked).toBe(2);
    // A soft warning alone is also held back by a budget of 0.
    const h = fake(softOnly(), [valid()], { budgetMs: () => 0 });
    const out3 = await validateLoop(1, inputsFor(), h.io, st());
    expect(out3.repairs).toBe(0);
    expect(out3.ok).toBe(true);
  });

  it("V8 a draft that is not JSON is one SCHEMA issue at (file), named for the file, which a repair may fix", async () => {
    const f = fake(UNPARSABLE, [valid()]);
    const out = await validateLoop(1, inputsFor(), f.io, st());
    expect(out.ok).toBe(true);
    expect(out.repairs).toBe(1);
    const first = f.validations[0]!;
    expect(first.ok).toBe(false);
    expect(first.errors).toHaveLength(1);
    expect(first.errors[0]).toMatchObject({ code: "SCHEMA", path: "(file)", severity: "error" });
    expect(first.errors[0]!.message).toBe(`${FILE} is not JSON (Unexpected token } in JSON at position 12).`);
    expect(first.errors[0]!.hint).toMatch(/^A draft is one UTF-8 JSON file in the shape of /);
    expect(f.calls[0]).toBe("repair 1"); // no evidence, snapshot or stored read for an unreadable file
    // With no repair left the attempt ends unpublished.
    const g = fake(UNPARSABLE);
    const out2 = await validateLoop(1, inputsFor(), g.io, st(2, 2));
    expect(out2).toMatchObject({ ok: false, draft: null, repairs: 0 });
    expect(out2.softGates.checked).toBe(0);
  });

  it("V9 a draft that fails its schema is judged by the validator, and `checked` counts the findings of the first draft that parsed", async () => {
    const f = fake(schemaBad(), [valid()]);
    const out = await validateLoop(1, inputsFor(), f.io, st());
    const d = valid();
    expect(out.softGates.checked).toBe(d.items.length);
    expect(out.softGates.dropped).toBe(0);
    const g = fake(softOnly(), []);
    const out2 = await validateLoop(1, inputsFor(), g.io, st());
    const first = softOnly() as DraftDay;
    expect(out2.softGates.checked).toBe(first.items.length);
  });

  it("V9b `checked` is the first draft that parsed, not the last: a repair that drops items does not change it", async () => {
    const first = softOnly() as DraftDay; // parses, and its soft warning starts a round of repair
    const shorter = valid();
    shorter.items = shorter.items.slice(0, 1);
    const f = fake(first, [shorter]);
    const out = await validateLoop(1, inputsFor(), f.io, st());
    expect(first.items.length).toBeGreaterThan(shorter.items.length);
    expect(f.repairs.length).toBeGreaterThanOrEqual(1);
    expect(f.validations.length).toBeGreaterThanOrEqual(2); // the check after the repair parsed a shorter draft
    expect(out.softGates.checked).toBe(first.items.length);
  });

  it("V2c the repair gets the errors first and then the soft-gate warnings, and each count in its line", async () => {
    const mixed = mixedBad();
    const first = direct(mixed);
    expect(first.errors.length).toBeGreaterThan(0);
    expect(softGatesOf(first).length).toBeGreaterThan(0);
    const f = fake(mixed, [valid()]);
    await validateLoop(1, inputsFor(), f.io, st());
    expect(f.repairs[0]!.issues).toEqual([...first.errors, ...softGatesOf(first)]);
    expect(f.lines[1]).toBe(LINES.repair(1, 1, first.errors.length, softGatesOf(first).length, codes([...first.errors, ...softGatesOf(first)])));
  });

  it("V2d a draft that parses but has a hard error left is not handed on: ok false, draft null", async () => {
    const f = fake(dashBad(), []);
    const out = await validateLoop(1, inputsFor(), f.io, st(2, 2));
    expect(out.result.errors.length).toBeGreaterThan(0);
    expect(out.ok).toBe(false);
    expect(out.draft).toBeNull();
    expect(out.result.errors.some((e) => e.code === "SCHEMA")).toBe(false); // it did parse
  });

  it("V10b a fault that is no unreadable store is thrown, not dressed as a RULE_ERROR", async () => {
    // A context that is the filing context by its format and holds nothing else is a fault of the run's inputs the validator cannot dress.
    await expect(validateLoop(1, { ...inputsFor(), context: { format: "day" } as never }, fake(valid()).io, st())).rejects.toThrow(TypeError);
  });

  it("V10c the loop judges a day against the filing context alone: a weekday context is one RULE_ERROR at (context), nothing judged, no repair, ok false", async () => {
    const f = fake(valid(), [valid()]);
    const out = await validateLoop(1, { ...inputsFor(), context: editionContext("weekday") }, f.io, st());
    expect(out.ok).toBe(false);
    expect(out.draft).toBeNull();
    expect(out.result.errors).toHaveLength(1);
    expect(out.result.errors[0]).toMatchObject({ code: "RULE_ERROR", path: "(context)" });
    expect(out.result.errors[0]!.message).toContain("filing context");
    expect(out.repairs).toBe(0);
    expect(f.repairs).toEqual([]);
    expect(f.calls).toEqual([]);
    expect(f.validations).toHaveLength(1);
  });

  it("V10 stored records that cannot be read are one RULE_ERROR at (stored records): nothing was judged, no repair, ok false", async () => {
    const file = path.join(tmp(), "not-a-folder");
    fs.writeFileSync(file, "x");
    const f = fake(valid(), [valid()]);
    const out = await validateLoop(1, inputsFor(file), f.io, st());
    expect(out.ok).toBe(false);
    expect(out.draft).toBeNull();
    expect(out.repairs).toBe(0);
    expect(f.repairs).toEqual([]);
    expect(out.result.errors).toHaveLength(1);
    expect(out.result.errors[0]).toMatchObject({ code: "RULE_ERROR", path: "(stored records)", severity: "error" });
    expect(out.result.errors[0]!.message).toMatch(/^The validator could not read its inputs \(Stored records: .* is not a folder/);
    expect(out.result.errors[0]!.hint).toMatch(/not in the draft/);
    expect(f.lines).toEqual([line(1, out.result)]);
    expect(f.validations).toHaveLength(1);
    expect(out.softGates.checked).toBe(0);
  });

  it("V11 the stored records are read afresh at each check: a record that a repair spoils is found by the check after it", async () => {
    const dir = tmp();
    const world = worldState("weekday");
    fs.mkdirSync(path.join(dir, "findings"), { recursive: true });
    for (const fi of world.findings) fs.writeFileSync(path.join(dir, "findings", `${fi.id}.json`), jsonText(fi, Finding));
    const named = "soc-2026-0145";
    expect(fs.existsSync(path.join(dir, "findings", `${named}.json`))).toBe(true);
    const f = fake(schemaBad(), [valid()], { onRepair: () => fs.writeFileSync(path.join(dir, "findings", `${named}.json`), "{ not json") });
    const out = await validateLoop(1, inputsFor(dir), f.io, st());
    expect(f.repairs).toHaveLength(1);
    expect(out.ok).toBe(false);
    expect(out.result.errors[0]).toMatchObject({ code: "RULE_ERROR", path: "(stored records)" });
    expect(out.result.errors[0]!.message).toContain(`findings/${named}.json`);
    expect(out.repairs).toBe(1);
    expect(f.lines.at(-1)).toBe(line(1, out.result));
    expect(f.validations).toHaveLength(2);
  });

  it("V12 a stored finding the draft names is checked against the stored record; one it does not name, with no brief in the window, is left unread", async () => {
    const dir = tmp();
    const world = worldState("weekday");
    fs.mkdirSync(path.join(dir, "findings"), { recursive: true });
    for (const fi of world.findings) fs.writeFileSync(path.join(dir, "findings", `${fi.id}.json`), jsonText(fi, Finding));
    // A file of a finding nothing wants, that is JSON but no finding: not checked against the schema.
    const unwanted = "math-2019-0001";
    expect(world.findings.map((x) => x.id)).not.toContain(unwanted);
    expect(JSON.stringify(valid())).not.toContain(unwanted);
    fs.writeFileSync(path.join(dir, "findings", `${unwanted}.json`), "{}");
    const f = fake(valid());
    const out = await validateLoop(1, inputsFor(dir), f.io, st());
    expect(out.result.errors.filter((e) => e.code === "RULE_ERROR")).toEqual([]);
    expect(out.ok).toBe(true);
  });

  it("V12b a finding the context lists, though the draft does not name it and no brief of the window shows it, is read too", async () => {
    const dir = tmp();
    const world = worldState("weekday");
    fs.mkdirSync(path.join(dir, "findings"), { recursive: true });
    const named = new Set(JSON.stringify(valid()).match(/[a-z]+-\d{4}-\d{4}/g) ?? []);
    const listed = contextFindingIds(rest.context);
    const only = world.findings.find((x) => listed.has(x.id) && !named.has(x.id));
    expect(only, "the sample context lists a finding the weekday draft does not name").toBeDefined();
    for (const fi of world.findings) {
      const stored = fi.id === only!.id ? { ...clone(fi), briefs: ["2026-04-01"], first_brief: "2026-04-01" } : fi; // far outside the 90 days before D
      fs.writeFileSync(path.join(dir, "findings", `${fi.id}.json`), jsonText(stored, Finding));
    }
    const ok = await validateLoop(1, inputsFor(dir), fake(valid()).io, st());
    expect(ok.result.errors.filter((e) => e.code === "RULE_ERROR")).toEqual([]);
    fs.writeFileSync(path.join(dir, "findings", `${only!.id}.json`), "{}"); // JSON, but no finding: only a wanted file is checked
    const bad = await validateLoop(1, inputsFor(dir), fake(valid()).io, st());
    expect(bad.ok).toBe(false);
    expect(bad.result.errors[0]).toMatchObject({ code: "RULE_ERROR", path: "(stored records)" });
    expect(bad.result.errors[0]!.message).toContain(`findings/${only!.id}.json`);
  });

  it("V13 the content folder's name in a message is `shown`, default content", async () => {
    const file = path.join(tmp(), "not-a-folder");
    fs.writeFileSync(file, "x");
    const a = await validateLoop(1, inputsFor(file), fake(valid()).io, st());
    expect(a.result.errors[0]!.message).toContain("Stored records: content is not a folder");
    const b = await validateLoop(1, { ...inputsFor(file), shown: "elsewhere/content" }, fake(valid()).io, st());
    expect(b.result.errors[0]!.message).toContain("Stored records: elsewhere/content is not a folder");
  });

  it("V14 an engine warning (INPUT_MISSING) alone starts no round and is no soft gate: not in the repair, not in the soft count of the line, not in by_code", async () => {
    const f = fake(valid(), [valid()]);
    const out = await validateLoop(1, { ...inputsFor(), pack: null }, f.io, st());
    expect(codes(out.result.warnings)).toEqual(["INPUT_MISSING"]);
    expect(out.result.errors).toEqual([]);
    expect(out.ok).toBe(true);
    expect(out.repairs).toBe(0);
    expect(f.repairs).toEqual([]);
    expect(out.softGates.by_code).toEqual({});
    expect(f.lines).toEqual([LINES.validation(1, 0, 1, 0)]);
    expect(out.issues).toEqual(out.result.warnings);
  });

  it("V15 `checked` counts the findings of the day: its items, there being no story (findingsOf)", async () => {
    const draft = valid();
    const out = await validateLoop(1, inputsFor(), fake(draft).io, st(2, 2));
    expect(findingsOf(draft)).toBe(draft.items.length);
    expect(out.softGates.checked).toBe(draft.items.length);
    expect(out.softGates.checked).toBeGreaterThan(0);
    // An item fewer is a finding fewer in the count, and a day with none counts none.
    const fewer = valid();
    fewer.items = fewer.items.slice(0, -1);
    expect(findingsOf(fewer)).toBe(draft.items.length - 1);
    expect(findingsOf({ ...valid(), items: [] })).toBe(0);
  });

  it("V16 by_code counts each code's warnings, and only the soft gates", async () => {
    const inputs = inputsFor();
    const upheld = inputs.context.reports.find((r) => r.status === "upheld")!;
    inputs.context.reports.push({ ...clone(upheld), id: "R-0099" });
    const draft = withoutUpheld(valid()); // the upheld report's correction is gone: one warning for each upheld report
    const out = await validateLoop(1, { ...inputs, pack: null }, fake(draft).io, st(2, 2));
    const upheldWarnings = out.result.warnings.filter((w) => w.code === "REPORT_UPHELD");
    expect(upheldWarnings).toHaveLength(2);
    expect(codes(out.result.warnings)).toContain("INPUT_MISSING");
    expect(out.softGates.by_code).toEqual({ REPORT_UPHELD: 2 });
  });

  it("V17 the stored-record fault is cut to 300 characters in its message", async () => {
    const file = path.join(tmp(), "not-a-folder");
    fs.writeFileSync(file, "x");
    const out = await validateLoop(1, { ...inputsFor(file), shown: "s".repeat(400) }, fake(valid()).io, st());
    const message = out.result.errors[0]!.message;
    expect(message.startsWith("The validator could not read its inputs (Stored records: ssss")).toBe(true);
    expect(message.length).toBe("The validator could not read its inputs (".length + 300 + ").".length);
  });

  it("V18 the issues of an attempt that ends on an error are the errors and then the warnings, and the validation keeps the validator's own issues", async () => {
    const mixed = mixedBad();
    const want = direct(mixed);
    expect(want.errors.length).toBeGreaterThan(0);
    expect(want.warnings.length).toBeGreaterThan(0);
    expect(want.issues.length).toBeGreaterThan(0);
    const f = fake(mixed, [mixed, mixed]);
    const out = await validateLoop(1, inputsFor(), f.io, st());
    expect(out.ok).toBe(false);
    expect(out.repairs).toBe(2);
    expect(out.issues).toEqual([...want.errors, ...want.warnings]);
    expect(out.result).toEqual(want);
    expect(f.validations.at(-1)).toEqual(want);
  });

  it("V19 a finding id found anywhere in the draft is read from the stored records, though the context does not list it", async () => {
    const dir = tmp();
    const world = worldState("weekday");
    fs.mkdirSync(path.join(dir, "findings"), { recursive: true });
    for (const fi of world.findings) fs.writeFileSync(path.join(dir, "findings", `${fi.id}.json`), jsonText(fi, Finding));
    const stray = "math-2019-0001";
    expect(contextFindingIds(rest.context).has(stray)).toBe(false);
    fs.writeFileSync(path.join(dir, "findings", `${stray}.json`), "{}");
    const naming = { ...valid(), note: stray }; // a string that is a finding id, anywhere in the draft
    const out = await validateLoop(1, inputsFor(dir), fake(naming).io, st());
    expect(out.ok).toBe(false);
    expect(out.result.errors[0]).toMatchObject({ code: "RULE_ERROR", path: "(stored records)" });
    expect(out.result.errors[0]!.message).toContain(`findings/${stray}.json`);
  });
});

describe("validateLoop: a repair that began on a soft warning never costs the publish (SPEC §8.2 \"Repairs and soft gates\")", () => {
  const soft = (): ValidationResult => direct(softOnly());

  it("V20 a soft-only first check, then two repair rounds that return a hard-error draft: ok true, the original draft, its own check, repairs 2", async () => {
    const f = fake(softOnly(), [dashBad(), dashBad()]);
    const state = st();
    const out = await validateLoop(1, inputsFor(), f.io, state);
    const first = soft();
    expect(first.errors).toEqual([]);
    expect(softGatesOf(first).length).toBeGreaterThan(0);
    expect(out.ok).toBe(true);
    expect(out.draft).toEqual(softOnly());
    expect(out.droppedRepair).toBe(true);
    expect(out.repairs).toBe(2);
    expect(state.repairsUsed).toBe(2);
    expect(f.repairs.map((r) => r.round)).toEqual([1, 2]);
    // Round 2 was started on the hard error round 1 left, and its issues name it.
    expect(codes(f.repairs[1]!.issues)).toContain("NO_EM_DASH");
    // The outcome is the first check's: no error, its warnings, its soft-gate counts and its issues.
    expect(out.result).toEqual(first);
    expect(out.issues).toEqual([...first.errors, ...first.warnings]);
    const counts = Object.fromEntries([...new Set(codes(softGatesOf(first)))].map((c) => [c, softGatesOf(first).filter((w) => w.code === c).length]));
    expect(out.softGates.by_code).toEqual(counts);
    expect(Object.keys(counts).length).toBeGreaterThan(0);
    const d = softOnly() as DraftDay;
    expect(out.softGates.checked).toBe(d.items.length);
    // The log and the validation file end on the draft that stands: the dropped-repair line, then that check again.
    expect(f.lines.at(-2)).toBe(`Attempt 1: the repair did not leave a valid draft, so the draft before it stands.`);
    expect(f.lines.at(-1)).toBe(line(1, first));
    expect(f.validations.at(-1)).toEqual(first);
    expect(f.validations).toHaveLength(4);
  });

  it("V20b the same when the second round cannot start (the budget is spent after round 1): the draft before the repair stands", async () => {
    let asked = 0;
    const f = fake(softOnly(), [dashBad(), valid()], { budgetMs: () => (asked++ === 0 ? P3_LIMITS.repairMaxMs : 0) });
    const out = await validateLoop(1, inputsFor(), f.io, st());
    expect(f.repairs).toHaveLength(1);
    expect(out).toMatchObject({ ok: true, repairs: 1, droppedRepair: true });
    expect(out.draft).toEqual(softOnly());
    expect(out.result).toEqual(soft());
  });

  it("V20c the same when the repair leaves a file that is not JSON, and when the rounds run out", async () => {
    const f = fake(softOnly(), [UNPARSABLE], { budgetMs: () => 0 });
    // No budget at all: round 1 never starts, the first check stands and nothing was dropped.
    const none = await validateLoop(1, inputsFor(), f.io, st());
    expect(none).toMatchObject({ ok: true, repairs: 0, droppedRepair: false });
    const g = fake(softOnly(), [UNPARSABLE, UNPARSABLE]);
    const out = await validateLoop(1, inputsFor(), g.io, st());
    expect(g.validations.at(-2)!.errors[0]).toMatchObject({ code: "SCHEMA", path: "(file)" });
    expect(out).toMatchObject({ ok: true, repairs: 2, droppedRepair: true });
    expect(out.draft).toEqual(softOnly());
    // maxRepairs 1: round 1 breaks the draft and no round is left.
    const h = fake(softOnly(), [dashBad()]);
    const out2 = await validateLoop(1, inputsFor(), h.io, st(0, 1));
    expect(out2).toMatchObject({ ok: true, repairs: 1, droppedRepair: true });
    expect(out2.draft).toEqual(softOnly());
  });

  it("V20d a repair that breaks the draft and a second that mends it gives the mended draft, nothing dropped", async () => {
    const f = fake(softOnly(), [dashBad(), valid()]);
    const out = await validateLoop(1, inputsFor(), f.io, st());
    expect(out).toMatchObject({ ok: true, repairs: 2, droppedRepair: false });
    expect(out.draft).toEqual(valid());
    expect(out.result).toEqual(direct(valid()));
    expect(f.lines.some((l) => l.includes("the draft before it stands"))).toBe(false);
  });

  it("V20e a first check with a hard error has no draft to fall back on: ok false and nothing is dropped, whatever the rounds do", async () => {
    for (const first of [schemaBad(), dashBad(), mixedBad(), UNPARSABLE]) {
      const out = await validateLoop(1, inputsFor(), fake(first, [dashBad(), dashBad()]).io, st());
      expect(out).toMatchObject({ ok: false, draft: null, repairs: 2, droppedRepair: false });
    }
    // A check with a hard error in the middle is no fallback either: round 1 mends the first error into a soft-only draft (the fallback), round 2 is not run.
    const g = fake(schemaBad(), [softOnly(), dashBad()]);
    const out = await validateLoop(1, inputsFor(), g.io, st());
    expect(out).toMatchObject({ ok: true, repairs: 1, droppedRepair: false });
    expect(out.draft).toEqual(softOnly());
  });

  it("V20f stored records that cannot be read at the check after a soft-warning repair also leave the draft before it standing", async () => {
    const dir = path.join(tmp(), "content");
    const f = fake(softOnly(), [valid()], { onRepair: () => fs.writeFileSync(dir, "x") });
    const out = await validateLoop(1, inputsFor(dir), f.io, st());
    expect(f.validations.at(-2)!.errors[0]).toMatchObject({ code: "RULE_ERROR", path: "(stored records)" });
    expect(out).toMatchObject({ ok: true, repairs: 1, droppedRepair: true });
    expect(out.draft).toEqual(softOnly());
    expect(out.result.errors).toEqual([]);
  });

  it("V20g every other outcome says nothing was dropped: a clean pass, a repaired draft, a soft warning left, and an attempt that fails", async () => {
    expect((await validateLoop(1, inputsFor(), fake(valid()).io, st())).droppedRepair).toBe(false);
    expect((await validateLoop(1, inputsFor(), fake(schemaBad(), [valid()]).io, st())).droppedRepair).toBe(false);
    expect((await validateLoop(1, inputsFor(), fake(softOnly(), []).io, st())).droppedRepair).toBe(false);
    expect((await validateLoop(1, inputsFor(), fake(schemaBad(), [dashBad(), schemaBad()]).io, st())).droppedRepair).toBe(false);
  });
});

describe("validateLoop: the snapshot round of each check (SPEC §4.11, §4.12)", () => {
  const firstUrl = (d: DraftDay): string => d.sources[0]!.url;
  const without = (url: string): Evidence => {
    const e = clone(baseEvidence);
    delete e.texts[normalizeUrl(url)];
    return e;
  };

  it("S1 takes one round of the cited pages the run has no text for, then judges the draft with the evidence rebuilt from it", async () => {
    const d = valid();
    const url = firstUrl(d);
    expect(Object.hasOwn(baseEvidence.texts, normalizeUrl(url))).toBe(true);
    const f = fake(d, [], { evidence: without(url), restore: true });
    const missing = snapshotTargets(d, without(url), rest.config, []);
    expect(missing).toContain(url);
    const out = await validateLoop(1, inputsFor(), f.io, st());
    expect(f.snapshotted[0]).toEqual(missing);
    expect(f.calls.slice(0, 3)).toEqual(["evidence", "snapshot", "evidence"]);
    expect(out.ok).toBe(true);
    // The check was judged on the evidence after the round: the page's text is back, so the verdict is the fixture evidence's.
    expect(out.result).toEqual(direct(d));
  });

  it("S2 with nothing cited that the run lacks text for only the type check's pages remain, and a page whose snapshot failed is asked for again at the next check", async () => {
    const d = valid();
    const url = firstUrl(d);
    const key = normalizeUrl(url);
    const failing = fake(schemaBad(), [d], { evidence: without(url) });
    await validateLoop(1, inputsFor(), failing.io, st());
    expect(failing.snapshotted).toHaveLength(2);
    expect(failing.snapshotted[0]).toContain(url);
    expect(failing.snapshotted[1]!.map(normalizeUrl)).toContain(key);
    // A round that worked is not asked for twice: the second check's targets leave out the page it restored.
    const working = fake(schemaBad(), [d], { evidence: without(url), restore: true });
    await validateLoop(1, inputsFor(), working.io, st());
    expect(working.snapshotted[0]).toContain(url);
    expect((working.snapshotted[1] ?? []).map(normalizeUrl)).not.toContain(key);
  });

  it("S3 a page the pack alone showed counts as unseen until the run holds its snapshot, and a repair that cites a new page gets a round that names it", async () => {
    const d = valid();
    const url = firstUrl(d);
    const key = normalizeUrl(url);
    const e = clone(baseEvidence);
    e.seen_as[key] = "pack";
    expect(snapshotTargets(d, e, rest.config, []).map(normalizeUrl)).toContain(key);
    expect(snapshotTargets(d, e, rest.config, [{ url }]).map(normalizeUrl)).not.toContain(key);
    const f = fake(d, [], { evidence: e });
    await validateLoop(1, inputsFor(), f.io, st());
    expect(f.snapshotted[0]!.map(normalizeUrl)).toContain(key);
    // The held snapshot ends it: a loop that starts with the page held asks for no round on its account.
    const g = fake(d, [], { evidence: e });
    g.held.push(...T0(d).map((u) => ({ url: u })), { url });
    await validateLoop(1, inputsFor(), g.io, st());
    expect((g.snapshotted[0] ?? []).map(normalizeUrl)).not.toContain(key);
    // A repair that cites another page (its text unknown to the run) gets a round that names that page.
    const fresh = clone(d);
    const newUrl = "https://example.org/ut-sample/a-page-the-repair-cited";
    fresh.sources[1] = { ...fresh.sources[1]!, url: newUrl };
    const h = fake(schemaBad(), [fresh]);
    await validateLoop(1, inputsFor(), h.io, st());
    expect(h.snapshotted.at(-1)).toContain(newUrl);
    expect(h.snapshotted[0]).not.toContain(newUrl);
  });
});

describe("validateLoop: no round when nothing is wanted", () => {
  it("S4 with every cited page seen, typed and held there is no snapshot round, and io.snapshot is never called with an empty list", async () => {
    const d = valid();
    const settled = clone(baseEvidence);
    for (const url of snapshotTargets(d, baseEvidence, rest.config, [])) {
      const key = normalizeUrl(url);
      if (!settled.types[key]?.length) settled.types[key] = ["Research Article"];
      if (!Object.hasOwn(settled.resolved, key)) settled.resolved[key] = url;
    }
    const held = snapshotTargets(d, baseEvidence, rest.config, []).map((url) => ({ url }));
    expect(snapshotTargets(d, settled, rest.config, held)).toEqual([]);
    const f = fake(d, [], { evidence: settled });
    f.held.push(...held);
    await validateLoop(1, inputsFor(), f.io, st());
    expect(f.snapshotted).toEqual([]);
    expect(f.calls).toEqual(["evidence"]);
  });
});

describe("repairBudget(), softGatesOf() and readDraftFile()", () => {
  it("U1 is what is left before the publish reserve: 6, 3 and 0 minutes 20, 7 and 5 minutes before the hard stop with a 4-minute reserve", () => {
    const MIN = 60_000;
    const stop = 10 * 60 * MIN;
    expect(repairBudget(stop, stop - 20 * MIN, 4)).toBe(6 * MIN);
    expect(repairBudget(stop, stop - 7 * MIN, 4)).toBe(3 * MIN);
    expect(repairBudget(stop, stop - 5 * MIN, 4)).toBe(0);
    expect(repairBudget(stop, stop - 6 * MIN, 4)).toBe(2 * MIN); // exactly the floor is a round
    expect(repairBudget(stop, stop - 6 * MIN + 1, 4)).toBe(0);
    expect(repairBudget(stop, stop - 10 * MIN, 4)).toBe(6 * MIN);
    expect(repairBudget(stop, stop + MIN, 4)).toBe(0);
    expect(repairBudget(stop, stop - 30 * MIN, 0)).toBe(P3_LIMITS.repairMaxMs);
    expect(P3_LIMITS.repairFloorMs).toBe(2 * MIN);
    expect(P3_LIMITS.repairMaxMs).toBe(6 * MIN);
  });

  it("U2 softGatesOf() keeps the soft warnings and leaves out the engine's INPUT_MISSING", () => {
    const w = (code: string): ValidationIssue => ({ code, path: "x", message: "m", hint: null, severity: "warning" });
    expect(codes(softGatesOf({ warnings: [w("READING_LEVEL"), w("INPUT_MISSING"), w("WORDS"), w("REPORT_UPHELD")] }))).toEqual(["READING_LEVEL", "WORDS", "REPORT_UPHELD"]);
    expect(softGatesOf({ warnings: [] })).toEqual([]);
  });

  it("U3 readDraftFile() gives the JSON, or the words readJsonFile() uses for a file that is missing or is not JSON", () => {
    const dir = tmp();
    const ok = path.join(dir, "ok.json");
    fs.writeFileSync(ok, JSON.stringify({ a: 1 }));
    expect(readDraftFile(ok)).toEqual({ ok: true, value: { a: 1 } });
    const bad = readDraftFile(path.join(dir, "missing.json"));
    expect(bad.ok).toBe(false);
    const notJson = path.join(dir, "bad.json");
    fs.writeFileSync(notJson, "{ nope");
    const r = readDraftFile(notJson);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/JSON/);
  });
});

describe("beforeEarlierRun(): the stored world as it stood before an earlier run of edition D (SPEC §8.7)", () => {
  const stored = (): StoredRecords => {
    const w = worldState("weekday");
    return { findings: clone(w.findings), corrections: clone(w.corrections), terms: clone(w.glossary) };
  };

  it("R1 gives null for no stored records, and changes nothing when no finding carries D's marks", () => {
    expect(beforeEarlierRun(null, D)).toBeNull();
    const s = stored();
    expect(beforeEarlierRun(s, D)).toEqual(s);
  });

  it("R2 leaves out a finding the earlier run first published, with the terms it first used, and leaves the argument as it was", () => {
    const base = stored();
    const f = base.findings.find((x) => x.id === "soc-2026-0146")!;
    Object.assign(f, { first_brief: D, briefs: [D], history: false });
    const s: StoredRecords = {
      ...base, corrections: [{ id: "C-0001" } as never], terms: [...base.terms, { id: "a-new-term", en: { term: "A new term", definition: "A word." }, zh: null, fields: ["social"], first_finding: f.id, first_learn: null, first_date: D }],
    };
    const before = clone(s);
    const out = beforeEarlierRun(s, D)!;
    expect(s).toEqual(before);
    expect(out.findings.map((x) => x.id)).not.toContain("soc-2026-0146");
    expect(out.findings).toHaveLength(s.findings.length - 1);
    expect(out.terms.map((t) => t.id)).not.toContain("a-new-term");
    expect(out.terms).toHaveLength(s.terms.length - 1);
    expect(out.corrections).toEqual(s.corrections);
    // Another date's marks are not D's.
    expect(beforeEarlierRun(s, "2026-10-15")!.findings).toHaveLength(s.findings.length);
  });

  it("R2b a finding the earlier run only touched loses that run's brief in the copy, and the argument keeps it", () => {
    const base = stored();
    const f = base.findings.find((x) => x.id === "soc-2026-0145")!;
    const earlier = f.briefs[0]!;
    expect(earlier).not.toBe(D);
    f.briefs = [...f.briefs, D];
    const before = clone(base);
    const out = beforeEarlierRun(base, D)!;
    expect(base).toEqual(before);
    expect(base.findings.find((x) => x.id === f.id)!.briefs).toContain(D);
    const copy = out.findings.find((x) => x.id === f.id)!;
    expect(copy.briefs).not.toContain(D);
    expect(copy.briefs).toContain(earlier);
    expect(out.findings).toHaveLength(base.findings.length);
  });

  it("R2c refuses a rerun that would take out a term a finding which stays lists: an ApplyError (TERM_IN_USE) naming the term and both findings", () => {
    const first = stored();
    const f = first.findings.find((x) => x.id === "soc-2026-0146")!;
    Object.assign(f, { first_brief: D, briefs: [D], history: false });
    const base: StoredRecords = {
      ...first, terms: [...first.terms, { id: "a-new-term", en: { term: "A new term", definition: "A word." }, zh: null, fields: ["social"], first_finding: f.id, first_learn: null, first_date: D }],
    };
    base.findings.find((x) => x.id === "soc-2026-0145")!.terms.push("a-new-term");
    const before = clone(base);
    let err: unknown = null;
    try {
      beforeEarlierRun(base, D);
    } catch (e) {
      err = e;
    }
    expect(err).toMatchObject({ name: "ApplyError", code: "TERM_IN_USE" });
    expect((err as Error).message).toContain("a-new-term");
    expect((err as Error).message).toContain("soc-2026-0145");
    expect(base).toEqual(before);
  });

  it("R2d the loop turns that refusal into one RULE_ERROR at (stored records), a fault in the rerun and not in the draft: nothing is judged and no repair runs", async () => {
    const dir = tmp();
    const world = worldState("weekday");
    const twin = clone(world.findings.find((x) => x.id === "soc-2026-0146")!);
    Object.assign(twin, { id: "soc-2026-0199", first_brief: D, briefs: [D], history: false });
    const lister = clone(world.findings.find((x) => x.id === "soc-2026-0145")!);
    lister.terms = [...lister.terms, "a-new-term"];
    fs.mkdirSync(path.join(dir, "findings"), { recursive: true });
    for (const fi of [...world.findings.filter((x) => x.id !== lister.id), lister, twin]) fs.writeFileSync(path.join(dir, "findings", `${fi.id}.json`), jsonText(fi, Finding));
    const term = { id: "a-new-term", en: { term: "A new term", definition: "A word." }, zh: null, fields: ["social"], first_finding: twin.id, first_learn: null, first_date: D };
    fs.writeFileSync(path.join(dir, "glossary.json"), jsonText({ schema_version: 1, terms: [...world.glossary, term].sort((a, b) => (a.id < b.id ? -1 : 1)) }, (await import("@/lib/schema/glossary")).GlossaryFile));
    const f = fake(valid(), [valid()]);
    const out = await validateLoop(1, inputsFor(dir), f.io, st());
    expect(out.ok).toBe(false);
    expect(out.draft).toBeNull();
    expect(out.repairs).toBe(0);
    expect(f.repairs).toEqual([]);
    expect(out.result.errors).toHaveLength(1);
    expect(out.result.errors[0]).toMatchObject({ code: "RULE_ERROR", path: "(stored records)", severity: "error" });
    expect(out.result.errors[0]!.message).toMatch(/^The validator could not read its inputs \(apply: TERM_IN_USE: .*a-new-term/);
    expect(out.result.errors[0]!.hint).toMatch(/not in the draft.*earlier edition of this date cannot be taken out/);
    expect(f.validations).toHaveLength(1);
  });

  it("R3 a rerun's draft is not a duplicate of its own earlier edition: the loop judges it against the world before that run", async () => {
    const dir = tmp();
    const world = worldState("weekday");
    const draft = valid();
    const fields = new Set(world.findings.map((x) => x.field));
    const fresh = draft.new_findings.find((x) => fields.has(x.field));
    expect(fresh, "a new finding of the draft is in a field the sample world has").toBeDefined();
    const model = world.findings.find((x) => x.field === fresh!.field)!;
    const twin = clone(model);
    Object.assign(twin, { id: model.id.replace(/\d{4}$/, "0199"), subfield: fresh!.subfield, first_brief: D, briefs: [D], history: false, title: { ...twin.title, en: fresh!.title } });
    fs.mkdirSync(path.join(dir, "findings"), { recursive: true });
    for (const fi of [...world.findings, twin]) fs.writeFileSync(path.join(dir, "findings", `${fi.id}.json`), jsonText(fi, Finding));
    fs.writeFileSync(path.join(dir, "glossary.json"), jsonText({ schema_version: 1, terms: world.glossary }, (await import("@/lib/schema/glossary")).GlossaryFile));
    // The control: judged against the tree as it stands (the earlier run's finding in it), the same draft is a duplicate.
    const asStored = readStoredRecords(dir, { date: D, ids: new Set() }, "content");
    const control = validateDay(draft, { ...clone(rest), evidence: clone(baseEvidence), stored: asStored });
    expect(codes(control.errors)).toContain("DUPLICATE");
    const f = fake(draft);
    const out = await validateLoop(1, inputsFor(dir), f.io, st());
    expect(codes(out.result.errors)).not.toContain("DUPLICATE");
    expect(out.ok).toBe(true);
  });
});
