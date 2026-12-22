// The `oidc` auth mode: this server as an OAuth 2.1 resource server
// (decision 0016). A person signs in at the provider, their client sends
// the access token it got, and this checks that the token is good, is for
// this server, and asks the directory who here it is of. It never sees a
// password, issues nothing, and keeps nothing between requests but the
// provider's public keys.
//
// From the MCP specification, 2026-07-28, Authorization:
// - a client starts from the 401's `resource_metadata`, which says where
//   the metadata document is (RFC 9728), and that names the provider;
// - `scope` in the challenge says what to ask the provider for;
// - a token that is missing or not good is a 401; a good one of someone
//   not served here is a 403, with no challenge, as signing in again
//   wouldn't help.

import type { Found, PeopleList } from "../principals/directory.js";
import { createTokenCheck } from "./access-token.js";
import { bearerChallenges, bearerToken } from "./bearer.js";
import { claimName, claimValueOf } from "./claim.js";
import type { OidcAuthConfig } from "./oidc-config.js";
import {
  createProviderKeys,
  type ProviderDeps,
  type ProviderProblem,
} from "./provider-keys.js";
import type { Authentication, HttpAuth } from "./types.js";

/** RFC 9728, section 3.1: this goes between the address's host and its path. */
const METADATA_PREFIX = "/.well-known/oauth-protected-resource";

export interface OidcAuth extends HttpAuth {
  /** Reads the provider's keys as a first token would; why it can't, or null. */
  checkProvider(): Promise<ProviderProblem | null>;
}

export interface OidcDeps extends ProviderDeps {
  /** Asked for each good token, as its people may change. */
  readonly people: Pick<PeopleList, "find">;
}

/** The directory's answer, as a request's. */
function authenticationOf(found: Found): Authentication {
  switch (found.kind) {
    case "person":
      return { kind: "person", principalId: found.person.id };
    case "none":
      return { kind: "forbidden", code: "unknown-identity" };
    case "several":
      return { kind: "forbidden", code: "ambiguous-identity" };
    case "refused":
      return { kind: "forbidden", code: found.code };
    case "unavailable":
      return found;
  }
}

export function createOidcAuth(
  config: OidcAuthConfig,
  deps: OidcDeps,
): OidcAuth {
  const { issuer, publicUrl, audiences, claim, scopes } = config;
  const { origin, pathname } = new URL(publicUrl);
  const metadataPath = `${METADATA_PREFIX}${pathname}`;
  const challenges = bearerChallenges(
    "The access token is malformed, expired or not for this server",
    {
      resource_metadata: `${origin}${metadataPath}`,
      scope: scopes.join(" "),
    },
  );
  const keys = createProviderKeys(issuer, deps);
  const check = createTokenCheck({ issuer, audiences }, keys.find, deps.now);
  return {
    checkProvider: keys.check,
    authenticator: {
      async authenticate(headers) {
        const sent = bearerToken(headers);
        if (sent.kind === "none") {
          return {
            kind: "refused",
            code: "no-token",
            challenge: challenges.noToken,
          };
        }
        const checked =
          sent.kind === "malformed"
            ? ({ kind: "refused", code: "malformed-token" } as const)
            : await check(sent.token);
        switch (checked.kind) {
          case "refused":
            return { ...checked, challenge: challenges.badToken };
          case "unavailable":
            return checked;
          case "valid": {
            const said = claimValueOf(checked.claims, claim);
            if (said.kind === "forbidden") return said;
            const { value } = said;
            return authenticationOf(
              deps.people.find({ issuer, claim: claimName(claim), value }),
            );
          }
        }
      },
    },
    publicDocuments: new Map([
      [
        metadataPath,
        {
          resource: publicUrl,
          // Shown to whoever signs in (RFC 9728, section 2).
          resource_name: "Actual Budget MCP server",
          authorization_servers: [issuer],
          scopes_supported: scopes,
          bearer_methods_supported: ["header"],
        },
      ],
    ]),
  };
}
