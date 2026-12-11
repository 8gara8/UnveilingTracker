#!/usr/bin/env node
// Test stand-in for the Claude CLI, for every agent pass (SPEC §10 P3 item 1, §8.2 "Tests"). tests/helpers/harness.ts
// runs it through a POSIX sh wrapper script at UT_CLAUDE_BIN, because the agents' PATH has no Node on CI. It never
// touches the network or the keychain. It prints stream-json events in the shapes of fixtures/agent/transcript-ok.jsonl.
// Cyber's fixtures/agent/fake-claude.mjs at the fork commit 3ced1fb, adapted: it reports the tools its --tools flag
// names (so a pass with another tool list sees its own), and it writes the draft that its prompt names, which is
// `drafts/D.json` for the English filing pass, `drafts/D.issue.json` for the Saturday issue pass or `drafts/D.zh.json`
// for the Chinese one.
//
// The agents' environment is minimal by design, so the config comes from $CLAUDE_CONFIG_DIR/fake-agent.json
// (FakeAgentConfig in tests/helpers/harness.ts):
//   mode        "ok" | "nodraft" | "auth" | "mcp" | "limit" | "repair" | "hang" | "crash" (default "ok")
//               hang: a clean init, then it waits until a signal ends it (the call's timeout kills it); crash: the
//               fetches, searches and draft of "ok", then exit 1 at once, with no result event
//   resumeMode  the mode of --resume calls (a repair round), default mode ("mcp", "auth" or "limit": a repair the run must stop on)
//   attemptModes  the modes of the first, second, ... --session-id calls (an attempt each), default mode
//   draft       the JSON value written as the draft (ok: on --session-id; on --resume when no repair)
//   invalidDraft  repair mode: written on --session-id in place of draft when given
//   repair      the JSON value written on --resume
//   repairs     the JSON values written on the first, second, ... --resume calls (one per repair round, across
//               attempts); a call past the list writes repair
//   fetches     URLs reported as WebFetch calls, each with a non-error tool_result
//   searches    how many WebSearch calls to report
//   delayMs     sleep before the result event
//   readStdin   wait for the end of standard input before the result event, as the CLI does (a stdin left open hangs it)
//   version     what --version prints (default "2.1.316 (Claude Code)")
//   touch       absolute paths created (empty) just before the draft step
//   pidFile     an absolute path that gets this process's pid (digits and a newline) as the first thing it does, so a
//               test can look for the process later (the sh wrapper execs node, so it is the call's own pid)
//   stderrText  written to standard error, with a newline, as the first thing it does (the harness stores it raw)
//   draftPath   the draft path, in place of the one found in the prompt
//   zh          the same keys again (all but `version`, `zh` and `issue`), read by a call whose prompt names a
//               `drafts/....zh.json` file: the Chinese pass. Its calls are counted apart from the English pass's
//               (attemptModes, repairs), and nothing else of the top-level config applies to it
//   issue       the same keys again (all but `version`, `zh` and `issue`), read by a call whose prompt names a
//               `drafts/....issue.json` file: the Saturday issue pass (SPEC §8.2 stage 9a, §9.4). Its calls are counted
//               apart from the filing pass's and the Chinese pass's, and nothing else of the top-level config applies
//               to it, so a test sets the filing pass's `draft` and the issue's `draft` apart. With no `issue` such a
//               call is a clean run that writes nothing. A prompt that names both a Chinese and an issue draft is the
//               Chinese pass's
// The tools in init are those of --tools, in the order given (the seven of the English pass without the flag); mode
// "mcp" adds one MCP tool. The result text is "OK" for agent-check's smoke prompts and "DONE" for every other prompt.
// Every call, --version included, appends { argv, envKeys, cwd } (environment names only, never values) to
// $CLAUDE_CONFIG_DIR/calls.jsonl.
import fs from "node:fs";
import path from "node:path";

const DEFAULT_TOOLS = ["WebSearch", "WebFetch", "Read", "Glob", "Grep", "Write", "Edit"];
const DEFAULT_VERSION = "2.1.316 (Claude Code)";
/** The draft a prompt names: the day's English draft, the Saturday issue draft or the Chinese draft, by date. */
const DRAFT_RE = /[^\s`'"()<>]*drafts\/\d{4}-\d{2}-\d{2}(?:\.zh|\.issue)?\.json/;
/** A prompt that names any Chinese draft file, a canary's included, is the Chinese pass's. */
const ZH_NAMED_RE = /drafts\/[^\s`'"()<>]*\.zh\.json/;
/** A prompt that names any issue draft file, a canary's included, and no Chinese one, is the issue pass's. */
const ISSUE_NAMED_RE = /drafts\/[^\s`'"()<>]*\.issue\.json/;

const args = process.argv.slice(2);
const configDir = process.env.CLAUDE_CONFIG_DIR ?? null;
const cfgFile = configDir ? path.join(configDir, "fake-agent.json") : null;
const cfg = cfgFile && fs.existsSync(cfgFile) ? JSON.parse(fs.readFileSync(cfgFile, "utf8")) : {};

const after = (flag, list = args) => (list.includes(flag) ? list[list.indexOf(flag) + 1] ?? null : null);
/** Which pass a call's argument list belongs to, by the draft its prompt names: "zh", "issue" or "en" (the filing pass). */
const passOf = (list) => {
  const text = after("-p", list) ?? "";
  return ZH_NAMED_RE.test(text) ? "zh" : ISSUE_NAMED_RE.test(text) ? "issue" : "en";
};

/** Counts the --session-id calls of this pass recorded so far, this one included (the attempt number), and the --resume calls likewise. */
let attemptNo = 0;
let resumeNo = 0;
if (configDir && fs.existsSync(configDir)) {
  const call = { argv: args, envKeys: Object.keys(process.env).sort(), cwd: process.cwd() };
  const callsFile = path.join(configDir, "calls.jsonl");
  fs.appendFileSync(callsFile, `${JSON.stringify(call)}\n`);
  const calls = fs.readFileSync(callsFile, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l).argv).filter((a) => passOf(a) === passOf(args));
  attemptNo = calls.filter((a) => a.includes("--session-id")).length;
  resumeNo = calls.filter((a) => a.includes("--resume")).length;
}

if (!args.includes("-p") && (args.includes("--version") || args.includes("-v"))) {
  process.stdout.write(`${cfg.version ?? DEFAULT_VERSION}\n`);
  process.exit(0);
}

const prompt = after("-p") ?? "";
const pass = passOf(args);
/** What this call reads: the whole config, or for the Chinese pass and the issue pass their own blocks. */
const c = pass === "zh" ? (cfg.zh ?? {}) : pass === "issue" ? (cfg.issue ?? {}) : cfg;
const resume = after("--resume");
const sessionId = resume ?? after("--session-id") ?? "00000000-0000-4000-8000-000000000000";
const mode = (resume ? c.resumeMode : c.attemptModes?.[attemptNo - 1]) || c.mode || "ok";
const version = String(cfg.version ?? DEFAULT_VERSION).split(/\s+/)[0];
const toolsFlag = after("--tools");
const TOOLS = toolsFlag === null ? DEFAULT_TOOLS : toolsFlag.split(",").map((t) => t.trim()).filter(Boolean);

const emit = (e) => process.stdout.write(`${JSON.stringify(e)}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Resolves when standard input ends: at once for /dev/null, never for a pipe that stays open. */
const stdinEnds = () => new Promise((resolve) => {
  process.stdin.on("end", resolve);
  process.stdin.on("error", resolve);
  process.stdin.resume();
});
let turns = 1;
let toolId = 0;

function toolCall(name, input, resultText) {
  const id = `toolu_fake_${String(++toolId).padStart(3, "0")}`;
  emit({ type: "assistant", message: { model: "<model>", role: "assistant", content: [{ type: "tool_use", id, name, input }] }, session_id: sessionId });
  emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error: false, content: resultText }] }, session_id: sessionId });
  turns += 1;
}

function result(isError, text) {
  emit({
    type: "result", subtype: "success", is_error: isError, result: text, num_turns: turns, session_id: sessionId,
    total_cost_usd: 0, permission_denials: [], terminal_reason: isError ? "api_error" : "completed",
    usage: { input_tokens: 1000, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 200 },
  });
}

/** The value to write as the draft on this call, or undefined for none. */
function draftValue() {
  if (mode === "nodraft") return undefined;
  if (resume && Array.isArray(c.repairs) && resumeNo <= c.repairs.length) return c.repairs[resumeNo - 1];
  if (mode === "repair") return resume ? c.repair : (c.invalidDraft ?? c.draft);
  return resume ? (c.repair ?? c.draft) : c.draft;
}

async function main() {
  if (c.pidFile) fs.writeFileSync(c.pidFile, `${process.pid}\n`);
  if (c.stderrText) process.stderr.write(`${c.stderrText}\n`);
  const tools = mode === "mcp" ? [...TOOLS, "mcp__probe__x"] : TOOLS;
  emit({
    type: "system", subtype: "init", cwd: process.cwd(), session_id: sessionId, tools, mcp_servers: [], model: "<model>",
    permissionMode: "dontAsk", claude_code_version: version, apiKeySource: "none",
  });

  if (mode === "mcp" || mode === "hang") {
    // mcp: the sandbox guard must stop this call. hang: the call's timeout must. Stay alive until a signal ends the process.
    setInterval(() => {}, 1_000);
    return;
  }
  if (mode === "auth") {
    emit({ type: "assistant", error: "authentication_failed", message: { model: "<model>", role: "assistant", content: [{ type: "text", text: "Not logged in · Please run /login" }] }, session_id: sessionId });
    result(true, "Not logged in · Please run /login");
    process.exit(0);
  }
  if (mode === "limit") {
    emit({ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour", utilization: 1 }, session_id: sessionId });
    emit({ type: "assistant", message: { model: "<model>", role: "assistant", content: [{ type: "text", text: "Usage limit reached." }] }, session_id: sessionId });
    result(true, "Usage limit reached.");
    process.exit(1);
  }

  for (const url of c.fetches ?? []) toolCall("WebFetch", { url, prompt: "Read the page." }, "SAMPLE page text.");
  for (let i = 1; i <= (c.searches ?? 0); i += 1) toolCall("WebSearch", { query: `sample search ${i}` }, "SAMPLE search results.");

  for (const p of c.touch ?? []) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, "");
  }

  const value = draftValue();
  const target = c.draftPath ?? prompt.match(DRAFT_RE)?.[0] ?? null;
  if (value !== undefined && target) {
    const file = path.resolve(process.cwd(), target);
    toolCall("Write", { file_path: file }, `File created successfully at: ${file}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  }

  if (mode === "crash") process.exit(1); // the process dies after its draft is on disk, with no result event

  // agent-check's smoke prompts ("Reply with the single word OK.", "Reply OK.") get OK, every other prompt DONE.
  const reply = /^Reply (?:with the single word )?OK\.?$/.test(prompt.trim()) ? "OK" : "DONE";
  emit({ type: "assistant", message: { model: "<model>", role: "assistant", content: [{ type: "text", text: reply }] }, session_id: sessionId });
  if (c.delayMs) await sleep(c.delayMs);
  if (c.readStdin) await stdinEnds();
  result(false, reply);
}

main().catch((e) => {
  process.stderr.write(`fake-claude: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
