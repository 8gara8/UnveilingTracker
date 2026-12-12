// lib/rungs.ts, the routes of R1 (SPEC §4.4 "A rung entry's route" and "Open", §4.2 "The route badge", §4.12 "The Landmark bar", §5.5
// "The pre-v0.5 bar"): legacyRoute() row by row and over every entry of `content/findings/`, `seed/ledger/` and the sample
// (the tally the spec states), routeOf() preferring a stored route, checkerEntryFor() against lib/primary.ts's checkerFor(),
// changeEntry(), independentAffiliations(), hasOldRoute() and meetsOldLandmarkBar() case by case. The sources and findings are made up
// (sample text); the real files are read only for the tally and for the checker lookups.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "@/lib/config";
import type { FilingCorrection } from "@/lib/items";
import { checkerFor } from "@/lib/primary";
import {
  changeEntry, checkerEntryFor, hasOldRoute, independentAffiliations, isCountedRung, legacyRoute, meetsOldLandmarkBar, nameKey, routeOf,
  V04_CHECKER_IDS, type OldBarFinding, type RouteEntry, type RouteFinding, type RouteSource,
} from "@/lib/rungs";
import type { Checker } from "@/lib/schema/config";
import { Finding } from "@/lib/schema/finding";
import { ALL_RUNGS, type Rung, type RungRoute, type SourceKind } from "@/lib/vocab";
import { REPO } from "@/tests/helpers/harness";
import { R2_FINDINGS } from "@/fixtures/src/site-r2-data";

const config = loadConfig(path.join(REPO, "config"));
const CHECKERS: readonly Checker[] = config.checkers.checkers;

const src = (id: string, kind: SourceKind, url = `https://example.org/${id}`): RouteSource => ({ id, kind, url });

const LEAN_REPO_FILE = "https://github.com/leanprover-community/mathlib4/blob/master/Mathlib/Sample/File.lean";
const LEAN_DOCS = "https://leanprover-community.github.io/mathlib4_docs/Mathlib/Sample/File.html";
const ERDOS_PROBLEM = "https://www.erdosproblems.com/728";
const ERDOS_FORUM = "https://www.erdosproblems.com/forum/thread/728";
const ERDOS_WIKI = "https://github.com/teorth/erdosproblems/wiki/AI-contributions-to-Erd%C5%91s-problems";
const ERDOS_ISSUE = "https://github.com/teorth/erdosproblems/issues/12";
const MATHLIB_PULL = "https://github.com/leanprover-community/mathlib4/pull/123";
const NOBEL = "https://www.nobelprize.org/prizes/sample/2025/summary/";
const AFP_ENTRY = "https://isa-afp.org/entries/Prime_Number_Theorem.html";
const AFP_DEVEL = "https://devel.isa-afp.org/entries/Prime_Number_Theorem.html";
const FDA = "https://www.fda.gov/drugs/sample";

/** A finding with the fields the route readers read; `kind` and `trial` are the two that change the mapping. */
function finding(sources: RouteSource[], over: { kind?: RouteFinding["kind"]; trial?: string[]; id?: string } = {}): RouteFinding {
  return {
    id: over.id ?? "bio-2026-0001", field: "biology", subfield: "proteins", kind: over.kind ?? "result",
    significance: "major", ai: { role: "ai_solved", confidence: "confirmed" },
    sources, artefacts: { trial: over.trial ?? [] },
  };
}

const entry = (rung: Rung, source_id: string, route?: RungRoute | null, recorded = "2026-11-01"): RouteEntry =>
  route === undefined ? { rung, recorded, source_id } : { rung, recorded, source_id, route };

const refile = (finding_id: string, path_: string, after: string, date = "2026-11-02"): FilingCorrection => ({
  id: "C-0001", date, finding_id, type: "clarification", path: path_, after: { en: after },
});

// ── legacyRoute(): the table, row by row ─────────────────────────────────────────────────────────

describe("legacyRoute: the first matching row of SPEC §4.4's table wins", () => {
  const f = (kind: SourceKind, url?: string, over?: Parameters<typeof finding>[1]) => finding([src("s1", kind, url)], over);
  const read = (e: RouteEntry, fnd: RouteFinding, corrections: FilingCorrection[] = []) => legacyRoute(e, fnd, corrections, CHECKERS);

  it("row 1: claimed and preprint have no route, whatever they cite", () => {
    for (const kind of ["statement", "lab_post", "preprint", "paper", "proof"] as const) {
      expect(read(entry("claimed", "s1"), f(kind)), `claimed ${kind}`).toBeNull();
      expect(read(entry("preprint", "s1"), f(kind)), `preprint ${kind}`).toBeNull();
    }
  });

  it("row 2: Checked by a paper is peer_review", () => {
    expect(read(entry("checked", "s1"), f("paper"))).toBe("peer_review");
  });

  it("row 2 comes before row 6: a setback Checked by a paper is peer_review, not record", () => {
    expect(read(entry("checked", "s1"), f("paper", undefined, { kind: "setback" }))).toBe("peer_review");
  });

  it("row 3: Checked by a proof is machine_proof", () => {
    expect(read(entry("checked", "s1"), f("proof"))).toBe("machine_proof");
  });

  it("row 4: Checked by a checker whose entry's route is machine_proof is machine_proof", () => {
    expect(read(entry("checked", "s1"), f("checker", LEAN_REPO_FILE))).toBe("machine_proof");
    expect(read(entry("checked", "s1"), f("checker", LEAN_DOCS))).toBe("machine_proof");
  });

  it("row 5: Checked by any other checker is curator", () => {
    for (const url of [ERDOS_PROBLEM, ERDOS_WIKI, NOBEL]) expect(read(entry("checked", "s1"), f("checker", url)), url).toBe("curator");
  });

  it("row 5 holds for the Archive of Formal Proofs (SPEC section 0.4 row 869): an entry page is curator, and its development host, which no entry lists, has no route", () => {
    expect(read(entry("checked", "s1"), f("checker", AFP_ENTRY))).toBe("curator");
    expect(read(entry("checked", "s1"), f("checker", "https://www.isa-afp.org/entries/Zeta_Function.html"))).toBe("curator");
    // a page of the archive that is no entry page is listed by no entry (the development host is refused by the registries entry, which this reader, a
    // checkers.json reader alone, does not see: lib/primary.ts's checkersFor() is what keeps it out of a draft)
    expect(read(entry("checked", "s1"), f("checker", "https://isa-afp.org/authors/eberl/"))).toBeNull();
    expect(read(entry("checked", "s1"), f("checker", "https://isa-afp.org/entries"))).toBeNull();
    expect(checkerFor(AFP_DEVEL, config)).toBeNull();
  });

  it("rows 4 and 5 read the entry only after its deny_paths: a thread or pull request is no machine_proof, and no entry lists it", () => {
    expect(checkerEntryFor(MATHLIB_PULL, CHECKERS)).toBeNull();
    expect(checkerEntryFor(ERDOS_FORUM, CHECKERS)).toBeNull();
    expect(checkerEntryFor(ERDOS_ISSUE, CHECKERS)).toBeNull();
    // No entry lists the URL, so it gets neither row 4 nor row 5 (SPEC §4.12's note) and falls to row 10, null.
    for (const url of [MATHLIB_PULL, ERDOS_FORUM, ERDOS_ISSUE]) expect(read(entry("checked", "s1"), f("checker", url)), url).toBeNull();
    // A listed URL on the same host still maps: the wiki page is the curator's, a file on master is machine_proof.
    expect(read(entry("checked", "s1"), f("checker", ERDOS_WIKI))).toBe("curator");
  });

  it("row 6: Checked by a notice or a statement is record only when the finding is filed as a setback", () => {
    for (const kind of ["notice", "statement"] as const) {
      expect(read(entry("checked", "s1"), f(kind, undefined, { kind: "setback" })), `${kind} setback`).toBe("record");
      expect(read(entry("checked", "s1"), f(kind)), `${kind} result`).toBeNull();
    }
  });

  it("row 6 reads the filing on the entry's recorded date: a correction refiles the kind", () => {
    const fnd = f("notice", undefined, { kind: "result" });
    const toSetback = [refile(fnd.id, "kind", "setback", "2026-11-02")];
    expect(read(entry("checked", "s1", undefined, "2026-11-01"), fnd, toSetback)).toBeNull();
    expect(read(entry("checked", "s1", undefined, "2026-11-02"), fnd, toSetback)).toBe("record");
    const fromSetback = [refile(fnd.id, "kind", "result", "2026-11-02")];
    expect(read(entry("checked", "s1", undefined, "2026-11-02"), f("notice", undefined, { kind: "setback" }), fromSetback)).toBeNull();
  });

  it("row 7: Confirmed by a paper or statement with a trial named is trial, before row 8", () => {
    for (const kind of ["paper", "statement"] as const) {
      expect(read(entry("confirmed", "s1"), f(kind, undefined, { trial: ["NCT00000000"] })), kind).toBe("trial");
    }
  });

  it("row 8: Confirmed by a paper, statement or checker is independent_paper", () => {
    for (const kind of ["paper", "statement", "checker"] as const) {
      expect(read(entry("confirmed", "s1"), f(kind, kind === "checker" ? NOBEL : undefined)), kind).toBe("independent_paper");
    }
    // a checker is never a trial, even when the finding names one
    expect(read(entry("confirmed", "s1"), f("checker", NOBEL, { trial: ["NCT00000000"] }))).toBe("independent_paper");
  });

  it("row 9: applied, disputed and retracted have no route", () => {
    for (const rung of ["applied", "disputed", "retracted"] as const) {
      for (const kind of ["checker", "statement", "notice", "paper"] as const) {
        expect(read(entry(rung, "s1"), f(kind, kind === "checker" ? FDA : undefined)), `${rung} ${kind}`).toBeNull();
      }
    }
  });

  it("row 10: any other pair has no route (the rule reports such an entry)", () => {
    expect(read(entry("checked", "s1"), f("preprint"))).toBeNull();
    expect(read(entry("checked", "s1"), f("reaction"))).toBeNull();
    expect(read(entry("confirmed", "s1"), f("preprint"))).toBeNull();
    expect(read(entry("confirmed", "s1"), f("notice"))).toBeNull();
  });

  it("an entry that cites no source of the finding has no route", () => {
    expect(read(entry("checked", "s9"), f("paper"))).toBeNull();
  });

  it("never gives rerun, experts or two_routes, whatever kind it reads", () => {
    const seen = new Set<RungRoute | null>();
    for (const rung of ALL_RUNGS) {
      for (const kind of ["paper", "preprint", "proof", "dataset", "post", "checker", "notice", "statement", "lab_post", "reaction", "registry"] as const) {
        for (const kindOfFinding of ["result", "setback"] as const) {
          for (const trial of [[], ["NCT00000000"]]) {
            seen.add(read(entry(rung, "s1"), f(kind, kind === "checker" ? ERDOS_PROBLEM : undefined, { kind: kindOfFinding, trial })));
          }
        }
      }
    }
    expect([...seen].sort()).toEqual([null, "independent_paper", "machine_proof", "curator", "peer_review", "record", "trial"].sort());
  });
});

// ── legacyRoute() over the stored files: the tally of the spec ───────────────────────────────────

describe("legacyRoute over the stored findings, the seeds and the sample", () => {
  const readFindings = (dir: string): Finding[] =>
    fs.readdirSync(path.join(REPO, dir)).filter((n) => n.endsWith(".json")).sort()
      .map((n) => Finding.parse(JSON.parse(fs.readFileSync(path.join(REPO, dir, n), "utf8"))));

  /** `rung/route` counts over every history entry, with the setback `bio-2020-0002` counted apart. */
  function tally(findings: readonly (RouteFinding & { rung_history: readonly RouteEntry[] })[]) {
    const counts: Record<string, number> = {};
    for (const fnd of findings) {
      for (const e of fnd.rung_history) {
        const key = `${e.rung}/${legacyRoute(e, fnd, [], CHECKERS)}`;
        counts[key] = (counts[key] ?? 0) + 1;
      }
    }
    return counts;
  }

  /**
   * The 57 seeded findings as the Ledger wrote them: a morning files its own findings after them (`recorded` from 2026-12-09), so
   * the stored folder grows and this tally reads only what the seeds wrote (their entries are recorded on 2026-11-28).
   */
  const readSeeded = (): Finding[] =>
    readFindings("content/findings")
      .map((fnd) => ({ ...fnd, rung_history: fnd.rung_history.filter((e) => e.recorded <= "2026-11-28") }))
      .filter((fnd) => fnd.rung_history.length > 0);

  it("content/findings: 122 entries, none with a stored route, by the spec's rows", () => {
    const findings = readSeeded();
    expect(findings).toHaveLength(57);
    const entries = findings.flatMap((fnd) => fnd.rung_history);
    expect(entries).toHaveLength(122);
    expect(entries.filter((e) => e.route !== undefined)).toHaveLength(0);
    const counts = tally(findings);
    expect(counts).toEqual({
      "claimed/null": 5, "preprint/null": 20, // row 1: 25
      "checked/peer_review": 41, // row 2: 41, one on the setback bio-2020-0002
      "confirmed/trial": 1, // row 7: bio-2025-0002
      "confirmed/independent_paper": 40, // row 8: 38 papers and 2 by a statement
      "applied/null": 14, "disputed/null": 1, // row 9: 15
    });
    // rows 3 to 6 and 10 are empty
    for (const route of ["machine_proof", "curator", "record"]) expect(Object.keys(counts).some((k) => k.endsWith(`/${route}`))).toBe(false);
  });

  it("content/findings: the setback bio-2020-0002 is Checked by a paper, so peer_review (row 2 before row 6)", () => {
    const setback = readFindings("content/findings").find((fnd) => fnd.id === "bio-2020-0002")!;
    expect(setback.kind).toBe("setback");
    const checked = setback.rung_history.filter((e) => e.rung === "checked");
    expect(checked).toHaveLength(1);
    expect(routeOf(checked[0]!, setback, [], CHECKERS)).toBe("peer_review");
  });

  it("content/findings: the two statement-confirmed entries read independent_paper and bio-2025-0002 reads trial", () => {
    const findings = readFindings("content/findings");
    const confirmed = (id: string) => {
      const fnd = findings.find((x) => x.id === id)!;
      return routeOf(fnd.rung_history.find((e) => e.rung === "confirmed")!, fnd, [], CHECKERS);
    };
    expect(confirmed("math-2025-0001")).toBe("independent_paper");
    expect(confirmed("phys-2023-0006")).toBe("independent_paper");
    expect(confirmed("bio-2025-0002")).toBe("trial");
  });

  it("seed/ledger: the 57 seeds give the same tally (their entries are written from them, so routeOf reads each as legacyRoute)", () => {
    const seeds = fs.readdirSync(path.join(REPO, "seed/ledger")).filter((n) => n.endsWith(".json")).sort().map((n) => {
      const seed = JSON.parse(fs.readFileSync(path.join(REPO, "seed/ledger", n), "utf8")) as RouteFinding & {
        rung_history: { rung: Rung; date: string; source_id: string }[]; seeded: string;
      };
      // a seed has no id and no `recorded`: the script gives the id and writes `recorded` from `seeded` (SPEC §8.13)
      return { ...seed, id: `seed-${n}`, rung_history: seed.rung_history.map((e) => ({ ...e, recorded: seed.seeded })) };
    });
    expect(seeds).toHaveLength(57);
    expect(tally(seeds)).toEqual(tally(readSeeded()));
  });

  it("the sample: the spec's counts hold for the world's 15 findings, and the four sample-only findings of R1 hold the new routes", () => {
    const sampleOnly = ["math-2026-0132", "phys-2026-0135", "earth-2026-0136", "chem-2026-0137"];
    const all = readFindings("fixtures/site-content/findings");
    // R2's sample adds its own findings (SPEC §7, fixtures/src/site-r2-data.ts): they are left out of the world's tally here.
    const r2 = R2_FINDINGS.map((x) => x.id);
    const findings = all.filter((x) => !sampleOnly.includes(x.id) && !r2.includes(x.id));
    expect(findings).toHaveLength(15);
    const counts = tally(findings);
    // row 1: 6, row 2: 7, row 6: 2, row 7: 2, row 8: 1, row 9: 3
    expect(counts["claimed/null"]! + counts["preprint/null"]!).toBe(6);
    expect(counts["checked/peer_review"]).toBe(7);
    expect(counts["checked/record"]).toBe(2);
    expect(counts["confirmed/trial"]).toBe(2);
    expect(counts["confirmed/independent_paper"]).toBe(1);
    expect(counts["applied/null"]! + counts["disputed/null"]! + counts["retracted/null"]!).toBe(3);
    // The new routes appear in the sample only through the four findings that carry a stored `route`.
    const stored = all.flatMap((x) => x.rung_history.filter((e) => e.route !== undefined && e.route !== null).map((e) => [x.id, e.route] as const));
    const newRoutes = stored.filter(([, route]) => ["machine_proof", "experts", "rerun", "two_routes"].includes(route as string));
    expect(newRoutes.map(([id, route]) => `${id} ${route}`).sort()).toEqual([
      "earth-2026-0136 rerun", "math-2026-0132 machine_proof", "math-2026-0132 two_routes", "phys-2026-0135 experts",
    ]);
  });

  it("every stored route that a present key holds is one routeOf returns unchanged", () => {
    for (const fnd of readFindings("fixtures/site-content/findings")) {
      for (const e of fnd.rung_history) {
        if (e.route !== undefined) expect(routeOf(e, fnd, [], CHECKERS)).toBe(e.route);
      }
    }
  });
});

// ── routeOf() ────────────────────────────────────────────────────────────────────────────────────

describe("routeOf", () => {
  const fnd = finding([src("s1", "paper")]);
  const read = (e: RouteEntry) => routeOf(e, fnd, [], CHECKERS);

  it("returns the stored route when the entry has the key, even when the mapping would say otherwise", () => {
    expect(read(entry("checked", "s1", "rerun"))).toBe("rerun");
    expect(read(entry("checked", "s1", "experts"))).toBe("experts");
    expect(read(entry("confirmed", "s1", "two_routes"))).toBe("two_routes");
    expect(read(entry("checked", "s1", "machine_proof"))).toBe("machine_proof");
  });

  it("returns a stored null as null: the key is there, so the mapping is not consulted", () => {
    expect(read(entry("checked", "s1", null))).toBeNull();
    expect(read(entry("confirmed", "s1", null))).toBeNull();
  });

  it("reads the mapping for an entry without the key", () => {
    expect(read(entry("checked", "s1"))).toBe("peer_review");
    expect(read(entry("confirmed", "s1"))).toBe("independent_paper");
    expect(read(entry("claimed", "s1"))).toBeNull();
  });

  it("reads an entry parsed by the stored schema: an absent route stays absent, a written one is read", () => {
    const base = { rung: "checked", date: "2026-05-01", recorded: "2026-05-04", source_id: "s1", by: "agent", note: null };
    const absent = Finding.shape.rung_history.element.parse(base);
    expect(absent.route).toBeUndefined();
    expect(read(absent)).toBe("peer_review");
    const written = Finding.shape.rung_history.element.parse({ ...base, route: "rerun", checks: [] });
    expect(read(written)).toBe("rerun");
  });
});

// ── checkerEntryFor() against lib/primary.ts ─────────────────────────────────────────────────────

describe("checkerEntryFor", () => {
  it("finds the entry a URL belongs to, in file order, and none for a URL no entry lists", () => {
    const id = (url: string) => checkerEntryFor(url, CHECKERS)?.id ?? null;
    expect(id(ERDOS_PROBLEM)).toBe("erdosproblems");
    expect(id(ERDOS_WIKI)).toBe("erdosproblems-data");
    expect(id(LEAN_REPO_FILE)).toBe("lean-mathlib-repo");
    expect(id(LEAN_DOCS)).toBe("lean-mathlib-docs");
    expect(id(NOBEL)).toBe("nobel-prize");
    expect(id(FDA)).toBe("fda");
    expect(id(AFP_ENTRY)).toBe("isa-afp");
    expect(id("https://example.org/anything")).toBeNull();
  });

  it("applies deny_paths after the entry's own prefix, and also as a whole path", () => {
    expect(checkerEntryFor(ERDOS_FORUM, CHECKERS)).toBeNull();
    for (const bad of ["issues/1", "pull/2", "discussions/3", "compare/a...b", "tree/main", "commit/abc"]) {
      expect(checkerEntryFor(`https://github.com/teorth/erdosproblems/${bad}`, CHECKERS), bad).toBeNull();
    }
    for (const bad of ["issues/1", "pull/2", "discussions/3", "compare/a...b"]) {
      expect(checkerEntryFor(`https://github.com/leanprover-community/mathlib4/${bad}`, CHECKERS), bad).toBeNull();
    }
    expect(checkerEntryFor("https://github.com/leanprover-community/mathlib4/tree/master/Mathlib", CHECKERS)?.id).toBe("lean-mathlib-repo");
    expect(checkerEntryFor(ERDOS_WIKI, CHECKERS)?.id).toBe("erdosproblems-data");
  });

  it("lists only an https URL with no user info and no port", () => {
    expect(checkerEntryFor("http://www.erdosproblems.com/728", CHECKERS)).toBeNull();
    expect(checkerEntryFor("https://user@www.erdosproblems.com/728", CHECKERS)).toBeNull();
    expect(checkerEntryFor("https://www.erdosproblems.com:8443/728", CHECKERS)).toBeNull();
    expect(checkerEntryFor("not a url", CHECKERS)).toBeNull();
    expect(checkerEntryFor("https://WWW.ErdosProblems.com./728", CHECKERS)?.id).toBe("erdosproblems");
  });

  it("agrees with checkerFor() of lib/primary.ts on every checker URL of the stored findings and the sample, and on the cases above", () => {
    const urls = new Set([ERDOS_PROBLEM, ERDOS_FORUM, ERDOS_WIKI, ERDOS_ISSUE, LEAN_REPO_FILE, LEAN_DOCS, MATHLIB_PULL, NOBEL, FDA, AFP_ENTRY]);
    for (const dir of ["content/findings", "fixtures/site-content/findings"]) {
      for (const n of fs.readdirSync(path.join(REPO, dir))) {
        const fnd = Finding.parse(JSON.parse(fs.readFileSync(path.join(REPO, dir, n), "utf8")));
        for (const s of fnd.sources) if (s.kind === "checker") urls.add(s.url);
      }
    }
    expect(urls.size).toBeGreaterThan(9);
    for (const url of urls) expect(checkerEntryFor(url, CHECKERS)?.id ?? null, url).toBe(checkerFor(url, config)?.id ?? null);
  });

  it("differs from checkerFor() in one known way: an address a registries entry refuses by `deny_hosts` is still listed by the checker entries alone (SPEC section 0.4 row 869)", () => {
    // checkerEntryFor() reads the entries and no URL test, so a metrics run needs no other config; checkerFor() asks the URL test first. The Archive of Formal
    // Proofs' development host is refused there by its registries entry (a checkers.json entry has no deny_hosts), and docs.github.com, which github's entry
    // denies, sits under the host of two checker entries, whose paths no real documentation page has. No new source can cite either address (PRIMARY_ONLY
    // refuses them), so only a stored rung entry that already cites one could read a route here, and none does.
    for (const url of [AFP_DEVEL, "https://docs.github.com/teorth/erdosproblems/x"]) {
      expect(checkerEntryFor(url, CHECKERS), url).not.toBeNull();
      expect(checkerFor(url, config), url).toBeNull();
    }
    expect(checkerEntryFor(AFP_DEVEL, CHECKERS)?.id).toBe("isa-afp");
  });
});

// ── changeEntry() ────────────────────────────────────────────────────────────────────────────────

describe("changeEntry", () => {
  const e = (rung: Rung, date: string) => ({ rung, date });

  it("is the newest entry that holds the finding's rung", () => {
    const history = [e("preprint", "2026-01-01"), e("checked", "2026-02-01"), e("disputed", "2026-03-01"), e("checked", "2026-04-01")];
    expect(changeEntry({ rung: "checked", rung_history: history })).toBe(history[3]);
  });

  it("is the first of two equal rungs only when no later one holds the rung", () => {
    const history = [e("preprint", "2026-01-01"), e("checked", "2026-02-01"), e("applied", "2026-03-01")];
    expect(changeEntry({ rung: "checked", rung_history: history })).toBe(history[1]);
    expect(changeEntry({ rung: "applied", rung_history: history })).toBe(history[2]);
  });

  it("is the last entry when none holds the rung (a valid finding never has this)", () => {
    const history = [e("preprint", "2026-01-01"), e("checked", "2026-02-01")];
    expect(changeEntry({ rung: "retracted", rung_history: history })).toBe(history[1]);
  });

  it("keeps the type of the entries it is given", () => {
    const history = [{ rung: "checked" as const, route: "rerun" as RungRoute | null }];
    expect(changeEntry({ rung: "checked", rung_history: history }).route).toBe("rerun");
  });

  it("agrees with every stored finding's own rung entry", () => {
    for (const n of fs.readdirSync(path.join(REPO, "content/findings"))) {
      const fnd = Finding.parse(JSON.parse(fs.readFileSync(path.join(REPO, "content/findings", n), "utf8")));
      expect(changeEntry(fnd).rung, fnd.id).toBe(fnd.rung);
    }
  });
});

// ── independentAffiliations() ────────────────────────────────────────────────────────────────────

describe("independentAffiliations", () => {
  const react = (who: string, affiliation: string) => ({ who, affiliation });

  it("counts the different affiliations, each once", () => {
    expect(independentAffiliations([], [react("A", "Lab One"), react("B", "Lab Two"), react("C", "Lab One")])).toBe(2);
    expect(independentAffiliations([], [])).toBe(0);
  });

  it("compares names whole, in compatibility form, in lower case and with spaces collapsed", () => {
    expect(independentAffiliations([], [react("A", "Lab  One"), react("B", "lab one"), react("C", "LAB\tONE")])).toBe(1);
    expect(independentAffiliations([], [react("A", "Ｌab One"), react("B", "Lab One")])).toBe(1);
    expect(nameKey("  Lab   One ")).toBe("lab one");
  });

  it("leaves out a reaction whose who or affiliation is a name of the team", () => {
    const team = ["Sample Lab", "A. Researcher"];
    expect(independentAffiliations(team, [react("A. Researcher", "Elsewhere"), react("B", "Sample Lab"), react("C", "Other")])).toBe(1);
    expect(independentAffiliations(team, [react("a.  researcher", "Elsewhere")])).toBe(0);
  });

  it("counts a reaction whose affiliation a removal rewrote as an affiliation of its own", () => {
    const rs = [
      { who: "A", affiliation: "[removed]", affiliationRemoved: true },
      { who: "B", affiliation: "[removed]", affiliationRemoved: true },
      { who: "C", affiliation: "Lab One" },
    ];
    expect(independentAffiliations([], rs)).toBe(3);
  });

  it("does not match a reaction's who against the team once a removal rewrote it", () => {
    const rs = [{ who: "[removed]", affiliation: "Elsewhere", whoRemoved: true }];
    expect(independentAffiliations(["[removed]"], rs)).toBe(1);
    expect(independentAffiliations(["[removed]"], [{ who: "[removed]", affiliation: "Elsewhere" }])).toBe(0);
  });
});

// ── hasOldRoute() and meetsOldLandmarkBar() ──────────────────────────────────────────────────────

describe("V04_CHECKER_IDS", () => {
  it("is the 18 checkers of v0.4, in the spec's order, all still in checkers.json", () => {
    expect(V04_CHECKER_IDS).toEqual([
      "erdosproblems", "erdosproblems-data", "lean-mathlib-repo", "lean-mathlib-docs", "nobel-prize", "breakthrough-prize", "fields-medal",
      "abel-prize", "wolf-prize", "kavli-prize", "lasker-awards", "vesuvius-challenge", "casp", "fda", "ema", "taiwan-fda", "pmda",
      "clinicaltrials-gov-results",
    ]);
    expect(new Set(V04_CHECKER_IDS).size).toBe(18);
    const ids = CHECKERS.map((c) => c.id);
    for (const id of V04_CHECKER_IDS) expect(ids, id).toContain(id);
    // the list is frozen: a checker added since (the Archive of Formal Proofs, SPEC section 0.4 row 869) is not in it, so Pace C's old bar never counts it
    expect(ids.filter((id) => !V04_CHECKER_IDS.includes(id))).toEqual(["isa-afp"]);
  });
});

describe("hasOldRoute", () => {
  const f = finding([src("s1", "paper"), src("s2", "post"), src("s3", "checker", NOBEL), src("s4", "checker", "https://example.org/new-curator")]);
  const extra: Checker = {
    id: "new-curator", name: "New Curator", hosts: ["example.org"], paths: ["/new-curator"], rungs: ["checked"], deny_paths: [], route: "curator",
  };
  const checkers = [...CHECKERS, extra];
  const old = (e: RouteEntry) => hasOldRoute(e, f, checkers);

  it("is true for an entry without a route", () => {
    expect(old(entry("checked", "s1"))).toBe(true);
    expect(old(entry("confirmed", "s1"))).toBe(true);
    expect(old(entry("applied", "s1"))).toBe(true);
  });

  it("is true for peer_review, machine_proof, record, independent_paper and trial", () => {
    for (const route of ["peer_review", "machine_proof", "record", "independent_paper", "trial"] as const) expect(old(entry("checked", "s1", route)), route).toBe(true);
  });

  it("is true for curator on a v0.4 checker and false on a checker added later or none", () => {
    expect(old(entry("checked", "s3", "curator"))).toBe(true);
    expect(old(entry("checked", "s4", "curator"))).toBe(false);
    expect(old(entry("checked", "s1", "curator"))).toBe(false);
    expect(hasOldRoute(entry("checked", "s3", "curator"), f, [])).toBe(false);
  });

  it("is false for curator on the Archive of Formal Proofs, a checker added after v0.4 (SPEC section 0.4 row 869)", () => {
    const afp = finding([src("s1", "paper"), src("s2", "checker", AFP_ENTRY)]);
    expect(hasOldRoute(entry("checked", "s2", "curator"), afp, CHECKERS)).toBe(false);
    expect(hasOldRoute(entry("checked", "s2", "curator"), afp, [...CHECKERS.filter((c) => c.id !== "isa-afp")])).toBe(false);
    // while a v0.4 curator on the same finding still is
    expect(hasOldRoute(entry("checked", "s3", "curator"), finding([...afp.sources, src("s3", "checker", NOBEL)]), CHECKERS)).toBe(true);
  });

  it("is true for an applied entry, whose route is null", () => {
    expect(old(entry("applied", "s3", null))).toBe(true);
    expect(old(entry("checked", "s1", null))).toBe(false);
  });

  it("is never true for rerun, experts or two_routes", () => {
    for (const route of ["rerun", "experts", "two_routes"] as const) expect(old(entry("checked", "s1", route)), route).toBe(false);
  });

  it("is false when the entry cites a post, whatever its route", () => {
    expect(old(entry("checked", "s2"))).toBe(false);
    expect(old(entry("checked", "s2", "peer_review"))).toBe(false);
    expect(old(entry("applied", "s2", null))).toBe(false);
  });
});

describe("meetsOldLandmarkBar", () => {
  const DATE = "2026-12-07";
  const sources: RouteSource[] = [
    src("s1", "paper"), src("s2", "preprint"), src("s3", "post"), src("s4", "post"), src("s5", "paper", "https://example.org/other"),
    src("s6", "checker", NOBEL), src("s7", "checker", "https://example.org/new-curator"), src("s8", "proof"),
  ];
  const newCurator: Checker = {
    id: "new-curator", name: "New Curator", hosts: ["example.org"], paths: ["/new-curator"], rungs: ["checked"], deny_paths: [], route: "curator",
  };
  const checkers = [...CHECKERS, newCurator];
  const react = (source_id: string, who: string, affiliation: string) => ({ source_id, who, affiliation });
  const landmark = (
    rung_history: OldBarFinding["rung_history"], reactions: OldBarFinding["reactions"] = [],
  ): OldBarFinding => ({
    ...finding(sources, { kind: "result" }), rung_history, who: [{ name: "Sample Lab" }], reactions,
  });
  const meets = (fnd: OldBarFinding, date = DATE) => meetsOldLandmarkBar(fnd, [], date, checkers);
  const e = (rung: Rung, source_id: string, route?: RungRoute | null, recorded = "2026-11-01"): OldBarFinding["rung_history"][number] =>
    entry(rung, source_id, route, recorded);

  it("keeps a Checked Landmark with no reactions (today's case)", () => {
    expect(meets(landmark([e("preprint", "s2"), e("checked", "s1")]))).toBe(true);
    expect(meets(landmark([e("preprint", "s2"), e("checked", "s1", "peer_review")]))).toBe(true);
  });

  it("keeps a Landmark whose entries have no route (every stored one)", () => {
    expect(meets(landmark([e("checked", "s1"), e("confirmed", "s5")], [react("s1", "A", "Lab One"), react("s5", "B", "Lab Two")]))).toBe(true);
    expect(meets(landmark([e("applied", "s6")]))).toBe(true);
  });

  it("(a) drops a Landmark Checked only by experts, even with two outside reactions", () => {
    const fnd = landmark([e("checked", "s3", "experts")], [react("s3", "A", "Lab One"), react("s4", "B", "Lab Two")]);
    expect(meets(fnd)).toBe(false);
  });

  it("(a) drops one Checked only by rerun, or only by a curator outside V04_CHECKER_IDS", () => {
    expect(meets(landmark([e("checked", "s5", "rerun")]))).toBe(false);
    expect(meets(landmark([e("checked", "s7", "curator")]))).toBe(false);
    expect(meets(landmark([e("checked", "s6", "curator")]))).toBe(true);
  });

  it("(a) keeps one Checked by peer_review and then Confirmed by two_routes", () => {
    const fnd = landmark([e("checked", "s1", "peer_review", "2026-10-01"), e("confirmed", "s8", "two_routes", "2026-11-01")]);
    expect(meets(fnd)).toBe(true);
  });

  it("(a) reads only entries recorded on or before the date", () => {
    const fnd = landmark([e("checked", "s1", "peer_review", "2026-12-05"), e("confirmed", "s5", "independent_paper", "2026-12-09")]);
    expect(meets(fnd, "2026-12-04")).toBe(false);
    expect(meets(fnd, "2026-12-05")).toBe(true);
    expect(meets(fnd, "2026-12-08")).toBe(true);
    // the old route only after the date: the experts entry before it does not count
    const late = landmark([e("checked", "s3", "experts", "2026-12-01"), e("confirmed", "s5", "independent_paper", "2026-12-09")]);
    expect(meets(late, "2026-12-08")).toBe(false);
    expect(meets(late, "2026-12-09")).toBe(true);
  });

  it("(b) drops a Landmark whose two reactions include a post and that has no confirmed entry", () => {
    const fnd = landmark([e("checked", "s1", "peer_review")], [react("s3", "A", "Lab One"), react("s1", "B", "Lab Two")]);
    expect(meets(fnd)).toBe(false);
  });

  it("(b) keeps it when the reactions that cite no post come from two outside affiliations", () => {
    const fnd = landmark([e("checked", "s1", "peer_review")], [react("s3", "A", "Lab One"), react("s1", "B", "Lab Two"), react("s5", "C", "Lab Three")]);
    expect(meets(fnd)).toBe(true);
  });

  it("(b) does not count a reaction by the team or in its lab as an outside affiliation", () => {
    const fnd = landmark(
      [e("checked", "s1", "peer_review")],
      [react("s3", "A", "Lab One"), react("s1", "B", "Sample Lab"), react("s5", "C", "Lab Three")],
    );
    expect(meets(fnd)).toBe(false);
  });

  it("(b) keeps a Landmark with a confirmed or applied entry on an old route, whatever its reactions", () => {
    const confirmed = landmark([e("checked", "s1", "peer_review"), e("confirmed", "s5", "independent_paper")], [react("s3", "A", "Lab One"), react("s4", "B", "Lab Two")]);
    expect(meets(confirmed)).toBe(true);
    const applied = landmark([e("checked", "s1", "peer_review"), e("applied", "s6", null)], [react("s3", "A", "Lab One")]);
    expect(meets(applied)).toBe(true);
  });

  it("(b) does not keep a Landmark on a confirmed entry that is two_routes, when its reactions need posts", () => {
    const fnd = landmark([e("checked", "s1", "peer_review"), e("confirmed", "s8", "two_routes")], [react("s3", "A", "Lab One"), react("s4", "B", "Lab Two")]);
    expect(meets(fnd)).toBe(false);
  });

  it("(b) reads a reaction by the kind of its source, never its host: a paper reaction counts toward the old bar (soc-2021-0006's shape)", () => {
    const fnd = landmark(
      [e("checked", "s1", undefined, "2026-10-01"), e("disputed", "s1", null, "2026-11-01")],
      [react("s1", "A", "Lab One"), react("s5", "B", "Lab Two")],
    );
    expect(meets(fnd)).toBe(true);
  });

  it("does not read the corrections it is given: the finding is already filed", () => {
    const fnd = landmark([e("checked", "s1", "peer_review")]);
    expect(meetsOldLandmarkBar(fnd, [refile(fnd.id, "kind", "setback")], DATE, checkers)).toBe(true);
  });

  it("with no checkers it finds none, so a curator entry is not old", () => {
    const fnd = landmark([e("checked", "s6", "curator")]);
    expect(meetsOldLandmarkBar(fnd, [], DATE)).toBe(false);
    expect(meetsOldLandmarkBar(fnd, [], DATE, checkers)).toBe(true);
  });

  it("keeps every stored Landmark that is counted: the stored counted Landmarks all meet it", () => {
    const asOf = "2026-12-07";
    let checked = 0;
    for (const n of fs.readdirSync(path.join(REPO, "content/findings"))) {
      const fnd = Finding.parse(JSON.parse(fs.readFileSync(path.join(REPO, "content/findings", n), "utf8")));
      if (fnd.significance !== "landmark" || fnd.kind === "setback") continue;
      if (!isCountedRung(fnd.rung)) continue;
      // The bar reads only entries recorded on or before the date, so a Landmark whose counted entries were all recorded later (a history batch
      // pushed after this date) is not yet in C at all, and is no case for "kept".
      if (!fnd.rung_history.some((x) => x.recorded <= asOf && isCountedRung(x.rung))) continue;
      checked += 1;
      expect(meetsOldLandmarkBar(fnd, [], asOf, CHECKERS), fnd.id).toBe(true);
    }
    expect(checked).toBeGreaterThan(40);
  });
});
