// A device with passkeys, in software, for unit tests: it answers as a browser
// does, with real keys and signatures, so that the library that checks them
// runs for real. Each part of an answer can be made wrong by a test.
//
// The bytes are those of WebAuthn Level 3, 6.1 (authenticator data) and 6.5.4
// (the attestation object), in CBOR (RFC 8949) by the few rules they need.

import {
  createHash,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  sign,
} from "node:crypto";

const head = (major: number, length: number): Buffer =>
  length < 24
    ? Buffer.from([(major << 5) | length])
    : length < 256
      ? Buffer.from([(major << 5) | 24, length])
      : Buffer.from([(major << 5) | 25, length >> 8, length & 0xff]);

type Cbor = number | string | Buffer | Map<Cbor, Cbor> | readonly Cbor[];

function cbor(value: Cbor): Buffer {
  if (typeof value === "number") {
    return value >= 0 ? head(0, value) : head(1, -1 - value);
  }
  if (typeof value === "string") {
    const text = Buffer.from(value, "utf8");
    return Buffer.concat([head(3, text.length), text]);
  }
  if (Buffer.isBuffer(value)) {
    return Buffer.concat([head(2, value.length), value]);
  }
  if (value instanceof Map) {
    const parts = [...value].flatMap(([key, one]) => [cbor(key), cbor(one)]);
    return Buffer.concat([head(5, value.size), ...parts]);
  }
  return Buffer.concat([head(4, value.length), ...value.map(cbor)]);
}

const sha256 = (data: string | Buffer) =>
  createHash("sha256").update(data).digest();

/** An EC key as COSE has it (RFC 9053, 7.1.1). */
function coseOf(key: KeyObject): Buffer {
  const { x = "", y = "" } = key.export({ format: "jwk" });
  return cbor(
    new Map<Cbor, Cbor>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(x, "base64url")],
      [-3, Buffer.from(y, "base64url")],
    ]),
  );
}

interface Held {
  readonly id: string;
  readonly rpId: string;
  readonly handle: string;
  readonly privateKey: KeyObject;
  counter: number;
}

/** What a test makes wrong, or other than usual, in one answer. */
export interface Twist {
  readonly origin?: string;
  readonly rpId?: string;
  readonly challenge?: string;
  readonly type?: string;
  readonly crossOrigin?: boolean;
  readonly isVerified?: boolean;
  readonly isPresent?: boolean;
  readonly counter?: number;
  readonly handle?: string | null;
  readonly attestation?: readonly [string, Map<Cbor, Cbor>];
  readonly transports?: unknown;
  readonly signature?: Buffer;
}

export interface Authenticator {
  /** As `navigator.credentials.create`, its answer as the page sends it. */
  create(options: unknown, twist?: Twist): string;
  /** As `navigator.credentials.get`, with the last passkey made for it. */
  get(options: unknown, twist?: Twist): string;
}

/** What is read of the options a page has. */
interface Asked {
  readonly challenge: string;
  readonly rp?: { readonly id: string };
  readonly rpId?: string;
  readonly user?: { readonly id: string };
  readonly allowCredentials?: readonly { readonly id: string }[];
}

export function createAuthenticator(
  origin: string,
  how: { readonly aaguid?: string; readonly synced?: boolean } = {},
): Authenticator {
  const held: Held[] = [];
  const aaguid = Buffer.from(
    (how.aaguid ?? "0".repeat(32)).replaceAll("-", ""),
    "hex",
  );
  const synced = how.synced ?? false;

  const clientData = (type: string, challenge: string, twist: Twist) =>
    Buffer.from(
      JSON.stringify({
        type: twist.type ?? type,
        challenge: twist.challenge ?? challenge,
        origin: twist.origin ?? origin,
        crossOrigin: twist.crossOrigin ?? false,
      }),
    );

  const dataOf = (rpId: string, counter: number, twist: Twist, more = 0) => {
    const flags =
      (twist.isPresent === false ? 0 : 0x01) |
      (twist.isVerified === false ? 0 : 0x04) |
      (synced ? 0x18 : 0) |
      more;
    const count = Buffer.alloc(4);
    count.writeUInt32BE(twist.counter ?? counter);
    return Buffer.concat([
      sha256(twist.rpId ?? rpId),
      Buffer.from([flags]),
      count,
    ]);
  };

  return {
    create(options, twist = {}) {
      const { challenge, rp, user } = options as Asked;
      const { publicKey, privateKey } = generateKeyPairSync("ec", {
        namedCurve: "P-256",
      });
      const id = randomBytes(32);
      const passkey: Held = {
        id: id.toString("base64url"),
        rpId: rp?.id ?? "",
        handle: user?.id ?? "",
        privateKey,
        counter: 0,
      };
      held.push(passkey);
      const data = Buffer.concat([
        dataOf(passkey.rpId, 0, twist, 0x40),
        aaguid,
        Buffer.from([id.length >> 8, id.length & 0xff]),
        id,
        coseOf(publicKey),
      ]);
      const [fmt, statement] = twist.attestation ?? ["none", new Map()];
      const object = cbor(
        new Map<Cbor, Cbor>([
          ["fmt", fmt],
          ["attStmt", statement],
          ["authData", data],
        ]),
      );
      return JSON.stringify({
        id: passkey.id,
        rawId: passkey.id,
        type: "public-key",
        clientExtensionResults: {},
        response: {
          clientDataJSON: clientData(
            "webauthn.create",
            challenge,
            twist,
          ).toString("base64url"),
          attestationObject: object.toString("base64url"),
          transports: twist.transports ?? ["internal", "hybrid"],
        },
      });
    },

    get(options, twist = {}) {
      const { challenge, rpId = "", allowCredentials = [] } = options as Asked;
      const passkey = held.findLast(
        (one) =>
          one.rpId === rpId &&
          (allowCredentials.length === 0 ||
            allowCredentials.some(({ id }) => id === one.id)),
      );
      if (passkey === undefined) throw new Error("no passkey for that");
      // One that is synced counts nothing.
      if (!synced) passkey.counter += 1;
      const client = clientData("webauthn.get", challenge, twist);
      const data = dataOf(rpId, passkey.counter, twist);
      const signature =
        twist.signature ??
        sign(
          "sha256",
          Buffer.concat([data, sha256(client)]),
          passkey.privateKey,
        );
      const handle = twist.handle === undefined ? passkey.handle : twist.handle;
      return JSON.stringify({
        id: passkey.id,
        rawId: passkey.id,
        type: "public-key",
        clientExtensionResults: {},
        response: {
          clientDataJSON: client.toString("base64url"),
          authenticatorData: data.toString("base64url"),
          signature: signature.toString("base64url"),
          ...(handle === null ? {} : { userHandle: handle }),
        },
      });
    },
  };
}
