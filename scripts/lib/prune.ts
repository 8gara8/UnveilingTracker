// Pruning at the run's finish (SPEC §8.2 finish, §9.8), never failing the run.
//
// pruneRunFiles(): logs, drafts, packs, dry-run copies, the agent check's files and logs/recompute/D older than 60 days by the date
// in the name; logs/dry-run/tree/, needs-review/ and anything newer are kept. An entry counts only when its name starts with a real
// date followed by "." or nothing at all ("2026-10-14.daily.log", "2026-10-14.json", the folder "2026-10-14"): undated names
// (runs.jsonl, .lock, drafts/context.json, logs/dry-run/tree, the agent check's canary.jsonl) are never removed, and neither is anything
// outside its folders. Ages are counted in whole days from `today`, never from file times, so a copied or touched file is pruned like any
// other. Nothing in or around the content folder is touched, wherever UT_CONTENT_DIR points (the dry runs' tree lives under logs/).
// `needs-review/D/` is never pruned: it stays until Claude clears it when JL asks. A run's own date (`ownDate`, the D a dry run was
// started for) is never pruned either, however old: the operator reads what the run just wrote.
//
// pruneCache(): the cache's feed bodies and page snapshots, kept 60 days by modification time, since snapshots are named by a hash and
// bodies by their feed. collect rewrites every body it reads, so only bodies no collect has written for 60 days go. The folders are
// lib/feeds/cache.ts cacheBodyDirs(): collect's `cache/feeds` (its index kept), `cache/feeds/arxiv` (a subfolder, listed on its own),
// `cache/snapshots` and the two feed folders under `cache/check/`. The Pace's OpenAlex answers (`cache/openalex/`), staged files, the
// rung watch's file and everything else under `cache/` are never touched: the metrics' `--recompute` and the backfill read the answers
// (§5.4, §9.8).
//
// Cyber's scripts/lib/prune.ts at the fork commit 3ced1fb, adapted: this project's folders (cacheBodyDirs() lives in lib/feeds/cache.ts,
// written in P2 with the folders of this project's cache), the content-folder guard is new.

import fs from "node:fs";
import path from "node:path";
import { daysBetween, isValidDate } from "../../lib/dates";
import { cacheBodyDirs } from "../../lib/feeds/cache";
import { MIN } from "./clock";
import { runPaths } from "./paths";

export const KEEP_DAYS = 60;
const DAY_MS = 24 * 60 * MIN;

/** The date a run file's name starts with, or null: "2026-10-14.agent-1.jsonl" and "2026-10-14" give 2026-10-14. */
export function dateInName(name: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})(?:\.|$)/.exec(name);
  return m && isValidDate(m[1]!) ? m[1]! : null;
}

/** The folders pruneRunFiles reads, each for its dated entries only (files or folders). */
export function pruneDirs(root: string, today: string): string[] {
  const p = runPaths(root, today);
  const logs = path.dirname(p.dailyLog);
  return [
    logs,
    path.dirname(p.dryRunCopy),          // logs/dry-run/D; logs/dry-run/tree is undated and stays
    path.dirname(p.recompute),           // logs/recompute/D (§8.4)
    p.agentCheckDir,
    path.dirname(p.draft),
    path.dirname(p.pack),
  ];
}

/** True when `target` is `base` or lies inside it. */
function within(base: string, target: string): boolean {
  const rel = path.relative(base, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/** True when `target` is the content folder, lies inside it or holds it: a removal there would take a record with it. */
function touchesContent(content: string, target: string): boolean {
  return within(content, target) || within(target, content);
}

/**
 * Removes every dated entry of pruneDirs() whose date is more than `keepDays` days before `today`
 * (today − 60 stays, today − 61 goes), except the entries of `ownDate` (the run's own D, when it is older than that). A symlink is removed as a link, never followed. An entry that is, holds or lies
 * in the content folder stays. Never throws: an unreadable folder or an entry that cannot be removed is passed over,
 * and a malformed `today` removes nothing. `removed` counts the entries removed (a folder counts once).
 */
export function pruneRunFiles(root: string, today: string, keepDays: number = KEEP_DAYS, ownDate: string | null = null): { removed: number } {
  if (!isValidDate(today)) return { removed: 0 };
  const keep = Number.isFinite(keepDays) && keepDays >= 0 ? Math.floor(keepDays) : KEEP_DAYS;
  let removed = 0;
  let dirs: string[];
  let content: string;
  try {
    dirs = pruneDirs(root, today);
    content = runPaths(root, today).content;
  } catch {
    return { removed: 0 };
  }
  for (const dir of dirs) {
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      const date = dateInName(name);
      if (date === null || date === ownDate || daysBetween(date, today) <= keep) continue;
      const full = path.join(dir, name);
      if (touchesContent(content, full)) continue;
      try {
        const st = fs.lstatSync(full);
        if (st.isDirectory()) fs.rmSync(full, { recursive: true, force: true });
        else fs.unlinkSync(full);
        removed += 1;
      } catch {
        // Best effort: the next run tries again.
      }
    }
  }
  return { removed };
}

/**
 * Removes every file in cacheBodyDirs() last modified more than `keepDays` days before `nowMs` (real epoch
 * ms, the clock file times are on), except each folder's `keep` names. Subfolders are never entered or
 * removed, and a symlink is judged and removed as a link, never followed. Never throws; `removed` counts
 * the files removed.
 */
export function pruneCache(root: string, nowMs: number, keepDays: number = KEEP_DAYS): { removed: number } {
  if (!Number.isFinite(nowMs)) return { removed: 0 };
  const keep = Number.isFinite(keepDays) && keepDays >= 0 ? keepDays : KEEP_DAYS;
  const cutoff = nowMs - keep * DAY_MS;
  let removed = 0;
  let dirs: ReturnType<typeof cacheBodyDirs>;
  try {
    dirs = cacheBodyDirs(root);
  } catch {
    return { removed: 0 };
  }
  for (const { dir, keep: kept } of dirs) {
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (kept.includes(name)) continue;
      const full = path.join(dir, name);
      try {
        const st = fs.lstatSync(full);
        if (st.isDirectory() || st.mtimeMs >= cutoff) continue;
        fs.unlinkSync(full);
        removed += 1;
      } catch {
        // Best effort: the next run tries again.
      }
    }
  }
  return { removed };
}
