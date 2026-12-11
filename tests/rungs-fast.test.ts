// lib/rungs.ts, the parts of the rung watch that R3 adds (SPEC §5.8 "Fast routes"): fastRouteFindings(), the order of the findings the
// fast routes read for outside checks, with the rotation that gives a finding a budget did not reach its turn the next morning;
// rungWatchOrder()'s second group, the waiting big claims, after the last 14 days' findings and before the rest; and the three fixed
// notes of the proposal kinds the fast routes add. The findings are made up (sample ids and dates); only the notes are read from the spec.
// New for this project; Cyber's lib/ has no counterpart.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import {
  FAST_PROPOSAL_NOTES, FAST_READS, FAST_ROUTE_ROUTE, fastRouteFindings, rungWatchOrder, type FastCandidate, type FastRead, type WatchCandidate,
} from "@/lib/rungs";
import { PROPOSAL_KINDS, PROPOSAL_ORDER, RungProposal } from "@/lib/schema/context";
import { ALL_RUNGS, RUNG_ROUTES, type Rung } from "@/lib/vocab";
import { REPO } from "@/tests/helpers/harness";

const TODAY = "2026-11-23";

/** A claimed finding with an AI role, one read to make, nothing held and never read: each test changes what it is about. */
const cand = (id: string, over: Partial<FastCandidate> = {}): FastCandidate => ({
  id, rung: "claimed", first_published: "2026-11-01", big_if_holds: false, ai: true, reads: ["machine_proof"], held: [], last_read: null, ...over,
});
const ids = (n: number, prefix = "bio"): string[] => Array.from({ length: n }, (_, i) => `${prefix}-2026-${String(i + 1).padStart(4, "0")}`);

describe("FAST_READS and FAST_ROUTE_ROUTE: the routes the watch has a script read for", () => {
  it("holds three reads, none for experts, each looking for the route of its own name", () => {
    expect([...FAST_READS]).toEqual(["machine_proof", "curator", "rerun"]);
    expect(Object.keys(FAST_ROUTE_ROUTE).sort()).toEqual(["curator", "machine_proof", "rerun"]);
    for (const read of FAST_READS) {
      expect(FAST_ROUTE_ROUTE[read]).toBe(read);
      expect(RUNG_ROUTES).toContain(FAST_ROUTE_ROUTE[read]);
    }
    expect(FAST_READS as readonly string[]).not.toContain("experts");
    expect(Object.values(FAST_ROUTE_ROUTE)).not.toContain("experts");
  });
});

describe("fastRouteFindings: which findings the fast routes read, in what order (SPEC §5.8)", () => {
  it("puts the waiting big claims first, then the other claims and preprints, then the Checked findings that still lack a route", () => {
    const findings = [
      cand("bio-2026-0001", { rung: "checked", held: ["peer_review"] }),
      cand("bio-2026-0002", { rung: "preprint" }),
      cand("bio-2026-0003", { big_if_holds: true }),
      cand("bio-2026-0004"),
      cand("bio-2026-0005", { rung: "preprint", big_if_holds: true }),
    ];
    expect(fastRouteFindings(findings, 20)).toEqual(["bio-2026-0003", "bio-2026-0005", "bio-2026-0002", "bio-2026-0004", "bio-2026-0001"]);
  });

  it("orders each of the three groups by the last full read, a finding never read before any other, then the newest first_published, then the id", () => {
    const findings = [
      cand("bio-2026-0010", { last_read: "2026-11-20" }),
      cand("bio-2026-0011", { last_read: "2026-11-10", first_published: "2026-10-01" }),
      cand("bio-2026-0012", { last_read: "2026-11-10", first_published: "2026-11-15" }),
      cand("bio-2026-0013", { first_published: "2026-10-20" }),
      cand("bio-2026-0014", { first_published: "2026-11-02" }),
      cand("bio-2026-0015", { first_published: "2026-11-02" }),
      cand("bio-2026-0016", { rung: "checked", last_read: "2026-11-01" }),
      cand("bio-2026-0017", { rung: "checked" }),
    ];
    expect(fastRouteFindings(findings, 20)).toEqual([
      "bio-2026-0014", "bio-2026-0015", "bio-2026-0013", // never read: newest first_published, then id
      "bio-2026-0012", "bio-2026-0011", //                  read on 11-10: newest first_published first
      "bio-2026-0010", //                                   read on 11-20
      "bio-2026-0017", "bio-2026-0016", //                  Checked: never read, then 11-01
    ]);
  });

  it("orders ties by the id in the order publish gave them, not in text order", () => {
    const findings = [cand("math-2026-0142"), cand("hum-2026-0005"), cand("bio-2026-0099")];
    expect(fastRouteFindings(findings, 20)).toEqual(["hum-2026-0005", "bio-2026-0099", "math-2026-0142"]);
  });

  it("keeps the rotation inside the waiting big claims: a big claim read yesterday waits behind one never read", () => {
    const findings = [cand("bio-2026-0001", { big_if_holds: true, last_read: "2026-11-22" }), cand("bio-2026-0002", { big_if_holds: true }), cand("bio-2026-0003")];
    expect(fastRouteFindings(findings, 20)).toEqual(["bio-2026-0002", "bio-2026-0001", "bio-2026-0003"]);
  });

  it("never lets a Checked finding crowd a claim out of the cap: the cap is filled by the claims first", () => {
    const claims = ids(5);
    const checked = ids(4, "phys").map((id) => cand(id, { rung: "checked", first_published: "2026-11-20" }));
    const findings = [...checked, ...claims.map((id) => cand(id, { first_published: "2026-01-01" }))];
    expect(fastRouteFindings(findings, 5)).toEqual(claims);
    expect(fastRouteFindings(findings, 3)).toEqual(claims.slice(0, 3));
    // A Checked finding takes only the places the claims leave.
    expect(fastRouteFindings(findings, 7)).toEqual([...claims, "phys-2026-0001", "phys-2026-0002"]);
    expect(fastRouteFindings(findings, 100)).toHaveLength(9);
  });

  it("puts a waiting big claim before every other claim, whatever the other's last read or date", () => {
    const findings = [cand("bio-2026-0001", { first_published: "2026-11-22" }), cand("bio-2026-0002", { big_if_holds: true, last_read: "2026-11-22", first_published: "2020-01-01" })];
    expect(fastRouteFindings(findings, 20)).toEqual(["bio-2026-0002", "bio-2026-0001"]);
    expect(fastRouteFindings(findings, 1)).toEqual(["bio-2026-0002"]);
  });

  it("never reads a Disputed or Retracted finding, a Confirmed or an Applied one", () => {
    const findings = ALL_RUNGS.map((rung: Rung, i) => cand(`bio-2026-${String(i + 1).padStart(4, "0")}`, { rung, held: [], big_if_holds: rung === "claimed" }));
    expect(fastRouteFindings(findings, 20)).toEqual(["bio-2026-0001", "bio-2026-0002", "bio-2026-0003"]);
    expect(ALL_RUNGS.slice(0, 3)).toEqual(["claimed", "preprint", "checked"]);
    for (const rung of ["disputed", "retracted", "confirmed", "applied"] as const) {
      expect(fastRouteFindings([cand("bio-2026-0001", { rung, big_if_holds: true })], 20), rung).toEqual([]);
    }
  });

  it("drops a finding with no AI role as filed, and a finding with no read to make", () => {
    const findings = [
      cand("bio-2026-0001", { ai: false }),
      cand("bio-2026-0002", { reads: [] }),
      cand("bio-2026-0003", { ai: false, big_if_holds: true }),
      cand("bio-2026-0004", { rung: "checked", ai: false }),
      cand("bio-2026-0005", { rung: "checked", reads: [] }),
      cand("bio-2026-0006"),
    ];
    expect(fastRouteFindings(findings, 20)).toEqual(["bio-2026-0006"]);
  });

  it("takes a Checked finding only when some read looks for a route it does not hold, the case a second route (two_routes) would need", () => {
    const checked = (id: string, held: FastCandidate["held"], reads: readonly FastRead[]) => cand(id, { rung: "checked", held, reads });
    const findings = [
      checked("bio-2026-0001", ["machine_proof"], ["machine_proof"]), //                 only read looks for the route it holds
      checked("bio-2026-0002", ["machine_proof"], ["machine_proof", "curator"]), //      the curator read looks for another
      checked("bio-2026-0003", ["peer_review"], ["rerun"]), //                           a route the finding lacks
      checked("bio-2026-0004", ["curator", "machine_proof", "rerun"], ["machine_proof", "curator", "rerun"]), // holds all three
      checked("bio-2026-0005", [], ["curator"]), //                                      holds none (a script change may have left a null route)
      checked("bio-2026-0006", ["rerun"], []), //                                        nothing to read
    ];
    expect(fastRouteFindings(findings, 20)).toEqual(["bio-2026-0002", "bio-2026-0003", "bio-2026-0005"]);
  });

  it("does not ask what a claim holds: a Claimed or Preprint finding is read whatever its held routes", () => {
    const findings = [cand("bio-2026-0001", { held: ["machine_proof"], reads: ["machine_proof"] }), cand("bio-2026-0002", { rung: "preprint", held: ["curator"], reads: ["curator"] })];
    expect(fastRouteFindings(findings, 20)).toEqual(["bio-2026-0001", "bio-2026-0002"]);
  });

  it("cuts to the cap after ordering, and a cap of zero reads nothing", () => {
    const findings = ids(6).map((id, i) => cand(id, { first_published: addDays("2026-11-01", i) }));
    const all = [...ids(6)].reverse();
    expect(fastRouteFindings(findings, 20)).toEqual(all);
    expect(fastRouteFindings(findings, 6)).toEqual(all);
    expect(fastRouteFindings(findings, 4)).toEqual(all.slice(0, 4));
    expect(fastRouteFindings(findings, 1)).toEqual(all.slice(0, 1));
    expect(fastRouteFindings(findings, 0)).toEqual([]);
    expect(fastRouteFindings([], 20)).toEqual([]);
  });

  it("refuses a cap that is not a whole number of zero or more", () => {
    for (const max of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => fastRouteFindings([], max), String(max)).toThrow(new RangeError(`fast_route_max must be a non-negative integer, got ${max}`));
    }
  });

  it("gives the same order for every arrangement of the findings it is given (7! = 5,040 of them)", () => {
    const findings = [
      cand("bio-2026-0040", { big_if_holds: true, last_read: "2026-11-20" }),
      cand("bio-2026-0041", { big_if_holds: true }),
      cand("bio-2026-0030", { last_read: "2026-11-01" }),
      cand("bio-2026-0031"),
      cand("bio-2026-0032", { rung: "preprint", first_published: "2026-11-10" }),
      cand("bio-2026-0020", { rung: "checked" }),
      cand("bio-2026-0021", { rung: "checked", last_read: "2026-11-05" }),
    ];
    const expected = ["bio-2026-0041", "bio-2026-0040", "bio-2026-0032", "bio-2026-0031", "bio-2026-0030", "bio-2026-0020", "bio-2026-0021"];
    const permute = (items: FastCandidate[]): FastCandidate[][] =>
      items.length <= 1 ? [items] : items.flatMap((item, i) => permute([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
    const all = permute(findings);
    expect(all).toHaveLength(5040);
    const wrong = all.filter((arrangement) => fastRouteFindings(arrangement, 20).join() !== expected.join());
    expect(wrong).toHaveLength(0);
  });

  it("rotates the findings a cap did not reach into the next morning: with 7 claims and a cap of 3, every claim is read within 3 mornings", () => {
    // A morning reads the three it returns and marks them with its date, as `cache/rung-watch.json` `fast` does.
    const findings = ids(7).map((id) => cand(id));
    const last: Record<string, string> = {};
    const seen: string[][] = [];
    for (let day = 0; day < 6; day += 1) {
      const date = addDays(TODAY, day);
      const today = fastRouteFindings(findings.map((f) => ({ ...f, last_read: last[f.id] ?? null })), 3);
      seen.push(today.map((id) => id.slice(-1)));
      for (const id of today) last[id] = date;
    }
    // Morning 1: all never read, so 1 2 3. Morning 2: 4 5 6, still never read. Morning 3: 7, never read, then 1 2 (read on morning 1) by id.
    expect(seen.slice(0, 3)).toEqual([["1", "2", "3"], ["4", "5", "6"], ["7", "1", "2"]]);
    expect(new Set(seen.slice(0, 3).flat()).size).toBe(7);
  });

  it("gives a Checked finding the places claims leave and rotates among the Checked ones too", () => {
    const claims = ids(2).map((id) => cand(id));
    const checked = ids(4, "phys").map((id) => cand(id, { rung: "checked" }));
    const last: Record<string, string> = {};
    const seen: string[][] = [];
    for (let day = 0; day < 4; day += 1) {
      const date = addDays(TODAY, day);
      const today = fastRouteFindings([...claims, ...checked].map((f) => ({ ...f, last_read: last[f.id] ?? null })), 3);
      seen.push(today);
      for (const id of today) last[id] = date;
    }
    // A morning reads both claims and one Checked finding: the claims fill their places first whatever their last read, and the four Checked
    // findings take the third place in turn, the one read longest ago (or never) first.
    expect(seen.map((s) => s.slice(0, 2))).toEqual(Array(4).fill(["bio-2026-0001", "bio-2026-0002"]));
    expect(seen.map((s) => s[2])).toEqual(["phys-2026-0001", "phys-2026-0002", "phys-2026-0003", "phys-2026-0004"]);
  });

  it("changes neither the findings nor their lists", () => {
    const findings = Object.freeze([
      Object.freeze(cand("bio-2026-0002", { reads: Object.freeze(["machine_proof", "rerun"] as FastRead[]), held: Object.freeze([]) })),
      Object.freeze(cand("bio-2026-0001", { big_if_holds: true })),
    ]);
    expect(fastRouteFindings(findings, 5)).toEqual(["bio-2026-0001", "bio-2026-0002"]);
  });
});

describe("rungWatchOrder: the second group, the waiting big claims (SPEC §5.8)", () => {
  const cand = (id: string, over: Partial<WatchCandidate> = {}): WatchCandidate => ({ id, rung: "claimed", first_brief: "2026-01-01", ...over });
  const order = (findings: WatchCandidate[], checked: Record<string, string>, max = 300): string[] => rungWatchOrder(findings, checked, TODAY, max);

  it("puts a waiting big claim first briefed before the last 14 days after the last 14 days' findings and before the rest", () => {
    const findings = [
      cand("bio-2026-0001"), // an old claim, never checked, the lowest id: before a waiting claim if the group did not exist
      cand("bio-2026-0002", { big_if_holds: true }), //          waiting, never checked
      cand("bio-2026-0090", { first_brief: "2026-11-20" }), //   recent
      cand("bio-2026-0003"),
    ];
    expect(order(findings, {})).toEqual(["bio-2026-0090", "bio-2026-0002", "bio-2026-0001", "bio-2026-0003"]);
  });

  it("orders the waiting claims by their last check, a claim never checked first, ties by id, as the rest are", () => {
    const findings = [
      cand("bio-2026-0004", { big_if_holds: true }),
      cand("bio-2026-0003", { big_if_holds: true }),
      cand("bio-2026-0002", { big_if_holds: true }),
      cand("bio-2026-0001", { big_if_holds: true }),
    ];
    expect(order(findings, { "bio-2026-0001": "2026-11-01", "bio-2026-0002": "2026-10-01", "bio-2026-0003": "2026-10-01" })).toEqual([
      "bio-2026-0004", "bio-2026-0002", "bio-2026-0003", "bio-2026-0001",
    ]);
  });

  it("lists a recent waiting claim once, in the recent group", () => {
    const findings = [cand("bio-2026-0001", { first_brief: "2026-11-10", big_if_holds: true }), cand("bio-2026-0002", { first_brief: "2026-11-21" }), cand("bio-2026-0003", { big_if_holds: true })];
    expect(order(findings, {})).toEqual(["bio-2026-0002", "bio-2026-0001", "bio-2026-0003"]);
  });

  it("leaves the order as it was when no finding is flagged, or the flag is false", () => {
    const base = [cand("soc-2026-0003"), cand("bio-2026-0004"), cand("chem-2026-0001", { first_brief: "2026-11-15" }), cand("math-2026-0002"), cand("phys-2026-0005")];
    const checked = { "soc-2026-0003": "2026-10-01", "bio-2026-0004": "2026-09-01", "phys-2026-0005": "2026-09-01" };
    const without = order(base, checked);
    expect(without).toEqual(["chem-2026-0001", "math-2026-0002", "bio-2026-0004", "phys-2026-0005", "soc-2026-0003"]);
    expect(order(base.map((f) => ({ ...f, big_if_holds: false })), checked)).toEqual(without);
  });

  it("never follows a retracted claim, flagged or not, and follows a disputed one", () => {
    const findings = [cand("bio-2026-0001", { rung: "retracted", big_if_holds: true }), cand("bio-2026-0002", { rung: "disputed", big_if_holds: true }), cand("bio-2026-0003")];
    expect(order(findings, {})).toEqual(["bio-2026-0002", "bio-2026-0003"]);
  });

  it("cuts the plain rest first, then the waiting claims, then the last 14 days' findings", () => {
    const findings = [cand("bio-2026-0001"), cand("bio-2026-0002", { big_if_holds: true }), cand("bio-2026-0003", { first_brief: "2026-11-20" })];
    expect(order(findings, {}, 3)).toEqual(["bio-2026-0003", "bio-2026-0002", "bio-2026-0001"]);
    expect(order(findings, {}, 2)).toEqual(["bio-2026-0003", "bio-2026-0002"]);
    expect(order(findings, {}, 1)).toEqual(["bio-2026-0003"]);
  });

  it("checks every waiting claim every morning while the cap holds the last 14 days' findings and the waiting claims together", () => {
    // 6 waiting claims, 4 recent findings and 40 others against a cap of 12 (at least 10): the claims are in every morning's list and the
    // others share the two places left, so each of them comes round.
    const waiting = ids(6).map((id) => cand(id, { big_if_holds: true }));
    const recent = ids(4, "math").map((id) => cand(id, { first_brief: "2026-11-22" }));
    const others = ids(40, "soc").map((id) => cand(id));
    const checked: Record<string, string> = {};
    const reached = new Set<string>();
    for (let day = 0; day < 22; day += 1) {
      const date = addDays(TODAY, day);
      const today = rungWatchOrder([...waiting, ...recent, ...others].map((f) => (f.first_brief === "2026-11-22" ? { ...f, first_brief: addDays(date, -1) } : f)), checked, date, 12);
      for (const f of [...waiting, ...recent]) expect(today, `${f.id} on day ${day}`).toContain(f.id);
      for (const id of today) {
        checked[id] = date;
        if (id.startsWith("soc")) reached.add(id);
      }
    }
    expect(reached.size).toBe(40);
  });

  it("leaves a waiting claim out of the morning's list when the cap is smaller than the two groups together (the limit SPEC §5.8 states)", () => {
    const waiting = ids(5).map((id) => cand(id, { big_if_holds: true }));
    const recent = ids(3, "math").map((id) => cand(id, { first_brief: "2026-11-22" }));
    expect(order([...waiting, ...recent], {}, 6)).toEqual(["math-2026-0001", "math-2026-0002", "math-2026-0003", "bio-2026-0001", "bio-2026-0002", "bio-2026-0003"]);
  });
});

describe("FAST_PROPOSAL_NOTES: the fixed notes of the three kinds the fast routes add (SPEC §5.8)", () => {
  const spec = fs.readFileSync(path.join(REPO, "SPEC.md"), "utf8");

  it("holds one note for each of the three kinds, and the kinds are in PROPOSAL_KINDS", () => {
    expect(Object.keys(FAST_PROPOSAL_NOTES)).toEqual(["proof_accepted", "curator_record", "rerun_candidate"]);
    for (const kind of Object.keys(FAST_PROPOSAL_NOTES)) expect(PROPOSAL_KINDS as readonly string[]).toContain(kind);
  });

  it("words each note as the spec does, in plain English with no dash and at most 300 characters", () => {
    expect(FAST_PROPOSAL_NOTES).toEqual({
      proof_accepted: "A merged mathlib pull request names this finding's paper. Check that it proves the stated result before any rung change.",
      curator_record: "A curator's page this finding cites has changed. Check whether it now records the result as solved or checked.",
      rerun_candidate: "A newer work citing this finding mentions reproducing it. Check that another team reran it with the released code, data or weights.",
    });
    for (const [kind, note] of Object.entries(FAST_PROPOSAL_NOTES)) {
      expect(note.length, kind).toBeLessThanOrEqual(300);
      expect(note, kind).not.toMatch(/[\u2013\u2014]/);
      // The spec states the words once, as the fixed template of the kind.
      expect(spec, kind).toContain(`"${note}"`);
    }
  });

  it("makes a proposal the schema accepts for each kind, to Checked or to Confirmed", () => {
    for (const [kind, note] of Object.entries(FAST_PROPOSAL_NOTES)) {
      for (const to of ["checked", "confirmed"] as const) {
        const proposal = { finding_id: "math-2026-0001", kind, to, date: "2026-11-20", url: "https://example.org/sample", note };
        expect(RungProposal.safeParse(proposal).success, `${kind} ${to}`).toBe(true);
      }
    }
  });

  it("sorts the three kinds after journal_version and before correction, in the order the notes are listed", () => {
    const place = (kind: string): number => (PROPOSAL_ORDER as readonly string[]).indexOf(kind);
    expect(place("journal_version")).toBeLessThan(place("proof_accepted"));
    expect(place("proof_accepted")).toBe(place("journal_version") + 1);
    expect(place("curator_record")).toBe(place("proof_accepted") + 1);
    expect(place("rerun_candidate")).toBe(place("curator_record") + 1);
    expect(place("rerun_candidate")).toBeLessThan(place("correction"));
  });
});
