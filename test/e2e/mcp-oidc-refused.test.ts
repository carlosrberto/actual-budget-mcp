// The oidc mode with a provider of the test's own, a small web server, so
// it can sign what a real one wouldn't: each bad token is refused by the
// built server before any worker starts or Actual is asked. Every reason
// is covered in src/auth/oidc.test.ts; these are the ones that open a
// budget if they are got wrong.

import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { type JWTPayload, SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { OIDC_ENV } from "../../src/auth/oidc-mode.js";
import { FAILED_PAUSE_MS } from "../../src/auth/provider-keys.js";
import {
  type SigningKey,
  signingKey,
} from "../../src/testing/oidc-provider.js";
import { createCleanup } from "../harness/cleanup.js";
import { rawCall } from "./http.js";
import { logLines } from "./mcp.js";
import {
  askWith,
  lastCode,
  type OidcServer,
  startOidcServer,
  untouched,
} from "./oidc.js";

let web: Server;
let issuer: string;
let up = false;
let key: SigningKey;
let oidc: OidcServer;
const cleanup = createCleanup();

beforeAll(async () => {
  key = await signingKey("one");
  web = createServer((request, response) => {
    if (!up) {
      response.writeHead(503).end();
      return;
    }
    const document = request.url?.endsWith("/keys")
      ? { keys: [key.jwk] }
      : { issuer, jwks_uri: `${issuer}/keys` };
    response.end(JSON.stringify(document));
  });
  await new Promise<void>((ready) => web.listen(0, "127.0.0.1", ready));
  issuer = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
  oidc = await cleanup.add(
    startOidcServer({ "user-a": "subject-a" }, async () => ({
      [OIDC_ENV.oidcIssuer]: issuer,
    })),
  );
});

afterAll(async () => {
  await cleanup.stop();
  await new Promise((closed) => web.close(closed));
});

const now = () => Math.floor(Date.now() / 1000);
const token = (claims: JWTPayload = {}, by = key) =>
  new SignJWT({
    iss: issuer,
    aud: oidc.publicUrl,
    sub: "subject-a",
    iat: now(),
    exp: now() + 300,
    ...claims,
  })
    .setProtectedHeader({ alg: by.alg, kid: by.kid })
    .sign(by.privateKey);

const encoded = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

describe("the provider", () => {
  it("may be down when the server starts: a warning, a 503, then it recovers", async () => {
    await vi.waitFor(
      () =>
        expect(logLines(oidc.server.stderr())).toContainEqual(
          expect.objectContaining({
            level: "warn",
            event: "start",
            code: "provider-unreachable",
            message: expect.stringContaining(OIDC_ENV.oidcIssuer),
          }),
        ),
      { timeout: 60_000 },
    );
    const good = await token();
    await untouched(oidc, async () => {
      expect((await askWith(oidc, good)).status).toBe(503);
      expect(await lastCode(oidc.server)).toBe("provider-unreachable");
    });
    up = true;
    await sleep(FAILED_PAUSE_MS + 100);
    expect((await askWith(oidc, good)).status).toBe(200);
  });
});

describe("a client with no token", () => {
  it("is led from the 401 to the provider", async () => {
    const refused = await rawCall(oidc.server.url, {});
    expect(refused.status).toBe(401);
    const challenge = refused.headers.get("www-authenticate") ?? "";
    expect(challenge).not.toContain("error=");
    expect(challenge).toContain('scope="openid"');
    const at = /resource_metadata="([^"]+)"/.exec(challenge)?.[1] ?? "";
    expect(new URL(at).pathname).toBe(
      "/.well-known/oauth-protected-resource/mcp",
    );
    const metadata = await fetch(at);
    expect(metadata.status).toBe(200);
    expect(await metadata.json()).toMatchObject({
      resource: oidc.publicUrl,
      authorization_servers: [issuer],
    });
  });
});

describe("refused before any worker or Actual", () => {
  const cases: [string, string, () => Promise<string>][] = [
    ["expired", "expired-token", () => token({ exp: now() - 60 })],
    ["not valid yet", "token-not-valid-yet", () => token({ nbf: now() + 60 })],
    [
      "another issuer's",
      "wrong-issuer",
      () => token({ iss: "https://x.example" }),
    ],
    [
      "for another server",
      "wrong-audience",
      () => token({ aud: "https://x.example/mcp" }),
    ],
    [
      "signed by someone else",
      "bad-signature",
      async () => token({}, await signingKey("one")),
    ],
    [
      "not signed",
      "algorithm-not-allowed",
      async () => {
        const payload = (await token()).split(".")[1];
        return `${encoded({ alg: "none" })}.${payload}.`;
      },
    ],
    [
      "keyed with the provider's public key",
      "algorithm-not-allowed",
      async () => {
        const payload = (await token()).split(".")[1];
        const signed = `${encoded({ alg: "HS256", kid: "one" })}.${payload}`;
        const mac = createHmac("sha256", JSON.stringify(key.jwk));
        return `${signed}.${mac.update(signed).digest("base64url")}`;
      },
    ],
  ];
  it.each(cases)("a token %s", async (_what, code, make) => {
    const bad = await make();
    await untouched(oidc, async () => {
      expect((await askWith(oidc, bad)).status).toBe(401);
      expect(await lastCode(oidc.server)).toBe(code);
    });
    // The good one still works after it.
    expect((await askWith(oidc, await token())).status).toBe(200);
  });

  it("a token signed by an unknown key, whether or not it is too soon to look for it", async () => {
    const bad = await token({}, await signingKey("two"));
    await untouched(oidc, async () => {
      const { status } = await askWith(oidc, bad);
      expect([status, await lastCode(oidc.server)]).toEqual(
        status === 401 ? [401, "unknown-key"] : [503, "key-not-known-yet"],
      );
    });
    expect((await askWith(oidc, await token())).status).toBe(200);
  });
});
