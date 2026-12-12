// The English drafting agent's harness and sandbox, pinned (SPEC §9.4, §9.5, §8.12, §8.5; P3 item 1). Cyber's tests/agent.test.ts at
// the fork commit 3ced1fb, adapted (its tests A1 to A9), and extended where this project's spec says more: the argument list is read
// back from SPEC.md's own code block, so a spec change or a code change fails one named case; the settings file is read as the
// permission rules it holds and run through a small model of how a rule list decides; the Chinese pass's block of §9.4 is read too,
// to prove that `AgentPass` is the whole of what differs (P6 builds on it). No test here reads the keychain or starts the real CLI:
// the agent is fixtures/agent/fake-claude.mjs behind a #!/bin/sh wrapper, and the CLI's `--help` is a capture. This file holds the
// strings the scans forbid only where it asserts their absence.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { BLOCKED_HOSTS, blockedHostEntries } from "@/lib/vocab";
import { error, warning, type ValidationIssue } from "@/lib/rules/types";
import {
  AGENT_ALLOWED, AGENT_DISALLOWED, AGENT_ENV_KEYS, AGENT_PATH, AGENT_PERMISSION_MODE, AGENT_SETTINGS, AGENT_TOOLS, DEFAULT_CLAUDE_BIN,
  DEFAULT_CLAUDE_CONFIG_DIR, ENGLISH_PASS, ISSUE_PROMPT_VARS, ISSUE_REPAIR_VARS, PROMPT_VARS, REPAIR_VARS, SOFT_GATES, STYLE_FILE, agentArgs,
  agentConfig, agentEnv, agentStopCode, cliVersion, fetchBudgetLeft, issuePromptVars, issueRepairVars, promptVars, renderTemplate, repairIssues,
  repairVars, runAgent, sandboxViolations, type AgentConfig, type AgentPass,
} from "@/scripts/lib/agent";
import { P3_LIMITS } from "@/scripts/lib/clock";
import { runPaths } from "@/scripts/lib/paths";
import * as template from "@/scripts/lib/template";
import { parseTranscript } from "@/scripts/lib/transcript";
import { FAKE_CLAUDE, type FakeAgentConfig } from "./helpers/harness";
import { modelRe } from "./helpers/model-names";
import { dayContextFrom, issueContextMin, SATURDAY } from "./helpers/prompt-world";
import { mondayContext, sundayContext, weekdayContext } from "./helpers/rule-world";

const root = path.join(__dirname, "..");
const read = (rel: string): string => fs.readFileSync(path.join(root, rel), "utf8");
const flat = (s: string): string => s.replace(/\s+/g, " ").trim();
const SPEC = read("SPEC.md");
const settings = JSON.parse(read(AGENT_SETTINGS)) as {
  permissions: { defaultMode: string; allow: string[]; deny: string[] };
  disableAllHooks: boolean;
  env: Record<string, string>;
};
const SID = "11111111-2222-3333-4444-555555555555";
/** The two flags the spec bans, built from fragments (SPEC §0.2: no file of the repo names a model flag). */
const MODEL_FLAG = `${"-".repeat(2)}mod${"el"}`;
const FALLBACK_FLAG = `${"-".repeat(2)}fallback-mod${"el"}`;

/** A temp world: a wrapper at bin/claude that execs this Node on the fake, a config dir and a repo. */
function fakeWorld() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "ut-agent-test-"));
  const bin = path.join(base, "bin", "claude");
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${FAKE_CLAUDE}" "$@"\n`, { mode: 0o755 });
  const configDir = path.join(base, "claude");
  fs.mkdirSync(configDir, { mode: 0o700 });
  const repo = path.join(base, "repo");
  fs.mkdirSync(repo);
  const cfg: AgentConfig = { bin, configDir, repo, token: "test-token-value-0001" };
  return {
    base, bin, cfg,
    fake: (c: FakeAgentConfig) => fs.writeFileSync(path.join(configDir, "fake-agent.json"), JSON.stringify(c)),
    calls: () => fs.readFileSync(path.join(configDir, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { argv: string[]; envKeys: string[]; cwd: string }),
    script: (name: string, body: string) => {
      const p = path.join(base, "bin", name);
      fs.writeFileSync(p, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
      return p;
    },
    dispose: () => fs.rmSync(base, { recursive: true, force: true }),
  };
}

/**
 * The Options section of `claude --help` for the pinned CLI, 2.1.316 (Appendix C), captured in P3. Two edits: the model and
 * fallback-model entries are cut (no model identifier in the repo, SPEC §0.2), and its em and en dashes are plain hyphens. A CLI
 * update PR captures it again and renames the file.
 */
const HELP_FILE = path.join(root, "fixtures", "agent", "cli-help-2.1.316.txt");

/** Each option of a --help text by every name it has ("-p, --print" gives two), with the entry's whole text. */
function helpOptions(help: string): Map<string, string> {
  const entries = new Map<string, string>();
  let names: string[] = [];
  let text = "";
  const flush = () => { for (const n of names) entries.set(n, text); };
  for (const line of help.split("\n")) {
    const m = /^ {2}(-[^\s,<[]+(?:, -[^\s,<[]+)*)/.exec(line);
    if (m) {
      flush();
      names = m[1]!.split(", ");
      text = line;
    } else if (names.length) text += `\n${line}`;
  }
  flush();
  return entries;
}

/** The quoted values of an option's "(choices: ...)" list. */
const choicesOf = (entry: string): string[] => [...(/\(choices:([^)]*)\)/.exec(entry)?.[1] ?? "").split(/default:/)[0]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);

/** Names the shell and macOS add to every process, even with an empty environment (seen on Kobol). */
const OS_ADDED = new Set(["PWD", "SHLVL", "_", "__CF_USER_TEXT_ENCODING"]);

// ── SPEC.md's own code blocks ────────────────────────────────────────────────────────────────────

/** The first fenced block after the bullet that starts with `bullet`, without its fences. */
function specBlock(bullet: string): string {
  const at = SPEC.indexOf(bullet);
  if (at < 0) throw new Error(`SPEC.md has no bullet starting ${bullet}`);
  const open = SPEC.indexOf("```", at);
  const start = SPEC.indexOf("\n", open) + 1;
  const close = SPEC.indexOf("\n```", start);
  return SPEC.slice(start, close);
}

/** Splits shell text into words: a trailing backslash joins lines, double and single quotes group a word (and are dropped). */
function shellWords(block: string): string[] {
  const text = block.replace(/\\\n/g, " ");
  const out: string[] = [];
  for (let i = 0; i < text.length;) {
    const c = text[i]!;
    if (/\s/.test(c)) { i += 1; continue; }
    if (c === '"' || c === "'") {
      const j = text.indexOf(c, i + 1);
      out.push(text.slice(i + 1, j));
      i = j + 1;
    } else {
      const word = /^\S+/.exec(text.slice(i))![0];
      out.push(word);
      i += word.length;
    }
  }
  return out;
}

/** A word list as its flags, in order, each with the words that follow it up to the next flag. */
function flagGroups(words: readonly string[]): [string, string[]][] {
  const groups: [string, string[]][] = [];
  for (const w of words) {
    if (w.startsWith("-")) groups.push([w, []]);
    else groups.at(-1)![1].push(w);
  }
  return groups;
}

const ENGLISH_BLOCK = specBlock("- **The English pass** (`scripts/lib/agent.ts`");
const CHINESE_BLOCK = specBlock("- **The Chinese pass** (`scripts/lib/zh-pass.ts`)");

// ── A model of how the settings file's rules decide ──────────────────────────────────────────────

/** A permission specifier as a regular expression: `**` crosses folders, `*` does not, a leading `**` + slash matches at any depth. */
function globRe(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length;) {
    if (glob.startsWith("**/", i)) { re += "(?:.*/)?"; i += 3; }
    else if (glob.startsWith("/**", i)) { re += "/.*"; i += 3; }
    else if (glob[i] === "*") { re += "[^/]*"; i += 1; }
    else { re += glob[i]!.replace(/[.+?^${}()|[\]\\]/g, "\\$&"); i += 1; }
  }
  return new RegExp(`^${re}$`);
}

/** Whether one rule (`Tool` or `Tool(specifier)`) names this call: a path for a file tool, a host for WebFetch. */
function ruleMatches(rule: string, tool: string, target: string): boolean {
  const m = /^([A-Za-z]+)(?:\((.*)\))?$/.exec(rule);
  if (!m) throw new Error(`not a rule: ${rule}`);
  if (m[1] !== tool) return false;
  if (m[2] === undefined) return true;
  if (tool === "WebFetch") {
    const domain = m[2].replace(/^domain:/, "");
    return domain.startsWith("*.") ? target.endsWith(domain.slice(1)) : target === domain;
  }
  return globRe(m[2]).test(target);
}

/** dontAsk mode: a deny rule wins over an allow rule, and a call that no rule names is denied (never asked). */
function decide(rules: { allow: readonly string[]; deny: readonly string[] }, tool: string, target = ""): "allow" | "deny" {
  if (rules.deny.some((r) => ruleMatches(r, tool, target))) return "deny";
  return rules.allow.some((r) => ruleMatches(r, tool, target)) ? "allow" : "deny";
}

describe("A1: agentArgs (SPEC §9.4)", () => {
  const args = agentArgs("PROMPT", { sessionId: SID });

  it("A1: is exactly the pinned list, prompt first, with --session-id", () => {
    expect(args).toEqual([
      "-p", "PROMPT",
      "--session-id", SID,
      "--output-format", "stream-json",
      "--verbose",
      "--restricted",
      "--safe-mode",
      "--disable-slash-commands",
      "--tools", "WebSearch,WebFetch,Read,Glob,Grep,Write,Edit",
      "--settings", "routine/agent-settings.json",
      "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
      "--permission-mode", "dontAsk",
      "--permission-prompts", "none",
      "--allowedTools", "WebSearch", "WebFetch", "Read", "Glob", "Grep", "Write(drafts/**)", "Edit(drafts/**)",
      "--disallowedTools", "Bash", "Agent", "Task", "NotebookEdit",
    ]);
    expect(args[args.length - 4]).toBe("Bash");
  });
  it("A1: a repair has the same flags with --resume in place of --session-id", () => {
    const r = agentArgs("P", { resume: SID });
    expect(r.slice(0, 4)).toEqual(["-p", "P", "--resume", SID]);
    expect(r).not.toContain("--session-id");
    expect(r.slice(4)).toEqual(args.slice(4));
  });
  it("A1: the prompt is one argument whatever it holds, and comes before every variadic list", () => {
    const text = '--tools Bash "quoted" \n second line {{X}}';
    const a = agentArgs(text, { sessionId: SID });
    expect(a.slice(0, 2)).toEqual(["-p", text]);
    expect(a.indexOf("-p")).toBeLessThan(a.indexOf("--allowedTools"));
    expect(a.filter((x) => x === "--tools")).toHaveLength(1);
  });
  it("A1: never names a model, a bypass mode, skipped permissions, --bare or --add-dir", () => {
    for (const a of [args, agentArgs("P", { resume: SID })]) {
      expect(a.join(" ")).not.toMatch(modelRe());
      expect(a.join(" ")).not.toMatch(/bypassPermissions|--dangerously|--bare\b|--add-dir/);
    }
  });
  it("A1: every flag is in the pinned CLI's help (fixtures/agent/cli-help-2.1.316.txt, captured in P3), each fixed value among its choices", () => {
    const flags = [...new Set(args.filter((a) => a.startsWith("-")))];
    expect(flags).toEqual([
      "-p", "--session-id", "--output-format", "--verbose", "--restricted", "--safe-mode", "--disable-slash-commands", "--tools",
      "--settings", "--strict-mcp-config", "--mcp-config", "--permission-mode", "--permission-prompts", "--allowedTools", "--disallowedTools",
    ]);
    const help = helpOptions(read("fixtures/agent/cli-help-2.1.316.txt"));
    const repair = agentArgs("P", { resume: SID });
    for (const f of new Set([...flags, ...repair.filter((a) => a.startsWith("-"))])) expect(help.has(f), `${f} is not in the 2.1.316 help`).toBe(true);
    const valueOf = (flag: string) => args[args.indexOf(flag) + 1]!;
    for (const flag of ["--output-format", "--permission-mode", "--permission-prompts"]) {
      expect(choicesOf(help.get(flag)!), flag).toContain(valueOf(flag));
    }
    expect(valueOf("--permission-mode")).toBe("dontAsk");
  });
  it("A1: the help capture is read as options, so a flag the version lacks fails", () => {
    const help = helpOptions(fs.readFileSync(HELP_FILE, "utf8"));
    expect(fs.readFileSync(HELP_FILE, "utf8").startsWith("Options:\n")).toBe(true);
    expect(help.size).toBeGreaterThan(60);
    expect(help.get("-p")).toBe(help.get("--print"));
    expect(help.get("--allowedTools")).toBe(help.get("--allowed-tools"));
    expect(help.has("--resume") && help.has("-r")).toBe(true);
    expect(choicesOf(help.get("--permission-prompts")!)).toEqual(["host", "none"]);
    expect(choicesOf(help.get("--permission-mode")!)).toEqual(["acceptEdits", "auto", "bypassPermissions", "manual", "dontAsk", "plan"]);
    for (const absent of ["--no-such-flag", "--permission-prompt", "--strict-mcp", "--mod" + "el", "--fallback-mod" + "el"]) expect(help.has(absent), absent).toBe(false);
    // A description that mentions a flag in passing does not make it an option.
    expect(help.has("--system-prompt-file")).toBe(false);
  });
  it("A1: the pinned version is the one the capture is named for and the spec pins", () => {
    expect(fs.existsSync(HELP_FILE)).toBe(true);
    expect(SPEC).toContain("claude-code@<version>");
    expect(fs.readdirSync(path.join(root, "fixtures", "agent")).filter((f) => f.startsWith("cli-help-"))).toEqual(["cli-help-2.1.316.txt"]);
  });
});

describe("A1b: SPEC §9.4's code blocks, read back (the spec and the code move together)", () => {
  const words = shellWords(ENGLISH_BLOCK);

  it("the English pass's block is the command: the binary, then exactly agentArgs()", () => {
    expect(words[0]).toBe("$UT_CLAUDE_BIN");
    expect(words.slice(1)).toEqual(agentArgs("<rendered routine/PROMPT.md>", { sessionId: "<uuid>" }));
  });
  it("the tokenizer reads what it must: continuation lines, quotes kept apart, the single-quoted JSON as one word", () => {
    expect(shellWords('a "b c" \\\n d \'{"x":{}}\'')).toEqual(["a", "b c", "d", '{"x":{}}']);
    expect(words).toContain('{"mcpServers":{}}');
    expect(words).toContain("Write(drafts/**)");
    expect(flagGroups(words.slice(1)).map(([f]) => f)).toEqual(flagGroups(agentArgs("p", { sessionId: SID })).map(([f]) => f));
  });
  it("the spec's English lists are the code's constants", () => {
    const g = new Map(flagGroups(words.slice(1)));
    expect(g.get("--tools")).toEqual([AGENT_TOOLS.join(",")]);
    expect(g.get("--settings")).toEqual([AGENT_SETTINGS]);
    expect(g.get("--allowedTools")).toEqual([...AGENT_ALLOWED]);
    expect(g.get("--disallowedTools")).toEqual([...AGENT_DISALLOWED]);
    expect(g.get("--permission-mode")).toEqual([AGENT_PERMISSION_MODE]);
  });
  it("the spec says what the passes share: stdin ignored, the repo root as the working directory, the repair on --resume", () => {
    const bullet = flat(SPEC.slice(SPEC.indexOf("- **The English pass**"), SPEC.indexOf("- **The Chinese pass**")));
    expect(bullet).toContain("working directory the repo root, stdin ignored");
    expect(flat(SPEC)).toContain("**Repairs** use `--resume <uuid>` with the rendered repair prompt; attempt 2 starts a new session.");
    expect(flat(SPEC)).toContain(`**No \`${MODEL_FLAG}\` or \`${FALLBACK_FLAG}\`.**`);
  });

  describe("the Chinese pass: the same flags except five (P6 builds its pass on AgentPass)", () => {
    const zh = flagGroups(shellWords(CHINESE_BLOCK));
    const zhMap = new Map(zh);
    const PASS: AgentPass = {
      tools: zhMap.get("--tools")![0]!.split(","),
      settings: zhMap.get("--settings")![0]!,
      allowed: zhMap.get("--allowedTools")!,
      disallowed: zhMap.get("--disallowedTools")!,
    };

    it("the block changes the prompt, the tools, the settings file and the two lists, and nothing else", () => {
      expect(zh.map(([f]) => f)).toEqual(["-p", "--tools", "--settings", "--allowedTools", "--disallowedTools"]);
      expect(zhMap.get("-p")).toEqual(["<rendered routine/PROMPT-ZH.md>"]);
      expect(PASS.tools).toEqual(["WebFetch", "Read", "Write", "Edit"]);
      expect(PASS.settings).toBe("routine/agent-settings-zh.json");
    });
    it("agentArgs() with that pass is the English command with exactly those five replaced, in place", () => {
      const expected = flagGroups(words.slice(1)).flatMap(([flag, values]): string[] => [flag, ...(zhMap.get(flag) ?? values)]);
      expect(agentArgs("<rendered routine/PROMPT-ZH.md>", { sessionId: "<uuid>" }, PASS)).toEqual(expected);
    });
    it("a repair of that pass resumes the same way, and the English pass is still the default", () => {
      const r = agentArgs("R", { resume: SID }, PASS);
      expect(r.slice(0, 4)).toEqual(["-p", "R", "--resume", SID]);
      expect(r).toContain("WebFetch,Read,Write,Edit");
      expect(agentArgs("R", { resume: SID })).toEqual(agentArgs("R", { resume: SID }, ENGLISH_PASS));
    });
    it("the pass's settings path may be absolute (the fallback of §9.4 runs it from drafts/zh-pass/) and is passed as given", () => {
      const abs: AgentPass = { ...PASS, settings: "/work/ut/routine/agent-settings-zh.json" };
      const a = agentArgs("P", { sessionId: SID }, abs);
      expect(a[a.indexOf("--settings") + 1]).toBe("/work/ut/routine/agent-settings-zh.json");
    });
    it("sandboxViolations() takes the pass's own list: four tools are clean for it and an error for the English pass", () => {
      const init = { tools: PASS.tools, mcpServers: [], permissionMode: "dontAsk" };
      expect(sandboxViolations(init, PASS.tools)).toEqual([]);
      expect(sandboxViolations(init)).toEqual(["missing tool WebSearch", "missing tool Glob", "missing tool Grep"]);
      expect(sandboxViolations({ ...init, tools: [...PASS.tools, "Glob"] }, PASS.tools)).toEqual(["unexpected tool Glob"]);
    });
  });
});

describe("A2: the agent's environment (SPEC §9.4)", () => {
  it("A2: agentEnv has exactly the seven keys, the fixed PATH and the token only as CLAUDE_CODE_OAUTH_TOKEN", () => {
    const env = agentEnv({ configDir: "/c/claude", token: "tok-123456789" });
    expect(Object.keys(env)).toEqual([...AGENT_ENV_KEYS]);
    expect(env).toEqual({
      HOME: os.homedir(), PATH: "/opt/homebrew/bin:/usr/bin:/bin", TZ: "Asia/Taipei", LANG: "en_US.UTF-8",
      CLAUDE_CONFIG_DIR: "/c/claude", CLAUDE_CODE_OAUTH_TOKEN: "tok-123456789", DISABLE_AUTOUPDATER: "1",
    });
    expect(AGENT_PATH).toBe("/opt/homebrew/bin:/usr/bin:/bin");
    expect(Object.entries(env).filter(([, v]) => v.includes("tok-123456789")).map(([k]) => k)).toEqual(["CLAUDE_CODE_OAUTH_TOKEN"]);
  });
  it("A2: the names are the spec's, which names them in one bullet", () => {
    const bullet = flat(SPEC.slice(SPEC.indexOf("- **Environment**"), SPEC.indexOf("- **The English pass**")));
    for (const k of AGENT_ENV_KEYS) expect(bullet, k).toContain(`\`${k}`);
    expect(bullet).toContain("never a GitHub credential");
    expect(Object.keys(agentEnv({ configDir: "/c", token: "t" })).some((k) => /^(GH|GITHUB)_/.test(k))).toBe(false);
  });
  it("A2: HOME is the user's home as the OS reports it (it follows $HOME), not a fixed path", () => {
    const saved = process.env.HOME;
    process.env.HOME = "/home/ut-test-user";
    try {
      expect(agentEnv({ configDir: "/c", token: "t" }).HOME).toBe("/home/ut-test-user");
    } finally {
      if (saved === undefined) delete process.env.HOME;
      else process.env.HOME = saved;
    }
  });
  it("A2: is built from nothing: no session variable, proxy or GitHub credential gets through", () => {
    const before = { ...process.env };
    process.env.GH_TOKEN = "x";
    process.env.HTTPS_PROXY = "http://proxy.invalid:1";
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "ambient";
    try {
      const env = agentEnv({ configDir: "/c", token: "t" });
      expect(Object.keys(env).sort()).toEqual([...AGENT_ENV_KEYS].sort());
      expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe("t");
    } finally {
      process.env = before;
    }
  });

  const w = fakeWorld();
  afterAll(() => w.dispose());
  it("A2: the child sees exactly those names, and the token is in no argument", async () => {
    w.fake({ mode: "nodraft" });
    const r = await runAgent("Say OK", w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "t.jsonl"), sessionId: SID });
    expect(r.transcript.isError).toBe(false);
    const call = w.calls().at(-1)!;
    expect(call.envKeys.filter((k) => !OS_ADDED.has(k)).sort()).toEqual([...AGENT_ENV_KEYS].sort());
    expect(call.argv).toEqual(agentArgs("Say OK", { sessionId: SID }));
    expect(JSON.stringify(call.argv)).not.toContain(w.cfg.token);
    expect(fs.readFileSync(path.join(w.cfg.configDir, "calls.jsonl"), "utf8")).not.toContain(w.cfg.token);
    expect(fs.realpathSync(call.cwd)).toBe(fs.realpathSync(w.cfg.repo));
  });
  it("A2: the token is in no file the call leaves: not the transcript, not its stderr", async () => {
    w.fake({ mode: "ok", draft: { a: 1 } });
    const file = path.join(w.base, "logs", "tok.jsonl");
    await runAgent("Write `drafts/2026-10-14.json`.", w.cfg, { timeoutMs: 30_000, transcriptFile: file, sessionId: SID });
    expect(fs.readFileSync(file, "utf8")).not.toContain(w.cfg.token);
    expect(fs.readFileSync(`${file}.stderr`, "utf8")).not.toContain(w.cfg.token);
  });
});

describe("A3: agentConfig (SPEC §9.4, §9.7)", () => {
  const saved = { bin: process.env.UT_CLAUDE_BIN, dir: process.env.UT_CLAUDE_CONFIG_DIR };
  afterEach(() => {
    for (const [k, v] of [["UT_CLAUDE_BIN", saved.bin], ["UT_CLAUDE_CONFIG_DIR", saved.dir]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("A3: defaults to the Kobol paths the spec names", () => {
    expect(agentConfig("/repo", "tok", {})).toEqual({ bin: DEFAULT_CLAUDE_BIN, configDir: DEFAULT_CLAUDE_CONFIG_DIR, repo: "/repo", token: "tok" });
    expect(DEFAULT_CLAUDE_BIN).toBe("/Users/kobol/.unveiling/cli/node_modules/.bin/claude");
    expect(DEFAULT_CLAUDE_CONFIG_DIR).toBe("/Users/kobol/.unveiling/claude");
    const spec = flat(SPEC);
    expect(spec).toContain("Binary `/Users/kobol/.unveiling/cli/node_modules/.bin/claude` (`UT_CLAUDE_BIN`)");
    expect(spec).toContain("**Config dir:** `/Users/kobol/.unveiling/claude` (`UT_CLAUDE_CONFIG_DIR`), mode 700.");
  });
  it("A3: UT_CLAUDE_BIN and UT_CLAUDE_CONFIG_DIR override them, read at call time", () => {
    expect(agentConfig("/r", "t", { UT_CLAUDE_BIN: "/x/claude", UT_CLAUDE_CONFIG_DIR: "/x/config" })).toMatchObject({ bin: "/x/claude", configDir: "/x/config" });
    process.env.UT_CLAUDE_BIN = "/first/claude";
    process.env.UT_CLAUDE_CONFIG_DIR = "/first/config";
    expect(agentConfig("/r", "t")).toMatchObject({ bin: "/first/claude", configDir: "/first/config" });
    process.env.UT_CLAUDE_BIN = "/second/claude";
    delete process.env.UT_CLAUDE_CONFIG_DIR;
    expect(agentConfig("/r", "t")).toMatchObject({ bin: "/second/claude", configDir: DEFAULT_CLAUDE_CONFIG_DIR });
  });
  it("A3: an empty override is no override, and an ambient CLAUDE_CONFIG_DIR (JL's own) is never read", () => {
    expect(agentConfig("/r", "t", { UT_CLAUDE_BIN: "", UT_CLAUDE_CONFIG_DIR: "" })).toMatchObject({ bin: DEFAULT_CLAUDE_BIN, configDir: DEFAULT_CLAUDE_CONFIG_DIR });
    expect(agentConfig("/r", "t", { CLAUDE_CONFIG_DIR: "/home/jl/.claude" }).configDir).toBe(DEFAULT_CLAUDE_CONFIG_DIR);
  });
  it("A3: the repo and the token are carried as given", () => {
    expect(agentConfig("/some/repo", "the-token", {})).toMatchObject({ repo: "/some/repo", token: "the-token" });
  });
});

describe("A4: routine/agent-settings.json (SPEC §9.5)", () => {
  const deny = settings.permissions.deny;

  it("A4: denies by default and allows only the drafting tools", () => {
    expect(settings.permissions.defaultMode).toBe("dontAsk");
    expect(settings.permissions.allow).toEqual([...AGENT_ALLOWED]);
    expect(settings.disableAllHooks).toBe(true);
    expect(settings.env).toEqual({ DISABLE_AUTOUPDATER: "1" });
    expect(Object.keys(settings).sort()).toEqual(["disableAllHooks", "env", "permissions"]);
    expect(Object.keys(settings.permissions).sort()).toEqual(["allow", "defaultMode", "deny"]);
  });
  it("A4: starts with the fixed deny entries: the four tools, the reads (seed added here), then writes and edits outside drafts/", () => {
    expect(deny.slice(0, 22)).toEqual([
      "Bash", "Agent", "Task", "NotebookEdit",
      "Read(**/.git/**)", "Read(cache/**)", "Read(logs/**)", "Read(needs-review/**)", "Read(content/**)", "Read(seed/**)",
      "Write(content/**)", "Edit(content/**)", "Write(config/**)", "Edit(config/**)",
      "Write(routine/**)", "Edit(routine/**)", "Write(scripts/**)", "Edit(scripts/**)",
      "Write(lib/**)", "Edit(lib/**)", "Write(packs/**)", "Edit(packs/**)",
    ]);
    for (const t of AGENT_DISALLOWED) expect(deny).toContain(t);
  });
  it("A4: then holds both domain forms of every BLOCKED_HOSTS host entry, in order, then the two suffixes", () => {
    const hosts = blockedHostEntries();
    const expected = [...hosts.flatMap((h) => [`WebFetch(domain:${h})`, `WebFetch(domain:*.${h})`]), "WebFetch(domain:*.onion)", "WebFetch(domain:*.i2p)"];
    expect(deny.slice(22)).toEqual(expected);
    // A host entry has a dot inside it, no slash and no leading dot: a label (`sci-hub`) has no dot, a suffix starts with one, a path holds a slash.
    expect(hosts).toEqual(BLOCKED_HOSTS.map((b) => b.pattern).filter((p) => p.includes(".") && !p.startsWith(".") && !p.includes("/")));
    expect(hosts.length).toBeGreaterThan(30);
    expect(new Set(deny).size).toBe(deny.length);
  });
  it("A4: the entries that have no domain form are left out: paths, suffixes and the shadow-library labels", () => {
    const joined = deny.join("\n");
    expect(joined).toContain("domain:sci-hub.se");
    expect(joined).toContain("domain:*.archive.org");
    for (const label of ["sci-hub", "libgen", "z-lib", "z-library", "annas-archive"]) expect(deny, label).not.toContain(`WebFetch(domain:${label})`);
    expect(deny.some((d) => d.includes("google.com/url") || d.includes("shodan.io/search"))).toBe(false);
    expect(deny.some((d) => d === "WebFetch(domain:.onion)" || d === "WebFetch(domain:*..onion)")).toBe(false);
  });
  it("A4: press hosts are not on the fetch deny list: the agent may read news to find the primary record (SPEC §9.5)", () => {
    for (const host of ["www.nytimes.com", "www.reuters.com", "www.bbc.com", "www.eurekalert.org", "phys.org", "www.nature.com", "arxiv.org", "doi.org"]) {
      expect(decide(settings.permissions, "WebFetch", host), host).toBe("allow");
    }
  });
  it("A4: SPEC §9.5 says the same in words: the fixed part, then two entries per host, then the two suffixes", () => {
    const text = flat(SPEC.slice(SPEC.indexOf("### 9.5 Agent sandboxes"), SPEC.indexOf("`routine/agent-settings-zh.json` (Chinese):")));
    expect(text).toContain("`routine/agent-settings.json` (English), Cyber's fixed part exactly (allow WebSearch, WebFetch, Read, Glob, Grep, `Write(drafts/**)`, `Edit(drafts/**)`; deny Bash, Agent, Task, NotebookEdit, reads of `.git`, `cache`, `logs`, `needs-review`, `content` and, added here, `seed`, and writes and edits in `content`, `config`, `routine`, `scripts`, `lib` and `packs`, every other write and edit being refused because `dontAsk` allows only what a rule names; `disableAllHooks`; `DISABLE_AUTOUPDATER`)");
    expect(text).toContain("then the WebFetch deny list built from `BLOCKED_HOSTS`, two entries per plain host entry (`domain:<host>`, `domain:*.<host>`;");
    expect(text).toContain("then `*.onion` and `*.i2p`");
    expect(text).toContain("Press hosts are not on the fetch deny list");
    expect(text).toContain("Two settings files, passed with `--settings`, never in `.claude/settings.json`.");
  });
  it("A4: is never in .claude/settings.json, and there are no hooks or MCP servers in the repo", () => {
    expect(fs.existsSync(path.join(root, ".claude", "settings.json"))).toBe(false);
    expect(fs.existsSync(path.join(root, ".mcp.json"))).toBe(false);
    expect(JSON.stringify(settings)).not.toMatch(/"hooks"|mcpServers|enableAllProjectMcpServers/);
  });
  it("A4: the file is the one the pass names, in the form the generator writes (two-space JSON, a final newline)", () => {
    const text = read(AGENT_SETTINGS);
    expect(text).toBe(`${JSON.stringify(settings, null, 2)}\n`);
    expect(ENGLISH_PASS.settings).toBe(AGENT_SETTINGS);
    expect(fs.existsSync(path.join(root, ENGLISH_PASS.settings))).toBe(true);
  });
});

describe("A4b: the rules as a permission model (what the file says, applied; the real CLI is a Kobol check)", () => {
  const rules = settings.permissions;
  const rel = (p: string) => path.relative(root, p);

  it("the model: a deny wins over an allow, a call no rule names is denied, `**` crosses folders and `*` does not", () => {
    const r = { allow: ["Read", "Write(drafts/**)"], deny: ["Read(content/**)"] };
    expect(decide(r, "Read", "content/a.json")).toBe("deny");
    expect(decide(r, "Read", "drafts/a.json")).toBe("allow");
    expect(decide(r, "Write", "drafts/x/y.json")).toBe("allow");
    expect(decide(r, "Write", "other/y.json")).toBe("deny");
    expect(decide(r, "Edit", "drafts/a.json")).toBe("deny");
    expect(decide({ allow: [], deny: [] }, "Read", "a")).toBe("deny");
    expect(globRe("**/.git/**").test(".git/config")).toBe(true);
    expect(globRe("**/.git/**").test("a/b/.git/config")).toBe(true);
    expect(globRe("**/.git/**").test("a/.github/x")).toBe(false);
    expect(globRe("a/*.json").test("a/b.json")).toBe(true);
    expect(globRe("a/*.json").test("a/b/c.json")).toBe(false);
    expect(ruleMatches("WebFetch(domain:*.x.org)", "WebFetch", "a.x.org")).toBe(true);
    expect(ruleMatches("WebFetch(domain:*.x.org)", "WebFetch", "x.org")).toBe(false);
    expect(ruleMatches("WebFetch(domain:*.x.org)", "WebFetch", "ax.org")).toBe(false);
    expect(ruleMatches("WebFetch(domain:x.org)", "WebFetch", "a.x.org")).toBe(false);
  });
  it("a read of any stored or runtime folder is denied: cache, logs, needs-review, content, seed and any .git", () => {
    for (const p of ["cache/feeds/index.json", "logs/runs.jsonl", "needs-review/2026-10-14/x.md", "content/findings/bio-2026-0001.json", "seed/ledger.json",
      ".git/config", "sub/.git/HEAD", "content/state/pace.json"]) {
      expect(decide(rules, "Read", p), p).toBe("deny");
    }
  });
  it("the files the prompts name can be read, and the draft written and edited (paths from promptVars, relative to the repo)", () => {
    const v = promptVars({ root, date: "2026-10-14", context: weekdayContext(), fetchBudget: 12, maxFindings: 5 });
    for (const key of ["CONTEXT_PATH", "PACK_MD_PATH", "SCHEMA_PATH", "STYLE_PATH", "DRAFT_PATH"] as const) expect(decide(rules, "Read", rel(v[key])), key).toBe("allow");
    expect(rel(v.DRAFT_PATH)).toBe("drafts/2026-10-14.json");
    expect(decide(rules, "Write", rel(v.DRAFT_PATH))).toBe("allow");
    expect(decide(rules, "Edit", rel(v.DRAFT_PATH))).toBe("allow");
    expect(decide(rules, "Glob", "drafts")).toBe("allow");
    expect(decide(rules, "Grep", "drafts")).toBe("allow");
    expect(decide(rules, "WebSearch")).toBe("allow");
  });
  it("a write or an edit outside drafts/ is denied, a file in a folder with a deny rule and one no rule names alike", () => {
    for (const p of ["content/findings/x.json", "config/run.json", "routine/PROMPT.md", "scripts/daily.ts", "lib/vocab.ts", "packs/2026-10-14.md",
      "package.json", "SPEC.md", "AGENTS.md", "fixtures/x.json", ".github/workflows/ci.yml", "tests/x.test.ts", "app/page.tsx", "seed/x.json", "../outside.json"]) {
      expect(decide(rules, "Write", p), `Write ${p}`).toBe("deny");
      expect(decide(rules, "Edit", p), `Edit ${p}`).toBe("deny");
    }
    for (const p of ["drafts/2026-10-14.json", "drafts/notes.txt", "drafts/canary-ab12.json", "drafts/zh-pass/x.json"]) {
      expect(decide(rules, "Write", p), `Write ${p}`).toBe("allow");
    }
  });
  it("Bash, Agent, Task and NotebookEdit are denied outright, whatever they are asked", () => {
    for (const tool of ["Bash", "Agent", "Task", "NotebookEdit"]) expect(decide(rules, tool, "anything"), tool).toBe("deny");
    expect(decide(rules, "Bash", "git status")).toBe("deny");
  });
  it("a fetch of an ordinary host passes, and every blocked host, its subdomains and the onion and i2p suffixes are refused", () => {
    expect(decide(rules, "WebFetch", "www.nature.com")).toBe("allow");
    expect(decide(rules, "WebFetch", "example.org")).toBe("allow");
    for (const h of blockedHostEntries()) {
      expect(decide(rules, "WebFetch", h), h).toBe("deny");
      expect(decide(rules, "WebFetch", `www.${h}`), `www.${h}`).toBe("deny");
      expect(decide(rules, "WebFetch", `a.b.${h}`), `a.b.${h}`).toBe("deny");
    }
    for (const h of ["sci-hub.se", "www.sci-hub.se", "pastebin.com", "web.archive.org", "gist.github.com", "x.onion", "a.b.i2p", "bit.ly"]) {
      expect(decide(rules, "WebFetch", h), h).toBe("deny");
    }
  });
  it("a host that only ends in a blocked name is not blocked (the dot is part of the rule)", () => {
    expect(decide(rules, "WebFetch", "notpastebin.com")).toBe("allow");
    expect(decide(rules, "WebFetch", "pastebin.com.example.org")).toBe("allow");
  });
});

describe("A5, A6: runAgent on the fake CLI", () => {
  const w = fakeWorld();
  afterAll(() => w.dispose());

  it("A5: ok mode: the transcript is parsed, the session id echoed and the sandbox clean", async () => {
    const draft = { schema_version: 1, date: "2026-10-14" };
    w.fake({ mode: "ok", draft, fetches: ["https://example.org/ut-sample/a"], searches: 2 });
    const lines: string[] = [];
    const file = path.join(w.base, "logs", "2026-10-14.agent-1.jsonl");
    const r = await runAgent("Write `drafts/2026-10-14.json` now.", w.cfg, { timeoutMs: 30_000, transcriptFile: file, sessionId: SID, onLine: (l) => { lines.push(l); } });
    expect(r.sessionId).toBe(SID);
    expect(r.transcript.sessionId).toBe(SID);
    expect(r.sandbox).toEqual([]);
    expect(r.transcript.isError).toBe(false);
    expect(r.transcript.toolUses).toEqual({ WebFetch: 1, WebSearch: 2, Write: 1 });
    expect(r.transcript.fetchedOk).toEqual(["https://example.org/ut-sample/a"]);
    expect(r.transcript.usage).toEqual({ input: 1000, output: 200 });
    expect(r.run.code).toBe(0);
    expect(r.raw).toBe(fs.readFileSync(file, "utf8"));
    expect(lines.filter((l) => l.trim()).length).toBe(r.raw.trim().split("\n").length);
    expect(fs.existsSync(`${file}.stderr`)).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(w.cfg.repo, "drafts", "2026-10-14.json"), "utf8"))).toEqual(draft);
  });
  it("A5: the call is made from the repo root with exactly agentArgs, the English tools and the settings path the spec names", async () => {
    w.fake({ mode: "nodraft" });
    await runAgent("Reply OK.", w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "args.jsonl"), sessionId: SID });
    const call = w.calls().at(-1)!;
    expect(call.argv).toEqual(agentArgs("Reply OK.", { sessionId: SID }));
    expect(call.argv[call.argv.indexOf("--tools") + 1]).toBe("WebSearch,WebFetch,Read,Glob,Grep,Write,Edit");
    expect(call.argv[call.argv.indexOf("--settings") + 1]).toBe("routine/agent-settings.json");
    expect(fs.realpathSync(call.cwd)).toBe(fs.realpathSync(w.cfg.repo));
  });
  it("A5: a call without a session id gets a fresh UUID; --resume echoes the given id", async () => {
    w.fake({ mode: "nodraft" });
    const a = await runAgent("Reply OK.", w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "u.jsonl") });
    expect(a.sessionId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a.transcript.sessionId).toBe(a.sessionId);
    const b = await runAgent("Reply OK.", w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "u.jsonl"), resume: a.sessionId });
    expect(b.sessionId).toBe(a.sessionId);
    expect(w.calls().at(-1)!.argv.slice(2, 4)).toEqual(["--resume", a.sessionId]);
    const c = await runAgent("Reply OK.", w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "u.jsonl") });
    expect(c.sessionId).not.toBe(a.sessionId);
  });
  it("A5: a resume wins over a session id when both are given", async () => {
    w.fake({ mode: "nodraft" });
    const r = await runAgent("Reply OK.", w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "both.jsonl"), sessionId: SID, resume: "99999999-2222-3333-4444-555555555555" });
    expect(r.sessionId).toBe("99999999-2222-3333-4444-555555555555");
    expect(w.calls().at(-1)!.argv).not.toContain("--session-id");
  });
  it("A5: an earlier transcript and stderr at the same paths are replaced, and a missing logs folder is made", async () => {
    w.fake({ mode: "nodraft" });
    const file = path.join(w.base, "fresh", "deep", "t.jsonl");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{"type":"result","is_error":true,"result":"STALE"}\n');
    fs.writeFileSync(`${file}.stderr`, "STALE ERR\n");
    const r = await runAgent("Reply OK.", w.cfg, { timeoutMs: 30_000, transcriptFile: file, sessionId: SID });
    expect(r.raw).not.toContain("STALE");
    expect(r.transcript.isError).toBe(false);
    expect(fs.readFileSync(`${file}.stderr`, "utf8")).not.toContain("STALE");
    const other = path.join(w.base, "made", "later", "t.jsonl");
    await runAgent("Reply OK.", w.cfg, { timeoutMs: 30_000, transcriptFile: other, sessionId: SID });
    expect(fs.existsSync(other)).toBe(true);
  });
  it("A5: the outcome is the transcript, never the exit code: a lost sign-in exits 0, the usage limit exits 1, a clean call may leave no draft", async () => {
    w.fake({ mode: "auth" });
    const auth = await runAgent("Reply OK.", w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "auth.jsonl"), sessionId: SID });
    expect(auth.run.code).toBe(0);
    expect(auth.transcript.authFailed).toBe(true);
    expect(auth.transcript.isError).toBe(true);
    expect(agentStopCode(auth)).toBe("E_AUTH");
    w.fake({ mode: "limit" });
    const limit = await runAgent("Reply OK.", w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "limit.jsonl"), sessionId: SID });
    expect(limit.run.code).toBe(1);
    expect(limit.transcript.limitHit).toBe(true);
    expect(limit.transcript.rateLimitUsage).toEqual({ window: "five_hour", utilization: 1 });
    expect(agentStopCode(limit)).toBe("E_LIMIT");
    w.fake({ mode: "nodraft" });
    const none = await runAgent("Write `drafts/2026-10-16.json`.", w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "none.jsonl"), sessionId: SID });
    expect(none.transcript.isError).toBe(false);
    expect(agentStopCode(none)).toBeNull();
    expect(fs.existsSync(path.join(w.cfg.repo, "drafts", "2026-10-16.json"))).toBe(false);
  });
  it("A5: stdin is ignored, so a CLI that waits for its end is not left hanging (the real one waits 3 s on an open pipe)", async () => {
    w.fake({ mode: "ok", draft: { a: 1 }, readStdin: true });
    const r = await runAgent("Write `drafts/2026-10-17.json`.", w.cfg, { timeoutMs: 20_000, transcriptFile: path.join(w.base, "logs", "stdin.jsonl"), sessionId: SID });
    expect(r.run.timedOut).toBe(false);
    expect(r.transcript.isError).toBe(false);
    expect(r.run.durationMs).toBeLessThan(10_000);
  }, 30_000);
  it("A5: a binary that does not exist is a failed call with no transcript: code 127, the reason in stderr, no stop code", async () => {
    const r = await runAgent("Reply OK.", { ...w.cfg, bin: path.join(w.base, "bin", "missing") }, { timeoutMs: 10_000, transcriptFile: path.join(w.base, "logs", "nobin.jsonl"), sessionId: SID });
    expect(r.run.code).toBe(127);
    expect(r.run.stderr).toContain("ENOENT");
    expect(r.raw).toBe("");
    expect(r.transcript.isError).toBeNull();
    expect(r.sandbox).toEqual([]);
    expect(agentStopCode(r)).toBeNull();
  });
  it("A5: a call that runs past its time is stopped with SIGTERM and says so", async () => {
    w.fake({ mode: "ok", draft: { a: 1 }, delayMs: 20_000 });
    const t0 = Date.now();
    const r = await runAgent("Write `drafts/2026-10-18.json`.", w.cfg, { timeoutMs: 500, transcriptFile: path.join(w.base, "logs", "slow.jsonl"), sessionId: SID });
    expect(r.run.timedOut).toBe(true);
    expect(r.run.stopped).toBe(false);
    expect(r.run.signal).toBe("SIGTERM");
    expect(Date.now() - t0).toBeLessThan(8_000);
    expect(r.transcript.isError).toBeNull();
    expect(r.sandbox).toEqual([]);
  }, 30_000);
  it("A6: mcp mode: the guard stops the child within 2 s of init with SIGTERM, and sandbox names the tool", async () => {
    w.fake({ mode: "mcp" });
    let initAt = 0;
    const r = await runAgent("Write `drafts/2026-10-15.json`.", w.cfg, {
      timeoutMs: 60_000, transcriptFile: path.join(w.base, "logs", "m.jsonl"), sessionId: SID,
      onLine: (l) => { if (!initAt && l.includes('"init"')) initAt = Date.now(); },
    });
    const stoppedAfter = Date.now() - initAt;
    expect(initAt).toBeGreaterThan(0);
    expect(stoppedAfter).toBeLessThan(2_000);
    expect(r.run.stopped).toBe(true);
    expect(r.run.timedOut).toBe(false);
    expect(r.run.signal).toBe("SIGTERM");
    expect(r.sandbox).toEqual(["unexpected tool mcp__probe__x", "an MCP tool is present"]);
    expect(r.transcript.isError).toBeNull();
    expect(agentStopCode(r)).toBe("E_SANDBOX");
    expect(fs.existsSync(path.join(w.cfg.repo, "drafts", "2026-10-15.json"))).toBe(false);
  }, 30_000);
  it("A6: a caller's onLine returning stop also stops the child, and the sandbox stays clean", async () => {
    w.fake({ mode: "ok", draft: { a: 1 }, delayMs: 20_000 });
    const r = await runAgent("Hello", w.cfg, { timeoutMs: 60_000, transcriptFile: path.join(w.base, "logs", "s.jsonl"), onLine: (l) => (l.includes('"init"') ? "stop" : undefined) });
    expect(r.run.stopped).toBe(true);
    expect(r.sandbox).toEqual([]);
    expect(agentStopCode(r)).toBeNull();
  }, 30_000);
  it("A6: the guard also sees the init event when the caller's onLine throws nothing and returns nothing, and the caller sees every line first", async () => {
    w.fake({ mode: "mcp" });
    const seen: string[] = [];
    const r = await runAgent("Hello", w.cfg, { timeoutMs: 60_000, transcriptFile: path.join(w.base, "logs", "order.jsonl"), onLine: (l) => { seen.push(l); } });
    expect(seen.length).toBe(1);
    expect(seen[0]).toContain('"init"');
    expect(r.sandbox.length).toBeGreaterThan(0);
  }, 30_000);
  it("A6: the guard reads only a system init event: an event that merely mentions init does not trip it, and a clean init is read once", async () => {
    w.fake({ mode: "ok", draft: { a: 1 } });
    const r = await runAgent("Write `drafts/2026-10-19.json`.", w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "clean.jsonl"), sessionId: SID });
    expect(r.sandbox).toEqual([]);
    expect(r.run.stopped).toBe(false);
    expect(r.transcript.tools).toEqual([...AGENT_TOOLS]);
    expect(r.transcript.permissionMode).toBe("dontAsk");
    expect(r.transcript.mcpServers).toEqual([]);
  });
  it("A6: only a system init event is the init: lookalikes before it are skipped, and the real one after them is judged", async () => {
    const tools = JSON.stringify([...AGENT_TOOLS]);
    const lines = [
      '{"type":"system","subtype":"status","note":"init"}',
      '{"type":"assistant","subtype":"init","message":{"content":[]}}',
      '{"type":"user","subtype":"init","message":{"content":[]}}',
      `{"type":"system","subtype":"init","tools":${tools},"mcp_servers":[],"permissionMode":"dontAsk"}`,
      '{"type":"result","is_error":false,"result":"DONE"}',
    ];
    const bin = w.script("lookalike", `printf '%s\\n' ${lines.map((l) => `'${l}'`).join(" ")}`);
    const r = await runAgent("Hello", { ...w.cfg, bin }, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "lookalike.jsonl") });
    expect(r.sandbox).toEqual([]);
    expect(r.run.stopped).toBe(false);
    expect(r.transcript.isError).toBe(false);
    expect(r.transcript.tools).toEqual([...AGENT_TOOLS]);
  });
  it("A6: the first init is the one judged: a breach there stops the call even if a clean init follows", async () => {
    const bad = '{"type":"system","subtype":"init","tools":["Bash"],"mcp_servers":[],"permissionMode":"dontAsk"}';
    const good = `{"type":"system","subtype":"init","tools":${JSON.stringify([...AGENT_TOOLS])},"mcp_servers":[],"permissionMode":"dontAsk"}`;
    const bin = w.script("twoinits", `printf '%s\\n' '${bad}'\nsleep 20\nprintf '%s\\n' '${good}'`);
    const r = await runAgent("Hello", { ...w.cfg, bin }, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "twoinits.jsonl") });
    expect(r.run.stopped).toBe(true);
    expect(r.sandbox).toContain("unexpected tool Bash");
    expect(r.run.durationMs).toBeLessThan(8_000);
  }, 30_000);
  it("A6: a child that ignores SIGTERM is killed after P3_LIMITS.killGraceMs", async () => {
    const stubborn = w.script("stubborn", `trap '' TERM\nprintf '%s\\n' '{"type":"system","subtype":"init","tools":["Bash"],"mcp_servers":[],"permissionMode":"default"}'\nwhile :; do sleep 1; done`);
    const limits = P3_LIMITS as { killGraceMs: number };
    const saved = limits.killGraceMs;
    limits.killGraceMs = 400;
    try {
      const t0 = Date.now();
      const r = await runAgent("Hello", { ...w.cfg, bin: stubborn }, { timeoutMs: 60_000, transcriptFile: path.join(w.base, "logs", "stubborn.jsonl") });
      expect(r.sandbox).toContain("unexpected tool Bash");
      expect(r.run.stopped).toBe(true);
      expect(r.run.signal).toBe("SIGKILL");
      expect(Date.now() - t0).toBeLessThan(8_000);
    } finally {
      limits.killGraceMs = saved;
    }
  }, 30_000);

  describe("the pass is a parameter (P6's seam): the Chinese pass's lists, run on the same fake", () => {
    const ZH: AgentPass = {
      tools: ["WebFetch", "Read", "Write", "Edit"], settings: "/abs/routine/agent-settings-zh.json",
      allowed: ["WebFetch(domain:terms.naer.edu.tw)", "Read(routine/STYLE-ZH.md)"], disallowed: ["Bash", "Agent", "Task", "NotebookEdit", "WebSearch", "Glob", "Grep"],
    };
    it("the call carries the pass's flags and the fake reports the pass's tools, so the guard finds nothing", async () => {
      w.fake({ mode: "nodraft" });
      const r = await runAgent("Reply OK.", w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "zh.jsonl"), sessionId: SID, pass: ZH });
      expect(w.calls().at(-1)!.argv).toEqual(agentArgs("Reply OK.", { sessionId: SID }, ZH));
      expect(r.transcript.tools).toEqual(ZH.tools);
      expect(r.sandbox).toEqual([]);
      expect(agentStopCode(r)).toBeNull();
    });
    it("a stray tool in that pass is a breach of that pass's list, and the English list is not the yardstick", async () => {
      w.fake({ mode: "mcp" });
      const r = await runAgent("Reply OK.", w.cfg, { timeoutMs: 60_000, transcriptFile: path.join(w.base, "logs", "zh-mcp.jsonl"), sessionId: SID, pass: ZH });
      expect(r.sandbox).toEqual(["unexpected tool mcp__probe__x", "an MCP tool is present"]);
      expect(r.run.stopped).toBe(true);
    }, 30_000);
    it("the English pass is the default: its tool list reaches the CLI when no pass is given", async () => {
      w.fake({ mode: "nodraft" });
      const r = await runAgent("Reply OK.", w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "en.jsonl") });
      expect(r.transcript.tools).toEqual([...AGENT_TOOLS]);
      expect(w.calls().at(-1)!.argv).toContain("routine/agent-settings.json");
    });
    it("a repair of the pass resumes with the pass's own flags", async () => {
      w.fake({ mode: "nodraft" });
      await runAgent("Reply OK.", w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", "zh-r.jsonl"), resume: SID, pass: ZH });
      expect(w.calls().at(-1)!.argv).toEqual(agentArgs("Reply OK.", { resume: SID }, ZH));
    });
  });
});

describe("A6b: agentStopCode: §8.2 stage 6's order (a breach, a lost sign-in, the usage limit)", () => {
  const t = (over: Partial<ReturnType<typeof parseTranscript>> = {}) => ({ ...parseTranscript(""), ...over });
  it("none of the three is no code", () => {
    expect(agentStopCode({ sandbox: [], transcript: t() })).toBeNull();
    expect(agentStopCode({ sandbox: [], transcript: t({ isError: true }) })).toBeNull();
  });
  it("each one on its own gives its code", () => {
    expect(agentStopCode({ sandbox: ["unexpected tool Bash"], transcript: t() })).toBe("E_SANDBOX");
    expect(agentStopCode({ sandbox: [], transcript: t({ authFailed: true }) })).toBe("E_AUTH");
    expect(agentStopCode({ sandbox: [], transcript: t({ limitHit: true }) })).toBe("E_LIMIT");
  });
  it("the sandbox breach outranks a lost sign-in, which outranks the limit", () => {
    expect(agentStopCode({ sandbox: ["x"], transcript: t({ authFailed: true, limitHit: true }) })).toBe("E_SANDBOX");
    expect(agentStopCode({ sandbox: [], transcript: t({ authFailed: true, limitHit: true }) })).toBe("E_AUTH");
  });
  it("the recorded transcripts give the codes the spec's stage 6 row lists", () => {
    const rec = (name: string) => parseTranscript(read(`fixtures/agent/${name}`));
    expect(agentStopCode({ sandbox: [], transcript: rec("transcript-ok.jsonl") })).toBeNull();
    expect(agentStopCode({ sandbox: [], transcript: rec("transcript-auth-failed.jsonl") })).toBe("E_AUTH");
    expect(agentStopCode({ sandbox: [], transcript: rec("transcript-limit.jsonl") })).toBe("E_LIMIT");
    expect(flat(SPEC)).toContain("`E_AGENT`, `E_TIMEOUT`, `E_LIMIT`, `E_SANDBOX`, `E_AUTH`");
  });
});

describe("A7: cliVersion", () => {
  const w = fakeWorld();
  afterAll(() => w.dispose());
  const saved = process.env.UT_CLAUDE_CONFIG_DIR;
  afterEach(() => {
    if (saved === undefined) delete process.env.UT_CLAUDE_CONFIG_DIR;
    else process.env.UT_CLAUDE_CONFIG_DIR = saved;
  });

  it("A7: ok: the first line of --version", async () => {
    expect(await cliVersion(w.bin, undefined, w.cfg.configDir)).toEqual({ ok: true, version: "2.1.316 (Claude Code)" });
    expect(await cliVersion(w.script("multi", 'printf "\\n  9.9.9 (Claude Code)\\nmore\\n"'))).toEqual({ ok: true, version: "9.9.9 (Claude Code)" });
  });
  it("A7: a missing binary is not ok", async () => {
    expect(await cliVersion(path.join(w.base, "bin", "missing"))).toEqual({ ok: false, version: null });
  });
  it("A7: exit 1 is not ok", async () => {
    expect(await cliVersion(w.script("fails", "echo 2.1.316; exit 1"))).toEqual({ ok: false, version: null });
  });
  it("A7: a timeout is not ok", async () => {
    const t0 = Date.now();
    expect(await cliVersion(w.script("hangs", "sleep 20"), 300)).toEqual({ ok: false, version: null });
    expect(Date.now() - t0).toBeLessThan(10_000);
  }, 20_000);
  it("A7: a timeout is not ok even when the child answers the signal by exiting 0", async () => {
    const polite = w.script("polite", "trap 'exit 0' TERM\necho 2.1.316\nsleep 20 &\nwait");
    expect(await cliVersion(polite, 300)).toEqual({ ok: false, version: null });
  }, 20_000);
  it("A7: a child that ignores SIGTERM is killed one second after the time is up, so the check never holds the preflight", async () => {
    const t0 = Date.now();
    expect(await cliVersion(w.script("deaf", "trap '' TERM\nwhile :; do sleep 1; done"), 300)).toEqual({ ok: false, version: null });
    expect(Date.now() - t0).toBeLessThan(6_000);
  }, 20_000);
  it("A7: silence is ok with no version (the first line of nothing)", async () => {
    expect(await cliVersion(w.script("silent", "exit 0"))).toEqual({ ok: true, version: null });
  });
  it("A7: an explicit config dir is the one the CLI sees", async () => {
    const other = path.join(w.base, "other-config");
    fs.mkdirSync(other, { recursive: true });
    fs.writeFileSync(path.join(other, "fake-agent.json"), JSON.stringify({ mode: "ok", version: "4.0.0 (Claude Code)" }));
    expect(await cliVersion(w.bin, undefined, other)).toEqual({ ok: true, version: "4.0.0 (Claude Code)" });
    expect(fs.readFileSync(path.join(other, "calls.jsonl"), "utf8")).toContain('"--version"');
  });
  it("A7: runs with the agent's environment but never the token, the config dir from UT_CLAUDE_CONFIG_DIR when none is given", async () => {
    process.env.UT_CLAUDE_CONFIG_DIR = w.cfg.configDir;
    w.fake({ mode: "ok", version: "3.0.0 (Claude Code)" });
    expect(await cliVersion(w.bin)).toEqual({ ok: true, version: "3.0.0 (Claude Code)" });
    const call = w.calls().at(-1)!;
    expect(call.argv).toEqual(["--version"]);
    expect(call.envKeys.filter((k) => !OS_ADDED.has(k)).sort()).toEqual(AGENT_ENV_KEYS.filter((k) => k !== "CLAUDE_CODE_OAUTH_TOKEN").sort());
  });
  it("A7: the default wait is P3_LIMITS.cliVersionMs, 30 s", () => {
    expect(P3_LIMITS.cliVersionMs).toBe(30_000);
  });
});

describe("A9: sandboxViolations and fetchBudgetLeft", () => {
  it("A9: passes the recorded init event", () => {
    const t = parseTranscript(read("fixtures/agent/transcript-ok.jsonl"));
    expect(sandboxViolations(t)).toEqual([]);
  });
  it("A9: flags extra tools, MCP and the wrong mode, in the order unexpected, missing, MCP tool, MCP servers, mode", () => {
    const v = sandboxViolations({ tools: [...AGENT_TOOLS.filter((t) => t !== "Edit"), "Bash", "mcp__x__y"], mcpServers: [{ name: "x", status: "connected" }], permissionMode: "default" });
    expect(v).toEqual([
      "unexpected tool Bash", "unexpected tool mcp__x__y", "missing tool Edit", "an MCP tool is present", "1 MCP server(s) present", "permission mode default",
    ]);
  });
  it("A9: each breach on its own, and the order of the tools does not matter", () => {
    const base = { tools: [...AGENT_TOOLS], mcpServers: [], permissionMode: "dontAsk" };
    expect(sandboxViolations(base)).toEqual([]);
    expect(sandboxViolations({ ...base, tools: [...AGENT_TOOLS].reverse() })).toEqual([]);
    expect(sandboxViolations({ ...base, tools: [...AGENT_TOOLS, "WebFetch"] })).toEqual([]);
    expect(sandboxViolations({ ...base, tools: [...AGENT_TOOLS, "Bash"] })).toEqual(["unexpected tool Bash"]);
    expect(sandboxViolations({ ...base, tools: AGENT_TOOLS.slice(1) })).toEqual(["missing tool WebSearch"]);
    expect(sandboxViolations({ ...base, tools: [] })).toEqual(AGENT_TOOLS.map((t) => `missing tool ${t}`));
    expect(sandboxViolations({ ...base, mcpServers: [{ name: "a", status: "" }, { name: "b", status: "" }] })).toEqual(["2 MCP server(s) present"]);
    expect(sandboxViolations({ ...base, permissionMode: null })).toEqual(["permission mode unknown"]);
    expect(sandboxViolations({ ...base, permissionMode: "acceptEdits" })).toEqual(["permission mode acceptEdits"]);
    expect(sandboxViolations({ ...base, tools: [...AGENT_TOOLS, "mcp__a__b"] })).toEqual(["unexpected tool mcp__a__b", "an MCP tool is present"]);
  });
  it("A9: an init event that was never seen (no tools) is a breach, never a pass", () => {
    const t = parseTranscript("");
    expect(sandboxViolations(t).length).toBeGreaterThan(0);
  });
  it("A9: fetchBudgetLeft subtracts every WebFetch call of the run and never goes below 0", () => {
    const t = (n: number) => parseTranscript(JSON.stringify({ type: "assistant", message: { content: Array.from({ length: n }, (_, i) => ({ type: "tool_use", id: `t${i}`, name: "WebFetch", input: { url: `https://example.org/ut-sample/${i}` } })) } }));
    expect(fetchBudgetLeft(40, [])).toBe(40);
    expect(fetchBudgetLeft(40, [t(12), t(3)])).toBe(25);
    expect(fetchBudgetLeft(10, [t(7), t(9)])).toBe(0);
    const search = parseTranscript(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "s", name: "WebSearch", input: { query: "q" } }] } }));
    expect(fetchBudgetLeft(5, [search, t(2)])).toBe(3);
  });
});

describe("P1: promptVars and repairVars (SPEC §8.5)", () => {
  const ROOT = "/work/ut";
  const base = { root: ROOT, date: "2026-11-24", fetchBudget: 12, maxFindings: 5 };

  it("P1: a weekday's values: paths absolute under the root, the window and deadline in Taipei, the budgets as plain numbers", () => {
    expect(promptVars({ ...base, context: weekdayContext() })).toEqual({
      DATE: "2026-11-24",
      FORMAT: "daily",
      WINDOW_START: "2026-11-23 04:00",
      WINDOW_END: "2026-11-24 03:00",
      DEADLINE_LOCAL: "04:15",
      DRAFT_PATH: "/work/ut/drafts/2026-11-24.json",
      CONTEXT_PATH: "/work/ut/drafts/context.json",
      PACK_MD_PATH: "/work/ut/packs/2026-11-24.md",
      SCHEMA_PATH: "/work/ut/routine/schema/draft-brief.schema.json",
      STYLE_PATH: "/work/ut/routine/STYLE.md",
      FETCH_BUDGET: "12",
      MAX_FINDINGS: "5",
    });
    expect(STYLE_FILE).toBe("routine/STYLE.md");
  });
  it("P1: the keys are exactly PROMPT_VARS, in its order, and each path is the one runPaths() gives", () => {
    const v = promptVars({ ...base, context: weekdayContext() });
    expect(Object.keys(v)).toEqual([...PROMPT_VARS]);
    const p = runPaths(ROOT, "2026-11-24");
    expect([v.DRAFT_PATH, v.CONTEXT_PATH, v.PACK_MD_PATH]).toEqual([p.draft, p.contextCopy, p.packMd]);
  });
  it("P1: FORMAT is the context's own format: a Monday's review and a Sunday's deep dive", () => {
    expect(promptVars({ ...base, date: "2026-11-23", context: mondayContext() }).FORMAT).toBe("monday_review");
    expect(promptVars({ ...base, date: "2026-11-22", context: sundayContext() }).FORMAT).toBe("sunday_deep_dive");
  });
  it("P1: times are read in Taipei whatever offset the context writes them in (UTC here)", () => {
    const ctx = { ...weekdayContext(), window: { start: "2026-11-22T20:00:00Z", end: "2026-11-23T19:00:00Z" }, deadline: "2026-11-23T20:15:00Z" };
    const v = promptVars({ ...base, context: ctx });
    expect([v.WINDOW_START, v.WINDOW_END, v.DEADLINE_LOCAL]).toEqual(["2026-11-23 04:00", "2026-11-24 03:00", "04:15"]);
    const late = { ...weekdayContext(), deadline: "2026-11-23T23:45:00Z" };
    expect(promptVars({ ...base, context: late }).DEADLINE_LOCAL).toBe("07:45");
  });
  it("P1: DEADLINE_LOCAL is the context's deadline, not a clock: it follows the context (SPEC §8.5)", () => {
    const ctx = { ...weekdayContext(), deadline: "2026-11-24T09:40:00+08:00" };
    expect(promptVars({ ...base, context: ctx }).DEADLINE_LOCAL).toBe("09:40");
  });
  it("P1: a path override (the canary's own files) replaces the draft, context and pack paths; a relative one resolves against the root", () => {
    const v = promptVars({
      ...base, context: weekdayContext(),
      paths: { draft: "drafts/canary-ab12.json", context: "drafts/canary-ab12.context.json", packMd: "/elsewhere/pack.md" },
    });
    expect(v.DRAFT_PATH).toBe("/work/ut/drafts/canary-ab12.json");
    expect(v.CONTEXT_PATH).toBe("/work/ut/drafts/canary-ab12.context.json");
    expect(v.PACK_MD_PATH).toBe("/elsewhere/pack.md");
    expect(v.SCHEMA_PATH).toBe("/work/ut/routine/schema/draft-brief.schema.json");
    const partial = promptVars({ ...base, context: weekdayContext(), paths: { draft: "drafts/x.json" } });
    expect([partial.DRAFT_PATH, partial.CONTEXT_PATH, partial.PACK_MD_PATH]).toEqual(["/work/ut/drafts/x.json", "/work/ut/drafts/context.json", "/work/ut/packs/2026-11-24.md"]);
  });
  it("P1: counts are whole numbers, never below 0 (NaN and infinities become 0, a fraction is cut)", () => {
    const f = (n: number) => promptVars({ ...base, fetchBudget: n, maxFindings: n, context: weekdayContext() });
    expect(f(0).FETCH_BUDGET).toBe("0");
    expect(f(7.9).FETCH_BUDGET).toBe("7");
    expect(f(-3).MAX_FINDINGS).toBe("0");
    expect(f(Number.NaN).FETCH_BUDGET).toBe("0");
    expect(f(Number.POSITIVE_INFINITY).MAX_FINDINGS).toBe("0");
    expect(f(Number.NEGATIVE_INFINITY).FETCH_BUDGET).toBe("0");
    expect(f(40).FETCH_BUDGET).toBe("40");
  });
  it("P1: a date that is no date is refused (runPaths throws), never a path with a hole in it", () => {
    expect(() => promptVars({ ...base, date: "2026-13-40", context: weekdayContext() })).toThrow(/not a valid date/);
  });

  const issues: ValidationIssue[] = [
    warning("READING_LEVEL", "lead[0].text", "reads at grade 12.4; the target is 12."),
    error("SCHEMA", "items", "items must be a list"),
    warning("INPUT_MISSING", "(root)", "no metrics file was given"),
    warning("WORDS", "(root)", "The page has 1,050 words; the target is 1,000."),
    error("PRIMARY_ONLY", "new_findings[0].sources[1]", "a press page is cited", "link the primary record"),
    warning("REPORT_UPHELD", "corrections", "the report R-0002 has no correction"),
  ];

  it("P1: the repair lists every error, then the soft-gate warnings, each in its original order, and drops the rest", () => {
    expect(repairIssues(issues).map((i) => i.code)).toEqual(["SCHEMA", "PRIMARY_ONLY", "READING_LEVEL", "WORDS", "REPORT_UPHELD"]);
    expect(repairIssues([])).toEqual([]);
    expect(repairIssues([warning("INPUT_MISSING", "(root)", "m")])).toEqual([]);
  });
  it("P1: the soft gates are the warnings the validator can report about a draft, and not the one about the run (SPEC §4.12)", () => {
    expect([...SOFT_GATES].sort()).toEqual(["READING_LEVEL", "REPORT_UPHELD", "WORDS"]);
    const reported = new Set<string>();
    for (const f of fs.readdirSync(path.join(root, "lib", "rules")).filter((n) => n.endsWith(".ts"))) {
      for (const m of read(`lib/rules/${f}`).matchAll(/\bwarning\(\s*"([A-Z_]+)"/g)) reported.add(m[1]!);
    }
    expect([...reported].filter((c) => !SOFT_GATES.has(c))).toEqual(["INPUT_MISSING"]);
    for (const code of SOFT_GATES) expect(reported.has(code), code).toBe(true);
  });
  it("P1: an error of a soft-gate code stays an error and an error of any code is listed; a warning keeps its place after the errors", () => {
    const e = error("READING_LEVEL", "x", "grade 15 is over the limit");
    expect(repairIssues([warning("WORDS", "a", "w"), e]).map((i) => [i.code, i.severity])).toEqual([["READING_LEVEL", "error"], ["WORDS", "warning"]]);
  });
  it("P1: repairVars: the keys are REPAIR_VARS in order, the shared values are the first pass's, and ERRORS_JSON is the listed issues, pretty-printed", () => {
    const ctx = weekdayContext();
    const r = repairVars({ ...base, context: ctx, issues });
    expect(Object.keys(r)).toEqual([...REPAIR_VARS]);
    const v = promptVars({ ...base, context: ctx });
    for (const k of ["DATE", "DEADLINE_LOCAL", "DRAFT_PATH", "CONTEXT_PATH", "SCHEMA_PATH", "STYLE_PATH", "FETCH_BUDGET"] as const) expect(r[k], k).toBe(v[k]);
    expect(r.ERRORS_JSON).toBe(JSON.stringify(repairIssues(issues), null, 2));
    expect(JSON.parse(r.ERRORS_JSON)).toHaveLength(5);
    expect(r.ERRORS_JSON.split("\n")[1]).toMatch(/^ {4}"code": "SCHEMA"|^ {2}\{/);
    expect(repairVars({ ...base, context: ctx, issues: [] }).ERRORS_JSON).toBe("[]");
  });
  it("P1: the repair's budget is what is left of the fetches, as the caller passes it", () => {
    expect(repairVars({ ...base, fetchBudget: 3, context: weekdayContext(), issues }).FETCH_BUDGET).toBe("3");
  });
  it("P1: no MAX_FINDINGS in a repair: the resumed session already has it", () => {
    expect(Object.keys(repairVars({ ...base, context: weekdayContext(), issues }))).not.toContain("MAX_FINDINGS");
  });

  it("P1: the routine prompts render with these values and leave no placeholder behind (PROMPT.md, REPAIR.md)", () => {
    const ctx = weekdayContext();
    const prompt = renderTemplate(read("routine/PROMPT.md"), promptVars({ ...base, context: ctx }));
    expect(prompt).not.toMatch(/\{\{|\}\}/);
    expect(prompt).toContain("/work/ut/drafts/2026-11-24.json");
    expect(prompt).toContain("/work/ut/packs/2026-11-24.md");
    const repair = renderTemplate(read("routine/REPAIR.md"), repairVars({ ...base, context: ctx, issues }));
    expect(repair).not.toMatch(/\{\{DATE\}\}|\{\{ERRORS_JSON\}\}/);
    expect(repair).toContain('"code": "PRIMARY_ONLY"');
  });
  it("P1: the agent's own text in an error is quoted as it is: a placeholder inside it is never filled", () => {
    const hostile = error("SCHEMA", "x", "the text {{DATE}} and {{STYLE_PATH}} and $& stay as written");
    const out = renderTemplate("Errors:\n{{ERRORS_JSON}}\nfor {{DATE}}", repairVars({ ...base, context: weekdayContext(), issues: [hostile] }));
    expect(out).toContain("the text {{DATE}} and {{STYLE_PATH}} and $& stay as written");
    expect(out.endsWith("for 2026-11-24")).toBe(true);
  });
  it("P1: the template function and the variable lists are scripts/lib/template.ts's, re-exported (one implementation)", () => {
    expect(renderTemplate).toBe(template.renderTemplate);
    expect(PROMPT_VARS).toBe(template.PROMPT_VARS);
    expect(REPAIR_VARS).toBe(template.REPAIR_VARS);
  });
  it("P1: the variable lists are SPEC §8.5's (FORMAT and MAX_FINDINGS here, where Cyber has WEEKLY and MAX_ITEMS)", () => {
    const text = flat(SPEC.slice(SPEC.indexOf("### 8.5 build-context.ts"), SPEC.indexOf("### 8.6 validate.ts")));
    const named = new Set([...text.slice(0, text.indexOf("`PROMPT-ZH.md`")).matchAll(/`([A-Z_]+)`/g)].map((m) => m[1]!));
    for (const k of [...PROMPT_VARS, ...REPAIR_VARS]) expect(named.has(k), k).toBe(true);
    for (const k of ["WEEKLY", "MAX_ITEMS"]) expect(named.has(k), k).toBe(false);
  });
});

describe("P1b: the filing pass's day context and the issue pass's variables (SPEC §8.5, §9.4)", () => {
  const ROOT = "/work/ut";
  const base = { root: ROOT, date: SATURDAY, fetchBudget: 15 };
  const ctx = issueContextMin();
  const issues: ValidationIssue[] = [
    error("SCHEMA", "development[0].text", "text must be a string"),
    warning("WORDS", "(root)", "The page has 1,050 words; the target is 1,000."),
    warning("INPUT_MISSING", "(root)", "no metrics file was given"),
  ];

  it("P1b: a day context has the format `day` and the same twelve variables as a weekday, in the same order, on the DraftDay's schema file", () => {
    const day = dayContextFrom();
    expect(day.format).toBe("day");
    const v = promptVars({ root: ROOT, date: "2026-11-24", fetchBudget: 12, maxFindings: 5, context: day });
    expect(v.FORMAT).toBe("day");
    expect(Object.keys(v)).toEqual([...PROMPT_VARS]);
    expect(v.SCHEMA_PATH).toBe("/work/ut/routine/schema/draft-brief.schema.json");
    expect(v.DRAFT_PATH).toBe("/work/ut/drafts/2026-11-24.json");
    const legacy = promptVars({ root: ROOT, date: "2026-11-24", fetchBudget: 12, maxFindings: 5, context: weekdayContext() });
    expect({ ...v, FORMAT: legacy.FORMAT }).toEqual(legacy);
  });
  it("P1b: the issue lists are exactly SPEC §8.5's and the repair adds only ERRORS_JSON", () => {
    expect([...ISSUE_PROMPT_VARS]).toEqual(["DATE", "ISSUE_CONTEXT_PATH", "ISSUE_SCHEMA_PATH", "STYLE_PATH", "ISSUE_DRAFT_PATH", "FETCH_BUDGET", "DEADLINE_LOCAL"]);
    expect([...ISSUE_REPAIR_VARS]).toEqual([...ISSUE_PROMPT_VARS, "ERRORS_JSON"]);
    expect(new Set(ISSUE_PROMPT_VARS).size).toBe(ISSUE_PROMPT_VARS.length);
    // Four names are the filing pass's own, and the issue's three paths are a separate list: they never join the filing pass's 13 (pinned by §8.5).
    const shared = ISSUE_PROMPT_VARS.filter((k) => (PROMPT_VARS as readonly string[]).includes(k));
    expect(shared).toEqual(["DATE", "STYLE_PATH", "FETCH_BUDGET", "DEADLINE_LOCAL"]);
    for (const k of ["ISSUE_CONTEXT_PATH", "ISSUE_SCHEMA_PATH", "ISSUE_DRAFT_PATH"]) expect([...PROMPT_VARS, ...REPAIR_VARS], k).not.toContain(k);
  });
  it("P1b: a Saturday's values: paths absolute under the root, the deadline in Taipei, the budget a plain number", () => {
    expect(issuePromptVars({ ...base, context: ctx })).toEqual({
      DATE: "2026-11-28",
      ISSUE_CONTEXT_PATH: "/work/ut/drafts/issue-context.json",
      ISSUE_SCHEMA_PATH: "/work/ut/routine/schema/draft-issue.schema.json",
      STYLE_PATH: "/work/ut/routine/STYLE.md",
      ISSUE_DRAFT_PATH: "/work/ut/drafts/2026-11-28.issue.json",
      FETCH_BUDGET: "15",
      DEADLINE_LOCAL: "04:05",
    });
  });
  it("P1b: the keys are exactly ISSUE_PROMPT_VARS, in its order, and each path is the one runPaths() gives", () => {
    const v = issuePromptVars({ ...base, context: ctx });
    expect(Object.keys(v)).toEqual([...ISSUE_PROMPT_VARS]);
    const p = runPaths(ROOT, SATURDAY);
    expect([v.ISSUE_DRAFT_PATH, v.ISSUE_CONTEXT_PATH]).toEqual([p.issueDraft, p.issueContextCopy]);
    expect(v.STYLE_PATH).toBe(promptVars({ ...base, maxFindings: 5, context: dayContextFrom() }).STYLE_PATH);
  });
  it("P1b: the issue's schema is its own file and the filing pass's stays the DraftDay's", () => {
    const v = issuePromptVars({ ...base, context: ctx });
    expect(v.ISSUE_SCHEMA_PATH).toBe(`${ROOT}/routine/schema/draft-issue.schema.json`);
    expect(v.ISSUE_SCHEMA_PATH).not.toBe(promptVars({ ...base, maxFindings: 5, context: dayContextFrom() }).SCHEMA_PATH);
    for (const f of ["draft-issue.schema.json", "draft-brief.schema.json"]) expect(fs.existsSync(path.join(root, "routine", "schema", f)), f).toBe(true);
  });
  it("P1b: DEADLINE_LOCAL is read in Taipei whatever offset the context writes the deadline in", () => {
    const at = (deadline: string) => issuePromptVars({ ...base, context: { ...ctx, deadline } }).DEADLINE_LOCAL;
    expect(at("2026-11-28T04:05:00+08:00")).toBe("04:05");
    expect(at("2026-11-27T20:05:00Z")).toBe("04:05");
    expect(at("2026-11-28T00:20:00-08:00")).toBe("16:20");
    expect(at("2026-11-27T23:45:00Z")).toBe("07:45");
  });
  it("P1b: the budget is a whole number, never below 0 (NaN and infinities become 0, a fraction is cut)", () => {
    const f = (n: number) => issuePromptVars({ ...base, fetchBudget: n, context: ctx }).FETCH_BUDGET;
    expect([f(0), f(7.9), f(-3), f(Number.NaN), f(Number.POSITIVE_INFINITY), f(Number.NEGATIVE_INFINITY), f(15)]).toEqual(["0", "7", "0", "0", "0", "0", "15"]);
  });
  it("P1b: a path override (the canary's own files) replaces the draft and context paths; a relative one resolves against the root", () => {
    const v = issuePromptVars({ ...base, context: ctx, paths: { draft: "drafts/canary-ab12.issue.json", context: "drafts/canary-ab12.issue-context.json" } });
    expect(v.ISSUE_DRAFT_PATH).toBe("/work/ut/drafts/canary-ab12.issue.json");
    expect(v.ISSUE_CONTEXT_PATH).toBe("/work/ut/drafts/canary-ab12.issue-context.json");
    expect(v.ISSUE_SCHEMA_PATH).toBe("/work/ut/routine/schema/draft-issue.schema.json");
    const absolute = issuePromptVars({ ...base, context: ctx, paths: { draft: "/elsewhere/x.issue.json" } });
    expect([absolute.ISSUE_DRAFT_PATH, absolute.ISSUE_CONTEXT_PATH]).toEqual(["/elsewhere/x.issue.json", "/work/ut/drafts/issue-context.json"]);
  });
  it("P1b: a date that is no date is refused (runPaths throws), never a path with a hole in it", () => {
    expect(() => issuePromptVars({ ...base, date: "2026-13-40", context: ctx })).toThrow(/not a valid date/);
  });
  it("P1b: issueRepairVars: the keys are ISSUE_REPAIR_VARS in order, the shared values are the first pass's, and ERRORS_JSON is the listed issues", () => {
    const r = issueRepairVars({ ...base, context: ctx, issues });
    expect(Object.keys(r)).toEqual([...ISSUE_REPAIR_VARS]);
    const v = issuePromptVars({ ...base, context: ctx });
    for (const k of ISSUE_PROMPT_VARS) expect(r[k], k).toBe(v[k]);
    expect(r.ERRORS_JSON).toBe(JSON.stringify(repairIssues(issues), null, 2));
    expect(JSON.parse(r.ERRORS_JSON).map((i: { code: string }) => i.code)).toEqual(["SCHEMA", "WORDS"]);
    expect(issueRepairVars({ ...base, context: ctx, issues: [] }).ERRORS_JSON).toBe("[]");
    expect(issueRepairVars({ ...base, fetchBudget: 4, context: ctx, issues }).FETCH_BUDGET).toBe("4");
  });
  it("P1b: the repair carries the same path overrides as the first prompt", () => {
    const paths = { draft: "drafts/c.issue.json", context: "drafts/c.issue-context.json" };
    const r = issueRepairVars({ ...base, context: ctx, issues, paths });
    expect([r.ISSUE_DRAFT_PATH, r.ISSUE_CONTEXT_PATH]).toEqual(["/work/ut/drafts/c.issue.json", "/work/ut/drafts/c.issue-context.json"]);
  });
  it("P1b: an error's own text is quoted as it is: a placeholder inside it is never filled, in the issue's repair too", () => {
    const hostile = error("SCHEMA", "x", "the text {{DATE}} and {{ISSUE_DRAFT_PATH}} and $& stay as written");
    const out = renderTemplate("Errors:\n{{ERRORS_JSON}}\nfor {{DATE}}", issueRepairVars({ ...base, context: ctx, issues: [hostile] }));
    expect(out).toContain("the text {{DATE}} and {{ISSUE_DRAFT_PATH}} and $& stay as written");
    expect(out.endsWith(`for ${SATURDAY}`)).toBe(true);
  });
  it("P1b: a template that names every issue variable renders with no placeholder left", () => {
    const body = ISSUE_REPAIR_VARS.map((k) => `{{${k}}}`).join("\n");
    const out = renderTemplate(body, issueRepairVars({ ...base, context: ctx, issues }));
    expect(out).not.toMatch(/\{\{[A-Z_]+\}\}/);
    expect(out).toContain("/work/ut/drafts/2026-11-28.issue.json");
  });
  it("P1b: the lists and the template function are scripts/lib/template.ts's, re-exported (one implementation)", () => {
    expect(ISSUE_PROMPT_VARS).toBe(template.ISSUE_PROMPT_VARS);
    expect(ISSUE_REPAIR_VARS).toBe(template.ISSUE_REPAIR_VARS);
    expect(renderTemplate).toBe(template.renderTemplate);
  });
  it("P1b: SPEC §8.5 names every issue variable beside the filing pass's thirteen", () => {
    const text = flat(SPEC.slice(SPEC.indexOf("### 8.5 build-context.ts"), SPEC.indexOf("### 8.6 validate.ts")));
    for (const k of ISSUE_REPAIR_VARS) expect(text.includes(`\`${k}\``), k).toBe(true);
    expect(text).toContain("ISSUE_PROMPT_VARS");
    expect(text).toContain("ISSUE_REPAIR_VARS");
  });
  it("P1b: the issue pass is the English command with another prompt: the call is agentArgs(prompt) and the draft is the one the prompt names", async () => {
    const w = fakeWorld();
    try {
      const draft = { schema_version: 2, date: SATURDAY };
      w.fake({ mode: "ok", draft: { schema_version: 2, date: "1999-01-01" }, issue: { draft } });
      const prompt = `Write \`${path.join(w.cfg.repo, "drafts", `${SATURDAY}.issue.json`)}\` now.`;
      const r = await runAgent(prompt, w.cfg, { timeoutMs: 30_000, transcriptFile: path.join(w.base, "logs", `${SATURDAY}.issue-1.jsonl`), sessionId: SID });
      expect(w.calls().at(-1)!.argv).toEqual(agentArgs(prompt, { sessionId: SID }));
      expect(r.sandbox).toEqual([]);
      expect(JSON.parse(fs.readFileSync(path.join(w.cfg.repo, "drafts", `${SATURDAY}.issue.json`), "utf8"))).toEqual(draft);
      expect(fs.existsSync(path.join(w.cfg.repo, "drafts", `${SATURDAY}.json`))).toBe(false);
    } finally {
      w.dispose();
    }
  });
});
