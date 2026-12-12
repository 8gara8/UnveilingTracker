// `issueWindowFacts()` (lib/issue-window.ts, SPEC §4.15, §4.16, §8.7): the one pure reading of an issue's week that the issue context and
// `applyIssue()` both call. Each sentence of its contract has a passing and a failing named case, on the helper's hand-built world, on the
// busy and quiet samples and on the catch-up in `content/`.

import { describe, expect, it } from "vitest";
import { issueWindowFacts } from "@/lib/issue-window";
import { ISSUE_WAITING_MAX } from "@/lib/schema/issue";
import type { Checker } from "@/lib/schema/config";
import { compareFindingIds } from "@/lib/ids";
import {
  BILINGUAL, DATA_ONLY, EN_ONLY, LIGHT, PROOF, PROTEIN, SATURDAY, WEEK_FROM, addBrief, addWeek, briefOf, clone, config, dayFileOf, deepFreeze, findingOf,
  l, storedWorld, type StoredWorld,
} from "./helpers/stored-world";
import { applyWorldOf, applyWorldOfFolder } from "./helpers/issue-world";

const facts = (w: StoredWorld, date: string = SATURDAY, checkers?: readonly Checker[]) => issueWindowFacts(applyWorldOf(w), date, checkers);

/** A rung entry of `findingOf(w, id)` as an agent recorded it, with the route written (an entry written from R1 on). */
const entry = (rung: "claimed" | "preprint" | "checked" | "confirmed" | "applied" | "disputed" | "retracted", recorded: string, over: Record<string, unknown> = {}) => ({
  rung, date: recorded, recorded, source_id: "s1", route: null, checks: [], by: "agent" as const, note: null, ...over,
});

describe("the window", () => {
  it("is the seven days that end on D: D minus 6 to D", () => {
    expect(facts(storedWorld()).covers).toEqual({ from: WEEK_FROM, to: SATURDAY });
    expect(facts(storedWorld(), "2026-12-12").covers).toEqual({ from: "2026-12-06", to: "2026-12-12" });
  });

  it("reads a brief dated on the first day and on the last day, and no brief outside them", () => {
    const w = storedWorld();
    // The base world's editions are 11-18 to 11-20; the window of 11-21 starts on 11-15, so add days on and just outside both edges.
    addBrief(w, briefOf("2026-11-14", { story: { finding_id: PROOF, new: false, update: l("An update.") } }));
    addBrief(w, briefOf(WEEK_FROM, { items: [{ finding_id: "soc-2026-0009", new: true, update: null }] }));
    addBrief(w, briefOf(SATURDAY, { items: [{ finding_id: "earth-2026-0008", new: true, update: null }] }));
    addBrief(w, briefOf("2026-11-22", { items: [{ finding_id: "hum-2026-0007", new: true, update: null }] }));
    const f = facts(w);
    expect(f.findingIds).toContain("soc-2026-0009");
    expect(f.findingIds).toContain("earth-2026-0008");
    expect(f.findingIds).not.toContain("hum-2026-0007");
    expect(f.shownOn[PROOF]).toEqual([EN_ONLY]);
  });

  it("does not require D to be a Saturday (the callers refuse a day that is not one)", () => {
    expect(() => facts(storedWorld(), "2026-11-20")).not.toThrow();
  });
});

describe("findingIds and shownOn", () => {
  it("lists each finding a brief of the window shows (its story or items) or names in rung_changes, once, in id order", () => {
    const f = facts(storedWorld());
    expect(f.findingIds).toEqual([PROTEIN, PROOF, LIGHT]);
    expect([...f.findingIds].sort(compareFindingIds)).toEqual(f.findingIds);
  });

  it("gives each finding the dates it was shown or named on, ascending", () => {
    const f = facts(storedWorld());
    expect(f.shownOn[PROTEIN]).toEqual([EN_ONLY, BILINGUAL]);
    expect(f.shownOn[PROOF]).toEqual([EN_ONLY]);
    // LIGHT: the bilingual edition's story, then the data-only edition's rung change (a name in rung_changes counts).
    expect(f.shownOn[LIGHT]).toEqual([BILINGUAL, DATA_ONLY]);
    expect(Object.keys(f.shownOn).sort(compareFindingIds)).toEqual(f.findingIds);
  });

  it("counts a finding named only in rung_changes", () => {
    const w = storedWorld();
    w.briefs = w.briefs.filter((b) => b.date !== BILINGUAL);
    const f = facts(w);
    expect(f.findingIds).toContain(LIGHT);
    expect(f.shownOn[LIGHT]).toEqual([DATA_ONLY]);
  });

  it("leaves out a finding that a Lead line, a correction or a report only points at", () => {
    const w = storedWorld();
    // The bilingual edition's Lead cites LIGHT and PROTEIN, its correction and report cite PROTEIN: with those the only mentions the ids stay out.
    w.briefs = w.briefs.filter((b) => b.date === BILINGUAL).map((b) => ({ ...b, story: null, items: [] }) as typeof b);
    const f = facts(w);
    expect(f.findingIds).toEqual([]);
    expect(f.shownOn).toEqual({});
  });

  it("leaves out a deep dive's finding (an issue ranks the week's news)", () => {
    const w = storedWorld();
    addBrief(w, briefOf("2026-11-21", { deep_dive: { finding_id: "bio-2026-0099", text: l("A longer look."), source_ids: [], why_today: "rotation" } }));
    expect(facts(w).findingIds).not.toContain("bio-2026-0099");
  });

  it("reads the items of a day file, and a day file's Breaking finding even when its items leave it out", () => {
    const w = storedWorld();
    addBrief(w, dayFileOf("2026-11-17", { items: [{ finding_id: "chem-2026-0010", new: true, update: null }], breaking: "earth-2026-0011" }));
    const f = facts(w);
    expect(f.findingIds).toContain("chem-2026-0010");
    expect(f.findingIds).toContain("earth-2026-0011");
    expect(f.shownOn["earth-2026-0011"]).toEqual(["2026-11-17"]);
  });

  it("reads the story and items of the old weekday formats alike", () => {
    // The base world's editions are old-format briefs: the 11-18 edition's story is PROTEIN and its item PROOF.
    const f = facts(storedWorld());
    expect(f.findingIds).toEqual(expect.arrayContaining([PROTEIN, PROOF]));
  });

  it("is empty for a week with no brief", () => {
    const f = facts(storedWorld(), "2026-12-26");
    expect(f.findingIds).toEqual([]);
    expect(f.shownOn).toEqual({});
    expect(f.ladder).toEqual([]);
    expect(f.breaking).toEqual([]);
  });
});

describe("breaking", () => {
  it("lists each day file's Breaking finding in the window, oldest first, each once", () => {
    const w = storedWorld();
    addBrief(w, dayFileOf("2026-11-17", { breaking: "earth-2026-0011" }));
    addBrief(w, dayFileOf("2026-11-16", { breaking: "bio-2026-0012" }));
    addBrief(w, dayFileOf("2026-11-21", { breaking: "bio-2026-0012" }));
    addBrief(w, dayFileOf(WEEK_FROM, { breaking: null }));
    expect(facts(w).breaking).toEqual(["bio-2026-0012", "earth-2026-0011"]);
  });

  it("leaves out a Breaking finding of a day outside the window, and reads none from the old formats", () => {
    const w = storedWorld();
    addBrief(w, dayFileOf("2026-11-14", { breaking: "earth-2026-0011" }));
    addBrief(w, dayFileOf("2026-11-22", { breaking: "bio-2026-0012" }));
    expect(facts(w).breaking).toEqual([]);
  });
});

describe("ladder", () => {
  it("holds a change that a brief of the window does not need to list: every entry recorded in the window", () => {
    const w = storedWorld();
    const f = findingOf(w, PROOF);
    f.rung = "checked";
    f.rung_history.push(entry("checked", "2026-11-20", { date: "2026-11-19", by: "script" }));
    // Both were recorded on 11-20 for an event of 11-19: the finding id breaks the tie.
    expect(facts(w).ladder.map((m) => m.finding_id)).toEqual([PROOF, LIGHT]);
  });

  it("is each move's from, to, date, recorded, by and route as stored", () => {
    // LIGHT's script entry: a preprint that a paper (Nature, a peer-reviewed route) lifted to Checked, recorded by the data-only edition.
    expect(facts(storedWorld()).ladder).toEqual([
      { finding_id: LIGHT, from: "preprint", to: "checked", date: "2026-11-19", recorded: DATA_ONLY, by: "script", route: "peer_review" },
    ]);
  });

  it("reads the stored route of an entry that has the key, null included, and the legacy route of one that has not", () => {
    const w = storedWorld();
    const light = findingOf(w, LIGHT);
    // The entry has no `route` key (written before R1): the legacy route of a paper at Checked is peer review.
    expect("route" in light.rung_history[1]!).toBe(false);
    expect(facts(w).ladder[0]!.route).toBe("peer_review");
    // The same entry with the key written as null reads null.
    light.rung_history[1]!.route = null;
    expect(facts(w).ladder[0]!.route).toBeNull();
    light.rung_history[1]!.route = "curator";
    expect(facts(w).ladder[0]!.route).toBe("curator");
  });

  it("reads a legacy checker route through the checkers it is given", () => {
    const w = storedWorld();
    const light = findingOf(w, LIGHT);
    light.sources[1]!.kind = "checker";
    light.sources[1]!.url = "https://example.org/entries/lattice";
    const checkers: Checker[] = [{ id: "example", name: "Example list", hosts: ["example.org"], paths: ["/entries/"], route: "curator", deny_paths: [] } as unknown as Checker];
    expect(facts(w, SATURDAY, checkers).ladder[0]!.route).toBe("curator");
    // A URL that no entry lists gets neither checker row: null.
    expect(facts(w, SATURDAY, []).ladder[0]!.route).toBeNull();
  });

  it("leaves out a finding's first entry, the seed's and the catch-up's", () => {
    const w = storedWorld();
    const f = findingOf(w, PROOF);
    f.history = true;
    f.rung_history[0]!.recorded = "2026-11-16";
    f.rung_history.push(entry("checked", "2026-11-17", { by: "seed" }), entry("confirmed", "2026-11-18", { by: "catch_up" }));
    f.rung = "confirmed";
    expect(facts(w).ladder.map((m) => m.finding_id)).toEqual([LIGHT]);
  });

  it("leaves out an entry recorded in the edition that first showed a finding a draft created, and keeps one of a history entry", () => {
    const w = storedWorld();
    // PROTEIN: created by the 11-18 edition (history false) and its Checked entry was recorded that same morning: not a change.
    expect(findingOf(w, PROTEIN).history).toBe(false);
    expect(facts(w).ladder.some((m) => m.finding_id === PROTEIN)).toBe(false);
    // A Ledger finding (history true) that the edition first shows: the same kind of entry is a change.
    const f = findingOf(w, PROOF);
    f.history = true;
    f.rung_history.push(entry("checked", EN_ONLY));
    f.rung = "checked";
    expect(facts(w).ladder.some((m) => m.finding_id === PROOF)).toBe(true);
  });

  it("leaves out an entry recorded before the window and one recorded after it", () => {
    const w = storedWorld();
    const f = findingOf(w, PROOF);
    f.rung_history.push(entry("checked", "2026-11-14", { date: "2026-11-14" }), entry("confirmed", "2026-11-22", { date: "2026-11-22" }));
    f.rung = "confirmed";
    expect(facts(w).ladder.some((m) => m.finding_id === PROOF)).toBe(false);
  });

  it("runs newest recorded first, then by date, then by finding id", () => {
    const w = storedWorld();
    const proof = findingOf(w, PROOF);
    proof.rung_history.push(entry("checked", "2026-11-20", { date: "2026-11-18" }));
    proof.rung = "checked";
    const protein = findingOf(w, PROTEIN);
    protein.rung_history.push(entry("confirmed", "2026-11-20", { date: "2026-11-18" }), entry("disputed", "2026-11-21", { date: "2026-11-21" }));
    protein.rung = "disputed";
    const ladder = facts(w).ladder;
    // 11-21 first; on 11-20 the earlier event date (11-18) comes before LIGHT's 11-19, and PROTEIN's id sorts before PROOF's.
    expect(ladder.map((m) => [m.finding_id, m.recorded, m.date])).toEqual([
      [PROTEIN, "2026-11-21", "2026-11-21"],
      [PROTEIN, "2026-11-20", "2026-11-18"],
      [PROOF, "2026-11-20", "2026-11-18"],
      [LIGHT, "2026-11-20", "2026-11-19"],
    ]);
  });

  it("keeps the history's own order for two moves of one finding recorded on one day", () => {
    const w = storedWorld();
    const f = findingOf(w, PROOF);
    f.rung_history.push(entry("checked", "2026-11-20", { date: "2026-11-19" }), entry("disputed", "2026-11-20", { date: "2026-11-19" }));
    f.rung = "disputed";
    const mine = facts(w).ladder.filter((m) => m.finding_id === PROOF);
    expect(mine.map((m) => [m.from, m.to])).toEqual([["preprint", "checked"], ["checked", "disputed"]]);
  });

  it("holds a fall as a move to disputed or retracted", () => {
    const w = storedWorld();
    const f = findingOf(w, PROOF);
    f.rung_history.push(entry("retracted", "2026-11-20", { date: "2026-11-20" }));
    f.rung = "retracted";
    expect(facts(w).ladder.find((m) => m.finding_id === PROOF)).toMatchObject({ from: "preprint", to: "retracted", by: "agent" });
  });
});

describe("waiting", () => {
  const withBig = (w: StoredWorld, id: string, published?: string): void => {
    const f = findingOf(w, id);
    f.big_if_holds = l("If it holds, it would settle a long question.");
    if (published !== undefined) f.first_published = published;
  };

  it("is each stored finding, as on D, whose big_if_holds is set and whose rung is claimed or preprint", () => {
    const w = storedWorld();
    withBig(w, PROOF);
    const f = facts(w);
    expect(f.waiting).toEqual([PROOF]);
    expect(f.waiting_total).toBe(1);
  });

  it("is empty when no finding has a big claim", () => {
    const f = facts(storedWorld());
    expect(f.waiting).toEqual([]);
    expect(f.waiting_total).toBe(0);
  });

  it("clears when the rung reaches Checked or falls, by reading the rung and never by a rewrite", () => {
    const w = storedWorld();
    withBig(w, PROOF);
    const proof = findingOf(w, PROOF);
    proof.rung_history.push(entry("checked", "2026-11-20"));
    proof.rung = "checked";
    expect(facts(w).waiting).toEqual([]);
    proof.rung_history.push(entry("disputed", "2026-11-21"));
    proof.rung = "disputed";
    expect(facts(w).waiting).toEqual([]);
    // The finding keeps its sentence: the same finding as on 11-19 (before any of that was recorded) was still waiting.
    expect(proof.big_if_holds).not.toBeNull();
    expect(facts(w, "2026-11-19").waiting).toEqual([PROOF]);
  });

  it("reads the rung as on D: an entry recorded after D does not clear it", () => {
    const w = storedWorld();
    withBig(w, PROOF);
    const proof = findingOf(w, PROOF);
    proof.rung_history.push(entry("checked", "2026-11-23"));
    proof.rung = "checked";
    expect(facts(w).waiting).toEqual([PROOF]);
    expect(facts(w, "2026-11-28").waiting).toEqual([]);
  });

  it("leaves out a finding that has no entry recorded by D", () => {
    const w = storedWorld();
    withBig(w, PROOF);
    const proof = findingOf(w, PROOF);
    proof.rung_history[0]!.recorded = "2026-11-22";
    expect(facts(w).waiting).toEqual([]);
  });

  it("runs newest first_published first, then by finding id", () => {
    const w = storedWorld();
    withBig(w, PROOF, "2026-11-12");
    withBig(w, LIGHT, "2026-11-12");
    withBig(w, PROTEIN, "2026-11-13");
    for (const id of [PROTEIN, PROOF, LIGHT]) {
      const f = findingOf(w, id);
      f.rung = "preprint";
      f.rung_history = [f.rung_history[0]!];
      f.rung_history[0]!.rung = "preprint";
    }
    expect(facts(w).waiting).toEqual([PROTEIN, PROOF, LIGHT]);
  });

  it("cuts the list to ISSUE_WAITING_MAX and counts every one in waiting_total", () => {
    const w = storedWorld();
    const proof = findingOf(w, PROOF);
    proof.big_if_holds = l("If it holds, it would matter.");
    for (let i = 0; i < ISSUE_WAITING_MAX + 3; i += 1) {
      const copy = clone(proof);
      copy.id = `math-2026-${String(100 + i).padStart(4, "0")}`;
      copy.first_published = `2026-11-${String(10 + (i % 9)).padStart(2, "0")}`;
      w.findings.push(copy);
    }
    const f = facts(w);
    expect(f.waiting).toHaveLength(ISSUE_WAITING_MAX);
    expect(f.waiting_total).toBe(ISSUE_WAITING_MAX + 4);
    const published = f.waiting.map((id) => w.findings.find((x) => x.id === id)!.first_published);
    expect([...published].sort().reverse()).toEqual(published);
  });
});

describe("purity", () => {
  it("changes nothing it reads and gives the same facts twice", () => {
    const w = storedWorld();
    addWeek(w);
    const world = deepFreeze(applyWorldOf(w));
    const a = issueWindowFacts(world, SATURDAY);
    const b = issueWindowFacts(world, SATURDAY);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });

  it("does not read the issues that are stored: the facts of a week are the same with its issue stored or not", () => {
    const w = storedWorld();
    const before = facts(w);
    addWeek(w);
    expect(w.issues).toHaveLength(1);
    expect(facts(w).findingIds).toEqual(before.findingIds);
    expect(facts(w).ladder).toEqual(before.ladder);
    expect(facts(w).waiting).toEqual(before.waiting);
  });
});

// ── The samples and the catch-up ──────────────────────────────────────────────────────────────────

describe.each([
  ["the busy sample", "fixtures/site-content"],
  ["the quiet sample", "fixtures/site-quiet"],
])("on %s", (_name, dir) => {
  const world = applyWorldOfFolder(dir);
  const weekly = (world.issues ?? []).filter((i) => i.format === "weekly");

  it("has weekly issues to read", () => {
    expect(weekly.length).toBeGreaterThan(0);
  });

  it.each(weekly.map((i) => [i.id, i] as const))("agrees with the stored issue %s on its ladder, waiting and waiting_total", (_id, issue) => {
    const f = issueWindowFacts(world, issue.date, config().checkers.checkers);
    expect(f.covers).toEqual(issue.covers);
    expect(f.ladder.map((m) => [m.finding_id, m.from, m.to, m.recorded])).toEqual(issue.ladder.map((m) => [m.finding_id, m.from, m.to, m.recorded]));
    expect(f.waiting).toEqual(issue.waiting);
    expect(f.waiting_total).toBe(issue.waiting_total);
  });

  it.each(weekly.map((i) => [i.id, i] as const))("names, in the week's findings, every finding of the stored issue %s that a day shows or moves", (_id, issue) => {
    const f = issueWindowFacts(world, issue.date, config().checkers.checkers);
    expect(f.breaking.every((id) => f.findingIds.includes(id))).toBe(true);
    // The sample's weeks rank findings the week shows, and the Breaking ones among them.
    for (const id of f.breaking) expect(issue.developments.map((d) => d.finding_id)).toContain(id);
  });

  it("keeps every fact in its contract: ids sorted, dates ascending and inside the window, ladder newest first, waiting within its maximum", () => {
    for (const issue of weekly) {
      const f = issueWindowFacts(world, issue.date);
      expect([...f.findingIds].sort(compareFindingIds)).toEqual(f.findingIds);
      for (const id of f.findingIds) {
        const days = f.shownOn[id]!;
        expect([...days].sort()).toEqual(days);
        for (const d of days) expect(d >= f.covers.from && d <= f.covers.to).toBe(true);
      }
      const recorded = f.ladder.map((m) => m.recorded);
      expect([...recorded].sort().reverse()).toEqual(recorded);
      for (const m of f.ladder) expect(m.recorded >= f.covers.from && m.recorded <= f.covers.to).toBe(true);
      expect(f.waiting.length).toBeLessThanOrEqual(ISSUE_WAITING_MAX);
      expect(f.waiting_total).toBeGreaterThanOrEqual(f.waiting.length);
    }
  });
});

describe("on the catch-up in content/", () => {
  const stored = applyWorldOfFolder("content");
  const special = (stored.issues ?? []).find((i) => i.format === "special");
  // `content/` grows every morning (a new finding, a rung change), so these cases read only what the catch-up's own push wrote: the catch-up findings with
  // the entries of that push (the seed's and the catch-up's), and no other finding. A later real entry or a later finding can then change nothing here.
  const catchUp = stored.findings.filter((f) => f.catch_up).map((f) => ({ ...f, rung_history: f.rung_history.filter((r) => r.by === "catch_up" || r.by === "seed") }));
  const world = { ...stored, findings: catchUp };

  it("has the catch-up's special issue and findings", () => {
    expect(special).toBeDefined();
    expect(catchUp.length).toBe(special!.developments.length);
  });

  it("reads the same big claims as the special issue, for a Saturday after it", () => {
    const f = issueWindowFacts(world, "2026-12-12");
    expect(f.waiting).toEqual(special!.waiting);
    expect(f.waiting_total).toBe(special!.waiting_total);
  });

  it("leaves the catch-up findings' own entries out of the ladder, though they were recorded inside the window", () => {
    const f = issueWindowFacts(world, "2026-12-12");
    const inWindow = world.findings.filter((x) => x.rung_history.some((r) => r.by === "catch_up" && r.recorded >= f.covers.from && r.recorded <= f.covers.to));
    // The entries are there to be left out: the catch-up's push recorded them inside this week.
    expect(inWindow.length).toBeGreaterThan(0);
    expect(f.ladder).toEqual([]);
  });

  it("reads the week of the day files and edition briefs stored so far", () => {
    const f = issueWindowFacts(stored, "2026-12-12");
    expect(f.covers).toEqual({ from: "2026-12-06", to: "2026-12-12" });
    for (const id of f.findingIds) expect(f.shownOn[id]!.length).toBeGreaterThan(0);
  });
});
