// The server's log: one JSON object per line, on stderr, since over
// stdio stdout is the MCP channel. An entry takes only the fields
// below, so tool arguments, tokens and Actual credentials have nowhere
// to go: a log names the person, the tool and the outcome, never what
// was asked or answered.

/**
 * What happened. A union, so a new kind of entry is a change here:
 * - `start`, `stop`: the server's life (`start` also warns about the
 *   configuration, and says why the startup check failed);
 * - `crash`: an unexpected error;
 * - `sweep`: stale budget copies removed, at start or after a worker's
 *   end, or one that could not be (`failed`, with the system's code);
 * - `write`: a change to a budget, confirmed by Actual (`ok`) or not
 *   known to be saved (`failed`), and the ids of what it touched;
 * - `tool`: one tool call; `sdk`: an MCP SDK warning;
 * - `transport`: the transport failed, or the SDK's HTTP handler
 *   refused or failed a request;
 * - `connect`: an app was connected, renewed or disconnected (`ok`), or was
 *   refused, or could not be answered now (`failed`): `code` says which;
 * - `enroll`: someone signed in to the page or changed something there, or
 *   an enrolled person's row didn't open;
 * - `request`: an HTTP request refused before any tool: `code` says why;
 * - `log`: lines this log had to drop, and how many;
 * - `worker`: a person's worker process started or ended.
 */
export type LogEvent =
  | "start"
  | "stop"
  | "crash"
  | "sweep"
  | "tool"
  | "write"
  | "sdk"
  | "connect"
  | "enroll"
  | "transport"
  | "request"
  | "log"
  | "worker";

export interface LogEntry {
  readonly level: "info" | "warn" | "error";
  readonly event: LogEvent;
  /** The principal's id, from the principal map: a name, never a credential. */
  readonly principal?: string;
  /**
   * Which of the person's budgets: a short hash of its Sync ID
   * (src/principals/budget-names.ts), never what the person calls it.
   */
  readonly budget?: string;
  /** The id of the admin who changed something for that person. */
  readonly by?: string;
  readonly tool?: string;
  readonly outcome?: "ok" | "failed";
  /**
   * A failure's short code: as the client sees it, the startup check's, or
   * the system's (`EACCES`) for a copy that a `sweep` could not remove.
   */
  readonly code?: string;
  readonly durationMs?: number;
  /**
   * The ids of what a `write` touched, as Actual made them or as made
   * from the request's key: a UUID each, or the hash of one that isn't,
   * never text someone chose. In a `failed` one the row may not exist:
   * what isn't a UUID there is only `not-a-uuid`. At a `start`, the ids
   * of enrolled people.
   */
  readonly ids?: readonly string[];
  /**
   * What a `write` replaced or removed that has an id, as in `ids`: the
   * account, payee, category and schedule the transaction had. What has none (an
   * amount, a day, notes) is only in the answer.
   */
  readonly before?: {
    readonly account?: string;
    readonly payee?: string;
    readonly category?: string;
    readonly schedule?: string;
  };
  /**
   * On a `write` that added something, when no schedule could be looked
   * for: why (`ScheduleNotChecked` in src/actual/types.ts).
   */
  readonly scheduleNotChecked?: "may-make-payee" | "split" | "failed";
  /**
   * On a `write` that the person's rules were to fill in, when nothing was
   * taken from them: why (`RulesNotUsed` in src/actual/types.ts).
   */
  readonly rulesNotUsed?:
    | "may-make-payee"
    | "failed"
    | "split"
    | "delete"
    | "transfer";
  /** How many, for an event about several things (`sweep`). */
  readonly count?: number;
  /**
   * Fixed text chosen by this server's code, or an MCP SDK warning
   * about its own setup; never input, output or Actual's words. The one
   * exception is the name (never the value) of an environment variable
   * the server doesn't read: a name is what the person must fix, and
   * holds no secret.
   */
  readonly message?: string;
}

export interface Log {
  write(entry: LogEntry): void;
}

/** Where a log's lines go: `syncStderr` in production (stderr.ts). */
export interface LineSink {
  write(text: string): unknown;
}

/** One entry as its line, newline included. */
export function lineOf(entry: LogEntry, now: Date = new Date()): string {
  return `${JSON.stringify({ time: now.toISOString(), ...entry })}\n`;
}

/** A log as JSON lines on a sink (stderr, written synchronously, in production). */
export function streamLog(
  stream: LineSink,
  now: () => Date = () => new Date(),
): Log {
  return {
    write(entry) {
      stream.write(lineOf(entry, now()));
    },
  };
}

/** A log that keeps nothing, for tests that don't look at it. */
export const silentLog: Log = { write: () => undefined };

/** A log whose every entry names `principal`. */
export function withPrincipal(log: Log, principal: string): Log {
  return { write: (entry) => log.write({ ...entry, principal }) };
}

/** A log whose every entry is about one budget, by its id. */
export function withBudget(log: Log, budget: string): Log {
  return { write: (entry) => log.write({ ...entry, budget }) };
}
