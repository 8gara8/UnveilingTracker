// lib/metrics/ledger-stats.ts (SPEC §5.5 C: AI's share of the Landmarks, §5.6 D: the Hold rate, §4.10 filedAs on D - 1, §5.2 the
// quotable counts): C's rows, baseline and ids built by hand from a table of findings, each exclusion on its own, the
// correction day (a correction dated D counts from D + 1), D's cases at every boundary, the four cases §5.6 names, the
// outcomes held, fell and open, `too_few` at 29 and 30, and the quotable figures. New for this project; Cyber has no
// counterpart.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "@/lib/config";
import { loadContent } from "@/lib/content";
import { addDays } from "@/lib/dates";
import {
  BASELINE_LAST_YEAR, CHECK_SPEED_GROUPS, FIRST_YEAR, HOLD_KINDS, checkSpeed, checkSpeedQuotable, holdRate, isHoldCase,
  landmarkCounts as landmarkCountsOf, landmarksThisYear, ledgerQuotable, medianDays,
  type CheckSpeedSettings, type HoldSettings, type LedgerFinding, type SpeedCell,
} from "@/lib/metrics/ledger-stats";
import { filedAs, hasAiRole, isCounted, type FilingCorrection } from "@/lib/items";
import { isCountedRung } from "@/lib/rungs";
import { MetricPath } from "@/lib/schema/common";
import { CheckSpeed as CheckSpeedSchema, Hold, Landmarks, type CheckSpeed } from "@/lib/schema/metrics";
import { AI_ROLES, ALL_RUNGS, FINDING_KINDS, SIGNIFICANCE, type AiRole, type FindingKind, type Rung } from "@/lib/vocab";

const CHECKERS = loadConfig().checkers.checkers;
const landmarkCounts = (findings: readonly LedgerFinding[], corrections: readonly FilingCorrection[], date: string) =>
  landmarkCountsOf(findings, corrections, CHECKERS, date);

/** A history entry with no `route` key (recorded before R1), dated the day it was recorded and citing the finding's one source. */
const ent = (rung: Rung, recorded: string, over: Partial<LedgerFinding["rung_history"][number]> = {}): LedgerFinding["rung_history"][number] =>
  ({ rung, date: recorded, recorded, source_id: "s1", ...over });

const D = "2026-11-23"; // the edition: C and D read the findings as corrections filed them on 2026-11-22
const SETTINGS: HoldSettings = { min_cases: 30, hold_after_days: 182 };

/** A stored Landmark result at Checked with an AI role, first published and first briefed in March 2026. */
const lf = (id: string, over: Partial<LedgerFinding> = {}): LedgerFinding => ({
  id,
  field: "biology",
  subfield: "proteins",
  kind: "result",
  significance: "landmark",
  ai: { role: "ai_solved", confidence: "confirmed" },
  rung: "checked",
  rung_history: [ent("checked", "2026-05-04")],
  first_published: "2026-03-01",
  first_brief: "2026-03-05",
  history: false,
  sources: [{ id: "s1", kind: "paper", url: "https://example.org/paper" }],
  artefacts: { trial: [] },
  who: [],
  reactions: [],
  ...over,
});

const correction = (id: string, date: string, findingId: string, path: string, after: string, over: Partial<FilingCorrection> = {}): FilingCorrection => ({
  id, date, finding_id: findingId, type: "update", path, after: { en: after }, ...over,
});

/** Freezes a value and everything in it, so any write to it throws in strict mode. */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}

describe("the constants", () => {
  it("start C at 2015, end the baseline at 2019 and take the three kinds of D's cases", () => {
    expect(FIRST_YEAR).toBe(2015);
    expect(BASELINE_LAST_YEAR).toBe(2019);
    expect([...HOLD_KINDS]).toEqual(["result", "capability", "check"]);
  });
});

// ── C ────────────────────────────────────────────────────────────────────────────────────────────

describe("landmarkCounts: the rows, the baseline and the ids", () => {
  // Landmarks by year of first_published: [year, with an AI role, without one].
  const TABLE: [number, number, number][] = [
    [2015, 1, 1], [2016, 0, 0], [2017, 2, 1], [2018, 1, 0], [2019, 1, 3], [2020, 2, 0], [2025, 3, 2], [2026, 2, 1],
  ];
  const AI_ROLES_USED: AiRole[] = ["ai_proposed", "ai_solved", "ai_ran", "ai_tool", "ai_checked"];

  /** The findings of TABLE, ids in the order publish gave them (year, then counter), and the same ids as a list. */
  function build(): { findings: LedgerFinding[]; ids: string[] } {
    const findings: LedgerFinding[] = [];
    let counter = 0;
    for (const [year, ai, other] of TABLE) {
      for (let i = 0; i < ai + other; i += 1) {
        counter += 1;
        const id = `bio-${year}-${String(counter).padStart(4, "0")}`;
        const role: AiRole = i < ai ? AI_ROLES_USED[i % 5]! : "none";
        findings.push(lf(id, { first_published: `${year}-06-15`, ai: { role, confidence: role === "none" ? null : "confirmed" } }));
      }
    }
    return { findings, ids: findings.map((f) => f.id) };
  }

  it("makes one row for every year from 2015 to the year of D, a year with no Landmark included", () => {
    // 2015: 1 AI + 1 other = 2 all, ai 1.     2016: none.                     2017: 2 AI + 1 other = 3, ai 2.
    // 2018: 1 AI = 1, ai 1.                   2019: 1 AI + 3 other = 4, ai 1. 2020: 2 AI = 2, ai 2.
    // 2021 to 2024: none.                     2025: 3 AI + 2 other = 5, ai 3. 2026: 2 AI + 1 other = 3, ai 2.
    const { landmarks } = landmarkCounts(build().findings, [], D);
    expect(landmarks.by_year).toEqual([
      { year: 2015, ai: 1, all: 2 }, { year: 2016, ai: 0, all: 0 }, { year: 2017, ai: 2, all: 3 }, { year: 2018, ai: 1, all: 1 },
      { year: 2019, ai: 1, all: 4 }, { year: 2020, ai: 2, all: 2 }, { year: 2021, ai: 0, all: 0 }, { year: 2022, ai: 0, all: 0 },
      { year: 2023, ai: 0, all: 0 }, { year: 2024, ai: 0, all: 0 }, { year: 2025, ai: 3, all: 5 }, { year: 2026, ai: 2, all: 3 },
    ]);
  });

  it("adds 2015 to 2019 up as the baseline and leaves 2020 out of it", () => {
    // ai: 1 + 0 + 2 + 1 + 1 = 5.   all: 2 + 0 + 3 + 1 + 4 = 10.
    expect(landmarkCounts(build().findings, [], D).landmarks.baseline).toEqual({ ai: 5, all: 10 });
  });

  it("lists every finding counted, with or without an AI role, in the order publish gave the ids, whatever the order given", () => {
    const { findings, ids } = build();
    expect(ids).toHaveLength(20); // 2 + 0 + 3 + 1 + 4 + 2 + 5 + 3
    expect(landmarkCounts(findings, [], D).ids).toEqual(ids);
    expect(landmarkCounts([...findings].reverse(), [], D).ids).toEqual(ids);
  });

  it("sorts ids by year, then counter, then field code, and not as text", () => {
    const findings = [
      lf("math-2026-0142", { first_published: "2026-02-01" }),
      lf("bio-2026-0099", { first_published: "2026-02-01" }),
      lf("hum-2025-0300", { first_published: "2025-02-01" }),
      lf("hum-2026-0099", { first_published: "2026-02-01" }),
    ];
    expect(landmarkCounts(findings, [], D).ids).toEqual(["hum-2025-0300", "bio-2026-0099", "hum-2026-0099", "math-2026-0142"]);
  });

  it("gives a row of zeros for every year and an empty list of ids when there is no finding", () => {
    const { landmarks, ids } = landmarkCounts([], [], D);
    expect(landmarks.by_year).toHaveLength(12);
    expect(landmarks.by_year.every((row) => row.ai === 0 && row.all === 0)).toBe(true);
    expect(landmarks.by_year[0]!.year).toBe(2015);
    expect(landmarks.by_year[11]!.year).toBe(2026);
    expect(landmarks.baseline).toEqual({ ai: 0, all: 0 });
    expect(ids).toEqual([]);
  });

  it("runs the rows to the year of D, and the baseline stays 2015 to 2019 whichever year that is", () => {
    // checked on the day each was first published, so the old bar (read as of D - 1) finds an entry in every year that is asked
    const findings = [
      lf("bio-2019-0001", { first_published: "2019-12-31", rung_history: [ent("checked", "2019-12-30")] }),
      lf("bio-2020-0001", { first_published: "2020-01-01", rung_history: [ent("checked", "2020-01-01")] }),
    ];
    const in2020 = landmarkCounts(findings, [], "2020-03-02");
    expect(in2020.landmarks.by_year.map((r) => r.year)).toEqual([2015, 2016, 2017, 2018, 2019, 2020]);
    expect(in2020.landmarks.baseline).toEqual({ ai: 1, all: 1 });
    expect(in2020.landmarks.by_year[5]).toEqual({ year: 2020, ai: 1, all: 1 });
    const in2019 = landmarkCounts(findings, [], "2019-12-31");
    expect(in2019.landmarks.by_year.map((r) => r.year)).toEqual([2015, 2016, 2017, 2018, 2019]);
    expect(in2019.ids).toEqual(["bio-2019-0001"]);
    const in2027 = landmarkCounts(findings, [], "2027-01-05");
    expect(in2027.landmarks.by_year).toHaveLength(13);
    expect(in2027.landmarks.by_year[12]).toEqual({ year: 2027, ai: 0, all: 0 });
  });

  it("files a finding in the year of first_published, not the year of its first brief or of its id", () => {
    const finding = lf("bio-2017-0001", { first_published: "2016-12-31", first_brief: "2017-01-03" });
    const { landmarks } = landmarkCounts([finding], [], D);
    expect(landmarks.by_year.find((r) => r.year === 2016)).toEqual({ year: 2016, ai: 1, all: 1 });
    expect(landmarks.by_year.find((r) => r.year === 2017)).toEqual({ year: 2017, ai: 0, all: 0 });
  });

  it("leaves out a finding first published before 2015 or after the year of D, and keeps the first and last days of the range", () => {
    const findings = [
      lf("bio-2014-0001", { first_published: "2014-12-31" }),
      lf("bio-2015-0001", { first_published: "2015-01-01" }),
      lf("bio-2026-0001", { first_published: "2026-12-31" }),
      lf("bio-2027-0001", { first_published: "2027-01-01" }),
    ];
    const { landmarks, ids } = landmarkCounts(findings, [], D);
    expect(ids).toEqual(["bio-2015-0001", "bio-2026-0001"]);
    expect(landmarks.by_year[0]).toEqual({ year: 2015, ai: 1, all: 1 });
    expect(landmarks.by_year[11]).toEqual({ year: 2026, ai: 1, all: 1 });
    expect(landmarks.baseline).toEqual({ ai: 1, all: 1 });
  });

  it("counts a finding that entered the Ledger as history, which gives C its before-AI years", () => {
    expect(landmarkCounts([lf("bio-2016-0001", { first_published: "2016-05-01", first_brief: null, history: true })], [], D).ids).toEqual(["bio-2016-0001"]);
  });

  it("changes neither the findings nor the corrections", () => {
    const { findings } = build();
    const corrections = [correction("C-0001", "2026-06-01", findings[0]!.id, "significance", "major")];
    deepFreeze(findings);
    deepFreeze(corrections);
    expect(landmarkCounts(findings, corrections, D).ids).toHaveLength(19);
  });

  it("gives a result the Landmarks schema accepts: oldest year first, the baseline adding 2015 to 2019 up", () => {
    const { landmarks } = landmarkCounts(build().findings, [], D);
    expect(Landmarks.safeParse(landmarks).success).toBe(true);
  });
});

describe("landmarkCounts: what is left out", () => {
  const ids = (findings: LedgerFinding[], corrections: FilingCorrection[] = [], date = D): string[] => landmarkCounts(findings, corrections, date).ids;

  it("counts only Landmarks, whichever the other significances", () => {
    for (const significance of SIGNIFICANCE) {
      expect(ids([lf("bio-2026-0001", { significance })]), significance).toEqual(significance === "landmark" ? ["bio-2026-0001"] : []);
    }
  });

  it("counts a Landmark of every kind but a setback, even one with a counted rung", () => {
    for (const kind of FINDING_KINDS) {
      expect(ids([lf("bio-2026-0001", { kind })]), kind).toEqual(kind === "setback" ? [] : ["bio-2026-0001"]);
    }
  });

  it("counts a Landmark at Checked, Confirmed or Applied and at no other rung", () => {
    for (const rung of ALL_RUNGS) {
      const counted = ["checked", "confirmed", "applied"].includes(rung);
      expect(ids([lf("bio-2026-0001", { rung })]), rung).toEqual(counted ? ["bio-2026-0001"] : []);
    }
  });

  it("counts a Landmark with no AI role in all and not in ai, and one with any role in both", () => {
    for (const role of AI_ROLES) {
      const row = landmarkCounts([lf("bio-2026-0001", { ai: { role, confidence: role === "none" ? null : "claimed" } })], [], D).landmarks.by_year[11];
      expect(row, role).toEqual({ year: 2026, ai: role === "none" ? 0 : 1, all: 1 });
    }
  });

  it("is not changed by a Landmark setback with a counted rung (SPEC §5.6's first test)", () => {
    const setback = lf("bio-2026-0001", { kind: "setback", rung: "checked" });
    const withIt = landmarkCounts([setback, lf("bio-2026-0002")], [], D);
    const without = landmarkCounts([lf("bio-2026-0002")], [], D);
    expect(withIt).toEqual(without);
    expect(withIt.landmarks.by_year[11]).toEqual({ year: 2026, ai: 1, all: 1 });
  });
});

describe("landmarkCounts: exclusion (c), the 2026 catch-up's Landmarks with no frame entry (SPEC §8.14)", () => {
  const base = [lf("bio-2026-0001"), lf("bio-2026-0002", { ai: { role: "none", confidence: null } }), lf("bio-2020-0001", { first_published: "2020-03-01" })];
  const without = landmarkCounts(base, [], D);
  const thisYear = (findings: LedgerFinding[]) => landmarkCounts(findings, [], D).landmarks.by_year[11];

  it("changes neither all nor ai when a catch-up Landmark that meets the old bar has a null frame entry", () => {
    const catchUp = lf("bio-2026-0010", { catch_up: true, ledger_frame: null });
    const added = landmarkCounts([...base, catchUp], [], D);
    expect(added.landmarks).toEqual(without.landmarks);
    expect(added.ids).toEqual(without.ids);
    expect(added.ids).not.toContain("bio-2026-0010");
  });

  it("leaves out a catch-up Landmark with no AI role and a null frame entry just the same", () => {
    const none = lf("bio-2026-0011", { catch_up: true, ledger_frame: null, ai: { role: "none", confidence: null } });
    expect(landmarkCounts([...base, none], [], D)).toEqual(without);
  });

  it("leaves out a catch-up Landmark with no frame key at all, as a null one", () => {
    expect(landmarkCounts([...base, lf("bio-2026-0012", { catch_up: true })], [], D)).toEqual(without);
  });

  it("leaves out a catch-up Landmark of an older year too, in whatever year row its first record falls", () => {
    const older = lf("bio-2025-0001", { catch_up: true, ledger_frame: null, first_published: "2025-11-20", first_brief: null });
    const added = landmarkCounts([...base, older], [], D);
    expect(added.landmarks).toEqual(without.landmarks);
    expect(added.landmarks.by_year.find((row) => row.year === 2025)).toEqual({ year: 2025, ai: 0, all: 0 });
  });

  it("counts a catch-up Landmark that has a frame entry, in all and, with an AI role, in ai", () => {
    const framed = lf("bio-2026-0020", { catch_up: true, ledger_frame: "science-boty-2026" });
    expect(thisYear([...base, framed])).toEqual({ year: 2026, ai: 2, all: 3 });
    expect(landmarkCounts([...base, framed], [], D).ids).toContain("bio-2026-0020");
  });

  it("counts a framed catch-up Landmark with no AI role in all and not in ai", () => {
    const framed = lf("bio-2026-0021", { catch_up: true, ledger_frame: "checker:nobel-prize", ai: { role: "none", confidence: null } });
    expect(thisYear([...base, framed])).toEqual({ year: 2026, ai: 1, all: 3 });
  });

  it("counts a finding that is no catch-up finding whether its frame entry is null or set", () => {
    for (const over of [{ catch_up: false, ledger_frame: null }, { catch_up: false }, { ledger_frame: null }, { catch_up: false, ledger_frame: "science-boty-2026" }]) {
      expect(thisYear([...base, lf("bio-2026-0030", over)]), JSON.stringify(over)).toEqual({ year: 2026, ai: 2, all: 3 });
    }
  });

  it("moves only the findings it excludes: the framed one counts beside an unframed one", () => {
    const framed = lf("bio-2026-0040", { catch_up: true, ledger_frame: "science-boty-2026" });
    const unframed = lf("bio-2026-0041", { catch_up: true, ledger_frame: null });
    const added = landmarkCounts([...base, unframed, framed], [], D);
    expect(added.landmarks.by_year[11]).toEqual({ year: 2026, ai: 2, all: 3 });
    expect(added.ids).toEqual(["bio-2020-0001", "bio-2026-0001", "bio-2026-0002", "bio-2026-0040"]);
  });

  it("keeps the baseline as it was when an older catch-up Landmark of 2018 has no frame entry, and lets a frame entry move it", () => {
    // 2018 is in the baseline (2015 to 2019). The older result is in the catch-up's span through a later rung entry, so it is a catch-up finding of 2018.
    const earlier = [lf("bio-2016-0001", { first_published: "2016-05-01" }), lf("bio-2019-0001", { first_published: "2019-02-01", ai: { role: "none", confidence: null } })];
    const older = (over: Partial<LedgerFinding>) => lf("bio-2018-0050", { catch_up: true, first_published: "2018-06-01", first_brief: null, ...over });
    const before = landmarkCounts(earlier, [], D);
    expect(before.landmarks.baseline).toEqual({ ai: 1, all: 2 });

    // unframed: neither the baseline nor the 2018 row nor the ids move, so the exclusion is what holds the baseline
    for (const over of [{ ledger_frame: null }, {}]) {
      const unframed = landmarkCounts([...earlier, older(over)], [], D);
      expect(unframed.landmarks.baseline, JSON.stringify(over)).toEqual(before.landmarks.baseline);
      expect(unframed.landmarks.by_year.find((row) => row.year === 2018)).toEqual({ year: 2018, ai: 0, all: 0 });
      expect(unframed).toEqual(before);
    }

    // the framed twin is the same finding with the frame entry written: it counts, in the 2018 row and in the baseline
    const framed = landmarkCounts([...earlier, older({ ledger_frame: "science-boty-2026" })], [], D);
    expect(framed.landmarks.by_year.find((row) => row.year === 2018)).toEqual({ year: 2018, ai: 1, all: 1 });
    expect(framed.landmarks.baseline).toEqual({ ai: 2, all: 3 });
    expect(framed.ids).toEqual(["bio-2016-0001", "bio-2018-0050", "bio-2019-0001"]);

    // and a finding that is no catch-up finding is in the baseline whatever its frame entry
    const plain = landmarkCounts([...earlier, older({ catch_up: false, ledger_frame: null })], [], D);
    expect(plain.landmarks.baseline).toEqual({ ai: 2, all: 3 });
  });

  it("does not let a correction refile a catch-up Landmark out of the exclusion", () => {
    const catchUp = lf("bio-2026-0060", { catch_up: true, ledger_frame: null, significance: "major" });
    const raised = [correction("C-0001", "2026-11-01", "bio-2026-0060", "significance", "landmark")];
    expect(landmarkCounts([...base, catchUp], raised, D)).toEqual(without);
  });
});

describe("landmarkCounts: the findings as corrections filed them on D - 1", () => {
  const F = "bio-2026-0001";
  const rowOf = (findings: LedgerFinding[], corrections: FilingCorrection[], date: string) =>
    landmarkCounts(findings, corrections, date).landmarks.by_year.find((r) => r.year === Number(date.slice(0, 4)));

  it("does not apply a correction dated D to D's metrics, and applies it the next morning", () => {
    // Stage 3 computes D's metrics before publish writes D's corrections: 2026-11-23's metrics read the filing of 2026-11-22.
    const lowered = [correction("C-0001", "2026-11-23", F, "significance", "major")];
    expect(rowOf([lf(F)], lowered, "2026-11-23")).toEqual({ year: 2026, ai: 1, all: 1 });
    expect(rowOf([lf(F)], lowered, "2026-11-24")).toEqual({ year: 2026, ai: 0, all: 0 });
  });

  it("applies a correction dated D - 1 to D's metrics, and not to the day before", () => {
    const lowered = [correction("C-0001", "2026-11-22", F, "significance", "major")];
    expect(rowOf([lf(F)], lowered, "2026-11-23")).toEqual({ year: 2026, ai: 0, all: 0 });
    expect(rowOf([lf(F)], lowered, "2026-11-22")).toEqual({ year: 2026, ai: 1, all: 1 });
  });

  it("reads D - 1 across a month and a year, where the date arithmetic could slip", () => {
    const c = [correction("C-0001", "2025-12-31", F, "significance", "major")];
    const f = lf(F, { first_published: "2025-06-01", rung_history: [ent("checked", "2025-06-01")] });
    expect(landmarkCounts([f], c, "2026-01-01").ids).toEqual([]);
    expect(landmarkCounts([f], c, "2025-12-31").ids).toEqual([F]);
    expect(landmarkCounts([f], [correction("C-0001", "2026-02-28", F, "significance", "major")], "2026-03-01").ids).toEqual([]);
    expect(landmarkCounts([f], [correction("C-0001", "2026-02-28", F, "significance", "major")], "2026-02-28").ids).toEqual([F]);
  });

  it("drops a Landmark refiled as a setback, and counts a finding refiled as a Landmark", () => {
    const asSetback = [correction("C-0001", "2026-06-01", F, "kind", "setback")];
    expect(landmarkCounts([lf(F)], asSetback, D).ids).toEqual([]);
    const raised = [correction("C-0001", "2026-06-01", F, "significance", "landmark")];
    expect(landmarkCounts([lf(F, { significance: "major" })], raised, D).ids).toEqual([F]);
    const fromSetback = [correction("C-0001", "2026-06-01", F, "kind", "result")];
    expect(landmarkCounts([lf(F, { kind: "setback" })], fromSetback, D).ids).toEqual([F]);
  });

  it("moves a finding refiled with no AI role from ai to all only, and back when an AI role is filed", () => {
    const none = [correction("C-0001", "2026-06-01", F, "ai.role", "none")];
    expect(rowOf([lf(F)], none, D)).toEqual({ year: 2026, ai: 0, all: 1 });
    const role = [correction("C-0001", "2026-06-01", F, "ai.role", "ai_tool")];
    expect(rowOf([lf(F, { ai: { role: "none", confidence: null } })], role, D)).toEqual({ year: 2026, ai: 1, all: 1 });
  });

  it("takes the latest correction at a path, a removed correction and another finding's correction never refile", () => {
    const c = [
      correction("C-0001", "2026-06-01", F, "significance", "major"),
      correction("C-0002", "2026-06-02", F, "significance", "landmark"),
      correction("C-0003", "2026-06-03", F, "significance", "watch", { type: "removed" }),
      correction("C-0004", "2026-06-04", "bio-2026-0002", "significance", "watch"),
    ];
    expect(landmarkCounts([lf(F), lf("bio-2026-0002")], c, D).ids).toEqual([F]);
  });

  it("does not let a correction at the rung or the field change the count, since the stored rung decides and C has no field", () => {
    const c = [correction("C-0001", "2026-06-01", F, "rung", "retracted"), correction("C-0002", "2026-06-01", F, "field", "physics")];
    expect(landmarkCounts([lf(F)], c, D).ids).toEqual([F]);
  });
});

describe("landmarksThisYear", () => {
  const { landmarks } = landmarkCounts([lf("bio-2026-0001"), lf("bio-2026-0002", { ai: { role: "none", confidence: null } }), lf("bio-2020-0001", { first_published: "2020-03-01" })], [], D);

  it("gives the row of the year of the date", () => {
    expect(landmarksThisYear(landmarks, D)).toEqual({ year: 2026, ai: 1, all: 2 });
    expect(landmarksThisYear(landmarks, "2020-01-01")).toEqual({ year: 2020, ai: 1, all: 1 });
    expect(landmarksThisYear(landmarks, "2015-12-31")).toEqual({ year: 2015, ai: 0, all: 0 });
  });

  it("is null when C has no row for that year", () => {
    expect(landmarksThisYear(landmarks, "2027-01-01")).toBeNull();
    expect(landmarksThisYear(landmarks, "2014-12-31")).toBeNull();
    expect(landmarksThisYear({ by_year: [], baseline: { ai: 0, all: 0 } }, D)).toBeNull();
  });
});

// ── D ────────────────────────────────────────────────────────────────────────────────────────────

/** A case of D: a result with an AI role, first briefed at Preprint on 2026-03-05 (263 days before D), and now at `rung`. */
const hcase = (id: string, rung: Rung = "checked", over: Partial<LedgerFinding> = {}): LedgerFinding =>
  lf(id, {
    kind: "result",
    significance: "major",
    rung,
    first_brief: "2026-03-05",
    rung_history: [ent("preprint", "2026-03-05"), ...(rung === "preprint" ? [] : [ent(rung, "2026-06-01")])],
    ...over,
  });

describe("isHoldCase", () => {
  it("is true for the base case, a result with an AI role first briefed at Preprint 263 days ago", () => {
    expect(isHoldCase(hcase("bio-2026-0001"), D, SETTINGS)).toBe(true);
  });

  it("takes a result, a capability or a check and no other kind", () => {
    for (const kind of FINDING_KINDS as readonly FindingKind[]) {
      expect(isHoldCase(hcase("bio-2026-0001", "checked", { kind }), D, SETTINGS), kind).toBe(["result", "capability", "check"].includes(kind));
    }
  });

  it("needs an AI role", () => {
    for (const role of AI_ROLES) {
      expect(isHoldCase(hcase("bio-2026-0001", "checked", { ai: { role, confidence: role === "none" ? null : "claimed" } }), D, SETTINGS), role).toBe(role !== "none");
    }
  });

  it("leaves out a history entry and a finding never briefed", () => {
    expect(isHoldCase(hcase("bio-2026-0001", "checked", { history: true }), D, SETTINGS)).toBe(false);
    expect(isHoldCase(hcase("bio-2026-0001", "checked", { first_brief: null }), D, SETTINGS)).toBe(false);
  });

  it("needs a first brief at least 182 days before D: 182 days is a case, 181 is not", () => {
    // 2026-11-23 minus 182 days is 2026-05-25 (22 days to 1 Nov, 31 + 30 + 31 + 31 + 30 more to 1 Jun is 175, and 7 more).
    const at = (first_brief: string) =>
      isHoldCase(hcase("bio-2026-0001", "checked", { first_brief, rung_history: [ent("preprint", first_brief)] }), D, SETTINGS);
    expect(at("2026-05-24")).toBe(true); // 183 days
    expect(at("2026-05-25")).toBe(true); // 182 days
    expect(at("2026-05-26")).toBe(false); // 181 days
    expect(at("2026-11-22")).toBe(false);
    expect(at("2026-11-23")).toBe(false);
  });

  it("reads the number of days from the settings", () => {
    const at = (first_brief: string, hold_after_days: number) =>
      isHoldCase(hcase("bio-2026-0001", "checked", { first_brief, rung_history: [ent("preprint", first_brief)] }), D, { hold_after_days });
    expect(at("2026-10-24", 30)).toBe(true); // 30 days
    expect(at("2026-10-25", 30)).toBe(false); // 29 days
    expect(at("2026-05-26", 181)).toBe(true);
    expect(at("2026-05-26", 182)).toBe(false);
  });

  it("needs the rung when first briefed to be Claimed or Preprint", () => {
    for (const rung of ALL_RUNGS) {
      const finding = hcase("bio-2026-0001", "checked", { rung_history: [ent(rung, "2026-03-05"), ent("checked", "2026-06-01")] });
      expect(isHoldCase(finding, D, SETTINGS), rung).toBe(rung === "claimed" || rung === "preprint");
    }
  });

  it("takes the rung from the last entry recorded on or before the first brief", () => {
    const history = [ent("preprint", "2026-03-01"), ent("checked", "2026-03-05")] as const;
    expect(isHoldCase(hcase("bio-2026-0001", "checked", { rung_history: [...history] }), D, SETTINGS)).toBe(false); // checked on the day itself
    const later = [ent("preprint", "2026-03-01"), ent("checked", "2026-03-06")] as const;
    expect(isHoldCase(hcase("bio-2026-0001", "checked", { rung_history: [...later] }), D, SETTINGS)).toBe(true); // checked a day later
  });

  it("is not a case when no entry had been recorded by the first brief", () => {
    expect(isHoldCase(hcase("bio-2026-0001", "checked", { rung_history: [ent("preprint", "2026-03-06")] }), D, SETTINGS)).toBe(false);
    expect(isHoldCase(hcase("bio-2026-0001", "checked", { rung_history: [] }), D, SETTINGS)).toBe(false);
  });
});

describe("holdRate: the four cases SPEC §5.6 names", () => {
  it("a Landmark setback with a counted rung changes neither C nor D", () => {
    const setback = hcase("bio-2026-0001", "checked", { kind: "setback", significance: "landmark" });
    const real = hcase("bio-2026-0002", "checked");
    expect(holdRate([setback, real], [], D, SETTINGS)).toEqual(holdRate([real], [], D, SETTINGS));
    expect(holdRate([setback], [], D, SETTINGS).hold.cases).toBe(0);
    expect(landmarkCounts([setback], [], D).ids).toEqual([]);
  });

  it("a claimed policy and people item (a funding statement) is never a case", () => {
    const funding = hcase("bio-2026-0001", "claimed", { kind: "policy_people", significance: "notable", rung_history: [ent("claimed", "2026-03-05")] });
    expect(holdRate([funding], [], D, SETTINGS)).toEqual({ hold: { cases: 0, held: 0, fell: 0, open: 0, too_few: true }, case_ids: [] });
  });

  it("a finding briefed at Checked whose history starts with its preprint is not a case", () => {
    const finding = hcase("bio-2026-0001", "checked", {
      first_brief: "2026-02-10",
      rung_history: [ent("preprint", "2026-01-05"), ent("checked", "2026-02-10")],
    });
    expect(holdRate([finding], [], D, SETTINGS).hold.cases).toBe(0);
  });

  it("a finding briefed at Preprint that later climbs to Checked is held", () => {
    const finding = hcase("bio-2026-0001", "checked", {
      first_brief: "2026-02-10",
      rung_history: [ent("preprint", "2026-02-10"), ent("checked", "2026-08-01")],
    });
    expect(holdRate([finding], [], D, SETTINGS)).toEqual({ hold: { cases: 1, held: 1, fell: 0, open: 0, too_few: true }, case_ids: ["bio-2026-0001"] });
  });
});

describe("holdRate: held, fell and open", () => {
  const outcome = (rung: Rung) => holdRate([hcase("bio-2026-0001", rung)], [], D, SETTINGS).hold;

  it("counts a case now at Checked, Confirmed or Applied as held", () => {
    for (const rung of ["checked", "confirmed", "applied"] as const) expect(outcome(rung), rung).toEqual({ cases: 1, held: 1, fell: 0, open: 0, too_few: true });
  });

  it("counts a case now Disputed or Retracted as fell", () => {
    for (const rung of ["disputed", "retracted"] as const) expect(outcome(rung), rung).toEqual({ cases: 1, held: 0, fell: 1, open: 0, too_few: true });
  });

  it("counts a case still Claimed or at Preprint as open", () => {
    for (const rung of ["claimed", "preprint"] as const) expect(outcome(rung), rung).toEqual({ cases: 1, held: 0, fell: 0, open: 1, too_few: true });
  });

  it("goes by the stored rung, whatever the rung at the first brief or a correction at the rung path", () => {
    const c = [correction("C-0001", "2026-06-01", "bio-2026-0001", "rung", "retracted")];
    expect(holdRate([hcase("bio-2026-0001", "checked")], c, D, SETTINGS).hold.held).toBe(1);
  });
});

describe("holdRate: 23 and 30 cases", () => {
  // 15 held (5 each at Checked, Confirmed, Applied), 3 fell (Disputed, Retracted, Disputed) and 5 open (2 Claimed, 3 Preprint).
  const RUNGS_23: Rung[] = [
    ...(["checked", "confirmed", "applied"] as const).flatMap((r) => [r, r, r, r, r]),
    "disputed", "retracted", "disputed",
    "claimed", "claimed", "preprint", "preprint", "preprint",
  ];
  const cases = (n: number): LedgerFinding[] =>
    Array.from({ length: n }, (_, i) => hcase(`bio-2026-${String(i + 1).padStart(4, "0")}`, i < 23 ? RUNGS_23[i]! : "checked"));

  // Findings that are not cases, one for each way to miss.
  const noise = (): LedgerFinding[] => [
    hcase("bio-2026-0101", "checked", { kind: "setback" }),
    hcase("bio-2026-0102", "checked", { kind: "infrastructure" }),
    hcase("bio-2026-0103", "checked", { kind: "policy_people" }),
    hcase("bio-2026-0104", "checked", { ai: { role: "none", confidence: null } }),
    hcase("bio-2026-0105", "checked", { history: true }),
    hcase("bio-2026-0106", "checked", { first_brief: "2026-08-01", rung_history: [ent("preprint", "2026-08-01")] }),
    hcase("bio-2026-0107", "checked", { first_brief: null }),
    hcase("bio-2026-0108", "checked", { rung_history: [ent("checked", "2026-03-05")] }),
  ];

  it("counts 23 cases as 15 held, 3 fell and 5 open, with too few to judge, and ignores every non-case", () => {
    const result = holdRate([...noise(), ...cases(23)], [], D, SETTINGS);
    expect(result.hold).toEqual({ cases: 23, held: 15, fell: 3, open: 5, too_few: true });
    expect(result.case_ids).toHaveLength(23);
  });

  it("is too few at 29 cases and enough at 30", () => {
    expect(holdRate(cases(29), [], D, SETTINGS).hold).toEqual({ cases: 29, held: 21, fell: 3, open: 5, too_few: true });
    expect(holdRate(cases(30), [], D, SETTINGS).hold).toEqual({ cases: 30, held: 22, fell: 3, open: 5, too_few: false });
    expect(holdRate(cases(31), [], D, SETTINGS).hold).toEqual({ cases: 31, held: 23, fell: 3, open: 5, too_few: false });
  });

  it("reads the least number of cases from the settings, and is never too few when it is 0", () => {
    expect(holdRate(cases(5), [], D, { min_cases: 5, hold_after_days: 182 }).hold.too_few).toBe(false);
    expect(holdRate(cases(5), [], D, { min_cases: 6, hold_after_days: 182 }).hold.too_few).toBe(true);
    expect(holdRate([], [], D, { min_cases: 0, hold_after_days: 182 }).hold).toEqual({ cases: 0, held: 0, fell: 0, open: 0, too_few: false });
    expect(holdRate([], [], D, SETTINGS).hold).toEqual({ cases: 0, held: 0, fell: 0, open: 0, too_few: true });
  });

  it("lists every case, held, fell or open, in id order, whatever the order given", () => {
    const list = cases(23);
    const expected = list.map((f) => f.id);
    expect(holdRate(list, [], D, SETTINGS).case_ids).toEqual(expected);
    expect(holdRate([...list].reverse(), [], D, SETTINGS).case_ids).toEqual(expected);
  });

  it("gives a result the Hold schema accepts", () => {
    expect(Hold.safeParse(holdRate(cases(23), [], D, SETTINGS).hold).success).toBe(true);
    expect(Hold.safeParse(holdRate([], [], D, SETTINGS).hold).success).toBe(true);
  });

  it("changes neither the findings nor the corrections", () => {
    const list = deepFreeze(cases(3));
    const corrections = deepFreeze([correction("C-0001", "2026-06-01", "bio-2026-0001", "kind", "setback")]);
    expect(holdRate(list, corrections, D, SETTINGS).hold.cases).toBe(2);
  });
});

describe("holdRate: the findings as corrections filed them on D - 1", () => {
  const F = "bio-2026-0001";
  const casesOn = (findings: LedgerFinding[], corrections: FilingCorrection[], date: string): number =>
    holdRate(findings, corrections, date, SETTINGS).hold.cases;

  it("does not apply a correction dated D to D's metrics, and applies it the next morning", () => {
    const asSetback = [correction("C-0001", "2026-11-23", F, "kind", "setback")];
    expect(casesOn([hcase(F)], asSetback, "2026-11-23")).toBe(1);
    expect(casesOn([hcase(F)], asSetback, "2026-11-24")).toBe(0);
  });

  it("applies a correction dated D - 1 to D's metrics", () => {
    const asSetback = [correction("C-0001", "2026-11-22", F, "kind", "setback")];
    expect(casesOn([hcase(F)], asSetback, "2026-11-23")).toBe(0);
    expect(casesOn([hcase(F)], asSetback, "2026-11-22")).toBe(1);
  });

  it("drops a case refiled as a setback, an infrastructure item, a policy and people item, or with no AI role", () => {
    for (const kind of ["setback", "infrastructure", "policy_people"]) {
      expect(casesOn([hcase(F)], [correction("C-0001", "2026-06-01", F, "kind", kind)], D), kind).toBe(0);
    }
    expect(casesOn([hcase(F)], [correction("C-0001", "2026-06-01", F, "ai.role", "none")], D)).toBe(0);
  });

  it("makes a case of a policy and people item refiled as a result, and of a finding refiled with an AI role", () => {
    expect(casesOn([hcase(F, "checked", { kind: "policy_people" })], [correction("C-0001", "2026-06-01", F, "kind", "result")], D)).toBe(1);
    expect(casesOn([hcase(F, "checked", { kind: "setback" })], [correction("C-0001", "2026-06-01", F, "kind", "check")], D)).toBe(1);
    expect(casesOn([hcase(F, "checked", { ai: { role: "none", confidence: null } })], [correction("C-0001", "2026-06-01", F, "ai.role", "ai_tool")], D)).toBe(1);
  });

  it("takes the latest correction, and ignores a removed one, another finding's and a path D does not read", () => {
    const c = [
      correction("C-0001", "2026-06-01", F, "kind", "setback"),
      correction("C-0002", "2026-06-02", F, "kind", "result"),
      correction("C-0003", "2026-06-03", F, "kind", "setback", { type: "removed" }),
      correction("C-0004", "2026-06-04", "bio-2026-0002", "kind", "setback"),
      correction("C-0005", "2026-06-05", F, "significance", "watch"),
      correction("C-0006", "2026-06-05", F, "field", "physics"),
    ];
    expect(casesOn([hcase(F), hcase("bio-2026-0002")], c, D)).toBe(1);
  });
});

// ── quotable ─────────────────────────────────────────────────────────────────────────────────────

describe("ledgerQuotable", () => {
  const landmarks = (thisYear: { ai: number; all: number } | null, baseline: { ai: number; all: number }) => ({
    by_year: thisYear === null ? [{ year: 2025, ai: 7, all: 8 }] : [{ year: 2025, ai: 7, all: 8 }, { year: 2026, ...thisYear }],
    baseline,
  });
  const hold = (cases: number, held: number) => ({ cases, held, fell: 0, open: cases - held, too_few: cases < 30 });

  it("quotes this year's, the baseline's and the Hold rate's counts as 'a of b' (SPEC §5.5's '5 of 9 against 4 of 46', §5.6's '15 of 23')", () => {
    expect(ledgerQuotable(landmarks({ ai: 5, all: 9 }, { ai: 4, all: 46 }), hold(23, 15), D)).toEqual({
      "landmarks.this_year": "5 of 9",
      "landmarks.baseline": "4 of 46",
      hold: "15 of 23",
    });
  });

  it("writes thousands with a comma", () => {
    expect(ledgerQuotable(landmarks({ ai: 1000, all: 12345 }, { ai: 4, all: 1234 }), hold(1500, 1200), D)).toEqual({
      "landmarks.this_year": "1,000 of 12,345",
      "landmarks.baseline": "4 of 1,234",
      hold: "1,200 of 1,500",
    });
  });

  it("keeps a count of none out of all, not out of the figure", () => {
    expect(ledgerQuotable(landmarks({ ai: 0, all: 9 }, { ai: 0, all: 46 }), hold(30, 0), D)).toEqual({
      "landmarks.this_year": "0 of 9",
      "landmarks.baseline": "0 of 46",
      hold: "0 of 30",
    });
  });

  it("quotes a count out of one: a single Landmark this year, a single one in the baseline, a single case", () => {
    expect(ledgerQuotable(landmarks({ ai: 1, all: 1 }, { ai: 0, all: 1 }), hold(1, 0), D)).toEqual({
      "landmarks.this_year": "1 of 1",
      "landmarks.baseline": "0 of 1",
      hold: "0 of 1",
    });
  });

  it("has no entry for a count of nothing: no Landmark this year, none in the baseline, no case", () => {
    expect(ledgerQuotable(landmarks({ ai: 0, all: 0 }, { ai: 4, all: 46 }), hold(23, 15), D)).toEqual({ "landmarks.baseline": "4 of 46", hold: "15 of 23" });
    expect(ledgerQuotable(landmarks({ ai: 5, all: 9 }, { ai: 0, all: 0 }), hold(23, 15), D)).toEqual({ "landmarks.this_year": "5 of 9", hold: "15 of 23" });
    expect(ledgerQuotable(landmarks({ ai: 5, all: 9 }, { ai: 4, all: 46 }), hold(0, 0), D)).toEqual({ "landmarks.this_year": "5 of 9", "landmarks.baseline": "4 of 46" });
    expect(ledgerQuotable(landmarks({ ai: 0, all: 0 }, { ai: 0, all: 0 }), hold(0, 0), D)).toEqual({});
  });

  it("has no this-year entry when C has no row for the year of D", () => {
    expect(ledgerQuotable(landmarks(null, { ai: 4, all: 46 }), hold(23, 15), D)).toEqual({ "landmarks.baseline": "4 of 46", hold: "15 of 23" });
    expect(ledgerQuotable({ by_year: [], baseline: { ai: 0, all: 0 } }, hold(0, 0), D)).toEqual({});
  });

  it("reads the row of D's own year, whatever the other years hold", () => {
    expect(ledgerQuotable(landmarks({ ai: 5, all: 9 }, { ai: 4, all: 46 }), hold(0, 0), "2025-06-01")["landmarks.this_year"]).toBe("7 of 8");
  });

  it("uses keys that are valid metric paths, and quotes the figures of C and D as computed", () => {
    const counted = landmarkCounts([lf("bio-2026-0001"), lf("bio-2026-0002", { ai: { role: "none", confidence: null } }), lf("bio-2018-0001", { first_published: "2018-01-01" })], [], D);
    const held = holdRate([hcase("bio-2026-0003", "checked"), hcase("bio-2026-0004", "disputed")], [], D, SETTINGS);
    const quotable = ledgerQuotable(counted.landmarks, held.hold, D);
    expect(quotable).toEqual({ "landmarks.this_year": "1 of 2", "landmarks.baseline": "1 of 1", hold: "1 of 2" });
    for (const key of Object.keys(quotable)) expect(MetricPath.safeParse(key).success, key).toBe(true);
  });
});

// ── Check speed (SPEC §5.10) ─────────────────────────────────────────────────────────────────────

const RULES = "2026-12-10";
const CS_D = "2027-01-20"; // the window runs 2026-01-21 (D - 364) to 2027-01-19 (D - 1)
const CS: CheckSpeedSettings = { check_speed_weeks: 52, check_speed_min_cases: 5, rules_v05_from: RULES };
const EARLY: CheckSpeedSettings = { ...CS, rules_v05_from: "2025-01-01" }; // a gate that every case in the window passes
const speed = (findings: LedgerFinding[], corrections: FilingCorrection[] = [], date = CS_D, settings = CS) =>
  checkSpeed(findings, corrections, CHECKERS, date, settings);
const idsOf = (findings: LedgerFinding[], settings = CS, date = CS_D): string[] => speed(findings, [], date, settings).case_ids;

/** A result with an AI role, first published on `published` and first checked (peer review, an entry with no route) on `checked`, recorded that day. */
const cs = (id: string, published: string, checked: string, over: Partial<LedgerFinding> = {}): LedgerFinding =>
  lf(id, { significance: "notable", first_published: published, rung: "checked", rung_history: [ent("checked", checked)], ...over });
/** A case of exactly `days` days: first published 2026-12-15, checked `days` later. */
const days = (id: string, n: number, over: Partial<LedgerFinding> = {}): LedgerFinding => cs(id, "2026-12-15", addDays("2026-12-15", n), over);
const median = (ns: number[]) => speed(ns.map((n, i) => days(`bio-2026-${String(i + 1).padStart(4, "0")}`, n))).check_speed.overall.median_days;

describe("checkSpeed: the window (SPEC §5.10 'Cases', condition 3)", () => {
  const at = (id: string, date: string, recorded = date): LedgerFinding => cs(id, date, date, { rung_history: [ent("checked", recorded, { date })] });

  it("takes an entry dated D - 364 and D - 1, and not D - 365", () => {
    const findings = [at("bio-2026-0001", "2026-01-21"), at("bio-2026-0002", "2026-01-20"), at("bio-2026-0003", "2027-01-19")];
    expect(idsOf(findings, EARLY)).toEqual(["bio-2026-0001", "bio-2026-0003"]);
  });

  it("leaves out an entry recorded on D, even when it is dated D - 1", () => {
    const f = cs("bio-2026-0001", "2027-01-19", "2027-01-19", { rung_history: [ent("checked", "2027-01-20", { date: "2027-01-19" })] });
    expect(idsOf([f], EARLY)).toEqual([]);
    expect(idsOf([f], EARLY, "2027-01-21")).toEqual(["bio-2026-0001"]);
  });

  it("states the window as D - 7 x check_speed_weeks to D - 1, whatever the weeks", () => {
    expect(speed([]).check_speed.window).toEqual({ from: "2026-01-21", to: "2027-01-19" });
    expect(speed([], [], CS_D, { ...CS, check_speed_weeks: 4 }).check_speed.window).toEqual({ from: "2026-12-23", to: "2027-01-19" });
    expect(idsOf([at("bio-2026-0001", "2026-12-23"), at("bio-2026-0002", "2026-12-22")], { ...EARLY, check_speed_weeks: 4 })).toEqual(["bio-2026-0001"]);
  });
});

describe("checkSpeed: the rules gate (SPEC §5.10 'Cases', condition 4)", () => {
  it("takes a result first published on or after rules_v05_from, whenever it was checked", () => {
    expect(idsOf([cs("bio-2026-0001", "2026-12-10", "2026-12-12")])).toEqual(["bio-2026-0001"]);
    expect(idsOf([cs("bio-2026-0001", "2026-12-09", "2026-12-12")])).toEqual(["bio-2026-0001"]); // first published a day before, but checked after
  });

  it("takes a result first published before it only when its first outside check came on or after it", () => {
    expect(idsOf([cs("bio-2026-0001", "2026-11-01", "2026-12-10")])).toEqual(["bio-2026-0001"]);
    expect(idsOf([cs("bio-2026-0001", "2026-11-01", "2026-12-09")])).toEqual([]);
  });

  it("fails when both dates are before it", () => {
    expect(idsOf([cs("bio-2026-0001", "2026-11-01", "2026-11-20")])).toEqual([]);
    expect(idsOf([cs("bio-2026-0001", "2026-11-01", "2026-11-20")], EARLY)).toEqual(["bio-2026-0001"]);
  });

  it("is a gate on cases and not on the claims still waiting", () => {
    const claim = lf("bio-2026-0001", { first_published: "2026-02-01", rung: "preprint", rung_history: [ent("preprint", "2026-02-01")] });
    expect(speed([claim]).check_speed.waiting).toBe(1);
  });
});

describe("checkSpeed: which findings are cases (SPEC §5.10 'Cases', condition 1)", () => {
  it("takes a result, a capability and a check, with an AI role", () => {
    for (const kind of ["result", "capability", "check"] as const) expect(idsOf([cs("bio-2026-0001", "2026-12-15", "2026-12-20", { kind })]), kind).toEqual(["bio-2026-0001"]);
  });

  it("never takes a setback, infrastructure or a policy and people item, or a finding with no AI role", () => {
    const kinds = FINDING_KINDS.filter((k) => !(HOLD_KINDS as readonly string[]).includes(k));
    expect(kinds).toContain("setback");
    for (const kind of kinds) expect(idsOf([cs("bio-2026-0001", "2026-12-15", "2026-12-20", { kind })]), kind).toEqual([]);
    expect(idsOf([cs("bio-2026-0001", "2026-12-15", "2026-12-20", { ai: { role: "none", confidence: null } })])).toEqual([]);
  });

  it("files a finding as the corrections of D - 1 file it, and not as one dated D does", () => {
    const F = "bio-2026-0001";
    const asSetback = [correction("C-0001", "2027-01-19", F, "kind", "setback")];
    expect(idsOf([cs(F, "2026-12-15", "2026-12-20")])).toEqual([F]);
    expect(speed([cs(F, "2026-12-15", "2026-12-20")], asSetback).case_ids).toEqual([]);
    expect(speed([cs(F, "2026-12-15", "2026-12-20")], [correction("C-0001", "2027-01-20", F, "kind", "setback")]).case_ids).toEqual([F]);
    expect(speed([cs(F, "2026-12-15", "2026-12-20", { kind: "setback" })], [correction("C-0001", "2027-01-19", F, "kind", "result")]).case_ids).toEqual([F]);
    expect(speed([cs(F, "2026-12-15", "2026-12-20")], [correction("C-0001", "2027-01-19", F, "ai.role", "none")]).case_ids).toEqual([]);
  });

  it("needs an entry at a counted rung recorded on or before D - 1", () => {
    expect(idsOf([lf("bio-2026-0001", { first_published: "2026-12-15", rung: "preprint", rung_history: [ent("preprint", "2026-12-15")] })])).toEqual([]);
    expect(idsOf([lf("bio-2026-0001", { rung_history: [] })])).toEqual([]);
    expect(idsOf([lf("bio-2026-0001", { rung: "disputed", rung_history: [ent("disputed", "2026-12-20")] })])).toEqual([]);
  });

  it("takes a finding that was checked and has since fallen, as the first outside check is a fact of its history", () => {
    expect(idsOf([cs("bio-2026-0001", "2026-12-15", "2026-12-20", { rung: "retracted", rung_history: [ent("checked", "2026-12-20"), ent("retracted", "2027-01-10")] })])).toEqual(["bio-2026-0001"]);
  });
});

describe("checkSpeed: the first counted entry and the days (SPEC §5.10 'Days')", () => {
  it("takes the earliest date among the counted entries, not the first one listed", () => {
    const f = lf("bio-2026-0001", {
      first_published: "2026-12-15",
      rung_history: [ent("preprint", "2026-12-15"), ent("checked", "2026-12-30"), ent("confirmed", "2026-12-26", { recorded: "2026-12-31" })],
    });
    const r = speed([f]);
    expect(r.check_speed.overall.median_days).toBeNull(); // too few, but the days are kept in the group below
    expect(r.check_speed.by_route.independent_paper.cases).toBe(1);
    expect(r.check_speed.by_route.peer_review.cases).toBe(0);
  });

  it("breaks a tie of dates by the earlier recorded, then by the history's order", () => {
    const tie = (a: object, b: object) => lf("bio-2026-0001", { first_published: "2026-12-15", rung_history: [ent("checked", "2026-12-20", a), ent("confirmed", "2026-12-20", b)] });
    const byRecorded = speed([tie({ recorded: "2026-12-22" }, { recorded: "2026-12-21" })]);
    expect(byRecorded.check_speed.by_route.independent_paper.cases).toBe(1);
    const byOrder = speed([tie({}, {})]);
    expect(byOrder.check_speed.by_route.peer_review.cases).toBe(1);
    expect(byOrder.check_speed.by_route.independent_paper.cases).toBe(0);
  });

  it("starts at the first public record: first_published, or an earlier entry's date", () => {
    const published = speed([cs("bio-2026-0001", "2026-12-01", "2026-12-20")], [], CS_D, { ...CS, check_speed_min_cases: 1 });
    expect(published.check_speed.overall.median_days).toBe(19);
    const entry = lf("bio-2026-0002", { first_published: "2026-12-10", rung_history: [ent("claimed", "2026-12-05"), ent("checked", "2026-12-20")] });
    expect(speed([entry], [], CS_D, { ...CS, check_speed_min_cases: 1 }).check_speed.overall.median_days).toBe(15);
  });

  it("does not read an earlier entry recorded after D - 1, and is never negative", () => {
    const late = lf("bio-2026-0001", { first_published: "2026-12-10", rung_history: [ent("claimed", "2026-12-05", { recorded: "2027-01-20" }), ent("checked", "2026-12-20")] });
    expect(speed([late], [], CS_D, { ...CS, check_speed_min_cases: 1 }).check_speed.overall.median_days).toBe(10);
    const odd = cs("bio-2026-0002", "2026-12-25", "2026-12-20"); // first published after its own check: 0 days
    expect(speed([odd], [], CS_D, { ...CS, check_speed_min_cases: 1 }).check_speed.overall.median_days).toBe(0);
  });

  it("counts 0 days in at_first_record, and keeps them in the median", () => {
    const r = speed([days("bio-2026-0001", 0), days("bio-2026-0002", 0), days("bio-2026-0003", 0), days("bio-2026-0004", 10), days("bio-2026-0005", 20)]);
    expect(r.check_speed.overall).toEqual({ cases: 5, median_days: 0, at_first_record: 3, too_few: false });
  });

  it("takes the median of an odd count, and of an even count rounded half up", () => {
    expect(median([30, 1, 7, 3, 9])).toBe(7);
    const even = (ns: number[]) => speed(ns.map((n, i) => days(`bio-2026-${String(i + 1).padStart(4, "0")}`, n)), [], CS_D, { ...CS, check_speed_min_cases: 1 }).check_speed.overall.median_days;
    expect(even([4, 7])).toBe(6); // 5.5 rounds up
    expect(even([2, 4])).toBe(3);
    expect(even([10, 1, 2, 30])).toBe(6); // 2 and 10
    expect(even([0, 0])).toBe(0);
    expect(even([0, 1])).toBe(1); // 0.5 rounds up
  });

  it("gives medianDays null for no value", () => {
    expect(medianDays([])).toBeNull();
    expect(medianDays([5])).toBe(5);
  });
});

describe("checkSpeed: the groups (SPEC §5.10 'Groups')", () => {
  const one = (id: string, over: Partial<LedgerFinding>): LedgerFinding => cs(id, "2026-12-15", "2026-12-20", over);
  const onlyGroup = (f: LedgerFinding): string[] => {
    const r = speed([f], [], CS_D, { ...CS, check_speed_min_cases: 1 });
    expect(r.check_speed.overall.cases).toBe(1);
    return CHECK_SPEED_GROUPS.filter((g) => r.check_speed.by_route[g].cases === 1);
  };

  it("lists every group, in CHECK_SPEED_GROUPS' order, even with no case", () => {
    expect([...CHECK_SPEED_GROUPS]).toEqual(["peer_review", "machine_proof", "rerun", "experts", "curator", "independent_paper", "trial", "applied"]);
    const r = speed([]);
    expect(Object.keys(r.check_speed.by_route)).toEqual([...CHECK_SPEED_GROUPS]);
    expect(r.check_speed.overall).toEqual({ cases: 0, median_days: null, at_first_record: 0, too_few: true });
    expect(r.check_speed.waiting).toBe(0);
  });

  it("groups an entry with no route by legacyRoute(): a paper is peer review, a proof machine proof, a curator's record curator", () => {
    expect(onlyGroup(one("bio-2026-0001", {}))).toEqual(["peer_review"]);
    expect(onlyGroup(one("bio-2026-0002", { sources: [{ id: "s1", kind: "proof", url: "https://example.org/proof" }] }))).toEqual(["machine_proof"]);
    expect(onlyGroup(one("bio-2026-0003", { sources: [{ id: "s1", kind: "checker", url: "https://www.erdosproblems.com/1" }] }))).toEqual(["curator"]);
    expect(onlyGroup(one("bio-2026-0004", { sources: [{ id: "s1", kind: "checker", url: "https://github.com/leanprover-community/mathlib4/commit/abc" }] }))).toEqual(["machine_proof"]);
  });

  it("groups an entry that stores its route by that route", () => {
    for (const route of ["peer_review", "machine_proof", "rerun", "experts", "curator"] as const) {
      expect(onlyGroup(one("bio-2026-0001", { rung_history: [ent("checked", "2026-12-20", { route })] })), route).toEqual([route]);
    }
  });

  it("puts a result that climbs straight to Confirmed in independent_paper, a trial in trial, and an Applied first entry in applied", () => {
    const confirmed = [ent("confirmed", "2026-12-20")];
    expect(onlyGroup(one("bio-2026-0001", { rung: "confirmed", rung_history: confirmed }))).toEqual(["independent_paper"]);
    expect(onlyGroup(one("bio-2026-0002", { rung: "confirmed", rung_history: confirmed, artefacts: { trial: ["NCT00000000"] } }))).toEqual(["trial"]);
    expect(onlyGroup(one("bio-2026-0003", { rung: "applied", rung_history: [ent("applied", "2026-12-20")] }))).toEqual(["applied"]);
    expect(onlyGroup(one("bio-2026-0004", { rung: "applied", rung_history: [ent("applied", "2026-12-20", { route: null })] }))).toEqual(["applied"]);
  });

  it("counts a case whose entry has another route in overall only", () => {
    expect(onlyGroup(one("bio-2026-0001", { rung_history: [ent("checked", "2026-12-20", { route: "record" })] }))).toEqual([]);
    expect(onlyGroup(one("bio-2026-0002", { rung: "confirmed", rung_history: [ent("confirmed", "2026-12-20", { route: "two_routes" })] }))).toEqual([]);
    expect(onlyGroup(one("bio-2026-0003", { sources: [{ id: "s1", kind: "notice", url: "https://example.org/n" }] }))).toEqual([]); // legacy row 10: null
  });

  it("groups by the first counted entry only, not the rung it stands at now", () => {
    const f = one("bio-2026-0001", { rung: "confirmed", rung_history: [ent("checked", "2026-12-20", { route: "rerun" }), ent("confirmed", "2026-12-28", { route: "experts" })] });
    expect(onlyGroup(f)).toEqual(["rerun"]);
  });

  it("reads a stored checker's route from the checkers it is given", () => {
    const f = one("bio-2026-0001", { sources: [{ id: "s1", kind: "checker", url: "https://www.erdosproblems.com/1" }] });
    expect(checkSpeed([f], [], [], CS_D, { ...CS, check_speed_min_cases: 1 }).check_speed.overall.cases).toBe(1);
    expect(checkSpeed([f], [], [], CS_D, { ...CS, check_speed_min_cases: 1 }).check_speed.by_route.curator.cases).toBe(0); // no entry lists it: row 10, overall only
  });
});

describe("checkSpeed: too few to judge (SPEC §5.10 'The cell')", () => {
  const many = (n: number, over: Partial<LedgerFinding> = {}): LedgerFinding[] =>
    Array.from({ length: n }, (_, i) => days(`bio-2026-${String(i + 1).padStart(4, "0")}`, 10 + i, over));

  it("is too few at 4 cases and not at 5, overall", () => {
    expect(speed(many(4)).check_speed.overall).toEqual({ cases: 4, median_days: null, at_first_record: 0, too_few: true });
    expect(speed(many(5)).check_speed.overall).toEqual({ cases: 5, median_days: 12, at_first_record: 0, too_few: false });
  });

  it("is too few per group on its own count, keeping its cases and at_first_record", () => {
    const rerun = Array.from({ length: 4 }, (_, i) => days(`bio-2026-${String(i + 10).padStart(4, "0")}`, i, { rung_history: [ent("checked", addDays("2026-12-15", i), { route: "rerun" })] }));
    const r = speed([...many(5), ...rerun]);
    expect(r.check_speed.overall).toMatchObject({ cases: 9, too_few: false });
    expect(r.check_speed.by_route.peer_review).toMatchObject({ cases: 5, too_few: false });
    expect(r.check_speed.by_route.rerun).toEqual({ cases: 4, median_days: null, at_first_record: 1, too_few: true });
  });

  it("reads the least number of cases from the settings", () => {
    expect(speed(many(2), [], CS_D, { ...CS, check_speed_min_cases: 2 }).check_speed.overall.too_few).toBe(false);
    expect(speed(many(2), [], CS_D, { ...CS, check_speed_min_cases: 3 }).check_speed.overall.too_few).toBe(true);
  });
});

describe("checkSpeed: the claims still waiting (SPEC §5.10 'Still waiting')", () => {
  const claim = (id: string, published: string, over: Partial<LedgerFinding> = {}): LedgerFinding =>
    lf(id, { first_published: published, rung: "preprint", rung_history: [ent("preprint", published)], ...over });
  const waiting = (findings: LedgerFinding[], date = CS_D): string[] => speed(findings, [], date).waiting_ids;

  it("counts a preprint and a claimed result whose first public record is in the window", () => {
    const r = speed([claim("bio-2026-0001", "2026-12-18"), claim("bio-2026-0002", "2026-12-19", { rung: "claimed", rung_history: [ent("claimed", "2026-12-19")] })]);
    expect(r.waiting_ids).toEqual(["bio-2026-0001", "bio-2026-0002"]);
    expect(r.check_speed.waiting).toBe(2);
    expect(r.case_ids).toEqual([]);
  });

  it("leaves out a claim whose first public record is older than the window, and keeps D - 364", () => {
    expect(waiting([claim("bio-2026-0001", "2026-01-20"), claim("bio-2026-0002", "2026-01-21")])).toEqual(["bio-2026-0002"]);
  });

  it("leaves out a result that has been checked, and one with no entry recorded by D - 1", () => {
    expect(waiting([cs("bio-2026-0001", "2026-12-15", "2026-12-20")])).toEqual([]);
    expect(waiting([claim("bio-2026-0002", "2026-12-18", { rung_history: [ent("preprint", "2027-01-20", { date: "2026-12-18" })] })])).toEqual([]);
  });

  it("reads the standing rung as of D - 1: a check recorded on D leaves it waiting that day", () => {
    const f = claim("bio-2026-0001", "2026-12-18", { rung: "checked", rung_history: [ent("preprint", "2026-12-18"), ent("checked", "2027-01-20", { date: "2027-01-19" })] });
    expect(waiting([f])).toEqual(["bio-2026-0001"]);
    expect(waiting([f], "2027-01-21")).toEqual([]);
  });

  it("applies condition 1: no setback, no policy and people item, no finding with no AI role", () => {
    expect(waiting([claim("bio-2026-0001", "2026-12-18", { kind: "setback" }), claim("bio-2026-0002", "2026-12-18", { kind: "policy_people" }), claim("bio-2026-0003", "2026-12-18", { ai: { role: "none", confidence: null } })])).toEqual([]);
  });

  it("starts the first public record at an earlier entry's date", () => {
    const f = claim("bio-2026-0001", "2026-12-18", { rung_history: [ent("claimed", "2026-01-10"), ent("preprint", "2026-12-18")] });
    expect(waiting([f])).toEqual([]); // the claim was first public in January 2026, outside the window
  });
});

describe("checkSpeed: ids and purity", () => {
  it("lists the cases and the waiting claims in id order, whatever the order given", () => {
    const findings = [days("math-2026-0142", 3), days("bio-2026-0099", 4), days("hum-2025-0300", 5), days("hum-2026-0099", 6)];
    expect(speed(findings).case_ids).toEqual(["hum-2025-0300", "bio-2026-0099", "hum-2026-0099", "math-2026-0142"]);
    expect(speed([...findings].reverse()).case_ids).toEqual(speed(findings).case_ids);
  });

  it("changes neither the findings nor the corrections, and gives a CheckSpeed the schema accepts", () => {
    const findings = deepFreeze([days("bio-2026-0001", 3), days("bio-2026-0002", 9, { rung_history: [ent("checked", "2026-12-24", { route: "experts" })] })]);
    const corrections = deepFreeze([correction("C-0001", "2027-01-01", "bio-2026-0001", "significance", "major")]);
    const r = checkSpeed(findings, corrections, CHECKERS, CS_D, CS);
    expect(CheckSpeedSchema.safeParse(r.check_speed).success).toBe(true);
  });
});

describe("checkSpeedQuotable (SPEC §5.2 'quotable')", () => {
  const cell = (cases: number, median: number | null, atFirst = 0, tooFew = false): SpeedCell => ({ cases, median_days: median, at_first_record: atFirst, too_few: tooFew });
  const empty = (): CheckSpeed["by_route"] => Object.fromEntries(CHECK_SPEED_GROUPS.map((g) => [g, cell(0, null, 0, true)])) as CheckSpeed["by_route"];
  const speedOf = (overall: SpeedCell, by: Partial<CheckSpeed["by_route"]> = {}, waiting = 0): CheckSpeed =>
    ({ window: { from: "2026-01-21", to: "2027-01-19" }, overall, by_route: { ...empty(), ...by }, waiting });

  it("quotes the overall median, a group's, the cases already checked when first public and the claims waiting", () => {
    expect(checkSpeedQuotable(speedOf(cell(12, 41, 5), { peer_review: cell(7, 63) }, 9))).toEqual({
      "check_speed.overall": "41 days (12 results)",
      "check_speed.at_first_record": "5 of 12",
      "check_speed.peer_review": "63 days (7 results)",
      "check_speed.waiting": "9 claims",
    });
  });

  it("writes 1 day, 1 result and 1 claim in the singular", () => {
    expect(checkSpeedQuotable(speedOf(cell(1, 1), { rerun: cell(1, 1) }, 1))).toEqual({
      "check_speed.overall": "1 day (1 result)", "check_speed.rerun": "1 day (1 result)", "check_speed.waiting": "1 claim",
    });
  });

  it("writes thousands with a comma", () => {
    expect(checkSpeedQuotable(speedOf(cell(1200, 1500, 1100), {}, 2000))).toMatchObject({
      "check_speed.overall": "1,500 days (1,200 results)", "check_speed.at_first_record": "1,100 of 1,200", "check_speed.waiting": "2,000 claims",
    });
  });

  it("has no entry for a too few cell, and keeps waiting beside it", () => {
    expect(checkSpeedQuotable(speedOf(cell(4, null, 2, true), { peer_review: cell(4, null, 2, true) }, 3))).toEqual({ "check_speed.waiting": "3 claims" });
  });

  it("has no at_first_record entry when none was checked on the day, and no waiting entry when none waits", () => {
    expect(checkSpeedQuotable(speedOf(cell(6, 10, 0)))).toEqual({ "check_speed.overall": "10 days (6 results)" });
  });

  it("quotes 0 days as '0 days', a median that is not null", () => {
    expect(checkSpeedQuotable(speedOf(cell(6, 0, 4)))).toMatchObject({ "check_speed.overall": "0 days (6 results)" });
  });

  it("uses keys that are valid metric paths", () => {
    const all = speedOf(cell(9, 3, 1), Object.fromEntries(CHECK_SPEED_GROUPS.map((g) => [g, cell(9, 3)])), 4);
    const keys = Object.keys(checkSpeedQuotable(all));
    expect(keys).toHaveLength(2 + CHECK_SPEED_GROUPS.length + 1);
    for (const key of keys) expect(MetricPath.safeParse(key).success, key).toBe(true);
  });
});

// ── C under the pre-v0.5 Landmark bar (SPEC §5.5 'The pre-v0.5 bar') ──────────────

describe("landmarkCounts: the pre-v0.5 bar", () => {
  it("keeps a Checked Landmark with no reactions and no route (today's cases are unchanged)", () => {
    expect(landmarkCounts([lf("bio-2026-0001")], [], D).ids).toEqual(["bio-2026-0001"]);
  });

  it("drops a Landmark that only the wider bar admits, from all, ai and ids, and keeps the rest", () => {
    const wider = lf("bio-2026-0002", { rung_history: [ent("checked", "2026-05-04", { route: "rerun" })] });
    const old = lf("bio-2026-0001");
    const withIt = landmarkCounts([old, wider], [], D);
    const without = landmarkCounts([old], [], D);
    expect(withIt.ids).toEqual(["bio-2026-0001"]);
    expect(withIt.landmarks).toEqual(without.landmarks);
    expect(withIt.landmarks.by_year[11]).toEqual({ year: 2026, ai: 1, all: 1 });
  });

  it("drops a Landmark checked only by experts, and keeps one that also has an old-route entry", () => {
    const experts = lf("bio-2026-0001", { rung_history: [ent("checked", "2026-05-04", { route: "experts" })] });
    const both = lf("bio-2026-0002", { rung_history: [ent("checked", "2026-05-04", { route: "experts" }), ent("checked", "2026-05-20", { route: "peer_review" })] });
    expect(landmarkCounts([experts, both], [], D).ids).toEqual(["bio-2026-0002"]);
  });

  it("reads a curator route on a v0.4 checker as old, and on a checker added since as wider", () => {
    const added = { ...CHECKERS.find((c) => c.id === "erdosproblems")!, id: "added-since-v04", hosts: ["checker.example.org"], paths: ["/"], deny_paths: [] };
    const checked = (url: string): LedgerFinding =>
      lf("bio-2026-0001", { sources: [{ id: "s1", kind: "checker", url }], rung_history: [ent("checked", "2026-05-04", { route: "curator" })] });
    const count = (url: string) => landmarkCountsOf([checked(url)], [], [...CHECKERS, added], D).ids;
    expect(count("https://www.erdosproblems.com/1")).toEqual(["bio-2026-0001"]);
    expect(count("https://checker.example.org/record/1")).toEqual([]);
  });

  it("reads the entries as recorded on or before D - 1 only", () => {
    const f = lf("bio-2026-0001", { rung_history: [ent("checked", "2026-11-23")] });
    expect(landmarkCounts([f], [], "2026-11-23").ids).toEqual([]); // recorded on D: not yet
    expect(landmarkCounts([f], [], "2026-11-24").ids).toEqual(["bio-2026-0001"]);
  });

  it("over content/findings/ as it stands, equals C counted with no bar at all, and the stored files' C", () => {
    const stored = loadContent(path.join(__dirname, "..", "content"), { fresh: true, log: () => {} });
    expect(stored.findings.length).toBeGreaterThan(50);
    for (const date of ["2026-12-04", "2026-12-08"]) {
      const asOf = addDays(date, -1);
      const noBar = new Map<number, [number, number]>();
      for (const finding of stored.findings) {
        const filed = filedAs(finding, stored.corrections, asOf);
        if (filed.significance !== "landmark" || !isCounted(filed)) continue;
        // C reads a finding as of D - 1 (meetsOldLandmarkBar() reads the entries recorded on or before it): a Landmark whose counted entries were all
        // recorded later, as a history batch pushed after these two editions records them, is in neither file, so it is no part of this tally either.
        if (!filed.rung_history.some((e) => e.recorded <= asOf && isCountedRung(e.rung))) continue;
        const year = Number(filed.first_published.slice(0, 4));
        const row = noBar.get(year) ?? [0, 0];
        row[1] += 1;
        if (hasAiRole(filed)) row[0] += 1;
        noBar.set(year, row);
      }
      const { landmarks } = landmarkCounts(stored.findings, stored.corrections, date);
      for (const row of landmarks.by_year) expect([row.ai, row.all], `${date} ${row.year}`).toEqual(noBar.get(row.year) ?? [0, 0]);
      const file = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "content", "metrics", `${date}.json`), "utf8")) as { landmarks: unknown };
      expect(landmarks, `${date} against the stored file`).toEqual(file.landmarks);
    }
  });
});

describe("holdRate under the wider Checked (SPEC §5, 'What counts in the numbers', and §5.6)", () => {
  it("counts a case that reached Checked by any route as held: the stored rung decides", () => {
    for (const route of ["rerun", "experts", "curator", "peer_review"] as const) {
      const f = hcase("bio-2026-0001", "checked", { rung_history: [ent("preprint", "2026-03-05"), ent("checked", "2026-06-01", { route })] });
      expect(holdRate([f], [], D, SETTINGS).hold, route).toMatchObject({ cases: 1, held: 1, fell: 0, open: 0 });
    }
  });
});
