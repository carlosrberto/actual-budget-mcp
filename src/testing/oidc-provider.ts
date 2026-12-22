// An OIDC provider for unit tests: two documents behind a fake `fetch`,
// keys made for the test, and tokens signed with them or with anything
// else, so a test can forge one. No network, and a clock the test moves.

import {
  exportJWK,
  generateKeyPair,
  type JWK,
  type JWTPayload,
  SignJWT,
} from "jose";

export const ISSUER = "https://id.example.test/realm";
export const PUBLIC_URL = "https://mcp.example.com/mcp";
const DISCOVERY = `${ISSUER}/.well-known/openid-configuration`;
const KEYS = "https://id.example.test/keys";

export interface SigningKey {
  readonly kid: string;
  readonly alg: string;
  readonly privateKey: CryptoKey;
  readonly jwk: JWK;
}

export async function signingKey(
  kid: string,
  alg = "RS256",
): Promise<SigningKey> {
  const { privateKey, publicKey } = await generateKeyPair(alg, {
    extractable: true,
  });
  const jwk = { ...(await exportJWK(publicKey)), kid, alg, use: "sig" };
  return { kid, alg, privateKey, jwk };
}

export interface FakeProvider {
  readonly fetch: typeof globalThis.fetch;
  readonly now: () => Date;
  /** Moves the clock. */
  pass(ms: number): void;
  /** Every URL asked for, in order. */
  readonly asked: string[];
  /** What the provider answers now; a test changes them. */
  answers: Record<string, unknown>;
  publish(...keys: SigningKey[]): void;
  /** A good token, but for what is changed; undefined leaves a claim out. */
  token(
    key: SigningKey,
    claims?: JWTPayload,
    header?: Record<string, unknown>,
  ): Promise<string>;
}

/** Answers `value` as JSON; a Response as it is, so only once; an Error as a failed request. */
function answer(value: unknown): Response {
  if (value instanceof Error) throw value;
  if (value instanceof Response) return value;
  return Response.json(value ?? null, {
    status: value === undefined ? 404 : 200,
  });
}

export function fakeProvider(...published: SigningKey[]): FakeProvider {
  let time = Date.parse("2026-12-22T10:00:00Z");
  const now = () => new Date(time);
  const asked: string[] = [];
  const provider: FakeProvider = {
    fetch: async (input) => {
      const url = String(input);
      asked.push(url);
      return answer(provider.answers[url]);
    },
    now,
    pass: (ms) => {
      time += ms;
    },
    asked,
    answers: { [DISCOVERY]: { issuer: ISSUER, jwks_uri: KEYS } },
    publish: (...keys) => {
      provider.answers[KEYS] = { keys: keys.map(({ jwk }) => jwk) };
    },
    token: (key, claims = {}, header = {}) => {
      const seconds = Math.floor(time / 1000);
      return new SignJWT({
        iss: ISSUER,
        aud: PUBLIC_URL,
        sub: "subject-a",
        iat: seconds,
        exp: seconds + 300,
        ...claims,
      })
        .setProtectedHeader({ alg: key.alg, kid: key.kid, ...header })
        .sign(key.privateKey);
    },
  };
  provider.publish(...published);
  return provider;
}

export { DISCOVERY as DISCOVERY_URL, KEYS as KEYS_URL };
