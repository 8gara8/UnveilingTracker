import { spawn } from "node:child_process";
import fs from "node:fs";
import { StringDecoder } from "node:string_decoder";

// Child processes with a hard timeout. Each child gets its own process group, so a timeout kills
// everything it started, and its output can stream straight to a file. The onLine hook serves the agent
// harness's sandbox guard (SPEC §8.12, §9.4), and a per-call stdout limit cuts and flags output past it
// (`stdoutCut`), so a caller that parses it can refuse it. Output is kept as bytes and decoded once, so a
// character split across two reads stays whole. Every live child is also remembered, and killChildren() (run at the process's exit, however
// it ends) kills each one's group, so a stopped or timed-out morning leaves no agent or git process behind (SPEC §8.2, "A run that is
// stopped"). Cyber's scripts/lib/run.ts at the fork commit, adapted: the live-child set and the exit hook are new (docs/PROVENANCE.md).

export interface RunResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  /** True when onLine asked for the child to be stopped. */
  stopped: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  /** True when stdout ran past `maxStdoutBytes`: `stdout` then holds only its first `maxStdoutBytes` bytes. */
  stdoutCut: boolean;
}

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  timeoutMs: number;
  /** Append stdout here instead of keeping it in memory. */
  stdoutFile?: string;
  stderrFile?: string;
  /** Grace period between SIGTERM and SIGKILL. */
  killGraceMs?: number;
  /** Called with each complete stdout line. Returning "stop" kills the child at once. */
  onLine?: (line: string) => void | "stop";
  /** Bytes of stdout kept in memory (default KEEP_BYTES); past it the rest is dropped and `stdoutCut` set. */
  maxStdoutBytes?: number;
}

/** Bytes of stdout and stderr kept in memory unless a call asks for more. */
export const KEEP_BYTES = 1_000_000;

/** How long after its first SIGTERM to a child's group `run()` sends a second (§8.2 "A run that is stopped"). */
export const TERM_RETRY_MS = 200;

/** The process-group ids of the children that are still running: each is its own group leader (`detached`). */
const live = new Set<number>();

/**
 * Kills the process group of every child that is still running, SIGKILL, and forgets them; never throws. Synchronous, so it runs inside an
 * `exit` handler. A caller that is ending the process (the watchdog, a signal handler) calls it before it releases the run's lock.
 */
export function killChildren(): void {
  for (const pid of live) {
    try { process.kill(-pid, "SIGKILL"); } catch { /* already gone */ }
  }
  live.clear();
}

/** How many children are running now (tests). */
export const liveChildCount = (): number => live.size;

// Once, at module load: any way the process ends (a normal exit, process.exit, the watchdog's) kills what it started.
process.on("exit", killChildren);

/** Keeps the first `max` bytes of a stream, as chunks, and whether more came. */
function keeper(max: number) {
  const chunks: Buffer[] = [];
  let size = 0;
  let cut = false;
  return {
    add(d: Buffer) {
      if (size >= max) {
        if (d.length) cut = true;
        return;
      }
      const room = max - size;
      if (d.length > room) cut = true;
      const part = d.length > room ? d.subarray(0, room) : d;
      chunks.push(part);
      size += part.length;
    },
    text: () => Buffer.concat(chunks).toString("utf8"),
    get cut() {
      return cut;
    },
  };
}

export function run(cmd: string, args: string[], opts: RunOptions): Promise<RunResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env as NodeJS.ProcessEnv | undefined, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    if (child.pid) live.add(child.pid);
    const out = opts.stdoutFile ? fs.createWriteStream(opts.stdoutFile, { flags: "a" }) : null;
    const err = opts.stderrFile ? fs.createWriteStream(opts.stderrFile, { flags: "a" }) : null;
    const stdout = keeper(opts.maxStdoutBytes ?? KEEP_BYTES);
    const stderr = keeper(KEEP_BYTES);
    let spawnError = "";
    const lineDecoder = new StringDecoder("utf8");
    let partial = "";
    let timedOut = false;
    let stopped = false;
    const kill = (signal: NodeJS.Signals) => {
      try { if (child.pid) process.kill(-child.pid, signal); } catch { /* already gone */ }
    };
    let termAgain: NodeJS.Timeout | undefined;
    // SIGTERM to the group, once more after TERM_RETRY_MS, and SIGKILL after the grace. A child that forks at the instant the group is signalled can
    // miss the first one (seen on macOS: the shell died, its fresh `sleep` lived on holding the pipes until the SIGKILL), so the second reaches it.
    const terminate = () => {
      kill("SIGTERM");
      termAgain = setTimeout(() => kill("SIGTERM"), TERM_RETRY_MS);
      termAgain.unref();
      setTimeout(() => kill("SIGKILL"), opts.killGraceMs ?? 10_000).unref();
    };
    const stop = () => {
      if (stopped) return;
      stopped = true;
      terminate();
    };
    child.stdout.on("data", (d: Buffer) => {
      out?.write(d);
      if (!out) stdout.add(d);
      if (opts.onLine && !stopped) {
        const lines = (partial + lineDecoder.write(d)).split("\n");
        partial = lines.pop() ?? "";
        for (const line of lines) if (opts.onLine(line) === "stop") { stop(); break; }
      }
    });
    child.stderr.on("data", (d: Buffer) => {
      err?.write(d);
      stderr.add(d);
    });
    const timer = setTimeout(() => {
      timedOut = true;
      terminate();
    }, opts.timeoutMs);
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      clearTimeout(timer);
      clearTimeout(termAgain);
      if (child.pid) live.delete(child.pid);
      partial += lineDecoder.end();
      if (opts.onLine && partial && !stopped) opts.onLine(partial);
      // Resolve once the output files are flushed, so callers can read them straight away.
      const streams = [out, err].filter((s) => s !== null);
      let open = streams.length;
      const done = () => resolve({
        code, signal, timedOut, stopped, durationMs: Date.now() - started, stdout: stdout.text(), stderr: stderr.text() + spawnError,
        stdoutCut: stdout.cut,
      });
      if (!open) done();
      for (const s of streams) s.end(() => { if (--open === 0) done(); });
    };
    child.on("error", (e) => {
      spawnError += String(e);
      finish(127, null);
    });
    child.on("close", finish);
  });
}
