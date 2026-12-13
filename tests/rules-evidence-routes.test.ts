// RUNG_EVIDENCE by route (SPEC §4.12 "RUNG_EVIDENCE's routes and needs", "Other conditions"; lib/rules/routes.ts) in draft mode and in published mode:
// a pass and a fail for each route and each need, written from the spec's list of named cases, plus the entries that have no `route`
// and are read by RUNG_EVIDENCE_V04. The world is the frame's Tuesday (tests/helpers/rule-world.ts) with `new-1`'s sources and rung
// entries replaced by each case, run through the one rule, so a case fails only for what it changes.
// New for this project.

import { describe, expect, it } from "vitest";
import { ladderAiRules } from "@/lib/rules/ladder-ai";
import { sourcesRules } from "@/lib/rules/sources";
import { buildDraftInput, buildPublishedInput, runRules, type DraftInputs } from "@/lib/rules/run";
import type { ValidationIssue } from "@/lib/rules/types";
import { Finding } from "@/lib/schema/finding";
import { Correction } from "@/lib/schema/misc";
import { normalizeUrl } from "@/lib/urls";
import type { DraftBrief } from "@/lib/schema/draft";
import { D, config, draftInputs, parseDraft, storedWorld, weekdayDraft, type Json } from "./helpers/rule-world";

const RULE = ladderAiRules.find((r) => r.codes[0] === "RUNG_EVIDENCE")!;
const ENTRY = "new_findings[0].rung_history";

// ── The world ────────────────────────────────────────────────────────────────────────────────────

/** A source of a new finding, a paper unless `over` says otherwise. */
const src = (id: string, kind: string, publisher: string, over: Json = {}): Json => ({
  id, kind, title: `A made-up ${kind} ${id}`, publisher, affiliation: null, url: `https://example.org/${kind}/${id}`, doi: null, published_at: "2026-11-18", ...over,
});

/** A researcher's post: the person's name is the publisher, the institution the affiliation. */
const post = (id: string, person: string, affiliation: string, published = "2026-11-18", over: Json = {}): Json =>
  src(id, "post", person, { affiliation, url: `https://example.net/post/${id}`, published_at: published, ...over });

/** A rung entry of a draft. */
const entry = (rung: string, route: string | null, source_id: string, over: Json = {}): Json => ({
  rung, date: "2026-11-20", source_id, route, checks: [], note: null, ...over,
});

const check = (source_id: string, quote = "I checked the result myself"): Json => ({ source_id, quote });
const NOTE = "Outside researchers checked it.";

type Edit = (n: Json, d: Json) => void;

/**
 * RUNG_EVIDENCE's issues for the Tuesday after `edit`: `new-1` starts with its paper `s1` (which the AI evidence quotes), no reaction and
 * no entry, and `edit` builds the sources and entries a case needs.
 */
function run(edit: Edit, over: Partial<DraftInputs> = {}, legacy = false): ValidationIssue[] {
  const d = structuredClone(weekdayDraft()) as Json;
  d.corrections = [];
  d.report_decisions = [];
  d.returning = [];
  d.rung_changes = [];
  const n = d.new_findings[0];
  n.reactions = [];
  n.sources = [src("s1", "paper", "Example Journal", { url: "https://example.org/paper/1", doi: "10.1234/example.1", published_at: "2026-11-10" })];
  n.rung_history = [];
  n.artefacts = { doi: ["10.1234/example.1"], arxiv: [], lean: [], trial: [], pdb: [], released: [] };
  edit(n, d);
  const parsed = parseDraft(d);
  if (legacy) {
    const entries = [...parsed.new_findings.flatMap((f) => f.rung_history), ...parsed.returning.map((r) => r.rung), ...parsed.rung_changes.map((c) => c.rung)];
    for (const e of entries) delete (e as { route?: unknown }).route;
  }
  const issues = runRules(buildDraftInput(parsed as DraftBrief, { ...draftInputs(), ...over }), [RULE]);
  const other = issues.filter((i) => i.code !== "RUNG_EVIDENCE");
  if (other.length > 0) throw new Error(`RUNG_EVIDENCE gave an issue of another code: ${other.map((i) => `${i.code} ${i.message}`).join(" | ")}`);
  return issues;
}

const paths = (issues: readonly ValidationIssue[]): string[] => issues.map((i) => i.path);
const messages = (issues: readonly ValidationIssue[]): string => issues.map((i) => i.message).join(" | ");

/** A Checked entry by `experts`, citing the later of two outside posts, as a case needs it. */
function experts(n: Json, over: { a?: Json; b?: Json; checks?: Json[]; entry?: Json } = {}): void {
  n.sources.push(over.a ?? post("s2", "Dr A. Alder", "First University", "2026-11-18"), over.b ?? post("s3", "Dr B. Birch", "Second University", "2026-11-20"));
  n.rung_history = [entry("checked", "experts", "s3", { note: NOTE, checks: over.checks ?? [check("s2"), check("s3")], ...(over.entry ?? {}) })];
}

// ── experts ──────────────────────────────────────────────────────────────────────────────────────

describe("RUNG_EVIDENCE by experts (draft)", () => {
  it("passes two outside posts from two persons and two affiliations, each with a check, the entry citing and dated by the later one", () => {
    expect(run((n) => experts(n))).toEqual([]);
  });

  it("passes the entry dated after the later post, and a post cited from the brief", () => {
    expect(run((n) => experts(n, { entry: { date: "2026-11-23" } }))).toEqual([]);
  });

  it("fails one post: the entry needs at least 2 checks", () => {
    const issues = run((n) => experts(n, { checks: [check("s3")] }));
    expect(paths(issues)).toContain(`${ENTRY}[0].checks`);
    expect(messages(issues)).toContain("1 check; it needs at least 2");
  });

  it("fails no checks at all", () => {
    const issues = run((n) => experts(n, { checks: [] }));
    expect(messages(issues)).toContain("no checks");
  });

  it("fails two posts of one affiliation", () => {
    const issues = run((n) => experts(n, { b: post("s3", "Dr B. Birch", "First University", "2026-11-20") }));
    expect(paths(issues)).toEqual([`${ENTRY}[0].checks`]);
    expect(messages(issues)).toContain("one affiliation");
  });

  it("fails two posts of one affiliation whatever the case and spacing of its name", () => {
    const issues = run((n) => experts(n, { b: post("s3", "Dr B. Birch", " first   UNIVERSITY ", "2026-11-20") }));
    expect(messages(issues)).toContain("one affiliation");
  });

  it("fails two posts by one person from two affiliations", () => {
    const issues = run((n) => experts(n, { b: post("s3", "dr a.  alder", "Second University", "2026-11-20") }));
    expect(paths(issues)).toEqual([`${ENTRY}[0].checks`]);
    expect(messages(issues)).toContain("one person");
  });

  it("fails a post by a name in the finding's who, by its person or its affiliation", () => {
    const byPerson = run((n) => experts(n, { a: post("s2", "Example Lab", "First University") }));
    expect(paths(byPerson)).toContain(`${ENTRY}[0].checks[0].source_id`);
    expect(messages(byPerson)).toContain("a name in the finding's who");
    const byAffiliation = run((n) => experts(n, { b: post("s3", "Dr B. Birch", "Example Lab", "2026-11-20") }));
    expect(paths(byAffiliation)).toContain(`${ENTRY}[0].checks[1].source_id`);
  });

  it("fails when the second post is not among the checks", () => {
    const issues = run((n) => experts(n, { checks: [check("s2"), check("s1")] }));
    expect(messages(issues)).toContain("s1 is a paper, not a post");
    expect(messages(issues)).toContain("none of its checks");
  });

  it("fails a post counted twice", () => {
    const issues = run((n) => experts(n, { checks: [check("s3"), check("s3", "I reran it and it held")] }));
    expect(paths(issues)).toContain(`${ENTRY}[0].checks[1].source_id`);
    expect(messages(issues)).toContain("counted twice");
  });

  it("fails an entry dated before the later post's published_at, and one that cites the earlier post", () => {
    const early = run((n) => experts(n, { entry: { date: "2026-11-19" } }));
    expect(paths(early)).toContain(`${ENTRY}[0].date`);
    expect(messages(early)).toContain("before s3's published_at 2026-11-20");
    const earlier = run((n) => {
      experts(n);
      n.rung_history[0].source_id = "s2";
    });
    expect(paths(earlier)).toContain(`${ENTRY}[0].source_id`);
    expect(messages(earlier)).toContain("latest-dated");
  });

  it("fails a post with no published_at, whose order cannot be read", () => {
    const issues = run((n) => experts(n, { b: post("s3", "Dr B. Birch", "Second University", "2026-11-20", { published_at: null }) }));
    expect(messages(issues)).toContain("no published_at");
  });

  it("fails an experts entry with no note", () => {
    const issues = run((n) => experts(n, { entry: { note: null } }));
    expect(paths(issues)).toEqual([`${ENTRY}[0].note`]);
    expect(messages(issues)).toContain("has no note");
  });

  it("fails an experts entry that cites a paper, and checks on an entry that is not experts", () => {
    const paper = run((n) => {
      experts(n);
      n.rung_history[0].source_id = "s1";
    });
    expect(paths(paper)).toContain(`${ENTRY}[0].source_id`);
    const extra = run((n) => {
      n.rung_history = [entry("checked", "peer_review", "s1", { checks: [check("s1")] })];
    });
    expect(paths(extra)).toEqual([`${ENTRY}[0].checks`]);
    expect(messages(extra)).toContain("Only an outside experts entry");
  });
});

// ── machine_proof ────────────────────────────────────────────────────────────────────────────────

const MASTER = "https://github.com/leanprover-community/mathlib4/blob/master/Mathlib/Example/Basic.lean";
const DOCS = "https://leanprover-community.github.io/mathlib4_docs/Mathlib/Example/Basic.html";
const OWN_LEAN = "https://github.com/example-lab/proofs/blob/main/Proof.lean";

describe("RUNG_EVIDENCE by machine_proof (draft)", () => {
  const proof = (url: string, kind = "proof", extra: (n: Json) => void = () => {}) => (n: Json): void => {
    n.sources.push(src("s2", kind, "Lean mathlib", { url, published_at: "2026-11-19" }));
    n.rung_history = [entry("checked", "machine_proof", "s2")];
    extra(n);
  };

  it("fails a team's own GitHub Lean file and nothing else", () => {
    const issues = run(proof(OWN_LEAN));
    expect(paths(issues)).toEqual([`${ENTRY}[0].source_id`]);
    expect(messages(issues)).toContain("accepted outside the team");
  });

  it("passes a file on mathlib4's master branch, and a lean-mathlib-docs page", () => {
    expect(run(proof(MASTER))).toEqual([]);
    expect(run(proof(DOCS))).toEqual([]);
    expect(run(proof(MASTER, "checker"))).toEqual([]);
  });

  it("fails a mathlib4 pull request and a file on another branch", () => {
    expect(paths(run(proof("https://github.com/leanprover-community/mathlib4/pull/12345")))).toEqual([`${ENTRY}[0].source_id`]);
    expect(paths(run(proof("https://github.com/leanprover-community/mathlib4/blob/feature-x/Mathlib/Example/Basic.lean")))).toEqual([`${ENTRY}[0].source_id`]);
    expect(paths(run(proof("https://github.com/leanprover-community/mathlib4/issues/12345")))).toEqual([`${ENTRY}[0].source_id`]);
  });

  it("finding 1: a checker source on a mathlib4 branch, commit or tree is no acceptance, as itself or beside a team's own file", () => {
    const base = "https://github.com/leanprover-community/mathlib4";
    for (const url of [`${base}/blob/feature-x/Mathlib/Own.lean`, `${base}/commit/abcdef1234567`, `${base}/tree/my-branch`, `${base}/blob/main/Mathlib/Own.lean`]) {
      const cited = run(proof(url, "checker"));
      expect(paths(cited), url).toEqual([`${ENTRY}[0].source_id`]);
      expect(messages(cited), url).toContain("accepted outside the team");
      // held beside the team's own file, the same page is not a curator's record either
      const held = run(proof(OWN_LEAN, "proof", (n) => {
        n.sources.push(src("s3", "checker", "Lean mathlib", { url, published_at: "2026-11-19" }));
      }));
      expect(paths(held), url).toEqual([`${ENTRY}[0].source_id`]);
    }
    // the master path and the documentation still pass, cited as a checker
    expect(run(proof(MASTER, "checker"))).toEqual([]);
    expect(run(proof(DOCS, "checker"))).toEqual([]);
  });

  it("passes the team's own file when the finding holds a curator's record that lists Checked", () => {
    const curated = run(proof(OWN_LEAN, "proof", (n) => {
      n.sources.push(src("s3", "checker", "Erdos Problems", { url: "https://www.erdosproblems.com/123", published_at: "2026-11-19" }));
    }));
    expect(curated).toEqual([]);
  });

  it("fails the team's own file beside a curator's record that is the team's own (named in who)", () => {
    const own = run(proof(OWN_LEAN, "proof", (n) => {
      n.sources.push(src("s3", "checker", "Erdos Problems", { url: "https://www.erdosproblems.com/123", published_at: "2026-11-19" }));
      n.who = [{ name: "Erdős Problems", ror: null }];
    }));
    expect(paths(own)).toEqual([`${ENTRY}[0].source_id`]);
  });

  it("passes the team's own file when the finding holds an outside post", () => {
    const posted = run(proof(OWN_LEAN, "proof", (n) => {
      n.sources.push(post("s3", "Dr C. Cedar", "Third University", "2026-11-19"));
    }));
    expect(posted).toEqual([]);
  });

  it("fails the team's own file beside a post by one of the team", () => {
    const own = run(proof(OWN_LEAN, "proof", (n) => {
      n.sources.push(post("s3", "Example Lab", "Third University", "2026-11-19"));
    }));
    expect(paths(own)).toEqual([`${ENTRY}[0].source_id`]);
  });
});

// ── curator ──────────────────────────────────────────────────────────────────────────────────────

describe("RUNG_EVIDENCE by curator (draft)", () => {
  const curated = (url: string, publisher = "Erdos Problems") => (n: Json): void => {
    n.sources.push(src("s2", "checker", publisher, { url, published_at: "2026-11-19" }));
    n.rung_history = [entry("checked", "curator", "s2")];
  };
  const WIKI = "https://github.com/teorth/erdosproblems/wiki/AI-contributions-to-Erd%C5%91s-problems";

  it("passes a page a checkers.json entry lists for Checked", () => {
    expect(run(curated("https://www.erdosproblems.com/123"))).toEqual([]);
    expect(run(curated(WIKI, "Erdos data"))).toEqual([]);
  });

  it("fails an erdosproblems.com forum thread and a teorth/erdosproblems issue", () => {
    for (const url of ["https://www.erdosproblems.com/forum/thread/123", "https://github.com/teorth/erdosproblems/issues/7"]) {
      const issues = run(curated(url));
      expect(paths(issues), url).toEqual([`${ENTRY}[0].source_id`]);
      expect(messages(issues), url).toContain("no config/checkers.json entry lists");
    }
  });

  it("fails an address no checkers.json entry lists", () => {
    expect(paths(run(curated("https://example.org/checker/1")))).toEqual([`${ENTRY}[0].source_id`]);
  });

  it("finding 1: a mathlib4 page is no curator's record, on a branch, a commit, a tree or the master path", () => {
    const base = "https://github.com/leanprover-community/mathlib4";
    for (const url of [`${base}/blob/feature-x/Mathlib/Own.lean`, `${base}/commit/abcdef1234567`, `${base}/tree/my-branch`, `${base}/blob/master/Mathlib/Own.lean`, DOCS]) {
      const issues = run(curated(url, "Lean mathlib"));
      expect(paths(issues), url).toEqual([`${ENTRY}[0].source_id`]);
      expect(messages(issues), url).toContain("no curator's record");
    }
  });

  it("fails a curator whose checker is named in who", () => {
    const issues = run((n) => {
      curated("https://www.erdosproblems.com/123")(n);
      n.who = [{ name: "Erdős Problems", ror: null }];
    });
    expect(paths(issues)).toEqual([`${ENTRY}[0].source_id`]);
    expect(messages(issues)).toContain("checker is a name in the finding's who");
  });
});

// ── The Archive of Formal Proofs and Math, Inc. (SPEC §0.4 row 869) ───────────────────────────────

// One finding cannot cite the same entry page under two kinds: `normalizeUrl` maps the bare and the www host of an entry to one key and
// SOURCE_URL refuses two sources of one list with the same key. So a held AFP `checker` that lets a team's `proof` be accepted is a second,
// different entry page (AFP_OTHER below), or the proof is hosted elsewhere (a repository) and the one entry page is held as the checker.
const AFP = "https://isa-afp.org/entries/Prime_Number_Theorem.html";
const AFP_OTHER = "https://www.isa-afp.org/entries/Zeta_Function.html";
const AFP_DEVEL = "https://devel.isa-afp.org/entries/Prime_Number_Theorem.html";
const MATH_INC = "https://www.math.inc/sphere-packing";

describe("RUNG_EVIDENCE with the Archive of Formal Proofs, a curator's record", () => {
  const curated = (url: string, publisher = "Archive of Formal Proofs") => (n: Json): void => {
    n.sources.push(src("s2", "checker", publisher, { url, published_at: "2026-11-19" }));
    n.rung_history = [entry("checked", "curator", "s2")];
  };
  const proof = (url: string, extra: (n: Json) => void = () => {}) => (n: Json): void => {
    n.sources.push(src("s2", "proof", "Archive of Formal Proofs", { url, published_at: "2026-11-19" }));
    n.rung_history = [entry("checked", "machine_proof", "s2")];
    extra(n);
  };

  it("an entry page cited as a checker lifts Checked by curator, on the bare host and on www", () => {
    expect(run(curated(AFP))).toEqual([]);
    expect(run(curated(AFP_OTHER))).toEqual([]);
  });

  it("the entry lists Checked only: the same page cited as a checker for Applied fails lists_rung", () => {
    const applied = run((n) => {
      n.sources.push(src("s2", "checker", "Archive of Formal Proofs", { url: AFP, published_at: "2026-11-19" }));
      n.rung_history = [entry("checked", "peer_review", "s1"), entry("applied", null, "s2", { date: "2026-11-21" })];
    });
    expect(paths(applied)).toEqual([`${ENTRY}[1].source_id`]);
    expect(messages(applied)).toContain("no config/checkers.json entry lists");
  });

  it("the development host is no curator's record: a page there fails the route as an address no checkers.json entry lists", () => {
    const issues = run(curated(AFP_DEVEL));
    expect(paths(issues)).toEqual([`${ENTRY}[0].source_id`]);
    expect(messages(issues)).toContain("no config/checkers.json entry lists");
    // and as a proof for machine_proof, even beside a real AFP record
    const held = run(proof(AFP_DEVEL, (n) => { n.sources.push(src("s3", "checker", "Archive of Formal Proofs", { url: AFP_DEVEL, published_at: "2026-11-19" })); }));
    expect(paths(held)).toEqual([`${ENTRY}[0].source_id`]);
  });

  it("other pages of the archive are no curator's record: an author, topic or download page, and /entries without its slash", () => {
    for (const url of ["https://isa-afp.org/authors/eberl/", "https://isa-afp.org/topics/", "https://isa-afp.org/download/", "https://isa-afp.org/entries"]) {
      const issues = run(curated(url));
      expect(paths(issues), url).toEqual([`${ENTRY}[0].source_id`]);
      expect(messages(issues), url).toContain("no config/checkers.json entry lists");
    }
  });

  it("fails a curator whose checker is named in who", () => {
    const issues = run((n) => {
      curated(AFP)(n);
      n.who = [{ name: "Archive of Formal Proofs", ror: null }];
    });
    expect(paths(issues)).toEqual([`${ENTRY}[0].source_id`]);
    expect(messages(issues)).toContain("checker is a name in the finding's who");
  });

  it("a team's own proof cited as a proof is accepted through a held AFP entry cited as a checker (SPEC §4.12 `accepted`: a Coq or Isabelle proof is accepted through a curator's record)", () => {
    const held = run(proof(AFP, (n) => { n.sources.push(src("s3", "checker", "Archive of Formal Proofs", { url: AFP_OTHER, published_at: "2026-11-19" })); }));
    expect(held).toEqual([]);
  });

  it("one entry page cannot be both the proof and the held checker: SOURCE_URL reads the bare and the www address as one page", () => {
    expect(normalizeUrl(AFP)).toBe(normalizeUrl("https://www.isa-afp.org/entries/Prime_Number_Theorem.html"));
    const sourceUrl = sourcesRules.find((r) => r.codes[0] === "SOURCE_URL")!;
    const d = structuredClone(weekdayDraft()) as Json;
    const n = d.new_findings[0];
    n.sources = [src("s1", "paper", "Example Journal", { url: "https://example.org/paper/1", doi: "10.1234/example.1", published_at: "2026-11-10" })];
    n.sources.push(src("s2", "proof", "Archive of Formal Proofs", { url: AFP, published_at: "2026-11-19" }));
    n.sources.push(src("s3", "checker", "Archive of Formal Proofs", { url: "https://www.isa-afp.org/entries/Prime_Number_Theorem.html", published_at: "2026-11-19" }));
    const issues = runRules(buildDraftInput(parseDraft(d) as DraftBrief, draftInputs()), [sourceUrl]);
    expect(issues.map((i) => i.message).join(" | ")).toContain("s3 has the same URL as s2");
  });

  it("an AFP entry cited as a proof and held as nothing else is not accepted: the registry kind alone says the proof is in the archive, not that the archive took it", () => {
    const alone = run(proof(AFP));
    expect(paths(alone)).toEqual([`${ENTRY}[0].source_id`]);
    expect(messages(alone)).toContain("accepted outside the team");
  });

  it("the held AFP entry does not count when it is the team's own (named in who) or is the development host", () => {
    const own = run(proof(AFP, (n) => {
      n.sources.push(src("s3", "checker", "Archive of Formal Proofs", { url: AFP_OTHER, published_at: "2026-11-19" }));
      n.who = [{ name: "Archive of Formal Proofs", ror: null }];
    }));
    expect(paths(own)).toEqual([`${ENTRY}[0].source_id`]);
    const devel = run(proof(AFP, (n) => { n.sources.push(src("s3", "checker", "Archive of Formal Proofs", { url: AFP_DEVEL, published_at: "2026-11-19" })); }));
    expect(paths(devel)).toEqual([`${ENTRY}[0].source_id`]);
  });

  it("without the checkers.json entry the same record fails: the rule reads the entry, not the host (the entry is what makes the case pass)", () => {
    const config0 = config();
    const stripped = {
      ...config0,
      checkers: { ...config0.checkers, checkers: config0.checkers.checkers.filter((c) => c.id !== "isa-afp") },
    };
    expect(paths(run(curated(AFP)))).toEqual([]);
    expect(paths(run(curated(AFP), { config: stripped }))).toEqual([`${ENTRY}[0].source_id`]);
  });
});

describe("RUNG_EVIDENCE with Math, Inc., a party to the work and its own pages (kind lab_post, Claimed only)", () => {
  it("passes a lab_post page at Claimed", () => {
    const claimed = run((n) => {
      n.sources.push(src("s2", "lab_post", "Math, Inc.", { url: MATH_INC, published_at: "2026-11-19" }));
      n.rung_history = [entry("claimed", null, "s2")];
    });
    expect(claimed).toEqual([]);
  });

  it("is no checker: the same page cited as a checker for Checked by curator fails, since no checkers.json entry lists it", () => {
    for (const url of [MATH_INC, "https://www.math.inc/blog"]) {
      const issues = run((n) => {
        n.sources.push(src("s2", "checker", "Math, Inc.", { url, published_at: "2026-11-19" }));
        n.rung_history = [entry("checked", "curator", "s2")];
      });
      expect(paths(issues), url).toEqual([`${ENTRY}[0].source_id`]);
      expect(messages(issues), url).toContain("no config/checkers.json entry lists");
    }
  });

  it("is no source for any Checked route: a lab_post cannot show Checked by machine-checked proof, peer review, a rerun or a curator", () => {
    const labels: Record<string, string> = { machine_proof: "machine-checked proof", peer_review: "peer review", rerun: "rerun by another team", curator: "curator" };
    for (const [route, label] of Object.entries(labels)) {
      const issues = run((n) => {
        n.sources.push(src("s2", "lab_post", "Math, Inc.", { url: MATH_INC, published_at: "2026-11-19" }));
        // the note is there so that the rerun route's one other need (a note) is met and the kind is the only thing that fails
        n.rung_history = [entry("checked", route, "s2", { note: NOTE })];
      });
      expect(paths(issues), route).toEqual([`${ENTRY}[0].source_id`]);
      expect(messages(issues), route).toContain(`A lab post cannot show Checked by ${label}`);
    }
  });
});

// ── rerun ────────────────────────────────────────────────────────────────────────────────────────

describe("RUNG_EVIDENCE by rerun (draft)", () => {
  const rerun = (kind: string, publisher: string, over: { released?: string[]; lean?: string[]; note?: string | null; original?: Json } = {}) => (n: Json): void => {
    if (over.original !== undefined) n.sources[0] = over.original;
    n.sources.push(src("s2", kind, publisher, { published_at: "2026-11-19" }));
    n.artefacts.released = over.released ?? ["https://github.com/example-lab/code"];
    n.artefacts.lean = over.lean ?? [];
    n.rung_history = [entry("checked", "rerun", "s2", { note: over.note === undefined ? "Reran the released code and matched the result." : over.note })];
  };

  it("passes a rerun by an independent paper on a finding that released its code", () => {
    expect(run(rerun("paper", "Confirming Journal"))).toEqual([]);
  });

  it("passes a rerun by an arXiv preprint against an arXiv original: a preprint names no team in its publisher", () => {
    const issues = run(rerun("preprint", "arXiv", { original: src("s1", "preprint", "arXiv", { url: "https://example.org/preprint/1", doi: "10.1234/example.1", published_at: "2026-11-10" }) }));
    expect(issues).toEqual([]);
  });

  it("passes a rerun by an outside post, and by a dataset", () => {
    expect(run((n) => {
      rerun("paper", "Confirming Journal")(n);
      n.sources[1] = post("s2", "Dr C. Cedar", "Third University", "2026-11-19");
    })).toEqual([]);
    expect(run(rerun("dataset", "Zenodo"))).toEqual([]);
  });

  it("fails a rerun on a finding that is not Open", () => {
    const issues = run(rerun("paper", "Confirming Journal", { released: [] }));
    expect(paths(issues)).toEqual([`${ENTRY}[0].source_id`]);
    expect(messages(issues)).toContain("is not Open");
  });

  it("passes a rerun on a finding whose only open artefact is a Lean file", () => {
    expect(run(rerun("paper", "Confirming Journal", { released: [], lean: ["https://github.com/example-lab/proofs/blob/main/Proof.lean"] }))).toEqual([]);
  });

  it("fails a rerun by the team's own paper (a who name), and by the original's own source", () => {
    const own = run((n) => {
      rerun("paper", "Example Lab")(n);
    });
    expect(paths(own)).toEqual([`${ENTRY}[0].source_id`]);
    expect(messages(own)).toContain("a who name of the finding");
    const again = run((n) => {
      rerun("paper", "Confirming Journal")(n);
      n.rung_history = [entry("checked", "peer_review", "s1"), entry("checked", "rerun", "s1", { date: "2026-11-21", note: NOTE })];
    });
    expect(paths(again)).toEqual([`${ENTRY}[1].source_id`]);
  });

  it("fails a rerun by an outside post that is a name in who", () => {
    const issues = run((n) => {
      rerun("paper", "Confirming Journal")(n);
      n.sources[1] = post("s2", "Example Lab", "Third University", "2026-11-19");
    });
    expect(paths(issues)).toEqual([`${ENTRY}[0].source_id`]);
  });

  it("fails a rerun entry with no note", () => {
    const issues = run(rerun("paper", "Confirming Journal", { note: null }));
    expect(paths(issues)).toEqual([`${ENTRY}[0].note`]);
  });

  it("fails a dataset that lies under the finding's own released repository", () => {
    const issues = run((n) => {
      rerun("dataset", "Confirming Host")(n);
      n.sources[1].url = "https://github.com/example-lab/code/tree/main/data";
    });
    expect(paths(issues)).toEqual([`${ENTRY}[0].source_id`]);
    expect(messages(issues)).toContain("own released repository");
  });
});

// ── two_routes ───────────────────────────────────────────────────────────────────────────────────

describe("RUNG_EVIDENCE by two_routes (draft)", () => {
  const two = (second: Json, first: Json[] = [entry("checked", "peer_review", "s1")], extra: (n: Json) => void = () => {}) => (n: Json): void => {
    n.sources.push(second);
    n.rung_history = [...first, entry("confirmed", "two_routes", second.id, { date: "2026-11-21", note: "A second, different route confirmed it." })];
    extra(n);
  };

  it("passes peer review then a mathlib merge", () => {
    expect(run(two(src("s2", "proof", "Lean mathlib", { url: MASTER, published_at: "2026-11-19" })))).toEqual([]);
  });

  it("fails the same route twice: a second paper after a peer-reviewed one", () => {
    const issues = run(two(src("s2", "paper", "Second Journal", { published_at: "2026-11-19" })));
    expect(paths(issues)).toEqual([`${ENTRY}[1].source_id`]);
    expect(messages(issues)).toContain("second, different Checked route");
  });

  it("fails a two_routes entry with no earlier Checked entry", () => {
    const issues = run(two(src("s2", "proof", "Lean mathlib", { url: MASTER, published_at: "2026-11-19" }), []));
    expect(paths(issues)).toEqual([`${ENTRY}[0].source_id`]);
  });

  it("fails two_routes by the original's own source", () => {
    const issues = run((n) => {
      n.rung_history = [entry("checked", "peer_review", "s1"), entry("confirmed", "two_routes", "s1", { date: "2026-11-21", note: NOTE })];
    });
    expect(paths(issues)).toEqual([`${ENTRY}[1].source_id`]);
  });

  it("fails two_routes with no note", () => {
    const issues = run((n) => {
      two(src("s2", "proof", "Lean mathlib", { url: MASTER, published_at: "2026-11-19" }))(n);
      n.rung_history[1].note = null;
    });
    expect(paths(issues)).toEqual([`${ENTRY}[1].note`]);
  });

  it("does not count the two posts that made an earlier entry experts for a second route", () => {
    const issues = run((n) => {
      experts(n);
      n.rung_history.push(entry("confirmed", "two_routes", "s2", { date: "2026-11-22", note: NOTE, checks: [check("s2"), check("s3")] }));
    });
    expect(paths(issues)).toContain(`${ENTRY}[1].source_id`);
  });

  it("passes experts then peer review by a paper from another party", () => {
    const issues = run((n) => {
      experts(n);
      n.sources.push(src("s4", "paper", "Third Journal", { published_at: "2026-11-21" }));
      n.rung_history.push(entry("confirmed", "two_routes", "s4", { date: "2026-11-22", note: NOTE }));
    });
    expect(issues).toEqual([]);
  });
});

// ── independent_paper and trial, setbacks, records ───────────────────────────────────────────────

describe("RUNG_EVIDENCE: the routes that keep today's needs (draft)", () => {
  it("fits a Confirmed entry by an independent paper, and fails one by the team's own journal", () => {
    const confirm = (publisher: string) => (n: Json): void => {
      n.sources.push(src("s2", "paper", publisher, { published_at: "2026-11-19" }));
      n.rung_history = [entry("checked", "peer_review", "s1"), entry("confirmed", "independent_paper", "s2", { date: "2026-11-21" })];
    };
    expect(run(confirm("Second Journal"))).toEqual([]);
    expect(paths(run(confirm("Example Lab")))).toEqual([`${ENTRY}[1].source_id`]);
  });

  it("fits a Confirmed entry by a trial endpoint met when the finding names a trial", () => {
    const trial = (named: boolean) => (n: Json): void => {
      n.sources.push(src("s2", "paper", "Example Journal", { published_at: "2026-11-19" }));
      n.artefacts.trial = named ? ["NCT00000001"] : [];
      n.rung_history = [entry("checked", "peer_review", "s1"), entry("confirmed", "trial", "s2", { date: "2026-11-21" })];
    };
    expect(run(trial(true))).toEqual([]);
    expect(paths(run(trial(false)))).toEqual([`${ENTRY}[1].source_id`]);
  });

  it("fits a notice or a statement by the record route on a setback only", () => {
    const record = (kind: string, filed: string) => (n: Json): void => {
      n.kind = filed;
      n.sources.push(src("s2", kind, "Example Journal", { published_at: "2026-11-19" }));
      n.rung_history = [entry("checked", "record", "s2")];
    };
    expect(run(record("notice", "setback"))).toEqual([]);
    expect(run(record("statement", "setback"))).toEqual([]);
    expect(paths(run(record("notice", "result")))).toEqual([`${ENTRY}[0].source_id`]);
  });

  it("fits Applied to a listed regulator and fails a route on an Applied entry", () => {
    const applied = (route: string | null) => (n: Json): void => {
      n.sources.push(src("s2", "checker", "Food and Drug Administration", { url: "https://www.fda.gov/drugs/news-events/example", published_at: "2026-11-19" }));
      n.rung_history = [entry("checked", "peer_review", "s1"), entry("applied", route, "s2", { date: "2026-11-21" })];
    };
    expect(run(applied(null))).toEqual([]);
    const issues = run(applied("peer_review"));
    expect(paths(issues)).toEqual([`${ENTRY}[1].route`]);
    expect(messages(issues)).toContain("only Checked and Confirmed entries have one");
  });

  it("fails a route that does not fit its rung, a null route on Checked and a Checked route on Confirmed", () => {
    expect(paths(run((n) => { n.rung_history = [entry("checked", null, "s1")]; }))).toEqual([`${ENTRY}[0].route`]);
    expect(paths(run((n) => { n.rung_history = [entry("confirmed", "peer_review", "s1")]; }))).toEqual([`${ENTRY}[0].route`]);
  });

  it("fails a route whose table row does not take the kind of the cited source", () => {
    const issues = run((n) => {
      n.sources.push(src("s2", "proof", "Example Lab", { published_at: "2026-11-19" }));
      n.rung_history = [entry("checked", "peer_review", "s2")];
    });
    expect(paths(issues)).toEqual([`${ENTRY}[0].source_id`]);
    expect(messages(issues)).toContain("A proof cannot show Checked by peer review; it takes paper.");
  });
});

// ── Claimed and Disputed ─────────────────────────────────────────────────────────────────────────

describe("RUNG_EVIDENCE for Claimed and Disputed (draft)", () => {
  it("fits Claimed to a dataset, and fails it by a post", () => {
    const claimed = (kind: string) => (n: Json): void => {
      n.sources.push(kind === "post" ? post("s2", "Dr A. Alder", "First University") : src("s2", kind, "Example Lab"));
      n.rung_history = [entry("claimed", null, "s2")];
    };
    expect(run(claimed("dataset"))).toEqual([]);
    const issues = run(claimed("post"));
    expect(paths(issues)).toEqual([`${ENTRY}[0].source_id`]);
    expect(messages(issues)).toContain("A post never supports Claimed or Preprint");
  });

  it("fits Preprint to a preprint only, and a post never supports it", () => {
    const issues = run((n) => {
      n.sources.push(post("s2", "Dr A. Alder", "First University"));
      n.rung_history = [entry("preprint", null, "s2")];
    });
    expect(paths(issues)).toEqual([`${ENTRY}[0].source_id`]);
    expect(messages(issues)).toContain("A post never supports Claimed or Preprint");
  });

  const disputed = (a: Json, b: Json, over: { cite?: string; checks?: Json[]; date?: string } = {}) => (n: Json): void => {
    n.sources.push(a, b);
    n.rung_history = [entry("checked", "peer_review", "s1"), entry("disputed", null, over.cite ?? "s3", {
      date: over.date ?? "2026-11-21", checks: over.checks ?? [check("s2", "I could not reproduce this"), check("s3", "My rerun failed too")],
    })];
  };
  const A = post("s2", "Dr A. Alder", "First University", "2026-11-18");
  const B = post("s3", "Dr B. Birch", "Second University", "2026-11-20");

  it("passes two outside posts of different persons and affiliations", () => {
    expect(run(disputed(A, B))).toEqual([]);
  });

  it("fails one outside post", () => {
    const issues = run(disputed(A, B, { checks: [check("s3", "My rerun failed too")] }));
    expect(paths(issues)).toContain(`${ENTRY}[1].checks`);
  });

  it("fails two outside posts of one affiliation", () => {
    const issues = run(disputed(A, post("s3", "Dr B. Birch", "First University", "2026-11-20")));
    expect(paths(issues)).toEqual([`${ENTRY}[1].checks`]);
    expect(messages(issues)).toContain("one affiliation");
  });

  it("fails the team's own post", () => {
    const issues = run(disputed(A, post("s3", "Example Lab", "Second University", "2026-11-20")));
    expect(paths(issues)).toContain(`${ENTRY}[1].checks[1].source_id`);
    expect(messages(issues)).toContain("a name in the finding's who");
  });

  it("fits Disputed to a notice, a paper or a statement with no checks, and fails checks beside them", () => {
    const one = (kind: string, checks: Json[] = []) => (n: Json): void => {
      n.sources.push(src("s2", kind, "Example Journal", { published_at: "2026-11-19" }));
      n.rung_history = [entry("checked", "peer_review", "s1"), entry("disputed", null, "s2", { date: "2026-11-21", checks })];
    };
    for (const kind of ["notice", "paper", "statement"]) expect(run(one(kind)), kind).toEqual([]);
    expect(paths(run(one("notice", [check("s1")])))).toEqual([`${ENTRY}[1].checks`]);
  });
});

// ── An entry with no route (RUNG_EVIDENCE_V04) ───────────────────────────────────────────────────

describe("RUNG_EVIDENCE_V04: an entry with no route keeps today's table in draft and published mode", () => {
  it("passes a team's own proof for Checked, which the routes would refuse", () => {
    const own = (n: Json): void => {
      n.sources.push(src("s2", "proof", "Example Lab", { url: OWN_LEAN, published_at: "2026-11-19" }));
      n.rung_history = [entry("checked", "machine_proof", "s2")];
    };
    expect(paths(run(own))).toEqual([`${ENTRY}[0].source_id`]);
    expect(run(own, {}, true)).toEqual([]);
  });

  it("fails a dataset for Checked with today's message", () => {
    const issues = run((n) => {
      n.sources.push(src("s2", "dataset", "Example Journal"));
      n.rung_history = [entry("checked", null, "s2")];
    }, {}, true);
    expect(paths(issues)).toEqual([`${ENTRY}[0].source_id`]);
    expect(messages(issues)).toContain("A dataset cannot show Checked.");
  });

  it("reads a stored entry with no route by today's table, in published mode", () => {
    const w = storedWorld();
    const finding = structuredClone(w.findings[0]) as Json;
    const entries = finding.rung_history as Json[];
    for (const e of entries) delete e.route;
    const input = buildPublishedInput(w.brief, { findings: [Finding.parse(finding), ...w.findings.slice(1)], terms: w.terms, corrections: w.corrections.map((c) => Correction.parse(c)), reports: w.reports }, { config: config(), publishing: D });
    expect(runRules(input, [RULE])).toEqual([]);
    finding.sources[0].kind = "dataset";
    const bad = buildPublishedInput(w.brief, { findings: [Finding.parse(finding), ...w.findings.slice(1)], terms: w.terms, corrections: w.corrections.map((c) => Correction.parse(c)), reports: w.reports }, { config: config(), publishing: D });
    expect(runRules(bad, [RULE]).length).toBeGreaterThan(0);
  });
});

// ── Published mode ───────────────────────────────────────────────────────────────────────────────

describe("RUNG_EVIDENCE by route (published)", () => {
  /** The frame's stored Tuesday with the first finding's sources and entries set, run through the rule as the records being published. */
  function pub(edit: (f: Json) => void, publishing: string | null = D): ValidationIssue[] {
    const w = storedWorld();
    const finding = structuredClone(w.findings[0]) as Json;
    edit(finding);
    const content = { findings: [Finding.parse(finding), ...w.findings.slice(1)], terms: w.terms, corrections: w.corrections.map((c) => Correction.parse(c)), reports: w.reports };
    return runRules(buildPublishedInput(w.brief, content, { config: config(), publishing }), [RULE]);
  }
  const stored = (kind: string, publisher: string, id: string, over: Json = {}): Json => ({
    id, kind, title: `A made-up ${kind}`, publisher, affiliation: null, url: `https://example.org/${kind}/${id}`, doi: null, published_at: "2026-11-10", seen_as: "pack", added: D, ...over,
  });

  it("judges a route on the records being published and takes the lookups as met on any other record", () => {
    const edit = (f: Json): void => {
      f.sources = [stored("paper", "Example Journal", "s1"), stored("proof", "Example Lab", "s2", { url: OWN_LEAN })];
      f.rung_history = [{ rung: "checked", date: "2026-11-20", recorded: D, by: "agent", source_id: "s2", route: "machine_proof", checks: [], note: null }];
    };
    expect(pub(edit).length).toBeGreaterThan(0);
    expect(pub(edit, null)).toEqual([]);
  });

  it("finding 4: a stored rerun entry citing a dataset under a later-released repository passes, and the same entry being published fails", () => {
    const edit = (f: Json): void => {
      f.sources = [stored("paper", "Example Journal", "s1"), stored("dataset", "Confirming Host", "s2", { url: "https://github.com/example-lab/code/tree/main/data", published_at: "2026-11-19" })];
      f.artefacts = { ...f.artefacts, released: ["https://github.com/example-lab/code"] };
      f.rung_history = [{ rung: "checked", date: "2026-11-20", recorded: D, by: "agent", source_id: "s2", route: "rerun", checks: [], note: { en: "Reran the released data.", zh: "重跑了公開資料。" } }];
    };
    expect(pub(edit, null)).toEqual([]);
    expect(messages(pub(edit))).toContain("own released repository");
  });

  it("checks the routes of an entry the same in both modes: a route off its rung fails even on a stored record", () => {
    const edit = (f: Json): void => {
      f.rung_history = [{ rung: "applied", date: "2026-11-20", recorded: D, by: "agent", source_id: "s1", route: "peer_review", checks: [], note: null }];
    };
    expect(pub(edit, null).length).toBeGreaterThan(0);
  });
});
