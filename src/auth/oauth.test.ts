// The `oauth` mode at each request: our own token, whole, for this address
// and of a connection that is still there; and who has that connection now.

import { createPrivateKey } from "node:crypto";
import { join } from "node:path";
import { type JWTPayload, SignJWT } from "jose";
import { afterEach, describe, expect, it } from "vitest";
import { identityKey } from "../connections/holder.js";
import { newSigningKey, signingKeyFrom } from "../connections/signing-key.js";
import {
  createApp,
  identityOf,
  PROVIDER,
  PUBLIC_URL,
  personAs,
  startTestServer,
  TEST_SIGNING_KEY,
  type TestServer,
} from "../testing/connected-app.js";
import { tempDirs } from "../testing/temp-dir.js";
import { createOauthAuth } from "./oauth.js";

const newDir = tempDirs("abm-oauth-");
const running: TestServer[] = [];
afterEach(async () => {
  for (const one of running.splice(0)) await one.close();
});

const ISSUER = "https://mcp.example.com";

async function setup(now = () => new Date()) {
  const t = await startTestServer({ path: join(newDir(), "people.sqlite") });
  running.push(t);
  const auth = createOauthAuth(PUBLIC_URL, null, {
    key: signingKeyFrom(TEST_SIGNING_KEY),
    connections: t.connections,
    holders: {
      provider: PROVIDER,
      people: {
        byId: (id) => t.people.get(id) ?? { kind: "none" },
        find: ({ value }) =>
          [...t.people.values()].find(
            (one) =>
              one.kind === "person" && one.person.identity?.value === value,
          ) ?? { kind: "none" },
      },
    },
    now,
  });
  const ask = (token?: string) =>
    auth.authenticator.authenticate(
      token === undefined ? {} : { authorization: [`Bearer ${token}`] },
    );
  return { ...t, t, auth, ask };
}

describe("a token of ours", () => {
  it("is its person's, until the connection is ended", async () => {
    const { t, ask, connections } = await setup();
    const { access } = await createApp(t).connect();
    expect(await ask(access)).toEqual({
      kind: "person",
      principalId: "person-a",
    });
    connections.endAllOf("person-a");
    expect(await ask(access)).toMatchObject({
      kind: "refused",
      code: "connection-ended",
      challenge: expect.stringContaining('error="invalid_token"'),
    });
  });

  it("is over at its time, to the second", async () => {
    let later = 0;
    const { t, ask } = await setup(() => new Date(Date.now() + later));
    const { access } = await createApp(t).connect();
    later = 59 * 60_000;
    expect((await ask(access)).kind).toBe("person");
    later = 60 * 60_000 + 1000;
    expect(await ask(access)).toMatchObject({ code: "expired-token" });
  });

  it("follows its person: refused, gone, someone else, or not to be told", async () => {
    const { t, ask, people } = await setup();
    const { access } = await createApp(t).connect();
    people.set("person-a", { kind: "refused", code: "server-changed" });
    expect(await ask(access)).toEqual({
      kind: "forbidden",
      code: "server-changed",
    });
    people.set("person-a", { kind: "unavailable", code: "x" });
    expect((await ask(access)).kind).toBe("unavailable");
    people.set("person-a", personAs("person-a", "someone-else"));
    expect(await ask(access)).toMatchObject({ code: "connection-ended" });
    people.delete("person-a");
    expect(await ask(access)).toMatchObject({ code: "connection-ended" });
  });

  it("can't be told when the database can't be read: a 503, not a bad token", async () => {
    const { t, ask, outage } = await setup();
    const { access } = await createApp(t).connect();
    outage.on = true;
    expect(await ask(access)).toEqual({
      kind: "unavailable",
      code: "connections-unavailable",
    });
  });
});

describe("any other token", () => {
  const sign = (
    claims: JWTPayload,
    {
      key = TEST_SIGNING_KEY,
      typ = "at+jwt",
    }: { key?: string; typ?: string } = {},
  ) =>
    new SignJWT({ scope: "budget", ...claims })
      .setProtectedHeader({ alg: "ES256", typ })
      .setIssuedAt()
      .sign(createPrivateKey(key));

  /** A connection of person A's, and a token for it that would be good. */
  async function withConnection() {
    const one = await setup();
    await createApp(one.t).connect();
    const connection = one.connections.listOf("person-a")[0]?.id ?? "";
    const good = {
      iss: ISSUER,
      aud: PUBLIC_URL,
      sub: "person-a",
      exp: Math.floor(Date.now() / 1000) + 60,
      connection,
    };
    return { ...one, good };
  }

  it("is refused, however near it is to one", async () => {
    const { ask, good } = await withConnection();
    expect((await ask(await sign(good))).kind).toBe("person");
    const { exp: _exp, ...endless } = good;
    const tokens: [string, Promise<string>][] = [
      ["unknown-key", sign(good, { key: newSigningKey() })],
      ["wrong type", sign(good, { typ: "JWT" })],
      ["wrong issuer", sign({ ...good, iss: PROVIDER.issuer })],
      ["another address", sign({ ...good, aud: "https://x.example.com/mcp" })],
      ["several", sign({ ...good, aud: [PUBLIC_URL, "https://x.example"] })],
      ["no end", sign(endless)],
      ["another scope", sign({ ...good, scope: "openid" })],
      ["another person", sign({ ...good, sub: "person-b" })],
      ["no connection", sign({ ...good, connection: undefined })],
      ["a list", sign({ ...good, connection: [good.connection] })],
      ["another connection", sign({ ...good, connection: "made-up" })],
    ];
    for (const [what, token] of tokens) {
      expect([what, (await ask(await token)).kind]).toEqual([what, "refused"]);
    }
  });

  it("is refused without a signature, or with one of another kind", async () => {
    const { ask, good } = await withConnection();
    const part = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const claims = part({ ...good, scope: "budget" });
    const none = `${part({ alg: "none", typ: "at+jwt" })}.${claims}.`;
    expect(await ask(none)).toMatchObject({ kind: "refused" });
    const hmac = await new SignJWT({ ...good, scope: "budget" })
      .setProtectedHeader({ alg: "HS256", typ: "at+jwt" })
      .sign(
        signingKeyFrom(TEST_SIGNING_KEY).publicKey.export({
          format: "der",
          type: "spki",
        }),
      );
    expect(await ask(hmac)).toMatchObject({ code: "algorithm-not-allowed" });
  });

  it("is refused when it is a refresh token, a code, or none", async () => {
    const { t, ask } = await setup();
    const { refresh, code } = await createApp(t).connect();
    for (const token of [refresh, code]) {
      expect(await ask(token)).toMatchObject({ code: "malformed-token" });
    }
    expect(await ask()).toMatchObject({
      kind: "refused",
      code: "no-token",
      challenge: expect.stringContaining('scope="budget"'),
    });
  });
});

describe("what it publishes", () => {
  it("is where the tokens are for and who makes them: this server", async () => {
    const { auth } = await setup();
    expect([...auth.publicDocuments.keys()]).toEqual([
      "/.well-known/oauth-protected-resource/mcp",
      "/.well-known/oauth-authorization-server",
    ]);
    expect(
      auth.publicDocuments.get("/.well-known/oauth-protected-resource/mcp"),
    ).toMatchObject({
      resource: PUBLIC_URL,
      authorization_servers: [ISSUER],
      scopes_supported: ["budget"],
    });
  });
});

describe("an identity", () => {
  it("is one text, which another never makes", () => {
    expect(identityKey(identityOf("a"))).not.toBe(identityKey(identityOf("b")));
    expect(identityKey({ issuer: "a", claim: "bc", value: "d" })).not.toBe(
      identityKey({ issuer: "ab", claim: "c", value: "d" }),
    );
  });
});
