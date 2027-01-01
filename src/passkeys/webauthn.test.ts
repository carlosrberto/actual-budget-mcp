// What a browser is asked, and which answers are good: with real keys, by a
// device in software, one thing wrong at a time.

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createAuthenticator, type Twist } from "../testing/authenticator.js";
import { keptIn } from "./kept-in.js";
import { createWebauthn, type Made } from "./webauthn.js";

const ORIGIN = "https://mcp.example.com";
const webauthn = createWebauthn({
  id: "mcp.example.com",
  origin: ORIGIN,
  name: "Actual Budget MCP",
});
const handle = randomBytes(32).toString("base64url");
const newChallenge = () => randomBytes(32).toString("base64url");

const toCreate = (challenge: string, have: Made[] = []) =>
  webauthn.toCreate({ challenge, name: "Alex", handle, have });

/** A device that has one passkey, and that passkey as the server keeps it. */
async function withPasskey(synced = false) {
  const device = createAuthenticator(ORIGIN, { synced });
  const challenge = newChallenge();
  const made = await webauthn.made(
    device.create(await toCreate(challenge)),
    challenge,
  );
  if (made === null) throw new Error("not made");
  return { device, passkey: made };
}

describe("making a passkey", () => {
  it("asks for one that verifies its person and needs no name", async () => {
    const challenge = newChallenge();
    const { passkey } = await withPasskey();
    const options = await toCreate(challenge, [passkey]);
    expect(options).toMatchObject({
      challenge,
      rp: { id: "mcp.example.com", name: "Actual Budget MCP" },
      user: { id: handle, name: "Alex", displayName: "Alex" },
      attestation: "none",
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "required",
      },
      excludeCredentials: [
        {
          id: passkey.id,
          type: "public-key",
          transports: ["internal", "hybrid"],
        },
      ],
    });
  });

  it("gives what is kept of it", async () => {
    const challenge = newChallenge();
    const device = createAuthenticator(ORIGIN, {
      synced: true,
      aaguid: "fbfc3007-154e-4ecc-8c0b-6e020557d7bd",
    });
    const made = await webauthn.made(
      device.create(await toCreate(challenge), {
        transports: ["internal", "internal", "by pigeon", 7],
      }),
      challenge,
    );
    expect(made).toMatchObject({
      counter: 0,
      transports: ["internal"],
      backedUp: true,
      aaguid: "fbfc3007-154e-4ecc-8c0b-6e020557d7bd",
    });
    expect(keptIn(made?.aaguid ?? "")).toBe("Apple Passwords");
    expect(keptIn("00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it.each<[string, Twist]>([
    ["another address", { origin: "https://mcp.example.org" }],
    ["another port", { origin: `${ORIGIN}:8443` }],
    ["another RP ID", { rpId: "example.com" }],
    ["another challenge", { challenge: newChallenge() }],
    ["a use, and not a making", { type: "webauthn.get" }],
    ["a frame of another site", { crossOrigin: true }],
    ["a person not verified", { isVerified: false }],
    ["nobody there", { isPresent: false }],
    [
      "a certificate",
      { attestation: ["packed", new Map([["x5c", [Buffer.from("made up")]]])] },
    ],
    [
      "a maker's statement with no signature",
      { attestation: ["packed", new Map()] },
    ],
  ])("refuses an answer with %s", async (_, twist) => {
    const challenge = newChallenge();
    const answer = createAuthenticator(ORIGIN).create(
      await toCreate(challenge),
      twist,
    );
    expect(await webauthn.made(answer, challenge)).toBeNull();
  });

  it.each(["", "null", "{}", "[]", '"text"', "{", '{"response":{}}'])(
    "refuses %j, and doesn't fail",
    async (answer) => {
      expect(await webauthn.made(answer, newChallenge())).toBeNull();
      expect(webauthn.saidBy(answer)).toBeNull();
    },
  );
});

describe("using a passkey", () => {
  it("asks for no one's in particular, or for one of these", async () => {
    const challenge = newChallenge();
    const any = await webauthn.toUse({ challenge });
    expect(any).toMatchObject({
      challenge,
      rpId: "mcp.example.com",
      userVerification: "required",
    });
    expect(any.allowCredentials).toBeUndefined();
    const { passkey } = await withPasskey();
    expect(await webauthn.toUse({ challenge, among: [passkey] })).toMatchObject(
      { allowCredentials: [{ id: passkey.id }] },
    );
  });

  it("says whose it is, and counts its uses", async () => {
    const { device, passkey } = await withPasskey();
    const challenge = newChallenge();
    const answer = device.get(await webauthn.toUse({ challenge }));
    expect(webauthn.saidBy(answer)).toEqual({ id: passkey.id, handle });
    expect(await webauthn.used(answer, challenge, passkey)).toEqual({
      counter: 1,
      backedUp: false,
    });
  });

  it("takes one that is synced, whose counter stays at 0", async () => {
    const { device, passkey } = await withPasskey(true);
    for (let nth = 0; nth < 2; nth += 1) {
      const challenge = newChallenge();
      const answer = device.get(await webauthn.toUse({ challenge }));
      expect(await webauthn.used(answer, challenge, passkey)).toEqual({
        counter: 0,
        backedUp: true,
      });
    }
  });

  it.each<[string, Twist]>([
    ["another address", { origin: "https://mcp.example.org" }],
    ["another RP ID", { rpId: "example.com" }],
    ["another challenge", { challenge: newChallenge() }],
    ["a making, and not a use", { type: "webauthn.create" }],
    ["a frame of another site", { crossOrigin: true }],
    ["a person not verified", { isVerified: false }],
    ["nobody there", { isPresent: false }],
    ["a signature that isn't one", { signature: randomBytes(70) }],
  ])("refuses an answer with %s", async (_, twist) => {
    const { device, passkey } = await withPasskey();
    const challenge = newChallenge();
    const answer = device.get(await webauthn.toUse({ challenge }), twist);
    expect(await webauthn.used(answer, challenge, passkey)).toBeNull();
  });

  it("refuses a copy, whose counter is behind", async () => {
    const { device, passkey } = await withPasskey();
    const challenge = newChallenge();
    const answer = device.get(await webauthn.toUse({ challenge }));
    expect(
      await webauthn.used(answer, challenge, { ...passkey, counter: 5 }),
    ).toBeNull();
  });

  it("refuses an answer by another's key, or for another passkey", async () => {
    const { device, passkey } = await withPasskey();
    const other = await withPasskey();
    const challenge = newChallenge();
    const answer = device.get(await webauthn.toUse({ challenge }));
    const { publicKey } = other.passkey;
    expect(
      await webauthn.used(answer, challenge, { ...passkey, publicKey }),
    ).toBeNull();
    expect(await webauthn.used(answer, challenge, other.passkey)).toBeNull();
  });

  it("says so when an answer doesn't say whose it is", async () => {
    const { device, passkey } = await withPasskey();
    const options = await webauthn.toUse({ challenge: newChallenge() });
    expect(webauthn.saidBy(device.get(options, { handle: null }))).toEqual({
      id: passkey.id,
      handle: null,
    });
  });
});
