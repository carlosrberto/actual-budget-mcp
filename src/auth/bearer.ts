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

/** What a mode adds to its challenges: names and values with no `"` or `\`. */
export type ChallengeParameters = Readonly<Record<string, string>>;

export interface Challenges {
  /** For a request with no token: no error code (RFC 6750, section 3.1). */
  readonly noToken: string;
  /** For a token that was not accepted; the same whatever the reason. */
  readonly badToken: string;
}

/** A mode's two challenges; `why` says what a bad token may be, to its holder. */
export function bearerChallenges(
  why: string,
  parameters: ChallengeParameters = {},
): Challenges {
  const challenge = (more: ChallengeParameters) =>
    `Bearer ${Object.entries({ realm: REALM, ...more, ...parameters })
      .map(([name, value]) => `${name}="${value}"`)
      .join(", ")}`;
  return {
    noToken: challenge({}),
    badToken: challenge({ error: "invalid_token", error_description: why }),
  };
}
