// Starts a worker with `child_process.fork` and gives the source over it
// a narrow handle: send, listen, kill, and whether the channel keeps the
// main process alive. The only code here that touches child_process.
//
// Read in Node 22 and 24's child_process docs, and checked on 24.14:
// `fork` opens an IPC channel; `subprocess.unref()` lets the parent
// exit without waiting for the child, and `subprocess.channel.unref()`
// lets it exit with the channel open, after which the child gets
// `disconnect`; `exit` is emitted once the child is reaped.

import { fork } from "node:child_process";
import type { ToWorker } from "./protocol.js";

export interface WorkerHandle {
  /** The process id, once started: for tests and tools that inspect processes. */
  readonly pid: number | undefined;
  /**
   * False when the message could not be handed to the channel: the
   * channel is closed, or sending threw. A backlog is not a failure.
   */
  send(message: ToWorker): boolean;
  onMessage(listener: (message: unknown) => void): void;
  /** Called once, when the process is gone (or never started). */
  onExit(listener: () => void): void;
  kill(signal: NodeJS.Signals): void;
  /** Whether the channel keeps the main process running: only while a request waits. */
  hold(held: boolean): void;
  /**
   * Called with how many lines the worker wrote on stderr, for each
   * chunk. Never with the text: it is the library's free text (it can
   * name a path or a budget), so the main process logs only that it
   * came.
   */
  onOutput(listener: (lines: number) => void): void;
}

/**
 * The worker's environment: the main process's, minus every `ACTUAL_`
 * variable. main.ts has removed them already (`forgetEnv`); this keeps
 * it so whoever calls it.
 */
export function workerEnv(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && !name.startsWith("ACTUAL_")) clean[name] = value;
  }
  return clean;
}

export function forkWorker(
  entry: string | URL,
  env: Readonly<Record<string, string | undefined>>,
): WorkerHandle {
  const child = fork(entry, [], {
    env: workerEnv(env),
    // stdout is ignored (the main process's is the MCP channel). stderr
    // is piped here and its text dropped: Actual's library writes its
    // warnings and errors there as free text, and the log takes typed
    // fields only. Piped, it also leaves the main process's stderr to
    // the main process: a client waiting for it to close doesn't wait
    // for a worker.
    stdio: ["ignore", "ignore", "pipe", "ipc"],
    serialization: "json",
  });
  child.unref();
  const outputListeners: ((lines: number) => void)[] = [];
  // Always drained, or a full pipe would block the worker.
  child.stderr?.on("data", (chunk: Buffer) => {
    let lines = 0;
    for (const byte of chunk) if (byte === 0x0a) lines += 1;
    for (const listener of outputListeners) listener(Math.max(lines, 1));
  });
  (child.stderr as { unref?: () => void } | null)?.unref?.();
  const exitListeners: (() => void)[] = [];
  let gone = false;
  const markGone = () => {
    if (gone) return;
    gone = true;
    for (const listener of exitListeners) listener();
  };
  child.on("exit", markGone);
  // A failed spawn or a failed send: the process is unusable.
  child.on("error", () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
    }
    if (child.pid === undefined) markGone();
  });
  return {
    pid: child.pid,
    send(message) {
      if (gone || !child.connected) return false;
      try {
        // `send` also returns false when the channel's backlog is high,
        // with the message still queued (Node's child_process docs): not
        // lost, so not reported as lost. A failure to deliver comes as
        // an `error` or a closed channel, which end the worker.
        child.send(message, undefined, undefined, () => undefined);
        return true;
      } catch {
        return false;
      }
    },
    onMessage(listener) {
      child.on("message", listener);
    },
    onExit(listener) {
      if (gone) listener();
      else exitListeners.push(listener);
    },
    kill(signal) {
      if (!gone) child.kill(signal);
    },
    onOutput(listener) {
      outputListeners.push(listener);
    },
    hold(held) {
      const channel = child.channel as
        | { ref?: () => void; unref?: () => void }
        | null
        | undefined;
      if (held) channel?.ref?.();
      else channel?.unref?.();
    },
  };
}
