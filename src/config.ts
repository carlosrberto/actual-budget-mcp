// The configuration, from environment variables, read once by the
// entry point and passed down. Plain functions over a plain record (and,
// for the principals file, a reader passed in), so a test hands in its
// own.
//
// Two forms, never both (decision 0007):
// - one person: ACTUAL_SERVER_URL, ACTUAL_API_KEY, ACTUAL_SYNC_ID,
//   ACTUAL_ENCRYPTION_PASSWORD and ACTUAL_WRITES: a principal map of one;
// - a principals file (ACTUAL_PRINCIPALS_FILE), whose secrets are paths
//   the workers read.
//
// And two transports: stdio, for one person (with a principals file,
// ACTUAL_PRINCIPAL names them), or HTTP when ACTUAL_HTTP_PORT is set,
// for everyone in the principals file whom the auth mode recognises: by
// a token you made (decision 0011), signed in at a provider (0016), or by
// the tokens this server gives the apps they allow (0054).
// A variable of the transport or the auth mode not chosen is refused, not
// ignored, but for one the container image sets (`mayBeLeftSet`).
//
// People may also enroll themselves on a page, which ACTUAL_ENROLL_DATABASE
// turns on (enrollment/config.ts): signed in at a provider, and the principals
// file is then optional; or with a passkey, and there is then neither.
//
// `VARIABLES` is the one list of what is read, each auth mode's own
// included; the table in docs/settings.md follows it, and a test
// checks that it does.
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
import type { ModeVariable } from "./auth/mode.js";
import { AUTH_MODES, type AuthConfig, providerOf } from "./auth/modes.js";
import { OAUTH_ENV } from "./auth/oauth-mode.js";
import {
  type EnrollConfig,
  enrollConfigFrom,
  enrollmentAsked,
  PROVIDER_ONLY,
  type SignInWays,
  signInWaysFrom,
  strayVariables,
} from "./enrollment/config.js";
import { ENROLL_ENV, ENROLL_VARIABLES } from "./enrollment/variables.js";
import {
  isPrincipalId,
  type PrincipalMap,
  PrincipalMapError,
  principalsFromFile,
} from "./principals/map.js";
import { MCP_PATH } from "./transport/paths.js";
import { ConfigError, ENV, type Env } from "./variables.js";

export { ConfigError, ENV } from "./variables.js";

export interface Variable {
  readonly name: string;
  /** "yes", "no", or the form it belongs to, as docs/settings.md says. */
  readonly required:
    | "yes"
    | "no"
    | "one user"
    | "principals file"
    | "HTTP"
    | "the page"
    | `HTTP, \`${string}\``;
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

/** The one-person form's variables: none may be set with a principals file. */
const ONE_PERSON_VARIABLES = [
  ENV.serverUrl,
  ENV.apiKey,
  ENV.syncId,
  ENV.encryptionPassword,
  ENV.writes,
] as const;

/** Read only when serving over HTTP. */
const HTTP_VARIABLES = [
  ENV.authMode,
  ...new Set(
    AUTH_MODES.flatMap(({ variables }) => variables.map(({ name }) => name)),
  ),
  ENV.httpAddress,
  ENV.httpAllowedHosts,
  ENV.httpAllowedOrigins,
  ...ENROLL_VARIABLES.map(({ name }) => name),
];

/** Read only when serving over stdio. */
const STDIO_VARIABLES = [ENV.principal, ENV.startTimeout] as const;

/** Where HTTP listens by default: this machine only, as MCP asks of a local server. */
const DEFAULT_HTTP_ADDRESS = "127.0.0.1";

/** A variable of one auth mode, or of several, as one of the whole list. */
export function variableOf(
  modes: readonly string[],
  variable: ModeVariable,
): Variable {
  const { name, required, secret = false, what } = variable;
  return {
    name,
    required: required ? `HTTP, \`${modes.join("` or `")}\`` : "no",
    secret,
    what,
  };
}

/** Each mode's variables, one that several have once, where it first comes. */
function modeVariables(): readonly Variable[] {
  const all = AUTH_MODES.flatMap(({ variables }) => variables);
  return [...new Set(all)].map((variable) =>
    variableOf(
      AUTH_MODES.filter(({ variables }) => variables.includes(variable)).map(
        ({ name }) => name,
      ),
      variable,
    ),
  );
}

const DEFAULT_AUTH_MODE = AUTH_MODES[0]?.name;

export const VARIABLES: readonly Variable[] = [
  {
    name: ENV.serverUrl,
    required: "one user",
    secret: false,
    what: "The Actual server's URL, as you open it in a browser, with http:// or https://.",
  },
  {
    name: ENV.apiKey,
    required: "one user",
    secret: true,
    what: "Your Actual API key, made while signed in as you (Settings, General, Security, API keys).",
  },
  {
    name: ENV.syncId,
    required: "one user",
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
    name: ENV.writes,
    required: "no",
    secret: false,
    what: "`true` offers the tools that change your budget too; off by default (`false`). With a principals file, each user's entry says it instead.",
  },
  {
    name: ENV.principalsFile,
    required: "principals file",
    secret: false,
    what: "Instead of the five above: the path of a principals file, which lists several users and where each one's secrets are (see docs/principals.md). Not with any of the five.",
  },
  {
    name: ENV.principal,
    required: "principals file",
    secret: false,
    what: `With ${ENV.principalsFile}, over stdio: the id of the user this server is for. Not over HTTP, where the request says who is asking.`,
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
    what: `Serves over HTTP on this port instead of over stdio, to the users in ${ENV.principalsFile}: a whole number from 1 to 65535.`,
  },
  {
    name: ENV.authMode,
    required: "no",
    secret: false,
    what: `Over HTTP: how the server knows who is asking: ${AUTH_MODES.map(({ name, how }) => `\`${name}\`, ${name === DEFAULT_AUTH_MODE ? "the default, " : ""}${how}`).join("; ")}.`,
  },
  ...modeVariables(),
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
  ...ENROLL_VARIABLES.map(
    ({ name, required, what }): Variable => ({
      name,
      required: required ? "the page" : "no",
      secret: false,
      what,
    }),
  ),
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

function whatOf(name: string): string {
  return VARIABLES.find((variable) => variable.name === name)?.what ?? "";
}

export function connectionFromEnv(env: Env): ActualConnection {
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
export function unreadVariables(env: Env): string[] {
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
  env: Env,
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
export function startTimeoutMsFromEnv(env: Env): number {
  return millisecondsFromEnv(
    env,
    ENV.startTimeout,
    DEFAULT_START_TIMEOUT_SECONDS,
    MAX_START_TIMEOUT_SECONDS,
  );
}

/** Which form the configuration takes (decision 0007). */
export type ConfigForm = "one user" | "principals file";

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
  /** The page where people enroll themselves; null when it is off. */
  readonly enrollment: EnrollConfig | null;
}

export type ServerConfig = StdioConfig | HttpConfig;

/** How the principals file is read: passed in, so a test hands in its own. */
export interface ConfigFiles {
  readText(path: string): string;
  /** Whether a path is a regular file; never reads it. */
  isFile(path: string): boolean;
  /** A path with every link followed; throws when nothing is there. */
  realPath(path: string): string;
}

function isSet(value: string | undefined): value is string {
  return value !== undefined && value.trim() !== "";
}

/** Whether the one person's budget may be changed: off unless it says `true`. */
function writesFromEnv(env: Env): boolean {
  const value = env[ENV.writes]?.trim();
  if (value === undefined || value === "false") return false;
  if (value === "true") return true;
  throw new ConfigError(
    `${ENV.writes} is wrong. It must be true or false; unset it for a server that only reads.`,
  );
}

/** The one-person form: phase 3's variables, as a map of one. */
function onePersonMap(env: Env): PrincipalMap {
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
        budgets: [
          {
            name: null,
            serverUrl: connection.serverUrl,
            syncId: connection.syncId,
            // Held by the main process, which got them from its environment
            // anyway, and sent to the one worker (decision 0007).
            apiKey: { value: connection.credential.key },
            ...(connection.encryptionPassword === undefined
              ? {}
              : {
                  encryptionPassword: { value: connection.encryptionPassword },
                }),
            writes: writesFromEnv(env),
          },
        ],
      },
    ],
  };
}

/** A file named by a variable, or a ConfigError naming that variable. */
function readFileOf(
  env: Env,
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
export function principalsFromEnv(env: Env, files: ConfigFiles): PrincipalMap {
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
function principalIdFromEnv(env: Env): string {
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
function refuseSet(env: Env, names: readonly string[], why: string): void {
  const set = names.filter((name) => env[name] !== undefined);
  if (set.length > 0) throw new ConfigError(`${set.join(", ")} ${why}`);
}

/** Where HTTP listens. */
export interface HttpListen {
  readonly port: number;
  readonly address: string;
}

/** Where HTTP listens, or null when the server serves over stdio. */
export function httpListenFromEnv(env: Env): HttpListen | null {
  const port = env[ENV.httpPort];
  if (port === undefined) return null;
  return { port: portFromEnv(port), address: addressFromEnv(env) };
}

function addressFromEnv(env: Env): string {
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

type Mode = (typeof AUTH_MODES)[number];

function authModeFromEnv(raw: string | undefined): Mode {
  const name = raw?.trim() ?? DEFAULT_AUTH_MODE;
  const mode = AUTH_MODES.find((known) => known.name === name);
  if (mode === undefined) {
    throw new ConfigError(
      `${ENV.authMode} is wrong. It must be one of: ${AUTH_MODES.map((known) => known.name).join(", ")}.`,
    );
  }
  return mode;
}

/** A variable of another mode means that this one wasn't meant. */
function refuseOtherModes(env: Env, chosen: Mode): void {
  for (const mode of AUTH_MODES) {
    const set = mode.variables.filter(
      (variable) =>
        !variable.mayBeLeftSet &&
        !chosen.variables.includes(variable) &&
        env[variable.name] !== undefined,
    );
    if (set.length === 0) continue;
    const names = set.map(({ name }) => name).join(", ");
    const theirs = AUTH_MODES.filter(({ variables }) =>
      set.every((variable) => variables.includes(variable)),
    )
      .map(({ name }) => name)
      .join(" or ");
    throw new ConfigError(
      `${names} can't be used with the ${chosen.name} mode, only with ${theirs}. Either set ${ENV.authMode} to ${theirs}, or unset ${names}.`,
    );
  }
}

/** What people sign in with; at the provider alone where there is no page. */
function waysOf(env: Env, { name }: Mode): SignInWays {
  if (!enrollmentAsked(env)) return { provider: true, passkeys: false };
  const ways = signInWaysFrom(env);
  if (ways.passkeys && name !== "oauth") {
    throw new ConfigError(
      `${ENROLL_ENV.signIn} can't be ${ways.provider ? "both" : "passkeys"} with the ${name} mode, where AI apps sign in at the provider themselves. Set ${ENV.authMode} to oauth, or unset ${ENROLL_ENV.signIn}.`,
    );
  }
  if (!ways.provider) refuseProviderSettings(env);
  return ways;
}

/** With passkeys alone: no setting of a provider, nor people known by one. */
function refuseProviderSettings(env: Env): void {
  refuseSet(
    env,
    PROVIDER_ONLY,
    `can't be used with ${ENROLL_ENV.signIn}=passkeys, which needs no provider. Unset them, or ${ENROLL_ENV.signIn}.`,
  );
  // The image sets it, so there it can only be emptied, not unset.
  if (isSet(env[ENV.principalsFile])) {
    throw new ConfigError(
      `${ENV.principalsFile} can't be used with ${ENROLL_ENV.signIn}=passkeys: no one in it could sign in. Set it to "" (the container image sets it by default), and invite each of them on the page.`,
    );
  }
}

/** The people of the file; none when they may enroll, and none is named. */
function httpPrincipals(env: Env, files: ConfigFiles): PrincipalMap {
  if (!enrollmentAsked(env) || isSet(env[ENV.principalsFile])) {
    return principalsFromEnv(env, files);
  }
  refuseSet(
    env,
    ONE_PERSON_VARIABLES,
    `can't be used with ${ENROLL_ENV.database}: people enroll themselves, or are in a principals file.`,
  );
  return { principals: [] };
}

/** Before the mode's own settings, which would be asked for in vain. */
function checkPageUse(env: Env, { name, page }: Mode): void {
  if (page === "never" && enrollmentAsked(env)) {
    const others = AUTH_MODES.filter((mode) => mode.page !== "never");
    throw new ConfigError(
      `${ENROLL_ENV.database} can't be used with the ${name} mode: people sign in to the page, so ${ENV.authMode} must be ${others.map((mode) => mode.name).join(" or ")}.`,
    );
  }
  if (page === "required" && !enrollmentAsked(env)) {
    throw new ConfigError(
      `${ENROLL_ENV.database} is not set, and the ${name} mode needs it: the apps people connect are kept there, and they allow each one on the page it turns on. ${whatOf(ENROLL_ENV.database)}`,
    );
  }
}

/** The page's settings; null when it is off, and then none may be set. */
function enrollmentFromEnv(
  env: Env,
  files: ConfigFiles,
  auth: AuthConfig,
  { passkeys: hasPasskeys }: SignInWays,
): EnrollConfig | null {
  if (!enrollmentAsked(env)) {
    refuseSet(
      env,
      strayVariables(env),
      `can't be used without ${ENROLL_ENV.database}, which turns on the page they are for.`,
    );
    return null;
  }
  if (auth.mode === "tokens") throw new Error("the page needs a sign-in");
  if (auth.mode === "oauth") {
    refuseSet(
      env,
      [ENROLL_ENV.detailsFile],
      `can't be used with the oauth mode, only with oidc: an app needs no client ID of the provider's here. Unset it.`,
    );
  }
  return enrollConfigFrom({
    env,
    provider: providerOf(auth),
    hasPasskeys,
    publicUrl: auth.publicUrl,
    browserUrl: auth.mode === "oauth" ? auth.browserUrl : null,
    secretFiles:
      auth.mode === "oauth"
        ? [{ name: OAUTH_ENV.signingKeyFile, path: auth.signingKeyPath }]
        : [],
    readFileOf: (name) => readFileOf(env, name, files),
    readText: (path) => files.readText(path),
    realPath: files.realPath,
  });
}

function httpConfig(
  env: Env,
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
  refuseOtherModes(env, mode);
  checkPageUse(env, mode);
  const ways = waysOf(env, mode);
  const map = httpPrincipals(env, files);
  const auth = mode.configure({
    env,
    map,
    peopleMayEnroll: enrollmentAsked(env),
    passkeysAlone: !ways.provider,
    mcpPath: MCP_PATH,
    hostAllowed: (name) =>
      LOCAL_NAMES.includes(name) || allowedHosts.includes(name),
    readFileOf: (name) => readFileOf(env, name, files),
    whatOf,
  });
  return {
    transport: "http",
    form: "principals file",
    map,
    readTimeoutMs,
    port,
    address,
    allowedHosts,
    allowedOrigins,
    auth,
    enrollment: enrollmentFromEnv(env, files, auth, ways),
  };
}

/**
 * The whole configuration, or a ConfigError naming the variable (and,
 * for a file, the entry and field) that is wrong.
 */
export function serverConfigFromEnv(
  env: Env,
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
  } else if (env[ENV.principalsFile] !== undefined && !enrollmentAsked(env)) {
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
    form: "one user",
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
