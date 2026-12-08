// The R1 additions to the three stored-record rules and the loader (SPEC §4.12): `classifyPath()` for issues/ and learn/, FILE_LAYOUT's id
// checks, XREF on the new records, LANG_PARITY on an issue, the loader's reading of issues and Learn pieces, and the archive. Each case
// has a passing and a failing counterpart.

import { describe, expect, it, vi } from "vitest";
import { loadContent, issuesNaming, weekdayBriefs } from "@/lib/content";
import { classifyPath, publishedRules } from "@/lib/rules/published";
import { buildPublishedInput, runRules } from "@/lib/rules/run";
import type { PublishedInput, StoredFile, ValidationIssue } from "@/lib/rules/types";
import {
  LEARN_ID, LIGHT, PROTEIN, SATURDAY, addBrief, addLearn, addWeek, clone, config, contentOf, dayFileOf, issueOf, l, learnOf, lz, removeTempDirs,
  storedWorld, worldDir, worldFiles, writeJson, type StoredWorld,
} from "./helpers/stored-world";

vi.setConfig({ testTimeout: 30_000 });

function folderInput(world: StoredWorld): PublishedInput {
  const input = buildPublishedInput(null, contentOf(world), { config: config(), date: SATURDAY });
  const files: StoredFile[] = worldFiles(world).map(([path]) => ({
    path, regular: true, parsed: true, id: /^(?:findings|issues|learn)\//.test(path) ? path.slice(path.indexOf("/") + 1, -".json".length) : null,
  }));
  return { ...input, published: { ...input.published, folder: { files, briefs: world.briefs, issues: world.issues, learn: world.learn, archive: world.archive, hiddenTerms: new Set() } } };
}
const run = (world: StoredWorld, code: string): ValidationIssue[] => runRules(folderInput(world), publishedRules.filter((r) => r.codes[0] === code));
const week = (): StoredWorld => addWeek(storedWorld());

describe("classifyPath() on issues/ and learn/", () => {
  it("knows a weekly issue by its Saturday date, a special issue by its id and a Learn piece by its id", () => {
    expect(classifyPath("issues/2026-12-05.json")).toEqual({ kind: "issue", key: "2026-12-05" });
    expect(classifyPath("issues/2026-so-far.json")).toEqual({ kind: "issue", key: "2026-so-far" });
    expect(classifyPath("learn/what-is-a-preprint.json")).toEqual({ kind: "learn", key: "what-is-a-preprint" });
  });
  it("refuses a misnamed issue, a nested file, a wrong extension and an over-long Learn id", () => {
    for (const rel of ["issues/latest.json", "issues/2026-13-45.json", "issues/x/2026-12-05.json", "issues/2026-12-05.txt", "issues/.json", "issues/", "learn/Upper.json", "learn/a/b.json", "learn/x.json.bak", `learn/${"a".repeat(61)}.json`]) {
      expect(classifyPath(rel), rel).toBeNull();
    }
  });
});

describe("FILE_LAYOUT on issues and Learn pieces", () => {
  it("passes the world's week", () => {
    expect(run(week(), "FILE_LAYOUT")).toEqual([]);
  });
  it("fails an issue file whose id is not its name, and a Learn file whose id is not its name", () => {
    const input = folderInput(week());
    const files = input.published.folder!.files as StoredFile[];
    const issueFile = files.find((f) => f.path === `issues/${SATURDAY}.json`)! as { id: string | null };
    const learnFile = files.find((f) => f.path === `learn/${LEARN_ID}.json`)! as { id: string | null };
    const layout = (): string[] => runRules(input, publishedRules.filter((r) => r.codes[0] === "FILE_LAYOUT")).map((i) => i.path);
    expect(layout()).toEqual([]);
    issueFile.id = "2026-12-12";
    expect(layout()).toEqual([`issues/${SATURDAY}.json: id`]);
    issueFile.id = SATURDAY;
    learnFile.id = "another-piece";
    expect(layout()).toEqual([`learn/${LEARN_ID}.json: id`]);
  });
});

describe("XREF on the new records", () => {
  it("passes the world's week", () => {
    expect(run(week(), "XREF")).toEqual([]);
  });
  it("fails a development whose finding no file holds, and an issue whose Learn piece is missing", () => {
    const world = week();
    world.issues[0]!.developments[0]!.finding_id = "bio-2026-0777";
    expect(run(world, "XREF").some((i) => i.path === `issues/${SATURDAY}.json: developments[0].finding_id`)).toBe(true);
    const bare = week();
    bare.learn = [];
    bare.archive = { ...bare.archive!, learn: [] } as typeof bare.archive;
    expect(run(bare, "XREF").some((i) => i.path === `issues/${SATURDAY}.json: learn`)).toBe(true);
  });
  it("fails a weekly issue with no brief or day file of its own date", () => {
    const world = week();
    world.briefs = world.briefs.filter((b) => b.date !== SATURDAY);
    expect(run(world, "XREF").some((i) => i.path === `issues/${SATURDAY}.json: date`)).toBe(true);
  });
  it("fails a development that no day of the window shows, and passes one a day file's rung_changes names", () => {
    const bare = (): StoredWorld => {
      const world = week();
      world.briefs = world.briefs.filter((b) => b.date === SATURDAY);
      return world;
    };
    const unshown = `issues/${SATURDAY}.json: developments[0].finding_id`;
    expect(run(bare(), "XREF").some((i) => i.path === unshown)).toBe(true);
    const named = bare();
    addBrief(named, dayFileOf("2026-11-17", { rung_changes: [{ finding_id: PROTEIN, from: "preprint", to: "checked", date: "2026-11-17", by: "script", route: "peer_review" }] }));
    expect(run(named, "XREF").some((i) => i.path === unshown)).toBe(false);
  });
  it("fails a Learn piece whose first_used is not its earliest issue's date", () => {
    const world = week();
    world.learn[0]!.first_used = "2026-11-14";
    expect(run(world, "XREF").some((i) => i.path === `learn/${LEARN_ID}.json: first_used`)).toBe(true);
  });
  it("waits for an issue file that did not parse before judging first_used (finding 11)", () => {
    const input = folderInput(week());
    const folder = input.published.folder!;
    const files = folder.files.map((f) => (f.path === `issues/${SATURDAY}.json` ? { ...f, parsed: false, id: null } : f));
    const gone = { ...input, published: { ...input.published, folder: { ...folder, files, issues: [] } } };
    const firstUsed = (i: PublishedInput): string[] => runRules(i, publishedRules.filter((r) => r.codes[0] === "XREF")).map((x) => x.path).filter((p) => p.endsWith(": first_used"));
    expect(firstUsed(gone)).toEqual([]);
    const parsedAway = { ...input, published: { ...input.published, folder: { ...folder, issues: [] } } };
    expect(firstUsed(parsedAway)).toEqual([`learn/${LEARN_ID}.json: first_used`]);
  });
  it("fails a Learn piece based on a finding that does not exist", () => {
    const world = week();
    addLearn(world, learnOf({ id: "a-result", kind: "discovery", title: l("A result"), based_on: ["bio-2026-0888"], first_used: null }));
    expect(run(world, "XREF").some((i) => i.path === "learn/a-result.json: based_on[0]")).toBe(true);
  });
  it("fails a brief of an old format dated after the earliest day file, and passes one before it", () => {
    const world = week();
    addBrief(world, dayFileOf("2026-11-17"));
    const out = run(world, "XREF").filter((i) => i.path.endsWith(": format"));
    expect(out.length).toBeGreaterThan(0);
    const later = storedWorld();
    addBrief(later, dayFileOf("2026-11-25"));
    expect(run(later, "XREF").filter((i) => i.path.endsWith(": format"))).toEqual([]);
  });
  it("fails an archive that leaves out an issue or a Learn piece, and one that lists a missing one", () => {
    const world = week();
    world.archive = { ...world.archive!, issues: [], learn: [] } as typeof world.archive;
    const out = run(world, "XREF").map((i) => i.path);
    expect(out).toContain("archive-index.json: issues");
    expect(out).toContain("archive-index.json: learn");
    const extra = week();
    extra.archive = { ...extra.archive!, issues: [...extra.archive!.issues, { ...extra.archive!.issues[0]!, id: "2026-12-12" }] } as typeof extra.archive;
    expect(run(extra, "XREF").some((i) => i.path.startsWith("archive-index.json: issues[") )).toBe(true);
  });
  it("fails an archive entry that disagrees with the stored issue or Learn piece, and passes the entries as publish writes them", () => {
    expect(run(week(), "XREF").filter((i) => i.path.startsWith("archive-index.json"))).toEqual([]);
    const at = (change: (w: StoredWorld) => void): string[] => {
      const w = week();
      change(w);
      return run(w, "XREF").map((i) => i.path).filter((p) => p.startsWith("archive-index.json"));
    };
    const edit = (w: StoredWorld, side: "issues" | "learn", over: Record<string, unknown>): void => {
      w.archive = { ...w.archive!, [side]: [{ ...w.archive![side][0]!, ...over }] } as typeof w.archive;
    };
    expect(at((w) => edit(w, "issues", { development_count: 5 }))).toEqual(["archive-index.json: issues[0].development_count"]);
    expect(at((w) => edit(w, "issues", { corrected: true }))).toEqual(["archive-index.json: issues[0].corrected"]);
    expect(at((w) => edit(w, "issues", { published_at: "2026-11-21T09:00:00+08:00" }))).toEqual(["archive-index.json: issues[0].published_at"]);
    expect(at((w) => edit(w, "learn", { first_used: null }))).toEqual(["archive-index.json: learn[0].first_used"]);
    expect(at((w) => edit(w, "learn", { corrected: true }))).toEqual(["archive-index.json: learn[0].corrected"]);
    expect(at((w) => edit(w, "learn", { kind: "discovery" }))).toEqual(["archive-index.json: learn[0].kind"]);
  });
});

describe("LANG_PARITY on an issue", () => {
  it("passes an English-only issue and a bilingual one with every string in both languages", () => {
    expect(run(week(), "LANG_PARITY")).toEqual([]);
    const world = week();
    const issue = world.issues[0]!;
    issue.languages = { en: true, zh: true };
    issue.week = lz("A quiet week.", "平靜的一週。");
    for (const d of issue.developments) d.text = lz(d.text.en, "一段中文。");
    issue.trend.text = lz(issue.trend.text.en, "趨勢。");
    expect(run(world, "LANG_PARITY").filter((i) => i.path.startsWith(`issues/${SATURDAY}.json`))).toEqual([]);
  });
  it("fails a bilingual issue with a string that has no Chinese", () => {
    const world = week();
    world.issues[0]!.languages = { en: true, zh: true };
    const out = run(world, "LANG_PARITY").filter((i) => i.path.startsWith(`issues/${SATURDAY}.json`));
    expect(out.length).toBeGreaterThan(0);
  });
  it("gives a Learn piece no parity check before the Chinese pass", () => {
    const world = week();
    world.learn[0]!.title = l("What is a preprint");
    expect(run(world, "LANG_PARITY").filter((i) => i.path.startsWith("learn/"))).toEqual([]);
  });
});

describe("the loader reads issues and Learn pieces", () => {
  it("loads the week's issue and piece, and names the issues that name a finding", () => {
    const dir = worldDir(week(), "loader-week");
    const content = loadContent(dir, { fresh: true });
    expect(content.issues.map((i) => i.id)).toEqual([SATURDAY]);
    expect(content.learn.map((p) => p.id)).toEqual([LEARN_ID]);
    expect(issuesNaming(content, PROTEIN).map((i) => i.id)).toEqual([SATURDAY]);
    expect(issuesNaming(content, "math-2026-0002")).toEqual([]);
    removeTempDirs();
  });
  it("lists the weekday briefs apart from the day files", () => {
    const world = week();
    addBrief(world, dayFileOf("2026-11-25"));
    const content = loadContent(worldDir(world, "loader-days"), { fresh: true });
    expect(content.briefs.some((b) => (b.format as string) === "day")).toBe(true);
    expect(weekdayBriefs(content).every((b) => (b.format as string) !== "day")).toBe(true);
    expect(weekdayBriefs(content).length).toBe(content.briefs.length - 1);
    removeTempDirs();
  });
  it("skips an issue that fails its file's checks, keeping the rest", () => {
    const world = week();
    const dir = worldDir(world, "loader-bad");
    const bad = clone(world.issues[0]!) as Record<string, unknown>;
    bad.week = 3;
    writeJson(dir, `issues/${SATURDAY}.json`, bad);
    const content = loadContent(dir, { fresh: true });
    expect(content.issues).toEqual([]);
    expect(content.learn.map((p) => p.id)).toEqual([LEARN_ID]);
    expect(content.skipped.some((s) => s.file === `issues/${SATURDAY}.json`)).toBe(true);
    removeTempDirs();
  });
  it("an empty folder holds no issue and no piece", () => {
    const content = loadContent(worldDir({ ...storedWorld(), issues: [], learn: [] }, "loader-none"), { fresh: true });
    expect(content.issues).toEqual([]);
    expect(content.learn).toEqual([]);
    removeTempDirs();
  });
});

void issueOf; void LIGHT;
