// Seals a person's Actual credential to their row, and opens it again
// (decision 0021): AES-256-GCM, with the row's own columns as additional
// data. So a sealed value moved to another row, or left in one whose
// identity, server, budget, writes or name someone changed, no longer opens.
//
// From node:crypto's documentation (26): a GCM tag may be given shorter
// unless `authTagLength` says otherwise, so it is always said.

import { createCipheriv, createDecipheriv, createHash } from "node:crypto";
import type { RandomBytes, SealingKey } from "../storage/key-file.js";

/** What is sealed. */
export interface Credential {
  readonly apiKey: string;
  /** Only for a budget with end-to-end encryption. */
  readonly encryptionPassword?: string;
}

/** What a sealed value is bound to: all of it, exactly, or it doesn't open. */
export interface SealedTo {
  readonly id: string;
  readonly issuer: string;
  readonly claim: string;
  readonly identity: string;
  readonly serverUrl: string;
  readonly syncId: string;
  readonly writes: boolean;
  /**
   * What the person calls the budget; null for one never named. So a name
   * moved to another of their budgets doesn't open, and a call by that name
   * can't reach the other one (decision 0042).
   */
  readonly name: string | null;
}

export interface Sealed {
  /** Which sealing key. */
  readonly keyId: string;
  /** The nonce, the ciphertext and the tag, in that order. */
  readonly bytes: Uint8Array;
}

export interface Sealer {
  /** The key new values are sealed with. */
  readonly currentKeyId: string;
  /** Whether there is a key by that name. */
  knows(keyId: string): boolean;
  seal(to: SealedTo, credential: Credential): Sealed;
  /** Null when it was changed, damaged, or is another row's. */
  open(to: SealedTo, sealed: Sealed): Credential | null;
}

const ALGORITHM = "aes-256-gcm";
/**
 * 1 is a budget without a name, as every one was sealed before a person
 * could have several: its bytes are as they were, so what was sealed then
 * still opens. 2 has the name too.
 */
const UNNAMED = 1;
const NAMED = 2;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/** As text in one form only: a list, so no two rows can read alike. */
function boundTo(to: SealedTo): Buffer {
  const { id, issuer, claim, identity, serverUrl, syncId, writes, name } = to;
  const row = [id, issuer, claim, identity, serverUrl, syncId, writes ? 1 : 0];
  return Buffer.from(
    JSON.stringify(name === null ? [UNNAMED, ...row] : [NAMED, ...row, name]),
    "utf8",
  );
}

/**
 * Another one whenever the sealed value, or anything it is bound to, is
 * another: to know that a row is no longer the one that was opened,
 * without opening it.
 */
export function sealDigest(to: SealedTo, { keyId, bytes }: Sealed): string {
  return createHash("sha256")
    .update(JSON.stringify([boundTo(to).toString("utf8"), keyId]))
    .update(bytes)
    .digest("base64url");
}

/** The first key seals; each opens what it sealed. */
export function createSealer(
  keys: readonly [SealingKey, ...SealingKey[]],
  random: RandomBytes,
): Sealer {
  const [current] = keys;
  const byId = new Map(keys.map((key) => [key.id, key]));
  return {
    currentKeyId: current.id,
    knows: (keyId) => byId.has(keyId),
    seal(to, credential) {
      const nonce = random(NONCE_BYTES);
      const cipher = createCipheriv(ALGORITHM, current.bytes, nonce, {
        authTagLength: TAG_BYTES,
      });
      cipher.setAAD(boundTo(to));
      const { apiKey, encryptionPassword } = credential;
      const text = JSON.stringify({ apiKey, encryptionPassword });
      const bytes = Buffer.concat([
        nonce,
        cipher.update(text, "utf8"),
        cipher.final(),
        cipher.getAuthTag(),
      ]);
      return { keyId: current.id, bytes };
    },
    open(to, { keyId, bytes }) {
      const key = byId.get(keyId);
      if (key === undefined || bytes.length < NONCE_BYTES + TAG_BYTES) {
        return null;
      }
      const tagAt = bytes.length - TAG_BYTES;
      const decipher = createDecipheriv(
        ALGORITHM,
        key.bytes,
        bytes.subarray(0, NONCE_BYTES),
        { authTagLength: TAG_BYTES },
      );
      decipher.setAAD(boundTo(to));
      decipher.setAuthTag(bytes.subarray(tagAt));
      try {
        const text = Buffer.concat([
          decipher.update(bytes.subarray(NONCE_BYTES, tagAt)),
          decipher.final(),
        ]);
        return credentialFrom(text.toString("utf8"));
      } catch {
        // `final` throws when the tag doesn't match; its error says no more.
        return null;
      }
    },
  };
}

/** What was sealed, checked all the same: it was this server that wrote it. */
function credentialFrom(text: string): Credential | null {
  const value: unknown = JSON.parse(text);
  if (typeof value !== "object" || value === null) return null;
  const { apiKey, encryptionPassword } = value as Record<string, unknown>;
  if (typeof apiKey !== "string") return null;
  if (encryptionPassword === undefined) return { apiKey };
  if (typeof encryptionPassword !== "string") return null;
  return { apiKey, encryptionPassword };
}
