// scripts/lib/run.ts and the git helper on top of it (scripts/lib/git.ts): the per-call stdout limit, output
// cut at the limit flagged and refused, and output decoded whole across reads. Children are this Node binary
// and git on a local temporary repository; nothing touches the network. Cyber's tests/run.test.ts at the
// fork commit, adapted: the sample state file holds weekly counts, and the git-source case is dropped with
// Cyber's advisory reader (docs/PROVENANCE.md).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { git, GIT_STDOUT_MAX_BYTES, GitError, GitOutputCut } from "@/scripts/lib/git";
import { KEEP_BYTES, killChildren, liveChildCount, run, TERM_RETRY_MS } from "@/scripts/lib/run";

const node = (code: string): [string, string[]] => [process.execPath, ["-e", code]];
const MB = 1024 * 1024;

describe("run(): the stdout limit", () => {
  it("keeps the default 1,000,000 bytes and flags the rest as cut", async () => {
    const r = await run(...node(`process.stdout.write("x".repeat(${2 * MB}))`), { timeoutMs: 30_000 });
    expect(r.code).toBe(0);
    expect(KEEP_BYTES).toBe(1_000_000);
    expect([r.stdout.length, r.stdoutCut]).toEqual([KEEP_BYTES, true]);
  });

  it("keeps up to a per-call limit, whole and not flagged when the output fits", async () => {
    const r = await run(...node(`process.stdout.write("x".repeat(${2 * MB}))`), { timeoutMs: 30_000, maxStdoutBytes: 4 * MB });
    expect([r.stdout.length, r.stdoutCut]).toEqual([2 * MB, false]);
    const exact = await run(...node(`process.stdout.write("x".repeat(1000))`), { timeoutMs: 30_000, maxStdoutBytes: 1000 });
    expect([exact.stdout.length, exact.stdoutCut]).toEqual([1000, false]);
    const over = await run(...node(`process.stdout.write("x".repeat(1001))`), { timeoutMs: 30_000, maxStdoutBytes: 1000 });
    expect([over.stdout.length, over.stdoutCut]).toEqual([1000, true]);
  });

  it("decodes a character split across two reads whole, in stdout and in onLine", async () => {
    // 3-byte characters over many 64 KiB reads: a read boundary falls inside a character.
    const text = "あ".repeat(100_000);
    const write = `const t = "あ".repeat(100000); process.stdout.write(t + "\\n" + t)`;
    const r = await run(...node(write), { timeoutMs: 30_000 });
    expect(r.stdout).toBe(`${text}\n${text}`);
    expect(r.stdout).not.toContain("\uFFFD");
    const lines: string[] = [];
    await run(...node(write), { timeoutMs: 30_000, onLine: (l) => void lines.push(l) });
    expect(lines).toEqual([text, text]);
  });

  it("an output file takes stdout instead, and nothing is cut", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ut-run-"));
    try {
      const file = path.join(dir, "out.txt");
      const r = await run(...node(`process.stdout.write("x".repeat(${2 * MB}))`), { timeoutMs: 30_000, stdoutFile: file });
      expect([r.stdout, r.stdoutCut, fs.statSync(file).size]).toEqual(["", false, 2 * MB]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("git output past the limit", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "ut-run-git-"));
  const sh = (...args: string[]) => {
    const r = spawnSync("git", ["-c", "user.name=SAMPLE", "-c", "user.email=sample@example.invalid", ...args], { cwd: repo, encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout;
  };
  // A pretty-printed state file of about 1.5 MB with non-ASCII text, as a weekly-counts state file can grow to.
  const big = `${JSON.stringify({ rows: Array.from({ length: 20_000 }, (_, i) => ({ id: `week-${10_000 + i}`, label: "SAMPLE 數學 物理" })) }, null, 2)}\n`;
  sh("init", "-q", "-b", "main");
  fs.mkdirSync(path.join(repo, "state"));
  fs.writeFileSync(path.join(repo, "state", "big.json"), big);
  for (let i = 0; i < 40; i++) fs.writeFileSync(path.join(repo, "state", `f${i}.json`), `${i}\n`);
  sh("add", "-A");
  sh("commit", "-q", "-m", "SAMPLE");
  afterAll(() => fs.rmSync(repo, { recursive: true, force: true }));

  it("git show returns a committed file over 1 MB whole (the limit is 64 MiB)", async () => {
    expect(Buffer.byteLength(big)).toBeGreaterThan(1.4 * MB);
    expect(GIT_STDOUT_MAX_BYTES).toBe(64 * MB);
    const out = await git(repo)(["show", "HEAD:state/big.json"]);
    expect(`${out}\n`).toBe(big);
    expect(JSON.parse(out)).toMatchObject({ rows: expect.any(Array) });
  });

  it("output cut at the limit is a GitOutputCut error, never a string", async () => {
    const small = git(repo, { maxStdoutBytes: 64 * 1024 });
    await expect(small(["show", "HEAD:state/big.json"])).rejects.toBeInstanceOf(GitOutputCut);
    await expect(small(["show", "HEAD:state/big.json"])).rejects.toBeInstanceOf(GitError);
    await expect(small(["show", "HEAD:state/f1.json"])).resolves.toBe("1");
  });
});

// ── A stopped run leaves no child behind (SPEC §8.2 "A run that is stopped"; M1-02 and F1-04) ─────────────────────────────────────

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Polls until `ok()` holds or `ms` pass; returns whether it held. */
async function until(ok: () => boolean, ms = 15_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (ok()) return true;
    await sleepMs(50);
  }
  return ok();
}

describe("run(): the second SIGTERM (SPEC §8.2 \"A run that is stopped\", §0.4 row 416)", () => {
  /** A shell that needs two SIGTERMs to leave, as a child that missed the first one: it counts them and exits on the second. */
  function twoTermsScript(): { file: string; dir: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ut-run-twoterm-"));
    const file = path.join(dir, "two.sh");
    fs.writeFileSync(file, `#!/bin/sh\nn=0\ntrap 'n=$((n+1)); if [ $n -ge 2 ]; then exit 0; fi' TERM\nprintf 'go\\n'\nwhile :; do sleep 0.05; done\n`, { mode: 0o755 });
    return { file, dir };
  }

  it("T1: a stop sends SIGTERM to the group again after TERM_RETRY_MS, so a child that missed the first one leaves long before the grace", async () => {
    expect(TERM_RETRY_MS).toBe(200);
    const { file, dir } = twoTermsScript();
    try {
      const r = await run(file, [], { timeoutMs: 60_000, killGraceMs: 8_000, onLine: (l) => (l === "go" ? "stop" : undefined) });
      expect(r.stopped).toBe(true);
      expect(r.timedOut).toBe(false);
      expect(r.code).toBe(0);
      expect(r.signal).toBeNull();
      expect(r.durationMs).toBeGreaterThanOrEqual(TERM_RETRY_MS - 50);
      expect(r.durationMs).toBeLessThan(4_000);
    } finally {
      killChildren();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it("T2: the timeout does the same", async () => {
    const { file, dir } = twoTermsScript();
    try {
      const r = await run(file, [], { timeoutMs: 400, killGraceMs: 8_000 });
      expect(r.timedOut).toBe(true);
      expect(r.stopped).toBe(false);
      expect(r.code).toBe(0);
      expect(r.durationMs).toBeLessThan(4_000);
    } finally {
      killChildren();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it("T3: a child that ignores SIGTERM both times still ends by SIGKILL after the grace, and a child that ends on the first one is not signalled again", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ut-run-stubborn-"));
    const stubborn = path.join(dir, "stubborn.sh");
    fs.writeFileSync(stubborn, `#!/bin/sh\ntrap '' TERM\nprintf 'go\\n'\nwhile :; do sleep 0.05; done\n`, { mode: 0o755 });
    try {
      const r = await run(stubborn, [], { timeoutMs: 60_000, killGraceMs: 700, onLine: (l) => (l === "go" ? "stop" : undefined) });
      expect(r.stopped).toBe(true);
      expect(r.signal).toBe("SIGKILL");
      expect(r.durationMs).toBeGreaterThanOrEqual(600);
      expect(r.durationMs).toBeLessThan(5_000);
      const quick = await run("/bin/sh", ["-c", "printf 'go\\n'; exec sleep 600"], { timeoutMs: 60_000, killGraceMs: 8_000, onLine: () => "stop" });
      expect(quick.signal).toBe("SIGTERM");
      expect(quick.durationMs).toBeLessThan(TERM_RETRY_MS + 3_000);
      expect(liveChildCount()).toBe(0);
    } finally {
      killChildren();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("run(): the live children", () => {
  it("killChildren() kills every running child's process group at once and forgets them", async () => {
    expect(liveChildCount()).toBe(0);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ut-run-group-"));
    const grandchildFile = path.join(dir, "grandchild.pid");
    const a = run("sleep", ["600"], { timeoutMs: 600_000 });
    // The shell's own child is in the shell's group, as an agent's tool calls and a git call's helpers are in theirs.
    const b = run("/bin/sh", ["-c", `sleep 600 & echo $! > ${grandchildFile}; wait`], { timeoutMs: 600_000 });
    try {
      expect(liveChildCount()).toBe(2);
      expect(await until(() => fs.existsSync(grandchildFile) && fs.readFileSync(grandchildFile, "utf8").trim() !== "")).toBe(true);
      const grandchild = Number(fs.readFileSync(grandchildFile, "utf8").trim());
      expect(alive(grandchild)).toBe(true);
      killChildren();
      expect(liveChildCount()).toBe(0);
      const [ra, rb] = await Promise.all([a, b]);
      expect(ra.signal).toBe("SIGKILL");
      expect(rb.signal).toBe("SIGKILL");
      expect(ra.timedOut).toBe(false);
      expect(await until(() => !alive(grandchild))).toBe(true);
      killChildren(); // nothing left: no throw
    } finally {
      killChildren();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("a child that has finished is forgotten, so a reused pid is never killed", async () => {
    const r = await run(process.execPath, ["-e", "0"], { timeoutMs: 30_000 });
    expect(r.code).toBe(0);
    expect(liveChildCount()).toBe(0);
    const failed = await run("/nonexistent/binary", [], { timeoutMs: 30_000 });
    expect(failed.code).toBe(127);
    expect(liveChildCount()).toBe(0);
    const cut = await run("sleep", ["600"], { timeoutMs: 100, killGraceMs: 100 });
    expect([cut.timedOut, liveChildCount()]).toEqual([true, 0]);
  });

  /** Runs `body` in a node process with run() imported; `end` is how that process ends. Returns the sleeper's pid, gone or not. */
  async function orphanProbe(end: "sigterm" | "exit"): Promise<{ pid: number; goneAfter: boolean }> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ut-run-orphan-"));
    const pidFile = path.join(dir, "pid");
    const script = path.join(dir, "probe.mts");
    const runUrl = pathToUrl(path.join(REPO_ROOT, "scripts", "lib", "run.ts"));
    const tail = end === "sigterm"
      ? `process.on("SIGTERM", () => process.exit(143)); setInterval(() => {}, 1000);`
      : "setTimeout(() => process.exit(1), 700);";
    // The child writes its pid, then becomes the sleeper (exec keeps the pid, and so the group).
    fs.writeFileSync(script, `import { run } from ${JSON.stringify(runUrl)};
const p = run("/bin/sh", ["-c", ${JSON.stringify(`echo $$ > ${pidFile}; exec sleep 600`)}], { timeoutMs: 600000 });
p.catch(() => {});
${tail}
`);
    const child = spawn(process.execPath, ["--import", "tsx", script], { cwd: REPO_ROOT, stdio: "ignore" });
    const exited = new Promise<void>((r) => child.on("exit", () => r()));
    let pid = 0;
    try {
      expect(await until(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, "utf8").trim() !== "", 30_000)).toBe(true);
      pid = Number(fs.readFileSync(pidFile, "utf8").trim());
      expect(alive(pid)).toBe(true);
      if (end === "sigterm") {
        await sleepMs(300); // the handler is in place before the signal
        child.kill("SIGTERM");
      }
      await Promise.race([exited, sleepMs(30_000)]);
      return { pid, goneAfter: await until(() => !alive(pid), 10_000) };
    } finally {
      if (pid > 0) try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ }
      child.kill("SIGKILL");
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  const pathToUrl = (p: string) => new URL(`file://${p}`).href;

  it("a process that gets SIGTERM and exits (the entry's handler) leaves no child behind", async () => {
    const r = await orphanProbe("sigterm");
    expect(r.pid).toBeGreaterThan(1);
    expect(r.goneAfter).toBe(true);
  }, 90_000);

  it("a process.exit(1) (the watchdog's way out) leaves no child behind", async () => {
    const r = await orphanProbe("exit");
    expect(r.goneAfter).toBe(true);
  }, 90_000);
});
