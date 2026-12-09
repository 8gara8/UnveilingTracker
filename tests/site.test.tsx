// The site tests that belong to no one part of the site (SPEC §7 "Site tests (P4)"): the frame, and the cases that cross parts. Vitest in the node
// environment, pages and components rendered with `renderToStaticMarkup`, the markup read with cheerio (tests/helpers/site-render.ts).
// One describe block for each part: the security headers, the plain-text rules scanned over `app/`, `components/` and `lib/`, the
// English-only and static-only rules, "No placeholders" (no stub header, no placeholder component or preview), the
// root layout (sample and empty folder, no `data-accent`, the `ut-edition` meta, the skip link, the landmarks, the tab rows), the frame's props,
// `app/globals.css`, the route shapes (static params, `dynamicParams`, `force-static`, the feed and the two share-preview routes), the
// cross-cutting cases on copies of the sample (a term's and an edition's corrections, a correction of `ai.role`, a refiled finding, a
// finding DUAL_USE hides, a removed figure, a disclosed finding, each read through the real routes and the real layout) and the 24 px
// rule for the line of every link. The tests of one part of the site are in `tests/site-finding.test.tsx`, `tests/site-brief.test.tsx`,
// `tests/site-charts.test.tsx`, `tests/site-pages.test.tsx` and `tests/site-og.test.tsx`, the layout's in `tests/site-layout.test.tsx`
// and the selectors' in `tests/site-data.test.ts`; where one of them proves a case exactly, the cross-cutting block says so instead of
// repeating it. Whether Next.js answers an unmatched URL with `app/global-not-found.tsx` and the 404 status are questions for `next build`
// and `next start` (SPEC §0.4 row 418); the 404 block here pins what the two 404 files draw. The sample is fixtures/site-content/ and the empty folder fixtures/empty-content/, never edited:
// a case that needs another state copies the sample to a temporary folder.
//
// Cyber's tests/site.test.tsx at the fork commit 3ced1fb, adapted: its "Headers", "Plain text" (the greps and the importer rule) and
// "Accessibility" (the skip link, the landmarks, the tab marks, one h1 for each page, the 24 px link line) blocks are the pattern, over
// this project's routes; the figure hosts, the check that no accent switch is left, the placeholder scan, the client-component import walk, the route shapes and the
// cross-cutting cases are new.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { load as cheerioLoad, type CheerioAPI } from "cheerio";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RootLayout, { generateMetadata as layoutMetadata, viewport } from "@/app/(en)/layout";
import GlobalNotFound, { metadata as globalNotFoundMetadata, viewport as globalNotFoundViewport } from "@/app/global-not-found";
import AboutRoute, * as aboutRoute from "@/app/(en)/about/page";
import ArchiveRoute, * as archiveRoute from "@/app/(en)/archive/page";
import BriefRoute, * as briefRoute from "@/app/(en)/brief/[date]/page";
import DidntHoldUpRoute, * as didntHoldUpRoute from "@/app/(en)/didnt-hold-up/page";
import FindingRoute, * as findingRoute from "@/app/(en)/findings/[id]/page";
import GlossaryRoute, * as glossaryRoute from "@/app/(en)/glossary/page";
import IssueRoute, * as issueRoute from "@/app/(en)/issues/[id]/page";
import IssuesRoute, * as issuesRoute from "@/app/(en)/issues/page";
import LearnPieceRoute, * as learnPieceRoute from "@/app/(en)/learn/[id]/page";
import LearnListRoute, * as learnListRoute from "@/app/(en)/learn/page";
import FacetRoute, * as facetRoute from "@/app/(en)/ledger/[facet]/[value]/page";
import LedgerRoute, * as ledgerRoute from "@/app/(en)/ledger/page";
import MethodologyRoute, * as methodologyRoute from "@/app/(en)/methodology/page";
import NotFound from "@/app/(en)/not-found";
import TodayRoute, * as todayRoute from "@/app/(en)/page";
import TrendsRoute, * as trendsRoute from "@/app/(en)/trends/page";
import * as feedRoute from "@/app/feed.xml/route";
import * as ogBriefRoute from "@/app/og/brief/[date]/route";
import * as ogFindingRoute from "@/app/og/findings/[id]/route";
import * as ogIssueRoute from "@/app/og/issues/[id]/route";
import * as ogLearnRoute from "@/app/og/learn/[id]/route";
import {
  footerPropsFor, mainTabs, mastheadPropsFor, sampleBannerProps, staleBannerPropsFor, trackersTabs,
} from "@/components/layout/frame";
import { activeHref } from "@/components/layout/props";
import { Markdown } from "@/components/Markdown";
import { FEED_SIZE } from "@/components/pages/feed";
import { loadContent, type Content } from "@/lib/content";
import { OG_LOCALE, t } from "@/lib/i18n";
import {
  MAIN_TABS, SIBLING_TABS, editionTime, lastUpdated, longDateText, pageText, staleBanner,
} from "@/lib/page-text";
import {
  FEED_PATH, SITE_NAME, SITE_TAGLINE, STALE_AFTER, THEME_COLOR, contentDir, repoUrl, siblingLinks, siteUrl,
} from "@/lib/site";
import type { Block, Inline } from "@/lib/markdown";
import { findingYear, ledgerFacetParams, newestBrief } from "@/lib/site-data";
import { R2_IDS } from "@/fixtures/src/site-r2";
import { EDITION_META_NAME, ISSUE_META_NAME, editionMarker, issueMarker } from "@/lib/site-meta";
import nextConfig, { MALFORMED_ESCAPE_SOURCE, NO_SUCH_PAGE, contentSecurityPolicy, figureHosts, securityHeaders } from "@/next.config";
import { parseEditionMeta } from "@/scripts/lib/deploy";
import { AI_ROLE_INFO, DISCLOSURE, FIELD_INFO, REMOVED_TEXT, fieldGlyph } from "@/lib/vocab";
import { offlineGuard } from "@/tests/setup/offline";
import { SEQUENCE, patchJson } from "@/tests/helpers/content-folder";
import {
  EMPTY_CONTENT_DIR, SITE_CONTENT_DIR, clone, copyContent, copyContentDataOnlyNewest, dom, html, inLayout, params, repoPath, restoreSiteEnv,
  setSiteEnv, sourceFiles,
} from "@/tests/helpers/site-render";

// next/font/google's functions exist only under Next's compiler; the layout gets plain class names here.
vi.mock("next/font/google", async () => (await import("@/tests/helpers/site-render")).nextFontMock());

// ── Shared ────────────────────────────────────────────────────────────────────────────────────────

const quiet = { fresh: true, log: () => {} } as const;
const SAMPLE = loadContent(SITE_CONTENT_DIR, quiet);
const EMPTY = loadContent(EMPTY_CONTENT_DIR, quiet);
const NEWEST = newestBrief(SAMPLE)!;

afterEach(restoreSiteEnv);

/** Every route the site makes for `content`: the static pages, each edition, each finding, each facet page and the 404. */
function routesOf(content: Content): string[] {
  return [
    "/", "/issues", "/learn", "/ledger", "/trends", "/glossary", "/didnt-hold-up", "/archive", "/methodology", "/about",
    ...content.briefs.map((b) => `/brief/${b.date}`),
    ...content.issues.map((i) => `/issues/${i.id}`),
    ...content.learn.map((p) => `/learn/${p.id}`),
    ...ledgerFacetParams(content).map((p) => `/ledger/${p.facet}/${p.value}`),
    ...content.findings.map((f) => `/findings/${f.id}`),
    "/no-such-page",
  ];
}

/** Every route of the sample. */
const sampleRoutes = (): string[] => routesOf(SAMPLE);

/** The element a route renders, as the build renders it (an async page awaited). */
async function routeElement(route: string): Promise<ReactElement> {
  const dynamicPart = (re: RegExp) => re.exec(route);
  const brief = dynamicPart(/^\/brief\/([^/]+)$/);
  if (brief) return BriefRoute(params({ date: brief[1]! }));
  const finding = dynamicPart(/^\/findings\/([^/]+)$/);
  if (finding) return FindingRoute(params({ id: finding[1]! }));
  const issue = dynamicPart(/^\/issues\/([^/]+)$/);
  if (issue) return IssueRoute(params({ id: issue[1]! }));
  const piece = dynamicPart(/^\/learn\/([^/]+)$/);
  if (piece) return LearnPieceRoute(params({ id: piece[1]! }));
  const facet = dynamicPart(/^\/ledger\/([^/]+)\/([^/]+)$/);
  if (facet) return FacetRoute(params({ facet: facet[1]!, value: facet[2]! }));
  switch (route) {
    case "/": return TodayRoute();
    case "/issues": return IssuesRoute();
    case "/learn": return LearnListRoute();
    case "/ledger": return LedgerRoute();
    case "/trends": return TrendsRoute();
    case "/glossary": return GlossaryRoute();
    case "/didnt-hold-up": return DidntHoldUpRoute();
    case "/archive": return ArchiveRoute();
    case "/methodology": return MethodologyRoute();
    case "/about": return AboutRoute();
    default: return NotFound();
  }
}

/** A route's page inside the real root layout, with `usePathname()` reading the route. */
async function pageAt(route: string): Promise<CheerioAPI> {
  return inLayout(RootLayout, route, await routeElement(route));
}

/** Each route of `routes` inside the real layout, rendered once, in order. */
async function pagesAt(routes: readonly string[]): Promise<Map<string, CheerioAPI>> {
  const pages = new Map<string, CheerioAPI>();
  for (const route of routes) pages.set(route, await pageAt(route));
  return pages;
}

/** The text a made-up value would leave on a page when a builder forgot to fill it: it must not appear in any text or address. */
const STRAY = /\b(?:undefined|NaN)\b|\[object Object\]/;

/**
 * What every page of the site has (SPEC §7 Page frame, Accessibility, App. A.4): `<html lang="en">`, one h1, one header, one `main#main`
 * and one footer, headings that start at h1 and never skip a level, element ids that are unique on the page, and no `undefined`, `NaN` or
 * `[object Object]` in a text, an attribute or an address.
 */
function expectFrame($: CheerioAPI, route: string): void {
  expect($("html").attr("lang"), route).toBe("en");
  expect($("h1").length, `${route}: h1`).toBe(1);
  expect($("header").length, `${route}: header`).toBe(1);
  expect($("main#main").length, `${route}: main`).toBe(1);
  expect($("footer").length, `${route}: footer`).toBe(1);
  const levels = $("h1, h2, h3, h4, h5, h6").toArray().map((el) => Number(el.tagName.slice(1)));
  expect(levels[0], route).toBe(1);
  levels.forEach((level, i) => {
    if (i > 0) expect(level, `${route}: heading ${i + 1} (h${level}) after h${levels[i - 1]}`).toBeLessThanOrEqual(levels[i - 1]! + 1);
  });
  const ids = $("[id]").toArray().map((el) => el.attribs.id!);
  expect(ids.filter((id, i) => ids.indexOf(id) !== i), `${route}: ids used twice`).toEqual([]);
  // Each text node on its own: the text of two blocks that touch ("undefined" and "Data credits") has no word boundary between them.
  const texts = $("*").contents().toArray().flatMap((node) => (node.type === "text" && STRAY.test(node.data) ? [node.data.trim().slice(0, 60)] : []));
  expect(texts, `${route}: stray text`).toEqual([]);
  const attributes = $("*").toArray().flatMap((el) => Object.entries(el.attribs).map(([name, value]) => `${name}=${value}`));
  expect(attributes.filter((a) => STRAY.test(a)), `${route}: stray attribute`).toEqual([]);
}

/** One Han character (SPEC Appendix A.4). */
const HAN = /\p{Script=Han}/u;

/**
 * Every text, and every `aria-label`, `title` and `alt`, of a page that holds a Han character and whose nearest `lang` is not
 * `zh-Hant-TW` (SPEC Appendix A.4: Chinese on an English page sits in its own `lang` element, so that the browser picks Taiwan's glyph forms).
 */
function hanOutsideLang($: CheerioAPI): string[] {
  const outside: string[] = [];
  $("*").contents().each((_, node) => {
    if (node.type === "text" && HAN.test(node.data) && $(node.parent!).closest("[lang]").attr("lang") !== "zh-Hant-TW") outside.push(node.data.trim().slice(0, 40));
  });
  for (const el of $("[aria-label], [title], [alt]").toArray()) {
    for (const name of ["aria-label", "title", "alt"]) {
      const value = el.attribs[name];
      if (value !== undefined && HAN.test(value) && $(el).closest("[lang]").attr("lang") !== "zh-Hant-TW") outside.push(`${name}=${value.slice(0, 40)}`);
    }
  }
  return outside;
}

/**
 * Every internal link of `pages` that does not resolve (SPEC §7 Page frame: a link resolves to a route; A.3: an anchor to an element). An
 * internal link is a path (`/...`, never `//host`) or a bare `#fragment`; its path must be in `built`, and its fragment must be the id of an
 * element of the page it names (the same page for a bare one). `links` and `fragments` count what was checked, so that a case can tell it is not vacuous.
 */
function brokenLinks(pages: ReadonlyMap<string, CheerioAPI>, built: ReadonlySet<string>): { broken: string[]; links: number; fragments: number } {
  const idsOf = new Map<string, Set<string>>();
  const ids = (route: string): Set<string> => {
    if (!idsOf.has(route)) idsOf.set(route, new Set(pages.get(route)?.("[id]").toArray().map((el) => el.attribs.id!)));
    return idsOf.get(route)!;
  };
  const broken: string[] = [];
  let links = 0;
  let fragments = 0;
  for (const [route, $] of pages) {
    for (const a of $("a[href]").toArray()) {
      const href = a.attribs.href!;
      if (!/^\/(?!\/)|^#/.test(href)) continue;
      links += 1;
      const hash = href.indexOf("#");
      const path = hash === -1 ? href : href.slice(0, hash);
      const fragment = hash === -1 ? "" : decodeURIComponent(href.slice(hash + 1));
      const target = path === "" ? route : path;
      if (path !== "" && !built.has(path)) {
        broken.push(`${route}: ${href} is no route`);
        continue;
      }
      if (fragment === "") continue;
      fragments += 1;
      if (!pages.has(target)) broken.push(`${route}: ${href} names a fragment of a route this check did not render`);
      else if (!ids(target).has(fragment)) broken.push(`${route}: ${href} has no element with id "${fragment}" on ${target}`);
    }
  }
  return { broken, links, fragments };
}

const read = (file: string): string => fs.readFileSync(repoPath(file), "utf8");

/** The Open Graph block and the title of a page's metadata, as Next.js reads them. */
type Meta = Awaited<ReturnType<typeof layoutMetadata>>;

// ── Headers ───────────────────────────────────────────────────────────────────────────────────────

describe("Headers (SPEC §7 Security headers)", () => {
  const FIVE = ["Content-Security-Policy", "X-Content-Type-Options", "Referrer-Policy", "X-Frame-Options", "Permissions-Policy"];
  const CONFIG_HOSTS = (JSON.parse(read("config/source-tiers.json")) as { figure_hosts: string[] }).figure_hosts;

  it("headers() gives the five headers for /:path*, in order, and the config sets nothing else", async () => {
    const rules = await nextConfig.headers!();
    expect(rules).toHaveLength(1);
    expect(rules[0]!.source).toBe("/:path*");
    expect(rules[0]!.headers.map((h) => h.key)).toEqual(FIVE);
    // Besides the headers: no powered-by header, the one experimental flag the 404 needs (see "The 404 of an unmatched URL"), the image
    // optimizer left out (the site draws no next/image) and the one rewrite below.
    expect(Object.keys(nextConfig).sort()).toEqual(["experimental", "headers", "images", "poweredByHeader", "rewrites"]);
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(nextConfig.experimental).toEqual({ globalNotFound: true });
  });

  it("the image optimizer, /_next/image, is left out (images.unoptimized), and no file of the site imports next/image", () => {
    expect(nextConfig.images).toEqual({ unoptimized: true });
    const importers = codeFiles(["app", "components", "lib"]).filter(([, text]) => /from\s*["']next\/image["']|\bimport\s*\(\s*["']next\/image["']/.test(withoutComments(text)));
    expect(importers.map(([f]) => f)).toEqual([]);
  });

  it("one rewrite answers an address that holds a % with the 404 of an unmatched address: after the files, before the dynamic routes, to a path that is no route", async () => {
    // Next.js 16.5.0 answers `500 Internal Server Error` in plain text, with none of the five headers, to `/findings/%zz`: its router throws while it
    // decodes a dynamic segment, before any page runs. The rule's source is read as Next.js reads it (path-to-regexp).
    expect(await nextConfig.rewrites!()).toEqual({ beforeFiles: [], afterFiles: [{ source: MALFORMED_ESCAPE_SOURCE, destination: NO_SUCH_PAGE }], fallback: [] });
    const { pathToRegexp } = (await import("next/dist/compiled/path-to-regexp")) as { pathToRegexp: (source: string) => RegExp };
    const source = pathToRegexp(MALFORMED_ESCAPE_SOURCE);
    for (const url of ["/findings/%zz", "/brief/%FF", "/ledger/field/%zz", "/ledger/%zz/x", "/og/findings/%zz", "/og/brief/%zz", "/about%zz", "/%zz", "/zz%"]) {
      expect(source.test(url), url).toBe(true);
    }
    // None of the site's own addresses holds a %, so none is touched: every page, the feed, the share previews and Next.js's own files.
    const routes = ["/", "/about", "/archive", "/didnt-hold-up", "/glossary", "/ledger", "/methodology", "/trends", "/feed.xml", "/brief/2026-10-18", "/findings/math-2026-0131",
      "/ledger/field/mathematics", "/ledger/year/2026", "/og/brief/2026-10-18", "/og/findings/math-2026-0131", "/_next/static/chunks/0cz1d0mv5g_q7.js", "/_next/image"];
    for (const url of routes) expect(source.test(url), url).toBe(false);
    // The destination is no route of the site: not a page, not a handler, and it holds no %.
    const files = codeFiles(["app"]).map(([f]) => f);
    expect(files.filter((f) => f.includes(NO_SUCH_PAGE.slice(1)))).toEqual([]);
    expect(NO_SUCH_PAGE).not.toContain("%");
  });

  it("the other four headers are fixed", () => {
    const values = Object.fromEntries(securityHeaders("production", []).map((h) => [h.key, h.value]));
    expect(values["X-Content-Type-Options"]).toBe("nosniff");
    expect(values["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(values["X-Frame-Options"]).toBe("DENY");
    expect(values["Permissions-Policy"]).toBe("camera=(), microphone=(), geolocation=(), browsing-topics=()");
  });

  it("the production policy is exactly this list, with no 'unsafe-eval'; development adds 'unsafe-eval' to script-src alone", () => {
    const production = contentSecurityPolicy("production", []);
    expect(production.split("; ")).toEqual([
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
      "upgrade-insecure-requests",
    ]);
    expect(production).not.toContain("'unsafe-eval'");
    expect(contentSecurityPolicy("development", []).split("; ").filter((d) => !production.split("; ").includes(d))).toEqual([
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    ]);
    expect(contentSecurityPolicy(undefined, [])).toContain("'unsafe-eval'");
    expect(contentSecurityPolicy("test", [])).toContain("'unsafe-eval'");
  });

  it("img-src is 'self' data: and then each figure host of config/source-tiers.json as https://<host>, in the config's order", () => {
    expect(CONFIG_HOSTS.length).toBeGreaterThan(0);
    expect(figureHosts()).toEqual(CONFIG_HOSTS);
    const csp = contentSecurityPolicy("production");
    const img = csp.split("; ").find((d) => d.startsWith("img-src "));
    expect(img).toBe(`img-src 'self' data: ${CONFIG_HOSTS.map((h) => `https://${h}`).join(" ")}`);
    expect(securityHeaders("production").find((h) => h.key === "Content-Security-Policy")!.value).toBe(csp);
    // The hosts reach no other directive.
    expect(csp.split("; ").filter((d) => d.includes("https://"))).toEqual([img]);
  });

  describe("figureHosts() reads a config of any root and refuses what could widen the policy", () => {
    function rootWith(config: string | null): string {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "ut-hosts-"));
      fs.mkdirSync(path.join(root, "config"));
      if (config !== null) fs.writeFileSync(path.join(root, "config", "source-tiers.json"), config);
      return root;
    }
    const roots: string[] = [];
    const make = (config: string | null) => {
      const root = rootWith(config);
      roots.push(root);
      return root;
    };
    afterEach(() => {
      for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
    });

    it("accepts bare host names", () => {
      expect(figureHosts(make(JSON.stringify({ figure_hosts: ["a.example", "b-c.example.org", "x1.y2.z3.example"] })))).toEqual(["a.example", "b-c.example.org", "x1.y2.z3.example"]);
      expect(figureHosts(make(JSON.stringify({ figure_hosts: [] })))).toEqual([]);
    });

    it.each([
      "https://a.example", "a.example/path", "a.example:8080", "*.example.com", "a b.example", "a.example; script-src *", "localhost", "'self'", "a..example",
      "-a.example", "a-.example", "", " a.example", "a.example ", "a.example\n", "A.example", "data:", "é.example",
    ])("refuses %j", (host) => {
      expect(() => figureHosts(make(JSON.stringify({ figure_hosts: [host] })))).toThrow(/no bare host name/);
    });

    it("refuses a host that is not a string, a missing list, a list that is not a list and a missing file", () => {
      expect(() => figureHosts(make(JSON.stringify({ figure_hosts: [1] })))).toThrow(/no bare host name/);
      expect(() => figureHosts(make(JSON.stringify({ figure_hosts: [null] })))).toThrow(/no bare host name/);
      expect(() => figureHosts(make(JSON.stringify({ figure_hosts: "a.example" })))).toThrow(/no figure_hosts list/);
      expect(() => figureHosts(make(JSON.stringify({})))).toThrow(/no figure_hosts list/);
      expect(() => figureHosts(make("null"))).toThrow(/no figure_hosts list/);
      expect(() => figureHosts(make(null))).toThrow();
    });
  });
});

// ── Plain text, colours, languages and static rules, scanned over the code ────────────────────────

const CODE_DIRS = ["app", "components", "lib"] as const;
const codeFiles = (dirs: readonly string[] = CODE_DIRS): [string, string][] => dirs.flatMap((d) => sourceFiles(d, /\.(?:ts|tsx|mjs)$/));
/** A source text without its block comments and the lines that are only a `//` comment: what the code says, not what its header explains. */
const withoutComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("Plain text (SPEC §7 Plain text)", () => {
  const files = codeFiles();

  it("scans the site code", () => {
    const names = files.map(([f]) => f);
    expect(names).toContain("app/(en)/layout.tsx");
    expect(names).toContain("components/layout/TabBar.tsx");
    expect(names).toContain("lib/markdown.ts");
    expect(names).toContain("lib/site-data.ts");
  });

  it("finds no dangerouslySetInnerHTML or innerHTML in app/, components/ or lib/", () => {
    expect(files.filter(([, text]) => /dangerouslySetInnerHTML|innerHTML/.test(withoutComments(text))).map(([f]) => f)).toEqual([]);
  });

  // Every static import, export-from and dynamic import(), in either quote style, resolved to a repository path.
  const SPECIFIER = /^\s*(import|export)\b([^;]*?)\bfrom\s*(["'])([^"']+)\3|\bimport\s*\(\s*(["'])([^"']+)\5/gm;
  const resolveSpec = (from: string, spec: string): string =>
    (spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? path.posix.join(path.posix.dirname(from), spec) : spec).replace(/\.(tsx?|jsx?|mjs)$/, "");
  const importsOf = (file: string, text: string) =>
    [...text.matchAll(SPECIFIER)].map((m) => ({ to: resolveSpec(file, m[4] ?? m[6]!), typeOnly: m[1] !== undefined && /^\s*type\b/.test(m[2]!) }));
  const importersOf = (target: string, valuesOnly: boolean) =>
    files.filter(([f, text]) => importsOf(f, text).some((i) => i.to === target && !(valuesOnly && i.typeOnly))).map(([f]) => f);

  it("reads relative, aliased, single-quoted and dynamic specifiers as the same module", () => {
    const forms = ["import { a } from '../../components/Markdown';", 'export { a } from "@/components/Markdown";', 'const m = await import("../../components/Markdown.tsx");'];
    expect(forms.map((src) => [...src.matchAll(SPECIFIER)].map((m) => resolveSpec("app/about/page.tsx", m[4] ?? m[6]!)))).toEqual([
      ["components/Markdown"], ["components/Markdown"], ["components/Markdown"],
    ]);
    expect(resolveSpec("lib/x.ts", "./markdown")).toBe("lib/markdown");
  });

  it("lib/markdown.ts is imported, as a value, by components/pages/MethodologyPage.tsx alone; components/Markdown.tsx may take its types", () => {
    // Only the Methodology page imports it. No other file may.
    expect(importersOf("lib/markdown", true).filter((f) => f !== "components/pages/MethodologyPage.tsx")).toEqual([]);
    expect(importersOf("lib/markdown", false).filter((f) => f !== "components/pages/MethodologyPage.tsx" && f !== "components/Markdown.tsx")).toEqual([]);
    // components/Markdown.tsx is the markdown renderer: only the Methodology page uses it.
    expect(importersOf("components/Markdown", false).filter((f) => f !== "components/pages/MethodologyPage.tsx")).toEqual([]);
  });

  it("uses no text, border or background utility that the theme does not define (text-accent and the like)", () => {
    const hits = codeFiles(["app", "components"]).filter(([, text]) => /\b(?:text|border|bg)-accent\b/.test(text)).map(([f]) => f);
    expect(hits).toEqual([]);
  });
});

describe("Colours only through the semantic tokens (SPEC Appendix A.1, A.5)", () => {
  // The share previews are drawn by `next/og`, which cannot read a CSS variable, so the share-preview files may name their colours there.
  const files = codeFiles(["app", "components"]).filter(([f]) => !f.startsWith("app/og/"));
  const PALETTE = /\b(?:text|bg|border|fill|stroke|ring|from|to|via|divide|outline|decoration|accent|caret|shadow)-(?:slate|gray|grey|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-\d{2,3})?\b/;

  it("scans the components and the pages", () => {
    expect(files.length).toBeGreaterThan(30);
  });

  it("names no hex, rgb(), hsl(), oklch() or palette utility in app/ or components/ (outside app/og/)", () => {
    const hits = files.flatMap(([f, text]) => {
      const code = withoutComments(text);
      return [/#[0-9a-fA-F]{3,8}\b/, /\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\(/, PALETTE].filter((re) => re.test(code)).map((re) => `${f}: ${re}`);
    });
    expect(hits).toEqual([]);
  });

  it("the one place that names the paper colour in code is THEME_COLOR of lib/site.ts, and it is the `--bg` of :root", () => {
    const css = read("app/globals.css");
    const root = /:root\s*\{([\s\S]*?)\n\}/.exec(css)![1]!;
    expect(/--bg:\s*(#[0-9a-fA-F]{6})\b/.exec(root)![1]!.toLowerCase()).toBe(THEME_COLOR);
    expect(viewport.themeColor).toBe(THEME_COLOR);
  });
});

describe("English only (SPEC §0.1, §6 Two languages)", () => {
  it("has one root layout, in the (en) group, the global 404 beside it, and no Chinese route, middleware or proxy", () => {
    expect(fs.existsSync(repoPath("app", "layout.tsx"))).toBe(false);
    expect(fs.existsSync(repoPath("app", "(en)", "layout.tsx"))).toBe(true);
    expect(fs.existsSync(repoPath("app", "global-not-found.tsx"))).toBe(true);
    for (const gone of ["app/(zh)", "app/zh", "app/(en)/zh", "middleware.ts", "proxy.ts", "src/middleware.ts", "src/proxy.ts", "components/layout/LanguageSwitch.tsx"]) {
      expect(fs.existsSync(repoPath(gone)), gone).toBe(false);
    }
  });

  it("writes no hreflang, language switch or alternate-language metadata in app/ or components/", () => {
    const hits = codeFiles(["app", "components"]).filter(([, text]) => /hreflang|hrefLang|LanguageSwitch|alternates\s*:\s*\{[^}]*languages/.test(text)).map(([f]) => f);
    expect(hits).toEqual([]);
  });

  it("the layout and every page set English only: <html lang=\"en\">, OG locale en_US", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const $ = await pageAt("/");
    expect($("html").attr("lang")).toBe("en");
    expect(OG_LOCALE.en).toBe("en_US");
  });
});

describe("Static only (SPEC §6, §9.1)", () => {
  const appFiles = codeFiles(["app"]);
  const pages = appFiles.filter(([f]) => /\/page\.tsx$/.test(f));
  const handlers = appFiles.filter(([f]) => /\/route\.tsx?$/.test(f));

  it("lists every page and route handler of the site", () => {
    expect(pages.map(([f]) => f)).toEqual([
      "app/(en)/about/page.tsx", "app/(en)/archive/page.tsx", "app/(en)/brief/[date]/page.tsx", "app/(en)/didnt-hold-up/page.tsx",
      "app/(en)/findings/[id]/page.tsx", "app/(en)/glossary/page.tsx", "app/(en)/issues/[id]/page.tsx", "app/(en)/issues/page.tsx",
      "app/(en)/learn/[id]/page.tsx", "app/(en)/learn/page.tsx", "app/(en)/ledger/[facet]/[value]/page.tsx", "app/(en)/ledger/page.tsx",
      "app/(en)/methodology/page.tsx", "app/(en)/page.tsx", "app/(en)/trends/page.tsx",
    ]);
    expect(handlers.map(([f]) => f)).toEqual([
      "app/feed.xml/route.ts", "app/og/brief/[date]/route.tsx", "app/og/findings/[id]/route.tsx", "app/og/issues/[id]/route.tsx", "app/og/learn/[id]/route.tsx",
    ]);
  });

  it("no code asks for a per-request route: no revalidate, force-dynamic, edge runtime, cookies, headers or draft mode", () => {
    const hits = codeFiles(["app", "components"]).flatMap(([f, text]) => {
      const code = withoutComments(text);
      return [
        /export\s+const\s+revalidate\b/, /force-dynamic/, /export\s+const\s+runtime\b/, /from\s+["']next\/headers["']/, /\bunstable_noStore\b/,
        /export\s+const\s+fetchCache\b/, /\bgetServerSideProps\b/, /\bdraftMode\b/,
      ].filter((re) => re.test(code)).map((re) => `${f}: ${re}`);
    });
    expect(hits).toEqual([]);
  });

  it("every route handler is force-static", () => {
    for (const [f, text] of handlers) expect(withoutComments(text), f).toMatch(/export\s+const\s+dynamic\s*=\s*["']force-static["']/);
  });

  /** What a page or handler under a dynamic segment lacks (SPEC §6): the comment-free code must declare the static params and `dynamicParams = false`, and every exported function that takes `params` must await it. */
  const dynamicSegmentProblems = (text: string): string[] => {
    const code = withoutComments(text);
    const problems: string[] = [];
    if (!/export\s+(?:async\s+)?function\s+generateStaticParams\b/.test(code)) problems.push("generateStaticParams");
    if (!/export\s+const\s+dynamicParams\s*=\s*false/.test(code)) problems.push("dynamicParams = false");
    // One chunk for each export: Next 16 hands `params` to generateMetadata and to the page as a Promise, and each of them reads it. A function
    // takes `params` as a destructured argument or as a property of its one argument (`props.params`), and awaits it in either spelling.
    for (const chunk of code.split(/^(?=export\s)/m)) {
      if (!chunk.startsWith("export")) continue; // what comes before the first export: the imports and the local types
      const exported = /^export\s+(?:default\s+)?(?:async\s+)?function\s+(\w+)\s*\(([^)]*)\)/.exec(chunk);
      if (exported === null) {
        // The route's own settings and its types need no awaiting. Any other export (an arrow function, a re-export) is a shape this check
        // cannot read, so it is named and fails, never skipped.
        if (!/^export\s+(?:const\s+(?:dynamicParams|dynamic)\b|type\b|interface\b)/.test(chunk)) problems.push(`${chunk.split("\n")[0]!.trim()}: an export this check cannot read`);
        continue;
      }
      const takesParams = /\bparams\b/.test(exported[2]!) || /\.params\b/.test(chunk);
      if (takesParams && !/await\s+(?:\w+\.)?params\b/.test(chunk)) problems.push(`${exported[1]} does not await params`);
    }
    return problems;
  };

  it("every page under a dynamic segment has generateStaticParams, dynamicParams = false and awaits its params, in each exported function that takes them", () => {
    const dynamic = [...pages, ...handlers].filter(([file]) => file.includes("["));
    expect(dynamic.map(([f]) => f)).toEqual([
      "app/(en)/brief/[date]/page.tsx", "app/(en)/findings/[id]/page.tsx", "app/(en)/issues/[id]/page.tsx", "app/(en)/learn/[id]/page.tsx",
      "app/(en)/ledger/[facet]/[value]/page.tsx", "app/og/brief/[date]/route.tsx", "app/og/findings/[id]/route.tsx", "app/og/issues/[id]/route.tsx", "app/og/learn/[id]/route.tsx",
    ]);
    for (const [f, text] of dynamic) expect(dynamicSegmentProblems(text), f).toEqual([]);
  });

  it("the four routes R2 adds under a dynamic segment (SPEC §12.5 \"Routes added or changed\") are each static: the params, dynamicParams = false, the awaited params, and force-static on the two share previews", () => {
    const named = ["app/(en)/issues/[id]/page.tsx", "app/(en)/learn/[id]/page.tsx", "app/og/issues/[id]/route.tsx", "app/og/learn/[id]/route.tsx"];
    for (const file of named) {
      const text = appFiles.find(([f]) => f === file)?.[1];
      expect(text, file).toBeDefined();
      expect(dynamicSegmentProblems(text!), file).toEqual([]);
      // Each exported function that takes the params awaits them, as the pages and handlers of P4 do; a page's metadata function is one of them.
      const code = withoutComments(text!);
      expect(code.match(/await\s+params\b/g)?.length, file).toBe(file.endsWith("page.tsx") ? 2 : 1);
    }
    for (const file of named.filter((f) => f.startsWith("app/og/"))) expect(withoutComments(appFiles.find(([f]) => f === file)![1]), file).toMatch(/export\s+const\s+dynamic\s*=\s*["']force-static["']/);
    // The failing twin of each part: the checker names a route without params, without `dynamicParams = false` and without the await.
    const text = appFiles.find(([f]) => f === "app/og/issues/[id]/route.tsx")![1];
    expect(dynamicSegmentProblems(text.replace("export const dynamicParams = false;", ""))).toEqual(["dynamicParams = false"]);
    expect(dynamicSegmentProblems(text.replace("export function generateStaticParams", "function generateStaticParams"))).toEqual(["generateStaticParams"]);
    expect(dynamicSegmentProblems(text.replace("await params", "params"))).toEqual(["GET does not await params"]);
  });

  it("reads the code and not the comments, and counts the awaits of each function: a commented declaration or a second function's await does not count", () => {
    const code = [
      "export const dynamicParams = false;",
      "export function generateStaticParams() { return []; }",
      "export async function generateMetadata({ params }: Props) {",
      "  const { id } = await params;",
      "  return {};",
      "}",
      "export default async function Page({ params }: Props) {",
      "  const { id } = await params;",
      "  return null;",
      "}",
    ].join("\n");
    expect(dynamicSegmentProblems(code)).toEqual([]);
    expect(dynamicSegmentProblems(code.replace("export const dynamicParams = false;", "// export const dynamicParams = false;"))).toEqual(["dynamicParams = false"]);
    expect(dynamicSegmentProblems(code.replace("export function generateStaticParams", "/* export function generateStaticParams */ function generateStaticParams"))).toEqual(["generateStaticParams"]);
    // One await among two uses is not enough, whichever function loses it, and a commented await is none.
    expect(dynamicSegmentProblems(code.replace("  const { id } = await params;\n  return null;", "  // const { id } = await params;\n  return null;"))).toEqual(["Page does not await params"]);
    expect(dynamicSegmentProblems(code.replace("  const { id } = await params;\n  return {};", "  const { id } = params;\n  return {};"))).toEqual(["generateMetadata does not await params"]);
    expect(dynamicSegmentProblems(code.replace(/await params/g, "params"))).toEqual(["generateMetadata does not await params", "Page does not await params"]);
    // A route handler's GET takes `params` in its second argument.
    const handler = (body: string) => `export const dynamicParams = false;\nexport function generateStaticParams() { return []; }\nexport async function GET(_r: Request, { params }: { params: Promise<{ id: string }> }) {\n${body}\n}`;
    expect(dynamicSegmentProblems(handler("  const { id } = await params;\n  return new Response(id);"))).toEqual([]);
    expect(dynamicSegmentProblems(handler("  return new Response(String(params));"))).toEqual(["GET does not await params"]);
    // `params` read as a property of one argument is followed in both spellings, and an export of another shape is named, never skipped.
    const withProps = (body: string) => `export const dynamicParams = false;\nexport function generateStaticParams() { return []; }\nexport default async function Page(props: Props) {\n${body}\n}`;
    expect(dynamicSegmentProblems(withProps("  const { id } = await props.params;\n  return null;"))).toEqual([]);
    expect(dynamicSegmentProblems(withProps("  const { id } = props.params;\n  return null;"))).toEqual(["Page does not await params"]);
    const arrow = "export const GET = async (_r: Request, { params }: Ctx) => new Response(String(params));";
    expect(dynamicSegmentProblems(`${handler("  return new Response(String((await params).id));")}\n${arrow}`)).toEqual([`${arrow}: an export this check cannot read`]);
    expect(dynamicSegmentProblems(`${handler("  return new Response(String((await params).id));")}\nexport { generateStaticParams as again };`)).toEqual(["export { generateStaticParams as again };: an export this check cannot read"]);
    expect(dynamicSegmentProblems(`import type { Metadata } from "next";\ntype Props = { params: Promise<{ id: string }> };\nexport type Again = Props;\n${handler("  return new Response(String((await params).id));")}`)).toEqual([]);
  });

  it("every page sets its metadata through generateMetadata() (so the Open Graph block is the shared one) and none sets `other` or `alternates`", () => {
    for (const [f, text] of pages) {
      expect(text, f).toMatch(/export\s+(?:async\s+)?function\s+generateMetadata\b/);
      expect(withoutComments(text), f).not.toMatch(/\bother\s*:|\balternates\s*:/);
    }
  });

  it("exactly TabBar and StaleBanner are client components", () => {
    const client = codeFiles(["app", "components", "lib"]).filter(([, text]) => /^\s*["']use client["']/.test(text)).map(([f]) => f);
    expect(client).toEqual(["components/layout/StaleBanner.tsx", "components/layout/TabBar.tsx"]);
  });

  // The import walk (SPEC §0.4 row 422): what a client file reaches through its imports, to any depth. `files` maps a module key ("lib/stale",
  // no extension) to its path and text. `reached` holds the file itself and every site module below it, `packages` the bare specifiers
  // (react, next/link), `problems` a node module, a server-only module of the site or an import that names no file, with the client it came from.
  // Three spellings are read: a bare side-effect import (`import "./side";`, tried first so that a file without semicolons cannot hide it
  // behind the next statement's `from`), an import or a re-export with a `from` clause (over any number of lines), and a dynamic
  // `import("...")`. Capture groups 1 and 2 are the quote and the specifier of a static form, groups 3 and 4 those of the dynamic one.
  const IMPORT = /^\s*(?:import\s*(?=["'])|(?:import|export)\b[^;]*?\bfrom\s*)(["'])([^"']+)\1|\bimport\s*\(\s*(["'])([^"']+)\3/gm;
  const SERVER_ONLY = [/^node:/, /^(?:fs|path|os|child_process|crypto)$/, /^@\/lib\/(?:site|content|config|site-data|site-meta)$/, /^\.\/(?:site|content|config|site-data|site-meta)$/];
  type Files = ReadonlyMap<string, { file: string; text: string }>;
  const walkImports = (files: Files, client: string) => {
    const reached = new Set<string>();
    const packages = new Set<string>();
    const problems: string[] = [];
    const visit = (key: string) => {
      if (reached.has(key)) return;
      reached.add(key);
      const entry = files.get(key);
      for (const m of (entry?.text ?? "").matchAll(IMPORT)) {
        const spec = (m[2] ?? m[4])!;
        if (SERVER_ONLY.some((re) => re.test(spec))) problems.push(`${client} -> ${entry!.file} imports ${spec}`);
        if (spec.startsWith("@/") || spec.startsWith(".")) {
          const target = spec.startsWith("@/") ? spec.slice(2) : path.posix.join(path.posix.dirname(key), spec);
          const resolved = files.has(target) ? target : files.has(`${target}/index`) ? `${target}/index` : null;
          if (resolved === null) problems.push(`${client} -> ${entry!.file} imports ${spec}, which names no file of the site`);
          else visit(resolved);
        } else packages.add(spec);
      }
    };
    visit(client);
    return { reached: [...reached].sort(), packages: [...packages].sort(), problems };
  };
  const CLIENTS = ["components/layout/StaleBanner", "components/layout/TabBar"];

  it("a client component reaches exactly the modules and packages of this list, through any chain of imports, and none is a node module or server code", () => {
    const all: Files = new Map(codeFiles().map(([f, text]) => [f.replace(/\.(tsx?|mjs)$/, ""), { file: f, text }]));
    const walks = Object.fromEntries(CLIENTS.map((client) => [client, walkImports(all, client)]));
    expect(Object.fromEntries(CLIENTS.map((client) => [client, walks[client]!.problems]))).toEqual({ [CLIENTS[0]!]: [], [CLIENTS[1]!]: [] });
    // The pinned allow-list (§0.4 rows 422 and 479): the banner reaches lib/stale and lib/dates behind it and no page text, no vocabulary and no
    // schema; the tab row reaches the props file alone. A new import in either file, or below it, changes a list and must be added here on purpose.
    expect(Object.fromEntries(CLIENTS.map((client) => [client, walks[client]!.reached]))).toEqual({
      "components/layout/StaleBanner": ["components/layout/StaleBanner", "components/layout/props", "lib/dates", "lib/stale"],
      "components/layout/TabBar": ["components/layout/TabBar", "components/layout/props"],
    });
    expect(Object.fromEntries(CLIENTS.map((client) => [client, walks[client]!.packages]))).toEqual({
      "components/layout/StaleBanner": ["react"],
      "components/layout/TabBar": ["next/link", "next/navigation", "react"],
    });
  });

  it("the walk itself follows an import several hops down, by the @/ and the relative spelling, through a re-export and a bare side-effect import, and reports what it finds there", () => {
    const planted: Files = new Map([
      ["components/x/Client", { file: "components/x/Client.tsx", text: 'import { a } from "@/lib/one";\nimport zod from "zod";\nimport "polyfill-pkg";' }],
      ["lib/one", { file: "lib/one.ts", text: 'import { b } from "./two";\nimport "./side";\nimport "./bare"\nimport { n } from "./plain"' }],
      ["lib/two", { file: "lib/two.ts", text: 'import fs from "node:fs";\nimport { s } from "./site";\nimport { m } from "./missing";\nexport * from "../deep/three";' }],
      ["deep/three", { file: "deep/three.ts", text: 'import { t } from "@/lib/page-text";\nconst lazy = () => import("@/lib/content");' }],
      ["lib/page-text", { file: "lib/page-text.ts", text: "export const t = 1;" }],
      ["lib/site", { file: "lib/site.ts", text: "export const s = 1;" }],
      ["lib/content", { file: "lib/content.ts", text: "export const c = 1;" }],
      // A bare side-effect import (`import "./side";`) is an import too: it runs the module, and a client bundle carries it. The two below
      // lib/one are written without semicolons, one bare and one with a `from`, to show that the bare one is not swallowed by its neighbour.
      ["lib/side", { file: "lib/side.ts", text: 'import "node:os";' }],
      ["lib/bare", { file: "lib/bare.ts", text: "export const x = 1;" }],
      ["lib/plain", { file: "lib/plain.ts", text: "export const n = 1;" }],
    ]);
    const walk = walkImports(planted, "components/x/Client");
    expect(walk.reached).toEqual([
      "components/x/Client",
      "deep/three",
      "lib/bare",
      "lib/content",
      "lib/one",
      "lib/page-text",
      "lib/plain",
      "lib/side",
      "lib/site",
      "lib/two",
    ]);
    expect(walk.packages).toEqual(["node:fs", "node:os", "polyfill-pkg", "zod"]);
    expect(walk.problems).toEqual([
      "components/x/Client -> lib/two.ts imports node:fs",
      "components/x/Client -> lib/two.ts imports ./site",
      "components/x/Client -> lib/two.ts imports ./missing, which names no file of the site",
      "components/x/Client -> deep/three.ts imports @/lib/content",
      "components/x/Client -> lib/side.ts imports node:os",
    ]);
  });
});

// ── No placeholders ──────────────────────────────────────────────────────────────────────────────────────

describe("No placeholders (no stub header, no placeholder component or preview image)", () => {
  // A placeholder file says "STUB (foundation)" in its header and draws a `Todo` label (`components/ui/Todo.tsx`) or a 1 x 1 PNG
  // (`lib/og-stub.ts`). None of these exists: every component, route and share preview is real, and these checks keep it so.
  const files = codeFiles(["app", "components", "lib"]);
  const stubs = files.filter(([, text]) => text.includes("STUB (foundation)"));

  it("no file holds a STUB (foundation) header", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(stubs.map(([f]) => f)).toEqual([]);
  });

  it("no file imports the placeholder component or the placeholder PNG, or draws a TODO(<lane>) label, and neither helper exists", () => {
    expect(fs.existsSync(repoPath("components", "ui", "Todo.tsx"))).toBe(false);
    expect(fs.existsSync(repoPath("lib", "og-stub.ts"))).toBe(false);
    const hits = files.filter(([, text]) => /components\/ui\/Todo|\/og-stub["']|\bPLACEHOLDER_PNG\b|\bplaceholderResponse\b|data-todo|TODO\(/.test(text)).map(([f]) => f);
    expect(hits).toEqual([]);
  });

  it("no page of the sample or the empty folder shows a TODO(<lane>) label", async () => {
    for (const dir of [SITE_CONTENT_DIR, EMPTY_CONTENT_DIR]) {
      setSiteEnv({ dir });
      for (const route of ["/", "/ledger", "/trends", "/glossary", "/didnt-hold-up", "/archive", "/methodology", "/about", "/no-such-page"]) {
        expect((await pageAt(route)).html(), `${dir}${route}`).not.toMatch(/TODO\(|data-todo|STUB/);
      }
    }
  });
});

// ── The root layout ───────────────────────────────────────────────────────────────────────────────

describe("Root layout (SPEC §7 Page frame)", () => {
  const FOCUSABLE = "a[href], area[href], button:not([disabled]), input:not([type=hidden]), select, textarea, iframe, summary, [tabindex]:not([tabindex='-1']), [contenteditable]";

  describe("with the sample", () => {
    beforeEach(() => setSiteEnv({ dir: SITE_CONTENT_DIR }));
    const render = (route = "/") => inLayout(RootLayout, route, <h1>Child</h1>);

    it("is <html lang=\"en\"> in the paper look: no data-look, no data-accent, the three font variables on <html>", () => {
      const $ = render();
      expect($("html").attr("lang")).toBe("en");
      expect($("html").attr("data-look")).toBeUndefined();
      expect($("html").attr("data-accent")).toBeUndefined();
      expect($("html").attr("class")).toBe("font-newsreader-var font-plex-sans-var font-plex-mono-var");
    });

    it("carries no data-accent whatever UT_ACCENT holds: the blue alternative is deleted (A.2), so a left-over variable does nothing", () => {
      const before = process.env.UT_ACCENT;
      try {
        for (const value of [undefined, "", "gold", "blue", "BLUE", " blue ", "green"]) {
          if (value === undefined) delete process.env.UT_ACCENT;
          else process.env.UT_ACCENT = value;
          const $ = render();
          expect($("html").attr("data-accent"), String(value)).toBeUndefined();
          expect($("html").attr("class"), String(value)).toBe("font-newsreader-var font-plex-sans-var font-plex-mono-var");
        }
      } finally {
        if (before === undefined) delete process.env.UT_ACCENT;
        else process.env.UT_ACCENT = before;
      }
    });

    it("the skip link is the first element in <body> and the first focusable one, to #main, in the page text's words", () => {
      const $ = render();
      const first = $(FOCUSABLE).first();
      expect(first.is("a")).toBe(true);
      expect(first.attr("href")).toBe("#main");
      expect(first.text()).toBe(pageText("nav.skip", "en"));
      expect($("body").children().first().is(first)).toBe(true);
      expect($("#main").length).toBe(1);
    });

    it("shows the sample banner (role=note, the banner's words and the folder) right after the skip link, and the page is noindex", async () => {
      const $ = render();
      const banner = $('[role="note"]');
      expect(banner.length).toBe(1);
      expect(banner.text()).toContain(pageText("banner.sample", "en"));
      expect(banner.text()).toContain(SITE_CONTENT_DIR);
      expect($("body").children().eq(1).is(banner)).toBe(true);
      const metadata = layoutMetadata();
      expect(metadata.robots).toEqual({ index: false, follow: false });
    });

    it("has the landmarks: one <header> holding both tab navs, <main id=\"main\"> holding the page, one <footer>", () => {
      const $ = render();
      expect($("header").length).toBe(1);
      expect($("main").length).toBe(1);
      expect($("main").attr("id")).toBe("main");
      expect($("footer").length).toBe(1);
      expect($('header nav[aria-label="Trackers"]').length).toBe(1);
      expect($('header nav[aria-label="Main"]').length).toBe(1);
      expect($("nav").toArray().map((el) => $(el).attr("aria-label"))).toEqual([pageText("nav.trackers", "en"), pageText("nav.main", "en")]);
      expect($("main h1").text()).toBe("Child");
      expect($("main header, main footer, header main, footer main, header footer, footer header").length).toBe(0);
    });

    it("the sibling row lists ME, Europe, Cyber and this site, in order, each linking its own address, this site's tab current", () => {
      const $ = render();
      const links = $('nav[aria-label="Trackers"] a').toArray();
      expect(links.map((el) => $(el).text())).toEqual(SIBLING_TABS.map((tab) => pageText(tab.key, "en")));
      expect(links.map((el) => $(el).attr("href"))).toEqual(siblingLinks().map((l) => l.href));
      expect($('nav[aria-label="Trackers"] a[aria-current="true"]').toArray().map((el) => $(el).text())).toEqual([pageText("siblings.unveiling", "en")]);
    });

    it("the main row lists the ten tabs in order, and marks the route's tab (This week on / alone, Archive on /brief/*, Issues and Learn on their pages, none on a finding or the 404)", () => {
      const labels = MAIN_TABS.map((tab) => pageText(tab.key, "en"));
      const marked = (route: string) => {
        const $ = render(route);
        expect($('nav[aria-label="Main"] a').toArray().map((el) => $(el).text())).toEqual(labels);
        expect($('nav[aria-label="Main"] a').toArray().map((el) => $(el).attr("href"))).toEqual(MAIN_TABS.map((tab) => tab.path));
        return $('nav[aria-label="Main"] a[aria-current="page"]').toArray().map((el) => $(el).text());
      };
      expect(labels).toEqual(["This week", "Issues", "Learn", "Ledger", "Trends", "Glossary", "What didn't hold up", "Archive", "Methodology", "About"]);
      expect(marked("/")).toEqual(["This week"]);
      expect(marked(`/brief/${NEWEST.date}`)).toEqual(["Archive"]);
      expect(marked("/issues")).toEqual(["Issues"]);
      expect(marked(`/issues/${R2_IDS.issues.weekly[0]}`)).toEqual(["Issues"]);
      expect(marked(`/issues/${R2_IDS.issues.special}`)).toEqual(["Issues"]);
      expect(marked("/learn")).toEqual(["Learn"]);
      expect(marked(`/learn/${R2_IDS.learn.discoveryMalaria}`)).toEqual(["Learn"]);
      expect(marked("/ledger")).toEqual(["Ledger"]);
      expect(marked("/ledger/field/biology")).toEqual(["Ledger"]);
      expect(marked("/trends")).toEqual(["Trends"]);
      expect(marked("/glossary")).toEqual(["Glossary"]);
      expect(marked("/didnt-hold-up")).toEqual(["What didn't hold up"]);
      expect(marked("/archive")).toEqual(["Archive"]);
      expect(marked("/methodology")).toEqual(["Methodology"]);
      expect(marked("/about")).toEqual(["About"]);
      expect(marked(`/findings/${SAMPLE.findings[0]!.id}`)).toEqual([]);
      expect(marked("/no-such-page")).toEqual([]);
    });
  });

  describe("activeHref() (the main row's rule)", () => {
    const items = MAIN_TABS.map((tab) => ({ href: tab.path }));
    it.each([
      ["/", "/"], ["/brief/2026-10-14", "/archive"], ["/brief/2026-10-14/", "/archive"], ["/issues", "/issues"], ["/issues/2026-10-31", "/issues"],
      ["/issues/2026-so-far/", "/issues"], ["/learn", "/learn"], ["/learn/how-an-ai-found-a-protein", "/learn"], ["/ledger", "/ledger"], ["/ledger/", "/ledger"],
      ["/ledger/field/biology", "/ledger"], ["/ledger/year/2026", "/ledger"], ["/trends", "/trends"], ["/glossary", "/glossary"],
      ["/didnt-hold-up", "/didnt-hold-up"], ["/archive", "/archive"], ["/methodology", "/methodology"], ["/about", "/about"],
      ["/about/credits", "/about"],
    ])("%s marks %s", (pathname, expected) => {
      expect(activeHref(pathname, items)).toBe(expected);
    });
    it.each(["/findings/bio-2026-0001", "/no-such-page", "/ledgers", "/aboutus", "/issuesx", "/learned", "/brief", "/brief/", "/feed.xml", "/og/brief/2026-10-14", "/og/issues/2026-10-31", ""])("%j marks no tab", (pathname) => {
      expect(activeHref(pathname, items)).toBeNull();
    });
    it("marks nothing when the row has no Today tab", () => {
      expect(activeHref("/", [{ href: "/ledger" }])).toBeNull();
    });
  });

  describe("the ut-edition meta (SPEC §6, §8.2 stage 10)", () => {
    it("names the newest loaded brief's or day file's date, edition and published_at, in the form the deploy check parses, and the newest weekly issue's date as ut-issue", () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      const metadata = layoutMetadata();
      const weekly = SAMPLE.issues.filter((i) => i.format === "weekly").map((i) => i.date).sort().at(-1)!;
      expect(NEWEST.date).toBe(R2_IDS.newestDate); // a day file: the marker is not limited to weekday briefs
      expect(weekly).toBe(R2_IDS.issues.weekly[1]);
      expect(metadata.other).toEqual({ [EDITION_META_NAME]: `${NEWEST.date} ${NEWEST.edition} ${NEWEST.published_at}`, [ISSUE_META_NAME]: weekly });
      expect(ISSUE_META_NAME).toBe("ut-issue");
      expect(issueMarker(SAMPLE)).toBe(weekly);
      expect(editionMarker(NEWEST)).toBe(`${NEWEST.date} ${NEWEST.edition} ${NEWEST.published_at}`);
      expect(EDITION_META_NAME).toBe("ut-edition");
      // The marker as the page carries it, read by scripts/lib/deploy.ts.
      const page = `<html><head><meta name="${EDITION_META_NAME}" content="${editionMarker(NEWEST)}"></head><body></body></html>`;
      expect(parseEditionMeta(page)).toEqual({ date: NEWEST.date, edition: NEWEST.edition, published_at: NEWEST.published_at });
    });

    it("is the newest edition's even when it is a data-only one", () => {
      const { dir, date } = copyContentDataOnlyNewest();
      setSiteEnv({ dir });
      const newest = newestBrief(loadContent(dir, quiet))!;
      expect([newest.date, newest.edition]).toEqual([date, "data_only"]);
      // The layout's own loader reads the copy with the default log, which would print the copy's XREF warnings.
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const other = layoutMetadata().other as Record<string, string>;
        expect(other[EDITION_META_NAME]).toBe(`${date} data_only ${newest.published_at}`);
        expect(parseEditionMeta(`<meta name="${EDITION_META_NAME}" content="${other[EDITION_META_NAME]}">`)).toEqual({
          date, edition: "data_only", published_at: newest.published_at,
        });
      } finally {
        warn.mockRestore();
      }
    });

    it("the ut-issue marker is the newest weekly issue's date, whatever special issue is newer, and absent with only a special issue or none", () => {
      const sample = { issues: SAMPLE.issues };
      expect(issueMarker({ issues: SAMPLE.issues.filter((i) => i.format === "special") })).toBeNull();
      expect(issueMarker({ issues: [] })).toBeNull();
      // The failing twin: a special issue dated after every weekly one is the newest issue of all, and is still not the marker.
      const newer = { ...clone(SAMPLE.issues.find((i) => i.format === "special")!), date: "2026-12-31" };
      expect(issueMarker({ issues: [newer, ...sample.issues] })).toBe(R2_IDS.issues.weekly[1]);
    });

    it("is no tag at all with no brief", () => {
      setSiteEnv({ dir: EMPTY_CONTENT_DIR });
      expect(layoutMetadata().other).toBeUndefined();
      expect(Object.keys(layoutMetadata())).not.toContain("other");
    });
  });

  describe("the layout's metadata", () => {
    it("has the base address, the fallback title and description, the RSS link and no language alternates", () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      const m: Meta = layoutMetadata();
      expect(String(m.metadataBase)).toBe(`${siteUrl()}/`);
      expect(m.title).toBe(`${SITE_NAME}: ${SITE_TAGLINE.en}`);
      expect(m.description).toBe(SITE_TAGLINE.en);
      expect(m.alternates).toEqual({ types: { "application/rss+xml": [{ url: FEED_PATH, title: SITE_NAME }] } });
      expect(FEED_PATH).toBe("/feed.xml");
    });

    it("sets robots noindex in sample mode and none in a content folder outside fixtures/", () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      expect(layoutMetadata().robots).toEqual({ index: false, follow: false });
      setSiteEnv({ dir: EMPTY_CONTENT_DIR });
      expect(layoutMetadata().robots).toEqual({ index: false, follow: false });
      setSiteEnv({ dir: copyContent() });
      expect(layoutMetadata().robots).toBeUndefined();
    });

    it("the viewport's theme colour is the paper's", () => {
      expect(viewport).toEqual({ themeColor: "#f3eee3" });
    });
  });

  describe("outside sample mode", () => {
    it("shows no sample banner (the folder is a copy outside fixtures/) and is indexable", () => {
      setSiteEnv({ dir: copyContent() });
      const $ = inLayout(RootLayout, "/", <h1>Child</h1>);
      expect($('[role="note"]').length).toBe(0);
      expect($("body").children().first().attr("href")).toBe("#main");
      expect(contentDir()).not.toContain("fixtures");
    });
  });

  describe("with the empty folder", () => {
    it("renders the frame with no edition: both tab rows, no date, no Pace line, a footer without a time", () => {
      setSiteEnv({ dir: EMPTY_CONTENT_DIR });
      const $ = inLayout(RootLayout, "/", <h1>Child</h1>);
      expect($("header").length).toBe(1);
      expect($("footer").length).toBe(1);
      expect($("main#main h1").length).toBe(1);
      expect($('nav[aria-label="Main"] a').length).toBe(MAIN_TABS.length);
      expect($('[role="note"]').length).toBe(1);
      expect(html(<RootLayout><h1>Child</h1></RootLayout>)).not.toContain("Last updated");
    });
  });
});

// ── The 404 of an unmatched URL ───────────────────────────────────────────────────────────────────

describe("The 404 of an unmatched URL (SPEC §6 \"The 404\")", () => {
  beforeEach(() => setSiteEnv({ dir: SITE_CONTENT_DIR }));

  it("app/global-not-found.tsx draws the whole document: <html lang=\"en\">, the frame and the 404 text, with one h1 and no tab marked", () => {
    const $ = inLayout(GlobalNotFound, "/no-such-page", null);
    expect($("html").attr("lang")).toBe("en");
    expect($("html").attr("data-accent")).toBeUndefined(); // gold is :root's, in the 404 as on every page (A.1)
    expect($("html").attr("class")).toBe("font-newsreader-var font-plex-sans-var font-plex-mono-var");
    expect($("h1").length).toBe(1);
    expect($("h1").text()).toBe(pageText("notFound.title", "en"));
    expect($("main#main").text()).toContain(pageText("notFound.body", "en"));
    expect($("main#main a").attr("href")).toBe("/archive");
    expect($("header").length).toBe(1);
    expect($("footer").length).toBe(1);
    expect($('nav[aria-label="Main"] a[aria-current="page"]').length).toBe(0);
    expect($("body").children().first().attr("href")).toBe("#main");
  });

  it("is the same document the layout draws around a page, with the same 404 content as notFound() inside the group", () => {
    const wrapped = inLayout(RootLayout, "/no-such-page", NotFound());
    const global = inLayout(GlobalNotFound, "/no-such-page", null);
    expect(global.html()).toBe(wrapped.html());
  });

  it("has a title in the shared form, the tagline as its description and the paper's theme colour", () => {
    expect(globalNotFoundMetadata.title).toBe(`${pageText("notFound.title", "en")} · ${SITE_NAME}`);
    expect(globalNotFoundMetadata.description).toBe(SITE_TAGLINE.en);
    expect(globalNotFoundViewport).toEqual({ themeColor: THEME_COLOR });
  });
});

// ── The frame's props ─────────────────────────────────────────────────────────────────────────────

describe("Frame props (components/layout/frame.ts)", () => {
  it("mastheadPropsFor(): the site's name and tagline, the newest edition's date, time and Pace sentence, both tab rows", () => {
    const props = mastheadPropsFor(SAMPLE);
    expect(props.siteName).toBe(SITE_NAME);
    expect(props.tagline).toBe(SITE_TAGLINE.en);
    expect(props.edition).toEqual({ dateText: longDateText(NEWEST.date).en, timeText: editionTime(NEWEST.published_at, NEWEST.late).en });
    // The Pace sentence is the newest metrics file's (a day file has none of its own, SPEC §12.5 "Page frame").
    expect(props.paceSentence).toBe(t(SAMPLE.metrics.at(-1)!.pace.sentence, "en"));
    expect(props.trackers).toEqual(trackersTabs("en"));
    expect(props.main).toEqual(mainTabs("en"));
    // The Chinese form is the same builder with the other language (P6 uses it).
    expect(mastheadPropsFor(SAMPLE, "zh").tagline).toBe(SITE_TAGLINE.zh);
  });

  it("mastheadPropsFor() with no brief: no edition and no Pace sentence", () => {
    const props = mastheadPropsFor(EMPTY);
    expect(props.edition).toBeNull();
    expect(props.paceSentence).toBeNull();
    expect(props.trackers.items).toHaveLength(4);
    expect(props.main.items).toHaveLength(10);
  });

  it("trackersTabs(): the four tabs in order, the labels the page text gives, this site's the only current one and the hrefs run.json's", () => {
    const tabs = trackersTabs("en");
    expect(tabs.variant).toBe("trackers");
    expect(tabs.label).toBe("Trackers");
    expect(tabs.items.map((i) => i.label)).toEqual(["ME", "Europe", "Cyber", "Unveiling"]);
    expect(tabs.items.map((i) => i.current)).toEqual([false, false, false, true]);
    expect(tabs.items.map((i) => i.href)).toEqual([...siblingLinks().map((l) => l.href)]);
    expect(tabs.items[3]!.href).toBe("/");
    for (const item of tabs.items.slice(0, 3)) expect(item.href).toMatch(/^https:\/\/[a-z0-9.-]+$/);
  });

  it("mainTabs(): the ten tabs of lib/page-text.ts, the labels the page text gives, no pathname set", () => {
    const tabs = mainTabs("en");
    expect(tabs.variant).toBe("main");
    expect(tabs.label).toBe("Main");
    expect(tabs.items.map((i) => i.href)).toEqual(["/", "/issues", "/learn", "/ledger", "/trends", "/glossary", "/didnt-hold-up", "/archive", "/methodology", "/about"]);
    expect(tabs.items.map((i) => i.label)).toEqual(["This week", "Issues", "Learn", "Ledger", "Trends", "Glossary", "What didn't hold up", "Archive", "Methodology", "About"]);
    expect(tabs.pathname).toBeUndefined();
  });

  it("footerPropsFor(): the credits, repository and RSS labels, the repository address and the newest edition's time; none with no brief", () => {
    const props = footerPropsFor(SAMPLE);
    expect(props).toEqual({
      writtenText: pageText("footer.written", "en"),
      creditsLabel: pageText("footer.credits", "en"),
      repoLabel: pageText("footer.repo", "en"),
      repoHref: repoUrl(),
      rssLabel: pageText("footer.rss", "en"),
      updatedText: lastUpdated(NEWEST.date, NEWEST.published_at).en,
    });
    expect(props.repoHref).toMatch(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
    expect(footerPropsFor(EMPTY).updatedText).toBeNull();
  });

  it("staleBannerPropsFor(): the newest edition's date and its words (staleBanner(), built here) with run.json's hour; null with no brief", () => {
    expect(staleBannerPropsFor(SAMPLE)).toEqual({ lastDate: NEWEST.date, text: staleBanner(NEWEST.date, NEWEST.published_at).en, staleAfter: STALE_AFTER });
    expect(STALE_AFTER).toBe("08:00");
    expect(staleBannerPropsFor(EMPTY)).toBeNull();
  });

  it("sampleBannerProps(): the content folder as given and the banner's words", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(sampleBannerProps()).toEqual({ dir: SITE_CONTENT_DIR, text: "Preview data, not the published brief" });
    setSiteEnv({ dir: "fixtures/elsewhere" });
    expect(sampleBannerProps().dir).toBe("fixtures/elsewhere");
  });

  it("the builders read a copy of the content, never write one", () => {
    const copy = clone({ briefs: SAMPLE.briefs, metrics: SAMPLE.metrics });
    const before = JSON.stringify(copy);
    mastheadPropsFor(copy);
    footerPropsFor(copy);
    staleBannerPropsFor(copy);
    expect(JSON.stringify(copy)).toBe(before);
  });
});

// ── app/globals.css ───────────────────────────────────────────────────────────────────────────────

describe("app/globals.css (SPEC Appendix A.1, A.6)", () => {
  const css = read("app/globals.css");
  /** The declarations of one top-level block, `selector { ... }`, which holds no nested rule. */
  function block(selector: string): Record<string, string> {
    const start = css.indexOf(`\n${selector} {`);
    expect(start, selector).toBeGreaterThanOrEqual(0);
    const open = css.indexOf("{", start);
    const close = css.indexOf("}", open);
    const body = css.slice(open + 1, close).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(body, `${selector} has a nested rule`).not.toContain("{");
    return Object.fromEntries(body.split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
      const i = d.indexOf(":");
      return [d.slice(0, i).trim(), d.slice(i + 1).trim()];
    }));
  }

  it("reads only two top-level token blocks as plain lists: :root and .night", () => {
    const root = block(":root");
    const night = block(".night");
    expect(Object.keys(root).length).toBeGreaterThan(20);
    expect(night["--bg"]).toBe("var(--night)");
    // No third block: the accent is :root's (A.1), and the blue alternative's `html[data-accent="blue"]` block is deleted (A.2).
    const topLevel = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/^([^\s@}][^{\n]*?)\s*\{/gm)].map((m) => m[1]!);
    expect(topLevel.filter((selector) => selector.startsWith("html["))).toEqual([]);
  });

  it("selects on no data-accent attribute, and sets no accent variable but A.1's three tokens in :root", () => {
    expect(css).not.toMatch(/data-accent|UT_ACCENT/);
    expect(css).not.toContain("#1d6fa3");
    expect(Object.keys(block(":root")).filter((name) => /^--ai/.test(name)).sort()).toEqual(["--ai", "--ai-ink", "--ai-on"]);
  });

  it("holds A.1's paper tokens and the gold accent", () => {
    const root = block(":root");
    expect(root).toMatchObject({
      "--bg": "#f3eee3", "--bg-deep": "#eae2d0", "--card": "#fbf8f0",
      "--ink": "#1f1b16", "--ink-soft": "#3b3630", "--ink-mute": "#5b5348",
      "--rule": "#1f1b16", "--rule-soft": "#c9bfa8", "--badge-neutral": "#ece6d8",
      "--ai": "#b7791f", "--ai-ink": "#8a5a12", "--ai-on": "#1f1b16",
      "--rung-0": "#d8d2c4", "--rung-1": "#b9c4b5", "--rung-2": "#8fae99", "--rung-3": "#5f8f73", "--rung-4": "#2f6f4f",
      "--fell": "#a23b2a", "--night": "#1c1a17", "--night-ink": "#f3eee3", "--night-mute": "#b8ae9c", "--focus": "#1f1b16",
    });
  });

  it("every colour the theme map names is defined in :root, and every utility is mapped to a token", () => {
    const root = block(":root");
    const theme = /@theme inline \{([\s\S]*?)\n\}/.exec(css)![1]!;
    const mapped = [...theme.matchAll(/--color-([a-z0-9-]+):\s*var\((--[a-z0-9-]+)\)/g)];
    expect(mapped.length).toBeGreaterThan(20);
    for (const [, name, token] of mapped) expect(root[token!], `--color-${name} -> ${token}`).toBeDefined();
    // The utilities the plan names.
    for (const name of ["bg", "deep", "fg", "soft", "muted", "rule", "line", "panel", "badge", "ai", "ai-ink", "ai-on", "rung-0", "rung-4", "fell", "night", "night-ink", "night-mute", "focus", "sample-bg", "sample-fg"]) {
      expect(mapped.map((m) => m[1]), name).toContain(name);
    }
  });

  it("the night panel redefines the paper's tokens from the three night values and leaves --ai alone", () => {
    const night = block(".night");
    for (const token of ["--bg", "--card", "--ink", "--ink-mute", "--rule", "--rule-soft"]) expect(night[token], token).toMatch(/^var\(--night/);
    expect(night["--ai"]).toBeUndefined();
    expect(night["--ai-ink"]).toBe("var(--night-ink)");
  });

  it("on the night panel every colour a chart draws with keeps its contrast: lines and fills 3:1, outlines and words 4.5:1", () => {
    const root = block(":root");
    const night = block(".night");
    /** A token's colour inside the panel: the panel's own value, else the paper's, `var()` followed to a hex. */
    const colour = (token: string): string => {
      let value = night[token] ?? root[token];
      for (let hops = 0; value !== undefined && value.startsWith("var("); hops++) {
        expect(hops, `${token} loops`).toBeLessThan(5);
        const next = /^var\((--[a-z0-9-]+)\)$/.exec(value)![1]!;
        value = night[next] ?? root[next];
      }
      expect(value, token).toMatch(/^#[0-9a-f]{6}$/);
      return value!;
    };
    const luminance = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contrast = (a: string, b: string): number => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    };
    const panel = colour("--bg");
    expect(panel).toBe(root["--night"]);
    // Text on the panel (A.5: paper on night 15.0).
    for (const token of ["--fg", "--muted", "--ink-mute"]) expect(contrast(colour(token), panel), token).toBeGreaterThanOrEqual(4.5);
    // The A series' line and fills (A.5: gold on night 4.8), the ladder's two dark steps (the lighter three are exempt decorative steps).
    for (const token of ["--ai", "--rung-3", "--rung-4"]) expect(contrast(colour(token), panel), token).toBeGreaterThanOrEqual(3);
    // A fell chip's outline and word, and the HoldBar's fell part with its printed count.
    expect(contrast(colour("--fell"), panel), "--fell").toBeGreaterThanOrEqual(4.5);
    // The paper's own two values stay A.1's, and the panel's two are paler than them.
    expect([root["--fell"], root["--rung-4"]]).toEqual(["#a23b2a", "#2f6f4f"]);
    expect([night["--fell"], night["--rung-4"]]).toEqual(["#d9634e", "#3d9a6b"]);
    expect(luminance(colour("--fell"))).toBeGreaterThan(luminance(root["--fell"]!));
    expect(luminance(colour("--rung-4"))).toBeGreaterThan(luminance(root["--rung-4"]!));
  });

  it("keeps the reading column at 640 px and the wide section at 960 px, square corners and reduced motion", () => {
    expect(css).toMatch(/\.column\s*\{[^}]*max-width:\s*640px/);
    expect(css).toMatch(/\.wide\s*\{[^}]*max-width:\s*960px/);
    expect(css).toMatch(/\*\s*\{\s*border-radius:\s*0\s*!important/);
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).not.toMatch(/data-look|\.dark\b|prefers-color-scheme/);
  });

  it("reads class names only from app/, components/ and lib/ (no page of text in the repository is scanned)", () => {
    expect(css).toContain('@import "tailwindcss" source(none);');
    expect([...css.matchAll(/@source "([^"]+)"/g)].map((m) => m[1])).toEqual(["../app", "../components", "../lib"]);
  });
});

// ── Routes ────────────────────────────────────────────────────────────────────────────────────────

describe("Routes (SPEC §6 route table)", () => {
  const DYNAMIC = [briefRoute, findingRoute, facetRoute, issueRoute, learnPieceRoute, ogBriefRoute, ogFindingRoute, ogIssueRoute, ogLearnRoute] as const;

  it("every dynamic route has dynamicParams = false and every route handler is force-static", () => {
    for (const mod of DYNAMIC) expect(mod.dynamicParams).toBe(false);
    for (const mod of [feedRoute, ogBriefRoute, ogFindingRoute, ogIssueRoute, ogLearnRoute]) expect(mod.dynamic).toBe("force-static");
  });

  describe("with the sample", () => {
    beforeEach(() => setSiteEnv({ dir: SITE_CONTENT_DIR }));

    it("/brief/[date] is each loaded brief's date, /findings/[id] each finding's id, the facet route each ledgerFacetParams()", () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      expect(briefRoute.generateStaticParams()).toEqual(SAMPLE.briefs.map((b) => ({ date: b.date })));
      expect(findingRoute.generateStaticParams()).toEqual(SAMPLE.findings.map((f) => ({ id: f.id })));
      expect(facetRoute.generateStaticParams()).toEqual(ledgerFacetParams(SAMPLE));
      expect(briefRoute.generateStaticParams().length).toBeGreaterThan(5);
      expect(findingRoute.generateStaticParams().length).toBeGreaterThan(10);
      expect(facetRoute.generateStaticParams().length).toBeGreaterThan(10);
      expect(new Set(SAMPLE.findings.map((f) => findingYear(f.id))).size).toBeGreaterThan(0);
    });

    it("/issues/[id] is each loaded issue's id, weekly and special, and /learn/[id] each loaded piece's id", () => {
      expect(issueRoute.generateStaticParams()).toEqual(SAMPLE.issues.map((i) => ({ id: i.id })));
      expect(issueRoute.generateStaticParams().map((p) => p.id).sort()).toEqual([...R2_IDS.issues.weekly, R2_IDS.issues.special].sort());
      expect(learnPieceRoute.generateStaticParams()).toEqual(SAMPLE.learn.map((p) => ({ id: p.id })));
      expect(learnPieceRoute.generateStaticParams()).toHaveLength(3);
    });

    it("the four share-preview routes have the same params as the pages they preview", () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      expect(ogBriefRoute.generateStaticParams()).toEqual(briefRoute.generateStaticParams());
      expect(ogFindingRoute.generateStaticParams()).toEqual(findingRoute.generateStaticParams());
      expect(ogIssueRoute.generateStaticParams()).toEqual(issueRoute.generateStaticParams());
      expect(ogLearnRoute.generateStaticParams()).toEqual(learnPieceRoute.generateStaticParams());
    });

    it.each([
      ["/", "Today"], ["/issues", "Issues"], ["/learn", "Learn"], ["/ledger", "Ledger"], ["/trends", "Trends"], ["/glossary", "Glossary"], ["/didnt-hold-up", "What didn't hold up"],
      ["/archive", "Archive"], ["/methodology", "Methodology"], ["/about", "About"],
    ])("%s sets the shared metadata: the absolute title, the Open Graph block and no `other` or `alternates`", async (route, page) => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      const mods: Record<string, { generateMetadata: () => Meta }> = {
        "/": todayRoute, "/issues": issuesRoute, "/learn": learnListRoute, "/ledger": ledgerRoute, "/trends": trendsRoute, "/glossary": glossaryRoute, "/didnt-hold-up": didntHoldUpRoute,
        "/archive": archiveRoute, "/methodology": methodologyRoute, "/about": aboutRoute,
      };
      const m = mods[route]!.generateMetadata();
      const og = m.openGraph as { title: string; url: string; locale: string; siteName: string; type: string; description: string };
      expect(m.title).toEqual({ absolute: expect.stringMatching(new RegExp(` · ${SITE_NAME}$`)) });
      expect(og.title).toBe((m.title as { absolute: string }).absolute);
      expect(og.url).toBe(route);
      expect(og.locale).toBe("en_US");
      expect(og.siteName).toBe(SITE_NAME);
      expect(og.description).toBe(m.description);
      expect(m.other).toBeUndefined();
      expect(m.alternates).toBeUndefined();
      if (route !== "/") expect((m.title as { absolute: string }).absolute).toBe(`${page} · ${SITE_NAME}`);
    });

    it("an edition's metadata is an article with its /og/brief/<date> image, a finding's with its /og/findings/<id> image", async () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      const edition = await briefRoute.generateMetadata(params({ date: NEWEST.date }));
      const eog = edition.openGraph as { type: string; url: string; images: { url: string; width: number; height: number }[] };
      expect(eog.type).toBe("article");
      expect(eog.url).toBe(`/brief/${NEWEST.date}`);
      expect(eog.images).toEqual([{ url: `/og/brief/${NEWEST.date}`, width: 1200, height: 630 }]);
      const finding = SAMPLE.findings[0]!;
      const fm = await findingRoute.generateMetadata(params({ id: finding.id }));
      const fog = fm.openGraph as { type: string; url: string; images: { url: string }[] };
      expect(fog.type).toBe("article");
      expect(fog.url).toBe(`/findings/${finding.id}`);
      expect(fog.images.map((i) => i.url)).toEqual([`/og/findings/${finding.id}`]);
      expect((fm.title as { absolute: string }).absolute).toBe(`${finding.title.en} · ${SITE_NAME}`);
    });

    it("an issue's metadata is an article with its /og/issues/<id> image, and a Learn piece's with its /og/learn/<id> image", async () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      const issue = SAMPLE.issues[0]!;
      const im = await issueRoute.generateMetadata(params({ id: issue.id }));
      const iog = im.openGraph as { type: string; url: string; images: { url: string; width: number; height: number }[] };
      expect(iog.type).toBe("article");
      expect(iog.url).toBe(`/issues/${issue.id}`);
      expect(iog.images).toEqual([{ url: `/og/issues/${issue.id}`, width: 1200, height: 630 }]);
      const piece = SAMPLE.learn[0]!;
      const lm = await learnPieceRoute.generateMetadata(params({ id: piece.id }));
      const log = lm.openGraph as { type: string; url: string; images: { url: string }[] };
      expect(log.type).toBe("article");
      expect(log.url).toBe(`/learn/${piece.id}`);
      expect(log.images.map((i) => i.url)).toEqual([`/og/learn/${piece.id}`]);
      expect((lm.title as { absolute: string }).absolute).toBe(`${piece.title.en} · ${SITE_NAME}`);
    });

    it("an unknown issue or Learn piece has no metadata and renders the 404 (notFound() throws)", async () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      expect(await issueRoute.generateMetadata(params({ id: "no-such-issue" }))).toEqual({});
      expect(await learnPieceRoute.generateMetadata(params({ id: "no-such-piece" }))).toEqual({});
      await expect(Promise.resolve().then(() => IssueRoute(params({ id: "no-such-issue" })))).rejects.toThrow();
      await expect(Promise.resolve().then(() => LearnPieceRoute(params({ id: "no-such-piece" })))).rejects.toThrow();
      // The failing twin: a real id renders.
      await expect(Promise.resolve().then(() => IssueRoute(params({ id: SAMPLE.issues[0]!.id })))).resolves.toBeTruthy();
      await expect(Promise.resolve().then(() => LearnPieceRoute(params({ id: SAMPLE.learn[0]!.id })))).resolves.toBeTruthy();
    });

    it("an unknown date, id or facet has no metadata and renders the 404 (notFound() throws)", async () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      expect(await briefRoute.generateMetadata(params({ date: "2020-01-01" }))).toEqual({});
      expect(await findingRoute.generateMetadata(params({ id: "bio-2020-0001" }))).toEqual({});
      expect(await facetRoute.generateMetadata(params({ facet: "field", value: "nonsense" }))).toEqual({});
      expect(await facetRoute.generateMetadata(params({ facet: "nonsense", value: "x" }))).toEqual({});
      await expect(Promise.resolve().then(() => BriefRoute(params({ date: "2020-01-01" })))).rejects.toThrow();
      await expect(Promise.resolve().then(() => FindingRoute(params({ id: "bio-2020-0001" })))).rejects.toThrow();
      await expect(Promise.resolve().then(() => FacetRoute(params({ facet: "field", value: "nonsense" })))).rejects.toThrow();
    });

    it("every page of the sample renders inside the layout with <html lang=\"en\">, exactly one h1, the landmarks, headings in order, unique ids and no stray value", async () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      const routes = sampleRoutes();
      expect(routes.length).toBeGreaterThan(40);
      for (const route of routes) expectFrame(await pageAt(route), route);
    });

    it("the pages R2 adds are among those routes (/issues, /learn, each issue, each Learn piece), each with one h1, no skipped heading level and a link in it", async () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      const added = ["/issues", "/learn", ...SAMPLE.issues.map((i) => `/issues/${i.id}`), ...SAMPLE.learn.map((p) => `/learn/${p.id}`)];
      expect(added).toHaveLength(8);
      for (const route of added) {
        expect(sampleRoutes(), route).toContain(route);
        const $ = await pageAt(route);
        expectFrame($, route);
        expect($("main a[href]").length, `${route}: a link in the page`).toBeGreaterThan(0);
        expect($("h1").length, route).toBe(1);
      }
    });

    it("the feed is RSS 2.0 of the issues, the day files that filed and the weekday briefs, answered as application/rss+xml", async () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      const res = feedRoute.GET();
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("application/rss+xml; charset=utf-8");
      const body = await res.text();
      expect(body.startsWith("<?xml")).toBe(true);
      expect(body).toContain('<rss version="2.0"');
      expect(body).toContain(`<title>${SITE_NAME}</title>`);
      // The items are at most FEED_SIZE: the issues and weekday briefs, and a day file only when it filed or is Breaking (tests/site-layout.test.tsx pins each kind).
      const items = body.split("<item>").length - 1;
      expect(items).toBeLessThanOrEqual(FEED_SIZE);
      expect(items).toBeLessThan(SAMPLE.briefs.length + SAMPLE.issues.length); // some day files filed nothing
      expect(body).toContain(`<link>${siteUrl()}/issues/${R2_IDS.issues.weekly[1]}</link>`);
      expect(body).not.toMatch(/<(?:script|iframe)/i);
    });

    it("each share-preview route answers a 1200 x 630 PNG for each edition, finding, issue and Learn piece, offline", async () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      // The renderer starts its layout engine's wasm from a data: URL through fetch, which tests/setup/offline.ts counts as a blocked call
      // (it rejects, the engine falls back, and the file would fail in afterAll). That one local read is answered with the real fetch, as
      // the last case of tests/site-og.test.tsx does; any other URL goes on to the guard, so a font or an image fetched over https still fails.
      const guarded = globalThis.fetch;
      const asked: string[] = [];
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input instanceof Request ? input.url : String(input);
        asked.push(url.startsWith("data:") ? "data:" : url);
        return url.startsWith("data:") ? offlineGuard.realFetch(input, init) : guarded(input, init);
      }) as typeof fetch;
      const request = new Request("https://made-up.example/og");
      const checks: { what: string; res: Response }[] = [];
      try {
        for (const p of ogBriefRoute.generateStaticParams()) checks.push({ what: `brief ${p.date}`, res: await ogBriefRoute.GET(request, params(p)) });
        for (const p of ogFindingRoute.generateStaticParams()) checks.push({ what: `finding ${p.id}`, res: await ogFindingRoute.GET(request, params(p)) });
        for (const p of ogIssueRoute.generateStaticParams()) checks.push({ what: `issue ${p.id}`, res: await ogIssueRoute.GET(request, params(p)) });
        for (const p of ogLearnRoute.generateStaticParams()) checks.push({ what: `learn ${p.id}`, res: await ogLearnRoute.GET(request, params(p)) });
        expect(checks).toHaveLength(SAMPLE.briefs.length + SAMPLE.findings.length + SAMPLE.issues.length + SAMPLE.learn.length);
        for (const { what, res } of checks) {
          expect(res.status, what).toBe(200);
          expect(res.headers.get("Content-Type"), what).toBe("image/png");
          const bytes = new Uint8Array(await res.arrayBuffer());
          expect([...bytes.slice(0, 8)], what).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
          // The IHDR chunk: bytes 16 to 23 are the width and the height, two big-endian 32-bit integers.
          const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
          expect([view.getUint32(16), view.getUint32(20)], what).toEqual([1200, 630]);
        }
      } finally {
        globalThis.fetch = guarded;
      }
      expect(globalThis.fetch).toBe(guarded);
      expect(asked.filter((u) => u !== "data:")).toEqual([]); // nothing was asked of the network
    });
  });

  describe("with the empty folder", () => {
    beforeEach(() => setSiteEnv({ dir: EMPTY_CONTENT_DIR }));

    it("every dynamic route has no static params, so nothing but the fixed pages is built", () => {
      setSiteEnv({ dir: EMPTY_CONTENT_DIR });
      for (const mod of [briefRoute, findingRoute, facetRoute, issueRoute, learnPieceRoute, ogBriefRoute, ogFindingRoute, ogIssueRoute, ogLearnRoute]) expect(mod.generateStaticParams()).toEqual([]);
    });

    it("every fixed page and the 404 render inside the layout with one h1 and no edition", async () => {
      setSiteEnv({ dir: EMPTY_CONTENT_DIR });
      for (const route of ["/", "/issues", "/learn", "/ledger", "/trends", "/glossary", "/didnt-hold-up", "/archive", "/methodology", "/about", "/no-such-page"]) {
        const $ = await pageAt(route);
        expect($("h1").length, `${route}: h1`).toBe(1);
        expect($("main#main").length, route).toBe(1);
      }
    });

    it("the feed is a valid channel with no item, and every fixed page's metadata still builds", async () => {
      setSiteEnv({ dir: EMPTY_CONTENT_DIR });
      const body = await feedRoute.GET().text();
      expect(body).toContain('<rss version="2.0"');
      expect(body).not.toContain("<item>");
      for (const mod of [todayRoute, issuesRoute, learnListRoute, ledgerRoute, trendsRoute, glossaryRoute, didntHoldUpRoute, archiveRoute, methodologyRoute, aboutRoute]) {
        const m = mod.generateMetadata();
        expect((m.title as { absolute: string }).absolute).toMatch(new RegExp(` · ${SITE_NAME}$`));
        const og = m.openGraph as { images?: unknown };
        expect(og.images).toBeUndefined();
      }
    });
  });
});

// ── Cross-cutting cases ──────────────────────────────────────────────────────────────────────────────
// What no one part's tests prove alone, because each file's tests stand in for its neighbours: a state built on a copy of the sample,
// then read through the real routes, the real components and the real root layout. The cases the other test files already prove exactly are not repeated
// (SPEC §7 "Site tests (P4)"): the breakdown labels of the sample's counters (tests/site-charts.test.tsx), `/about`'s credits
// (tests/site-pages.test.tsx), what each share-preview route passes to `ImageResponse` (tests/site-og.test.tsx), `DISCLOSURE` under an Also
// noted line (tests/site-brief.test.tsx) and under a finding block (tests/site-finding.test.tsx), a late edition's label
// (tests/site-brief.test.tsx, tests/site-layout.test.tsx), a report's status (tests/site-finding.test.tsx), `HoldBar`'s cases and the
// stale and missing Pace (tests/site-charts.test.tsx), and a hidden glossary term's id on every page (tests/site-pages.test.tsx,
// tests/site-brief.test.tsx).

describe("Cross-cutting cases on copies of the sample (SPEC §7 Site tests (P4))", () => {
  beforeEach(() => {
    // A copy of the sample that a rule flags loads with a warning (XREF, DUAL_USE): the loader's log is not what these cases read.
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  /** A made-up stored correction; `over` sets what a case needs. */
  const correctionRecord = (over: Record<string, unknown>) => ({
    date: "2026-10-17", finding_id: null, edition_date: null, term_id: null, type: "correction", path: "",
    before: { en: "Before.", zh: null }, after: { en: "After.", zh: null }, reason: { en: "A made-up reason.", zh: null },
    source_url: null, trigger: "editor", report_id: null, ...over,
  });

  /** A copy of the sample with more corrections, the routes pointed at it. */
  function withCorrections(...records: Record<string, unknown>[]): string {
    const dir = copyContent();
    patchJson(dir, "corrections.json", (record) => {
      for (const correction of records) (record.corrections as unknown[]).push(correction);
    });
    setSiteEnv({ dir });
    return dir;
  }

  /** The ids of the correction banners inside `scope` of a page. */
  const bannerIds = ($: CheerioAPI, scope: string): string[] => $(`${scope} div[role=note]`).toArray().map((el) => el.attribs.id ?? "");

  it("a term's correction shows its banner on /glossary and in the log, an edition's on that edition's page and on no other", async () => {
    withCorrections(
      correctionRecord({ id: "C-0103", term_id: "plasma", type: "clarification", path: "definition" }),
      correctionRecord({ id: "C-0104", edition_date: "2026-10-13", path: "lead.0.text" }),
    );
    const glossary = await pageAt("/glossary");
    expect(bannerIds(glossary, "article#plasma")).toEqual(["C-0103"]);
    expect(bannerIds(glossary, "article#papyrus")).toEqual([]);
    expect(bannerIds(glossary, "article")).toEqual(["C-0103"]);
    expect(bannerIds(await pageAt("/brief/2026-10-13"), "#corrections")).toContain("C-0104");
    for (const date of ["2026-10-12", "2026-10-14", "2026-10-18"]) expect(bannerIds(await pageAt(`/brief/${date}`), "main"), date).not.toContain("C-0104");
    expect(bannerIds(await pageAt("/"), "main")).not.toContain("C-0104");
    // The log lists both, once each.
    const log = await pageAt("/methodology");
    for (const id of ["C-0103", "C-0104"]) expect(log("#corrections li").filter((_, li) => log(li).text().includes(id)), id).toHaveLength(1);
  });

  it("a correction of ai.role to ai_solved reads AI-solved on the finding's page, the edition's page and the ledger, never the id", async () => {
    const ID = "chem-2026-0150";
    withCorrections(correctionRecord({ id: "C-0103", finding_id: ID, path: "ai.role", before: { en: "ai_tool", zh: null }, after: { en: "ai_solved", zh: null } }));
    const label = AI_ROLE_INFO.ai_solved.en;
    const finding = await pageAt(`/findings/${ID}`);
    expect(finding(".chip-ai").first().text()).toBe(label);
    expect(finding("h1").next().text()).toContain(label);
    const edition = await pageAt("/brief/2026-10-14");
    expect(edition(`#${ID} .chip-ai`).first().text()).toBe(label);
    // No page of the copy prints the id as text, wherever the role is named.
    const content = loadContent(process.env.UT_CONTENT_DIR!, { fresh: true, log: () => {} });
    for (const route of routesOf(content)) {
      const text = (await pageAt(route))("body").text();
      expect(text, route).not.toMatch(/ai_(?:solved|tool|ran|checked|proposed)/);
    }
    // The ledger files it under its new role and no longer under the old one.
    const href = `/findings/${ID}`;
    const listed = async (role: string) => (await pageAt(`/ledger/role/${role}`))(`a[href="${href}"]`).length;
    expect(await listed("ai_solved")).toBeGreaterThan(0);
    expect(await listed("ai_tool")).toBe(0);
  });

  it("a finding refiled to another field and subfield is on the new field's ledger page, not the old one's, and wears the new field everywhere", async () => {
    const ID = "phys-2026-0147";
    withCorrections(
      correctionRecord({ id: "C-0103", finding_id: ID, path: "field", before: { en: "physics", zh: null }, after: { en: "chemistry", zh: null } }),
      correctionRecord({ id: "C-0104", finding_id: ID, path: "subfield", before: { en: "plasma-fusion", zh: null }, after: { en: "energy-materials", zh: null } }),
    );
    const href = `/findings/${ID}`;
    expect((await pageAt("/ledger/field/chemistry"))(`a[href="${href}"]`).length).toBeGreaterThan(0);
    expect((await pageAt("/ledger/field/physics"))(`a[href="${href}"]`)).toHaveLength(0);
    expect(facetRoute.generateStaticParams()).toContainEqual({ facet: "field", value: "chemistry" });
    // The finding's own page and the edition that carries it wear the field as filed now: its code, titled with its name.
    const code = (page: CheerioAPI, scope: string) => page(`${scope} .chip-neutral[title]`).first();
    for (const [route, scope] of [[href, "main"], ["/brief/2026-10-12", `#${ID}`]] as const) {
      const chip = code(await pageAt(route), scope);
      expect(chip.attr("title"), route).toBe(FIELD_INFO.chemistry.en);
      expect(chip.children("[aria-hidden=true]").text(), route).toBe(fieldGlyph("chemistry", "en"));
      expect(chip.children(".sr-only").text(), route).toBe(FIELD_INFO.chemistry.en);
    }
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(code(await pageAt(href), "main").attr("title")).toBe(FIELD_INFO.physics.en);
  });

  it("a finding with a made-up sequence that DUAL_USE fails appears on no page, no param and no feed item", async () => {
    const ID = "chem-2026-0150";
    const dir = copyContent();
    patchJson(dir, `findings/${ID}.json`, (record) => {
      const explainer = record.explainer as { found: { en: string } };
      explainer.found.en = `${explainer.found.en} ${SEQUENCE}`;
    });
    setSiteEnv({ dir });
    const kept = loadContent(dir, { fresh: true, log: () => {} });
    expect(kept.findings.map((f) => f.id)).not.toContain(ID);
    expect(kept.findings.length).toBe(SAMPLE.findings.length - 1);
    expect(findingRoute.generateStaticParams()).not.toContainEqual({ id: ID });
    expect(ogFindingRoute.generateStaticParams()).not.toContainEqual({ id: ID });
    const title = SAMPLE.findings.find((f) => f.id === ID)!.title.en;
    const pages = routesOf(kept);
    expect(pages).not.toContain(`/findings/${ID}`);
    expect(pages).toContain("/brief/2026-10-14"); // the edition that named it is still there, with the finding left out
    for (const route of pages) {
      const markup = (await pageAt(route)).html();
      expect(markup, route).not.toContain(ID);
      expect(markup, route).not.toContain(title);
      expect(markup, route).not.toContain(SEQUENCE);
    }
    const feed = await feedRoute.GET().text();
    expect(feed).not.toContain(ID);
    expect(feed).not.toContain(SEQUENCE);
    await expect(Promise.resolve().then(() => FindingRoute(params({ id: ID })))).rejects.toThrow();
  });

  // A bidi override, a zero-width space and joiner-like marks, the word joiner, the byte order mark, a soft hyphen and the isolates: written as escapes, so no file holds one.
  const PLANTED = ["\u202e", "\u200b", "\u2060", "\ufeff", "\u00ad", "\u2066", "\u2069"] as const;
  const PLANTED_TEXT = `a${PLANTED.join("b")}c`;

  it("the sample's own routes and feed hold none of the planted invisible characters, so a hit in the cases below is the planted one", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    for (const route of sampleRoutes()) for (const ch of PLANTED) expect((await pageAt(route)).html(), `${route} ${JSON.stringify(ch)}`).not.toContain(ch);
    for (const ch of PLANTED) expect(await feedRoute.GET().text(), JSON.stringify(ch)).not.toContain(ch);
  });

  it.each([
    ["a finding's title", "findings/math-2026-0131.json", "findings/math-2026-0131.json", (r: Record<string, any>) => { r.title.en = `A ${PLANTED_TEXT} title`; }],
    ["a finding's explainer", "findings/chem-2026-0150.json", "findings/chem-2026-0150.json", (r: Record<string, any>) => { r.explainer.found.en = `${r.explainer.found.en} ${PLANTED_TEXT}`; }],
    ["an edition's Lead", "briefs/2026-10-14.json", "briefs/2026-10-14.json", (r: Record<string, any>) => { r.lead[0].text.en = `${r.lead[0].text.en} ${PLANTED_TEXT}`; }],
    ["a glossary definition", "glossary.json", "glossary.json", (r: Record<string, any>) => { r.terms[0].en.definition = `${r.terms[0].en.definition} ${PLANTED_TEXT}`; }],
  ])("a stored file with an invisible character in %s is left out whole (SCHEMA), and no page, no feed item and no static param prints the character", async (_what, file, skippedFile, edit) => {
    const dir = copyContent();
    patchJson(dir, file, edit as (record: Record<string, unknown>) => void);
    // The validator does not read for it, so the loader's own scan is what leaves the file out.
    const kept = loadContent(dir, quiet);
    expect(kept.skipped).toContainEqual({ file: skippedFile, codes: ["SCHEMA"] });
    expect(JSON.stringify(kept)).not.toContain(PLANTED_TEXT);
    setSiteEnv({ dir });
    for (const route of routesOf(kept)) {
      const markup = (await pageAt(route)).html();
      for (const ch of PLANTED) expect(markup, `${route} ${JSON.stringify(ch)}`).not.toContain(ch);
    }
    const feed = await feedRoute.GET().text();
    for (const ch of PLANTED) expect(feed, JSON.stringify(ch)).not.toContain(ch);
    // Only the file that holds the character goes: the rest of the sample still loads.
    expect(kept.briefs.length + kept.findings.length).toBeGreaterThan(10);
    if (file.startsWith("findings/")) expect(findingRoute.generateStaticParams()).not.toContainEqual({ id: file.slice("findings/".length, -".json".length) });
  });

  it.each(["figure.image_url", "figure.credit"])("a removed %s shows no figure, no credit and no image address on the finding's page or the edition's", async (path) => {
    const ID = "hum-2026-0148";
    const figure = SAMPLE.findings.find((f) => f.id === ID)!.figure!;
    // The sample as it is: the figure renders with its credit on both pages.
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    for (const route of [`/findings/${ID}`, "/brief/2026-10-14"]) {
      const $ = await pageAt(route);
      expect($(`img[src="${figure.image_url}"]`).length, route).toBe(1);
      expect($("figure").text(), route).toContain(figure.credit);
    }
    withCorrections(correctionRecord({
      id: "C-0103", finding_id: ID, type: "removed", path, before: { en: "[removed text]", zh: "〔已移除的文字〕" }, after: { en: REMOVED_TEXT.en, zh: REMOVED_TEXT.zh },
    }));
    for (const route of [`/findings/${ID}`, "/brief/2026-10-14"]) {
      const $ = await pageAt(route);
      expect($("figure img"), route).toHaveLength(0);
      expect($.html(), route).not.toContain(figure.image_url);
      expect($("body").text(), route).not.toContain(figure.credit);
    }
  });

  it("a finding's disclosure shows under its block on the edition's page and on its own page, once each, and on no finding without it", async () => {
    const ID = "bio-2026-0149";
    const dir = copyContent();
    patchJson(dir, `findings/${ID}.json`, (record) => { record.disclosure = true; });
    setSiteEnv({ dir });
    const count = ($: CheerioAPI) => $("main").text().split(DISCLOSURE.en).length - 1;
    expect(count(await pageAt(`/findings/${ID}`))).toBe(1);
    expect(count(await pageAt("/brief/2026-10-14"))).toBe(1);
    expect(count(await pageAt("/findings/chem-2026-0150"))).toBe(0);
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(count(await pageAt(`/findings/${ID}`))).toBe(0);
  });
});

describe("Every route in the layout: links, frames and Chinese marking (SPEC §7 Page frame and Site tests (P4), App. A.3 and A.4)", () => {
  beforeEach(() => {
    // A copy of the sample that a rule flags loads with a warning: the loader's log is not what these cases read.
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  /** The addresses a link may name: every route but the 404's own address, and the feed. */
  const builtRoutes = (routes: readonly string[]): Set<string> => new Set([...routes.filter((r) => r !== "/no-such-page"), FEED_PATH]);

  it("every tab of the main row is a route the site builds", () => {
    const built = builtRoutes(sampleRoutes());
    expect(MAIN_TABS.length).toBe(10);
    for (const tab of MAIN_TABS) expect(built.has(tab.path), tab.path).toBe(true);
    expect(new Set(MAIN_TABS.map((tab) => tab.path)).size).toBe(MAIN_TABS.length);
  });

  it("every internal link of every route of the sample resolves: a path to a built route, a #fragment to an id on the page it names", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const routes = sampleRoutes();
    const pages = await pagesAt(routes);
    const { broken, links, fragments } = brokenLinks(pages, builtRoutes(routes));
    expect(broken).toEqual([]);
    // Not vacuous: the sample's 52 routes hold over a thousand internal links, some of them to an anchor.
    expect(routes.length).toBeGreaterThan(40);
    expect(links).toBeGreaterThan(500);
    expect(fragments).toBeGreaterThan(20);
  });

  it("finds a link to no route and an anchor with no element, so that the check above is not blind", () => {
    const page = (markup: string) => cheerioLoad(`<body>${markup}</body>`);
    const pages = new Map([
      ["/a", page('<h1 id="top">A</h1><a href="/b">b</a><a href="/c">c</a><a href="/b#here">b here</a><a href="/b#gone">b gone</a><a href="#top">self</a><a href="#nowhere">self gone</a><a href="//evil.example/x">x</a><a href="https://example.org/">y</a><a href="/zh/about">zh</a>')],
      ["/b", page('<p id="here">B</p>')],
    ]);
    const { broken, links } = brokenLinks(pages, new Set(["/a", "/b"]));
    expect(broken).toEqual([
      "/a: /c is no route",
      '/a: /b#gone has no element with id "gone" on /b',
      '/a: #nowhere has no element with id "nowhere" on /a',
      "/a: /zh/about is no route",
    ]);
    expect(links).toBe(7);
  });

  it("no Han character on any route of the sample, in the layout, sits outside an element with lang=\"zh-Hant-TW\"", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const pages = await pagesAt(sampleRoutes());
    let marked = 0;
    for (const [route, $] of pages) {
      expect(hanOutsideLang($), route).toEqual([]);
      marked += $("[lang=zh-Hant-TW]").length;
    }
    expect(marked, "some page of the sample holds Chinese in a lang element, so the walk reads something").toBeGreaterThan(0);
    // The walk finds a Han character with the page's own lang, in a text and in an attribute.
    const bare = dom(<main lang="en"><p>樂詞網</p><a aria-label="樂詞網" href="/">x</a><p lang="zh-Hant-TW">樂詞網<span title="樂詞網">y</span></p></main>);
    expect(hanOutsideLang(bare)).toEqual(["樂詞網", "aria-label=樂詞網"]);
  });

  describe("on a copy that holds the states the sample lacks", () => {
    const ID = "bio-2026-0149";

    /** The sample with a disclosed finding, a late edition, a stale Pace and counter, a judged hold rate, and an open and a rejected report. */
    function withStates(): string {
      const dir = copyContent();
      patchJson(dir, `findings/${ID}.json`, (record) => { record.disclosure = true; });
      patchJson(dir, "briefs/2026-10-16.json", (record) => { record.late = true; });
      for (const brief of SAMPLE.briefs) {
        patchJson(dir, `metrics/${brief.date}.json`, (record) => {
          record.status = "stale";
          record.counters[2].status = "stale";
          record.hold = { cases: 23, held: 15, fell: 3, open: 5, too_few: false };
        });
      }
      patchJson(dir, "reports.json", (record) => {
        record.reports.push(
          { id: "R-0003", received: "2026-10-17T09:00:00+08:00", issue_number: 11, finding_id: ID, kind: "fact", evidence_url: null, status: "open", decided_by: null, resolved_on: null, reason: null, correction_id: null },
          { id: "R-0004", received: "2026-10-16T08:00:00+08:00", issue_number: 12, finding_id: "chem-2026-0150", kind: "link", evidence_url: null, status: "rejected", decided_by: "claude", resolved_on: "2026-10-17", reason: { en: "The link works.", zh: null }, correction_id: null },
        );
      });
      setSiteEnv({ dir });
      return dir;
    }

    it("shows each of those states on its page, so that the copy is not the sample again", async () => {
      withStates();
      const edition = await pageAt("/brief/2026-10-16");
      expect(edition("h1 + p").text()).toContain(editionTime(SAMPLE.briefs.find((b) => b.date === "2026-10-16")!.published_at, true).en);
      expect((await pageAt("/brief/2026-10-14"))("main").text()).toContain(DISCLOSURE.en);
      const finding = await pageAt(`/findings/${ID}`);
      expect(finding("main").text()).toContain(DISCLOSURE.en);
      const about = await pageAt("/about");
      expect(about("#reports li#R-0003").length + about("#reports li#R-0004").length).toBe(2);
      const trends = await pageAt("/trends");
      expect(trends("main").text()).toContain(pageText("counters.stale", "en"));
      // The hold rate is judged in the copy (23 cases): its section does not say too few. The check speed table has its own too-few cell, so the page as a whole does.
      expect(trends("#hold-section")).toHaveLength(1);
      expect(trends("#hold-section").text()).not.toContain(pageText("charts.tooFew", "en"));
    });

    it("renders every route in the layout with the frame of every page, and no link broken and no Han outside its lang", async () => {
      const dir = withStates();
      const content = loadContent(dir, quiet);
      const routes = routesOf(content);
      expect(routes.length).toBe(sampleRoutes().length);
      const pages = await pagesAt(routes);
      for (const [route, $] of pages) {
        expectFrame($, route);
        expect(hanOutsideLang($), route).toEqual([]);
      }
      const { broken, links } = brokenLinks(pages, builtRoutes(routes));
      expect(broken).toEqual([]);
      expect(links).toBeGreaterThan(500);
    });
  });
});

/** An element of a cheerio page (what `.toArray()` of a selection gives). */
type Element = ReturnType<CheerioAPI>[number] extends infer T ? Extract<T, { tagName: string }> : never;

describe("Link lines (SPEC §7 Accessibility: an inline link's line is at least 24 px)", () => {
  // A link's line box is at least its block container's strut, so the check reads the nearest block (or the link itself when it is a
  // block): its font size and line height from the first class that sets them (text-[Npx], a named size such as text-sm, leading-[X],
  // leading-N, .prose-serif, .kicker), else the body's (`leading-N` is N x 4 px; a named size brings its own unitless leading, as
  // Tailwind's theme gives it, and a unitless leading is inherited as a ratio). A size or leading in a unit it cannot read (rem, em, %, vw,
  // or a calc(), clamp(), min(), max() or var() value, or a `length:` hint) throws, naming the element (SPEC §0.4 row 492); a colour such
  // as `text-[color:var(--x)]` is not a size and is left alone. It reads every ancestor up to the root, even one that a nearer element
  // overrides, so it can refuse more than it needs to. Mobile only: md: and sm: variants are ignored. A link with its own 44 px box
  // (`.tap`, min-h-*), the tab rows, summaries and the chart svgs are outside it. Cyber's page-wide test of the same rule is the pattern.
  const css = read("app/globals.css");
  const cssBlock = (selector: string): string => new RegExp(`\\n {2}${selector} \\{([^}]*)\\}`).exec(css)![1]!;
  const BODY = { size: Number(/font-size:\s*(\d+)px/.exec(cssBlock("body"))![1]), leading: Number(/line-height:\s*([\d.]+)/.exec(cssBlock("body"))![1]) };
  const KICKER_SIZE = Number(/font-size:\s*(\d+)px/.exec(cssBlock("\\.kicker"))![1]);
  const PROSE = { size: Number(/font-size:\s*(\d+)px/.exec(cssBlock("\\.prose-serif"))![1]), leading: /line-height:\s*([\d.]+)/.exec(cssBlock("\\.prose-serif"))![1]! };
  /** Tailwind's named text sizes (`text-sm`...) as its theme gives them: the size in px and the unitless line height. */
  const NAMED: Record<string, { size: number; ratio: number }> = {};
  for (const m of read("node_modules/tailwindcss/theme.css").matchAll(/--text-([a-z0-9]+): ([\d.]+)rem;\s*--text-\1--line-height: ([^;]+);/g)) {
    const calc = /^calc\(([\d.]+) \/ ([\d.]+)\)$/.exec(m[3]!);
    NAMED[m[1]!] = { size: Number(m[2]) * 16, ratio: calc ? Number(calc[1]) / Number(calc[2]) : Number(m[3]) };
  }
  /** Tailwind's named leadings (`leading-snug`...) as unitless ratios: the theme's five, and `leading-none`, which the theme does not list (it is 1). */
  const LEADINGS: Record<string, string> = { none: "1" };
  for (const m of read("node_modules/tailwindcss/theme.css").matchAll(/--leading-([a-z]+): ([\d.]+);/g)) LEADINGS[m[1]!] = m[2]!;
  const BLOCK_TAGS = new Set([
    "p", "li", "dd", "dt", "div", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "figcaption", "section", "article", "aside",
    "header", "footer", "main", "ol", "ul", "dl", "details", "form", "body",
  ]);
  const BLOCK_CLASSES = /^(block|flex|grid|inline-block|inline-flex)$/;
  const OWN_BOX = /^(tap|min-h-(10|11|12|\[(2[4-9]|[3-9]\d)px\]))$/;

  /** The line of the block that holds link `a` in px, with the block's tag and classes; null for a link the rule leaves out. */
  function linkLine($: CheerioAPI, a: Element): { px: number; block: string } | null {
    const chain = [a, ...$(a).parents().toArray()];
    const classes = (el: (typeof chain)[number]) => ($(el).attr("class") ?? "").split(/\s+/).filter(Boolean);
    if (chain.some((el) => ["nav", "summary", "svg"].includes(el.tagName) || classes(el).some((c) => OWN_BOX.test(c) || c === "sr-only"))) return null;
    const at = chain.findIndex((el) => BLOCK_TAGS.has(el.tagName) || classes(el).some((c) => BLOCK_CLASSES.test(c)));
    // A size or a leading in a unit this helper cannot read (rem, em, %, vw, calc(), clamp(), min(), max(), a variable, a `length:` hint) would
    // be dropped without a word, and the line judged by the body's text instead. It stops the test and names the element: write the size in px
    // and the leading in px or as a number.
    const unreadable = (el: (typeof chain)[number], what: string): never => {
      throw new Error(`linkLine cannot read ${what} on <${el.tagName} class="${$(el).attr("class") ?? ""}" style="${$(el).attr("style") ?? ""}">: write the size in px and the leading in px or as a unitless number`);
    };
    let size: number | null = null;
    let leading: string | null = null;
    for (const el of chain.slice(at)) {
      // On one element a utility beats a named size, which beats the component classes.
      let ownSize: number | null = null;
      let ownLeading: string | null = null;
      let named: { size: number; ratio: number } | null = null;
      let component: { size: number; leading: string | null } | null = null;
      for (const c of classes(el)) {
        if (/^text-(?:\[(?:[\d.]|(?:calc|clamp|min|max|var)\(|length:)|\(length:)/.test(c) && !/^text-\[\d+(?:\.\d+)?px\]$/.test(c)) unreadable(el, c);
        if (/^leading-[[(]/.test(c) && !/^leading-\[[\d.]+(px)?\]$/.test(c)) unreadable(el, c);
        if (/^text-([a-z0-9]+)\/./.test(c) && Object.hasOwn(NAMED, /^text-([a-z0-9]+)\//.exec(c)![1]!)) unreadable(el, c); // text-sm/6 sets a size and a leading together
        if (/^text-\[\d+(?:\.\d+)?px\]$/.test(c)) ownSize = Number(c.slice(6, -3));
        if (/^leading-\[[\d.]+(px)?\]$/.test(c)) ownLeading = c.slice(9, -1);
        if (/^leading-\d+$/.test(c)) ownLeading = `${Number(c.slice(8)) * 4}px`; // Tailwind's spacing scale: leading-6 is 24px
        if (c.startsWith("leading-") && Object.hasOwn(LEADINGS, c.slice(8))) ownLeading = LEADINGS[c.slice(8)]!;
        const name = /^text-([a-z0-9]+)$/.exec(c)?.[1];
        if (name !== undefined && Object.hasOwn(NAMED, name)) named = NAMED[name]!;
        if (c === "prose-serif") component = { size: PROSE.size, leading: PROSE.leading };
        if (c === "kicker") component = { size: KICKER_SIZE, leading: null };
      }
      // An inline style beats every class on its element.
      const style = $(el).attr("style") ?? "";
      for (const [, property, value] of style.matchAll(/(?:^|;)\s*(font-size|line-height)\s*:\s*([^;]*)/g)) {
        if (!(property === "font-size" ? /^[\d.]+px$/ : /^[\d.]+(?:px)?$/).test(value!.trim())) unreadable(el, `${property}: ${value!.trim()}`);
      }
      const styleSize = /(?:^|;)\s*font-size:\s*([\d.]+)px/.exec(style)?.[1];
      const styleLeading = /(?:^|;)\s*line-height:\s*([\d.]+)(px)?\s*(?:;|$)/.exec(style);
      if (styleSize !== undefined) ownSize = Number(styleSize);
      if (styleLeading !== null) ownLeading = `${styleLeading[1]}${styleLeading[2] ?? ""}`;
      size ??= ownSize ?? named?.size ?? component?.size ?? null;
      leading ??= ownLeading ?? (named === null ? null : String(named.ratio)) ?? component?.leading ?? null;
    }
    const fontPx = size ?? BODY.size;
    const px = leading === null ? fontPx * BODY.leading : leading.endsWith("px") ? Number(leading.slice(0, -2)) : Number(leading) * fontPx;
    return { px, block: `<${chain[at]!.tagName} class="${$(chain[at]).attr("class") ?? ""}">` };
  }

  it("every line that holds a link in the sample's pages is at least 24 px tall at 375 px: the block's own size and leading, body text at 15 px x 1.6", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(BODY.size * BODY.leading).toBeGreaterThanOrEqual(24);
    let checked = 0;
    const short: string[] = [];
    for (const route of sampleRoutes()) {
      const $ = await pageAt(route);
      for (const a of $("main a[href], footer a[href]").toArray()) {
        const line = linkLine($, a);
        if (line === null) continue;
        checked += 1;
        if (line.px < 24) short.push(`${line.px.toFixed(2)}px ${line.block} ${$(a).text().slice(0, 40)}`);
      }
    }
    expect(checked).toBeGreaterThan(150);
    expect([...new Set(short)]).toEqual([]);
  });

  it("reads Tailwind's named sizes from its theme: text-sm is 14 px on a 20 px line, and a leading on the block or a nearer one wins", () => {
    expect(NAMED.sm!.size).toBe(14);
    expect(NAMED.sm!.size * NAMED.sm!.ratio).toBeCloseTo(20, 5);
    expect(NAMED.base!.size * NAMED.base!.ratio).toBeCloseTo(24, 5);
    const px = (markup: string): number | null => {
      const $ = cheerioLoad(`<body>${markup}</body>`);
      return linkLine($, $("a")[0]!)?.px ?? null;
    };
    expect(px('<div class="text-sm"><p><a href="/x">x</a></p></div>')).toBeCloseTo(20, 5);
    expect(px('<div class="text-sm leading-[24px]"><p><a href="/x">x</a></p></div>')).toBe(24);
    expect(px('<div class="leading-[24px] text-sm"><p><a href="/x">x</a></p></div>')).toBe(24);
    expect(px('<div class="text-sm"><p class="leading-6"><a href="/x">x</a></p></div>')).toBe(24);
    expect(px('<div class="text-[14px] leading-[24px]"><p><a href="/x">x</a></p></div>')).toBe(24);
    expect(px('<div class="text-sm"><p class="text-[15px]"><a href="/x">x</a></p></div>')).toBeCloseTo(15 * NAMED.sm!.ratio, 5);
    expect(px('<p><a href="/x">x</a></p>')).toBeCloseTo(BODY.size * BODY.leading, 5);
    expect(px('<p class="text-fg"><a href="/x">x</a></p>')).toBeCloseTo(BODY.size * BODY.leading, 5); // a colour is not a size
  });

  it("reads Tailwind's named leadings and an inline style, so a short line cannot hide behind either", () => {
    expect(Object.keys(LEADINGS).sort()).toEqual(["loose", "none", "normal", "relaxed", "snug", "tight"]);
    const px = (markup: string): number | null => {
      const $ = cheerioLoad(`<body>${markup}</body>`);
      return linkLine($, $("a")[0]!)?.px ?? null;
    };
    expect(px('<p class="text-[15px] leading-none"><a href="/x">x</a></p>')).toBe(15);
    expect(px('<p class="text-[15px] leading-tight"><a href="/x">x</a></p>')).toBeCloseTo(15 * 1.25, 5);
    expect(px('<p class="text-[15px] leading-snug"><a href="/x">x</a></p>')).toBeCloseTo(15 * 1.375, 5);
    expect(px('<p class="text-[15px] leading-normal"><a href="/x">x</a></p>')).toBeCloseTo(15 * 1.5, 5);
    expect(px('<p class="text-[15px] leading-relaxed"><a href="/x">x</a></p>')).toBeCloseTo(15 * 1.625, 5);
    expect(px('<p class="text-[20px] leading-loose"><a href="/x">x</a></p>')).toBe(40);
    // A leading on a nearer element wins over a named one further out, and a numeric leading is still read as before.
    expect(px('<div class="leading-loose"><p class="text-[15px] leading-none"><a href="/x">x</a></p></div>')).toBe(15);
    expect(px('<p class="text-[15px] leading-6"><a href="/x">x</a></p>')).toBe(24);
    // An inline style beats the element's classes, and a style that sets neither changes nothing.
    expect(px('<p class="text-[15px]" style="line-height:16px"><a href="/x">x</a></p>')).toBe(16);
    expect(px('<p class="text-[15px] leading-[24px]" style="line-height: 20.6px;"><a href="/x">x</a></p>')).toBeCloseTo(20.6, 5);
    expect(px('<p class="leading-[24px]" style="font-size:10px;line-height:1.5"><a href="/x">x</a></p>')).toBeCloseTo(15, 5);
    expect(px('<p class="text-[15px] leading-[24px]" style="color:red"><a href="/x">x</a></p>')).toBe(24);
  });

  it("fails closed on a size or a leading in a unit it cannot read, and names the element, instead of judging the line by the body's text", () => {
    const px = (markup: string): number | null => {
      const $ = cheerioLoad(`<body>${markup}</body>`);
      return linkLine($, $("a")[0]!)?.px ?? null;
    };
    const a = '<a href="/x">x</a>';
    for (const [markup, named] of [
      [`<p class="text-[1.2rem]">${a}</p>`, 'class="text-[1.2rem]"'],
      [`<p class="text-[0.9em]">${a}</p>`, "text-[0.9em]"],
      [`<p class="text-[2vw] leading-[24px]">${a}</p>`, "text-[2vw]"],
      [`<p class="text-[calc(1rem+2px)]">${a}</p>`, "text-[calc(1rem+2px)]"],
      [`<p class="text-[clamp(1rem,2vw,2rem)] leading-[24px]">${a}</p>`, "text-[clamp(1rem,2vw,2rem)]"],
      [`<p class="text-[var(--s)]">${a}</p>`, "text-[var(--s)]"],
      [`<p class="text-[length:var(--s)]">${a}</p>`, "text-[length:var(--s)]"],
      [`<p class="text-(length:--s)">${a}</p>`, "text-(length:--s)"],
      [`<p class="text-[15px] leading-[1.5rem]">${a}</p>`, "leading-[1.5rem]"],
      [`<p class="text-[15px] leading-[150%]">${a}</p>`, "leading-[150%]"],
      [`<p class="text-[15px] leading-[calc(1rem+4px)]">${a}</p>`, "leading-[calc(1rem+4px)]"],
      [`<p class="text-[15px] leading-(--tall)">${a}</p>`, "leading-(--tall)"],
      [`<p class="text-sm/6">${a}</p>`, "text-sm/6"],
      [`<p style="font-size:1rem">${a}</p>`, "font-size: 1rem"],
      [`<p style="line-height: 1.5rem;">${a}</p>`, "line-height: 1.5rem"],
      [`<p style="line-height:120%">${a}</p>`, "line-height: 120%"],
      [`<div class="leading-[1.5em]"><p>${a}</p></div>`, "leading-[1.5em]"], // an ancestor whose leading the link inherits
    ] as const) {
      expect(() => px(markup), markup).toThrow(named);
      expect(() => px(markup), markup).toThrow(/linkLine cannot read .* on <(?:p|div) class=/);
    }
    // What it reads is unchanged: px, a unitless number, a decimal px size, and a unit on an element that is not the link's block or an ancestor.
    expect(px(`<p class="text-[15.5px] leading-none">${a}</p>`)).toBe(15.5);
    expect(px(`<p class="text-[color:var(--c)]">${a}</p>`)).toBeCloseTo(BODY.size * BODY.leading, 5); // a colour is not a size
    expect(px(`<p class="text-[15px]" style="line-height:1.4">${a}</p>`)).toBeCloseTo(21, 5);
    expect(px(`<div><p class="text-[1.2rem]">x</p><p class="text-[15px] leading-[24px]">${a}</p></div>`)).toBe(24); // a sibling's unit is not the link's business
    expect(px(`<p class="text-[15px] leading-[24px] md:text-[1.2rem] md:leading-[1.5rem]">${a}</p>`)).toBe(24); // a variant is for wider screens
  });

  it("holds for a link in Markdown's paragraph, list item, nested list and table cell (STYLE.md has no link today; a section that gains one must not fall short)", () => {
    const link = (text: string): Inline => ({ kind: "link", text, href: "/glossary#plasma" });
    const blocks: Block[] = [
      { kind: "paragraph", content: [{ kind: "text", text: "See " }, link("the glossary"), { kind: "text", text: "." }] },
      { kind: "list", ordered: false, items: [
        { content: [link("first")], children: { kind: "list", ordered: true, items: [{ content: [link("nested")], children: null }] } },
        { content: [{ kind: "bold", text: "bold " }, link("second")], children: null },
      ] },
      { kind: "table", head: [[link("head")], [{ kind: "text", text: "B" }]], rows: [[[link("cell")], [{ kind: "text", text: "2" }]]] },
    ];
    const $ = dom(<Markdown blocks={blocks} />);
    const anchors = $("a[href]").toArray();
    expect(anchors).toHaveLength(6);
    for (const a of anchors) {
      const line = linkLine($, a);
      expect(line, $(a).text()).not.toBeNull();
      expect(line!.px, `${$(a).text()} in ${line!.block}`).toBeGreaterThanOrEqual(24);
    }
  });
});
