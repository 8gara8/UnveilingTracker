// SPEC Appendix A.5 and A.3, `npm run color:check` (a step of `npm run check` from P4; SPEC section 8.1, section 10 P4). Reads the three
// top-level token blocks of app/globals.css (BLOCKS: `:root`, `.night` and `html[data-accent="blue"]`), resolves var() per scope as a
// browser does, and runs two checks in every scope:
// (1) contrast: the WCAG 2 ratio of every pair in PAIRS (text 4.5:1, large text and non-text 3:1) in every scope the pair applies to. The
//     decorative pairs in EXEMPT are printed with their ratio and reason and counted, never failed, and every colour token a block declares
//     must be named by a pair, an exemption or UNPAIRED, so a new token cannot slip through unchecked;
// (2) colour vision: --ai (the accent, gold or A.2's blue) against --ink, --ink-soft and --muted, simulated for protanopia, deuteranopia and
//     tritanopia (Machado, Oliveira and Fernandes 2009, severity 1.0, in linear RGB, the simulated colour rounded to 8-bit sRGB as a
//     simulator shows it), CIEDE2000 at least VISION_MIN_DE (10), so the accent never turns into the text colour for a reader with a colour
//     vision deficiency.
// One line for each pair, scope and simulation, then a summary; exit 0 passed, 1 a failed check or an unreadable stylesheet, 2 a usage
// error. The colour maths is written here (no dependency) and tested against published values in tests/color-check.test.ts.
//
// The scopes (SPEC A.1, A.2, A.6):
//   - `:root`, the paper page (A.1);
//   - `html[data-accent="blue"]`, the same page with A.2's three accent tokens replaced: both selectors match the one `<html>` element,
//     so their declarations merge (the blue block winning) before any var() is resolved; the pick deletes this entry (A.2);
//   - the Monday panel, `<section class="night">`, inside each page: its own declarations over what it inherits, so a token it does not
//     redefine (--ai, --night, --rung-0 to --rung-3) keeps the page's resolved value. Pairs marked `where: "panel"` apply only there
//     (the brick and the deep green are paler on the panel, and --fell against --night is checked at 4.5:1 and --rung-3, --rung-4 and
//     --ai at 3:1), pairs marked `where: "page"` only on the pages (the panel draws no sample banner and no neutral badge).
//
// Cyber's scripts/color-check.ts at the fork commit 3ced1fb, adapted: the colour maths (WCAG ratio, hex parsing, the Machado simulation,
// CIELAB and CIEDE2000), the CSS block reader, the var() resolver (with its per-level semantics), the coverage check, the colour-vision
// check, the table and the CLI are Cyber's. The pairs are A.5's and A.3's (gold, the ladder's greens, the brick, the night panel); the
// scope chain merges the blue block into the page element instead of nesting it; the "large text" need is new. Cyber's no-blue check on
// `--sev-*` tokens, its Tag exception of 4.3:1 and its alpha pairs have no counterpart in A.5 (this palette has no severity tokens, and no
// pair is a token at an alpha) and are left out.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ── Scopes ───────────────────────────────────────────────────────────────────────────────────────────

/** The page's own block: A.1's paper tokens. */
export const PAGE = ":root";

/** A.2's morning blue, a second page look over `:root` until JL's pick deletes it (and this entry with it). */
export const BLUE = 'html[data-accent="blue"]';

/** The Monday panel's scope: nested inside each page look, never a look of its own. */
export const PANEL = ".night";

/** The three top-level blocks read, as app/globals.css has them: plain custom-property lists, outermost first. */
export const BLOCKS: readonly string[] = [PAGE, PANEL, BLUE];

export type ScopeKind = "page" | "panel";

export interface Scope {
  /** The selectors as they nest, e.g. `:root .night`. */
  name: string;
  kind: ScopeKind;
  /**
   * The elements from the outermost in, each the selectors that match it: `:root` and the blue block match the one `<html>` element and
   * merge (the later winning), the panel is a descendant that inherits what it does not redefine.
   */
  levels: string[][];
}

/** Every page look (`:root`, plus each other non-panel block merged into it) and, when PANEL is read, the panel inside each. */
export function scopesOf(blocks: readonly string[] = BLOCKS): Scope[] {
  if (blocks[0] !== PAGE) throw new Error(`color:check: BLOCKS must start with ${PAGE}, not ${blocks[0] ?? "nothing"}`);
  const out: Scope[] = [];
  for (const look of blocks.filter((b) => b !== PANEL)) {
    const page = look === PAGE ? [PAGE] : [PAGE, look];
    out.push({ name: look, kind: "page", levels: [page] });
    if (blocks.includes(PANEL)) out.push({ name: `${look} ${PANEL}`, kind: "panel", levels: [page, [PANEL]] });
  }
  return out;
}

// ── Pairs ────────────────────────────────────────────────────────────────────────────────────────────

/** text: WCAG 1.4.3 (4.5:1); large: large text, 1.4.3 (3:1); non-text: lines, fills and outlines, 1.4.11 (3:1). */
export type Need = "text" | "large" | "non-text";
export const MINIMUM: Record<Need, number> = { text: 4.5, large: 3, "non-text": 3 };

/** A colour is a token name (`--ink`); `fg` is drawn on `bg`. */
export interface Pair {
  fg: string;
  bg: string;
  need: Need;
  /** Scopes of this kind only; every scope when absent. */
  where?: ScopeKind;
  use: string;
}

export interface Exempt {
  fg: string;
  bg: string;
  where?: ScopeKind;
  reason: string;
}

const pairs = (fg: string, bgs: string[], need: Need, use: string, where?: ScopeKind): Pair[] =>
  bgs.map((bg) => ({ fg, bg, need, use, ...(where ? { where } : {}) }));

/** A.5's pairs and every chip, rule and ring colour on its background (A.3), in each scope where it applies. */
export const PAIRS: readonly Pair[] = [
  // Text and ink (A.5 rows 1, 2 and 8), in every scope: the paper page, the blue page and the Monday panel, where --bg, --card, --ink and
  // the aliases are redefined from the three night values, so these rows check the redefinitions too.
  ...pairs("--ink", ["--bg", "--card", "--bg-deep"], "text", "text-fg on the page, on cards (bg-panel) and on bg-deep"),
  ...pairs("--fg", ["--panel"], "text", "the --fg and --panel aliases"),
  ...pairs("--ink-soft", ["--bg", "--card"], "text", "text-soft"),
  ...pairs("--ink-mute", ["--bg", "--card", "--bg-deep"], "text", "text-muted, .kicker, the explainer's labels, the WATCH and no-AI chips"),
  ...pairs("--muted", ["--bg", "--card"], "text", "the --muted alias: chart axis text"),
  ...pairs("--night-ink", ["--night"], "text", "A.5: paper on night, text on the Monday panel"),
  ...pairs("--night-mute", ["--night"], "text", "the panel's secondary text"),
  // Chips and surfaces (A.3).
  ...pairs("--bg", ["--ink"], "text", "bg-fg text-bg: the active tab, the stale banner, the skip link"),
  ...pairs("--card", ["--ink"], "text", "the LANDMARK chip: card text on an ink fill"),
  ...pairs("--ink", ["--rule-soft"], "text", "the MAJOR chip: ink text on the tinted fill", "page"),
  ...pairs("--ink-mute", ["--badge-neutral"], "text", "the neutral label chip (a tag)", "page"),
  ...pairs("--sample-fg", ["--sample-bg"], "text", "SampleBanner", "page"),
  // The accent (A.1, A.2, A.5 rows 3 to 5): --ai is non-text only (a line, a fill, a border), --ai-ink serves for text on paper, and the
  // filled AI chip's text is --ai-on. On the panel --ai-ink is the panel's ink, and --ai against --night is non-text (A.2: 3.2 in blue).
  ...pairs("--ai", ["--bg", "--card"], "non-text", "A.5: gold on paper: the A series' line, fills and borders, never text", "page"),
  ...pairs("--ai", ["--night"], "non-text", "A.5: gold on night: the A series' line and fills on the Monday panel, never text"),
  ...pairs("--ai-on", ["--ai"], "text", "A.5: the confirmed AI chip's text on its fill"),
  ...pairs("--ai-ink", ["--bg", "--card"], "text", "A.5: the claimed AI chip's outline and text (on the panel: the panel's ink)"),
  // The ladder and the fall (A.3, A.5 rows 6 and 7): --rung-4 and the brick serve for text, --rung-3 for a step; --rung-0 to --rung-2 are exempt.
  ...pairs("--rung-4", ["--bg", "--card"], "text", "A.5: the deep green, the ladder's top step and its word", "page"),
  ...pairs("--rung-3", ["--bg", "--card"], "non-text", "the ladder's fourth step", "page"),
  ...pairs("--fell", ["--bg", "--card"], "text", "A.5: the fell chip's outline and word (Disputed, Retracted)", "page"),
  // The panel's own redefinitions (A.1's .night block): the brick against --night at 4.5:1, the two greens at 3:1.
  ...pairs("--fell", ["--night"], "text", "the fell chip on the panel (the paler brick)", "panel"),
  ...pairs("--rung-3", ["--night"], "non-text", "the ladder's fourth step on the panel", "panel"),
  ...pairs("--rung-4", ["--night"], "non-text", "the ladder's top step on the panel (the paler green)", "panel"),
  ...pairs("--rule-soft", ["--night"], "non-text", "the panel's own border and hairlines (the paler --rule-soft)", "panel"),
  ...pairs("--border", ["--night"], "non-text", "the --border alias on the panel: chart gridlines", "panel"),
  // Rules and the focus ring (SPEC 7 Accessibility): ink, and the night ink on the panel, at least 3:1 on every surface.
  ...pairs("--rule", ["--bg", "--card"], "non-text", "border-rule: section rules, the notice bar"),
  ...pairs("--focus", ["--bg", "--card", "--bg-deep"], "non-text", "the focus ring"),
  ...pairs("--focus", ["--badge-neutral", "--sample-bg"], "non-text", "the focus ring on a badge and on the sample banner", "page"),
  ...pairs("--focus", ["--night"], "non-text", "the focus ring on the panel", "panel"),
];

/** Decorative pairs on the paper pages: printed with their ratio and reason, never failed. */
export const EXEMPT: readonly Exempt[] = [
  { fg: "--rung-0", bg: "--bg", where: "page", reason: "the ladder's lightest steps: the rung's word beside the bar carries the meaning (A.5)" },
  { fg: "--rung-0", bg: "--card", where: "page", reason: "the ladder's lightest steps on a card: the word carries the meaning (A.5)" },
  { fg: "--rung-1", bg: "--bg", where: "page", reason: "the ladder's second step: the word carries the meaning (A.5)" },
  { fg: "--rung-1", bg: "--card", where: "page", reason: "the ladder's second step on a card: the word carries the meaning (A.5)" },
  { fg: "--rung-2", bg: "--bg", where: "page", reason: "the ladder's third step: the word carries the meaning (A.5)" },
  { fg: "--rung-2", bg: "--card", where: "page", reason: "the ladder's third step on a card: the word carries the meaning (A.5)" },
  { fg: "--rule-soft", bg: "--bg", where: "page", reason: "border-line hairlines and link underlines: the text beside them is ink (A.5)" },
  { fg: "--rule-soft", bg: "--card", where: "page", reason: "border-line hairlines on cards, decorative" },
  { fg: "--border", bg: "--bg", where: "page", reason: "the --border alias: chart gridlines, decorative, since the axis text and the summary carry the values" },
  { fg: "--border", bg: "--card", where: "page", reason: "gridlines on a card, decorative" },
];

/** Colour tokens no pair needs, each with its reason (the coverage check reads this). */
export const UNPAIRED: Readonly<Record<string, string>> = {};

/** Colour vision (2): --ai against each of these, in every scope and simulation (Cyber's list). */
export const VISION_TOKENS: readonly string[] = ["--ink", "--ink-soft", "--muted"];
/** The least CIEDE2000 difference the accent needs from the text colours under each simulation. */
export const VISION_MIN_DE = 10;

// ── Colour maths ─────────────────────────────────────────────────────────────────────────────────────

/** sRGB channels 0 to 255. */
export type Rgb = readonly [number, number, number];
/** CIELAB: L from 0 to 100, then a and b. */
export type Lab = readonly [number, number, number];
export type Matrix = readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function parseHex(value: string): Rgb | null {
  const m = HEX_RE.exec(value.trim());
  if (!m) return null;
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join("") : m[1]!;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function toHex(rgb: Rgb): string {
  return "#" + rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** sRGB 0 to 255 to linear 0 to 1 (IEC 61966-2-1). */
export function toLinear(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2 relative luminance. */
export function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map(toLinear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio, 1 to 21, either order. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Machado, Oliveira and Fernandes (2009), "A Physiologically-based Model for Simulation of Color Vision Deficiency", IEEE TVCG 15(6),
 * table of matrices at severity 1.0. They act on linear RGB.
 */
export const MACHADO: Readonly<Record<"protanopia" | "deuteranopia" | "tritanopia", Matrix>> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};
export type Deficiency = keyof typeof MACHADO;
export const DEFICIENCIES = Object.keys(MACHADO) as Deficiency[];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Linear 0 to 1 to sRGB 0 to 255, unrounded. */
export function fromLinear(l: number): number {
  const v = clamp01(l);
  return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
}

/**
 * The colour as someone with the deficiency sees it: the matrix applied in linear RGB, clipped to the gamut and shown as an 8-bit sRGB colour,
 * as a simulator draws it on screen.
 */
export function simulate(rgb: Rgb, kind: Deficiency): Rgb {
  const lin = rgb.map(toLinear);
  return MACHADO[kind].map((row) => Math.round(fromLinear(row[0] * lin[0]! + row[1] * lin[1]! + row[2] * lin[2]!))) as unknown as Rgb;
}

/** D65 reference white for CIELAB (2 degree observer). */
const WHITE = [0.95047, 1, 1.08883] as const;
const SRGB_TO_XYZ: Matrix = [
  [0.4124564, 0.3575761, 0.1804375],
  [0.2126729, 0.7151522, 0.072175],
  [0.0193339, 0.119192, 0.9503041],
];

/** Linear RGB 0 to 1 to CIELAB (D65). */
export function linearToLab(lin: readonly [number, number, number]): Lab {
  const xyz = SRGB_TO_XYZ.map((row) => row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]);
  const f = (t: number) => (t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29);
  const [fx, fy, fz] = xyz.map((v, i) => f(v / WHITE[i]!)) as [number, number, number];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export const toLab = (rgb: Rgb): Lab => linearToLab(rgb.map(toLinear) as [number, number, number]);

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** CIEDE2000 colour difference, kL = kC = kH = 1 (Sharma, Wu and Dalal 2005). */
export function ciede2000(lab1: Lab, lab2: Lab): number {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar7 = ((C1 + C2) / 2) ** 7;
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hue = (b: number, a: number) => (a === 0 && b === 0 ? 0 : (deg(Math.atan2(b, a)) + 360) % 360);
  const h1p = hue(b1, a1p);
  const h2p = hue(b2, a2p);
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));
  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;
  let hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
    else hbarp = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
  }
  const T = 1 - 0.17 * Math.cos(rad(hbarp - 30)) + 0.24 * Math.cos(rad(2 * hbarp)) + 0.32 * Math.cos(rad(3 * hbarp + 6)) - 0.2 * Math.cos(rad(4 * hbarp - 63));
  const dTheta = 30 * Math.exp(-(((hbarp - 275) / 25) ** 2));
  const Cbarp7 = Cbarp ** 7;
  const RC = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + 25 ** 7));
  const SL = 1 + (0.015 * (Lbarp - 50) ** 2) / Math.sqrt(20 + (Lbarp - 50) ** 2);
  const SC = 1 + 0.045 * Cbarp;
  const SH = 1 + 0.015 * Cbarp * T;
  const RT = -Math.sin(rad(2 * dTheta)) * RC;
  const l = dLp / SL;
  const c = dCp / SC;
  const h = dHp / SH;
  return Math.sqrt(l * l + c * c + h * h + RT * c * h);
}

// ── CSS ──────────────────────────────────────────────────────────────────────────────────────────────

const norm = (selector: string) => selector.replace(/\s+/g, " ").replace(/'/g, '"').trim();

/**
 * The custom properties declared in each top-level rule whose selector is one of `selectors` (comments
 * stripped; rules inside at-rules such as @theme and @layer are not read). A selector that is missing is
 * left out of the map. Later declarations win, as in the cascade.
 */
export function parseBlocks(css: string, selectors: readonly string[]): Map<string, Map<string, string>> {
  const wanted = new Set(selectors.map(norm));
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = new Map<string, Map<string, string>>();
  let depth = 0;
  let start = 0;
  let prelude = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{") {
      if (depth === 0) {
        prelude = norm(text.slice(start, i));
        start = i + 1;
      }
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth < 0) throw new Error("color:check: unbalanced } in the CSS");
      if (depth === 0) {
        if (wanted.has(prelude)) {
          const decls = out.get(prelude) ?? new Map<string, string>();
          for (const part of text.slice(start, i).split(";")) {
            const m = /^\s*(--[\w-]+)\s*:\s*([\s\S]*?)\s*$/.exec(part);
            if (m) decls.set(m[1]!, m[2]!);
          }
          out.set(prelude, decls);
        }
        start = i + 1;
      }
    } else if (ch === ";" && depth === 0) {
      start = i + 1; // a top-level statement such as @import
    }
  }
  if (depth !== 0) throw new Error("color:check: unbalanced { in the CSS");
  return out;
}

const VAR_RE = /^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]+))?\)$/;

/**
 * The computed custom properties of a scope, as CSS resolves them: the selectors of one level match the same element, so their
 * declarations merge (later selectors win) and each var() resolves against that element's own declarations first and then against what it
 * inherits from the level above. A child level that does not redeclare an alias inherits the parent's resolved value (A.1: `--panel`
 * stays the card colour inside the panel unless the panel redeclares it, which it does).
 */
export function resolveScope(blocks: Map<string, Map<string, string>>, levels: readonly (readonly string[])[]): Map<string, string> {
  let computed = new Map<string, string>();
  for (const selectors of levels) {
    const declared = new Map<string, string>();
    for (const selector of selectors) for (const [name, value] of blocks.get(norm(selector)) ?? []) declared.set(name, value);
    const parent = computed;
    const done = new Map<string, string | null>();
    const resolve = (name: string, seen: Set<string>): string | null => {
      if (!declared.has(name)) return parent.get(name) ?? null;
      if (done.has(name)) return done.get(name)!;
      if (seen.has(name)) return null; // a cycle: invalid at computed-value time
      seen.add(name);
      const raw = declared.get(name)!;
      const m = VAR_RE.exec(raw);
      const value = m ? resolve(m[1]!, seen) ?? (m[2] !== undefined ? m[2].trim() : null) : raw;
      seen.delete(name);
      done.set(name, value);
      return value;
    };
    const next = new Map(parent);
    for (const name of declared.keys()) {
      const v = resolve(name, new Set());
      if (v === null) next.delete(name);
      else next.set(name, v);
    }
    computed = next;
  }
  return computed;
}

// ── The check ────────────────────────────────────────────────────────────────────────────────────────

export type Verdict = "ok" | "FAIL" | "exempt";

export interface CheckLine {
  check: "contrast" | "vision" | "coverage" | "blocks";
  scope: string;
  verdict: Verdict;
  /** `--ink on --bg` for a contrast line, `--ai against --ink, tritanopia` for a vision line, the token for a coverage line, the selector for a blocks line. */
  pair: string;
  /** The colours as hex when both were read: `#1F1B16 on #F3EEE3`. */
  colours?: string;
  /** The contrast ratio. */
  ratio?: number;
  /** The CIEDE2000 difference of a vision line, between the two colours as the simulation shows them. */
  deltaE?: number;
  /** The least ratio the pair needs; absent for an exemption. */
  limit?: number;
  /** `text`, `large`, `non-text` or `exempt` for a contrast line. */
  need?: Need | "exempt";
  /** The use (a pair), the reason (an exemption) or what is wrong. */
  note: string;
}

export interface CheckResult {
  lines: CheckLine[];
  failures: number;
  /** The vision line with the least difference, or null when no vision line was made. */
  smallestVision: { de: number; scope: string; token: string; kind: Deficiency } | null;
}

export interface CheckSpec {
  blocks?: readonly string[];
  pairs?: readonly Pair[];
  exempt?: readonly Exempt[];
  unpaired?: Readonly<Record<string, string>>;
  /** The tokens --ai is compared with under the colour-vision simulations (VISION_TOKENS); an empty list switches the check off. */
  vision?: readonly string[];
}

const fix = (n: number, d = 2) => n.toFixed(d);
const applies = (where: ScopeKind | undefined, scope: Scope) => where === undefined || where === scope.kind;

/** A token's colour in a scope, or why it has none. */
function colourOf(token: string, values: Map<string, string>): { rgb: Rgb | null; error?: string } {
  const raw = values.get(token);
  if (raw === undefined) return { rgb: null, error: `${token} is not declared in this scope` };
  const rgb = parseHex(raw);
  if (!rgb) return { rgb: null, error: `${token} is ${raw}, not a #hex colour` };
  return { rgb };
}

/** Runs the contrast and coverage checks on a stylesheet's text. */
export function runColorCheck(css: string, spec: CheckSpec = {}): CheckResult {
  const blockList = spec.blocks ?? BLOCKS;
  const pairList = spec.pairs ?? PAIRS;
  const exemptList = spec.exempt ?? EXEMPT;
  const unpaired = spec.unpaired ?? UNPAIRED;
  const visionTokens = spec.vision ?? VISION_TOKENS;
  const lines: CheckLine[] = [];
  let smallestVision: CheckResult["smallestVision"] = null;
  const parsed = parseBlocks(css, blockList);
  for (const b of blockList) {
    if (!parsed.has(norm(b))) lines.push({ check: "blocks", scope: b, verdict: "FAIL", pair: b, note: `no top-level ${b} block in the stylesheet` });
  }
  const resolved: Map<string, string>[] = [];

  for (const scope of scopesOf(blockList)) {
    const values = resolveScope(parsed, scope.levels);
    resolved.push(values);
    const rows: { fg: string; bg: string; need: Need | "exempt"; min: number | null; note: string }[] = [
      ...pairList.filter((p) => applies(p.where, scope)).map((p) => ({ fg: p.fg, bg: p.bg, need: p.need, min: MINIMUM[p.need], note: p.use })),
      ...exemptList.filter((e) => applies(e.where, scope)).map((e) => ({ fg: e.fg, bg: e.bg, need: "exempt" as const, min: null, note: e.reason })),
    ];
    for (const row of rows) {
      const pair = `${row.fg} on ${row.bg}`;
      const fg = colourOf(row.fg, values);
      const bg = colourOf(row.bg, values);
      if (!fg.rgb || !bg.rgb) {
        lines.push({ check: "contrast", scope: scope.name, verdict: "FAIL", pair, need: row.need, note: fg.error ?? bg.error ?? "" });
        continue;
      }
      const ratio = contrastRatio(fg.rgb, bg.rgb);
      const colours = `${toHex(fg.rgb)} on ${toHex(bg.rgb)}`;
      if (row.min === null) {
        lines.push({ check: "contrast", scope: scope.name, verdict: "exempt", pair, colours, ratio, need: "exempt", note: row.note });
      } else {
        lines.push({ check: "contrast", scope: scope.name, verdict: ratio >= row.min ? "ok" : "FAIL", pair, colours, ratio, limit: row.min, need: row.need, note: row.note });
      }
    }

    // (2) Colour vision: --ai against each text colour, as each deficiency shows both.
    const ai = colourOf("--ai", values);
    for (const token of visionTokens) {
      const other = colourOf(token, values);
      if (!ai.rgb || !other.rgb) {
        lines.push({ check: "vision", scope: scope.name, verdict: "FAIL", pair: `--ai against ${token}`, note: ai.error ?? other.error ?? "" });
        continue;
      }
      for (const kind of DEFICIENCIES) {
        const [seenAi, seenOther] = [simulate(ai.rgb, kind), simulate(other.rgb, kind)];
        const de = ciede2000(toLab(seenAi), toLab(seenOther));
        lines.push({
          check: "vision",
          scope: scope.name,
          verdict: de >= VISION_MIN_DE ? "ok" : "FAIL",
          pair: `--ai against ${token}, ${kind}`,
          deltaE: de,
          limit: VISION_MIN_DE,
          note: `--ai ${toHex(ai.rgb)} is seen as ${toHex(seenAi)} and ${token} ${toHex(other.rgb)} as ${toHex(seenOther)}: delta E ${fix(de, 1)}, needs ${VISION_MIN_DE}`,
        });
        if (!smallestVision || de < smallestVision.de) smallestVision = { de, scope: scope.name, token, kind };
      }
    }
  }

  // Coverage: every custom property of every block is a #hex colour named by a pair, an exemption or UNPAIRED.
  const named = new Set([...pairList, ...exemptList].flatMap((p) => [p.fg, p.bg]));
  const declared = new Set<string>();
  for (const decls of parsed.values()) for (const [name] of decls) declared.add(name);
  for (const name of [...declared].sort()) {
    const why = unpaired[name];
    const notHex = resolved.map((v) => v.get(name)).find((v) => v !== undefined && parseHex(v) === null);
    if (why) lines.push({ check: "coverage", scope: "all", verdict: "exempt", pair: name, note: why });
    else if (notHex !== undefined) lines.push({ check: "coverage", scope: "all", verdict: "FAIL", pair: name, note: `${name} is ${notHex}, not a #hex colour` });
    else if (!named.has(name)) lines.push({ check: "coverage", scope: "all", verdict: "FAIL", pair: name, note: `${name} is in no pair, exemption or UNPAIRED entry` });
  }

  return { lines, failures: lines.filter((l) => l.verdict === "FAIL").length, smallestVision };
}

const COLUMNS = { scope: 36, pair: 28, colours: 22, ratio: 6, limit: 5, need: 8 } as const;

/** The table's header line, in the columns `formatLine()` writes. */
export function headerLine(): string {
  return ["result", "scope".padEnd(COLUMNS.scope), "pair".padEnd(COLUMNS.pair), "colours".padEnd(COLUMNS.colours), "ratio".padStart(COLUMNS.ratio), "limit".padStart(COLUMNS.limit), "need".padEnd(COLUMNS.need), "use"].join("  ");
}

/**
 * One table line: result, scope, pair, the colours, the ratio, the limit, the need and the note; a vision, coverage or blocks line has no
 * ratio and prints its pair and its note.
 */
export function formatLine(line: CheckLine): string {
  const result = line.verdict.padEnd(6);
  if (line.ratio === undefined) return `${result}  ${line.scope.padEnd(COLUMNS.scope)}  ${line.pair}: ${line.note}`;
  const cols = [
    line.scope.padEnd(COLUMNS.scope),
    line.pair.padEnd(COLUMNS.pair),
    (line.colours ?? "").padEnd(COLUMNS.colours),
    fix(line.ratio).padStart(COLUMNS.ratio),
    (line.limit === undefined ? "" : fix(line.limit, 1)).padStart(COLUMNS.limit),
    (line.need ?? "").padEnd(COLUMNS.need),
    line.note,
  ];
  return `${result}  ${cols.join("  ")}`;
}

export function summaryLine(result: CheckResult): string {
  const n = result.lines.length;
  const exempt = result.lines.filter((l) => l.verdict === "exempt").length;
  const v = result.smallestVision;
  const smallest = v ? `; smallest colour-vision delta E ${fix(v.de, 1)} (${v.scope}, --ai against ${v.token}, ${v.kind})` : "";
  return `color:check: ${n} lines, ${result.failures} failed, ${exempt} exempt${smallest}`;
}

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_CSS = path.join(REPO, "app", "globals.css");
export const USAGE = "Usage: npm run color:check [-- --css FILE]   (default app/globals.css)\nExit 0 every pair passed, 1 a failed pair or an unreadable stylesheet, 2 a usage error.";

/** The CLI: 0 every check passed, 1 a failure or an unreadable stylesheet, 2 a usage error. */
export function main(argv: readonly string[] = process.argv.slice(2), out: (line: string) => void = console.log, err: (line: string) => void = console.error): number {
  let file = DEFAULT_CSS;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--css" && argv[i + 1] !== undefined) file = path.resolve(argv[++i]!);
    else if (a === "--help" || a === "-h") {
      out(USAGE);
      return 0;
    } else {
      err(`color:check: unknown argument ${a}\n${USAGE}`);
      return 2;
    }
  }
  let css: string;
  try {
    css = fs.readFileSync(file, "utf8");
  } catch {
    err(`color:check: cannot read ${file}`);
    return 1;
  }
  let result: CheckResult;
  try {
    result = runColorCheck(css);
  } catch (e) {
    err(e instanceof Error ? e.message : String(e));
    return 1;
  }
  out(headerLine());
  for (const line of result.lines) out(formatLine(line));
  out(summaryLine(result));
  return result.failures === 0 ? 0 : 1;
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exitCode = main();
