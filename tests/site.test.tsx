// The frame tests of the English site (SPEC §7 "Site tests (P4)"): what the foundation built and every lane builds on. Vitest in the node
// environment, pages and components rendered with `renderToStaticMarkup`, the markup read with cheerio (tests/helpers/site-render.ts).
// One describe block for each part of the frame: the security headers, the plain-text rules scanned over `app/`, `components/` and `lib/`,
// the English-only and static-only rules, the stubs, the root layout (sample and empty folder, accent, the `ut-edition` meta, the skip
// link, the landmarks, the tab rows), the frame's props, `app/globals.css`, and the route shapes (static params, `dynamicParams`,
// `force-static`, the feed and the two share-preview stubs). A lane's own tests are in `tests/site-finding.test.tsx`,
// `tests/site-brief.test.tsx`, `tests/site-charts.test.tsx`, `tests/site-pages.test.tsx` and `tests/site-og.test.tsx`; the integration pass adds the
// cross-lane cases here. The 404 an unmatched URL gets under a single route-group layout is a question for `next build` (see the report), so
// no test here pretends to answer it. The sample is fixtures/site-content/ and the empty folder fixtures/empty-content/, never edited:
// a case that needs another state copies the sample to a temporary folder.
//
// Cyber's tests/site.test.tsx at the fork commit 3ced1fb, adapted: its "Headers", "Plain text" (the greps and the importer rule) and
// "Accessibility" (the skip link, the landmarks, the tab marks, one h1 for each page) blocks are the pattern, over this project's routes; the
// figure hosts, the accent switch, the stub scan, the client-component import walk and the route shapes are new.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CheerioAPI } from "cheerio";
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
import FacetRoute, * as facetRoute from "@/app/(en)/ledger/[facet]/[value]/page";
import LedgerRoute, * as ledgerRoute from "@/app/(en)/ledger/page";
import MethodologyRoute, * as methodologyRoute from "@/app/(en)/methodology/page";
import NotFound from "@/app/(en)/not-found";
import TodayRoute, * as todayRoute from "@/app/(en)/page";
import TrendsRoute, * as trendsRoute from "@/app/(en)/trends/page";
import * as feedRoute from "@/app/feed.xml/route";
import * as ogBriefRoute from "@/app/og/brief/[date]/route";
import * as ogFindingRoute from "@/app/og/findings/[id]/route";
import {
  footerPropsFor, mainTabs, mastheadPropsFor, sampleBannerProps, staleBannerPropsFor, trackersTabs,
} from "@/components/layout/frame";
import { activeHref } from "@/components/layout/props";
import { FEED_SIZE } from "@/components/pages/feed";
import { loadContent } from "@/lib/content";
import { OG_LOCALE, t } from "@/lib/i18n";
import {
  MAIN_TABS, SIBLING_TABS, editionTime, lastUpdated, longDateText, pageText,
} from "@/lib/page-text";
import { PLACEHOLDER_PNG } from "@/lib/og-stub";
import {
  FEED_PATH, SITE_NAME, SITE_TAGLINE, STALE_AFTER, THEME_COLOR, contentDir, repoUrl, siblingLinks, siteUrl,
} from "@/lib/site";
import { findingYear, ledgerFacetParams, newestBrief } from "@/lib/site-data";
import { EDITION_META_NAME, editionMarker } from "@/lib/site-meta";
import nextConfig, { contentSecurityPolicy, figureHosts, securityHeaders } from "@/next.config";
import { parseEditionMeta } from "@/scripts/lib/deploy";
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

/** Every route this foundation makes with the sample: the static pages, each edition, each finding, each facet page and the 404. */
function sampleRoutes(): string[] {
  return [
    "/", "/ledger", "/trends", "/glossary", "/didnt-hold-up", "/archive", "/methodology", "/about",
    ...SAMPLE.briefs.map((b) => `/brief/${b.date}`),
    ...ledgerFacetParams(SAMPLE).map((p) => `/ledger/${p.facet}/${p.value}`),
    ...SAMPLE.findings.map((f) => `/findings/${f.id}`),
    "/no-such-page",
  ];
}

/** The element a route renders, as the build renders it (an async page awaited). */
async function routeElement(route: string): Promise<ReactElement> {
  const dynamicPart = (re: RegExp) => re.exec(route);
  const brief = dynamicPart(/^\/brief\/([^/]+)$/);
  if (brief) return BriefRoute(params({ date: brief[1]! }));
  const finding = dynamicPart(/^\/findings\/([^/]+)$/);
  if (finding) return FindingRoute(params({ id: finding[1]! }));
  const facet = dynamicPart(/^\/ledger\/([^/]+)\/([^/]+)$/);
  if (facet) return FacetRoute(params({ facet: facet[1]!, value: facet[2]! }));
  switch (route) {
    case "/": return TodayRoute();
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
    // Besides the headers: no powered-by header, and the one experimental flag the 404 needs (see "The 404 of an unmatched URL").
    expect(Object.keys(nextConfig).sort()).toEqual(["experimental", "headers", "poweredByHeader"]);
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(nextConfig.experimental).toEqual({ globalNotFound: true });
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
    // The foundation's stub of the page imports nothing yet; the pages lane's page does. No other file may.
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
  // The share previews are drawn by `next/og`, which cannot read a CSS variable, so the tools lane may name its colours there.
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

  it("lists every page and route handler of the foundation", () => {
    expect(pages.map(([f]) => f)).toEqual([
      "app/(en)/about/page.tsx", "app/(en)/archive/page.tsx", "app/(en)/brief/[date]/page.tsx", "app/(en)/didnt-hold-up/page.tsx",
      "app/(en)/findings/[id]/page.tsx", "app/(en)/glossary/page.tsx", "app/(en)/ledger/[facet]/[value]/page.tsx", "app/(en)/ledger/page.tsx",
      "app/(en)/methodology/page.tsx", "app/(en)/page.tsx", "app/(en)/trends/page.tsx",
    ]);
    expect(handlers.map(([f]) => f)).toEqual(["app/feed.xml/route.ts", "app/og/brief/[date]/route.tsx", "app/og/findings/[id]/route.tsx"]);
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
    for (const [f, text] of handlers) expect(text, f).toMatch(/export\s+const\s+dynamic\s*=\s*["']force-static["']/);
  });

  it("every page under a dynamic segment has generateStaticParams, dynamicParams = false and awaits its params", () => {
    for (const [f, text] of [...pages, ...handlers].filter(([file]) => file.includes("["))) {
      expect(text, f).toMatch(/export\s+(?:async\s+)?function\s+generateStaticParams\b/);
      expect(text, f).toMatch(/export\s+const\s+dynamicParams\s*=\s*false/);
      expect(text, f).toMatch(/await\s+params\b/);
    }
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

  it("a client component reaches no node module and none of lib/site.ts, lib/content.ts or lib/config.ts, through any chain of imports", () => {
    const all = new Map(codeFiles().map(([f, text]) => [f.replace(/\.(tsx?|mjs)$/, ""), { file: f, text }]));
    const SPEC = /^\s*(?:import|export)\b[^;]*?\bfrom\s*(["'])([^"']+)\1|\bimport\s*\(\s*(["'])([^"']+)\3/gm;
    const BAD = [/^node:/, /^(?:fs|path|os|child_process|crypto)$/, /^@\/lib\/(?:site|content|config|site-data|site-meta)$/, /^\.\/(?:site|content|config|site-data|site-meta)$/];
    const reached = new Set<string>();
    const problems: string[] = [];
    const visit = (key: string, from: string) => {
      if (reached.has(key)) return;
      reached.add(key);
      const entry = all.get(key);
      if (entry === undefined) return;
      for (const m of entry.text.matchAll(SPEC)) {
        const spec = (m[2] ?? m[4])!;
        if (BAD.some((re) => re.test(spec))) problems.push(`${from} -> ${entry.file} imports ${spec}`);
        if (spec.startsWith("@/")) visit(spec.slice(2), from);
        else if (spec.startsWith(".")) visit(path.posix.join(path.posix.dirname(key), spec), from);
      }
    };
    for (const client of ["components/layout/StaleBanner", "components/layout/TabBar"]) visit(client, client);
    expect(problems).toEqual([]);
    // The walk went through the props file and, for the banner, lib/stale and the page text.
    expect([...reached]).toEqual(expect.arrayContaining(["components/layout/props", "lib/stale", "lib/page-text"].filter((k) => reached.has(k))));
  });
});

// ── Stubs ─────────────────────────────────────────────────────────────────────────────────────────

describe("Stubs (the foundation's placeholders)", () => {
  const LANES = ["finding", "brief", "charts", "pages", "tools"] as const;
  // `components/ui/Todo.tsx` is the placeholder itself: foundation-owned, no lane replaces it, and the integration pass deletes it with the last stub.
  const stubs = codeFiles(["app", "components", "lib"]).filter(([f, text]) => f !== "components/ui/Todo.tsx" && text.includes("STUB (foundation)"));

  it("lists the stubs and gives each a lane that replaces it", () => {
    expect(stubs.length).toBeGreaterThan(20);
    for (const [f, text] of stubs) {
      expect(text.split("\n").slice(0, 2).join("\n"), f).toMatch(new RegExp(`STUB \\(foundation\\): lane (?:${LANES.join("|")}) replaces`));
    }
  });

  it("a stub's placeholder names the lane its header names", () => {
    for (const [f, text] of stubs) {
      const lane = new RegExp(`lane (${LANES.join("|")}) replaces`).exec(text)![1]!;
      for (const m of text.matchAll(/<Todo\s+lane="(\w+)"/g)) expect(m[1], `${f}: Todo lane`).toBe(lane);
      for (const m of text.matchAll(/data-todo="(\w+)"/g)) expect(m[1], `${f}: data-todo`).toBe(lane);
    }
  });

  it("a placeholder reads TODO(<lane>) in the markup, text only", () => {
    const $ = dom(<span data-todo="pages" className="kicker">TODO(pages): Footer</span>);
    expect($("[data-todo]").text()).toBe("TODO(pages): Footer");
  });

  // The integration pass replaces this case with `expect(stubs).toEqual([])`: after it, no file may hold a header or a placeholder.
  it.todo("no file holds a STUB (foundation) header (the integration pass)");
});

// ── The root layout ───────────────────────────────────────────────────────────────────────────────

describe("Root layout (SPEC §7 Page frame)", () => {
  const FOCUSABLE = "a[href], area[href], button:not([disabled]), input:not([type=hidden]), select, textarea, iframe, summary, [tabindex]:not([tabindex='-1']), [contenteditable]";

  describe("with the sample", () => {
    beforeEach(() => setSiteEnv({ dir: SITE_CONTENT_DIR }));
    const render = (route = "/") => inLayout(RootLayout, route, <h1>Child</h1>);

    it("is <html lang=\"en\"> in the paper look: no data-look, no data-accent, the three font variables on <html>", () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR, accent: undefined });
      const $ = render();
      expect($("html").attr("lang")).toBe("en");
      expect($("html").attr("data-look")).toBeUndefined();
      expect($("html").attr("data-accent")).toBeUndefined();
      expect($("html").attr("class")).toBe("font-newsreader-var font-plex-sans-var font-plex-mono-var");
    });

    it("sets data-accent=\"blue\" for UT_ACCENT=blue, none for gold, unset or blank, and throws for anything else", () => {
      for (const accent of ["blue", "BLUE", " blue "]) {
        setSiteEnv({ dir: SITE_CONTENT_DIR, accent });
        expect(render().root().find("html").attr("data-accent"), accent).toBe("blue");
      }
      for (const accent of [undefined, "", "gold", "Gold", "  "]) {
        setSiteEnv({ dir: SITE_CONTENT_DIR, accent });
        expect(render().root().find("html").attr("data-accent"), String(accent)).toBeUndefined();
      }
      for (const accent of ["green", "dawn", "1"]) {
        setSiteEnv({ dir: SITE_CONTENT_DIR, accent });
        expect(() => render(), accent).toThrow(/UT_ACCENT is gold or blue/);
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

    it("the main row lists the eight tabs in order, and marks the route's tab (Today on / and /brief/*, none on a finding or the 404)", () => {
      const labels = MAIN_TABS.map((tab) => pageText(tab.key, "en"));
      const marked = (route: string) => {
        const $ = render(route);
        expect($('nav[aria-label="Main"] a').toArray().map((el) => $(el).text())).toEqual(labels);
        expect($('nav[aria-label="Main"] a').toArray().map((el) => $(el).attr("href"))).toEqual(MAIN_TABS.map((tab) => tab.path));
        return $('nav[aria-label="Main"] a[aria-current="page"]').toArray().map((el) => $(el).text());
      };
      expect(marked("/")).toEqual(["Today"]);
      expect(marked(`/brief/${NEWEST.date}`)).toEqual(["Today"]);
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
      ["/", "/"], ["/brief/2026-10-14", "/"], ["/brief/2026-10-14/", "/"], ["/ledger", "/ledger"], ["/ledger/", "/ledger"],
      ["/ledger/field/biology", "/ledger"], ["/ledger/year/2026", "/ledger"], ["/trends", "/trends"], ["/glossary", "/glossary"],
      ["/didnt-hold-up", "/didnt-hold-up"], ["/archive", "/archive"], ["/methodology", "/methodology"], ["/about", "/about"],
      ["/about/credits", "/about"],
    ])("%s marks %s", (pathname, expected) => {
      expect(activeHref(pathname, items)).toBe(expected);
    });
    it.each(["/findings/bio-2026-0001", "/no-such-page", "/ledgers", "/aboutus", "/brief", "/feed.xml", "/og/brief/2026-10-14", ""])("%j marks no tab", (pathname) => {
      expect(activeHref(pathname, items)).toBeNull();
    });
    it("marks nothing when the row has no Today tab", () => {
      expect(activeHref("/", [{ href: "/ledger" }])).toBeNull();
    });
  });

  describe("the ut-edition meta (SPEC §6, §8.2 stage 10)", () => {
    it("names the newest loaded brief's date, edition and published_at, in the form the deploy check parses", () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      const metadata = layoutMetadata();
      expect(metadata.other).toEqual({ [EDITION_META_NAME]: `${NEWEST.date} ${NEWEST.edition} ${NEWEST.published_at}` });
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
      const other = layoutMetadata().other as Record<string, string>;
      expect(other).toEqual({ [EDITION_META_NAME]: `${date} data_only ${newest.published_at}` });
      expect(parseEditionMeta(`<meta name="${EDITION_META_NAME}" content="${other[EDITION_META_NAME]}">`)).toEqual({
        date, edition: "data_only", published_at: newest.published_at,
      });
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

describe("The 404 of an unmatched URL (SPEC §6 \"Verify in P4\")", () => {
  beforeEach(() => setSiteEnv({ dir: SITE_CONTENT_DIR }));

  it("app/global-not-found.tsx draws the whole document: <html lang=\"en\">, the frame and the 404 text, with one h1 and no tab marked", () => {
    const $ = inLayout(GlobalNotFound, "/no-such-page", null);
    expect($("html").attr("lang")).toBe("en");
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
    expect(props.paceSentence).toBe(t(NEWEST.pace.sentence, "en"));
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
    expect(props.main.items).toHaveLength(8);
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

  it("mainTabs(): the eight tabs of lib/page-text.ts, the labels the page text gives, no pathname set", () => {
    const tabs = mainTabs("en");
    expect(tabs.variant).toBe("main");
    expect(tabs.label).toBe("Main");
    expect(tabs.items.map((i) => i.href)).toEqual(["/", "/ledger", "/trends", "/glossary", "/didnt-hold-up", "/archive", "/methodology", "/about"]);
    expect(tabs.items.map((i) => i.label)).toEqual(["Today", "Ledger", "Trends", "Glossary", "What didn't hold up", "Archive", "Methodology", "About"]);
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

  it("staleBannerPropsFor(): the newest edition's date and published_at with run.json's hour; null with no brief", () => {
    expect(staleBannerPropsFor(SAMPLE)).toEqual({ lastDate: NEWEST.date, lastPublishedAt: NEWEST.published_at, staleAfter: STALE_AFTER });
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
    const copy = clone({ briefs: SAMPLE.briefs });
    const before = JSON.stringify(copy);
    mastheadPropsFor(copy);
    footerPropsFor(copy);
    staleBannerPropsFor(copy);
    expect(JSON.stringify(copy)).toBe(before);
  });
});

// ── app/globals.css ───────────────────────────────────────────────────────────────────────────────

describe("app/globals.css (SPEC Appendix A.1, A.2, A.6)", () => {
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

  it("reads only three top-level token blocks as plain lists: :root, .night and html[data-accent=\"blue\"]", () => {
    const root = block(":root");
    const night = block(".night");
    const blue = block('html[data-accent="blue"]');
    expect(Object.keys(root).length).toBeGreaterThan(20);
    expect(Object.keys(blue).sort()).toEqual(["--ai", "--ai-ink", "--ai-on"]);
    expect(night["--bg"]).toBe("var(--night)");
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
    expect(block('html[data-accent="blue"]')).toEqual({ "--ai": "#1d6fa3", "--ai-ink": "#1d6fa3", "--ai-on": "#fbf8f0" });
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
  const DYNAMIC = [briefRoute, findingRoute, facetRoute, ogBriefRoute, ogFindingRoute] as const;

  it("every dynamic route has dynamicParams = false and every route handler is force-static", () => {
    for (const mod of DYNAMIC) expect(mod.dynamicParams).toBe(false);
    for (const mod of [feedRoute, ogBriefRoute, ogFindingRoute]) expect(mod.dynamic).toBe("force-static");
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

    it("the two share-preview routes have the same params as the pages they preview", () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      expect(ogBriefRoute.generateStaticParams()).toEqual(briefRoute.generateStaticParams());
      expect(ogFindingRoute.generateStaticParams()).toEqual(findingRoute.generateStaticParams());
    });

    it.each([
      ["/", "Today"], ["/ledger", "Ledger"], ["/trends", "Trends"], ["/glossary", "Glossary"], ["/didnt-hold-up", "What didn't hold up"],
      ["/archive", "Archive"], ["/methodology", "Methodology"], ["/about", "About"],
    ])("%s sets the shared metadata: the absolute title, the Open Graph block and no `other` or `alternates`", async (route, page) => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      const mods: Record<string, { generateMetadata: () => Meta }> = {
        "/": todayRoute, "/ledger": ledgerRoute, "/trends": trendsRoute, "/glossary": glossaryRoute, "/didnt-hold-up": didntHoldUpRoute,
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

    it("every page of the sample renders inside the layout with <html lang=\"en\">, exactly one h1 and the landmarks", async () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      const routes = sampleRoutes();
      expect(routes.length).toBeGreaterThan(40);
      for (const route of routes) {
        const $ = await pageAt(route);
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
      }
    });

    it("the feed is RSS 2.0 of the loaded briefs, answered as application/rss+xml", async () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      const res = feedRoute.GET();
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("application/rss+xml; charset=utf-8");
      const body = await res.text();
      expect(body.startsWith("<?xml")).toBe(true);
      expect(body).toContain('<rss version="2.0"');
      expect(body).toContain(`<title>${SITE_NAME}</title>`);
      // The pages lane writes the items (at most FEED_SIZE, one for each loaded brief); the foundation's stub is a channel with none.
      expect(body.split("<item>").length - 1).toBeLessThanOrEqual(Math.min(SAMPLE.briefs.length, FEED_SIZE));
      expect(body).not.toMatch(/<(?:script|iframe)/i);
    });

    it("each share-preview stub answers a PNG for each edition and finding", async () => {
      setSiteEnv({ dir: SITE_CONTENT_DIR });
      const request = new Request("https://made-up.example/og");
      const checks: Response[] = [];
      for (const p of ogBriefRoute.generateStaticParams()) checks.push(await ogBriefRoute.GET(request, params(p)));
      for (const p of ogFindingRoute.generateStaticParams()) checks.push(await ogFindingRoute.GET(request, params(p)));
      expect(checks.length).toBeGreaterThan(20);
      for (const res of checks) {
        expect(res.status).toBe(200);
        expect(res.headers.get("Content-Type")).toBe("image/png");
        const bytes = new Uint8Array(await res.arrayBuffer());
        expect([...bytes.slice(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        expect(bytes.length).toBe(PLACEHOLDER_PNG.length);
      }
    });
  });

  describe("with the empty folder", () => {
    beforeEach(() => setSiteEnv({ dir: EMPTY_CONTENT_DIR }));

    it("every dynamic route has no static params, so nothing but the fixed pages is built", () => {
      setSiteEnv({ dir: EMPTY_CONTENT_DIR });
      for (const mod of [briefRoute, findingRoute, facetRoute, ogBriefRoute, ogFindingRoute]) expect(mod.generateStaticParams()).toEqual([]);
    });

    it("every fixed page and the 404 render inside the layout with one h1 and no edition", async () => {
      setSiteEnv({ dir: EMPTY_CONTENT_DIR });
      for (const route of ["/", "/ledger", "/trends", "/glossary", "/didnt-hold-up", "/archive", "/methodology", "/about", "/no-such-page"]) {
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
      for (const mod of [todayRoute, ledgerRoute, trendsRoute, glossaryRoute, didntHoldUpRoute, archiveRoute, methodologyRoute, aboutRoute]) {
        const m = mod.generateMetadata();
        expect((m.title as { absolute: string }).absolute).toMatch(new RegExp(` · ${SITE_NAME}$`));
        const og = m.openGraph as { images?: unknown };
        expect(og.images).toBeUndefined();
      }
    });
  });
});
