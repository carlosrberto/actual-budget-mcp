// Signs a person in to a page of this server's own, at the provider of the
// `oidc` mode: the authorization code flow, with PKCE, `state` and `nonce`
// always (decision 0022). It gives an ID token's claims, or why not; what
// they allow is someone else's to say. The access token is not looked at,
// nor kept.
//
// Read in oauth4webapi 3.8.9 (build/index.js) and relied on:
//
// - `validateAuthResponse` checks `iss` (when sent, or when the provider
//   says it sends it) before `state`, both before an `error`; a parameter
//   sent twice is refused.
// - `processAuthorizationCodeResponse` with an `expectedNonce` requires an
//   ID token, and checks its `iss`, `aud`, `azp`, `exp`, `iat`, `nbf` and
//   `nonce`. It does not check the signature: the token came straight from
//   the provider. It is checked here all the same, with the keys and the
//   algorithms an access token is checked with. Its issuer and audience are
//   given to `jose` too: a second check, which no test can tell from the
//   first, for the day the library's changes.
// - It reads `Date.now()`, with a skew the client may have: our clock's.
// - It follows no redirect, and has no limit of time or size: the fetch it
//   is given has both.

import { jwtVerify } from "jose";
import * as oauth from "oauth4webapi";
import {
  ALGORITHMS,
  CLOCK_SKEW_SECONDS,
  refusalOf,
  type TokenRefusal,
} from "./access-token.js";
import { limitedText } from "./limited-text.js";
import {
  createProviderKeys,
  MAX_AGE_MS,
  MAX_DOCUMENT_BYTES,
  type ProviderDeps,
  ProviderError,
  type ProviderProblem,
} from "./provider-keys.js";
import { secureUrl } from "./secure-url.js";

/** For each request to the provider. */
const FETCH_TIMEOUT_MS = 5000;

export interface SignInConfig {
  readonly issuer: string;
  readonly client: {
    readonly id: string;
    /** None for a public client. */
    readonly secret?: string;
  };
  /** Where the provider sends the browser back, exactly as registered. */
  readonly redirectUri: string;
  readonly scopes: readonly string[];
}

/** What only the browser that left may bring back; for its sealed cookie. */
export interface Pending {
  readonly state: string;
  readonly nonce: string;
  readonly verifier: string;
}

export type SignInRefusal =
  | TokenRefusal
  /** `state` or `iss` isn't ours: another browser's answer, or a forged one. */
  | "answer-not-ours"
  /** The provider, or the person there, said no. */
  | "sign-in-declined"
  /** The code was used, is too old, or was someone else's. */
  | "code-refused"
  /** The provider doesn't take the page's client or its secret. */
  | "client-refused"
  /** The ID token is missing, or isn't for this very sign-in. */
  | "bad-id-token";

export interface Unavailable {
  readonly kind: "unavailable";
  readonly code: ProviderProblem;
}

export type SignInStart =
  | { readonly kind: "go"; readonly url: string; readonly pending: Pending }
  | Unavailable;

export type SignInEnd =
  | {
      readonly kind: "signed-in";
      readonly claims: Readonly<Record<string, unknown>>;
    }
  | { readonly kind: "refused"; readonly code: SignInRefusal }
  | Unavailable;

/** Neither rejects, nor says anything of a code or a token. */
export interface OidcSignIn {
  /**
   * With `askWho`, the provider is asked to have them sign in though it
   * remembers them, so that they can be another user there. It may not
   * listen, and nothing here relies on it. With `maxAgeSeconds`, it is asked to
   * when they signed in longer ago, and to say when they did, which is for
   * whoever asks to check (signed-in-at.ts).
   */
  start(how?: {
    readonly askWho: boolean;
    readonly maxAgeSeconds?: number;
  }): Promise<SignInStart>;
  /** `answer` is what the browser was sent back with. */
  finish(answer: URLSearchParams, pending: Pending): Promise<SignInEnd>;
}

class Refused extends Error {
  constructor(readonly code: SignInRefusal) {
    super(code);
  }
}

export function createOidcSignIn(
  config: SignInConfig,
  deps: ProviderDeps,
): OidcSignIn {
  const { issuer, redirectUri, scopes } = config;
  const keys = createProviderKeys(issuer, deps);
  const options = {
    [oauth.customFetch]: limitedFetch(deps.fetch),
    // Only to this machine, for trying it out (secure-url.ts).
    [oauth.allowInsecureRequests]: issuer.startsWith("http:"),
  };
  const metadata = createMetadata(issuer, options, deps.now);
  const client = (): oauth.Client => ({
    client_id: config.client.id,
    [oauth.clockSkew]: Math.round((deps.now().getTime() - Date.now()) / 1000),
    [oauth.clockTolerance]: CLOCK_SKEW_SECONDS,
  });

  const claimsFor = async (answer: URLSearchParams, pending: Pending) => {
    const server = await metadata();
    const code = codeFrom(server, client(), answer, pending.state);
    const response = await oauth
      .authorizationCodeGrantRequest(
        server,
        client(),
        clientAuthentication(server, config.client.secret),
        code,
        redirectUri,
        pending.verifier,
        options,
      )
      .catch(() => {
        throw new ProviderError("provider-unreachable");
      });
    if (response.status >= 500) throw new ProviderError("provider-unreachable");
    const tokens = await oauth
      .processAuthorizationCodeResponse(server, client(), response, {
        expectedNonce: pending.nonce,
        requireIdToken: true,
      })
      .catch((thrown: unknown) => {
        throw new Refused(refusedCode(thrown));
      });
    return signedClaims(tokens.id_token ?? "");
  };

  const signedClaims = async (idToken: string) => {
    try {
      const { payload } = await jwtVerify(idToken, keys.find, {
        algorithms: [...ALGORITHMS],
        issuer,
        audience: config.client.id,
        clockTolerance: CLOCK_SKEW_SECONDS,
        currentDate: deps.now(),
      });
      return payload;
    } catch (thrown) {
      if (thrown instanceof ProviderError) throw thrown;
      throw new Refused(refusalOf(thrown));
    }
  };

  return {
    async start({ askWho, maxAgeSeconds } = { askWho: false }) {
      try {
        const server = await metadata();
        const pending = {
          state: oauth.generateRandomState(),
          nonce: oauth.generateRandomNonce(),
          verifier: oauth.generateRandomCodeVerifier(),
        };
        const url = new URL(server.authorization_endpoint ?? "");
        const asked = {
          response_type: "code",
          client_id: config.client.id,
          redirect_uri: redirectUri,
          scope: scopes.join(" "),
          state: pending.state,
          nonce: pending.nonce,
          code_challenge: await oauth.calculatePKCECodeChallenge(
            pending.verifier,
          ),
          code_challenge_method: "S256",
          // `login` and not `select_account` (OpenID Connect Core 3.1.2.1): a
          // provider that keeps one account at a time has none to choose from.
          ...(askWho ? { prompt: "login" } : {}),
          ...(maxAgeSeconds === undefined
            ? {}
            : { max_age: String(maxAgeSeconds) }),
        };
        for (const [name, value] of Object.entries(asked)) {
          url.searchParams.set(name, value);
        }
        return { kind: "go", url: url.href, pending };
      } catch (thrown) {
        return unavailable(thrown);
      }
    },

    async finish(answer, pending) {
      try {
        const claims = await claimsFor(answer, pending);
        return { kind: "signed-in", claims };
      } catch (thrown) {
        if (thrown instanceof Refused) {
          return { kind: "refused", code: thrown.code };
        }
        return unavailable(thrown);
      }
    },
  };
}

function unavailable(thrown: unknown): Unavailable {
  const code =
    thrown instanceof ProviderError ? thrown.code : "provider-misconfigured";
  return { kind: "unavailable", code };
}

/** The answer's code, once it is known to be to our own question. */
function codeFrom(
  server: oauth.AuthorizationServer,
  client: oauth.Client,
  answer: URLSearchParams,
  state: string,
): URLSearchParams {
  let ours: URLSearchParams;
  try {
    ours = oauth.validateAuthResponse(server, client, answer, state);
  } catch (thrown) {
    throw new Refused(
      thrown instanceof oauth.AuthorizationResponseError
        ? "sign-in-declined"
        : "answer-not-ours",
    );
  }
  if (!ours.get("code")) throw new Refused("answer-not-ours");
  return ours;
}

function refusedCode(thrown: unknown): SignInRefusal {
  if (thrown instanceof oauth.WWWAuthenticateChallengeError) {
    return "client-refused";
  }
  if (thrown instanceof oauth.ResponseBodyError) {
    // RFC 6749, section 5.2.
    return thrown.error === "invalid_client" ||
      thrown.error === "unauthorized_client"
      ? "client-refused"
      : "code-refused";
  }
  return "bad-id-token";
}

/**
 * With the secret in the header, which every provider must take (RFC 6749,
 * section 2.3.1), unless it says that it only takes it in the body.
 */
function clientAuthentication(
  server: oauth.AuthorizationServer,
  secret: string | undefined,
): oauth.ClientAuth {
  if (secret === undefined) return oauth.None();
  const takes = server.token_endpoint_auth_methods_supported;
  return takes?.includes("client_secret_post") &&
    !takes.includes("client_secret_basic")
    ? oauth.ClientSecretPost(secret)
    : oauth.ClientSecretBasic(secret);
}

type RequestOptions = Pick<
  oauth.DiscoveryRequestOptions,
  typeof oauth.customFetch | typeof oauth.allowInsecureRequests
>;

/** The provider's own description, read again as its keys are. */
function createMetadata(
  issuer: string,
  options: RequestOptions,
  now: () => Date,
): () => Promise<oauth.AuthorizationServer> {
  let held: { server: oauth.AuthorizationServer; at: number } | null = null;
  return async () => {
    const at = now().getTime();
    if (held !== null && at >= held.at && at - held.at < MAX_AGE_MS) {
      return held.server;
    }
    const url = new URL(issuer);
    const response = await oauth.discoveryRequest(url, options).catch(() => {
      throw new ProviderError("provider-unreachable");
    });
    if (response.status !== 200) {
      throw new ProviderError("provider-unreachable");
    }
    const server = await oauth
      .processDiscoveryResponse(url, response)
      .catch(() => {
        throw new ProviderError("provider-misconfigured");
      });
    // The library compares them as URLs; a token's `iss` is compared as text.
    if (
      server.issuer !== issuer ||
      !isEndpointOf(issuer, server.authorization_endpoint) ||
      !isEndpointOf(issuer, server.token_endpoint)
    ) {
      throw new ProviderError("provider-misconfigured");
    }
    held = { server, at };
    return server;
  };
}

/** As for its keys: plain http only when the provider is on this machine too. */
function isEndpointOf(issuer: string, value: string | undefined): boolean {
  const url = secureUrl(value ?? "");
  return (
    url !== null && (url.protocol === "https:" || issuer.startsWith("http:"))
  );
}

/** A fetch that gives up, on time or on size, before anything is parsed. */
function limitedFetch(fetch: typeof globalThis.fetch) {
  return async (
    url: string,
    {
      body,
      headers,
      method,
      redirect,
    }: oauth.CustomFetchOptions<string, unknown>,
  ): Promise<Response> => {
    const response = await fetch(url, {
      method,
      headers,
      redirect,
      ...(body === undefined ? {} : { body: body as URLSearchParams }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const text = await limitedText(response, MAX_DOCUMENT_BYTES);
    // Some statuses may have no body, not even an empty one.
    return new Response(text === "" ? null : text, {
      status: response.status,
      headers: response.headers,
    });
  };
}
