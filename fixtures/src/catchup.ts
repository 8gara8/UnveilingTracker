// A small catch-up folder for `scripts/catchup.ts` and its tests (SPEC §8.14, §3, §4.12 "Fixtures and tests"): two SAMPLE finding files, one Learn
// piece, the special issue's text and a sample `decided.md`, written to `fixtures/catchup/` in the layout of `seed/catchup/`. The text is invented:
// no real paper, lab or result. The pages the two findings cite are in `fixtures/feeds/pages/` (`catchup-paper.html`, `catchup-preprint.html`) and
// answer through `UT_FIXTURE_FEEDS`, with a missing page and a post that answers a login wall for the tests that need them.
//
//   findings/2026-03-02-01.json  biology: a peer-reviewed paper (Checked by peer review, major); it defines one new term
//   findings/2026-03-09-01.json  physics: a preprint (Preprint, notable); it cites the arXiv page the Learn piece cites
//   learn/why-a-preprint-is-not-yet-checked.json  a concept card on the preprint
//   issue.json                   the special issue's text: both findings as developments, the card as its Learn piece
//   decided.md                   the saved decisions: Drop (JL's answer), both rows Keep, one row Drop
//
// `catchUpSet()` returns the plain objects, deep-copied, for a test to change; `catchupOutputs()` is the generator `build.ts` runs.
// New for this project; Cyber has no catch-up.

import { jsonText } from "../../lib/json";
import { CatchUpFinding, CatchUpIssue, CatchUpLearn } from "../../lib/schema/catchup";
import type { Output } from "./build";

export const CATCHUP_DIR = "fixtures/catchup";

/** The pages the findings cite. A DOI and an arXiv id from the invented blocks (the 99 block), so no real page can answer to them. */
export const PAPER_URL = "https://journals.plos.org/plosone/article/ut-sample-catchup-0001";
export const PAPER_DOI = "10.1371/ut-sample-catchup-0001";
export const PREPRINT_URL = "https://arxiv.org/abs/2602.99011";
export const PREPRINT_ARXIV = "2602.99011";
/** A page that answers 404 (`fixtures/feeds/index.json`), and a post on X that answers a login wall. */
export const MISSING_URL = "https://journals.plos.org/plosone/article/ut-sample-catchup-missing";
export const POST_URL = "https://x.com/ut_sample_wren/status/99900021";

/** The pages of the result that fell (`withFall()`): its paper, and the journal's retraction notice, which PLOS files under `notice`, not `paper`. */
export const FALL_PAPER_URL = "https://journals.plos.org/plosone/article/ut-sample-catchup-0002";
export const FALL_PAPER_DOI = "10.1371/ut-sample-catchup-0002";
export const FALL_NOTICE_URL = "https://journals.plos.org/plosone/article/ut-sample-catchup-0002-retraction";

export const FILE_BIO = "2026-03-02-01";
export const FILE_PHYS = "2026-03-09-01";
export const FILE_FALL = "2026-04-06-01";
export const LEARN_SLUG = "why-a-preprint-is-not-yet-checked";

/** One finding file as plain data: a test changes it and writes it back. */
export type FindingData = Record<string, any>;

/** The first finding file: a paper, Checked by peer review. */
export function findingBio(): FindingData {
  return {
    longlist_id: "L-001",
    field: "biology",
    subfield: "drugs",
    kind: "result",
    title: "SAMPLE: A model proposes an antibiotic that works in mice",
    explainer: {
      found: "A model proposed a new antibiotic. It cleared a drug-resistant skin infection in 8 of 10 mice. The team made and tested 40 of the model's top molecules.",
      matters: "Antimicrobial resistance makes some infections hard to treat, so doctors need new antibiotics. The next step is a safety trial in people.",
      ai_helped: "Verran Research built Verran Design, which ranks molecules by their chance of killing resistant bacteria. People made and tested every molecule.",
      how_sure: "Checked. PLOS ONE published the paper after peer review. Verran Research, which built the model, helped write it, and no other lab has repeated the tests.",
      background: "Computers can now rank huge lists of molecules before anyone makes one.",
      could_lead: "If later trials go well, it could become a treatment. Other labs must repeat the tests first.",
    },
    go_deeper: ["s1"],
    ai: {
      role: "ai_proposed",
      confidence: "claimed",
      systems: [{ name: "Verran Design", maker: "Verran Research" }],
      evidence: [{
        source_id: "s1",
        quote: "Our model, Verran Design, ranked about 12 million molecules for their chance of killing drug-resistant bacteria",
        from_claimant: true,
      }],
    },
    significance: "major",
    big_if_holds: null,
    ledger_frame: null,
    rung_history: [{ rung: "checked", date: "2026-03-02", source_id: "s1", route: "peer_review", checks: [], note: null }],
    sources: [{
      id: "s1", kind: "paper", title: "SAMPLE: A model proposes an antibiotic that clears resistant infections in mice", publisher: "PLOS ONE", affiliation: null,
      url: PAPER_URL, doi: PAPER_DOI, published_at: "2026-03-02T22:00:00+08:00",
    }],
    reactions: [],
    artefacts: { doi: [PAPER_DOI], arxiv: [], lean: [], trial: [], pdb: [], released: [] },
    figure: null,
    who: [{ name: "Verran Research (SAMPLE)", ror: null }],
    terms: [{ new: true, term: "antimicrobial resistance", definition: "When germs survive the medicines that used to kill them." }],
    related: [],
    first_published: "2026-03-02",
  };
}

/** The second finding file: a preprint, so Preprint, and notable. */
export function findingPhys(): FindingData {
  return {
    longlist_id: "L-002",
    field: "physics",
    subfield: "condensed-matter",
    kind: "result",
    title: "SAMPLE: A network proposes structures and seven of twenty hold their shape",
    explainer: {
      found: "A network proposed 300 candidate structures. The team made 20 of them in the lab. Seven of the 20 held the predicted shape.",
      matters: "Finding new materials by trial and error takes years. A method that proposes good candidates could shorten the search for a better material.",
      ai_helped: "Sample Lab built Sample Network and trained it on known structures. The network proposed every candidate. People chose which ones to make and measured each one.",
      how_sure: "Preprint. Sample Lab posted the work on arXiv, and no journal has reviewed it. No other lab has repeated it.",
      background: "A structure is the pattern in which atoms sit, and it decides how a material behaves.",
      could_lead: "If the method holds up, it could help labs find better materials sooner.",
    },
    go_deeper: ["s1"],
    ai: {
      role: "ai_proposed",
      confidence: "claimed",
      systems: [{ name: "Sample Network", maker: "Sample Lab" }],
      evidence: [{ source_id: "s1", quote: "It proposed 300 candidates, and the team made 20 of them in the lab", from_claimant: true }],
    },
    significance: "notable",
    big_if_holds: null,
    ledger_frame: null,
    rung_history: [{ rung: "preprint", date: "2026-03-09", source_id: "s1", route: null, checks: [], note: null }],
    sources: [{
      id: "s1", kind: "preprint", title: "SAMPLE: A network proposes new structures that hold their shape", publisher: "arXiv", affiliation: null,
      url: PREPRINT_URL, doi: null, published_at: "2026-03-09T20:00:00+08:00",
    }],
    reactions: [],
    artefacts: { doi: [], arxiv: [PREPRINT_ARXIV], lean: [], trial: [], pdb: [], released: [] },
    figure: null,
    who: [{ name: "Sample Lab (SAMPLE)", ror: null }],
    terms: [],
    related: [],
    first_published: "2026-03-09",
  };
}

/**
 * A third finding file, not in the base set (`withFall()` adds it): a paper that was Checked by peer review and then retracted, so the
 * special issue lists it among the results that did not hold. Its two pages are `catchup-fall-paper.html` and `catchup-fall-notice.html`.
 */
export function findingFall(): FindingData {
  return {
    longlist_id: "L-005",
    field: "chemistry",
    subfield: "catalysis",
    kind: "result",
    title: "SAMPLE: A model proposes a catalyst, then the journal retracts the paper",
    explainer: {
      found: "A model proposed a catalyst for splitting water. The team made 12 of its top picks, and 5 of the 12 worked as well as the best known catalyst. The journal later retracted the paper.",
      matters: "Cheaper catalysts could lower the cost of clean hydrogen fuel. The claim no longer stands.",
      ai_helped: "Sample Lab built Sample Catalyst Model, which ranks materials by their chance of working. People made and tested every material.",
      how_sure: "Retracted. PLOS ONE published the paper after peer review. The journal then retracted it after the authors reported a measurement error. Sample Lab, which built the model, wrote it.",
      background: "A catalyst is a material that speeds up a reaction without being used up.",
      could_lead: "Nothing may follow from this result unless another team repeats the work.",
    },
    go_deeper: ["s1"],
    ai: {
      role: "ai_proposed",
      confidence: "claimed",
      systems: [{ name: "Sample Catalyst Model", maker: "Sample Lab" }],
      evidence: [{ source_id: "s1", quote: "Our model, Sample Catalyst Model, ranked about 3,000 materials", from_claimant: true }],
    },
    significance: "notable",
    big_if_holds: null,
    ledger_frame: null,
    rung_history: [
      { rung: "checked", date: "2026-04-06", source_id: "s1", route: "peer_review", checks: [], note: null },
      { rung: "retracted", date: "2026-05-11", source_id: "s2", route: null, checks: [], note: "The journal retracted the paper after the authors reported a measurement error." },
    ],
    sources: [
      {
        id: "s1", kind: "paper", title: "SAMPLE: A model proposes a catalyst that splits water as well as the best known one", publisher: "PLOS ONE", affiliation: null,
        url: FALL_PAPER_URL, doi: FALL_PAPER_DOI, published_at: "2026-04-06T22:00:00+08:00",
      },
      {
        id: "s2", kind: "notice", title: "SAMPLE: Retraction: A model proposes a catalyst that splits water as well as the best known one", publisher: "PLOS ONE", affiliation: null,
        url: FALL_NOTICE_URL, doi: null, published_at: "2026-05-11T22:00:00+08:00",
      },
    ],
    reactions: [],
    artefacts: { doi: [FALL_PAPER_DOI], arxiv: [], lean: [], trial: [], pdb: [], released: [] },
    figure: null,
    who: [{ name: "Sample Lab (SAMPLE)", ror: null }],
    terms: [{ new: true, term: "catalyst", definition: "A material that speeds up a reaction without being used up." }],
    related: [],
    first_published: "2026-04-06",
  };
}

/** The Learn piece: a concept card on the preprint the second finding is. */
export function learnPreprint(): Record<string, any> {
  return {
    kind: "concept",
    title: "Why a preprint is not yet checked",
    text: [
      "A preprint is a research paper that its authors post online before any journal has reviewed it. Anyone can read it the day it appears. That speed is useful, because other scientists can start testing the idea at once.",
      "The cost is that nobody outside the team has checked the work yet. In a journal, other experts read the paper first and ask hard questions. They may find a mistake, or ask for another test. A preprint skips that step, so its claims are still only claims.",
      "This tracker marks a preprint with its own rung, below Checked. The label says one thing: the authors have said it, and no one else has confirmed it. Many preprints later pass peer review. Some change a lot on the way. A few are withdrawn.",
      "Take the sample network that proposed 300 structures. Its team made 20 of them and saw seven hold the shape the network predicted. That is a real result to report. It does not yet show that the method works for other teams or other materials. Another lab would have to repeat it, or a journal would have to review it.",
      "When you read a preprint, look for three things. Ask who wrote it and who paid for it. Ask whether the data and code are released, so others can rerun them. Ask whether anyone outside the team has said they checked the result.",
      "None of these questions proves anything alone. Together they tell you how much weight to give the claim today, and what would raise it tomorrow.",
    ].join("\n\n"),
    based_on: [`cu:${FILE_PHYS}`],
    sources: [{
      id: "l1", kind: "preprint", title: "SAMPLE: A network proposes new structures that hold their shape", publisher: "arXiv", affiliation: null,
      url: PREPRINT_URL, doi: null, published_at: "2026-03-09T20:00:00+08:00",
    }],
    terms: [],
  };
}

/** The special issue's text: both findings as developments, the most important first. */
export function issueSpecial(): Record<string, any> {
  return {
    id: "2026-so-far",
    week: "This special issue catches up on 2026 so far. It lists results from earlier in the year that the daily briefs did not cover. Each one was checked against its own records before it was added.",
    developments: [
      {
        ref: `cu:${FILE_BIO}`,
        text: "In March a team used an AI model to propose a new antibiotic. A journal published the paper after peer review. The team's own tests found that it cleared a drug-resistant infection in mice.",
      },
      {
        ref: `cu:${FILE_PHYS}`,
        text: "A team posted a preprint on a network that proposes new structures. Some of the structures it proposed held their predicted shape in the lab. No journal has reviewed the work yet.",
      },
    ],
    trend: {
      text: "The Pace line shows how often papers in leading journals name AI methods. It has risen over the last few years. Only findings at Checked or above are counted in it.",
      chart: "pace",
    },
    learn: LEARN_SLUG,
    didnt_hold: [],
  };
}

/** The saved decisions, as `docs/reports/catchup/decided.md` writes them: JL's answer, then the table of marks. */
export function decidedText(answer: "Keep" | "Drop" = "Drop"): string {
  return [
    "# SAMPLE decisions on the catch-up shortlist",
    "",
    "A sample of `docs/reports/catchup/decided.md`, invented for tests.",
    "",
    `Non-AI Landmarks answer: ${answer}`,
    "",
    "| ID | Title | Field, date | Rung, route | Would be | Mark |",
    "|---|---|---|---|---|---|",
    "| L-001 | SAMPLE: A model proposes an antibiotic that works in mice | biology, 2026-03-02 | checked, peer_review | major | **Keep** |",
    "| L-002 | SAMPLE: A network proposes structures and seven of twenty hold their shape | physics, 2026-03-09 | preprint | notable | **Keep** |",
    "| L-003 | SAMPLE: A result with no AI role | earth, 2026-04-01 | checked, peer_review | landmark | Drop. No AI role. |",
    "| L-004 | SAMPLE: A result that is not yet marked | social, 2026-05-01 | preprint | notable | |",
    "",
  ].join("\n");
}

/** The whole folder as plain data, deep-copied: finding files by stem, Learn files by slug, the issue, `decided.md`. */
export interface CatchUpSet {
  findings: Record<string, FindingData>;
  learn: Record<string, Record<string, any>>;
  issue: Record<string, any>;
  decided: string;
}

/**
 * `set` with the result that fell added (a file, its development after the others, its `didnt_hold` entry and its longlist row marked Keep), for the tests
 * that need a retracted finding. `catchUpSet()` has none, so the base fixtures stay the two findings of the sample.
 */
export function withFall(set: CatchUpSet): CatchUpSet {
  set.findings[FILE_FALL] = findingFall();
  set.issue.developments.push({
    ref: `cu:${FILE_FALL}`,
    text: "In April a team used a model to propose a catalyst, and a journal published the paper. In May the journal retracted it after the authors reported an error in a measurement.",
  });
  set.issue.didnt_hold = [{ ref: `cu:${FILE_FALL}`, text: "The journal retracted the catalyst paper in May, after the authors reported a measurement error." }];
  set.decided = set.decided.replace(/\n$/, "\n| L-005 | SAMPLE: A model proposes a catalyst, then the journal retracts the paper | chemistry, 2026-04-06 | retracted | notable | **Keep** |\n");
  return set;
}

export function catchUpSet(): CatchUpSet {
  return {
    findings: { [FILE_BIO]: findingBio(), [FILE_PHYS]: findingPhys() },
    learn: { [LEARN_SLUG]: learnPreprint() },
    issue: issueSpecial(),
    decided: decidedText("Drop"),
  };
}

/** The files `fixtures:gen` writes: each JSON one parsed with its schema (so a mistake here fails the build, and keys follow the schema's order). */
export function catchupOutputs(): Output[] {
  const set = catchUpSet();
  return [
    ...Object.entries(set.findings).map(([stem, value]) => ({ path: `${CATCHUP_DIR}/findings/${stem}.json`, text: jsonText(value, CatchUpFinding) })),
    ...Object.entries(set.learn).map(([slug, value]) => ({ path: `${CATCHUP_DIR}/learn/${slug}.json`, text: jsonText(value, CatchUpLearn) })),
    { path: `${CATCHUP_DIR}/issue.json`, text: jsonText(set.issue, CatchUpIssue) },
    { path: `${CATCHUP_DIR}/decided.md`, text: set.decided },
  ];
}
