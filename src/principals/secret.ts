// A secret from where the principal map says it is: the worker's way to read
// one, and `setup`'s, so that both take the same text from the same file.

import { ActualError } from "../actual/errors.js";
import type { SecretRef } from "./map.js";

/**
 * A secret's text. An API key is trimmed, as configuration trims one; an
 * encryption password loses one final line break only, which editors
 * and `echo` add: other spaces may be part of it.
 */
export function secretOf(
  ref: SecretRef,
  kind: "api key" | "encryption password",
  readFile: (path: string) => string,
): string {
  if ("value" in ref) return ref.value;
  let text: string;
  try {
    text = readFile(ref.file);
  } catch {
    throw new ActualError("credential-unreadable", {
      reason: `The ${kind} file could not be read.`,
    });
  }
  const secret = kind === "api key" ? text.trim() : text.replace(/\r?\n$/, "");
  if (secret === "") {
    throw new ActualError("credential-unreadable", {
      reason: `The ${kind} file is empty.`,
    });
  }
  return secret;
}
