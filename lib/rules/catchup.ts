// CATCHUP_SPAN, the one code the 2026 catch-up adds to SPEC §4.12's table (§8.14 "Checks"): each catch-up file is in span. A
// pure check over the few values it reads, as `subfieldIssue()` and `rungLabelProblem()` are for the seeder: it is no rule of the
// engine's nine groups, since no draft, stored record or Chinese draft is judged for it. `scripts/catchup.ts` calls it for each file
// of `seed/catchup/findings/`, as `ledger-seed.ts` calls those two for each seed, and puts the file's name before each path
// (`2026-03-01-02.json: first_published`).
//
// The span (§8.14 "Span"): a result is in span when its first public record (`first_published`) is dated `covers.from` to
// `covers.to` (2026-01-01 to 2026-12-07, `CATCHUP_COVERS`), or when its first public record is older and a rung entry after the first
// (a check, a confirmation or a fall) is dated in that range; any such entry will do, the test reads dates alone. Entries after the in-span
// one may follow it, including after `covers.to`: a journal version that appeared later is still written, since a finding's history
// runs to the day it is published. What may not happen is an entry dated after the run's date, a record that is not public yet.
//
// New in the catch-up; Cyber has no counterpart.

import type { IsoDate } from "../schema/common";
import { CATCHUP_COVERS } from "../schema/issue";
import { error, type ValidationIssue } from "./types";

/** What CATCHUP_SPAN reads of a catch-up file: its first public date and the date of each rung entry. A `CatchUpFinding` fits. */
export interface CatchUpSpanFile {
  readonly first_published: IsoDate;
  readonly rung_history: readonly { readonly date: IsoDate }[];
}

/** The days of the span: `CATCHUP_COVERS`, both ends included. */
export interface CatchUpCovers {
  readonly from: IsoDate;
  readonly to: IsoDate;
}

const within = (date: IsoDate, covers: CatchUpCovers): boolean => date >= covers.from && date <= covers.to;

/**
 * The CATCHUP_SPAN issues of one catch-up file, each at a path inside the file (`first_published`, `rung_history[2].date`), in the file's
 * own order. `runDate` is the run's date D (`--date`, else today in Taipei); `covers` is the span, `CATCHUP_COVERS` unless a test passes its own.
 *
 * - Out of span: `first_published` is after `covers.to` (the daily run reports from the next day on), or before `covers.from` with no
 *   rung entry after the first dated within the span. One issue, at `first_published`.
 * - A rung entry dated after `runDate`: one issue for each such entry, at its `date`.
 *
 * An empty list is a file in span. Pure: no file, no clock, no input beyond its arguments.
 */
export function catchUpSpanIssues(file: CatchUpSpanFile, runDate: IsoDate, covers: CatchUpCovers = CATCHUP_COVERS): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const first = file.first_published;

  if (first > covers.to) {
    out.push(error("CATCHUP_SPAN", "first_published",
      `first_published ${first} is after ${covers.to}: the 2026 catch-up covers ${covers.from} to ${covers.to}, and the daily run reports a result from the next day on.`,
      "Leave this result to the morning's own run; the catch-up writes only a result whose first public record, or whose latest check, confirmation or fall, is in its span."));
  } else if (first < covers.from) {
    const later = file.rung_history.slice(1).some((entry) => within(entry.date, covers));
    if (!later) {
      out.push(error("CATCHUP_SPAN", "first_published",
        `first_published ${first} is before ${covers.from}, and no rung entry after the first is dated ${covers.from} to ${covers.to}: this result is out of the catch-up's span.`,
        "A result whose whole history lies before 2026 is out, however well known; it may be the example of a Learn concept card instead. An older result is in only when the record of a later check, confirmation or fall is dated within the span."));
    }
  }

  file.rung_history.forEach((entry, i) => {
    if (entry.date > runDate) {
      out.push(error("CATCHUP_SPAN", `rung_history[${i}].date`,
        `Rung entry ${i + 1} is dated ${entry.date}, after the run's date ${runDate}: a finding's history runs to the day it is published and no later.`,
        "Date each entry by its own record, and leave out a record that is not public yet."));
    }
  });
  return out;
}
