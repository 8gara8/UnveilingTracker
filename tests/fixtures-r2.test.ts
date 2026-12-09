// The R2 sample (SPEC §7 "Site tests (R2)"): `fixtures/site-content/` (busy) and `fixtures/site-quiet/` (quiet), written by fixtures/src/site-r2.ts.
// It checks that both folders are the builder's output byte for byte and load without a skipped file; that every fact `R2_IDS` names holds in
// the stored files (the day files and their dates, the Breaking day, each route, the entry with no `route` key, the Open findings, the big claims,
// the catch-up findings and the issue that dates them, the finding that fell, the issues and the Learn piece each names, the correction that
// names an issue); and that the quiet sample differs from the busy one only in the open week. The other fixtures tests judge the old week.
//
// New for this project.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { addDays, weekday } from "@/lib/dates";
import { isBigClaimWaiting, isOpen } from "@/lib/items";
import { loadContent, weekdayBriefs, type Content } from "@/lib/content";
import { loadConfig } from "@/lib/config";
import { routeOf } from "@/lib/rungs";
import { isDayFile } from "@/lib/schema/brief";
import { CATCHUP_ISSUE_ID } from "@/lib/schema/issue";
import { validateAll } from "@/lib/validate";
import { allOutputs, compareOutputs } from "@/fixtures/src/build";
import { QUIET_DIR, R2_IDS, siteOutputs } from "@/fixtures/src/site-r2";
import { R2_FINDINGS } from "@/fixtures/src/site-r2-data";
import { SITE_DIR } from "@/fixtures/src/site";
import { REPO_ROOT } from "@/fixtures/src/world";

vi.setConfig({ testTimeout: 60_000 });

const config = loadConfig(path.join(REPO_ROOT, "config"));
const BUSY = SITE_DIR;
const quiet = (): Content => loadContent(path.join(REPO_ROOT, QUIET_DIR), { fresh: true, config, log: () => {} });
const busy = (): Content => loadContent(path.join(REPO_ROOT, BUSY), { fresh: true, config, log: () => {} });
const B = busy();
const Q = quiet();
const CHECKERS = config.checkers.checkers;

const finding = (c: Content, id: string) => c.findings.find((f) => f.id === id)!;
const entryOf = (c: Content, id: string) => {
  const f = finding(c, id);
  return { f, entry: [...f.rung_history].reverse().find((e) => e.rung === f.rung)! };
};
const routeFor = (c: Content, id: string) => {
  const { f, entry } = entryOf(c, id);
  return routeOf(entry, f, c.corrections, CHECKERS);
};
const day = (c: Content, date: string) => c.briefs.find((b) => b.date === date)!;
const issue = (c: Content, id: string) => c.issues.find((i) => i.id === id)!;

describe("both folders are the builder's output", () => {
  it("matches the files on disk byte for byte, with nothing missing, stale or added", () => {
    const diff = compareOutputs(siteOutputs());
    expect(diff.missing).toEqual([]);
    expect(diff.stale).toEqual([]);
    expect(diff.added.filter((p) => p.startsWith(`${BUSY}/`) || p.startsWith(`${QUIET_DIR}/`))).toEqual([]);
    const paths = allOutputs().map((o) => o.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const o of siteOutputs()) expect(paths, o.path).toContain(o.path);
  });

  it("loads with no skipped file and no warning, and validateAll() finds no error and no warning, in both", () => {
    for (const [name, c] of [["busy", B], ["quiet", Q]] as const) {
      expect(c.skipped, name).toEqual([]);
      expect(c.warnings, name).toEqual([]);
    }
    for (const dir of [BUSY, QUIET_DIR]) {
      const r = validateAll(path.join(REPO_ROOT, dir), { config });
      expect(r.errors.map((e) => `${e.code} ${e.path}`), dir).toEqual([]);
      expect(r.warnings.map((e) => `${e.code} ${e.path}`), dir).toEqual([]);
    }
  });

  it("is English only in every new record and stands as a sample (SAMPLE in each title)", () => {
    for (const c of [B, Q]) {
      for (const b of c.briefs.filter(isDayFile)) expect(b.languages, b.date).toEqual({ en: true, zh: false });
      for (const i of c.issues) expect(i.languages, i.id).toEqual({ en: true, zh: false });
      for (const p of c.learn) expect(p.title.en.startsWith("SAMPLE:"), p.id).toBe(true);
    }
    for (const s of R2_FINDINGS) expect(s.title.startsWith("SAMPLE:"), s.id).toBe(true);
  });
});

describe("the day files", () => {
  it("run from 2026-10-19 to 2026-11-04 with one status file and one metrics file each, after the seven weekday briefs", () => {
    expect(R2_IDS.dayFileDates).toHaveLength(17);
    expect(R2_IDS.dayFileDates[0]).toBe(R2_IDS.firstDayFile);
    expect(R2_IDS.dayFileDates.at(-1)).toBe(R2_IDS.newestDate);
    for (const c of [B, Q]) {
      expect(c.briefs.filter(isDayFile).map((b) => b.date)).toEqual([...R2_IDS.dayFileDates]);
      expect(weekdayBriefs(c).map((b) => b.date).at(-1)).toBe("2026-10-18");
      for (const d of R2_IDS.dayFileDates) {
        expect(c.metrics.some((m) => m.date === d), d).toBe(true);
        expect(c.status.some((s) => s.date === d), d).toBe(true);
      }
      expect(c.metrics.at(-1)!.date).toBe(R2_IDS.newestMetrics);
    }
  });

  it("holds the Breaking item on its one morning, and none other", () => {
    const b = day(B, R2_IDS.breakingDate);
    expect(isDayFile(b) && b.breaking).toBe(R2_IDS.breaking);
    expect(B.briefs.filter(isDayFile).filter((x) => x.breaking !== null).map((x) => x.date)).toEqual([R2_IDS.breakingDate]);
    expect(finding(B, R2_IDS.breaking).significance).toBe("major");
  });
});

describe("the routes", () => {
  it("shows each route on the finding R2_IDS names, in the busy sample", () => {
    for (const [route, id] of Object.entries(R2_IDS.routes)) {
      const f = finding(B, id);
      const read = routeFor(B, id);
      // two_routes and machine_proof name the same finding, whose current entry holds the later one.
      if (route === "machine_proof") expect(f.rung_history.some((e) => e.route === "machine_proof"), id).toBe(true);
      else expect(read, `${route} on ${id}`).toBe(route);
    }
  });

  it("has a Checked entry with no `route` key, which legacyRoute() reads as peer review, and a Confirmed entry through two routes", () => {
    const { f, entry } = entryOf(B, R2_IDS.noRoute);
    expect(f.rung).toBe("checked");
    expect("route" in entry).toBe(false);
    expect(routeOf(entry, f, B.corrections, CHECKERS)).toBe("peer_review");
    expect(routeFor(B, R2_IDS.twoRoutes)).toBe("two_routes");
  });

  it("marks three findings Open: one lists released code, two a Lean file (the second of those is the waiting big claim)", () => {
    const open = B.findings.filter((f) => isOpen(f)).map((f) => f.id).sort();
    expect(open).toEqual([R2_IDS.open, R2_IDS.openAlso, R2_IDS.waitingBigClaim].sort());
    expect(finding(B, R2_IDS.waitingBigClaim).artefacts.lean.length).toBeGreaterThan(0);
    expect(finding(B, R2_IDS.open).artefacts.released.length).toBeGreaterThan(0);
    expect(finding(B, R2_IDS.openAlso).artefacts.lean.length).toBeGreaterThan(0);
  });
});

describe("the big claims", () => {
  it("waits on one preprint and climbed on another", () => {
    const waiting = B.findings.filter((f) => isBigClaimWaiting(f)).map((f) => f.id);
    expect(waiting).toEqual([R2_IDS.waitingBigClaim]);
    const climbed = finding(B, R2_IDS.climbedBigClaim);
    expect(climbed.big_if_holds).not.toBeNull();
    expect(climbed.rung).toBe("checked");
    expect(routeFor(B, R2_IDS.climbedBigClaim)).toBe("curator");
    expect(climbed.rung_history.find((e) => e.rung === "checked")!.recorded).toBe("2026-10-29");
  });
});

describe("the catch-up findings", () => {
  it("are marked catch_up, have no brief, are dated by the special issue, and the second one is Disputed", () => {
    for (const id of R2_IDS.catchUp) {
      const f = finding(B, id);
      expect([f.catch_up, f.first_brief, f.briefs], id).toEqual([true, null, []]);
      expect(f.rung_history.every((e) => e.by === "catch_up"), id).toBe(true);
      expect(issue(B, R2_IDS.issues.special).developments.map((d) => d.finding_id)).toContain(id);
    }
    expect(finding(B, R2_IDS.catchUpDisputed).rung).toBe("disputed");
  });

  it("keep their issue's id and date: a special issue dated before the first weekly one, covering 2026 so far", () => {
    const s = issue(B, R2_IDS.issues.special);
    expect([s.id, s.format, s.date]).toEqual([CATCHUP_ISSUE_ID, "special", R2_IDS.issues.specialDate]);
    expect(R2_IDS.issues.specialDate < R2_IDS.issues.weekly[0]).toBe(true);
  });
});

describe("the issues and the Learn pieces", () => {
  it("has two weekly issues on Saturdays and the special issue, in both folders", () => {
    for (const c of [B, Q]) {
      expect(c.issues.map((i) => i.id).sort()).toEqual([CATCHUP_ISSUE_ID, ...R2_IDS.issues.weekly].sort());
      for (const d of R2_IDS.issues.weekly) {
        expect(weekday(d), d).toBe(6);
        expect(issue(c, d).format).toBe("weekly");
      }
    }
  });

  it("names the Learn piece R2_IDS gives for each issue, leaves the concept card unused, and holds three pieces", () => {
    for (const c of [B, Q]) {
      expect(c.learn.map((p) => p.id).sort()).toEqual([R2_IDS.learn.discoveryMalaria, R2_IDS.learn.discoveryPlastic, R2_IDS.learn.concept].sort());
      for (const [issueId, learnId] of Object.entries(R2_IDS.learn.byIssue)) expect(issue(c, issueId).learn, issueId).toBe(learnId);
      const named = new Set(c.issues.map((i) => i.learn));
      expect(named.has(R2_IDS.learn.unused)).toBe(false);
    }
    expect(B.learn.find((p) => p.id === R2_IDS.learn.concept)!.kind).toBe("concept");
    expect(B.learn.find((p) => p.id === R2_IDS.learn.discoveryMalaria)!.kind).toBe("discovery");
  });

  it("ends the second weekly issue's week on the fall: the finding is in its ladder and its didn't-hold list", () => {
    const i = issue(B, R2_IDS.issues.weekly[1]);
    expect(i.ladder.map((m) => m.finding_id)).toContain(R2_IDS.fell);
    expect(i.didnt_hold.map((d) => d.finding_id)).toContain(R2_IDS.fell);
    expect(finding(B, R2_IDS.fell).rung).toBe("disputed");
  });
});

describe("the correction that names an issue", () => {
  it("is stored on its date, names the weekly issue and a path in its developments, and shows in that day's day file", () => {
    const c = B.corrections.find((x) => x.id === R2_IDS.correction.id)!;
    expect([c.issue_id, c.date, c.path]).toEqual([R2_IDS.correction.issue, R2_IDS.correction.date, R2_IDS.correction.path]);
    expect(c.finding_id).toBeNull();
    const d = day(B, R2_IDS.correction.date);
    expect(isDayFile(d) && d.corrections.map((x) => x.id)).toContain(R2_IDS.correction.id);
  });
});

describe("the quiet sample", () => {
  const ids = (c: Content) => new Set(c.findings.map((f) => f.id));

  it("leaves out the busy findings of the open week and holds one Watch finding that the busy sample lacks", () => {
    for (const id of [R2_IDS.nonAiLandmark, R2_IDS.openWeekNotable, R2_IDS.openWeekLead]) {
      expect(ids(B).has(id), `${id} in busy`).toBe(true);
      expect(ids(Q).has(id), `${id} in quiet`).toBe(false);
    }
    expect(ids(Q).has(R2_IDS.quietWatch)).toBe(true);
    expect(ids(B).has(R2_IDS.quietWatch)).toBe(false);
    expect(finding(Q, R2_IDS.quietWatch).significance).toBe("watch");
  });

  it("changes no rung in the open week, where the busy sample moves one finding to Confirmed", () => {
    const rungOn = (c: Content, id: string, date: string) => finding(c, id).rung_history.filter((e) => e.recorded <= date).at(-1)!.rung;
    expect(rungOn(B, R2_IDS.rungChangeOpenWeek, R2_IDS.newestDate)).toBe("confirmed");
    expect(rungOn(Q, R2_IDS.rungChangeOpenWeek, R2_IDS.newestDate)).toBe("checked");
  });

  it("holds the same issues as the busy sample, and the same Breaking finding on each day file up to four days before the newest", () => {
    expect(Q.issues.map((i) => i.id)).toEqual(B.issues.map((i) => i.id));
    const lastShared = addDays(R2_IDS.newestDate, -4);
    for (const d of R2_IDS.dayFileDates.filter((x) => x <= lastShared)) {
      const bd = day(B, d);
      const qd = day(Q, d);
      if (isDayFile(bd) && isDayFile(qd)) expect(qd.breaking, d).toBe(bd.breaking);
    }
  });
});
