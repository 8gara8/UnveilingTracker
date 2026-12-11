// The shared P3 harness (tests/helpers/harness.ts; SPEC §8.2 "Tests", §8.7 "Tests"): the bare remote and its clone, the seed commit, the pre-receive hook's
// modes, the router behind deps.fetchImpl and inRoot(). Every case makes its own temporary folder and removes it. Nothing here reaches the network or runs a
// real agent. Cyber's tests/harness.test.ts at the fork commit 3ced1fb (HN1 to HN13), adapted: this project's `UT_` variables and `.ut-lock-sha` marker,
// the `ut-edition` meta, the hook that refuses the data-only and full edition commits by their subjects (§8.7), the router's answer for a single issue
// (the owner-close reads of §8.9) and the fake agent's `zh` block.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import run from "@/config/run.json";
import { at } from "@/lib/dates";
import { sha256Hex } from "@/lib/json";
import { siteUrl } from "@/lib/site";
import { FAKE_CLAUDE, PIPELINE_DATE, QUIET_PUSH_ARGS, REPO, inRoot, makeHarness, type Harness } from "./helpers/harness";

/** An environment as a test writes it, typed as `process.env` is: once Next.js's types are loaded (the site, SPEC section 10 P4), `NodeJS.ProcessEnv` requires `NODE_ENV`, which these partial environments leave out on purpose. */
const asEnv = (e: Record<string, string | undefined>): NodeJS.ProcessEnv => e as unknown as NodeJS.ProcessEnv;

const T = 120_000;
const made: Harness[] = [];
const harness = (...a: Parameters<typeof makeHarness>) => {
  const h = makeHarness(...a);
  made.push(h);
  return h;
};
afterEach(() => {
  for (const h of made.splice(0)) h.dispose();
});

/** Files under dir, relative, sorted. */
function walk(dir: string, rel = ""): string[] {
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => {
    const r = rel ? `${rel}/${e.name}` : e.name;
    return e.isDirectory() ? walk(dir, r) : [r];
  }).sort();
}

/** Commits one file in the clone, without pushing. */
function commitFile(h: Harness, file: string, text: string, subject: string): void {
  fs.mkdirSync(path.dirname(path.join(h.root, file)), { recursive: true });
  fs.writeFileSync(path.join(h.root, file), text);
  h.git("add", file);
  h.git("commit", "-q", "-m", subject);
}

/** Commits and pushes one file from the clone; true when the push went through. */
function commitAndPush(h: Harness, file: string, text: string, subject: string): boolean {
  commitFile(h, file, text, subject);
  try {
    h.git("push", "-q", "origin", "main");
    return true;
  } catch {
    h.git("reset", "-q", "--hard", "origin/main");
    return false;
  }
}

const briefJson = (date: string, edition: string, publishedAt: string) =>
  `${JSON.stringify({ schema_version: 1, date, edition, published_at: publishedAt }, null, 2)}\n`;

const ISSUES = `https://api.github.com/repos/${run.repos.repo}/issues`;

describe("makeHarness: the remote, the clone and the seed", () => {
  it("HN1: a bare remote on main and a clean clone of it as root", async () => {
    const h = harness();
    expect(h.date).toBe(PIPELINE_DATE);
    expect(h.remote).toBe(path.join(h.base, "remote.git"));
    expect(h.root).toBe(path.join(h.base, "work"));
    expect(execFileSync("git", ["rev-parse", "--is-bare-repository"], { cwd: h.remote, encoding: "utf8" }).trim()).toBe("true");
    expect(execFileSync("git", ["symbolic-ref", "HEAD"], { cwd: h.remote, encoding: "utf8" }).trim()).toBe("refs/heads/main");
    expect(h.git("rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    expect(h.git("rev-parse", "--abbrev-ref", "main@{upstream}")).toBe("origin/main");
    expect(h.git("remote", "get-url", "origin")).toBe(h.remote);
    expect(h.git("status", "--porcelain")).toBe("");
    expect(h.git("rev-parse", "HEAD")).toBe(execFileSync("git", ["rev-parse", "main"], { cwd: h.remote, encoding: "utf8" }).trim());
    expect(h.deps.repo).toBe(h.remote);
    expect(h.deps.arch).toBe("arm64");
    // publish's push retry waits are instant here and recorded in order.
    expect(h.waits()).toEqual([]);
    const t0 = Date.now();
    await h.deps.sleep(8_000);
    await h.deps.sleep(2_000);
    expect(Date.now() - t0).toBeLessThan(1_000);
    expect(h.waits()).toEqual([8_000, 2_000]);
    // waits() is a copy: a later wait does not change an earlier answer.
    const earlier = h.waits();
    await h.deps.sleep(500);
    expect(earlier).toEqual([8_000, 2_000]);
    expect(h.waits()).toEqual([8_000, 2_000, 500]);
    expect(PIPELINE_DATE).toBe("2026-10-14");
    expect(h.date).toBe(PIPELINE_DATE);
    expect(h.clock()).toBeGreaterThanOrEqual(at(PIPELINE_DATE, "04:37"));
    expect(h.clock()).toBeLessThan(at(PIPELINE_DATE, "04:37") + 60_000);
  }, T);

  it("HN2b: h.git keeps the leading space of a status line (only the end of the output is trimmed)", () => {
    const h = harness();
    fs.appendFileSync(path.join(h.root, "scripts", "README.txt"), "an edit\n");
    expect(h.git("status", "--porcelain")).toBe(" M scripts/README.txt");
  }, T);

  it("HN13b: the clone turns commit signing off itself, so a machine-wide commit.gpgsign=true with a signer that fails does not stop a commit made in it", () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "ut-gpg-global-"));
    const globalConfig = path.join(empty, "global.gitconfig");
    fs.writeFileSync(globalConfig, "[commit]\n\tgpgsign = true\n[gpg]\n\tprogram = false\n");
    const saved = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = globalConfig;
    try {
      const h = harness();
      expect(h.git("config", "--local", "commit.gpgsign")).toBe("false");
      fs.writeFileSync(path.join(h.root, "signed.txt"), "x\n");
      execFileSync("git", ["add", "-A"], { cwd: h.root });
      execFileSync("git", ["-c", "user.name=ut-test", "-c", "user.email=ut-test@example.invalid", "commit", "-q", "-m", "plain commit"], { cwd: h.root });
      expect(h.git("log", "-1", "--format=%s")).toBe("plain commit");
    } finally {
      if (saved === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = saved;
      fs.rmSync(empty, { recursive: true, force: true });
    }
  }, T);

  it("HN13: pushes from the clone never negotiate, so a machine-wide push.negotiate=true prints nothing; global config is untouched", () => {
    const h = harness();
    expect(QUIET_PUSH_ARGS).toEqual(["-c", "push.negotiate=false"]);
    expect(h.git("config", "--local", "push.negotiate")).toBe("false");
    // A stand-in global config with push.negotiate=true, as the cloud container has; a push to an empty
    // remote is where git prints its negotiation failure. The clone's own setting wins.
    const globalConfig = path.join(h.base, "global.gitconfig");
    fs.writeFileSync(globalConfig, "[push]\n\tnegotiate = true\n");
    const empty = path.join(h.base, "empty.git");
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", empty]);
    const r = spawnSync("git", ["push", "-q", empty, "main"], { cwd: h.root, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: globalConfig } });
    expect(r.status).toBe(0);
    expect(r.stderr).not.toMatch(/negotiat|acknowledgments/);
    expect(fs.readFileSync(globalConfig, "utf8")).toBe("[push]\n\tnegotiate = true\n");
  }, T);

  it("HN2: one seed commit by ut-test, left out of remoteLog(); content/ holds only state/", () => {
    const h = harness();
    const log = execFileSync("git", ["log", "--format=%s|%an|%ae", "main"], { cwd: h.remote, encoding: "utf8" }).trim().split("\n");
    expect(log).toEqual(["seed|ut-test|ut-test@example.invalid"]);
    expect(h.remoteLog()).toEqual([]);

    expect(fs.readdirSync(path.join(h.root, "content"))).toEqual(["state"]);
    expect(walk(path.join(h.root, "content", "state"))).toEqual(walk(path.join(REPO, "fixtures", "state")));
    for (const f of walk(path.join(REPO, "fixtures", "state"))) {
      expect(h.remoteFile(`content/state/${f}`)).toBe(fs.readFileSync(path.join(REPO, "fixtures", "state", f), "utf8"));
    }
    expect(h.remoteFile("content/README.md")).toBeNull();
    expect(h.remoteFile("config/run.json")).toBe(fs.readFileSync(path.join(REPO, "config", "run.json"), "utf8"));
    expect(h.remoteFile("routine/agent-settings.json")).toBe(fs.readFileSync(path.join(REPO, "routine", "agent-settings.json"), "utf8"));
    expect(h.remoteFile(".gitignore")).toBe(fs.readFileSync(path.join(REPO, ".gitignore"), "utf8"));
    expect(h.remoteFile("package-lock.json")).toBe(fs.readFileSync(path.join(REPO, "package-lock.json"), "utf8"));
    expect(h.remoteFile("scripts/README.txt")).not.toBeNull();
    expect(h.remoteFile("no/such/file")).toBeNull();
  }, T);

  it("HN3: the lock-sha marker, the fake CLI wrapper, the config folder and the env", () => {
    const h = harness();
    const lockSha = path.join(h.root, "node_modules", ".ut-lock-sha");
    expect(fs.readFileSync(lockSha, "utf8")).toBe(sha256Hex(fs.readFileSync(path.join(h.root, "package-lock.json"))));
    expect(h.git("check-ignore", "node_modules/.ut-lock-sha")).toBe("node_modules/.ut-lock-sha");
    h.writeLockSha(false);
    expect(fs.readFileSync(lockSha, "utf8")).toMatch(/^[0-9a-f]{64}$/);
    expect(fs.readFileSync(lockSha, "utf8")).not.toBe(sha256Hex(fs.readFileSync(path.join(h.root, "package-lock.json"))));
    h.writeLockSha(true);
    expect(fs.readFileSync(lockSha, "utf8")).toBe(sha256Hex(fs.readFileSync(path.join(h.root, "package-lock.json"))));
    expect(h.git("status", "--porcelain")).toBe("");

    const bin = path.join(h.base, "bin", "claude");
    expect(fs.statSync(bin).mode & 0o777).toBe(0o755);
    const wrapper = fs.readFileSync(bin, "utf8");
    expect(wrapper.startsWith("#!/bin/sh\n")).toBe(true);
    expect(wrapper).toContain(`exec '${process.execPath}' '${FAKE_CLAUDE}' "$@"`);
    expect(fs.statSync(h.claudeDir).isDirectory()).toBe(true);
    expect(fs.statSync(h.claudeDir).mode & 0o777).toBe(0o700);

    expect(h.env).toEqual({
      UT_FIXTURE_FEEDS: path.join(REPO, "fixtures", "feeds"),
      UT_CLAUDE_BIN: bin,
      UT_CLAUDE_CONFIG_DIR: h.claudeDir,
      UT_DEPLOY_WAIT_MS: "0",
      NODE_ENV: "test",
    });
  }, T);

  it("HN3b: the wrapper starts the fake and passes its arguments through, quoting and all", () => {
    const h = harness();
    const bin = path.join(h.base, "bin", "claude");
    const r = spawnSync(bin, ["--version"], { encoding: "utf8", env: asEnv({ PATH: "/usr/bin:/bin", CLAUDE_CONFIG_DIR: h.claudeDir }) });
    expect([r.status, r.stdout]).toEqual([0, "2.1.316 (Claude Code)\n"]);
    const p = spawnSync(bin, ["-p", "a prompt with 'quotes' and \"doubles\" and $HOME", "--session-id", "s"], { encoding: "utf8", env: asEnv({ PATH: "/usr/bin:/bin", CLAUDE_CONFIG_DIR: h.claudeDir }), cwd: h.root });
    expect(p.status).toBe(0);
    expect(h.agentCalls().at(-1)!.argv[1]).toBe("a prompt with 'quotes' and \"doubles\" and $HOME");
  }, T);

  it("HN4: the seed callback's files go into the one seed commit", () => {
    const h = harness({
      date: "2026-10-15",
      start: "05:35",
      seed: (s) => {
        fs.mkdirSync(path.join(s.root, "content", "briefs"), { recursive: true });
        fs.writeFileSync(path.join(s.root, "content", "briefs", "2026-10-14.json"), briefJson("2026-10-14", "full", "2026-10-14T04:10:00+08:00"));
      },
    });
    expect(h.date).toBe("2026-10-15");
    expect(h.clock()).toBeGreaterThanOrEqual(at("2026-10-15", "05:35"));
    expect(h.remoteLog()).toEqual([]);
    expect(execFileSync("git", ["rev-list", "--count", "main"], { cwd: h.remote, encoding: "utf8" }).trim()).toBe("1");
    expect(h.remoteFile("content/briefs/2026-10-14.json")).toContain('"edition": "full"');
    expect(() => makeHarness({ date: "2026-02-30" })).toThrow(/invalid date/);
  }, T);

  it("HN4b: a harness that fails to build leaves no folder behind", () => {
    let base = "";
    expect(() => makeHarness({ seed: (s) => { base = s.base; throw new Error("seed failed"); } })).toThrow("seed failed");
    expect(base).not.toBe("");
    expect(fs.existsSync(base)).toBe(false);
  }, T);
});

describe("the pre-receive hook (pushes)", () => {
  it("HN5: accept, reject and reject-briefs; remoteLog lists what went through", () => {
    const h = harness();
    expect(commitAndPush(h, "content/state/a.json", "{}\n", "state: pace to 2026-10-04")).toBe(true);

    h.pushes("reject");
    expect(fs.existsSync(path.join(h.base, "reject-pushes"))).toBe(true);
    expect(commitAndPush(h, "content/state/a.json", "{\"a\":1}\n", "state: pace to 2026-10-05")).toBe(false);

    h.pushes("reject-briefs");
    expect(fs.existsSync(path.join(h.base, "reject-pushes"))).toBe(false);
    expect(commitAndPush(h, "content/briefs/2026-10-14.json", "{}\n", "data-only: 2026-10-14")).toBe(false);
    expect(commitAndPush(h, "content/briefs/2026-10-14.json", "{}\n", "edition: 2026-10-14 (full)")).toBe(false);
    expect(commitAndPush(h, "content/briefs/2026-10-14.json", "{}\n", "edition: 2026-10-14 (partial, English-only)")).toBe(false);
    expect(commitAndPush(h, "content/state/days.json", "{}\n", "state: pace to 2026-10-06")).toBe(true);

    h.pushes("accept");
    expect(["reject-pushes", "reject-briefs", "reject-issues", "slow-pushes"].filter((m) => fs.existsSync(path.join(h.base, m)))).toEqual([]);
    expect(commitAndPush(h, "content/briefs/2026-10-14.json", "{}\n", "edition: 2026-10-14 (full)")).toBe(true);

    const log = h.remoteLog();
    expect(log.map((c) => c.subject)).toEqual(["state: pace to 2026-10-04", "state: pace to 2026-10-06", "edition: 2026-10-14 (full)"]);
    expect(log.map((c) => c.files)).toEqual([["content/state/a.json"], ["content/state/days.json"], ["content/briefs/2026-10-14.json"]]);
    expect(log.every((c) => /^[0-9a-f]{40}$/.test(c.sha))).toBe(true);
    expect(log.at(-1)?.sha).toBe(h.git("rev-parse", "HEAD"));
  }, T);

  it("HN5e: reject-issues refuses the weekly issue's commit by its subject (`issue: D`, SPEC §8.7) and nothing else, and the other modes clear it", () => {
    const h = harness();
    h.pushes("reject-issues");
    expect(fs.existsSync(path.join(h.base, "reject-issues"))).toBe(true);
    expect(commitAndPush(h, "content/issues/2026-10-17.json", "{}\n", "issue: 2026-10-17")).toBe(false);
    expect(commitAndPush(h, "content/briefs/2026-10-17.json", "{}\n", "edition: 2026-10-17 (full)")).toBe(true);
    expect(commitAndPush(h, "content/briefs/2026-10-16.json", "{}\n", "data-only: 2026-10-16")).toBe(true);
    expect(commitAndPush(h, "content/briefs/2026-10-15.json", "{}\n", "fix: the issue: 2026-10-17 note")).toBe(true);
    h.pushes("reject-briefs");
    expect(fs.existsSync(path.join(h.base, "reject-issues"))).toBe(false);
    h.git("reset", "-q", "--hard", "origin/main");
    expect(commitAndPush(h, "content/issues/2026-10-17.json", "{}\n", "issue: 2026-10-17")).toBe(true);
    h.pushes("accept");
    expect(h.remoteLog().map((c) => c.subject)).toEqual([
      "edition: 2026-10-17 (full)", "data-only: 2026-10-16", "fix: the issue: 2026-10-17 note", "issue: 2026-10-17",
    ]);
  }, T);

  it("HN5b: reject-briefs reads the subject, not the files: an edition subject is refused wherever its files are, and a subject that only mentions one is let through", () => {
    const h = harness();
    h.pushes("reject-briefs");
    expect(commitAndPush(h, "content/state/b.json", "{}\n", "data-only: 2026-10-14")).toBe(false);
    expect(commitAndPush(h, "content/briefs/2026-10-13.json", "{}\n", "fix: the edition: 2026-10-14 note")).toBe(true);
    expect(commitAndPush(h, "content/briefs/2026-10-12.json", "{}\n", "Data-only: 2026-10-14")).toBe(true);
    expect(commitAndPush(h, "content/briefs/2026-10-11.json", "{}\n", "brief: 2026-10-14 · full")).toBe(true);
    expect(h.remoteLog().map((c) => c.subject)).toEqual(["fix: the edition: 2026-10-14 note", "Data-only: 2026-10-14", "brief: 2026-10-14 · full"]);
  }, T);

  it("HN5d: reject-briefs judges the commits of the push, not the history the remote already holds: an edition commit that went through earlier does not refuse the next push", () => {
    const h = harness();
    expect(commitAndPush(h, "content/briefs/2026-10-13.json", "{}\n", "edition: 2026-10-13 (full)")).toBe(true);
    expect(commitAndPush(h, "content/briefs/2026-10-13.json", "{\"a\":1}\n", "data-only: 2026-10-13")).toBe(true);
    h.pushes("reject-briefs");
    expect(commitAndPush(h, "content/state/e.json", "{}\n", "state: pace to 2026-10-08")).toBe(true);
    expect(commitAndPush(h, "content/state/e.json", "{\"a\":1}\n", "state: pace to 2026-10-09")).toBe(true);
    expect(commitAndPush(h, "content/briefs/2026-10-14.json", "{}\n", "edition: 2026-10-14 (full)")).toBe(false);
    expect(h.remoteLog().map((c) => c.subject)).toEqual([
      "edition: 2026-10-13 (full)", "data-only: 2026-10-13", "state: pace to 2026-10-08", "state: pace to 2026-10-09",
    ]);
  }, T);

  it("HN5c: a push of several commits is refused whole when any one of them is an edition commit, and a branch deletion is not judged", () => {
    const h = harness();
    h.pushes("reject-briefs");
    commitFile(h, "content/state/c.json", "{}\n", "state: pace to 2026-10-07");
    commitFile(h, "content/briefs/2026-10-14.json", "{}\n", "edition: 2026-10-14 (full)");
    commitFile(h, "content/state/d.json", "{}\n", "state: pace to 2026-10-08");
    expect(() => h.git("push", "-q", "origin", "main")).toThrow();
    expect(h.remoteLog()).toEqual([]);
    h.git("reset", "-q", "--hard", "origin/main");
    h.git("push", "-q", "origin", "main:refs/heads/side");
    // A deletion has no new commit: the hook skips it quietly, without asking git about a commit that is not there.
    const del = spawnSync("git", [...QUIET_PUSH_ARGS, "push", "origin", ":refs/heads/side"], { cwd: h.root, encoding: "utf8" });
    expect(del.status).toBe(0);
    expect(del.stderr).not.toMatch(/fatal|ambiguous|unknown revision/i);
    expect(execFileSync("git", ["branch", "--list", "side"], { cwd: h.remote, encoding: "utf8" }).trim()).toBe("");
  }, T);

  it("HN14: the remote's own hooks folder is the one used, whatever the machine's global core.hooksPath says", () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "ut-empty-hooks-"));
    const globalConfig = path.join(empty, "global.gitconfig");
    fs.writeFileSync(globalConfig, `[core]\n\thooksPath = ${empty}\n`);
    const saved = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = globalConfig;
    try {
      const h = harness();
      h.pushes("reject");
      expect(commitAndPush(h, "content/state/g.json", "{}\n", "state: pace to 2026-10-11")).toBe(false);
      h.pushes("accept");
      expect(commitAndPush(h, "content/state/g.json", "{}\n", "state: pace to 2026-10-11")).toBe(true);
    } finally {
      if (saved === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = saved;
      fs.rmSync(empty, { recursive: true, force: true });
    }
  }, T);

  it("HN6: a slow push waits, and slow with reject waits and then refuses", () => {
    const h = harness();
    h.pushes({ slowSeconds: 1 });
    // The marker file holds the wait, in seconds, exactly as given (the hook hands it to sleep).
    expect(fs.readFileSync(path.join(h.base, "slow-pushes"), "utf8")).toBe("1\n");
    let t0 = Date.now();
    expect(commitAndPush(h, "content/state/s.json", "{}\n", "state: pace to 2026-10-09")).toBe(true);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(900);

    h.pushes({ slowSeconds: 1, reject: true });
    t0 = Date.now();
    expect(commitAndPush(h, "content/state/s.json", "{\"b\":2}\n", "state: pace to 2026-10-10")).toBe(false);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(900);
    expect(h.remoteLog().map((c) => c.subject)).toEqual(["state: pace to 2026-10-09"]);
    // A wait of nothing is a valid wait (a fraction of a second too), and the marker holds it as given.
    h.pushes({ slowSeconds: 0 });
    expect(fs.readFileSync(path.join(h.base, "slow-pushes"), "utf8")).toBe("0\n");
    h.pushes({ slowSeconds: 0.5 });
    expect(fs.readFileSync(path.join(h.base, "slow-pushes"), "utf8")).toBe("0.5\n");
    expect(() => h.pushes({ slowSeconds: -1 })).toThrow(/slowSeconds/);
    expect(() => h.pushes({ slowSeconds: Number.POSITIVE_INFINITY })).toThrow(/slowSeconds/);
    expect(() => h.pushes({ slowSeconds: Number.NaN })).toThrow(/slowSeconds/);
    // Switching mode clears the others.
    h.pushes("accept");
    expect(fs.readdirSync(h.base).filter((n) => ["slow-pushes", "reject-pushes", "reject-briefs", "reject-issues"].includes(n))).toEqual([]);
  }, T);

  it("HN7: commitOnRemote moves remote main past the hook, and the clone can fetch it", () => {
    const h = harness();
    h.pushes("reject");
    const sha = h.commitOnRemote({ "scripts/README.txt": "x" }, "code: test");
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    expect(h.remoteLog()).toEqual([{ sha, subject: "code: test", files: ["scripts/README.txt"] }]);
    expect(h.remoteFile("scripts/README.txt")).toBe("x");
    expect(execFileSync("git", ["log", "-1", "--format=%an", "main"], { cwd: h.remote, encoding: "utf8" }).trim()).toBe("ut-test");
    h.git("fetch", "-q", "origin");
    expect(h.git("rev-parse", "origin/main")).toBe(sha);
    expect(fs.readdirSync(h.base).filter((n) => n.startsWith("scratch-"))).toEqual([]);
  }, T);
});

describe("the router behind deps.fetchImpl", () => {
  const intake = `${ISSUES}?state=all&labels=error-report&since=2026-10-01T00:00:00Z&per_page=100`;

  it("HN8: answers the probe, the intake and the site, and throws on anything else", async () => {
    const h = harness();
    const f = h.deps.fetchImpl;
    expect((await f("https://github.com", { method: "HEAD" })).status).toBe(200);
    expect((await f("https://github.com/", { method: "HEAD" })).status).toBe(200);

    expect(await (await f(intake)).json()).toEqual([]);
    h.issues([{ number: 7, title: "Report" }]);
    expect(await (await f(intake)).json()).toEqual([{ number: 7, title: "Report" }]);
    expect(await (await f(`${intake}&page=1`)).json()).toEqual([{ number: 7, title: "Report" }]);
    expect(await (await f(`${intake}&page=2`)).json()).toEqual([]);
    h.issues("fail");
    expect((await f(intake)).status).toBe(503);

    expect((await f(`${siteUrl()}/`)).status).toBe(404);
    expect(commitAndPush(h, `content/briefs/${h.date}.json`, briefJson(h.date, "data_only", "2026-10-14T03:34:00+08:00"), `data-only: ${h.date}`)).toBe(true);
    const page = await f(new URL(`${siteUrl()}/`));
    expect(page.status).toBe(200);
    expect(await page.text()).toContain(`<meta name="ut-edition" content="${h.date} data_only 2026-10-14T03:34:00+08:00">`);
    h.site({ date: h.date, edition: "full", published_at: "2026-10-14T04:10:00+08:00" });
    expect(await (await f(`${siteUrl()}/`)).text()).toContain(`content="${h.date} full 2026-10-14T04:10:00+08:00"`);
    h.site(null);
    expect((await f(`${siteUrl()}/`)).status).toBe(404);
    h.site("from-remote");
    expect((await f(`${siteUrl()}/`)).status).toBe(200);

    await expect(f("https://example.org/ut-sample/page")).rejects.toThrow(new TypeError("harness router: unexpected GET https://example.org/ut-sample/page"));
    await expect(f("https://github.com/")).rejects.toThrow("harness router: unexpected GET https://github.com/");
    await expect(f(`${siteUrl()}/`, { method: "POST" })).rejects.toThrow(`harness router: unexpected POST ${siteUrl()}/`);
    await expect(f(`${siteUrl()}/`, { signal: AbortSignal.abort() })).rejects.toThrow();

    const seen = h.requests();
    expect(seen[0]).toEqual({ method: "HEAD", url: "https://github.com" });
    expect(seen.at(-1)).toEqual({ method: "GET", url: `${siteUrl()}/` });
    expect(seen.filter((r) => r.url === "https://example.org/ut-sample/page")).toHaveLength(1);
  }, T);

  it("HN8a: requests() hands out a copy: a later request does not change an earlier answer, and editing the answer does not change the record", async () => {
    const h = harness();
    const f = h.deps.fetchImpl;
    await f("https://github.com", { method: "HEAD" });
    const first = h.requests();
    expect(first).toHaveLength(1);
    await f(`${siteUrl()}/`);
    expect(first).toHaveLength(1);
    first[0]!.url = "https://example.invalid/changed";
    first.pop();
    expect(h.requests().map((r) => r.url)).toEqual(["https://github.com", `${siteUrl()}/`]);
  }, T);

  it("HN8d: the router takes a method in any case, a Request or a URL as the input, and answers only GET for the report intake and the site and only HEAD for github.com", async () => {
    const h = harness();
    const f = h.deps.fetchImpl;
    h.issues([{ number: 7, state: "open", title: "x", closed_by: null }]);
    expect((await f(`${ISSUES}?state=open&page=1`, { method: "get" })).status).toBe(200);
    expect((await f(`${ISSUES}/7`, { method: "get" })).status).toBe(200);
    expect((await f("https://github.com", { method: "head" })).status).toBe(200);
    expect((await f(new URL(`${ISSUES}/7`))).status).toBe(200);
    expect((await f(new Request(`${ISSUES}/7`))).status).toBe(200);
    expect(h.requests().map((r) => r.method)).toEqual(["GET", "GET", "HEAD", "GET", "GET"]);
    await expect(f(`${ISSUES}?state=open&page=1`, { method: "POST" })).rejects.toThrow("harness router: unexpected POST");
    await expect(f(`${ISSUES}/7`, { method: "DELETE" })).rejects.toThrow("harness router: unexpected DELETE");
    await expect(f(`${siteUrl()}/`, { method: "HEAD" })).rejects.toThrow("harness router: unexpected HEAD");
    await expect(f("https://github.com", { method: "GET" })).rejects.toThrow("harness router: unexpected GET https://github.com");
  }, T);

  it("HN8b: the site's page is built from the remote's brief for the harness's date, and says nothing of a brief for another date", async () => {
    const h = harness();
    const f = h.deps.fetchImpl;
    expect(commitAndPush(h, "content/briefs/2026-10-13.json", briefJson("2026-10-13", "full", "2026-10-13T04:10:00+08:00"), "edition: 2026-10-13 (full)")).toBe(true);
    expect((await f(`${siteUrl()}/`)).status).toBe(404);
    expect(commitAndPush(h, `content/briefs/${h.date}.json`, "not json", "edition: x")).toBe(true);
    expect((await f(`${siteUrl()}/`)).status).toBe(404);
    expect(commitAndPush(h, `content/briefs/${h.date}.json`, JSON.stringify({ date: h.date, edition: 3 }), "edition: y")).toBe(true);
    expect((await f(`${siteUrl()}/`)).status).toBe(404);
    expect(commitAndPush(h, `content/briefs/${h.date}.json`, briefJson(h.date, "partial", "2026-10-14T04:12:00+08:00"), "edition: z")).toBe(true);
    expect(await (await f(`${siteUrl()}/`)).text()).toContain(`content="${h.date} partial 2026-10-14T04:12:00+08:00"`);
  }, T);

  it("HN8e: the site's page also writes the ut-issue meta, the date of the newest weekly issue of the remote (siteIssue overrides it), and none when the remote holds none", async () => {
    const h = harness();
    const f = h.deps.fetchImpl;
    const page = async () => (await f(`${siteUrl()}/`)).text();
    expect(commitAndPush(h, `content/briefs/${h.date}.json`, briefJson(h.date, "full", "2026-10-14T04:10:00+08:00"), "edition: x")).toBe(true);
    expect(await page()).not.toContain("ut-issue");
    expect(commitAndPush(h, "content/issues/2026-10-10.json", "{}\n", "issue: 2026-10-10")).toBe(true);
    expect(commitAndPush(h, "content/issues/2026-10-17.json", "{}\n", "issue: 2026-10-17")).toBe(true);
    expect(commitAndPush(h, "content/issues/notes.txt", "x\n", "fix: a file that is not an issue")).toBe(true);
    expect(await page()).toContain('<meta name="ut-issue" content="2026-10-17">');
    expect(await page()).toContain(`<meta name="ut-edition" content="${h.date} full 2026-10-14T04:10:00+08:00">`);
    h.siteIssue("2026-10-03");
    expect(await page()).toContain('<meta name="ut-issue" content="2026-10-03">');
    h.siteIssue(null);
    expect(await page()).not.toContain("ut-issue");
    h.siteIssue("from-remote");
    expect(await page()).toContain('content="2026-10-17"');
    h.site(null);
    expect((await f(`${siteUrl()}/`)).status).toBe(404);
  }, T);

  it("HN8c: a single issue, as the owner-close reads of §8.9 ask for it (an issue of the list, its closer and all; 404 for a number the list lacks)", async () => {
    const h = harness();
    const f = h.deps.fetchImpl;
    const closed = { number: 12, state: "closed", state_reason: "completed", closed_by: { login: "8gara8" }, labels: [{ name: "error-report" }] };
    h.issues([{ number: 7, state: "open", closed_by: null }, closed]);
    expect(await (await f(`${ISSUES}/12`)).json()).toEqual(closed);
    expect(await (await f(`${ISSUES}/7`)).json()).toEqual({ number: 7, state: "open", closed_by: null });
    const missing = await f(`${ISSUES}/99`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ message: "Not Found" });
    h.issues("fail");
    expect((await f(`${ISSUES}/12`)).status).toBe(503);
    h.issues([closed]);
    // Only a plain number reads a single issue; a path under it, a word or a write is no route.
    await expect(f(`${ISSUES}/12/comments`)).rejects.toThrow(`harness router: unexpected GET ${ISSUES}/12/comments`);
    await expect(f(`${ISSUES}/abc`)).rejects.toThrow(`harness router: unexpected GET ${ISSUES}/abc`);
    await expect(f(`${ISSUES}/12`, { method: "PATCH" })).rejects.toThrow(`harness router: unexpected PATCH ${ISSUES}/12`);
    expect(h.requests().filter((r) => r.url.startsWith(`${ISSUES}/`)).map((r) => `${r.method} ${r.url.slice(ISSUES.length)}`)).toEqual([
      "GET /12", "GET /7", "GET /99", "GET /12", "GET /12/comments", "GET /abc", "PATCH /12",
    ]);
  }, T);

  it("HN9: deps.readToken returns test-token until token() changes it", async () => {
    const h = harness();
    expect(await h.deps.readToken()).toBe("test-token");
    h.token(null);
    expect(await h.deps.readToken()).toBeNull();
    h.token("another");
    expect(await h.deps.readToken()).toBe("another");
  }, T);
});

describe("the fake agent's files, inRoot and dispose", () => {
  it("HN10: fakeAgent writes fake-agent.json; agentCalls reads calls.jsonl", () => {
    const h = harness();
    expect(h.agentCalls()).toEqual([]);
    h.fakeAgent({ mode: "ok", draft: { date: h.date }, fetches: ["https://example.org/ut-sample/a"], searches: 2, version: "2.1.316 (Claude Code)" });
    expect(JSON.parse(fs.readFileSync(path.join(h.claudeDir, "fake-agent.json"), "utf8"))).toEqual({
      mode: "ok", draft: { date: h.date }, fetches: ["https://example.org/ut-sample/a"], searches: 2, version: "2.1.316 (Claude Code)",
    });
    h.fakeAgent({ mode: "nodraft", touch: [path.join(h.base, "reject-pushes")], draftPath: path.join(h.root, "drafts", "x.json"), delayMs: 5, readStdin: true });
    expect(JSON.parse(fs.readFileSync(path.join(h.claudeDir, "fake-agent.json"), "utf8"))).toMatchObject({ mode: "nodraft", delayMs: 5, readStdin: true });
    h.fakeAgent({ mode: "repair", invalidDraft: { date: "not a date" }, repair: { date: h.date } });
    expect(JSON.parse(fs.readFileSync(path.join(h.claudeDir, "fake-agent.json"), "utf8"))).toEqual({
      mode: "repair", invalidDraft: { date: "not a date" }, repair: { date: h.date },
    });
    const call = { argv: ["-p", "--output-format", "stream-json"], envKeys: ["HOME", "PATH"], cwd: h.root };
    fs.writeFileSync(path.join(h.claudeDir, "calls.jsonl"), `${JSON.stringify(call)}\n${JSON.stringify({ ...call, argv: ["--version"] })}\n`);
    expect(h.agentCalls()).toEqual([call, { ...call, argv: ["--version"] }]);
  }, T);

  it("HN10b: the config of both passes: a `zh` block beside the English keys, replaced as a whole by the next call to fakeAgent", () => {
    const h = harness();
    h.fakeAgent({ mode: "ok", draft: { en: true }, repairs: [{ n: 1 }], zh: { mode: "repair", draft: { zh: true }, invalidDraft: { zh: "bad" }, repair: { zh: "fixed" }, resumeMode: "limit", attemptModes: ["ok", "auth"] } });
    expect(JSON.parse(fs.readFileSync(path.join(h.claudeDir, "fake-agent.json"), "utf8"))).toEqual({
      mode: "ok", draft: { en: true }, repairs: [{ n: 1 }],
      zh: { mode: "repair", draft: { zh: true }, invalidDraft: { zh: "bad" }, repair: { zh: "fixed" }, resumeMode: "limit", attemptModes: ["ok", "auth"] },
    });
    h.fakeAgent({ mode: "nodraft" });
    expect(JSON.parse(fs.readFileSync(path.join(h.claudeDir, "fake-agent.json"), "utf8"))).toEqual({ mode: "nodraft" });
  }, T);

  it("HN10d: the issue pass has its own block, beside the English keys and the `zh` block", () => {
    const h = harness();
    h.fakeAgent({ mode: "ok", draft: { day: true }, issue: { mode: "limit", draft: { issue: true }, attemptModes: ["ok"] }, zh: { mode: "nodraft" } });
    expect(JSON.parse(fs.readFileSync(path.join(h.claudeDir, "fake-agent.json"), "utf8"))).toEqual({
      mode: "ok", draft: { day: true }, issue: { mode: "limit", draft: { issue: true }, attemptModes: ["ok"] }, zh: { mode: "nodraft" },
    });
  }, T);

  it("HN10c: the harness's fake runs through the harness's wrapper in the clone: a draft lands under root, the call is recorded", () => {
    const h = harness();
    h.fakeAgent({ mode: "ok", draft: { date: h.date }, fetches: ["https://example.org/ut-sample/a"] });
    const bin = path.join(h.base, "bin", "claude");
    const r = spawnSync(bin, ["-p", `Write ${h.root}/drafts/${h.date}.json now.`, "--session-id", "s1", "--tools", "WebFetch,Write"], {
      cwd: h.root, encoding: "utf8", env: asEnv({ PATH: "/usr/bin:/bin", CLAUDE_CONFIG_DIR: h.claudeDir }),
    });
    expect(r.status).toBe(0);
    expect(JSON.parse(fs.readFileSync(path.join(h.root, "drafts", `${h.date}.json`), "utf8"))).toEqual({ date: h.date });
    const [call] = h.agentCalls();
    expect(fs.realpathSync(call!.cwd)).toBe(fs.realpathSync(h.root));
    expect(call!.argv).toContain("--tools");
    // drafts/ is gitignored, so the clone stays clean after a run.
    expect(h.git("status", "--porcelain")).toBe("");
  }, T);

  it("HN11: inRoot applies cwd and env, unsets UT_CONTENT_DIR and UT_REEXEC, and restores both, also on a throw", async () => {
    const h = harness();
    const cwd = process.cwd();
    const before = { UT_CONTENT_DIR: process.env.UT_CONTENT_DIR, UT_REEXEC: process.env.UT_REEXEC, NODE_ENV: process.env.NODE_ENV, UT_CLAUDE_BIN: process.env.UT_CLAUDE_BIN };
    process.env.UT_CONTENT_DIR = "fixtures/site-content";
    process.env.UT_REEXEC = "1";
    try {
      const inside = await inRoot(h, async () => ({
        cwd: process.cwd(), content: process.env.UT_CONTENT_DIR, reexec: process.env.UT_REEXEC,
        bin: process.env.UT_CLAUDE_BIN, feeds: process.env.UT_FIXTURE_FEEDS, wait: process.env.UT_DEPLOY_WAIT_MS, dir: process.env.UT_CLAUDE_CONFIG_DIR,
      }));
      expect(inside).toEqual({
        cwd: h.root, content: undefined, reexec: undefined, bin: h.env.UT_CLAUDE_BIN, feeds: h.env.UT_FIXTURE_FEEDS, wait: "0", dir: h.claudeDir,
      });
      expect(process.cwd()).toBe(cwd);
      expect(process.env.UT_CONTENT_DIR).toBe("fixtures/site-content");
      expect(process.env.UT_REEXEC).toBe("1");
      expect(process.env.UT_CLAUDE_BIN).toBe(before.UT_CLAUDE_BIN);

      await expect(inRoot(h, async () => {
        process.env.UT_REEXEC = "1";
        throw new Error("boom");
      })).rejects.toThrow("boom");
      expect(process.cwd()).toBe(cwd);
      expect(process.env.UT_CONTENT_DIR).toBe("fixtures/site-content");
      expect(process.env.NODE_ENV).toBe(before.NODE_ENV);
    } finally {
      for (const [k, v] of Object.entries(before)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  }, T);

  it("HN11b: inRoot returns what the function returns, and a sibling's variable names are never set", async () => {
    const h = harness();
    expect(await inRoot(h, async () => 42)).toBe(42);
    expect(Object.keys(h.env).every((k) => k.startsWith("UT_") || k === "NODE_ENV")).toBe(true);
  }, T);

  it("HN12: dispose removes base, also when the process is inside it", () => {
    const a = makeHarness();
    a.dispose();
    expect(fs.existsSync(a.base)).toBe(false);
    const b = makeHarness();
    const cwd = process.cwd();
    try {
      process.chdir(b.root);
      b.dispose();
      expect(fs.existsSync(b.base)).toBe(false);
      expect(process.cwd()).toBe(REPO);
    } finally {
      process.chdir(cwd);
    }
  }, T);
});
