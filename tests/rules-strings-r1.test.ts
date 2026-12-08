// The string inventory's R1 additions (SPEC §12.3): the day file, the issue and the Learn piece as stored records, and the
// Saturday draft's two records. As in rules-strings.test.ts, the records are made from the schemas themselves (every key filled,
// every list two long, every string different), so a key added to a schema without a table row fails here, as does a row that
// names no key.

import { describe, expect, it } from "vitest";
import { byCodeUnit } from "@/lib/ids";
import { DayFileBase } from "@/lib/schema/brief";
import { DraftDay } from "@/lib/schema/draft";
import { DraftIssue } from "@/lib/schema/draft-issue";
import { IssueBase, type Issue } from "@/lib/schema/issue";
import { LearnPieceBase, type LearnPiece } from "@/lib/schema/learn";
import {
  ISSUE_PAGE_FIELDS, PATH_TABLES, dayDraftInventory, draftIssueInventory, files, hypeStrings, issuePageProse, learnTextField, modelProse,
  publishedInventory, readingStrings, targetOfCorrection, type Inventory, type StringEntry,
} from "@/lib/rules/strings";
import type { BeingPublished } from "@/lib/rules/types";
import { make, type Segment } from "./helpers/schema-synth";

const generic = (segments: readonly Segment[]): string => segments.map((s) => (typeof s === "number" ? "*" : s)).join(".");
const rows = (table: ReadonlyMap<string, unknown>): string[] => [...table.keys()].sort(byCodeUnit);
const keysOf = (m: { leaves: { segments: Segment[] }[] }, skip: (g: string) => boolean = () => false): string[] =>
  [...new Set(m.leaves.map((l) => generic(l.segments)))].filter((g) => !skip(g)).sort(byCodeUnit);

const dayM = make<any>(DayFileBase);
const issueM = make<Issue>(IssueBase);
const learnM = make<LearnPiece>(LearnPieceBase);
const draftDayM = make<any>(DraftDay);
const draftIssueA = make<any>(DraftIssue, 0);
const draftIssueB = make<any>(DraftIssue, 1);

const NOBODY: BeingPublished = {
  brief: false, findings: new Set(), parts: new Map(), terms: new Set(), corrections: new Set(), reports: new Set(), issues: new Set(), learn: new Set(),
};
const entryAt = (inv: Inventory, path: string): StringEntry => {
  const hit = inv.entries.find((e) => e.path === path);
  if (hit === undefined) throw new Error(`No entry at ${path}. Entries: ${inv.entries.map((e) => e.path).join(" | ")}`);
  return hit;
};
const stored = (over: { issues?: Issue[]; learn?: LearnPiece[]; brief?: any; being?: Partial<BeingPublished> } = {}): Inventory =>
  publishedInventory({
    brief: over.brief ?? null, findings: [], terms: [], corrections: [], reports: [], issues: over.issues, learn: over.learn,
    being: { ...NOBODY, ...over.being },
  });

describe("the path tables of the new records", () => {
  it("have a row for each key of each schema and no row for any other", () => {
    // a new finding's keys have the new-finding table, and a correction's `after` takes the kind of the path it names
    const skipDraft = (g: string): boolean => g.startsWith("new_findings.") || g === "corrections.*.after";
    const diff = (table: ReadonlyMap<string, unknown>, m: { leaves: { segments: Segment[] }[] }, skip?: (g: string) => boolean) => {
      const have = new Set(rows(table));
      const want = new Set(keysOf(m, skip));
      return { rowsWithNoKey: [...have].filter((k) => !want.has(k)), keysWithNoRow: [...want].filter((k) => !have.has(k)) };
    };
    const none = { rowsWithNoKey: [], keysWithNoRow: [] };
    expect(diff(PATH_TABLES.day, dayM)).toEqual(none);
    expect(diff(PATH_TABLES.issue, issueM)).toEqual(none);
    expect(diff(PATH_TABLES.learn, learnM)).toEqual(none);
    expect(diff(PATH_TABLES.draft_day, draftDayM, skipDraft)).toEqual(none);
  });

  it("have a row for each key of the Saturday draft, whichever form its Learn piece takes", () => {
    const all = [...draftIssueA.leaves, ...draftIssueB.leaves];
    const learnNew = all.filter((l) => l.segments[0] === "learn" && l.segments[1] === "new").map((l) => generic(l.segments.slice(2)));
    const issueSide = all.filter((l) => !(l.segments[0] === "learn" && l.segments[1] === "new")).map((l) => generic(l.segments));
    // the issue table reads the learn key as one value; the new piece's keys have their own table
    expect([...new Set(issueSide.filter((g) => !g.startsWith("learn.")))].sort(byCodeUnit)).toEqual(rows(PATH_TABLES.draft_issue).filter((g) => !g.startsWith("learn")));
    const learnKeys = [...new Set(learnNew)].sort(byCodeUnit);
    for (const key of learnKeys) expect(PATH_TABLES.draft_learn.has(key) || [...PATH_TABLES.draft_learn.keys()].some((k) => key.startsWith(k.replace(/\*.*/, ""))), key).toBe(true);
  });
});

describe("a stored issue and Learn piece", () => {
  const issue = issueM.value;
  const piece = learnM.value;

  it("have every string classified, the week and the developments as model prose and the trend note and each didnt_hold entry beside them", () => {
    const inv = stored({ issues: [issue], learn: [piece], being: { issues: new Set([issue.id]), learn: new Set([piece.id]) } });
    expect(inv.unclassified).toEqual([]);
    const file = files.issue(issue.id);
    expect(entryAt(inv, `${file}: week.en`)).toMatchObject({ kind: "prose", field: "issue_week", publishing: true, record: { type: "issue", id: issue.id }, filedOn: issue.date });
    expect(entryAt(inv, `${file}: developments[0].text.en`)).toMatchObject({ kind: "prose", field: "development", about: issue.developments[0]!.finding_id });
    expect(entryAt(inv, `${file}: trend.text.en`)).toMatchObject({ kind: "prose", field: "trend_note" });
    expect(entryAt(inv, `${file}: didnt_hold[1].text.en`)).toMatchObject({ kind: "prose", field: "didnt_hold", about: issue.didnt_hold[1]!.finding_id });
    expect(entryAt(inv, `${file}: status_note.en`)).toMatchObject({ kind: "text", field: "status_note" });
    const lfile = files.learn(piece.id);
    expect(entryAt(inv, `${lfile}: title.en`)).toMatchObject({ kind: "prose", field: "learn_title", record: { type: "learn", id: piece.id } });
    expect(entryAt(inv, `${lfile}: sources[0].url`)).toMatchObject({ kind: "url", urlKind: "source" });
    expect(entryAt(inv, `${lfile}: sources[0].publisher`)).toMatchObject({ kind: "name", nameKind: "publisher" });
  });

  it("read a Learn piece's text by its kind: 400 to 500 words for a discovery, 200 to 300 for a concept", () => {
    expect(learnTextField("discovery")).toBe("discovery_text");
    expect(learnTextField("concept")).toBe("concept_text");
    const concept: LearnPiece = { ...piece, kind: "concept" };
    const inv = stored({ learn: [piece, concept].map((p, i) => ({ ...p, id: `piece-${i}` })) });
    expect(entryAt(inv, `${files.learn("piece-0")}: text.en`).field).toBe("discovery_text");
    expect(entryAt(inv, `${files.learn("piece-1")}: text.en`).field).toBe("concept_text");
  });

  it("are being published only where the run says so", () => {
    const none = stored({ issues: [issue], learn: [piece] });
    expect(none.entries.some((e) => e.publishing)).toBe(false);
    const only = stored({ issues: [issue], learn: [piece], being: { issues: new Set([issue.id]) } });
    expect(only.entries.filter((e) => e.publishing).every((e) => e.record.type === "issue")).toBe(true);
    expect(only.entries.some((e) => e.publishing)).toBe(true);
  });

  it("feeds the selectors: the week, developments and Learn text are read for reading level, and an issue page total adds up the page's four fields", () => {
    const inv = stored({ issues: [issue], learn: [piece] });
    const fields = new Set(readingStrings(inv).map((e) => e.field));
    expect(fields.has("issue_week") && fields.has("development") && fields.has("discovery_text")).toBe(true);
    expect(fields.has("trend_note") || fields.has("didnt_hold") || fields.has("learn_title")).toBe(false);
    const page = issuePageProse(inv, issue.id);
    expect(new Set(page.map((e) => e.field))).toEqual(new Set(ISSUE_PAGE_FIELDS));
    expect(page.every((e) => e.lang === "en" && e.record.id === issue.id)).toBe(true);
    expect(issuePageProse(inv, "another-issue")).toEqual([]);
    // the page total never holds a Learn piece's text or the status note
    expect(page.some((e) => e.record.type === "learn" || e.field === "status_note")).toBe(false);
    expect(modelProse(inv).some((e) => e.field === "learn_title")).toBe(true);
    expect(hypeStrings(inv).some((e) => e.record.type === "issue")).toBe(true);
  });
});

describe("a stored day file", () => {
  it("is classified as a brief record with its own table, and the weekday brief's reads of a day file stay out of it", () => {
    const day = dayM.value;
    const inv = stored({ brief: day, being: { brief: true } });
    expect(inv.unclassified).toEqual([]);
    expect(inv.entries.length).toBeGreaterThan(0);
    expect(inv.entries.every((e) => e.record.type === "brief" && e.record.id === day.date && e.publishing)).toBe(true);
    expect(inv.entries.some((e) => e.kind === "prose" && e.field === "day_note")).toBe(false);
    for (const e of inv.entries) expect(e.path.startsWith(`${files.brief(day.date)}: `)).toBe(true);
  });
});

describe("the Saturday draft and the day draft", () => {
  it("classify every string of a day draft with nothing left over", () => {
    const inv = dayDraftInventory(draftDayM.value);
    expect(inv.unclassified).toEqual([]);
    expect(inv.entries.length).toBeGreaterThan(0);
    expect(inv.entries.every((e) => e.publishing)).toBe(true);
  });

  it("classify the issue draft's week, developments, trend and didnt_hold as issue prose, and a new Learn piece by its kind", () => {
    const inv = draftIssueInventory(draftIssueA.value);
    expect(inv.unclassified).toEqual([]);
    expect(entryAt(inv, "week")).toMatchObject({ kind: "prose", field: "issue_week", lang: "en", record: { type: "issue" } });
    expect(entryAt(inv, "developments[0].text")).toMatchObject({ field: "development", about: draftIssueA.value.developments[0].finding_id });
    expect(entryAt(inv, "trend.text").field).toBe("trend_note");
    expect(entryAt(inv, "didnt_hold[0].text").field).toBe("didnt_hold");
    expect(entryAt(inv, "learn.new.title")).toMatchObject({ field: "learn_title", record: { type: "learn" } });
    expect(entryAt(inv, "learn.new.text").field).toBe("discovery_text");
    const concept = structuredClone(draftIssueA.value);
    concept.learn.new.kind = "concept";
    expect(entryAt(draftIssueInventory(concept), "learn.new.text").field).toBe("concept_text");
    // a stored piece named by id is one value and no Learn string
    const named = structuredClone(draftIssueB.value);
    named.learn = { id: "what-a-preprint-is", new: null };
    expect(draftIssueInventory(named).entries.some((e) => e.record.type === "learn")).toBe(false);
    expect(issuePageProse(inv).length).toBeGreaterThan(0);
  });
});

describe("the target of a correction", () => {
  const none = { finding_id: null, edition_date: null, term_id: null, issue_id: null, learn_id: null };
  it.each([
    ["finding", { finding_id: "bio-2026-0001" }],
    ["brief", { edition_date: "2026-12-12" }],
    ["term", { term_id: "enzyme" }],
    ["issue", { issue_id: "2026-12-12" }],
    ["learn", { learn_id: "what-a-preprint-is" }],
  ] as const)("is the %s record when only its key is set", (kind, key) => {
    expect(targetOfCorrection({ ...none, ...key })).toBe(kind);
  });

  it("reads an older correction with no issue or Learn key as it always was", () => {
    expect(targetOfCorrection({ finding_id: "bio-2026-0001", edition_date: null, term_id: null })).toBe("finding");
  });
});
