// The `oauth` mode: this server takes only the tokens it made itself
// (decision 0054; `../connections/` makes them). A token is a JWT signed
// with our own key, for our own address, and names the connection it is of.
// Its signature isn't enough: each request looks for that connection, so one
// that was ended lets nobody in from then on, and then for its person, as
// they are now.
//
// What can't be read now is a 503, and never a bad token: an app that is
// told its token is bad asks its person to sign in again.

import { jwtVerify } from "jose";
import { type Addresses, addressesOf } from "../connections/addresses.js";
import type { Connections } from "../connections/connections.js";
import { type HolderDeps, holderOf } from "../connections/holder.js";
import { serverMetadata } from "../connections/metadata.js";
import {
  SIGNING_ALGORITHM,
  type SigningKey,
} from "../connections/signing-key.js";
import { CONNECTION_CLAIM, SCOPE } from "../connections/terms.js";
import { refusalOf } from "./access-token.js";
import { bearerChallenges, bearerToken } from "./bearer.js";
import { resourceMetadata } from "./resource-metadata.js";
import type { Authentication, HttpAuth } from "./types.js";

export interface OauthDeps {
  readonly key: Pick<SigningKey, "publicKey">;
  readonly connections: Pick<Connections, "find">;
  readonly holders: HolderDeps;
  readonly now: () => Date;
}

type Refused = { readonly kind: "refused"; readonly code: string };

export function createOauthAuth(
  publicUrl: string,
  browserUrl: string | null,
  deps: OauthDeps,
): HttpAuth {
  const addresses = addressesOf(publicUrl, browserUrl);
  // `offline_access` is for the maker of tokens alone to list: an app asks
  // for it by itself (the MCP specification, Authorization, Refresh Tokens).
  const resource = resourceMetadata({
    publicUrl,
    issuer: addresses.issuer,
    scopes: [SCOPE],
  });
  const challenges = bearerChallenges(
    "The access token is malformed, expired or no longer good",
    { resource_metadata: resource.url, scope: SCOPE },
  );
  const check = createOwnTokenCheck(addresses, deps);

  const authenticate = async (token: string): Promise<Authentication> => {
    const checked = await check(token);
    if (checked.kind === "refused") {
      return { ...checked, challenge: challenges.badToken };
    }
    try {
      const connection = deps.connections.find(checked.connectionId);
      const holder =
        connection === null || connection.personId !== checked.personId
          ? ({ kind: "gone" } as const)
          : holderOf(connection, deps.holders);
      switch (holder.kind) {
        case "person":
          return { kind: "person", principalId: holder.person.id };
        case "gone":
          return {
            kind: "refused",
            code: "connection-ended",
            challenge: challenges.badToken,
          };
        case "refused":
          return { kind: "forbidden", code: holder.code };
        case "unavailable":
          return holder;
      }
    } catch {
      return { kind: "unavailable", code: "connections-unavailable" };
    }
  };

  return {
    authenticator: {
      async authenticate(headers) {
        const sent = bearerToken(headers);
        switch (sent.kind) {
          case "none":
            return {
              kind: "refused",
              code: "no-token",
              challenge: challenges.noToken,
            };
          case "malformed":
            return {
              kind: "refused",
              code: "malformed-token",
              challenge: challenges.badToken,
            };
          case "token":
            return authenticate(sent.token);
        }
      },
    },
    publicDocuments: new Map([
      [resource.path, resource.document],
      [addresses.metadataPath, serverMetadata(addresses)],
    ]),
  };
}

/**
 * Whether a token is one of ours, whole and not expired, by what is in it
 * alone. Its `typ` is ours too (RFC 9068, section 4), so that nothing else
 * signed with this key could ever be one.
 */
function createOwnTokenCheck(
  { issuer, resource }: Addresses,
  { key, now }: Pick<OauthDeps, "key" | "now">,
): (token: string) => Promise<
  | Refused
  | {
      readonly kind: "valid";
      readonly connectionId: string;
      readonly personId: string;
    }
> {
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, key.publicKey, {
        algorithms: [SIGNING_ALGORITHM],
        typ: "at+jwt",
        issuer,
        audience: resource,
        requiredClaims: ["exp", "sub"],
        currentDate: now(),
      });
      const { sub, scope, [CONNECTION_CLAIM]: connectionId } = payload;
      if (
        sub === undefined ||
        typeof connectionId !== "string" ||
        // For several addresses is more than ours to take.
        payload.aud !== resource ||
        scope !== SCOPE
      ) {
        return { kind: "refused", code: "malformed-token" };
      }
      return { kind: "valid", connectionId, personId: sub };
    } catch (thrown) {
      return { kind: "refused", code: refusalOf(thrown) };
    }
  };
}
