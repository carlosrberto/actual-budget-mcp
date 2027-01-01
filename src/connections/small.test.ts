// The layer's small parts: what is kept for a while, the signing key, the
// addresses, what an app asks, and whose a connection is.

import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Found } from "../principals/directory.js";
import { PROVIDER, personAs } from "../testing/connected-app.js";
import { fakePerson } from "../testing/fake-people.js";
import { addressesOf } from "./addresses.js";
import { authorizationQuery } from "./authorization-query.js";
import { createExpiring } from "./expiring.js";
import { holderOf, identityKey } from "./holder.js";
import { serverMetadata } from "./metadata.js";
import {
  newSigningKey,
  SigningKeyError,
  signingKeyFrom,
} from "./signing-key.js";

describe("what is kept for a while", () => {
  it("goes after its time, and the oldest when there are too many", () => {
    let time = 0;
    const kept = createExpiring<string>({
      lifeS: 10,
      max: 2,
      now: () => new Date(time),
    });
    kept.set("a", "1");
    time = 9_000;
    expect(kept.get("a")).toBe("1");
    time = 10_000;
    expect(kept.get("a")).toBeUndefined();
    kept.set("b", "2");
    kept.set("c", "3");
    kept.set("b", "4");
    kept.set("d", "5");
    expect(["b", "c", "d"].map(kept.get)).toEqual(["4", undefined, "5"]);
    kept.delete("b");
    expect(kept.get("b")).toBeUndefined();
  });
});

describe("the signing key", () => {
  it("is read back as it was made", () => {
    const text = newSigningKey();
    expect(text).toMatch(/^-----BEGIN PRIVATE KEY-----/);
    const { privateKey, publicKey } = signingKeyFrom(text);
    expect([privateKey.type, publicKey.type]).toEqual(["private", "public"]);
  });

  it.each([
    ["nothing", () => ""],
    ["a sealing key", () => "A".repeat(43)],
    [
      "a public key",
      () =>
        signingKeyFrom(newSigningKey())
          .publicKey.export({ format: "pem", type: "spki" })
          .toString(),
    ],
    [
      "a key of another curve",
      () =>
        generateKeyPairSync("ec", { namedCurve: "P-384" })
          .privateKey.export({ format: "pem", type: "pkcs8" })
          .toString(),
    ],
    [
      "a key of another kind",
      () =>
        generateKeyPairSync("ed25519")
          .privateKey.export({ format: "pem", type: "pkcs8" })
          .toString(),
    ],
  ])("isn't %s, and the refusal quotes none of it", (_what, text) => {
    const given = text();
    try {
      signingKeyFrom(given);
      expect.unreachable();
    } catch (thrown) {
      expect(thrown).toBeInstanceOf(SigningKeyError);
      const body = given.split("\n")[1] ?? given;
      if (body !== "") expect(String(thrown)).not.toContain(body);
    }
  });
});

describe("the addresses", () => {
  it("are beside the public one, and the browser's on its own", () => {
    expect(addressesOf("https://mcp.example.com/mcp", null)).toMatchObject({
      issuer: "https://mcp.example.com",
      authorize: "https://mcp.example.com/authorize",
      token: "https://mcp.example.com/token",
      metadataPath: "/.well-known/oauth-authorization-server",
    });
    expect(
      addressesOf("https://example.com/a/mcp", "https://in.example.com/b"),
    ).toMatchObject({
      issuer: "https://example.com/a",
      publicPrefix: "/a",
      authorize: "https://in.example.com/b/authorize",
      revoke: "https://example.com/a/revoke",
      metadataPath: "/.well-known/oauth-authorization-server/a",
    });
  });

  it("are published with what apps look for, and without openid", () => {
    const said = serverMetadata(
      addressesOf("https://mcp.example.com/mcp", null),
    );
    expect(said).toMatchObject({
      issuer: "https://mcp.example.com",
      scopes_supported: ["budget", "offline_access"],
      code_challenge_methods_supported: ["S256"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
    expect(said.token_endpoint_auth_methods_supported).toContain("none");
    expect(JSON.stringify(said)).not.toContain("openid");
    expect(said).not.toHaveProperty("registration_endpoint");
  });
});

describe("what an app asks for", () => {
  it("has our scope and always a question, and the rest as it was", () => {
    const query = new URLSearchParams(
      authorizationQuery(
        "client_id=a&state=s+1&scope=openid+email&nonce=n&prompt=login&x=y",
      ),
    );
    expect(Object.fromEntries(query)).toEqual({
      client_id: "a",
      state: "s 1",
      scope: "budget offline_access",
      prompt: "consent",
    });
  });

  it("is sent on twice if it was, to be refused", () => {
    const query = new URLSearchParams(
      authorizationQuery("redirect_uri=a&redirect_uri=b"),
    );
    expect(query.getAll("redirect_uri")).toEqual(["a", "b"]);
  });
});

describe("whose a connection is", () => {
  const A = personAs("person-a");
  const identityOf = (found: Found) =>
    found.kind === "person" && found.person.identity !== undefined
      ? identityKey(found.person.identity)
      : "";
  const connection = { personId: "person-a", identity: identityOf(A) };
  const holder = (byId: Found, find: Found = byId, provider = PROVIDER) =>
    holderOf(connection, {
      provider,
      people: { byId: () => byId, find: () => find },
    });

  it("is whoever allowed it, while they are who they were", () => {
    expect(holder(A)).toEqual(A);
    expect(holder(personAs("person-a", "someone-else")).kind).toBe("gone");
    expect(holder({ kind: "none" }).kind).toBe("gone");
  });

  it("is refused with another provider or claim, and not gone", () => {
    for (const provider of [
      { ...PROVIDER, issuer: "https://new.example.com" },
      { ...PROVIDER, claim: "email" },
    ]) {
      const changed = { kind: "refused", code: "provider-changed" };
      expect(holder(A, A, provider)).toEqual(changed);
      // The principals file says nobody's provider: they are of the new one.
      const identity = { ...provider, value: "person-a-at-provider" };
      const person = { ...fakePerson("person-a"), identity };
      const moved: Found = { kind: "person", person };
      expect(holder(moved, moved, provider)).toEqual(changed);
      expect(holder({ kind: "none" }, A, provider).kind).toBe("gone");
    }
  });

  it("is an account's of this server's own, whichever provider there is", () => {
    const other = { ...PROVIDER, issuer: "https://new.example.com" };
    for (const provider of [other, null]) {
      const of = (found: Found, hasAccount: boolean) =>
        holderOf(connection, {
          provider,
          hasAccount: () => hasAccount,
          people: { byId: () => found, find: () => found },
        });
      expect(of(A, true)).toEqual(A);
      expect(of(A, false)).toEqual({
        kind: "refused",
        code: "provider-changed",
      });
      // An account doesn't make it anyone else's.
      expect(of(personAs("person-a", "someone-else"), true).kind).toBe("gone");
      expect(of({ kind: "none" }, true).kind).toBe("gone");
      const disabled = { kind: "refused", code: "person-disabled" } as const;
      expect(of(disabled, true)).toEqual(disabled);
    }
  });

  it("is refused for someone who is two people here, or isn't served", () => {
    expect(holder(A, { kind: "several" }).kind).toBe("refused");
    expect(holder({ kind: "refused", code: "server-changed" })).toEqual({
      kind: "refused",
      code: "server-changed",
    });
    expect(holder(A, { kind: "unavailable", code: "x" }).kind).toBe(
      "unavailable",
    );
    expect(holder(A, personAs("person-b")).kind).toBe("gone");
  });
});
