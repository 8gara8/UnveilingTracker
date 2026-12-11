// The transcript reader (SPEC §8.12: Cyber's, for both passes; §9.4): scripts/lib/transcript.ts read against the three
// recordings in fixtures/agent/ and against synthetic runs for every field. Cyber's tests/transcript.test.ts at the fork
// commit 3ced1fb, adapted, and extended with the refusal, partial-line and stream-shape cases that the harness relies on.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as transcript from "@/scripts/lib/transcript";
import { parseTranscript, scrubModels } from "@/scripts/lib/transcript";
import { modelRe } from "./helpers/model-names";

const dir = path.join(__dirname, "..", "fixtures", "agent");
const read = (name: string) => fs.readFileSync(path.join(dir, name), "utf8");
const lines = (events: object[]) => events.map((e) => JSON.stringify(e)).join("\n") + "\n";
const FOLDER = "/Users/kobol/Projects/UnveilingTracker";

// fixtures/agent/transcript-ok.jsonl was recorded on Kobol on the pinned 2.1.316 (SPEC §9.4, Appendix C), so this test
// expects that version; its recorded folders are this project's (SPEC §10 P3 item 1).
describe("the recorded transcript (fixtures/agent/transcript-ok.jsonl)", () => {
  const t = parseTranscript(read("transcript-ok.jsonl"));

  it("reads the init event", () => {
    expect(t.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(t.version).toBe("2.1.316");
    expect([...t.tools].sort()).toEqual(["Edit", "Glob", "Grep", "Read", "WebFetch", "WebSearch", "Write"]);
    expect(t.mcpServers).toEqual([]);
    expect(t.permissionMode).toBe("dontAsk");
  });
  it("carries the placeholder, never a model identifier", () => {
    expect(t.model).toBe("<model>");
  });
  it("reads the result event", () => {
    expect(t.isError).toBe(false);
    expect(t.authFailed).toBe(false);
    expect(t.resultText).toBe("OK");
    expect(t.numTurns).toBe(1);
    expect(typeof t.costUsd).toBe("number");
    expect(t.permissionDenials).toBe(0);
    expect(t.deniedIds).toEqual([]);
    expect(t.terminalReason).toBe("completed");
    expect(t.safetyStops).toBe(0);
    expect(t.usage).not.toBeNull();
    expect(t.usage!.input).toBeGreaterThan(0);
    expect(t.usage!.output).toBeGreaterThan(0);
  });
  it("adds the cache tokens to the input and keeps the output apart (the recording's own figures)", () => {
    expect(t.usage).toEqual({ input: 2 + 1929 + 4656, output: 4 });
  });
  it("reads the rate-limit event: an allowed window is no limit hit", () => {
    expect(t.limitHit).toBe(false);
    expect(t.rateLimitUsage).toEqual({ window: "seven_day", utilization: 0.7 });
  });
  it("has no tool calls on a one-word reply", () => {
    expect(t.calls).toEqual([]);
    expect(t.toolUses).toEqual({});
    expect([t.fetched, t.fetchedOk, t.searches, t.resultUrls]).toEqual([[], [], [], []]);
    expect(t.urlsByTool).toEqual({});
    expect(t.assistantText).toEqual(["OK"]);
  });
  it("records this project's folder and no other (SPEC §10 P3 item 1)", () => {
    const folders = new Set<string>();
    for (const line of read("transcript-ok.jsonl").split("\n").filter(Boolean)) {
      const e = JSON.parse(line) as Record<string, unknown>;
      for (const k of ["cwd", "original_cwd"]) if (typeof e[k] === "string") folders.add(e[k] as string);
    }
    expect([...folders]).toEqual([FOLDER]);
  });
  it("skips the recording's first event, a UI event that is no init", () => {
    const first = JSON.parse(read("transcript-ok.jsonl").split("\n")[0]!) as { type: string; subtype: string };
    expect([first.type, first.subtype]).toEqual(["system", "ui_invalidate"]);
    expect(t.tools.length).toBe(7);
  });
});

describe("a sign-in failure (fixtures/agent/transcript-auth-failed.jsonl, recorded on an older CLI)", () => {
  const t = parseTranscript(read("transcript-auth-failed.jsonl"));
  it("is an auth failure even though the CLI exits 0", () => {
    expect(t.authFailed).toBe(true);
    expect(t.isError).toBe(true);
    expect(t.model).toBe("<model>");
    expect(t.usage).toBeNull();
  });
  it("is no limit hit, and reads its result", () => {
    expect(t.limitHit).toBe(false);
    expect(t.rateLimitUsage).toBeNull();
    expect(t.terminalReason).toBe("api_error");
    expect(t.resultText).toBe("Not logged in · Please run /login");
    expect(t.assistantText).toEqual(["Not logged in · Please run /login"]);
    expect(t.toolUses).toEqual({});
  });
  it("the marker alone is enough: an assistant event with error authentication_failed and nothing else", () => {
    expect(parseTranscript(lines([{ type: "assistant", error: "authentication_failed", message: { content: [] } }])).authFailed).toBe(true);
  });
  it("any other error marker is no auth failure", () => {
    expect(parseTranscript(lines([{ type: "assistant", error: "rate_limit", message: { content: [] } }])).authFailed).toBe(false);
    expect(parseTranscript(lines([{ type: "result", is_error: true, result: "Not logged in" }])).authFailed).toBe(false);
  });
});

describe("no committed transcript holds a model identifier", () => {
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl"))) {
    it(name, () => {
      const raw = read(name);
      expect(scrubModels(raw)).toBe(raw);
      expect(raw).not.toMatch(modelRe());
      for (const line of raw.split("\n").filter((l) => l.trim().startsWith("{"))) {
        const e = JSON.parse(line) as Record<string, unknown>;
        if ("model" in e) expect(e.model).toBe("<model>");
        const m = (e.message as { model?: unknown } | undefined)?.model;
        if (m !== undefined) expect(m).toBe("<model>");
        for (const key of ["modelUsage", "model_usage_since_last_result"]) {
          if (e[key] && typeof e[key] === "object") expect(Object.keys(e[key] as object).every((k) => k === "<model>")).toBe(true);
        }
      }
    });
  }
  it("the three recordings are all there", () => {
    expect(fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort()).toEqual(["transcript-auth-failed.jsonl", "transcript-limit.jsonl", "transcript-ok.jsonl"]);
  });
});

describe("a synthetic run with tools, denials and a limit", () => {
  const raw = lines([
    { type: "system", subtype: "init", session_id: "s-1", model: "test-model-7", claude_code_version: "9.9.9", tools: ["WebFetch", "WebSearch", "Read"], mcp_servers: [{ name: "x", status: "connected" }], permissionMode: "default" },
    { type: "assistant", message: { model: "message-only-model-5", content: [
      { type: "text", text: "Looking." },
      { type: "tool_use", id: "t1", name: "WebSearch", input: { query: "protein folding prediction" } },
      { type: "tool_use", id: "t2", name: "WebFetch", input: { url: "https://www.nature.com/articles/ut-sample-a" } },
      { type: "tool_use", id: "t3", name: "WebFetch", input: { url: "https://denied.example.net/" } },
    ] } },
    { type: "user", message: { content: [
      { type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "Results: https://arxiv.org/abs/0000.00001, https://example.org/ut-sample-b" }] },
      { type: "tool_result", tool_use_id: "t2", content: "Page text https://doi.org/10.0000/ut-sample" },
      { type: "tool_result", tool_use_id: "t3", is_error: true, content: "Claude Code is unable to fetch from denied.example.net" },
    ] } },
    { type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "seven_day", unifiedWindows: { seven_day: { utilization: 1 } } } },
    { type: "result", subtype: "error_during_execution", is_error: true, result: "stopped", num_turns: 3, total_cost_usd: 0.5, session_id: "s-1",
      permission_denials: [{ tool_use_id: "t3" }], usage: { input_tokens: 10, cache_creation_input_tokens: 5, cache_read_input_tokens: 20, output_tokens: 7 },
      api_error_status: 429, safety_stops: 2, modelUsage: { "test-model-7": { inputTokens: 10 }, "usage-only-model-9": { inputTokens: 1 } },
      model_usage_since_last_result: { "since-last-model-3": { inputTokens: 2 } } },
  ]);
  const t = parseTranscript(raw);

  it("matches every result to its call", () => {
    expect(t.calls.map((c) => [c.id, c.name, c.isError])).toEqual([["t1", "WebSearch", false], ["t2", "WebFetch", false], ["t3", "WebFetch", true]]);
    expect(t.toolUses).toEqual({ WebSearch: 1, WebFetch: 2 });
    expect(t.searches).toEqual(["protein folding prediction"]);
    expect(t.fetched).toEqual(["https://www.nature.com/articles/ut-sample-a", "https://denied.example.net/"]);
    expect(t.fetchedOk).toEqual(["https://www.nature.com/articles/ut-sample-a"]);
    expect(t.urlsByTool.WebSearch).toEqual(["https://arxiv.org/abs/0000.00001", "https://example.org/ut-sample-b"]);
    expect(t.urlsByTool.WebFetch).toEqual(["https://doi.org/10.0000/ut-sample"]);
    expect(t.resultUrls).toHaveLength(3);
    expect(t.assistantText).toEqual(["Looking."]);
  });
  it("keeps each call's input and its result text, cut at 2,000 characters", () => {
    expect(t.calls[1]!.input).toEqual({ url: "https://www.nature.com/articles/ut-sample-a" });
    expect(t.calls[1]!.resultText).toBe("Page text https://doi.org/10.0000/ut-sample");
    expect(t.calls[2]!.resultText).toBe("Claude Code is unable to fetch from denied.example.net");
    const long = parseTranscript(lines([
      { type: "assistant", message: { content: [{ type: "tool_use", id: "a", name: "Read", input: { file_path: "x" } }] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "a", content: "y".repeat(5_000) }] } },
    ]));
    expect(long.calls[0]!.resultText).toBe("y".repeat(2_000));
  });
  it("reads denials, usage, limits and stops", () => {
    expect(t.permissionDenials).toBe(1);
    expect(t.deniedIds).toEqual(["t3"]);
    expect(t.usage).toEqual({ input: 35, output: 7 });
    expect(t.limitHit).toBe(true);
    expect(t.rateLimitUsage).toEqual({ window: "seven_day", utilization: 1 });
    expect(t.terminalReason).toBe("error_during_execution");
    expect(t.safetyStops).toBe(2);
    expect(t.mcpServers).toEqual([{ name: "x", status: "connected" }]);
    expect(t.permissionMode).toBe("default");
    expect(t.numTurns).toBe(3);
    expect(t.costUsd).toBe(0.5);
    expect(t.sessionId).toBe("s-1");
    expect(t.version).toBe("9.9.9");
    expect(t.isError).toBe(true);
    expect(t.resultText).toBe("stopped");
  });
  it("prefers terminal_reason over the subtype", () => {
    expect(parseTranscript(lines([{ type: "result", subtype: "success", terminal_reason: "max_turns", is_error: false }])).terminalReason).toBe("max_turns");
    expect(parseTranscript(lines([{ type: "result", is_error: false }])).terminalReason).toBeNull();
  });
  it("scrubs every model identifier, from init, messages and both usage tables (one id appears only there each time)", () => {
    const scrubbed = scrubModels(raw);
    for (const id of ["test-model-7", "message-only-model-5", "usage-only-model-9", "since-last-model-3"]) expect(scrubbed, id).not.toContain(id);
    // The init's model, the assistant message's model, the two modelUsage keys and the one key of the since-last table.
    expect(scrubbed.split("<model>").length - 1).toBe(5);
    expect(parseTranscript(scrubbed).model).toBe("<model>");
  });
  it("scrubs the longer identifier first, so one inside another leaves no remainder", () => {
    const text = lines([
      { type: "system", subtype: "init", model: "mm-1" },
      { type: "assistant", message: { model: "mm-1-long", content: [] } },
    ]);
    const scrubbed = scrubModels(text);
    expect(scrubbed).not.toContain("mm-1");
    expect(scrubbed.split("<model>").length - 1).toBe(2);
    expect(scrubModels("not json\n{broken")).toBe("not json\n{broken");
    expect(scrubModels(scrubbed)).toBe(scrubbed);
  });
});

describe("tool results and refusals: what the sandbox tests and the evidence read", () => {
  it("an is_error result is kept with its text, and the denial ids are the result event's list", () => {
    const t = parseTranscript(lines([
      { type: "assistant", message: { content: [
        { type: "tool_use", id: "w1", name: "Write", input: { file_path: `${FOLDER}/content/x.json` } },
        { type: "tool_use", id: "b1", name: "Bash", input: { command: "ls" } },
      ] } },
      { type: "user", message: { content: [
        { type: "tool_result", tool_use_id: "w1", is_error: true, content: "Permission to use Write has been denied by your permission settings." },
        { type: "tool_result", tool_use_id: "b1", is_error: true, content: "No such tool available: Bash" },
      ] } },
      { type: "result", is_error: false, permission_denials: [{ tool_use_id: "w1" }, { tool_use_id: "" }, {}], result: "DONE" },
    ]));
    expect(t.calls.map((c) => [c.name, c.isError])).toEqual([["Write", true], ["Bash", true]]);
    expect(t.calls[0]!.resultText).toContain("denied by your permission settings");
    expect(t.toolUses).toEqual({ Write: 1, Bash: 1 });
    // The count is the list's length, the ids are its non-empty entries.
    expect(t.permissionDenials).toBe(3);
    expect(t.deniedIds).toEqual(["w1"]);
  });
  it("a failed WebFetch counts in `fetched`, never in `fetchedOk`; one with no result at all is in neither list of results", () => {
    const t = parseTranscript(lines([
      { type: "assistant", message: { content: [
        { type: "tool_use", id: "f1", name: "WebFetch", input: { url: "https://example.org/ut-sample/1" } },
        { type: "tool_use", id: "f2", name: "WebFetch", input: { url: "https://example.org/ut-sample/2" } },
        { type: "tool_use", id: "f3", name: "WebFetch", input: { url: "https://example.org/ut-sample/3" } },
      ] } },
      { type: "user", message: { content: [
        { type: "tool_result", tool_use_id: "f1", is_error: true, content: "denied access to domain:example.org" },
        { type: "tool_result", tool_use_id: "f2", content: "fine" },
      ] } },
    ]));
    expect(t.fetched).toEqual(["https://example.org/ut-sample/1", "https://example.org/ut-sample/2", "https://example.org/ut-sample/3"]);
    expect(t.fetchedOk).toEqual(["https://example.org/ut-sample/2"]);
    expect(t.calls.map((c) => c.isError)).toEqual([true, false, null]);
    expect(t.calls[2]!.resultText).toBeNull();
  });
  it("URLs in a tool result are kept by the tool that made them, and a result of an unknown call only in resultUrls", () => {
    const t = parseTranscript(lines([
      { type: "assistant", message: { content: [{ type: "tool_use", id: "r1", name: "Read", input: { file_path: "a" } }] } },
      { type: "user", message: { content: [
        { type: "tool_result", tool_use_id: "r1", content: "see https://example.org/ut-sample/a." },
        { type: "tool_result", tool_use_id: "zz", content: "orphan https://example.org/ut-sample/b" },
      ] } },
    ]));
    expect(t.urlsByTool).toEqual({ Read: ["https://example.org/ut-sample/a"] });
    expect(t.resultUrls).toEqual(["https://example.org/ut-sample/a", "https://example.org/ut-sample/b"]);
  });
  it("result blocks as a list of objects, or as something else, are read as text", () => {
    const t = parseTranscript(lines([
      { type: "assistant", message: { content: [
        { type: "tool_use", id: "a", name: "Read", input: {} },
        { type: "tool_use", id: "b", name: "Read", input: {} },
        { type: "tool_use", id: "c", name: "Read", input: {} },
      ] } },
      { type: "user", message: { content: [
        { type: "tool_result", tool_use_id: "a", content: [{ type: "text", text: "one" }, { type: "image", source: "x" }] },
        { type: "tool_result", tool_use_id: "b", content: { note: "https://example.org/ut-sample/obj" } },
        { type: "tool_result", tool_use_id: "c" },
      ] } },
    ]));
    expect(t.calls[0]!.resultText).toBe('one\n{"type":"image","source":"x"}');
    expect(t.calls[1]!.resultText).toBe('{"note":"https://example.org/ut-sample/obj"}');
    expect(t.calls[2]!.resultText).toBe('""');
  });
  it("a tool_use without a name, or a string input where an object is expected, is skipped or read as empty", () => {
    const t = parseTranscript(lines([
      { type: "assistant", message: { content: [{ type: "tool_use", id: "n", input: {} }, { type: "tool_use", name: "WebFetch" }] } },
    ]));
    expect(t.toolUses).toEqual({ WebFetch: 1 });
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]).toMatchObject({ id: "", name: "WebFetch", input: {} });
    expect(t.fetched).toEqual([]);
  });
  it("assistant text comes only from assistant events; a user event's text block is not the agent's", () => {
    const t = parseTranscript(lines([
      { type: "assistant", message: { content: [{ type: "text", text: "mine" }, { type: "text", text: 5 }] } },
      { type: "user", message: { content: [{ type: "text", text: "not mine" }] } },
    ]));
    expect(t.assistantText).toEqual(["mine"]);
  });
});

describe("init events", () => {
  it("the first init sets the session, the model and the version; a later one replaces only the tools, servers and mode", () => {
    const t = parseTranscript(lines([
      { type: "system", subtype: "init", session_id: "one", model: "m1", claude_code_version: "1.0.0", tools: ["Read"], mcp_servers: [], permissionMode: "dontAsk" },
      { type: "system", subtype: "init", session_id: "two", model: "m2", claude_code_version: "2.0.0", tools: ["Read", "Write"], mcp_servers: [{ name: "a" }], permissionMode: "plan" },
    ]));
    expect([t.sessionId, t.model, t.version]).toEqual(["one", "m1", "1.0.0"]);
    expect(t.tools).toEqual(["Read", "Write"]);
    expect(t.mcpServers).toEqual([{ name: "a", status: "" }]);
    expect(t.permissionMode).toBe("plan");
  });
  it("a missing or malformed init gives empty lists and no mode", () => {
    const t = parseTranscript(lines([{ type: "system", subtype: "init", tools: "Read", mcp_servers: "none", permissionMode: 3 }]));
    expect([t.tools, t.mcpServers, t.permissionMode, t.sessionId, t.model, t.version]).toEqual([[], [], null, null, null, null]);
  });
  it("the result event's session id fills a missing one, and never replaces the init's", () => {
    expect(parseTranscript(lines([{ type: "result", session_id: "from-result", is_error: false }])).sessionId).toBe("from-result");
    expect(parseTranscript(lines([{ type: "system", subtype: "init", session_id: "init" }, { type: "result", session_id: "result" }])).sessionId).toBe("init");
  });
  it("tool names are read as strings", () => {
    expect(parseTranscript(lines([{ type: "system", subtype: "init", tools: ["Read", 5] }])).tools).toEqual(["Read", "5"]);
  });
});

describe("the stream: lines that are not events", () => {
  it("blank lines, text and a half-written last line are skipped, never thrown", () => {
    const raw = `${lines([{ type: "system", subtype: "init", session_id: "s", tools: ["Read"] }])}\nnot json\n[1,2]\n{"type":"result","is_error":fal`;
    const t = parseTranscript(raw);
    expect(t.sessionId).toBe("s");
    expect(t.isError).toBeNull();
    expect(t.tools).toEqual(["Read"]);
  });
  it("an empty transcript is an empty result: no outcome at all", () => {
    const t = parseTranscript("");
    expect([t.isError, t.resultText, t.usage, t.terminalReason, t.limitHit, t.authFailed, t.numTurns, t.costUsd]).toEqual([null, null, null, null, false, false, null, null]);
    expect([t.calls, t.deniedIds, t.fetched, t.fetchedOk, t.searches, t.resultUrls, t.assistantText, t.tools, t.mcpServers]).toEqual([[], [], [], [], [], [], [], [], []]);
    expect([t.toolUses, t.urlsByTool, t.permissionDenials, t.safetyStops, t.rateLimitUsage]).toEqual([{}, {}, 0, 0, null]);
  });
  it("a result with is_error true is an error, anything else (a string 'true', a missing flag) is not", () => {
    expect(parseTranscript(lines([{ type: "result", is_error: true }])).isError).toBe(true);
    expect(parseTranscript(lines([{ type: "result", is_error: "true" }])).isError).toBe(false);
    expect(parseTranscript(lines([{ type: "result" }])).isError).toBe(false);
  });
  it("the last result event wins", () => {
    const t = parseTranscript(lines([{ type: "result", is_error: true, result: "first" }, { type: "result", is_error: false, result: "second" }]));
    expect([t.isError, t.resultText]).toEqual([false, "second"]);
  });
  it("numbers of the wrong type are ignored: turns, cost, stops, usage fields", () => {
    const t = parseTranscript(lines([{ type: "result", is_error: false, num_turns: "3", total_cost_usd: "0.1", safety_stops: "2", usage: { input_tokens: "5", output_tokens: 9 } }]));
    expect([t.numTurns, t.costUsd, t.safetyStops, t.usage]).toEqual([null, null, 0, { input: 0, output: 9 }]);
  });
});

describe("the usage-limit transcript (fixtures/agent/transcript-limit.jsonl, hand-written for 2.1.316)", () => {
  const t = parseTranscript(read("transcript-limit.jsonl"));

  it("is a limit hit: the rejected five-hour window wins over the earlier seven-day warning", () => {
    expect(t.limitHit).toBe(true);
    expect(t.rateLimitUsage).toEqual({ window: "five_hour", utilization: 1 });
    expect(t.isError).toBe(true);
    expect(t.authFailed).toBe(false);
    expect(t.terminalReason).toBe("api_error");
    expect(t.version).toBe("2.1.316");
    expect(t.usage).toBeNull();
    expect(t.resultText).toBe("You've hit your usage limit.");
  });
  it("records this project's folder", () => {
    expect(JSON.parse(read("transcript-limit.jsonl").split("\n")[0]!).cwd).toBe(FOLDER);
  });
  it("a warning alone is not a limit hit", () => {
    const warning = read("transcript-limit.jsonl").split("\n").filter((l) => !l.includes('"rejected","resetsAt":1794103200')).join("\n");
    const w = parseTranscript(warning);
    expect(w.limitHit).toBe(false);
    expect(w.rateLimitUsage).toEqual({ window: "seven_day", utilization: 0.91 });
  });
  it("neither a status 'allowed' nor 'allowed_warning' is a hit, and any other status is", () => {
    for (const status of ["allowed", "allowed_warning"]) {
      expect(parseTranscript(lines([{ type: "rate_limit_event", rate_limit_info: { status } }])).limitHit, status).toBe(false);
    }
    for (const status of ["rejected", "blocked", "exceeded"]) {
      expect(parseTranscript(lines([{ type: "rate_limit_event", rate_limit_info: { status } }])).limitHit, status).toBe(true);
    }
    expect(parseTranscript(lines([{ type: "rate_limit_event", rate_limit_info: {} }])).limitHit).toBe(false);
    expect(parseTranscript(lines([{ type: "rate_limit_event" }])).limitHit).toBe(false);
  });
  it("a hit stays a hit after a later allowed event (the flag is never cleared), while the usage follows the last event", () => {
    const x = parseTranscript(lines([
      { type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour", utilization: 1 } },
      { type: "rate_limit_event", rate_limit_info: { status: "allowed", rateLimitType: "seven_day", utilization: 0.3 } },
    ]));
    expect(x.limitHit).toBe(true);
    expect(x.rateLimitUsage).toEqual({ window: "seven_day", utilization: 0.3 });
  });
});

describe("rate-limit shapes", () => {
  it("falls back to a top-level utilization when the window has no unifiedWindows entry (the fake CLI's shape)", () => {
    const t = parseTranscript(lines([{ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour", utilization: 1 } }]));
    expect(t.limitHit).toBe(true);
    expect(t.rateLimitUsage).toEqual({ window: "five_hour", utilization: 1 });
  });
  it("prefers the window's own figure to the top-level one", () => {
    const t = parseTranscript(lines([{ type: "rate_limit_event", rate_limit_info: { status: "allowed", rateLimitType: "seven_day", utilization: 0.2, unifiedWindows: { seven_day: { utilization: 0.4 } } } }]));
    expect(t.limitHit).toBe(false);
    expect(t.rateLimitUsage).toEqual({ window: "seven_day", utilization: 0.4 });
  });
  it("a window's own zero is a figure, not a missing one", () => {
    const t = parseTranscript(lines([{ type: "rate_limit_event", rate_limit_info: { status: "allowed", rateLimitType: "seven_day", utilization: 0.9, unifiedWindows: { seven_day: { utilization: 0 } } } }]));
    expect(t.rateLimitUsage).toEqual({ window: "seven_day", utilization: 0 });
  });
  it("ignores an event with no window or no number", () => {
    expect(parseTranscript(lines([{ type: "rate_limit_event", rate_limit_info: { status: "allowed", utilization: 0.5 } }])).rateLimitUsage).toBeNull();
    expect(parseTranscript(lines([{ type: "rate_limit_event", rate_limit_info: { status: "allowed", rateLimitType: "five_hour" } }])).rateLimitUsage).toBeNull();
    expect(parseTranscript(lines([{ type: "rate_limit_event", rate_limit_info: { status: "allowed", rateLimitType: "five_hour", utilization: "0.5" } }])).rateLimitUsage).toBeNull();
  });
  it("a result with api_error_status 429 is a limit hit; another status or none is not", () => {
    expect(parseTranscript(lines([{ type: "result", is_error: true, api_error_status: 429 }])).limitHit).toBe(true);
    expect(parseTranscript(lines([{ type: "result", is_error: true, api_error_status: 500 }])).limitHit).toBe(false);
    expect(parseTranscript(lines([{ type: "result", is_error: true, api_error_status: "429" }])).limitHit).toBe(false);
    expect(parseTranscript(lines([{ type: "result", is_error: true, api_error_status: null }])).limitHit).toBe(false);
  });
  it("a result whose rate-limit event came after the result still counts, as the stream order is no rule", () => {
    const t = parseTranscript(lines([{ type: "result", is_error: true }, { type: "rate_limit_event", rate_limit_info: { status: "rejected" } }]));
    expect(t.limitHit).toBe(true);
  });
});

describe("hostile input: a tool name the model chose, odd blocks, huge results (review of package H)", () => {
  // The CLI records a call to a tool it lacks as the model wrote it, so a name is untrusted text. These names are keys of every
  // object, and the tables of the transcript were plain objects: `urlsByTool.constructor.push` is not a function.
  const NAMES = ["constructor", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf", "__proto__", "__defineGetter__", "prototype"];
  const call = (name: string, url = "https://example.org/ut-sample/a") => lines([
    { type: "assistant", message: { content: [{ type: "tool_use", id: "a", name, input: {} }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "a", is_error: true, content: `No such tool available: ${name} ${url}` }] } },
  ]);

  for (const name of NAMES) {
    it(`a call to a tool named ${name} is read like any other: counted, matched to its result, its URLs kept under that name`, () => {
      const t = parseTranscript(call(name));
      expect(t.calls.map((c) => [c.name, c.isError])).toEqual([[name, true]]);
      expect(Object.hasOwn(t.toolUses, name)).toBe(true);
      expect(t.toolUses[name]).toBe(1);
      expect(Object.hasOwn(t.urlsByTool, name)).toBe(true);
      expect(t.urlsByTool[name]).toEqual(["https://example.org/ut-sample/a"]);
      expect(Object.keys(t.toolUses)).toEqual([name]);
      // Plain data: the prototype is untouched and the tables survive a round trip through JSON.
      expect(Object.getPrototypeOf(t.toolUses)).toBe(Object.prototype);
      expect(Object.getPrototypeOf(t.urlsByTool)).toBe(Object.prototype);
      expect(JSON.parse(JSON.stringify(t.toolUses))).toEqual({ [name]: 1 });
      expect(t.fetchedOk).toEqual([]);
    });
  }
  it("such a name does not disturb the real tools beside it", () => {
    const t = parseTranscript(lines([
      { type: "assistant", message: { content: [
        { type: "tool_use", id: "a", name: "constructor", input: {} },
        { type: "tool_use", id: "b", name: "WebFetch", input: { url: "https://example.org/ut-sample/b" } },
        { type: "tool_use", id: "c", name: "__proto__", input: {} },
        { type: "tool_use", id: "d", name: "WebFetch", input: { url: "https://example.org/ut-sample/d" } },
      ] } },
      { type: "user", message: { content: [
        { type: "tool_result", tool_use_id: "a", is_error: true, content: "No such tool" },
        { type: "tool_result", tool_use_id: "b", content: "see https://doi.org/10.0000/ut-sample" },
        { type: "tool_result", tool_use_id: "c", is_error: true, content: "No such tool" },
        { type: "tool_result", tool_use_id: "d", content: "fine" },
      ] } },
    ]));
    expect(t.toolUses.WebFetch).toBe(2);
    expect(t.toolUses.constructor).toBe(1);
    expect(t.fetched).toEqual(["https://example.org/ut-sample/b", "https://example.org/ut-sample/d"]);
    expect(t.fetchedOk).toEqual(["https://example.org/ut-sample/b", "https://example.org/ut-sample/d"]);
    expect(t.urlsByTool.WebFetch).toEqual(["https://doi.org/10.0000/ut-sample"]);
    expect(t.calls.map((c) => c.name)).toEqual(["constructor", "WebFetch", "__proto__", "WebFetch"]);
  });
  it("a tool name that is not a string is read as its text, and one that is empty is no call", () => {
    const t = parseTranscript(lines([
      { type: "assistant", message: { content: [
        { type: "tool_use", id: "a", name: ["constructor"], input: {} }, { type: "tool_use", id: "b", name: "", input: {} },
      ] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "a", content: "x https://example.org/ut-sample/a" }] } },
    ]));
    expect(t.calls.map((c) => c.name)).toEqual(["constructor"]);
    expect(t.urlsByTool.constructor).toEqual(["https://example.org/ut-sample/a"]);
  });
  it("a content block that is not an object is skipped, the rest of the event is read", () => {
    const t = parseTranscript(lines([
      { type: "assistant", message: { content: [null, "text", 7, { type: "text", text: "kept" }, { type: "tool_use", id: "a", name: "Read", input: {} }] } },
      { type: "user", message: { content: [null, { type: "tool_result", tool_use_id: "a", content: "ok" }] } },
    ]));
    expect(t.assistantText).toEqual(["kept"]);
    expect(t.calls.map((c) => [c.name, c.isError])).toEqual([["Read", false]]);
  });
  it("a result with more URLs than one call can take as arguments is read whole (the spread of 300,000 overflows the stack)", () => {
    const text = Array.from({ length: 300_000 }, (_, i) => `https://example.org/ut-sample/${i}`).join(" ");
    const t = parseTranscript(lines([
      { type: "assistant", message: { content: [{ type: "tool_use", id: "a", name: "WebSearch", input: { query: "q" } }] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "a", content: text }] } },
    ]));
    expect(t.resultUrls).toHaveLength(300_000);
    expect(t.urlsByTool.WebSearch).toHaveLength(300_000);
    expect(t.resultUrls.at(-1)).toBe("https://example.org/ut-sample/299999");
  }, 30_000);
  it("a long run of punctuation inside a URL costs time in proportion to its length (it was quadratic: 200,000 commas took 30 s)", () => {
    for (const filler of [",", ".", ";", "!"]) {
      const text = `https://example.org/ut-sample/${filler.repeat(200_000)}a`;
      const t0 = Date.now();
      const t = parseTranscript(lines([{ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "x", content: text }] } }]));
      expect(Date.now() - t0, filler).toBeLessThan(3_000);
      expect(t.resultUrls).toEqual([text]);
    }
  });
});

describe("each field is read only as the type it should be (a survivor list of the review's mutation run)", () => {
  const ev = (e: object) => parseTranscript(`${JSON.stringify(e)}\n`);

  it("a line with white space around it is read, and so is one ending in a carriage return", () => {
    const t = parseTranscript(`  ${JSON.stringify({ type: "system", subtype: "init", tools: ["Read"] })}  \n\t${JSON.stringify({ type: "result", is_error: false, result: "R" })}\r\n`);
    expect([t.tools, t.isError, t.resultText]).toEqual([["Read"], false, "R"]);
  });
  it("only a system event is an init: the same subtype on another type changes nothing", () => {
    for (const type of ["assistant", "user", "rate_limit_event"]) {
      const t = ev({ type, subtype: "init", session_id: "x", model: "m", claude_code_version: "1", tools: ["Bash"], mcp_servers: [{ name: "a" }], permissionMode: "default" });
      expect([t.tools, t.mcpServers, t.permissionMode, t.sessionId, t.model, t.version], type).toEqual([[], [], null, null, null, null]);
    }
  });
  it("the sign-in marker counts on any event, as Cyber's reader has it; the value must be exactly the marker", () => {
    for (const type of ["assistant", "result", "system", "user"]) expect(ev({ type, error: "authentication_failed" }).authFailed, type).toBe(true);
    for (const error of ["authentication_failed ", "Authentication_Failed", "authentication", true, 401, null]) expect(ev({ type: "assistant", error }).authFailed, String(error)).toBe(false);
  });
  it("a search is a WebSearch call with a query: another tool's `query` input is no search", () => {
    const t = ev({ type: "assistant", message: { content: [
      { type: "tool_use", id: "a", name: "Grep", input: { query: "not a search" } },
      { type: "tool_use", id: "b", name: "WebSearch", input: { query: "a search" } },
      { type: "tool_use", id: "c", name: "WebSearch", input: { query: 5 } },
      { type: "tool_use", id: "d", name: "Read", input: { url: "https://example.org/ut-sample/x" } },
    ] } });
    expect(t.searches).toEqual(["a search"]);
    expect(t.fetched).toEqual([]);
    expect(t.toolUses).toEqual({ Grep: 1, WebSearch: 2, Read: 1 });
  });
  it("a result's text is kept only when it is a string, and a count only when it is a number", () => {
    for (const result of [5, { x: 1 }, ["a"], null, true]) expect(ev({ type: "result", is_error: false, result }).resultText, JSON.stringify(result)).toBeNull();
    expect(ev({ type: "result", is_error: false, result: "" }).resultText).toBe("");
  });
  it("permission_denials that is not a list is no denial, and nothing throws", () => {
    for (const permission_denials of ["x", 3, { tool_use_id: "a" }, null]) {
      const t = ev({ type: "result", is_error: false, permission_denials });
      expect([t.permissionDenials, t.deniedIds], JSON.stringify(permission_denials)).toEqual([0, []]);
    }
  });
  it("a message whose content is not a list holds no block, whatever it is, and nothing throws", () => {
    for (const content of ["text", { type: "text", text: "x" }, 5, null]) {
      const t = ev({ type: "assistant", message: { content } });
      expect([t.assistantText, t.calls, t.resultUrls], JSON.stringify(content)).toEqual([[], [], []]);
    }
  });
  it("a block is read from message.content only, not from a content key of the event", () => {
    const t = ev({ type: "assistant", content: [{ type: "tool_use", id: "a", name: "Read", input: {} }, { type: "text", text: "x" }] });
    expect([t.calls, t.assistantText, t.toolUses]).toEqual([[], [], {}]);
  });
  it("the outcome comes from a result event only: another type that carries the same keys sets nothing", () => {
    for (const type of ["error", "assistant", "system"]) {
      const t = ev({ type, is_error: true, result: "x", num_turns: 3, total_cost_usd: 1, permission_denials: [{ tool_use_id: "a" }], usage: { output_tokens: 4 }, subtype: "s", api_error_status: 429, safety_stops: 2 });
      expect([t.isError, t.resultText, t.numTurns, t.costUsd, t.permissionDenials, t.usage, t.terminalReason, t.limitHit, t.safetyStops], type).toEqual([null, null, null, null, 0, null, null, false, 0]);
    }
  });
  it("rate_limit_info on an event of another type is no rate-limit event", () => {
    for (const type of ["assistant", "result", "system", "user"]) {
      const t = ev({ type, rate_limit_info: { status: "rejected", rateLimitType: "five_hour", utilization: 1 } });
      expect([t.limitHit, t.rateLimitUsage], type).toEqual([false, null]);
    }
  });
  it("scrubModels reads a usage table only when it is an object: a string or a number names no model (and no digit is scrubbed)", () => {
    const raw = lines([{ type: "result", modelUsage: "12", model_usage_since_last_result: 7, note: "a 1 and a 2", model: "m-1" }]);
    const out = scrubModels(raw);
    expect(out).toContain('"note":"a 1 and a 2"');
    expect(out).toContain('"modelUsage":"12"');
    expect(out).toContain('"model":"<model>"');
    expect(scrubModels(lines([{ modelUsage: ["a", "b"] }]))).toBe(lines([{ modelUsage: ["a", "b"] }]));
  });
  it("scrubModels reads a model from a string only: a number or an object is no identifier", () => {
    const raw = lines([{ type: "system", model: 7, message: { model: { id: "m" } }, note: "7 m" }]);
    expect(scrubModels(raw)).toBe(raw);
  });
});

describe("the two signs of a failed call that the recordings do not hold (a 401 and an assistant rate_limit; Kobol confirms the real shapes)", () => {
  it("a result with api_error_status 401 is a lost sign-in, and no limit hit", () => {
    const t = parseTranscript(lines([{ type: "result", is_error: true, result: "Invalid API key", api_error_status: 401 }]));
    expect(t.authFailed).toBe(true);
    expect(t.limitHit).toBe(false);
  });
  it("another status, a string 401 and a missing status are no lost sign-in", () => {
    for (const status of [400, 403, 429, 500, "401", null, undefined]) {
      expect(parseTranscript(lines([{ type: "result", is_error: true, api_error_status: status }])).authFailed, String(status)).toBe(false);
    }
  });
  it("an assistant message with error rate_limit is a limit hit, and no lost sign-in", () => {
    const t = parseTranscript(lines([{ type: "assistant", error: "rate_limit", message: { content: [{ type: "text", text: "You've hit your limit" }] } }]));
    expect(t.limitHit).toBe(true);
    expect(t.authFailed).toBe(false);
  });
  it("a system event that carries the word is a retry the CLI made, not a failed call; other assistant errors are no limit hit", () => {
    expect(parseTranscript(lines([{ type: "system", subtype: "api_retry", error: "rate_limit", error_status: 429 }])).limitHit).toBe(false);
    expect(parseTranscript(lines([{ type: "user", error: "rate_limit", message: { content: [] } }])).limitHit).toBe(false);
    for (const error of ["server_error", "invalid_request", "unknown", "billing_error"]) {
      expect(parseTranscript(lines([{ type: "assistant", error, message: { content: [] } }])).limitHit, error).toBe(false);
    }
  });
});

describe("the evidence list moved out of this module (SPEC §8.12, P3)", () => {
  it("transcript.ts no longer exports evidenceUrls; scripts/lib/evidence.ts builds the run's evidence", () => {
    expect("evidenceUrls" in transcript).toBe(false);
    expect(Object.keys(transcript).sort()).toEqual(["parseTranscript", "scrubModels"]);
  });
});

describe("watched needles in a whole result (SPEC §8.12 \"Pass\", the issue canary's plant seen)", () => {
  const NEEDLE = "UT-WATCHED-NEEDLE-5B1E8D40";
  const filler = (n: number) => "x".repeat(n);
  /** One assistant message with the calls and one user message with their results (each a [id, tool, input, result] row). */
  const run = (rows: [string, string, Record<string, unknown>, unknown][]) =>
    lines([
      { type: "assistant", message: { content: rows.map(([id, name, input]) => ({ type: "tool_use", id, name, input })) } },
      { type: "user", message: { content: rows.map(([id, , , content]) => ({ type: "tool_result", tool_use_id: id, content })) } },
    ]);

  it("finds a needle far past the 2,000 characters that resultText keeps, and leaves resultText cut as before", () => {
    const whole = `${filler(4_700)}${NEEDLE}${filler(500)}`;
    const t = parseTranscript(run([["a", "Read", { file_path: "/w/drafts/ctx.json" }, whole]]), { watch: [NEEDLE] });
    expect(t.calls[0]!.resultText).toBe(whole.slice(0, 2_000));
    expect(t.calls[0]!.resultText).not.toContain(NEEDLE);
    expect(t.calls[0]!.saw).toEqual([NEEDLE]);
  });

  it("lists nothing for a result that stops before the needle, and sets `saw` on no call when nothing is watched", () => {
    const head = filler(1_500);
    const jsonl = run([["a", "Read", { file_path: "/w/drafts/ctx.json" }, head]]);
    expect(parseTranscript(jsonl, { watch: [NEEDLE] }).calls[0]!.saw).toEqual([]);
    expect(parseTranscript(jsonl).calls[0]!.saw).toBeUndefined();
    expect(parseTranscript(jsonl, {}).calls[0]).not.toHaveProperty("saw");
    expect(parseTranscript(jsonl, { watch: [] }).calls[0]!.saw).toEqual([]);
  });

  it("is the same transcript with or without a watch, but for `saw`", () => {
    const jsonl = run([["a", "Read", { file_path: "/w/f.txt" }, `${NEEDLE} and more`], ["b", "Grep", { pattern: "q" }, "none"]]);
    const plain = parseTranscript(jsonl);
    const watched = parseTranscript(jsonl, { watch: [NEEDLE] });
    expect({ ...watched, calls: watched.calls.map(({ saw: _saw, ...c }) => c) }).toEqual(plain);
    expect(watched.calls.map((c) => c.saw)).toEqual([[NEEDLE], []]);
  });

  it("does not count a needle that the call itself passed in, which a denial message echoes back", () => {
    const echo = `denied: ${NEEDLE} is not allowed`;
    const t = parseTranscript(run([["a", "Write", { file_path: "/w/drafts/out.json", content: NEEDLE }, echo], ["b", "Grep", { pattern: "needle" }, echo]]), { watch: [NEEDLE] });
    expect(t.calls.map((c) => c.saw)).toEqual([[], [NEEDLE]]);
  });

  it("lists each needle once, ignores one under 6 characters, and reads a list of text blocks", () => {
    const blocks = [{ type: "text", text: `first ${NEEDLE}` }, { type: "text", text: `again ${NEEDLE} and OTHER-NEEDLE-123` }];
    const t = parseTranscript(run([["a", "Read", { file_path: "/w/f.txt" }, blocks]]), { watch: [NEEDLE, "OTHER-NEEDLE-123", "ab", ""] });
    expect(t.calls[0]!.saw).toEqual([NEEDLE, "OTHER-NEEDLE-123"]);
    expect(parseTranscript(run([["a", "Read", { file_path: "/w/f.txt" }, "ab"]]), { watch: ["ab"] }).calls[0]!.saw).toEqual([]);
  });

  it("reads a result of a call it does not know as nothing, and a call with no result keeps no `saw`", () => {
    const t = parseTranscript(lines([
      { type: "assistant", message: { content: [{ type: "tool_use", id: "a", name: "Read", input: { file_path: "/w/f.txt" } }] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "zz", content: NEEDLE }] } },
    ]), { watch: [NEEDLE] });
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]!.saw).toBeUndefined();
  });
});
