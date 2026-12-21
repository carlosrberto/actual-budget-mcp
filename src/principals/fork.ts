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
  /** False when the message could not be handed to the channel. */
  send(message: ToWorker): boolean;
  onMessage(listener: (message: unknown) => void): void;
  /** Called once, when the process is gone (or never started). */
  onExit(listener: () => void): void;
  kill(signal: NodeJS.Signals): void;
  /** Whether the channel keeps the main process running: only while a request waits. */
  hold(held: boolean): void;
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
    // stdout is ignored (the main process's is the MCP channel); stderr
    // is shared, though the worker writes nothing to it.
    stdio: ["ignore", "ignore", "inherit", "ipc"],
    serialization: "json",
  });
  child.unref();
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
        return child.send(message, undefined, undefined, () => undefined);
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
