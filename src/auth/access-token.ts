// A JWT access token to its claims, or why not. What a token must be is
// from OAuth 2.1 (section 5.2), RFC 9068 (JWT access tokens, section 4)
// and RFC 8725 (JWT best practices), all through the MCP specification's
// Token Handling (2026-07-28, Authorization).
//
// Read in jose 6.3.1 and relied on here (dist/webapi/lib/jws_verify.js,
// lib/jwt_claims_set.js): the algorithm is checked against the list
// before a key is looked for; the signature before any claim is read; an
// extension the token calls critical and jose doesn't know is refused.
// `iat` in the future is refused by jose only with a `maxTokenAge`, so it
// is checked here.

import { errors, type JWTPayload, type JWTVerifyGetKey, jwtVerify } from "jose";
import { ProviderError, type ProviderProblem } from "./provider-keys.js";

/**
 * Signatures by a private key that only the provider has. Never `none`,
 * and never an HMAC (`HS…`): its key would be one we both hold, and a
 * server that takes one can be given a token keyed with the provider's
 * public key.
 */
export const ALGORITHMS: readonly string[] = [
  "RS256",
  "RS384",
  "RS512",
  "PS256",
  "PS384",
  "PS512",
  "ES256",
  "ES384",
  "ES512",
  "EdDSA",
  "Ed25519",
];

/** How far apart the provider's clock and ours may be. */
export const CLOCK_SKEW_SECONDS = 30;

/**
 * What a token may call itself (RFC 9068, section 2.1; `JWT` by providers
 * that don't follow it). Another kind signed by the same provider, such
 * as a logout token, is not an access token (RFC 8725, section 3.11).
 */
const TYPES = new Set(["at+jwt", "jwt"]);

export type TokenRefusal =
  | "malformed-token"
  | "algorithm-not-allowed"
  | "unknown-key"
  | "bad-signature"
  | "wrong-token-type"
  | "id-token"
  | "wrong-issuer"
  | "wrong-audience"
  | "expired-token"
  | "token-not-valid-yet";

export type TokenCheck =
  | { readonly kind: "valid"; readonly claims: JWTPayload }
  | { readonly kind: "refused"; readonly code: TokenRefusal }
  | { readonly kind: "unavailable"; readonly code: ProviderProblem };

export interface TokenRules {
  readonly issuer: string;
  /** What `aud` may say for this server; one of them is enough. */
  readonly audiences: readonly string[];
}

export function createTokenCheck(
  rules: TokenRules,
  keys: JWTVerifyGetKey,
  now: () => Date,
): (token: string) => Promise<TokenCheck> {
  return async (token) => {
    const at = now();
    try {
      const { payload, protectedHeader } = await jwtVerify(token, keys, {
        algorithms: [...ALGORITHMS],
        issuer: rules.issuer,
        audience: [...rules.audiences],
        requiredClaims: ["exp"],
        clockTolerance: CLOCK_SKEW_SECONDS,
        currentDate: at,
      });
      if (!isAccessTokenType(protectedHeader.typ)) {
        return { kind: "refused", code: "wrong-token-type" };
      }
      // The hash of a sign-in's code, which only an ID token has (OpenID
      // Connect Core 1.0, section 3.3.2.11). `at_hash` and `nonce` don't
      // tell: Dex 2.46.1 has both in its access tokens too
      // (server/tokens/issuer.go, `SignAccessToken`). See decision 0016.
      if (payload.c_hash !== undefined) {
        return { kind: "refused", code: "id-token" };
      }
      const latest = at.getTime() / 1000 + CLOCK_SKEW_SECONDS;
      if (payload.iat !== undefined && payload.iat > latest) {
        return { kind: "refused", code: "token-not-valid-yet" };
      }
      return { kind: "valid", claims: payload };
    } catch (thrown) {
      if (thrown instanceof ProviderError) {
        return { kind: "unavailable", code: thrown.code };
      }
      return { kind: "refused", code: refusalOf(thrown) };
    }
  };
}

function isAccessTokenType(typ: string | undefined): boolean {
  if (typ === undefined) return true;
  return TYPES.has(typ.toLowerCase().replace(/^application\//, ""));
}

const CLAIM_REFUSALS: Readonly<Record<string, TokenRefusal>> = {
  iss: "wrong-issuer",
  aud: "wrong-audience",
  nbf: "token-not-valid-yet",
};

/** What jose refused a token for; never its error's text, which may quote it. */
export function refusalOf(thrown: unknown): TokenRefusal {
  if (thrown instanceof errors.JWTExpired) return "expired-token";
  if (thrown instanceof errors.JWTClaimValidationFailed) {
    return CLAIM_REFUSALS[thrown.claim] ?? "malformed-token";
  }
  if (thrown instanceof errors.JOSEAlgNotAllowed) {
    return "algorithm-not-allowed";
  }
  if (thrown instanceof errors.JWSSignatureVerificationFailed) {
    return "bad-signature";
  }
  if (
    thrown instanceof errors.JWKSNoMatchingKey ||
    thrown instanceof errors.JWKSMultipleMatchingKeys
  ) {
    return "unknown-key";
  }
  return "malformed-token";
}
