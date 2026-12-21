// The configuration for one person over stdio, from environment
// variables, read once by the entry point and passed down. Plain
// functions over a plain record, so a test hands in its own.
//
// `VARIABLES` is the one list of what is read; the README's table
// follows it, and a test checks that it does.
//
// A missing, empty or malformed variable refuses to start (fail
// closed). A refusal names the variable and says what to do, never its
// value. The shape checks are the adapter's own (actual/connection.ts),
// so configuration and the adapter refuse the same things.
//
// Actual's library reads ACTUAL_SERVER_URL and ACTUAL_DATA_DIR itself
// only when `init` gets no config (@actual-app/api 26.12.0,
// dist/index.js, `init$1`); the adapter always passes one, and these
// variables are removed once read (`forgetEnv`).

import {
  type ConnectionField,
  connectionProblem,
} from "./actual/connection.js";
import type { ActualConnection } from "./actual/types.js";

export interface Variable {
  readonly name: string;
  readonly required: boolean;
  /** Its value is a secret: never logged, echoed or printed. */
  readonly secret: boolean;
  /** What it holds and where to find it, in one sentence. */
  readonly what: string;
}

/**
 * How long the startup check waits for the budget to open, by default.
 * A start that fails is run twice by Claude Code 2.1.353 (it probes the
 * 2026-07-28 protocol, sees the server exit, and starts it again with
 * the 2025 one), both inside its one 30-second wait (`MCP_TIMEOUT`), so
 * two checks must fit in 30 seconds with room to spare: 12 + 12.
 */
export const DEFAULT_START_TIMEOUT_SECONDS = 12;
const MAX_START_TIMEOUT_SECONDS = 600;

export const ENV = {
  serverUrl: "ACTUAL_SERVER_URL",
  apiKey: "ACTUAL_API_KEY",
  syncId: "ACTUAL_SYNC_ID",
  encryptionPassword: "ACTUAL_ENCRYPTION_PASSWORD",
  startTimeout: "ACTUAL_START_TIMEOUT_SECONDS",
} as const;

export const VARIABLES: readonly Variable[] = [
  {
    name: ENV.serverUrl,
    required: true,
    secret: false,
    what: "The Actual server's URL, as you open it in a browser, with http:// or https://.",
  },
  {
    name: ENV.apiKey,
    required: true,
    secret: true,
    what: "Your Actual API key, made while signed in as you (Settings, General, Security, API keys).",
  },
  {
    name: ENV.syncId,
    required: true,
    secret: false,
    what: "The budget's Sync ID (Settings, Advanced, in Actual), not its Budget ID.",
  },
  {
    name: ENV.encryptionPassword,
    required: false,
    secret: true,
    what: "Only for a budget with end-to-end encryption: its encryption password. Leave it out otherwise; set but empty is refused.",
  },
  {
    name: ENV.startTimeout,
    required: false,
    secret: false,
    what: `How many seconds the check at start waits for the budget to open: a whole number from 1 to ${MAX_START_TIMEOUT_SECONDS}, ${DEFAULT_START_TIMEOUT_SECONDS} by default. Above ${DEFAULT_START_TIMEOUT_SECONDS}, raise Claude Code's MCP_TIMEOUT to more than twice it, in milliseconds.`,
  },
];

/** Which variable holds each part of a connection. */
const FIELD_VARIABLE: Record<ConnectionField, string> = {
  serverUrl: ENV.serverUrl,
  credential: ENV.apiKey,
  syncId: ENV.syncId,
};

/**
 * Names other Actual tools use, which this server does not read, and
 * what to set instead. ACTUAL_PASSWORD is the server password: refused
 * by design (decision 0005).
 */
const LOOKALIKES: Readonly<Record<string, string>> = {
  ACTUAL_PASSWORD: `this server never takes the server password; set ${ENV.apiKey} to an API key instead.`,
  ACTUAL_BUDGET_SYNC_ID: `set ${ENV.syncId} instead.`,
  ACTUAL_BUDGET_ID: `set ${ENV.syncId} to the budget's Sync ID instead.`,
  ACTUAL_BUDGET_ENCRYPTION_PASSWORD: `set ${ENV.encryptionPassword} instead.`,
  ACTUAL_ENCRYPTION_KEY: `set ${ENV.encryptionPassword} instead.`,
  ACTUAL_TOKEN: `set ${ENV.apiKey} instead.`,
  ACTUAL_URL: `set ${ENV.serverUrl} instead.`,
};

export class ConfigError extends Error {
  override readonly name = "ConfigError";
}

function whatOf(name: string): string {
  return VARIABLES.find((variable) => variable.name === name)?.what ?? "";
}

export function connectionFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): ActualConnection {
  const required = (name: string): string => {
    const value = env[name];
    if (value === undefined || value.trim() === "") {
      throw new ConfigError(`${name} is not set. ${whatOf(name)}`);
    }
    return value.trim();
  };
  const serverUrl = required(ENV.serverUrl);
  const key = required(ENV.apiKey);
  const syncId = required(ENV.syncId);
  // Optional, but set and empty is a mistake, not "no encryption".
  const encryptionPassword = env[ENV.encryptionPassword];
  // Only checked, never trimmed: spaces may be part of a password.
  if (encryptionPassword !== undefined && encryptionPassword.trim() === "") {
    throw new ConfigError(
      `${ENV.encryptionPassword} is set but empty or blank; unset it for a budget without end-to-end encryption.`,
    );
  }
  const connection: ActualConnection = {
    serverUrl,
    credential: { kind: "api-key", key },
    syncId,
    ...(encryptionPassword === undefined ? {} : { encryptionPassword }),
  };
  const problem = connectionProblem(connection);
  if (problem !== null) {
    throw new ConfigError(
      `${FIELD_VARIABLE[problem.field]} is wrong. ${problem.reason}`,
    );
  }
  return connection;
}

/**
 * A warning for each ACTUAL_ variable set that this server doesn't
 * read: likely a typo, or a name from another Actual tool. Names only,
 * never values. Not a refusal: a person's shell may export these for
 * another tool, and the client passes its environment on.
 */
export function unreadVariables(
  env: Readonly<Record<string, string | undefined>>,
): string[] {
  const read = new Set(VARIABLES.map((variable) => variable.name));
  return Object.keys(env)
    .filter((name) => name.startsWith("ACTUAL_") && !read.has(name))
    .sort()
    .map((name) => {
      const instead = LOOKALIKES[name];
      return instead === undefined
        ? `${name} is set but not read by this server.`
        : `${name} is set but not read by this server: ${instead}`;
    });
}

/** The startup check's limit, in milliseconds; refuses a malformed value. */
export function startTimeoutMsFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): number {
  const raw = env[ENV.startTimeout];
  if (raw === undefined) return DEFAULT_START_TIMEOUT_SECONDS * 1000;
  const value = raw.trim();
  const seconds = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!(seconds >= 1 && seconds <= MAX_START_TIMEOUT_SECONDS)) {
    throw new ConfigError(
      `${ENV.startTimeout} is wrong. It must be a whole number of seconds from 1 to ${MAX_START_TIMEOUT_SECONDS}; unset it for ${DEFAULT_START_TIMEOUT_SECONDS}.`,
    );
  }
  return seconds * 1000;
}

/**
 * Removes every ACTUAL_ variable from an environment once read, so
 * nothing later reads them: the ones read, and the ones warned about,
 * since a mistyped name (ACTUAL_APIKEY) may hold a secret.
 */
export function forgetEnv(env: Record<string, string | undefined>): void {
  for (const name of Object.keys(env)) {
    if (name.startsWith("ACTUAL_")) delete env[name];
  }
}
