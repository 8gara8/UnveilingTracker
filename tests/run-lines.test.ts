// scripts/lib/run-lines.ts: every line the morning writes to logs/D.daily.log (SPEC §8.2 first line, stages 6, 7 and 9, Retry and Finish),
// and parseRunLine(), their inverse. The texts are pinned word for word, with the singular for 1; the round trip holds for every writer.

import { describe, expect, it } from "vitest";
import { SITE_NAME } from "@/lib/site";
import { RUN_OUTCOMES } from "@/lib/schema/status";
import { LINES, parseRunLine, type AgentLine, type FirstLine, type IssueSkipReason, type NoRetryReason } from "@/scripts/lib/run-lines";

const EM_DASH = String.fromCharCode(0x2014);

const first: FirstLine = { date: "2026-10-14", trigger: "schedule", dryRun: false, dataCutoff: "2026-10-04", hardStop: "04:25", retryCutoff: "03:50" };
const agent: AgentLine = {
  attempt: 1, exitCode: 0, timedOutMin: null, turns: 14, tools: { Read: 3, WebFetch: 9, Write: 1 }, fetches: 9, budget: 40, isError: false,
};

describe("the writers", () => {
  it("first names this site, the date, the trigger, the Pace's data date and both limits", () => {
    expect(LINES.first(first)).toBe(`${SITE_NAME} daily run for 2026-10-14 (schedule); Pace data to 2026-10-04; hard stop 04:25; retry cutoff 03:50.`);
    expect(LINES.first(first)).toBe("Unveiling Tracker daily run for 2026-10-14 (schedule); Pace data to 2026-10-04; hard stop 04:25; retry cutoff 03:50.");
    expect(LINES.first({ ...first, trigger: "manual", dryRun: true })).toBe(
      "Unveiling Tracker daily run for 2026-10-14 (manual) (dry run); Pace data to 2026-10-04; hard stop 04:25; retry cutoff 03:50.");
  });

  it("names no other project and gives a Pace date, never a cutoff of feeds", () => {
    const line = LINES.first(first);
    expect(line).not.toMatch(/Cyber|Europe|MEtracker/);
    expect(line).toContain("Pace data to");
    expect(line).not.toContain("cutoff UTC");
  });

  it("cli gives the agent CLI's version", () => {
    expect(LINES.cli("2.1.316")).toBe("Agent CLI 2.1.316.");
  });

  it("agent reads exit code, turns, tool counts, fetches against the budget, and an error flag", () => {
    expect(LINES.agent(agent)).toBe('Attempt 1: agent exited 0 · 14 turns · tools {"Read":3,"WebFetch":9,"Write":1} · fetches 9/40.');
    expect(LINES.agent({ ...agent, isError: true, exitCode: 1 })).toBe(
      'Attempt 1: agent exited 1 · 14 turns · tools {"Read":3,"WebFetch":9,"Write":1} · fetches 9/40 · reported an error.');
    expect(LINES.agent({ ...agent, turns: 1, tools: {}, fetches: 0 })).toBe("Attempt 1: agent exited 0 · 1 turn · tools {} · fetches 0/40.");
  });

  it("agent reads a timeout with its whole minutes, a stop by a signal, and a repair call", () => {
    expect(LINES.agent({ ...agent, attempt: 2, exitCode: null, timedOutMin: 11 })).toBe(
      'Attempt 2: timed out after 11 min · 14 turns · tools {"Read":3,"WebFetch":9,"Write":1} · fetches 9/40.');
    expect(LINES.agent({ ...agent, exitCode: null })).toBe(
      'Attempt 1: agent was stopped · 14 turns · tools {"Read":3,"WebFetch":9,"Write":1} · fetches 9/40.');
    expect(LINES.agent({ ...agent, repair: 2 })).toBe(
      'Attempt 1: repair 2: agent exited 0 · 14 turns · tools {"Read":3,"WebFetch":9,"Write":1} · fetches 9/40.');
    // A timeout wins over an exit code the killed child also reported.
    expect(LINES.agent({ ...agent, exitCode: 143, timedOutMin: 20 })).toContain("timed out after 20 min");
    expect(LINES.agent({ ...agent, exitCode: 143, timedOutMin: 20 })).not.toContain("exited");
  });

  it("noDraft, validation, repair and noRetry give the spec's words, singular for one", () => {
    expect(LINES.noDraft(2)).toBe("Attempt 2: no draft was written.");
    expect(LINES.validation(1, 0, 0, 0)).toBe("Attempt 1: 0 errors, 0 warnings (0 snapshot).");
    expect(LINES.validation(1, 1, 1, 3)).toBe("Attempt 1: 1 error, 1 warning (3 snapshot).");
    expect(LINES.validation(2, 4, 2, 0)).toBe("Attempt 2: 4 errors, 2 warnings (0 snapshot).");
    expect(LINES.repair(1, 1, 3, 1, ["PRIMARY_ONLY", "LANG_PARITY"])).toBe("Attempt 1: repair 1 for 3 errors and 1 snapshot warning (PRIMARY_ONLY, LANG_PARITY).");
    expect(LINES.repair(1, 2, 1, 2, [])).toBe("Attempt 1: repair 2 for 1 error and 2 snapshot warnings.");
    expect(LINES.noRetry("cutoff", "03:50")).toBe("No retry: it is past the retry cutoff (03:50).");
    expect(LINES.noRetry("not_retryable", "03:50")).toBe("No retry: the error is not retryable.");
    expect(LINES.noRetry("too_little_time", "03:50")).toBe("No retry: too little time.");
  });

  it("repair lists each distinct code once, in the order the issues gave them", () => {
    expect(LINES.repair(1, 1, 4, 0, ["B_CODE", "A_CODE", "B_CODE", "A_CODE", "C_CODE"])).toBe(
      "Attempt 1: repair 1 for 4 errors and 0 snapshot warnings (B_CODE, A_CODE, C_CODE).");
  });

  it("first adds '; issue by HH:MM' before the full stop on a Saturday's issue run only, and a weekday's line is unchanged", () => {
    expect(LINES.first({ ...first, issueBy: "04:00" })).toBe(
      "Unveiling Tracker daily run for 2026-10-14 (schedule); Pace data to 2026-10-04; hard stop 04:25; retry cutoff 03:50; issue by 04:00.");
    expect(LINES.first({ ...first, trigger: "manual", dryRun: true, issueBy: "06:20" })).toBe(
      "Unveiling Tracker daily run for 2026-10-14 (manual) (dry run); Pace data to 2026-10-04; hard stop 04:25; retry cutoff 03:50; issue by 06:20.");
    // The weekday line, with the key absent or set to undefined, is byte for byte the line before R3.
    const weekday = "Unveiling Tracker daily run for 2026-10-14 (schedule); Pace data to 2026-10-04; hard stop 04:25; retry cutoff 03:50.";
    expect(LINES.first(first)).toBe(weekday);
    expect(LINES.first({ ...first, issueBy: undefined })).toBe(weekday);
  });

  it("the issue stage's lines give the spec's words: a start, four kinds of skip, a publish (with and without a commit) and a failure", () => {
    expect(LINES.issueStart({ startBy: "04:00", passMin: 25, firstCallMin: 16, end: "04:25" }))
      .toBe("Issue: starting, to be started by 04:00; pass 25 min to 04:25, first call 16 min.");
    expect(LINES.issueSkipped("flag", "04:00")).toBe("Issue: skipped (--no-issue or --data-only).");
    expect(LINES.issueSkipped("no_day", "04:00")).toBe("Issue: skipped (no day file is stored).");
    expect(LINES.issueSkipped("late", "04:00")).toBe("Issue: skipped (past 04:00).");
    expect(LINES.issueSkipped("stored", "04:00")).toBe("Issue: skipped (an issue is already stored).");
    // Only a late skip names the time; the other two read the same whatever start-by time is passed.
    expect(LINES.issueSkipped("flag", "03:50")).toBe(LINES.issueSkipped("flag", "04:00"));
    expect(LINES.issueSkipped("no_day", "03:50")).toBe(LINES.issueSkipped("no_day", "04:00"));
    expect(LINES.issueSkipped("stored", "03:50")).toBe(LINES.issueSkipped("stored", "04:00"));
    expect(LINES.issueSkipped("late", "03:50")).toBe("Issue: skipped (past 03:50).");
    expect(LINES.issuePublished({ hhmm: "04:12", sha7: "abc1234", developments: 6, learn: "new" }))
      .toBe("Issue published at 04:12 (abc1234): 6 developments, Learn piece new.");
    expect(LINES.issuePublished({ hhmm: "04:12", sha7: "abc1234", developments: 1, learn: "stored" }))
      .toBe("Issue published at 04:12 (abc1234): 1 development, Learn piece stored.");
    expect(LINES.issuePublished({ hhmm: "04:12", sha7: null, developments: 0, learn: "stored" }))
      .toBe("Issue published at 04:12: 0 developments, Learn piece stored.");
    expect(LINES.issueFailed("E_TIMEOUT")).toBe("Issue: failed (E_TIMEOUT).");
    expect(LINES.issueFailed("E_SIMULATED")).toBe("Issue: failed (E_SIMULATED).");
  });

  it("dryRunComplete, fullPublished, waitingForWindow, restarting, watchdog and runEnded give the spec's words", () => {
    expect(LINES.dryRunComplete("2026-10-14")).toBe("Dry run complete: drafts/2026-10-14.json is valid.");
    expect(LINES.fullPublished("04:07", "abc1234")).toBe("Full edition published at 04:07 (abc1234).");
    expect(LINES.waitingForWindow("03:15")).toBe("Waiting until 03:15, when the news window ends.");
    expect(LINES.restarting("abc1234")).toBe("Restarting on the code synced from main (abc1234).");
    expect(LINES.watchdog("04:27")).toBe("Watchdog: the run passed 04:27; ending.");
    for (const o of RUN_OUTCOMES) expect(LINES.runEnded(o)).toBe(`Run ended: ${o}.`);
  });

  it("every line ends with a full stop, is one line, and holds no em dash", () => {
    const lines = [
      LINES.first(first), LINES.first({ ...first, dryRun: true }), LINES.cli("2.1.316"), LINES.agent(agent), LINES.agent({ ...agent, repair: 1, isError: true }),
      LINES.agent({ ...agent, exitCode: null, timedOutMin: 5 }), LINES.noDraft(1), LINES.validation(1, 2, 3, 4), LINES.repair(1, 1, 2, 3, ["X_Y"]),
      LINES.noRetry("cutoff", "03:50"), LINES.noRetry("not_retryable", "03:50"), LINES.noRetry("too_little_time", "03:50"), LINES.dryRunComplete("2026-10-14"),
      LINES.fullPublished("04:07", "abc1234"), LINES.waitingForWindow("03:15"), LINES.restarting("abc1234"), LINES.watchdog("04:27"),
      ...RUN_OUTCOMES.map((o) => LINES.runEnded(o)),
      LINES.first({ ...first, issueBy: "04:00" }), LINES.issueStart({ startBy: "04:00", passMin: 25, firstCallMin: 16, end: "04:25" }),
      ...(["flag", "no_day", "late", "stored"] as const).map((why) => LINES.issueSkipped(why, "04:00")),
      LINES.issuePublished({ hhmm: "04:12", sha7: "abc1234", developments: 6, learn: "new" }), LINES.issuePublished({ hhmm: "04:12", sha7: null, developments: 1, learn: "stored" }),
      LINES.issueFailed("E_ISSUE_X"),
    ];
    for (const l of lines) {
      expect(l, l).toMatch(/\.$/);
      expect(l, l).not.toContain("\n");
      expect(l, l).not.toContain(EM_DASH);
    }
  });
});

describe("parseRunLine", () => {
  it("reads back every writer's line into the values it was given", () => {
    expect(parseRunLine(LINES.first(first))).toEqual({ kind: "first", ...first, issueBy: null });
    expect(parseRunLine(LINES.first({ ...first, trigger: "manual", dryRun: true }))).toEqual({ kind: "first", ...first, trigger: "manual", dryRun: true, issueBy: null });
    expect(parseRunLine(LINES.cli("2.1.316"))).toEqual({ kind: "cli", version: "2.1.316" });
    expect(parseRunLine(LINES.agent(agent))).toEqual({ kind: "agent", ...agent, repair: null });
    expect(parseRunLine(LINES.agent({ ...agent, repair: 2, isError: true }))).toEqual({ kind: "agent", ...agent, repair: 2, isError: true });
    expect(parseRunLine(LINES.noDraft(2))).toEqual({ kind: "no_draft", attempt: 2 });
    expect(parseRunLine(LINES.validation(2, 1, 5, 3))).toEqual({ kind: "validation", attempt: 2, errors: 1, warnings: 5, snapshot: 3 });
    expect(parseRunLine(LINES.dryRunComplete("2026-10-14"))).toEqual({ kind: "dry_run_complete", date: "2026-10-14" });
    expect(parseRunLine(LINES.fullPublished("04:07", "abc1234"))).toEqual({ kind: "full_published", time: "04:07", sha7: "abc1234" });
    expect(parseRunLine(LINES.waitingForWindow("03:15"))).toEqual({ kind: "waiting", time: "03:15" });
    expect(parseRunLine(LINES.restarting("abc1234"))).toEqual({ kind: "restarting", sha7: "abc1234" });
    expect(parseRunLine(LINES.watchdog("04:27"))).toEqual({ kind: "watchdog", time: "04:27" });
    for (const o of RUN_OUTCOMES) expect(parseRunLine(LINES.runEnded(o))).toEqual({ kind: "run_ended", outcome: o });
  });

  it("reads a Saturday's first line with its issue-by time, and a weekday's with none", () => {
    expect(parseRunLine(LINES.first({ ...first, issueBy: "04:00" }))).toEqual({ kind: "first", ...first, issueBy: "04:00" });
    expect(parseRunLine(LINES.first({ ...first, trigger: "manual", dryRun: true, issueBy: "06:20" }))).toEqual({
      kind: "first", ...first, trigger: "manual", dryRun: true, issueBy: "06:20" });
    expect(parseRunLine(`03:15:02 ${LINES.first({ ...first, issueBy: "04:00" })}`)).toEqual({ kind: "first", ...first, issueBy: "04:00" });
    // The clause is HH:MM and sits before the full stop: nothing else after the retry cutoff is a first line.
    expect(parseRunLine(LINES.first({ ...first, issueBy: "4:00" }))).toBeNull();
    expect(parseRunLine(LINES.first(first).replace(/\.$/, "; issue by 04:00; issue by 04:05."))).toBeNull();
    expect(parseRunLine(LINES.first(first).replace(/\.$/, "; zh by 04:10."))).toBeNull();
  });

  it("reads each of the issue stage's lines back into the values it was given", () => {
    expect(parseRunLine(LINES.issueStart({ startBy: "04:00", passMin: 25, firstCallMin: 16, end: "04:25" })))
      .toEqual({ kind: "issue_start", startBy: "04:00", passMin: 25, firstCallMin: 16, end: "04:25" });
    expect(parseRunLine(LINES.issueStart({ startBy: "03:50", passMin: 19, firstCallMin: 10, end: "04:09" })))
      .toEqual({ kind: "issue_start", startBy: "03:50", passMin: 19, firstCallMin: 10, end: "04:09" });
    const reasons: IssueSkipReason[] = ["flag", "no_day", "late", "stored"];
    for (const reason of reasons) {
      expect(parseRunLine(LINES.issueSkipped(reason, "04:00"))).toEqual({ kind: "issue_skipped", reason, startBy: reason === "late" ? "04:00" : null });
    }
    expect(parseRunLine(LINES.issuePublished({ hhmm: "04:12", sha7: "abc1234", developments: 6, learn: "new" })))
      .toEqual({ kind: "issue_published", time: "04:12", sha7: "abc1234", developments: 6, learn: "new" });
    expect(parseRunLine(LINES.issuePublished({ hhmm: "04:12", sha7: "abc1234", developments: 1, learn: "stored" })))
      .toEqual({ kind: "issue_published", time: "04:12", sha7: "abc1234", developments: 1, learn: "stored" });
    expect(parseRunLine(LINES.issuePublished({ hhmm: "04:12", sha7: null, developments: 0, learn: "stored" })))
      .toEqual({ kind: "issue_published", time: "04:12", sha7: null, developments: 0, learn: "stored" });
    expect(parseRunLine(LINES.issueFailed("E_VALIDATION"))).toEqual({ kind: "issue_failed", code: "E_VALIDATION" });
    expect(parseRunLine(`03:15:02 ${LINES.issueFailed("E_AGENT")}`)).toEqual({ kind: "issue_failed", code: "E_AGENT" });
  });

  it("does not read the issue pass's own 'Issue: ...' lines, the stage lines with a wrong shape or a Full edition line as an issue line", () => {
    for (const text of [
      "Issue: starting.", "Issue: starting, to be started by 4:00; pass 25 min to 04:25, first call 16 min.",
      "Issue: starting, to be started by 04:00; pass x min to 04:25, first call 16 min.",
      "Issue: skipped.", "Issue: skipped (because).", "Issue: skipped (past 4:00).", "Issue: skipped (past 04:00)",
      "Issue published at 04:12: many developments, Learn piece new.", "Issue published at 04:12: 6 developments, Learn piece old.",
      "Issue published at 04:12 (abc1234) (def5678): 6 developments, Learn piece new.", "Issue published at 4:12: 6 developments, Learn piece new.",
      "Issue: failed (e_timeout).", "Issue: failed ().", "Issue: failed (E_TIMEOUT)", "Issue failed (E_TIMEOUT).",
    ]) {
      expect(parseRunLine(text), JSON.stringify(text)).toBeNull();
    }
  });

  it("reads the repair line with its codes, with none, and with a repeated code listed once", () => {
    expect(parseRunLine(LINES.repair(1, 2, 3, 1, ["PRIMARY_ONLY", "LANG_PARITY"]))).toEqual({
      kind: "repair", attempt: 1, round: 2, errors: 3, snapshot: 1, codes: ["PRIMARY_ONLY", "LANG_PARITY"] });
    expect(parseRunLine(LINES.repair(2, 1, 1, 0, []))).toEqual({ kind: "repair", attempt: 2, round: 1, errors: 1, snapshot: 0, codes: [] });
    expect(parseRunLine(LINES.repair(1, 1, 2, 0, ["A_B", "A_B"]))).toEqual({ kind: "repair", attempt: 1, round: 1, errors: 2, snapshot: 0, codes: ["A_B"] });
  });

  it("reads each no-retry reason, with the cutoff only for the first", () => {
    const reasons: NoRetryReason[] = ["cutoff", "not_retryable", "too_little_time"];
    for (const reason of reasons) {
      expect(parseRunLine(LINES.noRetry(reason, "03:50"))).toEqual({ kind: "no_retry", reason, retryCutoff: reason === "cutoff" ? "03:50" : null });
    }
  });

  it("reads a timed-out or stopped agent line with no exit code, and a timed-out line's minutes", () => {
    expect(parseRunLine(LINES.agent({ ...agent, exitCode: null, timedOutMin: 11 }))).toMatchObject({ kind: "agent", exitCode: null, timedOutMin: 11 });
    expect(parseRunLine(LINES.agent({ ...agent, exitCode: 143, timedOutMin: 11 }))).toMatchObject({ exitCode: null, timedOutMin: 11 });
    expect(parseRunLine(LINES.agent({ ...agent, exitCode: null }))).toMatchObject({ exitCode: null, timedOutMin: null });
    expect(parseRunLine(LINES.agent({ ...agent, exitCode: 2 }))).toMatchObject({ exitCode: 2, timedOutMin: null });
  });

  it("reads the singular forms (1 turn, 1 error, 1 warning, 1 snapshot warning)", () => {
    expect(parseRunLine("Attempt 1: agent exited 0 · 1 turn · tools {} · fetches 0/40.")).toMatchObject({ kind: "agent", turns: 1 });
    expect(parseRunLine("Attempt 1: 1 error, 1 warning (0 snapshot).")).toMatchObject({ kind: "validation", errors: 1, warnings: 1 });
    expect(parseRunLine("Attempt 1: repair 1 for 1 error and 1 snapshot warning.")).toMatchObject({ kind: "repair", errors: 1, snapshot: 1 });
  });

  it("ignores the HH:MM:SS stamp RunLog puts in front of a line, and only that", () => {
    expect(parseRunLine(`03:15:02 ${LINES.cli("2.1.316")}`)).toEqual({ kind: "cli", version: "2.1.316" });
    expect(parseRunLine(`03:15:02 ${LINES.first(first)}`)).toEqual({ kind: "first", ...first, issueBy: null });
    expect(parseRunLine(`03:15 ${LINES.cli("2.1.316")}`)).toBeNull();
    expect(parseRunLine(`2026-10-14 ${LINES.cli("2.1.316")}`)).toBeNull();
    expect(parseRunLine(` ${LINES.cli("2.1.316")}`)).toBeNull();
  });

  it("returns null for a line that is none of the writers' forms", () => {
    for (const text of [
      "", "hello", "Attempt 1: something else.", "Run ended: nonsense.", "Run ended: published_full", "Dry run complete: drafts/2026-10-14.txt is valid.",
      "Full edition published at 4:07 (abc1234).", "Agent CLI .", "Watchdog: the run passed 04:27.", "Attempt x: no draft was written.",
      "Attempt 1: agent exited 0 · 1 turn · tools [1,2] · fetches 0/40.", "Attempt 1: agent exited 0 · 1 turn · tools {\"a\":-1} · fetches 0/40.",
      "Attempt 1: agent exited 0 · 1 turn · tools {\"a\":1.5} · fetches 0/40.", "Attempt 1: agent exited 0 · 1 turn · tools {not json} · fetches 0/40.",
      "Attempt 1: agent exited 0 · 1 turn · tools {\"a\":\"x\"} · fetches 0/40.", "Attempt 1: agent exited 0 · 1 turn · tools null · fetches 0/40.",
      "No retry: for no reason.", "No retry: it is past the retry cutoff (3:50).", "Waiting until 03:15.",
    ]) {
      expect(parseRunLine(text), JSON.stringify(text)).toBeNull();
    }
  });

  it("reads a first line only when it names this site, with a real shape", () => {
    expect(parseRunLine(LINES.first(first).replace(SITE_NAME, "Some Other Tracker"))).toBeNull();
    expect(parseRunLine(LINES.first(first).replace("(schedule)", "(retry)"))).toBeNull();
    expect(parseRunLine(LINES.first(first).replace("hard stop 04:25", "hard stop 4:25"))).toBeNull();
    expect(parseRunLine(LINES.first(first).replace(/\.$/, ""))).toBeNull();
  });

  it("keeps a tool called __proto__ and the first-use order of the tool counts", () => {
    const tools = Object.fromEntries([["Write", 1], ["__proto__", 2], ["Read", 3]]) as Record<string, number>;
    const text = LINES.agent({ ...agent, tools });
    expect(text).toContain('"__proto__":2');
    const parsed = parseRunLine(text);
    expect(parsed?.kind).toBe("agent");
    if (parsed?.kind !== "agent") return;
    expect(Object.keys(parsed.tools)).toEqual(["Write", "__proto__", "Read"]);
    expect(Object.getPrototypeOf(parsed.tools)).toBe(Object.prototype);
    expect(Object.getOwnPropertyDescriptor(parsed.tools, "__proto__")?.value).toBe(2);
  });

  it("round-trips a spread of numbers, including 0, large counts and a negative exit code", () => {
    for (const attempt of [1, 2, 10]) {
      for (const turns of [0, 1, 2, 250]) {
        for (const exitCode of [0, 1, 137, -1, null]) {
          const o: AgentLine = { attempt, exitCode, timedOutMin: null, turns, tools: { Read: turns }, fetches: turns, budget: 40, isError: turns % 2 === 0 };
          expect(parseRunLine(LINES.agent(o)), JSON.stringify(o)).toEqual({ kind: "agent", ...o, repair: null });
          expect(parseRunLine(LINES.agent({ ...o, repair: 1 })), JSON.stringify(o)).toEqual({ kind: "agent", ...o, repair: 1 });
        }
      }
      for (const errors of [0, 1, 7]) {
        for (const snap of [0, 1, 5]) {
          expect(parseRunLine(LINES.validation(attempt, errors, errors + 1, snap))).toEqual({
            kind: "validation", attempt, errors, warnings: errors + 1, snapshot: snap });
        }
      }
    }
  });
});
