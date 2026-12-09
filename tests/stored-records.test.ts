// The readers of the stored issues and Learn pieces (lib/stored-records.ts; SPEC §4.16 "Files, ids and the layout", "Duplicates on later mornings") and
// the validator's stored-records reader that dates a catch-up finding by its special issue (scripts/validate.ts `readStoredRecords()`).
//
// Built on a copy of the sample content with issue and Learn files written into it.
//
// New for this project.

import { afterEach, describe, expect, it } from "vitest";
import { dataCutoffFor, lastSunday } from "../lib/dates";
import {
  catchUpDates, isIssueFileId, isLearnFileId, readIssue, readIssues, readLearnPiece, readLearnPieces, unreadableRecords,
} from "../lib/stored-records";
import { Finding } from "../lib/schema/finding";
import { Issue } from "../lib/schema/issue";
import { LearnPiece } from "../lib/schema/learn";
import { InputError, readStoredRecords } from "../scripts/validate";
import { SampleCopy } from "./helpers/sample-copy";

let copies: SampleCopy[] = [];
const copyOf = (): SampleCopy => {
  const c = new SampleCopy();
  copies.push(c);
  return c;
};
afterEach(() => {
  for (const c of copies) c.dispose();
  copies = [];
});

const FINDING_ID = "phys-2026-0147";
const COMMIT = "c".repeat(40);
const sentences = (n: number): string => Array.from({ length: n }, () => "Each small step of a careful proof is checked by hand today.").join(" ");

function issueFor(c: SampleCopy, over: Record<string, unknown> = {}): Issue {
  const f = c.readParsed(`findings/${FINDING_ID}.json`, Finding);
  const weekly = over.format === "weekly";
  const date = String(over.date ?? "2026-10-10");
  return Issue.parse({
    schema_version: 1, id: "2026-spring", format: "special", date: "2026-10-10", covers: { from: "2026-03-01", to: "2026-05-31" },
    languages: { en: true, zh: false }, published_at: "2026-10-10T03:30:00+08:00", late: false,
    week: { en: "A look back at the spring.", zh: null },
    developments: [{
      finding_id: f.id, text: { en: "The result was posted in the spring. A journal later printed it.", zh: null }, field: f.field, significance: f.significance, rung: f.rung,
      route: null,
    }],
    ladder: [], waiting: [], waiting_total: 0,
    trend: { text: { en: "The share of AI-aided papers rose a little.", zh: null }, chart: null, metrics_file: `metrics/${date}.json` },
    learn: weekly ? "what-is-a-proof" : null, didnt_hold: [], disclosure: [], status_note: null,
    computed: { word_count: 30, zh_chars: null, development_count: 1 },
    provenance: { run_id: "20261010-031500", code_commit: COMMIT, data_cutoff: lastSunday(dataCutoffFor(date)) },
    ...over,
  });
}

function learnFor(c: SampleCopy, over: Record<string, unknown> = {}): LearnPiece {
  const src = c.readParsed(`findings/${FINDING_ID}.json`, Finding).sources[0]!;
  return LearnPiece.parse({
    schema_version: 1, id: "what-is-a-proof", kind: "concept", title: { en: "What is a proof", zh: null }, text: { en: sentences(22), zh: null },
    based_on: [], sources: [{ ...src, id: "l1", affiliation: null }], terms: [], disclosure: false, published: "2026-10-10", first_used: null, updated: "2026-10-10",
    ...over,
  });
}

describe("which ids can name an issue or a Learn file", () => {
  it("takes a Saturday's date or a special issue's id for an issue, and a kebab-case title for a Learn piece", () => {
    expect(isIssueFileId("2026-12-12")).toBe(true);
    expect(isIssueFileId("2026-so-far")).toBe(true);
    expect(isLearnFileId("what-is-a-proof")).toBe(true);
  });

  it("refuses a weekday's date, a path and an id of the other kind", () => {
    expect(isIssueFileId("2026-12-11")).toBe(false);
    expect(isIssueFileId("../2026-so-far")).toBe(false);
    expect(isIssueFileId("What_Is")).toBe(false);
    expect(isLearnFileId("What_Is")).toBe(false);
    expect(isLearnFileId("../x")).toBe(false);
    expect(isLearnFileId("a".repeat(61))).toBe(false);
  });
});

describe("readIssue(), readLearnPiece() and the lists", () => {
  it("reads an issue and a Learn piece the content folder holds, through their schemas", () => {
    const c = copyOf();
    const issue = issueFor(c);
    const piece = learnFor(c);
    c.write(`issues/${issue.id}.json`, issue, Issue);
    c.write(`learn/${piece.id}.json`, piece, LearnPiece);
    expect(readIssue(c.dir, issue.id)).toEqual(issue);
    expect(readLearnPiece(c.dir, piece.id)).toEqual(piece);
  });

  it("returns null for a missing file, a name that cannot be an id, a file that is not JSON, a schema break and a file that holds another id", () => {
    const c = copyOf();
    expect(readIssue(c.dir, "2026-spring")).toBeNull();
    expect(readLearnPiece(c.dir, "what-is-a-proof")).toBeNull();
    expect(readIssue(c.dir, "../briefs/x")).toBeNull();
    c.writeRaw("issues/2026-spring.json", "not json");
    expect(readIssue(c.dir, "2026-spring")).toBeNull();
    c.write("issues/2026-summer.json", { schema_version: 1 });
    expect(readIssue(c.dir, "2026-summer")).toBeNull();
    c.write("issues/2026-autumn.json", issueFor(c), Issue);
    expect(readIssue(c.dir, "2026-autumn")).toBeNull();
    c.write("learn/other-card.json", learnFor(c), LearnPiece);
    expect(readLearnPiece(c.dir, "other-card")).toBeNull();
  });

  it("lists the issues newest date first and then by id, the Learn pieces by id, and reports a file it leaves out", () => {
    const c = copyOf();
    const a = issueFor(c, { id: "2026-spring", date: "2026-10-10" });
    const b = issueFor(c, { id: "2026-summer", date: "2026-10-11" });
    const same = issueFor(c, { id: "2026-aaa", date: "2026-10-10" });
    for (const i of [a, b, same]) c.write(`issues/${i.id}.json`, i, Issue);
    c.writeRaw("issues/2026-broken.json", "{");
    c.write("learn/b-card.json", learnFor(c, { id: "b-card" }), LearnPiece);
    c.write("learn/a-card.json", learnFor(c, { id: "a-card" }), LearnPiece);
    const lines: string[] = [];
    expect(readIssues(c.dir, (l) => lines.push(l)).map((i) => i.id)).toEqual(["2026-summer", "2026-aaa", "2026-spring"]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("issues/2026-broken.json");
    expect(readLearnPieces(c.dir).map((p) => p.id)).toEqual(["a-card", "b-card"]);
  });

  it("lists nothing when the folders are missing", () => {
    const c = copyOf();
    expect(readIssues(c.dir)).toEqual([]);
    expect(readLearnPieces(c.dir)).toEqual([]);
    expect(unreadableRecords(c.dir)).toEqual([]);
  });

  it("names every file of issues/ and learn/ that cannot be read as its record, and no readable one", () => {
    const c = copyOf();
    c.write("issues/2026-spring.json", issueFor(c), Issue);
    c.writeRaw("issues/2026-broken.json", "{");
    c.write("learn/what-is-a-proof.json", learnFor(c), LearnPiece);
    c.writeRaw("learn/bad-card.json", "[]");
    c.writeRaw("learn/NotAnId.json", "[]");
    expect(unreadableRecords(c.dir)).toEqual(["issues/2026-broken.json", "learn/bad-card.json"]);
  });
});

describe("catchUpDates()", () => {
  const issue = (format: "weekly" | "special", date: string, ids: string[]) => ({
    format, date, developments: ids.map((finding_id) => ({ finding_id })),
  }) as unknown as Pick<Issue, "format" | "date" | "developments">;

  it("dates a finding by the special issue that lists it", () => {
    expect([...catchUpDates([issue("special", "2026-10-10", ["phys-2026-0147"])])]).toEqual([["phys-2026-0147", "2026-10-10"]]);
  });

  it("takes the earliest date when more than one special issue lists it", () => {
    const m = catchUpDates([issue("special", "2026-10-20", ["phys-2026-0147"]), issue("special", "2026-10-10", ["phys-2026-0147"])]);
    expect(m.get("phys-2026-0147")).toBe("2026-10-10");
  });

  it("leaves a weekly issue's findings out: a brief dates them", () => {
    expect(catchUpDates([issue("weekly", "2026-10-10", ["phys-2026-0147"])]).size).toBe(0);
  });
});

describe("readStoredRecords() and a catch-up finding", () => {
  const DATE = "2026-12-20";
  const ids = new Set<string>();

  /** The sample with the finding turned into a catch-up one (no brief shows it) and a special issue of `issueDate` listing it. */
  function catchUp(issueDate: string): SampleCopy {
    const c = copyOf();
    c.editJson(`findings/${FINDING_ID}.json`, (f: any) => { f.briefs = []; f.first_brief = null; f.catch_up = true; });
    c.write("issues/2026-spring.json", issueFor(c, { date: issueDate }), Issue);
    return c;
  }
  const found = (c: SampleCopy, date: string = DATE): string[] => (readStoredRecords(c.dir, { date, ids })?.findings ?? []).map((f) => f.id);

  it("counts it as recent when its special issue's date is within 90 days of the edition", () => {
    expect(found(catchUp("2026-10-10"))).toContain(FINDING_ID);
  });

  it("leaves it out when its special issue's date is more than 90 days before the edition", () => {
    expect(found(catchUp("2026-09-01"))).not.toContain(FINDING_ID);
  });

  it("leaves it out when its special issue is dated after the edition", () => {
    expect(found(catchUp("2026-12-25"))).not.toContain(FINDING_ID);
  });

  it("reads it whatever its age when the draft names it", () => {
    const c = catchUp("2026-09-01");
    expect((readStoredRecords(c.dir, { date: DATE, ids: new Set([FINDING_ID]) })?.findings ?? []).map((f) => f.id)).toContain(FINDING_ID);
  });

  it("leaves a finding without catch_up out when no brief of the window shows it, whatever an issue says", () => {
    const c = copyOf();
    c.write("issues/2026-spring.json", issueFor(c, { date: "2026-10-10" }), Issue);
    c.editJson(`findings/${FINDING_ID}.json`, (f: any) => { f.briefs = []; f.first_brief = null; });
    expect(found(c)).not.toContain(FINDING_ID);
  });

  it("stops the run with an InputError when an issue file cannot be read while a catch-up finding needs the issues", () => {
    const c = catchUp("2026-10-10");
    c.writeRaw("issues/2026-broken.json", "{");
    expect(() => readStoredRecords(c.dir, { date: DATE, ids })).toThrow(InputError);
  });

  it("does not read the issues at all when no finding is a catch-up one: a broken issue file stops nothing", () => {
    const c = copyOf();
    c.writeRaw("issues/2026-broken.json", "{");
    expect(() => readStoredRecords(c.dir, { date: "2026-10-14", ids })).not.toThrow();
  });
});
