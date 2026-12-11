import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { taipeiTimestamp } from "../../lib/dates";
import { DRAFT_ISSUE_SCHEMA_PATH, DRAFT_SCHEMA_PATH } from "../../lib/json-schema";
import type { ValidationIssue } from "../../lib/rules/types";
import type { AgentContext, IssueContext } from "../../lib/schema/context";
import { P3_LIMITS, hhmm } from "./clock";
import { runPaths } from "./paths";
import { run, type RunResult } from "./run";
import { ISSUE_PROMPT_VARS, ISSUE_REPAIR_VARS, PROMPT_VARS, REPAIR_VARS, renderTemplate } from "./template";
import type { IssuePromptVar, IssueRepairVar } from "./template";
import { parseTranscript, type Transcript } from "./transcript";

// The sandboxed drafting agent's harness (SPEC §9.4, §9.5; Cyber's scripts/lib/agent.ts at the fork commit
// 3ced1fb, adapted): a headless `claude -p` started as a child process from the repo root, with no shell, no
// git, no MCP, and writes only under drafts/. Every flag below is in the `--help` of Claude Code 2.1.316,
// the pinned version (Appendix C; captured in fixtures/agent/cli-help-2.1.316.txt, which tests/agent.test.ts
// reads):
//   --restricted     removes the tools that run commands or code (and WebFetch unless --tools names it),
//                    confines the file tools to the working directory, ignores user, project and local
//                    settings files (--settings still applies)
//   --safe-mode      no CLAUDE.md, skills, plugins, hooks, MCP servers, custom agents or output styles
//   --disable-slash-commands  no skills or commands
//   --tools          the complete list of built-in tools that exist in the session
//   --strict-mcp-config with an empty --mcp-config: no MCP server from anywhere
//   --permission-mode dontAsk with --permission-prompts none: anything not allowed is denied, never asked
//   --session-id <uuid> on a first call, --resume <uuid> on a repair
// No model flag of any kind: the CLI's default model (SPEC §0.2). No --bare: it takes only API keys.
// The environment is built from nothing (agentEnv): seven names, the keychain token only as
// CLAUDE_CODE_OAUTH_TOKEN, never a GitHub credential.
//
// What is this project's: the install paths and the UT_ variables (§9.4, §9.7), the English pass's tool lists
// (§9.4's first block: seven tools, the same flags as Cyber's), the prompt variables of §8.5 (FORMAT and
// MAX_FINDINGS in place of WEEKLY and MAX_ITEMS) and the soft gates a repair lists (§4.12). The Saturday
// issue pass (§9.4's third bullet) is the English pass's command with another prompt, so it adds only the
// two functions that fill its prompts (`issuePromptVars()`, `issueRepairVars()`) and changes no flag, list
// or guard here: `agentArgs()`, `runAgent()`, `sandboxViolations()` and `agentStopCode()` serve it as they stand.
//
// P6 (the Chinese pass, SPEC §9.4's second block) extends this file and rewrites none of it. Its seams: an
// `AgentPass` (the four lists that differ between the passes) that agentArgs() and runAgent() take, the
// English one the default; `sandboxViolations(init, allowed)` given the pass's own tool list; a working
// directory and a settings path the caller chooses (`cfg.repo` is the cwd, `pass.settings` is passed as
// given, relative to it or absolute: §9.4's fallback runs the pass in drafts/zh-pass/ with an absolute
// path); and `agentStopCode()`, which maps any pass's AgentRun to the stop codes.

/** The English pass's tools (§9.4: `--tools`), in the order the spec gives them. */
export const AGENT_TOOLS = ["WebSearch", "WebFetch", "Read", "Glob", "Grep", "Write", "Edit"] as const;
export const AGENT_SETTINGS = "routine/agent-settings.json";
export const AGENT_ALLOWED = ["WebSearch", "WebFetch", "Read", "Glob", "Grep", "Write(drafts/**)", "Edit(drafts/**)"] as const;
export const AGENT_DISALLOWED = ["Bash", "Agent", "Task", "NotebookEdit"] as const;
export const AGENT_PERMISSION_MODE = "dontAsk";

/**
 * What differs between the agent passes (SPEC §9.4): the tool list, the settings file and the allow and deny
 * lists. Every other flag is the same for both. `settings` is relative to the working directory, or absolute.
 */
export interface AgentPass {
  /** `--tools`: the complete list of built-in tools that exist in the session. The sandbox guard expects exactly these. */
  tools: readonly string[];
  /** `--settings`. */
  settings: string;
  /** `--allowedTools`. */
  allowed: readonly string[];
  /** `--disallowedTools`. */
  disallowed: readonly string[];
}

/** The English pass (§9.4, §9.5): research on the web, a draft written under drafts/. */
export const ENGLISH_PASS: AgentPass = {
  tools: AGENT_TOOLS,
  settings: AGENT_SETTINGS,
  allowed: AGENT_ALLOWED,
  disallowed: AGENT_DISALLOWED,
};

/** The pinned CLI on Kobol (§9.4); UT_CLAUDE_BIN overrides it. */
export const DEFAULT_CLAUDE_BIN = "/Users/kobol/.unveiling/cli/node_modules/.bin/claude";
/** The agents' own config dir on Kobol, mode 700 (§9.4, §9.9); UT_CLAUDE_CONFIG_DIR overrides it. */
export const DEFAULT_CLAUDE_CONFIG_DIR = "/Users/kobol/.unveiling/claude";
/** The agents' fixed PATH (§9.4). */
export const AGENT_PATH = "/opt/homebrew/bin:/usr/bin:/bin";
/** Exactly the agents' environment names (§9.4). */
export const AGENT_ENV_KEYS = ["HOME", "PATH", "TZ", "LANG", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN", "DISABLE_AUTOUPDATER"] as const;

export interface AgentConfig {
  /** The CLI binary: UT_CLAUDE_BIN, else DEFAULT_CLAUDE_BIN. */
  bin: string;
  /** The agents' config dir: UT_CLAUDE_CONFIG_DIR, else DEFAULT_CLAUDE_CONFIG_DIR. Repairs reuse it (--resume). */
  configDir: string;
  /** The code checkout; the agent's working directory. */
  repo: string;
  /** The keychain token (§9.6). Held in memory, passed only as CLAUDE_CODE_OAUTH_TOKEN, never logged. */
  token: string;
}

/** UT_CLAUDE_BIN and UT_CLAUDE_CONFIG_DIR read from `env` at call time, else the Kobol defaults (§9.7). */
export function agentConfig(repo: string, token: string, env: Readonly<Record<string, string | undefined>> = process.env): AgentConfig {
  return {
    bin: env.UT_CLAUDE_BIN || DEFAULT_CLAUDE_BIN,
    configDir: env.UT_CLAUDE_CONFIG_DIR || DEFAULT_CLAUDE_CONFIG_DIR,
    repo,
    token,
  };
}

/**
 * The agent's environment, built from nothing, never from process.env (§9.4): exactly AGENT_ENV_KEYS,
 * with HOME the user's home, the fixed PATH, TZ Asia/Taipei, LANG en_US.UTF-8 and DISABLE_AUTOUPDATER 1.
 */
export function agentEnv(cfg: Pick<AgentConfig, "configDir" | "token">): Record<string, string> {
  return {
    HOME: os.homedir(),
    PATH: AGENT_PATH,
    TZ: "Asia/Taipei",
    LANG: "en_US.UTF-8",
    CLAUDE_CONFIG_DIR: cfg.configDir,
    CLAUDE_CODE_OAUTH_TOKEN: cfg.token,
    DISABLE_AUTOUPDATER: "1",
  };
}

/**
 * The argument list of SPEC §9.4. The prompt comes first because the allow and deny lists are variadic.
 * `session` is `{ sessionId }` for a first call (`--session-id`) and `{ resume }` for a repair (`--resume`).
 */
export function agentArgs(prompt: string, session: { sessionId: string } | { resume: string }, pass: AgentPass = ENGLISH_PASS): string[] {
  return [
    "-p", prompt,
    ...("resume" in session ? ["--resume", session.resume] : ["--session-id", session.sessionId]),
    "--output-format", "stream-json",
    "--verbose",
    "--restricted",
    "--safe-mode",
    "--disable-slash-commands",
    "--tools", pass.tools.join(","),
    "--settings", pass.settings,
    "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
    "--permission-mode", AGENT_PERMISSION_MODE,
    "--permission-prompts", "none",
    "--allowedTools", ...pass.allowed,
    "--disallowedTools", ...pass.disallowed,
  ];
}

/**
 * What is wrong with an agent's init event against the sandbox (SPEC §8.12): tools other than exactly
 * `allowed`, any MCP tool or server, and a permission mode other than dontAsk. Empty when it is right.
 * The orchestrator's sandbox guard (runAgent) and agent-check's `tools` test both use it, each with the
 * tool list of the pass it is checking (the English pass's seven by default).
 */
export function sandboxViolations(
  init: { tools: readonly string[]; mcpServers: readonly unknown[]; permissionMode: string | null }, allowed: readonly string[] = AGENT_TOOLS,
): string[] {
  const v: string[] = [];
  const tools = new Set(init.tools);
  for (const t of init.tools) if (!allowed.includes(t)) v.push(`unexpected tool ${t}`);
  for (const t of allowed) if (!tools.has(t)) v.push(`missing tool ${t}`);
  if (init.tools.some((t) => t.startsWith("mcp__"))) v.push("an MCP tool is present");
  if (init.mcpServers.length) v.push(`${init.mcpServers.length} MCP server(s) present`);
  if (init.permissionMode !== AGENT_PERMISSION_MODE) v.push(`permission mode ${init.permissionMode ?? "unknown"}`);
  return v;
}

/** The parsed init event of one stream-json line, or null when the line is something else. */
function initEvent(line: string): Transcript | null {
  if (!line.includes('"init"')) return null;
  try {
    const e = JSON.parse(line) as { type?: unknown; subtype?: unknown };
    if (e.type !== "system" || e.subtype !== "init") return null;
  } catch {
    return null;
  }
  return parseTranscript(line);
}

export interface AgentRun {
  run: RunResult;
  transcript: Transcript;
  raw: string;
  /** The session the call ran in: --resume's id, else --session-id's (made here when not given). */
  sessionId: string;
  /** sandboxViolations() of the first system/init event; non-empty means the child was stopped (SIGTERM, then SIGKILL after 10 s). */
  sandbox: string[];
}

/**
 * Runs one agent call (§9.4): cwd cfg.repo, stdin ignored, stdout to transcriptFile, stderr to
 * `${transcriptFile}.stderr`, exactly agentArgs() and agentEnv(). The sandbox guard reads the first
 * system/init event as it streams and stops the child when sandboxViolations() (against the pass's own
 * tools) finds anything; `onLine` sees every line too and may stop the child by returning "stop". The outcome
 * is the transcript's result event and whether the draft exists, never the exit code (the CLI exits 0 when
 * sign-in fails). `pass` is the English pass unless the caller names another.
 */
export async function runAgent(prompt: string, cfg: AgentConfig, opts: {
  timeoutMs: number; transcriptFile: string; sessionId?: string; resume?: string; pass?: AgentPass; onLine?: (line: string) => void | "stop";
}): Promise<AgentRun> {
  const pass = opts.pass ?? ENGLISH_PASS;
  fs.mkdirSync(path.dirname(opts.transcriptFile), { recursive: true });
  fs.rmSync(opts.transcriptFile, { force: true });
  fs.rmSync(`${opts.transcriptFile}.stderr`, { force: true });
  const sessionId = opts.resume ?? opts.sessionId ?? randomUUID();
  let sawInit = false;
  let sandbox: string[] = [];
  const onLine = (line: string): void | "stop" => {
    const caller = opts.onLine?.(line);
    if (!sawInit) {
      const init = initEvent(line);
      if (init) {
        sawInit = true;
        sandbox = sandboxViolations(init, pass.tools);
        if (sandbox.length) return "stop";
      }
    }
    return caller;
  };
  const r = await run(cfg.bin, agentArgs(prompt, opts.resume ? { resume: opts.resume } : { sessionId }, pass), {
    cwd: cfg.repo,
    env: agentEnv(cfg),
    timeoutMs: opts.timeoutMs,
    stdoutFile: opts.transcriptFile,
    stderrFile: `${opts.transcriptFile}.stderr`,
    killGraceMs: P3_LIMITS.killGraceMs,
    onLine,
  });
  const raw = fs.existsSync(opts.transcriptFile) ? fs.readFileSync(opts.transcriptFile, "utf8") : "";
  return { run: r, transcript: parseTranscript(raw), raw, sessionId, sandbox };
}

/** The codes that stop an agent call, first or repair (SPEC §8.2 stage 6). */
export type AgentStopCode = "E_SANDBOX" | "E_AUTH" | "E_LIMIT";

/**
 * The code that stops a run after an agent call, in §8.2's order: a sandbox breach (the guard stopped the
 * child), a lost sign-in, the usage limit; null when none applies. It reads the transcript, never the exit
 * code: the CLI exits 0 when sign-in fails and 1 at a limit. No later repair can fix any of the three, so
 * the validate loop stops on them too and the run fails with the same code, with no retry.
 */
export function agentStopCode(r: Pick<AgentRun, "sandbox" | "transcript">): AgentStopCode | null {
  if (r.sandbox.length) return "E_SANDBOX";
  if (r.transcript.authFailed) return "E_AUTH";
  if (r.transcript.limitHit) return "E_LIMIT";
  return null;
}

/**
 * `<bin> --version` within timeoutMs (default 30 s): ok when it exits 0; version is the first line of its
 * output, null when it is not ok. The environment is the agent's without the token, so the check starts
 * the CLI exactly as runAgent does and never reads JL's own config. configDir defaults to agentConfig's
 * (UT_CLAUDE_CONFIG_DIR, else the Kobol default).
 */
export async function cliVersion(
  bin: string, timeoutMs: number = P3_LIMITS.cliVersionMs, configDir: string = agentConfig("", "").configDir,
): Promise<{ ok: boolean; version: string | null }> {
  const full = agentEnv({ configDir, token: "" });
  const env = Object.fromEntries(Object.entries(full).filter(([k]) => k !== "CLAUDE_CODE_OAUTH_TOKEN"));
  const r = await run(bin, ["--version"], { timeoutMs, env, killGraceMs: 1_000 });
  const ok = r.code === 0 && !r.timedOut;
  const first = r.stdout.split("\n").map((l) => l.trim()).find((l) => l.length > 0) ?? null;
  return { ok, version: ok ? first : null };
}

// ── Prompts (§8.5, §11) ─────────────────────────────────────────────────────────────────────────────

// The template function and the two variable lists are scripts/lib/template.ts's (held apart so tests/prompts.test.ts pins them
// with the prompts); they are re-exported here because Cyber's agent.ts exported them and the pipeline imports them from this file.
export { ISSUE_PROMPT_VARS, ISSUE_REPAIR_VARS, PROMPT_VARS, REPAIR_VARS, renderTemplate };

/** The style guide the prompts name (§11). */
export const STYLE_FILE = "routine/STYLE.md";

/** "YYYY-MM-DD HH:MM" in Taipei of an ISO timestamp. */
function taipeiMinute(ts: string): string {
  return taipeiTimestamp(new Date(Date.parse(ts))).slice(0, 16).replace("T", " ");
}

function absUnder(root: string, p: string): string {
  return path.resolve(root, p);
}

/** A count for a prompt: a whole number, never below 0 (NaN and infinities become 0). */
function count(n: number): string {
  return String(Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);
}

/**
 * §8.5's values for routine/PROMPT.md: paths absolute under root (from runPaths()); FORMAT the context's
 * format id (`day` for every morning from R3; a legacy context keeps its old id); WINDOW_* as "YYYY-MM-DD HH:MM" Taipei from
 * context.window; DEADLINE_LOCAL the HH:MM Taipei of context.deadline. `paths` replaces the draft, context
 * and pack paths derived from the date (agent-check's canary uses its own files, §8.12); a relative one
 * resolves against root.
 */
export function promptVars(o: {
  root: string; date: string; context: AgentContext; fetchBudget: number; maxFindings: number;
  paths?: Partial<{ draft: string; context: string; packMd: string }>;
}): Record<(typeof PROMPT_VARS)[number], string> {
  const p = runPaths(o.root, o.date);
  return {
    DATE: o.date,
    FORMAT: o.context.format,
    WINDOW_START: taipeiMinute(o.context.window.start),
    WINDOW_END: taipeiMinute(o.context.window.end),
    DEADLINE_LOCAL: hhmm(Date.parse(o.context.deadline)),
    DRAFT_PATH: o.paths?.draft ? absUnder(p.root, o.paths.draft) : p.draft,
    CONTEXT_PATH: o.paths?.context ? absUnder(p.root, o.paths.context) : p.contextCopy,
    PACK_MD_PATH: o.paths?.packMd ? absUnder(p.root, o.paths.packMd) : p.packMd,
    SCHEMA_PATH: absUnder(p.root, DRAFT_SCHEMA_PATH),
    STYLE_PATH: absUnder(p.root, STYLE_FILE),
    FETCH_BUDGET: count(o.fetchBudget),
    MAX_FINDINGS: count(o.maxFindings),
  };
}

/**
 * The soft gates (SPEC §4.12): the validator's warnings that the repair prompt lists beside the errors.
 * READING_LEVEL (a warning above the soft grade, an error above the hard one), WORDS (a warning over the
 * words target, an error over the maximum) and REPORT_UPHELD (a missing correction). Any other warning, such as
 * INPUT_MISSING, is about the run and not the draft, so no repair can answer it.
 */
export const SOFT_GATES: ReadonlySet<string> = new Set(["READING_LEVEL", "WORDS", "REPORT_UPHELD"]);

/** The issues REPAIR.md lists (§8.5): every error, then the soft-gate warnings, each in its original order. */
export function repairIssues(issues: readonly ValidationIssue[]): ValidationIssue[] {
  return [
    ...issues.filter((i) => i.severity === "error"),
    ...issues.filter((i) => i.severity === "warning" && SOFT_GATES.has(i.code)),
  ];
}

/** REPAIR.md's values; ERRORS_JSON lists the errors first, then the soft-gate warnings, as pretty-printed ValidationIssue[]. */
export function repairVars(o: {
  root: string; date: string; context: AgentContext; fetchBudget: number; issues: readonly ValidationIssue[];
}): Record<(typeof REPAIR_VARS)[number], string> {
  const v = promptVars({ root: o.root, date: o.date, context: o.context, fetchBudget: o.fetchBudget, maxFindings: 0 });
  return {
    DATE: v.DATE,
    DEADLINE_LOCAL: v.DEADLINE_LOCAL,
    DRAFT_PATH: v.DRAFT_PATH,
    CONTEXT_PATH: v.CONTEXT_PATH,
    SCHEMA_PATH: v.SCHEMA_PATH,
    STYLE_PATH: v.STYLE_PATH,
    FETCH_BUDGET: v.FETCH_BUDGET,
    ERRORS_JSON: JSON.stringify(repairIssues(o.issues), null, 2),
  };
}

/**
 * §8.5's values for routine/PROMPT-ISSUE.md: every path absolute under root (from runPaths(); the schema is
 * `routine/schema/draft-issue.schema.json`, the style guide `routine/STYLE.md`); DEADLINE_LOCAL the HH:MM Taipei of
 * the issue context's `deadline`; FETCH_BUDGET a whole number, never below 0 (the run's `issue_fetches`, which only a
 * new Learn piece's sources use). `paths` replaces the draft and context paths derived from the date (agent-check's
 * issue tests use their own files, §8.12); a relative one resolves against root. The command that runs the prompt is
 * the English pass's, so nothing else about the call is chosen here.
 */
export function issuePromptVars(o: {
  root: string; date: string; context: IssueContext; fetchBudget: number;
  paths?: Partial<{ draft: string; context: string }>;
}): Record<IssuePromptVar, string> {
  const p = runPaths(o.root, o.date);
  return {
    DATE: o.date,
    ISSUE_CONTEXT_PATH: o.paths?.context ? absUnder(p.root, o.paths.context) : p.issueContextCopy,
    ISSUE_SCHEMA_PATH: absUnder(p.root, DRAFT_ISSUE_SCHEMA_PATH),
    STYLE_PATH: absUnder(p.root, STYLE_FILE),
    ISSUE_DRAFT_PATH: o.paths?.draft ? absUnder(p.root, o.paths.draft) : p.issueDraft,
    FETCH_BUDGET: count(o.fetchBudget),
    DEADLINE_LOCAL: hhmm(Date.parse(o.context.deadline)),
  };
}

/**
 * REPAIR-ISSUE.md's values: the issue prompt's own seven and ERRORS_JSON, which lists the errors first, then the soft-gate
 * warnings, as `repairVars()` does for the day draft (the same `repairIssues()`: `REPORT_UPHELD` cannot occur on an issue
 * draft and does no harm in the list).
 */
export function issueRepairVars(o: {
  root: string; date: string; context: IssueContext; fetchBudget: number; issues: readonly ValidationIssue[];
  paths?: Partial<{ draft: string; context: string }>;
}): Record<IssueRepairVar, string> {
  const v = issuePromptVars({ root: o.root, date: o.date, context: o.context, fetchBudget: o.fetchBudget, paths: o.paths });
  return { ...v, ERRORS_JSON: JSON.stringify(repairIssues(o.issues), null, 2) };
}

/** budgets.web_fetches minus the WebFetch calls in these transcripts (never below 0). */
export function fetchBudgetLeft(budget: number, transcripts: readonly Transcript[]): number {
  const used = transcripts.reduce((n, t) => n + (t.toolUses.WebFetch ?? 0), 0);
  return Math.max(0, budget - used);
}
