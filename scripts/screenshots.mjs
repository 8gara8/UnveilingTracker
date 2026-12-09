// SPEC section 9.9 item 3, section 10 P4 item 2 and section 12.5 "Screenshots and looks on Kobol (R2)": full-page screenshots of a running build of
// the site, for the PR's looks (P4 shot it in dawn gold and, for JL's pick, in the blue alternative since deleted; JL picked gold). playwright-core
// lives outside the repo, in /Users/kobol/.unveiling/tools (nothing is added to the project's dependencies), and drives Kobol's installed Google
// Chrome. Node's ES module resolver ignores NODE_PATH, so the package is loaded with createRequire. Waits until --base answers 200, finds the
// finding, issue and Learn piece to shoot for the pages that need one (--finding, --issue and --learn, else the first finding the Ledger links
// to, the newest weekly issue /issues links to and the first piece /learn links to), then shoots each page of PAGES, or only those --pages
// names, at each width of WIDTHS, full page at deviceScaleFactor 2, into <out>/<page>-<width>.png (English only; the folder is the caller's
// --out). The browser reaches nothing but --base: every other request is aborted.
//
//   node scripts/screenshots.mjs --base http://localhost:3000 --out docs/screenshots/r2/busy
//   node scripts/screenshots.mjs --base http://localhost:3000 --out docs/screenshots/r2/quiet --pages today
//
// Exit 0 every screenshot written, 1 playwright-core or Chrome missing, --base not answering 200, no finding, issue or Learn piece to shoot, or a
// page failing (not 200, or an uncaught page error), 2 a usage error.
//
// Cyber's scripts/screenshots.mjs at the fork commit 3ced1fb, adapted: the options, the waiting, the browser launch, the blocking of every other
// origin and the failure rules are Cyber's. The tools folder is /Users/kobol/.unveiling/tools (SPEC section 9.9 item 3). PAGES are today, finding,
// ledger, trends and glossary, and from R2 issue and learn; --finding, --issue and --learn name the record (else the first one the list page
// links to), --pages shoots only the named pages, and a page too tall for a 2x image is shot at 1x.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const TOOLS_PACKAGE = "/Users/kobol/.unveiling/tools/package.json";
export const MODULE = "playwright-core";
export const SETUP_STEP = "SPEC §9.9 item 3";

/** The id of a finding (SPEC section 4.3): the field's code, the year and a four-digit number. */
export const FINDING_ID = /^[a-z]+-\d{4}-\d{4}$/;
/** The id of an issue (SPEC section 4.3): a weekly issue's date, or a special issue's id such as 2026-so-far. */
export const ISSUE_ID = /^(?:\d{4}-\d{2}-\d{2}|\d{4}-[a-z][a-z0-9-]*)$/;
/** A weekly issue's id alone: a date. */
export const WEEKLY_ISSUE_ID = /^\d{4}-\d{2}-\d{2}$/;
/** The id of a Learn piece (SPEC section 4.3): its English title in kebab case. */
export const LEARN_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The pages shot, as <name>-<width>.png (section 10 P4 item 2, section 12.5 "Screenshots and looks on Kobol (R2)"). `{finding}`, `{issue}` and
 * `{learn}` in a path are the record's id; a page whose path holds one needs that record chosen.
 */
export const PAGES = [
  { name: "today", path: "/" },
  { name: "finding", path: "/findings/{finding}" },
  { name: "ledger", path: "/ledger" },
  { name: "trends", path: "/trends" },
  { name: "glossary", path: "/glossary" },
  { name: "issue", path: "/issues/{issue}" },
  { name: "learn", path: "/learn/{learn}" },
];

/** The records a page can need: where to find the default (a list page of the site), the option that names one, and what each is called. */
export const RECORDS = {
  finding: { list: "/ledger", flag: "--finding", noun: "finding", rule: "the first the Ledger links to", prefix: "findings" },
  issue: { list: "/issues", flag: "--issue", noun: "issue", rule: "the newest weekly issue /issues links to", prefix: "issues" },
  learn: { list: "/learn", flag: "--learn", noun: "Learn piece", rule: "the first piece /learn links to", prefix: "learn" },
};
export const WIDTHS = [375, 1280];
/** The viewport height at each width; the screenshots are full page, so it only sets the first screen. */
export const HEIGHTS = { 375: 812, 1280: 800 };
/** Device pixels per CSS pixel in the committed images. */
export const SCALE = 2;
/** A page taller than this many device pixels is shot at 1x, since Chrome refuses a capture of about 32,000 pixels or more. */
export const MAX_DEVICE_HEIGHT = 30_000;
export const DEFAULT_WAIT_SECONDS = 60;
export const PAGE_TIMEOUT_MS = 60_000;

export const USAGE = `Usage: node scripts/screenshots.mjs --base URL --out DIR [options]

  --base URL           the running site, an http or https origin such as http://localhost:3000;
                       the script waits until it answers 200 and lets the browser reach nothing else
  --out DIR            where <page>-<width>.png go (created if missing); the folder is the
                       caller's, as docs/screenshots/p4/gold
  --finding ID         the finding to shoot, one of the build's findings, such as bio-2026-0143
                       (default: the first finding the site's /ledger page links to)
  --issue ID           the issue to shoot, such as 2026-10-31 or 2026-so-far
                       (default: the newest weekly issue the site's /issues page links to)
  --learn ID           the Learn piece to shoot, such as how-an-ai-found-a-protein
                       (default: the first piece the site's /learn page links to)
  --pages LIST         shoot only these pages, comma separated, such as today,finding,trends
                       (default: every page below; a record is looked up only for a page that needs it)
  --wait SECONDS       how long to wait for --base to answer 200 (default ${DEFAULT_WAIT_SECONDS})
  --playwright FILE    the package.json to load playwright-core from (default ${TOOLS_PACKAGE})
  --channel NAME       the browser channel to launch (default chrome, Kobol's Google Chrome);
                       none launches the browser playwright-core installed itself
  --help               this text

Pages: ${PAGES.map((p) => `${p.name} (${p.path})`).join(", ")}. Widths: ${WIDTHS.join(" and ")} px, full page, at ${SCALE}x.
Exit 0 written, 1 setup missing, site not answering, no finding, issue or Learn piece to shoot or a page
failing (not 200, or an uncaught page error), 2 usage.`;

export class UsageError extends Error {}
export class SetupError extends Error {}

/**
 * @param {readonly string[]} argv
 * @returns {{ help: true } | { help: false; base: URL; out: string; finding: string | null; issue: string | null; learn: string | null; pages: string[]; wait: number; playwright: string; channel: string | null }}
 */
export function parseArgs(argv) {
  /** @type {Record<string, string>} */
  const got = {};
  const NAMES = new Set(["--base", "--out", "--finding", "--issue", "--learn", "--pages", "--wait", "--playwright", "--channel"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") return { help: true };
    const eq = a.indexOf("=");
    const name = eq > 0 ? a.slice(0, eq) : a;
    if (!NAMES.has(name)) throw new UsageError(`unknown argument ${a}`);
    const value = eq > 0 ? a.slice(eq + 1) : argv[++i];
    if (value === undefined || value === "" || (eq < 0 && value.startsWith("--"))) throw new UsageError(`${name} needs a value`);
    if (name in got) throw new UsageError(`${name} given twice`);
    got[name] = value;
  }
  if (!got["--base"]) throw new UsageError("--base is required");
  if (!got["--out"]) throw new UsageError("--out is required");
  let base;
  try {
    base = new URL(got["--base"]);
  } catch {
    throw new UsageError(`--base ${got["--base"]} is not a URL`);
  }
  if (base.protocol !== "http:" && base.protocol !== "https:") throw new UsageError(`--base must be http or https, not ${base.protocol}`);
  if (base.username || base.password || base.search || base.hash || base.pathname !== "/") {
    throw new UsageError(`--base must be an origin such as http://localhost:3000, not ${got["--base"]}`);
  }
  const finding = got["--finding"] ?? null;
  if (finding !== null && !FINDING_ID.test(finding)) throw new UsageError(`--finding must be a finding id such as bio-2026-0143, not ${finding}`);
  const issue = got["--issue"] ?? null;
  if (issue !== null && !ISSUE_ID.test(issue)) throw new UsageError(`--issue must be an issue id such as 2026-10-31 or 2026-so-far, not ${issue}`);
  const learn = got["--learn"] ?? null;
  if (learn !== null && !LEARN_ID.test(learn)) throw new UsageError(`--learn must be a Learn piece id such as how-an-ai-found-a-protein, not ${learn}`);
  let pages = PAGES.map((p) => p.name);
  if (got["--pages"] !== undefined) {
    const named = got["--pages"].split(",");
    for (const name of named) if (!PAGES.some((p) => p.name === name)) throw new UsageError(`--pages names ${JSON.stringify(name)}, which is not a page (pages: ${PAGES.map((p) => p.name).join(", ")})`);
    if (new Set(named).size !== named.length) throw new UsageError(`--pages names a page twice: ${got["--pages"]}`);
    pages = PAGES.map((p) => p.name).filter((name) => named.includes(name)); // always shot in PAGES order
  }
  const wait = got["--wait"] === undefined ? DEFAULT_WAIT_SECONDS : Number(got["--wait"]);
  if (!Number.isFinite(wait) || wait <= 0) throw new UsageError(`--wait must be a number of seconds above 0, not ${got["--wait"]}`);
  const playwright = path.resolve(got["--playwright"] ?? TOOLS_PACKAGE);
  const channelArg = got["--channel"] ?? "chrome";
  const channel = channelArg === "none" ? null : channelArg;
  return { help: false, base, out: path.resolve(got["--out"]), finding, issue, learn, pages, wait, playwright, channel };
}

/** The records a list of page names needs chosen: a subset of "finding", "issue" and "learn", in that order. */
export function recordsNeeded(names) {
  return Object.keys(RECORDS).filter((kind) => PAGES.some((p) => names.includes(p.name) && p.path.includes(`{${kind}}`)));
}

/**
 * The pages to shoot, `{ name, path }` for each of PAGES named in `names` (default all), with each record's id filled in from `ids`
 * (`{ finding, issue, learn }`; one a page does not use may be left out).
 */
export function pagesFor(ids, names = PAGES.map((p) => p.name)) {
  return PAGES.filter((p) => names.includes(p.name)).map((p) => ({
    name: p.name,
    path: p.path.replace("{finding}", ids.finding ?? "").replace("{issue}", ids.issue ?? "").replace("{learn}", ids.learn ?? ""),
  }));
}

/** The one-time setup line every setup message ends with. */
export function setupHint(pkg = TOOLS_PACKAGE) {
  const dir = path.dirname(pkg);
  return `One-time setup, ${SETUP_STEP}: /opt/homebrew/bin/npm install --prefix ${dir} ${MODULE}, driving Kobol's Google Chrome; nothing goes into the project's dependencies.`;
}

/** playwright-core from beside `pkg`, or a SetupError naming the setup step. */
export function loadPlaywright(pkg = TOOLS_PACKAGE) {
  const dir = path.dirname(pkg);
  if (!fs.existsSync(dir)) throw new SetupError(`${MODULE} is not installed: there is no ${dir}. ${setupHint(pkg)}`);
  let mod;
  try {
    mod = createRequire(pkg)(MODULE);
  } catch (e) {
    const why = e && typeof e === "object" && "code" in e && e.code === "MODULE_NOT_FOUND" ? "not found" : String(e instanceof Error ? e.message : e).split("\n")[0];
    throw new SetupError(`cannot load ${MODULE} from ${dir} (${why}). ${setupHint(pkg)}`);
  }
  if (!mod || !mod.chromium || typeof mod.chromium.launch !== "function") throw new SetupError(`${MODULE} from ${dir} has no chromium.launch. ${setupHint(pkg)}`);
  return mod;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls `base` until it answers 200; throws with the last answer after `seconds`. */
export async function waitFor200(base, seconds, log = () => {}) {
  const end = Date.now() + seconds * 1000;
  let last = "no answer";
  let said = false;
  for (;;) {
    try {
      const res = await fetch(base, { signal: AbortSignal.timeout(5000), redirect: "manual" });
      await res.body?.cancel();
      if (res.status === 200) return;
      last = `HTTP ${res.status}`;
    } catch (e) {
      const cause = e && typeof e === "object" && "cause" in e && e.cause && typeof e.cause === "object" && "code" in e.cause ? e.cause.code : null;
      last = cause ? String(cause) : e instanceof Error ? e.name : String(e);
    }
    if (Date.now() >= end) throw new Error(`${base.href} did not answer 200 within ${seconds} s (last: ${last})`);
    if (!said) {
      log(`screenshots: waiting for ${base.href} to answer 200 (${last})`);
      said = true;
    }
    await sleep(500);
  }
}

/** The first id a page links to under `/<prefix>/` (`href="/findings/<id>"`) that matches `pattern`, or null. */
function firstLinkId(html, prefix, pattern) {
  for (const m of html.matchAll(new RegExp(`href="/${prefix}/([^"#?]+)"`, "g"))) if (pattern.test(m[1])) return m[1];
  return null;
}

/** The first finding id a page of the site links to (`href="/findings/<id>"`), or null. */
export function firstFindingId(html) {
  return firstLinkId(html, RECORDS.finding.prefix, FINDING_ID);
}

/** The newest weekly issue a page links to, or null: the first `/issues/<id>` link with a date for its id (the /issues page lists every issue newest first, a special one too). */
export function firstIssueId(html) {
  return firstLinkId(html, RECORDS.issue.prefix, WEEKLY_ISSUE_ID);
}

/** The first Learn piece a page links to (`href="/learn/<id>"`), or null. */
export function firstLearnId(html) {
  return firstLinkId(html, RECORDS.learn.prefix, LEARN_ID);
}

const FIRST_OF = { finding: firstFindingId, issue: firstIssueId, learn: firstLearnId };

/**
 * The record of `kind` ("finding", "issue" or "learn") to shoot: the id given, else the first one the kind's list page links to (`RECORDS`). Reads the
 * list page over plain HTTP, before the browser starts, so a build with none ends with a SetupError naming the way out and no browser left running.
 */
export async function chooseRecord(base, kind, given) {
  if (given) return given;
  const { list, flag, noun } = RECORDS[kind];
  const url = new URL(list, base);
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: "manual" });
  } catch (e) {
    throw new SetupError(`cannot read ${url.href} to find ${noun === "issue" ? "an" : "a"} ${noun} (${e instanceof Error ? e.message : String(e)}): pass ${flag} <id>`);
  }
  const body = await res.text();
  if (res.status !== 200) throw new SetupError(`${url.href} answered ${res.status}, so no ${noun} could be chosen: pass ${flag} <id>`);
  const id = FIRST_OF[kind](body);
  if (id === null) throw new SetupError(`${url.href} links to no ${kind === "issue" ? "weekly issue" : noun}, so none could be chosen: pass ${flag} <id>`);
  return id;
}

/** The finding to shoot: `--finding`, else the first finding the Ledger links to (`chooseRecord()`). */
export function chooseFinding(base, given) {
  return chooseRecord(base, "finding", given);
}

/** Launches the browser, or a SetupError naming Chrome and the setup step. */
export async function launch(playwright, channel, pkg = TOOLS_PACKAGE) {
  try {
    return await playwright.chromium.launch(channel ? { channel, headless: true } : { headless: true });
  } catch (e) {
    const first = String(e instanceof Error ? e.message : e).split("\n").find((l) => l.trim()) ?? "unknown error";
    const which = channel === "chrome" ? "Google Chrome" : channel ? `the ${channel} browser` : "its own browser";
    throw new SetupError(`${MODULE} could not start ${which}${channel ? ` (channel "${channel}")` : ""}: ${first.trim()}. ${setupHint(pkg)}`);
  }
}

/**
 * Shoots every page of `pages` at every width; returns the files written. A page answering anything but 200 stops the run at once; an
 * uncaught page error is collected, every image is still written, and then the run throws, so a broken client component (StaleBanner,
 * TabBar) fails it (exit 1).
 */
export async function shoot(browser, base, out, pages, log = console.log) {
  fs.mkdirSync(out, { recursive: true });
  const blocked = new Set();
  const problems = [];
  const files = [];
  for (const width of WIDTHS) {
    const mobile = width < 768;
    const context = await browser.newContext({
      viewport: { width, height: HEIGHTS[width] },
      deviceScaleFactor: SCALE,
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: "reduce",
      serviceWorkers: "block",
      locale: "en-US",
      timezoneId: "Asia/Taipei",
    });
    try {
      // No network but --base: every other request is aborted and named at the end.
      await context.route("**/*", (route) => {
        const url = route.request().url();
        let origin = null;
        try {
          origin = new URL(url).origin;
        } catch {}
        if (origin === base.origin) return route.continue();
        blocked.add(origin ?? url.slice(0, 40));
        return route.abort("blockedbyclient");
      });
      const page = await context.newPage();
      let current = "";
      page.on("pageerror", (err) => problems.push(`${current} at ${width} px: ${String(err && err.message ? err.message : err).split("\n")[0]}`));
      for (const p of pages) {
        current = p.path;
        const url = new URL(p.path, base).href;
        const res = await page.goto(url, { waitUntil: "networkidle", timeout: PAGE_TIMEOUT_MS });
        const status = res ? res.status() : null;
        if (status !== 200) throw new Error(`${p.path} answered ${status ?? "nothing"} at ${width} px, not 200`);
        await page.evaluate(() => document.fonts.ready.then(() => true));
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        const tall = height * SCALE > MAX_DEVICE_HEIGHT;
        const file = path.join(out, `${p.name}-${width}.png`);
        await page.screenshot({ path: file, fullPage: true, animations: "disabled", caret: "hide", ...(tall ? { scale: "css" } : {}) });
        files.push(file);
        log(`screenshots: wrote ${file}${tall ? ` (at 1x: the page is ${height} px tall)` : ""}`);
      }
    } finally {
      await context.close();
    }
  }
  if (blocked.size > 0) log(`screenshots: blocked requests to ${[...blocked].sort().join(", ")} (only ${base.origin} is allowed)`);
  if (problems.length > 0) {
    const n = problems.length;
    throw new Error(`${n} uncaught page error${n === 1 ? "" : "s"}, so the run fails (the ${files.length} images were written):\n${problems.map((l) => `  ${l}`).join("\n")}`);
  }
  return files;
}

/** The CLI. */
export async function main(argv = process.argv.slice(2), log = console.log, err = console.error) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    if (e instanceof UsageError) {
      err(`screenshots: ${e.message}\n\n${USAGE}`);
      return 2;
    }
    throw e;
  }
  if (opts.help) {
    log(USAGE);
    return 0;
  }
  let browser = null;
  try {
    const playwright = loadPlaywright(opts.playwright);
    await waitFor200(opts.base, opts.wait, log);
    const ids = {};
    for (const kind of recordsNeeded(opts.pages)) {
      ids[kind] = await chooseRecord(opts.base, kind, opts[kind]);
      log(`screenshots: the ${RECORDS[kind].noun} is ${ids[kind]}${opts[kind] ? "" : ` (${RECORDS[kind].rule})`}`);
    }
    browser = await launch(playwright, opts.channel, opts.playwright);
    const files = await shoot(browser, opts.base, opts.out, pagesFor(ids, opts.pages), log);
    log(`screenshots: ${files.length} screenshots in ${opts.out}`);
    return 0;
  } catch (e) {
    err(`screenshots: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().then((code) => { process.exitCode = code; });
