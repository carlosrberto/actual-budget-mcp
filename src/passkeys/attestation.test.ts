// Which makers' statements reach the library at all: one may have certificates,
// which it would parse, and none is asked for.

import { randomBytes } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { createAuthenticator, type Twist } from "../testing/authenticator.js";
import { createWebauthn } from "./webauthn.js";

const library = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@simplewebauthn/server", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  const verify = original.verifyRegistrationResponse as (
    given: unknown,
  ) => unknown;
  return {
    ...original,
    verifyRegistrationResponse(given: unknown) {
      library.calls += 1;
      return verify(given);
    },
  };
});

const ORIGIN = "https://mcp.example.com";
const webauthn = createWebauthn({
  id: "mcp.example.com",
  origin: ORIGIN,
  name: "A server",
});

async function madeWith(attestation: Twist["attestation"]) {
  const challenge = randomBytes(32).toString("base64url");
  const options = await webauthn.toCreate({
    challenge,
    name: "Alex",
    handle: randomBytes(32).toString("base64url"),
    have: [],
  });
  const answer = createAuthenticator(ORIGIN).create(
    options,
    attestation === undefined ? {} : { attestation },
  );
  return webauthn.made(answer, challenge);
}

beforeEach(() => {
  library.calls = 0;
});

const madeUp = Buffer.from("made up");
it.each<[string, NonNullable<Twist["attestation"]>]>([
  // Its certificates are in the response's own header, and not in `x5c`.
  ["android-safetynet", ["android-safetynet", new Map([["response", madeUp]])]],
  ["packed, with a certificate", ["packed", new Map([["x5c", [madeUp]]])]],
  ["fido-u2f", ["fido-u2f", new Map([["sig", madeUp]])]],
  ["android-key", ["android-key", new Map([["sig", madeUp]])]],
  ["tpm", ["tpm", new Map([["sig", madeUp]])]],
  ["apple", ["apple", new Map()]],
  ["one nobody knows", ["made-up", new Map()]],
  ["none, with something in it", ["none", new Map([["response", madeUp]])]],
])("is refused before the library sees it: %s", async (_, attestation) => {
  expect(await madeWith(attestation)).toBeNull();
  expect(library.calls).toBe(0);
});

it("the library checks one with no certificate", async () => {
  expect(await madeWith(undefined)).not.toBeNull();
  // Signed with the passkey's own key; this one has no signature.
  expect(await madeWith(["packed", new Map()])).toBeNull();
  expect(library.calls).toBe(2);
});
