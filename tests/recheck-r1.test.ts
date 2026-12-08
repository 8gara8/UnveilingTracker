// What R1 adds to scripts/recheck.ts (SPEC §12.2, §12.3): the safety flags and the link check read the stored issues and Learn pieces, a
// flag names its record by one of five targets, and the deletion of a hidden term takes the term out of each Learn piece too.
//
// Built on a copy of the sample content (tests/helpers/sample-copy.ts) with one issue file and one Learn file written into it.
//
// New for this project.

import { afterEach, describe, expect, it } from "vitest";
import { Finding } from "../lib/schema/finding";
import { Issue } from "../lib/schema/issue";
import { LearnPiece } from "../lib/schema/learn";
import { ArchiveIndex } from "../lib/schema/misc";
import { normalizeUrl } from "../lib/urls";
import { linkTargets, safetyFlags, withoutTerms, type TermWorld } from "../scripts/recheck";
import { BLOCKED_URL, SEQUENCE } from "./helpers/content-folder";
import { SampleCopy, sampleConfig } from "./helpers/sample-copy";

const config = sampleConfig();
const COMMIT = "b".repeat(40);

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
const ISSUE_ID = "2026-spring";
const LEARN_ID = "what-is-a-proof";
const sentences = (n: number): string => Array.from({ length: n }, () => "Each small step of a careful proof is checked by hand today.").join(" ");

/** The sample's finding the issue lists, read through the schema. */
const findingIn = (c: SampleCopy): Finding => c.readParsed(`findings/${FINDING_ID}.json`, Finding);

function issueFor(c: SampleCopy, over: Record<string, unknown> = {}): Issue {
  const f = findingIn(c);
  return Issue.parse({
    schema_version: 1, id: ISSUE_ID, format: "special", date: "2026-10-10", covers: { from: "2026-03-01", to: "2026-05-31" },
    languages: { en: true, zh: false }, published_at: "2026-10-10T03:30:00+08:00", late: false,
    week: { en: "A look back at the spring.", zh: null },
    developments: [{
      finding_id: f.id, text: { en: "The result was posted in the spring. A journal later printed it.", zh: null }, field: f.field, significance: f.significance, rung: f.rung,
      route: null,
    }],
    ladder: [], waiting: [], waiting_total: 0,
    trend: { text: { en: "The share of AI-aided papers rose a little.", zh: null }, chart: null, metrics_file: "metrics/2026-10-09.json" },
    learn: null, didnt_hold: [], disclosure: [], status_note: null,
    computed: { word_count: 30, zh_chars: null, development_count: 1 },
    provenance: { run_id: "20261010-031500", code_commit: COMMIT, data_cutoff: "2026-10-04" },
    ...over,
  });
}

function learnFor(c: SampleCopy, over: Record<string, unknown> = {}): LearnPiece {
  const src = findingIn(c).sources[0]!;
  return LearnPiece.parse({
    schema_version: 1, id: LEARN_ID, kind: "concept", title: { en: "What is a proof", zh: null }, text: { en: sentences(22), zh: null },
    based_on: [], sources: [{ ...src, id: "l1", affiliation: null }], terms: [], disclosure: false, published: "2026-10-10", first_used: null, updated: "2026-10-10",
    ...over,
  });
}

const flags = (c: SampleCopy) => safetyFlags({ contentDir: c.dir, config });
const target = { finding_id: null, edition_date: null, term_id: null, issue_id: null, learn_id: null };

describe("the safety flags read the stored issues and Learn pieces", () => {
  it("finds nothing in a clean issue and a clean Learn piece", () => {
    const c = copyOf();
    c.write(`issues/${ISSUE_ID}.json`, issueFor(c), Issue);
    c.write(`learn/${LEARN_ID}.json`, learnFor(c), LearnPiece);
    expect(flags(c)).toEqual([]);
  });

  it("flags an issue's text that the site skips, as the issue and the path a correction names it", () => {
    const c = copyOf();
    c.write(`issues/${ISSUE_ID}.json`, issueFor(c, { week: { en: `A look back. ${SEQUENCE}`, zh: null } }), Issue);
    expect(flags(c)).toEqual([{ ...target, issue_id: ISSUE_ID, path: "week", code: "DUAL_USE" }]);
    expect(JSON.stringify(flags(c))).not.toContain(SEQUENCE);
  });

  it("flags a development's text of an issue by its index in the path", () => {
    const c = copyOf();
    const issue = issueFor(c);
    issue.developments[0]!.text = { en: `Posted in spring. ${SEQUENCE}`, zh: null };
    c.write(`issues/${ISSUE_ID}.json`, issue, Issue);
    expect(flags(c)).toEqual([{ ...target, issue_id: ISSUE_ID, path: "developments.0.text", code: "DUAL_USE" }]);
  });

  it("flags a Learn piece's text that the site skips, as the piece and the path `text`", () => {
    const c = copyOf();
    c.write(`learn/${LEARN_ID}.json`, learnFor(c, { text: { en: `${sentences(21)} ${SEQUENCE}`, zh: null } }), LearnPiece);
    expect(flags(c)).toEqual([{ ...target, learn_id: LEARN_ID, path: "text", code: "DUAL_USE" }]);
  });

  it("flags a blocked address inside a Learn piece's text (BLOCKED_HOST) but never one in its own source's url", () => {
    const c = copyOf();
    c.write(`learn/${LEARN_ID}.json`, learnFor(c, { text: { en: `${sentences(21)} See ${BLOCKED_URL}.`, zh: null } }), LearnPiece);
    expect(flags(c)).toEqual([{ ...target, learn_id: LEARN_ID, path: "text", code: "BLOCKED_HOST" }]);
    const d = copyOf();
    const piece = learnFor(d);
    piece.sources[0]!.url = BLOCKED_URL;
    d.write(`learn/${LEARN_ID}.json`, piece, LearnPiece);
    expect(flags(d)!.filter((x) => x.learn_id !== null)).toEqual([]);
  });

  it("sorts the flags of the five targets by finding, edition, term, issue and Learn piece, each once", () => {
    const c = copyOf();
    c.editJson(`findings/${FINDING_ID}.json`, (f: any) => { f.explainer.found.en += ` ${SEQUENCE}`; });
    c.write(`issues/${ISSUE_ID}.json`, issueFor(c, { week: { en: `A look back. ${SEQUENCE}`, zh: null } }), Issue);
    c.write(`learn/${LEARN_ID}.json`, learnFor(c, { text: { en: `${sentences(21)} ${SEQUENCE}`, zh: null } }), LearnPiece);
    const out = flags(c)!;
    expect(out.map((x) => [x.finding_id, x.issue_id, x.learn_id])).toEqual([[FINDING_ID, null, null], [null, ISSUE_ID, null], [null, null, LEARN_ID]]);
  });
});

describe("the link check reads a Learn piece's sources", () => {
  it("takes a Learn piece's address in the form the piece stores it, under the ref learn/<id>", () => {
    const c = copyOf();
    const piece = learnFor(c);
    const own = "https://example.org/ut-sample/learn-card-source?utm_source=card";
    piece.sources[0]!.url = own;
    c.write(`learn/${LEARN_ID}.json`, piece, LearnPiece);
    const key = normalizeUrl(own);
    c.editParsed("archive-index.json", ArchiveIndex, (ix) => {
      ix.urls[key] = { first_cited: "2026-10-14", refs: [`learn/${LEARN_ID}`], sha256: null, hashed_at: null, last_check: null };
    });
    const t = linkTargets({ contentDir: c.dir, date: "2026-10-14" }).targets.find((x) => x.key === key)!;
    expect(t.refs).toEqual([`learn/${LEARN_ID}`]);
    expect(t.url).toBe(own);
  });

  it("falls back to the key when the Learn file is missing", () => {
    const c = copyOf();
    const key = "https://example.org/ut-sample/learn-card-source";
    c.editParsed("archive-index.json", ArchiveIndex, (ix) => {
      ix.urls[key] = { first_cited: "2026-10-14", refs: [`learn/${LEARN_ID}`], sha256: null, hashed_at: null, last_check: null };
    });
    const t = linkTargets({ contentDir: c.dir, date: "2026-10-14" }).targets.find((x) => x.key === key)!;
    expect(t.url).toBe(key);
  });
});

describe("withoutTerms() and the Learn pieces", () => {
  const worldOf = (c: SampleCopy, learn?: LearnPiece[]): TermWorld => ({
    glossary: c.read("glossary.json"), findings: [], corrections: c.read("corrections.json"), briefs: [], reports: c.read("reports.json"),
    ...(learn === undefined ? {} : { learn }),
  } as unknown as TermWorld);

  it("takes a deleted term out of each Learn piece's terms and leaves the others", () => {
    const c = copyOf();
    const ids = (c.read("glossary.json") as any).terms.map((t: any) => t.id) as string[];
    const piece = learnFor(c, { terms: [ids[0]!, ids[1]!] });
    const out = withoutTerms(worldOf(c, [piece]), [ids[0]!]);
    expect(out.world.learn!.map((p) => p.terms)).toEqual([[ids[1]]]);
    expect(piece.terms).toEqual([ids[0], ids[1]]);
  });

  it("leaves a Learn piece whose terms are not deleted as it was", () => {
    const c = copyOf();
    const ids = (c.read("glossary.json") as any).terms.map((t: any) => t.id) as string[];
    const piece = learnFor(c, { terms: [ids[1]!] });
    expect(withoutTerms(worldOf(c, [piece]), [ids[0]!]).world.learn).toEqual([piece]);
  });

  it("has no learn list in its result when the world gave none", () => {
    const c = copyOf();
    expect(withoutTerms(worldOf(c), []).world.learn).toBeUndefined();
  });
});
