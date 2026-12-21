// What the `tokens` mode is configured with, and the check at start:
// a tokens file that would let no one in, or someone unknown, is
// refused before the server listens.

import {
  parseTokensFile,
  type TokenEntry,
  TokensFileError,
} from "./tokens-file.js";

export interface TokensAuthConfig {
  readonly mode: "tokens";
  /** Read again for each request, so its path, not its entries. */
  readonly tokensFile: string;
}

/**
 * Why a tokens file can't serve these people, as a sentence to follow
 * the name of the variable that holds its path; or null.
 */
export function tokensFileProblem(
  text: string,
  principalIds: ReadonlySet<string>,
): string | null {
  let entries: readonly TokenEntry[];
  try {
    entries = parseTokensFile(text);
  } catch (thrown) {
    if (thrown instanceof TokensFileError) return `is wrong. ${thrown.message}`;
    throw thrown;
  }
  if (entries.length === 0) {
    return "has no tokens, so no one could be served; make one with the token command.";
  }
  const stranger = entries.findIndex(
    (entry) => !principalIds.has(entry.principal),
  );
  return stranger < 0
    ? null
    : `is wrong. tokens[${stranger}] is for "${entries[stranger]?.principal}", who isn't in the principals file; revoke it, or add the person.`;
}
