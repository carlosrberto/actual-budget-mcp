// A text that a browser keeps for this server, in a cookie: sealed with a key
// made at start, so that the browser can neither read it nor make one up.
// What someone who hasn't signed in has this server remember is kept this way
// and not in its memory, which they could fill (decision 0022). A restart
// forgets the key, and so all of them.

import { createCipheriv, createDecipheriv } from "node:crypto";
import type { RandomBytes } from "./key-file.js";

export interface TextSeal {
  seal(text: string): string;
  /** Null when it isn't one that this very seal made. */
  open(sealed: string): string | null;
}

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/** Each has a key of its own: one's text is nothing to another. */
export function createTextSeal(random: RandomBytes): TextSeal {
  const key = random(KEY_BYTES);
  const options = { authTagLength: TAG_BYTES };
  return {
    seal(text) {
      const iv = random(NONCE_BYTES);
      const cipher = createCipheriv(ALGORITHM, key, iv, options);
      return Buffer.concat([
        iv,
        cipher.update(text, "utf8"),
        cipher.final(),
        cipher.getAuthTag(),
      ]).toString("base64url");
    },
    open(sealed) {
      const bytes = Buffer.from(sealed, "base64url");
      const tagAt = bytes.length - TAG_BYTES;
      if (tagAt < NONCE_BYTES) return null;
      const iv = bytes.subarray(0, NONCE_BYTES);
      const decipher = createDecipheriv(ALGORITHM, key, iv, options);
      decipher.setAuthTag(bytes.subarray(tagAt));
      try {
        return Buffer.concat([
          decipher.update(bytes.subarray(NONCE_BYTES, tagAt)),
          decipher.final(),
        ]).toString("utf8");
      } catch {
        return null;
      }
    },
  };
}
