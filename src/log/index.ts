// The server's log: one JSON object per line, on stderr, since over
// stdio stdout is the MCP channel. An entry takes only the fields
// below, so tool arguments, tokens and Actual credentials have nowhere
// to go: a log names the tool and the outcome (and, from phase 4, the
// person), never what was asked or answered.

import type { Writable } from "node:stream";

export interface LogEntry {
  readonly level: "info" | "warn" | "error";
  /** What happened: `start`, `tool`, `sdk`, `stop`. */
  readonly event: string;
  readonly tool?: string;
  readonly outcome?: "ok" | "failed";
  /** A failure's short code, as the client sees it. */
  readonly code?: string;
  readonly durationMs?: number;
  /**
   * Fixed text chosen by this server's code, or an MCP SDK warning
   * about its own setup; never input, output or Actual's words.
   */
  readonly message?: string;
}

export interface Log {
  write(entry: LogEntry): void;
}

/** A log as JSON lines on a stream (stderr in production). */
export function streamLog(
  stream: Pick<Writable, "write">,
  now: () => Date = () => new Date(),
): Log {
  return {
    write(entry) {
      stream.write(
        `${JSON.stringify({ time: now().toISOString(), ...entry })}\n`,
      );
    },
  };
}

/** A log that keeps nothing, for tests that don't look at it. */
export const silentLog: Log = { write: () => undefined };
