// The Pace's series as the charts draw them (SPEC §5.4, §7 "Charts"): the weekly state of `ChartData` cut at the edition's data
// cutoff and summed into months or into blocks of 4 weeks. A chart may only aggregate the stored weekly counts this way: every
// share is k of n over the weeks of a bucket, and a bucket with no papers has no share, so a chart draws no point or band for it and
// its figure reads "no papers" (SPEC §5.3). The page prints nothing else the scripts did not compute. Pure and server-free.
//
// - A week belongs to the month in which it starts (its Monday), so the weeks are counted once each and a month holds 4 or 5 of them.
//   OpenAlex dates a paper that has a month and no day to the 1st (SPEC §5.4), so the week that holds a 1st is busy wherever it is
//   filed; the month and the block both hold such a week, and a share is a ratio, so the spike mostly cancels.
// - The blocks are the newest 52 weeks of the series in 13 blocks of 4 weeks, oldest first (SPEC §7, §0.4 row 346), never single
//   weeks. A state shorter than 52 weeks gives as many whole blocks as it holds.
// - A week is provisional when the weekly state flags it or it starts on or after the metrics file's `provisional_from`: the file is
//   the edition's own view, the state may have moved on since (an older edition shown after a later morning).
// - The weekly state has every week from 2015-01-05 on, none missing (`PaceWeeklyFile`, SPEC §4.7): a file with a hole fails its schema
//   and `loadContent()` leaves it out, so the Pace reads as not loaded and a chart shows its empty state. The blocks therefore count
//   entries, 4 to a block, and a test pins that a state with a missing week never reaches a chart.
// - A `stale` Pace (the metrics file's `status`, SPEC §4.7, §5.3) is drawn from the reused state up to the file's own `data_cutoff`,
//   with its note; only a `missing` one, whose groups are empty, or a state with no week up to the cutoff shows the empty state.
//
// New for this project; Cyber has no counterpart (its charts draw weekly series from its own state files).
import { addDays } from "@/lib/dates";
import type { IsoDate } from "@/lib/schema/common";
import type { PaceWeek } from "@/lib/schema/metrics";
import { FIELDS, type FieldId } from "@/lib/vocab";
import type { ChartData } from "./props";

/** The two views: every month from 2015, and the newest 52 weeks in 4-week blocks. */
export type PaceView = "monthly" | "blocks";

/** A block holds this many weeks, and the blocks view at most this many blocks (13 blocks of 4 weeks, SPEC §7). */
export const BLOCK_WEEKS = 4;
export const BLOCK_COUNT = 13;

/** `k` AI-method papers of `n` papers. */
export interface Counts {
  k: number;
  n: number;
}

/** One month or one block: its first Monday, its last Sunday, and the counts of its weeks, set by set and field. */
export interface Bucket {
  /** The Monday of its first week. */
  from: IsoDate;
  /** The Sunday of its last week. */
  to: IsoDate;
  /** How many weeks it holds. */
  weeks: number;
  /** True when any of its weeks is provisional. */
  provisional: boolean;
  leading: Record<FieldId, Counts>;
  all: Record<FieldId, Counts>;
}

export interface PaceSeries {
  view: PaceView;
  buckets: readonly Bucket[];
  /** The first day of the axis: the Monday of the first week drawn. */
  from: IsoDate;
  /** The day after the last day of the axis: the Monday after the last week's Sunday. */
  end: IsoDate;
  /** The first day of the provisional weeks (the metrics file's `provisional_from`, or `from` when every week drawn is provisional); null when none is. */
  provisionalFrom: IsoDate | null;
}

/** The weeks the edition's chart holds: the weekly state's, cut so that each ends on or before the metrics file's `data_cutoff`. */
export function usedWeeks(data: Pick<ChartData, "metrics" | "weeks">): readonly PaceWeek[] {
  if (data.weeks === null) return [];
  const cutoff = data.metrics.data_cutoff;
  return data.weeks.weeks.filter((w) => addDays(w.week_start, 6) <= cutoff);
}

/**
 * True when A and B can be drawn: the metrics file's Pace is not `missing` (its groups are empty then), the weekly state is loaded
 * and holds at least one week up to the cutoff. Otherwise the charts show the empty state ("The Pace history is not available yet.").
 */
export function paceAvailable(data: Pick<ChartData, "metrics" | "weeks">): boolean {
  return data.metrics.status !== "missing" && usedWeeks(data).length > 0;
}

const empty = (): Record<FieldId, Counts> => Object.fromEntries(FIELDS.map((f) => [f, { k: 0, n: 0 }])) as Record<FieldId, Counts>;

/** The sum of some weeks' counts for one set. */
function sumWeeks(weeks: readonly PaceWeek[], set: "leading" | "all"): Record<FieldId, Counts> {
  const out = empty();
  for (const week of weeks) {
    for (const field of FIELDS) {
      const [k, n] = week[set][field] ?? [0, 0];
      out[field].k += k;
      out[field].n += n;
    }
  }
  return out;
}

function bucketOf(weeks: readonly PaceWeek[], provisionalFrom: IsoDate): Bucket {
  return {
    from: weeks[0]!.week_start,
    to: addDays(weeks.at(-1)!.week_start, 6),
    weeks: weeks.length,
    provisional: weeks.some((w) => w.provisional || w.week_start >= provisionalFrom),
    leading: sumWeeks(weeks, "leading"),
    all: sumWeeks(weeks, "all"),
  };
}

/** The series of a view, or null when the Pace cannot be drawn (`paceAvailable()` is false). */
export function paceSeries(data: Pick<ChartData, "metrics" | "weeks">, view: PaceView): PaceSeries | null {
  if (!paceAvailable(data)) return null;
  const provisionalFrom = data.metrics.pace.provisional_from;
  let weeks = usedWeeks(data);
  const groups: PaceWeek[][] = [];
  if (view === "monthly") {
    for (const week of weeks) {
      const last = groups.at(-1);
      if (last !== undefined && last[0]!.week_start.slice(0, 7) === week.week_start.slice(0, 7)) last.push(week);
      else groups.push([week]);
    }
  } else {
    const count = Math.min(BLOCK_COUNT, Math.floor(weeks.length / BLOCK_WEEKS));
    weeks = weeks.slice(weeks.length - count * BLOCK_WEEKS);
    for (let i = 0; i < weeks.length; i += BLOCK_WEEKS) groups.push(weeks.slice(i, i + BLOCK_WEEKS));
  }
  if (groups.length === 0) return null;
  const buckets = groups.map((g) => bucketOf(g, provisionalFrom));
  const from = buckets[0]!.from;
  const end = addDays(buckets.at(-1)!.to, 1);
  // The hatch starts on `provisional_from`, or at the axis's start when every week drawn is provisional, and is absent when none is.
  return { view, buckets, from, end, provisionalFrom: provisionalFrom >= end ? null : provisionalFrom < from ? from : provisionalFrom };
}

/** A bucket's share: k / n, or null for a bucket with no papers (no point, no band, and its figure reads "no papers"). */
export function shareOf(counts: Counts): number | null {
  return counts.n > 0 ? counts.k / counts.n : null;
}

/** The day at the middle of a bucket's weeks, as a day offset from its first Monday: where its point sits on the axis. */
export function midOffset(bucket: Pick<Bucket, "weeks">): number {
  return (bucket.weeks * 7) / 2;
}
