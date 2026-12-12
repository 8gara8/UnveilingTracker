// The world of tests/saturday-e2e.test.ts: a whole Saturday morning run by the real `main()` of scripts/daily.ts with nothing stood in for the issue's four
// seams (`runIssueStage()`, `buildIssueContext()`, `publishIssue()`, `readIssue()`; SPEC §8.2 stage 9a). The fake agent CLI writes the day draft in stage 6 and the
// issue draft in stage 9a, and the issue draft has to pass the REAL `validateIssueDraft()` against the REAL issue context the run builds from its own tree, so the
// draft is derived here from the context a first morning on the same world made (`probeIssueContext()`), never written by hand. The world is the pipeline's
// Saturday (tests/helpers/pipeline-world.ts: the sample's findings and its two briefs before 2026-10-14, a quiet day file on the Saturday itself), whose issue
// window of six findings has no stored Learn piece, so the issue writes a new concept card, which is the case that writes the most files.
// New for this project; Cyber has no issue.

import fs from "node:fs";
import path from "node:path";
import { MIN } from "@/scripts/lib/clock";
import { main, type Deps } from "@/scripts/daily";
import { at, taipeiTimestamp } from "@/lib/dates";
import { IssueContext } from "@/lib/schema/context";
import { DraftIssue, type DraftLearn } from "@/lib/schema/draft-issue";
import { normalizeUrl } from "@/lib/urls";
import { SIGNIFICANCE } from "@/lib/vocab";
import { inRoot, makeHarness, type FakePassConfig, type Harness, type HarnessOptions } from "./harness";
import { buildPipelineFeeds, PIPELINE_SATURDAY, pageHtml, pipelineDraft, pipelineSaturdayDraft, pipelineSaturdayUrls, pipelineUrls, seedBeforeD, type PipelineFeeds } from "./pipeline-world";

/** The Saturday the cases run. */
export const S = PIPELINE_SATURDAY;

/**
 * A Saturday whose filing files findings: the Wednesday's day draft (four new findings, a Breaking one among them, a rung change and a correction) moved to
 * the Saturday, its two dates (the Wednesday's and the day before) moved to the Saturday and the Friday. Its pages are in every pipeline feeds folder, so the
 * snapshots read them; the date shift is all a Saturday needs of it (the validator judged the first try).
 */
export function busyFiling(): Record<string, unknown> {
  const moved = JSON.parse(JSON.stringify(pipelineDraft()).replaceAll("2026-10-14", S).replaceAll("2026-10-13", "2026-10-16")) as Record<string, unknown>;
  moved.generated_at = `${S}T03:36:00+08:00`;
  return moved;
}

/** The pages `busyFiling()` cites: what the fake agent reports as fetched. */
export const busyUrls = (): string[] => pipelineUrls();

/** The one source of the new concept card: a made-up preprint on a server the primary-source list takes (the card is a made-up example, never a real record). */
export const LEARN_URL = "https://arxiv.org/abs/2610.88888";

/** The card's page, as the feeds folder serves it to the snapshot round. */
const LEARN_PAGE = "A made-up preprint on notebooks.\nIt says how a lab keeps a record of what it did.\nThe record helps others to repeat the work.";

/** The feeds of the Saturday plus the page of the card's source. The caller disposes it. */
export function saturdayFeeds(): PipelineFeeds {
  const feeds = buildPipelineFeeds(S);
  const indexFile = path.join(feeds.dir, "index.json");
  const index = JSON.parse(fs.readFileSync(indexFile, "utf8")) as Record<string, { file: string; content_type: string }>;
  fs.writeFileSync(path.join(feeds.dir, "pages", "e2e-learn.html"), pageHtml(LEARN_PAGE, []));
  index[LEARN_URL] = { file: "pages/e2e-learn.html", content_type: "text/html; charset=utf-8" };
  fs.writeFileSync(indexFile, `${JSON.stringify(index, null, 2)}\n`);
  return feeds;
}

/** `n` short plain sentences in paragraphs of five: a concept card's text of about 10 n words that reads at an easy grade. */
export const conceptText = (n: number): string =>
  Array.from({ length: n }, (_, i) => `Each small step of a careful proof is checked by hand today${i % 2 === 0 ? "" : " too"}.`)
    .reduce((out, line, i) => `${out}${i === 0 ? "" : i % 5 === 0 ? "\n\n" : " "}${line}`, "");

/** The new concept card the issue writes when the context lists no stored piece. */
export function newCard(over: Partial<DraftLearn> = {}): DraftLearn {
  return {
    kind: "concept",
    title: "What a lab notebook is",
    text: conceptText(20),
    based_on: [],
    sources: [{
      id: "l1", kind: "preprint", title: "A made-up preprint on notebooks", publisher: "arXiv", affiliation: null, url: LEARN_URL, doi: null, published_at: "2026-10-12",
    }],
    terms: [],
    ...over,
  };
}

/** The trend note: every number is one of the context's quotable figures (or a year of the Pace sentence, as the sample's own note has them). */
export const trendTextOf = (ctx: IssueContext): string => {
  const q = ctx.trend.quotable;
  return `The Pace: ${q["pace.leading.pooled.window"]} of papers in leading journals named AI methods in the newest weeks. That is up from ${q["pace.leading.pooled.baseline"]} in 2015 to 2019, and up from ${q["pace.leading.pooled.year_ago"]} a year earlier. The line counts only findings at Checked or above.`;
};

/** A line about one finding, in new words and with no number: how sure the week is of it is the rung's. */
const developmentOf = (f: IssueContext["findings"][number]): string => {
  const sure = f.rung === "checked" || f.rung === "confirmed" || f.rung === "applied" ? "Other people have checked the claim." : "Nobody has checked the claim yet, so it stays a claim.";
  return `A new result in ${f.field} was filed this week. Its makers say what they found. ${sure}`;
};

/** The context's findings ranked as ISSUE_ORDER asks: the most important first, the context's own order within one level. */
export const rankedFindings = (ctx: IssueContext): IssueContext["findings"] =>
  ctx.findings.map((f, i) => ({ f, i })).sort((a, b) => SIGNIFICANCE.indexOf(a.f.significance) - SIGNIFICANCE.indexOf(b.f.significance) || a.i - b.i).map((x) => x.f);

/** The developments of `findings`, in the order given, each with the plain line of `developmentOf()`. */
export const developmentsOf = (findings: IssueContext["findings"]): { finding_id: string; text: string }[] =>
  findings.map((f) => ({ finding_id: f.id, text: developmentOf(f) }));

/** `HH:MM` of the Saturday as an issue draft's `generated_at`, five minutes on: inside a context built at `start` with the usual deadline. */
export const generatedAfter = (start: string): string => taipeiTimestamp(new Date(at(S, start) + 5 * MIN));

/**
 * A draft that passes `validateIssueDraft()` against `ctx`: a development for each of the context's findings, ranked, a new concept card, the trend note,
 * a `didnt_hold` line for each fall of the ladder. `generated_at` lies five minutes after the context's `built_at`, inside the window a 03:20 start leaves. `over`
 * replaces any key.
 */
export function issueDraftOf(ctx: IssueContext, over: Record<string, unknown> = {}): DraftIssue {
  const falls = ctx.ladder.filter((m) => m.to === "disputed" || m.to === "retracted");
  return DraftIssue.parse({
    schema_version: 1,
    date: ctx.date,
    generated_at: `${ctx.date}T03:26:00+08:00`,
    week: ctx.findings.length === 0 ? "A quiet week: nothing new was filed." : "A fairly busy week: several results were filed, and none of them fell.",
    developments: developmentsOf(rankedFindings(ctx)),
    trend: { text: trendTextOf(ctx), chart: ctx.trend.charts[0] ?? null },
    learn: ctx.learn.stored[0] === undefined ? { id: null, new: newCard() } : { id: ctx.learn.stored[0].id, new: null },
    didnt_hold: falls.map((m) => ({ finding_id: m.finding_id, text: "This result fell. Its checkers say the claim did not hold." })),
    ...over,
  });
}

/** The fake agent's settings for the whole morning: the quiet day draft of the filing pass, and the issue pass as `issue` says. */
export function fakeMorning(h: Harness, issue: FakePassConfig | undefined, filing: Record<string, unknown> = pipelineSaturdayDraft()): void {
  h.fakeAgent({ mode: "ok", draft: filing, fetches: pipelineSaturdayUrls(), ...(issue === undefined ? {} : { issue }) });
}

/** The issue pass's settings for a valid draft: it reports the fetch of the card's one source, which SOURCE_SEEN asks for. */
export const issuePass = (draft: unknown, o: FakePassConfig = {}): FakePassConfig => ({ mode: "ok", draft, fetches: [LEARN_URL], ...o });

/** A Saturday harness at `start` (03:20 by default) over the pipeline's stored records, the feeds of `feeds`, and a site that shows the newest issue its remote holds. */
export function saturdayHarness(feeds: PipelineFeeds, o: HarnessOptions = {}): Harness {
  const h = makeHarness({ date: S, start: "03:20", seed: seedBeforeD, ...o });
  h.env.UT_FIXTURE_FEEDS = feeds.dir;
  h.siteIssue("from-remote");
  return h;
}

/** `main()` in the clone, restarting itself in-process as the child would (UT_REEXEC=1), as tests/daily.test.ts `run()` does. */
export async function morning(h: Harness, argv: string[], extra: Partial<Deps> = {}): Promise<number> {
  const deps: Deps = { ...h.deps, ...extra };
  const reexec = async (args: string[]): Promise<number> => {
    process.env.UT_REEXEC = "1";
    try {
      return await main(args, { ...deps, restart: undefined });
    } finally {
      delete process.env.UT_REEXEC;
    }
  };
  return inRoot(h, () => main(argv, { ...deps, restart: extra.restart ?? reexec }));
}

/**
 * The issue context a first morning on this world builds (the file `logs/D.issue-context.json` it keeps), from a throwaway run whose issue pass writes no draft.
 * The seed, the feeds and the clock are the cases' own, so the findings, the ladder and the Learn list of a later run are these; only `built_at` and `deadline`
 * move with the real time the run takes.
 */
export async function probeIssueContext(feeds: PipelineFeeds, filing?: Record<string, unknown>, seed?: (h: Harness) => void): Promise<IssueContext> {
  const h = saturdayHarness(feeds, seed === undefined ? {} : { seed });
  try {
    fakeMorning(h, { mode: "nodraft" }, filing);
    await morning(h, ["--trigger", "schedule"]);
    return IssueContext.parse(JSON.parse(fs.readFileSync(path.join(h.root, "logs", `${S}.issue-context.json`), "utf8")));
  } finally {
    h.dispose();
  }
}

/** The stored finding that `seedWithFall()` moves to Disputed on the Thursday of the week, so the Saturday's ladder holds a fall. */
export const FALL_ID = "soc-2026-0144";

/**
 * `seedBeforeD()` and one fall in the week: the editorial-note finding of the stored sample gets an expression of concern (a new `notice` source) and a rung entry to
 * Disputed dated and recorded on the Thursday, so `issueWindowFacts()` lists it in `ladder` and the issue draft owes a `didnt_hold` line for it (SPEC §4.12). The tree
 * still passes `validateAll()`: the finding's own history, sources and `since_then` agree.
 */
export function seedWithFall(h: Harness): void {
  seedBeforeD(h);
  const file = path.join(h.root, "content", "findings", `${FALL_ID}.json`);
  const f = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, any>;
  const thursday = "2026-10-15";
  f.rung = "disputed";
  f.sources.push({
    id: "s3", kind: "notice", title: "SAMPLE: Expression of concern about the chatbot review study", publisher: "Sample Review", affiliation: null,
    url: "https://link.springer.com/article/10.1007/ut-sample-0022", doi: "10.1007/ut-sample-0022", published_at: `${thursday}T10:00:00+08:00`, seen_as: "fetched", added: thursday,
  });
  f.rung_history.push({ rung: "disputed", date: thursday, recorded: thursday, source_id: "s3", route: null, checks: [], by: "agent", note: { en: "The journal says the account may be wrong.", zh: null } });
  f.since_then.push({ date: thursday, text: { en: "The journal has posted an expression of concern, so the finding is now Disputed.", zh: null }, source_ids: ["s3"] });
  f.updated = thursday;
  fs.writeFileSync(file, `${JSON.stringify(f, null, 2)}\n`);
}

/** The addresses of a context's findings' sources, normalised, for a test that asks which pages the stage read. */
export const sourceKeys = (ctx: IssueContext): string[] => [...new Set(ctx.findings.flatMap((f) => f.sources.map((s) => normalizeUrl(s.url))))];
