// The pipeline draft (SPEC §8.2 "Tests", §10 P3 item 1: "P3 writes this project's" pipeline drafts; §4.12 the validate loop): the draft the
// fake agent writes in tests/daily.test.ts, checked against the inputs the real code builds for the morning of 2026-10-14 at 03:20 from the
// records stored before D and the fixture feeds (collect and runMetrics in a temporary root, the context of the draft stage, the snapshots of
// the cited pages through fetchFeed's fixture mode, the evidence of the run, the validate loop with the real snapshot and evidence I/O).
// PD1 the feeds, PD2 the snapshots, PD3 the draft's clean validation, PD4 its time, PD5 what it leaves out of the sample and why, PD6 its
// invalid twin and the repair round. Offline throughout; everything read from the fixtures is data.
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { editionDraft } from "@/fixtures/src/drafts";
import { editionEvidence } from "@/fixtures/src/inputs";
import { at } from "@/lib/dates";
import { packEvidence } from "@/lib/collect";
import type { Evidence } from "@/lib/schema/misc";
import { normalizeUrl } from "@/lib/urls";
import type { ValidationResult } from "@/lib/validate";
import { runEvidence } from "@/scripts/daily";
import { snapshotTargets, snapshotUrls, type Snapshot } from "@/scripts/lib/snapshot";
import { parseTranscript } from "@/scripts/lib/transcript";
import { validateLoop, type ValidateLoopIo, type ValidateLoopState } from "@/scripts/lib/validate-loop";
import {
  PIPELINE_GENERATED_AT, UNLISTED_IDS, buildPipelineWorld, pageHtml, pipelineDraft, pipelineInvalidDraft, pipelineUrls, transcriptJsonl, type PipelineWorld,
} from "./helpers/pipeline-world";

const TIMEOUT = 120_000;
const codes = (r: ValidationResult) => ({ errors: r.errors.map((i) => `${i.code} ${i.path}`), warnings: r.warnings.map((i) => `${i.code} ${i.path}`) });
const urls = pipelineUrls();
const transcript = parseTranscript(transcriptJsonl({ fetches: urls }));

describe("the pipeline draft against the fixture morning", () => {
  let w: PipelineWorld;
  const draft = pipelineDraft();

  /** The evidence the run holds after the given snapshots: the pack's, those and the agent's fetches (daily.ts's `runEvidence()`). */
  const evidenceOf = (snapshots: readonly Snapshot[], resolved: Record<string, string> = {}): Evidence =>
    runEvidence({ pack: w.pack, merged: w.candidates.merged, snapshots, resolved, transcripts: [transcript] });
  /** One snapshot round of whatever the draft cites and the run has no text, type or landing for, as the loop's first check runs it. */
  const snapshotRound = async (value: unknown) => {
    const before = runEvidence({ pack: w.pack, merged: w.candidates.merged, snapshots: [], resolved: {}, transcripts: [transcript] });
    const targets = snapshotTargets(value, before, w.config, []);
    const r = await snapshotUrls({ root: w.root, urls: targets, deadline: Date.now() + 60_000, config: w.config });
    return { targets, ...r };
  };
  /** The loop's real I/O over the world: snapshotUrls, runEvidence; the repair round only switches to the next draft. */
  const realIo = (drafts: unknown[]) => {
    const snaps: Snapshot[] = [];
    const resolved: Record<string, string> = {};
    const lines: string[] = [];
    const results: ValidationResult[] = [];
    let k = 0;
    const io: ValidateLoopIo = {
      readDraft: () => ({ ok: true, value: drafts[Math.min(k, drafts.length - 1)] }),
      snapshot: async (list) => {
        const r = await snapshotUrls({ root: w.root, urls: list, deadline: Date.now() + 60_000, config: w.config });
        snaps.push(...r.taken);
        Object.assign(resolved, r.resolved);
      },
      snapshots: () => snaps,
      evidence: () => evidenceOf(snaps, resolved),
      repair: async () => {
        k += 1;
      },
      repairBudgetMs: () => 6 * 60_000,
      log: (l) => lines.push(l),
      writeValidation: (r) => results.push(r),
    };
    return { io, snaps, lines, results };
  };
  const loopInputs = () => ({
    context: w.context, metrics: w.metrics, pack: w.pack, config: w.config, fileDate: w.date, contentDir: w.paths.content,
  });
  const freshState = (): ValidateLoopState => ({ repairsUsed: 0, maxRepairs: w.config.run.budgets.repair_rounds });

  beforeAll(async () => {
    w = await buildPipelineWorld();
  }, TIMEOUT);
  afterAll(() => w?.dispose());

  it("PD1 the feeds are the fixtures' with a page for each cited URL, and no feed fails for the 2026-10-14 morning", () => {
    expect(urls.length).toBeGreaterThan(10);
    expect(new Set(urls).size).toBe(urls.length);
    expect(w.feeds.urls).toEqual(urls);
    const index = JSON.parse(fs.readFileSync(path.join(w.feeds.dir, "index.json"), "utf8")) as Record<string, { file?: string; content_type?: string }>;
    for (const url of urls) {
      expect(index[url]?.file, url).toMatch(/^pages\/pipeline-\d\d\.html$/);
      expect(index[url]?.content_type, url).toBe("text/html; charset=utf-8");
      expect(fs.existsSync(path.join(w.feeds.dir, index[url]!.file!)), url).toBe(true);
    }
    // collect's own feed table: a feed that failed would make the edition partial (SPEC §4.5), which tests/daily.test.ts reads on its own.
    const table = JSON.parse(fs.readFileSync(w.paths.feedIndex, "utf8")) as { feeds?: { id: string; status: string }[] } | { id: string; status: string }[];
    const rows = Array.isArray(table) ? table : (table.feeds ?? []);
    expect(rows.length).toBeGreaterThan(40);
    expect(rows.filter((r) => r.status === "failed").map((r) => r.id)).toEqual([]);
    // The date-bearing requests of that morning are the fixture morning's answers, eight days earlier: the same bodies under shifted keys.
    expect(index["https://api.biorxiv.org/details/biorxiv/2026-10-12/2026-10-13/0"]?.file).toBe("api/biorxiv-p0.json");
    expect(index["https://api.crossref.org/works?filter=issn:0028-0836,from-pub-date:2026-10-12&rows=100"]?.file).toBe("api/crossref-nature.json");
    expect(index["https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&retmode=xml&id=9900011"]?.file).toBe("api/pmc-efetch-head.xml");
    // arXiv's windows are not the same eight days earlier, so those feeds are stale, never failed.
    expect(rows.filter((r) => r.id.startsWith("arxiv-")).map((r) => r.status)).toEqual(Array(8).fill("stale"));
  });

  it("PD2 one snapshot round reads every cited page: status 200, the sample's text without the menu and footer, and the Nature and Springer article types", async () => {
    const r = await snapshotRound(draft);
    expect([...r.targets].sort()).toEqual([...urls].sort());
    expect(r.failed).toEqual([]);
    expect(r.skipped).toEqual([]);
    expect(r.taken.map((s) => s.url).sort()).toEqual([...urls].sort());
    const sample = editionEvidence("weekday");
    for (const s of r.taken) {
      expect(s.status, s.url).toBe(200);
      expect(s.text.length, s.url).toBeGreaterThan(40);
      expect(s.text, s.url).not.toMatch(/SAMPLE (?:site menu|footer)/);
      // The page text is the sample evidence's text with its line breaks read as spaces.
      expect(s.text, s.url).toBe(sample.texts[normalizeUrl(s.url)]!.split("\n").filter((l) => l.trim() !== "").join(" "));
    }
    const evidence = evidenceOf(r.taken);
    for (const host of ["https://nature.com/", "https://link.springer.com/"]) {
      const typed = Object.keys(sample.types).filter((u) => u.startsWith(host));
      expect(typed.length, host).toBeGreaterThan(0);
      for (const u of typed) expect(evidence.types[u], u).toEqual(sample.types[u]);
    }
  }, TIMEOUT);

  it("PD2 a page is the text's lines as paragraphs inside one article, with the menu and footer outside it and one dc.type meta for each type", () => {
    const html = pageHtml("Title line\nSecond line with <angle> & \"quotes\"", ["Research Article", "News"]);
    expect(html).toContain("<title>Title line</title>");
    expect(html).toContain('<meta name="dc.type" content="Research Article">');
    expect(html).toContain('<meta name="dc.type" content="News">');
    expect(html).toContain("<article><p>Title line</p><p>Second line with &lt;angle&gt; &amp; &quot;quotes&quot;</p></article>");
    expect(html.indexOf("SAMPLE site menu")).toBeLessThan(html.indexOf("<article>"));
    expect(html.indexOf("SAMPLE footer")).toBeGreaterThan(html.indexOf("</article>"));
    expect(pageHtml("One", [])).not.toContain("dc.type");
  });

  it("PD3 one check validates with 0 errors and 0 warnings against the real context, evidence, snapshots, metrics and stored records", async () => {
    const t = realIo([draft]);
    const out = await validateLoop(1, loopInputs(), t.io, { repairsUsed: 0, maxRepairs: 0 });
    expect(codes(out.result)).toEqual({ errors: [], warnings: [] });
    expect(out.ok).toBe(true);
    expect(out.draft).not.toBeNull();
    // The evidence it judged by holds each cited page's text, and every cited URL as fetched.
    const evidence = evidenceOf(t.snaps);
    for (const u of urls) {
      expect(evidence.texts[normalizeUrl(u)], u).toBeTruthy();
      expect(evidence.fetched, u).toContain(normalizeUrl(u));
    }
  }, TIMEOUT);

  it("PD3 the validate loop with the real I/O is clean at once: no repair, one snapshot round, nothing dropped", async () => {
    const t = realIo([draft]);
    const out = await validateLoop(1, loopInputs(), t.io, freshState());
    expect(codes(out.result)).toEqual({ errors: [], warnings: [] });
    expect(out.ok).toBe(true);
    expect(out.repairs).toBe(0);
    expect(out.draft).not.toBeNull();
    expect(out.softGates).toEqual({ checked: 4, dropped: 0, by_code: {} });
    expect(t.lines).toEqual(["Attempt 1: 0 errors, 0 warnings (0 snapshot)."]);
    expect(t.snaps.map((s) => s.url).sort()).toEqual([...urls].sort());
    expect(t.results).toHaveLength(1);
  }, TIMEOUT);

  it("PD4 generated_at is inside the news window's end and the context's deadline, for a start at 03:20 and for every start up to 03:40", () => {
    expect(draft.generated_at).toBe(PIPELINE_GENERATED_AT);
    expect(PIPELINE_GENERATED_AT).toBe("2026-10-14T03:41:18+08:00");
    expect(Date.parse(PIPELINE_GENERATED_AT)).toBeGreaterThanOrEqual(Date.parse(w.context.window.end));
    expect(Date.parse(PIPELINE_GENERATED_AT)).toBeLessThanOrEqual(Date.parse(w.context.deadline));
    // The draft stage's deadline for a start at 03:40 (attempt 1 gets attempt 2's 21 minutes, less the 5 minute reserve) is 03:56.
    expect(Date.parse(PIPELINE_GENERATED_AT)).toBeLessThanOrEqual(at(w.date, "03:56"));
    expect(pipelineDraft({ generatedAt: "2026-10-14T03:30:00+08:00" }).generated_at).toBe("2026-10-14T03:30:00+08:00");
  });

  it("PD5 it is the sample weekday draft less what the real context cannot list or what answers a reader's report that is not stored", () => {
    const sample = editionDraft("weekday") as unknown as Record<string, unknown>;
    const text = JSON.stringify(sample);
    const mine = JSON.stringify(draft);
    const listed = new Set(w.context.recent_findings.map((f) => f.id));
    for (const id of UNLISTED_IDS) {
      // The sample's context lists each as recent; the real one lists a finding only when a brief of the 30 days before D carries it.
      expect(text.includes(id), `the sample draft names ${id}`).toBe(true);
      expect(mine.includes(id), `the pipeline draft names ${id}`).toBe(false);
      expect(listed.has(id), id).toBe(false);
    }
    expect(draft.report_decisions).toEqual([]);
    expect((draft.corrections as { report_id: string | null }[]).map((c) => c.report_id)).toEqual(["R-0001"]);
    expect((sample.corrections as unknown[]).length).toBe(2);
    expect(draft.returning).toEqual([]);
    expect((sample.returning as unknown[]).length).toBe(1);
    // A day draft has no story: the sample's story is its first item, then the sample's items less the ids the context cannot list.
    expect(draft.items).toEqual([sample.story as string, ...(sample.items as string[]).filter((ref) => !UNLISTED_IDS.includes(ref))]);
    expect((draft.items as string[]).length).toBe(4);
    // Everything else is the sample's own, in the day draft's form (SPEC §4.5): no Lead, story, ideas, Also noted lines, deep dive or review.
    expect(Object.keys(draft).sort()).toEqual([
      "corrections", "date", "generated_at", "items", "new_findings", "report_decisions", "returning", "rung_changes", "schema_version", "sources",
    ]);
    expect(draft.schema_version).toBe(2);
    expect(draft.date).toBe(sample.date);
    expect((draft.rung_changes as unknown[]).length).toBe((sample.rung_changes as unknown[]).length);
    expect((draft.new_findings as unknown[]).length).toBe((sample.new_findings as unknown[]).length);
    // The stored findings the draft still names are in the context.
    for (const f of [...(draft.corrections as { finding_id: string }[]), ...(draft.rung_changes as { finding_id: string }[])]) {
      expect(listed.has(f.finding_id) || w.context.reports.some((r) => r.finding_id === f.finding_id), f.finding_id).toBe(true);
    }
    // A fresh copy for each caller.
    const a = pipelineDraft();
    (a.items as string[]).pop();
    expect((pipelineDraft().items as string[]).length).toBe(4);
  });

  it("PD6 the invalid twin gives exactly one error, HYPE_WORDS at the second new finding's found part, and nothing else", async () => {
    const twin = pipelineInvalidDraft();
    const t = realIo([twin]);
    const out = await validateLoop(1, loopInputs(), t.io, { repairsUsed: 0, maxRepairs: 0 });
    expect(codes(out.result)).toEqual({ errors: ["HYPE_WORDS new_findings[1].explainer.found"], warnings: [] });
    expect(out.ok).toBe(false);
    expect(out.draft).toBeNull();
    expect(((twin.new_findings as { explainer: { found: string } }[])[1]!).explainer.found).toMatch(/^A breakthrough a second lab /);
  }, TIMEOUT);

  it("PD6 in the loop, round 1 turns the invalid twin into the pipeline draft and the result is clean", async () => {
    const t = realIo([pipelineInvalidDraft(), draft]);
    const state = freshState();
    const out = await validateLoop(1, loopInputs(), t.io, state);
    expect(out.ok).toBe(true);
    expect(out.repairs).toBe(1);
    expect(state.repairsUsed).toBe(1);
    expect(codes(out.result)).toEqual({ errors: [], warnings: [] });
    expect(t.lines).toEqual([
      "Attempt 1: 1 error, 0 warnings (0 snapshot).",
      "Attempt 1: repair 1 for 1 error and 0 snapshot warnings (HYPE_WORDS).",
      "Attempt 1: 0 errors, 0 warnings (0 snapshot).",
    ]);
  }, TIMEOUT);
});
