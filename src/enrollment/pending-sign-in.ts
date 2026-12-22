// What is remembered while someone is away signing in, kept in their own
// cookie and not here, so that nobody who hasn't signed in can fill this
// server's memory (decision 0022). It is sealed with a key made at start:
// the browser can neither read it nor make one up.

import { createCipheriv, createDecipheriv } from "node:crypto";
import type { Pending } from "../auth/oidc-sign-in.js";
import type { RandomBytes } from "./key-file.js";

export const PENDING_MS = 10 * 60_000;

export interface PendingSeal {
  seal(pending: Pending): string;
  /** Null when it isn't one of this run's, or is too old. */
  open(text: string): Pending | null;
}

const ALGORITHM = "aes-256-gcm";
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export function createPendingSeal(deps: {
  readonly random: RandomBytes;
  readonly now: () => Date;
}): PendingSeal {
  const key = deps.random(32);
  const options = { authTagLength: TAG_BYTES };
  return {
    seal({ state, nonce, verifier }) {
      const iv = deps.random(NONCE_BYTES);
      const cipher = createCipheriv(ALGORITHM, key, iv, options);
      const at = deps.now().getTime();
      const text = JSON.stringify([at, state, nonce, verifier]);
      return Buffer.concat([
        iv,
        cipher.update(text, "utf8"),
        cipher.final(),
        cipher.getAuthTag(),
      ]).toString("base64url");
    },
    open(text) {
      const bytes = Buffer.from(text, "base64url");
      const tagAt = bytes.length - TAG_BYTES;
      if (tagAt < NONCE_BYTES) return null;
      const iv = bytes.subarray(0, NONCE_BYTES);
      const decipher = createDecipheriv(ALGORITHM, key, iv, options);
      decipher.setAuthTag(bytes.subarray(tagAt));
      let opened: string;
      try {
        opened = Buffer.concat([
          decipher.update(bytes.subarray(NONCE_BYTES, tagAt)),
          decipher.final(),
        ]).toString("utf8");
      } catch {
        return null;
      }
      // Only this process seals with this key.
      const [at, state, nonce, verifier] = JSON.parse(opened) as [
        number,
        string,
        string,
        string,
      ];
      const age = deps.now().getTime() - at;
      return age >= 0 && age < PENDING_MS ? { state, nonce, verifier } : null;
    },
  };
}
