// scripts/screenshots.mjs (SPEC section 9.9 item 3, section 10 P4 item 2, section 7 "Site tests (R2)", Screenshots): the argument
// parsing (--finding, --issue, --learn and --pages included), the choice of the finding from the Ledger, of the issue from /issues and of the
// Learn piece from /learn, the setup messages when playwright-core or Chrome is missing, and runs against a fake playwright-core written
// into a temporary folder (no browser in tests). The script runs as a child process with NODE_PATH and HOME cleared, so only the package
// given resolves; its one network use is a request to a local test server.
//
// Cyber's tests/screenshots.test.ts at the fork commit 3ced1fb, adapted: the fake browser, the setup and failure cases are Cyber's; the
// pages, the tools folder and step, the --finding, --issue, --learn and --pages options, the list-page lookups and the tall-page rule are this project's.
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const REPO = path.join(__dirname, "..");
const SCRIPT = path.join(REPO, "scripts", "screenshots.mjs");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "ut-shots-"));
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

interface Parsed {
  help: boolean;
  base?: URL;
  out?: string;
  finding?: string | null;
  issue?: string | null;
  learn?: string | null;
  pages?: string[];
  wait?: number;
  playwright?: string;
  channel?: string | null;
}
interface ScreenshotsModule {
  TOOLS_PACKAGE: string;
  SETUP_STEP: string;
  PAGES: { name: string; path: string }[];
  WIDTHS: number[];
  SCALE: number;
  HEIGHTS: Record<number, number>;
  MAX_DEVICE_HEIGHT: number;
  DEFAULT_WAIT_SECONDS: number;
  PAGE_TIMEOUT_MS: number;
  USAGE: string;
  parseArgs(argv: readonly string[]): Parsed;
  RECORDS: Record<string, { list: string; flag: string; noun: string }>;
  pagesFor(ids: { finding?: string; issue?: string; learn?: string }, names?: string[]): { name: string; path: string }[];
  recordsNeeded(names: string[]): string[];
  firstFindingId(html: string): string | null;
  firstIssueId(html: string): string | null;
  firstLearnId(html: string): string | null;
  setupHint(pkg?: string): string;
}

let mod: ScreenshotsModule;
beforeAll(async () => {
  // A computed specifier: the .mjs has no type declarations, so the interface above types it.
  mod = (await import(pathToFileURL(SCRIPT).href)) as ScreenshotsModule;
});

const run = promisify(execFile);
async function cli(args: string[], extra: Record<string, string> = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  const env = { ...process.env, NODE_PATH: "", HOME: TMP, ...extra };
  try {
    const { stdout, stderr } = await run(process.execPath, [SCRIPT, ...args], { cwd: TMP, env, timeout: 30_000 });
    return { code: 0, stdout, stderr };
  } catch (e) {
    const x = e as { code: number; stdout: string; stderr: string };
    return { code: x.code, stdout: x.stdout, stderr: x.stderr };
  }
}

/**
 * A fake playwright-core under <dir>/node_modules that logs every call to <dir>/calls.json: the launch options, each context's full options,
 * each route, each page's goto with its options, every evaluate with the source it was given, and each screenshot's options. FAKE_PAGEERROR,
 * FAKE_404 and FAKE_HEIGHT in the script's environment make a page raise an uncaught error, answer 404 or report a document height.
 */
function fakePlaywright(name: string, opts: { launchError?: string } = {}): string {
  const dir = path.join(TMP, name);
  const pkgDir = path.join(dir, "node_modules", "playwright-core");
  fs.mkdirSync(pkgDir, { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "tools", private: true }));
  fs.writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify({ name: "playwright-core", version: "0.0.0-fake", main: "index.js" }));
  const log = path.join(dir, "calls.json");
  fs.writeFileSync(
    path.join(pkgDir, "index.js"),
    `const fs = require("node:fs");
const LOG = ${JSON.stringify(log)};
const calls = [];
const save = (c) => { calls.push(c); fs.writeFileSync(LOG, JSON.stringify(calls)); };
const LAUNCH_ERROR = ${JSON.stringify(opts.launchError ?? null)};
exports.chromium = {
  async launch(o) {
    save({ launch: o });
    if (LAUNCH_ERROR) throw new Error(LAUNCH_ERROR);
    return {
      async newContext(c) {
        save({ context: c });
        let handler = null;
        return {
          async route(pattern, h) { handler = h; save({ route: pattern }); },
          async newPage() {
            let pageError = null;
            return {
              on(event, h) { if (event === "pageerror") pageError = h; },
              async goto(url, options) {
                for (const u of [url, "https://fonts.example.net/a.woff2"]) {
                  await handler({ request: () => ({ url: () => u }), continue: async () => save({ allowed: u }), abort: async () => save({ aborted: u }) });
                }
                save({ goto: url, options });
                if (process.env.FAKE_PAGEERROR && url.endsWith(process.env.FAKE_PAGEERROR) && pageError) {
                  pageError(new Error("x is undefined\\n    at StaleBanner"));
                }
                return { status: () => (process.env.FAKE_404 && url.endsWith(process.env.FAKE_404) ? 404 : 200) };
              },
              async evaluate(fn) { save({ evaluate: String(fn) }); return String(fn).includes("scrollHeight") ? Number(process.env.FAKE_HEIGHT || 1000) : true; },
              async screenshot(s) { save({ shot: s }); fs.writeFileSync(s.path, "png"); },
            };
          },
          async close() {},
        };
      },
      async close() { save({ closed: true }); },
    };
  },
};
`,
  );
  return path.join(dir, "package.json");
}

/** The records the test server's lists give a default run. */
const IDS_SHOT = { finding: "bio-2026-0143", issue: "2026-10-31", learn: "how-an-ai-found-a-protein" };

const calls = (pkg: string) => JSON.parse(fs.readFileSync(path.join(path.dirname(pkg), "calls.json"), "utf8")) as Record<string, unknown>[];

/** What the test server answers for /ledger: a status and a body. */
let ledger: { status: number; body: string; location?: string } = { status: 200, body: "" };
/** What it answers for /issues and /learn. */
const ISSUES_WITH_LINKS = `<main><h1>Issues</h1><a href="/issues/2026-so-far">2026 so far</a> <a href="/issues/2026-10-31">Issue of 31 October</a>
<a href="/issues/2026-10-24">Issue of 24 October</a> <a href="/issues/NOT-AN-ID">bad</a></main>`;
const LEARN_WITH_LINKS = `<main><h1>Learn</h1><a href="/learn">all</a> <a href="/learn/How-Bad">bad</a>
<a href="/learn/how-an-ai-found-a-protein">First</a> <a href="/learn/what-a-preprint-is">Second</a></main>`;
let issues: { status: number; body: string } = { status: 200, body: ISSUES_WITH_LINKS };
let learn: { status: number; body: string } = { status: 200, body: LEARN_WITH_LINKS };
const LEDGER_WITH_FINDINGS = `<main><h1>Ledger</h1>
<a href="/findings">all</a> <a href="/ledger/field/biology">Biology</a> <a href="/findings/BAD-2026-0001">bad</a>
<a href="/findings/bio-2026-0143">First</a> <a href="/findings/math-2026-0140">Second</a></main>`;
let requested: string[] = [];
let server: http.Server;
let base = "";
beforeAll(async () => {
  server = http.createServer((req, res) => {
    requested.push(req.url ?? "");
    if (req.url === "/ledger") {
      res.writeHead(ledger.status, { "content-type": "text/html", ...(ledger.location ? { location: ledger.location } : {}) });
      res.end(ledger.body);
    } else if (req.url === "/issues" || req.url === "/learn") {
      const list = req.url === "/issues" ? issues : learn;
      res.writeHead(list.status, { "content-type": "text/html" });
      res.end(list.body);
    } else if (req.url === "/ledger-moved") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(LEDGER_WITH_FINDINGS);
    } else {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const reset = (l: { status: number; body: string; location?: string } = { status: 200, body: LEDGER_WITH_FINDINGS }) => {
  ledger = l;
  issues = { status: 200, body: ISSUES_WITH_LINKS };
  learn = { status: 200, body: LEARN_WITH_LINKS };
  requested = [];
};

describe("arguments", () => {
  const ALL = [
    { name: "today", path: "/" },
    { name: "finding", path: "/findings/{finding}" },
    { name: "ledger", path: "/ledger" },
    { name: "trends", path: "/trends" },
    { name: "glossary", path: "/glossary" },
    { name: "issue", path: "/issues/{issue}" },
    { name: "learn", path: "/learn/{learn}" },
  ];
  const IDS = { finding: "bio-2026-0143", issue: "2026-10-31", learn: "how-an-ai-found-a-protein" };

  it("the pages, widths and scale of section 10 P4 item 2 and the screenshots paragraph of section 7, Site tests (R2) (issue and learn added in R2) and the tools package of section 9.9 item 3", () => {
    expect(mod.PAGES).toEqual(ALL);
    expect(mod.WIDTHS).toEqual([375, 1280]);
    expect(mod.HEIGHTS).toEqual({ 375: 812, 1280: 800 });
    expect(mod.SCALE).toBe(2);
    expect(mod.DEFAULT_WAIT_SECONDS).toBe(60);
    expect(mod.PAGE_TIMEOUT_MS).toBe(60_000);
    expect(mod.USAGE).toContain("(default 60)");
    expect(mod.TOOLS_PACKAGE).toBe("/Users/kobol/.unveiling/tools/package.json");
    expect(mod.SETUP_STEP).toBe("SPEC §9.9 item 3");
    expect(mod.USAGE).not.toMatch(/\/zh\b/); // English only until P6
    expect(Object.fromEntries(Object.entries(mod.RECORDS).map(([k, v]) => [k, [v.list, v.flag]]))).toEqual({
      finding: ["/ledger", "--finding"], issue: ["/issues", "--issue"], learn: ["/learn", "--learn"],
    });
  });

  it("pagesFor() puts each record's id in its page's path and changes no other", () => {
    expect(mod.pagesFor(IDS)).toEqual([
      { name: "today", path: "/" },
      { name: "finding", path: "/findings/bio-2026-0143" },
      { name: "ledger", path: "/ledger" },
      { name: "trends", path: "/trends" },
      { name: "glossary", path: "/glossary" },
      { name: "issue", path: "/issues/2026-10-31" },
      { name: "learn", path: "/learn/how-an-ai-found-a-protein" },
    ]);
  });

  it("pagesFor() with names keeps only those pages, in the order of PAGES, and recordsNeeded() names only the records those pages use", () => {
    expect(mod.pagesFor(IDS, ["learn", "today", "issue"])).toEqual([
      { name: "today", path: "/" },
      { name: "issue", path: "/issues/2026-10-31" },
      { name: "learn", path: "/learn/how-an-ai-found-a-protein" },
    ]);
    expect(mod.pagesFor({}, ["today", "trends"])).toEqual([{ name: "today", path: "/" }, { name: "trends", path: "/trends" }]);
    expect(mod.recordsNeeded(ALL.map((p) => p.name))).toEqual(["finding", "issue", "learn"]);
    expect(mod.recordsNeeded(["today", "ledger", "trends", "glossary"])).toEqual([]);
    expect(mod.recordsNeeded(["learn"])).toEqual(["learn"]);
    expect(mod.recordsNeeded(["issue", "finding"])).toEqual(["finding", "issue"]);
  });

  it("parses --base, --out, --finding and the defaults", () => {
    const p = mod.parseArgs(["--base", "http://localhost:3000", "--out", "docs/screenshots/p4/gold"]);
    expect(p.help).toBe(false);
    expect(p.base!.origin).toBe("http://localhost:3000");
    expect(p.out).toBe(path.resolve("docs/screenshots/p4/gold"));
    expect(p.finding).toBeNull();
    expect(p.wait).toBe(mod.DEFAULT_WAIT_SECONDS);
    expect(p.playwright).toBe(mod.TOOLS_PACKAGE);
    expect(p.channel).toBe("chrome");
    const q = mod.parseArgs(["--base=http://127.0.0.1:3000/", "--out=x", "--finding=math-2026-0140", "--wait", "5", "--playwright", "/opt/tools/package.json", "--channel", "none"]);
    expect([q.base!.href, q.finding, q.wait, q.playwright, q.channel]).toEqual(["http://127.0.0.1:3000/", "math-2026-0140", 5, "/opt/tools/package.json", null]);
    expect(mod.parseArgs(["--out", "x", "--help"]).help).toBe(true);
  });

  it("parses --issue, --learn and --pages: the defaults are no record named and every page, and --pages keeps PAGES order", () => {
    const base = ["--base", "http://localhost:3000", "--out", "x"];
    const d = mod.parseArgs(base);
    expect([d.issue, d.learn, d.pages]).toEqual([null, null, mod.PAGES.map((p) => p.name)]);
    const p = mod.parseArgs([...base, "--issue", "2026-so-far", "--learn=how-an-ai-found-a-protein", "--pages", "learn,today,issue"]);
    expect([p.issue, p.learn, p.pages]).toEqual(["2026-so-far", "how-an-ai-found-a-protein", ["today", "issue", "learn"]]);
    expect(mod.parseArgs([...base, "--issue", "2026-10-31"]).issue).toBe("2026-10-31");
    expect(mod.parseArgs([...base, "--pages", "trends"]).pages).toEqual(["trends"]);
  });

  it("refuses a bad --issue, --learn or --pages", () => {
    const ok = ["--base", "http://localhost:3000", "--out", "x"];
    const bad: [string[], RegExp][] = [
      [[...ok, "--issue"], /--issue needs a value/],
      [[...ok, "--issue", "latest"], /--issue must be an issue id such as 2026-10-31 or 2026-so-far, not latest/],
      [[...ok, "--issue", "2026-10-31/../x"], /--issue must be an issue id/],
      [[...ok, "--issue", "2026-10-31", "--issue", "2026-10-24"], /--issue given twice/],
      [[...ok, "--learn", "Has Spaces"], /--learn must be a Learn piece id/],
      [[...ok, "--learn", "a/b"], /--learn must be a Learn piece id/],
      [[...ok, "--learn", "x", "--learn", "y"], /--learn given twice/],
      [[...ok, "--pages"], /--pages needs a value/],
      [[...ok, "--pages", "today,about"], /--pages names "about", which is not a page \(pages: today, finding, ledger, trends, glossary, issue, learn\)/],
      [[...ok, "--pages", "today,,trends"], /--pages names "", which is not a page/],
      [[...ok, "--pages", "today,today"], /--pages names a page twice: today,today/],
      [[...ok, "--pages", "today", "--pages", "trends"], /--pages given twice/],
    ];
    for (const [argv, re] of bad) expect(() => mod.parseArgs(argv), argv.join(" ")).toThrow(re);
  });

  it("accepts an https origin as --base as well as an http one", () => {
    const p = mod.parseArgs(["--base", "https://localhost:3000", "--out", "x"]);
    expect([p.base!.origin, p.base!.protocol]).toEqual(["https://localhost:3000", "https:"]);
  });

  it("refuses a missing, malformed or non-origin --base, a missing --out, a bad --finding and unknown arguments", () => {
    const ok = ["--base", "http://localhost:3000", "--out", "x"];
    const bad: [string[], RegExp][] = [
      [["--out", "x"], /--base is required/],
      [["--base", "http://localhost:3000"], /--out is required/],
      [["--base", "localhost:3000", "--out", "x"], /must be http or https/],
      [["--base", "not a url", "--out", "x"], /is not a URL/],
      [["--base", "file:///tmp", "--out", "x"], /must be http or https/],
      [["--base", "http://localhost:3000/brief", "--out", "x"], /must be an origin/],
      [["--base", "http://user:pw@localhost:3000", "--out", "x"], /must be an origin/],
      [["--base", "http://localhost:3000/?a=1", "--out", "x"], /must be an origin/],
      [["--base", "--out", "x"], /--base needs a value/],
      [[...ok, "--wait", "0"], /--wait must be/],
      [[...ok, "--base", "http://localhost:3001"], /given twice/],
      [[...ok, "--look", "night"], /unknown argument --look/],
      [[...ok, "--lang", "zh"], /unknown argument --lang/],
      [[...ok, "--finding"], /--finding needs a value/],
      [[...ok, "--finding", "bio-2026"], /--finding must be a finding id such as bio-2026-0143, not bio-2026/],
      [[...ok, "--finding", "BIO-2026-0143"], /--finding must be a finding id/],
      [[...ok, "--finding", "bio-2026-0143/../x"], /--finding must be a finding id/],
      [[...ok, "--finding", "bio-2026-0143", "--finding", "bio-2026-0149"], /--finding given twice/],
    ];
    for (const [argv, re] of bad) expect(() => mod.parseArgs(argv), argv.join(" ")).toThrow(re);
  });

  it("the CLI prints the usage for --help (exit 0) and for a usage error (exit 2)", async () => {
    const help = await cli(["--help"]);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain("Usage: node scripts/screenshots.mjs --base URL --out DIR");
    expect(help.stdout).toContain("--finding ID");
    expect(help.stdout).toContain("--issue ID");
    expect(help.stdout).toContain("--learn ID");
    expect(help.stdout).toContain("--pages LIST");
    expect(help.stdout).toContain("issue (/issues/{issue}), learn (/learn/{learn})");
    const bad = await cli(["--out", "x"]);
    expect(bad.code).toBe(2);
    expect(bad.stderr).toMatch(/^screenshots: --base is required\n/);
    expect((await cli(["--base", base, "--out", "x", "--finding", "nope"])).code).toBe(2);
  });
});

describe("the first issue and Learn piece the lists link to", () => {
  it("firstIssueId() is the newest weekly issue: the first link whose id is a date, a special issue's and a malformed link passed over", () => {
    expect(mod.firstIssueId(ISSUES_WITH_LINKS)).toBe("2026-10-31");
    // The failing twin: the first link of any kind would be the special issue.
    expect(mod.firstIssueId('<a href="/issues/2026-so-far">x</a>')).toBeNull();
    expect(mod.firstIssueId('<a href="/issues">x</a><a href="/issues/2026-10-31#trend">y</a><a href="https://example.org/issues/2026-10-31">z</a>')).toBeNull();
    expect(mod.firstIssueId("")).toBeNull();
  });

  it("firstLearnId() is the first well-formed /learn/<id> link, and passes over the list's own link and every other", () => {
    expect(mod.firstLearnId(LEARN_WITH_LINKS)).toBe("how-an-ai-found-a-protein");
    expect(mod.firstLearnId('<a href="/learn">x</a><a href="/learn/a-b#src-l1">y</a><a href="https://example.org/learn/a-b">z</a>')).toBeNull();
    expect(mod.firstLearnId('<a href="/learn/Bad_Id">x</a>')).toBeNull();
    expect(mod.firstLearnId("")).toBeNull();
  });
});

describe("the first finding the Ledger links to", () => {
  it("reads the first well-formed /findings/<id> link and ignores every other", () => {
    expect(mod.firstFindingId(LEDGER_WITH_FINDINGS)).toBe("bio-2026-0143");
    expect(mod.firstFindingId('<a href="/findings/math-2026-0140#src-math-2026-0140-s1">x</a>')).toBeNull(); // a fragment is not an id
    expect(mod.firstFindingId('<a href="/findings">x</a><a href="/ledger/year/2026">y</a><a href="https://example.org/findings/bio-2026-0143">z</a>')).toBeNull();
    expect(mod.firstFindingId("")).toBeNull();
  });
});

describe("setup messages", () => {
  it("no tools folder: exit 1 naming playwright-core and the setup step", async () => {
    // A folder that never exists, never the default: on Kobol the section 9.9 item 3 install puts playwright-core there.
    const dir = path.join(TMP, "no-tools");
    const r = await cli(["--base", base, "--out", path.join(TMP, "none"), "--playwright", path.join(dir, "package.json")]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`playwright-core is not installed: there is no ${dir}.`);
    expect(r.stderr).toContain(`One-time setup, SPEC §9.9 item 3: /opt/homebrew/bin/npm install --prefix ${dir} playwright-core`);
    // The default path's wording, checked without touching the machine's real tools folder.
    expect(mod.setupHint()).toContain("One-time setup, SPEC §9.9 item 3: /opt/homebrew/bin/npm install --prefix /Users/kobol/.unveiling/tools playwright-core");
    expect(fs.existsSync(path.join(TMP, "none"))).toBe(false);
  });

  it("a tools folder without the package: exit 1 naming the folder and the step", async () => {
    const dir = path.join(TMP, "empty-tools");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "package.json"), "{}");
    const r = await cli(["--base", base, "--out", path.join(TMP, "none"), "--playwright", path.join(dir, "package.json")]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`cannot load playwright-core from ${dir} (not found).`);
    expect(r.stderr).toContain(`SPEC §9.9 item 3: /opt/homebrew/bin/npm install --prefix ${dir} playwright-core`);
  });

  it("Chrome missing: exit 1 naming Google Chrome and the step", async () => {
    reset();
    const pkg = fakePlaywright("no-chrome", { launchError: "browserType.launch: Chromium distribution 'chrome' is not found at /Applications/Google Chrome.app\nRun \"npx playwright install chrome\"" });
    const r = await cli(["--base", base, "--out", path.join(TMP, "none"), "--playwright", pkg]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`playwright-core could not start Google Chrome (channel "chrome"): browserType.launch: Chromium distribution 'chrome' is not found`);
    expect(r.stderr).toContain("One-time setup, SPEC §9.9 item 3");
    expect(r.stderr).not.toContain("npx playwright install");
    expect(calls(pkg)).toEqual([{ launch: { channel: "chrome", headless: true } }]);
  });
});

describe("a run on a fake playwright-core", () => {
  it("waits for --base, takes the Ledger's first finding, then writes <page>-<width>.png at both widths, 2x, reaching only --base", async () => {
    reset();
    const pkg = fakePlaywright("ok");
    const out = path.join(TMP, "shots", "gold");
    const r = await cli(["--base", base, "--out", out, "--playwright", pkg]);
    expect(r.stderr).toBe("");
    expect(r.code).toBe(0);
    const names = mod.WIDTHS.flatMap((w) => mod.PAGES.map((p) => `${p.name}-${w}.png`));
    expect(names).toHaveLength(14);
    expect(fs.readdirSync(out).sort()).toEqual([...names].sort());
    expect(r.stdout).toContain("screenshots: the finding is bio-2026-0143 (the first the Ledger links to)");
    expect(r.stdout).toContain("screenshots: the issue is 2026-10-31 (the newest weekly issue /issues links to)");
    expect(r.stdout).toContain("screenshots: the Learn piece is how-an-ai-found-a-protein (the first piece /learn links to)");
    expect(r.stdout).toContain(`screenshots: 14 screenshots in ${out}`);
    expect(r.stdout).toContain(`screenshots: blocked requests to https://fonts.example.net (only ${base} is allowed)`);
    expect(requested).toEqual(["/", "/ledger", "/issues", "/learn"]); // the wait, then the one read of each list
    const log = calls(pkg);
    expect(log[0]).toEqual({ launch: { channel: "chrome", headless: true } });
    const contexts = log.filter((c) => "context" in c).map((c) => c.context as { viewport: { width: number }; deviceScaleFactor: number; isMobile: boolean; timezoneId: string });
    expect(contexts.map((c) => [c.viewport.width, c.deviceScaleFactor, c.isMobile])).toEqual([[375, 2, true], [1280, 2, false]]);
    expect(contexts.every((c) => c.timezoneId === "Asia/Taipei")).toBe(true);
    const wanted = mod.pagesFor(IDS_SHOT);
    expect(log.filter((c) => "goto" in c).map((c) => c.goto)).toEqual(mod.WIDTHS.flatMap(() => wanted.map((p) => new URL(p.path, base).href)));
    expect(log.filter((c) => "goto" in c).map((c) => c.goto)).toContain(`${base}/findings/bio-2026-0143`);
    expect(log.filter((c) => "goto" in c).map((c) => c.goto)).toContain(`${base}/issues/2026-10-31`);
    expect(log.filter((c) => "goto" in c).map((c) => c.goto)).toContain(`${base}/learn/how-an-ai-found-a-protein`);
    expect(log.filter((c) => "aborted" in c).every((c) => c.aborted === "https://fonts.example.net/a.woff2")).toBe(true);
    expect(log.filter((c) => "allowed" in c).every((c) => String(c.allowed).startsWith(`${base}/`))).toBe(true);
    for (const c of log.filter((x) => "shot" in x)) {
      expect(c.shot).toMatchObject({ fullPage: true });
      expect(c.shot).not.toHaveProperty("scale"); // an ordinary page keeps the 2x device scale
    }
    expect(log.at(-1)).toEqual({ closed: true });
  });

  it("the browser context is a phone and a desktop as the look pick needs: viewport, scale, touch, reduced motion, no service worker, locale, zone", async () => {
    reset();
    const pkg = fakePlaywright("context");
    const r = await cli(["--base", base, "--out", path.join(TMP, "shots", "context"), "--playwright", pkg, "--finding", "bio-2026-0143"]);
    expect(r.code).toBe(0);
    const common = { deviceScaleFactor: 2, reducedMotion: "reduce", serviceWorkers: "block", locale: "en-US", timezoneId: "Asia/Taipei" };
    expect(calls(pkg).filter((c) => "context" in c).map((c) => c.context)).toEqual([
      { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, ...common },
      { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, ...common },
    ]);
    expect(calls(pkg).filter((c) => "route" in c).map((c) => c.route)).toEqual(["**/*", "**/*"]); // every request goes through the one filter
  });

  it("each page is loaded until the network is idle, then waits for the fonts, then is shot full page with animations off and no caret", async () => {
    reset();
    const pkg = fakePlaywright("sequence");
    const out = path.join(TMP, "shots", "sequence");
    const r = await cli(["--base", base, "--out", out, "--playwright", pkg, "--finding", "bio-2026-0143"]);
    expect(r.code).toBe(0);
    const log = calls(pkg);
    const gotos = log.map((c, i) => ("goto" in c ? i : -1)).filter((i) => i >= 0);
    const shots = log.map((c, i) => ("shot" in c ? i : -1)).filter((i) => i >= 0);
    expect(gotos).toHaveLength(14);
    expect(shots).toHaveLength(14);
    const wanted = mod.WIDTHS.flatMap((w) => mod.pagesFor(IDS_SHOT).map((p) => `${p.name}-${w}.png`));
    gotos.forEach((at, n) => {
      expect(log[at]!.options, `goto ${n}`).toEqual({ waitUntil: "networkidle", timeout: mod.PAGE_TIMEOUT_MS });
      // Between the load and the shot, in this order: the fonts are ready, then the page's height is read; nothing else is evaluated.
      const between = log.slice(at + 1, shots[n]!);
      expect(between.map((c) => Object.keys(c)[0]), `page ${n}`).toEqual(["evaluate", "evaluate"]);
      expect(String(between[0]!.evaluate), `page ${n}`).toContain("document.fonts.ready");
      expect(String(between[1]!.evaluate), `page ${n}`).toContain("scrollHeight");
      expect(log[shots[n]!]!.shot, `shot ${n}`).toEqual({ path: path.join(out, wanted[n]!), fullPage: true, animations: "disabled", caret: "hide" });
    });
  });

  it("a redirect is not an answer: a --base that redirects is never up, and a Ledger that redirects names no finding", async () => {
    reset({ status: 302, body: "", location: "/ledger-moved" });
    const pkg = fakePlaywright("redirect");
    const r = await cli(["--base", base, "--out", path.join(TMP, "shots", "redirect"), "--playwright", pkg]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`${base}/ledger answered 302, so no finding could be chosen: pass --finding <id>`);
    expect(requested).toEqual(["/", "/ledger"]); // the redirect was not followed to /ledger-moved
    expect(fs.existsSync(path.join(path.dirname(pkg), "calls.json"))).toBe(false);
    // The wait: a site root that redirects never answers 200, whatever it redirects to.
    const moved = http.createServer((req, res) => {
      res.writeHead(req.url === "/" ? 302 : 200, req.url === "/" ? { location: "/elsewhere" } : {});
      res.end("ok");
    });
    await new Promise<void>((resolve) => moved.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(moved.address() as AddressInfo).port}`;
    try {
      const w = await cli(["--base", origin, "--out", path.join(TMP, "shots", "redirect-wait"), "--playwright", pkg, "--wait", "1", "--finding", "bio-2026-0143"]);
      expect(w.code).toBe(1);
      expect(w.stderr).toContain(`${origin}/ did not answer 200 within 1 s (last: HTTP 302)`);
    } finally {
      await new Promise<void>((resolve) => moved.close(() => resolve()));
    }
  });

  it("--finding names the finding and the Ledger is not read", async () => {
    reset();
    const pkg = fakePlaywright("named");
    const out = path.join(TMP, "shots", "named");
    const r = await cli(["--base", base, "--out", out, "--playwright", pkg, "--finding", "math-2026-0140", "--pages", "today,finding"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("screenshots: the finding is math-2026-0140\n");
    expect(r.stdout).not.toContain("the first the Ledger links to");
    expect(requested).toEqual(["/"]);
    expect(calls(pkg).filter((c) => "goto" in c).map((c) => c.goto)).toContain(`${base}/findings/math-2026-0140`);
    expect(calls(pkg).filter((c) => "goto" in c).map((c) => c.goto)).not.toContain(`${base}/findings/bio-2026-0143`);
    expect(fs.readdirSync(out)).toHaveLength(4);
  });

  it("--issue and --learn name the records and neither list is read; --finding too leaves /ledger alone", async () => {
    reset();
    const pkg = fakePlaywright("named-all");
    const out = path.join(TMP, "shots", "named-all");
    const r = await cli(["--base", base, "--out", out, "--playwright", pkg, "--finding", "math-2026-0140", "--issue", "2026-so-far", "--learn", "what-a-preprint-is"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("screenshots: the issue is 2026-so-far\n");
    expect(r.stdout).toContain("screenshots: the Learn piece is what-a-preprint-is\n");
    expect(r.stdout).not.toContain("links to");
    expect(requested).toEqual(["/"]);
    const gotos = calls(pkg).filter((c) => "goto" in c).map((c) => c.goto);
    expect(gotos).toContain(`${base}/issues/2026-so-far`);
    expect(gotos).toContain(`${base}/learn/what-a-preprint-is`);
    expect(gotos).not.toContain(`${base}/issues/2026-10-31`);
    expect(fs.readdirSync(out)).toHaveLength(14);
  });

  it("--pages shoots only the named pages, and reads only the lists those pages need", async () => {
    reset();
    const pkg = fakePlaywright("pages-today");
    const out = path.join(TMP, "shots", "pages-today");
    const r = await cli(["--base", base, "--out", out, "--playwright", pkg, "--pages", "today"]);
    expect(r.code).toBe(0);
    expect(fs.readdirSync(out).sort()).toEqual(["today-1280.png", "today-375.png"]);
    expect(requested).toEqual(["/"]); // no list is read: no page needs a record
    expect(r.stdout).not.toContain("the finding is");
    expect(r.stdout).toContain(`screenshots: 2 screenshots in ${out}`);
    expect(calls(pkg).filter((c) => "goto" in c).map((c) => c.goto)).toEqual([`${base}/`, `${base}/`]);

    reset();
    const pkg2 = fakePlaywright("pages-issue-learn");
    const out2 = path.join(TMP, "shots", "pages-issue-learn");
    const r2 = await cli(["--base", base, "--out", out2, "--playwright", pkg2, "--pages", "learn,issue"]);
    expect(r2.code).toBe(0);
    expect(fs.readdirSync(out2).sort()).toEqual(["issue-1280.png", "issue-375.png", "learn-1280.png", "learn-375.png"]);
    expect(requested).toEqual(["/", "/issues", "/learn"]); // not /ledger: no page needs a finding
    expect(r2.stdout).not.toContain("the finding is");
    expect(calls(pkg2).filter((c) => "goto" in c).map((c) => c.goto)).toEqual(mod.WIDTHS.flatMap(() => [`${base}/issues/2026-10-31`, `${base}/learn/how-an-ai-found-a-protein`]));
  });

  it("--pages with a usage error (an unknown page) exits 2 and starts nothing", async () => {
    reset();
    const pkg = fakePlaywright("pages-bad");
    const r = await cli(["--base", base, "--out", path.join(TMP, "shots", "pages-bad"), "--playwright", pkg, "--pages", "today,about"]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('screenshots: --pages names "about", which is not a page');
    expect(requested).toEqual([]);
    expect(fs.existsSync(path.join(path.dirname(pkg), "calls.json"))).toBe(false);
  });

  it("an /issues page with no weekly issue link, or a /learn page with no piece, fails (exit 1) before the browser starts, naming the option", async () => {
    reset();
    issues = { status: 200, body: '<main><a href="/issues/2026-so-far">only the special issue</a></main>' };
    const pkg = fakePlaywright("no-weekly");
    const r = await cli(["--base", base, "--out", path.join(TMP, "shots", "no-weekly"), "--playwright", pkg, "--finding", "bio-2026-0143"]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`${base}/issues links to no weekly issue, so none could be chosen: pass --issue <id>`);
    expect(fs.existsSync(path.join(path.dirname(pkg), "calls.json"))).toBe(false);
    // Named, the special issue is shot.
    const named = await cli(["--base", base, "--out", path.join(TMP, "shots", "special"), "--playwright", pkg, "--finding", "bio-2026-0143", "--issue", "2026-so-far"]);
    expect(named.code).toBe(0);

    reset();
    learn = { status: 200, body: "<main><p>No pieces yet.</p></main>" };
    const none = await cli(["--base", base, "--out", path.join(TMP, "shots", "no-learn"), "--playwright", fakePlaywright("no-learn"), "--finding", "bio-2026-0143", "--issue", "2026-10-31"]);
    expect(none.code).toBe(1);
    expect(none.stderr).toContain(`${base}/learn links to no Learn piece, so none could be chosen: pass --learn <id>`);

    reset();
    learn = { status: 404, body: LEARN_WITH_LINKS };
    const gone = await cli(["--base", base, "--out", path.join(TMP, "shots", "learn-404"), "--playwright", fakePlaywright("learn-404"), "--finding", "bio-2026-0143", "--issue", "2026-10-31"]);
    expect(gone.code).toBe(1);
    expect(gone.stderr).toContain(`${base}/learn answered 404, so no Learn piece could be chosen: pass --learn <id>`);
    // The failing twin: with --pages leaving out the page that needs the list, the same site is fine.
    reset();
    learn = { status: 404, body: "" };
    const skipped = await cli(["--base", base, "--out", path.join(TMP, "shots", "learn-skipped"), "--playwright", fakePlaywright("learn-skipped"), "--finding", "bio-2026-0143", "--issue", "2026-10-31", "--pages", "today,issue"]);
    expect(skipped.code).toBe(0);
  });

  it("a Ledger with no finding link fails (exit 1) before the browser starts, naming --finding", async () => {
    reset({ status: 200, body: "<main><h1>Ledger</h1><p>No findings yet.</p></main>" });
    const pkg = fakePlaywright("empty-ledger");
    const r = await cli(["--base", base, "--out", path.join(TMP, "shots", "empty"), "--playwright", pkg]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`${base}/ledger links to no finding, so none could be chosen: pass --finding <id>`);
    expect(fs.existsSync(path.join(path.dirname(pkg), "calls.json"))).toBe(false);
    expect(fs.existsSync(path.join(TMP, "shots", "empty"))).toBe(false);
  });

  it("a Ledger that answers 404 fails the same way", async () => {
    reset({ status: 404, body: LEDGER_WITH_FINDINGS });
    const pkg = fakePlaywright("ledger-404");
    const r = await cli(["--base", base, "--out", path.join(TMP, "shots", "ledger-404"), "--playwright", pkg]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`${base}/ledger answered 404, so no finding could be chosen: pass --finding <id>`);
    expect(fs.existsSync(path.join(path.dirname(pkg), "calls.json"))).toBe(false);
  });

  it("--channel none launches without a channel", async () => {
    reset();
    const pkg = fakePlaywright("bundled");
    const r = await cli(["--base", base, "--out", path.join(TMP, "shots", "bundled"), "--playwright", pkg, "--channel", "none", "--finding", "bio-2026-0143"]);
    expect(r.code).toBe(0);
    expect(calls(pkg)[0]).toEqual({ launch: { headless: true } });
  });

  it("a page that does not answer 200 fails the run (exit 1), the finding's page included", async () => {
    reset();
    const pkg = fakePlaywright("404");
    const out = path.join(TMP, "shots", "404");
    const r = await cli(["--base", base, "--out", out, "--playwright", pkg, "--finding", "bio-2026-0143"], { FAKE_404: "/glossary" });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("screenshots: /glossary answered 404 at 375 px, not 200");
    expect(calls(pkg).at(-1)).toEqual({ closed: true });
    const gone = await cli(["--base", base, "--out", out, "--playwright", pkg, "--finding", "bio-2026-0999"], { FAKE_404: "/findings/bio-2026-0999" });
    expect(gone.code).toBe(1);
    expect(gone.stderr).toContain("screenshots: /findings/bio-2026-0999 answered 404 at 375 px, not 200");
  });

  it("an uncaught page error fails the run (exit 1) after every image is written, naming the page and width", async () => {
    reset();
    const pkg = fakePlaywright("pageerror");
    const out = path.join(TMP, "shots", "pageerror");
    const r = await cli(["--base", base, "--out", out, "--playwright", pkg, "--finding", "bio-2026-0143"], { FAKE_PAGEERROR: "/trends" });
    expect(r.code).toBe(1);
    expect(mod.PAGES.map((p) => p.path)).toContain("/trends");
    expect(fs.readdirSync(out)).toHaveLength(mod.WIDTHS.length * mod.PAGES.length);
    expect(r.stderr).toBe(
      "screenshots: 2 uncaught page errors, so the run fails (the 14 images were written):\n" +
        "  /trends at 375 px: x is undefined\n" +
        "  /trends at 1280 px: x is undefined\n",
    );
    expect(calls(pkg).at(-1)).toEqual({ closed: true });
  });

  it("a page taller than the capture limit is shot at 1x (scale css), and says so; a page just under it keeps 2x", async () => {
    reset();
    // SPEC §0.4 row 457: a page that would pass 30,000 device pixels is shot at 1x, so at 2x a page over 15,000 css px (Chrome refuses a capture of about 32,000).
    expect([mod.MAX_DEVICE_HEIGHT, mod.SCALE]).toEqual([30_000, 2]);
    const tall = 15_001;
    const pkg = fakePlaywright("tall");
    const r = await cli(["--base", base, "--out", path.join(TMP, "shots", "tall"), "--playwright", pkg, "--finding", "bio-2026-0143"], { FAKE_HEIGHT: String(tall) });
    expect(r.code).toBe(0);
    for (const c of calls(pkg).filter((x) => "shot" in x)) expect(c.shot).toMatchObject({ fullPage: true, scale: "css" });
    expect(r.stdout).toContain(`today-375.png (at 1x: the page is ${tall} px tall)`);
    const pkg2 = fakePlaywright("not-tall");
    const r2 = await cli(["--base", base, "--out", path.join(TMP, "shots", "not-tall"), "--playwright", pkg2, "--finding", "bio-2026-0143"], { FAKE_HEIGHT: String(tall - 1) });
    expect(r2.code).toBe(0);
    for (const c of calls(pkg2).filter((x) => "shot" in x)) expect(c.shot).not.toHaveProperty("scale");
    expect(r2.stdout).not.toContain("at 1x");
  });

  it("a --base that never answers 200 fails after --wait (exit 1), before the browser starts", async () => {
    const pkg = fakePlaywright("down");
    const closed = http.createServer();
    await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
    const port = (closed.address() as AddressInfo).port;
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    const r = await cli(["--base", `http://127.0.0.1:${port}`, "--out", path.join(TMP, "shots", "down"), "--playwright", pkg, "--wait", "1"]);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(new RegExp(`http://127\\.0\\.0\\.1:${port}/ did not answer 200 within 1 s \\(last: ECONNREFUSED\\)`));
    expect(fs.existsSync(path.join(path.dirname(pkg), "calls.json"))).toBe(false);
  });
});
