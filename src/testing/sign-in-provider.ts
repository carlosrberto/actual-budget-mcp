// A provider that signs people in, for unit tests: the fake one of
// oidc-provider.ts, with the two endpoints of the code flow. It holds a
// client to what a real one does: the redirect address and the client of
// the question, the PKCE verifier, its secret, and each code once.

import { createHash } from "node:crypto";
import type { JWTPayload } from "jose";
import {
  DISCOVERY_URL,
  type FakeProvider,
  fakeProvider,
  ISSUER,
  KEYS_URL,
  type SigningKey,
} from "./oidc-provider.js";

export const AUTHORIZE_URL = "https://id.example.test/authorize";
export const TOKEN_URL = "https://id.example.test/token";
export const PAGE_CLIENT = { id: "the-page", secret: "the page's: secret" };

export interface SignInProvider extends Omit<FakeProvider, "token"> {
  /**
   * Signs someone in who was sent to `url`: what their browser is sent
   * back with. `claims` are the ID token's; undefined leaves one out.
   */
  approve(url: string, claims?: JWTPayload): URLSearchParams;
  /** Signs the next ID token with this key instead. */
  signWith(key: SigningKey): void;
  /** Answers the next code with this instead. */
  answerNext(response: Response | Error): void;
  /** Whether the client sent its secret in the header, at each trade. */
  readonly secretsInHeader: boolean[];
}

export function signInProvider(
  key: SigningKey,
  options: { readonly publicClient?: boolean } = {},
): SignInProvider {
  const provider = fakeProvider(key);
  provider.answers[DISCOVERY_URL] = {
    issuer: ISSUER,
    jwks_uri: KEYS_URL,
    authorization_endpoint: AUTHORIZE_URL,
    token_endpoint: TOKEN_URL,
    id_token_signing_alg_values_supported: ["RS256"],
    authorization_response_iss_parameter_supported: true,
  };
  const codes = new Map<
    string,
    { asked: URLSearchParams; claims: JWTPayload }
  >();
  const secretsInHeader: boolean[] = [];
  let signer = key;
  let next: Response | Error | undefined;
  let count = 0;

  const isClient = (headers: Headers, body: URLSearchParams) => {
    if (options.publicClient) {
      return body.get("client_id") === PAGE_CLIENT.id;
    }
    // Form-encoded, each, before base64 (RFC 6749, section 2.3.1).
    const [id, secret] = atob(
      (headers.get("authorization") ?? "").replace(/^Basic /, ""),
    )
      .split(":")
      .map((text) => new URLSearchParams(`x=${text}`).get("x"));
    const inHeader = id === PAGE_CLIENT.id && secret === PAGE_CLIENT.secret;
    secretsInHeader.push(inHeader);
    return (
      inHeader ||
      (body.get("client_id") === PAGE_CLIENT.id &&
        body.get("client_secret") === PAGE_CLIENT.secret)
    );
  };

  const trade = async (init: RequestInit): Promise<Response> => {
    if (next !== undefined) {
      const answer = next;
      next = undefined;
      if (answer instanceof Error) throw answer;
      return answer;
    }
    const body = new URLSearchParams(String(init.body));
    if (!isClient(new Headers(init.headers), body)) {
      return Response.json({ error: "invalid_client" }, { status: 401 });
    }
    const code = body.get("code") ?? "";
    const known = codes.get(code);
    codes.delete(code);
    const challenge = createHash("sha256")
      .update(body.get("code_verifier") ?? "")
      .digest("base64url");
    if (
      known === undefined ||
      known.asked.get("code_challenge") !== challenge ||
      known.asked.get("redirect_uri") !== body.get("redirect_uri")
    ) {
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    const idToken = await provider.token(signer, {
      aud: known.asked.get("client_id") ?? "",
      nonce: known.asked.get("nonce") ?? "",
      ...known.claims,
    });
    return Response.json({
      access_token: "not looked at",
      token_type: "Bearer",
      id_token: idToken,
    });
  };

  return {
    ...provider,
    get answers() {
      return provider.answers;
    },
    fetch: async (input, init) =>
      String(input) === TOKEN_URL
        ? trade(init ?? {})
        : provider.fetch(input, init),
    approve(url, claims = {}) {
      const asked = new URL(url).searchParams;
      count += 1;
      const code = `code-${count}`;
      codes.set(code, { asked, claims });
      const state = asked.get("state") ?? "";
      return new URLSearchParams({ code, state, iss: ISSUER });
    },
    signWith: (other) => {
      signer = other;
    },
    answerNext: (answer) => {
      next = answer;
    },
    secretsInHeader,
  };
}
