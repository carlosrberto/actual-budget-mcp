// The sealing keys: a file with one a line, 32 random bytes each in
// base64url (decision 0021). The first seals and all open, so that one can
// be replaced. A key is known, in a row and in the log, by its id, which
// says nothing of it.

import { createHash } from "node:crypto";

/** `randomBytes` of `node:crypto`, or a test's own. */
export type RandomBytes = (size: number) => Buffer;

export interface SealingKey {
  /** 16 hexadecimal digits: the first 8 bytes of the key's SHA-256. */
  readonly id: string;
  readonly bytes: Buffer;
}

const KEY_BYTES = 32;
/** 32 bytes in base64url, without padding. */
const LINE = /^[A-Za-z0-9_-]{43}$/;

/** A malformed file. The message names a line, never what it has. */
export class KeyFileError extends Error {
  override readonly name = "KeyFileError";
}

export function newSealingKey(random: RandomBytes): string {
  return random(KEY_BYTES).toString("base64url");
}

/** The file's keys, in its order. Empty lines count for nothing. */
export function sealingKeysFrom(text: string): [SealingKey, ...SealingKey[]] {
  const keys = text.split(/\r?\n/).flatMap((raw, index) => {
    const line = raw.trim();
    if (line === "") return [];
    const bytes = Buffer.from(line, "base64url");
    // Written back, so that only the one way to write a key is a key.
    if (!LINE.test(line) || bytes.toString("base64url") !== line) {
      throw new KeyFileError(
        `Line ${index + 1} isn't a sealing key, as \`enrollment new-key\` prints one.`,
      );
    }
    const id = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
    return [{ id, bytes }];
  });
  const [first, ...others] = keys;
  if (first === undefined) {
    throw new KeyFileError(
      "It has no sealing key; `enrollment new-key` prints one.",
    );
  }
  if (new Set(keys.map(({ id }) => id)).size < keys.length) {
    throw new KeyFileError("It has the same sealing key twice.");
  }
  return [first, ...others];
}
