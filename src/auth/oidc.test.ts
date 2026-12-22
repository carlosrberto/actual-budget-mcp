// The oidc mode with a fake provider: a good token is one person, and
// every other is refused for its own reason. Forged ones are really
// forged: signed with other keys, or with the public key as a secret.

import { createHmac } from "node:crypto";
import { exportSPKI, importJWK } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { fakeList, fakePerson, found } from "../testing/fake-people.js";
import {
  DISCOVERY_URL,
  fakeProvider,
  ISSUER,
  PUBLIC_URL,
  type SigningKey,
  signingKey,
} from "../testing/oidc-provider.js";
import { CLOCK_SKEW_SECONDS } from "./access-token.js";
import { createOidcAuth } from "./oidc.js";
import type { OidcAuthConfig } from "./oidc-config.js";

const METADATA_URL =
  "https://mcp.example.com/.well-known/oauth-protected-resource/mcp";
const NO_TOKEN = `Bearer realm="actual-budget-mcp", resource_metadata="${METADATA_URL}", scope="openid email"`;
const BAD_TOKEN = `Bearer realm="actual-budget-mcp", error="invalid_token", error_description="The access token is malformed, expired or not for this server", resource_metadata="${METADATA_URL}", scope="openid email"`;

const CONFIG: OidcAuthConfig = {
  mode: "oidc",
  issuer: ISSUER,
  publicUrl: PUBLIC_URL,
  audiences: [PUBLIC_URL],
  claim: ["sub"],
  scopes: ["openid", "email"],
};

let key: SigningKey;
beforeAll(async () => {
  key = await signingKey("one");
});

function setup(change: Partial<OidcAuthConfig> = {}) {
  const provider = fakeProvider(key);
  const people = fakeList({
    "subject-a": found(fakePerson("user-a")),
    "subject-b": found(fakePerson("user-b")),
  });
  const { authenticator, publicDocuments } = createOidcAuth(
    { ...CONFIG, ...change },
    { ...provider, people },
  );
  const ask = (...tokens: string[]) =>
    authenticator.authenticate({
      authorization: tokens.map((token) => `Bearer ${token}`),
    });
  const askWith = async (claims: Record<string, unknown>, header = {}) =>
    ask(await provider.token(key, claims, header));
  return { provider, people, authenticator, publicDocuments, ask, askWith };
}

const refused = (code: string) => ({
  kind: "refused",
  code,
  challenge: BAD_TOKEN,
});
const USER_A = { kind: "person", principalId: "user-a" };

const base64url = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

describe("a good token", () => {
  it("is its person's", async () => {
    const { askWith } = setup();
    expect(await askWith({})).toEqual(USER_A);
    expect(await askWith({ sub: "subject-b" })).toEqual({
      kind: "person",
      principalId: "user-b",
    });
  });

  it.each(["at+jwt", "application/at+jwt", "JWT", undefined])(
    "may call itself %s",
    async (typ) => {
      const { askWith } = setup();
      expect(await askWith({}, typ === undefined ? {} : { typ })).toEqual(
        USER_A,
      );
    },
  );

  it("may be for others too, if it is for this server", async () => {
    const { askWith } = setup();
    expect(
      await askWith({ aud: ["https://other.example", PUBLIC_URL] }),
    ).toEqual(USER_A);
  });

  it("is for this server by any of the audiences configured, and no other", async () => {
    const { askWith } = setup({ audiences: ["client-1", "client-2"] });
    expect(await askWith({ aud: "client-2" })).toEqual(USER_A);
    expect(await askWith({ aud: PUBLIC_URL })).toEqual(
      refused("wrong-audience"),
    );
  });

  it.each(["PS256", "ES256", "ES384", "EdDSA"])(
    "may be signed with %s",
    async (alg) => {
      const other = await signingKey("other", alg);
      const { provider, ask } = setup();
      provider.publish(other);
      expect(await ask(await provider.token(other))).toEqual(USER_A);
    },
  );
});

describe("refused with a 401", () => {
  it("no token: the challenge says where to sign in, and names no error", async () => {
    const { authenticator, provider } = setup();
    expect(await authenticator.authenticate({})).toEqual({
      kind: "refused",
      code: "no-token",
      challenge: NO_TOKEN,
    });
    expect(provider.asked).toEqual([]);
  });

  it("two tokens, though each is good", async () => {
    const { provider, ask } = setup();
    const token = await provider.token(key);
    expect(await ask(token, token)).toEqual(refused("malformed-token"));
    expect(provider.asked).toEqual([]);
  });

  it.each(["nonsense", "a.b.c", `abm_${"A".repeat(43)}`, "a.b.c.d.e"])(
    "what isn't a JWT: %s",
    async (token) => {
      const { provider, ask } = setup();
      expect(await ask(token)).toEqual(refused("malformed-token"));
      expect(provider.asked).toEqual([]);
    },
  );

  it("a forged signature: another key under the provider's name for it", async () => {
    const { provider, ask } = setup();
    const forger = await signingKey("one");
    expect(await ask(await provider.token(forger))).toEqual(
      refused("bad-signature"),
    );
  });

  it("claims changed after it was signed", async () => {
    const { provider, ask } = setup();
    const [header, payload, signature] = (await provider.token(key)).split(".");
    const claims = JSON.parse(
      Buffer.from(payload ?? "", "base64url").toString(),
    );
    const changed = base64url({ ...claims, sub: "subject-b" });
    expect(await ask(`${header}.${changed}.${signature}`)).toEqual(
      refused("bad-signature"),
    );
  });

  it.each(["none", "None", "NONE"])("no signature: alg %s", async (alg) => {
    const { provider, ask } = setup();
    const [, payload, signature] = (await provider.token(key)).split(".");
    for (const signed of ["", signature]) {
      const answer = await ask(`${base64url({ alg })}.${payload}.${signed}`);
      expect(answer.kind).toBe("refused");
      expect(answer).toMatchObject({
        code: expect.stringMatching(
          /^(algorithm-not-allowed|malformed-token)$/,
        ),
      });
    }
    expect(provider.asked).toEqual([]);
  });

  it("an HMAC whose secret is the provider's public key", async () => {
    const { provider, ask } = setup();
    const publicKey = await importJWK(key.jwk, "RS256", { extractable: true });
    const pem = await exportSPKI(publicKey as CryptoKey);
    const payload = (await provider.token(key)).split(".")[1];
    for (const secret of [pem, pem.trim(), JSON.stringify(key.jwk)]) {
      const signed = `${base64url({ alg: "HS256", kid: "one" })}.${payload}`;
      const mac = createHmac("sha256", secret).update(signed);
      expect(await ask(`${signed}.${mac.digest("base64url")}`)).toEqual(
        refused("algorithm-not-allowed"),
      );
    }
    expect(provider.asked).toEqual([]);
  });

  it("a key the provider doesn't publish", async () => {
    const { provider, ask } = setup();
    expect(await ask(await provider.token(await signingKey("two")))).toEqual(
      refused("unknown-key"),
    );
  });

  it("a key the token brings with it", async () => {
    const { provider, ask } = setup();
    const own = await signingKey("one");
    const token = await provider.token(own, {}, { jwk: own.jwk });
    expect(await ask(token)).toEqual(refused("bad-signature"));
  });

  it("an extension it calls critical, which nobody here knows", async () => {
    const { provider, ask } = setup();
    const [, payload, signature] = (await provider.token(key)).split(".");
    const header = base64url({ alg: "RS256", kid: "one", crit: ["x"], x: 1 });
    expect(await ask(`${header}.${payload}.${signature}`)).toEqual(
      refused("malformed-token"),
    );
  });

  it.each([
    ["wrong-issuer", { iss: "https://evil.example" }],
    ["wrong-issuer", { iss: `${ISSUER}/` }],
    ["wrong-issuer", { iss: undefined }],
    ["wrong-audience", { aud: "https://other.example/mcp" }],
    ["wrong-audience", { aud: [] }],
    ["wrong-audience", { aud: `${PUBLIC_URL}/` }],
    ["wrong-audience", { aud: undefined }],
    ["malformed-token", { exp: undefined }],
  ])("%s: %j", async (code, claims) => {
    const { askWith } = setup();
    expect(await askWith(claims)).toEqual(refused(code));
  });

  it.each(["logout+jwt", "dpop+jwt", "application/secevent+jwt"])(
    "another kind of JWT: %s",
    async (typ) => {
      const { askWith } = setup();
      expect(await askWith({}, { typ })).toEqual(refused("wrong-token-type"));
    },
  );

  it("an ID token, when it says it is one", async () => {
    const { askWith } = setup();
    expect(await askWith({ c_hash: "x" })).toEqual(refused("id-token"));
    // Some providers' access tokens have these as well.
    expect(await askWith({ at_hash: "x", nonce: "x" })).toEqual(USER_A);
  });

  it("one past its time, allowing for the clocks", async () => {
    const { provider, ask } = setup();
    const token = await provider.token(key);
    provider.pass((300 + CLOCK_SKEW_SECONDS - 1) * 1000);
    expect(await ask(token)).toEqual(USER_A);
    provider.pass(1000);
    expect(await ask(token)).toEqual(refused("expired-token"));
  });

  it.each(["nbf", "iat"])("one before its time, by %s", async (claim) => {
    const { provider, askWith } = setup();
    const at = provider.now().getTime() / 1000 + CLOCK_SKEW_SECONDS;
    expect(await askWith({ [claim]: at })).toEqual(USER_A);
    expect(await askWith({ [claim]: at + 1 })).toEqual(
      refused("token-not-valid-yet"),
    );
  });
});

describe("a good token of someone not served", () => {
  it("is a 403, with no challenge", async () => {
    const { askWith } = setup();
    expect(await askWith({ sub: "subject-c" })).toEqual({
      kind: "forbidden",
      code: "unknown-identity",
    });
    expect(await askWith({ sub: undefined })).toEqual({
      kind: "forbidden",
      code: "claim-missing",
    });
  });

  it("is told by the claim configured, not by sub", async () => {
    const { askWith } = setup({ claim: ["groups"] });
    expect(await askWith({ sub: "subject-a", groups: ["x"] })).toEqual({
      kind: "forbidden",
      code: "unknown-identity",
    });
    expect(await askWith({ sub: "x", groups: "subject-a" })).toEqual(USER_A);
  });
});

describe("who the directory says a good token is of", () => {
  it("is asked with the issuer and the claim, for each token", async () => {
    const { people, askWith } = setup({ claim: ["up", "id"] });
    await askWith({ up: { id: "subject-a" } });
    await askWith({ up: { id: ["subject-a"] } });
    expect(people.asked).toEqual([
      { issuer: ISSUER, claim: "/up/id", value: "subject-a" },
      // A list stays one: an enrolled person is never matched by it.
      { issuer: ISSUER, claim: "/up/id", value: ["subject-a"] },
    ]);
  });

  it("is refused at once when the answer changes", async () => {
    const { people, askWith } = setup();
    expect(await askWith({})).toEqual(USER_A);
    people.answers.delete("subject-a");
    expect(await askWith({})).toEqual({
      kind: "forbidden",
      code: "unknown-identity",
    });
  });

  it.each([
    [{ kind: "several" }, { kind: "forbidden", code: "ambiguous-identity" }],
    [
      { kind: "refused", code: "person-disabled" },
      { kind: "forbidden", code: "person-disabled" },
    ],
    [
      { kind: "unavailable", code: "list-unreadable" },
      { kind: "unavailable", code: "list-unreadable" },
    ],
  ] as const)("is nobody for %j", async (says, answer) => {
    const { people, askWith } = setup();
    people.answers.set("subject-a", says);
    expect(await askWith({})).toEqual(answer);
  });
});

it("can't tell, for a good token, while the provider can't be read", async () => {
  const { provider, ask } = setup();
  const token = await provider.token(key);
  provider.answers[DISCOVERY_URL] = new Error("ECONNREFUSED");
  expect(await ask(token)).toEqual({
    kind: "unavailable",
    code: "provider-unreachable",
  });
});

it("publishes where to sign in, at the address its challenge names", () => {
  const { publicDocuments } = setup();
  expect([...publicDocuments]).toEqual([
    [
      new URL(METADATA_URL).pathname,
      {
        resource: PUBLIC_URL,
        resource_name: "Actual Budget MCP server",
        authorization_servers: [ISSUER],
        scopes_supported: ["openid", "email"],
        bearer_methods_supported: ["header"],
      },
    ],
  ]);
});
