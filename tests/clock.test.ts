// The run's clock (scripts/lib/clock.ts; SPEC §8.2 "Clock rules"): realDeadline() converts a deadline on
// Deps.now for code that measures Date.now(), testClock() starts at a chosen Taipei time and advances with
// real time, hhmm() prints Taipei "HH:MM". Date.now is stubbed in each case, so nothing here waits. Cyber's
// tests/clock.test.ts at the fork commit, adapted to this run's 03:15 start and 04:25 hard stop, with a
// check of the --no-deadline gaps (docs/PROVENANCE.md).
import { afterEach, describe, expect, it, vi } from "vitest";
import { at } from "@/lib/dates";
import { MIN, P3_LIMITS, hhmm, realDeadline, testClock } from "@/scripts/lib/clock";

const REAL = Date.UTC(2026, 10, 10, 1, 0, 0); // 2026-11-10 09:00 Taipei (01:00 UTC)
let now = REAL;
const tick = (ms: number) => {
  now += ms;
};

afterEach(() => {
  vi.restoreAllMocks();
  now = REAL;
});
const stubDateNow = () => vi.spyOn(Date, "now").mockImplementation(() => now);

describe("realDeadline", () => {
  it("CK1: keeps the time left on the run clock and moves it onto Date.now()", () => {
    stubDateNow();
    const logicalNow = at("2026-10-14", "03:15");
    const clock = () => logicalNow;
    expect(realDeadline(clock, logicalNow + 5 * MIN)).toBe(REAL + 5 * MIN);
    expect(realDeadline(clock, logicalNow)).toBe(REAL);
    // A deadline already passed on the run clock is already passed on the real one.
    expect(realDeadline(clock, logicalNow - 2 * MIN)).toBe(REAL - 2 * MIN);
    expect(realDeadline(clock, at("2026-10-14", "04:25"))).toBe(REAL + 70 * MIN);
  });

  it("CK2: an infinite deadline stays infinite; on Date.now itself it changes nothing", () => {
    stubDateNow();
    expect(realDeadline(() => 0, Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
    expect(realDeadline(() => 0, Number.NEGATIVE_INFINITY)).toBe(Number.NEGATIVE_INFINITY);
    expect(realDeadline(Date.now, REAL + 90_000)).toBe(REAL + 90_000);
  });
});

describe("testClock", () => {
  it("CK3: starts at the given time and advances with real time", () => {
    stubDateNow();
    const start = at("2026-10-14", "03:15");
    const c = testClock(start);
    expect(c()).toBe(start);
    tick(1_500);
    expect(c()).toBe(start + 1_500);
    expect(hhmm(c())).toBe("03:15");
    tick(MIN);
    expect(hhmm(c())).toBe("03:16");
  });

  it("CK4: jump moves it forward and set puts it at a time; both keep advancing after", () => {
    stubDateNow();
    const c = testClock(at("2026-10-14", "03:15"));
    c.jump(20 * MIN);
    expect(c()).toBe(at("2026-10-14", "03:35"));
    tick(10_000);
    expect(c()).toBe(at("2026-10-14", "03:35") + 10_000);
    c.jump(0);
    expect(c()).toBe(at("2026-10-14", "03:35") + 10_000);
    c.set(at("2026-10-14", "10:59") + 58_000);
    expect(c()).toBe(at("2026-10-14", "10:59") + 58_000);
    tick(2_000);
    expect(hhmm(c())).toBe("11:00");
    // set may also move it back (a case that starts a second stage at an earlier time).
    c.set(at("2026-10-14", "03:00"));
    expect(hhmm(c())).toBe("03:00");
  });

  it("CK5: jump refuses a negative or non-finite step, set a non-finite time", () => {
    const c = testClock(at("2026-10-14", "03:15"));
    expect(() => c.jump(-1)).toThrow(/jump/);
    expect(() => c.jump(Number.NaN)).toThrow(/jump/);
    expect(() => c.jump(Number.POSITIVE_INFINITY)).toThrow(/jump/);
    expect(() => c.set(Number.NaN)).toThrow(/set/);
  });

  it("CK6: two clocks are independent, and realDeadline on a test clock matches its offset", () => {
    stubDateNow();
    const a = testClock(at("2026-10-14", "03:15"));
    const b = testClock(at("2026-10-15", "04:05"));
    a.jump(MIN);
    expect(hhmm(a())).toBe("03:16");
    expect(hhmm(b())).toBe("04:05");
    expect(realDeadline(a, at("2026-10-14", "04:25"))).toBe(REAL + 69 * MIN);
  });

  it("CK7: without a stub it still follows the real clock", async () => {
    const c = testClock(at("2026-10-14", "03:15"));
    const t0 = c();
    await new Promise((r) => setTimeout(r, 30));
    expect(c() - t0).toBeGreaterThanOrEqual(20);
    expect(c() - t0).toBeLessThan(60_000);
  });
});

describe("hhmm", () => {
  it("CK8: prints Taipei hours and minutes (UTC+8, no daylight saving)", () => {
    expect(hhmm(Date.UTC(2026, 9, 13, 19, 15, 59))).toBe("03:15");
    expect(hhmm(Date.UTC(2026, 9, 14, 16, 0, 0))).toBe("00:00");
    expect(hhmm(at("2026-10-14", "23:59"))).toBe("23:59");
  });
});

describe("P3_LIMITS", () => {
  it("CK9: the --no-deadline gaps and the too-early wait are SPEC §8.2's", () => {
    const start = at("2026-11-23", "03:15");
    const hardStop = start + P3_LIMITS.noDeadlineMs;
    expect(hhmm(hardStop)).toBe("04:30");
    expect(hhmm(hardStop - P3_LIMITS.noDeadlineRetryGapMs)).toBe("03:55");
    expect(hhmm(hardStop - P3_LIMITS.noDeadlineIssueGapMs)).toBe("04:05");
    expect(hhmm(hardStop - P3_LIMITS.noDeadlineZhGapMs)).toBe("04:10");
    // From 03:00 a run waits for the 03:15 news window; before 03:00 it is too early.
    expect(hhmm(at("2026-11-23", "03:15") - P3_LIMITS.windowWaitMs)).toBe("03:00");
    expect(P3_LIMITS.lockStaleMs).toBe(2 * 60 * MIN);
  });

  it("CK10: a Saturday's issue stage keeps SPEC §8.2's numbers: a 25-minute gap, a 6-minute repair of at least 2, a 3-minute snapshot round ending a minute early, 2 minutes of slack and a 9-minute tail", () => {
    expect(P3_LIMITS.noDeadlineIssueGapMs).toBe(25 * MIN);
    expect(P3_LIMITS.issueRepairMaxMs).toBe(6 * MIN);
    expect(P3_LIMITS.issueRepairFloorMs).toBe(2 * MIN);
    expect(P3_LIMITS.issueSnapshotRoundMs).toBe(3 * MIN);
    expect(P3_LIMITS.issueSnapshotReserveMs).toBe(1 * MIN);
    expect(P3_LIMITS.issuePassSlackMs).toBe(2 * MIN);
    expect(P3_LIMITS.issueTailMs).toBe(9 * MIN);
    // The tail is what the first call leaves for the rest of the stage: the snapshot round and a repair.
    expect(P3_LIMITS.issueTailMs).toBe(P3_LIMITS.issueSnapshotRoundMs + P3_LIMITS.issueRepairMaxMs);
    // The issue's repair and snapshot round are the filing pass's own (repairMaxMs, repairFloorMs, snapshotRoundMs), kept apart so one can move without the other.
    expect(P3_LIMITS.issueRepairMaxMs).toBe(P3_LIMITS.repairMaxMs);
    expect(P3_LIMITS.issueRepairFloorMs).toBe(P3_LIMITS.repairFloorMs);
    expect(P3_LIMITS.issueSnapshotRoundMs).toBe(P3_LIMITS.snapshotRoundMs);
    // The 04:00 start-by plus the 25-minute gap is the 04:25 hard stop, and the --no-deadline gaps are ordered as the clock table is.
    expect(hhmm(at("2026-11-23", "04:25") - P3_LIMITS.noDeadlineIssueGapMs)).toBe("04:00");
    expect(P3_LIMITS.noDeadlineRetryGapMs).toBeGreaterThan(P3_LIMITS.noDeadlineIssueGapMs);
    expect(P3_LIMITS.noDeadlineIssueGapMs).toBeGreaterThan(P3_LIMITS.noDeadlineZhGapMs);
  });
});
