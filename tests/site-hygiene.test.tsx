// What the site code keeps tidy (SPEC §0.4 rows 417 to 471, §7 "Site tests (P4)"): no import that nothing reads and no CSS class that
// no component uses (the checks run over the code, so a leftover fails them); each shared rule has one home that the site reads
// (the fell rungs of `lib/rungs.ts`, the first year of C from the Pace baseline, the Also noted cap of the structure rule, the id
// patterns of `lib/schema/common.ts` and the language lookup `t()`), proved by replacing the home with a different value and reading
// what the site then does; no comment of the site code names the way the site was built, nor does any comment, title or name of the site's
// tests, of tests/page-text.test.ts or of tests/helpers/model-names.ts; no text of the site code or of its tests names a Next.js version
// other than the one package.json pins; the sample's frozen counter reads from the config's figure; and the provenance header of
// `components/layout/chrome.tsx` agrees with its row in docs/PROVENANCE.md.
// Vitest in the node environment, no network and no clock; the sample is `fixtures/site-content/`, never edited.
//
// New for this project; Cyber has no counterpart.

import fs from "node:fs";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findingViewFor } from "@/components/finding/props";
import { loadContent } from "@/lib/content";
import { isFellRung } from "@/lib/rungs";
import { SITE_CONTENT_DIR, dom, repoPath, sourceFiles } from "@/tests/helpers/site-render";

const quiet = { fresh: true, log: () => {} } as const;
const SAMPLE = loadContent(SITE_CONTENT_DIR, quiet);

const read = (...parts: string[]): string => fs.readFileSync(repoPath(...parts), "utf8");

/** Every source file of the site's own code: the routes, the components and the library files the site wrote. */
const SITE_LIB = ["site.ts", "site-data.ts", "site-meta.ts", "stale.ts", "markdown.ts"];
const siteFiles = (): [string, string][] => [
  ...sourceFiles("app", /\.(?:ts|tsx|mjs)$/),
  ...sourceFiles("components", /\.(?:ts|tsx|mjs)$/),
  ...SITE_LIB.map((f): [string, string] => [`lib/${f}`, read("lib", f)]),
  ["next.config.ts", read("next.config.ts")],
];

/** The site's own test files and their render helper, which carry comments and titles of the same kind. This file is left out: it names the words. */
const siteTestFiles = (): [string, string][] => sourceFiles("tests", /^(?:site[^/]*|helpers\/site-render)\.tsx?$/).filter(([f]) => f !== "tests/site-hygiene.test.tsx");

/** The words of the way the site was built, which no comment, title or name may hold (SPEC §0.4 row 472): the part of the work, the pass, the helper file that is gone. */
const BUILD_WORDS = /\blanes?\b|\bfoundation\b|\bintegration pass\b|\bintegrator\b|\bview-props\b|\bog-stub\b|\bfoundation stub\b|\bOwner: /i;
/** The comment text of a file: its block comments and the lines that are only a `//` comment. */
const commentsOf = (text: string): string => [...text.matchAll(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm)].map((m) => m[0]).join("\n");
/** The words a scan stops on in a text, one entry for each file that holds any (the first one it finds). */
const buildWordsIn = (files: readonly (readonly [string, string])[], read: (text: string) => string): string[] =>
  files.flatMap(([f, text]) => { const hit = BUILD_WORDS.exec(read(text)); return hit ? [`${f}: ${hit[0]}`] : []; });
/**
 * The scans of tests/site.test.tsx for what the build once left behind (a `STUB (foundation)` header, a `TODO(<lane>)` label, the preview
 * placeholder `og-stub`) have to name it, so these three tokens are the only words a test may hold that the scan above looks for.
 */
const PLACEHOLDER_TOKENS = ["STUB (foundation)", "TODO(<lane>)", "og-stub"] as const;
const withoutPlaceholderTokens = (text: string): string => PLACEHOLDER_TOKENS.reduce((t, token) => t.replaceAll(token, ""), text);

// ── Imports nothing reads ─────────────────────────────────────────────────────────────────────────

/** The names a file imports that no identifier outside its import lines uses (types and values alike; `import "x"` has no name). */
function unusedImports(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const names: string[] = [];
  for (const stmt of source.statements) {
    if (!ts.isImportDeclaration(stmt) || stmt.importClause === undefined) continue;
    const clause = stmt.importClause;
    if (clause.name !== undefined) names.push(clause.name.text);
    const bindings = clause.namedBindings;
    if (bindings !== undefined && ts.isNamespaceImport(bindings)) names.push(bindings.name.text);
    if (bindings !== undefined && ts.isNamedImports(bindings)) for (const e of bindings.elements) names.push(e.name.text);
  }
  const used = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node)) used.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names.filter((n) => !used.has(n));
}

describe("Imports the site code reads (no leftover import)", () => {
  it("finds the import that nothing reads, so the scan below can fail", () => {
    const text = 'import { say, other } from "./labels";\nimport type { Lang } from "./i18n";\nexport const x: Lang = "en"; export const y = other;\n';
    expect(unusedImports("x.ts", text)).toEqual(["say"]);
    expect(unusedImports("x.tsx", 'import { A } from "./a";\nexport const el = <A />;\n')).toEqual([]);
  });

  it("every name that app/, components/ and the site's own lib files import is read in the file", () => {
    const files = siteFiles();
    expect(files.length).toBeGreaterThan(80);
    expect(files.flatMap(([f, text]) => unusedImports(f, text).map((n) => `${f}: ${n}`))).toEqual([]);
  });
});

// ── CSS classes no component uses ─────────────────────────────────────────────────────────────────

/** The class names of the selectors that app/globals.css writes (comments left out). */
function cssClasses(css: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const found = new Set<string>();
  for (const m of text.matchAll(/(?:^|[,{}\s])\.([a-z][a-z0-9-]*)(?=[\s,{:.>[+~])/gm)) found.add(m[1]!);
  return [...found].sort();
}

/** Every whitespace-separated word of every string, template piece and JSX attribute text in a file: the class words it can write. */
function stringWords(file: string, text: string): Set<string> {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const words = new Set<string>();
  const add = (s: string): void => { for (const w of s.split(/\s+/)) if (w !== "") words.add(w); };
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      if (!ts.isImportDeclaration(node.parent) && !ts.isExportDeclaration(node.parent)) add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return words;
}

describe("Classes app/globals.css defines (each one is used)", () => {
  it("reads the class selectors of the stylesheet and the words of a file's strings", () => {
    expect(cssClasses("/* .gone { } */\n  .keep {\n  }\n  .a-b:hover, .c > .d { }\n")).toEqual(["a-b", "c", "d", "keep"]);
    expect([...stringWords("x.tsx", 'export const a = <p className="one two" />; export const b = `x ${n} three`;')].sort()).toEqual(["one", "three", "two", "x"]);
  });

  it("every class selector of the stylesheet is written in a string of app/ or components/", () => {
    const classes = cssClasses(read("app", "globals.css"));
    expect(classes).toEqual(expect.arrayContaining(["column", "wide", "night", "chip", "tap", "explainer"]));
    const written = new Set<string>();
    for (const [file, text] of [...sourceFiles("app", /\.(?:ts|tsx)$/), ...sourceFiles("components", /\.(?:ts|tsx)$/)]) {
      for (const w of stringWords(file, text)) written.add(w);
    }
    expect(classes.filter((c) => !written.has(c))).toEqual([]);
  });
});

// ── Each shared rule has one home ─────────────────────────────────────────────────────────────────

const mocked: string[] = [];
/** Loads a module afresh with parts of other modules replaced: `over[id]` is spread over the module `id` as it is. */
async function loadWith<T>(over: Record<string, Record<string, unknown>>, load: () => Promise<T>): Promise<T> {
  vi.resetModules();
  for (const [id, parts] of Object.entries(over)) {
    mocked.push(id);
    vi.doMock(id, async () => ({ ...(await vi.importActual<Record<string, unknown>>(id)), ...parts }));
  }
  return load();
}
afterEach(() => {
  for (const id of mocked.splice(0)) vi.doUnmock(id);
  vi.resetModules();
});

/** A finding of the sample whose rung is not a fall, as a page is given it. */
const standing = (() => {
  const f = SAMPLE.findings.find((x) => !isFellRung(x.rung))!;
  return findingViewFor(SAMPLE, f.id)!;
})();

describe("The fell rungs are read through isFellRung() of lib/rungs.ts", () => {
  // The replacement says a fall is the standing finding's own rung, so a page that tests the rungs itself shows no fall.
  const over = { "@/lib/rungs": { isFellRung: (rung: string) => rung === standing.finding.rung } };

  it("the brief's list of findings (FindingLinkList) draws the fell colour from it", async () => {
    const { FindingLinkList } = await loadWith(over, () => import("@/components/brief/brief-parts"));
    const $ = dom(<FindingLinkList ids={[standing.finding.id]} findings={{ [standing.finding.id]: standing }} lang="en" />);
    expect($("li span.text-fell")).toHaveLength(1);
  });

  it("Climbed or fell draws a change in the fell colour from it", async () => {
    const { ClimbedOrFell } = await loadWith(over, () => import("@/components/brief/ClimbedOrFell"));
    const change = { finding_id: standing.finding.id, from: "claimed", to: standing.finding.rung, date: "2026-10-12", by: "agent" } as const;
    const $ = dom(<ClimbedOrFell changes={[change]} findings={{ [standing.finding.id]: standing }} lang="en" />);
    expect($("p span.text-fell")).toHaveLength(1);
  });

  it("What didn't hold up (hasFallen) asks it who has fallen", async () => {
    const { hasFallen } = await loadWith(over, () => import("@/components/pages/fell-data"));
    expect(hasFallen({ rung: standing.finding.rung })).toBe(true);
    expect(hasFallen({ rung: "retracted" })).toBe(false);
  });
});

describe("C's first year is the Pace baseline's first year", () => {
  it("landmarkRows() starts in the year PACE_BASELINE.from gives, not in a year written into the chart", async () => {
    const { PACE_BASELINE } = await import("@/lib/schema/metrics");
    expect(PACE_BASELINE.from.slice(0, 4)).toBe("2015");
    const real = await import("@/components/charts/LandmarkBars");
    expect(real.landmarkRows([], 2016).map((r) => r.year)).toEqual([2015, 2016]);
    const shifted = { from: "2017-01-02", to: PACE_BASELINE.to };
    const { landmarkRows } = await loadWith({ "@/lib/schema/metrics": { PACE_BASELINE: shifted } }, () => import("@/components/charts/LandmarkBars"));
    expect(landmarkRows([], 2019).map((r) => r.year)).toEqual([2017, 2018, 2019]);
  });
});

describe("The Also noted cap is the structure rule's", () => {
  it("AlsoNoted shows as many lines as ALSO_MAX of lib/rules/structure.ts says", async () => {
    const real = await import("@/lib/rules/structure");
    expect(real.ALSO_MAX).toBe(5);
    const { AlsoNoted } = await loadWith({ "@/lib/rules/structure": { ALSO_MAX: 2 } }, () => import("@/components/brief/AlsoNoted"));
    const line = (i: number) => ({ field: "biology", title: { en: `Line ${i}`, zh: null }, source_id: "b1" }) as never;
    const $ = dom(<AlsoNoted also={[1, 2, 3, 4].map(line)} sourcesById={{}} index={{}} disclosure={[]} lang="en" />);
    expect($("li")).toHaveLength(2);
  });
});

describe("The site's id tests are the id patterns of lib/schema/common.ts", () => {
  it("findingPath(), sourceAnchor(), briefSourceAnchor() and glossaryPath() accept what ID_PATTERNS accepts and nothing else", async () => {
    const patterns = { finding: /^f-\d$/, source: /^q\d$/, briefSource: /^z\d$/, term: /^t-[a-z]+$/ };
    const common = await import("@/lib/schema/common");
    const site = await loadWith({ "@/lib/schema/common": { ID_PATTERNS: { ...common.ID_PATTERNS, ...patterns } } }, () => import("@/lib/site"));
    expect(site.findingPath("f-1")).toBe("/findings/f-1");
    expect(() => site.findingPath("bio-2026-0001")).toThrow(/Not a finding id/);
    expect(site.sourceAnchor("f-1", "q2")).toBe("#src-f-1-q2");
    expect(() => site.sourceAnchor("f-1", "s2")).toThrow(/Not a source id/);
    expect(site.briefSourceAnchor("z3")).toBe("#src-z3");
    expect(() => site.briefSourceAnchor("b3")).toThrow(/Not a brief source id/);
    expect(site.glossaryPath("t-abc")).toBe("/glossary#t-abc");
    expect(() => site.glossaryPath("virtual-unwrapping")).toThrow(/Not a term id/);
  });

  it("a finding id is one of the seven field codes, a year and a counter, as the schema says", async () => {
    const { findingPath } = await import("@/lib/site");
    const { ID_PATTERNS } = await import("@/lib/schema/common");
    const { FIELD_CODES } = await import("@/lib/vocab");
    for (const code of FIELD_CODES) expect(findingPath(`${code}-2026-0001`)).toBe(`/findings/${code}-2026-0001`);
    for (const id of ["zzz-2026-0001", "gone-2026-0001", "bio-26-0001", "bio-2026-1", "BIO-2026-0001"]) {
      expect(ID_PATTERNS.finding.test(id), id).toBe(false);
      expect(() => findingPath(id), id).toThrow(/Not a finding id/);
    }
    for (const f of SAMPLE.findings) expect(() => findingPath(f.id), f.id).not.toThrow();
  });
});

describe("A correction's text is read with t() of lib/i18n.ts", () => {
  it("correctionText() takes the stored text of a free-text path from t(), whatever t() answers", async () => {
    const { correctionText } = await loadWith({ "@/lib/i18n": { t: () => "from t()" } }, () => import("@/lib/site-data"));
    const correction = { path: "explainer.how_sure", before: { en: "Before", zh: null }, after: { en: "After", zh: "之後" } };
    expect(correctionText(correction, "before", "en")).toBe("from t()");
    expect(correctionText(correction, "after", "zh")).toBe("from t()");
  });

  it("prints the English text for a Chinese page when the Chinese is null, and the label for an id path", async () => {
    const { correctionText } = await import("@/lib/site-data");
    const free = { path: "explainer.how_sure", before: { en: "Before", zh: null }, after: { en: "After", zh: "之後" } };
    expect(correctionText(free, "before", "zh")).toBe("Before");
    expect(correctionText(free, "after", "zh")).toBe("之後");
    expect(correctionText(free, "after", "en")).toBe("After");
    expect(correctionText({ path: "ai.role", before: { en: "none", zh: null }, after: { en: "ai_solved", zh: null } }, "after", "en")).toBe("AI-solved");
  });
});

// ── Comments say what the code does now ───────────────────────────────────────────────────────────

/** The Next.js versions a text names with a minor part (`Next.js 16.4`, `Next 16.5.0`) that are not `pin`; a bare `Next.js 16` names no minor. */
function staleNextVersions(text: string, pin: string): string[] {
  return [...text.matchAll(/\bNext(?:\.js)? (\d+\.\d+(?:\.\d+)*)/g)].map((m) => m[1]!).filter((v) => v !== pin);
}

describe("Comments in the site code", () => {
  const files = siteFiles();
  /** The version of `next` that package.json pins, written exactly, so that a version in a comment can be compared with it. */
  const pin = (JSON.parse(read("package.json")) as { dependencies: { next: string } }).dependencies.next;

  it("name no build lane, no foundation or integration pass, no stub and no file that is gone (the site code and lib/page-text.ts)", () => {
    expect(buildWordsIn([...files, ["lib/page-text.ts", read("lib", "page-text.ts")]], commentsOf)).toEqual([]);
  });

  it("name no Next.js version but the pinned one (a bare 'Next.js 16' is fine), in the code and in the site's tests", () => {
    // The pin must be an exact version, or there is nothing to compare a comment with.
    expect(pin).toMatch(/^\d+\.\d+\.\d+$/);
    // The scan can fail: a stale minor and a stale patch are found; the pinned version and a bare major are not.
    expect(staleNextVersions("in Next.js 16.4 and Next 16.5.1 and Next.js 16.5.0, on Next.js 16.", "16.5.0")).toEqual(["16.4", "16.5.1"]);
    expect(staleNextVersions("the router of Next.js 16.5.0 throws; Next.js 16 draws it", "16.5.0")).toEqual([]);
    expect([...files, ...siteTestFiles()].flatMap(([f, text]) => staleNextVersions(text, pin).map((v) => `${f}: Next.js ${v}`))).toEqual([]);
  });

  it("name the 404 section of the spec by its present name, and never as 'Verify in P4', in the code and in the site's tests", () => {
    expect([...files, ...siteTestFiles()].flatMap(([f, text]) => (/Verify in P4/.test(text) ? [f] : []))).toEqual([]);
    expect(read("next.config.ts")).toContain('SPEC §6 "The 404"');
    expect(read("app", "global-not-found.tsx")).toContain('"The 404"');
    expect(read("app", "(en)", "not-found.tsx")).toContain('SPEC §6 "The 404"');
    expect(read("tests", "site.test.tsx")).toContain('describe("The 404 of an unmatched URL (SPEC §6 \\"The 404\\")"');
    expect(read("tests", "site-layout.test.tsx")).toContain('describe("The 404 body (SPEC §6 \\"The 404\\")"');
  });

  it("say, in the tests' own comments, what the 404 rows of the spec say (SPEC §0.4 rows 418 and 420)", () => {
    /** The comment lines of a test file, from its first line to its last. */
    const commentLines = (file: string): string => read("tests", file).split("\n").filter((l) => /^\s*\/\/ /.test(l)).join("\n");
    const site = commentLines("site.test.tsx");
    expect(site).toContain("(SPEC §0.4 row 418)");
    expect(site).not.toMatch(/pretends to answer it/);
    const layout = commentLines("site-layout.test.tsx");
    expect(layout).toContain("KNOWN LIMIT (SPEC §0.4 row 420)");
    expect(layout).not.toMatch(/a decision outside this lane|the lane's `requests`/);
  });

  it("find a build word in a comment, and in a test's title or name, so that the scans can fail", () => {
    expect(buildWordsIn([["a.ts", "// the charts lane's builders\nconst x = 1;"]], commentsOf)).toEqual(["a.ts: lane"]);
    expect(buildWordsIn([["a.ts", "/** Notes: from Foundation. */"]], commentsOf)).toEqual(["a.ts: Foundation"]);
    expect(buildWordsIn([["a.ts", "const laneOfTheCode = 1; // a plain comment"]], commentsOf)).toEqual([]); // code outside a comment is not read here
    expect(buildWordsIn([["t.ts", 'describe("the pages lane\'s strings", () => {});']], (text) => text)).toEqual(["t.ts: lane"]);
    expect(buildWordsIn([["t.ts", "const LANE = [];"]], (text) => text)).toEqual(["t.ts: LANE"]);
    expect(buildWordsIn([["t.ts", 'expect(x).not.toMatch(/STUB \\(foundation\\)/);']], (text) => text)).toEqual(["t.ts: foundation"]);
    expect(buildWordsIn([["t.ts", "// a stub of a plain test double"]], (text) => text)).toEqual([]);
  });

  it("are not found in the site's tests, tests/page-text.test.ts and tests/helpers/model-names.ts, in a comment, a title or a name (but in the scans for a leftover placeholder)", () => {
    const tests: (readonly [string, string])[] = [...siteTestFiles(), ["tests/page-text.test.ts", read("tests", "page-text.test.ts")], ["tests/helpers/model-names.ts", read("tests", "helpers", "model-names.ts")]];
    expect(tests.length).toBeGreaterThan(10);
    // Only tests/site.test.tsx names the placeholder tokens: they stay out of every other file, which the scan then reads whole.
    expect(tests.filter(([f, text]) => f !== "tests/site.test.tsx" && PLACEHOLDER_TOKENS.some((token) => text.includes(token))).map(([f]) => f)).toEqual([]);
    const site = tests.find(([f]) => f === "tests/site.test.tsx")![1];
    for (const token of PLACEHOLDER_TOKENS) expect(site, token).toContain(token);
    expect(buildWordsIn(tests.map(([f, text]) => [f, withoutPlaceholderTokens(text)] as const), (text) => text)).toEqual([]);
  });

  it("say that the Monday panel is drawn in the 640 px column, as SPEC Appendix A.6 does, and not at 960 px", () => {
    const header = read("components", "brief", "ReviewBlock.tsx").split("\n").filter((l) => l.startsWith("//")).join("\n");
    expect(header).not.toMatch(/960/);
    expect(header).toMatch(/640 px `\.column`/);
    expect(read("components", "charts", "MondayCharts.tsx")).toMatch(/className="night night-panel column"/);
  });
});

// ── The sample's frozen counter ───────────────────────────────────────────────────────────────────

describe("The sample's reading of the frozen counter (erdos_ai)", () => {
  const config = JSON.parse(read("config", "counters.json")) as { counters: { id: string; value: number | null }[] };
  const configured = config.counters.find((c) => c.id === "erdos_ai")!.value!;
  /** Every reading of it in the generated metrics files: the sample's, the four weekday shapes' and the injection fixture's. */
  const readings = (): { file: string; as_of: string; value: number }[] =>
    [
      ...fs.readdirSync(repoPath("fixtures/site-content/metrics")).filter((f) => f.endsWith(".json")).map((f) => `fixtures/site-content/metrics/${f}`),
      ...fs.readdirSync(repoPath("fixtures/metrics")).filter((f) => f.endsWith(".json")).map((f) => `fixtures/metrics/${f}`),
      "fixtures/injection/metrics.json",
    ].map((file) => {
      const parsed = JSON.parse(read(file)) as { counters: { id: string; value: number | null; as_of: string | null }[] };
      const r = parsed.counters.find((c) => c.id === "erdos_ai")!;
      return { file, as_of: r.as_of!, value: r.value! };
    });

  it("is never below the config's figure, in the sample, the weekday shapes or the injection fixture", () => {
    expect(configured).toBe(69);
    const all = readings();
    expect(all.length).toBeGreaterThan(10);
    for (const r of all) expect(r.value, `${r.file} (${r.as_of})`).toBeGreaterThanOrEqual(configured);
  });

  it("rises with the weeks: each later Monday reads higher, and one Monday reads one figure", () => {
    const byMonday = new Map<string, Set<number>>();
    for (const r of readings()) byMonday.set(r.as_of, (byMonday.get(r.as_of) ?? new Set<number>()).add(r.value));
    const mondays = [...byMonday.keys()].sort();
    expect(mondays.length).toBeGreaterThanOrEqual(3);
    for (const m of mondays) expect(byMonday.get(m)!.size, m).toBe(1);
    const values = mondays.map((m) => [...byMonday.get(m)!][0]!);
    for (let i = 1; i < values.length; i++) expect(values[i]!, `${mondays[i]} against ${mondays[i - 1]}`).toBeGreaterThan(values[i - 1]!);
  });
});

// ── Provenance of the page chrome ─────────────────────────────────────────────────────────────────

describe("components/layout/chrome.tsx against docs/PROVENANCE.md", () => {
  const SENTENCE = /two small changes in behaviour: [^.]*\([^)]*\)[^.]*\([^)]*\)/;
  const flat = (s: string): string => s.replace(/\n\/\/\s*/g, " ").replace(/\s+/g, " ");

  it("states the two changes against Cyber's file in its header and in its row, in the same words", () => {
    const header = SENTENCE.exec(flat(read("components", "layout", "chrome.tsx")));
    expect(header, "the header states them").not.toBeNull();
    const row = read("docs", "PROVENANCE.md").split("\n").find((l) => l.startsWith("| `components/layout/{Footer,Masthead,SampleBanner,StaleBanner,TabBar,chrome}.tsx`"))!;
    expect(row, "PROVENANCE.md has the row").toBeDefined();
    expect(flat(row)).toContain(header![0]);
  });

  it("the code does what the two changes say: an 11 px Dateline and a 24 px line under the page title", () => {
    const code = read("components", "layout", "chrome.tsx").replace(/^\/\/.*$/gm, "");
    expect(/export function Dateline[\s\S]*?text-\[11px\]/.test(code)).toBe(true);
    expect(/export function PageHeader[\s\S]*?text-\[14px\] leading-\[24px\]/.test(code)).toBe(true);
  });
});
