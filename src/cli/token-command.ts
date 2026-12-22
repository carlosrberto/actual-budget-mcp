// `token create`, `token list` and `token revoke`: the only way tokens
// are administered (decision 0011). A plain function over what it is
// given, returning the exit code, so a test runs it without a process.
//
// A new token is printed once, alone on stdout, so it can be piped;
// everything said to the person goes to stderr. Nothing else here ever
// has a token: the file holds hashes.

import { parseArgs } from "node:util";
import {
  formatTokensFile,
  hashToken,
  isTokenName,
  newToken,
  parseTokensFile,
  type TokenEntry,
  TokensFileError,
  tokenId,
} from "../auth/tokens-file.js";
import { TOKENS_ENV } from "../auth/tokens-mode.js";
import { ConfigError, ENV } from "../config.js";
import { FileLockedError, type LockedFile } from "./locked-file.js";

export interface TokenCommandDeps {
  readonly tokensFile: LockedFile;
  /** The ids in the principals file; throws a ConfigError when it is wrong. */
  readonly principalIds: () => readonly string[];
  readonly now: () => Date;
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}

export const USAGE = `Usage:
  token create <person> [--name <name>]   make a token for a person in the principals file; prints it once
  token list                              each token's id, person, name and when it was made
  token revoke <id>                       remove a token; it stops working at once

${TOKENS_ENV.tokensFile} names the tokens file, and ${ENV.principalsFile} the principals file.
`;

/** A refusal whose message is for the person running the command. */
export class CommandError extends Error {
  override readonly name = "CommandError";
}

const entriesOf = (text: string | null): readonly TokenEntry[] =>
  text === null ? [] : parseTokensFile(text);

function create(person: string, name: string, deps: TokenCommandDeps): void {
  if (!isTokenName(name)) {
    throw new CommandError("The name must be 1 to 64 printable characters.");
  }
  if (!deps.principalIds().includes(person)) {
    throw new CommandError(
      `No one in ${ENV.principalsFile} has that id; a token is for a person listed there.`,
    );
  }
  const token = newToken();
  const entry: TokenEntry = {
    principal: person,
    name,
    sha256: hashToken(token).toString("hex"),
    createdAt: deps.now().toISOString(),
  };
  deps.tokensFile.update((text) =>
    formatTokensFile([...entriesOf(text), entry]),
  );
  deps.out(`${token}\n`);
  deps.err(
    `Made token ${tokenId(entry)} for ${person}. It is shown only this once: only its hash is kept.\n`,
  );
}

function list(deps: TokenCommandDeps): void {
  const entries = entriesOf(deps.tokensFile.read());
  if (entries.length === 0) {
    deps.err("There are no tokens.\n");
    return;
  }
  for (const entry of entries) {
    deps.out(
      `${[tokenId(entry), entry.principal, entry.createdAt, entry.name].join("\t")}\n`,
    );
  }
}

function revoke(id: string, deps: TokenCommandDeps): void {
  let left = 0;
  deps.tokensFile.update((text) => {
    const entries = entriesOf(text);
    const kept = entries.filter((entry) => tokenId(entry) !== id);
    if (kept.length === entries.length) {
      throw new CommandError("No token has that id; see `token list`.");
    }
    if (entries.length - kept.length > 1) {
      throw new CommandError(
        "More than one token has that id; remove the right one from the file by hand.",
      );
    }
    left = kept.length;
    return formatTokensFile(kept);
  });
  deps.err(`Revoked token ${id}.\n`);
  if (left === 0) {
    deps.err(
      "No tokens are left: the server refuses everyone, and won't start again until there is one.\n",
    );
  }
}

function dispatch(args: readonly string[], deps: TokenCommandDeps): void {
  let parsed: { values: { name?: string }; positionals: string[] };
  try {
    parsed = parseArgs({
      args: [...args],
      options: { name: { type: "string" } },
      allowPositionals: true,
    });
  } catch {
    // Not parseArgs' message: it quotes the argument.
    throw new CommandError(USAGE);
  }
  const { values, positionals } = parsed;
  const [action, target, ...extra] = positionals;
  const named = values.name !== undefined;
  if (action === "create" && target !== undefined && extra.length === 0) {
    create(target, values.name ?? "unnamed", deps);
  } else if (action === "list" && target === undefined && !named) {
    list(deps);
  } else if (
    action === "revoke" &&
    target !== undefined &&
    extra.length === 0 &&
    !named
  ) {
    revoke(target, deps);
  } else {
    throw new CommandError(USAGE);
  }
}

/** Runs `token <args>`; returns the exit code. */
export function runTokenCommand(
  args: readonly string[],
  deps: TokenCommandDeps,
): number {
  try {
    dispatch(args, deps);
    return 0;
  } catch (thrown) {
    deps.err(`${messageOf(thrown).trimEnd()}\n`);
    return 1;
  }
}

function messageOf(thrown: unknown): string {
  if (thrown instanceof CommandError || thrown instanceof ConfigError) {
    return thrown.message;
  }
  if (thrown instanceof TokensFileError) {
    return `${TOKENS_ENV.tokensFile} is wrong. ${thrown.message}`;
  }
  if (thrown instanceof FileLockedError) {
    return "The tokens file is being changed by another command. If none is running, one was cut short: remove the .lock file next to it.";
  }
  const code = (thrown as NodeJS.ErrnoException).code;
  return `The tokens file could not be read or written${code === undefined ? "" : ` (${code})`}; check the path and its folder's permissions.`;
}
