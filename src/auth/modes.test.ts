// The modes as a list: what keeps one from having to know another.

import { describe, expect, it } from "vitest";
import { fakeList } from "../testing/fake-people.js";
import {
  DISCOVERY_URL,
  fakeProvider,
  ISSUER,
  PUBLIC_URL,
  signingKey,
} from "../testing/oidc-provider.js";
import { AUTH_MODES, createAuth } from "./modes.js";

describe("the auth modes", () => {
  it("have a name of their own, and share a variable only as one thing", () => {
    const names = AUTH_MODES.map(({ name }) => name);
    expect(names).toEqual(["tokens", "oidc", "oauth"]);
    // Two that differ and have one name would be two rows of the settings.
    const variables = new Set(AUTH_MODES.flatMap((mode) => mode.variables));
    const called = new Set([...variables].map(({ name }) => name));
    expect(called.size).toBe(variables.size);
  });

  it("are made from the configuration each gave", async () => {
    const readFile = async () => '{"tokens":[]}';
    const provider = fakeProvider();
    const tokens = createAuth(
      { mode: "tokens", tokensFile: "/tokens.json" },
      { readFile, people: fakeList(), ...provider },
    );
    expect(tokens.publicDocuments.size).toBe(0);
    expect(tokens.warnAtStart).toBeUndefined();
  });
});

describe("the oidc mode's word at start", () => {
  const made = (provider: ReturnType<typeof fakeProvider>) =>
    createAuth(
      {
        mode: "oidc",
        issuer: ISSUER,
        publicUrl: PUBLIC_URL,
        audiences: [PUBLIC_URL],
        claim: ["sub"],
        scopes: ["openid"],
      },
      { readFile: async () => "", people: fakeList(), ...provider },
    );

  it("is nothing when the provider answers as it should", async () => {
    const auth = made(fakeProvider(await signingKey("one")));
    expect(await auth.warnAtStart?.()).toBeNull();
  });

  it("names the setting to check, for a provider that is down or another", async () => {
    const provider = fakeProvider(await signingKey("one"));
    provider.answers[DISCOVERY_URL] = new Error("ECONNREFUSED");
    expect(await made(provider).warnAtStart?.()).toEqual({
      code: "provider-unreachable",
      message: expect.stringContaining("ACTUAL_OIDC_ISSUER"),
    });
    provider.answers[DISCOVERY_URL] = { issuer: `${ISSUER}/` };
    expect(await made(provider).warnAtStart?.()).toEqual({
      code: "provider-misconfigured",
      message: expect.stringContaining("to the last slash"),
    });
  });
});
