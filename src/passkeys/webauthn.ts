// Passkeys as WebAuthn has them: what a browser is asked, and whether its
// answer is good. The only module that imports @simplewebauthn/server, which a
// lint rule keeps so: everyone else has the `Webauthn` below. It decides
// nothing of whose a passkey is, nor whether a challenge was used before.
//
// Read in @simplewebauthn/server 14.2.1 (esm/) and relied on:
//
// - `verifyRegistrationResponse` and `verifyAuthenticationResponse` check the
//   type, the challenge, the origin, the RP ID's hash, that someone was there
//   and, as asked here, that the device verified them (WebAuthn Level 3, 7.1
//   and 7.2). They throw for most of what is wrong, with what was sent in the
//   error's text, so no error of theirs goes further than here; a signature
//   that isn't good is `verified: false`.
// - A counter that didn't go up is refused, unless both are 0, as they stay for
//   a passkey that is synced.
// - A challenge given as a text would be encoded once more: it is given as bytes.
// - They let an answer from a frame of another site by when the browser doesn't
//   name that site (helpers/verifyTopOrigin.js). Here none is good.
// - An attestation with certificates has them parsed, where all three of the
//   library's advisories were. They aren't always in `x5c`: those of
//   "android-safetynet" are in the header of the JWS in `response`. None is
//   asked for, so only the two forms with no certificate reach the library:
//   "none", and "packed" signed with the passkey's own key. Any other is
//   refused before, one that a later version adds too.
// - Its metadata services start disabled, and are never turned on: it asks
//   nothing of the network.

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import {
  decodeAttestationObject,
  decodeClientDataJSON,
} from "@simplewebauthn/server/helpers";

/** Who a passkey is for: this server, by the name browsers know it by. */
export interface RelyingParty {
  /** The host of the page's address. */
  readonly id: string;
  /** The page's address, as a browser says where it is. */
  readonly origin: string;
  /** What the device calls it. */
  readonly name: string;
}

/** What a passkey is checked with. Nothing in it is a secret. */
export interface Checked {
  readonly id: string;
  /** In COSE, as the device gave it. */
  readonly publicKey: Uint8Array;
  readonly counter: number;
}

/** What is known of a passkey as it is made. */
export interface Made extends Checked {
  /** How a browser may reach it, as it said. */
  readonly transports: readonly string[];
  /** Whether its maker keeps a copy of it, so that it is on other devices. */
  readonly backedUp: boolean;
  /** Which kind of device or password manager it is in, by its AAGUID. */
  readonly aaguid: string;
}

/** What a browser is asked, as JSON for its own helpers. */
export type Options = Readonly<Record<string, unknown>>;

type Known = Pick<Made, "id" | "transports">;

export interface Webauthn {
  readonly relyingParty: RelyingParty;
  /** To make one. `challenge` is random bytes, in base64url. */
  toCreate(asked: {
    readonly challenge: string;
    /** What the device shows of who it is for. */
    readonly name: string;
    /** What the passkey carries of whose it is: random, and no name. */
    readonly handle: string;
    /** Those they have: a device that has one makes no other. */
    readonly have: readonly Known[];
  }): Promise<Options>;
  /** To use one: one of these, or whichever the person picks. */
  toUse(asked: {
    readonly challenge: string;
    readonly among?: readonly Known[];
  }): Promise<Options>;
  /** Null for an answer that isn't good, whatever is wrong with it. */
  made(answer: string, challenge: string): Promise<Made | null>;
  /**
   * Which passkey an answer says it is from, and whose, if it says: nothing is
   * checked.
   */
  saidBy(
    answer: string,
  ): { readonly id: string; readonly handle: string | null } | null;
  /** The passkey's counter now; null for an answer that isn't good. */
  used(
    answer: string,
    challenge: string,
    passkey: Checked,
  ): Promise<{ readonly counter: number; readonly backedUp: boolean } | null>;
}

/** Ed25519, ES256 and RS256: between them, every device there is. */
const ALGORITHMS = [-8, -7, -257];

/** What the specification has for when someone must be verified (15.1). */
const TIMEOUT_MS = 5 * 60_000;

/** Those of WebAuthn Level 3, 5.8.4; anything else an answer says is left. */
const TRANSPORTS = [
  "ble",
  "hybrid",
  "internal",
  "nfc",
  "smart-card",
  "usb",
] as const;
type Transport = (typeof TRANSPORTS)[number];

const isTransport = (value: unknown): value is Transport =>
  TRANSPORTS.some((known) => known === value);

const described = (known: readonly Known[]) =>
  known.map(({ id, transports }) => ({
    id,
    transports: transports.filter(isTransport),
  }));

const bytesOf = (base64url: string) =>
  new Uint8Array(Buffer.from(base64url, "base64url"));

/** An answer's text as an object, which is all that is known of it yet. */
function objectFrom(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const isFramed = (clientDataJSON: string) =>
  decodeClientDataJSON(clientDataJSON).crossOrigin === true;

/** Whether its maker's statement is one that can have no certificate. */
function isPlain(attestationObject: string): boolean {
  const decoded = decodeAttestationObject(bytesOf(attestationObject));
  const format: unknown = decoded.get("fmt");
  const statement: unknown = decoded.get("attStmt");
  if (!(statement instanceof Map)) return false;
  return format === "none"
    ? statement.size === 0
    : format === "packed" && !statement.has("x5c");
}

export function createWebauthn(relyingParty: RelyingParty): Webauthn {
  const { id: rpID, origin, name: rpName } = relyingParty;
  const expected = {
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  };
  return {
    relyingParty,

    async toCreate({ challenge, name, handle, have }) {
      const options = await generateRegistrationOptions({
        rpName,
        rpID,
        userName: name,
        userDisplayName: name,
        userID: bytesOf(handle),
        challenge: bytesOf(challenge),
        timeout: TIMEOUT_MS,
        attestationType: "none",
        supportedAlgorithmIDs: ALGORITHMS,
        excludeCredentials: described(have),
        authenticatorSelection: {
          // Kept with who it is for, so that signing in asks for no name.
          residentKey: "required",
          userVerification: "required",
        },
      });
      return { ...options };
    },

    async toUse({ challenge, among }) {
      const options = await generateAuthenticationOptions({
        rpID,
        challenge: bytesOf(challenge),
        timeout: TIMEOUT_MS,
        userVerification: "required",
        ...(among === undefined ? {} : { allowCredentials: described(among) }),
      });
      return { ...options };
    },

    async made(answer, challenge) {
      try {
        const response = objectFrom(answer) as never as Parameters<
          typeof verifyRegistrationResponse
        >[0]["response"];
        const { clientDataJSON, attestationObject } = response.response;
        if (isFramed(clientDataJSON) || !isPlain(attestationObject)) {
          return null;
        }
        const { verified, registrationInfo } = await verifyRegistrationResponse(
          {
            ...expected,
            response,
            expectedChallenge: challenge,
            supportedAlgorithmIDs: ALGORITHMS,
          },
        );
        if (!verified || registrationInfo === undefined) return null;
        const { credential, credentialBackedUp, aaguid } = registrationInfo;
        const said: unknown = credential.transports;
        return {
          id: credential.id,
          publicKey: credential.publicKey,
          counter: credential.counter,
          transports: Array.isArray(said)
            ? [...new Set(said.filter(isTransport))]
            : [],
          backedUp: credentialBackedUp,
          aaguid,
        };
      } catch {
        return null;
      }
    },

    saidBy(answer) {
      const said = objectFrom(answer);
      const response = said?.response as { userHandle?: unknown } | undefined;
      const handle = response?.userHandle;
      const id = said?.id;
      // Who isn't known yet is known by it alone (7.2, step 6): whoever asks
      // one of those refuses an answer without it.
      return typeof id === "string"
        ? { id, handle: typeof handle === "string" ? handle : null }
        : null;
    },

    async used(answer, challenge, { id, publicKey, counter }) {
      try {
        const response = objectFrom(answer) as never as Parameters<
          typeof verifyAuthenticationResponse
        >[0]["response"];
        if (response.id !== id || isFramed(response.response.clientDataJSON)) {
          return null;
        }
        const { verified, authenticationInfo } =
          await verifyAuthenticationResponse({
            ...expected,
            response,
            expectedChallenge: challenge,
            credential: { id, publicKey: new Uint8Array(publicKey), counter },
          });
        return verified
          ? {
              counter: authenticationInfo.newCounter,
              backedUp: authenticationInfo.credentialBackedUp,
            }
          : null;
      } catch {
        return null;
      }
    },
  };
}
