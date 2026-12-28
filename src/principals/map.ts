// The principal map: who may be served, and for each of a person's
// budgets which Actual server, budget and credential. Plain data and plain functions, so a
// test hands in its own; reading the environment and files is
// config.ts's job, which passes the text and a file check in.
//
// A credential is a `SecretRef`: the path of a file the person's
// worker reads itself (the principals file), or, in the one-person
// form only, the value the main process got from its environment
// (decision 0007). The principals file has no field that holds a
// secret, and refuses any field it doesn't know, so a key pasted into
// it is refused, not read.
//
// An entry has one budget (`syncId`), or a list of them (`budgets`), each
// with a name (decision 0036).
//
// Fail closed: an empty map, a malformed entry, two entries with one id,
// or two budgets of one person that can't be told apart refuse the whole
// map. An id that matches no one, or more than one,
// is refused (`resolvePrincipal`), whatever built the map.

import { isAbsolute, resolve } from "node:path";
import { serverUrlProblem, syncIdProblem } from "../actual/connection.js";
import {
  budgetId,
  budgetName,
  budgetsProblem,
  NAME_RULE,
} from "./budget-names.js";

/** Where a secret is: a file the worker reads, or the value itself. */
export type SecretRef = { readonly file: string } | { readonly value: string };

/** One of a person's budgets, and the credential that opens it. */
export interface PrincipalBudget {
  /** What the person calls it; null when their entry has no list of them. */
  readonly name: string | null;
  readonly serverUrl: string;
  readonly syncId: string;
  readonly apiKey: SecretRef;
  /** Only for a budget with end-to-end encryption. */
  readonly encryptionPassword?: SecretRef;
  /**
   * Whether the tools that change this budget are offered for it (decision
   * 0019). Off unless the entry turns it on.
   */
  readonly writes: boolean;
}

/** One person who may be served. */
export interface Principal {
  /** A short lowercase name, unique in the map; the log names it. */
  readonly id: string;
  /** At least one; several can be told apart by name (`budgetsProblem`). */
  readonly budgets: readonly PrincipalBudget[];
  /**
   * Who this person is at the identity provider, for the `oidc` auth
   * mode: what the configured claim of their access token says. Not a
   * secret; the other modes don't read it.
   */
  readonly oidcIdentity?: string;
}

export interface PrincipalMap {
  readonly principals: readonly Principal[];
}

export type Resolution =
  | { readonly ok: true; readonly principal: Principal }
  | { readonly ok: false; readonly reason: "unknown" | "ambiguous" };

/** A malformed map. The message names an entry or field, never a value. */
export class PrincipalMapError extends Error {
  override readonly name = "PrincipalMapError";
}

/** Lowercase letters, digits, `.`, `_` and `-`, starting with a letter or digit. */
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/**
 * The one principal whose id is `id`, or why not. Matching is exact:
 * two entries with that id are a refusal, never a pick.
 */
export function resolvePrincipal(map: PrincipalMap, id: string): Resolution {
  const matches = map.principals.filter((principal) => principal.id === id);
  if (matches.length === 0) return { ok: false, reason: "unknown" };
  const [principal] = matches;
  if (matches.length > 1 || principal === undefined) {
    return { ok: false, reason: "ambiguous" };
  }
  return { ok: true, principal };
}

/** Whether an id is well formed; config.ts checks the one it is asked for. */
export function isPrincipalId(value: string): boolean {
  return ID.test(value);
}

export interface FileMapDeps {
  /** The principals file's own directory: relative paths are from it. */
  readonly baseDir: string;
  /** Whether a path is a regular file. Never reads it. */
  readonly isFile: (path: string) => boolean;
}

/** What is each budget's own: in the entry, or in each of its `budgets`. */
const OWN_FIELDS = ["syncId", "encryptionPasswordFile", "writes"];
/** What an entry says for all its `budgets`, and one of them may for itself. */
const SHARED_FIELDS = ["serverUrl", "apiKeyFile"];

const ENTRY_FIELDS = new Set([
  "id",
  "oidcIdentity",
  "budgets",
  ...SHARED_FIELDS,
  ...OWN_FIELDS,
]);
const BUDGET_FIELDS = new Set(["name", ...SHARED_FIELDS, ...OWN_FIELDS]);

/** One line of printable text, as a claim's value is; long enough for any subject. */
const IDENTITY = /^[^\p{C}\p{Zl}\p{Zp}]{1,512}$/u;

/**
 * Whether text can say who someone is, in the file or by enrolling. Not
 * half of a surrogate pair, among others: a database keeps every one of
 * those as the same mark, so two people could be one there.
 */
export function isIdentity(value: string): boolean {
  return IDENTITY.test(value);
}

/**
 * Reads the principals file's text:
 * `{ "principals": [ { "id", "serverUrl", "syncId", "apiKeyFile",
 * "encryptionPasswordFile"?, "oidcIdentity"?, "writes"? }, ... ] }`,
 * or, instead of what is each budget's own, `"budgets": [ { "name",
 * "syncId", "encryptionPasswordFile"?, "writes"?, "apiKeyFile"?,
 * "serverUrl"? }, ... ]`.
 */
export function principalsFromFile(
  text: string,
  deps: FileMapDeps,
): PrincipalMap {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Not JSON.parse's message: it quotes the text around the error.
    throw new PrincipalMapError("It is not valid JSON.");
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.principals)) {
    throw new PrincipalMapError(
      'It must be a JSON object with a "principals" list.',
    );
  }
  const unknownTop = Object.keys(parsed).filter((key) => key !== "principals");
  if (unknownTop.length > 0) {
    throw new PrincipalMapError(
      `It has a field this server doesn't read: ${quoted(unknownTop)}.`,
    );
  }
  if (parsed.principals.length === 0) {
    throw new PrincipalMapError("Its principals list is empty.");
  }
  const principals = parsed.principals.map((entry: unknown, index: number) =>
    principalFromEntry(entry, index, deps),
  );
  const seen = new Set<string>();
  for (const principal of principals) {
    if (seen.has(principal.id)) {
      throw new PrincipalMapError(
        `Two principals have the id "${principal.id}"; each id must be unique.`,
      );
    }
    seen.add(principal.id);
  }
  return { principals };
}

type Fields = Readonly<Record<string, unknown>>;

/** The entry's or the budget's own fields only: a typo must not pass. */
function checkFields(
  given: Fields,
  known: ReadonlySet<string>,
  at: string,
): void {
  const unknown = Object.keys(given).filter((key) => !known.has(key));
  if (unknown.length > 0) {
    // Names only. A field like "apiKey" is where a pasted key would be.
    throw new PrincipalMapError(
      `${at} has a field this server doesn't read: ${quoted(unknown)}. Secrets are never in this file: give the paths of the files that hold them, as apiKeyFile and encryptionPasswordFile.`,
    );
  }
}

function principalFromEntry(
  entry: unknown,
  index: number,
  deps: FileMapDeps,
): Principal {
  const at = `principals[${index}]`;
  if (!isRecord(entry)) throw new PrincipalMapError(`${at} is not an object.`);
  checkFields(entry, ENTRY_FIELDS, at);
  const id = entry.id;
  if (typeof id !== "string" || !ID.test(id)) {
    throw new PrincipalMapError(
      `${at}.id must be a short name in lowercase letters, digits, ".", "_" and "-".`,
    );
  }
  const where = `The principal "${id}"`;
  const budgets =
    entry.budgets === undefined
      ? [{ name: null, ...budgetFrom(entry, where, deps) }]
      : budgetsFrom(entry, where, deps);
  const identity = entry.oidcIdentity;
  if (
    identity !== undefined &&
    // Compared exactly with a claim, so a stray space is a mistake to
    // name, not to trim away.
    (typeof identity !== "string" ||
      !IDENTITY.test(identity) ||
      identity.trim() !== identity)
  ) {
    throw new PrincipalMapError(
      `${where}: oidcIdentity must be text, as the token's claim has it, with no spaces around it.`,
    );
  }
  return {
    id,
    budgets,
    ...(identity === undefined ? {} : { oidcIdentity: identity }),
  };
}

/** One budget from the fields that say it, wherever they were. */
function budgetFrom(
  fields: Fields,
  where: string,
  deps: FileMapDeps,
): Omit<PrincipalBudget, "name"> {
  const text = (field: string): string => {
    const value = fields[field];
    if (typeof value !== "string" || value.trim() === "") {
      throw new PrincipalMapError(`${where} has no ${field}.`);
    }
    return value.trim();
  };
  const serverUrl = text("serverUrl");
  const urlProblem = serverUrlProblem(serverUrl);
  if (urlProblem !== null) {
    throw new PrincipalMapError(`${where}: serverUrl is wrong. ${urlProblem}`);
  }
  const syncId = text("syncId");
  const syncProblem = syncIdProblem(syncId);
  if (syncProblem !== null) {
    throw new PrincipalMapError(`${where}: syncId is wrong. ${syncProblem}`);
  }
  const fileRef = (field: string): SecretRef => {
    const path = resolve(deps.baseDir, text(field));
    if (!deps.isFile(path)) {
      // Not the path: it may say more about the host than the reader needs.
      throw new PrincipalMapError(
        `${where}: ${field} is not a file this server can see${isAbsolute(text(field)) ? "" : " (a relative path is from the principals file's folder)"}.`,
      );
    }
    return { file: path };
  };
  const { writes = false } = fields;
  if (typeof writes !== "boolean") {
    // "false", as text, must not read as on.
    throw new PrincipalMapError(
      `${where}: writes must be true or false, without quotes.`,
    );
  }
  return {
    serverUrl,
    syncId,
    apiKey: fileRef("apiKeyFile"),
    ...(fields.encryptionPasswordFile === undefined
      ? {}
      : { encryptionPassword: fileRef("encryptionPasswordFile") }),
    writes,
  };
}

/** The same budget, or two that a call couldn't tell apart. */
const NOT_APART = {
  none: "its budgets list is empty.",
  "same-budget": "two of its budgets have the same syncId.",
  "no-name": "each of its budgets needs a name.",
  "same-name":
    "two of its budgets have the same name, upper or lower case; each must be unique.",
} as const;

/**
 * An entry's list of budgets. A budget is named by its place in the list
 * here, never by its name: a refusal goes to the log.
 */
function budgetsFrom(
  entry: Fields,
  where: string,
  deps: FileMapDeps,
): readonly PrincipalBudget[] {
  const { budgets: list } = entry;
  if (!Array.isArray(list)) {
    throw new PrincipalMapError(`${where}: budgets must be a list.`);
  }
  const misplaced = OWN_FIELDS.filter((field) => entry[field] !== undefined);
  if (misplaced.length > 0) {
    // For all of them, or a leftover? Writes on by mistake would be worst.
    throw new PrincipalMapError(
      `${where}: with a budgets list, ${misplaced.join(", ")} must be in each budget that needs it, not beside the list.`,
    );
  }
  const budgets = list.map((given: unknown, index: number) => {
    const at = `${where}: budgets[${index}]`;
    if (!isRecord(given))
      throw new PrincipalMapError(`${at} is not an object.`);
    checkFields(given, BUDGET_FIELDS, at);
    const name = budgetName(given.name);
    if (name === null) {
      throw new PrincipalMapError(`${at}.name must be ${NAME_RULE}.`);
    }
    if (given.serverUrl !== undefined && given.apiKeyFile === undefined) {
      // The entry's key is for the entry's server: it goes to no other.
      throw new PrincipalMapError(
        `${at} has a serverUrl of its own, so it needs an apiKeyFile of its own.`,
      );
    }
    const { serverUrl, apiKeyFile } = entry;
    return {
      name,
      ...budgetFrom({ serverUrl, apiKeyFile, ...given }, at, deps),
    };
  });
  const problem = budgetsProblem(
    budgets.map(({ name, syncId }) => ({ name, id: budgetId(syncId) })),
  );
  if (problem !== null) {
    throw new PrincipalMapError(`${where}: ${NOT_APART[problem]}`);
  }
  return budgets;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function quoted(keys: readonly string[]): string {
  // A key is at most 40 characters here, and only printable ones: a key
  // is a name the person typed, but could be anything.
  return keys
    .map((key) =>
      /^[A-Za-z0-9_.-]{1,40}$/.test(key) ? `"${key}"` : "(an unusual name)",
    )
    .join(", ");
}
