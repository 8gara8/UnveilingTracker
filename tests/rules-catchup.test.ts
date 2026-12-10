// lib/rules/catchup.ts (SPEC §4.12 CATCHUP_SPAN, §8.14 "Span"): each catch-up file is in span. The check is pure, so each case hands it
// the two values it reads (a first public date and the dates of the rung entries) and the run's date. A passing and a failing case for
// each way a file leaves the span: a first record after the span, an older first record with no later in-span entry, and an entry dated
// after the run's date. The code's registry row is pinned here too, since it is no rule of the engine's.

import { describe, expect, it } from "vitest";
import { catchUpSpanIssues, type CatchUpSpanFile } from "@/lib/rules/catchup";
import { RULE_CODE_TABLE, ruleCodes } from "@/lib/rules";
import { CATCHUP_COVERS } from "@/lib/schema/issue";

/** The run's date for every case but the future one: a morning after the span's end. */
const RUN = "2026-12-10";

const file = (first_published: string, ...dates: string[]): CatchUpSpanFile => ({
  first_published,
  rung_history: dates.map((date) => ({ date })),
});

const paths = (f: CatchUpSpanFile, run = RUN, covers?: { from: string; to: string }) =>
  catchUpSpanIssues(f, run, covers).map((i) => i.path);

describe("CATCHUP_SPAN: a file in span", () => {
  it("passes a result first published inside the span", () => {
    expect(catchUpSpanIssues(file("2026-03-01", "2026-03-01"), RUN)).toEqual([]);
  });

  it("includes both ends of the span", () => {
    expect(catchUpSpanIssues(file(CATCHUP_COVERS.from, CATCHUP_COVERS.from), RUN)).toEqual([]);
    expect(catchUpSpanIssues(file(CATCHUP_COVERS.to, CATCHUP_COVERS.to), RUN)).toEqual([]);
  });

  it("passes an older result whose later check is dated inside the span", () => {
    expect(catchUpSpanIssues(file("2025-11-20", "2025-11-20", "2026-02-14"), RUN)).toEqual([]);
  });

  it("passes an older result whose in-span entry is a confirmation or a fall after other entries", () => {
    expect(catchUpSpanIssues(file("2024-05-02", "2024-05-02", "2025-01-10", "2026-12-07"), RUN)).toEqual([]);
    expect(catchUpSpanIssues(file("2024-05-02", "2024-05-02", "2026-01-01"), RUN)).toEqual([]);
  });

  it("lets entries follow the in-span one, after the span's end, up to the run's date", () => {
    expect(catchUpSpanIssues(file("2026-11-30", "2026-11-30", "2026-12-09", "2026-12-10"), RUN)).toEqual([]);
    expect(catchUpSpanIssues(file("2025-12-31", "2025-12-31", "2026-06-01", "2026-12-09"), RUN)).toEqual([]);
  });

  it("reads a custom span, and its run date, as given", () => {
    const covers = { from: "2026-03-01", to: "2026-03-31" };
    expect(catchUpSpanIssues(file("2026-03-15", "2026-03-15"), "2026-04-01", covers)).toEqual([]);
    expect(catchUpSpanIssues(file("2026-02-28", "2026-02-28"), "2026-04-01", covers)).toHaveLength(1);
  });
});

describe("CATCHUP_SPAN: a first record after the span", () => {
  it("fails a result first published after the span's end, at first_published", () => {
    const issues = catchUpSpanIssues(file("2026-12-08", "2026-12-08"), RUN);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: "CATCHUP_SPAN", severity: "error", path: "first_published" });
    expect(issues[0]!.message).toContain("2026-12-08");
    expect(issues[0]!.message).toContain("2026-12-07");
  });

  it("fails a result first published the day after the span, and not the span's last day", () => {
    expect(paths(file("2026-12-08", "2026-12-08"))).toEqual(["first_published"]);
    expect(paths(file("2026-12-07", "2026-12-07"))).toEqual([]);
  });

  it("is not rescued by an entry in span: an entry cannot come before the first record", () => {
    expect(paths(file("2026-12-09", "2026-12-09", "2026-12-10"))).toEqual(["first_published"]);
  });
});

describe("CATCHUP_SPAN: an older result", () => {
  it("fails an older result with a single entry, at first_published", () => {
    const issues = catchUpSpanIssues(file("2025-12-31", "2025-12-31"), RUN);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: "CATCHUP_SPAN", severity: "error", path: "first_published" });
    expect(issues[0]!.message).toContain("2025-12-31");
    expect(issues[0]!.message).toContain("2026-01-01");
  });

  it("fails an older result whose later entries are all before the span", () => {
    expect(paths(file("2024-01-05", "2024-01-05", "2025-06-01", "2025-12-31"))).toEqual(["first_published"]);
  });

  it("fails an older result with no entries at all", () => {
    expect(paths(file("2025-06-01"))).toEqual(["first_published"]);
  });

  it("does not count the first entry as the in-span one: the record that sets the rung comes after the first", () => {
    // The first entry is the first public record; a first record dated in 2026 would be the first_published case, not this one.
    expect(paths(file("2025-12-31", "2026-02-02"))).toEqual(["first_published"]);
    expect(paths(file("2025-12-31", "2025-12-31", "2026-02-02"))).toEqual([]);
  });

  it("fails an older result whose only later entry is after the span's end", () => {
    expect(paths(file("2025-06-01", "2025-06-01", "2026-12-08"))).toEqual(["first_published"]);
  });
});

describe("CATCHUP_SPAN: an entry after the run's date", () => {
  it("fails each entry dated after the run's date, at that entry's date", () => {
    const f = file("2026-12-01", "2026-12-01", "2026-12-11", "2026-12-12");
    const issues = catchUpSpanIssues(f, RUN);
    expect(issues.map((i) => i.path)).toEqual(["rung_history[1].date", "rung_history[2].date"]);
    expect(issues.every((i) => i.code === "CATCHUP_SPAN" && i.severity === "error")).toBe(true);
    expect(issues[0]!.message).toContain("2026-12-11");
    expect(issues[0]!.message).toContain(RUN);
  });

  it("passes an entry dated the run's own date", () => {
    expect(paths(file("2026-12-01", "2026-12-01", "2026-12-10"))).toEqual([]);
  });

  it("moves with the run's date: the same entry passes on a later run", () => {
    const f = file("2026-12-01", "2026-12-01", "2026-12-11");
    expect(paths(f, "2026-12-10")).toEqual(["rung_history[1].date"]);
    expect(paths(f, "2026-12-11")).toEqual([]);
  });

  it("reports both the span and the future entry when a file has both faults, the span first", () => {
    expect(paths(file("2026-12-08", "2026-12-08", "2026-12-12"))).toEqual(["first_published", "rung_history[1].date"]);
  });
});

describe("CATCHUP_SPAN: its row in the registry", () => {
  it("is a hard code of the seed group, tested by a test, and no rule of the engine", () => {
    const row = RULE_CODE_TABLE.find((r) => r.code === "CATCHUP_SPAN");
    expect(row).toMatchObject({ severity: "H", group: "seed", scopes: ["seed"], tests: ["T"] });
    expect(ruleCodes()).not.toContain("CATCHUP_SPAN");
  });

  it("defaults to the span of the catch-up issue", () => {
    expect(catchUpSpanIssues(file("2026-01-01", "2026-01-01"), RUN)).toEqual(catchUpSpanIssues(file("2026-01-01", "2026-01-01"), RUN, CATCHUP_COVERS));
  });
});
