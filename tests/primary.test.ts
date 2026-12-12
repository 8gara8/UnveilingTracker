// lib/primary.ts (SPEC §4.11 "The URL test", "The type check", "Where the types come from" and its Tests paragraph; §4.12
// PRIMARY_ONLY and RUNG_EVIDENCE's checker rungs; §4.14 a candidate's `types`; §4.2 BLOCKED_HOSTS). Part one reads the seed
// files of config/: the spec's Tests paragraph, the allowlist's examples, the four decisions on the URL test (BLOCKED_HOSTS
// first; a resolver's or registry's host gives that entry's kinds only; a statement entry's three forms; an address that is
// not plain https fails), every entry of every list passing for its own kinds, every press host and every blocked entry
// failing for every kind. Part two runs the edge cases (hosts, paths, the press list's exceptions, the deny lists, the type
// check's branches and the helpers that collect and the rules call) on copies of the seed changed inline and parsed by their
// schemas; the cross-file checks of lib/config.ts are not run on them, so a copy may name a host the loader would refuse.
// New for this project.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "@/lib/config";
import {
  articleTypeFits, candidateRefusal, checkerFor, checkerRungsFor, checkersFor, isPrimary, primaryKindsFor, primaryProblem, primaryTest, publishersFor,
  refusedPubtype, typeFieldFor, typePlanFor,
} from "@/lib/primary";
import type { PrimaryConfig, PrimaryTest } from "@/lib/primary";
import { CheckersFile, LabsFile, PostHostsFile, SourceTiersFile } from "@/lib/schema/config";
import { RUNG_EVIDENCE, RUNG_EVIDENCE_V04 } from "@/lib/rungs";
import { Evidence } from "@/lib/schema/misc";
import { blockedEntry, hostMatches, normalizeUrl } from "@/lib/urls";
import { BLOCKED_HOSTS, blockedForm, COUNTED_RUNGS, SOURCE_KIND_INFO, SOURCE_KINDS } from "@/lib/vocab";
import type { SourceKind } from "@/lib/vocab";

const configDir = path.join(__dirname, "..", "config");
/** The loaded seed, read only. */
const SEED = loadConfig(configDir);
const readJson = (file: string): any => JSON.parse(fs.readFileSync(path.join(configDir, file), "utf8"));
const RAW = { tiers: readJson("source-tiers.json"), labs: readJson("labs.json"), checkers: readJson("checkers.json"), posts: readJson("post-hosts.json") };

/** The two dashes the spec bans (NO_EM_DASH): built from their code points, so no source line holds one. */
const EM = String.fromCharCode(0x2014);
const EN = String.fromCharCode(0x2013);

interface Edit {
  tiers?: (t: any) => void;
  labs?: (l: any) => void;
  checkers?: (c: any) => void;
  posts?: (p: any) => void;
}

/** A copy of the seed's four files, changed by `edit` and parsed by their schemas. */
function variant(edit: Edit = {}): PrimaryConfig {
  const t = structuredClone(RAW.tiers);
  const l = structuredClone(RAW.labs);
  const c = structuredClone(RAW.checkers);
  const p = structuredClone(RAW.posts);
  edit.tiers?.(t);
  edit.labs?.(l);
  edit.checkers?.(c);
  // an entry a test adds by its old keys gets the two keys R1 requires (§4.12)
  for (const k of c.checkers) {
    k.deny_paths ??= [];
    k.route ??= k.rungs.includes("checked") ? "curator" : null;
  }
  edit.posts?.(p);
  return { sourceTiers: SourceTiersFile.parse(t), labs: LabsFile.parse(l), checkers: CheckersFile.parse(c), postHosts: PostHostsFile.parse(p) };
}

const kinds = (url: string, config: PrimaryConfig = SEED): SourceKind[] => primaryKindsFor(url, config);

/** An evidence file with these `types` and `resolved`, each keyed by `normalizeUrl()` as the run's evidence is. */
function evidence(types: Record<string, string[]> = {}, resolved: Record<string, string> = {}): Evidence {
  const keyed = <T>(o: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(o).map(([k, v]) => [normalizeUrl(k), v]));
  return Evidence.parse({ urls: [], fetched: [], texts: {}, seen_as: {}, types: keyed(types), resolved: keyed(resolved) });
}
const NO_TYPES = evidence();

/** The kinds a source passes PRIMARY_ONLY for in draft mode: the URL test, then the type check. */
const passesFor = (url: string, ev: Evidence | null, config: PrimaryConfig = SEED): SourceKind[] =>
  SOURCE_KINDS.filter((k) => isPrimary(url, k, config) && articleTypeFits(url, k, ev, config).status === "pass");

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const SMC = "https://www.sciencemediacentre.org/expert-reaction-to-a-protein-design-result/";
const NATURE_NV = "https://www.nature.com/articles/d41586-024-01234-5";
const NATURE_PAPER = "https://www.nature.com/articles/s41586-024-07487-w";
const SCIENCE = "https://www.science.org/doi/10.1126/science.adk1234";
const SCIENCE_NEWS = "https://www.science.org/content/article/some-news-story";
const PUBMED = "https://pubmed.ncbi.nlm.nih.gov/38000001/";
const PMC = "https://pmc.ncbi.nlm.nih.gov/articles/PMC1234567/";
const PMC_LEGACY = "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC1234567/";
const SPRINGER = "https://link.springer.com/article/10.1007/s00222-024-01234-5";
const ARXIV = "https://arxiv.org/abs/2401.00001";
const TAO = "https://terrytao.wordpress.com/2025/03/14/a-post/";
const MATHLIB = "https://github.com/leanprover-community/mathlib4";
const TRIAL = "https://clinicaltrials.gov/study/NCT05938920";
const QUANTA = "https://www.quantamagazine.org/a-story-20250101/";

// ── Part one: the seed ───────────────────────────────────────────────────────────────────────────

describe("the spec's Tests paragraph (§4.11)", () => {
  it("an SMC expert-reaction page passes for reaction and fails for paper", () => {
    expect(isPrimary(SMC, "reaction", SEED)).toBe(true);
    expect(isPrimary(SMC, "paper", SEED)).toBe(false);
    expect(kinds(SMC)).toEqual(["reaction"]);
    expect(passesFor(SMC, null)).toEqual(["reaction"]);
    expect(passesFor(SMC, NO_TYPES)).toEqual(["reaction"]);
  });

  it("a Nature d41586- URL passes the URL test for reaction only, and the type check only when typed News And Views or Comment", () => {
    expect(kinds(NATURE_NV)).toEqual(["reaction"]);
    expect(passesFor(NATURE_NV, evidence({ [NATURE_NV]: ["News And Views"] }))).toEqual(["reaction"]);
    expect(passesFor(NATURE_NV, evidence({ [NATURE_NV]: ["news and views"] }))).toEqual(["reaction"]);
    expect(passesFor(NATURE_NV, evidence({ [NATURE_NV]: ["Comment"] }))).toEqual(["reaction"]);
    // Nature's dc.type spells it with "And" (K1b), so the ampersand form is not one of its types
    expect(passesFor(NATURE_NV, evidence({ [NATURE_NV]: ["News & Views"] }))).toEqual([]);
    for (const type of ["News", "Editorial", "Career Feature", "OriginalPaper", "Retraction Note"]) {
      expect(passesFor(NATURE_NV, evidence({ [NATURE_NV]: [type] })), type).toEqual([]);
    }
    expect(passesFor(NATURE_NV, NO_TYPES)).toEqual([]);
  });

  it("a Nature research URL typed as research passes for paper only, as a retraction note for notice only, and as news for no kind", () => {
    expect(passesFor(NATURE_PAPER, evidence({ [NATURE_PAPER]: ["Retraction Note"] }))).toEqual(["notice"]);
    expect(passesFor(NATURE_PAPER, evidence({ [NATURE_PAPER]: ["OriginalPaper"] }))).toEqual(["paper"]);
    expect(passesFor(NATURE_PAPER, evidence({ [NATURE_PAPER]: ["OriginalPaper"] }))).toEqual(["paper"]);
    expect(passesFor(NATURE_PAPER, evidence({ [NATURE_PAPER]: ["News"] }))).toEqual([]);
    expect(passesFor(NATURE_PAPER, NO_TYPES)).toEqual([]);
  });

  it("a Science, Cell Press or PNAS URL is judged by the URL test alone: paper and notice, whatever its page shows, and never reaction", () => {
    // a plain GET reads none of these publishers' pages, so no type is read and no news item is told from research (K1b, §4.11)
    const cell = "https://www.cell.com/cell/fulltext/S0092-8674(24)00123-4";
    const pnas = "https://www.pnas.org/doi/10.1073/pnas.2400000121";
    for (const url of [SCIENCE, cell, pnas]) {
      expect(kinds(url), url).toEqual(["paper", "notice"]);
      for (const ev of [null, NO_TYPES, evidence({ [url]: ["News"] }), evidence({ [url]: ["Research Article"] })]) expect(passesFor(url, ev), url).toEqual(["paper", "notice"]);
      expect(typePlanFor(url, SEED), url).toEqual({ branch: "none" });
      expect(typeFieldFor(url, SEED), url).toBeNull();
      expect(articleTypeFits(url, "paper", null, SEED), url).toEqual({ status: "pass", branch: "none" });
      expect(isPrimary(url, "reaction", SEED), url).toBe(false);
    }
    // the sciencemag.org hosts are Science's old ones, and /lookup/doi/ its resolver path
    expect(kinds("https://www.sciencemag.org/lookup/doi/10.1126/science.adk1234")).toEqual(["paper", "notice"]);
    expect(kinds("https://science.sciencemag.org/lookup/doi/10.1126/science.aaa1234")).toEqual(["paper", "notice"]);
    // the old host's own /content/ pages are not listed
    expect(primaryTest("https://science.sciencemag.org/content/1/2/3", SEED).refusal).toBe("unlisted");
    expect(kinds("https://www.science.org/lookup/doi/10.1126/science.adk1234")).toEqual(["paper", "notice"]);
    // its news and features stay refused by the path
    expect(primaryTest(SCIENCE_NEWS, SEED)).toMatchObject({ refusal: "denied_path" });
  });

  it("a doi.org URL passes only through a landing that passes, an error landing included when its publisher's type_field is null", () => {
    const scienceDoi = "https://doi.org/10.1126/science.adk1234";
    // the GET ended on Science's page with an error: the landing is known, and Science shows no type to read
    expect(passesFor(scienceDoi, evidence({}, { [scienceDoi]: SCIENCE }))).toEqual(["paper", "notice"]);
    expect(passesFor(scienceDoi, NO_TYPES)).toEqual([]);
    // Springer shows its type (dc.type), so the same error landing has none and fails
    const springerDoi = "https://doi.org/10.1007/s00222-024-01234-5";
    expect(passesFor(springerDoi, evidence({}, { [springerDoi]: SPRINGER }))).toEqual([]);
    expect(passesFor(springerDoi, evidence({ [SPRINGER]: ["OriginalPaper"] }, { [springerDoi]: SPRINGER }))).toEqual(["paper"]);
    const nvDoi = "https://doi.org/10.1038/d41586-024-01234-5";
    expect(passesFor(nvDoi, evidence({ [nvDoi]: ["News And Views"] }, { [nvDoi]: NATURE_NV }))).toEqual(["reaction"]);
    // an error landing on a publisher that shows its types has none to show
    expect(passesFor(nvDoi, evidence({}, { [nvDoi]: NATURE_NV }))).toEqual([]);
    const pressDoi = "https://doi.org/10.5555/a-story";
    expect(passesFor(pressDoi, evidence({}, { [pressDoi]: QUANTA }))).toEqual([]);
  });

  it("a PubMed record typed News fails, and no PubMed record passes for reaction", () => {
    expect(passesFor(PUBMED, evidence({ [PUBMED]: ["News"] }))).toEqual([]);
    expect(passesFor(PUBMED, evidence({ [PUBMED]: ["Journal Article", "News"] }))).toEqual([]);
    expect(passesFor(PUBMED, evidence({ [PUBMED]: ["Journal Article"] }))).toEqual(["paper", "notice"]);
    for (const url of [PUBMED, "https://pubmed.ncbi.nlm.nih.gov/", "https://pubmed.ncbi.nlm.nih.gov/?term=protein", PMC, PMC_LEGACY]) {
      expect(isPrimary(url, "reaction", SEED), url).toBe(false);
      expect(passesFor(url, evidence({ [url]: ["Comment"] })), url).toEqual([]);
    }
  });

  it("a reaction_sources entry on a press host passes, and a press URL fails for every kind", () => {
    expect(kinds(SMC)).toEqual(["reaction"]);
    expect(kinds(TAO)).toEqual(["post"]);
    expect(primaryTest("https://someone.wordpress.com/2025/03/14/a-post/", SEED)).toEqual({ kinds: [], refusal: "press_host", by: "wordpress.com" });
    for (const url of [QUANTA, "https://www.newscientist.com/article/x/", "https://www.scientificamerican.com/article/x/", "https://phys.org/news/x.html"]) {
      expect(kinds(url), url).toEqual([]);
      for (const k of SOURCE_KINDS) expect(primaryProblem(url, k, SEED)?.code, `${url} ${k}`).toBe("press_host");
    }
  });
});

describe("the allowlist's examples", () => {
  const EXAMPLES: [string, SourceKind[]][] = [
    ["https://www.sciencemediacentre.org/expert-reaction-to-an-ai-result/", ["reaction"]],
    [NATURE_NV, ["reaction"]],
    [NATURE_PAPER, ["paper", "notice"]],
    ["https://www.nature.com/articles/nature14539", ["paper", "notice"]],
    [SCIENCE, ["paper", "notice"]],
    [SCIENCE_NEWS, []],
    ["https://www.cell.com/cell/fulltext/S0092-8674(24)00123-4", ["paper", "notice"]],
    ["https://www.pnas.org/doi/10.1073/pnas.2400000121", ["paper", "notice"]],
    ["https://linkinghub.elsevier.com/retrieve/pii/S0092867424001234", ["paper", "notice"]],
    ["https://linkinghub.elsevier.com/", []],
    ["https://www.scholarlypublishingcollective.org/jhu/article/x", ["paper", "notice"]],
    ["https://www.nature.com/articles/nature.2016.19999", []],
    ["https://doi.org/10.1038/nature.2016.19999", []],
    ["https://doi.org/10.1038/nature14539", ["paper", "preprint", "dataset", "registry", "reaction", "notice"]],
    ["https://doi.org/10.1038/s41586-024-07487-w", ["paper", "preprint", "dataset", "registry", "reaction", "notice"]],
    ["https://doi.org/10.1038/d41586-024-00001-1", ["paper", "preprint", "dataset", "registry", "reaction", "notice"]],
    ["https://doi.org/10.1038/scientificamerican0924-30", []],
    ["https://pubmed.ncbi.nlm.nih.gov/12345678/", ["paper", "notice"]],
    [PMC, ["paper", "notice"]],
    [PMC_LEGACY, ["paper", "notice"]],
    ["https://terrytao.wordpress.com/2025/01/01/a-post/", ["post"]],
    ["https://example.wordpress.com/2025/01/01/a-post/", []],
    ["https://scrollprize.substack.com/p/an-update", ["statement", "checker"]],
    ["https://other.substack.com/p/an-update", []],
    ["https://www.quantamagazine.org/a-story/", []],
    ["https://www.newscientist.com/article/x/", []],
    ["https://www.scientificamerican.com/article/x/", []],
    ["https://www.nytimes.com/2025/x.html", []],
    ["https://phys.org/news/x.html", []],
    ["https://www.sciencenews.org/article/x", []],
    [ARXIV, ["preprint"]],
    ["https://www.biorxiv.org/content/10.1101/2024.01.01.123456v1", ["preprint"]],
    ["https://www.nobelprize.org/prizes/chemistry/2024/press-release/", ["statement", "checker"]],
    [TRIAL, ["registry", "checker"]],
    ["https://www.rcsb.org/structure/1ABC", ["registry"]],
    ["https://zenodo.org/records/123456", ["dataset"]],
    [MATHLIB, ["proof", "dataset", "checker"]],
    ["https://huggingface.co/datasets/x/y", ["dataset"]],
    ["https://www.anthropic.com/research/x", ["lab_post"]],
    ["https://deepmind.google/blog/x/", ["lab_post"]],
    ["https://www.eurekalert.org/news-releases/12345", ["statement"]],
    ["https://www.eurekalert.org/multimedia/12345", []],
    ["https://www.cell.com/newsroom/x", ["statement"]],
    ["https://physics.aps.org/articles/v17/1", []],
    ["https://link.aps.org/doi/10.1103/PhysRevLett.134.010001", ["paper", "notice"]],
    ["https://link.aps.org/doi/10.1016/x", []],
    ["https://www.biorxiv.org/content/10.64898/2026.01.01.123456v1", ["preprint"]],
    ["https://www.medrxiv.org/content/10.64898/2026.01.01.123456v1", ["preprint"]],
    ["https://github.com/teorth/erdosproblems", ["proof", "dataset", "checker"]],
    ["https://docs.github.com/en/get-started", []],
    ["https://discuss.huggingface.co/t/a-question/123", []],
    ["https://huggingface.co/docs/transformers/index", []],
    ["https://huggingface.co/blog/a-post", []],
    ["https://huggingface.co/someone/a-model", ["dataset"]],
    ["https://www.scimex.org/newsfeed/expert-reaction-to-an-ai-result", ["reaction"]],
    ["https://www.sciencemediacentre.org/experts-react-to-an-ai-result/", ["reaction"]],
    ["https://www.ntu.edu.tw/news/x", ["statement"]],
    ["https://www.pku.edu.cn/news/x", ["statement"]],
    ["https://journals.aps.org/prl/abstract/10.1103/PhysRevLett.134.010001", ["paper", "notice"]],
    ["https://elifesciences.org/articles/12345", ["paper", "notice"]],
    ["https://elifesciences.org/for-the-press/x", ["statement"]],
    ["https://www.fda.gov/drugs/news-events-human-drugs/x", ["statement", "checker"]],
    ["https://www.ema.europa.eu/en/medicines/human/x", ["statement", "checker"]],
    ["https://www.mpg.de/12345/x", ["statement"]],
    ["https://news.mit.edu/2025/x", ["statement"]],
    ["https://www.vatican.va/content/x.html", ["statement"]],
    ["https://leanprover-community.github.io/mathlib4_docs/Mathlib/Order/Basic.html", ["proof", "checker"]],
    ["https://leanprover-community.github.io/mathlib_stats.html", ["checker"]],
    ["https://www.ebi.ac.uk/interpro/entry/x", ["dataset", "registry"]],
    ["https://alphafold.ebi.ac.uk/entry/P12345", ["dataset", "registry"]],
    ["https://www.erdosproblems.com/123", ["checker"]],
    ["https://annals.math.princeton.edu/2025/201-1/p01", ["paper", "statement", "notice"]],
    // version 4 (a concept card's pages): each server's and Lean's own account of itself is a lab_post, and the next path over is no entry's
    ["https://info.arxiv.org/help/moderation/index.html", ["lab_post"]],
    ["https://info.arxiv.org/help/submit/index.html", ["lab_post"]],
    ["https://www.biorxiv.org/about/FAQ", ["lab_post"]],
    ["https://www.medrxiv.org/about/FAQ", ["lab_post"]],
    ["https://lean-lang.org/about/", ["lab_post"]],
    ["https://lean-lang.org/documentation/", ["lab_post"]],
    ["https://info.arxiv.org/news/", []],
    ["https://lean-lang.org/blog/", []],
  ];

  it.each(EXAMPLES)("%s passes for %j", (url, expected) => {
    expect(kinds(url)).toEqual(expected);
    for (const k of SOURCE_KINDS) expect(isPrimary(url, k, SEED), k).toBe(expected.includes(k));
  });
});

describe("source-tiers.json version 4: a preprint server's and Lean's own pages (SPEC §4.16, §8.14: a concept card's sources)", () => {
  // The six addresses of the catch-up's concept cards that an entry now admits (docs/reports/catchup/KC2-report.md names them): what a preprint
  // is and how a server screens it, and what Lean is. None has been read yet: KC2's card records its four preprint pages and lean-lang.org/about/
  // as "not fetched or host refused", and lean-lang.org/documentation/ is in KC2's table of entries but not on its card. The Kobol read that
  // SPEC §8.14 asks for comes before a card cites any of them (SPEC §0.4 row 734). Each is the host's own account of itself, so each is cited
  // as a lab_post ("a lab's own post about its own work") and as nothing else: a help page is no preprint, and `statement` would carry weight
  // in RUNG_EVIDENCE. A path is a prefix, so a card cites the forms below, with the slash; SIBLINGS holds the forms that fail by design.
  const PAGES = [
    "https://info.arxiv.org/help/moderation/index.html",
    "https://info.arxiv.org/help/submit/index.html",
    "https://www.biorxiv.org/about/FAQ",
    "https://www.medrxiv.org/about/FAQ",
    "https://lean-lang.org/about/",
    "https://lean-lang.org/documentation/",
  ];
  /** Pages next to the six, which no list admits. */
  const SIBLINGS = [
    "https://info.arxiv.org/news/", "https://info.arxiv.org/about/", "https://info.arxiv.org/help", "https://info.arxiv.org/", "https://arxiv.org/help/submit",
    "https://www.arxiv.org/help/submit", "https://export.arxiv.org/help/",
    "https://www.biorxiv.org/about-biorxiv", "https://www.biorxiv.org/about", "https://www.biorxiv.org/submit-a-manuscript", "https://www.biorxiv.org/",
    "https://www.medrxiv.org/about-medrxiv", "https://www.medrxiv.org/about", "https://www.medrxiv.org/submit-a-manuscript", "https://www.medrxiv.org/",
    "https://lean-lang.org/", "https://lean-lang.org/blog/", "https://lean-lang.org/lean4/doc/", "https://lean-lang.org/aboutx/", "https://lean-lang.org/about",
    "https://lean-lang.org/documentation", "https://lean-lang.org/documentationx/", "https://lean-lang.org/theorem_proving_in_lean4/",
    "https://leanprover-community.github.io/", "https://leanprover-community.github.io/index.html", "https://leanprover-community.github.io/about.html",
  ];

  it("each of the six passes for lab_post and for no other kind", () => {
    for (const url of PAGES) {
      expect(kinds(url), url).toEqual(["lab_post"]);
      expect(primaryTest(url, SEED), url).toEqual({ kinds: ["lab_post"], refusal: null, by: null });
      for (const k of SOURCE_KINDS) expect(isPrimary(url, k, SEED), `${url} ${k}`).toBe(k === "lab_post");
      expect(primaryProblem(url, "lab_post", SEED), url).toBeNull();
    }
  });

  it("passes PRIMARY_ONLY in both modes: no type is read, so the URL test alone decides", () => {
    for (const url of PAGES) {
      expect(passesFor(url, null), url).toEqual(["lab_post"]);
      expect(passesFor(url, NO_TYPES), url).toEqual(["lab_post"]);
      expect(typePlanFor(url, SEED), url).toEqual({ branch: "none" });
      expect(typeFieldFor(url, SEED), url).toBeNull();
    }
  });

  it("is refused for every other kind as wrong_kind, and the message names lab_post", () => {
    for (const url of PAGES) {
      for (const k of SOURCE_KINDS.filter((x) => x !== "lab_post")) {
        const problem = primaryProblem(url, k, SEED);
        expect(problem?.code, `${url} ${k}`).toBe("wrong_kind");
        expect(problem?.message, `${url} ${k}`).toContain('"lab_post"');
      }
    }
  });

  it("each is listed by one new publisher entry, and by no other publisher, resolver, registry, lab, checker or statement entry", () => {
    const expected: [string, string][] = [
      [PAGES[0]!, "arxiv-help"], [PAGES[1]!, "arxiv-help"], [PAGES[2]!, "biorxiv-about"], [PAGES[3]!, "medrxiv-about"], [PAGES[4]!, "lean-lang"], [PAGES[5]!, "lean-lang"],
    ];
    for (const [url, id] of expected) {
      expect(publishersFor(url, SEED).map((p) => p.id), url).toEqual([id]);
      expect(checkersFor(url, SEED), url).toEqual([]);
    }
  });

  it("the www and the bare host of bioRxiv, medRxiv and Lean read alike, in any case, and a host that only ends like one is no host of it", () => {
    for (const url of [
      "https://biorxiv.org/about/FAQ", "https://www.biorxiv.org/about/FAQ", "https://medrxiv.org/about/FAQ", "https://www.medrxiv.org/about/FAQ",
      "https://lean-lang.org/about/", "https://www.lean-lang.org/about/", "https://LEAN-LANG.ORG/About/", "https://lean-lang.org/DOCUMENTATION/x", "https://lean-lang.org//about/x",
      "https://lean-lang.org/%61bout/x", "https://Info.Arxiv.Org/Help/Submit/Index.html", "https://info.arxiv.org./help/submit/index.html",
    ]) expect(kinds(url), url).toEqual(["lab_post"]);
    expect(kinds("https://lean-lang.org.example.com/about/")).toEqual([]);
    expect(kinds("https://notlean-lang.org/about/")).toEqual([]);
    expect(kinds("https://biorxiv.org.example.com/about/")).toEqual([]);
  });

  it("a host entry also reads its subdomains (the file's rule, SPEC §4.11), so these entries admit /about/ and /help/ on subdomains too: known, not designed, and unread", () => {
    // The entries were written for the bare and www hosts, and a publisher entry has no exact-host form (`post-hosts.json` has `exact_hosts`),
    // so the rule widens each of them to every host beneath it. The first subdomain is made up; the other four are hosts the review of these entries
    // named (bioRxiv's connect and API hosts, Lean's package registry and web editor), which no one has read from here. The Kobol read of SPEC
    // §0.4 row 734 confirms that none holds user-contributed pages under /about/ or /help/. If one does, publishers gain `exact_hosts` (a code
    // change) or the entry loses the host, and this test changes with it.
    for (const url of [
      "https://sub.info.arxiv.org/help/x", "https://connect.biorxiv.org/about/x", "https://api.biorxiv.org/about/x",
      "https://reservoir.lean-lang.org/about/x", "https://live.lean-lang.org/about/x",
    ]) {
      expect(kinds(url), url).toEqual(["lab_post"]);
      expect(publishersFor(url, SEED).map((p) => p.id), url).toHaveLength(1);
    }
    // and only under the listed paths: a subdomain's other pages are no entry's
    for (const url of ["https://reservoir.lean-lang.org/", "https://reservoir.lean-lang.org/@owner/package", "https://live.lean-lang.org/", "https://sub.info.arxiv.org/news/"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
    }
  });

  it("the next path over is listed by no entry: a sibling page fails as unlisted for every kind", () => {
    for (const url of SIBLINGS) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
      for (const k of SOURCE_KINDS) expect(primaryProblem(url, k, SEED)?.code, `${url} ${k}`).toBe("unlisted");
    }
  });

  it("a path that climbs out of a listed one, or a different scheme or port, is read as it lands and fails", () => {
    for (const url of ["https://lean-lang.org/about/../blog/x", "https://lean-lang.org/documentation/%2e%2e/blog/x", "https://info.arxiv.org/help/../news/x"]) {
      expect(kinds(url), url).toEqual([]);
    }
    expect(primaryTest("http://lean-lang.org/about/", SEED).refusal).toBe("not_https");
    expect(primaryTest("https://lean-lang.org:8443/about/", SEED).refusal).toBe("port");
    expect(primaryTest("https://user@lean-lang.org/about/", SEED).refusal).toBe("user_info");
  });

  it("does not widen what the servers' existing entries list: their papers keep kind preprint alone, and the new paths are no preprints", () => {
    for (const url of [ARXIV, "https://arxiv.org/abs/2401.00001v2", "https://www.biorxiv.org/content/10.1101/2024.01.01.123456v1", "https://www.medrxiv.org/content/10.64898/2026.01.01.123456v1"]) {
      expect(kinds(url), url).toEqual(["preprint"]);
    }
    for (const url of PAGES) expect(isPrimary(url, "preprint", SEED), url).toBe(false);
    // the reverse also holds: a preprint's own path takes no lab_post from these entries
    expect(isPrimary(ARXIV, "lab_post", SEED)).toBe(false);
  });

  it("carries weight at the Claimed rung only: no other rung's evidence, current or as it stood before R1, takes a lab_post", () => {
    // This is why the pages are lab_post and not statement (statement counts for a setback, a confirmation, a use and a dispute): if a rung ever takes
    // a lab_post, these four entries need another look before the change merges.
    const rungsTaking = (table: Readonly<Record<string, readonly { kind: SourceKind }[]>>): string[] =>
      Object.entries(table).filter(([, rows]) => rows.some((r) => r.kind === "lab_post")).map(([rung]) => rung);
    expect(rungsTaking(RUNG_EVIDENCE)).toEqual(["claimed"]);
    expect(rungsTaking(RUNG_EVIDENCE_V04)).toEqual(["claimed"]);
  });

  it("a concept card's source list prints these pages as 'Lab post': a loose fit for a preprint server's help page, chosen for the rung weight above (SPEC §0.4 row 734)", () => {
    // The label and gloss belong to the kind (`sourceLine()` prints SOURCE_KIND_INFO), so they are the same for a lab's own post. If JL prefers another
    // gloss or a new kind for these pages, that is a code change that moves this test and the row with it.
    expect(SOURCE_KIND_INFO.lab_post.en).toBe("Lab post");
    expect(SOURCE_KIND_INFO.lab_post.means).toBe("a lab's own post about its own work");
  });

  it("holds only through these entries: without them the six are unlisted, and the file's other entries are the same", () => {
    const without = variant({ tiers: (t) => { t.publishers = t.publishers.filter((p: any) => !["arxiv-help", "biorxiv-about", "medrxiv-about", "lean-lang"].includes(p.id)); } });
    for (const url of PAGES) expect(primaryTest(url, without), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
    expect(without.sourceTiers.publishers.length + 4).toBe(SEED.sourceTiers.publishers.length);
    for (const url of [ARXIV, NATURE_PAPER, MATHLIB, TRIAL]) expect(primaryTest(url, without), url).toEqual(primaryTest(url, SEED));
  });
});

describe("source-tiers.json version 5: EarthArXiv, a preprint server (SPEC §8.14: a finding's earlier public record)", () => {
  const PAGE = "https://eartharxiv.org/repository/view/9742/";
  const PAGES = [PAGE, "https://eartharxiv.org/repository/view/9742", "https://www.eartharxiv.org/repository/view/9742/", "https://eartharxiv.org/repository/view/9742/#abstract"];

  it("a repository page passes for kind preprint and for no other kind, with no type read", () => {
    for (const url of PAGES) {
      expect(kinds(url), url).toEqual(["preprint"]);
      expect(primaryTest(url, SEED), url).toEqual({ kinds: ["preprint"], refusal: null, by: null });
      for (const k of SOURCE_KINDS) expect(isPrimary(url, k, SEED), `${url} ${k}`).toBe(k === "preprint");
      expect(passesFor(url, null), url).toEqual(["preprint"]);
      expect(passesFor(url, NO_TYPES), url).toEqual(["preprint"]);
      expect(typePlanFor(url, SEED), url).toEqual({ branch: "none" });
    }
  });

  it("the rest of the site and other schemes, ports and user info are not what the entry admits", () => {
    for (const url of [
      "https://eartharxiv.org/", "https://eartharxiv.org/repository/", "https://eartharxiv.org/repository/list/", "https://eartharxiv.org/about/", "https://eartharxiv.org/repository/viewx/9742/",
      "https://eartharxiv.org/news/ut-sample",
    ]) expect(kinds(url), url).toEqual([]);
    expect(primaryTest("http://eartharxiv.org/repository/view/9742/", SEED).refusal).toBe("not_https");
    expect(primaryTest("https://eartharxiv.org:8443/repository/view/9742/", SEED).refusal).toBe("port");
    expect(primaryTest("https://user@eartharxiv.org/repository/view/9742/", SEED).refusal).toBe("user_info");
  });

  it("holds only through this entry: without it the page is unlisted, and the file's other entries are the same", () => {
    const without = variant({ tiers: (t) => { t.publishers = t.publishers.filter((p: any) => p.id !== "eartharxiv"); } });
    expect(primaryTest(PAGE, without)).toEqual({ kinds: [], refusal: "unlisted", by: null });
    expect(without.sourceTiers.publishers.length + 1).toBe(SEED.sourceTiers.publishers.length);
    for (const url of [ARXIV, NATURE_PAPER, MATHLIB, TRIAL]) expect(primaryTest(url, without), url).toEqual(primaryTest(url, SEED));
  });
});

describe("labs.json: Math, Inc., a party to the work and its own pages as lab_post and nothing else (SPEC §0.4 row 869)", () => {
  // Math, Inc. is a maker of part of the sphere-packing formalisation that its own page reports (the page says Gauss "helped formally verify" the
  // result; others launched the project), so the page can only ever be a statement of its own part: kind lab_post, whose one rung weight is
  // Claimed. A checkers.json entry would let a party's page show a Checked rung (RUNG_EVIDENCE's `outside` compares names only), so there is none.
  // Kobol read /sphere-packing on 2026-12-12 (200, an HTML page whose article text reads without a browser, no form); /blog was seen as a site path
  // and not read, and the one post read lives at /sphere-packing.
  const PAGES = ["https://www.math.inc/sphere-packing", "https://math.inc/sphere-packing", "https://www.math.inc/blog", "https://math.inc/blog", "https://www.math.inc/blog/a-post"];
  /** Pages of the site that the entry leaves out: the home page, the two pages Kobol did not read (a job page may take uploads, a sign-up page forms), and other paths. */
  const OUT = [
    "https://math.inc/", "https://www.math.inc/", "https://www.math.inc/careers", "https://www.math.inc/early-access", "https://www.math.inc/about",
    "https://www.math.inc/sphere", "https://www.math.inc/Careers", "https://www.math.inc/news",
  ];
  const entry = (): any => RAW.labs.labs.find((l: any) => l.id === "math-inc");

  it("is the one entry of the file's end, with its two hosts and the two paths the Kobol read and the blog name, and no `/`", () => {
    expect(entry()).toEqual({ id: "math-inc", name: "Math, Inc.", hosts: ["math.inc", "www.math.inc"], paths: ["/sphere-packing", "/blog"] });
    expect(RAW.labs.labs.at(-1).id).toBe("math-inc");
    expect(SEED.labs.labs).toHaveLength(13);
    // a `/` path would take /careers and /early-access, which no one has read
    expect(entry().paths).not.toContain("/");
  });

  it("each page passes for lab_post and for no other kind, with no type read", () => {
    for (const url of PAGES) {
      expect(kinds(url), url).toEqual(["lab_post"]);
      expect(primaryTest(url, SEED), url).toEqual({ kinds: ["lab_post"], refusal: null, by: null });
      for (const k of SOURCE_KINDS) expect(isPrimary(url, k, SEED), `${url} ${k}`).toBe(k === "lab_post");
      expect(passesFor(url, null), url).toEqual(["lab_post"]);
      expect(passesFor(url, NO_TYPES), url).toEqual(["lab_post"]);
      expect(typePlanFor(url, SEED), url).toEqual({ branch: "none" });
      expect(primaryProblem(url, "lab_post", SEED), url).toBeNull();
    }
  });

  it("is refused for every other kind as wrong_kind, and the message names lab_post", () => {
    for (const url of PAGES) {
      for (const k of SOURCE_KINDS.filter((x) => x !== "lab_post")) {
        const problem = primaryProblem(url, k, SEED);
        expect(problem?.code, `${url} ${k}`).toBe("wrong_kind");
        expect(problem?.message, `${url} ${k}`).toContain('"lab_post"');
      }
    }
  });

  it("is no checker: no checkers.json entry lists the page, so it has no checker kind, no checker rung and no route, whatever the finding says of it", () => {
    for (const url of PAGES) {
      expect(checkersFor(url, SEED), url).toEqual([]);
      expect(checkerFor(url, SEED), url).toBeNull();
      expect(checkerRungsFor(url, SEED), url).toBeNull();
      expect(publishersFor(url, SEED), url).toEqual([]);
    }
    expect(SEED.checkers.checkers.flatMap((c) => c.hosts).filter((h) => h === "math.inc" || h.endsWith(".math.inc"))).toEqual([]);
    expect(SEED.sourceTiers.registries.flatMap((r) => r.hosts).filter((h) => h === "math.inc" || h.endsWith(".math.inc"))).toEqual([]);
  });

  it("the rest of the site is listed by no entry: the home page, /careers, /early-access and the next paths over fail as unlisted for every kind", () => {
    for (const url of OUT) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
      for (const k of SOURCE_KINDS) expect(primaryProblem(url, k, SEED)?.code, `${url} ${k}`).toBe("unlisted");
    }
  });

  it("a path is a plain prefix, so /blog also admits /blogger and /sphere-packing also admits /sphere-packing-notes: known, not designed", () => {
    for (const url of ["https://www.math.inc/blogger", "https://www.math.inc/sphere-packing-notes", "https://www.math.inc/blog/"]) expect(kinds(url), url).toEqual(["lab_post"]);
  });

  it("reads the www and the bare host alike, in any case and with a trailing dot, and a host that only ends like it is no host of it", () => {
    for (const url of ["https://MATH.INC/sphere-packing", "https://Www.Math.Inc/Sphere-Packing", "https://www.math.inc./sphere-packing", "https://www.math.inc//blog", "https://www.math.inc/%73phere-packing"]) {
      expect(kinds(url), url).toEqual(["lab_post"]);
    }
    for (const url of ["https://notmath.inc/sphere-packing", "https://math.inc.example.com/sphere-packing", "https://math.com/sphere-packing", "https://math.inc.evil.example/blog"]) {
      expect(kinds(url), url).toEqual([]);
    }
  });

  it("a host entry also reads its subdomains (the file's rule, SPEC §4.11), so /sphere-packing and /blog on app.math.inc pass too: known and unread", () => {
    // Kobol (2026-12-12): www is the site (on Vercel); app.math.inc resolves but its certificate has expired and it serves nothing; blog, api, docs, mail and
    // gauss have no record. An address on app.math.inc therefore fails the snapshot read and not the URL test. A labs entry has no exact-host form, so if a
    // subdomain ever serves pages of other people, labs.json gains one (a code change) or the entry drops the host, and this test changes with it.
    for (const url of ["https://app.math.inc/sphere-packing", "https://app.math.inc/blog", "https://anything.math.inc/blog/x"]) expect(kinds(url), url).toEqual(["lab_post"]);
    for (const url of ["https://app.math.inc/", "https://app.math.inc/login", "https://app.math.inc/careers"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
    }
  });

  it("a path that climbs out of a listed one, or a different scheme or port, is read as it lands and fails", () => {
    expect(kinds("https://www.math.inc/blog/../careers")).toEqual([]);
    expect(kinds("https://www.math.inc/sphere-packing/%2e%2e/careers")).toEqual([]);
    expect(primaryTest("http://www.math.inc/sphere-packing", SEED).refusal).toBe("not_https");
    expect(primaryTest("https://www.math.inc:8443/sphere-packing", SEED).refusal).toBe("port");
    expect(primaryTest("https://user@www.math.inc/sphere-packing", SEED).refusal).toBe("user_info");
  });

  it("carries weight at the Claimed rung only: it is the kind of the v4 own-page entries, which no other rung's evidence takes, current or as it stood before R1", () => {
    const rungsTaking = (table: Readonly<Record<string, readonly { kind: SourceKind }[]>>): string[] =>
      Object.entries(table).filter(([, rows]) => rows.some((r) => r.kind === "lab_post")).map(([rung]) => rung);
    expect(rungsTaking(RUNG_EVIDENCE)).toEqual(["claimed"]);
    expect(rungsTaking(RUNG_EVIDENCE_V04)).toEqual(["claimed"]);
    for (const url of PAGES) expect(kinds(url), url).not.toContain("checker");
  });

  it("holds only through its entry: without it the pages are unlisted, and every other entry of the file reads the same", () => {
    const without = variant({ labs: (l) => { l.labs = l.labs.filter((x: any) => x.id !== "math-inc"); } });
    for (const url of PAGES) expect(primaryTest(url, without), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
    expect(without.labs.labs.length + 1).toBe(SEED.labs.labs.length);
    for (const url of [ARXIV, NATURE_PAPER, MATHLIB, TRIAL, "https://openai.com/index/a-post/", "https://info.arxiv.org/help/submit/index.html"]) expect(primaryTest(url, without), url).toEqual(primaryTest(url, SEED));
  });

  it("a wider entry would admit what Kobol did not read: with the path `/`, /careers and /early-access pass (so the pins above are the entry's paths, not the host's)", () => {
    const wide = variant({ labs: (l) => { l.labs.find((x: any) => x.id === "math-inc").paths = ["/"]; } });
    for (const url of OUT.slice(0, 4)) expect(primaryKindsFor(url, wide), url).toEqual(["lab_post"]);
  });
});

describe("source-tiers.json version 6 and checkers.json: the Archive of Formal Proofs, a registry of kind proof and a curator's record (SPEC §0.4 row 869)", () => {
  // The AFP's editors review and accept every entry ("Submissions are refereed", Kobol's read of 2026-12-12), so an entry page is a curator's record for a
  // Lean, Coq or Isabelle `proof` finding (SPEC §4.12 `accepted`). It is a `curator` entry and not `machine_proof`: `acceptedFact()` accepts a machine_proof
  // entry for the two mathlib ids alone and `curatorRungsFor()` leaves every machine_proof entry out, so a machine_proof AFP entry could never lift a finding.
  const PAGE = "https://isa-afp.org/entries/Prime_Number_Theorem.html";
  const WWW = "https://www.isa-afp.org/entries/Prime_Number_Theorem.html";
  const DEVEL = "https://devel.isa-afp.org/entries/Prime_Number_Theorem.html";
  const registry = (): any => RAW.tiers.registries.find((r: any) => r.id === "isa-afp");
  const checker = (): any => RAW.checkers.checkers.find((c: any) => c.id === "isa-afp");

  it("is one registries entry (kind proof, the entry pages, the development host denied) and one checkers entry (Checked, route curator, no deny path)", () => {
    expect(registry()).toEqual({
      id: "isa-afp", name: "Archive of Formal Proofs", hosts: ["isa-afp.org", "www.isa-afp.org"], kinds: ["proof"], paths: ["/entries/"],
      deny_hosts: ["devel.isa-afp.org"], deny_paths: [],
    });
    expect(checker()).toEqual({
      id: "isa-afp", name: "Archive of Formal Proofs", hosts: ["isa-afp.org", "www.isa-afp.org"], paths: ["/entries/"], rungs: ["checked"], deny_paths: [], route: "curator",
    });
    expect(RAW.tiers.version).toBe(6);
    expect(SEED.sourceTiers.registries).toHaveLength(8);
    expect(SEED.checkers.checkers).toHaveLength(19);
    // the bare listing page at /entries/ answers 404 (Kobol): the path is a prefix for /entries/<Name>.html, so no entry page is listed by anything wider
    expect(checker().paths).not.toContain("/");
    // a publisher entry would give kind paper or preprint to everything that reads those kinds (the rung watch, collect, journals): none was added
    expect(RAW.tiers.publishers.flatMap((p: any) => p.hosts).filter((h: string) => h.endsWith("isa-afp.org"))).toEqual([]);
  });

  it("an entry page on the bare host and on www passes for proof and checker and for no other kind, with no type read", () => {
    for (const url of [PAGE, WWW]) {
      expect(kinds(url), url).toEqual(["proof", "checker"]);
      expect(primaryTest(url, SEED), url).toEqual({ kinds: ["proof", "checker"], refusal: null, by: null });
      for (const k of SOURCE_KINDS) expect(isPrimary(url, k, SEED), `${url} ${k}`).toBe(k === "proof" || k === "checker");
      expect(passesFor(url, null), url).toEqual(["proof", "checker"]);
      expect(passesFor(url, NO_TYPES), url).toEqual(["proof", "checker"]);
      expect(typePlanFor(url, SEED), url).toEqual({ branch: "none" });
      expect(typeFieldFor(url, SEED), url).toBeNull();
      expect(publishersFor(url, SEED), url).toEqual([]);
      for (const k of SOURCE_KINDS.filter((x) => x !== "proof" && x !== "checker")) {
        const problem = primaryProblem(url, k, SEED);
        expect(problem?.code, `${url} ${k}`).toBe("wrong_kind");
        expect(problem?.message, `${url} ${k}`).toContain('"proof"');
        expect(problem?.message, `${url} ${k}`).toContain('"checker"');
      }
    }
    // the archive is no journal, no preprint server and no institution of the statement suffixes
    for (const k of ["paper", "preprint", "notice", "statement", "dataset", "lab_post", "post", "registry"] as const) expect(isPrimary(PAGE, k, SEED), k).toBe(false);
  });

  it("is listed as a curator's record: one checker entry, Checked only, route curator, so the Checked rung and no other", () => {
    for (const url of [PAGE, WWW]) {
      expect(checkersFor(url, SEED).map((c) => c.id), url).toEqual(["isa-afp"]);
      expect(checkerFor(url, SEED)).toMatchObject({ id: "isa-afp", name: "Archive of Formal Proofs", route: "curator", rungs: ["checked"] });
      expect(checkerRungsFor(url, SEED), url).toEqual(["checked"]);
    }
    expect(SEED.checkers.checkers.find((c) => c.id === "isa-afp")!.route).toBe("curator");
  });

  it("the development host is refused for every kind by the registry entry's deny_hosts: no proof, no checker, and the refusal names the host", () => {
    for (const url of [DEVEL, "https://devel.isa-afp.org/entries/", "https://devel.isa-afp.org/", "https://sub.devel.isa-afp.org/entries/X.html", "https://DEVEL.isa-afp.org./entries/X.html"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "denied_registry", by: "devel.isa-afp.org" });
      for (const k of SOURCE_KINDS) {
        expect(isPrimary(url, k, SEED), `${url} ${k}`).toBe(false);
        expect(primaryProblem(url, k, SEED)?.code, `${url} ${k}`).toBe("denied_registry");
      }
      expect(passesFor(url, null), url).toEqual([]);
      expect(checkersFor(url, SEED), url).toEqual([]);
      expect(checkerFor(url, SEED), url).toBeNull();
      expect(checkerRungsFor(url, SEED), url).toBeNull();
    }
    // a candidate on it is dropped with the same reason
    expect(candidateRefusal({ url: DEVEL, types: [] }, SEED)).toBe("denied_registry");
  });

  it("the deny sits in the registries entry because a checkers.json entry has no deny_hosts: without it the development host passes, as proof and as checker", () => {
    const noDeny = variant({ tiers: (t) => { t.registries.find((r: any) => r.id === "isa-afp").deny_hosts = []; } });
    expect(primaryTest(DEVEL, noDeny)).toEqual({ kinds: ["proof", "checker"], refusal: null, by: null });
    expect(checkersFor(DEVEL, noDeny).map((c) => c.id)).toEqual(["isa-afp"]);
    // and without the registries entry at all, the checker entry alone admits it, since a host entry reads subdomains
    const noRegistry = variant({ tiers: (t) => { t.registries = t.registries.filter((r: any) => r.id !== "isa-afp"); } });
    expect(primaryTest(DEVEL, noRegistry)).toEqual({ kinds: ["checker"], refusal: null, by: null });
    expect(primaryTest(PAGE, noRegistry)).toEqual({ kinds: ["checker"], refusal: null, by: null });
  });

  it("holds only through its entries: without the checker the page is a proof alone, without the registry a checker alone, without both unlisted", () => {
    const noChecker = variant({ checkers: (c) => { c.checkers = c.checkers.filter((k: any) => k.id !== "isa-afp"); } });
    expect(primaryTest(PAGE, noChecker)).toEqual({ kinds: ["proof"], refusal: null, by: null });
    expect(checkersFor(PAGE, noChecker)).toEqual([]);
    expect(primaryTest(DEVEL, noChecker).refusal).toBe("denied_registry");
    const neither = variant({
      tiers: (t) => { t.registries = t.registries.filter((r: any) => r.id !== "isa-afp"); },
      checkers: (c) => { c.checkers = c.checkers.filter((k: any) => k.id !== "isa-afp"); },
    });
    for (const url of [PAGE, WWW, DEVEL]) expect(primaryTest(url, neither), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
    for (const url of [ARXIV, NATURE_PAPER, MATHLIB, TRIAL]) expect(primaryTest(url, neither), url).toEqual(primaryTest(url, SEED));
  });

  it("the rest of the archive is listed by no entry: the author, topic, statistics, download, submission, about, help and release pages, /entries without its slash and /entries.html fail as unlisted", () => {
    for (const url of [
      "https://isa-afp.org/", "https://www.isa-afp.org/", "https://isa-afp.org/authors/eberl/", "https://isa-afp.org/topics/", "https://isa-afp.org/topics/mathematics/",
      "https://isa-afp.org/statistics/", "https://isa-afp.org/download/", "https://isa-afp.org/submission/", "https://isa-afp.org/about/", "https://isa-afp.org/help/",
      "https://isa-afp.org/release/afp-Prime_Number_Theorem-2018-09-19.tar.gz", "https://isa-afp.org/index.xml", "https://isa-afp.org/entries", "https://isa-afp.org/entries.html",
      "https://isa-afp.org/entry/Prime_Number_Theorem.html", "https://isa-afp.org/entriesx",
    ]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
      for (const k of SOURCE_KINDS) expect(primaryProblem(url, k, SEED)?.code, `${url} ${k}`).toBe("unlisted");
    }
  });

  it("the sites the archive links to are listed by no entry: Isabelle's own pages and dblp", () => {
    for (const url of ["https://isabelle.in.tum.de/", "https://isabelle.in.tum.de/dist/Isabelle/doc/tutorial.pdf", "https://dblp.uni-trier.de/db/journals/afp/"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
    }
  });

  it("a path is a plain prefix, so /entries/ itself passes though it answers 404 (Kobol 2026-12-12): known, a cite is an entry page /entries/<Name>.html", () => {
    // `/entries/` is the prefix: the bare listing and anything under it pass, and `/entries` or `/entriesx` (no slash after `entries`) is not under it.
    expect(kinds("https://isa-afp.org/entries/")).toEqual(["proof", "checker"]);
    expect(kinds("https://isa-afp.org/entries/Prime_Number_Theorem.html#abstract")).toEqual(["proof", "checker"]);
    expect(kinds("https://isa-afp.org/entriesx/Prime_Number_Theorem.html")).toEqual([]);
  });

  it("reads the bare and the www host alike, in any case and with a trailing dot; a host that only ends like it is no host of it", () => {
    for (const url of ["https://ISA-AFP.ORG/Entries/Prime_Number_Theorem.html", "https://isa-afp.org./entries/x.html", "https://www.isa-afp.org//entries/x.html", "https://isa-afp.org/%65ntries/x.html"]) {
      expect(kinds(url), url).toEqual(["proof", "checker"]);
    }
    for (const url of ["https://notisa-afp.org/entries/x.html", "https://isa-afp.org.example.com/entries/x.html", "https://isa-afp.com/entries/x.html"]) expect(kinds(url), url).toEqual([]);
  });

  it("a host entry also reads its subdomains (the file's rule, SPEC §4.11), so an entry page on any other subdomain passes too: known and unread, the development host aside", () => {
    // Kobol (2026-12-12) found devel.isa-afp.org the only subdomain the site links to; no one has read any other. If one holds pages that are no accepted
    // entry, the registry entry gains it in deny_hosts, like the development host.
    for (const url of ["https://sub.isa-afp.org/entries/x.html", "https://mirror.isa-afp.org/entries/x.html"]) expect(kinds(url), url).toEqual(["proof", "checker"]);
    expect(primaryTest("https://sub.isa-afp.org/", SEED)).toEqual({ kinds: [], refusal: "unlisted", by: null });
  });

  it("a path that climbs out of /entries/, or a different scheme or port, is read as it lands and fails", () => {
    expect(kinds("https://isa-afp.org/entries/../authors/x/")).toEqual([]);
    expect(kinds("https://isa-afp.org/entries/%2e%2e/topics/")).toEqual([]);
    expect(primaryTest("http://isa-afp.org/entries/x.html", SEED).refusal).toBe("not_https");
    expect(primaryTest("https://isa-afp.org:8443/entries/x.html", SEED).refusal).toBe("port");
    expect(primaryTest("https://user@isa-afp.org/entries/x.html", SEED).refusal).toBe("user_info");
  });

  it("does not move what the Lean entries list: mathlib keeps machine_proof and its kinds", () => {
    expect(kinds(MATHLIB)).toEqual(["proof", "dataset", "checker"]);
    expect(checkerFor(MATHLIB, SEED)?.route).toBe("machine_proof");
    expect(kinds("https://leanprover-community.github.io/mathlib4_docs/Mathlib/Order/Basic.html")).toEqual(["proof", "checker"]);
  });
});

describe("decision 1: BLOCKED_HOSTS is read before any allowlist", () => {
  it("gist, api and codeload under github.com fail for every kind, though github.com is a registry host", () => {
    for (const url of [
      "https://gist.github.com/someone/abc123",
      "https://api.github.com/repos/leanprover-community/mathlib4",
      "https://codeload.github.com/leanprover-community/mathlib4/zip/refs/heads/master",
      "https://raw.githubusercontent.com/leanprover-community/mathlib4/master/Mathlib/Order/Basic.lean",
    ]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "blocked_host", by: blockedEntry(url)!.pattern });
      expect(primaryProblem(url, "dataset", SEED)?.code).toBe("blocked_host");
    }
    expect(kinds(MATHLIB)).toEqual(["proof", "dataset", "checker"]);
    expect(kinds("https://github.com/someone/abc123")).toEqual(["proof", "dataset"]);
  });

  /** A URL each entry blocks, by the entry's form. */
  function blockedSample(pattern: string): string {
    switch (blockedForm(pattern)) {
      case "host":
        return `https://www.${pattern}/x`;
      case "path": {
        const slash = pattern.indexOf("/");
        return `https://www.${pattern.slice(0, slash)}${pattern.slice(slash)}`;
      }
      case "suffix":
        return `https://abcdefghijklmnop${pattern}/x`;
      case "label":
        return `https://${pattern}.example/x`;
    }
  }

  it("every entry fails for every kind, even when a lab, a checker and a publisher name the host for every path", () => {
    for (const entry of BLOCKED_HOSTS) {
      const url = blockedSample(entry.pattern);
      const host = new URL(url).hostname;
      const config = variant({
        labs: (l) => l.labs.push({ id: "listed-lab", name: "A lab", hosts: [host], paths: ["/"] }),
        checkers: (c) => c.checkers.push({ id: "listed-checker", name: "A checker", hosts: [host], paths: ["/"], rungs: ["checked"] }),
        tiers: (t) => t.publishers.push({
          id: "listed-publisher", name: "A publisher", hosts: [host], kinds: ["paper"], paths: ["/"], deny_paths: [], reaction_paths: [],
          type_field: null, types: {},
        }),
      });
      expect(primaryTest(url, config), url).toEqual({ kinds: [], refusal: "blocked_host", by: blockedEntry(url)!.pattern });
      expect(checkerRungsFor(url, config), url).toBeNull();
      // the same lists pass the twin host that no entry blocks
      const twin = url.replace(host, `unblocked-${host.replaceAll(".", "-")}.example.org`);
      const twinConfig = variant({ labs: (l) => l.labs.push({ id: "twin-lab", name: "A lab", hosts: [new URL(twin).hostname], paths: ["/"] }) });
      expect(kinds(twin, twinConfig), twin).toEqual(["lab_post"]);
    }
  });

  it("a path entry blocks its prefix only: the rest of the host passes for the lab that lists it", () => {
    const config = variant({ labs: (l) => l.labs.push({ id: "google-research", name: "Google Research", hosts: ["google.com"], paths: ["/"] }) });
    expect(primaryTest("https://www.google.com/url", config)).toEqual({ kinds: [], refusal: "blocked_host", by: "google.com/url" });
    expect(kinds("https://www.google.com/research/x", config)).toEqual(["lab_post"]);
    expect(primaryTest("https://news.google.com/articles/x", config)).toEqual({ kinds: [], refusal: "blocked_host", by: "news.google.com" });
  });
});

describe("decision 2: a host a resolver or registry names passes for that entry's kinds only", () => {
  it("the .gov suffix never makes a PubMed or PMC record or a ClinicalTrials.gov page a statement", () => {
    for (const url of [PUBMED, "https://pubmed.ncbi.nlm.nih.gov/", PMC, PMC_LEGACY, TRIAL]) {
      expect(isPrimary(url, "statement", SEED), url).toBe(false);
      expect(primaryProblem(url, "statement", SEED)?.code, url).toBe("wrong_kind");
    }
    expect(kinds(TRIAL)).toEqual(["registry", "checker"]);
  });

  it("nor any other page of such a host: off the entry's paths it is unlisted", () => {
    for (const url of ["https://www.ncbi.nlm.nih.gov/gene/7157", "https://ncbi.nlm.nih.gov/books/x", "https://clinicaltrials.gov/about-site/about-ctg",
      "https://pmc.ncbi.nlm.nih.gov/about/intro/"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
    }
    // EMBL-EBI under .ac.uk lists every path, for its two kinds only
    expect(kinds("https://www.ebi.ac.uk/about/news/x")).toEqual(["dataset", "registry"]);
  });

  it("a .gov host that no resolver or registry names is still a statement", () => {
    expect(kinds("https://www.nih.gov/news-events/news-releases/x")).toEqual(["statement"]);
    expect(kinds("https://www.nlm.nih.gov/news/x.html")).toEqual(["statement"]);
  });

  it("a checker or lab entry may name such a host for checker or lab_post", () => {
    expect(kinds(MATHLIB)).toEqual(["proof", "dataset", "checker"]);
    const config = variant({ labs: (l) => l.labs.push({ id: "deepmind-code", name: "Google DeepMind code", hosts: ["github.com"], paths: ["/google-deepmind/"] }) });
    expect(kinds("https://github.com/google-deepmind/alphafold3", config)).toEqual(["proof", "dataset", "lab_post"]);
    expect(kinds("https://github.com/someone/alphafold3", config)).toEqual(["proof", "dataset"]);
  });

  it("a statement entry naming a registry's host gives it no statement either", () => {
    const config = variant({ tiers: (t) => t.statement_suffixes.push("zenodo.org", "rcsb.org/news") });
    expect(kinds("https://zenodo.org/records/1", config)).toEqual(["dataset"]);
    expect(primaryTest("https://zenodo.org/communities/x", config)).toEqual({ kinds: [], refusal: "unlisted", by: null });
    expect(kinds("https://www.rcsb.org/news/x", config)).toEqual([]);
    // a host no resolver or registry names takes the same entries
    const free = variant({ tiers: (t) => t.statement_suffixes.push("zenodo-news.org") });
    expect(kinds("https://zenodo-news.org/x", free)).toEqual(["statement"]);
  });
});

describe("decision 3: statement_suffixes in their three forms, for kind statement only", () => {
  it("a suffix (it starts with a dot) matches any host that ends with it", () => {
    for (const url of ["https://news.mit.edu/2025/x", "https://www.ox.ac.uk/news/x", "https://www.nasa.gov/x", "https://www.who.int/news/item/x",
      "https://commission.europa.eu/x", "https://www.go.jp/x"]) {
      expect(kinds(url), url).toEqual(["statement"]);
    }
    // Taiwan's, mainland China's, Hong Kong's, Singapore's and Australia's universities sit under their own .edu.<cc> forms (K1d)
    for (const url of ["https://www.ntu.edu.tw/x", "https://www.pku.edu.cn/x", "https://www.hku.edu.hk/x", "https://www.nus.edu.sg/x", "https://www.unimelb.edu.au/x"]) {
      expect(kinds(url), url).toEqual(["statement"]);
    }
    for (const url of ["https://mit.edu.example.com/x", "https://example.com/news.mit.edu", "https://www.notgov/x", "https://www.ntu.edu.tw.example.com/x"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
    }
  });

  it("a host matches the host and its subdomains, never a look-alike", () => {
    for (const url of ["https://mpg.de/x", "https://www.mpg.de/x", "https://www.biochem.mpg.de/x", "https://www.sinica.edu.tw/x"]) {
      expect(kinds(url), url).toEqual(["statement"]);
    }
    for (const url of ["https://notmpg.de/x", "https://mpg.de.example.com/x", "https://www.mpg.dev/x", "https://example.com/mpg.de"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
    }
  });

  it("a host with a path prefix matches that host and its subdomains under the plain prefix", () => {
    for (const url of ["https://www.cell.com/newsroom/x", "https://cell.com/newsroom", "https://www.cell.com/newsroomx", "https://www.eurekalert.org/news-releases/1012345",
      "https://www.cell.com/NewsRoom/x", "https://www.cell.com//newsroom/x"]) {
      expect(kinds(url), url).toEqual(["statement"]);
    }
    for (const url of ["https://www.cell.com/news/x", "https://www.eurekalert.org/news-releases", "https://www.eurekalert.org/multimedia/1",
      "https://example.org/cell.com/newsroom", "https://notcell.com/newsroom/x", "https://www.cell.com/x?go=/newsroom/"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
    }
  });

  it("gives kind statement and no other", () => {
    for (const url of ["https://news.mit.edu/2025/x", "https://www.mpg.de/x", "https://www.cell.com/newsroom/x"]) {
      for (const k of SOURCE_KINDS) expect(isPrimary(url, k, SEED), `${url} ${k}`).toBe(k === "statement");
    }
  });
});

describe("decision 4: an address that is not https, or has user info, fails for every kind", () => {
  it("http, another scheme or text that is no URL fails as not_https", () => {
    for (const url of ["http://www.nature.com/articles/s41586-024-07487-w", "ftp://arxiv.org/abs/2401.00001", "//www.nature.com/articles/s41586",
      "www.nature.com/articles/s41586", "", "not a url", "mailto:x@example.org", "data:text/html,x", "javascript:void(0)"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "not_https", by: null });
      for (const k of SOURCE_KINDS) expect(primaryProblem(url, k, SEED)?.code, url).toBe("not_https");
    }
  });

  it("a user name or a password fails as user_info", () => {
    for (const url of ["https://user@www.nature.com/articles/s41586", "https://user:secret@www.nature.com/articles/s41586", "https://:secret@www.nature.com/articles/s41586"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "user_info", by: null });
    }
  });

  it("an upper-case scheme is still https", () => {
    expect(kinds("HTTPS://www.nature.com/articles/s41586-024-07487-w")).toEqual(["paper", "notice"]);
  });

  it("every helper reads such an address as listing nothing", () => {
    for (const url of ["http://www.nature.com/articles/s41586", "https://user@www.fda.gov/x", "http://pubmed.ncbi.nlm.nih.gov/1/", "http://doi.org/10.1038/x"]) {
      expect(publishersFor(url, SEED), url).toEqual([]);
      expect(checkersFor(url, SEED), url).toEqual([]);
      expect(checkerRungsFor(url, SEED), url).toBeNull();
      expect(typePlanFor(url, SEED), url).toEqual({ branch: "none" });
      expect(typeFieldFor(url, SEED), url).toBeNull();
    }
    expect(candidateRefusal({ url: "http://arxiv.org/abs/2401.00001", types: [] }, SEED)).toBe("not_https");
    expect(candidateRefusal({ url: "https://user@arxiv.org/abs/2401.00001", types: [] }, SEED)).toBe("user_info");
  });
});

describe("every seed entry passes for its own kinds", () => {
  const T = SEED.sourceTiers;
  const sample = (host: string, prefix: string): string => `https://${host}${prefix}x`;

  it("each publisher host and path for each of its kinds, each reaction path for reaction", () => {
    for (const p of T.publishers) {
      for (const h of p.hosts) {
        for (const pre of p.paths) expect(kinds(sample(h, pre)), `${p.id} ${h}${pre}`).toEqual(expect.arrayContaining(p.kinds));
        for (const pre of p.reaction_paths) expect(kinds(sample(h, pre)), `${p.id} ${h}${pre}`).toContain("reaction");
      }
    }
    expect(kinds("https://nature.com/articles/d41586-x")).toEqual(["reaction"]);
  });

  it("each resolver and registry host and path for each of its kinds, never for statement", () => {
    for (const r of [...T.resolvers, ...T.registries]) {
      for (const h of r.hosts) {
        for (const pre of r.paths) {
          const got = kinds(sample(h, pre));
          expect(got, `${r.id} ${h}${pre}`).toEqual(expect.arrayContaining(r.kinds));
          expect(got, `${r.id} ${h}${pre}`).not.toContain("statement");
        }
      }
    }
  });

  it("each reaction source for reaction, each lab for lab_post, each checker for checker", () => {
    const lists: [readonly { id: string; hosts: readonly string[]; paths: readonly string[] }[], SourceKind][] = [
      [T.reaction_sources, "reaction"], [SEED.labs.labs, "lab_post"], [SEED.checkers.checkers, "checker"],
    ];
    for (const [entries, kind] of lists) {
      for (const e of entries) for (const h of e.hosts) for (const pre of e.paths) expect(kinds(sample(h, pre)), `${e.id} ${h}${pre}`).toContain(kind);
    }
  });

  it("each statement entry for statement, in its form", () => {
    for (const entry of T.statement_suffixes) {
      if (entry.startsWith(".")) {
        expect(kinds(`https://www.sample${entry}/x`), entry).toEqual(["statement"]);
      } else if (entry.includes("/")) {
        const slash = entry.indexOf("/");
        for (const host of [entry.slice(0, slash), `www.${entry.slice(0, slash)}`]) expect(kinds(sample(host, entry.slice(slash))), entry).toContain("statement");
      } else {
        for (const host of [entry, `www.${entry}`]) expect(kinds(`https://${host}/x`), entry).toContain("statement");
      }
    }
  });

  it("every press host, and every subdomain of one, fails for every kind, but where a post-hosts.json entry lists the path (kind post and no other)", () => {
    const postHosts = new Set([...SEED.postHosts.platforms, ...SEED.postHosts.pages].flatMap((e) => e.hosts));
    for (const press of T.press_hosts) {
      for (const host of [press, `www.${press}`]) {
        if ([...postHosts].some((h) => hostMatches(host, h))) {
          const got = kinds(`https://${host}/x`);
          expect(got.length === 0 || (got.length === 1 && got[0] === "post"), host).toBe(true);
          continue;
        }
        const t = primaryTest(`https://${host}/x`, SEED);
        expect(t.kinds, host).toEqual([]);
        expect(t.refusal, host).toBe("press_host");
        expect(hostMatches(host, t.by!), host).toBe(true);
        expect(T.press_hosts).toContain(t.by);
      }
    }
  });
});

// ── Part two: the edge cases ─────────────────────────────────────────────────────────────────────

describe("host matching", () => {
  it("a listed host matches itself and its subdomains, never a look-alike", () => {
    for (const url of ["https://nature.com/articles/s41586", "https://www.nature.com/articles/s41586", "https://sub.www.nature.com/articles/s41586",
      "https://idp.nature.com/articles/s41586"]) {
      expect(kinds(url), url).toEqual(["paper", "notice"]);
    }
    for (const url of ["https://www.nature.com.example.com/articles/s41586", "https://evilnature.com/articles/s41586", "https://www-nature.com/articles/s41586",
      "https://nature.co/articles/s41586", "https://nature.com.au/articles/s41586", "https://example.org/www.nature.com/articles/s41586"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
    }
  });

  it("a trailing dot and upper case name the same host; two trailing dots name none", () => {
    for (const url of ["https://www.nature.com./articles/s41586", "https://WWW.NATURE.COM/articles/s41586", "https://Www.Nature.Com./articles/s41586"]) {
      expect(kinds(url), url).toEqual(["paper", "notice"]);
    }
    expect(primaryTest("https://www.nature.com../articles/s41586", SEED).refusal).toBe("unlisted");
    expect(primaryTest("https://PHYS.ORG./news/x", SEED)).toEqual({ kinds: [], refusal: "press_host", by: "phys.org" });
    expect(primaryTest("https://notphys.org/news/x", SEED).refusal).toBe("unlisted");
  });

  it("the default port names the same host; any other port fails for every kind", () => {
    expect(kinds("https://www.nature.com:443/articles/s41586")).toEqual(["paper", "notice"]);
    for (const url of ["https://www.nature.com:8443/articles/s41586", "https://www.nature.com:80/articles/s41586", "https://arxiv.org:1/abs/2401.00001"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "port", by: null });
      expect(primaryProblem(url, "paper", SEED)?.code).toBe("port");
    }
  });
});

describe("path prefixes", () => {
  it("are plain string prefixes: /articles/s admits /articles/sx, on purpose", () => {
    for (const url of ["https://www.nature.com/articles/sx", "https://www.nature.com/articles/s", "https://www.nature.com/articles/scientific-reports"]) {
      expect(kinds(url), url).toEqual(["paper", "notice"]);
    }
    for (const url of ["https://www.nature.com/articles/", "https://www.nature.com/articles", "https://www.nature.com/news/x", "https://www.nature.com/",
      "https://www.nature.com", "https://www.nature.com/x/articles/s41586"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "unlisted", by: null });
    }
  });

  it("/ admits any path, the root included", () => {
    for (const url of ["https://journals.plos.org", "https://journals.plos.org/", "https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0000001"]) {
      expect(kinds(url), url).toEqual(["paper", "notice"]);
    }
  });

  it("are compared in matchPath() form: case, unreserved escapes and repeated slashes do not matter, a reserved escape does", () => {
    for (const url of ["https://www.nature.com/ARTICLES/S41586-024-07487-W", "https://www.nature.com/articles/%7341586-024", "https://www.nature.com//articles//s41586",
      "https://www.nature.com/%61rticles/s41586"]) {
      expect(kinds(url), url).toEqual(["paper", "notice"]);
    }
    expect(primaryTest("https://www.nature.com/articles%2Fs41586", SEED).refusal).toBe("unlisted");
  });

  it("never read the query or the fragment", () => {
    expect(kinds("https://arxiv.org/abs/2401.00001?context=cs#S2")).toEqual(["preprint"]);
    expect(primaryTest("https://arxiv.org/list?path=/abs/2401.00001", SEED).refusal).toBe("unlisted");
    expect(primaryTest("https://arxiv.org/#/abs/2401.00001", SEED).refusal).toBe("unlisted");
  });

  it("put a config prefix in the same form", () => {
    const config = variant({
      tiers: (t) => {
        t.publishers.find((p: any) => p.id === "nature").paths = ["/ARTICLES/S", "/%61rticles/nature"];
        t.publishers.find((p: any) => p.id === "science").deny_paths = ["/Content/Article/"];
        t.reaction_sources.find((r: any) => r.id === "smc").paths = ["/Expert-Reaction-"];
        t.statement_suffixes.push("example-institute.org/Press/");
      },
    });
    expect(kinds("https://www.nature.com/articles/s41586", config)).toEqual(["paper", "notice"]);
    expect(kinds("https://www.nature.com/articles/nature14539", config)).toEqual(["paper", "notice"]);
    expect(primaryTest("https://www.science.org/content/article/x", config).refusal).toBe("denied_path");
    expect(kinds(SMC, config)).toEqual(["reaction"]);
    expect(kinds("https://example-institute.org/press/x", config)).toEqual(["statement"]);
  });
});

describe("the deny lists", () => {
  it("a publisher's deny_paths fail its hosts for every kind, in any case or escape", () => {
    for (const url of [SCIENCE_NEWS, "https://science.org/content/article/x", "https://www.science.org/Content/%61rticle/x", "https://www.science.org//content/article/x"]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "denied_path", by: "/content/article/" });
    }
    expect(primaryTest("https://www.science.org/content/articles", SEED).refusal).toBe("unlisted");
    // another host's page under the same path is not denied
    expect(primaryTest("https://www.cell.com/content/article/x", SEED).refusal).toBe("unlisted");
  });

  it("every publisher's deny paths hold, the first publisher's included", () => {
    const config = variant({ tiers: (t) => { t.publishers[0].deny_paths = ["/articles/d41586-"]; } });
    expect(SEED.sourceTiers.publishers[0]!.id).toBe("nature");
    expect(primaryTest(NATURE_NV, config)).toEqual({ kinds: [], refusal: "denied_path", by: "/articles/d41586-" });
    expect(kinds(NATURE_PAPER, config)).toEqual(["paper", "notice"]);
    expect(primaryTest(SCIENCE_NEWS, config).refusal).toBe("denied_path");
  });

  it("a deny path is read before every allowlist, a statement entry and a lab included", () => {
    const config = variant({
      tiers: (t) => t.statement_suffixes.push("science.org"),
      labs: (l) => l.labs.push({ id: "aaas-lab", name: "A lab", hosts: ["science.org"], paths: ["/content/"] }),
    });
    expect(primaryTest(SCIENCE_NEWS, config)).toEqual({ kinds: [], refusal: "denied_path", by: "/content/article/" });
    expect(kinds("https://www.science.org/content/page/about-us", config)).toEqual(["statement", "lab_post"]);
    expect(kinds(SCIENCE, config)).toEqual(["paper", "statement", "notice"]);
  });

  it("deny_doi_prefixes fail a doi.org address for every kind, in any case, escape or resolver host", () => {
    const cases: [string, string][] = [
      ["https://doi.org/10.1038/scientificamerican0924-30", "10.1038/scientificamerican"],
      ["https://doi.org/10.1038/ScientificAmerican0924-30", "10.1038/scientificamerican"],
      ["https://doi.org/10.1038%2Fscientificamerican0924-30", "10.1038/scientificamerican"],
      ["https://dx.doi.org/10.1021/cen-10201-cover", "10.1021/cen-"],
      ["https://doi.org//10.1063/pt.5.1234", "10.1063/pt."],
      ["https://doi.org/10.1063//pt.5.1234", "10.1063/pt."],
      ["https://doi.org/10.1038/nature.2016.19411", "10.1038/nature.20"],
      ["https://doi.org/10.1038/NATURE.2019.25551", "10.1038/nature.20"],
    ];
    for (const [url, prefix] of cases) expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "denied_doi_prefix", by: prefix });
    // NEJM Journal Watch has no DOI prefix of its own (K1b found none in Crossref), so a 10.1056/nejm-jw. DOI is no longer refused
    expect(primaryTest("https://doi.org/10.1056/NEJM-JW.NA12345", SEED).refusal).toBeNull();
    // a denied prefix later in the DOI is no prefix
    expect(kinds("https://doi.org/10.5555/10.1021/cen-1")).toEqual(["paper", "preprint", "dataset", "registry", "reaction", "notice"]);
  });

  it("an escape that does not decode is compared as written", () => {
    expect(primaryTest("https://doi.org/10.1063/pt.%E0%A4%A", SEED)).toEqual({ kinds: [], refusal: "denied_doi_prefix", by: "10.1063/pt." });
    expect(kinds("https://doi.org/10.5555/x%E0%A4%A")).toEqual(["paper", "preprint", "dataset", "registry", "reaction", "notice"]);
  });

  it("Nature's News & Views prefix is never denied, and a DOI prefix is read on doi.org only", () => {
    expect(kinds("https://doi.org/10.1038/d41586-024-00001-1")).toContain("reaction");
    // nature.20 is Nature's old news DOIs (nature.2015.NNNNN to nature.2019.NNNNN); a research DOI has no dot after "nature"
    for (const doi of ["10.1038/nature14539", "10.1038/s41586-024-07487-w", "10.1038/nature"]) expect(kinds(`https://doi.org/${doi}`), doi).toContain("paper");
    // a page whose path happens to start with a denied DOI is judged by its own entry
    expect(kinds("https://journals.plos.org/10.1063/pt.5.1234")).toEqual(["paper", "notice"]);
    expect(kinds("https://journals.plos.org//10.1063/pt.5.1234")).toEqual(["paper", "notice"]);
  });
});

describe("a registry's deny_hosts and deny_paths (K1b: documentation, forum and blog pages hold no records)", () => {
  const REPO = "https://github.com/someone/a-dataset";
  const HF_DATASET = "https://huggingface.co/datasets/someone/a-dataset";

  it("a github.com repository page and a huggingface.co dataset page still pass for dataset", () => {
    expect(isPrimary(REPO, "dataset", SEED)).toBe(true);
    expect(isPrimary(HF_DATASET, "dataset", SEED)).toBe(true);
    expect(kinds(REPO)).toEqual(["proof", "dataset"]);
    expect(kinds(HF_DATASET)).toEqual(["dataset"]);
    for (const url of ["https://huggingface.co/someone/a-model", "https://huggingface.co/spaces/someone/a-demo", "https://huggingface.co/", "https://github.com/someone"]) {
      expect(kinds(url), url).toContain("dataset");
    }
  });

  it("docs.github.com, discuss.huggingface.co and huggingface.co/docs fail for every kind, naming the host or prefix that refused them", () => {
    const cases: [string, string][] = [
      ["https://docs.github.com/en/get-started", "docs.github.com"],
      ["https://docs.github.com/", "docs.github.com"],
      ["https://discuss.huggingface.co/t/a-question/123", "discuss.huggingface.co"],
      ["https://huggingface.co/docs/transformers/index", "/docs"],
      ["https://huggingface.co/docs", "/docs"],
      ["https://huggingface.co/blog/a-post", "/blog"],
      ["https://huggingface.co/learn/nlp-course", "/learn"],
      ["https://huggingface.co/posts/someone/123", "/posts"],
      ["https://huggingface.co/papers/2401.00001", "/papers"],
    ];
    for (const [url, by] of cases) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "denied_registry", by });
      for (const k of SOURCE_KINDS) expect(primaryProblem(url, k, SEED)?.code, `${url} ${k}`).toBe("denied_registry");
      expect(candidateRefusal({ url, types: [] }, SEED), url).toBe("denied_registry");
    }
  });

  it("is read in matchPath() form for a path, and for a host with its subdomains, its case and its trailing dot", () => {
    for (const url of ["https://HUGGINGFACE.CO/DOCS/x", "https://huggingface.co/%64ocs/x", "https://huggingface.co//docs/x", "https://www.huggingface.co/docs/x",
      "https://DISCUSS.huggingface.co./t/x", "https://more.discuss.huggingface.co/t/x", "https://docs.github.com./en/x", "https://x.docs.github.com/en/x"]) {
      expect(primaryTest(url, SEED).refusal, url).toBe("denied_registry");
    }
    // a path entry is a plain string prefix, as every path entry is: /docs refuses /docs-archive too
    expect(primaryTest("https://huggingface.co/docs-archive/x", SEED).refusal).toBe("denied_registry");
    // a look-alike host is no subdomain of the denied one
    expect(primaryTest("https://docs.github.com.example.com/x", SEED)).toEqual({ kinds: [], refusal: "unlisted", by: null });
    expect(primaryTest("https://discuss.huggingface.co.example.com/x", SEED).refusal).toBe("unlisted");
    // the query and the fragment are never read
    expect(kinds("https://huggingface.co/datasets/a/b?next=/docs#/blog")).toEqual(["dataset"]);
  });

  it("refuses only on the hosts of the registry that lists it: another registry's host and a path with another meaning are untouched", () => {
    // github.com has deny_hosts only, so a /docs path on it is a repository owner's page
    expect(kinds("https://github.com/docs/a-repo")).toEqual(["proof", "dataset"]);
    expect(kinds("https://github.com/blog/a-repo")).toEqual(["proof", "dataset"]);
    // the deny lists of one entry never reach a host that entry does not list
    expect(kinds("https://www.ebi.ac.uk/docs/x")).toEqual(["dataset", "registry"]);
    expect(kinds("https://zenodo.org/records/1")).toEqual(["dataset"]);
    expect(kinds("https://www.rcsb.org/docs/x")).toEqual([]);
  });

  it("is read after the press list, the deny paths and the DOI prefixes, and before every allowlist", () => {
    // a lab, a checker or a statement entry that lists the same page does not bring it back
    const config = variant({
      tiers: (t) => t.statement_suffixes.push("github.com"),
      labs: (l) => l.labs.push({ id: "gh-docs-lab", name: "A lab", hosts: ["docs.github.com"], paths: ["/"] }),
      checkers: (c) => c.checkers.push({ id: "hf-docs-checker", name: "A checker", hosts: ["huggingface.co"], paths: ["/docs"], rungs: ["checked"] }),
    });
    expect(primaryTest("https://docs.github.com/en/x", config)).toEqual({ kinds: [], refusal: "denied_registry", by: "docs.github.com" });
    expect(primaryTest("https://huggingface.co/docs/x", config)).toEqual({ kinds: [], refusal: "denied_registry", by: "/docs" });
    expect(checkerRungsFor("https://huggingface.co/docs/x", config)).toBeNull();
    // a page that is also a blocked host or a press host reports that refusal first
    expect(primaryTest("https://gist.github.com/x", SEED).refusal).toBe("blocked_host");
    const press = variant({ tiers: (t) => t.press_hosts.push("huggingface.co") });
    expect(primaryTest("https://huggingface.co/docs/x", press)).toEqual({ kinds: [], refusal: "press_host", by: "huggingface.co" });
  });

  it("takes the first registry in file order that lists the host, its deny_hosts before its deny_paths, and a registry with no lists denies nothing", () => {
    const config = variant({
      tiers: (t) => {
        t.registries.push(
          { id: "second-github", name: "Another entry", hosts: ["github.com"], kinds: ["dataset"], paths: ["/"], deny_hosts: ["docs.github.com"], deny_paths: ["/features"] },
        );
        t.registries.find((r: any) => r.id === "github").deny_paths = ["/pricing"];
      },
    });
    expect(primaryTest("https://docs.github.com/pricing", config)).toEqual({ kinds: [], refusal: "denied_registry", by: "docs.github.com" });
    expect(primaryTest("https://github.com/pricing", config)).toEqual({ kinds: [], refusal: "denied_registry", by: "/pricing" });
    expect(primaryTest("https://github.com/features/x", config)).toEqual({ kinds: [], refusal: "denied_registry", by: "/features" });
    const none = variant({ tiers: (t) => { for (const r of t.registries) { r.deny_hosts = []; r.deny_paths = []; } } });
    expect(kinds("https://docs.github.com/en/x", none)).toEqual(["proof", "dataset"]);
    expect(kinds("https://huggingface.co/docs/x", none)).toEqual(["dataset"]);
  });

  it("says what is refused and what to cite, with no dash and no repeated address", () => {
    expect(primaryProblem("https://docs.github.com/en/x", "dataset", SEED)).toEqual({
      code: "denied_registry",
      message: "Pages at docs.github.com hold no records: documentation, forum, blog and help pages are never sources. Cite the record's own page.",
    });
    expect(primaryProblem("https://huggingface.co/blog/x", "dataset", SEED)?.message).toBe(
      "Pages at /blog hold no records: documentation, forum, blog and help pages are never sources. Cite the record's own page.",
    );
    for (const url of ["https://docs.github.com/en/x", "https://huggingface.co/papers/2401.00001"]) {
      const message = primaryProblem(url, "dataset", SEED)?.message ?? "";
      expect(message.includes(EM) || message.includes(EN)).toBe(false);
      expect(message.includes(url)).toBe(false);
    }
  });

  it("holds each deny entry of the seed to a page that the registry's own entry would otherwise list", () => {
    // the refusal is no dead entry: without it, the sample page passes for the registry's kinds (a page under the entry's own first path, which is `/` for
    // GitHub and Hugging Face and `/entries/` for the Archive of Formal Proofs)
    const bare = variant({ tiers: (t) => { for (const r of t.registries) { r.deny_hosts = []; r.deny_paths = []; } } });
    for (const r of SEED.sourceTiers.registries) {
      for (const denied of r.deny_hosts) expect(kinds(`https://${denied}${r.paths[0]}x`, bare), `${r.id} ${denied}`).toEqual(expect.arrayContaining(r.kinds));
      for (const denied of r.deny_paths) expect(kinds(`https://${r.hosts[0]}${denied}/x`, bare), `${r.id} ${denied}`).toEqual(expect.arrayContaining(r.kinds));
    }
  });
});

describe("the press list and the entries that win over it", () => {
  it("a reaction source on a press host passes for reaction only", () => {
    expect(kinds(SMC)).toEqual(["reaction"]);
    for (const k of SOURCE_KINDS) expect(primaryProblem(SMC, k, SEED)?.code ?? null, k).toBe(k === "reaction" ? null : "wrong_kind");
  });

  it("a post page on a press host passes for post only, and no longer for reaction (Terence Tao's blog moved to pages)", () => {
    expect(kinds(TAO)).toEqual(["post"]);
    for (const k of SOURCE_KINDS) expect(primaryProblem(TAO, k, SEED)?.code ?? null, k).toBe(k === "post" ? null : "wrong_kind");
    expect(SEED.sourceTiers.reaction_sources.map((r) => r.id)).toEqual(["smc", "scimex"]);
  });

  it("a reaction source's pages are kind reaction and no other, whatever else lists them", () => {
    const config = variant({
      tiers: (t) => t.reaction_sources.push(
        { id: "a-scientist", name: "A scientist's page", hosts: ["www.math.example.edu"], paths: ["/~someone/"] },
        { id: "a-lab-scientist", name: "A lab scientist's notes", hosts: ["deepmind.google"], paths: ["/notes/"] },
      ),
    });
    expect(kinds("https://www.math.example.edu/~someone/blog/x", config)).toEqual(["reaction"]);
    expect(kinds("https://www.math.example.edu/news/x", config)).toEqual(["statement"]);
    expect(kinds("https://deepmind.google/notes/x", config)).toEqual(["reaction"]);
    expect(kinds("https://deepmind.google/blog/x", config)).toEqual(["lab_post"]);
  });

  it("a checker on a press host lifts the refusal for the whole URL, so its statement entry counts too", () => {
    expect(kinds("https://scrollprize.substack.com/p/an-update")).toEqual(["statement", "checker"]);
    expect(primaryTest("https://other.substack.com/p/an-update", SEED)).toEqual({ kinds: [], refusal: "press_host", by: "substack.com" });
  });

  it("a lab on a press host passes", () => {
    const config = variant({ labs: (l) => l.labs.push({ id: "lab-notes", name: "Lab notes", hosts: ["labnotes.substack.com"], paths: ["/"] }) });
    expect(kinds("https://labnotes.substack.com/p/x", config)).toEqual(["lab_post"]);
    expect(primaryTest("https://other.substack.com/p/x", config).refusal).toBe("press_host");
  });

  it("the entry must name the path as well as the host", () => {
    const config = variant({
      tiers: (t) => t.reaction_sources.push({ id: "someone", name: "A scientist's reactions", hosts: ["someone.wordpress.com"], paths: ["/reactions/"] }),
      checkers: (c) => c.checkers.push({ id: "a-prize", name: "A prize", hosts: ["aprize.substack.com"], paths: ["/p/winners"], rungs: ["checked"] }),
    });
    expect(kinds("https://someone.wordpress.com/reactions/x", config)).toEqual(["reaction"]);
    expect(primaryTest("https://someone.wordpress.com/2025/x", config)).toEqual({ kinds: [], refusal: "press_host", by: "wordpress.com" });
    expect(kinds("https://aprize.substack.com/p/winners-2025", config)).toEqual(["checker"]);
    expect(primaryTest("https://aprize.substack.com/p/other", config).refusal).toBe("press_host");
  });

  it("the press list is read after BLOCKED_HOSTS and before the deny lists", () => {
    const config = variant({ tiers: (t) => t.press_hosts.push("science.org", "gist.github.com") });
    expect(primaryTest(SCIENCE_NEWS, config)).toEqual({ kinds: [], refusal: "press_host", by: "science.org" });
    expect(primaryTest("https://gist.github.com/x", config).refusal).toBe("blocked_host");
  });

  it("names the first press entry the host is or sits under", () => {
    expect(primaryTest("https://asia.nikkei.com/x", SEED).by).toBe("nikkei.com");
    expect(primaryTest("https://abcnews.go.com/x", SEED).by).toBe("abcnews.go.com");
    expect(primaryTest("https://www.go.com/x", SEED).refusal).toBe("unlisted");
  });
});

describe("the result of the URL test", () => {
  const corpus = [
    SMC, NATURE_NV, NATURE_PAPER, SCIENCE, SCIENCE_NEWS, PUBMED, PMC, PMC_LEGACY, SPRINGER, ARXIV, TAO, MATHLIB, TRIAL, QUANTA,
    "https://doi.org/10.1038/s41586-024-07487-w", "https://doi.org/10.1038/scientificamerican0924-30", "https://gist.github.com/x",
    "http://www.nature.com/articles/s41586", "https://user@www.nature.com/articles/s41586", "https://www.nature.com:8443/articles/s41586",
    "https://www.eurekalert.org/multimedia/1", "https://scrollprize.substack.com/p/x", "https://www.fda.gov/x", "not a url",
    "https://docs.github.com/en/x", "https://discuss.huggingface.co/t/x", "https://huggingface.co/docs/x", "https://huggingface.co/datasets/a/b",
  ];

  it("lists kinds in SOURCE_KINDS order, each once, and a refusal exactly when it lists none", () => {
    const BY_REFUSALS = ["blocked_host", "press_host", "denied_path", "denied_doi_prefix", "denied_registry"];
    for (const url of corpus) {
      const t: PrimaryTest = primaryTest(url, SEED);
      expect(t.kinds, url).toEqual(SOURCE_KINDS.filter((k) => t.kinds.includes(k)));
      expect(t.refusal === null, url).toBe(t.kinds.length > 0);
      expect(t.by !== null, url).toBe(t.refusal !== null && BY_REFUSALS.includes(t.refusal));
      expect(primaryKindsFor(url, SEED)).toEqual(t.kinds);
      for (const k of SOURCE_KINDS) {
        expect(isPrimary(url, k, SEED), `${url} ${k}`).toBe(t.kinds.includes(k));
        const problem = primaryProblem(url, k, SEED);
        expect(problem === null, `${url} ${k}`).toBe(t.kinds.includes(k));
        if (problem !== null) expect(problem.code).toBe(t.refusal ?? "wrong_kind");
      }
    }
  });

  it("never changes its config or evidence, and gives the same answer every time", () => {
    const config = deepFreeze(variant());
    const doi = "https://doi.org/10.1038/d41586-024-01234-5";
    const ev = deepFreeze(evidence({ [doi]: ["News And Views"], [PUBMED]: ["News"] }, { [doi]: NATURE_NV }));
    const run = () => corpus.concat(doi).flatMap((url) => [
      primaryTest(url, config), publishersFor(url, config).map((p) => p.id), checkerRungsFor(url, config), typePlanFor(url, config).branch,
      typeFieldFor(url, config), candidateRefusal({ url, types: ["News"] }, config),
      ...SOURCE_KINDS.map((k) => [primaryProblem(url, k, config), articleTypeFits(url, k, ev, config), articleTypeFits(url, k, null, config)]),
    ]);
    const first = run();
    expect(run()).toEqual(first);
    expect(variant()).toEqual(config);
  });
});

describe("primaryProblem", () => {
  it("is null when the URL passes for the kind", () => {
    expect(primaryProblem(NATURE_PAPER, "paper", SEED)).toBeNull();
    expect(primaryProblem(TAO, "post", SEED)).toBeNull();
  });

  it("names the refusal, what refused it, and what to cite", () => {
    expect(primaryProblem("http://arxiv.org/abs/1", "preprint", SEED)).toEqual({
      code: "not_https", message: "The address is not an https address. Cite the source's own https page.",
    });
    expect(primaryProblem("https://u:p@arxiv.org/abs/1", "preprint", SEED)).toEqual({
      code: "user_info", message: "The address has a user name or password in it. Cite the plain address.",
    });
    expect(primaryProblem("https://arxiv.org:8080/abs/1", "preprint", SEED)).toEqual({
      code: "port", message: "The address names a port other than the default one. Cite the record's regular https address.",
    });
    expect(primaryProblem("https://gist.github.com/x", "dataset", SEED)).toEqual({
      code: "blocked_host",
      message: "gist.github.com is on the blocked list: a link shortener, redirect, web archive, paste site, messaging link, leak site, scan query or shadow library is never a source. Cite the record's own page.",
    });
    expect(primaryProblem(QUANTA, "paper", SEED)).toEqual({
      code: "press_host",
      message: "quantamagazine.org is a news, magazine, blog or aggregator site, never a source. Cite the primary record it reports: the paper, the preprint, the lab's own post or the institution's own release.",
    });
    expect(primaryProblem(SCIENCE_NEWS, "paper", SEED)).toEqual({
      code: "denied_path", message: "Pages under /content/article/ on this site are news and features, not papers. Cite the paper's own page.",
    });
    expect(primaryProblem("https://docs.github.com/en/get-started", "dataset", SEED)).toEqual({
      code: "denied_registry",
      message: "Pages at docs.github.com hold no records: documentation, forum, blog and help pages are never sources. Cite the record's own page.",
    });
    expect(primaryProblem("https://huggingface.co/docs/transformers", "dataset", SEED)).toEqual({
      code: "denied_registry",
      message: "Pages at /docs hold no records: documentation, forum, blog and help pages are never sources. Cite the record's own page.",
    });
    expect(primaryProblem("https://doi.org/10.1021/cen-10201-cover", "paper", SEED)).toEqual({
      code: "denied_doi_prefix", message: "DOIs that start with 10.1021/cen- name a news publication's items, not papers. Cite the primary record.",
    });
    expect(primaryProblem("https://www.eurekalert.org/multimedia/1", "statement", SEED)).toEqual({
      code: "unlisted",
      message: "No source list names this page. Cite the paper's page on its publisher, a preprint server, a registry, the lab's own site or the institution's own release.",
    });
  });

  it("lists the kinds a URL of the wrong kind passes for", () => {
    expect(primaryProblem(SMC, "paper", SEED)).toEqual({
      code: "wrong_kind", message: 'This page can be cited as "reaction", not as "paper". Give the source that kind, or cite a page of kind "paper".',
    });
    expect(primaryProblem(NATURE_PAPER, "reaction", SEED)?.message).toBe(
      'This page can be cited as "paper" or "notice", not as "reaction". Give the source one of those kinds, or cite a page of kind "reaction".',
    );
    expect(primaryProblem(SCIENCE, "preprint", SEED)?.message).toBe(
      'This page can be cited as "paper" or "notice", not as "preprint". Give the source one of those kinds, or cite a page of kind "preprint".',
    );
  });

  it("holds no em or en dash and never repeats the URL", () => {
    const urls = [SMC, NATURE_PAPER, SCIENCE_NEWS, QUANTA, "https://gist.github.com/x", "http://arxiv.org/abs/1", "https://u@arxiv.org/abs/1",
      "https://arxiv.org:8080/abs/1", "https://doi.org/10.1021/cen-1", "https://www.eurekalert.org/multimedia/1"];
    for (const url of urls) {
      for (const k of SOURCE_KINDS) {
        const message = primaryProblem(url, k, SEED)?.message ?? "";
        expect(message.includes(EM) || message.includes(EN), message).toBe(false);
        expect(message.includes(url), message).toBe(false);
      }
    }
  });
});

describe("publishersFor", () => {
  it("lists the publisher entries whose host and paths or reaction paths list the URL, but not under their deny paths", () => {
    const ids = (url: string, config: PrimaryConfig = SEED): string[] => publishersFor(url, config).map((p) => p.id);
    expect(ids(NATURE_PAPER)).toEqual(["nature"]);
    expect(ids(NATURE_NV)).toEqual(["nature"]);
    expect(ids(SPRINGER)).toEqual(["springer"]);
    expect(ids(ARXIV)).toEqual(["arxiv"]);
    expect(ids("https://www.nature.com/news/x")).toEqual([]);
    expect(ids(SCIENCE_NEWS)).toEqual([]);
    expect(ids("https://doi.org/10.1038/x")).toEqual([]);
    expect(ids(PUBMED)).toEqual([]);
    // a second entry on the same host, in file order; one whose deny path covers the URL is left out
    const config = variant({
      tiers: (t) => t.publishers.push({
        id: "nature-archive", name: "Nature archive", hosts: ["nature.com"], kinds: ["paper"], paths: ["/articles/"], deny_paths: ["/articles/d"],
        reaction_paths: [], type_field: null, types: {},
      }),
    });
    expect(ids(NATURE_PAPER, config)).toEqual(["nature", "nature-archive"]);
    expect(ids(NATURE_NV, config)).toEqual(["nature"]);
  });
});

describe("kind post: config/post-hosts.json (SPEC §4.11, \"post-hosts.json\")", () => {
  const BSKY = "https://bsky.app/profile/someone.bsky.social/post/3k4duaz5vfs2b";
  const MASTODON = "https://mathstodon.xyz/@someone/111111111111111111";
  const X = "https://x.com/someone/status/1234567890";

  it("a bsky.app profile post passes for post only, and bsky.app outside /profile/ fails for every kind", () => {
    expect(kinds(BSKY)).toEqual(["post"]);
    expect(isPrimary(BSKY, "post", SEED)).toBe(true);
    for (const k of SOURCE_KINDS) if (k !== "post") expect(isPrimary(BSKY, k, SEED), k).toBe(false);
    expect(primaryTest("https://bsky.app/", SEED)).toEqual({ kinds: [], refusal: "press_host", by: "bsky.app" });
    expect(primaryTest("https://bsky.app/search?q=ai", SEED).refusal).toBe("press_host");
    expect(primaryTest("https://bsky.app/profile", SEED).refusal).toBe("press_host");
  });

  it("an x.com or twitter.com status passes for post only; X's own pages and a denied account fail for every kind", () => {
    expect(kinds(X)).toEqual(["post"]);
    expect(kinds("https://twitter.com/someone/status/1234567890")).toEqual(["post"]);
    for (const url of [
      "https://x.com/i/flow/login", "https://x.com/search?q=ai", "https://x.com/hashtag/ai", "https://x.com/intent/tweet", "https://x.com/home", "https://x.com/explore",
      "https://twitter.com/i/web/status/1", "https://x.com/%69/flow/login",
    ]) {
      expect(primaryTest(url, SEED), url).toEqual({ kinds: [], refusal: "press_host", by: url.includes("twitter") ? "twitter.com" : "x.com" });
    }
    expect(primaryProblem("https://x.com/home", "post", SEED)?.code).toBe("press_host");
    expect(primaryProblem("https://x.com/home", "post", SEED)?.message).toContain("config/post-hosts.json");
  });

  it("finding 5: only an account's own pages and status posts pass for post on X: no subdomain of x.com or twitter.com, no site page, no bare root", () => {
    for (const url of [
      "https://help.x.com/en/rules", "https://developer.x.com/en/docs", "https://business.x.com/en/advertising", "https://ads.x.com/", "https://support.x.com/a",
      "https://api.x.com/2/tweets", "https://pic.x.com/abc", "https://help.twitter.com/en/rules",
    ]) {
      expect(primaryTest(url, SEED), url).toMatchObject({ kinds: [], refusal: "press_host" });
    }
    for (const url of [
      "https://x.com/", "https://x.com", "https://twitter.com/", "https://x.com/login", "https://x.com/logout", "https://x.com/signup", "https://x.com/messages",
      "https://x.com/settings", "https://x.com/settings/account", "https://x.com/compose/post", "https://x.com/notifications", "https://x.com/share?text=a", "https://x.com/tos",
      "https://x.com/privacy", "https://x.com/intent", "https://x.com/intent/tweet", "https://x.com/i", "https://x.com/search", "https://x.com/home", "https://x.com/explore", "https://x.com/hashtag",
    ]) {
      expect(isPrimary(url, "post", SEED), url).toBe(false);
    }
    // the www and mobile hosts, an account's profile and an account whose name starts with a denied word still pass
    for (const url of [
      "https://www.x.com/someone/status/1", "https://mobile.twitter.com/someone/status/1", "https://x.com/someone", "https://x.com/homer/status/1", "https://x.com/searchlight/status/1",
      "https://x.com/settingsfan/status/1",
    ]) {
      expect(isPrimary(url, "post", SEED), url).toBe(true);
    }
  });

  it("finding 5: terrytao.wordpress.com's login and admin pages are no post, his posts and pages are", () => {
    for (const url of ["https://terrytao.wordpress.com/wp-login.php", "https://terrytao.wordpress.com/wp-login.php?action=register", "https://terrytao.wordpress.com/wp-admin/", "https://terrytao.wordpress.com/wp-admin"]) {
      expect(isPrimary(url, "post", SEED), url).toBe(false);
    }
    expect(isPrimary(TAO, "post", SEED)).toBe(true);
    expect(isPrimary("https://terrytao.wordpress.com/about/", "post", SEED)).toBe(true);
  });

  it("finding 2: a platform never lists its own bare root, and a host in exact_hosts excludes its subdomains alone", () => {
    expect(isPrimary("https://x.com/", "post", SEED)).toBe(false);
    const config = variant({ posts: (p) => p.platforms.push({ id: "a-forum", name: "A forum", hosts: ["forum.example.org"], paths: ["/"], exact_hosts: [], deny_paths: [] }) });
    // a platform without exact_hosts keeps its subdomains and still has no root
    expect(isPrimary("https://forum.example.org/", "post", config)).toBe(false);
    expect(isPrimary("https://forum.example.org/someone/1", "post", config)).toBe(true);
    expect(isPrimary("https://sub.forum.example.org/someone/1", "post", config)).toBe(true);
    const exact = variant({ posts: (p) => p.platforms.push({ id: "a-forum", name: "A forum", hosts: ["forum.example.org"], paths: ["/"], exact_hosts: ["forum.example.org"], deny_paths: [] }) });
    expect(isPrimary("https://forum.example.org/someone/1", "post", exact)).toBe(true);
    expect(isPrimary("https://sub.forum.example.org/someone/1", "post", exact)).toBe(false);
  });

  it("a mathstodon.xyz account's post passes for post only; a path without the @ fails", () => {
    expect(kinds(MASTODON)).toEqual(["post"]);
    expect(kinds("https://mathstodon.xyz/@someone")).toEqual(["post"]);
    expect(primaryTest("https://mathstodon.xyz/explore", SEED)).toEqual({ kinds: [], refusal: "unlisted", by: null });
    expect(primaryTest("https://mathstodon.xyz/", SEED).refusal).toBe("unlisted");
    expect(primaryProblem("https://mathstodon.xyz/explore", "post", SEED)?.message).toContain("config/post-hosts.json");
    // mastodon.social is a press host and no platform: it stays refused
    expect(primaryTest("https://mastodon.social/@someone/1", SEED).refusal).toBe("press_host");
  });

  it("a post URL fails for every other kind, with wrong_kind", () => {
    for (const url of [BSKY, MASTODON, X, TAO]) {
      for (const k of SOURCE_KINDS) {
        if (k === "post") continue;
        expect(isPrimary(url, k, SEED), `${url} ${k}`).toBe(false);
        expect(primaryProblem(url, k, SEED)?.code, `${url} ${k}`).toBe("wrong_kind");
      }
    }
  });

  it("terrytao.wordpress.com passes for post and no longer for reaction; another wordpress.com blog stays refused", () => {
    expect(isPrimary(TAO, "post", SEED)).toBe(true);
    expect(isPrimary(TAO, "reaction", SEED)).toBe(false);
    expect(primaryTest("https://someone.wordpress.com/2025/03/14/a-post/", SEED).refusal).toBe("press_host");
  });

  it("a university page passes for statement and fails for post", () => {
    const page = "https://www.math.example.edu/~someone/notes.html";
    expect(kinds(page)).toEqual(["statement"]);
    expect(isPrimary(page, "post", SEED)).toBe(false);
    expect(kinds("https://mpg.de/research/x")).toEqual(["statement"]);
  });

  it("a news office or a press-release path is never a post", () => {
    for (const url of ["https://news.example.edu/2025/ai-result", "https://www.eurekalert.org/news-releases/1234567", "https://www.cell.com/newsroom/x"]) {
      expect(isPrimary(url, "post", SEED), url).toBe(false);
    }
  });

  it("a pages entry on a .edu host with a person's path passes for post (and statement); a sibling path on the same host fails for post", () => {
    const config = variant({ posts: (p) => p.pages.push({ id: "a-mathematician", name: "A mathematician's pages", hosts: ["www.math.example.edu"], paths: ["/~someone/"], deny_paths: [] }) });
    expect(kinds("https://www.math.example.edu/~someone/notes.html", config)).toEqual(["statement", "post"]);
    expect(isPrimary("https://www.math.example.edu/~someone/notes.html", "post", config)).toBe(true);
    expect(isPrimary("https://www.math.example.edu/~other/notes.html", "post", config)).toBe(false);
    expect(kinds("https://www.math.example.edu/~other/notes.html", config)).toEqual(["statement"]);
    expect(kinds("https://www.math.example.edu/news/x", config)).toEqual(["statement"]);
  });

  it("a post entry gives post and no other kind, even beside a lab or a publisher that lists the host", () => {
    const config = variant({ posts: (p) => p.platforms.push({ id: "a-forum", name: "A forum", hosts: ["deepmind.google", "www.science.org"], paths: ["/people/"], exact_hosts: [], deny_paths: ["/people/anon/"] }) });
    expect(kinds("https://deepmind.google/people/x", config)).toEqual(["lab_post", "post"]);
    expect(kinds("https://deepmind.google/blog/x", config)).toEqual(["lab_post"]);
    expect(kinds("https://deepmind.google/people/anon/x", config)).toEqual(["lab_post"]);
    // the deny path takes the URL out of the platform alone
    expect(kinds("https://www.science.org/people/x", config)).toEqual(["post"]);
  });

  it("no publisher, resolver or registry entry may list kind post: only post-hosts.json gives it, and a hand-built config that lists it still gives none", () => {
    expect(() => variant({ tiers: (t) => { t.publishers[0].kinds.push("post"); } })).toThrow();
    const config = variant();
    (config.sourceTiers.publishers[0]!.kinds as string[]).push("post");
    const host = config.sourceTiers.publishers[0]!.hosts[0]!;
    const path = config.sourceTiers.publishers[0]!.paths[0]!;
    expect(kinds(`https://${host}${path}x`, config)).not.toContain("post");
  });

  it("a post platform lifts the press refusal for its listed paths only, and BLOCKED_HOSTS is still read first (t.co is blocked)", () => {
    expect(primaryTest("https://t.co/abc123", SEED)).toEqual({ kinds: [], refusal: "blocked_host", by: "t.co" });
    const config = variant({ posts: (p) => p.platforms.push({ id: "a-link-wrapper", name: "A wrapper", hosts: ["t.co"], paths: ["/"], exact_hosts: [], deny_paths: [] }) });
    expect(primaryTest("https://t.co/abc123", config).refusal).toBe("blocked_host");
  });

  it("is judged on the host as the URL names it: case, a trailing dot and the path's case and escapes", () => {
    expect(kinds("https://BSKY.APP/profile/Someone.bsky.social/post/3K")).toEqual(["post"]);
    expect(kinds("https://bsky.app./profile/someone.bsky.social/post/3k")).toEqual(["post"]);
    expect(kinds("https://x.com//someone/status/1")).toEqual(["post"]);
    expect(isPrimary("http://x.com/someone/status/1", "post", SEED)).toBe(false);
    expect(isPrimary("https://x.com:8443/someone/status/1", "post", SEED)).toBe(false);
    expect(isPrimary("https://user@x.com/someone/status/1", "post", SEED)).toBe(false);
  });

  it("a candidate from a feed that yields posts keeps a post URL, and a feed that yields papers drops it", () => {
    expect(candidateRefusal({ url: BSKY, types: [], post: true }, SEED)).toBeNull();
    expect(candidateRefusal({ url: BSKY, types: [] }, SEED)).toBe("wrong_kind");
    expect(candidateRefusal({ url: NATURE_PAPER, types: [], post: true }, SEED)).toBe("wrong_kind");
    expect(candidateRefusal({ url: X, types: [], reaction: true }, SEED)).toBe("wrong_kind");
  });
});

describe("a checker's deny_paths (SPEC §4.11): a URL under one is listed by no checker entry", () => {
  const FORUM = "https://www.erdosproblems.com/forum/thread/728";
  const PAGE = "https://www.erdosproblems.com/728";
  const ISSUE = "https://github.com/teorth/erdosproblems/issues/123";
  const WIKI = "https://github.com/teorth/erdosproblems/wiki/AI-contributions-to-Erd%C5%91s-problems";
  const PULL = "https://github.com/leanprover-community/mathlib4/pull/12345";

  it("an erdosproblems.com forum thread, a teorth/erdosproblems issue and a mathlib4 pull request get no checker kind", () => {
    for (const url of [FORUM, ISSUE, PULL]) {
      expect(kinds(url), url).not.toContain("checker");
      expect(checkersFor(url, SEED), url).toEqual([]);
      expect(checkerFor(url, SEED), url).toBeNull();
      expect(checkerRungsFor(url, SEED), url).toBeNull();
      expect(isPrimary(url, "checker", SEED), url).toBe(false);
    }
    // the forum is no source of any kind; the repository pages still pass for the registry kinds they always did
    expect(kinds(FORUM)).toEqual([]);
    expect(kinds(ISSUE)).toEqual(["proof", "dataset"]);
    expect(kinds(PULL)).toEqual(["proof", "dataset"]);
  });

  it("the problem pages, the wiki page the nine stored citations use and a mathlib4 blob on master keep the checker kind", () => {
    expect(kinds(PAGE)).toContain("checker");
    expect(checkerFor(PAGE, SEED)?.id).toBe("erdosproblems");
    expect(checkerFor(WIKI, SEED)?.id).toBe("erdosproblems-data");
    expect(kinds(WIKI)).toContain("checker");
    expect(checkerRungsFor(WIKI, SEED)).toEqual(["checked"]);
    const blob = "https://github.com/leanprover-community/mathlib4/blob/master/Mathlib/Order/Basic.lean";
    expect(checkerFor(blob, SEED)).toMatchObject({ id: "lean-mathlib-repo", route: "machine_proof" });
    expect(checkerFor("https://leanprover-community.github.io/mathlib4_docs/Mathlib/Order/Basic.html", SEED)).toMatchObject({ id: "lean-mathlib-docs", route: "machine_proof" });
    expect(checkerFor("https://www.nobelprize.org/prizes/x", SEED)).toMatchObject({ id: "nobel-prize", route: "curator" });
    expect(checkerFor("https://www.fda.gov/drugs/x", SEED)).toMatchObject({ id: "fda", route: null });
    expect(checkerFor(TRIAL, SEED)).toMatchObject({ id: "clinicaltrials-gov-results", route: null });
  });

  it("every seed deny path refuses a page under its entry, whichever of the entry's paths it follows", () => {
    for (const c of SEED.checkers.checkers) {
      for (const d of c.deny_paths) {
        const base = c.paths[0]!.replace(/\/$/, "");
        const url = `https://${c.hosts[0]}${base}${d}x`;
        expect(checkersFor(url, SEED).map((k) => k.id), `${c.id} ${d}`).not.toContain(c.id);
        // the entry's own page, outside the deny paths, is listed
        expect(checkersFor(`https://${c.hosts[0]}${base}/not-denied`, SEED).map((k) => k.id), c.id).toContain(c.id);
      }
    }
  });

  it("finding 6: a deny prefix ending in a slash also denies the bare listing path, at a path-segment boundary", () => {
    for (const url of [
      "https://github.com/teorth/erdosproblems/issues", "https://github.com/teorth/erdosproblems/pulls", "https://github.com/teorth/erdosproblems/pull",
      "https://github.com/teorth/erdosproblems/discussions", "https://github.com/teorth/erdosproblems/compare", "https://github.com/teorth/erdosproblems/commit",
      "https://github.com/teorth/erdosproblems/tree", "https://github.com/teorth/erdosproblems/Issues", "https://www.erdosproblems.com/forum",
      "https://github.com/leanprover-community/mathlib4/issues", "https://github.com/leanprover-community/mathlib4/pulls",
      "https://github.com/leanprover-community/mathlib4/pull", "https://github.com/leanprover-community/mathlib4/discussions", "https://github.com/leanprover-community/mathlib4/compare/a...b",
    ]) {
      expect(checkersFor(url, SEED), url).toEqual([]);
      expect(kinds(url), url).not.toContain("checker");
    }
    // a name that only starts with a denied word is another page, listed as before
    expect(checkersFor("https://github.com/teorth/erdosproblems/issues-archive", SEED).map((k) => k.id)).toEqual(["erdosproblems-data"]);
    expect(checkersFor("https://www.erdosproblems.com/forum-rules", SEED).map((k) => k.id)).toEqual(["erdosproblems"]);
    expect(checkersFor("https://www.erdosproblems.com/728", SEED).map((k) => k.id)).toEqual(["erdosproblems"]);
  });

  it("finding 6: a publisher's and a registry's deny path ending in a slash denies the bare path, and one without a slash stays a plain prefix", () => {
    const config = variant({ tiers: (t) => {
      t.publishers.find((p: any) => p.id === "science").deny_paths = ["/news/", "/articles/d"];
      t.registries.find((r: any) => r.id === "github").deny_paths = ["/features/"];
    } });
    const science = SEED.sourceTiers.publishers.find((p) => p.id === "science")!.hosts[0]!;
    expect(primaryTest(`https://${science}/news`, config)).toMatchObject({ refusal: "denied_path", by: "/news/" });
    expect(primaryTest(`https://${science}/newsroom`, config).refusal).not.toBe("denied_path");
    expect(primaryTest(`https://${science}/articles/dx`, config)).toMatchObject({ refusal: "denied_path", by: "/articles/d" });
    expect(primaryTest("https://github.com/features", config)).toMatchObject({ refusal: "denied_registry", by: "/features/" });
    expect(primaryTest("https://github.com/featuresx/y", config).refusal).not.toBe("denied_registry");
  });

  it("a deny path is read after the entry's own path and as a whole path on the host, in matchPath() form", () => {
    expect(checkersFor("https://github.com/teorth/erdosproblems/ISSUES/1", SEED)).toEqual([]);
    expect(checkersFor("https://github.com/teorth/erdosproblems//issues/1", SEED)).toEqual([]);
    expect(checkersFor("https://www.erdosproblems.com/%66orum/thread/1", SEED)).toEqual([]);
    const config = variant({ checkers: (c) => { c.checkers.find((k: any) => k.id === "nobel-prize").deny_paths = ["/nobelprize.org/"]; } });
    // a deny path that is written as the whole path on the host works too
    const whole = variant({ checkers: (c) => { c.checkers.find((k: any) => k.id === "erdosproblems-data").deny_paths = ["/teorth/erdosproblems/issues/"]; } });
    expect(checkersFor("https://github.com/teorth/erdosproblems/issues/1", whole)).toEqual([]);
    expect(checkersFor("https://github.com/teorth/erdosproblems/wiki/x", whole).map((k) => k.id)).toEqual(["erdosproblems-data"]);
    expect(checkersFor("https://www.nobelprize.org/prizes/x", config).map((k) => k.id)).toEqual(["nobel-prize"]);
  });

  it("an entry with no deny_paths lists every path it names; one with several paths denies after the path that matched", () => {
    const config = variant({
      checkers: (c) => c.checkers.push({ id: "two-paths", name: "Two paths", hosts: ["checks.example.org"], paths: ["/a/", "/b/"], deny_paths: ["/x/"], rungs: ["checked"], route: "curator" }),
    });
    expect(checkersFor("https://checks.example.org/a/page", config).map((k) => k.id)).toEqual(["two-paths"]);
    expect(checkersFor("https://checks.example.org/a/x/page", config)).toEqual([]);
    expect(checkersFor("https://checks.example.org/b/x/page", config)).toEqual([]);
    expect(checkersFor("https://checks.example.org/c/page", config)).toEqual([]);
  });

  it("a checker URL under a deny path does not lift the press refusal either", () => {
    const config = variant({
      checkers: (c) => c.checkers.push({ id: "a-prize", name: "A prize", hosts: ["aprize.substack.com"], paths: ["/p/"], deny_paths: ["/comments/"], rungs: ["checked"], route: "curator" }),
    });
    expect(kinds("https://aprize.substack.com/p/winners", config)).toEqual(["checker"]);
    expect(primaryTest("https://aprize.substack.com/p/comments/12", config).refusal).toBe("press_host");
  });
});

describe("checkersFor and checkerRungsFor (RUNG_EVIDENCE's checker rungs)", () => {
  it("give the checkers.json entries that list a URL and the rungs they can give", () => {
    expect(checkersFor("https://www.fda.gov/drugs/x", SEED).map((c) => c.id)).toEqual(["fda"]);
    expect(checkerRungsFor("https://www.fda.gov/drugs/x", SEED)).toEqual(["applied"]);
    expect(checkerRungsFor(TRIAL, SEED)).toEqual(["confirmed"]);
    expect(checkerRungsFor(`${MATHLIB}/blob/master/Mathlib/Order/Basic.lean`, SEED)).toEqual(["checked"]);
    expect(checkerRungsFor("https://www.nobelprize.org/prizes/chemistry/2024/summary/", SEED)).toEqual(["checked"]);
  });

  it("give none for a URL no checker lists", () => {
    for (const url of ["https://github.com/someone/repo", NATURE_PAPER, "https://clinicaltrials.gov/about-site/x", "https://www.fda.gov.example.com/x"]) {
      expect(checkersFor(url, SEED), url).toEqual([]);
      expect(checkerRungsFor(url, SEED), url).toBeNull();
    }
  });

  it("join the rungs of every entry that lists the URL, in COUNTED_RUNGS order", () => {
    const config = variant({
      checkers: (c) => c.checkers.push({ id: "trial-checks", name: "Trial checks", hosts: ["clinicaltrials.gov"], paths: ["/study/NCT0"], rungs: ["checked"] }),
    });
    expect(checkersFor(TRIAL, config).map((c) => c.id)).toEqual(["clinicaltrials-gov-results", "trial-checks"]);
    expect(checkerRungsFor(TRIAL, config)).toEqual(["checked", "confirmed"]);
    expect(checkerRungsFor("https://clinicaltrials.gov/study/NCT1", config)).toEqual(["confirmed"]);
    expect(COUNTED_RUNGS).toEqual(["checked", "confirmed", "applied"]);
  });

  it("give none for a URL that fails the URL test, though a checker lists it", () => {
    const config = variant({
      checkers: (c) => c.checkers.push({ id: "paste-checker", name: "A checker", hosts: ["pastebin.com", "checks.example.org"], paths: ["/"], rungs: ["checked"] }),
    });
    expect(checkerRungsFor("https://pastebin.com/abc", config)).toBeNull();
    expect(checkerRungsFor("https://checks.example.org:8443/abc", config)).toBeNull();
    expect(checkerRungsFor("https://checks.example.org/abc", config)).toEqual(["checked"]);
  });
});

describe("refusedPubtype", () => {
  it("gives the first type a resolver refuses, as written, comparing without case or padding", () => {
    expect(refusedPubtype([], SEED)).toBeNull();
    expect(refusedPubtype(["Journal Article", "Review"], SEED)).toBeNull();
    expect(refusedPubtype(["Journal Article", "Comment", "News"], SEED)).toBe("Comment");
    expect(refusedPubtype(["  NEWSPAPER   article "], SEED)).toBe("  NEWSPAPER   article ");
    expect(refusedPubtype(["editorial"], SEED)).toBe("editorial");
  });

  it("reads every resolver's list: PubMed's names and PMC's", () => {
    expect(refusedPubtype(["article-commentary"], SEED)).toBe("article-commentary");
    expect(refusedPubtype(["Interview"], SEED)).toBe("Interview");
    const config = variant({ tiers: (t) => { for (const r of t.resolvers) r.refused_pubtypes = r.id === "pmc-legacy" ? ["letter"] : []; } });
    expect(refusedPubtype(["News"], config)).toBeNull();
    expect(refusedPubtype(["Letter"], config)).toBe("Letter");
  });
});

describe("candidateRefusal (collect and ranking)", () => {
  it("keeps a candidate that passes for some kind but reaction, and drops one that passes for reaction only", () => {
    expect(candidateRefusal({ url: NATURE_PAPER, types: [] }, SEED)).toBeNull();
    expect(candidateRefusal({ url: SCIENCE, types: [] }, SEED)).toBeNull();
    expect(candidateRefusal({ url: ARXIV, types: [] }, SEED)).toBeNull();
    expect(candidateRefusal({ url: NATURE_NV, types: [] }, SEED)).toBe("wrong_kind");
    expect(candidateRefusal({ url: SMC, types: [], reaction: false }, SEED)).toBe("wrong_kind");
    // a post passes for post only, so no feed that yields papers keeps one, and the links a lab page carries to social accounts never become candidates
    expect(candidateRefusal({ url: TAO, types: [] }, SEED)).toBe("wrong_kind");
    expect(candidateRefusal({ url: "https://bsky.app/profile/someone.bsky.social/post/3k4duaz5vfs2b", types: [] }, SEED)).toBe("wrong_kind");
  });

  it("from a feed that yields reactions, keeps a candidate that passes for reaction", () => {
    expect(candidateRefusal({ url: SMC, types: [], reaction: true }, SEED)).toBeNull();
    expect(candidateRefusal({ url: NATURE_NV, types: [], reaction: true }, SEED)).toBeNull();
    // Science shows no type, so its pages are never reactions (K1b)
    expect(candidateRefusal({ url: SCIENCE, types: [], reaction: true }, SEED)).toBe("wrong_kind");
    expect(candidateRefusal({ url: ARXIV, types: [], reaction: true }, SEED)).toBe("wrong_kind");
  });

  it("drops one whose types hold a refused publication type, and one the URL test refuses", () => {
    expect(candidateRefusal({ url: PUBMED, types: ["News"] }, SEED)).toBe("refused_pubtype");
    expect(candidateRefusal({ url: PUBMED, types: ["Journal Article", "newspaper article"] }, SEED)).toBe("refused_pubtype");
    expect(candidateRefusal({ url: PUBMED, types: ["Journal Article", "Review"] }, SEED)).toBeNull();
    expect(candidateRefusal({ url: SMC, types: ["Editorial"], reaction: true }, SEED)).toBe("refused_pubtype");
    expect(candidateRefusal({ url: SCIENCE_NEWS, types: [] }, SEED)).toBe("denied_path");
    expect(candidateRefusal({ url: QUANTA, types: [] }, SEED)).toBe("press_host");
    expect(candidateRefusal({ url: "https://gist.github.com/x", types: [] }, SEED)).toBe("blocked_host");
    expect(candidateRefusal({ url: "https://www.eurekalert.org/multimedia/1", types: [] }, SEED)).toBe("unlisted");
  });
});

describe("typePlanFor and typeFieldFor (what the type check and the snapshot step read)", () => {
  const plan = (url: string, config: PrimaryConfig = SEED) => {
    const p = typePlanFor(url, config);
    return p.branch === "record" || p.branch === "publisher" ? { branch: p.branch, ids: p.entries.map((e) => e.id) } : { branch: p.branch };
  };

  it("judges a doi.org URL through its landing, a PubMed or PMC page as a record, a typed publisher's page by its types", () => {
    expect(plan("https://doi.org/10.1038/x")).toEqual({ branch: "doi" });
    expect(plan("https://dx.doi.org/10.1038/x")).toEqual({ branch: "doi" });
    expect(plan(PUBMED)).toEqual({ branch: "record", ids: ["pubmed"] });
    expect(plan(PMC)).toEqual({ branch: "record", ids: ["pmc"] });
    expect(plan(PMC_LEGACY)).toEqual({ branch: "record", ids: ["pmc-legacy"] });
    expect(plan(NATURE_PAPER)).toEqual({ branch: "publisher", ids: ["nature"] });
    expect(plan(NATURE_NV)).toEqual({ branch: "publisher", ids: ["nature"] });
    expect(plan(SPRINGER)).toEqual({ branch: "publisher", ids: ["springer"] });
    expect(plan("https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0000001")).toEqual({ branch: "publisher", ids: ["plos"] });
    // a publisher that shows no type (type_field null) has no type plan: its pages are judged by the URL test alone (K1b)
    expect(plan(SCIENCE)).toEqual({ branch: "none" });
    expect(plan("https://www.cell.com/cell/fulltext/S0092-8674(24)00123-4")).toEqual({ branch: "none" });
    expect(plan("https://www.pnas.org/doi/10.1073/pnas.2400000121")).toEqual({ branch: "none" });
  });

  it("judges every other URL by the URL test alone", () => {
    for (const url of [ARXIV, SMC, TAO, QUANTA, SCIENCE_NEWS, "https://doi.org/", "https://doi.org/abc", "https://www.nature.com/news/x",
      "https://pubmed.ncbi.nlm.nih.gov.example.com/1/", "https://www.ncbi.nlm.nih.gov/gene/1"]) {
      expect(plan(url), url).toEqual({ branch: "none" });
    }
  });

  it("names the type_field of the entry a final URL is on", () => {
    expect(typeFieldFor(NATURE_PAPER, SEED)).toBe("dc.type");
    expect(typeFieldFor(NATURE_NV, SEED)).toBe("dc.type");
    expect(typeFieldFor(SPRINGER, SEED)).toBe("dc.type");
    expect(typeFieldFor("https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0000001", SEED)).toBe("citation_article_type");
    for (const url of [SCIENCE, PUBMED, PMC, "https://doi.org/10.1038/x", ARXIV]) expect(typeFieldFor(url, SEED), url).toBeNull();
    const config = variant({ tiers: (t) => { t.resolvers.find((r: any) => r.id === "pmc").type_field = ".publication-type"; } });
    expect(typeFieldFor(PMC, config)).toBe(".publication-type");
    expect(typeFieldFor(PUBMED, config)).toBeNull();
    // with two resolvers on the page, the first one that names a field
    const two = variant({
      tiers: (t) => t.resolvers.push({ id: "pmc-typed", name: "PMC, typed", hosts: ["pmc.ncbi.nlm.nih.gov"], kinds: ["paper"], paths: ["/articles/"],
        type_field: "citation_article_type", refused_pubtypes: [] }),
    });
    expect(typeFieldFor(PMC, two)).toBe("citation_article_type");
    expect(typePlanFor(PMC, two)).toMatchObject({ branch: "record", entries: [{ id: "pmc" }, { id: "pmc-typed" }] });
  });
});

describe("articleTypeFits", () => {
  it("is skipped with no evidence file where a check applies, and passes where none does", () => {
    expect(articleTypeFits(NATURE_PAPER, "paper", null, SEED)).toEqual({ status: "skipped", branch: "publisher" });
    expect(articleTypeFits(PUBMED, "paper", null, SEED)).toEqual({ status: "skipped", branch: "record" });
    expect(articleTypeFits("https://doi.org/10.1038/x", "paper", null, SEED)).toEqual({ status: "skipped", branch: "doi" });
    for (const url of [ARXIV, SMC, QUANTA]) expect(articleTypeFits(url, "paper", null, SEED), url).toEqual({ status: "pass", branch: "none" });
    expect(articleTypeFits(SCIENCE, "paper", null, SEED)).toEqual({ status: "pass", branch: "none" });
    expect(articleTypeFits(SPRINGER, "paper", null, SEED)).toEqual({ status: "skipped", branch: "publisher" });
  });

  it("on a typed publisher's page, passes when a type the evidence shows fits the kind, compared without case or padding", () => {
    expect(articleTypeFits(NATURE_PAPER, "paper", evidence({ [NATURE_PAPER]: ["OriginalPaper"] }), SEED)).toEqual({ status: "pass", branch: "publisher" });
    expect(articleTypeFits(NATURE_NV, "reaction", evidence({ [NATURE_NV]: [" news  AND  VIEWS "] }), SEED).status).toBe("pass");
    expect(articleTypeFits(NATURE_PAPER, "paper", evidence({ [NATURE_PAPER]: ["News", "ORIGINALPAPER"] }), SEED).status).toBe("pass");
  });

  it("fails when the evidence shows no type, or none that fits, and says which kinds the types fit", () => {
    expect(articleTypeFits(NATURE_PAPER, "paper", NO_TYPES, SEED)).toEqual({
      status: "fail", branch: "publisher", reason: "no_types", types: [], landing: null,
      message: "The run found no article type on this page, so it cannot be told from a news item. Cite another primary record of the work, such as its preprint or its PubMed record, or leave it out.",
    });
    expect(articleTypeFits(NATURE_PAPER, "notice", evidence({ [NATURE_PAPER]: ["OriginalPaper"] }), SEED)).toEqual({
      status: "fail", branch: "publisher", reason: "type_no_fit", types: ["OriginalPaper"], landing: null,
      message: 'This page is typed "OriginalPaper", which fits "paper", not "notice". Give the source that kind, or cite a page of the right type.',
    });
    expect(articleTypeFits(NATURE_PAPER, "reaction", evidence({ [NATURE_PAPER]: ["OriginalPaper", "Retraction Note"] }), SEED)).toMatchObject({
      reason: "type_no_fit", types: ["OriginalPaper", "Retraction Note"],
      message: 'This page is typed "OriginalPaper", "Retraction Note", which fits "paper" or "notice", not "reaction". Give the source one of those kinds, or cite a page of the right type.',
    });
    expect(articleTypeFits(NATURE_PAPER, "paper", evidence({ [NATURE_PAPER]: ["News", "Editorial"] }), SEED)).toMatchObject({
      reason: "type_no_fit",
      message: 'This page is typed "News", "Editorial", which is no primary kind: news, editorial, feature and interview pages never are. Cite the paper\'s own page instead.',
    });
  });

  it("reads the evidence under the URL's normalised form only", () => {
    const tagged = `${NATURE_NV}/?utm_source=feed#main`;
    expect(articleTypeFits(tagged, "reaction", evidence({ [NATURE_NV]: ["News And Views"] }), SEED).status).toBe("pass");
    const raw = Evidence.parse({ urls: [], fetched: [], texts: {}, seen_as: {}, types: { [NATURE_NV]: ["News And Views"] }, resolved: {} });
    expect(articleTypeFits(NATURE_NV, "reaction", raw, SEED)).toMatchObject({ status: "fail", reason: "no_types" });
  });

  it("joins the types of every typed publisher that lists the page", () => {
    const config = variant({
      tiers: (t) => t.publishers.push({
        id: "nature-comment", name: "Nature comment", hosts: ["www.nature.com"], kinds: ["reaction"], paths: ["/articles/d41586-"], deny_paths: [],
        reaction_paths: [], type_field: ".c-article-identifiers__type", types: { reaction: ["Comment"] },
      }),
    });
    expect(articleTypeFits(NATURE_NV, "reaction", evidence({ [NATURE_NV]: ["Comment"] }), config)).toEqual({ status: "pass", branch: "publisher" });
    expect(articleTypeFits(NATURE_NV, "reaction", evidence({ [NATURE_NV]: ["News And Views"] }), config).status).toBe("pass");
    expect(typeFieldFor(NATURE_NV, config)).toBe("dc.type");
    expect(typeFieldFor("https://www.nature.com/articles/s41586", config)).toBe("dc.type");
  });

  it("on a PubMed or PMC record, passes only when the evidence shows types and none is refused", () => {
    expect(articleTypeFits(PUBMED, "paper", evidence({ [PUBMED]: ["Journal Article"] }), SEED)).toEqual({ status: "pass", branch: "record" });
    expect(articleTypeFits(PUBMED, "notice", evidence({ [PUBMED]: ["Retraction of Publication"] }), SEED).status).toBe("pass");
    expect(articleTypeFits(PUBMED, "paper", NO_TYPES, SEED)).toEqual({
      status: "fail", branch: "record", reason: "no_types", types: [], landing: null,
      message: "The run shows no publication type for this record, so it cannot be told from a news item or a comment. Cite another primary record of the work, or leave it out.",
    });
    expect(articleTypeFits(PUBMED, "paper", evidence({ [PUBMED]: ["Journal Article", "News"] }), SEED)).toEqual({
      status: "fail", branch: "record", reason: "refused_pubtype", types: ["Journal Article", "News"], landing: null,
      message: 'This record is typed "News". News, editorials, comments and interviews are never sources. Cite the paper or the primary record it discusses.',
    });
    expect(articleTypeFits(PMC, "paper", evidence({ [PMC]: ["article-commentary"] }), SEED)).toMatchObject({ status: "fail", reason: "refused_pubtype" });
    expect(articleTypeFits(PMC_LEGACY, "paper", evidence({ [PMC_LEGACY]: ["research-article"] }), SEED).status).toBe("pass");
  });

  describe("a doi.org URL", () => {
    const DOI = "https://doi.org/10.1038/d41586-024-01234-5";

    it("fails when the evidence lacks its landing", () => {
      expect(articleTypeFits(DOI, "reaction", evidence({ [DOI]: ["News And Views"] }), SEED)).toEqual({
        status: "fail", branch: "doi", reason: "no_landing", types: [], landing: null,
        message: "The run has not seen where this DOI lands, so the type of its page is unknown. Cite the paper's own page after opening it, or leave it out.",
      });
    });

    it("reads its landing under the DOI's normalised form", () => {
      expect(articleTypeFits(`${DOI}/?utm_source=feed`, "reaction", evidence({ [DOI]: ["News And Views"] }, { [DOI]: NATURE_NV }), SEED).status).toBe("pass");
    });

    it("passes on the types under the DOI's key or under its landing's", () => {
      expect(articleTypeFits(DOI, "reaction", evidence({ [DOI]: ["News And Views"] }, { [DOI]: NATURE_NV }), SEED)).toEqual({ status: "pass", branch: "doi" });
      expect(articleTypeFits(DOI, "reaction", evidence({ [NATURE_NV]: ["News And Views"] }, { [DOI]: NATURE_NV }), SEED).status).toBe("pass");
      expect(articleTypeFits("https://dx.doi.org/10.1038/d41586-024-01234-5", "reaction", evidence({ [NATURE_NV]: ["News And Views"] },
        { "https://dx.doi.org/10.1038/d41586-024-01234-5": NATURE_NV }), SEED).status).toBe("pass");
    });

    it("fails when the landing's types do not fit, listing the types under the DOI's key, then under its landing's, once each", () => {
      expect(articleTypeFits(DOI, "reaction", evidence({ [DOI]: ["Editorial"], [NATURE_NV]: ["News", "Editorial"] }, { [DOI]: NATURE_NV }), SEED)).toEqual({
        status: "fail", branch: "doi", reason: "type_no_fit", types: ["Editorial", "News"], landing: NATURE_NV,
        message: 'This DOI lands on a page that fails the type check. This page is typed "Editorial", "News", which is no primary kind: news, editorial, feature and interview pages never are. Cite the paper\'s own page instead.',
      });
      expect(articleTypeFits(DOI, "reaction", evidence({}, { [DOI]: NATURE_NV }), SEED)).toMatchObject({ reason: "no_types", landing: NATURE_NV });
    });

    it("fails when the landing fails the URL test for the kind", () => {
      const paperDoi = "https://doi.org/10.1038/s41586-024-07487-w";
      expect(articleTypeFits(paperDoi, "reaction", evidence({ [paperDoi]: ["OriginalPaper"] }, { [paperDoi]: NATURE_PAPER }), SEED)).toEqual({
        status: "fail", branch: "doi", reason: "landing_not_primary", types: [], landing: NATURE_PAPER,
        message: 'This DOI lands on a page that is not a primary source for kind "reaction". This page can be cited as "paper" or "notice", not as "reaction". Give the source one of those kinds, or cite a page of kind "reaction".',
      });
      expect(articleTypeFits(paperDoi, "paper", evidence({ [paperDoi]: ["OriginalPaper"] }, { [paperDoi]: NATURE_PAPER }), SEED).status).toBe("pass");
      for (const landing of [QUANTA, "https://idp.nature.com/authorize?client_id=x", "http://www.nature.com/articles/s41586-024-07487-w", "https://gist.github.com/x"]) {
        expect(articleTypeFits(paperDoi, "paper", evidence({}, { [paperDoi]: landing }), SEED), landing).toMatchObject({ reason: "landing_not_primary", landing });
      }
    });

    it("fails when the landing is another DOI", () => {
      const other = "https://dx.doi.org/10.1038/s41586-024-07487-w";
      expect(articleTypeFits(DOI, "paper", evidence({}, { [DOI]: other }), SEED)).toEqual({
        status: "fail", branch: "doi", reason: "landing_is_doi", types: [], landing: other,
        message: "This DOI lands on another DOI address, not on a publisher's page. Cite the paper's own page.",
      });
    });

    it("judges a landing on a record as a record", () => {
      const doi = "https://doi.org/10.5555/record";
      expect(articleTypeFits(doi, "paper", evidence({ [PUBMED]: ["News"] }, { [doi]: PUBMED }), SEED)).toMatchObject({ reason: "refused_pubtype", landing: PUBMED });
      expect(articleTypeFits(doi, "paper", evidence({ [PUBMED]: ["Journal Article"] }, { [doi]: PUBMED }), SEED).status).toBe("pass");
      expect(articleTypeFits(doi, "paper", evidence({}, { [doi]: PUBMED }), SEED)).toMatchObject({ reason: "no_types", landing: PUBMED });
    });
  });

  it("holds no em or en dash in any message", () => {
    const DOI = "https://doi.org/10.1038/d41586-024-01234-5";
    const evs = [NO_TYPES, evidence({ [NATURE_PAPER]: ["News"], [PUBMED]: ["News"], [DOI]: ["OriginalPaper"] }, { [DOI]: QUANTA })];
    for (const ev of evs) {
      for (const url of [NATURE_PAPER, PUBMED, DOI]) {
        for (const k of SOURCE_KINDS) {
          const r = articleTypeFits(url, k, ev, SEED);
          const message = r.status === "fail" ? r.message : "";
          expect(message.includes(EM) || message.includes(EN), message).toBe(false);
        }
      }
    }
  });
});
