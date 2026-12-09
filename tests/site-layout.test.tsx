// The layout's tests (SPEC §7 "Page frame" and "Site tests (P4)", §6 `/feed.xml` and the 404): `Masthead`, `Footer`, `TabBar`,
// `StaleBanner`, `SampleBanner`, the 404 body, the `Markdown` renderer and the RSS feed. Vitest in the node environment, components
// rendered with `renderToStaticMarkup` and read with cheerio (tests/helpers/site-render.ts), the feed also read as XML (cheerio in XML mode
// and `rss-parser`, which reads well-formed XML but also accepts characters XML 1.0 forbids, so the feed's own character check below is
// what pins that guarantee), content from the sample, the empty folder and in-memory copies of a brief for the states the sample lacks.
// `StaleBanner` and `TabBar` are client components whose effects never run on the server, so React's state, effect and ref hooks are
// replaced here by three functions that keep the state, the effect and the ref where the test can run them (the component's own code, its
// timer, its listener, its clock reading and its scrolling, is what runs), with a fake clock, a stand-in `document` and a stand-in tab row.
// `next/link` is wrapped to mark each client route link, so that a test can tell a `Link` from a plain anchor. No network, no real clock.
//
// Cyber's tests/site.test.tsx at the fork commit 3ced1fb, adapted: its layout, stale, feed and 404 cases are the pattern, over this project's
// four-sibling masthead, footer, two tab rows, `staleBanner()` text and feed; the effect, Markdown and header-convention cases are new.

import fs from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import Parser from "rss-parser";
import { createElement } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import RootLayout from "@/app/(en)/layout";
import GlobalNotFound, { metadata as globalNotFoundMetadata } from "@/app/global-not-found";
import NotFound, { metadata as notFoundMetadata } from "@/app/(en)/not-found";
import * as feedRoute from "@/app/feed.xml/route";
import { Footer } from "@/components/layout/Footer";
import { LearnCard } from "@/components/learn/LearnCard";
import { Masthead } from "@/components/layout/Masthead";
import { SampleBanner } from "@/components/layout/SampleBanner";
import { StaleBanner } from "@/components/layout/StaleBanner";
import { TabBar } from "@/components/layout/TabBar";
import { footerPropsFor, mainTabs, mastheadPropsFor, sampleBannerProps, staleBannerPropsFor, trackersTabs } from "@/components/layout/frame";
import { activeHref, type TabBarProps } from "@/components/layout/props";
import { Markdown } from "@/components/Markdown";
import { editionMetadata } from "@/components/pages/edition-meta";
import { FEED_SIZE, escapeXml, feedXml, htmlText, rfc822, type FeedContent } from "@/components/pages/feed";
import { loadContent, weekdayBriefs } from "@/lib/content";
import { addDays } from "@/lib/dates";
import { andMore, feedBreakingTitle, feedDayTitle, feedItemTitle, issueTitle, lastUpdated, longDateText, MAIN_TABS, pageText, staleBanner } from "@/lib/page-text";
import { parseBlocks, section } from "@/lib/markdown";
import { isDayFile, type Brief, type DayFile, type WeekdayBrief } from "@/lib/schema/brief";
import type { Correction } from "@/lib/schema/misc";
import { FEED_PATH, SITE_NAME, SITE_TAGLINE, STALE_AFTER, repoUrl, siblingLinks, siteUrl } from "@/lib/site";
import { newestBrief, newestMetrics } from "@/lib/site-data";
import { ISSUE_META_NAME, issueMarker } from "@/lib/site-meta";
import { splitSentences } from "@/lib/text";
import { REMOVED_TEXT } from "@/lib/vocab";
import { R2_IDS } from "@/fixtures/src/site-r2";
import { SAT_BEFORE, SAT_INSIDE, specialIssue, weeklyIssue, withFront } from "@/tests/helpers/front-content";
import {
  EMPTY_CONTENT_DIR, SITE_CONTENT_DIR, clone, copyContent, dom, html, inLayout, repoPath, restoreSiteEnv, setSiteEnv,
} from "@/tests/helpers/site-render";

// next/font/google's functions exist only under Next's compiler; the layout gets plain class names here.
vi.mock("next/font/google", async () => (await import("@/tests/helpers/site-render")).nextFontMock());

// The state and effect hooks of React, kept where the StaleBanner tests can reach them. A render stores the effect it registers; the test
// runs it by hand, with a fake clock and a stand-in `document`, and reads the state the component set. Everything else of React is real.
interface RegisteredEffect {
  run: () => void | (() => void);
  deps: readonly unknown[] | undefined;
}
const hooks = vi.hoisted(() => ({
  state: undefined as unknown,
  sets: [] as unknown[],
  effects: [] as RegisteredEffect[],
  /** The one ref every `useRef()` gives: a test puts a stand-in element in `current` before it runs a registered effect. */
  ref: { current: null as unknown },
}));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  const base = { ...((actual as { default?: object }).default ?? {}), ...actual };
  const useState = (initial: unknown) => [
    hooks.state === undefined ? initial : hooks.state,
    (value: unknown) => {
      hooks.state = value;
      hooks.sets.push(value);
    },
  ];
  const useEffect = (run: () => void | (() => void), deps?: readonly unknown[]) => {
    hooks.effects.push({ run, deps });
  };
  const useRef = () => hooks.ref;
  const mocked = { ...base, useState, useEffect, useRef };
  return { ...mocked, default: mocked };
});

// `next/link` as it is, plus a `data-client-link` attribute on its anchor: the only way to tell a client route link from a plain `<a>` in markup.
// A `prefetch` prop is shown as `data-prefetch` (Link draws no attribute for it): the only way to read it back from markup.
vi.mock("next/link", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/link")>();
  const { createElement: h } = await import("react");
  const Link = (props: Record<string, unknown>) =>
    h(actual.default as never, { ...props, "data-client-link": "", "data-prefetch": props.prefetch === undefined ? undefined : String(props.prefetch) });
  return { ...actual, default: Link };
});

// ── Shared ────────────────────────────────────────────────────────────────────────────────────────

const quiet = { fresh: true, log: () => {} } as const;
const SAMPLE = loadContent(SITE_CONTENT_DIR, quiet);
const EMPTY = loadContent(EMPTY_CONTENT_DIR, quiet);
const NEWEST = newestBrief(SAMPLE)! as WeekdayBrief; // the sample holds weekday briefs only
/** The newest weekday brief of the sample: the old week's Sunday (2026-10-18). The newest edition of the busy sample is a day file (2026-11-04), `NEWEST`. */
const NEWEST_WEEKDAY = weekdayBriefs(SAMPLE).at(-1)!;

afterEach(restoreSiteEnv);

const read = (file: string): string => fs.readFileSync(repoPath(file), "utf8");
// The specifier of every static import of a file, in its order: `import x from "a";`, an import over several lines, and a bare side-effect
// import (`import "a";`, which runs the module and puts it in a client bundle as surely as a named one). The bare form is tried first so
// that it is not swallowed by the `from` of the statement after it. (tests/site.test.tsx walks the imports to any depth; this reads one file.)
const importSpecs = (text: string): string[] => [...text.matchAll(/^(?:import\s*(?=")|import\b[^;]*?\bfrom\s*)"([^"]+)";?/gm)].map((m) => m[1]!);

describe("importSpecs (the import reader of this file's client-file tests)", () => {
  it("reads a named import, one over several lines, a type import and a bare side-effect import, with or without a semicolon, in order", () => {
    const text = [
      'import { a } from "./a";',
      "import {",
      "  b,",
      "  c,",
      '} from "@/lib/b";',
      'import type { D } from "./d";',
      'import "@/lib/page-text";',
      'import "./bare-no-semicolon"',
      'import e from "./e"',
      "export const x = 1;",
    ].join("\n");
    expect(importSpecs(text)).toEqual(["./a", "@/lib/b", "./d", "@/lib/page-text", "./bare-no-semicolon", "./e"]);
  });
});

const EM = String.fromCodePoint(0x2014);
const EN = String.fromCodePoint(0x2013);

/** The footer's sentence as SPEC §7 "Page frame" writes it. */
const FOOTER_SENTENCE = "Written each morning by Claude, Anthropic's AI, without human review. Numbers are computed by scripts.";

/** The anchors of a markup, as `[text, href]`. */
const anchors = ($: ReturnType<typeof dom>, selector = "a"): [string, string | undefined][] =>
  $(selector).toArray().map((el) => [$(el).text(), $(el).attr("href")]);

// ── TabBar ────────────────────────────────────────────────────────────────────────────────────────

describe("TabBar (SPEC §7 Page frame)", () => {
  const main = mainTabs("en");
  const trackers = trackersTabs("en");
  const markedAt = (pathname: string): string[] => {
    const $ = dom(<TabBar {...main} pathname={pathname} />);
    return $('a[aria-current="page"]').toArray().map((el) => $(el).text());
  };

  it("is one nav landmark named by its label, listing its items in order as links", () => {
    const $ = dom(<TabBar {...main} pathname="/" />);
    expect($("nav").length).toBe(1);
    expect($("nav").attr("aria-label")).toBe("Main");
    expect(anchors($)).toEqual(MAIN_TABS.map((tab) => [pageText(tab.key, "en"), tab.path]));
    expect(anchors($).map(([text]) => text)).toEqual(["This week", "Issues", "Learn", "Ledger", "Trends", "Glossary", "What didn't hold up", "Archive", "Methodology", "About"]);
  });

  it("marks the main tab of the page's path with aria-current=page: This week on / alone, Archive on /brief/*, Issues and Learn on their pages, Ledger on its facet pages", () => {
    expect(markedAt("/")).toEqual(["This week"]);
    expect(markedAt("/brief/2026-10-18")).toEqual(["Archive"]);
    expect(markedAt("/brief/2026-10-18/")).toEqual(["Archive"]);
    expect(markedAt("/issues")).toEqual(["Issues"]);
    expect(markedAt("/issues/2026-12-12")).toEqual(["Issues"]);
    expect(markedAt("/issues/2026-so-far")).toEqual(["Issues"]);
    expect(markedAt("/learn")).toEqual(["Learn"]);
    expect(markedAt("/learn/what-is-a-preprint")).toEqual(["Learn"]);
    expect(markedAt("/ledger")).toEqual(["Ledger"]);
    expect(markedAt("/ledger/field/biology")).toEqual(["Ledger"]);
    expect(markedAt("/ledger/year/2026")).toEqual(["Ledger"]);
    expect(markedAt("/trends")).toEqual(["Trends"]);
    expect(markedAt("/glossary")).toEqual(["Glossary"]);
    expect(markedAt("/didnt-hold-up")).toEqual(["What didn't hold up"]);
    expect(markedAt("/archive")).toEqual(["Archive"]);
    expect(markedAt("/methodology")).toEqual(["Methodology"]);
    expect(markedAt("/about")).toEqual(["About"]);
  });

  it("marks no tab on a finding page, the 404 or a path that only looks like a tab's", () => {
    for (const pathname of ["/findings/bio-2026-0001", "/no-such-page", "/ledgers", "/aboutus", "/issuesx", "/learned", "/brief", "/feed.xml", "/og/brief/2026-10-18", "/og/issues/2026-12-12", "/zh/ledger"]) {
      expect(markedAt(pathname), pathname).toEqual([]);
    }
  });

  it("takes the page's path from usePathname() when no pathname is given, and a pathname prop wins over it", () => {
    const withRoute = (route: string | null, pathname?: string) =>
      load(html(createElement(PathnameContext.Provider, { value: route as string }, createElement(TabBar, { ...main, pathname }))));
    const marked = ($: ReturnType<typeof load>) => $('a[aria-current="page"]').toArray().map((el) => $(el).text());
    expect(marked(withRoute("/glossary"))).toEqual(["Glossary"]);
    expect(marked(withRoute("/ledger/rung/checked"))).toEqual(["Ledger"]);
    expect(marked(withRoute("/glossary", "/about"))).toEqual(["About"]);
  });

  it("marks no tab at all when the path cannot be read (never a wrong This week)", () => {
    expect(markedAt("")).toEqual([]);
    const $ = dom(<TabBar {...main} />);
    expect($("[aria-current]").length).toBe(0);
  });

  it("ignores an item's `current` flag in the main row: only the path decides, and only one tab is marked", () => {
    const flagged: TabBarProps = { ...main, items: main.items.map((item) => ({ ...item, current: item.href === "/about" })) };
    const $ = dom(<TabBar {...flagged} pathname="/glossary" />);
    expect($("[aria-current]").toArray().map((el) => $(el).text())).toEqual(["Glossary"]);
  });

  it("the sibling row marks this site's own tab aria-current=true, whatever the page, and links the siblings by their own addresses", () => {
    for (const pathname of ["/", "/ledger", "/findings/bio-2026-0001"]) {
      const $ = dom(<TabBar {...trackers} pathname={pathname} />);
      expect($("nav").attr("aria-label")).toBe("Trackers");
      expect(anchors($).map(([text]) => text)).toEqual(["ME", "Europe", "Cyber", "Unveiling"]);
      expect(anchors($).map(([, href]) => href)).toEqual(siblingLinks().map((l) => l.href));
      expect($("[aria-current]").toArray().map((el) => `${$(el).text()}=${$(el).attr("aria-current")}`), pathname).toEqual(["Unveiling=true"]);
      expect($('a[aria-current="page"]').length).toBe(0);
    }
  });

  it("a sibling's tab is a plain anchor to another site, never a client route; this site's own tab is a client route to /", () => {
    const $ = dom(<TabBar {...trackers} />);
    const routes = $("a[data-client-link]").toArray().map((a) => $(a).text());
    expect(routes).toEqual(["Unveiling"]);
    for (const [text, href] of anchors($)) {
      if (text === "Unveiling") expect(href).toBe("/");
      else expect(href, text).toMatch(/^https:\/\/[a-z0-9.-]+$/);
    }
    // The main row is all client routes, so the marker is not a coincidence of the mock.
    const main$ = dom(<TabBar {...main} pathname="/" />);
    expect(main$("a[data-client-link]")).toHaveLength(main.items.length);
  });

  it("is mono 11 px caps, 44 px tall and scrolls sideways with its scroll bar hidden, in both rows", () => {
    for (const props of [main, trackers]) {
      const $ = dom(<TabBar {...props} pathname="/" />);
      const nav = $("nav").attr("class")!.split(/\s+/);
      for (const cls of ["overflow-x-auto", "font-mono", "text-[11px]", "uppercase", "[scrollbar-width:none]"]) expect(nav, `${props.variant} ${cls}`).toContain(cls);
      for (const a of $("a").toArray()) {
        const classes = $(a).attr("class")!.split(/\s+/);
        expect(classes, $(a).text()).toContain("min-h-11");
        expect(classes, $(a).text()).toContain("whitespace-nowrap");
      }
    }
  });

  it("draws every tab's focus ring inside the tab, and in the page colour on the filled one, in both rows", () => {
    for (const [props, pathname] of [[main, "/trends"], [trackers, "/"]] as const) {
      const $ = dom(<TabBar {...props} pathname={pathname} />);
      let marked = 0;
      for (const a of $("a").toArray()) {
        const classes = $(a).attr("class")!.split(/\s+/);
        const here = $(a).attr("aria-current") !== undefined;
        marked += here ? 1 : 0;
        // The row scrolls sideways and so clips anything outside a tab: the ring is drawn inside it.
        expect(classes, `${props.variant} ${$(a).text()}`).toContain("focus-visible:-outline-offset-4");
        // On the ink-filled tab the ring takes the page colour; on the others it keeps the global one.
        expect(classes.includes("focus-visible:outline-bg"), `${props.variant} ${$(a).text()}`).toBe(here);
      }
      expect(marked, props.variant).toBe(1);
    }
  });

  it("fills the current tab with ink (bg-fg, text-bg) and no other", () => {
    const $ = dom(<TabBar {...main} pathname="/trends" />);
    const filled = $("a").toArray().filter((a) => $(a).hasClass("bg-fg")).map((a) => $(a).text());
    expect(filled).toEqual(["Trends"]);
    expect($('a[aria-current="page"]').hasClass("text-bg")).toBe(true);
  });

  describe("prefetch (a phone should not fetch the heaviest page in the background of every page)", () => {
    /** The `prefetch` prop each main tab's `Link` got, by label: `undefined` is the framework's default. */
    const prefetchAt = (pathname: string): Record<string, string | undefined> => {
      const $ = dom(<TabBar {...main} pathname={pathname} />);
      return Object.fromEntries($("a").toArray().map((a) => [$(a).text(), $(a).attr("data-prefetch")]));
    };

    it("the server marks the Trends tab alone as heavy (prefetch: false); the other nine tabs carry no setting", () => {
      expect(main.items.filter((item) => item.prefetch === false).map((item) => item.href)).toEqual(["/trends"]);
      expect(main.items.filter((item) => item.prefetch !== undefined && item.prefetch !== false)).toEqual([]);
      expect(trackers.items.filter((item) => item.prefetch !== undefined)).toEqual([]);
    });

    it("a heavy tab is not prefetched, and neither is the tab of the page the reader is on; every other tab keeps the default", () => {
      expect(prefetchAt("/about")).toEqual({
        "This week": undefined, Issues: undefined, Learn: undefined, Ledger: undefined, Trends: "false", Glossary: undefined, "What didn't hold up": undefined, Archive: undefined,
        Methodology: undefined, About: "false",
      });
      expect(prefetchAt("/trends")).toEqual({
        "This week": undefined, Issues: undefined, Learn: undefined, Ledger: undefined, Trends: "false", Glossary: undefined, "What didn't hold up": undefined, Archive: undefined,
        Methodology: undefined, About: undefined,
      });
      expect(prefetchAt("/ledger/field/biology").Ledger).toBe("false");
      expect(prefetchAt("/brief/2026-10-18").Archive).toBe("false");
      expect(prefetchAt("/")["This week"]).toBe("false");
      expect(Object.values(prefetchAt("/findings/bio-2026-0001")).filter((v) => v === "false")).toHaveLength(1); // no tab is current: Trends alone
    });

    it("in the sibling row only this site's own tab is a Link, and it is not prefetched (it is the page the reader is on); a sibling is a plain anchor", () => {
      const $ = dom(<TabBar {...trackers} pathname="/" />);
      const links = $("a[data-client-link]").toArray();
      expect(links.map((a) => $(a).text())).toEqual(["Unveiling"]);
      expect($(links[0]).attr("data-prefetch")).toBe("false");
      expect($("a:not([data-client-link])[data-prefetch]")).toHaveLength(0);
    });
  });

  describe("keyboard focus brings a partly hidden tab wholly into view (the row scrolls sideways)", () => {
    interface Box { left: number; right: number }
    /** The `onFocus` the real `TabBar` puts on its nav: the component runs inside a render (its hooks need one) and the element it returns is read. */
    const navOnFocus = (props: TabBarProps): ((event: unknown) => void) => {
      let nav: { props: { onFocus?: (event: unknown) => void } } | undefined;
      const Probe = () => {
        nav = TabBar({ ...props, pathname: "/" }) as unknown as typeof nav;
        return null;
      };
      html(<Probe />);
      expect(typeof nav!.props.onFocus).toBe("function");
      return nav!.props.onFocus!;
    };
    /** A stand-in row (the screen's 16 px margin, 343 px wide) and a tab at `box`, with `:focus-visible` matching or not; no scrollIntoView, so a call throws. */
    const focus = (box: Box, scrollLeft: number, visible = true, props: TabBarProps = main) => {
      const nav = { scrollLeft, getBoundingClientRect: (): Box => ({ left: 16, right: 359 }) };
      const asked: string[] = [];
      const tab = { matches: (selector: string) => (asked.push(selector), selector === ":focus-visible" && visible), getBoundingClientRect: (): Box => box };
      navOnFocus(props)({ currentTarget: nav, target: tab });
      return { scrollLeft: nav.scrollLeft, asked };
    };

    it("a tab cut by the row's right edge is scrolled in by exactly the part that was hidden", () => {
      expect(focus({ left: 300, right: 389 }, 120).scrollLeft).toBe(120 + 30);
      expect(focus({ left: 300, right: 389 }, 0).scrollLeft).toBe(30);
    });

    it("rounds up a fractional overhang on either edge, so that no sliver of the tab or of its focus ring stays hidden", () => {
      expect(focus({ left: 300, right: 359.2 }, 10).scrollLeft).toBe(11);
      expect(focus({ left: 270.5, right: 359.01 }, 10).scrollLeft).toBe(11);
      // The row starts at 16: a tab at 15.5 hides half a pixel on the left, and a step of 0 (what Math.floor(0.5) gives) would leave that sliver hidden.
      expect(focus({ left: 15.5, right: 100 }, 50).scrollLeft).toBe(49);
      expect(focus({ left: -3.2, right: 80 }, 40).scrollLeft).toBe(40 - 20);
    });

    it("a tab cut by the row's left edge is scrolled in by the part that was hidden (Shift+Tab)", () => {
      expect(focus({ left: 4, right: 190 }, 100).scrollLeft).toBe(100 - 12);
      expect(focus({ left: -147, right: 37 }, 472).scrollLeft).toBe(472 - 163);
    });

    it("a tab that is wholly in view, or flush with an edge, leaves the row where it is", () => {
      expect(focus({ left: 16, right: 100 }, 50).scrollLeft).toBe(50);
      expect(focus({ left: 120, right: 200 }, 50).scrollLeft).toBe(50);
      expect(focus({ left: 275, right: 359 }, 50).scrollLeft).toBe(50);
    });

    it("moves the row for the keyboard only: a mouse press or a tap (not :focus-visible) leaves it, and it asks for :focus-visible alone", () => {
      const pressed = focus({ left: 300, right: 389 }, 120, false);
      expect(pressed.scrollLeft).toBe(120);
      expect(pressed.asked).toEqual([":focus-visible"]);
      expect(focus({ left: 300, right: 389 }, 120, true).asked).toEqual([":focus-visible"]);
    });

    it("both rows have the handler, on the nav (React's onFocus bubbles from the links), and a link has none of its own", () => {
      for (const props of [main, trackers]) {
        expect(typeof navOnFocus(props)).toBe("function");
        expect(focus({ left: 300, right: 389 }, 0, true, props).scrollLeft, props.variant).toBe(30);
      }
      const code = read("components/layout/TabBar.tsx").split("\n").filter((line) => !line.trimStart().startsWith("//")).join("\n");
      expect(code.match(/\bonFocus=/g)).toEqual(["onFocus="]);
      expect(code).toMatch(/<nav\b[^>]*\bonFocus=\{nudgeFocusedTab\}/);
    });
  });

  it("draws every label as text, whatever it holds", () => {
    const hostile: TabBarProps = { variant: "main", label: '<b>"Main"</b>', items: [{ href: "/", label: "<script>1</script>" }, { href: "/about", label: "&amp;" }] };
    const $ = dom(<TabBar {...hostile} pathname="/about" />);
    expect($("script, b").length).toBe(0);
    expect($("nav").attr("aria-label")).toBe('<b>"Main"</b>');
    expect(anchors($)).toEqual([["<script>1</script>", "/"], ["&amp;", "/about"]]);
  });

  describe("scrolling the marked tab into view (the main row is wider than a phone)", () => {
    /**
     * A stand-in tab row `clientWidth` px wide whose marked tab is `tabWidth` px wide and starts `tabLeft` px from the row's start, with the
     * row scrolled by `scrollLeft` (screen positions, as getBoundingClientRect() gives them; the row starts 16 px from the screen's edge).
     * It has no scrollIntoView, so a call to one throws.
     */
    const row = (tabLeft: number, tabWidth: number, scrollLeft = 0, marked = true, clientWidth = 343) => {
      const nav = {
        scrollLeft,
        clientWidth,
        getBoundingClientRect: () => ({ left: 16, width: clientWidth }),
        querySelector: (selector: string) =>
          marked && selector === "[aria-current]" ? { getBoundingClientRect: () => ({ left: 16 + tabLeft - nav.scrollLeft, width: tabWidth }) } : null,
      };
      return nav;
    };
    /** Draws the row on the server, puts `nav` where the ref would hold the real nav, and gives the one effect the component registered. */
    const mountRow = (props: TabBarProps, pathname: string | undefined, nav: object | null): RegisteredEffect => {
      hooks.effects.length = 0;
      hooks.ref.current = nav;
      html(<TabBar {...props} pathname={pathname} />);
      expect(hooks.effects).toHaveLength(1);
      return hooks.effects[0]!;
    };
    beforeEach(() => {
      hooks.effects.length = 0;
      hooks.ref.current = null;
    });
    afterEach(() => {
      hooks.effects.length = 0;
      hooks.ref.current = null;
    });

    it("runs once for a page and again when the marked tab changes: it depends on the marked tab's address", () => {
      expect(mountRow(main, "/about", null).deps).toEqual(["/about"]);
      expect(mountRow(main, "/glossary", null).deps).toEqual(["/glossary"]);
      expect(mountRow(main, "/brief/2026-10-18", null).deps).toEqual(["/archive"]);
      expect(mountRow(main, "/", null).deps).toEqual(["/"]);
      expect(mountRow(main, "/issues/2026-12-12", null).deps).toEqual(["/issues"]);
      expect(mountRow(main, "/no-such-page", null).deps).toEqual([null]);
      expect(mountRow(trackers, "/", null).deps).toEqual([null]);
    });

    it("brings a marked tab that lies beyond the right edge to the middle of the row (a phone on /about sees the marked tab)", () => {
      const nav = row(640, 90);
      mountRow(main, "/about", nav).run();
      expect(nav.scrollLeft).toBeCloseTo(640 - (343 - 90) / 2, 5);
    });

    it("brings a tab that is only partly in view, on either edge, fully in", () => {
      const right = row(300, 90);
      mountRow(main, "/archive", right).run();
      expect(right.scrollLeft).toBeCloseTo(300 - (343 - 90) / 2, 5);
      const left = row(380, 90, 400);
      mountRow(main, "/archive", left).run();
      expect(left.scrollLeft).toBeCloseTo(380 - (343 - 90) / 2, 5);
    });

    it("scrolls back to the start for a marked tab at the start, never below 0", () => {
      const nav = row(0, 60, 400);
      mountRow(main, "/", nav).run();
      expect(nav.scrollLeft).toBe(0);
      const near = row(10, 80, 400);
      mountRow(main, "/trends", near).run();
      expect(near.scrollLeft).toBe(0);
    });

    it("leaves the row where the reader put it when the marked tab is already wholly in view", () => {
      const start = row(0, 60);
      mountRow(main, "/", start).run();
      expect(start.scrollLeft).toBe(0);
      const middle = row(120, 80, 50);
      mountRow(main, "/trends", middle).run();
      expect(middle.scrollLeft).toBe(50);
      const flush = row(257, 86); // its right edge is the row's right edge
      mountRow(main, "/trends", flush).run();
      expect(flush.scrollLeft).toBe(0);
    });

    it("does nothing with no marked tab (a 404 or a finding page) or with no row mounted yet", () => {
      const none = row(640, 90, 120, false);
      mountRow(main, "/findings/bio-2026-0001", none).run();
      expect(none.scrollLeft).toBe(120);
      expect(() => mountRow(main, "/about", null).run()).not.toThrow();
    });

    it("also brings the sibling row's marked tab (this site's own) into view", () => {
      const nav = row(300, 100, 0, true, 343);
      mountRow(trackers, "/", nav).run();
      expect(nav.scrollLeft).toBeCloseTo(300 - (343 - 100) / 2, 5);
    });

    it("moves the row sideways only: no scrollIntoView, which would move the page up or down, and the ref is on the nav", () => {
      const text = read("components/layout/TabBar.tsx");
      const code = text.split("\n").filter((line) => !line.trimStart().startsWith("//")).join("\n");
      expect(code).not.toMatch(/scrollIntoView|scrollTo\(|scrollBy\(|window\./);
      expect(code).toMatch(/<nav\b[^>]*\bref=\{navRef\}/);
      expect(code).toMatch(/\.scrollLeft\s*=/);
    });
  });

  it("is a client component whose imports are next/link, next/navigation, react and ./props alone", () => {
    const text = read("components/layout/TabBar.tsx");
    expect(text.trimStart().startsWith('"use client";')).toBe(true);
    expect(importSpecs(text).sort()).toEqual(["./props", "next/link", "next/navigation", "react"]);
  });
});

// ── StaleBanner ───────────────────────────────────────────────────────────────────────────────────

describe("StaleBanner (SPEC §7 Page frame, the stale rule schedule.stale_after)", () => {
  const TEXT = "Not updated today. Last edition: 18 Oct 2026, 03:55 Taipei";
  const props = { lastDate: "2026-10-18", text: TEXT, staleAfter: "08:00" };
  const handlers = new Map<string, Set<() => void>>();
  const stand = {
    addEventListener: vi.fn((type: string, fn: () => void) => {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: () => void) => void handlers.get(type)?.delete(fn)),
  };
  const fire = (type: string) => [...(handlers.get(type) ?? [])].forEach((fn) => fn());

  beforeEach(() => {
    hooks.state = undefined;
    hooks.sets.length = 0;
    hooks.effects.length = 0;
    handlers.clear();
    stand.addEventListener.mockClear();
    stand.removeEventListener.mockClear();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("document", stand);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Draws the banner, then runs the effect it registered; returns its cleanup. */
  function mount(at: string, over: Partial<typeof props> = {}): () => void {
    vi.useFakeTimers({ now: new Date(at) });
    html(<StaleBanner {...props} {...over} />);
    const cleanup = hooks.effects.at(-1)!.run();
    expect(typeof cleanup).toBe("function");
    return cleanup as () => void;
  }
  const drawn = (over: Partial<typeof props> = {}) => dom(<StaleBanner {...props} {...over} />);

  it("draws nothing on the server or on the first render, stale or not, and arms one effect for the edition and the hour", () => {
    vi.useFakeTimers({ now: new Date("2026-10-19T00:30:00Z") });
    expect(html(<StaleBanner {...props} />)).toBe("");
    expect(hooks.effects).toHaveLength(1);
    expect(hooks.effects[0]!.deps).toEqual(["2026-10-18", "08:00"]);
    expect(hooks.sets).toEqual([]);
    expect(html(<StaleBanner {...props} lastDate="2026-10-01" />)).toBe("");
  });

  it("reads the reader's clock at once, and when the newest edition is from before today and 08:00 Taipei has come, draws the inverted status banner", () => {
    mount("2026-10-19T00:30:00Z"); // 08:30 Taipei on the 19th; it is only 00:30 in UTC
    expect(hooks.state).toBe(true);
    const $ = drawn();
    expect($('div[role="status"]')).toHaveLength(1);
    expect($('[role="status"]').text()).toBe(TEXT);
    const classes = $('[role="status"]').attr("class")!.split(/\s+/);
    for (const cls of ["w-full", "bg-fg", "text-bg", "font-mono", "uppercase"]) expect(classes, cls).toContain(cls);
    expect($("body").children()).toHaveLength(1);
  });

  it("uses Taipei's clock, not the device's: at 07:59 in Taipei yesterday's edition is not yet stale", () => {
    mount("2026-10-18T23:59:30Z"); // 07:59:30 Taipei on the 19th; 23:59 on the 18th in UTC
    expect(hooks.state).toBe(false);
    expect(drawn().root().text()).toBe("");
  });

  it("an edition of today, or of a later day, is never stale", () => {
    mount("2026-10-19T00:30:00Z", { lastDate: "2026-10-19" });
    expect(hooks.state).toBe(false);
    hooks.effects.length = 0;
    mount("2026-10-19T00:30:00Z", { lastDate: "2026-10-20" });
    expect(hooks.state).toBe(false);
  });

  it("an edition older than yesterday is stale from midnight Taipei, before the hour", () => {
    mount("2026-10-19T00:30:00Z", { lastDate: "2026-10-16" });
    expect(hooks.state).toBe(true);
    hooks.state = undefined;
    hooks.effects.length = 0;
    mount("2026-10-18T16:30:00Z", { lastDate: "2026-10-16" }); // 00:30 Taipei on the 19th
    expect(hooks.state).toBe(true);
  });

  it("honours the hour it is given (run.json schedule.stale_after), not a fixed 08:00", () => {
    mount("2026-10-19T00:30:00Z", { staleAfter: "09:00" }); // 08:30 Taipei
    expect(hooks.state).toBe(false);
    hooks.state = undefined;
    hooks.effects.length = 0;
    mount("2026-10-19T00:30:00Z", { staleAfter: "08:30" });
    expect(hooks.state).toBe(true);
  });

  it("checks again every 60 seconds, not sooner or later: 07:59:30 turns stale on the tick after 08:00", () => {
    mount("2026-10-18T23:59:30Z");
    expect(hooks.sets).toEqual([false]);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(59_999);
    expect(hooks.sets).toEqual([false]);
    vi.advanceTimersByTime(1); // 08:00:30 Taipei
    expect(hooks.sets).toEqual([false, true]);
    expect(drawn().root().find('[role="status"]').text()).toBe(TEXT);
    vi.advanceTimersByTime(60_000);
    expect(hooks.sets).toEqual([false, true, true]);
  });

  it("checks again whenever the page's visibility changes, at once and without waiting for the timer", () => {
    mount("2026-10-18T23:59:30Z");
    expect(stand.addEventListener).toHaveBeenCalledTimes(1);
    expect(stand.addEventListener.mock.calls[0]![0]).toBe("visibilitychange");
    expect(hooks.state).toBe(false);
    vi.setSystemTime(new Date("2026-10-19T00:00:10Z")); // 08:00:10 Taipei, no timer has fired
    fire("visibilitychange");
    expect(hooks.state).toBe(true);
    vi.setSystemTime(new Date("2026-10-18T23:00:00Z")); // 07:00 Taipei: every event checks again, not only the first
    fire("visibilitychange");
    expect(hooks.state).toBe(false);
  });

  it("stops its timer and removes its listener when the page unmounts or the props change", () => {
    const cleanup = mount("2026-10-19T00:30:00Z");
    expect(vi.getTimerCount()).toBe(1);
    expect(handlers.get("visibilitychange")?.size).toBe(1);
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
    expect(stand.removeEventListener).toHaveBeenCalledTimes(1);
    expect(stand.removeEventListener.mock.calls[0]![0]).toBe("visibilitychange");
    expect(stand.removeEventListener.mock.calls[0]![1]).toBe(stand.addEventListener.mock.calls[0]![1]);
    expect(handlers.get("visibilitychange")?.size).toBe(0);
  });

  it("draws its text, never markup", () => {
    mount("2026-10-19T00:30:00Z");
    const $ = drawn();
    expect($('[role="status"]')).toHaveLength(1);
    expect($('[role="status"]').children()).toHaveLength(0);
  });

  it("is a client component whose imports are react, lib/stale and ./props alone", () => {
    const text = read("components/layout/StaleBanner.tsx");
    expect(text.trimStart().startsWith('"use client";')).toBe(true);
    expect(importSpecs(text).sort()).toEqual(["./props", "@/lib/stale", "react"]);
  });

  it("is given the newest edition's date, its words and run.json's hour by the server-side builder, which builds the words from staleBanner()", () => {
    const words = staleBanner(NEWEST.date, NEWEST.published_at);
    expect(staleBannerPropsFor(SAMPLE)).toEqual({ lastDate: NEWEST.date, text: words.en, staleAfter: STALE_AFTER });
    expect(staleBannerPropsFor(SAMPLE, "en")).toEqual(staleBannerPropsFor(SAMPLE));
    expect(staleBannerPropsFor(SAMPLE, "zh")).toEqual({ lastDate: NEWEST.date, text: words.zh, staleAfter: STALE_AFTER });
    expect(staleBannerPropsFor(EMPTY)).toBeNull();
    expect(staleBannerPropsFor(EMPTY, "zh")).toBeNull();
  });

  it("carries no page text to the browser: neither client file imports lib/page-text, lib/i18n or lib/vocab, and the props hold no published_at", () => {
    for (const file of ["components/layout/StaleBanner.tsx", "lib/stale.ts"]) {
      const text = read(file);
      expect(importSpecs(text).filter((spec) => /page-text|i18n|vocab/.test(spec)), file).toEqual([]);
    }
    expect(Object.keys(staleBannerPropsFor(SAMPLE)!).sort()).toEqual(["lastDate", "staleAfter", "text"]);
  });
});

// ── Masthead ──────────────────────────────────────────────────────────────────────────────────────

describe("Masthead (SPEC §7 Page frame)", () => {
  const props = mastheadPropsFor(SAMPLE);
  let $: ReturnType<typeof dom>;
  beforeAll(() => {
    $ = dom(<Masthead {...props} />);
  });

  it("is one <header> holding the sibling row first and the main row last, two nav landmarks with different names", () => {
    expect($("header")).toHaveLength(1);
    expect($("header").children().first().is("nav")).toBe(true);
    expect($("header").children().last().is("nav")).toBe(true);
    expect($("nav").toArray().map((el) => $(el).attr("aria-label"))).toEqual(["Trackers", "Main"]);
    expect(new Set($("nav").toArray().map((el) => $(el).attr("aria-label"))).size).toBe(2);
  });

  it("shows the wordmark Unveiling Tracker in Newsreader 600 with the first word in italic, linking /", () => {
    const wordmark = $("header p a[href='/']");
    expect(wordmark).toHaveLength(1);
    expect(wordmark.text()).toBe("Unveiling Tracker");
    expect(wordmark.find("span.italic").text()).toBe("Unveiling");
    expect(wordmark.clone().children().remove().end().text()).toBe(" Tracker");
    const classes = wordmark.parent().attr("class")!.split(/\s+/);
    expect(classes).toContain("font-display");
    expect(classes).toContain("font-semibold");
  });

  it("holds no heading: the one h1 of a page is the page's own", () => {
    expect($("h1, h2, h3, h4, h5, h6, [role='heading']")).toHaveLength(0);
  });

  it("gives every link of the masthead a 44 px tap target, the wordmark's included", () => {
    expect($("header a").length).toBe(4 + 10 + 1);
    for (const a of $("header a").toArray()) expect($(a).attr("class")!.split(/\s+/), $(a).text()).toContain("min-h-11");
    const wordmark = $("header p a[href='/']");
    expect(wordmark.attr("class")!.split(/\s+/)).toEqual(expect.arrayContaining(["inline-flex", "min-h-11", "items-center"]));
  });

  it("shows the tagline, the newest edition's Taipei date and time, and its Pace sentence", () => {
    const text = $("header").text();
    expect(text).toContain(SITE_TAGLINE.en);
    // The newest edition of the busy sample is the day file of 2026-11-04 (a day file has no Pace sentence; the masthead reads the newest metrics file's).
    expect(NEWEST.date).toBe(R2_IDS.newestDate);
    expect($("p.kicker").text()).toBe(`${longDateText(NEWEST.date).en} · Published 03:36 Taipei`);
    expect($("p.kicker").text()).toBe("Wednesday 4 November 2026 · Published 03:36 Taipei");
    const sentence = newestMetrics(SAMPLE)!.pace.sentence.en;
    const pace = $("header p").toArray().map((el) => $(el).text()).filter((p) => p === sentence);
    expect(pace).toHaveLength(1);
    expect(sentence).toMatch(/^The Pace: /);
  });

  it("reads a weekday brief as the newest edition when no day file is loaded: the old week's Sunday and its time", () => {
    const week = mastheadPropsFor({ briefs: weekdayBriefs(SAMPLE), metrics: SAMPLE.metrics });
    expect(dom(<Masthead {...week} />)("p.kicker").text()).toBe(`${longDateText(NEWEST_WEEKDAY.date).en} · Published 03:55 Taipei`);
    expect(dom(<Masthead {...week} />)("p.kicker").text()).toBe("Sunday 18 October 2026 · Published 03:55 Taipei");
  });

  it("has no language switch, no Chinese text and no day count", () => {
    const text = $("header").text();
    expect(text).not.toMatch(/\p{Script=Han}/u);
    expect(text).not.toMatch(/English\s*·/);
    expect($("[hreflang], [lang]")).toHaveLength(0);
    expect($('nav[aria-label="Language"], a[href^="/zh"]')).toHaveLength(0);
    expect(text).not.toMatch(/\bday\s+\d+\b/i);
    expect(text).not.toMatch(/\bno\.\s*\d+\b/i);
  });

  it("marks late editions in the time line, through editionTime()", () => {
    const late = mastheadPropsFor({ briefs: [{ ...clone(NEWEST_WEEKDAY), late: true, published_at: "2026-10-18T09:40:00+08:00" }], metrics: SAMPLE.metrics });
    expect(dom(<Masthead {...late} />)("p.kicker").text()).toBe("Sunday 18 October 2026 · Published 09:40 Taipei (late)");
  });

  it("with no edition leaves out the date, the time and the Pace sentence, and keeps the wordmark, the tagline and both rows", () => {
    const empty = dom(<Masthead {...mastheadPropsFor(EMPTY)} />);
    expect(empty("p.kicker")).toHaveLength(0);
    expect(empty("header p").toArray().map((el) => empty(el).text())).toEqual(["Unveiling Tracker", SITE_TAGLINE.en]);
    expect(empty("nav")).toHaveLength(2);
    expect(empty("header p a[href='/']").text()).toBe("Unveiling Tracker");
  });

  it("splits the wordmark at the first space, and a one-word name is all italic", () => {
    const named = (siteName: string) => dom(<Masthead {...props} siteName={siteName} />)("header p a[href='/']");
    expect(named("Alpha Beta Gamma").find("span.italic").text()).toBe("Alpha");
    expect(named("Alpha Beta Gamma").text()).toBe("Alpha Beta Gamma");
    expect(named("Solo").find("span.italic").text()).toBe("Solo");
    expect(named("Solo").text()).toBe("Solo");
  });

  it("draws the tagline, the date line and the Pace sentence as text, whatever they hold", () => {
    const hostile = dom(
      <Masthead
        {...props}
        tagline={"<script>alert(1)</script>"}
        edition={{ dateText: "<b>date</b>", timeText: "&amp;" }}
        paceSentence={'<img src=x onerror="alert(1)"> The Pace'}
      />,
    );
    expect(hostile("script, b, img")).toHaveLength(0);
    expect(hostile("header").text()).toContain("<script>alert(1)</script>");
    expect(hostile("p.kicker").text()).toBe("<b>date</b> · &amp;");
    expect(hostile("header").text()).toContain('<img src=x onerror="alert(1)"> The Pace');
  });

  it("is a server component that imports TabBar and nothing from lib/site or lib/content", () => {
    const text = read("components/layout/Masthead.tsx");
    expect(text).not.toMatch(/^"use client"/);
    expect(importSpecs(text).sort()).toEqual(["./TabBar", "./props", "next/link"]);
  });

  it("draws the same rows the frame builders give it, for the sample's newest edition", () => {
    expect(anchors($, "nav[aria-label='Main'] a")).toEqual(mainTabs("en").items.map((i) => [i.label, i.href]));
    expect(anchors($, "nav[aria-label='Trackers'] a").map(([text]) => text)).toEqual(trackersTabs("en").items.map((i) => i.label));
    expect($("nav[aria-label='Trackers'] a[aria-current='true']").text()).toBe("Unveiling");
  });
});

// ── Footer ────────────────────────────────────────────────────────────────────────────────────────

describe("Footer (SPEC §7 Page frame)", () => {
  const props = footerPropsFor(SAMPLE);
  let $: ReturnType<typeof dom>;
  beforeAll(() => {
    $ = dom(<Footer {...props} />);
  });

  it("is one <footer> with the spec's sentence, and no heading, nav or banner of its own", () => {
    expect($("footer")).toHaveLength(1);
    expect($("footer p").first().text()).toBe(FOOTER_SENTENCE);
    expect($("nav, header, main, h1, h2, h3, [role='note'], [role='status']")).toHaveLength(0);
    // A role can make a landmark or a heading out of any element, so the roles are looked for as well as the tags.
    expect($("[role='navigation'], [role='banner'], [role='main'], [role='heading'], [role='search'], [role='region'], [role='complementary']")).toHaveLength(0);
    expect($("[role]").toArray().map((el) => `${el.tagName}=${$(el).attr("role")}`)).toEqual([]);
  });

  it("links the data credits at the literal /about#credits, the repository, and the RSS feed, in that order", () => {
    expect(anchors($)).toEqual([
      ["Data credits", "/about#credits"],
      ["Code and data on GitHub", repoUrl()],
      ["RSS", "/feed.xml"],
    ]);
    expect($("a").first().attr("href")).toBe("/about#credits");
    expect(FEED_PATH).toBe("/feed.xml");
  });

  it("opens the repository in the same tab with rel=noopener noreferrer, and no link has a target", () => {
    const repo = $(`a[href="${repoUrl()}"]`);
    expect(repo.attr("rel")).toBe("noopener noreferrer");
    expect($("a[target]")).toHaveLength(0);
    expect(repoUrl()).toMatch(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
  });

  it("gives each link a 44 px tap target", () => {
    for (const a of $("a").toArray()) expect($(a).hasClass("tap"), $(a).text()).toBe(true);
  });

  it("shows the last-updated time of the newest edition, in Taipei's time with the zone named, and none with no edition", () => {
    expect($("footer").text()).toContain(lastUpdated(NEWEST.date, NEWEST.published_at).en);
    expect($("footer").text()).toContain("Last updated: 4 Nov 2026, 03:36 Taipei");
    const week = dom(<Footer {...footerPropsFor({ briefs: weekdayBriefs(SAMPLE) })} />);
    expect(week("footer").text()).toContain("Last updated: 18 Oct 2026, 03:55 Taipei");
    const none = dom(<Footer {...footerPropsFor(EMPTY)} />);
    expect(none("footer").text()).not.toContain("Last updated");
    expect(none("footer p")).toHaveLength(1);
    expect(none("a")).toHaveLength(3);
  });

  it("draws the repository link as plain text when safeHref() would refuse it, and every word as text", () => {
    const refused = dom(<Footer {...props} repoHref="javascript:alert(1)" />);
    expect(anchors(refused).map(([text]) => text)).toEqual(["Data credits", "RSS"]);
    expect(refused("footer").text()).toContain("Code and data on GitHub");
    const hostile = dom(<Footer {...props} writtenText="<script>1</script>" updatedText={"<b>x</b>"} rssLabel={"<i>RSS</i>"} />);
    expect(hostile("script, b, i")).toHaveLength(0);
    expect(hostile("footer").text()).toContain("<script>1</script>");
  });

  it("is a server component that reads no content folder", () => {
    const text = read("components/layout/Footer.tsx");
    expect(text).not.toMatch(/^"use client"/);
    expect(text).not.toMatch(/@\/lib\/(?:content|site-data)/);
  });
});

// ── SampleBanner ──────────────────────────────────────────────────────────────────────────────────

describe("SampleBanner (SPEC §7 Page frame, §6 sample mode)", () => {
  it("is a role=note strip with the banner's words and the folder in mono, coloured by the two sample tokens", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const $ = dom(<SampleBanner {...sampleBannerProps()} />);
    expect($('[role="note"]')).toHaveLength(1);
    expect($('[role="note"]').text()).toBe(`Preview data, not the published brief · ${SITE_CONTENT_DIR}`);
    expect($('[role="note"] span').attr("class")).toContain("font-mono");
    expect($('[role="note"] span').text()).toBe(SITE_CONTENT_DIR);
    const classes = $('[role="note"]').attr("class")!.split(/\s+/);
    expect(classes).toContain("bg-sample-bg");
    expect(classes).toContain("text-sample-fg");
  });

  it("draws the folder as text", () => {
    const $ = dom(<SampleBanner dir={"<b>x</b>"} text={"<i>Preview</i>"} />);
    expect($("b, i")).toHaveLength(0);
    expect($('[role="note"]').text()).toBe("<i>Preview</i> · <b>x</b>");
  });

  it("is shown by the layout in sample mode, for the sample and the empty folder, and in no other folder", () => {
    const banners = (dir: string) => {
      setSiteEnv({ dir });
      return inLayout(RootLayout, "/", <h1>Child</h1>)('[role="note"]').length;
    };
    expect(banners(SITE_CONTENT_DIR)).toBe(1);
    expect(banners(EMPTY_CONTENT_DIR)).toBe(1);
    expect(banners(copyContent())).toBe(0);
    expect(banners(copyContent(EMPTY_CONTENT_DIR))).toBe(0);
  });
});

// ── The 404 body ──────────────────────────────────────────────────────────────────────────────────

describe("The 404 body (SPEC §6 \"The 404\")", () => {
  it("is a default export that takes no props, so app/global-not-found.tsx can draw it inside the frame", () => {
    expect(NotFound.length).toBe(0);
    expect(typeof NotFound).toBe("function");
  });

  it("has one h1, Not found, a line saying there is no page here, and links to the archive and the home page", () => {
    const $ = dom(<NotFound />);
    expect($("h1")).toHaveLength(1);
    expect($("h1").text()).toBe("Not found");
    expect($(".column").text()).toContain("There is no page here.");
    expect(anchors($)).toEqual([["Browse the archive", "/archive"], ["Back to the home page", "/"]]);
    for (const a of $("a").toArray()) expect($(a).hasClass("tap")).toBe(true);
  });

  it("is drawn inside the layout as the frame's page: both rows, no tab marked, one h1", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const $ = inLayout(RootLayout, "/no-such-page", <NotFound />);
    expect($("main#main h1")).toHaveLength(1);
    expect($("h1")).toHaveLength(1);
    expect($('nav[aria-label="Main"] [aria-current]')).toHaveLength(0);
    expect($("nav")).toHaveLength(2);
  });

  it("is the same body in the global 404 document, with no tab marked", () => {
    setSiteEnv({ dir: EMPTY_CONTENT_DIR });
    const $ = inLayout(GlobalNotFound, "/no-such-page", null);
    expect($("html").attr("lang")).toBe("en");
    expect($("main#main h1").text()).toBe("Not found");
    expect($('nav[aria-label="Main"] [aria-current]')).toHaveLength(0);
    expect(anchors($, "main#main a")).toEqual([["Browse the archive", "/archive"], ["Back to the home page", "/"]]);
  });

  it("sets its own title and description, the same as the global 404's, so the in-group 404 is not titled by the layout's fallback", () => {
    expect(notFoundMetadata.title).toBe("Not found · Unveiling Tracker");
    expect(notFoundMetadata.title).toBe(`${pageText("notFound.title", "en")} · ${SITE_NAME}`);
    expect(notFoundMetadata.description).toBe(SITE_TAGLINE.en);
    expect(notFoundMetadata).toEqual(globalNotFoundMetadata);
    expect(notFoundMetadata.title).not.toBe(`${SITE_NAME}: ${SITE_TAGLINE.en}`);
  });

  // KNOWN LIMIT (SPEC §0.4 row 420): `TabBar` reads the browser's path (`usePathname()`), and a 404 drawn
  // for an address under a tab's own path (an unknown `/brief/<date>`, `/ledger/<facet>/<value>`, or anything under `/about`) has that path
  // while it is a 404, so the tab of the path is marked. A fix would need the list of real pages passed in by
  // components/layout/frame.ts; SPEC §7 states the limit instead, and this test pins it.
  it("known limit: a 404 under a tab's own path marks that tab, because the frame reads the browser's path, and an unmatched path marks none", () => {
    const marked = (route: string) => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      return inLayout(RootLayout, route, <NotFound />)('nav[aria-label="Main"] [aria-current="page"]').toArray().map((el) => el.children.map((c) => ("data" in c ? c.data : "")).join(""));
    };
    expect(marked("/no-such-page")).toEqual([]);
    expect(marked("/brief/2020-01-01")).toEqual(["Archive"]);
    expect(marked("/ledger/field/nope")).toEqual(["Ledger"]);
    expect(marked("/about/x")).toEqual(["About"]);
  });
});

// ── The R2 frame (SPEC §7 "Page frame") ─────────────────────────────────────────────────────────

describe("The frame of R2 (SPEC §7 \"Page frame\")", () => {
  it("MAIN_TABS holds ten tabs, This week first and on /, then Issues and Learn, with the old ones after them in their old order", () => {
    expect(MAIN_TABS.map((tab) => tab.path)).toEqual(["/", "/issues", "/learn", "/ledger", "/trends", "/glossary", "/didnt-hold-up", "/archive", "/methodology", "/about"]);
    expect(MAIN_TABS.map((tab) => tab.key)).toEqual([
      "nav.today", "nav.issues", "nav.learn", "nav.ledger", "nav.trends", "nav.glossary", "nav.didntHoldUp", "nav.archive", "nav.methodology", "nav.about",
    ]);
    expect(mainTabs("en").items.map((item) => item.label)).toEqual(["This week", "Issues", "Learn", "Ledger", "Trends", "Glossary", "What didn't hold up", "Archive", "Methodology", "About"]);
    expect(mainTabs("zh").items.map((item) => item.label)[0]).toBe("本週");
    expect(mainTabs("en").items.filter((item) => item.prefetch === false).map((item) => item.href)).toEqual(["/trends"]);
  });

  it("activeHref() marks This week on / only, Archive on /archive and /brief/*, Issues and Learn on the pages under them, and nothing else", () => {
    const items = mainTabs("en").items;
    const at = (path: string) => activeHref(path, items);
    expect(at("/")).toBe("/");
    expect(at("/brief/2026-10-18")).toBe("/archive");
    expect(at("/brief/2026-10-18/")).toBe("/archive");
    expect(at("/archive")).toBe("/archive");
    expect(at("/issues")).toBe("/issues");
    expect(at("/issues/2026-12-12")).toBe("/issues");
    expect(at("/issues/2026-so-far/")).toBe("/issues");
    expect(at("/learn/what-is-a-preprint")).toBe("/learn");
    expect(at("/ledger/field/biology")).toBe("/ledger");
    for (const path of ["/findings/bio-2026-0001", "/no-such-page", "/issuesx", "/learned", "/brief", "/og/issues/2026-12-12", "/zh/issues", ""]) expect(at(path), path).toBeNull();
    // Without a This week tab the root marks nothing, and `/brief/*` marks nothing without an Archive tab.
    expect(activeHref("/", items.filter((item) => item.href !== "/"))).toBeNull();
    expect(activeHref("/brief/2026-10-18", items.filter((item) => item.href !== "/archive"))).toBeNull();
  });

  it("the masthead's Pace sentence is the newest metrics file's, not a brief's, and is left out with no metrics file", () => {
    const newest = newestMetrics(SAMPLE)!;
    expect(mastheadPropsFor(SAMPLE).paceSentence).toBe(newest.pace.sentence.en);
    expect(mastheadPropsFor(SAMPLE, "zh").paceSentence).toBe(newest.pace.sentence.zh ?? newest.pace.sentence.en);
    const withOther = clone(SAMPLE);
    withOther.metrics = withOther.metrics.map((m) => (m.date === newest.date ? { ...m, pace: { ...m.pace, sentence: { en: "The Pace: a made-up sentence.", zh: null } } } : m));
    expect(mastheadPropsFor(withOther).paceSentence).toBe("The Pace: a made-up sentence.");
    expect(mastheadPropsFor({ briefs: SAMPLE.briefs, metrics: [] }).paceSentence).toBeNull();
    const bare = dom(<Masthead {...mastheadPropsFor({ briefs: SAMPLE.briefs, metrics: [] })} />);
    expect(bare("header p").toArray().map((el) => bare(el).text())).not.toContain(newest.pace.sentence.en);
    expect(bare("p.kicker").length).toBe(1);
  });

  it("the masthead reads a day file as the newest edition", () => {
    // A day file dated after the sample's newest one (2026-11-04) is the newest edition.
    const day = "2026-11-05";
    const content = withFront({ days: [{ ...clone(withFront().briefs[0]!), date: day, format: "day", schema_version: 2 } as never] });
    expect(mastheadPropsFor(content).edition!.dateText).toBe(longDateText(day).en);
  });

  it("the ut-issue meta is the newest weekly issue's date, one word, and never a special issue's", () => {
    expect(ISSUE_META_NAME).toBe("ut-issue");
    // The busy sample holds two weekly issues and a special one dated before them: the marker is the newest weekly issue's date.
    expect(issueMarker(SAMPLE)).toBe(R2_IDS.issues.weekly[1]);
    expect(issueMarker({ ...SAMPLE, issues: [] })).toBeNull();
    expect(issueMarker(withFront({ issues: [weeklyIssue(SAT_BEFORE), weeklyIssue(SAT_INSIDE)] }))).toBe(SAT_INSIDE);
    expect(issueMarker(withFront({ issues: [specialIssue("2026-12-20")] }))).toBeNull();
    expect(issueMarker(withFront({ issues: [specialIssue("2026-12-20"), weeklyIssue(SAT_BEFORE)] }))).toBe(SAT_BEFORE);
    expect(issueMarker(withFront({ issues: [weeklyIssue(SAT_INSIDE)] }))).toMatch(/^\S+$/);
  });

  it("the root layout writes the ut-issue beside the ut-edition and nothing when neither exists", () => {
    const code = read("app/(en)/layout.tsx");
    expect(code).toContain("ISSUE_META_NAME");
    expect(code).toContain("issueMarker(content)");
    expect(code).toContain("EDITION_META_NAME");
  });
});

describe("LearnCard (SPEC §7 \"LearnPage and the Learn pages\", \"FrontPage and the front blocks\")", () => {
  const piece = { id: "what-is-a-preprint", kind: "concept", title: { en: "What is a preprint", zh: null }, text: { en: "A preprint is a paper shared early. It has not been checked.", zh: null } } as const;

  it("is one article: the kind's label, the title as an h3 linked to /learn/<id>, and the text's first sentence only", () => {
    const $ = dom(<LearnCard piece={piece} lang="en" />);
    expect($("article")).toHaveLength(1);
    expect($("p.kicker").text()).toBe("Concept");
    expect($("h3 a").attr("href")).toBe("/learn/what-is-a-preprint");
    expect($("h3").text()).toBe("What is a preprint");
    expect($("article > p").last().text()).toBe("A preprint is a paper shared early.");
    expect($("article").text()).not.toContain("It has not been checked");
  });

  it("prints its children under the sentence, the discovery's label, and the English where the Chinese is null", () => {
    const $ = dom(<LearnCard piece={{ ...piece, kind: "discovery" }} lang="zh"><p className="extra">First used.</p></LearnCard>);
    expect($("p.kicker").text()).toBe("發現故事");
    expect($("h3").text()).toBe("What is a preprint");
    expect($("article > p.extra").text()).toBe("First used.");
  });

  it("goes through PlainText: markup in a title or text stays text", () => {
    const $ = dom(<LearnCard piece={{ ...piece, title: { en: "<b>Bold</b>", zh: null }, text: { en: "<i>x</i> one.", zh: null } }} lang="en" />);
    expect($("h3 b, article i")).toHaveLength(0);
    expect($("h3").text()).toBe("<b>Bold</b>");
  });

  it("leaves out the sentence for a blank text", () => {
    const $ = dom(<LearnCard piece={{ ...piece, text: { en: "   ", zh: null } }} lang="en" />);
    expect($("article > p")).toHaveLength(1);
  });
});

// ── Markdown ──────────────────────────────────────────────────────────────────────────────────────

describe("Markdown (SPEC §6 /methodology, §7 Untrusted text)", () => {
  const HOSTILE = [
    '<script>alert(1)</script> and <img src=x onerror="alert(1)"> and &lt;b&gt; **<b>bold</b>** `<i>code</i>`',
    [
      "[js](javascript:alert(1)) [data](data:text/html,<script>1</script>) [proto](//evil.example/x) [back](/\\evil.example)",
      "[plain](http://plain.example/) [creds](https://user:pw@example.org/) [space](/a b) [ok](https://example.org/a) [site](/ledger) [frag](#top)",
    ].join(" "),
    "| <u>h</u> | [h2](javascript:1) |\n|---|---|\n| <iframe src=//x></iframe> | [x](//evil.example) |",
    "- <style>*{}</style>\n  - nested <svg onload=alert(1)>\n- second [l](/glossary#term)",
    "1. <a href=\"https://evil.example\">raw</a>\n2. <!-- c --> text",
  ].join("\n\n");
  let rendered: ReturnType<typeof dom>;
  beforeAll(() => {
    rendered = dom(<Markdown blocks={parseBlocks(HOSTILE)} />);
  });

  it("never emits an element that the source's text wrote: the angle brackets stay text", () => {
    expect(rendered("script, img, iframe, style, svg, u, b, i, form, link, meta, object, embed")).toHaveLength(0);
    const names = new Set(rendered("*").toArray().filter((el) => el.type === "tag").map((el) => (el as unknown as { name: string }).name));
    expect([...names].filter((n) => !["html", "head", "body", "div", "p", "span", "strong", "code", "a", "ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td"].includes(n))).toEqual([]);
    const text = rendered.root().text();
    for (const literal of ["<script>alert(1)</script>", '<img src=x onerror="alert(1)">', "<b>bold</b>", "<i>code</i>", "<u>h</u>", "<iframe src=//x></iframe>", "<style>*{}</style>"]) {
      expect(text, literal).toContain(literal);
    }
    expect(html(<Markdown blocks={parseBlocks(HOSTILE)} />)).not.toMatch(/<(?:script|img|iframe|style|svg|u|b|i)[\s>]/);
  });

  it("gives no element an event handler or a style attribute", () => {
    for (const el of rendered("*").toArray()) {
      if (el.type !== "tag") continue;
      expect(Object.keys(el.attribs).filter((k) => /^on/i.test(k) || k === "style"), el.name).toEqual([]);
    }
  });

  it("links only a site path, an anchor or an address safeHref() accepts, and shows every other link as its text", () => {
    expect(rendered("a").toArray().map((a) => rendered(a).attr("href"))).toEqual(["https://example.org/a", "/ledger", "#top", "/glossary#term"]);
    for (const a of rendered("a").toArray()) expect(rendered(a).attr("rel"), rendered(a).text()).toBe("noopener noreferrer");
    expect(rendered("a[target]")).toHaveLength(0);
    const text = rendered.root().text();
    for (const shown of ["js", "data", "proto", "back", "plain", "creds", "space", "h2"]) expect(text, shown).toContain(shown);
    expect(html(<Markdown blocks={parseBlocks(HOSTILE)} />)).not.toMatch(/href="(?:javascript|data|http:|\/\/|\/\\)/i);
  });

  it("draws bold, code, nested lists and tables as their elements", () => {
    const $ = dom(
      <Markdown blocks={parseBlocks("Some **bold** and `code` text.\n\n- one\n  - nested\n- two\n\n1. first\n2. second\n\n| A | B |\n|---|---|\n| 1 | 2 |")} />,
    );
    expect($("p strong").text()).toBe("bold");
    expect($("p code").text()).toBe("code");
    expect($("ul > li")).toHaveLength(3);
    expect($("ul ul > li").text()).toBe("nested");
    expect($("ol > li").toArray().map((li) => $(li).text())).toEqual(["first", "second"]);
    expect($("th").toArray().map((th) => $(th).text())).toEqual(["A", "B"]);
    expect($("td").toArray().map((td) => $(td).text())).toEqual(["1", "2"]);
    expect($("table").parent().attr("tabindex")).toBe("0");
  });

  it("keeps a table a table for a screen reader: no role on it, its rows or its cells, its head cells in a thead, and a scroll box that takes the keyboard", () => {
    const $ = dom(<Markdown blocks={parseBlocks("| A | B |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |")} />);
    expect($("[role]")).toHaveLength(0);
    expect($("table").attr("role")).toBeUndefined();
    expect($("table > thead > tr > th")).toHaveLength(2);
    expect($("table > tbody > tr")).toHaveLength(2);
    expect($("table > tbody > tr > td")).toHaveLength(4);
    const box = $("table").parent();
    expect(box.is("div")).toBe(true);
    expect(box.attr("tabindex")).toBe("0");
    expect(box.attr("class")!.split(/\s+/)).toContain("overflow-x-auto");
    expect(box.attr("aria-hidden")).toBeUndefined();
  });

  it("leaves tables out when asked to, and renders an empty list of blocks as an empty box", () => {
    const blocks = parseBlocks("Text.\n\n| A |\n|---|\n| 1 |");
    expect(dom(<Markdown blocks={blocks} skipTables />)("table")).toHaveLength(0);
    expect(dom(<Markdown blocks={blocks} />)("table")).toHaveLength(1);
    expect(dom(<Markdown blocks={[]} />)("div").children()).toHaveLength(0);
  });

  it("renders every numbered section of routine/STYLE.md, with no element other than the renderer's own and every link vetted", () => {
    const style = read("routine/STYLE.md");
    const numbers = [...style.matchAll(/^## (\d+)\. /gm)].map((m) => Number(m[1]));
    expect(numbers.length).toBeGreaterThanOrEqual(13);
    for (const n of numbers) {
      const s = section(style, n)!;
      const $ = dom(<Markdown blocks={parseBlocks(s.body)} />);
      expect($("div").first().text().length, `section ${n}`).toBeGreaterThan(20);
      expect($("script, img, iframe, style, svg, form"), `section ${n}`).toHaveLength(0);
      for (const a of $("a").toArray()) expect($(a).attr("href"), `section ${n}`).toMatch(/^(?:https:\/\/|\/(?![/\\])|#)/);
    }
  });

  it("takes the types of lib/markdown.ts and no code from it, and uses no raw HTML", () => {
    const text = read("components/Markdown.tsx");
    expect(text).toMatch(/^import type \{ Block, Inline \} from "@\/lib\/markdown";$/m);
    expect(text.match(/from "@\/lib\/markdown"/g)).toHaveLength(1);
    const code = text.split("\n").filter((line) => !line.startsWith("//")).join("\n");
    expect(code).not.toMatch(/dangerouslySetInnerHTML|innerHTML|\.html\(/);
    expect(code).toMatch(/safeHref/);
  });
});

// ── escapeXml and rfc822 ──────────────────────────────────────────────────────────────────────────

describe("escapeXml and rfc822 (components/pages/feed.ts)", () => {
  it("escapes the five predefined entities, and the ampersand first", () => {
    expect(escapeXml(`a & b < c > d "e" 'f'`)).toBe("a &amp; b &lt; c &gt; d &quot;e&quot; &apos;f&apos;");
    expect(escapeXml("&lt;")).toBe("&amp;lt;");
    expect(escapeXml("]]>")).toBe("]]&gt;");
    expect(escapeXml("plain text")).toBe("plain text");
  });

  it("drops every character XML 1.0 forbids, and keeps tab, line feed, carriage return and a surrogate pair", () => {
    expect(escapeXml("a\u0000b\u0001c\u0008d\u000be\u000cf\u000eg\u001fh\u007fi")).toBe("abcdefghi");
    expect(escapeXml("a\tb\nc\rd")).toBe("a\tb\nc\rd");
    expect(escapeXml("x\ufffey\uffffz")).toBe("xyz");
    expect(escapeXml("lone \ud800 high, lone \udc00 low")).toBe("lone  high, lone  low");
    expect(escapeXml("pair \u{1f600} kept")).toBe("pair \u{1f600} kept");
    expect(escapeXml("café 中文")).toBe("café 中文");
  });

  it("writes an RFC 822 date in GMT from any offset, and throws on a timestamp that is not one", () => {
    expect(rfc822("2026-10-18T03:55:26+08:00")).toBe("Sat, 17 Oct 2026 19:55:26 GMT");
    expect(rfc822("2026-10-17T19:55:26Z")).toBe("Sat, 17 Oct 2026 19:55:26 GMT");
    expect(rfc822("2026-10-17T14:55:26-05:00")).toBe("Sat, 17 Oct 2026 19:55:26 GMT");
    expect(rfc822("2026-01-01T00:00:00+08:00")).toBe("Wed, 31 Dec 2025 16:00:00 GMT");
    for (const bad of ["", "yesterday", "2026-13-45T00:00:00Z"]) expect(() => rfc822(bad), bad).toThrow(/Invalid timestamp/);
  });
});

// ── The feed ──────────────────────────────────────────────────────────────────────────────────────

describe("The RSS feed (SPEC §6 route table, `/feed.xml`, §6 \"The feed\")", () => {
  const BASE = "https://made-up.example";
  /** The feed of `briefs` alone, or with the rest of a content folder's parts named in `rest`. */
  const xmlOf = (briefs: readonly Brief[], title = SITE_NAME, description = SITE_TAGLINE.en, rest: Partial<FeedContent> = {}) =>
    feedXml({ briefs, issues: [], findings: [], corrections: [], ...rest }, BASE, title, description);
  const $of = (xml: string) => load(xml, { xml: true });
  /** The sample's newest stored weekday brief, whose fields the cases below copy (the sample's newest edition is a day file now). */
  const NEWEST_WEEKDAY = weekdayBriefs(SAMPLE).at(-1)!;
  /** A weekday brief on `date`, from the sample's newest, with the fields the feed reads. */
  const briefOn = (date: string, over: Partial<WeekdayBrief> = {}): WeekdayBrief => ({ ...clone(NEWEST_WEEKDAY), date, published_at: `${date}T03:55:26+08:00`, ...over });
  /** Each item's link with the address stripped: `/brief/2026-10-18`, `/issues/2026-10-31`. */
  const paths = (xml: string) => {
    const $ = $of(xml);
    return $("channel > item > link").toArray().map((el) => $(el).text().replace(BASE, ""));
  };
  const dates = (xml: string) => paths(xml).map((p) => p.replace("/brief/", ""));
  /** The independent reading of the sample: every issue, each day file that filed or has a Breaking finding, and each weekday brief, newest `published_at` first. */
  const expectedPaths = (content: typeof SAMPLE): string[] => {
    const rows: { path: string; at: string }[] = [
      ...content.issues.map((i) => ({ path: `/issues/${i.id}`, at: i.published_at })),
      ...content.briefs.filter((b) => !isDayFile(b) || b.breaking !== null || b.items.length > 0).map((b) => ({ path: `/brief/${b.date}`, at: b.published_at })),
    ];
    return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map((r) => r.path);
  };
  const find = (id: string) => SAMPLE.findings.find((f) => f.id === id)!;
  /** A copy of the sample's parts that a case may edit (the sample itself is never written). */
  const copy = () => structuredClone({ briefs: SAMPLE.briefs, issues: SAMPLE.issues, findings: SAMPLE.findings, corrections: SAMPLE.corrections }) as FeedContent & { briefs: Brief[] };
  const dayOn = (content: FeedContent, date: string) => content.briefs.find((b): b is DayFile => isDayFile(b) && b.date === date)!;

  describe("with the sample", () => {
    const xml = feedXml(SAMPLE, BASE, SITE_NAME, SITE_TAGLINE.en);
    const $ = $of(xml);
    const item = (path: string) => $("item").filter((_, el) => $(el).find("> link").text() === `${BASE}${path}`);
    const filers = SAMPLE.briefs.filter((b): b is DayFile => isDayFile(b) && b.breaking === null && b.items.length > 0);
    const silent = SAMPLE.briefs.filter((b): b is DayFile => isDayFile(b) && b.breaking === null && b.items.length === 0);

    it("is RSS 2.0 with an XML declaration first, one channel and one item for each issue, each day file that filed or is Breaking and each weekday brief, newest published_at first", () => {
      expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"')).toBe(true);
      expect($("rss").attr("version")).toBe("2.0");
      expect($("rss > channel")).toHaveLength(1);
      expect(paths(xml)).toEqual(expectedPaths(SAMPLE));
      expect($("item")).toHaveLength(SAMPLE.issues.length + weekdayBriefs(SAMPLE).length + SAMPLE.briefs.filter(isDayFile).filter((b) => b.breaking !== null || b.items.length > 0).length);
      expect(SAMPLE.issues).toHaveLength(3);
      expect(weekdayBriefs(SAMPLE)).toHaveLength(7);
      expect($("item").length).toBeLessThanOrEqual(FEED_SIZE);
      // The order is by published_at, whatever the kind: an issue sits among the day files and the old briefs sit last.
      const stamps = $("item > pubDate").toArray().map((el) => Date.parse($(el).text()));
      expect(stamps).toEqual([...stamps].sort((a, b) => b - a));
      expect(paths(xml)[0]).toBe(`/brief/${R2_IDS.newestDate}`);
      expect(paths(xml).at(-1)).toBe(`/brief/${weekdayBriefs(SAMPLE)[0]!.date}`);
    });

    it("has the channel's required elements: the site's name, its address and its tagline, in English", () => {
      expect($("channel > title").text()).toBe(SITE_NAME);
      expect($("channel > link").text()).toBe(`${BASE}/`);
      expect($("channel > description").text()).toBe(SITE_TAGLINE.en);
      expect($("channel > language").text()).toBe("en");
      expect($("channel > atom\\:link").attr("href")).toBe(`${BASE}/feed.xml`);
      expect($("channel > atom\\:link").attr("rel")).toBe("self");
    });

    it("gives each item its page's address as its link and as its permalink guid, and its published_at as an RFC 822 date", () => {
      const stored = new Map<string, string>([...SAMPLE.issues.map((i) => [`/issues/${i.id}`, i.published_at] as const), ...SAMPLE.briefs.map((b) => [`/brief/${b.date}`, b.published_at] as const)]);
      for (const el of $("item").toArray()) {
        const link = $(el).find("> link").text();
        expect($(el).find("> guid").text()).toBe(link);
        expect($(el).find("> guid").attr("isPermaLink")).toBe("true");
        const pub = $(el).find("> pubDate").text();
        expect(pub).toMatch(/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/);
        expect(Date.parse(pub)).toBe(Date.parse(stored.get(link.replace(BASE, ""))!));
      }
      expect(item("/brief/2026-10-18").find("> pubDate").text()).toBe("Sat, 17 Oct 2026 19:55:26 GMT");
    });

    it("titles an issue by issueTitle(), the special issue by its own title, and links each to its page", () => {
      for (const issue of SAMPLE.issues) {
        const el = item(`/issues/${issue.id}`);
        expect(el).toHaveLength(1);
        expect(el.find("> title").text()).toBe(issueTitle(issue).en);
      }
      expect(item("/issues/2026-10-31").find("> title").text()).toBe("Issue of Saturday 31 October 2026");
      expect(item(`/issues/${R2_IDS.issues.special}`).find("> title").text()).toBe("2026 so far");
    });

    it("describes an issue by the first sentence of its week", () => {
      for (const issue of SAMPLE.issues) {
        const first = splitSentences(issue.week.en)[0]!;
        expect(item(`/issues/${issue.id}`).find("> description").text()).toBe(first);
      }
      expect(SAMPLE.issues.some((i) => splitSentences(i.week.en).length > 1 || i.week.en !== splitSentences(i.week.en)[0])).toBe(true);
    });

    it("gives the one Breaking day file the title \"Breaking: <the finding's title>\" and the finding's first \"What was found\" sentence", () => {
      const breaking = SAMPLE.briefs.filter((b): b is DayFile => isDayFile(b) && b.breaking !== null);
      expect(breaking.map((b) => b.date)).toEqual([R2_IDS.breakingDate]);
      const el = item(`/brief/${R2_IDS.breakingDate}`);
      expect(el).toHaveLength(1);
      expect(el.find("> title").text()).toBe(feedBreakingTitle(find(R2_IDS.breaking).title.en).en);
      expect(el.find("> title").text()).toMatch(/^Breaking: SAMPLE: /);
      expect(el.find("> description").text()).toBe(splitSentences(find(R2_IDS.breaking).explainer.found.en)[0]);
    });

    it("gives each other day file that filed a finding \"Filed n findings: <long date>\" and lists the filed titles joined by \"; \"", () => {
      expect(filers.length).toBeGreaterThan(3);
      for (const day of filers) {
        const el = item(`/brief/${day.date}`);
        expect(el, day.date).toHaveLength(1);
        expect(el.find("> title").text()).toBe(feedDayTitle(day.date, day.items.length).en);
        expect(el.find("> description").text()).toBe(day.items.map((i) => find(i.finding_id).title.en).join("; "));
      }
      expect(item("/brief/2026-11-03").find("> title").text()).toBe("Filed 2 findings: Tuesday 3 November 2026");
      expect(item("/brief/2026-11-04").find("> title").text()).toBe("Filed 1 finding: Wednesday 4 November 2026");
      expect(item("/brief/2026-11-03").find("> description").text()).toContain("; ");
    });

    it("leaves out every day file that filed nothing and has no Breaking finding", () => {
      expect(silent.length).toBeGreaterThan(3);
      for (const day of silent) expect(item(`/brief/${day.date}`), day.date).toHaveLength(0);
      expect($("item > title").toArray().map((el) => $(el).text()).join("\n")).not.toMatch(/Nothing filed/);
    });

    it("titles a weekday brief by the edition's long date, with the kind after it for a data-only edition, as before R2", () => {
      const titles = (b: WeekdayBrief) => item(`/brief/${b.date}`).find("> title").text();
      for (const brief of weekdayBriefs(SAMPLE)) expect(titles(brief)).toBe(feedItemTitle(brief.date, brief.edition).en);
      expect(item("/brief/2026-10-18").find("> title").text()).toBe("Sunday 18 October 2026");
      expect(item("/brief/2026-10-15").find("> title").text()).toBe("Thursday 15 October 2026 · Data-only");
    });

    it("describes a weekday brief by its Lead's first sentence, and a data-only edition, which has no Lead, by its own notice", () => {
      const newest = weekdayBriefs(SAMPLE).at(-1)!;
      expect(item(`/brief/${newest.date}`).find("> description").text()).toBe(newest.lead[0]!.text.en);
      expect(item("/brief/2026-10-18").find("> description").text()).toBe("A university says its AI drafted a Bible translation for a small language group.");
      const dataOnly = weekdayBriefs(SAMPLE).find((b) => b.edition === "data_only")!;
      expect(dataOnly.lead).toEqual([]);
      expect(item(`/brief/${dataOnly.date}`).find("> description").text()).toBe(dataOnly.status_note!.en);
      expect(item(`/brief/${dataOnly.date}`).find("> description").text()).toMatch(/^Data-only edition\./);
      for (const d of $("item > description").toArray()) expect($(d).text()).toMatch(/\S/);
    });

    it("is read without complaint by rss-parser, with the same items", async () => {
      const feed = await new Parser().parseString(xml);
      expect(feed.title).toBe(SITE_NAME);
      expect(feed.items).toHaveLength(expectedPaths(SAMPLE).length);
      expect(feed.items.map((i) => i.link)).toEqual(expectedPaths(SAMPLE).map((p) => `${BASE}${p}`));
      const newest = SAMPLE.briefs.at(-1)!;
      expect(feed.items[0]!.isoDate).toBe(new Date(newest.published_at).toISOString());
      expect(feed.items[0]!.guid).toBe(`${BASE}/brief/${newest.date}`);
    });
  });

  describe("the kinds, in copies of the sample", () => {
    it("gives a Saturday two items, its day file when it filed and its issue, and each issue by its own date", () => {
      const content = copy();
      const sat = dayOn(content, "2026-10-31");
      expect(sat.items).toHaveLength(0);
      const other = dayOn(content, "2026-11-04");
      sat.items = clone(other.items);
      const out = paths(feedXml(content, BASE, SITE_NAME, SITE_TAGLINE.en));
      expect(out).toContain("/issues/2026-10-31");
      expect(out).toContain("/brief/2026-10-31");
      const stamps = (path: string) => Date.parse(path.startsWith("/issues") ? content.issues.find((i) => `/issues/${i.id}` === path)!.published_at : content.briefs.find((b) => `/brief/${b.date}` === path)!.published_at);
      expect(stamps(out[out.indexOf("/brief/2026-10-31")]!)).toBeGreaterThan(stamps(out[out.indexOf("/issues/2026-10-31")]!));
      expect(out.indexOf("/brief/2026-10-31")).toBeLessThan(out.indexOf("/issues/2026-10-31"));
      // The failing twin: with no filing the day file is not an item and only the issue stays.
      const quiet = copy();
      expect(paths(feedXml(quiet, BASE, SITE_NAME, SITE_TAGLINE.en))).not.toContain("/brief/2026-10-31");
    });

    it("lists at most three titles and then `and N more` for a day file that filed more, and no tail for exactly three", () => {
      const content = copy();
      const day = dayOn(content, "2026-11-04");
      const pool = SAMPLE.briefs.filter(isDayFile).flatMap((b) => b.items).slice(0, 5);
      const entry = () => {
        const $ = $of(feedXml(content, BASE, SITE_NAME, SITE_TAGLINE.en));
        return $("item").filter((_, e) => $(e).find("> link").text() === `${BASE}/brief/2026-11-04`);
      };
      day.items = clone(pool);
      expect(entry().find("> title").text()).toBe("Filed 5 findings: Wednesday 4 November 2026");
      expect(entry().find("> description").text()).toBe([...pool.slice(0, 3).map((i) => find(i.finding_id).title.en), andMore(2).en].join("; "));
      expect(entry().find("> description").text()).toMatch(/; and 2 more$/);
      day.items = clone(pool.slice(0, 3));
      expect(entry().find("> description").text()).toBe(pool.slice(0, 3).map((i) => find(i.finding_id).title.en).join("; "));
      expect(entry().find("> description").text()).not.toMatch(/more$/);
    });

    it("prints a removed title as the removal text and never the stored one, in the Breaking title (the filed list has its own case)", () => {
      const content = copy();
      const id = R2_IDS.breaking;
      const sampleCorrection = content.corrections[0]!;
      content.corrections = [...content.corrections, { ...clone(sampleCorrection), id: "C-0099", type: "removed", path: "title", finding_id: id, edition_date: null, term_id: null, issue_id: null, learn_id: null, after: { ...REMOVED_TEXT } } as Correction];
      const xml = feedXml(content, BASE, SITE_NAME, SITE_TAGLINE.en);
      const $ = $of(xml);
      const el = $("item").filter((_, e) => $(e).find("> link").text() === `${BASE}/brief/${R2_IDS.breakingDate}`);
      expect(el.find("> title").text()).toBe(`Breaking: ${REMOVED_TEXT.en}`);
      expect(xml).not.toContain(escapeXml(find(id).title.en));
      // Without the correction the stored title shows: the case is not vacuous.
      expect(feedXml(SAMPLE, BASE, SITE_NAME, SITE_TAGLINE.en)).toContain(escapeXml(find(id).title.en));
    });

    it("prints a removed title as the removal text in the filed list of a day file that is not a Breaking one, and never the stored title", () => {
      const content = copy();
      const date = "2026-11-04";
      const day = dayOn(content, date);
      expect(day.breaking).toBeNull();
      const pool = SAMPLE.briefs.filter(isDayFile).flatMap((b) => b.items);
      day.items = clone(pool.filter((item, i) => pool.findIndex((o) => o.finding_id === item.finding_id) === i).slice(0, 3));
      expect(day.items).toHaveLength(3);
      const id = day.items[0]!.finding_id;
      const stored = find(id).title.en;
      const entry = (c: typeof content) => {
        const $ = $of(feedXml(c, BASE, SITE_NAME, SITE_TAGLINE.en));
        return $("item").filter((_, e) => $(e).find("> link").text() === `${BASE}/brief/${date}`);
      };
      // Without the correction the stored title heads the list: the case is not vacuous.
      expect(entry(content).find("> title").text()).toBe(feedDayTitle(date, day.items.length).en);
      expect(entry(content).find("> description").text().split("; ")[0]).toBe(stored);
      const sampleCorrection = content.corrections[0]!;
      content.corrections = [...content.corrections, { ...clone(sampleCorrection), id: "C-0098", type: "removed", path: "title", finding_id: id, edition_date: null, term_id: null, issue_id: null, learn_id: null, after: { ...REMOVED_TEXT } } as Correction];
      const description = entry(content).find("> description").text();
      expect(description.split("; ")[0]).toBe(REMOVED_TEXT.en);
      expect(description).not.toContain(stored);
      // The other titles of the list are as they were.
      expect(description.split("; ").slice(1)[0]).toBe(find(day.items[1]!.finding_id).title.en);
    });

    it("falls back to the filed form for a Breaking day file whose finding is not loaded, and drops it when it filed nothing", () => {
      const content = copy();
      const day = dayOn(content, R2_IDS.breakingDate);
      day.items = [];
      content.findings = content.findings.filter((f) => f.id !== R2_IDS.breaking);
      expect(paths(feedXml(content, BASE, SITE_NAME, SITE_TAGLINE.en))).not.toContain(`/brief/${R2_IDS.breakingDate}`);
      day.items = clone(dayOn(content, "2026-11-04").items);
      const $ = $of(feedXml(content, BASE, SITE_NAME, SITE_TAGLINE.en));
      const el = $("item").filter((_, e) => $(e).find("> link").text() === `${BASE}/brief/${R2_IDS.breakingDate}`);
      expect(el.find("> title").text()).toBe(feedDayTitle(R2_IDS.breakingDate, 1).en);
    });
  });

  it("holds the last 30 editions, newest first, when more are loaded, and drops the oldest", () => {
    const many = Array.from({ length: 41 }, (_, i) => briefOn(addDays("2026-08-01", i)));
    const out = dates(xmlOf(many));
    expect(FEED_SIZE).toBe(30);
    expect(out).toHaveLength(30);
    expect(out[0]).toBe(many.at(-1)!.date);
    expect(out.at(-1)).toBe(many[11]!.date);
    expect(out).toEqual(many.slice(-30).map((b) => b.date).reverse());
    expect(out).not.toContain(many[0]!.date);
    expect(out).not.toContain(many[10]!.date);
  });

  it("is newest first whatever order the briefs come in", () => {
    const shuffled = ["2026-09-03", "2026-09-01", "2026-09-04", "2026-09-02"].map((d) => briefOn(d));
    expect(dates(xmlOf(shuffled))).toEqual(["2026-09-04", "2026-09-03", "2026-09-02", "2026-09-01"]);
  });

  it("breaks a tie of `published_at` by the item's path, whichever order the briefs come in", () => {
    const at = "2026-09-05T03:55:26+08:00";
    const tied = ["2026-09-03", "2026-09-01", "2026-09-02"].map((d) => briefOn(d, { published_at: at }));
    const later = briefOn("2026-09-06");
    // The input is given in both directions, so a sort that leaves ties as they came cannot pass both: the path decides.
    expect(dates(xmlOf([...tied, later]))).toEqual(["2026-09-06", "2026-09-01", "2026-09-02", "2026-09-03"]);
    expect(dates(xmlOf([later, ...[...tied].reverse()]))).toEqual(["2026-09-06", "2026-09-01", "2026-09-02", "2026-09-03"]);
    expect(dates(xmlOf([...[...tied].sort((a, b) => (a.date < b.date ? -1 : 1)), later]))).toEqual(["2026-09-06", "2026-09-01", "2026-09-02", "2026-09-03"]);
  });

  it("does not change the briefs it is given", () => {
    const briefs = [briefOn("2026-09-02"), briefOn("2026-09-01")];
    const before = JSON.stringify(briefs);
    xmlOf(briefs);
    expect(JSON.stringify(briefs)).toBe(before);
  });

  it("is a valid channel with no items for no briefs, and rss-parser reads it", async () => {
    const xml = feedXml(EMPTY, BASE, SITE_NAME, SITE_TAGLINE.en);
    expect(EMPTY.briefs).toHaveLength(0);
    expect(EMPTY.issues).toHaveLength(0);
    const $ = $of(xml);
    expect($("rss > channel > title").text()).toBe(SITE_NAME);
    expect($("rss > channel > link").text()).toBe(`${BASE}/`);
    expect($("rss > channel > description").text()).toBe(SITE_TAGLINE.en);
    expect($("item")).toHaveLength(0);
    const feed = await new Parser().parseString(xml);
    expect(feed.items).toEqual([]);
    expect(feed.title).toBe(SITE_NAME);
  });

  it("escapes the channel's title and description: a name with &, < and quotes survives as text and writes no markup", async () => {
    const title = `A & B <c> "d" 'e' ]]> end`;
    const description = `Tagline <script>alert("x")</script> & 'more'`;
    const xml = xmlOf([briefOn("2026-09-01")], title, description);
    const $ = $of(xml);
    expect($("channel > title").text()).toBe(title);
    expect($("channel > description").text()).toBe(description);
    expect(xml).not.toContain("<script");
    expect(xml).toContain("A &amp; B &lt;c&gt; &quot;d&quot; &apos;e&apos; ]]&gt; end");
    const feed = await new Parser().parseString(xml);
    expect(feed.title).toBe(title);
    expect(feed.description).toBe(description);
  });

  it("escapes an item's description for HTML and then for XML: a Lead with &, <, > and quotes reaches a reader that renders the description as HTML as characters, never as elements", async () => {
    const text = `Mice <b>& rats</b> said "yes" & 'no' <![CDATA[x]]> <script>window.__pwn=1</script><img src=x onerror=alert(1)> <a href="https://evil.example/login">Read</a>\u0001\ufffe`;
    const brief = briefOn("2026-09-01");
    brief.lead = [{ text: { en: text, zh: "中文" }, finding_ids: [] }];
    const xml = xmlOf([brief]);
    const clean = text.replace(/[\u0001\ufffe]/g, "");
    // What an RSS reader that treats `description` as entity-encoded HTML shows: the XML text node, read as HTML.
    const node = $of(xml)("item > description").text();
    const shown = $of(`<d>${node}</d>`)("d");
    expect(shown.text()).toBe(clean);
    expect(shown.children()).toHaveLength(0);
    expect(load(`<div>${node}</div>`)("div *")).toHaveLength(0);
    expect(load(`<div>${node}</div>`)("div").text()).toBe(clean);
    // The XML text node itself holds no angle bracket, so no reader that parses it as HTML finds a tag.
    expect(node).not.toMatch(/[<>]/);
    expect(node).toBe(clean.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"));
    // The raw XML is the HTML text with its own `&` written for XML.
    expect(xml).not.toContain("<b>");
    expect(xml).not.toContain("<script");
    expect(xml).not.toContain("<![CDATA[");
    expect(xml).toContain("Mice &amp;lt;b&amp;gt;&amp;amp; rats&amp;lt;/b&amp;gt; said &quot;yes&quot; &amp;amp; &apos;no&apos;");
    expect(xml).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/);
    expect(xml).not.toContain("中文");
    const feed = await new Parser().parseString(xml);
    expect(feed.items[0]!.content).toBe(node);
    expect(load(`<div>${feed.items[0]!.content}</div>`)("div *")).toHaveLength(0);
  });

  it("htmlText() writes only & < and > as entities, and leaves every other character as it is", () => {
    expect(htmlText("Plain sentence, 5% of papers, p = 0.05.")).toBe("Plain sentence, 5% of papers, p = 0.05.");
    expect(htmlText(`R&D <b> & 'x' "y"`)).toBe(`R&amp;D &lt;b&gt; &amp; 'x' "y"`);
    expect(htmlText("&lt;")).toBe("&amp;lt;");
    expect(htmlText("")).toBe("");
  });

  it("writes only characters that XML 1.0 allows, whatever the text it is given holds (rss-parser would accept others, so the Char production is checked here)", () => {
    /** XML 1.0 `Char`: #x9 | #xA | #xD | [#x20-#xD7FF] | [#xE000-#xFFFD] | [#x10000-#x10FFFF]. A lone surrogate comes out of the string iterator whole. */
    const isXmlChar = (cp: number): boolean =>
      cp === 0x9 || cp === 0xa || cp === 0xd || (cp >= 0x20 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0xfffd) || (cp >= 0x10000 && cp <= 0x10ffff);
    const allCodePoints = (xml: string) => [...xml].map((ch) => ch.codePointAt(0)!);
    let nasty = "";
    for (let cp = 0; cp < 0x100; cp += 1) nasty += String.fromCodePoint(cp);
    nasty += "\ud800\udc00\ud83d\ude00 lone \ud800 and \udc00 ends \ufdd0\ufffe\uffff";
    const brief = briefOn("2026-09-01");
    brief.lead = [{ text: { en: `Lead ${nasty} text.`, zh: "中文" }, finding_ids: [] }];
    const xml = xmlOf([brief], `Title ${nasty}`, `Description ${nasty}`);
    // The check can fail: the raw text holds characters it rejects.
    expect(allCodePoints(nasty).some((cp) => !isXmlChar(cp))).toBe(true);
    expect(allCodePoints(xml).filter((cp) => !isXmlChar(cp))).toEqual([]);
    // What XML allows is kept: tab, line feed, carriage return, both ends of the allowed ranges and an astral character.
    expect(xml).toContain("\u{10000}");
    expect(xml).toContain("\u{1f600}");
    expect(xml).toContain("\ufdd0");
    expect(allCodePoints(xml).filter((cp) => cp === 0xfffe || cp === 0xffff)).toEqual([]);
  });

  it("describes an edition by the first sentence of its Lead alone, and falls back to the notice, then to the channel's description", () => {
    const long = briefOn("2026-09-01");
    long.lead = [{ text: { en: "First sentence here. Second sentence follows, and a third.", zh: "第一句。" }, finding_ids: [] }, { text: { en: "Another line.", zh: "另一句。" }, finding_ids: [] }];
    expect($of(xmlOf([long]))("item > description").text()).toBe("First sentence here.");
    const noLead = briefOn("2026-09-02", { lead: [], status_note: { en: "A notice.", zh: "通知。" } });
    expect($of(xmlOf([noLead]))("item > description").text()).toBe("A notice.");
    const neither = briefOn("2026-09-03", { lead: [], status_note: null });
    expect($of(xmlOf([neither]))("item > description").text()).toBe(SITE_TAGLINE.en);
    const blank = briefOn("2026-09-04", { lead: [{ text: { en: "   ", zh: "  " }, finding_ids: [] }], status_note: null });
    expect($of(xmlOf([blank]))("item > description").text()).toBe(SITE_TAGLINE.en);
  });

  it("gives an item the same description as its page's metadata for every edition with a Lead, and the notice where the page gives the tagline", () => {
    const $ = $of(feedXml(SAMPLE, BASE, SITE_NAME, SITE_TAGLINE.en));
    const byLink = new Map($("item").toArray().map((el) => [$(el).find("> link").text(), $(el).find("> description").text()]));
    let withLead = 0;
    let withoutLead = 0;
    for (const brief of weekdayBriefs(SAMPLE)) {
      const item = byLink.get(`${BASE}/brief/${brief.date}`)!;
      const page = editionMetadata(brief, `/brief/${brief.date}`).description;
      if (brief.lead.length > 0) {
        withLead += 1;
        expect(item, brief.date).toBe(page);
      } else {
        // The one place the feed differs from the page (SPEC §6 is silent on a feed item): the item reads the edition's own notice,
        // which tells a feed reader something the repeated tagline would not.
        withoutLead += 1;
        expect(page, brief.date).toBe(SITE_TAGLINE.en);
        expect(item, brief.date).toBe(brief.status_note!.en);
        expect(item, brief.date).not.toBe(page);
      }
    }
    expect(withLead).toBeGreaterThan(0);
    expect(withoutLead).toBeGreaterThan(0);
  });

  it("says in its header that a data-only edition's item differs from its page's metadata, and the claim of sameness is limited to editions with a Lead", () => {
    const head = read("components/pages/feed.ts").split("\n").filter((line) => line.startsWith("//")).map((line) => line.replace(/^\/\/\s?/, "")).join(" ").replace(/\s+/g, " ");
    expect(head).toMatch(/the feed differs from the page's metadata/);
    expect(head).toMatch(/For an edition with a Lead that is the same sentence the page puts in its metadata\./);
    expect(head).not.toMatch(/metadata for an edition with a Lead/);
    expect(head).not.toMatch(/else the tagline\), the same sentence an edition's page puts in its metadata\./);
  });

  it("marks a partial edition in its title, and keeps a data-only edition's guid when a full one replaces it", () => {
    const partial = briefOn("2026-09-01", { edition: "partial" });
    expect($of(xmlOf([partial]))("item > title").text()).toBe("Tuesday 1 September 2026 · Partial");
    const dataOnly = briefOn("2026-09-01", { edition: "data_only", lead: [] });
    const full = briefOn("2026-09-01", { edition: "full" });
    expect($of(xmlOf([dataOnly]))("item > guid").text()).toBe($of(xmlOf([full]))("item > guid").text());
    expect($of(xmlOf([full]))("item > title").text()).toBe("Tuesday 1 September 2026");
  });

  it("strips trailing slashes from the site's address and escapes it", () => {
    const xml = feedXml({ briefs: [briefOn("2026-09-01")], issues: [], findings: [], corrections: [] }, "https://made-up.example/a?x=1&y=2//", SITE_NAME, SITE_TAGLINE.en);
    const $ = $of(xml);
    expect($("channel > link").text()).toBe("https://made-up.example/a?x=1&y=2/");
    expect($("item > link").text()).toBe("https://made-up.example/a?x=1&y=2/brief/2026-09-01");
    expect(xml).toContain("x=1&amp;y=2");
  });

  it("throws on a brief whose date or timestamp is not real, so a broken edition is never written as an item", () => {
    expect(() => xmlOf([briefOn("2026-02-30")])).toThrow();
    expect(() => xmlOf([briefOn("2026-09-01", { published_at: "yesterday" })])).toThrow(/Invalid timestamp/);
    expect(() => xmlOf([briefOn("not-a-date")])).toThrow();
  });

  it("gives a Breaking day file the same description as its page's metadata, and names a filing day file's titles where the page gives its lead finding's sentence", () => {
    const $ = $of(feedXml(SAMPLE, BASE, SITE_NAME, SITE_TAGLINE.en));
    const descriptionOf = (date: string) => $("item").filter((_, e) => $(e).find("> link").text() === `${BASE}/brief/${date}`).find("> description").text();
    const day = (date: string) => SAMPLE.briefs.find((b) => b.date === date)!;
    const page = (date: string) => editionMetadata(day(date), `/brief/${date}`, SAMPLE).description;
    expect(descriptionOf(R2_IDS.breakingDate)).toBe(page(R2_IDS.breakingDate));
    expect(page(R2_IDS.breakingDate)).toBe(splitSentences(find(R2_IDS.breaking).explainer.found.en)[0]);
    // The failing twin: a filing day's item lists titles, which is not what its page says.
    expect(descriptionOf("2026-11-04")).not.toBe(page("2026-11-04"));
    expect(descriptionOf("2026-11-04")).toBe(find((day("2026-11-04") as DayFile).items[0]!.finding_id).title.en);
  });

  it("holds the newest 30 items of every kind together, and drops the oldest, whatever the kind", () => {
    const content = copy();
    expect(paths(feedXml(content, BASE, SITE_NAME, SITE_TAGLINE.en)).length).toBe(expectedPaths(SAMPLE).length);
    const extra = Array.from({ length: 12 }, (_, i) => briefOn(addDays("2026-11-05", i)));
    const loaded = [...content.briefs, ...extra];
    const out = paths(feedXml({ ...content, briefs: loaded }, BASE, SITE_NAME, SITE_TAGLINE.en));
    expect(out).toHaveLength(FEED_SIZE);
    expect(out).toEqual(expectedPaths({ ...SAMPLE, briefs: loaded } as typeof SAMPLE).slice(0, FEED_SIZE));
    // Twelve newer items push out the three oldest of all (the old week's first three briefs); the issues and day files stay.
    const [oldest, second, third, fourth] = weekdayBriefs(SAMPLE);
    for (const brief of [oldest!, second!, third!]) expect(out).not.toContain(`/brief/${brief.date}`);
    expect(out).toContain(`/brief/${fourth!.date}`);
    expect(out).toContain("/issues/2026-10-31");
    expect(out[0]).toBe(`/brief/${extra.at(-1)!.date}`);
  });

  describe("the route", () => {
    it("is force-static and answers application/rss+xml with the sample's items, newest first", async () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      expect(feedRoute.dynamic).toBe("force-static");
      const res = feedRoute.GET();
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("application/rss+xml; charset=utf-8");
      const xml = await res.text();
      expect(xml).toBe(feedXml(SAMPLE, siteUrl(), SITE_NAME, SITE_TAGLINE.en));
      expect($of(xml)("item")).toHaveLength(expectedPaths(SAMPLE).length);
      expect($of(xml)("channel > link").text()).toBe(`${siteUrl()}/`);
      expect($of(xml)("item > link").first().text()).toBe(`${siteUrl()}/brief/${R2_IDS.newestDate}`);
      expect($of(xml)("item > link").toArray().map((el) => $of(xml)(el).text())).toContain(`${siteUrl()}/issues/2026-10-31`);
    });

    it("answers a valid channel with no item for the empty folder", async () => {
      setSiteEnv({ dir: EMPTY_CONTENT_DIR });
      const xml = await feedRoute.GET().text();
      expect(xml).toContain('<rss version="2.0"');
      expect($of(xml)("item")).toHaveLength(0);
      expect($of(xml)("channel > title").text()).toBe(SITE_NAME);
      expect((await new Parser().parseString(xml)).items).toEqual([]);
    });

    it("lists a copy's data-only weekday brief with its kind in the title, and the tagline when it has no Lead and no notice", async () => {
      const dir = copyContent();
      const file = path.join(dir, "briefs", "2026-10-18.json");
      const brief = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
      brief.edition = "data_only";
      for (const key of ["lead", "items", "ideas", "also", "corrections", "sources", "disclosure"]) brief[key] = [];
      for (const key of ["story", "deep_dive", "review", "status_note"]) brief[key] = null;
      fs.writeFileSync(file, `${JSON.stringify(brief, null, 2)}\n`);
      setSiteEnv({ dir });
      // The feed's own loader reads the copy with the default log, which would print the copy's XREF warnings.
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      let xml: string;
      try {
        xml = await feedRoute.GET().text();
      } finally {
        warn.mockRestore();
      }
      const $ = $of(xml);
      const own = $("item").filter((_, el) => $(el).find("> link").text() === `${siteUrl()}/brief/2026-10-18`);
      expect(own).toHaveLength(1);
      expect(own.find("> title").text()).toBe("Sunday 18 October 2026 · Data-only");
      expect(own.find("> description").text()).toBe(SITE_TAGLINE.en);
    });
  });
});

// ── The files themselves ──────────────────────────────────────────────────────────────────────────

describe("The layout files", () => {
  /** Each file of the layout, the pages' Markdown reader and the feed, with the file of Cyber's it adapts (null: new for this project). */
  const FILES: [file: string, cyber: string | null][] = [
    ["components/layout/Masthead.tsx", "components/layout/Masthead.tsx"],
    ["components/layout/Footer.tsx", "components/layout/Footer.tsx"],
    ["components/layout/TabBar.tsx", "components/layout/TabBar.tsx"],
    ["components/layout/StaleBanner.tsx", "components/layout/StaleBanner.tsx"],
    ["components/layout/SampleBanner.tsx", "components/layout/SampleBanner.tsx"],
    ["components/Markdown.tsx", "components/Markdown.tsx"],
    ["app/(en)/not-found.tsx", "app/not-found.tsx"],
    ["app/feed.xml/route.ts", "app/feed.xml/route.ts"],
    ["components/pages/feed.ts", "components/pages/feed.ts"],
    ["tests/site-layout.test.tsx", "tests/site.test.tsx"],
  ];

  it("are no placeholders: no Todo component and no data-todo attribute", () => {
    for (const [file] of FILES.filter(([f]) => !f.startsWith("tests/"))) {
      const text = read(file);
      expect(text.replace(/^\s*\/\/.*$/gm, ""), file).not.toMatch(/\bTodo\b|data-todo|TODO\(/);
    }
  });

  it("open with a header naming the spec sections and the Cyber file they adapt, at the fork commit", () => {
    for (const [file, cyber] of FILES) {
      const head = read(file).split("\n").filter((line) => line.startsWith("//")).join(" ");
      expect(head, file).toMatch(/SPEC §/);
      expect(head, file).toContain(`Cyber's ${cyber} at the fork commit 3ced1fb, adapted:`);
    }
  });

  it("write neither an em dash nor an en dash anywhere", () => {
    for (const [file] of FILES) {
      const text = read(file);
      expect(text.includes(EM), `${file} em dash`).toBe(false);
      expect(text.includes(EN), `${file} en dash`).toBe(false);
    }
    expect(read("lib/page-text.ts").includes(EM)).toBe(false);
  });

  it("name no colour but through a token", () => {
    for (const [file] of FILES.filter(([f]) => !f.startsWith("tests/"))) {
      const code = read(file).replace(/^\s*\/\/.*$/gm, "");
      expect(code, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(|\b(?:text|bg|border)-(?:red|blue|green|gray|slate|black|white)\b/);
    }
  });

  it("are the only two client components of the frame: TabBar and StaleBanner, the rest are server code", () => {
    const client = FILES.map(([f]) => f).filter((f) => /^\s*["']use client["']/.test(read(f)));
    expect(client).toEqual(["components/layout/TabBar.tsx", "components/layout/StaleBanner.tsx"]);
  });

  it("draw every fixed word through pageText(): none of the components writes the footer sentence, a tab label or the banner's words", () => {
    for (const file of ["components/layout/Masthead.tsx", "components/layout/Footer.tsx", "components/layout/TabBar.tsx", "components/layout/SampleBanner.tsx", "app/(en)/not-found.tsx"]) {
      const code = read(file).replace(/^\s*\/\/.*$/gm, "");
      for (const word of [FOOTER_SENTENCE, "Preview data", "Not found", "What didn't hold up", "Browse the archive", "Data credits", "Skip to"]) expect(code, `${file}: ${word}`).not.toContain(word);
    }
  });
});
