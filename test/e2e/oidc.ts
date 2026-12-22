// What must hold with any OIDC provider, for the suites that each start
// one (mcp-oidc-*.test.ts): the built server in the `oidc` mode, and
// people who sign in from its address alone.

import { expect, it, vi } from "vitest";
import { OIDC_ENV } from "../../src/auth/oidc-mode.js";
import { ENV } from "../../src/config.js";
import { type HoldProxy, startHoldProxy } from "../harness/hold-proxy.js";
import {
  CLIENT_ID,
  type OidcProvider,
  OTHER_CLIENT_ID,
  type PersonName,
} from "../harness/oidc-providers.js";
import { context } from "./helpers.js";
import {
  answered,
  deployment,
  freePort,
  type HttpServer,
  type RawAnswer,
  rawCall,
  startHttp,
} from "./http.js";
import { leakedSecrets, logLines } from "./mcp.js";
import { type SignedIn, signIn } from "./sign-in.js";

export interface OidcServer {
  readonly server: HttpServer;
  readonly proxy: HoldProxy;
  readonly publicUrl: string;
  stop(): Promise<void>;
}

/**
 * Starts the server for user A and user B, whose identities are given;
 * `settings` are made from the address it will have.
 */
export async function startOidcServer(
  identities: Readonly<Record<string, string>>,
  settings: (publicUrl: string) => Promise<Record<string, string>>,
): Promise<OidcServer> {
  const proxy = await startHoldProxy(context().serverUrl);
  try {
    const { env } = await deployment(proxy.url, identities);
    const publicUrl = `http://127.0.0.1:${env[ENV.httpPort]}/mcp`;
    const server = await startHttp({
      // The tokens file it names doesn't exist: this mode doesn't read it.
      ...env,
      [ENV.authMode]: "oidc",
      [OIDC_ENV.oidcPublicUrl]: publicUrl,
      ...(await settings(publicUrl)),
    });
    return {
      server,
      proxy,
      publicUrl,
      stop: async () => {
        await server.stop();
        await proxy.close();
      },
    };
  } catch (thrown) {
    // Whoever asked gets no `stop` to call.
    await proxy.close();
    throw thrown;
  }
}

export { freePort };

/** How many log lines each server had when the last request was sent. */
const marks = new WeakMap<HttpServer, number>();

/** Remembers where the log stands, before a request whose line is awaited. */
export function markLog(server: HttpServer): void {
  marks.set(server, logLines(server.stderr()).length);
}

/**
 * The code of the newest line logged since `markLog`. The log never makes
 * a request wait for it (src/log/deferred.ts), so a line can come after
 * the answer; reading the last line at once read the line before it on a
 * slow machine.
 */
export async function lastCode(server: HttpServer): Promise<unknown> {
  const mark = marks.get(server) ?? 0;
  let code: unknown;
  await vi.waitFor(
    () => {
      const fresh = logLines(server.stderr())
        .slice(mark)
        .filter((line) => line.code !== undefined);
      expect(
        fresh.length,
        "a coded log line since the request",
      ).toBeGreaterThan(0);
      code = fresh.at(-1)?.code;
    },
    { timeout: 10_000, interval: 20 },
  );
  return code;
}

/** Runs `ask`, which must reach neither a worker nor Actual. */
export async function untouched(
  { server, proxy }: OidcServer,
  ask: () => Promise<void>,
): Promise<void> {
  const workers = () =>
    logLines(server.stderr()).filter((line) => line.event === "worker").length;
  const before = [workers(), proxy.requests.length];
  await ask();
  expect([workers(), proxy.requests.length]).toEqual(before);
}

export const askWith = (
  { server }: OidcServer,
  token: string,
): Promise<RawAnswer> => {
  markLog(server);
  return rawCall(server.url, { Authorization: `Bearer ${token}` });
};

/** A person's open accounts, as the server gives them. */
async function accountsOf(
  signedIn: SignedIn,
  modern: boolean,
): Promise<string[]> {
  const client = await signedIn.connect({ modern });
  try {
    const result = await client.callTool({
      name: "list_accounts",
      arguments: {},
    });
    expect(result.isError).toBeFalsy();
    const { accounts } = result.structuredContent as unknown as {
      accounts: { id: string }[];
    };
    return accounts.map((account) => account.id).sort();
  } finally {
    await client.close();
  }
}

/** The tests themselves; `running` gives what `beforeAll` started. */
export function itServesWhoSignsIn(
  running: () => { readonly oidc: OidcServer; readonly provider: OidcProvider },
): void {
  const tokens: string[] = [];
  const signInAs = async (name: PersonName, clientId = CLIENT_ID) => {
    const { oidc, provider } = running();
    const form = provider.form(name);
    const signedIn = await signIn(oidc.server.url, { clientId, form });
    tokens.push(signedIn.accessToken);
    return signedIn;
  };

  it("each person signs in and reaches only their own budget", async () => {
    const { userA, userB } = context();
    const [a, b] = [await signInAs("user-a"), await signInAs("user-b")];
    // Asked for this server by its address, as the specification has it.
    expect(a.authorizationUrl.searchParams.get("resource")).toBe(
      running().oidc.publicUrl,
    );
    const openIds = (person: typeof userA) =>
      Object.entries(person.accountIds)
        .filter(([key]) => key !== "wallet")
        .map(([, id]) => id)
        .sort();
    const [ofA, ofB] = await Promise.all([
      accountsOf(a, false),
      accountsOf(b, true),
    ]);
    expect(ofA).toEqual(openIds(userA));
    expect(ofB).toEqual(openIds(userB));
    const served = logLines(running().oidc.server.stderr())
      .filter((line) => line.event === "tool")
      .map((line) => line.principal);
    expect(served.sort()).toEqual(["user-a", "user-b"]);
  });

  it("someone the provider knows and the principals file doesn't gets a 403", async () => {
    const { accessToken } = await signInAs("user-c");
    const { oidc } = running();
    await untouched(oidc, async () => {
      const answer = await askWith(oidc, accessToken);
      expect(answer.status).toBe(403);
      expect(answer.headers.get("www-authenticate")).toBeNull();
      expect(await lastCode(oidc.server)).toBe("unknown-identity");
    });
  });

  it("user A's token for another service of the same provider gets a 401", async () => {
    const { accessToken } = await signInAs("user-a", OTHER_CLIENT_ID);
    const { oidc } = running();
    await untouched(oidc, async () => {
      const answer = await askWith(oidc, accessToken);
      expect(answer.status).toBe(401);
      expect(answer.headers.get("www-authenticate")).toMatch(
        /error="invalid_token".*resource_metadata="/,
      );
      expect(await lastCode(oidc.server)).toBe("wrong-audience");
    });
  });

  it("user A's token changed to say user B gets a 401", async () => {
    const [a, b] = [await signInAs("user-a"), await signInAs("user-b")];
    const [header, , signature] = a.accessToken.split(".");
    const payload = b.accessToken.split(".")[1];
    const { oidc } = running();
    await untouched(oidc, async () => {
      const answer = await askWith(oidc, `${header}.${payload}.${signature}`);
      expect(answer.status).toBe(401);
      expect(await lastCode(oidc.server)).toBe("bad-signature");
    });
  });

  it("no token is in the log or an answer, and stdout is empty", () => {
    const { server } = running().oidc;
    expect(tokens.length).toBeGreaterThan(4);
    const secrets = tokens.flatMap((token) => [
      token,
      token.split(".")[2] ?? "",
    ]);
    expect(leakedSecrets(server.stderr(), secrets)).toEqual([]);
    expect(leakedSecrets(answered.join("\n"), secrets)).toEqual([]);
    expect(server.stdout()).toBe("");
  });
}
