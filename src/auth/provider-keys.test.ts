// The provider's keys: found by discovery, kept, read again when they may
// have changed but not on anyone's demand, and an outage when they can't
// be had.

import { errors } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import {
  DISCOVERY_URL,
  type FakeProvider,
  fakeProvider,
  ISSUER,
  KEYS_URL,
  type SigningKey,
  signingKey,
} from "../testing/oidc-provider.js";
import {
  createProviderKeys,
  FAILED_PAUSE_MS,
  MAX_AGE_MS,
  MAX_ASKED,
  MAX_DOCUMENT_BYTES,
  REREAD_PAUSE_MS,
} from "./provider-keys.js";

let one: SigningKey;
let two: SigningKey;
beforeAll(async () => {
  [one, two] = await Promise.all([signingKey("one"), signingKey("two")]);
});

function setup(provider: FakeProvider, issuer = ISSUER) {
  const { find: keys, check } = createProviderKeys(issuer, provider);
  const find = (kid: string | undefined) =>
    keys(
      { alg: "RS256", ...(kid === undefined ? {} : { kid }) },
      { payload: "", signature: "" },
    );
  return { find, check, reads: () => provider.asked.length / 2 };
}

const NO_KEY = errors.JWKSNoMatchingKey;
const TOO_SOON = { code: "key-not-known-yet" };
const UNREACHABLE = { code: "provider-unreachable" };
const MISCONFIGURED = { code: "provider-misconfigured" };

describe("the provider's keys", () => {
  it("are found through discovery, and read once for many tokens", async () => {
    const provider = fakeProvider(one, two);
    const { find } = setup(provider);
    expect(provider.asked).toEqual([]);
    await Promise.all([find("one"), find("two"), find("one")]);
    provider.pass(MAX_AGE_MS - 1);
    expect(await find("one")).toMatchObject({ type: "public" });
    expect(provider.asked).toEqual([DISCOVERY_URL, KEYS_URL]);
  });

  it("are read again when a token names a new one: a rotation", async () => {
    const provider = fakeProvider(one);
    const { find, reads } = setup(provider);
    await find("one");
    provider.publish(two);
    provider.pass(REREAD_PAUSE_MS);
    expect(await find("two")).toMatchObject({ type: "public" });
    expect(reads()).toBe(2);
    await expect(find("one")).rejects.toMatchObject(TOO_SOON);
    provider.pass(REREAD_PAUSE_MS);
    await expect(find("one")).rejects.toThrow(NO_KEY);
  });

  it("are not read again on demand, however many unknown keys come", async () => {
    const provider = fakeProvider(one);
    const { find, reads } = setup(provider);
    // Read for this very token, so its key isn't there.
    await expect(find("forged")).rejects.toThrow(NO_KEY);
    for (let i = 0; i < 20; i++) {
      await expect(find(`forged-${i}`)).rejects.toMatchObject(TOO_SOON);
    }
    provider.pass(REREAD_PAUSE_MS - 1);
    await expect(find("forged")).rejects.toThrow(NO_KEY);
    expect(reads()).toBe(1);
    provider.pass(1);
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        expect(find(`forged-${i}`)).rejects.toThrow(NO_KEY),
      ),
    );
    expect(reads()).toBe(2);
  });

  it("once withdrawn are refused each time, whoever else asks for made-up ones", async () => {
    const provider = fakeProvider(one);
    const { find, reads } = setup(provider);
    await find("one");
    provider.publish(two);
    provider.pass(REREAD_PAUSE_MS);
    // Someone else causes the reading that drops it.
    await expect(find("forged-1")).rejects.toThrow(NO_KEY);
    await expect(find("one")).rejects.toMatchObject(TOO_SOON);
    provider.pass(REREAD_PAUSE_MS);
    // And the next one, which settles it all the same.
    await expect(find("forged-2")).rejects.toThrow(NO_KEY);
    for (let i = 0; i < 3; i++) {
      await expect(find("one")).rejects.toThrow(NO_KEY);
    }
    expect(reads()).toBe(3);
  });

  it("are looked for again even if once refused, as they may come later", async () => {
    const provider = fakeProvider(one);
    const { find } = setup(provider);
    await expect(find("two")).rejects.toThrow(NO_KEY);
    provider.publish(one, two);
    provider.pass(REREAD_PAUSE_MS);
    expect(await find("two")).toMatchObject({ type: "public" });
  });

  it("are remembered as asked for up to a limit, the oldest forgotten first", async () => {
    const provider = fakeProvider(one);
    const { find } = setup(provider);
    await expect(find("oldest")).rejects.toThrow(NO_KEY);
    await expect(find("oldest")).rejects.toThrow(NO_KEY);
    for (let i = 0; i < MAX_ASKED; i++)
      await expect(find(`forged-${i}`)).rejects.toMatchObject(TOO_SOON);
    await expect(find("oldest")).rejects.toMatchObject(TOO_SOON);
  });

  it("can't be told from made-up ones just after a rotation", async () => {
    const provider = fakeProvider(one);
    const { find } = setup(provider);
    await find("one");
    provider.publish(one, two);
    await expect(find("two")).rejects.toMatchObject(TOO_SOON);
    expect(await find("one")).toMatchObject({ type: "public" });
    provider.pass(REREAD_PAUSE_MS);
    expect(await find("two")).toMatchObject({ type: "public" });
  });

  it("stop working once withdrawn, after the longest they are kept", async () => {
    const provider = fakeProvider(one, two);
    const { find } = setup(provider);
    await find("one");
    provider.publish(two);
    provider.pass(MAX_AGE_MS);
    await expect(find("one")).rejects.toThrow(NO_KEY);
  });

  it("follow a provider that moves them", async () => {
    const provider = fakeProvider(one);
    const { find } = setup(provider);
    await find("one");
    const moved = "https://id.example.test/moved";
    provider.answers = {
      [DISCOVERY_URL]: { issuer: ISSUER, jwks_uri: moved },
      [moved]: { keys: [two.jwk] },
    };
    provider.pass(REREAD_PAUSE_MS);
    expect(await find("two")).toMatchObject({ type: "public" });
  });

  it("refuse to choose between two for a token that names none", async () => {
    const { find } = setup(fakeProvider(one, two));
    await expect(find(undefined)).rejects.toThrow(
      errors.JWKSMultipleMatchingKeys,
    );
    const { find: findOnly } = setup(fakeProvider(one));
    expect(await findOnly(undefined)).toMatchObject({ type: "public" });
  });
});

describe("a provider that can't be read", () => {
  it("is known before any token comes, and costs no other reading", async () => {
    const provider = fakeProvider(one);
    const good = provider.answers;
    provider.answers = {};
    const { find, check } = setup(provider);
    expect(await check()).toBe("provider-unreachable");
    await expect(find("one")).rejects.toMatchObject(UNREACHABLE);
    expect(provider.asked).toHaveLength(1);
    provider.answers = good;
    provider.pass(FAILED_PAUSE_MS);
    expect(await check()).toBeNull();
    expect(await find("one")).toMatchObject({ type: "public" });
    expect(provider.asked).toHaveLength(3);
  });

  it("is an outage, tried again after a pause and not before", async () => {
    const provider = fakeProvider(one);
    const good = provider.answers;
    provider.answers = { [DISCOVERY_URL]: new Error("ECONNREFUSED") };
    const { find } = setup(provider);
    await expect(find("one")).rejects.toMatchObject(UNREACHABLE);
    provider.answers = good;
    await expect(find("one")).rejects.toMatchObject(UNREACHABLE);
    expect(provider.asked).toHaveLength(1);
    provider.pass(FAILED_PAUSE_MS);
    expect(await find("one")).toMatchObject({ type: "public" });
  });

  it("leaves the keys we have in use, until they are too old", async () => {
    const provider = fakeProvider(one);
    const { find } = setup(provider);
    await find("one");
    provider.answers = {};
    provider.pass(REREAD_PAUSE_MS);
    // It may be a new key: we can't tell.
    await expect(find("two")).rejects.toMatchObject(UNREACHABLE);
    await expect(find("two")).rejects.toMatchObject(UNREACHABLE);
    expect(provider.asked).toHaveLength(3);
    expect(await find("one")).toMatchObject({ type: "public" });
    provider.pass(MAX_AGE_MS);
    await expect(find("one")).rejects.toMatchObject(UNREACHABLE);
  });

  it("is not trusted for longer because the clock went back", async () => {
    const provider = fakeProvider(one);
    const { find } = setup(provider);
    await find("one");
    provider.publish(two);
    provider.pass(-60_000);
    await expect(find("one")).rejects.toThrow(NO_KEY);
  });

  it.each([
    ["another issuer's document", { issuer: `${ISSUER}/`, jwks_uri: KEYS_URL }],
    ["no key set", { issuer: ISSUER }],
    [
      "a key set over plain http",
      { issuer: ISSUER, jwks_uri: "http://id.example.test/keys" },
    ],
    [
      "a key set on this machine, from a provider that isn't",
      { issuer: ISSUER, jwks_uri: "http://localhost:9000/keys" },
    ],
    ["something else", ["hello"]],
    ["null", new Response("null")],
    ["not JSON", new Response("<html>")],
  ])("is misconfigured when discovery has %s", async (_what, document) => {
    const provider = fakeProvider(one);
    provider.answers[DISCOVERY_URL] = document;
    await expect(setup(provider).find("one")).rejects.toMatchObject(
      MISCONFIGURED,
    );
    expect(provider.asked).toEqual([DISCOVERY_URL]);
  });

  it("is misconfigured when the key set isn't one", async () => {
    const provider = fakeProvider(one);
    provider.answers[KEYS_URL] = { keys: "none" };
    await expect(setup(provider).find("one")).rejects.toMatchObject(
      MISCONFIGURED,
    );
  });

  it.each([
    ["discovery", DISCOVERY_URL],
    ["key set", KEYS_URL],
  ])("is misconfigured when its %s is too large", async (_what, url) => {
    const provider = fakeProvider(one);
    const good = JSON.stringify(provider.answers[url]);
    const { find } = setup(provider);
    provider.answers[url] = new Response(
      good.padEnd(MAX_DOCUMENT_BYTES + 1, " "),
    );
    await expect(find("one")).rejects.toMatchObject(MISCONFIGURED);
    provider.answers[url] = new Response(good.padEnd(MAX_DOCUMENT_BYTES, " "));
    provider.pass(FAILED_PAUSE_MS);
    expect(await find("one")).toMatchObject({ type: "public" });
  });

  it("is unreachable when it stops halfway through an answer", async () => {
    const provider = fakeProvider(one);
    provider.answers[KEYS_URL] = new Response(
      new ReadableStream({
        pull: (controller) => controller.error(new Error("aborted")),
      }),
    );
    await expect(setup(provider).find("one")).rejects.toMatchObject(
      UNREACHABLE,
    );
  });

  it.each([302, 500])("is unreachable when it answers %i", async (status) => {
    const provider = fakeProvider(one);
    provider.answers[KEYS_URL] = Response.json({ keys: [one.jwk] }, { status });
    await expect(setup(provider).find("one")).rejects.toMatchObject(
      UNREACHABLE,
    );
  });

  it("isn't followed to another address, nor waited for without end", async () => {
    const provider = fakeProvider(one);
    const given: (RequestInit | undefined)[] = [];
    const { find: keys } = createProviderKeys(ISSUER, {
      now: provider.now,
      fetch: (input, init) => {
        given.push(init);
        return provider.fetch(input, init);
      },
    });
    await keys({ alg: "RS256", kid: "one" }, { payload: "", signature: "" });
    expect(given).toHaveLength(2);
    for (const init of given) {
      expect(init).toMatchObject({ redirect: "manual" });
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });
});

it("may have its key set over plain http when it is on this machine", async () => {
  const issuer = "http://localhost:9000";
  const provider = fakeProvider(one);
  const keysUrl = `${issuer}/keys`;
  provider.answers = {
    [`${issuer}/.well-known/openid-configuration`]: {
      issuer,
      jwks_uri: keysUrl,
    },
    [keysUrl]: { keys: [one.jwk] },
  };
  expect(await setup(provider, issuer).find("one")).toMatchObject({
    type: "public",
  });
});

it("asks for the document of an issuer that ends in a slash", async () => {
  const issuer = "https://id.example.test/";
  const provider = fakeProvider(one);
  provider.answers["https://id.example.test/.well-known/openid-configuration"] =
    { issuer, jwks_uri: KEYS_URL };
  expect(await setup(provider, issuer).find("one")).toMatchObject({
    type: "public",
  });
});
