// lib/stale.ts (SPEC §7 "Page frame" StaleBanner, "Site tests" Stale): `isStale()` and `taipeiClock()`. The cases in
// tests/helpers/stale-cases.ts run here in the test process and again in child processes started with TZ=America/New_York and TZ=UTC
// (set before anything is imported, as on a reader's device), which must give the same results: the banner reads Taipei's clock, never
// the device's.
//
// Cyber's tests/stale.test.ts at the fork commit 3ced1fb, adapted: the cases and the child-process method are Cyber's; the banner's text is
// `staleBanner()` of lib/page-text.ts, in both languages, with the zone named, and it is built on the server (components/layout/frame.ts), so
// lib/stale.ts holds none of it (the last case below).

import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { taipeiTime, taipeiToday } from "@/lib/dates";
import { STALE_AFTER as RUN_STALE_AFTER } from "@/lib/site";
import * as stale from "@/lib/stale";
import { isStale, taipeiClock } from "@/lib/stale";
import { STALE_AFTER, STALE_CASES, runStaleCases, type StaleRun } from "@/tests/helpers/stale-cases";

const ROOT = path.resolve(__dirname, "..");
const TSX = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");

/** The cases run in a fresh process with TZ set before start. */
function runUnder(tz: string): StaleRun {
  const out = execFileSync(process.execPath, [TSX, path.join(ROOT, "tests", "helpers", "stale-cases.ts"), "--print"], {
    cwd: ROOT, env: { ...process.env, TZ: tz }, encoding: "utf8", timeout: 60_000,
  });
  return JSON.parse(out) as StaleRun;
}

describe("isStale (SPEC §7 Stale)", () => {
  it("uses run.json's schedule.stale_after, 08:00", () => {
    expect(RUN_STALE_AFTER).toBe(STALE_AFTER);
  });

  for (const c of STALE_CASES) {
    it(`${c.name}: ${c.stale ? "stale" : "not stale"}`, () => {
      expect(isStale(new Date(c.now), c.lastDate, STALE_AFTER)).toBe(c.stale);
    });
  }

  it("the newest edition dated 8 Nov is not stale at any minute of 8 Nov in Taipei", () => {
    const start = Date.parse("2026-11-07T16:00:00Z");
    for (let m = 0; m < 24 * 60; m += 1) expect(isStale(new Date(start + m * 60_000), "2026-11-08", STALE_AFTER)).toBe(false);
  });

  for (const tz of ["America/New_York", "UTC"]) {
    it(`gives the same results under TZ=${tz} (a child process)`, () => {
      const run = runUnder(tz);
      expect(run.tz).toBe(tz);
      // 8 Nov 2026 00:00 UTC is 19:00 the day before in New York (EST, UTC-5): the child really ran in that zone.
      expect(run.offset).toBe(tz === "UTC" ? 0 : 300);
      expect(run).toEqual({ ...runStaleCases(), tz, offset: run.offset });
      expect(run.results.map((r) => r.stale)).toEqual(STALE_CASES.map((c) => c.stale));
    });
  }
});

describe("taipeiClock", () => {
  it("reads Taipei's date and 24-hour time", () => {
    expect(taipeiClock(new Date("2026-11-07T23:59:00Z"))).toEqual({ date: "2026-11-08", time: "07:59" });
    expect(taipeiClock(new Date("2026-11-07T16:00:00Z"))).toEqual({ date: "2026-11-08", time: "00:00" });
    expect(taipeiClock(new Date("2026-11-08T15:59:00Z"))).toEqual({ date: "2026-11-08", time: "23:59" });
  });

  it("agrees with lib/dates.ts every 7 minutes for two days", () => {
    const start = Date.parse("2026-12-30T00:00:00Z");
    for (let m = 0; m < 2 * 24 * 60; m += 7) {
      const now = new Date(start + m * 60_000);
      expect(taipeiClock(now)).toEqual({ date: taipeiToday(now), time: taipeiTime(now) });
    }
  });

  it("is client-safe: lib/stale.ts imports no node module, no config and no site settings", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(path.join(ROOT, "lib", "stale.ts"), "utf8");
    expect(source).not.toMatch(/from "(?:node:|fs|path)/);
    expect(source).not.toMatch(/from "(?:\.\/|\.\.\/|@\/)(?:site|config|content)/);
  });

  it("carries no page text: lib/stale.ts imports only ./dates and exports the rule and the clock alone (the words are built on the server)", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(path.join(ROOT, "lib", "stale.ts"), "utf8");
    // A bare side-effect import (`import "./page-text";`) is read as well as an import with a `from`, and is tried first.
    expect([...source.matchAll(/^(?:import\s*(?=")|import\b[^;]*?\bfrom\s*)"([^"]+)";?/gm)].map((m) => m[1])).toEqual(["./dates"]);
    expect(Object.keys(stale).sort()).toEqual(["isStale", "taipeiClock"]);
  });
});
