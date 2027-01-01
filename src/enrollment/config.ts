// The page's settings, and everything that refuses to start with it. Plain
// functions over what they are given; a refusal names the variable and
// never its value. The page asks the auth mode for the rest: the issuer,
// the claim that says who someone is, and this server's address (decision
// 0026).

import { isIP } from "node:net";
import { dirname, resolve } from "node:path";
import { serverUrlProblem } from "../actual/connection.js";
import { type ClaimPath, claimPath } from "../auth/claim.js";
import { isScope, type ProviderConfig } from "../auth/oidc-config.js";
import { PROVIDER_ENV } from "../auth/provider-variables.js";
import type { RelyingParty } from "../passkeys/webauthn.js";
import {
  KeyFileError,
  type RandomBytes,
  sealingKeysFrom,
} from "../storage/key-file.js";
import { createRowSealer, type RowSealer } from "../storage/row-seal.js";
import { ConfigError, type Env } from "../variables.js";
import {
  type Details,
  DetailsError,
  detailsFrom,
  valuesRead,
} from "./details.js";
import { linksOf } from "./links.js";
import { inRealFolder, isInside, namesOf, type RealPath } from "./place.js";
import { createSealer, type Sealer } from "./seal.js";
import { ENROLL_ENV, ENROLL_VARIABLES } from "./variables.js";

/** Who may do what, by the values of one claim (decision 0023). */
export interface RuleConfig {
  readonly claim: ClaimPath;
  readonly allowed: readonly string[];
  readonly admins: readonly string[];
}

interface CommonEnrollConfig {
  readonly databasePath: string;
  /** With the keys of the key file, which nothing else here has. */
  readonly sealerWith: (random: RandomBytes) => Sealer;
  /** With the same keys, for rows that hide nothing but mustn't be changed. */
  readonly rowSealer: RowSealer;
  /** The Actual server of everyone who enrolls. */
  readonly serverUrl: string;
  readonly details: Details;
}

/** What it takes to sign people in at a provider. */
interface AtProvider {
  readonly client: {
    readonly id: string;
    /** None for a public client. */
    readonly secret?: string;
  };
  readonly scopes: readonly string[];
  readonly rule: RuleConfig;
}

/** What it takes to sign them in to this server itself. */
interface WithPasskeys {
  /** Whom a passkey is made for: this server, at the address of its page. */
  readonly passkeys: RelyingParty;
}

type Without<Part> = { readonly [Name in keyof Part]?: never };

/** The page where people sign in at a provider, whatever else they can do. */
export type ProviderEnrollConfig = CommonEnrollConfig &
  AtProvider &
  (WithPasskeys | Without<WithPasskeys>);

/** The page where they sign in to this server itself, whatever else. */
export type PasskeysEnrollConfig = CommonEnrollConfig &
  WithPasskeys &
  (AtProvider | Without<AtProvider>);

/** Each way in by what it needs; never neither. */
export type EnrollConfig = ProviderEnrollConfig | PasskeysEnrollConfig;

export interface EnrollContext {
  readonly env: Env;
  /** The provider the page signs people in at; null for passkeys alone. */
  readonly provider: ProviderConfig | null;
  /** Whether they sign in to this server itself, alone or beside it. */
  readonly hasPasskeys: boolean;
  /** This server's address, and the one its page has if it is another. */
  readonly publicUrl: string;
  readonly browserUrl: string | null;
  /** The mode's own files with a secret, each by the variable that names it. */
  readonly secretFiles: readonly {
    readonly name: string;
    readonly path: string;
  }[];
  /** The file a variable names, or a ConfigError that names the variable. */
  readonly readFileOf: (name: string) => {
    readonly path: string;
    readonly text: string;
  };
  /** A file by its path, such as a value the details file names. */
  readonly readText: (path: string) => string;
  readonly realPath: RealPath;
}

const DEFAULT_SCOPES = "openid profile email";
const DEFAULT_CLAIM = "groups";

const whatOf = (name: string) =>
  ENROLL_VARIABLES.find((variable) => variable.name === name)?.what ?? "";

const wrong = (name: string, why: string) =>
  new ConfigError(`${name} is wrong. ${why}`);

/** Whether the page is meant to be on; a malformed setting refuses later. */
export function enrollmentAsked(env: Env): boolean {
  return env[ENROLL_ENV.database] !== undefined;
}

/** What people sign in with: at least one of the two. */
export interface SignInWays {
  readonly provider: boolean;
  /** To this server itself. */
  readonly passkeys: boolean;
}

const SIGN_IN_WAYS: ReadonlyMap<string, SignInWays> = new Map([
  ["provider", { provider: true, passkeys: false }],
  ["passkeys", { provider: false, passkeys: true }],
  ["both", { provider: true, passkeys: true }],
]);

export function signInWaysFrom(env: Env): SignInWays {
  const ways = SIGN_IN_WAYS.get(env[ENROLL_ENV.signIn]?.trim() ?? "provider");
  if (ways !== undefined) return ways;
  throw wrong(
    ENROLL_ENV.signIn,
    "It must be provider or passkeys, or both for the two; unset it for provider.",
  );
}

/** What says where a provider is, and whom of its people to let in. */
export const PROVIDER_ONLY: readonly string[] = [
  PROVIDER_ENV.oidcIssuer,
  PROVIDER_ENV.oidcClaim,
  ENROLL_ENV.clientId,
  ENROLL_ENV.clientSecretFile,
  ENROLL_ENV.scopes,
  ENROLL_ENV.claim,
  ENROLL_ENV.allowed,
  ENROLL_ENV.admins,
];

/** The variables that are set although the page's own isn't. */
export function strayVariables(env: Env): readonly string[] {
  return Object.values(ENROLL_ENV).filter(
    (name) => name !== ENROLL_ENV.database && env[name] !== undefined,
  );
}

export function enrollConfigFrom(context: EnrollContext): EnrollConfig {
  const { env, provider } = context;
  const databasePath = databasePathFrom(context);
  const clientSecret = clientSecretFrom(context);
  const secret = clientSecret?.secret;
  const sealing = sealerOf(context, databasePath);
  for (const { name, path } of context.secretFiles) {
    refuseBesideDatabase(context, name, path, databasePath);
  }
  const own = ownFiles(context, [
    databasePath,
    // SQLite's own files beside it, with what the database holds.
    ...["-journal", "-wal", "-shm"].map((end) => databasePath + end),
    sealing.path,
    ...context.secretFiles.map(({ path }) => path),
    ...(clientSecret === undefined ? [] : [clientSecret.path]),
  ]);
  const common = {
    databasePath,
    sealerWith: sealing.sealerWith,
    rowSealer: sealing.rowSealer,
    serverUrl: serverUrlFrom(env),
  };
  if (provider === null) {
    return {
      ...common,
      passkeys: relyingPartyFrom(context),
      details: detailsOf(context, own),
    };
  }
  const atProvider = {
    ...common,
    client: {
      id: clientIdFrom(env, provider),
      ...(secret === undefined ? {} : { secret }),
    },
    scopes: scopesFrom(env[ENROLL_ENV.scopes]),
    rule: {
      claim: claimFrom(env[ENROLL_ENV.claim]),
      allowed: valuesFrom(env, ENROLL_ENV.allowed),
      admins: valuesFrom(env, ENROLL_ENV.admins),
    },
    details: detailsOf(context, own),
  };
  return context.hasPasskeys
    ? { ...atProvider, passkeys: relyingPartyFrom(context) }
    : atProvider;
}

/** As the password manager shows it beside the passkey. */
const SITE_NAME = "Actual Budget MCP";

/**
 * A passkey is made for a host's name, and works at no other. An IP address
 * isn't one: a browser refuses it (WebAuthn Level 3, 5.1.3, step 8).
 */
function relyingPartyFrom({
  publicUrl,
  browserUrl,
}: EnrollContext): RelyingParty {
  const { page } = linksOf(publicUrl, browserUrl);
  const { hostname, origin } = page;
  if (isIP(hostname.replace(/^\[|\]$/g, "")) !== 0) {
    throw wrong(
      ENROLL_ENV.signIn,
      `A passkey needs a name, and the page's address has an IP address: give this server a name in ${PROVIDER_ENV.publicUrl}, or unset this for a provider.`,
    );
  }
  return { id: hostname, origin, name: SITE_NAME };
}

function required(env: Env, name: string): string {
  const value = env[name]?.trim() ?? "";
  if (value === "")
    throw new ConfigError(`${name} is not set. ${whatOf(name)}`);
  return value;
}

/** The database's path, by the real name of its folder, which must be there. */
function databasePathFrom({ env, realPath }: EnrollContext): string {
  const path = resolve(required(env, ENROLL_ENV.database));
  try {
    return inRealFolder(path, realPath);
  } catch {
    throw wrong(
      ENROLL_ENV.database,
      "Its folder isn't there: only the file itself is made.",
    );
  }
}

/**
 * A key's file, by its real place and by its name: a link in the database's
 * folder would do no harm, but isn't what anyone wants there.
 */
function refuseBesideDatabase(
  { realPath }: Pick<EnrollContext, "realPath">,
  name: string,
  path: string,
  databasePath: string,
): void {
  const folder = dirname(databasePath);
  const named = inRealFolder(path, realPath);
  if (isInside(realPath(path), folder) || isInside(named, folder)) {
    throw wrong(
      name,
      "It is in the database's folder, where one backup or one mount would take both; put it somewhere else.",
    );
  }
}

function sealerOf(
  context: EnrollContext,
  databasePath: string,
): Pick<EnrollConfig, "sealerWith" | "rowSealer"> & { path: string } {
  const name = ENROLL_ENV.keyFile;
  required(context.env, name);
  const { path, text } = context.readFileOf(name);
  refuseBesideDatabase(context, name, path, databasePath);
  try {
    const keys = sealingKeysFrom(text);
    return {
      sealerWith: (random) => createSealer(keys, random),
      rowSealer: createRowSealer(keys),
      path,
    };
  } catch (thrown) {
    if (thrown instanceof KeyFileError) throw wrong(name, thrown.message);
    throw thrown;
  }
}

function serverUrlFrom(env: Env): string {
  const url = required(env, ENROLL_ENV.serverUrl);
  const problem = serverUrlProblem(url);
  if (problem !== null) throw wrong(ENROLL_ENV.serverUrl, problem);
  return url;
}

/** One line of printable text, with no spaces around it. */
const isLine = (text: string) =>
  text !== "" && text.trim() === text && !/[\p{C}\p{Zl}\p{Zp}]/u.test(text);

function clientIdFrom(env: Env, { audiences }: ProviderConfig): string {
  const id = required(env, ENROLL_ENV.clientId);
  if (!isLine(id)) {
    throw wrong(ENROLL_ENV.clientId, "It must be one line of text.");
  }
  if (audiences.includes(id)) {
    // The provider makes the page's ID tokens out to this client: they
    // would open budgets (decisions 0016 and 0022).
    throw wrong(
      ENROLL_ENV.clientId,
      "It is one of the audiences that requests are accepted for; the page needs a client of its own at the provider.",
    );
  }
  return id;
}

function clientSecretFrom(
  context: EnrollContext,
): { secret: string; path: string } | undefined {
  const name = ENROLL_ENV.clientSecretFile;
  if (context.env[name] === undefined) return undefined;
  const { path, text } = context.readFileOf(name);
  const secret = text.replace(/\r?\n$/, "");
  if (!isLine(secret)) {
    throw wrong(name, "The file must have the secret, alone on one line.");
  }
  return { secret, path };
}

function scopesFrom(value = DEFAULT_SCOPES): readonly string[] {
  const scopes = value.trim().split(/\s+/);
  if (!scopes.every(isScope) || !scopes.includes("openid")) {
    throw wrong(
      ENROLL_ENV.scopes,
      "It must be scopes separated by spaces, with openid among them.",
    );
  }
  return scopes;
}

function claimFrom(value = DEFAULT_CLAIM): ClaimPath {
  const path = claimPath(value);
  if (path === null) {
    throw wrong(
      ENROLL_ENV.claim,
      "It must be a claim's name, such as groups, or a JSON Pointer to one inside another, such as /realm_access/roles.",
    );
  }
  return path;
}

/** The values who may is told by: at least one, and none that would be all. */
function valuesFrom(env: Env, name: string): readonly string[] {
  const values = required(env, name)
    .split(",")
    .map((value) => value.trim());
  if (!values.every(isLine)) {
    throw wrong(name, "It must be values separated by commas.");
  }
  if (values.includes("*")) {
    throw wrong(
      name,
      'There is no "*", nor any way to say everyone: name a group, or each person.',
    );
  }
  return values;
}

/**
 * The server's own secret files, by the name given and by every link
 * followed, so that no value file can name one (decision 0031).
 */
function ownFiles(
  { realPath }: EnrollContext,
  paths: readonly string[],
): readonly string[] {
  return paths.flatMap((path) => namesOf(path, realPath));
}

function detailsOf(context: EnrollContext, own: readonly string[]): Details {
  const name = ENROLL_ENV.detailsFile;
  if (context.env[name] === undefined) return [];
  const { path, text } = context.readFileOf(name);
  const { readText, realPath } = context;
  try {
    return valuesRead(detailsFrom(text, dirname(path)), {
      readText,
      realPath,
      own,
    });
  } catch (thrown) {
    if (thrown instanceof DetailsError) throw wrong(name, thrown.message);
    throw thrown;
  }
}
