// The server's log: one JSON object per line, on stderr, since over
// stdio stdout is the MCP channel. An entry takes only the fields
// below, so tool arguments, tokens and Actual credentials have nowhere
// to go: a log names the tool and the outcome (and, from phase 4, the
// person), never what was asked or answered.

import type { Writable } from "node:stream";

/**
 * What happened. A union, so a new kind of entry is a change here:
 * - `start`, `stop`: the server's life (`start` also warns about the
 *   configuration, and says why the startup check failed);
 * - `crash`: an unexpected error;
 * - `sweep`: stale budget copies removed at start;
 * - `tool`: one tool call; `sdk`: an MCP SDK warning;
 * - `transport`: the stdio transport failed.
 */
export type LogEvent =
  "start" | "stop" | "crash" | "sweep" | "tool" | "sdk" | "transport";

export interface LogEntry {
  readonly level: "info" | "warn" | "error";
  readonly event: LogEvent;
  readonly tool?: string;
  readonly outcome?: "ok" | "failed";
  /** A failure's short code: as the client sees it, or the startup check's. */
  readonly code?: string;
  readonly durationMs?: number;
  /** How many, for an event about several things (`sweep`). */
  readonly count?: number;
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
