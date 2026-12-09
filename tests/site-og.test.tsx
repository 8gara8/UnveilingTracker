// The share previews (SPEC section 7 "Share previews", section 6 route table; section 7 "Site tests": "share-preview routes are static" and
// "what each share-preview route passes to ImageResponse holds no text but the wordmark, the field code, the pips and the date"). Vitest in the
// node environment. `next/og` is replaced by a fake `ImageResponse` that keeps the element and options each route passes it, so the card's
// tree is read as data; a second block renders the real thing (satori and resvg run in Node, offline) and reads the PNG's header. Content is
// the sample (fixtures/site-content/), the empty folder, and a temporary copy of the sample for a finding a correction refiles. The colours
// the card names as hex are compared with Appendix A.1's tokens in app/globals.css, the two fonts are read from assets/og/ and checked to be
// the static weights the spec names (the README's hashes, command line, wordmark size and the name records it describes are checked against
// the files, and assets/og/setnames.py run on the committed instance gives the same bytes where python3 and fontTools exist), and every file
// of the share-preview code is scanned for the dash rule.
//
// New for this project; Cyber has no counterpart.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as ogBriefRoute from "@/app/og/brief/[date]/route";
import * as ogFindingRoute from "@/app/og/findings/[id]/route";
import * as ogIssueRoute from "@/app/og/issues/[id]/route";
import * as ogLearnRoute from "@/app/og/learn/[id]/route";
import {
  FONT_MONO, FONT_WORDMARK, OG_COLOURS, OG_FONT_FILES, OG_SIZE, OG_TOKEN, briefCard, briefPreview, findingCard, findingPreview, issueCard, issuePreview,
  leadFinding, learnCard, learnPreview, ogFonts, type OgColour,
} from "@/app/og/card";
import { LADDER_BAR_WIDTH_PX, LADDER_GAP_PX, LADDER_STEP_COUNT, LADDER_STEP_PX } from "@/components/finding/ladder-geometry";
import { loadContent } from "@/lib/content";
import { isDayFile, type Brief, type DayFile } from "@/lib/schema/brief";
import { SITE_NAME } from "@/lib/site";
import { briefByDate, filedFindingById } from "@/lib/site-data";
import { FIELD_CODE_OF, RUNGS, SIGNIFICANCE_INFO } from "@/lib/vocab";
import { parseBlocks } from "@/scripts/color-check";
import { R2_IDS } from "@/fixtures/src/site-r2";
import { offlineGuard } from "@/tests/setup/offline";
import {
  EMPTY_CONTENT_DIR, SITE_CONTENT_DIR, copyContent, params, repoPath, restoreSiteEnv, setSiteEnv, sourceFiles,
} from "@/tests/helpers/site-render";

// The fake: it keeps each element and options pair, and answers a response so a route's `GET` returns as it does under Next.
const made = vi.hoisted(() => [] as { element: unknown; options: Record<string, unknown> }[]);
vi.mock("next/og", () => ({
  ImageResponse: class extends Response {
    constructor(element: unknown, options: Record<string, unknown>) {
      super("png", { headers: { "content-type": "image/png" } });
      made.push({ element, options });
    }
  },
}));

const quiet = { fresh: true, log: () => {} } as const;
const SAMPLE = loadContent(SITE_CONTENT_DIR, quiet);
const REQUEST = new Request("https://made-up.example/og");

afterEach(() => {
  restoreSiteEnv();
  made.length = 0;
});

// ── Reading a card as data ───────────────────────────────────────────────────────────────────────

interface El {
  type: unknown;
  props: { children?: unknown; style?: Record<string, unknown>; [name: string]: unknown };
}

/** Every element of a card, and every text it holds, in order. A function component or a fragment shows up as a non-string `type`. */
function readTree(root: unknown): { elements: El[]; texts: string[] } {
  const elements: El[] = [];
  const texts: string[] = [];
  const walk = (node: unknown): void => {
    if (node === null || node === undefined || typeof node === "boolean") return;
    if (typeof node === "string" || typeof node === "number") {
      texts.push(String(node));
      return;
    }
    if (Array.isArray(node)) return node.forEach(walk);
    const el = node as El;
    elements.push(el);
    walk(el.props.children);
  };
  walk(root);
  return { elements, texts };
}

/** What a route passes to `ImageResponse` for one request. */
async function drawn(route: "finding" | "brief" | "issue" | "learn", value: string): Promise<{ elements: El[]; texts: string[]; options: Record<string, unknown> }> {
  made.length = 0;
  const res =
    route === "finding" ? await ogFindingRoute.GET(REQUEST, params({ id: value }))
    : route === "issue" ? await ogIssueRoute.GET(REQUEST, params({ id: value }))
    : route === "learn" ? await ogLearnRoute.GET(REQUEST, params({ id: value }))
    : await ogBriefRoute.GET(REQUEST, params({ date: value }));
  expect(res.status).toBe(200);
  expect(made).toHaveLength(1);
  return { ...readTree(made[0]!.element), options: made[0]!.options };
}

const attr = (elements: El[], name: string): string[] => elements.filter((e) => name in e.props).map((e) => String(e.props[name]));

/** What each pip of a card is painted with, in order: a filled pip is an ink disc, an empty one an ink ring on nothing (A.3), so the paint is read as well as `data-pip`. */
const pipPaints = (elements: El[]) =>
  elements.filter((e) => "data-pip" in e.props).map((e) => ({ pip: String(e.props["data-pip"]), background: e.props.style?.background, border: String(e.props.style?.border ?? "").split(" ").at(-1) }));
/** The paints a row of pips (`data-pip` values) must have. */
const paintsOf = (pips: string[]) => pips.map((pip) => ({ pip, background: pip === "filled" ? OG_COLOURS.ink : "transparent", border: OG_COLOURS.ink }));

// ── The colours ──────────────────────────────────────────────────────────────────────────────────

describe("the card's colours (next/og cannot read CSS variables)", () => {
  const CSS = fs.readFileSync(repoPath("app", "globals.css"), "utf8");
  const root = parseBlocks(CSS, [":root"]).get(":root")!;

  it("each literal hex value equals the Appendix A.1 token it names, in :root of app/globals.css", () => {
    const names = Object.keys(OG_COLOURS) as OgColour[];
    expect(names.sort()).toEqual(Object.keys(OG_TOKEN).sort());
    for (const name of names) {
      expect(OG_TOKEN[name], name).toMatch(/^--[a-z0-9-]+$/);
      expect(root.get(OG_TOKEN[name]), `${name} is ${OG_TOKEN[name]}`).toBe(OG_COLOURS[name]);
    }
    expect(new Set(Object.values(OG_TOKEN)).size).toBe(names.length); // no two colours name one token
  });

  it("the card's file names every token it uses in its header, and holds no other hex value", () => {
    const text = fs.readFileSync(repoPath("app", "og", "card.tsx"), "utf8");
    const header = text.slice(0, text.indexOf("import "));
    // The header writes the five rung tokens as one range, "--rung-0 to --rung-4", so the three between are covered by it.
    for (const token of Object.values(OG_TOKEN)) expect(header, token).toContain(/^--rung-[123]$/.test(token) ? "--rung-0 to --rung-4" : token);
    for (const value of Object.values(OG_COLOURS)) expect(header, value).toContain(value);
    const code = text.slice(text.indexOf("import ")).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    const hexes = [...code.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0]);
    expect(new Set(hexes)).toEqual(new Set(Object.values(OG_COLOURS)));
  });

  it("the paper's tokens the card uses sit where the spec puts them, and the accent is not among them (gold means AI)", () => {
    expect(Object.values(OG_TOKEN)).not.toContain("--ai");
    expect(Object.values(OG_TOKEN)).not.toContain("--ai-ink");
    expect(OG_COLOURS.bg).toBe("#f3eee3");
    expect(OG_COLOURS.ink).toBe("#1f1b16");
    expect([OG_COLOURS.rung0, OG_COLOURS.rung1, OG_COLOURS.rung2, OG_COLOURS.rung3, OG_COLOURS.rung4]).toEqual(["#d8d2c4", "#b9c4b5", "#8fae99", "#5f8f73", "#2f6f4f"]);
  });
});

// ── The fonts ────────────────────────────────────────────────────────────────────────────────────

/** The sfnt table directory of a font file: tag to [offset, length]. */
function tables(bytes: Uint8Array): Map<string, [number, number]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Map<string, [number, number]>();
  for (let i = 0; i < view.getUint16(4); i++) {
    const at = 12 + 16 * i;
    out.set(String.fromCharCode(...bytes.slice(at, at + 4)), [view.getUint32(at + 8), view.getUint32(at + 12)]);
  }
  return out;
}

/** True when a format 4 (Basic Multilingual Plane) cmap of the font maps `code` to a glyph. */
function hasGlyph(bytes: Uint8Array, code: number): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [cmap] = tables(bytes).get("cmap")!;
  for (let i = 0; i < view.getUint16(cmap + 2); i++) {
    const record = cmap + 4 + 8 * i;
    const sub = cmap + view.getUint32(record + 4);
    if (view.getUint16(sub) !== 4) continue;
    const segs = view.getUint16(sub + 6) / 2;
    const ends = sub + 14;
    const starts = ends + segs * 2 + 2;
    const deltas = starts + segs * 2;
    const offsets = deltas + segs * 2;
    for (let s = 0; s < segs; s++) {
      if (code > view.getUint16(ends + 2 * s) || code < view.getUint16(starts + 2 * s)) continue;
      const range = view.getUint16(offsets + 2 * s);
      if (range === 0) return ((code + view.getUint16(deltas + 2 * s)) & 0xffff) !== 0;
      const glyph = view.getUint16(offsets + 2 * s + range + 2 * (code - view.getUint16(starts + 2 * s)));
      return glyph !== 0;
    }
  }
  return false;
}

describe("the fonts (SPEC section 7: Newsreader 600 and IBM Plex Mono 500 as TTF files under assets/og/)", () => {
  it("both are committed, and ogFonts() reads them as the two weights, once", async () => {
    expect(OG_FONT_FILES.map((f) => [f.name, f.file, f.weight])).toEqual([
      [FONT_WORDMARK, "Newsreader-SemiBold.ttf", 600],
      [FONT_MONO, "IBMPlexMono-Medium.ttf", 500],
    ]);
    const fonts = await ogFonts();
    expect(fonts.map((f) => [f.name, f.weight, f.style])).toEqual([[FONT_WORDMARK, 600, "normal"], [FONT_MONO, 500, "normal"]]);
    expect(await ogFonts()).toBe(fonts); // one read
    for (const f of fonts) expect(f.data.byteLength).toBeGreaterThan(50_000);
  });

  it("each is a static TrueType file at the weight in its name: no variable table, the OS/2 weight class 600 and 500", () => {
    const WEIGHT = new Map([["Newsreader-SemiBold.ttf", 600], ["IBMPlexMono-Medium.ttf", 500]]);
    for (const { file } of OG_FONT_FILES) {
      const bytes = new Uint8Array(fs.readFileSync(repoPath("assets", "og", file)));
      expect([...bytes.slice(0, 4)], file).toEqual([0, 1, 0, 0]); // TrueType outlines: satori cannot read WOFF2
      const t = tables(bytes);
      expect(t.has("fvar"), `${file}: a variable font`).toBe(false);
      expect(t.has("glyf"), file).toBe(true);
      const [os2] = t.get("OS/2")!;
      expect(new DataView(bytes.buffer, bytes.byteOffset).getUint16(os2 + 4), file).toBe(WEIGHT.get(file));
    }
  });

  it("both fonts hold every character the card can print: the wordmark, the field codes, digits and the hyphen", () => {
    const bytes = (file: string) => new Uint8Array(fs.readFileSync(repoPath("assets", "og", file)));
    const newsreader = bytes("Newsreader-SemiBold.ttf");
    const plex = bytes("IBMPlexMono-Medium.ttf");
    for (const ch of SITE_NAME) expect(hasGlyph(newsreader, ch.codePointAt(0)!), `Newsreader: ${JSON.stringify(ch)}`).toBe(true);
    const mono = [...Object.values(FIELD_CODE_OF).map((c) => c.toUpperCase()).join(""), ..."0123456789-"];
    for (const ch of new Set(mono)) expect(hasGlyph(plex, ch.codePointAt(0)!), `Plex Mono: ${JSON.stringify(ch)}`).toBe(true);
    expect(hasGlyph(plex, "é".codePointAt(0)!)).toBe(true); // the reader does work: a glyph that exists is found
    expect(hasGlyph(plex, 0x4e2d)).toBe(false); // and one that does not is not
  });

  it("each font's licence and the README that records its source sit beside it", () => {
    for (const file of ["OFL-Newsreader.txt", "OFL-IBMPlexMono.txt"]) {
      const text = fs.readFileSync(repoPath("assets", "og", file), "utf8");
      expect(text, file).toContain("SIL OPEN FONT LICENSE Version 1.1");
      expect(text, file).toMatch(/^Copyright /);
    }
    const readme = fs.readFileSync(repoPath("assets", "og", "README.md"), "utf8");
    expect(readme).toMatch(/google\/fonts, at commit `[0-9a-f]{40}`/);
    const commit = /commit `([0-9a-f]{40})`/.exec(readme)![1]!;
    expect(readme).toContain(`https://raw.githubusercontent.com/google/fonts/${commit}/ofl/newsreader/Newsreader%5Bopsz,wght%5D.ttf`);
    expect(readme).toContain(`https://raw.githubusercontent.com/google/fonts/${commit}/ofl/ibmplexmono/IBMPlexMono-Medium.ttf`);
    expect(readme).toContain("fontTools.varLib.instancer");
    expect(readme).toContain("wght=600");
  });
});

/** A font's name table: [platform, name ID] to the string (platform 3 is UTF-16BE, platform 1 Mac Roman, which is ASCII here). */
function nameRecords(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [table] = tables(bytes).get("name")!;
  const count = view.getUint16(table + 2);
  const strings = table + view.getUint16(table + 4);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    const at = table + 6 + 12 * i;
    const [platform, , , nameId, length, offset] = [0, 2, 4, 6, 8, 10].map((o) => view.getUint16(at + o)) as [number, number, number, number, number, number];
    const raw = bytes.slice(strings + offset, strings + offset + length);
    out.set(`${platform}:${nameId}`, platform === 3 ? new TextDecoder("utf-16be").decode(raw) : new TextDecoder("latin1").decode(raw));
  }
  return out;
}

const sha256 = (bytes: Uint8Array | Buffer): string => createHash("sha256").update(bytes).digest("hex");

describe("the fonts' record (assets/og/README.md): the figures and the command it gives can be checked", () => {
  const readme = fs.readFileSync(repoPath("assets", "og", "README.md"), "utf8");
  const NEWSREADER = repoPath("assets", "og", "Newsreader-SemiBold.ttf");
  const SETNAMES = repoPath("assets", "og", "setnames.py");

  it("the sha256 the README gives for each committed font is the file's own", () => {
    expect(readme).toContain(sha256(fs.readFileSync(NEWSREADER))); // the instance, after setnames.py
    expect(readme).toContain(sha256(fs.readFileSync(repoPath("assets", "og", "IBMPlexMono-Medium.ttf")))); // copied unchanged
  });

  it("setnames.py is committed, the README's command line names it, and it sets what the README says it sets", () => {
    const script = fs.readFileSync(SETNAMES, "utf8");
    expect(readme).toContain("python3 assets/og/setnames.py inst.ttf Newsreader-SemiBold.ttf");
    expect(readme).toContain("python3 -m fontTools.varLib.instancer 'Newsreader[opsz,wght].ttf' wght=600 opsz=48 --no-recalc-timestamp -o inst.ttf");
    for (const value of ["Newsreader", "SemiBold", "1.003;PROD;Newsreader-SemiBold", "Newsreader SemiBold", "Newsreader-SemiBold"]) expect(script, value).toContain(`"${value}"`);
    expect(script).toContain("DROPPED = (16, 17, 18, 25)");
    expect(script).toContain("FIRST_AXIS_NAME = 256");
    expect(script).toContain('del font["STAT"]');
    expect(script).toContain("recalcTimestamp=False"); // so a rerun keeps the file's own date
    expect(script).toMatch(/table\.setName\(value, name_id, 3, 1, 0x409\)/); // the Windows records
    expect(script).toMatch(/table\.setName\(value, name_id, 1, 0, 0\)/); // and the Macintosh records
    // The README says the same in prose.
    expect(readme).toContain("(3, 1, 0x409)");
    expect(readme).toContain("(1, 0, 0)");
    expect(readme).toContain("16, 17, 18,\n25 and every one from 256 up");
  });

  it("the committed instance carries exactly the names the script sets, in the Windows and Macintosh records, and none of the axes' names", () => {
    const names = nameRecords(new Uint8Array(fs.readFileSync(NEWSREADER)));
    const want: [number, string][] = [[1, "Newsreader"], [2, "SemiBold"], [3, "1.003;PROD;Newsreader-SemiBold"], [4, "Newsreader SemiBold"], [6, "Newsreader-SemiBold"]];
    for (const [id, value] of want) for (const platform of [3, 1]) expect(names.get(`${platform}:${id}`), `platform ${platform}, name ${id}`).toBe(value);
    for (const key of names.keys()) {
      const id = Number(key.split(":")[1]);
      expect([16, 17, 18, 25].includes(id) || id >= 256, `name record ${key} should be gone`).toBe(false);
    }
    // The licence and the credit records are the upstream's, kept.
    expect(names.get("3:0")).toMatch(/^Copyright 2020 The Newsreader Project Authors/);
    expect(names.get("3:13")).toContain("SIL Open Font License, Version 1.1");
  });

  it("the README's wordmark size is the size the card draws it at", () => {
    const wordmark = readTree(findingCard({ field: "biology", significance: "major", rung: "checked", date: "2026-10-07" })).elements.find((e) => e.props.children === SITE_NAME)!;
    const px = (wordmark.props.style as { fontSize: number }).fontSize;
    expect(/previews draw at (\d+) px/.exec(readme)?.[1]).toBe(String(px));
  });

  // The instancer needs the variable file (a download), so the whole command cannot run offline; the script alone can: on its own output it
  // changes nothing, byte for byte. Skipped where python3 or fontTools is missing.
  const hasFontTools = (() => {
    try {
      execFileSync("python3", ["-I", "-c", "import fontTools"], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  })();

  it.skipIf(!hasFontTools)("setnames.py run on the committed instance gives the same bytes, and refuses a wrong argument count", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ut-setnames-"));
    try {
      const out = path.join(dir, "again.ttf");
      execFileSync("python3", ["-I", SETNAMES, NEWSREADER, out], { stdio: "pipe" });
      expect(sha256(fs.readFileSync(out))).toBe(sha256(fs.readFileSync(NEWSREADER)));
      let status = 0;
      try {
        execFileSync("python3", ["-I", SETNAMES], { stdio: "pipe" });
      } catch (e) {
        status = (e as { status: number }).status;
      }
      expect(status).toBe(2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// ── The routes ───────────────────────────────────────────────────────────────────────────────────

describe("the routes are static (SPEC section 6: force-static, generateStaticParams, dynamicParams false)", () => {
  const ROUTES = [ogFindingRoute, ogBriefRoute, ogIssueRoute, ogLearnRoute];

  it("all four export force-static and dynamicParams false, and nothing else a route may not export", () => {
    for (const route of ROUTES) {
      expect(route.dynamic).toBe("force-static");
      expect(route.dynamicParams).toBe(false);
      expect(Object.keys(route).sort()).toEqual(["GET", "dynamic", "dynamicParams", "generateStaticParams"]);
    }
  });

  it("generateStaticParams gives each valid finding, brief or day file, issue and Learn piece of the sample", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(ogFindingRoute.generateStaticParams()).toEqual(SAMPLE.findings.map((f) => ({ id: f.id })));
    expect(ogBriefRoute.generateStaticParams()).toEqual(SAMPLE.briefs.map((b) => ({ date: b.date })));
    expect(ogIssueRoute.generateStaticParams()).toEqual(SAMPLE.issues.map((i) => ({ id: i.id })));
    expect(ogLearnRoute.generateStaticParams()).toEqual(SAMPLE.learn.map((p) => ({ id: p.id })));
    expect(SAMPLE.briefs.filter(isDayFile)).toHaveLength(R2_IDS.dayFileDates.length);
    expect(ogBriefRoute.generateStaticParams().map((p) => p.date)).toContain(R2_IDS.newestDate); // a day file has a card
    expect(SAMPLE.issues).toHaveLength(3);
    expect(SAMPLE.learn).toHaveLength(3);
  });

  it("the empty folder has no params, so nothing is built", () => {
    setSiteEnv({ dir: EMPTY_CONTENT_DIR });
    for (const route of ROUTES) expect(route.generateStaticParams()).toEqual([]);
  });

  it("an id or date the loader does not have answers 404 and draws nothing", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    for (const res of [
      await ogFindingRoute.GET(REQUEST, params({ id: "bio-2099-0001" })),
      await ogBriefRoute.GET(REQUEST, params({ date: "2099-01-01" })),
      await ogIssueRoute.GET(REQUEST, params({ id: "no-such-issue" })),
      await ogLearnRoute.GET(REQUEST, params({ id: "no-such-piece" })),
    ]) {
      expect(res.status).toBe(404);
    }
    expect(made).toEqual([]);
  });

  it("each route passes ImageResponse 1200 x 630 and the two fonts, and answers a PNG", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const id = SAMPLE.findings[0]!.id;
    for (const [route, value] of [["finding", id], ["brief", SAMPLE.briefs[0]!.date], ["issue", SAMPLE.issues[0]!.id], ["learn", SAMPLE.learn[0]!.id]] as const) {
      const { options } = await drawn(route, value);
      expect(options).toMatchObject({ width: 1200, height: 630 });
      expect(OG_SIZE).toEqual({ width: 1200, height: 630 });
      expect((options.fonts as { name: string; weight: number }[]).map((f) => [f.name, f.weight])).toEqual([[FONT_WORDMARK, 600], [FONT_MONO, 500]]);
    }
    const res = await ogFindingRoute.GET(REQUEST, params({ id }));
    expect(res.headers.get("content-type")).toBe("image/png");
    for (const res of [await ogIssueRoute.GET(REQUEST, params({ id: SAMPLE.issues[0]!.id })), await ogLearnRoute.GET(REQUEST, params({ id: SAMPLE.learn[0]!.id }))]) {
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
    }
  });
});

// ── What the card holds ──────────────────────────────────────────────────────────────────────────

describe("a finding's card holds only the wordmark, the field code, the pips, the ladder bar and the date", () => {
  it("for every finding of the sample the text is exactly the wordmark, the field code as filed and first_published, and no image or label", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    for (const { id } of SAMPLE.findings) {
      const filed = filedFindingById(SAMPLE, id)!;
      const { elements, texts } = await drawn("finding", id);
      expect([...texts].sort(), id).toEqual([SITE_NAME, FIELD_CODE_OF[filed.field].toUpperCase(), filed.first_published].sort());
      expect(texts.every((t) => !/[●○]/.test(t)), `${id}: a pip is a shape, not a character`).toBe(true);
      // Plain host elements only: nothing that draws an image, a link, a title or a label.
      expect(new Set(elements.map((e) => e.type)), id).toEqual(new Set(["div"]));
      for (const forbidden of ["src", "alt", "title", "href", "aria-label", "role", "dangerouslySetInnerHTML"]) expect(attr(elements, forbidden), `${id}: ${forbidden}`).toEqual([]);
    }
  });

  it("the date is in digits, YYYY-MM-DD, and is the finding's first_published (not its first brief)", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const history = SAMPLE.findings.find((f) => f.history && f.first_brief !== f.first_published)!;
    expect(history, "the sample has a history entry whose first brief is not its publication date").toBeDefined();
    const { texts } = await drawn("finding", history.id);
    expect(texts).toContain(history.first_published);
    expect(texts).not.toContain(history.first_brief);
    for (const f of SAMPLE.findings) expect(f.first_published).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("the pips are four shapes, as many filled as the significance's rank", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    for (const f of SAMPLE.findings) {
      const filed = filedFindingById(SAMPLE, f.id)!;
      const { elements } = await drawn("finding", f.id);
      const pips = attr(elements, "data-pip");
      expect(pips, f.id).toHaveLength(4);
      expect(pips.filter((p) => p === "filled"), f.id).toHaveLength(SIGNIFICANCE_INFO[filed.significance].rank);
      expect([...SIGNIFICANCE_INFO[filed.significance].pips].map((c) => (c === "●" ? "filled" : "empty")), f.id).toEqual(pips);
      expect(pipPaints(elements), `${f.id}: a filled pip is an ink disc and an empty one a ring`).toEqual(paintsOf(pips));
    }
    // The sample holds every significance, so the loop above saw each count.
    expect(new Set(SAMPLE.findings.map((f) => f.significance))).toEqual(new Set(["landmark", "major", "notable", "watch"]));
  });

  it("the ladder bar has five steps filled up to the rung, and Disputed and Retracted draw one brick block in its place", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const seen = new Set<string>();
    for (const f of SAMPLE.findings) {
      const filed = filedFindingById(SAMPLE, f.id)!;
      const { elements } = await drawn("finding", f.id);
      seen.add(filed.rung);
      const steps = attr(elements, "data-step");
      const ladder = attr(elements, "data-ladder");
      if (filed.rung === "disputed" || filed.rung === "retracted") {
        expect(ladder, f.id).toEqual(["fell"]);
        expect(steps, f.id).toEqual([]);
        const block = elements.find((e) => e.props["data-ladder"] === "fell")!;
        expect(block.props.style!.background, f.id).toBe(OG_COLOURS.fell);
      } else {
        const at = RUNGS.indexOf(filed.rung);
        expect(ladder, f.id).toEqual(["steps"]);
        expect(steps, f.id).toHaveLength(5);
        expect(steps.filter((s) => s === "filled"), f.id).toHaveLength(at + 1);
        expect(steps.slice(0, at + 1).every((s) => s === "filled"), f.id).toBe(true); // filled from the first step up, none skipped
        const colours = elements.filter((e) => "data-step" in e.props && e.props["data-step"] === "filled").map((e) => e.props.style!.background);
        expect(colours, f.id).toEqual([OG_COLOURS.rung0, OG_COLOURS.rung1, OG_COLOURS.rung2, OG_COLOURS.rung3, OG_COLOURS.rung4].slice(0, at + 1));
      }
    }
    expect(seen.has("disputed") && seen.has("retracted")).toBe(true); // both fell rungs are in the sample
    expect(seen.size).toBeGreaterThanOrEqual(5);
  });

  it("each step's border is the page's: a filled step edges in its own rung colour (border-rung-N), an empty one in --rule-soft", () => {
    const STEP = [OG_COLOURS.rung0, OG_COLOURS.rung1, OG_COLOURS.rung2, OG_COLOURS.rung3, OG_COLOURS.rung4];
    for (const rung of RUNGS) {
      const at = RUNGS.indexOf(rung);
      const steps = readTree(findingCard({ field: "biology", significance: "major", rung, date: "2026-10-07" })).elements.filter((e) => "data-step" in e.props);
      expect(steps, rung).toHaveLength(5);
      steps.forEach((step, i) => {
        const { border, background } = step.props.style as { border: string; background: string };
        const m = /^(\d+)px solid (#[0-9a-f]{6})$/.exec(border);
        expect(m, `${rung} step ${i}: ${border}`).not.toBeNull();
        expect(Number(m![1]), `${rung} step ${i}: a border you can see at 1200 px`).toBeGreaterThanOrEqual(2);
        if (i <= at) {
          expect([border.split(" ").at(-1), background], `${rung} step ${i} is filled`).toEqual([STEP[i], STEP[i]]);
        } else {
          expect([border.split(" ").at(-1), background], `${rung} step ${i} is empty`).toEqual([OG_COLOURS.ruleSoft, "transparent"]);
        }
      });
    }
  });

  it("the card is the paper's ground and ink, at the preview's size, with the wordmark in Newsreader and the rest in Plex Mono", () => {
    const { elements } = readTree(findingCard({ field: "biology", significance: "major", rung: "confirmed", date: "2026-10-07" }));
    const root = elements[0]!.props.style!;
    expect(root).toMatchObject({ width: 1200, height: 630, background: OG_COLOURS.bg, color: OG_COLOURS.ink, fontFamily: FONT_MONO });
    const wordmark = elements.find((e) => e.props.children === SITE_NAME)!;
    expect(wordmark.props.style).toMatchObject({ fontFamily: FONT_WORDMARK, fontWeight: 600 });
  });

  it("the ladder bar keeps the page's proportions (the shared geometry file): five steps, its gap to step ratio, a fell block as wide as the bar", () => {
    const steps = readTree(findingCard({ field: "biology", significance: "major", rung: "checked", date: "2026-10-07" })).elements;
    const bar = steps.find((e) => e.props["data-ladder"] === "steps")!.props.style as { gap: number };
    const step = steps.find((e) => "data-step" in e.props)!.props.style as { width: number; height: number };
    expect(step.width).toBe(step.height); // square steps
    expect(bar.gap / step.width).toBeCloseTo(LADDER_GAP_PX / LADDER_STEP_PX, 1);
    expect(steps.filter((e) => "data-step" in e.props)).toHaveLength(LADDER_STEP_COUNT);
    const width = LADDER_STEP_COUNT * step.width + (LADDER_STEP_COUNT - 1) * bar.gap;
    expect(width / step.width).toBeCloseTo(LADDER_BAR_WIDTH_PX / LADDER_STEP_PX, 1);
    for (const rung of ["disputed", "retracted"] as const) {
      const fell = readTree(findingCard({ field: "biology", significance: "major", rung, date: "2026-10-07" })).elements.find((e) => e.props["data-ladder"] === "fell")!;
      expect(fell.props.style, rung).toMatchObject({ width, height: step.height });
    }
  });

  it("a corrected field and significance are drawn as filed on the newest edition (SPEC section 6), as the finding's page reads them", async () => {
    const dir = copyContent();
    const file = path.join(dir, "corrections.json");
    const stored = JSON.parse(fs.readFileSync(file, "utf8")) as { corrections: Record<string, unknown>[] };
    const refile = (id: string, path: string, before: string, after: string) => ({
      id, date: "2026-10-17", finding_id: "bio-2026-0143", edition_date: null, term_id: null, type: "correction", path,
      before: { en: before, zh: null }, after: { en: after, zh: null }, reason: { en: "Refiled for a test.", zh: null },
      source_url: "https://www.meridian-weather-sample.gov/ut-sample/larch-forecast-guidance", trigger: "reader_report", report_id: "R-0001",
    });
    stored.corrections.push(refile("C-0003", "field", "biology", "earth"), refile("C-0004", "significance", "major", "landmark"));
    fs.writeFileSync(file, JSON.stringify(stored, null, 2));
    setSiteEnv({ dir });
    const content = loadContent(dir, quiet);
    expect(filedFindingById(content, "bio-2026-0143")).toMatchObject({ field: "earth", significance: "landmark" });
    const { texts, elements } = await drawn("finding", "bio-2026-0143");
    expect(texts).toContain("EARTH");
    expect(texts).not.toContain("BIO");
    expect(attr(elements, "data-pip").filter((p) => p === "filled")).toHaveLength(4);
  });
});

describe("an edition's card holds only the wordmark, the date and the lead finding's field code and pips", () => {
  it("each edition of the sample, a stored brief or a day file: the date, the lead's code and pips, no ladder, no other text", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(SAMPLE.briefs.some(isDayFile) && SAMPLE.briefs.some((b) => !isDayFile(b))).toBe(true);
    for (const brief of SAMPLE.briefs) {
      const lead = leadFinding(SAMPLE, brief);
      const { elements, texts } = await drawn("brief", brief.date);
      const want = [SITE_NAME, brief.date, ...(lead === null ? [] : [FIELD_CODE_OF[lead.field].toUpperCase()])];
      expect([...texts].sort(), brief.date).toEqual(want.sort());
      expect(attr(elements, "data-ladder"), brief.date).toEqual([]);
      expect(attr(elements, "data-step"), brief.date).toEqual([]);
      const pips = attr(elements, "data-pip");
      expect(pips, brief.date).toHaveLength(lead === null ? 0 : 4);
      if (lead !== null) expect(pips.filter((p) => p === "filled"), brief.date).toHaveLength(SIGNIFICANCE_INFO[lead.significance].rank);
      expect(pipPaints(elements), `${brief.date}: a filled pip is an ink disc and an empty one a ring`).toEqual(paintsOf(pips));
      expect(new Set(elements.map((e) => e.type)), brief.date).toEqual(new Set(["div"]));
      for (const forbidden of ["src", "alt", "title", "href", "aria-label", "role"]) expect(attr(elements, forbidden), `${brief.date}: ${forbidden}`).toEqual([]);
    }
  });

  it("the sample's lead findings: the story's on a Monday, the Lead's first citation with no story, none on a data-only or empty day", () => {
    const lead = (date: string) => leadFinding(SAMPLE, briefByDate(SAMPLE, date)!)?.id ?? null;
    expect(lead("2026-10-12")).toBe("earth-2026-0141"); // the story
    expect(lead("2026-10-13")).toBe("math-2026-0140");
    expect(lead("2026-10-14")).toBe("hum-2026-0148");
    expect(lead("2026-10-18")).toBe("hum-2026-0152"); // no story: the Lead's first citation
    expect(lead("2026-10-15")).toBeNull(); // data only
    expect(lead("2026-10-16")).toBeNull(); // a day with no finding
    expect(lead("2026-10-17")).toBeNull();
  });

  it("a day file's lead is the Breaking finding, else the first of its items, else none; one the loader left out is passed over", () => {
    const lead = (date: string) => leadFinding(SAMPLE, briefByDate(SAMPLE, date)!)?.id ?? null;
    expect(lead(R2_IDS.breakingDate)).toBe(R2_IDS.breaking); // Breaking
    expect(lead("2026-11-03")).toBe((briefByDate(SAMPLE, "2026-11-03") as DayFile).items[0]!.finding_id); // the first of two items
    const empty = SAMPLE.briefs.find((b): b is DayFile => isDayFile(b) && b.breaking === null && b.items.length === 0)!;
    expect(leadFinding(SAMPLE, empty)).toBeNull(); // a day that filed nothing
    // A copy where the other rule would pick differently: the Breaking finding is not the first item, and the first item is not Breaking.
    const day = structuredClone(briefByDate(SAMPLE, "2026-11-03") as DayFile);
    const [first, second] = day.items;
    day.items = [first!, { ...structuredClone(second!), finding_id: R2_IDS.breaking }];
    expect(leadFinding(SAMPLE, { ...day, breaking: null })?.id).toBe(first!.finding_id);
    expect(leadFinding(SAMPLE, { ...day, breaking: R2_IDS.breaking })?.id).toBe(R2_IDS.breaking);
    expect(leadFinding(SAMPLE, { ...day, breaking: R2_IDS.breaking })?.id).not.toBe(first!.finding_id);
    const without = { ...SAMPLE, findings: SAMPLE.findings.filter((f) => f.id !== R2_IDS.breaking) };
    expect(leadFinding(without, { ...day, breaking: R2_IDS.breaking })?.id).toBe(first!.finding_id);
  });

  it("the lead is the story, else the first citation of the Lead, else the first item; one the loader left out is passed over", () => {
    const a = "earth-2026-0141";
    const b = "phys-2026-0147";
    const c = "bio-2026-0143";
    const item = (finding_id: string) => ({ finding_id, new: true, update: null });
    const brief = { story: item(a), lead: [{ text: { en: "x", zh: null }, finding_ids: [] }, { text: { en: "y", zh: null }, finding_ids: [b] }], items: [item(c)] };
    // The function reads only these three fields of a stored brief, so the cases give no more.
    const lead = (content: typeof SAMPLE, parts: object) => leadFinding(content, parts as unknown as Brief);
    expect(lead(SAMPLE, brief)?.id).toBe(a);
    expect(lead(SAMPLE, { ...brief, story: null })?.id).toBe(b);
    expect(lead(SAMPLE, { ...brief, story: null, lead: [] })?.id).toBe(c);
    expect(lead(SAMPLE, { story: null, lead: [], items: [] })).toBeNull();
    const without = (gone: string[]) => ({ ...SAMPLE, findings: SAMPLE.findings.filter((f) => !gone.includes(f.id)) });
    expect(lead(without([a]), brief)?.id).toBe(b);
    expect(lead(without([a, b]), brief)?.id).toBe(c);
    expect(lead(without([a, b, c]), brief)).toBeNull();
  });

  it("the preview of an edition carries its date and, when it has one, the lead's filed field and significance", () => {
    const brief = briefByDate(SAMPLE, "2026-10-12")!;
    expect(briefPreview(SAMPLE, brief)).toEqual({ date: "2026-10-12", lead: { field: "earth", significance: "major" } });
    expect(briefPreview(SAMPLE, briefByDate(SAMPLE, "2026-10-15")!)).toEqual({ date: "2026-10-15", lead: null });
    expect(findingPreview(filedFindingById(SAMPLE, "math-2026-0131")!)).toEqual({ field: "mathematics", significance: "notable", rung: "disputed", date: "2026-09-14" });
    const breaking = filedFindingById(SAMPLE, R2_IDS.breaking)!;
    expect(briefPreview(SAMPLE, briefByDate(SAMPLE, R2_IDS.breakingDate)!)).toEqual({ date: R2_IDS.breakingDate, lead: { field: breaking.field, significance: breaking.significance } });
  });

  it("the card without a lead is the wordmark and the date alone", () => {
    const { texts, elements } = readTree(briefCard({ date: "2026-10-16", lead: null }));
    expect(texts).toEqual([SITE_NAME, "2026-10-16"]);
    expect(attr(elements, "data-pip")).toEqual([]);
  });
});

describe("an issue's card holds only the wordmark, the date and the first development's field code and pips", () => {
  it("each issue of the sample, weekly or special: the issue's date, the first development's snapshot code and pips, nothing else", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    for (const issue of SAMPLE.issues) {
      const first = issue.developments[0]!;
      const { elements, texts } = await drawn("issue", issue.id);
      expect([...texts].sort(), issue.id).toEqual([SITE_NAME, issue.date, FIELD_CODE_OF[first.field].toUpperCase()].sort());
      const pips = attr(elements, "data-pip");
      expect(pips, issue.id).toHaveLength(4);
      expect(pips.filter((p) => p === "filled"), issue.id).toHaveLength(SIGNIFICANCE_INFO[first.significance].rank);
      expect(pipPaints(elements), issue.id).toEqual(paintsOf(pips));
      expect(attr(elements, "data-ladder"), issue.id).toEqual([]);
      expect(attr(elements, "data-step"), issue.id).toEqual([]);
      expect(new Set(elements.map((e) => e.type)), issue.id).toEqual(new Set(["div"]));
      for (const forbidden of ["src", "alt", "title", "href", "aria-label", "role", "dangerouslySetInnerHTML"]) expect(attr(elements, forbidden), `${issue.id}: ${forbidden}`).toEqual([]);
    }
    // The special issue's card carries its own publish date, not the span it covers.
    const special = SAMPLE.issues.find((i) => i.id === R2_IDS.issues.special)!;
    expect((await drawn("issue", special.id)).texts).toContain(special.date);
    expect(special.date).toBe(R2_IDS.issues.specialDate);
  });

  it("reads the development's snapshot, not the finding as it stands today: a copy whose snapshot differs from the finding draws the snapshot", () => {
    const issue = structuredClone(SAMPLE.issues.find((i) => i.id === R2_IDS.issues.weekly[0])!);
    const stored = SAMPLE.findings.find((f) => f.id === issue.developments[0]!.finding_id)!;
    issue.developments[0]!.field = stored.field === "physics" ? "chemistry" : "physics";
    issue.developments[0]!.significance = stored.significance === "watch" ? "landmark" : "watch";
    expect(issuePreview(issue)).toEqual({ date: issue.date, lead: { field: issue.developments[0]!.field, significance: issue.developments[0]!.significance } });
    expect(issuePreview(issue).lead!.field).not.toBe(stored.field);
    const { texts } = readTree(issueCard(issuePreview(issue)));
    expect(texts).toContain(FIELD_CODE_OF[issue.developments[0]!.field].toUpperCase());
    expect(texts).not.toContain(FIELD_CODE_OF[stored.field].toUpperCase());
  });

  it("an issue with no development is the wordmark and the date alone", () => {
    const issue = structuredClone(SAMPLE.issues[0]!);
    issue.developments = [];
    expect(issuePreview(issue)).toEqual({ date: issue.date, lead: null });
    const { texts, elements } = readTree(issueCard(issuePreview(issue)));
    expect(texts).toEqual([SITE_NAME, issue.date]);
    expect(attr(elements, "data-pip")).toEqual([]);
  });
});

describe("a Learn piece's card holds only the wordmark, the published date and the first based_on finding's field code and pips", () => {
  it("each piece of the sample: the published date, the first finding's code and pips as filed, nothing else", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    for (const piece of SAMPLE.learn) {
      const filed = filedFindingById(SAMPLE, piece.based_on[0]!)!;
      const { elements, texts } = await drawn("learn", piece.id);
      expect([...texts].sort(), piece.id).toEqual([SITE_NAME, piece.published, FIELD_CODE_OF[filed.field].toUpperCase()].sort());
      const pips = attr(elements, "data-pip");
      expect(pips.filter((p) => p === "filled"), piece.id).toHaveLength(SIGNIFICANCE_INFO[filed.significance].rank);
      expect(pipPaints(elements), piece.id).toEqual(paintsOf(pips));
      expect(attr(elements, "data-ladder"), piece.id).toEqual([]);
      expect(new Set(elements.map((e) => e.type)), piece.id).toEqual(new Set(["div"]));
      for (const forbidden of ["src", "alt", "title", "href", "aria-label", "role", "dangerouslySetInnerHTML"]) expect(attr(elements, forbidden), `${piece.id}: ${forbidden}`).toEqual([]);
    }
  });

  it("only the first based_on finding counts, and a finding the loader left out leaves the wordmark and the date alone", () => {
    const piece = structuredClone(SAMPLE.learn.find((p) => p.id === R2_IDS.learn.discoveryMalaria)!);
    const [one] = piece.based_on;
    const other = SAMPLE.findings.find((f) => f.id !== one && filedFindingById(SAMPLE, f.id)!.field !== filedFindingById(SAMPLE, one!)!.field)!;
    piece.based_on = [one!, other.id];
    expect(learnPreview(SAMPLE, piece).lead?.field).toBe(filedFindingById(SAMPLE, one!)!.field);
    piece.based_on = [other.id, one!];
    expect(learnPreview(SAMPLE, piece).lead?.field).toBe(filedFindingById(SAMPLE, other.id)!.field);
    const without = { ...SAMPLE, findings: SAMPLE.findings.filter((f) => f.id !== other.id) };
    expect(learnPreview(without, piece)).toEqual({ date: piece.published, lead: null });
    expect(readTree(learnCard(learnPreview(without, piece))).texts).toEqual([SITE_NAME, piece.published]);
  });

  it("a concept card with no based_on is the wordmark and the date alone, and the finding is read as filed, not as stored", () => {
    const concept = structuredClone(SAMPLE.learn.find((p) => p.id === R2_IDS.learn.concept)!);
    concept.based_on = [];
    expect(learnPreview(SAMPLE, concept)).toEqual({ date: concept.published, lead: null });
    const { texts, elements } = readTree(learnCard(learnPreview(SAMPLE, concept)));
    expect(texts).toEqual([SITE_NAME, concept.published]);
    expect(attr(elements, "data-pip")).toEqual([]);
    // The rung change of the open week refiles nothing in field or significance, but the lookup is `filedFindingById()`: its result is what is drawn.
    const piece = SAMPLE.learn.find((p) => p.id === R2_IDS.learn.discoveryPlastic)!;
    const filed = filedFindingById(SAMPLE, piece.based_on[0]!)!;
    expect(learnPreview(SAMPLE, piece).lead).toEqual({ field: filed.field, significance: filed.significance });
  });
});

// ── The real renderer ────────────────────────────────────────────────────────────────────────────

describe("the real ImageResponse draws each card as a 1200 x 630 PNG, offline", () => {
  /** [width, height] from a PNG's IHDR, and its signature check. */
  const dimensions = (png: Buffer): [number, number] => {
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    return [png.readUInt32BE(16), png.readUInt32BE(20)];
  };

  it("a finding with a ladder, a fell finding, an edition with a lead and an edition without, an issue and a Learn piece", async () => {
    const { ImageResponse: Real } = await vi.importActual<typeof import("next/og")>("next/og");
    // The renderer's layout engine starts its own wasm from a data: URL through fetch, which tests/setup/offline.ts counts as a blocked call
    // (it rejects, the engine falls back, and the file would fail). That one local read is answered with the real fetch; any other URL goes
    // on to the guard as before, so a font, an emoji or an image fetched over https still fails this file.
    const guarded = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      urls.push(url.startsWith("data:") ? "data:" : url);
      return url.startsWith("data:") ? offlineGuard.realFetch(input, init) : guarded(input, init);
    }) as typeof fetch;
    try {
      const fonts = await ogFonts();
      const cards = [
        findingCard({ field: "biology", significance: "major", rung: "confirmed", date: "2026-10-07" }),
        findingCard({ field: "mathematics", significance: "notable", rung: "disputed", date: "2026-09-14" }),
        briefCard({ date: "2026-10-12", lead: { field: "earth", significance: "major" } }),
        briefCard({ date: "2026-10-16", lead: null }),
        issueCard({ date: "2026-10-24", lead: { field: "biology", significance: "major" } }),
        learnCard({ date: "2026-10-20", lead: null }),
      ];
      for (const card of cards) {
        const res = new Real(card, { ...OG_SIZE, fonts });
        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/png");
        const png = Buffer.from(await res.arrayBuffer());
        expect(dimensions(png)).toEqual([1200, 630]);
        expect(png.length).toBeGreaterThan(5_000); // drawn, not blank
        expect(png.length).toBeLessThan(500_000); // within the share-preview limits platforms set
      }
    } finally {
      globalThis.fetch = guarded;
    }
    expect(urls.filter((u) => u !== "data:")).toEqual([]); // nothing was asked of the network
  });
});

// ── The files ────────────────────────────────────────────────────────────────────────────────────

describe("the share-preview and tool files", () => {
  const OWN = ["scripts/color-check.ts", "scripts/screenshots.mjs", "assets/og/README.md", "assets/og/setnames.py", "tests/color-check.test.ts", "tests/screenshots.test.ts", "tests/site-og.test.tsx"];
  const og = sourceFiles("app/og", /\.tsx?$/);

  it("the share-preview files are the card and the four routes, none a placeholder", () => {
    expect(og.map(([f]) => f)).toEqual([
      "app/og/brief/[date]/route.tsx", "app/og/card.tsx", "app/og/findings/[id]/route.tsx", "app/og/issues/[id]/route.tsx", "app/og/learn/[id]/route.tsx",
    ]);
    for (const [f, text] of og) {
      expect(text, f).not.toMatch(/components\/ui\/Todo|\bTodo\b/);
      expect(text.split("\n").slice(0, 25).join("\n"), f).toContain("New for this project; Cyber has no counterpart.");
    }
    const card = og.find(([f]) => f === "app/og/card.tsx")![1];
    expect(card).toContain('from "@/components/finding/ladder-geometry"'); // one geometry for the page's bar and the card's
    for (const [f, text] of og.filter(([name]) => name.endsWith("route.tsx"))) {
      expect(text, f).toContain("@/app/og/card");
      expect(text, f).not.toMatch(/#[0-9a-fA-F]{3,8}\b/); // a route names no colour: the card does
    }
  });

  it("every one of these files says what it is, and none holds an em-dash or an en-dash", () => {
    const files = [...OWN, ...og.map(([f]) => f)];
    for (const file of files) {
      const text = fs.readFileSync(repoPath(file), "utf8");
      expect(/[\u2013\u2014]/.test(text), `${file}: a dash character`).toBe(false);
      expect(text.length, file).toBeGreaterThan(200);
      expect(text, file).not.toMatch(/TODO\(/);
    }
    for (const file of OWN.filter((f) => /\.(?:ts|mjs|tsx)$/.test(f))) {
      expect(fs.readFileSync(repoPath(file), "utf8").split("\n")[0], file).toMatch(/^\/\/ \S/);
    }
  });

  it("the two scripts say where they come from: Cyber's file at the fork commit, adapted", () => {
    for (const file of ["scripts/color-check.ts", "scripts/screenshots.mjs", "tests/color-check.test.ts", "tests/screenshots.test.ts"]) {
      expect(fs.readFileSync(repoPath(file), "utf8").slice(0, 3000), file).toMatch(/Cyber's [a-z/.-]+ at the fork commit 3ced1fb, adapted:/);
    }
  });
});
