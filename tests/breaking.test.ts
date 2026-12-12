// Breaking (SPEC §4.5 `breaking`, §4.12 BREAKING): `breakingCause()`, `breakingFacts()` and `breakingOf()` of lib/items.ts, and their
// agreement with the rule's own wording in lib/rules/issues.ts. The pick and the rule read one test, so a parity loop over generated
// days proves that the finding `breakingOf()` returns always passes `breakingProblems()` and that no other finding passes with a
// better rank. Every case builds small structural findings (`BreakingFinding`), never a stored file.
import { describe, expect, it } from "vitest";
import {
  breakingCause, breakingFacts, breakingOf, draftFilings, significanceRank,
  type BreakingCause, type BreakingDay, type BreakingFacts, type BreakingFinding, type BreakingTree, type FilingCorrection,
} from "@/lib/items";
import * as issuesModule from "@/lib/rules/issues";
import { breakingProblems } from "@/lib/rules/issues";
import { compareFindingIds } from "@/lib/ids";
import { isFellRung } from "@/lib/rungs";
import { AI_ROLES, ALL_RUNGS, SIGNIFICANCE, type AiRole, type Rung, type Significance } from "@/lib/vocab";

const D = "2026-12-12";
const EARLIER = "2026-12-03";

/** A finding with the filing it was stored with and a rung history; by default an AI-solved Major result at Checked since an earlier day. */
function finding(id: string, over: Partial<{ significance: Significance; role: AiRole; history: { rung: Rung; recorded: string }[] }> = {}): BreakingFinding {
  const role = over.role ?? "ai_solved";
  return {
    id, field: "biology", subfield: "proteins", kind: "result", significance: over.significance ?? "major",
    ai: { role, confidence: role === "none" ? null : "confirmed" },
    rung_history: over.history ?? [{ rung: "checked", recorded: EARLIER }],
  };
}

/** A finding whose newest rung entry was recorded on D (`rung`), after the entries it had before. */
const reachedOnD = (id: string, rung: Rung, over: Partial<{ significance: Significance; role: AiRole }> = {}): BreakingFinding =>
  finding(id, { ...over, history: [{ rung: "preprint", recorded: EARLIER }, { rung, recorded: D }] });

const tree = (findings: BreakingFinding[], corrections: FilingCorrection[] = []): BreakingTree => ({ findings: new Map(findings.map((f) => [f.id, f])), corrections });

const item = (finding_id: string, isNew = false): { finding_id: string; new: boolean } => ({ finding_id, new: isNew });
const move = (finding_id: string, to: Rung): { finding_id: string; to: Rung } => ({ finding_id, to });

type Day = Omit<BreakingDay, "breaking">;
const day = (over: Partial<Day> = {}): Day => ({ date: D, edition: "full", items: [], rung_changes: [], ...over });

const refile = (finding_id: string, path: string, after: string, date = D, id = "C-0001"): FilingCorrection =>
  ({ id, date, finding_id, type: "correction", path, after: { en: after } });

/** A new Major finding the day's items show (its first entry, at Checked, is recorded on D). */
const brandNew = (id: string, over: Partial<{ significance: Significance; role: AiRole }> = {}): BreakingFinding =>
  finding(id, { ...over, history: [{ rung: "checked", recorded: D }] });

describe("breakingFacts(): a finding as the day file's date reads it", () => {
  it("reads the significance and the AI role as corrections file them on the date, and the newest rung recorded by then", () => {
    const f = finding("bio-2026-0001");
    expect(breakingFacts(f, [], D)).toEqual({ significance: "major", ai: true, rung: "checked", reachedToday: false });
    const refiled = [refile(f.id, "significance", "landmark"), refile(f.id, "ai.role", "none", D, "C-0002")];
    expect(breakingFacts(f, refiled, D)).toMatchObject({ significance: "landmark", ai: false });
  });
  it("ignores a correction dated after the date, and one for another finding", () => {
    const f = finding("bio-2026-0001");
    expect(breakingFacts(f, [refile(f.id, "significance", "watch", "2026-12-13")], D).significance).toBe("major");
    expect(breakingFacts(f, [refile("bio-2026-0002", "significance", "watch")], D).significance).toBe("major");
  });
  it("is reachedToday only for a counted rung an entry recorded on the date moved the finding onto", () => {
    expect(breakingFacts(reachedOnD("a", "checked"), [], D).reachedToday).toBe(true);
    expect(breakingFacts(reachedOnD("a", "confirmed"), [], D).reachedToday).toBe(true);
    expect(breakingFacts(reachedOnD("a", "preprint"), [], D).reachedToday).toBe(false);
    expect(breakingFacts(reachedOnD("a", "retracted"), [], D).reachedToday).toBe(false);
    expect(breakingFacts(finding("a"), [], D).reachedToday).toBe(false);
  });
  it("reads the rung as it stood on the date, not a later one, and null when no entry was recorded by then", () => {
    const later = finding("a", { history: [{ rung: "checked", recorded: EARLIER }, { rung: "retracted", recorded: "2026-12-14" }] });
    expect(breakingFacts(later, [], D).rung).toBe("checked");
    expect(breakingFacts(finding("a", { history: [{ rung: "checked", recorded: "2026-12-14" }] }), [], D)).toMatchObject({ rung: null, reachedToday: false });
  });
});

describe("breakingCause(): why a finding is not Breaking, in the rule's order", () => {
  const facts = (over: Partial<BreakingFacts> = {}): BreakingFacts => ({ significance: "major", ai: true, rung: "checked", reachedToday: false, ...over });
  const dayOf = (over: Partial<BreakingDay> = {}): BreakingDay => ({ date: D, edition: "full", breaking: "a", items: [item("a", true)], rung_changes: [], ...over });

  it("is null for no breaking and for a finding the run does not know", () => {
    expect(breakingCause(dayOf({ breaking: null }), facts())).toBeNull();
    expect(breakingCause(dayOf(), null)).toBeNull();
  });
  it("is null for a new Major or Landmark finding with an AI role at a counted rung that the items show", () => {
    for (const significance of ["major", "landmark"] as const) for (const rung of ["checked", "confirmed", "applied"] as const) {
      expect(breakingCause(dayOf(), facts({ significance, rung }))).toBeNull();
    }
  });
  it("names the significance first, then the missing AI role", () => {
    expect(breakingCause(dayOf(), facts({ significance: "notable" }))).toBe("significance");
    expect(breakingCause(dayOf(), facts({ significance: "watch", ai: false }))).toBe("significance");
    expect(breakingCause(dayOf(), facts({ ai: false }))).toBe("no_ai");
    expect(breakingCause(dayOf(), facts({ significance: "landmark", ai: false }))).toBe("no_ai");
  });
  it("clears a fall whatever the day file's edition and whether or not the items show it", () => {
    const fell = dayOf({ items: [], rung_changes: [move("a", "retracted")] });
    expect(breakingCause(fell, facts({ rung: "retracted" }))).toBeNull();
    expect(breakingCause({ ...fell, edition: "data_only" }, facts({ rung: "disputed" }))).toBeNull();
    expect(breakingCause({ ...fell, edition: "partial" }, facts({ rung: "disputed" }))).toBeNull();
    expect(breakingCause(dayOf({ rung_changes: [move("a", "disputed")] }), facts({ rung: "disputed", reachedToday: false }))).toBeNull();
  });
  it("is not a fall unless both the rung that day and a move of the day's rung_changes are fell rungs", () => {
    expect(breakingCause(dayOf({ items: [], rung_changes: [move("a", "retracted")] }), facts({ rung: "checked" }))).toBe("not_shown");
    expect(breakingCause(dayOf({ items: [], rung_changes: [move("a", "checked")] }), facts({ rung: "retracted" }))).toBe("not_shown");
    expect(breakingCause(dayOf({ items: [], rung_changes: [move("b", "retracted")] }), facts({ rung: "retracted" }))).toBe("not_shown");
  });
  it("names a data-only day file's non-fall as data_only, the items' absence as not_shown, the rung and a returning finding", () => {
    expect(breakingCause(dayOf({ edition: "data_only" }), facts())).toBe("data_only");
    expect(breakingCause(dayOf({ items: [] }), facts())).toBe("not_shown");
    expect(breakingCause(dayOf(), facts({ rung: "preprint" }))).toBe("rung");
    expect(breakingCause(dayOf(), facts({ rung: null }))).toBe("rung");
    expect(breakingCause(dayOf({ items: [item("a", false)] }), facts({ reachedToday: false }))).toBe("not_new");
    expect(breakingCause(dayOf({ items: [item("a", false)] }), facts({ reachedToday: true }))).toBeNull();
  });
  it("tests in one order: the data-only edition is named before the items, the items before the rung, the rung before newness", () => {
    expect(breakingCause(dayOf({ edition: "data_only", items: [] }), facts({ rung: "preprint" }))).toBe("data_only");
    expect(breakingCause(dayOf({ items: [] }), facts({ rung: "preprint" }))).toBe("not_shown");
    expect(breakingCause(dayOf({ items: [item("a", false)] }), facts({ rung: "claimed" }))).toBe("rung");
  });
});

describe("breakingProblems() words each cause of breakingCause() as the rule's problem, with no message changed by the move", () => {
  const facts = (over: Partial<BreakingFacts> = {}): BreakingFacts => ({ significance: "major", ai: true, rung: "checked", reachedToday: false, ...over });
  const dayOf = (over: Partial<BreakingDay> = {}): BreakingDay => ({ date: D, edition: "full", breaking: "a", items: [item("a", true)], rung_changes: [], ...over });
  /** Each cause with the input that gives it and the exact message the rule has always printed for it (R1's texts, byte for byte). */
  const CASES: { cause: BreakingCause; day: BreakingDay; facts: BreakingFacts; message: string }[] = [
    { cause: "significance", day: dayOf(), facts: facts({ significance: "notable" }),
      message: "breaking is a, filed as notable on 2026-12-12; only a Major or Landmark finding can be Breaking. Set breaking to null." },
    { cause: "no_ai", day: dayOf(), facts: facts({ ai: false, significance: "landmark" }),
      message: "breaking is a, which has no AI role as filed on 2026-12-12; a finding with no AI role is never Breaking, a Landmark made without AI included (it stays in the Ledger). Set breaking to null." },
    { cause: "data_only", day: dayOf({ edition: "data_only" }), facts: facts(),
      message: "breaking is a, but a data-only day file holds only a fall: a Major or Landmark finding the day's rung_changes move to disputed or retracted. Set breaking to null." },
    { cause: "not_shown", day: dayOf({ items: [] }), facts: facts(),
      message: "breaking is a, which neither the day file's items show nor its rung_changes move to disputed or retracted. Name a finding it files today, or set breaking to null." },
    { cause: "rung", day: dayOf(), facts: facts({ rung: "preprint" }),
      message: "breaking is a, at preprint on 2026-12-12; a Breaking finding is Checked or above, or one that fell today. Set breaking to null." },
    { cause: "rung", day: dayOf(), facts: facts({ rung: null }),
      message: "breaking is a, at no rung on 2026-12-12; a Breaking finding is Checked or above, or one that fell today. Set breaking to null." },
    { cause: "not_new", day: dayOf({ items: [item("a", false)] }), facts: facts(),
      message: "breaking is a, a returning finding that did not reach checked today (no rung entry recorded on 2026-12-12 moved it there); only a new finding or one that reached a counted rung this morning is Breaking. Set breaking to null." },
  ];
  it.each(CASES)("$cause: one problem at `breaking`, its message unchanged", ({ cause, day: d, facts: f, message }) => {
    expect(breakingCause(d, f)).toBe(cause);
    expect(breakingProblems(d, f)).toEqual([{ path: "breaking", message, hint: null }]);
  });
  it("has six causes and every one of them has a case", () => {
    expect(new Set(CASES.map((c) => c.cause))).toEqual(new Set(["significance", "no_ai", "data_only", "not_shown", "rung", "not_new"]));
  });
  it("gives no problem where the cause is null", () => {
    expect(breakingProblems(dayOf(), facts())).toEqual([]);
    expect(breakingProblems(dayOf({ items: [], rung_changes: [move("a", "retracted")] }), facts({ rung: "retracted" }))).toEqual([]);
  });
});

describe("the move to lib/items.ts", () => {
  it("lib/rules/issues.ts still names breakingFacts, which tests and rules import from there, as the same function", () => {
    expect(issuesModule.breakingFacts).toBe(breakingFacts);
    expect(typeof issuesModule.breakingProblems).toBe("function");
  });
});

describe("breakingOf(): the candidates", () => {
  it("is null for a day with no candidate: nothing filed, nothing fell", () => {
    expect(breakingOf(day(), tree([]), D)).toBeNull();
    expect(breakingOf(day({ items: [item("a", true)] }), tree([brandNew("a", { significance: "notable" })]), D)).toBeNull();
  });
  it("picks a new Major finding with an AI role at a counted rung that the items show", () => {
    expect(breakingOf(day({ items: [item("a", true)] }), tree([brandNew("a")]), D)).toBe("a");
    expect(breakingOf(day({ items: [item("a", true)] }), tree([brandNew("a", { significance: "landmark" })]), D)).toBe("a");
  });
  it("picks a returning finding that reached a counted rung through an entry recorded on the date, and not one that did not", () => {
    expect(breakingOf(day({ items: [item("a", false)] }), tree([reachedOnD("a", "confirmed")]), D)).toBe("a");
    expect(breakingOf(day({ items: [item("a", false)] }), tree([finding("a")]), D)).toBeNull();
    expect(breakingOf(day({ items: [item("a", false)] }), tree([reachedOnD("a", "preprint")]), D)).toBeNull();
  });
  it("picks a stored Major finding the day's rung_changes move to disputed or to retracted, though the items do not show it", () => {
    const stored = finding("a", { history: [{ rung: "checked", recorded: EARLIER }, { rung: "retracted", recorded: D }] });
    expect(breakingOf(day({ rung_changes: [move("a", "retracted")] }), tree([stored]), D)).toBe("a");
    const disputed = finding("a", { history: [{ rung: "checked", recorded: EARLIER }, { rung: "disputed", recorded: D }] });
    expect(breakingOf(day({ rung_changes: [move("a", "disputed")] }), tree([disputed]), D)).toBe("a");
  });
  it("picks a fall of a finding the items also show (a returning entry that moves it to retracted)", () => {
    const f = finding("a", { history: [{ rung: "checked", recorded: EARLIER }, { rung: "retracted", recorded: D }] });
    expect(breakingOf(day({ items: [item("a", false)], rung_changes: [move("a", "retracted")] }), tree([f]), D)).toBe("a");
  });
  it("does not pick a climb that only rung_changes record, or a fall of a finding the rung history does not show as fallen on the date", () => {
    expect(breakingOf(day({ rung_changes: [move("a", "confirmed")] }), tree([reachedOnD("a", "confirmed")]), D)).toBeNull();
    expect(breakingOf(day({ rung_changes: [move("a", "retracted")] }), tree([finding("a")]), D)).toBeNull();
  });
  it("never picks a Notable or Watch finding, a new one included, or a fall of one", () => {
    expect(breakingOf(day({ items: [item("a", true)] }), tree([brandNew("a", { significance: "watch" })]), D)).toBeNull();
    const fell = finding("a", { significance: "notable", history: [{ rung: "checked", recorded: EARLIER }, { rung: "retracted", recorded: D }] });
    expect(breakingOf(day({ rung_changes: [move("a", "retracted")] }), tree([fell]), D)).toBeNull();
  });
  it("never picks a Landmark made without AI, new or fallen (it stays in the Ledger)", () => {
    expect(breakingOf(day({ items: [item("a", true)] }), tree([brandNew("a", { significance: "landmark", role: "none" })]), D)).toBeNull();
    const fell = finding("a", { significance: "landmark", role: "none", history: [{ rung: "checked", recorded: EARLIER }, { rung: "retracted", recorded: D }] });
    expect(breakingOf(day({ rung_changes: [move("a", "retracted")] }), tree([fell]), D)).toBeNull();
  });
  it("does not pick a new finding that is only a Claimed or Preprint (not at a counted rung), or one with no rung entry yet", () => {
    expect(breakingOf(day({ items: [item("a", true)] }), tree([finding("a", { history: [{ rung: "claimed", recorded: D }] })]), D)).toBeNull();
    expect(breakingOf(day({ items: [item("a", true)] }), tree([finding("a", { history: [{ rung: "preprint", recorded: D }] })]), D)).toBeNull();
    expect(breakingOf(day({ items: [item("a", true)] }), tree([finding("a", { history: [] })]), D)).toBeNull();
  });
  it("ignores an id the tree does not hold (XREF's to report)", () => {
    expect(breakingOf(day({ items: [item("ghost", true)], rung_changes: [move("ghost2", "retracted")] }), tree([]), D)).toBeNull();
    expect(breakingOf(day({ items: [item("ghost", true), item("a", true)] }), tree([brandNew("a")]), D)).toBe("a");
  });
});

describe("breakingOf(): corrections as filed on the date", () => {
  it("reads the filing a correction of the day gives: a climbing big claim refiled Major by the day's own correction is a candidate", () => {
    const climbed = brandNew("a", { significance: "notable" });
    expect(breakingOf(day({ items: [item("a", false)] }), tree([reachedOnD("a", "checked", { significance: "notable" })]), D)).toBeNull();
    const own = draftFilings([{ finding_id: "a", type: "correction", path: "significance", after: "major" }], [], D);
    expect(breakingOf(day({ items: [item("a", false)] }), tree([reachedOnD("a", "checked", { significance: "notable" })], own), D)).toBe("a");
    expect(breakingOf(day({ items: [item("a", true)] }), tree([climbed], own), D)).toBe("a");
  });
  it("drops a finding the day's correction refiles to no AI role, and one refiled below Major, even a script fall", () => {
    const fell = finding("a", { history: [{ rung: "checked", recorded: EARLIER }, { rung: "retracted", recorded: D }] });
    const d = day({ rung_changes: [move("a", "retracted")] });
    expect(breakingOf(d, tree([fell]), D)).toBe("a");
    expect(breakingOf(d, tree([fell], [refile("a", "ai.role", "none")]), D)).toBeNull();
    expect(breakingOf(d, tree([fell], [refile("a", "significance", "notable")]), D)).toBeNull();
  });
  it("reads a correction dated on D and one stored earlier, and ignores one dated after D", () => {
    const f = brandNew("a");
    const d = day({ items: [item("a", true)] });
    expect(breakingOf(d, tree([f], [refile("a", "ai.role", "none", "2026-12-01")]), D)).toBeNull();
    expect(breakingOf(d, tree([f], [refile("a", "ai.role", "none", "2026-12-20")]), D)).toBe("a");
    expect(breakingOf(d, tree([f], [refile("a", "significance", "watch", D)]), D)).toBeNull();
  });
  it("never lets a removed correction refile", () => {
    const f = brandNew("a");
    const removed: FilingCorrection = { id: "C-0009", date: D, finding_id: "a", type: "removed", path: "significance", after: { en: "watch" } };
    expect(breakingOf(day({ items: [item("a", true)] }), tree([f], [removed]), D)).toBe("a");
  });
});

describe("breakingOf(): the order of the candidates (SPEC §4.5 `breaking`)", () => {
  const fellOnD = (id: string, over: Partial<{ significance: Significance; role: AiRole }> = {}): BreakingFinding =>
    finding(id, { ...over, history: [{ rung: "checked", recorded: EARLIER }, { rung: "retracted", recorded: D }] });

  it("1. a Landmark before a Major, as filed on the date, wherever the items put them", () => {
    const items = [item("a", true), item("b", true)];
    expect(breakingOf(day({ items }), tree([brandNew("a"), brandNew("b", { significance: "landmark" })]), D)).toBe("b");
    expect(breakingOf(day({ items }), tree([brandNew("a", { significance: "landmark" }), brandNew("b")]), D)).toBe("a");
    // as filed: a correction of the day that refiles a Major to Landmark puts it first
    expect(breakingOf(day({ items }), tree([brandNew("a"), brandNew("b")], [refile("b", "significance", "landmark")]), D)).toBe("b");
  });
  it("1. the level comes before a fall: a Landmark success beats a Major fall", () => {
    const d = day({ items: [item("a", true)], rung_changes: [move("f", "retracted")] });
    expect(breakingOf(d, tree([brandNew("a", { significance: "landmark" }), fellOnD("f")]), D)).toBe("a");
  });
  it("2. at one level a fall before a success, a new finding or a returning one", () => {
    const d = day({ items: [item("a", true)], rung_changes: [move("f", "retracted")] });
    expect(breakingOf(d, tree([brandNew("a"), fellOnD("f")]), D)).toBe("f");
    expect(breakingOf(d, tree([brandNew("a", { significance: "landmark" }), fellOnD("f", { significance: "landmark" })]), D)).toBe("f");
    const returning = day({ items: [item("r", false)], rung_changes: [move("f", "disputed")] });
    expect(breakingOf(returning, tree([reachedOnD("r", "confirmed"), fellOnD("f")]), D)).toBe("f");
  });
  it("3. a new finding before a returning one that reached its rung, whichever the items list first", () => {
    const d = day({ items: [item("r", false), item("n", true)] });
    expect(breakingOf(d, tree([reachedOnD("r", "checked"), brandNew("n")]), D)).toBe("n");
  });
  it("3. a fall is never new: a stored fall that the items show as new is ranked as a fall, and falls tie on newness", () => {
    const d = day({ items: [item("n", true), item("g", true)], rung_changes: [move("f", "retracted"), move("g", "retracted")] });
    const g = finding("g", { history: [{ rung: "retracted", recorded: D }] });
    // g is new in items and also falls: a fall. f is a stored fall. n is a new success. The falls lead, in rung_changes order.
    expect(breakingOf(d, tree([brandNew("n"), fellOnD("f"), g]), D)).toBe("f");
  });
  it("4. then the day file's items order for successes, and rung_changes order for falls", () => {
    const items = [item("a", true), item("b", true), item("c", true)];
    expect(breakingOf(day({ items }), tree([brandNew("a"), brandNew("b"), brandNew("c")]), D)).toBe("a");
    expect(breakingOf(day({ items: [items[2]!, items[0]!, items[1]!] }), tree([brandNew("a"), brandNew("b"), brandNew("c")]), D)).toBe("c");
    const falls = day({ rung_changes: [move("y", "retracted"), move("x", "retracted")] });
    expect(breakingOf(falls, tree([fellOnD("x"), fellOnD("y")]), D)).toBe("y");
    expect(breakingOf(day({ rung_changes: [move("x", "retracted"), move("y", "disputed")] }), tree([fellOnD("x"), fellOnD("y")]), D)).toBe("x");
  });
  it("4. a fall's place is its first fell move in rung_changes, whatever moves come before it", () => {
    const d = day({ rung_changes: [move("x", "confirmed"), move("y", "retracted"), move("x", "retracted")] });
    const x = finding("x", { history: [{ rung: "checked", recorded: EARLIER }, { rung: "confirmed", recorded: D }, { rung: "retracted", recorded: D }] });
    expect(breakingOf(d, tree([x, fellOnD("y")]), D)).toBe("y");
    const d2 = day({ rung_changes: [move("x", "confirmed"), move("x", "retracted"), move("y", "retracted")] });
    expect(breakingOf(d2, tree([x, fellOnD("y")]), D)).toBe("x");
  });
  it("breaks the last tie by finding id (compareFindingIds), which an items order never reaches, so the id order is checked on the comparator itself", () => {
    // Two candidates never share a place, since each id has one place in items or one first fall in rung_changes, so this step is
    // a guard; the helper the pick uses for it orders the year, then the counter, then the code.
    expect(compareFindingIds("bio-2026-0002", "bio-2026-0010")).toBeLessThan(0);
    expect(compareFindingIds("bio-2026-0010", "bio-2025-0099")).toBeGreaterThan(0);
  });
});

describe("breakingOf(): a data-only day file and its full replacement", () => {
  const fell = (id: string, over: Partial<{ significance: Significance; role: AiRole }> = {}): BreakingFinding =>
    finding(id, { ...over, history: [{ rung: "checked", recorded: EARLIER }, { rung: "retracted", recorded: D }] });
  const scriptFall = move("f", "retracted");

  it("a data-only day file passes only falls: a script fall of a Major is Breaking, a script climb never", () => {
    const only = day({ edition: "data_only", rung_changes: [scriptFall] });
    expect(breakingOf(only, tree([fell("f")]), D)).toBe("f");
    const climb = day({ edition: "data_only", rung_changes: [move("c", "confirmed")] });
    expect(breakingOf(climb, tree([reachedOnD("c", "confirmed")]), D)).toBeNull();
    expect(breakingOf(day({ edition: "data_only" }), tree([fell("f")]), D)).toBeNull();
  });
  it("a data-only day file's items would never count: a stored finding in items is no candidate there", () => {
    expect(breakingOf(day({ edition: "data_only", items: [item("a", true)] }), tree([brandNew("a")]), D)).toBeNull();
  });
  it("the full file keeps the data-only value while the fall is still the best candidate", () => {
    const withFiling = day({ items: [item("n", true)], rung_changes: [scriptFall] });
    expect(breakingOf(withFiling, tree([fell("f"), brandNew("n")]), D)).toBe("f");
    expect(breakingOf(day({ rung_changes: [scriptFall] }), tree([fell("f")]), D)).toBe("f");
  });
  it("the full file replaces it when the filing adds a higher candidate: a Landmark success, or a Landmark fall", () => {
    const d = day({ items: [item("n", true)], rung_changes: [scriptFall] });
    expect(breakingOf(d, tree([fell("f"), brandNew("n", { significance: "landmark" })]), D)).toBe("n");
    const two = day({ rung_changes: [move("g", "retracted"), scriptFall] });
    expect(breakingOf(two, tree([fell("f"), fell("g", { significance: "landmark" })]), D)).toBe("g");
  });
  it("the full file's recompute is authoritative: a day's correction that refiles the fallen finding makes it null, not kept", () => {
    const d = day({ items: [item("n", true)], rung_changes: [scriptFall] });
    expect(breakingOf(d, tree([fell("f"), brandNew("n", { significance: "notable" })], [refile("f", "ai.role", "none")]), D)).toBeNull();
    expect(breakingOf(d, tree([fell("f"), brandNew("n")], [refile("f", "significance", "notable")]), D)).toBe("n");
  });
});

describe("breakingOf(): the date argument", () => {
  it("is the day file's own date: a different one is refused rather than read", () => {
    expect(() => breakingOf(day(), tree([]), "2026-12-13")).toThrow(RangeError);
    expect(() => breakingOf(day(), tree([]), "2026-12-13")).toThrow(/2026-12-13.*2026-12-12/);
  });
  it("changes neither the day nor the tree", () => {
    const d = day({ items: [item("a", true)], rung_changes: [move("f", "retracted")] });
    const t = tree([brandNew("a"), finding("f", { history: [{ rung: "checked", recorded: EARLIER }, { rung: "retracted", recorded: D }] })], [refile("a", "significance", "landmark")]);
    const before = JSON.stringify([d, [...t.findings], t.corrections]);
    breakingOf(d, t, D);
    expect(JSON.stringify([d, [...t.findings], t.corrections])).toBe(before);
  });
});

// ── The parity loop ─────────────────────────────────────────────────────────────────────────────

/** A small deterministic generator (a linear congruential one), so that the generated days are the same on every run. */
function rng(seed: number): { int: (n: number) => number; pick: <T>(list: readonly T[]) => T; flip: () => boolean } {
  let state = seed >>> 0;
  const next = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  return { int: (n) => Math.floor(next() * n), pick: (list) => list[Math.floor(next() * list.length)]!, flip: () => next() < 0.5 };
}

/** The ranking the spec states, written out apart from the code under test: a smaller tuple is better. */
function reference(d: BreakingDay, id: string, facts: BreakingFacts): [number, number, number, number] {
  const fall = facts.rung !== null && isFellRung(facts.rung) && d.rung_changes.some((c) => c.finding_id === id && isFellRung(c.to));
  const at = d.items.findIndex((i) => i.finding_id === id);
  const first = d.rung_changes.findIndex((c) => c.finding_id === id && isFellRung(c.to));
  const isNew = !fall && at >= 0 && d.items[at]!.new;
  return [-significanceRank(facts.significance), fall ? 0 : 1, isNew ? 0 : 1, fall ? first : at];
}
function compareTuples(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

describe("breakingOf() and the BREAKING rule agree on generated days", () => {
  const RUNGS_USED = ALL_RUNGS;
  const IDS = ["bio-2026-0001", "bio-2026-0002", "phy-2026-0003", "mat-2026-0004", "bio-2025-0005"] as const;

  function generate(seed: number): { d: Day; t: BreakingTree } {
    const r = rng(seed);
    const edition = r.pick(["full", "partial", "data_only"] as const);
    const findings: BreakingFinding[] = [];
    const corrections: FilingCorrection[] = [];
    for (const id of IDS) {
      if (r.int(8) === 0) continue; // an id the tree does not hold
      const history: { rung: Rung; recorded: string }[] = [];
      for (let k = r.int(4); k > 0; k--) history.push({ rung: r.pick(RUNGS_USED), recorded: r.flip() ? D : EARLIER });
      history.sort((x, y) => (x.recorded < y.recorded ? -1 : x.recorded > y.recorded ? 1 : 0));
      findings.push(finding(id, { significance: r.pick(SIGNIFICANCE), role: r.pick(AI_ROLES), history }));
      if (r.int(6) === 0) corrections.push(refile(id, r.flip() ? "significance" : "ai.role", r.flip() ? "landmark" : "none", r.pick([D, EARLIER, "2026-12-20"]), `C-${String(corrections.length + 1).padStart(4, "0")}`));
    }
    const items = IDS.filter(() => r.int(3) === 0).map((id) => item(id, r.flip()));
    for (let i = items.length - 1; i > 0; i--) { const j = r.int(i + 1); [items[i], items[j]] = [items[j]!, items[i]!]; }
    const moves = IDS.flatMap((id) => (r.int(3) === 0 ? [move(id, r.pick(RUNGS_USED))] : []));
    for (let i = moves.length - 1; i > 0; i--) { const j = r.int(i + 1); [moves[i], moves[j]] = [moves[j]!, moves[i]!]; }
    return { d: day({ edition, items, rung_changes: moves }), t: { findings: new Map(findings.map((f) => [f.id, f])), corrections } };
  }

  it("the pick always passes the rule, and no other finding passes with a better rank", () => {
    let picked = 0;
    let none = 0;
    for (let seed = 1; seed <= 4000; seed++) {
      const { d, t } = generate(seed);
      const result = breakingOf(d, t, D);
      const passing: { id: string; rank: number[] }[] = [];
      for (const id of IDS) {
        const f = t.findings.get(id);
        if (f === undefined) continue;
        const facts = breakingFacts(f, t.corrections, D);
        if (breakingProblems({ ...d, breaking: id }, facts).length === 0) passing.push({ id, rank: reference(d as BreakingDay, id, facts) });
      }
      passing.sort((x, y) => compareTuples(x.rank, y.rank) || compareFindingIds(x.id, y.id));
      if (result === null) {
        expect(passing, `seed ${seed}: null only when no finding passes the rule`).toEqual([]);
        none++;
      } else {
        expect(passing.length, `seed ${seed}: the pick passes the rule`).toBeGreaterThan(0);
        expect(passing.map((p) => p.id), `seed ${seed}: the pick passes the rule`).toContain(result);
        expect(result, `seed ${seed}: the best of those that pass`).toBe(passing[0]!.id);
        picked++;
      }
    }
    // the generator reaches both sides often enough to mean something
    expect(picked).toBeGreaterThan(300);
    expect(none).toBeGreaterThan(300);
  });

  it("a data-only day never gives a pick that is not a fall", () => {
    let checked = 0;
    for (let seed = 5000; seed < 7000; seed++) {
      const { d, t } = generate(seed);
      const only: Day = { ...d, edition: "data_only" };
      const result = breakingOf(only, t, D);
      if (result === null) continue;
      checked++;
      expect(only.rung_changes.some((c) => c.finding_id === result && isFellRung(c.to)), `seed ${seed}`).toBe(true);
      expect(breakingFacts(t.findings.get(result)!, t.corrections, D).rung, `seed ${seed}`).toSatisfy((x: Rung | null) => x !== null && isFellRung(x));
    }
    expect(checked).toBeGreaterThan(50);
  });
});
