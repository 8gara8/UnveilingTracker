// What the stylesheet and the markup guarantee to a reader on a phone, at a keyboard, with a screen reader or in a forced palette (SPEC §7
// "Accessibility", "Charts", "FindingBlock"; Appendix A.5, A.6; §0.4 rows 484 to 489):
//   Tailwind class tokens  a utility is never written against a template placeholder (`gap-y-2${...}`), so no component builds a class that
//                          way and each class reaches the stylesheet (row 484);
//   forced colours         in forced-colours mode the Monday panel's chart colours are system colours, not night values on a light canvas
//                          (row 485);
//   overflow-wrap          a word that has no break in it breaks wherever a stored title is printed (the headings and prose by their classes,
//                          every other element through the body's `break-word`), so a long name never widens a 320 px page (row 486);
//   the disclosure marker  a closed `<details>` shows a plus and an open one a minus, and the summary's accessible name is still its words
//                          (row 487);
//   target sizes           the Lead's down-arrow and right-arrow links and the `[n]` source markers have a box of at least 24 by 24 px (row 488);
//   link names             links whose words repeat on a page ("Read the full explainer", "Report an error") are named for their finding
//                          (row 489);
//   field codes            the field code's full name for a screen reader (row 489), in tests/site-finding.test.tsx beside the other
//                          FieldCode cases.
// The size of the chart text at a phone's width (8.3 px at 320 wide) is left to the 375 px look on Kobol (row 490): SPEC §10 P4 step 5 leaves
// "the SVG text size" to that look, and a larger label would move the 26 unit rule of §7 "Charts" and clip a five-character tick.
//
// What the markup cannot show is shown by the stylesheet's own text (jsdom has no layout engine): a case reads `app/globals.css` and pins
// the declaration that does the work. The built page was also measured in Chromium on the sample (320, 375 and 1280 px; forced colours light
// and dark). Vitest in the node environment; no network, no clock, no file written.
//
// New for this project; Cyber's tests/site.test.tsx at the fork commit 3ced1fb has no counterpart.

import fs from "node:fs";
import { createElement, type ReactElement } from "react";
import type { CheerioAPI } from "cheerio";
import { afterEach, describe, expect, it, vi } from "vitest";
import AboutRoute from "@/app/(en)/about/page";
import ArchiveRoute from "@/app/(en)/archive/page";
import BriefRoute, * as briefRoute from "@/app/(en)/brief/[date]/page";
import DidntHoldUpRoute from "@/app/(en)/didnt-hold-up/page";
import FindingRoute, * as findingRoute from "@/app/(en)/findings/[id]/page";
import GlossaryRoute from "@/app/(en)/glossary/page";
import FacetRoute, * as facetRoute from "@/app/(en)/ledger/[facet]/[value]/page";
import LedgerRoute from "@/app/(en)/ledger/page";
import MethodologyRoute from "@/app/(en)/methodology/page";
import TodayRoute from "@/app/(en)/page";
import TrendsRoute from "@/app/(en)/trends/page";
import { BriefView } from "@/components/brief/BriefView";
import { ReadLink, SourceRefs } from "@/components/brief/brief-parts";
import { briefPropsFor } from "@/components/brief/props";
import { FindingBlock } from "@/components/finding/FindingBlock";
import { KickerRow } from "@/components/finding/KickerRow";
import { isDayFile, type WeekdayBrief } from "@/lib/schema/brief";
import { ReportErrorLink } from "@/components/finding/ReportErrorLink";
import { findingViewFor, type FindingView } from "@/components/finding/props";
import { findingLinkName, namedLink } from "@/components/finding/text";
import { Section } from "@/components/layout/chrome";
import { loadContent } from "@/lib/content";
import { t } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";
import { issueFormUrl } from "@/lib/site";
import { REMOVED_TEXT } from "@/lib/vocab";
import { SITE_CONTENT_DIR, clone, copyContent, dom, params, repoPath, restoreSiteEnv, setSiteEnv, sourceFiles } from "@/tests/helpers/site-render";

const SAMPLE = loadContent(SITE_CONTENT_DIR, { fresh: true, log: () => {} });
const DATES = SAMPLE.briefs.map((b) => b.date);
const flat = (s: string): string => s.replace(/\s+/g, " ").trim();

/** A copy of a sample finding's view, which a case may edit. */
function viewOf(id: string): FindingView {
  const view = findingViewFor(SAMPLE, id);
  if (view === null) throw new Error(`The sample has no finding ${id}`);
  return clone(view);
}

const css = fs.readFileSync(repoPath("app", "globals.css"), "utf8");

/** The declarations of a rule of `app/globals.css`, in order and with their duplicates: `selector` as written, `indent` the rule's indent. */
function declarations(selector: string, indent = ""): [string, string][] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\>]/g, "\\$&");
  const match = new RegExp(`\\n${indent}${escaped} \\{([^}]*)\\}`).exec(css);
  expect(match, `${selector} rule`).not.toBeNull();
  const body = match![1]!.replace(/\/\*[\s\S]*?\*\//g, "");
  return body.split(";").map((d) => d.trim()).filter(Boolean).map((d): [string, string] => {
    const at = d.indexOf(":");
    return [d.slice(0, at).trim(), d.slice(at + 1).trim()];
  });
}

// ── A class is a whole token in the source ───────────────────────────────────────────────────────

/**
 * The places where a Tailwind utility is written straight against a template placeholder (`gap-y-2${...}`, `mt-9${...}`). Tailwind finds a
 * class by scanning the source for whole class names, and `gap-y-2${className` is one unknown word to it, so the rule is never written to
 * the stylesheet and the class does nothing, although the markup holds the name. A hyphenated lowercase token, or one of the plain
 * utilities below, that sits immediately before `${` and does not end in a hyphen, a dot or an underscore (`src-${id}`, `pace-${view}` and
 * `ai.evidence.${i}` are ids and paths, not classes).
 */
const GLUED = new RegExp(
  "(?<![\\w.$/-])(?:(?:[a-z0-9-]+:)*-?[a-z][a-z0-9]*(?:-[a-z0-9.\\[\\]()%/_#]*[a-z0-9\\])%])+"
  + "|(?:flex|grid|block|inline|hidden|relative|absolute|fixed|sticky|static|italic|underline|uppercase|lowercase|capitalize|truncate|contents"
  + "|container|column|wide|card|chip|tap|kicker|display))\\$\\{",
  "g",
);
const gluedIn = (source: string): string[] => [...source.matchAll(GLUED)].map((m) => m[0]);

describe("No Tailwind class is glued to an interpolation", () => {
  const files = [...sourceFiles("components", /\.(?:ts|tsx)$/), ...sourceFiles("app", /\.(?:ts|tsx)$/)];

  it("scans the components and the app", () => {
    const names = files.map(([f]) => f);
    expect(names).toContain("components/finding/KickerRow.tsx");
    expect(names).toContain("components/layout/chrome.tsx");
    expect(names).toContain("app/(en)/layout.tsx");
    expect(files.length).toBeGreaterThan(60);
  });

  it("finds no utility written against a `${` in components/ or app/", () => {
    expect(files.flatMap(([f, text]) => gluedIn(text).map((hit) => `${f}: ${hit}`))).toEqual([]);
  });

  it("finds a utility glued to an interpolation and passes the forms that are not", () => {
    // The class lists of KickerRow.tsx and chrome.tsx written with the caller's class glued on, and three more shapes of the same kind.
    expect(gluedIn("className={`flex flex-wrap items-center gap-x-2 gap-y-2${className ? ` ${className}` : \"\"}`}")).toEqual(["gap-y-2${"]);
    expect(gluedIn("className={`mt-9${className ? ` ${className}` : \"\"}`}")).toEqual(["mt-9${"]);
    expect(gluedIn("className={`md:gap-y-2${x}`}")).toEqual(["md:gap-y-2${"]);
    expect(gluedIn("className={`text-[13px]${x}`}")).toEqual(["text-[13px]${"]);
    expect(gluedIn("className={`flex${x}`}")).toEqual(["flex${"]);
    // The forms that keep the class a whole token, and the ids, paths and values that are not classes.
    expect(gluedIn("className={className ? `${BASE} ${className}` : BASE}")).toEqual([]);
    expect(gluedIn("className={className ? `mt-9 ${className}` : \"mt-9\"}")).toEqual([]);
    expect(gluedIn("id={`pace-${view}`} href={`#src-${id}`} key={`${a}-${b}`} at={`ai.evidence.${i}.quote`} t={`Read: ${name}`}")).toEqual([]);
  });

  it("KickerRow and Section write each of their own classes as a whole token, with and without the caller's class", () => {
    const finding = viewOf("bio-2026-0143").finding;
    const row = (className?: string) => dom(<KickerRow finding={finding} route={null} maker={null} lang="en" className={className} />)("body > div").attr("class");
    expect(row()).toBe("flex flex-wrap items-center gap-x-2 gap-y-2");
    expect(row("mt-3")).toBe("flex flex-wrap items-center gap-x-2 gap-y-2 mt-3");
    const section = (className?: string) => dom(<Section title="x" className={className}>y</Section>)("section").attr("class");
    expect(section()).toBe("mt-9");
    expect(section("column")).toBe("mt-9 column");
  });
});

// ── Forced colours ───────────────────────────────────────────────────────────────────────────────

describe("The Monday panel in forced-colours mode", () => {
  const forced = /@media \(forced-colors: active\) \{\s*\.night \{([^}]*)\}\s*\}/.exec(css);
  const tokens: Record<string, string> = Object.fromEntries(
    (forced?.[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, "").split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
      const at = d.indexOf(":");
      return [d.slice(0, at).trim(), d.slice(at + 1).trim()];
    }),
  );
  const SYSTEM = new Set(["Canvas", "CanvasText", "LinkText", "GrayText", "Highlight"]);

  it("is one `@media (forced-colors: active)` rule that redefines the panel's tokens", () => {
    expect(forced, "the at-rule").not.toBeNull();
    expect(css.match(/@media \(forced-colors: active\)/g)).toHaveLength(1);
    expect(Object.keys(tokens).length).toBeGreaterThanOrEqual(8);
  });

  it("gives every token a value that is a system colour, and no raw colour", () => {
    for (const [token, value] of Object.entries(tokens)) {
      expect(token, token).toMatch(/^--[a-z0-9-]+$/);
      expect(SYSTEM.has(value), `${token}: ${value}`).toBe(true);
    }
  });

  it("covers every colour token the charts draw with, so that no series is left in a night value on the reader's canvas", () => {
    const used = new Set(
      sourceFiles("components/charts", /\.tsx$/).flatMap(([, text]) => [...text.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]!)).filter((token) => !token.startsWith("--font-")),
    );
    expect([...used].sort()).toEqual(["--ai", "--bg", "--border", "--fell", "--fg", "--ink", "--muted", "--rung-4"]);
    for (const token of used) expect(tokens[token], token).toBeDefined();
  });

  it("draws A in the link colour, B and the axis text in the text colour, the gridlines in the grey one, and the open part of D in the canvas", () => {
    expect(tokens["--ai"]).toBe("LinkText");
    expect([tokens["--ink"], tokens["--muted"], tokens["--fg"]]).toEqual(["CanvasText", "CanvasText", "CanvasText"]);
    expect(tokens["--border"]).toBe("GrayText");
    expect(tokens["--bg"]).toBe("Canvas");
    // The Hold bar's two filled parts differ from each other and from the canvas.
    expect(new Set([tokens["--rung-4"], tokens["--fell"], tokens["--bg"]]).size).toBe(3);
  });

  it("leaves the night values of the `.night` block as they are (the colour check reads them, and the page outside forced colours draws them)", () => {
    const night = Object.fromEntries(declarations(".night"));
    expect(night["--bg"]).toBe("var(--night)");
    expect(night["--ink"]).toBe("var(--night-ink)");
    expect(night["--fell"]).toBe("#d9634e");
    expect(Object.values(night).some((v) => SYSTEM.has(v))).toBe(false);
  });
});

// ── A word with no break in it ───────────────────────────────────────────────────────────────────

describe("A word with no break in it breaks wherever a stored title is printed", () => {
  const wraps = (selector: string, indent: string): string[] => declarations(selector, indent).filter(([name]) => name === "overflow-wrap").map(([, value]) => value);

  afterEach(restoreSiteEnv);

  it("sets overflow-wrap: anywhere on the display headings, the page title and running prose", () => {
    expect(wraps(".display", "  ")).toEqual(["anywhere"]);
    expect(wraps(".brief-h1", "  ")).toEqual(["anywhere"]);
    expect(wraps(".prose-serif", "  ")).toEqual(["anywhere"]);
  });

  it("sets overflow-wrap: break-word on the body, so that a title printed in a link, a list item or a definition breaks too (and not `anywhere`, which on the body narrows the tables' columns)", () => {
    expect(wraps("body", "  ")).toEqual(["break-word"]);
  });

  it("puts those classes on every title a stored finding or term can reach: the page's h1, the block's h2 and h3", () => {
    const item = dom(<FindingBlock view={viewOf("bio-2026-0143")} depth="item" update={null} lang="en" />);
    expect(item("h3").attr("class")).toMatch(/(^| )display( |$)/);
    const story = dom(<FindingBlock view={viewOf("bio-2026-0143")} depth="story" update={null} lang="en" />);
    expect(story("h2").attr("class")).toMatch(/(^| )display( |$)/);
    const brief = dom(createElement(BriefView, briefPropsFor(SAMPLE, DATES[1]!)!));
    expect(brief("h1").attr("class")).toMatch(/(^| )brief-h1( |$)/);
  });

  /** A real English word of 45 letters: no break opportunity in it, like a long chemical or protein name. */
  const LONG_WORD = "Pneumonoultramicroscopicsilicovolcanoconiosis";

  /** The classes that decide `overflow-wrap`, and what each decides: the three of the stylesheet and the utilities a component might write. */
  const WRAP_CLASSES: Record<string, string | undefined> = {
    display: wraps(".display", "  ")[0],
    "brief-h1": wraps(".brief-h1", "  ")[0],
    "prose-serif": wraps(".prose-serif", "  ")[0],
    "[overflow-wrap:anywhere]": "anywhere",
    "wrap-anywhere": "anywhere",
    "break-words": "break-word",
    "wrap-break-word": "break-word",
    "break-normal": "normal",
    "wrap-normal": "normal",
    "[overflow-wrap:normal]": "normal",
  };
  /** The classes that keep a line from breaking at all, whatever the wrap value is. */
  const NO_BREAK_CLASSES = new Set(["whitespace-nowrap", "text-nowrap", "truncate", "chip", "whitespace-pre", "whitespace-pre-wrap"]);

  /** Every route of the site, rendered over `dir` (the environment already points there), as `[route, markup reader]`. */
  async function everyPage(): Promise<[string, CheerioAPI][]> {
    const pages: [string, () => ReactElement | Promise<ReactElement>][] = [
      ["/", () => TodayRoute()],
      ["/about", () => AboutRoute()],
      ["/archive", () => ArchiveRoute()],
      ["/didnt-hold-up", () => DidntHoldUpRoute()],
      ["/glossary", () => GlossaryRoute()],
      ["/ledger", () => LedgerRoute()],
      ["/methodology", () => MethodologyRoute()],
      ["/trends", () => TrendsRoute()],
      ...briefRoute.generateStaticParams().map(({ date }): [string, () => Promise<ReactElement>] => [`/brief/${date}`, () => BriefRoute(params({ date }))]),
      ...findingRoute.generateStaticParams().map(({ id }): [string, () => Promise<ReactElement>] => [`/findings/${id}`, () => FindingRoute(params({ id }))]),
      ...facetRoute.generateStaticParams().map((p): [string, () => Promise<ReactElement>] => [`/ledger/${p.facet}/${p.value}`, () => FacetRoute(params(p))]),
    ];
    const out: [string, CheerioAPI][] = [];
    for (const [route, render] of pages) out.push([route, dom(await render())]);
    return out;
  }

  it("lets every element that prints a stored title break an unbroken word: a wrap rule from its own classes or the body's, and no class that keeps the line whole", async () => {
    // A copy of the sample whose every finding title ends in the long word, so that each page that prints a title prints the word.
    const dir = copyContent();
    for (const file of fs.readdirSync(`${dir}/findings`)) {
      const path = `${dir}/findings/${file}`;
      const finding = JSON.parse(fs.readFileSync(path, "utf8")) as { title: { en: string } };
      finding.title.en = `${finding.title.en} ${LONG_WORD}`;
      fs.writeFileSync(path, `${JSON.stringify(finding, null, 2)}\n`);
    }
    setSiteEnv({ dir });
    const bodyWrap = wraps("body", "  ")[0];
    // The loader prints a soft WORDS warning for a few of these long titles, once for the folder; this case is not about it.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const carriers: { route: string; element: string; wrap: string | undefined; source: string }[] = [];
    const pages = await everyPage().finally(() => warn.mockRestore());
    for (const [route, $] of pages) {
      $("body *").each((_, el) => {
        if (!$(el).contents().toArray().some((node) => node.type === "text" && node.data.includes(LONG_WORD))) return;
        // The element's own classes or the nearest ancestor's that decide the wrap, else the body's; and any class on the way up that keeps the line whole.
        let wrap: string | undefined = bodyWrap;
        let source = "body";
        const whole: string[] = [];
        for (let at = $(el); at.length > 0 && !at.is("body"); at = at.parent()) {
          const classes = (at.attr("class") ?? "").split(/\s+/).filter(Boolean);
          whole.push(...classes.filter((name) => NO_BREAK_CLASSES.has(name)));
          const decided = classes.find((name) => name in WRAP_CLASSES);
          if (decided !== undefined && source === "body") { wrap = WRAP_CLASSES[decided]; source = decided; }
        }
        const first = ($(el).attr("class") ?? "").split(/\s+/).filter(Boolean)[0];
        carriers.push({ route, element: first === undefined ? el.tagName : `${el.tagName}.${first}`, wrap, source });
        expect(whole, `${route} ${el.tagName}: a class that keeps the line whole`).toEqual([]);
      });
    }

    // Every carrier breaks the word: `anywhere` or `break-word`, never `normal` or nothing.
    expect(carriers.length).toBeGreaterThan(40);
    const bad = carriers.filter((c) => c.wrap !== "anywhere" && c.wrap !== "break-word");
    expect(bad, JSON.stringify(bad.slice(0, 5))).toEqual([]);
    // The pages that a hostile title widened on a phone print it in an element that has no wrap class of its own, and the body's rule is what breaks it there.
    const bySource = (route: string) => carriers.filter((c) => c.route === route && c.source === "body").map((c) => c.element);
    for (const route of ["/about", "/archive", "/brief/2026-10-14", "/findings/bio-2026-0149", "/glossary", "/methodology"]) {
      expect(bySource(route).length, `${route} prints a title in an element with no wrap class`).toBeGreaterThan(0);
    }
    expect(bySource("/brief/2026-10-14")).toContain("a.font-display");
  });
});

// ── The marker of a disclosure ───────────────────────────────────────────────────────────────────

describe("A closed details shows that it opens", () => {
  it("draws a plus on a closed summary and a minus on an open one, without the glyph in the accessible name", () => {
    const closed = declarations("details > summary::before");
    const contents = closed.filter(([name]) => name === "content").map(([, value]) => value);
    // The plain value first, then the same with an empty alternative text, which a screen reader reads as nothing.
    expect(contents).toEqual(['"+"', '"+" / ""']);
    const open = declarations("details[open] > summary::before").filter(([name]) => name === "content").map(([, value]) => value);
    expect(open).toEqual(['"\\2212"', '"\\2212" / ""']);
  });

  it("keeps the label from moving when the glyph changes (a fixed width) and the glyph out of a flex gap's collapse (an inline block)", () => {
    const rule = Object.fromEntries(declarations("details > summary::before"));
    expect(rule.display).toBe("inline-block");
    expect(rule.width).toBe("1.1em");
    expect(rule.flex).toBe("none");
    expect(rule["margin-right"]).toBe("0.5em");
    // The native marker stays off, so that the glyph is the only one.
    expect(Object.fromEntries(declarations("details > summary"))["list-style"]).toBe("none");
    expect(Object.fromEntries(declarations("details > summary::-webkit-details-marker")).display).toBe("none");
  });

  it("names no colour: the glyph takes the summary's own", () => {
    for (const selector of ["details > summary::before", "details[open] > summary::before"]) {
      expect(declarations(selector).map(([name]) => name).filter((name) => /color|background/.test(name)), selector).toEqual([]);
    }
  });
});

// ── A target of at least 24 by 24 px ─────────────────────────────────────────────────────────────

describe("The Lead's arrows and the source markers have a target of at least 24 by 24 px", () => {
  /** A Tailwind spacing class of one axis, `px-[3px]` or `px-1` (4 px steps), in px. */
  const spacing = (classes: string, prefix: "px" | "py"): number => {
    const arbitrary = new RegExp(`(?:^| )${prefix}-\\[(\\d+(?:\\.\\d+)?)px\\](?: |$)`).exec(classes);
    if (arbitrary) return Number(arbitrary[1]);
    const step = new RegExp(`(?:^| )${prefix}-(\\d+(?:\\.\\d+)?)(?: |$)`).exec(classes);
    return step ? Number(step[1]) * 4 : 0;
  };

  it("ReadLink's box is at least 24 px wide, with the 24 px line giving its height, and the glyph stays in the middle", () => {
    for (const onPage of [true, false]) {
      const $ = dom(<ReadLink id="bio-2026-0143" title="A title" onPage={onPage} lang="en" />);
      const classes = $("a").attr("class") ?? "";
      expect(classes, String(onPage)).toMatch(/(^| )min-w-6( |$)/); // Tailwind's spacing step 6 is 24 px
      expect(classes, String(onPage)).toMatch(/(^| )text-center( |$)/);
      expect(classes, String(onPage)).toMatch(/(^| )leading-\[24px\]( |$)/);
      expect(classes, String(onPage)).toMatch(/(^| )inline-block( |$)/);
      expect($("a").attr("aria-label"), String(onPage)).toBe("Read: A title");
    }
  });

  it("a `[n]` marker's box is at least 24 by 24 px: its glyphs plus the side padding, its 14 px content area plus the top and bottom", () => {
    const $ = dom(<SourceRefs ids={["b1", "b2"]} index={{ b1: 1, b2: 2 }} lang="en" />);
    const links = $("a");
    expect(links).toHaveLength(2);
    for (const a of links.toArray()) {
      const classes = $(a).attr("class") ?? "";
      const glyphs = $(a).text().length; // "[1]": three glyphs
      const width = glyphs * 0.6 * 11 + 2 * spacing(classes, "px"); // IBM Plex Mono advance 0.6 em at 11 px
      const height = 14 + 2 * spacing(classes, "py"); // the mono 11 px content area measured in Chromium: 14 px
      expect(width, classes).toBeGreaterThanOrEqual(24);
      expect(height, classes).toBeGreaterThanOrEqual(24);
      // Padding on an inline link leaves the line's height alone: the marker stays an inline box, raised.
      expect(classes).toMatch(/(^| )align-super( |$)/);
      expect(classes).not.toMatch(/(^| )(inline-block|block|flex|inline-flex)( |$)/);
      expect(classes).toMatch(/(^| )ml-1( |$)/);
    }
  });
});

// ── A link's name says which finding it is for ───────────────────────────────────────────────────

/** A link's accessible name as a screen reader's list of links reads it: its `aria-label`, else its text. */
const nameOf = ($: CheerioAPI, a: Parameters<CheerioAPI>[0]): string => flat($(a).attr("aria-label") ?? $(a).text());

/** The links of a page that share a name and go to different addresses: the name and how many addresses. */
function sameNameDifferentHref($: CheerioAPI): string[] {
  const byName = new Map<string, Set<string>>();
  for (const a of $("a[href]").toArray()) {
    const name = nameOf($, a);
    byName.set(name, (byName.get(name) ?? new Set()).add($(a).attr("href")!));
  }
  return [...byName.entries()].filter(([, hrefs]) => hrefs.size > 1).map(([name, hrefs]) => `${name} x${hrefs.size}`);
}

describe("Links with the same words are named for their finding", () => {
  it("names the 'Read the full explainer' and 'Report an error' links of a block for its title, starting with the words the eye reads", () => {
    const view = viewOf("bio-2026-0143");
    const title = t(view.finding.title, "en");
    const $ = dom(<FindingBlock view={view} depth="item" update={null} lang="en" />);
    const read = $(`a[href="/findings/${view.finding.id}"]`);
    expect(read).toHaveLength(1);
    expect(read.attr("aria-label")).toBe(`${pageText("finding.readFull", "en")}: ${title}`);
    expect(flat(read.text())).toBe(`${pageText("finding.readFull", "en")} →`); // the words on the page are unchanged
    const report = $(`a[href="${issueFormUrl(view.finding.id)}"]`);
    expect(report).toHaveLength(1);
    expect(report.attr("aria-label")).toBe(`${pageText("finding.report", "en")}: ${title}`);
    expect(flat(report.text())).toBe(pageText("finding.report", "en"));
    // Label in Name (WCAG 2.5.3): the name starts with the visible words, so "click Read the full explainer" still finds the link.
    expect(read.attr("aria-label")!.startsWith(flat(read.text()).replace(/ →$/, ""))).toBe(true);
    expect(report.attr("aria-label")!.startsWith(flat(report.text()))).toBe(true);
  });

  it("names the title the page prints: REMOVED_TEXT when a correction removed it, the id when it is blank, and never markup", () => {
    const removed = viewOf("bio-2026-0143");
    removed.removedPaths = [...removed.removedPaths, "title"];
    expect(findingLinkName(removed, "en")).toBe(REMOVED_TEXT.en);
    const $ = dom(<FindingBlock view={removed} depth="item" update={null} lang="en" />);
    expect($("a[href^='/findings/']").attr("aria-label")).toBe(`${pageText("finding.readFull", "en")}: ${REMOVED_TEXT.en}`);
    expect($.html()).not.toContain(t(viewOf("bio-2026-0143").finding.title, "en"));

    const blank = viewOf("bio-2026-0143");
    blank.finding.title = { en: " \n ", zh: null };
    expect(findingLinkName(blank, "en")).toBe("bio-2026-0143");

    const wordy = viewOf("bio-2026-0143");
    wordy.finding.title = { en: "A <b>bold</b>\n  claim", zh: null };
    expect(findingLinkName(wordy, "en")).toBe("A <b>bold</b> claim");
    const markup = dom(<FindingBlock view={wordy} depth="item" update={null} lang="en" />);
    expect(markup("b")).toHaveLength(0); // the title is text in the heading and text in the label, never an element
    expect(markup("a[href^='/findings/']").attr("aria-label")).toBe(`${pageText("finding.readFull", "en")}: A <b>bold</b> claim`);
  });

  it("writes the Chinese label with the Chinese colon, and the English title where the record has no Chinese one", () => {
    const view = viewOf("bio-2026-0143");
    view.finding.title = { en: "English title", zh: "中文標題" };
    expect(findingLinkName(view, "zh")).toBe("中文標題");
    expect(namedLink("finding.readFull", "中文標題", "zh")).toBe(`${pageText("finding.readFull", "zh")}：中文標題`);
    expect(namedLink("finding.report", "English title", "en")).toBe(`${pageText("finding.report", "en")}: English title`);
    view.finding.title = { en: "English title", zh: null };
    expect(findingLinkName(view, "zh")).toBe("English title");
  });

  it("names a report link only when it is given a finding's name: a page with one such link, under the finding's h1, stays as it was", () => {
    const plain = dom(<ReportErrorLink findingId="bio-2026-0143" lang="en" />)("a");
    expect(plain.attr("aria-label")).toBeUndefined();
    expect(flat(plain.text())).toBe(pageText("finding.report", "en"));
    const named = dom(<ReportErrorLink findingId="bio-2026-0143" name="A title" lang="en" />)("a");
    expect(named.attr("aria-label")).toBe(`${pageText("finding.report", "en")}: A title`);
    expect(named.attr("href")).toBe(plain.attr("href"));
  });

  it("leaves no two links of any sample edition with the same name and different addresses", () => {
    const clashes: string[] = [];
    let checked = 0;
    for (const date of DATES) {
      const $ = dom(createElement(BriefView, briefPropsFor(SAMPLE, date)!));
      checked += $("a[href]").length;
      for (const clash of sameNameDifferentHref($)) clashes.push(`${date}: ${clash}`);
    }
    expect(checked).toBeGreaterThan(80);
    expect(clashes).toEqual([]);
  });

  it("names the deep dive's link for its finding too", () => {
    const date = DATES.find((d) => { const b = briefPropsFor(SAMPLE, d)!.brief; return !isDayFile(b) && b.deep_dive !== null; })!;
    const props = briefPropsFor(SAMPLE, date)!;
    const $ = dom(createElement(BriefView, props));
    const id = (props.brief as WeekdayBrief).deep_dive!.finding_id;
    const link = $(`#deep-dive a[href="/findings/${id}"]`).filter((_, a) => flat($(a).text()) === pageText("finding.readFull", "en"));
    expect(link).toHaveLength(1);
    expect(link.attr("aria-label")).toBe(`${pageText("finding.readFull", "en")}: ${t(props.findings[id]!.finding.title, "en")}`);
  });
});
