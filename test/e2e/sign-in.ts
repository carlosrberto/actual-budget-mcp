// Signs a person in as an MCP client does, from nothing but the server's
// address: the SDK's own client gets the 401, finds the provider through
// the metadata, and asks it for a code; here a browser is played, which
// fills in the provider's form; the SDK's client then trades the code for
// a token and connects with it. Only the client's id is known beforehand,
// as with a client registered by hand.

import {
  Client,
  type OAuthClientProvider,
  type OAuthTokens,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { CALLBACK_URL } from "../harness/oidc-providers.js";

export interface SignIn {
  readonly clientId: string;
  /** What is typed in the provider's form, by the field's name. */
  readonly form: Readonly<Record<string, string>>;
}

export interface SignedIn {
  readonly accessToken: string;
  /** What says to the client who signed in; never meant for this server. */
  readonly idToken: string | undefined;
  /** Where the client was sent to sign in. */
  readonly authorizationUrl: URL;
  /** Connects with the token; rejects when the server refuses it. */
  connect(options?: { readonly modern?: boolean }): Promise<Client>;
}

/** Runs the whole sign-in against the server at `serverUrl`. */
export async function signIn(
  serverUrl: string,
  who: SignIn,
): Promise<SignedIn> {
  let sentTo: URL | undefined;
  let tokens: OAuthTokens | undefined;
  let verifier = "";
  const provider: OAuthClientProvider = {
    redirectUrl: CALLBACK_URL,
    clientMetadata: { redirect_uris: [CALLBACK_URL] },
    clientInformation: () => ({ client_id: who.clientId }),
    tokens: () => tokens,
    saveTokens: (given) => {
      tokens = given;
    },
    redirectToAuthorization: (url) => {
      sentTo = url;
    },
    saveCodeVerifier: (given) => {
      verifier = given;
    },
    codeVerifier: () => verifier,
    // Its warnings are about storing what this keeps in memory.
    sdkLogger: {},
  };
  const transport = () =>
    new StreamableHTTPClientTransport(new URL(serverUrl), {
      authProvider: provider,
    });
  const first = transport();
  let refused: unknown;
  await new Client({ name: "e2e", version: "0.0.0" })
    .connect(first)
    .catch((error) => {
      refused = error;
    });
  if (sentTo === undefined) {
    throw new Error("The client was not sent to sign in", { cause: refused });
  }
  await first.finishAuth(await browse(sentTo, who.form));
  const accessToken = tokens?.access_token;
  if (accessToken === undefined) throw new Error("The client got no token");
  return {
    accessToken,
    idToken: tokens?.id_token,
    authorizationUrl: sentTo,
    async connect(options = {}) {
      const client = new Client(
        { name: "e2e", version: "0.0.0" },
        options.modern
          ? { versionNegotiation: { mode: { pin: "2026-07-28" } } }
          : {},
      );
      await client.connect(
        // Without a way to sign in again, so a refusal is the answer.
        new StreamableHTTPClientTransport(new URL(serverUrl), {
          requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
        }),
      );
      return client;
    },
  };
}

/** More pages than any sign-in here has. */
const MAX_PAGES = 12;

/**
 * Follows a sign-in page by page, with cookies, submitting each form with
 * `fields`, until it is sent back to the client; what it brings there.
 */
async function browse(
  start: URL,
  fields: Readonly<Record<string, string>>,
): Promise<URLSearchParams> {
  const cookies = new Map<string, string>();
  let url = start;
  let body: URLSearchParams | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const response = await fetch(url, {
      redirect: "manual",
      headers: {
        cookie: [...cookies]
          .map(([name, value]) => `${name}=${value}`)
          .join("; "),
      },
      ...(body === undefined ? {} : { method: "POST", body }),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
      if (name !== undefined) cookies.set(name, value ?? "");
    }
    const html = await response.text();
    const next = response.headers.get("location");
    if (next !== null) {
      url = new URL(next, url);
      body = undefined;
      if (url.href.startsWith(CALLBACK_URL)) return url.searchParams;
      continue;
    }
    const form = /<form[^>]*>[\s\S]*?<\/form>/i.exec(html)?.[0];
    if (form === undefined) {
      throw new Error(`No form at ${url.pathname} (${response.status})`);
    }
    const action = attribute(form, "action");
    if (action !== undefined && action !== "") url = new URL(action, url);
    body = new URLSearchParams(fields);
    for (const [input] of form.matchAll(/<input[^>]*type="hidden"[^>]*>/gi)) {
      const name = attribute(input, "name");
      if (name !== undefined) body.set(name, attribute(input, "value") ?? "");
    }
  }
  throw new Error("The sign-in didn't end");
}

function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}="([^"]*)"`, "i")
    .exec(tag)?.[1]
    ?.replaceAll("&amp;", "&");
}

/** A token's claims, read without checking anything, as its holder can. */
export function claimsOf(token: string): Record<string, unknown> {
  return JSON.parse(
    Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
  );
}
