// `applyIssue()` and `rollbackIssue()` (lib/apply-issue.ts, SPEC §4.16, §8.7): the pure step that turns a validated Saturday draft and the stored
// world into the issue, its Learn piece, the glossary and the archive index, and the step that takes an issue back out for a forced rerun.
// The world is the busy sample (`fixtures/site-content/`, valid and read-only here: it is frozen, so a function that changes its input throws);
// an issue the sample stores is rebuilt from its own words and must come out equal, which pins every S field the code writes.

import { describe, expect, it } from "vitest";
import { ApplyError, type SnapshotHashes, type StoredWorld } from "@/lib/apply";
import { applyIssue, rollbackIssue, standingOn, type ApplyIssueInput } from "@/lib/apply-issue";
import { addDays } from "@/lib/dates";
import { termIdOf } from "@/lib/ids";
import { changeEntry } from "@/lib/rungs";
import { FIELDS } from "@/lib/vocab";
import type { IssueContext } from "@/lib/schema/context";
import { DraftIssue, type DraftLearn } from "@/lib/schema/draft-issue";
import { Correction } from "@/lib/schema/misc";
import type { Issue } from "@/lib/schema/issue";
import type { LearnPiece } from "@/lib/schema/learn";
import { Term } from "@/lib/schema/glossary";
import { normalizeUrl } from "@/lib/urls";
import { clone, config, deepFreeze } from "./helpers/stored-world";
import { applyWorldOfFolder } from "./helpers/issue-world";

const CONFIG = config();
const SAMPLE = deepFreeze(applyWorldOfFolder("fixtures/site-content"));
const FIRST = "2026-10-24"; // an issue that first published its Learn piece
const SECOND = "2026-10-31"; // an issue that names a piece used before, and a correction names it
const UNUSED = "sample-what-a-preprint-is-and-why-it-needs-checking"; // a stored concept card no issue has used
const USED = "sample-how-an-ai-predicted-a-malaria-protein-s-shape";
const PUBLISHED_AT = "2026-10-31T03:33:10+08:00";

const issueOf = (w: StoredWorld, id: string): Issue => w.issues!.find((x) => x.id === id)!;
const learnOf = (w: StoredWorld, id: string): LearnPiece => w.learn!.find((x) => x.id === id)!;
const findingOf = (w: StoredWorld, id: string) => w.findings.find((f) => f.id === id)!;

/** The world with the corrections that name an issue taken out, so that the issue can be replaced. */
const withoutIssueCorrections = (w: StoredWorld, id: string): StoredWorld => ({ ...w, corrections: w.corrections.filter((c) => c.issue_id !== id) });

/** The draft an issue's own M fields make: what the agent would write to get this issue back. */
function draftOf(issue: Issue, over: Record<string, unknown> = {}): DraftIssue {
  return DraftIssue.parse({
    schema_version: 1,
    date: issue.date,
    generated_at: `${issue.date}T03:30:00+08:00`,
    week: issue.week.en,
    developments: issue.developments.map((d) => ({ finding_id: d.finding_id, text: d.text.en })),
    trend: { text: issue.trend.text.en, chart: issue.trend.chart },
    learn: { id: issue.learn, new: null },
    didnt_hold: issue.didnt_hold.map((d) => ({ finding_id: d.finding_id, text: d.text.en })),
    ...over,
  });
}

const contextFor = (date: string): IssueContext => ({ date } as unknown as IssueContext);

function inputOf(world: StoredWorld, issue: Issue, over: Partial<ApplyIssueInput> = {}): ApplyIssueInput {
  return {
    date: issue.date, draft: draftOf(issue), context: contextFor(issue.date), world, config: CONFIG, publishedAt: issue.published_at,
    runId: issue.provenance.run_id, codeCommit: issue.provenance.code_commit, snapshots: {}, ...over,
  };
}

function refused(fn: () => unknown): ApplyError {
  try {
    fn();
  } catch (err) {
    if (err instanceof ApplyError) return err;
    throw err;
  }
  throw new Error("expected an ApplyError");
}

/** `n` short plain sentences of ten words, in paragraphs of five: a concept card of about 10 n words (the sample's concept cards read this way). */
const TEXT_OF = (n: number): string =>
  Array.from({ length: n }, (_, i) => `Each small step of a careful proof is checked by hand today${i % 2 === 0 ? "" : " too"}.`)
    .reduce((out, line, i) => `${out}${i === 0 ? "" : i % 5 === 0 ? "\n\n" : " "}${line}`, "");

/** A new concept card as the agent would write it. */
function newPiece(over: Partial<DraftLearn> = {}): DraftLearn {
  return {
    kind: "concept",
    title: "What a lab notebook is",
    text: TEXT_OF(20),
    based_on: [],
    sources: [{
      id: "l1", kind: "preprint", title: "A made-up preprint on notebooks", publisher: "arXiv", affiliation: null, url: "https://arxiv.org/abs/2610.88888",
      doi: null, published_at: "2026-10-12",
    }],
    terms: [],
    ...over,
  };
}

const withNew = (issue: Issue, piece: DraftLearn): DraftIssue => draftOf(issue, { learn: { id: null, new: piece } });

/** A stored piece as the draft that writes it again: its words and sources without what publish adds, and its terms (none: a test adds them). */
const asNewPiece = (piece: LearnPiece, over: Partial<DraftLearn> = {}): DraftLearn => ({
  kind: piece.kind, title: piece.title.en, text: piece.text.en, based_on: piece.based_on, terms: [],
  sources: piece.sources.map(({ seen_as: _s, added: _a, ...s }) => s), ...over,
});

/** How the run saw the addresses of a stored piece's sources, as its evidence would say. */
const evidenceOf = (piece: LearnPiece) => ({ seen_as: Object.fromEntries(piece.sources.map((s) => [normalizeUrl(s.url), s.seen_as])) });

// ── What the code writes into an issue ────────────────────────────────────────────────────────────

describe("an issue rebuilt from its own words", () => {
  it.each([[SECOND], [FIRST]])("comes out equal to the stored issue %s, field for field (a forced replace)", (id) => {
    const stored = issueOf(SAMPLE, id);
    const piece = learnOf(SAMPLE, stored.learn!);
    // The first issue published its piece, so the rebuild writes it again from the draft; the second names a stored one.
    const fresh = stored.date === FIRST;
    const draft = fresh ? withNew(stored, {
      kind: piece.kind, title: piece.title.en, text: piece.text.en, based_on: piece.based_on, terms: [],
      sources: piece.sources.map(({ seen_as: _s, added: _a, ...s }) => s),
    }) : draftOf(stored);
    const evidence = { seen_as: Object.fromEntries(piece.sources.map((s) => [normalizeUrl(s.url), s.seen_as])) };
    const out = applyIssue(inputOf(withoutIssueCorrections(SAMPLE, id), stored, { draft, evidence, force: true }));
    expect(out.issue).toEqual(stored);
    expect(out.replaced).toBe(true);
    expect(out.learn.id).toBe(stored.learn);
    expect(out.learnIsNew).toBe(fresh);
    // The piece is the stored piece exactly, so nothing about it is written again, and nothing is deleted or restored.
    expect(out.learn).toEqual(piece);
    expect(out.learnWritten).toBe(false);
    expect(out.glossary).toBeNull();
    expect(out.issuesDropped).toEqual([]);
    expect(out.learnDropped).toEqual([]);
    expect(out.learnRewritten).toEqual([]);
    expect(out.validation.ok).toBe(true);
  });

  it("changes nothing it was given and returns a world that holds the issue and the piece", () => {
    const stored = issueOf(SAMPLE, SECOND);
    const out = applyIssue(inputOf(withoutIssueCorrections(SAMPLE, SECOND), stored, { force: true }));
    expect(out.world.issues!.find((x) => x.id === SECOND)).toEqual(stored);
    expect(out.world.issues!.map((x) => x.id)).toEqual(SAMPLE.issues!.map((x) => x.id));
    expect(out.world.learn!.map((x) => x.id)).toEqual(SAMPLE.learn!.map((x) => x.id));
    expect(out.world.briefs).toEqual(SAMPLE.briefs);
    expect(out.world.findings).toEqual(SAMPLE.findings);
  });
});

describe("the issue's own fields", () => {
  const stored = issueOf(SAMPLE, SECOND);
  const free = withoutIssueCorrections(SAMPLE, SECOND);
  const run = (over: Partial<ApplyIssueInput> = {}): Issue => applyIssue(inputOf(free, stored, { force: true, ...over })).issue;

  it("is the Saturday's id, format and the seven days that end on it", () => {
    const issue = run();
    expect([issue.id, issue.format, issue.date]).toEqual([SECOND, "weekly", SECOND]);
    expect(issue.covers).toEqual({ from: addDays(SECOND, -6), to: SECOND });
    expect(issue.languages).toEqual({ en: true, zh: false });
    expect(issue.trend.metrics_file).toBe(`metrics/${SECOND}.json`);
    expect(issue.status_note).not.toBeNull();
    expect(issue.provenance).toEqual({ run_id: stored.provenance.run_id, code_commit: stored.provenance.code_commit, data_cutoff: "2026-10-25" });
  });

  it("is late when it was published after the day's stale time, and not otherwise", () => {
    expect(run({ publishedAt: `${SECOND}T07:59:00+08:00` }).late).toBe(false);
    expect(run({ publishedAt: `${SECOND}T08:01:00+08:00` }).late).toBe(true);
  });

  it("takes each development's text as the draft wrote it, with the Chinese side null", () => {
    const draft = draftOf(stored);
    const issue = run({ draft });
    expect(issue.developments.map((d) => d.text)).toEqual(draft.developments.map((d) => ({ en: d.text, zh: null })));
    expect(issue.week).toEqual({ en: draft.week, zh: null });
    expect(issue.trend.chart).toBe(draft.trend.chart);
  });

  it("files each development's field and significance as the stored corrections file its finding on D", () => {
    const id = stored.developments[0]!.finding_id;
    const before = findingOf(SAMPLE, id);
    const refiled = before.significance === "notable" ? "landmark" : "notable";
    const correction = Correction.parse({
      id: "C-0003", date: addDays(SECOND, -1), finding_id: id, edition_date: null, term_id: null, issue_id: null, learn_id: null, type: "correction",
      path: "significance", before: { en: before.significance, zh: null }, after: { en: refiled, zh: null }, reason: { en: "The first filing was too low.", zh: null },
      source_url: null, trigger: "editor", report_id: null,
    });
    const issue = run({ world: { ...free, corrections: [...free.corrections, correction] } });
    expect(issue.developments[0]!.significance).toBe(refiled);
    expect(issue.developments[1]!.significance).toBe(stored.developments[1]!.significance);
  });

  it("reads each development's rung and route as the record stood on D: a rung recorded later does not count", () => {
    // The first issue's finding bio-2026-0154 stood at Checked (peer review) on 24 October and has since been Confirmed: the issue keeps what it said that morning.
    const firstIssue = issueOf(SAMPLE, FIRST);
    const f = findingOf(SAMPLE, "bio-2026-0154");
    expect(f.rung).toBe("confirmed");
    const dev = applyIssue(inputOf(withoutIssueCorrections(SAMPLE, FIRST), firstIssue, { draft: draftOf(firstIssue, { learn: { id: null, new: asNewPiece(learnOf(SAMPLE, firstIssue.learn!)) } }), force: true, evidence: evidenceOf(learnOf(SAMPLE, firstIssue.learn!)) })).issue
      .developments.find((d) => d.finding_id === f.id)!;
    expect([dev.rung, dev.route]).toEqual(["checked", "peer_review"]);
  });

  it("reads the route of the entry that put the finding on its rung on D, not of a later entry that holds the same rung", () => {
    // The finding stood at Checked by peer review on 24 October. A later entry (recorded after that morning) puts it on Checked again by another route:
    // the issue still reads the entry that was the newest holder of the rung on D, so its route is peer review. `standingOn()` is read on the record
    // itself, since the stored-record rules would refuse the made-up later entry in a whole world.
    const f = findingOf(SAMPLE, "bio-2026-0154");
    const checked = f.rung_history.find((e) => e.rung === "checked")!;
    const later = { ...clone(checked), route: "curator" as const, date: "2026-11-05", recorded: "2026-11-05" };
    const withLater = { ...clone(f), rung: "checked" as const, rung_history: [...clone(f.rung_history), later] };
    expect(later.route).not.toBe(checked.route);
    const onD = standingOn(withLater, FIRST);
    expect(onD.rung).toBe("checked");
    expect(onD.entry.route).toBe("peer_review");
    expect(onD.entry.recorded).toBe(checked.recorded);
    // After the later entry's own morning it is the one that put the finding there.
    expect(standingOn(withLater, "2026-11-05").entry.route).toBe("curator");
  });

  it("reads the rung and the route of the entry that put the finding there, a fall and a curator's record included", () => {
    const issue = run();
    expect(issue.developments.map((d) => d.route)).toEqual(expect.arrayContaining([null, "curator", "peer_review"]));
    expect(issue.developments.find((d) => d.rung === "disputed")!.route).toBeNull();
  });

  it("takes ladder, waiting and waiting_total from the week's facts, whatever the draft says", () => {
    const issue = run();
    expect(issue.ladder).toEqual(stored.ladder);
    expect(issue.waiting).toEqual(stored.waiting);
    expect(issue.waiting_total).toBe(stored.waiting_total);
    expect(issue.ladder.length).toBeGreaterThan(0);
  });

  it("marks a disclosure path for each text that names Anthropic or Claude, and for each development whose finding discloses", () => {
    const draft = draftOf(stored, {
      week: "A quiet week, and one of the labs named here is Anthropic.",
      trend: { text: stored.trend.text.en, chart: stored.trend.chart },
    });
    expect(run({ draft }).disclosure).toEqual(["week"]);
    const key = findingOf(SAMPLE, stored.developments[1]!.finding_id);
    const flagged = { ...free, findings: free.findings.map((x) => (x.id === key.id ? { ...clone(x), disclosure: true } : x)) };
    expect(run({ world: flagged }).disclosure).toEqual(["developments.1"]);
    const both = draftOf(stored, { trend: { text: "The share of checked results was higher, and Claude is one of the tools named.", chart: stored.trend.chart } });
    expect(run({ draft: both, world: flagged }).disclosure).toEqual(["developments.1", "trend"]);
    const fall = draftOf(stored, { didnt_hold: [{ finding_id: stored.didnt_hold[0]!.finding_id, text: "The journal posted a concern about data that Anthropic's team had shared." }] });
    expect(run({ draft: fall }).disclosure).toEqual(["didnt_hold.0"]);
  });

  it("counts the words of the model prose", () => {
    const issue = run();
    expect(issue.computed).toEqual(stored.computed);
    expect(issue.computed.development_count).toBe(stored.developments.length);
  });
});

// ── Refusals ──────────────────────────────────────────────────────────────────────────────────────

describe("what applyIssue() refuses", () => {
  const stored = issueOf(SAMPLE, SECOND);
  const free = withoutIssueCorrections(SAMPLE, SECOND);
  const codeOf = (fn: () => unknown): string => refused(fn).code;

  it("NOT_SATURDAY: a day that is no Saturday, before anything else", () => {
    for (const date of ["2026-10-30", "2026-11-01", "2026-11-02"]) {
      expect(codeOf(() => applyIssue(inputOf(free, stored, { date, draft: draftOf(stored, { date }), context: contextFor(date) })))).toBe("NOT_SATURDAY");
    }
    // A Saturday is not refused for that.
    expect(() => applyIssue(inputOf(free, stored, { force: true }))).not.toThrow();
  });

  it("DATE: a draft or a context that is for another date", () => {
    expect(codeOf(() => applyIssue(inputOf(free, stored, { draft: draftOf(stored, { date: FIRST }), force: true })))).toBe("DATE");
    expect(codeOf(() => applyIssue(inputOf(free, stored, { context: contextFor(FIRST), force: true })))).toBe("DATE");
  });

  it("NO_DAY: no day file or brief is stored for the date", () => {
    const world = { ...free, briefs: free.briefs.filter((b) => b.date !== SECOND) };
    const err = refused(() => applyIssue(inputOf(world, stored, { force: true })));
    expect(err.code).toBe("NO_DAY");
    expect(err.message).toContain(SECOND);
  });

  it("ISSUE_EXISTS: an issue D is stored and the run does not replace it", () => {
    expect(codeOf(() => applyIssue(inputOf(free, stored)))).toBe("ISSUE_EXISTS");
    expect(codeOf(() => applyIssue(inputOf(free, stored, { force: false })))).toBe("ISSUE_EXISTS");
    // With no issue stored there is nothing to replace, forced or not.
    const bare = rollbackIssue(free, SECOND).world;
    expect(applyIssue(inputOf(bare, stored)).replaced).toBe(false);
    expect(applyIssue(inputOf(bare, stored, { force: true })).replaced).toBe(false);
  });

  it("ISSUE_CORRECTED: a stored correction names the issue it would replace", () => {
    const err = refused(() => applyIssue(inputOf(SAMPLE, stored, { force: true })));
    expect(err.code).toBe("ISSUE_CORRECTED");
    expect(err.message).toContain("C-0003");
    expect(err.message).toContain(SECOND);
  });

  it("NO_FINDING: a development names a finding that is not stored", () => {
    const draft = draftOf(stored, { developments: [{ finding_id: "bio-2026-0999", text: "A made-up finding moved." }] });
    expect(codeOf(() => applyIssue(inputOf(free, stored, { draft, force: true })))).toBe("NO_FINDING");
  });

  it("NO_LEARN: the draft names a Learn piece that is not stored", () => {
    const draft = draftOf(stored, { learn: { id: "no-such-piece", new: null } });
    expect(codeOf(() => applyIssue(inputOf(free, stored, { draft, force: true })))).toBe("NO_LEARN");
  });

  it("TERM_EXISTS: a new term whose id is already in the glossary, or defined twice in the piece", () => {
    const known = SAMPLE.glossary[0]!;
    const same = withNew(stored, newPiece({ terms: [{ new: true, term: known.en.term, definition: "A definition the agent wrote again." }] }));
    expect(codeOf(() => applyIssue(inputOf(free, stored, { draft: same, force: true })))).toBe("TERM_EXISTS");
    const twice = withNew(stored, newPiece({ terms: [
      { new: true, term: "Lab notebook", definition: "A record of what a team did." }, { new: true, term: "lab notebook", definition: "The same record again." },
    ] }));
    expect(codeOf(() => applyIssue(inputOf(free, stored, { draft: twice, force: true })))).toBe("TERM_EXISTS");
  });

  it("ID_RANGE: every id from the title's own to its suffix -99 is taken", () => {
    const base = termIdOf("What a lab notebook is");
    const template = learnOf(SAMPLE, UNUSED);
    const taken = [base, ...Array.from({ length: 98 }, (_, k) => `${base}-${k + 2}`)].map((id) => ({ ...clone(template), id }));
    const world = { ...free, learn: [...free.learn!, ...taken] };
    expect(codeOf(() => applyIssue(inputOf(world, stored, { draft: withNew(stored, newPiece()), force: true })))).toBe("ID_RANGE");
  });

  it("SCHEMA: a record that does not parse, naming the place and never the value", () => {
    const err = refused(() => applyIssue(inputOf(free, stored, { publishedAt: "a secret that is no time", force: true })));
    expect(err.code).toBe("SCHEMA");
    expect(err.message).not.toContain("a secret");
  });

  it("STORED_INVALID: a result that fails the stored-record rules, with the rules' own issues", () => {
    const long = Array.from({ length: 120 }, () => "word").join(" ");
    const draft = draftOf(stored, { developments: stored.developments.map((d, k) => ({ finding_id: d.finding_id, text: k === 0 ? long : d.text.en })) });
    const err = refused(() => applyIssue(inputOf(free, stored, { draft, force: true })));
    expect(err.code).toBe("STORED_INVALID");
    expect(err.issues.length).toBeGreaterThan(0);
    expect(err.message).not.toContain("word word");
  });
});

// ── The Learn piece ───────────────────────────────────────────────────────────────────────────────

describe("a stored Learn piece", () => {
  const stored = issueOf(SAMPLE, SECOND);
  const free = withoutIssueCorrections(SAMPLE, SECOND);
  const naming = (id: string): DraftIssue => draftOf(stored, { learn: { id, new: null } });

  it("gains first_used D, and updated with it, when it had none: the file is written", () => {
    const before = learnOf(SAMPLE, UNUSED);
    expect(before.first_used).toBeNull();
    const out = applyIssue(inputOf(free, stored, { draft: naming(UNUSED), force: true }));
    expect(out.learn).toEqual({ ...before, first_used: SECOND, updated: SECOND });
    expect(out.learnIsNew).toBe(false);
    expect(out.learnWritten).toBe(true);
    expect(out.issue.learn).toBe(UNUSED);
    expect(out.world.learn!.find((p) => p.id === UNUSED)).toEqual(out.learn);
    expect(out.archiveIndex.learn.find((r) => r.id === UNUSED)).toMatchObject({ first_used: SECOND, corrected: false });
  });

  it("keeps an `updated` that is later than D (a removal rewrote the piece after)", () => {
    const later = { ...clone(learnOf(SAMPLE, UNUSED)), updated: "2026-11-05" };
    const world = { ...free, learn: free.learn!.map((p) => (p.id === UNUSED ? later : p)) };
    const out = applyIssue(inputOf(world, stored, { draft: naming(UNUSED), force: true }));
    expect(out.learn.first_used).toBe(SECOND);
    expect(out.learn.updated).toBe("2026-11-05");
  });

  it("is left exactly as it is when it was used before: not written, not changed", () => {
    const before = learnOf(SAMPLE, USED);
    expect(before.first_used).not.toBeNull();
    const out = applyIssue(inputOf(free, stored, { draft: naming(USED), force: true }));
    expect(out.learn).toBe(before);
    expect(out.learnWritten).toBe(false);
    expect(out.learnIsNew).toBe(false);
  });

  it("is written again when a forced replace rolled back its first use and the new issue names another piece", () => {
    // The stored issue used UNUSED on SECOND (first_used SECOND); the replacement names USED instead, so UNUSED goes back to unused and its file is restored.
    const used = { ...clone(learnOf(SAMPLE, UNUSED)), first_used: SECOND, updated: SECOND };
    const draft = draftOf(stored, { learn: { id: UNUSED, new: null } });
    const world = {
      ...free, learn: free.learn!.map((p) => (p.id === UNUSED ? used : p)),
      issues: free.issues!.map((x) => (x.id === SECOND ? { ...x, learn: UNUSED } : x)),
    };
    const out = applyIssue(inputOf(world, stored, { draft: draftOf(stored, { learn: { id: USED, new: null } }), force: true }));
    expect(out.learnRewritten).toEqual([learnOf(SAMPLE, UNUSED)]);
    expect(out.learn.id).toBe(USED);
    expect(out.learnWritten).toBe(false);
    // The same piece named again is not restored and then written: it is left out of learnRewritten and written as the new use.
    const again = applyIssue(inputOf(world, stored, { draft, force: true }));
    expect(again.learnRewritten).toEqual([]);
    expect(again.learn).toEqual(used);
    expect(again.learnWritten).toBe(false);
  });
});

describe("a new Learn piece", () => {
  const stored = issueOf(SAMPLE, SECOND);
  const free = withoutIssueCorrections(SAMPLE, SECOND);
  const run = (piece: DraftLearn, over: Partial<ApplyIssueInput> = {}) => applyIssue(inputOf(over.world ?? free, stored, { draft: withNew(stored, piece), force: true, ...over }));

  it("takes the id termIdOf() gives its title and the dates of the issue", () => {
    const out = run(newPiece());
    expect(out.learn.id).toBe("what-a-lab-notebook-is");
    expect(out.learn.id).toBe(termIdOf("What a lab notebook is"));
    expect([out.learn.published, out.learn.first_used, out.learn.updated]).toEqual([SECOND, SECOND, SECOND]);
    expect(out.learn.title).toEqual({ en: "What a lab notebook is", zh: null });
    expect(out.learnIsNew).toBe(true);
    expect(out.learnWritten).toBe(true);
    expect(out.issue.learn).toBe(out.learn.id);
  });

  it("gives a taken id a suffix: -2, then -3", () => {
    const taken = (id: string): LearnPiece => ({ ...clone(learnOf(SAMPLE, UNUSED)), id });
    const base = "what-a-lab-notebook-is";
    const two = { ...free, learn: [...free.learn!, taken(base)] };
    expect(run(newPiece(), { world: two }).learn.id).toBe(`${base}-2`);
    const three = { ...free, learn: [...free.learn!, taken(base), taken(`${base}-2`)] };
    expect(run(newPiece(), { world: three }).learn.id).toBe(`${base}-3`);
  });

  it("numbers its sources l1 to lN with how the run saw each address and the date they were added", () => {
    const evidence = { seen_as: { [normalizeUrl("https://arxiv.org/abs/2610.88888")]: "fetched" as const } };
    const second = {
      id: "l2", kind: "preprint" as const, title: "Another made-up preprint", publisher: "arXiv", affiliation: null, url: "https://arxiv.org/abs/2610.77777", doi: null, published_at: "2026-10-13",
    };
    const out = run(newPiece({ sources: [...newPiece().sources, second] }), { evidence });
    expect(out.learn.sources.map((s) => [s.id, s.seen_as, s.added])).toEqual([["l1", "fetched", SECOND], ["l2", "search", SECOND]]);
    // No evidence at all reads as the weakest way, "search".
    expect(run(newPiece(), { evidence: null }).learn.sources[0]!.seen_as).toBe("search");
  });

  it("defines each new term under the piece (first_learn, no first finding, first_date D) in the fields of the findings it is based on", () => {
    const base = findingOf(SAMPLE, stored.developments[0]!.finding_id);
    const out = run(newPiece({
      kind: "discovery", based_on: [base.id], text: TEXT_OF(38),
      terms: [{ new: true, term: "Lab notebook", definition: "A record of what a team did and saw." }, { new: false, id: SAMPLE.glossary[0]!.id }],
    }));
    expect(out.learn.terms).toEqual(["lab-notebook", SAMPLE.glossary[0]!.id]);
    const term = out.glossary!.terms.find((t) => t.id === "lab-notebook")!;
    expect(term).toEqual(Term.parse({
      id: "lab-notebook", en: { term: "Lab notebook", definition: "A record of what a team did and saw." }, zh: null, fields: [base.field],
      first_finding: null, first_learn: out.learn.id, first_date: SECOND,
    }));
    expect(out.glossary!.terms.map((t) => t.id)).toEqual([...SAMPLE.glossary.map((t) => t.id), "lab-notebook"].sort());
    expect(out.world.glossary.find((t) => t.id === "lab-notebook")).toEqual(term);
  });

  it("gives a term of a piece that is based on no finding every field", () => {
    const out = run(newPiece({ terms: [{ new: true, term: "Lab notebook", definition: "A record of what a team did and saw." }] }));
    expect(out.glossary!.terms.find((t) => t.id === "lab-notebook")!.fields).toEqual([...FIELDS]);
  });

  it("leaves the glossary alone (null) when it adds no term", () => {
    const out = run(newPiece({ terms: [{ new: false, id: SAMPLE.glossary[0]!.id }] }));
    expect(out.glossary).toBeNull();
    expect(out.world.glossary).toEqual(SAMPLE.glossary);
  });

  it("marks the piece as disclosing when its words name Anthropic or Claude, or a source is on an Anthropic host, or a finding it is based on discloses", () => {
    expect(run(newPiece()).learn.disclosure).toBe(false);
    expect(run(newPiece({ title: "What Claude does with a notebook" })).learn.disclosure).toBe(true);
    expect(run(newPiece({ text: `${TEXT_OF(20)}\n\nOne of the labs in this story is Anthropic.` })).learn.disclosure).toBe(true);
    const host = newPiece().sources[0]!;
    expect(run(newPiece({ sources: [{ ...host, kind: "lab_post", publisher: "Anthropic", url: "https://www.anthropic.com/research/notebooks" }] })).learn.disclosure).toBe(true);
    const id = stored.developments[0]!.finding_id;
    const flagged = { ...free, findings: free.findings.map((x) => (x.id === id ? { ...clone(x), disclosure: true } : x)) };
    expect(run(newPiece({ based_on: [id] }), { world: flagged }).learn.disclosure).toBe(true);
  });

  it("registers its sources under learn/<id> in the archive index, with the snapshot of an address first cited on D, and lists the piece and the issue", () => {
    const url = normalizeUrl("https://arxiv.org/abs/2610.88888");
    const snapshots: SnapshotHashes = { [url]: { sha256: "a".repeat(64), fetched_at: `${SECOND}T03:20:00+08:00` } };
    const out = run(newPiece(), { snapshots });
    expect(out.archiveIndex.urls[url]).toMatchObject({ first_cited: SECOND, refs: ["learn/what-a-lab-notebook-is"], sha256: "a".repeat(64) });
    expect(out.archiveIndex.learn.find((r) => r.id === "what-a-lab-notebook-is")).toEqual({ id: "what-a-lab-notebook-is", kind: "concept", published: SECOND, first_used: SECOND, corrected: false });
    expect(out.archiveIndex.issues.find((r) => r.id === SECOND)).toMatchObject({ format: "weekly", date: SECOND, development_count: stored.developments.length });
    expect(out.archiveIndex.learn.map((r) => r.id)).toEqual([...out.archiveIndex.learn.map((r) => r.id)].sort());
    // The day file's own row and the other editions are as they were.
    expect(out.archiveIndex.editions).toEqual(SAMPLE.archive!.editions);
  });

  it("changes no record it was given", () => {
    const frozen = deepFreeze(clone(free));
    expect(() => run(newPiece({ terms: [{ new: true, term: "Lab notebook", definition: "A record of what a team did." }] }), { world: frozen })).not.toThrow();
  });
});

// ── A forced replace and the pieces it takes out ──────────────────────────────────────────────────

describe("a forced replace", () => {
  const first = issueOf(SAMPLE, FIRST);
  const piece = learnOf(SAMPLE, first.learn!);
  const asDraft = (over: Partial<DraftLearn> = {}): DraftLearn => ({
    kind: piece.kind, title: piece.title.en, text: piece.text.en, based_on: piece.based_on, terms: [],
    sources: piece.sources.map(({ seen_as: _s, added: _a, ...s }) => s), ...over,
  });
  const evidence = { seen_as: Object.fromEntries(piece.sources.map((s) => [normalizeUrl(s.url), s.seen_as])) };
  /** The sample with the piece defining a term, as a Learn piece may (SPEC §4.9), and the term in the glossary. */
  const defining = (): StoredWorld => {
    const term = Term.parse({
      id: "lab-notebook", en: { term: "Lab notebook", definition: "A record of what a team did and saw." }, zh: null, fields: [findingOf(SAMPLE, piece.based_on[0]!).field],
      first_finding: null, first_learn: piece.id, first_date: FIRST,
    });
    return {
      ...SAMPLE, glossary: [...SAMPLE.glossary, term].sort((a, b) => (a.id < b.id ? -1 : 1)),
      learn: SAMPLE.learn!.map((p) => (p.id === piece.id ? { ...clone(p), terms: ["lab-notebook"] } : p)),
    };
  };
  const termDraft = { new: true as const, term: "Lab notebook", definition: "A record of what a team did and saw." };

  it("drops the piece only the old issue published, and a draft that names it by id then finds it gone (NO_LEARN)", () => {
    const draft = draftOf(first, { learn: { id: piece.id, new: null } });
    expect(refused(() => applyIssue(inputOf(SAMPLE, first, { draft, force: true }))).code).toBe("NO_LEARN");
  });

  it("writes the same piece again from a new draft: nothing is deleted, restored or written for it, and the terms come out the same", () => {
    const world = defining();
    const out = applyIssue(inputOf(world, first, { draft: withNew(first, asDraft({ terms: [termDraft] })), evidence, force: true }));
    expect(out.learn).toEqual(world.learn!.find((p) => p.id === piece.id));
    expect(out.learnDropped).toEqual([]);
    expect(out.learnWritten).toBe(false);
    expect(out.glossary).toBeNull();
    expect(out.world.glossary).toEqual(world.glossary);
    expect(out.issue).toEqual(first);
  });

  it("writes a changed piece (the file is replaced) and deletes the old piece when the title gives another id", () => {
    const world = defining();
    const changed = applyIssue(inputOf(world, first, { draft: withNew(first, asDraft({ text: `${piece.text.en}\n\nOne more sentence.`, terms: [termDraft] })), evidence, force: true }));
    expect(changed.learn.id).toBe(piece.id);
    expect(changed.learnWritten).toBe(true);
    expect(changed.learnDropped).toEqual([]);
    const renamed = applyIssue(inputOf(world, first, { draft: withNew(first, asDraft({ title: "A different title", terms: [] })), evidence, force: true }));
    expect(renamed.learn.id).toBe("a-different-title");
    expect(renamed.learnDropped).toEqual([piece.id]);
    expect(renamed.learnWritten).toBe(true);
    // The old piece's term goes with it, and so do its rows and references: the world holds no trace of the dropped piece.
    expect(renamed.glossary!.terms.some((t) => t.id === "lab-notebook")).toBe(false);
    expect(renamed.world.learn!.some((p) => p.id === piece.id)).toBe(false);
    expect(renamed.archiveIndex.learn.some((r) => r.id === piece.id)).toBe(false);
    expect(Object.values(renamed.archiveIndex.urls).some((e) => e.refs.includes(`learn/${piece.id}`))).toBe(false);
  });

  it("is refused while a correction names the issue or the piece it would drop", () => {
    const correction = (over: Record<string, unknown>) => Correction.parse({
      id: "C-0098", date: "2026-10-28", finding_id: null, edition_date: null, term_id: null, issue_id: null, learn_id: null, type: "correction", path: "title",
      before: { en: "Before.", zh: null }, after: { en: "After.", zh: null }, reason: { en: "A reason.", zh: null }, source_url: null, trigger: "editor", report_id: null, ...over,
    });
    for (const over of [{ issue_id: FIRST }, { learn_id: piece.id }]) {
      const world = { ...SAMPLE, corrections: [...SAMPLE.corrections, correction(over)] };
      expect(refused(() => applyIssue(inputOf(world, first, { draft: withNew(first, asDraft()), evidence, force: true }))).code).toBe("ISSUE_CORRECTED");
    }
  });
});

// ── rollbackIssue() ───────────────────────────────────────────────────────────────────────────────

describe("rollbackIssue()", () => {
  it("is a no-op on a first run: the same world and nothing dropped", () => {
    const out = rollbackIssue(SAMPLE, "2026-11-07");
    expect(out.world).toBe(SAMPLE);
    expect(out).toEqual({ world: SAMPLE, issuesDropped: [], learnDropped: [], learnRewritten: [], termsDropped: [] });
    const bare = { ...SAMPLE } as { issues?: unknown };
    delete bare.issues;
    expect(rollbackIssue(bare as StoredWorld, FIRST).issuesDropped).toEqual([]);
  });

  it("takes out the issue, the piece only it published and the piece's rows and source references", () => {
    const piece = learnOf(SAMPLE, issueOf(SAMPLE, FIRST).learn!);
    const out = rollbackIssue(SAMPLE, FIRST);
    expect(out.issuesDropped).toEqual([FIRST]);
    expect(out.learnDropped).toEqual([piece.id]);
    expect(out.learnRewritten).toEqual([]);
    expect(out.termsDropped).toEqual([]);
    expect(out.world.issues!.map((x) => x.id)).toEqual(SAMPLE.issues!.map((x) => x.id).filter((id) => id !== FIRST));
    expect(out.world.learn!.map((p) => p.id)).toEqual(SAMPLE.learn!.map((p) => p.id).filter((id) => id !== piece.id));
    expect(out.world.archive!.issues.some((r) => r.id === FIRST)).toBe(false);
    expect(out.world.archive!.learn.some((r) => r.id === piece.id)).toBe(false);
    const refsOf = (urls: Record<string, { refs: string[] }>): string[] => Object.values(urls).flatMap((e) => e.refs);
    expect(refsOf(SAMPLE.archive!.urls)).toContain(`learn/${piece.id}`);
    expect(refsOf(out.world.archive!.urls)).not.toContain(`learn/${piece.id}`);
    // An address only that piece cited is dropped from the index, and every other address is as it was.
    expect(Object.keys(out.world.archive!.urls)).toEqual(Object.keys(SAMPLE.archive!.urls).filter((u) => !piece.sources.some((s) => normalizeUrl(s.url) === u)));
    // The findings, briefs, corrections and the editions list are the same records.
    expect(out.world.findings).toBe(SAMPLE.findings);
    expect(out.world.briefs).toBe(SAMPLE.briefs);
    expect(out.world.corrections).toBe(SAMPLE.corrections);
    expect(out.world.archive!.editions).toEqual(SAMPLE.archive!.editions);
  });

  it("is itself a no-op on the world it returns", () => {
    const once = rollbackIssue(SAMPLE, FIRST);
    const twice = rollbackIssue(once.world, FIRST);
    expect(twice.world).toBe(once.world);
    expect(twice.issuesDropped).toEqual([]);
  });

  it("drops the terms the dropped piece first defined, and no other", () => {
    const piece = learnOf(SAMPLE, issueOf(SAMPLE, FIRST).learn!);
    const mine = Term.parse({ id: "lab-notebook", en: { term: "Lab notebook", definition: "A record." }, zh: null, fields: ["biology"], first_finding: null, first_learn: piece.id, first_date: FIRST });
    const other = Term.parse({ id: "field-note", en: { term: "Field note", definition: "A short record." }, zh: null, fields: ["biology"], first_finding: null, first_learn: USED, first_date: "2026-10-20" });
    const world = { ...SAMPLE, glossary: [...SAMPLE.glossary, mine, other].sort((a, b) => (a.id < b.id ? -1 : 1)) };
    const out = rollbackIssue(world, FIRST);
    expect(out.termsDropped).toEqual(["lab-notebook"]);
    expect(out.world.glossary.map((t) => t.id)).toEqual(world.glossary.map((t) => t.id).filter((id) => id !== "lab-notebook"));
    expect(out.world.glossary.find((t) => t.id === "field-note")).toBe(other);
  });

  describe("a stored piece the issue used first", () => {
    const issue = issueOf(SAMPLE, SECOND);
    /** The sample with the issue naming UNUSED, which it used first on SECOND. */
    const usedOn = (over: Partial<LearnPiece> = {}): StoredWorld => {
      const used = { ...clone(learnOf(SAMPLE, UNUSED)), first_used: SECOND, updated: SECOND, ...over };
      return {
        ...withoutIssueCorrections(SAMPLE, SECOND),
        learn: SAMPLE.learn!.map((p) => (p.id === UNUSED ? used : p)),
        issues: SAMPLE.issues!.map((x) => (x.id === SECOND ? { ...x, learn: UNUSED } : x)),
        archive: { ...SAMPLE.archive!, learn: SAMPLE.archive!.learn.map((r) => (r.id === UNUSED ? { ...r, first_used: SECOND } : r)) },
      };
    };

    it("goes back to unused: first_used null and updated back to published, written again (learnRewritten)", () => {
      const out = rollbackIssue(usedOn(), SECOND);
      expect(out.learnDropped).toEqual([]);
      expect(out.learnRewritten).toEqual([learnOf(SAMPLE, UNUSED)]);
      expect(out.learnRewritten[0]!.first_used).toBeNull();
      expect(out.learnRewritten[0]!.updated).toBe(out.learnRewritten[0]!.published);
      expect(out.world.learn!.find((p) => p.id === UNUSED)).toBe(out.learnRewritten[0]);
      expect(out.world.archive!.learn.find((r) => r.id === UNUSED)!.first_used).toBeNull();
      expect(out.world.issues!.some((x) => x.id === SECOND)).toBe(false);
    });

    it("puts `updated` back to the newest date of a removal that rewrote the piece, not below it", () => {
      const removal = Correction.parse({
        id: "C-0097", date: "2026-11-02", finding_id: null, edition_date: null, term_id: null, issue_id: null, learn_id: UNUSED, type: "removed", path: "title",
        before: { en: "Before.", zh: null }, after: { en: "[removed]", zh: null }, reason: { en: "The text named a method we should not publish.", zh: null },
        source_url: null, trigger: "editor", report_id: null,
      });
      const world = { ...usedOn({ updated: "2026-11-02" }), corrections: [...withoutIssueCorrections(SAMPLE, SECOND).corrections, removal] };
      expect(rollbackIssue(world, SECOND).learnRewritten[0]!.updated).toBe("2026-11-02");
    });

    it("is not rewritten when it was used on another day: only a piece the issue used first is reset", () => {
      const out = rollbackIssue(usedOn({ first_used: "2026-10-27", updated: "2026-10-27" }), SECOND);
      expect(out.learnRewritten).toEqual([]);
      expect(out.learnDropped).toEqual([]);
    });

    it("keeps the first use another issue made later: first_used is that issue's date", () => {
      const later = { ...clone(issue), id: "2026-11-07", date: "2026-11-07", learn: UNUSED, ladder: [], didnt_hold: [] };
      const world = { ...usedOn(), issues: [later, ...usedOn().issues!] };
      const out = rollbackIssue(world, SECOND);
      expect(out.learnRewritten[0]!.first_used).toBe("2026-11-07");
      expect(out.learnRewritten[0]!.updated).toBe("2026-11-07");
    });

    it("does not drop a piece published on D that another issue names, but gives it that issue's first use", () => {
      const later = { ...clone(issue), id: "2026-11-07", date: "2026-11-07", learn: UNUSED, ladder: [], didnt_hold: [] };
      const world = { ...usedOn({ published: SECOND }), issues: [later, ...usedOn().issues!] };
      const out = rollbackIssue(world, SECOND);
      expect(out.learnDropped).toEqual([]);
      expect(out.learnRewritten[0]).toMatchObject({ id: UNUSED, published: SECOND, first_used: "2026-11-07", updated: "2026-11-07" });
    });
  });

  describe("what it refuses (ISSUE_CORRECTED)", () => {
    const correction = (over: Record<string, unknown>) => Correction.parse({
      id: "C-0096", date: "2026-11-04", finding_id: null, edition_date: null, term_id: null, issue_id: null, learn_id: null, type: "correction", path: "title",
      before: { en: "Before.", zh: null }, after: { en: "After.", zh: null }, reason: { en: "A reason.", zh: null }, source_url: null, trigger: "editor", report_id: null, ...over,
    });

    it("a correction names the issue", () => {
      const err = refused(() => rollbackIssue(SAMPLE, SECOND));
      expect(err.code).toBe("ISSUE_CORRECTED");
      expect(err.message).toContain("C-0003");
    });

    it("a correction names the piece it would drop, or a term it would drop", () => {
      const piece = learnOf(SAMPLE, issueOf(SAMPLE, FIRST).learn!);
      const world = { ...SAMPLE, corrections: [...SAMPLE.corrections, correction({ learn_id: piece.id })] };
      expect(refused(() => rollbackIssue(world, FIRST)).code).toBe("ISSUE_CORRECTED");
      const mine = Term.parse({ id: "lab-notebook", en: { term: "Lab notebook", definition: "A record." }, zh: null, fields: ["biology"], first_finding: null, first_learn: piece.id, first_date: FIRST });
      const withTerm = { ...SAMPLE, glossary: [...SAMPLE.glossary, mine].sort((a, b) => (a.id < b.id ? -1 : 1)), corrections: [...SAMPLE.corrections, correction({ term_id: "lab-notebook", path: "definition" })] };
      expect(refused(() => rollbackIssue(withTerm, FIRST)).code).toBe("ISSUE_CORRECTED");
    });

    it("a correction of a piece that stays (used before D) or of another issue does not refuse", () => {
      const world = { ...SAMPLE, corrections: [...SAMPLE.corrections, correction({ learn_id: USED }), correction({ id: "C-0095", issue_id: "2026-so-far" })] };
      expect(() => rollbackIssue(world, FIRST)).not.toThrow();
    });
  });

  it("changes no record it was given", () => {
    const frozen = deepFreeze(clone(SAMPLE));
    expect(() => rollbackIssue(frozen, FIRST)).not.toThrow();
    expect(frozen).toEqual(SAMPLE);
  });
});
