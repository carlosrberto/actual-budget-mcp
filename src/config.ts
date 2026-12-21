// The configuration, from environment variables, read once by the
// entry point and passed down. Plain functions over a plain record (and,
// for the principals file, a reader passed in), so a test hands in its
// own.
//
// Two forms, never both (decision 0007):
// - one person: ACTUAL_SERVER_URL, ACTUAL_API_KEY, ACTUAL_SYNC_ID and
//   ACTUAL_ENCRYPTION_PASSWORD, as in phase 3: a principal map of one;
// - a principals file (ACTUAL_PRINCIPALS_FILE), whose secrets are paths
//   the workers read, with ACTUAL_PRINCIPAL naming who is served over
//   stdio.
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

import { dirname, resolve } from "node:path";
import {
  type ConnectionField,
  connectionProblem,
} from "./actual/connection.js";
import type { ActualConnection } from "./actual/types.js";
import {
  isPrincipalId,
  type PrincipalMap,
  PrincipalMapError,
  principalsFromFile,
} from "./principals/map.js";

export interface Variable {
  readonly name: string;
  /** "yes", "no", or the form it belongs to, as the README's table says. */
  readonly required: "yes" | "no" | "one person" | "principals file";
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
/** One read, opening the budget included; a download of a large budget fits. */
export const DEFAULT_READ_TIMEOUT_SECONDS = 60;
const MAX_READ_TIMEOUT_SECONDS = 600;
/** How long a worker with nothing to read lives on. */
export const DEFAULT_IDLE_SECONDS = 300;
const MAX_IDLE_SECONDS = 86_400;

/** The one principal's id in the one-person form, as the log names it. */
export const ONE_PERSON_ID = "default";

export const ENV = {
  serverUrl: "ACTUAL_SERVER_URL",
  apiKey: "ACTUAL_API_KEY",
  syncId: "ACTUAL_SYNC_ID",
  encryptionPassword: "ACTUAL_ENCRYPTION_PASSWORD",
  principalsFile: "ACTUAL_PRINCIPALS_FILE",
  principal: "ACTUAL_PRINCIPAL",
  startTimeout: "ACTUAL_START_TIMEOUT_SECONDS",
  readTimeout: "ACTUAL_READ_TIMEOUT_SECONDS",
  idle: "ACTUAL_WORKER_IDLE_SECONDS",
} as const;

/** The one-person form's variables: none may be set with a principals file. */
const ONE_PERSON_VARIABLES = [
  ENV.serverUrl,
  ENV.apiKey,
  ENV.syncId,
  ENV.encryptionPassword,
] as const;

export const VARIABLES: readonly Variable[] = [
  {
    name: ENV.serverUrl,
    required: "one person",
    secret: false,
    what: "The Actual server's URL, as you open it in a browser, with http:// or https://.",
  },
  {
    name: ENV.apiKey,
    required: "one person",
    secret: true,
    what: "Your Actual API key, made while signed in as you (Settings, General, Security, API keys).",
  },
  {
    name: ENV.syncId,
    required: "one person",
    secret: false,
    what: "The budget's Sync ID (Settings, Advanced, in Actual), not its Budget ID.",
  },
  {
    name: ENV.encryptionPassword,
    required: "no",
    secret: true,
    what: "Only for a budget with end-to-end encryption: its encryption password. Leave it out otherwise; set but empty is refused.",
  },
  {
    name: ENV.principalsFile,
    required: "principals file",
    secret: false,
    what: 'Instead of the four above: the path of a principals file, which lists several people and where each one\'s secrets are (see "Several people"). Not with any of the four.',
  },
  {
    name: ENV.principal,
    required: "principals file",
    secret: false,
    what: `With ${ENV.principalsFile}: the id of the person this server is for.`,
  },
  {
    name: ENV.startTimeout,
    required: "no",
    secret: false,
    what: `How many seconds the check at start waits for the budget to open: a whole number from 1 to ${MAX_START_TIMEOUT_SECONDS}, ${DEFAULT_START_TIMEOUT_SECONDS} by default. Above ${DEFAULT_START_TIMEOUT_SECONDS}, raise Claude Code's MCP_TIMEOUT to more than twice it, in milliseconds.`,
  },
  {
    name: ENV.readTimeout,
    required: "no",
    secret: false,
    what: `How many seconds one question may take to read the budget, its download included, before the read is stopped: a whole number from 1 to ${MAX_READ_TIMEOUT_SECONDS}, ${DEFAULT_READ_TIMEOUT_SECONDS} by default.`,
  },
  {
    name: ENV.idle,
    required: "no",
    secret: false,
    what: `How many seconds the process that reads a person's budget stays up with nothing to read, before it stops (the next question starts it again): a whole number from 1 to ${MAX_IDLE_SECONDS}, ${DEFAULT_IDLE_SECONDS} by default.`,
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

/** A whole number of seconds from 1 to `max`, in milliseconds; refuses a malformed value. */
function millisecondsFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  fallbackSeconds: number,
  maxSeconds: number,
): number {
  const raw = env[name];
  if (raw === undefined) return fallbackSeconds * 1000;
  const value = raw.trim();
  const seconds = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!(seconds >= 1 && seconds <= maxSeconds)) {
    throw new ConfigError(
      `${name} is wrong. It must be a whole number of seconds from 1 to ${maxSeconds}; unset it for ${fallbackSeconds}.`,
    );
  }
  return seconds * 1000;
}

/** The startup check's limit, in milliseconds; refuses a malformed value. */
export function startTimeoutMsFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): number {
  return millisecondsFromEnv(
    env,
    ENV.startTimeout,
    DEFAULT_START_TIMEOUT_SECONDS,
    MAX_START_TIMEOUT_SECONDS,
  );
}

/** Which form the configuration takes (decision 0007). */
export type ConfigForm = "one person" | "principals file";

export interface ServerConfig {
  readonly form: ConfigForm;
  readonly map: PrincipalMap;
  /** The principal this server serves over stdio. */
  readonly principalId: string;
  readonly checkTimeoutMs: number;
  readonly readTimeoutMs: number;
  readonly idleMs: number;
}

/** How the principals file is read: passed in, so a test hands in its own. */
export interface ConfigFiles {
  readText(path: string): string;
  /** Whether a path is a regular file; never reads it. */
  isFile(path: string): boolean;
}

function isSet(value: string | undefined): value is string {
  return value !== undefined && value.trim() !== "";
}

/** The one-person form: phase 3's variables, as a map of one. */
function onePersonMap(
  env: Readonly<Record<string, string | undefined>>,
): PrincipalMap {
  if (env[ENV.principal] !== undefined) {
    throw new ConfigError(
      `${ENV.principal} is set without ${ENV.principalsFile}; set both, or neither for one person.`,
    );
  }
  const connection = connectionFromEnv(env);
  return {
    principals: [
      {
        id: ONE_PERSON_ID,
        serverUrl: connection.serverUrl,
        syncId: connection.syncId,
        // Held by the main process, which got them from its environment
        // anyway, and sent to the one worker (decision 0007).
        apiKey: { value: connection.credential.key },
        ...(connection.encryptionPassword === undefined
          ? {}
          : { encryptionPassword: { value: connection.encryptionPassword } }),
      },
    ],
  };
}

/** The principals file form: the map from the file, and who is served. */
function principalsFileMap(
  env: Readonly<Record<string, string | undefined>>,
  files: ConfigFiles,
): { map: PrincipalMap; principalId: string } {
  const both = ONE_PERSON_VARIABLES.filter((name) => env[name] !== undefined);
  if (both.length > 0) {
    throw new ConfigError(
      `${ENV.principalsFile} and ${both.join(", ")} are both set; use the principals file or the one-person variables, not both.`,
    );
  }
  const path = resolve((env[ENV.principalsFile] ?? "").trim());
  let text: string;
  try {
    text = files.readText(path);
  } catch {
    throw new ConfigError(
      `${ENV.principalsFile} is wrong. The file could not be read: check the path, and that this server's user can read it.`,
    );
  }
  let map: PrincipalMap;
  try {
    map = principalsFromFile(text, {
      baseDir: dirname(path),
      isFile: files.isFile,
    });
  } catch (thrown) {
    if (thrown instanceof PrincipalMapError) {
      throw new ConfigError(
        `${ENV.principalsFile} is wrong. ${thrown.message}`,
      );
    }
    throw thrown;
  }
  const principalId = (env[ENV.principal] ?? "").trim();
  if (principalId === "") {
    throw new ConfigError(
      `${ENV.principal} is not set. ${whatOf(ENV.principal)}`,
    );
  }
  if (!isPrincipalId(principalId)) {
    throw new ConfigError(
      `${ENV.principal} is wrong. It must be one of the ids in ${ENV.principalsFile}: lowercase letters, digits, ".", "_" and "-".`,
    );
  }
  return { map, principalId };
}

/**
 * The whole configuration, or a ConfigError naming the variable (and,
 * for the principals file, the entry and field) that is wrong.
 */
export function serverConfigFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  files: ConfigFiles,
): ServerConfig {
  const timeouts = {
    checkTimeoutMs: startTimeoutMsFromEnv(env),
    readTimeoutMs: millisecondsFromEnv(
      env,
      ENV.readTimeout,
      DEFAULT_READ_TIMEOUT_SECONDS,
      MAX_READ_TIMEOUT_SECONDS,
    ),
    idleMs: millisecondsFromEnv(
      env,
      ENV.idle,
      DEFAULT_IDLE_SECONDS,
      MAX_IDLE_SECONDS,
    ),
  };
  if (isSet(env[ENV.principalsFile])) {
    return {
      form: "principals file",
      ...principalsFileMap(env, files),
      ...timeouts,
    };
  }
  if (env[ENV.principalsFile] !== undefined) {
    throw new ConfigError(
      `${ENV.principalsFile} is set but empty; unset it for one person.`,
    );
  }
  return {
    form: "one person",
    map: onePersonMap(env),
    principalId: ONE_PERSON_ID,
    ...timeouts,
  };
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
