// The findings the R2 sample adds (SPEC §7 "Site tests (R2)", §4.12 routes): one table of invented sources and one of finding specs,
// kept apart from `site-r2.ts` (the builder) and `site-r2-text.ts` (the issues' and Learn pieces' prose). Every finding is invented and
// says so: a title starts with SAMPLE, a person's name ends with (SAMPLE), and each address is on an invented path of a host the allow
// lists hold for its kind. Everything here is English only (`zh` null): the R2 records are written by the English morning, and the Chinese comes with P6 (§10 P6).
//
// The findings are filed in day files (`first_brief` the filing date), never seeded, so a rung entry is `by` "agent" and a source is
// seen as pack, fetched or search. The two catch-up findings are the exception (`catch_up` true, `first_brief` null, entries `by`
// "catch_up", SPEC §4.16). A spec lists every rung entry the finding ever gets, each with the `recorded` date of the edition that wrote it
// and a `variant` (a stored entry that only the busy sample holds, or only the quiet one); `site-r2.ts` cuts a spec down to what was
// stored on a given date and in a given sample.
//
// New for this project; no Cyber counterpart.

import type { AiRole, FieldId, Rung, RungRoute, SourceKind } from "../../lib/vocab";

/** Which of the two generated folders holds a thing: both, the busy sample (`fixtures/site-content/`) or the quiet one (`fixtures/site-quiet/`). */
export type Variant = "both" | "busy" | "quiet";

/** One invented page, as a finding cites it. */
export interface R2Source {
  readonly url: string;
  readonly kind: SourceKind;
  readonly title: string;
  readonly publisher: string;
  /** A post's person's institution; null on every other kind. */
  readonly affiliation: string | null;
  readonly doi: string | null;
  readonly published_at: string;
}

export const R2_SOURCES = {
  // math-2026-0153: the big claim, then the curator's list
  "prime-preprint": {
    url: "https://arxiv.org/abs/2610.99301", kind: "preprint", publisher: "arXiv", affiliation: null, doi: null, published_at: "2026-10-19T08:00:00+08:00",
    title: "SAMPLE: A proof of an old problem about prime numbers, found by Corvid Prover",
  },
  "prime-curator": {
    url: "https://www.erdosproblems.com/ut-sample-0301", kind: "checker", publisher: "Erdos Problems", affiliation: null, doi: null,
    published_at: "2026-10-29T10:00:00+08:00", title: "SAMPLE: Erdos Problems list entry for the prime problem, marked solved",
  },
  // bio-2026-0154
  "plastic-preprint": {
    url: "https://www.biorxiv.org/content/10.1101/2026.10.20.990154v1", kind: "preprint", publisher: "bioRxiv", affiliation: null, doi: "10.1101/2026.10.20.990154",
    published_at: "2026-10-20T08:00:00+08:00", title: "SAMPLE: An AI-designed protein that breaks down a common plastic",
  },
  "plastic-paper": {
    url: "https://www.science.org/doi/10.1126/ut-sample.0154", kind: "paper", publisher: "Science", affiliation: null, doi: "10.1126/ut-sample.0154",
    published_at: "2026-10-22T23:00:00+08:00", title: "SAMPLE: An AI-designed protein breaks down a common plastic",
  },
  "plastic-second": {
    url: "https://link.springer.com/article/10.1007/ut-sample-0155", kind: "paper", publisher: "Sample Biochemistry Letters", affiliation: null,
    doi: "10.1007/ut-sample-0155", published_at: "2026-11-02T23:00:00+08:00", title: "SAMPLE: A second lab repeats the plastic tests on its own protein samples",
  },
  // soc-2026-0155
  "school-paper": {
    url: "https://link.springer.com/article/10.1007/ut-sample-0156", kind: "paper", publisher: "Sample Education Review", affiliation: null,
    doi: "10.1007/ut-sample-0156", published_at: "2026-10-21T23:00:00+08:00", title: "SAMPLE: A new reading policy and test scores in eleven school districts",
  },
  "school-notice": {
    url: "https://link.springer.com/article/10.1007/ut-sample-0157", kind: "notice", publisher: "Sample Education Review", affiliation: null,
    doi: "10.1007/ut-sample-0157", published_at: "2026-10-30T10:00:00+08:00", title: "SAMPLE: Expression of concern about a reading policy study",
  },
  // earth-2026-0156: the Breaking finding
  "storm-paper": {
    url: "https://www.nature.com/articles/nature-ut-sample-0156", kind: "paper", publisher: "Nature", affiliation: null, doi: "10.1038/nature-ut-sample-0156",
    published_at: "2026-10-26T23:00:00+08:00", title: "SAMPLE: An AI model forecasts where storms reach land two days earlier",
  },
  // phys-2026-0157
  "laser-paper": {
    url: "https://www.science.org/doi/10.1126/ut-sample.0157", kind: "paper", publisher: "Science", affiliation: null, doi: "10.1126/ut-sample.0157",
    published_at: "2026-10-27T23:00:00+08:00", title: "SAMPLE: An AI system tunes a small laser by itself and doubles its output",
  },
  // chem-2026-0158 (busy)
  "battery-paper": {
    url: "https://link.springer.com/article/10.1007/ut-sample-0158", kind: "paper", publisher: "Eastvale Journal of Materials", affiliation: null,
    doi: "10.1007/ut-sample-0158", published_at: "2026-11-01T23:00:00+08:00", title: "SAMPLE: An AI-picked material that stores more charge in a small battery",
  },
  // hum-2026-0159 (busy): a Landmark made without AI
  "script-paper": {
    url: "https://www.nature.com/articles/nature-ut-sample-0159", kind: "paper", publisher: "Nature", affiliation: null, doi: "10.1038/nature-ut-sample-0159",
    published_at: "2026-11-02T23:00:00+08:00", title: "SAMPLE: New tests date a long-lost manuscript to the ninth century",
  },
  "script-post-anselm": {
    url: "https://bsky.app/profile/ut-sample-anselm.bsky.social/post/3sample00000d", kind: "post", publisher: "Anselm Placeholder (SAMPLE)",
    affiliation: "Ravenhurst University", doi: null, published_at: "2026-11-03T09:00:00+08:00",
    title: "SAMPLE: Post by Anselm Placeholder on the manuscript dating",
  },
  "script-post-ines": {
    url: "https://mathstodon.xyz/@ut_sample_ines/115100000000000004", kind: "post", publisher: "Ines Example (SAMPLE)",
    affiliation: "Coldwater Institute", doi: null, published_at: "2026-11-03T11:00:00+08:00",
    title: "SAMPLE: Post by Ines Example on the manuscript dating",
  },
  // phys-2026-0160 (busy)
  "fusion-paper": {
    url: "https://www.science.org/doi/10.1126/ut-sample.0160", kind: "paper", publisher: "Science", affiliation: null, doi: "10.1126/ut-sample.0160",
    published_at: "2026-11-03T23:00:00+08:00", title: "SAMPLE: An AI controller keeps a hot gas steady for twice as long",
  },
  // bio-2026-0161: catch-up finding 1
  "malaria-paper": {
    url: "https://www.nature.com/articles/nature-ut-sample-0161", kind: "paper", publisher: "Nature", affiliation: null, doi: "10.1038/nature-ut-sample-0161",
    published_at: "2026-03-12T23:00:00+08:00", title: "SAMPLE: An AI model predicts the shape of a malaria protein",
  },
  // soc-2026-0162: catch-up finding 2, later disputed
  "hiring-paper": {
    url: "https://link.springer.com/article/10.1007/ut-sample-0162", kind: "paper", publisher: "Sample Labour Review", affiliation: null,
    doi: "10.1007/ut-sample-0162", published_at: "2026-05-14T23:00:00+08:00", title: "SAMPLE: A large study finds hiring ads favour younger applicants",
  },
  "hiring-notice": {
    url: "https://link.springer.com/article/10.1007/ut-sample-0163", kind: "notice", publisher: "Sample Labour Review", affiliation: null,
    doi: "10.1007/ut-sample-0163", published_at: "2026-08-30T10:00:00+08:00", title: "SAMPLE: Expression of concern about the hiring ads study",
  },
  // hum-2026-0163: the quiet sample's one Watch finding
  "letters-statement": {
    url: "https://www.fernhill-sample.edu/news/ut-sample-letters-archive", kind: "statement", publisher: "Fernhill University", affiliation: null, doi: null,
    published_at: "2026-11-02T21:00:00+08:00", title: "SAMPLE: Fernhill University says an AI tool sorted its archive of old letters",
  },
  // the Learn pieces' own sources
  "learn-malaria": {
    url: "https://www.ravenhurst-sample.edu/news/ut-sample-malaria-protein", kind: "statement", publisher: "Ravenhurst University", affiliation: null, doi: null,
    published_at: "2026-03-12T21:00:00+08:00", title: "SAMPLE: Ravenhurst University explains how its AI model read a malaria protein",
  },
  "learn-plastic": {
    url: "https://www.larkspur-sample.edu/news/ut-sample-plastic-protein", kind: "statement", publisher: "Larkspur Lab", affiliation: null, doi: null,
    published_at: "2026-10-22T21:00:00+08:00", title: "SAMPLE: Larkspur Lab explains its AI-designed plastic protein",
  },
  "learn-preprint": {
    url: "https://arxiv.org/abs/2610.99302", kind: "preprint", publisher: "arXiv", affiliation: null, doi: null, published_at: "2026-10-12T08:00:00+08:00",
    title: "SAMPLE: A preprint that later changed after review",
  },
} as const satisfies Record<string, R2Source>;
export type R2SourceKey = keyof typeof R2_SOURCES;

/** One rung entry a finding ever gets, in order; `recorded` is the date of the edition whose run wrote it. */
export interface R2Rung {
  readonly rung: Rung;
  /** The event's own date. */
  readonly date: string;
  readonly recorded: string;
  readonly source: R2SourceKey;
  /** `undefined` leaves the key out (an entry recorded before R1 has none, so `legacyRoute()` maps it, SPEC §4.3); null is a rung with no route. */
  readonly route: RungRoute | null | undefined;
  readonly note: string | null;
  readonly variant: Variant;
}

/** What a day file lists for a finding on a date: a new item, or a returning one with its update words. */
export interface R2Day {
  readonly date: string;
  /** null on the filing date (a new item); the update words of a returning item. */
  readonly update: string | null;
  readonly variant: Variant;
}

export interface R2Finding {
  readonly id: string;
  /** What the sample's notes call it, for `R2_IDS`. */
  readonly role: string;
  readonly field: FieldId;
  readonly subfield: string;
  readonly significance: "landmark" | "major" | "notable" | "watch";
  readonly title: string;
  readonly explainer: {
    readonly found: string;
    readonly matters: string;
    /** null exactly when the finding has no AI role. */
    readonly ai_helped: string | null;
    readonly how_sure: string;
    readonly background: string;
    readonly could_lead: string;
  };
  readonly big_if_holds: string | null;
  readonly ai: {
    readonly role: AiRole;
    readonly system: { readonly name: string; readonly maker: string } | null;
    readonly evidence: { readonly source: R2SourceKey; readonly quote: string } | null;
  };
  readonly who: string;
  /** Every source the finding ever cites, in id order (`s1`, `s2`, ...), each with the date its edition added it. */
  readonly sources: readonly { readonly key: R2SourceKey; readonly added: string; readonly seen: "pack" | "fetched" | "search"; readonly variant: Variant }[];
  readonly go_deeper: readonly R2SourceKey[];
  readonly rungs: readonly R2Rung[];
  /** The day files that list the finding: the first is the filing (`first_brief`); a catch-up finding has none. */
  readonly days: readonly R2Day[];
  /** A named person's own post about the finding (a `post` source of the finding): the quote is verbatim from it. */
  readonly reactions?: readonly { readonly source: R2SourceKey; readonly quote: string }[];
  readonly first_published: string;
  readonly catch_up: boolean;
  /** The sample the finding belongs to. */
  readonly variant: Variant;
}

const L = (key: R2SourceKey, added: string, seen: "pack" | "fetched" | "search" = "pack", variant: Variant = "both") => ({ key, added, seen, variant });

export const R2_FINDINGS: readonly R2Finding[] = [
  {
    id: "math-2026-0153", role: "bigClaim", field: "mathematics", subfield: "number-theory", significance: "notable",
    title: "SAMPLE: AI claims to settle an old problem about prime numbers",
    explainer: {
      found: "Corvid Labs says its AI system, Corvid Prover, has settled a problem about prime numbers that has stood open for fifty years.",
      matters: "If the proof is right, it ends a long search. No mathematician outside the lab has read it closely yet.",
      ai_helped: "Corvid Labs built Corvid Prover. The lab says the system found the whole argument, with no human step in it.",
      how_sure: "Preprint. Corvid Labs makes the claim on arXiv, and nobody outside the lab has checked it.",
      background: "A prime number divides only by one and itself. Some questions about how primes are spaced are very old.",
      could_lead: "A checked proof would show that AI can settle problems that people could not.",
    },
    big_if_holds: "If the proof holds, it settles a fifty-year-old problem. Outside mathematicians have not yet read it.",
    ai: {
      role: "ai_solved",
      system: { name: "Corvid Prover", maker: "Corvid Labs" },
      evidence: { source: "prime-preprint", quote: "The proof was found by Corvid Prover with no human step in the argument" },
    },
    who: "Corvid Labs (SAMPLE)",
    sources: [L("prime-preprint", "2026-10-20"), L("prime-curator", "2026-10-29", "fetched")],
    go_deeper: ["prime-preprint"],
    rungs: [
      { rung: "preprint", date: "2026-10-19", recorded: "2026-10-20", source: "prime-preprint", route: null, note: null, variant: "both" },
      {
        rung: "checked", date: "2026-10-29", recorded: "2026-10-29", source: "prime-curator", route: "curator", variant: "both",
        note: "The curator's list now marks the problem as solved.",
      },
    ],
    days: [
      { date: "2026-10-20", update: null, variant: "both" },
      { date: "2026-10-29", update: "Back. The list of open problems now marks this one as solved, so the claim has moved from a preprint to Checked.", variant: "both" },
    ],
    first_published: "2026-10-19", catch_up: false, variant: "both",
  },
  {
    id: "bio-2026-0154", role: "climber", field: "biology", subfield: "proteins", significance: "notable",
    title: "SAMPLE: AI-designed protein breaks down plastic much faster",
    explainer: {
      found: "Larkspur Lab used an AI system, Larkspur Designer, to propose a protein that breaks down a common plastic. In tests it worked far faster than earlier proteins.",
      matters: "Plastic waste lasts for centuries. A faster way to break it down could help clean it up.",
      ai_helped: "Larkspur Lab built Larkspur Designer, which proposed the protein. People made it and ran every test.",
      how_sure: "Preprint. Larkspur Lab makes the claim on bioRxiv, and no journal or outside lab has checked it yet.",
      background: "Plastic is made of long chains of small units. A protein can cut a chain at its links.",
      could_lead: "If the tests hold at a larger scale, factories could use it to recycle plastic.",
    },
    big_if_holds: null,
    ai: {
      role: "ai_proposed",
      system: { name: "Larkspur Designer", maker: "Larkspur Lab" },
      evidence: { source: "plastic-preprint", quote: "Larkspur Designer proposed the protein from a list of thousands of candidates" },
    },
    who: "Larkspur Lab (SAMPLE)",
    sources: [L("plastic-preprint", "2026-10-21"), L("plastic-paper", "2026-10-23", "fetched"), L("plastic-second", "2026-11-03", "fetched", "busy")],
    go_deeper: ["plastic-preprint", "plastic-paper"],
    rungs: [
      { rung: "preprint", date: "2026-10-20", recorded: "2026-10-21", source: "plastic-preprint", route: null, note: null, variant: "both" },
      {
        rung: "checked", date: "2026-10-22", recorded: "2026-10-23", source: "plastic-paper", route: "peer_review", variant: "both",
        note: "A journal published the paper after peer review.",
      },
      {
        rung: "confirmed", date: "2026-11-02", recorded: "2026-11-03", source: "plastic-second", route: "independent_paper", variant: "busy",
        note: "A second lab, with no tie to Larkspur Lab, repeated the tests.",
      },
    ],
    days: [
      { date: "2026-10-21", update: null, variant: "both" },
      { date: "2026-10-23", update: "Back. A journal has published the paper after peer review, so the claim is now Checked.", variant: "both" },
      { date: "2026-11-03", update: "Back. A second lab repeated the tests and got the same result, so the finding is now Confirmed.", variant: "busy" },
    ],
    first_published: "2026-10-20", catch_up: false, variant: "both",
  },
  {
    id: "soc-2026-0155", role: "fell", field: "social", subfield: "surveys-experiments", significance: "notable",
    title: "SAMPLE: AI tool finds a reading policy lifted test scores",
    explainer: {
      found: "Hartwell University used an AI tool to study school records from eleven districts. It found that a new reading policy raised test scores.",
      matters: "Schools spend money on policies that may not work. A clear test of one policy helps leaders decide.",
      ai_helped: "Hartwell University built Hartwell Matcher, a tool that matched students across the years and sorted the records. People chose the question and wrote the paper.",
      how_sure: "Checked. Sample Education Review published the paper after peer review. Hartwell University, which built the tool, makes the claim.",
      background: "Test scores can rise for many reasons. A fair study compares schools that tried the policy with similar schools that did not.",
      could_lead: "If other studies agree, more districts may adopt the policy.",
    },
    big_if_holds: null,
    ai: {
      role: "ai_tool",
      system: { name: "Hartwell Matcher", maker: "Hartwell University" },
      evidence: { source: "school-paper", quote: "We built a tool that matches students across school years and sorts the records" },
    },
    who: "Hartwell University (SAMPLE)",
    sources: [L("school-paper", "2026-10-22"), L("school-notice", "2026-10-30", "fetched")],
    go_deeper: ["school-paper"],
    rungs: [
      { rung: "checked", date: "2026-10-21", recorded: "2026-10-22", source: "school-paper", route: "peer_review", note: null, variant: "both" },
      {
        rung: "disputed", date: "2026-10-30", recorded: "2026-10-30", source: "school-notice", route: null, variant: "both",
        note: "The journal says the data may be wrong.",
      },
    ],
    days: [
      { date: "2026-10-22", update: null, variant: "both" },
      { date: "2026-10-30", update: "Back. The journal has posted an expression of concern about the data, so the finding is now Disputed.", variant: "both" },
    ],
    first_published: "2026-10-21", catch_up: false, variant: "both",
  },
  {
    id: "earth-2026-0156", role: "breaking", field: "earth", subfield: "weather", significance: "major",
    title: "SAMPLE: AI model predicts storm landfall two days earlier",
    explainer: {
      found: "Tidewater Climate Lab says its AI model, Tidewater Storm, predicts where a storm will reach land two days earlier than the best current forecasts.",
      matters: "Two more days of warning give coastal towns time to move people and boats to safety.",
      ai_helped: "Tidewater Climate Lab built Tidewater Storm, which learns from decades of storm tracks. Forecasters ran it beside their usual models.",
      how_sure: "Checked. Nature published the paper after peer review. Tidewater Climate Lab, which built the model, makes the claim.",
      background: "Forecasters track storms with computer models built on the laws of the air and sea. An AI model learns patterns from past storms instead.",
      could_lead: "National weather services may add the model to their daily forecasts.",
    },
    big_if_holds: null,
    ai: {
      role: "ai_tool",
      system: { name: "Tidewater Storm", maker: "Tidewater Climate Lab" },
      evidence: { source: "storm-paper", quote: "Tidewater Storm learns from decades of recorded storm tracks" },
    },
    who: "Tidewater Climate Lab (SAMPLE)",
    sources: [L("storm-paper", "2026-10-27")],
    go_deeper: ["storm-paper"],
    rungs: [
      { rung: "checked", date: "2026-10-26", recorded: "2026-10-27", source: "storm-paper", route: "peer_review", note: null, variant: "both" },
    ],
    days: [{ date: "2026-10-27", update: null, variant: "both" }],
    first_published: "2026-10-26", catch_up: false, variant: "both",
  },
  {
    id: "phys-2026-0157", role: "noRoute", field: "physics", subfield: "atoms-optics", significance: "notable",
    title: "SAMPLE: AI-run lab doubles the output of a tiny laser",
    explainer: {
      found: "Northgate Optics Lab let an AI system run its laser tests for a week. The system found settings that doubled the output of a tiny laser.",
      matters: "Small lasers sit inside phones, medical tools and data links. More output from the same size makes them cheaper.",
      ai_helped: "Northgate Optics Lab built the control system, Northgate Runner. It chose each new test by itself. People set the goal and read the results.",
      how_sure: "Checked. Science published the paper after peer review. Northgate Optics Lab, which ran the system, makes the claim.",
      background: "A laser makes light of one colour. Small changes in its settings change how much light it gives.",
      could_lead: "The same method could tune other lab equipment that takes people days to adjust.",
    },
    big_if_holds: null,
    ai: {
      role: "ai_ran",
      system: { name: "Northgate Runner", maker: "Northgate Optics Lab" },
      evidence: { source: "laser-paper", quote: "Northgate Runner chose each new test without a person in the loop" },
    },
    who: "Northgate Optics Lab (SAMPLE)",
    sources: [L("laser-paper", "2026-10-28")],
    go_deeper: ["laser-paper"],
    rungs: [
      // Recorded as a pre-R1 entry would be: no `route` key, which `legacyRoute()` maps from the source's kind (a paper reads as peer_review).
      { rung: "checked", date: "2026-10-27", recorded: "2026-10-28", source: "laser-paper", route: undefined, note: null, variant: "both" },
    ],
    days: [{ date: "2026-10-28", update: null, variant: "both" }],
    first_published: "2026-10-27", catch_up: false, variant: "both",
  },
  {
    id: "chem-2026-0158", role: "openWeekNotable", field: "chemistry", subfield: "energy-materials", significance: "notable",
    title: "SAMPLE: AI picks a material that stores more charge",
    explainer: {
      found: "Tamarind Materials Lab used an AI system to pick a new material for a small battery. The battery held more charge than the lab's best earlier one.",
      matters: "A battery that holds more charge lets a phone or a car run longer before it needs power.",
      ai_helped: "Tamarind Materials Lab built Tamarind Picker, which ranked thousands of mixes. People made the best one and ran every test.",
      how_sure: "Checked. Eastvale Journal of Materials published the paper after peer review. Tamarind Materials Lab, which built the system, makes the claim.",
      background: "A battery stores charge in its materials. Tiny changes in the mix can change how much charge it holds.",
      could_lead: "A larger test could show whether the material lasts through many charges.",
    },
    big_if_holds: null,
    ai: {
      role: "ai_proposed",
      system: { name: "Tamarind Picker", maker: "Tamarind Materials Lab" },
      evidence: { source: "battery-paper", quote: "Tamarind Picker ranked thousands of candidate mixes" },
    },
    who: "Tamarind Materials Lab (SAMPLE)",
    sources: [L("battery-paper", "2026-11-02")],
    go_deeper: ["battery-paper"],
    rungs: [
      { rung: "checked", date: "2026-11-01", recorded: "2026-11-02", source: "battery-paper", route: "peer_review", note: null, variant: "busy" },
    ],
    days: [{ date: "2026-11-02", update: null, variant: "busy" }],
    first_published: "2026-11-01", catch_up: false, variant: "busy",
  },
  {
    id: "hum-2026-0159", role: "nonAiLandmark", field: "humanities", subfield: "ancient-texts", significance: "landmark",
    title: "SAMPLE: New tests date a lost manuscript to the ninth century",
    explainer: {
      found: "A team at Fernhill University dated a long-lost manuscript to the ninth century. They ran a new test on a tiny scrap of one page.",
      matters: "The date changes the story of how the text travelled between two great libraries, and who copied it first.",
      ai_helped: null,
      how_sure: "Checked. Nature published the paper after peer review. The team that ran the tests wrote it, and the paper lists each step of the test. Two outside scholars call it careful.",
      background: "Scholars date old books by the ink, the writing and the page. A new test can add a date from the page itself.",
      could_lead: "The same test could date other manuscripts that scholars have argued about for years.",
    },
    big_if_holds: null,
    ai: { role: "none", system: null, evidence: null },
    who: "Fernhill University (SAMPLE)",
    sources: [L("script-paper", "2026-11-03"), L("script-post-anselm", "2026-11-03"), L("script-post-ines", "2026-11-03")],
    go_deeper: ["script-paper"],
    reactions: [
      { source: "script-post-anselm", quote: "The test is careful, and the date changes how we read the whole library" },
      { source: "script-post-ines", quote: "A clear case of a new test settling an old argument" },
    ],
    rungs: [
      { rung: "checked", date: "2026-11-02", recorded: "2026-11-03", source: "script-paper", route: "peer_review", note: null, variant: "busy" },
    ],
    days: [{ date: "2026-11-03", update: null, variant: "busy" }],
    first_published: "2026-11-02", catch_up: false, variant: "busy",
  },
  {
    id: "phys-2026-0160", role: "openWeekMajor", field: "physics", subfield: "plasma-fusion", significance: "major",
    title: "SAMPLE: AI controller keeps a hot gas steady twice as long",
    explainer: {
      found: "Eastvale Fusion Lab used an AI controller to hold a very hot gas steady inside a fusion test machine. The gas stayed steady for twice as long as before.",
      matters: "A fusion plant needs the hot gas to stay steady. Each extra second brings the goal of clean power a little closer.",
      ai_helped: "Eastvale Fusion Lab built the controller, Eastvale Steady. It adjusts the magnets many times a second. People set the goal and ran the machine.",
      how_sure: "Checked. Science published the paper after peer review. Eastvale Fusion Lab, which built the controller, makes the claim.",
      background: "In a fusion machine, magnets hold the hot gas in place. If the gas drifts, it cools and the reaction stops.",
      could_lead: "A longer test on a bigger machine could show whether the controller still works there.",
    },
    big_if_holds: null,
    ai: {
      role: "ai_ran",
      system: { name: "Eastvale Steady", maker: "Eastvale Fusion Lab" },
      evidence: { source: "fusion-paper", quote: "Eastvale Steady adjusts the magnets many times a second" },
    },
    who: "Eastvale Fusion Lab (SAMPLE)",
    sources: [L("fusion-paper", "2026-11-04")],
    go_deeper: ["fusion-paper"],
    rungs: [
      { rung: "checked", date: "2026-11-03", recorded: "2026-11-04", source: "fusion-paper", route: "peer_review", note: null, variant: "busy" },
    ],
    days: [{ date: "2026-11-04", update: null, variant: "busy" }],
    first_published: "2026-11-03", catch_up: false, variant: "busy",
  },
  {
    id: "bio-2026-0161", role: "catchUp", field: "biology", subfield: "proteins", significance: "major",
    title: "SAMPLE: AI predicts the shape of a malaria protein",
    explainer: {
      found: "A team at Ravenhurst University used an AI system to predict the shape of a protein from the malaria parasite. Lab images later matched the prediction.",
      matters: "A drug has to fit the shape of its target. Knowing the shape early helps chemists design drugs that fit.",
      ai_helped: "Ravenhurst University built Ravenhurst Shaper, an AI model that predicted the shape. People then took lab images to test it.",
      how_sure: "Checked. Nature published the paper after peer review. Ravenhurst University, which built the model, makes the claim.",
      background: "A protein is a chain that folds into a shape. The shape decides what the protein can do.",
      could_lead: "Chemists could use the shape to design a drug against the parasite.",
    },
    big_if_holds: null,
    ai: {
      role: "ai_solved",
      system: { name: "Ravenhurst Shaper", maker: "Ravenhurst University" },
      evidence: { source: "malaria-paper", quote: "Ravenhurst Shaper predicted the shape before any lab image was taken" },
    },
    who: "Ravenhurst University (SAMPLE)",
    sources: [L("malaria-paper", "2026-10-20", "search")],
    go_deeper: ["malaria-paper"],
    rungs: [
      { rung: "checked", date: "2026-03-12", recorded: "2026-10-20", source: "malaria-paper", route: "peer_review", note: null, variant: "both" },
    ],
    days: [],
    first_published: "2026-03-12", catch_up: true, variant: "both",
  },
  {
    id: "soc-2026-0162", role: "catchUpDisputed", field: "social", subfield: "economics", significance: "notable",
    title: "SAMPLE: AI study finds hiring ads favour younger applicants",
    explainer: {
      found: "A team at Coldwater Institute used an AI tool to read millions of job ads. It found that the ads often used words that favour younger applicants.",
      matters: "Hiring ads shape who applies. Biased words can keep able older workers from applying at all.",
      ai_helped: "Coldwater Institute built Coldwater Reader, a tool that sorted the job ads by the words they used. People checked a sample by hand.",
      how_sure: "Checked. Sample Labour Review published the paper after peer review. Coldwater Institute, which built the tool, makes the claim.",
      background: "Words in an ad can sound friendly to some readers and cold to others. A tool can count them across millions of ads.",
      could_lead: "If the finding holds, firms could check their ads for such words before they post them.",
    },
    big_if_holds: null,
    ai: {
      role: "ai_tool",
      system: { name: "Coldwater Reader", maker: "Coldwater Institute" },
      evidence: { source: "hiring-paper", quote: "Coldwater Reader sorted every ad by the words it used" },
    },
    who: "Coldwater Institute (SAMPLE)",
    sources: [L("hiring-paper", "2026-10-20", "search"), L("hiring-notice", "2026-10-20", "search")],
    go_deeper: ["hiring-paper"],
    rungs: [
      { rung: "checked", date: "2026-05-14", recorded: "2026-10-20", source: "hiring-paper", route: "peer_review", note: null, variant: "both" },
      {
        rung: "disputed", date: "2026-08-30", recorded: "2026-10-20", source: "hiring-notice", route: null, variant: "both",
        note: "The journal says the sample of ads may have been biased.",
      },
    ],
    days: [],
    first_published: "2026-05-14", catch_up: true, variant: "both",
  },
  {
    id: "hum-2026-0163", role: "quietWatch", field: "humanities", subfield: "literature-arts", significance: "watch",
    title: "SAMPLE: AI tool sorts a large archive of old letters",
    explainer: {
      found: "Fernhill University says an AI tool sorted its archive of old letters by date and by writer. The university shared no tests of how well it works.",
      matters: "Letters sorted by date and writer are easier for scholars to search. Few archives have the staff to do this by hand.",
      ai_helped: "Fernhill University built the tool, Fernhill Sorter. It read the letters and proposed a date and a writer for each one.",
      how_sure: "Claimed. Fernhill University makes the claim in a statement. Nobody outside the university has checked it.",
      background: "Old letters often lack dates. Scholars guess them from the paper, the hand and the events the letters mention.",
      could_lead: "If the tool proves accurate, other archives could sort their letters the same way.",
    },
    big_if_holds: null,
    ai: {
      role: "ai_tool",
      system: { name: "Fernhill Sorter", maker: "Fernhill University" },
      evidence: { source: "letters-statement", quote: "Fernhill Sorter proposed a date and a writer for each letter" },
    },
    who: "Fernhill University (SAMPLE)",
    sources: [L("letters-statement", "2026-11-03", "pack", "quiet")],
    go_deeper: ["letters-statement"],
    rungs: [
      { rung: "claimed", date: "2026-11-02", recorded: "2026-11-03", source: "letters-statement", route: null, note: null, variant: "quiet" },
    ],
    days: [{ date: "2026-11-03", update: null, variant: "quiet" }],
    first_published: "2026-11-02", catch_up: false, variant: "quiet",
  },
];
