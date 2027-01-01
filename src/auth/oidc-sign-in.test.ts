// Signing in at a fake provider: a good sign-in gives the ID token's
// claims, and each thing that can be wrong with one refuses it.

import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  DISCOVERY_URL,
  ISSUER,
  KEYS_URL,
  type SigningKey,
  signingKey,
} from "../testing/oidc-provider.js";
import {
  AUTHORIZE_URL,
  PAGE_CLIENT,
  signInProvider,
} from "../testing/sign-in-provider.js";
import { createOidcSignIn, type SignInConfig } from "./oidc-sign-in.js";
import { MAX_DOCUMENT_BYTES } from "./provider-keys.js";

const REDIRECT = "https://mcp.example.com/enroll/callback";
const CONFIG: SignInConfig = {
  issuer: ISSUER,
  client: PAGE_CLIENT,
  redirectUri: REDIRECT,
  scopes: ["openid", "groups"],
};

let key: SigningKey;
let otherKey: SigningKey;
beforeAll(async () => {
  key = await signingKey("one");
  otherKey = await signingKey("one");
});

function setup(change: Partial<SignInConfig> = {}, publicClient = false) {
  const provider = signInProvider(key, { publicClient });
  const signIn = createOidcSignIn({ ...CONFIG, ...change }, provider);
  const start = async () => {
    const started = await signIn.start();
    if (started.kind !== "go") throw new Error(started.code);
    return started;
  };
  return { provider, signIn, start };
}

const refused = (code: string) => ({ kind: "refused", code });
const unavailable = (code: string) => ({ kind: "unavailable", code });

describe("the question", () => {
  it("is a code's, with PKCE, state and nonce, new each time", async () => {
    const { start } = setup();
    const { url, pending } = await start();
    expect(url.startsWith(`${AUTHORIZE_URL}?`)).toBe(true);
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
      response_type: "code",
      client_id: PAGE_CLIENT.id,
      redirect_uri: REDIRECT,
      scope: "openid groups",
      state: pending.state,
      nonce: pending.nonce,
      code_challenge: createHash("sha256")
        .update(pending.verifier)
        .digest("base64url"),
      code_challenge_method: "S256",
    });
    const again = (await start()).pending;
    expect(again.state).not.toBe(pending.state);
    expect(again.nonce).not.toBe(pending.nonce);
    expect(again.verifier).not.toBe(pending.verifier);
  });

  it("has the provider ask who they are only when told to", async () => {
    const { signIn } = setup();
    const promptOf = async (...how: Parameters<typeof signIn.start>) => {
      const started = await signIn.start(...how);
      if (started.kind !== "go") throw new Error(started.code);
      return new URL(started.url).searchParams.get("prompt");
    };
    expect(await promptOf({ askWho: true })).toBe("login");
    expect(await promptOf({ askWho: false })).toBeNull();
    expect(await promptOf()).toBeNull();
  });

  it("isn't asked while the provider can't be read, and is after", async () => {
    const { provider, signIn } = setup();
    const good = provider.answers[DISCOVERY_URL];
    provider.answers[DISCOVERY_URL] = new Error("down");
    expect(await signIn.start()).toEqual(unavailable("provider-unreachable"));
    provider.answers[DISCOVERY_URL] = good;
    expect((await signIn.start()).kind).toBe("go");
  });

  it.each([
    ["another issuer", { issuer: `${ISSUER}/` }],
    // One URL, but not the text a token's `iss` is compared with.
    ["its issuer in capitals", { issuer: ISSUER.replace("id.", "ID.") }],
    ["no authorization endpoint", { authorization_endpoint: undefined }],
    ["no token endpoint", { token_endpoint: undefined }],
    ["one over plain http", { token_endpoint: "http://id.example.test/t" }],
    ["one on this machine", { token_endpoint: "http://127.0.0.1/t" }],
    ["too much of it", { padding: "x".repeat(MAX_DOCUMENT_BYTES) }],
  ])("isn't asked of a provider with %s", async (_, change) => {
    const { provider, signIn } = setup();
    const good = provider.answers[DISCOVERY_URL] as object;
    provider.answers[DISCOVERY_URL] = { ...good, ...change };
    expect((await signIn.start()).kind).toBe("unavailable");
  });
});

describe("the answer", () => {
  it("gives the claims, with the secret sent in the header", async () => {
    const { provider, signIn, start } = setup();
    const { url, pending } = await start();
    const answer = provider.approve(url, { groups: ["budgets"] });
    expect(await signIn.finish(answer, pending)).toEqual({
      kind: "signed-in",
      claims: expect.objectContaining({
        sub: "subject-a",
        groups: ["budgets"],
      }),
    });
    expect(provider.secretsInHeader).toEqual([true]);
  });

  it("gives them to a public client, and to one that sends its secret in the body", async () => {
    const open = setup({ client: { id: PAGE_CLIENT.id } }, true);
    const one = await open.start();
    const claims = await open.signIn.finish(
      open.provider.approve(one.url),
      one.pending,
    );
    expect(claims.kind).toBe("signed-in");

    const { provider, signIn, start } = setup();
    provider.answers[DISCOVERY_URL] = {
      ...(provider.answers[DISCOVERY_URL] as object),
      token_endpoint_auth_methods_supported: ["client_secret_post"],
    };
    const { url, pending } = await start();
    const answer = await signIn.finish(provider.approve(url), pending);
    expect(answer.kind).toBe("signed-in");
    expect(provider.secretsInHeader).toEqual([false]);
  });

  it("is refused a second time", async () => {
    const { provider, signIn, start } = setup();
    const { url, pending } = await start();
    const answer = provider.approve(url);
    await signIn.finish(answer, pending);
    expect(await signIn.finish(answer, pending)).toEqual(
      refused("code-refused"),
    );
  });

  it.each([
    ["another state", { state: "x" }],
    ["no state", { state: undefined }],
    ["another provider's iss", { iss: "https://other.example.test" }],
    ["no iss, though the provider sends one", { iss: undefined }],
    ["no code", { code: undefined }],
  ])("is refused with %s, and no code is traded", async (_, change) => {
    const { provider, signIn, start } = setup();
    const { url, pending } = await start();
    const answer = provider.approve(url);
    for (const [name, value] of Object.entries(change)) {
      if (value === undefined) answer.delete(name);
      else answer.set(name, value);
    }
    expect(await signIn.finish(answer, pending)).toEqual(
      refused("answer-not-ours"),
    );
    expect(provider.secretsInHeader).toEqual([]);
  });

  it("is refused for another browser's question", async () => {
    const { provider, signIn, start } = setup();
    const [mine, theirs] = [await start(), await start()];
    const answer = provider.approve(theirs.url);
    expect(await signIn.finish(answer, mine.pending)).toEqual(
      refused("answer-not-ours"),
    );
  });

  it("is refused by the provider with another verifier", async () => {
    const { provider, signIn, start } = setup();
    const { url, pending } = await start();
    const other = { ...pending, verifier: "v".repeat(43) };
    expect(await signIn.finish(provider.approve(url), other)).toEqual(
      refused("code-refused"),
    );
  });

  it("says that the person, or the provider, declined", async () => {
    const { signIn, start } = setup();
    const { pending } = await start();
    const answer = new URLSearchParams({
      error: "access_denied",
      state: pending.state,
      iss: ISSUER,
    });
    expect(await signIn.finish(answer, pending)).toEqual(
      refused("sign-in-declined"),
    );
  });

  it("says that the provider doesn't take this client", async () => {
    const wrong = setup({ client: { id: PAGE_CLIENT.id, secret: "wrong" } });
    const { url, pending } = await wrong.start();
    const answer = wrong.provider.approve(url);
    expect(await wrong.signIn.finish(answer, pending)).toEqual(
      refused("client-refused"),
    );
  });

  it.each([
    ["no answer", new Error("down")],
    ["an error of its own", new Response("", { status: 502 })],
  ])("can't be told with %s to the code", async (_, answer) => {
    const { provider, signIn, start } = setup();
    const { url, pending } = await start();
    provider.answerNext(answer);
    expect(await signIn.finish(provider.approve(url), pending)).toEqual(
      unavailable("provider-unreachable"),
    );
  });
});

describe("the ID token", () => {
  const seconds = (at: Date) => Math.floor(at.getTime() / 1000);
  const finishWith = async (
    claims: Record<string, unknown>,
    change: (setup_: ReturnType<typeof setup>) => void = () => undefined,
  ) => {
    const made = setup();
    const { url, pending } = await made.start();
    change(made);
    return made.signIn.finish(made.provider.approve(url, claims), pending);
  };

  it.each([
    ["for another client", { aud: "mcp-client" }],
    ["for another beside us", { aud: [PAGE_CLIENT.id, "mcp-client"] }],
    ["for no one", { aud: undefined }],
    ["of another provider", { iss: "https://other.example.test" }],
    ["with another nonce", { nonce: "x" }],
    ["with no nonce", { nonce: undefined }],
    ["with no subject", { sub: undefined }],
    ["that never ends", { exp: undefined }],
    ["of another time", { exp: 1000, iat: 900 }],
  ])("is refused %s", async (_, claims) => {
    expect(await finishWith(claims)).toEqual(refused("bad-id-token"));
  });

  it("is refused when it ended, by this server's clock", async () => {
    const { provider, signIn, start } = setup();
    const { url, pending } = await start();
    const exp = seconds(provider.now()) + 60;
    const answer = provider.approve(url, { exp });
    const later = provider.approve(url, { exp });
    provider.pass(80_000);
    expect((await signIn.finish(answer, pending)).kind).toBe("signed-in");
    provider.pass(20_000);
    expect(await signIn.finish(later, pending)).toEqual(
      refused("bad-id-token"),
    );
  });

  it("is refused when another key signed it, though it came from the provider", async () => {
    const answer = await finishWith({}, ({ provider }) =>
      provider.signWith(otherKey),
    );
    expect(answer).toEqual(refused("bad-signature"));
  });

  it("can't be told while the keys can't be read", async () => {
    const answer = await finishWith({}, ({ provider }) => {
      provider.answers[KEYS_URL] = new Error("down");
    });
    expect(answer).toEqual(unavailable("provider-unreachable"));
  });

  it("is refused when there is none, or what comes isn't an answer", async () => {
    const withAnswer = (body: unknown) =>
      finishWith({}, ({ provider }) =>
        provider.answerNext(Response.json(body)),
      );
    const access = { access_token: "a", token_type: "Bearer" };
    expect(await withAnswer(access)).toEqual(refused("bad-id-token"));
    expect(await withAnswer({ ...access, id_token: "x" })).toEqual(
      refused("bad-id-token"),
    );
    expect(await withAnswer([])).toEqual(refused("bad-id-token"));
  });
});
