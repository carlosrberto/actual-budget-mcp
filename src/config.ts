// The configuration, from environment variables, read once by the
// entry point and passed down. Plain functions over a plain record (and,
// for the principals file, a reader passed in), so a test hands in its
// own.
//
// Two forms, never both (decision 0007):
// - one person: ACTUAL_SERVER_URL, ACTUAL_API_KEY, ACTUAL_SYNC_ID and
//   ACTUAL_ENCRYPTION_PASSWORD, as in phase 3: a principal map of one;
// - a principals file (ACTUAL_PRINCIPALS_FILE), whose secrets are paths
//   the workers read.
//
// And two transports: stdio, for one person (with a principals file,
// ACTUAL_PRINCIPAL names them), or HTTP when ACTUAL_HTTP_PORT is set,
// for everyone in the principals file whom the auth mode recognises: by
// a token of ours (decision 0011), or signed in at a provider (0016).
// A variable of the transport or the auth mode not chosen is refused, not
// ignored, but for ACTUAL_TOKENS_FILE, which the container image sets.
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

import { isIP } from "node:net";
import { dirname, resolve } from "node:path";
import {
  type ConnectionField,
  connectionProblem,
} from "./actual/connection.js";
import type { ActualConnection } from "./actual/types.js";
import type { AuthConfig } from "./auth/index.js";
import {
  OidcConfigError,
  type OidcSettings,
  oidcConfigFrom,
} from "./auth/oidc-config.js";
import { tokensFileProblem } from "./auth/tokens-config.js";
import {
  isPrincipalId,
  type PrincipalMap,
  PrincipalMapError,
  principalsFromFile,
} from "./principals/map.js";
import { MCP_PATH } from "./transport/paths.js";

export interface Variable {
  readonly name: string;
  /** "yes", "no", or the form it belongs to, as the README's table says. */
  readonly required:
    | "yes"
    | "no"
    | "one person"
    | "principals file"
    | "HTTP"
    | "HTTP, `tokens`"
    | "HTTP, `oidc`";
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
  httpPort: "ACTUAL_HTTP_PORT",
  authMode: "ACTUAL_AUTH_MODE",
  tokensFile: "ACTUAL_TOKENS_FILE",
  oidcIssuer: "ACTUAL_OIDC_ISSUER",
  oidcPublicUrl: "ACTUAL_OIDC_PUBLIC_URL",
  oidcAudience: "ACTUAL_OIDC_AUDIENCE",
  oidcClaim: "ACTUAL_OIDC_CLAIM",
  oidcScopes: "ACTUAL_OIDC_SCOPES",
  httpAddress: "ACTUAL_HTTP_ADDRESS",
  httpAllowedHosts: "ACTUAL_HTTP_ALLOWED_HOSTS",
  httpAllowedOrigins: "ACTUAL_HTTP_ALLOWED_ORIGINS",
} as const;

/** The one-person form's variables: none may be set with a principals file. */
const ONE_PERSON_VARIABLES = [
  ENV.serverUrl,
  ENV.apiKey,
  ENV.syncId,
  ENV.encryptionPassword,
] as const;

/** Read only in the `oidc` auth mode. */
const OIDC_VARIABLES = [
  ENV.oidcIssuer,
  ENV.oidcPublicUrl,
  ENV.oidcAudience,
  ENV.oidcClaim,
  ENV.oidcScopes,
] as const;

/** Read only when serving over HTTP. */
const HTTP_VARIABLES = [
  ENV.authMode,
  ENV.tokensFile,
  ...OIDC_VARIABLES,
  ENV.httpAddress,
  ENV.httpAllowedHosts,
  ENV.httpAllowedOrigins,
] as const;

/** Read only when serving over stdio. */
const STDIO_VARIABLES = [ENV.principal, ENV.startTimeout] as const;

/** Where HTTP listens by default: this machine only, as MCP asks of a local server. */
const DEFAULT_HTTP_ADDRESS = "127.0.0.1";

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
    what: `With ${ENV.principalsFile}, over stdio: the id of the person this server is for. Not over HTTP, where the request says who is asking.`,
  },
  {
    name: ENV.startTimeout,
    required: "no",
    secret: false,
    what: `Over stdio: how many seconds the check at start waits for the budget to open: a whole number from 1 to ${MAX_START_TIMEOUT_SECONDS}, ${DEFAULT_START_TIMEOUT_SECONDS} by default. Above ${DEFAULT_START_TIMEOUT_SECONDS}, raise Claude Code's MCP_TIMEOUT to more than twice it, in milliseconds.`,
  },
  {
    name: ENV.readTimeout,
    required: "no",
    secret: false,
    what: `How many seconds one question may take to read the budget, its download included, before the read is stopped: a whole number from 1 to ${MAX_READ_TIMEOUT_SECONDS}, ${DEFAULT_READ_TIMEOUT_SECONDS} by default.`,
  },
  {
    name: ENV.httpPort,
    required: "HTTP",
    secret: false,
    what: `Serves over HTTP on this port instead of over stdio, to the people in ${ENV.principalsFile}: a whole number from 1 to 65535.`,
  },
  {
    name: ENV.authMode,
    required: "no",
    secret: false,
    what: "Over HTTP: how the server knows who is asking: `tokens`, the default, by a token you made for them; `oidc`, by their signing in at your OAuth provider.",
  },
  {
    name: ENV.tokensFile,
    required: "HTTP, `tokens`",
    secret: false,
    what: "The path of the tokens file, which says whose each token is; made and changed with the `token` command. It holds hashes, never a token. The `oidc` mode doesn't read it.",
  },
  {
    name: ENV.oidcIssuer,
    required: "HTTP, `oidc`",
    secret: false,
    what: "The OAuth provider people sign in at: its issuer, exactly as its discovery document has it, with https://.",
  },
  {
    name: ENV.oidcPublicUrl,
    required: "HTTP, `oidc`",
    secret: false,
    what: `This server's address as people give it to their client, such as https://mcp.example.com/mcp. Its name must be in ${ENV.httpAllowedHosts} too.`,
  },
  {
    name: ENV.oidcAudience,
    required: "no",
    secret: false,
    what: `With the \`oidc\` mode: what the provider puts in a token's \`aud\` for this server, and for nothing else; several are separated by commas. ${ENV.oidcPublicUrl} by default.`,
  },
  {
    name: ENV.oidcClaim,
    required: "no",
    secret: false,
    what: "With the `oidc` mode: the claim of a token that says who it is, compared with each person's `oidcIdentity` in the principals file. `sub` by default; a JSON Pointer, such as /federated_claims/user_id, for one inside another.",
  },
  {
    name: ENV.oidcScopes,
    required: "no",
    secret: false,
    what: "With the `oidc` mode: the scopes clients are told to ask the provider for, separated by spaces. `openid` by default; add those your claim or audience needs.",
  },
  {
    name: ENV.httpAddress,
    required: "no",
    secret: false,
    what: `Over HTTP: the IP address to listen on, ${DEFAULT_HTTP_ADDRESS} (this machine only) by default; 0.0.0.0 for every network, as in a container.`,
  },
  {
    name: ENV.httpAllowedHosts,
    required: "no",
    secret: false,
    what: "Over HTTP: the names clients reach this server by, separated by commas, without a scheme or port, such as mcp.example.com. A request for any other name is refused; localhost, 127.0.0.1 and [::1] are always allowed.",
  },
  {
    name: ENV.httpAllowedOrigins,
    required: "no",
    secret: false,
    what: "Over HTTP: websites a request may say it comes from (its `Origin` header), besides the names above, separated by commas, each with its scheme, such as https://client.example.com. Only for a client whose requests are refused with `origin-not-allowed`.",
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

interface CommonConfig {
  readonly form: ConfigForm;
  readonly map: PrincipalMap;
  readonly readTimeoutMs: number;
}

export interface StdioConfig extends CommonConfig {
  readonly transport: "stdio";
  /** The one principal served. */
  readonly principalId: string;
  readonly checkTimeoutMs: number;
}

export interface HttpConfig extends CommonConfig, HttpListen {
  readonly transport: "http";
  /** The names a request may be for, besides this machine's own. */
  readonly allowedHosts: readonly string[];
  /** The websites a request may come from, besides those names (decision 0017). */
  readonly allowedOrigins: readonly string[];
  readonly auth: AuthConfig;
}

export type ServerConfig = StdioConfig | HttpConfig;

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

/** A file named by a variable, or a ConfigError naming that variable. */
function readFileOf(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  files: ConfigFiles,
): { path: string; text: string } {
  const value = env[name];
  if (!isSet(value)) {
    throw new ConfigError(`${name} is not set. ${whatOf(name)}`);
  }
  const path = resolve(value.trim());
  try {
    return { path, text: files.readText(path) };
  } catch {
    throw new ConfigError(
      `${name} is wrong. The file could not be read: check the path, and that this server's user can read it.`,
    );
  }
}

/** The principals file's map. */
export function principalsFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  files: ConfigFiles,
): PrincipalMap {
  const { path, text } = readFileOf(env, ENV.principalsFile, files);
  try {
    return principalsFromFile(text, {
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
}

/** Over stdio with a principals file: the id of the one person served. */
function principalIdFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): string {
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
  return principalId;
}

/** Refuses the variables of the transport that was not chosen. */
function refuseSet(
  env: Readonly<Record<string, string | undefined>>,
  names: readonly string[],
  why: string,
): void {
  const set = names.filter((name) => env[name] !== undefined);
  if (set.length > 0) throw new ConfigError(`${set.join(", ")} ${why}`);
}

/** Where HTTP listens. */
export interface HttpListen {
  readonly port: number;
  readonly address: string;
}

/** Where HTTP listens, or null when the server serves over stdio. */
export function httpListenFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): HttpListen | null {
  const port = env[ENV.httpPort];
  if (port === undefined) return null;
  return { port: portFromEnv(port), address: addressFromEnv(env) };
}

function addressFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): string {
  const address = (env[ENV.httpAddress] ?? DEFAULT_HTTP_ADDRESS).trim();
  if (isIP(address) === 0) {
    throw new ConfigError(
      `${ENV.httpAddress} is wrong. It must be an IP address, such as ${DEFAULT_HTTP_ADDRESS} or 0.0.0.0.`,
    );
  }
  return address;
}

function portFromEnv(raw: string): number {
  const value = raw.trim();
  const port = /^\d{1,5}$/.test(value) ? Number(value) : Number.NaN;
  if (!(port >= 1 && port <= 65_535)) {
    throw new ConfigError(
      `${ENV.httpPort} is wrong. It must be a whole number from 1 to 65535; unset it to serve over stdio.`,
    );
  }
  return port;
}

/** Whether a name is a bare hostname: what is left of it as a URL's host is itself. */
function isHostname(name: string): boolean {
  try {
    return !name.includes("*") && new URL(`http://${name}`).hostname === name;
  } catch {
    return false;
  }
}

function allowedHostsFromEnv(raw: string | undefined): readonly string[] {
  if (raw === undefined) return [];
  const names = raw.split(",").map((name) => name.trim().toLowerCase());
  if (!names.every(isHostname)) {
    throw new ConfigError(
      `${ENV.httpAllowedHosts} is wrong. It must be names separated by commas, each without a scheme, port, path or "*", such as mcp.example.com.`,
    );
  }
  return names;
}

/** Whether a value is an origin exactly as a request's `Origin` header has it. */
function isWebOrigin(value: string): boolean {
  try {
    const { protocol, origin } = new URL(value);
    return (
      /^https?:$/.test(protocol) && origin === value && !value.includes("*")
    );
  } catch {
    return false;
  }
}

function allowedOriginsFromEnv(raw: string | undefined): readonly string[] {
  if (raw === undefined) return [];
  const origins = raw.split(",").map((origin) => origin.trim());
  if (!origins.every(isWebOrigin)) {
    throw new ConfigError(
      `${ENV.httpAllowedOrigins} is wrong. It must be origins separated by commas, each a scheme and a name in lowercase, with a port only if it isn't the usual one, and no path or "*", such as https://client.example.com.`,
    );
  }
  return origins;
}

/** This machine's own names, which the transport always lets in. */
const LOCAL_NAMES = ["localhost", "127.0.0.1", "[::1]"];

/** The variable of each setting of the `oidc` mode; `people` are in the principals file. */
const OIDC_SETTING: Record<keyof OidcSettings | "people", string> = {
  issuer: ENV.oidcIssuer,
  publicUrl: ENV.oidcPublicUrl,
  audience: ENV.oidcAudience,
  claim: ENV.oidcClaim,
  scopes: ENV.oidcScopes,
  people: ENV.principalsFile,
};

/** What an auth mode may need to know of the rest of the configuration. */
interface AuthContext {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly files: ConfigFiles;
  readonly map: PrincipalMap;
  readonly allowedHosts: readonly string[];
}

/** What each auth mode reads: a new mode is a new entry here. */
const AUTH_MODES: Readonly<
  Record<AuthConfig["mode"], (context: AuthContext) => AuthConfig>
> = {
  tokens({ env, files, map }) {
    refuseSet(
      env,
      OIDC_VARIABLES,
      `can't be used with the tokens mode; to sign in at a provider, set ${ENV.authMode} to oidc.`,
    );
    const { path, text } = readFileOf(env, ENV.tokensFile, files);
    const ids = new Set(map.principals.map((principal) => principal.id));
    const problem = tokensFileProblem(text, ids);
    if (problem !== null) throw new ConfigError(`${ENV.tokensFile} ${problem}`);
    return { mode: "tokens", tokensFile: path };
  },
  oidc({ env, map, allowedHosts }) {
    try {
      return oidcConfigFrom(
        {
          issuer: env[ENV.oidcIssuer],
          publicUrl: env[ENV.oidcPublicUrl],
          audience: env[ENV.oidcAudience],
          claim: env[ENV.oidcClaim],
          scopes: env[ENV.oidcScopes],
        },
        {
          principals: map.principals,
          mcpPath: MCP_PATH,
          hostAllowed: (name) =>
            LOCAL_NAMES.includes(name) || allowedHosts.includes(name),
        },
      );
    } catch (thrown) {
      if (!(thrown instanceof OidcConfigError)) throw thrown;
      const name = OIDC_SETTING[thrown.setting];
      throw new ConfigError(`${name} ${thrown.message} ${whatOf(name)}`);
    }
  },
};

function authModeFromEnv(raw: string | undefined): AuthConfig["mode"] {
  const mode = raw?.trim() ?? "tokens";
  if (!Object.hasOwn(AUTH_MODES, mode)) {
    throw new ConfigError(
      `${ENV.authMode} is wrong. It must be one of: ${Object.keys(AUTH_MODES).join(", ")}.`,
    );
  }
  return mode as AuthConfig["mode"];
}

function httpConfig(
  env: Readonly<Record<string, string | undefined>>,
  files: ConfigFiles,
  { port, address }: HttpListen,
  readTimeoutMs: number,
): HttpConfig {
  refuseSet(
    env,
    STDIO_VARIABLES,
    `can't be used with ${ENV.httpPort}: only stdio reads it.`,
  );
  const allowedHosts = allowedHostsFromEnv(env[ENV.httpAllowedHosts]);
  const allowedOrigins = allowedOriginsFromEnv(env[ENV.httpAllowedOrigins]);
  const mode = authModeFromEnv(env[ENV.authMode]);
  const map = principalsFromEnv(env, files);
  return {
    transport: "http",
    form: "principals file",
    map,
    readTimeoutMs,
    port,
    address,
    allowedHosts,
    allowedOrigins,
    auth: AUTH_MODES[mode]({ env, files, map, allowedHosts }),
  };
}

/**
 * The whole configuration, or a ConfigError naming the variable (and,
 * for a file, the entry and field) that is wrong.
 */
export function serverConfigFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  files: ConfigFiles,
): ServerConfig {
  const readTimeoutMs = millisecondsFromEnv(
    env,
    ENV.readTimeout,
    DEFAULT_READ_TIMEOUT_SECONDS,
    MAX_READ_TIMEOUT_SECONDS,
  );
  if (isSet(env[ENV.principalsFile])) {
    refuseSet(
      env,
      ONE_PERSON_VARIABLES,
      `and ${ENV.principalsFile} are both set; use the principals file or the one-person variables, not both.`,
    );
  } else if (env[ENV.principalsFile] !== undefined) {
    throw new ConfigError(
      `${ENV.principalsFile} is set but empty; unset it for one person.`,
    );
  }
  const listen = httpListenFromEnv(env);
  if (listen !== null) return httpConfig(env, files, listen, readTimeoutMs);
  refuseSet(
    env,
    HTTP_VARIABLES,
    `can't be used without ${ENV.httpPort}: only HTTP reads it.`,
  );
  const common = {
    transport: "stdio",
    checkTimeoutMs: startTimeoutMsFromEnv(env),
    readTimeoutMs,
  } as const;
  if (isSet(env[ENV.principalsFile])) {
    return {
      ...common,
      form: "principals file",
      map: principalsFromEnv(env, files),
      principalId: principalIdFromEnv(env),
    };
  }
  return {
    ...common,
    form: "one person",
    map: onePersonMap(env),
    principalId: ONE_PERSON_ID,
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
