// The tokens file: whose each token is, by the token's SHA-256, never
// the token (decision 0011). Plain functions over text, so the server
// (which reads it) and the CLI (which writes it) share one format and a
// test hands in its own.
//
// Fail closed, as the principals file does: anything malformed, a field
// this server doesn't know, or one hash twice refuses the whole file. A
// message names the entry and field, never a value.

import { createHash, randomBytes } from "node:crypto";
import { isPrincipalId } from "../principals/map.js";

export interface TokenEntry {
  /** The id of the person the token is for, as in the principals file. */
  readonly principal: string;
  /** What the person calls it, such as the device it is on. */
  readonly name: string;
  /** The SHA-256 of the whole token, in lowercase hex. */
  readonly sha256: string;
  /** When it was made, as an ISO 8601 time in UTC. */
  readonly createdAt: string;
}

/** A malformed tokens file. The message names an entry or field, never a value. */
export class TokensFileError extends Error {
  override readonly name = "TokensFileError";
}

/** So that a leaked token is recognisable, to a person or a secret scanner. */
const TOKEN_PREFIX = "abm_";
const TOKEN = /^abm_[A-Za-z0-9_-]{43}$/;
const SHA256 = /^[0-9a-f]{64}$/;
/** One line of printable text: it is printed on a terminal. */
const NAME = /^[^\p{C}\p{Zl}\p{Zp}]{1,64}$/u;
const CREATED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const FIELDS = ["principal", "name", "sha256", "createdAt"] as const;

/** A new token: 256 random bits, so its hash can't be searched for. */
export function newToken(
  random: (size: number) => Buffer = randomBytes,
): string {
  return `${TOKEN_PREFIX}${random(32).toString("base64url")}`;
}

/** Whether a string has the shape of a token this server makes. */
export function isToken(value: string): boolean {
  return TOKEN.test(value);
}

export function hashToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

export function isTokenName(value: string): boolean {
  return NAME.test(value);
}

/** A token's public id: the start of its hash, enough to name it to revoke it. */
export function tokenId(entry: TokenEntry): string {
  return entry.sha256.slice(0, 12);
}

/** Reads the file's text; an empty list is well formed, and lets no one in. */
export function parseTokensFile(text: string): readonly TokenEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Not JSON.parse's message: it quotes the text around the error.
    throw new TokensFileError("It is not valid JSON.");
  }
  if (
    !isRecord(parsed) ||
    !Array.isArray(parsed.tokens) ||
    Object.keys(parsed).length !== 1
  ) {
    throw new TokensFileError(
      'It must be a JSON object with a "tokens" list, and nothing else.',
    );
  }
  const entries = parsed.tokens.map(entryFrom);
  const seen = new Map<string, number>();
  entries.forEach((entry, index) => {
    const first = seen.get(entry.sha256);
    if (first !== undefined) {
      throw new TokensFileError(
        `tokens[${first}] and tokens[${index}] are the same token; each must be one person's, once.`,
      );
    }
    seen.set(entry.sha256, index);
  });
  return entries;
}

export function formatTokensFile(entries: readonly TokenEntry[]): string {
  return `${JSON.stringify({ tokens: entries }, null, 2)}\n`;
}

function entryFrom(value: unknown, index: number): TokenEntry {
  const at = `tokens[${index}]`;
  if (!isRecord(value)) throw new TokensFileError(`${at} is not an object.`);
  if (Object.keys(value).some((key) => !FIELDS.includes(key as never))) {
    // Not the field's name: a token pasted in the wrong place could be it.
    throw new TokensFileError(
      `${at} has a field this server doesn't read; it takes ${FIELDS.join(", ")}. A token itself is never in this file.`,
    );
  }
  const field = (name: string, valid: (text: string) => boolean): string => {
    const text = value[name];
    if (typeof text !== "string" || !valid(text)) {
      throw new TokensFileError(`${at}.${name} is missing or malformed.`);
    }
    return text;
  };
  return {
    principal: field("principal", isPrincipalId),
    name: field("name", isTokenName),
    sha256: field("sha256", (text) => SHA256.test(text)),
    createdAt: field("createdAt", (text) => CREATED_AT.test(text)),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
