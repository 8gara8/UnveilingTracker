// What `applyIssue()` writes, written into a copy of the busy sample, must leave a folder that `validateAll()` accepts (SPEC §8.7: publish checks the tree as it
// will stand after the commit). The folder rules ISSUE_SECTIONS, ISSUE_FIELD_CAP, ISSUE_ORDER, LEARN_BASIS and XREF's issue checks read the whole folder and so
// cannot run inside `applyIssue()`; this test runs them on what it returns, through a chain of forced replaces that drops, rewrites and restores records.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { applyIssue, type IssueChanges } from "@/lib/apply-issue";
import { jsonText } from "@/lib/json";
import { validateAll } from "@/lib/validate-stored";
import { DraftIssue, type DraftLearn } from "@/lib/schema/draft-issue";
import { GlossaryFile } from "@/lib/schema/glossary";
import { Issue } from "@/lib/schema/issue";
import { LearnPiece } from "@/lib/schema/learn";
import { ArchiveIndex } from "@/lib/schema/misc";
import { config } from "./helpers/stored-world";
import { applyWorldOfFolder } from "./helpers/issue-world";

const CONFIG = config();
const FIRST = "2026-10-24"; // an issue that first published its Learn piece, and that no correction names
const UNUSED = "sample-what-a-preprint-is-and-why-it-needs-checking"; // a stored concept card no issue has used
const FIRST_PIECE = "sample-how-an-ai-designed-a-protein-that-cuts-plastic";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ut-apply-issue-tree-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

function copyTree(src: string, dst: string): void {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, e.name);
    if (e.isDirectory()) copyTree(from, path.join(dst, e.name));
    else fs.copyFileSync(from, path.join(dst, e.name));
  }
}

/** `n` short plain sentences of ten words, in paragraphs of five: a concept card of about 10 n words. */
const TEXT_OF = (n: number): string =>
  Array.from({ length: n }, (_, i) => `Each small step of a careful proof is checked by hand today${i % 2 === 0 ? "" : " too"}.`)
    .reduce((out, line, i) => `${out}${i === 0 ? "" : i % 5 === 0 ? "\n\n" : " "}${line}`, "");

const NOTEBOOK = {
  title: "What a lab notebook is",
  terms: [{ new: true as const, term: "Lab notebook", definition: "A dated record of what was done and seen at the bench." }],
};
const BENCH_LOG = {
  title: "What a bench log is",
  terms: [{ new: true as const, term: "Bench log", definition: "A short running record kept beside an instrument." }],
};

const newPiece = (p: { title: string; terms: DraftLearn["terms"] }): DraftLearn => ({
  kind: "concept", title: p.title, text: TEXT_OF(20), based_on: [],
  sources: [{
    id: "l1", kind: "preprint", title: "A made-up preprint on notebooks", publisher: "arXiv", affiliation: null, url: "https://arxiv.org/abs/2610.88888",
    doi: null, published_at: "2026-10-12",
  }],
  terms: p.terms,
});

/** Writes what a publish would: the issue, the piece when written, each rewritten piece, the glossary when changed, the archive index, and deletes the dropped pieces. */
function write(dir: string, out: IssueChanges): void {
  fs.writeFileSync(path.join(dir, "issues", `${out.issue.id}.json`), jsonText(out.issue, Issue));
  if (out.learnWritten) fs.writeFileSync(path.join(dir, "learn", `${out.learn.id}.json`), jsonText(out.learn, LearnPiece));
  for (const p of out.learnRewritten) fs.writeFileSync(path.join(dir, "learn", `${p.id}.json`), jsonText(p, LearnPiece));
  for (const id of out.learnDropped) fs.rmSync(path.join(dir, "learn", `${id}.json`));
  if (out.glossary !== null) fs.writeFileSync(path.join(dir, "glossary.json"), jsonText(out.glossary, GlossaryFile));
  fs.writeFileSync(path.join(dir, "archive-index.json"), jsonText(out.archiveIndex, ArchiveIndex));
}

describe("the tree after applyIssue()", () => {
  it("passes validateAll() after each of a chain of forced replaces of one issue", () => {
    const dir = path.join(tmp, "content");
    copyTree("fixtures/site-content", dir);
    expect(validateAll(dir).errors).toEqual([]);

    /** Replaces issue FIRST with a draft that names `learn`, writes the result and judges the folder with FIRST being published. */
    const replace = (learn: { id: string | null; new: DraftLearn | null }): IssueChanges => {
      const world = applyWorldOfFolder(dir);
      const old = world.issues!.find((x) => x.id === FIRST)!;
      const draft = DraftIssue.parse({
        schema_version: 1, date: FIRST, generated_at: `${FIRST}T03:30:00+08:00`, week: old.week.en,
        developments: old.developments.map((d) => ({ finding_id: d.finding_id, text: d.text.en })),
        trend: { text: old.trend.text.en, chart: old.trend.chart }, learn,
        didnt_hold: old.didnt_hold.map((d) => ({ finding_id: d.finding_id, text: d.text.en })),
      });
      const out = applyIssue({
        date: FIRST, draft, context: { date: FIRST } as never, world, config: CONFIG, publishedAt: old.published_at, runId: old.provenance.run_id,
        codeCommit: old.provenance.code_commit, snapshots: {}, force: true,
      });
      write(dir, out);
      expect(validateAll(dir, { publishing: FIRST }).errors).toEqual([]);
      return out;
    };

    // 1. The stored piece the first issue published goes, and a new piece with a new term takes its place.
    const one = replace({ id: null, new: newPiece(NOTEBOOK) });
    expect(one.learnDropped).toEqual([FIRST_PIECE]);
    expect(one.learn.id).toBe("what-a-lab-notebook-is");
    expect(one.glossary!.terms.some((t) => t.id === "lab-notebook" && t.first_learn === "what-a-lab-notebook-is")).toBe(true);

    // 2. Another new piece: the first new piece goes with its term, and the second brings its own.
    const two = replace({ id: null, new: newPiece(BENCH_LOG) });
    expect(two.learnDropped).toEqual(["what-a-lab-notebook-is"]);
    expect(two.glossary!.terms.some((t) => t.id === "lab-notebook")).toBe(false);
    expect(two.glossary!.terms.some((t) => t.id === "bench-log")).toBe(true);

    // 3. A stored card nobody has used: it gains its first use, and the second new piece and its term go.
    const three = replace({ id: UNUSED, new: null });
    expect(three.learnDropped).toEqual(["what-a-bench-log-is"]);
    expect(three.learn.first_used).toBe(FIRST);
    expect(three.learnWritten).toBe(true);
    expect(three.glossary!.terms.some((t) => t.id === "bench-log")).toBe(false);

    // 4. The same card again: its use is rolled back and made again, so nothing is written or dropped for it, and the glossary is left alone.
    const four = replace({ id: UNUSED, new: null });
    expect([four.learnDropped, four.learnRewritten, four.learnWritten, four.glossary]).toEqual([[], [], false, null]);

    // 5. A new piece again: the card is given back its unused state (written again), the new piece and its term come in.
    const five = replace({ id: null, new: newPiece(NOTEBOOK) });
    expect(five.learnDropped).toEqual([]);
    expect(five.learnRewritten.map((p) => [p.id, p.first_used, p.updated])).toEqual([[UNUSED, null, "2026-10-20"]]);
    expect(five.glossary!.terms.some((t) => t.id === "lab-notebook")).toBe(true);

    // 6. The same new piece once more: it is dropped and written again with the same words, so the tree comes out as it was.
    const before = fs.readFileSync(path.join(dir, "learn", "what-a-lab-notebook-is.json"), "utf8");
    const six = replace({ id: null, new: newPiece(NOTEBOOK) });
    expect([six.learnDropped, six.learnWritten]).toEqual([[], false]);
    expect(fs.readFileSync(path.join(dir, "learn", "what-a-lab-notebook-is.json"), "utf8")).toBe(before);
  }, 120_000);
});
