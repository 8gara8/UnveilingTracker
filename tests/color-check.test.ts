// scripts/color-check.ts, `npm run color:check` (SPEC Appendix A.5, A.2, A.3; section 8.1; section 10 P4): the colour maths against published
// values, the CSS reading and the var() resolution per scope (the blue block merging into the page element, the panel inheriting from it),
// the check on app/globals.css (every A.5 figure reproduced and pinned to the spec's own table, in both accents and on the Monday panel,
// the three panel redefinitions), the colour-vision check (--ai against the text colours under three simulations: the
// CIEDE2000 and Machado maths against published values, the 36 lines on the real stylesheet, the smallest difference pinned), and failing
// stylesheets (a mutation test: a copy of the CSS with one colour changed, passed by --css FILE, exits 1 and names the pair).
//
// Cyber's tests/color-check.test.ts at the fork commit 3ced1fb, adapted: the maths, reading, colour-vision and failing-stylesheet cases
// follow Cyber's with this project's tokens; its no-blue cases, and its Tag and alpha cases, go with the checks this palette has no use for.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  BLOCKS, BLUE, DEFICIENCIES, EXEMPT, MACHADO, MINIMUM, PAGE, PAIRS, PANEL, UNPAIRED, VISION_MIN_DE, VISION_TOKENS, ciede2000, contrastRatio, formatLine,
  fromLinear, headerLine, luminance, main, parseBlocks, parseHex, resolveScope, runColorCheck, scopesOf, simulate, summaryLine, toHex, toLab, toLinear,
  type CheckLine, type Lab,
} from "@/scripts/color-check";

const REPO = path.join(__dirname, "..");
const CSS = fs.readFileSync(path.join(REPO, "app", "globals.css"), "utf8");
const SPEC = fs.readFileSync(path.join(REPO, "SPEC.md"), "utf8");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "ut-color-"));
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

const hex = (h: string) => parseHex(h)!;
const TSX = path.join(REPO, "node_modules", "tsx", "dist", "cli.mjs");
const SCRIPT = path.join(REPO, "scripts", "color-check.ts");

/** The stylesheet with one token's value changed inside one top-level block (a block holds no nested braces). */
function withToken(css: string, selector: string, token: string, value: string): string {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block`);
  const end = css.indexOf("}", start);
  const block = css.slice(start, end);
  const re = new RegExp(`${token.replace(/[-]/g, "\\-")}:\\s*[^;}]+`);
  if (!re.test(block)) throw new Error(`no ${token} in ${selector}`);
  const next = css.slice(0, start) + block.replace(re, `${token}: ${value}`) + css.slice(end);
  if (next === css) throw new Error(`${token} in ${selector} is already ${value}`);
  return next;
}

function writeCss(name: string, css: string): string {
  const file = path.join(TMP, name);
  fs.writeFileSync(file, css);
  return file;
}

function runMain(argv: string[]): { code: number; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  const code = main(argv, (l) => out.push(l), (l) => err.push(l));
  return { code, out, err };
}

/** The real process, as `npm run color:check` runs it: tsx on the script. */
function runProcess(args: string[]): { status: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(process.execPath, [TSX, SCRIPT, ...args], { cwd: REPO, stdio: "pipe", encoding: "utf8" });
    return { status: 0, stdout, stderr: "" };
  } catch (e) {
    const x = e as { status: number; stdout: string; stderr: string };
    return { status: x.status, stdout: x.stdout, stderr: x.stderr };
  }
}

const fails = (lines: CheckLine[]) => lines.filter((l) => l.verdict === "FAIL");

const GOLD_PAGE = PAGE;
const GOLD_PANEL = `${PAGE} ${PANEL}`;
const BLUE_PAGE = BLUE;
const BLUE_PANEL = `${BLUE} ${PANEL}`;

describe("colour maths", () => {
  it("WCAG 2 contrast: black on white is 21, a colour on itself 1, either order the same", () => {
    expect(contrastRatio(hex("#000000"), hex("#ffffff"))).toBeCloseTo(21, 10);
    expect(contrastRatio(hex("#ffffff"), hex("#000000"))).toBeCloseTo(21, 10);
    expect(contrastRatio(hex("#6b6a62"), hex("#6b6a62"))).toBe(1);
    // The usual reference greys on white: #767676 is the lightest grey at 4.5:1, #777777 just under.
    expect(contrastRatio(hex("#767676"), hex("#ffffff"))).toBeCloseTo(4.54, 2);
    expect(contrastRatio(hex("#777777"), hex("#ffffff"))).toBeCloseTo(4.48, 2);
  });

  it("relative luminance and the sRGB curve's two pieces", () => {
    expect(luminance(hex("#ffffff"))).toBeCloseTo(1, 10);
    expect(luminance(hex("#000000"))).toBe(0);
    expect(luminance(hex("#ff0000"))).toBeCloseTo(0.2126, 4);
    expect(luminance(hex("#00ff00"))).toBeCloseTo(0.7152, 4);
    expect(luminance(hex("#0000ff"))).toBeCloseTo(0.0722, 4);
    expect(toLinear(10)).toBeCloseTo(10 / 255 / 12.92, 10); // the linear piece, up to 0.04045
    expect(toLinear(128)).toBeCloseTo(0.2158605, 6); // the power piece
    // The curve the other way, which the colour-vision simulation ends with, unrounded: its linear piece is 12.92 x l (up to 0.0031308), its power piece is 1.055 x l^(1/2.4) - 0.055.
    expect(fromLinear(0.001)).toBeCloseTo(255 * 12.92 * 0.001, 10);
    expect(fromLinear(0.5)).toBeCloseTo(187.516, 2);
    expect(fromLinear(0)).toBe(0);
    expect(fromLinear(1)).toBeCloseTo(255, 10);
  });

  it("parses #rgb and #rrggbb, and nothing else", () => {
    expect(parseHex("#fff")).toEqual([255, 255, 255]);
    expect(parseHex("#B7791F")).toEqual([0xb7, 0x79, 0x1f]);
    expect(parseHex("var(--ink)")).toBeNull();
    expect(parseHex("rgb(0 0 0)")).toBeNull();
    expect(parseHex("#12345")).toBeNull();
    expect(toHex([0xb7, 0x79, 0x1f])).toBe("#B7791F");
  });

  it("CIELAB (D65) of white, black and sRGB red", () => {
    const [L, a, b] = toLab(hex("#ffffff"));
    expect(L).toBeCloseTo(100, 3);
    expect(Math.abs(a)).toBeLessThan(0.01);
    expect(Math.abs(b)).toBeLessThan(0.01);
    expect(toLab(hex("#000000"))[0]).toBeCloseTo(0, 6);
    const red = toLab(hex("#ff0000"));
    expect(red[0]).toBeCloseTo(53.24, 1);
    expect(red[1]).toBeCloseTo(80.09, 1);
    expect(red[2]).toBeCloseTo(67.2, 1);
  });

  // Sharma, Wu and Dalal (2005), "The CIEDE2000 color-difference formula: implementation notes, supplementary test data, and mathematical
  // observations", Table 1: pairs 1, 7, 8, 9, 11, 13, 15, 17, 18, 19, 20, 25, 30, 33 and 34 (the hue-wrap, mean-hue and near-neutral cases).
  const SHARMA: [Lab, Lab, number][] = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, -1, 2], [50, 0, 0], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
    [[50, -0.001, 2.49], [50, 0.0009, -2.49], 4.8045],
    [[50, -0.001, 2.49], [50, 0.0011, -2.49], 4.7461],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[50, 2.5, 0], [61, -5, 29], 22.8977],
    [[50, 2.5, 0], [56, -27, -3], 31.903],
    [[50, 2.5, 0], [58, 24, 15], 19.4535],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[36.4612, 47.858, 18.3852], [36.2715, 50.5065, 21.2231], 1.4146],
    [[6.7747, -0.2908, -2.4247], [5.8714, -0.0985, -2.2286], 0.6377],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ];

  it("CIEDE2000 reproduces Sharma et al.'s test pairs to 4 decimals, either order", () => {
    for (const [a, b, want] of SHARMA) {
      expect(ciede2000(a, b), `${a} / ${b}`).toBeCloseTo(want, 4);
      expect(ciede2000(b, a), `${b} / ${a}`).toBeCloseTo(want, 4);
    }
    expect(ciede2000([50, 10, 10], [50, 10, 10])).toBe(0);
  });

  it("the Machado severity-1.0 matrices' rows each sum to about 1, so greys stay grey", () => {
    expect(DEFICIENCIES).toEqual(["protanopia", "deuteranopia", "tritanopia"]);
    for (const kind of DEFICIENCIES) {
      for (const row of MACHADO[kind]) expect(Math.abs(row[0] + row[1] + row[2] - 1), kind).toBeLessThan(1e-5);
      for (const grey of ["#000000", "#404040", "#808080", "#c0c0c0", "#ffffff"]) {
        const seen = simulate(hex(grey), kind);
        const g = hex(grey);
        for (let i = 0; i < 3; i++) expect(Math.abs(seen[i]! - g[i]!), `${kind} ${grey}`).toBeLessThanOrEqual(2);
      }
    }
  });

  it("the simulations lose the red-green and blue-yellow axes as they should, and show an 8-bit colour", () => {
    // A gold and a green that differ widely look alike to a protanope and a deuteranope, not to a tritanope.
    const de = (a: string, b: string, kind: (typeof DEFICIENCIES)[number]) => ciede2000(toLab(simulate(hex(a), kind)), toLab(simulate(hex(b), kind)));
    const normal = ciede2000(toLab(hex("#b8860b")), toLab(hex("#5e9e3a")));
    expect(de("#b8860b", "#5e9e3a", "deuteranopia")).toBeLessThan(normal / 3);
    expect(de("#b8860b", "#5e9e3a", "protanopia")).toBeLessThan(normal / 3);
    // Tritanopia collapses blue against green far more than deuteranopia does.
    expect(de("#3b82f6", "#10b981", "tritanopia")).toBeLessThan(de("#3b82f6", "#10b981", "deuteranopia"));
    // The accent as each deficiency shows it, rounded to whole channels (the figures the check prints).
    expect(["protanopia", "deuteranopia", "tritanopia"].map((k) => toHex(simulate(hex("#b7791f"), k as (typeof DEFICIENCIES)[number])))).toEqual(["#8E7D0B", "#9D8C22", "#C86A68"]);
  });
});

describe("reading the stylesheet", () => {
  it("reads only top-level rules with the exact selectors, skipping comments and at-rules", () => {
    const css = `@import "x";
/* :root { --ink: #ff0000; } */
@theme { --font-sans: x; }
@layer base { :root { --ink: #00ff00; } }
:root { --ink: #111111; --bg: #eeeeee; color-scheme: light }
.night { --ink: #eeeeee; }
html.other .night { border: 1px solid #333; }
:root { --bg: #f0f0f0; }`;
    const blocks = parseBlocks(css, [":root", ".night", "html.other"]);
    expect([...blocks.keys()]).toEqual([":root", ".night"]);
    expect(Object.fromEntries(blocks.get(":root")!)).toEqual({ "--ink": "#111111", "--bg": "#f0f0f0" });
    expect(() => parseBlocks(":root { --a: #000;", [":root"])).toThrow(/unbalanced/);
    expect(() => parseBlocks(":root { --a: #000; } }", [":root"])).toThrow(/unbalanced/);
  });

  it("reads a selector's quotes as the stylesheet writes them", () => {
    const blocks = parseBlocks(`html[data-accent='blue']  {   --ai: #1d6fa3; }`, [BLUE]);
    expect(blocks.get(BLUE)!.get("--ai")).toBe("#1d6fa3");
  });

  it("resolves var() where it is declared: a child inherits the parent's resolved alias, a redeclared alias follows the child", () => {
    const css = `:root { --ink: #000000; --fg: var(--ink); --soft: var(--missing, #123456); --x: var(--y); --y: var(--x); }
.night { --ink: #ffffff; }
.alias { --ink: #ffffff; --fg: var(--ink); }`;
    const blocks = parseBlocks(css, [":root", ".night", ".alias"]);
    const night = resolveScope(blocks, [[":root"], [".night"]]);
    expect(night.get("--ink")).toBe("#ffffff");
    expect(night.get("--fg")).toBe("#000000"); // inherited resolved, not re-resolved against .night's --ink
    expect(resolveScope(blocks, [[":root"], [".alias"]]).get("--fg")).toBe("#ffffff");
    expect(night.get("--soft")).toBe("#123456");
    expect(night.has("--x")).toBe(false); // a cycle is invalid
  });

  it("two selectors of one level match the same element, so their declarations merge before var() resolves", () => {
    const css = `:root { --ink: #000000; --fg: var(--ink); }
html.look { --ink: #222222; }`;
    const blocks = parseBlocks(css, [":root", "html.look"]);
    // Merged: --fg follows the override. Nested (a wrong reading) would leave it at #000000.
    expect(resolveScope(blocks, [[":root", "html.look"]]).get("--fg")).toBe("#222222");
    expect(resolveScope(blocks, [[":root"], ["html.look"]]).get("--fg")).toBe("#000000");
  });

  it("the scopes: each page look and the Monday panel inside it; the blue block is a look merged into :root", () => {
    expect(BLOCKS).toEqual([":root", ".night", 'html[data-accent="blue"]']);
    expect(scopesOf(BLOCKS).map((s) => [s.name, s.kind, s.levels])).toEqual([
      [":root", "page", [[":root"]]],
      [":root .night", "panel", [[":root"], [".night"]]],
      ['html[data-accent="blue"]', "page", [[":root", 'html[data-accent="blue"]']]],
      ['html[data-accent="blue"] .night', "panel", [[":root", 'html[data-accent="blue"]'], [".night"]]],
    ]);
    // After JL's pick the blue entry goes and two scopes remain; with no panel entry only the pages are read.
    expect(scopesOf([":root", ".night"]).map((s) => s.name)).toEqual([":root", ":root .night"]);
    expect(scopesOf([":root", BLUE]).map((s) => s.name)).toEqual([":root", BLUE]);
    expect(() => scopesOf([".night", ":root"])).toThrow(/must start with :root/);
  });
});

describe("app/globals.css", () => {
  const result = runColorCheck(CSS);
  const line = (scope: string, fg: string, bg: string): CheckLine => {
    const found = result.lines.find((l) => l.check === "contrast" && l.scope === scope && l.pair === `${fg} on ${bg}`);
    if (!found) throw new Error(`no ${fg} on ${bg} in ${scope}`);
    return found;
  };
  const ratio = (scope: string, fg: string, bg: string) => line(scope, fg, bg).ratio!.toFixed(2);

  it("passes every check, and the real process exits 0", () => {
    expect(fails(result.lines).map((l) => `${l.scope} ${l.pair}`)).toEqual([]);
    expect(result.failures).toBe(0);
    expect(runMain([]).code).toBe(0);
    const proc = runProcess([]);
    expect(proc.status).toBe(0);
    expect(proc.stdout.trimEnd().split("\n").at(-1)).toBe(summaryLine(result));
  });

  it("leaves the forced-colours at-rule below the panel's block alone: its system colours are not token values the check could resolve", () => {
    expect(CSS).toMatch(/@media \(forced-colors: active\) \{\s*\.night \{/);
    const night = parseBlocks(CSS, BLOCKS).get(PANEL)!;
    expect(night.get("--bg")).toBe("var(--night)");
    expect(night.get("--ink")).toBe("var(--night-ink)");
    expect(night.has("--ai")).toBe(false); // the at-rule's `--ai: LinkText` is not read as the panel's own
    expect([...night.values()].filter((v) => /^(?:Canvas|CanvasText|LinkText|GrayText|Highlight)$/.test(v))).toEqual([]);
    // Nothing in the page's own blocks is a system colour either, so every pair the check reads is a pair of hex values.
    for (const [selector, tokens] of parseBlocks(CSS, BLOCKS)) {
      expect([...tokens.values()].filter((v) => /^[A-Z][A-Za-z]+$/.test(v)), selector).toEqual([]);
    }
  });

  it("reads the four scopes of the three blocks, and the coverage check finds nothing to report", () => {
    expect(new Set(result.lines.map((l) => l.scope))).toEqual(new Set([GOLD_PAGE, GOLD_PANEL, BLUE_PAGE, BLUE_PANEL]));
    expect(result.lines.filter((l) => l.check === "blocks")).toEqual([]);
  });

  // Every figure of A.5's table and A.2's blue sentence: [scope, fg, bg, the ratio to 2 decimals].
  const FIGURES: [string, string, string, string][] = [
    [GOLD_PAGE, "--ink", "--bg", "14.80"],
    [GOLD_PAGE, "--ink-mute", "--bg", "6.54"],
    [GOLD_PAGE, "--ai", "--bg", "3.15"],
    [GOLD_PAGE, "--ai-on", "--ai", "4.70"],
    [GOLD_PAGE, "--ai-ink", "--bg", "5.11"],
    [GOLD_PAGE, "--rung-4", "--bg", "5.17"],
    [GOLD_PAGE, "--fell", "--bg", "5.68"],
    [GOLD_PAGE, "--night-ink", "--night", "15.01"],
    [GOLD_PAGE, "--ai", "--night", "4.77"],
    [BLUE_PAGE, "--ai", "--bg", "4.71"],
    [BLUE_PAGE, "--ai-ink", "--bg", "4.71"],
    [BLUE_PAGE, "--ai-on", "--ai", "5.13"],
    [BLUE_PAGE, "--ai", "--night", "3.19"],
    [GOLD_PANEL, "--fell", "--night", "4.83"],
    [GOLD_PANEL, "--rung-3", "--night", "4.68"],
    [GOLD_PANEL, "--rung-4", "--night", "4.99"],
    [GOLD_PANEL, "--ai", "--night", "4.77"],
    [BLUE_PANEL, "--ai", "--night", "3.19"],
  ];

  it("reproduces A.5's table and the night panel's figures (to 2 decimals)", () => {
    for (const [scope, fg, bg, want] of FIGURES) expect(ratio(scope, fg, bg), `${scope} ${fg} on ${bg}`).toBe(want);
  });

  /** A.5's table rows, read from the spec: [pair text, ratio]. */
  const a5 = SPEC.slice(SPEC.indexOf("### A.5"), SPEC.indexOf("### A.6"));
  const rows = [...a5.matchAll(/^\| (?!Pair|---)([^|]+) \| ([\d.]+) \|/gm)].map((m) => [m[1]!.trim(), m[2]!] as const);

  // The nine rows the table had when the build began, each found by the start of its first column: [the start, fg, bg]. A row added later (the
  // Monday panel's own pairs) is not an error; to pin its figure, add one line here.
  const MAP: [string, string, string][] = [
    ["ink `#1f1b16` on paper `#f3eee3`", "--ink", "--bg"],
    ["mute `#5b5348` on paper", "--ink-mute", "--bg"],
    ["gold `#b7791f` on paper", "--ai", "--bg"],
    ["ink on gold", "--ai-on", "--ai"],
    ["gold ink `#8a5a12` on paper", "--ai-ink", "--bg"],
    ["deep green `#2f6f4f` on paper", "--rung-4", "--bg"],
    ["brick `#a23b2a` on paper", "--fell", "--bg"],
    ["paper on night `#1c1a17`", "--night-ink", "--night"],
    ["gold on night", "--ai", "--night"],
  ];
  const cssRoot = parseBlocks(CSS, [":root"]).get(":root")!;

  /**
   * Checks a table's rows (first column, ratio): every MAP row once, with the ratio and colours the CSS gives; any further row may follow. A
   * row is the one whose first column is the start exactly or, with none, the one that starts with it (a later edit may add words to it).
   */
  function checkA5Rows(table: readonly (readonly [string, string])[]): void {
    for (const [start, fg, bg] of MAP) {
      const exact = table.filter(([pair]) => pair === start);
      const found = exact.length > 0 ? exact : table.filter(([pair]) => pair.startsWith(start));
      expect(found.map(([pair]) => pair), `A.5 has exactly one row that starts "${start}"`).toHaveLength(1);
      const [pair, figure] = found[0]!;
      expect(line(GOLD_PAGE, fg, bg).ratio!.toFixed(1), `${start}: ${figure}`).toBe(figure);
      // Every #hex the row quotes is the colour the CSS holds for that token.
      for (const quoted of pair.matchAll(/#[0-9a-f]{6}/g)) expect([...cssRoot.values()], `${start}: ${quoted[0]}`).toContain(quoted[0]);
    }
    // The table lists pairs that pass: no row states a ratio under the lowest bar (3:1, non-text).
    for (const [pair, figure] of table) expect(Number(figure), pair).toBeGreaterThanOrEqual(MINIMUM["non-text"]);
  }

  it("each row of A.5's table is the ratio the check computes, to the spec's one decimal, and names the colours the CSS holds", () => {
    checkA5Rows(rows);
  });

  it("rows added to A.5's table are accepted; a missing, doubled, reworded or mis-stated one of the nine still fails", () => {
    const extra = ["brick `#d9634e` on night `#1c1a17`", "4.8"] as const;
    expect(() => checkA5Rows([...rows, extra, ["gold on night panel, as a line", "4.8"]])).not.toThrow();
    // A row that gains words after the quoted start is still found, when no row is the start exactly.
    expect(() => checkA5Rows(rows.map(([pair, figure]) => (pair === "ink on gold" ? ["ink on gold, text on the chip", figure] : [pair, figure])))).not.toThrow();
    expect(() => checkA5Rows(rows.filter(([pair]) => !pair.startsWith("ink on gold")))).toThrow(/exactly one row that starts "ink on gold"/);
    expect(() => checkA5Rows([...rows, ["ink on gold", "4.7"]])).toThrow(/exactly one row/);
    expect(() => checkA5Rows(rows.map(([pair, figure]) => (pair.startsWith("gold on night") ? ["gold on the night panel", figure] : [pair, figure])))).toThrow(/gold on night/);
    expect(() => checkA5Rows(rows.map(([pair, figure]) => (pair.startsWith("gold on night") ? [pair, "9.9"] : [pair, figure])))).toThrow(/gold on night: 9\.9/);
    expect(() => checkA5Rows(rows.map(([pair, figure]) => (pair.startsWith("mute ") ? [`${pair} (on \`#f3eee4\`)`, figure] : [pair, figure])))).toThrow(/#f3eee4/);
    expect(() => checkA5Rows([...rows, ["brick on night", "2.6"]])).toThrow();
  });

  it("A.2's blue sentence: blue on paper 4.7, the card on blue 5.1, blue on night 3.2 (non-text only on the panel)", () => {
    const a2 = SPEC.slice(SPEC.indexOf("### A.2"), SPEC.indexOf("### A.3"));
    expect(a2).toContain("blue on paper 4.7");
    expect(a2).toContain("card `#fbf8f0` on blue 5.1");
    expect(a2).toContain("blue on night 3.2");
    expect(line(BLUE_PAGE, "--ai", "--bg").ratio!.toFixed(1)).toBe("4.7");
    expect(line(BLUE_PAGE, "--ai-on", "--ai").ratio!.toFixed(1)).toBe("5.1");
    expect(line(BLUE_PANEL, "--ai", "--night").ratio!.toFixed(1)).toBe("3.2");
    // 3.19 passes as non-text and would not pass as text: no pair asks text of --ai on the panel.
    expect(line(BLUE_PANEL, "--ai", "--night").need).toBe("non-text");
    expect(PAIRS.filter((p) => p.fg === "--ai" && p.need !== "non-text")).toEqual([]);
  });

  it("ink on gold is 4.70, above 4.5 and below 5", () => {
    const l = line(GOLD_PAGE, "--ai-on", "--ai");
    expect(l.ratio!.toFixed(2)).toBe("4.70");
    expect(l.ratio!).toBeGreaterThan(4.5);
    expect(l.ratio!).toBeLessThan(5);
    expect([l.need, l.limit, l.verdict]).toEqual(["text", 4.5, "ok"]);
  });

  it("gold on paper is 3.15: a non-text pair, since it would fail 4.5", () => {
    const l = line(GOLD_PAGE, "--ai", "--bg");
    expect([l.need, l.limit, l.verdict]).toEqual(["non-text", 3, "ok"]);
    expect(l.ratio!).toBeLessThan(MINIMUM.text);
    expect(l.ratio!).toBeGreaterThanOrEqual(MINIMUM["non-text"]);
  });

  it("the blue block overrides exactly A.2's three tokens, and nothing else differs between the two accents", () => {
    const blocks = parseBlocks(CSS, BLOCKS);
    expect([...blocks.get(BLUE)!.keys()].sort()).toEqual(["--ai", "--ai-ink", "--ai-on"]);
    const gold = resolveScope(blocks, scopesOf(BLOCKS).find((s) => s.name === GOLD_PAGE)!.levels);
    const blue = resolveScope(blocks, scopesOf(BLOCKS).find((s) => s.name === BLUE_PAGE)!.levels);
    const changed = [...gold.keys()].filter((k) => gold.get(k) !== blue.get(k)).sort();
    expect(changed).toEqual(["--ai", "--ai-ink", "--ai-on"]);
    expect([blue.get("--ai"), blue.get("--ai-ink"), blue.get("--ai-on")]).toEqual(["#1d6fa3", "#1d6fa3", "#fbf8f0"]);
  });

  it("the Monday panel redefines the brick and the deep green (the paper values give 2.64 and 2.90 on night) and passes with the new ones", () => {
    const blocks = parseBlocks(CSS, BLOCKS);
    expect(blocks.get(PANEL)!.get("--fell")).toBe("#d9634e");
    expect(blocks.get(PANEL)!.get("--rung-4")).toBe("#3d9a6b");
    // The paper's own values on night, as the colour maths gives them: the reason for the redefinitions.
    expect(contrastRatio(hex("#a23b2a"), hex("#1c1a17"))).toBeCloseTo(2.64, 2);
    expect(contrastRatio(hex("#2f6f4f"), hex("#1c1a17"))).toBeCloseTo(2.9, 2);
    for (const scope of [GOLD_PANEL, BLUE_PANEL]) {
      expect(line(scope, "--fell", "--night")).toMatchObject({ need: "text", limit: 4.5, verdict: "ok" });
      for (const token of ["--rung-3", "--rung-4", "--ai"]) expect(line(scope, token, "--night"), `${scope} ${token}`).toMatchObject({ need: "non-text", limit: 3, verdict: "ok" });
    }
  });

  it("the panel's alias redefinitions are checked: --ink, --fg and --muted read the night values inside it", () => {
    expect(ratio(GOLD_PANEL, "--ink", "--bg")).toBe("15.01");
    expect(ratio(GOLD_PANEL, "--fg", "--panel")).toBe("15.01");
    expect(ratio(GOLD_PANEL, "--muted", "--card")).toBe("7.91");
    expect(ratio(GOLD_PANEL, "--ai-ink", "--bg")).toBe("15.01"); // the panel's ink, since gold is not text
    expect(ratio(GOLD_PAGE, "--muted", "--card")).toBe("7.13");
  });

  it("the paper-only pairs are not drawn on the panel, and the panel-only ones not on paper", () => {
    const onlyPage = ["--rung-4 on --bg", "--rung-3 on --bg", "--fell on --bg", "--ink on --rule-soft", "--ink-mute on --badge-neutral", "--sample-fg on --sample-bg"];
    for (const pair of onlyPage) {
      expect(result.lines.some((l) => l.pair === pair && l.scope === GOLD_PANEL), pair).toBe(false);
      expect(result.lines.some((l) => l.pair === pair && l.scope === GOLD_PAGE), pair).toBe(true);
    }
    for (const pair of ["--fell on --night", "--rung-3 on --night", "--rung-4 on --night", "--focus on --night"]) {
      expect(result.lines.some((l) => l.pair === pair && l.scope === GOLD_PAGE), pair).toBe(false);
      expect(result.lines.some((l) => l.pair === pair && l.scope === GOLD_PANEL), pair).toBe(true);
    }
  });

  /** The colour-vision lines of one scope. */
  const vision = (scope: string) => result.lines.filter((l) => l.check === "vision" && l.scope === scope);

  it("colour vision: --ai against --ink, --ink-soft and --muted under three simulations in each of the four scopes, 36 lines, every one at least 10", () => {
    expect(VISION_TOKENS).toEqual(["--ink", "--ink-soft", "--muted"]);
    expect(VISION_MIN_DE).toBe(10);
    const all = result.lines.filter((l) => l.check === "vision");
    expect(all).toHaveLength(4 * 3 * 3);
    for (const scope of [GOLD_PAGE, GOLD_PANEL, BLUE_PAGE, BLUE_PANEL]) {
      expect(vision(scope).map((l) => l.pair), scope).toEqual(VISION_TOKENS.flatMap((token) => DEFICIENCIES.map((kind) => `--ai against ${token}, ${kind}`)));
    }
    for (const l of all) {
      expect([l.verdict, l.limit], `${l.scope} ${l.pair}`).toEqual(["ok", VISION_MIN_DE]);
      expect(l.deltaE!, `${l.scope} ${l.pair}`).toBeGreaterThanOrEqual(VISION_MIN_DE);
      expect(l.ratio).toBeUndefined(); // a vision line has no contrast ratio, so it prints as a note line
    }
  });

  it("colour vision: the figures on the real stylesheet, from the accent and the text colours as each simulation shows them", () => {
    const de = (scope: string, token: string, kind: string) => vision(scope).find((l) => l.pair === `--ai against ${token}, ${kind}`)!.deltaE!.toFixed(1);
    // Gold on paper: the page's ink, soft ink and muted text.
    expect([de(GOLD_PAGE, "--ink", "protanopia"), de(GOLD_PAGE, "--ink", "deuteranopia"), de(GOLD_PAGE, "--ink", "tritanopia")]).toEqual(["40.0", "44.5", "41.7"]);
    expect([de(GOLD_PAGE, "--muted", "protanopia"), de(GOLD_PAGE, "--muted", "deuteranopia"), de(GOLD_PAGE, "--muted", "tritanopia")]).toEqual(["25.5", "28.9", "26.5"]);
    // On the panel --ink and --muted are the night values (redefined in .night), so the pairs are the paper text on the dark ground.
    expect([de(GOLD_PANEL, "--ink", "protanopia"), de(GOLD_PANEL, "--muted", "deuteranopia")]).toEqual(["37.3", "21.0"]);
    // Morning blue clears it everywhere by more than gold does on the same pair.
    expect([de(BLUE_PAGE, "--muted", "protanopia"), de(BLUE_PANEL, "--ink", "deuteranopia")]).toEqual(["29.0", "49.3"]);
    // The line says what each colour is and how it is seen.
    const one = vision(GOLD_PANEL).find((l) => l.pair === "--ai against --muted, deuteranopia")!;
    expect(one.note).toBe("--ai #B7791F is seen as #9D8C22 and --muted #B8AE9C as #B5B09C: delta E 21.0, needs 10");
  });

  it("colour vision: the smallest difference is gold against the panel's muted text under deuteranopia (21.0), and the summary says so", () => {
    expect(result.smallestVision!.de.toFixed(1)).toBe("21.0");
    expect([result.smallestVision!.scope, result.smallestVision!.token, result.smallestVision!.kind]).toEqual([GOLD_PANEL, "--muted", "deuteranopia"]);
    expect(summaryLine(result)).toContain("; smallest colour-vision delta E 21.0 (:root .night, --ai against --muted, deuteranopia)");
    expect(Math.min(...result.lines.filter((l) => l.check === "vision").map((l) => l.deltaE!))).toBeCloseTo(result.smallestVision!.de, 10);
  });

  it("the ladder's three lightest steps and the hairlines are exempt, printed with their ratio and counted; nothing else is", () => {
    const exempt = result.lines.filter((l) => l.verdict === "exempt" && l.check === "contrast");
    expect(new Set(exempt.map((l) => l.pair))).toEqual(new Set(EXEMPT.map((e) => `${e.fg} on ${e.bg}`)));
    for (const l of exempt) {
      expect(l.ratio, l.pair).toBeLessThan(3);
      expect(l.limit).toBeUndefined();
      expect(l.note.length).toBeGreaterThan(10);
    }
    expect(EXEMPT.filter((e) => e.fg.startsWith("--rung-")).map((e) => e.fg)).toEqual(["--rung-0", "--rung-0", "--rung-1", "--rung-1", "--rung-2", "--rung-2"]);
    expect(exempt.length).toBe(EXEMPT.length * 2); // each exemption is read on the paper page of both accents
    expect(summaryLine(result)).toBe(
      `color:check: ${result.lines.length} lines, 0 failed, ${exempt.length} exempt; smallest colour-vision delta E 21.0 (${GOLD_PANEL}, --ai against --muted, deuteranopia)`,
    );
  });

  it("every pair has a known need and a use, every exemption a reason, and no pair repeats", () => {
    expect(MINIMUM).toEqual({ text: 4.5, large: 3, "non-text": 3 });
    for (const p of PAIRS) {
      expect(Object.keys(MINIMUM)).toContain(p.need);
      expect(p.use.length, `${p.fg} on ${p.bg}`).toBeGreaterThan(5);
    }
    for (const e of EXEMPT) expect(e.reason.length, `${e.fg} on ${e.bg}`).toBeGreaterThan(10);
    const keys = [...PAIRS, ...EXEMPT].map((p) => `${p.fg} on ${p.bg} ${p.where ?? "all"}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(Object.keys(UNPAIRED)).toEqual([]);
  });

  it("every colour token of the three blocks is named by a pair or an exemption (the coverage check)", () => {
    const declared = new Set<string>();
    for (const decls of parseBlocks(CSS, BLOCKS).values()) for (const name of decls.keys()) declared.add(name);
    const named = new Set([...PAIRS, ...EXEMPT].flatMap((p) => [p.fg, p.bg]));
    expect([...declared].filter((t) => !named.has(t))).toEqual([]);
    expect(result.lines.filter((l) => l.check === "coverage")).toEqual([]);
  });

  it("prints a header, a line for every pair and scope, and the summary; no dash character", () => {
    const { out } = runMain([]);
    expect(out[0]).toBe(headerLine());
    expect(out.length).toBe(result.lines.length + 2);
    expect(out.at(-1)).toMatch(/^color:check: \d+ lines, 0 failed, \d+ exempt; smallest colour-vision delta E 21\.0 \(/);
    expect(out.some((l) => /^ok +:root +--ink on --bg +#1F1B16 on #F3EEE3 +14\.80 +4\.5 +text /.test(l))).toBe(true);
    expect(out.some((l) => /^ok +html\[data-accent="blue"\] \.night +--ai on --night +#1D6FA3 on #1C1A17 +3\.19 +3\.0 +non-text /.test(l))).toBe(true);
    expect(out.some((l) => /^exempt +:root +--rung-0 on --bg +#D8D2C4 on #F3EEE3 +1\.30 +exempt /.test(l))).toBe(true);
    for (const l of out) expect(/[\u2013\u2014]/.test(l), l).toBe(false);
    for (const l of result.lines) expect(formatLine(l).startsWith(l.verdict), formatLine(l)).toBe(true);
  });

  it("the stylesheet has no look but the paper page, the blue block and the panel (A.6): no data-look, no dark scheme", () => {
    expect(CSS).not.toContain("data-look");
    expect(CSS).not.toMatch(/prefers-color-scheme/);
    // The three blocks are top-level rules, each with custom properties; the check reads no other rule.
    expect([...parseBlocks(CSS, BLOCKS).keys()].sort()).toEqual([...BLOCKS].sort());
  });
});

describe("failing stylesheets (a copy of the CSS with one colour changed, passed by --css FILE)", () => {
  it("a muted text too light for 4.5:1 fails in both accents and on the panel's page, and the CLI exits 1", () => {
    const file = writeCss("light-mute.css", withToken(CSS, ":root", "--ink-mute", "#8a8478"));
    const { code, out } = runMain(["--css", file]);
    expect(code).toBe(1);
    expect(out.some((l) => /^FAIL +:root +--ink-mute on --bg +#8A8478 on #F3EEE3 +3\.\d\d +4\.5 +text /.test(l))).toBe(true);
    expect(out.some((l) => /^FAIL +html\[data-accent="blue"\] +--ink-mute on --bg /.test(l))).toBe(true);
    expect(out.at(-1)).toMatch(/^color:check: \d+ lines, [1-9]\d* failed/);
    // The real process too: tsx runs the script and its exit code is 1.
    const proc = runProcess(["--css", file]);
    expect(proc.status).toBe(1);
    expect(proc.stdout).toMatch(/^FAIL /m);
  });

  it("the panel's brick put back to the paper value fails --fell against --night at 4.5, and only on the panel", () => {
    const r = runColorCheck(withToken(CSS, ".night", "--fell", "#a23b2a"));
    const bad = fails(r.lines);
    expect(bad.map((l) => `${l.scope} | ${l.pair} | ${l.ratio!.toFixed(2)} | ${l.limit}`)).toEqual([
      `${GOLD_PANEL} | --fell on --night | 2.64 | 4.5`,
      `${BLUE_PANEL} | --fell on --night | 2.64 | 4.5`,
    ]);
  });

  it("the panel's deep green put back to the paper value fails --rung-4 against --night at 3:1", () => {
    const r = runColorCheck(withToken(CSS, ".night", "--rung-4", "#2f6f4f"));
    expect(fails(r.lines).map((l) => `${l.scope} | ${l.pair} | ${l.ratio!.toFixed(2)}`)).toEqual([
      `${GOLD_PANEL} | --rung-4 on --night | 2.90`,
      `${BLUE_PANEL} | --rung-4 on --night | 2.90`,
    ]);
    // The page keeps the paper's green, which passes as text there.
    expect(r.lines.find((l) => l.scope === GOLD_PAGE && l.pair === "--rung-4 on --bg")?.verdict).toBe("ok");
  });

  it("a gold too light to show as a line on paper fails the non-text pair, and only in the gold accent", () => {
    const r = runColorCheck(withToken(CSS, ":root", "--ai", "#d99a3a"));
    const bad = fails(r.lines);
    // Ink on #d99a3a is well over 4.5, but gold on paper falls under 3:1 as a line.
    expect(bad.some((l) => l.scope === GOLD_PAGE && l.pair === "--ai on --bg" && l.ratio! < 3)).toBe(true);
    expect(bad.every((l) => !l.scope.startsWith("html[data-accent"))).toBe(true); // blue replaces --ai whole, so it is untouched
  });

  it("the blue accent is checked on its own: blue text on a blue fill that is too dark for the ink fails only in the blue scopes", () => {
    const r = runColorCheck(withToken(CSS, BLUE, "--ai-on", "#1f1b16"));
    const bad = fails(r.lines);
    expect(bad.map((l) => `${l.scope} | ${l.pair}`)).toEqual([`${BLUE_PAGE} | --ai-on on --ai`, `${BLUE_PANEL} | --ai-on on --ai`]);
    expect(bad[0]!.ratio!).toBeLessThan(4.5);
  });

  it("gold on night, as a pair of its own: a gold too dark for the panel fails as non-text", () => {
    const r = runColorCheck(withToken(CSS, ":root", "--ai", "#6b4a12"));
    expect(fails(r.lines).some((l) => l.pair === "--ai on --night" && l.scope === GOLD_PANEL && l.ratio! < 3)).toBe(true);
  });

  it("an accent a deuteranope cannot tell from the text colour fails the colour-vision check alone: a green panel muted text passes every contrast pair", () => {
    // #78b04c on the night ground is 6.71:1 (it passes as text, as a rule and as a border), is plainly green beside gold, and is seen by a
    // deuteranope almost as the gold is (delta E 7.6): only the one simulation, in the one scope, fails.
    const r = runColorCheck(withToken(CSS, ":root", "--night-mute", "#78b04c"));
    expect(fails(r.lines).map((l) => `${l.check} | ${l.scope} | ${l.pair} | ${l.deltaE?.toFixed(1)}`)).toEqual([`vision | ${GOLD_PANEL} | --ai against --muted, deuteranopia | 7.6`]);
    expect(r.lines.filter((l) => l.check === "contrast" && l.pair === "--night-mute on --night").every((l) => l.verdict === "ok")).toBe(true);
    // The other two simulations of the same pair pass, so the check judges each one.
    const same = r.lines.filter((l) => l.check === "vision" && l.scope === GOLD_PANEL && l.pair.startsWith("--ai against --muted"));
    expect(same.map((l) => [l.pair.split(", ")[1], l.verdict])).toEqual([["protanopia", "ok"], ["deuteranopia", "FAIL"], ["tritanopia", "ok"]]);
    expect(r.smallestVision).toMatchObject({ scope: GOLD_PANEL, token: "--muted", kind: "deuteranopia" });
    expect(r.smallestVision!.de).toBeCloseTo(7.6, 1);
    // The CLI exits 1 and prints the line.
    const { code, out } = runMain(["--css", writeCss("green-muted.css", withToken(CSS, ":root", "--night-mute", "#78b04c"))]);
    expect(code).toBe(1);
    expect(out.some((l) => /^FAIL +:root \.night +--ai against --muted, deuteranopia: .*delta E 7\.6, needs 10$/.test(l))).toBe(true);
    expect(out.at(-1)).toMatch(/^color:check: \d+ lines, 1 failed, \d+ exempt; smallest colour-vision delta E 7\.6 \(:root \.night, --ai against --muted, deuteranopia\)$/);
  });

  it("an accent equal to a text colour fails all three simulations, and the check can be switched off by an empty list", () => {
    const css = withToken(CSS, ":root", "--night-mute", "#b7791f");
    const bad = fails(runColorCheck(css).lines);
    expect(bad.map((l) => `${l.check} | ${l.scope} | ${l.pair} | ${l.deltaE!.toFixed(1)}`)).toEqual(DEFICIENCIES.map((k) => `vision | ${GOLD_PANEL} | --ai against --muted, ${k} | 0.0`));
    expect(fails(runColorCheck(css, { vision: [] }).lines)).toEqual([]);
    expect(runColorCheck(css, { vision: [] }).smallestVision).toBeNull();
  });

  it("a token the colour-vision check needs and the scope lacks fails, naming it", () => {
    const r = runColorCheck(CSS, { vision: ["--nope"] });
    const bad = fails(r.lines);
    expect(bad).toHaveLength(4); // once in each scope
    expect(bad.every((l) => l.check === "vision" && l.pair === "--ai against --nope" && l.note === "--nope is not declared in this scope")).toBe(true);
  });

  it("a non-text pair under 3:1 fails (the focus ring on the panel)", () => {
    const r = runColorCheck(withToken(CSS, ".night", "--focus", "#2a2622"));
    expect(fails(r.lines).some((l) => l.scope === GOLD_PANEL && l.pair === "--focus on --night")).toBe(true);
  });

  it("a deep green too pale for text on paper fails, in both accents", () => {
    const r = runColorCheck(withToken(CSS, ":root", "--rung-4", "#5f8f73"));
    // The panel keeps its own --rung-4, so it is not among them.
    expect(fails(r.lines).map((l) => `${l.scope} | ${l.pair}`).sort()).toEqual(
      [`${BLUE_PAGE} | --rung-4 on --bg`, `${BLUE_PAGE} | --rung-4 on --card`, `${GOLD_PAGE} | --rung-4 on --bg`, `${GOLD_PAGE} | --rung-4 on --card`].sort(),
    );
  });

  it("large text needs 3:1, text 4.5:1: the same pair passes as one and fails as the other", () => {
    const pair = { fg: "--ai", bg: "--bg", use: "a big gold number, as a test" } as const;
    const asLarge = runColorCheck(CSS, { pairs: [{ ...pair, need: "large" }], exempt: [] });
    const asText = runColorCheck(CSS, { pairs: [{ ...pair, need: "text" }], exempt: [] });
    expect(asLarge.lines.find((l) => l.scope === GOLD_PAGE && l.pair === "--ai on --bg")).toMatchObject({ verdict: "ok", limit: 3, need: "large" });
    expect(asText.lines.find((l) => l.scope === GOLD_PAGE && l.pair === "--ai on --bg")).toMatchObject({ verdict: "FAIL", limit: 4.5, need: "text" });
  });

  it("the ratio is compared unrounded: 4.48 fails the 4.5 limit, and a 3.03 grey passes the non-text 3", () => {
    // #767676 on white is 4.54, #777777 is 4.48: a check that rounded to one decimal would pass the second.
    const css = ":root { --a: #777777; --b: #ffffff; --c: #949494; }";
    const text = runColorCheck(css, { blocks: [":root"], pairs: [{ fg: "--a", bg: "--b", need: "text", use: "boundary test" }], exempt: [], vision: [] });
    expect(text.lines[0]).toMatchObject({ verdict: "FAIL" });
    expect(text.lines[0]!.ratio!.toFixed(2)).toBe("4.48");
    const nonText = runColorCheck(css, { blocks: [":root"], pairs: [{ fg: "--c", bg: "--b", need: "non-text", use: "boundary test" }], exempt: [], unpaired: {}, vision: [] });
    expect(nonText.lines[0]).toMatchObject({ verdict: "ok" });
    expect(nonText.lines[0]!.ratio!).toBeGreaterThanOrEqual(3);
  });

  it("a new token no pair names fails coverage, and a non-hex value fails both coverage and the pair that reads it", () => {
    const added = runColorCheck(withToken(CSS, ":root", "--focus", "#1f1b16; --link-new: #335577"));
    expect(fails(added.lines).map((l) => l.note)).toEqual(["--link-new is in no pair, exemption or UNPAIRED entry"]);
    const named = runColorCheck(withToken(CSS, ":root", "--focus", "#1f1b16; --link-new: #335577"), { unpaired: { ...UNPAIRED, "--link-new": "test" } });
    expect(fails(named.lines)).toEqual([]);
    expect(named.lines.find((l) => l.check === "coverage")).toMatchObject({ verdict: "exempt", pair: "--link-new" });
    const keyword = runColorCheck(withToken(CSS, ":root", "--ink-soft", "darkslategray"));
    expect(fails(keyword.lines).some((l) => l.check === "coverage" && l.note === "--ink-soft is darkslategray, not a #hex colour")).toBe(true);
    expect(fails(keyword.lines).some((l) => l.check === "contrast" && l.note.includes("not a #hex colour"))).toBe(true);
  });

  it("a missing block or an undeclared token fails; with the blue entry deleted from BLOCKS (JL's pick) the stylesheet needs no blue block", () => {
    const noNight = runColorCheck(CSS.replace("\n.night {", "\n.night-x {"));
    expect(fails(noNight.lines).some((l) => l.check === "blocks" && l.scope === ".night")).toBe(true);
    const noBlue = runColorCheck(CSS.replace('\nhtml[data-accent="blue"] {', "\nhtml[data-x] {"));
    expect(fails(noBlue.lines).filter((l) => l.check === "blocks").map((l) => l.scope)).toEqual([BLUE]);
    const picked = runColorCheck(CSS.replace('\nhtml[data-accent="blue"] {', "\nhtml[data-x] {"), { blocks: [PAGE, PANEL] });
    expect(fails(picked.lines).filter((l) => l.check === "blocks")).toEqual([]);
    expect(new Set(picked.lines.map((l) => l.scope))).toEqual(new Set([GOLD_PAGE, GOLD_PANEL]));
    const r = runColorCheck(CSS, { pairs: [{ fg: "--nope", bg: "--bg", need: "text", use: "a test pair" }] });
    expect(fails(r.lines).some((l) => l.pair === "--nope on --bg" && l.note === "--nope is not declared in this scope")).toBe(true);
  });

  it("usage: --help exits 0, an unknown argument 2, an unreadable file 1, as the real process does", () => {
    expect(runMain(["--help"]).code).toBe(0);
    const bad = runMain(["--bogus"]);
    expect(bad.code).toBe(2);
    expect(bad.err.join("\n")).toMatch(/unknown argument --bogus/);
    expect(runMain(["--css"]).code).toBe(2); // --css needs a file
    const missing = runMain(["--css", path.join(TMP, "none.css")]);
    expect(missing.code).toBe(1);
    expect(missing.err.join("\n")).toMatch(/cannot read/);
    expect(runProcess(["--bogus"]).status).toBe(2);
    expect(runProcess(["--help"]).status).toBe(0);
    expect(runProcess(["--css", path.join(TMP, "none.css")]).status).toBe(1);
  });
});
