// Pruning at the run's finish (scripts/lib/prune.ts; SPEC §9.8) on a temporary root laid out as the run leaves it. pruneRunFiles() goes by
// the date in a name, in whole days from today; pruneCache() goes by modification time, over the folders lib/feeds/cache.ts's
// cacheBodyDirs() lists, and never touches `cache/openalex/` (§9.8 names this test: a 61-day-old answer stays).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays } from "@/lib/dates";
import { cacheBodyDirs } from "@/lib/feeds/cache";
import { runPaths } from "@/scripts/lib/paths";
import { KEEP_DAYS, dateInName, pruneCache, pruneDirs, pruneRunFiles } from "@/scripts/lib/prune";

const TODAY = "2026-10-14";
const OLD = addDays(TODAY, -61);    // 2026-08-14: pruned
const EDGE = addDays(TODAY, -60);   // 2026-08-15: kept

const roots: string[] = [];
const savedContent = process.env.UT_CONTENT_DIR;
afterEach(() => {
  vi.restoreAllMocks();
  if (savedContent === undefined) delete process.env.UT_CONTENT_DIR;
  else process.env.UT_CONTENT_DIR = savedContent;
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});

function tree(files: string[]): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ut-prune-"));
  roots.push(root);
  for (const rel of files) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, "x\n");
  }
  return root;
}
const exists = (root: string, rel: string) => fs.existsSync(path.join(root, rel));

describe("pruneRunFiles", () => {
  it("removes logs, drafts, packs, dry-run copies, recompute folders and the agent check's files older than 60 days by the date in the name", () => {
    expect(KEEP_DAYS).toBe(60);
    delete process.env.UT_CONTENT_DIR;
    const gone = [
      `logs/${OLD}.daily.log`, `logs/${OLD}.agent-1.jsonl`, `logs/${OLD}.agent-1-repair-1.jsonl`, `logs/${OLD}.agent-2.jsonl`,
      `logs/${OLD}.summary.md`, `logs/${OLD}.reply.md`, `logs/${OLD}.status.json`, `logs/2026-01-02.context.json`,
      `logs/${OLD}.zh.jsonl`, `logs/${OLD}.zh-context.json`, `logs/${OLD}.zh-evidence.json`,
      `logs/dry-run/${OLD}/content/briefs/${OLD}.json`, `logs/dry-run/${OLD}/summary.md`,
      `logs/recompute/${OLD}/metrics/${OLD}.json`, `logs/agent-check/${OLD}.sandbox.jsonl`,
      `drafts/${OLD}.json`, `drafts/${OLD}.zh.json`, `packs/${OLD}.json`, `packs/${OLD}.md`,
    ];
    const kept = [
      // Newer, the edge day, today and a future date.
      `logs/${EDGE}.daily.log`, `logs/${TODAY}.daily.log`, "logs/2026-12-01.daily.log", `drafts/${EDGE}.json`, `packs/${TODAY}.md`,
      `logs/dry-run/${EDGE}/summary.md`, `logs/recompute/${addDays(TODAY, -1)}/metrics/x.json`,
      // Undated names.
      "logs/runs.jsonl", "logs/.lock", "drafts/context.json", "drafts/zh-context.json", "logs/agent-check/canary.jsonl", "logs/notes.txt",
      // The dry-run tree, whatever its files are called.
      `logs/dry-run/tree/content/briefs/${OLD}.json`, `logs/dry-run/tree/${OLD}.json`,
      // Names that only look dated.
      "logs/2026-02-30.daily.log", `logs/${OLD}-notes.txt`, `logs/notes-${OLD}.txt`, `logs/${OLD.replaceAll("-", "")}.log`,
      // Folders pruneRunFiles never reads.
      `needs-review/${OLD}/draft.json`, `content/briefs/${OLD}.json`, `content/status/${OLD}.json`, `cache/feeds/${OLD}.xml`,
      `cache/staged/${OLD}/metrics.json`, `cache/openalex/${OLD}.json`, `fixtures/${OLD}.json`,
    ];
    const root = tree([...gone, ...kept]);
    const r = pruneRunFiles(root, TODAY);
    // A folder counts once: dry-run/OLD's two files are one removal, and recompute/OLD's one file is one.
    expect(r.removed).toBe(gone.length - 1);
    for (const rel of gone) expect(exists(root, rel), rel).toBe(false);
    for (const rel of kept) expect(exists(root, rel), rel).toBe(true);
    expect(exists(root, `logs/dry-run/${OLD}`)).toBe(false);
    expect(exists(root, "logs/dry-run/tree")).toBe(true);
    expect(exists(root, `needs-review/${OLD}`)).toBe(true);
    // A second pass finds nothing.
    expect(pruneRunFiles(root, TODAY)).toEqual({ removed: 0 });
  });

  it("keeps today - 60 and removes today - 61, counted in whole days from today", () => {
    delete process.env.UT_CONTENT_DIR;
    const root = tree([`logs/${addDays(TODAY, -59)}.a.log`, `logs/${EDGE}.a.log`, `logs/${OLD}.a.log`, `logs/${addDays(TODAY, -62)}.a.log`]);
    expect(pruneRunFiles(root, TODAY)).toEqual({ removed: 2 });
    expect(fs.readdirSync(path.join(root, "logs")).sort()).toEqual([`${EDGE}.a.log`, `${addDays(TODAY, -59)}.a.log`]);
    // Tomorrow the edge day is 61 days old.
    expect(pruneRunFiles(root, addDays(TODAY, 1))).toEqual({ removed: 1 });
    expect(fs.readdirSync(path.join(root, "logs"))).toEqual([`${addDays(TODAY, -59)}.a.log`]);
  });

  it("removes every per-date file runPaths names that lies in a pruned folder, and keeps the ones it keeps", () => {
    delete process.env.UT_CONTENT_DIR;
    const root = tree([]);
    const p = runPaths(root, OLD);
    const pruned = [p.dailyLog, p.summary, p.reply, p.collectLog, p.metricsLog, p.candidatesLog, p.contextLog, p.evidence, p.validation, p.dropped,
      p.recheck, p.statusMirror, p.draft, p.pack, p.packMd];
    const keptByRule = [p.runsJsonl, p.lock, p.contextCopy];
    for (const f of [...pruned, ...keptByRule]) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, "x\n");
    }
    for (const d of [p.dryRunCopy, p.recompute, p.needsReview, p.staged]) {
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, "file.json"), "x\n");
    }
    fs.mkdirSync(p.dryRunTree, { recursive: true });
    pruneRunFiles(root, TODAY);
    for (const f of pruned) expect(fs.existsSync(f), f).toBe(false);
    expect(fs.existsSync(p.dryRunCopy)).toBe(false);
    expect(fs.existsSync(p.recompute)).toBe(false);
    for (const f of keptByRule) expect(fs.existsSync(f), f).toBe(true);
    // Neither the review folder nor the staged files are pruned here, and the dry-run tree is undated.
    expect(fs.existsSync(p.needsReview)).toBe(true);
    expect(fs.existsSync(p.staged)).toBe(true);
    expect(fs.existsSync(p.dryRunTree)).toBe(true);
  });

  it("keeps the run's own date whatever its age (S1-06): a dry run for a date past the cutoff keeps its own files, and only those", () => {
    delete process.env.UT_CONTENT_DIR;
    const other = addDays(OLD, -1);
    const own = [
      `logs/${OLD}.daily.log`, `logs/${OLD}.agent-1.jsonl`, `logs/${OLD}.summary.md`, `logs/dry-run/${OLD}/briefs/${OLD}.json`, `logs/recompute/${OLD}/x.json`,
      `drafts/${OLD}.json`, `packs/${OLD}.md`, `logs/agent-check/${OLD}.sandbox.jsonl`,
    ];
    const root = tree([...own, `logs/${other}.daily.log`, `drafts/${other}.json`, `logs/dry-run/${other}/summary.md`]);
    const r = pruneRunFiles(root, TODAY, KEEP_DAYS, OLD);
    // Every entry of the other old date went (a folder counts once); every entry of the run's own date stayed.
    expect(r.removed).toBe(3);
    for (const rel of own) expect(exists(root, rel), rel).toBe(true);
    for (const rel of [`logs/${other}.daily.log`, `drafts/${other}.json`, `logs/dry-run/${other}`]) expect(exists(root, rel), rel).toBe(false);
    // With no own date (the default) the same entries are pruned, so the exemption is what kept them.
    expect(pruneRunFiles(root, TODAY).removed).toBe(8); // each file, and the dry-run and recompute folders once each
    expect(exists(root, `logs/${OLD}.daily.log`)).toBe(false);
  });

  it("an own date that is recent or null changes nothing, and a run's own date does not shelter another date", () => {
    delete process.env.UT_CONTENT_DIR;
    const root = tree([`logs/${OLD}.a.log`, `logs/${EDGE}.a.log`]);
    expect(pruneRunFiles(root, TODAY, KEEP_DAYS, TODAY)).toEqual({ removed: 1 });
    expect(pruneRunFiles(root, TODAY, KEEP_DAYS, null)).toEqual({ removed: 0 });
    const again = tree([`logs/${OLD}.a.log`]);
    expect(pruneRunFiles(again, TODAY, KEEP_DAYS, EDGE)).toEqual({ removed: 1 });
    // A malformed own date shelters nothing.
    const bad = tree([`logs/${OLD}.a.log`]);
    expect(pruneRunFiles(bad, TODAY, KEEP_DAYS, "not-a-date")).toEqual({ removed: 1 });
  });

  it("goes by the name, not the file's time, and removes a symlink without following it", () => {
    delete process.env.UT_CONTENT_DIR;
    const root = tree([`logs/${EDGE}.daily.log`, `logs/${OLD}.daily.log`, "outside/keep.txt"]);
    const past = new Date("2020-01-01T00:00:00Z");
    fs.utimesSync(path.join(root, `logs/${EDGE}.daily.log`), past, past);   // old mtime, recent name: kept
    fs.utimesSync(path.join(root, `logs/${OLD}.daily.log`), new Date(), new Date());   // fresh mtime, old name: pruned
    fs.symlinkSync(path.join(root, "outside"), path.join(root, `logs/${OLD}.link`));
    fs.symlinkSync(path.join(root, "outside", "keep.txt"), path.join(root, `logs/${OLD}.json`));
    expect(pruneRunFiles(root, TODAY)).toEqual({ removed: 3 });
    expect(exists(root, `logs/${EDGE}.daily.log`)).toBe(true);
    expect(exists(root, `logs/${OLD}.daily.log`)).toBe(false);
    expect(fs.readdirSync(path.join(root, "logs")).sort()).toEqual([`${EDGE}.daily.log`]);
    expect(fs.readFileSync(path.join(root, "outside", "keep.txt"), "utf8")).toBe("x\n");
    expect(fs.readdirSync(path.join(root, "outside"))).toEqual(["keep.txt"]);
  });

  it("removes a dated symlink whose target is gone, and a dated link to a folder as a link, leaving the folder and what it holds", () => {
    delete process.env.UT_CONTENT_DIR;
    const root = tree(["outside/keep.txt", `logs/${EDGE}.daily.log`]);
    fs.symlinkSync(path.join(root, "gone-target"), path.join(root, `logs/${OLD}.dangling`));   // a target that was never there
    fs.mkdirSync(path.join(root, "drafts"), { recursive: true });
    fs.symlinkSync(path.join(root, "outside"), path.join(root, "drafts", OLD));                 // a dated name that is a link to a folder
    expect(pruneRunFiles(root, TODAY)).toEqual({ removed: 2 });
    expect(fs.readdirSync(path.join(root, "logs"))).toEqual([`${EDGE}.daily.log`]);
    expect(fs.readdirSync(path.join(root, "drafts"))).toEqual([]);
    expect(fs.readdirSync(path.join(root, "outside"))).toEqual(["keep.txt"]);
    expect(fs.readFileSync(path.join(root, "outside", "keep.txt"), "utf8")).toBe("x\n");
  });

  it("never throws for a root that is not a path: nothing is removed", () => {
    expect(() => pruneRunFiles(null as never, TODAY)).not.toThrow();
    expect(pruneRunFiles(null as never, TODAY)).toEqual({ removed: 0 });
    expect(pruneRunFiles(undefined as never, TODAY)).toEqual({ removed: 0 });
  });

  it("takes a keepDays, treats a malformed today, missing folders and a folder that is a file as nothing to do", () => {
    delete process.env.UT_CONTENT_DIR;
    const root = tree([`logs/${TODAY}.daily.log`, `logs/${addDays(TODAY, -1)}.daily.log`, `packs/${addDays(TODAY, -7)}.json`]);
    expect(pruneRunFiles(root, "2026-13-01")).toEqual({ removed: 0 });
    expect(pruneRunFiles(root, "")).toEqual({ removed: 0 });
    expect(pruneRunFiles(root, TODAY, 7)).toEqual({ removed: 0 });
    expect(pruneRunFiles(root, TODAY, 6.9)).toEqual({ removed: 1 });   // 6.9 counts as 6 whole days
    expect(pruneRunFiles(root, TODAY, 0)).toEqual({ removed: 1 });
    expect(fs.readdirSync(path.join(root, "logs"))).toEqual([`${TODAY}.daily.log`]);
    // Not a number or below zero: the default.
    expect(pruneRunFiles(root, TODAY, Number.NaN)).toEqual({ removed: 0 });
    expect(pruneRunFiles(root, TODAY, -1)).toEqual({ removed: 0 });
    expect(pruneRunFiles(root, TODAY, Number.POSITIVE_INFINITY)).toEqual({ removed: 0 });
    // A root with none of the folders, and one that does not exist.
    expect(pruneRunFiles(tree([]), TODAY)).toEqual({ removed: 0 });
    expect(pruneRunFiles(path.join(os.tmpdir(), "ut-prune-missing-root"), TODAY)).toEqual({ removed: 0 });
    // `logs` is a file, not a folder: it is passed over, and the other folders are still pruned.
    const odd = tree([`drafts/${OLD}.json`]);
    fs.writeFileSync(path.join(odd, "logs"), "not a folder\n");
    expect(pruneRunFiles(odd, TODAY)).toEqual({ removed: 1 });
    expect(fs.readFileSync(path.join(odd, "logs"), "utf8")).toBe("not a folder\n");
  });

  it("never throws when a removal fails, and counts only what it removed", () => {
    delete process.env.UT_CONTENT_DIR;
    const root = tree([`logs/${OLD}.a.log`, `logs/${OLD}.b.log`, `drafts/${OLD}.json`]);
    const real = fs.unlinkSync;
    const spy = vi.spyOn(fs, "unlinkSync").mockImplementation((file) => {
      if (String(file).endsWith(".a.log")) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
      return real(file);
    });
    expect(() => pruneRunFiles(root, TODAY)).not.toThrow();
    spy.mockRestore();
    expect(exists(root, `logs/${OLD}.a.log`)).toBe(true);
    expect(exists(root, `logs/${OLD}.b.log`)).toBe(false);
    expect(exists(root, `drafts/${OLD}.json`)).toBe(false);
    // The next run tries again and removes the one left.
    expect(pruneRunFiles(root, TODAY)).toEqual({ removed: 1 });
  });

  it("removes a dated folder with everything in it, counting it once", () => {
    delete process.env.UT_CONTENT_DIR;
    const root = tree([`drafts/${OLD}/a.json`, `drafts/${OLD}/deep/b.json`, `drafts/${OLD}/deep/er/c.json`]);
    expect(pruneRunFiles(root, TODAY)).toEqual({ removed: 1 });
    expect(fs.readdirSync(path.join(root, "drafts"))).toEqual([]);
  });

  describe("the content folder is never touched, wherever UT_CONTENT_DIR points (§9.8, the dry runs' tree lives under logs/)", () => {
    it("leaves a dated entry that is the content folder", () => {
      const root = tree([`logs/${OLD}.content/briefs/${OLD}.json`, `logs/${OLD}.other.log`]);
      process.env.UT_CONTENT_DIR = `logs/${OLD}.content`;
      expect(pruneRunFiles(root, TODAY)).toEqual({ removed: 1 });
      expect(exists(root, `logs/${OLD}.content/briefs/${OLD}.json`)).toBe(true);
      expect(exists(root, `logs/${OLD}.other.log`)).toBe(false);
    });

    it("leaves a dated entry that holds the content folder", () => {
      const root = tree([`logs/dry-run/${OLD}/content/briefs/${OLD}.json`, `logs/dry-run/${OLD}/summary.md`, `logs/dry-run/${EDGE}/summary.md`]);
      process.env.UT_CONTENT_DIR = `logs/dry-run/${OLD}/content`;
      expect(pruneRunFiles(root, TODAY)).toEqual({ removed: 0 });
      expect(exists(root, `logs/dry-run/${OLD}/content/briefs/${OLD}.json`)).toBe(true);
      expect(exists(root, `logs/dry-run/${OLD}/summary.md`)).toBe(true);
    });

    it("leaves a dated entry inside the content folder, and everything when the content folder is the root or holds the pruned folders", () => {
      const root = tree([`packs/${OLD}.json`, `logs/${OLD}.a.log`, `drafts/${OLD}.json`]);
      process.env.UT_CONTENT_DIR = "packs";
      expect(pruneRunFiles(root, TODAY)).toEqual({ removed: 2 });
      expect(exists(root, `packs/${OLD}.json`)).toBe(true);
      process.env.UT_CONTENT_DIR = ".";
      const root2 = tree([`packs/${OLD}.json`, `logs/${OLD}.a.log`]);
      expect(pruneRunFiles(root2, TODAY)).toEqual({ removed: 0 });
      expect(exists(root2, `packs/${OLD}.json`)).toBe(true);
      expect(exists(root2, `logs/${OLD}.a.log`)).toBe(true);
    });

    it("is not fooled by a sibling folder whose name starts like the content folder's", () => {
      const root = tree([`logs/${OLD}.content-extra/x.json`, `logs/${OLD}.content/y.json`]);
      process.env.UT_CONTENT_DIR = `logs/${OLD}.content`;
      expect(pruneRunFiles(root, TODAY)).toEqual({ removed: 1 });
      expect(exists(root, `logs/${OLD}.content-extra`)).toBe(false);
      expect(exists(root, `logs/${OLD}.content/y.json`)).toBe(true);
    });

    it("reads a content folder whose name starts with two dots as a name, not as the parent folder", () => {
      // The dated entry holds `..keep`: the relative path from the entry to it is "..keep", which is inside, not above.
      const root = tree([`logs/${OLD}.x/..keep/briefs/a.json`, `logs/${OLD}.y/z.json`]);
      process.env.UT_CONTENT_DIR = `logs/${OLD}.x/..keep`;
      expect(pruneRunFiles(root, TODAY)).toEqual({ removed: 1 });
      expect(exists(root, `logs/${OLD}.x/..keep/briefs/a.json`)).toBe(true);
      expect(exists(root, `logs/${OLD}.y`)).toBe(false);
    });

    it("prunes as usual when the content folder is elsewhere (the default `content/`, a fixtures folder or an absolute path)", () => {
      for (const dir of [undefined, "fixtures/site-content", path.join(os.tmpdir(), "ut-prune-elsewhere")]) {
        const root = tree([`logs/${OLD}.a.log`, `content/briefs/${OLD}.json`]);
        if (dir === undefined) delete process.env.UT_CONTENT_DIR;
        else process.env.UT_CONTENT_DIR = dir;
        expect(pruneRunFiles(root, TODAY), String(dir)).toEqual({ removed: 1 });
        expect(exists(root, `content/briefs/${OLD}.json`)).toBe(true);
      }
    });
  });
});

describe("dateInName and pruneDirs", () => {
  it("reads the date a name starts with, followed by a dot or nothing, and only a real date", () => {
    expect(dateInName("2026-10-14.agent-1.jsonl")).toBe("2026-10-14");
    expect(dateInName("2026-10-14")).toBe("2026-10-14");
    expect(dateInName("2026-10-14.")).toBe("2026-10-14");
    for (const n of ["2026-10-14-03", "2026-10-14_x", "x2026-10-14.json", "2026-02-29.json", "2026-13-01.json", "runs.jsonl", ".lock", "tree", "",
      "26-10-14.json", "2026-1-4.json", " 2026-10-14.json"]) {
      expect(dateInName(n), JSON.stringify(n)).toBeNull();
    }
  });

  it("lists the folders it reads: logs, the dry-run copies, the recompute folders, the agent check's, drafts and packs", () => {
    expect(pruneDirs("/r", TODAY)).toEqual(["/r/logs", "/r/logs/dry-run", "/r/logs/recompute", "/r/logs/agent-check", "/r/drafts", "/r/packs"]);
    // The date it is asked for does not change the folders, and a malformed one throws (pruneRunFiles guards it first).
    expect(pruneDirs("/r", "2026-12-01")).toEqual(pruneDirs("/r", TODAY));
    expect(() => pruneDirs("/r", "nope")).toThrow();
    // Neither the review folder, the cache nor the content folder is among them.
    for (const d of pruneDirs("/r", TODAY)) expect(d).not.toMatch(/needs-review|cache|content/);
  });
});

describe("pruneCache", () => {
  const NOW = Date.parse("2026-12-04T03:20:00+08:00");
  const DAY_MS = 86_400_000;
  /** Sets a file's modification time to `days` days before NOW (fractions allowed). */
  const age = (root: string, rel: string, days: number) => {
    const t = new Date(NOW - days * DAY_MS);
    fs.utimesSync(path.join(root, rel), t, t);
  };

  it("removes cache bodies and snapshots older than 60 days by modification time, never the index, answers, staged files, records or logs", () => {
    const gone = [
      "cache/feeds/journal-nature.xml", "cache/feeds/old-feed.json", "cache/feeds/lab-deepmind.xml", "cache/snapshots/0f3a9c.json",
      "cache/feeds/arxiv/arxiv-math-2026-10-01.xml", "cache/check/feeds/journal-science.xml", "cache/check/feeds/arxiv/arxiv-physics-2026-10-01.xml",
    ];
    const keptOld = [
      // Rewritten by each collect, whatever its age.
      "cache/feeds/index.json", "cache/check/feeds/index.json",
      // The Pace's OpenAlex answers: never pruned, since `metrics --recompute` and the backfill read them (§5.4, §9.8).
      "cache/openalex/ab12cd34ef56.json", "cache/openalex/0000000000000000.json", "cache/check/openalex/ab12cd34ef56.json",
      // Staged files, the rung watch's file, the review folder, logs and content: not cache bodies.
      "cache/staged/2026-10-01/metrics.json", "cache/staged/backfill/state/weeks.json", "cache/rung-watch.json",
      "logs/dry-run/tree/content/briefs/2026-10-01.json", "needs-review/2026-10-01/draft.json", "logs/notes.txt", "content/briefs/2026-10-01.json",
      // A subfolder inside a body folder is never entered.
      "cache/feeds/sub/old.xml", "cache/snapshots/sub/old.json",
    ];
    const fresh = ["cache/feeds/journal-fresh.xml", "cache/snapshots/edge.json", "cache/feeds/arxiv/arxiv-math-2026-12-03.xml", "cache/check/feeds/fresh.xml"];
    const root = tree([...gone, ...keptOld, ...fresh]);
    for (const rel of [...gone, ...keptOld]) age(root, rel, 61);
    age(root, "cache/snapshots/edge.json", 59.9);
    const r = pruneCache(root, NOW);
    expect(r.removed).toBe(gone.length);
    for (const rel of gone) expect(exists(root, rel), rel).toBe(false);
    for (const rel of [...keptOld, ...fresh]) expect(exists(root, rel), rel).toBe(true);
    expect(pruneCache(root, NOW)).toEqual({ removed: 0 });
    // The edge file goes once it passes 60 days.
    expect(pruneCache(root, NOW + 0.2 * DAY_MS)).toEqual({ removed: 1 });
    expect(exists(root, "cache/snapshots/edge.json")).toBe(false);
  });

  it("a 61-day-old OpenAlex answer stays, however many there are (SPEC §9.8's named check)", () => {
    const answers = Array.from({ length: 5 }, (_, i) => `cache/openalex/answer-${i}.json`);
    const root = tree([...answers, "cache/feeds/old.xml"]);
    for (const rel of [...answers, "cache/feeds/old.xml"]) age(root, rel, 61);
    for (const rel of answers) age(root, rel, 400);
    expect(pruneCache(root, NOW)).toEqual({ removed: 1 });
    expect(fs.readdirSync(path.join(root, "cache", "openalex")).sort()).toEqual(answers.map((a) => path.basename(a)));
  });

  it("goes by the file's time, not its name: a file exactly 60 days old stays and one a second older goes", () => {
    const root = tree(["cache/feeds/2026-01-01.xml", "cache/feeds/exact.xml", "cache/feeds/over.xml", "cache/snapshots/new.json"]);
    age(root, "cache/feeds/2026-01-01.xml", 1);   // an old-looking name, a fresh file: kept
    age(root, "cache/feeds/exact.xml", 60);
    age(root, "cache/feeds/over.xml", 60 + 1 / 86_400);
    age(root, "cache/snapshots/new.json", 10);
    expect(pruneCache(root, NOW)).toEqual({ removed: 1 });
    expect(fs.readdirSync(path.join(root, "cache", "feeds")).sort()).toEqual(["2026-01-01.xml", "exact.xml"]);
  });

  it("removes a symlink as a link, never following it, and takes a keepDays, a bad clock and a missing cache", () => {
    const root = tree(["cache/feeds/2026-01-01.xml", "cache/snapshots/new.json", "outside/keep.txt"]);
    age(root, "cache/feeds/2026-01-01.xml", 1);
    age(root, "cache/snapshots/new.json", 10);
    fs.symlinkSync(path.join(root, "outside", "keep.txt"), path.join(root, "cache", "snapshots", "link.json"));
    fs.lutimesSync(path.join(root, "cache", "snapshots", "link.json"), new Date(NOW - 90 * DAY_MS), new Date(NOW - 90 * DAY_MS));
    expect(pruneCache(root, NOW, Number.NaN)).toEqual({ removed: 1 });
    expect(fs.readFileSync(path.join(root, "outside", "keep.txt"), "utf8")).toBe("x\n");
    expect(pruneCache(root, Number.NaN)).toEqual({ removed: 0 });
    expect(pruneCache(root, Number.POSITIVE_INFINITY)).toEqual({ removed: 0 });
    expect(pruneCache(root, NOW, 9)).toEqual({ removed: 1 });
    expect(fs.readdirSync(path.join(root, "cache", "feeds"))).toEqual(["2026-01-01.xml"]);
    expect(fs.readdirSync(path.join(root, "cache", "snapshots"))).toEqual([]);
    expect(pruneCache(root, NOW, -3)).toEqual({ removed: 0 });   // below zero: the default 60 days
    expect(pruneCache(tree([]), NOW)).toEqual({ removed: 0 });
    expect(pruneCache(path.join(os.tmpdir(), "ut-prune-missing-root"), NOW)).toEqual({ removed: 0 });
  });

  it("a keepDays of 0 removes everything older than now, and a root that is not a path removes nothing and throws nothing", () => {
    const root = tree(["cache/feeds/old.xml", "cache/feeds/new.xml"]);
    age(root, "cache/feeds/old.xml", 1);
    age(root, "cache/feeds/new.xml", -1);   // a file dated a day after NOW is not older than now
    expect(pruneCache(root, NOW, 0)).toEqual({ removed: 1 });
    expect(fs.readdirSync(path.join(root, "cache", "feeds"))).toEqual(["new.xml"]);
    expect(() => pruneCache(null as never, NOW)).not.toThrow();
    expect(pruneCache(null as never, NOW)).toEqual({ removed: 0 });
    expect(pruneCache(undefined as never, NOW)).toEqual({ removed: 0 });
  });

  it("never throws when a removal fails, and counts only what it removed", () => {
    const root = tree(["cache/feeds/a.xml", "cache/feeds/b.xml"]);
    age(root, "cache/feeds/a.xml", 90);
    age(root, "cache/feeds/b.xml", 90);
    const real = fs.unlinkSync;
    vi.spyOn(fs, "unlinkSync").mockImplementation((file) => {
      if (String(file).endsWith("a.xml")) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
      return real(file);
    });
    expect(() => pruneCache(root, NOW)).not.toThrow();
    vi.restoreAllMocks();
    expect(fs.readdirSync(path.join(root, "cache", "feeds"))).toEqual(["a.xml"]);
  });

  it("reads exactly the folders lib/feeds/cache.ts's cacheBodyDirs() lists, `cache/feeds/arxiv` among them (§9.8)", () => {
    expect(cacheBodyDirs("/r")).toEqual([
      { dir: "/r/cache/feeds", keep: ["index.json"] },
      { dir: "/r/cache/feeds/arxiv", keep: [] },
      { dir: "/r/cache/snapshots", keep: [] },
      { dir: "/r/cache/check/feeds", keep: ["index.json"] },
      { dir: "/r/cache/check/feeds/arxiv", keep: [] },
    ]);
    // Whatever the list holds, an old file in each folder goes and the folder's kept names stay: pruneCache() reads the list, not its own.
    const dirs = cacheBodyDirs("/placeholder");
    const root = tree([]);
    const made = cacheBodyDirs(root);
    expect(made.map((d) => path.relative(root, d.dir))).toEqual(dirs.map((d) => path.relative("/placeholder", d.dir)));
    for (const { dir, keep } of made) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "old.bin"), "x\n");
      age(root, path.relative(root, path.join(dir, "old.bin")), 90);
      for (const k of keep) {
        fs.writeFileSync(path.join(dir, k), "x\n");
        age(root, path.relative(root, path.join(dir, k)), 90);
      }
    }
    expect(pruneCache(root, NOW)).toEqual({ removed: made.length });
    for (const { dir, keep } of made) {
      expect(fs.existsSync(path.join(dir, "old.bin")), dir).toBe(false);
      for (const k of keep) expect(fs.existsSync(path.join(dir, k)), `${dir}/${k}`).toBe(true);
    }
  });

  it("pruneRunFiles leaves the cache alone, and pruneCache the run files: each goes by its own rule", () => {
    delete process.env.UT_CONTENT_DIR;
    const root = tree([`logs/${OLD}.daily.log`, "cache/feeds/journal-nature.xml"]);
    age(root, `logs/${OLD}.daily.log`, 1);
    age(root, "cache/feeds/journal-nature.xml", 61);
    expect(pruneCache(root, NOW)).toEqual({ removed: 1 });
    expect(exists(root, `logs/${OLD}.daily.log`)).toBe(true);
    expect(pruneRunFiles(root, TODAY)).toEqual({ removed: 1 });
  });
});
