// An AI app that gets its tokens from this server, played with the MCP SDK's
// own client: from the server's address alone it finds out where to send its
// person, trades the code, and renews by itself. It is on "this computer", so
// what its person's browser is sent back to is a port it listens on.
//
// What it asks goes through a gate that lets by only the addresses that have
// to be public (docs/auth/oauth.md): one more would fail the test.

import { createServer } from "node:http";
import {
  Client,
  type OAuthClientInformationMixed,
  type OAuthClientProvider,
  type OAuthTokens,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";

/** The paths an app's own servers ask for, and nothing else. */
export const PUBLIC_PATHS: readonly string[] = [
  "/mcp",
  "/.well-known/oauth-protected-resource/mcp",
  "/.well-known/oauth-authorization-server",
  "/token",
  "/revoke",
];

/** How it says who it is: by its document, or by an ID it was given. */
export type Identity =
  | { readonly document: string }
  | { readonly clientId: string; readonly secret: string | null };

export interface PlayedApp {
  /** Asks the server for anything; where its person is sent. */
  begin(): Promise<URL>;
  /** Its person's browser came back, at this address. */
  finish(at: URL): Promise<void>;
  /** The client, connected; it renews its tokens by itself. */
  connect(): Promise<Client>;
  tokens(): OAuthTokens;
  /** Every token it was given, to look for where none may be. */
  readonly given: readonly string[];
  /** How many times it had to send its person to the browser. */
  sentToBrowser(): number;
  readonly returnAddress: string;
  stop(): Promise<void>;
}

/** Starts one; `identityAt` is told where it is sent back to. */
export async function playedApp(
  publicUrl: string,
  identityAt: (returnAddress: string) => Identity | Promise<Identity>,
): Promise<PlayedApp> {
  const listener = createServer((_, response) => response.end("Go back"));
  await new Promise<void>((resolve) =>
    listener.listen(0, "127.0.0.1", resolve),
  );
  const address = listener.address();
  if (address === null || typeof address === "string") throw new Error("port");
  const returnAddress = `http://localhost:${address.port}/callback`;
  const identity = await identityAt(returnAddress);

  let information: OAuthClientInformationMixed | undefined =
    "document" in identity
      ? undefined
      : {
          client_id: identity.clientId,
          ...(identity.secret === null
            ? {}
            : { client_secret: identity.secret }),
        };
  let tokens: OAuthTokens | undefined;
  let verifier = "";
  const sentTo: URL[] = [];
  const given: string[] = [];
  const provider: OAuthClientProvider = {
    redirectUrl: returnAddress,
    clientMetadata: { redirect_uris: [returnAddress] },
    ...("document" in identity ? { clientMetadataUrl: identity.document } : {}),
    clientInformation: () => information,
    saveClientInformation: (saved) => {
      information = saved;
    },
    tokens: () => tokens,
    saveTokens: (saved) => {
      tokens = saved;
      given.push(saved.access_token, saved.refresh_token ?? "");
    },
    redirectToAuthorization: (url) => {
      sentTo.push(url);
    },
    saveCodeVerifier: (made) => {
      verifier = made;
    },
    codeVerifier: () => verifier,
    // Its warnings are about storing what this keeps in memory.
    sdkLogger: {},
  };
  const { origin } = new URL(publicUrl);
  const transport = () =>
    new StreamableHTTPClientTransport(new URL(publicUrl), {
      authProvider: provider,
      fetch: (url, init) => {
        const to = new URL(url);
        if (to.origin !== origin || !PUBLIC_PATHS.includes(to.pathname)) {
          throw new Error(`The app asked for ${to.origin}${to.pathname}`);
        }
        return fetch(to, init);
      },
    });
  const newClient = () => new Client({ name: "e2e", version: "0.0.0" });
  let asking: StreamableHTTPClientTransport | undefined;

  return {
    async begin() {
      asking = transport();
      const refused = await newClient()
        .connect(asking)
        .then(
          () => undefined,
          (thrown: unknown) => thrown,
        );
      const to = sentTo.at(-1);
      if (to === undefined) {
        throw new Error("It was sent nowhere", { cause: refused });
      }
      return to;
    },
    async finish(at) {
      if (!at.href.startsWith(`${returnAddress}?`)) {
        throw new Error(`The browser is at ${at.origin}${at.pathname}`);
      }
      await asking?.finishAuth(at.searchParams);
    },
    async connect() {
      const client = newClient();
      await client.connect(transport());
      return client;
    },
    tokens() {
      if (tokens === undefined) throw new Error("It has no tokens");
      return tokens;
    },
    given,
    sentToBrowser: () => sentTo.length,
    returnAddress,
    stop: () =>
      new Promise((resolve) => {
        listener.close(() => resolve());
        listener.closeAllConnections();
      }),
  };
}
