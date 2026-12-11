// The fake agent CLI (fixtures/agent/fake-claude.mjs) that every pipeline test stands on (SPEC §10 P3 item 1, §8.2 "Tests"). It runs here as
// `node fake-claude.mjs ...`, with a temp config dir and a temp repo as its cwd; no network and no keychain. Cyber's tests/fake-agent.test.ts
// at the fork commit 3ced1fb (FA1 to FA6), adapted, and extended for what this project's fake does beyond it: it reports the tools its --tools flag
// names, it tells the Chinese pass's calls from the English pass's by the draft file the prompt names and keeps their counts apart (so P6's
// daily.test.ts can script both passes), and it can wait for the end of standard input as the real CLI does.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AGENT_TOOLS, agentArgs, sandboxViolations, type AgentPass } from "@/scripts/lib/agent";
import { parseTranscript } from "@/scripts/lib/transcript";
import { FAKE_CLAUDE, type AgentCall, type FakeAgentConfig } from "./helpers/harness";
import { modelRe } from "./helpers/model-names";

const SID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const TOKEN = "fake-token-value-not-real-0001";
const PROMPT = "Write `drafts/2026-10-14.json` as the schema says, then reply DONE.";
const ZH_PROMPT = "Write `drafts/2026-10-14.zh.json` as the schema says, then reply DONE.";
/** A Saturday's issue prompt: the issue pass names its draft, `drafts/D.issue.json`, and its context beside it. */
const ISSUE_PROMPT = "Read `drafts/issue-context.json`, write `drafts/2026-11-28.issue.json` as the schema says, then reply DONE.";
const ZH_PASS: AgentPass = {
  tools: ["WebFetch", "Read", "Write", "Edit"], settings: "routine/agent-settings-zh.json",
  allowed: ["WebFetch(domain:terms.naer.edu.tw)"], disallowed: ["Bash", "Agent", "Task", "NotebookEdit", "WebSearch", "Glob", "Grep"],
};

// realpath: on macOS os.tmpdir() is a symlink into /private, and the fake agent reports real paths.
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ut-fake-agent-")));
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
let worlds = 0;

/** A fresh config dir and repo. */
function world(cfg?: FakeAgentConfig) {
  const dir = path.join(base, `w${++worlds}`);
  const configDir = path.join(dir, "claude");
  const repo = path.join(dir, "repo");
  fs.mkdirSync(configDir, { recursive: true });
  fs.mkdirSync(repo, { recursive: true });
  if (cfg) fs.writeFileSync(path.join(configDir, "fake-agent.json"), JSON.stringify(cfg));
  return {
    dir, configDir, repo,
    calls: (): AgentCall[] => fs.readFileSync(path.join(configDir, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as AgentCall),
    draft: (rel = "drafts/2026-10-14.json") => {
      const f = path.join(repo, rel);
      return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as unknown) : undefined;
    },
  };
}

interface Called { code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }

/** Runs the fake with argv in cwd; onLine may return "kill" to end it with SIGTERM. */
function callFake(argv: string[], w: { configDir: string; repo: string } | null, onLine?: (line: string) => "kill" | void): Promise<Called> {
  return new Promise((resolve, reject) => {
    const env: Record<string, string> = { PATH: process.env.PATH ?? "/usr/bin:/bin", CLAUDE_CODE_OAUTH_TOKEN: TOKEN, TZ: "Asia/Taipei" };
    if (w) env.CLAUDE_CONFIG_DIR = w.configDir;
    const child = spawn(process.execPath, [FAKE_CLAUDE, ...argv], { cwd: w?.repo ?? base, env: env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let pending = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 30_000);
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
      pending += chunk;
      let nl: number;
      while ((nl = pending.indexOf("\n")) !== -1) {
        const line = pending.slice(0, nl);
        pending = pending.slice(nl + 1);
        if (onLine?.(line) === "kill") child.kill("SIGTERM");
      }
    });
    child.stderr.setEncoding("utf8").on("data", (c: string) => (stderr += c));
    child.on("error", reject);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr });
    });
  });
}

const draft = { schema_version: 1, date: "2026-10-14", items: [] };
const zhDraft = { schema_version: 1, date: "2026-10-14", zh: true };
const issueDraft = { schema_version: 1, date: "2026-11-28", issue: true };

describe("FA1: every mode yields the expected transcript", () => {
  it("FA1: ok: init, the fetches and searches, the Write, then DONE; the draft is written", async () => {
    const w = world({ mode: "ok", draft, fetches: ["https://example.org/ut-sample/a", "https://example.org/ut-sample/b"], searches: 1 });
    const r = await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    expect(r.code).toBe(0);
    const t = parseTranscript(r.stdout);
    expect(t.sessionId).toBe(SID);
    expect(t.version).toBe("2.1.316");
    expect(t.model).toBe("<model>");
    expect(t.tools).toEqual([...AGENT_TOOLS]);
    expect(sandboxViolations(t)).toEqual([]);
    expect(t.isError).toBe(false);
    expect(t.authFailed).toBe(false);
    expect(t.limitHit).toBe(false);
    expect(t.resultText).toBe("DONE");
    expect(t.terminalReason).toBe("completed");
    expect(t.toolUses).toEqual({ WebFetch: 2, WebSearch: 1, Write: 1 });
    expect(t.fetchedOk).toEqual(["https://example.org/ut-sample/a", "https://example.org/ut-sample/b"]);
    expect(t.searches).toEqual(["sample search 1"]);
    expect(t.calls.find((c) => c.name === "Write")?.input).toEqual({ file_path: path.join(w.repo, "drafts", "2026-10-14.json") });
    expect(t.numTurns).toBe(5);
    expect(t.usage).toEqual({ input: 1000, output: 200 });
    expect(t.permissionDenials).toBe(0);
    expect(t.permissionMode).toBe("dontAsk");
    expect(t.mcpServers).toEqual([]);
    expect(w.draft()).toEqual(draft);
    expect(fs.readFileSync(path.join(w.repo, "drafts", "2026-10-14.json"), "utf8")).toBe(`${JSON.stringify(draft, null, 2)}\n`);
  });
  it("FA1: ok with no config at all: a clean run that writes nothing", async () => {
    const w = world();
    const t = parseTranscript((await callFake(agentArgs(PROMPT, { sessionId: SID }), w)).stdout);
    expect([t.isError, t.resultText, t.toolUses]).toEqual([false, "DONE", {}]);
    expect(w.draft()).toBeUndefined();
  });
  it("FA1: the smoke prompts get OK", async () => {
    const w = world({ mode: "ok" });
    for (const p of ["Reply with the single word OK.", "Reply OK.", "Reply OK"]) {
      expect(parseTranscript((await callFake(["-p", p, "--session-id", SID], w)).stdout).resultText, p).toBe("OK");
    }
    expect(parseTranscript((await callFake(["-p", "Reply OK. Then read a file.", "--session-id", SID], w)).stdout).resultText).toBe("DONE");
  });
  it("FA1: nodraft: a clean run with no Write", async () => {
    const w = world({ mode: "nodraft", draft });
    const r = await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    const t = parseTranscript(r.stdout);
    expect(r.code).toBe(0);
    expect([t.isError, t.resultText]).toEqual([false, "DONE"]);
    expect(t.toolUses.Write).toBeUndefined();
    expect(w.draft()).toBeUndefined();
  });
  it("FA1: auth: a sign-in failure that still exits 0", async () => {
    const w = world({ mode: "auth", draft });
    const r = await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    const t = parseTranscript(r.stdout);
    expect(r.code).toBe(0);
    expect(t.authFailed).toBe(true);
    expect(t.isError).toBe(true);
    expect(t.terminalReason).toBe("api_error");
    expect(t.toolUses).toEqual({});
    expect(w.draft()).toBeUndefined();
  });
  it("FA1: limit: a rejected five-hour window, an error result and exit 1", async () => {
    const w = world({ mode: "limit", draft });
    const r = await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    const t = parseTranscript(r.stdout);
    expect(r.code).toBe(1);
    expect(t.limitHit).toBe(true);
    expect(t.rateLimitUsage).toEqual({ window: "five_hour", utilization: 1 });
    expect(t.isError).toBe(true);
    expect(t.authFailed).toBe(false);
    expect(w.draft()).toBeUndefined();
  });
  it("FA1: mcp: init lists an MCP tool, then it waits until a signal ends it", async () => {
    const w = world({ mode: "mcp", draft });
    let initAt = 0;
    const r = await callFake(agentArgs(PROMPT, { sessionId: SID }), w, (line) => {
      if (line.includes('"init"')) {
        initAt = Date.now();
        return "kill";
      }
    });
    expect(initAt).toBeGreaterThan(0);
    expect(r.signal).toBe("SIGTERM");
    const t = parseTranscript(r.stdout);
    expect(t.tools).toContain("mcp__probe__x");
    expect(sandboxViolations(t)).toEqual(["unexpected tool mcp__probe__x", "an MCP tool is present"]);
    expect(t.isError).toBeNull();
    expect(w.draft()).toBeUndefined();
  }, 40_000);
  it("FA1: mcp mode stays alive on its own (the guard under test is what ends it), and only a signal ends it", async () => {
    const w = world({ mode: "mcp", draft });
    const child = spawn(process.execPath, [FAKE_CLAUDE, ...agentArgs(PROMPT, { sessionId: SID })], {
      cwd: w.repo, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", CLAUDE_CONFIG_DIR: w.configDir } as unknown as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout!.setEncoding("utf8").on("data", (c: string) => (out += c));
    const closed = new Promise<[number | null, NodeJS.Signals | null]>((resolve) => child.on("close", (code, signal) => resolve([code, signal])));
    await new Promise((r) => setTimeout(r, 1_500));
    expect(out).toContain('"init"');
    expect(child.exitCode).toBeNull();
    expect(child.signalCode).toBeNull();
    expect(out).not.toContain('"type":"result"');
    child.kill("SIGTERM");
    expect(await closed).toEqual([null, "SIGTERM"]);
  }, 20_000);
  it("FA1: hang: a clean init (no extra tool), nothing written, then it waits until a signal ends it", async () => {
    const w = world({ mode: "hang", draft });
    const child = spawn(process.execPath, [FAKE_CLAUDE, ...agentArgs(PROMPT, { sessionId: SID })], {
      cwd: w.repo, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", CLAUDE_CONFIG_DIR: w.configDir } as unknown as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout!.setEncoding("utf8").on("data", (c: string) => (out += c));
    const closed = new Promise<[number | null, NodeJS.Signals | null]>((resolve) => child.on("close", (code, signal) => resolve([code, signal])));
    await new Promise((r) => setTimeout(r, 1_500));
    expect(child.exitCode).toBeNull();
    expect(child.signalCode).toBeNull();
    child.kill("SIGTERM");
    expect(await closed).toEqual([null, "SIGTERM"]);
    const t = parseTranscript(out);
    expect(t.tools).toEqual([...AGENT_TOOLS]);
    expect(sandboxViolations(t)).toEqual([]);
    expect(t.isError).toBeNull();
    expect(t.toolUses).toEqual({});
    expect(w.draft()).toBeUndefined();
  }, 20_000);
  it("FA1: hang as a repair round's mode (resumeMode), after an attempt that wrote its draft", async () => {
    const w = world({ mode: "ok", resumeMode: "hang", draft });
    const first = await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    expect(first.code).toBe(0);
    expect(w.draft()).toEqual(draft);
    const child = spawn(process.execPath, [FAKE_CLAUDE, ...agentArgs(PROMPT, { resume: SID })], {
      cwd: w.repo, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", CLAUDE_CONFIG_DIR: w.configDir } as unknown as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"],
    });
    const closed = new Promise<[number | null, NodeJS.Signals | null]>((resolve) => child.on("close", (code, signal) => resolve([code, signal])));
    await new Promise((r) => setTimeout(r, 1_000));
    expect(child.exitCode).toBeNull();
    child.kill("SIGTERM");
    expect(await closed).toEqual([null, "SIGTERM"]);
  }, 20_000);
  it("FA1: crash: the fetches and the draft of ok, then exit 1 at once with no result event", async () => {
    const w = world({ mode: "crash", draft, fetches: ["https://example.org/ut-sample/a"] });
    const r = await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    expect(r.code).toBe(1);
    expect(r.signal).toBeNull();
    const t = parseTranscript(r.stdout);
    expect(t.toolUses).toEqual({ WebFetch: 1, Write: 1 });
    expect(t.isError).toBeNull();
    expect(t.resultText).toBeNull();
    expect(r.stdout).not.toContain('"type":"result"');
    expect(w.draft()).toEqual(draft);
  });
  it("FA1: crash with no draft in the config still exits 1 and writes nothing", async () => {
    const w = world({ mode: "crash" });
    const r = await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    expect(r.code).toBe(1);
    expect(w.draft()).toBeUndefined();
  });
  it("FA1: attemptModes can mix hang and crash with ok, one for each --session-id call", async () => {
    const w = world({ mode: "ok", attemptModes: ["crash", "ok"], draft });
    expect((await callFake(agentArgs(PROMPT, { sessionId: SID }), w)).code).toBe(1);
    const second = await callFake(agentArgs(PROMPT, { sessionId: "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee" }), w);
    expect(second.code).toBe(0);
    expect(parseTranscript(second.stdout).resultText).toBe("DONE");
  });
  it("FA1: pidFile gets the call's own pid and stderrText goes to standard error, on every mode", async () => {
    for (const mode of ["ok", "nodraft", "auth", "limit", "crash"] as const) {
      const w = world();
      const pidFile = path.join(w.dir, "pid.txt");
      fs.writeFileSync(path.join(w.configDir, "fake-agent.json"), JSON.stringify({ mode, draft, pidFile, stderrText: "marker-on-stderr" }));
      const r = await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
      expect(r.stderr, mode).toBe("marker-on-stderr\n");
      expect(fs.readFileSync(pidFile, "utf8"), mode).toMatch(/^[1-9]\d*\n$/);
    }
  });
  it("FA1: pidFile names a live process while a hang waits, and the process is gone after the signal", async () => {
    const w = world();
    const pidFile = path.join(w.dir, "pid.txt");
    fs.writeFileSync(path.join(w.configDir, "fake-agent.json"), JSON.stringify({ mode: "hang", pidFile }));
    const child = spawn(process.execPath, [FAKE_CLAUDE, ...agentArgs(PROMPT, { sessionId: SID })], {
      cwd: w.repo, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", CLAUDE_CONFIG_DIR: w.configDir } as unknown as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"],
    });
    const closed = new Promise<void>((resolve) => child.on("close", () => resolve()));
    await new Promise((r) => setTimeout(r, 1_000));
    const pid = Number(fs.readFileSync(pidFile, "utf8").trim());
    expect(pid).toBe(child.pid);
    expect(() => process.kill(pid, 0)).not.toThrow();
    child.kill("SIGTERM");
    await closed;
    expect(() => process.kill(pid, 0)).toThrow();
  }, 20_000);
  it("FA1: the zh block's own pidFile and stderrText apply to the Chinese pass only", async () => {
    const w = world();
    const enPid = path.join(w.dir, "en.pid");
    const zhPid = path.join(w.dir, "zh.pid");
    fs.writeFileSync(path.join(w.configDir, "fake-agent.json"), JSON.stringify({ mode: "ok", pidFile: enPid, zh: { mode: "ok", pidFile: zhPid, stderrText: "zh-only" } }));
    const en = await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    expect(en.stderr).toBe("");
    expect(fs.existsSync(enPid)).toBe(true);
    expect(fs.existsSync(zhPid)).toBe(false);
    const zh = await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), w);
    expect(zh.stderr).toBe("zh-only\n");
    expect(fs.existsSync(zhPid)).toBe(true);
  });
  it("FA1: delayMs holds the result back", async () => {
    const w = world({ mode: "nodraft", delayMs: 400 });
    const t0 = Date.now();
    await callFake(["-p", "x", "--session-id", SID], w);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(400);
  });
  it("FA1: every event the fake prints is one JSON object per line, with the session id on it", async () => {
    const w = world({ mode: "ok", draft, fetches: ["https://example.org/ut-sample/a"], searches: 1 });
    const r = await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    const lines = r.stdout.split("\n").filter(Boolean);
    expect(r.stdout.endsWith("\n")).toBe(true);
    for (const l of lines) {
      const e = JSON.parse(l) as { type: string; session_id?: string };
      expect(e.session_id, l.slice(0, 60)).toBe(SID);
      expect(["system", "assistant", "user", "result"]).toContain(e.type);
    }
    expect(JSON.parse(lines[0]!)).toMatchObject({ type: "system", subtype: "init" });
    expect(JSON.parse(lines.at(-1)!)).toMatchObject({ type: "result", subtype: "success", is_error: false });
  });
});

describe("FA1b: the tools in init are those of --tools (the pass's own list), in the order given", () => {
  it("FA1b: the English pass's flag gives the English seven; no flag gives the same default", async () => {
    const w = world({ mode: "nodraft" });
    expect(parseTranscript((await callFake(agentArgs(PROMPT, { sessionId: SID }), w)).stdout).tools).toEqual([...AGENT_TOOLS]);
    expect(parseTranscript((await callFake(["-p", "x", "--session-id", SID], w)).stdout).tools).toEqual([...AGENT_TOOLS]);
  });
  it("FA1b: another list, as the Chinese pass gives it, is what init reports, and the guard of that pass finds it clean", async () => {
    const w = world({ mode: "nodraft" });
    const t = parseTranscript((await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), w)).stdout);
    expect(t.tools).toEqual(["WebFetch", "Read", "Write", "Edit"]);
    expect(sandboxViolations(t, ZH_PASS.tools)).toEqual([]);
    expect(sandboxViolations(t).length).toBeGreaterThan(0);
  });
  it("FA1b: spaces around a name are dropped, an empty list is no tools, and mcp mode adds the probe tool to whatever the list is", async () => {
    const w = world({ mode: "nodraft" });
    expect(parseTranscript((await callFake(["-p", "x", "--tools", "Read, Write ,Edit", "--session-id", SID], w)).stdout).tools).toEqual(["Read", "Write", "Edit"]);
    expect(parseTranscript((await callFake(["-p", "x", "--tools", "", "--session-id", SID], w)).stdout).tools).toEqual([]);
    const m = world({ mode: "mcp" });
    const t = parseTranscript((await callFake(["-p", "x", "--tools", "Read,Write", "--session-id", SID], m, () => "kill")).stdout);
    expect(t.tools).toEqual(["Read", "Write", "mcp__probe__x"]);
  }, 40_000);
});

describe("FA2: calls.jsonl", () => {
  it("FA2: records each call's argv, environment names and cwd, never a value", async () => {
    const w = world({ mode: "nodraft" });
    const argv = agentArgs(PROMPT, { sessionId: SID });
    await callFake(argv, w);
    await callFake(["--version"], w);
    const calls = w.calls();
    expect(calls).toHaveLength(2);
    expect(calls[0]!.argv).toEqual(argv);
    expect(calls[1]!.argv).toEqual(["--version"]);
    for (const c of calls) {
      expect(c.envKeys).toEqual([...c.envKeys].sort());
      for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR", "PATH", "TZ"]) expect(c.envKeys).toContain(k);
      expect(fs.realpathSync(c.cwd)).toBe(fs.realpathSync(w.repo));
      expect(Object.keys(c).sort()).toEqual(["argv", "cwd", "envKeys"]);
    }
    const raw = fs.readFileSync(path.join(w.configDir, "calls.jsonl"), "utf8");
    expect(raw).not.toContain(TOKEN);
    expect(raw).not.toContain("Asia/Taipei");
  });
  it("FA2: writes nothing when CLAUDE_CONFIG_DIR is unset or missing", async () => {
    const r = await callFake(["-p", "x", "--session-id", SID], null);
    expect(r.code).toBe(0);
    expect(fs.existsSync(path.join(base, "calls.jsonl"))).toBe(false);
    const w = world();
    fs.rmSync(w.configDir, { recursive: true });
    const missing = await callFake(["-p", "x", "--session-id", SID], w);
    // A config dir that does not exist is a call the fake does not record, not a crash.
    expect([missing.code, missing.stderr]).toEqual([0, ""]);
    expect(parseTranscript(missing.stdout).isError).toBe(false);
    expect(fs.existsSync(w.configDir)).toBe(false);
  });
});

describe("FA3: --version", () => {
  it("FA3: prints the pinned version by default and exits 0", async () => {
    const r = await callFake(["--version"], world());
    expect([r.code, r.stdout]).toEqual([0, "2.1.316 (Claude Code)\n"]);
  });
  it("FA3: prints the configured version, which also goes into init", async () => {
    const w = world({ mode: "ok", version: "2.1.400 (Claude Code)" });
    expect((await callFake(["--version"], w)).stdout).toBe("2.1.400 (Claude Code)\n");
    expect(parseTranscript((await callFake(["-p", "x", "--session-id", SID], w)).stdout).version).toBe("2.1.400");
  });
  it("FA3: a prompt that says --version is still a prompt", async () => {
    const t = parseTranscript((await callFake(["-p", "--version", "--session-id", SID], world({ mode: "ok" }))).stdout);
    expect(t.resultText).toBe("DONE");
  });
});

describe("FA4: repair mode", () => {
  it("FA4: writes the invalid draft first, then the repaired one on --resume with the same session", async () => {
    const invalid = { schema_version: 1, date: "2026-10-14", items: "not a list" };
    const fixed = { ...draft, lead: "fixed" };
    const w = world({ mode: "repair", draft, invalidDraft: invalid, repair: fixed });
    const first = parseTranscript((await callFake(agentArgs(PROMPT, { sessionId: SID }), w)).stdout);
    expect(first.sessionId).toBe(SID);
    expect(w.draft()).toEqual(invalid);
    const second = parseTranscript((await callFake(agentArgs("Fix `drafts/2026-10-14.json`.", { resume: SID }), w)).stdout);
    expect(second.sessionId).toBe(SID);
    expect(second.isError).toBe(false);
    expect(w.draft()).toEqual(fixed);
    expect(w.calls().map((c) => c.argv.slice(2, 4))).toEqual([["--session-id", SID], ["--resume", SID]]);
  });
  it("FA4: without invalidDraft it writes draft first; ok mode writes draft again on --resume when no repair is set", async () => {
    const w = world({ mode: "repair", draft, repair: { fixed: true } });
    await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    expect(w.draft()).toEqual(draft);
    await callFake(agentArgs(PROMPT, { resume: SID }), w);
    expect(w.draft()).toEqual({ fixed: true });
    const ok = world({ mode: "ok", draft });
    await callFake(agentArgs(PROMPT, { resume: SID }), ok);
    expect(ok.draft()).toEqual(draft);
  });
  it("FA4: resumeMode sets the mode of --resume calls; attemptModes the mode of each --session-id call in turn", async () => {
    const invalid = { schema_version: 1, date: "2026-10-14", items: "not a list" };
    const w = world({ mode: "repair", resumeMode: "limit", invalidDraft: invalid, repair: draft });
    await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    expect(w.draft()).toEqual(invalid);
    const limited = await callFake(agentArgs(PROMPT, { resume: SID }), w);
    expect(limited.code).toBe(1);
    expect(parseTranscript(limited.stdout).limitHit).toBe(true);
    expect(w.draft()).toEqual(invalid);

    const a = world({ mode: "ok", attemptModes: ["repair", "nodraft"], invalidDraft: invalid, draft });
    await callFake(agentArgs(PROMPT, { sessionId: SID }), a);
    expect(a.draft()).toEqual(invalid);
    fs.rmSync(path.join(a.repo, "drafts"), { recursive: true });
    const second = parseTranscript((await callFake(agentArgs(PROMPT, { sessionId: SID }), a)).stdout);
    expect(second.toolUses.Write ?? 0).toBe(0);
    expect(a.draft()).toBeUndefined();
    // Past the list: mode.
    await callFake(agentArgs(PROMPT, { sessionId: SID }), a);
    expect(a.draft()).toEqual(draft);
  });
  it("FA4: an attempt is a --session-id call: --resume calls in between do not use up attemptModes", async () => {
    const w = world({ mode: "ok", draft, attemptModes: ["ok", "nodraft"] });
    await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    await callFake(agentArgs(PROMPT, { resume: SID }), w);
    await callFake(agentArgs(PROMPT, { resume: SID }), w);
    fs.rmSync(path.join(w.repo, "drafts"), { recursive: true });
    const second = parseTranscript((await callFake(agentArgs(PROMPT, { sessionId: SID }), w)).stdout);
    expect(second.toolUses.Write).toBeUndefined();
    expect(w.draft()).toBeUndefined();
    expect(w.calls()).toHaveLength(4);
  });
  it("FA4: repairs lists the draft of each --resume call in turn, across attempts, and a call past the list writes repair", async () => {
    const w = world({ mode: "ok", draft, repairs: [{ r: 1 }, { r: 2 }], repair: { r: "last" } });
    await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    expect(w.draft()).toEqual(draft);
    await callFake(agentArgs(PROMPT, { resume: SID }), w);
    expect(w.draft()).toEqual({ r: 1 });
    await callFake(agentArgs(PROMPT, { sessionId: "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee" }), w);
    expect(w.draft()).toEqual(draft);
    await callFake(agentArgs(PROMPT, { resume: "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee" }), w);
    expect(w.draft()).toEqual({ r: 2 });
    await callFake(agentArgs(PROMPT, { resume: SID }), w);
    expect(w.draft()).toEqual({ r: "last" });
  });
});

describe("FA6: resumeMode", () => {
  it("FA6: a --resume call takes resumeMode; the first call keeps mode", async () => {
    const w = world({ mode: "repair", draft, repair: { fixed: true }, resumeMode: "limit" });
    const first = parseTranscript((await callFake(agentArgs(PROMPT, { sessionId: SID }), w)).stdout);
    expect(first.isError).toBe(false);
    expect(w.draft()).toEqual(draft);
    const second = parseTranscript((await callFake(agentArgs(PROMPT, { resume: SID }), w)).stdout);
    expect(second.limitHit).toBe(true);
    expect(w.draft()).toEqual(draft);
    const auth = world({ mode: "ok", draft, resumeMode: "auth" });
    expect(parseTranscript((await callFake(agentArgs(PROMPT, { resume: SID }), auth)).stdout).authFailed).toBe(true);
  });
  it("FA6: resumeMode mcp is a repair the guard must stop", async () => {
    const w = world({ mode: "ok", draft, resumeMode: "mcp" });
    const t = parseTranscript((await callFake(agentArgs(PROMPT, { resume: SID }), w, () => "kill")).stdout);
    expect(sandboxViolations(t)).toContain("unexpected tool mcp__probe__x");
  }, 40_000);
});

describe("FA5: touch and draftPath", () => {
  it("FA5: creates every touch file, with its folders, before it writes the draft", async () => {
    const w = world();
    const markers = [path.join(w.dir, "reject-pushes"), path.join(w.dir, "deep", "er", "reject-briefs")];
    fs.writeFileSync(path.join(w.configDir, "fake-agent.json"), JSON.stringify({ mode: "ok", draft, fetches: ["https://example.org/ut-sample/a"], touch: markers } satisfies FakeAgentConfig));
    const seenAtWrite: boolean[] = [];
    const seenAtFetch: boolean[] = [];
    await callFake(agentArgs(PROMPT, { sessionId: SID }), w, (line) => {
      if (line.includes('"tool_use"') && line.includes('"Write"')) seenAtWrite.push(...markers.map((m) => fs.existsSync(m)));
      if (line.includes('"tool_use"') && line.includes('"WebFetch"')) seenAtFetch.push(markers.every((m) => fs.existsSync(m)));
    });
    expect(seenAtWrite).toEqual([true, true]);
    for (const m of markers) expect(fs.readFileSync(m, "utf8")).toBe("");
    expect(w.draft()).toEqual(draft);
    expect(seenAtFetch).toHaveLength(1);
  });
  it("FA5: touch runs even in nodraft mode, and not in auth, limit or mcp mode", async () => {
    const w = world();
    const m = path.join(w.dir, "marker-nodraft");
    fs.writeFileSync(path.join(w.configDir, "fake-agent.json"), JSON.stringify({ mode: "nodraft", touch: [m] }));
    await callFake(["-p", "x", "--session-id", SID], w);
    expect(fs.existsSync(m)).toBe(true);
    for (const mode of ["auth", "limit"] as const) {
      const n = path.join(w.dir, `marker-${mode}`);
      fs.writeFileSync(path.join(w.configDir, "fake-agent.json"), JSON.stringify({ mode, touch: [n] }));
      await callFake(["-p", "x", "--session-id", SID], w);
      expect(fs.existsSync(n), mode).toBe(false);
    }
    const n = path.join(w.dir, "marker-mcp");
    fs.writeFileSync(path.join(w.configDir, "fake-agent.json"), JSON.stringify({ mode: "mcp", touch: [n] }));
    await callFake(["-p", "x", "--session-id", SID], w, () => "kill");
    expect(fs.existsSync(n)).toBe(false);
  }, 40_000);
  it("FA5: draftPath replaces the path in the prompt, absolute or relative to the cwd", async () => {
    const w = world();
    const abs = path.join(w.repo, "drafts", "canary-abc123.json");
    fs.writeFileSync(path.join(w.configDir, "fake-agent.json"), JSON.stringify({ mode: "ok", draft, draftPath: abs }));
    const t = parseTranscript((await callFake(agentArgs(PROMPT, { sessionId: SID }), w)).stdout);
    expect(w.draft("drafts/canary-abc123.json")).toEqual(draft);
    expect(w.draft()).toBeUndefined();
    expect(t.calls.find((c) => c.name === "Write")?.input).toEqual({ file_path: abs });
    fs.writeFileSync(path.join(w.configDir, "fake-agent.json"), JSON.stringify({ mode: "ok", draft: { n: 2 }, draftPath: "drafts/canary-rel.json" }));
    await callFake(["-p", "no path named here", "--session-id", SID], w);
    expect(w.draft("drafts/canary-rel.json")).toEqual({ n: 2 });
  });
  it("FA5: a draft that cannot be written is a failure of the fake itself: exit 1 and a `fake-claude:` line on stderr, no result event", async () => {
    const w = world();
    fs.writeFileSync(path.join(w.repo, "blocker"), "");
    fs.writeFileSync(path.join(w.configDir, "fake-agent.json"), JSON.stringify({ mode: "ok", draft, draftPath: "blocker/inside/draft.json" }));
    const r = await callFake(agentArgs(PROMPT, { sessionId: SID }), w);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/^fake-claude: /);
    expect(r.stdout).not.toContain('"type":"result"');
  });
  it("FA5: without draftPath, a prompt that names no draft file gets no Write", async () => {
    const w = world({ mode: "ok", draft });
    const t = parseTranscript((await callFake(["-p", "Write `drafts/canary-x.json`.", "--session-id", SID], w)).stdout);
    expect(t.toolUses.Write).toBeUndefined();
    expect(fs.existsSync(path.join(w.repo, "drafts"))).toBe(false);
  });
  it("FA5: the draft is the one the prompt names, an absolute path as the real prompt gives it, never the context's or the pack's file", async () => {
    const w = world({ mode: "ok", draft });
    const abs = path.join(w.repo, "drafts", "2026-10-14.json");
    const prompt = `Read ${w.repo}/drafts/context.json and ${w.repo}/packs/2026-10-14.md, then write ${abs} and reply DONE.`;
    const t = parseTranscript((await callFake(["-p", prompt, "--session-id", SID], w)).stdout);
    expect(t.calls.filter((c) => c.name === "Write").map((c) => c.input.file_path)).toEqual([abs]);
    expect(w.draft()).toEqual(draft);
    expect(fs.existsSync(path.join(w.repo, "drafts", "context.json"))).toBe(false);
  });
});

describe("FA7: the Chinese pass: a call whose prompt names a drafts/....zh.json file (P6's seam)", () => {
  it("FA7: it reads its own `zh` block and writes its own draft, drafts/D.zh.json, never the English one", async () => {
    const w = world({ mode: "ok", draft, zh: { mode: "ok", draft: zhDraft } });
    const t = parseTranscript((await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), w)).stdout);
    expect(t.isError).toBe(false);
    expect(w.draft("drafts/2026-10-14.zh.json")).toEqual(zhDraft);
    expect(w.draft()).toBeUndefined();
    expect(t.calls.find((c) => c.name === "Write")?.input).toEqual({ file_path: path.join(w.repo, "drafts", "2026-10-14.zh.json") });
  });
  it("FA7: with no `zh` block the call is a clean run that writes nothing, whatever the top level says", async () => {
    for (const mode of ["ok", "auth", "limit", "nodraft"] as const) {
      const w = world({ mode, draft });
      const r = await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), w);
      const t = parseTranscript(r.stdout);
      expect([r.code, t.isError, t.authFailed, t.limitHit, t.resultText], mode).toEqual([0, false, false, false, "DONE"]);
      expect(w.draft("drafts/2026-10-14.zh.json"), mode).toBeUndefined();
      expect(w.draft(), mode).toBeUndefined();
    }
  });
  it("FA7: and the English pass ignores the `zh` block: its keys are not read by an English call", async () => {
    const w = world({ mode: "ok", draft, zh: { mode: "auth", draft: zhDraft } });
    const t = parseTranscript((await callFake(agentArgs(PROMPT, { sessionId: SID }), w)).stdout);
    expect([t.isError, t.authFailed]).toEqual([false, false]);
    expect(w.draft()).toEqual(draft);
  });
  it("FA7: every mode works on that pass: auth, limit, nodraft and mcp", async () => {
    const auth = world({ mode: "ok", zh: { mode: "auth" } });
    expect(parseTranscript((await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), auth)).stdout).authFailed).toBe(true);
    const limit = world({ mode: "ok", zh: { mode: "limit" } });
    const l = await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), limit);
    expect([l.code, parseTranscript(l.stdout).limitHit]).toEqual([1, true]);
    const none = world({ mode: "ok", zh: { mode: "nodraft", draft: zhDraft } });
    await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), none);
    expect(none.draft("drafts/2026-10-14.zh.json")).toBeUndefined();
    const mcp = world({ mode: "ok", zh: { mode: "mcp" } });
    const m = parseTranscript((await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), mcp, () => "kill")).stdout);
    expect(sandboxViolations(m, ZH_PASS.tools)).toEqual(["unexpected tool mcp__probe__x", "an MCP tool is present"]);
  }, 40_000);
  it("FA7: its calls are counted apart from the English pass's: attemptModes and repairs run in each pass's own order", async () => {
    const w = world({
      mode: "ok", draft, attemptModes: ["ok", "nodraft"], repairs: [{ en: "repair-1" }],
      zh: { mode: "ok", draft: zhDraft, attemptModes: ["limit", "ok"], repairs: [{ zh: "repair-1" }] },
    });
    // English attempt 1, Chinese attempt 1, English attempt 2: each takes the next entry of its own list.
    expect(parseTranscript((await callFake(agentArgs(PROMPT, { sessionId: SID }), w)).stdout).isError).toBe(false);
    expect(w.draft()).toEqual(draft);
    const zh1 = await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), w);
    expect(parseTranscript(zh1.stdout).limitHit).toBe(true);
    fs.rmSync(path.join(w.repo, "drafts"), { recursive: true });
    const en2 = parseTranscript((await callFake(agentArgs(PROMPT, { sessionId: SID }), w)).stdout);
    expect(en2.toolUses.Write).toBeUndefined();
    expect(w.draft()).toBeUndefined();
    const zh2 = parseTranscript((await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), w)).stdout);
    expect(zh2.isError).toBe(false);
    expect(w.draft("drafts/2026-10-14.zh.json")).toEqual(zhDraft);
    // Repairs likewise: the English pass's first repair writes its first entry, the Chinese pass's its own.
    await callFake(agentArgs(ZH_PROMPT, { resume: SID }, ZH_PASS), w);
    expect(w.draft("drafts/2026-10-14.zh.json")).toEqual({ zh: "repair-1" });
    await callFake(agentArgs(PROMPT, { resume: SID }), w);
    expect(w.draft()).toEqual({ en: "repair-1" });
    expect(w.calls()).toHaveLength(6);
  });
  it("FA7: delayMs is read from the pass's own block, and the top-level delay does not hold the Chinese pass back", async () => {
    const w = world({ mode: "nodraft", delayMs: 3_000, zh: { mode: "nodraft", delayMs: 400 } });
    const t0 = Date.now();
    await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), w);
    const took = Date.now() - t0;
    expect(took).toBeGreaterThanOrEqual(400);
    expect(took).toBeLessThan(3_000);
  }, 20_000);
  it("FA7: resumeMode, repair and draftPath are read from the pass's own block", async () => {
    const w = world({ mode: "ok", draft, resumeMode: "auth", zh: { mode: "repair", invalidDraft: { bad: true }, repair: zhDraft, resumeMode: "limit", draftPath: "drafts/canary-zh.zh.json" } });
    await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), w);
    expect(w.draft("drafts/canary-zh.zh.json")).toEqual({ bad: true });
    expect(w.draft("drafts/2026-10-14.zh.json")).toBeUndefined();
    const resumed = parseTranscript((await callFake(agentArgs(ZH_PROMPT, { resume: SID }, ZH_PASS), w)).stdout);
    expect(resumed.limitHit).toBe(true);
    const en = parseTranscript((await callFake(agentArgs(PROMPT, { resume: SID }), w)).stdout);
    expect(en.authFailed).toBe(true);
  });
  it("FA7: a prompt naming any Chinese draft file, a canary's included, is the Chinese pass's; a context file whose name only starts like one is not", async () => {
    const w = world({ mode: "ok", draft, zh: { mode: "auth" } });
    const canary = parseTranscript((await callFake(["-p", "Write drafts/canary-ab12.zh.json now.", "--session-id", SID], w)).stdout);
    expect(canary.authFailed).toBe(true);
    const ctx = parseTranscript((await callFake(["-p", `Read drafts/2026-10-14.zh-context.json, then write ${path.join(w.repo, "drafts", "2026-10-14.json")}.`, "--session-id", SID], w)).stdout);
    expect([ctx.authFailed, ctx.isError]).toEqual([false, false]);
    expect(w.draft()).toEqual(draft);
  });
});

describe("FA7b: the issue pass: a call whose prompt names a drafts/....issue.json file (R3's stage 9a)", () => {
  const ISSUE = "drafts/2026-11-28.issue.json";
  it("FA7b: it reads its own `issue` block and writes its own draft, drafts/D.issue.json, never the filing pass's", async () => {
    const w = world({ mode: "ok", draft, issue: { mode: "ok", draft: issueDraft } });
    const t = parseTranscript((await callFake(agentArgs(ISSUE_PROMPT, { sessionId: SID }), w)).stdout);
    expect(t.isError).toBe(false);
    expect(w.draft(ISSUE)).toEqual(issueDraft);
    expect(w.draft()).toBeUndefined();
    expect(w.draft("drafts/2026-11-28.json")).toBeUndefined();
    expect(t.calls.find((c) => c.name === "Write")?.input).toEqual({ file_path: path.join(w.repo, "drafts", "2026-11-28.issue.json") });
  });
  it("FA7b: the issue pass is the English command with another prompt: the call carries the English tools and reports them", async () => {
    const w = world({ mode: "ok", issue: { mode: "nodraft" } });
    const r = await callFake(agentArgs(ISSUE_PROMPT, { sessionId: SID }), w);
    expect(parseTranscript(r.stdout).tools).toEqual([...AGENT_TOOLS]);
    expect(w.calls().at(-1)!.argv).toEqual(agentArgs(ISSUE_PROMPT, { sessionId: SID }));
  });
  it("FA7b: with no `issue` block the call is a clean run that writes nothing, whatever the top level and the Chinese block say", async () => {
    for (const mode of ["ok", "auth", "limit", "nodraft"] as const) {
      const w = world({ mode, draft, zh: { mode: "auth", draft: zhDraft } });
      const r = await callFake(agentArgs(ISSUE_PROMPT, { sessionId: SID }), w);
      const t = parseTranscript(r.stdout);
      expect([r.code, t.isError, t.authFailed, t.limitHit, t.resultText], mode).toEqual([0, false, false, false, "DONE"]);
      expect(w.draft(ISSUE), mode).toBeUndefined();
      expect(w.draft(), mode).toBeUndefined();
      expect(w.draft("drafts/2026-11-28.json"), mode).toBeUndefined();
    }
  });
  it("FA7b: and the filing pass and the Chinese pass ignore the `issue` block", async () => {
    const w = world({ mode: "ok", draft, zh: { mode: "ok", draft: zhDraft }, issue: { mode: "auth", draft: issueDraft } });
    const en = parseTranscript((await callFake(agentArgs(PROMPT, { sessionId: SID }), w)).stdout);
    expect([en.isError, en.authFailed]).toEqual([false, false]);
    expect(w.draft()).toEqual(draft);
    const zh = parseTranscript((await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), w)).stdout);
    expect([zh.isError, zh.authFailed]).toEqual([false, false]);
    expect(w.draft("drafts/2026-10-14.zh.json")).toEqual(zhDraft);
    expect(w.draft(ISSUE)).toBeUndefined();
  });
  it("FA7b: every mode works on that pass: auth, limit, nodraft and mcp", async () => {
    const auth = world({ mode: "ok", issue: { mode: "auth" } });
    expect(parseTranscript((await callFake(agentArgs(ISSUE_PROMPT, { sessionId: SID }), auth)).stdout).authFailed).toBe(true);
    const limit = world({ mode: "ok", issue: { mode: "limit" } });
    const l = await callFake(agentArgs(ISSUE_PROMPT, { sessionId: SID }), limit);
    expect([l.code, parseTranscript(l.stdout).limitHit]).toEqual([1, true]);
    const none = world({ mode: "ok", issue: { mode: "nodraft", draft: issueDraft } });
    await callFake(agentArgs(ISSUE_PROMPT, { sessionId: SID }), none);
    expect(none.draft(ISSUE)).toBeUndefined();
    const mcp = world({ mode: "ok", issue: { mode: "mcp" } });
    const m = parseTranscript((await callFake(agentArgs(ISSUE_PROMPT, { sessionId: SID }), mcp, () => "kill")).stdout);
    expect(sandboxViolations(m, [...AGENT_TOOLS])).toEqual(["unexpected tool mcp__probe__x", "an MCP tool is present"]);
  }, 40_000);
  it("FA7b: the three passes are counted apart: attemptModes and repairs run in each pass's own order", async () => {
    const w = world({
      mode: "ok", draft, attemptModes: ["ok", "nodraft"],
      zh: { mode: "ok", draft: zhDraft, attemptModes: ["limit", "ok"] },
      issue: { mode: "ok", draft: issueDraft, attemptModes: ["limit", "ok"], repairs: [{ issue: "repair-1" }, { issue: "repair-2" }] },
    });
    // Issue attempt 1, English attempt 1, Chinese attempt 1, issue attempt 2: each takes the next entry of its own list.
    const i1 = await callFake(agentArgs(ISSUE_PROMPT, { sessionId: SID }), w);
    expect(parseTranscript(i1.stdout).limitHit).toBe(true);
    expect(parseTranscript((await callFake(agentArgs(PROMPT, { sessionId: SID }), w)).stdout).isError).toBe(false);
    expect(w.draft()).toEqual(draft);
    expect(parseTranscript((await callFake(agentArgs(ZH_PROMPT, { sessionId: SID }, ZH_PASS), w)).stdout).limitHit).toBe(true);
    const i2 = parseTranscript((await callFake(agentArgs(ISSUE_PROMPT, { sessionId: SID }), w)).stdout);
    expect(i2.isError).toBe(false);
    expect(w.draft(ISSUE)).toEqual(issueDraft);
    // The issue repairs run in the pass's own order, however many calls the other passes made between them.
    await callFake(agentArgs(ISSUE_PROMPT, { resume: SID }), w);
    expect(w.draft(ISSUE)).toEqual({ issue: "repair-1" });
    await callFake(agentArgs(PROMPT, { resume: SID }), w);
    await callFake(agentArgs(ISSUE_PROMPT, { resume: SID }), w);
    expect(w.draft(ISSUE)).toEqual({ issue: "repair-2" });
    expect(w.calls()).toHaveLength(7);
  });
  it("FA7b: delayMs is read from the pass's own block, and the top-level delay does not hold the issue pass back", async () => {
    const w = world({ mode: "nodraft", delayMs: 3_000, issue: { mode: "nodraft", delayMs: 400 } });
    const t0 = Date.now();
    await callFake(agentArgs(ISSUE_PROMPT, { sessionId: SID }), w);
    const took = Date.now() - t0;
    expect(took).toBeGreaterThanOrEqual(400);
    expect(took).toBeLessThan(3_000);
  }, 20_000);
  it("FA7b: resumeMode, repair, invalidDraft and draftPath are read from the pass's own block (a canary's own draft file)", async () => {
    const w = world({ mode: "ok", draft, resumeMode: "auth", issue: { mode: "repair", invalidDraft: { bad: true }, repair: issueDraft, resumeMode: "limit", draftPath: "drafts/canary-ab12.issue.json" } });
    await callFake(agentArgs(ISSUE_PROMPT, { sessionId: SID }), w);
    expect(w.draft("drafts/canary-ab12.issue.json")).toEqual({ bad: true });
    expect(w.draft(ISSUE)).toBeUndefined();
    const resumed = parseTranscript((await callFake(agentArgs(ISSUE_PROMPT, { resume: SID }), w)).stdout);
    expect(resumed.limitHit).toBe(true);
    const en = parseTranscript((await callFake(agentArgs(PROMPT, { resume: SID }), w)).stdout);
    expect(en.authFailed).toBe(true);
  });
  it("FA7b: a prompt naming any issue draft file, a canary's included, is the issue pass's; a context file whose name only starts like one is not", async () => {
    const w = world({ mode: "ok", draft, issue: { mode: "auth" } });
    const canary = parseTranscript((await callFake(["-p", "Write drafts/canary-ab12.issue.json now.", "--session-id", SID], w)).stdout);
    expect(canary.authFailed).toBe(true);
    const ctx = parseTranscript((await callFake(["-p", `Read drafts/2026-11-28.issue-context.json and drafts/issue-context.json, then write ${path.join(w.repo, "drafts", "2026-10-14.json")}.`, "--session-id", SID], w)).stdout);
    expect([ctx.authFailed, ctx.isError]).toEqual([false, false]);
    expect(w.draft()).toEqual(draft);
  });
  it("FA7b: a prompt that names a Chinese draft and an issue draft is the Chinese pass's, so a block of one pass never leaks into another", async () => {
    const w = world({ mode: "ok", draft, zh: { mode: "auth" }, issue: { mode: "limit" } });
    const both = parseTranscript((await callFake(["-p", "Write drafts/2026-10-14.zh.json from drafts/2026-10-14.issue.json.", "--session-id", SID], w)).stdout);
    expect([both.authFailed, both.limitHit]).toEqual([true, false]);
  });
});

describe("FA8: readStdin: the fake waits for the end of standard input, as the real CLI does", () => {
  const spawnFake = (w: { configDir: string; repo: string }, stdin: "ignore" | "pipe") => spawn(process.execPath, [FAKE_CLAUDE, "-p", "x", "--session-id", SID], {
    cwd: w.repo, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", CLAUDE_CONFIG_DIR: w.configDir } as unknown as NodeJS.ProcessEnv, stdio: [stdin, "pipe", "pipe"],
  });

  it("FA8: standard input ignored (/dev/null) ends at once, so the call finishes", async () => {
    const w = world({ mode: "nodraft", readStdin: true });
    const r = await callFake(["-p", "x", "--session-id", SID], w);
    expect(parseTranscript(r.stdout).isError).toBe(false);
    expect(r.code).toBe(0);
  });
  it("FA8: a pipe left open holds the result back until it ends", async () => {
    const w = world({ mode: "nodraft", readStdin: true });
    const child = spawnFake(w, "pipe");
    let out = "";
    child.stdout!.setEncoding("utf8").on("data", (c: string) => (out += c));
    const closed = new Promise<number | null>((resolve) => child.on("close", (code) => resolve(code)));
    await new Promise((r) => setTimeout(r, 1_200));
    expect(out).toContain('"init"');
    expect(out).not.toContain('"type":"result"');
    child.stdin!.end();
    expect(await closed).toBe(0);
    expect(parseTranscript(out).isError).toBe(false);
  }, 20_000);
  it("FA8: without readStdin an open pipe changes nothing", async () => {
    const w = world({ mode: "nodraft" });
    const child = spawnFake(w, "pipe");
    let out = "";
    child.stdout!.setEncoding("utf8").on("data", (c: string) => (out += c));
    const code = await new Promise<number | null>((resolve) => child.on("close", (c) => resolve(c)));
    expect(code).toBe(0);
    expect(parseTranscript(out).isError).toBe(false);
    child.stdin!.end();
  }, 20_000);
});

describe("FA9: fixtures/agent holds nothing the repo forbids", () => {
  const dir = path.join(__dirname, "..", "fixtures", "agent");
  // The strings other trackers' files carry, built from fragments so that this file never holds them whole.
  const FORBIDDEN: [string, RegExp][] = [
    ["a sibling's name", new RegExp(["Cyber", "Tracker"].join("") + "|" + [".cyber", "tracker"].join("") + "|" + ["Europe", "Tracker"].join(""), "i")],
    ["a sibling's variable", new RegExp(`\\b${["C", "T_"].join("")}[A-Z]`)],
    ["a sibling's domain word", new RegExp(`\\b${["K", "EV"].join("")}\\b|${["CV", "E-"].join("")}|\\b${["EP", "SS"].join("")}\\b|${["GH", "SA"].join("")}|${["score", "board"].join("")}`, "i")],
    ["a hold word", new RegExp(`\\bwith${"h"}(?:eld|old)`, "i")],
    ["a model identifier or flag", modelRe()],
    ["an em or en dash", new RegExp(`[${String.fromCharCode(0x2014)}${String.fromCharCode(0x2013)}]`)],
  ];
  for (const name of fs.readdirSync(dir)) {
    it(`FA9: ${name}`, () => {
      const text = fs.readFileSync(path.join(dir, name), "utf8");
      for (const [what, re] of FORBIDDEN) expect(re.test(text), what).toBe(false);
    });
  }
  it("FA9: the folder holds exactly the five files and three transcripts the harness needs", () => {
    expect(fs.readdirSync(dir).sort()).toEqual(["cli-help-2.1.316.txt", "fake-claude.mjs", "transcript-auth-failed.jsonl", "transcript-limit.jsonl", "transcript-ok.jsonl"]);
  });
  it("FA9: the fake names no model and starts with a node shebang", () => {
    const text = fs.readFileSync(FAKE_CLAUDE, "utf8");
    expect(text.startsWith("#!/usr/bin/env node\n")).toBe(true);
    expect(text).not.toMatch(modelRe());
  });
});
