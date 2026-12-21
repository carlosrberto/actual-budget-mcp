// The Bearer scheme's two halves (RFC 6750): reading the one token a
// request carries, and the challenge a 401 answers with. For any auth
// mode whose credential is a bearer token.

import type { RequestHeaders } from "./types.js";

export type BearerToken =
  | { readonly kind: "token"; readonly token: string }
  /** No bearer token at all. */
  | { readonly kind: "none" }
  /** A header that can't be read as exactly one bearer token. */
  | { readonly kind: "malformed" };

/** RFC 6750, section 2.1: the characters a bearer token may have. */
const BEARER = /^Bearer +([A-Za-z0-9._~+/-]+=*)$/i;

/**
 * The request's one bearer token. Two `Authorization` headers are
 * malformed, whatever is in them: picking one would be guessing who is
 * asking. A token in the URL is never read (the MCP specification
 * forbids it).
 */
export function bearerToken(headers: RequestHeaders): BearerToken {
  const values = headers.authorization ?? [];
  const [value] = values;
  if (value === undefined || value.trim() === "") return { kind: "none" };
  if (values.length > 1) return { kind: "malformed" };
  const token = BEARER.exec(value.trim())?.[1];
  return token === undefined ? { kind: "malformed" } : { kind: "token", token };
}

const REALM = "actual-budget-mcp";

/** For a request with no token: no error code (RFC 6750, section 3.1). */
export const CHALLENGE_NO_TOKEN = `Bearer realm="${REALM}"`;

/** For a token that was not accepted; the same whatever the reason. */
export const CHALLENGE_BAD_TOKEN = `Bearer realm="${REALM}", error="invalid_token", error_description="The access token is malformed, unknown or revoked"`;
