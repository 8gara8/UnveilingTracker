// The shared selectors of the site (SPEC §6 "Content loading", "Route table"; §7 "FindingPage", "BriefView"): lib/site-data.ts and the
// pure selectors of components/finding/props.ts, each tried on the sample, on the empty folder and on a literal or a copy for a state
// the sample lacks (a correction at a free-text path, a correction that removed text or a figure, one that refiles a finding, a data-only
// newest edition). Vitest in the node environment; no network, no clock, no file written but the temporary copies of the helper; the
// sample and the empty folder are read, never edited.
//
// New for this project (Cyber's tests/site.test.tsx has no counterpart: its pages read the content folder directly).

import { describe, expect, it } from "vitest";
import { figureAllowed, findingViewFor, removedPathsByFinding, removedPathsForFinding, removedPathsOf, termRefs } from "@/components/finding/props";
import { fellCases } from "@/components/pages/fell-data";
import { changeEntry } from "@/lib/rungs";
import { loadContent, newestDate, weekdayBriefs, type Content } from "@/lib/content";
import type { Brief } from "@/lib/schema/brief";
import { feedXml } from "@/components/pages/feed";
import { archiveRows } from "@/components/pages/archive-text";
import { briefPropsFor } from "@/components/brief/props";
import type { Correction } from "@/lib/schema/misc";
import {
  FACETS, briefByDate, claimedMaker, compareNewestFirst, correctionText, correctionsForEdition, correctionsNewestFirst, correctionsForFinding, correctionsForTerm, editionsOfFinding,
  facetLabel, facetValueOf, filedFindingById, filedFindingsNewestFirst, findingFiledOn, findingYear, findingsForFacet, indexBy, isFacet,
  isIdPath, isNewestEdition, ledgerFacetParams, ledgerFacetValues, neighbours, newestBrief, newestWeekdayDate, relatedFindings, reportsForFinding, termById,
  termName, termsOfFinding,
} from "@/lib/site-data";
import {
  AI_ROLES, AI_ROLE_INFO, ALL_RUNGS, FIELDS, FIELD_INFO, ID_PATHS, REMOVED_BEFORE, REMOVED_TEXT, RUNG_INFO, SIGNIFICANCE, SIGNIFICANCE_INFO,
} from "@/lib/vocab";
import { EMPTY_CONTENT_DIR, SITE_CONTENT_DIR, clone, copyContentDataOnlyNewest } from "@/tests/helpers/site-render";

const quiet = { fresh: true, log: () => {} } as const;
const SAMPLE = loadContent(SITE_CONTENT_DIR, quiet);
const EMPTY = loadContent(EMPTY_CONTENT_DIR, quiet);

/** A correction built from the sample's first one, with the fields a case changes. */
function correction(change: Partial<Correction>): Correction {
  return { ...clone(SAMPLE.corrections[0]!), ...change };
}

describe("isIdPath() and correctionText() (SPEC §4.10, §7 FindingPage and BriefView banners)", () => {
  it("isIdPath() is true for the five vocabulary paths and for nothing else, inherited object keys included", () => {
    expect(Object.keys(ID_PATHS).sort()).toEqual(["ai.confidence", "ai.role", "field", "kind", "significance"]);
    for (const path of Object.keys(ID_PATHS)) expect(isIdPath(path), path).toBe(true);
    for (const path of ["explainer.background", "explainer.how_sure", "figure.image_url", "lead.1.text", "rung", "subfield", "", "constructor", "toString", "__proto__", "hasOwnProperty"]) {
      expect(isIdPath(path), path).toBe(false);
    }
  });

  it("prints a vocabulary id as its label in either language, never the id", () => {
    const role = correction({ path: "ai.role", before: { en: "ai_ran", zh: null }, after: { en: "ai_solved", zh: null } });
    expect(correctionText(role, "after", "en")).toBe("AI-solved");
    expect(correctionText(role, "before", "en")).toBe(AI_ROLE_INFO.ai_ran.en);
    expect(correctionText(role, "after", "zh")).toBe(AI_ROLE_INFO.ai_solved.zh);
    const significance = correction({ path: "significance", before: { en: "notable", zh: null }, after: { en: "major", zh: null } });
    expect(correctionText(significance, "after", "en")).toBe(SIGNIFICANCE_INFO.major.en);
    const field = correction({ path: "field", before: { en: "physics", zh: null }, after: { en: "chemistry", zh: null } });
    expect(correctionText(field, "after", "en")).toBe(FIELD_INFO.chemistry.en);
  });

  it("prints the stored text at a free-text path, as the sample's own corrections have it, and never throws", () => {
    expect(SAMPLE.corrections.map((c) => c.path)).toEqual(["explainer.background", "explainer.how_sure"]);
    for (const c of SAMPLE.corrections) {
      for (const side of ["before", "after"] as const) {
        expect(correctionText(c, side, "en"), `${c.id} ${side}`).toBe(c[side].en);
        expect(correctionText(c, side, "zh"), `${c.id} ${side} zh`).toBe(c[side].zh);
      }
    }
  });

  it("prints a stored zh of null as the English text", () => {
    const free = correction({ path: "explainer.found", before: { en: "Old text.", zh: null }, after: { en: "New text.", zh: null } });
    expect(correctionText(free, "before", "zh")).toBe("Old text.");
    expect(correctionText(free, "after", "zh")).toBe("New text.");
    expect(correctionText(free, "after", "en")).toBe("New text.");
    const id = correction({ path: "ai.role", before: { en: "none", zh: null }, after: { en: "ai_tool", zh: null } });
    expect(correctionText(id, "after", "zh")).toBe(AI_ROLE_INFO.ai_tool.zh);
  });

  it("prints a removed correction's stored words at a free-text path and at a vocabulary path", () => {
    const removed = correction({ type: "removed", path: "explainer.matters", before: REMOVED_BEFORE, after: REMOVED_TEXT });
    expect(correctionText(removed, "before", "en")).toBe(REMOVED_BEFORE.en);
    expect(correctionText(removed, "after", "en")).toBe(REMOVED_TEXT.en);
    expect(correctionText(removed, "before", "zh")).toBe(REMOVED_BEFORE.zh);
    expect(correctionText(removed, "after", "zh")).toBe(REMOVED_TEXT.zh);
    // A removed correction at an id path holds no id on either side: the stored words print, not a label and not an error.
    const removedId = correction({ type: "removed", path: "kind", before: REMOVED_BEFORE, after: REMOVED_TEXT });
    expect(correctionText(removedId, "before", "en")).toBe(REMOVED_BEFORE.en);
    expect(correctionText(removedId, "after", "en")).toBe(REMOVED_TEXT.en);
  });

  it("prints a value that is no id of an id path as stored", () => {
    const odd = correction({ path: "ai.role", before: { en: "not_a_role", zh: null }, after: { en: "ai_tool", zh: null } });
    expect(correctionText(odd, "before", "en")).toBe("not_a_role");
  });
});

describe("Corrections and reports of a finding, an edition and a term (lib/site-data.ts)", () => {
  it("correctionsForFinding() lists a finding's corrections and none for another or an unknown id", () => {
    expect(correctionsForFinding(SAMPLE, "math-2026-0140").map((c) => c.id)).toEqual(["C-0001"]);
    expect(correctionsForFinding(SAMPLE, "earth-2026-0141").map((c) => c.id)).toEqual(["C-0002"]);
    expect(correctionsForFinding(SAMPLE, "bio-2026-0143")).toEqual([]);
    expect(correctionsForFinding(SAMPLE, "no-such-id")).toEqual([]);
    expect(correctionsForFinding(EMPTY, "math-2026-0140")).toEqual([]);
  });

  it("sorts newest first by date, then id, without changing the loaded list", () => {
    const mk = (id: string, date: string) => correction({ id, date, finding_id: "math-2026-0140" });
    const content = { corrections: [mk("C-0003", "2026-10-14"), mk("C-0005", "2026-10-16"), mk("C-0004", "2026-10-14")] };
    const before = clone(content);
    expect(correctionsForFinding(content, "math-2026-0140").map((c) => c.id)).toEqual(["C-0005", "C-0004", "C-0003"]);
    expect(content).toEqual(before);
  });

  it("correctionsForEdition() and correctionsForTerm() take only the corrections that target their own edition or term", () => {
    const edition = correction({ id: "C-0010", date: "2026-10-15", finding_id: null, edition_date: "2026-10-13", term_id: null });
    const other = correction({ id: "C-0011", date: "2026-10-16", finding_id: null, edition_date: "2026-10-14", term_id: null });
    const term = correction({ id: "C-0012", date: "2026-10-17", finding_id: null, edition_date: null, term_id: "ut-sample-term" });
    const content = { corrections: [...SAMPLE.corrections, edition, other, term] };
    expect(correctionsForEdition(content, "2026-10-13").map((c) => c.id)).toEqual(["C-0010"]);
    expect(correctionsForEdition(content, "2026-10-14").map((c) => c.id)).toEqual(["C-0011"]);
    expect(correctionsForEdition(content, "2026-10-12")).toEqual([]);
    expect(correctionsForEdition(SAMPLE, "2026-10-13")).toEqual([]);
    expect(correctionsForTerm(content, "ut-sample-term").map((c) => c.id)).toEqual(["C-0012"]);
    expect(correctionsForTerm(content, "other-term")).toEqual([]);
    expect(correctionsForEdition(EMPTY, "2026-10-13")).toEqual([]);
    expect(correctionsForTerm(EMPTY, "ut-sample-term")).toEqual([]);
  });

  it("correctionsNewestFirst() sorts by date and then by id, both newest first, and never changes the list it is given", () => {
    const mk = (id: string, date: string) => correction({ id, date });
    const list = [mk("C-0003", "2026-10-14"), mk("C-0005", "2026-10-16"), mk("C-0004", "2026-10-14"), mk("C-0001", "2026-10-17")];
    const before = clone(list);
    expect(correctionsNewestFirst(list).map((c) => c.id)).toEqual(["C-0001", "C-0005", "C-0004", "C-0003"]);
    expect(list).toEqual(before);
    expect(correctionsNewestFirst([])).toEqual([]);
    expect(correctionsNewestFirst(SAMPLE.corrections).map((c) => c.id)).toEqual(["C-0002", "C-0001"]);
  });

  it("termName() gives a term's English form and no Chinese one in P4, so no page reads a stored `zh`", () => {
    expect(SAMPLE.terms.length).toBeGreaterThan(0);
    for (const term of SAMPLE.terms) expect(termName(term)).toEqual({ en: term.en.term, zh: null });
    expect(termRefs(SAMPLE.terms).map((r) => r.term)).toEqual(SAMPLE.terms.map((t) => termName(t)));
  });

  it("removedPathsByFinding() groups the removed paths of each finding, leaves out every other type and a correction of no finding, and gives a finding with none no entry", () => {
    const removed = (finding_id: string | null, path: string) => ({ type: "removed" as const, path, finding_id });
    const list = [
      removed("math-2026-0140", "title"), { type: "correction" as const, path: "rung", finding_id: "math-2026-0140" }, removed("bio-2026-0143", "figure.credit"),
      removed("math-2026-0140", "explainer.found"), removed(null, "definition"), { type: "clarification" as const, path: "title", finding_id: "soc-2026-0144" },
    ];
    const byFinding = removedPathsByFinding(list);
    expect([...byFinding]).toEqual([["math-2026-0140", ["title", "explainer.found"]], ["bio-2026-0143", ["figure.credit"]], ["soc-2026-0144", []]]);
    expect(byFinding.has("phys-2026-0147")).toBe(false);
    expect(removedPathsByFinding([]).size).toBe(0);
  });

  it("removedPathsForFinding() reads the removed corrections of one finding and no other's", () => {
    const content = { corrections: [...SAMPLE.corrections, correction({ id: "C-0020", finding_id: "bio-2026-0143", type: "removed", path: "title" }), correction({ id: "C-0021", finding_id: "bio-2026-0149", type: "removed", path: "figure.credit" })] };
    expect(removedPathsForFinding(content, "bio-2026-0143")).toEqual(["title"]);
    expect(removedPathsForFinding(content, "bio-2026-0149")).toEqual(["figure.credit"]);
    expect(removedPathsForFinding(content, "math-2026-0140")).toEqual([]);
    expect(removedPathsForFinding(SAMPLE, "bio-2026-0143")).toEqual([]);
    expect(removedPathsForFinding(EMPTY, "bio-2026-0143")).toEqual([]);
  });

  it("findingViewFor() names a related finding by its title, and by REMOVED_TEXT once a removed correction names that title", () => {
    const plain = findingViewFor(SAMPLE, "bio-2026-0149")!;
    expect(plain.related).toEqual([{ id: "bio-2026-0143", title: SAMPLE.findings.find((f) => f.id === "bio-2026-0143")!.title }]);
    const content = { ...SAMPLE, corrections: [...SAMPLE.corrections, correction({ id: "C-0020", finding_id: "bio-2026-0143", type: "removed", path: "title" })] };
    const view = findingViewFor(content, "bio-2026-0149")!;
    expect(view.related).toEqual([{ id: "bio-2026-0143", title: { en: REMOVED_TEXT.en, zh: REMOVED_TEXT.zh } }]);
    // A removed correction on another path or another finding leaves the title as published.
    const other = { ...SAMPLE, corrections: [...SAMPLE.corrections, correction({ id: "C-0020", finding_id: "bio-2026-0143", type: "removed", path: "figure.credit" }), correction({ id: "C-0021", finding_id: "bio-2026-0149", type: "removed", path: "title" })] };
    expect(findingViewFor(other, "bio-2026-0149")!.related).toEqual(plain.related);
  });

  it("reportsForFinding() lists a finding's reader reports in the file's order", () => {
    const ids = SAMPLE.reports.map((r) => `${r.finding_id}:${r.id}`);
    expect(ids.length).toBeGreaterThan(0);
    for (const finding of new Set(SAMPLE.reports.map((r) => r.finding_id))) {
      expect(reportsForFinding(SAMPLE, finding).map((r) => `${r.finding_id}:${r.id}`)).toEqual(ids.filter((x) => x.startsWith(`${finding}:`)));
    }
    expect(reportsForFinding(SAMPLE, "no-such-id")).toEqual([]);
    expect(reportsForFinding(EMPTY, "math-2026-0140")).toEqual([]);
  });
});

describe("Editions (lib/site-data.ts)", () => {
  const dates = SAMPLE.briefs.map((b) => b.date);

  it("newestBrief() and isNewestEdition() name the last loaded brief; the empty folder has none", () => {
    expect(newestBrief(SAMPLE)!.date).toBe(dates.at(-1));
    expect(newestDate(SAMPLE)).toBe(dates.at(-1));
    expect(isNewestEdition(SAMPLE, dates.at(-1)!)).toBe(true);
    expect(isNewestEdition(SAMPLE, dates[0]!)).toBe(false);
    expect(newestBrief(EMPTY)).toBeNull();
    expect(isNewestEdition(EMPTY, dates[0]!)).toBe(false);
  });

  it("neighbours() gives the edition before and after, null at either end and for a date that is not loaded", () => {
    expect(neighbours(SAMPLE, dates[0]!)).toEqual({ prev: null, next: dates[1] });
    expect(neighbours(SAMPLE, dates[3]!)).toEqual({ prev: dates[2], next: dates[4] });
    expect(neighbours(SAMPLE, dates.at(-1)!)).toEqual({ prev: dates.at(-2), next: null });
    expect(neighbours(SAMPLE, "2026-10-01")).toEqual({ prev: null, next: null });
    expect(neighbours(EMPTY, "2026-10-12")).toEqual({ prev: null, next: null });
  });

  it("neighbours() gives each edition in the middle of the list both of its neighbours, the second one included", () => {
    for (let i = 1; i < dates.length - 1; i++) expect(neighbours(SAMPLE, dates[i]!), dates[i]).toEqual({ prev: dates[i - 1], next: dates[i + 1] });
  });

  it("the newest edition is the newest even when it is a data-only one, and still the one `findingFiledOn()` and the facets file on", () => {
    const { dir, date } = copyContentDataOnlyNewest();
    const copy = loadContent(dir, quiet);
    expect(newestBrief(copy)).toMatchObject({ date, edition: "data_only" });
    expect(isNewestEdition(copy, date)).toBe(true);
    expect(neighbours(copy, date).next).toBeNull();
  });
});

describe("Findings as the newest edition files them (lib/site-data.ts)", () => {
  it("findingYear() reads the year of an id and refuses what is no finding id", () => {
    expect(findingYear("math-2026-0142")).toBe("2026");
    expect(findingYear("hum-2015-0001")).toBe("2015");
    for (const bad of ["", "math-26-0142", "math-2026", "Math-2026-0142", "math-2026-014"]) expect(() => findingYear(bad), bad).toThrow(/Not a finding id/);
  });

  it("compareNewestFirst() sorts by the id's year, then first_published, then the id, each descending", () => {
    const a = { id: "math-2025-0001", first_published: "2025-03-01" };
    const b = { id: "math-2026-0002", first_published: "2026-01-02" };
    const c = { id: "bio-2026-0003", first_published: "2026-01-02" };
    const d = { id: "bio-2026-0004", first_published: "2026-02-01" };
    expect([a, b, c, d].sort(compareNewestFirst).map((f) => f.id)).toEqual(["bio-2026-0004", "math-2026-0002", "bio-2026-0003", "math-2025-0001"]);
  });

  it("filedFindingsNewestFirst() holds every loaded finding once, in that order, and the empty folder none", () => {
    const filed = filedFindingsNewestFirst(SAMPLE);
    expect(filed.map((f) => f.id).sort()).toEqual(SAMPLE.findings.map((f) => f.id).sort());
    for (let i = 1; i < filed.length; i++) expect(compareNewestFirst(filed[i - 1]!, filed[i]!), `${filed[i - 1]!.id} then ${filed[i]!.id}`).toBeLessThanOrEqual(0);
    expect(filedFindingsNewestFirst(EMPTY)).toEqual([]);
  });

  it("filedFindingById() finds a loaded finding and gives undefined for another id", () => {
    expect(filedFindingById(SAMPLE, "math-2026-0140")?.id).toBe("math-2026-0140");
    expect(filedFindingById(SAMPLE, "math-2026-9999")).toBeUndefined();
    expect(filedFindingById(EMPTY, "math-2026-0140")).toBeUndefined();
  });

  it("findingFiledOn() files a finding as the corrections dated on or before the given date file it, and never changes the stored one", () => {
    const stored = SAMPLE.findings.find((f) => f.id === "math-2026-0140")!;
    const other = AI_ROLES.find((r) => r !== stored.ai.role && r !== "none")!;
    const refile = correction({ id: "C-0020", date: "2026-10-14", finding_id: stored.id, path: "ai.role", before: { en: stored.ai.role, zh: null }, after: { en: other, zh: null } });
    const content = { briefs: SAMPLE.briefs, findings: SAMPLE.findings, corrections: [...SAMPLE.corrections, refile] };
    const snapshot = clone(content);
    expect(findingFiledOn(content, stored.id, "2026-10-13")!.ai.role).toBe(stored.ai.role);
    expect(findingFiledOn(content, stored.id, "2026-10-14")!.ai.role).toBe(other);
    expect(findingFiledOn(content, stored.id, "2026-10-18")!.ai.role).toBe(other);
    // The newest edition's page files it as the last date does.
    expect(filedFindingById(content, stored.id)!.ai.role).toBe(other);
    expect(findingFiledOn(content, "math-2026-9999", "2026-10-14")).toBeUndefined();
    expect(findingFiledOn({ briefs: [], findings: [], corrections: [] }, stored.id, "2026-10-14")).toBeUndefined();
    expect(content).toEqual(snapshot);
  });

  it("relatedFindings(), termsOfFinding(), termById() and editionsOfFinding() follow the finding's own lists, in order", () => {
    const withRelated = filedFindingById(SAMPLE, "math-2026-0151")!;
    expect(withRelated.related.length).toBeGreaterThan(0);
    expect(relatedFindings(SAMPLE, withRelated).map((f) => f.id)).toEqual(withRelated.related.filter((id) => SAMPLE.findings.some((f) => f.id === id)));
    expect(relatedFindings(SAMPLE, { related: ["math-2026-9999"] })).toEqual([]);
    const withTerms = filedFindingById(SAMPLE, "hum-2026-0148")!;
    expect(withTerms.terms.length).toBeGreaterThan(0);
    expect(termsOfFinding(SAMPLE, withTerms).map((t) => t.id)).toEqual(withTerms.terms.filter((id) => SAMPLE.terms.some((t) => t.id === id)));
    expect(termsOfFinding(SAMPLE, { terms: ["no-such-term"] })).toEqual([]);
    expect(termById(SAMPLE, withTerms.terms[0]!)?.id).toBe(withTerms.terms[0]);
    expect(termById(SAMPLE, "no-such-term")).toBeUndefined();
    const reported = SAMPLE.findings.find((f) => f.briefs.length > 1) ?? SAMPLE.findings.find((f) => f.briefs.length === 1)!;
    const editions = editionsOfFinding(SAMPLE, reported).map((b) => b.date);
    expect(editions).toEqual([...reported.briefs].filter((d) => SAMPLE.briefs.some((b) => b.date === d)).sort().reverse());
    expect(editionsOfFinding(SAMPLE, { briefs: [] })).toEqual([]);
  });

  it("editionsOfFinding() lists the editions that reported a finding newest first, whatever order the finding lists them in", () => {
    const days = SAMPLE.briefs.map((b) => b.date);
    expect(days.length).toBeGreaterThan(4);
    for (const listed of [[days[1]!, days[4]!], [days[4]!, days[1]!]]) {
      expect(editionsOfFinding(SAMPLE, { briefs: listed }).map((b) => b.date), listed.join(" ")).toEqual([days[4], days[1]]);
    }
    expect(editionsOfFinding(SAMPLE, { briefs: [days[0]!, days[2]!, days[6]!] }).map((b) => b.date)).toEqual([days[6], days[2], days[0]]);
  });

  it("changeEntry() takes the newest entry of the finding's history that holds its rung, the last one when none does", () => {
    const base = SAMPLE.findings.find((f) => f.id === "math-2026-0131")!;
    const pre = base.rung_history[0]!;
    const disputed = base.rung_history.at(-1)!;
    const entry = (rung: typeof pre.rung, date: string, recorded: string) => ({ ...clone(disputed), rung, date, recorded });
    // Disputed, reinstated and disputed again: the second Disputed entry is the one that put it where it is now.
    const history = [pre, entry("disputed", "2026-09-29", "2026-10-06"), entry("checked", "2026-10-01", "2026-10-06"), entry("disputed", "2026-10-05", "2026-10-06")];
    const again = { ...clone(base), rung: "disputed" as const, rung_history: history };
    expect(changeEntry(again)).toBe(history[3]);
    expect(changeEntry({ rung: "checked", rung_history: history })).toBe(history[2]);
    expect(changeEntry({ rung: "preprint", rung_history: history })).toBe(history[0]);
    expect(changeEntry({ rung: "retracted", rung_history: history }), "no entry holds the rung: the last one").toBe(history[3]);
    // The page of what fell reads the same entry: its date is the second dispute's, not the first.
    const content = { briefs: SAMPLE.briefs, corrections: SAMPLE.corrections, findings: SAMPLE.findings.map((f) => (f.id === base.id ? again : f)) };
    const found = fellCases(content).find((c) => c.finding.id === base.id)!;
    expect(found.entry.date).toBe("2026-10-05");
    expect(fellCases(SAMPLE).find((c) => c.finding.id === base.id)!.entry.date, "the sample's own history disputes once").toBe(disputed.date);
  });

  it("claimedMaker() names the maker of a claimed role and nothing for a confirmed one or none", () => {
    const claimed = SAMPLE.findings.find((f) => f.ai.confidence === "claimed" && f.ai.systems.length > 0)!;
    expect(claimedMaker(claimed)).toBe(claimed.ai.systems[0]!.maker);
    expect(claimedMaker(SAMPLE.findings.find((f) => f.ai.confidence === "confirmed")!)).toBeNull();
    expect(claimedMaker(SAMPLE.findings.find((f) => f.ai.role === "none")!)).toBeNull();
    expect(claimedMaker({ ai: { ...claimed.ai, systems: [] } })).toBeNull();
  });

  it("indexBy() maps id to record", () => {
    const byId = indexBy(SAMPLE.findings);
    expect(Object.keys(byId).sort()).toEqual(SAMPLE.findings.map((f) => f.id).sort());
    expect(byId["math-2026-0140"]).toBe(SAMPLE.findings.find((f) => f.id === "math-2026-0140"));
    expect(indexBy([])).toEqual({});
  });
});

describe("The facets of /ledger/[facet]/[value] (lib/site-data.ts)", () => {
  it("lists the four facets in order and tells them from any other string", () => {
    expect([...FACETS]).toEqual(["field", "rung", "role", "year"]);
    for (const facet of FACETS) expect(isFacet(facet)).toBe(true);
    for (const other of ["", "Field", "fields", "constructor", "year "]) expect(isFacet(other), other).toBe(false);
  });

  it("gives a label for each value of a vocabulary facet and for a four-digit year, and null for anything else", () => {
    expect(facetLabel("field", "mathematics")).toEqual(FIELD_INFO.mathematics);
    expect(facetLabel("rung", "checked")).toEqual(RUNG_INFO.checked);
    expect(facetLabel("role", "ai_solved")).toEqual(AI_ROLE_INFO.ai_solved);
    expect(facetLabel("year", "2026")).not.toBeNull();
    for (const [facet, value] of [["field", "nope"], ["rung", "nope"], ["role", "nope"], ["year", "26"], ["year", "20266"], ["field", "constructor"]] as const) {
      expect(facetLabel(facet, value), `${facet} ${value}`).toBeNull();
    }
  });

  it("with the sample, each value is one at least one filed finding has, in the vocabulary's order, and every param has a finding and a label", () => {
    const values = ledgerFacetValues(SAMPLE);
    const filed = filedFindingsNewestFirst(SAMPLE);
    expect(values.field).toEqual(FIELDS.filter((f) => filed.some((x) => x.field === f)));
    expect(values.rung).toEqual(ALL_RUNGS.filter((r) => filed.some((x) => x.rung === r)));
    expect(values.role).toEqual(AI_ROLES.filter((r) => filed.some((x) => x.ai.role === r)));
    expect(values.year).toEqual([...new Set(filed.map((f) => findingYear(f.id)))].sort().reverse());
    const params = ledgerFacetParams(SAMPLE);
    expect(params.length).toBe(values.field.length + values.rung.length + values.role.length + values.year.length);
    for (const { facet, value } of params) {
      expect(facetLabel(facet, value), `${facet}/${value}`).not.toBeNull();
      const found = findingsForFacet(SAMPLE, facet, value);
      expect(found.length, `${facet}/${value}`).toBeGreaterThan(0);
      for (const f of found) expect(facetValueOf(f, facet)).toBe(value);
    }
    expect(findingsForFacet(SAMPLE, "field", "no-such-field")).toEqual([]);
    for (const facet of FACETS) {
      const total = values[facet].reduce((n, v) => n + findingsForFacet(SAMPLE, facet, v).length, 0);
      expect(total, facet).toBe(filed.length);
    }
  });

  it("lists several years newest first, whatever order the findings come in", () => {
    const base = SAMPLE.findings.find((f) => f.id === "math-2026-0140")!;
    const newer = { ...clone(base), id: "math-2024-0001", first_published: "2024-03-01" };
    const older = { ...clone(base), id: "math-2019-0002", first_published: "2019-05-01" };
    for (const findings of [[older, ...SAMPLE.findings, newer], [newer, ...SAMPLE.findings, older], [...SAMPLE.findings, older, newer]]) {
      const content = { briefs: SAMPLE.briefs, corrections: SAMPLE.corrections, findings };
      expect(ledgerFacetValues(content).year).toEqual(["2026", "2024", "2019"]);
      expect(ledgerFacetParams(content).filter((p) => p.facet === "year").map((p) => p.value)).toEqual(["2026", "2024", "2019"]);
    }
  });

  it("with the empty folder, no value and no param, so no facet page is built", () => {
    expect(ledgerFacetValues(EMPTY)).toEqual({ field: [], rung: [], role: [], year: [] });
    expect(ledgerFacetParams(EMPTY)).toEqual([]);
    expect(findingsForFacet(EMPTY, "year", "2026")).toEqual([]);
  });

  it("files a finding the corrections refiled under its new value, as the newest edition files it", () => {
    const stored = SAMPLE.findings.find((f) => f.id === "math-2026-0140")!;
    const refile = correction({ id: "C-0021", date: "2026-10-14", finding_id: stored.id, path: "field", before: { en: stored.field, zh: null }, after: { en: "physics", zh: null } });
    const content = { briefs: SAMPLE.briefs, findings: SAMPLE.findings, corrections: [...SAMPLE.corrections, refile] };
    expect(findingsForFacet(content, "field", "physics").map((f) => f.id)).toContain(stored.id);
    expect(findingsForFacet(content, "field", stored.field).map((f) => f.id)).not.toContain(stored.id);
    expect(findingsForFacet(SAMPLE, "field", stored.field).map((f) => f.id)).toContain(stored.id);
  });
});

describe("The finding view and its parts (components/finding/props.ts)", () => {
  it("findingViewFor() gives null for an id that is not loaded", () => {
    expect(findingViewFor(SAMPLE, "math-2026-9999")).toBeNull();
    expect(findingViewFor(EMPTY, "math-2026-0140")).toBeNull();
  });

  it("findingViewFor() builds a finding with no figure, no terms and a free-text correction without trouble", () => {
    const view = findingViewFor(SAMPLE, "math-2026-0140")!;
    expect(view.finding.figure).toBeNull();
    expect(figureAllowed(view.finding.figure, view.removedPaths)).toBe(false);
    expect(view.terms).toEqual([]);
    expect(view.related).toEqual([]);
    expect(view.corrections.map((c) => c.id)).toEqual(["C-0001"]);
    expect(view.corrections.map((c) => correctionText(c, "after", "en")).every((text) => text.length > 0)).toBe(true);
    expect(view.removedPaths).toEqual([]);
    expect(view.maker).toBeNull();
    expect(view.editions.map((e) => e.date)).toEqual(view.finding.briefs.filter((d) => SAMPLE.briefs.some((b) => b.date === d)).sort().reverse());
  });

  it("findingViewFor() keeps a figure, its terms, its related findings and its Go deeper sources in the finding's own order", () => {
    const view = findingViewFor(SAMPLE, "hum-2026-0148")!;
    expect(view.finding.figure).not.toBeNull();
    expect(figureAllowed(view.finding.figure, view.removedPaths)).toBe(true);
    expect(view.terms.map((t) => t.id)).toEqual(view.finding.terms.filter((id) => SAMPLE.terms.some((t) => t.id === id)));
    expect(view.goDeeper.map((s) => s.id)).toEqual(view.finding.go_deeper.filter((id) => view.finding.sources.some((s) => s.id === id)));
    const related = findingViewFor(SAMPLE, "math-2026-0151")!;
    expect(related.related.map((r) => r.id)).toEqual(related.finding.related.filter((id) => SAMPLE.findings.some((f) => f.id === id)));
    for (const r of related.related) expect(r.title).toEqual(SAMPLE.findings.find((f) => f.id === r.id)!.title);
    expect(findingViewFor(SAMPLE, "chem-2026-0142")!.maker).toBe(claimedMaker(SAMPLE.findings.find((f) => f.id === "chem-2026-0142")!));
  });

  it("a removed figure correction takes the figure away, and removedPathsOf() lists only the removed ones", () => {
    const view = findingViewFor(SAMPLE, "hum-2026-0148")!;
    const removed = correction({ id: "C-0030", finding_id: "hum-2026-0148", type: "removed", path: "figure.image_url", before: REMOVED_BEFORE, after: REMOVED_TEXT });
    const content = { ...SAMPLE, corrections: [...SAMPLE.corrections, removed] };
    const without = findingViewFor(content, "hum-2026-0148")!;
    expect(without.removedPaths).toEqual(["figure.image_url"]);
    expect(figureAllowed(without.finding.figure, without.removedPaths)).toBe(false);
    expect(figureAllowed(view.finding.figure, [])).toBe(true);
    expect(figureAllowed(null, [])).toBe(false);
    expect(figureAllowed(view.finding.figure, ["figure.credit"])).toBe(false);
    expect(figureAllowed(view.finding.figure, ["explainer.found"])).toBe(true);
    expect(removedPathsOf([removed, ...SAMPLE.corrections])).toEqual(["figure.image_url"]);
    expect(removedPathsOf([])).toEqual([]);
  });

  it("findingViewFor() reads a copy of the content and changes none of it", () => {
    const before = clone({ briefs: SAMPLE.briefs, findings: SAMPLE.findings, corrections: SAMPLE.corrections, reports: SAMPLE.reports, terms: SAMPLE.terms });
    for (const f of SAMPLE.findings) findingViewFor(SAMPLE, f.id);
    expect({ briefs: SAMPLE.briefs, findings: SAMPLE.findings, corrections: SAMPLE.corrections, reports: SAMPLE.reports, terms: SAMPLE.terms }).toEqual(before);
  });

  it("termRefs() gives each term's id and English form, and a Chinese form of null in P4 even where the term has one", () => {
    const withZh = SAMPLE.terms.filter((t) => t.zh !== null);
    expect(withZh.length).toBeGreaterThan(0);
    const refs = termRefs(SAMPLE.terms);
    expect(refs.map((r) => r.id)).toEqual(SAMPLE.terms.map((t) => t.id));
    for (const [i, ref] of refs.entries()) expect(ref.term).toEqual({ en: SAMPLE.terms[i]!.en.term, zh: null });
    expect(termRefs([])).toEqual([]);
  });
});

describe("The sample the selectors are tried on", () => {
  it("has the states these tests rely on: free-text corrections, a data-only edition in the middle, findings with and without a figure", () => {
    expect(SAMPLE.briefs.some((b) => b.edition === "data_only")).toBe(true);
    expect(SAMPLE.findings.some((f) => f.figure === null)).toBe(true);
    expect(SAMPLE.findings.some((f) => f.figure !== null)).toBe(true);
    expect(SIGNIFICANCE.length).toBeGreaterThan(1);
    expect(AI_ROLES.length).toBeGreaterThan(1);
    expect(Object.keys(RUNG_INFO).length).toBeGreaterThan(1);
  });
});

// ── A stored day file is not drawn before R2 (SPEC §12.1) ──────────────────────────────────────────

describe("A content folder that holds a day file (SPEC §12.1, R2 draws it)", () => {
  /** The sample with one day file, dated after every weekday brief. Only `format` and the date matter to what is tried here. */
  const withDay = (): { content: Content; date: string } => {
    const date = "2026-12-20";
    const day = { ...clone(SAMPLE.briefs.at(-1)!), date, format: "day", schema_version: 2 } as unknown as Brief;
    return { content: { ...SAMPLE, briefs: [...SAMPLE.briefs, day] }, date };
  };

  it("keeps the newest edition, the neighbours, the lookups and the filing date where they were", () => {
    const { content, date } = withDay();
    expect(newestDate(content)).toBe(date);
    expect(newestWeekdayDate(content)).toBe(newestDate(SAMPLE));
    expect(newestBrief(content)).toEqual(newestBrief(SAMPLE));
    expect(briefByDate(content, date)).toBeUndefined();
    expect(isNewestEdition(content, date)).toBe(false);
    expect(isNewestEdition(content, newestDate(SAMPLE)!)).toBe(true);
    expect(neighbours(content, newestDate(SAMPLE)!)).toEqual(neighbours(SAMPLE, newestDate(SAMPLE)!));
    expect(neighbours(content, date)).toEqual({ prev: null, next: null });
    expect(filedFindingsNewestFirst(content)).toEqual(filedFindingsNewestFirst(SAMPLE));
    expect(ledgerFacetValues(content)).toEqual(ledgerFacetValues(SAMPLE));
    for (const f of SAMPLE.findings) expect(editionsOfFinding(content, f), f.id).toEqual(editionsOfFinding(SAMPLE, f));
  });

  it("leaves the archive, the feed and a brief page's edition list as they were, and the day's own page not found", () => {
    const { content, date } = withDay();
    expect(archiveRows(content, "en")).toEqual(archiveRows(SAMPLE, "en"));
    expect(feedXml(content.briefs, "https://example.org", "T", "D")).toBe(feedXml(SAMPLE.briefs, "https://example.org", "T", "D"));
    const newest = newestDate(SAMPLE)!;
    expect(briefPropsFor(content, newest, "en")?.editionDates).toEqual(briefPropsFor(SAMPLE, newest, "en")?.editionDates);
    expect(briefPropsFor(content, date, "en")).toBeNull();
    expect(weekdayBriefs(content)).toHaveLength(SAMPLE.briefs.length);
  });
});
