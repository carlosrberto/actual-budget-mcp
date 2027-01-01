// What is remembered while someone is away signing in, kept in their own
// cookie and not here, so that nobody who hasn't signed in can fill this
// server's memory (decision 0022). It is sealed with a key made at start:
// the browser can neither read it nor make one up. Each is used once (RFC
// 9700, section 4.2.4): what is kept here is only which were.

import { createCipheriv, createDecipheriv } from "node:crypto";
import type { Pending } from "../auth/oidc-sign-in.js";
import type { RandomBytes } from "./key-file.js";
import type { Next } from "./sign-in.js";

export const PENDING_MS = 10 * 60_000;

/** How many are remembered as used; past it, the oldest is forgotten. */
const MAX_USED = 10_000;

export interface PendingSeal {
  seal(pending: Pending, next: Next): string;
  /** Null when it isn't one of this run's, is too old, or was taken before. */
  take(text: string): { readonly pending: Pending; readonly next: Next } | null;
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
  /** By `state`, when each was taken, the oldest first. */
  const used = new Map<string, number>();

  const useOnce = (state: string, now: number): boolean => {
    if (used.has(state)) return false;
    for (const [other, at] of used) {
      if (now - at < PENDING_MS && used.size < MAX_USED) break;
      used.delete(other);
    }
    used.set(state, now);
    return true;
  };

  return {
    seal({ state, nonce, verifier }, next) {
      const iv = deps.random(NONCE_BYTES);
      const cipher = createCipheriv(ALGORITHM, key, iv, options);
      const at = deps.now().getTime();
      const text = JSON.stringify([at, state, nonce, verifier, next]);
      return Buffer.concat([
        iv,
        cipher.update(text, "utf8"),
        cipher.final(),
        cipher.getAuthTag(),
      ]).toString("base64url");
    },
    take(text) {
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
      const [at, state, nonce, verifier, next] = JSON.parse(opened) as [
        number,
        string,
        string,
        string,
        Next,
      ];
      const now = deps.now().getTime();
      const age = now - at;
      if (age < 0 || age >= PENDING_MS || !useOnce(state, now)) return null;
      return { pending: { state, nonce, verifier }, next };
    },
  };
}
