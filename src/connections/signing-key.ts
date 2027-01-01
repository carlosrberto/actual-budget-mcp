// The key that signs the access tokens (decision 0054): an EC key on P-256,
// in a file of its own, as PEM. One alone: with another, the tokens of the
// one before are refused, and each app renews within the hour, which needs
// only the database.

import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
} from "node:crypto";

export const SIGNING_ALGORITHM = "ES256";

export interface SigningKey {
  readonly privateKey: KeyObject;
  readonly publicKey: KeyObject;
}

/** What the file has isn't one. The message never has any of it. */
export class SigningKeyError extends Error {
  override readonly name = "SigningKeyError";
}

/** A new one, as its file has it. */
export function newSigningKey(): string {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return privateKey.export({ format: "pem", type: "pkcs8" }).toString();
}

export function signingKeyFrom(text: string): SigningKey {
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey({ key: text, format: "pem" });
  } catch {
    throw new SigningKeyError(
      "It has no signing key; `enrollment new-signing-key` prints one.",
    );
  }
  const { asymmetricKeyType: type, asymmetricKeyDetails: details } = privateKey;
  if (type !== "ec" || details?.namedCurve !== "prime256v1") {
    throw new SigningKeyError(
      "It has a key of another kind than `enrollment new-signing-key` prints.",
    );
  }
  return { privateKey, publicKey: createPublicKey(privateKey) };
}
