// R1's config (SPEC §4.11 "post-hosts.json" and "Reading an older config", §5.10 "Settings", and the list of what R1 changed in
// §0.4 rows 620 to 675): config/post-hosts.json and its loader checks, the `route` and `deny_paths` keys of config/checkers.json,
// `rules_v05_from` and the two check speed settings of config/run.json, Terence Tao's blog moving to the pages list, and
// `loadConfig(dir, { replay: true })`.
// The pre-R1 config tree the replay tests read is built here from the real files (no git at test time).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CONFIG_DIR, CONFIG_FILES, ConfigError, configIssues, loadConfig, REPLAY_POST_HOSTS, rulesV05From, validateConfig } from "@/lib/config";
import type { ConfigFiles, ConfigIssue } from "@/lib/config";
import { sha256Hex } from "@/lib/json";
import { checkerFor, isPrimary, primaryKindsFor } from "@/lib/primary";
import {
  Checker, CheckersFile, CheckersFileReplay, CHECK_SPEED_MIN_CASES_SEED, CHECK_SPEED_WEEKS_SEED, PostHostsFile, PostPage, PostPlatform, Publisher, RunFile,
  RunFileReplay,
} from "@/lib/schema/config";
import { RUNG_ROUTES } from "@/lib/vocab";
import { expectIssue, expectMutationFails, expectValid } from "./helpers/zod-issues";

const root = path.join(__dirname, "..");
const configDir = path.join(root, CONFIG_DIR);
const text = (file: string): string => fs.readFileSync(path.join(configDir, file), "utf8");
const raw = (file: string): any => JSON.parse(text(file));
const SEED = loadConfig(configDir);

const temps: string[] = [];
afterAll(() => {
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

type Files = Record<string, any>;
interface TreeOptions {
  /** Changes the parsed JSON files, by file name, before they are written. */
  edit?: (files: Files) => void;
  /** Files that are not written. */
  missing?: string[];
}

/** A temporary folder with a copy of config/ (under the system's temp folder, never inside the repo), edited as `opts` says. */
function tree(opts: TreeOptions = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ut-config-r1-"));
  temps.push(dir);
  const files: Files = {};
  for (const file of Object.values(CONFIG_FILES)) if (file.endsWith(".json")) files[file] = raw(file);
  opts.edit?.(files);
  for (const file of Object.values(CONFIG_FILES)) {
    if (opts.missing?.includes(file)) continue;
    const body = file in files ? `${JSON.stringify(files[file], null, 2)}\n` : text(file);
    fs.writeFileSync(path.join(dir, file), body);
  }
  return dir;
}

/** The config tree of a commit before R1: no post-hosts.json, no rules_v05_from or check speed keys, checkers without route or deny_paths, and Terence Tao's blog a reaction source. */
function preR1(opts: { keepRules?: boolean } = {}): string {
  return tree({
    missing: ["post-hosts.json"],
    edit: (f) => {
      if (opts.keepRules !== true) delete f["run.json"].rules_v05_from;
      delete f["run.json"].pace.check_speed_weeks;
      delete f["run.json"].pace.check_speed_min_cases;
      for (const c of f["checkers.json"].checkers) {
        delete c.route;
        delete c.deny_paths;
      }
      f["source-tiers.json"].reaction_sources.push({ id: "terence-tao", name: "Terence Tao's blog", hosts: ["terrytao.wordpress.com"], paths: ["/"] });
    },
  });
}

const issuesFor = (opts: TreeOptions): ConfigIssue[] => configIssues(tree(opts));
const here = (file: string, inside = ""): string => `${CONFIG_DIR}/${file}${inside ? `: ${inside}` : ""}`;

function parsedSeed(): ConfigFiles {
  return structuredClone(SEED) as ConfigFiles;
}
function crossFile(edit: (c: ConfigFiles) => void): ConfigIssue[] {
  const c = parsedSeed();
  edit(c);
  return validateConfig(c);
}
function expectFound(issues: ConfigIssue[], code: string, where: string, part?: string): ConfigIssue {
  const hit = issues.find((i) => i.code === code && i.path === where && (part === undefined || i.message.includes(part)));
  expect(hit, `expected ${code} at ${where}, got ${JSON.stringify(issues.map((i) => [i.code, i.path, i.message]))}`).toBeDefined();
  return hit!;
}

// ── The seeds ────────────────────────────────────────────────────────────────────────────────────

describe("the R1 seeds (SPEC §4.3, §5.10, Appendix B)", () => {
  it("post-hosts.json holds the three platforms and the one page of the spec's table, and prints as its schema orders it", () => {
    expect(raw("post-hosts.json")).toEqual({
      schema_version: 1,
      platforms: [
        { id: "bluesky", name: "Bluesky", hosts: ["bsky.app"], paths: ["/profile/"], exact_hosts: [], deny_paths: [] },
        { id: "mathstodon", name: "Mathstodon", hosts: ["mathstodon.xyz"], paths: ["/@"], exact_hosts: [], deny_paths: [] },
        {
          id: "x", name: "X", hosts: ["x.com", "twitter.com"], paths: ["/"],
          exact_hosts: ["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"],
          deny_paths: [
            "/i/", "/search/", "/hashtag/", "/intent/", "/home/", "/explore/", "/login/", "/logout/", "/signup/", "/messages/", "/settings/",
            "/compose/", "/notifications/", "/share/", "/tos/", "/privacy/",
          ],
        },
      ],
      pages: [{ id: "terence-tao", name: "Terence Tao's blog", hosts: ["terrytao.wordpress.com"], paths: ["/"], deny_paths: ["/wp-login.php", "/wp-admin/"] }],
    });
    expect("version" in raw("post-hosts.json")).toBe(false);
    expect(Object.keys(raw("post-hosts.json"))).toEqual(["schema_version", "platforms", "pages"]);
    expect(`${JSON.stringify(raw("post-hosts.json"), null, 2)}\n`).toBe(text("post-hosts.json"));
    expectValid(PostHostsFile, raw("post-hosts.json"));
  });

  it("checkers.json: machine_proof on the two Lean entries, curator on the other checked entries, null on the regulators and ClinicalTrials.gov", () => {
    const routes = Object.fromEntries(SEED.checkers.checkers.map((c) => [c.id, c.route]));
    expect(routes["lean-mathlib-repo"]).toBe("machine_proof");
    expect(routes["lean-mathlib-docs"]).toBe("machine_proof");
    for (const c of SEED.checkers.checkers) {
      if (c.id.startsWith("lean-mathlib")) continue;
      expect(c.route, c.id).toBe(c.rungs.includes("checked") ? "curator" : null);
    }
    for (const id of ["fda", "ema", "taiwan-fda", "pmda", "clinicaltrials-gov-results"]) expect(routes[id], id).toBeNull();
    for (const id of ["erdosproblems", "erdosproblems-data", "nobel-prize", "breakthrough-prize", "fields-medal", "abel-prize", "wolf-prize", "kavli-prize", "lasker-awards", "vesuvius-challenge", "casp"]) {
      expect(routes[id], id).toBe("curator");
    }
  });

  it("checkers.json: the deny_paths of the spec, and [] on every other entry", () => {
    const deny = Object.fromEntries(SEED.checkers.checkers.map((c) => [c.id, c.deny_paths]));
    expect(deny["erdosproblems"]).toEqual(["/forum/"]);
    expect(deny["erdosproblems-data"]).toEqual(["/issues/", "/pull/", "/pulls/", "/discussions/", "/compare/", "/tree/", "/commit/"]);
    expect(deny["lean-mathlib-repo"]).toEqual(["/issues/", "/pull/", "/pulls/", "/discussions/", "/compare/"]);
    for (const c of SEED.checkers.checkers) if (!["erdosproblems", "erdosproblems-data", "lean-mathlib-repo"].includes(c.id)) expect(c.deny_paths, c.id).toEqual([]);
  });

  it("source-tiers.json keeps every reaction source but terence-tao, which is a post page now", () => {
    expect(raw("source-tiers.json").reaction_sources.map((r: any) => r.id)).toEqual(["smc", "scimex"]);
    expect(SEED.postHosts.pages.map((p) => p.id)).toEqual(["terence-tao"]);
  });

  it("run.json holds rules_v05_from beside schema_version, provisionally 2026-12-10, and the two check speed settings after hold_after_days", () => {
    const run = raw("run.json");
    expect(Object.keys(run).slice(0, 3)).toEqual(["schema_version", "rules_v05_from", "site"]);
    expect(run.rules_v05_from).toBe("2026-12-10");
    expect(run.pace).toEqual({ window_weeks: 13, provisional_weeks: 8, min_cases: 30, min_ratio: 1.25, hold_after_days: 182, check_speed_weeks: 52, check_speed_min_cases: 5 });
    expect([CHECK_SPEED_WEEKS_SEED, CHECK_SPEED_MIN_CASES_SEED]).toEqual([52, 5]);
    expect(rulesV05From(SEED)).toBe("2026-12-10");
    expect(SEED.run.pace.check_speed_weeks).toBe(52);
    expect(SEED.run.pace.check_speed_min_cases).toBe(5);
  });

  it("the stored citations of the wiki page, and every stored checker source, still pass the URL test for checker", () => {
    const wiki = "https://github.com/teorth/erdosproblems/wiki/AI-contributions-to-Erd%C5%91s-problems";
    expect(isPrimary(wiki, "checker", SEED)).toBe(true);
    expect(checkerFor(wiki, SEED)?.id).toBe("erdosproblems-data");
    let seen = 0;
    for (const dir of ["seed/ledger", "fixtures/site-content/findings", "content/findings"]) {
      const folder = path.join(root, dir);
      if (!fs.existsSync(folder)) continue;
      for (const file of fs.readdirSync(folder).filter((f) => f.endsWith(".json"))) {
        const finding = JSON.parse(fs.readFileSync(path.join(folder, file), "utf8"));
        for (const s of finding.sources ?? []) {
          if (s.kind !== "checker") continue;
          seen += 1;
          expect(isPrimary(s.url, "checker", SEED), `${dir}/${file} ${s.url}`).toBe(true);
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});

// ── post-hosts.json: the schema ──────────────────────────────────────────────────────────────────

describe("PostHostsFile", () => {
  const file = (): any => raw("post-hosts.json");

  it("needs every key in every object and refuses one it does not know", () => {
    expectValid(PostHostsFile, file());
    for (const key of ["schema_version", "platforms", "pages"]) expectMutationFails(PostHostsFile, file(), (f) => { delete f[key]; }, key);
    expectMutationFails(PostHostsFile, file(), (f) => { f.version = 1; }, "", "Unrecognized key");
    for (const key of ["id", "name", "hosts", "paths", "exact_hosts", "deny_paths"]) {
      expectMutationFails(PostHostsFile, file(), (f) => { delete f.platforms[0][key]; }, `platforms.0.${key}`);
    }
    for (const key of ["id", "name", "hosts", "paths", "deny_paths"]) expectMutationFails(PostHostsFile, file(), (f) => { delete f.pages[0][key]; }, `pages.0.${key}`);
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[0].extra = 1; }, "platforms.0", "Unrecognized key");
    expect(Object.keys(PostPlatform.shape)).toEqual(["id", "name", "hosts", "paths", "exact_hosts", "deny_paths"]);
    expect(Object.keys(PostPage.shape)).toEqual(["id", "name", "hosts", "paths", "deny_paths"]);
  });

  it("is schema_version 1, and may hold no platform and no page", () => {
    expectMutationFails(PostHostsFile, file(), (f) => { f.schema_version = 2; }, "schema_version");
    expectValid(PostHostsFile, REPLAY_POST_HOSTS);
  });

  it("finding 5: exact_hosts names hosts of the entry or under one, each once in the form of a host, and may be empty", () => {
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[2].exact_hosts = ["x.com", "x.com"]; }, "platforms.2.exact_hosts.1", "already used");
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[2].exact_hosts = ["Help.x.com"]; }, "platforms.2.exact_hosts.0");
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[2].exact_hosts = ["example.org"]; }, "platforms.2.exact_hosts.0", "under none of the entry's hosts");
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[2].exact_hosts = ["notx.com"]; }, "platforms.2.exact_hosts.0", "under none of the entry's hosts");
    expectValid(PostHostsFile, (() => { const f = file(); f.platforms[2].exact_hosts = []; return f; })());
    expectValid(PostHostsFile, (() => { const f = file(); f.platforms[2].exact_hosts = ["x.com", "mobile.x.com"]; return f; })());
    expectMutationFails(PostHostsFile, file(), (f) => { f.pages[0].deny_paths = ["wp-login.php"]; }, "pages.0.deny_paths.0");
  });

  it("holds each id once across platforms and pages, and an id in the form of a config id", () => {
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[1].id = f.platforms[0].id; }, "platforms.1.id", "already used");
    expectMutationFails(PostHostsFile, file(), (f) => { f.pages[0].id = "bluesky"; }, "pages.0.id", "already used");
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[0].id = "Bluesky"; }, "platforms.0.id");
  });

  it("holds lower-case hosts, paths that start with /, no empty host or path list, and no repeated entry", () => {
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[0].hosts = ["Bsky.app"]; }, "platforms.0.hosts.0");
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[0].hosts = ["https://bsky.app"]; }, "platforms.0.hosts.0");
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[0].hosts = []; }, "platforms.0.hosts");
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[0].paths = ["profile/"]; }, "platforms.0.paths.0");
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[0].paths = []; }, "platforms.0.paths");
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[2].deny_paths = ["i/"]; }, "platforms.2.deny_paths.0");
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[2].deny_paths = ["/i/?x=1"]; }, "platforms.2.deny_paths.0");
    expectMutationFails(PostHostsFile, file(), (f) => { f.platforms[2].deny_paths = ["/i/", "/i/"]; }, "platforms.2.deny_paths.1", "already used");
    expectMutationFails(PostHostsFile, file(), (f) => { f.pages[0].hosts = ["Terrytao.wordpress.com"]; }, "pages.0.hosts.0");
    expectMutationFails(PostHostsFile, file(), (f) => { f.pages[0].paths = ["blog"]; }, "pages.0.paths.0");
  });
});

// ── The loader and its checks ────────────────────────────────────────────────────────────────────

describe("loadConfig() and post-hosts.json (SPEC §4.11, `loadConfig()`)", () => {
  it("loads the seed, and lists post-hosts.json among the files", () => {
    expect(configIssues(configDir)).toEqual([]);
    expect(CONFIG_FILES.postHosts).toBe("post-hosts.json");
    expect(SEED.postHosts.platforms.map((p) => p.id)).toEqual(["bluesky", "mathstodon", "x"]);
    expect(SEED.sha256.postHosts).toBe(sha256Hex(fs.readFileSync(path.join(configDir, "post-hosts.json"))));
    expect(SEED.index.allowedHosts.has("bsky.app") && SEED.index.allowedHosts.has("terrytao.wordpress.com")).toBe(true);
  });

  it("CONFIG_FILE: a config folder without post-hosts.json fails the strict load, and says which file", () => {
    const found = issuesFor({ missing: ["post-hosts.json"] });
    expect(found).toHaveLength(1);
    expectFound(found, "CONFIG_FILE", here("post-hosts.json"), "File is missing.");
    expect(() => loadConfig(tree({ missing: ["post-hosts.json"] }))).toThrow(ConfigError);
  });

  it("CONFIG_FILE: a post-hosts.json that does not parse", () => {
    const dir = tree();
    fs.writeFileSync(path.join(dir, "post-hosts.json"), "{");
    expectFound(configIssues(dir), "CONFIG_FILE", here("post-hosts.json"), "Does not parse");
  });

  it("CONFIG_SCHEMA: a bad entry is found at its place in the file", () => {
    const found = issuesFor({ edit: (f) => { f["post-hosts.json"].platforms[0].hosts = ["Bsky.app"]; f["post-hosts.json"].platforms[1].paths = ["@"]; } });
    expectFound(found, "CONFIG_SCHEMA", here("post-hosts.json", "platforms[0].hosts[0]"));
    expectFound(found, "CONFIG_SCHEMA", here("post-hosts.json", "platforms[1].paths[0]"));
    expectFound(issuesFor({ edit: (f) => { f["post-hosts.json"].pages[0].id = "x"; } }), "CONFIG_SCHEMA", here("post-hosts.json", "pages[0].id"), "already used");
    expectFound(issuesFor({ edit: (f) => { delete f["post-hosts.json"].platforms[0].deny_paths; } }), "CONFIG_SCHEMA", here("post-hosts.json", "platforms[0].deny_paths"));
  });

  it("CONFIG_SCHEMA: a pages entry on a host statement_suffixes lists may not list /, by suffix, host or host with path", () => {
    const page = (host: string, paths: string[]) => ({ id: "a-page", name: "A page", hosts: [host], paths, deny_paths: [] });
    const withPage = (host: string, paths: string[]) => crossFile((c) => { c.postHosts.pages.push(page(host, paths)); });
    const at = (i: number) => here("post-hosts.json", `pages[${i}].paths[0]`);
    // a suffix entry (.edu), a host entry (mpg.de) and a host with a path (cell.com/newsroom)
    expectFound(withPage("www.math.example.edu", ["/"]), "CONFIG_SCHEMA", at(1), "never \"/\"");
    expectFound(withPage("www.mpg.de", ["/"]), "CONFIG_SCHEMA", at(1), "mpg.de");
    expectFound(withPage("cell.com", ["/"]), "CONFIG_SCHEMA", at(1), "cell.com/newsroom");
    // a person's own path prefix passes, on all three
    expect(withPage("www.math.example.edu", ["/~someone/"])).toEqual([]);
    expect(withPage("www.mpg.de", ["/people/someone/"])).toEqual([]);
    expect(withPage("cell.com", ["/people/someone/"])).toEqual([]);
    // a host with a path: a page path under the listed press path fails too, and the rest of the host passes
    expectFound(withPage("cell.com", ["/newsroom/someone/"]), "CONFIG_SCHEMA", at(1), "/newsroom/someone/");
    // a host no statement entry lists may use /
    expect(withPage("someone.example.org", ["/"])).toEqual([]);
    // the real seed's page is on none of them
    expect(crossFile(() => {})).toEqual([]);
  });

  it("CONFIG_SCHEMA: a host a resolver or registry names cannot be a pages entry", () => {
    for (const host of ["doi.org", "www.doi.org", "pubmed.ncbi.nlm.nih.gov", "github.com", "huggingface.co"]) {
      const found = crossFile((c) => { c.postHosts.pages.push({ id: "a-page", name: "A page", hosts: [host], paths: ["/people/someone/"], deny_paths: [] }); });
      expectFound(found, "CONFIG_SCHEMA", here("post-hosts.json", "pages[1].hosts[0]"), "resolver or registry");
    }
    // a platform is not held to it by the spec
    expect(crossFile((c) => { c.postHosts.platforms.push({ id: "a-forum", name: "A forum", hosts: ["forum.example.org"], paths: ["/"], exact_hosts: [], deny_paths: [] }); })).toEqual([]);
  });

  it("CONFIG_BLOCKED: a post platform or page on a blocked host, t.co first (X's link wrapper), is found", () => {
    for (const host of ["t.co", "bit.ly", "lnkd.in", "web.archive.org"]) {
      const found = crossFile((c) => { c.postHosts.platforms.push({ id: "a-wrapper", name: "A wrapper", hosts: [host], paths: ["/"], exact_hosts: [], deny_paths: [] }); });
      const hit = expectFound(found, "CONFIG_BLOCKED", here("post-hosts.json", "platforms[3].hosts[0]"));
      expect(hit.message).toContain("BLOCKED_HOSTS");
    }
    expectFound(
      crossFile((c) => { c.postHosts.pages.push({ id: "a-page", name: "A page", hosts: ["t.co"], paths: ["/x/"], deny_paths: [] }); }),
      "CONFIG_BLOCKED", here("post-hosts.json", "pages[1].hosts[0]"),
    );
    // none of the seeds is blocked
    expect(crossFile(() => {}).filter((i) => i.code === "CONFIG_BLOCKED")).toEqual([]);
  });

  it("CONFIG_CONFLICT: a press host an entry names is freed by a post platform or page that lists its paths, and conflicts without one", () => {
    const publisher = (c: ConfigFiles) => { c.sourceTiers.publishers[0]!.hosts.push("quantamagazine.org"); };
    const conflicts = (edit: (c: ConfigFiles) => void) => crossFile((c) => { publisher(c); edit(c); }).filter((i) => i.code === "CONFIG_CONFLICT");
    expect(conflicts(() => {}).length).toBeGreaterThan(0);
    expect(conflicts((c) => { c.postHosts.platforms.push({ id: "a-forum", name: "A forum", hosts: ["quantamagazine.org"], paths: ["/"], exact_hosts: [], deny_paths: [] }); })).toEqual([]);
    expect(conflicts((c) => { c.postHosts.pages.push({ id: "a-page", name: "A page", hosts: ["quantamagazine.org"], paths: ["/"], deny_paths: [] }); })).toEqual([]);
    // only for the paths it lists
    expect(conflicts((c) => { c.postHosts.platforms.push({ id: "a-forum", name: "A forum", hosts: ["quantamagazine.org"], paths: ["/people/"], exact_hosts: [], deny_paths: [] }); }).length).toBeGreaterThan(0);
    // and the seed's own platforms on press hosts (x.com, twitter.com, bsky.app, terrytao.wordpress.com) conflict with nothing
    expect(crossFile(() => {}).filter((i) => i.code === "CONFIG_CONFLICT")).toEqual([]);
    // take the page away and the host conflicts, as it did when the page was a reaction source
    const tao = crossFile((c) => {
      c.postHosts.pages = [];
      c.sourceTiers.publishers[0]!.hosts.push("terrytao.wordpress.com");
    }).filter((i) => i.code === "CONFIG_CONFLICT");
    expect(tao).toHaveLength(1);
  });

  it("CONFIG_REF: a platform's name that holds a hype word HYPE_WORDS does not mask first is found", () => {
    const found = crossFile((c) => { c.postHosts.platforms[0]!.name = "Revolutionary Skies"; });
    expectFound(found, "CONFIG_REF", here("post-hosts.json", "platforms[0].name"), "revolutionary");
    expect(crossFile((c) => { c.postHosts.platforms[0]!.name = "Skies"; })).toEqual([]);
  });
});

// ── checkers.json ────────────────────────────────────────────────────────────────────────────────

describe("CheckersFile: route and deny_paths (SPEC §4.11)", () => {
  const file = (): any => raw("checkers.json");

  it("needs route and deny_paths on every entry, in the order id, name, hosts, paths, rungs, deny_paths, route", () => {
    expectValid(CheckersFile, file());
    expect(Object.keys(Checker.shape)).toEqual(["id", "name", "hosts", "paths", "rungs", "deny_paths", "route"]);
    expectMutationFails(CheckersFile, file(), (f) => { delete f.checkers[0].deny_paths; }, "checkers.0.deny_paths");
    expectMutationFails(CheckersFile, file(), (f) => { delete f.checkers[0].route; }, "checkers.0.route");
    expectMutationFails(CheckersFile, file(), (f) => { f.checkers[3].route = undefined; }, "checkers.3.route");
  });

  it("route is a route of the vocabulary, or null; a checker that can give checked has one", () => {
    for (const route of ["machine_proof", "curator"]) {
      const f = file();
      f.checkers[0].route = route;
      expectValid(CheckersFile, f);
    }
    expectMutationFails(CheckersFile, file(), (f) => { f.checkers[0].route = "peerReview"; }, "checkers.0.route");
    expectMutationFails(CheckersFile, file(), (f) => { f.checkers[0].route = ""; }, "checkers.0.route");
    expectMutationFails(CheckersFile, file(), (f) => { f.checkers[0].route = null; }, "checkers.0.route", "needs a route");
    expect(RUNG_ROUTES).toContain("machine_proof");
  });

  it("a route is one of a rung the checker can give: not a Checked route on a regulator, not a Confirmed route on a Checked-only checker", () => {
    const regulator = file().checkers.findIndex((c: any) => c.id === "fda");
    expectMutationFails(CheckersFile, file(), (f) => { f.checkers[regulator].route = "curator"; }, `checkers.${regulator}.route`, "none of this checker's rungs");
    expectMutationFails(CheckersFile, file(), (f) => { f.checkers[0].route = "trial"; }, "checkers.0.route", "none of this checker's rungs");
    // a checker that gives Confirmed may name a Confirmed route
    const trials = file().checkers.findIndex((c: any) => c.id === "clinicaltrials-gov-results");
    const f = file();
    f.checkers[trials].route = "trial";
    expectValid(CheckersFile, f);
  });

  it("deny_paths are path prefixes that start with /, each once, and may be empty", () => {
    expectMutationFails(CheckersFile, file(), (f) => { f.checkers[0].deny_paths = ["forum/"]; }, "checkers.0.deny_paths.0");
    expectMutationFails(CheckersFile, file(), (f) => { f.checkers[0].deny_paths = ["/forum/", "/forum/"]; }, "checkers.0.deny_paths.1", "already used");
    expectMutationFails(CheckersFile, file(), (f) => { f.checkers[0].deny_paths = ["/forum/#x"]; }, "checkers.0.deny_paths.0");
    const f = file();
    f.checkers[0].deny_paths = [];
    expectValid(CheckersFile, f);
  });

  it("the replay form reads an entry without route as curator and without deny_paths as [], and leaves a given value alone", () => {
    const old = file();
    for (const c of old.checkers) {
      delete c.route;
      delete c.deny_paths;
    }
    expectIssue(CheckersFile, old, "checkers.0.route");
    expectIssue(CheckersFile, old, "checkers.0.deny_paths");
    const parsed = CheckersFileReplay.parse(old);
    for (const c of parsed.checkers) {
      expect(c.route, c.id).toBe("curator");
      expect(c.deny_paths, c.id).toEqual([]);
    }
    const given = CheckersFileReplay.parse(file());
    expect(given.checkers.find((c) => c.id === "fda")?.route).toBeNull();
    expect(given.checkers.find((c) => c.id === "lean-mathlib-repo")?.route).toBe("machine_proof");
    expect(given.checkers.find((c) => c.id === "erdosproblems")?.deny_paths).toEqual(["/forum/"]);
  });
});

describe("Publisher, Resolver and RegistryEntry may not list kind post", () => {
  it("a publisher that lists post is refused: only post-hosts.json gives it", () => {
    const publisher = raw("source-tiers.json").publishers.find((p: any) => p.type_field === null);
    expectValid(Publisher, publisher);
    expectMutationFails(Publisher, publisher, (p) => { p.kinds.push("post"); }, `kinds.${publisher.kinds.length}`, "post-hosts.json");
  });

  it("a resolver and a registry entry that list post are refused", () => {
    const tiers = raw("source-tiers.json");
    const t = tiers.registries.findIndex((r: any) => r.id === "zenodo");
    expect(issuesFor({ edit: (f) => { f["source-tiers.json"].registries[t].kinds.push("post"); } }).some((i) => i.path.includes(`registries[${t}].kinds`))).toBe(true);
    const r = tiers.resolvers.findIndex((x: any) => x.id === "pubmed");
    expect(issuesFor({ edit: (f) => { f["source-tiers.json"].resolvers[r].kinds.push("post"); } }).some((i) => i.path.includes(`resolvers[${r}].kinds`))).toBe(true);
  });
});

// ── run.json ─────────────────────────────────────────────────────────────────────────────────────

describe("RunFile: rules_v05_from and the check speed settings (SPEC §5.10)", () => {
  const run = (): any => raw("run.json");

  it("needs rules_v05_from and both pace keys, and reads rules_v05_from as a real calendar date", () => {
    expectValid(RunFile, run());
    expectMutationFails(RunFile, run(), (r) => { delete r.rules_v05_from; }, "rules_v05_from");
    expectMutationFails(RunFile, run(), (r) => { delete r.pace.check_speed_weeks; }, "pace.check_speed_weeks");
    expectMutationFails(RunFile, run(), (r) => { delete r.pace.check_speed_min_cases; }, "pace.check_speed_min_cases");
    expectMutationFails(RunFile, run(), (r) => { r.rules_v05_from = "2026-12-32"; }, "rules_v05_from");
    expectMutationFails(RunFile, run(), (r) => { r.rules_v05_from = "10 Dec 2026"; }, "rules_v05_from");
    expectMutationFails(RunFile, run(), (r) => { r.rules_v05_from = null; }, "rules_v05_from");
    expectMutationFails(RunFile, run(), (r) => { r.pace.check_speed_weeks = 0; }, "pace.check_speed_weeks");
    expectMutationFails(RunFile, run(), (r) => { r.pace.check_speed_weeks = 52.5; }, "pace.check_speed_weeks");
    expectMutationFails(RunFile, run(), (r) => { r.pace.check_speed_min_cases = -1; }, "pace.check_speed_min_cases");
    expectMutationFails(RunFile, run(), (r) => { r.pace.check_speed_min_cases = "5"; }, "pace.check_speed_min_cases");
  });

  it("the replay form leaves rules_v05_from out, reads the two settings as their seeds, and still checks the rest", () => {
    const old = run();
    delete old.rules_v05_from;
    delete old.pace.check_speed_weeks;
    delete old.pace.check_speed_min_cases;
    const parsed = RunFileReplay.parse(old);
    expect(parsed.rules_v05_from).toBeUndefined();
    expect(parsed.pace).toMatchObject({ check_speed_weeks: 52, check_speed_min_cases: 5 });
    expect(RunFileReplay.parse(run()).rules_v05_from).toBe("2026-12-10");
    expect(RunFileReplay.safeParse({ ...old, schedule: { ...old.schedule, start: "9:15" } }).success).toBe(false);
    expect(RunFileReplay.safeParse({ ...old, extra: 1 }).success).toBe(false);
    expectMutationFails(RunFileReplay, run(), (r) => { r.rules_v05_from = "not a date"; }, "rules_v05_from");
  });
});

// ── Replay ───────────────────────────────────────────────────────────────────────────────────────

describe("loadConfig(dir, { replay: true }) reads a config older than R1 (SPEC §4.11, \"Reading an older config\")", () => {
  it("a strict load of the pre-R1 tree fails with CONFIG_FILE for post-hosts.json (and the keys it lacks, CONFIG_SCHEMA)", () => {
    const dir = preR1();
    const found = configIssues(dir);
    expectFound(found, "CONFIG_FILE", here("post-hosts.json"), "File is missing.");
    expectFound(found, "CONFIG_SCHEMA", here("run.json", "pace.check_speed_weeks"));
    expectFound(found, "CONFIG_SCHEMA", here("run.json", "pace.check_speed_min_cases"));
    expectFound(found, "CONFIG_SCHEMA", here("checkers.json", "checkers[0].route"));
    expectFound(found, "CONFIG_SCHEMA", here("checkers.json", "checkers[0].deny_paths"));
    expect(() => loadConfig(dir)).toThrow(ConfigError);
    // a tree that lacks rules_v05_from alone fails on that key
    expectFound(issuesFor({ edit: (f) => { delete f["run.json"].rules_v05_from; } }), "CONFIG_SCHEMA", here("run.json", "rules_v05_from"), "Missing key");
    // the strict load of the tree that lacks only the file fails with that one code
    expect(issuesFor({ missing: ["post-hosts.json"] }).map((i) => i.code)).toEqual(["CONFIG_FILE"]);
  });

  it("a replay load of it gives each default", () => {
    const c = loadConfig(preR1(), { replay: true });
    expect(c.postHosts).toEqual({ schema_version: 1, platforms: [], pages: [] });
    expect(c.run.rules_v05_from).toBeUndefined();
    expect(rulesV05From(c)).toBeNull();
    expect(c.run.pace.check_speed_weeks).toBe(52);
    expect(c.run.pace.check_speed_min_cases).toBe(5);
    expect(c.checkers.checkers.length).toBe(SEED.checkers.checkers.length);
    for (const k of c.checkers.checkers) {
      expect(k.route, k.id).toBe("curator");
      expect(k.deny_paths, k.id).toEqual([]);
    }
    // every other file reads as it is
    expect(c.sourceTiers.reaction_sources.map((r) => r.id)).toEqual(["smc", "scimex", "terence-tao"]);
    expect(c.labs).toEqual(SEED.labs);
    expect(c.versions).toEqual(SEED.versions);
  });

  it("finding 5: a replay load reads a platform without exact_hosts and a page without deny_paths as [], and a strict load refuses them", () => {
    const old = (f: any): void => {
      for (const p of f["post-hosts.json"].platforms) delete p.exact_hosts;
      for (const p of f["post-hosts.json"].pages) delete p.deny_paths;
    };
    const dir = tree({ edit: old });
    const c = loadConfig(dir, { replay: true });
    for (const p of c.postHosts.platforms) expect(p.exact_hosts, p.id).toEqual([]);
    for (const p of c.postHosts.pages) expect(p.deny_paths, p.id).toEqual([]);
    expect(c.postHosts.platforms.find((p) => p.id === "x")?.deny_paths).toEqual(SEED.postHosts.platforms.find((p) => p.id === "x")?.deny_paths);
    expectFound(configIssues(dir), "CONFIG_SCHEMA", here("post-hosts.json", "platforms[0].exact_hosts"));
    expectFound(configIssues(dir), "CONFIG_SCHEMA", here("post-hosts.json", "pages[0].deny_paths"));
  });

  it("an absent post-hosts.json hashes as the default printed as the files are, and the other files as their bytes", () => {
    const c = loadConfig(preR1(), { replay: true });
    expect(c.sha256.postHosts).toBe(sha256Hex(`${JSON.stringify(REPLAY_POST_HOSTS, null, 2)}\n`));
    expect(c.sha256.labs).toBe(SEED.sha256.labs);
  });

  it("each default is its own: a given rules_v05_from, pace key, route, deny_paths and post-hosts.json are read as written", () => {
    const keep = loadConfig(preR1({ keepRules: true }), { replay: true });
    expect(keep.run.rules_v05_from).toBe("2026-12-10");
    expect(rulesV05From(keep)).toBe("2026-12-10");
    const given = loadConfig(tree({ edit: (f) => { f["run.json"].pace.check_speed_weeks = 26; f["run.json"].rules_v05_from = "2027-01-01"; } }), { replay: true });
    expect(given.run.pace.check_speed_weeks).toBe(26);
    expect(given.run.rules_v05_from).toBe("2027-01-01");
    expect(given.postHosts).toEqual(SEED.postHosts);
    expect(given.checkers.checkers.find((c) => c.id === "lean-mathlib-repo")?.route).toBe("machine_proof");
  });

  it("a replay load of the current config equals the strict load, apart from being a separate object", () => {
    const replay = loadConfig(configDir, { replay: true });
    expect(replay).not.toBe(SEED);
    expect(replay).toEqual(SEED);
  });

  it("is never cached beside a strict load: neither is handed the other's result", () => {
    const dir = preR1();
    const first = loadConfig(dir, { replay: true });
    expect(loadConfig(dir, { replay: true })).toBe(first);
    // the strict load of the same folder, after a replay load, still fails
    expect(() => loadConfig(dir)).toThrow(ConfigError);
    expect(configIssues(dir).some((i) => i.code === "CONFIG_FILE")).toBe(true);
    // and on a good folder, each mode keeps its own object
    const strict = loadConfig(configDir);
    const replay = loadConfig(configDir, { replay: true });
    expect(strict).not.toBe(replay);
    expect(loadConfig(configDir)).toBe(strict);
    expect(loadConfig(configDir, { replay: true })).toBe(replay);
    // a folder that changes between the two is read again
    const edited = tree();
    const before = loadConfig(edited, { replay: true });
    const body = JSON.parse(fs.readFileSync(path.join(edited, "run.json"), "utf8"));
    body.pace.check_speed_weeks = 30;
    fs.writeFileSync(path.join(edited, "run.json"), `${JSON.stringify(body, null, 2)}\n`);
    expect(loadConfig(edited, { replay: true })).not.toBe(before);
    expect(loadConfig(edited, { replay: true }).run.pace.check_speed_weeks).toBe(30);
  });

  it("keeps every other check strict: a missing file, a bad key and a cross-file problem still fail a replay load", () => {
    const missing = preR1();
    fs.rmSync(path.join(missing, "labs.json"));
    expectFound(configIssues(missing, { replay: true }), "CONFIG_FILE", here("labs.json"));
    const bad = tree({ missing: ["post-hosts.json"], edit: (f) => { f["fields.json"].extra = 1; } });
    expectFound(configIssues(bad, { replay: true }), "CONFIG_SCHEMA", here("fields.json", "extra"));
    const blocked = tree({ missing: ["post-hosts.json"], edit: (f) => { f["run.json"].site.url = "https://bit.ly"; } });
    expectFound(configIssues(blocked, { replay: true }), "CONFIG_BLOCKED", here("run.json", "site.url"));
    // a replay load never defaults a key of a file that carries it badly
    const worse = tree({ edit: (f) => { f["run.json"].pace.check_speed_weeks = 0; } });
    expectFound(configIssues(worse, { replay: true }), "CONFIG_SCHEMA", here("run.json", "pace.check_speed_weeks"));
    // post-hosts.json is defaulted only when absent: one that is there is judged
    const badPosts = tree({ edit: (f) => { f["post-hosts.json"].platforms[0].hosts = ["BSKY.app"]; } });
    expectFound(configIssues(badPosts, { replay: true }), "CONFIG_SCHEMA", here("post-hosts.json", "platforms[0].hosts[0]"));
  });

  it("with overrides a replay load is not cached, and an unknown override is still refused", () => {
    const dir = preR1();
    const a = loadConfig(dir, { replay: true, overrides: { postHosts: { schema_version: 1, platforms: [], pages: [] } } });
    const b = loadConfig(dir, { replay: true, overrides: { postHosts: { schema_version: 1, platforms: [], pages: [] } } });
    expect(a).not.toBe(b);
    expect(() => loadConfig(dir, { replay: true, overrides: { nope: 1 } as never })).toThrow("unknown override");
  });

  it("an old tree's allowlist reads as it did: Terence Tao's blog is a reaction and no post, and nothing is a post", () => {
    const c = loadConfig(preR1(), { replay: true });
    const tao = "https://terrytao.wordpress.com/2025/03/14/a-post/";
    expect(primaryKindsFor(tao, c)).toEqual(["reaction"]);
    expect(primaryKindsFor("https://bsky.app/profile/someone.bsky.social/post/3k", c)).toEqual([]);
    // an old checker has no deny paths, so its forum counts as it did
    expect(primaryKindsFor("https://www.erdosproblems.com/forum/thread/728", c)).toEqual(["checker"]);
    expect(checkerFor("https://www.erdosproblems.com/forum/thread/728", c)?.route).toBe("curator");
  });
});
