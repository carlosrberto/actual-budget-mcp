// The `tokens` auth mode: a bearer token is one person's when its
// SHA-256 is in the tokens file (decision 0011).
//
// - The file is read again for each request that carries a well-formed
//   token, so one revoked with the CLI stops at once. A file that can't
//   be read, or is malformed, lets no one in, and says so as
//   `unavailable`: the token may be fine.
// - The hash is compared with every entry's, each in constant time
//   (`timingSafeEqual`), with no early end, so how long a refusal takes
//   says nothing about the hashes.
// - A token that matches more than one entry is refused, whatever let
//   such a file through.

import { timingSafeEqual } from "node:crypto";
import { bearerChallenges, bearerToken } from "./bearer.js";
import { hashToken, isToken, type TokenEntry } from "./tokens-file.js";
import type { Authentication, Authenticator } from "./types.js";

/** This mode's challenges name no way to sign in: there is none. */
export const CHALLENGES = bearerChallenges(
  "The access token is malformed, unknown or revoked",
);

/** Every entry the presented token matches; the file's own check allows one at most. */
export function entriesFor(
  token: string,
  entries: readonly TokenEntry[],
): readonly TokenEntry[] {
  const presented = hashToken(token);
  return entries.filter((entry) =>
    timingSafeEqual(presented, Buffer.from(entry.sha256, "hex")),
  );
}

const refused = (code: string): Authentication => ({
  kind: "refused",
  code,
  challenge: code === "no-token" ? CHALLENGES.noToken : CHALLENGES.badToken,
});

/** `readEntries` gives the tokens file's entries as they are now, or rejects. */
export function createTokenAuthenticator(
  readEntries: () => Promise<readonly TokenEntry[]>,
): Authenticator {
  return {
    async authenticate(headers) {
      const sent = bearerToken(headers);
      if (sent.kind === "none") return refused("no-token");
      if (sent.kind === "malformed" || !isToken(sent.token)) {
        return refused("malformed-token");
      }
      let entries: readonly TokenEntry[];
      try {
        entries = await readEntries();
      } catch {
        return { kind: "unavailable", code: "tokens-file-unusable" };
      }
      const [match, ...others] = entriesFor(sent.token, entries);
      if (match === undefined) return refused("unknown-token");
      if (others.length > 0) return refused("ambiguous-token");
      return { kind: "person", principalId: match.principal };
    },
  };
}
