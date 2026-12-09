// lib/site.ts (SPEC §6 "Content loading", §9.7): the site's name and tagline and its address from config/run.json, the content folder
// from `UT_CONTENT_DIR` or run.json, and `isSampleData()`, which says whether a folder is one of the samples under `fixtures/`. The
// variable is set and restored around each case, run.json is replaced by a module mock where a case needs another address, and
// `isSampleData()` is given a root so that no case depends on where the tests run.
//
// Cyber's tests/site.test.tsx at the fork commit 3ced1fb, adapted: its cases for `siteUrl()`, `contentDir()` and `isSampleData()`
// are the pattern, with this project's variable and its tagline in both languages. The cases for the settings the pages read, the
// repository and sibling links and the address builders of SPEC §6 "Link formats" are new (P4).

import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FEED_PATH, SIBLING_IDS, SITE_NAME, SITE_TAGLINE, STALE_AFTER, THEME_COLOR, absoluteUrl, briefSourceAnchor, contentDir, editionPath,
  editionUrl, findingAnchor, findingPath, findingUrl, glossaryPath, isSampleData, issueFormUrl, issuePath, issueUrl, learnPath, learnSourceAnchor, learnUrl, ledgerFacetPath, ogPath, repoFileUrl, repoUrl, siblingLinks,
  siteUrl, sourceAnchor,
} from "@/lib/site";
import * as siteModule from "@/lib/site";

const RUN = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "config", "run.json"), "utf8")) as {
  site: { name: string; tagline: { en: string; zh: string }; url: string };
  paths: { content_dir: string };
};

const VARIABLE = "UT_CONTENT_DIR";
let saved: string | undefined;
beforeEach(() => {
  saved = process.env[VARIABLE];
  delete process.env[VARIABLE];
});
afterEach(() => {
  if (saved === undefined) delete process.env[VARIABLE];
  else process.env[VARIABLE] = saved;
  vi.restoreAllMocks();
  vi.doUnmock("@/config/run.json");
  vi.resetModules();
});

/** lib/site.ts loaded again over a run.json whose site block and content folder are the ones given. */
async function siteOver(site: Partial<(typeof RUN)["site"]>, contentFolder = RUN.paths.content_dir): Promise<typeof import("@/lib/site")> {
  vi.resetModules();
  vi.doMock("@/config/run.json", () => ({ default: { ...RUN, site: { ...RUN.site, ...site }, paths: { ...RUN.paths, content_dir: contentFolder } } }));
  return import("@/lib/site");
}

describe("SITE_NAME and SITE_TAGLINE", () => {
  it("are run.json's name and its tagline in both languages", () => {
    expect(SITE_NAME).toBe(RUN.site.name);
    expect(SITE_NAME).toBe("Unveiling Tracker");
    expect(SITE_TAGLINE).toEqual(RUN.site.tagline);
    expect(Object.keys(SITE_TAGLINE).sort()).toEqual(["en", "zh"]);
    expect(SITE_TAGLINE.en).toBe("What AI is helping us discover, explained");
    expect(SITE_TAGLINE.zh.length).toBeGreaterThan(0);
  });

  it("follow run.json, not a value written into the module", async () => {
    const site = await siteOver({ name: "A made-up name", tagline: { en: "A made-up tagline.", zh: "A made-up Chinese tagline." } });
    expect(site.SITE_NAME).toBe("A made-up name");
    expect(site.SITE_TAGLINE).toEqual({ en: "A made-up tagline.", zh: "A made-up Chinese tagline." });
  });
});

describe("siteUrl()", () => {
  it("is run.json's address, which has no trailing slash", () => {
    expect(siteUrl()).toBe(RUN.site.url);
    expect(siteUrl()).toBe("https://unveilingtracker.vercel.app");
  });

  it("removes every trailing slash and nothing else", async () => {
    for (const [written, expected] of [
      ["https://made-up.example", "https://made-up.example"],
      ["https://made-up.example/", "https://made-up.example"],
      ["https://made-up.example///", "https://made-up.example"],
      ["https://made-up.example/a/b/", "https://made-up.example/a/b"],
      ["https://made-up.example/a//b/", "https://made-up.example/a//b"],
      ["http://made-up.example:8080/", "http://made-up.example:8080"],
    ] as const) {
      const site = await siteOver({ url: written });
      expect(site.siteUrl(), written).toBe(expected);
    }
  });

  it("is not moved by any variable", () => {
    const names = ["UT_SITE_URL", "SITE_URL", "NEXT_PUBLIC_SITE_URL", "VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL", VARIABLE];
    const before = Object.fromEntries(names.map((n) => [n, process.env[n]]));
    try {
      for (const n of names) process.env[n] = "https://other.example";
      expect(siteUrl()).toBe("https://unveilingtracker.vercel.app");
    } finally {
      for (const n of names) {
        if (before[n] === undefined) delete process.env[n];
        else process.env[n] = before[n];
      }
    }
  });
});

describe("contentDir()", () => {
  it("is run.json's folder when the variable is not set", () => {
    expect(contentDir()).toBe(RUN.paths.content_dir);
    expect(contentDir()).toBe("content");
  });

  it("is the variable's value, as written, when it is set", () => {
    for (const value of ["fixtures/site-content", "logs/dry-run/tree", "/tmp/made-up/content", "../elsewhere", "./content/", "a b"]) {
      process.env[VARIABLE] = value;
      expect(contentDir(), value).toBe(value);
    }
  });

  it("is run.json's folder when the variable is empty", () => {
    process.env[VARIABLE] = "";
    expect(contentDir()).toBe("content");
  });

  it("reads the variable at each call, not once", () => {
    expect(contentDir()).toBe("content");
    process.env[VARIABLE] = "fixtures/empty-content";
    expect(contentDir()).toBe("fixtures/empty-content");
    delete process.env[VARIABLE];
    expect(contentDir()).toBe("content");
  });

  it("follows run.json's paths.content_dir, not a value written into the module", async () => {
    const site = await siteOver({}, "made-up-content");
    expect(site.contentDir()).toBe("made-up-content");
    process.env[VARIABLE] = "set-by-the-variable";
    expect(site.contentDir()).toBe("set-by-the-variable");
  });

  it("ignores variables it does not name", () => {
    const before = process.env.CONTENT_DIR;
    process.env.CONTENT_DIR = "fixtures/site-content";
    try {
      expect(contentDir()).toBe("content");
    } finally {
      if (before === undefined) delete process.env.CONTENT_DIR;
      else process.env.CONTENT_DIR = before;
    }
  });
});

describe("isSampleData()", () => {
  const root = path.resolve("/made-up/repo");
  const SAMPLES = ["fixtures/site-content", "fixtures/empty-content", "fixtures/site-content/", "./fixtures/site-content", "fixtures/a/b", "fixtures/a/../b", "fixtures/..odd", "fixtures/...", "fixtures/.hidden"];
  const NOT_SAMPLES = [
    "fixtures", "fixtures/", "./fixtures", "content", "logs/dry-run/tree", "fixtures-other", "fixtures-other/site-content", "fixturesX",
    "fixtures/..", "fixtures/../content", "../fixtures/site-content", "../../fixtures/x", "", ".", "site-content", "src/fixtures/site-content",
  ];

  it.each(SAMPLES)("is true for %s, a folder under fixtures/", (dir) => {
    expect(isSampleData(dir, root)).toBe(true);
  });

  it.each(NOT_SAMPLES)("is false for %j, which is fixtures/ itself or outside it", (dir) => {
    expect(isSampleData(dir, root)).toBe(false);
  });

  it("reads an absolute folder against the root: true inside fixtures/, false anywhere else", () => {
    expect(isSampleData(path.join(root, "fixtures", "site-content"), root)).toBe(true);
    expect(isSampleData(path.join(root, "fixtures"), root)).toBe(false);
    expect(isSampleData(path.join(root, "content"), root)).toBe(false);
    expect(isSampleData("/tmp/ut-copy-1/fixtures/site-content", root)).toBe(false);
    expect(isSampleData("/tmp/ut-copy-1/content", root)).toBe(false);
    expect(isSampleData("/fixtures/site-content", root)).toBe(false);
    expect(isSampleData(path.resolve("/made-up/fixtures/site-content"), root)).toBe(false);
  });

  it("reads a relative folder against the root it is given", () => {
    expect(isSampleData("fixtures/site-content", path.resolve("/another/repo"))).toBe(true);
    expect(isSampleData("fixtures/site-content", path.resolve("/another/repo/"))).toBe(true);
    expect(isSampleData("content", path.resolve("/another/repo"))).toBe(false);
    expect(isSampleData(path.resolve("/another/repo/fixtures/site-content"), root)).toBe(false);
  });

  it("takes the folder from contentDir() and the root from the working folder when they are not given", () => {
    vi.spyOn(process, "cwd").mockReturnValue(root);
    expect(isSampleData()).toBe(false);
    process.env[VARIABLE] = "fixtures/site-content";
    expect(isSampleData()).toBe(true);
    process.env[VARIABLE] = "fixtures";
    expect(isSampleData()).toBe(false);
    process.env[VARIABLE] = path.join(root, "fixtures", "empty-content");
    expect(isSampleData()).toBe(true);
    vi.spyOn(process, "cwd").mockReturnValue(path.resolve("/somewhere/else"));
    expect(isSampleData()).toBe(false);
    process.env[VARIABLE] = "fixtures/empty-content";
    expect(isSampleData()).toBe(true);
    expect(isSampleData("fixtures/empty-content")).toBe(true);
    expect(isSampleData("content")).toBe(false);
  });
});

// ── The accent (SPEC Appendix A.1, A.2) ───────────────────────────────────────────────────────────

describe("the accent", () => {
  it("THEME_COLOR is the paper's --bg", () => {
    expect(THEME_COLOR).toBe("#f3eee3");
  });

  it("is dawn gold alone (A.1): lib/site.ts has no accent switch, no siteAccent() and no UT_ACCENT (A.2, deleted with JL's pick)", () => {
    expect("siteAccent" in siteModule).toBe(false);
    const source = fs.readFileSync(path.join(__dirname, "..", "lib", "site.ts"), "utf8");
    expect(source).not.toMatch(/UT_ACCENT|siteAccent|data-accent/);
    expect(source).not.toMatch(/\bAccent\b/);
  });
});

// ── Settings the pages read ───────────────────────────────────────────────────────────────────────

describe("settings the pages read", () => {
  const FULL = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "config", "run.json"), "utf8")) as {
    schedule: { stale_after: string };
    repos: { repo: string; branch: string };
    siblings: { me: string; europe: string; cyber: string };
  };

  it("STALE_AFTER is run.json's value", () => {
    expect(STALE_AFTER).toBe(FULL.schedule.stale_after);
    expect(STALE_AFTER).toBe("08:00");
  });

  it("repoUrl() is the repository's GitHub address, with no trailing slash", () => {
    expect(repoUrl()).toBe(`https://github.com/${FULL.repos.repo}`);
    expect(repoUrl().endsWith("/")).toBe(false);
  });

  it("repoFileUrl() is a file on the default branch, and throws for a path that leaves the repository or is not plain", () => {
    expect(repoFileUrl("docs/SOURCES.md")).toBe(`https://github.com/${FULL.repos.repo}/blob/${FULL.repos.branch}/docs/SOURCES.md`);
    expect(repoFileUrl("SPEC.md")).toBe(`https://github.com/${FULL.repos.repo}/blob/${FULL.repos.branch}/SPEC.md`);
    for (const bad of ["", "/etc/passwd", "../x", "a/../b", "a/./b", "a//b", ".", "..", "a b", "a?b", "a#b", "a\\b", "https://x.example/y", "docs/\u00e9.md"]) {
      expect(() => repoFileUrl(bad), JSON.stringify(bad)).toThrow(/Not a repository path/);
    }
  });

  it("issueFormUrl() is the error-report form, pre-filling finding_id only when a finding is given, and encodes it", () => {
    const base = `https://github.com/${FULL.repos.repo}/issues/new?template=error-report.yml`;
    expect(issueFormUrl()).toBe(base);
    expect(issueFormUrl("bio-2026-0001")).toBe(`${base}&finding_id=bio-2026-0001`);
    expect(issueFormUrl("a b&c=d")).toBe(`${base}&finding_id=a%20b%26c%3Dd`);
  });

  it("siblingLinks() is ME, Europe, Cyber and this site, in that order, this site's own tab current and linked to /", () => {
    expect(SIBLING_IDS).toEqual(["me", "europe", "cyber", "unveiling"]);
    expect(siblingLinks()).toEqual([
      { id: "me", href: FULL.siblings.me, current: false },
      { id: "europe", href: FULL.siblings.europe, current: false },
      { id: "cyber", href: FULL.siblings.cyber, current: false },
      { id: "unveiling", href: "/", current: true },
    ]);
  });
});

// ── Addresses (SPEC §6 "Link formats") ────────────────────────────────────────────────────────────

describe("address builders", () => {
  it("editionPath() is /brief/<date>", () => {
    expect(editionPath("2026-10-18")).toBe("/brief/2026-10-18");
    for (const bad of ["", "2026-1-18", "2026-10-18 ", "2026-10-18/", "../2026-10-18", "20261018", "2026-10-18T00:00", "x"]) expect(() => editionPath(bad), bad).toThrow(/Not a date/);
  });

  it("findingPath(), findingAnchor() and sourceAnchor() take a finding id of the form <field>-<year>-<counter>", () => {
    expect(findingPath("bio-2026-0001")).toBe("/findings/bio-2026-0001");
    expect(findingAnchor("math-2026-0142")).toBe("#math-2026-0142");
    expect(sourceAnchor("bio-2026-0001", "s2")).toBe("#src-bio-2026-0001-s2");
    expect(sourceAnchor("bio-2026-0001", "b12")).toBe("#src-bio-2026-0001-b12");
    for (const bad of ["", "bio-2026-1", "Bio-2026-0001", "bio-26-0001", "bio-2026-0001/", "bio-2026-00012", "../bio-2026-0001", "bio_2026_0001"]) {
      expect(() => findingPath(bad), bad).toThrow(/Not a finding id/);
      expect(() => findingAnchor(bad), bad).toThrow(/Not a finding id/);
      expect(() => sourceAnchor(bad, "s1"), bad).toThrow(/Not a finding id/);
    }
    for (const bad of ["", "s0", "x1", "s", "s01", "S1", "1", "s1 "]) expect(() => sourceAnchor("bio-2026-0001", bad), bad).toThrow(/Not a source id/);
  });

  it("briefSourceAnchor() is #src-<b id> and refuses a finding's source id, so no two anchors can be equal", () => {
    expect(briefSourceAnchor("b1")).toBe("#src-b1");
    expect(briefSourceAnchor("b12")).toBe("#src-b12");
    for (const bad of ["", "s1", "b0", "b", "B1", "b01", "b1 "]) expect(() => briefSourceAnchor(bad), bad).toThrow(/Not a brief source id/);
  });

  it("glossaryPath() is /glossary#<term id>", () => {
    expect(glossaryPath("crispr")).toBe("/glossary#crispr");
    expect(glossaryPath("large-language-model")).toBe("/glossary#large-language-model");
    for (const bad of ["", "Crispr", "a b", "-a", "a-", "a--b", "a_b", "a#b"]) expect(() => glossaryPath(bad), bad).toThrow(/Not a term id/);
  });

  it("ledgerFacetPath() is /ledger/<facet>/<value>", () => {
    expect(ledgerFacetPath("field", "biology")).toBe("/ledger/field/biology");
    expect(ledgerFacetPath("rung", "checked")).toBe("/ledger/rung/checked");
    expect(ledgerFacetPath("role", "ai_solved")).toBe("/ledger/role/ai_solved");
    expect(ledgerFacetPath("year", "2026")).toBe("/ledger/year/2026");
    for (const bad of ["", "A", "a b", "a/b", "../x", "-a", "a.b", "a?b"]) expect(() => ledgerFacetPath("field", bad), bad).toThrow(/Not a facet value/);
  });

  it("ogPath() is /og/findings/<id> or /og/brief/<date>", () => {
    expect(ogPath("findings", "bio-2026-0001")).toBe("/og/findings/bio-2026-0001");
    expect(ogPath("brief", "2026-10-18")).toBe("/og/brief/2026-10-18");
    expect(() => ogPath("findings", "2026-10-18")).toThrow(/Not a finding id/);
    expect(() => ogPath("brief", "bio-2026-0001")).toThrow(/Not a date/);
  });

  it("issuePath() is /issues/<id>: a weekly issue's Saturday or a special id, and nothing else", () => {
    expect(issuePath("2026-12-12")).toBe("/issues/2026-12-12");
    expect(issuePath("2026-so-far")).toBe("/issues/2026-so-far");
    for (const bad of ["", "2026-12-1", "2026-12-12/", "../2026-12-12", "2026-so-far/x", "bio-2026-0001", "2026 so far", "x"]) {
      expect(() => issuePath(bad), JSON.stringify(bad)).toThrow(/Not an issue id/);
    }
  });

  it("learnPath() is /learn/<id> and learnSourceAnchor() is #src-l<n>, which no finding's or brief's anchor can equal", () => {
    expect(learnPath("rungs")).toBe("/learn/rungs");
    expect(learnPath("alphafold-2-explained")).toBe("/learn/alphafold-2-explained");
    for (const bad of ["", "Rungs", "a b", "-a", "a-", "a--b", "a/b", "../a", "a_b"]) expect(() => learnPath(bad), JSON.stringify(bad)).toThrow(/Not a Learn piece id/);
    expect(learnSourceAnchor("l1")).toBe("#src-l1");
    expect(learnSourceAnchor("l12")).toBe("#src-l12");
    for (const bad of ["", "l0", "l", "L1", "l01", "s1", "b1", "l1 "]) expect(() => learnSourceAnchor(bad), JSON.stringify(bad)).toThrow(/Not a Learn source id/);
    expect(new Set([learnSourceAnchor("l1"), briefSourceAnchor("b1"), sourceAnchor("bio-2026-0001", "s1")]).size).toBe(3);
  });

  it("ogPath() also builds /og/issues/<id> and /og/learn/<id>", () => {
    expect(ogPath("issues", "2026-12-12")).toBe("/og/issues/2026-12-12");
    expect(ogPath("issues", "2026-so-far")).toBe("/og/issues/2026-so-far");
    expect(ogPath("learn", "rungs")).toBe("/og/learn/rungs");
    expect(() => ogPath("issues", "bio-2026-0001")).toThrow(/Not an issue id/);
    expect(() => ogPath("learn", "A b")).toThrow(/Not a Learn piece id/);
  });

  it("issueUrl() and learnUrl() put the site's address before the path", () => {
    expect(issueUrl("2026-12-12")).toBe(`${siteUrl()}/issues/2026-12-12`);
    expect(issueUrl("2026-so-far")).toBe(`${siteUrl()}/issues/2026-so-far`);
    expect(learnUrl("rungs")).toBe(`${siteUrl()}/learn/rungs`);
    expect(() => issueUrl("nope/x")).toThrow(/Not an issue id/);
  });

  it("issueUrl() and learnUrl() follow run.json's address", async () => {
    const site = await siteOver({ url: "https://made-up.example/" });
    expect(site.issueUrl("2026-12-12")).toBe("https://made-up.example/issues/2026-12-12");
    expect(site.learnUrl("rungs")).toBe("https://made-up.example/learn/rungs");
  });

  it("FEED_PATH is /feed.xml", () => {
    expect(FEED_PATH).toBe("/feed.xml");
  });

  it("absoluteUrl(), editionUrl() and findingUrl() put the site's address before a path", () => {
    expect(absoluteUrl("/")).toBe(`${siteUrl()}/`);
    expect(absoluteUrl(FEED_PATH)).toBe(`${siteUrl()}/feed.xml`);
    expect(editionUrl("2026-10-18")).toBe(`${siteUrl()}/brief/2026-10-18`);
    expect(findingUrl("bio-2026-0001")).toBe(`${siteUrl()}/findings/bio-2026-0001`);
    for (const bad of ["", "brief", "//other.example/x", "/\\other.example", "/a b", "/a\nb", "/a\u0000b", "https://other.example/"]) {
      expect(() => absoluteUrl(bad), JSON.stringify(bad)).toThrow(/Not a site path/);
    }
  });

  it("follows run.json's address, not a value written into the module", async () => {
    const site = await siteOver({ url: "https://made-up.example/" });
    expect(site.editionUrl("2026-10-18")).toBe("https://made-up.example/brief/2026-10-18");
    expect(site.findingUrl("bio-2026-0001")).toBe("https://made-up.example/findings/bio-2026-0001");
    expect(site.absoluteUrl(site.FEED_PATH)).toBe("https://made-up.example/feed.xml");
  });
});
