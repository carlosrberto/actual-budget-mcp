// What the `oidc` mode is configured with, and the checks at start.
// Plain functions over text: config.ts reads the environment, and names
// the variable of the setting that is wrong.

import type { Principal } from "../principals/map.js";
import { type ClaimPath, claimPath } from "./claim.js";
import { secureUrl } from "./secure-url.js";

/** What each mode has whose people sign in at a provider. */
export interface ProviderConfig {
  /** The provider's name for itself, compared exactly. */
  readonly issuer: string;
  /** This server's address as users give it to their AI app: the OAuth resource. */
  readonly publicUrl: string;
  /**
   * What the `aud` of a token of the provider's may say for this server;
   * none when it takes only tokens of its own.
   */
  readonly audiences: readonly string[];
  readonly claim: ClaimPath;
}

export interface OidcAuthConfig extends ProviderConfig {
  readonly mode: "oidc";
  /** What clients are told to ask the provider for. */
  readonly scopes: readonly string[];
}

/** The settings as they were typed; one left out is undefined. */
export interface OidcSettings {
  readonly issuer: string | undefined;
  readonly publicUrl: string | undefined;
  readonly audience: string | undefined;
  readonly claim: string | undefined;
  readonly scopes: string | undefined;
}

export interface OidcConfigDeps {
  readonly principals: readonly Principal[];
  /** The path this server answers MCP at. */
  readonly mcpPath: string;
  /** Whether a request for this name is let in at all. */
  readonly hostAllowed: (hostname: string) => boolean;
  /** Whether people can come from elsewhere: the file may then have no one. */
  readonly peopleMayEnroll: boolean;
}

/** One wrong setting. The message follows its name, and never has a value. */
export class OidcConfigError extends Error {
  override readonly name = "OidcConfigError";
  constructor(
    readonly setting: keyof OidcSettings | "people",
    message: string,
  ) {
    super(message);
  }
}

export function oidcConfigFrom(
  settings: OidcSettings,
  deps: OidcConfigDeps,
): OidcAuthConfig {
  const { issuer, publicUrl, claim } = providerFrom(settings, deps);
  return {
    mode: "oidc",
    issuer,
    publicUrl,
    audiences: audiencesFrom(settings.audience) ?? [publicUrl],
    claim,
    scopes: scopesFrom(settings.scopes),
  };
}

/** The settings that every mode with a provider has. */
export function providerFrom(
  settings: Pick<OidcSettings, "issuer" | "publicUrl" | "claim">,
  deps: OidcConfigDeps,
): Omit<ProviderConfig, "audiences"> {
  const config = {
    issuer: issuerFrom(settings.issuer),
    publicUrl: publicUrlFrom(settings.publicUrl, deps),
    claim: claimFrom(settings.claim),
  };
  checkIdentities(deps.principals, deps.peopleMayEnroll);
  return config;
}

function required(setting: keyof OidcSettings, value: string | undefined) {
  const text = value?.trim() ?? "";
  if (text === "") throw new OidcConfigError(setting, "is not set.");
  return text;
}

function issuerFrom(value: string | undefined): string {
  const issuer = required("issuer", value);
  const url = secureUrl(issuer);
  if (url === null || issuer.includes("?")) {
    throw new OidcConfigError(
      "issuer",
      "is wrong. It must be the provider's issuer, a URL with https:// (http:// only for this machine) and no query, exactly as its discovery document has it.",
    );
  }
  return issuer;
}

export function publicUrlFrom(
  value: string | undefined,
  { mcpPath, hostAllowed }: Pick<OidcConfigDeps, "mcpPath" | "hostAllowed">,
): string {
  const text = required("publicUrl", value);
  const url = secureUrl(text);
  // Clients compare it with the address they were given, so only the one
  // form an address has: lowercase, no usual port.
  if (url === null || text.includes("?") || url.href !== text) {
    throw new OidcConfigError(
      "publicUrl",
      "is wrong. It must be the address people give their client, with https:// (http:// only for this machine), the name in lowercase, and no query.",
    );
  }
  if (!url.pathname.endsWith(mcpPath)) {
    throw new OidcConfigError(
      "publicUrl",
      `is wrong. It must end in ${mcpPath}, the path this server answers at.`,
    );
  }
  if (!hostAllowed(url.hostname)) {
    throw new OidcConfigError(
      "publicUrl",
      "names a host that isn't in the allowed names, so every request would be refused; add it to them.",
    );
  }
  return text;
}

function audiencesFrom(value: string | undefined): readonly string[] | null {
  if (value === undefined) return null;
  const audiences = value.split(",").map((audience) => audience.trim());
  if (audiences.some((audience) => !/^[^\s\p{C}]+$/u.test(audience))) {
    throw new OidcConfigError(
      "audience",
      "is wrong. It must be what the provider puts in a token's `aud` for this server; several are separated by commas.",
    );
  }
  return audiences;
}

function claimFrom(value: string | undefined): ClaimPath {
  const path = claimPath(value ?? "sub");
  if (path === null) {
    throw new OidcConfigError(
      "claim",
      "is wrong. It must be a claim's name, such as sub, or a JSON Pointer to one inside another, such as /federated_claims/user_id.",
    );
  }
  return path;
}

/** RFC 6749, section 3.3: what a scope may be made of. */
const SCOPE = /^[\x21\x23-\x5b\x5d-\x7e]+$/;

export function isScope(text: string): boolean {
  return SCOPE.test(text);
}

function scopesFrom(value: string | undefined): readonly string[] {
  // `openid` makes it an OpenID Connect request; some providers refuse
  // one without it.
  const scopes = (value ?? "openid").trim().split(/\s+/);
  if (!scopes.every(isScope)) {
    throw new OidcConfigError(
      "scopes",
      "is wrong. It must be scopes separated by spaces, such as openid email.",
    );
  }
  return scopes;
}

/**
 * Refuses two people with one identity, and a file where nobody has one.
 * Whoever has none can't be recognised, and is refused as anyone else
 * would be; the principals file may have them for another server.
 */
function checkIdentities(
  principals: readonly Principal[],
  mayBeNobody: boolean,
): void {
  const people = new Map<string, string>();
  for (const { id, oidcIdentity } of principals) {
    if (oidcIdentity === undefined) continue;
    const other = people.get(oidcIdentity);
    if (other !== undefined) {
      throw new OidcConfigError(
        "people",
        `is wrong. "${other}" and "${id}" have the same oidcIdentity; each must be one person's.`,
      );
    }
    people.set(oidcIdentity, id);
  }
  if (people.size === 0 && !mayBeNobody) {
    throw new OidcConfigError(
      "people",
      "has no oidcIdentity, so no one could be served; add each person's.",
    );
  }
}
